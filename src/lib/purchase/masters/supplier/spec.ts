// The Supplier screen's layout: ERPNext 14's Supplier form (buying/doctype/supplier/supplier.json)
// with India Compliance's Tax Details, in their field order and labels. Pure, client-safe.
//
// Left out, as nothing on the old site used them (counts over its 625 suppliers, 18-11-2026):
//   Series (hidden there too: Buying Settings named suppliers by Supplier Name), Image, Default
//   Company Bank Account (0), Internal Supplier section (0), More Information (Supplier Details 0,
//   Website 0, Print Language always "en"), GST Transporter ID (0, and no supplier is a
//   transporter), Reverse Charge Applicable (0), the Accounting tab (Party Accounts; no
//   accounting here), and the Settings tab's two purchase-invoice checks (no invoices here).
// The Dashboard tab shows the supplier's Purchase Orders (the one connection this module has).
import { addressByPincode, gstinLookupable, partyTypeFromPan, type GstinAddress, type GstinInfo } from "../../gst-api/rules";
import { addressLabel, addressRows, GST_KEYS, gstinNotes, keptAddresses, panNotes } from "../../gst-api/notes";
import { GST_CATEGORIES, guessGstCategory, INDIAN_STATES, PAN_NUMBER } from "../../gstin";
import type { MasterSpec, Values } from "../spec";

export const SUPPLIER_TYPES = ["Company", "Individual", "Partnership"] as const;
export const HOLD_TYPES = ["", "All", "Invoices", "Payments"] as const;

export const supplierSpec: MasterSpec = {
  doctype: "Supplier",
  fields: {
    supplier_name: { label: "Supplier Name", kind: "data", required: true, bold: true },
    country: { label: "Country", kind: "link", link: "country" },
    supplier_group: { label: "Supplier Group", kind: "link", link: "supplierGroup", required: true },
    supplier_type: { label: "Supplier Type", kind: "select", options: SUPPLIER_TYPES, required: true },
    is_transporter: { label: "Is Transporter", kind: "check" },

    default_currency: { label: "Billing Currency", kind: "link", link: "currency" },
    default_price_list: { label: "Price List", kind: "link", link: "priceList" },
    payment_terms: { label: "Default Payment Terms Template", kind: "link", link: "paymentTermsTemplate" },

    tax_id: { label: "Tax ID", kind: "data" },
    tax_category: { label: "Tax Category", kind: "link", link: "taxCategory" },
    tax_withholding_category: { label: "Tax Withholding Category", kind: "link", link: "taxWithholdingCategory" },
    // India Compliance's party.js: the GSTIN checked as typed, its kept status under it (with Refresh).
    gstin: { label: "GSTIN / UIN", kind: "data", note: (v) => gstinNotes(v, { autofill: false }) },
    pan: { label: "PAN", kind: "data", note: panNotes },
    gst_category: { label: "GST Category", kind: "select", options: GST_CATEGORIES, required: true },

    // supplier.js: the primary contact and address are the supplier's own (set_query on doc.name).
    supplier_primary_contact: { label: "Supplier Primary Contact", kind: "link", link: "supplierContact", linkParams: (v) => ({ supplier: typeof v._name === "string" ? v._name : "" }) },
    mobile_no: { label: "Mobile No", kind: "readonly" },
    email_id: { label: "Email Id", kind: "readonly" },
    supplier_primary_address: { label: "Supplier Primary Address", kind: "link", link: "supplierAddress", linkParams: (v) => ({ supplier: typeof v._name === "string" ? v._name : "" }) },
    primary_address: { label: "Primary Address", kind: "readonly" },

    is_frozen: { label: "Is Frozen", kind: "check" },
    disabled: { label: "Disabled", kind: "check", bold: true },
    on_hold: { label: "Block Supplier", kind: "check" },
    hold_type: { label: "Hold Type", kind: "select", options: HOLD_TYPES, showIf: (v) => v.on_hold === true },
    release_date: { label: "Release Date", kind: "date", showIf: (v) => v.on_hold === true },
  },
  tabs: [
    {
      label: "Details",
      sections: [
        { columns: [["supplier_name", "country"], ["supplier_group", "supplier_type", "is_transporter"]] },
        { label: "Defaults", columns: [["default_currency"], ["default_price_list", "payment_terms"]] },
      ],
    },
    { label: "Dashboard", showIf: (_v, isNew) => !isNew, sections: [{ slot: "dashboard", columns: [] }] },
    {
      label: "Tax",
      sections: [
        { columns: [["tax_id"], ["tax_category", "tax_withholding_category"]] },
        { label: "Tax Details", columns: [["gstin", "pan"], ["gst_category"]] },
      ],
    },
    {
      label: "Address & Contact",
      sections: [
        { label: "Address and Contacts", showIf: (_v, isNew) => !isNew, slot: "addresses", columns: [] },
        { label: "Primary Address and Contact", columns: [["supplier_primary_contact", "mobile_no", "email_id"], ["supplier_primary_address", "primary_address"]] },
      ],
    },
    {
      label: "Settings",
      sections: [
        { columns: [["is_frozen", "disabled"]] },
        { label: "Block Supplier", columns: [["on_hold", "hold_type"], ["release_date"]] },
      ],
    },
  ],
};

