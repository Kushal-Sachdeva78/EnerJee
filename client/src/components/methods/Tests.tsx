import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { DrawCheck } from "@/components/ui/draw-check";
import { mapRange, prefersReducedMotion, useScrollFrame } from "@/lib/motion";
import { useMedia } from "@/lib/use-media";
import type { TestGroup, TestsData } from "./data";
import { Disclosure } from "./ui";

type Setter = (p: number) => void;
interface Slot { el: HTMLElement; set: Setter; last: number }

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const abbr = (name: string) => name.slice(0, 3);
/** Suites with more one-off tests than this show them as one row of checks. */
const MAX_SINGLES = 6;

/** The checks of one row: they draw left to right as the row's progress runs from 0 to 1. */
const Row = memo(function Row({ id, group, regions, register, reduce, wide }: {
  id: number; group: TestGroup; regions: string[]; register: (id: number, el: HTMLElement | null, set: Setter) => void; reduce: boolean; wide: boolean;
}) {
  const [p, setP] = useState(reduce ? 1 : 0);
  const el = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => { register(id, el.current, setP); return () => register(id, null, setP); }, [id, register]);
  const results = group.perRegion
    ? regions.map((r) => group.results.find((x) => x.region === r)).filter(Boolean) as TestGroup["results"]
    : group.results;
  const n = results.length;
  const spread = n > 1 ? Math.min(0.04, 0.5 / (n - 1)) : 0;
  const passed = results.filter((r) => r.status === "passed").length;
  const at = (i: number) => (n > 1 ? Math.min(1, Math.max(0, (p - i * spread) / (1 - (n - 1) * spread))) : p);
  const many = !group.perRegion && n > 1;
  const label = group.perRegion
    ? `${group.title}: passed for ${passed} of ${n} regions${passed < n ? `; not passed for ${results.filter((r) => r.status !== "passed").map((r) => r.region).join(", ")}` : ""}`
    : many ? `${group.title}: ${passed} of ${n} passed` : `${group.title}: ${results[0]?.status ?? "not run"}`;

  return (
    <li ref={el} className="grid gap-x-6 gap-y-2 border-t border-hairline py-3 first:border-t-0 md:grid-cols-[minmax(0,1fr)_auto] md:items-center" aria-label={label}>
      <span className="text-[15px] leading-6 text-foreground" aria-hidden>{group.title}</span>
      <span className={wide ? "flex max-w-[464px] flex-wrap justify-end gap-1" : "flex flex-wrap gap-1"} aria-hidden>
        {results.map((r, i) => (
          <span key={`${r.region ?? "all"}-${i}`} title={r.region ? `${r.region}: ${r.status}` : r.status}
            className={wide && (group.perRegion || many) ? "grid w-[30px] justify-items-center" : "grid"}>
            <DrawCheck progress={r.status === "passed" || r.status === "failed" ? at(i) : 0} ok={r.status !== "failed"} size={group.perRegion || many ? 20 : 22} animate={false} />
          </span>
        ))}
      </span>
    </li>
  );
});

/** Every test of the recorded run, grouped by what it checks; repeated tests share a row, one check per region. */
export function TestList({ tests, regions }: { tests: TestsData; regions: string[] }) {
  const wide = useMedia("(min-width: 768px)");
  const [reduce] = useState(prefersReducedMotion);
  const host = useRef<HTMLDivElement>(null);
  const slots = useRef(new Map<number, Slot>());
  const register = useCallback((id: number, el: HTMLElement | null, set: Setter) => {
    if (el) slots.current.set(id, { el, set, last: -1 });
    else slots.current.delete(id);
  }, []);

  useScrollFrame(host, () => {
    if (reduce) return;
    const vh = window.innerHeight;
    // Each row draws while its middle rises from 90% to 62% of the screen; values are stepped so a
    // row re-renders only when its drawing has moved on.
    slots.current.forEach((s) => {
      const r = s.el.getBoundingClientRect();
      const p = Math.round(mapRange(r.top + r.height / 2, [vh * 0.9, vh * 0.62], [0, 1]) * 40) / 40;
      if (p !== s.last) { s.last = p; s.set(p); }
    });
  });

  // Regions in the model's order, kept to those the tests name.
  const named = new Set(tests.groups.flatMap((g) => g.results.map((r) => r.region).filter(Boolean)));
  const order = regions.filter((r) => named.has(r)).concat([...named].filter((r): r is string => !!r && !regions.includes(r)));
  const suites: { suite: string; groups: TestGroup[] }[] = [];
  for (const g of tests.groups) {
    const s = suites.find((x) => x.suite === g.suite);
    if (s) s.groups.push(g); else suites.push({ suite: g.suite, groups: [g] });
  }
  let id = 0;

  return (
    <div ref={host} className="glass-strong p-4 sm:p-6">
      {suites.map((s) => {
        const perRegion = s.groups.some((g) => g.perRegion);
        // A long run of one-off tests becomes one row of checks; their names are behind a disclosure.
        const singles = s.groups.filter((g) => !g.perRegion);
        const collapse = singles.length > MAX_SINGLES;
        const rows: TestGroup[] = collapse
          ? [...s.groups.filter((g) => g.perRegion), {
            suite: s.suite, title: `${singles.length} ${perRegion ? "more tests" : "tests"}, one check each`, file: singles[0].file, perRegion: false,
            results: singles.flatMap((g) => g.results),
          }]
          : s.groups;
        return (
          <section key={s.suite} className="mb-6 last:mb-0" aria-label={sentence(s.suite)}>
            <div className="mb-1 flex items-end justify-between gap-4">
              <h3 className="text-[13px] font-normal text-muted-foreground">{sentence(s.suite)}</h3>
              {perRegion && wide && (
                <div className="flex gap-1" aria-hidden>
                  {order.map((r) => <span key={r} className="w-[30px] text-center text-[11px] text-muted-foreground" title={r}>{abbr(r)}</span>)}
                </div>
              )}
            </div>
            <ul>
              {rows.map((g) => <Row key={id} id={id++} group={g} regions={order} register={register} reduce={reduce} wide={wide} />)}
            </ul>
            {collapse && (
              <Disclosure summary={`Show the ${singles.length} tests`}>
                <ul className="space-y-1">
                  {singles.map((g, i) => <li key={i}>{g.results[0]?.status === "passed" ? "" : `(${g.results[0]?.status}) `}{g.title}</li>)}
                </ul>
              </Disclosure>
            )}
          </section>
        );
      })}
      {!wide && (
        <p className="mt-2 text-[12px] leading-4 text-muted-foreground">Where a test runs for each region, each small check is one region, in the order {order.join(", ")}.</p>
      )}
      <Disclosure summary="The test files" className="mt-4">
        <ul className="space-y-1 tabular">
          {tests.files.map((f) => (
            <li key={f.path}><code className="text-[13px] text-foreground">{f.path}</code>: {f.passed} of {f.tests} passed</li>
          ))}
        </ul>
        <p className="mt-2">Recorded with <code className="text-[13px] text-foreground">{tests.command}</code>.</p>
      </Disclosure>
    </div>
  );
}

