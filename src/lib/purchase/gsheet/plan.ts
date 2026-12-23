// What one sync changes in the PO Tracking Register (docs/17). Pure: it gets the sheet
// as read and the ERP's POs, and answers which rows to add, take out and rewrite.
//
// The rules (owner, 18-12-2026 and 22-12-2026):
//   - One row per active PO (numbers.ts says which are active). A row is found by the hidden
//     ERP Ref (the PO's record id), else by its PO Number, so sorting, filtering or a renamed
//     PO never makes a second row.
//   - The latest PO number is on top as Sl. No. 1. A new PO goes in above the older ones and
//     every number below it moves up by one.
//   - ERP columns are compared with the ERP and only differing cells are written; a value
//     typed over one is put back.
//   - The manager's columns (Payment Status, Pending Amount) are never written for a row that
//     is already there; a new row starts with them blank.
//   - A PO another login made after 23-12-2026 is not in `erp` (numbers.ts), so it never gets a row.
//   - The rows of that day and before are never taken out: a PO cancelled or deleted since keeps its
//     row, which says so and loses its Sl. No. (owner, 23-12-2026).
//   - A later row whose PO is no longer active (cancelled, or deleted in the ERP), or that repeats
//     another row's PO, is taken out. When the manager typed something in it, it stays, says
//     why in Delivery Status, and loses its Sl. No.: nothing typed is ever lost.
//   - A sync that would take out, or mark as gone, many rows at once stops instead: that is a wrong or empty
//     database, not a day's work.
import { DELIVERY_STATUS, ERP_KEYS, HEADER_ROW, REGISTER_COLUMNS, type ColumnKey } from "./columns";
import { isSharedNumber, newestFirst } from "./numbers";
import type { CellValue, ErpKey, ErpValues } from "./rows";

export interface ErpRow {
  id: string;
  number: string;
  values: ErpValues;
}

/** What the manager typed for a PO, carried over a rebuild of the sheet. */
export interface ManualValues {
  paymentStatus: CellValue;
  pendingAmount: CellValue;
}

export interface PlanInput {
  /** The register's heading row. */
  header: unknown[];
  /** The register's data rows as read (ragged; trailing blanks left out). */
  rows: unknown[][];
  /** The active POs, in any order. */
  erp: ErpRow[];
  /** Cancelled POs by record id: a row kept for its typed values says Cancelled, not Not in ERP. */
  cancelled?: ReadonlySet<string>;
  /** Typed values to put back on new rows, by PO record id (only after a rebuild). */
  carried?: ReadonlyMap<string, ManualValues>;
  /** Take out any number of rows (a deliberate change of what the register holds). */
  allowRemovals?: boolean;
}

/** row: 0-based among the data rows as they stand after the removals and inserts. */
export interface CellWrite {
  row: number;
  col: number;
  value: CellValue;
}

export interface RowInsert {
  /** 0-based position among the data rows once everything is in place. */
  at: number;
  values: CellValue[];
}

export interface SyncCounts {
  erpOrders: number;
  added: number;
  updatedRows: number;
  cellsChanged: number;
  removed: number;
  notInErp: number;
  duplicates: number;
}

export interface SyncPlan {
  /** Where each column is (0-based), found by its heading. */
  columns: Record<ColumnKey, number>;
  /** Columns a new row spans. */
  width: number;
  /** Rows to take out, 0-based as read, ascending. Done first. */
  removals: number[];
  /** New rows, ascending by position. Done second. */
  inserts: RowInsert[];
  /** Cells to write, last. */
  writes: CellWrite[];
  /** The ERP Ref each data row must hold once done (the check for a sort mid-sync). */
  refsAfter: string[];
  counts: SyncCounts;
}

/** The register's headings no longer match: nothing is written until they are put back. */
export class RegisterLayoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RegisterLayoutError";
  }
}

const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

export function columnMap(header: unknown[]): Record<ColumnKey, number> {
  const at = new Map<string, number>();
  header.forEach((h, i) => {
    const k = norm(h);
    if (k && !at.has(k)) at.set(k, i);
  });
  const out: Partial<Record<ColumnKey, number>> = {};
  const missing: string[] = [];
  for (const c of REGISTER_COLUMNS) {
    const i = at.get(norm(c.header));
    if (i === undefined) missing.push(c.header);
    else out[c.key] = i;
  }
  if (missing.length) {
    throw new RegisterLayoutError(
      `Row ${HEADER_ROW} of the register no longer has the heading${missing.length > 1 ? "s" : ""} ${missing.map((m) => `"${m}"`).join(", ")}. ` +
        "Put back the exact heading text and the sync resumes; nothing was written meanwhile.",
    );
  }
  return out as Record<ColumnKey, number>;
}

