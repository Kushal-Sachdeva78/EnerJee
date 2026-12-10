import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { CHART } from "@/lib/energy";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Width of an element in CSS pixels, kept up to date; charts draw in pixel space so text stays legible. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.round(el.getBoundingClientRect().width));
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

const snap = (v: number, min: number, step: number) => Math.round((min + Math.round((v - min) / step) * step) * 1e6) / 1e6;

/**
 * Pointer and keyboard handling for a value chosen along one axis of a plot: a mouse scrubs on
 * hover, touch and pen drag, arrow keys step (Shift for ten steps), Home and End jump to the ends.
 * Spread the result on the element that covers the plot area. `vertical` reads the pointer's
 * height instead, with the minimum at the bottom.
 */
export function useScrub({ value, min, max, step, onChange, label, valueText, vertical = false, hover = true }: {
  value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string; valueText: string;
  vertical?: boolean; hover?: boolean;
}) {
  const dragging = useRef(false);
  const fromPointer = (el: HTMLElement, clientX: number, clientY: number) => {
    const r = el.getBoundingClientRect();
    const t = vertical
      ? Math.min(1, Math.max(0, (r.bottom - clientY) / Math.max(1, r.height)))
      : Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
    return Math.min(max, Math.max(min, snap(min + t * (max - min), min, step)));
  };
  return {
    role: "slider" as const,
    tabIndex: 0,
    "aria-label": label,
    "aria-valuemin": min,
    "aria-valuemax": max,
    "aria-valuenow": value,
    "aria-valuetext": valueText,
    "aria-orientation": vertical ? ("vertical" as const) : ("horizontal" as const),
    style: { touchAction: vertical ? "pan-x" : "pan-y" } as React.CSSProperties,
    onPointerDown(e: React.PointerEvent<HTMLElement>) {
      dragging.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      onChange(fromPointer(e.currentTarget, e.clientX, e.clientY));
    },
    onPointerMove(e: React.PointerEvent<HTMLElement>) {
      if (dragging.current || (hover && e.pointerType === "mouse")) onChange(fromPointer(e.currentTarget, e.clientX, e.clientY));
    },
    onPointerUp(e: React.PointerEvent<HTMLElement>) {
      dragging.current = false;
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    },
    onPointerCancel() { dragging.current = false; },
    onKeyDown(e: React.KeyboardEvent<HTMLElement>) {
      const big = e.shiftKey ? 10 : 1;
      let next: number | null = null;
      if (e.key === "ArrowRight" || e.key === "ArrowUp") next = value + step * big;
      else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = value - step * big;
      else if (e.key === "PageUp") next = value + step * 10;
      else if (e.key === "PageDown") next = value - step * 10;
      else if (e.key === "Home") next = min;
      else if (e.key === "End") next = max;
      if (next === null) return;
      e.preventDefault();
      onChange(Math.min(max, Math.max(min, snap(next, min, step))));
    },
  };
}

/** A section heading and its one- or two-sentence lead, set straight on the page. */
export function SectionHead({ id, title, children, className }: { id: string; title: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("max-w-[40rem]", className)}>
      <h2 id={`${id}-title`} className="text-[clamp(30px,3.4vw,46px)] font-light leading-[1.04] tracking-[-0.025em]">{title}</h2>
      {children && <div className="mt-4 space-y-3 text-[17px] leading-7 text-text-secondary">{children}</div>}
    </div>
  );
}

/** An instrument's frosted card: 24 px corners, hairline border, its title and controls on one row. */
export function Card({ title, aside, children, className, labelledBy }: {
  title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; labelledBy?: string;
}) {
  return (
    <figure className={cn("glass-strong min-w-0 p-4 sm:p-6", className)} aria-labelledby={labelledBy}>
      {(title || aside) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {title && <figcaption id={labelledBy} className="text-[15px] leading-5 text-foreground">{title}</figcaption>}
          {aside}
        </div>
      )}
      {children}
    </figure>
  );
}

