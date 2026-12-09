# Weather data

Hourly weather for 2023 at each EnerJee region, downloaded from the NASA POWER API
(community "RE", local solar time) by `scripts/fetch-nasa-power.ts`:

| Column | NASA POWER parameter | Unit |
| --- | --- | --- |
| `ghi_w_m2` | `ALLSKY_SFC_SW_DWN`, all-sky surface shortwave irradiance | W/m² |
| `t2m_c` | `T2M`, air temperature at 2 m | °C |
| `ws50m_m_s` | `WS50M`, wind speed at 50 m | m/s |

Coordinates are in `server/model/regions.ts`. POWER blends satellite and reanalysis data on a
grid of about 50 km, so it describes a region's climate, not a particular site; local wind at a
good turbine site is usually stronger than these values.

These data were obtained from the NASA Langley Research Center (LaRC) POWER Project funded
through the NASA Earth Science/Applied Science Program.
