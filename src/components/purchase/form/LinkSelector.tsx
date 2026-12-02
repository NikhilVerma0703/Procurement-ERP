"use client";

// A link field's "Advanced Search" (Frappe 14.101.1 form/link_selector.js): a dialog "Select
// <DocType>" with a "Beginning with" box ("You can use wildcard %"), Search, the results as rows of
// the name and what the search shows beside it, 20 at a time with More, and, when nothing matched,
// "No Results" with "Create a new <DocType>" for a user who may make one. Choosing a name sets the
// field as picking it from the list does. It searches with the field's own filters (its set_query),
// through the same lookup as the list.
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/purchase/cn";
import { createLabel, lookupQuery } from "@/lib/purchase/link-create";
import { PURCHASE_API_PATHS } from "@/lib/purchase/routes";
import { inputClass, type LookupRow } from "./controls";

const PAGE = 20;

export function LinkSelector({ type, doctype, params, initial, canCreate, onPick, onCreate, onClose }: {
  type: string;
  doctype: string;
  params?: Record<string, string | null | undefined>;
  initial: string;
  canCreate: boolean;
  onPick: (value: string) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  const [txt, setTxt] = useState(initial);
  const [rows, setRows] = useState<LookupRow[] | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const paramKey = JSON.stringify(params ?? {});

  const search = useCallback(async (q: string) => {
    setBusy(true);
    try {
      // "%" is Frappe's wildcard; the search here already finds the text anywhere in the name.
      const res = await fetch(`${PURCHASE_API_PATHS.lookup}?${lookupQuery(type, q.replace(/%/g, " ").trim(), paramKey, true)}`);
      const body = (await res.json()) as { results?: LookupRow[] };
      setRows(body.results ?? []);
      setShown(PAGE);
    } catch {
      setRows([]);
    } finally {
      setBusy(false);
    }
  }, [type, paramKey]);

  useEffect(() => {
    void search(initial);
    field.current?.focus();
  }, [initial, search]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/30 p-4 pt-20" role="dialog" aria-modal="true" aria-label={`Select ${doctype}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="purchase-root w-full max-w-xl rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3">
          <h2 className="text-[15px] font-semibold text-gray-900">Select {doctype}</h2>
          <button type="button" className="text-xl leading-none text-gray-400 hover:text-gray-700" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="px-5 py-4">
          <label className="mb-1 block text-xs text-gray-600" htmlFor="po-link-selector-txt">Beginning with</label>
          <input
            id="po-link-selector-txt"
            ref={field}
            className={inputClass}
            value={txt}
            onChange={(e) => setTxt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void search(txt);
              }
            }}
          />
          <p className="mt-1 text-[11px] text-gray-500">You can use wildcard %</p>
          <div className="mt-3 max-h-80 overflow-auto">
            {rows === null && busy && (
              <div className="flex items-center gap-2 py-2 text-xs text-gray-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching…</div>
            )}
            {rows !== null && rows.length === 0 && (
              <div className="py-3 text-[13px]">
                <p className="text-gray-500">No Results</p>
                {canCreate && (
                  <button type="button" className="po-btn-secondary mt-3" onClick={onCreate}>{createLabel(doctype)}</button>
                )}
              </div>
            )}
            {(rows ?? []).slice(0, shown).map((r) => (
              <div key={r.value} className="grid grid-cols-3 gap-3 border-b border-gray-100 py-1.5 text-[13px] last:border-b-0">
                <button type="button" className="truncate text-left font-semibold text-blue-700 hover:underline" onClick={() => onPick(r.value)}>{r.value}</button>
                <span className="col-span-2 truncate text-gray-500">{r.description}</span>
              </div>
            ))}
          </div>
          {rows !== null && rows.length > shown && (
            <button type="button" className="po-btn-secondary mt-3" onClick={() => setShown((n) => n + PAGE)}>More</button>
          )}
        </div>
        <div className="flex justify-end border-t border-gray-100 px-5 py-3">
          <button type="button" className={cn("po-btn-primary")} disabled={busy} onClick={() => void search(txt)}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
            Search
          </button>
        </div>
      </div>
    </div>
  );
}
