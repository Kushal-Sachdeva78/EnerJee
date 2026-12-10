import { cn } from "@/lib/utils";

/**
 * A check mark that draws itself: `progress` 0..1 traces the ring, then the tick. Drive it from a
 * scroll mapping (scrubbed) or set it to 1 when a check passes (it transitions). `ok={false}` draws
 * a cross in the destructive colour instead.
 */
export function DrawCheck({ progress = 1, ok = true, size = 22, className, animate = true }: {
  progress?: number; ok?: boolean; size?: number; className?: string; animate?: boolean;
}) {
  const ring = 2 * Math.PI * 10;
  const ringP = Math.min(1, progress / 0.6);
  const tickP = Math.max(0, (progress - 0.45) / 0.55);
  const color = ok ? "var(--positive)" : "var(--destructive)";
  const transition = animate ? "stroke-dashoffset 420ms cubic-bezier(0.32,0.72,0,1)" : "none";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cn("shrink-0", className)} aria-hidden>
      <circle cx={12} cy={12} r={10} fill="none" stroke="rgb(255 255 255 / 0.12)" strokeWidth={1.5} />
      <circle cx={12} cy={12} r={10} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round"
        strokeDasharray={ring} strokeDashoffset={ring * (1 - ringP)} transform="rotate(-90 12 12)" style={{ transition }} />
      {ok ? (
        <path d="M7.5 12.4 10.6 15.4 16.6 9" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
          pathLength={1} strokeDasharray={1} strokeDashoffset={1 - tickP} style={{ transition }} />
      ) : (
        <path d="M8.5 8.5 15.5 15.5 M15.5 8.5 8.5 15.5" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round"
          pathLength={1} strokeDasharray={1} strokeDashoffset={1 - tickP} style={{ transition }} />
      )}
    </svg>
  );
}
