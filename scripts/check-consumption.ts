// Checks Stock Consumption end to end (lib/purchase/stock/consumption.ts, owner 03-12-2026) through the same
// generic save the screen uses: 450 Kg received (a Material Receipt) → the Bin reads +450; 35 Kg consumed by a
// department → the Bin reads 415 and the entry carries the department and batch; consuming more than the stock is
// refused and changes nothing; cancelling the consumption gives the 35 back. Every step COMMITS (the generic save
// opens its own transaction), so it runs only on a rehearsal copy — a database whose name contains "rehearsal":
//
//   createdb … procurement_erp_rehearsal && pg_restore -d …/procurement_erp_rehearsal <backup>
//   DATABASE_URL=…/procurement_erp_rehearsal npx tsx --conditions=react-server scripts/check-consumption.ts [item] [warehouse]
import { changeDocStatus, saveDoc } from "../src/lib/purchase/doc/doc-save";
import { DOC_SCREENS } from "../src/lib/purchase/doc/screens";
import { db } from "../src/lib/purchase/server/db";
import type { PurchaseUser } from "../src/lib/purchase/server/current-user";
import { companyOfWarehouse, consumptionSchema, consumptionStockEntry, recentConsumption } from "../src/lib/purchase/stock/consumption";

const item = process.argv[2] ?? "ATH POWDER";
const warehouse = process.argv[3] ?? "Raw Material - PESPL";
const user: PurchaseUser = { id: "check", email: "check@procurement.local", name: "Consumption check", role: "ADMIN" };
const screen = DOC_SCREENS.find((s) => s.key === "stockEntries")!;
const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

async function main() {
  const dbName = String(process.env.DATABASE_URL ?? "").replace(/\?.*$/, "").split("/").pop() ?? "";
  if (!dbName.includes("rehearsal")) throw new Error(`Refused: this check commits entries, so it runs only on a rehearsal copy (DATABASE_URL names "${dbName || "nothing"}").`);
  const failures: string[] = [];
  const expect = (ok: boolean, what: string) => (ok ? console.log(`  ok  ${what}`) : (failures.push(what), console.log(`  FAIL ${what}`)));
  const binQty = async () => Number((await db.purchaseBin.findFirst({ where: { itemCode: item, warehouseCode: warehouse } }))?.actualQty ?? 0);
  const company = (await companyOfWarehouse(warehouse))!;
  const before = await binQty();
  console.log(`${item} in ${warehouse}: ${before}`);

  // 450 received.
  const receipt = await saveDoc(user, screen, {
    id: null, modified: null, submit: true,
    doc: { stock_entry_type: "Material Receipt", purpose: "Material Receipt", company, to_warehouse: warehouse, items: [{ idx: 1, item_code: item, qty: 450, basic_rate: 120, t_warehouse: warehouse }] },
  });
  expect(receipt.ok, `a Material Receipt of 450 is saved and submitted${receipt.ok ? ` (${receipt.value.name})` : `: ${!receipt.ok && receipt.error}`}`);
  expect(Math.abs((await binQty()) - (before + 450)) < 1e-9, `the stock rises by 450 (${await binQty()})`);

  // 35 consumed by Press for batch D1425.
  const input = consumptionSchema.parse({ postingDate: today, department: "Press", warehouse, batch: "D1425", station: "Press", usedBy: "Check", remarks: "check", items: [{ itemCode: item, qty: 35 }] });
  const used = await saveDoc(user, screen, { id: null, modified: null, submit: true, doc: consumptionStockEntry(input, company) });
  expect(used.ok, `a consumption of 35 is saved and submitted${used.ok ? ` (${used.value.name})` : `: ${!used.ok && used.error}`}`);
  expect(Math.abs((await binQty()) - (before + 415)) < 1e-9, `the stock falls by 35 to ${before + 415} (${await binQty()})`);
  const latest = (await recentConsumption(5)).find((r) => used.ok && r.id === used.value.id);
  expect(!!latest && latest.department === "Press" && latest.batch === "D1425" && latest.status === "Submitted", "the consumption list shows it with its department and batch");
  expect(!!latest && latest.lines.length === 1 && latest.lines[0].qty === 35 && latest.value > 0, `its line and value (${latest?.value})`);

  // More than the stock: refused, nothing changes.
  const tooMuch = await saveDoc(user, screen, { id: null, modified: null, submit: true, doc: consumptionStockEntry({ ...input, items: [{ itemCode: item, qty: 100_000 }] }, company) });
  expect(!tooMuch.ok && /needed in Warehouse/.test(tooMuch.error), `consuming more than the stock is refused${!tooMuch.ok ? ` ("${tooMuch.error.slice(0, 80)}…")` : ""}`);
  expect(Math.abs((await binQty()) - (before + 415)) < 1e-9, "and the stock is unchanged");

  // A department that does not exist: refused.
  const badDept = await saveDoc(user, screen, { id: null, modified: null, submit: true, doc: consumptionStockEntry({ ...input, department: "No Such Department" }, company) });
  expect(!badDept.ok, `an unknown department is refused${!badDept.ok ? ` ("${badDept.error.slice(0, 80)}")` : ""}`);

  // Cancel the consumption: the 35 come back.
  if (used.ok) {
    const stored = await db.purchaseStockEntry.findUnique({ where: { id: used.value.id }, select: { legacy: true } });
    const c = await changeDocStatus(user, screen, { id: used.value.id, modified: String((stored?.legacy as Record<string, unknown>)?.modified ?? ""), action: "cancel" });
    expect(c.ok, `cancelling the consumption${c.ok ? "" : `: ${!c.ok && c.error}`}`);
    expect(Math.abs((await binQty()) - (before + 450)) < 1e-9, `gives the 35 back (${await binQty()})`);
  }

  console.log(failures.length ? `\n${failures.length} check(s) FAILED.` : "\nAll checks passed.");
  if (failures.length) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
