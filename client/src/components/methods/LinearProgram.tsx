import type { ReactNode } from "react";
import Equation from "@/components/Equation";
import { Capsule, Chip, type Tone } from "@/components/ui/capsule";
import { DIESEL_BACKUP_T_PER_MWH } from "@shared/model/lp";
import { GRID, EMISSIONS_T_PER_MWH, TECH, VALUE_OF_LOST_LOAD, FINANCE } from "@shared/model/regions";
import type { SiteData } from "@/lib/site-data";
import { SOURCES, fmt } from "@/lib/energy";
import { Card, Disclosure } from "./ui";

const BACKUP = SOURCES.find((s) => s.key === "backup")!.color;
const eta = TECH.battery.chargeEff;
const roundTrip = Math.round(100 * TECH.battery.chargeEff * TECH.battery.dischargeEff);

/** A variable named inline: a neutral chip with the series' key dot and its symbol. */
function V({ tone, tex, children }: { tone?: Tone | "backup"; tex: string; children: ReactNode }) {
  return (
    <span className="whitespace-nowrap">
      {children}{" "}
      <Chip tone={tone === "backup" ? undefined : tone}>
        {tone === "backup" && <span className="h-[0.5em] w-[0.5em] rounded-full" style={{ background: BACKUP }} aria-hidden />}
        <Equation inline tex={tex} />
      </Chip>
    </span>
  );
}

export function lpSize(site: SiteData | null) {
  const r0 = site?.regions[0];
  const T = r0 ? r0.weeks.length * 168 : null;
  const vars = r0?.plan.variables ?? null;
  const cons = r0?.plan.constraints ?? null;
  const days = r0 ? r0.weeks.length * 7 : null;
  // Show the breakdown only when it adds up to what the solver reported.
  const varsOk = T !== null && vars === 8 * T + 4;
  const consOk = T !== null && days !== null && cons === 7 * T + days + 2;
  return { T, vars, cons, days, varsOk, consOk };
}

/** The words and the size of the program, beside its equations. */
export function LpText({ site }: { site: SiteData | null }) {
  const { T, vars, cons, days, varsOk, consOk } = lpSize(site);
  return (
    <div className="space-y-6">
      <p className="text-[15px] leading-7 text-text-secondary">
        It decides four sizes: <V tone="solar" tex="N^s">new solar</V>, <V tone="wind" tex="N^w">new wind</V>, and a battery's{" "}
        <V tone="battery" tex="B^E">energy</V> and <V tone="battery" tex="B^P">power</V>. In every hour it decides eight flows:{" "}
        <V tone="solar" tex="s_t">solar</V>, <V tone="wind" tex="w_t">wind</V>, <V tone="hydro" tex="h_t">hydro</V>,{" "}
        <V tone="grid" tex="g_t">imports</V>, battery <V tone="battery" tex="c_t">charge</V>, <V tone="battery" tex="d_t">discharge</V> and{" "}
        <V tone="battery" tex="e_t">store</V>, and <V tone="backup" tex="u_t">diesel backup</V>.
      </p>
      <div className="flex flex-wrap gap-3">
        <Capsule value={vars === null ? "…" : fmt.int(vars)} label="variables" />
        <Capsule value={cons === null ? "…" : fmt.int(cons)} label="constraints" />
      </div>
      {(varsOk || consOk) && T !== null && (
        <p className="text-[13px] leading-5 text-text-secondary tabular">
          {varsOk && <>8 flows in each of {fmt.int(T)} hours, plus the 4 sizes. </>}
          {consOk && <>7 rows an hour, {days} daily water budgets and 2 limits on battery duration.</>}
        </p>
      )}
      <p className="text-[14px] leading-6 text-text-secondary">
        The program is written in CPLEX LP format by <code className="text-[13px] text-foreground">shared/model/lp.ts</code> and solved by{" "}
        <a className="text-foreground underline decoration-hairline-strong underline-offset-4 hover:decoration-foreground" href="https://highs.dev" target="_blank" rel="noreferrer">HiGHS</a>,
        compiled to WebAssembly, in a Web Worker in your browser. The planner can download the exact file for any other solver to check.
      </p>
    </div>
  );
}

