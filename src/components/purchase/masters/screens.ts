// Which layout, triggers and quick entry each master screen draws with. On
// the client: layouts and triggers are functions (conditions, fetches), which
// cannot cross from a server page; a page names its master and passes data.
import { toast } from "sonner";
import { gstinInfoAction, gstinStatusAction, quickSaveSupplierAction, supplierAddressFetchAction, supplierContactFetchAction } from "@/app/purchase/suppliers/actions";
import { GST_KEYS, statusValues } from "@/lib/purchase/gst-api/notes";
import { gstinLookupable, panFieldProblem, partyTypeFromPan } from "@/lib/purchase/gst-api/rules";
import { addressGstPatch, addressInfoPatch, addressPick, addressSpec } from "@/lib/purchase/masters/address/spec";
import { contactSpec } from "@/lib/purchase/masters/contact/spec";
import { itemSpec } from "@/lib/purchase/masters/item/spec";
import { paymentTermSpec, paymentTermsTemplateSpec, taxTemplateSpec, termsSpec } from "@/lib/purchase/masters/templates/spec";
import { paymentTermDetailsAction } from "@/app/purchase/payment-terms-templates/actions";
import type { ActionResult } from "@/lib/purchase/orders/form-schema";
import type { MasterSpec, Row, Value, Values } from "@/lib/purchase/masters/spec";
import {
  newSupplierQuickValues, supplierAddressPick, supplierGstinPatch, supplierInfoPatch, supplierPrefillParams, supplierQuickSpec, supplierSpec,
} from "@/lib/purchase/masters/supplier/spec";
import type { MasterKey } from "@/lib/purchase/routes";

export type Trigger = (name: string, value: Value | Row[], values: Values, before: Values) => Promise<Partial<Values> | null> | Partial<Values> | null;

export interface QuickEntry {
  spec: MasterSpec;
  initial: () => Values;
  trigger?: Trigger;
  save: (values: Values) => Promise<ActionResult<{ id: string; notices?: string[] }>>;
  /** "Edit Full Form": what the full form takes over, as query parameters. */
  prefill: (values: Values) => Record<string, string>;
}

export interface Screen {
  spec: MasterSpec;
  trigger?: Trigger;
  /** The list's New opens this dialog (Frappe's quick entry) instead of the full form. */
  quick?: QuickEntry;
  /** A new record is made on its own page in this layout (MasterScreen variant "create"): the Supplier Creation page. */
  create?: QuickEntry;
  /** Rename also offers the title field, where the doctype has one apart from its name. */
  renameTitle?: { key: string; label: string };
}

const str = (x: Value | Row[] | undefined) => (typeof x === "string" ? x : "");

/** The GSTIN's kept status (a party's form), or fetched again (Refresh); a failed refresh says why. */
async function gstinStatusPatch(gstin: string, force: boolean): Promise<Partial<Values> | null> {
  const g = gstinLookupable(gstin);
  if (!g) return statusValues(null);
  const r = await gstinStatusAction(g, { force });
  if (!r.ok) {
    if (force) toast.error(r.error);
    return null;
  }
  return statusValues(r.value);
}

/** party.js validate_pan: a complete, valid PAN in capitals, and the Supplier Type it implies (set_party_type). */
function panPatch(value: Value | Row[]): Partial<Values> | null {
  const pan = str(value).trim().toUpperCase();
  if (pan.length !== 10 || panFieldProblem(pan)) return null;
  return { pan, supplier_type: partyTypeFromPan(pan) };
}

/** The Supplier form (party.js, supplier.js): GSTIN → PAN, Supplier Type, GST Category and the kept status. */
const supplierTrigger: Trigger = async (name, value, v) => {
  if (name === "gstin") {
    const gstin = str(value).trim().toUpperCase();
    if (gstin && gstin.length !== 15) return statusValues(null);
    const country = str(v.country) || null;
    const guess = gstin ? supplierGstinPatch(v, false) : { gst_category: country && country !== "India" ? "Overseas" : "Unregistered" };
    return { ...guess, ...(gstin ? { gstin } : {}), ...(await gstinStatusPatch(gstin, false)) };
  }
  if (name === "pan") return panPatch(value);
  if (name === GST_KEYS.refresh) return gstinStatusPatch(str(v.gstin), true);
  // supplier.js: the primary contact's Mobile No and Email Id (fetch_from), the address's text.
  if (name === "supplier_primary_contact") {
    if (!value) return { mobile_no: null, email_id: null };
    const r = await supplierContactFetchAction(String(value));
    return r.ok ? r.value : null;
  }
  if (name === "supplier_primary_address") {
    if (!value) return { primary_address: null };
    const r = await supplierAddressFetchAction(String(value));
    return r.ok ? r.value : null;
  }
  return null;
};

