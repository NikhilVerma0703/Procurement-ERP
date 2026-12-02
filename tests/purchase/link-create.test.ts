// "+ Create a new <DocType>" in the link fields, its hand-back, and the PO's Purpose options
// (owner, 30-11-2026; docs/purchase/16-create-new-links.md).
//
// Held here: the map from each lookup type to its create page (every page exists and gates on the
// action the map names), who sees the option (the lookup route's `create`), the create page's
// address (token, typed text under Frappe's name_field, the party of an Address / Contact, the
// field's filter values), the route options a create page takes, the messages between the two tabs
// (checked, deduplicated, acknowledged), the source seams that run the hand-off, and Purpose's
// General / Domestic / Imports.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ user: null as null | { id: string; email: string; name: string; role: string } }));
vi.mock("@/lib/purchase/server/current-user", () => ({ currentUser: vi.fn(async () => state.user) }));
vi.mock("@/lib/purchase/server/db", () => {
  const model = new Proxy({}, { get: (_t, method: string) => async () => (method === "findMany" ? [] : method === "count" ? 0 : null) });
  const db = new Proxy({}, { get: (_t, key: string) => (key.startsWith("$query") ? async () => [] : model) });
  return { db };
});

import { GET } from "@/app/api/purchase/lookup/route";
import { purchaseCan, PURCHASE_TIERS } from "@/lib/purchase/access";
import { screenBySegment } from "@/lib/purchase/doc/screens";
import { LAYOUTS } from "@/lib/purchase/doc/layouts";
import {
  createLabel, handBackLinkCreated, handBackWords, LINK_CREATE, LINK_CREATED_STORAGE_KEY, linkCreateHref, linkCreateTarget, linkTokenOf,
  listenLinkMessages, LOOKUP_DOCTYPE, lookupDoctype, lookupQuery, mayCreateFromLink, newLinkToken, parseLinkMessage, postLinkMessage, routeOptions,
  type LinkMessage,
} from "@/lib/purchase/link-create";
import { STOCK_LOOKUPS } from "@/lib/purchase/lookup-access";
import { orderFormSchema, type OrderFormValues } from "@/lib/purchase/orders/form-schema";
import { LIST_FIELDS } from "@/lib/purchase/orders/list";
import { PURPOSES } from "@/lib/purchase/orders/options";
import { emptyItemRow } from "@/components/purchase/form/rows";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (rel: string) => readFileSync(`${ROOT}${rel}`, "utf8").replace(/\r\n/g, "\n");

const ROUTE = read("src/app/api/purchase/lookup/route.ts");
const TYPES = [...(ROUTE.slice(ROUTE.indexOf("const LOOKUPS"), ROUTE.indexOf("\n};\n", ROUTE.indexOf("const LOOKUPS"))).matchAll(/^ {2}(\w+): async /gm))].map((m) => m[1]);
const user = (role: string) => ({ id: `u-${role}`, email: `${role.toLowerCase()}@pacific.test`, name: role, role });
const TOKEN = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6";

