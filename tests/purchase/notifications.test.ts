// The old site's sixteen e-mail notifications (lib/purchase/notify; docs/purchase/16-notifications.md):
// the catalogue against the final backup's records, each event to its rules, the conditions on the
// record as it is stored (text "0" / "1" for docstatus and Check fields), the rendering, the recipients
// through the role map, the event keys, and the dispatcher with the database and the mailer mocked —
// above all, that a rule switched off (the default) sends nothing.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addressList, anyOn, contextOf, dueRules, EMPTY_SETTINGS, eventKey, eventsOf, flt, frappeDoc, judge, parseSettings, recipientsFor, render,
  valueChange, valueChangeRules, watchedValue, type NotifySettings,
} from "@/lib/purchase/notify/engine";
import { NOTIFY_RULES, OLD_ROLES, rolesOf, ruleByKey, type NotifyRule } from "@/lib/purchase/notify/rules";

const rule = (key: string): NotifyRule => {
  const r = ruleByKey(key);
  if (!r) throw new Error(key);
  return r;
};
const ctxOf = (doctype: string, row: Record<string, unknown>, children: Record<string, Record<string, unknown>[]> = {}, r?: NotifyRule) =>
  contextOf(frappeDoc(doctype, row, children), r);
const holds = (r: NotifyRule, doctype: string, row: Record<string, unknown>) => {
  const j = judge(r.condition, ctxOf(doctype, row));
  if (!j.ok) throw new Error(j.error);
  return j.holds;
};
const on = (keys: string[], roles: Record<string, string[]> = {}): NotifySettings => ({ rules: Object.fromEntries(keys.map((k) => [k, true])), roles });

describe("the catalogue: the final backup's sixteen enabled Notification records", () => {
  it("has the sixteen, by name, DocType and event, as the backup lists them", () => {
    expect(NOTIFY_RULES.map((r) => [r.name, r.doctype, r.event])).toEqual([
      ["Gate Entry {{doc.name}} Is Saved", "Gate Entry", "New"],
      ["Gate Entry {{doc.name}} Is Submitted", "Gate Entry", "Submit"],
      ["GRN Completed", "Purchase Receipt", "Submit"],
      ["Indent Done", "Material Request", "Submit"],
      ["Material Request {{doc.name}} Is Issued", "Material Request", "Submit"],
      ["Material Request {{doc.name}} Is Saved", "Material Request", "New"],
      ["Material Request Receipt Notification", "Material Request", "Value Change"],
      ["New Material Request {{doc.name}} Is Save", "Material Request", "New"],
      ["New Material Request {{doc.name}} Is Submitted", "Material Request", "Submit"],
      ["Notification for new fiscal year", "Fiscal Year", "New"],
      ["Purchase Order {{doc.name}} Is Save", "Purchase Order", "New"],
      ["Purchase Order {{doc.name}} Is Submit", "Purchase Order", "Submit"],
      ["Purchase order approved", "Purchase Order", "Submit"],
      ["Purchase Receipt {{doc.name}} is save", "Purchase Receipt", "New"],
      ["Quality Inspection {{doc.name}} is Submitted", "Quality Inspection", "Submit"],
      ["Quality Inspection Alert", "Stock Entry", "Save"],
    ]);
    expect(new Set(NOTIFY_RULES.map((r) => r.key)).size).toBe(16);
  });

  it("keeps the conditions and the recipient rows verbatim, typos included", () => {
    expect(rule("material-request-issued").recipients.map((r) => [r.role, r.condition])).toEqual([
      ["Store Head", 'doc.status == "Issued"'],
      ["Admin", '(doc.status == "Issued") or (doc.status == "Transfered")'],
      ["Purchase Head", 'doc.status == "Transfered"'],
      ["Materail Request Head", 'doc.material_request_type == "Material Issue"'],
    ]);
    expect(rule("quality-inspection-alert").condition).toBe("doc.inspection_required==1");
    expect(rule("purchase-order-approved").recipients).toEqual([{ field: "owner" }, { field: "contact_email" }]);
    expect(rule("purchase-order-submitted").recipients.map((r) => r.role)).toEqual(["Admin", "Supplier", "Store Head", "Purchase Head", "Request Dept Head"]);
    expect(rule("material-request-received").valueChanged).toBe("status");
  });

  it("names only the old roles the mapping offers, and says which rules cannot send here", () => {
    for (const r of NOTIFY_RULES) for (const role of rolesOf(r)) expect(OLD_ROLES).toContain(role);
    expect(NOTIFY_RULES.filter((r) => r.cannotFire).map((r) => r.key)).toEqual(["material-request-received", "new-fiscal-year", "purchase-receipt-saved"]);
    // The two whose recipient rows were blank on the old site have none here either.
    expect(rule("material-request-received").recipients).toEqual([]);
    expect(rule("new-fiscal-year").recipients).toEqual([]);
    expect(rolesOf(rule("purchase-order-submitted"))).toEqual(["Admin", "Supplier", "Store Head", "Purchase Head", "Request Dept Head"]);
  });
});

