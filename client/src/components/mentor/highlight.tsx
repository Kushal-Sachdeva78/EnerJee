// Ties figures in an answer to the same figures in the side panels: hovering a quoted figure lights the
// panel element that shows it; the panels read the lit key from here.
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { PanelKey } from "@shared/mentor";
import { cn } from "@/lib/utils";

interface Highlight { active: PanelKey | null; setActive: (key: PanelKey | null) => void }

const Ctx = createContext<Highlight>({ active: null, setActive: () => {} });

export function HighlightProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<PanelKey | null>(null);
  const value = useMemo(() => ({ active, setActive }), [active]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useHighlight = () => useContext(Ctx);

/** Classes for a panel element while a quoted figure it shows is hovered in an answer. */
export function useLit(...keys: PanelKey[]) {
  const { active } = useHighlight();
  return active !== null && keys.includes(active);
}

export const litRing = (lit: boolean) =>
  cn("transition-[box-shadow,background-color] duration-150", lit && "shadow-[0_0_0_1.5px_var(--primary)] bg-[rgb(255_178_36/0.08)]");
