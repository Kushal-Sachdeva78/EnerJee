# Data

The planner runs on two measured inputs for 2025, the latest full year, at 13 regions of India. Each
source has its own README with the details.

| Folder | What | Source | Committed |
| --- | --- | --- | --- |
| [`weather/`](weather/README.md) | Hourly irradiance, temperature, and wind speed and direction at 50 m, 2025 | NASA POWER (public domain) | the 2025 files; 2021-2024 sit in the git-ignored `weather/cache/` for the trend |
| [`demand/`](demand/README.md) | All-India hourly demand met, 2025 | CSEP Electricity & Carbon Tracker (MERIT India / Grid-India SCADA) | only the model inputs derived from it; the raw files and the hourly series stay in the git-ignored `demand/cache/` |

Everything else in the model (each region's peak demand, import limit, existing plants, build limits,
costs and emission factors) is a planning assumption in `shared/model/regions.ts`, cited where a public
figure exists and marked illustrative where not.

## Assumptions to know

- **Demand.** Every region's hourly demand is the all-India 2025 profile scaled so that the year's busiest
  hour (241.3 GW, the hour from 15:00 IST on 12 June 2025) equals the region's assumed peak. Regions are
  therefore given the national daily and seasonal shape; their own shapes differ (see `demand/README.md`).
- **Blank demand hours.** 1,078 of the 8,760 hours have no valid tracker reading (most of them 10 to 19 May
  and 30 June to 29 July 2025). Each takes the value of the same hour one week earlier. None of the
  four modelled weeks contains a filled hour.
- **Time.** Weather is in local solar time and demand in Indian Standard Time; hours are paired by clock
  label, which keeps the two within an hour of each other.
- **Weather points.** NASA POWER describes a grid cell of about 50 km around each region's point, not a
  particular site.

## Rebuilding everything

```
npx tsx scripts/fetch-nasa-power.ts      # weather, 2021-2025 (skips files already present)
node scripts/fetch-demand.mjs            # national demand, 2025, into demand/cache
npx tsx scripts/build-inputs.ts          # demand/india-2025-modelled-hours.json and client/public/data/inputs
npx tsx scripts/build-site-data.ts       # client/public/data/site: regions.json, demand.json, carpet/
npx tsx scripts/build-story-data.ts      # client/public/data/site/story.json
```

The planner, the server and the tests need only what is committed. Tests that check the full hourly
year of demand run where `demand/cache` exists and are skipped elsewhere.
