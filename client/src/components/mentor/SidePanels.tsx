// The graphs either side of the conversation, drawn from the plan on screen. Each figure is tied to
// the answers: it lights when a quoted figure it shows is hovered, and clicking it asks about it.
import { useId, type ReactNode } from "react";
import type { PlanResult } from "@shared/model/planner";
import { mentorFacts, type MentorContext } from "@shared/mentor";
import { Capsule, type Tone } from "@/components/ui/capsule";
import { ArcDial } from "@/components/ui/arc-dial";
import { Gauge } from "@/components/ui/glass";
import { Odometer } from "@/components/ui/odometer";
import { fmt } from "@/lib/energy";
import { cn } from "@/lib/utils";
import { COLOR, SocStrip, WeekDispatch } from "./charts";
import { weekRows } from "./derive";
import { litRing, useLit } from "./highlight";

type Ask = (question: string) => void;

const QUESTIONS = {
  dispatch: "Why this mix of solar and wind?",
  curtailment: "How much solar and wind is curtailed?",
  soc: "What does the battery do?",
  noBattery: "Why does it build no battery?",
  grid: "When does it import from the grid?",
  reliability: "How reliable is it?",
  renewables: "How does it reach this renewable share?",
  cost: "What drives the cost?",
  co2: "How much CO₂ does it save?",
  solar: "Why this much solar?",
  wind: "Why this much wind?",
};

