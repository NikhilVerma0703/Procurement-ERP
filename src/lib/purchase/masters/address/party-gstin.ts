// An address's GSTIN given to its party, as India Compliance's Address on_update did. Kept apart from the
// address's server module so its rule can be tested with a fake transaction. Server only.
import "server-only";
import type { Prisma } from "@prisma/client";
import type { ResolvedLink } from "../parties";

type Tx = Prisma.TransactionClient;

export const PARTY_GSTIN_UPDATED = "Party GSTIN is updated based on Address";

/**
 * India Compliance's update_party_gstin_and_gst_category (Address on_update): an address whose GSTIN
 * was just set or changed gives it, its GST Category and its PAN to each linked supplier that is still
 * Unregistered, unless the supplier's PAN is another one. True when a supplier was updated.
 */
export async function updatePartyGstin(tx: Tx, previous: string | null, a: { gstin: string | null; gstCategory: string | null }, links: ResolvedLink[], by: string): Promise<boolean> {
  if (!a.gstin || a.gstin === previous) return false;
  const pan = a.gstin.slice(2, 12);
  let updated = false;
  for (const l of links) {
    if (l.linkDoctype !== "Supplier" || !l.supplierId) continue;
    const s = await tx.purchaseSupplier.findUnique({ where: { id: l.supplierId }, select: { gstCategory: true, pan: true } });
    if (!s || s.gstCategory !== "Unregistered") continue;
    if (s.pan && s.pan !== pan) continue;
    await tx.purchaseSupplier.update({ where: { id: l.supplierId }, data: { gstin: a.gstin, gstCategory: a.gstCategory, pan, updatedBy: by } });
    updated = true;
  }
  return updated;
}
