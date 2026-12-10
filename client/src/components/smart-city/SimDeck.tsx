import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Capsule } from "@/components/ui/capsule";
import { Odometer } from "@/components/ui/odometer";
import { FluidTabs } from "@/components/fluid-tabs";
import { CHART, SOURCES, fmt } from "@/lib/energy";
import { prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import type { ScenarioResult } from "@/lib/solver";
import { hourlyLedger, niceDomain, runningTotals, weekIndices, type Row } from "./derive";
import { clockOf, dayMonth, dayName, weekName, weekSpan } from "./format";
import { Meters, AsIsKey, type MeterSpec } from "./Meters";
import { BatteryTank } from "./BatteryTank";
import { WeekTimeline } from "./WeekTimeline";

/**
 * Playback speeds, in modelled hours a second. At the default of 2 each hour lasts 500 ms, so the
 * rolling digits (340 ms) settle before the next hour.
 */
const SPEEDS = [1, 2, 4, 8];
const SOLAR = SOURCES.find((s) => s.key === "solar")!.color;

interface Props {
  result: ScenarioResult;
  /** A newer plan is being solved: the deck holds this one, dimmed. */
  stale: boolean;
  week: number;
  onWeek: (w: number) => void;
  /** Each hour's solar output per MW installed (0 to 1), and how long the map should take to follow. */
  onSun?: (solarCF: number, ms: number) => void;
}

/** The two-line label used inside the deck's capsules. */
function Stack({ top, bottom }: { top: ReactNode; bottom: ReactNode }) {
  return (
    <span className="flex flex-col items-end leading-4">
      <span className="text-foreground">{top}</span>
      <span className="text-muted-foreground">{bottom}</span>
    </span>
  );
}

/**
 * The simulation: the chosen week runs hour by hour from the changed plan's own hourly dispatch, with
 * the city as it is alongside. Meters, battery and running totals follow the clock; the timeline is
 * also the scrubber. Playback starts by itself unless the reader prefers reduced motion.
 */
export function SimDeck({ result, stale, week, onWeek, onSun }: Props) {
  const reduce = useMemo(() => prefersReducedMotion(), []);
  const [hour, setHour] = useState(0);
  const [loops, setLoops] = useState(0);
  const [playing, setPlaying] = useState(!reduce);
  const [speed, setSpeed] = useState(2);
  const hourRef = useRef(0);
  const prevHour = useRef(0);
  const prevData = useRef<{ result: ScenarioResult; week: number }>({ result, week });
  const resume = useRef(false);

  const wk = useMemo(() => {
    const idx = weekIndices(result.after, week);
    const A = result.after.dispatch.optimized, B = result.before.dispatch.optimized;
    const s = result.series;
    const pick = (a: number[]) => idx.map((i) => a[i] ?? 0);
    const after = idx.map((i) => A[i]);
    const before = idx.map((i) => B[i]);
    return {
      n: idx.length,
      after,
      before,
      demandAfter: after.map((r) => r.demand),
      demandBefore: before.map((r) => r.demand),
      timestamps: after.map((r) => r.timestamp),
      ev: pick(s.evMW),
      roof: pick(s.rooftopOutputMW),
      cf: pick(s.solarCF),
      totalsA: runningTotals(hourlyLedger(result.after, s.rooftopUsedMW), idx),
      totalsB: runningTotals(hourlyLedger(result.before), idx),
    };
  }, [result, week]);
  const n = wk.n;
  const h = Math.min(hour, Math.max(0, n - 1));

  // The clock: a steady loop of hours, the week repeating (the plan's battery is cyclic in each week).
  useEffect(() => {
    if (!playing || n === 0) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const tick = (now: number) => {
      acc += (Math.min(250, now - last) / 1000) * speed;
      last = now;
      if (acc >= 1) {
        const step = Math.floor(acc);
        acc -= step;
        let next = hourRef.current + step;
        if (next >= n) { next %= n; setLoops((l) => l + 1); }
        hourRef.current = next;
        setHour(next);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, n]);

  // The space bar plays and pauses, unless a control that uses the space bar has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " " || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, button, a, [role=slider], [role=radio], [role=combobox], [role=option], [role=menuitem], [contenteditable]")) return;
      e.preventDefault();
      setPlaying((p) => !p);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const seek = (to: number) => {
    const v = Math.max(0, Math.min(n - 1, Math.round(to)));
    hourRef.current = v;
    setHour(v);
  };
  const toggle = () => setPlaying((p) => !p);

  // Glide between consecutive hours while playing; ease to a re-planned result or another week; jump
  // on a seek or with reduced motion.
  const delta = n ? (h - prevHour.current + n) % n : 0;
  const advancing = playing && !reduce && delta >= 1 && delta <= 3;
  const newData = prevData.current.result !== result || prevData.current.week !== week;
  const stepMs = advancing ? Math.round((delta * 1000) / speed) : newData && !reduce ? 320 : 0;
  const glideMs = advancing && h > prevHour.current ? stepMs : 0;
  useEffect(() => { prevHour.current = h; prevData.current = { result, week }; });

  // The map follows the sun: each hour's solar output per MW installed.
  const cfNow = wk.cf[h] ?? 0;
  useEffect(() => { onSun?.(cfNow, advancing ? stepMs : 400); }, [cfNow, h, week, onSun]); // eslint-disable-line react-hooks/exhaustive-deps

  const meters = useMemo<MeterSpec[]>(() => {
    const list: MeterSpec[] = [{
      key: "demand", label: "Demand", dot: CHART.ink, group: "zone",
      now: wk.after.map((r) => r.demand), was: wk.before.map((r) => r.demand),
    }];
    for (const s of SOURCES) {
      const now = wk.after.map((r) => r[s.key]);
      const was = wk.before.map((r) => r[s.key]);
      if (now.some((v) => v > 0.5) || was.some((v) => v > 0.5)) list.push({ key: s.key, label: s.label, dot: s.color, group: "zone", now, was });
    }
    if (result.levers.rooftopSolarMW > 0) list.push({ key: "rooftop", label: "Rooftop solar", dot: SOLAR, hollow: true, group: "city", now: wk.roof, was: null });
    if (result.levers.evMWhPerDay > 0) list.push({ key: "ev", label: "EV charging", dot: null, group: "city", now: wk.ev, was: null });
    return list;
  }, [wk, result.levers]);
  const scale = useMemo(() => {
    let max = 1;
    for (const m of meters) for (const v of [...m.now, ...(m.was ?? [])]) if (v > max) max = v;
    return niceDomain(0, max, 4);
  }, [meters]);

  if (n === 0) return null;
  const rowA = wk.after[h], rowB = wk.before[h];
  const ts = rowA.timestamp;
  const firstTs = wk.after[0].timestamp, lastTs = wk.after[n - 1].timestamp;
  const label = result.weeks[week]?.label ?? "";
  const span = weekSpan(firstTs, lastTs, result.year);
  const costA = wk.totalsA.cost[h], costB = wk.totalsB.cost[h];
  const co2A = wk.totalsA.co2[h], co2B = wk.totalsB.co2[h];
  const crore = (rs: number) => Math.round(rs / 1e6) / 10;
  const capNow = result.after.plan.optimized.batteryMWh;
  const capWas = result.before.plan.optimized.batteryMWh;

  return (
    <section aria-labelledby="sim-title" className="glass-strong overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          <h2 id="sim-title" className="text-[17px]">The week, hour by hour</h2>
          <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">
            {weekName(label)}, {span}. The map behind brightens and darkens with each hour's sunshine.
          </p>
        </div>
        <FluidTabs size="sm" label="Week" value={String(week)} onChange={(v) => onWeek(Number(v))}
          tabs={result.weeks.map((w, i) => ({ id: String(i), label: weekName(w.label) }))} />
      </div>

      <div className={cn("grid gap-6 px-5 py-5 transition-opacity duration-150 sm:px-6 xl:grid-cols-[minmax(0,1fr)_320px]", stale && "opacity-70")}>
        <Meters specs={meters} hour={h} scale={scale} ms={stepMs} />
        <div className="grid content-start gap-3 sm:grid-cols-2 xl:grid-cols-1">
          <Capsule
            className="text-[26px]"
            value={<Odometer value={loops * n + h} format={(v) => clockOf(wk.after[((v % n) + n) % n].timestamp)} />}
            label={<Stack top={dayName(ts)} bottom={dayMonth(ts)} />}
          />
          <BatteryTank capNow={capNow} capWas={capWas} socNow={rowA.soc} socWas={rowB.soc}
            charge={rowA.batteryCharge} discharge={rowA.batteryDischarge} ms={stepMs} />
          <Capsule
            className="text-[26px]"
            value={<Odometer value={crore(costA)} format={(v) => `₹${fmt.one(v)}`} />}
            unit="crore"
            label={<Stack top="Cost so far this week" bottom={<span className="inline-flex items-center gap-1"><AsIsKey />as it is ₹{fmt.one(crore(costB))} crore</span>} />}
          />
          <Capsule
            className="text-[26px]"
            value={<Odometer value={Math.round(co2A)} format={fmt.int} />}
            unit="t CO₂"
            label={<Stack top="CO₂ so far this week" bottom={<span className="inline-flex items-center gap-1"><AsIsKey />as it is {fmt.int(co2B)} t</span>} />}
          />
        </div>
      </div>

      <div className="border-t border-hairline px-5 pb-5 pt-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Button onClick={toggle} variant={playing ? "secondary" : "default"} size="sm" className="min-w-[92px]"
            aria-label={playing ? "Pause the week" : "Play the week"}>
            {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
            {playing ? "Pause" : "Play"}
          </Button>
          <FluidTabs size="sm" label="Hours played a second" value={String(speed)} onChange={(v) => setSpeed(Number(v))}
            tabs={SPEEDS.map((s) => ({ id: String(s), label: `${s} h/s` }))} />
          <span className="hidden text-[12px] text-muted-foreground md:inline">
            The space bar plays and pauses. Drag along the week, or use the arrow keys on it, to move through the hours.
          </span>
        </div>
        <WeekTimeline
          className="mt-4"
          before={wk.demandBefore}
          after={wk.demandAfter}
          cf={wk.cf}
          timestamps={wk.timestamps}
          hour={h}
          glideMs={glideMs}
          onSeek={seek}
          onScrub={(active) => {
            if (active) { resume.current = playing; setPlaying(false); }
            else if (resume.current) { resume.current = false; setPlaying(true); }
          }}
          onToggle={toggle}
          weekLabel={`${weekName(label)} week, ${span}`}
        />
        <WeekTable before={wk.before} after={wk.after} roof={wk.roof} ev={wk.ev} />
      </div>
    </section>
  );
}

/** The week as a table: every value the deck plays, without needing the animation or a pointer. */
function WeekTable({ before, after, roof, ev }: { before: Row[]; after: Row[]; roof: number[]; ev: number[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="mt-3 text-[13px]" onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer select-none text-text-secondary hover:text-foreground">The week as a table</summary>
      {open && (
        <div className="mt-2 max-h-[320px] overflow-auto rounded-xl border border-hairline">
          <table className="w-full min-w-[720px] border-collapse text-right text-[12px]">
            <caption className="sr-only">Each hour of the week, MW; battery in MWh</caption>
            <thead className="sticky top-0 bg-[#141619] text-muted-foreground">
              <tr>
                {["Hour", "Demand as it is", "Demand with the changes", "Solar", "Wind", "Grid import", "Battery out", "Battery in", "Battery stored", "Rooftop solar", "EV charging"].map((c, i) => (
                  <th key={c} scope="col" className={cn("px-2 py-1.5 font-normal", i === 0 && "text-left")}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular">
              {after.map((r, i) => (
                <tr key={r.timestamp} className="border-t border-hairline">
                  <th scope="row" className="px-2 py-1 text-left font-normal text-text-secondary">{dayName(r.timestamp).slice(0, 3)} {clockOf(r.timestamp)}</th>
                  <td className="px-2 py-1">{fmt.int(before[i].demand)}</td>
                  <td className="px-2 py-1">{fmt.int(r.demand)}</td>
                  <td className="px-2 py-1">{fmt.int(r.solar)}</td>
                  <td className="px-2 py-1">{fmt.int(r.wind)}</td>
                  <td className="px-2 py-1">{fmt.int(r.grid)}</td>
                  <td className="px-2 py-1">{fmt.int(r.batteryDischarge)}</td>
                  <td className="px-2 py-1">{fmt.int(r.batteryCharge)}</td>
                  <td className="px-2 py-1">{fmt.int(r.soc)}</td>
                  <td className="px-2 py-1">{fmt.int(roof[i])}</td>
                  <td className="px-2 py-1">{fmt.int(ev[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
