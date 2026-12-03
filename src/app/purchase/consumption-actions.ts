"use server";

// Stock Consumption's server actions (owner, 03-12-2026; lib/purchase/stock/consumption.ts). Each starts with
// purchaseGate("stock") — consumption is the store's, as every Stock transaction — and the save writes only through
// purchaseWrite() and the generic save of a Stock Entry (doc/doc-save.ts), so it is validated, valued and posted to
// the stock ledger as one typed on the Stock Entry form (CLAUDE.md, seams and server authority).

import { revalidatePath } from "next/cache";
import { saveDoc } from "@/lib/purchase/doc/doc-save";
import { DOC_SCREENS } from "@/lib/purchase/doc/screens";
import type { ActionResult } from "@/lib/purchase/orders/form-schema";
import { notifyAfter } from "@/lib/purchase/notify/dispatch";
import { docRecordPath, PURCHASE_PATHS } from "@/lib/purchase/routes";
import { purchaseGate, purchaseRefusal } from "@/lib/purchase/server/gate";
import { purchaseWrite } from "@/lib/purchase/server/write";
import { companyOfWarehouse, consumptionSchema, consumptionStockEntry, itemAvailability } from "@/lib/purchase/stock/consumption";

/** An item's name, unit and what the warehouse holds now (the form's line, as an item or warehouse is picked). */
export async function consumptionItemAction(itemCode: string, warehouse: string): Promise<ActionResult<{ itemName: string; stockUom: string; available: number }>> {
  const g = await purchaseGate("stock");
  if (!g.ok) return { ok: false, error: purchaseRefusal(g) };
  const a = await itemAvailability(String(itemCode ?? "").trim().slice(0, 140), String(warehouse ?? "").trim().slice(0, 140));
  return a ? { ok: true, value: a } : { ok: false, error: `Could not find Item ${itemCode}` };
}

/** Save a consumption: a Material Issue Stock Entry, submitted, the stock taken out at once. */
export async function saveConsumptionAction(input: unknown): Promise<ActionResult<{ id: string; name: string; href: string }>> {
  const g = await purchaseGate("stock");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  const user = g.user;
  const parsed = consumptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Please check the entry." };
  const v = parsed.data;
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  if (v.postingDate > today) return { ok: false, error: "Posting Date cannot be a future date." };
  const company = await companyOfWarehouse(v.warehouse);
  if (!company) return { ok: false, error: `Warehouse ${v.warehouse} is not a usable warehouse (not found, a group, or disabled).` };
  const screen = DOC_SCREENS.find((s) => s.key === "stockEntries");
  if (!screen) return { ok: false, error: "The Stock Entry screen is missing." };
  const w = await purchaseWrite(user, () => saveDoc(user, screen, { id: null, doc: consumptionStockEntry(v, company), modified: null, submit: true }));
  if (!w.done) return { ok: false, error: w.refusal };
  if (!w.value.ok) return { ok: false, error: w.value.error };
  const { id, name } = w.value.value;
  revalidatePath(PURCHASE_PATHS.stockConsumption);
  revalidatePath(PURCHASE_PATHS.stockEntries);
  notifyAfter(screen.doctype, id, { isNew: true, submitted: true }, user.email);
  return { ok: true, value: { id, name, href: docRecordPath(PURCHASE_PATHS.stockEntries, id) } };
}
