// "+ Create a new <DocType>" in a link field's list, and the hand-back of the new record to the
// field (owner, 30-11-2026: the dropdowns lacked the old site's create option; docs/purchase/16).
//
// Frappe 14.101.1's link control (form/controls/link.js) put two entries under every link's
// results unless the field was only_select: "Create a new {0}" when the user could create that
// DocType, and "Advanced Search" (form/link_selector.js). Its new_doc carried what was typed as
// route_options.name_field, which model/create_new.js set on the new document's autoname field
// ("field:X") or else its title field; and for an Address or Contact made from a party's form the
// new record was linked to that party (frappe.dynamic_link). After the first save the new record's
// name was set in the calling field (form.js update_calling_link).
//
// Here the create page opens in a NEW TAB so the form in progress is never lost. The address
// carries `link_token=<random>` and the typed text under the DocType's name field. After the new
// record's FIRST save its form posts { token, doctype, value } on the BroadcastChannel
// "purchase-link-created" (a localStorage event as the fallback); the waiting LinkInput checks the
// value against its own search and applies it through its normal pick, so triggers and fetches
// run; it answers with an ack, and the new tab says whether the value was taken.
//
// PURE where it can be (the map, the permission, the addresses, the message checks); the transport
// at the end touches window only when called. No server imports.

import { purchaseCan, type PurchaseAction } from "./access.ts";

/** Where a link type's new record is made, who may make one, and what the create page is given. */
export interface LinkCreateTarget {
  doctype: string;
  /** The create page. */
  path: string;
  /** The create page's own gate: the Buying masters ask "masters", the Stock screens "stock". */
  action: PurchaseAction;
  /**
   * The new record's field the typed text goes to (Frappe's name_field: the autoname field
   * "field:X", else the title field). null: the DocType has neither (Address, Contact).
   */
  nameField: string | null;
  /** An Address or Contact is linked to the party the field searches within (frappe.dynamic_link). */
  party?: { doctype: "Supplier" | "Company" | "Customer"; param: "supplier" | "company" | "customer" };
  /**
   * Values the field's own filter asks of a record, given to the new one so it can be selected
   * where it was asked for (a Price List picked for buying is a buying list). Fixed values, or
   * the field's search parameter of that name.
   */
  defaults?: Readonly<Record<string, string | { param: string }>>;
}

const P = {
  suppliers: "/purchase/suppliers/new",
  items: "/purchase/items/new",
  addresses: "/purchase/addresses/new",
  contacts: "/purchase/contacts/new",
  taxTemplates: "/purchase/tax-templates/new",
  paymentTermsTemplates: "/purchase/payment-terms-templates/new",
  paymentTerms: "/purchase/payment-terms/new",
  terms: "/purchase/terms/new",
  itemGroups: "/purchase/item-groups/new",
  priceLists: "/purchase/price-lists/new",
} as const;

const SUPPLIER: LinkCreateTarget = { doctype: "Supplier", path: P.suppliers, action: "masters", nameField: "supplier_name" };
const ITEM: LinkCreateTarget = { doctype: "Item", path: P.items, action: "masters", nameField: "item_code" };
const ITEM_GROUP: LinkCreateTarget = { doctype: "Item Group", path: P.itemGroups, action: "stock", nameField: "item_group_name" };
const PRICE_LIST: LinkCreateTarget = { doctype: "Price List", path: P.priceLists, action: "stock", nameField: "price_list_name" };

/**
 * The link types of GET /api/purchase/lookup whose DocType has a create page here, by type.
 * Every other type is left without the option (docs/purchase/16 lists them and why).
 */
