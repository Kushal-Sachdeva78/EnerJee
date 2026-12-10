// Motion helpers, after the design pack's motion reference: every value that follows another (scroll,
// pointer, time) goes through one clamped mapping, and per-frame values are written straight onto
// elements, never through React state.
import { useEffect, useRef } from "react";

export const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** Where `v` sits between inMin and inMax (clamped), mapped onto outMin..outMax, optionally eased. */
export function mapRange(v: number, [inMin, inMax]: [number, number], [outMin, outMax]: [number, number], ease: (t: number) => number = (t) => t) {
  const t = clamp01((v - inMin) / (inMax - inMin));
  return outMin + ease(t) * (outMax - outMin);
}

export const ease = {
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  outQuart: (t: number) => 1 - Math.pow(1 - t, 4),
};

/** Curves from the timing table: ease-out for things arriving, ease-in-out for moving in place. */
export const CURVE = {
  out: [0.32, 0.72, 0, 1] as [number, number, number, number],
  inOut: [0.77, 0, 0.175, 1] as [number, number, number, number],
};

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Calls `onFrame(progress)` once per animation frame in which the page scrolled or resized, while `ref`'s element is near the viewport.
 * progress is 0 when the element's top reaches the bottom of the viewport... unless `pinned` is
 * set, in which case it runs 0..1 across the element's scrollable height (for sticky scenes).
 */
export function useScrollFrame(
  ref: React.RefObject<HTMLElement | null>,
  onFrame: (progress: number, rect: DOMRect) => void,
  opts: { pinned?: boolean } = {},
) {
  const cb = useRef(onFrame);
  cb.current = onFrame;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let visible = true;
    let last = -1;
    let queued = false;
    const update = () => {
      queued = false;
      if (!visible) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const p = opts.pinned
        ? clamp01(-r.top / Math.max(1, r.height - vh))
        : clamp01((vh - r.top) / (vh + r.height));
      if (Math.abs(p - last) > 0.0004) { last = p; cb.current(p, r); }
    };
    const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) schedule(); }, { rootMargin: "200px 0px" });
    io.observe(el);
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => { io.disconnect(); window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule); };
  }, [ref, opts.pinned]);
}
