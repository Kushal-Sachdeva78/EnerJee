import { useEffect, useMemo, useRef, useState } from "react";
import { Area, ComposedChart, CartesianGrid, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Pause, Play } from "lucide-react";
import type { PlanResult } from "@shared/model/planner";
import { FluidTabs } from "@/components/fluid-tabs";
import { CHART, SOURCES, fmt } from "@/lib/energy";
import { Odometer } from "@/components/ui/odometer";
import { Gauge } from "@/components/ui/glass";
import Legend from "./Legend";

type Row = PlanResult["dispatch"]["optimized"][number] & { charge: number };
const BATTERY = SOURCES.find((s) => s.key === "batteryDischarge")!.color;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function DispatchTooltip({ active, payload, label }: { active?: boolean; payload?: { payload: Row }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const rows = [
    ...SOURCES.map((s) => ({ label: s.label, color: s.color, value: row[s.key] as number })),
    { label: "Battery charging", color: BATTERY, value: -row.batteryCharge },
  ].filter((r) => Math.abs(r.value) > 0.5);
  return (
    <div className="min-w-[210px] rounded-lg border border-hairline-strong bg-[#1a1c1f] px-3 py-2 text-[13px] shadow-xl">
      <p className="mb-1">{label}</p>
      <p className="tabular mb-1 flex justify-between gap-4"><span>Demand</span><span>{fmt.mw(row.demand)}</span></p>
      {rows.map((r) => (
        <p key={r.label} className="tabular flex items-center justify-between gap-4 text-text-secondary">
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px]" style={{ background: r.color }} />{r.label}</span>
          <span>{fmt.mw(r.value)}</span>
        </p>
      ))}
      {row.curtailed > 0.5 && <p className="tabular mt-1 text-muted-foreground">Curtailed {fmt.mw(row.curtailed)}</p>}
    </div>
  );
}

interface Props {
  plan: PlanResult;
  week: number;
  onWeek: (w: number) => void;
  which: "optimized" | "baseline";
  onWhich: (w: "optimized" | "baseline") => void;
  solving: boolean;
}

/** Hours played per second when the week runs. */
const SPEED = 8;

