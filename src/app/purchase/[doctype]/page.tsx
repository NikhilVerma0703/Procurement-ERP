import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocListPage } from "@/components/purchase/doc/DocPages";
import { SingleDocPage, WarehouseTreePage } from "@/components/purchase/doc/StockMasterPages";
import { screenBySegment } from "@/lib/purchase/doc/screens";

// The list of a Stock screen drawn from its definition (owner, 24-11-2026: "make all these
// remainings"): Product Bundle, Price List, Item Price, Shipping Rule, Pricing Rule, Item Alternative,
// Item Manufacturer, Customs Tariff Number, Material Request, Stock Entry, Delivery Note, Pick List,
// Delivery Trip, and Stock › Settings and Serial No and Batch (doc/screens.ts, doc/screens-stock.ts).
// A single DocType (Stock Settings) opens its one record; Warehouse's List View ▾ offers its Tree
// (?view=tree), as Item Group's does. The module's own pages (orders, receipts, gate-entries…) are static segments and come
// first; any other segment is not found.

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ doctype: string }> }): Promise<Metadata> {
  const s = screenBySegment((await params).doctype);
  return { title: s?.doctype ?? "Not found" };
}

export default async function DocTypeListPage({ params, searchParams }: { params: Promise<{ doctype: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = screenBySegment((await params).doctype);
  if (!s) notFound();
  if (s.single) return <SingleDocPage screen={s} />;
  const sp = await searchParams;
  if (s.doctype === "Warehouse") {
    if (sp.view === "tree") return <WarehouseTreePage screen={s} />;
    const { view: _v, ...rest } = sp;
    void _v;
    return (
      <DocListPage
        screen={s}
        searchParams={rest}
        views={[
          { label: "List View", href: s.path, active: true },
          { label: "Tree", href: `${s.path}?view=tree`, active: false },
        ]}
      />
    );
  }
  return <DocListPage screen={s} searchParams={sp} />;
}
