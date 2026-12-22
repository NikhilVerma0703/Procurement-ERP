// Where the Purchase module lives.
//
// Every page is under /purchase and every API under /api/purchase — the shape
// the Main ERP gives a ported module (lib/pigment/routes.ts: /pigment and
// /api/pigment), so the merge moves these paths without renaming any. One
// list, so the sidebar, the pages' revalidatePath calls and the links between
// pages cannot disagree (tests/purchase/routes.test.ts holds the nav to it).
// Pure and import-free.

export const PURCHASE_ROOT = "/purchase";
export const PURCHASE_API_ROOT = "/api/purchase";

/** The module's paths. */
export const PURCHASE_PATHS = {
  orders: "/purchase/orders",
  orderNew: "/purchase/orders/new",
  // The PO Tracking Register in Google Sheets: its status and Sync Now (owner, 18-12-2026; docs/17).
  ordersGoogleSheet: "/purchase/orders/google-sheet",
  suppliers: "/purchase/suppliers",
  items: "/purchase/items",
  addresses: "/purchase/addresses",
  contacts: "/purchase/contacts",
  taxTemplates: "/purchase/tax-templates",
  paymentTermsTemplates: "/purchase/payment-terms-templates",
  paymentTerms: "/purchase/payment-terms",
  terms: "/purchase/terms",
  // Phase II: Stock › Stock Transactions and Stock Reports.
  receipts: "/purchase/receipts",
  stockLedger: "/purchase/stock-ledger",
  stockBalance: "/purchase/stock-balance",
  // Thiru R's Gate Entry (the add-on's DocType; owner, 23-11-2026).
  gateEntries: "/purchase/gate-entries",
  // The rest of Stock › Masters & Reports (owner, 24-11-2026: "make all these remainings"): the
  // screens drawn from the old site's own definitions (doc/screens.ts) …
  itemGroups: "/purchase/item-groups",
  productBundles: "/purchase/product-bundles",
  priceLists: "/purchase/price-lists",
  itemPrices: "/purchase/item-prices",
  shippingRules: "/purchase/shipping-rules",
  pricingRules: "/purchase/pricing-rules",
  itemAlternatives: "/purchase/item-alternatives",
  itemManufacturers: "/purchase/item-manufacturers",
  customsTariffNumbers: "/purchase/customs-tariff-numbers",
  materialRequests: "/purchase/material-requests",
  stockEntries: "/purchase/stock-entries",
  deliveryNotes: "/purchase/delivery-notes",
  pickLists: "/purchase/pick-lists",
  deliveryTrips: "/purchase/delivery-trips",
  // The Stock workspace's Tools card (final audit, 30-11-2026, docs/purchase/16), and Defects (the add-on's
  // master, reached from the search box on the old site).
  stockReconciliations: "/purchase/stock-reconciliations",
  landedCostVouchers: "/purchase/landed-cost-vouchers",
  packingSlips: "/purchase/packing-slips",
  qualityInspections: "/purchase/quality-inspections",
  qualityInspectionTemplates: "/purchase/quality-inspection-templates",
  quickStockBalance: "/purchase/quick-stock-balance",
  defects: "/purchase/defects",
  // Stock Consumption (owner, 03-12-2026): the quick consumption entry, its department master, its reports and dashboard.
  stockConsumption: "/purchase/stock-consumption",
  consumptionDepartments: "/purchase/consumption-departments",
  consumptionDashboard: "/purchase/consumption-dashboard",
  itemWiseConsumption: "/purchase/item-wise-consumption",
  departmentWiseConsumption: "/purchase/department-wise-consumption",
  // … and the five reports (stock/reports-more.ts).
  stockProjectedQty: "/purchase/stock-projected-qty",
  stockSummary: "/purchase/stock-summary",
  stockAgeing: "/purchase/stock-ageing",
  itemPriceStock: "/purchase/item-price-stock",
  warehouseWiseStockBalance: "/purchase/warehouse-wise-stock-balance",
  // The Stock workspace's own page (its shortcuts, dashboard and cards; app/purchase/stock).
  stockWorkspace: "/purchase/stock",
  // Stock › Settings and Serial No and Batch (lane audit-stock-masters, 30-11-2026; docs/16): their
  // screens (doc/screens-stock.ts) …
  stockSettings: "/purchase/stock-settings",
  warehouses: "/purchase/warehouses",
  uoms: "/purchase/uoms",
  itemVariantSettings: "/purchase/item-variant-settings",
  brands: "/purchase/brands",
  itemAttributes: "/purchase/item-attributes",
  uomConversionFactors: "/purchase/uom-conversion-factors",
  uomCategories: "/purchase/uom-categories",
  warehouseTypes: "/purchase/warehouse-types",
  serialNos: "/purchase/serial-nos",
  batches: "/purchase/batches",
  // … and the Stock workspace's other reports (stock/reports-stock-more.ts).
  serialNoStatus: "/purchase/reports/serial-no-status",
  serialNoWarrantyExpiry: "/purchase/reports/serial-no-warranty-expiry",
  serialNoServiceContractExpiry: "/purchase/reports/serial-no-service-contract-expiry",
  itemwisePriceListRate: "/purchase/reports/item-wise-price-list-rate",
  stockAnalytics: "/purchase/reports/stock-analytics",
  stockQtyVsSerialNoCount: "/purchase/reports/stock-qty-vs-serial-no-count",
  itemShortageReport: "/purchase/reports/item-shortage-report",
  batchWiseBalanceHistory: "/purchase/reports/batch-wise-balance-history",
  requestedItemsToBeTransferred: "/purchase/reports/requested-items-to-be-transferred",
  batchItemExpiryStatus: "/purchase/reports/batch-item-expiry-status",
  itemPricesReport: "/purchase/reports/item-prices",
  itemwiseRecommendedReorderLevel: "/purchase/reports/itemwise-recommended-reorder-level",
  itemVariantDetails: "/purchase/reports/item-variant-details",
  // The final Buying audit (30-11-2026, docs/purchase/16): the old Buying workspace's page and dashboard, Supplier
  // Group, Buying Settings, and the workspace's reports that work from this module's data.
  buyingWorkspace: "/purchase/buying",
  buyingDashboard: "/purchase/buying/dashboard",
  supplierGroups: "/purchase/supplier-groups",
  buyingSettings: "/purchase/buying-settings",
  purchaseOrderAnalysis: "/purchase/purchase-order-analysis",
  purchaseAnalytics: "/purchase/purchase-analytics",
  supplierWiseSalesAnalytics: "/purchase/supplier-wise-sales-analytics",
  requestedItemsToOrderAndReceive: "/purchase/requested-items-to-order-and-receive",
  purchaseOrderTrends: "/purchase/purchase-order-trends",
  procurementTracker: "/purchase/procurement-tracker",
  itemsToBeRequested: "/purchase/items-to-be-requested",
  itemWisePurchaseHistory: "/purchase/item-wise-purchase-history",
  purchaseReceiptTrends: "/purchase/purchase-receipt-trends",
  requestsWithoutSupplierQuotations: "/purchase/material-requests-without-supplier-quotations",
  supplierAddressesAndContacts: "/purchase/supplier-addresses-and-contacts",
  // The old site's e-mail notifications, their switches and the old roles' addresses (an ERP admin's page,
  // not in the sidebar: docs/purchase/16-notifications.md).
  notifications: "/purchase/notifications",
} as const;

