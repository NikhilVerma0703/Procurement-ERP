"use client";

// A draft receipt's own buttons beside Save / Submit (purchase_receipt.js refresh, Frappe's form menu; final audit,
// 30-11-2026, docs/purchase/16):
//   Get Items From ▾  Purchase Order ("Please Select a Supplier" first; the supplier's submitted POs, not Closed or
//                     On Hold, under 99.99 % received — their lines still to receive added to the rows). Not on a
//                     return. Purchase Invoice is not held in this module;
//   ⋯                 on a saved draft: Print (Print Settings allowed drafts), Duplicate, Copy to Clipboard, Reload,
//                     Delete ("Permanently delete …?"), New Purchase Receipt.
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { deleteReceiptAction, ordersForReceiptAction, receiptWithOrdersAction } from "@/app/purchase/stock-tool-actions";
import { ConfirmDialog } from "@/components/purchase/form/Grid";
import { TextInput } from "@/components/purchase/form/controls";
import { PURCHASE_PATHS, receiptPrintPath } from "@/lib/purchase/routes";
import { usePopover } from "../ui/usePopover";

type Doc = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();

export function ReceiptDraftTools({ id, doc, onApply }: { id: string | null; doc: Doc; onApply: (next: Doc) => void }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [picking, setPicking] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const getFrom = usePopover<HTMLDivElement>();
  const menu = usePopover<HTMLDivElement>();
  const isReturn = Number(doc.is_return ?? 0) === 1;
  const item = (label: string, run: () => void) => (
    <button key={label} type="button" role="menuitem" className="block w-full px-3 py-1.5 text-left text-sm text-gray-700 hover:bg-gray-50" onClick={() => { menu.setOpen(false); run(); }}>{label}</button>
  );
  return (
    <>
      {!isReturn && (
        <div ref={getFrom.ref} className="relative">
          <button type="button" className="po-btn-secondary px-3 py-1.5 text-[13px]" aria-haspopup="menu" aria-expanded={getFrom.open} onClick={() => getFrom.setOpen(!getFrom.open)}>
            Get Items From <ChevronDown className="h-3.5 w-3.5" aria-hidden />
          </button>
          {getFrom.open && (
            <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-48 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
              <button
                type="button"
                role="menuitem"
                className="block w-full px-3 py-1.5 text-left text-sm text-gray-700 hover:bg-gray-50"
                onClick={() => {
                  getFrom.setOpen(false);
                  if (!str(doc.supplier)) return void toast.error("Please Select a Supplier");
                  setPicking(true);
                }}
              >
                Purchase Order
              </button>
            </div>
          )}
        </div>
      )}
      {id && (
        <div ref={menu.ref} className="relative">
          <button type="button" className="po-btn-secondary px-2 py-1.5" aria-label="Menu" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </button>
          {menu.open && (
            <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-56 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
              {item("Print", () => router.push(receiptPrintPath(id)))}
              {item("Duplicate", () => router.push(`${PURCHASE_PATHS.receipts}/new?duplicate=${encodeURIComponent(id)}`))}
              {item("Copy to Clipboard", () => void navigator.clipboard?.writeText(JSON.stringify({ ...doc, doctype: "Purchase Receipt" }, null, 1)).then(() => toast.success("Copied to clipboard.")))}
              {item("Reload", () => router.refresh())}
              {item("Delete", () => setConfirm(true))}
              {item("New Purchase Receipt", () => router.push(`${PURCHASE_PATHS.receipts}/new`))}
            </div>
          )}
        </div>
      )}
      {picking && (
        <OrdersDialog
          supplier={str(doc.supplier)}
          company={str(doc.company)}
          busy={busy}
          onClose={() => setPicking(false)}
          onPick={(names) =>
            start(async () => {
              const r = await receiptWithOrdersAction(names, doc);
              if (!r.ok) return void toast.error(r.error);
              setPicking(false);
              onApply(r.value);
            })
          }
        />
      )}
      {confirm && id && (
        <ConfirmDialog
          message={`Permanently delete ${str(doc.name)}?`}
          busy={busy}
          onNo={() => setConfirm(false)}
          onYes={() => {
            setConfirm(false);
            start(async () => {
              const r = await deleteReceiptAction(id);
              if (!r.ok) return void toast.error(r.error);
              toast.success("Deleted");
              router.push(PURCHASE_PATHS.receipts);
            });
          }}
        />
      )}
    </>
  );
}

/** map_current_doc's "Select Purchase Order": the supplier's POs, a search, ticked ones → Get Items. */
function OrdersDialog({ supplier, company, busy, onClose, onPick }: { supplier: string; company: string; busy: boolean; onClose: () => void; onPick: (names: string[]) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<{ name: string; date: string; status: string; grandTotal: number }[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [loading, load] = useTransition();
  const search = (text = q) =>
    load(async () => {
      const r = await ordersForReceiptAction(supplier, company, text);
      if (!r.ok) return void toast.error(r.error);
      setRows(r.value);
      setPicked([]);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => search(), []);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-20" role="dialog" aria-modal="true" aria-label="Select Purchase Order">
      <div className="w-full max-w-2xl rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
          <h2 className="text-base font-semibold text-gray-900">Select Purchase Order</h2>
          <button type="button" className="text-gray-500 hover:text-gray-800" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="max-h-[60vh] overflow-auto px-4 py-3 text-sm">
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <div><span className="mb-1 block text-xs text-gray-600">Supplier</span><span className="text-gray-900">{supplier}</span></div>
            <label className="block"><span className="mb-1 block text-xs text-gray-600">Search</span><TextInput value={q} onChange={setQ} onBlur={() => search()} /></label>
          </div>
          {loading && <p className="text-gray-500">Loading…</p>}
          {rows && !rows.length && !loading && <p className="text-gray-500">No Purchase Order found.</p>}
          {rows?.map((r) => (
            <label key={r.name} className="flex items-center gap-3 border-b border-gray-100 py-1.5">
              <input type="checkbox" checked={picked.includes(r.name)} onChange={(e) => setPicked((all) => (e.target.checked ? [...all, r.name] : all.filter((x) => x !== r.name)))} />
              <span className="font-medium text-gray-900">{r.name}</span>
              <span className="ml-auto text-gray-500">{r.date}</span>
              <span className="w-28 text-right tabular-nums text-gray-700">{r.grandTotal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </label>
          ))}
        </div>
        <div className="flex justify-end border-t border-gray-200 px-4 py-3">
          <button type="button" className="po-btn-primary" disabled={busy || !picked.length} onClick={() => onPick(picked)}>{busy ? "Getting…" : "Get Items"}</button>
        </div>
      </div>
    </div>
  );
}
