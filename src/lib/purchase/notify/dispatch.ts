// Sends the old site's notifications (rules.ts) for one record after an action wrote it — THE ONE CALL
// each save, submit and status path makes, after its write answered ok and inside next/server's after(),
// so mail never slows, fails or undoes the action (docs/purchase/16-notifications.md lists the hooks):
//
//   notifyPurchase({ doctype, id, events, actor })
//
// For each switched-on rule of the record's DocType and of one of the events (engine.ts dueRules): the
// record is read again as it now stands (Frappe reloaded it too), the condition judged, the recipients
// found from the settings' role map (settings.ts) and the record's own fields; with no recipient nothing is
// sent and nothing is written. Otherwise the event's key is CLAIMED in purchase_notification_log (unique per
// rule, record and event: a second call for the same event sends nothing), the mail goes through the
// module's mail seam from the ERP's own mailbox (server/mail.ts; the old site sent from its system
// address), it is written on the record's timeline as the old site's "Notification sent to …" card, and the
// log row says how it went (Sent, Not Sent, Error).
//
// Value Change rules (rule 7) are judged on every call for their DocType and, after a Purchase Receipt's,
// Stock Entry's or Purchase Order's submit or cancel, for the Material Requests its rows name (the old
// site's status updater changed their status then). The first look at a record only records its value.
//
// NEVER THROWS: every failure is logged (console and, when a key was claimed, the log row).
// Server only.
import "server-only";
import { after } from "next/server";
import type { Prisma } from "@prisma/client";
import { Prisma as P } from "@prisma/client";
import { GATE_ENTRY_SCREEN, RECEIPT_SCREEN, screenOf } from "../doc/screens";
import { sanitizeHtml } from "../html";
import { moduleLogins } from "../server/logins";
import { db } from "../server/db";
import { sendMail } from "../server/mail";
import { anyOn, contextOf, dueRules, eventKey, eventsOf, frappeDoc, judge, recipientsFor, render, valueChange, valueChangeRules, watchedValue, type NotifySettings } from "./engine";
import type { NotifyEvent, NotifyRule } from "./rules";
import { readNotifySettings } from "./settings";

export interface NotifyCall {
  doctype: string;
  /** The record's row id. */
  id: string;
  /** What the action did (engine.ts eventsOf). An empty list judges the Value Change rules alone. */
  events: readonly NotifyEvent[];
  /** Who did it (a login's email): the timeline's "by". */
  actor: string;
}

/** What an action did to the record. */
export interface NotifyAction {
  /** First saved by this action (a new record, an amendment included). */
  isNew?: boolean;
  /** Submitted by this action. */
  submitted?: boolean;
  /** Cancelled by this action. */
  cancelled?: boolean;
  /** Only its status moved (a Material Request's Stop / Re-open): the Value Change rules alone. */
  statusOnly?: boolean;
}

/**
 * THE HOOK: called once by a save, submit or status action after its write answered ok. Schedules
 * notifyPurchase after the response (next/server after()), so the action's answer never waits for mail.
 * Never throws.
 */
export function notifyAfter(doctype: string, id: string, action: NotifyAction, actor: string): void {
  const events: NotifyEvent[] = action.statusOnly ? [] : eventsOf({ isNew: action.isNew === true, submitted: action.submitted, cancelled: action.cancelled });
  try {
    after(() => notifyPurchase({ doctype, id, events, actor }));
  } catch (e) {
    console.error(`Purchase notifications for ${doctype} ${id} were not scheduled:`, e);
  }
}

/** The DocTypes whose submit or cancel moved the statuses of the Material Requests their rows name. */
const MOVES_REQUESTS = new Set(["Purchase Receipt", "Stock Entry", "Purchase Order"]);

export async function notifyPurchase(call: NotifyCall): Promise<void> {
  try {
    const settings = await readNotifySettings();
    const requests = MOVES_REQUESTS.has(call.doctype) && call.events.some((e) => e === "Submit" || e === "Cancel");
    if (!anyOn(requests ? [call.doctype, "Material Request"] : [call.doctype], settings)) return;
    const rec = await loadRecord(call.doctype, call.id);
    if (!rec) return;
    for (const rule of dueRules(call.doctype, call.events, settings)) await runRule(rule, rec, settings, call.actor);
    for (const rule of valueChangeRules(call.doctype, settings)) await runValueChange(rule, rec, settings, call.actor);
    if (requests) {
      const rules = valueChangeRules("Material Request", settings);
      if (rules.length) {
        for (const name of requestNamesOf(rec)) {
          const mr = await db.purchaseMaterialRequest.findUnique({ where: { number: name }, select: { id: true } });
          const r = mr ? await loadRecord("Material Request", mr.id) : null;
          if (r) for (const rule of rules) await runValueChange(rule, r, settings, call.actor);
        }
      }
    }
  } catch (e) {
    console.error(`Purchase notifications for ${call.doctype} ${call.id} failed:`, e);
  }
}

