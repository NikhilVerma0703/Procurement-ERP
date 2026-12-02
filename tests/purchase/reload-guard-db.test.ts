// ERP merge review, 25 Nov 2026 — the importer's reload guard (migrate/load.ts) on a real Postgres: the
// importer's own load (loadAll) then the guard, as runImport runs them. First production's state before
// the Phase II import (Phase I's run, its rows untouched, every Phase II table and purchase_documents
// empty) must pass; then each kind of Phase II work done here must be refused, and pass again once
// undone. Then a re-run after a Phase II load: the imported rows' own stamps must not refuse it.
//
// DESTRUCTIVE: it empties every purchase_* table (that is what the load does), so it runs only on a
// LOCAL database of its own, never one other tests share, e.g. a copy of the rehearsed schema:
//   createdb -h /tmp/claude-pg-0166 -p 55432 -U postgres -T erp reload_guard
//   PURCHASE_RELOAD_DB_URL='postgresql://postgres@localhost:55432/reload_guard?host=/tmp/claude-pg-0166' \
//     npx vitest run --config vitest.purchase.config.ts tests/purchase/reload-guard-db.test.ts
// Skipped without the variable (npm run test:purchase), and refused for any host that is not this machine.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, INSERT_ORDER } from "@/lib/purchase/migrate/build";
import { importId } from "@/lib/purchase/migrate/convert";
import type { DumpTable, Row } from "@/lib/purchase/migrate/dump";
import { assertReloadAllowed, changesSinceLastImport, loadAll, moduleTables } from "@/lib/purchase/migrate/load";
import { STOCK_INSERT_ORDER } from "@/lib/purchase/migrate/stock-build";
import { localDatabaseRefusal } from "@/lib/purchase/migrate/target";

const URL_ = process.env.PURCHASE_RELOAD_DB_URL?.trim() ?? "";
const skip = !URL_ || localDatabaseRefusal(URL_, "reload-guard") !== null;

const PHASE_II = new Set<string>([...STOCK_INSERT_ORDER, "docEvents"]);
const t = (rows: Row[]): DumpTable => ({ columns: [], rows, scanned: rows.length });
const stamp = { creation: "2026-01-05 10:00:00", modified: "2026-01-06 11:30:00.250000", owner: "buyer@old.site", modified_by: "buyer@old.site" };

/** The old site's Phase I records (made up). */
const PHASE_I_TABLES: [string, DumpTable][] = [
  ["tabCompany", t([{ name: "Test Co", abbr: "TC", country: "India", default_currency: "INR", ...stamp }])],
  ["tabCurrency", t([{ name: "INR", symbol: "₹", enabled: "1" }])],
  ["tabUOM", t([{ name: "Nos", enabled: "1", must_be_whole_number: "1" }])],
  ["tabWarehouse", t([{ name: "Stores - TC", warehouse_name: "Stores", company: "Test Co", ...stamp }])],
  ["tabPrice List", t([{ name: "Standard Buying", currency: "INR", buying: "1", enabled: "1", ...stamp }])],
  ["tabItem Group", t([{ name: "All Item Groups", is_group: "1", ...stamp }, { name: "Raw", parent_item_group: "All Item Groups", is_group: "0", ...stamp }])],
  ["tabSupplier", t([{ name: "Acme", supplier_name: "Acme", ...stamp }])],
  ["tabItem", t([{ name: "RM-1", item_code: "RM-1", item_name: "RM 1", item_group: "Raw", stock_uom: "Nos", is_stock_item: "1", ...stamp }])],
  ["tabPurchase Order", t([{
    name: "PO-1", naming_series: "PUR-ORD/.YY.-", supplier: "Acme", supplier_name: "Acme", transaction_date: "2026-01-05", schedule_date: "2026-01-10",
    company: "Test Co", currency: "INR", conversion_rate: "1", plc_conversion_rate: "1", docstatus: "1", status: "To Receive and Bill", workflow_state: "Approved",
    total: "1000", net_total: "1000", grand_total: "1000", base_grand_total: "1000", ...stamp,
  }])],
  ["tabPurchase Order Item", t([{
    name: "poi1", parent: "PO-1", parenttype: "Purchase Order", idx: "1", item_code: "RM-1", item_name: "RM 1", qty: "10", uom: "Nos", stock_uom: "Nos",
    conversion_factor: "1", stock_qty: "10", rate: "100", amount: "1000", base_rate: "100", base_amount: "1000", net_rate: "100", net_amount: "1000",
    base_net_rate: "100", base_net_amount: "1000", schedule_date: "2026-01-10", warehouse: "Stores - TC", ...stamp,
  }])],
];

