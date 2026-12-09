import { useEffect, useRef, useState } from "react";
import { animate } from "animejs";

/** Animates a number from its previous value to `target` with Anime.js. */
export function useCountUp(target: number, duration = 900): number {
  const [value, setValue] = useState(target);
  const from = useRef(target);

  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !Number.isFinite(target)) {
      setValue(target);
      from.current = target;
      return;
    }
    const state = { v: from.current };
    const anim = animate(state, {
      v: target,
      duration,
      ease: "outExpo",
      onUpdate: () => setValue(state.v),
      onComplete: () => { from.current = target; },
    });
    return () => { anim.pause(); from.current = state.v; };
  }, [target, duration]);

  return value;
}
