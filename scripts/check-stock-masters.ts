// End-to-end check of Stock › Settings, Serial No and Batch and the Stock workspace's other reports (final
// comparison, 30-11-2026; docs/purchase/16) against this machine's database, through the server's own code:
// every new screen listed and opened, every report run (its defaults, then each filter), the masters saved,
// edited (doc/doc-save.ts with doc/stock-masters-save.ts) and refused deletion, Warehouse's Convert and Enable /
// Disable, and the Item page's and the workspace's queries. A delete that succeeds writes the ERP's action_log,
// which asks for the signed-in request, so its own records are removed with plain deletes at the end.
//
//   npx tsx scripts/check-stock-masters.ts      (local database only, with scripts/0180 run on it)

import { execFileSync } from "node:child_process";
import type { PurchaseUser } from "@/lib/purchase/server/current-user";
import { db } from "@/lib/purchase/server/db";
import { deleteDoc, saveDoc } from "@/lib/purchase/doc/doc-save";
import { listDocs, loadDoc } from "@/lib/purchase/doc/list-data";
import { DOC_SCREENS } from "@/lib/purchase/doc/screens";
import { STOCK_MASTER_SCREENS } from "@/lib/purchase/doc/screens-stock";
import { warehouseButton } from "@/lib/purchase/doc/stock-masters-save";
import { linkHrefs } from "@/lib/purchase/doc/link-hrefs";
import { childLayoutsOf, layoutOf } from "@/lib/purchase/doc/screens";
import { runStockMoreReport, STOCK_MORE_REPORTS, stockMoreToday } from "@/lib/purchase/stock/reports-stock-more-data";

execFileSync(process.execPath, ["--import", "tsx", "scripts/require-local-database.ts", "check-stock-masters"], { stdio: "inherit" });

