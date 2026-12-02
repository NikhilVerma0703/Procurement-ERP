// THE OLD SITE'S SIXTEEN E-MAIL NOTIFICATIONS (owner, 30 Nov 2026: the final completeness pass — "nothing
// the old site did is missing"). Each is its Notification record as the final backup holds it
// (erpnext_legacy."tabNotification" and "tabNotification Recipient", enabled = 1), copied VERBATIM: the
// name, the DocType, the event, the condition, the subject and the message, and every recipient row with
// its own condition — typos included ("Materail Request Head", "Transfered"), because the conditions are
// evaluated as the old site evaluated them (engine.ts) and a corrected spelling would change what fires.
//
// How Frappe 14.101.1 ran them (frappe/email/doctype/notification/notification.py, frappe/model/document.py):
//   * events: "New" = after_insert (once, when the record is first saved, a record saved and submitted at
//     once included); "Save" = on_update, which runs on EVERY save — the first, each later one, and the
//     submit too (run_post_save_methods runs on_update before on_submit); "Submit" = on_submit; "Value
//     Change" = on_change when the named field's value differs from the one before the save (db_set runs it
//     too, so a status the status updater writes counts);
//   * the condition is safe_eval'd with `doc`; a false one sends nothing;
//   * recipients: each row's own condition first; then the document field's address(es), or every enabled
//     user holding the role (never Administrator or Guest); no recipient at all, nothing is sent;
//   * the subject is rendered only when it holds "{"; the message is rendered as it is (Markdown type, but
//     the stored text is HTML and goes as HTML);
//   * none attached a print, none had "Send to all assignees" set, every one sent from the system address.
//
// THIS ERP HAS NONE OF THE OLD ROLES (Store Head, Purchase Head, …): an admin maps each to ERP logins or
// addresses on /purchase/notifications (settings.ts), and every rule ships OFF. "Supplier" (rule 12) is one
// of them: on the old site it was a role held by 12 of the company's own staff (System Users; no supplier
// portal user), and none of the 5 "Is Submit" mails went to a supplier — so it is mapped like the others and
// never mails a supplier (the coordinating session's decision, 30 Nov 2026). A rule whose recipients are
// blank in the backup (7, 10) can never send, as on the old site.
// Pure and import-free.

/** The old site's roles the recipient rows name, spelled as the backup spells them. */
export const OLD_ROLES = [
  "Admin",
  "Store Head",
  "Purchase Head",
  "Purchase Manager",
  "Request Dept Head",
  "Materail Request Head",
  "Molding Dept",
  "Molding Head",
  "R&D Head",
  "Quality Head",
  "Supplier",
] as const;
export type OldRole = (typeof OLD_ROLES)[number];

export type NotifyEvent = "New" | "Save" | "Submit" | "Cancel" | "Value Change";

export interface RecipientRow {
  /** Every address mapped to this old role. */
  role?: OldRole;
  /** A field of the document holding an address: its creator (owner) or its contact email. */
  field?: "owner" | "contact_email";
  /** The row's own condition, as stored. */
  condition?: string;
}

export interface NotifyRule {
  /** A stable key for the switch and the log. */
  key: string;
  /** The Notification's name on the old site. */
  name: string;
  doctype: string;
  event: NotifyEvent;
  /** For "Value Change": the field watched. */
  valueChanged?: string;
  /** The condition, verbatim (empty: always). */
  condition: string;
  subject: string;
  message: string;
  recipients: RecipientRow[];
  /** Why the rule cannot send in this ERP yet; absent when it can once switched on and mapped. */
  cannotFire?: string;
  /** What the admin should know before switching it on. */
  note?: string;
}

const MR_RECEIPT_MESSAGE = `<b>Material Request Type</b>: {{ doc.material_request_type }}<br>
<b>Company</b>: {{ doc.company }}

<h3>Order Summary</h3>

<table border=2 >
    <tr align="center">
        <th>Item Name</th>
        <th>Received Quantity</th>
    </tr>
    {% for item in doc.items %}
        {% if frappe.utils.flt(item.received_qty, 2) > 0.0 %}
            <tr align="center">
                <td>{{ item.item_code }}</td>
                <td>{{ frappe.utils.flt(item.received_qty, 2) }}</td>
            </tr>
        {% endif %}
    {% endfor %}
</table>`;

