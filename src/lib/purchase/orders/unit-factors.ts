// A unit's conversion factor from the UOM Conversion Factor table (get_uom_conv_factor), for a PO row whose unit
// the item does not list (owner, 1 Dec 2026: "give all units access to add … make sure you add sqft unit too").
// The old site made its own short names beside the standard ones: SQM and SQMT are a Square Meter, SQFT a Square
// Foot (owner's question, 1 Dec 2026: "SQM and SQMT are same?" — both are a square metre). They are matched as the
// standard unit when a factor is looked up; the names themselves are not changed. Pure.

/** The standard unit a short name stands for. */
export const UNIT_ALIASES: Readonly<Record<string, string>> = {
  SQM: "Square Meter",
  SQMT: "Square Meter",
  SQFT: "Square Foot",
};

export const canonicalUnit = (u: string) => UNIT_ALIASES[u.trim().toUpperCase()] ?? u;

export type UnitTableRow = { from_uom?: string | null; to_uom?: string | null; value?: string | number | null };

/** How many of `stock` make one `uom`, from the table; 1 when they are the same unit; null when unknown. */
export function factorFromTable(rows: readonly UnitTableRow[], uom: string, stock: string): number | null {
  const u = canonicalUnit(uom);
  const s = canonicalUnit(stock);
  if (u === s) return 1;
  for (const r of rows) {
    const v = Number(r.value);
    if (v > 0 && r.from_uom === u && r.to_uom === s) return v;
  }
  for (const r of rows) {
    const v = Number(r.value);
    if (v > 0 && r.from_uom === s && r.to_uom === u) return Number((1 / v).toPrecision(9));
  }
  return null;
}
