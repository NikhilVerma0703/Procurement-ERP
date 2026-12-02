// The top-up from the old site's Excel export (30 Nov 2026; migrate/topup.ts). The pure plan on made-up rows, and,
// with TOPUP_LOCAL_DB_URL (a LOCAL database with the schema pushed), the whole run: a 25 Nov load, work done here
// since, a later export with new, changed and deleted rows, the top-up's one transaction, and a second run that
// finds nothing left to do.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, INSERT_ORDER, type Built } from "@/lib/purchase/migrate/build";
import { importId, SOURCE_UTC_OFFSET_MINUTES } from "@/lib/purchase/migrate/convert";
import type { DumpTable, Row } from "@/lib/purchase/migrate/dump";
import { DELEGATE, loadAll } from "@/lib/purchase/migrate/load";
import {
  INSERT_ONLY, planTopup, stateOf, tableMetas, topupCheck, topupStatements, versionOf, type DbState, type Executor, type Key, type RowState,
} from "@/lib/purchase/migrate/topup";

const metas = tableMetas(DELEGATE);
const t = (rows: Row[]): DumpTable => ({ columns: [], rows, scanned: rows.length });
const at = (m: string) => ({ creation: "2026-11-20 10:00:00", modified: m });
const OLD = "2026-11-24 10:00:00.000000";
const NEW = "2026-11-29 16:00:00.000000";

/** The old site on 25 Nov, and again on 30 Nov (`later`): PO-3 new, PO-1 changed (a row changed, one added, one gone), PO-2 changed, a new ledger entry. */
function dump(later: boolean): Map<string, DumpTable> {
  const po = (name: string, modified: string, extra: Row = {}) => ({ name, supplier: "Acme", transaction_date: "2026-11-24", schedule_date: "2026-11-25", company: "X", currency: "INR", docstatus: "1", grand_total: "100", ...at(modified), ...extra });
  const poi = (name: string, parent: string, qty: string, modified: string) => ({ name, parent, parenttype: "Purchase Order", parentfield: "items", idx: "1", item_code: "RM-1", qty, uom: "Nos", stock_uom: "Nos", ...at(modified) });
  return new Map<string, DumpTable>([
    ["tabCompany", t([{ name: "X", abbr: "X", ...at(OLD) }])],
    ["tabSupplier", t([{ name: "Acme", supplier_name: "Acme", ...at(OLD) }, ...(later ? [{ name: "Newco", supplier_name: "Newco", ...at(NEW) }] : [])])],
    ["tabItem", t([{ name: "RM-1", item_code: "RM-1", item_name: "RM 1", stock_uom: "Nos", ...at(OLD) }])],
    ["tabPurchase Order", t([
      po("PUR-ORD/25-26/02560", later ? NEW : OLD, later ? { grand_total: "150" } : {}),
      po("PUR-ORD/25-26/02561", later ? NEW : OLD),
      ...(later ? [po("PUR-ORD/25-26/02567", NEW, { supplier: "Newco" })] : []),
    ])],
    ["tabPurchase Order Item", t([
      poi("poi-a", "PUR-ORD/25-26/02560", later ? "15" : "10", later ? NEW : OLD),
      ...(later ? [poi("poi-c", "PUR-ORD/25-26/02560", "5", NEW)] : [poi("poi-b", "PUR-ORD/25-26/02560", "1", OLD)]),
      poi("poi-d", "PUR-ORD/25-26/02561", "1", later ? NEW : OLD),
      ...(later ? [poi("poi-e", "PUR-ORD/25-26/02567", "3", NEW)] : []),
    ])],
    ["tabStock Ledger Entry", t([
      { name: "SLE-1", item_code: "RM-1", warehouse: "W", posting_date: "2026-11-24", posting_time: "11:00:00", voucher_type: "Purchase Receipt", voucher_no: "PR-1", actual_qty: "1", company: "X", is_cancelled: "0", ...at(OLD) },
      ...(later ? [{ name: "SLE-2", item_code: "RM-1", warehouse: "W", posting_date: "2026-11-29", posting_time: "11:00:00", voucher_type: "Purchase Receipt", voucher_no: "PR-2", actual_qty: "2", company: "X", is_cancelled: "0", ...at(NEW) }] : []),
    ])],
  ]);
}

