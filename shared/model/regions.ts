// Regions and system assumptions for the EnerJee planner.
//
// Weather is real (NASA POWER hourly data, see data/weather). Everything in this file is a
// planning assumption: district-scale zones with an illustrative starting fleet and a limit
// on how much power the zone can import from the wider grid. The numbers are chosen to be
// plausible, not official; change them here and every result follows.

export interface Region {
  name: string;
  state: string;
  lat: number;
  lon: number;
  /** Annual peak demand of the zone (MW). Hourly demand is modelled from temperature. */
  peakDemandMW: number;
  /** Most the zone can import from the state grid in any hour (MW). */
  gridImportLimitMW: number;
  /** Capacity already installed (MW). The planner can add solar, wind and storage. */
  existing: { solarMW: number; windMW: number; hydroMW: number };
  /** Upper limits on new capacity (land, resource and connection limits), MW or MWh. */
  maxNew: { solarMW: number; windMW: number; batteryMWh: number };
  note: string;
}

export const REGIONS: Region[] = [
  {
    name: "Jodhpur", state: "Rajasthan", lat: 26.24, lon: 73.02,
    peakDemandMW: 900, gridImportLimitMW: 650,
    existing: { solarMW: 400, windMW: 50, hydroMW: 0 },
    maxNew: { solarMW: 3000, windMW: 600, batteryMWh: 6000 },
    note: "Thar desert: strong sun, weak wind, no hydro.",
  },
  {
    name: "Bengaluru", state: "Karnataka", lat: 12.97, lon: 77.59,
    peakDemandMW: 3600, gridImportLimitMW: 2700,
    existing: { solarMW: 600, windMW: 0, hydroMW: 0 },
    maxNew: { solarMW: 6000, windMW: 1500, batteryMWh: 20000 },
    note: "Large urban load on the Deccan plateau.",
  },
  {
    name: "Chennai", state: "Tamil Nadu", lat: 13.08, lon: 80.27,
    peakDemandMW: 3800, gridImportLimitMW: 2900,
    existing: { solarMW: 200, windMW: 300, hydroMW: 0 },
    maxNew: { solarMW: 5000, windMW: 4000, batteryMWh: 20000 },
    note: "Coastal metro with sea-breeze wind and a humid evening peak.",
  },
  {
    name: "Kutch", state: "Gujarat", lat: 23.25, lon: 69.0,
    peakDemandMW: 1500, gridImportLimitMW: 1100,
    existing: { solarMW: 300, windMW: 900, hydroMW: 0 },
    maxNew: { solarMW: 5000, windMW: 5000, batteryMWh: 10000 },
    note: "Windy coastal desert with heavy industry.",
  },
  {
    name: "Uttarkashi", state: "Uttarakhand", lat: 30.73, lon: 78.44,
    peakDemandMW: 150, gridImportLimitMW: 80,
    existing: { solarMW: 10, windMW: 0, hydroMW: 300 },
    maxNew: { solarMW: 300, windMW: 50, batteryMWh: 800 },
    note: "Himalayan valley: run-of-river hydro, little flat land.",
  },
  {
    name: "Satara", state: "Maharashtra", lat: 17.68, lon: 74.02,
    peakDemandMW: 900, gridImportLimitMW: 650,
    existing: { solarMW: 100, windMW: 250, hydroMW: 400 },
    maxNew: { solarMW: 2000, windMW: 1500, batteryMWh: 5000 },
    note: "Western Ghats: Koyna-basin hydro and ridge-top wind.",
  },
];

export function getRegion(name: string): Region | undefined {
  return REGIONS.find((r) => r.name.toLowerCase() === name.toLowerCase());
}

// ---------------------------------------------------------------------------------------------
// Costs and emissions. Rupees; capital costs are annualised with a capital recovery factor.

export const FINANCE = { waccPct: 9 };

export function capitalRecoveryFactor(years: number, ratePct = FINANCE.waccPct): number {
  const r = ratePct / 100;
  return (r * (1 + r) ** years) / ((1 + r) ** years - 1);
}

export const TECH = {
  solar: { capexPerMW: 4.0e7, lifeYears: 25, fixedOMPct: 1.5 }, // about Rs 4.0 crore/MW, utility PV
  wind: { capexPerMW: 6.5e7, lifeYears: 25, fixedOMPct: 2.0 },  // about Rs 6.5 crore/MW, onshore
  battery: {
    capexPerMWh: 1.0e7, capexPerMW: 0.6e7, lifeYears: 15, fixedOMPct: 2.0, // Li-ion, 2025-26 prices
    chargeEff: 0.938, dischargeEff: 0.938, // 88% round trip
    minHours: 1, maxHours: 8,
  },
  hydro: { variablePerMWh: 600 }, // existing plants: water is free, this is O&M per MWh
};

/** Annualised cost of 1 MW (or 1 MWh) of new capacity, Rs per year, including fixed O&M. */
export function annualisedCost(capex: number, lifeYears: number, fixedOMPct: number): number {
  return capex * (capitalRecoveryFactor(lifeYears) + fixedOMPct / 100);
}

export const GRID = {
  basePricePerMWh: 4500, // wholesale import price used at the hackathon
  // Time-of-day multipliers in the style of Indian ToD tariffs: cheaper during solar hours,
  // dearer during the evening peak.
  todMultiplier(hour: number): number {
    if (hour >= 18 && hour < 23) return 1.2;
    if (hour >= 10 && hour < 16) return 0.9;
    return 1.0;
  },
};

/** Cost of demand that cannot be served (Rs/MWh), roughly what diesel backup costs. */
export const VALUE_OF_LOST_LOAD = 30000;

// Emission factors in tonnes CO2 per MWh. Grid: about 0.72 t/MWh, the order of the weighted
// average in India's CEA CO2 Baseline Database for recent years. Renewables: life-cycle medians
// from IPCC AR5 WGIII Annex III (48, 11 and 24 g CO2-eq/kWh).
export const EMISSIONS_T_PER_MWH = { grid: 0.72, solar: 0.048, wind: 0.011, hydro: 0.024 };

// Monthly hydro capacity factor for monsoon-fed rivers (index 0 = January). Sets each day's
// water budget; the planner decides which hours to use it in.
export const HYDRO_MONTHLY_CF = [0.30, 0.28, 0.28, 0.30, 0.38, 0.50, 0.75, 0.85, 0.75, 0.55, 0.40, 0.33];
