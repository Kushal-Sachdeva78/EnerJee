// Downloads hourly weather for every EnerJee region from NASA POWER (https://power.larc.nasa.gov,
// public domain): all-sky surface irradiance, air temperature at 2 m, and wind speed and direction
// at 50 m, in local solar time (community "RE").
//
//   the model year (2025)           -> data/weather/<region>-<year>.csv        committed, read by the model
//   the other trend years (2021-24) -> data/weather/cache/<region>-<year>.csv  git-ignored, used only for
//                                                                             the five-year trend
//
// Polite to the API: one request at a time, a pause between requests, and retries with back-off.
// Files already on disk are kept unless --force is given, so a re-run only fetches what is missing.
//
// Run with: npx tsx scripts/fetch-nasa-power.ts [--years 2021-2025] [--only Kutch,Leh] [--force]
import fs from "node:fs";
import path from "node:path";
import { REGIONS } from "../shared/model/regions";
import { MODEL_YEAR, TREND_YEARS } from "../server/model/profiles";

const PARAMS = ["ALLSKY_SFC_SW_DWN", "T2M", "WS50M", "WD50M"] as const;
const HEADER = "timestamp_lst,ghi_w_m2,t2m_c,ws50m_m_s,wd50m_deg";
const PAUSE_MS = 2500;
const TRIES = 4;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv: string[]) {
  let years: number[] = [...TREND_YEARS];
  let only: string[] | null = null;
  let force = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--years") {
      const v = argv[++i] ?? "";
      const m = /^(\d{4})(?:-(\d{4}))?$/.exec(v);
      if (!m) throw new Error(`--years takes 2025 or 2021-2025, not "${v}"`);
      const from = Number(m[1]), to = Number(m[2] ?? m[1]);
      years = Array.from({ length: to - from + 1 }, (_, k) => from + k);
    } else if (a === "--only") {
      only = (argv[++i] ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    } else if (a === "--force") {
      force = true;
    } else if (/^\d{4}$/.test(a)) {
      years = [Number(a)]; // the old usage: one year as the only argument
    } else {
      throw new Error(`Unknown argument "${a}". Usage: npx tsx scripts/fetch-nasa-power.ts [--years 2021-2025] [--only Kutch,Leh] [--force]`);
    }
  }
  return { years, only, force };
}

/** Where a region-year is stored: the model year beside the code, the other years in the cache. */
function outFile(name: string, year: number): string {
  const dir = year === MODEL_YEAR ? path.resolve("data", "weather") : path.resolve("data", "weather", "cache");
  return path.join(dir, `${name.toLowerCase()}-${year}.csv`);
}

/** The part of a NASA POWER hourly response the script reads. */
interface PowerResponse { properties?: { parameter?: Record<string, Record<string, number>> } }

async function getJson(url: string): Promise<PowerResponse> {
  let last: unknown;
  for (let t = 1; t <= TRIES; t++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      return (await res.json()) as PowerResponse;
    } catch (e) {
      last = e;
      if (t < TRIES) {
        const wait = 5000 * 2 ** (t - 1);
        console.warn(`  retry ${t}/${TRIES - 1} in ${wait / 1000} s (${(e as Error).message})`);
        await sleep(wait);
      }
    }
  }
  throw new Error(`failed after ${TRIES} tries: ${(last as Error)?.message}`);
}

function toCsv(json: PowerResponse, year: number): { csv: string; hours: number; missing: number } {
  const p = json?.properties?.parameter;
  if (!p || PARAMS.some((k) => typeof p[k] !== "object")) throw new Error("unexpected response structure");
  const keys = Object.keys(p.T2M).sort();
  const expected = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 3.6e6;
  if (keys.length !== expected || keys[0] !== `${year}010100`) {
    throw new Error(`expected ${expected} hours from ${year}-01-01T00:00, got ${keys.length} from ${keys[0]}`);
  }
  let missing = 0;
  const v = (x: unknown, digits: number) => {
    if (typeof x !== "number" || x === -999) { missing++; return ""; } // -999 is NASA POWER's fill value
    return x.toFixed(digits);
  };
  const rows = [HEADER];
  for (const k of keys) {
    const ts = `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}T${k.slice(8, 10)}:00`;
    rows.push([ts, v(p.ALLSKY_SFC_SW_DWN[k], 2), v(p.T2M[k], 2), v(p.WS50M[k], 2), v(p.WD50M[k], 1)].join(","));
  }
  return { csv: rows.join("\n") + "\n", hours: keys.length, missing };
}

async function main() {
  const { years, only, force } = parseArgs(process.argv.slice(2));
  const regions = only ? REGIONS.filter((r) => only.includes(r.name.toLowerCase())) : REGIONS;
  if (!regions.length) throw new Error(`No region matches --only ${only?.join(",")}`);
  let requests = 0;
  for (const year of years) {
    for (const r of regions) {
      const file = outFile(r.name, year);
      if (!force && fs.existsSync(file)) {
        console.log(`${r.name} ${year}: kept ${path.relative(process.cwd(), file)}`);
        continue;
      }
      if (requests++ > 0) await sleep(PAUSE_MS);
      const url =
        "https://power.larc.nasa.gov/api/temporal/hourly/point" +
        `?parameters=${PARAMS.join(",")}&community=RE&latitude=${r.lat}&longitude=${r.lon}` +
        `&start=${year}0101&end=${year}1231&format=JSON&time-standard=LST`;
      const { csv, hours, missing } = toCsv(await getJson(url), year);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, csv);
      console.log(`${r.name} ${year}: ${hours} hours, ${missing} missing values -> ${path.relative(process.cwd(), file)}`);
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
