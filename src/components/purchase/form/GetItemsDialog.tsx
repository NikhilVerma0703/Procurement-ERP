"use client";

// The PO form's Get Items From › Material Request (purchase_order.js add_from_mappers, ERPNext 14.92; the final Buying
// audit, 30-11-2026), as Frappe's MultiSelectDialog drew it: "Select Material Requests", a search box, the submitted
// Purchase requests still to order (Required By, Status), each with a tick; "Select Items" switches to their rows
// (Item Code, Qty, Ordered Qty) for picking rows instead (allow_child_item_selection). "Get Items" maps them into the
// form (lib/purchase/orders/form-load.ts requestRowsForOrder), replacing the one empty row a new PO starts with.

import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { pickableRequestsAction } from "@/app/purchase/orders/get-items-actions";
import type { PickableRequest } from "@/lib/purchase/orders/request-picker";
import { CHECKBOX } from "../list/selection";

const dmy = (d: string | null) => (d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : "");

export function GetItemsDialog({ company, onClose, onGet }: {
  company: string;
  onClose: () => void;
  /** The picked requests, each with its picked rows (null: all its open rows). */
  onGet: (picked: { name: string; rowNames: string[] | null }[]) => Promise<boolean>;
}) {
  const [search, setSearch] = useState("");
  const [list, setList] = useState<PickableRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [byItems, setByItems] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (q: string) => {
    const r = await pickableRequestsAction(company, q || null);
    if (!r.ok) return setError(r.error);
    setError(null);
    setList(r.value);
  }, [company]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(search), 250);
    return () => window.clearTimeout(t);
  }, [search, load]);

  // Switching between requests and their rows starts the picking afresh, as the old dialog did.
  useEffect(() => setPicked(new Set()), [byItems]);

  const rows = useMemo(() => (list ?? []).flatMap((m) => m.rows.map((r) => ({ ...r, request: m.name }))), [list]);
  const toggle = (k: string) => setPicked((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });

  const get = async () => {
    const out: { name: string; rowNames: string[] | null }[] = [];
    if (byItems) {
      const by = new Map<string, string[]>();
      for (const r of rows) if (picked.has(r.name)) by.set(r.request, [...(by.get(r.request) ?? []), r.name]);
      for (const [name, rowNames] of by) out.push({ name, rowNames });
    } else for (const m of list ?? []) if (picked.has(m.name)) out.push({ name: m.name, rowNames: null });
    if (!out.length) return setError("Select at least one Material Request");
    setBusy(true);
    try {
      if (await onGet(out)) onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 pt-16" role="dialog" aria-modal="true" aria-label="Select Material Requests" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-3xl rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3">
          <h2 className="text-[15px] font-semibold text-gray-900">Select Material Requests</h2>
          <button type="button" className="text-gray-500 hover:text-gray-800" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-5 py-3">
          <input className="w-64 rounded-md border border-gray-200 bg-gray-50 px-2 py-1.5 text-[13px]" placeholder="Search" aria-label="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="inline-flex items-center gap-2 text-[13px] text-gray-700">
            <input type="checkbox" className={CHECKBOX} checked={byItems} onChange={(e) => setByItems(e.target.checked)} />
            Select Items
          </label>
        </div>
        <div className="max-h-[55vh] overflow-y-auto px-5 py-2">
          {list === null && !error ? (
            <p className="py-6 text-center text-[13px] text-gray-500"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" />Loading…</p>
          ) : (list ?? []).length === 0 ? (
            <p className="py-6 text-center text-[13px] text-gray-500">No Material Request to order.</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="text-left text-[12px] text-gray-500">
                {byItems ? (
                  <tr><th className="w-8" /><th className="py-1.5">Material Request</th><th>Item Code</th><th className="text-right">Qty</th><th className="text-right">Ordered Qty</th></tr>
                ) : (
                  <tr><th className="w-8" /><th className="py-1.5">Material Request</th><th>Required By</th><th>Status</th><th className="text-right">Rows to order</th></tr>
                )}
              </thead>
              <tbody>
                {byItems
                  ? rows.map((r) => (
                      <tr key={r.name} className="border-t border-gray-100">
                        <td><input type="checkbox" className={CHECKBOX} aria-label={`${r.request} ${r.itemCode}`} checked={picked.has(r.name)} onChange={() => toggle(r.name)} /></td>
                        <td className="py-1.5">{r.request}</td>
                        <td title={r.itemName ?? undefined}>{r.itemCode}</td>
                        <td className="text-right tabular-nums">{r.qty} {r.uom}</td>
                        <td className="text-right tabular-nums">{r.orderedQty}</td>
                      </tr>
                    ))
                  : (list ?? []).map((m) => (
                      <tr key={m.name} className="border-t border-gray-100">
                        <td><input type="checkbox" className={CHECKBOX} aria-label={m.name} checked={picked.has(m.name)} onChange={() => toggle(m.name)} /></td>
                        <td className="py-1.5">{m.name}<span className="ml-2 text-[12px] text-gray-500">{dmy(m.transactionDate)}</span></td>
                        <td>{dmy(m.scheduleDate)}</td>
                        <td>{m.status}</td>
                        <td className="text-right tabular-nums">{m.rows.length}</td>
                      </tr>
                    ))}
              </tbody>
            </table>
          )}
          {error && <p className="py-2 text-[13px] text-red-700">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-gray-100 px-5 py-3">
          <button type="button" className="po-btn-primary" disabled={busy || picked.size === 0} onClick={() => void get()}>
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Get Items
          </button>
        </div>
      </div>
    </div>
  );
}
