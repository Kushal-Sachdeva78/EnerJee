import { useEffect, useMemo, useState, type ReactNode } from "react";
import { REGIONS } from "@shared/model/regions";
import { MapBackdrop } from "@/components/map/MapBackdrop";
import type { MapMarker } from "@/components/map/RegionMap";
import { INDIA_VIEW } from "@/components/map/map-style";
import { Capsule } from "@/components/ui/capsule";
import { useSiteData } from "@/lib/site-data";
import { fmt } from "@/lib/energy";
import { cn } from "@/lib/utils";
import { useMedia } from "@/lib/use-media";
import { argmax, cap, regionsIn, spell, trendOf, useDemandProfile, useMethodsData, useTestsData, viewFor } from "@/components/methods/data";
import { SectionHead } from "@/components/methods/ui";
import { Pipeline } from "@/components/methods/Pipeline";
import { PvModel, PvText } from "@/components/methods/PvModel";
import { WindModel, WindText } from "@/components/methods/WindModel";
import { DemandFigures, DemandText } from "@/components/methods/Demand";
import { HydroBudget } from "@/components/methods/Hydro";
import { YearRibbon, weekFindings, weekStats } from "@/components/methods/Weeks";
import { TrendFigure } from "@/components/methods/Trend";
import { LpEquations, LpText } from "@/components/methods/LinearProgram";
import { CarbonDial } from "@/components/methods/CarbonDial";
import { RuleResult, RuleSteps } from "@/components/methods/RuleOfThumb";
import { TestList } from "@/components/methods/Tests";
import { Assumptions, Limits, SinceHackathon, Sources } from "@/components/methods/Reference";

const CONTAINER = "mx-auto max-w-[1440px] px-4 sm:px-8 lg:px-10";
const NO_MARKERS: MapMarker[] = [];

/** The section whose band crosses 40% of the screen height; the map follows it. */
function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    const els = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
    }, { rootMargin: "-40% 0px -59% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join("|")]);
  return active;
}

function Section({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("scroll-mt-20 py-20 lg:py-28", className)}>
      <div className={CONTAINER}>{children}</div>
    </section>
  );
}

/** Text on one side, the instrument on the other; stacked on narrow screens. */
function Split({ text, figure, flip }: { text: ReactNode; figure: ReactNode; flip?: boolean }) {
  return (
    <div className={cn("grid items-start gap-10 lg:gap-14", flip ? "lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]" : "lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)]")}>
      <div className={cn("min-w-0", flip && "lg:order-2")}>{text}</div>
      <div className={cn("min-w-0", flip && "lg:order-1")}>{figure}</div>
    </div>
  );
}

const jumps = (weeks: number): [string, string][] => [
  ["sun", "Sun"], ["wind", "Wind"], ["demand", "Demand"], ["weeks", `${cap(spell(weeks))} weeks`], ["program", "The program"],
  ["rule", "Rule of thumb"], ["tests", "Tests"], ["sources", "Sources"], ["limits", "Limits"],
];