/** Does the sheet already show this value? Numbers to the paisa, blank = blank. */
export function sameValue(current: unknown, desired: CellValue): boolean {
  if (desired === "") return current === undefined || current === null || (typeof current === "string" && current.trim() === "");
  if (typeof desired === "number") {
    const n = typeof current === "number" ? current : typeof current === "string" && current.trim() !== "" ? Number(current) : Number.NaN;
    return Number.isFinite(n) && Math.abs(n - desired) < 0.005;
  }
  return typeof current === "string" ? current === desired : current !== undefined && current !== null && String(current) === desired;
}

/** More rows than this leaving in one sync, and more than 2% of the register, is refused. */
const MAX_REMOVALS = 25;

export function planSync(input: PlanInput): SyncPlan {
  const columns = columnMap(input.header);
  const width = Math.max(...Object.values(columns)) + 1;
  const erpById = new Map(input.erp.map((r) => [r.id, r]));
  const erpNumbers = new Set(input.erp.map((r) => r.number));
  const cell = (r: unknown[] | undefined, key: ColumnKey) => r?.[columns[key]];
  // Everything the sync does not fill is the manager's: the two columns, and any added beside them.
  const filled = new Set(REGISTER_COLUMNS.filter((c) => c.filler !== "manual").map((c) => columns[c.key]));
  const typedIn = (r: unknown[]) => r.some((v, i) => !filled.has(i) && str(v) !== "");

  const byRef = new Map<string, number[]>();
  const byNum = new Map<string, number[]>();
  const note = (m: Map<string, number[]>, k: string, i: number) => {
    const list = m.get(k);
    if (list) list.push(i);
    else m.set(k, [i]);
  };
  input.rows.forEach((r, i) => {
    const ref = str(cell(r, "erpRef"));
    const num = str(cell(r, "poNumber"));
    if (ref) note(byRef, ref, i);
    if (num) note(byNum, num, i);
  });
  // Of two rows for one PO, the one the manager typed in is the row that stays.
  const pick = (list: number[] | undefined, ok: (i: number) => boolean) => {
    const free = (list ?? []).filter(ok);
    return free.find((i) => typedIn(input.rows[i]!)) ?? free[0];
  };

  // Which row is whose, and the POs that have none yet. Newest first: the order of Sl. No.
  const orders = [...input.erp].sort((a, b) => newestFirst(a.number, b.number));
  const slNo = new Map(orders.map((po, i) => [po.id, i + 1]));
  const poOfRow = new Map<number, ErpRow>();
  const fresh: ErpRow[] = [];
  for (const po of orders) {
    let i = pick(byRef.get(po.id), (n) => !poOfRow.has(n));
    if (i === undefined) {
      i = pick(byNum.get(po.number), (n) => !poOfRow.has(n) && !erpById.has(str(cell(input.rows[n], "erpRef"))));
    }
    if (i === undefined) fresh.push(po);
    else poOfRow.set(i, po);
  }

  // Rows no PO claimed.
  const removals: number[] = [];
  const keptStatus = new Map<number, string>();
  let notInErp = 0;
  let duplicates = 0;
  input.rows.forEach((r, i) => {
    if (poOfRow.has(i)) return;
    const ref = str(cell(r, "erpRef"));
    const num = str(cell(r, "poNumber"));
    if (!ref && !num) return;
    const duplicate = erpById.has(ref) || erpNumbers.has(num);
    const stays = typedIn(r) || (!duplicate && (!num || isSharedNumber(num)));
    if (!stays) {
      removals.push(i);
      return;
    }
    if (duplicate) duplicates++;
    else notInErp++;
    keptStatus.set(i, duplicate ? DELIVERY_STATUS.duplicate : input.cancelled?.has(ref) ? DELIVERY_STATUS.cancelled : DELIVERY_STATUS.notInErp);
  });
  const leaving = removals.length + [...keptStatus].filter(([i, says]) => str(cell(input.rows[i], "deliveryStatus")) !== says).length;
  if (!input.allowRemovals && leaving > MAX_REMOVALS && leaving > input.rows.length * 0.02) {
    throw new RegisterLayoutError(
      `This sync would take ${leaving} of the register's ${input.rows.length} rows out or mark them as gone, because their POs are not among the ${input.erp.length} active POs it was given. ` +
        "That looks like the wrong or an incomplete database, so nothing was changed.",
    );
  }

  // The rows as they will stand: those kept, in the sheet's own order, each new PO just above
  // the first row of an older one (on top, when it is the latest).
  const gone = new Set(removals);
  type Slot = { from: number } | { po: ErpRow };
  const slots: Slot[] = [];
  let next = 0;
  input.rows.forEach((_, i) => {
    if (gone.has(i)) return;
    const po = poOfRow.get(i);
    if (po) while (next < fresh.length && newestFirst(fresh[next]!.number, po.number) < 0) slots.push({ po: fresh[next++]! });
    slots.push({ from: i });
  });
  while (next < fresh.length) slots.push({ po: fresh[next++]! });

  const inserts: RowInsert[] = [];
  const writes: CellWrite[] = [];
  const refsAfter: string[] = [];
  let updatedRows = 0;
  slots.forEach((slot, at) => {
    if ("po" in slot) {
      const values: CellValue[] = new Array(width).fill("");
      values[columns.slNo] = slNo.get(slot.po.id)!;
      for (const key of ERP_KEYS as ErpKey[]) values[columns[key]] = slot.po.values[key];
      const typed = input.carried?.get(slot.po.id);
      if (typed) {
        values[columns.paymentStatus] = typed.paymentStatus;
        values[columns.pendingAmount] = typed.pendingAmount;
      }
      inserts.push({ at, values });
      refsAfter.push(slot.po.id);
      return;
    }
    const row = input.rows[slot.from]!;
    const po = poOfRow.get(slot.from);
    refsAfter.push(po ? po.id : str(cell(row, "erpRef")));
    const put = (key: ColumnKey, value: CellValue) => {
      if (sameValue(cell(row, key), value)) return false;
      writes.push({ row: at, col: columns[key], value });
      return true;
    };
    if (po) {
      put("slNo", slNo.get(po.id)!);
      let changed = false;
      for (const key of ERP_KEYS as ErpKey[]) changed = put(key, po.values[key]) || changed;
      if (changed) updatedRows++;
    } else if (keptStatus.has(slot.from)) {
      put("slNo", "");
      put("deliveryStatus", keptStatus.get(slot.from)!);
    }
  });

  return {
    columns,
    width,
    removals,
    inserts,
    writes,
    refsAfter,
    counts: {
      erpOrders: input.erp.length,
      added: inserts.length,
      updatedRows,
      cellsChanged: writes.filter((w) => w.col !== columns.slNo).length,
      removed: removals.length,
      notInErp,
      duplicates,
    },
  };
}

