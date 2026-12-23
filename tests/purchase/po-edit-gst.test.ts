// 07-12-2026 (owner): on a draft PO the item row's "Tax And Charges" (SGST %, CGST %, IGST % and
// their amounts), its HSN/SAC, and the tax rows' Amount and Service Price can be typed, saved and
// printed; and the GST typed on an item "must be reflected everywhere … especially in the Purchase
// Taxes and Charges table, tax amounts, and final PO totals". The rules that need no database: the
// engine keeps typed columns and charges them on the tax rows of their type (the taxes and totals
// follow), typing starts from what the rows charge, a GST with no tax row is refused, the tax rows'
// rate follows a rate every item shares, a new item or template drops what was typed, and a typed
// tax amount makes its row Actual.
import { describe, expect, it } from "vitest";
import { emptyItemRow, emptyTaxRow } from "@/components/purchase/form/rows";
import { addonGstColumns, chargedAddonGst, typeAddonGst, typedAddonGst, typedGstCharges } from "@/lib/purchase/calc/addon";
import { calculatePurchaseOrder } from "@/lib/purchase/calc/index";
import { engineInput, type EngineMasters } from "@/lib/purchase/orders/engine-input";
import { itemRowPatch, orderFormSchema, taxAmountPatch, type ItemRowValues, type OrderFormValues, type TaxRowValues } from "@/lib/purchase/orders/form-schema";
import { gstIssue, type GstContext } from "@/lib/purchase/orders/gst-rules";
import { taxRatesForTypedGst, typedGstIssues } from "@/lib/purchase/orders/typed-gst";

const INR = { code: "INR", smallestFraction: 0, fraction: "Paisa", numberFormat: "#,###.###" };
const masters: EngineMasters = {
  currencies: { INR },
  companyCurrency: "INR",
  itemTaxTemplates: { "GST 5%": { rates: { "Input Tax CGST - X": 2.5, "Input Tax SGST - X": 2.5, "Input Tax IGST - X": 5 }, gstTreatment: "Taxable" } },
  gstAccountTypes: { "Input Tax IGST - X": "igst", "Input Tax CGST - X": "cgst", "Input Tax SGST - X": "sgst", "Input Tax CGST RCM - X": "cgst_rcm" },
};

const item = (over: Partial<ItemRowValues> = {}): ItemRowValues => ({
  ...emptyItemRow("2026-12-10"), itemCode: "GLOVES", itemName: "Cotton Gloves", qty: 100, uom: "Nos", rate: 56, itemTaxTemplate: "GST 5%", ...over,
});
const taxRow = (accountHead: string, rate: number, over: Partial<TaxRowValues> = {}): TaxRowValues => ({
  ...emptyTaxRow(), chargeType: "On Net Total", accountHead, rate, ...over,
});

function values(items: ItemRowValues[], over: Partial<OrderFormValues> = {}): OrderFormValues {
  return {
    supplier: "S", transactionDate: "2026-12-07", scheduleDate: null, company: "C", shipmentType: null, modeOfTransport: null,
    purposeOfPurchase: null, currency: "INR", conversionRate: 1, taxCategory: "In-State", items,
    taxes: [taxRow("Input Tax CGST - X", 2.5), taxRow("Input Tax SGST - X", 2.5)],
    ...over,
  };
}
const figures = (v: OrderFormValues) => calculatePurchaseOrder(engineInput(orderFormSchema.parse(v), masters));
const NINE = { igst: 0, igstAmt: 0, cgst: 9, cgstAmt: 503.5, sgst: 9, sgstAmt: 503.5, basis: 5600 };

