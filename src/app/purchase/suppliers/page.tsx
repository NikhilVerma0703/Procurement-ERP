import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DocListPage } from "@/components/purchase/doc/DocPages";
import { masterScreen } from "@/lib/purchase/doc/screens";
import { masterNewPath } from "@/lib/purchase/routes";

export const metadata: Metadata = { title: "Supplier" };
export const dynamic = "force-dynamic";

// Supplier: the old list view (owner, 25-11-2026: "should look exactly same as website"), as every
// Stock screen's list: its title, status and "in list view" columns, standard filters and sort
// (doc/screens.ts MASTER_SCREENS). A record opens in its own form (docs/09).
export default async function SupplierListPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // "New Supplier" used to open the list's quick entry (?new=1); a new supplier is made on the Supplier
  // Creation page now, so an old address of that kind goes there, with its other parameters.
  if (params.new === "1") {
    const rest = Object.fromEntries(Object.entries(params).flatMap(([k, x]) => (k !== "new" && typeof (Array.isArray(x) ? x[0] : x) === "string" ? [[k, String(Array.isArray(x) ? x[0] : x)]] : [])));
    redirect(masterNewPath("suppliers", rest));
  }
  return <DocListPage screen={masterScreen("suppliers")} searchParams={params} />;
}
