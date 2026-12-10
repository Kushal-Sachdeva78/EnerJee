import { useId } from "react";
import { TONES, type Tone } from "./capsule";
import { cn } from "@/lib/utils";

/**
 * A half-circle dial with tick marks and a knob at the value: the reference's "Flasks per day"
 * card. `value` runs 0..1 along the arc; the knob and the coloured arc move with transitions, so
 * the dial swings to each new value.
 */
export function ArcDial({ value, tone = "amber", label, caption, className, ticks = 36, ariaLabel }: {
  value: number; tone?: Tone; label: React.ReactNode; caption?: React.ReactNode; className?: string; ticks?: number;
  /** A spoken name for the dial; without one (and without a text label) the arc is decorative. */
  ariaLabel?: string;
}) {
  const name = ariaLabel ?? (typeof label === "string" ? `${label}${typeof caption === "string" ? `, ${caption}` : ""}` : undefined);
  const id = useId().replace(/:/g, "");
  const v = Math.max(0, Math.min(1, value));
  const R = 100, cx = 120, cy = 118;
  const angle = Math.PI * (1 - v); // 180deg (left) to 0deg (right)
  const kx = cx + R * Math.cos(angle), ky = cy - R * Math.sin(angle);
  const arcLen = Math.PI * R;
  // One accent: the arc and lit ticks are amber whatever the tone; the tone only names the series.
  void TONES[tone];
  const a = "#ffb224", b = "#ffb224", c = "#ffb224";
  return (
    <div className={cn("relative", className)}>
      {/* The value and caption are text below; the arc only draws them, so it is hidden unless it has a name */}
      <svg viewBox="0 0 240 136" className="block h-auto w-full" {...(name ? { role: "img", "aria-label": name } : { "aria-hidden": true })}>
        <defs>
          <linearGradient id={`g${id}`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor={a} />
            <stop offset="0.55" stopColor={b} />
            <stop offset="1" stopColor={c} />
          </linearGradient>
        </defs>
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const t = Math.PI * (1 - i / ticks);
          const r1 = R + 10, r2 = R + (i % 6 === 0 ? 18 : 14);
          return (
            <line key={i} x1={cx + r1 * Math.cos(t)} y1={cy - r1 * Math.sin(t)} x2={cx + r2 * Math.cos(t)} y2={cy - r2 * Math.sin(t)}
              stroke={i / ticks <= v ? b : "rgb(255 255 255 / 0.22)"} strokeWidth={1.2} strokeLinecap="round" style={{ transition: "stroke 300ms" }} />
          );
        })}
        <path d={`M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy}`} fill="none" stroke="rgb(255 255 255 / 0.1)" strokeWidth={8} strokeLinecap="round" />
        <path d={`M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy}`} fill="none" stroke={`url(#g${id})`} strokeWidth={8} strokeLinecap="round"
          strokeDasharray={arcLen} strokeDashoffset={arcLen * (1 - v)} style={{ transition: "stroke-dashoffset 600ms cubic-bezier(0.77,0,0.175,1)" }} />
        <g style={{ transform: `translate(${kx}px, ${ky}px)`, transition: "transform 600ms cubic-bezier(0.77,0,0.175,1)" }}>
          <circle r={11} fill="#f8f9fa" stroke="rgb(0 0 0 / 0.25)" strokeWidth={1} />
          <circle r={4} fill={b} />
        </g>
      </svg>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 text-center">
        <div className="text-[30px] font-light leading-none tracking-[-0.02em] tabular">{label}</div>
        {caption && <div className="mt-1 text-[12px] text-muted-foreground">{caption}</div>}
      </div>
    </div>
  );
}
