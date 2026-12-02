// Excel import, 25 Nov 2026: reads the old ERPNext site's Excel export (one sheet per doctype, an
// "Index" sheet naming them; the owner's file of 25 Nov 2026 from pacificengineeredsurfaces) into
// exactly what dump.ts readDump returns for a MariaDB backup, so the importer's builders run on it
// unchanged. The export's headers are the fields' LABELS; they are turned back into ERPNext
// fieldnames here (standard columns, the doctype layouts under doc/layouts, a few hand maps), by
// position where a label repeats. Cells hold the database's text. A table the export does not
// hold (tabSeries; tabVersion and tabLetter Head with no rows) comes back empty, never missing.
import { createReadStream, readdirSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
import type { DumpTable, Row, TableSpec } from "./dump";

/** The standard columns every sheet carries, by their export label. */
const STANDARD: Record<string, string> = {
  ID: "name",
  "Parent ID": "parent",
  "Parent Doctype": "parenttype",
  "Parent Field": "parentfield",
  "Row No": "idx",
  "Docstatus (0 draft,1 submitted,2 cancelled)": "docstatus",
  "Created By": "owner",
  "Created On": "creation",
  "Last Modified On": "modified",
  "Last Modified By": "modified_by",
};

/** Field types that hold no column. */
const NO_COLUMN = new Set(["Section Break", "Column Break", "Tab Break", "HTML", "Button", "Heading", "Fold", "Table", "Table MultiSelect", "Image"]);

/** Hand maps for doctypes with no layout under doc/layouts: label → fieldname. */
const HAND: Record<string, Record<string, string>> = {
  "GST HSN Code": { "HSN Code": "hsn_code", Description: "description" },
  Comment: { "Comment Type": "comment_type", "Reference Document Type": "reference_doctype", "Reference Name": "reference_name", Content: "content", "Comment Email": "comment_email", "Comment By": "comment_by", Subject: "subject", "Reference Owner": "reference_owner", "Link DocType": "link_doctype", "Link Name": "link_name", Published: "published", Seen: "seen", "IP Address": "ip_address" },
  Communication: { From: "sender", To: "recipients", Type: "communication_medium", "From Full Name": "sender_full_name", "Has  Attachment": "has_attachment", "Reference Document Type": "reference_doctype", "Reference Name": "reference_name", "Communication Type": "communication_type", "Communication Medium": "communication_medium", "Sent or Received": "sent_or_received", Sender: "sender", Recipients: "recipients", CC: "cc", BCC: "bcc", Subject: "subject", Message: "content", Content: "content", Status: "status", Date: "communication_date", "Sender Full Name": "sender_full_name", "Reference Owner": "reference_owner", "Text Content": "text_content", "Delivery Status": "delivery_status", "Read by Recipient": "read_by_recipient", "Read by Recipient On": "read_by_recipient_on", "Email Account": "email_account", "Message ID": "message_id", "In Reply To": "in_reply_to", "Seen": "seen", "Has Attachment": "has_attachment", "Unread Notification Sent": "unread_notification_sent", "Send After": "send_after", "Email Template": "email_template", "Timeline Links": "timeline_links", "User": "user", "Phone No.": "phone_no", "Mobile No": "mobile_no" },
  File: { "File Name": "file_name", "Is Private": "is_private", "File Type": "file_type", "Is Home Folder": "is_home_folder", "Is Attachments Folder": "is_attachments_folder", "File Size": "file_size", "File URL": "file_url", "Thumbnail URL": "thumbnail_url", Folder: "folder", "Is Folder": "is_folder", "Attached To DocType": "attached_to_doctype", "Attached To Name": "attached_to_name", "Attached To Field": "attached_to_field", "Old Parent": "old_parent", "Content Hash": "content_hash", "Uploaded To Dropbox": "uploaded_to_dropbox", "Uploaded To Google Drive": "uploaded_to_google_drive" },
  "Has Role": { Role: "role" },
  "Purchase Invoice": { Date: "posting_date", Series: "naming_series" },
  "Purchase Invoice Item": { Item: "item_code", "Accepted Qty": "qty", "Purchase Order Item": "po_detail", "Purchase Order": "purchase_order" },
  Account: { Disable: "disabled", Currency: "account_currency" },
  "Item Tax Template Detail": { Tax: "tax_type", "Tax Rate": "tax_rate" },
  Company: { Company: "company_name", "GSTIN / UIN": "gstin" },
  Customer: { "GSTIN / UIN": "gstin", Series: "naming_series" },
};

let LAYOUTS: Map<string, { fieldname: string; label?: string; fieldtype?: string }[]> | null = null;
function layouts() {
  if (LAYOUTS) return LAYOUTS;
  LAYOUTS = new Map();
  const dir = join(process.cwd(), "src/lib/purchase/doc/layouts");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    const meta = JSON.parse(readFileSync(join(dir, f), "utf8")) as { doctype: string; fields?: { fieldname: string; label?: string; fieldtype?: string }[] };
    LAYOUTS.set(meta.doctype, (meta.fields ?? []).filter((x) => !NO_COLUMN.has(x.fieldtype ?? "")));
  }
  return LAYOUTS;
}

