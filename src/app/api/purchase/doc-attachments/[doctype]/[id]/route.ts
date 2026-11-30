// Attach a file to a Stock or master record (its form sidebar's "Attach File"; owner, 30-11-2026): POST
// multipart form data, "file" and "is_private", as the PO's own route takes them. The record's own gate
// (its list's area) and the attach permission, then lib/purchase/orders/attachments.ts. Answers JSON.
import { NextResponse, type NextRequest } from "next/server";
import { purchaseCan } from "@/lib/purchase/access";
import { docNames } from "@/lib/purchase/doc/list-data";
import { GATE_ENTRY_SCREEN, RECEIPT_SCREEN, screenBySegment } from "@/lib/purchase/doc/screens";
import { addRecordAttachment, ATTACHMENT_TOO_BIG, MAX_ATTACHMENT_BYTES } from "@/lib/purchase/orders/attachments";
import { FORM_OVERHEAD_BYTES } from "@/lib/purchase/orders/attachment-limit";
import { purchaseGate, purchaseRefusal } from "@/lib/purchase/server/gate";
import { purchaseWrite } from "@/lib/purchase/server/write";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const answer = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest, { params }: { params: Promise<{ doctype: string; id: string }> }) {
  const { doctype, id: raw } = await params;
  const s = screenBySegment(doctype) ?? [GATE_ENTRY_SCREEN, RECEIPT_SCREEN].find((x) => x.path === `/purchase/${doctype}`);
  if (!s) return answer(404, { ok: false, error: "Not found" });
  const g = await purchaseGate(s.gate ?? "stock");
  if (!g.ok || !g.user) return answer(g.status, { ok: false, error: g.status === 401 ? purchaseRefusal(g) : "You are not permitted to do this." });
  if (!purchaseCan(g.user, "attach")) return answer(403, { ok: false, error: "You are not permitted to do this." });
  const user = g.user;
  const id = decodeURIComponent(raw);
  const name = (await docNames(s, [id])).get(id);
  if (!name) return answer(404, { ok: false, error: `${s.doctype} not found` });
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_ATTACHMENT_BYTES + FORM_OVERHEAD_BYTES) return answer(413, { ok: false, error: ATTACHMENT_TOO_BIG });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return answer(400, { ok: false, error: "No file was sent." });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return answer(400, { ok: false, error: "No file was sent." });
  if (file.size > MAX_ATTACHMENT_BYTES) return answer(413, { ok: false, error: ATTACHMENT_TOO_BIG });
  const bytes = Buffer.from(await file.arrayBuffer());
  const w = await purchaseWrite(user, () => addRecordAttachment(user, { doctype: s.doctype, id, name }, { name: file.name, bytes, isPrivate: form.get("is_private") !== "0" }));
  if (!w.done) return answer(403, { ok: false, error: w.refusal });
  return answer(w.value.ok ? 200 : 400, w.value as Record<string, unknown>);
}
