// Writes the planner's inputs, so the server and the browser can run the model from a fresh checkout:
//
//  1. data/demand/india-<year>-modelled-hours.json: all-India demand in the 672 modelled hours as a
//     share of the year's peak hour, taken from the raw national series in the git-ignored
//     data/demand/cache (scripts/fetch-demand.mjs). The raw series itself is not published.
//  2. client/public/data/inputs/<region>.json: each region's planning inputs (the four representative
//     weeks of solar, wind, demand and hydro). A test checks these files match the data.
//
// Run with: npx tsx scripts/build-inputs.ts
import fs from "node:fs";
import path from "node:path";
import { REGIONS } from "../shared/model/regions";
import {
  MODEL_YEAR, buildModelledDemand, buildPlanningInputs, hasNationalDemand, modelledDemandFile,
} from "../server/model/profiles";

const rel = (file: string) => path.relative(process.cwd(), file);

if (hasNationalDemand(MODEL_YEAR)) {
  const demand = buildModelledDemand(MODEL_YEAR);
  if (demand.filledInModelledHours > 0) {
    // The weeks are chosen so this never happens; say so loudly if new data breaks that.
    console.warn(`WARNING: ${demand.filledInModelledHours} modelled hours use filled national demand.`);
  }
  const file = modelledDemandFile(MODEL_YEAR);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(demand, null, 1) + "\n");
  console.log(
    `National demand ${MODEL_YEAR}: peak ${(demand.peakMW / 1000).toFixed(1)} GW at ${demand.peakAtIST} IST, ` +
    `${demand.filledHours} of ${demand.hours} hours filled, ${demand.filledInModelledHours} of them modelled -> ${rel(file)}`,
  );
} else {
  console.warn(
    `The raw national demand series is not on this machine, so ${rel(modelledDemandFile(MODEL_YEAR))} is used as it is. ` +
    "Run node scripts/fetch-demand.mjs to rebuild it.",
  );
}

const dir = path.resolve("client", "public", "data", "inputs");
fs.mkdirSync(dir, { recursive: true });
for (const region of REGIONS) {
  const inputs = buildPlanningInputs(region);
  const file = path.join(dir, `${region.name.toLowerCase()}.json`);
  fs.writeFileSync(file, JSON.stringify(inputs));
  console.log(`${region.name}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB -> ${rel(file)}`);
}