/** A record of a screen drawn from its definition (doc/screens.ts): `base` is its list's path. */
export const docRecordPath = (base: string, id: string) => `${base}/${encodeURIComponent(id)}`;
/** A new record there, with values to start from (Frappe's route options). */
export const docNewPath = (base: string, prefill: Record<string, string> = {}) => {
  const s = new URLSearchParams(prefill).toString();
  return `${base}/new${s ? `?${s}` : ""}`;
};

/** One Gate Entry's page. */
export const gateEntryPath = (id: string) => `${PURCHASE_PATHS.gateEntries}/${encodeURIComponent(id)}`;
/** A new Gate Entry; `amend` amends a cancelled one. */
export const gateEntryNewPath = (opts: { amend?: string } = {}) =>
  `${PURCHASE_PATHS.gateEntries}/new${opts.amend ? `?amend=${encodeURIComponent(opts.amend)}` : ""}`;
/** A Gate Entry's print view (the old "GATE ENTRY PRINT"). */
export const gateEntryPrintPath = (id: string) => `${gateEntryPath(id)}/print`;
/** A receipt made from a submitted Gate Entry (its Create › Purchase Receipt). */
export const receiptFromGateEntryPath = (gateEntryId: string) => `${PURCHASE_PATHS.receipts}/new?gate_entry=${encodeURIComponent(gateEntryId)}`;

