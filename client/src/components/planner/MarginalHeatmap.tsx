import { useMemo, useState } from "react";
import type { PlanResult } from "@shared/model/planner";
import { fmt } from "@/lib/energy";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CAP = 16000;

/**
 * One hue for magnitude, dark to light on the dark panel: the value of energy rises toward amber.
 * A gentle curve keeps the common grid-priced hours mid-tone, so the scarce ones stand out.
 */
function color(v: number) {
  const t = Math.max(0, Math.min(1, v / CAP));
  return `color-mix(in oklch, #ffb224 ${Math.round(5 + 95 * Math.pow(t, 1.7))}%, #17191c)`;
}

/**
 * What one more MWh is worth in each modelled hour (the dual of that hour's energy balance), laid out
 * as day against hour of day, so the daily rhythm and the scarce evening hours stand out.
 */
export default function MarginalHeatmap({ plan }: { plan: PlanResult }) {
  const [hover, setHover] = useState<{ d: number; h: number } | null>(null);
  const grid = useMemo(() => {
    const rows = plan.dispatch.optimized;
    const days: { week: number; label: string; values: number[]; ts: string }[] = [];
    for (let i = 0; i < rows.length; i += 24) {
      const day = rows.slice(i, i + 24);
      const d = new Date(day[0].timestamp + ":00Z");
      days.push({ week: day[0].week, label: DAYS[d.getUTCDay()], values: day.map((r) => r.marginalValue), ts: day[0].timestamp.slice(0, 10) });
    }
    return days;
  }, [plan]);

  const cell = hover ? grid[hover.d] : null;
  const value = cell && hover ? cell.values[hover.h] : null;

  return (
    <figure className="min-w-0">
      <figcaption>
        <h2 className="text-[17px]">What one more MWh is worth, hour by hour</h2>
        <p className="text-[13px] text-muted-foreground">
          The dual of each hour's energy balance, in ₹ per MWh with CO₂ at {fmt.rs(plan.solver.impliedCarbonPriceRsPerTonne)} a tonne. Dark hours have spare clean energy;
          bright ones are where the grid limit or an empty battery binds. Values above {fmt.rs(CAP)} show at full brightness.
        </p>
      </figcaption>
      <div className="mt-4 grid grid-cols-[88px_minmax(0,1fr)] gap-x-2">
        <div />
        <div className="grid grid-cols-24 text-[10px] text-muted-foreground" style={{ gridTemplateColumns: "repeat(24,minmax(0,1fr))" }} aria-hidden>
          {Array.from({ length: 24 }, (_, h) => <span key={h} className="text-center">{h % 3 === 0 ? `${String(h).padStart(2, "0")}` : ""}</span>)}
        </div>
        {grid.map((day, d) => {
          const weekStart = d === 0 || grid[d - 1].week !== day.week;
          return (
            <div key={day.ts} className="contents">
              <div className={`flex items-center justify-between pr-1 text-[11px] text-muted-foreground ${weekStart && d > 0 ? "mt-2" : ""}`}>
                <span className="truncate">{weekStart ? plan.weeks[day.week].label.split(" (")[0] : ""}</span>
                <span>{day.label}</span>
              </div>
              <div className={`grid gap-[2px] ${weekStart && d > 0 ? "mt-2" : ""}`} style={{ gridTemplateColumns: "repeat(24,minmax(0,1fr))" }}>
                {day.values.map((v, h) => (
                  <span
                    key={h}
                    className="block h-[14px] rounded-[2px] outline-offset-0"
                    style={{ background: color(v), outline: hover && hover.d === d && hover.h === h ? "1.5px solid #f1f2f3" : "none" }}
                    onPointerEnter={() => setHover({ d, h })}
                    onPointerLeave={() => setHover(null)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[12px]">
        <div className="flex items-center gap-2 text-muted-foreground" aria-hidden>
          <span>₹0</span>
          <span className="h-2 w-40 rounded-full" style={{ background: `linear-gradient(to right, ${color(0)}, ${color(CAP / 2)}, ${color(CAP)})` }} />
          <span>{fmt.rs(CAP)}+</span>
        </div>
        <p className="text-text-secondary tabular" aria-live="polite">
          {cell && hover && value !== null
            ? `${cell.label} ${cell.ts.slice(8)} ${new Date(cell.ts + "T00:00:00Z").toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}, ${String(hover.h).padStart(2, "0")}:00: ${fmt.rs(value)} per MWh`
            : "Point at an hour to read its value"}
        </p>
      </div>
    </figure>
  );
}
