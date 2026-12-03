// The masters of Stock › Items and Pricing in their form (owner, 24-11-2026): what the browser's form
// and the server's save share — a new record's defaults (Frappe's set_default_values), the form
// scripts' toggles (captured from the old site, live-meta-20261121.json: item_group.js,
// shipping_rule.js, pricing_rule.js, product_bundle.js, item_price.js …), which fields may be typed,
// what each link searches (their set_query), and what choosing a link fetches (add_fetch, fetch_from).
// Pure.

import { siteToday } from "../format";
import { PURCHASE_PATHS } from "../routes";
import { isTable, LAYOUT_TYPES, type DoctypeLayout, type LayoutField } from "./layout";
import { dependsOn } from "./depends-on";
import { TOOL_ROW_DETAIL_FIELDS, toolLookup, toolRecompute, toolRowAfterChange } from "../stock/tool-form";

type Doc = Record<string, unknown>;

const NO_VALUE = new Set([...LAYOUT_TYPES, "HTML", "Button", "Image", "Fold", "Heading"]);
const NUMERIC = new Set(["Check", "Int", "Float", "Currency", "Percent", "Rating"]);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);

/** The company the old site defaulted every "company" field to (its only company). */
export const DEFAULT_COMPANY = "Pacific Engineered Surfaces Private Limited";

/** A field's default for a new record (get_default_value; a Select's first option). */
export function defaultOf(f: LayoutField): unknown {
  const d = f.default;
  if (d !== undefined && d !== null && d !== "") {
    // ":Company": the value of this field on the linked Company (get_default_from_boot_docs) — filled by
    // the DocType's own rules from the company (a Stock Entry row's Cost Center), never the text itself.
    if (d.startsWith(":")) return NUMERIC.has(f.fieldtype) ? 0 : undefined;
    if (d === "Today") return siteToday();
    if (NUMERIC.has(f.fieldtype)) return num(d);
    return d;
  }
  if (f.fieldtype === "Select" && f.options) return f.options.split("\n")[0];
  if (f.fieldname === "company" && f.fieldtype === "Link") return DEFAULT_COMPANY;
  return NUMERIC.has(f.fieldtype) ? 0 : undefined;
}

/** Frappe's row name: ten characters of [0-9a-z]. */
function rowName(): string {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => "0123456789abcdefghijklmnopqrstuvwxyz"[b % 36]).join("");
}

/** A new child row with its defaults (a grid's Add Row). */
export function newChildRow(l: DoctypeLayout, idx: number): Doc {
  const row: Doc = { __islocal: 1, name: rowName(), idx, docstatus: 0 };
  for (const f of l.fields) {
    if (NO_VALUE.has(f.fieldtype) || isTable(f)) continue;
    const v = defaultOf(f);
    if (v !== undefined) row[f.fieldname] = v;
  }
  return row;
}

/** The form scripts' toggles for this record: mandatory on/off, fields locked, the form read only. */
export function formRules(doctype: string, doc: Doc, isNew: boolean) {
  const reqd = new Set<string>();
  const notReqd = new Set<string>();
  const locked = new Set<string>();
  const options: Record<string, string> = {};
  let readOnly = false;
  if (doctype === "Shipping Rule") {
    // toggle_reqd: a Fixed rule needs its amount, the others their conditions.
    (doc.calculate_based_on === "Fixed" ? reqd : notReqd).add("shipping_amount");
    (doc.calculate_based_on !== "Fixed" ? reqd : notReqd).add("conditions");
  }
  if (doctype === "Pricing Rule") {
    // toggle_reqd_apply_on, and set_options_for_applicable_for (by selling / buying).
    for (const [on, table] of [["Item Code", "items"], ["Item Group", "item_groups"], ["Brand", "brands"]] as const) (doc.apply_on === on ? reqd : notReqd).add(table);
    options.applicable_for = ["", ...(num(doc.selling) ? ["Customer", "Customer Group", "Territory", "Sales Partner", "Campaign"] : []), ...(num(doc.buying) ? ["Supplier", "Supplier Group"] : [])].join("\n");
  }
  // warehouse.js (as served 30-11-2026): Is Group and Company are never typed on the form (toggle_enable false; the
  // tree's dialog and Convert to Group / Ledger set a group); Warehouse Name is shown only on a new one.
  // (On a new one the tree's dialog gives Is Group and the parent's company, so they are kept there.)
  if (doctype === "Warehouse" && !isNew) {
    locked.add("company");
    locked.add("is_group");
    locked.add("warehouse_name");
  }
  // serial_no.json: the item is set once.
  if (doctype === "Serial No" && !isNew) locked.add("item_code");
  // product_bundle.js: the parent item is chosen once.
  if (doctype === "Product Bundle" && !isNew) locked.add("new_item_code");
  // item_group.js set_root_readonly: "This is a root item group and cannot be edited."
  if (doctype === "Item Group" && !isNew && !str(doc.parent_item_group)) readOnly = true;
  // supplier_group.js set_root_readonly: "This is a root supplier group and cannot be edited."
  if (doctype === "Supplier Group" && !isNew && !str(doc.parent_supplier_group)) readOnly = true;
  return { reqd, notReqd, locked, options, readOnly };
}

