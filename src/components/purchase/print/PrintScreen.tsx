"use client";

// The print view, as the old site's (Frappe 14 /app/print/<DocType>/<name>, read 26-11-2026; owner:
// "Along with the Print option, provide these two options … Full Page … Refresh Page"):
//
//   * on the right of the heading: Full Page (the printed page alone, in a new tab), Refresh (draw it
//     again from the record as it is now), the form's icon (back to the record), ⋯ (Full Page, PDF,
//     Refresh) and Print;
//   * on the left: Print Format (the DocType's formats, its default first), Language (English: the old
//     site printed in English), Letter Head (Logo, its only one) and Print Settings' three options —
//     Compact Item Print, Print UOM after Quantity, Print taxes with zero amount (off, as they were);
//     the options and the letter head change only Frappe's Standard format, as on the old site;
//   * the printed page on Frappe's grey background.
//
// Print prints the page alone (the browser's dialog also saves it as a PDF). PDF downloads the server's
// PDF where the record has one (the PO sheets), else opens the same print dialog.
//
// Loading (owner, 04-12-2026: "the print page frequently fails to load … I have to refresh multiple times"):
//   * the frame is put in the page once the page runs, not in the server's HTML: a frame that finished loading
//     before the page came alive never told it so — its height was never measured and Print did not know it was
//     there;
//   * each load asks for the page afresh (a stamp in the address), so nothing on the way hands back an older copy
//     of the PO;
//   * a load that comes back empty, or has not come back after 20 seconds, is asked once more by itself, then
//     says so with a Retry;
//   * Print pressed while the page is still on its way prints it once it is in.
//
// The PO sheets (owner, 04-12-2026: the POs are printed, signed by the MD, scanned and sent, so "Use the PDF
// sheet"): in the formats the server has a sheet for (sheetFormats), the view shows that very PDF — the one the
// list's Print downloads and the emails attach — and Print prints it, so paper, download and email are one
// sheet. It is fetched afresh each time (no-store), checked to be a PDF, and shown from memory; a refusal
// (a cancelled PO) is said in place of the sheet. A browser that will not print a framed PDF (Firefox) gets the
// sheet in its own tab to print from there. The other formats (Standard and the seven HTML-only ones) print as
// before.
import Link from "next/link";
import { FileText, Loader2, Maximize2, MoreHorizontal, Printer, RefreshCw } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/purchase/cn";
import { usePopover } from "../ui/usePopover";

export interface PrintScreenProps {
  /** The page that draws the record in a format (an HTML page of this app). */
  pageBase: string;
  formats: readonly string[];
  initial: string;
  /** The record's own page. */
  formHref: string;
  /** The server's PDF of the record in a format, where there is one. */
  pdfBase?: string | null;
  /** The formats the server has a PDF for (all of them when absent). */
  pdfFormats?: readonly string[];
  /** The formats shown and printed as the server's PDF (see the head of this file). */
  sheetFormats?: readonly string[];
  /** The heading: crumbs and the record's name. */
  crumbs: readonly string[];
  title: string;
}

const OPTIONS = [
  ["compact_item_print", "Compact Item Print"],
  ["print_uom_after_quantity", "Print UOM after Quantity"],
  ["print_taxes_with_zero_amount", "Print taxes with zero amount"],
] as const;

const withQuery = (base: string, q: Record<string, string>) => `${base}${base.includes("?") ? "&" : "?"}${new URLSearchParams(q)}`;

/** How long a load may take before it is asked again. */
const LOAD_TIMEOUT_MS = 20_000;

type FrameState = "loading" | "ready" | "failed";