/** One Purchase Order's page. */
export const orderPath = (id: string) => `${PURCHASE_PATHS.orders}/${encodeURIComponent(id)}`;

/** One Purchase Receipt's page (Phase II). */
export const receiptPath = (id: string) => `${PURCHASE_PATHS.receipts}/${encodeURIComponent(id)}`;
/** A receipt's print view (the old form's printer icon), in a print format. */
export const receiptPrintPath = (id: string, format?: string) => `${receiptPath(id)}/print${format ? `?format=${encodeURIComponent(format)}` : ""}`;
/** The printed receipt itself (an HTML page, as the old print view drew it); ?format= picks the format. */
export const receiptPrintPagePath = (id: string) => `${PURCHASE_API_ROOT}/receipts/${encodeURIComponent(id)}/print`;
/** A new receipt: blank, or made from a submitted PO (its Create › Purchase Receipt). */
export const receiptNewPath = (fromOrder?: string) => `${PURCHASE_PATHS.receipts}/new${fromOrder ? `?purchase_order=${encodeURIComponent(fromOrder)}` : ""}`;

/** The masters: their lists, a record's page, and a new one's (with query parameters to prefill it). */
export type MasterKey = "suppliers" | "items" | "addresses" | "contacts" | "taxTemplates" | "paymentTermsTemplates" | "paymentTerms" | "terms";
export const masterPath = (m: MasterKey, id: string) => `${PURCHASE_PATHS[m]}/${encodeURIComponent(id)}`;
export const masterNewPath = (m: MasterKey, prefill: Record<string, string> = {}) => {
  const s = new URLSearchParams(prefill).toString();
  return `${PURCHASE_PATHS[m]}/new${s ? `?${s}` : ""}`;
};

/** The module's APIs. */
export const PURCHASE_API_PATHS = {
  ordersExport: "/api/purchase/orders/export",
  /** The list's selected rows, printed as one PDF (a form post: ids, format). */
  ordersPrint: "/api/purchase/orders/print",
  /** The PO form's link fields search here (Frappe's search_link). */
  lookup: "/api/purchase/lookup",
  /** The search box's "Search for …" (Frappe's global search). */
  search: "/api/purchase/search",
} as const;

/** A PO's print view (layout choice, PDF, Print). */
export const orderPrintPath = (id: string) => `${orderPath(id)}/print`;

/** A PO's sheet as a PDF, in a layout; `download` asks the browser to save it. */
export const orderPdfPath = (id: string, opts: { format?: string; download?: boolean } = {}) => {
  const q = new URLSearchParams();
  if (opts.format) q.set("format", opts.format);
  if (opts.download) q.set("download", "1");
  const s = q.toString();
  return `${PURCHASE_API_ROOT}/orders/${encodeURIComponent(id)}/pdf${s ? `?${s}` : ""}`;
};

