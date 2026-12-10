// The small per-region summary built by scripts/build-site-data.ts: weather statistics for the model
// year (SiteData.year), daily and average-day profiles, each region's default plan (cost weight 0.5),
// its five-year trend and its wind rose. The same script writes data/site/demand.json (DemandProfile)
// and data/site/carpet/<region>.json (Carpet).
import { useEffect, useState } from "react";
import type { Capacity } from "@shared/model/types";
import type { PlanMetrics } from "@shared/model/planner";

/** Annual capacity factors from each year's hourly weather, with the same PV and wind models. */
export interface RegionTrend { years: number[]; solarCF: number[]; windCF: number[] }

/** Where the wind at 50 m came from in the model year: 16 sectors of 22.5 degrees, N first. */
export interface WindRose {
  sectors: string[];
  /** Share of the year's hours with the wind from each sector (sums to 1). */
  hourShare: number[];
  /** Mean wind speed at 50 m in those hours, m/s. */
  meanSpeedMS: number[];
  /** Share of the year's wind output (the model's power curve) that came from each sector. */
  outputShare: number[];
}

/** data/site/demand.json: the all-India hourly profile every region's demand is scaled from. */
export interface DemandProfile {
  source: string; citation: string; year: number;
  /** Hours in the year, and how many had no tracker reading and were filled (see fillMethod). */
  hours: number; filledHours: number; fillMethod: string;
  /** Mean of each hour of the day (IST, hour beginning), normalised so the 24 values average 1. */
  averageDay: number[];
  /** Each month's mean demand relative to the annual mean (January first). */
  monthlyMean: number[];
  /** Each day of the week's mean demand relative to the annual mean (Sunday first). */
  weekday: number[];
  peakGW: number;
  /** Start of the peak hour, ISO 8601 in IST, e.g. "2025-06-12T15:00+05:30". */
  peakAt: string;
  minGW: number; meanGW: number; annualTWh: number;
}

/**
 * data/site/carpet/<region>.json: every hour of the model year, 365 x 24. Each grid holds one string per
 * day (row 0 is 1 January) of 48 hexadecimal digits, two per hour from 00:00 local solar time:
 * hour h of day d is parseInt(grid[d].slice(2 * h, 2 * h + 2), 16). solarPct and windPct are output per MW
 * installed in whole percent (0-100); tempC is air temperature at 2 m in whole degrees C plus tempOffset.
 */
export interface Carpet {
  region: string; year: number; days: number; hoursPerDay: number;
  time: string; encoding: string; tempOffset: number;
  solarPct: string[]; windPct: string[]; tempC: string[];
}

export interface RegionSummary {
  name: string; state: string; lat: number; lon: number; note: string;
  peakDemandMW: number; gridImportLimitMW: number;
  existing: { solarMW: number; windMW: number; hydroMW: number };
  maxNew: { solarMW: number; windMW: number; batteryMWh: number };
  weather: { ghiKWhPerM2Day: number; windSpeed50mMS: number; meanTempC: number; maxTempC: number; minTempC: number; hours: number };
  annualCF: { solar: number; wind: number };
  daily: { solarCF: number[]; windCF: number[]; demandMW: number[] };
  averageDay: { solarCF: number[]; windCF: number[]; demandMW: number[] };
  monthly: { solarCF: number[]; windCF: number[]; hydroCF: number[] | null };
  weeks: { id: string; label: string; startDay: number; startISO: string }[];
  plan: {
    costWeight: number;
    optimized: { capacity: Capacity; metrics: PlanMetrics };
    baseline: { capacity: Capacity; metrics: PlanMetrics };
    variables: number; constraints: number;
  };
  /** Present from the 2025 data onwards. */
  trend?: RegionTrend;
  /** Present from the 2025 data onwards. */
  windRose?: WindRose;
}

export interface SiteData {
  year: number; weatherSource: string; regions: RegionSummary[];
  /** Present from the 2025 data onwards. */
  demandSource?: string;
  trendYears?: number[];
}

let cache: Promise<SiteData> | null = null;

export function loadSiteData(): Promise<SiteData> {
  cache ??= fetch(`${import.meta.env.BASE_URL}data/site/regions.json`).then((r) => {
    if (!r.ok) throw new Error(`regions.json: ${r.status}`);
    return r.json() as Promise<SiteData>;
  });
  return cache;
}

export function useSiteData(): SiteData | null {
  const [data, setData] = useState<SiteData | null>(null);
  useEffect(() => {
    let live = true;
    loadSiteData().then((d) => { if (live) setData(d); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return data;
}