describe("events → rules", () => {
  it("an action's events are Frappe's: a new record New and Save; a submit Save and Submit; a cancel Cancel", () => {
    expect(eventsOf({ isNew: true })).toEqual(["New", "Save"]);
    expect(eventsOf({ isNew: false })).toEqual(["Save"]);
    expect(eventsOf({ isNew: false, submitted: true })).toEqual(["Save", "Submit"]);
    expect(eventsOf({ isNew: true, submitted: true })).toEqual(["New", "Save", "Submit"]);
    expect(eventsOf({ isNew: false, cancelled: true })).toEqual(["Cancel"]);
  });

  it("OFF SENDS NOTHING: with no settings no rule is due, for any DocType or event", () => {
    for (const r of NOTIFY_RULES) {
      expect(dueRules(r.doctype, ["New", "Save", "Submit", "Cancel"], EMPTY_SETTINGS)).toEqual([]);
      expect(valueChangeRules(r.doctype, EMPTY_SETTINGS)).toEqual([]);
      expect(anyOn([r.doctype], EMPTY_SETTINGS)).toBe(false);
    }
  });

  it("a rule switched on is due for its own DocType and event only", () => {
    const s = on(["gate-entry-saved", "gate-entry-submitted", "quality-inspection-alert", "material-request-received"]);
    expect(dueRules("Gate Entry", eventsOf({ isNew: true }), s).map((r) => r.key)).toEqual(["gate-entry-saved"]);
    expect(dueRules("Gate Entry", eventsOf({ isNew: false, submitted: true }), s).map((r) => r.key)).toEqual(["gate-entry-submitted"]);
    expect(dueRules("Gate Entry", eventsOf({ isNew: false }), s)).toEqual([]);
    expect(dueRules("Purchase Receipt", eventsOf({ isNew: true }), s)).toEqual([]);
    // "Save" ran on every save: the first, a later one, and the submit.
    for (const a of [{ isNew: true }, { isNew: false }, { isNew: false, submitted: true }]) {
      expect(dueRules("Stock Entry", eventsOf(a), s).map((r) => r.key)).toEqual(["quality-inspection-alert"]);
    }
    expect(dueRules("Stock Entry", eventsOf({ isNew: false, cancelled: true }), s)).toEqual([]);
    // A Value Change rule is never due by event; it is judged apart.
    expect(dueRules("Material Request", ["New", "Save", "Submit"], s)).toEqual([]);
    expect(valueChangeRules("Material Request", s).map((r) => r.key)).toEqual(["material-request-received"]);
  });
});

