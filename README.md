# EnerJee

Plan the power of a region of India: how much solar, wind and battery storage to build, and how to run
them every hour of the year, from measured weather, India's hourly demand and one linear program solved in
your browser.

**Live demo: [kushal-sachdeva78.github.io/EnerJee](https://kushal-sachdeva78.github.io/EnerJee/)**

[![CI](https://github.com/Kushal-Sachdeva78/EnerJee/actions/workflows/ci.yml/badge.svg)](https://github.com/Kushal-Sachdeva78/EnerJee/actions/workflows/ci.yml)
[![Live demo](https://github.com/Kushal-Sachdeva78/EnerJee/actions/workflows/pages.yml/badge.svg)](https://github.com/Kushal-Sachdeva78/EnerJee/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)

![The home page: the 13 regions on a 3D satellite map of India](docs/screenshots/home.webp)

## What it does

- **Planner.** Pick one of 13 regions, the technologies the plan may add, and how to weigh cost against CO₂. A
  linear program (5,380 variables, 4,734 constraints) is solved by HiGHS, compiled to WebAssembly and running in a
  Web Worker, in a few hundred milliseconds, and re-solved as you move the slider. You get:
  - what to build against a rule-of-thumb plan, and every hour of four seasonal weeks, with a play-through of the week;
  - checks, measured on the plan, that demand is met every hour, the battery stays within its limits and imports
    stay within the region's connection;
  - the cost-against-CO₂ curve from separate optimisations, how the plan changes if batteries cost more or less,
    how hard the grid is leaned on, and what one more MWh is worth in each hour (the dual of the energy balance);
  - the region's whole year hour by hour (sun and wind output per MW) and where its wind came from;
  - **See it built on the map**: the plan drawn to scale on the 3D terrain at the weather point (one turbine per
    3 MW, one block of panels per MW, one container per 4 MWh), in three.js inside the map;
  - a link to the exact plan, the hourly data of both plans as CSV, and the linear program itself in CPLEX LP format,
    for any other solver to check.
- **Smart City.** Change how a city uses power (rooftop solar, electric-vehicle charging and when it happens, moving
  evening demand to midday, efficiency) and the region is planned again for the new demand. The week then plays hour
  by hour against the city as it is: demand and every source on meters, the battery filling and draining, cost and
  CO₂ adding up, and the map darkening at night.
- **EnerJeePT.** Ask about the plan on screen in plain words. Answers quote the plan's own figures, check every
  figure against the plan, say when a question is outside the model, and work without any API key. With an
  OpenAI-compatible endpoint configured on the server, a language model answers from the same figures.
- **Methods.** The model as equations and as things to move: drag sunlight and temperature along the solar model and
  wind speed along the power curve, see India's demand through the day and the year, follow the pipeline from weather
  to plan, and read the assumptions, the tests, the sources and the limits.

| | |
| --- | --- |
| ![The planner over Kutch](docs/screenshots/planner.webp) | ![A week of Kutch's plan, hour by hour](docs/screenshots/planner-week.webp) |
| ![The plan built on the terrain](docs/screenshots/planner-built.webp) | ![Smart City playing a week](docs/screenshots/smart-city.webp) |
| ![EnerJeePT answering a question about the battery](docs/screenshots/enerjeept.webp) | ![The Methods page](docs/screenshots/methods.webp) |

## How the planner works

`shared/model/` holds the model; the browser (in a Web Worker), the server and the tests all run the same code.

| File | Role |
| --- | --- |
| `shared/model/regions.ts` | The 13 regions (weather point, peak demand, grid import limit, existing plants, build limits) and every cost and emission assumption |
| `server/model/profiles.ts` | Weather and demand to hourly inputs: PV and wind output per MW, regional demand, daily hydro water budgets, the four modelled weeks |
| `shared/model/lp.ts` | The linear program, written in CPLEX LP format for HiGHS |
| `shared/model/baseline.ts` | The rule-of-thumb plan |
| `shared/model/planner.ts` | Annual metrics, the trade-off curve and the battery-cost sensitivity |
| `shared/model/scenario.ts` | Smart City's changes to a region's demand |
| `shared/mentor.ts` | EnerJeePT's answers from a plan's figures |

**Inputs, 2025.**

- *Weather:* NASA POWER hourly global horizontal irradiance, air temperature, and wind speed and direction at 50 m,
  at each region's weather point (`data/weather/`).
- *Solar:* output per MW from irradiance with a cell-temperature correction (NOCT 45 °C, −0.35 %/°C), 14 % system
  losses and a DC/AC ratio of 1.3 with inverter clipping.
- *Wind:* 50 m wind scaled to a 100 m hub with a 1/7 power law, through a generic power curve (cut-in 3 m/s, rated
  11 m/s, cut-out 25 m/s) with 12.7 % availability, wake and electrical losses.
- *Demand:* India's hourly demand met in 2025 (CSEP Electricity & Carbon Tracker, from Grid-India's SCADA), scaled so
  the year's busiest hour equals the region's assumed peak. Every region therefore has the national daily and seasonal
  shape.
- *Hydro:* existing plants get a daily water budget from a monthly capacity-factor curve; the model chooses which hours
  to use it in.

**Decisions.** New solar and wind capacity (MW), battery energy (MWh) and power (MW); and for each of the 672 modelled
hours (four weeks, one per season): solar and wind used, hydro, grid import, battery charge, discharge and state of
charge, and diesel backup.

**Constraints.** In every hour supply equals demand; solar and wind use is at most what the weather allows (the rest is
curtailed); hydro stays within plant size and the day's water budget; grid imports stay under the region's limit;
battery flows stay within its power rating and its charge within its energy rating, with an 88 % round trip, returning
to its starting charge at the end of each week; the battery lasts between 1 and 8 hours at full power.

**Objective.** Minimise `w · cost + (1 − w) · κ · emissions`, where `w = 0.02 + 0.98 s` for the slider's position `s`
(0 to 1), so cost always counts; at the slider's middle (0.5), `w` is 0.51. Cost is annualised capital at a 9 % cost of capital plus
fixed O&M, grid energy at a time-of-day tariff, hydro O&M and diesel backup at ₹30/kWh. Emissions count grid power
(0.72 t CO₂/MWh), diesel and the life-cycle emissions of the renewables. κ converts tonnes into rupees at the grid price
per tonne (₹6,250), so `(1 − w) / w · κ` is the carbon price the slider implies: about ₹6,000 a tonne at the middle.

**The same model as equations** (`shared/model/lp.ts`). For the 672 modelled hours, each weighted
$\omega = 8760/672$, with $\lambda$ the cost weight $w$ above:

```math
\min\;\lambda\Big[a_S N_S + a_W N_W + a_E B_E + a_P B_P + \omega\sum_t\big(p_t g_t + v_H h_t + v_U u_t\big)\Big]
\;+\;(1-\lambda)\,\kappa\,\omega\sum_t\big(\varepsilon_S s_t + \varepsilon_W w_t + \varepsilon_H h_t + \varepsilon_G g_t + \varepsilon_U u_t\big)
```

subject to, in every modelled hour $t$, with all variables non-negative:

```math
\begin{aligned}
s_t + w_t + h_t + g_t + d_t - c_t + u_t &= D_t \\
s_t \le f^{S}_t\,(S_0 + N_S), \qquad w_t &\le f^{W}_t\,(W_0 + N_W) \\
h_t \le H_0, \qquad \textstyle\sum_{t\,\in\,\text{day } k} h_t &\le B_k \\
g_t &\le G_{\max} \\
c_t \le B_P, \qquad d_t \le B_P, \qquad e_t &\le B_E \\
e_t &= e_{t-1} + \eta_c\,c_t - d_t/\eta_d \qquad \text{(cyclic within each week)} \\
B_P \;\le\; B_E &\le 8\,B_P
\end{aligned}
```

and new capacity $N_S$, $N_W$, $B_E$ within the region's build limits. $D_t$ is demand; $f^S_t$ and $f^W_t$ are the
hour's solar and wind output per MW from the weather; $S_0$, $W_0$, $H_0$ are existing capacity; $B_k$ is the day's
hydro water budget; $G_{\max}$ is the import limit; $p_t$ is the time-of-day grid price; $a$ is annualised capital plus
fixed O&M; $v_H$ and $v_U$ are hydro O&M and diesel backup costs; $\varepsilon$ are life-cycle emission factors; and
$\eta_c\,\eta_d = 0.88$ is the battery's round trip. The live [Methods page](https://kushal-sachdeva78.github.io/EnerJee/methods)
walks through the same model with interactive figures.

## Results at the middle of the slider

All technologies allowed, cost weight 0.5, 2025 data. Rule-of-thumb figures in brackets.

| Region | New solar | New wind | Battery | Cost per MWh | CO₂ a year | Renewable share |
| --- | --- | --- | --- | --- | --- | --- |
| Jodhpur | +2,274 MW | +453 MW | 5,847 MWh | ₹4,642 (₹5,420) | 1,142 kt (2,725 kt) | 80% (43%) |
| Bengaluru | +6,000 MW | +1,500 MW | 11,528 MWh | ₹4,242 (₹4,579) | 8,310 kt (10,772 kt) | 58% (44%) |
| Chennai | +5,000 MW | +4,000 MW | 4,970 MWh | ₹4,431 (₹4,415) | 8,982 kt (10,078 kt) | 56% (50%) |
| Kutch | +1,854 MW | +1,021 MW | 1,928 MWh | ₹3,097 (₹3,417) | 2,127 kt (3,535 kt) | 74% (56%) |
| Uttarkashi | +134 MW | +0 MW | 0 MWh | ₹1,104 (₹1,294) | 41 kt (79 kt) | 99% (93%) |
| Satara | +1,546 MW | +231 MW | 1,987 MWh | ₹2,848 (₹3,263) | 964 kt (1,891 kt) | 83% (62%) |
| Delhi | +2,500 MW | +100 MW | 6,471 MWh | ₹5,570 (₹6,097) | 39,904 kt (40,071 kt) | 7% (7%) |
| Mumbai | +1,500 MW | +500 MW | 3,520 MWh | ₹4,279 (₹4,667) | 17,866 kt (17,830 kt) | 19% (19%) |
| Kolkata | +1,500 MW | +200 MW | 4,006 MWh | ₹5,008 (₹5,798) | 11,056 kt (11,082 kt) | 14% (14%) |
| Leh | +78 MW | +0 MW | 0 MWh | ₹1,629 (₹1,999) | 68 kt (100 kt) | 86% (77%) |
| Muppandal | +1,791 MW | +0 MW | 4,788 MWh | ₹3,282 (₹3,051) | 937 kt (2,104 kt) | 83% (57%) |
| Pavagada | +656 MW | +408 MW | 6,865 MWh | ₹3,241 (₹4,146) | 1,115 kt (2,947 kt) | 83% (45%) |
| Guwahati | +1,000 MW | +0 MW | 677 MWh | ₹3,901 (₹4,464) | 1,696 kt (1,867 kt) | 47% (41%) |

The rule of thumb reaches the same annual solar and wind energy, but builds by levelised cost alone, which says nothing
about when energy arrives and gives storage no value; it curtails at midday and imports every evening. The linear
program minimises the weighted objective, so a plan can cost a little more (Chennai, Muppandal) or emit a little more
(Mumbai) than the rule of thumb while scoring better overall. In the big cities the plan builds to its land limits and
still imports most of its power.

## Running it

```bash
npm install
npm run dev          # the full app with its server, http://localhost:5000
```

Node.js 20 or newer. No database or API key is needed: without `DATABASE_URL` the server starts an embedded Postgres in
`.data/`, and EnerJeePT answers from the plan's figures.

The live demo is a static build: the solver runs in the browser, so no server is needed.

```bash
npm run build:pages  # dist/public, for any static host; served under /EnerJee/
npm run build        # the server build: npm start then serves it
```

The data scripts rebuild every input from its source; see [`data/README.md`](data/README.md).

```bash
npx tsx scripts/fetch-nasa-power.ts   # weather, 2021-2025
node scripts/fetch-demand.mjs         # India's 2025 hourly demand, into data/demand/cache (not committed)
npx tsx scripts/build-inputs.ts       # the model's inputs for each region
npx tsx scripts/build-site-data.ts    # region summaries, the demand profile, the hour-by-hour grids
npx tsx scripts/build-story-data.ts   # the home page's worked example
npx tsx scripts/build-methods-data.ts # the Methods page's figures and the recorded test run
```

## Tests

```bash
npm test         # Vitest
npm run check    # TypeScript
npm run lint     # ESLint
```

200 tests in three files. Fourteen of them need the raw demand series, which the repository does not
include (see `data/demand/`), so CI runs the other 186; all 200 run where the series has been fetched.


- `server/model/model.test.ts`: every region has a full, sane year of inputs; every solved plan satisfies every
  constraint in every hour (demand within 0.1 %, storage between empty and full, imports within the limit); no feasible
  plan, including the rule of thumb, scores better on the objective; the trade-off curve and the battery-cost
  sensitivity move the right way; results are deterministic; each region's demand peaks at its assumed peak.
- `shared/model/scenario.test.ts`: Smart City's changes conserve or add energy exactly as stated.
- `shared/mentor.test.ts`: every kind of question, out-of-scope questions, and a check that every figure in every
  answer, for every region, is one of the plan's own figures or a model constant.

CI runs the type check, lint, tests and both builds on Node 20 and 22. The live demo is only deployed if the tests pass.

## Assumptions and limits

- Weather and demand are measured; everything in `shared/model/regions.ts` is a planning assumption (costs, each
  region's peak demand, import limit, existing plants and build limits), cited where a public figure exists and marked
  illustrative where not. Change a number there and every result follows.
- Every region has India's demand shape, scaled to its own peak; a city's own shape differs.
- 1,078 of 2025's 8,760 demand hours had no tracker reading and take the same hour one week earlier; none falls in the
  modelled weeks.
- Four weeks, one per season, stand in for the year, each hour weighted 8760/672. Storage cycles within a week, so
  seasonal storage is out of scope.
- NASA POWER describes a grid cell of about 50 km, not a turbine site, and understates wind at the best sites.
- There is no transmission inside a region, no exports (so a solar park like Pavagada curtails what the district cannot
  use), no ramping or unit commitment, and no uncertainty: the plan sees the weather it is judged on.

## Configuration

Copy `.env.example` to `.env`. Everything is optional in development.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres for saved runs. Unset: embedded PGlite in `.data/`. Neon URLs use the serverless driver. |
| `SESSION_SECRET` | Signs session cookies. Required in production. |
| `ENERJEE_USERNAME`, `ENERJEE_PASSWORD` | Optional sign-in that keeps a history of runs on a server deployment. Unset: off. |
| `PORT`, `HOST` | Where the server listens (default `5000`, `0.0.0.0`). |
| `PGLITE_DATA_DIR` | Where the embedded database lives when `DATABASE_URL` is unset (default `.data/pglite`). |
| `AI_INTEGRATIONS_OPENAI_API_KEY`, `AI_INTEGRATIONS_OPENAI_BASE_URL`, `OPENAI_MODEL` | EnerJeePT's optional OpenAI-compatible endpoint. `OPENAI_API_KEY` and `OPENAI_BASE_URL` are read as fallbacks. |

## Project layout

```
client/     React app (pages, components, the solver's Web Worker, static data in public/data)
server/     Express API, database, the model's Node entry points and its tests
shared/     the model, Smart City's scenarios and EnerJeePT, shared by browser, server and tests
scripts/    data fetching and building
data/       the committed inputs, with a README per source
```

## Stack

React 19, TypeScript, Vite, Tailwind CSS 4, MapLibre GL (3D terrain), three.js, Recharts, Motion, Anime.js, KaTeX;
HiGHS (WebAssembly) for the linear program; Express and Drizzle ORM with PGlite, node-postgres or Neon; Vitest and
ESLint.

## History

EnerJee won first place at the ShriTeq Hackathon in November 2025
([final presentation](https://www.youtube.com/live/LGFVDkK_wTc?t=8063)). That version is tagged
[`v1-hackathon`](https://github.com/Kushal-Sachdeva78/EnerJee/tree/v1-hackathon). It used seeded profiles and a greedy
optimiser, and its baseline was handicapped. The current version replaces them with measured weather and demand, the
linear program above and a fair comparison. See [CHANGELOG.md](CHANGELOG.md).

## Data and credits

- Weather: NASA Langley Research Center (LaRC) POWER Project, funded through the NASA Earth Science/Applied Science
  Program.
- Demand: The CSEP Electricity and Carbon Tracker, Centre for Social and Economic Progress
  ([carbontracker.in](https://carbontracker.in/)); underlying data from MERIT India, Ministry of Power (NLDC/RLDC SCADA,
  Grid Controller of India). The repository contains the script that fetches it and the model inputs derived from it,
  not the raw series.
- Life-cycle emission factors: IPCC AR5 WGIII Annex III medians.
- Map imagery: Sentinel-2 cloudless 2023 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2023),
  CC BY-NC-SA 4.0. Elevation: Terrain Tiles (Mapzen, AWS Open Data). Roads and places: OpenFreeMap, © OpenMapTiles,
  data © OpenStreetMap contributors.
- Solver: HiGHS.

## Related projects

- [VVS-Ballers-RoboCup](https://github.com/Kushal-Sachdeva78/VVS-Ballers-RoboCup): autonomous RoboCupJunior Soccer robots
- [RFID](https://github.com/Kushal-Sachdeva78/RFID): RFID attendance system for a school

## License

The code is MIT, see [LICENSE](LICENSE). The map stills in `client/public/hero/` and the screenshots in
`docs/screenshots/` contain Sentinel-2 cloudless imagery by EOX IT Services GmbH, which is licensed CC BY-NC-SA 4.0,
not MIT.
