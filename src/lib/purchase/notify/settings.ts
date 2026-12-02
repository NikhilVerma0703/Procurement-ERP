// The notifications' settings: each rule's switch and what each old role stands for here, kept in
// purchase_settings under "notifications" (scripts/0184). Read on every save that could send one, written
// by the admin screen (/purchase/notifications) alone. No row, or no table yet: every rule OFF.
// Server only.
import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "../server/db";
import { EMPTY_SETTINGS, parseSettings, type NotifySettings } from "./engine";

export const NOTIFY_SETTINGS_KEY = "notifications";

export async function readNotifySettings(): Promise<NotifySettings> {
  try {
    const row = await db.purchaseSetting.findUnique({ where: { key: NOTIFY_SETTINGS_KEY }, select: { value: true } });
    return row ? parseSettings(row.value) : EMPTY_SETTINGS;
  } catch {
    // scripts/0184 not run yet: nothing is switched on.
    return EMPTY_SETTINGS;
  }
}

/** Who last changed them, and when (the admin screen's footer). */
export async function readNotifySettingsStamp(): Promise<{ by: string | null; at: Date } | null> {
  try {
    const row = await db.purchaseSetting.findUnique({ where: { key: NOTIFY_SETTINGS_KEY }, select: { updatedBy: true, updatedAt: true } });
    return row ? { by: row.updatedBy, at: row.updatedAt } : null;
  } catch {
    return null;
  }
}

export async function writeNotifySettings(settings: NotifySettings, by: string): Promise<void> {
  const value = parseSettings(settings) as unknown as Prisma.InputJsonValue;
  await db.purchaseSetting.upsert({
    where: { key: NOTIFY_SETTINGS_KEY },
    create: { key: NOTIFY_SETTINGS_KEY, value, updatedBy: by },
    update: { value, updatedBy: by },
  });
}
