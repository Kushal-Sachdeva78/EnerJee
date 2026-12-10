import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { AnimatedBackground } from "@/components/motion-primitives/animated-background";

const LINKS = [
  { path: "/planner", label: "Planner" },
  { path: "/methods", label: "Methods" },
  { path: "/smart-city", label: "Smart City" },
  { path: "/enerjeept", label: "EnerJeePT" },
];

const GLASS: React.CSSProperties = {
  background: "rgb(16 18 21 / 0.58)",
  backdropFilter: "blur(20px) saturate(150%)",
  WebkitBackdropFilter: "blur(20px) saturate(150%)",
  borderColor: "rgb(255 255 255 / 0.09)",
  boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.07), 0 12px 32px -8px rgb(0 0 0 / 0.55)",
};

// The site's one frosted-glass surface: a dock floating over the page, so the content keeps the
// full width and the hero runs to the top edge behind it. On phones the links fold into a menu.
export default function AppNav() {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [location]);

  return (
    <header className="pointer-events-none fixed inset-x-0 top-3 z-40 flex justify-center px-3">
      <nav aria-label="Main" className="pointer-events-auto w-full max-w-max rounded-xl border" style={GLASS}>
        <div className="flex h-12 items-center gap-1 pl-4 pr-1.5">
          <Link href="/" className="mr-3 shrink-0 text-[17px] font-semibold leading-none tracking-[-0.02em] text-foreground">
            EnerJee
          </Link>
          <div className="hidden items-center sm:flex">
            <AnimatedBackground className="rounded-lg bg-[rgb(255_255_255/0.07)]" transition={{ type: "tween", ease: [0.32, 0.72, 0, 1], duration: 0.2 }} enableHover>
              {LINKS.map((l) => {
                const active = location === l.path;
                return (
                  <Link
                    key={l.path}
                    href={l.path}
                    data-id={l.path}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative h-9 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-sm transition-colors",
                      active ? "text-foreground" : "text-text-secondary hover:text-foreground",
                    )}
                  >
                    {l.label}
                    {active && <span className="absolute inset-x-3 bottom-1 block h-[2px] rounded-full bg-primary" aria-hidden />}
                  </Link>
                );
              })}
            </AnimatedBackground>
            <a href="https://github.com/Kushal-Sachdeva78/EnerJee" target="_blank" rel="noreferrer"
              className="ml-1 inline-flex h-9 shrink-0 items-center rounded-lg px-3 text-sm text-text-secondary transition-colors hover:text-foreground">
              GitHub ↗
            </a>
          </div>
          <button
            type="button"
            className="ml-auto inline-flex h-11 w-11 items-center justify-center rounded-lg text-foreground sm:hidden"
            aria-expanded={open}
            aria-controls="dock-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}
          </button>
        </div>
        {open && (
          <ul id="dock-menu" className="border-t border-hairline px-2 py-2 sm:hidden">
            {LINKS.map((l) => (
              <li key={l.path}>
                <Link href={l.path} aria-current={location === l.path ? "page" : undefined}
                  className={cn("flex h-11 items-center rounded-lg px-3 text-[16px]", location === l.path ? "font-medium" : "text-text-secondary")}>
                  {l.label}
                </Link>
              </li>
            ))}
            <li>
              <a href="https://github.com/Kushal-Sachdeva78/EnerJee" target="_blank" rel="noreferrer" className="flex h-11 items-center rounded-lg px-3 text-[16px] text-text-secondary">
                GitHub ↗
              </a>
            </li>
          </ul>
        )}
      </nav>
    </header>
  );
}
