import type { Metadata } from "next";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { QuickStockBalanceForm } from "@/components/purchase/stock/QuickStockBalanceForm";
import { siteToday } from "@/lib/purchase/format";
import { purchasePageGate } from "@/lib/purchase/server/page";

// Stock › Tools › Quick Stock Balance (final audit, 30-11-2026, docs/purchase/16): the old single DocType, a
// tool that is never saved — Warehouse, Date (today), Item Barcode, Item Code; its Qty and Value at that date;
// "Stock Balance Report" for the item (stock/quick-stock-balance.ts).

export const metadata: Metadata = { title: "Quick Stock Balance" };
export const dynamic = "force-dynamic";

export default async function QuickStockBalancePage() {
  await purchasePageGate("stock");
  return (
    <>
      <PageHeader crumbs={["Stock", "Tools", "Quick Stock Balance"]} title="Quick Stock Balance" />
      <QuickStockBalanceForm today={siteToday()} />
    </>
  );
}
