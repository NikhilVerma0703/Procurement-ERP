"use server";

// The notifications admin screen's one write (docs/purchase/16-notifications.md): each rule's switch and
// what each old role stands for here. An ERP admin only (the Purchase tier ADMIN); through purchaseWrite()
// like every Purchase write (CLAUDE.md, seams), so a View-as gets the module's refusal.
import { revalidatePath } from "next/cache";
import { addressList, parseSettings } from "@/lib/purchase/notify/engine";
import { NOTIFY_RULES, OLD_ROLES } from "@/lib/purchase/notify/rules";
import { writeNotifySettings } from "@/lib/purchase/notify/settings";
import type { ActionResult } from "@/lib/purchase/orders/form-schema";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";
import { purchaseGate, purchaseRefusal } from "@/lib/purchase/server/gate";
import { purchaseWrite } from "@/lib/purchase/server/write";

export interface NotificationSettingsInput {
  /** rule key → on. */
  rules: Record<string, boolean>;
  /** old role → the addresses typed (any separator). */
  roles: Record<string, string>;
}

export async function saveNotificationSettingsAction(input: NotificationSettingsInput): Promise<ActionResult<{ saved: true }>> {
  const g = await purchaseGate("view");
  if (!g.ok || !g.user) return { ok: false, error: purchaseRefusal(g) };
  if (g.tier !== "ADMIN") return { ok: false, error: "Only an ERP admin may change the notifications." };
  const user = g.user;

  const rulesIn = input && typeof input.rules === "object" && input.rules ? input.rules : {};
  const rolesIn = input && typeof input.roles === "object" && input.roles ? input.roles : {};
  const fieldErrors: Record<string, string> = {};
  const roles: Record<string, string[]> = {};
  for (const role of OLD_ROLES) {
    const { ok, bad } = addressList(String(rolesIn[role] ?? "").slice(0, 10_000));
    if (bad.length) fieldErrors[role] = `Not an email address: ${bad.slice(0, 3).join(", ")}${bad.length > 3 ? " …" : ""}`;
    if (ok.length) roles[role] = ok;
  }
  if (Object.keys(fieldErrors).length) return { ok: false, error: "Some addresses are not valid.", fieldErrors };
  const settings = parseSettings({ rules: Object.fromEntries(NOTIFY_RULES.map((r) => [r.key, rulesIn[r.key] === true])), roles });

  const w = await purchaseWrite(user, async () => {
    await writeNotifySettings(settings, user.email);
    return { ok: true as const, value: { saved: true as const } };
  });
  if (!w.done) return { ok: false, error: w.refusal };
  revalidatePath(PURCHASE_PATHS.notifications);
  return w.value;
}
