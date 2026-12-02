// The history of what was done to a PO (the shape of the Main ERP's
// action_log writes).
//
// STANDALONE: one row in purchase_order_events per action, in the same
// transaction as the change, next to the history imported from the old site
// (its Versions, workflow and status comments). The PO's timeline (Step 8)
// shows both. AT THE MERGE: also writes the Main ERP's action_log.
import "server-only";
import type { Prisma, PurchaseOrderEventKind } from "@prisma/client";

export interface OrderEvent {
  orderId: string | null;
  orderNumber: string;
  kind: PurchaseOrderEventKind;
  byEmail: string;
  /** A short line: "Approved", "Closed", … */
  subject?: string;
  content?: string;
  /** For edits: ERPNext's Version data ({ changed: [[fieldname, before, after], …], … }, orders/version.ts). */
  data?: Prisma.InputJsonValue;
  /** When it happened (default now). One action's several lines get increasing times, to keep their order. */
  at?: Date;
}

export async function recordOrderEvent(tx: Prisma.TransactionClient, e: OrderEvent): Promise<void> {
  await tx.purchaseOrderEvent.create({
    data: {
      source: "app",
      orderId: e.orderId,
      orderNumber: e.orderNumber,
      kind: e.kind,
      at: e.at ?? new Date(),
      byEmail: e.byEmail,
      subject: e.subject ?? null,
      content: e.content ?? null,
      data: e.data,
    },
  });
}

/** The Main ERP's action_log kinds for a permanent delete (its lib/actionLogKinds.ts). */
export const PURCHASE_ORDER_DELETED_KIND = "purchaseOrderDeleted" as const;
export const PURCHASE_MASTER_DELETED_KIND = "purchaseMasterDeleted" as const;

/**
 * The ERP's record of a permanent delete (a draft PO, a master, a Stock record), in the delete's own transaction.
 * STANDALONE: there is no action_log, so nothing is written here (a PO's delete still has its DELETED event).
 * AT THE MERGE (as the Main ERP has it since 30-11-2026): one action_log row through logActionTx, kind
 * PURCHASE_ORDER_DELETED_KIND for "Purchase Order", else PURCHASE_MASTER_DELETED_KIND.
 */
export async function logPurchaseDelete(_tx: Prisma.TransactionClient, _doctype: string, _code: string, _id: string): Promise<void> {
  // standalone: nothing to log
}
