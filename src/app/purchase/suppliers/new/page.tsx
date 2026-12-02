import type { Metadata } from "next";
import { MasterRefused } from "@/components/purchase/masters/MasterRefused";
import { MasterScreen } from "@/components/purchase/masters/MasterScreen";
import { purchaseCan } from "@/lib/purchase/access";
import { gstApiConfigured } from "@/lib/purchase/gst-api/client";
import { GST_KEYS, statusValues } from "@/lib/purchase/gst-api/notes";
import { readGstinStatus } from "@/lib/purchase/gst-api/store";
import { passThroughParams, supplierCreatePrefill, supplierPrefill } from "@/lib/purchase/masters/supplier/spec";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { saveSupplierAction } from "../actions";
import { SupplierCreate } from "./SupplierCreate";

export const metadata: Metadata = { title: "New Supplier" };
export const dynamic = "force-dynamic";

// A new supplier. By default the Supplier Creation page (the owner, 30-11-2026: "When clicking + Create
// New Supplier, either from the Supplier dropdown or the Supplier section, a separate Supplier Creation
// page should open"): India Compliance's quick entry as a page, a GSTIN filling the rest. With ?full=1,
// the full Supplier form (the creation page's "Edit Full Form"), with what was typed there. Both take
// the supplier_name (and the other shared fields) the URL carries, and keep its other parameters.
export default async function NewSupplierPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const gate = await purchasePageGate();
  if (!purchaseCan(gate.user, "masters")) {
    return <MasterRefused doctype="Supplier" title="New Supplier" message="You do not have permission to create a Supplier." back={PURCHASE_PATHS.suppliers} />;
  }
  const params = await searchParams;
  const full = (Array.isArray(params.full) ? params.full[0] : params.full) === "1";
  const values = full ? supplierPrefill(params) : supplierCreatePrefill(params);
  // What the GSTIN fields show beside the values: whether the lookup is set up, and a carried GSTIN's kept status.
  const gst = { [GST_KEYS.api]: gstApiConfigured(), ...statusValues(await readGstinStatus(typeof values.gstin === "string" ? values.gstin : null)) };
  if (full) return <MasterScreen master="suppliers" isNew initial={{ ...values, ...gst }} title="New Supplier" editable save={saveSupplierAction.bind(null, null, null)} />;
  return <SupplierCreate initial={{ ...values, ...gst }} passThrough={passThroughParams(params)} />;
}
