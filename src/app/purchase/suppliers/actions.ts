"use server";

// The Supplier screen's writes and fetches. Each passes purchaseGate first
// (lib/purchase/masters/gated.ts); the rules are lib/purchase/masters/supplier.
// The GSTIN lookups (India Compliance, lib/purchase/gst-api) are here too: the
// Supplier, Supplier Creation and Address forms and the PO's supplier pick ask them.
import { revalidatePath } from "next/cache";
import { gatedMasterRead, gatedMasterWrite } from "@/lib/purchase/masters/gated";
import type { Values } from "@/lib/purchase/masters/spec";
import { deleteSupplier, saveSupplier, supplierAddressFetch, supplierContactFetch } from "@/lib/purchase/masters/supplier/server";
import { gstinStatus, lookupGstinInfo, readGstinStatus } from "@/lib/purchase/gst-api/store";
import { GstApiError, type GstinInfo, type GstinStatusRow } from "@/lib/purchase/gst-api/rules";
import { purchaseGate, purchaseRefusal } from "@/lib/purchase/server/gate";
import { purchaseWrite } from "@/lib/purchase/server/write";
import { masterPath, PURCHASE_PATHS } from "@/lib/purchase/routes";

function refresh(id?: string) {
  revalidatePath(PURCHASE_PATHS.suppliers);
  if (id) revalidatePath(masterPath("suppliers", id));
}

/** Save from the full form: a new supplier (id null) or an existing one, opened at expectedUpdatedAt. */
export async function saveSupplierAction(id: string | null, expectedUpdatedAt: string | null, values: Values) {
  const r = await gatedMasterWrite((u) => saveSupplier(u, { id, expectedUpdatedAt, values }));
  if (r.ok) refresh(r.value.id);
  return r;
}

/** Save from the Supplier Creation page (the quick entry's fields), with its primary contact and address. */
export async function quickSaveSupplierAction(values: Values) {
  const r = await gatedMasterWrite((u) => saveSupplier(u, { id: null, values, quick: true }));
  if (r.ok) refresh(r.value.id);
  return r;
}

export async function deleteSupplierAction(id: string) {
  const r = await gatedMasterWrite((u) => deleteSupplier(u, id));
  if (r.ok) refresh();
  return r;
}

export async function supplierContactFetchAction(code: string) {
  return gatedMasterRead(() => supplierContactFetch(code));
}

export async function supplierAddressFetchAction(code: string) {
  return gatedMasterRead(() => supplierAddressFetch(code));
}

type Answer<T> = { ok: true; value: T } | { ok: false; error: string };
const failed = (e: unknown) => ({ ok: false as const, error: e instanceof GstApiError ? e.message : "Could not fetch the GSTIN's details. Try again." });

/**
 * get_gstin_info: a GSTIN's party details (name, GST Category, status, addresses), for the forms
 * that create or update from a GSTIN. Masters only, as only they save what it fills. It may keep the
 * answer (purchase_gstins), so it runs inside the View-as seam: a viewer gets the refusal.
 */
export async function gstinInfoAction(gstin: string): Promise<Answer<GstinInfo>> {
  const g = await purchaseGate("masters");
  if (!g.ok || !g.user) return { ok: false, error: g.status === 401 ? purchaseRefusal(g) : "You are not permitted to do this." };
  const w = await purchaseWrite(g.user, async (): Promise<Answer<GstinInfo>> => {
    try {
      return { ok: true, value: await lookupGstinInfo(String(gstin ?? ""), { throwError: true }) };
    } catch (e) {
      return failed(e);
    }
  });
  return w.done ? w.value : { ok: false, error: w.refusal };
}

/**
 * get_gstin_status: the GSTIN's kept status (a party's form), fetched again first when forced (the
 * status line's Refresh) or when a draft transaction dated transactionDate needs it. A fetch keeps its
 * answer, so it runs inside the View-as seam; a viewer is answered with what is kept.
 */
export async function gstinStatusAction(gstin: string, opts: { transactionDate?: string | null; force?: boolean } = {}): Promise<Answer<GstinStatusRow | null>> {
  const g = await purchaseGate("view");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  const transactionDate = typeof opts.transactionDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(opts.transactionDate) ? opts.transactionDate : null;
  const w = await purchaseWrite(g.user, async (): Promise<Answer<GstinStatusRow | null>> => {
    try {
      return { ok: true, value: await gstinStatus(String(gstin ?? ""), { transactionDate, docstatus: 0, force: opts.force === true }) };
    } catch (e) {
      return failed(e);
    }
  });
  if (w.done) return w.value;
  if (opts.force) return { ok: false, error: w.refusal };
  return { ok: true, value: await readGstinStatus(String(gstin ?? "")) };
}