describe("the add-on's GST columns typed on an item row", () => {
  it("are worked out from the Item Tax Template until one is typed", () => {
    const c = figures(values([item()]));
    expect(c.items[0]).toMatchObject({ cgst: 2.5, cgstAmt: 140, sgst: 2.5, sgstAmt: 140, igst: 0, igstAmt: 0 });
    // A row without a template gets none (the "white waste" row of PUR-ORD/26-27/02602).
    expect(figures(values([item({ itemTaxTemplate: null })])).items[0]).toMatchObject({ cgst: 0, cgstAmt: 0, sgst: 0, sgstAmt: 0 });
  });

  it("a typed rate works out its amount; a typed amount stands; the rest are kept as shown", () => {
    const shown = addonGstColumns(5600, null, "In-State");
    const r1 = typeAddonGst(shown, 5600, "cgst", 9);
    expect(r1).toEqual({ igst: 0, igstAmt: 0, cgst: 9, cgstAmt: 504, sgst: 0, sgstAmt: 0, basis: 5600 });
    const r2 = typeAddonGst(r1, 5600, "cgstAmt", 503.5);
    expect(r2).toMatchObject({ cgst: 9, cgstAmt: 503.5, basis: 5600 });
  });

  it("are charged on the tax rows of their type: the taxes, the totals and the GST details follow", () => {
    const before = figures(values([item()]));
    expect(before.taxes.map((t) => t.taxAmount)).toEqual([140, 140]);
    expect([before.totalTaxesAndCharges, before.grandTotal]).toEqual([280, 5880]);

    const c = figures(values([item({ addonGst: NINE })]));
    expect(c.items[0]).toMatchObject({ cgst: 9, cgstAmt: 503.5, sgst: 9, sgstAmt: 503.5, igst: 0, igstAmt: 0 });
    // The typed amounts are this item's tax on the CGST and SGST rows (the template's 2.5 % no longer applies).
    expect(c.taxes.map((t) => t.taxAmount)).toEqual([503.5, 503.5]);
    expect(c.taxes.map((t) => t.itemWiseTaxDetail.GLOVES)).toEqual([[9, 503.5], [9, 503.5]]);
    expect([c.netTotal, c.totalTaxesAndCharges, c.grandTotal, c.roundedTotal, c.inWords]).toEqual([5600, 1007, 6607, 6607, "INR Six Thousand, Six Hundred And Seven only."]);
    expect(c.items[0].gst).toMatchObject({ cgst_rate: 9, cgst_amount: 503.5, sgst_rate: 9, sgst_amount: 503.5 });
  });

  it("a typed rate alone charges rate × amount; one item typed, another from its template", () => {
    const twelve = typeAddonGst(addonGstColumns(5600, [2.5, 2.5, 5], "In-State"), 5600, "cgst", 12);
    const c = figures(values([item({ addonGst: twelve }), item({ itemCode: "TAPE", itemName: "Tape", qty: 10, rate: 20 })]));
    // CGST: 12 % of 5,600 + 2.5 % of 200; SGST: both at the template's 2.5 %.
    expect(c.taxes.map((t) => t.taxAmount)).toEqual([677, 145]);
    expect(c.grandTotal).toBe(6622);
  });

  it("keep their rates when the row amount changes: the amounts and the taxes worked out again", () => {
    expect(typedAddonGst(5600, NINE)).toMatchObject({ cgstAmt: 503.5 });
    expect(typedAddonGst(11200, NINE)).toMatchObject({ cgst: 9, cgstAmt: 1008, sgst: 9, sgstAmt: 1008 });
    // Through the form: the quantity doubled after typing.
    const c = figures(values([item({ qty: 200, addonGst: NINE })]));
    expect(c.items[0]).toMatchObject({ cgst: 9, cgstAmt: 1008 });
    expect(c.taxes.map((t) => t.taxAmount)).toEqual([1008, 1008]);
    expect(c.grandTotal).toBe(13216);
  });

  it("under a discount spread over the items, the typed rate applies to the discounted amount", () => {
    const c = figures(values([item({ addonGst: NINE })], { applyDiscountOn: "Net Total", discountAmount: 600 }));
    expect(c.items[0].netAmount).toBe(5000);
    expect(c.taxes.map((t) => t.taxAmount)).toEqual([450, 450]);
  });

  it("start, when first typed, from what the tax rows charge the row", () => {
    // No template: the columns print 0, but the CGST and SGST rows charge their 2.5 %.
    const c = figures(values([item({ itemTaxTemplate: null })]));
    expect(c.items[0]).toMatchObject({ cgst: 0, sgst: 0 });
    const from = chargedAddonGst(c.items[0].gst, c.items[0].amount);
    expect(from).toEqual({ igst: 0, igstAmt: 0, cgst: 2.5, cgstAmt: 140, sgst: 2.5, sgstAmt: 140 });
    // Typing CGST 9 leaves SGST charging what it charged.
    const typed = typeAddonGst(from, 5600, "cgst", 9);
    const after = figures(values([item({ itemTaxTemplate: null, addonGst: typed })]));
    expect(after.taxes.map((t) => t.taxAmount)).toEqual([504, 140]);
  });

  it("are refused below zero", () => {
    const bad = orderFormSchema.safeParse(values([item({ addonGst: { ...NINE, cgst: -1 } })]));
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0].message).toBe("CGST % cannot be negative");
    // Absent, as from Update Items' new rows or an older form: from the template.
    expect(orderFormSchema.parse(values([item()])).items[0].addonGst).toBeNull();
  });

  it("are refused when the tax table has no row of their type to charge them on", () => {
    const v = values([item({ addonGst: { ...NINE, igst: 18, igstAmt: 1008 } })]);
    expect(typedGstIssues(v.items, v.taxes!, masters.gstAccountTypes)).toEqual([
      {
        key: "items.0.addonGst.igst",
        message: "Row #1: IGST 18% is typed, but Purchase Taxes and Charges has no IGST row to charge it on. Add the IGST row, or set IGST to 0.",
      },
    ]);
    expect(typedGstIssues([item({ addonGst: NINE })], v.taxes!, masters.gstAccountTypes)).toEqual([]);
    expect(typedGstIssues([item()], [], masters.gstAccountTypes)).toEqual([]);
  });

  it("set the tax rows' Tax Rate when every item has the same one", () => {
    const taxes = values([]).taxes!;
    const twelve = { ...NINE, cgst: 12, cgstAmt: 672, sgst: 12, sgstAmt: 672 };
    const synced = taxRatesForTypedGst([item({ addonGst: twelve }), item({ addonGst: twelve })], taxes, masters.gstAccountTypes);
    expect(synced.map((t) => t.rate)).toEqual([12, 12]);
    // Items at different rates, or one not typed: the rows keep their rate (the same list back).
    expect(taxRatesForTypedGst([item({ addonGst: twelve }), item({ addonGst: NINE })], taxes, masters.gstAccountTypes)).toBe(taxes);
    expect(taxRatesForTypedGst([item({ addonGst: twelve }), item()], taxes, masters.gstAccountTypes)).toBe(taxes);
    // An Actual row keeps what was typed on it; a reverse-charge row keeps its sign.
    const mixed = [taxRow("Input Tax CGST - X", 2.5, { chargeType: "Actual", taxAmount: 140 }), taxRow("Input Tax CGST RCM - X", -2.5)];
    expect(taxRatesForTypedGst([item({ addonGst: twelve })], mixed, masters.gstAccountTypes).map((t) => t.rate)).toEqual([2.5, -12]);
    // The rates it sets change no amount: every item is charged at its own typed rate.
    const before = figures(values([item({ addonGst: twelve })]));
    const after = figures(values([item({ addonGst: twelve })], { taxes: synced }));
    expect(after.taxes.map((t) => t.taxAmount)).toEqual(before.taxes.map((t) => t.taxAmount));
  });

  it("charge a reverse-charge row with the sign of its rate", () => {
    const charges = typedGstCharges(NINE, {}, [
      { accountHead: "Input Tax CGST - X", rate: 2.5, gstTaxType: "cgst" },
      { accountHead: "Input Tax CGST RCM - X", rate: -2.5, gstTaxType: "cgst_rcm" },
      { accountHead: "Freight", rate: 0, gstTaxType: null },
    ]);
    expect(charges.itemTaxRate).toEqual({ "Input Tax CGST - X": 9, "Input Tax CGST RCM - X": -9 });
    expect(charges.typedTaxAmounts).toEqual({ basis: 5600, amounts: { "Input Tax CGST - X": 503.5, "Input Tax CGST RCM - X": -503.5 } });
  });

  it("are dropped for another item or Item Tax Template, and the typed HSN for another item", () => {
    const typed = { igst: 0, igstAmt: 0, cgst: 9, cgstAmt: 504, sgst: 9, sgstAmt: 504, basis: 5600 };
    const row = item({ addonGst: typed, gstHsnCode: "6116" });
    expect(itemRowPatch(row, { qty: 5 })).toEqual({ qty: 5 });
    expect(itemRowPatch(row, { itemTaxTemplate: "GST 5%" })).toEqual({ itemTaxTemplate: "GST 5%" });
    expect(itemRowPatch(row, { itemTaxTemplate: "GST 18%" })).toEqual({ itemTaxTemplate: "GST 18%", addonGst: null });
    expect(itemRowPatch(row, { itemCode: "WASTE" })).toEqual({ itemCode: "WASTE", addonGst: null, gstHsnCode: null });
    expect(itemRowPatch(row, { addonGst: { ...typed, cgst: 2.5 } })).toEqual({ addonGst: { ...typed, cgst: 2.5 } });
  });
});

