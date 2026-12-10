import { useEffect, useRef, useState } from "react";
import type { PlanResult } from "@shared/model/planner";
import type { RegionMapHandle } from "@/components/map/RegionMap";
import { BUILD_UNITS, countBuild, createPlanLayer, offsetLngLat, type BuildCounts } from "@/components/map/plan-layer";
import { withoutOcclusionTest } from "@/components/map/map-style";
import { Odometer } from "@/components/ui/odometer";
import { fmt } from "@/lib/energy";
import { prefersReducedMotion } from "@/lib/motion";

/**
 * "See it built": the optimised plan drawn to scale on the 3D terrain at the region's weather
 * point, with the map made draggable. The card says what each object stands for.
 */
export default function BuiltView({ plan, map, onExit }: { plan: PlanResult; map: RegionMapHandle | null; onExit: () => void }) {
  const [counts, setCounts] = useState<BuildCounts>(() => countBuild(plan.plan.optimized));
  const framed = useRef(false);
  const cap = plan.plan.optimized;
  const capKey = `${Math.round(cap.newSolarMW)}|${Math.round(cap.newWindMW)}|${Math.round(cap.batteryMWh)}`;

  // Make the map the content while this view is open.
  useEffect(() => {
    map?.setInteractive(true);
    return () => map?.setInteractive(false);
  }, [map]);

  // Build (and rebuild when the plan changes) the 3D layer, with a name label on each part.
  useEffect(() => {
    const ml = map?.map();
    if (!ml) return;
    let cancelled = false;
    let layerId: string | null = null;
    const labels: { remove(): void }[] = [];
    const t = setTimeout(async () => {
      try {
      // A layer can only be added once the style has loaded.
      for (let i = 0; i < 100 && !ml.isStyleLoaded(); i++) await new Promise((r) => setTimeout(r, 100));
      if (cancelled) return;
      const origin: [number, number] = [plan.region.lon, plan.region.lat];
      const [{ default: maplibregl }, built] = await Promise.all([import("maplibre-gl"), createPlanLayer(ml, origin, cap, { reduceMotion: prefersReducedMotion() })]);
      if (cancelled) return;
      if (ml.getLayer(built.layer.id)) ml.removeLayer(built.layer.id);
      ml.addLayer(built.layer);
      layerId = built.layer.id;
      setCounts(built.counts);
      const label = (text: string, at: [number, number]) => {
        const el = document.createElement("div");
        el.className = "pointer-events-none rounded-full border border-[rgba(255,255,255,0.18)] bg-[rgba(11,12,14,0.7)] px-2.5 py-1 text-[11.5px] text-[#f1f2f3] backdrop-blur-sm";
        el.textContent = text;
        labels.push(withoutOcclusionTest(new maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, -14] }).setLngLat(offsetLngLat(origin, at[0], at[1])), { terrainAfterMoves: true }).addTo(ml));
      };
      if (built.counts.turbines) label(`Wind farm: ${fmt.int(built.counts.turbines)} turbines`, built.anchors.wind);
      if (built.counts.solarBlocks) label(`Solar park: ${fmt.int(cap.newSolarMW)} MW`, built.anchors.solar);
      if (built.counts.containers) label(`Battery: ${fmt.int(cap.batteryMWh)} MWh`, built.anchors.battery);
      if (!framed.current) {
        framed.current = true;
        // Stand south of the yard and look north: wind on the left, solar on the right.
        ml.flyTo({ center: offsetLngLat(origin, 0, 900), zoom: 13.7, pitch: 72, bearing: -8, duration: prefersReducedMotion() ? 0 : 3000, essential: true });
        ml.once("moveend", () => ml.once("idle", () => { if (!cancelled) built.refreshGround(); }));
      } else {
        ml.once("idle", () => { if (!cancelled) built.refreshGround(); });
      }
      } catch (err) {
        console.error("Could not draw the plan on the map", err);
      }
    }, framed.current ? 250 : 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
      labels.forEach((l) => l.remove());
      if (layerId && ml.getLayer(layerId)) ml.removeLayer(layerId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, capKey, plan.region.name]);

  // Escape closes the view.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onExit(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onExit]);

  const rows = [
    { n: counts.turbines, what: "wind turbines", how: `${BUILD_UNITS.turbineMW} MW each, ${BUILD_UNITS.hubHeightM} m hub, ${BUILD_UNITS.rotorDiameterM} m rotor; ${fmt.int(cap.newWindMW)} MW` },
    { n: counts.solarBlocks, what: "blocks of solar panels", how: `${BUILD_UNITS.solarBlockMW} MW each on ${BUILD_UNITS.solarHaPerMW} ha; ${counts.solarKm2.toFixed(1)} km² in all` },
    { n: counts.containers, what: "battery containers", how: `${BUILD_UNITS.containerMWh} MWh each; ${fmt.int(cap.batteryMWh)} MWh, ${fmt.int(cap.batteryMW)} MW` },
  ];

  return (
    <div className="pointer-events-none fixed inset-0 z-20">
      <div className="glass pointer-events-auto absolute bottom-6 left-4 w-[min(92vw,380px)] p-5 sm:left-8 lg:left-10">
        <p className="label">The optimised plan, built at the weather point</p>
        <h2 className="mt-1 text-[22px] font-light leading-7 tracking-[-0.01em]">{plan.region.name}, {plan.region.state}</h2>
        <ul className="mt-4 space-y-3">
          {rows.map((r) => (
            <li key={r.what} className="flex items-baseline gap-3">
              <span className="w-[4.5rem] shrink-0 text-right text-[24px] font-light leading-none tracking-[-0.02em]">
                <Odometer value={r.n} format={fmt.int} />
              </span>
              <span className="min-w-0 text-[13px] leading-5">
                <span className="block text-foreground">{r.what}</span>
                <span className="block text-muted-foreground tabular">{r.how}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[12px] leading-5 text-muted-foreground">
          Drawn to scale on the terrain. The layout is a picture of the sizes, not a siting study. Drag to move, right-drag to tilt and turn.
        </p>
        <button type="button" onClick={onExit}
          className="mt-4 inline-flex h-10 items-center rounded-full bg-primary px-5 text-[14px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover">
          Back to the numbers
        </button>
      </div>
    </div>
  );
}