export const LINK_CREATE: Readonly<Record<string, LinkCreateTarget>> = {
  supplier: SUPPLIER,
  item: ITEM,
  stdItem: ITEM,
  // A service item (Cost Overheads, a receipt's services): the new item is made one.
  serviceItem: { ...ITEM, defaults: { service_item: "1" } },
  // product_bundle.py get_new_item_code lists items not kept in stock.
  bundleItem: { ...ITEM, defaults: { is_stock_item: "0" } },
  // item_alternative.js lists items that allow an alternative (a field the Item form here does not
  // show): the new item is checked against the list before it is taken, as every other.
  alternativeItem: ITEM,
  paymentTermsTemplate: { doctype: "Payment Terms Template", path: P.paymentTermsTemplates, action: "masters", nameField: "template_name" },
  paymentTerm: { doctype: "Payment Term", path: P.paymentTerms, action: "masters", nameField: "payment_term_name" },
  termsTemplate: { doctype: "Terms and Conditions", path: P.terms, action: "masters", nameField: "title" },
  // The company's templates only: the new one is the form's company's.
  taxTemplate: { doctype: "Purchase Taxes and Charges Template", path: P.taxTemplates, action: "masters", nameField: "title", defaults: { company: { param: "company" } } },
  supplierAddress: { doctype: "Address", path: P.addresses, action: "masters", nameField: null, party: { doctype: "Supplier", param: "supplier" } },
  companyAddress: { doctype: "Address", path: P.addresses, action: "masters", nameField: null, party: { doctype: "Company", param: "company" } },
  supplierContact: { doctype: "Contact", path: P.contacts, action: "masters", nameField: null, party: { doctype: "Supplier", param: "supplier" } },
  customerContact: { doctype: "Contact", path: P.contacts, action: "masters", nameField: null, party: { doctype: "Customer", param: "customer" } },
  itemGroup: ITEM_GROUP,
  // item_group.js: a parent is a group.
  parentItemGroup: { ...ITEM_GROUP, defaults: { is_group: "1" } },
  // The PO's and receipt's Price List: buying lists only.
  priceList: { ...PRICE_LIST, defaults: { buying: "1" } },
  // pricing_rule.js narrows to the rule's buying, selling and currency.
  anyPriceList: { ...PRICE_LIST, defaults: { buying: { param: "buying" }, selling: { param: "selling" }, currency: { param: "currency" } } },
};

/**
 * The DocType each lookup type searches, for the Advanced Search dialog's title ("Select Supplier")
 * and the create option's label. Every type of api/purchase/lookup is here.
 */
export const LOOKUP_DOCTYPE: Readonly<Record<string, string>> = {
  supplier: "Supplier", company: "Company", country: "Country", supplierGroup: "Supplier Group", itemGroup: "Item Group",
  hsnCode: "GST HSN Code", itemAttribute: "Item Attribute", itemAttributeValue: "Item Attribute Value", user: "User",
  taxWithholdingCategory: "Tax Withholding Category", item: "Item", serviceItem: "Item", currency: "Currency", priceList: "Price List",
  // Stock › Settings' lookups (doc/screens-stock.ts, 30-11-2026).
  parentWarehouse: "Warehouse", brand: "Brand", uomCategory: "UOM Category", warehouseType: "Warehouse Type", consumptionDepartment: "Consumption Department",
  parentSupplierGroup: "Supplier Group",
  // The Tools card's lookups (lane 5; a Quality Inspection's reference is dynamic: a receipt as a rule).
  submittedReceipt: "Purchase Receipt", qiReference: "Purchase Receipt", qiItem: "Item", receiptRowInspection: "Quality Inspection",
  qiTemplate: "Quality Inspection Template", productBundle: "Product Bundle",
  warehouse: "Warehouse", costCenter: "Cost Center", expenseAccount: "Account", taxAccount: "Account", itemTaxTemplate: "Item Tax Template",
  taxCategory: "Tax Category", taxTemplate: "Purchase Taxes and Charges Template", supplierAddress: "Address", companyAddress: "Address",
  supplierContact: "Contact", customerContact: "Contact", customer: "Customer", paymentTermsTemplate: "Payment Terms Template",
  paymentTerm: "Payment Term", termsTemplate: "Terms and Conditions", letterHead: "Letter Head", batch: "Batch", gateEntry: "Gate Entry",
  gateEntryOrder: "Purchase Order", fiscalYear: "Fiscal Year", purchaseOrder: "Purchase Order", stdItem: "Item", alternativeItem: "Item",
  bundleItem: "Item", anyPriceList: "Price List", parentItemGroup: "Item Group", stockEntryType: "Stock Entry Type", account: "Account", uom: "UOM",
};

