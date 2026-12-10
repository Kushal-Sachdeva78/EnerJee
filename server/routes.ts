import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { setupAuth, isAuthenticated } from "./testAuth";
import { runPlan, runFrontier } from "./model/planner";
import { REGIONS } from "@shared/model/regions";
import { impliedCarbonPrice } from "@shared/model/lp";
import { getEnergyMentorResponse, isMentorOnline, demoReply } from "./openai";
import { z } from "zod";

/** Errors the model code throws for bad requests carry an HTTP status. */
type HttpError = { status?: number; message?: string };

const optimizationConfigSchema = z.object({
  region: z.string(),
  // Kept for older clients; the planner always uses the 2023 NASA POWER weather year.
  forecastMethod: z.string().optional().default("NASA POWER 2023 (hourly)"),
  // Technologies the plan may add: "solar", "wind", "storage".
  energyFocus: z.array(z.string()).default(["solar", "wind", "storage"]),
  costWeight: z.number().min(0).max(1),
});

const frontierSchema = optimizationConfigSchema.pick({ region: true, energyFocus: true });

function allowedFrom(energyFocus: string[]) {
  return {
    solar: energyFocus.includes("solar"),
    wind: energyFocus.includes("wind"),
    storage: energyFocus.includes("storage"),
  };
}

// The trade-off curve takes several solves; keep the last few in memory.
const frontierCache = new Map<string, Awaited<ReturnType<typeof runFrontier>>>();

// EnerJeePT's request: a question and the figures of the plan on screen (shared/mentor.ts,
// MentorContext). Everything is bounded, and the only free text that reaches a language model is the
// question itself: the region must be one the model has, and week labels must look like week labels.
const figure = z.number().finite();
const costBreakdownSchema = z.object({ solar: figure, wind: figure, battery: figure, grid: figure, hydro: figure, backup: figure });
const chatMessageSchema = z.object({
  message: z.string().trim().min(1).max(500),
  context: z.object({
    // An unknown region or odd week labels are dropped, not refused: the answer then quotes less.
    region: z.string().max(60).refine((r) => REGIONS.some((x) => x.name === r)).optional().catch(undefined),
    optimizedCost: figure.optional(),
    baselineCost: figure.optional(),
    optimizedEmissions: figure.optional(),
    baselineEmissions: figure.optional(),
    renewableShare: figure.optional(),
    baselineRenewableShare: figure.optional(),
    reliability: figure.optional(),
    newSolarMW: figure.optional(),
    newWindMW: figure.optional(),
    batteryMWh: figure.optional(),
    batteryMW: figure.optional(),
    curtailment: figure.optional(),
    carbonPriceRsPerTonne: figure.optional(),
    year: z.number().int().min(1900).max(2100).optional(),
    costWeight: z.number().min(0).max(1).optional(),
    allowed: z.object({ solar: z.boolean(), wind: z.boolean(), storage: z.boolean() }).optional(),
    peakDemandMW: figure.optional(),
    demandGWh: figure.optional(),
    gridImportLimitMW: figure.optional(),
    existing: z.object({ solarMW: figure, windMW: figure, hydroMW: figure }).optional(),
    maxNew: z.object({ solarMW: figure, windMW: figure, batteryMWh: figure }).optional(),
    baselineSolarMW: figure.optional(),
    baselineWindMW: figure.optional(),
    baselineReliability: figure.optional(),
    baselineCurtailment: figure.optional(),
    costBreakdown: costBreakdownSchema.optional(),
    baselineCostBreakdown: costBreakdownSchema.optional(),
    gridImportGWh: figure.optional(),
    baselineGridImportGWh: figure.optional(),
    peakGridImportMW: figure.optional(),
    hoursAtImportLimit: figure.optional(),
    gridEveningSharePct: figure.optional(),
    batteryCyclesPerYear: figure.optional(),
    batteryChargeSunPct: figure.optional(),
    batteryDischargeDarkPct: figure.optional(),
    batteryPeakDischargeHour: z.number().int().min(0).max(23).optional(),
    batteryShareOfDemandPct: figure.optional(),
    solarCFPct: figure.optional(),
    windCFPct: figure.optional(),
    solarLcoe: figure.optional(),
    windLcoe: figure.optional(),
    windNightSharePct: figure.optional(),
    curtailedGWh: figure.optional(),
    curtailmentMiddaySharePct: figure.optional(),
    weekly: z.array(z.object({
      label: z.string().max(40).regex(/^[A-Za-z][A-Za-z -]{0,24}( \([0-9A-Za-z -]{1,20}\))?$/),
      renewablePct: figure,
      curtailmentPct: figure,
    })).max(12).optional().catch(undefined),
    backupHours: figure.optional(),
    baselineBackupHours: figure.optional(),
    baselineBackupMWh: figure.optional(),
    lp: z.object({ variables: figure, constraints: figure, solveMs: figure, hours: figure, weeks: figure }).optional(),
  }).optional(),
});