const ROWS: { label: string; tex: string; text: string }[] = [
  {
    label: "Objective",
    tex: String.raw`\min\; w_c\,\text{Cost} + (1 - w_c)\,\kappa\,\text{CO}_2`,
    text: "Cost and CO₂ are minimised together; κ turns tonnes into rupees, so both terms share one scale.",
  },
  {
    label: "Every hour",
    tex: String.raw`s_t + w_t + h_t + g_t + d_t - c_t + u_t = D_t`,
    text: "Supply meets demand. The dual price of this row is what one more MWh is worth in that hour.",
  },
  {
    label: "Weather",
    tex: String.raw`\begin{gathered} s_t \le f^{s}_t\,(S_0 + N^{s}) \\ w_t \le f^{w}_t\,(W_0 + N^{w}) \end{gathered}`,
    text: "Solar and wind use at most what the hour's weather gives the fleet; the rest is curtailed.",
  },
  {
    label: "Hydro",
    tex: String.raw`\begin{gathered} h_t \le H_0 \\ \textstyle\sum_{t \in k} h_t \le b_k\ \ \text{for each day } k \end{gathered}`,
    text: "Within the plant's size and each day's water, in whichever hours the program picks.",
  },
  {
    label: "Imports",
    tex: String.raw`0 \le g_t \le G_{\max}`,
    text: "Never more than the zone's connection to the state grid.",
  },
  {
    label: "Battery",
    tex: String.raw`\begin{gathered} c_t,\ d_t \le B^{P},\qquad e_t \le B^{E} \\ e_t = e_{t-1} + ${eta}\,c_t - d_t / ${TECH.battery.dischargeEff} \end{gathered}`,
    text: `Within its power and energy, with ${roundTrip}% back from every MWh stored, and each week ends where it began.`,
  },
  {
    label: "Limits",
    tex: String.raw`${TECH.battery.minHours} \le B^{E}/B^{P} \le ${TECH.battery.maxHours},\qquad 0 \le N \le \bar N`,
    text: `Batteries of ${TECH.battery.minHours} to ${TECH.battery.maxHours} hours; new capacity within each region's land and connection limits.`,
  },
];

/** The program as equations, one constraint family per row, the objective in full behind a disclosure. */
export function LpEquations({ site }: { site: SiteData | null }) {
  const { T } = lpSize(site);
  return (
    <Card labelledBy="lp-eq-title" title="The program, for every modelled hour t">
      <dl>
        {ROWS.map((row) => (
          <div key={row.label} className="grid gap-x-6 gap-y-1 border-t border-hairline py-3.5 first:border-t-0 first:pt-0 md:grid-cols-[96px_minmax(0,1fr)]">
            <dt className="pt-1.5 text-[13px] text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0">
              <div className="text-foreground"><Equation tex={row.tex} /></div>
              <p className="mt-0.5 text-[13px] leading-5 text-text-secondary">{row.text}</p>
            </dd>
          </div>
        ))}
      </dl>
      <Disclosure summary="The objective in full">
        <div className="space-y-2 text-foreground">
          <Equation tex={String.raw`\begin{aligned} \text{Cost} &= \textstyle\sum_{j} a_j X_j \\ &\quad + \omega \textstyle\sum_t \big(p_t\, g_t + ${TECH.hydro.variablePerMWh}\, h_t + ${VALUE_OF_LOST_LOAD}\, u_t\big) \end{aligned}`} />
          <Equation tex={String.raw`\begin{aligned} \text{CO}_2 &= \omega \textstyle\sum_t \big(${EMISSIONS_T_PER_MWH.solar}\, s_t + ${EMISSIONS_T_PER_MWH.wind}\, w_t + ${EMISSIONS_T_PER_MWH.hydro}\, h_t \\ &\qquad + ${EMISSIONS_T_PER_MWH.grid}\, g_t + ${DIESEL_BACKUP_T_PER_MWH}\, u_t\big) \end{aligned}`} />
          <Equation tex={String.raw`\begin{gathered} a_j = \text{capex}_j\,\big(\text{CRF}_j + \text{O\&M}_j\big) \\ \text{CRF} = \frac{r(1+r)^L}{(1+r)^L - 1},\quad r = ${FINANCE.waccPct / 100} \end{gathered}`} />
          <Equation tex={String.raw`\begin{gathered} \omega = \tfrac{8760}{${T ?? "T"}},\qquad w_c = 0.02 + 0.98 \times \text{slider} \\ p_t = ${GRID.basePricePerMWh} \times \{${GRID.todMultiplier(12)},\ ${GRID.todMultiplier(3)},\ ${GRID.todMultiplier(20)}\} \end{gathered}`} />
        </div>
        <p className="mt-3">
          Cost is in rupees a year and CO₂ in tonnes a year. <Equation inline tex="X_j" /> are the four sizes, each paid for over its life at a{" "}
          {FINANCE.waccPct}% cost of capital, and ω scales the modelled hours up to a year. Imports cost {fmt.rs(GRID.basePricePerMWh)} a MWh, times{" "}
          {GRID.todMultiplier(12)} from 10:00 to 16:00 and {GRID.todMultiplier(20)} from 18:00 to 23:00. Diesel backup costs{" "}
          {fmt.rs(VALUE_OF_LOST_LOAD)} a MWh, so the program uses it only when nothing else can serve the hour.
        </p>
      </Disclosure>
    </Card>
  );
}