describe("the conditions, on records as they are stored", () => {
  it("Gate Entry: docstatus, stored as text, is a Python int", () => {
    expect(holds(rule("gate-entry-saved"), "Gate Entry", { name: "GE-1", docstatus: "0" })).toBe(true);
    expect(holds(rule("gate-entry-saved"), "Gate Entry", { name: "GE-1", docstatus: "1" })).toBe(false);
    expect(holds(rule("gate-entry-submitted"), "Gate Entry", { name: "GE-1", docstatus: "1" })).toBe(true);
    expect(holds(rule("gate-entry-submitted"), "Gate Entry", { name: "GE-1", docstatus: 1 })).toBe(true);
  });

  it("the Check fields: inspection required on a Stock Entry, before purchase on a receipt", () => {
    const alert = rule("quality-inspection-alert");
    expect(holds(alert, "Stock Entry", { inspection_required: "1" })).toBe(true);
    expect(holds(alert, "Stock Entry", { inspection_required: "0" })).toBe(false);
    expect(holds(alert, "Stock Entry", {})).toBe(false);
    const pr = rule("purchase-receipt-saved");
    expect(holds(pr, "Purchase Receipt", { custom_inspection_required_before_purchase: "1" })).toBe(true);
    expect(holds(pr, "Purchase Receipt", { custom_inspection_required_before_purchase: "0" })).toBe(false);
    expect(holds(pr, "Purchase Receipt", { custom_inspection_required_before_purchase: null })).toBe(false);
  });

  it("Material Request, Purchase Order and Quality Inspection conditions", () => {
    expect(holds(rule("new-material-request-saved"), "Material Request", { material_request_type: "Purchase" })).toBe(true);
    expect(holds(rule("new-material-request-saved"), "Material Request", { material_request_type: "Material Issue" })).toBe(false);
    expect(holds(rule("purchase-order-saved"), "Purchase Order", { workflow_state: "Created" })).toBe(true);
    expect(holds(rule("purchase-order-saved"), "Purchase Order", { workflow_state: "Approved" })).toBe(false);
    expect(holds(rule("purchase-order-approved"), "Purchase Order", { workflow_state: "Approved" })).toBe(true);
    expect(holds(rule("purchase-order-approved"), "Purchase Order", { workflow_state: "Rejected" })).toBe(false);
    expect(holds(rule("quality-inspection-submitted"), "Quality Inspection", { status: "Accepted", docstatus: "1" })).toBe(true);
    expect(holds(rule("quality-inspection-submitted"), "Quality Inspection", { status: "Rejected", docstatus: "1" })).toBe(false);
    expect(holds(rule("quality-inspection-submitted"), "Quality Inspection", { status: "Accepted", docstatus: "0" })).toBe(false);
    expect(holds(rule("material-request-received"), "Material Request", { status: "Partially Received" })).toBe(true);
    expect(holds(rule("material-request-received"), "Material Request", { status: "Ordered" })).toBe(false);
    // No condition: always.
    expect(holds(rule("grn-completed"), "Purchase Receipt", {})).toBe(true);
  });

  it("a condition that cannot be read is an error, never a send", () => {
    const j = judge("doc.status ==", ctxOf("Material Request", {}));
    expect(j.ok).toBe(false);
  });
});

