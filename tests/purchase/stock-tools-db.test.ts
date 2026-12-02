// The Tools card's postings on a real Postgres (final audit, 30-11-2026; docs/purchase/16): a Landed Cost Voucher
// re-values its receipt and posts its ledger again (cancelled and posted at the new rate, as the old site did),
// its cancellation puts it back; a Stock Reconciliation sets a warehouse's stock and its cancel undoes it; a
// Quality Inspection's submit writes itself on the receipt's row and the receipt's Submit asks for it; a draft
// receipt is deleted, duplicated and its cancelled self amended.
//
// Runs only on a LOCAL scratch database with the module's tables, e.g.
//   createdb purchase_stock_txn_test
//   DATABASE_URL=postgresql://localhost:5432/purchase_stock_txn_test npx prisma db push --schema prisma/schema.prisma --skip-generate
//   PURCHASE_LOCAL_DB_URL=postgresql://localhost:5432/purchase_stock_txn_test npx vitest run --config vitest.purchase.config.ts tests/purchase/stock-tools-db.test.ts
// Skipped without the variable (npm run test:purchase), and refused for any host that is not this machine. Every
// code it makes carries this run's suffix.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { localDatabaseRefusal } from "@/lib/purchase/migrate/target";

vi.mock("@/lib/actionLog", () => ({ logActionTx: vi.fn(async () => undefined) }));

const URL_ = process.env.PURCHASE_LOCAL_DB_URL?.trim() ?? "";
const skip = !URL_ || localDatabaseRefusal(URL_, "stock-tools-db") !== null;

type Mod = {
  db: typeof import("@/lib/purchase/server/db").db;
  save: typeof import("@/lib/purchase/stock/receipt-save");
  map: typeof import("@/lib/purchase/stock/receipt-map");
  copy: typeof import("@/lib/purchase/stock/receipt-copy");
  docs: typeof import("@/lib/purchase/doc/doc-save");
  screens: typeof import("@/lib/purchase/doc/screens");
};
type Doc = Record<string, unknown>;

