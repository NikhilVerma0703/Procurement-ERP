// What the GSTIN and PAN fields show under them, as India Compliance 14's forms did: the field's own
// check as soon as the GSTIN is complete (party.js validate_gstin), its status line ("Status: Active ·
// updated 3 days ago", get_gstin_status_desc) with its refresh (set_gstin_refresh_btn), and on the
// Supplier Creation page quick_entry.js's "Autofill party information by entering their GSTIN" — or,
// without the key, that the lookup is not set up. The status sits beside the form's values under keys
// the save never reads (GST_KEYS). Pure, client-safe.
import type { FieldNote, Row, Values } from "../masters/spec";
import { GST_API_NOT_SET_UP, GSTIN_AUTOFILL_DESCRIPTION, gstinFieldProblem, panFieldProblem, prettyAgo, statusTone, type GstinAddress, type GstinStatusRow } from "./rules";

/** The keys a GSTIN form keeps beside its fields (cleanValues drops them: never saved). */
export const GST_KEYS = {
  /** Is the lookup set up (APPYFLOW_GST_KEY_SECRET)? Set by the page. */
  api: "_gst_api",
  status: "_gstin_status",
  updated: "_gstin_updated",
  /** Bumped by the status line's Refresh (the trigger fetches the status again). */
  refresh: "_gstin_refresh",
  /** The GSTIN's addresses from the lookup, permanent first (rows). */
  addresses: "_gstin_addresses",
  /** Bumped by an Address's "Update Address" (the trigger fills it from its GSTIN). */
  fill: "_gstin_fill",
} as const;

const s = (x: unknown) => (typeof x === "string" ? x : "");

/** The status values a kept row (or none) gives the form. */
export function statusValues(row: Pick<GstinStatusRow, "status" | "lastUpdatedOn"> | null): Values {
  return { [GST_KEYS.status]: row?.status ?? null, [GST_KEYS.updated]: row?.lastUpdatedOn ?? null };
}

/** The GSTIN's addresses as rows the form keeps. */
export const addressRows = (all: GstinAddress[] | undefined): Row[] => (all ?? []).map((a, i) => ({ _key: `gstin-address-${i}`, ...a }));

/** How one of the GSTIN's addresses reads in the pick list (short of a Select's 140 characters). */
export const addressLabel = (a: Pick<GstinAddress, "pincode" | "address_line1" | "city">, i: number) => {
  const cut = (x: string, n: number) => (x.length > n ? `${x.slice(0, n - 1)}…` : x);
  return `${i + 1}. ${[a.pincode, cut(a.address_line1, 70), cut(a.city, 30)].filter(Boolean).join(" · ")}`;
};

export function keptAddresses(v: Values): GstinAddress[] {
  const rows = v[GST_KEYS.addresses];
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => ({ address_line1: s(r.address_line1), address_line2: s(r.address_line2), city: s(r.city), state: s(r.state), pincode: s(r.pincode), country: s(r.country) || "India" }));
}

/**
 * The GSTIN field's lines. `autofill`: the Supplier Creation page (the hint, no refresh); else a
 * full form (Supplier, Address), whose status line offers Refresh when the lookup is set up.
 */
export function gstinNotes(v: Values, opts: { autofill: boolean; now?: Date }): FieldNote[] {
  const api = v[GST_KEYS.api] === true;
  const gstin = s(v.gstin).trim();
  const problem = gstinFieldProblem(gstin);
  if (problem) return [{ text: problem, tone: "error" }];
  const out: FieldNote[] = [];
  if (gstin.length === 15) {
    const status = s(v[GST_KEYS.status]) || "Not Available";
    const updated = prettyAgo(s(v[GST_KEYS.updated]) || null, opts.now ?? new Date());
    out.push({
      text: `Status: ${status}`,
      tone: statusTone(status),
      aside: updated ? `updated ${updated}` : undefined,
      action: api && !opts.autofill ? { label: "Refresh", field: GST_KEYS.refresh, value: (Number(v[GST_KEYS.refresh]) || 0) + 1 } : undefined,
    });
  } else if (opts.autofill && api) {
    out.push({ text: GSTIN_AUTOFILL_DESCRIPTION, tone: "muted" });
  }
  if (!api && (opts.autofill || gstin)) out.push({ text: GST_API_NOT_SET_UP, tone: "muted" });
  return out;
}

/** The PAN field's check as it is typed (party.js validate_pan). */
export function panNotes(v: Values): FieldNote[] {
  const p = panFieldProblem(v.pan);
  return p ? [{ text: p, tone: "error" }] : [];
}
