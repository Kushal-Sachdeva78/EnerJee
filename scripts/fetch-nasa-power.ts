// Downloads one year of hourly weather for each EnerJee region from NASA POWER
// (https://power.larc.nasa.gov, public domain) and writes data/weather/<region>.csv.
// Run with: npx tsx scripts/fetch-nasa-power.ts [year]
import fs from "node:fs";
import path from "node:path";
import { REGIONS } from "../shared/model/regions";

const year = Number(process.argv[2] ?? 2023);
const params = ["ALLSKY_SFC_SW_DWN", "T2M", "WS50M"]; // GHI (W/m2), air temperature at 2 m (C), wind speed at 50 m (m/s)

async function fetchRegion(name: string, lat: number, lon: number) {
  const url =
    "https://power.larc.nasa.gov/api/temporal/hourly/point" +
    `?parameters=${params.join(",")}&community=RE&latitude=${lat}&longitude=${lon}` +
    `&start=${year}0101&end=${year}1231&format=JSON&time-standard=LST`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const json: any = await res.json();
  const p = json.properties.parameter;
  const keys = Object.keys(p.T2M).sort();
  const rows = ["timestamp_lst,ghi_w_m2,t2m_c,ws50m_m_s"];
  for (const k of keys) {
    const ts = `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}T${k.slice(8, 10)}:00`;
    const v = (x: number) => (x === -999 ? "" : x.toFixed(2));
    rows.push(`${ts},${v(p.ALLSKY_SFC_SW_DWN[k])},${v(p.T2M[k])},${v(p.WS50M[k])}`);
  }
  const file = path.resolve("data", "weather", `${name.toLowerCase()}-${year}.csv`);
  fs.writeFileSync(file, rows.join("\n") + "\n");
  console.log(`${name}: ${keys.length} hours -> ${path.relative(process.cwd(), file)}`);
}

for (const r of REGIONS) {
  await fetchRegion(r.name, r.lat, r.lon);
}
