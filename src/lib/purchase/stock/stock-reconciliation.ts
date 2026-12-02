// Stock Reconciliation, entered here (final audit, 30-11-2026; docs/purchase/16). ERPNext 14.92.14's
// stock_reconciliation.py and .js, run as they were, for items without batch or serial numbers:
//   * validate: the Difference Account and Cost Center default from the company; rows whose quantity and rate
//     equal the stock at the posting moment are removed ("Removed items with no change in quantity or value."),
//     none left → "None of the items have any change in quantity or value."; each row's current qty, rate and
//     amount, its differences, and the voucher's Difference Amount; duplicates, stock items, end of life,
//     negative quantity or rate, a rate found when only a quantity is given (the stock's, else a buying Item
//     Price in INR, else the item's); an Opening Stock may not use a Profit and Loss account;
//   * submit: one ledger entry per changed row, its warehouse set to the row's quantity at the row's rate
//     (actual_qty 0; the FIFO queue becomes that one lot), later entries valued again, the bins refreshed;
//   * cancel: the entries cancelled and reversed (cancelled too), later entries valued again;
//   * Fetch Items from Warehouse (get_items) and a row's current stock (get_stock_balance_for).
// The add-on's Supplier is required (a custom field on the old site). Batch or serial items are refused (the
// old site's 503 such rows were slabs from the Job Card register, Manufacturing — docs/12 §8, decision 4).
// No accounting entries (decision 3). Server-only; runs inside the caller's transaction.
import "server-only";
import { Prisma } from "@prisma/client";
import { flt } from "../calc/pymath";
import { siteDateTime } from "../doc/store";
import { SITE_PRECISION } from "../calc/settings";
import { dec, int, localDateTime, text } from "../migrate/convert";
import type { PostEntry } from "./ledger-format";
import { cancelEntries, normalPostingTime, postEntries } from "./stock-post";

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof import("../server/db").db;
type Doc = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const rowsOf = (v: unknown): Doc[] => (Array.isArray(v) ? (v as Doc[]) : []);
const blank = (v: unknown) => v === null || v === undefined || v === "";
const P = SITE_PRECISION.float;
const C = SITE_PRECISION.currency;

export class StockReconciliationError extends Error {}
const refuse = (m: string): never => {
  throw new StockReconciliationError(m);
};

/** The stock of an item in a warehouse at a moment (get_previous_sle / get_stock_balance): qty and valuation rate. */
export async function stockBalanceAt(db: Db, itemCode: string, warehouse: string, postingDate: string, postingTime: string): Promise<{ qty: number; rate: number; found: boolean }> {
  const at = localDateTime(`${postingDate} ${(normalPostingTime(postingTime) ?? "23:59:59").slice(0, 15)}`) ?? new Date();
  const [r] = await (db as Tx).$queryRaw<{ qty: number; rate: number }[]>`
    SELECT qty_after_transaction::float8 AS qty, valuation_rate::float8 AS rate
    FROM purchase_stock_ledger_entries
    WHERE item_code = ${itemCode} AND warehouse_code = ${warehouse} AND NOT is_cancelled AND doc_status <> 'Cancelled' AND posting_date_time <= ${at}
    ORDER BY posting_date_time DESC, created_at DESC, erpnext_name DESC LIMIT 1`;
  return r ? { qty: r.qty, rate: r.rate, found: true } : { qty: 0, rate: 0, found: false };
}

/** A row's values from its item and warehouse (the form's item_code / warehouse triggers). */
export async function reconciliationRowDetails(db: Db, row: Doc, parent: Doc): Promise<Doc> {
  const code = str(row.item_code);
  if (!code) return {};
  const item = await db.purchaseItem.findUnique({ where: { code }, select: { itemName: true, itemGroup: { select: { code: true } } } });
  const out: Doc = { item_name: item?.itemName ?? "", item_group: item?.itemGroup?.code ?? "" };
  if (!str(row.warehouse)) return out;
  const b = await stockBalanceAt(db, code, str(row.warehouse), str(parent.posting_date), str(parent.posting_time) || "23:59:59");
  return { ...out, qty: b.qty, valuation_rate: b.rate, current_qty: b.qty, current_valuation_rate: b.rate, current_amount: flt(b.qty * b.rate, C) };
}

