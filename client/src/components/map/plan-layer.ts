// The plan, built on the map: a three.js scene drawn inside MapLibre as a custom 3D layer, in real
// metres at the region's weather point. Repeated things (turbines, solar blocks, battery
// containers) are one InstancedMesh each, so thousands of them draw in a few calls.
import * as THREE from "three";
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from "maplibre-gl";

/** How capacity becomes objects. Drawing conventions, stated on screen next to the map. */
export const BUILD_UNITS = {
  turbineMW: 3,        // one turbine per 3 MW
  hubHeightM: 100,     // the wind model's hub height
  rotorDiameterM: 120,
  solarBlockMW: 1,     // one block per MW
  solarHaPerMW: 1.8,   // land per MW of ground-mounted PV
  containerMWh: 4,     // one battery container per 4 MWh
} as const;

export interface PlanBuild { newSolarMW: number; newWindMW: number; batteryMWh: number }

export interface BuildCounts { turbines: number; solarBlocks: number; containers: number; solarKm2: number; windKm2: number }

export function countBuild(b: PlanBuild): BuildCounts {
  const turbines = Math.round(b.newWindMW / BUILD_UNITS.turbineMW);
  const solarBlocks = Math.round(b.newSolarMW / BUILD_UNITS.solarBlockMW);
  const containers = Math.ceil(b.batteryMWh / BUILD_UNITS.containerMWh - 1e-9);
  const D = BUILD_UNITS.rotorDiameterM;
  return {
    turbines, solarBlocks, containers,
    solarKm2: (b.newSolarMW * BUILD_UNITS.solarHaPerMW) / 100,
    windKm2: (turbines * 7 * D * 4 * D) / 1e6,
  };
}

/** Turbines on a grid 4 rotor diameters apart across the wind and 7 along it, north-west of the yard. */
function windLayout(n: number): [number, number][] {
  const D = BUILD_UNITS.rotorDiameterM, dx = 4 * D, dy = 7 * D;
  const cols = Math.max(1, Math.ceil(Math.sqrt(n / 2)));
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    out.push([-450 - c * dx - (r % 2) * dx * 0.5, 350 + r * dy]);
  }
  return out;
}

/** Solar blocks in a square north-east of the yard, with 8 m service roads between them. */
function solarLayout(n: number): { side: number; centres: [number, number][] } {
  const side = Math.sqrt(BUILD_UNITS.solarHaPerMW * 10000 * BUILD_UNITS.solarBlockMW);
  const pitch = side + 8;
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const centres: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    centres.push([450 + c * pitch + side / 2, 350 + r * pitch + side / 2]);
  }
  return { side, centres };
}

/** Battery containers in a yard at the weather point, in rows of twenty. */
function batteryLayout(n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const c = i % 20, r = Math.floor(i / 20);
    out.push([-150 + c * 15.5, 60 + r * 6.5]);
  }
  return out;
}

export interface PlanLayerHandle {
  layer: CustomLayerInterface;
  counts: BuildCounts;
  /** Where to put a name label for each part (metres east and north of the weather point). */
  anchors: { wind: [number, number]; solar: [number, number]; battery: [number, number] };
  /** Re-reads the terrain under every object (call when the camera has settled). */
  refreshGround(): void;
  /** Metres east and north from the weather point that the layout covers, for framing the camera. */
  extent: { west: number; east: number; south: number; north: number };
}

/**
 * Builds the custom layer. `elevationAt(lng, lat)` gives the terrain height (as drawn) so objects
 * stand on the ground; it can return null before the terrain has loaded.
 */
