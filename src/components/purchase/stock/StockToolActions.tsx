"use client";

// The Tools card's own buttons on a draft (final audit, 30-11-2026; docs/purchase/16), drawn in the generic form's
// toolbar (doc/DocEditor.tsx):
//   * Landed Cost Voucher — "Get Items From Purchase Receipts" (the form's Button field, landed_cost_voucher.js:
//     "Please enter Purchase Receipt first" without a receipt): the rows from the receipts, the charges shared;
//   * Stock Reconciliation — "Fetch Items from Warehouse" (stock_reconciliation.js get_items): Warehouse, Item Code,
//     Ignore Empty Stock (ticked), Update; the rows replace the table;
//   * Stock Entry — Get Items From › Material Request ("Select Material Request": Purpose, the requests, Get Items)
//     and, once saved, Create › Material Request (stock_entry.js refresh; stock/stock-txn-maps.ts);
//   * Material Request — Get Items From › Product Bundle (buying.js: Product Bundle, Quantity 1, Get Items).
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import {
  landedCostGetItemsAction, materialRequestRowsFromBundleAction, reconciliationFetchItemsAction, requestsForStockEntryAction, stockEntryWithRequestsAction,
} from "@/app/purchase/stock-tool-actions";
import { CheckInput, LinkInput, NumberInput, SelectInput, TextInput } from "@/components/purchase/form/controls";
import { usePopover } from "@/components/purchase/ui/usePopover";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";

type Doc = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();

export function StockToolActions({ doctype, id, dirty, doc, readOnly, onApply }: {
  doctype: string;
  id: string | null;
  dirty: boolean;
  doc: Doc;
  readOnly: boolean;
  onApply: (fn: (d: Doc) => Doc) => void;
}) {
  const [busy, start] = useTransition();
  const [fetching, setFetching] = useState(false);
  if (readOnly || Number(doc.docstatus ?? 0) !== 0) return null;
  if (doctype === "Stock Entry") {
    return (
      <>
        <GetItemsFrom label="Material Request" open={fetching} setOpen={setFetching} />
        {fetching && (
          <RequestsDialog
            busy={busy}
            onClose={() => setFetching(false)}
            onPick={(names) =>
              start(async () => {
                const r = await stockEntryWithRequestsAction(names, doc);
                if (!r.ok) return void toast.error(r.error);
                setFetching(false);
                onApply(() => r.value);
              })
            }
          />
        )}
        {id && !dirty && <CreateMenu entries={[{ label: "Material Request", href: `${PURCHASE_PATHS.materialRequests}/new?from_stock_entry=${encodeURIComponent(id)}` }]} />}
      </>
    );
  }
  if (doctype === "Material Request") {
    return (
      <>
        <GetItemsFrom label="Product Bundle" open={fetching} setOpen={setFetching} />
        {fetching && (
          <BundleDialog
            busy={busy}
            onClose={() => setFetching(false)}
            onPick={(bundle, quantity) =>
              start(async () => {
                const { items: _rows, ...parent } = doc;
                void _rows;
                const r = await materialRequestRowsFromBundleAction(bundle, quantity, parent);
                if (!r.ok) return void toast.error(r.error);
                setFetching(false);
                onApply((d) => {
                  const rows = Array.isArray(d.items) ? (d.items as Doc[]) : [];
                  const kept = rows.length && !str(rows[0].item_code) ? rows.slice(1) : rows;
                  return { ...d, items: [...kept, ...r.value].map((x, i) => ({ ...x, idx: i + 1 })) };
                });
              })
            }
          />
        )}
      </>
    );
  }
  if (doctype === "Landed Cost Voucher") {
    const run = () => {
      const receipts = Array.isArray(doc.purchase_receipts) ? (doc.purchase_receipts as Doc[]) : [];
      if (!receipts.some((r) => str(r.receipt_document))) return void toast.error("Please enter Purchase Receipt first");
      start(async () => {
        const r = await landedCostGetItemsAction(doc);
        if (!r.ok) return void toast.error(r.error);
        onApply((d) => ({ ...d, items: r.value.items, taxes: r.value.taxes, total_taxes_and_charges: r.value.total_taxes_and_charges }));
      });
    };
    return <button type="button" className="po-btn-secondary" disabled={busy} onClick={run}>{busy ? "Getting…" : "Get Items From Purchase Receipts"}</button>;
  }
  if (doctype === "Stock Reconciliation") {
    return (
      <>
        <button type="button" className="po-btn-secondary" disabled={busy} onClick={() => setFetching(true)}>Fetch Items from Warehouse</button>
        {fetching && (
          <FetchItemsDialog
            company={str(doc.company)}
            busy={busy}
            onClose={() => setFetching(false)}
            onUpdate={(v) =>
              start(async () => {
                const r = await reconciliationFetchItemsAction({ ...v, postingDate: str(doc.posting_date), postingTime: str(doc.posting_time), company: str(doc.company) });
                if (!r.ok) return void toast.error(r.error);
                setFetching(false);
                if (!r.value.length) return;
                onApply((d) => ({ ...d, items: r.value }));
              })
            }
          />
        )}
      </>
    );
  }
  return null;
}

