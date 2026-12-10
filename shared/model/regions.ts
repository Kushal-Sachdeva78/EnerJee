// Regions and system assumptions for the EnerJee planner.
//
// Weather is measured (NASA POWER hourly data, see data/weather), and hourly demand is the all-India
// profile scaled to each region's peak (see data/demand). Everything in this file is a planning
// assumption: district-scale zones with a starting fleet and a limit on how much power the zone can
// import from the wider grid. Where a figure is public it is cited beside it; every other number is
// illustrative, chosen to be plausible, not official. Change them here and every result follows.

export interface Region {
  name: string;
  state: string;
  lat: number;
  lon: number;
  /** Annual peak demand of the zone (MW). Hourly demand is the national profile scaled to this peak. */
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

  // ---- Seven regions added with the move to 2025 data ---------------------------------------
  // Same conventions as above: an import limit of about 72% of peak, a plausible existing fleet and
  // build limits sized to the zone. Cited figures are marked "Source"; everything else is illustrative.
  {
    name: "Delhi", state: "Delhi", lat: 28.61, lon: 77.21,
    // Source, peak: 8,442 MW on 12 June 2025, the year's highest, from Delhi SLDC data as reported by PTI
    // (https://www.republicworld.com/india/delhi-s-peak-power-demand-shatters-previous-record-touches-8748-mw-2026-06-30-130529;
    // same-day reports gave 8,423 MW at 15:06). Illustrative: the import limit (72% of peak), 300 MW of
    // rooftop solar today, and the build limits (rooftops and nearby land; no room for wind farms).
    peakDemandMW: 8442, gridImportLimitMW: 6100,
    existing: { solarMW: 300, windMW: 0, hydroMW: 0 },
    maxNew: { solarMW: 2500, windMW: 100, batteryMWh: 25000 },
    note: "The capital: India's largest city load, rooftops for solar and no room for wind farms.",
  },
  {
    name: "Mumbai", state: "Maharashtra", lat: 19.08, lon: 72.88,
    // Source, peak: 4,306 MW on 21 May 2024, the city's record at the time, from the distribution
    // companies as reported by Mumbai Live
    // (https://www.mumbailive.com/en/civic/mumbai's-electricity-demand-hits-an-all-time-high-due-to-scorching-heat-84190).
    // Source, hydro: Tata Power's Bhira (300 MW), Bhivpuri (75 MW) and Khopoli (72 MW) stations in the
    // Ghats, which serve the city (https://www.tatapower.com/blogs/tata-power-hydro-power-plants-in-india-photo-gallery).
    // Illustrative: the import limit (72% of peak), 150 MW of rooftop solar today, the build limits.
    peakDemandMW: 4306, gridImportLimitMW: 3100,
    existing: { solarMW: 150, windMW: 0, hydroMW: 447 },
    maxNew: { solarMW: 1500, windMW: 500, batteryMWh: 15000 },
    note: "Island city between the sea and the Ghats: Tata Power's old hydro stations, little land to build on.",
  },
  {
    name: "Kolkata", state: "West Bengal", lat: 22.57, lon: 88.36,
    // Source, peak: 2,507 MW on 24 April 2025 in CESC's area (Kolkata and Howrah), PTI
    // (https://www.theweek.in/wire-updates/business/2025/04/25/ccm2-biz-bengal-power-demand.html).
    // Illustrative: the import limit (72% of peak), 50 MW of rooftop solar today, the build limits.
    peakDemandMW: 2507, gridImportLimitMW: 1800,
    existing: { solarMW: 50, windMW: 0, hydroMW: 0 },
    maxNew: { solarMW: 1500, windMW: 200, batteryMWh: 8000 },
    note: "Hooghly delta: humid heat, little wind, rooftops the main place for solar.",
  },
  {
    name: "Leh", state: "Ladakh", lat: 34.16, lon: 77.58,
    // The zone is Ladakh's grid (Leh and Kargil), joined to the Northern Grid by the 220 kV Srinagar-Leh line.
    // Source, peak: 75 MW, the winter peak given by the Chief Engineer of Ladakh's Power Development
    // Department in December 2024; he also gives imports of up to 60 MW in winter
    // (https://etvbharat.com/en/!state/exclusive-interview-with-chief-engineer-pdd-ladakh-enn24122801268).
    // Source, hydro: NHPC's Nimoo Bazgo (45 MW) and Chutak (44 MW)
    // (https://www.renewableenergyworld.com/world-regions/asiaoceania/india-prime-minister-dedicates-44-mw-chutak-45-mw-nimoo-bazgo-hydro-projects/).
    // Illustrative: the import limit (73% of peak), 10 MW of solar today, the build limits.
    peakDemandMW: 75, gridImportLimitMW: 55,
    existing: { solarMW: 10, windMW: 0, hydroMW: 89 },
    maxNew: { solarMW: 300, windMW: 50, batteryMWh: 1000 },
    note: "High-altitude desert: cold, clear air for solar, river hydro that dwindles in winter, one long line to the grid.",
  },
  {
    name: "Muppandal", state: "Tamil Nadu", lat: 8.26, lon: 77.55,
    // The zone is the Muppandal-Aralvaimozhi wind corridor (Kanyakumari and southern Tirunelveli).
    // Source, wind: the Muppandal wind farm cluster, commonly cited at 1,500 MW
    // (https://en.wikipedia.org/wiki/Muppandal_Wind_Farm). Illustrative: the peak, the import limit
    // (72% of peak), 200 MW of solar today, the build limits.
    peakDemandMW: 900, gridImportLimitMW: 650,
    existing: { solarMW: 200, windMW: 1500, hydroMW: 0 },
    maxNew: { solarMW: 2000, windMW: 2000, batteryMWh: 8000 },
    note: "Aralvaimozhi pass: monsoon winds funnel through a gap at the southern end of the Western Ghats.",
  },
  {
    name: "Pavagada", state: "Karnataka", lat: 14.24, lon: 77.45,
    // The zone is Tumakuru district, where the park stands. Source, solar: Pavagada Solar Park
    // (Shakti Sthala), 2,050 MW (https://en.wikipedia.org/wiki/Pavagada_Solar_Park). Illustrative: the
    // peak, the import limit (72% of peak), 100 MW of wind today, the build limits. The model has no
    // exports, so the park's output beyond the district's demand is counted as curtailed.
    peakDemandMW: 1000, gridImportLimitMW: 720,
    existing: { solarMW: 2050, windMW: 100, hydroMW: 0 },
    maxNew: { solarMW: 2000, windMW: 1500, batteryMWh: 10000 },
    note: "Deccan plateau: one of the world's largest solar parks, more sun at noon than the district uses.",
  },
  {
    name: "Guwahati", state: "Assam", lat: 26.14, lon: 91.74,
    // Illustrative: the peak (for scale, Assam's record gross demand was 2,842 MW on 26 September 2025,
    // APDCL via https://www.sentinelassam.com/topheadlines/apdcl-milestone-record-electricity-demand-and-supply-achieved),
    // the import limit (72% of peak), 30 MW of solar today, 100 MW of hydro (about the size of Assam's
    // Karbi Langpi station in the hills) and the build limits.
    peakDemandMW: 600, gridImportLimitMW: 430,
    existing: { solarMW: 30, windMW: 0, hydroMW: 100 },
    maxNew: { solarMW: 1000, windMW: 100, batteryMWh: 3000 },
    note: "Brahmaputra valley: monsoon cloud, almost no wind, hydro from the hills.",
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