/** Fetch Items from Warehouse (get_items): every stock item with stock (or, unticked, every one) in the warehouse and its children. */
export async function reconciliationItemsFromWarehouse(db: Db, args: { warehouse: string; postingDate: string; postingTime: string; company: string; itemCode?: string; ignoreEmptyStock: boolean }): Promise<Doc[]> {
  const whs = await (db as Tx).$queryRaw<{ code: string }[]>`
    WITH RECURSIVE t AS (SELECT code FROM purchase_warehouses WHERE code = ${args.warehouse}
      UNION SELECT w.code FROM purchase_warehouses w JOIN t ON w.parent_code = t.code)
    SELECT code FROM t ORDER BY code`;
  const out: Doc[] = [];
  for (const { code: wh } of whs) {
    const items = await (db as Tx).$queryRaw<{ code: string; item_name: string | null; item_group: string | null }[]>`
      SELECT DISTINCT i.code, i.item_name, g.code AS item_group FROM purchase_items i LEFT JOIN purchase_item_groups g ON g.id = i.item_group_id
      WHERE i.is_stock_item AND NOT i.disabled AND COALESCE(i.legacy->>'has_serial_no', '0') <> '1' AND COALESCE(i.legacy->>'has_batch_no', '0') <> '1'
        AND (${args.itemCode ?? ""} = '' OR i.code = ${args.itemCode ?? ""})
        AND i.code IN (SELECT item_code FROM purchase_bins WHERE warehouse_code = ${wh}
                       UNION SELECT item_code FROM purchase_stock_ledger_entries WHERE warehouse_code = ${wh})
      ORDER BY i.code`;
    for (const it of items) {
      const b = await stockBalanceAt(db, it.code, wh, args.postingDate, args.postingTime || "23:59:59");
      if (args.ignoreEmptyStock && !b.qty) continue;
      out.push({
        __islocal: 1, name: Math.random().toString(36).slice(2, 12), idx: out.length + 1, docstatus: 0,
        item_code: it.code, item_name: it.item_name ?? "", item_group: it.item_group ?? "", warehouse: wh, qty: b.qty, valuation_rate: b.rate,
        current_qty: b.qty, current_valuation_rate: b.rate, current_amount: flt(b.qty * b.rate, C), amount: flt(b.qty * b.rate, C),
        quantity_difference: "0", amount_difference: 0, allow_zero_valuation_rate: 0,
      });
    }
  }
  return out;
}