export async function createPlanLayer(map: MlMap, origin: [number, number], build: PlanBuild, opts: { reduceMotion?: boolean } = {}): Promise<PlanLayerHandle> {
  // The library is a UMD bundle: in production builds only its default export is reliable.
  const mod = await import("maplibre-gl");
  const { MercatorCoordinate } = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const counts = countBuild(build);
  const wind = windLayout(counts.turbines);
  const solar = solarLayout(counts.solarBlocks);
  const battery = batteryLayout(counts.containers);

  const merc = MercatorCoordinate.fromLngLat(origin, 0);
  const s = merc.meterInMercatorCoordinateUnits();
  const metresToLngLat = (x: number, y: number): [number, number] => {
    const mc = new MercatorCoordinate(merc.x + x * s, merc.y - y * s, 0);
    const ll = mc.toLngLat();
    return [ll.lng, ll.lat];
  };
  // MapLibre gives terrain heights relative to the camera's centre, so heights are stored relative
  // to the yard (both read at the same moment) and the yard's own height is read every frame.
  const rawGround = (x: number, y: number) => {
    const [lng, lat] = metresToLngLat(x, y);
    return map.queryTerrainElevation?.([lng, lat]) ?? 0;
  };
  let g0 = rawGround(0, 0);
  const ground = (x: number, y: number) => rawGround(x, y) - g0;

  const D = BUILD_UNITS.rotorDiameterM, H = BUILD_UNITS.hubHeightM;
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 1.1));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
  sun.position.set(-0.6, -0.5, 1).normalize();
  scene.add(sun);

  // Geometry authored with z up (east, north, up in metres).
  const towerGeo = new THREE.CylinderGeometry(1.4, 2.4, H, 10).rotateX(Math.PI / 2).translate(0, 0, H / 2);
  const nacelleGeo = new THREE.BoxGeometry(4, 11, 4).translate(0, 2, H + 1);
  const bladeGeo = new THREE.BoxGeometry(2.6, 0.6, D / 2).translate(0, 0, D / 4); // a blade along +z from the hub
  const white = new THREE.MeshStandardMaterial({ color: 0xf6f7f8, roughness: 0.5, metalness: 0.05, emissive: 0x2a2c30 });
  const towers = new THREE.InstancedMesh(towerGeo, white, Math.max(1, wind.length));
  const nacelles = new THREE.InstancedMesh(nacelleGeo, white, Math.max(1, wind.length));
  const blades = new THREE.InstancedMesh(bladeGeo, white, Math.max(1, wind.length * 3));
  const m = new THREE.Matrix4();
  const baseZ: number[] = wind.map(() => 0);
  const placeWind = () => {
    wind.forEach(([x, y], i) => {
      const z = ground(x, y);
      baseZ[i] = z;
      m.makeTranslation(x, y, z);
      towers.setMatrixAt(i, m);
      nacelles.setMatrixAt(i, m);
    });
    towers.instanceMatrix.needsUpdate = nacelles.instanceMatrix.needsUpdate = true;
  };
  placeWind();
  towers.count = nacelles.count = wind.length;
  blades.count = wind.length * 3;
  scene.add(towers, nacelles, blades);

  // Solar: dark blue blocks, tilted 20 degrees toward the south, 2 m above the ground.
  const blockGeo = new THREE.BoxGeometry(solar.side, solar.side * Math.cos((20 * Math.PI) / 180), 1.2);
  blockGeo.rotateX((-20 * Math.PI) / 180).translate(0, 0, 2.5);
  const pvMat = new THREE.MeshStandardMaterial({ color: 0x1b2b4a, roughness: 0.25, metalness: 0.55, emissive: 0x0b1424 });
  const blocks = new THREE.InstancedMesh(blockGeo, pvMat, Math.max(1, solar.centres.length));
  const placeSolar = () => {
    solar.centres.forEach(([x, y], i) => { m.makeTranslation(x, y, ground(x, y)); blocks.setMatrixAt(i, m); });
    blocks.instanceMatrix.needsUpdate = true;
  };
  placeSolar();
  blocks.count = solar.centres.length;
  scene.add(blocks);

  // Battery containers: 40-foot boxes.
  const boxGeo = new THREE.BoxGeometry(12.2, 2.44, 2.9).translate(0, 0, 1.45);
  const boxMat = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.6 });
  const boxes = new THREE.InstancedMesh(boxGeo, boxMat, Math.max(1, battery.length));
  const placeBattery = () => {
    battery.forEach(([x, y], i) => { m.makeTranslation(x, y, ground(x, y)); boxes.setMatrixAt(i, m); });
    boxes.instanceMatrix.needsUpdate = true;
  };
  placeBattery();
  boxes.count = battery.length;
  scene.add(boxes);

  const camera = new THREE.Camera();
  let renderer: THREE.WebGLRenderer | null = null;
  const t0 = performance.now();
  const q = new THREE.Quaternion(), qBlade = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const placeBlades = (time: number) => {
    const angle = opts.reduceMotion ? 0.3 : (time / 1000) * 1.6; // about 15 rpm
    wind.forEach(([x, y], i) => {
      for (let k = 0; k < 3; k++) {
        qBlade.setFromAxisAngle(yAxis, angle + (k * 2 * Math.PI) / 3);
        q.copy(qBlade);
        pos.set(x, y - 3.5, baseZ[i] + H + 1);
        m.compose(pos, q, one);
        blades.setMatrixAt(i * 3 + k, m);
      }
    });
    blades.instanceMatrix.needsUpdate = true;
  };
  placeBlades(0);

  const layer: CustomLayerInterface = {
    id: "enerjee-plan-3d",
    type: "custom",
    renderingMode: "3d",
    onAdd(mapArg, gl) {
      renderer = new THREE.WebGLRenderer({ canvas: mapArg.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
      renderer.autoClear = false;
    },
    render(_gl, args: CustomRenderMethodInput) {
      if (!renderer) return;
      placeBlades(performance.now() - t0);
      const main = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
      const at = MercatorCoordinate.fromLngLat(origin, map.queryTerrainElevation?.(origin) ?? 0);
      const model = new THREE.Matrix4().makeTranslation(at.x, at.y, at.z).scale(new THREE.Vector3(s, -s, s));
      camera.projectionMatrix = main.multiply(model);
      renderer.resetState();
      renderer.render(scene, camera);
      if (!opts.reduceMotion) map.triggerRepaint();
    },
    onRemove() {
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((mm) => mm.dispose());
        }
      });
      renderer = null;
    },
  };

  const xs = [...wind.map((p) => p[0]), ...solar.centres.map((p) => p[0]), ...battery.map((p) => p[0]), 0];
  const ys = [...wind.map((p) => p[1]), ...solar.centres.map((p) => p[1]), ...battery.map((p) => p[1]), 0];
  // Labels sit a little way into each area (a fifth of the way out from the yard), so they do not crowd.
  const inside = (pts: [number, number][], frac: number): [number, number] => {
    if (!pts.length) return [0, 0];
    const byDistance = [...pts].sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
    return byDistance[Math.min(byDistance.length - 1, Math.floor(byDistance.length * frac))];
  };
  return {
    layer, counts,
    anchors: { wind: inside(wind, 0.12), solar: inside(solar.centres, 0.3), battery: battery[Math.floor(battery.length / 2)] ?? [0, 0] },
    refreshGround() {
      g0 = rawGround(0, 0);
      placeWind(); placeSolar(); placeBattery();
      map.triggerRepaint();
    },
    extent: { west: Math.min(...xs) - solar.side, east: Math.max(...xs) + solar.side, south: Math.min(...ys) - solar.side, north: Math.max(...ys) + D },
  };
}

/** Longitude and latitude of a point given in metres east and north of an origin. */
export function offsetLngLat(origin: [number, number], east: number, north: number): [number, number] {
  const R = 6378137;
  const dLat = (north / R) * (180 / Math.PI);
  const dLng = (east / (R * Math.cos((origin[1] * Math.PI) / 180))) * (180 / Math.PI);
  return [origin[0] + dLng, origin[1] + dLat];
}