describe("a tax row's Amount typed", () => {
  it("makes a row that is not Actual into an Actual one, its rate kept", () => {
    expect(taxAmountPatch({ chargeType: "On Net Total" }, 161)).toEqual({ chargeType: "Actual", rowId: null, taxAmount: 161 });
    expect(taxAmountPatch({ chargeType: "Actual" }, 161)).toEqual({ taxAmount: 161 });
  });

  it("a GST amount within a rupee of its rate is accepted; a different one is refused, as India Compliance did", () => {
    const ctx: GstContext = {
      companyGstin: "33AAAAA0000A1Z5", companyIsIndianRegistered: true, billingAddress: "Billing", billingAddressGstCategory: "Registered Regular",
      supplierAddress: "Supplier", supplierGstin: "33PQRST5678K1Z2", supplierStateNumber: "33", gstCategory: "Registered Regular",
      placeOfSupply: "33-Tamil Nadu", isReverseCharge: false,
    };
    const typedTax = (amount: number, items = [item()]) => {
      const v = values(items);
      v.taxes = v.taxes!.map((t, i) => (i === 0 ? { ...t, ...taxAmountPatch(t, amount) } : t));
      const d = orderFormSchema.parse(v);
      return gstIssue(d, calculatePurchaseOrder(engineInput(d, masters)), ctx);
    };
    expect(typedTax(140.5)).toBeNull();
    expect(typedTax(200)?.message).toMatch(/Charge Type is set to Actual. However, Tax Amount .* is incorrect/);
    // Against the item's typed rate when its GST is typed: 9 % of 5,600 is 504.
    expect(typedTax(504, [item({ addonGst: NINE })])).toBeNull();
    expect(typedTax(140, [item({ addonGst: NINE })])?.message).toMatch(/is incorrect/);
  });
});