/** The sixteen, in the order the old site listed them (by name). */
export const NOTIFY_RULES: readonly NotifyRule[] = [
  {
    key: "gate-entry-saved",
    name: "Gate Entry {{doc.name}} Is Saved",
    doctype: "Gate Entry",
    event: "New",
    condition: "doc.docstatus == 0",
    subject: "Gate Entry {{doc.name}} Is Saved",
    message: "New Gate Entry {{doc.name}} Is Saved <br>\nStatus = Draft",
    recipients: [{ role: "Store Head" }],
  },
  {
    key: "gate-entry-submitted",
    name: "Gate Entry {{doc.name}} Is Submitted",
    doctype: "Gate Entry",
    event: "Submit",
    condition: "doc.docstatus == 1",
    subject: "Gate Entry {{doc.name}} Is Submitted",
    message: "New Gate Entry {{doc.name}} Is Submitted <br>\nStatus = Submitted",
    recipients: [{ role: "Store Head" }],
  },
  {
    // The backup's row is event Submit; its value_changed "status" is left over from an earlier Value
    // Change setting and Frappe reads it only for that event.
    key: "grn-completed",
    name: "GRN Completed",
    doctype: "Purchase Receipt",
    event: "Submit",
    condition: "",
    subject: "GRN {{ doc.name }} is completed",
    message: "GRN is completed now",
    recipients: [{ role: "Store Head" }, { role: "Admin" }],
  },
  {
    key: "indent-done",
    name: "Indent Done",
    doctype: "Material Request",
    event: "Submit",
    condition: "",
    subject: "Indent {{ doc.name }} is done",
    message: "Add your message here",
    recipients: [
      { role: "Purchase Head", condition: 'doc.material_request_type == "Purchase"' },
      { role: "Store Head", condition: 'doc.material_request_type != "Purchase"' },
    ],
  },
  {
    key: "material-request-issued",
    name: "Material Request {{doc.name}} Is Issued",
    doctype: "Material Request",
    event: "Submit",
    condition: "",
    subject: "Material Request {{doc.name}} Is Issued",
    message: "New Material Request {{doc.name}} Is {{doc.status}} <br>\nPurpose = {{doc.material_request_type}}",
    recipients: [
      { role: "Store Head", condition: 'doc.status == "Issued"' },
      { role: "Admin", condition: '(doc.status == "Issued") or (doc.status == "Transfered")' },
      { role: "Purchase Head", condition: 'doc.status == "Transfered"' },
      { role: "Materail Request Head", condition: 'doc.material_request_type == "Material Issue"' },
    ],
  },
  {
    key: "material-request-saved",
    name: "Material Request {{doc.name}} Is Saved",
    doctype: "Material Request",
    event: "New",
    condition: "",
    subject: "Material Request {{doc.name}} Is Saved",
    message: "New Material Request {{doc.name}} Is Save <br>\nPurpose = {{doc.material_request_type}}",
    recipients: [
      { role: "Request Dept Head", condition: 'doc.status == "Draft" and doc.material_request_type == "Material Issue"' },
      { role: "Materail Request Head", condition: 'doc.status == "Draft" and doc.material_request_type == "Material Issue"' },
      { role: "Store Head", condition: 'doc.status == "Draft" and doc.material_request_type == "Material Issue"' },
      { role: "Molding Dept", condition: 'doc.status == "Draft" and doc.material_request_type == "Material Transfer"' },
    ],
  },
  {
    key: "material-request-received",
    name: "Material Request Receipt Notification",
    doctype: "Material Request",
    event: "Value Change",
    valueChanged: "status",
    condition: 'doc.status == "Received" or doc.status == "Partially Received"',
    subject: "{{ doc.name }} has been received",
    message: MR_RECEIPT_MESSAGE,
    recipients: [],
    cannotFire:
      "Its one recipient row is blank on the old site (ERPNext's standard notification, never given a recipient), so it never sent there either. Also, no receipt here updates a request's received qty yet, so no request reaches Received.",
  },
  {
    key: "new-material-request-saved",
    name: "New Material Request {{doc.name}} Is Save",
    doctype: "Material Request",
    event: "New",
    condition: 'doc.material_request_type == "Purchase"',
    subject: "New Material Request {{doc.name}} Is Save",
    message: "New Material Request {{doc.name}} Is Save <br>\nPurpose = Purchase",
    recipients: [{ role: "Request Dept Head" }],
  },
  {
    key: "new-material-request-submitted",
    name: "New Material Request {{doc.name}} Is Submitted",
    doctype: "Material Request",
    event: "Submit",
    condition: 'doc.material_request_type == "Purchase"',
    subject: "New Material Request {{doc.name}} Is Submitted",
    message: "New Material Request {{doc.name}} Is Submitted <br>\nPurpose = {{doc.material_request_type}}",
    recipients: [{ role: "Purchase Manager" }, { role: "Store Head" }],
  },
  {
    key: "new-fiscal-year",
    name: "Notification for new fiscal year",
    doctype: "Fiscal Year",
    event: "New",
    condition: "doc.auto_created",
    subject: "Notification for new fiscal year {{ doc.name }}",
    message: '<h3>{{_("Fiscal Year")}}</h3>\n\n<p>{{ _("New fiscal year created :- ") }} {{ doc.name }}</p>',
    recipients: [],
    cannotFire:
      "This ERP keeps no Fiscal Year records (a document's financial year is worked out from its date), and both recipient rows are blank on the old site, so it never sent there either.",
  },
  {
    key: "purchase-order-saved",
    name: "Purchase Order {{doc.name}} Is Save",
    doctype: "Purchase Order",
    event: "New",
    condition: 'doc.workflow_state == "Created"',
    subject: "Purchase Order {{doc.name}} Is Created",
    message: "New Purchase Order {{doc.name}} Is Created",
    recipients: [{ role: "Request Dept Head" }, { role: "Store Head" }, { role: "Purchase Head" }, { role: "Admin" }],
  },
  {
    key: "purchase-order-submitted",
    name: "Purchase Order {{doc.name}} Is Submit",
    doctype: "Purchase Order",
    event: "Submit",
    condition: 'doc.workflow_state == "Approved"',
    subject: "Purchase Order {{doc.name}} Is Submit",
    message: "New Purchase Order {{doc.name}} Is Submit",
    recipients: [{ role: "Admin" }, { role: "Supplier" }, { role: "Store Head" }, { role: "Purchase Head" }, { role: "Request Dept Head" }],
    note: 'On the old site "Supplier" was a role held by 12 of the company\'s own staff: this notification never mailed a supplier. Map it like the other roles.',
  },
  {
    key: "purchase-order-approved",
    name: "Purchase order approved",
    doctype: "Purchase Order",
    event: "Submit",
    condition: 'doc.workflow_state=="Approved"',
    subject: "Purchase Order {{ doc.name }} has been approved",
    message: "Purchase order is approved",
    recipients: [{ field: "owner" }, { field: "contact_email" }],
  },
  {
    key: "purchase-receipt-saved",
    name: "Purchase Receipt {{doc.name}} is save",
    doctype: "Purchase Receipt",
    event: "New",
    condition: "doc.custom_inspection_required_before_purchase == 1",
    subject: "Purchase Receipt {{doc.name}} is save",
    message: "Purchase Receipt {{doc.name}} is save",
    recipients: [{ role: "Quality Head" }],
    cannotFire:
      "Nothing here sets a receipt's Inspection Required before Purchase yet (the old site's own app set it when an item of the receipt required inspection before purchase: 1,965 of its 1,967 such receipts), so the condition never holds on a receipt made here.",
  },
  {
    key: "quality-inspection-submitted",
    name: "Quality Inspection {{doc.name}} is Submitted",
    doctype: "Quality Inspection",
    event: "Submit",
    condition: 'doc.status == "Accepted" and doc.docstatus == 1',
    subject: "Quality Inspection {{doc.name}} is Submitted",
    message: "New Quality Inspection {{doc.name}} is Accepted",
    // Quality Inspections are entered on the Tools card since the final audit (30-11-2026, doc/tool-screens.ts),
    // submitted through the Stock screens' save or the list's bulk Submit: both call notifyAfter.
    recipients: [{ role: "Store Head" }, { role: "Admin" }, { role: "Molding Head" }, { role: "R&D Head" }],
  },
  {
    key: "quality-inspection-alert",
    name: "Quality Inspection Alert",
    doctype: "Stock Entry",
    event: "Save",
    condition: "doc.inspection_required==1",
    subject: "Quality Inspection is required for {{ doc.name }} stock entry",
    message: "Quality Inspection is required",
    recipients: [{ role: "Quality Head" }, { role: "Store Head" }],
  },
];