const PO1 = importId("po", "PUR-ORD/25-26/02560");
const PO2 = importId("po", "PUR-ORD/25-26/02561");
const PO3 = importId("po", "PUR-ORD/25-26/02567");

describe("the plan (pure)", () => {
  const before = build(dump(false));
  const after = build(dump(true));
  /** The database after the 25 Nov load: every row of `before`, PO-2 saved here since. */
  function loaded(touched: Set<string> = new Set([PO2])): DbState {
    const rows = new Map<Key, Map<string, RowState>>();
    for (const key of INSERT_ORDER) {
      const meta = metas.get(key)!;
      const m = new Map<string, RowState>();
      for (const r of before[key] as unknown as Record<string, unknown>[]) {
        const pk = String(r[meta.pk.field]);
        m.set(pk, { version: versionOf(r), touched: touched.has(pk), imported: true, parentId: meta.parent ? String(r[meta.parent.field]) : undefined });
      }
      rows.set(key, m);
    }
    return { rows, taken: new Map() };
  }
  const plan = planTopup(after, metas, loaded());

  it("adds the new PO, its row and its supplier; never a row twice", () => {
    expect(plan.get("orders")!.add.map((r) => r.id)).toEqual([PO3]);
    expect(plan.get("orderItems")!.add.map((r) => r.erpnextName).sort()).toEqual(["poi-c", "poi-e"]);
    expect(plan.get("suppliers")!.add.map((r) => r.code)).toEqual(["Newco"]);
    expect(plan.get("stockLedgerEntries")!.add.map((r) => r.erpnextName)).toEqual(["SLE-2"]);
  });

  it("updates a PO the old site changed and nobody touched here; its row the export no longer has goes", () => {
    expect(plan.get("orders")!.update.map((r) => r.id)).toEqual([PO1]);
    expect(plan.get("orderItems")!.update.map((r) => r.erpnextName)).toEqual(["poi-a"]);
    expect(plan.get("orderItems")!.remove).toEqual([importId("poi", "poi-b")]);
  });

  it("leaves a PO changed on both sides as a conflict, and its rows alone", () => {
    expect(plan.get("orders")!.conflicts.map((c) => c.name)).toEqual(["PUR-ORD/25-26/02561"]);
    expect(plan.get("orderItems")!.update.map((r) => r.erpnextName)).not.toContain("poi-d");
    expect(plan.get("orderItems")!.skipped).toBe(1);
  });

  it("a name another record holds here is a conflict, not a second record", () => {
    const s = loaded();
    s.taken.set("orders", new Map([["number=PUR-ORD/25-26/02567", "number held by cuid123"]]));
    const p = planTopup(after, metas, s);
    expect(p.get("orders")!.add).toEqual([]);
    expect(p.get("orders")!.conflicts.find((c) => c.id === PO3)!.why).toMatch(/already used here/);
    expect(p.get("orderItems")!.add.map((r) => r.erpnextName)).toEqual(["poi-c"]); // PO-3's row waits with it
  });

  it("the module's own tables are only ever added to", () => {
    for (const k of ["users", "orderEvents", "docEvents", "attachments", "likes"] as Key[]) expect(INSERT_ONLY.has(k)).toBe(true);
  });

  it("the same export twice: nothing to do", () => {
    const again = planTopup(before, metas, loaded(new Set()));
    for (const [k, p] of again) expect([k, p.add.length + p.update.length + p.remove.length + p.conflicts.length]).toEqual([k, 0]);
  });
});