/** The layout with the form script's toggles applied (mandatory marks, a Select's options). */
export function effectiveLayout(l: DoctypeLayout, doc: Doc, isNew: boolean): DoctypeLayout {
  const r = formRules(l.doctype, doc, isNew);
  if (!r.reqd.size && !r.notReqd.size && !Object.keys(r.options).length) return l;
  return {
    ...l,
    fields: l.fields.map((f) => {
      let g = f;
      if (r.reqd.has(f.fieldname)) g = { ...g, reqd: true };
      else if (r.notReqd.has(f.fieldname)) g = { ...g, reqd: false };
      if (r.options[f.fieldname] !== undefined) g = { ...g, options: r.options[f.fieldname] };
      return g;
    }),
  };
}

/** May the user set this field (not read only, not hidden, not made read only by a condition)? */
export function mayType(f: LayoutField, doc: Doc, parent?: Doc): boolean {
  if (NO_VALUE.has(f.fieldtype) || f.hidden || f.readOnly || f.fieldtype === "Read Only") return false;
  if (f.readOnlyDependsOn && dependsOn(f.readOnlyDependsOn, { doc, parent })) return false;
  return true;
}

/** The lookup (api/purchase/lookup) a Link to this DocType searches when no set_query narrows it. */
export const LINK_LOOKUP: Readonly<Record<string, string>> = {
  Item: "stdItem",
  "Item Group": "itemGroup",
  Warehouse: "warehouse",
  Company: "company",
  Customer: "customer",
  Supplier: "supplier",
  "Price List": "anyPriceList",
  Currency: "currency",
  UOM: "uom",
  Country: "country",
  "Supplier Group": "supplierGroup",
  "Payment Terms Template": "paymentTermsTemplate",
  "GST HSN Code": "hsnCode",
  "Item Tax Template": "itemTaxTemplate",
  "Tax Category": "taxCategory",
  "Cost Center": "costCenter",
  Account: "account",
  Batch: "batch",
  "Purchase Order": "purchaseOrder",
  "Stock Entry Type": "stockEntryType",
  Brand: "brand",
  "UOM Category": "uomCategory",
  "Warehouse Type": "warehouseType",
  "Consumption Department": "consumptionDepartment",
};

export interface LinkLookup {
  type: string;
  params?: Record<string, string | null>;
}

/** What a Link searches on this form (the form scripts' set_query, then the DocType's own search). */
export function lookupFor(doctype: string, table: string | null, f: LayoutField, doc: Doc, row?: Doc): LinkLookup | null {
  // The Tools card's forms (stock/tool-form.ts), Dynamic Links included.
  const tool = toolLookup(doctype, table, f, doc, row);
  if (tool !== undefined) return tool;
  if (f.fieldtype !== "Link" || !f.options) return null;
  if (doctype === "Item Group" && table === null && f.fieldname === "parent_item_group") return { type: "parentItemGroup", params: { exclude: str(doc.item_group_name) || null } };
  // supplier_group.js: the parent is a group, and not the group itself.
  if (doctype === "Supplier Group" && table === null && f.fieldname === "parent_supplier_group") return { type: "parentSupplierGroup", params: { exclude: str(doc.supplier_group_name) || null } };
  if (doctype === "Item Price" && f.fieldname === "item_code") return { type: "stdItem", params: { variants: "0" } };
  if (doctype === "Item Price" && f.fieldname === "batch_no") return { type: "batch", params: { item: str(doc.item_code) || null } };
  if (doctype === "Item Alternative" && f.fieldname === "item_code") return { type: "alternativeItem" };
  if (doctype === "Product Bundle" && table === null && f.fieldname === "new_item_code") return { type: "bundleItem" };
  if (doctype === "Pricing Rule" && f.fieldname === "for_price_list") {
    return { type: "anyPriceList", params: { buying: num(doc.buying) ? "1" : null, selling: num(doc.selling) ? "1" : null, currency: str(doc.currency) || null } };
  }
  // warehouse.js: the parent is a group of the same company, not the warehouse itself.
  // batch.js / serial_no.js: item_query for stock items with batches / serial numbers.
  if (doctype === "Batch" && table === null && f.fieldname === "item") return { type: "stdItem", params: { stock: "1", batch: "1" } };
  if (doctype === "Serial No" && table === null && f.fieldname === "item_code") return { type: "stdItem", params: { stock: "1", serial: "1" } };
  // warehouse.js: an in-transit warehouse is a non-group Transit warehouse of the company.
  if (doctype === "Warehouse" && table === null && f.fieldname === "default_in_transit_warehouse") return { type: "warehouse", params: { company: str(doc.company) || null, type: "Transit" } };
  if (doctype === "Warehouse" && table === null && f.fieldname === "parent_warehouse") return { type: "parentWarehouse", params: { company: str(doc.company) || null, exclude: str(doc.name) || null } };
  if (doctype === "Shipping Rule" && f.fieldname === "account") return { type: "account", params: { company: str(doc.company) || null } };
  const type = LINK_LOOKUP[f.options];
  if (!type) return null;
  const company = str((row ?? doc).company) || str(doc.company) || null;
  return type === "warehouse" || type === "costCenter" || type === "account" ? { type, params: { company } } : { type };
}

