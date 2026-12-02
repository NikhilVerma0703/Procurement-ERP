"use client";

// A saved draft receipt's Create › Quality Inspection(s) (transaction.js make_quality_inspection; final audit,
// 30-11-2026): "Select Items for Quality Inspection" — each row still without an inspection, its Accepted
// Quantity and a Sample Size to type (required) — then Create: one inspection opens it, several open the list of
// this receipt's inspections. With no such row: "All items in this document already have a linked Quality
// Inspection."
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { makeQualityInspectionsAction } from "@/app/purchase/stock-tool-actions";
import { NumberInput } from "@/components/purchase/form/controls";
import { rowsNeedingInspection } from "@/lib/purchase/stock/quality-inspection-rules";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";

type Doc = Record<string, unknown>;

export function useQualityInspections(receiptId: string | null, doc: Doc) {
  const [open, setOpen] = useState(false);
  const start = () => {
    if (!rowsNeedingInspection("Purchase Receipt", doc).length) return void toast.message("All items in this document already have a linked Quality Inspection.");
    setOpen(true);
  };
  const dialog = open && receiptId ? <QualityInspectionsDialog receiptId={receiptId} doc={doc} onClose={() => setOpen(false)} /> : null;
  return { start, dialog };
}

function QualityInspectionsDialog({ receiptId, doc, onClose }: { receiptId: string; doc: Doc; onClose: () => void }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [rows, setRows] = useState(() => rowsNeedingInspection("Purchase Receipt", doc));
  const create = () =>
    start(async () => {
      if (rows.some((r) => !(r.sample_size > 0))) return void toast.error("Sample Size is mandatory");
      const r = await makeQualityInspectionsAction(receiptId, rows);
      if (!r.ok) return void toast.error(r.error);
      onClose();
      if (r.value.length === 1) router.push(`${PURCHASE_PATHS.qualityInspections}/${encodeURIComponent(r.value[0].id)}`);
      else router.push(`${PURCHASE_PATHS.qualityInspections}?reference_type=${encodeURIComponent("Purchase Receipt")}&reference_name=${encodeURIComponent(String(doc.name ?? ""))}`);
    });
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-20" role="dialog" aria-modal="true" aria-label="Select Items for Quality Inspection">
      <div className="w-full max-w-3xl rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
          <h2 className="text-base font-semibold text-gray-900">Select Items for Quality Inspection</h2>
          <button type="button" className="text-gray-500 hover:text-gray-800" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="max-h-[60vh] overflow-auto px-4 py-3">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-xs text-gray-500">
                <th className="py-1.5 pr-2">Item Code</th>
                <th className="py-1.5 pr-2">Item Name</th>
                <th className="py-1.5 pr-2 text-right">Accepted Quantity</th>
                <th className="py-1.5 text-right">Sample Size <span className="text-red-600">*</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.docname || i} className="border-b border-gray-100">
                  <td className="py-1.5 pr-2">{r.item_code}</td>
                  <td className="py-1.5 pr-2">{r.item_name}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{r.qty}</td>
                  <td className="w-36 py-1">
                    <NumberInput value={r.sample_size} onChange={(v) => setRows((all) => all.map((x, k) => (k === i ? { ...x, sample_size: Number(v) || 0 } : x)))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex justify-end border-t border-gray-200 px-4 py-3">
          <button type="button" className="po-btn-primary" disabled={busy} onClick={create}>{busy ? "Creating…" : "Create"}</button>
        </div>
      </div>
    </div>
  );
}
