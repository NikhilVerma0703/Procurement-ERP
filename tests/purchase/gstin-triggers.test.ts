// The GSTIN triggers of the Supplier Creation page, the Supplier form and the Address form
// (components/purchase/masters/screens.ts), run with their server actions and the toast mocked: which
// action a change asks, with what, and what it puts on the form. The screens cannot be opened here.
import { beforeEach, describe, expect, it, vi } from "vitest";

const act = vi.hoisted(() => ({
  gstinInfoAction: vi.fn(),
  gstinStatusAction: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("@/app/purchase/suppliers/actions", () => ({
  gstinInfoAction: act.gstinInfoAction,
  gstinStatusAction: act.gstinStatusAction,
  quickSaveSupplierAction: vi.fn(),
  supplierAddressFetchAction: vi.fn(),
  supplierContactFetchAction: vi.fn(),
}));
vi.mock("@/app/purchase/payment-terms-templates/actions", () => ({ paymentTermDetailsAction: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: act.toastError, info: vi.fn(), success: vi.fn() } }));

import { SCREENS } from "@/components/purchase/masters/screens";
import { GST_KEYS } from "@/lib/purchase/gst-api/notes";
import type { GstinInfo } from "@/lib/purchase/gst-api/rules";
import type { Values } from "@/lib/purchase/masters/spec";
import { newSupplierQuickValues } from "@/lib/purchase/masters/supplier/spec";

const RAJKAMAL = "27AAACR6721N1Z2";
const INFO: GstinInfo = {
  gstin: RAJKAMAL,
  business_name: "Rajkamal Bar-Scan Systems Private Limited",
  gst_category: "Registered Regular",
  status: "Active",
  all_addresses: [{ address_line1: "A 36, First Floor, Giriraj Industrial Estate", address_line2: "Mahakali Caves Road, Andheri East", city: "Mumbai Suburban", state: "Maharashtra", pincode: "400093", country: "India" }],
};
INFO.permanent_address = INFO.all_addresses![0];

const create = SCREENS.suppliers!.create!.trigger!;
const supplier = SCREENS.suppliers!.trigger!;
const address = SCREENS.addresses!.trigger!;
/** Runs a trigger as MasterForm does: the field's new value inside the values. */
const run = (t: typeof create, name: string, value: Values[string], before: Values) => t(name, value, { ...before, [name]: value }, before);

beforeEach(() => vi.clearAllMocks());

describe("the Supplier Creation page", () => {
  const page = (api: boolean): Values => ({ ...newSupplierQuickValues(), [GST_KEYS.api]: api });

  it("without the key asks nothing, and guesses as the old form did", async () => {
    const p = await run(create, "gstin", RAJKAMAL.toLowerCase(), page(false));
    expect(act.gstinInfoAction).not.toHaveBeenCalled();
    expect(p).toMatchObject({ gstin: RAJKAMAL, gst_category: "Registered Regular", pan: "AAACR6721N", supplier_type: "Company" });
  });

  it("with the key asks the lookup once, with the GSTIN in capitals, and fills the page", async () => {
    act.gstinInfoAction.mockResolvedValueOnce({ ok: true, value: INFO });
    const p = await run(create, "gstin", RAJKAMAL.toLowerCase(), page(true));
    expect(act.gstinInfoAction).toHaveBeenCalledTimes(1);
    expect(act.gstinInfoAction).toHaveBeenCalledWith(RAJKAMAL);
    expect(p).toMatchObject({ supplier_name: INFO.business_name, qe_city: "Mumbai Suburban", qe_pincode: "400093", [GST_KEYS.status]: "Active" });
  });

  it("asks nothing for an incomplete or invalid GSTIN, and clears what the last one kept", async () => {
    expect(await run(create, "gstin", "27AAACR67", page(true))).toEqual({ [GST_KEYS.addresses]: [], qe_gstin_address: null, [GST_KEYS.status]: null, [GST_KEYS.updated]: null });
    await run(create, "gstin", "27AAACR6721N1Z3", page(true));
    expect(act.gstinInfoAction).not.toHaveBeenCalled();
  });

  it("a failed lookup says why in a toast, and the page still guesses", async () => {
    act.gstinInfoAction.mockResolvedValueOnce({ ok: false, error: "Insufficient credits" });
    const p = await run(create, "gstin", RAJKAMAL, page(true));
    expect(act.toastError).toHaveBeenCalledWith("Insufficient credits");
    expect(p).toMatchObject({ gstin: RAJKAMAL, gst_category: "Registered Regular", supplier_type: "Company" });
    expect(p).not.toHaveProperty("supplier_name");
  });
});

describe("the Supplier form", () => {
  it("a GSTIN sets PAN and Supplier Type and shows the kept status (no fetch: no date)", async () => {
    act.gstinStatusAction.mockResolvedValueOnce({ ok: true, value: { gstin: RAJKAMAL, status: "Cancelled", registrationDate: "2017-07-01", cancelledDate: "2025-04-01", isBlocked: false, lastUpdatedOn: "2026-11-01T00:00:00.000Z" } });
    const p = await run(supplier, "gstin", RAJKAMAL, { country: "India", gst_category: "Unregistered", [GST_KEYS.api]: true });
    expect(act.gstinStatusAction).toHaveBeenCalledWith(RAJKAMAL, { force: false });
    expect(p).toMatchObject({ pan: "AAACR6721N", supplier_type: "Company", gst_category: "Registered Regular", [GST_KEYS.status]: "Cancelled" });
  });

  it("Refresh fetches the status again; a refused refresh says why", async () => {
    act.gstinStatusAction.mockResolvedValueOnce({ ok: false, error: "Invalid key_secret" });
    expect(await run(supplier, GST_KEYS.refresh, 1, { gstin: RAJKAMAL })).toBeNull();
    expect(act.gstinStatusAction).toHaveBeenCalledWith(RAJKAMAL, { force: true });
    expect(act.toastError).toHaveBeenCalledWith("Invalid key_secret");
  });

  it("a valid PAN sets the Supplier Type", async () => {
    expect(await run(supplier, "pan", "aaafr6721n", {})).toEqual({ pan: "AAAFR6721N", supplier_type: "Partnership" });
    expect(await run(supplier, "pan", "AAAF", {})).toBeNull();
  });
});

describe("the Address form", () => {
  it("Update Address asks the lookup and fills the address", async () => {
    act.gstinInfoAction.mockResolvedValueOnce({ ok: true, value: INFO });
    const p = await run(address, GST_KEYS.fill, 1, { gstin: RAJKAMAL, country: "India", [GST_KEYS.api]: true });
    expect(act.gstinInfoAction).toHaveBeenCalledWith(RAJKAMAL);
    expect(p).toMatchObject({ address_line1: INFO.permanent_address!.address_line1, city: "Mumbai Suburban", pincode: "400093", state: "Maharashtra" });
  });

  it("a GSTIN guesses the GST Category and reads the kept status; a foreign country is Overseas", async () => {
    act.gstinStatusAction.mockResolvedValueOnce({ ok: true, value: null });
    expect(await run(address, "gstin", RAJKAMAL, { country: "India", gst_category: "Unregistered" })).toMatchObject({ gst_category: "Registered Regular", [GST_KEYS.status]: null });
    expect(await run(address, "country", "Italy", { gstin: "" })).toEqual({ gst_category: "Overseas" });
  });
});
