// Stock › Settings and Stock › Serial No and Batch, drawn from the old site's own definitions as the
// other Stock screens are (doc/screens.ts), the final comparison of 30-11-2026 (owner: "every section,
// subsection, nested page, form … Do not rebuild anything from scratch"; docs/purchase/16).
//
// Where each one's records are:
//   Warehouse (34), Batch (3,021), Serial No (24,803) — loaded by the importer into their own tables, the
//     old row whole in `legacy`;
//   UOM (301), Item Attribute (5, with 29 values) — loaded into typed columns only, so read through an
//     overlay that writes them back under the old fieldnames;
//   Brand (1), UOM Conversion Factor (235), UOM Category (18), Warehouse Type (1), Stock Settings and Item
//     Variant Settings — never loaded by the importer: scripts/0180 copies them from the final backup into
//     purchase_documents.
// Stock Settings and Item Variant Settings are single DocTypes (one record, named by the DocType): their
// list opens the record. They are shown, not edited (`editable: false`): what this module does with each
// setting is fixed in its code (stock/stock-settings.ts says which, and the form says it too). Pure.

import type { DocScreen } from "./screens";
import { PURCHASE_PATHS } from "../routes";

export type StockMasterKey =
  | "stockSettings" | "warehouses" | "uoms" | "itemVariantSettings" | "brands" | "itemAttributes" | "uomConversionFactors"
  | "uomCategories" | "warehouseTypes" | "serialNos" | "batches";

const check = (col: string) => `CASE WHEN ${col} THEN '1' ELSE '0' END`;
const num = (col: string) => `to_char(${col}, 'FM999999999990.000000000')`;

/** UOM: its three typed columns under the old fieldnames (the importer kept no old row). */
export const UOM_OVERLAY_SQL = `
  SELECT u.name AS id, jsonb_build_object('name', u.name, 'uom_name', u.name, 'enabled', ${check("u.enabled")},
    'must_be_whole_number', ${check("u.must_be_whole_number")}, 'docstatus', '0') AS legacy
  FROM purchase_uoms u`;

/** Item Attribute: the old row, its typed columns, and its values (purchase_item_attribute_values) as the child table. */
export const ITEM_ATTRIBUTE_OVERLAY_SQL = `
  SELECT a.id, COALESCE(a.legacy, '{}'::jsonb) || jsonb_build_object('name', a.code, 'attribute_name', a.code,
    'numeric_values', ${check("a.numeric_values")}, 'from_range', ${num("a.from_range")}, 'to_range', ${num("a.to_range")},
    'increment', ${num("a.increment")},
    'item_attribute_values', COALESCE((SELECT jsonb_agg(jsonb_build_object('name', COALESCE(v.erpnext_name, v.id), 'idx', v.idx::text,
      'attribute_value', v.attribute_value, 'abbr', v.abbr, 'parent', a.code, 'parentfield', 'item_attribute_values',
      'parenttype', 'Item Attribute') ORDER BY v.idx) FROM purchase_item_attribute_values v WHERE v.attribute_id = a.id), '[]'::jsonb)) AS legacy
  FROM purchase_item_attributes a`;

const table = (name: string): DocScreen["store"] => ({ kind: "table", table: name, children: {} });
const generic: DocScreen["store"] = { kind: "generic" };
const overlay = (sql: string): DocScreen["store"] => ({ kind: "overlay", sql });

export const STOCK_MASTER_SCREENS: readonly DocScreen[] = [
  // Settings — the old workspace's order.
  { key: "stockSettings", doctype: "Stock Settings", path: PURCHASE_PATHS.stockSettings, card: "Settings", store: generic, sort: { field: "modified", order: "asc" }, editable: false, single: true },
  { key: "warehouses", doctype: "Warehouse", path: PURCHASE_PATHS.warehouses, card: "Settings", store: table("purchase_warehouses"), sort: { field: "modified", order: "desc" }, editable: true, tree: true },
  { key: "uoms", doctype: "UOM", path: PURCHASE_PATHS.uoms, card: "Settings", store: overlay(UOM_OVERLAY_SQL), sort: { field: "name", order: "asc" }, editable: true },
  { key: "itemVariantSettings", doctype: "Item Variant Settings", path: PURCHASE_PATHS.itemVariantSettings, card: "Settings", store: generic, sort: { field: "modified", order: "asc" }, editable: false, single: true },
  { key: "brands", doctype: "Brand", path: PURCHASE_PATHS.brands, card: "Settings", store: generic, sort: { field: "modified", order: "desc" }, editable: true },
  { key: "itemAttributes", doctype: "Item Attribute", path: PURCHASE_PATHS.itemAttributes, card: "Settings", store: overlay(ITEM_ATTRIBUTE_OVERLAY_SQL), sort: { field: "modified", order: "desc" }, editable: true },
  { key: "uomConversionFactors", doctype: "UOM Conversion Factor", path: PURCHASE_PATHS.uomConversionFactors, card: "Settings", store: generic, sort: { field: "modified", order: "desc" }, editable: true },
  // Reached from the forms' links (a conversion factor's Category, a warehouse's Type); not on the workspace.
  { key: "uomCategories", doctype: "UOM Category", path: PURCHASE_PATHS.uomCategories, card: "Settings", store: generic, sort: { field: "modified", order: "desc" }, editable: true },
  // Named by a prompt on the old site (autoname "Prompt"); its one record, Transit, is shown, not added to.
  { key: "warehouseTypes", doctype: "Warehouse Type", path: PURCHASE_PATHS.warehouseTypes, card: "Settings", store: generic, sort: { field: "modified", order: "desc" }, editable: false },
  // Serial No and Batch.
  { key: "serialNos", doctype: "Serial No", path: PURCHASE_PATHS.serialNos, card: "Serial No and Batch", store: table("purchase_serial_nos"), sort: { field: "modified", order: "desc" }, editable: true },
  { key: "batches", doctype: "Batch", path: PURCHASE_PATHS.batches, card: "Serial No and Batch", store: table("purchase_batches"), sort: { field: "modified", order: "desc" }, editable: true },
];

/** The settings DocTypes shown, not edited, and why (the form's note). */
export const SETTINGS_NOTE: Readonly<Record<string, string>> = {
  "Stock Settings":
    "The old site's Stock Settings, as they stood on 30-11-2026. This module applies them as fixed rules (FIFO valuation, no negative stock, items named by Item Code, descriptions cleaned of HTML); the other settings are kept here for reference and are not applied. Changing one needs the code changed with it.",
  "Item Variant Settings":
    "The old site's Item Variant Settings, as they stood on 30-11-2026. A template's save copies the fields this module holds on an item to its variants (Do Not Update Variants was off); the fields listed here that this module does not hold on an item are kept for reference.",
};