/** validate. */
export async function validateStockReconciliation(tx: Tx, doc: Doc): Promise<void> {
  const company = await tx.purchaseCompany.findUnique({ where: { code: str(doc.company) }, select: { defaultCurrency: true, legacy: true } });
  const cl = (company?.legacy ?? {}) as Record<string, string | null>;
  if (!str(doc.expense_account)) doc.expense_account = cl.stock_adjustment_account ?? "";
  if (!str(doc.cost_center)) doc.cost_center = cl.cost_center ?? "";
  if (!num(doc.set_posting_time) || !str(doc.posting_time)) {
    // nowtime(): the site's clock to the microsecond, as a receipt's posting time is (receipt-save.ts), so an entry
    // posted a moment earlier in the same second still comes before this one.
    const now = siteDateTime(new Date());
    if (!num(doc.set_posting_time)) doc.posting_date = now.slice(0, 10);
    doc.posting_time = now.slice(11);
  } else {
    const t = normalPostingTime(str(doc.posting_time));
    if (!t) refuse("Invalid Posting Time");
    doc.posting_time = t!;
  }
  // remove_items_with_no_change
  let difference = 0;
  const kept: Doc[] = [];
  for (const item of rowsOf(doc.items)) {
    if (!str(item.item_code) || !str(item.warehouse)) {
      kept.push(item);
      continue;
    }
    const b = await stockBalanceAt(tx, str(item.item_code), str(item.warehouse), str(doc.posting_date), str(doc.posting_time));
    const sameQty = blank(item.qty) || num(item.qty) === b.qty;
    const sameRate = blank(item.valuation_rate) || num(item.valuation_rate) === b.rate;
    if (sameQty && sameRate && !str(item.serial_no)) continue;
    if (blank(item.qty)) item.qty = b.qty;
    if (blank(item.valuation_rate)) item.valuation_rate = b.rate;
    item.current_qty = b.qty;
    item.current_valuation_rate = b.rate;
    difference += flt(num(item.qty), P) * flt(num(item.valuation_rate) || b.rate, C) - flt(b.qty, P) * flt(b.rate, C);
    kept.push(item);
  }
  if (!kept.length) refuse("None of the items have any change in quantity or value.");
  doc.items = kept.map((r, i) => ({ ...r, idx: i + 1 }));
  doc.difference_amount = flt(difference, C);
  // validate_data
  const messages: string[] = [];
  const seen = new Set<string>();
  const rows = rowsOf(doc.items);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const at = (m: string) => messages.push(`Row # ${i + 1}: ${m}`);
    const key = [str(row.item_code), str(row.warehouse), str(row.serial_no), str(row.batch_no)].join("\u0000");
    if (seen.has(key)) at("Same item and warehouse combination already entered.");
    else seen.add(key);
    const item = await tx.purchaseItem.findUnique({ where: { code: str(row.item_code) }, select: { isStockItem: true, disabled: true, endOfLife: true, legacy: true } });
    if (item) {
      const il = (item.legacy ?? {}) as Record<string, string | null>;
      const eol = item.endOfLife ? item.endOfLife.toISOString().slice(0, 10) : "";
      if (eol && eol !== "2099-12-31" && eol <= new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)) messages.push(`Row # ${num(row.idx)}: Item ${str(row.item_code)} has reached its end of life on ${eol}`);
      else if (item.disabled) messages.push(`Row # ${num(row.idx)}: Item ${str(row.item_code)} is disabled`);
      else if (!item.isStockItem) messages.push(`Row # ${num(row.idx)}: Item ${str(row.item_code)} is not a stock Item`);
      else if (il.has_serial_no === "1" || il.has_batch_no === "1" || str(row.serial_no) || str(row.batch_no)) {
        messages.push(`Row # ${num(row.idx)}: Item ${str(row.item_code)} carries batch or serial numbers, which are not reconciled in this module.`);
      }
    }
    if (!(await tx.purchaseWarehouse.findUnique({ where: { code: str(row.warehouse) }, select: { id: true } }))) at("Warehouse not found in the system");
    if (blank(row.qty) && blank(row.valuation_rate)) at("Please specify either Quantity or Valuation Rate or both");
    if (num(row.qty) < 0) at("Negative Quantity is not allowed");
    if (num(row.valuation_rate) < 0) at("Negative Valuation Rate is not allowed");
    if (num(row.qty) && blank(row.valuation_rate)) {
      let rate = (await stockBalanceAt(tx, str(row.item_code), str(row.warehouse), str(doc.posting_date), str(doc.posting_time))).rate;
      if (!rate) {
        const [ip] = await tx.$queryRaw<{ r: number }[]>`SELECT price_list_rate::float8 AS r FROM purchase_item_prices WHERE item_code = ${str(row.item_code)} AND buying AND currency = ${company?.defaultCurrency ?? "INR"} LIMIT 1`;
        rate = ip?.r ?? Number((await tx.purchaseItem.findUnique({ where: { code: str(row.item_code) }, select: { valuationRate: true } }))?.valuationRate ?? 0);
      }
      row.valuation_rate = rate;
    }
  }
  if (messages.length) refuse(messages.join("\n"));
  // validate_expense_account (perpetual inventory was on for the company).
  if (!str(doc.expense_account)) refuse("Please enter Expense Account");
  if (str(doc.purpose) === "Opening Stock") {
    const a = await tx.purchaseAccount.findUnique({ where: { code: str(doc.expense_account) }, select: { legacy: true, rootType: true } });
    const reportType = ((a?.legacy ?? {}) as Record<string, string | null>).report_type ?? (a?.rootType === "Income" || a?.rootType === "Expense" ? "Profit and Loss" : "Balance Sheet");
    if (reportType === "Profit and Loss") {
      refuse("Difference Account must be a Asset/Liability type account, since this Stock Reconciliation is an Opening Entry");
    }
  }
  // set_total_qty_and_amount
  for (const d of rows) {
    d.amount = flt(flt(num(d.qty), P) * flt(num(d.valuation_rate), C), C);
    d.current_amount = flt(flt(num(d.current_qty), P) * flt(num(d.current_valuation_rate), C), C);
    d.quantity_difference = String(flt(num(d.qty) - num(d.current_qty), P));
    d.amount_difference = flt(num(d.amount) - num(d.current_amount), C);
  }
}

