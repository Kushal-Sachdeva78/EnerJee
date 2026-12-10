import { useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CURVE, prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * A number whose digits roll like an odometer, in the direction of the change: up when the value
 * grows, down when it falls. Only the digits that changed move. Nothing moves on first paint, and
 * reduced motion swaps digits without movement.
 */
export function Odometer({ value, format, className }: { value: number; format: (v: number) => string; className?: string }) {
  const prev = useRef<number | null>(null);
  const dir = prev.current === null || value === prev.current ? 0 : value > prev.current ? 1 : -1;
  const first = prev.current === null;
  prev.current = value;
  const text = format(value);
  const chars = Array.from(text);
  const reduce = prefersReducedMotion();

  return (
    <span className={cn("relative inline-flex overflow-hidden tabular", className)} aria-label={text} role="text">
      {chars.map((ch, i) => {
        const pos = chars.length - i; // key from the right, so units stay aligned as the width changes
        const isDigit = /\d/.test(ch);
        // Spaces collapse inside a flex row, so they are drawn as non-breaking spaces.
        if (!isDigit) return <span key={`s${pos}-${ch}`} aria-hidden className="whitespace-pre">{ch === " " ? " " : ch}</span>;
        return (
          <span key={`d${pos}`} className="relative inline-block" aria-hidden>
            <span className="invisible">{ch}</span>
            <AnimatePresence initial={false} custom={dir} mode="popLayout">
              <motion.span
                key={ch}
                custom={dir}
                className="absolute inset-0"
                initial={first || reduce || dir === 0 ? false : { y: dir > 0 ? "100%" : "-100%", opacity: 0 }}
                animate={{ y: "0%", opacity: 1 }}
                exit={reduce ? { opacity: 0 } : { y: dir > 0 ? "-100%" : "100%", opacity: 0 }}
                transition={{ duration: reduce ? 0.12 : 0.34, ease: CURVE.inOut }}
              >
                {ch}
              </motion.span>
            </AnimatePresence>
          </span>
        );
      })}
    </span>
  );
}
