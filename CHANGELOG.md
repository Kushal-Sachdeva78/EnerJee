# Changelog

All notable changes to this repository are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [2.0.0] - 2026-12

### Added

- Linear-program planner (`server/model/`): chooses new solar, wind and battery capacity and every hour's dispatch
  over four representative weeks, solved with HiGHS (WebAssembly).
- Real hourly weather for 2023 from NASA POWER for six regions (`data/weather/`) and the script that fetches it.
- Physical models for PV and wind output, temperature-driven demand and daily hydro water budgets.
- Rule-of-thumb comparison plan (lowest levelised cost first, no look-ahead, no storage).
- Marginal value of energy from the LP duals, the cost-emissions frontier (`/api/frontier`) and the implied carbon
  price; `/api/regions`.
- Tests for every model constraint, optimality against the comparison plan, the frontier and determinism; GitHub
  Actions CI on Node 20 and 22.
- Embedded Postgres (PGlite) when `DATABASE_URL` is unset, with migrations applied at startup; `.env.example`.
- Offline mode for EnerJeePT when no AI key is configured.

### Changed

- Dashboard rebuilt around the planner: headline metrics, capacity plan, hour-by-hour dispatch per season,
  marginal-value and trade-off charts, a side-by-side table, solver statistics and an hourly CSV export.
- Dark theme; home page rewritten with an animated energy-flow graphic.
- React 19 and Tailwind CSS 4.
- Region "Bangalore" is now "Bengaluru" and "Uttarakashi" is now "Uttarkashi".

### Removed

- The hackathon's seeded pseudo-random profiles (`server/forecasting.ts`) and greedy optimiser
  (`server/optimizer.ts`). Its baseline used only 70% of renewable capacity, bought 15% extra grid power and scaled
  reliability by 0.93 against 1.08 for the optimiser; against a fair baseline the gap was 0-1% in five of six regions.
- Replit-only Vite plugins and unused component previews.

### Fixed

- The server layer missing from the tree: restored unchanged from the 10 November 2025 upload.
- The app now starts on Windows and macOS (`reusePort` is Linux-only) and login works on `http://localhost`
  (cookies were always marked Secure).
- Smart City page crashed once authentication loaded (a hook ran after an early return).

## [1.0.0] - 2025-11 (`v1-hackathon`)

The version that won first place at the ShriTeq Hackathon in November 2025, as uploaded on 10-11 November 2025.

### Earlier repository history

- MIT license (2026-07-11); README restructured (2026-07-18); contributing guide, issue forms and changelog
  (2026-11-08); `replit.md` and `.replit` removed.
- Link to the hackathon presentation in the README (2025-12-04).
- The original Python files were replaced by the TypeScript project (2025-11-10 to 2025-11-11).
