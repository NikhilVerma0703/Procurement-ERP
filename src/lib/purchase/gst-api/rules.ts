// The GSTIN lookup's rules, without the network, as India Compliance 14 had them on the old site
// (india_compliance 14.34.6). The answer is the GST portal's taxpayer record, whichever provider fetched it
// (Appyflow is wired in, client.ts; India Compliance's own API is the other, india-compliance.ts). Here:
// that record turned into the party's details
// (gst_india/utils/gstin_info.py _get_gstin_info, _get_address, _extract_address_lines), the API's
// India Compliance API's error messages (api_classes/base.py BaseAPI, public.py PublicAPI; used by its
// provider only), the GSTIN doctype's status row
// (doctype/gstin/gstin.py) with when it is fetched again, and the messages the forms showed
// (public/js/utils.js get_gstin_status_desc, public/js/transaction.js validate_gstin_status). The
// fetch itself is the provider's (server only); the cache is store.ts. Pure, client-safe.
import { checkGstin, gstinCheckDigitOk, guessGstCategory } from "../gstin";
import { titlecase } from "./titlecase";

/** The old site's GST Settings (tabSingles, 30-11-2026): archive_party_info_days and gstin_status_refresh_interval. */
export const ARCHIVE_PARTY_INFO_DAYS = 7;
export const GSTIN_STATUS_REFRESH_DAYS = 30;

/** Where an admin turns the lookup on (no key: the forms validate the GSTIN and fetch nothing). */
/** The provider in use's key (appyflow.ts APPYFLOW_ENV; restated here, as this file is client-safe). */
export const GST_API_ENV = "APPYFLOW_GST_KEY_SECRET";
export const GST_API_NOT_SET_UP = `The GST lookup is not set up yet, so a GSTIN is checked but nothing is fetched for it. An admin sets ${GST_API_ENV} in Vercel (Production) to the company's Appyflow API key.`;
/** quick_entry.js get_gstin_description, with the API enabled. */
export const GSTIN_AUTOFILL_DESCRIPTION = "Autofill party information by entering their GSTIN";
/** quick_entry.js, the Primary Address Details section's description with the API enabled. */
export const ADDRESS_AUTOFILL_DESCRIPTION = "When you enter a GSTIN, the permanent address linked to it is autofilled. Change the Postal Code to autofill other addresses.";

// The answer --------------------------------------------------------------------------------------

export interface GstinAddress {
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
}

/** get_gstin_info's answer. An empty object when nothing could be fetched (throw_error off). */
export interface GstinInfo {
  gstin?: string;
  business_name?: string;
  gst_category?: string;
  status?: string;
  all_addresses?: GstinAddress[];
  permanent_address?: GstinAddress;
}

/** gstin_info.py GST_CATEGORIES: the portal's taxpayer type (dty) → GST Category. */
const GST_CATEGORIES: Record<string, string> = {
  Regular: "Registered Regular",
  "Input Service Distributor (ISD)": "Registered Regular",
  Composition: "Registered Composition",
  "Tax Deductor": "Tax Deductor",
  "Tax Collector (Electronic Commerce Operator)": "Tax Collector",
  "SEZ Unit": "SEZ",
  "SEZ Developer": "SEZ",
  "United Nation Body": "UIN Holders",
  "Consulate or Embassy of Foreign Country": "UIN Holders",
  URP: "Unregistered",
};

// The order of the keys matters (KEYS_TO_SANITIZE): a later key repeating an earlier one's value is dropped.
const KEYS_TO_SANITIZE = ["dst", "stcd", "pncd", "bno", "flno", "bnm", "st", "loc", "city"] as const;
const KEYS_TO_FILTER_DUPLICATES = new Set(["dst", "bnm", "st", "loc", "city"]);
/** Python's str.strip(whitespace + ","). */
const stripChars = (s: string) => s.replace(/^[\s,]+|[\s,]+$/g, "");

type Raw = Record<string, unknown>;
const text = (x: unknown) => (typeof x === "string" ? x : x === null || x === undefined ? "" : String(x));
const obj = (x: unknown): Raw => (x && typeof x === "object" && !Array.isArray(x) ? (x as Raw) : {});

/** _extract_address_lines: the portal's address parts merged and divided into exactly two lines. */
export function extractAddressLines(address: Raw): [string, string] {
  const a: Record<string, string> = {};
  const seen = new Set<string>();
  for (const key of KEYS_TO_SANITIZE) {
    const value = stripChars(text(address[key]));
    if (!KEYS_TO_FILTER_DUPLICATES.has(key)) {
      a[key] = value;
      continue;
    }
    if (!seen.has(value)) {
      a[key] = value;
      seen.add(value);
      continue;
    }
    a[key] = "";
  }
  let line1 = (["bno", "flno", "bnm"] as const).filter((k) => a[k]).map((k) => titlecase(a[k])).join(", ");
  let line2 = (["loc", "city"] as const).filter((k) => a[k]).map((k) => titlecase(a[k])).join(", ");
  const st = a.st;
  if (!st) return [line1, line2];
  const street = titlecase(st);
  if (line1.length > line2.length) line2 = `${street}, ${line2}`;
  else line1 = `${line1}, ${street}`;
  return [line1, line2];
}

