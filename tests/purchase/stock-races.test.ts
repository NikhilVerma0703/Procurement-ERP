// ERP merge review, 25 Nov 2026 — receipts, gate entries and POs on a real Postgres, two connections at
// once: C1 (a receipt's or gate entry's row locked before its status checks), C2 (two receipts against
// one PO keep both quantities), D (a PO is not cancelled under a submitted receipt or gate entry), E (a
// typed posting time such as 9:30 submits) and G (a PO's actions refresh its Bins).
//
// Runs only on a LOCAL scratch database with the module's tables (scripts/0159 + 0167), e.g. a copy of
// the rehearsed schema:
//   createdb -h /tmp/claude-pg-0166 -p 55432 -U postgres -T erp purchase_races
//   PURCHASE_LOCAL_DB_URL='postgresql://postgres@localhost:55432/purchase_races?host=/tmp/claude-pg-0166' \
//     npx vitest run --config vitest.purchase.config.ts tests/purchase/stock-races.test.ts
// Every code it makes carries this run's suffix, so it can run again on the same copy. Skipped without
// the variable (npm run test:purchase), and refused for any host that is not this machine.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { localDatabaseRefusal } from "@/lib/purchase/migrate/target";

// The ERP's action_log (server/audit.ts logPurchaseDelete) reaches next-auth, which vitest cannot load;
// nothing here deletes, so it is stubbed as tests/purchase/delete-audit.test.ts stubs it.
vi.mock("@/lib/actionLog", () => ({ logActionTx: vi.fn(async () => undefined) }));

const URL_ = process.env.PURCHASE_LOCAL_DB_URL?.trim() ?? "";
const skip = !URL_ || localDatabaseRefusal(URL_, "stock-races") !== null;

type Mod = {
  db: typeof import("@/lib/purchase/server/db").db;
  save: typeof import("@/lib/purchase/stock/receipt-save");
  map: typeof import("@/lib/purchase/stock/receipt-map");
  gate: typeof import("@/lib/purchase/stock/gate-entry-save");
  po: typeof import("@/lib/purchase/orders/transitions");
  post: typeof import("@/lib/purchase/stock/stock-post");
};

