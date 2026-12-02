// Landed Cost Voucher, entered here (final audit, 30-11-2026; docs/purchase/16). ERPNext 14.92.14's
// landed_cost_voucher.py, run as it was:
//   * Get Items From Purchase Receipts (get_items_from_purchase_receipts / get_pr_items): each receipt's stock
//     rows — item, description, qty, base rate and amount, the row's cost center (else the company's), the
//     receipt row it loads;
//   * validate: a receipt document must be given and submitted; each item row must come from a receipt above
//     and carry a cost center; the charges' base amounts and their total; the shares by Qty or Amount;
//   * submit and cancel (update_landed_cost): each receipt row's Landed Cost Voucher Amount becomes the
//     submitted vouchers' shares of it, its Valuation Rate is worked out again (update_valuation_rate), and
//     the receipt's stock ledger entries are cancelled and posted again at the new rate — the old site's own
//     pattern: PR/25-26/MM-03481 with MAT-LCV-2026-00064 kept MAT-SLE-2026-03686 (cancelled), its reversal
//     03687 (cancelled) and 03688 at 619.444444 = (12,937.50 + 1,000) / 22.5 — every later entry valued
//     again, the bins refreshed.
// No accounting entries (docs/12 §8, decision 3). Purchase Invoice is not held here, so a voucher names
// Purchase Receipts only. Server-only; runs inside the caller's transaction.
import "server-only";
import { Prisma } from "@prisma/client";
import { dbDecimal } from "../calc/pymath";
import { SITE_PRECISION } from "../calc/settings";
import { dec, int, text } from "../migrate/convert";
import { receiptStockEntries, receiptValuation } from "./receipt-doc";
import { storedReceiptDoc } from "./receipt-save";
import { cancelEntries, lockLedger, postEntries } from "./stock-post";
import { checkApplicableCharges, computeLandedCost, LandedCostError, landedAmounts } from "./landed-cost-rules";

type Tx = Prisma.TransactionClient;
type Doc = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const rowsOf = (v: unknown): Doc[] => (Array.isArray(v) ? (v as Doc[]) : []);
const refuse = (m: string): never => {
  throw new LandedCostError(m);
};

async function companyOf(tx: Tx, company: string) {
  const c = await tx.purchaseCompany.findUnique({ where: { code: company }, select: { defaultCurrency: true, legacy: true } });
  const l = (c?.legacy ?? {}) as Record<string, string | null>;
  return { currency: c?.defaultCurrency || "INR", costCenter: l.cost_center ?? "" };
}

/** get_pr_items: a receipt's rows whose item is a stock item or a fixed asset. */
async function receiptRows(tx: Tx, number: string) {
  return tx.$queryRaw<{ name: string; item_code: string; description: string | null; qty: number; base_rate: number; base_amount: number; cost_center: string | null; is_fixed_asset: string | null }[]>`
    SELECT ri.erpnext_name AS name, ri.item_code, ri.description, ri.qty::float8 AS qty, ri.base_rate::float8 AS base_rate,
           ri.base_amount::float8 AS base_amount, ri.legacy->>'cost_center' AS cost_center, ri.legacy->>'is_fixed_asset' AS is_fixed_asset
    FROM purchase_receipt_items ri
    JOIN purchase_receipts r ON r.id = ri.receipt_id
    JOIN purchase_items i ON i.code = ri.item_code
    WHERE r.number = ${number} AND (i.is_stock_item OR COALESCE(i.legacy->>'is_fixed_asset', '0') = '1')
    ORDER BY ri.idx`;
}

/** Get Items From Purchase Receipts: the voucher's item rows made again from its receipts. */
export async function landedCostItemsFromReceipts(tx: Tx, doc: Doc): Promise<Doc[]> {
  const { costCenter } = await companyOf(tx, str(doc.company));
  const out: Doc[] = [];
  for (const pr of rowsOf(doc.purchase_receipts)) {
    if (!str(pr.receipt_document_type) || !str(pr.receipt_document)) continue;
    if (str(pr.receipt_document_type) !== "Purchase Receipt") continue;
    for (const d of await receiptRows(tx, str(pr.receipt_document))) {
      out.push({
        __islocal: 1, name: Math.random().toString(36).slice(2, 12), idx: out.length + 1, docstatus: 0,
        item_code: d.item_code, description: d.description ?? "", qty: d.qty, rate: d.base_rate, amount: d.base_amount,
        cost_center: d.cost_center || costCenter, receipt_document_type: "Purchase Receipt", receipt_document: str(pr.receipt_document),
        purchase_receipt_item: d.name, is_fixed_asset: d.is_fixed_asset === "1" ? 1 : 0, applicable_charges: 0,
      });
    }
  }
  return out;
}

