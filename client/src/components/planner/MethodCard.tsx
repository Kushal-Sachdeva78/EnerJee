import { Cpu, Database, FlaskConical, Scale } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { PlanResponse } from "@shared/api-types";
import { fmt } from "@/lib/energy";

export default function MethodCard({ plan }: { plan: PlanResponse }) {
  const s = plan.solver;
  const stats = [
    { label: "Decision variables", value: fmt.int(s.variables) },
    { label: "Constraints", value: fmt.int(s.constraints) },
    { label: "Hours modelled", value: fmt.int(s.hoursModelled) },
    { label: "Solve time", value: `${s.solveMs.toFixed(0)} ms` },
  ];
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>How this plan was computed</CardTitle>
        <CardDescription>{s.name}: status {s.status}.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {stats.map((st) => (
            <div key={st.label} className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">{st.label}</dt>
              <dd className="text-lg font-semibold tabular-nums">{st.value}</dd>
            </div>
          ))}
        </dl>
        <ul className="grid md:grid-cols-2 gap-4 text-sm">
          <li className="flex gap-3">
            <Database className="w-5 h-5 text-primary shrink-0 mt-0.5" />
            <span><span className="font-medium">Data.</span> Hourly 2023 sun, temperature and 50 m wind from NASA POWER for {plan.region.name} ({plan.region.lat.toFixed(2)}°N, {plan.region.lon.toFixed(2)}°E). PV and turbine models turn it into output per MW; demand follows a daily shape plus cooling load.</span>
          </li>
          <li className="flex gap-3">
            <Cpu className="w-5 h-5 text-primary shrink-0 mt-0.5" />
            <span><span className="font-medium">Model.</span> One linear program over four representative weeks chooses new solar, wind and battery capacity and every hour's dispatch of hydro, storage, grid imports and diesel backup.</span>
          </li>
          <li className="flex gap-3">
            <Scale className="w-5 h-5 text-primary shrink-0 mt-0.5" />
            <span><span className="font-medium">Objective.</span> Annualised cost plus emissions valued at the slider's carbon price. Capital costs use a 9% cost of capital; grid power follows a time-of-day tariff.</span>
          </li>
          <li className="flex gap-3">
            <FlaskConical className="w-5 h-5 text-primary shrink-0 mt-0.5" />
            <span><span className="font-medium">Checks.</span> Automated tests confirm every hour balances, no limit is broken, and no feasible plan, including the rule of thumb, scores better.</span>
          </li>
        </ul>
        <p className="text-xs text-muted-foreground">
          Weather is measured; costs, the starting fleet and grid limits are stated planning assumptions in server/model/regions.ts.
        </p>
      </CardContent>
    </Card>
  );
}