/** What choosing a link fills: fetch_from fields, and the form script's add_fetch (target ← source). */
export function fetchesFor(doctype: string, l: DoctypeLayout, linkField: string): { target: string; source: string }[] {
  const out = l.fields.filter((f) => f.fetchFrom?.startsWith(`${linkField}.`)).map((f) => ({ target: f.fieldname, source: f.fetchFrom!.slice(linkField.length + 1) }));
  if (doctype === "Item Price" && linkField === "price_list") out.push({ target: "buying", source: "buying" }, { target: "selling", source: "selling" }, { target: "currency", source: "currency" });
  if (doctype === "Item Price" && linkField === "item_code") out.push({ target: "item_name", source: "item_name" }, { target: "item_description", source: "description" }, { target: "uom", source: "stock_uom" });
  return out;
}

/**
 * A new row of a document's table, as its form script made one: a Material Request's row takes the
 * request's Required By and its Set Source / Set Target Warehouse (material_request.js items_add,
 * erpnext.utils.copy_value_in_all_rows).
 */
export function childRowFor(doctype: string, table: string, l: DoctypeLayout, parent: Doc, idx: number): Doc {
  const row = newChildRow(l, idx);
  if (doctype === "Stock Entry" && table === "items") {
    if (str(parent.from_warehouse)) row.s_warehouse = parent.from_warehouse;
    if (str(parent.to_warehouse)) row.t_warehouse = parent.to_warehouse;
  }
  if (doctype === "Material Request" && table === "items") {
    if (str(parent.schedule_date)) row.schedule_date = parent.schedule_date;
    if (str(parent.set_warehouse)) row.warehouse = parent.set_warehouse;
    if (str(parent.set_from_warehouse)) row.from_warehouse = parent.set_from_warehouse;
  }
  return row;
}

/** The fields of a row that ask the server for the item's values (get_item_details). */
export const ROW_DETAIL_FIELDS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  "Material Request": { items: ["item_code", "uom", "warehouse"] },
  // stock_entry.js: item_code, uom, s_warehouse, t_warehouse, qty ask again (the rate depends on the quantity).
  "Stock Entry": { items: ["item_code", "uom", "s_warehouse", "t_warehouse", "qty"] },
  ...TOOL_ROW_DETAIL_FIELDS,
};

/** A row's own arithmetic as the form did it (Stock Qty = Qty × UOM Conversion Factor). */
export function rowAfterChange(doctype: string, table: string, row: Doc, fieldname: string): Doc {
  const tool = toolRowAfterChange(doctype, table, row, fieldname);
  if (tool) return tool;
  if (doctype === "Stock Entry" && table === "items" && ["qty", "conversion_factor", "basic_rate"].includes(fieldname)) {
    const transfer = Math.round(num(row.qty) * num(row.conversion_factor || 1) * 1e9) / 1e9;
    const basic = Math.round(transfer * num(row.basic_rate) * 1e3) / 1e3;
    return { ...row, transfer_qty: transfer, basic_amount: basic, amount: Math.round((basic + num(row.additional_cost)) * 1e3) / 1e3 };
  }
  if (doctype === "Material Request" && table === "items" && (fieldname === "qty" || fieldname === "conversion_factor")) {
    return { ...row, stock_qty: Math.round(num(row.qty) * num(row.conversion_factor) * 1e9) / 1e9 };
  }
  return row;
}

