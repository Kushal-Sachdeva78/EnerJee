import { useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { SiteData } from "@/lib/site-data";
import { fmt } from "@/lib/energy";
import { CURVE, mapRange, prefersReducedMotion, useScrollFrame } from "@/lib/motion";
import { useMedia } from "@/lib/use-media";
import { cn } from "@/lib/utils";
import { cap, spell, type DemandProfile, type MethodsData, type TestsData } from "./data";

interface Node { id: string; stage: number; title: string; value?: string; unit: string }
interface Edge { key: string; stage: number; d: string }

const LINKS: [string, string][] = [
  ["weather", "perMW"], ["demand", "scaled"], ["perMW", "weeks"], ["scaled", "weeks"],
  ["weeks", "lp"], ["lp", "plan"], ["lp", "rule"], ["lp", "tests"],
];

/**
 * From weather to a plan, as a flow diagram that lights stage by stage as you scroll. On wide
 * screens the diagram holds still (sticky) while the scroll moves the flow along it: one clamped
 * mapping from scroll progress to how far the flow has reached, written straight onto the nodes
 * and connectors. Every count comes from the data files.
 */
export function Pipeline({ site, methods, demand, tests }: {
  site: SiteData | null; methods: MethodsData | null | undefined; demand: DemandProfile | null | undefined; tests: TestsData | null | undefined;
}) {
  const wide = useMedia("(min-width: 1024px)");
  const [reduce] = useState(prefersReducedMotion);
  const outer = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const nodeEls = useRef(new Map<string, HTMLElement>());
  const edgeEls = useRef(new Map<string, SVGPathElement>());
  const [edges, setEdges] = useState<Edge[]>([]);
  const [current, setCurrent] = useState(reduce ? 4 : 0);

  const year = site?.year ?? methods?.year;
  const hours = site?.regions[0]?.weather.hours ?? null;
  const places = site?.regions.length ?? null;
  const modelled = methods?.horizon.modelledHours ?? null;
  const weight = methods?.horizon.hourWeight ?? null;
  const weeksN = methods?.horizon.weeks.length ?? site?.regions[0]?.weeks.length ?? 4;
  const vars = site?.regions[0]?.plan.variables ?? null;
  const cons = site?.regions[0]?.plan.constraints ?? null;
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "…" : fmt.int(v));

  const nodes: Node[] = [
    { id: "weather", stage: 0, title: "NASA POWER weather", value: n(hours), unit: `hours of ${year ?? "…"} at each of ${n(places)} places` },
    { id: "demand", stage: 0, title: "All-India demand", value: demand ? n(demand.annualTWh) : "…", unit: demand ? `TWh in ${demand.year}, hour by hour` : "hour by hour" },
    { id: "perMW", stage: 1, title: "Solar and wind per MW", unit: "every hour of weather through the two models" },
    { id: "scaled", stage: 1, title: "Demand per region", unit: "the national shape at each region's peak" },
    { id: "weeks", stage: 2, title: `${cap(spell(weeksN))} weeks`, value: n(modelled), unit: "hours, one week a season" },
    { id: "lp", stage: 3, title: "Linear program", value: n(vars), unit: `variables and ${n(cons)} constraints` },
    { id: "plan", stage: 4, title: "The plan", unit: "what to build, and every hour's dispatch" },
    { id: "rule", stage: 4, title: "Rule of thumb", unit: "the same target, by cost per MWh" },
    { id: "tests", stage: 4, title: "Tests", value: tests ? (tests.skipped ? n(tests.passed) : `${n(tests.passed)}/${n(tests.total)}`) : "…", unit: tests && tests.skipped ? `passed, ${tests.skipped} skipped` : "passed in the recorded run" },
  ];
  const captions = [
    "Two inputs, both measured: hourly sunlight, temperature and wind from NASA POWER, and all-India demand from the CSEP Electricity and Carbon Tracker.",
    "Each hour of weather becomes what 1 MW of panels or turbines would give, and the national demand is scaled to each region's peak.",
    `One week from each season stands in for the year, so each modelled hour counts for ${weight === null ? "…" : weight.toFixed(2)} hours of it.`,
    "One linear program chooses what to build and how to run every source in every hour. HiGHS solves it in your browser.",
    "A rule of thumb plans the same target for comparison, and the tests check the constraints in every hour.",
  ];

  // Connectors are measured from the laid-out nodes, so they follow the text as it wraps.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const measure = () => {
      const base = el.getBoundingClientRect();
      const box = (id: string) => {
        const r = nodeEls.current.get(id)?.getBoundingClientRect();
        return r ? { l: r.left - base.left, r: r.right - base.left, t: r.top - base.top, b: r.bottom - base.top, cy: (r.top + r.bottom) / 2 - base.top } : null;
      };
      const next: Edge[] = [];
      for (const [a, b] of LINKS) {
        const p = box(a), q = box(b);
        if (!p || !q) continue;
        const stage = nodes.find((x) => x.id === b)!.stage;
        let d: string;
        if (wide) {
          const mx = (p.r + q.l) / 2;
          d = `M${p.r.toFixed(1)} ${p.cy.toFixed(1)} C${mx.toFixed(1)} ${p.cy.toFixed(1)} ${mx.toFixed(1)} ${q.cy.toFixed(1)} ${q.l.toFixed(1)} ${q.cy.toFixed(1)}`;
        } else {
          // Stacked: a short vertical run between consecutive stages, at the left edge.
          if (!["demand|scaled", "scaled|weeks", "weeks|lp", "lp|plan"].includes(`${a}|${b}`)) continue;
          const x = Math.min(p.l, q.l) + 18;
          d = `M${x.toFixed(1)} ${p.b.toFixed(1)} L${x.toFixed(1)} ${q.t.toFixed(1)}`;
        }
        next.push({ key: `${a}|${b}`, stage, d });
      }
      setEdges(next);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wide, site, methods, demand, tests]);

  useScrollFrame(outer, (p) => {
    if (reduce) return;
    const lit: number[] = [];
    if (wide) {
      // Sticky scene: the flow reaches stage 0 to 4 over most of the scene's scroll.
      const reach = mapRange(p, [0.04, 0.8], [0.6, 5]);
      for (let k = 0; k < 5; k++) lit.push(Math.min(1, Math.max(0, reach - k)));
    } else {
      const vh = window.innerHeight;
      for (let k = 0; k < 5; k++) {
        const ids = nodes.filter((x) => x.stage === k).map((x) => x.id);
        const r = nodeEls.current.get(ids[ids.length - 1])?.getBoundingClientRect();
        lit.push(r ? mapRange(r.top + r.height / 2, [vh * 0.88, vh * 0.62], [0, 1]) : 0);
      }
    }
    nodeEls.current.forEach((el, id) => {
      const k = nodes.find((x) => x.id === id)?.stage ?? 0;
      el.style.setProperty("--lit", lit[k].toFixed(3));
    });
    edgeEls.current.forEach((el, key) => {
      const k = edges.find((e) => e.key === key)?.stage ?? 1;
      // A connector draws during the second half of the stage before the one it feeds.
      const t = Math.min(1, Math.max(0, 2 * lit[k - 1] - 1));
      el.style.strokeDashoffset = (1 - t).toFixed(3);
    });
    let cur = 0;
    lit.forEach((v, k) => { if (v >= 0.5) cur = k; });
    setCurrent((c) => (c === cur ? c : cur));
  }, { pinned: wide });

  const nodeBox = (node: Node, compact = false) => (
    <div
      key={node.id}
      ref={(el) => { if (el) nodeEls.current.set(node.id, el); else nodeEls.current.delete(node.id); }}
      className={cn("relative rounded-[20px] border bg-[rgb(14_16_18/0.8)] backdrop-blur-md", compact ? "px-4 py-3" : "px-4 py-3.5")}
      style={{
        ["--lit" as string]: reduce ? 1 : 0,
        borderColor: "rgb(255 255 255 / calc(0.08 + var(--lit) * 0.22))",
      }}
    >
      <div style={{ opacity: "calc(0.45 + var(--lit) * 0.55)" }}>
        <div className="text-[13px] leading-4 text-text-secondary">{node.title}</div>
        {node.value && <div className={cn("font-light leading-none tracking-[-0.02em] text-foreground", compact ? "mt-1.5 text-[22px]" : "mt-2 text-[30px]")}>{node.value}</div>}
        <div className={cn("text-[12px] leading-4 text-muted-foreground", node.value ? "mt-1.5" : "mt-1")}>{node.unit}</div>
      </div>
      {/* An amber rule along the top grows as the flow reaches the node. */}
      <span className="absolute inset-x-5 -top-px h-px origin-left bg-primary" style={{ transform: "scaleX(var(--lit))" }} aria-hidden />
    </div>
  );

  const byStage = (k: number) => nodes.filter((x) => x.stage === k);
  const svg = (
    <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
      {edges.map((e) => (
        <path key={e.key} ref={(el) => { if (el) edgeEls.current.set(e.key, el); else edgeEls.current.delete(e.key); }}
          d={e.d} fill="none" stroke="rgb(255 255 255 / 0.5)" strokeWidth={1.25} pathLength={1} strokeDasharray="1" strokeDashoffset={reduce ? 0 : 1} />
      ))}
    </svg>
  );
  const label = `From weather to a plan: NASA POWER weather (${n(hours)} hours at each of ${n(places)} places) and all-India demand become hourly solar, wind and demand for each region, are reduced to ${n(modelled)} modelled hours, and feed a linear program with ${n(vars)} variables and ${n(cons)} constraints; its plan is compared with a rule of thumb and checked by tests.`;

  if (!wide) {
    return (
      <figure ref={outer} aria-label={label} className="min-w-0">
        <div ref={host} className="relative">
          {svg}
          <ol className="relative space-y-6">
            {[0, 1, 2, 3, 4].map((k) => (
              <li key={k} className="space-y-2.5">
                <div className="grid gap-2">{byStage(k).map((node) => nodeBox(node, byStage(k).length > 1))}</div>
                <p className="pl-10 text-[14px] leading-6 text-text-secondary">{captions[k]}</p>
              </li>
            ))}
          </ol>
        </div>
      </figure>
    );
  }

  return (
    <div ref={outer} className="relative" style={{ height: reduce ? undefined : "250vh" }}>
      <figure aria-label={label} className={cn("flex flex-col justify-center", !reduce && "sticky top-0 h-[100svh] min-h-[640px] pt-16")}>
        <div ref={host} className="relative">
          {svg}
          <div className="relative grid grid-cols-5 items-center gap-10">
            {[0, 1, 2, 3, 4].map((k) => (
              <div key={k} className="flex flex-col justify-center gap-3">
                {byStage(k).map((node) => nodeBox(node, byStage(k).length > 2))}
              </div>
            ))}
          </div>
        </div>
        {reduce ? (
          <div className="mt-12 grid grid-cols-5 gap-10">
            {captions.map((c, k) => <p key={k} className="text-[14px] leading-6 text-text-secondary">{c}</p>)}
          </div>
        ) : (
          <>
            <div className="glass mx-auto mt-12 grid min-h-[6.5rem] w-full max-w-[46rem] place-items-center rounded-[24px] px-8 py-5 text-center" aria-hidden>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.p key={current} className="text-[19px] font-light leading-8 text-foreground"
                  initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6, transition: { duration: 0.16, ease: CURVE.out } }}
                  transition={{ duration: 0.22, ease: CURVE.out }}>
                  {captions[current]}
                </motion.p>
              </AnimatePresence>
            </div>
            <ol className="sr-only">
              {captions.map((c, k) => <li key={k}>{c}</li>)}
            </ol>
          </>
        )}
      </figure>
    </div>
  );
}
