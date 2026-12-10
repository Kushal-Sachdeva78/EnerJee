// Dates and labels for the modelled hours. Timestamps are local solar time written without a zone
// ("YYYY-MM-DDTHH:MM"), so they are read as UTC to keep the hour as written.

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const dateOf = (ts: string) => new Date(`${ts}:00Z`);
export const dayName = (ts: string) => DAYS[dateOf(ts).getUTCDay()] ?? "";
export const shortDay = (ts: string) => dayName(ts).slice(0, 3);
export const clockOf = (ts: string) => ts.slice(11, 16);

const dayMonthFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const dayFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", timeZone: "UTC" });
const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" });

export const dayMonth = (ts: string) => dayMonthFmt.format(dateOf(ts));
export const dayOfMonth = (ts: string) => dayFmt.format(dateOf(ts));

/** "9 to 15 January <year>", or "28 February to 6 March <year>" across a month end; the year comes from the data. */
export function weekSpan(first: string, last: string, year: number) {
  const a = dateOf(first), b = dateOf(last);
  const sameMonth = a.getUTCMonth() === b.getUTCMonth();
  return sameMonth
    ? `${dayFmt.format(a)} to ${dayFmt.format(b)} ${monthFmt.format(b)} ${year}`
    : `${dayMonthFmt.format(a)} to ${dayMonthFmt.format(b)} ${year}`;
}

/** The season name from a week label such as "Winter (9-15 Jan)". */
export const weekName = (label: string) => label.split(" (")[0];

/** "A, B and C". */
export function joinWords<T>(items: T[], comma: T, and: T): T[] {
  const out: T[] = [];
  items.forEach((it, i) => {
    if (i > 0) out.push(i === items.length - 1 ? and : comma);
    out.push(it);
  });
  return out;
}
