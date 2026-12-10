// The dark satellite map every page sits on. Free sources only, so the public demo needs no key:
//  - imagery: Sentinel-2 cloudless 2023 by EOX (10 m), CC BY-NC-SA 4.0
//  - elevation: Terrain Tiles on AWS Open Data (Mapzen terrarium encoding)
//  - roads, borders and place names: OpenFreeMap (OpenMapTiles schema, OpenStreetMap data)
import type { ExpressionSpecification, StyleSpecification } from "maplibre-gl";

export interface CameraView {
  center: [number, number]; // lon, lat
  zoom: number;
  pitch: number;
  bearing: number;
}

/** Where the camera stands for each region: framed on the NASA POWER weather point. */
export const REGION_VIEWS: Record<string, CameraView> = {
  Kutch: { center: [69.0, 23.25], zoom: 9.2, pitch: 62, bearing: 14 },
  Jodhpur: { center: [73.02, 26.24], zoom: 10.3, pitch: 60, bearing: -12 },
  Uttarkashi: { center: [78.44, 30.73], zoom: 10.5, pitch: 68, bearing: 32 },
  Satara: { center: [74.02, 17.68], zoom: 10.0, pitch: 64, bearing: -38 },
  Bengaluru: { center: [77.59, 12.97], zoom: 10.4, pitch: 56, bearing: 4 },
  Chennai: { center: [80.27, 13.08], zoom: 10.4, pitch: 58, bearing: 62 },
  // Looking north-north-west across Old Delhi to the northern Ridge, the Yamuna on the right
  Delhi: { center: [77.21, 28.61], zoom: 10.4, pitch: 55, bearing: -20 },
  // Looking south-south-west down Salsette island to the old city and the sea
  Mumbai: { center: [72.88, 19.08], zoom: 10.3, pitch: 58, bearing: -160 },
  // Looking north-north-east up the Hooghly
  Kolkata: { center: [88.36, 22.57], zoom: 10.6, pitch: 55, bearing: 15 },
  // Looking south-south-west across the Indus valley to the Stok range
  Leh: { center: [77.58, 34.16], zoom: 9.8, pitch: 60, bearing: -150 },
  // Looking north-west into the Aralvaimozhi pass between the last ridges of the Western Ghats
  Muppandal: { center: [77.55, 8.26], zoom: 10.2, pitch: 60, bearing: -50 },
  // Looking north-north-west over the solar park's rows on the Deccan plateau
  Pavagada: { center: [77.45, 14.24], zoom: 10.8, pitch: 52, bearing: -30 },
  // Looking north across the Brahmaputra
  Guwahati: { center: [91.74, 26.14], zoom: 10.5, pitch: 56, bearing: 10 },
};

export const INDIA_VIEW: CameraView = { center: [80.2, 22.6], zoom: 4.15, pitch: 32, bearing: -6 };

export const MAP_CREDITS = [
  { label: "Sentinel-2 cloudless 2023 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2023), CC BY-NC-SA 4.0", href: "https://s2maps.eu" },
  { label: "Elevation: Terrain Tiles, Mapzen, on AWS Open Data", href: "https://registry.opendata.aws/terrain-tiles/" },
  { label: "Roads and places: OpenFreeMap, © OpenMapTiles, data © OpenStreetMap contributors", href: "https://www.openstreetmap.org/copyright" },
];

const ATTRIBUTION = {
  imagery: '<a href="https://s2maps.eu" target="_blank" rel="noreferrer">Sentinel-2 cloudless 2023</a> by EOX (modified Copernicus Sentinel data 2023)',
  dem: '<a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">Terrain Tiles</a>',
  osm: '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
};

const IMAGERY_URL = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2023_3857/default/g/{z}/{y}/{x}.jpg";
const DEM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

/**
 * Warms the browser cache with the tiles a view will need, so a flight there draws at once. Fetches
 * the imagery and elevation tiles around the view's centre at its zoom and two coarser levels,
 * a few at a time, and stops quietly on any error.
 */
export async function prefetchView(view: CameraView, signal?: AbortSignal) {
  const [lon, lat] = view.center;
  const tile = (z: number) => {
    const n = 2 ** z;
    const x = Math.floor(((lon + 180) / 360) * n);
    const r = (lat * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
    return { x, y, n };
  };
  const urls: string[] = [];
  const zi = Math.round(view.zoom);
  for (const [z, reach, src] of [[Math.min(13, zi), 2, IMAGERY_URL], [Math.min(13, zi - 1), 2, IMAGERY_URL], [Math.min(13, zi - 2), 1, IMAGERY_URL], [Math.min(11, zi - 1), 2, DEM_URL], [Math.min(11, zi - 2), 1, DEM_URL]] as const) {
    if (z < 1) continue;
    const t = tile(z);
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach + 1; dy++) {
        const x = (t.x + dx + t.n) % t.n, y = t.y - dy; // look further toward the horizon (north)
        if (y < 0 || y >= t.n) continue;
        urls.push(src.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y)));
      }
    }
  }
  for (let i = 0; i < urls.length; i += 6) {
    if (signal?.aborted) return;
    await Promise.all(urls.slice(i, i + 6).map((u) => fetch(u, { mode: "cors", cache: "force-cache", signal }).catch(() => undefined)));
  }
}

const NAME: ExpressionSpecification = ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name"]];

/** The parts of MapLibre's Marker that withoutOcclusionTest reaches into (version 5). */
interface MarkerInternals {
  _updateOpacity?: (force?: boolean) => void;
  _map?: {
    transform: { lngLatToCameraDepth(lngLat: unknown, elevation: number): number };
    terrain?: { getElevationForLngLat(lngLat: unknown, transform: unknown): number } | null;
  };
  _lngLat?: unknown;
  _element?: HTMLElement;
}

