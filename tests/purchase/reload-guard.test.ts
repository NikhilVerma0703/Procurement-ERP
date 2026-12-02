// ERP merge review, 25 Nov 2026 — the importer's reload guard (migrate/load.ts) covers every table the
// load empties. loadAll TRUNCATEs all of moduleTables() (81 with Phase II's 33 and purchase_documents);
// the guard read Phase I's tables only, so a gate entry, receipt, item price or Stock screen record made
// here before the Phase II import would have been wiped without a word. The Phase II import runs on
// production right after this code deploys: production then holds Phase I's run of 19-11-2026, its rows
// untouched since (3,225 POs), and every Phase II table and purchase_documents empty. That state must
// pass; one record made here in any of them must not. Made-up records only.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { build, INSERT_ORDER } from "@/lib/purchase/migrate/build";
import { importId, localDateTime } from "@/lib/purchase/migrate/convert";
import type { DumpTable, Row } from "@/lib/purchase/migrate/dump";
import {
  guardedTables, LEGACY_WRITTEN_HERE, madeHereChecks, moduleTables, reloadChanges, type ReloadState,
} from "@/lib/purchase/migrate/load";
import { STOCK_INSERT_ORDER } from "@/lib/purchase/migrate/stock-build";

const tables = guardedTables();
const tableOf = (key: string) => tables.find((t) => t.key === key)!.table;
const PHASE_II = new Set<string>([...STOCK_INSERT_ORDER, "docEvents"]);
/** The keys production's Phase I run recorded (INSERT_ORDER as merged on 19-11-2026, 51bdace5). */
const PHASE_I_KEYS = INSERT_ORDER.filter((k) => !PHASE_II.has(k));

/** Production before the Phase II import: Phase I's run, its rows as loaded, everything else empty. */
function production(): ReloadState {
  const counts = Object.fromEntries(PHASE_I_KEYS.map((k, i) => [k, k === "orders" ? 3225 : (i % 7) * 13]));
  const rows = Object.fromEntries(tables.map((t) => [t.table, t.key && t.key in counts ? counts[t.key] : 0]));
  rows.purchase_files = 6; // the attachments' files and the logo, restored by the run (no count recorded)
  return {
    last: { startedAt: new Date("2026-11-19T05:00:00Z"), finishedAt: new Date("2026-11-19T05:20:00Z"), counts },
    unfinished: null,
    rows,
    savedAfter: Object.fromEntries(tables.filter((t) => t.stamp).map((t) => [t.table, 0])),
    madeHere: madeHereChecks(tables).map((c) => ({ table: c.table, one: c.one, many: c.many, n: 0 })),
  };
}

/** After a Phase II import: every key recorded. */
function afterPhaseII(): ReloadState {
  const s = production();
  const counts = Object.fromEntries(INSERT_ORDER.map((k) => [k, s.rows[tableOf(k)] || 2]));
  for (const k of INSERT_ORDER) s.rows[tableOf(k)] = counts[k];
  return { ...s, last: { ...s.last!, counts } };
}

const refused = (s: ReloadState) => {
  const r = reloadChanges(s);
  return [...r.made, ...r.changed];
};

describe("the reload guard reads every table the load empties", () => {
  it("guards exactly the tables loadAll truncates (86: Phase II's 33, 0171's 3, 0176's renames, 0177's GSTINs and purchase_documents among them)", () => {
    expect(tables.map((t) => t.table)).toEqual(moduleTables());
    expect(tables).toHaveLength(86);
    for (const t of PHASE_II) expect(tables.some((g) => g.key === t), t).toBe(true);
    expect(tables.find((t) => t.table === "purchase_documents")).toMatchObject({ key: null, neverImported: true });
  });

  it("knows how each table is judged: by the count its import recorded, or as never imported, or as refilled by the run", () => {
    for (const t of tables) {
      if (t.key) expect(t.neverImported, t.table).toBe(false);
      else if (t.table === "purchase_files") expect(t).toMatchObject({ neverImported: false, stamp: { column: "createdAt" } });
      else expect(t.neverImported, `${t.table}: a table the import never loads — any row is work done here`).toBe(true);
    }
    // Every importer key is read, and names a real table.
    expect(tables.filter((t) => t.key).map((t) => t.key).sort()).toEqual([...INSERT_ORDER].sort());
  });

  it("reads a saved-after stamp on every model with an @updatedAt, from the schema (no hand list)", () => {
    for (const m of Prisma.dmmf.datamodel.models) {
      const t = tables.find((g) => g.table === (m.dbName ?? m.name));
      if (!t) continue;
      const updated = m.fields.find((f) => f.isUpdatedAt);
      if (updated) expect(t.stamp, t.table).toEqual({ column: updated.name });
      else if (!m.fields.some((f) => f.type === "DateTime" && (f.default as { name?: string } | undefined)?.name === "now") && m.fields.some((f) => f.name === "legacy")) {
        expect(t.stamp, t.table).toEqual({ legacy: "legacy" });
      }
    }
    // The Phase II documents among them, and the generic Stock screens' records.
    for (const key of ["gateEntries", "receipts", "itemPrices", "stockLedgerEntries", "materialRequests", "qualityInspections"]) {
      expect(tables.find((t) => t.key === key)!.stamp, key).toEqual({ column: "updatedAt" });
    }
    expect(tables.find((t) => t.table === "purchase_documents")!.stamp).toEqual({ column: "updatedAt" });
    // Item Group, Price List and Bin have no updatedAt: a save here re-stamps the `modified` in their legacy.
    for (const key of ["itemGroups", "priceLists", "bins"]) expect(tables.find((t) => t.key === key)!.stamp, key).toEqual({ legacy: "legacy" });
  });
});

