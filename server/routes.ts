import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { setupAuth, isAuthenticated } from "./testAuth";
import { runPlan, runFrontier } from "./model/planner";
import { REGIONS } from "@shared/model/regions";
import { impliedCarbonPrice } from "@shared/model/lp";
import { getEnergyMentorResponse, isMentorOnline } from "./openai";
import { z } from "zod";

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

const chatMessageSchema = z.object({
  message: z.string(),
  context: z.object({
    region: z.string().optional(),
    optimizedCost: z.number().optional(),
    baselineCost: z.number().optional(),
    optimizedEmissions: z.number().optional(),
    baselineEmissions: z.number().optional(),
    renewableShare: z.number().optional(),
    baselineRenewableShare: z.number().optional(),
    reliability: z.number().optional(),
    newSolarMW: z.number().optional(),
    newWindMW: z.number().optional(),
    batteryMWh: z.number().optional(),
    batteryMW: z.number().optional(),
    curtailment: z.number().optional(),
    carbonPriceRsPerTonne: z.number().optional(),
  }).optional(),
});

export async function registerRoutes(app: Express): Promise<Server> {
  // Setup authentication middleware
  await setupAuth(app);

  // Auth routes are now handled in testAuth.ts

  // Optimization route - run energy optimization
  app.post('/api/optimize', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.id;
      const config = optimizationConfigSchema.parse(req.body);

      // Build the year of inputs from real weather, solve the linear program and the
      // rule-of-thumb comparison (server/model).
      const optimization = await runPlan({
        region: config.region,
        costWeight: config.costWeight,
        allowed: allowedFrom(config.energyFocus),
      });

      // Save results to database
      const savedResult = await storage.saveOptimizationResult({
        userId,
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
    } catch (error: any) {
      console.error("Error running optimization:", error);
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: "Invalid request data", errors: error.errors });
      } else if (error?.status === 400) {
        res.status(400).json({ message: error.message });
      } else {
        res.status(500).json({ message: "Failed to run optimization" });
      }
    }
  });

  // Regions, their assumptions and the slider's implied carbon prices, for the sidebar.
  app.get('/api/regions', isAuthenticated, (_req, res) => {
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
  app.post('/api/frontier', isAuthenticated, async (req, res) => {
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
    } catch (error: any) {
      console.error("Error computing frontier:", error);
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: "Invalid request data", errors: error.errors });
      } else {
        res.status(error?.status === 400 ? 400 : 500).json({ message: error?.message ?? "Failed to compute trade-off" });
      }
    }
  });

  // Get user's optimization history
  app.get('/api/optimizations', isAuthenticated, async (req: any, res) => {
    try {
      const userId = req.user.id;
      const limit = parseInt(req.query.limit as string) || 10;
      
      const results = await storage.getUserOptimizationResults(userId, limit);
      res.json(results);
    } catch (error) {
      console.error("Error fetching optimization history:", error);
      res.status(500).json({ message: "Failed to fetch optimization history" });
    }
  });

  // Get specific optimization result
  app.get('/api/optimizations/:id', isAuthenticated, async (req: any, res) => {
    try {
      const result = await storage.getOptimizationResult(req.params.id);
      
      if (!result) {
        return res.status(404).json({ message: "Optimization result not found" });
      }
      
      // Verify the result belongs to the user
      const userId = req.user.id;
      if (result.userId !== userId) {
        return res.status(403).json({ message: "Forbidden" });
      }
      
      res.json(result);
    } catch (error) {
      console.error("Error fetching optimization result:", error);
      res.status(500).json({ message: "Failed to fetch optimization result" });
    }
  });

  // Chat with AI Energy Mentor
  app.post('/api/chat', isAuthenticated, async (req: any, res) => {
    try {
      const { message, context } = chatMessageSchema.parse(req.body);
      
      const response = await getEnergyMentorResponse(message, context);
      
      res.json({ response });
    } catch (error) {
      console.error("Error in chat:", error);
      if (error instanceof z.ZodError) {
        res.status(400).json({ message: "Invalid request data", errors: error.errors });
      } else {
        res.status(500).json({ message: "Failed to get chat response" });
      }
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
