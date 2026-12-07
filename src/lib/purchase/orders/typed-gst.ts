// GST typed on a draft's item rows (the add-on's SGST %, CGST %, IGST % and amounts; owner,
// 07-12-2026: the edited values "must be reflected everywhere … especially in the Purchase Taxes
// and Charges table, tax amounts, and final PO totals"). The engine charges them on the tax rows of
// their GST type (calc/addon.ts typedGstCharges); here, what the form and the save add around
// that. Pure.
import { ADDON_GST_TYPES, addonGstTypeOf, type AddonGstType } from "../calc/addon";
import type { ItemRowValues, TaxRowValues } from "./form-schema";

const LABEL: Record<AddonGstType, string> = { igst: "IGST", cgst: "CGST", sgst: "SGST" };

const n = (v: unknown) => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : 0;
};

export interface TypedGstIssue {
  /** The field it belongs to (the row's typed column). */
  key: string;
  message: string;
}

/**
 * A GST typed on a row with no tax row of its type to charge it (IGST on a PO whose taxes are CGST
 * and SGST, say) would be printed on the sheet but in no tax or total: refused on save, and shown
 * in the row's form as it is typed.
 */
export function typedGstIssues(
  items: readonly Pick<ItemRowValues, "addonGst">[],
  taxes: readonly Pick<TaxRowValues, "accountHead">[],
  gstAccountTypes: Readonly<Record<string, string>>,
): TypedGstIssue[] {
  const charged = new Set(taxes.map((t) => gstAccountTypes[t.accountHead]).filter(Boolean));
  const out: TypedGstIssue[] = [];
  items.forEach((it, i) => {
    if (!it.addonGst) return;
    for (const type of ADDON_GST_TYPES) {
      const rate = n(it.addonGst[type]);
      const amount = n(it.addonGst[`${type}Amt`]);
      if ((!rate && !amount) || charged.has(type)) continue;
      const what = rate ? `${LABEL[type]} ${rate}%` : `${LABEL[type]} Amt ${amount}`;
      out.push({
        key: `items.${i}.addonGst.${type}`,
        message: `Row #${i + 1}: ${what} is typed, but Purchase Taxes and Charges has no ${LABEL[type]} row to charge it on. Add the ${LABEL[type]} row, or set ${LABEL[type]} to 0.`,
      });
    }
  });
  return out;
}

/**
 * The tax rows' own Tax Rate, following the GST typed on the items: when every item row has the
 * same typed rate of a GST type, the rows of that type show it (a reverse-charge row with its
 * sign). It changes no amount, as every item is then charged at its own typed rate; it keeps the
 * table telling the same rate as the items. Actual rows keep what was typed on them. Pure; the
 * same list back when nothing changes.
 */
export function taxRatesForTypedGst(
  items: readonly Pick<ItemRowValues, "addonGst">[],
  taxes: TaxRowValues[],
  gstAccountTypes: Readonly<Record<string, string>>,
): TaxRowValues[] {
  if (!items.length || !items.every((it) => it.addonGst)) return taxes;
  let changed = false;
  const out = taxes.map((t) => {
    const type = addonGstTypeOf(gstAccountTypes[t.accountHead]);
    if (!type || t.chargeType === "Actual") return t;
    const rates = new Set(items.map((it) => n(it.addonGst![type])));
    if (rates.size !== 1) return t;
    const [typed] = rates;
    const rate = n(t.rate) < 0 ? -typed : typed;
    if (n(t.rate) === rate) return t;
    changed = true;
    return { ...t, rate };
  });
  return changed ? out : taxes;
}