describe("the decision (reloadChanges)", () => {
  it("lets the FIRST Phase II import run on production: Phase I's run, its rows untouched, every Phase II table empty", () => {
    expect(reloadChanges(production())).toEqual({ made: [], changed: [], notes: [] });
  });

  it("lets a re-run go after a Phase II import that nothing was done after", () => {
    expect(refused(afterPhaseII())).toEqual([]);
  });

  it("refuses as soon as one record was made here in any Phase II table (Phase I's run recorded none of them)", () => {
    for (const key of PHASE_II) {
      const s = production();
      s.rows[tableOf(key)] = 1;
      expect(refused(s), key).toEqual([`${key}: 1 made here, none loaded by the last import`]);
    }
  });

  it("refuses a gate entry, receipt, item price or timeline event made here, each by name", () => {
    const s = production();
    Object.assign(s.rows, { purchase_gate_entries: 1, purchase_gate_entry_items: 2, purchase_receipts: 1, purchase_stock_ledger_entries: 2, purchase_bins: 1, purchase_item_prices: 3, purchase_doc_events: 4 });
    const r = reloadChanges(s);
    expect(r.changed).toEqual(expect.arrayContaining([
      "gateEntries: 1 made here, none loaded by the last import",
      "receipts: 1 made here, none loaded by the last import",
      "itemPrices: 3 made here, none loaded by the last import",
      "stockLedgerEntries: 2 made here, none loaded by the last import",
      "docEvents: 4 made here, none loaded by the last import",
    ]));
  });

  it("refuses any record saved on the generic Stock screens (purchase_documents: never imported)", () => {
    const s = afterPhaseII();
    s.rows.purchase_documents = 1;
    expect(reloadChanges(s).made).toEqual(["1 record in purchase_documents, which the import never loads"]);
    s.rows.purchase_documents = 3;
    expect(reloadChanges(s).made).toEqual(["3 records in purchase_documents, which the import never loads"]);
  });

  it("refuses an edit that keeps every count: a row saved after the import, in any table with a stamp", () => {
    for (const [table, line] of [
      ["purchase_receipts", "1 receipts saved after it"], // a receipt submitted
      ["purchase_item_prices", "1 item prices saved after it"], // an Item Price edited
      ["purchase_stock_ledger_entries", "1 stock ledger entries saved after it"], // reposted
      ["purchase_item_groups", "1 item groups saved after it"], // legacy's modified (no updatedAt)
      ["purchase_price_lists", "1 price lists saved after it"],
      ["purchase_bins", "1 bins saved after it"],
      ["purchase_documents", "1 documents saved after it"],
      ["purchase_files", "1 files saved after it"], // an upload, its attachment replaced
      ["purchase_orders", "1 purchase orders saved after it"],
    ] as const) {
      const s = afterPhaseII();
      s.savedAfter[table] = 1;
      expect(refused(s), table).toEqual([line]);
    }
  });

  it("refuses a row added or removed against the last import's count, Phase I's and Phase II's alike", () => {
    const s = afterPhaseII();
    s.rows.purchase_orders += 1;
    s.rows.purchase_receipts -= 1;
    expect(refused(s)).toEqual([
      `orders: ${s.last!.counts.orders} loaded by the import, ${s.rows.purchase_orders} now`,
      `receipts: ${s.last!.counts.receipts} loaded by the import, ${s.rows.purchase_receipts} now`,
    ]);
  });

  it("names records made here by their empty legacy, Phase I's and Phase II's (where legacy is a marker)", () => {
    const s = afterPhaseII();
    for (const m of s.madeHere) if (m.table === "purchase_orders" || m.table === "purchase_delivery_notes" || m.table === "purchase_packing_slips") m.n = m.table === "purchase_packing_slips" ? 2 : 1;
    expect(reloadChanges(s).made).toEqual(["1 purchase order", "1 delivery note", "2 packing slips"]);
  });

  it("with no import finished, every table must be empty; an unfinished later import is said", () => {
    const s = production();
    s.last = null;
    s.unfinished = { startedAt: new Date("2026-11-26T05:00:00Z"), status: "failed" };
    const r = reloadChanges(s);
    expect(r.changed).toContain("orders: 3225 made here, and no import has finished");
    expect(r.notes).toEqual(["The import started 2026-11-26T05:00:00.000Z did not finish (failed): rows it loaded count as changes here."]);
    for (const t of tables) s.rows[t.table] = 0;
    expect(reloadChanges(s)).toEqual({ made: [], changed: [], notes: [] });
  });
});