describe.skipIf(skip)("receipts, gate entries and POs at the same moment (local Postgres)", () => {
  let m: Mod;
  const sfx = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const user = { id: "race", email: "race@test.local", name: "Race", role: "ADMIN" as const };
  let companyId = "";
  let supplierId = "";
  let warehouseId = "";
  let poSeq = 0;

  beforeAll(async () => {
    process.env.DATABASE_URL = URL_;
    process.env.DATABASE_URL_POOLED = "";
    m = {
      db: (await import("@/lib/purchase/server/db")).db,
      save: await import("@/lib/purchase/stock/receipt-save"),
      map: await import("@/lib/purchase/stock/receipt-map"),
      gate: await import("@/lib/purchase/stock/gate-entry-save"),
      po: await import("@/lib/purchase/orders/transitions"),
      post: await import("@/lib/purchase/stock/stock-post"),
    };
    const [where] = await m.db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    expect(where.db).not.toMatch(/neon/i);
    await m.db.purchaseCurrency.upsert({ where: { code: "INR" }, update: {}, create: { code: "INR", symbol: "₹", fraction: "Paisa", fractionUnits: 100, smallestCurrencyFractionValue: "0.01", numberFormat: "#,##,###.##" } });
    await m.db.purchaseUom.upsert({ where: { name: "Nos" }, update: {}, create: { name: "Nos", mustBeWholeNumber: true } });
    const company = await m.db.purchaseCompany.upsert({ where: { code: "Race Surfaces" }, update: {}, create: { code: "Race Surfaces", abbr: "RS", defaultCurrency: "INR" } });
    companyId = company.id;
    supplierId = (await m.db.purchaseSupplier.create({ data: { code: `RACE-SUP-${sfx}`, supplierName: `Race Supplier ${sfx}` } })).id;
    warehouseId = (await m.db.purchaseWarehouse.create({ data: { code: `Stores ${sfx} - RS`, warehouseName: `Stores ${sfx}`, companyId } })).id;
  });

  /** A new stock item (its own Bins), and a submitted PO for `qty` of it at 100 into the warehouse. */
  async function submittedPo(qty: number, o: { warehouse?: boolean; stock?: boolean; draft?: boolean } = {}) {
    poSeq += 1;
    const code = `RACE-ITEM-${sfx}-${poSeq}`;
    const item = await m.db.purchaseItem.create({ data: { code, itemName: `Race item ${poSeq}`, stockUom: "Nos", isStockItem: o.stock ?? true } });
    const number = `RACE-PO-${sfx}-${poSeq}`;
    const order = await m.db.purchaseOrder.create({
      data: {
        number, namingSeries: `RACE-PO-${sfx}-`, supplierId, supplierName: `Race Supplier ${sfx}`, transactionDate: new Date("2026-11-20T00:00:00Z"),
        scheduleDate: new Date("2026-11-30T00:00:00Z"), companyId, currency: "INR", conversionRate: "1", docStatus: o.draft ? "DRAFT" : "SUBMITTED", status: o.draft ? "DRAFT" : "TO_RECEIVE_AND_BILL",
        workflowState: o.draft ? "CREATED" : "APPROVED", total: String(qty * 100), netTotal: String(qty * 100), grandTotal: String(qty * 100), baseGrandTotal: String(qty * 100),
        items: {
          create: [{
            idx: 1, itemId: item.id, itemCode: code, itemName: `Race item ${poSeq}`, qty: String(qty), uom: "Nos", stockUom: "Nos", conversionFactor: "1",
            stockQty: String(qty), rate: "100", amount: String(qty * 100), baseRate: "100", baseAmount: String(qty * 100), netRate: "100", netAmount: String(qty * 100),
            baseNetRate: "100", baseNetAmount: String(qty * 100), scheduleDate: new Date("2026-11-30T00:00:00Z"), warehouseId: o.warehouse === false ? null : warehouseId,
          }],
        },
      },
      select: { id: true, number: true, updatedAt: true },
    });
    return { ...order, itemCode: code, warehouse: `Stores ${sfx} - RS` };
  }

  /** A saved draft receipt of `qty` from the PO (its Create › Purchase Receipt), with `extra` over it. */
  async function draftReceipt(orderId: string, qty: number, extra: Record<string, unknown> = {}) {
    const made = await m.map.receiptFromOrder(orderId);
    if (!made.ok) throw new Error(made.error);
    const doc = { ...made.doc, ...extra, items: (made.doc.items as Record<string, unknown>[]).map((r) => ({ ...r, qty, received_qty: qty, stock_qty: qty, received_stock_qty: qty })) };
    const r = await m.save.saveReceipt(user, { id: null, doc, modified: null });
    if (!r.ok) throw new Error(r.error);
    const stored = (await m.save.storedReceiptDoc(r.value.id))!;
    return { ...r.value, doc: stored.doc };
  }

  const submit = (r: { id: string; doc: Record<string, unknown>; modified: string }) => m.save.saveReceipt(user, { id: r.id, doc: r.doc, modified: r.modified, submit: true });
  const entriesOf = (number: string) => m.db.purchaseStockLedgerEntry.findMany({ where: { voucherNo: number, isCancelled: false } });
  const poLine = async (orderId: string) => m.db.purchaseOrderItem.findFirstOrThrow({ where: { orderId }, select: { receivedQty: true } });
  const binOf = (itemCode: string, warehouse: string) => m.db.purchaseBin.findFirst({ where: { itemCode, warehouseCode: warehouse } });
  const legacyNum = (bin: { legacy: unknown } | null, k: string) => Number(((bin?.legacy ?? {}) as Record<string, string>)[k] ?? NaN);

  it("C1: two Submits of one draft at once — one posts, the other is refused; the ledger has the receipt once", async () => {
    const po = await submittedPo(10);
    const pr = await draftReceipt(po.id, 4);
    const results = await Promise.all([submit(pr), submit(pr)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const refused = results.find((r) => !r.ok);
    expect(refused && !refused.ok && refused.error).toMatch(/Cannot edit a submitted Purchase Receipt|modified after you have opened it/);
    expect(await entriesOf(pr.number)).toHaveLength(1);
    expect(Number((await poLine(po.id)).receivedQty)).toBe(4);
  });

  it("C1: a Save and a Submit at once never leave a draft holding ledger entries", async () => {
    for (let round = 0; round < 3; round++) {
      const po = await submittedPo(10);
      const pr = await draftReceipt(po.id, 2);
      await Promise.all([m.save.saveReceipt(user, { id: pr.id, doc: pr.doc, modified: pr.modified }), submit(pr)]);
      const after = await m.db.purchaseReceipt.findUniqueOrThrow({ where: { id: pr.id }, select: { docStatus: true } });
      const entries = await entriesOf(pr.number);
      expect(after.docStatus === "SUBMITTED" ? entries.length : 0).toBe(entries.length);
      expect(after.docStatus === "SUBMITTED" ? 1 : 0).toBe(entries.length);
    }
  });

  it("C1: a cancel overlapping a cancel reverses the ledger once", async () => {
    const po = await submittedPo(10);
    const pr = await draftReceipt(po.id, 3);
    const s = await submit(pr);
    expect(s.ok).toBe(true);
    const modified = s.ok ? s.value.modified : null;
    const results = await Promise.all([m.save.cancelReceipt(user, { id: pr.id, modified }), m.save.cancelReceipt(user, { id: pr.id, modified })]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await m.db.purchaseStockLedgerEntry.count({ where: { voucherNo: pr.number } })).toBe(2); // the entry and its one reversal
    expect(Number((await poLine(po.id)).receivedQty)).toBe(0);
  });

  it("C2: two receipts against one PO submitted at once — the PO keeps both quantities", async () => {
    for (let round = 0; round < 3; round++) {
      const po = await submittedPo(10);
      const a = await draftReceipt(po.id, 3);
      const b = await draftReceipt(po.id, 4);
      const results = await Promise.all([submit(a), submit(b)]);
      expect(results.map((r) => r.ok)).toEqual([true, true]);
      expect(Number((await poLine(po.id)).receivedQty)).toBe(7);
      const o = await m.db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, select: { perReceived: true } });
      expect(Number(o.perReceived)).toBe(70);
      const bin = await binOf(po.itemCode, po.warehouse);
      expect(legacyNum(bin, "actual_qty")).toBe(7);
      expect(legacyNum(bin, "ordered_qty")).toBe(3);
    }
  });

  it("C2: two cancels of receipts against one PO at once — the PO gives back both quantities", async () => {
    const po = await submittedPo(10);
    const a = await draftReceipt(po.id, 3);
    const b = await draftReceipt(po.id, 4);
    const sa = await submit(a);
    const sb = await submit(b);
    expect([sa.ok, sb.ok]).toEqual([true, true]);
    const results = await Promise.all([
      m.save.cancelReceipt(user, { id: a.id, modified: sa.ok ? sa.value.modified : null }),
      m.save.cancelReceipt(user, { id: b.id, modified: sb.ok ? sb.value.modified : null }),
    ]);
    expect(results.map((r) => r.ok)).toEqual([true, true]);
    expect(Number((await poLine(po.id)).receivedQty)).toBe(0);
    expect(legacyNum(await binOf(po.itemCode, po.warehouse), "ordered_qty")).toBe(10);
  });

  it("D: a PO is not cancelled while a receipt made here, or a gate entry, is submitted against it", async () => {
    const po = await submittedPo(10);
    const pr = await draftReceipt(po.id, 5);
    const s = await submit(pr);
    expect(s.ok).toBe(true);
    const refused = await m.po.cancelOrder(user, { id: po.id });
    expect(refused).toEqual({ ok: false, error: `Cannot delete or cancel because Purchase Order ${po.number} is linked with Purchase Receipt ${pr.number}` });
    expect(await m.save.cancelReceipt(user, { id: pr.id, modified: null })).toMatchObject({ ok: true });

    const made = await m.gate.gateEntryFromPo(po.number);
    expect(made.ok).toBe(true);
    const ge = await m.gate.saveGateEntry(user, {
      id: null, modified: null,
      doc: { ...m.gate.blankGateEntry(), naming_series: "GE-25-26-.#####", po_no: po.number, vehicle_no: "TN 01 AB 1234", ...(made.ok ? { supplier: made.value.supplier, po_date: made.value.po_date, items: made.value.items.map((r) => ({ ...r, item_qty: 2 })) } : {}) },
    });
    if (!ge.ok) throw new Error(ge.error);
    expect(await m.gate.submitGateEntry(user, { id: ge.value.id, modified: null })).toMatchObject({ ok: true });
    expect(await m.po.cancelOrder(user, { id: po.id })).toEqual({ ok: false, error: `Cannot delete or cancel because Purchase Order ${po.number} is linked with Gate Entry ${ge.value.number}` });
    expect(await m.gate.cancelGateEntry(user, { id: ge.value.id, modified: null })).toMatchObject({ ok: true });

    // Nothing submitted holds it now: it cancels, and its Bin no longer counts it as ordered.
    expect(await m.po.cancelOrder(user, { id: po.id })).toEqual({ ok: true });
    expect(legacyNum(await binOf(po.itemCode, po.warehouse), "ordered_qty")).toBe(0);
  });

  it("D: the import's links still refuse, except a receipt this module holds and has cancelled", async () => {
    const po = await submittedPo(10);
    const pr = await draftReceipt(po.id, 2);
    const s = await submit(pr);
    expect(await m.save.cancelReceipt(user, { id: pr.id, modified: s.ok ? s.value.modified : null })).toMatchObject({ ok: true });
    // The import's snapshot still calls the (now cancelled) receipt "To Bill": the receipts table decides.
    await m.db.purchaseOrderLink.create({ data: { orderId: po.id, docType: "Purchase Receipt", docName: pr.number, docStatus: "To Bill" } });
    // A receipt of the old site the module does not hold, and an invoice: refused as before, by name.
    await m.db.purchaseOrderLink.create({ data: { orderId: po.id, docType: "Purchase Receipt", docName: `OLD-PR-${sfx}`, docStatus: "Completed" } });
    await m.db.purchaseOrderLink.create({ data: { orderId: po.id, docType: "Purchase Invoice", docName: `OLD-PINV-${sfx}`, docStatus: "Paid" } });
    expect(await m.po.cancelOrder(user, { id: po.id })).toEqual({ ok: false, error: `Cannot delete or cancel because Purchase Order ${po.number} is linked with Purchase Invoice OLD-PINV-${sfx}` });
    await m.db.purchaseOrderLink.deleteMany({ where: { orderId: po.id, docType: "Purchase Invoice" } });
    expect(await m.po.cancelOrder(user, { id: po.id })).toEqual({ ok: false, error: `Cannot delete or cancel because Purchase Order ${po.number} is linked with Purchase Receipt OLD-PR-${sfx}` });
    await m.db.purchaseOrderLink.deleteMany({ where: { orderId: po.id, docName: `OLD-PR-${sfx}` } });
    expect(await m.po.cancelOrder(user, { id: po.id })).toEqual({ ok: true });
  });

  it("D: a PO cancel and a receipt's Submit at once — never a cancelled PO under a submitted receipt", async () => {
    for (let round = 0; round < 3; round++) {
      const po = await submittedPo(10);
      const pr = await draftReceipt(po.id, 5);
      const [cancel, sub] = await Promise.all([m.po.cancelOrder(user, { id: po.id }), submit(pr)]);
      const o = await m.db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, select: { docStatus: true } });
      const r = await m.db.purchaseReceipt.findUniqueOrThrow({ where: { id: pr.id }, select: { docStatus: true } });
      expect(cancel.ok !== sub.ok).toBe(true);
      expect([o.docStatus, r.docStatus]).toEqual(cancel.ok ? ["CANCELLED", "DRAFT"] : ["SUBMITTED", "SUBMITTED"]);
    }
  });

  it("D: a PO cancel and a gate entry's Submit at once — never a cancelled PO under a submitted gate entry", async () => {
    for (let round = 0; round < 3; round++) {
      const po = await submittedPo(10);
      const made = await m.gate.gateEntryFromPo(po.number);
      if (!made.ok) throw new Error(made.error);
      const ge = await m.gate.saveGateEntry(user, {
        id: null, modified: null,
        doc: { ...m.gate.blankGateEntry(), naming_series: "GE-25-26-.#####", po_no: po.number, vehicle_no: "TN 01", supplier: made.value.supplier, po_date: made.value.po_date, items: made.value.items.map((r) => ({ ...r, item_qty: 1 })) },
      });
      if (!ge.ok) throw new Error(ge.error);
      const [cancel, sub] = await Promise.all([m.po.cancelOrder(user, { id: po.id }), m.gate.submitGateEntry(user, { id: ge.value.id, modified: null })]);
      const o = await m.db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, select: { docStatus: true } });
      const g = await m.db.purchaseGateEntry.findUniqueOrThrow({ where: { id: ge.value.id }, select: { docStatus: true } });
      expect(cancel.ok !== sub.ok).toBe(true);
      expect([o.docStatus, g.docStatus]).toEqual(cancel.ok ? ["CANCELLED", "DRAFT"] : ["SUBMITTED", "SUBMITTED"]);
    }
  });

  it("C1: a gate entry's two Submits at once — one submits, the other is told it already is", async () => {
    const po = await submittedPo(10);
    const made = await m.gate.gateEntryFromPo(po.number);
    if (!made.ok) throw new Error(made.error);
    const ge = await m.gate.saveGateEntry(user, {
      id: null, modified: null,
      doc: { ...m.gate.blankGateEntry(), naming_series: "GE-25-26-.#####", po_no: po.number, vehicle_no: "TN 02", supplier: made.value.supplier, po_date: made.value.po_date, items: made.value.items.map((r) => ({ ...r, item_qty: 1 })) },
    });
    if (!ge.ok) throw new Error(ge.error);
    const results = await Promise.all([m.gate.submitGateEntry(user, { id: ge.value.id, modified: null }), m.gate.submitGateEntry(user, { id: ge.value.id, modified: null })]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: `Gate Entry ${ge.value.number} is already submitted.` });
  });

  it("C1: a gate entry's Cancel and its receipt's Submit at once — never a cancelled entry under a submitted receipt", async () => {
    for (let round = 0; round < 3; round++) {
      const po = await submittedPo(10);
      const made = await m.gate.gateEntryFromPo(po.number);
      if (!made.ok) throw new Error(made.error);
      const ge = await m.gate.saveGateEntry(user, {
        id: null, modified: null,
        doc: { ...m.gate.blankGateEntry(), naming_series: "GE-25-26-.#####", po_no: po.number, vehicle_no: "TN 03", supplier: made.value.supplier, po_date: made.value.po_date, items: made.value.items.map((r) => ({ ...r, item_qty: 2 })) },
      });
      if (!ge.ok) throw new Error(ge.error);
      expect(await m.gate.submitGateEntry(user, { id: ge.value.id, modified: null })).toMatchObject({ ok: true });
      const pr = await draftReceipt(po.id, 2, { gate_entry: ge.value.number });
      const [cancel, sub] = await Promise.all([m.gate.cancelGateEntry(user, { id: ge.value.id, modified: null }), submit(pr)]);
      const g = await m.db.purchaseGateEntry.findUniqueOrThrow({ where: { id: ge.value.id }, select: { docStatus: true, receiptNumber: true } });
      const r = await m.db.purchaseReceipt.findUniqueOrThrow({ where: { id: pr.id }, select: { docStatus: true } });
      expect(cancel.ok !== sub.ok).toBe(true);
      if (cancel.ok) {
        expect([g.docStatus, r.docStatus, g.receiptNumber]).toEqual(["CANCELLED", "DRAFT", null]);
        expect(sub).toEqual({ ok: false, error: `Cannot link cancelled document: Gate Entry ${ge.value.number}` });
      } else {
        expect([g.docStatus, r.docStatus, g.receiptNumber]).toEqual(["SUBMITTED", "SUBMITTED", pr.number]);
      }
    }
  });

  it("E: a typed posting time of 9:30 or 10:30 submits, posted as 09:30:00; a time that is none is refused cleanly", async () => {
    const po = await submittedPo(10);
    const pr = await draftReceipt(po.id, 1, { set_posting_time: 1, posting_date: "2026-11-24", posting_time: "9:30" });
    expect(pr.doc.posting_time).toBe("09:30:00");
    const s = await submit(pr);
    expect(s).toMatchObject({ ok: true });
    const [e] = await entriesOf(pr.number);
    expect(e.postingTime).toBe("09:30:00.000000");
    expect(e.postingDateTime.toISOString()).toBe("2026-11-24T04:00:00.000Z"); // 09:30 IST

    // A draft stored before the check (its time as typed) still submits: the ledger's parse pads it.
    const old = await draftReceipt(po.id, 1, { set_posting_time: 1, posting_date: "2026-11-24", posting_time: "10:30" });
    const row = await m.db.purchaseReceipt.findUniqueOrThrow({ where: { id: old.id }, select: { legacy: true } });
    await m.db.purchaseReceipt.update({ where: { id: old.id }, data: { postingTime: "10:30", legacy: { ...(row.legacy as Record<string, unknown>), posting_time: "10:30" } } });
    const reread = (await m.save.storedReceiptDoc(old.id))!;
    expect(reread.doc.posting_time).toBe("10:30");
    expect(await submit({ ...old, doc: reread.doc })).toMatchObject({ ok: true });
    expect((await entriesOf(old.number))[0].postingTime).toBe("10:30:00.000000");

    // "25:00" fits the form's pattern but is no time of day: refused at save, as validate_posting_time did.
    const made = await m.map.receiptFromOrder(po.id);
    if (!made.ok) throw new Error(made.error);
    const bad = await m.save.saveReceipt(user, { id: null, modified: null, doc: { ...made.doc, set_posting_time: 1, posting_time: "25:00" } });
    expect(bad).toEqual({ ok: false, error: "Invalid Posting Time", fieldErrors: { posting_time: "Invalid Posting Time" } });

    // And the ledger's own parse refuses one for the user (StockPostingError), never "Not a datetime".
    await expect(
      m.db.$transaction((tx) =>
        m.post.postEntries(tx, [{ itemCode: po.itemCode, warehouse: po.warehouse, company: "Race Surfaces", stockUom: "Nos", actualQty: 1, incomingRate: 100, voucherType: "Purchase Receipt", voucherNo: "X", voucherDetailNo: "x", postingDate: "2026-11-24", postingTime: "9.30" }], { email: user.email, now: new Date() }),
      ),
    ).rejects.toBeInstanceOf(m.post.StockPostingError);
  });

  it("G: Close, Hold, Resume, Re-open and Cancel refresh the PO's Bin (ordered and projected qty)", async () => {
    const po = await submittedPo(10);
    const ordered = async () => {
      const b = await binOf(po.itemCode, po.warehouse);
      return [legacyNum(b, "ordered_qty"), legacyNum(b, "projected_qty")];
    };
    expect(await binOf(po.itemCode, po.warehouse)).toBeNull();
    expect(await m.po.holdOrder(user, { id: po.id }, "waiting for the drawing")).toEqual({ ok: true });
    expect(await ordered()).toEqual([10, 10]); // On Hold still counts (get_ordered_qty leaves out Closed and Delivered); the Bin is made
    expect(await m.po.resumeOrder(user, { id: po.id })).toEqual({ ok: true });
    expect(await ordered()).toEqual([10, 10]);
    expect(await m.po.closeOrder(user, { id: po.id })).toEqual({ ok: true });
    expect(await ordered()).toEqual([0, 0]);
    expect(await m.po.reopenOrder(user, { id: po.id })).toEqual({ ok: true });
    expect(await ordered()).toEqual([10, 10]);
    expect(await m.po.cancelOrder(user, { id: po.id })).toEqual({ ok: true });
    expect(await ordered()).toEqual([0, 0]);
  });

  it("G: Approve fills the Bin; Update Items refreshes the rows it changes, drops or adds", async () => {
    const po = await submittedPo(10, { draft: true });
    const approved = await m.po.submitOrder(user, { id: po.id }, "approve");
    expect(approved).toEqual({ ok: true });
    const bin = () => binOf(po.itemCode, po.warehouse);
    expect(legacyNum(await bin(), "ordered_qty")).toBe(10);

    // Update Items: the first row to 12, and a row of a second item added — then that row dropped again.
    const second = await m.db.purchaseItem.create({ data: { code: `${po.itemCode}-B`, itemName: "Race item B", stockUom: "Nos", isStockItem: true } });
    await m.db.purchaseItemDefault.create({ data: { itemId: second.id, companyId, defaultWarehouseId: warehouseId } });
    const rows = await m.db.purchaseOrderItem.findMany({ where: { orderId: po.id }, orderBy: { idx: "asc" } });
    const up = await m.po.updateOrderItems(user, { id: po.id }, [
      { docname: rows[0].id, itemCode: po.itemCode, scheduleDate: "2026-11-30", uom: "Nos", conversionFactor: 1, qty: 12, rate: 100 },
      { itemCode: second.code, scheduleDate: "2026-11-30", uom: "Nos", conversionFactor: 1, qty: 5, rate: 50 },
    ]);
    expect(up).toEqual({ ok: true });
    expect(legacyNum(await bin(), "ordered_qty")).toBe(12);
    const added = await m.db.purchaseOrderItem.findFirstOrThrow({ where: { orderId: po.id, itemCode: second.code }, select: { id: true, warehouse: { select: { code: true } } } });
    expect(added.warehouse?.code).toBe(po.warehouse); // the item's default warehouse (set_order_defaults)
    expect(legacyNum(await binOf(second.code, po.warehouse), "ordered_qty")).toBe(5);
    const kept = await m.db.purchaseOrderItem.findFirstOrThrow({ where: { orderId: po.id, itemCode: po.itemCode }, select: { id: true } });
    expect(await m.po.updateOrderItems(user, { id: po.id }, [{ docname: kept.id, itemCode: po.itemCode, scheduleDate: "2026-11-30", uom: "Nos", conversionFactor: 1, qty: 12, rate: 100 }])).toEqual({ ok: true });
    // The dropped row's Bin is refreshed from what the PO named BEFORE the change: nothing is ordered there now.
    expect(legacyNum(await binOf(second.code, po.warehouse), "ordered_qty")).toBe(0);
    expect(legacyNum(await bin(), "ordered_qty")).toBe(12);
  });

  it("G with C2: a PO action and a receipt's Submit at once — no deadlock, and the Bin agrees with the PO and the ledger", async () => {
    for (const action of ["close", "hold", "updateItems", "close", "hold", "updateItems"] as const) {
      const po = await submittedPo(10);
      const pr = await draftReceipt(po.id, 4);
      const [row] = await m.db.purchaseOrderItem.findMany({ where: { orderId: po.id } });
      const act =
        action === "close" ? m.po.closeOrder(user, { id: po.id })
        : action === "hold" ? m.po.holdOrder(user, { id: po.id }, "checking the drawing")
        : m.po.updateOrderItems(user, { id: po.id }, [{ docname: row.id, itemCode: po.itemCode, scheduleDate: "2026-11-30", uom: "Nos", conversionFactor: 1, qty: 12, rate: 100 }]);
      const [a, r] = await Promise.all([act, submit(pr)]);
      expect(a.ok || r.ok, `${action}: ${JSON.stringify([a, r])}`).toBe(true);
      const o = await m.db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, select: { status: true, items: { select: { qty: true, receivedQty: true } } } });
      const open = o.status !== "CLOSED" && o.status !== "DELIVERED";
      const ordered = open ? o.items.reduce((t, i) => t + Math.max(0, Number(i.qty) - Number(i.receivedQty)), 0) : 0;
      const bin = await binOf(po.itemCode, po.warehouse);
      expect(legacyNum(bin, "ordered_qty"), action).toBe(ordered);
      expect(legacyNum(bin, "actual_qty"), action).toBe(r.ok ? 4 : 0);
      expect(o.items.reduce((t, i) => t + Number(i.receivedQty), 0), action).toBe(r.ok ? 4 : 0);
    }
  });

  it("G: a PO row with no warehouse, or of a non-stock item, transitions as before and makes no Bin", async () => {
    const noWh = await submittedPo(5, { warehouse: false });
    expect(await m.po.closeOrder(user, { id: noWh.id })).toEqual({ ok: true });
    expect(await m.po.reopenOrder(user, { id: noWh.id })).toEqual({ ok: true });
    expect(await m.db.purchaseBin.count({ where: { itemCode: noWh.itemCode } })).toBe(0);
    const service = await submittedPo(5, { stock: false });
    expect(await m.po.closeOrder(user, { id: service.id })).toEqual({ ok: true });
    expect(await m.db.purchaseBin.count({ where: { itemCode: service.itemCode } })).toBe(0);
    const o = await m.db.purchaseOrder.findUniqueOrThrow({ where: { id: service.id }, select: { status: true } });
    expect(o.status).toBe("CLOSED");
  });
});