/** A Select's reaction in a form script (pricing_rule.js rate_or_discount, set_options_for_applicable_for). */
export function afterChange(doctype: string, doc: Doc, fieldname: string): Doc {
  if (doctype === "Stock Entry") {
    // from_warehouse / to_warehouse: copied into every row (stock_entry.js copy_value_in_all_rows).
    const into: Record<string, string> = { from_warehouse: "s_warehouse", to_warehouse: "t_warehouse" };
    const target = into[fieldname];
    if (!target || !str(doc[fieldname])) return doc;
    const rows = Array.isArray(doc.items) ? (doc.items as Doc[]) : [];
    return { ...doc, items: rows.map((r) => ({ ...r, [target]: doc[fieldname] })) };
  }
  if (doctype === "Material Request") {
    // set_warehouse / set_from_warehouse / schedule_date: copied into every row (copy_value_in_all_rows).
    const into: Record<string, string> = { set_warehouse: "warehouse", set_from_warehouse: "from_warehouse", schedule_date: "schedule_date" };
    const target = into[fieldname];
    if (!target || !str(doc[fieldname])) return doc;
    const rows = Array.isArray(doc.items) ? (doc.items as Doc[]) : [];
    return { ...doc, items: rows.map((r) => ({ ...r, [target]: doc[fieldname] })) };
  }
  if (doctype !== "Pricing Rule") return doc;
  const next = { ...doc };
  if (fieldname === "rate_or_discount" && next.rate_or_discount === "Rate") next.for_price_list = "";
  if (fieldname === "selling" || fieldname === "buying") {
    const allowed = formRules(doctype, next, false).options.applicable_for.split("\n");
    if (!allowed.includes(str(next.applicable_for))) next.applicable_for = "";
  }
  return next;
}

/** The custom buttons of the form (item_group.js, price_list.js): label and where it goes. */
/** A form's custom button: a page it opens, or an action the server runs on the record (doc-actions formButtonAction). */
export type FormButton = { label: string; href: string; action?: undefined } | { label: string; action: FormButtonAction; href?: undefined };
export type FormButtonAction = "warehouseConvert" | "warehouseToggle";

export function formButtons(doctype: string, name: string | null, paths: { itemGroups: string; items: string; itemPrices: string }, doc?: Doc): FormButton[] {
  if (doctype === "Item Group") {
    return [{ label: "Item Group Tree", href: `${paths.itemGroups}?view=tree` }, ...(name ? [{ label: "Items", href: `${paths.items}?item_group=${encodeURIComponent(name)}` }] : [])];
  }
  if (doctype === "Price List" && name) return [{ label: "Add / Edit Prices", href: `${paths.itemPrices}?price_list=${encodeURIComponent(name)}` }];
  // warehouse.js: "Stock Balance" (the report for this warehouse); batch.js: "View Ledger" (from 01-01-2000).
  if (doctype === "Warehouse" && name) {
    const company = str(doc?.company);
    // warehouse.js refresh, in its order: Enable / Disable, Stock Balance, Convert to Ledger / Group.
    return [
      { label: num(doc?.disabled) ? "Enable" : "Disable", action: "warehouseToggle" },
      { label: "Stock Balance", href: `${PURCHASE_PATHS.stockBalance}?warehouse=${encodeURIComponent(name)}${company ? `&company=${encodeURIComponent(company)}` : ""}` },
      { label: num(doc?.is_group) ? "Convert to Ledger" : "Convert to Group", action: "warehouseConvert" },
    ];
  }
  // batch.js: View Ledger opens the Stock Ledger for the batch (its other filters at their defaults).
  if (doctype === "Batch" && name) return [{ label: "View Ledger", href: `${PURCHASE_PATHS.stockLedger}?batch_no=${encodeURIComponent(name)}` }];
  return [];
}

/**
 * A document's own totals as its form kept them live (stock_entry.js calculate_total_additional_costs,
 * set_total_amount …); the server works them out again on save.
 */
export function recompute(doctype: string, doc: Doc): Doc {
  const tool = toolRecompute(doctype, doc);
  if (tool) return tool;
  if (doctype !== "Stock Entry") return doc;
  const rows = Array.isArray(doc.items) ? (doc.items as Doc[]) : [];
  const r3 = (n: number) => Math.round(n * 1e3) / 1e3;
  const out = r3(rows.filter((r) => str(r.s_warehouse)).reduce((s, r) => s + num(r.amount), 0));
  const inc = r3(rows.filter((r) => str(r.t_warehouse)).reduce((s, r) => s + num(r.amount), 0));
  const extra = Array.isArray(doc.additional_costs) ? (doc.additional_costs as Doc[]) : [];
  return { ...doc, total_outgoing_value: out, total_incoming_value: inc, value_difference: r3(inc - out), total_additional_costs: r3(extra.reduce((s, c) => s + num(c.amount), 0)) };
}