describe("the subject and message", () => {
  it("render the record's name and fields, as the old site's mails read", () => {
    const mr = { name: "MAT-MR-2026-00042", status: "Pending", material_request_type: "Material Issue", docstatus: "1" };
    expect(render(rule("material-request-issued"), ctxOf("Material Request", mr))).toEqual({
      subject: "Material Request MAT-MR-2026-00042 Is Issued",
      html: "New Material Request MAT-MR-2026-00042 Is Pending <br>\nPurpose = Material Issue",
    });
    expect(render(rule("grn-completed"), ctxOf("Purchase Receipt", { name: "MAT-PRE-2026-00010" }))).toEqual({ subject: "GRN MAT-PRE-2026-00010 is completed", html: "GRN is completed now" });
    expect(render(rule("quality-inspection-alert"), ctxOf("Stock Entry", { name: "MAT-STE-2026-00001" })).subject).toBe("Quality Inspection is required for MAT-STE-2026-00001 stock entry");
    expect(render(rule("purchase-order-approved"), ctxOf("Purchase Order", { name: "PUR-ORD/26-27/00001" })).subject).toBe("Purchase Order PUR-ORD/26-27/00001 has been approved");
    expect(render(rule("gate-entry-saved"), ctxOf("Gate Entry", { name: "GE-0001" })).html).toBe("New Gate Entry GE-0001 Is Saved <br>\nStatus = Draft");
    expect(render(rule("new-fiscal-year"), ctxOf("Fiscal Year", { name: "2027-2028" })).html).toBe('<h3>Fiscal Year</h3>\n\n<p>New fiscal year created :-  2027-2028</p>');
  });

  it("every subject renders without error, and has no line break", () => {
    for (const r of NOTIFY_RULES) {
      const { subject } = render(r, ctxOf(r.doctype, { name: "X-1" }));
      expect(subject).toContain("X-1");
      expect(subject).not.toMatch(/[\r\n]/);
    }
  });

  it("the receipt summary lists only rows received, the quantity as Python's float (frappe.utils.flt)", () => {
    const html = render(
      rule("material-request-received"),
      ctxOf("Material Request", { name: "MAT-MR-1", material_request_type: "Purchase", company: "Pacific Engineered Surfaces Pvt Ltd" }, {
        items: [
          { item_code: "RESIN-01", received_qty: "12.5" },
          { item_code: "GRIT-02", received_qty: "0" },
          { item_code: "PIG-03", received_qty: "3" },
        ],
      }),
    ).html;
    expect(html).toContain("<td>RESIN-01</td>");
    expect(html).toContain("<td>12.5</td>");
    expect(html).toContain("<td>3.0</td>");
    expect(html).not.toContain("GRIT-02");
    expect(html).toContain("<b>Company</b>: Pacific Engineered Surfaces Pvt Ltd");
    expect(flt("3.14159", 2)).toBe(3.14);
    expect(flt("2.5", 0)).toBe(2); // half to even, as Frappe's default rounding
    expect(flt(undefined)).toBe(0);
  });
});

describe("the recipients", () => {
  const roles = { "Store Head": ["thiru@pacific.example"], Admin: ["althaf@pacific.example", "Thiru@pacific.example"], "Purchase Head": ["althaf@pacific.example"] };
  const settings = on([], roles);
  const to = (r: NotifyRule, doctype: string, row: Record<string, unknown>, extra: Partial<Parameters<typeof recipientsFor>[2]> = {}) =>
    recipientsFor(r, ctxOf(doctype, row, {}, r), { settings, ...extra }).to;

  it("are the addresses mapped to the old roles, each once, in the rows' order", () => {
    expect(to(rule("grn-completed"), "Purchase Receipt", {})).toEqual(["thiru@pacific.example", "althaf@pacific.example"]);
  });

  it("honour each row's own condition", () => {
    expect(to(rule("indent-done"), "Material Request", { material_request_type: "Purchase" })).toEqual(["althaf@pacific.example"]);
    expect(to(rule("indent-done"), "Material Request", { material_request_type: "Material Transfer" })).toEqual(["thiru@pacific.example"]);
    // At submit a request is Pending: only the Materail Request Head row can hold, and it is not mapped.
    expect(to(rule("material-request-issued"), "Material Request", { status: "Pending", material_request_type: "Material Issue" })).toEqual([]);
    expect(to(rule("material-request-issued"), "Material Request", { status: "Issued", material_request_type: "Material Issue" })).toEqual(["thiru@pacific.example", "althaf@pacific.example"]);
  });

  it("an unmapped role sends nothing; a login switched off is never mailed; the Administrator never", () => {
    expect(to(rule("purchase-receipt-saved"), "Purchase Receipt", {})).toEqual([]);
    expect(to(rule("grn-completed"), "Purchase Receipt", {}, { inactive: new Set(["thiru@pacific.example"]) })).toEqual(["althaf@pacific.example"]);
    expect(to(rule("purchase-order-approved"), "Purchase Order", {}, { owner: "Administrator", contactEmail: "" })).toEqual([]);
  });

  it("the PO's creator and contact email (rule 13); the Supplier row (rule 12) is a mapped role, never the PO's supplier", () => {
    expect(to(rule("purchase-order-approved"), "Purchase Order", {}, { owner: "maker@pacific.example", contactEmail: "sales@supplier.example, accounts@supplier.example" })).toEqual([
      "maker@pacific.example", "sales@supplier.example", "accounts@supplier.example",
    ]);
    // Admin (two addresses, one Thiru's in other case), then Store Head's address already listed; Supplier unmapped.
    expect(to(rule("purchase-order-submitted"), "Purchase Order", { contact_email: "sales@supplier.example" }, { contactEmail: "sales@supplier.example" })).toEqual([
      "althaf@pacific.example", "Thiru@pacific.example",
    ]);
    const withSupplier = recipientsFor(rule("purchase-order-submitted"), ctxOf("Purchase Order", {}), { settings: on([], { ...roles, Supplier: ["muskan@pacific.example"] }) }).to;
    expect(withSupplier).toEqual(["althaf@pacific.example", "Thiru@pacific.example", "muskan@pacific.example"]);
    // A field that holds no valid address is left out.
    expect(to(rule("purchase-order-approved"), "Purchase Order", {}, { owner: "not an address", contactEmail: null })).toEqual([]);
  });
});

