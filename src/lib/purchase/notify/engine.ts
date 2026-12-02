// How the old site's notifications (rules.ts) are judged, as Frappe 14.101.1 judged them
// (frappe/email/doctype/notification/notification.py; frappe/model/document.py run_notifications):
//
//   * dueRules: the rules an action's events call for — switched on, of the document's DocType, of one
//     of the events the action caused (a new record: New and Save; a save: Save; a submit: Save and
//     Submit, as on_update ran before on_submit; a cancel: Cancel). Value Change rules are judged on
//     every call for their DocType (valueChange below);
//   * holds: a condition, safe_eval'd there, is run here by the module's Jinja (print/jinja.ts), whose
//     Python truth and comparison rules (an Int or Check field is a Python int, None is None, `and` /
//     `or` / `not` as Python's) match safe_eval's for the expressions the sixteen use;
//   * render: the subject only when it holds "{", the message always, with `doc`, `frappe.utils.flt`,
//     `nowdate` and `_` (the message of rule 10);
//   * recipientsFor: each row's condition, then the document field's address(es) (validated, then split
//     on commas and lines) or the addresses mapped to the old role; never Administrator or Guest; each
//     address once (case-insensitive), in the order found;
//   * eventKey: what makes one sending of one rule for one record unique (the log's key), so an event is
//     never mailed twice: New and Submit happen once per record; every save is its own Save (by the
//     record's `modified` stamp); a Value Change is its new value at that stamp.
// Pure (no database): dispatch.ts loads the record and the settings and hands them here.
import { pyRound } from "../calc/pymath";
import { LAYOUTS } from "../doc/layouts";
import { PyInt, pyDoc, pyFloat, renderJinja, type PyObject } from "../print/jinja";
import { isEmailAddress } from "./compose";
import { NOTIFY_RULES, OLD_ROLES, type NotifyEvent, type NotifyRule } from "./rules";

// ---------------------------------------------------------------------------------------------
// The settings: each rule's switch and the old roles' addresses (settings.ts stores them).

export interface NotifySettings {
  /** rule key → switched on. A rule not named is OFF. */
  rules: Record<string, boolean>;
  /** old role → the addresses it stands for here (ERP logins' emails, or any address). */
  roles: Record<string, string[]>;
}

export const EMPTY_SETTINGS: NotifySettings = Object.freeze({ rules: {}, roles: {} }) as NotifySettings;

/** At most this many addresses per role (the old site's largest role, Admin, had 6 users). */
export const MAX_PER_ROLE = 50;

/** The addresses typed for a role: separated by commas, semicolons, spaces or lines; each once; valid only. */
export function addressList(text: unknown): { ok: string[]; bad: string[] } {
  const parts = Array.isArray(text) ? text.map(String) : String(text ?? "").split(/[,;\s]+/);
  const ok: string[] = [];
  const bad: string[] = [];
  for (const raw of parts) {
    const s = raw.trim().replace(/^.*<([^>]+)>$/, "$1").trim();
    if (!s) continue;
    if (!isEmailAddress(s)) bad.push(s);
    else if (!ok.some((x) => x.toLowerCase() === s.toLowerCase())) ok.push(s);
  }
  return { ok, bad };
}

/** Whatever is stored, as settings: only known rules and roles, only valid addresses. Never throws. */
export function parseSettings(v: unknown): NotifySettings {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const rulesIn = o.rules && typeof o.rules === "object" ? (o.rules as Record<string, unknown>) : {};
  const rolesIn = o.roles && typeof o.roles === "object" ? (o.roles as Record<string, unknown>) : {};
  const rules: Record<string, boolean> = {};
  for (const r of NOTIFY_RULES) if (rulesIn[r.key] === true) rules[r.key] = true;
  const roles: Record<string, string[]> = {};
  for (const role of OLD_ROLES) {
    const list = addressList(rolesIn[role]).ok.slice(0, MAX_PER_ROLE);
    if (list.length) roles[role] = list;
  }
  return { rules, roles };
}

// ---------------------------------------------------------------------------------------------
// Which rules an action calls for.

