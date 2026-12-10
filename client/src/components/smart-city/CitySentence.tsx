import type { ReactNode } from "react";
import { Chip } from "@/components/ui/capsule";
import type { ScenarioLevers } from "@shared/model/scenario";
import { fmt } from "@/lib/energy";
import { EV_PHRASE } from "./levers";
import { joinWords } from "./format";

/** The changes in one sentence, with each lever's setting in a chip. Labels the example as an example. */
export function CitySentence({ levers, isExample, className }: { levers: ScenarioLevers; isExample: boolean; className?: string }) {
  const adds: ReactNode[] = [];
  if (levers.rooftopSolarMW > 0) adds.push(<span key="roof"><Chip tone="solar">{fmt.int(levers.rooftopSolarMW)} MW</Chip> of rooftop solar</span>);
  if (levers.evMWhPerDay > 0) adds.push(<span key="ev"><Chip>{fmt.int(levers.evMWhPerDay)} MWh a day</Chip> of electric-vehicle charging {EV_PHRASE[levers.evTiming]}</span>);
  const clauses: ReactNode[] = [];
  if (adds.length) clauses.push(<span key="adds">adds {joinWords<ReactNode>(adds, " and ", " and ")}</span>);
  if (levers.demandResponsePct > 0) clauses.push(<span key="dr">moves <Chip>{fmt.int(levers.demandResponsePct)}%</Chip> of its evening peak to the middle of the day</span>);
  if (levers.efficiencyPct > 0) clauses.push(<span key="eff">uses <Chip>{fmt.int(levers.efficiencyPct)}%</Chip> less power through efficiency</span>);
  const list = joinWords<ReactNode>(clauses, ", ", " and ");

  return (
    <p className={className}>
      {clauses.length === 0
        ? <>With every lever at zero the city is as it is, so both plans match. </>
        : isExample
          ? <>An example to start from, which you can change: the city {list}. </>
          : <>With your changes, the city {list}. </>}
      HiGHS plans the region for the city as it is and for the city with the changes, and the week below plays both, hour by hour.
    </p>
  );
}
