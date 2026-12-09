import { useEffect, useRef } from "react";
import { animate, createTimeline, stagger, svg } from "animejs";

// The hero graphic: sun, wind and water feeding a city through a battery, drawn with Anime.js.
// Lines draw themselves in, then pulses of energy travel along them on a loop.
const PATHS = [
  { id: "solar", d: "M90 70 C 200 70, 230 150, 330 150", color: "#d28e05" },
  { id: "wind", d: "M90 150 C 190 150, 230 150, 330 150", color: "#00a888" },
  { id: "hydro", d: "M90 230 C 200 230, 230 150, 330 150", color: "#338ced" },
  { id: "battery", d: "M330 150 C 400 150, 420 150, 470 150", color: "#9887ef" },
  { id: "city", d: "M470 150 C 520 150, 540 150, 590 150", color: "hsl(158 64% 48%)" },
];

export default function EnergyFlowHero() {
  const root = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const lines = svg.createDrawable(el.querySelectorAll<SVGPathElement>(".flow-line"));
    const nodes = el.querySelectorAll(".flow-node");
    if (reduce) return;

    const intro = createTimeline({ defaults: { ease: "inOutQuad" } })
      .add(nodes, { scale: [0, 1], opacity: [0, 1], duration: 500, delay: stagger(90) })
      .add(lines, { draw: ["0 0", "0 1"], duration: 900, delay: stagger(120) }, "-=200");

    const pulses = Array.from(el.querySelectorAll<SVGCircleElement>(".flow-pulse")).map((dot, i) => {
      const path = el.querySelector<SVGPathElement>(`#flow-${dot.dataset.path}`)!;
      const { translateX, translateY } = svg.createMotionPath(path);
      return animate(dot, {
        translateX, translateY,
        opacity: [{ to: 1, duration: 150 }, { to: 1, duration: 1100 }, { to: 0, duration: 250 }],
        duration: 1500,
        delay: 1400 + i * 260,
        loop: true,
        loopDelay: 600,
        ease: "inOutSine",
      });
    });

    return () => { intro.pause(); pulses.forEach((p) => p.pause()); };
  }, []);

  return (
    <svg ref={root} viewBox="0 0 680 300" className="w-full max-w-3xl mx-auto" role="img"
      aria-label="Solar, wind and hydro power flowing through a battery to a city">
      {PATHS.map((p) => (
        <path key={p.id} id={`flow-${p.id}`} d={p.d} fill="none" stroke={p.color} strokeWidth="3" strokeLinecap="round"
          className="flow-line" opacity="0.85" />
      ))}
      {PATHS.map((p) => (
        <circle key={`pulse-${p.id}`} className="flow-pulse" data-path={p.id} r="5" fill={p.color} opacity="0" style={{ filter: `drop-shadow(0 0 6px ${p.color})` }} />
      ))}
      {[
        { x: 70, y: 70, label: "Solar", color: "#d28e05" },
        { x: 70, y: 150, label: "Wind", color: "#00a888" },
        { x: 70, y: 230, label: "Hydro", color: "#338ced" },
        { x: 330, y: 150, label: "Grid node", color: "hsl(210 20% 96%)" },
        { x: 470, y: 150, label: "Battery", color: "#9887ef" },
        { x: 610, y: 150, label: "City", color: "hsl(158 64% 48%)" },
      ].map((n) => (
        <g key={n.label} className="flow-node" style={{ transformOrigin: `${n.x}px ${n.y}px`, transformBox: "view-box" }}>
          <circle cx={n.x} cy={n.y} r="20" fill="hsl(222 28% 8%)" stroke={n.color} strokeWidth="3" style={{ filter: `drop-shadow(0 0 10px ${n.color})` }} />
          <circle cx={n.x} cy={n.y} r="7" fill={n.color} />
          <text x={n.x} y={n.y + 40} textAnchor="middle" fontSize="13" fill="hsl(218 12% 66%)">{n.label}</text>
        </g>
      ))}
    </svg>
  );
}
