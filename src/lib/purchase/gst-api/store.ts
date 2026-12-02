// The GSTIN lookup with its memory, as India Compliance 14 kept it on the old site:
//   * get_gstin_info (utils/gstin_info.py): a search answered in the last archive_party_info_days (7)
//     days is used again (the old site read it back from its Integration Requests); else the provider
//     (client.ts: Appyflow) is asked and its answer, the portal's taxpayer record, kept;
//   * the GSTIN doctype (doctype/gstin/gstin.py): each search also leaves the GSTIN's status,
//     registration and cancellation dates; a party's form shows what is kept, a draft transaction
//     fetches it again when it is missing, not Active or Cancelled, or 30 days old;
//   * fetch_or_guess_gst_category (overrides/party.py): a save takes the GST Category from the lookup,
//     never failing for it.
// Both live in one table, purchase_gstins (scripts/0177), reached by raw SQL. UNTIL 0177 HAS RUN, or
// whenever the table cannot be read, nothing is kept, and only the lookups a person asks for are made
// (a GSTIN typed on the creation page, Refresh, Update Address): the automatic ones — a save's GST
// Category, a draft PO's status — are skipped rather than spend a credit on every save and pick. A
// lookup never breaks a form or a save for its memory. Server only.
import "server-only";
import { checkGstin } from "../gstin";
import { db } from "../server/db";
import { gstApiConfigured, gstServerDown, searchGstin } from "./client";
import { archiveFresh, GST_API_ENV, GstApiError, gstinInfoFromResult, statusRefreshRequired, statusRowFromResult, type GstinInfo, type GstinStatusRow } from "./rules";

interface StoredRow {
  gstin: string;
  status: string | null;
  registration_date: Date | null;
  cancelled_date: Date | null;
  is_blocked: boolean;
  last_updated_on: Date | null;
  info: unknown;
  info_fetched_at: Date | null;
}

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function toStatus(r: StoredRow): GstinStatusRow {
  return {
    gstin: r.gstin,
    status: r.status,
    registrationDate: ymd(r.registration_date),
    cancelledDate: ymd(r.cancelled_date),
    isBlocked: r.is_blocked,
    lastUpdatedOn: r.last_updated_on ? r.last_updated_on.toISOString() : null,
  };
}

let warned = false;
function unavailable(e: unknown) {
  if (warned) return;
  warned = true;
  // The table's absence (0177 not run) or a failed read; never anything of the request.
  console.warn(`purchase_gstins unavailable, GSTIN lookups are not kept: ${e instanceof Error ? e.message.split("\n")[0] : "unknown error"}`);
}

/** The kept row of a GSTIN, or null; `available` false when the table cannot be read (0177 not run). Reads only. */
async function stored(gstin: string): Promise<{ row: StoredRow | null; available: boolean }> {
  try {
    const rows = await db.$queryRaw<StoredRow[]>`
      SELECT gstin, status, registration_date, cancelled_date, is_blocked, last_updated_on, info, info_fetched_at
      FROM purchase_gstins WHERE gstin = ${gstin} LIMIT 1`;
    return { row: rows[0] ?? null, available: true };
  } catch (e) {
    unavailable(e);
    return { row: null, available: false };
  }
}

/** A lookup inside a save waits at most this long, then the save guesses as before. */
const AUTOMATIC_TIMEOUT_MS = 8_000;

/** A search's answer kept: the lookup (for 7 days) and the status row (create_or_update_gstin_status). */
async function keep(gstin: string, result: Record<string, unknown>, now: Date): Promise<GstinStatusRow> {
  const s = statusRowFromResult(result, gstin, now);
  try {
    await db.$executeRaw`
      INSERT INTO purchase_gstins (gstin, status, registration_date, cancelled_date, is_blocked, last_updated_on, info, info_fetched_at, created_at, updated_at)
      VALUES (${gstin}, ${s.status}, ${s.registrationDate}::date, ${s.cancelledDate}::date, ${s.isBlocked}, ${now}, ${JSON.stringify(result)}::jsonb, ${now}, ${now}, ${now})
      ON CONFLICT (gstin) DO UPDATE SET
        status = EXCLUDED.status, registration_date = EXCLUDED.registration_date, cancelled_date = EXCLUDED.cancelled_date,
        is_blocked = EXCLUDED.is_blocked, last_updated_on = EXCLUDED.last_updated_on,
        info = EXCLUDED.info, info_fetched_at = EXCLUDED.info_fetched_at, updated_at = EXCLUDED.updated_at`;
  } catch (e) {
    unavailable(e);
  }
  return { ...s, gstin };
}