const DB = process.env.TOPUP_LOCAL_DB_URL;
describe.skipIf(!DB)("the top-up on a local database", () => {
  let db: PrismaClient;
  const exec = (): Executor => ({
    query: (sql, params) => db.$queryRawUnsafe(sql, ...params),
    transaction: (st) => db.$transaction(async (tx) => {
      const out: Record<string, unknown>[][] = [];
      for (const s of st) out.push(await tx.$queryRawUnsafe(s.query, ...s.params));
      return out;
    }),
  });
  let since: Date;
  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url: DB } } });
    await loadAll(db, build(dump(false)), () => {});
    since = new Date();
    await db.purchaseImportRun.create({ data: { sourceFile: "25 Nov.xlsx", sourceSha256: "x", status: "differences", finishedAt: since } });
    await new Promise((r) => setTimeout(r, 20));
    // Work done here since: PO-2 saved, a PO raised here, a comment on PO-1.
    await db.purchaseOrder.update({ where: { id: PO2 }, data: { title: "edited here" } });
    // A PO raised here: PO-1's row under a new id and number, with no legacy (as the PO form writes one).
    await db.$executeRawUnsafe(`CREATE TEMP TABLE made_here AS SELECT * FROM purchase_orders WHERE id = '${PO1}'`);
    await db.$executeRawUnsafe(`UPDATE made_here SET id = 'made-here-1', number = 'PUR-ORD/26-27/02563', legacy = NULL, updated_at = now()`);
    await db.$executeRawUnsafe(`INSERT INTO purchase_orders SELECT * FROM made_here`);
    await db.purchaseOrderEvent.create({ data: { source: "app", orderId: PO1, orderNumber: "PUR-ORD/25-26/02560", kind: "COMMENT", at: new Date(), byEmail: "a@b.c", content: "hello" } as never });
  });
  afterAll(async () => db?.$disconnect());

  it("adds, updates and keeps as the plan says, in one transaction, and a second run does nothing", async () => {
    const after = build(dump(true));
    const state = await stateOf(exec(), after, metas, since, SOURCE_UTC_OFFSET_MINUTES);
    const plan = planTopup(after, metas, state);
    expect(plan.get("orders")!.add.map((r) => r.id)).toEqual([PO3]);
    expect(plan.get("orders")!.update.map((r) => r.id)).toEqual([PO1]);
    expect(plan.get("orders")!.conflicts.map((c) => c.id)).toEqual([PO2]);
    const results = await exec().transaction([...topupStatements(plan, metas), topupCheck(plan, metas)]);
    expect(results[results.length - 1]).toEqual([{ check: "ok" }]);

    const pos = await db.purchaseOrder.findMany({ select: { number: true, title: true, grandTotal: true }, orderBy: { number: "asc" } });
    expect(pos.map((p) => p.number)).toEqual(["PUR-ORD/25-26/02560", "PUR-ORD/25-26/02561", "PUR-ORD/25-26/02567", "PUR-ORD/26-27/02563"]);
    expect(String(pos[0].grandTotal)).toBe("150");
    expect(pos[1].title).toBe("edited here"); // the conflict: not overwritten
    const items = await db.purchaseOrderItem.findMany({ where: { orderId: PO1 }, select: { erpnextName: true, qty: true }, orderBy: { erpnextName: "asc" } });
    expect(items.map((i) => [i.erpnextName, String(i.qty)])).toEqual([["poi-a", "15"], ["poi-c", "5"]]);
    expect(await db.purchaseOrderEvent.count({ where: { source: "app" } })).toBe(1);
    expect(await db.purchaseStockLedgerEntry.count()).toBe(2);
    const series = await db.purchaseNamingSeries.findMany();
    expect(series.find((s) => s.prefix === "PUR-ORD/25-26/")?.current).toBeGreaterThanOrEqual(2567);
    expect(series.find((s) => s.prefix === "PUR-ORD/26-27/")?.current).toBeGreaterThanOrEqual(2563);

    const again = planTopup(after, metas, await stateOf(exec(), after, metas, since, SOURCE_UTC_OFFSET_MINUTES));
    for (const [k, p] of again) {
      if (k === "orders") expect(p.conflicts.map((c) => c.id)).toEqual([PO2]);
      expect([k, p.add.length, p.update.length, p.remove.length]).toEqual([k, 0, 0, 0]);
    }
  });
});

export type { Built };
