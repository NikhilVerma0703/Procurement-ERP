// The old Buying workspace (the final Buying audit, 30-11-2026; docs/purchase/16 §1): its cards and their links, its
// shortcuts, and for each link where it opens here, who may open it (the old report's roles: Purchase User → the
// buyers' "view", Stock User alone → "stock"), or why it does not open here. Read from the backup's tabWorkspace Link /
// tabWorkspace Shortcut for the Buying workspace (old-site-buying-stock-facts.txt). The workspace page and its tests
// read it. Pure.

import type { PurchaseAction } from "../access";
import { PURCHASE_PATHS } from "../routes";

export interface WorkspaceLink {
  label: string;
  /** "DocType" or "Report", as the old link was. */
  type: "DocType" | "Report";
  /** The old link's target (the DocType or the report's own name). */
  target: string;
  /** Where it opens here, or null with `why`. */
  href: string | null;
  /** Who may open it here. */
  action?: PurchaseAction;
  why?: string;
}
export interface WorkspaceCard {
  label: string;
  links: readonly WorkspaceLink[];
}

const OWNER = "needs the owner's decision (docs/purchase/16 §11)";
const doc = (label: string, href: string | null, action: PurchaseAction = "view", why?: string, target = label): WorkspaceLink => ({ label, type: "DocType", target, href, action, ...(why ? { why } : {}) });
const rep = (label: string, href: string | null, action: PurchaseAction = "view", why?: string, target = label): WorkspaceLink => ({ label, type: "Report", target, href, action, ...(why ? { why } : {}) });

export const BUYING_WORKSPACE: readonly WorkspaceCard[] = [
  {
    label: "Buying",
    links: [
      doc("Material Request", PURCHASE_PATHS.materialRequests, "stock"),
      doc("Purchase Order", PURCHASE_PATHS.orders),
      doc("Purchase Invoice", null, "view", `accounting: one invoice was ever made on the old site; ${OWNER}`),
      doc("Request for Quotation", null, "view", `one RFQ was ever made on the old site, none since 2024; ${OWNER}`),
      doc("Supplier Quotation", null, "view", `none was ever made on the old site; ${OWNER}`),
    ],
  },
  {
    label: "Items & Pricing",
    links: [
      doc("Item", PURCHASE_PATHS.items),
      doc("Item Price", PURCHASE_PATHS.itemPrices, "stock"),
      doc("Price List", PURCHASE_PATHS.priceLists, "stock"),
      doc("Product Bundle", PURCHASE_PATHS.productBundles, "stock"),
      doc("Item Group", PURCHASE_PATHS.itemGroups, "stock"),
      doc("Promotional Scheme", null, "stock", "none was ever made on the old site (the Stock lane's)"),
      doc("Pricing Rule", PURCHASE_PATHS.pricingRules, "stock"),
    ],
  },
  {
    label: "Settings",
    links: [
      doc("Buying Settings", PURCHASE_PATHS.buyingSettings),
      doc("Purchase Taxes and Charges Template", PURCHASE_PATHS.taxTemplates),
      doc("Terms and Conditions Template", PURCHASE_PATHS.terms, "view", undefined, "Terms and Conditions"),
    ],
  },
  {
    label: "Supplier",
    links: [
      doc("Supplier", PURCHASE_PATHS.suppliers),
      doc("Supplier Group", PURCHASE_PATHS.supplierGroups),
      doc("Contact", PURCHASE_PATHS.contacts),
      doc("Address", PURCHASE_PATHS.addresses),
    ],
  },
  {
    label: "Supplier Scorecard",
    links: [
      doc("Supplier Scorecard", null, "view", `no scorecard was ever made on the old site; ${OWNER}`),
      doc("Supplier Scorecard Variable", null, "view", `ERPNext's 20 standard variables only; ${OWNER}`),
      doc("Supplier Scorecard Criteria", null, "view", `none was ever made on the old site; ${OWNER}`),
      doc("Supplier Scorecard Standing", null, "view", `ERPNext's 4 standard standings only; ${OWNER}`),
    ],
  },
  {
    label: "Key Reports",
    links: [
      rep("Purchase Analytics", PURCHASE_PATHS.purchaseAnalytics),
      rep("Purchase Order Analysis", PURCHASE_PATHS.purchaseOrderAnalysis),
      rep("Supplier-Wise Sales Analytics", PURCHASE_PATHS.supplierWiseSalesAnalytics, "stock"),
      rep("Items to Order and Receive", PURCHASE_PATHS.requestedItemsToOrderAndReceive, "view", undefined, "Requested Items to Order and Receive"),
      rep("Purchase Order Trends", PURCHASE_PATHS.purchaseOrderTrends),
      rep("Procurement Tracker", PURCHASE_PATHS.procurementTracker),
    ],
  },
  {
    label: "Other Reports",
    links: [
      rep("Items To Be Requested", PURCHASE_PATHS.itemsToBeRequested),
      rep("Item-wise Purchase History", PURCHASE_PATHS.itemWisePurchaseHistory),
      rep("Purchase Receipt Trends", PURCHASE_PATHS.purchaseReceiptTrends),
      rep("Purchase Invoice Trends", null, "view", `purchase invoices are not entered here; ${OWNER}`),
      rep("Subcontracted Raw Materials To Be Transferred", null, "view", "subcontracting is not held here (no subcontracted PO on the old site)"),
      rep("Subcontracted Item To Be Received", null, "view", "subcontracting is not held here (no subcontracted PO on the old site)"),
      rep("Supplier Quotation Comparison", null, "view", "Supplier Quotations are not held here (none was ever made)"),
      rep("Material Requests for which Supplier Quotations are not created", PURCHASE_PATHS.requestsWithoutSupplierQuotations),
      rep("Supplier Addresses And Contacts", PURCHASE_PATHS.supplierAddressesAndContacts, "view", undefined, "Address And Contacts"),
    ],
  },
  {
    label: "Regional",
    links: [doc("Import Supplier Invoice", null, "view", "Italy's e-invoice import (ERPNext's Italian regional DocType): not for an Indian company; never used")],
  },
];

/** The workspace's shortcuts (tabWorkspace Shortcut), each with the count it showed (stats_filter). */
export const BUYING_SHORTCUTS = [
  { label: "Item", href: PURCHASE_PATHS.items, count: "enabledItems" as const, colour: "green" as const },
  { label: "Material Request", href: PURCHASE_PATHS.materialRequests, count: "pendingRequests" as const, colour: "yellow" as const, action: "stock" as const },
  { label: "Purchase Order", href: PURCHASE_PATHS.orders, count: "ordersToReceive" as const, colour: "yellow" as const },
  { label: "Purchase Analytics", href: PURCHASE_PATHS.purchaseAnalytics },
  { label: "Purchase Order Analysis", href: PURCHASE_PATHS.purchaseOrderAnalysis },
  { label: "Dashboard", href: PURCHASE_PATHS.buyingDashboard },
] as const;