/** The form's button: the rows from the receipts above, the charges shared over them. */
export async function landedCostGetItems(tx: Tx, doc: Doc): Promise<Doc> {
  if (!rowsOf(doc.purchase_receipts).length) refuse("Please enter Purchase Receipt first");
  const { currency } = await companyOf(tx, str(doc.company));
  return computeLandedCost({ ...doc, items: await landedCostItemsFromReceipts(tx, doc) }, currency);
}

/** validate (and, when submitting, on_submit's check of the shares). */
export async function validateLandedCostVoucher(tx: Tx, doc: Doc): Promise<void> {
  const receipts = rowsOf(doc.purchase_receipts);
  // check_mandatory
  if (!receipts.length) refuse("Please enter Receipt Document");
  // validate_receipt_documents; the read-only Supplier, Posting Date and Grand Total fetched again (add_fetch).
  const names: string[] = [];
  for (const d of receipts) {
    const type = str(d.receipt_document_type);
    if (type === "Purchase Invoice") refuse(`Row ${num(d.idx)}: Purchase Invoice is not entered in this module; a Landed Cost Voucher names Purchase Receipts here.`);
    const r = await tx.purchaseReceipt.findUnique({ where: { number: str(d.receipt_document) }, select: { docStatus: true, supplierCode: true, postingDate: true, baseGrandTotal: true, companyCode: true, legacy: true } });
    if (!r || r.docStatus !== "SUBMITTED") refuse(`Row ${num(d.idx)}: ${type} ${str(d.receipt_document)} must be submitted`);
    // A return posts its own way (receipt-submit.ts returnEntries: out at the returned receipt's rate); its landed
    // cost is not re-posted here (no voucher on the old site named one).
    if (str(((r!.legacy ?? {}) as Record<string, unknown>).is_return) === "1") refuse(`Row ${num(d.idx)}: ${str(d.receipt_document)} is a return; a Landed Cost Voucher is not posted against a return in this module.`);
    if (r!.companyCode !== str(doc.company)) refuse(`Row ${num(d.idx)}: ${type} ${str(d.receipt_document)} does not belong to Company ${str(doc.company)}`);
    Object.assign(d, { supplier: r!.supplierCode ?? "", posting_date: r!.postingDate.toISOString().slice(0, 10), grand_total: Number(r!.baseGrandTotal) });
    names.push(str(d.receipt_document));
  }
  // validate_line_items: a draft row's receipt row must still exist on its receipt.
  for (const d of rowsOf(doc.items)) {
    if (!str(d.purchase_receipt_item)) continue;
    const [hit] = await tx.$queryRaw<{ x: number }[]>`
      SELECT 1 AS x FROM purchase_receipt_items ri JOIN purchase_receipts r ON r.id = ri.receipt_id
      WHERE ri.erpnext_name = ${str(d.purchase_receipt_item)} AND r.number = ${str(d.receipt_document)} LIMIT 1`;
    if (!hit) refuse(`Row ${num(d.idx)}: ${str(d.receipt_document_type)} Item ${str(d.purchase_receipt_item)} does not exist in ${str(d.receipt_document_type)} ${str(d.receipt_document)}`);
  }
  for (const item of rowsOf(doc.items)) {
    if (!str(item.receipt_document)) refuse("Item must be added using 'Get Items from Purchase Receipts' button");
    if (!names.includes(str(item.receipt_document))) refuse(`Item Row ${num(item.idx)}: ${str(item.receipt_document_type)} ${str(item.receipt_document)} does not exist in above '${str(item.receipt_document_type)}' table`);
    if (!str(item.cost_center)) refuse(`Row ${num(item.idx)}: Cost center is required for an item ${str(item.item_code)}`);
  }
  // The charges' account currency (init_landed_taxes_and_totals reads the account's).
  for (const t of rowsOf(doc.taxes)) {
    if (!str(t.expense_account)) continue;
    const a = await tx.purchaseAccount.findUnique({ where: { code: str(t.expense_account) }, select: { accountCurrency: true } });
    if (a?.accountCurrency) t.account_currency = a.accountCurrency;
  }
  const { currency } = await companyOf(tx, str(doc.company));
  let computed = computeLandedCost(doc, currency);
  // `if not self.get("items"): self.get_items_from_purchase_receipts()`, then the shares again.
  if (!rowsOf(computed.items).length) computed = computeLandedCost({ ...computed, items: await landedCostItemsFromReceipts(tx, computed) }, currency);
  if (Number(doc.docstatus) === 1) computed = checkApplicableCharges(computed);
  Object.assign(doc, computed);
}

