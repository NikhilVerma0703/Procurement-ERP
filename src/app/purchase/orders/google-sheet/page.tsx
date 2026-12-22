import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { SheetSyncPanel, type RunView } from "@/components/purchase/gsheet/SheetSyncPanel";
import { mayOpenPoRegister } from "@/lib/purchase/access";
import { REGISTER_ACCOUNT, googleConfigured } from "@/lib/purchase/gsheet/google";
import { istStamp, readRegisterState } from "@/lib/purchase/gsheet/sync";
import { PURCHASE_REFUSED, purchasePageGate } from "@/lib/purchase/server/page";

// The PO Tracking Register in Google Sheets: is it connected, where is it, when did it last
// sync, and Sync Now (owner, 18-12-2026; docs/17). Not a screen of the old site: reached from
// the Purchase Order list's ··· menu, by the Procurement Manager and admins alone.

export const metadata: Metadata = { title: "Google Sheet Register" };
export const dynamic = "force-dynamic";

export default async function GoogleSheetRegisterPage() {
  const gate = await purchasePageGate("view");
  if (!mayOpenPoRegister(gate.user)) redirect(PURCHASE_REFUSED);
  const [conf, state] = await Promise.all([googleConfigured(), readRegisterState()]);
  const upToDate = [state.lastOkAt, state.checkedAt].filter((t): t is string => !!t).sort().at(-1);
  const runs: RunView[] = state.runs.map((r) => ({
    at: istStamp(new Date(r.at)),
    reason: r.reason,
    ok: r.ok,
    seconds: Math.round(r.ms / 100) / 10,
    counts: r.counts ?? null,
    error: r.error ?? null,
  }));
  return (
    <>
      <PageHeader crumbs={["Buying", "Purchase Order"]} title="Google Sheet Register" />
      <SheetSyncPanel
        connected={conf.client && conf.token}
        hasClient={conf.client}
        account={conf.account ?? state.account}
        expectedAccount={REGISTER_ACCOUNT}
        sheetUrl={state.spreadsheetUrl}
        upToDateAt={upToDate ? istStamp(new Date(upToDate)) : null}
        liveCopy={state.source === "snapshot"}
        runs={runs}
      />
    </>
  );
}