/** _get_address: one of the portal's addresses ({ addr, ntr }) as an Address's fields. */
export function addressOf(entry: unknown): GstinAddress {
  const address = obj(obj(entry).addr);
  const [address_line1, address_line2] = extractAddressLines(address);
  return {
    address_line1,
    address_line2,
    city: titlecase(stripChars(text(address.dst))),
    state: titlecase(stripChars(text(address.stcd))),
    pincode: stripChars(text(address.pncd)),
    country: "India",
  };
}

/** _get_gstin_info's transform of the public search's result. */
export function gstinInfoFromResult(result: unknown): GstinInfo {
  const r = obj(result);
  const ctb = text(r.ctb);
  const businessName = ["Proprietorship", "Hindu Undivided Family"].includes(ctb) ? r.tradeNam : r.lgnm;
  const info: GstinInfo = {
    gstin: text(r.gstin),
    business_name: titlecase(text(businessName)),
    gst_category: GST_CATEGORIES[text(r.dty)] ?? "",
    status: text(r.sts),
  };
  const permanent = r.pradr;
  if (permanent && typeof permanent === "object") {
    // The permanent address is first.
    const additional = Array.isArray(r.adadr) ? r.adadr : [];
    info.all_addresses = [permanent, ...additional].map(addressOf);
    info.permanent_address = info.all_addresses[0];
  }
  return info;
}

/** The address picked from the GSTIN's addresses by its postal code (quick_entry.js autofill_address). */
export function addressByPincode(info: GstinInfo, pincode: string | null | undefined): GstinAddress | null {
  const pin = String(pincode ?? "").trim();
  if (pin.length !== 6 || !info.all_addresses) return null;
  return info.all_addresses.find((a) => a.pincode === pin) ?? null;
}

// The API's errors ----------------------------------------------------------------------------------

/** india_compliance/exceptions.py. */
export const GSP_SERVER_DOWN = "GSP/GST server is down";
export const GATEWAY_TIMEOUT = "The server took too long to respond";

/** A failed lookup: its message, and whether the GST server itself is down (the old site then left it alone a minute). */
export class GstApiError extends Error {
  constructor(
    message: string,
    readonly serverDown = false,
  ) {
    super(message);
    this.name = "GstApiError";
  }
}

/** BaseAPI.handle_http_code: the HTTP codes India Compliance answered with its own message. */
export function httpCodeError(status: number, json: Raw | null): GstApiError | null {
  if (status === 401 || (status === 403 && json && json.error === "access_denied")) {
    return new GstApiError("Error establishing connection to GSP. Please contact India Compliance API support at api-support@indiacompliance.app.");
  }
  if (status === 429) return new GstApiError("Your India Compliance API credits have exhausted");
  if (status === 403) return new GstApiError("Your India Compliance API key is invalid");
  if (status === 504) return new GstApiError(GATEWAY_TIMEOUT, true);
  return null;
}

/** requests' raise_for_status() message, for any other failing code. */
export function httpStatusMessage(status: number, statusText: string, url: string): string {
  const kind = status < 500 ? "Client Error" : "Server Error";
  return `${status} ${kind}: ${statusText} for url: ${url}`;
}

/** PublicAPI.IGNORED_ERROR_CODES: no record found, answered as status "Invalid". */
const IGNORED_ERROR_CODES = new Set(["RET13510", "FO8000"]);
const SERVER_ERRORS = ["GSPGSTDOWN", "GSPERR300", "Connection reset", "No route to host"];

/**
 * BaseAPI.handle_error_response with PublicAPI.is_ignored_error, for one search: the answer to use,
 * or the error. FO8000 (no such GSTIN) is not an error: its answer reads status "Invalid".
 */
export function searchAnswer(json: Raw, gstin: string): { result: Raw } | { error: GstApiError } {
  let success: unknown = json.success ?? true;
  if (typeof success === "string") success = ["1", "true", "yes", "y", "on"].includes(success.trim().toLowerCase());
  if (!success) {
    const message = text(json.message);
    if (SERVER_ERRORS.some((e) => message.includes(e))) return { error: new GstApiError(GSP_SERVER_DOWN, true) };
    const code = text(json.errorCode).trim();
    if (IGNORED_ERROR_CODES.has(code)) {
      // is_ignored_error marks the answer itself; get() then returns the whole answer (it has no result).
      const marked = code === "FO8000" ? { ...json, sts: "Invalid", gstin } : json;
      return { result: obj(marked.result ?? marked) };
    }
    return { error: new GstApiError(message || JSON.stringify(json, null, 4)) };
  }
  return { result: obj(json.result ?? json) };
}

