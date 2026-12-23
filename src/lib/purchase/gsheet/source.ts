// Where the PO Tracking Register's POs come from (docs/17). Server only.
//
//   "erp"       this ERP's own database. The normal case, and the only one on the Main ERP.
//   "snapshot"  a read-only copy of the live ERP's active POs in data/google/live-pos.json
//               (gitignored: company data). For the local trial only: the owner asked for the live
//               POs in the sheet (22-12-2026) before anything is merged or deployed, and this
//               computer's own database is an older copy of them.
//
// The choice is kept with the sheet (purchase_settings), not guessed: a sheet filled from the live
// copy is never quietly refilled from the local database, not even by a PO saved on this computer.
// A snapshot that is missing stops the sync.
import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PO_STATUS_KEYS, labelOf } from "../orders/labels";
import { db } from "../server/db";
import { isRegisterPo } from "./numbers";
import type { ErpEntry } from "./plan";
import { registerValues, type RegisterSource } from "./rows";

export type SourceKind = "erp" | "snapshot";

export interface RegisterOrders {
  active: ErpEntry[];
  /** Record ids of the cancelled POs, where the source knows them. */
  cancelled: Set<string>;
  /** When the POs were read, for a snapshot; null = just now, from the database. */
  takenAt: Date | null;
}

const SNAPSHOT_FILE = path.join("data", "google", "live-pos.json");

const WORKFLOW = { CREATED: "Created", APPROVED: "Approved", REJECTED: "Rejected" } as const;
const DOCSTATUS = { DRAFT: "Draft", SUBMITTED: "Submitted", CANCELLED: "Cancelled" } as const;

/** What says which PO it is and whose, without its values. */
type LightPo = Pick<RegisterSource, "id" | "number" | "docStatus" | "createdBy" | "createdAt">;

/** `every`: all the POs, when `read` holds only those saved lately; the others come without values. */
const pick = (read: RegisterSource[], takenAt: Date | null, every: LightPo[] | null = null): RegisterOrders => {
  const full = new Map(read.map((s) => [s.id, s]));
  const all: LightPo[] = every ? every.map((p) => full.get(p.id) ?? p) : read;
  return {
    active: all.filter(isRegisterPo).map((s) => ({ id: s.id, number: s.number, values: full.has(s.id) ? registerValues(full.get(s.id)!) : null })),
    cancelled: new Set(all.filter((s) => s.docStatus === "Cancelled").map((s) => s.id)),
    takenAt,
  };
};

/** With `since`, only the POs saved from then on are read in full, of the others just which they are (owner, 23-12-2026). */
async function fromDatabase(since: Date | null): Promise<RegisterOrders> {
  const pos = await db.purchaseOrder.findMany({
    where: since ? { updatedAt: { gte: since } } : undefined,
    select: {
      id: true,
      number: true,
      transactionDate: true,
      scheduleDate: true,
      supplierName: true,
      grandTotal: true,
      conversionRate: true,
      status: true,
      workflowState: true,
      docStatus: true,
      createdBy: true,
      createdAt: true,
      supplierGstin: true,
      terms: true,
      termsTemplate: { select: { code: true } },
      paymentTermsTemplate: { select: { code: true } },
      paymentSchedule: { select: { paymentTermName: true }, orderBy: { idx: "asc" } },
    },
  });
  const every = since ? await db.purchaseOrder.findMany({ select: { id: true, number: true, docStatus: true, createdBy: true, createdAt: true } }) : null;
  return pick(
    pos.map((p) => ({
      id: p.id,
      number: p.number,
      transactionDate: p.transactionDate,
      scheduleDate: p.scheduleDate,
      supplierName: p.supplierName,
      // The Grand Total the PO shows and prints, at its exchange rate; not the stored
      // base_grand_total, which leaves out the Cost Overheads (freight, …) the old add-on put into
      // the Grand Total (11 active POs, 22-12-2026). What is to be paid is the whole of it.
      totalInr: Number(p.grandTotal.toString()) * Number(p.conversionRate.toString()),
      status: labelOf(PO_STATUS_KEYS, p.status),
      workflowState: WORKFLOW[p.workflowState],
      docStatus: DOCSTATUS[p.docStatus],
      createdBy: p.createdBy,
      createdAt: p.createdAt,
      supplierGstin: p.supplierGstin,
      paymentTermsTemplate: p.paymentTermsTemplate?.code ?? null,
      paymentScheduleTerms: p.paymentSchedule.map((s) => s.paymentTermName ?? ""),
      termsTemplate: p.termsTemplate?.code ?? null,
      terms: p.terms,
    })),
    null,
    every && every.map((p) => ({ ...p, docStatus: DOCSTATUS[p.docStatus] })),
  );
}

/**
 * Changes whenever a PO is added, deleted or saved (updated_at moves on every PO write). One small
 * row read, so the 2-minute job need not read every PO to learn that nothing happened.
 */
export async function ordersFingerprint(kind: SourceKind): Promise<{ seen: string; takenAt: Date | null }> {
  if (kind === "snapshot") {
    const { takenAt } = await fromSnapshot();
    return { seen: `snapshot|${takenAt!.toISOString()}`, takenAt };
  }
  const [r] = await db.$queryRaw<{ n: number; m: Date | null }[]>`SELECT count(*)::int AS n, max(updated_at) AS m FROM purchase_orders`;
  return { seen: `${r?.n ?? 0}|${r?.m?.toISOString() ?? ""}`, takenAt: null };
}

type SnapshotRow = Omit<RegisterSource, "transactionDate" | "scheduleDate" | "createdAt"> & { transactionDate: string; scheduleDate: string | null; createdAt: string };

async function fromSnapshot(): Promise<RegisterOrders> {
  let file: { takenAt: string; rows: SnapshotRow[] };
  try {
    file = JSON.parse(await readFile(path.join(process.cwd(), SNAPSHOT_FILE), "utf8"));
  } catch {
    throw new Error(`The copy of the live ERP's POs (${SNAPSHOT_FILE}) cannot be read. The sheet keeps what it has.`);
  }
  // Without it, another login's new PO could not be told from the Procurement Manager's.
  if (file.rows.some((r) => !r.createdAt)) throw new Error(`The copy of the live ERP's POs (${SNAPSHOT_FILE}) does not say who made each PO. The sheet keeps what it has.`);
  return pick(
    file.rows.map((r) => ({ ...r, createdAt: new Date(r.createdAt), transactionDate: new Date(r.transactionDate), scheduleDate: r.scheduleDate ? new Date(r.scheduleDate) : null })),
    new Date(file.takenAt),
  );
}

/** `since`: only the POs saved from then on come with their values (a copy of the live ERP always comes whole). */
export const loadOrders = (kind: SourceKind, since: Date | null = null): Promise<RegisterOrders> => (kind === "snapshot" ? fromSnapshot() : fromDatabase(since));