export function PrintScreen(p: PrintScreenProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [format, setFormat] = useState(p.initial);
  const [letterhead, setLetterhead] = useState("Logo");
  const [opts, setOpts] = useState<Record<string, boolean>>({});
  const [version, setVersion] = useState(0);
  const [height, setHeight] = useState<number | null>(null);
  // 0 until the page runs: the frame is drawn from then on (see the head of this file).
  const [stamp, setStamp] = useState(0);
  const [state, setState] = useState<FrameState>("loading");
  // Why it failed, when the server said so (a refusal of the sheet).
  const [failure, setFailure] = useState<string | null>(null);
  // The sheet, fetched and held in memory (an object URL), in the sheet formats.
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const retried = useRef(false);
  const printWhenReady = useRef(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const menu = usePopover<HTMLDivElement>();

  const query = useMemo(() => {
    const q: Record<string, string> = { format, letterhead };
    for (const [k] of OPTIONS) if (opts[k]) q[k] = "1";
    return q;
  }, [format, letterhead, opts]);
  const pageHref = withQuery(p.pageBase, query);
  const sheetHref = p.pdfBase && p.sheetFormats?.includes(format) ? withQuery(p.pdfBase, { format }) : null;
  const frameSrc = sheetHref ? sheetUrl : stamp ? withQuery(pageHref, { _: String(stamp) }) : null;

  // A new format or option earns a new automatic retry (a manual Refresh or Retry too: retry(false)).
  useEffect(() => {
    retried.current = false;
  }, [pageHref]);
  // A new format, option or Refresh: load afresh.
  useEffect(() => {
    setStamp(Date.now());
    setState("loading");
    setFailure(null);
    setHeight(null);
  }, [pageHref, version]);

  const retry = useCallback((auto: boolean) => {
    retried.current = auto;
    setVersion((v) => v + 1);
  }, []);

  // The sheet formats: fetch the PDF afresh and show it from memory.
  useEffect(() => {
    if (!sheetHref || !stamp) return;
    const ctl = new AbortController();
    let url: string | null = null;
    setSheetUrl(null);
    void (async () => {
      try {
        const res = await fetch(withQuery(sheetHref, { _: String(stamp) }), { cache: "no-store", signal: ctl.signal });
        if (res.ok && res.headers.get("content-type")?.startsWith("application/pdf")) {
          const blob = await res.blob();
          if (!blob.size) throw new Error("An empty PDF");
          url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
          setSheetUrl(url);
          return;
        }
        // The server's refusal page (a title and a message): said as it came, not asked again.
        const page = new DOMParser().parseFromString(await res.text(), "text/html");
        setFailure(page.querySelector("p")?.textContent?.trim() || page.body.textContent?.trim() || `The server answered ${res.status}.`);
        setState("failed");
      } catch {
        if (ctl.signal.aborted) return;
        if (!retried.current) retry(true);
        else setState("failed");
      }
    })();
    return () => {
      ctl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [sheetHref, stamp, retry]);

  const doPrint = useCallback(() => {
    const w = frame.current?.contentWindow;
    if (!w) return;
    try {
      w.focus();
      w.print();
    } catch {
      // A browser that keeps a framed PDF to itself (Firefox): the sheet in its own tab, printed from there.
      if (sheetUrl) {
        window.open(sheetUrl, "_blank");
        toast("The PDF opened in a new tab. Print it from there.");
      }
    }
  }, [sheetUrl]);

  // Not back in time: ask once more, then say so.
  useEffect(() => {
    if (state !== "loading" || !stamp) return;
    const timer = window.setTimeout(() => {
      if (!retried.current) retry(true);
      else setState("failed");
    }, LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [state, stamp, retry]);

  const onLoad = () => {
    // The sheet: in once its frame has loaded it (the PDF viewer's page is not ours to look into).
    if (sheetHref) {
      if (!sheetUrl) return;
      setState("ready");
      if (printWhenReady.current) {
        printWhenReady.current = false;
        doPrint();
      }
      return;
    }
    const d = frame.current?.contentDocument;
    // The empty document a frame starts with is not the print.
    if (!d || d.URL === "about:blank") return;
    // A page with nothing in it (a dropped connection, a server that answered nothing) is not the print either.
    // A refusal ("Not allowed to print cancelled documents") has text, and is shown as it came.
    if (!d.body || !d.body.textContent?.trim()) {
      if (!retried.current) retry(true);
      else setState("failed");
      return;
    }
    setHeight(d.documentElement.scrollHeight + 4);
    setState("ready");
    if (printWhenReady.current) {
      printWhenReady.current = false;
      doPrint();
    }
  };

  const choose = (f: string) => {
    setFormat(f);
    // The address keeps the choice: a reload or a shared link opens the same format.
    router.replace(`${pathname}?${new URLSearchParams({ format: f })}`, { scroll: false });
  };
  const fullPage = () => window.open(sheetHref ?? pageHref, "_blank", "noopener");
  const refresh = () => retry(false);
  const print = () => {
    if (state === "ready") return doPrint();
    if (state === "failed") return void toast.error(failure ?? "The print did not load. Press Retry, then Print.");
    printWhenReady.current = true;
    toast("The print is still loading. It will print as soon as it is in.");
  };
  const pdf = () => {
    if (p.pdfBase && (!p.pdfFormats || p.pdfFormats.includes(format))) window.location.href = withQuery(p.pdfBase, { format, download: "1" });
    else print();
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="mb-1 text-sm text-gray-500">
            {p.crumbs.join(" › ")}
          </nav>
          <h1 className="truncate text-2xl font-bold tracking-tight text-pacific-dark">{p.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className="po-btn-secondary" onClick={fullPage}>
            <Maximize2 className="h-4 w-4" aria-hidden /> Full Page
          </button>
          <button type="button" className="po-btn-secondary" onClick={refresh}>
            <RefreshCw className="h-4 w-4" aria-hidden /> Refresh
          </button>
          <Link href={p.formHref} className="po-btn-secondary px-2" title="Form" aria-label="Form">
            <FileText className="h-4 w-4" aria-hidden />
          </Link>
          <div ref={menu.ref} className="relative">
            <button type="button" className="po-btn-secondary px-2" title="Menu" aria-label="Menu" aria-haspopup="menu" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
              <MoreHorizontal className="h-4 w-4" aria-hidden />
            </button>
            {menu.open && (
              <div role="menu" className="absolute right-0 top-full z-30 mt-1 min-w-[160px] rounded-md border border-gray-200 bg-white py-1 shadow-lg">
                {(
                  [
                    ["Full Page", fullPage],
                    ["PDF", pdf],
                    ["Refresh", refresh],
                  ] as const
                ).map(([label, run]) => (
                  <button
                    key={label}
                    type="button"
                    role="menuitem"
                    className="block w-full px-3 py-1.5 text-left text-[13px] text-gray-800 hover:bg-gray-50"
                    onClick={() => {
                      menu.setOpen(false);
                      run();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button type="button" className="po-btn-primary" onClick={print}>
            <Printer className="h-4 w-4" aria-hidden /> Print
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[200px_minmax(0,1fr)]">
        <aside className="space-y-3 print:hidden">
          <label className="block">
            <span className="sr-only">Print Format</span>
            <select className="w-full rounded-md border border-gray-300 bg-gray-50 px-2 py-1.5 text-[13px] text-gray-900" value={format} onChange={(e) => choose(e.target.value)} aria-label="Print Format">
              {p.formats.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <select className="w-full rounded-md border border-gray-300 bg-gray-50 px-2 py-1.5 text-[13px] text-gray-900" value="en" aria-label="Language" onChange={() => undefined}>
            <option value="en">English</option>
          </select>
          <select className="w-full rounded-md border border-gray-300 bg-gray-50 px-2 py-1.5 text-[13px] text-gray-900" value={letterhead} aria-label="Select Letterhead" onChange={(e) => setLetterhead(e.target.value)}>
            <option value="Logo">Logo</option>
            <option value="">No Letterhead</option>
          </select>
          {OPTIONS.map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-[12px] text-gray-700">
              <input type="checkbox" className="h-3.5 w-3.5 rounded border-gray-300" checked={!!opts[key]} onChange={(e) => setOpts((o) => ({ ...o, [key]: e.target.checked }))} />
              {label}
            </label>
          ))}
        </aside>
        <div className={cn("relative rounded-card bg-[#d1d8dd]")} style={{ minHeight: "78vh" }}>
          {frameSrc && (
            <iframe
              ref={frame}
              key={frameSrc}
              src={frameSrc}
              title={`${p.title} print`}
              className="w-full rounded-card border-0"
              style={{ height: sheetHref ? "85vh" : height ? `${height}px` : "78vh" }}
              onLoad={onLoad}
            />
          )}
          {state === "loading" && (
            <div className="pointer-events-none absolute inset-x-0 top-6 flex justify-center print:hidden" role="status">
              <span className="inline-flex items-center gap-2 rounded-md bg-white/90 px-3 py-1.5 text-[13px] text-gray-700 shadow-sm">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading the print…
              </span>
            </div>
          )}
          {state === "failed" && (
            <div className="absolute inset-x-0 top-6 flex justify-center print:hidden" role="alert">
              <div className="flex items-center gap-3 rounded-md bg-white px-4 py-3 text-[13px] text-gray-800 shadow">
                {failure ?? "The print did not load."}
                <button type="button" className="po-btn-primary" onClick={() => retry(false)}>
                  <RefreshCw className="h-4 w-4" aria-hidden /> Retry
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