/** And its Phase II records (made up). */
const PHASE_II_TABLES: [string, DumpTable][] = [
  ["tabGate Entry", t([{ name: "GE-1", naming_series: "GE-.YY.-", docstatus: "1", po_no: "PO-1", supplier: "Acme", gate_entry_date: "2026-01-06", ...stamp }])],
  ["tabGate Entry Item", t([{ name: "gei1", parent: "GE-1", idx: "1", po_no: "PO-1", item_code: "RM-1", po_qty: "10", item_qty: "10", po_item_name: "poi1", ...stamp }])],
  ["tabPurchase Receipt", t([{ name: "PR-1", naming_series: "PR/.YY.-", docstatus: "1", status: "To Bill", supplier: "Acme", posting_date: "2026-01-06", posting_time: "11:00:00", company: "Test Co", currency: "INR", conversion_rate: "1", gate_entry: "GE-1", ...stamp }])],
  ["tabPurchase Receipt Item", t([{ name: "pri1", parent: "PR-1", idx: "1", item_code: "RM-1", qty: "10", received_qty: "10", uom: "Nos", stock_uom: "Nos", conversion_factor: "1", warehouse: "Stores - TC", purchase_order: "PO-1", purchase_order_item: "poi1", rate: "100", amount: "1000", ...stamp }])],
  ["tabStock Ledger Entry", t([{ name: "SLE-1", item_code: "RM-1", warehouse: "Stores - TC", posting_date: "2026-01-06", posting_time: "11:00:00", posting_datetime: "2026-01-06 11:00:00", voucher_type: "Purchase Receipt", voucher_no: "PR-1", actual_qty: "10", qty_after_transaction: "10", valuation_rate: "100", stock_value: "1000", stock_value_difference: "1000", company: "Test Co", is_cancelled: "0", docstatus: "1", ...stamp }])],
  ["tabBin", t([{ name: "BIN-1", item_code: "RM-1", warehouse: "Stores - TC", actual_qty: "10", stock_uom: "Nos", ...stamp }])],
  ["tabItem Price", t([{ name: "IP-1", item_code: "RM-1", price_list: "Standard Buying", buying: "1", currency: "INR", price_list_rate: "100", ...stamp }])],
  ["tabMaterial Request", t([{ name: "MAT-MR-1", naming_series: "MAT-MR-.YYYY.-", docstatus: "1", status: "Ordered", material_request_type: "Purchase", company: "Test Co", transaction_date: "2026-01-04", ...stamp }])],
];

