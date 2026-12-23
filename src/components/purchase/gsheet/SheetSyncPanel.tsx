"use client";

// The Google Sheet Register page's body: connection, the sheet's link, the last runs and
// Sync Now (owner, 18-12-2026; docs/17). One-way: nothing here reads the sheet back.
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ExternalLink, Loader2, RefreshCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { syncNowAction } from "@/app/purchase/orders/google-sheet/actions";
import { REGISTER_LOGIN } from "@/lib/purchase/gsheet/numbers";

export interface RunView {
  at: string;
  reason: string;
  ok: boolean;
  seconds: number;
  counts: { erpOrders: number; added: number; updatedRows: number; cellsChanged: number; removed?: number } | null;
  error: string | null;
}

export function SheetSyncPanel(p: {
  connected: boolean;
  hasClient: boolean;
  account: string | null;
  expectedAccount: string;
  sheetUrl: string | null;
  /** The last sync, or the last look that found nothing to do. */
  upToDateAt: string | null;
  /** The sheet is filled from a copy of the live ERP's POs, not from this ERP (the local trial). */
  liveCopy: boolean;
  runs: RunView[];
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const last = p.runs[0] ?? null;

  const syncNow = () =>
    start(async () => {
      const r = await syncNowAction();
      if (!r.ok) toast.error(r.error);
      else if (r.value.queued) toast.success("A sync was already running; it runs once more to include this.");
      else toast.success(`Synced ${r.value.erpOrders.toLocaleString("en-IN")} POs in ${(r.value.ms / 1000).toFixed(1)} s: ${r.value.added} added, ${r.value.updatedRows} updated.`);
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <section className="po-card space-y-3 p-5 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          {p.connected ? <CheckCircle2 className="h-5 w-5 text-green-600" aria-hidden /> : <XCircle className="h-5 w-5 text-red-600" aria-hidden />}
          <span className="font-medium text-gray-900">
            {p.connected ? `Connected to Google as ${p.account ?? "(account unknown)"}` : "Not connected to Google"}
          </span>
          <div className="ml-auto flex gap-2">
            {p.sheetUrl && (
              <a href={p.sheetUrl} target="_blank" rel="noreferrer" className="po-btn-secondary inline-flex items-center gap-1.5">
                <ExternalLink className="h-4 w-4" aria-hidden /> Open Google Sheet
              </a>
            )}
            {p.connected && (
              <button type="button" className="po-btn-primary inline-flex items-center gap-1.5" onClick={syncNow} disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
                {busy ? "Syncing…" : "Sync Now"}
              </button>
            )}
          </div>
        </div>
        {!p.connected && (
          <ol className="list-decimal space-y-1 pl-5 text-gray-700">
            {!p.hasClient && (
              <li>
                Download the OAuth client JSON from Google Cloud (Clients › Desktop app) and put it in the project&apos;s{" "}
                <code className="rounded bg-gray-100 px-1">data\google</code> folder, under its own name (client_secret_….json) or as oauth-client.json.
              </li>
            )}
            <li>
              Run <code className="rounded bg-gray-100 px-1">npm run gsheet:connect</code> and sign in as {p.expectedAccount}.
            </li>
            <li>Come back here and press Sync Now: the first sync makes the sheet and fills it.</li>
          </ol>
        )}
        {p.connected && p.account && p.account !== p.expectedAccount && (
          <p className="text-amber-700">The register is meant to live in the Drive of {p.expectedAccount}.</p>
        )}
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-gray-700 sm:grid-cols-[180px_1fr]">
          <dt className="text-gray-500">Last synced</dt>
          <dd>{p.upToDateAt ?? "Never"}</dd>
          <dt className="text-gray-500">Purchase orders in it</dt>
          <dd>Every active PO up to 23-12-2026. From then on, only the POs made with the login {REGISTER_LOGIN}. The latest PO is S. No. 1.</dd>
          <dt className="text-gray-500">How it stays up to date</dt>
          {p.liveCopy ? (
            <dd>
              This trial sheet holds a copy of the live ERP&apos;s POs. A PO changed on this computer does not reach it; the automatic updates start when the feature
              is on the live ERP.
            </dd>
          ) : (
            <dd>Seconds after a PO is saved, approved, rejected, cancelled or received here; every 2 minutes (npm run gsheet:sync -- --watch); and Sync Now.</dd>
          )}
          <dt className="text-gray-500">Direction</dt>
          <dd>One-way: ERP → sheet. Every cell can be edited in the sheet: the edit stays there and never changes the ERP, and that cell is no longer updated from it.</dd>
        </dl>
        {last && !last.ok && (
          <p className="rounded-md border border-red-200 bg-red-50 p-3 text-red-800">
            Last sync failed ({last.at}): {last.error}
          </p>
        )}
      </section>

      {p.runs.length > 0 && (
        <section className="po-card overflow-x-auto p-0 text-sm">
          <table className="w-full">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-2">When</th>
                <th className="px-4 py-2">Why</th>
                <th className="px-4 py-2">Result</th>
                <th className="px-4 py-2 text-right">POs</th>
                <th className="px-4 py-2 text-right">Added</th>
                <th className="px-4 py-2 text-right">Updated</th>
                <th className="px-4 py-2 text-right">Taken out</th>
                <th className="px-4 py-2 text-right">Time</th>
              </tr>
            </thead>
            <tbody>
              {p.runs.map((r, i) => (
                <tr key={i} className="border-t border-gray-100 align-top">
                  <td className="whitespace-nowrap px-4 py-2">{r.at}</td>
                  <td className="px-4 py-2 text-gray-600">{r.reason}</td>
                  <td className="px-4 py-2">{r.ok ? <span className="text-green-700">OK</span> : <span className="text-red-700">{r.error}</span>}</td>
                  <td className="px-4 py-2 text-right">{r.counts?.erpOrders.toLocaleString("en-IN") ?? ""}</td>
                  <td className="px-4 py-2 text-right">{r.counts?.added ?? ""}</td>
                  <td className="px-4 py-2 text-right">{r.counts?.updatedRows ?? ""}</td>
                  <td className="px-4 py-2 text-right">{r.counts?.removed ?? ""}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right">{r.seconds} s</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
