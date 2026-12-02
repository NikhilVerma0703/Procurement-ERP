// What the Tools card's and the Stock Transactions' buttons read before anything is saved (final audit,
// 30-11-2026; app/purchase/stock-tool-actions.ts): each a reader over the module's db, so the server actions can
// call them outside purchaseWrite() (tests/purchaseWriteSeam.test.ts lists this module as reading only).
// Server-only.
import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "../server/db";
import { landedCostGetItems } from "./landed-cost";
import { quickStockBalance } from "./quick-stock-balance";
import { ordersForReceipt, receiptWithOrders } from "./receipt-copy";
import { reconciliationItemsFromWarehouse, reconciliationRowDetails } from "./stock-reconciliation";
import { materialRequestRowsFromBundle, requestsForStockEntry, stockEntryWithRequests } from "./stock-txn-maps";

type Doc = Record<string, unknown>;
const reader = db as unknown as Prisma.TransactionClient;

/** Get Items From Purchase Receipts (a Landed Cost Voucher). */
export const landedCostItemsFor = (doc: Doc) => landedCostGetItems(reader, doc);
/** Fetch Items from Warehouse (a Stock Reconciliation). */
export const reconciliationItemsFor = (args: Parameters<typeof reconciliationItemsFromWarehouse>[1]) => reconciliationItemsFromWarehouse(db, args);
/** A Stock Reconciliation row's current stock. */
export const reconciliationItemDetails = (row: Doc, parent: Doc) => reconciliationRowDetails(db, row, parent);
/** Get Items From › Material Request (a Stock Entry): the requests, then the entry with their rows. */
export const requestsForStockEntryList = (purpose: string, q: string) => requestsForStockEntry(db, purpose, q);
export const stockEntryWithRequestsFor = (names: readonly string[], doc: Doc) => stockEntryWithRequests(db, names, doc);
/** Get Items From › Product Bundle (a Material Request). */
export const bundleRowsFor = (bundle: string, quantity: number, parent: Doc) => materialRequestRowsFromBundle(db, bundle, quantity, parent);
/** Get Items From › Purchase Order (a draft Purchase Receipt). */
export const ordersForReceiptList = (supplier: string, company: string, q: string) => ordersForReceipt(supplier, company, q);
export const receiptWithOrdersFor = (names: readonly string[], doc: Doc) => receiptWithOrders(names, doc);
/** Quick Stock Balance's get_stock_item_details. */
export const quickStockBalanceFor = (args: Parameters<typeof quickStockBalance>[0]) => quickStockBalance(args);
