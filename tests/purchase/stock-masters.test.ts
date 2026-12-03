import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LAYOUTS } from "@/lib/purchase/doc/layouts";
import { formButtons, formRules } from "@/lib/purchase/doc/master-form";
import { DOC_SCREENS, screenBySegment, screenOf, storeFrom } from "@/lib/purchase/doc/screens";
import { SETTINGS_NOTE, STOCK_MASTER_SCREENS } from "@/lib/purchase/doc/screens-stock";
import { nestedSetNumbers, serialNoMaintenanceStatus, serialNoStatus, warehouseName, warehouseTreeValues } from "@/lib/purchase/doc/stock-masters-rules";
import { LIKE_DOCTYPE } from "@/lib/purchase/like-rules";
import { PURCHASE_MODULES, PURCHASE_PATHS } from "@/lib/purchase/routes";

// Stock › Settings and Serial No and Batch (final comparison, 30-11-2026; docs/purchase/16).

const root = join(__dirname, "..", "..");

describe("Stock › Settings and Serial No and Batch: the screens", () => {
  it("draws each from the old site's own definition, found by its path", () => {
    for (const s of STOCK_MASTER_SCREENS) {
      expect(LAYOUTS[s.doctype], s.doctype).toBeDefined();
      expect(screenBySegment(s.path.slice("/purchase/".length))).toBe(s);
      expect(DOC_SCREENS).toContain(s);
      expect(LIKE_DOCTYPE[s.key as keyof typeof LIKE_DOCTYPE]).toBe(s.doctype);
    }
  });

  it("keeps each record where its rows are: own tables, the overlays of typed columns, the generic table", () => {
    expect(storeFrom(screenOf("Warehouse")!)).toBe('"purchase_warehouses" t');
    expect(storeFrom(screenOf("Batch")!)).toBe('"purchase_batches" t');
    expect(storeFrom(screenOf("Serial No")!)).toBe('"purchase_serial_nos" t');
    expect(storeFrom(screenOf("UOM")!)).toMatch(/^\(\s*SELECT u\.name AS id/);
    expect(storeFrom(screenOf("Item Attribute")!)).toMatch(/item_attribute_values/);
    for (const d of ["Brand", "UOM Conversion Factor", "UOM Category", "Warehouse Type", "Stock Settings", "Item Variant Settings"]) expect(screenOf(d)!.store.kind).toBe("generic");
  });

  it("shows the two settings as one record each, not edited, with a note saying what is applied", () => {
    for (const d of ["Stock Settings", "Item Variant Settings"]) {
      const s = screenOf(d)!;
      expect([s.single, s.editable]).toEqual([true, false]);
      expect(LAYOUTS[d].issingle).toBe(true);
      expect(SETTINGS_NOTE[d]).toMatch(/not applied|kept for reference/);
    }
    expect(screenOf("Warehouse Type")!.editable).toBe(false);
  });

  it("holds every Stock Settings field the old site had, under its tabs", () => {
    const names = LAYOUTS["Stock Settings"].fields.map((f) => f.fieldname);
    for (const f of ["item_naming_by", "valuation_method", "default_warehouse", "stock_uom", "auto_insert_price_list_rate_if_missing", "allow_negative_stock", "action_if_quality_inspection_is_rejected", "use_naming_series", "naming_series_prefix", "auto_indent", "stock_frozen_upto"]) {
      expect(names).toContain(f);
    }
    expect(LAYOUTS["Stock Settings"].fields.filter((f) => f.fieldtype === "Tab Break").map((f) => f.label)).toEqual(["Defaults", "Stock Validations", "Serial & Batch Item", "Stock Planning", "Stock Closing"]);
    expect(LAYOUTS["UOM Conversion Factor"].autoname).toBe("MAT-UOM-CNV-.#####");
    expect(LAYOUTS["Item Attribute"].fields.find((f) => f.fieldname === "item_attribute_values")?.options).toBe("Item Attribute Value");
  });

  it("puts the cards in the old workspace's order, every row a known page", () => {
    const stock = PURCHASE_MODULES.find((m) => m.key === "stock")!;
    const known = new Set<string>(Object.values(PURCHASE_PATHS));
    for (const g of stock.groups) for (const r of g.rows) expect(known.has(r.href), r.label).toBe(true);
    expect(stock.groups.find((g) => g.label === "Settings")!.rows.map((r) => r.label)).toEqual([
      "Stock Settings", "Warehouse", "Unit of Measure (UOM)", "Item Variant Settings", "Brand", "Item Attribute", "UOM Conversion Factor",
      // Stock Consumption (owner, 03-12-2026).
      "Consumption Department",
    ]);
  });

  it("locks what warehouse.js and serial_no locked, and offers their buttons", () => {
    expect([...formRules("Warehouse", {}, false).locked]).toEqual(["company", "is_group", "warehouse_name"]);
    expect([...formRules("Warehouse", {}, true).locked]).toEqual([]);
    expect([...formRules("Serial No", {}, false).locked]).toEqual(["item_code"]);
    const paths = { itemGroups: "", items: "", itemPrices: "" };
    expect(formButtons("Warehouse", "Stores - PESPL", paths, { company: "Pacific Engineered Surfaces Private Limited", is_group: 0, disabled: 0 })).toEqual([
      { label: "Disable", action: "warehouseToggle" },
      { label: "Stock Balance", href: "/purchase/stock-balance?warehouse=Stores%20-%20PESPL&company=Pacific%20Engineered%20Surfaces%20Private%20Limited" },
      { label: "Convert to Group", action: "warehouseConvert" },
    ]);
    expect(formButtons("Warehouse", "All Warehouses - PESPL", paths, { is_group: 1, disabled: 1 }).map((b) => b.label)).toEqual(["Enable", "Stock Balance", "Convert to Ledger"]);
    expect(formButtons("Warehouse", null, paths)).toEqual([]);
    expect(formButtons("Batch", "B-1", paths, { item: "RM 1" })[0].href).toBe("/purchase/stock-ledger?batch_no=B-1");
  });
});

describe("the masters' rules", () => {
  it("names a warehouse as warehouse.py did", () => {
    expect(warehouseName("Stores", "PESPL")).toBe("Stores - PESPL");
    expect(warehouseName("Stores - PESPL", "PESPL")).toBe("Stores - PESPL");
    expect(warehouseName("Stores", null)).toBe("Stores");
  });

  // The old site's tree on 30-11-2026 (part): contiguous, several roots.
  const OLD = [
    { name: "All Warehouses - PESPL", parent: null, lft: 1 }, { name: "Stores - PESPL", parent: "All Warehouses - PESPL", lft: 2 },
    { name: "Work In Progress - PESPL", parent: "All Warehouses - PESPL", lft: 4 }, { name: "Scrap - PESPL", parent: null, lft: 7 },
    { name: "All Warehouses - PP", parent: null, lft: 9 }, { name: "Stores - PP", parent: "All Warehouses - PP", lft: 10 },
  ];
  const OLD_NUMBERS = { "All Warehouses - PESPL": [1, 6], "Stores - PESPL": [2, 3], "Work In Progress - PESPL": [4, 5], "Scrap - PESPL": [7, 8], "All Warehouses - PP": [9, 12], "Stores - PP": [10, 11] };

  it("numbers the warehouse tree as NestedSet did, leaving an unchanged tree's numbers as they were", () => {
    const got = nestedSetNumbers(OLD);
    expect(Object.fromEntries([...got].map(([k, v]) => [k, [v.lft, v.rgt]]))).toEqual(OLD_NUMBERS);
  });

  it("puts a new warehouse last under its parent and shifts the numbers after it", () => {
    const got = nestedSetNumbers([...OLD, { name: "Mixer - PESPL", parent: "All Warehouses - PESPL", lft: null }]);
    expect(got.get("Mixer - PESPL")).toEqual({ lft: 6, rgt: 7 });
    expect(got.get("All Warehouses - PESPL")).toEqual({ lft: 1, rgt: 8 });
    expect(got.get("Stores - PP")).toEqual({ lft: 12, rgt: 13 });
  });

  it("places a node stored with lft 0 (a new record's default) or none last, never first", () => {
    const toNull = (lft: number | null) => (lft && lft > 0 ? lft : null);
    const got = nestedSetNumbers([{ name: "New - PESPL", parent: "All Warehouses - PESPL", lft: toNull(0) }, ...OLD]);
    expect(got.get("Stores - PESPL")).toEqual({ lft: 2, rgt: 3 });
    expect(got.get("New - PESPL")).toEqual({ lft: 6, rgt: 7 });
  });

  it("refuses a loop", () => {
    expect(nestedSetNumbers([{ name: "A", parent: "B", lft: 1 }, { name: "B", parent: "A", lft: 2 }]).size).toBe(0);
  });

  it("rolls each warehouse's stock value into the groups above it (the tree's figure)", () => {
    const v = warehouseTreeValues(OLD, new Map([["Stores - PESPL", 100.5], ["Work In Progress - PESPL", 20], ["Stores - PP", 5]]));
    expect(v.get("All Warehouses - PESPL")).toBe(120.5);
    expect(v.get("All Warehouses - PP")).toBe(5);
    expect(v.get("Scrap - PESPL")).toBe(0);
  });

  it("works out a Serial No's maintenance status and status as serial_no.py did", () => {
    const today = "2026-11-30";
    expect(serialNoMaintenanceStatus("", "", today)).toBeNull();
    expect(serialNoMaintenanceStatus("2026-12-01", "", today)).toBe("Under Warranty");
    expect(serialNoMaintenanceStatus("2026-01-01", "2027-01-01", today)).toBe("Under AMC");
    expect(serialNoMaintenanceStatus("2027-01-01", "2026-01-01", today)).toBe("Under Warranty");
    expect(serialNoStatus({ deliveryDocumentType: "Delivery Note", warrantyExpiryDate: "", warehouse: "Stores - PESPL" }, today)).toBe("Delivered");
    expect(serialNoStatus({ deliveryDocumentType: "", warrantyExpiryDate: "2026-11-30", warehouse: "Stores - PESPL" }, today)).toBe("Expired");
    expect(serialNoStatus({ deliveryDocumentType: "", warrantyExpiryDate: "", warehouse: "" }, today)).toBe("Inactive");
    expect(serialNoStatus({ deliveryDocumentType: "", warrantyExpiryDate: "", warehouse: "Stores - PESPL" }, today)).toBe("Active");
  });
});

describe("scripts/0180 (not run): the old records the importer never loaded", () => {
  const sql = readFileSync(join(root, "scripts/0180-purchase-stock-settings-masters.sql"), "utf8").replace(/\r\n/g, "\n");

  it("loads 257 records into purchase_documents, idempotently, in one transaction with its log row", () => {
    expect(sql.match(/^ {2}\('pdoc_/gm)?.length).toBe(257);
    expect(sql).toMatch(/^BEGIN;/m);
    expect(sql).toMatch(/^COMMIT;/m);
    expect(sql).toMatch(/ON CONFLICT \(doctype, erpnext_name\) DO NOTHING/);
    expect(sql).toMatch(/'0180-purchase-stock-settings-masters'/);
    expect(sql).toMatch(/HAVING count\(\*\) > 0;/);
    for (const d of ["Brand", "UOM Category", "UOM Conversion Factor", "Warehouse Type", "Stock Settings", "Item Variant Settings"]) expect(sql).toContain(`'${d}', '`);
  });

  it("raises the UOM Conversion Factor counter, never lowering it, and refuses without its tables", () => {
    expect(sql).toMatch(/SET current = GREATEST\(purchase_naming_series\.current, EXCLUDED\.current\)/);
    for (const t of ["action_log", "purchase_documents", "purchase_naming_series"]) expect(sql).toContain(`to_regclass('${t}') IS NULL`);
  });

  it("keeps the old values in the backup's text form", () => {
    expect(sql).toContain('"valuation_method":"FIFO"');
    expect(sql).toContain('"allow_negative_stock":"0"');
    expect(sql).toContain('"value":"118.110000000"');
    expect(sql).toMatch(/"creation":"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}"/);
  });
});

describe("the Item form's stock side (item.js, item_dashboard)", () => {
  it("offers View › Stock Balance, Stock Ledger, Stock Projected Qty for a stock item, and a template's two more", async () => {
    const { itemViewLinks, itemActionLinks } = await import("@/lib/purchase/masters/item/stock-dashboard");
    expect(itemViewLinks("RM 1", { isStockItem: true, isTemplate: false }).map((l) => l.href)).toEqual([
      "/purchase/stock-balance?item_code=RM%201", "/purchase/stock-ledger?item_code=RM%201", "/purchase/stock-projected-qty?item_code=RM%201",
    ]);
    expect(itemViewLinks("T", { isStockItem: false, isTemplate: true }).map((l) => l.label)).toEqual(["Item Variant Settings", "Variant Details Report"]);
    expect(itemActionLinks("RM 1")).toEqual([{ label: "Add / Edit Prices", href: "/purchase/item-prices?item_code=RM%201" }]);
  });

  it("draws Stock Levels as item_dashboard did: Bins with any quantity, most stock first, 20 to a page", async () => {
    const { stockLevels, barWidth } = await import("@/lib/purchase/masters/item/stock-dashboard");
    const b = (warehouse: string, actualQty: number, projectedQty = actualQty, reservedQty = 0) => ({ warehouse, actualQty, projectedQty, reservedQty, reservedQtyForProduction: 0, reservedQtyForSubContract: 0 });
    const out = stockLevels([b("Empty", 0), b("Mixer", 5, 9), b("Stores", 40, 40, 2), ...Array.from({ length: 20 }, (_, i) => b(`W${i}`, 1))]);
    expect(out.rows[0]).toMatchObject({ warehouse: "Stores", totalReserved: 2, pendingQty: 0 });
    expect(out.rows[1]).toMatchObject({ warehouse: "Mixer", pendingQty: 4 });
    expect(out.rows.length).toBe(20);
    expect(out.more).toBe(true);
    expect(out.maxCount).toBe(40);
    expect([barWidth(5, 40), barWidth(0, 40, 5), barWidth(40, 40)]).toEqual([12, 5, 100]);
  });
});

describe("Stock Settings: what is applied, and the automatic Item Price", () => {
  it("accounts for every Stock Settings field the old site had, with its old value", async () => {
    const { STOCK_SETTINGS_USE } = await import("@/lib/purchase/stock/stock-settings");
    const sql = readFileSync(join(root, "scripts/0180-purchase-stock-settings-masters.sql"), "utf8").replace(/\r\n/g, "\n");
    const old = JSON.parse(/'Stock Settings', 'Stock Settings', '(\{.*?\})'::jsonb/.exec(sql)![1].replace(/''/g, "'")) as Record<string, string | null>;
    const fields = LAYOUTS["Stock Settings"].fields.filter((f) => !["Tab Break", "Section Break", "Column Break", "HTML"].includes(f.fieldtype)).map((f) => f.fieldname);
    expect(STOCK_SETTINGS_USE.map((u) => u.field).sort()).toEqual(fields.filter((f) => f in old).sort());
    for (const u of STOCK_SETTINGS_USE) expect(u.old, u.field).toBe(old[u.field] ?? "");
  });

  it("adds the price list's Item Price at the rate per stock unit, as insert_item_price did", async () => {
    const { autoItemPrice } = await import("@/lib/purchase/stock/stock-settings");
    const a = { itemCode: "RM 1", priceList: "Standard Buying", currency: "INR", priceListCurrency: "INR", rate: 500, priceListRate: 0, conversionFactor: 25, stockUom: "Kg" };
    const s = { autoInsert: true, updateExisting: false, basedOn: "Rate" as const };
    expect(autoItemPrice(a, s, null)).toEqual({ kind: "insert", itemCode: "RM 1", priceList: "Standard Buying", currency: "INR", uom: "Kg", priceListRate: 20, message: "Item Price added for RM 1 in Price List Standard Buying" });
    expect(autoItemPrice(a, s, { name: "x", priceListRate: 18 })).toEqual({ kind: "none" });
    expect(autoItemPrice(a, { ...s, updateExisting: true }, { name: "x", priceListRate: 18 })).toMatchObject({ kind: "update", priceListRate: 20 });
    expect(autoItemPrice({ ...a, priceListCurrency: "USD" }, s, null)).toEqual({ kind: "none" });
    expect(autoItemPrice({ ...a, rate: 0 }, s, null)).toEqual({ kind: "none" });
    expect(autoItemPrice(a, { ...s, autoInsert: false }, null)).toEqual({ kind: "none" });
  });
});

describe("the Stock workspace's dashboard", () => {
  it("draws a Sum chart month by month over the last year", async () => {
    const { monthlyBuckets, lastYearFrom } = await import("@/lib/purchase/stock/stock-workspace");
    expect(lastYearFrom("2026-11-30")).toBe("2025-11-30");
    expect(lastYearFrom("2028-02-29")).toBe("2027-02-28");
    const b = monthlyBuckets([{ date: "2025-11-29", value: 9 }, { date: "2025-11-30", value: 1 }, { date: "2026-11-02", value: 5 }, { date: "2026-11-15", value: 5 }], "2026-11-30");
    expect(b.length).toBe(13);
    expect([b[0].label, b[0].value, b[12].label, b[12].value]).toEqual(["Nov 2025", 1, "Nov 2026", 10]);
  });

  it("charts the ten warehouses holding the most value, groups left out", async () => {
    const { warehouseWiseStockValue } = await import("@/lib/purchase/stock/stock-workspace");
    const rows = warehouseWiseStockValue([
      { warehouse: "Stores", isGroup: false, stockValue: 10 }, { warehouse: "Stores", isGroup: false, stockValue: 5 },
      { warehouse: "All", isGroup: true, stockValue: 99 }, { warehouse: "Mixer", isGroup: false, stockValue: 20 }, { warehouse: "Scrap", isGroup: false, stockValue: 0 },
    ]);
    expect(rows).toEqual([{ label: "Mixer", value: 20 }, { label: "Stores", value: 15 }]);
  });
});