function Panel({ title, note, action, children, className }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("glass rounded-[24px] px-4 pb-4 pt-3.5", className)}>
      <div className="mb-2.5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={id} className="text-[15px] font-normal leading-5 text-foreground">{title}</h2>
          {note && <p className="mt-0.5 text-[12px] leading-4 text-muted-foreground">{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function AskPill({ topic, onClick }: { topic: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Ask EnerJeePT about ${topic}`}
      className="h-7 shrink-0 rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.04)] px-3 text-[12px] text-text-secondary transition-colors hover:bg-[rgb(255_255_255/0.1)] hover:text-foreground">
      Ask
    </button>
  );
}

/** A week's tab: its month ("Apr" from "Summer (14-20 Apr)"), or its name if the label has no dates. */
const weekTab = (label: string) => /\(([^)]*)\)/.exec(label)?.[1].split(" ").pop() ?? label.split(" (")[0];

function WeekTabs({ weeks, value, onChange }: { weeks: { id: string; label: string }[]; value: number; onChange: (i: number) => void }) {
  return (
    <div role="radiogroup" aria-label="Modelled week" className="flex flex-wrap gap-1">
      {weeks.map((w, i) => {
        const on = value === i;
        return (
          <button key={w.id} type="button" role="radio" aria-checked={on} aria-label={w.label} title={w.label} onClick={() => onChange(i)}
            className={cn("h-7 rounded-full px-3 text-[12px] transition-colors duration-150",
              on ? "bg-primary-tint text-foreground shadow-[inset_0_0_0_1px_rgb(255_178_36/0.45)]" : "text-text-secondary hover:bg-[rgb(255_255_255/0.06)] hover:text-foreground")}>
            {weekTab(w.label)}
          </button>
        );
      })}
    </div>
  );
}

function Placeholder({ h }: { h: number }) {
  return <div className="rounded-[14px] bg-[rgb(255_255_255/0.04)]" style={{ height: h }} aria-hidden />;
}

/** A line that reads as a figure and asks about it when clicked. */
function FigureLine({ label, children, lit, onClick, aria }: { label: ReactNode; children: ReactNode; lit: boolean; onClick: () => void; aria: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={aria}
      className={cn("-mx-2 flex w-[calc(100%+1rem)] items-baseline justify-between gap-3 rounded-[12px] px-2 py-1.5 text-left hover:bg-[rgb(255_255_255/0.05)]", litRing(lit))}>
      <span className="text-[12.5px] text-text-secondary">{label}</span>
      <span className="text-[15px] text-foreground tabular">{children}</span>
    </button>
  );
}

const weekDates = (label: string, year?: string) => {
  const dates = label.split("(")[1]?.replace(")", "");
  return dates ? `${dates}${year ? ` ${year}` : ""}` : label;
};

export function LeftPanels({ plan, ctx, week, onWeek, onAsk, solving, className }: {
  plan: PlanResult | null; ctx: MentorContext | undefined; week: number; onWeek: (w: number) => void; onAsk: Ask; solving: boolean; className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const litDispatch = useLit("dispatch");
  const litCurtail = useLit("curtailment");
  const litSoc = useLit("soc");
  const litGrid = useLit("grid");
  const litReliability = useLit("reliability");
  const F = ctx ? mentorFacts(ctx) : {};

  // Placeholders are the height of the panels they stand for, so nothing moves when the plan arrives.
  if (!plan) {
    return (
      <div className={cn("space-y-3", className)}>
        <Panel title="The week, hour by hour" note={ctx ? "The hourly figures appear once the plan is solved in this browser." : "Solving the plan in your browser."}><Placeholder h={280} /></Panel>
        <Panel title="Battery charge, hour by hour"><Placeholder h={153} /></Panel>
        <Panel title="Grid imports"><Placeholder h={131} /></Panel>
      </div>
    );
  }

  const w = Math.min(week, plan.weeks.length - 1);
  const rows = weekRows(plan, w);
  const year = plan.dispatch.optimized[0]?.timestamp.slice(0, 4);
  const cap = plan.plan.optimized.batteryMWh;
  const reveal = `${plan.region.name}|${w}`;
  const o = plan.metrics.optimized;
  const limit = plan.region.gridImportLimitMW;

  return (
    <div className={cn("space-y-3 transition-opacity duration-150", solving && "opacity-80", className)}>
      <Panel title="The week, hour by hour" note={`${(plan.weeks[w]?.label ?? "").split(" (")[0]}, ${weekDates(plan.weeks[w]?.label ?? "", year)}`}
        action={<AskPill topic="the mix of solar and wind" onClick={() => onAsk(QUESTIONS.dispatch)} />}
        className={litRing(litDispatch)}>
        <WeekTabs weeks={plan.weeks} value={w} onChange={onWeek} />
        <div className="mt-2.5"><WeekDispatch rows={rows} revealKey={reveal} id={`wd${uid}`} /></div>
        <div className="mt-2 border-t border-hairline pt-1.5">
          <FigureLine label="Not used (curtailed)" lit={litCurtail} onClick={() => onAsk(QUESTIONS.curtailment)}
            aria={`Ask about curtailment: ${fmt.pct(o.curtailmentPct)} of possible solar and wind output is not used`}>
            <Odometer value={Math.round(o.curtailmentPct * 10) / 10} format={fmt.pct} />
          </FigureLine>
        </div>
      </Panel>

      <Panel title="Battery charge, hour by hour"
        note={cap > 1 ? <><Odometer value={Math.round(o.batteryCyclesPerYear)} format={fmt.int} /> full cycles a year</> : undefined}
        action={<AskPill topic="the battery" onClick={() => onAsk(cap > 1 ? QUESTIONS.soc : QUESTIONS.noBattery)} />}
        className={litRing(litSoc)}>
        {cap > 1 ? (
          <SocStrip rows={rows} capacity={cap} revealKey={reveal} id={`soc${uid}`} />
        ) : (
          <p className="text-[13px] leading-5 text-text-secondary">
            This plan builds no battery{ctx?.allowed && !ctx.allowed.storage ? ": storage is switched off for this run." : ": at this cost weight the optimiser found none worth its cost."}
          </p>
        )}
      </Panel>

      <Panel title="Grid imports"
        action={<AskPill topic="grid imports" onClick={() => onAsk(QUESTIONS.grid)} />}
        className={litRing(litGrid)}>
        <button type="button" onClick={() => onAsk(QUESTIONS.grid)} className="block w-full text-left"
          aria-label={`Ask about grid imports: peak ${fmt.mw(o.peakGridImportMW)} of the ${fmt.mw(limit)} connection, ${fmt.int(o.gridImportGWh)} GWh a year`}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[12.5px] text-text-secondary">Highest hour</span>
            <span className="text-[15px] tabular">
              <Odometer value={Math.round(o.peakGridImportMW)} format={fmt.mw} />
              <span className="ml-1.5 text-[12px] text-muted-foreground">of {fmt.mw(limit)}</span>
            </span>
          </div>
          <Gauge value={limit > 0 ? o.peakGridImportMW / limit : 0} ticks={30} color={COLOR.grid} className="mt-2"
            label={`Peak import ${Math.round((100 * o.peakGridImportMW) / Math.max(1, limit))}% of the connection`} />
          <div className="mt-2 flex items-baseline justify-between gap-3">
            <span className="text-[12.5px] text-text-secondary">A year</span>
            <span className="text-[15px] tabular">
              <Odometer value={Math.round(o.gridImportGWh)} format={(v) => `${fmt.int(v)} GWh`} />
              {F.gridShare && <span className="ml-1.5 text-[12px] text-muted-foreground">{F.gridShare.text} of demand</span>}
            </span>
          </div>
        </button>
        <div className="mt-2 border-t border-hairline pt-1.5">
          <FigureLine label="Met without diesel backup" lit={litReliability} onClick={() => onAsk(QUESTIONS.reliability)}
            aria={`Ask about reliability: ${o.reliabilityPct.toFixed(2)}% of demand met without diesel backup`}>
            <Odometer value={Math.round(o.reliabilityPct * 100) / 100} format={(v) => `${v.toFixed(2)}%`} />
          </FigureLine>
        </div>
      </Panel>
    </div>
  );
}

function CapsuleButton({ lit, onClick, aria, children, note }: { lit: boolean; onClick: () => void; aria: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div>
      <button type="button" onClick={onClick} aria-label={aria}
        className={cn("block w-full rounded-full text-left transition-transform duration-150 active:scale-[0.99]", litRing(lit))}>
        {children}
      </button>
      {note && <p className="mt-1 px-4 text-[12px] leading-4 text-muted-foreground tabular">{note}</p>}
    </div>
  );
}

const lower = (a: number, b: number) => (a < b ? "lower" : a > b ? "higher" : "the same");

export function RightPanels({ ctx, onAsk, solving, className }: { ctx: MentorContext | undefined; onAsk: Ask; solving: boolean; className?: string }) {
  const litRen = useLit("renewables");
  const litCost = useLit("cost");
  const litCo2 = useLit("co2");
  const litSolar = useLit("solar");
  const litWind = useLit("wind");
  const litBattery = useLit("battery");

  if (!ctx || typeof ctx.optimizedCost !== "number") {
    return (
      <div className={cn("space-y-3", className)}>
        <Panel title="Renewable share"><Placeholder h={152} /></Panel>
        <Panel title="Against the rule of thumb"><Placeholder h={486} /></Panel>
      </div>
    );
  }

  const F = mentorFacts(ctx);
  const share = ctx.renewableShare ?? 0;
  const kt = (t?: number) => Math.round(((t ?? 0) / 1000) * 10) / 10;
  const build: { key: "solar" | "wind" | "battery"; tone: Tone; label: string; value: number; unit: string; base?: number; limit?: number; lit: boolean; q: string }[] = [
    { key: "solar", tone: "solar", label: "New solar", value: ctx.newSolarMW ?? 0, unit: "MW", base: ctx.baselineSolarMW, limit: ctx.maxNew?.solarMW, lit: litSolar, q: QUESTIONS.solar },
    { key: "wind", tone: "wind", label: "New wind", value: ctx.newWindMW ?? 0, unit: "MW", base: ctx.baselineWindMW, limit: ctx.maxNew?.windMW, lit: litWind, q: QUESTIONS.wind },
    { key: "battery", tone: "battery", label: "Batteries", value: ctx.batteryMWh ?? 0, unit: "MWh", base: 0, limit: ctx.maxNew?.batteryMWh, lit: litBattery, q: (ctx.batteryMWh ?? 0) >= 1 ? QUESTIONS.soc : QUESTIONS.noBattery },
  ];

  return (
    <div className={cn("space-y-3 transition-opacity duration-150", solving && "opacity-80", className)}>
      <Panel title="Renewable share" note="Demand met by solar, wind and hydro" className={litRing(litRen)}>
        <button type="button" onClick={() => onAsk(QUESTIONS.renewables)} className="block w-full rounded-[18px] text-left"
          aria-label={`Ask about the renewable share: ${fmt.pct(share)} of demand, against ${fmt.pct(ctx.baselineRenewableShare ?? 0)} for the rule of thumb`}>
          <ArcDial value={share / 100} tone="amber" className="mx-auto max-w-[236px]"
            label={<Odometer value={Math.round(share * 10) / 10} format={fmt.pct} />}
            caption={typeof ctx.baselineRenewableShare === "number" ? `Rule of thumb ${fmt.pct(ctx.baselineRenewableShare)}` : undefined} />
        </button>
      </Panel>

      <Panel title="Against the rule of thumb" note={F.weight ? `Cost weight ${F.weight.text}` : undefined}>
        <div className="space-y-3">
          <CapsuleButton lit={litCost} onClick={() => onAsk(QUESTIONS.cost)}
            aria={`Ask about the cost: ${fmt.rs(ctx.optimizedCost)} per MWh, against ${fmt.rs(ctx.baselineCost ?? 0)} for the rule of thumb`}
            note={typeof ctx.baselineCost === "number" ? <>Rule of thumb {fmt.rs(ctx.baselineCost)}{F.costDiffPct ? `, ${F.costDiffPct.text} ${lower(ctx.optimizedCost, ctx.baselineCost)}` : ""}</> : undefined}>
            <Capsule size="sm" label="Cost per MWh" value={<Odometer value={Math.round(ctx.optimizedCost)} format={fmt.rs} />} />
          </CapsuleButton>
          {typeof ctx.optimizedEmissions === "number" && (
            <CapsuleButton lit={litCo2} onClick={() => onAsk(QUESTIONS.co2)}
              aria={`Ask about CO₂: ${fmt.one(kt(ctx.optimizedEmissions))} kt a year, against ${fmt.one(kt(ctx.baselineEmissions))} kt for the rule of thumb`}
              note={typeof ctx.baselineEmissions === "number" ? <>Rule of thumb {fmt.one(kt(ctx.baselineEmissions))} kt{F.co2DiffPct ? `, ${F.co2DiffPct.text} ${lower(ctx.optimizedEmissions, ctx.baselineEmissions)}` : ""}</> : undefined}>
              <Capsule size="sm" label="CO₂ a year" value={<Odometer value={kt(ctx.optimizedEmissions)} format={(v) => `${fmt.one(v)} kt`} />} />
            </CapsuleButton>
          )}
        </div>
        <h3 className="mb-2 mt-4 border-t border-hairline pt-3 text-[13px] font-normal text-text-secondary">What to build</h3>
        <div className="space-y-3">
          {build.map((b) => (
            <CapsuleButton key={b.key} lit={b.lit} onClick={() => onAsk(b.q)}
              aria={`Ask about ${b.label.toLowerCase()}: ${fmt.int(b.value)} ${b.unit}${typeof b.base === "number" ? `, against ${fmt.int(b.base)} ${b.unit} for the rule of thumb` : ""}`}
              note={<>Rule of thumb {typeof b.base === "number" && b.base >= 1 ? `${fmt.int(b.base)} ${b.unit}` : "none"}{typeof b.limit === "number" ? `, limit ${fmt.int(b.limit)} ${b.unit}` : ""}</>}>
              <Capsule size="sm" tone={b.tone} label={b.label}
                value={<Odometer value={Math.round(b.value)} format={(v) => `${fmt.int(v)} ${b.unit}`} />}
                level={typeof b.limit === "number" && b.limit > 0 ? b.value / b.limit : undefined} />
            </CapsuleButton>
          ))}
        </div>
      </Panel>
    </div>
  );
}
