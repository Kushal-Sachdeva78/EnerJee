// Writes client/public/data/inputs/<region>.json: each region's planning inputs (the four
// representative weeks of solar, wind, demand and hydro), so the browser can run the model
// without the server. A test checks these files match the weather data.
// Run with: npx tsx scripts/build-inputs.ts
import fs from "node:fs";
import path from "node:path";
import { REGIONS } from "../shared/model/regions";
import { buildPlanningInputs } from "../server/model/profiles";

const dir = path.resolve("client", "public", "data", "inputs");
fs.mkdirSync(dir, { recursive: true });
for (const region of REGIONS) {
  const inputs = buildPlanningInputs(region);
  const file = path.join(dir, `${region.name.toLowerCase()}.json`);
  fs.writeFileSync(file, JSON.stringify(inputs));
  console.log(`${region.name}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB -> ${path.relative(process.cwd(), file)}`);
}