/** The events an action caused, as Frappe ran them. */
export function eventsOf(action: { isNew: boolean; submitted?: boolean; cancelled?: boolean }): NotifyEvent[] {
  if (action.cancelled) return ["Cancel"];
  const out: NotifyEvent[] = action.isNew ? ["New", "Save"] : ["Save"];
  if (action.submitted) out.push("Submit");
  return out;
}

/** The switched-on rules of this DocType for these events (Value Change rules are judged apart). */
export function dueRules(doctype: string, events: readonly NotifyEvent[], settings: NotifySettings): NotifyRule[] {
  return NOTIFY_RULES.filter((r) => settings.rules[r.key] === true && r.doctype === doctype && r.event !== "Value Change" && events.includes(r.event));
}

/** The switched-on Value Change rules of this DocType. */
export function valueChangeRules(doctype: string, settings: NotifySettings): NotifyRule[] {
  return NOTIFY_RULES.filter((r) => settings.rules[r.key] === true && r.doctype === doctype && r.event === "Value Change");
}

/** Is any rule of these DocTypes on? (dispatch.ts reads nothing more when none is.) */
export const anyOn = (doctypes: readonly string[], settings: NotifySettings) => NOTIFY_RULES.some((r) => settings.rules[r.key] === true && doctypes.includes(r.doctype));

// ---------------------------------------------------------------------------------------------
// The document as the condition and the templates see it.

const INTS = new Set(["Int", "Check"]);
const FLOATS = new Set(["Float", "Currency", "Percent"]);
const STANDARD_INT = new Set(["docstatus", "idx"]);

/** One field's value as Python held it: an Int or Check field (and docstatus, idx) an int; a Float a float. */
function pyValue(fieldtype: string | undefined, name: string, v: unknown): unknown {
  if ((fieldtype && INTS.has(fieldtype)) || STANDARD_INT.has(name)) {
    if (v instanceof PyInt) return v;
    return new PyInt(v === null || v === undefined || v === "" || v === false ? 0 : v === true ? 1 : Math.trunc(Number(v)) || 0);
  }
  if (fieldtype && FLOATS.has(fieldtype)) return v === null || v === undefined || v === "" ? 0 : Number(v) || 0;
  if (v === undefined) return null;
  return v;
}

/** A record (its row as stored, with its child tables' rows) as a Frappe document. */
export function frappeDoc(doctype: string, row: Record<string, unknown>, children: Record<string, Record<string, unknown>[]> = {}): PyObject {
  const layout = LAYOUTS[doctype];
  const types = new Map((layout?.fields ?? []).map((f) => [f.fieldname, f]));
  const values: Record<string, unknown> = { doctype };
  for (const [k, v] of Object.entries(row)) if (!Array.isArray(v)) values[k] = pyValue(types.get(k)?.fieldtype, k, v);
  for (const f of layout?.fields ?? []) {
    if (f.fieldtype === "Table" || f.fieldtype === "Table MultiSelect") {
      const childType = f.options ?? "";
      const rows = children[f.fieldname] ?? (Array.isArray(row[f.fieldname]) ? (row[f.fieldname] as Record<string, unknown>[]) : []);
      values[f.fieldname] = rows.map((r) => frappeDoc(childType, r));
    } else if (!(f.fieldname in values) && (INTS.has(f.fieldtype) || FLOATS.has(f.fieldtype))) {
      values[f.fieldname] = pyValue(f.fieldtype, f.fieldname, undefined);
    }
  }
  for (const k of STANDARD_INT) if (!(k in values)) values[k] = new PyInt(0);
  return pyDoc(`frappe.model.document.${doctype.replace(/\s/g, "")}`, values, {
    get: (key: unknown, dflt: unknown = null) => (String(key) in values ? values[String(key)] : dflt),
  });
}

/** frappe.utils.flt(value, precision): a float, rounded (half to even, as Frappe's default) when a precision is given. */
export function flt(v: unknown, precision?: unknown): number {
  const x = pyFloat(v, 0);
  const p = precision instanceof PyInt ? precision.v : precision === undefined || precision === null ? null : Number(precision);
  return p === null || !Number.isFinite(p) ? x : pyRound(x, p);
}