export default function MethodsPage() {
  const site = useSiteData();
  const methods = useMethodsData();
  const tests = useTestsData();
  const demand = useDemandProfile();
  const m = methods ?? null;

  const year = site?.year ?? m?.year;
  const pvNames = useMemo(() => regionsIn(m?.pv.regions), [m]);
  const windNames = useMemo(() => regionsIn(m?.wind.regions), [m]);
  const ruleNames = useMemo(() => regionsIn(m?.ruleOfThumb.regions), [m]);
  const siteNames = useMemo(() => (site ? REGIONS.map((r) => r.name).filter((n) => site.regions.some((x) => x.name === n)) : []), [site]);

  // Each section starts on the region that shows its point best, chosen from the data.
  const defaults = useMemo(() => ({
    pv: argmax(pvNames, (n) => m!.pv.regions[n].annualCF),
    wind: argmax(windNames, (n) => m!.wind.regions[n].annualCF),
    weeks: site ? argmax(siteNames, (n) => site.regions.find((r) => r.name === n)!.annualCF.wind) : undefined,
    // The worked example is clearest where timing matters most: the most battery per MW of peak.
    rule: argmax(ruleNames, (n) => m!.ruleOfThumb.regions[n].optimizedBuild.batteryMWh / (REGIONS.find((r) => r.name === n)?.peakDemandMW ?? Infinity)),
    demand: argmax(siteNames, (n) => REGIONS.find((r) => r.name === n)?.peakDemandMW ?? 0),
  }), [m, site, pvNames, windNames, ruleNames, siteNames]);

  const [pick, setPick] = useState<Record<string, string>>({});
  const regionFor = (k: keyof typeof defaults) => pick[k] ?? defaults[k];
  const choose = (k: keyof typeof defaults) => (r: string) => setPick((p) => ({ ...p, [k]: r }));

  const ids = ["top", "flow", "sun", "wind", "demand", "water", "weeks", "program", "rule", "tests", "sources", "assumptions", "limits", "history"];
  const active = useActiveSection(ids);
  const focus: Record<string, string | undefined> = { sun: regionFor("pv"), wind: regionFor("wind"), weeks: regionFor("weeks"), rule: regionFor("rule") };
  const focused = focus[active];
  const view = (focused && viewFor(focused)) || INDIA_VIEW;

  const markers: MapMarker[] = useMemo(() => REGIONS.map((r) => ({ id: r.name, lon: r.lon, lat: r.lat, title: r.name })), []);
  // Every region is marked over the hero and the pipeline, where the map is the subject. Further down
  // the camera still flies to each section's region, but without labels that would run into the text.
  const wide = useMedia("(min-width: 1024px)");
  const capsule = useMedia("(min-width: 768px)") ? "md" : "sm";
  const overview = active === "top" || (wide && active === "flow");
  const stats = useMemo(() => (site ? weekStats(site, siteNames) : []), [site, siteNames]);
  const trendYears = useMemo(() => {
    for (const r of site?.regions ?? []) { const t = trendOf(r); if (t) return t.years; }
    return null;
  }, [site]);
  const vars = site?.regions[0]?.plan.variables;
  const weeks = m?.horizon.weeks.length ?? site?.regions[0]?.weeks.length ?? 4;

  return (
    <main>
      <MapBackdrop
        view={view}
        markers={overview ? markers : NO_MARKERS}
        orbit={false}
        poster={`${import.meta.env.BASE_URL}hero/map-india.webp`}
        dimTop={0.08}
        dimScrolled={0.7}
        dimRange={() => [window.innerHeight * 0.2, window.innerHeight * 0.95]}
        // The same framing as the home page, so the still above matches the live map when it arrives.
        padding={(w, h) => (w >= 1024
          ? { top: 80, bottom: 110, left: Math.round(w * 0.48), right: 220 }
          : { top: Math.round(h * 0.4), bottom: 120, left: 0, right: 0 })}
      />

      <div className="relative z-10">
        {/* Hero over the map: India, with every region the model plans */}
        <section id="top" aria-labelledby="top-title" className="relative">
          <div className="pointer-events-none absolute inset-0 hidden bg-[linear-gradient(to_right,rgba(11,12,14,0.86)_0%,rgba(11,12,14,0.55)_42%,rgba(11,12,14,0)_72%)] lg:block" />
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgba(11,12,14,0.1)_0%,rgba(11,12,14,0.55)_26%,rgba(11,12,14,0.8)_45%,rgba(11,12,14,0.85)_100%)] lg:hidden" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-[linear-gradient(to_bottom,rgba(11,12,14,0),rgba(11,12,14,0.85))]" />
          <div className={cn(CONTAINER, "relative flex min-h-[100svh] flex-col justify-end pb-16 pt-28 lg:pb-20")}>
            <h1 id="top-title" className="max-w-[13ch] text-[clamp(44px,6.2vw,92px)] font-light leading-[0.98] tracking-[-0.035em]">
              How EnerJee plans a region
            </h1>
            <p className="mt-6 max-w-[36rem] text-[18px] leading-8 text-text-secondary">
              Hourly weather and demand go in, and one linear program works out what to build and how to run it. Each step is below,
              and you can drag most of them.
            </p>
            <div className="mt-9 grid max-w-[64rem] grid-cols-2 gap-3 md:grid-cols-4">
              <Capsule size={capsule} value={site ? fmt.int(site.regions.length) : "…"} label="places in India" />
              <Capsule size={capsule} value={site ? fmt.int(site.regions[0].weather.hours) : "…"} label={`hours of ${year ?? "…"} at each`} />
              <Capsule size={capsule} value={vars === undefined ? "…" : fmt.int(vars)} label="variables in one program" />
              <Capsule size={capsule} value={tests ? testFigure(tests) : "…"} label={tests && tests.skipped ? `tests passed, ${tests.skipped} skipped` : "tests passed"} />
            </div>
            <nav aria-label="On this page" className="mt-8">
              <ul className="flex flex-wrap gap-2">
                {jumps(weeks).map(([id, label]) => (
                  <li key={id}>
                    <a href={`#${id}`} className="inline-flex h-8 items-center rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.04)] px-3.5 text-[13px] text-text-secondary backdrop-blur-md transition-colors hover:bg-[rgb(255_255_255/0.1)] hover:text-foreground">
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </section>

        <section id="flow" aria-labelledby="flow-title" className="py-16 lg:py-0">
          <div className={CONTAINER}>
            <SectionHead id="flow" title="From weather to a plan" className="lg:pt-24">
              <p>Two measured inputs, two physical models, {spell(weeks)} weeks, one program, and two checks on its answer.</p>
            </SectionHead>
            <div className="mt-10 lg:mt-0">
              <Pipeline site={site} methods={m} demand={demand} tests={tests} />
            </div>
          </div>
        </section>

        <Section id="sun">
          <Split
            text={
              <>
                <SectionHead id="sun" title="Sunlight into solar output">
                  <p>Output follows the sunlight until the inverter caps it, and hot cells give a little of it up. Drag along the curve to change the light, and the thermometer to heat the cells.</p>
                </SectionHead>
                {m && <div className="mt-8"><PvText data={m} /></div>}
              </>
            }
            figure={m && regionFor("pv") ? <PvModel data={m} region={regionFor("pv")!} regions={pvNames} onRegion={choose("pv")} /> : <Placeholder ready={methods !== undefined} />}
          />
        </Section>

        <Section id="wind">
          <Split
            flip
            text={
              <>
                <SectionHead id="wind" title="Wind into turbine output">
                  <p>A turbine gives nothing in light air, climbs steeply to its rating and shuts down in a gale. Drag along the curve; the bars beneath show how often each speed blew.</p>
                </SectionHead>
                {m && <div className="mt-8"><WindText data={m} /></div>}
              </>
            }
            figure={m && regionFor("wind") ? <WindModel data={m} region={regionFor("wind")!} regions={windNames} onRegion={choose("wind")} /> : <Placeholder ready={methods !== undefined} />}
          />
        </Section>

        <Section id="demand">
          <Split
            text={
              <>
                <SectionHead id="demand" title="Demand, from India's grid">
                  <p>Every region's demand follows all-India demand hour by hour{demand ? ` through ${demand.year}` : ""}, scaled so that its busiest hour equals the region's own peak.</p>
                </SectionHead>
                <div className="mt-8"><DemandText profile={demand} /></div>
              </>
            }
            figure={<DemandFigures profile={demand} site={site} region={regionFor("demand") ?? siteNames[0] ?? ""} regions={siteNames} onRegion={choose("demand")} />}
          />
        </Section>

        <Section id="water" className="lg:pt-8">
          <Split
            flip
            text={
              <SectionHead id="water" title="Water for the hydro plants">
                <p>Hydro plants get a daily allowance of water that rises and falls with the monsoon. The program decides which hours of each day to spend it in.</p>
              </SectionHead>
            }
            figure={<HydroBudget />}
          />
        </Section>

        <Section id="weeks">
          <Split
            text={
              <SectionHead id="weeks" title={`${cap(spell(weeks))} weeks for a year`}>
                <p>
                  The program does not solve every hour of the year. It takes one week from each season and scales them up
                  {m ? `: ${fmt.int(m.horizon.modelledHours)} hours, each counting for ${m.horizon.hourWeight.toFixed(2)} hours of the year` : ""}.
                </p>
                {stats.length > 0 && <p>{weekFindings(stats, weeks)}</p>}
              </SectionHead>
            }
            figure={site && regionFor("weeks")
              ? <YearRibbon site={site} region={regionFor("weeks")!} regions={siteNames} onRegion={choose("weeks")} hourWeight={m?.horizon.hourWeight ?? 8760 / (weeks * 168)} modelledHours={m?.horizon.modelledHours ?? weeks * 168} />
              : <Placeholder ready={false} />}
          />
          {site && trendYears && (
            <div className="mt-16">
              <Split
                flip
                text={
                  <SectionHead id="trend" title={`Is ${site.year} a typical year?`}>
                    <p>NASA POWER goes back further, so each region's yearly sun and wind can be set against {trendYears[0]} to {trendYears[trendYears.length - 1]}.</p>
                  </SectionHead>
                }
                figure={<TrendFigure site={site} names={siteNames} />}
              />
            </div>
          )}
        </Section>

        <Section id="program">
          <Split
            text={
              <>
                <SectionHead id="program" title="One linear program">
                  <p>For one region it finds the plan with the lowest weighted cost and CO₂ that still meets demand in every modelled hour.</p>
                </SectionHead>
                <div className="mt-8"><LpText site={site} /></div>
              </>
            }
            figure={<LpEquations site={site} />}
          />
          <div className="mt-16">
            <Split
              flip
              text={
                <div className="max-w-[40rem]">
                  <h3 className="text-[clamp(24px,2.4vw,32px)] font-light leading-[1.1] tracking-[-0.02em]">Weighing cost against CO₂</h3>
                  <p className="mt-4 text-[17px] leading-7 text-text-secondary">
                    The planner has one slider. Divide the objective by its weight on cost and the CO₂ term becomes a price per tonne: turn the
                    dial to see the price each position sets.
                  </p>
                </div>
              }
              figure={<CarbonDial />}
            />
          </div>
        </Section>

        <Section id="rule">
          <Split
            text={
              <>
                <SectionHead id="rule" title="The rule of thumb it is measured against">
                  <p>Every plan is set beside a rule of thumb that meets the same yearly target without an optimiser. Here is the rule's arithmetic{regionFor("rule") ? ` for ${regionFor("rule")}` : ""}.</p>
                </SectionHead>
                {m && regionFor("rule") && <div className="mt-8"><RuleSteps data={m} region={regionFor("rule")!} /></div>}
              </>
            }
            figure={m && regionFor("rule") ? <RuleResult data={m} region={regionFor("rule")!} regions={ruleNames} onRegion={choose("rule")} /> : <Placeholder ready={methods !== undefined} />}
          />
        </Section>

        <Section id="tests">
          <Split
            text={
              <SectionHead id="tests" title={tests ? testHeadline(tests) : "Tests"}>
                {tests && (
                  <>
                    <p>
                      Recorded with <code className="text-[15px] text-foreground">{tests.command}</code>; the same tests run on every
                      push to GitHub. They check that the inputs are sound, that every plan keeps every constraint in every hour, that nothing beats
                      the optimum, and that the trade-offs move the right way.
                    </p>
                    {tests.skipped > 0 && (
                      <p>The {tests.skipped} skipped tests need input files that were not on the machine that ran them; they show as empty rings.</p>
                    )}
                  </>
                )}
              </SectionHead>
            }
            figure={tests ? <TestList tests={tests} regions={REGIONS.map((r) => r.name)} /> : <Placeholder ready={tests !== undefined} />}
          />
        </Section>

        <Section id="sources">
          <Split
            text={
              <SectionHead id="sources" title="Where the data comes from">
                <p>Weather and demand are measured. Costs, starting fleets and limits are stated assumptions, listed after the sources.</p>
              </SectionHead>
            }
            figure={<Sources year={year} demand={demand} trendYears={trendYears} />}
          />
        </Section>

        <Section id="assumptions" className="lg:pt-8">
          <SectionHead id="assumptions" title="Assumptions">
            <p>Read from the model's region file, so these are the numbers every plan on the site uses.</p>
          </SectionHead>
          <div className="mt-10"><Assumptions /></div>
        </Section>

        <Section id="limits">
          <Split
            text={
              <SectionHead id="limits" title="What the model leaves out">
                <p>Every model simplifies. These are the simplifications that matter most when reading its plans.</p>
              </SectionHead>
            }
            figure={<Limits weeks={weeks} />}
          />
        </Section>

        <Section id="history" className="pb-28 lg:pb-36">
          <Split
            text={
              <SectionHead id="history" title="Since the hackathon">
                <p>
                  EnerJee won first place at the ShriTeq Hackathon in November 2025. That version, tagged{" "}
                  <a className="text-foreground underline decoration-hairline-strong underline-offset-4 hover:decoration-foreground" href="https://github.com/Kushal-Sachdeva78/EnerJee/tree/v1-hackathon" target="_blank" rel="noreferrer">v1-hackathon</a>,
                  showed savings against a handicapped baseline. Against a fair one they were small, so the model was rebuilt.
                </p>
              </SectionHead>
            }
            figure={<SinceHackathon year={year} regions={REGIONS.length} tests={tests ? tests.total : null} />}
          />
        </Section>
      </div>
    </main>
  );
}

/** The run's result as one figure: "146/146" when every test ran and passed, otherwise the count that passed. */
function testFigure(t: { passed: number; total: number; skipped: number }) {
  return t.skipped ? fmt.int(t.passed) : `${fmt.int(t.passed)}/${fmt.int(t.total)}`;
}

function testHeadline(t: { passed: number; total: number; failed: number; skipped: number }) {
  if (t.failed) return `${fmt.int(t.passed)} of ${fmt.int(t.total)} tests passed, ${fmt.int(t.failed)} failed`;
  if (t.skipped) return `${fmt.int(t.passed)} tests passed and ${fmt.int(t.skipped)} were skipped`;
  return `All ${fmt.int(t.total)} tests passed`;
}

/** Holds a figure's place while its data loads, so nothing below it jumps. */
function Placeholder({ ready }: { ready: boolean }) {
  return (
    <div className="glass-strong grid h-[420px] place-items-center text-[14px] text-text-secondary" aria-busy={!ready}>
      {ready ? "This figure's data is not in this build of the site." : null}
    </div>
  );
}