// ---------------------------------------------------------------------------------------------
// The record, as it now stands.

interface LoadedRecord {
  doctype: string;
  id: string;
  name: string;
  /** Its fields as the old site named them (and its child tables' rows). */
  row: Record<string, unknown>;
  children: Record<string, Record<string, unknown>[]>;
}

/** Where the records of a DocType with no list screen of its own live. */
const OWN_TABLES: Record<string, { table: string; children: Record<string, { table: string; fk: string }> }> = {
  "Quality Inspection": { table: "purchase_quality_inspections", children: { readings: { table: "purchase_quality_inspection_readings", fk: "inspection_id" } } },
};

function storeOf(doctype: string): { kind: "table"; table: string; children: Record<string, { table: string; fk: string }> } | { kind: "generic" } | null {
  const s = doctype === "Purchase Receipt" ? RECEIPT_SCREEN : doctype === "Gate Entry" ? GATE_ENTRY_SCREEN : screenOf(doctype);
  if (s?.store.kind === "table") return { kind: "table", table: s.store.table, children: { ...s.store.children } };
  if (s?.store.kind === "generic") return { kind: "generic" };
  const own = OWN_TABLES[doctype];
  return own ? { kind: "table", ...own } : null;
}

const DOC_STATUS: Record<string, number> = { DRAFT: 0, SUBMITTED: 1, CANCELLED: 2 };
const WORKFLOW: Record<string, string> = { CREATED: "Created", APPROVED: "Approved", REJECTED: "Rejected" };

async function loadRecord(doctype: string, id: string): Promise<LoadedRecord | null> {
  if (doctype === "Purchase Order") {
    const o = await db.purchaseOrder.findUnique({
      where: { id },
      select: { number: true, docStatus: true, workflowState: true, createdBy: true, contactEmail: true, supplierName: true, updatedAt: true, supplier: { select: { code: true } } },
    });
    if (!o) return null;
    const row = {
      name: o.number, docstatus: DOC_STATUS[o.docStatus] ?? 0, workflow_state: WORKFLOW[o.workflowState] ?? o.workflowState, owner: o.createdBy,
      contact_email: o.contactEmail, supplier: o.supplier.code, supplier_name: o.supplierName, modified: o.updatedAt.toISOString(),
    };
    return { doctype, id, name: o.number, row, children: {} };
  }
  const store = storeOf(doctype);
  if (!store) return null;
  const [r] =
    store.kind === "table"
      ? await db.$queryRaw<{ legacy: Record<string, unknown> | null }[]>`SELECT legacy FROM ${P.raw(`"${store.table}"`)} WHERE id = ${id} LIMIT 1`
      : await db.$queryRaw<{ legacy: Record<string, unknown> | null }[]>`SELECT legacy FROM purchase_documents WHERE id = ${id} AND doctype = ${doctype} LIMIT 1`;
  if (!r) return null;
  const row = r.legacy ?? {};
  const children: Record<string, Record<string, unknown>[]> = {};
  if (store.kind === "table") {
    for (const [field, c] of Object.entries(store.children)) {
      const rows = await db.$queryRaw<{ legacy: Record<string, unknown> | null }[]>`SELECT legacy FROM ${P.raw(`"${c.table}"`)} WHERE ${P.raw(`"${c.fk}"`)} = ${id} ORDER BY idx ASC`;
      children[field] = rows.map((x) => x.legacy ?? {});
    }
  }
  return { doctype, id, name: String(row.name ?? id), row, children };
}

/** The Material Requests a record's rows name. */
function requestNamesOf(rec: LoadedRecord): string[] {
  const rows = rec.children.items ?? (Array.isArray(rec.row.items) ? (rec.row.items as Record<string, unknown>[]) : []);
  return [...new Set(rows.map((r) => String(r.material_request ?? "").trim()).filter(Boolean))];
}

// ---------------------------------------------------------------------------------------------
// One rule.

async function inactiveLogins(): Promise<Set<string>> {
  const rows = await moduleLogins({ active: false });
  return new Set(rows.map((u) => u.email.toLowerCase()));
}

