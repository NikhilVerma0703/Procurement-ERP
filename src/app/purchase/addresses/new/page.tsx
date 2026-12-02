import type { Metadata } from "next";
import { MasterRefused } from "@/components/purchase/masters/MasterRefused";
import { MasterScreen } from "@/components/purchase/masters/MasterScreen";
import { purchaseCan } from "@/lib/purchase/access";
import { gstApiConfigured } from "@/lib/purchase/gst-api/client";
import { GST_KEYS, statusValues } from "@/lib/purchase/gst-api/notes";
import { readGstinStatus } from "@/lib/purchase/gst-api/store";
import { db } from "@/lib/purchase/server/db";
import { newAddressValues } from "@/lib/purchase/masters/address/spec";
import { partyPrefill } from "@/lib/purchase/masters/prefill";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { saveAddressAction } from "../actions";

export const metadata: Metadata = { title: "New Address" };
export const dynamic = "force-dynamic";

// A new address; from a supplier's New Address it is linked to the supplier and returns there, and
// takes the supplier's GSTIN and GST Category (India Compliance's address.js refresh, for a new address
// linked to a party and without a GSTIN).
export default async function NewAddressPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const gate = await purchasePageGate();
  if (!purchaseCan(gate.user, "masters")) {
    return <MasterRefused doctype="Address" title="New Address" message="You do not have permission to create an Address." back={PURCHASE_PATHS.addresses} />;
  }
  const { link, returnTo } = partyPrefill(await searchParams);
  const initial = newAddressValues(link);
  if (link?.doctype === "Supplier") {
    const party = await db.purchaseSupplier.findUnique({ where: { code: link.name }, select: { gstin: true, gstCategory: true } });
    if (party) {
      initial.gstin = party.gstin ?? null;
      if (party.gstCategory) initial.gst_category = party.gstCategory;
    }
  }
  const gst = { [GST_KEYS.api]: gstApiConfigured(), ...statusValues(await readGstinStatus(typeof initial.gstin === "string" ? initial.gstin : null)) };
  return <MasterScreen master="addresses" isNew initial={{ ...initial, ...gst }} title="New Address" editable save={saveAddressAction.bind(null, null, null)} returnTo={returnTo} />;
}
