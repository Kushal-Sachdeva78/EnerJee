import type { ReactNode } from "react";
import { REGIONS, TECH, GRID, EMISSIONS_T_PER_MWH, VALUE_OF_LOST_LOAD, FINANCE } from "@shared/model/regions";
import { DIESEL_BACKUP_T_PER_MWH } from "@shared/model/lp";
import { MAP_CREDITS } from "@/components/map/map-style";
import { fmt } from "@/lib/energy";
import { cap, spell, type DemandProfile, type Trend } from "./data";
import { CSEP_URL } from "./Demand";
import { Disclosure } from "./ui";

const A = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="text-foreground underline decoration-hairline-strong underline-offset-4 transition-colors hover:decoration-foreground" href={href} target="_blank" rel="noreferrer">{children}</a>
);
const crore = (rs: number) => `₹${(rs / 1e7).toFixed(1)} crore`;

/** Where every input comes from, with links. */
export function Sources({ year, demand, trendYears }: { year: number | undefined; demand: DemandProfile | null | undefined; trendYears: number[] | null }) {
  const rows: { name: ReactNode; what: ReactNode }[] = [
    {
      name: <A href="https://power.larc.nasa.gov">NASA POWER</A>,
      what: (
        <>
          Hourly sunlight on the ground, air temperature at 2 m and wind speed at 50 m{year ? ` for ${year}` : ""}
          {trendYears && trendYears.length > 1 ? `, and yearly figures from ${trendYears[0]} to ${trendYears[trendYears.length - 1]}` : ""}, at each
          region's coordinates. Data obtained from the NASA Langley Research Center (LaRC) POWER Project funded through the NASA Earth
          Science/Applied Science Program.
        </>
      ),
    },
    {
      name: <A href={CSEP_URL}>The CSEP Electricity and Carbon Tracker</A>,
      what: (
        <>
          Centre for Social and Economic Progress, New Delhi. All-India hourly electricity demand{demand ? ` for ${demand.year}` : ""}, from which every
          region's demand is scaled.
        </>
      ),
    },
    {
      name: <A href="https://www.ipcc.ch/report/ar5/wg3/">IPCC AR5 WGIII, Annex III</A>,
      what: (
        <>
          Life-cycle emissions of solar, wind and hydro: medians of {Math.round(EMISSIONS_T_PER_MWH.solar * 1000)}, {Math.round(EMISSIONS_T_PER_MWH.wind * 1000)} and{" "}
          {Math.round(EMISSIONS_T_PER_MWH.hydro * 1000)} g CO₂-eq per kWh.
        </>
      ),
    },
    {
      name: <A href="https://highs.dev">HiGHS</A>,
      what: <>The open-source linear programming solver, compiled to WebAssembly, that solves every plan.</>,
    },
    {
      name: <>Map</>,
      what: (
        <span className="block space-y-1">
          {MAP_CREDITS.map((c) => <span key={c.href} className="block"><A href={c.href}>{c.label}</A></span>)}
        </span>
      ),
    },
  ];
  return (
    <dl className="glass-strong divide-y divide-[var(--hairline)] px-5 sm:px-6">
      {rows.map((r, i) => (
        <div key={i} className="grid gap-x-8 gap-y-1 py-4 md:grid-cols-[260px_minmax(0,1fr)]">
          <dt className="text-[15px] leading-6">{r.name}</dt>
          <dd className="text-[14px] leading-6 text-text-secondary">{r.what}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The cost and emission assumptions and each region's starting point, read from shared/model/regions.ts. */
export function Assumptions() {
  const money: [string, string][] = [
    ["Solar PV", `${crore(TECH.solar.capexPerMW)} per MW, ${TECH.solar.lifeYears} years, ${TECH.solar.fixedOMPct}% a year to run`],
    ["Onshore wind", `${crore(TECH.wind.capexPerMW)} per MW, ${TECH.wind.lifeYears} years, ${TECH.wind.fixedOMPct}% a year to run`],
    ["Battery", `${crore(TECH.battery.capexPerMWh)} per MWh plus ${crore(TECH.battery.capexPerMW)} per MW, ${TECH.battery.lifeYears} years, ${Math.round(100 * TECH.battery.chargeEff * TECH.battery.dischargeEff)}% round trip`],
    ["Cost of capital", `${FINANCE.waccPct}% a year`],
    ["Grid imports", `${fmt.rs(GRID.basePricePerMWh)} a MWh, ×${GRID.todMultiplier(12)} from 10:00 to 16:00, ×${GRID.todMultiplier(20)} from 18:00 to 23:00`],
    ["Diesel backup", `${fmt.rs(VALUE_OF_LOST_LOAD)} a MWh and ${DIESEL_BACKUP_T_PER_MWH} t CO₂ a MWh`],
    ["Grid emissions", `${EMISSIONS_T_PER_MWH.grid} t CO₂ a MWh, the order of India's CEA baseline`],
  ];
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="glass-strong p-5 sm:p-6">
        <h3 className="mb-3 text-[15px] font-normal">Costs and emissions</h3>
        <table className="w-full text-[14px]">
          <tbody>
            {money.map(([k, v]) => (
              <tr key={k} className="border-t border-hairline align-top first:border-t-0">
                <th scope="row" className="w-36 py-2.5 pr-4 text-left font-normal text-text-secondary">{k}</th>
                <td className="py-2.5 leading-6">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="glass-strong min-w-0 p-5 sm:p-6">
        <h3 className="mb-3 text-[15px] font-normal">Each region's starting point</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-[14px]">
            <thead>
              <tr className="text-[12px] text-muted-foreground">
                <th scope="col" className="pb-2 text-left font-normal">Region</th>
                <th scope="col" className="pb-2 text-right font-normal">Peak, MW</th>
                <th scope="col" className="pb-2 text-right font-normal">Imports up to, MW</th>
                <th scope="col" className="pb-2 text-right font-normal">Solar today, MW</th>
                <th scope="col" className="pb-2 text-right font-normal">Wind</th>
                <th scope="col" className="pb-2 text-right font-normal">Hydro</th>
              </tr>
            </thead>
            <tbody>
              {REGIONS.map((r) => (
                <tr key={r.name} className="border-t border-hairline">
                  <th scope="row" className="py-2 text-left font-normal">{r.name}<span className="text-muted-foreground">, {r.state}</span></th>
                  <td className="py-2 text-right">{fmt.int(r.peakDemandMW)}</td>
                  <td className="py-2 text-right">{fmt.int(r.gridImportLimitMW)}</td>
                  <td className="py-2 text-right">{fmt.int(r.existing.solarMW)}</td>
                  <td className="py-2 text-right">{fmt.int(r.existing.windMW)}</td>
                  <td className="py-2 text-right">{fmt.int(r.existing.hydroMW)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Disclosure summary="Build limits for each region" className="mt-3">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[440px] text-[13px]">
              <thead>
                <tr className="text-muted-foreground">
                  <th scope="col" className="py-1.5 text-left font-normal">Region</th>
                  <th scope="col" className="py-1.5 text-right font-normal">New solar, MW</th>
                  <th scope="col" className="py-1.5 text-right font-normal">New wind, MW</th>
                  <th scope="col" className="py-1.5 text-right font-normal">Battery, MWh</th>
                </tr>
              </thead>
              <tbody className="text-foreground">
                {REGIONS.map((r) => (
                  <tr key={r.name} className="border-t border-hairline">
                    <th scope="row" className="py-1.5 text-left font-normal">{r.name}</th>
                    <td className="py-1.5 text-right">{fmt.int(r.maxNew.solarMW)}</td>
                    <td className="py-1.5 text-right">{fmt.int(r.maxNew.windMW)}</td>
                    <td className="py-1.5 text-right">{fmt.int(r.maxNew.batteryMWh)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2">These are planning assumptions, chosen to be plausible rather than official. Change one in the region file and every result follows.</p>
        </Disclosure>
      </div>
    </div>
  );
}

/** What the model leaves out, one sentence each. */
export function Limits({ weeks }: { weeks: number }) {
  const items = [
    `${cap(spell(weeks))} weeks stand in for the year, and the battery ends each week as it began, so storage from one season to the next is out of scope.`,
    "NASA POWER describes a grid cell about 50 km across: a region's climate rather than one turbine's site, which understates wind at the best sites.",
    "Every region follows the national demand shape, scaled to its own peak; local habits, such as winter heating in the hills, are not in it.",
    "There is no network inside a region, no limit on how fast plants ramp, and no uncertainty: the plan sees the weather it is judged on.",
    "Costs, starting fleets and build limits are planning assumptions, not official figures.",
  ];
  return (
    <ul className="divide-y divide-[var(--hairline)] border-y border-hairline">
      {items.map((t) => (
        <li key={t} className="py-3.5 text-[15px] leading-7 text-text-secondary">{t}</li>
      ))}
    </ul>
  );
}

/** The hackathon version against this one, row by row. */
export function SinceHackathon({ year, regions, tests }: { year: number | undefined; regions: number; tests: number | null }) {
  const rows: [string, string, string][] = [
    ["Weather", "Sine curves with seeded random noise", `NASA POWER hourly measurements${year ? ` for ${year}` : ""}`],
    ["Demand", "A fixed daily step pattern with random noise", "The all-India hourly profile, scaled to each region"],
    ["Planning", "Each hour, sources used in the order of a weighted score, with shifts set by hand; nothing new was built", "One linear program that chooses what to build and how to run every hour, solved to optimality by HiGHS"],
    ["Comparison", "A baseline that used 70% of the renewables and bought extra grid power", "A rule of thumb that meets the same yearly target by cost per MWh"],
    ["Where it runs", "On the server", "In your browser, in a Web Worker"],
    ["Regions", "6", String(regions)],
    ["Tests", "None", tests === null ? "…" : `${tests} automated tests`],
  ];
  return (
    <div className="glass-strong overflow-x-auto p-5 sm:p-6">
      <table className="w-full min-w-[560px] text-[14px]">
        <thead>
          <tr className="text-[12px] text-muted-foreground">
            <th scope="col" className="w-36 pb-2 text-left font-normal"><span className="sr-only">Part</span></th>
            <th scope="col" className="pb-2 text-left font-normal">v1-hackathon, November 2025</th>
            <th scope="col" className="pb-2 text-left font-normal">Now</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, then, now]) => (
            <tr key={k} className="border-t border-hairline align-top">
              <th scope="row" className="py-2.5 pr-4 text-left font-normal text-text-secondary">{k}</th>
              <td className="py-2.5 pr-6 leading-6 text-text-secondary">{then}</td>
              <td className="py-2.5 leading-6 text-foreground">{now}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type { Trend };