describe.skipIf(skip)("the reload guard on a real Postgres (local, its own database)", () => {
  let db: PrismaClient;

  /** Empties the module and its run log, then loads `tables` as the importer does, and records the run with `keys`' counts. */
  async function importOf(tables: [string, DumpTable][], keys: (k: string) => boolean) {
    await db.$executeRawUnsafe(`TRUNCATE ${[...moduleTables(), "purchase_import_runs"].map((x) => `"${x}"`).join(", ")}`);
    const built = build(new Map(tables));
    const run = await db.purchaseImportRun.create({ data: { sourceFile: "test-database.sql.gz", sourceSha256: "0".repeat(64), status: "running" } });
    const loaded = await loadAll(db, built, () => {});
    const counts = Object.fromEntries(Object.entries(loaded).filter(([k]) => keys(k)));
    await db.purchaseImportRun.update({ where: { id: run.id }, data: { finishedAt: new Date(), status: "ok", counts } });
    return { built, loaded };
  }
  const allowed = () => expect(assertReloadAllowed(db, false)).resolves.toBeUndefined();
  const refusedWith = async (...lines: string[]) => {
    const e = await assertReloadAllowed(db, false).then(() => null, (x: Error) => x);
    expect(e, "the guard let it through").toBeInstanceOf(Error);
    for (const l of lines) expect(e!.message).toContain(l);
    // --force passes, as before.
    await expect(assertReloadAllowed(db, true)).resolves.toBeUndefined();
  };

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url: URL_ } } });
    const [where] = await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    expect(where.db).not.toMatch(/neon|^erp$/i);
  });
  afterAll(async () => {
    await db?.$disconnect();
  });

  it("production before the Phase II import: Phase I's run, its rows untouched, Phase II empty — allowed; each Phase II record made here — refused", async () => {
    const { loaded } = await importOf(PHASE_I_TABLES, (k) => !PHASE_II.has(k));
    expect(loaded.orders).toBe(1);
    await allowed();
    expect(await changesSinceLastImport(db)).toEqual([]);

    // A gate entry made here (stock/gate-entry-save.ts: legacy, importId("ge", its number)).
    const order = await db.purchaseOrder.findFirstOrThrow({ select: { id: true } });
    const ge = await db.purchaseGateEntry.create({
      data: { id: importId("ge", "GE-26-00001"), number: "GE-26-00001", namingSeries: "GE-.YY.-", docStatus: "DRAFT", orderNumber: "PO-1", orderId: order.id, supplierCode: "Acme", legacy: { name: "GE-26-00001", modified: "2026-11-26 10:00:00.000000" } },
    });
    await refusedWith("gateEntries: 1 made here, none loaded by the last import");
    await db.purchaseGateEntry.delete({ where: { id: ge.id } });
    await allowed();

    // An Item Price saved on its screen (doc/doc-save.ts writeRecord).
    const ip = await db.purchaseItemPrice.create({ data: { erpnextName: "ip-here", itemCode: "RM-1", priceListCode: "Standard Buying", buying: true, priceListRate: "120", legacy: { name: "ip-here" } } });
    await refusedWith("itemPrices: 1 made here, none loaded by the last import");
    await db.purchaseItemPrice.delete({ where: { id: ip.id } });

    // A record of a generic Stock screen (purchase_documents: never imported).
    const doc = await db.purchaseDocument.create({ data: { doctype: "Item Alternative", erpnextName: "ALT-1", legacy: { name: "ALT-1" } } });
    await refusedWith("1 record in purchase_documents, which the import never loads");
    await db.purchaseDocument.delete({ where: { id: doc.id } });

    // A timeline event of a stock document (its comment, its version).
    const ev = await db.purchaseDocEvent.create({ data: { source: "app", doctype: "Item Price", docName: "IP-1", kind: "INFO", at: new Date() } });
    await refusedWith("docEvents: 1 made here, none loaded by the last import");
    await db.purchaseDocEvent.delete({ where: { id: ev.id } });

    // An imported Item Group edited on its screen: same count, no updatedAt, its legacy re-stamped.
    const group = await db.purchaseItemGroup.findFirstOrThrow({ where: { code: "Raw" } });
    await db.purchaseItemGroup.update({ where: { id: group.id }, data: { legacy: { ...(group.legacy as object), modified: "2026-11-26 10:00:00.000000" } } });
    await refusedWith("1 item groups saved after it");
    await db.purchaseItemGroup.update({ where: { id: group.id }, data: { legacy: group.legacy as object } });

    // An imported PO approved here: its updatedAt moves.
    const po = await db.purchaseOrder.findFirstOrThrow({ select: { id: true, updatedAt: true, updatedBy: true } });
    await db.purchaseOrder.update({ where: { id: po.id }, data: { updatedBy: "approver@erp.here" } });
    await refusedWith("1 purchase orders saved after it");
    await db.purchaseOrder.update({ where: { id: po.id }, data: { updatedBy: po.updatedBy, updatedAt: po.updatedAt } });

    // A supplier made on the masters screen (a cuid, no legacy).
    const sup = await db.purchaseSupplier.create({ data: { code: "Made Here Ltd", supplierName: "Made Here Ltd" } });
    await refusedWith("1 supplier were made in this system", "suppliers: 1 loaded by the import, 2 now");
    await db.purchaseSupplier.delete({ where: { id: sup.id } });

    // A file uploaded after the import (purchase_files is refilled by the run: judged by when written).
    await db.purchaseFile.create({ data: { path: "uploads/after.pdf", bytes: new Uint8Array([0]), sizeBytes: 1 } });
    await refusedWith("1 files saved after it");
    await db.purchaseFile.delete({ where: { path: "uploads/after.pdf" } });

    await allowed();
  });

  it("a re-run after a Phase II load passes on the imported rows' own stamps, and refuses work done after it", async () => {
    const { loaded } = await importOf([...PHASE_I_TABLES, ...PHASE_II_TABLES], () => true);
    for (const k of ["gateEntries", "gateEntryItems", "receipts", "receiptItems", "stockLedgerEntries", "bins", "itemPrices", "materialRequests"]) expect(loaded[k], k).toBe(1);
    expect(Object.keys(loaded).sort()).toEqual([...INSERT_ORDER].sort());
    await allowed();

    // A receipt submitted here: its updatedAt moves.
    const pr = await db.purchaseReceipt.findFirstOrThrow({ select: { id: true, updatedAt: true } });
    await db.purchaseReceipt.update({ where: { id: pr.id }, data: { status: "Completed" } });
    await refusedWith("1 receipts saved after it");
    await db.purchaseReceipt.update({ where: { id: pr.id }, data: { status: "To Bill", updatedAt: pr.updatedAt } });

    // A Bin moved by a posting here (stock/stock-post.ts re-stamps its legacy's modified).
    const bin = await db.purchaseBin.findFirstOrThrow();
    await db.purchaseBin.update({ where: { id: bin.id }, data: { legacy: { ...(bin.legacy as object), modified: "2026-11-26 10:00:00.000000" } } });
    await refusedWith("1 bins saved after it");
    await db.purchaseBin.update({ where: { id: bin.id }, data: { legacy: bin.legacy as object } });

    // A material request written here without the old site's row (empty legacy marks it).
    const mr = await db.purchaseMaterialRequest.findFirstOrThrow();
    await db.purchaseMaterialRequest.create({
      data: { number: "MAT-MR-HERE", namingSeries: mr.namingSeries, docStatus: "DRAFT", status: "Draft", materialRequestType: "Purchase", companyCode: "Test Co", transactionDate: new Date("2026-11-26T00:00:00Z") },
    });
    await refusedWith("1 material request were made in this system", "materialRequests: 1 loaded by the import, 2 now");
    await db.purchaseMaterialRequest.delete({ where: { number: "MAT-MR-HERE" } });

    await allowed();
  });
});
