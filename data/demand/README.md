# Demand data

EnerJee's hourly demand for every region is the **all-India hourly demand profile of 2025**, scaled so
that the year's busiest hour equals the region's assumed peak demand (`peakDemandMW` in
`shared/model/regions.ts`):

    demand(region, hour) = peakDemandMW(region) x national(hour) / national peak hour of 2025

This is a stated assumption. No public hourly series for these cities or their states could be
downloaded by a script, so every region is given the national shape. Regional shapes do differ: the
southern states are flatter, the northern plains carry heavy night-time cooling load in summer, and
hill areas such as Ladakh peak on winter evenings (heating), while the national peak falls on a June
afternoon. The code states the same assumption (`server/model/profiles.ts`) and so does every inputs
file (`demandSource`).

## Source

**CSEP Electricity & Carbon Tracker** (https://carbontracker.in/), published by the Centre for Social and
Economic Progress, New Delhi (built in 2019 at Brookings India, which became CSEP in 2020; authors
U. Dalal, M. T. Parray and R. Tongia). The tracker records the all-India **demand met** every 5 minutes
from **MERIT India** (Ministry of Power), which takes it from the NLDC/RLDC SCADA system of **Grid
Controller of India Ltd** (Grid-India). Demand met is the load served on the national grid: it includes
pumped-storage load, excludes captive and rooftop generation, and does not add back load shedding.

Citation:

> Centre for Social and Economic Progress (CSEP). *CSEP Electricity & Carbon Tracker*: all-India 5-minute
> demand met, 1 January to 31 December 2025. https://carbontracker.in/. Underlying data: MERIT India,
> Ministry of Power, Government of India (NLDC/RLDC SCADA, Grid Controller of India Ltd).
> Retrieved 10 December 2026.

Validation reference: Grid-India daily Power Supply Position reports (all-India Energy Met and maximum
demand met), as compiled by R. Andrew, *Indian Energy and Emissions Data*,
https://robbieandrew.github.io/india/ (file `POSOCO_data.csv`).

## What is published and what is not

The tracker states no open licence, and Grid-India's website policy reserves its material, so the raw
files and the hourly series are **not** committed. `scripts/fetch-demand.mjs` downloads them into the
git-ignored `data/demand/cache/`:

| File in `data/demand/cache/` | Content |
| --- | --- |
| `raw/csep_carbontracker/merit-data_2025-MM.json` | the 12 monthly API responses, byte for byte |
| `raw/validation/POSOCO_data.csv` | Grid-India daily values (validation only) |
| `raw/manifest.json` | URL, retrieval time, size and SHA-256 of each raw file |
| `india_hourly_demand_2025.csv` | `timestamp_ist,demand_mw`: hourly means, blank where there is no valid data |
| `india_hourly_demand_2025_qa.csv` | the same with the number of valid 5-minute values and a status per hour |
| `india_daily_validation_2025.csv`, `india_demand_summary_2025.json` | QA counts, gap list, validation |

What is committed are the model inputs derived from the series:

- `data/demand/india-2025-modelled-hours.json`: national demand in the 672 modelled hours (the four
  representative weeks) as a share of the 2025 peak hour, with the peak (241,312 MW, 12 June 2025,
  15:00-16:00 IST) and the fill count. The planner reads this file, so it runs from a fresh checkout.
- `client/public/data/inputs/<region>.json`: each region's planning inputs (`demandMW` is the share above
  times the region's peak).
- `client/public/data/site/demand.json`: a summary of the national profile (average day, monthly and
  weekday means, peak, minimum, mean, annual energy, filled hours), and each region's daily and
  average-day demand in `client/public/data/site/regions.json`.

`scripts/build-inputs.ts` rebuilds the committed file from the cache; a test checks that the two agree
whenever the cache is present (tests that need the full hourly year are skipped where it is not).

## Time

Labels are Indian Standard Time (UTC+05:30); `2025-06-12T15:00` is the mean of the 5-minute values from
15:00 to 15:55. The weather is NASA POWER local solar time. The model pairs the two by clock label (hour
*h* of day *d* with hour *h* of day *d*), which keeps them within an hour of each other anywhere in India.

## Quality control, 2025

`scripts/fetch-demand.mjs` (adapted from a research step that built and validated the 2023 series)
applies the same rules as before: a 5-minute slot whose complete seven-field record also appears in
another slot is a stale, re-served snapshot and is dropped; a value more than 3% from the median of its
neighbours within 30 minutes is a glitch and is dropped with any neighbour it contaminated; an hour needs
at least 6 of its 12 slots.

| | 2025 |
| --- | --- |
| 5-minute slots expected / received | 105,120 / 92,613 |
| Dropped as stale snapshots / glitches | 759 (68 repeated records) / 85 |
| Valid 5-minute values | 91,769 |
| Hours with all 12 slots / 6 to 11 slots / too few (blank) | 7,446 / 236 / 1,078 |

The 1,078 blank hours fall in 24 gaps. Three are long: **10 to 19 May** (214 hours), **30 June to 29 July**
(697 hours; the tracker has almost no data for July 2025) and **29 August to 2 September** (92 hours).
The rest are 1 to 11 hours long.

## Filling blank hours

Each blank hour takes the value of **the same hour one week earlier** (one week later in the first week
of the year), so a long gap repeats the last measured week. This is done in `server/model/profiles.ts`
(`loadNationalDemand`); the fetch script leaves blanks blank (`--max-gap-hours 0`), so every filled hour
is filled the same way and counted. **1,078 of 8,760 hours (12.3%) are filled.** The peak hour is
measured, and **none of the four modelled weeks contains a filled hour**: the weeks are chosen for that
(see below).

Monthly energy with the filled hours, against Grid-India's Energy Met:

| Month | Filled hours | Series with fills (TWh) | Grid-India Energy Met (TWh) | Ratio |
| --- | --- | --- | --- | --- |
| Jan | 11 | 137.74 | 137.50 | 1.002 |
| Feb | 5 | 131.66 | 131.54 | 1.001 |
| Mar | 15 | 148.33 | 148.49 | 0.999 |
| Apr | 8 | 146.94 | 147.49 | 0.996 |
| May | 224 | 145.03 | 148.67 | 0.976 |
| Jun | 12 | 149.58 | 150.05 | 0.997 |
| Jul | 690 | 152.07 | 153.63 | 0.990 |
| Aug | 63 | 150.03 | 150.47 | 0.997 |
| Sep | 40 | 145.51 | 145.91 | 0.997 |
| Oct | 5 | 131.84 | 132.00 | 0.999 |
| Nov | 0 | 123.27 | 123.40 | 0.999 |
| Dec | 5 | 138.71 | 138.39 | 1.002 |
| **Year** | **1,078** | **1,700.7** | **1,707.5** | **0.996** |

## The modelled weeks

The planner optimises over four Monday-to-Sunday weeks. The rule of earlier versions (the week that
contains the 10th of January, April, July and October) is kept, except where the national series has a
gap in that week; then the nearest week with no blank hour is used:

| Week | Rule's week | Blank hours in it | Used |
| --- | --- | --- | --- |
| Winter | 6-12 Jan | 0 | 6-12 Jan |
| Summer | 7-13 Apr | 2 (7 Apr, 20:00-22:00) | 14-20 Apr |
| Monsoon | 7-13 Jul | 168 (all) | 23-29 Jun (by IMD's account the 2025 monsoon covered most of India by 26 June and all of it on 29 June, nine days early) |
| Post-monsoon | 6-12 Oct | 0 | 6-12 Oct |

## Sanity checks, 2025

| | This series | Grid-India |
| --- | --- | --- |
| Peak | 241.3 GW, hour from 15:00 IST on 12 June (5-minute maximum 242.4 GW at 15:50) | maximum demand met 242,493 MW on 12 June 2025 |
| Minimum | 129.2 GW, hour from 02:00 IST on 17 November | |
| Mean | 194.1 GW (with fills); 193.2 GW over measured hours only | |
| Annual energy | 1,700.7 TWh with fills; 1,484.5 TWh over the 7,682 measured hours | Energy Met 1,707.5 TWh (365 days) |
| Daily energy, 299 complete days | tracker / Grid-India: mean 0.998, 5th to 95th percentile 0.992 to 1.005, no day off by more than 3% | |
| Daily maximum, 326 days | tracker 5-minute maximum / Grid-India: median 0.999, 5th to 95th percentile 0.998 to 1.000 | |

The average day peaks in the hour from 10:00 IST (1.08 of the daily mean), stays high through the
afternoon (1.05 at 15:00) and rises again in the evening (1.05 at 19:00); the lowest hour starts at
03:00 (0.89). Sundays average 0.96 of the mean. These figures are in `client/public/data/site/demand.json`.

## Re-running

```
node scripts/fetch-demand.mjs              # download 2025 into data/demand/cache (12 requests, about 15 MB)
node scripts/fetch-demand.mjs --offline    # rebuild the hourly files from the raw responses
npx tsx scripts/build-inputs.ts            # rebuild india-2025-modelled-hours.json and the inputs files
npx tsx scripts/build-site-data.ts         # rebuild regions.json, demand.json and the carpets
```

The API behind the tracker's web page is unauthenticated but undocumented and could change; the script
checks the structure of every response and stops if it changes. It sends one request per month of data,
one at a time, two seconds apart, and retries with back-off. A rebuild from the raw files on
10 December 2026 reproduced the hourly CSV byte for byte.
