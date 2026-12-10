import { useRef } from "react";
import { Link } from "wouter";
import { ArrowUp } from "lucide-react";
import { MAP_CREDITS } from "@/components/map/map-style";
import { mapRange, useScrollFrame, prefersReducedMotion } from "@/lib/motion";

const base = import.meta.env.BASE_URL;

const COLUMNS: { title: string; links: { label: string; href: string; external?: boolean }[] }[] = [
  {
    title: "Explore",
    links: [
      { label: "Planner", href: "/planner" },
      { label: "Smart City", href: "/smart-city" },
      { label: "EnerJeePT", href: "/enerjeept" },
      { label: "Methods", href: "/methods" },
    ],
  },
  {
    title: "Data",
    links: [
      { label: "NASA POWER weather", href: "https://power.larc.nasa.gov/", external: true },
      { label: "CSEP Electricity & Carbon Tracker", href: "https://carbontracker.in/", external: true },
      { label: "IPCC AR5 life-cycle emissions", href: "https://www.ipcc.ch/report/ar5/wg3/", external: true },
      { label: "Sentinel-2 cloudless (EOX)", href: "https://s2maps.eu", external: true },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "Source on GitHub", href: "https://github.com/Kushal-Sachdeva78/EnerJee", external: true },
      { label: "Hackathon version (v1)", href: "https://github.com/Kushal-Sachdeva78/EnerJee/tree/v1-hackathon", external: true },
      { label: "Tests on every push", href: "https://github.com/Kushal-Sachdeva78/EnerJee/actions", external: true },
      { label: "Kushal Sachdeva", href: "https://github.com/Kushal-Sachdeva78", external: true },
    ],
  },
];

/**
 * The footer: a line to act on, the site's links, the credits the data and imagery require, and
 * the wordmark edge to edge, cut out of the satellite map, which drifts as the footer scrolls in.
 */
export default function SiteFooter() {
  const ref = useRef<HTMLElement>(null);
  const word = useRef<HTMLParagraphElement>(null);
  useScrollFrame(ref, (p) => {
    if (word.current && !prefersReducedMotion()) word.current.style.backgroundPosition = `${mapRange(p, [0, 1], [38, 62]).toFixed(2)}% 46%`;
  });

  return (
    <footer ref={ref} className="relative overflow-hidden border-t border-hairline bg-background">
      <div className="mx-auto max-w-[1440px] px-4 pt-16 sm:px-8 lg:px-10">
        <div className="flex flex-wrap items-end justify-between gap-6 border-b border-hairline pb-10">
          <h2 className="max-w-[18ch] text-[clamp(28px,3.4vw,48px)] font-light leading-[1.05] tracking-[-0.03em]">
            Pick a place, weigh cost against carbon, and watch the plan change.
          </h2>
          <Link href="/planner" className="inline-flex h-12 items-center rounded-full bg-primary px-6 text-[15px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover">
            Open the planner
          </Link>
        </div>

        <div className="grid gap-10 py-10 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1.2fr_1.2fr]">
          <div className="space-y-3 text-[13.5px] leading-6 text-text-secondary">
            <p className="text-[16px] font-semibold tracking-[-0.02em] text-foreground">EnerJee</p>
            <p>
              Plans the solar, wind and batteries a region of India should build with a linear program solved in your
              browser. First place at the ShriTeq Hackathon, November 2025.
            </p>
          </div>
          {COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <p className="label mb-3">{col.title}</p>
              <ul className="space-y-2 text-[14px]">
                {col.links.map((l) => (
                  <li key={l.label}>
                    {l.external ? (
                      <a href={l.href} target="_blank" rel="noreferrer" className="text-text-secondary transition-colors hover:text-foreground">{l.label}</a>
                    ) : (
                      <Link href={l.href} className="text-text-secondary transition-colors hover:text-foreground">{l.label}</Link>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="space-y-1 border-t border-hairline py-6 text-[12px] leading-5 text-muted-foreground">
          <p>Weather: NASA Langley Research Center POWER Project. Demand: The CSEP Electricity and Carbon Tracker, Centre for Social and Economic Progress. Life-cycle emissions: IPCC AR5 WGIII Annex III.</p>
          <p>
            {MAP_CREDITS.map((c, i) => (
              <span key={c.href}>
                {i > 0 && "; "}
                <a className="hover:text-foreground" href={c.href} target="_blank" rel="noreferrer">{c.label}</a>
              </span>
            ))}
            .
          </p>
        </div>
      </div>

      {/* The wordmark, edge to edge, filled with the map */}
      <div className="relative">
        <p
          ref={word}
          aria-hidden
          className="select-none text-center font-extrabold leading-[0.78] tracking-[-0.06em] text-transparent"
          style={{
            fontSize: "min(27vw, 420px)",
            backgroundImage: `linear-gradient(to bottom, rgb(11 12 14 / 0) 55%, rgb(11 12 14 / 0.55)), url(${base}hero/map-india.webp)`,
            backgroundSize: "cover, 160% auto",
            backgroundPosition: "center, 50% 46%",
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            marginBottom: "-0.08em",
          }}
        >
          EnerJee
        </p>
        <div className="absolute inset-x-0 bottom-0 mx-auto flex max-w-[1440px] items-end justify-between gap-4 px-4 pb-5 text-[12px] text-muted-foreground sm:px-8 lg:px-10">
          <span>© Kushal Sachdeva. MIT licence.</span>
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" })}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.06)] text-foreground backdrop-blur transition-colors hover:bg-[rgb(255_255_255/0.12)]"
            aria-label="Back to the top"
          >
            <ArrowUp className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
    </footer>
  );
}