/** A new PO; `from` duplicates a PO, `amend` amends a cancelled one. */
export const orderNewPath = (opts: { duplicate?: string; amend?: string } = {}) => {
  const q = new URLSearchParams();
  if (opts.duplicate) q.set("duplicate", opts.duplicate);
  if (opts.amend) q.set("amend", opts.amend);
  const s = q.toString();
  return s ? `${PURCHASE_PATHS.orderNew}?${s}` : PURCHASE_PATHS.orderNew;
};

/**
 * THE ADMINS' "BUYING" MENU, ON OR OFF. Hidden from the merge (19 Nov 2026) until the old site's POs
 * were loaded (docs/purchase/10-merge-guide.md §4.2: once, from its final backup; the importer
 * refuses to load over anything already done in the module). Shown since 20 Nov 2026, in the
 * Office menu (lib/navModel.ts): the owner, "there are 3218 POs already … show them", and "it
 * should ideally be visible in office". Set back to true only to hide the section again; the
 * module itself is reachable either way (admins, and a PURCHASE login once one is given).
 */
export const PURCHASE_MENU_HIDDEN = false;

/**
 * The sidebar rows. The original site reached the screens from Buying: Purchase Order, then the
 * masters a PO links to (Step 8), each row labelled as the page it opens.
 */
export const PURCHASE_NAV = [
  { href: PURCHASE_PATHS.orders, label: "Purchase Order" },
  { href: PURCHASE_PATHS.suppliers, label: "Supplier" },
  { href: PURCHASE_PATHS.items, label: "Item" },
  { href: PURCHASE_PATHS.addresses, label: "Address" },
  { href: PURCHASE_PATHS.contacts, label: "Contact" },
  { href: PURCHASE_PATHS.taxTemplates, label: "Purchase Taxes and Charges Template" },
  { href: PURCHASE_PATHS.paymentTermsTemplates, label: "Payment Terms Template" },
  { href: PURCHASE_PATHS.paymentTerms, label: "Payment Term" },
  { href: PURCHASE_PATHS.terms, label: "Terms and Conditions" },
  // The final Buying audit (30-11-2026, docs/purchase/16 §1): the rest of the old Buying workspace — Supplier Group,
  // Buying Settings, and the workspace page itself (its shortcuts, chart, cards and reports, and the dashboard).
  { href: PURCHASE_PATHS.supplierGroups, label: "Supplier Group" },
  { href: PURCHASE_PATHS.buyingSettings, label: "Buying Settings" },
  { href: PURCHASE_PATHS.buyingWorkspace, label: "Reports & Dashboard" },
] as const;

/** A sidebar row. */
export interface PurchaseNavRow {
  readonly href: string;
  readonly label: string;
  /**
   * One of the sections used most (owner, 25-11-2026: Purchase Order, and Stock's Item, Gate Entry and
   * Purchase Receipt "are the most frequently used sections in our entire Procurement ERP"): the
   * sidebar draws it with emphasis. Its link is the same.
   */
  readonly primary?: boolean;
}

/** The sections used most, by path (Item: on its Stock row; Buying's Item row stays plain). */
const PRIMARY: ReadonlySet<string> = new Set([PURCHASE_PATHS.orders, PURCHASE_PATHS.items, PURCHASE_PATHS.gateEntries, PURCHASE_PATHS.receipts]);
const marked = (rows: readonly PurchaseNavRow[], also: (href: string) => boolean): PurchaseNavRow[] =>
  rows.map((r) => (PRIMARY.has(r.href) && also(r.href) ? { ...r, primary: true } : r));

/**
 * THE SIDEBAR'S MODULES (Phase II, owner 21-11-2026: "make Buying the main section"). As the old
 * site's workspaces: a module heading, then its cards in the old order — Buying's nine sections
 * (Althaf's), and Stock › Masters & Reports' three cards (Thiru R's; docs/12 §3), every link of
 * each card in the order the old Stock workspace listed them (captured 23-11-2026; all built since
 * 24-11-2026). Who sees a module is nav.ts. Item is in both, as on the old site: one screen, two
 * menus.
 */
