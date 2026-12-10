// GitHub Pages serves /EnerJee/planner from planner.html, so each of the app's routes gets a copy of
// index.html and answers 200; any other path falls back to 404.html, which is the same app.
import fs from "node:fs";

const dir = "dist/public";
for (const name of ["planner", "methods", "smart-city", "enerjeept", "404"]) {
  fs.copyFileSync(`${dir}/index.html`, `${dir}/${name}.html`);
}
