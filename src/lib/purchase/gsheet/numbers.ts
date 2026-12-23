// PO numbers in the PO Tracking Register: which POs belong in it, and their order (docs/17). Pure.
//
// Owner, 22-12-2026: only the active POs, one row each, the latest PO number first and numbered 1
// (PUR-ORD/26-27/02662 = S. No. 1, …/02661 = 2, and so on).
//
// "Active", as checked on the live ERP that day: a PO of the running number series that is not
// cancelled. The running series is 00001 (April 2025) to today's latest: 2025-26, which 2026-27
// carries on (docs/15 X1). It leaves out the 654 POs numbered PUR-ORD/24-25/…, a closed series of
// its own. The live count was 2,648. (2,662 is the latest PO's number, not a count: 14 numbers were
// deleted, 01514 exists only as a cancelled PO, and 02568 exists in both years.) No status filter
// gives the owner's set: 02662 itself, the example, is still a draft.

/** The financial year the running series began in (2025-26). */
export const FIRST_ACTIVE_YEAR = 25;

export interface PoNumber {
  /** First half of the financial year: 26 for 26-27. */
  year: number;
  serial: number;
  /** An amended PO's suffix (…/01023-2 → 2), else 0. */
  amendment: number;
}

export function parsePoNumber(number: string): PoNumber | null {
  const m = /\/(\d{2})-\d{2}\/(\d+)(?:-(\d+))?$/.exec(number.trim());
  return m ? { year: Number(m[1]), serial: Number(m[2]), amendment: Number(m[3] ?? 0) } : null;
}

/** 2025-26 and 2026-27 share one count; every other year has its own (docs/15 X1). */
const seriesOf = (year: number) => (year === 25 ? 26 : year);

/** Newest PO number first. A number in no known form goes last. */
export function newestFirst(a: string, b: string): number {
  const x = parsePoNumber(a);
  const y = parsePoNumber(b);
  if (!x || !y) return x ? -1 : y ? 1 : a < b ? 1 : a > b ? -1 : 0;
  return seriesOf(y.year) - seriesOf(x.year) || y.serial - x.serial || y.amendment - x.amendment || y.year - x.year;
}

export function isActivePo(po: { number: string; docStatus: string }): boolean {
  if (po.docStatus === "Cancelled") return false;
  const n = parsePoNumber(po.number);
  return !n || n.year >= FIRST_ACTIVE_YEAR;
}

// WHOSE POs (owner, 23-12-2026). Two logins raise POs in Buying: the Procurement Manager's, and the one that
// runs the whole Procurement ERP (Buying and Stock). The sheet is the Procurement Manager's, so from this change
// on it takes in only the POs made while signed in with his login. What was in it by then stays, whoever
// made it, and goes on following the ERP (docs/17).

/** The Procurement Manager's login. */
export const REGISTER_LOGIN = "procurement@pacific-surfaces.com";

/** 23-12-2026 17:08:13 IST: the sheet then held every active PO of the live ERP, 02681 the latest. */
export const OWN_POS_SINCE = new Date("2026-12-23T11:38:13.465Z");
const LAST_SHARED_SERIAL = 2681;

/**
 * Does the sheet take this PO in? By the account that made it: `createdBy` is the signed-in login's email, stamped
 * by the server as the PO is first saved (orders/save.ts) and never by the form. An amended PO is a new PO,
 * made by whoever amended it.
 */
export function isRegisterPo(po: { number: string; docStatus: string; createdBy: string | null; createdAt: Date }): boolean {
  return isActivePo(po) && (po.createdAt < OWN_POS_SINCE || (po.createdBy ?? "").trim().toLowerCase() === REGISTER_LOGIN);
}

/** A PO number of the shared days: its row is never taken out, not even when the PO is cancelled or deleted. */
export function isSharedNumber(number: string): boolean {
  const n = parsePoNumber(number);
  return !!n && n.year >= FIRST_ACTIVE_YEAR && seriesOf(n.year) === 26 && n.serial <= LAST_SHARED_SERIAL;
}
