// The Buying reports against the old site's own answers (the final Buying audit, 30-11-2026; docs/purchase/16 §8).
//
// Each report runs here as the pages run it (buying/report-data.ts's query over this module's tables, then
// buying/reports.ts), on a LOCAL database that holds the old site's backup loaded by the module's own importer, and is
// compared with the old report's own query run on that backup's ERPNext tables. Both are local; nothing is written.
//
//   BUYING_REPORTS_DB_URL=postgresql://localhost:5432/<the module's tables, loaded from the backup>
//   ERPNEXT_BACKUP_DB_URL=postgresql://localhost:5432/erpnext_backup_test   (schema erpnext_legacy)
//     npx vitest run --config vitest.purchase.config.ts tests/purchase/buying-reports-db.test.ts
// Skipped without both (npm run test:purchase), and for any host that is not this machine.
import { PrismaClient } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import { localDatabaseRefusal } from "@/lib/purchase/migrate/target";

const URL_ = process.env.BUYING_REPORTS_DB_URL?.trim() ?? "";
const OLD_URL = process.env.ERPNEXT_BACKUP_DB_URL?.trim() ?? "";
const skip = !URL_ || !OLD_URL || localDatabaseRefusal(URL_, "buying-reports") !== null || localDatabaseRefusal(OLD_URL, "buying-reports") !== null;

const here = skip ? null : new PrismaClient({ datasources: { db: { url: URL_ } } });
const old = skip ? null : new PrismaClient({ datasources: { db: { url: OLD_URL } } });
vi.mock("@/lib/purchase/server/db", () => ({ db: here }));

const COMPANY = "Pacific Engineered Surfaces Private Limited";
const T = (name: string) => `erpnext_legacy."tab${name}"`;
const close = (a: number, b: number) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

afterAll(async () => {
  await here?.$disconnect();
  await old?.$disconnect();
});

