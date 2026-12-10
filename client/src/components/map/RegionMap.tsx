import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Map as MlMap, Marker } from "maplibre-gl";
import { buildMapStyle, withoutOcclusionTest, type CameraView } from "./map-style";
import { cn } from "@/lib/utils";

export interface MapMarker {
  id: string;
  lon: number;
  lat: number;
  title: string;
  subtitle?: string;
  /** Small figures shown under the name while the map is zoomed out (hidden close in). */
  badges?: { text: string; color: string }[];
}

export interface RegionMapHandle {
  flyTo(view: CameraView, durationMs?: number): void;
  jumpTo(view: CameraView): void;
  map(): MlMap | null;
  /** Let people drag, rotate and zoom the map (off for backgrounds). */
  setInteractive(on: boolean): void;
}

interface Props {
  initialView: CameraView;
  markers?: MapMarker[];
  /** Marker drawn as the selected place: a pin line with its title and coordinates. */
  activeId?: string;
  /** Slowly turn the camera while nobody is touching the map. */
  orbit?: boolean;
  /** Let people drag, zoom and rotate. Off for backgrounds. */
  interactive?: boolean;
  labels?: boolean;
  className?: string;
  /** A still of this view, shown at once while the map library and its tiles load. */
  poster?: string;
  /** Screen space kept clear of the camera's focus (panels over the map), recomputed on resize. */
  padding?: (width: number, height: number) => { top: number; bottom: number; left: number; right: number };
  onReady?: () => void;
  onMarkerClick?: (id: string) => void;
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function coord(v: number, pos: string, neg: string) {
  return `${Math.abs(v).toFixed(2)}° ${v >= 0 ? pos : neg}`;
}

function markerElement(m: MapMarker, onClick?: (id: string) => void) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "group relative block h-0 w-0 cursor-pointer outline-none";
  el.setAttribute("aria-label", [m.title, ...(m.badges ?? []).map((b) => b.text), m.subtitle].filter(Boolean).join(", "));
  el.innerHTML = `
    <span data-pin class="pointer-events-none absolute bottom-0 left-0 block w-px -translate-x-1/2 bg-[linear-gradient(to_top,rgba(255,178,36,0.9),rgba(255,178,36,0))] transition-[height] duration-500" style="height:0px"></span>
    <span data-dot class="absolute left-0 top-0 block h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0b0c0e] bg-[#ffb224] shadow-[0_0_0_1px_rgba(255,178,36,0.55)] transition-transform duration-300 group-hover:scale-125"></span>
    <span data-ring class="absolute left-0 top-0 block h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[rgba(255,178,36,0.55)] opacity-0 transition-opacity duration-500"></span>
    <span data-label class="pointer-events-none absolute left-0 whitespace-nowrap text-left transition-[transform,opacity] duration-500" style="bottom:10px;transform:translate(10px,0)">
      <span class="block text-[13px] font-medium leading-4 text-white [text-shadow:0_1px_8px_rgba(0,0,0,0.8)]">${m.title}</span>
      <span data-sub class="block text-[11px] leading-4 text-[#c9cdd1] opacity-0 [text-shadow:0_1px_8px_rgba(0,0,0,0.8)] transition-opacity duration-500">${m.subtitle ?? ""}</span>
      ${m.badges?.length ? `<span data-badges class="mt-1 flex gap-1 transition-opacity duration-300">${m.badges.map((b) => `<span class="inline-flex items-center gap-1 rounded-full border border-[rgba(255,255,255,0.16)] bg-[rgba(11,12,14,0.62)] px-1.5 py-px text-[10px] leading-4 text-[#e8eaec] backdrop-blur-sm"><span class="h-1.5 w-1.5 rounded-full" style="background:${b.color}"></span>${b.text}</span>`).join("")}</span>` : ""}
    </span>`;
  el.addEventListener("click", () => onClick?.(m.id));
  return el;
}

/** Turns the map's drag, zoom and rotate handlers (and its zoom buttons) on or off. */
function setHandlers(map: MlMap, on: boolean) {
  const hs = [map.boxZoom, map.scrollZoom, map.dragPan, map.dragRotate, map.keyboard, map.doubleClickZoom, map.touchZoomRotate, map.touchPitch];
  for (const h of hs) { if (!h) continue; if (on) h.enable(); else h.disable(); }
  const ctrl = map.getContainer().querySelector<HTMLElement>(".maplibregl-ctrl-bottom-right .maplibregl-ctrl-group");
  if (ctrl) ctrl.style.display = on ? "" : "none";
  // MapLibre shows a grab cursor on any map created interactive; with the handlers off, nothing drags.
  map.getCanvasContainer().style.cursor = on ? "" : "default";
}

function setActive(el: HTMLElement, active: boolean) {
  const pin = el.querySelector<HTMLElement>("[data-pin]");
  const ring = el.querySelector<HTMLElement>("[data-ring]");
  const label = el.querySelector<HTMLElement>("[data-label]");
  const sub = el.querySelector<HTMLElement>("[data-sub]");
  if (pin) pin.style.height = active ? "64px" : "0px";
  if (ring) ring.style.opacity = active ? "1" : "0";
  if (label) { label.style.bottom = active ? "70px" : "10px"; label.style.transform = active ? "translate(-50%,0)" : "translate(10px,0)"; label.style.textAlign = active ? "center" : "left"; }
  if (sub) sub.style.opacity = active ? "1" : "0";
  el.style.zIndex = active ? "2" : "1";
}