/** A new supplier's values (the doctype's defaults; India Compliance's default GST Category). */
export function newSupplierValues(): Record<string, string | boolean | null> {
  return {
    supplier_name: null, country: null, supplier_group: null, supplier_type: "Company", is_transporter: false,
    default_currency: null, default_price_list: null, payment_terms: null,
    tax_id: null, tax_category: null, tax_withholding_category: null, gstin: null, pan: null, gst_category: "Unregistered",
    supplier_primary_contact: null, mobile_no: null, email_id: null, supplier_primary_address: null, primary_address: null,
    is_frozen: false, disabled: false, on_hold: false, hold_type: null, release_date: null,
  };
}

/**
 * The indicator in the list and on the form: On Hold in red (supplier_list.js), else Frappe's
 * own for a doctype with a Disabled field — Disabled in grey, Enabled in blue.
 */
export const supplierIndicator = (s: { onHold: boolean; disabled: boolean }) =>
  s.onHold
    ? ({ label: "On Hold", colour: "red" } as const)
    : s.disabled
      ? ({ label: "Disabled", colour: "gray" } as const)
      : ({ label: "Enabled", colour: "blue" } as const);

/**
 * The Supplier Creation page (/purchase/suppliers/new; the owner, 30-11-2026: "When clicking + Create New
 * Supplier, either from the Supplier dropdown or the Supplier section, a separate Supplier Creation page
 * should open"): India Compliance's quick entry (PartyQuickEntryForm), which made nearly every supplier
 * on the old site — 545 of the 561 with a primary address got it in the same second as the supplier — laid
 * out as a page. Its fields, in its order: GSTIN, the supplier's mandatory fields (and PAN, which the
 * GSTIN fills), then Primary Contact Details and Primary Address Details, which become the supplier's
 * primary contact and address. Its Country is the supplier's own Country field as well as the address's.
 * With the GSTIN lookup set up, a GSTIN fills the name, GST Category, PAN, Supplier Type, status and the
 * registered (permanent) address; with more than one address, "Address from GSTIN" picks another, as
 * changing the Postal Code did. Everything stays editable until Save.
 */
