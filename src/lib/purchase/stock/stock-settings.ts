// The old site's Stock Settings (as they stood on 30-11-2026, scripts/0180) and what this module does with
// each — the final comparison's answer to "a settings form whose values the engine ignores" (docs/purchase/16).
// Every setting is APPLIED (the module behaves so, fixed in its code), KEPT (shown, not applied, and nothing
// is lost by it: blank or off on the old site, or for a feature not held here), WAITS (a rule written here,
// not yet called by the save it belongs to), or MISSING (the old site applied it and this module does not yet:
// a gap, in another lane's save). Pure.

/**
 * Stock Settings' Default Warehouse on the old site. ERPNext's get_item_warehouse fell back to it when a row had
 * neither a Set Warehouse nor an item default, if it existed in the document's company. Since the owner took
 * Target Warehouse off the Purchase Order (1 Dec 2026), it is how a PO row still names where its goods go, so the
 * Purchase Receipt made from it opens with the warehouse filled.
 */
export const STOCK_DEFAULT_WAREHOUSE = "Stores - PESPL";

export type SettingUse = { field: string; label: string; old: string; use: "applied" | "kept" | "waits" | "missing"; where: string };

export const STOCK_SETTINGS_USE: readonly SettingUse[] = [
  { field: "item_naming_by", label: "Item Naming By", old: "Item Code", use: "applied", where: "Item is named by its Item Code (masters/item/server.ts)" },
  { field: "valuation_method", label: "Default Valuation Method", old: "FIFO", use: "applied", where: "FIFO queues (stock/valuation.ts, stock-post.ts)" },
  { field: "item_group", label: "Default Item Group", old: "", use: "kept", where: "blank on the old site" },
  { field: "default_warehouse", label: "Default Warehouse", old: "Stores - PESPL", use: "applied", where: "a Purchase Order row of a stock item with no warehouse of its own (no Set Warehouse, no item default) takes it, as get_item_warehouse did (orders/masters.ts itemDetails, orders/save.ts)" },
  { field: "sample_retention_warehouse", label: "Sample Retention Warehouse", old: "", use: "kept", where: "blank on the old site" },
  { field: "stock_uom", label: "Default Stock UOM", old: "Nos", use: "kept", where: "a new item's Default Unit of Measure is typed" },
  { field: "auto_insert_price_list_rate_if_missing", label: "Auto Insert Item Price If Missing", old: "1", use: "waits", where: "autoItemPrice below; to be called by the PO and receipt saves (lanes 3 and 5)" },
  { field: "update_price_list_based_on", label: "Update Price List Based On", old: "Rate", use: "waits", where: "autoItemPrice" },
  { field: "update_existing_price_list_rate", label: "Update Existing Price List Rate", old: "0", use: "waits", where: "autoItemPrice" },
  { field: "over_delivery_receipt_allowance", label: "Over Delivery/Receipt Allowance (%)", old: "0", use: "missing", where: "0 % refused a receipt above its PO line's quantity; the receipt's save does not check it yet (Purchase Receipt, lane 5)" },
  { field: "mr_qty_allowance", label: "Over Transfer Allowance", old: "0", use: "applied", where: "a Stock Entry may not take a request row past its quantity: \"This document is over limit by …\" (stock/material-request.ts, from Stock Entry's submit)" },
  { field: "role_allowed_to_over_deliver_receive", label: "Role Allowed to Over Deliver/Receive", old: "Accounts User", use: "kept", where: "no allowance, so no role is asked" },
  { field: "allow_negative_stock", label: "Allow Negative Stock", old: "0", use: "applied", where: "stock below zero stops the posting (stock/stock-post.ts)" },
  { field: "show_barcode_field", label: "Show Barcode Field in Stock Transactions", old: "1", use: "kept", where: "the forms' Scan Barcode fields are drawn from their layouts" },
  { field: "clean_description_html", label: "Convert Item Description to Clean HTML in Transactions", old: "1", use: "applied", where: "Item's description cleaned on save (masters/item/server.ts)" },
  { field: "action_if_quality_inspection_is_not_submitted", label: "Action If Quality Inspection Is Not Submitted", old: "Stop", use: "missing", where: "Stop refused a receipt whose inspection-required item had no submitted Quality Inspection; the receipt's submit does not check it yet (lane 5)" },
  { field: "action_if_quality_inspection_is_rejected", label: "Action If Quality Inspection Is Rejected", old: "Stop", use: "missing", where: "Stop refused a receipt with a rejected inspection; not checked yet (lane 5)" },
  { field: "automatically_set_serial_nos_based_on_fifo", label: "Automatically Set Serial Nos Based on FIFO", old: "1", use: "kept", where: "serial-numbered items are not moved by this module's Stock Entry" },
  { field: "set_qty_in_transactions_based_on_serial_no_input", label: "Set Qty in Transactions Based on Serial No Input", old: "1", use: "kept", where: "as above" },
  { field: "allow_existing_serial_no", label: "Allow existing Serial No to be Manufactured/Received again", old: "1", use: "kept", where: "as above" },
  { field: "disable_serial_no_and_batch_selector", label: "Disable Serial No And Batch Selector", old: "0", use: "kept", where: "as above" },
  { field: "use_naming_series", label: "Have Default Naming Series for Batch ID?", old: "0", use: "applied", where: "a new Batch is named by its Batch ID (doc/stock-masters-save.ts)" },
  { field: "naming_series_prefix", label: "Naming Series Prefix", old: "BATCH-", use: "kept", where: "unused while the series is off" },
  { field: "auto_indent", label: "Raise Material Request When Stock Reaches Re-order Level", old: "1", use: "kept", where: "no item has a re-order level on the old site, so it never raised one" },
  { field: "reorder_email_notify", label: "Notify by Email on Creation of Automatic Material Request", old: "0", use: "kept", where: "off" },
  { field: "allow_from_dn", label: "Allow Material Transfer from Delivery Note to Sales Invoice", old: "0", use: "kept", where: "off; Selling" },
  { field: "allow_from_pr", label: "Allow Material Transfer from Purchase Receipt to Purchase Invoice", old: "0", use: "kept", where: "off" },
  { field: "stock_frozen_upto", label: "Stock Frozen Up To", old: "", use: "kept", where: "blank: nothing frozen" },
  { field: "stock_frozen_upto_days", label: "Freeze Stocks Older Than (Days)", old: "0", use: "kept", where: "0: nothing frozen" },
  { field: "role_allowed_to_create_edit_back_dated_transactions", label: "Role Allowed to Create/Edit Back-dated Transactions", old: "", use: "kept", where: "blank" },
  { field: "stock_auth_role", label: "Role Allowed to Edit Frozen Stock", old: "", use: "kept", where: "blank" },
];