/**
 * MapLibre tests whether the terrain hides each HTML marker by reading the depth buffer back from the GPU
 * (gl.readPixels), for every marker up to ten times a second while the map moves or redraws. Each read
 * stalls the GPU pipeline: with a dozen markers it took about half the main thread during camera moves
 * and Smart City's daylight. This replaces it with arithmetic: a marker behind the camera or past the
 * horizon (depth beyond the far plane), which the projection would otherwise mirror into the sky, is
 * hidden. With terrainAfterMoves, MapLibre's own terrain test still runs once each time the camera stops,
 * for labels over terrain the reader can turn (the built view).
 */
export function withoutOcclusionTest<T extends object>(marker: T, opts: { terrainAfterMoves?: boolean } = {}): T {
  const m = marker as unknown as MarkerInternals;
  const original = m._updateOpacity;
  if (typeof original !== "function") return marker;
  m._updateOpacity = (force?: boolean) => {
    const map = m._map;
    if (!map || !m._lngLat || !m._element) return;
    const elevation = map.terrain ? map.terrain.getElevationForLngLat(m._lngLat, map.transform) : 0;
    const depth = map.transform.lngLatToCameraDepth(m._lngLat, elevation);
    m._element.style.visibility = depth > 1 ? "hidden" : "";
    if (opts.terrainAfterMoves && force) original.call(m, true);
  };
  return marker;
}

export function buildMapStyle(opts: { labels?: boolean } = {}): StyleSpecification {
  const labels = opts.labels ?? true;
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      imagery: {
        type: "raster",
        tiles: [IMAGERY_URL],
        tileSize: 256,
        maxzoom: 13,
        attribution: ATTRIBUTION.imagery,
      },
      terrain: {
        type: "raster-dem",
        tiles: [DEM_URL],
        tileSize: 256,
        maxzoom: 11,
        encoding: "terrarium",
        attribution: ATTRIBUTION.dem,
      },
      hillshade: {
        type: "raster-dem",
        tiles: [DEM_URL],
        tileSize: 256,
        maxzoom: 11,
        encoding: "terrarium",
      },
      osm: { type: "vector", url: "https://tiles.openfreemap.org/planet", attribution: ATTRIBUTION.osm },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#0b0c0e" } },
      {
        id: "imagery", type: "raster", source: "imagery",
        paint: { "raster-saturation": -0.28, "raster-contrast": 0.12, "raster-brightness-max": 0.74, "raster-brightness-min": 0.02, "raster-fade-duration": 250 },
      },
      {
        id: "hillshade", type: "hillshade", source: "hillshade",
        paint: { "hillshade-shadow-color": "rgba(0,0,0,0.55)", "hillshade-highlight-color": "rgba(255,255,255,0.08)", "hillshade-accent-color": "rgba(0,0,0,0.2)", "hillshade-exaggeration": 0.4 },
      },
      {
        id: "state-borders", type: "line", source: "osm", "source-layer": "boundary",
        filter: ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
        paint: { "line-color": "rgba(255,255,255,0.28)", "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.5, 10, 1.2], "line-dasharray": [3, 2] },
      },
      {
        id: "country-borders", type: "line", source: "osm", "source-layer": "boundary",
        filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
        paint: { "line-color": "rgba(255,255,255,0.4)", "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.6, 10, 1.6] },
      },
      {
        id: "roads", type: "line", source: "osm", "source-layer": "transportation", minzoom: 7,
        filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary"]]],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "rgba(236,238,240,0.42)",
          "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.35, 10, 0.9, 13, 1.8],
        },
      },
      ...(labels
        ? ([
            {
              id: "places", type: "symbol", source: "osm", "source-layer": "place", minzoom: 6,
              filter: ["in", ["get", "class"], ["literal", ["city", "town"]]],
              layout: {
                "text-field": NAME,
                "text-font": ["Noto Sans Regular"],
                "text-size": ["interpolate", ["linear"], ["zoom"], 6, 10, 11, 12.5],
                "text-max-width": 8,
                "text-padding": 6,
              },
              paint: { "text-color": "rgba(241,242,243,0.82)", "text-halo-color": "rgba(8,9,10,0.7)", "text-halo-width": 1.2 },
            },
          ] as unknown as StyleSpecification["layers"])
        : []),
    ],
    terrain: { source: "terrain", exaggeration: 1.45 },
    sky: {
      "sky-color": "#0b0c0e",
      "sky-horizon-blend": 0.55,
      "horizon-color": "#1f2328",
      "horizon-fog-blend": 0.7,
      "fog-color": "#0b0c0e",
      "fog-ground-blend": 0.45,
    },
  } as StyleSpecification;
}

/** Smooth path between two views for scroll-scrubbed flights: the zoom dips mid-way, like flyTo. */
export function interpolateView(a: CameraView, b: CameraView, t: number): CameraView {
  const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // ease in-out cubic
  const lerp = (x: number, y: number) => x + (y - x) * e;
  // Shortest way round for the bearing
  let db = b.bearing - a.bearing;
  if (db > 180) db -= 360;
  if (db < -180) db += 360;
  const dist = Math.hypot(b.center[0] - a.center[0], b.center[1] - a.center[1]);
  const dip = Math.min(4.6, Math.log2(1 + dist * 1.3) * 1.25); // farther apart, higher the arc
  return {
    center: [lerp(a.center[0], b.center[0]), lerp(a.center[1], b.center[1])],
    zoom: lerp(a.zoom, b.zoom) - dip * Math.sin(Math.PI * e),
    pitch: lerp(a.pitch, b.pitch) - 22 * Math.sin(Math.PI * e),
    bearing: a.bearing + db * e,
  };
}
