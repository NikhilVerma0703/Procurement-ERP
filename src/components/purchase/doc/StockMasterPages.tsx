// The list pages of Stock › Settings that are not a plain list (30-11-2026; docs/purchase/16):
//   * a single DocType (Stock Settings, Item Variant Settings): its menu link opened the one record;
//   * Warehouse's Tree (?view=tree, from its List View ▾, as Item Group's): each warehouse's stock value
//     beside it (warehouse_tree.js).
// Server components; the stock gate first, as every Stock page.

import { notFound, redirect } from "next/navigation";
import { purchaseCan } from "@/lib/purchase/access";
import { docIdByName } from "@/lib/purchase/doc/list-data";
import type { DocScreen } from "@/lib/purchase/doc/screens";
import { warehouseTreeValues } from "@/lib/purchase/doc/stock-masters-rules";
import { formatCurrency } from "@/lib/purchase/format";
import { docRecordPath } from "@/lib/purchase/routes";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { STOCK_SETTINGS_USE } from "@/lib/purchase/stock/stock-settings";
import { ItemGroupTree } from "./ItemGroupTree";

/** A single DocType's list: its one record (loaded by scripts/0180), or a note that it is not here yet. */
export async function SingleDocPage({ screen }: { screen: DocScreen }) {
  await purchasePageGate(screen.gate ?? "stock");
  const id = await docIdByName(screen, screen.doctype);
  if (id) redirect(docRecordPath(screen.path, id));
  return (
    <>
      <PageHeader crumbs={["Stock", screen.card]} title={screen.doctype} />
      <section className="po-card p-6 text-[13px] text-gray-600">
        The old site&apos;s {screen.doctype} have not been loaded into this database yet (scripts/0180-purchase-stock-settings-masters.sql).
      </section>
    </>
  );
}

/** The Warehouse Tree: every warehouse, its stock value (with everything below it) beside it. */
export async function WarehouseTreePage({ screen }: { screen: DocScreen }) {
  if (screen.doctype !== "Warehouse") notFound();
  const gate = await purchasePageGate("stock");
  const [warehouses, values] = await Promise.all([
    db.purchaseWarehouse.findMany({ select: { id: true, code: true, parentCode: true, isGroup: true, company: { select: { code: true } } } }),
    db.$queryRaw<{ warehouse: string; value: number }[]>`SELECT warehouse_code AS warehouse, SUM(stock_value)::float8 AS value FROM purchase_bins GROUP BY warehouse_code`,
  ]);
  const rolled = warehouseTreeValues(
    warehouses.map((w) => ({ name: w.code, parent: w.parentCode })),
    new Map(values.map((v) => [v.warehouse, Number(v.value) || 0])),
  );
  return (
    <ItemGroupTree
      tree="warehouses"
      nodes={warehouses.map((w) => ({ id: w.id, name: w.code, parent: w.parentCode || null, isGroup: w.isGroup }))}
      basePath={screen.path}
      listHref={screen.path}
      canWrite={purchaseCan(gate.user, "stock")}
      values={Object.fromEntries([...rolled].map(([k, v]) => [k, formatCurrency(Math.abs(v), { symbol: "₹" })]))}
      newDocExtra={Object.fromEntries(warehouses.map((w) => [w.code, w.company?.code ? { company: w.company.code } : {}]))}
    />
  );
}

const USE_LABEL = { applied: "Applied", kept: "Kept (not applied)", waits: "Rule written, not yet called", missing: "Not applied yet" } as const;

/** Under the Stock Settings form: what this module does with each setting (stock/stock-settings.ts). */
export function StockSettingsUse() {
  return (
    <section className="po-card mt-4 overflow-x-auto p-3" aria-label="How each setting is used here">
      <h2 className="mb-2 text-sm font-semibold text-gray-800">How each setting is used in this ERP</h2>
      <table className="w-full text-[13px]">
        <thead className="text-left text-xs text-gray-500">
          <tr><th className="py-1 pr-3">Setting</th><th className="py-1 pr-3">Old site</th><th className="py-1 pr-3">Here</th><th className="py-1">Where</th></tr>
        </thead>
        <tbody>
          {STOCK_SETTINGS_USE.map((u) => (
            <tr key={u.field} className="border-t border-gray-100 align-top">
              <td className="py-1 pr-3">{u.label}</td>
              <td className="py-1 pr-3 text-gray-600">{u.old || "—"}</td>
              <td className={`py-1 pr-3 ${u.use === "missing" ? "text-amber-700" : u.use === "applied" ? "text-green-700" : "text-gray-600"}`}>{USE_LABEL[u.use]}</td>
              <td className="py-1 text-gray-600">{u.where}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
