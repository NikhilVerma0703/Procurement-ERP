// The module's logins as a list (no session: the sign-in is server/current-user.ts).
//
// STANDALONE: the app's own purchase_logins. AT THE MERGE: the ERP's users whose role
// (or alternate role) opens the module, as the Main ERP reads them since 30-11-2026
// (db.user, access.ts purchaseTierOf). A seam: nothing else in the module lists logins.
import "server-only";
import { db } from "./db";

/**
 * The module's logins (the people a record is assigned to, the notifications' recipients), with their tier.
 * STANDALONE: purchase_logins. AT THE MERGE: the ERP's users whose role (or alternate role) opens the module
 * (access.ts purchaseTierOf), as the Main ERP reads them since 30-11-2026.
 */
export async function moduleLogins(where: { active: boolean } = { active: true }): Promise<{ email: string; name: string; role: string }[]> {
  const rows = await db.purchaseLogin.findMany({ where: { active: where.active }, select: { email: true, name: true, role: true }, orderBy: [{ name: "asc" }, { email: "asc" }] });
  return rows.map((l) => ({ email: l.email.toLowerCase(), name: l.name || l.email, role: String(l.role) }));
}
