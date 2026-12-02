// Buying › Settings › Buying Settings (the final Buying audit, 30-11-2026; docs/purchase/16 §5).
//
// The old site's Buying Settings were set once (modified 23-03-2024 by Administrator) and never changed. This
// module keeps them as constants (orders/settings.ts, the PO code's; receipt-save.ts follows Maintain Same Rate), so
// the screen shows them read only, in the old form (layouts/buying-settings.json), each with where this ERP follows
// it. The values are the backup's tabSingles of 30-11-2026, held to it by tests/purchase/buying-settings.test.ts.
// Editing them here would need each setting wired to the code that reads it (docs/purchase/16 §11). Pure.

import { BUYING_SETTINGS } from "./orders/settings";

/** The old site's saved Buying Settings (tabSingles, doctype "Buying Settings"), as their text. */
export const OLD_BUYING_SETTINGS: Readonly<Record<string, string>> = {
  supp_master_name: BUYING_SETTINGS.supplierNaming,
  supplier_group: "",
  buying_price_list: BUYING_SETTINGS.buyingPriceList,
  maintain_same_rate_action: "Stop",
  role_to_override_stop_action: "",
  po_required: "No",
  pr_required: "No",
  blanket_order_allowance: "0",
  project_update_frequency: "Each Transaction",
  maintain_same_rate: "1",
  set_landed_cost_based_on_purchase_invoice_rate: "0",
  allow_multiple_items: BUYING_SETTINGS.allowMultipleItems ? "1" : "0",
  bill_for_rejected_quantity_in_purchase_invoice: "1",
  disable_last_purchase_rate: BUYING_SETTINGS.disableLastPurchaseRate ? "1" : "0",
  show_pay_button: "1",
  use_transaction_date_exchange_rate: "0",
  backflush_raw_materials_of_subcontract_based_on: "BOM",
  over_transfer_allowance: "0",
};

/** When and by whom they were last saved on the old site. */
export const OLD_BUYING_SETTINGS_SAVED = { modified: "2024-03-23 13:25:15.727517", modifiedBy: "Administrator" } as const;

/** Where this ERP follows each setting, or why it has nothing to follow. */
export const BUYING_SETTINGS_HERE: readonly { fieldname: string; here: string }[] = [
  { fieldname: "supp_master_name", here: "A supplier is named by its Supplier Name (the Supplier form)." },
  { fieldname: "supplier_group", here: "Empty on the old site: a new supplier's group is chosen on its form." },
  { fieldname: "buying_price_list", here: "A new PO's price list when its supplier has none (the PO form)." },
  { fieldname: "maintain_same_rate", here: "A receipt row made from a PO keeps the PO's rate (the Purchase Receipt's save refuses another: action Stop)." },
  { fieldname: "maintain_same_rate_action", here: "Stop: a different rate is refused, not warned." },
  { fieldname: "role_to_override_stop_action", here: "Empty on the old site: nobody may override the Stop." },
  { fieldname: "po_required", here: "No: a receipt may be made without a PO, as before." },
  { fieldname: "pr_required", here: "No: purchase invoices are not entered here (docs/purchase/16 §3)." },
  { fieldname: "allow_multiple_items", here: "The same item may be on several rows of a PO." },
  { fieldname: "disable_last_purchase_rate", here: "Off: approving or cancelling a PO updates its items' Last Purchase Rate." },
  { fieldname: "blanket_order_allowance", here: "0; Blanket Orders were never used on the old site." },
  { fieldname: "project_update_frequency", here: "Projects are not held here." },
  { fieldname: "set_landed_cost_based_on_purchase_invoice_rate", here: "Off; landed costs follow the receipt (the Stock module)." },
  { fieldname: "bill_for_rejected_quantity_in_purchase_invoice", here: "Purchase invoices are not entered here." },
  { fieldname: "show_pay_button", here: "The supplier portal's Pay button: no portal here." },
  { fieldname: "use_transaction_date_exchange_rate", here: "Off: a PO's exchange rate is typed or taken as before." },
  { fieldname: "backflush_raw_materials_of_subcontract_based_on", here: "Subcontracting is not held here." },
  { fieldname: "over_transfer_allowance", here: "Subcontracting is not held here." },
];

/** The settings as the form's document (its fields by fieldname, typed as the layout reads them). */
export function buyingSettingsDoc(): Record<string, string | number> {
  const doc: Record<string, string | number> = { name: "Buying Settings", doctype: "Buying Settings", docstatus: 0 };
  for (const [k, v] of Object.entries(OLD_BUYING_SETTINGS)) doc[k] = /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
  return doc;
}
