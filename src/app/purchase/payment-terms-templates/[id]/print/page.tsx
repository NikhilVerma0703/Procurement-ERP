import type { Metadata } from "next";
import DocPrintPage, { generateMetadata as docPrintMetadata } from "../../../[doctype]/[id]/print/page";

// This master's print view (⋯ › Print): Frappe's Standard format, as on the old site (the final Buying audit,
// 30-11-2026) — the generic print view, for the "payment-terms-templates" segment.

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return docPrintMetadata({ params: Promise.resolve({ doctype: "payment-terms-templates", id }) });
}

export default async function MasterPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return DocPrintPage({ params: Promise.resolve({ doctype: "payment-terms-templates", id }) });
}