describe("the settings", () => {
  it("default to every rule off and every role empty; keep only known rules, roles and valid addresses", () => {
    expect(parseSettings(null)).toEqual({ rules: {}, roles: {} });
    expect(
      parseSettings({
        rules: { "grn-completed": true, "indent-done": false, "no-such-rule": true, "gate-entry-saved": "yes" },
        roles: { "Store Head": ["a@x.example", "A@x.example", "bad address"], "No Such Role": ["b@x.example"] },
      }),
    ).toEqual({ rules: { "grn-completed": true }, roles: { "Store Head": ["a@x.example"] } });
  });

  it("read addresses typed with commas, semicolons, spaces or lines, and name the bad ones", () => {
    expect(addressList("a@x.example; b@x.example\nThiru R <c@x.example>, nope")).toEqual({ ok: ["a@x.example", "b@x.example", "c@x.example"], bad: ["Thiru", "R", "nope"] });
  });
});

describe("one sending per event", () => {
  it("New and Submit once per record; every Save its own (by modified); a Value Change by its value", () => {
    const doc = { name: "X", modified: "2026-11-30 12:00:00.000000" };
    expect(eventKey(rule("gate-entry-saved"), doc)).toBe("New");
    expect(eventKey(rule("grn-completed"), doc)).toBe("Submit");
    expect(eventKey(rule("quality-inspection-alert"), doc)).toBe("Save@2026-11-30 12:00:00.000000");
    expect(eventKey(rule("material-request-received"), doc, "Received")).toBe("Value Change:Received@2026-11-30 12:00:00.000000");
  });

  it("a Value Change: the first look only records the value; then unchanged or changed", () => {
    expect(valueChange(undefined, "Pending")).toBe("baseline");
    expect(valueChange("Pending", "Pending")).toBe("unchanged");
    expect(valueChange("Pending", "Partially Received")).toBe("changed");
    expect(watchedValue(frappeDoc("Material Request", { status: "Received" }) as Record<string, unknown>, "status")).toBe("Received");
  });
});

// ---------------------------------------------------------------------------------------------
// The dispatcher, with the database and the mailer mocked.

