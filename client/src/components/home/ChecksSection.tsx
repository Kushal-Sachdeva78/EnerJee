import { useRef, useState } from "react";
import type { StoryData } from "./story";
import { DrawCheck } from "@/components/ui/draw-check";
import { mapRange, useScrollFrame } from "@/lib/motion";
import { fmt } from "@/lib/energy";

/**
 * The plan's constraints, measured on every modelled hour, with a check that draws itself as each
 * line reaches the reading position. The values come from scripts/build-story-data.ts.
 */
export function ChecksSection({ story }: { story: StoryData }) {
  const ref = useRef<HTMLElement>(null);
  const c = story.checks;
  const better = (100 * (c.objectiveBaseline - c.objectiveLp)) / c.objectiveBaseline;
  const items = [
    { title: `Demand met in every one of the ${fmt.int(c.hours)} modelled hours`, value: `largest gap ${c.worstBalanceMW < 0.001 ? "under 0.001" : c.worstBalanceMW.toFixed(3)} MW` },
    { title: "The battery never runs below empty or above full", value: `${c.minSocMWh.toFixed(0)} to ${Math.round(100 * c.maxSocShare)}% of ${fmt.int(story.capacity.batteryMWh)} MWh` },
    { title: `Imports stay within the ${fmt.int(c.importLimitMW)} MW connection`, value: `peak ${fmt.int(c.maxImportMW)} MW` },
    { title: "No diesel backup is needed", value: `${c.backupHours} hours of backup` },
    { title: "Better than the rule of thumb on its own objective", value: `${better.toFixed(1)}% lower` },
    { title: "The automated tests pass on every push", value: "GitHub Actions" },
  ];
  const [progress, setProgress] = useState<number[]>(() => items.map(() => 0));

  useScrollFrame(ref, (_p, rect) => {
    const vh = window.innerHeight;
    // Each line draws over the stretch of scroll where it moves from 85% to 60% of the viewport.
    const next = items.map((_, i) => {
      const lineTop = rect.top + 150 + i * 64;
      return Math.round(mapRange(lineTop, [vh * 0.85, vh * 0.6], [0, 1]) * 50) / 50;
    });
    setProgress((cur) => (cur.every((v, i) => v === next[i]) ? cur : next));
  });

  return (
    <section ref={ref} className="relative" aria-labelledby="checks-title">
      <div className="mx-auto max-w-[1440px] px-4 py-28 sm:px-8 lg:px-10">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <div>
            <h2 id="checks-title" className="max-w-[16ch] text-[clamp(28px,3.2vw,46px)] font-light leading-[1.05] tracking-[-0.025em]">
              Checked, hour by hour.
            </h2>
            <p className="mt-4 max-w-[30rem] text-[16px] leading-7 text-text-secondary">
              A plan is only useful if it obeys the physics and the limits. These are measured on {story.region.name}'s plan across all
              four modelled weeks, and the same checks run as tests on every region.
            </p>
            <a href="https://github.com/Kushal-Sachdeva78/EnerJee/actions" target="_blank" rel="noreferrer"
              className="mt-6 inline-block text-[15px] text-text-secondary underline decoration-hairline-strong underline-offset-4 hover:text-foreground">
              See the test runs on GitHub
            </a>
          </div>
          <ul className="glass-strong divide-y divide-[var(--hairline)] px-5">
            {items.map((it, i) => (
              <li key={it.title} className="flex items-center gap-4 py-4">
                <DrawCheck progress={progress[i]} animate={false} size={24} />
                <span className="flex-1 text-[15px] leading-6">{it.title}</span>
                <span className="text-right text-[13px] text-muted-foreground tabular">{it.value}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