describe("the made-here (empty legacy) checks", () => {
  const checks = madeHereChecks(tables);

  it("keeps Phase I's five, and adds the Phase II tables the ERP never writes with legacy", () => {
    expect(checks.slice(0, 5).map((c) => c.key)).toEqual(["orders", "suppliers", "items", "addresses", "contacts"]);
    for (const c of checks) {
      expect(tables.find((t) => t.table === c.table)!.legacy, c.table).toBe("legacy");
      expect(LEGACY_WRITTEN_HERE.has(c.key), c.key).toBe(false);
    }
    const phase2 = checks.filter((c) => PHASE_II.has(c.key)).map((c) => c.key);
    // (Material Requests and Stock Entries are written here since the round of 26 Nov 2026: LEGACY_WRITTEN_HERE.)
    // (Landed Cost Vouchers, Quality Inspections and Stock Reconciliations too since the final audit of 30 Nov 2026,
    // and Serial Nos and Batches, saved on their own forms since the final comparison of the same day.)
    expect(phase2).toEqual(expect.arrayContaining(["deliveryNotes", "packingSlips"]));
    for (const key of ["qualityInspections", "landedCostVouchers", "stockReconciliations", "serialNos", "batches"]) expect(phase2, key).not.toContain(key);
    for (const key of LEGACY_WRITTEN_HERE) expect(phase2, key).not.toContain(key);
  });

  it("LEGACY_WRITTEN_HERE names every Phase II table the ERP itself writes (stock/*, doc/doc-save.ts)", () => {
    // A writer added later to a marker table fails here: decide whether it writes legacy (then add it
    // to LEGACY_WRITTEN_HERE) or not (then the empty legacy still marks its rows). Either way its row
    // count and stamp are read: this keeps the "made here" wording right, not the refusal itself.
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f)) files.push(p);
      }
    };
    walk(join(process.cwd(), "src"));
    const source = files.filter((f) => !f.includes(join("purchase", "migrate"))).map((f) => readFileSync(f, "utf8").replace(/\r\n/g, "\n")).join("\n");
    const written = tables
      .filter((t) => t.key && STOCK_INSERT_ORDER.includes(t.key as (typeof STOCK_INSERT_ORDER)[number]) && t.legacy)
      .filter((t) => new RegExp(`\\.${t.delegate}\\.(create|createMany|upsert)\\b|INSERT INTO "?${t.table}\\b`).test(source))
      .map((t) => t.key);
    // Today's writers: gate entries, receipts (their rows, taxes, services), the ledger, Bins, Item Prices.
    expect(written.length).toBeGreaterThanOrEqual(9);
    for (const key of written) expect(LEGACY_WRITTEN_HERE.has(key!), `${key} is written here: is legacy a marker for it?`).toBe(true);
  });

  it("does not count the importer's own placeholders (a PO's missing supplier or item) as made here", () => {
    // build.ts ensureSupplier / ensureItem: no legacy, id = importId("su" | "it", code); a supplier
    // made on the masters screen has a cuid (readReloadState filters by exactly this).
    const built = build(new Map<string, DumpTable>([
      ["tabPurchase Order", { columns: [], rows: [{ name: "PO-1", supplier: "Gone Ltd", transaction_date: "2026-01-02", schedule_date: "2026-01-03", company: "X", currency: "INR", docstatus: "0", creation: "2026-01-02 10:00:00", modified: "2026-01-02 10:00:00" }], scanned: 1 }],
      ["tabPurchase Order Item", { columns: [], rows: [{ name: "poi1", parent: "PO-1", parenttype: "Purchase Order", idx: "1", item_code: "LOST-ITEM", qty: "1", uom: "Nos", stock_uom: "Nos" }], scanned: 1 }],
    ]));
    const supplier = built.suppliers.find((s) => s.code === "Gone Ltd")!;
    const item = built.items.find((i) => i.code === "LOST-ITEM")!;
    expect(supplier.legacy).toBeUndefined();
    expect(supplier.id).toBe(importId("su", "Gone Ltd"));
    expect(item.legacy).toBeUndefined();
    expect(item.id).toBe(importId("it", "LOST-ITEM"));
    expect(checks.find((c) => c.key === "suppliers")!.placeholder).toBe("su");
    expect(checks.find((c) => c.key === "items")!.placeholder).toBe("it");
  });
});

