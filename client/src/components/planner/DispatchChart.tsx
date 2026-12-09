import { useMemo, useState } from "react";
import {
  Area, ComposedChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine,
} from "recharts";
import { CloudRain, Leaf, Snowflake, Sun } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FluidTabs } from "@/components/fluid-tabs";
import { AnimatedBackground } from "@/components/motion-primitives/animated-background";
import type { DispatchRow, PlanResponse } from "@shared/api-types";
import { SOURCES, fmt } from "@/lib/energy";
import SeriesLegend from "./SeriesLegend";

const WEEK_ICONS = [<Snowflake key="w" size={18} />, <Sun key="s" size={18} />, <CloudRain key="m" size={18} />, <Leaf key="p" size={18} />];

type PlanKey = "optimized" | "baseline";

function DispatchTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const row: DispatchRow & { charge: number } = payload[0].payload;
  const rows = [
    ...SOURCES.map((s) => ({ label: s.label, color: s.color, value: row[s.key as keyof DispatchRow] as number })),
    { label: "Battery charging", color: "#6a4ce2", value: -row.batteryCharge },
  ].filter((r) => Math.abs(r.value) > 0.5);
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md min-w-[190px]">
      <p className="font-medium mb-1">{label}</p>
      <p className="flex justify-between gap-4 mb-1"><span>Demand</span><span className="tabular-nums font-medium">{fmt.mw(row.demand)}</span></p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-[2px]" style={{ background: r.color }} />{r.label}</span>
          <span className="tabular-nums">{fmt.mw(r.value)}</span>
        </p>
      ))}
      {row.curtailed > 0.5 && <p className="mt-1 text-muted-foreground">Curtailed: {fmt.mw(row.curtailed)}</p>}
    </div>
  );
}

export default function DispatchChart({ plan }: { plan: PlanResponse }) {
  const [week, setWeek] = useState(0);
  const [which, setWhich] = useState<PlanKey>("optimized");

  const rows = useMemo(
    () => plan.dispatch[which].filter((r) => r.week === week).map((r) => ({ ...r, charge: -r.batteryCharge })),
    [plan, which, week],
  );

  const tabs = plan.weeks.map((w, i) => ({ id: String(i), label: w.label.split(" (")[0], icon: WEEK_ICONS[i] }));

  return (
    <Card>
      <CardHeader className="pb-3 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Hour by hour</CardTitle>
            <CardDescription>
              {plan.weeks[week].label}, 2023 weather. Every hour balances: supply above zero, battery charging below it.
            </CardDescription>
          </div>
          <div className="flex rounded-full border bg-muted/50 p-1 text-sm" role="radiogroup" aria-label="Plan shown">
            <AnimatedBackground
              defaultValue={which}
              onValueChange={(id) => id && setWhich(id as PlanKey)}
              className="rounded-full bg-background shadow-sm"
              transition={{ type: "spring", bounce: 0.2, duration: 0.3 }}
            >
              {(["optimized", "baseline"] as const).map((key) => (
                <button
                  key={key}
                  data-id={key}
                  type="button"
                  role="radio"
                  aria-checked={which === key}
                  className="px-3 py-1 rounded-full text-foreground/80 data-[checked=true]:text-foreground"
                  data-testid={`toggle-${key}`}
                >
                  {key === "optimized" ? "Optimised plan" : "Rule of thumb"}
                </button>
              ))}
            </AnimatedBackground>
          </div>
        </div>
        <FluidTabs tabs={tabs} defaultActive="0" onChange={(id) => setWeek(Number(id))} />
      </CardHeader>
      <CardContent className="space-y-3">
        <SeriesLegend items={[
          ...SOURCES.map((s) => ({ label: s.label, color: s.color })),
          { label: "Demand", color: "hsl(220 8% 15%)", line: true },
        ]} />
        <div className="h-[340px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} margin={{ top: 8, right: 12, left: 4, bottom: 0 }} stackOffset="sign">
              <CartesianGrid vertical={false} stroke="hsl(220 6% 88%)" />
              <XAxis dataKey="time" interval={23} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "hsl(220 6% 35%)" }}
                tickFormatter={(t: string) => t.split(" ")[0]} />
              <YAxis tickLine={false} axisLine={false} width={52} tick={{ fontSize: 11, fill: "hsl(220 6% 35%)" }}
                tickFormatter={(v: number) => fmt.int(v)}
                label={{ value: "MW", angle: -90, position: "insideLeft", offset: 10, fontSize: 11, fill: "hsl(220 6% 35%)" }} />
              <Tooltip content={<DispatchTooltip />} cursor={{ stroke: "hsl(220 8% 15%)", strokeOpacity: 0.3 }} />
              <ReferenceLine y={0} stroke="hsl(220 6% 70%)" />
              {SOURCES.map((s) => (
                <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stackId="supply"
                  stroke="#fff" strokeWidth={0.75} fill={s.color} fillOpacity={0.92} isAnimationActive animationDuration={600} />
              ))}
              <Area type="monotone" dataKey="charge" name="Battery charging" stackId="charge"
                stroke="#fff" strokeWidth={0.75} fill="#6a4ce2" fillOpacity={0.45} isAnimationActive animationDuration={600} />
              <Line type="monotone" dataKey="demand" name="Demand" stroke="hsl(220 8% 15%)" strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
