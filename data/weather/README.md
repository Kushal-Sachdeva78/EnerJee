# Weather data

Hourly weather for 2025, the model year, at each of the 13 EnerJee regions, downloaded from the
NASA POWER API (hourly point data, community "RE", local solar time) by `scripts/fetch-nasa-power.ts`:

| Column | NASA POWER parameter | Unit |
| --- | --- | --- |
| `timestamp_lst` | start of the hour, local solar time | |
| `ghi_w_m2` | `ALLSKY_SFC_SW_DWN`, all-sky surface shortwave irradiance (the hour's mean) | W/m² |
| `t2m_c` | `T2M`, air temperature at 2 m | °C |
| `ws50m_m_s` | `WS50M`, wind speed at 50 m | m/s |
| `wd50m_deg` | `WD50M`, direction the wind blows from at 50 m, clockwise from north | degrees |

Each region's coordinates (the weather point) are in `shared/model/regions.ts`. POWER blends satellite
and reanalysis data on a grid of about 50 km, so it describes a region's climate, not a particular site;
local wind at a good turbine site is usually stronger than these values.

## What is committed and what is cached

- `<region>-2025.csv` (committed): the model year. The planner, the tests and the site data read these.
- `cache/<region>-<year>.csv` for 2021 to 2024 (git-ignored): the same parameters for the four earlier
  years. They are used only to compute each region's 2021-2025 trend of solar and wind capacity factors
  (`trend` in `client/public/data/site/regions.json`), with the same PV and wind models as the planner.
  The site publishes only those annual figures.

All 65 region-years downloaded on 10 December 2026 are complete: 8,760 hours (8,784 in 2024) and no
missing values. The 2023 files that earlier versions used were downloaded again into the cache with the
extra wind-direction column; their other four columns are identical to the old files.

To rebuild (one request at a time with a pause between requests; files already present are kept):

```
npx tsx scripts/fetch-nasa-power.ts                       # 2021-2025, every region
npx tsx scripts/fetch-nasa-power.ts --years 2025 --only Leh --force
```

## Licence and credit

NASA POWER data are free to use. These data were obtained from the NASA Langley Research Center
(LaRC) POWER Project funded through the NASA Earth Science/Applied Science Program.
