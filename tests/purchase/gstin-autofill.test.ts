// The GSTIN on the Supplier Creation page, the Supplier form and the Address form (docs/purchase/16):
// what a GSTIN fills, the lines under the field, the address pick, the URL hand-over, the save's GST
// Category from the lookup, an address giving its GSTIN to an Unregistered supplier, and the pages'
// wiring (read from the source, as the screens cannot run here). The Rajkamal answer is the old site's.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { addressGstPatch, addressInfoPatch, addressPick, addressSpec } from "@/lib/purchase/masters/address/spec";
import { addressLabel, GST_KEYS, gstinNotes, keptAddresses, panNotes, statusValues } from "@/lib/purchase/gst-api/notes";
import { GST_API_NOT_SET_UP, GSTIN_AUTOFILL_DESCRIPTION, type GstinInfo } from "@/lib/purchase/gst-api/rules";
import { gstCategoryOnSave, partyGst } from "@/lib/purchase/gstin";
import type { Values } from "@/lib/purchase/masters/spec";
import {
  newSupplierQuickValues, passThroughParams, supplierAddressPick, supplierCreatePrefill, supplierInfoPatch, supplierPrefillParams, supplierQuickSpec,
} from "@/lib/purchase/masters/supplier/spec";
import { cleanValues, mandatoryErrors } from "@/lib/purchase/masters/values";

vi.mock("@/lib/purchase/server/db", () => ({ db: {} }));

const RAJKAMAL = "27AAACR6721N1Z2";
const RAJKAMAL_INFO: GstinInfo = {
  gstin: RAJKAMAL,
  business_name: "Rajkamal Bar-Scan Systems Private Limited",
  gst_category: "Registered Regular",
  status: "Active",
  all_addresses: [
    { address_line1: "A 36, First Floor, Giriraj Industrial Estate", address_line2: "Mahakali Caves Road, Andheri East", city: "Mumbai Suburban", state: "Maharashtra", pincode: "400093", country: "India" },
    { address_line1: "Unit 4, Sagar Tech Plaza", address_line2: "Sakinaka Junction, Andheri East", city: "Mumbai Suburban", state: "Maharashtra", pincode: "400072", country: "India" },
    { address_line1: "12, MIDC", address_line2: "Bhosari", city: "Pune", state: "Maharashtra", pincode: "411026", country: "India" },
  ],
};
RAJKAMAL_INFO.permanent_address = RAJKAMAL_INFO.all_addresses![0];

const page = (extra: Values = {}): Values => ({ ...newSupplierQuickValues(), [GST_KEYS.api]: true, ...extra });

