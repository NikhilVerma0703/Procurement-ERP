// The PO Tracking Register sync: ERP → Google Sheet, one way (docs/17-google-sheet-register.md).
//
// Owner decision (18-12-2026; active POs only, latest first, 22-12-2026): every active Purchase
// Order has one row in a Google Sheet in the Drive of procurement@pacific-surfaces.com; the ERP
// refreshes its columns, the Procurement Manager keeps Payment Status and Pending Amount by
// hand, Finance/Accounts keep Invoice Receipt Status (23-12-2026), and nothing typed in the sheet ever comes back into the ERP.
//
// A run: read the active POs (source.ts) → read the sheet (headings, rows) → planSync() decides
// → take out and insert rows, write only the cells that differ → write the status line → check
// no one re-sorted the sheet mid-write (else run again). Runs never overlap: a lease
// in purchase_settings, across the dev server, the watcher and (later) a cron; a sync asked
// for while one runs makes that one run once more when it ends, so a PO approved mid-sync is
// still in the sheet within seconds. The outcome of every run is kept in purchase_settings
// for the status page (/purchase/orders/google-sheet).
//
// The 2-minute job (onlyIfChanged) reads one small row while no PO has changed and only renews the
// "last synced" line; it works through every PO when one has changed, and once an hour (which also
// puts right an ERP cell someone typed over). Server only.
import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "../server/db";
import {
  COLUMN_TAG,
  FIRST_DATA_ROW,
  HEADER_ROW,
  MANUAL_KEYS,
  REGISTER_COLUMNS,
  REGISTER_SHEET_ID,
  REGISTER_TAB,
  STATUS_ROW,
  TRACKED_KEYS,
  columnLetter,
  quoteTab,
  type ColumnKey,
} from "./columns";
import { googleConfigured, googleFetch, GoogleSheetError, loadToken } from "./google";
import { newSpreadsheetBody, rebuildRequests, rowRequests, setupRequests, setupValues } from "./layout";
import { columnMap, planSync, RegisterLayoutError, writeRanges, type ColumnTags, type ManualValues, type SyncCounts } from "./plan";
import { isEdited, marksFromCell } from "./marks";
import type { CellValue } from "./rows";
import { loadOrders, ordersFingerprint, type SourceKind } from "./source";

const API = "https://sheets.googleapis.com/v4/spreadsheets";
export const STATE_KEY = "gsheet.poRegister";
const LOCK_KEY = "gsheet.poRegister.lock";
/** A run that dies keeps the lease no longer than this. */
const LEASE_MS = 4 * 60_000;
const MAX_PASSES = 4;
/** Every PO is read in full at least this often; in between only those saved since the last sync. */
const FULL_EVERY_MS = 60 * 60_000;
/** While no PO changes, the sheet's "last synced" line is renewed this often. */
const LINE_EVERY_MS = 10 * 60_000;
/** A PO saved in a transaction that ended just after the last look carries an earlier time than that look. */
const OVERLAP_MS = 10 * 60_000;

export interface RunRecord {
  at: string;
  reason: string;
  ok: boolean;
  ms: number;
  counts?: SyncCounts;
  error?: string;
  errorKind?: string;
}

export interface RegisterState {
  spreadsheetId: string | null;
  spreadsheetUrl: string | null;
  account: string | null;
  createdAt: string | null;
  /** Where this sheet's POs come from (source.ts). */
  source: SourceKind;
  /** ordersFingerprint() at the last good sync. */
  seen: string | null;
  /** When every PO was last read in full. */
  fullAt: string | null;
  /** When the 2-minute job last renewed the line of a sheet it had nothing to do on. */
  checkedAt: string | null;
  /** What the manager had typed, by PO record id, from the start of a rebuild until its rows are back. */
  carried: Record<string, ManualValues> | null;
  lastOkAt: string | null;
  lastRun: RunRecord | null;
  /** The latest runs, newest first. */
  runs: RunRecord[];
}

const EMPTY_STATE: RegisterState = { spreadsheetId: null, spreadsheetUrl: null, account: null, createdAt: null, source: "erp", seen: null, fullAt: null, checkedAt: null, carried: null, lastOkAt: null, lastRun: null, runs: [] };

export async function readRegisterState(): Promise<RegisterState> {
  const row = await db.purchaseSetting.findUnique({ where: { key: STATE_KEY }, select: { value: true } });
  return { ...EMPTY_STATE, ...((row?.value as Partial<RegisterState> | null) ?? {}) };
}

