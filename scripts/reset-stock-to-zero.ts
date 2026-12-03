// Sets every item's stock in every warehouse to zero, as Stock Reconciliations (the storekeeper's request,
// 03-12-2026: the balances had not been kept up to date, and a fresh count will be imported from Excel).
//
//   npx tsx --conditions=react-server scripts/reset-stock-to-zero.ts            # dry run: what would be reset
//   npx tsx --conditions=react-server scripts/reset-stock-to-zero.ts --apply    # post the reconciliations
//
// WHY RECONCILIATIONS, NOT AN UPDATE OF purchase_bins: a Bin is only a summary of the stock ledger. The
// reports read the ledger, and the next posting starts from the ledger's last balance, so a Bin set to 0
// by hand would show the old stock again in the reports and bring it back on the next receipt. A
// reconciliation adds one entry per item and warehouse that sets the balance to 0 (ERPNext's own way, as
// the old site's 305 reconciliations did), refreshes the Bins, deletes nothing, and can be cancelled.
//
// What is reset: every item and warehouse whose last ledger balance is not 0, as of now (posted at the
// site's clock, so no earlier entry is valued again). The row keeps the item's last valuation rate, so a
// later count imported without a rate still finds one. Ordered / requested / reserved quantities (open
// POs and Material Requests) are not stock and are left as they are.
//
// Two kinds of document, per warehouse, named MAT-RECO-<year>-#####:
//   * ordinary stock items go through the app's own save-and-submit (doc/doc-save.ts saveDoc), exactly as a
//     reconciliation typed on the form, in chunks of CHUNK rows so each stays within one transaction's time;
//     Supplier is the company itself, as on the old site's reconciliations (custom_supplier);
//   * items the form refuses — batch or serial numbered, disabled, end of life — are written and posted by
//     the same functions (stock/stock-reconciliation.ts) without that refusal: the reconciliation entry
//     sets the warehouse balance to 0 whatever the item (stock/ledger-engine.ts). Their batch-wise and
//     serial-number records are not touched.
// Refuses any database not on this machine (migrate/target.ts).
import { Prisma } from "@prisma/client";
import { siteDateTime } from "../src/lib/purchase/doc/store";
import { saveDoc } from "../src/lib/purchase/doc/doc-save";
import { screenOf } from "../src/lib/purchase/doc/screens";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { localDatabaseRefusal, prismaDatabaseUrl } from "../src/lib/purchase/migrate/target";
import { seriesKey } from "../src/lib/purchase/stock/receipt-meta";
import { nextInSeries } from "../src/lib/purchase/series-counter";
import { db } from "../src/lib/purchase/server/db";
import type { PurchaseUser } from "../src/lib/purchase/server/current-user";
import { postStockReconciliation, writeStockReconciliation } from "../src/lib/purchase/stock/stock-reconciliation";

const APPLY = process.argv.includes("--apply");
const CHUNK = 250;
const COMPANY = "Pacific Engineered Surfaces Private Limited";
const SERIES = "MAT-RECO-.YYYY.-";
const DESCRIPTION = "Stock reset to zero at the storekeeper's request (03-12-2026), before the fresh stock count is imported.";

type Pair = { item_code: string; warehouse_code: string; qty: number; rate: number; value: number; special: string | null };