const snake = (label: string) => label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** The fieldname of each header of one doctype's sheet (position-aware where a label repeats). */
export function headerFields(doctype: string, headers: readonly string[]): string[] {
  const fields = layouts().get(doctype) ?? [];
  const used = new Set<number>();
  const hand = HAND[doctype] ?? {};
  let cursor = 0;
  return headers.map((raw) => {
    const h = (raw ?? "").trim();
    if (STANDARD[h]) return STANDARD[h];
    if (hand[h]) return hand[h];
    // A label two fields share is exported as "Label (fieldname)".
    const named = /^.* \(([a-z_][a-z0-9_]*)\)$/.exec(h);
    if (named) {
      const i = fields.findIndex((f) => f.fieldname === named[1]);
      if (i >= 0) used.add(i);
      return named[1];
    }
    // A field without a label is exported by its fieldname.
    if (/^[a-z_][a-z0-9_]*$/.test(h)) {
      const i = fields.findIndex((f) => f.fieldname === h);
      if (i >= 0) used.add(i);
      return h;
    }
    const at = (from: number) => fields.findIndex((f, i) => i >= from && !used.has(i) && (f.label ?? "").trim() === h);
    let i = at(cursor);
    if (i < 0) i = at(0);
    if (i >= 0) {
      used.add(i);
      cursor = i + 1;
      return fields[i].fieldname;
    }
    return snake(h);
  });
}

/** A cell as the database held it: text, or null when empty. */
export function cellText(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v === "" ? null : v;
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof Date) return v.toISOString().replace("T", " ").replace("Z", "");
  if (typeof v === "object") {
    const o = v as { richText?: { text: string }[]; text?: unknown; result?: unknown; hyperlink?: string };
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join("") || null;
    if (o.result !== undefined) return cellText(o.result);
    if (o.text !== undefined) return cellText(o.text);
  }
  return String(v);
}

/**
 * Reads the export into readDump's shape for the tables `specs` names. `dir` is the export as
 * scripts/purchase/xlsx-to-jsonl.py writes it (the export's writer leaves out cell addresses,
 * which the Node readers refuse): index.json (sheet → doctype) and one <sheet>.jsonl per sheet.
 */
export async function readXlsx(dir: string, specs: readonly TableSpec[]): Promise<Map<string, DumpTable>> {
  const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8")) as { sheets: Record<string, string> };
  const sheetOf = new Map(Object.entries(index.sheets).map(([sheet, doctype]) => [doctype, sheet]));
  if (sheetOf.size === 0) throw new Error(`${dir}: no Index — not an ERPNext Excel export`);
  const out = new Map<string, DumpTable>();
  for (const spec of specs) {
    const table: DumpTable = { columns: [], rows: [], scanned: 0 };
    out.set(spec.table, table);
    const doctype = spec.table.replace(/^tab/, "");
    const sheet = sheetOf.get(doctype);
    if (!sheet) continue;
    const keep = spec.columns ? new Set(spec.columns) : null;
    const lines = createInterface({ input: createReadStream(join(dir, `${sheet.replace(/\//g, "_")}.jsonl`), "utf8"), crlfDelay: Infinity });
    let fields: string[] | null = null;
    for await (const line of lines) {
      if (!line) continue;
      const vals = JSON.parse(line) as unknown[];
      if (!fields) {
        fields = headerFields(doctype, vals.map((v) => cellText(v) ?? ""));
        table.columns = fields.map((f) => ({ name: f, type: "text" }));
        continue;
      }
      const r: Row = {};
      fields.forEach((f, i) => {
        if (keep && !keep.has(f)) return;
        if (f in r && r[f] !== null) return; // a repeated fieldname keeps its first value
        r[f] = cellText(vals[i]);
      });
      table.scanned++;
      if (!spec.where || spec.where(r)) table.rows.push(r);
    }
  }
  return out;
}
