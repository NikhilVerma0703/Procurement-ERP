import type { Metadata } from "next";
import { DocListPage } from "@/components/purchase/doc/DocPages";
import { ItemGroupTree } from "@/components/purchase/doc/ItemGroupTree";
import { purchaseCan } from "@/lib/purchase/access";
import { screenOf } from "@/lib/purchase/doc/screens";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";

// Stock › Items and Pricing › Item Group. The old site's menu link (/app/item-group) opened the list view
// for its users — Frappe reopened the view each user last used, and theirs was the List (read 26-11-2026:
// "20 of 28", ID · Item Group Name · Parent Item Group · Is Group; owner: "completely different from the
// original"). The List View ▾ switcher offers the Item Group Tree too (?view=tree), as the old one did.

export const metadata: Metadata = { title: "Item Group" };
export const dynamic = "force-dynamic";

export default async function ItemGroupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const screen = screenOf("Item Group")!;
  if (sp.view === "tree") {
    const gate = await purchasePageGate("stock");
    const groups = await db.purchaseItemGroup.findMany({ select: { id: true, code: true, parentCode: true, isGroup: true } });
    return (
      <ItemGroupTree
        nodes={groups.map((g) => ({ id: g.id, name: g.code, parent: g.parentCode || null, isGroup: g.isGroup }))}
        basePath={PURCHASE_PATHS.itemGroups}
        listHref={PURCHASE_PATHS.itemGroups}
        canWrite={purchaseCan(gate.user, "stock")}
      />
    );
  }
  // An old link to the list (?view=list) still opens it.
  const { view: _v, ...rest } = sp;
  void _v;
  return (
    <DocListPage
      screen={screen}
      searchParams={rest}
      views={[
        { label: "List View", href: PURCHASE_PATHS.itemGroups, active: true },
        { label: "Tree", href: `${PURCHASE_PATHS.itemGroups}?view=tree`, active: false },
      ]}
    />
  );
}