/**
 * The Supplier Creation page (quick_entry.js PartyQuickEntryForm): a complete GSTIN fills the supplier
 * from India Compliance's lookup when it is set up (autofill_fields), else guesses as the old form did
 * without the API; another of its addresses comes by the pick list or by typing its Postal Code.
 */
const supplierCreateTrigger: Trigger = async (name, value, v) => {
  const api = v[GST_KEYS.api] === true;
  if (name === "gstin") {
    const gstin = gstinLookupable(value);
    if (!gstin) return { [GST_KEYS.addresses]: [], qe_gstin_address: null, ...statusValues(null) };
    if (!api) return { gstin, ...supplierGstinPatch(v, true) };
    const r = await gstinInfoAction(gstin);
    if (!r.ok) {
      toast.error(r.error);
      return { gstin, ...supplierGstinPatch(v, true) };
    }
    return supplierInfoPatch(v, r.value);
  }
  if (name === "country") return api ? null : supplierGstinPatch(v, true);
  if (name === "pan") return panPatch(value);
  if (name === "qe_pincode") return supplierAddressPick(v, { pincode: str(value) });
  if (name === "qe_gstin_address") return supplierAddressPick(v, { label: str(value) });
  return null;
};

/** The Address form (address.js): GST Category from the GSTIN and Country, the status, and "Update Address". */
const addressTrigger: Trigger = async (name, value, v) => {
  if (name === "gstin") {
    const gstin = str(value).trim().toUpperCase();
    const guess = addressGstPatch(name, v);
    return { ...(guess ?? {}), ...(gstin.length === 15 ? { gstin } : {}), [GST_KEYS.addresses]: [], gstin_address_pick: null, ...(await gstinStatusPatch(gstin, false)) };
  }
  if (name === "country") return addressGstPatch(name, v);
  if (name === GST_KEYS.refresh) return gstinStatusPatch(str(v.gstin), true);
  if (name === GST_KEYS.fill) {
    const gstin = gstinLookupable(v.gstin);
    if (!gstin) return null;
    const r = await gstinInfoAction(gstin);
    if (!r.ok) {
      toast.error(r.error);
      return null;
    }
    return addressInfoPatch(r.value);
  }
  if (name === "gstin_address_pick") return addressPick(v, { label: str(value) });
  if (name === "pincode") return addressPick(v, { pincode: str(value) });
  return null;
};

/**
 * A Payment Terms Template row's Payment Term picked → the term's fields (fetch_from
 * payment_term.*): its Description always, the others only where the row has none.
 */
const paymentTermsTrigger: Trigger = async (name, value, _v, before) => {
  if (name !== "terms" || !Array.isArray(value)) return null;
  const prev = Array.isArray(before.terms) ? (before.terms as Row[]) : [];
  const i = value.findIndex((r) => r.payment_term && r.payment_term !== prev.find((p) => p._key === r._key)?.payment_term);
  if (i < 0) return null;
  const r = await paymentTermDetailsAction(String(value[i].payment_term));
  if (!r.ok || !r.value) return null;
  const d = r.value;
  const row = value[i];
  const empty = (x: Value | undefined) => x === null || x === undefined || x === "" || x === 0;
  const next: Row = {
    ...row,
    description: d.description,
    invoice_portion: empty(row.invoice_portion) ? d.invoice_portion : row.invoice_portion,
    due_date_based_on: empty(row.due_date_based_on) ? d.due_date_based_on : row.due_date_based_on,
    credit_days: empty(row.credit_days) ? d.credit_days : row.credit_days,
    credit_months: empty(row.credit_months) ? d.credit_months : row.credit_months,
  };
  return { terms: value.map((x, j) => (j === i ? next : x)) };
};

export const SCREENS: Partial<Record<MasterKey, Screen>> = {
  taxTemplates: { spec: taxTemplateSpec, renameTitle: { key: "title", label: "Title" } },
  paymentTermsTemplates: { spec: paymentTermsTemplateSpec, trigger: paymentTermsTrigger },
  paymentTerms: { spec: paymentTermSpec },
  terms: { spec: termsSpec },
  items: { spec: itemSpec, renameTitle: { key: "item_name", label: "Item Name" } },
  addresses: { spec: addressSpec, trigger: addressTrigger },
  contacts: { spec: contactSpec },
  // New suppliers are made on the Supplier Creation page (/purchase/suppliers/new), not in a dialog.
  suppliers: {
    spec: supplierSpec,
    trigger: supplierTrigger,
    create: {
      spec: supplierQuickSpec,
      initial: newSupplierQuickValues,
      trigger: supplierCreateTrigger,
      save: quickSaveSupplierAction,
      prefill: supplierPrefillParams,
    },
  },
};

export function screenOf(master: MasterKey): Screen {
  const s = SCREENS[master];
  if (!s) throw new Error(`No screen for ${master}`);
  return s;
}