async function main() {
  // The URL Prisma will use (the shell's, else .env), as scripts/require-local-database.ts reads it.
  const read = (file: string): string | null => {
    const p = join(process.cwd(), file);
    return existsSync(p) ? readFileSync(p, "utf8") : null;
  };
  const url = prismaDatabaseUrl(process.env, read) ?? "";
  const refusal = localDatabaseRefusal(url, "The stock reset");
  if (refusal) throw new Error(refusal);
  console.log(`Database: ${url.replace(/\/\/[^@]*@/, "//***@").replace(/\?.*$/, "")}`);

  // The last balance of every item and warehouse (stockBalanceAt's order), with why the form would refuse the item.
  const pairs = await db.$queryRaw<Pair[]>`
    WITH last AS (
      SELECT DISTINCT ON (item_code, warehouse_code) item_code, warehouse_code, qty_after_transaction::float8 AS qty,
             valuation_rate::float8 AS rate, stock_value::float8 AS value
      FROM purchase_stock_ledger_entries
      WHERE NOT is_cancelled AND doc_status <> 'Cancelled'
      ORDER BY item_code, warehouse_code, posting_date_time DESC, created_at DESC, erpnext_name DESC)
    SELECT l.*, CASE
        WHEN i.id IS NULL THEN 'no item master'
        WHEN COALESCE(i.legacy->>'has_batch_no', '0') = '1' OR COALESCE(i.legacy->>'has_serial_no', '0') = '1' THEN 'batch or serial'
        WHEN i.disabled THEN 'disabled'
        WHEN NOT i.is_stock_item THEN 'not a stock item'
        WHEN i.end_of_life IS NOT NULL AND i.end_of_life <> DATE '2099-12-31' AND i.end_of_life <= CURRENT_DATE THEN 'end of life'
        ELSE NULL END AS special
    FROM last l LEFT JOIN purchase_items i ON i.code = l.item_code
    WHERE l.qty <> 0
    ORDER BY l.warehouse_code, l.item_code`;

  const byWarehouse = new Map<string, Pair[]>();
  for (const p of pairs) byWarehouse.set(p.warehouse_code, [...(byWarehouse.get(p.warehouse_code) ?? []), p]);
  const sum = (ps: Pair[]) => ps.reduce((a, p) => a + p.value, 0);
  console.log(`\n${pairs.length} item-warehouse balances to set to 0, worth ₹${Math.round(sum(pairs)).toLocaleString("en-IN")}:`);
  for (const [wh, ps] of byWarehouse) {
    const sp = ps.filter((p) => p.special);
    console.log(`  ${wh.padEnd(30)} ${String(ps.length).padStart(5)} items  ₹${Math.round(sum(ps)).toLocaleString("en-IN").padStart(16)}${sp.length ? `   (${sp.length} the form refuses: ${[...new Set(sp.map((p) => p.special))].join(", ")})` : ""}`);
  }
  const negative = pairs.filter((p) => p.qty < 0);
  if (negative.length) console.log(`  ${negative.length} of them are negative.`);
  if (!APPLY) {
    console.log("\nDry run: nothing was changed. Run again with --apply to post the reconciliations.");
    return;
  }

  const login = await db.purchaseLogin.findFirst({ where: { role: "ADMIN", active: true }, orderBy: { createdAt: "asc" } });
  if (!login) throw new Error("No active ADMIN login to post the reconciliations as.");
  const user: PurchaseUser = { id: login.id, email: login.email, name: login.name, role: "ADMIN" };
  const screen = screenOf("Stock Reconciliation");
  if (!screen) throw new Error("The Stock Reconciliation screen is missing.");
  const company = await db.purchaseCompany.findUnique({ where: { code: COMPANY }, select: { legacy: true } });
  const cl = (company?.legacy ?? {}) as Record<string, string | null>;
  const header = (wh: string, today: string) => ({
    naming_series: SERIES, company: COMPANY, purpose: "Stock Reconciliation", posting_date: today, set_posting_time: 0,
    set_warehouse: wh, expense_account: cl.stock_adjustment_account ?? "", cost_center: cl.cost_center ?? "",
    custom_supplier: COMPANY, custom_description: DESCRIPTION,
  });
  const made: string[] = [];

  for (const [wh, ps] of byWarehouse) {
    const today = siteDateTime(new Date()).slice(0, 10);
    // Ordinary items: the form's own save and submit, a chunk at a time.
    const ordinary = ps.filter((p) => !p.special);
    for (let i = 0; i < ordinary.length; i += CHUNK) {
      const rows = ordinary.slice(i, i + CHUNK).map((p) => ({ item_code: p.item_code, warehouse: wh, qty: 0, valuation_rate: p.rate }));
      const r = await saveDoc(user, screen, { id: null, doc: { ...header(wh, today), items: rows }, modified: null, submit: true });
      if (!r.ok) throw new Error(`${wh}, rows ${i + 1}–${i + rows.length}: ${r.error}${r.fieldErrors ? ` ${JSON.stringify(r.fieldErrors)}` : ""}`);
      made.push(r.value.name);
      console.log(`  ${r.value.name}  ${wh}: ${rows.length} items set to 0`);
    }
    // Items the form refuses: the same writer and posting, without that refusal.
    const special = ps.filter((p) => p.special);
    if (!special.length) continue;
    const name = await db.$transaction(async (tx) => {
      const now = new Date();
      const stamp = siteDateTime(now);
      const { prefix, digits } = seriesKey(SERIES, now);
      const name = await nextInSeries(tx, prefix, digits);
      const items = await tx.purchaseItem.findMany({ where: { code: { in: special.map((p) => p.item_code) } }, select: { code: true, itemName: true, itemGroup: { select: { code: true } } } });
      const info = new Map(items.map((x) => [x.code, x]));
      const rows = special.map((p, k) => ({
        name: Math.random().toString(36).slice(2, 12), idx: String(k + 1), parent: name, parentfield: "items", parenttype: "Stock Reconciliation",
        docstatus: "1", owner: user.email, creation: stamp, modified: stamp, modified_by: user.email,
        item_code: p.item_code, item_name: info.get(p.item_code)?.itemName ?? "", item_group: info.get(p.item_code)?.itemGroup?.code ?? "", warehouse: wh,
        qty: "0", valuation_rate: String(p.rate), amount: "0", current_qty: String(p.qty), current_valuation_rate: String(p.rate),
        current_amount: String(p.value), quantity_difference: String(-p.qty), amount_difference: String(-p.value), allow_zero_valuation_rate: "0",
      }));
      const legacy = {
        ...header(wh, stamp.slice(0, 10)), name, owner: user.email, creation: stamp, modified: stamp, modified_by: user.email, docstatus: "1", idx: "0",
        posting_time: stamp.slice(11), difference_amount: String(-sum(special)), amended_from: null, items: rows,
      };
      await writeStockReconciliation(tx, null, name, legacy);
      await postStockReconciliation(tx, name, { ...legacy, items: rows }, { email: user.email, now }, false);
      await tx.purchaseDocEvent.create({
        data: {
          source: "app", doctype: "Stock Reconciliation", docName: name, kind: "VERSION", at: now, byEmail: user.email,
          data: { added: [], changed: [["docstatus", 0, 1]], removed: [], row_changed: [], data_import: null, updater_reference: null } as unknown as Prisma.InputJsonValue,
        },
      });
      return name;
    }, { timeout: 600_000 });
    made.push(name);
    console.log(`  ${name}  ${wh}: ${special.length} batch / serial / disabled items set to 0`);
  }

  // Every Bin's stock must now be 0, and every ledger balance.
  const [left] = await db.$queryRaw<{ bins: number; ledger: number }[]>`
    SELECT (SELECT count(*)::int FROM purchase_bins WHERE actual_qty <> 0 OR stock_value <> 0) AS bins,
           (SELECT count(*)::int FROM (SELECT DISTINCT ON (item_code, warehouse_code) qty_after_transaction AS q
              FROM purchase_stock_ledger_entries WHERE NOT is_cancelled AND doc_status <> 'Cancelled'
              ORDER BY item_code, warehouse_code, posting_date_time DESC, created_at DESC, erpnext_name DESC) t WHERE q <> 0) AS ledger`;
  console.log(`\n${made.length} reconciliations posted (${made[0]} … ${made[made.length - 1]}).`);
  console.log(`Left with stock: ${left.bins} Bins, ${left.ledger} ledger balances.`);
  if (left.bins || left.ledger) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
