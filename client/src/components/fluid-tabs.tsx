// Based on Watermelon UI's fluid-tabs, edited for EnerJee: a plain segmented control. The
// selection slides to the chosen option (ease-out, no bounce, no blur), options are real radio
// buttons for keyboards and screen readers, and the control is controlled from outside.
import { useId, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";

export interface TabItem {
  id: string;
  label: string;
  icon?: ReactNode;
}

interface FluidTabsProps {
  tabs: TabItem[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  size?: "sm" | "md";
}

export function FluidTabs({ tabs, value, onChange, label, size = "md" }: FluidTabsProps) {
  const layoutId = useId();
  const reduce = useReducedMotion();
  const pad = size === "sm" ? "h-7 px-2.5 text-[13px]" : "h-8 px-3 text-sm";
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex items-center gap-0.5 rounded-md bg-raised p-0.5">
      {tabs.map((tab) => {
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(tab.id)}
            className={`relative inline-flex items-center gap-1.5 rounded-[5px] ${pad} transition-colors duration-150 ${
              active ? "text-foreground" : "text-text-secondary hover:text-foreground"
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={reduce ? { duration: 0 } : { type: "tween", ease: [0.32, 0.72, 0, 1], duration: 0.2 }}
                className="absolute inset-0 rounded-[5px] border border-hairline bg-card"
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5 whitespace-nowrap">
              {tab.icon}
              {tab.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