/** Long forms behind a disclosure: equations in full, tables of every value, the fine print. */
export function Disclosure({ summary, children, className }: { summary: ReactNode; children: ReactNode; className?: string }) {
  return (
    <details className={cn("group border-t border-hairline", className)}>
      <summary className="flex cursor-pointer list-none items-center gap-2.5 py-3.5 text-[14px] text-text-secondary transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-hairline-strong transition-transform duration-200 group-open:rotate-90" aria-hidden>
          <svg width="8" height="8" viewBox="0 0 10 10"><path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
        {summary}
      </summary>
      <div className="pb-5 text-[14px] leading-6 text-text-secondary">{children}</div>
    </details>
  );
}

/** Legend keys: a short line for lines, a small rounded square for fills, a dot for points. */
export function Key({ color, kind = "line", children, dashed }: { color: string; kind?: "line" | "box" | "dot"; children: ReactNode; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-text-secondary">
      {kind === "line" && (
        <svg width="16" height="8" aria-hidden><line x1="0" y1="4" x2="16" y2="4" stroke={color} strokeWidth="2" strokeDasharray={dashed ? "3 3" : undefined} strokeLinecap="round" /></svg>
      )}
      {kind === "box" && <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} aria-hidden />}
      {kind === "dot" && <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color }} aria-hidden />}
      {children}
    </span>
  );
}

/** A labelled value in an instrument's readout. */
export function Readout({ label, children, note, className }: { label: ReactNode; children: ReactNode; note?: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="label">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1.5 text-foreground">{children}</div>
      {note && <div className="mt-1 text-[12px] leading-4 text-muted-foreground">{note}</div>}
    </div>
  );
}

/** Pick a region; a pill-shaped select, because the list grows with the model. */
export function RegionSelect({ value, options, onChange, label }: { value: string; options: string[]; onChange: (v: string) => void; label: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label}
        className="h-8 w-auto min-w-[8.5rem] gap-2 rounded-full border-hairline-strong bg-[rgb(255_255_255/0.05)] px-3.5 text-[13px] text-foreground hover:bg-[rgb(255_255_255/0.09)] focus:ring-offset-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="rounded-2xl border-hairline-strong bg-[rgb(23_25_28/0.96)] backdrop-blur-xl">
        {options.map((o) => (
          <SelectItem key={o} value={o} className="rounded-lg text-[13px]">{o}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Horizontal gridlines with tick labels, for charts drawn in pixel space. */
export function YGrid({ ticks, y, x0, x1, format }: { ticks: number[]; y: (v: number) => number; x0: number; x1: number; format: (v: number) => string }) {
  return (
    <g aria-hidden>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x0} x2={x1} y1={y(t)} y2={y(t)} stroke={CHART.grid} strokeWidth={1} />
          <text x={x0 - 8} y={y(t) + 4} fontSize={11} fill={CHART.muted} textAnchor="end">{format(t)}</text>
        </g>
      ))}
    </g>
  );
}

export function XTicks({ ticks, x, y, format, anchorEnds }: { ticks: number[]; x: (v: number) => number; y: number; format: (v: number) => string; anchorEnds?: boolean }) {
  return (
    <g aria-hidden>
      {ticks.map((t, i) => (
        <text key={t} x={x(t)} y={y} fontSize={11} fill={CHART.muted}
          textAnchor={anchorEnds && i === 0 ? "start" : anchorEnds && i === ticks.length - 1 ? "end" : "middle"}>{format(t)}</text>
      ))}
    </g>
  );
}

/** A path through (x, y) points. */
export const linePath = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");

/** The chart surface behind marks, for the 2 px ring around markers. */
export const SURFACE = "#0e1012";
export const AMBER = "#ffb224";

/** A marker: amber fill with a ring in the surface colour, so it stays legible over lines. */
export function Knob({ cx, cy, r = 6 }: { cx: number; cy: number; r?: number }) {
  return <circle cx={cx} cy={cy} r={r} fill={AMBER} stroke={SURFACE} strokeWidth={2} />;
}
