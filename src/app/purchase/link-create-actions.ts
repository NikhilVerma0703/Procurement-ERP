"use server";

// A master made from a link field's "+ Create a new …" (lib/purchase/link-create.ts): its name, as
// the lookup returns it (`value`: the record's code), read by the id the save answered with. The
// master saves answer with the id only; reading the code here keeps every save as it is (the
// Supplier's included). Read only, behind purchaseGate("view").
import { purchaseGate, purchaseRefusal } from "@/lib/purchase/server/gate";
import { db } from "@/lib/purchase/server/db";
import type { ActionResult } from "@/lib/purchase/orders/form-schema";

type Find = (id: string) => Promise<{ code: string } | null>;

const READERS: Readonly<Record<string, Find>> = {
  Supplier: (id) => db.purchaseSupplier.findUnique({ where: { id }, select: { code: true } }),
  Item: (id) => db.purchaseItem.findUnique({ where: { id }, select: { code: true } }),
  Address: (id) => db.purchaseAddress.findUnique({ where: { id }, select: { code: true } }),
  Contact: (id) => db.purchaseContact.findUnique({ where: { id }, select: { code: true } }),
  "Payment Terms Template": (id) => db.purchasePaymentTermsTemplate.findUnique({ where: { id }, select: { code: true } }),
  "Payment Term": (id) => db.purchasePaymentTerm.findUnique({ where: { id }, select: { code: true } }),
  "Terms and Conditions": (id) => db.purchaseTermsTemplate.findUnique({ where: { id }, select: { code: true } }),
  "Purchase Taxes and Charges Template": (id) => db.purchaseTaxTemplate.findUnique({ where: { id }, select: { code: true } }),
};

export async function linkCreatedValueAction(doctype: string, id: string): Promise<ActionResult<{ value: string }>> {
  const g = await purchaseGate("view");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  const read = Object.prototype.hasOwnProperty.call(READERS, doctype) ? READERS[doctype] : null;
  if (!read) return { ok: false, error: "Unknown record type." };
  const r = await read(String(id).slice(0, 64));
  return r ? { ok: true, value: { value: r.code } } : { ok: false, error: `${doctype} not found.` };
}