/** Neighbouring positions as [start, end) runs: 3,4,5,9 → [3,6) [9,10). */
export function runsOf(sorted: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const n of sorted) {
    const last = out[out.length - 1];
    if (last && last[1] === n) last[1] = n + 1;
    else out.push([n, n + 1]);
  }
  return out;
}

/**
 * The writes as A1 ranges: down the column for `downCol` (Sl. No., where one new PO renumbers
 * every row), across the row for the rest, one range per run of neighbouring cells.
 */
export function writeRanges(writes: CellWrite[], firstDataRow: number, downCol: number, letter: (col: number) => string): { range: string; values: CellValue[][] }[] {
  const out: { range: string; values: CellValue[][] }[] = [];
  const add = (c0: number, r0: number, c1: number, r1: number, values: CellValue[][]) => {
    const a = `${letter(c0)}${firstDataRow + r0}`;
    const b = `${letter(c1)}${firstDataRow + r1}`;
    out.push({ range: a === b ? a : `${a}:${b}`, values });
  };
  const down = new Map<number, CellValue>();
  const byRow = new Map<number, CellWrite[]>();
  for (const w of writes) {
    if (w.col === downCol) down.set(w.row, w.value);
    else byRow.set(w.row, [...(byRow.get(w.row) ?? []), w]);
  }
  for (const [r0, r1] of runsOf([...down.keys()].sort((a, b) => a - b))) {
    add(downCol, r0, downCol, r1 - 1, Array.from({ length: r1 - r0 }, (_, k) => [down.get(r0 + k)!]));
  }
  for (const [row, ws] of [...byRow].sort((a, b) => a[0] - b[0])) {
    const at = new Map(ws.map((w) => [w.col, w.value]));
    for (const [c0, c1] of runsOf([...at.keys()].sort((a, b) => a - b))) {
      add(c0, row, c1 - 1, row, [Array.from({ length: c1 - c0 }, (_, k) => at.get(c0 + k)!)]);
    }
  }
  return out;
}
