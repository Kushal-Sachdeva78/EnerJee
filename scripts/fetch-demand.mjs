#!/usr/bin/env node
/**
 * scripts/fetch-demand.mjs
 *
 * Downloads the all-India 5-minute "demand met" (MW) series for one calendar year from the
 * CSEP Electricity & Carbon Tracker (https://carbontracker.in/), whose underlying data is
 * MERIT India (Ministry of Power), fed by the NLDC / Grid-India SCADA system, and rebuilds an
 * hourly series in Indian Standard Time (IST, UTC+05:30, no daylight saving). EnerJee scales
 * that national hourly profile to each region's assumed peak (server/model/profiles.ts).
 *
 * Nothing this script writes is published: the tracker states no open licence, so the raw API
 * responses and the hourly CSV stay in the git-ignored cache folder. Only this script and the
 * model inputs derived from its output are committed (data/demand/README.md lists them).
 * Everything is rebuilt from the raw files, so the step can be re-run at will.
 *
 * Outputs (under --out, default data/demand/cache/):
 *   raw/csep_carbontracker/merit-data_YYYY-MM.json  raw API responses, byte-for-byte
 *   raw/validation/POSOCO_data.csv                  daily Grid-India PSP compilation (validation only)
 *   raw/manifest.json                               URL, retrieval time, size, SHA-256 of each raw file
 *   india_hourly_demand_YYYY.csv                    timestamp_ist,demand_mw   (read by the model)
 *   india_hourly_demand_YYYY_qa.csv                 + n_valid_5min,status per hour
 *   india_daily_validation_YYYY.csv                 tracker vs Grid-India PSP, per day
 *   india_demand_summary_YYYY.json                  sanity statistics, QA counts, validation
 *
 * Usage:
 *   node scripts/fetch-demand.mjs [--year 2025] [--out DIR] [--offline]
 *                                 [--max-gap-hours 0] [--min-valid-per-hour 6]
 *                                 [--no-validate] [--delay-ms 2000]
 *
 *   --offline        do not download; rebuild from the raw files already in DIR/raw
 *   --max-gap-hours  longest run of missing hours to fill by linear interpolation. The default, 0,
 *                    leaves every hour without enough valid data blank: the model fills blank
 *                    hours itself with one stated method (the same hour a week earlier), so
 *                    that every filled hour is filled the same way and counted
 *   --min-valid-per-hour  valid 5-minute values (of 12) needed for an hourly mean
 *   --no-validate    skip downloading/comparing the Grid-India daily PSP compilation
 *
 * Polite to the API: one request per month of data, one at a time, with a pause between
 * requests and retries with back-off. Requires Node.js >= 18 (global fetch). No npm dependencies.
 *
 * Hour convention: "2025-01-01T00:00" is the mean of the 5-minute values stamped
 * 00:00 ... 00:55 IST, i.e. the hour BEGINNING at that time (interval-beginning).
 *
 * Adapted from a research step that built and validated the same series for 2023 (QA rules
 * unchanged: stale cached snapshots and single-reading glitches are removed before averaging).
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = path.resolve(HERE, '..', 'data', 'demand', 'cache');

const TRACKER_API = 'https://32u36xakx6.execute-api.us-east-2.amazonaws.com/v4/get-merit-data';
const VALIDATION_URL = 'https://robbieandrew.github.io/india/data/POSOCO_data.csv';
const USER_AGENT = 'enerjee-fetch-demand/1.0 (open-source energy planning model; Node.js)';

// ---- QA parameters (documented in data/demand/README.md) --------------------
const STEP_MS = 5 * 60 * 1000;      // tracker resolution: 5 minutes
const SLOTS_PER_HOUR = 12;
const MIN_VALID_PER_HOUR = 6;       // default: need >= 30 min of valid data for an hourly mean
const SPIKE_HALF_WINDOW = 6;        // +/- 30 min neighbourhood for the local median
const SPIKE_MIN_NEIGHBOURS = 4;
const SPIKE_REL_THRESHOLD = 0.03;   // |v - local median| / local median > 3 % => glitch
// Fields that make up a 5-minute "record". If the complete record of one slot is
// identical to the record of any other slot, the tracker re-served a cached (stale)
// MERIT snapshot: seven independent measured quantities never repeat exactly.
const RECORD_FIELDS = ['demand_met', 'total_generation', 'thermal_generation', 'gas_generation',
  'nuclear_generation', 'hydro_generation', 'renewable_generation'];

const USAGE = `Usage: node scripts/fetch-demand.mjs [--year 2025] [--out DIR] [--offline]
                                     [--max-gap-hours 0] [--min-valid-per-hour 6]
                                     [--no-validate] [--delay-ms 2000]`;

function parseArgs(argv) {
  const a = { year: 2025, out: DEFAULT_OUT, offline: false, maxGapHours: 0, minValid: MIN_VALID_PER_HOUR, validate: true, delayMs: 2000 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`missing value for ${k}`);
      return v;
    };
    if (k === '--year') a.year = Number(next());
    else if (k === '--out') a.out = path.resolve(next());
    else if (k === '--offline') a.offline = true;
    else if (k === '--max-gap-hours') a.maxGapHours = Number(next());
    else if (k === '--min-valid-per-hour') a.minValid = Number(next());
    else if (k === '--no-validate') a.validate = false;
    else if (k === '--delay-ms') a.delayMs = Number(next());
    else if (k === '-h' || k === '--help') { console.log(USAGE); process.exit(0); }
    else throw new Error(`unknown argument ${k}\n${USAGE}`);
  }
  if (!Number.isInteger(a.year) || a.year < 2019 || a.year > 2100) throw new Error('--year must be an integer >= 2019');
  if (!Number.isInteger(a.maxGapHours) || a.maxGapHours < 0) throw new Error('--max-gap-hours must be a non-negative integer');
  if (!Number.isInteger(a.minValid) || a.minValid < 1 || a.minValid > 12) throw new Error('--min-valid-per-hour must be 1..12');
  return a;
}

// ---- small helpers -----------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n, w = 2) => String(n).padStart(w, '0');
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
// IST wall-clock times are handled as "naive" times stored in UTC fields of Date,
// so the machine's own time zone never matters (India has no DST).
const ymd = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const hourLabel = (ms) => `${ymd(ms)}T${pad(new Date(ms).getUTCHours())}:00`;
const slotLabel = (ms) => { const d = new Date(ms); return `${ymd(ms)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
const round = (x, d) => (Number.isFinite(x) ? Number(x.toFixed(d)) : null);

function median(arr) {
  const s = [...arr].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function quantile(arr, q) {
  const s = [...arr].sort((x, y) => x - y);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

async function fetchWithRetry(url, tries = 4) {
  let lastErr;
  for (let t = 1; t <= tries; t++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json, text/csv;q=0.9, */*;q=0.1' },
        signal: AbortSignal.timeout(300_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      lastErr = e;
      if (t < tries) {
        const wait = 5000 * 2 ** (t - 1);
        console.warn(`  retry ${t}/${tries - 1} in ${wait / 1000}s (${e.message})`);
        await sleep(wait);
      }
    }
  }
  throw new Error(`failed to fetch ${url}: ${lastErr?.message}`);
}

