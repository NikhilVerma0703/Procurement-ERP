// Landed Cost Voucher, the arithmetic (ERPNext 14.92.14 stock/doctype/landed_cost_voucher: landed_cost_voucher.py
// and .js, controllers/taxes_and_totals.py init_landed_taxes_and_totals). Final audit, 30-11-2026
// (docs/purchase/16): Thiru R entered one every few days on the old site (382; the last on 30-11-2026), each
// spreading freight, insurance or shipping over a receipt's rows by their Amount. Pure: the form keeps it
// live in the browser, the server works it out again on every save (stock/landed-cost.ts).

import { flt } from "../calc/pymath";
import { SITE_PRECISION } from "../calc/settings";

type Doc = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const rowsOf = (v: unknown): Doc[] => (Array.isArray(v) ? (v as Doc[]) : []);

/** The precision of the voucher's Currency fields (the site's currency precision, 3 since 13-11-2024). */
export const LCV_PRECISION = SITE_PRECISION.currency;

export const BASED_ON = ["Qty", "Amount", "Distribute Manually"] as const;

/** A charge row's Exchange Rate and Amount (Company Currency): init_landed_taxes_and_totals. */
export function chargeRow(t: Doc, companyCurrency: string): Doc {
  const accountCurrency = str(t.account_currency) || companyCurrency;
  const exchangeRate = accountCurrency === companyCurrency || !num(t.exchange_rate) ? 1 : num(t.exchange_rate);
  return { ...t, account_currency: accountCurrency, exchange_rate: exchangeRate, base_amount: flt(num(t.amount) * exchangeRate, LCV_PRECISION) };
}

/**
 * set_applicable_charges_on_item (the server's, as the form's set_applicable_charges_for_item): each row's share
 * of the total charges by its Qty or Amount, to the field's precision; the last row takes what rounding left.
 * Nothing changes under "Distribute Manually" or without charges. A total of 0 cannot be shared: the old message.
 */
export function distributeCharges(doc: Doc): Doc {
  const taxes = rowsOf(doc.taxes);
  const items = rowsOf(doc.items).map((r) => ({ ...r }));
  const basedOn = str(doc.distribute_charges_based_on) || "Amount";
  if (!taxes.length || basedOn === "Distribute Manually" || !items.length) return { ...doc, items };
  const field = basedOn.toLowerCase();
  const total = num(doc.total_taxes_and_charges);
  const cost = items.reduce((s, r) => s + num(r[field]), 0);
  let charged = 0;
  for (const r of items) {
    if (!cost && !num(r[field])) {
      throw new LandedCostError("It's not possible to distribute charges equally when total amount is zero, please set 'Distribute Charges Based On' as 'Quantity'");
    }
    r.applicable_charges = flt(num(r[field]) * (total / cost), LCV_PRECISION);
    charged += num(r.applicable_charges);
  }
  if (charged !== total) {
    const last = items[items.length - 1];
    last.applicable_charges = flt(num(last.applicable_charges) + (total - charged), LCV_PRECISION);
  }
  return { ...doc, items };
}

/** The voucher's totals as validate kept them: each charge's base amount, then their sum, then the shares. */
export function computeLandedCost(doc: Doc, companyCurrency: string): Doc {
  const taxes = rowsOf(doc.taxes).map((t) => chargeRow(t, companyCurrency));
  const total = flt(taxes.reduce((s, t) => s + num(t.base_amount), 0), LCV_PRECISION);
  return distributeCharges({ ...doc, taxes, total_taxes_and_charges: total });
}

/**
 * validate_applicable_charges_for_item (on_submit): one charge only when distributed by hand; the shares must add
 * up to the total (a difference under 2 in the last place goes to the last row).
 */
export function checkApplicableCharges(doc: Doc): Doc {
  const basedOn = str(doc.distribute_charges_based_on);
  const items = rowsOf(doc.items).map((r) => ({ ...r }));
  if (basedOn === "Distribute Manually" && rowsOf(doc.taxes).length > 1) {
    throw new LandedCostError(
      "Please keep one Applicable Charges, when 'Distribute Charges Based On' is 'Distribute Manually'. For more charges, please create another Landed Cost Voucher.",
    );
  }
  const field = basedOn.toLowerCase();
  const total = basedOn !== "Distribute Manually" ? items.reduce((s, r) => s + num(r[field]), 0) : items.reduce((s, r) => s + num(r.applicable_charges), 0);
  if (!total) throw new LandedCostError(`Total ${field} for all items is zero, may be you should change 'Distribute Charges Based On'`);
  const applied = items.reduce((s, r) => s + num(r.applicable_charges), 0);
  const diff = flt(num(doc.total_taxes_and_charges) - applied, LCV_PRECISION);
  if (Math.abs(diff) < 2 / 10 ** LCV_PRECISION) {
    if (items.length) items[items.length - 1].applicable_charges = flt(num(items[items.length - 1].applicable_charges) + diff, LCV_PRECISION);
  } else {
    throw new LandedCostError("Total Applicable Charges in Purchase Receipt Items table must be same as Total Taxes and Charges");
  }
  return { ...doc, items };
}

/** A user's refusal from the voucher's rules (with the old message). */
export class LandedCostError extends Error {}

/** The receipt rows' landed cost (set_landed_cost_voucher_amount): the submitted vouchers' shares of each row. */
export function landedAmounts(rows: readonly { receiptItem: string; charges: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.receiptItem, (out.get(r.receiptItem) ?? 0) + r.charges);
  return out;
}
