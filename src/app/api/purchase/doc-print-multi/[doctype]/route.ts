// GET /api/purchase/doc-print-multi/<list segment>?ids=a,b,c: the list's Actions › Print (Frappe's bulk printing,
// download_multi_pdf; final audit, 30-11-2026) — the ticked records printed in Frappe's Standard format, one after
// another, each from a new page, in the browser's print dialog (as the single print view prints). Values are
// printed unescaped as Frappe printed them, so the page runs no script and loads nothing from elsewhere.
import { type NextRequest } from "next/server";
import { screenBySegment } from "@/lib/purchase/doc/screens";
import { refusalPage } from "@/lib/purchase/pdf/refusal";
import { docPrint } from "@/lib/purchase/print/doc-print";
import { purchaseGate, purchaseRefusal } from "@/lib/purchase/server/gate";

export const dynamic = "force-dynamic";

const MAX = 100;

export async function GET(req: NextRequest, { params }: { params: Promise<{ doctype: string }> }) {
  const { doctype } = await params;
  const s = screenBySegment(doctype);
  if (!s) return refusalPage(404, "Not Found", "Page not found");
  const g = await purchaseGate(s.gate ?? "stock");
  if (!g.ok) return refusalPage(g.status, "Not Permitted", purchaseRefusal(g));
  const q = req.nextUrl.searchParams;
  const ids = (q.get("ids") ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, MAX);
  if (!ids.length) return refusalPage(400, "Nothing to print", "Select the records to print.");
  let head = "";
  const bodies: string[] = [];
  for (const id of ids) {
    const p = await docPrint(s, id, { localImages: true, letterhead: q.get("letterhead") ?? "Logo", compactItemPrint: false, printUomAfterQuantity: false, printTaxesWithZeroAmount: false });
    if (!p.ok) continue;
    if (!head) head = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(p.html)?.[1] ?? "";
    bodies.push(/<body[^>]*>([\s\S]*?)<\/body>/i.exec(p.html)?.[1] ?? p.html);
  }
  if (!bodies.length) return refusalPage(404, "Not Found", "None of the selected records could be printed.");
  const html = `<!DOCTYPE html><html><head>${head}<style>.po-multi-break{page-break-after:always;break-after:page}</style></head><body>${bodies
    .map((b, i) => `<div class="${i < bodies.length - 1 ? "po-multi-break" : ""}">${b}</div>`)
    .join("")}</body></html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
      "X-Frame-Options": "SAMEORIGIN",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