describe("the Supplier Creation page: a GSTIN fills the supplier (quick_entry.js autofill_fields)", () => {
  it("fills name, GST Category, PAN, Supplier Type, status and the registered address, all editable", () => {
    const v = page({ gstin: RAJKAMAL.toLowerCase(), supplier_name: "typed before" });
    const p = supplierInfoPatch(v, RAJKAMAL_INFO);
    expect(p).toMatchObject({
      gstin: RAJKAMAL,
      supplier_name: "Rajkamal Bar-Scan Systems Private Limited",
      gst_category: "Registered Regular",
      pan: "AAACR6721N",
      supplier_type: "Company",
      qe_address_line1: "A 36, First Floor, Giriraj Industrial Estate",
      qe_address_line2: "Mahakali Caves Road, Andheri East",
      qe_city: "Mumbai Suburban",
      qe_state: "Maharashtra",
      qe_pincode: "400093",
      country: "India",
      [GST_KEYS.status]: "Active",
    });
    expect(p.qe_gstin_address).toBe(addressLabel(RAJKAMAL_INFO.all_addresses![0]!, 0));
    expect(keptAddresses({ ...v, ...p } as Values)).toHaveLength(3);
    // None of what was filled is read-only on the page.
    for (const k of Object.keys(p)) if (supplierQuickSpec.fields[k]) expect(supplierQuickSpec.fields[k]!.readOnly).toBeFalsy();
  });

  it("lets the user pick another of the GSTIN's addresses, from the list or by its Postal Code", () => {
    const v = { ...page({ gstin: RAJKAMAL }), ...supplierInfoPatch(page({ gstin: RAJKAMAL }), RAJKAMAL_INFO) } as Values;
    const label = addressLabel(RAJKAMAL_INFO.all_addresses![2]!, 2);
    expect(supplierQuickSpec.fields.qe_gstin_address!.optionsOf!(v)).toHaveLength(3);
    expect(supplierQuickSpec.fields.qe_gstin_address!.showIf!(v, true)).toBe(true);
    expect(supplierAddressPick(v, { label })).toMatchObject({ qe_address_line1: "12, MIDC", qe_city: "Pune", qe_pincode: "411026", qe_gstin_address: label });
    expect(supplierAddressPick(v, { pincode: "400072" })).toMatchObject({ qe_address_line1: "Unit 4, Sagar Tech Plaza", qe_gstin_address: addressLabel(RAJKAMAL_INFO.all_addresses![1]!, 1) });
    expect(supplierAddressPick(v, { pincode: "560001" })).toBeNull();
    expect(supplierQuickSpec.fields.qe_gstin_address!.showIf!(page(), true)).toBe(false);
  });

  it("keeps what was typed when the portal does not know the GSTIN (empty name and category)", () => {
    const p = supplierInfoPatch(page({ gstin: RAJKAMAL, supplier_name: "Typed Name" }), { gstin: RAJKAMAL, business_name: "", gst_category: "", status: "Invalid" });
    expect(p.supplier_name).toBeUndefined();
    expect(p.gst_category).toBe("Registered Regular");
    expect(p[GST_KEYS.status]).toBe("Invalid");
    expect(p.qe_gstin_address).toBeNull();
  });

  it("saves only the layout's fields: the kept status and addresses never reach the save", () => {
    const v = { ...page({ gstin: RAJKAMAL, supplier_group: "Raw Material" }), ...supplierInfoPatch(page({ gstin: RAJKAMAL }), RAJKAMAL_INFO) };
    const c = cleanValues(supplierQuickSpec, v);
    expect("values" in c).toBe(true);
    if (!("values" in c)) return;
    expect(c.errors).toEqual({});
    expect(Object.keys(c.values).some((k) => k.startsWith("_"))).toBe(false);
    expect(c.values.pan).toBe("AAACR6721N");
    expect(mandatoryErrors(supplierQuickSpec, c.values, true).message).toBeNull();
  });

  it("lays the page out GSTIN first, then the supplier, contact and address", () => {
    const sections = supplierQuickSpec.tabs[0]!.sections;
    expect(sections[0]!.columns.flat()[0]).toBe("gstin");
    expect(sections[0]!.columns.flat()).toEqual(expect.arrayContaining(["supplier_name", "supplier_group", "supplier_type", "gst_category", "pan"]));
    expect(sections.map((s) => s.label)).toEqual([undefined, "Primary Contact Details", "Primary Address Details"]);
    expect(sections[2]!.columns.flat()).toEqual(expect.arrayContaining(["qe_is_primary_address", "qe_is_shipping_address", "qe_pincode", "qe_address_line1", "qe_address_line2", "qe_city", "qe_state", "country"]));
  });
});

describe("the URL: the PO's hand-off and Edit Full Form", () => {
  it("takes supplier_name (and the shared fields) from the URL onto the page", () => {
    expect(supplierCreatePrefill({ supplier_name: "  Acme Traders ", link_token: "t1" })).toMatchObject({ supplier_name: "Acme Traders", gstin: null, country: "India" });
  });

  it("passes every other parameter on (link_token), never the switch or the fields", () => {
    expect(passThroughParams({ link_token: "abc123", supplier_name: "Acme", full: "1", gstin: RAJKAMAL, "bad key": "x" })).toEqual({ link_token: "abc123" });
    expect(supplierPrefillParams({ supplier_name: "Acme", pan: "AAACR6721N", qe_city: "Pune" })).toEqual({ supplier_name: "Acme", pan: "AAACR6721N" });
  });
});