async function runRule(rule: NotifyRule, rec: LoadedRecord, settings: NotifySettings, actor: string, value?: string): Promise<void> {
  let claimed: string | null = null;
  try {
    const doc = frappeDoc(rec.doctype, rec.row, rec.children);
    const ctx = contextOf(doc, rule);
    const cond = judge(rule.condition, ctx);
    if (!cond.ok) {
      console.error(`Purchase notification "${rule.name}" on ${rec.doctype} ${rec.name}: ${cond.error}`);
      return;
    }
    if (!cond.holds) return;
    const { to, errors } = recipientsFor(rule, ctx, {
      settings,
      owner: typeof rec.row.owner === "string" ? rec.row.owner : null,
      contactEmail: typeof rec.row.contact_email === "string" ? rec.row.contact_email : null,
      inactive: await inactiveLogins(),
    });
    for (const e of errors) console.error(`Purchase notification "${rule.name}" on ${rec.doctype} ${rec.name}: ${e}`);
    if (!to.length) return;
    const key = eventKey(rule, rec.row, value);
    claimed = await claim(rule, rec, key, actor, value);
    if (!claimed) return; // this event was already handled
    const { subject, html } = render(rule, ctx);
    // The PO's outbox (its timeline), loaded only for a PO: it brings the PO sheet's PDF renderer with it.
    const outcome =
      rec.doctype === "Purchase Order"
        ? await (await import("./outbox")).queueAndSend({ orderId: rec.id, to, cc: [], bcc: [], subject, html, type: "Automated Message", sender: actor, notification: rule.name })
        : await sendOnRecord(rec, to, subject, html, actor, rule.name);
    const status = "refused" in outcome ? "Error" : outcome.status;
    const error = "refused" in outcome ? outcome.refused : (outcome.reason ?? null);
    await db.purchaseNotificationLog.update({ where: { id: claimed }, data: { status, recipients: to.join(", "), subject, error } });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`Purchase notification "${rule.name}" on ${rec.doctype} ${rec.name} failed:`, e);
    if (claimed) await db.purchaseNotificationLog.update({ where: { id: claimed }, data: { status: "Error", error: message } }).catch(() => undefined);
  }
}

/** Claims one event's key; null when another call already did. */
async function claim(rule: NotifyRule, rec: LoadedRecord, key: string, actor: string, value?: string): Promise<string | null> {
  try {
    const row = await db.purchaseNotificationLog.create({
      data: { rule: rule.key, doctype: rec.doctype, docName: rec.name, eventKey: key, value: value ?? null, status: "Claimed", byEmail: actor },
      select: { id: true },
    });
    return row.id;
  } catch (e) {
    if (e instanceof P.PrismaClientKnownRequestError && e.code === "P2002") return null;
    throw e;
  }
}

/** A Stock document's notification: on its timeline as the old site's card, then sent. */
async function sendOnRecord(rec: LoadedRecord, to: string[], subject: string, rawHtml: string, actor: string, notification: string) {
  const html = sanitizeHtml(rawHtml, { tables: true });
  const data = { communicationType: "Automated Message", recipients: to.join(", "), deliveryStatus: "Not Sent", notification };
  const event = await db.purchaseDocEvent.create({
    data: { source: "app", doctype: rec.doctype, docName: rec.name, kind: "EMAIL", at: new Date(), byEmail: actor, subject, content: html, data },
    select: { id: true },
  });
  const r = await sendMail({ to, subject, html });
  const status = r.sent ? ("Sent" as const) : r.notConfigured ? ("Not Sent" as const) : ("Error" as const);
  const reason = r.sent ? (r.rejected.length ? `Not delivered to ${r.rejected.join(", ")}` : undefined) : r.notConfigured ? r.reason : r.error;
  await db.purchaseDocEvent.update({
    where: { id: event.id },
    data: { data: { ...data, deliveryStatus: status, ...(reason ? { error: reason } : {}), ...(r.sent ? { sentAt: new Date().toISOString() } : {}) } as Prisma.InputJsonValue },
  });
  return { eventId: event.id, status, ...(reason ? { reason } : {}) };
}

// ---------------------------------------------------------------------------------------------
// A Value Change rule.

async function runValueChange(rule: NotifyRule, rec: LoadedRecord, settings: NotifySettings, actor: string): Promise<void> {
  try {
    const field = rule.valueChanged ?? "";
    const doc = frappeDoc(rec.doctype, rec.row, rec.children);
    const now = watchedValue(doc as Record<string, unknown>, field);
    const last = await db.purchaseNotificationLog.findFirst({
      where: { rule: rule.key, doctype: rec.doctype, docName: rec.name, value: { not: null } },
      orderBy: { at: "desc" },
      select: { value: true },
    });
    const verdict = valueChange(last?.value, now);
    if (verdict === "unchanged") return;
    if (verdict === "changed") {
      // runRule claims the key (with the value) when it sends; record the look when it does not.
      await runRule(rule, rec, settings, actor, now);
    }
    await db.purchaseNotificationLog
      .create({ data: { rule: rule.key, doctype: rec.doctype, docName: rec.name, eventKey: `Seen:${now}@${String(rec.row.modified ?? "")}`, value: now, status: "Seen", byEmail: actor } })
      .catch(() => undefined);
  } catch (e) {
    console.error(`Purchase notification "${rule.name}" on ${rec.doctype} ${rec.name} failed:`, e);
  }
}
