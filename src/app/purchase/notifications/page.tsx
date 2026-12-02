import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { NotificationsAdmin, type SentRow } from "@/components/purchase/notifications/NotificationsAdmin";
import { OLD_ROLES } from "@/lib/purchase/notify/rules";
import { readNotifySettings, readNotifySettingsStamp } from "@/lib/purchase/notify/settings";
import { moduleLogins } from "@/lib/purchase/server/logins";
import { db } from "@/lib/purchase/server/db";
import { PURCHASE_REFUSED, purchasePageGate } from "@/lib/purchase/server/page";

// The old site's e-mail notifications (owner, 30-11-2026; docs/purchase/16-notifications.md): the sixteen
// rules with their switches, the old roles' addresses here, and the latest sendings. An ERP admin's page.

export const metadata: Metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const gate = await purchasePageGate("view");
  if (gate.tier !== "ADMIN") redirect(PURCHASE_REFUSED);

  let ready = true;
  try {
    await db.purchaseSetting.count();
  } catch {
    ready = false; // scripts/0184 not run here
  }
  const [settings, stamp, logins, holders, recent] = await Promise.all([
    readNotifySettings(),
    readNotifySettingsStamp(),
    moduleLogins(),
    db.purchaseUser.findMany({ where: { enabled: true }, select: { email: true, roles: true }, orderBy: { email: "asc" } }),
    ready
      ? db.purchaseNotificationLog
          .findMany({ where: { status: { not: "Seen" } }, orderBy: { at: "desc" }, take: 30 })
          .catch(() => [] as never[])
      : Promise.resolve([]),
  ]);
  const oldHolders: Record<string, string[]> = {};
  for (const role of OLD_ROLES) {
    const list = holders.filter((u) => u.roles.includes(role) && !/^(administrator|guest|admin@example\.com|guest@example\.com)$/i.test(u.email)).map((u) => u.email);
    if (list.length) oldHolders[role] = list;
  }
  const sent: SentRow[] = recent.map((r) => ({ at: r.at.toISOString(), rule: r.rule, doctype: r.doctype, docName: r.docName, status: r.status, recipients: r.recipients, error: r.error }));
  return (
    <>
      <PageHeader crumbs={["Procurement ERP", "Settings"]} title="Notifications" />
      <NotificationsAdmin
        rules={settings.rules}
        roles={settings.roles}
        logins={logins.map((l) => ({ email: l.email, name: l.name ?? l.email, role: String(l.role) }))}
        oldHolders={oldHolders}
        recent={sent}
        stamp={stamp ? { by: stamp.by, at: stamp.at.toISOString() } : null}
        ready={ready}
      />
    </>
  );
}
