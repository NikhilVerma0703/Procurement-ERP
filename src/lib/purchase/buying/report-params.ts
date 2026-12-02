// The Buying reports' filters from the address (the old report's filter bar; each change reloads the page). Pure.

/** One value of a query parameter, trimmed, at most 140 characters, or null. */
export const one = (v: string | string[] | undefined): string | null => (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 140) || null;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A date parameter, or the default. */
export const dateParam = (v: string | string[] | undefined, fallback: string): string => {
  const s = one(v);
  return s && DATE.test(s) ? s : fallback;
};
/** A date parameter, or null. */
export const optionalDate = (v: string | string[] | undefined): string | null => {
  const s = one(v);
  return s && DATE.test(s) ? s : null;
};
/** One of the choices, or the first (the old filter's default). */
export function choice<T extends string>(v: string | string[] | undefined, options: readonly T[], fallback: T = options[0]): T {
  const s = one(v);
  return (options as readonly string[]).includes(s ?? "") ? (s as T) : fallback;
}
/** frappe.datetime.add_months(today, n). */
export function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
/** frappe.datetime.month_start / month_end. */
export const monthStart = (date: string) => `${date.slice(0, 8)}01`;
export function monthEnd(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
/** A MultiSelectList's values (comma separated in the address), each one of the choices. */
export function multi<T extends string>(v: string | string[] | undefined, options: readonly T[]): T[] {
  const s = one(v);
  if (!s) return [];
  return s.split(",").map((x) => x.trim()).filter((x): x is T => (options as readonly string[]).includes(x));
}
/** "dd-mm-yyyy", the old site's date format, or "". */
export const dmy = (d: string | null | undefined): string => (d && DATE.test(d.slice(0, 10)) ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : "");
