# EnerJee

Plan the renewable energy mix of an Indian region: how much solar, wind and battery storage to build, and how to run
them hour by hour, from a year of real weather and one linear program.

[![CI](https://github.com/Kushal-Sachdeva78/EnerJee/actions/workflows/ci.yml/badge.svg)](https://github.com/Kushal-Sachdeva78/EnerJee/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)

```bash
npm install
npm run dev        # http://localhost:5000, demo login demo1234 / 123456
```

No database or API key is needed: without `DATABASE_URL` the server starts an embedded Postgres in `.data/`, and the AI
mentor answers in offline mode. Node.js 20 or newer.

## What it does

- **Regional planner.** Pick one of six regions, the technologies the plan may add and a cost-versus-emissions weight.
  The server solves a linear program over four representative weeks of 2023 weather and returns the capacity to
  build, every hour's dispatch, annual cost, emissions, renewable share and reliability.
- **A fair comparison.** The same request is answered by a rule of thumb: build the technology with the lowest
  levelised cost until the same annual renewable energy target is met, then run it hour by hour without look-ahead.
- **Prices and trade-offs.** The dual value of each hour's energy-balance constraint shows what one more MWh is worth.
  Solving at eight slider positions traces the cost-emissions frontier and the carbon price each position implies.
- **Smart City simulator.** A browser-only game: split an investment budget across solar, wind, hydro and tidal and
  watch a city's output, emissions and public satisfaction respond.
- **EnerJeePT.** A chat that explains results through any OpenAI-compatible endpoint, or offline from the numbers
  of the current plan.

## How the planner works

`server/model/` holds the whole model:

| File | Role |
| --- | --- |
| `regions.ts` | Six regions (coordinates, peak demand, grid import limit, starting fleet, build limits) and the cost and emission assumptions |
| `profiles.ts` | Weather to hourly inputs: PV output, wind output, demand, daily hydro water budgets; the four representative weeks |
| `lp.ts` | The linear program, written in CPLEX LP format and solved with HiGHS compiled to WebAssembly |
| `baseline.ts` | The rule-of-thumb plan |
| `planner.ts` | Annual metrics and the API response; the cost-emissions frontier |

**Inputs.** Hourly NASA POWER data for 2023 at each region's coordinates: global horizontal irradiance, air
temperature and wind speed at 50 m (`data/weather/`, fetched by `scripts/fetch-nasa-power.ts`).

- *Solar:* output per MW from irradiance with a cell-temperature correction (NOCT 45 °C, −0.35 %/°C), 14 % system
  losses and a DC/AC ratio of 1.3 with inverter clipping. Annual capacity factors come out at 21–23 %.
- *Wind:* 50 m wind scaled to a 100 m hub with a 1/7 power law, through a generic power curve (cut-in 3 m/s, rated
  11 m/s, cut-out 25 m/s) with 12.7 % availability, wake and electrical losses.
- *Demand:* a daily load shape for an Indian distribution zone, raised 2.2 % per °C above 24 °C (cooling) and 1.5 %
  per °C below 12 °C (heating), 7 % lower at weekends, scaled to the region's peak.
- *Hydro:* existing plants get a daily water budget from a monthly monsoon capacity-factor curve; the model chooses
  which hours to use it in.

**Decisions.** New solar and wind capacity (MW), battery energy (MWh) and power (MW); and for each of the 672
modelled hours: solar and wind used, hydro, grid import, battery charge, discharge and state of charge, and diesel
backup.

**Constraints.** In every hour supply equals demand; solar and wind use is at most the weather allows (the rest is
curtailed); hydro stays within plant size and the day's water budget; grid imports stay under the zone's limit;
battery flows stay within its power rating, its charge within its energy rating, and its state of charge follows
an 88 % round trip, returning to its start at the end of each week; the battery lasts between 1 and 8 hours.

**Objective.** Minimise `w · cost + (1 − w) · κ · emissions`, where cost is annualised capital (9 % cost of capital)
plus fixed O&M, grid energy at a time-of-day tariff, hydro O&M and diesel backup at ₹30/kWh, and emissions count grid
power (0.72 t CO₂/MWh), diesel and the life-cycle emissions of renewables. κ converts tonnes into rupees at the grid
price per tonne, so `(1 − w) / w · κ` is the carbon price the slider implies: about ₹6,000 per tonne at the middle.

A 5,380-variable, 4,734-constraint problem solves in 60–300 ms.

## Results at the middle of the slider

All technologies allowed, weight 0.5. Rule-of-thumb figures in brackets.

| Region | New solar | New wind | Battery | Cost per MWh | CO₂ per year | Renewable share | Solve time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Jodhpur | +1,728 MW | +600 MW | 4,619 MWh | ₹4,274 (₹4,702) | 743 kt (2,223 kt) | 86% (48%) | 279 ms |
| Bengaluru | +6,000 MW | +1,500 MW | 13,967 MWh | ₹4,157 (₹4,202) | 6,108 kt (8,703 kt) | 67% (51%) | 141 ms |
| Chennai | +5,000 MW | +0 MW | 4,107 MWh | ₹3,980 (₹4,336) | 10,535 kt (11,141 kt) | 42% (39%) | 125 ms |
| Kutch | +1,352 MW | +1,445 MW | 1,826 MWh | ₹3,042 (₹3,152) | 1,330 kt (2,878 kt) | 83% (60%) | 170 ms |
| Uttarkashi | +48 MW | +0 MW | 0 MWh | ₹898 (₹1,028) | 49 kt (63 kt) | 96% (94%) | 69 ms |
| Satara | +1,508 MW | +0 MW | 2,374 MWh | ₹2,732 (₹3,038) | 724 kt (1,503 kt) | 87% (66%) | 153 ms |

The rule of thumb reaches the same annual solar and wind energy target but curtails much of it at midday and imports
grid power every evening, because levelised cost says nothing about when energy arrives and gives storage no value.

## Assumptions and limits

- Weather is measured; everything in `server/model/regions.ts` is a stated planning assumption: costs, each zone's
  starting fleet, grid import limit and build limits. Change a number there and every result follows.
- Four representative weeks (one per season) stand in for the year, each hour weighted 8760/672. Storage cycles
  within a week, so seasonal storage is out of scope.
- NASA POWER is a ~50 km reanalysis grid: it describes a region's climate, not a turbine site, and understates wind
  at good sites.
- Demand is modelled from temperature, not metered data. There is no transmission network inside a zone, no ramping
  or unit commitment, and no uncertainty: the plan sees the weather it is evaluated on.

## Tests

```bash
npm test     # 25 tests, about 10 s
npm run check
```

The tests check that each region has a full, sane year of inputs; that every solved plan satisfies every constraint
in every hour; that no feasible plan, including the rule of thumb, scores better on the objective; that the
cost-emissions curve moves the right way; and that results are deterministic. CI runs them on Node 20 and 22.

## Configuration

Copy `.env.example` to `.env`. Everything is optional in development.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres for users, sessions and saved runs. Unset: embedded PGlite in `.data/`. Neon URLs use the serverless driver. |
| `SESSION_SECRET` | Signs session cookies. Required in production. |
| `PORT`, `HOST` | Where the server listens (default `5000`, `0.0.0.0`). |
| `AI_INTEGRATIONS_OPENAI_API_KEY`, `AI_INTEGRATIONS_OPENAI_BASE_URL`, `OPENAI_MODEL` | EnerJeePT's OpenAI-compatible endpoint. Unset: offline mode. |

`npm run build` then `npm start` serves the production build; set `NODE_ENV=production` behind HTTPS, since session
cookies are marked Secure there.

## Stack

React 19, TypeScript, Vite, Tailwind CSS 4, shadcn/ui, Recharts and Bklit charts, Motion, Anime.js; Express, Drizzle
ORM with PGlite, node-postgres or Neon; HiGHS (WebAssembly) for the linear program; Vitest.

## History

EnerJee won first place at the ShriTeq Hackathon in November 2025
([final presentation](https://www.youtube.com/live/LGFVDkK_wTc?si=JxyeFbUaWO9nvIlh&t=8063)). That version is tagged
[`v1-hackathon`](https://github.com/Kushal-Sachdeva78/EnerJee/tree/v1-hackathon). It used seeded pseudo-random
profiles and a greedy optimiser; its baseline was handicapped, so the savings it showed were not real. The December
2026 version replaces both with real weather and the linear program above. See [CHANGELOG.md](CHANGELOG.md).

## Data credit

Weather data were obtained from the NASA Langley Research Center (LaRC) POWER Project funded through the NASA Earth
Science/Applied Science Program. Life-cycle emission factors are IPCC AR5 WGIII Annex III medians.

## Related projects

- [VVS-Ballers-RoboCup](https://github.com/Kushal-Sachdeva78/VVS-Ballers-RoboCup): autonomous RoboCupJunior Soccer robots
- [RFID](https://github.com/Kushal-Sachdeva78/RFID): RFID attendance system for a school

## License

MIT, see [LICENSE](LICENSE).
