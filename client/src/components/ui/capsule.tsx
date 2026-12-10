import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Series identities. Capsules and chips are neutral frosted glass; a source's colour appears only
 * as a small key dot (as in a chart legend), never as a fill.
 */
export const TONES = {
  solar: { dot: "#d28e05" },
  wind: { dot: "#00a888" },
  battery: { dot: "#9887ef" },
  grid: { dot: "#e76624" },
  hydro: { dot: "#338ced" },
  amber: { dot: "#ffb224" },
  co2: { dot: "#8b9197" },
} as const;
export type Tone = keyof typeof TONES;

/** The frosted-glass fill used by capsules (kept as a function for callers that build their own). */
export function liquid(_tone?: Tone) {
  return "linear-gradient(180deg, rgb(255 255 255 / 0.09), rgb(255 255 255 / 0.04))";
}

/**
 * A rounded frosted-glass capsule holding one figure. `level` (0..1) draws a thin neutral gauge
 * along the bottom edge; `tone` only sets the small key dot beside the label.
 */
export function Capsule({
  value, unit, label, tone, level, size = "md", className, children,
}: {
  value: React.ReactNode; unit?: React.ReactNode; label?: React.ReactNode; tone?: Tone; level?: number;
  size?: "sm" | "md" | "lg"; className?: string; children?: React.ReactNode;
}) {
  const dims = { sm: "h-14 px-4 text-[20px]", md: "h-[72px] px-5 text-[28px]", lg: "h-24 px-6 text-[40px]" }[size];
  return (
    <div
      className={cn("relative isolate flex items-center justify-between gap-3 overflow-hidden rounded-full border border-hairline-strong text-foreground backdrop-blur-md", dims, className)}
      style={{ background: liquid(), boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.08)" }}
    >
      <span className="relative flex items-baseline gap-1 font-light leading-none tracking-[-0.03em] tabular">
        {value}
        {unit && <span className="text-[max(11px,0.45em)] font-normal tracking-normal text-muted-foreground">{unit}</span>}
      </span>
      {(label || children) && (
        <span className="relative flex max-w-[9rem] items-center gap-1.5 text-right text-[12px] leading-4 text-text-secondary">
          {tone && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONES[tone].dot }} aria-hidden />}
          {label}{children}
        </span>
      )}
      {level !== undefined && (
        <span className="pointer-events-none absolute inset-x-6 bottom-2 h-[2px] overflow-hidden rounded-full bg-[rgb(255_255_255/0.1)]" aria-hidden>
          <span className="block h-full origin-left rounded-full bg-[rgb(255_255_255/0.7)] transition-transform duration-500"
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, level))})`, transitionTimingFunction: "cubic-bezier(0.77,0,0.175,1)" }} />
        </span>
      )}
    </div>
  );
}

/** A small neutral rounded chip, for a label set inline or in a row. */
export function Chip({ tone, children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("mx-0.5 inline-flex items-center gap-1.5 rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.05)] px-[0.6em] py-[0.08em] align-[0.06em] text-[0.82em] leading-[1.35] text-foreground", className)}>
      {tone && <span className="h-[0.5em] w-[0.5em] rounded-full" style={{ background: TONES[tone].dot }} aria-hidden />}
      {children}
    </span>
  );
}
