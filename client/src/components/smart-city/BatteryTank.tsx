import { Odometer } from "@/components/ui/odometer";
import { PLAN_COLORS, SOURCES, fmt } from "@/lib/energy";
import { clamp01 } from "@/lib/motion";
import { KeyDot } from "./Meters";

const BATTERY = SOURCES.find((s) => s.key === "batteryDischarge")!.color;

/**
 * The battery's state of charge as a capsule that fills and drains: the level is the changed plan's
 * battery, the grey mark the city as it is (each as a share of its own plan's battery).
 */
export function BatteryTank({ capNow, capWas, socNow, socWas, charge, discharge, ms }: {
  capNow: number; capWas: number; socNow: number; socWas: number; charge: number; discharge: number; ms: number;
}) {
  if (capNow < 1) {
    return (
      <div className="flex h-[72px] items-center justify-between gap-3 rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.04)] px-5">
        <span className="flex items-center gap-2 text-[15px] text-text-secondary"><KeyDot color={BATTERY} />No battery</span>
        <span className="max-w-[11rem] text-right text-[12px] leading-4 text-muted-foreground">
          The changed plan builds none{capWas >= 1 ? `; as it is, ${fmt.int(capWas)} MWh` : ", and neither does the city as it is"}.
        </span>
      </div>
    );
  }
  const f = clamp01(socNow / capNow);
  const g = capWas >= 1 ? clamp01(socWas / capWas) : null;
  const pct = Math.round(f * 100);
  const state = charge > 0.5 ? `Charging, ${fmt.int(charge)} MW`
    : discharge > 0.5 ? `Supplying ${fmt.int(discharge)} MW`
    : f < 0.005 ? "Empty"
    : f > 0.995 ? "Full"
    : "Holding its charge";
  const transition = ms > 0 ? `transform ${ms}ms linear` : undefined;
  return (
    <div
      className="relative isolate flex h-[72px] items-center justify-between gap-3 overflow-hidden rounded-full border border-hairline-strong bg-[rgb(255_255_255/0.04)] px-5"
      role="img"
      aria-label={`Battery ${pct}% full, ${fmt.int(socNow)} of ${fmt.int(capNow)} MWh. ${state}.${g !== null ? ` As it is, ${Math.round(g * 100)}% full.` : ""}`}
    >
      <div aria-hidden className="absolute inset-0 -z-10" style={{ transform: `translateX(${(-(1 - f) * 100).toFixed(2)}%)`, transition }}>
        <div className="h-full w-full bg-[rgb(255_255_255/0.13)]" />
      </div>
      {g !== null && (
        // The city as it is: notches on the rims, clear of the text.
        <div aria-hidden className="absolute inset-0 -z-10" style={{ transform: `translateX(${(-(1 - g) * 100).toFixed(2)}%)`, transition }}>
          <div className="absolute right-0 top-0 h-2.5 w-[2px] translate-x-1/2 rounded-b-full" style={{ background: PLAN_COLORS.baseline }} />
          <div className="absolute bottom-0 right-0 h-2.5 w-[2px] translate-x-1/2 rounded-t-full" style={{ background: PLAN_COLORS.baseline }} />
        </div>
      )}
      <span className="flex items-baseline gap-1 text-[26px] font-light leading-none tracking-[-0.03em]" aria-hidden>
        <Odometer value={pct} format={(v) => String(v)} />
        <span className="text-[12px] tracking-normal text-muted-foreground">% full</span>
      </span>
      <span className="flex flex-col items-end text-right text-[12px] leading-4 text-text-secondary" aria-hidden>
        <span className="flex items-center gap-1.5 text-foreground"><KeyDot color={BATTERY} />{state}</span>
        <span className="tabular">{fmt.int(socNow)} of {fmt.int(capNow)} MWh</span>
      </span>
    </div>
  );
}
