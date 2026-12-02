// The Address screen's layout: Frappe 14's Address form (contacts/doctype/address/address.json)
// with ERPNext's Tax Category and Is Your Company Address and India Compliance's Tax Details, in
// their order and labels. Pure, client-safe.
//
// All its fields are kept: the old site's 1,225 addresses used every one but Disabled.
import { addressByPincode, guessGstCategoryClient, type GstinAddress, type GstinInfo } from "../../gst-api/rules";
import { addressLabel, addressRows, GST_KEYS, gstinNotes, keptAddresses } from "../../gst-api/notes";
import { GST_CATEGORIES, INDIAN_STATES } from "../../gstin";
import { linksTable } from "../party-links";
import type { FieldNote, MasterSpec, Values } from "../spec";

export const ADDRESS_TYPES = ["Billing", "Shipping", "Office", "Personal", "Plant", "Postal", "Shop", "Subsidiary", "Warehouse", "Current", "Permanent", "Other"] as const;

export const addressSpec: MasterSpec = {
  doctype: "Address",
  fields: {
    address_title: { label: "Address Title", kind: "data" },
    address_type: { label: "Address Type", kind: "select", options: ADDRESS_TYPES, required: true },
    address_line1: { label: "Address Line 1", kind: "data", required: true },
    address_line2: { label: "Address Line 2", kind: "data" },
    city: { label: "City/Town", kind: "data", required: true },
    county: { label: "County", kind: "data" },
    // India Compliance offers India's states for an Indian address (set_state_options).
    state: { label: "State/Province", kind: "autocomplete", suggestions: (v) => (v.country === "India" ? INDIAN_STATES : []) },
    country: { label: "Country", kind: "link", link: "country", required: true },
    pincode: { label: "Postal Code", kind: "data" },
    email_id: { label: "Email Address", kind: "data", format: "Email" },
    phone: { label: "Phone", kind: "data" },
    fax: { label: "Fax", kind: "data" },
    tax_category: { label: "Tax Category", kind: "link", link: "taxCategory" },
    is_primary_address: { label: "Preferred Billing Address", kind: "check" },
    is_shipping_address: { label: "Preferred Shipping Address", kind: "check" },
    disabled: { label: "Disabled", kind: "check" },
    // India Compliance's address.js: the GSTIN checked as typed, its kept status (with Refresh), and its
    // "Update Address" (here a button under GSTIN) that fills the address from the GSTIN's lookup.
    gstin: { label: "GSTIN / UIN", kind: "data", note: addressGstinNotes },
    gstin_address_pick: {
      label: "Address from GSTIN",
      kind: "select",
      optionsOf: (v) => keptAddresses(v).map(addressLabel),
      showIf: (v) => keptAddresses(v).length > 1,
      description: "The GSTIN has more than one address: pick one to fill this address.",
    },
    gst_state: { label: "GST State", kind: "readonly" },
    gst_category: { label: "GST Category", kind: "select", options: GST_CATEGORIES, required: true },
    gst_state_number: { label: "GST State Number", kind: "readonly" },
    is_your_company_address: { label: "Is Your Company Address", kind: "check" },
  },
  tables: { links: linksTable },
  tabs: [
    {
      label: "Details",
      sections: [
        {
          columns: [
            ["address_title", "address_type", "address_line1", "address_line2", "city", "county", "state", "country", "pincode"],
            ["email_id", "phone", "fax", "tax_category", "is_primary_address", "is_shipping_address", "disabled"],
          ],
        },
        { label: "Tax Details", columns: [["gstin", "gstin_address_pick", "gst_state"], ["gst_category", "gst_state_number"]] },
        { label: "Reference", columns: [["is_your_company_address", "links"]] },
      ],
    },
  ],
};

/**
 * A new address's values: Address Type's first option (Frappe's default for a Select), India
 * (the site's country), India Compliance's default GST Category, and the party it was made from.
 */
export function newAddressValues(link?: { doctype: string; name: string } | null): Values {
  return {
    address_title: null, address_type: "Billing", address_line1: null, address_line2: null, city: null, county: null, state: null,
    country: "India", pincode: null, email_id: null, phone: null, fax: null, tax_category: null, is_primary_address: false,
    is_shipping_address: false, disabled: false, gstin: null, gst_state: null, gst_category: "Unregistered", gst_state_number: null,
    is_your_company_address: false,
    links: link ? [{ _key: "new-link", link_doctype: link.doctype, link_name: link.name, link_title: null }] : [],
  };
}

/** The list's indicator: Frappe's for a doctype with a Disabled field. */
export const addressIndicator = (a: { disabled: boolean }) => (a.disabled ? ({ label: "Disabled", colour: "gray" } as const) : ({ label: "Enabled", colour: "blue" } as const));

/** The Address's GSTIN lines: its check and status, and "Update Address" once the lookup is set up. */
function addressGstinNotes(v: Values): FieldNote[] {
  const notes = gstinNotes(v, { autofill: false });
  if (notes.some((n) => n.tone === "error") || v[GST_KEYS.api] !== true || typeof v.gstin !== "string" || v.gstin.trim().length !== 15) return notes;
  return [...notes, { text: "Fill this address from the GSTIN's registered address.", tone: "muted", action: { label: "Update Address", field: GST_KEYS.fill, value: (Number(v[GST_KEYS.fill]) || 0) + 1 } }];
}

/**
 * address.js set_gst_category and country: the GST Category guessed from a complete GSTIN (the form's
 * own guess; the save fetches or guesses again), Overseas for an address outside India.
 */
export function addressGstPatch(name: string, v: Values): Partial<Values> | null {
  const country = typeof v.country === "string" ? v.country : null;
  if (name === "country") {
    if (!country) return null;
    if (country !== "India") return { gst_category: "Overseas" };
  } else if (name !== "gstin") return null;
  const gstin = typeof v.gstin === "string" ? v.gstin.trim().toUpperCase() : "";
  if (gstin && gstin.length !== 15) return null;
  return { gst_category: guessGstCategoryClient(gstin, country) };
}

/** One of the GSTIN's addresses into the Address's own fields (AddressQuickEntryForm's autofill). */
export function addressFromGstin(a: GstinAddress): Partial<Values> {
  return {
    address_line1: a.address_line1 || null,
    address_line2: a.address_line2 || null,
    city: a.city || null,
    state: a.state || null,
    pincode: a.pincode || null,
    country: a.country || "India",
  };
}

/** "Update Address": the lookup's permanent address, with the others kept to pick from. */
export function addressInfoPatch(info: GstinInfo): Partial<Values> {
  const patch: Partial<Values> = { [GST_KEYS.addresses]: addressRows(info.all_addresses), gstin_address_pick: null };
  if (info.status) {
    patch[GST_KEYS.status] = info.status;
    patch[GST_KEYS.updated] = new Date().toISOString();
  }
  if (info.permanent_address) Object.assign(patch, addressFromGstin(info.permanent_address), { gstin_address_pick: addressLabel(info.permanent_address, 0) });
  return patch;
}

/** Another of the GSTIN's addresses, by the pick list or by its Postal Code. */
export function addressPick(v: Values, by: { label?: string | null; pincode?: string | null }): Partial<Values> | null {
  const all = keptAddresses(v);
  if (!all.length) return null;
  const a = by.label ? all.find((x, i) => addressLabel(x, i) === by.label) : addressByPincode({ all_addresses: all }, by.pincode);
  if (!a) return null;
  return { ...addressFromGstin(a), gstin_address_pick: addressLabel(a, all.indexOf(a)) };
}