export const supplierQuickSpec: MasterSpec = {
  doctype: "Supplier",
  fields: {
    gstin: { label: "GSTIN / UIN", kind: "data", note: (v) => gstinNotes(v, { autofill: true }) },
    supplier_name: supplierSpec.fields.supplier_name,
    supplier_group: supplierSpec.fields.supplier_group,
    supplier_type: supplierSpec.fields.supplier_type,
    gst_category: supplierSpec.fields.gst_category,
    pan: supplierSpec.fields.pan,
    qe_email_id: { label: "Email ID", kind: "data", format: "Email" },
    qe_mobile_no: { label: "Mobile Number", kind: "data", format: "Phone" },
    qe_gstin_address: {
      label: "Address from GSTIN",
      kind: "select",
      optionsOf: (v) => keptAddresses(v).map(addressLabel),
      showIf: (v) => keptAddresses(v).length > 1,
      description: "The GSTIN has more than one address: pick one to fill the address below.",
    },
    qe_is_primary_address: { label: "Preferred Billing Address", kind: "check" },
    qe_pincode: { label: "Postal Code", kind: "data" },
    qe_address_line1: { label: "Address Line 1", kind: "data" },
    qe_address_line2: { label: "Address Line 2", kind: "data" },
    qe_is_shipping_address: { label: "Preferred Shipping Address", kind: "check" },
    qe_city: { label: "City/Town", kind: "data" },
    qe_state: { label: "State/Province", kind: "autocomplete", suggestions: (v) => (v.country === "India" ? INDIAN_STATES : []) },
    country: supplierSpec.fields.country,
  },
  tabs: [
    {
      label: "Details",
      sections: [
        { columns: [["gstin", "supplier_name", "supplier_group"], ["supplier_type", "gst_category", "pan"]] },
        { label: "Primary Contact Details", columns: [["qe_email_id"], ["qe_mobile_no"]] },
        {
          label: "Primary Address Details",
          columns: [
            ["qe_gstin_address", "qe_is_primary_address", "qe_pincode", "qe_address_line1", "qe_address_line2"],
            ["qe_is_shipping_address", "qe_city", "qe_state", "country"],
          ],
        },
      ],
    },
  ],
};

/** The creation page's values: the doctype's defaults, Country the site default (India). */
export function newSupplierQuickValues(): Record<string, string | boolean | null> {
  return {
    gstin: null, supplier_name: null, supplier_group: null, supplier_type: "Company", gst_category: "Unregistered", pan: null,
    qe_email_id: null, qe_mobile_no: null, qe_gstin_address: null, qe_is_primary_address: false, qe_pincode: null, qe_address_line1: null,
    qe_address_line2: null, qe_is_shipping_address: false, qe_city: null, qe_state: null, country: "India",
  };
}

/** The 6th character of a GSTIN (the PAN's 4th) tells a firm from a company (quick_entry.js). */
const PARTY_TYPE_BY_PAN: Record<string, string> = { F: "Partnership", C: "Company" };

/**
 * GSTIN typed in full → what India Compliance's form set from it without the lookup: GST Category
 * guessed from its format (and Country), PAN taken from it, and the Supplier Type — in the quick entry
 * from the GSTIN's 6th character, in the full form from the PAN (party.js set_party_type, the same
 * character).
 */
export function supplierGstinPatch(v: Values, quick: boolean): Partial<Values> | null {
  const gstin = typeof v.gstin === "string" ? v.gstin.trim().toUpperCase() : "";
  if (gstin.length !== 15) return null;
  const patch: Partial<Values> = {
    gst_category: guessGstCategory(gstin, typeof v.country === "string" ? v.country : null, typeof v.gst_category === "string" ? v.gst_category : null),
  };
  const pan = gstin.slice(2, 12);
  if (PAN_NUMBER.test(pan)) patch.pan = pan;
  if (quick) patch.supplier_type = PARTY_TYPE_BY_PAN[gstin[5]!] ?? "Individual";
  else if (PAN_NUMBER.test(pan)) patch.supplier_type = partyTypeFromPan(pan);
  return patch;
}

/** One of the GSTIN's addresses into the page's address fields (quick_entry.js update_address_info). */
export function supplierAddressPatch(a: GstinAddress): Partial<Values> {
  return {
    qe_address_line1: a.address_line1 || null,
    qe_address_line2: a.address_line2 || null,
    qe_city: a.city || null,
    qe_state: a.state || null,
    qe_pincode: a.pincode || null,
    country: a.country || "India",
  };
}