describe("the lines under GSTIN and PAN", () => {
  const now = new Date("2026-11-30T10:00:00Z");

  it("shows the field's own message as soon as the GSTIN is complete", () => {
    expect(gstinNotes({ gstin: "27AAACR6721N1Z3", [GST_KEYS.api]: true }, { autofill: true, now })).toEqual([
      { text: "Invalid GSTIN! The check digit validation has failed. Please ensure you've typed the GSTIN correctly.", tone: "error" },
    ]);
    expect(gstinNotes({ gstin: "27AAACR", [GST_KEYS.api]: true }, { autofill: true, now })).toEqual([{ text: GSTIN_AUTOFILL_DESCRIPTION, tone: "muted" }]);
    expect(panNotes({ pan: "AAAC16721N" })).toEqual([{ text: "Invalid PAN format", tone: "error" }]);
  });

  it("shows the status in its colour, with Refresh on a full form when the lookup is set up", () => {
    const v = { gstin: RAJKAMAL, [GST_KEYS.api]: true, ...statusValues({ status: "Cancelled", lastUpdatedOn: "2026-11-27T10:00:00Z" }) };
    expect(gstinNotes(v, { autofill: false, now })).toEqual([
      { text: "Status: Cancelled", tone: "red", aside: "updated 3 days ago", action: { label: "Refresh", field: GST_KEYS.refresh, value: 1 } },
    ]);
    expect(gstinNotes({ ...v, ...statusValues(null) }, { autofill: true, now })).toEqual([{ text: "Status: Not Available", tone: "gray", aside: undefined, action: undefined }]);
  });

  it("says plainly that the lookup is not set up, and still checks the GSTIN", () => {
    expect(gstinNotes({ gstin: null, [GST_KEYS.api]: false }, { autofill: true, now })).toEqual([{ text: GST_API_NOT_SET_UP, tone: "muted" }]);
    expect(gstinNotes({ gstin: RAJKAMAL, [GST_KEYS.api]: false }, { autofill: false, now })).toEqual([
      { text: "Status: Not Available", tone: "gray", aside: undefined, action: undefined },
      { text: GST_API_NOT_SET_UP, tone: "muted" },
    ]);
    expect(GST_API_NOT_SET_UP).toContain("APPYFLOW_GST_KEY_SECRET");
    expect(gstinNotes({ gstin: "27AAACR6721N1Z3", [GST_KEYS.api]: false }, { autofill: true, now })[0]!.tone).toBe("error");
  });
});

describe("the save's GST Category (fetch_or_guess_gst_category)", () => {
  it("takes the lookup's category, keeps Overseas and Deemed Export, else guesses", () => {
    expect(gstCategoryOnSave(RAJKAMAL, "India", "Registered Regular", "SEZ")).toBe("SEZ");
    expect(gstCategoryOnSave(RAJKAMAL, "India", "Deemed Export", "SEZ")).toBe("Deemed Export");
    expect(gstCategoryOnSave(RAJKAMAL, "India", "Overseas", "SEZ")).toBe("Overseas");
    expect(gstCategoryOnSave(RAJKAMAL, "India", "Unregistered", null)).toBe("Registered Regular");
    expect(partyGst({ gstin: RAJKAMAL, gstCategory: "Unregistered", pan: null, country: "India", lookedUp: "Registered Composition" })).toMatchObject({ gstCategory: "Registered Composition", pan: "AAACR6721N", problems: [] });
  });
});

describe("the Address form (address.js)", () => {
  it("guesses the GST Category from the GSTIN, Overseas outside India", () => {
    expect(addressGstPatch("gstin", { gstin: RAJKAMAL, country: "India", gst_category: "SEZ" })).toEqual({ gst_category: "Registered Regular" });
    expect(addressGstPatch("gstin", { gstin: "", country: "India" })).toEqual({ gst_category: "Unregistered" });
    expect(addressGstPatch("gstin", { gstin: "27AAA", country: "India" })).toBeNull();
    expect(addressGstPatch("country", { gstin: "", country: "Italy" })).toEqual({ gst_category: "Overseas" });
    expect(addressGstPatch("country", { gstin: RAJKAMAL, country: "India" })).toEqual({ gst_category: "Registered Regular" });
  });

  it("offers Update Address once the lookup is set up, and fills the address from it", () => {
    const notes = addressSpec.fields.gstin!.note!({ gstin: RAJKAMAL, [GST_KEYS.api]: true });
    expect(notes.at(-1)).toMatchObject({ action: { label: "Update Address", field: GST_KEYS.fill, value: 1 } });
    expect(addressSpec.fields.gstin!.note!({ gstin: RAJKAMAL, [GST_KEYS.api]: false }).some((n) => n.action)).toBe(false);
    const p = addressInfoPatch(RAJKAMAL_INFO);
    expect(p).toMatchObject({ address_line1: "A 36, First Floor, Giriraj Industrial Estate", city: "Mumbai Suburban", state: "Maharashtra", pincode: "400093", country: "India", [GST_KEYS.status]: "Active" });
    const v = { ...p } as Values;
    expect(addressPick(v, { pincode: "411026" })).toMatchObject({ address_line1: "12, MIDC", city: "Pune" });
    expect(addressPick(v, { label: addressLabel(RAJKAMAL_INFO.all_addresses![1]!, 1) })).toMatchObject({ pincode: "400072" });
  });

  it("gives a new GSTIN to its linked Unregistered supplier (update_party_gstin_and_gst_category)", async () => {
    const { updatePartyGstin } = await import("@/lib/purchase/masters/address/party-gstin");
    const suppliers: Record<string, { gstCategory: string; pan: string | null }> = { s1: { gstCategory: "Unregistered", pan: null }, s2: { gstCategory: "Registered Regular", pan: null }, s3: { gstCategory: "Unregistered", pan: "ZZZZZ9999Z" } };
    const updates: { id: string; data: Record<string, unknown> }[] = [];
    const tx = {
      purchaseSupplier: {
        findUnique: async ({ where }: { where: { id: string } }) => suppliers[where.id] ?? null,
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => updates.push({ id: where.id, data }),
      },
    };
    const link = (id: string) => ({ linkDoctype: "Supplier", linkName: id, linkTitle: null, supplierId: id, customerId: null, companyId: null });
    const a = { gstin: RAJKAMAL, gstCategory: "Registered Regular" };
    expect(await updatePartyGstin(tx as never, null, a, [link("s1"), link("s2"), link("s3")], "u@pacific.test")).toBe(true);
    expect(updates).toEqual([{ id: "s1", data: { gstin: RAJKAMAL, gstCategory: "Registered Regular", pan: "AAACR6721N", updatedBy: "u@pacific.test" } }]);
    expect(await updatePartyGstin(tx as never, RAJKAMAL, a, [link("s1")], "u")).toBe(false);
  });
});

