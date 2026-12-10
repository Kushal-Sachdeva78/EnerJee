import { Odometer } from "@/components/ui/odometer";
import { PLAN_COLORS, SOURCES, fmt } from "@/lib/energy";
import { clamp01 } from "@/lib/motion";
import type { ScenarioResult } from "@/lib/solver";
import { joinWords } from "./format";
import { KeyDot } from "./Meters";

const COLOR = Object.fromEntries(SOURCES.map((s) => [s.key, s.color])) as Record<string, string>;
const MOVE = "transform 300ms cubic-bezier(0.77,0,0.175,1)";

/**
 * What HiGHS builds for the city as it is (grey) and for the city with the changes (amber), each on a
 * track that runs to the region's build limit: a dumbbell per technology.
 */
export function BuildChange({ result }: { result: ScenarioResult }) {
  const a = result.after.plan.optimized;
  const b = result.before.plan.optimized;
  const reg = result.region;
  const rows = [
    { key: "solar", label: "New solar", unit: "MW", now: a.newSolarMW, was: b.newSolarMW, limit: reg.maxNew.solarMW, today: reg.existing.solarMW, dot: COLOR.solar },
    { key: "wind", label: "New wind", unit: "MW", now: a.newWindMW, was: b.newWindMW, limit: reg.maxNew.windMW, today: reg.existing.windMW, dot: COLOR.wind },
    { key: "battery", label: "Battery", unit: "MWh", now: a.batteryMWh, was: b.batteryMWh, limit: reg.maxNew.batteryMWh, today: 0, dot: COLOR.batteryDischarge },
  ].filter((r) => r.limit > 0 || r.now > 0.5 || r.was > 0.5);

  const moved = rows
    .map((r) => ({ r, d: r.now - r.was }))
    .filter(({ r, d }) => Math.abs(d) > Math.max(1, 0.01 * Math.max(r.now, r.was)));
  const words = moved.map(({ r, d }) => `${fmt.int(Math.abs(d))} ${r.unit} ${d > 0 ? "more" : "less"} ${r.key === "battery" ? "battery" : r.key}`);
  const hours = (mwh: number, mw: number) => (mw > 0.5 ? mwh / mw : 0);

  return (
    <section aria-labelledby="build-title" className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="build-title" className="text-[20px] font-light tracking-[-0.01em]">What to build</h2>
        <ul className="flex flex-wrap gap-x-3.5 text-[12px] text-text-secondary" aria-label="Legend">
          <li className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: PLAN_COLORS.baseline }} aria-hidden />As it is</li>
          <li className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: PLAN_COLORS.optimized }} aria-hidden />With the changes</li>
        </ul>
      </div>
      <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
        On top of what the region has today; each track runs to the most the region can add.
      </p>
      <ul className="mt-5 space-y-5">
        {rows.map((r) => {
          const p0 = clamp01(r.limit > 0 ? r.was / r.limit : 0);
          const p1 = clamp01(r.limit > 0 ? r.now / r.limit : 0);
          const lo = Math.min(p0, p1), hi = Math.max(p0, p1);
          return (
            <li key={r.key} aria-label={`${r.label}: ${fmt.int(r.now)} ${r.unit} with the changes, ${fmt.int(r.was)} ${r.unit} as it is, of ${fmt.int(r.limit)} ${r.unit} the region can add`}>
              <div className="flex items-baseline justify-between gap-3" aria-hidden>
                <span className="flex items-center gap-1.5 text-[14px]">
                  <KeyDot color={r.dot} />{r.label}
                  <span className="text-[12px] text-muted-foreground">{r.unit}{r.today > 0 ? `, ${fmt.int(r.today)} today` : ""}</span>
                </span>
                <span className="flex items-baseline gap-2">
                  <span className="text-[12px] text-muted-foreground tabular">as it is {fmt.int(r.was)}</span>
                  <span className="text-[17px] font-light"><Odometer value={Math.round(r.now)} format={fmt.int} /></span>
                </span>
              </div>
              <div className="relative mt-2 h-5" aria-hidden>
                <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[rgb(255_255_255/0.14)]" />
                <div className="absolute right-0 top-1/2 h-2.5 w-px -translate-y-1/2 bg-[rgb(255_255_255/0.4)]" />
                <div className="absolute inset-0 origin-left" style={{ transform: `translateX(${(lo * 100).toFixed(2)}%) scaleX(${(hi - lo).toFixed(4)})`, transition: MOVE }}>
                  <div className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-[rgb(255_255_255/0.45)]" />
                </div>
                <div className="absolute inset-0" style={{ transform: `translateX(${(p0 * 100).toFixed(2)}%)`, transition: MOVE }}>
                  <span className="absolute left-0 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[#0e1012]" style={{ background: PLAN_COLORS.baseline }} />
                </div>
                <div className="absolute inset-0" style={{ transform: `translateX(${(p1 * 100).toFixed(2)}%)`, transition: MOVE }}>
                  <span className="absolute left-0 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[#0e1012]" style={{ background: PLAN_COLORS.optimized }} />
                </div>
              </div>
              <div className="mt-0.5 flex justify-between text-[11px] text-muted-foreground tabular" aria-hidden>
                <span>0</span><span>{fmt.int(r.limit)} {r.unit} the region can add</span>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-5 text-[13px] leading-5 text-text-secondary">
        {words.length
          ? <>With the changes, HiGHS builds {joinWords(words, ", ", " and ")} than for the city as it is.</>
          : <>The changes leave what to build within one per cent of the plan for the city as it is.</>}
        {a.batteryMW > 0.5 && <> The battery can deliver {fmt.int(a.batteryMW)} MW, {hours(a.batteryMWh, a.batteryMW).toFixed(1)} hours at full power{b.batteryMW > 0.5 ? ` (as it is, ${fmt.int(b.batteryMW)} MW for ${hours(b.batteryMWh, b.batteryMW).toFixed(1)} hours)` : ""}.</>}
      </p>
    </section>
  );
}