/** Writes the voucher and its three tables (the importer's columns: migrate/stock-build.ts). */
export async function writeLandedCostVoucher(tx: Tx, id: string | null, name: string, legacy: Doc): Promise<string> {
  const head: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(legacy)) if (!Array.isArray(v)) head[k] = v === null || v === undefined ? null : String(v);
  const DS = { "0": "DRAFT", "1": "SUBMITTED", "2": "CANCELLED" } as const;
  const data = {
    number: name, namingSeries: head.naming_series ?? "", docStatus: DS[(head.docstatus ?? "0") as keyof typeof DS] ?? "DRAFT",
    companyCode: head.company ?? "", postingDate: new Date(`${head.posting_date}T00:00:00Z`), totalTaxesAndCharges: dec(head.total_taxes_and_charges),
    distributeChargesBasedOn: text(head.distribute_charges_based_on), legacy: head as Prisma.InputJsonObject, updatedBy: head.modified_by,
  };
  const voucherId = id
    ? (await tx.purchaseLandedCostVoucher.update({ where: { id }, data, select: { id: true } })).id
    : (await tx.purchaseLandedCostVoucher.create({ data: { ...data, createdBy: head.owner }, select: { id: true } })).id;
  await Promise.all([
    tx.purchaseLandedCostReceipt.deleteMany({ where: { voucherId } }),
    tx.purchaseLandedCostItem.deleteMany({ where: { voucherId } }),
    tx.purchaseLandedCostTax.deleteMany({ where: { voucherId } }),
  ]);
  const flat = (r: Doc) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === null || v === undefined ? null : String(v)])) as Record<string, string | null>;
  const receipts = rowsOf(legacy.purchase_receipts).map(flat);
  const items = rowsOf(legacy.items).map(flat);
  const taxes = rowsOf(legacy.taxes).map(flat);
  const prIds = new Map(
    (await tx.purchaseReceipt.findMany({ where: { number: { in: receipts.map((r) => r.receipt_document ?? "") } }, select: { id: true, number: true } })).map((r) => [r.number, r.id]),
  );
  const itemIds = new Map((await tx.purchaseItem.findMany({ where: { code: { in: items.map((r) => r.item_code ?? "") } }, select: { id: true, code: true } })).map((r) => [r.code, r.id]));
  if (receipts.length) {
    await tx.purchaseLandedCostReceipt.createMany({
      data: receipts.map((r) => ({
        erpnextName: r.name!, voucherId, idx: int(r.idx), receiptDocumentType: r.receipt_document_type ?? "", receiptDocument: r.receipt_document ?? "",
        receiptId: r.receipt_document_type === "Purchase Receipt" ? prIds.get(r.receipt_document ?? "") ?? null : null, supplierCode: text(r.supplier),
        grandTotal: dec(r.grand_total), legacy: r as Prisma.InputJsonObject,
      })),
    });
  }
  if (items.length) {
    await tx.purchaseLandedCostItem.createMany({
      data: items.map((r) => ({
        erpnextName: r.name!, voucherId, idx: int(r.idx), itemCode: r.item_code ?? "", itemId: itemIds.get(r.item_code ?? "") ?? null, description: text(r.description),
        receiptDocumentType: r.receipt_document_type ?? "", receiptDocument: r.receipt_document ?? "", qty: dec(r.qty), rate: dec(r.rate), amount: dec(r.amount),
        applicableCharges: dec(r.applicable_charges), receiptItemName: text(r.purchase_receipt_item), costCenter: text(r.cost_center), legacy: r as Prisma.InputJsonObject,
      })),
    });
  }
  if (taxes.length) {
    await tx.purchaseLandedCostTax.createMany({
      data: taxes.map((r) => ({
        erpnextName: r.name!, voucherId, idx: int(r.idx), expenseAccount: text(r.expense_account), accountCurrency: text(r.account_currency),
        exchangeRate: dec(r.exchange_rate ?? "1"), description: text(r.description), amount: dec(r.amount), baseAmount: dec(r.base_amount), legacy: r as Prisma.InputJsonObject,
      })),
    });
  }
  return voucherId;
}