export interface AutoItemPriceArgs {
  itemCode: string;
  priceList: string | null;
  /** The document's currency, and the price list's. */
  currency: string;
  priceListCurrency: string | null;
  rate: number;
  priceListRate: number;
  conversionFactor: number;
  stockUom: string;
  isInternalSupplier?: boolean;
}

export interface AutoItemPriceSettings {
  autoInsert: boolean;
  updateExisting: boolean;
  basedOn: "Rate" | "Price List Rate";
}

export type AutoItemPrice =
  | { kind: "none" }
  | { kind: "insert"; itemCode: string; priceList: string; currency: string; uom: string; priceListRate: number; message: string }
  | { kind: "update"; name: string; priceListRate: number; message: string };

/**
 * get_item_details.insert_item_price (ERPNext 14.92): on a buying document's line with a rate, the price list's
 * Item Price (item, list, currency, stock UOM) is added when there is none — at the rate per stock unit — and,
 * with Update Existing Price List Rate on, moved to the new rate. `existing` is that Item Price, if any.
 */
export function autoItemPrice(a: AutoItemPriceArgs, s: AutoItemPriceSettings, existing: { name: string; priceListRate: number } | null): AutoItemPrice {
  if (!a.priceList || !a.rate || a.isInternalSupplier) return { kind: "none" };
  if (a.priceListCurrency !== a.currency || !s.autoInsert) return { kind: "none" };
  const perStock = (r: number) => (a.conversionFactor ? r / a.conversionFactor : r);
  const byList = s.basedOn === "Price List Rate";
  if (existing) {
    if (!s.updateExisting) return { kind: "none" };
    const rate = perStock(byList ? a.priceListRate : a.rate);
    if (!rate || existing.priceListRate === rate) return { kind: "none" };
    return { kind: "update", name: existing.name, priceListRate: rate, message: `Item Price updated for ${a.itemCode} in Price List ${a.priceList}` };
  }
  const rate = perStock(byList ? a.priceListRate || a.rate : a.rate);
  return { kind: "insert", itemCode: a.itemCode, priceList: a.priceList, currency: a.currency, uom: a.stockUom, priceListRate: rate, message: `Item Price added for ${a.itemCode} in Price List ${a.priceList}` };
}