/** What the condition and the templates are given (get_context, and send()'s context). */
export function contextOf(doc: PyObject, rule?: NotifyRule, today: Date = new Date()): Record<string, unknown> {
  const nowdate = () => new Date(today.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
  return { doc, alert: rule ? { name: rule.name } : null, comments: null, nowdate, frappe: { utils: { flt, nowdate } }, _: (s: unknown) => s };
}

export type Judged = { ok: true; holds: boolean } | { ok: false; error: string };

/** A condition, as safe_eval judged it. An empty one holds. */
export function judge(condition: string | undefined, ctx: Record<string, unknown>): Judged {
  const c = (condition ?? "").trim();
  if (!c) return { ok: true, holds: true };
  try {
    return { ok: true, holds: renderJinja(`{% if ${c} %}1{% endif %}`, ctx) === "1" };
  } catch (e) {
    return { ok: false, error: `The condition "${c}" could not be read: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** The subject and message, rendered. */
export function render(rule: NotifyRule, ctx: Record<string, unknown>): { subject: string; html: string } {
  const subject = rule.subject.includes("{") ? renderJinja(rule.subject, ctx) : rule.subject;
  return { subject: subject.replace(/[\r\n]+/g, " ").trim(), html: renderJinja(rule.message, ctx) };
}

// ---------------------------------------------------------------------------------------------
// Who it goes to.

const NEVER = new Set(["administrator", "guest", "admin@example.com", "guest@example.com"]);

export interface RecipientInputs {
  settings: NotifySettings;
  /** The record's creator (its owner): a login's email. */
  owner?: string | null;
  /** The record's contact_email field. */
  contactEmail?: string | null;
  /** Addresses of ERP logins that are switched off: never mailed. */
  inactive?: ReadonlySet<string>;
}

/** Who a rule's email goes to for this record; empty means nothing is sent. */
export function recipientsFor(rule: NotifyRule, ctx: Record<string, unknown>, inp: RecipientInputs): { to: string[]; errors: string[] } {
  const to: string[] = [];
  const errors: string[] = [];
  const add = (e: string) => {
    const s = e.trim();
    const low = s.toLowerCase();
    if (!s || NEVER.has(low) || inp.inactive?.has(low) || !isEmailAddress(s)) return;
    if (!to.some((x) => x.toLowerCase() === low)) to.push(s);
  };
  // validate_email_address on the field's whole value, then each address of it.
  const addField = (v: string | null | undefined) => {
    const parts = String(v ?? "").replace(/,/g, "\n").split("\n").map((x) => x.trim()).filter(Boolean);
    if (parts.length && parts.some((p) => isEmailAddress(p))) parts.forEach(add);
  };
  for (const row of rule.recipients) {
    if (row.condition) {
      const j = judge(row.condition, ctx);
      if (!j.ok) {
        errors.push(j.error);
        continue;
      }
      if (!j.holds) continue;
    }
    if (row.field === "owner") addField(inp.owner);
    else if (row.field === "contact_email") addField(inp.contactEmail);
    if (row.role) for (const a of inp.settings.roles[row.role] ?? []) add(a);
  }
  return { to, errors };
}

// ---------------------------------------------------------------------------------------------
// One sending of one rule for one record.

const stampOf = (doc: Record<string, unknown>) => String(doc.modified ?? "").trim();

/** The log's key: one per rule, record and event (dispatch.ts claims it before sending). */
export function eventKey(rule: NotifyRule, doc: Record<string, unknown>, value?: string): string {
  if (rule.event === "Save") return `Save@${stampOf(doc)}`;
  if (rule.event === "Value Change") return `Value Change:${value ?? ""}@${stampOf(doc)}`;
  return rule.event;
}

/**
 * A Value Change rule's verdict on a record's watched value, against the value last recorded for it:
 * none recorded yet → this is the baseline (nothing is sent: the value before is not known); the same →
 * unchanged; else changed (the condition is judged next).
 */
export function valueChange(last: string | null | undefined, now: string): "baseline" | "unchanged" | "changed" {
  if (last === null || last === undefined) return "baseline";
  return last === now ? "unchanged" : "changed";
}

/** The watched value as text (what the log keeps). */
export const watchedValue = (doc: Record<string, unknown>, field: string) => {
  const v = doc[field];
  return v === null || v === undefined ? "" : v instanceof PyInt ? String(v.v) : String(v);
};