async function writeState(patch: Partial<RegisterState>): Promise<RegisterState> {
  const next = { ...(await readRegisterState()), ...patch };
  const value = next as unknown as Prisma.InputJsonValue;
  await db.purchaseSetting.upsert({ where: { key: STATE_KEY }, create: { key: STATE_KEY, value, updatedBy: "gsheet sync" }, update: { value, updatedBy: "gsheet sync" } });
  return next;
}

async function recordRun(run: RunRecord, extra: Partial<RegisterState> = {}) {
  const s = await readRegisterState();
  await writeState({ ...extra, lastRun: run, runs: [run, ...s.runs].slice(0, 15), ...(run.ok ? { lastOkAt: run.at } : {}) });
}

// ---- the lease ----
//
// One row, key gsheet.poRegister.lock: { until, asks }. `until` is the lease; `asks` counts the
// syncs asked for while one ran. The runner notes `asks` when it takes or renews the lease and
// runs again when it has grown. A counter rather than a flag: every statement below changes the
// row from its newest version (jsonb_set on `value`), so an ask made at the same instant as a
// renewal is never lost. (A flag read and cleared in one statement was: Postgres hides a row the
// same statement has already updated from its locking read; found by the rolled-back check, 18-12-2026.)

const asksOf = (rows: { asks: number | null }[]) => (rows.length ? Number(rows[0]!.asks ?? 0) : null);

/** Takes the lease when it is free; answers the asks counter then, or null when another holds it. */
async function acquireLease(): Promise<number | null> {
  const until = new Date(Date.now() + LEASE_MS).toISOString();
  const rows = await db.$queryRaw<{ asks: number | null }[]>`
    INSERT INTO purchase_settings (key, value, updated_by, updated_at)
    VALUES (${LOCK_KEY}, jsonb_build_object('until', ${until}::text, 'asks', 0), 'gsheet sync', now())
    ON CONFLICT (key) DO UPDATE SET value = jsonb_set(purchase_settings.value, '{until}', to_jsonb(${until}::text)), updated_at = now()
    WHERE coalesce((purchase_settings.value->>'until')::timestamptz, 'epoch') < now()
    RETURNING coalesce((value->>'asks')::int, 0) AS asks`;
  return asksOf(rows);
}

/** Asks the running sync to run once more; false when none is running. */
async function askRerun(): Promise<boolean> {
  const n = await db.$executeRaw`
    UPDATE purchase_settings SET value = jsonb_set(value, '{asks}', to_jsonb(coalesce((value->>'asks')::int, 0) + 1)), updated_at = now()
    WHERE key = ${LOCK_KEY} AND coalesce((value->>'until')::timestamptz, 'epoch') >= now()`;
  return n > 0;
}

/** Renews the lease (or, with `release`, gives it up); answers the asks counter now. */
async function touchLease(release = false): Promise<number> {
  const until = release ? "1970-01-01T00:00:00.000Z" : new Date(Date.now() + LEASE_MS).toISOString();
  const rows = await db.$queryRaw<{ asks: number | null }[]>`
    UPDATE purchase_settings SET value = jsonb_set(value, '{until}', to_jsonb(${until}::text)), updated_at = now()
    WHERE key = ${LOCK_KEY}
    RETURNING coalesce((value->>'asks')::int, 0) AS asks`;
  return asksOf(rows) ?? 0;
}

// ---- the Google side ----

interface SheetProps {
  sheetId: number;
  title: string;
  gridProperties?: { rowCount?: number; columnCount?: number };
}
interface SpreadsheetMeta {
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheets: { properties: SheetProps; data?: { columnMetadata?: { developerMetadata?: { metadataKey?: string; metadataValue?: string }[] }[] }[] }[];
}

const metaUrl = (id: string) => `${API}/${encodeURIComponent(id)}?fields=spreadsheetId,spreadsheetUrl,sheets(properties(sheetId,title,gridProperties),data.columnMetadata.developerMetadata(metadataKey,metadataValue))`;

/** Where the register's tagged columns are now, whatever their headings say. */
function tagsOf(sheet: SpreadsheetMeta["sheets"][number] | undefined): ColumnTags {
  const out: ColumnTags = {};
  (sheet?.data?.[0]?.columnMetadata ?? []).forEach((c, i) => {
    for (const m of c.developerMetadata ?? []) if (m.metadataKey === COLUMN_TAG) out[m.metadataValue as ColumnKey] ??= i;
  });
  return out;
}

