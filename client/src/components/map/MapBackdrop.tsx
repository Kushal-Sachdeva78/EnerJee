import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { RegionMap, type RegionMapHandle, type MapMarker } from "./RegionMap";
import type { CameraView } from "./map-style";
import { mapRange } from "@/lib/motion";

interface Props {
  /** Where the camera looks; changing it flies the camera there. */
  view: CameraView;
  markers?: MapMarker[];
  activeId?: string;
  /** Darkening over the map at the top of the page and after `dimAfterPx` of scroll (0..1). */
  dimTop?: number;
  dimScrolled?: number;
  dimAfterPx?: number;
  /** Scroll range (px) over which the darkening runs; overrides 0..dimAfterPx. Read every frame. */
  dimRange?: () => [number, number];
  /** Fixed darkening that ignores the scroll (for when the map itself is the content). */
  dimOverride?: number;
  orbit?: boolean;
  /** A still of the starting view, shown while the live map loads. */
  poster?: string;
  padding?: (width: number, height: number) => { top: number; bottom: number; left: number; right: number };
  onReady?: () => void;
  onMarkerClick?: (id: string) => void;
}

/**
 * The page background on every page: the 3D satellite map, fixed behind the content, darkened more
 * as the page scrolls so panels and charts over it stay legible. Put page content in a
 * `relative z-10` wrapper above it.
 */
export const MapBackdrop = forwardRef<RegionMapHandle, Props>(function MapBackdrop(
  { view, markers, activeId, dimTop = 0.25, dimScrolled = 0.72, dimAfterPx = 700, dimRange, dimOverride, orbit = true, poster, padding, onReady, onMarkerClick },
  ref,
) {
  const mapRef = useRef<RegionMapHandle>(null);
  const shade = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useImperativeHandle(ref, () => mapRef.current as RegionMapHandle, []);

  // Fly when the view changes (not on first render: the map starts there).
  const key = `${view.center.join(",")},${view.zoom},${view.pitch},${view.bearing}`;
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    mapRef.current?.flyTo(view, 2400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Darken with scroll: one clamped mapping, written straight onto the element.
  const rangeRef = useRef(dimRange);
  rangeRef.current = dimRange;
  const overrideRef = useRef(dimOverride);
  overrideRef.current = dimOverride;
  useEffect(() => {
    let last = "";
    let queued = false;
    const update = () => {
      queued = false;
      const y = window.scrollY;
      const range = rangeRef.current?.() ?? [0, dimAfterPx];
      const o = overrideRef.current;
      const key = `${y}|${range[0]}|${range[1]}|${o}`;
      if (key !== last && shade.current) {
        last = key;
        const dim = o ?? mapRange(y, range, [dimTop, dimScrolled]);
        shade.current.style.opacity = String(dim);
        // The map's credits stay open while the map is the picture; once panels cover it they fold
        // into the "i" button (the footer always carries them in full).
        const attrib = shade.current.parentElement?.querySelector(".maplibregl-ctrl-attrib");
        if (attrib) attrib.classList.toggle("maplibregl-compact-show", dim < 0.35);
      }
    };
    const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    update();
    const settle = setInterval(update, 1000); // catches layout changes and the override toggling
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => { clearInterval(settle); window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule); };
  }, [dimTop, dimScrolled, dimAfterPx, dimOverride]);

  return (
    <div className="fixed inset-0 z-0 [contain:strict] [transform:translateZ(0)]" aria-hidden={!onMarkerClick}>
      <RegionMap ref={mapRef} className="absolute inset-0" initialView={view} markers={markers} activeId={activeId} orbit={orbit} poster={poster} padding={padding} onReady={onReady} onMarkerClick={onMarkerClick} />
      <div ref={shade} className="pointer-events-none absolute inset-0 bg-background transition-opacity duration-500" style={{ opacity: dimTop }} />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_40%,rgba(11,12,14,0)_40%,rgba(11,12,14,0.65)_100%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[linear-gradient(to_bottom,rgba(11,12,14,0.75),rgba(11,12,14,0))]" />
    </div>
  );
});