export interface PurchaseNavModule {
  readonly key: "buying" | "stock";
  readonly label: string;
  readonly groups: readonly { readonly label: string | null; readonly rows: readonly PurchaseNavRow[] }[];
}

export const PURCHASE_MODULES: readonly PurchaseNavModule[] = [
  { key: "buying", label: "Buying", groups: [{ label: null, rows: marked(PURCHASE_NAV, (href) => href === PURCHASE_PATHS.orders) }] },
  {
    key: "stock",
    label: "Stock",
    groups: [
      // The old sidebar's "Stock" opened the workspace page: its shortcuts, dashboard and cards (30-11-2026).
      { label: "Workspace", rows: [{ href: PURCHASE_PATHS.stockWorkspace, label: "Stock" }, { href: PURCHASE_PATHS.consumptionDashboard, label: "Consumption Dashboard" }] },
      {
        label: "Items and Pricing",
        rows: marked([
          { href: PURCHASE_PATHS.items, label: "Item" },
          { href: PURCHASE_PATHS.itemGroups, label: "Item Group" },
          { href: PURCHASE_PATHS.productBundles, label: "Product Bundle" },
          { href: PURCHASE_PATHS.priceLists, label: "Price List" },
          { href: PURCHASE_PATHS.itemPrices, label: "Item Price" },
          { href: PURCHASE_PATHS.shippingRules, label: "Shipping Rule" },
          { href: PURCHASE_PATHS.pricingRules, label: "Pricing Rule" },
          { href: PURCHASE_PATHS.itemAlternatives, label: "Item Alternative" },
          { href: PURCHASE_PATHS.itemManufacturers, label: "Item Manufacturer" },
          { href: PURCHASE_PATHS.customsTariffNumbers, label: "Customs Tariff Number" },
        ], () => true),
      },
      // Gate Entry was the add-on's own DocType, reached by the search box ("Gate Entry List"); here it
      // stands next to the receipt it leads to (PO → Gate Entry → Purchase Receipt, docs/12 §4).
      {
        label: "Stock Transactions",
        rows: marked([
          { href: PURCHASE_PATHS.materialRequests, label: "Material Request" },
          { href: PURCHASE_PATHS.stockEntries, label: "Stock Entry" },
          { href: PURCHASE_PATHS.stockConsumption, label: "Stock Consumption" },
          { href: PURCHASE_PATHS.deliveryNotes, label: "Delivery Note" },
          { href: PURCHASE_PATHS.gateEntries, label: "Gate Entry" },
          { href: PURCHASE_PATHS.receipts, label: "Purchase Receipt" },
          { href: PURCHASE_PATHS.pickLists, label: "Pick List" },
          { href: PURCHASE_PATHS.deliveryTrips, label: "Delivery Trip" },
        ], () => true),
      },
      // Stock › Settings and Serial No and Batch (doc/screens-stock.ts), Tools, then Key Reports and Other Reports
      // (stock/reports-stock-more-data.ts), in the old workspace's order (30-11-2026, docs/16). Not linked: Delivery
      // Note Trends (not built), Sales Order Analysis (Selling), the two Subcontracted reports and Installation Note.
      {
        label: "Settings",
        rows: [
          { href: PURCHASE_PATHS.stockSettings, label: "Stock Settings" },
          { href: PURCHASE_PATHS.warehouses, label: "Warehouse" },
          { href: PURCHASE_PATHS.uoms, label: "Unit of Measure (UOM)" },
          { href: PURCHASE_PATHS.itemVariantSettings, label: "Item Variant Settings" },
          { href: PURCHASE_PATHS.brands, label: "Brand" },
          { href: PURCHASE_PATHS.itemAttributes, label: "Item Attribute" },
          { href: PURCHASE_PATHS.uomConversionFactors, label: "UOM Conversion Factor" },
          { href: PURCHASE_PATHS.consumptionDepartments, label: "Consumption Department" },
        ],
      },
      {
        label: "Serial No and Batch",
        rows: [
          { href: PURCHASE_PATHS.serialNos, label: "Serial No" },
          { href: PURCHASE_PATHS.batches, label: "Batch" },
          { href: PURCHASE_PATHS.serialNoServiceContractExpiry, label: "Serial No Service Contract Expiry" },
          { href: PURCHASE_PATHS.serialNoStatus, label: "Serial No Status" },
          { href: PURCHASE_PATHS.serialNoWarrantyExpiry, label: "Serial No Warranty Expiry" },
        ],
      },
      // The old Stock workspace's Tools card, in its order (final audit, 30-11-2026, docs/purchase/16).
      {
        label: "Tools",
        rows: [
          { href: PURCHASE_PATHS.stockReconciliations, label: "Stock Reconciliation" },
          { href: PURCHASE_PATHS.landedCostVouchers, label: "Landed Cost Voucher" },
          { href: PURCHASE_PATHS.packingSlips, label: "Packing Slip" },
          { href: PURCHASE_PATHS.qualityInspections, label: "Quality Inspection" },
          { href: PURCHASE_PATHS.qualityInspectionTemplates, label: "Quality Inspection Template" },
          { href: PURCHASE_PATHS.quickStockBalance, label: "Quick Stock Balance" },
        ],
      },
      {
        label: "Key Reports",
        rows: [
          { href: PURCHASE_PATHS.itemwisePriceListRate, label: "Item-wise Price List Rate" },
          { href: PURCHASE_PATHS.stockAnalytics, label: "Stock Analytics" },
          { href: PURCHASE_PATHS.stockQtyVsSerialNoCount, label: "Stock Qty vs Serial No Count" },
          // Buying's two, which the old Stock workspace's Key Reports listed too (built by the Buying audit).
          { href: PURCHASE_PATHS.purchaseReceiptTrends, label: "Purchase Receipt Trends" },
          { href: PURCHASE_PATHS.purchaseOrderAnalysis, label: "Purchase Order Analysis" },
          { href: PURCHASE_PATHS.itemShortageReport, label: "Item Shortage Report" },
          { href: PURCHASE_PATHS.batchWiseBalanceHistory, label: "Batch-Wise Balance History" },
        ],
      },
      {
        label: "Other Reports",
        rows: [
          { href: PURCHASE_PATHS.requestedItemsToBeTransferred, label: "Requested Items To Be Transferred" },
          { href: PURCHASE_PATHS.batchItemExpiryStatus, label: "Batch Item Expiry Status" },
          { href: PURCHASE_PATHS.itemPricesReport, label: "Item Prices" },
          { href: PURCHASE_PATHS.itemwiseRecommendedReorderLevel, label: "Itemwise Recommended Reorder Level" },
          { href: PURCHASE_PATHS.itemVariantDetails, label: "Item Variant Details" },
        ],
      },
      {
        label: "Stock Reports",
        rows: [
          { href: PURCHASE_PATHS.stockLedger, label: "Stock Ledger" },
          { href: PURCHASE_PATHS.stockBalance, label: "Stock Balance" },
          { href: PURCHASE_PATHS.stockProjectedQty, label: "Stock Projected Qty" },
          { href: PURCHASE_PATHS.stockSummary, label: "Stock Summary" },
          { href: PURCHASE_PATHS.stockAgeing, label: "Stock Ageing" },
          { href: PURCHASE_PATHS.itemPriceStock, label: "Item Price Stock" },
          { href: PURCHASE_PATHS.warehouseWiseStockBalance, label: "Warehouse Wise Stock Balance" },
          // Stock Consumption (owner, 03-12-2026).
          { href: PURCHASE_PATHS.itemWiseConsumption, label: "Item-wise Consumption" },
          { href: PURCHASE_PATHS.departmentWiseConsumption, label: "Department-wise Consumption" },
        ],
      },
    ],
  },
];