/** on_submit / on_cancel: the stock ledger (update_stock_ledger; make_sle_on_cancel). */
export async function postStockReconciliation(tx: Tx, name: string, doc: Doc, who: { email: string; now: Date }, cancel: boolean): Promise<void> {
  if (cancel) return cancelEntries(tx, "Stock Reconciliation", name, who);
  const entries: PostEntry[] = [];
  const stockUoms = new Map((await tx.purchaseItem.findMany({ where: { code: { in: rowsOf(doc.items).map((r) => str(r.item_code)) } }, select: { code: true, stockUom: true } })).map((i) => [i.code, i.stockUom]));
  for (const row of rowsOf(doc.items)) {
    const prev = await stockBalanceAt(tx, str(row.item_code), str(row.warehouse), str(doc.posting_date), str(doc.posting_time));
    if (num(row.qty) && !num(row.valuation_rate) && !num(row.allow_zero_valuation_rate)) refuse(`Valuation Rate required for Item ${str(row.item_code)} at row ${num(row.idx)}`);
    if ((prev.found && num(row.qty) === prev.qty && (num(row.valuation_rate) === prev.rate || num(row.qty) === 0)) || (!prev.found && !num(row.qty))) continue;
    entries.push({
      itemCode: str(row.item_code), warehouse: str(row.warehouse), company: str(doc.company), stockUom: stockUoms.get(str(row.item_code)) ?? null,
      actualQty: 0, incomingRate: 0, voucherType: "Stock Reconciliation", voucherNo: name, voucherDetailNo: str(row.name) || null,
      postingDate: str(doc.posting_date), postingTime: str(doc.posting_time),
      qtyAfterTransaction: flt(num(row.qty), P), valuationRate: flt(num(row.valuation_rate), C),
    });
  }
  if (entries.length) await postEntries(tx, entries, who);
}

/** Writes the reconciliation and its rows (the importer's columns: migrate/stock-build.ts). */
export async function writeStockReconciliation(tx: Tx, id: string | null, name: string, legacy: Doc): Promise<string> {
  const h: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(legacy)) if (!Array.isArray(v)) h[k] = v === null || v === undefined ? null : String(v);
  const DS = { "0": "DRAFT", "1": "SUBMITTED", "2": "CANCELLED" } as const;
  const amended = h.amended_from ? await tx.purchaseStockReconciliation.findUnique({ where: { number: h.amended_from }, select: { id: true } }) : null;
  const data = {
    number: name, namingSeries: h.naming_series ?? "", docStatus: DS[(h.docstatus ?? "0") as keyof typeof DS] ?? "DRAFT", companyCode: h.company ?? "",
    purpose: h.purpose ?? "", postingDate: new Date(`${h.posting_date}T00:00:00Z`), postingTime: h.posting_time ?? "00:00:00", setPostingTime: h.set_posting_time === "1",
    setWarehouse: text(h.set_warehouse), expenseAccount: text(h.expense_account), differenceAmount: dec(h.difference_amount), costCenter: text(h.cost_center),
    amendedFromId: amended?.id ?? null, supplierCode: text(h.custom_supplier), description: text(h.custom_description), legacy: h as Prisma.InputJsonObject, updatedBy: h.modified_by,
  };
  const rid = id
    ? (await tx.purchaseStockReconciliation.update({ where: { id }, data, select: { id: true } })).id
    : (await tx.purchaseStockReconciliation.create({ data: { ...data, createdBy: h.owner }, select: { id: true } })).id;
  await tx.purchaseStockReconciliationItem.deleteMany({ where: { reconciliationId: rid } });
  const rows = rowsOf(legacy.items).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === null || v === undefined ? null : String(v)])) as Record<string, string | null>);
  if (rows.length) {
    const [items, whs] = await Promise.all([
      tx.purchaseItem.findMany({ where: { code: { in: rows.map((r) => r.item_code ?? "") } }, select: { id: true, code: true } }),
      tx.purchaseWarehouse.findMany({ where: { code: { in: rows.map((r) => r.warehouse ?? "") } }, select: { id: true, code: true } }),
    ]);
    const itemId = new Map(items.map((x) => [x.code, x.id]));
    const whId = new Map(whs.map((x) => [x.code, x.id]));
    await tx.purchaseStockReconciliationItem.createMany({
      data: rows.map((r) => ({
        erpnextName: r.name!, reconciliationId: rid, idx: int(r.idx), barcode: text(r.barcode), itemCode: r.item_code ?? "", itemId: itemId.get(r.item_code ?? "") ?? null,
        itemName: text(r.item_name), itemGroup: text(r.item_group), warehouseCode: r.warehouse ?? "", warehouseId: whId.get(r.warehouse ?? "") ?? null, qty: dec(r.qty),
        valuationRate: dec(r.valuation_rate), amount: dec(r.amount), batchNo: text(r.batch_no), serialNo: text(r.serial_no), currentQty: dec(r.current_qty),
        currentAmount: dec(r.current_amount), currentValuationRate: dec(r.current_valuation_rate), currentSerialNo: text(r.current_serial_no),
        quantityDifference: text(r.quantity_difference), amountDifference: dec(r.amount_difference), legacy: r as Prisma.InputJsonObject,
      })),
    });
  }
  return rid;
}
