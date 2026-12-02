"use client";

// The old site's sixteen e-mail notifications, for an ERP admin (docs/purchase/16-notifications.md): each
// rule as the old site had it, with its switch and where it stands; then what each old role stands for
// here (ERP logins' emails or any address); then the latest sendings. Every rule ships OFF.
import { useMemo, useState, useTransition } from "react";
import { saveNotificationSettingsAction } from "@/app/purchase/notifications/actions";
import { NOTIFY_RULES, OLD_ROLES, ruleReadiness, type NotifyRule } from "@/lib/purchase/notify/rules";

export interface AdminLogin {
  email: string;
  name: string;
  role: string;
}

export interface SentRow {
  at: string;
  rule: string;
  doctype: string;
  docName: string;
  status: string;
  recipients: string | null;
  error: string | null;
}

export interface NotificationsAdminProps {
  rules: Record<string, boolean>;
  roles: Record<string, string[]>;
  /** The ERP's active logins, offered for each role. */
  logins: AdminLogin[];
  /** Who held each role on the old site (purchase_users), as a hint. */
  oldHolders: Record<string, string[]>;
  recent: SentRow[];
  stamp: { by: string | null; at: string } | null;
  /** scripts/0184 has run here (the settings can be saved). */
  ready: boolean;
}

const who = (r: NotifyRule) =>
  r.recipients
    .map((x) => {
      const base = x.field === "owner" ? "the creator" : x.field === "contact_email" ? "the PO's contact email" : (x.role ?? "");
      return x.condition ? `${base} (if ${x.condition})` : base;
    })
    .join(", ") || "nobody (blank on the old site)";