/** The GSTIN, checked as validate_gstin checks it; a GstApiError with its message when it fails. */
function checked(raw: string): string {
  const c = checkGstin(raw, "GSTIN");
  if ("problem" in c) throw new GstApiError(c.problem);
  if (!c.gstin) throw new GstApiError("Enter a GSTIN first.");
  return c.gstin;
}

/**
 * get_gstin_info(gstin, throw_error): the party's details from its GSTIN. With throwError false a
 * failure answers {} (the save's use); with it true the failure's message is thrown (the forms').
 * Not set up: throws the "not set up" message, or answers {}.
 */
export async function lookupGstinInfo(raw: string, opts: { throwError: boolean; now?: Date; automatic?: boolean }): Promise<GstinInfo> {
  const now = opts.now ?? new Date();
  try {
    const gstin = checked(raw);
    const { row: kept, available } = await stored(gstin);
    if (kept?.info && archiveFresh(kept.info_fetched_at, now)) return gstinInfoFromResult(kept.info);
    if (!gstApiConfigured()) {
      if (opts.throwError) throw new GstApiError(GST_NOT_SET_UP_SHORT);
      return {};
    }
    if (gstServerDown(now.getTime())) return {};
    // Nothing could be kept: an automatic lookup would spend a credit on every save.
    if (opts.automatic && !available) return {};
    const result = await searchGstin(gstin, opts.automatic ? { timeoutMs: AUTOMATIC_TIMEOUT_MS } : {});
    await keep(gstin, result, now);
    return gstinInfoFromResult(result);
  } catch (e) {
    if (opts.throwError) throw e instanceof GstApiError ? e : new GstApiError("Could not fetch the GSTIN's details. Try again.");
    return {};
  }
}

/** What the "not set up" refusal says when a form asks anyway (the forms say the longer line themselves). */
const GST_NOT_SET_UP_SHORT = `The GST lookup is not set up yet (${GST_API_ENV}).`;

/** The kept status of a GSTIN (a party's form), or null ("Not Available"). Reads only. */
export async function readGstinStatus(raw: string | null | undefined): Promise<GstinStatusRow | null> {
  const c = checkGstin(raw, "GSTIN");
  if (!("gstin" in c) || !c.gstin) return null;
  const { row } = await stored(c.gstin);
  return row ? toStatus(row) : null;
}

/**
 * get_gstin_status(gstin, transaction_date, docstatus, force_update): the kept status, fetched again
 * first when forced (the refresh button: failures thrown) or when a draft transaction needs it
 * (is_status_refresh_required: failures answered with what is kept).
 */
export async function gstinStatus(raw: string, opts: { transactionDate?: string | null; docstatus?: number; force?: boolean; now?: Date }): Promise<GstinStatusRow | null> {
  const now = opts.now ?? new Date();
  const gstin = checked(raw);
  const { row: kept, available } = await stored(gstin);
  const row = kept ? toStatus(kept) : null;
  if (opts.force) {
    if (!gstApiConfigured()) throw new GstApiError(GST_NOT_SET_UP_SHORT);
    return keep(gstin, await searchGstin(gstin), now);
  }
  if (!statusRefreshRequired(row, now, { apiEnabled: gstApiConfigured(), transactionDate: opts.transactionDate, docstatus: opts.docstatus })) return row;
  // A draft's refresh is automatic: not without a place to keep it (every pick would spend a credit).
  if (gstServerDown(now.getTime()) || !available) return row;
  try {
    return await keep(gstin, await searchGstin(gstin, { timeoutMs: AUTOMATIC_TIMEOUT_MS }), now);
  } catch {
    return row;
  }
}

/**
 * fetch_or_guess_gst_category's fetch: the GST Category the lookup gives a party's or address's GSTIN
 * on save, or null (not set up, nothing found, any failure: the save then guesses, as before).
 */
export async function lookedUpGstCategory(gstin: string | null | undefined): Promise<string | null> {
  if (!gstin || !gstApiConfigured()) return null;
  const info = await lookupGstinInfo(gstin, { throwError: false, automatic: true });
  return info.gst_category || null;
}
