"use client";

// A stock report's filter bar (Phase II, owner 21-11-2026): the old query reports' row of filters,
// each change re-running the report (the address changes; the page reads it). Links search the
// module's lookup API, as the PO form's do.

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DateInput, Field, LinkInput, TextInput } from "@/components/purchase/form/controls";

export type ReportFilterField =
  | { name: string; label: string; kind: "link"; lookup: string; required?: boolean; params?: Record<string, string> }
  | { name: string; label: string; kind: "date"; required?: boolean }
  | { name: string; label: string; kind: "data" }
  /** A whole number (Stock Ageing's ranges). */
  | { name: string; label: string; kind: "int"; required?: boolean }
  /** A Check: "1" when ticked. */
  | { name: string; label: string; kind: "check" }
  | { name: string; label: string; kind: "select"; options: readonly string[] };

export function ReportFilters({ fields, values }: { fields: readonly ReportFilterField[]; values: Record<string, string | null> }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const set = (name: string, v: string | null) => {
    const next = new URLSearchParams();
    for (const f of fields) {
      const val = f.name === name ? v : values[f.name];
      if (val) next.set(f.name, val);
    }
    start(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  };
  return (
    <div className="po-report-filters grid grid-cols-2 gap-3 border-b border-gray-200 p-3 sm:grid-cols-3 lg:grid-cols-6" aria-busy={pending}>
      {fields.map((f) => (
        <Field key={f.name} label={f.label} required={"required" in f && f.required}>
          {f.kind === "link" ? (
            <LinkInput type={f.lookup} value={values[f.name]} params={f.params} placeholder={f.label} onChange={(v) => set(f.name, v)} />
          ) : f.kind === "date" ? (
            <DateInput value={values[f.name]} onChange={(v) => v && set(f.name, v)} />
          ) : f.kind === "check" ? (
            <input
              type="checkbox"
              className="mt-1.5 h-4 w-4 rounded border-gray-300"
              checked={values[f.name] === "1"}
              aria-label={f.label}
              onChange={(e) => set(f.name, e.target.checked ? "1" : null)}
            />
          ) : f.kind === "select" ? (
            <select
              className="w-full rounded-md border border-gray-200 bg-gray-50 px-2 py-1.5 text-[13px]"
              aria-label={f.label}
              value={values[f.name] ?? f.options[0]}
              onChange={(e) => set(f.name, e.target.value === f.options[0] ? null : e.target.value)}
            >
              {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : f.kind === "int" ? (
            <DataFilter value={values[f.name]} placeholder={f.label} onCommit={(v) => set(f.name, v && /^-?\d+$/.test(v) ? v : null)} />
          ) : (
            <DataFilter value={values[f.name]} placeholder={f.label} onCommit={(v) => set(f.name, v)} />
          )}
        </Field>
      ))}
    </div>
  );
}

/** A Data filter: typed freely, applied when left (as Frappe's filters apply on change). */
function DataFilter({ value, placeholder, onCommit }: { value: string | null; placeholder: string; onCommit: (v: string | null) => void }) {
  const [text, setText] = useState(value ?? "");
  const commit = () => {
    const v = text.trim() || null;
    if (v !== (value ?? null)) onCommit(v);
  };
  return (
    <div onKeyDown={(e) => e.key === "Enter" && commit()}>
      <TextInput value={text} placeholder={placeholder} onChange={setText} onBlur={commit} />
    </div>
  );
}
