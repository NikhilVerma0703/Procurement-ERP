"use client";

// A Stock list's bulk Actions as Frappe 14.101's list view had them (list_view.js get_actions_menu_items, bulk_operations.js;
// final audit, 30-11-2026):
//   Edit    — "Bulk Edit": a Field (the DocType's editable value fields, by label) and a Value, then Update; each
//             ticked record saved through its own rules (a submitted one refuses, as Frappe's save did);
//   Print   — the ticked records in Standard format, one after another (download_multi_pdf; here the browser's
//             print dialog over api/purchase/doc-print-multi);
//   Submit  — "Submit {n} documents?": each draft submitted through its own Submit;
//   Cancel  — "Cancel {n} documents?": each submitted record cancelled through its own Cancel.
// Refusals are listed by record; what went through stays.
import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { bulkDocAction } from "@/app/purchase/stock-tool-actions";
import { CheckInput, DateInput, LinkInput, NumberInput, SelectInput, TextInput } from "@/components/purchase/form/controls";

export type BulkMode = "edit" | "print" | "submit" | "cancel";
export interface BulkField {
  fieldname: string;
  label: string;
  fieldtype: string;
  options?: string;
  lookup?: string | null;
}
export interface BulkSpec {
  key: string;
  editFields: BulkField[];
  submittable: boolean;
  printBase: string | null;
}

const NUMBER = new Set(["Int", "Float", "Currency", "Percent", "Rating"]);

export function DocBulkDialog({ spec, mode, chosen, onClose, onDone }: {
  spec: BulkSpec;
  mode: BulkMode;
  chosen: { id: string; name: string }[];
  onClose: () => void;
  onDone: (failed: string[]) => void;
}) {
  const [busy, start] = useTransition();
  const [field, setField] = useState<string | null>(spec.editFields[0]?.fieldname ?? null);
  const [value, setValue] = useState<unknown>("");
  const f = spec.editFields.find((x) => x.fieldname === field);
  const run = (op: "edit" | "submit" | "cancel") =>
    start(async () => {
      const r = await bulkDocAction(spec.key, chosen.map((c) => c.id), op, op === "edit" ? { field: field ?? "", value } : undefined);
      if (!r.ok) return void toast.error(r.error);
      if (r.value.done.length) toast.success(`${r.value.done.length} ${r.value.done.length === 1 ? "record" : "records"} updated`);
      onDone(r.value.failed.map((x) => x.error));
    });
  if (mode === "print") {
    const href = `${spec.printBase}?ids=${encodeURIComponent(chosen.map((c) => c.id).join(","))}`;
    return (
      <Shell title="Print Documents" onClose={onClose} footer={<a className="po-btn-primary" href={href} target="_blank" rel="noopener" onClick={onClose}>Print</a>}>
        <p className="text-gray-700">{chosen.length} {chosen.length === 1 ? "document" : "documents"} in the Standard format, each from a new page.</p>
      </Shell>
    );
  }
  if (mode === "submit" || mode === "cancel") {
    const verb = mode === "submit" ? "Submit" : "Cancel";
    return (
      <Shell title={`${verb} documents`} onClose={onClose} footer={<button type="button" className="po-btn-primary" disabled={busy} onClick={() => run(mode)}>{busy ? "Working…" : "Yes"}</button>}>
        <p className="text-gray-700">{`${verb} ${chosen.length} documents?`}</p>
      </Shell>
    );
  }
  return (
    <Shell title="Bulk Edit" onClose={onClose} footer={<button type="button" className="po-btn-primary" disabled={busy || !field} onClick={() => run("edit")}>{busy ? "Updating…" : "Update"}</button>}>
      <div className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs text-gray-600">Field</span>
          <SelectInput
            value={f?.label ?? null}
            options={spec.editFields.map((x) => x.label)}
            onChange={(v) => { setField(spec.editFields.find((x) => x.label === v)?.fieldname ?? null); setValue(""); }}
          />
        </label>
        {f && (
          <label className="block">
            <span className="mb-1 block text-xs text-gray-600">Value</span>
            {f.fieldtype === "Check" ? (
              <CheckInput label={f.label} checked={Boolean(value)} onChange={(v) => setValue(v ? 1 : 0)} />
            ) : f.fieldtype === "Select" ? (
              <SelectInput value={String(value ?? "")} options={(f.options ?? "").split("\n").filter(Boolean)} blank onChange={(v) => setValue(v ?? "")} />
            ) : f.fieldtype === "Date" ? (
              <DateInput value={String(value ?? "") || null} onChange={(v) => setValue(v ?? "")} />
            ) : NUMBER.has(f.fieldtype) ? (
              <NumberInput value={Number(value) || 0} onChange={setValue} />
            ) : f.fieldtype === "Link" && f.lookup ? (
              <LinkInput type={f.lookup} value={String(value ?? "") || null} onChange={(v) => setValue(v ?? "")} />
            ) : (
              <TextInput value={String(value ?? "")} onChange={setValue} />
            )}
          </label>
        )}
        <p className="text-xs text-gray-500">{chosen.length} {chosen.length === 1 ? "record" : "records"} will be updated.</p>
      </div>
    </Shell>
  );
}

function Shell({ title, onClose, footer, children }: { title: string; onClose: () => void; footer: ReactNode; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-24" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-md rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <button type="button" className="text-gray-500 hover:text-gray-800" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="px-4 py-4 text-sm">{children}</div>
        <div className="flex justify-end border-t border-gray-200 px-4 py-3">{footer}</div>
      </div>
    </div>
  );
}