/**
 * The lookup's answer onto the creation page (quick_entry.js autofill_fields → map_gstin_info): the
 * GSTIN as typed (upper case), GST Category, Supplier Name, the permanent address, and PAN and Supplier
 * Type from the GSTIN; the status and the addresses kept beside. An empty name or category (a GSTIN
 * the portal does not know) leaves what the form had, the category guessed.
 */
export function supplierInfoPatch(v: Values, info: GstinInfo): Partial<Values> {
  const gstin = gstinLookupable(v.gstin) ?? "";
  const patch: Partial<Values> = { ...(supplierGstinPatch(v, true) ?? {}), gstin };
  if (info.gst_category) patch.gst_category = info.gst_category;
  if (info.business_name) patch.supplier_name = info.business_name;
  patch[GST_KEYS.status] = info.status || null;
  patch[GST_KEYS.updated] = info.status ? new Date().toISOString() : null;
  patch[GST_KEYS.addresses] = addressRows(info.all_addresses);
  if (info.permanent_address) {
    Object.assign(patch, supplierAddressPatch(info.permanent_address));
    patch.qe_gstin_address = addressLabel(info.permanent_address, 0);
  } else {
    patch.qe_gstin_address = null;
  }
  return patch;
}

/** Another of the GSTIN's addresses, picked from the list or by typing its Postal Code (autofill_address). */
export function supplierAddressPick(v: Values, by: { label?: string | null; pincode?: string | null }): Partial<Values> | null {
  const all = keptAddresses(v);
  if (!all.length) return null;
  if (by.label) {
    const i = all.findIndex((a, j) => addressLabel(a, j) === by.label);
    return i < 0 ? null : { ...supplierAddressPatch(all[i]!), qe_gstin_address: by.label };
  }
  const a = addressByPincode({ all_addresses: all }, by.pincode);
  if (!a) return null;
  const i = all.indexOf(a);
  return { ...supplierAddressPatch(a), qe_gstin_address: addressLabel(a, i) };
}

/** The fields the creation page and the full form share (carried across by "Edit Full Form" and the URL). */
const SHARED = ["gstin", "supplier_name", "supplier_group", "supplier_type", "gst_category", "country", "pan"] as const;

/** "Edit Full Form": the quick entry's values the full form has, as query parameters. */
export function supplierPrefillParams(v: Values): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of SHARED) {
    if (typeof v[k] === "string" && v[k]) out[k] = v[k] as string;
  }
  return out;
}

/** The full form's new values, with what "Edit Full Form" carried over. */
export function supplierPrefill(params: Record<string, string | string[] | undefined>): Record<string, string | boolean | null> {
  return withParams(newSupplierValues(), params);
}

/** The creation page's new values, with what the URL carries (the PO's "+ Create a new Supplier" gives supplier_name). */
export function supplierCreatePrefill(params: Record<string, string | string[] | undefined>): Record<string, string | boolean | null> {
  return withParams(newSupplierQuickValues(), params);
}

function withParams(v: Record<string, string | boolean | null>, params: Record<string, string | string[] | undefined>) {
  for (const k of SHARED) {
    const x = params[k];
    const s = (Array.isArray(x) ? x[0] : x)?.trim().slice(0, 140);
    if (s) v[k] = s;
  }
  return v;
}

/**
 * The URL parameters a supplier page passes on to the other (the full form and the creation page):
 * whatever lane 1's PO hand-off put there (link_token and the like), never the page's own switch or
 * the fields the values carry.
 */
export function passThroughParams(params: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(params)) {
    if (k === "full" || (SHARED as readonly string[]).includes(k)) continue;
    const s = Array.isArray(x) ? x[0] : x;
    if (typeof s === "string" && s && /^[a-z_]{1,40}$/.test(k)) out[k] = s.slice(0, 500);
  }
  return out;
}
