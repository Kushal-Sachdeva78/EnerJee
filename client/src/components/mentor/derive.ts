// What the charts draw, read straight from the plan's hourly rows.
import type { PlanResult } from "@shared/model/planner";

export type Row = PlanResult["dispatch"]["optimized"][number];

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const weekday = (timestamp: string) => DAY_NAMES[new Date(`${timestamp}:00Z`).getUTCDay()];
export const hourOf = (timestamp: string) => Number(timestamp.slice(11, 13));
export const stamp = (timestamp: string) => `${weekday(timestamp)} ${timestamp.slice(11, 16)}`;

export function weekRows(plan: PlanResult, week: number): Row[] {
  return plan.dispatch.optimized.filter((r) => r.week === week);
}

/** The plan's average modelled day: each hour's mean across every modelled day. */
export function averageDay(rows: Row[], pick: (r: Row) => number): number[] {
  const total = new Array(24).fill(0), n = new Array(24).fill(0);
  for (const r of rows) {
    const h = hourOf(r.timestamp);
    total[h] += pick(r);
    n[h]++;
  }
  return total.map((v, h) => (n[h] ? v / n[h] : 0));
}

/** One week's rows as days of 24 hours, for the state-of-charge strip. */
export function days(rows: Row[]): { label: string; rows: Row[] }[] {
  const out: { label: string; rows: Row[] }[] = [];
  for (const r of rows) {
    const date = r.timestamp.slice(0, 10);
    const last = out[out.length - 1];
    if (last && last.rows[0].timestamp.slice(0, 10) === date) last.rows.push(r);
    else out.push({ label: weekday(r.timestamp), rows: [r] });
  }
  return out;
}

/** A round number at or above v, for an axis end: 1, 2, 2.5 or 5 times a power of ten. */
export function niceCeil(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v * 0.999) return m * p;
  return 10 * p;
}