describe("imported rows keep the old site's timestamps (so a re-run is not refused by its own rows)", () => {
  const t = (rows: Row[]): DumpTable => ({ columns: [], rows, scanned: rows.length });
  const stamp = { creation: "2026-01-05 10:00:00", modified: "2026-01-06 11:30:00.250000" };
  const modified = localDateTime(stamp.modified)!;
  const built = build(new Map<string, DumpTable>([
    ["tabCompany", t([{ name: "X", abbr: "X", ...stamp }])],
    ["tabPurchase Taxes and Charges Template", t([{ name: "GST", title: "GST", ...stamp }])],
    ["tabPayment Term", t([{ name: "Net 30", ...stamp }])],
    ["tabPayment Terms Template", t([{ name: "Net", ...stamp }])],
    ["tabTerms and Conditions", t([{ name: "Std", ...stamp }])],
    ["tabSupplier", t([{ name: "Acme", supplier_name: "Acme", ...stamp }])],
    ["tabAddress", t([{ name: "Acme-Billing", address_title: "Acme", address_line1: "1 Road", city: "X", country: "India", ...stamp }])],
    ["tabContact", t([{ name: "Asha", first_name: "Asha", ...stamp }])],
    ["tabItem", t([{ name: "RM-1", item_code: "RM-1", item_name: "RM 1", stock_uom: "Nos", ...stamp }])],
    ["tabPurchase Order", t([{ name: "PO-1", supplier: "Acme", transaction_date: "2026-01-05", schedule_date: "2026-01-06", company: "X", currency: "INR", docstatus: "0", ...stamp }])],
    ["tabGate Entry", t([{ name: "GE-1", supplier: "Acme", po_no: "PO-1", ...stamp }])],
    ["tabPurchase Receipt", t([{ name: "PR-1", supplier: "Acme", posting_date: "2026-01-06", company: "X", ...stamp }])],
    ["tabLanded Cost Voucher", t([{ name: "LCV-1", posting_date: "2026-01-06", company: "X", ...stamp }])],
    ["tabMaterial Request", t([{ name: "MR-1", transaction_date: "2026-01-06", company: "X", ...stamp }])],
    ["tabStock Entry", t([{ name: "STE-1", posting_date: "2026-01-06", company: "X", ...stamp }])],
    ["tabStock Reconciliation", t([{ name: "SR-1", posting_date: "2026-01-06", company: "X", ...stamp }])],
    ["tabDelivery Note", t([{ name: "DN-1", posting_date: "2026-01-06", company: "X", ...stamp }])],
    ["tabPacking Slip", t([{ name: "PS-1", delivery_note: "DN-1", ...stamp }])],
    ["tabStock Ledger Entry", t([{ name: "SLE-1", item_code: "RM-1", warehouse: "W", posting_date: "2026-01-06", posting_time: "11:00:00", voucher_type: "Purchase Receipt", voucher_no: "PR-1", ...stamp }])],
    ["tabItem Price", t([{ name: "IP-1", item_code: "RM-1", price_list: "Standard Buying", price_list_rate: "10", ...stamp }])],
    ["tabSerial No", t([{ name: "SN-1", item_code: "RM-1", company: "X", ...stamp }])],
    ["tabBatch", t([{ name: "B-1", item: "RM-1", ...stamp }])],
    ["tabQuality Inspection", t([{ name: "QI-1", report_date: "2026-01-06", item_code: "RM-1", ...stamp }])],
  ]));

  it("stamps every imported record of a model with an @updatedAt with the old site's `modified`", () => {
    const withUpdatedAt = tables.filter((g) => g.key && g.stamp && "column" in g.stamp && g.stamp.column === "updatedAt");
    expect(withUpdatedAt.map((g) => g.key)).toEqual(expect.arrayContaining(["orders", "gateEntries", "receipts", "itemPrices", "stockLedgerEntries"]));
    for (const g of withUpdatedAt) {
      const rows = built[g.key!] as { updatedAt?: Date; legacy?: unknown }[];
      expect(rows.length, g.key!).toBeGreaterThan(0);
      for (const r of rows) {
        // An importer placeholder (no legacy) has no source row: Prisma stamps it during the load,
        // which is before the run records its finishedAt, so it is not "saved after" either.
        if (r.legacy === undefined) continue;
        expect(r.updatedAt, g.key!).toEqual(modified);
      }
    }
  });
});