const h = vi.hoisted(() => {
  const state = {
    settings: null as unknown,
    legacy: {} as Record<string, Record<string, unknown>>,
    children: [] as Record<string, unknown>[],
    log: [] as { id: string; rule: string; doctype: string; docName: string; eventKey: string; value: string | null; status: string; at: number; data?: unknown }[],
    events: [] as { id: string; data: unknown; subject: string }[],
    queries: 0,
  };
  const sendMail = vi.fn(async (_m: { to: string[]; subject: string; html: string }) => ({ sent: true as const, rejected: [] as string[] }));
  const queueAndSend = vi.fn(async () => ({ eventId: "e", status: "Sent" as const }));
  class P2002 extends Error {
    code = "P2002";
  }
  const db = {
    purchaseSetting: { findUnique: vi.fn(async () => (state.settings ? { value: state.settings } : null)) },
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      state.queries++;
      const sql = strings.join("?");
      if (/WHERE id = \?/.test(sql) && /SELECT legacy FROM/.test(sql) && !/ORDER BY idx/.test(sql)) {
        const id = values.find((v) => typeof v === "string" && v in state.legacy) as string | undefined;
        return id ? [{ legacy: state.legacy[id] }] : [];
      }
      if (/ORDER BY idx/.test(sql)) return state.children.map((legacy) => ({ legacy }));
      return [];
    }),
    user: { findMany: vi.fn(async () => [{ email: "gone@pacific.example" }]) },
    // Standalone: the logins are purchase_logins (server/logins.ts), the Main ERP's are its users.
    purchaseLogin: { findMany: vi.fn(async () => [{ email: "gone@pacific.example", name: "Gone", role: "PURCHASE" }]) },
    purchaseNotificationLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (state.log.some((l) => l.rule === data.rule && l.doctype === data.doctype && l.docName === data.docName && l.eventKey === data.eventKey)) throw new P2002("unique");
        const row = { id: `log${state.log.length + 1}`, at: state.log.length, ...(data as object) } as (typeof state.log)[number];
        state.log.push(row);
        return { id: row.id };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = state.log.find((l) => l.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
      findFirst: vi.fn(async ({ where }: { where: { rule: string; docName: string } }) => {
        const rows = state.log.filter((l) => l.rule === where.rule && l.docName === where.docName && l.value !== null).sort((a, b) => b.at - a.at);
        return rows[0] ? { value: rows[0].value } : null;
      }),
    },
    purchaseDocEvent: {
      create: vi.fn(async ({ data }: { data: { subject: string; data: unknown } }) => {
        const row = { id: `ev${state.events.length + 1}`, subject: data.subject, data: data.data };
        state.events.push(row);
        return { id: row.id };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { data: unknown } }) => {
        const row = state.events.find((e) => e.id === where.id)!;
        row.data = data.data;
        return row;
      }),
    },
    purchaseMaterialRequest: { findUnique: vi.fn(async () => null) },
    purchaseOrder: { findUnique: vi.fn(async () => null) },
  };
  return { state, sendMail, queueAndSend, db, P2002 };
});

vi.mock("@/lib/purchase/server/db", () => ({ db: h.db }));
vi.mock("@/lib/purchase/server/mail", () => ({ sendMail: h.sendMail }));
vi.mock("@/lib/purchase/notify/outbox", () => ({ queueAndSend: h.queueAndSend }));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void fn() }));
vi.mock("@prisma/client", () => ({ Prisma: { raw: (s: string) => s, PrismaClientKnownRequestError: h.P2002 } }));

const { notifyPurchase } = await import("@/lib/purchase/notify/dispatch");