describe.skipIf(skip)("the Buying reports, as the old site answered them", () => {
  it("Purchase Order Analysis: every line of FY 2025-26, each figure the old query's", async () => {
    const { loadPoAnalysis } = await import("@/lib/purchase/buying/report-data");
    const { purchaseOrderAnalysis } = await import("@/lib/purchase/buying/reports");
    const f = { company: COMPANY, fromDate: "2025-04-01", toDate: "2026-11-30", purchaseOrder: null, statuses: [], project: null };
    const { rows } = purchaseOrderAnalysis(await loadPoAnalysis(f), { groupByPo: false });
    const want = await old!.$queryRawUnsafe<{ name: string; purchase_order: string; qty: number; received_qty: number; amount: number; billed_amount: number; billed_qty: number; received_qty_amount: number }[]>(`
      SELECT poi.name, po.name AS purchase_order, poi.qty::float8 AS qty, poi.received_qty::float8 AS received_qty, poi.base_amount::float8 AS amount,
        (poi.billed_amt * COALESCE(po.conversion_rate, 1))::float8 AS billed_amount,
        COALESCE((SELECT sum(pii.qty) FROM ${T("Purchase Invoice Item")} pii WHERE pii.po_detail = poi.name AND pii.docstatus = 1), 0)::float8 AS billed_qty,
        COALESCE((SELECT sum(pri.base_amount) FROM ${T("Purchase Receipt Item")} pri JOIN ${T("Purchase Receipt")} pr ON pr.name = pri.parent
                  WHERE pr.docstatus = 1 AND pri.purchase_order_item = poi.name), 0)::float8 AS received_qty_amount
      FROM ${T("Purchase Order")} po JOIN ${T("Purchase Order Item")} poi ON poi.parent = po.name
      WHERE po.status NOT IN ('Stopped', 'Closed') AND po.docstatus = 1 AND po.company = $1 AND po.transaction_date BETWEEN $2::date AND $3::date`,
      COMPANY, f.fromDate, f.toDate);
    expect(rows.length).toBe(want.length);
    expect(rows.length).toBeGreaterThan(1000);
    const got = new Map(rows.map((r) => [r.name, r]));
    let billedQtyDiffers = 0;
    for (const w of want) {
      const g = got.get(w.name)!;
      expect(g, w.name).toBeDefined();
      for (const [k, v] of [["qty", w.qty], ["receivedQty", w.received_qty], ["amount", w.amount], ["billedAmount", w.billed_amount], ["receivedQtyAmount", w.received_qty_amount]] as const) {
        expect(close(Number(g[k]), v), `${w.name} ${k} ${g[k]} ≠ ${v}`).toBe(true);
      }
      expect(close(g.pendingAmount, w.amount - w.billed_amount)).toBe(true);
      // The one purchase invoice ever made is not brought over: its lines' Billed Qty is the only difference.
      if (!close(g.billedQty, w.billed_qty)) billedQtyDiffers++;
    }
    expect(billedQtyDiffers).toBeLessThanOrEqual(5);
  });

  it("Requested Items to Order and Receive: FY 2024-25's open Purchase requests, grouped by request and item", async () => {
    const { loadRequestedItems } = await import("@/lib/purchase/buying/report-data");
    const { requestedItemsToOrderAndReceive } = await import("@/lib/purchase/buying/reports");
    const f = { company: COMPANY, fromDate: "2024-04-01", toDate: "2026-11-30", materialRequest: null, itemCode: null };
    const { rows } = requestedItemsToOrderAndReceive(await loadRequestedItems(f), { groupByMr: false });
    const want = await old!.$queryRawUnsafe<{ mr: string; item_code: string; stock_qty: number; ordered_qty: number; received_qty: number }[]>(`
      SELECT mr.name AS mr, i.item_code, sum(COALESCE(i.stock_qty, 0))::float8 AS stock_qty, sum(COALESCE(i.ordered_qty, 0))::float8 AS ordered_qty,
        sum(COALESCE(i.received_qty, 0))::float8 AS received_qty
      FROM ${T("Material Request")} mr JOIN ${T("Material Request Item")} i ON i.parent = mr.name
      WHERE mr.material_request_type = 'Purchase' AND mr.docstatus = 1 AND mr.status <> 'Stopped' AND mr.per_received < 100
        AND mr.transaction_date BETWEEN $1::date AND $2::date AND mr.company = $3
      GROUP BY mr.name, i.item_code`, f.fromDate, f.toDate, COMPANY);
    expect(rows.length).toBe(want.length);
    const got = new Map(rows.map((r) => [`${r.materialRequest}|${r.itemCode}`, r]));
    for (const w of want) {
      const g = got.get(`${w.mr}|${w.item_code}`)!;
      expect(g).toBeDefined();
      expect(close(g.qtyToOrder, w.stock_qty - w.ordered_qty)).toBe(true);
      expect(close(g.qtyToReceive, w.stock_qty - w.received_qty)).toBe(true);
    }
  });

  it("Purchase Order Trends and Purchase Receipt Trends: FY 2025-26, monthly, each based-on row's totals", async () => {
    const { loadTrendsLines } = await import("@/lib/purchase/buying/report-data");
    const { trends, fiscalYearNamed } = await import("@/lib/purchase/buying/reports");
    const fy = fiscalYearNamed("2025-2026")!;
    for (const [trans, basedOn, sql] of [
      ["Purchase Order", "Item", `SELECT t2.item_code AS k, sum(t2.stock_qty)::float8 AS q, sum(t2.base_net_amount)::float8 AS a
         FROM ${T("Purchase Order")} t1, ${T("Purchase Order Item")} t2 WHERE t2.parent = t1.name AND t1.company = $1
         AND t1.transaction_date BETWEEN $2::date AND $3::date AND t1.docstatus = 1 AND t1.status <> 'Closed' GROUP BY t2.item_code`],
      ["Purchase Receipt", "Supplier", `SELECT t1.supplier AS k, sum(t2.stock_qty)::float8 AS q, sum(t2.base_net_amount)::float8 AS a
         FROM ${T("Purchase Receipt")} t1, ${T("Purchase Receipt Item")} t2, ${T("Supplier")} t3 WHERE t2.parent = t1.name AND t1.company = $1
         AND t1.posting_date BETWEEN $2::date AND $3::date AND t1.docstatus = 1 AND t1.supplier = t3.name GROUP BY t1.supplier`],
    ] as const) {
      const r = trends(await loadTrendsLines(trans, COMPANY, fy), { basedOn, groupBy: "", period: "Monthly", fiscalYear: fy });
      const want = await old!.$queryRawUnsafe<{ k: string; q: number; a: number }[]>(sql, COMPANY, fy.start, fy.end);
      expect(r.rows.length, trans).toBe(want.length);
      const key = basedOn === "Item" ? "item" : "supplier";
      const got = new Map(r.rows.map((x) => [String(x[key]), x]));
      for (const w of want) {
        const g = got.get(w.k)!;
        expect(g, `${trans} ${w.k}`).toBeDefined();
        expect(close(Number(g.total_qty), w.q)).toBe(true);
        expect(close(Number(g.total_amt), w.a)).toBe(true);
        // The twelve months add up to the year.
        const months = Array.from({ length: 12 }, (_, i) => Number(g[`p${i}_amt`]) || 0).reduce((x, y) => x + y, 0);
        expect(close(months, w.a)).toBe(true);
      }
    }
  });

  it("Purchase Analytics: suppliers by month (PO value, FY 2025-26) and the Supplier Group tree", async () => {
    const { loadAnalytics } = await import("@/lib/purchase/buying/report-data");
    const { purchaseAnalytics } = await import("@/lib/purchase/buying/reports");
    const f = { docType: "Purchase Order" as const, tree: "Supplier" as const, value: "Value" as const, company: COMPANY, fromDate: "2025-04-01", toDate: "2026-03-31" };
    const { entries, groups } = await loadAnalytics(f);
    const { periods, rows } = purchaseAnalytics(entries, { tree: "Supplier", range: "Monthly", from: f.fromDate, to: f.toDate, groups });
    expect(periods[0]).toBe("Apr 2025");
    expect(periods.at(-1)).toBe("Mar 2026");
    const want = await old!.$queryRawUnsafe<{ k: string; v: number }[]>(`
      SELECT supplier AS k, sum(base_net_total)::float8 AS v FROM ${T("Purchase Order")}
      WHERE docstatus = 1 AND company = $1 AND transaction_date BETWEEN $2::date AND $3::date GROUP BY supplier`, COMPANY, f.fromDate, f.toDate);
    expect(rows.length).toBe(want.length);
    const got = new Map(rows.map((r) => [r.entity, r]));
    for (const w of want) expect(close(got.get(w.k)!.total, w.v), w.k).toBe(true);
    const g = await loadAnalytics({ ...f, tree: "Supplier Group" });
    const tree = purchaseAnalytics(g.entries, { tree: "Supplier Group", range: "Monthly", from: f.fromDate, to: f.toDate, groups: g.groups });
    expect(tree.rows[0].entity).toBe("All Supplier Groups");
    expect(tree.rows[0].indent).toBe(0);
    expect(close(tree.rows[0].total, want.reduce((a, w) => a + w.v, 0))).toBe(true);
  });

  it("Procurement Tracker, Item-wise Purchase History, Items To Be Requested, Requests without Supplier Quotations, Supplier Addresses And Contacts: the old row counts", async () => {
    const data = await import("@/lib/purchase/buying/report-data");
    const { procurementTracker, supplierAddressesAndContacts } = await import("@/lib/purchase/buying/reports");
    const count = async (sql: string, ...args: unknown[]) => Number((await old!.$queryRawUnsafe<{ n: number }[]>(sql, ...args))[0].n);

    const t = await data.loadProcurementTracker({ company: COMPANY, costCenter: null, project: null, fromDate: "2025-04-01", toDate: "2026-03-31" });
    const tracker = procurementTracker(t.mrRows, t.poRows, t.receiptDates);
    const unordered = await count(`SELECT count(*)::int AS n FROM ${T("Material Request")} m JOIN ${T("Material Request Item")} i ON i.parent = m.name
      WHERE m.docstatus = 1 AND m.company = $1 AND m.transaction_date BETWEEN '2025-04-01' AND '2026-03-31' AND COALESCE(m.per_ordered, 0) = 0`, COMPANY);
    expect(tracker.filter((r) => !r.purchaseOrder).length).toBe(unordered);
    const poGroups = await count(`SELECT count(*)::int AS n FROM (SELECT DISTINCT po.name, COALESCE(i.material_request_item, '') FROM ${T("Purchase Order")} po
      JOIN ${T("Purchase Order Item")} i ON i.parent = po.name WHERE po.docstatus = 1 AND po.status NOT IN ('Closed', 'Completed', 'Cancelled') AND po.company = $1
      AND po.transaction_date BETWEEN '2025-04-01' AND '2026-03-31') x`, COMPANY);
    expect(t.poRows.length).toBe(poGroups);

    expect((await data.loadItemWisePurchaseHistory({ itemCode: null, supplier: null, fromDate: "2025-04-01", toDate: "2026-03-31" })).length).toBe(
      await count(`SELECT count(*)::int AS n FROM ${T("Purchase Order")} po JOIN ${T("Purchase Order Item")} i ON i.parent = po.name JOIN ${T("Supplier")} s ON s.name = po.supplier
        WHERE po.docstatus = 1 AND po.transaction_date BETWEEN '2025-04-01' AND '2026-03-31'`));
    const short = await data.loadItemsToBeRequested();
    expect(short.length).toBe(await count(`SELECT count(*)::int AS n FROM ${T("Bin")} b JOIN ${T("Item")} it ON it.name = b.item_code WHERE b.projected_qty < 0`));
    expect(short.every((r, i) => i === 0 || short[i - 1].projected_qty <= r.projected_qty)).toBe(true);
    expect((await data.loadRequestsWithoutQuotations()).length).toBe(
      await count(`SELECT count(*)::int AS n FROM ${T("Material Request")} m JOIN ${T("Material Request Item")} i ON i.parent = m.name
        WHERE m.material_request_type = 'Purchase' AND m.docstatus = 1 AND m.status <> 'Stopped'`));

    const ac = await data.loadSupplierAddressesAndContacts(null);
    const rows = supplierAddressesAndContacts(ac.parties, ac.addresses, ac.contacts);
    const want = await count(`
      WITH a AS (SELECT link_name AS p, count(*) AS n FROM ${T("Dynamic Link")} WHERE parenttype = 'Address' AND link_doctype = 'Supplier' GROUP BY 1),
           c AS (SELECT link_name AS p, count(*) AS n FROM ${T("Dynamic Link")} WHERE parenttype = 'Contact' AND link_doctype = 'Supplier' GROUP BY 1)
      SELECT sum(GREATEST(COALESCE(a.n, 0), COALESCE(c.n, 0), 1))::int AS n FROM ${T("Supplier")} s LEFT JOIN a ON a.p = s.name LEFT JOIN c ON c.p = s.name`);
    expect(rows.length).toBe(want);
  });

  it("Supplier-Wise Sales Analytics: November 2025's consumption of received stock items", async () => {
    const { loadSupplierWise } = await import("@/lib/purchase/buying/report-data");
    const { supplierWiseSalesAnalytics } = await import("@/lib/purchase/buying/reports");
    const { itemSuppliers, consumed, transfers } = await loadSupplierWise({ fromDate: "2025-11-01", toDate: "2025-11-30" });
    const rows = supplierWiseSalesAnalytics(itemSuppliers, consumed, transfers, null);
    const want = await old!.$queryRawUnsafe<{ item_code: string; q: number }[]>(`
      SELECT l.item_code, sum(abs(l.actual_qty))::float8 AS q FROM ${T("Stock Ledger Entry")} l JOIN ${T("Item")} it ON it.name = l.item_code
      WHERE l.is_cancelled = 0 AND l.actual_qty < 0 AND l.posting_date BETWEEN '2025-11-01' AND '2025-11-30'
        AND l.voucher_no NOT IN (SELECT name FROM ${T("Stock Entry")} WHERE purpose = 'Material Transfer' AND docstatus = 1)
        AND l.item_code IN (SELECT i.item_code FROM ${T("Purchase Receipt")} r JOIN ${T("Purchase Receipt Item")} i ON i.parent = r.name
                            JOIN ${T("Item")} x ON x.name = i.item_code AND x.is_stock_item = 1 WHERE r.docstatus = 1)
      GROUP BY l.item_code HAVING sum(abs(l.actual_qty)) > 0`);
    expect(rows.length).toBe(want.length);
    const got = new Map(rows.map((r) => [r.itemCode, r]));
    for (const w of want) expect(close(got.get(w.item_code)!.totalQty, w.q), w.item_code).toBe(true);
  });

  it("the PO form's Get Items From and Link to Material Request read the open Purchase requests", async () => {
    const { pickableRequests, openRequestRows } = await import("@/lib/purchase/orders/request-picker");
    const list = await pickableRequests(COMPANY, null);
    const open = await old!.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${T("Material Request")} m
      WHERE m.material_request_type = 'Purchase' AND m.docstatus = 1 AND m.status <> 'Stopped' AND m.per_ordered < 100 AND m.company = $1
        AND EXISTS (SELECT 1 FROM ${T("Material Request Item")} i WHERE i.parent = m.name AND i.ordered_qty < i.stock_qty)`, COMPANY);
    expect(list.length).toBe(Math.min(100, Number(open[0].n)));
    if (list.length) {
      const m = list[0];
      // (The rows are mapped by form-load.ts requestRowsForOrder, Create › Purchase Order's own mapper.)
      const linked = await openRequestRows([m.rows[0].itemCode]);
      expect(linked.some((r) => r.mrName === m.name)).toBe(true);
    }
    expect(await pickableRequests(COMPANY, "no such request or item zzz")).toEqual([]);
  });

  it("the workspace's shortcut counts and the dashboard's number cards and charts, as the old definitions counted", async () => {
    const w = await import("@/lib/purchase/buying/workspace-data");
    const n = async (sql: string, ...args: unknown[]) => Number((await old!.$queryRawUnsafe<{ n: number }[]>(sql, ...args))[0].n ?? 0);
    const counts = await w.shortcutCounts();
    expect(counts.enabledItems).toBe(await n(`SELECT count(*)::int AS n FROM ${T("Item")} WHERE disabled = 0`));
    expect(counts.pendingRequests).toBe(await n(`SELECT count(*)::int AS n FROM ${T("Material Request")} WHERE status = 'Pending'`));
    expect(counts.ordersToReceive).toBe(await n(`SELECT count(*)::int AS n FROM ${T("Purchase Order")} WHERE status IN ('To Receive', 'To Receive and Bill')`));
    const cards = await w.numberCards(COMPANY, "2025-11-30");
    expect(cards.activeSuppliers).toBe(await n(`SELECT count(*)::int AS n FROM ${T("Supplier")} WHERE disabled = 0`));
    expect(cards.ordersToBill).toBe(await n(`SELECT count(*)::int AS n FROM ${T("Purchase Order")} WHERE docstatus = 1 AND status IN ('To Receive and Bill', 'To Bill') AND company = $1`, COMPANY));
    expect(close(cards.annualPurchase, await n(`SELECT sum(base_net_total)::float8 AS n FROM ${T("Purchase Order")} WHERE docstatus = 1
      AND status NOT IN ('Draft', 'Cancelled', 'Closed') AND company = $1 AND transaction_date BETWEEN '2025-01-01' AND '2025-12-31'`, COMPANY))).toBe(true);
    const mr = await w.materialRequestAnalysis("2025-11-30");
    expect(mr.values.reduce((a, b) => a + b, 0)).toBe(await n(`SELECT count(*)::int AS n FROM ${T("Material Request")} WHERE docstatus = 1 AND material_request_type = 'Purchase'
      AND status NOT IN ('Draft', 'Cancelled', 'Stopped') AND transaction_date BETWEEN '2025-07-01' AND '2025-09-30'`));
    const top = await w.topSuppliersChart(COMPANY, "2025-11-30");
    expect(top.labels.length).toBeLessThanOrEqual(10);
    expect(top.values).toEqual([...top.values].sort((a, b) => b - a));
  });

  it("a Buying master's Standard print carries its own rows (a tax template's taxes, a contact's numbers, a template's terms)", async () => {
    // The print itself needs nunjucks, which this checkout's node_modules lacks; the rows it is given are checked here.
    const { masterChildren } = await import("@/lib/purchase/print/master-children");
    const t = await here!.$queryRaw<{ id: string; code: string }[]>`
      SELECT t.id, t.code FROM purchase_tax_templates t ORDER BY (SELECT count(*) FROM purchase_tax_template_rows r WHERE r.template_id = t.id) DESC LIMIT 1`;
    const taxes = (await masterChildren("Purchase Taxes and Charges Template", t[0].id)).taxes;
    const want = await old!.$queryRawUnsafe<{ account_head: string; rate: number; charge_type: string }[]>(
      `SELECT account_head, rate::float8 AS rate, charge_type FROM ${T("Purchase Taxes and Charges")} WHERE parent = $1 AND parenttype = 'Purchase Taxes and Charges Template' ORDER BY idx`, t[0].code);
    expect(taxes.map((r) => [r.account_head, r.rate, r.charge_type])).toEqual(want.map((r) => [r.account_head, r.rate, r.charge_type]));
    const c = await here!.$queryRaw<{ id: string; code: string }[]>`SELECT c.id, c.code FROM purchase_contacts c WHERE EXISTS (SELECT 1 FROM purchase_contact_phones p WHERE p.contact_id = c.id) LIMIT 1`;
    const phones = (await masterChildren("Contact", c[0].id)).phone_nos;
    const oldPhones = await old!.$queryRawUnsafe<{ phone: string }[]>(`SELECT phone FROM ${T("Contact Phone")} WHERE parent = $1 ORDER BY idx`, c[0].code);
    expect(phones.map((p) => p.phone)).toEqual(oldPhones.map((p) => p.phone));
    const pt = await here!.$queryRaw<{ id: string; code: string }[]>`SELECT id, code FROM purchase_payment_terms_templates ORDER BY code LIMIT 1`;
    const terms = (await masterChildren("Payment Terms Template", pt[0].id)).terms;
    const oldTerms = await old!.$queryRawUnsafe<{ payment_term: string }[]>(`SELECT payment_term FROM ${T("Payment Terms Template Detail")} WHERE parent = $1 ORDER BY idx`, pt[0].code);
    expect(terms.map((r) => r.payment_term)).toEqual(oldTerms.map((r) => r.payment_term));
    expect(await masterChildren("Terms and Conditions", "x")).toEqual({});
  });
});