async function batchUpdate(id: string, requests: unknown[]) {
  if (requests.length) await googleFetch(`${API}/${encodeURIComponent(id)}:batchUpdate`, { method: "POST", body: { requests } });
}

async function writeValues(id: string, data: { range: string; values: CellValue[][] }[]) {
  // Sheets takes many ranges at once; very large first fills go in a few calls.
  for (let i = 0; i < data.length; i += 1500) {
    await googleFetch(`${API}/${encodeURIComponent(id)}/values:batchUpdate`, { method: "POST", body: { valueInputOption: "RAW", data: data.slice(i, i + 1500) } });
  }
}

async function readValues(id: string, ranges: string[]): Promise<unknown[][][]> {
  const q = new URLSearchParams({ valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "SERIAL_NUMBER", majorDimension: "ROWS" });
  for (const r of ranges) q.append("ranges", r);
  const res = await googleFetch<{ valueRanges?: { values?: unknown[][] }[] }>(`${API}/${encodeURIComponent(id)}/values:batchGet?${q.toString()}`);
  return ranges.map((_, i) => res.valueRanges?.[i]?.values ?? []);
}

async function createSpreadsheet(): Promise<SpreadsheetMeta> {
  const made = await googleFetch<SpreadsheetMeta>(API, { method: "POST", body: newSpreadsheetBody() });
  await batchUpdate(made.spreadsheetId, setupRequests());
  await writeValues(made.spreadsheetId, setupValues());
  return googleFetch<SpreadsheetMeta>(metaUrl(made.spreadsheetId));
}

