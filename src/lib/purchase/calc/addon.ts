// What the custom add-on `pacific_group` added to the PO calculation. Its code was never
// released; these rules come from calling its functions on the live site (16-11-2026,
// docs/reference/live-capture/addon-server-probe-2026-11-16.md) and from the 3,199 stored POs
// (golden check, Step 4). Pure.
import { flt } from "./pymath";
import { SITE_PRECISION, type Precision } from "./settings";

// Cost Overheads (service charges such as freight or insurance) are the add-on's other rule: they
// join the Grand Total inside ERPNext's own totals step, so they live in totals.ts
// (calculateTotals). The GST on a charge is a separate Actual tax row.

export interface AddonGstColumns {
  igst: number;
  igstAmt: number;
  cgst: number;
  cgstAmt: number;
  sgst: number;
  sgstAmt: number;
}

export const NO_ADDON_GST: AddonGstColumns = { igst: 0, igstAmt: 0, cgst: 0, cgstAmt: 0, sgst: 0, sgstAmt: 0 };

/** The columns as typed on a row, and the row amount they were typed for. */
export interface TypedAddonGst extends AddonGstColumns {
  basis: number;
}

/** A column's amount for a row amount and rate, as the add-on worked it out. */
export const addonGstAmount = (amount: number, rate: number, precision: Precision = SITE_PRECISION) =>
  flt((amount * rate) / 100, precision.float);

/**
 * The add-on's own GST columns on an item row (shown on the form and printed on the PO sheet):
 * from the row's Item Tax Template, the highest rate is IGST and the lowest is CGST = SGST;
 * the amount is the row amount × rate. Out-State POs fill IGST, In-State POs fill CGST and SGST.
 * A row without a template, or a PO of any other tax category, gets none.
 * The old form filled them in the browser, 2 s after an item, qty or rate was typed, so many
 * stored rows are stale or empty; here they are computed on every save, unless they were typed
 * (typedAddonGst).
 */
export function addonGstColumns(
  amount: number,
  templateRates: readonly number[] | null,
  taxCategory: string | null,
  precision: Precision = SITE_PRECISION,
): AddonGstColumns {
  if (!templateRates?.length) return { ...NO_ADDON_GST };
  const max = Math.max(...templateRates);
  const min = Math.min(...templateRates);
  if (taxCategory === "Out-State") return { ...NO_ADDON_GST, igst: max, igstAmt: addonGstAmount(amount, max, precision) };
  if (taxCategory === "In-State") {
    const amt = addonGstAmount(amount, min, precision);
    return { ...NO_ADDON_GST, cgst: min, cgstAmt: amt, sgst: min, sgstAmt: amt };
  }
  return { ...NO_ADDON_GST };
}

/**
 * The columns typed on the row (owner, 07-12-2026: "SGST %, CGST %, IGST %, SGST Amt, CGST Amt …
 * cannot be edited. Enable editing", as they could be on the old site, where they were plain
 * fields). Kept as typed while the row amount is the one they were typed for; once the amount has
 * changed (a quantity or rate typed later, Update Items), the typed rates stay and each amount is
 * the new row amount × its rate, as the add-on worked them out. The tax rows charge them too
 * (typedGstCharges).
 */
export function typedAddonGst(amount: number, typed: TypedAddonGst, precision: Precision = SITE_PRECISION): AddonGstColumns {
  const same = flt(typed.basis, precision.currency) === flt(amount, precision.currency);
  const amt = (rate: number, typedAmount: number) => (same ? flt(typedAmount, precision.float) : addonGstAmount(amount, rate, precision));
  return {
    igst: flt(typed.igst, precision.float),
    igstAmt: amt(typed.igst, typed.igstAmt),
    cgst: flt(typed.cgst, precision.float),
    cgstAmt: amt(typed.cgst, typed.cgstAmt),
    sgst: flt(typed.sgst, precision.float),
    sgstAmt: amt(typed.sgst, typed.sgstAmt),
  };
}

