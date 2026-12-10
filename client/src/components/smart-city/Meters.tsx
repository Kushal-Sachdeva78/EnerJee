import { Odometer } from "@/components/ui/odometer";
import { PLAN_COLORS, fmt } from "@/lib/energy";
import { useMedia } from "@/lib/use-media";
import { clamp01 } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface MeterSpec {
  key: string;
  label: string;
  /** Series colour for the key dot; null for none. A hollow dot marks output behind the meter. */
  dot: string | null;
  hollow?: boolean;
  /** MW for each hour of the week: the city with the changes, and the city as it is (null: none as it is). */
  now: number[];
  was: number[] | null;
  /** "zone": what the grid zone serves and supplies; "city": inside buildings and car parks. */
  group: "zone" | "city";
}

const HEAD = 44;   // value and as-it-is figure above each tube
const TUBE = 196;  // tube height, px

export function KeyDot({ color, hollow }: { color: string | null; hollow?: boolean }) {
  if (!color) return <span className="inline-block h-2 w-2 shrink-0 rounded-full border border-[rgb(255_255_255/0.45)]" aria-hidden />;
  return hollow
    ? <span className="inline-block h-2 w-2 shrink-0 rounded-full border-2" style={{ borderColor: color }} aria-hidden />
    : <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />;
}

/** The short grey line that marks the city as it is, in the meters and their legend. */
export function AsIsKey({ vertical }: { vertical?: boolean }) {
  return vertical
    ? <span className="inline-block h-2.5 w-[2px] shrink-0 rounded-full" style={{ background: PLAN_COLORS.baseline }} aria-hidden />
    : <span className="inline-block h-[2px] w-2.5 shrink-0 rounded-full" style={{ background: PLAN_COLORS.baseline }} aria-hidden />;
}

function spoken(spec: MeterSpec, now: number, was: number | null) {
  return `${spec.label}: ${fmt.int(now)} MW with the changes${was !== null ? `, ${fmt.int(was)} MW as it is` : ""}`;
}

/** One vertical meter: frosted tube, a neutral level that rises and falls, a grey mark for the city as it is. */
function Tube({ spec, hour, max, ms }: { spec: MeterSpec; hour: number; max: number; ms: number }) {
  const now = spec.now[hour] ?? 0;
  const was = spec.was ? spec.was[hour] ?? 0 : null;
  const f = clamp01(now / max);
  const g = was === null ? null : clamp01(was / max);
  const transition = ms > 0 ? `transform ${ms}ms linear` : undefined;
  return (
    <li className="flex min-w-0 max-w-[104px] flex-1 flex-col items-center" aria-label={spoken(spec, now, was)}>
      <div className="flex flex-col items-center justify-end" style={{ height: HEAD }} aria-hidden>
        <span className="text-[15px] leading-5 text-foreground"><Odometer value={Math.round(now)} format={fmt.int} /></span>
        <span className="flex h-4 items-center gap-1 text-[11px] text-muted-foreground tabular">
          {was !== null && <><AsIsKey />{fmt.int(was)}</>}
        </span>
      </div>
      <div className="relative mt-1.5 w-9 overflow-hidden rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.035)]" style={{ height: TUBE }} aria-hidden>
        <div className="absolute inset-0" style={{ transform: `translateY(${((1 - f) * 100).toFixed(2)}%)`, transition }}>
          <div className="h-full w-full border-t-2 border-[rgb(255_255_255/0.88)] bg-[rgb(255_255_255/0.15)]" />
        </div>
        {g !== null && (
          <div className="absolute inset-0" style={{ transform: `translateY(${((1 - g) * 100).toFixed(2)}%)`, transition }}>
            <div className="h-[2px] w-full -translate-y-1/2" style={{ background: PLAN_COLORS.baseline }} />
          </div>
        )}
      </div>
      <span className="mt-2 flex items-start justify-center gap-1.5 text-center text-[12px] leading-4 text-text-secondary" aria-hidden>
        <span className="mt-1"><KeyDot color={spec.dot} hollow={spec.hollow} /></span>
        <span>{spec.label}</span>
      </span>
    </li>
  );
}