/**
 * update_landed_cost, on submit and on cancel (the voucher is already stored with its new docstatus): each receipt
 * row's landed cost and valuation rate, then the receipt's ledger entries cancelled and posted again.
 */
export async function applyLandedCost(tx: Tx, doc: Doc, who: { email: string; now: Date; stamp: string }): Promise<void> {
  const numbers = [...new Set(rowsOf(doc.purchase_receipts).filter((d) => str(d.receipt_document_type) === "Purchase Receipt").map((d) => str(d.receipt_document)))].sort();
  // The module's lock order (stock-post.ts lockLedger): the receipts' own rows first, then the ledger's lock.
  const ids = new Map<string, string>();
  for (const number of numbers) {
    const [r] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM purchase_receipts WHERE number = ${number} FOR UPDATE`;
    if (!r) refuse(`Purchase Receipt ${number} not found`);
    ids.set(number, r.id);
  }
  await lockLedger(tx);
  for (const number of numbers) {
    const r = { id: ids.get(number)! };
    const stored = await storedReceiptDoc(r.id, tx);
    if (!stored || stored.docStatus !== "SUBMITTED") refuse(`Purchase Receipt ${number} must be submitted`);
    const receipt = stored!.doc;
    const rows = rowsOf(receipt.items);
    if (Number(doc.docstatus) === 1) {
      // validate_asset_qty_and_status: no Asset is held here, so a fixed-asset row cannot be costed.
      for (const it of rowsOf(doc.items)) {
        if (num(it.is_fixed_asset) && str(it.receipt_document) === number) {
          refuse(`There are only 0 asset created or linked to ${number}. Please create or link ${num(it.qty)} Assets with respective document.`);
        }
      }
    }
    // The receipt's own posting must be one this module can repeat: no batch or serial numbers.
    if (rows.some((it) => str(it.batch_no) || str(it.serial_no) || str(it.rejected_serial_no))) {
      refuse(`Purchase Receipt ${number} carries batch or serial numbers; its landed cost is not posted in this module.`);
    }
    // set_landed_cost_voucher_amount
    const shares = await tx.$queryRaw<{ receipt_item: string; charges: number }[]>`
      SELECT i.receipt_item_name AS receipt_item, i.applicable_charges::float8 AS charges
      FROM purchase_landed_cost_items i JOIN purchase_landed_cost_vouchers v ON v.id = i.voucher_id
      WHERE v.doc_status = 'Submitted' AND i.receipt_document = ${number} AND i.receipt_item_name IS NOT NULL`;
    const landed = landedAmounts(shares.map((s) => ({ receiptItem: s.receipt_item, charges: s.charges })));
    const codes = [...new Set(rows.map((it) => str(it.item_code)))];
    const stock = new Set((await tx.purchaseItem.findMany({ where: { code: { in: codes }, isStockItem: true }, select: { code: true } })).map((i) => i.code));
    const isStock = (code: string) => stock.has(code);
    const withLanded: Doc = { ...receipt, items: rows.map((it) => ({ ...it, landed_cost_voucher_amount: landed.get(str(it.name)) ?? 0 })) };
    // update_valuation_rate(reset_outgoing_rate=False)
    const valued = receiptValuation(withLanded, isStock, SITE_PRECISION.currency);
    for (const it of rowsOf(valued.items)) {
      const rowId = stored!.rowIds.get(str(it.name));
      if (!rowId) continue;
      const cur = await tx.purchaseReceiptItem.findUnique({ where: { id: rowId }, select: { legacy: true } });
      await tx.purchaseReceiptItem.update({
        where: { id: rowId },
        data: {
          valuationRate: dbDecimal(num(it.valuation_rate)), landedCostVoucherAmount: dbDecimal(num(it.landed_cost_voucher_amount)),
          legacy: {
            ...((cur?.legacy ?? {}) as Record<string, unknown>), valuation_rate: dbDecimal(num(it.valuation_rate)),
            landed_cost_voucher_amount: dbDecimal(num(it.landed_cost_voucher_amount)), item_tax_amount: dbDecimal(num(it.item_tax_amount)),
          } as Prisma.InputJsonObject,
        },
      });
    }
    // update_stock_ledger as cancelled, then as submitted (via_landed_cost_voucher), later entries valued again.
    await cancelEntries(tx, "Purchase Receipt", number, who);
    await postEntries(tx, receiptStockEntries({ ...valued, name: number }, isStock), who);
  }
}

/** Cancel: nothing made from a voucher holds it. */
export async function landedCostCancelRefusal(): Promise<string | null> {
  return null;
}