// The chat endpoint needs no sign-in, so it is rate-limited per address: a configured API key
// cannot be run up by one client. Past the limit EnerJeePT still answers, in demo mode.
const CHAT_WINDOW_MS = 10 * 60 * 1000;
const CHAT_LIMIT = 40;
const chatHits = new Map<string, { start: number; count: number }>();
function chatAllowed(key: string, now = Date.now()): boolean {
  const hit = chatHits.get(key);
  if (!hit || now - hit.start > CHAT_WINDOW_MS) {
    chatHits.set(key, { start: now, count: 1 });
    if (chatHits.size > 5000) {
      chatHits.forEach((v, k) => { if (now - v.start > CHAT_WINDOW_MS) chatHits.delete(k); });
    }
    return true;
  }
  hit.count++;
  return hit.count <= CHAT_LIMIT;
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Setup authentication middleware
  await setupAuth(app);

  // Auth routes are now handled in testAuth.ts

  // Optimization route - run energy optimization
  app.post('/api/optimize', async (req, res) => {
    try {
      const config = optimizationConfigSchema.parse(req.body);

      // Build the year of inputs from real weather, solve the linear program and the
      // rule-of-thumb comparison (server/model).
      const optimization = await runPlan({
        region: config.region,
        costWeight: config.costWeight,
        allowed: allowedFrom(config.energyFocus),
      });

      // Runs are saved only for a signed-in user; anyone else gets the plan without a record.
      const sessionUser = req.session?.user as { id: string } | undefined;
      if (!sessionUser) {
        return res.json({ id: null, ...optimization });
      }
      const savedResult = await storage.saveOptimizationResult({
        userId: sessionUser.id,
        region: config.region,
        forecastMethod: config.forecastMethod,
        energyFocus: config.energyFocus,
        costWeight: config.costWeight,
        optimizedCost: optimization.results.optimized.cost,
        baselineCost: optimization.results.baseline.cost,
        optimizedEmissions: optimization.results.optimized.emissions,
        baselineEmissions: optimization.results.baseline.emissions,
        optimizedReliability: optimization.results.optimized.reliability,
        baselineReliability: optimization.results.baseline.reliability,
        optimizedRenewableShare: optimization.results.optimized.renewableShare,
        baselineRenewableShare: optimization.results.baseline.renewableShare,
        energyMixData: optimization.energyMixData,
        priceData: optimization.priceData,
        emissionData: optimization.emissionData,
      });

      res.json({
        id: savedResult.id,
        ...optimization,
      });
    } catch (error: unknown) {
      console.error("Error running optimization:", error);
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: "Invalid request data", errors: error.errors });
      } else if ((error as HttpError)?.status === 400) {
        res.status(400).json({ message: (error as HttpError).message });
      } else {
        res.status(500).json({ message: "Failed to run optimization" });
      }
    }
  });

  // Regions, their assumptions and the slider's implied carbon prices, for the sidebar.
  app.get('/api/regions', (_req, res) => {
    res.json({
      regions: REGIONS.map((r) => ({
        name: r.name, state: r.state, lat: r.lat, lon: r.lon, note: r.note,
        peakDemandMW: r.peakDemandMW, gridImportLimitMW: r.gridImportLimitMW, existing: r.existing,
      })),
      carbonPrice: [0, 0.25, 0.5, 0.75, 1].map((w) => ({ costWeight: w, rsPerTonne: impliedCarbonPrice(w) })),
      mentorOnline: isMentorOnline(),
    });
  });

  // Cost-emissions trade-off: the optimal plan at several slider positions.
  app.post('/api/frontier', async (req, res) => {
    try {
      const { region, energyFocus } = frontierSchema.parse(req.body);
      const key = `${region}|${[...energyFocus].sort().join(",")}`;
      let frontier = frontierCache.get(key);
      if (!frontier) {
        frontier = await runFrontier(region, allowedFrom(energyFocus));
        frontierCache.set(key, frontier);
        if (frontierCache.size > 24) frontierCache.delete(frontierCache.keys().next().value!);
      }
      res.json(frontier);
    } catch (error: unknown) {
      console.error("Error computing frontier:", error);
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: "Invalid request data", errors: error.errors });
      } else {
        const e = error as HttpError | undefined;
        res.status(e?.status === 400 ? 400 : 500).json({ message: e?.message ?? "Failed to compute trade-off" });
      }
    }
  });

  // Get user's optimization history
  app.get('/api/optimizations', isAuthenticated, async (req, res) => {
    try {
      const userId = req.user!.id; // set by isAuthenticated
      const limit = parseInt(req.query.limit as string) || 10;
      
      const results = await storage.getUserOptimizationResults(userId, limit);
      res.json(results);
    } catch (error) {
      console.error("Error fetching optimization history:", error);
      res.status(500).json({ message: "Failed to fetch optimization history" });
    }
  });

  // Get specific optimization result
  app.get('/api/optimizations/:id', isAuthenticated, async (req, res) => {
    try {
      const result = await storage.getOptimizationResult(req.params.id);
      
      if (!result) {
        return res.status(404).json({ message: "Optimization result not found" });
      }
      
      // Verify the result belongs to the user
      const userId = req.user!.id; // set by isAuthenticated
      if (result.userId !== userId) {
        return res.status(403).json({ message: "Forbidden" });
      }
      
      res.json(result);
    } catch (error) {
      console.error("Error fetching optimization result:", error);
      res.status(500).json({ message: "Failed to fetch optimization result" });
    }
  });

  // EnerJeePT: answers about the plan on screen from its figures. { response, mode }: mode is "model"
  // when a language model wrote it, "demo" when shared/mentor.ts did (no key, out of scope, over the
  // rate limit, or the model failed). The page falls back to demo mode on any error as well.
  app.post('/api/chat', async (req, res) => {
    const parsed = chatMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid request data", errors: parsed.error.errors });
    }
    const { message, context } = parsed.data;
    try {
      if (!chatAllowed(req.ip ?? "unknown")) {
        return res.json(demoReply(message, context));
      }
      res.json(await getEnergyMentorResponse(message, context));
    } catch (error) {
      console.error("Error in chat:", error);
      res.json(demoReply(message, context));
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
