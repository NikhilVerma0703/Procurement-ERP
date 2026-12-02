"use client";

// A submitted receipt's button groups and ⋯, as the old form had them (purchase_receipt.js refresh, Frappe's
// form menu; read 26-11-2026; owner 30-11-2026: "replicate the complete detail page"):
//   View ▾     Stock Ledger (Accounting Ledger, Asset and Asset Movement are not held here);
//   Status ▾   Close, or Re-open once closed;
//   Create ▾   Purchase Return (owner, 30-11-2026: built though never used on the old site) and Make Stock
//              Entry (not on a closed receipt). Purchase Invoice, Retention Stock Entry and Subscription are not
//              offered: no item keeps retention samples, and invoices and subscriptions are accounts this
//              module does not keep;
//   ⋯          the groups again ("View > Stock Ledger" …), Print, Copy to Clipboard, Reload, New Purchase Receipt.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { setReceiptStatusAction } from "@/app/purchase/receipts/actions";
import { usePopover } from "../ui/usePopover";

type Entry = { label: string; href?: string; run?: () => void };

function Group({ label, entries }: { label: string; entries: Entry[] }) {
  const pop = usePopover<HTMLDivElement>();
  if (!entries.length) return null;
  return (
    <div ref={pop.ref} className="relative">
      <button type="button" className="po-btn-secondary" aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        {label} <ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </button>
      {pop.open && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-48 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          {entries.map((e) =>
            e.href ? (
              <Link key={e.label} role="menuitem" href={e.href} className="block px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50" onClick={() => pop.setOpen(false)}>{e.label}</Link>
            ) : (
              <button key={e.label} type="button" role="menuitem" className="block w-full px-3 py-1.5 text-left text-sm text-gray-700 hover:bg-gray-50" onClick={() => { pop.setOpen(false); e.run?.(); }}>{e.label}</button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function ReceiptMenus({ id, status, modified, ledgerHref, stockEntryHref, returnHref, printHref, newHref, canWrite, doc }: {
  id: string;
  status: string;
  modified: string;
  ledgerHref: string;
  stockEntryHref: string;
  /** Create › Purchase Return (absent on a return, or once all is returned). */
  returnHref: string | null;
  printHref: string;
  newHref: string;
  canWrite: boolean;
  doc: Record<string, unknown>;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const menu = usePopover<HTMLDivElement>();
  const closed = status === "Closed";
  const setStatus = (s: "Closed" | "Reopen") =>
    start(async () => {
      const r = await setReceiptStatusAction({ id, modified, status: s });
      if (!r.ok) return void toast.error(r.error);
      toast.success(s === "Closed" ? "Closed" : `Status set to ${r.value.status}`);
      router.refresh();
    });
  const view: Entry[] = [{ label: "Stock Ledger", href: ledgerHref }];
  const statusEntries: Entry[] = canWrite ? [closed ? { label: "Re-open", run: () => setStatus("Reopen") } : { label: "Close", run: () => setStatus("Closed") }] : [];
  const create: Entry[] = canWrite && !closed ? [...(returnHref ? [{ label: "Purchase Return", href: returnHref }] : []), { label: "Make Stock Entry", href: stockEntryHref }] : [];
  const copy = () => void navigator.clipboard?.writeText(JSON.stringify({ ...doc, doctype: "Purchase Receipt" }, null, 1)).then(() => toast.success("Copied to clipboard."));
  const item = (label: string, run: () => void) => (
    <button key={label} type="button" role="menuitem" className="block w-full px-3 py-1.5 text-left text-sm text-gray-700 hover:bg-gray-50" onClick={() => { menu.setOpen(false); run(); }}>{label}</button>
  );
  return (
    <div className="flex items-center gap-1.5" aria-busy={busy}>
      <Group label="View" entries={view} />
      <Group label="Status" entries={statusEntries} />
      <Group label="Create" entries={create} />
      <div ref={menu.ref} className="relative">
        <button type="button" className="po-btn-secondary px-2" aria-label="Menu" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
          <MoreHorizontal className="h-4 w-4" aria-hidden />
        </button>
        {menu.open && (
          <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-56 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
            {[...view.map((e) => ({ ...e, label: `View > ${e.label}` })), ...statusEntries.map((e) => ({ ...e, label: `Status > ${e.label}` })), ...create.map((e) => ({ ...e, label: `Create > ${e.label}` }))].map((e) =>
              item(e.label, () => (e.href ? router.push(e.href) : e.run?.())),
            )}
            {item("Print", () => router.push(printHref))}
            {canWrite && item("Duplicate", () => router.push(`${newHref}?duplicate=${encodeURIComponent(id)}`))}
            {item("Copy to Clipboard", copy)}
            {item("Reload", () => router.refresh())}
            {canWrite && item("New Purchase Receipt", () => router.push(newHref))}
          </div>
        )}
      </div>
    </div>
  );
}