// The GSTIN doctype (status) -------------------------------------------------------------------------

/** gstin.py GSTIN_STATUS: the portal's codes, saved by name. */
const GSTIN_STATUS: Record<string, string> = { ACT: "Active", CNL: "Cancelled", INA: "Inactive", PRO: "Provisional", SUS: "Suspended" };

/** One GSTIN's status as the old site's GSTIN doctype kept it. Dates are yyyy-mm-dd; lastUpdatedOn ISO. */
export interface GstinStatusRow {
  gstin: string;
  status: string | null;
  registrationDate: string | null;
  cancelledDate: string | null;
  isBlocked: boolean;
  lastUpdatedOn: string | null;
}

/** frappe.utils.parse_datetime(day_first=True, throw=False) for the portal's dd/mm/yyyy dates. */
export function parseDayFirst(raw: unknown): string | null {
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text(raw).trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** get_formatted_response_for_status, then GSTIN.before_save: the status row a search leaves. */
export function statusRowFromResult(result: unknown, gstin: string, now: Date): GstinStatusRow {
  const r = obj(result);
  const status = text(r.sts) || null;
  const registrationDate = parseDayFirst(r.rgdt);
  const named = status ? (GSTIN_STATUS[status] ?? status) : null;
  let cancelledDate = parseDayFirst(r.cxdt);
  if (!cancelledDate && named === "Cancelled") cancelledDate = registrationDate;
  return { gstin: text(r.gstin) || gstin, status: named, registrationDate, cancelledDate, isBlocked: false, lastUpdatedOn: now.toISOString() };
}

const DAY = 86_400_000;
/** frappe.utils.date_diff(later, earlier): whole days between the two dates. */
const dateDiff = (later: Date, earlier: Date) => Math.floor((Date.UTC(later.getUTCFullYear(), later.getUTCMonth(), later.getUTCDate()) - Date.UTC(earlier.getUTCFullYear(), earlier.getUTCMonth(), earlier.getUTCDate())) / DAY);

/** get_archived_gstin_info: a lookup kept from the last archive_party_info_days days is used again. */
export function archiveFresh(fetchedAt: Date | string | null | undefined, now: Date, days = ARCHIVE_PARTY_INFO_DAYS): boolean {
  if (!fetchedAt) return false;
  const at = new Date(fetchedAt);
  return !Number.isNaN(at.getTime()) && now.getTime() - at.getTime() < days * DAY;
}

/**
 * gstin.py is_status_refresh_required: only for a draft transaction with a date (a party's own form
 * never fetches; it shows what is kept), with the API on: no row, a status other than Active or
 * Cancelled, or a row gstin_status_refresh_interval days old.
 */
export function statusRefreshRequired(row: Pick<GstinStatusRow, "status" | "lastUpdatedOn"> | null, now: Date, ctx: { apiEnabled: boolean; transactionDate?: string | null; docstatus?: number }): boolean {
  if (!ctx.apiEnabled || (ctx.docstatus ?? 0) > 0 || !ctx.transactionDate) return false;
  if (!row) return true;
  if (row.status !== "Active" && row.status !== "Cancelled") return true;
  if (!row.lastUpdatedOn) return true;
  return dateDiff(now, new Date(row.lastUpdatedOn)) >= GSTIN_STATUS_REFRESH_DAYS;
}

// What the forms show ---------------------------------------------------------------------------------

export type StatusTone = "green" | "red" | "gray" | "orange";

/** get_gstin_status_desc: "Status: Active", green, red for Cancelled, grey Not Available, else orange. */
export function statusTone(status: string): StatusTone {
  return status === "Active" ? "green" : status === "Cancelled" ? "red" : status === "Not Available" ? "gray" : "orange";
}

/** frappe.datetime.prettyDate, as the status line's "updated …". */
export function prettyAgo(iso: string | null | undefined, now: Date): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const secs = Math.max(0, Math.floor((now.getTime() - at.getTime()) / 1000));
  const days = Math.floor(secs / 86400);
  if (days < 1) {
    if (secs < 60) return "just now";
    if (secs < 120) return "1 minute ago";
    if (secs < 3600) return `${Math.floor(secs / 60)} minutes ago`;
    if (secs < 7200) return "1 hour ago";
    return `${Math.floor(secs / 3600)} hours ago`;
  }
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 31) return `${Math.ceil(days / 7)} weeks ago`;
  if (days < 365) return `${Math.ceil(days / 30)} months ago`;
  return "more than 1 year ago";
}