/**
 * A MapLibre map with 3D terrain on the dark satellite style. Loaded on demand (the library is
 * large), so pages paint first and the map fades in when its first tiles are drawn.
 */
export const RegionMap = forwardRef<RegionMapHandle, Props>(function RegionMap(
  { initialView, markers = [], activeId, orbit = false, interactive = false, labels = true, className, poster, padding, onReady, onMarkerClick },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const markerRefs = useRef(new Map<string, { marker: Marker; el: HTMLElement }>());
  const [ready, setReady] = useState(false);
  const userBusy = useRef(false);
  const orbitRef = useRef(orbit);
  orbitRef.current = orbit;
  const readyCb = useRef(onReady);
  readyCb.current = onReady;
  const clickCb = useRef(onMarkerClick);
  clickCb.current = onMarkerClick;
  const paddingRef = useRef(padding);
  paddingRef.current = padding;

  useImperativeHandle(ref, () => ({
    flyTo(view, durationMs = 2600) {
      const map = mapRef.current;
      if (!map) return;
      if (reducedMotion()) map.jumpTo(view);
      else map.flyTo({ ...view, duration: durationMs, essential: false, curve: 1.5 });
    },
    jumpTo(view) { mapRef.current?.jumpTo(view); },
    map() { return mapRef.current; },
    setInteractive(on) {
      const map = mapRef.current;
      if (map) setHandlers(map, on);
    },
  }), []);

  // Create the map once. (If the effect runs again, as it does after a hot reload in development,
  // the old map is removed and a new one built, so start from "not ready" again.)
  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    const markers = markerRefs.current;
    setReady(false);
    (async () => {
      const [{ default: maplibregl }] = await Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")]);
      if (cancelled || !host.current) return;
      const map = new maplibregl.Map({
        container: host.current,
        style: buildMapStyle({ labels }),
        ...initialView,
        interactive: true,
        attributionControl: { compact: true },
        maxPitch: 78,
        fadeDuration: 200,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 1.25),
        maxTileCacheSize: 600,
        canvasContextAttributes: { antialias: true },
      });
      mapRef.current = map;
      // A handle for scripts (the poster renderer, debugging, the capture recorder).
      (window as unknown as { __enerjeeMap?: MlMap }).__enerjeeMap = map;
      const applyPadding = () => {
        const fn = paddingRef.current;
        if (!fn || !host.current) return;
        const { width, height } = host.current.getBoundingClientRect();
        map.setPadding(fn(width, height));
      };
      applyPadding();
      map.on("resize", applyPadding);
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }), "bottom-right");
      setHandlers(map, interactive);
      map.once("idle", () => { if (!cancelled) { setReady(true); readyCb.current?.(); } });
      // Name badges are for the overview; close in they would crowd the terrain.
      const zoomClass = () => host.current?.classList.toggle("map-close", map.getZoom() > 6.2);
      map.on("zoomend", zoomClass);
      map.on("load", zoomClass);
      const markBusy = () => { userBusy.current = true; };
      const markFree = () => { userBusy.current = false; };
      map.on("mousedown", markBusy); map.on("touchstart", markBusy); map.on("wheel", markBusy);
      map.on("mouseup", markFree); map.on("touchend", markFree);
      map.on("movestart", (e) => { if ((e as { originalEvent?: Event }).originalEvent) userBusy.current = true; });
      map.on("moveend", () => { userBusy.current = false; });

      // Slow orbit: a fraction of a degree per frame, only when visible and idle.
      let last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(64, now - last);
        last = now;
        if (orbitRef.current && !reducedMotion() && !userBusy.current && !map.isMoving() && document.visibilityState === "visible") {
          map.setBearing(map.getBearing() + dt * 0.0016);
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    })();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      markers.forEach(({ marker }) => marker.remove());
      markers.clear();
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // The map is created once; later changes go through the handle and the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    let cancelled = false;
    (async () => {
      const { default: maplibregl } = await import("maplibre-gl");
      if (cancelled) return;
      const keep = new Set(markers.map((m) => m.id));
      markerRefs.current.forEach((v, id) => { if (!keep.has(id)) { v.marker.remove(); markerRefs.current.delete(id); } });
      for (const m of markers) {
        if (markerRefs.current.has(m.id)) continue;
        const el = markerElement({ ...m, subtitle: m.subtitle ?? `${coord(m.lat, "N", "S")}, ${coord(m.lon, "E", "W")}` }, (id) => clickCb.current?.(id));
        const marker = withoutOcclusionTest(new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([m.lon, m.lat])).addTo(map);
        markerRefs.current.set(m.id, { marker, el });
      }
      markerRefs.current.forEach(({ el }, id) => setActive(el, id === activeId));
    })();
    return () => { cancelled = true; };
  }, [markers, activeId, ready]);

  return (
    <div className={cn("relative overflow-hidden bg-background", className)}>
      {poster && (
        <img src={poster} alt="" aria-hidden decoding="async" fetchPriority="high"
          className={cn("absolute inset-0 h-full w-full object-cover transition-opacity duration-700", ready ? "opacity-0" : "opacity-100")} />
      )}
      <div ref={host} className={cn("absolute inset-0 transition-opacity duration-700", ready ? "opacity-100" : "opacity-0")} />
    </div>
  );
});