export default function DispatchFigure({ plan, week, onWeek, which, onWhich, solving }: Props) {
  const rows: Row[] = useMemo(
    () => plan.dispatch[which].filter((r) => r.week === week).map((r) => ({ ...r, charge: -r.batteryCharge })),
    [plan, which, week],
  );
  const weekLabel = plan.weeks[week].label;
  const [hour, setHour] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const clock = useRef({ last: 0, acc: 0 });

  // Play the week: a cursor walks the hours and the readout follows.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    clock.current.last = performance.now();
    const tick = (now: number) => {
      const c = clock.current;
      c.acc += ((now - c.last) / 1000) * SPEED;
      c.last = now;
      if (c.acc >= 1) {
        const step = Math.floor(c.acc);
        c.acc -= step;
        setHour((h) => {
          const next = (h ?? -1) + step;
          if (next >= rows.length - 1) { setPlaying(false); return rows.length - 1; }
          return next;
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, rows.length]);

  useEffect(() => { setPlaying(false); setHour(null); }, [week, which, plan.region.name]);

  const row = hour !== null ? rows[Math.min(hour, rows.length - 1)] : null;
  const cap = plan.plan[which].batteryMWh;
  const toggle = () => {
    if (playing) { setPlaying(false); return; }
    if (hour === null || hour >= rows.length - 1) setHour(0);
    setPlaying(true);
  };

  return (
    <figure className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <figcaption>
          <h2 className="text-[17px]">Hour by hour, {weekLabel.split(" (")[0].toLowerCase()} week</h2>
          <p className="text-[13px] text-muted-foreground">
            {weekLabel.split("(")[1]?.replace(")", "")} {rows[0]?.timestamp.slice(0, 4)}. Supply above zero, battery charging below; the line is demand.
          </p>
        </figcaption>
        <FluidTabs
          size="sm"
          label="Plan shown"
          value={which}
          onChange={(v) => onWhich(v as "optimized" | "baseline")}
          tabs={[{ id: "optimized", label: "Optimised" }, { id: "baseline", label: "Rule of thumb" }]}
        />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <FluidTabs
          label="Week"
          value={String(week)}
          onChange={(v) => onWeek(Number(v))}
          tabs={plan.weeks.map((w, i) => ({ id: String(i), label: w.label.split(" (")[0] }))}
        />
        <Legend items={[...SOURCES.map((s) => ({ label: s.label, color: s.color })), { label: "Demand", color: CHART.ink, line: true }]} />
      </div>
      <div className={`mt-4 h-[320px] transition-opacity duration-150 ${solving ? "opacity-70" : "opacity-100"}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} stackOffset="sign">
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="time" interval={23} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: CHART.muted }}
              tickFormatter={(t: string) => t.split(" ")[0]} />
            <YAxis tickLine={false} axisLine={false} width={48} tick={{ fontSize: 12, fill: CHART.muted }}
              tickFormatter={(v: number) => fmt.int(v)} />
            {!playing && <Tooltip content={<DispatchTooltip />} cursor={{ stroke: CHART.ink, strokeOpacity: 0.25 }} />}
            <ReferenceLine y={0} stroke={CHART.zero} />
            {SOURCES.map((s) => (
              <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stackId="supply"
                stroke="#141619" strokeWidth={0.6} fill={s.color} fillOpacity={0.92} isAnimationActive={false} />
            ))}
            <Area type="monotone" dataKey="charge" name="Battery charging" stackId="charge"
              stroke="#141619" strokeWidth={0.6} fill={BATTERY} fillOpacity={0.4} isAnimationActive={false} />
            <Line type="monotone" dataKey="demand" name="Demand" stroke={CHART.ink} strokeWidth={1.75} dot={false} isAnimationActive={false} />
            {row && <ReferenceLine x={row.time} stroke="#ffb224" strokeWidth={1.5} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Play the week: the plan's own hourly schedule, read out as it runs */}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-hairline pt-3">
        <button type="button" onClick={toggle} aria-pressed={playing}
          className="inline-flex h-9 items-center gap-2 rounded-md bg-[rgb(255_255_255/0.08)] px-3 text-[13px] text-foreground transition-colors hover:bg-[rgb(255_255_255/0.14)]">
          {playing ? <Pause className="h-3.5 w-3.5" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
          {playing ? "Pause" : hour === null ? "Play the week" : "Play"}
        </button>
        <label className="flex min-w-[160px] flex-1 items-center gap-3 text-[12px] text-muted-foreground">
          <span className="sr-only">Hour of the week</span>
          <input type="range" min={0} max={rows.length - 1} step={1} value={hour ?? 0}
            onChange={(e) => { setPlaying(false); setHour(Number(e.target.value)); }}
            className="h-1 w-full cursor-pointer accent-[#ffb224]" />
        </label>
        <span className="text-[12px] text-muted-foreground tabular">
          {row ? `${DAYS[new Date(row.timestamp + ":00Z").getUTCDay()]} ${row.timestamp.slice(11, 16)}` : "MW, local solar time"}
        </span>
      </div>
      {row && (
        <div className="mt-3 grid grid-cols-3 gap-x-4 gap-y-3 text-[12px] sm:grid-cols-6">
          {([["Demand", row.demand], ["Solar", row.solar], ["Wind", row.wind], ["Grid", row.grid], ["Battery", row.batteryDischarge - row.batteryCharge]] as const).map(([k, v]) => (
            <div key={k}>
              <div className="text-muted-foreground">{k}</div>
              <Odometer value={Math.round(v)} format={(n) => `${fmt.int(n)} MW`} className="text-[15px] text-foreground" />
            </div>
          ))}
          <div>
            <div className="text-muted-foreground">Battery charge</div>
            {cap > 1 ? (
              <>
                <Odometer value={Math.round((100 * row.soc) / cap)} format={(n) => `${n}%`} className="text-[15px] text-foreground" />
                <Gauge value={row.soc / cap} ticks={12} color={BATTERY} className="mt-1" label={`Battery ${Math.round((100 * row.soc) / cap)}% full`} />
              </>
            ) : <span className="text-[15px] text-muted-foreground">none</span>}
          </div>
        </div>
      )}
    </figure>
  );
}