/** frappe.datetime.str_to_user for the site's dd-mm-yyyy. */
const userDate = (iso: string | null) => (iso ? iso.split("-").reverse().join("-") : "");

/** constants GSTIN_FORMATS, every category (regex_constants.js GSTIN_REGEX). */
const GSTIN_REGEX = new RegExp(
  [
    "^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}[Z1-9ABD-J]{1}[0-9A-Z]{1}$",
    "^[0-9]{2}[A-Z]{4}[0-9]{5}[A-Z]{1}[0-9]{1}[Z]{1}[0-9]{1}$",
    "^[0-9]{4}[A-Z]{3}[0-9]{5}[N][R][0-9A-Z]{1}$",
    "^[9][9][0-9]{2}[A-Z]{3}[0-9]{5}[O][S][0-9A-Z]{1}$",
    "^[0-9]{4}[A-Z]{3}[0-9]{5}[UO]{1}[N][A-Z0-9]{1}$",
    "^[0-9]{2}[A-Z]{4}[A-Z0-9]{1}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}[D][0-9A-Z]$",
    "^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}[C]{1}[0-9A-Z]{1}$",
  ].join("|"),
);

/**
 * The GSTIN field's own check as it is typed (party.js validate_gstin, india_compliance.validate_gstin):
 * nothing until it is complete; then the save's check-digit message (gst_india/utils validate_gstin),
 * else "Invalid GSTIN" for a GSTIN of no known format. The save still refuses all of these.
 */
export function gstinFieldProblem(raw: unknown): string | null {
  const gstin = text(raw).trim().toUpperCase();
  if (gstin.length < 15) return null;
  if (gstin.length > 15) return "GSTIN/UIN should be 15 characters long";
  const c = checkGstin(gstin, "GSTIN");
  if ("problem" in c) return c.problem;
  if (!GSTIN_REGEX.test(gstin) || !gstinCheckDigitOk(gstin)) return "Invalid GSTIN";
  return null;
}

/**
 * india_compliance.guess_gst_category, the forms' own guess (utils.js): unlike the save's
 * (gstin.ts guessGstCategory), it does not keep a registered party's current category.
 */
export function guessGstCategoryClient(gstin: string, country: string | null): string {
  return guessGstCategory(gstin, country, null);
}

/** A complete GSTIN that passes the field's check (worth a lookup). */
export const gstinLookupable = (raw: unknown) => {
  const g = text(raw).trim().toUpperCase();
  return g.length === 15 && gstinFieldProblem(g) === null ? g : null;
};

/** party.js validate_pan, as the PAN is typed. */
export function panFieldProblem(raw: unknown): string | null {
  const pan = text(raw).trim().toUpperCase();
  if (pan.length < 10) return null;
  if (pan.length > 10) return "PAN should be 10 characters long";
  return /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(pan) ? null : "Invalid PAN format";
}

/** party.js set_party_type: the PAN's 4th character (the GSTIN's 6th) tells a firm or company from an individual. */
export function partyTypeFromPan(pan: string): string {
  return ({ F: "Partnership", C: "Company" } as Record<string, string>)[pan[3] ?? ""] ?? "Individual";
}

/**
 * transaction.js validate_gstin_status: what stops a draft transaction whose party GSTIN was not
 * registered, or was cancelled, on its date, or is neither Active nor Cancelled. Nothing without a
 * kept status (the old form's "Not Available"), or with no date. A row without a registration date
 * gets the server's own message (gstin.py validate_gstin_status), not a sentence with a blank date.
 */
export function transactionGstinProblem(
  row: Pick<GstinStatusRow, "gstin" | "status" | "registrationDate" | "cancelledDate"> | null,
  transactionDate: string | null | undefined,
  labels: { gstin: string; date: string } = { gstin: "Supplier GSTIN", date: "Date" },
): { title: string; message: string } | null {
  if (!row || !row.status || !transactionDate) return null;
  if (!row.registrationDate) {
    return { title: "Invalid Party GSTIN", message: `Registration date not found for party GSTIN ${row.gstin}. Please make sure GSTIN is registered.` };
  }
  if (transactionDate < row.registrationDate) {
    const d = userDate(row.registrationDate);
    return { title: "Invalid Party GSTIN", message: `${labels.gstin} is Registered on ${d}. Please make sure that the ${labels.date} is on or after ${d}` };
  }
  if (row.status === "Cancelled" && row.cancelledDate && transactionDate >= row.cancelledDate) {
    const d = userDate(row.cancelledDate);
    return { title: "Invalid Party GSTIN", message: `${labels.gstin} is Cancelled from ${d}. Please make sure that the ${labels.date} is before ${d}` };
  }
  if (row.status !== "Active" && row.status !== "Cancelled") {
    return { title: "Invalid GSTIN Status", message: `Status of ${labels.gstin} is ${row.status}` };
  }
  return null;
}
