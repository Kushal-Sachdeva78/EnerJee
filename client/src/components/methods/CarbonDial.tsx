import { useRef, useState } from "react";
import { ArcDial } from "@/components/ui/arc-dial";
import { Odometer } from "@/components/ui/odometer";
import Equation from "@/components/Equation";
import { impliedCarbonPrice, effectiveCostWeight, KAPPA } from "@shared/model/lp";
import { GRID, EMISSIONS_T_PER_MWH } from "@shared/model/regions";
import { fmt } from "@/lib/energy";
import { Card } from "./ui";

/** Rupees per tonne, from the model's own constant (rupees crore per kt). */
const KAPPA_RS_PER_T = (KAPPA * 1e7) / 1e3;
const STEP = 0.01;
const DEFAULT = 0.5;

// The dial's geometry, in its own viewBox (components/ui/arc-dial.tsx): 240 x 136, centre (120, 118).
const VB = { w: 240, h: 136, cx: 120, cy: 118 };

/**
 * The planner's one slider, as a dial: drag the knob round the arc (or use the arrow keys) and the
 * carbon price the weight implies rolls to its new value. Left cuts CO2, right cuts cost.
 */
export function CarbonDial() {
  const [s, setS] = useState(DEFAULT);
  const dragging = useRef(false);
  const price = impliedCarbonPrice(s);
  const wc = effectiveCostWeight(s);

  const fromPointer = (el: HTMLElement, clientX: number, clientY: number) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + (VB.cx / VB.w) * r.width, cy = r.top + (VB.cy / VB.h) * r.height;
    const dx = clientX - cx, dy = cy - clientY;
    // Below the dial's baseline the knob stays at the nearer end.
    const angle = dy < 0 ? (dx < 0 ? Math.PI : 0) : Math.atan2(dy, dx);
    const v = 1 - angle / Math.PI;
    return Math.min(1, Math.max(0, Math.round(v / STEP) * STEP));
  };
  const set = (v: number) => setS(Math.round(Math.min(1, Math.max(0, v)) * 100) / 100);

  return (
    <Card labelledBy="dial-title" title="What a tonne of CO₂ is worth to the plan" className="flex flex-col">
      <div className="relative mx-auto w-full max-w-[380px]">
        <ArcDial
          value={s}
          label={<Odometer value={Math.round(price)} format={fmt.rs} className="text-[34px] font-light leading-none" />}
          caption={`a tonne, at a weight on cost of ${s.toFixed(2)}`}
        />
        <div
          role="slider"
          tabIndex={0}
          aria-label="Weight on cost; the rest goes to CO₂"
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={s}
          aria-valuetext={`${s.toFixed(2)}: carbon priced at ${Math.round(price)} rupees a tonne`}
          className="absolute inset-x-0 top-0 aspect-[240/118] cursor-grab touch-none rounded-t-full active:cursor-grabbing"
          onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); set(fromPointer(e.currentTarget.parentElement!, e.clientX, e.clientY)); }}
          onPointerMove={(e) => { if (dragging.current) set(fromPointer(e.currentTarget.parentElement!, e.clientX, e.clientY)); }}
          onPointerUp={(e) => { dragging.current = false; e.currentTarget.releasePointerCapture?.(e.pointerId); }}
          onPointerCancel={() => { dragging.current = false; }}
          onKeyDown={(e) => {
            const big = e.shiftKey ? 10 : 1;
            const next =
              e.key === "ArrowRight" || e.key === "ArrowUp" ? s + STEP * big
                : e.key === "ArrowLeft" || e.key === "ArrowDown" ? s - STEP * big
                  : e.key === "PageUp" ? s + 0.1 : e.key === "PageDown" ? s - 0.1
                    : e.key === "Home" ? 0 : e.key === "End" ? 1 : null;
            if (next === null) return;
            e.preventDefault();
            set(next);
          }}
        />
      </div>
      <div className="mx-auto mt-3 flex w-full max-w-[380px] justify-between text-[12px] text-muted-foreground">
        <span>Cut CO₂</span>
        <button type="button" onClick={() => set(DEFAULT)} className="rounded-full px-2.5 py-0.5 text-text-secondary transition-colors hover:bg-[rgb(255_255_255/0.08)] hover:text-foreground">
          The planner's start, {DEFAULT.toFixed(2)}
        </button>
        <span>Cut cost</span>
      </div>

      <div className="mt-5 space-y-3 border-t border-hairline pt-4 text-[14px] leading-6 text-text-secondary">
        <div className="text-foreground">
          <Equation tex={String.raw`\text{price} = \frac{1 - w_c}{w_c}\,\kappa,\qquad \kappa = \frac{p_{\text{grid}}}{\varepsilon_{\text{grid}}}`} />
        </div>
        <p>
          <Equation inline tex="\kappa" /> is the grid's price per tonne it emits: {fmt.rs(GRID.basePricePerMWh)} a MWh ÷ {EMISSIONS_T_PER_MWH.grid} t
          a MWh = <span className="text-foreground tabular">{fmt.rs(KAPPA_RS_PER_T)}</span> a tonne. It puts cost and CO₂ on one scale, so the plan
          cuts every tonne that costs less than the price above to avoid.
        </p>
        <p>
          The weight on cost is <span className="text-foreground tabular">{wc.toFixed(3)}</span> here: the slider never quite reaches zero
          cost weight, because a plan that ignored cost would build without limit.
        </p>
      </div>
    </Card>
  );
}