export function NotificationsAdmin(p: NotificationsAdminProps) {
  const [rules, setRules] = useState<Record<string, boolean>>(p.rules);
  const [roles, setRoles] = useState<Record<string, string>>(() => Object.fromEntries(OLD_ROLES.map((r) => [r, (p.roles[r] ?? []).join("\n")])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const typedRoles = useMemo(
    () => Object.fromEntries(OLD_ROLES.map((r) => [r, (roles[r] ?? "").split(/[,;\s]+/).filter((x) => x.includes("@"))])),
    [roles],
  );
  const dirty = JSON.stringify(rules) !== JSON.stringify(p.rules) || OLD_ROLES.some((r) => (roles[r] ?? "").trim() !== (p.roles[r] ?? []).join("\n"));

  const addLogin = (role: string, email: string) => {
    if (!email) return;
    setRoles((cur) => {
      const list = (cur[role] ?? "").split(/\n/).map((x) => x.trim()).filter(Boolean);
      if (list.some((x) => x.toLowerCase() === email.toLowerCase())) return cur;
      return { ...cur, [role]: [...list, email].join("\n") };
    });
  };

  const save = () =>
    start(async () => {
      setMessage(null);
      const r = await saveNotificationSettingsAction({ rules, roles });
      if (r.ok) {
        setErrors({});
        setMessage({ ok: true, text: "Saved." });
      } else {
        setErrors(r.fieldErrors ?? {});
        setMessage({ ok: false, text: r.error });
      }
    });

  return (
    <div className="space-y-6">
      {!p.ready && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The notifications&apos; tables are not on this database yet (scripts/0184). Every rule is off and nothing can be saved until it has run.
        </div>
      )}
      <p className="text-sm text-gray-600">
        The old site&apos;s e-mail notifications, sent again on the same events with the same subject, message and conditions. Every rule is off until it is
        switched on here, and a role sends nothing until it is given addresses below. Mail goes from the ERP&apos;s own mailbox, after the save it follows; a
        failed mail never undoes the save.
      </p>

      <section className="po-card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-3 py-2">On</th>
              <th className="px-3 py-2">Notification (the old site&apos;s name)</th>
              <th className="px-3 py-2">When</th>
              <th className="px-3 py-2">Condition</th>
              <th className="px-3 py-2">To</th>
              <th className="px-3 py-2">State</th>
            </tr>
          </thead>
          <tbody>
            {NOTIFY_RULES.map((r) => {
              const state = ruleReadiness(r, typedRoles);
              return (
                <tr key={r.key} className="border-b border-gray-100 align-top last:border-0">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`Send "${r.name}"`}
                      className="h-4 w-4"
                      checked={rules[r.key] === true}
                      disabled={!p.ready}
                      onChange={(e) => setRules((cur) => ({ ...cur, [r.key]: e.target.checked }))}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <div className="font-medium text-gray-900">{r.name}</div>
                    <div className="text-xs text-gray-500">Subject: {r.subject}</div>
                    {r.note && <div className="mt-1 text-xs text-amber-800">{r.note}</div>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.doctype} · {r.event === "Value Change" ? `${r.valueChanged} changes` : r.event}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{r.condition || "—"}</td>
                  <td className="px-3 py-2 text-xs">{who(r)}</td>
                  <td className="px-3 py-2 text-xs">
                    {state.kind === "cannot" && <span className="text-gray-500" title={state.reason}>Cannot send here — {state.reason}</span>}
                    {state.kind === "needs-mapping" && <span className="text-amber-700">Sends nothing until {state.roles.join(", ")} {state.roles.length > 1 ? "have" : "has"} addresses</span>}
                    {state.kind === "partial" && <span className="text-amber-700">Not to {state.missing.join(", ")} (no addresses)</span>}
                    {state.kind === "ready" && <span className="text-green-700">Can send</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="po-card p-4">
        <h2 className="mb-1 text-base font-semibold text-gray-900">The old roles here</h2>
        <p className="mb-4 text-sm text-gray-600">
          These roles do not exist in this ERP. Give each the addresses it should mail: pick an ERP login or type any address, one per line. A login that
          is switched off is never mailed. The creator and the contact email (rule 13) come from the PO itself. "Supplier" was a role of the company&apos;s own staff on the old site, not the suppliers.
        </p>
        <datalist id="po-notify-logins">
          {p.logins.map((l) => (
            <option key={l.email} value={l.email}>{`${l.name} (${l.role})`}</option>
          ))}
        </datalist>
        <div className="grid gap-4 md:grid-cols-2">
          {OLD_ROLES.map((role) => (
            <div key={role}>
              <label className="mb-1 block text-sm font-medium text-gray-800" htmlFor={`role-${role}`}>
                {role}
              </label>
              <textarea
                id={`role-${role}`}
                rows={3}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 font-mono text-xs focus:border-brand focus:outline-none"
                value={roles[role] ?? ""}
                disabled={!p.ready}
                onChange={(e) => setRoles((cur) => ({ ...cur, [role]: e.target.value }))}
              />
              <input
                list="po-notify-logins"
                placeholder="Add an ERP login…"
                aria-label={`Add an ERP login to ${role}`}
                className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-1.5 text-xs focus:border-brand focus:outline-none"
                disabled={!p.ready}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addLogin(role, e.currentTarget.value.trim());
                    e.currentTarget.value = "";
                  }
                }}
                onChange={(e) => {
                  if (p.logins.some((l) => l.email === e.target.value)) {
                    addLogin(role, e.target.value);
                    e.target.value = "";
                  }
                }}
              />
              {errors[role] && <p className="mt-1 text-xs text-red-600">{errors[role]}</p>}
              {(p.oldHolders[role] ?? []).length > 0 && (
                <p className="mt-1 text-xs text-gray-500">On the old site: {(p.oldHolders[role] ?? []).join(", ")}</p>
              )}
            </div>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="po-btn-primary" disabled={!p.ready || pending || !dirty} onClick={save}>
          {pending ? "Saving…" : "Save"}
        </button>
        {message && <span className={message.ok ? "text-sm text-green-700" : "text-sm text-red-600"}>{message.text}</span>}
        {p.stamp && (
          <span className="text-xs text-gray-500">
            Last changed {new Date(p.stamp.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
            {p.stamp.by ? ` by ${p.stamp.by}` : ""}
          </span>
        )}
      </div>

      <section className="po-card p-4">
        <h2 className="mb-3 text-base font-semibold text-gray-900">Latest sendings</h2>
        {p.recent.length === 0 ? (
          <p className="text-sm text-gray-500">Nothing sent yet.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="text-gray-500">
              <tr>
                <th className="py-1 pr-3">When</th>
                <th className="py-1 pr-3">Notification</th>
                <th className="py-1 pr-3">Record</th>
                <th className="py-1 pr-3">Status</th>
                <th className="py-1">To</th>
              </tr>
            </thead>
            <tbody>
              {p.recent.map((s, i) => (
                <tr key={i} className="border-t border-gray-100 align-top">
                  <td className="whitespace-nowrap py-1 pr-3">{new Date(s.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                  <td className="py-1 pr-3">{NOTIFY_RULES.find((r) => r.key === s.rule)?.name ?? s.rule}</td>
                  <td className="py-1 pr-3">
                    {s.doctype} {s.docName}
                  </td>
                  <td className="py-1 pr-3" title={s.error ?? undefined}>
                    {s.status}
                    {s.error ? ` — ${s.error}` : ""}
                  </td>
                  <td className="py-1">{s.recipients}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