function parseTrackerResponse(buf, label) {
  let obj = JSON.parse(buf.toString('utf8'));
  if (typeof obj === 'string') obj = JSON.parse(obj); // the API returns a JSON-encoded JSON string
  const tv = obj && obj.timeseries_values;
  if (!tv || !Array.isArray(tv.timestamps) || !Array.isArray(tv.demand_met)) {
    throw new Error(`${label}: unexpected response structure`);
  }
  if (tv.timestamps.length !== tv.demand_met.length) throw new Error(`${label}: timestamps/demand_met length mismatch`);
  return tv;
}

// Minimal RFC-4180 CSV parser (quoted fields, doubled quotes).
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

// ---- main --------------------------------------------------------------------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const Y = args.year;
  const rawDir = path.join(args.out, 'raw');
  const trackerDir = path.join(rawDir, 'csep_carbontracker');
  const valDir = path.join(rawDir, 'validation');
  await mkdir(trackerDir, { recursive: true });
  if (args.validate) await mkdir(valDir, { recursive: true });

  const manifestPath = path.join(rawDir, 'manifest.json');
  const manifest = existsSync(manifestPath) ? JSON.parse(await readFile(manifestPath, 'utf8')) : { files: {} };
  manifest.files ??= {};

  // 1. Raw tracker data, one request per month (the same batching the tracker's web page uses).
  const months = [];
  for (let m = 0; m < 12; m++) {
    const start = Date.UTC(Y, m, 1), end = Date.UTC(Y, m + 1, 1);
    const file = path.join(trackerDir, `merit-data_${Y}-${pad(m + 1)}.json`);
    const url = `${TRACKER_API}?start_time=${encodeURIComponent(`${ymd(start)} 00:00:00`)}`
      + `&end_time=${encodeURIComponent(`${ymd(end)} 00:00:00`)}&corrected_values=false`;
    const rel = path.relative(args.out, file).split(path.sep).join('/');
    let buf;
    if (args.offline) {
      if (!existsSync(file)) throw new Error(`--offline but ${file} is missing`);
      buf = await readFile(file);
    } else {
      if (m > 0) await sleep(args.delayMs);
      console.log(`GET ${Y}-${pad(m + 1)}  ${url}`);
      buf = await fetchWithRetry(url);
      parseTrackerResponse(buf, rel); // validate before overwriting anything
      await writeFile(file, buf);
      manifest.files[rel] = { url, retrieved_utc: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
    }
    months.push({ rel, tv: parseTrackerResponse(buf, rel) });
  }

  // 2. Validation reference: Grid-India daily PSP report values, compiled by R. Andrew.
  let pspRows = null;
  if (args.validate) {
    const file = path.join(valDir, 'POSOCO_data.csv');
    const rel = path.relative(args.out, file).split(path.sep).join('/');
    let buf = null;
    if (args.offline) {
      if (existsSync(file)) buf = await readFile(file);
      else console.warn(`(validation file ${file} missing; skipping validation)`);
    } else {
      console.log(`GET ${VALIDATION_URL}`);
      try {
        buf = await fetchWithRetry(VALIDATION_URL, 2);
        await writeFile(file, buf);
        manifest.files[rel] = { url: VALIDATION_URL, retrieved_utc: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
      } catch (e) {
        // Validation is optional: fall back to an earlier copy if there is one.
        console.warn(`WARNING: validation download failed (${e.message})`);
        buf = existsSync(file) ? await readFile(file) : null;
        if (!buf) console.warn('         continuing without validation');
      }
    }
    if (buf) pspRows = parseCsv(buf.toString('utf8'));
  }
  if (!args.offline) {
    manifest.note = 'Raw files as downloaded by scripts/fetch-demand.mjs; sha256 of the exact bytes on disk.';
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  }

  // 3. Place 5-minute values on the expected grid.
  const y0 = Date.UTC(Y, 0, 1);
  const N = (Date.UTC(Y + 1, 0, 1) - y0) / STEP_MS;
  const raw = new Float64Array(N).fill(NaN);
  const seen = new Uint8Array(N);
  const sigOf = new Array(N);          // record signature per slot
  const sigCount = new Map();          // signature -> number of slots carrying it
  const qa5 = { expected: N, received: 0, irregular_timestamp: 0, outside_year: 0, duplicate: 0,
    duplicate_conflicting: 0, non_positive_or_null: 0 };
  const tsRe = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;
  for (const { tv } of months) {
    const fields = RECORD_FIELDS.filter((f) => Array.isArray(tv[f]) && tv[f].length === tv.timestamps.length);
    for (let i = 0; i < tv.timestamps.length; i++) {
      qa5.received++;
      const mt = tsRe.exec(String(tv.timestamps[i]).trim());
      if (!mt) { qa5.irregular_timestamp++; continue; }
      const ms = Date.UTC(+mt[1], +mt[2] - 1, +mt[3], +mt[4], +mt[5], +(mt[6] ?? 0));
      const off = ms - y0;
      if (off % STEP_MS !== 0) { qa5.irregular_timestamp++; continue; }
      const idx = off / STEP_MS;
      if (idx < 0 || idx >= N) { qa5.outside_year++; continue; }
      const v0 = tv.demand_met[i];
      const v = v0 === null || v0 === '' ? NaN : Number(v0);
      if (seen[idx]) {
        qa5.duplicate++;
        if (!(raw[idx] === v || (Number.isNaN(raw[idx]) && Number.isNaN(v)))) qa5.duplicate_conflicting++;
        continue;
      }
      seen[idx] = 1;
      if (!Number.isFinite(v) || v <= 0) { qa5.non_positive_or_null++; continue; }
      raw[idx] = v;
      const sig = fields.map((f) => String(tv[f][i])).join('|');
      sigOf[idx] = sig;
      sigCount.set(sig, (sigCount.get(sig) ?? 0) + 1);
    }
  }
  qa5.missing_slots = N - seen.reduce((s, x) => s + x, 0);

  // 3a. Stale (cached) snapshots: every slot whose complete record also occurs in another slot.
  const val = Float64Array.from(raw);
  qa5.stale_flagged = 0;
  qa5.stale_distinct_records = [...sigCount.values()].filter((c) => c > 1).length;
  for (let i = 0; i < N; i++) {
    if (!Number.isNaN(val[i]) && sigCount.get(sigOf[i]) > 1) { val[i] = NaN; qa5.stale_flagged++; }
  }
  // 3b. Glitches / dropouts: deviation > 3 % from the median of valid neighbours within +/- 30 min.
  const spikes = [];
  const base = Float64Array.from(val);
  const localMedian = (arr, i, skip) => {
    const nb = [];
    for (let k = Math.max(0, i - SPIKE_HALF_WINDOW); k <= Math.min(N - 1, i + SPIKE_HALF_WINDOW); k++) {
      if (k !== i && !Number.isNaN(arr[k]) && !(skip && skip[k])) nb.push(arr[k]);
    }
    return nb.length >= SPIKE_MIN_NEIGHBOURS ? median(nb) : NaN;
  };
  const glitch = new Uint8Array(N);
  const glitchSign = new Int8Array(N);
  for (let i = 0; i < N; i++) {
    if (Number.isNaN(base[i])) continue;
    const med = localMedian(base, i, null);
    if (Number.isNaN(med)) continue;
    const rel = (base[i] - med) / med;
    if (Math.abs(rel) > SPIKE_REL_THRESHOLD) {
      glitch[i] = 1; glitchSign[i] = Math.sign(rel);
      spikes.push({ slot_ist: slotLabel(y0 + i * STEP_MS), value_mw: base[i], local_median_mw: med, rule: 'glitch>3%' });
    }
  }
  // 3c. Shoulders: the tracker averages ~3-minute polls into 5-minute bins, so a bad poll can
  // contaminate the adjacent bin by about half. Flag a direct neighbour of a glitch if it deviates
  // in the same direction by > half the threshold from its local median (glitches excluded).
  const shoulder = [];
  for (let i = 0; i < N; i++) {
    if (!glitch[i]) continue;
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= N || glitch[j] || Number.isNaN(base[j])) continue;
      const med = localMedian(base, j, glitch);
      if (!Number.isNaN(med) && (glitchSign[i] * (base[j] - med)) / med > SPIKE_REL_THRESHOLD / 2) shoulder.push(j);
    }
  }
  for (const j of new Set(shoulder)) {
    spikes.push({ slot_ist: slotLabel(y0 + j * STEP_MS), value_mw: base[j], local_median_mw: localMedian(base, j, glitch), rule: 'shoulder>1.5%' });
    glitch[j] = 1;
  }
  for (let i = 0; i < N; i++) if (glitch[i]) val[i] = NaN;
  spikes.sort((a, b) => (a.slot_ist < b.slot_ist ? -1 : 1));
  qa5.spike_flagged = spikes.length;
  qa5.valid = val.reduce((s, x) => s + (Number.isNaN(x) ? 0 : 1), 0);

  // 4. Hourly means (interval-beginning labels).
  const H = N / SLOTS_PER_HOUR;
  const hourly = new Float64Array(H).fill(NaN);
  const nValid = new Uint8Array(H);
  const status = new Array(H);
  for (let h = 0; h < H; h++) {
    let s = 0, n = 0;
    for (let k = h * SLOTS_PER_HOUR; k < (h + 1) * SLOTS_PER_HOUR; k++) if (!Number.isNaN(val[k])) { s += val[k]; n++; }
    nValid[h] = n;
    if (n >= args.minValid) { hourly[h] = s / n; status[h] = n === SLOTS_PER_HOUR ? 'ok' : 'partial'; }
    else status[h] = 'missing';
  }
  const qaH = {
    hours: H,
    complete_12of12: status.filter((s) => s === 'ok').length,
    partial: status.filter((s) => s === 'partial').length,
    missing_before_fill: status.filter((s) => s === 'missing').length,
  };

  // 5. Fill short gaps by linear interpolation between the neighbouring valid hours.
  const gaps = [];
  for (let h = 0; h < H;) {
    if (!Number.isNaN(hourly[h])) { h++; continue; }
    let e = h;
    while (e < H && Number.isNaN(hourly[e])) e++;
    const len = e - h;
    const fill = h > 0 && e < H && len <= args.maxGapHours;
    if (fill) {
      const a = hourly[h - 1], b = hourly[e];
      for (let k = h; k < e; k++) { hourly[k] = a + ((b - a) * (k - h + 1)) / (len + 1); status[k] = 'interpolated'; }
    }
    gaps.push({ start_ist: hourLabel(y0 + h * 3600e3), hours: len, filled: fill });
    h = e;
  }
  qaH.interpolated = status.filter((s) => s === 'interpolated').length;
  qaH.unfilled = status.filter((s) => s === 'missing').length;
  qaH.max_gap_hours_interpolated = args.maxGapHours;
  qaH.gap_runs = gaps;

  // 6. Write the hourly CSVs.
  const csvPath = path.join(args.out, `india_hourly_demand_${Y}.csv`);
  const qaPath = path.join(args.out, `india_hourly_demand_${Y}_qa.csv`);
  const lines = ['timestamp_ist,demand_mw'];
  const qaLines = ['timestamp_ist,demand_mw,n_valid_5min,status'];
  for (let h = 0; h < H; h++) {
    const t = hourLabel(y0 + h * 3600e3);
    const v = Number.isNaN(hourly[h]) ? '' : hourly[h].toFixed(1);
    lines.push(`${t},${v}`);
    qaLines.push(`${t},${v},${nValid[h]},${status[h]}`);
  }
  await writeFile(csvPath, lines.join('\n') + '\n');
  await writeFile(qaPath, qaLines.join('\n') + '\n');

  // 7. Sanity statistics.
  const ok = (x) => !Number.isNaN(x);
  const hv = [...hourly].map((v, h) => ({ v, h })).filter((o) => ok(o.v));
  const energyMWh = hv.reduce((s, o) => s + o.v, 0);
  const peakH = hv.reduce((a, b) => (b.v > a.v ? b : a));
  const minH = hv.reduce((a, b) => (b.v < a.v ? b : a));
  let peak5 = { v: -Infinity, i: -1 }, min5 = { v: Infinity, i: -1 };
  for (let i = 0; i < N; i++) {
    if (!ok(val[i])) continue;
    if (val[i] > peak5.v) peak5 = { v: val[i], i };
    if (val[i] < min5.v) min5 = { v: val[i], i };
  }
  const meanMW = energyMWh / hv.length;
  const hod = Array.from({ length: 24 }, () => ({ s: 0, n: 0 }));
  for (const o of hv) { const k = o.h % 24; hod[k].s += o.v; hod[k].n++; }
  const hodMean = hod.map((x) => x.s / x.n);
  const hodAvg = hodMean.reduce((s, x) => s + x, 0) / 24;
  const monthly = [];
  for (let m = 0; m < 12; m++) {
    const h0 = (Date.UTC(Y, m, 1) - y0) / 3600e3, h1 = (Date.UTC(Y, m + 1, 1) - y0) / 3600e3;
    let e = 0, pk = -Infinity, pkh = -1, nmiss = 0, s0 = h0 * SLOTS_PER_HOUR, s1 = h1 * SLOTS_PER_HOUR, v5 = 0;
    const mh = Array.from({ length: 24 }, () => ({ s: 0, n: 0 }));
    for (let h = h0; h < h1; h++) {
      if (ok(hourly[h])) { e += hourly[h]; mh[h % 24].s += hourly[h]; mh[h % 24].n++; if (hourly[h] > pk) { pk = hourly[h]; pkh = h; } }
      else nmiss++;
    }
    for (let k = s0; k < s1; k++) if (ok(val[k])) v5++;
    const mm = mh.map((x) => x.s / x.n), mavg = mm.reduce((s, x) => s + x, 0) / 24;
    monthly.push({ month: `${Y}-${pad(m + 1)}`, energy_twh_hours_with_value: round(e / 1e6, 2), unfilled_hours: nmiss,
      peak_hour_gw: round(pk / 1e3, 1), peak_hour_ist: hourLabel(y0 + pkh * 3600e3), valid_5min_share: round(v5 / (s1 - s0), 4),
      average_daily_shape_mean1: mm.map((x) => round(x / mavg, 3)) });
  }
  const stats = {
    hours_with_value: hv.length,
    annual_energy_twh: round(energyMWh / 1e6, 1),
    annual_energy_twh_note: hv.length === H ? 'sum of all hourly means (MWh) / 1e6' : 'sum over hours with a value only',
    mean_load_gw: round(meanMW / 1e3, 1),
    peak_hourly: { gw: round(peakH.v / 1e3, 1), hour_beginning_ist: hourLabel(y0 + peakH.h * 3600e3) },
    peak_5min: { gw: round(peak5.v / 1e3, 1), timestamp_ist: slotLabel(y0 + peak5.i * STEP_MS) },
    min_hourly: { gw: round(minH.v / 1e3, 1), hour_beginning_ist: hourLabel(y0 + minH.h * 3600e3) },
    min_5min: { gw: round(min5.v / 1e3, 1), timestamp_ist: slotLabel(y0 + min5.i * STEP_MS) },
    load_factor_hourly: round(meanMW / peakH.v, 3),
    average_daily_shape_mean1: hodMean.map((x) => round(x / hodAvg, 3)),
    average_daily_shape_gw: hodMean.map((x) => round(x / 1e3, 1)),
    monthly,
  };

  // 8. Validation against Grid-India daily PSP values (energy met, NLDC SCADA maximum demand met).
  let validation = null;
  if (pspRows) {
    const head = pspRows[0];
    const ci = (name) => { const i = head.indexOf(name); if (i < 0) throw new Error(`validation CSV lacks column ${name}`); return i; };
    const iD = ci('yyyymmdd'), iE = ci('India: EnergyMet'), iM = ci('India: MaximumDemand');
    const psp = new Map();
    for (const r of pspRows.slice(1)) {
      if (!String(r[iD]).startsWith(String(Y))) continue;
      psp.set(r[iD], { e: parseFloat(r[iE]), m: parseFloat(r[iM]) });
    }
    const dayLines = ['date,tracker_energy_gwh,psp_energy_met_gwh,energy_ratio,tracker_max_5min_mw,psp_max_demand_met_mw,max_ratio,tracker_hours_filled_or_missing'];
    const eRatios = [], mRatios = [];
    let trackerSum = 0, pspSum = 0, daysCompared = 0, pspDays = 0, pspSumAll = 0;
    const outliers = [];
    for (let d = 0; d < H / 24; d++) {
      const key = ymd(y0 + d * 86400e3).replaceAll('-', '');
      const p = psp.get(key);
      if (p && Number.isFinite(p.e)) { pspDays++; pspSumAll += p.e; }
      let e = 0, nh = 0, nfill = 0, mx = -Infinity;
      for (let h = d * 24; h < d * 24 + 24; h++) {
        if (ok(hourly[h])) { e += hourly[h]; nh++; }
        if (status[h] === 'interpolated' || status[h] === 'missing') nfill++;
      }
      for (let k = d * 288; k < d * 288 + 288; k++) if (ok(val[k]) && val[k] > mx) mx = val[k];
      const eG = nh === 24 ? e / 1e3 : NaN;
      const er = p && nh === 24 ? eG / p.e : NaN;
      const mr = p && Number.isFinite(mx) ? mx / p.m : NaN;
      if (ok(er)) { eRatios.push(er); trackerSum += eG; pspSum += p.e; daysCompared++; }
      if (ok(mr)) mRatios.push(mr);
      if (ok(er) && Math.abs(er - 1) > 0.03) outliers.push({ date: ymd(y0 + d * 86400e3), energy_ratio: round(er, 3), filled_or_missing_hours: nfill });
      dayLines.push([ymd(y0 + d * 86400e3), ok(eG) ? eG.toFixed(1) : '', p ? p.e : '', ok(er) ? er.toFixed(4) : '',
        Number.isFinite(mx) ? mx.toFixed(0) : '', p ? p.m : '', ok(mr) ? mr.toFixed(4) : '', nfill].join(','));
    }
    await writeFile(path.join(args.out, `india_daily_validation_${Y}.csv`), dayLines.join('\n') + '\n');
    const summ = (a) => (a.length ? { n: a.length, mean: round(a.reduce((s, x) => s + x, 0) / a.length, 4), median: round(median(a), 4),
      p05: round(quantile(a, 0.05), 4), p95: round(quantile(a, 0.95), 4), min: round(Math.min(...a), 4), max: round(Math.max(...a), 4) } : null);
    let pspPeak = { m: -Infinity, d: null };
    for (const [k, p] of psp) if (p.m > pspPeak.m) pspPeak = { m: p.m, d: k };
    // Calendar-year totals of daily "Energy Met" for every region/state in the reference file
    // (useful for scaling the national shape per state; states only report energy, not hourly data).
    const entityEnergy = {};
    head.forEach((name, i) => {
      if (!name.endsWith(': EnergyMet')) return;
      let s = 0, n = 0;
      for (const r of pspRows.slice(1)) {
        if (!String(r[iD]).startsWith(String(Y))) continue;
        const x = parseFloat(r[i]);
        if (Number.isFinite(x)) { s += x; n++; }
      }
      if (n) entityEnergy[name.replace(': EnergyMet', '')] = { energy_met_twh: round(s / 1e3, 2), days_reported: n };
    });
    // Monthly comparison on days where the tracker is complete.
    for (const mo of stats.monthly) {
      let te = 0, pe = 0, pAll = 0;
      for (let d = 0; d < H / 24; d++) {
        const date = ymd(y0 + d * 86400e3);
        if (!date.startsWith(mo.month)) continue;
        const p = psp.get(date.replaceAll('-', ''));
        if (!p || !Number.isFinite(p.e)) continue;
        pAll += p.e;
        let e = 0, nh = 0;
        for (let h = d * 24; h < d * 24 + 24; h++) if (ok(hourly[h])) { e += hourly[h]; nh++; }
        if (nh === 24) { te += e / 1e3; pe += p.e; }
      }
      mo.psp_energy_met_twh = round(pAll / 1e3, 2);
      mo.tracker_over_psp_complete_days = pe ? round(te / pe, 4) : null;
    }
    validation = {
      reference: 'Grid-India (NLDC) Daily PSP reports, all-India "Energy Met" (MU = GWh) and "Maximum Demand Met During the Day (From NLDC SCADA)" (MW), as compiled in R. Andrew, Indian Energy and Emissions Data, POSOCO_data.csv',
      psp_days_in_year: pspDays,
      psp_energy_met_year_twh: round(pspSumAll / 1e3, 1),
      psp_max_demand_met_year: { mw: pspPeak.m, date: pspPeak.d },
      days_compared_energy: daysCompared,
      energy_ratio_tracker_over_psp_daily: summ(eRatios),
      energy_ratio_tracker_over_psp_sum_of_compared_days: round(trackerSum / pspSum, 4),
      max_ratio_tracker5min_over_psp_daily: summ(mRatios),
      days_energy_ratio_off_by_more_than_3pct: outliers,
      psp_energy_met_by_region_and_state: entityEnergy,
    };
  }

  const summary = {
    generated_utc: new Date().toISOString(),
    year: Y,
    timezone: 'IST (UTC+05:30), no DST; hourly labels are hour-beginning',
    units: 'MW (hourly mean of 5-minute all-India demand met)',
    source: {
      name: 'CSEP Electricity & Carbon Tracker (formerly Brookings India Electricity & Carbon Tracker)',
      url: 'https://carbontracker.in/',
      api_endpoint: TRACKER_API,
      underlying_data: 'MERIT India (Ministry of Power, Govt. of India), NLDC/RLDC SCADA, Grid Controller of India Ltd',
    },
    qa_parameters: { min_valid_5min_per_hour: args.minValid, spike_half_window_slots: SPIKE_HALF_WINDOW,
      spike_min_neighbours: SPIKE_MIN_NEIGHBOURS, spike_rel_threshold: SPIKE_REL_THRESHOLD,
      stale_record_fields: RECORD_FIELDS, max_gap_hours_interpolated: args.maxGapHours },
    qa_5min: qa5,
    qa_5min_spikes: spikes.slice(0, 200),
    qa_hourly: qaH,
    stats,
    validation,
  };
  const sumPath = path.join(args.out, `india_demand_summary_${Y}.json`);
  await writeFile(sumPath, JSON.stringify(summary, null, 2) + '\n');

  // 9. Console report.
  console.log(`\n5-min slots: expected ${qa5.expected}, missing ${qa5.missing_slots}, invalid ${qa5.non_positive_or_null}, `
    + `stale ${qa5.stale_flagged}, spikes ${qa5.spike_flagged}, valid ${qa5.valid}`);
  console.log(`hours: ${H}; complete ${qaH.complete_12of12}, partial ${qaH.partial}, missing ${qaH.missing_before_fill} `
    + `-> interpolated ${qaH.interpolated}, still missing ${qaH.unfilled}`);
  console.log(`annual energy ${stats.annual_energy_twh} TWh; mean ${stats.mean_load_gw} GW; `
    + `peak hour ${stats.peak_hourly.gw} GW @ ${stats.peak_hourly.hour_beginning_ist}; peak 5-min ${stats.peak_5min.gw} GW @ ${stats.peak_5min.timestamp_ist}; `
    + `min hour ${stats.min_hourly.gw} GW @ ${stats.min_hourly.hour_beginning_ist}`);
  if (validation) {
    console.log(`PSP ${Y}: energy met ${validation.psp_energy_met_year_twh} TWh, max demand met ${validation.psp_max_demand_met_year.mw} MW on ${validation.psp_max_demand_met_year.date}`);
    console.log(`tracker/PSP daily energy ratio: ${JSON.stringify(validation.energy_ratio_tracker_over_psp_daily)}`);
  }
  console.log(`\nwrote ${csvPath}\nwrote ${qaPath}\nwrote ${sumPath}`);
  if (qaH.unfilled > 0) {
    console.log(`${qaH.unfilled} hour(s) are left blank (gaps longer than ${args.maxGapHours} h; see gap_runs in the summary JSON). `
      + 'The model fills them with the same hour a week earlier (server/model/profiles.ts).');
  }
}

main().catch((e) => { console.error(e.stack || String(e)); process.exit(1); });