/**
 * One column typed on a row: the row's columns as they stand (`shown`: typed, or from the
 * template), with that column changed. A typed rate also works out its amount, as the add-on did;
 * a typed amount stands as typed. The whole row is then typed, for the row amount it is now.
 */
export function typeAddonGst(
  shown: AddonGstColumns,
  amount: number,
  field: keyof AddonGstColumns,
  value: number,
  precision: Precision = SITE_PRECISION,
): TypedAddonGst {
  const next: TypedAddonGst = { ...pickColumns(shown), basis: amount, [field]: value };
  if (field === "igst" || field === "cgst" || field === "sgst") next[`${field}Amt`] = addonGstAmount(amount, value, precision);
  return next;
}

const pickColumns = (c: AddonGstColumns): AddonGstColumns => ({
  igst: c.igst, igstAmt: c.igstAmt, cgst: c.cgst, cgstAmt: c.cgstAmt, sgst: c.sgst, sgstAmt: c.sgstAmt,
});

/** The GST types the add-on's columns stand for. */
export const ADDON_GST_TYPES = ["igst", "cgst", "sgst"] as const;
export type AddonGstType = (typeof ADDON_GST_TYPES)[number];

/** The add-on column a GST Settings tax type falls in (its reverse-charge account too); null for cess and non-GST accounts. */
export function addonGstTypeOf(gstTaxType: string | null | undefined): AddonGstType | null {
  const base = (gstTaxType ?? "").replace(/_rcm$/, "");
  return (ADDON_GST_TYPES as readonly string[]).includes(base) ? (base as AddonGstType) : null;
}

/**
 * The GST typed on a row, charged on the tax rows (owner, 07-12-2026: the edited CGST, SGST, IGST
 * "must be reflected everywhere … especially in the Purchase Taxes and Charges table, tax amounts,
 * and final PO totals"). Each typed % becomes the row's own rate on the tax rows of its GST type,
 * as ERPNext takes an Item Tax Template's rate (`item_tax_rate`), and each typed amount the row's
 * tax on those rows (totals.ts: typedTaxAmounts). A reverse-charge row keeps the sign of the rate
 * it had.
 */
export function typedGstCharges(
  typed: TypedAddonGst,
  itemTaxRate: Readonly<Record<string, number>>,
  taxes: readonly { accountHead: string; rate: number; gstTaxType: string | null }[],
): { itemTaxRate: Record<string, number>; typedTaxAmounts: { basis: number; amounts: Record<string, number> } } {
  const rates: Record<string, number> = { ...itemTaxRate };
  const amounts: Record<string, number> = {};
  for (const t of taxes) {
    const type = addonGstTypeOf(t.gstTaxType);
    if (!type) continue;
    const before = Object.prototype.hasOwnProperty.call(itemTaxRate, t.accountHead) ? itemTaxRate[t.accountHead] : t.rate;
    const sign = before < 0 ? -1 : 1;
    rates[t.accountHead] = sign * typed[type];
    amounts[t.accountHead] = sign * typed[`${type}Amt`];
  }
  return { itemTaxRate: rates, typedTaxAmounts: { basis: typed.basis, amounts } };
}

/**
 * What the tax rows charge a row now (its GST rates, India Compliance's item details), as the
 * add-on's columns: where typing starts from on a row not yet typed, so a column left alone keeps
 * charging what it charged (a row whose columns print 0 for want of a template still pays the tax
 * rows' rate).
 */
export function chargedAddonGst(
  rates: { igst_rate: number; cgst_rate: number; sgst_rate: number },
  amount: number,
  precision: Precision = SITE_PRECISION,
): AddonGstColumns {
  const col = (rate: number) => flt(rate, precision.float);
  return {
    igst: col(rates.igst_rate), igstAmt: addonGstAmount(amount, col(rates.igst_rate), precision),
    cgst: col(rates.cgst_rate), cgstAmt: addonGstAmount(amount, col(rates.cgst_rate), precision),
    sgst: col(rates.sgst_rate), sgstAmt: addonGstAmount(amount, col(rates.sgst_rate), precision),
  };
}