describe("Update Items on a submitted PO carries the row's GST (procurement, 07-12-2026)", () => {
  it("the dialog sends SGST, CGST and IGST %, and the server types them on the row", async () => {
    const { readFileSync } = await import("node:fs");
    const server = readFileSync("src/lib/purchase/orders/transitions.ts", "utf8").replace(/\r\n/g, "\n");
    expect(server).toMatch(/gst: z\s*\.object\(\{\s*igst: z\.number\(\)\.min\(0/);
    expect(server).toMatch(/v\.scheduleDate === r\.scheduleDate && r\.gst === undefined;/);
    expect(server).toMatch(/\{ addonGst: g && \{ \.\.\.g, igstAmt: 0, cgstAmt: 0, sgstAmt: 0, basis: 0 \} \}/);
    expect(server.match(/\.\.\.typedGst\(r\.gst\)/g)?.length).toBe(2);
    const dialog = readFileSync("src/components/purchase/form/UpdateItemsDialog.tsx", "utf8").replace(/\r\n/g, "\n");
    expect(dialog).toMatch(/\["sgst", "SGST %"\], \["cgst", "CGST %"\], \["igst", "IGST %"\]/);
    // Typed rates leave basis 0, so each amount is the new row amount x its rate.
    expect(typedAddonGst(1000, { igst: 0, igstAmt: 0, cgst: 9, cgstAmt: 0, sgst: 9, sgstAmt: 0, basis: 0 })).toMatchObject({ cgstAmt: 90, sgstAmt: 90 });
  });
});