/** The DocType a lookup type searches (its own name when unknown). */
export const lookupDoctype = (type: string): string => (Object.prototype.hasOwnProperty.call(LOOKUP_DOCTYPE, type) ? LOOKUP_DOCTYPE[type] : type);

/** The create option's words, as Frappe's: "Create a new Supplier". */
export const createLabel = (doctype: string) => `Create a new ${doctype}`;

/** The target of a link type, or null when it has no create page. */
export function linkCreateTarget(type: string): LinkCreateTarget | null {
  return Object.prototype.hasOwnProperty.call(LINK_CREATE, type) ? LINK_CREATE[type] : null;
}

/** May this user create a record from a link of this type (frappe.model.can_create, and a page exists)? */
export function mayCreateFromLink(user: unknown, type: string): boolean {
  const t = linkCreateTarget(type);
  return t !== null && purchaseCan(user, t.action);
}

const TOKEN = /^[A-Za-z0-9_-]{8,64}$/;

/** The lookup's query string: the type, the text, the field's filters (JSON); `all` for the whole search. */
export function lookupQuery(type: string, q: string, paramKey: string, all = false): URLSearchParams {
  const sp = new URLSearchParams({ type, q });
  let params: Record<string, unknown> = {};
  try {
    params = JSON.parse(paramKey || "{}") as Record<string, unknown>;
  } catch {
    /* no filters */
  }
  for (const [k, v] of Object.entries(params)) if (typeof v === "string" && v) sp.set(k, v);
  if (all) sp.set("all", "1");
  return sp;
}

/** A random token naming one create request. */
export function newLinkToken(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, "");
  return Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join("").slice(0, 32).padEnd(16, "0");
}

/**
 * The create page's address for a link of this type: the token, the typed text under the name
 * field, the party link for an Address or Contact, and the values the field's filter needs. null
 * when the type has no create page, or an Address / Contact field has no party chosen yet (Frappe
 * offered it only on a form that had one).
 */
export function linkCreateHref(type: string, typed: string, params: Record<string, string | null | undefined> | undefined, token: string): string | null {
  const t = linkCreateTarget(type);
  if (!t) return null;
  const sp = new URLSearchParams();
  sp.set("link_token", token);
  if (t.party) {
    const party = (params?.[t.party.param] ?? "").trim();
    if (!party) return null;
    sp.set("link_doctype", t.party.doctype);
    sp.set("link_name", party);
  }
  const text = typed.trim().slice(0, 140);
  if (t.nameField && text) sp.set(t.nameField, text);
  for (const [k, v] of Object.entries(t.defaults ?? {})) {
    const val = typeof v === "string" ? v : (params?.[v.param] ?? "").trim();
    if (val) sp.set(k, val);
  }
  return `${t.path}?${sp}`;
}

/** The token a create page was opened with, or null. */
export function linkTokenOf(search: string | URLSearchParams | Record<string, string | string[] | undefined>): string | null {
  let v: string | null | undefined;
  if (typeof search === "string") v = new URLSearchParams(search).get("link_token");
  else if (search instanceof URLSearchParams) v = search.get("link_token");
  else {
    const x = search.link_token;
    v = Array.isArray(x) ? x[0] : x;
  }
  return v && TOKEN.test(v) ? v : null;
}

/** A route option's kind on a create page: text as typed, or a check ("1" / "0"). */
export type RouteOptionKind = "text" | "check";

/**
 * The values a create page takes from its address (Frappe's route options): only the fields
 * named, text cut to 140 characters, checks as booleans. Nothing else in the address (the token,
 * a link back) reaches the form.
 */
