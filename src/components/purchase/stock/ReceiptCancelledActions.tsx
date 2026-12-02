"use client";

// A cancelled receipt's buttons (Frappe's form on docstatus 2; final audit, 30-11-2026): Amend (a new receipt from
// it, saved as "<name>-1"), and ⋯ › Duplicate, Copy to Clipboard, Reload, Delete ("Permanently delete …?"),
// New Purchase Receipt. A cancelled receipt does not print (Print Settings).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { deleteReceiptAction } from "@/app/purchase/stock-tool-actions";
import { ConfirmDialog } from "@/components/purchase/form/Grid";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";
import { usePopover } from "../ui/usePopover";

export function ReceiptCancelledActions({ id, number, amended, canWrite, doc }: { id: string; number: string; amended: boolean; canWrite: boolean; doc: Record<string, unknown> }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const menu = usePopover<HTMLDivElement>();
  const item = (label: string, run: () => void) => (
    <button key={label} type="button" role="menuitem" className="block w-full px-3 py-1.5 text-left text-sm text-gray-700 hover:bg-gray-50" onClick={() => { menu.setOpen(false); run(); }}>{label}</button>
  );
  return (
    <div className="flex items-center gap-1.5" aria-busy={busy}>
      <div ref={menu.ref} className="relative">
        <button type="button" className="po-btn-secondary px-2" aria-label="Menu" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
          <MoreHorizontal className="h-4 w-4" aria-hidden />
        </button>
        {menu.open && (
          <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-56 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
            {canWrite && item("Duplicate", () => router.push(`${PURCHASE_PATHS.receipts}/new?duplicate=${encodeURIComponent(id)}`))}
            {item("Copy to Clipboard", () => void navigator.clipboard?.writeText(JSON.stringify({ ...doc, doctype: "Purchase Receipt" }, null, 1)).then(() => toast.success("Copied to clipboard.")))}
            {item("Reload", () => router.refresh())}
            {canWrite && item("Delete", () => setConfirm(true))}
            {canWrite && item("New Purchase Receipt", () => router.push(`${PURCHASE_PATHS.receipts}/new`))}
          </div>
        )}
      </div>
      {canWrite && !amended && <Link href={`${PURCHASE_PATHS.receipts}/new?amend=${encodeURIComponent(id)}`} className="po-btn-primary">Amend</Link>}
      {confirm && (
        <ConfirmDialog
          message={`Permanently delete ${number}?`}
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
    </div>
  );
}
