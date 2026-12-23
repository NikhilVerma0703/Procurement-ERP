// GET /api/purchase/cron/gsheet: the PO Tracking Register's 2-minute sync, for a scheduler (docs/17; owner, 18-12-2026:
// "every 5 minutes"; 23-12-2026: "every 2-3 minutes"). A PO saved in the ERP reaches the Google Sheet within seconds on its own (gsheet/trigger); this run
// catches whatever that missed. While no PO has changed it reads one row and renews the "last synced" line only.
//
// NO SESSION, so no purchaseGate: it asks for CRON_SECRET (`Authorization: Bearer <CRON_SECRET>`, as Vercel sends it, or
// x-cron-secret) and refuses everything while that is not set. On this computer `npm run gsheet:sync -- --watch` does the
// same work without it.
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { syncRegister } from "@/lib/purchase/gsheet/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const same = (a: string | null, b: string) => timingSafeEqual(createHash("sha256").update(a ?? "").digest(), createHash("sha256").update(b).digest());

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return same(req.headers.get("x-cron-secret"), secret) || same(req.headers.get("authorization"), `Bearer ${secret}`);
}

export async function GET(req: Request) {
  if (!authorised(req)) {
    return NextResponse.json({ error: process.env.CRON_SECRET ? "Unauthorized" : "CRON_SECRET is not configured" }, { status: 401 });
  }
  const { ok, skipped, unchanged, queued, counts, ms, error } = await syncRegister("Every 2 minutes", { onlyIfChanged: true, changedOnly: true });
  // A failed sync answers 500, so the scheduler's log shows it; a register that is not connected is not a failure.
  return NextResponse.json({ ok, skipped, unchanged, queued, counts, ms, error }, { status: ok || skipped ? 200 : 500 });
}