describe("the pages' wiring (source)", () => {
  const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

  it("the Supplier list's add button opens the Supplier Creation page, not the dialog", () => {
    const screens = src("src/lib/purchase/doc/screens.ts");
    expect(screens).not.toMatch(/quickEntry: "suppliers"/);
    expect(src("src/app/purchase/suppliers/page.tsx")).toMatch(/if \(params\.new === "1"\)[\s\S]*redirect\(masterNewPath\("suppliers", rest\)\)/);
  });

  it("the creation page is MasterScreen's create variant; ?full=1 is the full form", () => {
    const pg = src("src/app/purchase/suppliers/new/page.tsx");
    expect(pg).toMatch(/if \(full\) return <MasterScreen master="suppliers" isNew/);
    expect(pg).toMatch(/<SupplierCreate initial=/);
    const create = src("src/app/purchase/suppliers/new/SupplierCreate.tsx");
    expect(create).toMatch(/<MasterScreen\s+master="suppliers"\s+variant="create"/);
    expect(create).toMatch(/Edit Full Form/);
    expect(create).toMatch(/\.\.\.passThrough, \.\.\.supplierPrefillParams\(values\.current\), full: "1"/);
    expect(src("src/components/purchase/masters/screens.ts")).toMatch(/suppliers: \{\s+spec: supplierSpec,\s+trigger: supplierTrigger,\s+create: \{\s+spec: supplierQuickSpec/);
  });

  it("the key never reaches the browser: only the server reads it", () => {
    for (const f of ["src/lib/purchase/gst-api/rules.ts", "src/lib/purchase/gst-api/notes.ts", "src/lib/purchase/masters/supplier/spec.ts", "src/components/purchase/masters/screens.ts", "src/components/purchase/masters/MasterForm.tsx"]) {
      expect(src(f)).not.toMatch(/process\.env/);
    }
    for (const f of ["client.ts", "appyflow.ts", "india-compliance.ts", "store.ts"]) {
      const code = src(`src/lib/purchase/gst-api/${f}`);
      expect(code, f).toMatch(/^import "server-only";/m);
      expect(code, f).not.toMatch(/console\.(log|error|info)/);
    }
    // Appyflow's key travels in the body, never in a URL.
    expect(src("src/lib/purchase/gst-api/appyflow.ts")).toMatch(/body: JSON\.stringify\(\{ gstNo: gstin, key_secret: key \}\)/);
    expect(src("src/lib/purchase/gst-api/store.ts")).toMatch(/^import "server-only";/m);
  });

  it("the PO's supplier pick and address check the supplier GSTIN's status", () => {
    const t = src("src/components/purchase/form/triggers.ts");
    expect(t.match(/void checkSupplierGstin\(/g)).toHaveLength(2);
    expect(t).toMatch(/transactionGstinProblem\(r\.value, now\(\)\.values\.transactionDate\)/);
  });
});