const IST_MS = 330 * 60_000;
export function istStamp(d: Date): string {
  const t = new Date(d.getTime() + IST_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(t.getUTCDate())}-${p(t.getUTCMonth() + 1)}-${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())} IST`;
}

/** `takenAt`: when a snapshot was read from the live ERP; the line then gives that time, not the sync's. */
export function okStatusLine(at: Date, orders: number, takenAt: Date | null = null): string {
  const fresh = takenAt ? `Procurement ERP data as of ${istStamp(takenAt)}` : `Last synced from the Procurement ERP: ${istStamp(at)}`;
  return `${fresh}  ·  ${orders.toLocaleString("en-IN")} active purchase orders  ·  latest PO first`;
}

export function failedStatusLine(at: Date, message: string, lastOkAt: string | null): string {
  const since = lastOkAt ? ` The rows below are as of the last good sync, ${istStamp(new Date(lastOkAt))}.` : "";
  return `⚠ Sync failed at ${istStamp(at)}: ${message}${since}`;
}

/** The status line by the tab's id: the manager may have renamed the tab. */
const statusLineRequest = (text: string) => ({
  updateCells: {
    range: { sheetId: REGISTER_SHEET_ID, startRowIndex: STATUS_ROW - 1, endRowIndex: STATUS_ROW, startColumnIndex: 0, endColumnIndex: 1 },
    rows: [{ values: [{ userEnteredValue: { stringValue: text } }] }],
    fields: "userEnteredValue",
  },
});

// ---- one run ----

export interface SyncOutcome {
  ok: boolean;
  /** Another sync was running; it will run again to include this request. */
  queued?: boolean;
  /** No PO had changed: only the status line was renewed. */
  unchanged?: boolean;
  /** Google is not connected: nothing was attempted. */
  skipped?: boolean;
  counts?: SyncCounts;
  ms?: number;
  error?: string;
  spreadsheetUrl?: string | null;
}

export interface SyncOptions {
  /** Forget the current spreadsheet and make a fresh one (the old one stays in Drive). */
  newSheet?: boolean;
  /** Lay the register tab out afresh in the same spreadsheet, with everything the manager typed. */
  rebuild?: boolean;
  /** Where the sheet's POs come from, from now on. */
  source?: SourceKind;
  /** Let this sync mark any number of rows as gone, or change them (a person looked and says it is right). */
  allowRemovals?: boolean;
  /** The 2-minute job: nothing to do while no PO has changed, but for renewing the status line. */
  onlyIfChanged?: boolean;
  /** Read in full only the POs saved since the last good sync, when that was within the hour. */
  changedOnly?: boolean;
}

/**
 * Before a rebuild: what was typed by hand, by PO record id, cells of the ERP's columns included. Refused when a column of the manager's own holds anything:
 * the fresh tab would not have that column.
 */
async function typedValues(id: string, tab: SheetProps, tagged: ColumnTags, orders: { id: string; number: string }[]): Promise<Record<string, ManualValues>> {
  const lastCol = columnLetter(Math.max(tab.gridProperties?.columnCount ?? 0, REGISTER_COLUMNS.length) - 1);
  const [rows] = await readValues(id, [`${quoteTab(tab.title)}!A1:${lastCol}${tab.gridProperties?.rowCount ?? 1000}`]);
  const cols = columnMap(rows?.[HEADER_ROW - 1] ?? [], tagged);
  const known = new Set<number>(Object.values(cols));
  const byNumber = new Map(orders.map((o) => [o.number, o.id]));
  const out: Record<string, ManualValues> = {};
  const lost: string[] = [];
  const ids = new Set(orders.map((o) => o.id));
  for (const r of rows!.slice(HEADER_ROW)) {
    if (r.some((v, i) => !known.has(i) && v !== "" && v !== null && v !== undefined)) {
      throw new RegisterLayoutError("The sheet has a column of your own with values in it, which a rebuild would lose. Nothing was changed.");
    }
    const marks = marksFromCell(r[cols.syncState]);
    const typed: ManualValues = {};
    for (const key of MANUAL_KEYS) if ((r[cols[key]] ?? "") !== "") typed[key] = r[cols[key]] as CellValue;
    for (const key of TRACKED_KEYS) if (isEdited(r[cols[key]], marks[key])) typed[key] = (r[cols[key]] as CellValue) ?? "";
    const blank = Object.keys(typed).length === 0;
    const ref = String(r[cols.erpRef] ?? "");
    const number = String(r[cols.poNumber] ?? "");
    const po = ids.has(ref) ? ref : byNumber.get(number);
    // The row of a PO cancelled or deleted since is kept for good, and a rebuild has nothing to refill it from.
    if (po ? blank : blank && !ref && !number) continue;
    if (po) out[po] = typed;
    else lost.push(number || ref);
  }
  if (lost.length) throw new RegisterLayoutError(`Rows that must stay, or hold details entered by hand, would not be in the rebuilt sheet (${lost.slice(0, 5).join(", ")}). Nothing was changed.`);
  return out;
}

const within = (at: string | null, ms: number, now: Date) => !!at && now.getTime() - Date.parse(at) < ms;

/** Has the last sync, a good one, seen every PO as it is now, and all of them in full within the hour? */
const nothingNew = (state: RegisterState, seen: string, now: Date) => !!state.lastRun?.ok && state.seen === seen && within(state.fullAt, FULL_EVERY_MS, now);

/** From when on POs must be read in full again; null = all of them. */
function changedSince(state: RegisterState, now: Date): Date | null {
  const last = Date.parse(state.seen?.split("|")[1] ?? "");
  return state.lastRun?.ok && Number.isFinite(last) && within(state.fullAt, FULL_EVERY_MS, now) ? new Date(last - OVERLAP_MS) : null;
}

async function runOnce(reason: string, opts: SyncOptions): Promise<SyncOutcome & { recheck?: boolean }> {
  const started = new Date();
  const state = await readRegisterState();
  let spreadsheetId: string | null = opts.newSheet ? null : state.spreadsheetId;
  let registerTitle = REGISTER_TAB;
  let reachable = false;
  try {
    const source = opts.source ?? state.source;
    // Before the POs are read, so a PO saved meanwhile counts as a change next time.
    const { seen, takenAt } = await ordersFingerprint(source);
    if (opts.onlyIfChanged && state.spreadsheetId && state.lastRun?.counts && nothingNew(state, seen, started)) {
      await batchUpdate(state.spreadsheetId, [statusLineRequest(okStatusLine(started, state.lastRun.counts.erpOrders, takenAt))]);
      await writeState({ checkedAt: started.toISOString() });
      return { ok: true, unchanged: true, counts: state.lastRun.counts, ms: Date.now() - started.getTime(), spreadsheetUrl: state.spreadsheetUrl };
    }
    let since = opts.changedOnly && source === "erp" && state.source === "erp" && !opts.rebuild && !state.carried && spreadsheetId ? changedSince(state, started) : null;
    let orders = await loadOrders(source, since);
    if (!orders.active.length) throw new Error("The ERP gave no active Purchase Orders, so nothing was changed.");
    let carried = state.carried;

    let meta: SpreadsheetMeta;
    if (!spreadsheetId) {
      meta = await createSpreadsheet();
      spreadsheetId = meta.spreadsheetId;
      const token = await loadToken();
      await writeState({ spreadsheetId, spreadsheetUrl: meta.spreadsheetUrl, account: token?.account ?? null, createdAt: started.toISOString() });
    } else {
      meta = await googleFetch<SpreadsheetMeta>(metaUrl(spreadsheetId));
      if (opts.rebuild) {
        const old = meta.sheets.find((s) => s.properties.sheetId === REGISTER_SHEET_ID);
        // Kept in the database first: a rebuild cut short still gives them back at the next sync.
        carried = { ...(carried ?? {}), ...(old ? await typedValues(spreadsheetId, old.properties, tagsOf(old), orders.active) : {}) };
        await writeState({ carried });
        await batchUpdate(spreadsheetId, rebuildRequests(meta.sheets.map((s) => s.properties.sheetId)));
        await writeValues(spreadsheetId, setupValues());
        meta = await googleFetch<SpreadsheetMeta>(metaUrl(spreadsheetId));
      }
    }
    reachable = true;
    if (opts.source && opts.source !== state.source) await writeState({ source: opts.source });
    const register = meta.sheets.find((s) => s.properties.sheetId === REGISTER_SHEET_ID)?.properties;
    if (!register) throw new RegisterLayoutError(`The "${REGISTER_TAB}" tab was deleted from the spreadsheet. Run npm run gsheet:sync -- --rebuild to put it back.`);
    registerTitle = register.title;

    const rowCount = Math.max(register.gridProperties?.rowCount ?? FIRST_DATA_ROW, FIRST_DATA_ROW);
    const lastCol = columnLetter(Math.max(register.gridProperties?.columnCount ?? 0, REGISTER_COLUMNS.length) - 1);
    const reg = quoteTab(registerTitle);
    const [headerRows, rows] = await readValues(spreadsheetId, [`${reg}!A${HEADER_ROW}:${lastCol}${HEADER_ROW}`, `${reg}!A${FIRST_DATA_ROW}:${lastCol}${rowCount}`]);
    const planNow = () =>
      planSync({
        header: headerRows![0] ?? [],
        tagged: tagsOf(meta.sheets.find((s) => s.properties.sheetId === REGISTER_SHEET_ID)),
        rows: rows ?? [],
        erp: orders.active,
        cancelled: orders.cancelled,
        carried: carried ? new Map(Object.entries(carried)) : undefined,
        allowRemovals: opts.allowRemovals,
      });
    let plan = planNow();
    if (plan.needsValues) {
      // A PO unchanged since the last sync has no row here (someone deleted it): it takes every PO after all.
      since = null;
      orders = await loadOrders(source);
      plan = planNow();
    }

    const refCol = columnLetter(plan.columns.erpRef);
    const refsNow = async (upTo: number) => {
      const [refs] = await readValues(spreadsheetId!, [`${reg}!${refCol}${FIRST_DATA_ROW}:${refCol}${upTo}`]);
      return (i: number) => String(refs?.[i]?.[0] ?? "");
    };

    if (plan.removals.length || plan.inserts.length) {
      // Rows go by position: look once more that none has moved since they were read.
      const ref = await refsNow(rowCount);
      if ((rows ?? []).some((r, i) => String(r[plan.columns.erpRef] ?? "") !== ref(i))) {
        return { ok: true, counts: plan.counts, ms: Date.now() - started.getTime(), spreadsheetUrl: meta.spreadsheetUrl, recheck: true };
      }
      await batchUpdate(spreadsheetId, rowRequests(plan.removals, plan.inserts.map((r) => r.at)));
    }

    const data: { range: string; values: CellValue[][] }[] = [];
    for (let i = 0; i < plan.inserts.length; ) {
      // Neighbouring new rows as one block.
      let j = i + 1;
      while (j < plan.inserts.length && plan.inserts[j]!.at === plan.inserts[j - 1]!.at + 1) j++;
      const top = FIRST_DATA_ROW + plan.inserts[i]!.at;
      data.push({ range: `${reg}!A${top}:${columnLetter(plan.width - 1)}${top + j - i - 1}`, values: plan.inserts.slice(i, j).map((r) => r.values) });
      i = j;
    }
    for (const w of writeRanges(plan.writes, FIRST_DATA_ROW, [plan.columns.slNo, plan.columns.syncState], columnLetter)) data.push({ range: `${reg}!${w.range}`, values: w.values });
    const finished = new Date();
    data.push({ range: `${reg}!A${STATUS_ROW}`, values: [[okStatusLine(finished, orders.active.length, orders.takenAt)]] });
    await writeValues(spreadsheetId, data);

    // Someone sorted the sheet between our read and our write? Then a written row may now
    // hold another PO: the ERP Ref column tells, and the next pass puts it right.
    let recheck = false;
    if (plan.writes.length || plan.inserts.length) {
      const ref = await refsNow(FIRST_DATA_ROW + plan.refsAfter.length);
      recheck = plan.refsAfter.some((id, i) => ref(i) !== id);
    }
    if (carried && !recheck) await writeState({ carried: null });

    const ms = Date.now() - started.getTime();
    await recordRun({ at: finished.toISOString(), reason, ok: true, ms, counts: plan.counts }, since ? { seen } : { seen, fullAt: started.toISOString() });
    return { ok: true, counts: plan.counts, ms, spreadsheetUrl: meta.spreadsheetUrl, recheck };
  } catch (e) {
    const err = e as Error;
    const kind = e instanceof GoogleSheetError ? e.kind : e instanceof RegisterLayoutError ? "layout" : "error";
    const message = err.message || String(e);
    const at = new Date();
    // Say it on the sheet too, when the sheet itself is reachable (not for a lost authorisation or a deleted sheet).
    if (reachable && spreadsheetId) {
      try {
        await writeValues(spreadsheetId, [{ range: `${quoteTab(registerTitle)}!A${STATUS_ROW}`, values: [[failedStatusLine(at, message, state.lastOkAt)]] }]);
      } catch {
        // The ERP's status page still shows it.
      }
    }
    if (!(e instanceof GoogleSheetError) && !(e instanceof RegisterLayoutError)) console.error("[gsheet] sync failed", e);
    const ms = Date.now() - started.getTime();
    await recordRun({ at: at.toISOString(), reason, ok: false, ms, error: message, errorKind: kind });
    return { ok: false, error: message, ms, spreadsheetUrl: state.spreadsheetUrl };
  }
}

/**
 * Bring the register up to date with the ERP. Safe to call at any moment and from anywhere:
 * when a sync is already running it is asked to run once more, and this call returns at once.
 */
export async function syncRegister(reason: string, opts: SyncOptions = {}): Promise<SyncOutcome> {
  const conf = await googleConfigured();
  if (!conf.client || !conf.token) return { ok: false, skipped: true, error: "Google is not connected yet (npm run gsheet:connect)." };

  // Every 2 minutes, and nearly always nothing new: two small reads, no write, no call to Google.
  if (opts.onlyIfChanged) {
    const now = new Date();
    const state = await readRegisterState();
    const { seen } = await ordersFingerprint(state.source);
    if (nothingNew(state, seen, now) && (within(state.lastOkAt, LINE_EVERY_MS, now) || within(state.checkedAt, LINE_EVERY_MS, now))) {
      return { ok: true, unchanged: true, counts: state.lastRun?.counts, spreadsheetUrl: state.spreadsheetUrl };
    }
  }

  // Take the lease, or hand this request to the sync that holds it.
  let seen: number | null = null;
  for (let attempt = 0; attempt < 3 && seen === null; attempt++) {
    seen = await acquireLease();
    // A one-off (another source, a rebuild) cannot be handed over: the running sync would not do it.
    const oneOff = opts.newSheet || opts.rebuild || opts.source || opts.allowRemovals;
    if (seen === null && oneOff) return { ok: false, error: "Another sync is running. Try again in a few seconds." };
    if (seen === null && (await askRerun())) return { ok: true, queued: true };
  }
  if (seen === null) return { ok: true, queued: true };

  let outcome: SyncOutcome = { ok: false, error: "The sync did not run." };
  let askedAtEnd = false;
  try {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const r = await runOnce(pass === 0 ? reason : `${reason} (again: the ERP or the sheet changed meanwhile)`, pass === 0 ? opts : { allowRemovals: opts.allowRemovals, changedOnly: opts.changedOnly });
      outcome = r;
      if (!r.ok) break;
      const now = await touchLease();
      const asked = now !== seen;
      seen = now;
      if (!asked && !r.recheck) break;
    }
  } finally {
    askedAtEnd = (await touchLease(true)) !== seen;
  }
  // Asked for in the last instant, after the final pass looked: once more, in the background.
  if (askedAtEnd && outcome.ok) void syncRegister(`${reason} (queued)`, { changedOnly: true }).catch(() => undefined);
  return outcome;
}