const user = { id: "stock-masters-check", email: "stock-masters.check@procurement.local", name: "Stock Masters Check", role: "STORE" } as unknown as PurchaseUser;
const screen = (doctype: string) => DOC_SCREENS.find((s) => s.doctype === doctype)!;
let passed = 0;
const failed: string[] = [];
const check = (label: string, ok: boolean, detail = "") => {
  if (ok) passed++;
  else failed.push(`${label}${detail ? ` — ${detail}` : ""}`);
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}${!ok && detail ? ` — ${detail}` : ""}`);
};
const attempt = async (label: string, run: () => Promise<unknown>) => {
  try {
    await run();
    check(label, true);
  } catch (e) {
    check(label, false, e instanceof Error ? e.message.split("\n").slice(-3).join(" ") : String(e));
  }
};
const save = (doctype: string, doc: Record<string, unknown>, id: string | null = null, modified: string | null = null) => saveDoc(user, screen(doctype), { id, doc, modified });
const legacy = async (table: string, id: string) => ((await db.$queryRawUnsafe<{ legacy: Record<string, unknown> }[]>(`SELECT legacy FROM ${table} WHERE id = $1`, id))[0]?.legacy ?? {}) as Record<string, unknown>;

(async () => {
  const today = stockMoreToday();
  console.log("Screens: list and open");
  for (const s of STOCK_MASTER_SCREENS) {
    await attempt(`${s.doctype}: list, open its first record, its links`, async () => {
      const { rows } = await listDocs(s, { filters: [], sort: s.sort.field, order: s.sort.order, limit: 20, pageLength: 20, exact: true } as never);
      if (rows[0]) {
        const d = await loadDoc(s, rows[0].id);
        if (!d) throw new Error("not loaded");
        await linkHrefs(layoutOf(s), d.doc, childLayoutsOf(s));
      }
    });
  }

  console.log("Reports: defaults, then each filter");
  for (const r of STOCK_MORE_REPORTS) {
    const values = { ...r.defaults(today) } as Record<string, string | null>;
    const sample: Record<string, string> = { item_code: "RM-B", item: r.key === "itemVariantDetails" ? "T" : "RM-B", warehouse: "Stores - PESPL", batch_no: "B1", item_group: "All Item Groups", brand: "styrene", price_list: "Standard Buying", name: "S-", warehouse_type: "Transit", range: "Weekly", value_quantity: "Quantity", page_length: "100", items: "All Items" };
    for (const f of r.filters(today)) if (!values[f.name] && "required" in f && f.required) values[f.name] = sample[f.name] ?? null;
    await attempt(`${r.title}: defaults`, async () => {
      const a = await runStockMoreReport(db, r, values, today);
      if (a.refusal && !/Please select either|does not belong/.test(a.refusal)) throw new Error(a.refusal);
    });
    for (const f of r.filters(today)) {
      if (!sample[f.name]) continue;
      await attempt(`${r.title}: ${f.label}`, async () => {
        const a = await runStockMoreReport(db, r, { ...values, [f.name]: sample[f.name] }, today);
        if (a.refusal && !/Please select either|does not belong/.test(a.refusal)) throw new Error(a.refusal);
      });
    }
  }
  const bw = await runStockMoreReport(db, STOCK_MORE_REPORTS.find((r) => r.key === "batchWiseBalanceHistory")!, { company: "Pacific Engineered Surfaces Private Limited", from_date: "2026-04-01", to_date: today, item_code: "RM-B" }, today);
  check("Batch-Wise Balance History gives B1's 10", bw.rows.length === 1 && bw.rows[0].balQty === 10, JSON.stringify(bw.rows));
  const sh = await runStockMoreReport(db, STOCK_MORE_REPORTS.find((r) => r.key === "itemShortageReport")!, { company: "Pacific Engineered Surfaces Private Limited" }, today);
  check("Item Shortage Report lists RM-B at -2", sh.rows.length === 1 && sh.rows[0].projectedQty === -2, JSON.stringify(sh.rows));
  const ivd = await runStockMoreReport(db, STOCK_MORE_REPORTS.find((r) => r.key === "itemVariantDetails")!, { item: "T" }, today);
  check("Item Variant Details lists T-BL, Black", ivd.rows.length === 1 && ivd.rows[0].attr_colour === "Black", JSON.stringify(ivd.rows));

  const made: { doctype: string; id: string }[] = [];
  try {
    console.log("Warehouse");
    const g = await save("Warehouse", { __islocal: 1, warehouse_name: "ZZ Group", is_group: 1, parent_warehouse: "All Warehouses - PESPL", company: "Pacific Engineered Surfaces Private Limited" });
    check("a group under All Warehouses, named with the company's abbreviation", g.ok && g.value.name === "ZZ Group - PESPL", g.ok ? g.value.name : g.error);
    if (g.ok) made.push({ doctype: "Warehouse", id: g.value.id });
    const c = await save("Warehouse", { __islocal: 1, warehouse_name: "ZZ Child", parent_warehouse: "ZZ Group - PESPL", company: "Pacific Engineered Surfaces Private Limited" });
    check("a child under it", c.ok, c.ok ? "" : c.error);
    if (c.ok) made.unshift({ doctype: "Warehouse", id: c.value.id });
    const nums = Object.fromEntries((await db.$queryRaw<{ code: string; l: string; r: string }[]>`SELECT code, legacy->>'lft' l, legacy->>'rgt' r FROM purchase_warehouses`).map((w) => [w.code, `${w.l}-${w.r}`]));
    check("the tree renumbered: new ones last under the group, the others shifted, none lost", nums["Stores - PESPL"] === "2-3" && nums["Mixer - PESPL"] === "4-5" && nums["ZZ Group - PESPL"] === "6-9" && nums["ZZ Child - PESPL"] === "7-8" && nums["All Warehouses - PESPL"] === "1-10" && nums["Scrap - PESPL"] === "11-12", JSON.stringify(nums));
    const bad = await save("Warehouse", { __islocal: 1, warehouse_name: "ZZ Bad", parent_warehouse: "Stores - PESPL", company: "Pacific Engineered Surfaces Private Limited" });
    check("refuses a parent that is not a group", !bad.ok && /is not a group/.test(bad.error), bad.ok ? "saved" : bad.error);
    const conv = await warehouseButton(user, (await db.purchaseWarehouse.findUnique({ where: { code: "Stores - PESPL" } }))!.id, "warehouseConvert");
    check("Convert to Group refused for a warehouse with ledger entries", !conv.ok && /existing transaction can not be converted to group/.test(conv.error), conv.ok ? "converted" : conv.error);
    const conv2 = await warehouseButton(user, (await db.purchaseWarehouse.findUnique({ where: { code: "ZZ Group - PESPL" } }))!.id, "warehouseConvert");
    check("Convert to Ledger refused for a group with children", !conv2.ok && /child nodes cannot be converted/.test(conv2.error), conv2.ok ? "converted" : conv2.error);
    if (c.ok) {
      const t = await warehouseButton(user, c.value.id, "warehouseToggle");
      check("Disable, then Enable", t.ok && (await db.purchaseWarehouse.findUnique({ where: { id: c.value.id } }))!.disabled === true && (await warehouseButton(user, c.value.id, "warehouseToggle")).ok);
    }
    const del = await deleteDoc(user, screen("Warehouse"), "wh1");
    check("refuses deleting Stores (stock in it)", !del.ok && /quantity exists for Item RM-B/.test(del.error), del.ok ? "deleted" : del.error);

    console.log("UOM");
    const u = await save("UOM", { __islocal: 1, uom_name: "ZZ Unit", must_be_whole_number: 1 });
    check("a new UOM", u.ok && u.value.id === "ZZ Unit", u.ok ? u.value.id : u.error);
    if (u.ok) {
      const e = await save("UOM", { enabled: 0 }, u.value.id, u.value.modified);
      check("edited (disabled), twice without reloading", e.ok && (await save("UOM", { enabled: 1 }, u.value.id, e.ok ? e.value.modified : null)).ok, e.ok ? "" : e.error);
      made.push({ doctype: "UOM", id: u.value.id });
    }
    const ud = await deleteDoc(user, screen("UOM"), "Kg");
    check("refuses deleting a UOM an item uses", !ud.ok && /linked with Item/.test(ud.error), ud.ok ? "deleted" : ud.error);

    console.log("Item Attribute");
    const a = await save("Item Attribute", { __islocal: 1, attribute_name: "ZZ Finish", item_attribute_values: [{ attribute_value: "Matt", abbr: "MT" }, { attribute_value: "Gloss", abbr: "GL" }] });
    check("a new attribute with two values", a.ok, a.ok ? "" : a.error);
    if (a.ok) made.push({ doctype: "Item Attribute", id: a.value.id });
    const dup = await save("Item Attribute", { __islocal: 1, attribute_name: "ZZ Dup", item_attribute_values: [{ attribute_value: "A", abbr: "A" }, { attribute_value: "a", abbr: "B" }] });
    check("refuses a value twice", !dup.ok && /must appear only once/.test(dup.error), dup.ok ? "saved" : dup.error);
    const colour = (await loadDoc(screen("Item Attribute"), "at1"))!;
    const drop = await save("Item Attribute", { item_attribute_values: [{ attribute_value: "Red", abbr: "RD" }] }, "at1", String(colour.doc.modified ?? ""));
    check("refuses dropping a value a variant uses", !drop.ok && /already assigned to an existing Item T-BL/.test(drop.error), drop.ok ? "saved" : drop.error);

    console.log("Batch and Serial No");
    const b = await save("Batch", { __islocal: 1, batch_id: "ZZ-B", item: "RM-B", manufacturing_date: "2026-11-01" });
    check("a new batch of a batch item (batch-wise valuation set)", b.ok && (await legacy("purchase_batches", b.value.id)).use_batchwise_valuation === "1", b.ok ? "" : b.error);
    if (b.ok) made.push({ doctype: "Batch", id: b.value.id });
    const bb = await save("Batch", { __islocal: 1, batch_id: "ZZ-B2", item: "SN-1" });
    check("refuses an item without batches", !bb.ok && /cannot have Batch/.test(bb.error), bb.ok ? "saved" : bb.error);
    const bd = await deleteDoc(user, screen("Batch"), "bt1");
    check("refuses deleting a batch the ledger names", !bd.ok && /linked with Stock Ledger Entry/.test(bd.error), bd.ok ? "deleted" : bd.error);
    const s = await save("Serial No", { __islocal: 1, serial_no: "ZZ-S", item_code: "SN-1", company: "Pacific Engineered Surfaces Private Limited", custom_length: "3200" });
    check("a new serial no: Inactive, the item's name taken", s.ok && (await legacy("purchase_serial_nos", s.value.id)).status === "Inactive" && (await legacy("purchase_serial_nos", s.value.id)).item_name === "Slab", s.ok ? "" : s.error);
    if (s.ok) made.push({ doctype: "Serial No", id: s.value.id });
    const sw = await save("Serial No", { __islocal: 1, serial_no: "ZZ-S2", item_code: "SN-1", warehouse: "Stores - PESPL", company: "Pacific Engineered Surfaces Private Limited" });
    check("a warehouse sent for a new one is not kept (read only: only a stock transaction gives one)", sw.ok && !(await legacy("purchase_serial_nos", sw.value.id)).warehouse, sw.ok ? "" : sw.error);
    if (sw.ok) made.push({ doctype: "Serial No", id: sw.value.id });

    console.log("Brand and UOM Conversion Factor (0180's records)");
    const br = await save("Brand", { __islocal: 1, brand: "ZZ Brand" });
    check("a new brand", br.ok, br.ok ? "" : br.error);
    if (br.ok) made.push({ doctype: "Brand", id: br.value.id });
    const cf = await save("UOM Conversion Factor", { __islocal: 1, category: "Length", from_uom: "Meter", to_uom: "Barleycorn", value: 118.11 });
    check("a new conversion factor follows the old ones: MAT-UOM-CNV-00236", cf.ok && cf.value.name === "MAT-UOM-CNV-00236", cf.ok ? cf.value.name : cf.error);
    if (cf.ok) made.push({ doctype: "UOM Conversion Factor", id: cf.value.id });

    console.log("Item page and workspace queries");
    const { connectionCounts } = await import("@/components/purchase/masters/ItemStockDashboard");
    const counts = await connectionCounts("RM-B", true);
    check("the Item dashboard's counts (Batch 2 with the one just made, Purchase Order 0)", counts.Batch === 2 && counts["Purchase Order"] === 0, JSON.stringify(counts));
    check("a buyer's dashboard asks the Purchase Order count alone", JSON.stringify(Object.keys(await connectionCounts("RM-B", false))) === '["Purchase Order"]');
    const { loadStockWorkspace } = await import("@/lib/purchase/stock/stock-workspace-data");
    const ws = await loadStockWorkspace(db, today);
    check("the workspace's cards and charts", ws.items >= 4 && ws.stockValue === 200 && ws.shortage.length === 1, JSON.stringify({ items: ws.items, value: ws.stockValue, shortage: ws.shortage }));
  } finally {
    // Plain deletes (a delete through deleteDoc writes action_log, which needs the request): this check's own records.
    const ids = (d: string) => made.filter((m) => m.doctype === d).map((m) => m.id);
    await db.purchaseWarehouse.deleteMany({ where: { id: { in: ids("Warehouse") } } });
    await db.purchaseUom.deleteMany({ where: { name: { in: ids("UOM") } } });
    await db.purchaseItemAttribute.deleteMany({ where: { id: { in: ids("Item Attribute") } } });
    await db.purchaseBatch.deleteMany({ where: { id: { in: ids("Batch") } } });
    await db.purchaseSerialNo.deleteMany({ where: { id: { in: ids("Serial No") } } });
    await db.purchaseDocument.deleteMany({ where: { id: { in: [...ids("Brand"), ...ids("UOM Conversion Factor")] } } });
    await db.$executeRaw`DELETE FROM purchase_doc_events WHERE by_email = ${user.email}`;
    await db.purchaseNamingSeries.updateMany({ where: { prefix: "MAT-UOM-CNV-" }, data: { current: 235 } });
  }
  console.log(`\n${passed} passed, ${failed.length} failed`);
  for (const f of failed) console.log(`  ✗ ${f}`);
  await db.$disconnect();
  process.exit(failed.length ? 1 : 0);
})();
