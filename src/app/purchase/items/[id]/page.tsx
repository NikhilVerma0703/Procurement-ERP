import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ItemMenus, ItemVariantActions } from "@/components/purchase/masters/ItemVariantActions";
import { ItemStockDashboard } from "@/components/purchase/masters/ItemStockDashboard";
import { itemActionLinks, itemViewLinks } from "@/lib/purchase/masters/item/stock-dashboard";
import { MasterFooter } from "@/components/purchase/masters/MasterFooter";
import { MasterScreen } from "@/components/purchase/masters/MasterScreen";
import { purchaseCan } from "@/lib/purchase/access";
import { loadItem } from "@/lib/purchase/masters/item/server";
import { masterPath } from "@/lib/purchase/routes";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { deleteItemAction, saveItemAction } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const i = await db.purchaseItem.findUnique({ where: { id }, select: { itemName: true } });
  return { title: i?.itemName ?? "Item" };
}

// One item: the full form (Details, Dashboard, Inventory, Variants, Accounting, Purchasing, Tax); View →
// Stock Balance / Stock Ledger / Stock Projected Qty and Actions → Add / Edit Prices (item.js); a template also
// has View → Show Variants, Item Variant Settings, Variant Details Report and Create → Single / Multiple Variants.
export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await purchasePageGate();
  const { id } = await params;
  const doc = await loadItem(id);
  if (!doc) notFound();
  const editable = purchaseCan(gate.user, "masters");
  const isTemplate = doc.values.has_variants === true;
  const isStockItem = doc.values.is_stock_item === true;
  // The stock side (Stock Levels, the stock connections, View's reports, Add / Edit Prices) opens Stock pages:
  // a login without the Stock action (a buyer) keeps the dashboard it had.
  const canStock = purchaseCan(gate.user, "stock");
  const views = canStock ? itemViewLinks(doc.code, { isStockItem, isTemplate }) : [];
  const itemActions = canStock ? itemActionLinks(doc.code) : [];
  const template = doc.variantOf ? await db.purchaseItem.findUnique({ where: { code: doc.variantOf }, select: { id: true } }) : null;
  return (
    <MasterScreen
      key={doc.updatedAt}
      recordId={doc.id}
      master="items"
      isNew={false}
      initial={doc.values}
      title={doc.title}
      indicator={doc.indicator}
      editable={editable}
      save={saveItemAction.bind(null, doc.id, doc.updatedAt)}
      remove={deleteItemAction.bind(null, doc.id)}
      intro={
        isTemplate ? (
          "This Item is a Template and cannot be used in transactions. Item attributes will be copied over into the variants unless 'No Copy' is set"
        ) : doc.variantOf ? (
          <>
            This Item is a Variant of{" "}
            {template ? (
              <Link href={masterPath("items", template.id)} className="font-semibold underline">
                {doc.variantOf}
              </Link>
            ) : (
              <b>{doc.variantOf}</b>
            )}{" "}
            (Template).
          </>
        ) : undefined
      }
      actions={
        isTemplate ? (
          <ItemVariantActions templateId={doc.id} templateCode={doc.code} choices={doc.attributeChoices} canCreate={editable} views={views} actions={itemActions} />
        ) : (
          <ItemMenus views={views} actions={itemActions} />
        )
      }
      slots={{
        // The old dashboard: Stock Levels for a stock item, and the connections this module holds (item_dashboard.py).
        dashboard: <ItemStockDashboard code={doc.code} isStockItem={isStockItem} isTemplate={isTemplate} variants={doc.variants} canStock={canStock} />,
      }}
      footer={<MasterFooter created={doc.created} edited={doc.edited} viewer={gate.user!.email} />}
    />
  );
}