describe("the dispatcher (database and mailer mocked)", () => {
  const SE = { name: "MAT-STE-2026-00007", docstatus: "0", inspection_required: "1", modified: "2026-11-30 10:00:00.000000" };
  beforeEach(() => {
    h.state.settings = null;
    h.state.legacy = { se1: SE, ge1: { name: "GE-0042", docstatus: "0", modified: "2026-11-30 10:00:00.000000" } };
    h.state.children = [];
    h.state.log = [];
    h.state.events = [];
    h.state.queries = 0;
    h.sendMail.mockClear();
    h.queueAndSend.mockClear();
  });

  it("OFF SENDS NOTHING: no settings row, nothing read beyond the settings, no mail, no log, no timeline", async () => {
    await notifyPurchase({ doctype: "Stock Entry", id: "se1", events: ["New", "Save"], actor: "thiru@pacific.example" });
    await notifyPurchase({ doctype: "Purchase Order", id: "po1", events: ["Save", "Submit"], actor: "thiru@pacific.example" });
    expect(h.sendMail).not.toHaveBeenCalled();
    expect(h.queueAndSend).not.toHaveBeenCalled();
    expect(h.state.queries).toBe(0);
    expect(h.state.log).toEqual([]);
    expect(h.state.events).toEqual([]);
  });

  it("on but no role mapped: nothing sent and nothing written", async () => {
    h.state.settings = { rules: { "quality-inspection-alert": true }, roles: {} };
    await notifyPurchase({ doctype: "Stock Entry", id: "se1", events: ["New", "Save"], actor: "thiru@pacific.example" });
    expect(h.sendMail).not.toHaveBeenCalled();
    expect(h.state.log).toEqual([]);
  });

  it("on and mapped: one mail with the old subject and message, on the timeline, logged Sent; the same save again sends nothing", async () => {
    h.state.settings = { rules: { "quality-inspection-alert": true }, roles: { "Quality Head": ["qc@pacific.example", "gone@pacific.example"], "Store Head": ["thiru@pacific.example"] } };
    await notifyPurchase({ doctype: "Stock Entry", id: "se1", events: ["New", "Save"], actor: "thiru@pacific.example" });
    expect(h.sendMail).toHaveBeenCalledTimes(1);
    expect(h.sendMail.mock.calls[0][0]).toMatchObject({
      to: ["qc@pacific.example", "thiru@pacific.example"],
      subject: "Quality Inspection is required for MAT-STE-2026-00007 stock entry",
      html: "Quality Inspection is required",
    });
    expect(h.state.events).toHaveLength(1);
    expect(h.state.events[0].data).toMatchObject({ communicationType: "Automated Message", deliveryStatus: "Sent", notification: "Quality Inspection Alert" });
    expect(h.state.log).toMatchObject([{ rule: "quality-inspection-alert", docName: "MAT-STE-2026-00007", eventKey: "Save@2026-11-30 10:00:00.000000", status: "Sent" }]);
    // The same event again (a retry, a double click): claimed already, nothing sent.
    await notifyPurchase({ doctype: "Stock Entry", id: "se1", events: ["Save"], actor: "thiru@pacific.example" });
    expect(h.sendMail).toHaveBeenCalledTimes(1);
    // A later save (a new modified stamp) is its own Save.
    h.state.legacy.se1 = { ...SE, modified: "2026-11-30 11:00:00.000000" };
    await notifyPurchase({ doctype: "Stock Entry", id: "se1", events: ["Save"], actor: "thiru@pacific.example" });
    expect(h.sendMail).toHaveBeenCalledTimes(2);
  });

  it("a condition that does not hold sends nothing", async () => {
    h.state.settings = { rules: { "quality-inspection-alert": true }, roles: { "Quality Head": ["qc@pacific.example"] } };
    h.state.legacy.se1 = { ...SE, inspection_required: "0" };
    await notifyPurchase({ doctype: "Stock Entry", id: "se1", events: ["Save"], actor: "thiru@pacific.example" });
    expect(h.sendMail).not.toHaveBeenCalled();
  });

  it("a mail that fails is logged, never thrown; the action is not undone", async () => {
    h.state.settings = { rules: { "gate-entry-saved": true }, roles: { "Store Head": ["thiru@pacific.example"] } };
    h.sendMail.mockImplementationOnce(async () => {
      throw new Error("SMTP down");
    });
    await expect(notifyPurchase({ doctype: "Gate Entry", id: "ge1", events: ["New", "Save"], actor: "thiru@pacific.example" })).resolves.toBeUndefined();
    expect(h.state.log).toMatchObject([{ rule: "gate-entry-saved", eventKey: "New", status: "Error", error: "SMTP down" }]);
  });

  it("no mailbox set up: the timeline and the log say Not Sent", async () => {
    h.state.settings = { rules: { "gate-entry-saved": true }, roles: { "Store Head": ["thiru@pacific.example"] } };
    h.sendMail.mockImplementationOnce(async () => ({ sent: false, notConfigured: true, reason: "No outgoing mailbox" }) as never);
    await notifyPurchase({ doctype: "Gate Entry", id: "ge1", events: ["New", "Save"], actor: "thiru@pacific.example" });
    expect(h.state.log[0]).toMatchObject({ status: "Not Sent", error: "No outgoing mailbox" });
    expect(h.state.events[0].data).toMatchObject({ deliveryStatus: "Not Sent" });
  });

  it("an event other than the rule's sends nothing (a Gate Entry's submit is not its New)", async () => {
    h.state.settings = { rules: { "gate-entry-saved": true }, roles: { "Store Head": ["thiru@pacific.example"] } };
    await notifyPurchase({ doctype: "Gate Entry", id: "ge1", events: ["Save", "Submit"], actor: "thiru@pacific.example" });
    expect(h.sendMail).not.toHaveBeenCalled();
  });

  it("a PO's notification goes through the PO's own outbox (its timeline)", async () => {
    h.state.settings = { rules: { "purchase-order-approved": true }, roles: {} };
    h.db.purchaseOrder.findUnique.mockImplementationOnce(async () => ({
      number: "PUR-ORD/26-27/00009", docStatus: "SUBMITTED", workflowState: "APPROVED", createdBy: "althaf@pacific.example", contactEmail: null,
      supplierName: "Acme", updatedAt: new Date("2026-11-30T05:00:00Z"), supplier: { code: "ACME", emailId: "acme@supplier.example" },
    }) as never);
    await notifyPurchase({ doctype: "Purchase Order", id: "po1", events: ["Save", "Submit"], actor: "althaf@pacific.example" });
    expect(h.queueAndSend).toHaveBeenCalledTimes(1);
    expect(h.queueAndSend.mock.calls[0]).toMatchObject([
      { orderId: "po1", to: ["althaf@pacific.example"], subject: "Purchase Order PUR-ORD/26-27/00009 has been approved", html: "Purchase order is approved", type: "Automated Message", notification: "Purchase order approved" },
    ]);
    expect(h.sendMail).not.toHaveBeenCalled();
  });
});

