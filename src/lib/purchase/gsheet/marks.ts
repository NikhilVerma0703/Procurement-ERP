// Which cells were edited by hand in the PO Tracking Register (docs/17). Pure: no I/O.
//
// Owner decision (23-12-2026): every cell of the sheet can be edited, the edit stays, and it never
// reaches the ERP. So beside each PO the hidden ERP Sync column keeps a mark of what the sync last
// put in each of its cells. A cell that no longer matches its mark was edited by hand, and the sync
// leaves it alone. The marks are in the sheet, not in the database, so they move with their row when
// it is sorted and go with the sheet to whichever ERP fills it.
import type { CellValue } from "./rows";
import type { TrackedKey } from "./columns";

export type Marks = Partial<Record<TrackedKey, string>>;

/** One letter for each column: a column added later has no mark yet, and the others keep theirs. */
const CODE: Record<TrackedKey, string> = {
  slNo: "n",
  date: "d",
  poNumber: "p",
  supplierName: "s",
  totalAmount: "t",
  paymentTerms: "y",
  deliveryTerms: "l",
  deliveryStatus: "v",
  poStatus: "o",
  supplierGstin: "g",
  expectedDelivery: "e",
};
const KEYS = Object.keys(CODE) as TrackedKey[];
const KEY_OF = new Map(KEYS.map((k) => [CODE[k], k]));

/** A value as the sheet gives it back → its mark (FNV-1a, 32 bits). Numbers to the paisa; blank is blank. */
export function markOf(value: unknown): string {
  const text = value === undefined || value === null || value === "" ? "" : typeof value === "number" ? `n${(Math.round(value * 100) / 100).toString()}` : `s${String(value)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

export function marksToCell(marks: Marks): CellValue {
  return KEYS.filter((k) => marks[k] !== undefined).map((k) => CODE[k] + marks[k]).join(" ");
}

export function marksFromCell(cell: unknown): Marks {
  const out: Marks = {};
  for (const part of String(cell ?? "").split(" ")) {
    const key = KEY_OF.get(part.slice(0, 1));
    if (key && part.length > 1) out[key] = part.slice(1);
  }
  return out;
}

/** Is this cell someone's own? Without a mark (a row they typed themselves): whenever it is filled. */
export function isEdited(value: unknown, mark: string | undefined): boolean {
  return markOf(value) !== (mark ?? markOf(""));
}