describe("which link types offer “Create a new …”, and where it goes", () => {
  it("the owner's four: Supplier, Item Code, Payment Terms Template, Terms and Conditions", () => {
    expect(createLabel(LINK_CREATE.supplier.doctype)).toBe("Create a new Supplier");
    expect(createLabel(LINK_CREATE.item.doctype)).toBe("Create a new Item");
    expect(createLabel(LINK_CREATE.paymentTermsTemplate.doctype)).toBe("Create a new Payment Terms Template");
    expect(createLabel(LINK_CREATE.termsTemplate.doctype)).toBe("Create a new Terms and Conditions");
    expect(LINK_CREATE.supplier.path).toBe("/purchase/suppliers/new");
    expect(LINK_CREATE.supplier.nameField).toBe("supplier_name");
  });

  it("exactly these types, each one of the lookup route's", () => {
    expect(Object.keys(LINK_CREATE).sort()).toEqual([
      "alternativeItem", "anyPriceList", "bundleItem", "companyAddress", "customerContact", "item", "itemGroup", "parentItemGroup", "paymentTerm",
      "paymentTermsTemplate", "priceList", "serviceItem", "stdItem", "supplier", "supplierAddress", "supplierContact", "taxTemplate", "termsTemplate",
    ]);
    expect(TYPES.length).toBeGreaterThanOrEqual(43);
    for (const t of Object.keys(LINK_CREATE)) expect(TYPES).toContain(t);
    // A fresh record could never pass these lookups (submitted documents only): no option.
    for (const t of STOCK_LOOKUPS) expect(linkCreateTarget(t)).toBeNull();
  });

  it("names the DocType of every lookup type (the Advanced Search title)", () => {
    for (const t of TYPES) expect(LOOKUP_DOCTYPE[t], t).toBeTruthy();
    for (const [t, target] of Object.entries(LINK_CREATE)) expect(lookupDoctype(t)).toBe(target.doctype);
    expect(lookupDoctype("constructor")).toBe("constructor");
    expect(linkCreateTarget("constructor")).toBeNull();
    expect(linkCreateTarget("__proto__")).toBeNull();
  });

  it("every create page exists and asks the action the map names", () => {
    for (const [type, t] of Object.entries(LINK_CREATE)) {
      const seg = t.path.replace(/^\/purchase\//, "").replace(/\/new$/, "");
      const own = `src/app/purchase/${seg}/new/page.tsx`;
      if (existsSync(`${ROOT}${own}`)) {
        const src = read(own);
        if (t.action === "masters") expect(src, type).toContain('purchaseCan(gate.user, "masters")');
        else expect(src, type).toContain("DocNewPage");
      } else {
        // The generic [doctype]/new page: DocNewPage, behind "stock", for an editable screen.
        const s = screenBySegment(seg);
        expect(s, type).toBeTruthy();
        expect(s!.editable, type).toBe(true);
        expect(t.action, type).toBe("stock");
      }
    }
    expect(read("src/components/purchase/doc/DocPages.tsx")).toMatch(/export async function DocNewPage[\s\S]*?purchasePageGate\(screen\.gate \?\? "stock"\);\s*if \(!screen\.editable \|\| !purchaseCan\(gate\.user, screen\.write \?\? "stock"\)\) notFound\(\);/);
  });

  it("a create page takes the typed text under the DocType's name field (Frappe's name_field)", () => {
    const pages: Record<string, string> = {
      item: "src/app/purchase/items/new/page.tsx",
      paymentTermsTemplate: "src/app/purchase/payment-terms-templates/new/page.tsx",
      paymentTerm: "src/app/purchase/payment-terms/new/page.tsx",
      termsTemplate: "src/app/purchase/terms/new/page.tsx",
      taxTemplate: "src/app/purchase/tax-templates/new/page.tsx",
    };
    for (const [type, file] of Object.entries(pages)) {
      const f = LINK_CREATE[type].nameField!;
      expect(read(file), type).toMatch(new RegExp(`routeOptions\\([^)]*\\{[^}]*\\b${f}: "text"`));
    }
    // The tax template's company, the service and bundle items' flags.
    expect(read(pages.taxTemplate)).toContain('company: "text"');
    expect(read(pages.item)).toContain('service_item: "check"');
    expect(read(pages.item)).toContain('is_stock_item: "check"');
    // The Stock screens' fields come by their own names (newDoc's route options).
    for (const name of ["item_group_name", "price_list_name", "is_group", "buying"]) {
      expect(LAYOUTS[name === "item_group_name" || name === "is_group" ? "Item Group" : "Price List"].fields.some((x) => x.fieldname === name), name).toBe(true);
    }
    // Address and Contact: no name field, the party link (partyPrefill) instead.
    expect(read("src/app/purchase/addresses/new/page.tsx")).toContain("partyPrefill(");
    expect(read("src/app/purchase/contacts/new/page.tsx")).toContain("partyPrefill(");
  });
});

describe("who sees it", () => {
  beforeEach(() => {
    state.user = null;
  });

  it("the create page's own gate: Buying masters for the buyers, the Stock screens for the stock tiers", () => {
    const tiers = PURCHASE_TIERS.map((t) => user(t === "STORE" ? "STORE" : t === "PURCHASE" ? "PURCHASE" : t === "ADMIN" ? "ADMIN" : "APPROVER"));
    for (const u of tiers) for (const [type, t] of Object.entries(LINK_CREATE)) expect(mayCreateFromLink(u, type), `${u.role} ${type}`).toBe(purchaseCan(u, t.action));
    expect(mayCreateFromLink(user("PURCHASE"), "supplier")).toBe(true);
    expect(mayCreateFromLink(user("PURCHASE"), "itemGroup")).toBe(false);
    expect(mayCreateFromLink(user("STORE"), "itemGroup")).toBe(true);
    expect(mayCreateFromLink(user("STORE"), "termsTemplate")).toBe(true);
    expect(mayCreateFromLink(user("ADMIN"), "priceList")).toBe(true);
    expect(mayCreateFromLink(null, "supplier")).toBe(false);
    expect(mayCreateFromLink(user("SALES"), "supplier")).toBe(false);
    expect(mayCreateFromLink(user("ADMIN"), "warehouse")).toBe(false);
  });

  it("the lookup route answers `create` for the signed-in user, and `all=1` lifts the 20-row cut", async () => {
    const ask = async (q: string) => (await (await GET(new NextRequest(`http://erp.test/api/purchase/lookup?${q}`))).json()) as { results?: unknown[]; create?: boolean };
    state.user = user("PURCHASE");
    expect((await ask("type=supplier&q=")).create).toBe(true);
    expect((await ask("type=itemGroup&q=")).create).toBe(false);
    expect((await ask("type=warehouse&q=")).create).toBe(false);
    state.user = user("STORE");
    expect((await ask("type=itemGroup&q=")).create).toBe(true);
    expect((await ask("type=paymentTermsTemplate&q=")).create).toBe(true);
    expect(ROUTE).toContain('rank(rows, q, COMPLETE.has(type) || sp.get("all") === "1")');
  });
});

describe("the create page's address", () => {
  it("carries the token and the typed text as the name field", () => {
    expect(linkCreateHref("supplier", "  Jyothi Traders ", {}, TOKEN)).toBe(`/purchase/suppliers/new?link_token=${TOKEN}&supplier_name=Jyothi+Traders`);
    expect(linkCreateHref("item", "RM-1001", undefined, TOKEN)).toBe(`/purchase/items/new?link_token=${TOKEN}&item_code=RM-1001`);
    expect(linkCreateHref("termsTemplate", "", {}, TOKEN)).toBe(`/purchase/terms/new?link_token=${TOKEN}`);
    expect(linkCreateHref("paymentTermsTemplate", "30% Advance & 70% CAD", {}, TOKEN)).toBe(`/purchase/payment-terms-templates/new?link_token=${TOKEN}&template_name=30%25+Advance+%26+70%25+CAD`);
    expect(new URLSearchParams(linkCreateHref("item", "x".repeat(300), {}, TOKEN)!.split("?")[1]).get("item_code")).toHaveLength(140);
    expect(linkCreateHref("warehouse", "Stores", {}, TOKEN)).toBeNull();
  });

  it("links an Address or Contact to the field's party, and offers none without one", () => {
    expect(linkCreateHref("supplierAddress", "Chennai", { supplier: "ACME" }, TOKEN)).toBe(`/purchase/addresses/new?link_token=${TOKEN}&link_doctype=Supplier&link_name=ACME`);
    expect(linkCreateHref("companyAddress", "", { company: "Pacific" }, TOKEN)).toBe(`/purchase/addresses/new?link_token=${TOKEN}&link_doctype=Company&link_name=Pacific`);
    expect(linkCreateHref("customerContact", "", { customer: "C1" }, TOKEN)).toBe(`/purchase/contacts/new?link_token=${TOKEN}&link_doctype=Customer&link_name=C1`);
    expect(linkCreateHref("supplierContact", "Ravi", { supplier: null }, TOKEN)).toBeNull();
    expect(linkCreateHref("supplierContact", "Ravi", undefined, TOKEN)).toBeNull();
  });

  it("gives the new record what the field's filter asks of it", () => {
    const q = (type: string, params: Record<string, string | null> = {}) => Object.fromEntries(new URLSearchParams(linkCreateHref(type, "N", params, TOKEN)!.split("?")[1]));
    expect(q("priceList")).toEqual({ link_token: TOKEN, price_list_name: "N", buying: "1" });
    expect(q("anyPriceList", { buying: "1", selling: null, currency: "USD" })).toEqual({ link_token: TOKEN, price_list_name: "N", buying: "1", currency: "USD" });
    expect(q("parentItemGroup", { exclude: "X" })).toEqual({ link_token: TOKEN, item_group_name: "N", is_group: "1" });
    expect(q("taxTemplate", { company: "Pacific" })).toEqual({ link_token: TOKEN, title: "N", company: "Pacific" });
    expect(q("serviceItem")).toEqual({ link_token: TOKEN, item_code: "N", service_item: "1" });
    expect(q("bundleItem")).toEqual({ link_token: TOKEN, item_code: "N", is_stock_item: "0" });
  });

  it("the lookup's query: the field's filters, `all` when asked", () => {
    expect(lookupQuery("uom", "Nos", JSON.stringify({ item: "I1", company: null })).toString()).toBe("type=uom&q=Nos&item=I1");
    expect(lookupQuery("supplier", "A", "{}", true).toString()).toBe("type=supplier&q=A&all=1");
    expect(lookupQuery("supplier", "A", "not json").toString()).toBe("type=supplier&q=A");
  });

  it("tokens: random, and only a well-formed one is read back", () => {
    const a = newLinkToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(newLinkToken()).not.toBe(a);
    expect(linkTokenOf(`?link_token=${TOKEN}&item_code=X`)).toBe(TOKEN);
    expect(linkTokenOf(new URLSearchParams({ link_token: TOKEN }))).toBe(TOKEN);
    expect(linkTokenOf({ link_token: [TOKEN, "x"] })).toBe(TOKEN);
    expect(linkTokenOf("?link_token=<script>")).toBeNull();
    expect(linkTokenOf("?link_token=short")).toBeNull();
    expect(linkTokenOf("")).toBeNull();
  });

  it("a create page takes only the route options it names", () => {
    expect(routeOptions({ item_code: " RM-1 ", link_token: TOKEN, item_name: "x", service_item: "1", is_stock_item: "0" }, { item_code: "text", service_item: "check", is_stock_item: "check" }))
      .toEqual({ item_code: "RM-1", service_item: true, is_stock_item: false });
    expect(routeOptions({ title: "y".repeat(200) }, { title: "text" }).title).toHaveLength(140);
    expect(routeOptions({ service_item: "yes", title: "" }, { service_item: "check", title: "text" })).toEqual({});
    expect(routeOptions({ title: ["A", "B"] }, { title: "text" })).toEqual({ title: "A" });
  });
});

describe("the hand-back between the tabs", () => {
  it("reads only well-formed messages", () => {
    expect(parseLinkMessage({ kind: "created", token: TOKEN, doctype: "Supplier", value: "ACME" })).toEqual({ kind: "created", token: TOKEN, doctype: "Supplier", value: "ACME" });
    expect(parseLinkMessage(JSON.stringify({ kind: "ack", token: TOKEN, ok: true, at: 1 }))).toEqual({ kind: "ack", token: TOKEN, ok: true });
    expect(parseLinkMessage({ kind: "created", token: TOKEN, doctype: "Supplier", value: "  " })).toBeNull();
    expect(parseLinkMessage({ kind: "created", token: "bad token", doctype: "Supplier", value: "A" })).toBeNull();
    expect(parseLinkMessage({ kind: "ack", token: TOKEN, ok: "yes" })).toBeNull();
    expect(parseLinkMessage("{not json")).toBeNull();
    expect(parseLinkMessage(null)).toBeNull();
  });

  // A window for the transport: Node's own BroadcastChannel, and a storage whose writes reach
  // the listeners as another tab's storage events would.
  const listeners = new Set<(e: { key: string; newValue: string | null }) => void>();
  const fakeWindow = {
    localStorage: {
      setItem: (key: string, value: string) => listeners.forEach((l) => l({ key, newValue: value })),
      removeItem: (key: string) => listeners.forEach((l) => l({ key, newValue: null })),
    },
    addEventListener: (_: string, l: (e: { key: string; newValue: string | null }) => void) => listeners.add(l),
    removeEventListener: (_: string, l: (e: { key: string; newValue: string | null }) => void) => listeners.delete(l),
  };
  beforeEach(() => {
    vi.stubGlobal("window", fakeWindow);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    listeners.clear();
  });

  it("a message sent by both the channel and storage reaches a listener once", async () => {
    const got: LinkMessage[] = [];
    const stop = listenLinkMessages((m) => got.push(m));
    postLinkMessage({ kind: "created", token: TOKEN, doctype: "Item", value: "RM-1" });
    await new Promise((r) => setTimeout(r, 50));
    stop();
    expect(got).toEqual([{ kind: "created", token: TOKEN, doctype: "Item", value: "RM-1" }]);
    expect(LINK_CREATED_STORAGE_KEY).toBe("purchase-link-created");
  });

  it("the new tab learns the value was taken, refused, or that nobody waits", async () => {
    // The waiting field: takes RM-1, refuses anything else.
    const stop = listenLinkMessages((m) => {
      if (m.kind === "created") postLinkMessage({ kind: "ack", token: m.token, ok: m.value === "RM-1" });
    });
    expect(await handBackLinkCreated({ token: TOKEN, doctype: "Item", value: "RM-1" }, 1000)).toBe("taken");
    expect(await handBackLinkCreated({ token: "b".repeat(32), doctype: "Item", value: "RM-2" }, 1000)).toBe("refused");
    stop();
    expect(await handBackLinkCreated({ token: "c".repeat(32), doctype: "Item", value: "RM-3" }, 100)).toBe("nobody");
    expect(handBackWords("ACME", "taken")).toBe("ACME created and selected in the form you came from");
  });
});

describe("the seams that run it", () => {
  const controls = read("src/components/purchase/form/controls.tsx");
  it("LinkInput: the create entry and Advanced Search under the results, the record taken through its own pick", () => {
    expect(controls).toContain("createLabel(doctype)");
    expect(controls).toContain('"Advanced Search"');
    expect(controls).toContain("setCanCreate(body.create === true)");
    expect(controls).toMatch(/window\.open\(href, "_blank"\)/);
    // Checked against the field's own search, then picked as a click picks.
    expect(controls).toMatch(/const listed = found\.some\(\(r\) => r\.value === m\.value\) \|\| found\.length >= LOOKUP_CUT;\s*if \(listed\) latest\.current\.pick\(m\.value\);/);
    // Enter reaches the footer only once the rows on screen are the current text's.
    expect(controls).toContain("(active < rows.length || (!loading && rowsFor === query))");
    expect(controls).toContain("setRowsFor(query);");
    expect(read("src/components/purchase/form/LinkSelector.tsx")).toContain("You can use wildcard %");
  });

  it("MasterForm and DocEditor hand the first save back when opened with a token", () => {
    const mf = read("src/components/purchase/masters/MasterForm.tsx");
    expect(mf).toContain("linkTokenOf(window.location.search)");
    expect(mf).toContain("linkCreatedValueAction(p.spec.doctype, r.value.id)");
    expect(mf).toContain("<LinkCreatedDone");
    expect(mf).toContain("if (!dirty || handed) return;");
    const de = read("src/components/purchase/doc/DocEditor.tsx");
    expect(de).toContain("const token = !id ? linkTokenOf(window.location.search) : null;");
    expect(de).toContain("setHanded({ token, value: r.value.name, href })");
    // The name read back is the lookup's value: the record's code.
    const act = read("src/app/purchase/link-create-actions.ts");
    for (const t of new Set(Object.values(LINK_CREATE).filter((x) => x.action === "masters").map((x) => x.doctype))) expect(act, t).toContain(`${t.includes(" ") ? `"${t}"` : t}: (id) =>`);
    expect(act).toContain('purchaseGate("view")');
  });
});

describe("the PO's Purpose (owner, 30-11-2026)", () => {
  const values = (purposeOfPurchase: string | null): OrderFormValues => ({
    supplier: "S", transactionDate: "2026-11-18", scheduleDate: null, company: "C", shipmentType: null, modeOfTransport: null,
    purposeOfPurchase, currency: "INR", conversionRate: 1, items: [{ ...emptyItemRow("2026-11-25"), itemCode: "I", itemName: "I", qty: 2, uom: "Nos", rate: 100 }], taxes: [],
  } as unknown as OrderFormValues);

  it("offers General, Domestic, Imports in the form, the filter and the layout", () => {
    expect([...PURPOSES]).toEqual(["General", "Domestic", "Imports"]);
    expect(LIST_FIELDS.find((f) => f.key === "custom_purpose_of_purchase")?.options).toEqual(["General", "Domestic", "Imports"]);
    expect(LAYOUTS["Purchase Order"].fields.find((f) => f.fieldname === "custom_purpose_of_purchase")?.options).toBe("General\nDomestic\nImports");
  });

  it("a save takes Imports and refuses Exports", () => {
    expect(orderFormSchema.safeParse(values("Imports")).success).toBe(true);
    expect(orderFormSchema.safeParse(values(null)).success).toBe(true);
    expect(orderFormSchema.safeParse(values("Exports")).success).toBe(false);
  });

  it("the owner's script changes the one Exports PO, idempotently, with its history and a log row", () => {
    const sql = read("scripts/owner-2026-11-30-po-purpose-imports.sql");
    expect(sql).toContain("NOT RUN ON PRODUCTION YET");
    expect(sql).toMatch(/SET purpose_of_purchase = 'Imports', updated_at = now\(\)\s*WHERE purpose_of_purchase = 'Exports'\s*RETURNING/);
    expect(sql).toContain("PUR-ORD/25-26/00663");
    expect(sql).toContain("'Version'::purchase_order_event_kind");
    expect(sql).toContain("'owner-2026-11-30-po-purpose-imports'");
    expect(sql).toContain("HAVING count(*) > 0");
    expect(sql.match(/^BEGIN;$/m)).toBeTruthy();
    expect(sql.match(/^COMMIT;$/m)).toBeTruthy();
  });
});
