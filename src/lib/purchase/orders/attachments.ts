// Files attached to a PO, as the old form's sidebar handled them (Frappe 14:
// core/doctype/file/file.py, desk/form/utils.py remove_attach):
//   * a file is private unless the user chose otherwise ("/private/files/x"),
//     public ones are "/files/x", both kept in the module's file store;
//   * the same bytes attached again (same privacy) reuse the stored file;
//     another file of the same name gets the end of its hash before the
//     extension ("Invoice3f2a1b.pdf"), as get_file_name did;
//   * at most 10 MB (Frappe's default max_file_size);
//   * attaching writes "Added <file>" on the timeline (a lock for a private
//     file), removing writes "Removed <file>"; the bytes go only when no other
//     attachment uses them.
// Server only.
import "server-only";
import { createHash } from "node:crypto";
import { db } from "../server/db";
import type { PurchaseUser } from "../server/current-user";
import { deleteStoredPath, storedPathExists, writeStoredPath } from "../server/files";
import { cleanFileName, withSuffix } from "./attachment-names";
import type { ActionResult } from "./form-schema";

import { ATTACHMENT_TOO_BIG, MAX_ATTACHMENT_BYTES } from "./attachment-limit";

export { ATTACHMENT_TOO_BIG, MAX_ATTACHMENT_BYTES } from "./attachment-limit";

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** The URL as Frappe quoted it in the timeline (quote(file_url, safe="/:")). */
const quoteUrl = (url: string) => encodeURI(url).replace(/[?#]/g, encodeURIComponent);

/** The file kept in the store (the same bytes reused), and its name and URL as Frappe gave them. */
async function storeFile(file: { name: string; bytes: Buffer; isPrivate: boolean }) {
  const hash = createHash("md5").update(file.bytes).digest("hex");
  const folder = file.isPrivate ? "private" : "public";
  let fileName = cleanFileName(file.name);
  let storagePath = `files/${folder}/${fileName}`;
  // The same bytes already stored, with the same privacy: point at them (Frappe's duplicate_file).
  // Whether a place holds a file is asked of its row, never by reading the file (up to 10 MB each,
  // out of the database or R2): a place's row always holds its file somewhere (scripts/0166).
  const same = await db.purchaseAttachment.findFirst({ where: { contentHash: hash, isPrivate: file.isPrivate, storagePath: { not: null } }, select: { fileName: true, storagePath: true } });
  if (same?.storagePath && (await storedPathExists(same.storagePath))) {
    storagePath = same.storagePath;
    fileName = same.fileName;
  } else {
    const existing = await storedPathExists(storagePath);
    if (existing) {
      fileName = withSuffix(fileName, hash.slice(-6));
      storagePath = `files/${folder}/${fileName}`;
    }
    if (!(await storedPathExists(storagePath))) await writeStoredPath(storagePath, file.bytes);
  }
  const fileUrl = `${file.isPrivate ? "/private" : ""}/files/${fileName}`;
  return { hash, fileName, storagePath, fileUrl };
}

export async function addAttachment(
  user: PurchaseUser,
  orderId: string,
  file: { name: string; bytes: Buffer; isPrivate: boolean },
): Promise<ActionResult<{ id: string; fileName: string }>> {
  if (!file.bytes.length) return { ok: false, error: "The file is empty." };
  if (file.bytes.length > MAX_ATTACHMENT_BYTES) return { ok: false, error: ATTACHMENT_TOO_BIG };
  const order = await db.purchaseOrder.findUnique({ where: { id: orderId }, select: { id: true, number: true } });
  if (!order) return { ok: false, error: "Purchase Order not found" };
  const { hash, fileName, storagePath, fileUrl } = await storeFile(file);
  const now = new Date();
  const row = await db.$transaction(async (tx) => {
    const a = await tx.purchaseAttachment.create({
      data: { orderId: order.id, fileName, fileUrl, isPrivate: file.isPrivate, fileSize: file.bytes.length, contentHash: hash, storagePath, uploadedBy: user.email, uploadedAt: now },
      select: { id: true },
    });
    await tx.purchaseOrderEvent.create({
      data: {
        source: "app",
        orderId: order.id,
        orderNumber: order.number,
        kind: "ATTACHMENT",
        subject: "Attachment",
        at: now,
        byEmail: user.email,
        content: `Added <a href="${escapeHtml(quoteUrl(fileUrl))}" target="_blank">${escapeHtml(fileName)}</a>${file.isPrivate ? ' <i class="fa fa-lock text-warning"></i>' : ""}`,
      },
    });
    return a;
  });
  return { ok: true, value: { id: row.id, fileName } };
}

/** A file attached to another record (a Stock or master record's sidebar), noted on its timeline. */
export async function addRecordAttachment(
  user: PurchaseUser,
  record: { doctype: string; id: string; name: string },
  file: { name: string; bytes: Buffer; isPrivate: boolean },
): Promise<ActionResult<{ id: string; fileName: string }>> {
  if (!file.bytes.length) return { ok: false, error: "The file is empty." };
  if (file.bytes.length > MAX_ATTACHMENT_BYTES) return { ok: false, error: ATTACHMENT_TOO_BIG };
  const { hash, fileName, storagePath, fileUrl } = await storeFile(file);
  const now = new Date();
  const row = await db.$transaction(async (tx) => {
    const a = await tx.purchaseAttachment.create({
      data: {
        doctype: record.doctype, recordId: record.id, recordName: record.name, fileName, fileUrl, isPrivate: file.isPrivate,
        fileSize: file.bytes.length, contentHash: hash, storagePath, uploadedBy: user.email, uploadedAt: now,
      },
      select: { id: true },
    });
    await tx.purchaseDocEvent.create({
      data: {
        source: "app", doctype: record.doctype, docName: record.name, kind: "ATTACHMENT", subject: "Attachment", at: now, byEmail: user.email,
        content: `Added <a href="${escapeHtml(quoteUrl(fileUrl))}" target="_blank">${escapeHtml(fileName)}</a>${file.isPrivate ? ' <i class="fa fa-lock text-warning"></i>' : ""}`,
      },
    });
    return a;
  });
  return { ok: true, value: { id: row.id, fileName } };
}

/** A record's attachments, oldest first (the sidebar shows the newest first). */
export async function recordAttachments(doctype: string, recordId: string) {
  const rows = await db.purchaseAttachment.findMany({ where: { doctype, recordId }, orderBy: { uploadedAt: "asc" }, select: { id: true, fileName: true, isPrivate: true } });
  return rows.map((a) => ({ id: a.id, fileName: a.fileName, isPrivate: a.isPrivate, href: `/api/purchase/attachments/${encodeURIComponent(a.id)}` }));
}

export async function removeAttachment(user: PurchaseUser, id: string): Promise<ActionResult<{ orderId: string | null }>> {
  const a = await db.purchaseAttachment.findUnique({ where: { id }, include: { order: { select: { id: true, number: true } } } });
  if (!a) return { ok: false, error: "Attachment not found" };
  await db.$transaction(async (tx) => {
    await tx.purchaseAttachment.delete({ where: { id } });
    if (a.order) {
      await tx.purchaseOrderEvent.create({
        data: {
          source: "app",
          orderId: a.order.id,
          orderNumber: a.order.number,
          kind: "ATTACHMENT",
          subject: "Attachment Removed",
          at: new Date(),
          byEmail: user.email,
          content: `Removed ${escapeHtml(a.fileName)}`,
        },
      });
    }
    if (a.doctype && a.recordName) {
      await tx.purchaseDocEvent.create({
        data: { source: "app", doctype: a.doctype, docName: a.recordName, kind: "ATTACHMENT", subject: "Attachment Removed", at: new Date(), byEmail: user.email, content: `Removed ${escapeHtml(a.fileName)}` },
      });
    }
  });
  // The bytes go when nothing else points at them.
  if (a.storagePath && !(await db.purchaseAttachment.count({ where: { storagePath: a.storagePath } }))) await deleteStoredPath(a.storagePath);
  return { ok: true, value: { orderId: a.orderId } };
}