export const ruleByKey = (key: string): NotifyRule | undefined => NOTIFY_RULES.find((r) => r.key === key);

/** The old roles a rule needs mapped before it can send (the document's own fields need none). */
export const rolesOf = (rule: NotifyRule): OldRole[] => [
  ...new Set(rule.recipients.flatMap((r) => (r.role ? [r.role] : []))),
];

/** Where a rule stands, for the admin screen: it cannot send here; it waits for its roles; or it can send. */
export type RuleReadiness =
  | { kind: "cannot"; reason: string }
  | { kind: "needs-mapping"; roles: OldRole[] }
  | { kind: "partial"; missing: OldRole[] }
  | { kind: "ready" };

export function ruleReadiness(rule: NotifyRule, roles: Readonly<Record<string, readonly string[]>>): RuleReadiness {
  if (rule.cannotFire) return { kind: "cannot", reason: rule.cannotFire };
  const needed = rolesOf(rule);
  const missing = needed.filter((r) => !(roles[r]?.length));
  // The PO's own addresses (its creator, its contact email) need no mapping.
  const ownAddresses = rule.recipients.some((r) => r.field);
  if (!missing.length) return { kind: "ready" };
  if (missing.length === needed.length && !ownAddresses) return { kind: "needs-mapping", roles: missing };
  return { kind: "partial", missing };
}
