import { useMemo, type ReactNode } from "react";
import { ArcDial } from "@/components/ui/arc-dial";
import { Capsule, Chip } from "@/components/ui/capsule";
import { Odometer } from "@/components/ui/odometer";
import { TECH } from "@shared/model/regions";
import { fmt } from "@/lib/energy";
import type { ScenarioResult } from "@/lib/solver";
import { cityOutcome, rooftopCostCrorePerYear, SOLAR_PRICE } from "./derive";
import { joinWords } from "./format";
import { AsIsKey } from "./Meters";

/** "5.2% lower" against the city as it is, or "no change". */
function change(now: number, was: number) {
  if (!(Math.abs(was) > 0)) return now > 0 ? "none as it is" : "no change";
  const pct = (100 * (now - was)) / Math.abs(was);
  if (Math.abs(pct) < 0.05) return "no change";
  return `${Math.abs(pct).toFixed(1)}% ${pct < 0 ? "lower" : "higher"}`;
}

function Lines({ title, was, delta }: { title: string; was: ReactNode; delta: string }) {
  return (
    <span className="flex flex-col items-end leading-4">
      <span className="text-foreground">{title}</span>
      <span className="inline-flex items-center gap-1 text-muted-foreground tabular"><AsIsKey />as it is {was}</span>
      <span className="text-muted-foreground">{delta}</span>
    </span>
  );
}

const gwh = (mwh: number) => `${fmt.int(mwh / 1000)} GWh`;

/**
 * The year with the changes against the year as it is: the renewable share on the dial, four headline
 * figures in capsules, and where the city's energy goes, in a sentence.
 */
export function Outcomes({ result }: { result: ScenarioResult }) {
  const asIs = useMemo(() => cityOutcome(result.before), [result]);
  const now = useMemo(() => cityOutcome(result.after, result.annual.rooftopUsed), [result]);
  const a = result.annual;
  const l = result.levers;

  const parts: ReactNode[] = [];
  if (a.efficiencySaved > 500) parts.push(<span key="eff">efficiency saves <Chip>{gwh(a.efficiencySaved)}</Chip></span>);
  if (a.evAdded > 500) parts.push(<span key="ev">electric vehicles add <Chip>{gwh(a.evAdded)}</Chip> of charging</span>);
  if (a.rooftopOutput > 500) parts.push(<span key="roof">the roofs supply <Chip tone="solar">{gwh(a.rooftopUsed)}</Chip> inside the buildings</span>);
  const roofCost = rooftopCostCrorePerYear(l.rooftopSolarMW);

  return (
    <section aria-labelledby="year-title">
      <h2 id="year-title" className="text-[clamp(24px,2.4vw,32px)] font-light leading-tight tracking-[-0.02em]">What the changes do over a year</h2>
      <p className="mt-3 max-w-[52rem] text-[15px] leading-7 text-text-secondary">
        {parts.length > 0
          ? <>Over a year, {joinWords<ReactNode>(parts, ", ", " and ")}.{" "}</>
          : <>No lever adds or removes energy over the year.{" "}</>}
        {a.rooftopLost > 500 && <>Another <Chip tone="solar">{gwh(a.rooftopLost)}</Chip> of rooftop output comes in hours when the buildings already have enough, and is lost.{" "}</>}
        {a.shifted > 500 && <>Demand response moves <Chip>{gwh(a.shifted)}</Chip> from the evening to the middle of the day without changing any day's total.{" "}</>}
        The grid zone serves <Chip>{gwh(a.demandAfter)}</Chip> a year, against {gwh(a.demandBefore)} as it is.
      </p>

      <div className="mt-6 grid gap-4 md:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
        <div className="glass flex flex-col justify-between rounded-[24px] p-5">
          <div>
            <h3 className="text-[14px] text-foreground">Renewable share</h3>
            <p className="text-[12px] leading-4 text-muted-foreground">Solar, wind and hydro as a share of all the city uses, rooftop solar included</p>
          </div>
          <div aria-hidden className="mt-3">
            <ArcDial
              value={now.renewableSharePct / 100}
              label={<Odometer value={Math.round(now.renewableSharePct * 10) / 10} format={(v) => `${fmt.one(v)}%`} />}
              caption={<span className="inline-flex items-center gap-1"><AsIsKey />as it is {fmt.pct(asIs.renewableSharePct)}</span>}
            />
          </div>
          <p className="sr-only">Renewable share {fmt.pct(now.renewableSharePct)} with the changes, {fmt.pct(asIs.renewableSharePct)} as it is.</p>
        </div>

        <ul className="grid content-start gap-3">
          <li>
            <Capsule className="text-[26px]" value={<Odometer value={Math.round(now.peakMW)} format={fmt.int} />} unit="MW"
              label={<Lines title="Peak demand" was={`${fmt.int(asIs.peakMW)} MW`} delta={change(now.peakMW, asIs.peakMW)} />} />
          </li>
          <li>
            <Capsule className="text-[26px]" value={<Odometer value={Math.round(now.costPerMWh)} format={fmt.rs} />} unit="a MWh"
              label={<Lines title="Cost per MWh supplied" was={fmt.rs(asIs.costPerMWh)} delta={change(now.costPerMWh, asIs.costPerMWh)} />} />
          </li>
          <li>
            <Capsule className="text-[26px]" value={<Odometer value={Math.round(now.co2TonnesPerYear / 1000)} format={fmt.int} />} unit="kt a year"
              label={<Lines title="CO₂ emitted" was={`${fmt.int(asIs.co2TonnesPerYear / 1000)} kt`} delta={change(now.co2TonnesPerYear, asIs.co2TonnesPerYear)} />} />
          </li>
          <li>
            <Capsule className="text-[26px]" value={<Odometer value={Math.round(now.gridImportGWh)} format={fmt.int} />} unit="GWh a year"
              label={<Lines title="Grid imports" was={`${fmt.int(asIs.gridImportGWh)} GWh`} delta={change(now.gridImportGWh, asIs.gridImportGWh)} />} />
          </li>
        </ul>
      </div>

      <div className="mt-5 max-w-[52rem] space-y-2 text-[13px] leading-5 text-muted-foreground">
        <p>
          Peak demand is the busiest hour the grid zone serves in the modelled weeks. The cost is the zone's: new solar, wind and
          batteries (annualised), grid energy, hydro upkeep and any backup, per MWh the zone supplies. CO₂ counts the zone's grid
          imports and generation at the model's emission factors, plus the life-cycle CO₂ of the rooftop panels.
        </p>
        {l.rooftopSolarMW > 0 && (
          <p>
            The rooftop panels are not in the zone's cost. At the model's own price for solar (₹{fmt.one(SOLAR_PRICE.crorePerMW)} crore a MW,
            annualised over {SOLAR_PRICE.years} years at {SOLAR_PRICE.ratePct}%, with {TECH.solar.fixedOMPct}% a year for upkeep), the{" "}
            {fmt.int(l.rooftopSolarMW)} MW on the roofs would cost their owners about {fmt.rs(Math.round(roofCost))} crore a year.
          </p>
        )}
        <p>Chargers, efficiency measures and demand response cost money too. The model has no prices for them, so no figure here counts them.</p>
      </div>
    </section>
  );
}
