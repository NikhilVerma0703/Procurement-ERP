import Link from "next/link";
import { db } from "@/lib/purchase/server/db";
import { masterPath } from "@/lib/purchase/routes";
import type { Values } from "@/lib/purchase/masters/spec";

// Address and Contact's "Links ▾" (address.js / contact.js refresh, ERPNext 14 / Frappe 14; read from the old site's
// served scripts, 30-11-2026): one entry per row of the record's Links table, "Supplier: <name>", opening that
// record. A supplier opens its page here; a customer or company has no page here, so it is shown, not linked.
// Server component; a <details> disclosure, so no script.

export async function PartyLinksMenu({ values }: { values: Values }) {
  const rows = Array.isArray(values.links) ? values.links : [];
  const links = rows
    .map((r) => ({ doctype: typeof r.link_doctype === "string" ? r.link_doctype : "", name: typeof r.link_name === "string" ? r.link_name : "" }))
    .filter((l) => l.doctype && l.name);
  if (!links.length) return null;
  const suppliers = await db.purchaseSupplier.findMany({ where: { code: { in: links.filter((l) => l.doctype === "Supplier").map((l) => l.name) } }, select: { id: true, code: true } });
  const ids = new Map(suppliers.map((s) => [s.code, s.id]));
  return (
    <details className="relative">
      <summary className="po-btn-secondary cursor-pointer list-none">Links ▾</summary>
      <div role="menu" className="absolute right-0 top-full z-30 mt-1 min-w-48 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
        {links.map((l) => {
          const id = l.doctype === "Supplier" ? ids.get(l.name) : undefined;
          const label = `${l.doctype}: ${l.name}`;
          return id ? (
            <Link key={label} role="menuitem" href={masterPath("suppliers", id)} className="block whitespace-nowrap px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">{label}</Link>
          ) : (
            <span key={label} className="block whitespace-nowrap px-3 py-1.5 text-sm text-gray-400">{label}</span>
          );
        })}
      </div>
    </details>
  );
}