// Every save, submit and status path of the DocTypes the rules name makes its one call after the write
// (docs/purchase/16 §2): a merge that drops one fails here. Read as text, never run.
describe("the hooks", () => {
  const fs = require("node:fs") as typeof import("node:fs");
  const path = require("node:path") as typeof import("node:path");
  const bodyOf = (file: string, fn: string) => {
    const src = fs.readFileSync(path.join(__dirname, "..", "..", file), "utf8").replace(/\r\n/g, "\n");
    const at = src.indexOf(`export async function ${fn}(`);
    if (at < 0) throw new Error(`${file} has no ${fn}`);
    const next = src.indexOf("\nexport ", at + 1);
    return src.slice(at, next < 0 ? undefined : next);
  };
  const HOOKED: [string, string, string][] = [
    ["src/app/purchase/gate-entries/actions.ts", "saveGateEntryAction", 'notifyAfter("Gate Entry"'],
    ["src/app/purchase/gate-entries/actions.ts", "submitGateEntryAction", 'notifyAfter("Gate Entry"'],
    ["src/app/purchase/receipts/actions.ts", "saveReceiptAction", 'notifyAfter("Purchase Receipt"'],
    ["src/app/purchase/receipts/actions.ts", "submitReceiptAction", 'notifyAfter("Purchase Receipt"'],
    ["src/app/purchase/doc-actions.ts", "saveDocAction", "notifyAfter(s.doctype"],
    ["src/app/purchase/doc-actions.ts", "changeDocStatusAction", "notifyAfter(s.doctype"],
    ["src/app/purchase/orders/actions.ts", "bulkPurchaseReceiptAction", 'notifyAfter("Purchase Receipt"'],
    ["src/app/purchase/orders/actions.ts", "saveOrderAction", 'notifyOrder("New"'],
    ["src/app/purchase/orders/actions.ts", "approveOrderAction", 'notifyOrder("Submit"'],
    ["src/app/purchase/orders/actions.ts", "bulkWorkflowAction", 'notifyOrder("Submit"'],
    ["src/app/purchase/stock-tool-actions.ts", "bulkDocAction", "notifyAfter(s.doctype"],
    ["src/app/purchase/stock-tool-actions.ts", "saveAmendedReceiptAction", 'notifyAfter("Purchase Receipt"'],
    ["src/app/purchase/stock-tool-actions.ts", "makeQualityInspectionsAction", 'notifyAfter("Quality Inspection"'],
  ];
  for (const [file, fn, call] of HOOKED) {
    it(`${fn} calls ${call}…) after its write`, () => {
      const body = bodyOf(file, fn);
      expect(body).toContain(call);
      // After the sealed write, never inside it.
      const seal = body.search(/purchaseWrite\(|gated\(|run\(/);
      expect(seal).toBeGreaterThanOrEqual(0);
      expect(body.indexOf(call)).toBeGreaterThan(seal);
    });
  }
});