export function routeOptions(sp: Record<string, string | string[] | undefined>, fields: Readonly<Record<string, RouteOptionKind>>): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const [k, kind] of Object.entries(fields)) {
    const x = sp[k];
    const v = (Array.isArray(x) ? x[0] : x)?.trim();
    if (!v) continue;
    if (kind === "check") {
      if (v === "1" || v === "0") out[k] = v === "1";
    } else out[k] = v.slice(0, 140);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The hand-back between the two tabs.

export const LINK_CREATED_CHANNEL = "purchase-link-created";
/** The localStorage key of the fallback (a storage event reaches the other tabs of the origin). */
export const LINK_CREATED_STORAGE_KEY = "purchase-link-created";

/** The new tab → the waiting field: the record made. */
export interface LinkCreatedMessage {
  kind: "created";
  token: string;
  doctype: string;
  /** What the lookup returns as `value`: the record's name (code), never an internal id. */
  value: string;
}

/** The field → the new tab: taken, or not (the field's search does not list it). */
export interface LinkAckMessage {
  kind: "ack";
  token: string;
  ok: boolean;
}

export type LinkMessage = LinkCreatedMessage | LinkAckMessage;

/** A message read off the channel or storage, checked; null for anything else. */
export function parseLinkMessage(raw: unknown): LinkMessage | null {
  let m = raw;
  if (typeof m === "string") {
    try {
      m = JSON.parse(m);
    } catch {
      return null;
    }
  }
  if (!m || typeof m !== "object") return null;
  const o = m as Record<string, unknown>;
  if (typeof o.token !== "string" || !TOKEN.test(o.token)) return null;
  if (o.kind === "created" && typeof o.doctype === "string" && typeof o.value === "string" && o.value.trim() && o.value.length <= 280) {
    return { kind: "created", token: o.token, doctype: o.doctype, value: o.value };
  }
  if (o.kind === "ack" && typeof o.ok === "boolean") return { kind: "ack", token: o.token, ok: o.ok };
  return null;
}

/** Sends a message to the module's other tabs, by the channel and by storage (either may be missing). */
export function postLinkMessage(m: LinkMessage): void {
  if (typeof window === "undefined") return;
  try {
    const ch = new BroadcastChannel(LINK_CREATED_CHANNEL);
    ch.postMessage(m);
    ch.close();
  } catch {
    /* no BroadcastChannel: the storage event below carries it */
  }
  try {
    // A fresh value each time, so the same message sent twice still fires the event.
    window.localStorage.setItem(LINK_CREATED_STORAGE_KEY, JSON.stringify({ ...m, at: Date.now() }));
    window.localStorage.removeItem(LINK_CREATED_STORAGE_KEY);
  } catch {
    /* storage blocked */
  }
}

/**
 * Listens for messages from the module's other tabs; each message is passed once even when both
 * the channel and storage deliver it. Returns the function that stops listening.
 */
export function listenLinkMessages(on: (m: LinkMessage) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const seen = new Set<string>();
  const take = (raw: unknown) => {
    const m = parseLinkMessage(raw);
    if (!m) return;
    const key = `${m.kind}:${m.token}`;
    if (seen.has(key)) return;
    seen.add(key);
    on(m);
  };
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(LINK_CREATED_CHANNEL);
    ch.onmessage = (e) => take(e.data);
  } catch {
    ch = null;
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === LINK_CREATED_STORAGE_KEY && e.newValue) take(e.newValue);
  };
  window.addEventListener("storage", onStorage);
  return () => {
    ch?.close();
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * The new tab's side: sends the record made and waits up to `waitMs` for the field's answer.
 * Resolves "taken", "refused" (the field's search does not list it) or "nobody" (the form it came
 * from is closed, or another browser).
 */
export function handBackLinkCreated(m: Omit<LinkCreatedMessage, "kind">, waitMs = 2500): Promise<"taken" | "refused" | "nobody"> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: "taken" | "refused" | "nobody") => {
      if (done) return;
      done = true;
      stop();
      clearTimeout(timer);
      resolve(r);
    };
    const stop = listenLinkMessages((x) => {
      if (x.kind === "ack" && x.token === m.token) finish(x.ok ? "taken" : "refused");
    });
    const timer = setTimeout(() => finish("nobody"), waitMs);
    postLinkMessage({ kind: "created", ...m });
  });
}

/** The new tab's words after the hand-back. */
export function handBackWords(value: string, r: "taken" | "refused" | "nobody" | "waiting"): string {
  if (r === "taken") return `${value} created and selected in the form you came from`;
  if (r === "refused") return `${value} created, but the field you came from does not list it, so it was not selected there`;
  if (r === "nobody") return `${value} created. The form you came from is no longer open, so it was not selected there`;
  return `${value} created. Selecting it in the form you came from…`;
}
