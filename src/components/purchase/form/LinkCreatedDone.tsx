"use client";

// What a create page opened from a link field's "+ Create a new …" shows after the new record's
// first save (lib/purchase/link-create.ts): the record is handed back to the waiting field, and the
// tab says whether it was taken there ("<value> created and selected in the form you came from"),
// with "Close this tab" and a link to the record.
import Link from "next/link";
import { useEffect, useState } from "react";
import { handBackLinkCreated, handBackWords } from "@/lib/purchase/link-create";

export function LinkCreatedDone({ token, doctype, value, recordHref }: { token: string; doctype: string; value: string; recordHref: string }) {
  const [state, setState] = useState<"waiting" | "taken" | "refused" | "nobody">("waiting");
  const [stillOpen, setStillOpen] = useState(false);
  useEffect(() => {
    let live = true;
    void handBackLinkCreated({ token, doctype, value }).then((r) => live && setState(r));
    return () => {
      live = false;
    };
  }, [token, doctype, value]);
  return (
    <section className="po-card mx-auto mt-8 max-w-xl px-6 py-8 text-center" role="status" aria-live="polite">
      <p className="text-[15px] font-medium text-gray-900">{handBackWords(value, state)}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          className="po-btn-primary"
          onClick={() => {
            window.close();
            // A tab the user opened by hand may not be closed by the page.
            setTimeout(() => setStillOpen(true), 300);
          }}
        >
          Close this tab
        </button>
        <Link href={recordHref} className="po-btn-secondary">Open {doctype} {value}</Link>
      </div>
      {stillOpen && <p className="mt-3 text-[12px] text-gray-500">The browser kept this tab open: close it from its tab bar.</p>}
    </section>
  );
}
