// Shared API types for type-safe frontend-backend communication

export interface OptimizationResults {
  optimized: {
    cost: number;
    emissions: number;
    reliability: number;
    renewableShare: number;
  };
  baseline: {
    cost: number;
    emissions: number;
    reliability: number;
    renewableShare: number;
  };
}

export interface EnergyMixData {
  time: string;
  solar: number;
  wind: number;
  hydro: number;
  demand: number;
}

export interface PriceData {
  time: string;
  optimized: number;
  baseline: number;
}

export interface EmissionData {
  name: string;
  value: number;
}

export interface OptimizeResponse {
  id: number;
  results: OptimizationResults;
  energyMixData: EnergyMixData[];
  priceData: PriceData[];
  emissionData: EmissionData[];
}

export interface ChatResponse {
  response: string;
}

export interface ChatRequest {
  message: string;
  context?: {
    region?: string;
    optimizedCost?: number;
    baselineCost?: number;
    optimizedEmissions?: number;
    baselineEmissions?: number;
    renewableShare?: number;
  };
}

export interface OptimizationConfig {
  region: string;
  forecastMethod: string;
  energyFocus: string[];
  costWeight: number;
}

// ---- Planner (v2) ---------------------------------------------------------------------------

export interface PlanCapacity {
  newSolarMW: number;
  newWindMW: number;
  batteryMWh: number;
  batteryMW: number;
}

export interface PlanMetrics {
  costPerMWh: number;
  totalCostCrorePerYear: number;
  emissionsTonnesPerYear: number;
  renewableSharePct: number;
  reliabilityPct: number;
  curtailmentPct: number;
  gridImportGWh: number;
  peakGridImportMW: number;
  batteryCyclesPerYear: number;
}

export interface DispatchRow {
  time: string;
  week: number;
  demand: number;
  solar: number;
  wind: number;
  hydro: number;
  grid: number;
  batteryDischarge: number;
  batteryCharge: number;
  soc: number;
  backup: number;
  curtailed: number;
  marginalValue: number;
}

export interface PlanRegion {
  name: string;
  state: string;
  lat: number;
  lon: number;
  peakDemandMW: number;
  gridImportLimitMW: number;
  existing: { solarMW: number; windMW: number; hydroMW: number };
  note: string;
}

export interface PlanResponse {
  id: string;
  region: PlanRegion;
  weeks: { id: string; label: string }[];
  plan: { optimized: PlanCapacity; baseline: PlanCapacity };
  metrics: { optimized: PlanMetrics; baseline: PlanMetrics };
  results: OptimizationResults;
  dispatch: { optimized: DispatchRow[]; baseline: DispatchRow[] };
  energyMixData: EnergyMixData[];
  priceData: PriceData[];
  emissionData: EmissionData[];
  solver: {
    name: string;
    status: string;
    variables: number;
    constraints: number;
    solveMs: number;
    impliedCarbonPriceRsPerTonne: number;
    hoursModelled: number;
  };
}

export interface FrontierPoint {
  costWeight: number;
  costPerMWh: number;
  emissionsTonnesPerYear: number;
  renewableSharePct: number;
  impliedCarbonPriceRsPerTonne: number;
  capacity: PlanCapacity;
}

export interface FrontierResponse {
  region: string;
  points: FrontierPoint[];
}

export interface RegionsResponse {
  regions: PlanRegion[];
  carbonPrice: { costWeight: number; rsPerTonne: number }[];
  mentorOnline: boolean;
}
