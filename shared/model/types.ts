// Shared types for the planning model. Everything here is plain data so the same model runs in
// Node (server, tests) and in the browser (the public demo, in a Web Worker).

import type { Region } from "./regions";

/** Everything the linear program needs for one region, already reduced to the modelled hours. */
export interface PlanningInputs {
  region: Region;
  year: number;
  /** Hours of the year each modelled hour stands for (8760 / 672). */
  hourWeight: number;
  weeks: { id: string; label: string; startDay: number; startISO: string }[];
  // One entry per modelled hour (4 representative weeks x 168 h)
  timestamps: string[];
  hourOfDay: number[];
  week: number[];
  /** Index of the modelled day (0-27) each hour belongs to, for the daily hydro budget. */
  dayKey: number[];
  solarCF: number[];
  windCF: number[];
  demandMW: number[];
  /** One entry per modelled day: the hydro water budget in MWh. */
  hydroBudgetMWh: number[];
  /** Full-year mean capacity factors, used by the rule-of-thumb plan. */
  annualSolarCF: number;
  annualWindCF: number;
  /** Where the demand series comes from, shown in the app and the README. */
  demandSource: string;
}

export interface Allowed { solar: boolean; wind: boolean; storage: boolean }

/** Optional changes to the base assumptions, for sensitivity runs. */
export interface Overrides {
  /** Multiplies battery capital costs (energy and power). Default 1. */
  batteryCostFactor?: number;
}

export interface HourDispatch {
  demand: number; solar: number; wind: number; hydro: number; grid: number;
  charge: number; discharge: number; soc: number; backup: number;
  solarAvailable: number; windAvailable: number; gridPrice: number;
  /** Marginal value of one more MWh in this hour, Rs/MWh (includes the implied carbon price). */
  marginalValue: number;
}

export interface Capacity { newSolarMW: number; newWindMW: number; batteryMWh: number; batteryMW: number }

export interface LpPlan {
  capacity: Capacity;
  hours: HourDispatch[];
  objective: number;
  status: string;
  variables: number;
  constraints: number;
  solveMs: number;
}

/** The part of a HiGHS instance the model uses; Node and the browser load it differently. */
export interface HighsLike {
  solve(problem: string, options?: Record<string, unknown>): {
    Status: string;
    ObjectiveValue: number;
    Columns: Record<string, { Primal: number }>;
    Rows: Array<{ Name: string; Dual: number }>;
  };
}
