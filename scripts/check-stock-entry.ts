// Checks a Stock Entry's submission end to end (stock/stock-entry.ts, 30-11-2026) inside a transaction that
// is rolled back: a Material Issue of an item in stock is validated, written and posted — its rows' Basic
// Rate must be what the FIFO queue gave the ledger entry, the item's Bin must fall by the quantity — then a
// Material Receipt back in, then the Issue cancelled. Nothing is kept.
//
//   npx tsx --conditions=react-server scripts/check-stock-entry.ts [item] [warehouse]
import { db } from "../src/lib/purchase/server/db";
import { postStockEntry, validateStockEntry, writeStockEntry } from "../src/lib/purchase/stock/stock-entry";

class Rollback extends Error {}
const item = process.argv[2] ?? "Cotton Gloves";
const warehouse = process.argv[3] ?? "Stores - PESPL";
const who = { email: "check@procurement.local", now: new Date(), stamp: "2026-11-30 12:00:00.000000" };
const company = "Pacific Engineered Surfaces Private Limited";

async function main() {
  const failures: string[] = [];
  const expect = (ok: boolean, what: string) => (ok ? console.log(`  ok  ${what}`) : (failures.push(what), console.log(`  FAIL ${what}`)));
  try {
    await db.$transaction(
      async (tx) => {
        const bin0 = await tx.purchaseBin.findFirst({ where: { itemCode: item, warehouseCode: warehouse } });
        const before = Number(bin0?.actualQty ?? 0);
        console.log(`${item} in ${warehouse}: ${before}`);

        const issue: Record<string, unknown> = {
          name: "MAT-STE/CHECK/1", docstatus: 1, stock_entry_type: "Material Issue", company, from_warehouse: warehouse, naming_series: "MAT-STE/24-25/",
          items: [{ name: "chk1", idx: 1, item_code: item, qty: 2, uom: "", conversion_factor: 0 }],
        };
        await validateStockEntry(tx, issue, { submitting: true });
        const row = (issue.items as Record<string, unknown>[])[0];
        await writeStockEntry(tx, null, { ...issue, items: issue.items });
        await postStockEntry(tx, "MAT-STE/CHECK/1", issue, who, false);
        const sle = await tx.purchaseStockLedgerEntry.findFirst({ where: { voucherNo: "MAT-STE/CHECK/1" } });
        const bin1 = await tx.purchaseBin.findFirst({ where: { itemCode: item, warehouseCode: warehouse } });
        expect(row.s_warehouse === warehouse && !row.t_warehouse, "a Material Issue's row takes the source warehouse, no target");
        expect(Math.abs(Number(sle?.actualQty) + 2) < 1e-9, "the ledger entry takes 2 out");
        expect(Math.abs(-Number(sle?.stockValueDifference) - Number(row.basic_amount)) < 0.01, `the row's Basic Amount (${row.basic_amount}) = the value the FIFO queue gave out (${-Number(sle?.stockValueDifference)})`);
        expect(Math.abs(Number(bin1?.actualQty) - (before - 2)) < 1e-9, `the Bin falls by 2 (${bin1?.actualQty})`);
        expect(Number(issue.total_outgoing_value) === Number(row.amount) && Number(issue.value_difference) === -Number(row.amount), "the totals");

        const receipt: Record<string, unknown> = {
          name: "MAT-STE/CHECK/2", docstatus: 1, stock_entry_type: "Material Receipt", company, to_warehouse: warehouse, naming_series: "MAT-STE/24-25/",
          items: [{ name: "chk2", idx: 1, item_code: item, qty: 3, basic_rate: 7.5, uom: "", conversion_factor: 0 }],
        };
        await validateStockEntry(tx, receipt, { submitting: true });
        await writeStockEntry(tx, null, receipt);
        await postStockEntry(tx, "MAT-STE/CHECK/2", receipt, who, false);
        const r = (receipt.items as Record<string, unknown>[])[0];
        const sle2 = await tx.purchaseStockLedgerEntry.findFirst({ where: { voucherNo: "MAT-STE/CHECK/2" } });
        expect(r.t_warehouse === warehouse && !r.s_warehouse, "a Material Receipt's row takes the target warehouse, no source");
        expect(Number(sle2?.incomingRate) === 7.5 && Number(sle2?.actualQty) === 3, "the receipt comes in at its typed rate");

        await postStockEntry(tx, "MAT-STE/CHECK/1", { ...issue, docstatus: 2 }, who, true);
        const bin2 = await tx.purchaseBin.findFirst({ where: { itemCode: item, warehouseCode: warehouse } });
        expect(Math.abs(Number(bin2?.actualQty) - (before + 3)) < 1e-9, `cancelling the issue gives the 2 back (${bin2?.actualQty})`);

        let refused = "";
        try {
          await validateStockEntry(tx, { stock_entry_type: "Manufacture", company, items: [] }, { submitting: false });
        } catch (e) {
          refused = e instanceof Error ? e.message : "";
        }
        expect(refused.startsWith("A Manufacture entry is made from a Work Order"), "a Manufacture entry is refused here");
        throw new Rollback();
      },
      { timeout: 120_000 },
    );
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  console.log(failures.length ? `${failures.length} failed` : "all passed (rolled back: nothing kept)");
  await db.$disconnect();
  process.exit(failures.length ? 1 : 0);
}

void main();