describe.skipIf(skip)("the Tools card's postings (local Postgres)", () => {
  let m: Mod;
  const sfx = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const user = { id: "tools", email: "tools@test.local", name: "Tools", role: "ADMIN" as const };
  const company = "Tools Surfaces";
  let companyId = "";
  let supplierId = "";
  let seq = 0;
  const warehouse = `Stores ${sfx} - TS`;
  const screen = (doctype: string) => m.screens.DOC_SCREENS.find((s) => s.doctype === doctype)!;

  beforeAll(async () => {
    process.env.DATABASE_URL = URL_;
    process.env.DATABASE_URL_POOLED = "";
    m = {
      db: (await import("@/lib/purchase/server/db")).db,
      save: await import("@/lib/purchase/stock/receipt-save"),
      map: await import("@/lib/purchase/stock/receipt-map"),
      copy: await import("@/lib/purchase/stock/receipt-copy"),
      docs: await import("@/lib/purchase/doc/doc-save"),
      screens: await import("@/lib/purchase/doc/screens"),
    };
    const [where] = await m.db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    expect(where.db).not.toMatch(/neon/i);
    await m.db.purchaseCurrency.upsert({ where: { code: "INR" }, update: {}, create: { code: "INR", symbol: "₹", fraction: "Paisa", fractionUnits: 100, smallestCurrencyFractionValue: "0.01", numberFormat: "#,##,###.##" } });
    await m.db.purchaseUom.upsert({ where: { name: "Nos" }, update: {}, create: { name: "Nos", mustBeWholeNumber: false } });
    const c = await m.db.purchaseCompany.upsert({
      where: { code: company }, update: {},
      create: { code: company, abbr: "TS", defaultCurrency: "INR", legacy: { cost_center: `Main ${sfx} - TS`, stock_adjustment_account: `Stock Adjustment ${sfx} - TS` } },
    });
    companyId = c.id;
    await m.db.purchaseCostCenter.create({ data: { code: `Main ${sfx} - TS`, costCenterName: `Main ${sfx}`, companyId } }).catch(() => undefined);
    await m.db.purchaseAccount.create({ data: { code: `Freight ${sfx} - TS`, accountName: `Freight ${sfx}`, companyId, accountCurrency: "INR", rootType: "Expense" } });
    await m.db.purchaseAccount.create({ data: { code: `Temporary ${sfx} - TS`, accountName: `Temporary ${sfx}`, companyId, accountCurrency: "INR", rootType: "Asset" } });
    supplierId = (await m.db.purchaseSupplier.create({ data: { code: `TOOLS-SUP-${sfx}`, supplierName: `Tools Supplier ${sfx}` } })).id;
    await m.db.purchaseWarehouse.create({ data: { code: warehouse, warehouseName: `Stores ${sfx}`, companyId } });
  });

  /** A stock item and a submitted PO for `qty` of it at `rate` into the warehouse. */
  async function submittedPo(qty: number, rate: number, legacy: Doc = {}) {
    seq += 1;
    const code = `TOOLS-ITEM-${sfx}-${seq}`;
    const item = await m.db.purchaseItem.create({ data: { code, itemName: `Tools item ${seq}`, stockUom: "Nos", isStockItem: true, legacy: legacy as never } });
    const amount = String(qty * rate);
    const order = await m.db.purchaseOrder.create({
      data: {
        number: `TOOLS-PO-${sfx}-${seq}`, namingSeries: `TOOLS-PO-${sfx}-`, supplierId, supplierName: `Tools Supplier ${sfx}`, transactionDate: new Date("2026-11-20T00:00:00Z"),
        scheduleDate: new Date("2026-11-30T00:00:00Z"), companyId, currency: "INR", conversionRate: "1", docStatus: "SUBMITTED", status: "TO_RECEIVE_AND_BILL",
        workflowState: "APPROVED", total: amount, netTotal: amount, grandTotal: amount, baseGrandTotal: amount,
        items: {
          create: [{
            idx: 1, itemId: item.id, itemCode: code, itemName: `Tools item ${seq}`, qty: String(qty), uom: "Nos", stockUom: "Nos", conversionFactor: "1",
            stockQty: String(qty), rate: String(rate), amount, baseRate: String(rate), baseAmount: amount, netRate: String(rate), netAmount: amount,
            baseNetRate: String(rate), baseNetAmount: amount, scheduleDate: new Date("2026-11-30T00:00:00Z"), warehouseId: (await m.db.purchaseWarehouse.findUniqueOrThrow({ where: { code: warehouse } })).id,
          }],
        },
      },
      select: { id: true, number: true },
    });
    return { ...order, itemCode: code };
  }

  async function draftReceipt(orderId: string) {
    const made = await m.map.receiptFromOrder(orderId);
    if (!made.ok) throw new Error(made.error);
    const r = await m.save.saveReceipt(user, { id: null, doc: made.doc, modified: null });
    if (!r.ok) throw new Error(r.error);
    return { ...r.value, doc: (await m.save.storedReceiptDoc(r.value.id))!.doc };
  }
  async function submittedReceipt(orderId: string) {
    const pr = await draftReceipt(orderId);
    const s = await m.save.saveReceipt(user, { id: pr.id, doc: pr.doc, modified: pr.modified, submit: true });
    if (!s.ok) throw new Error(s.error);
    return { ...pr, modified: s.value.modified, doc: (await m.save.storedReceiptDoc(pr.id))!.doc };
  }
  const active = (voucherNo: string) => m.db.purchaseStockLedgerEntry.findMany({ where: { voucherNo, isCancelled: false }, orderBy: { createdAt: "asc" } });
  const bin = async (itemCode: string) => {
    const b = await m.db.purchaseBin.findFirst({ where: { itemCode, warehouseCode: warehouse } });
    return Object.fromEntries(["actual_qty", "stock_value", "valuation_rate"].map((k) => [k, Number(((b?.legacy ?? {}) as Record<string, string>)[k])]));
  };

  it("a Landed Cost Voucher re-values its receipt, posts it again, and its cancel puts it back", async () => {
    const po = await submittedPo(22.5, 575);
    const pr = await submittedReceipt(po.id);
    expect((await active(pr.number)).map((e) => Number(e.incomingRate))).toEqual([575]);
    const lcv = screen("Landed Cost Voucher");
    const base = m.docs.newDoc(lcv);
    const doc: Doc = {
      ...base, company, distribute_charges_based_on: "Amount",
      purchase_receipts: [{ name: `r${sfx}`, idx: 1, receipt_document_type: "Purchase Receipt", receipt_document: pr.number }],
      taxes: [{ name: `t${sfx}`, idx: 1, expense_account: `Freight ${sfx} - TS`, description: "Freight", amount: 1000 }],
      items: [],
    };
    const saved = await m.docs.saveDoc(user, lcv, { id: null, doc, modified: null });
    if (!saved.ok) throw new Error(saved.error);
    const stored = await m.db.purchaseLandedCostVoucher.findUniqueOrThrow({ where: { id: saved.value.id }, include: { items: true, receipts: true } });
    expect(stored.items.map((i) => [i.itemCode, Number(i.amount), Number(i.applicableCharges)])).toEqual([[po.itemCode, 12937.5, 1000]]);
    expect(stored.receipts[0].supplierCode).toBe(`TOOLS-SUP-${sfx}`);

    const draft = (await m.db.purchaseLandedCostVoucher.findUniqueOrThrow({ where: { id: saved.value.id }, select: { legacy: true } })).legacy as Doc;
    const submitDoc = { ...doc, name: saved.value.name, items: stored.items.map((i) => i.legacy) };
    const sub = await m.docs.saveDoc(user, lcv, { id: saved.value.id, doc: submitDoc, modified: String(draft.modified), submit: true });
    if (!sub.ok) throw new Error(sub.error);

    const row = await m.db.purchaseReceiptItem.findFirstOrThrow({ where: { receipt: { number: pr.number } } });
    expect([Number(row.landedCostVoucherAmount), Number(row.valuationRate)]).toEqual([1000, 619.444444]);
    const entries = await active(pr.number);
    expect(entries.map((e) => [Number(e.actualQty), Number(e.incomingRate)])).toEqual([[22.5, 619.444444]]);
    expect(await m.db.purchaseStockLedgerEntry.count({ where: { voucherNo: pr.number, isCancelled: true } })).toBe(2); // the first entry and its reversal
    expect((await bin(po.itemCode)).stock_value).toBeCloseTo(13937.5, 2);

    // The receipt cannot be cancelled while the voucher holds it.
    const held = await m.save.cancelReceipt(user, { id: pr.id, modified: null });
    expect(held.ok ? "" : held.error).toMatch(/Landed Cost Voucher/);

    const c = await m.docs.changeDocStatus(user, lcv, { id: saved.value.id, modified: sub.value.modified, action: "cancel" });
    if (!c.ok) throw new Error(c.error);
    const back = await m.db.purchaseReceiptItem.findFirstOrThrow({ where: { receipt: { number: pr.number } } });
    expect([Number(back.landedCostVoucherAmount), Number(back.valuationRate)]).toEqual([0, 575]);
    expect((await active(pr.number)).map((e) => Number(e.incomingRate))).toEqual([575]);
    expect((await bin(po.itemCode)).stock_value).toBeCloseTo(12937.5, 2);
  });

  it("a Stock Reconciliation sets the stock at its rate, and its cancel undoes it", async () => {
    const po = await submittedPo(40, 2500);
    await submittedReceipt(po.id);
    const sr = screen("Stock Reconciliation");
    const doc: Doc = {
      ...m.docs.newDoc(sr), company, purpose: "Stock Reconciliation", custom_supplier: `TOOLS-SUP-${sfx}`, expense_account: `Temporary ${sfx} - TS`,
      items: [{ name: `s${sfx}`, idx: 1, item_code: po.itemCode, warehouse, qty: 100, valuation_rate: 2800 }],
    };
    const saved = await m.docs.saveDoc(user, sr, { id: null, doc, modified: null });
    if (!saved.ok) throw new Error(saved.error);
    const stored = await m.db.purchaseStockReconciliation.findUniqueOrThrow({ where: { id: saved.value.id }, include: { items: true } });
    expect(stored.items.map((i) => [Number(i.currentQty), Number(i.currentValuationRate), Number(i.amountDifference)])).toEqual([[40, 2500, 180000]]);
    expect(Number(stored.differenceAmount)).toBe(180000);
    const sub = await m.docs.saveDoc(user, sr, { id: saved.value.id, doc: { ...doc, name: saved.value.name, items: stored.items.map((i) => i.legacy) }, modified: saved.value.modified, submit: true });
    if (!sub.ok) throw new Error(sub.error);
    const e = await active(saved.value.name);
    expect(e.map((x) => [Number(x.actualQty), Number(x.qtyAfterTransaction), Number(x.valuationRate), Number(x.stockValueDifference)])).toEqual([[0, 100, 2800, 180000]]);
    expect(await bin(po.itemCode)).toMatchObject({ actual_qty: 100, valuation_rate: 2800 });

    const nothing = await m.docs.saveDoc(user, sr, { id: null, doc: { ...doc, items: [{ name: `n${sfx}`, idx: 1, item_code: po.itemCode, warehouse, qty: 100, valuation_rate: 2800 }] }, modified: null });
    expect(nothing.ok ? "" : nothing.error).toBe("None of the items have any change in quantity or value.");

    const c = await m.docs.changeDocStatus(user, sr, { id: saved.value.id, modified: sub.value.modified, action: "cancel" });
    if (!c.ok) throw new Error(c.error);
    expect(await active(saved.value.name)).toHaveLength(0);
    expect(await bin(po.itemCode)).toMatchObject({ actual_qty: 40, valuation_rate: 2500 });
  });

  it("an item inspected before purchase stops the receipt until an accepted inspection is submitted on its row", async () => {
    const po = await submittedPo(10, 100, { inspection_required_before_purchase: "1" });
    const pr = await draftReceipt(po.id);
    const refused = await m.save.saveReceipt(user, { id: pr.id, doc: pr.doc, modified: pr.modified, submit: true });
    expect(refused.ok ? "" : refused.error).toBe(`Row #1: Quality Inspection is required for Item ${po.itemCode}`);

    const qi = screen("Quality Inspection");
    const made = await m.docs.saveDoc(user, qi, {
      id: null, modified: null,
      doc: { ...m.docs.newDoc(qi), inspection_type: "Incoming", inspected_by: user.email, reference_type: "Purchase Receipt", reference_name: pr.number, item_code: po.itemCode, sample_size: 10 },
    });
    if (!made.ok) throw new Error(made.error);
    const before = await m.db.purchaseReceiptItem.findFirstOrThrow({ where: { receipt: { number: pr.number } } });
    expect(before.qualityInspection).toBeNull();
    const q = await m.db.purchaseQualityInspection.findUniqueOrThrow({ where: { id: made.value.id } });
    const sub = await m.docs.saveDoc(user, qi, { id: made.value.id, doc: { ...(q.legacy as Doc), readings: [] }, modified: made.value.modified, submit: true });
    if (!sub.ok) throw new Error(sub.error);
    const after = await m.db.purchaseReceiptItem.findFirstOrThrow({ where: { receipt: { number: pr.number } } });
    expect(after.qualityInspection).toBe(made.value.name);

    // The receipt's form moved on (its Last Updated On): read again, then it submits.
    const fresh = (await m.save.storedReceiptDoc(pr.id))!;
    const ok = await m.save.saveReceipt(user, { id: pr.id, doc: fresh.doc, modified: String(fresh.doc.modified), submit: true });
    expect(ok.ok ? "" : ok.error).toBe("");

    // Cancelling the inspection takes it off the row again.
    const c = await m.docs.changeDocStatus(user, qi, { id: made.value.id, modified: sub.value.modified, action: "cancel" });
    if (!c.ok) throw new Error(c.error);
    expect((await m.db.purchaseReceiptItem.findFirstOrThrow({ where: { receipt: { number: pr.number } } })).qualityInspection).toBeNull();
  });

  it("a draft receipt is deleted; a cancelled one amends as <name>-1 and is then not deleted while its amendment names it", async () => {
    const po = await submittedPo(5, 10);
    const draft = await draftReceipt(po.id);
    expect(await m.copy.deleteReceipt(user, draft.id)).toEqual({ ok: true, value: { number: draft.number } });
    expect(await m.db.purchaseReceipt.findUnique({ where: { id: draft.id } })).toBeNull();

    const pr = await submittedReceipt(po.id);
    expect(await m.copy.deleteReceipt(user, pr.id)).toEqual({ ok: false, error: "Submitted Record cannot be deleted. You must Cancel it first." });
    expect(await m.save.cancelReceipt(user, { id: pr.id, modified: null })).toMatchObject({ ok: true });
    const copy = await m.copy.receiptCopyDoc(pr.id, "amend");
    if (!copy.ok) throw new Error(copy.error);
    const amended = await m.save.saveReceipt(user, { id: null, doc: copy.doc, modified: null, amendFrom: pr.id });
    if (!amended.ok) throw new Error(amended.error);
    expect(amended.value.number).toBe(`${pr.number}-1`);
    const again = await m.save.saveReceipt(user, { id: null, doc: copy.doc, modified: null, amendFrom: pr.id });
    expect(again.ok ? "" : again.error).toBe(`Purchase Receipt ${pr.number}-1 already exists`);
    expect(await m.copy.deleteReceipt(user, pr.id)).toEqual({ ok: false, error: `Cannot delete or cancel because Purchase Receipt ${pr.number} is linked with Purchase Receipt ${pr.number}-1` });

    const dup = await m.copy.receiptCopyDoc(amended.value.id, "duplicate");
    expect(dup.ok && dup.doc.amended_from).toBeFalsy();
  });

  it("the Connections of a Material Request and a Delivery Note read their links (nothing names these)", async () => {
    const c = await import("@/lib/purchase/stock/txn-connections");
    const mr = await c.materialRequestConnections(m.db, `NO-MR-${sfx}`);
    expect(mr.map((g) => g.label)).toEqual(["Reference", "Stock", "Manufacturing", "Internal Transfer", "Accounting Dimensions"]);
    expect(mr.flatMap((g) => g.items.map((i) => i.count))).toEqual(mr.flatMap((g) => g.items.map(() => 0)));
    const dn = await c.deliveryNoteConnections(m.db, `NO-DN-${sfx}`);
    expect(dn.map((g) => g.label)).toEqual(["Related", "Reference", "Returns", "Subscription", "Internal Transfer"]);
    expect(dn.flatMap((g) => g.items.map((i) => i.count)).every((n) => n === 0)).toBe(true);
  });
});
