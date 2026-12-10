# Changelog

All notable changes to this repository are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [2.0.0]

### Added

- A linear-program planner shared by the browser, the server and the tests (`shared/model/`): it chooses new solar,
  wind and battery capacity and every hour's dispatch over four seasonal weeks, solved by HiGHS (WebAssembly). In the
  browser it runs in a Web Worker, so the whole app works as a static site.
- 13 regions: Jodhpur, Bengaluru, Chennai, Kutch, Uttarkashi, Satara, Delhi, Mumbai, Kolkata, Leh, Muppandal, Pavagada
  and Guwahati, each with cited or labelled planning assumptions.
- Measured inputs for 2025: NASA POWER hourly weather (irradiance, temperature, wind speed and direction at 50 m) and
  India's hourly demand from the CSEP Electricity & Carbon Tracker, scaled to each region's peak, with the scripts that
  fetch and rebuild them; a 2021-2025 trend of each region's sun and wind.
- Physical models for PV and wind output and daily hydro water budgets.
- A rule-of-thumb comparison plan (lowest levelised cost first, no look-ahead, no storage).
- Planner: constraint checks on every plan, a play-through of each week, the cost-against-CO₂ curve, battery-cost
  sensitivity, an import duration curve, the marginal value of energy from the duals as a heatmap, each region's year
  hour by hour and its wind rose, the plan drawn to scale on the 3D terrain, shareable links, CSV export and the linear
  program as a CPLEX LP file.
- Smart City: rooftop solar, electric-vehicle charging, demand response and efficiency change a region's demand; the
  region is planned again and the week plays hour by hour against the city as it is.
- EnerJeePT answers from the plan's own figures and checks each one, with a demo mode that needs no API key and an
  optional OpenAI-compatible endpoint behind a rate limit.
- An interactive Methods page: the model as equations and as instruments, the data, the assumptions, the recorded
  test run, the sources and the limits.
- A home page that tours the regions over a 3D satellite map and follows one plan through a year.
- 200 tests (model constraints, optimality against the comparison plan, the trade-off curve, determinism, Smart City's
  scenarios and EnerJeePT's figures); CI with type checks, lint, tests and builds on Node 20 and 22; a GitHub Pages
  deployment of the static build.
- Embedded Postgres (PGlite) when `DATABASE_URL` is unset, with migrations applied at startup; `.env.example`.

### Changed

- A dark interface over the satellite map, with Overpass type and one amber accent.
- React 19 and Tailwind CSS 4.
- Region "Bangalore" is now "Bengaluru" and "Uttarakashi" is now "Uttarkashi".

### Removed

- The hackathon's seeded pseudo-random profiles (`server/forecasting.ts`) and greedy optimiser
  (`server/optimizer.ts`). Its baseline used only 70% of renewable capacity, bought 15% extra grid power and scaled
  reliability by 0.93 against 1.08 for the optimiser; against a fair baseline the gap was 0-1% in five of six regions.
- The Smart City investment game, the sign-in page, Replit-only Vite plugins and unused component previews.

### Fixed

- The server layer missing from the tree: restored unchanged from the 10 November 2025 upload.
- The app now starts on Windows and macOS (`reusePort` is Linux-only), and cookies work on `http://localhost`.

## [1.0.0] - 2025-11 (`v1-hackathon`)

The version that won first place at the ShriTeq Hackathon in November 2025, as uploaded on 10-11 November 2025.