function FetchItemsDialog({ company, busy, onClose, onUpdate }: { company: string; busy: boolean; onClose: () => void; onUpdate: (v: { warehouse: string; itemCode: string; ignoreEmptyStock: boolean }) => void }) {
  const [warehouse, setWarehouse] = useState<string | null>(null);
  const [itemCode, setItemCode] = useState<string | null>(null);
  const [ignore, setIgnore] = useState(true);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-24" role="dialog" aria-modal="true" aria-label="Get Items">
      <div className="w-full max-w-md rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
          <h2 className="text-base font-semibold text-gray-900">Get Items</h2>
          <button type="button" className="text-gray-500 hover:text-gray-800" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="space-y-3 px-4 py-4 text-sm">
          <label className="block">
            <span className="mb-1 block text-xs text-gray-600">Warehouse <span className="text-red-600">*</span></span>
            <LinkInput type="warehouse" params={{ company: company || null }} value={warehouse} onChange={setWarehouse} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-gray-600">Item Code</span>
            <LinkInput type="stdItem" params={{ stock: "1" }} value={itemCode} onChange={setItemCode} />
          </label>
          <CheckInput label="Ignore Empty Stock" checked={ignore} onChange={setIgnore} />
        </div>
        <div className="flex justify-end border-t border-gray-200 px-4 py-3">
          <button
            type="button"
            className="po-btn-primary"
            disabled={busy}
            onClick={() => (warehouse ? onUpdate({ warehouse, itemCode: itemCode ?? "", ignoreEmptyStock: ignore }) : void toast.error("Warehouse is mandatory"))}
          >
            {busy ? "Updating…" : "Update"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A "Get Items From ▾" group with one entry. */
function GetItemsFrom({ label, open, setOpen }: { label: string; open: boolean; setOpen: (v: boolean) => void }) {
  const pop = usePopover<HTMLDivElement>();
  return (
    <div ref={pop.ref} className="relative">
      <button type="button" className="po-btn-secondary" aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        Get Items From <ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </button>
      {pop.open && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-48 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          <button type="button" role="menuitem" className="block w-full px-3 py-1.5 text-left text-sm text-gray-700 hover:bg-gray-50" onClick={() => { pop.setOpen(false); setOpen(!open); }}>{label}</button>
        </div>
      )}
    </div>
  );
}

function CreateMenu({ entries }: { entries: { label: string; href: string }[] }) {
  const pop = usePopover<HTMLDivElement>();
  return (
    <div ref={pop.ref} className="relative">
      <button type="button" className="po-btn-secondary" aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        Create <ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </button>
      {pop.open && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-48 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          {entries.map((e) => <Link key={e.label} role="menuitem" href={e.href} className="block px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50" onClick={() => pop.setOpen(false)}>{e.label}</Link>)}
        </div>
      )}
    </div>
  );
}

function Shell({ title, onClose, footer, children }: { title: string; onClose: () => void; footer: ReactNode; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-20" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-2xl rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <button type="button" className="text-gray-500 hover:text-gray-800" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="max-h-[60vh] overflow-auto px-4 py-3 text-sm">{children}</div>
        <div className="flex justify-end border-t border-gray-200 px-4 py-3">{footer}</div>
      </div>
    </div>
  );
}

/** map_current_doc's "Select Material Request": Purpose (Material Transfer), a search, the requests ticked. */
function RequestsDialog({ busy, onClose, onPick }: { busy: boolean; onClose: () => void; onPick: (names: string[]) => void }) {
  const [purpose, setPurpose] = useState("Material Transfer");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<{ name: string; scheduleDate: string; status: string; title: string }[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [loading, load] = useTransition();
  const search = (p = purpose, text = q) =>
    load(async () => {
      const r = await requestsForStockEntryAction(p, text);
      if (!r.ok) return void toast.error(r.error);
      setRows(r.value);
      setPicked([]);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => search(), []);
  return (
    <Shell
      title="Select Material Request"
      onClose={onClose}
      footer={<button type="button" className="po-btn-primary" disabled={busy || !picked.length} onClick={() => onPick(picked)}>{busy ? "Getting…" : "Get Items"}</button>}
    >
      <div className="mb-3 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs text-gray-600">Purpose <span className="text-red-600">*</span></span>
          <SelectInput value={purpose} options={["Material Transfer", "Material Issue", "Customer Provided"]} onChange={(v) => { const p = v ?? "Material Transfer"; setPurpose(p); search(p); }} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-gray-600">Search</span>
          <TextInput value={q} onChange={setQ} onBlur={() => search()} />
        </label>
      </div>
      {loading && <p className="text-gray-500">Loading…</p>}
      {rows && !rows.length && !loading && <p className="text-gray-500">No Material Request found.</p>}
      {rows?.map((r) => (
        <label key={r.name} className="flex items-center gap-3 border-b border-gray-100 py-1.5">
          <input type="checkbox" checked={picked.includes(r.name)} onChange={(e) => setPicked((all) => (e.target.checked ? [...all, r.name] : all.filter((x) => x !== r.name)))} />
          <span className="font-medium text-gray-900">{r.name}</span>
          <span className="text-gray-500">{r.title}</span>
          <span className="ml-auto text-gray-500">{r.scheduleDate}</span>
          <span className="text-xs text-gray-500">{r.status}</span>
        </label>
      ))}
    </Shell>
  );
}

/** "Get Items from Product Bundle": Product Bundle (required), Quantity (1). */
function BundleDialog({ busy, onClose, onPick }: { busy: boolean; onClose: () => void; onPick: (bundle: string, quantity: number) => void }) {
  const [bundle, setBundle] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  return (
    <Shell
      title="Get Items from Product Bundle"
      onClose={onClose}
      footer={<button type="button" className="po-btn-primary" disabled={busy} onClick={() => (bundle ? onPick(bundle, quantity) : void toast.error("Product Bundle is mandatory"))}>{busy ? "Getting…" : "Get Items"}</button>}
    >
      <div className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs text-gray-600">Product Bundle <span className="text-red-600">*</span></span>
          <LinkInput type="productBundle" value={bundle} onChange={setBundle} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-gray-600">Quantity <span className="text-red-600">*</span></span>
          <NumberInput value={quantity} onChange={setQuantity} />
        </label>
      </div>
    </Shell>
  );
}
