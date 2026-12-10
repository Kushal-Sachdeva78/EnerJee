import * as React from "react";
import { cn } from "@/lib/utils";

/** Dark frosted glass laid over the map: the one panel style on the site. */
export function Glass({ strong, className, ...props }: React.HTMLAttributes<HTMLDivElement> & { strong?: boolean }) {
  return <div className={cn(strong ? "glass-strong" : "glass", className)} {...props} />;
}

/** A titled block inside a glass panel; blocks are divided by hairlines. */
export function PanelBlock({ title, aside, className, children }: { title?: React.ReactNode; aside?: React.ReactNode; className?: string; children?: React.ReactNode }) {
  return (
    <section className={cn("border-t border-hairline px-5 py-4 first:border-t-0", className)}>
      {(title || aside) && (
        <div className="mb-2 flex items-baseline justify-between gap-3">
          {title && <h3 className="text-[14px] font-normal text-foreground">{title}</h3>}
          {aside && <div className="text-[12px] text-muted-foreground">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** One key figure: a light, large number with its unit, and a line of context under it. */
export function Figure({ label, value, unit, note, size = "lg", className }: {
  label: React.ReactNode; value: React.ReactNode; unit?: React.ReactNode; note?: React.ReactNode; size?: "md" | "lg" | "xl"; className?: string;
}) {
  const sizes = { md: "text-[26px]", lg: "text-[40px]", xl: "text-[56px]" } as const;
  return (
    <div className={cn("min-w-0", className)} data-figure>
      <div className="label">{label}</div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className={cn(sizes[size], "font-light leading-none tracking-[-0.02em] text-foreground tabular")}>{value}</span>
        {unit && <span className="text-[13px] text-muted-foreground">{unit}</span>}
      </div>
      {note && <div className="mt-1.5 text-[12px] leading-4 text-muted-foreground">{note}</div>}
    </div>
  );
}

/** A thin gauge with tick marks, filled to `value` (0 to 1). */
export function Gauge({ value, ticks = 24, color = "var(--primary)", className, label }: { value: number; ticks?: number; color?: string; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className={cn("relative h-3", className)} role="img" aria-label={label ?? `${Math.round(v * 100)}%`}>
      <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-between">
        {Array.from({ length: ticks + 1 }, (_, i) => (
          <span key={i} className="block h-2 w-px" style={{ background: i / ticks <= v ? color : "rgb(255 255 255 / 0.18)" }} />
        ))}
      </div>
      <div className="absolute left-0 top-1/2 h-[2px] -translate-y-1/2 rounded-full" style={{ width: `${v * 100}%`, background: color }} />
    </div>
  );
}