/** One horizontal meter for narrow screens: a name and figures, with the bar under them. */
function Bar({ spec, hour, max, ms }: { spec: MeterSpec; hour: number; max: number; ms: number }) {
  const now = spec.now[hour] ?? 0;
  const was = spec.was ? spec.was[hour] ?? 0 : null;
  const f = clamp01(now / max);
  const g = was === null ? null : clamp01(was / max);
  const transition = ms > 0 ? `transform ${ms}ms linear` : undefined;
  return (
    <li aria-label={spoken(spec, now, was)}>
      <div className="flex items-baseline justify-between gap-3" aria-hidden>
        <span className="flex items-center gap-1.5 text-[13px] text-text-secondary"><KeyDot color={spec.dot} hollow={spec.hollow} />{spec.label}</span>
        <span className="flex items-baseline gap-2.5">
          {was !== null && <span className="flex items-center gap-1 text-[11px] text-muted-foreground tabular"><AsIsKey vertical />{fmt.int(was)}</span>}
          <span className="text-[15px] text-foreground"><Odometer value={Math.round(now)} format={fmt.int} /></span>
        </span>
      </div>
      <div className="relative mt-1.5 h-3 overflow-hidden rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.035)]" aria-hidden>
        <div className="absolute inset-0" style={{ transform: `translateX(${(-(1 - f) * 100).toFixed(2)}%)`, transition }}>
          <div className="h-full w-full border-r-2 border-[rgb(255_255_255/0.88)] bg-[rgb(255_255_255/0.15)]" />
        </div>
        {g !== null && (
          <div className="absolute inset-0" style={{ transform: `translateX(${(-(1 - g) * 100).toFixed(2)}%)`, transition }}>
            <div className="absolute inset-y-0 right-0 w-[2px] translate-x-1/2" style={{ background: PLAN_COLORS.baseline }} />
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * The city's power this hour: demand and every source the two plans use, plus what happens inside the
 * buildings and car parks, all on one MW scale so the meters compare. The level is the city with the
 * changes; the grey mark is the city as it is.
 */
export function Meters({ specs, hour, scale, ms, className }: {
  specs: MeterSpec[]; hour: number; scale: { hi: number; ticks: number[] }; ms: number; className?: string;
}) {
  const wide = useMedia("(min-width: 640px)");
  const zone = specs.filter((s) => s.group === "zone");
  const city = specs.filter((s) => s.group === "city");
  const max = Math.max(1, scale.hi);

  const legend = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-3.5 rounded-[3px] border-t-2 border-[rgb(255_255_255/0.88)] bg-[rgb(255_255_255/0.15)]" aria-hidden />With the changes</span>
      <span className="inline-flex items-center gap-1.5"><AsIsKey />As it is</span>
      <span>MW this hour, one scale for every meter</span>
    </div>
  );

  if (!wide) {
    return (
      <figure className={cn("min-w-0", className)} aria-label="Power this hour, by source">
        <ul className="space-y-3">{zone.map((s) => <Bar key={s.key} spec={s} hour={hour} max={max} ms={ms} />)}</ul>
        {city.length > 0 && (
          <>
            <p className="mt-4 border-t border-hairline pt-3 text-[12px] text-muted-foreground">Inside the city, behind the meter</p>
            <ul className="mt-2 space-y-3">{city.map((s) => <Bar key={s.key} spec={s} hour={hour} max={max} ms={ms} />)}</ul>
          </>
        )}
        <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground tabular" aria-hidden><span>0</span><span>{fmt.int(max)} MW</span></div>
        <figcaption className="mt-3">{legend}</figcaption>
      </figure>
    );
  }

  return (
    <figure className={cn("min-w-0", className)} aria-label="Power this hour, by source">
      <div className="mb-1 flex text-[11px] text-muted-foreground" aria-hidden>
        <span className="w-12 shrink-0" />
        <span className="flex-1" style={{ flexGrow: zone.length }}>Served and supplied by the grid zone</span>
        {city.length > 0 && <span className="pl-3" style={{ flexGrow: city.length, flexBasis: 0 }}>Inside the city</span>}
      </div>
      <div className="relative">
        {/* One MW scale behind every tube */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0" style={{ top: HEAD + 6, height: TUBE }}>
          {scale.ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 flex items-center" style={{ bottom: `${(t / max) * 100}%`, transform: "translateY(50%)" }}>
              <span className="w-11 shrink-0 pr-2 text-right text-[11px] leading-none text-muted-foreground tabular">{fmt.int(t)}</span>
              <span className="h-px flex-1 bg-[rgb(255_255_255/0.07)]" />
            </div>
          ))}
        </div>
        <div className="relative flex items-stretch pl-12">
          <ul className="flex min-w-0 justify-around gap-1" style={{ flexGrow: zone.length, flexBasis: 0 }}>
            {zone.map((s) => <Tube key={s.key} spec={s} hour={hour} max={max} ms={ms} />)}
          </ul>
          {city.length > 0 && (
            <>
              <span className="mx-1 w-px shrink-0 bg-hairline-strong" aria-hidden />
              <ul className="flex min-w-0 justify-around gap-1" style={{ flexGrow: city.length, flexBasis: 0 }}>
                {city.map((s) => <Tube key={s.key} spec={s} hour={hour} max={max} ms={ms} />)}
              </ul>
            </>
          )}
        </div>
      </div>
      <figcaption className="mt-3 pl-12">{legend}</figcaption>
    </figure>
  );
}
