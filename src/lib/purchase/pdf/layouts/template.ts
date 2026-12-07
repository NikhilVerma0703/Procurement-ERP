/* eslint-disable @typescript-eslint/no-explicit-any */
// "PURCHASE ORDER TEMPLATE" (the old site's Print Format of 05-09-2025), drawn
// as its HTML lays it out, inside the A4 page's 15 mm margins.
//
// Why not as the old site printed it (07-12-2026, owner): until 04-12-2026 the
// print view showed this format as an HTML page, which Chrome laid out as the
// template means it: the order details as a grid (PO NO | PO DATE, CURRENCY |
// DELIVERY DATE, MODE OF TRANSPORT | PURPOSE), PAYMENT TERMS beside our
// address, the totals in two halves, "FOR PACIFIC …" on the right. Its
// Bootstrap rows reached past the box, so the right border was cut on paper.
// On 04-12 the print view moved to this PDF sheet, which was then a copy of the
// old site's wkhtmltopdf output: that browser had no flexbox, so the grid's
// right-hand column fell under the left one, leaving short stray rules and no
// right-hand column. The owner: "the entire right-side border gets cut off …
// restore the previous correct professional layout". So the sheet is the
// template's own layout, with every rule closed inside the box: a heading
// grid of three columns (our address and the supplier's, and the order
// details' two), the items table joined to it, the tables after the items,
// the totals box with the signature boxes joined under it, and the signatory
// block on the right. The values printed are the same as before (pyfmt.ts),
// and the shipping block is "From :" (owner, 1 Dec 2026; po-formats.ts).
// The owner's final corrections (07-12-2026): the signatory block at the
// bottom right, not centred; the totals box without REMARKS, and only four
// notes (the "REFER TO ANNEXURE" one left out).
// Pure.
import { dmy, jinja, pyStr } from "../pyfmt";
import type { PoSheet } from "../sheet";
import {
  addressOrNone, b, box, bullets, factoryFooter, itemPages, LINE, logoAndTitle, NOTES, pairTable, para, scheduleItems,
  serviceRows, sheetDocument, taxRows, termsNodes, thenEmptyLines, TIGHT, W, type Measure,
} from "./parts";

type Assets = { logo: string | null; measure: Measure };

const black = () => "#000000";
/** The grid cells' padding (2px). */
const PAD = 1.5;
/** The address column's left padding (its 2px and the box's 2px). */
const ADDRESS_PAD = 3;
/** Content widths: the addresses take half the box, the order details' two columns a quarter each (the last is "*"). */
const ADDRESS_COL = W / 2 - LINE - ADDRESS_PAD - PAD;
const DETAIL_COL = W / 4 - LINE - 2 * PAD;

/**
 * The TEMPLATE's notes say "TERMS & CONDITIONS MENTIONED". The first ("PLEASE REFER TO ANNEXURE
 * FOR TERMS AND CONDITIONS …") is left out and the other four numbered 1–4 (owner, 07-12-2026).
 */
const TEMPLATE_NOTES = NOTES.slice(1).map((n, i) => n.replace(/^\d+\. /, `${i + 1}. `).replace("AND TERMS CONDITIONS", "AND TERMS & CONDITIONS"));
/** The TEMPLATE's footer: "LIMITED" spelled right, the punctuation tidied. */
const TEMPLATE_FACTORY = [
  "PACIFIC ENGINEERED SURFACES PRIVATE LIMITED",
  "Factory: SY.NO73/2B, NALLANGANAKOTAPALLI, N.H.7, HOSUR Krishnagiri, Tamil Nadu, 635109, India.",
  "Email: pespl@thepacific.group; www.pacific.group; Tel: +91 8123514050; CIN: U51909TZ2020PCTC03915",
];

/**
 * The heading box, one table so every rule meets the box:
 *
 *   logo · PURCHASE ORDER                                          (the three columns joined)
 *   To : supplier           | PO NO             | PO DATE
 *     (its rows down to     | CURRENCY          | DELIVERY DATE
 *      the delivery term)   | MODE OF TRANSPORT | PURPOSE
 *                           | SHIPMENT TYPE                     (joined)
 *                           | DELIVERY TERM · its bullets       (joined)
 *   From : our address      | PAYMENT TERMS · its bullets       (joined)
 *
 * A long supplier address makes the delivery term's row taller, and long delivery terms the
 * supplier's cell (pdfmake gives a spanning cell's extra height to its last row).
 */
export function templateHeading(s: PoSheet, logo: string | null): any {
  const line = (text: string) => para(b(text));
  const supplier = {
    stack: [line(`To : ${jinja(s.supplierAddress)}`), ...addressOrNone(s.addressDisplay).map(line)],
    rowSpan: 5,
  };
  const deliveryTerm = {
    stack: [line("DELIVERY TERM :"), bullets([jinja(s.tcName), { stack: termsNodes(s.terms) }])],
    colSpan: 2,
  };
  const shipping = {
    stack: [line(`From : ${jinja(s.shippingAddress)}`), ...addressOrNone(s.shippingAddressDisplay).map((l) => para(l))],
  };
  const payment = {
    stack: [
      para([b("PAYMENT TERMS:"), ` ${jinja(s.paymentTermsTemplate)}`]),
      ...(s.schedule.length ? [bullets(scheduleItems(s))] : []),
    ],
    colSpan: 2,
  };
  return {
    table: {
      widths: [ADDRESS_COL, DETAIL_COL, "*"],
      // The logo row is 55.5pt, as on every sheet (the logo and title are placed on the page).
      // No dontBreakRows: pdfmake would draw each row apart and then move it, logo and all (the
      // logo is placed on the page). The heading always starts a page, so it never breaks.
      heights: (row: number) => (row === 0 ? 55.5 : "auto"),
      body: [
        [{ ...logoAndTitle(logo), colSpan: 3 }, {}, {}],
        [supplier, line(`PO NO : ${s.number}`), line(`PO DATE: ${dmy(s.transactionDate)}`)],
        [{}, line(`CURRENCY : ${s.currency}`), line(`DELIVERY DATE: ${dmy(s.scheduleDate)}`)],
        [{}, line(`MODE OF TRANSPORT: ${jinja(s.modeOfTransport)}`), line(`PURPOSE: ${jinja(s.purposeOfPurchase)}`)],
        [{}, { ...line(`SHIPMENT TYPE: ${jinja(s.shipmentType)}`), colSpan: 2 }, {}],
        [{}, deliveryTerm, {}],
        [shipping, payment, {}],
      ],
    },
    layout: {
      hLineWidth: () => LINE,
      vLineWidth: () => LINE,
      hLineColor: black,
      vLineColor: black,
      paddingLeft: (i: number) => (i === 0 ? ADDRESS_PAD : PAD),
      paddingRight: () => PAD,
      paddingTop: (i: number) => (i === 0 ? 0 : 0.75),
      // The delivery term and the addresses keep a little room above the rule under them.
      paddingBottom: (i: number) => (i === 0 ? 0 : i >= 5 ? 3 : 0.75),
    },
  };
}

export function purchaseOrderTemplateDocument(s: PoSheet, assets: Assets): any {
  const { measure } = assets;
  const tight = (text: any, margin?: [number, number, number, number]) => para(text, { pitch: TIGHT, margin });

  // SERVICE ITEMS and ACCOUNT HEAD sat in one flex row (gap 2%): side by side when both print,
  // the page's width when one does.
  const services = serviceRows(s);
  const taxes = taxRows(s);
  const gap = W * 0.02;
  const tableWidth = services && taxes ? (W - gap) / 2 : W;
  const tables: any[] = [];
  if (services) tables.push(pairTable(["SERVICE ITEMS", "SERVICE CHARGES"], services, { width: tableWidth, pitch: TIGHT, measure }));
  if (taxes) tables.push(pairTable(["ACCOUNT HEAD", "AMOUNT"], taxes, { width: tableWidth, pitch: TIGHT, measure }));
  const afterItems = tables.length
    ? [tables.length === 2 ? { columns: tables.map((t) => ({ width: tableWidth, stack: [t] })), columnGap: gap, margin: [0, 4.5, 0, 0] } : { ...tables[0], margin: [0, 4.5, 0, 0] }]
    : [];

  // The totals box: 6px padding; its first row two 48% halves, apart (space-between) in all
  // but the 20px kept clear on the right.
  const inner = W - 2 * LINE - 2 * 4.5;
  const flex = inner - 15;
  const half = flex * 0.48;
  const summary = box(
    {
      stack: [
        {
          columns: [
            { width: half, stack: [tight([b("DISCOUNT AMOUNT: "), pyStr(s.discountAmount)]), tight([b("TAXES & CHARGES: "), pyStr(s.taxesAndChargesAdded)])] },
            { width: half, stack: [tight([b("TOTAL AMOUNT: "), pyStr(s.grandTotal)]), tight([b("IN WORDS: "), jinja(s.inWords)])] },
          ],
          columnGap: flex - 2 * half,
        },
        // No REMARKS line (owner, 07-12-2026).
        { stack: [tight(b("TERMS & CONDITIONS:")), ...TEMPLATE_NOTES.map((n) => tight(n))], margin: [0, 7.5, 0, 0] },
      ],
    },
    { border: [LINE, LINE, LINE, LINE], padding: [4.5, 4.5, 4.5, 4.5] },
  );

  // REQUESTED BY / PREPARED BY / APPROVED BY: three 80px boxes sized by their titles, the inner
  // borders 0.25px (hairlines), joined to the totals box (one rule between them).
  const titles = ["REQUESTED BY", "PREPARED BY", "APPROVED BY"];
  const widthsByTitle = titles.map((t) => measure(t, true));
  const total = widthsByTitle.reduce((a, x) => a + x, 0);
  const signInner = W - 2 * LINE - 2 * 0.25 - 6 * 0.75; // less the borders and the cells' 1px padding
  const signatures = {
    table: {
      widths: widthsByTitle.map((x) => (signInner * x) / total),
      heights: [60],
      body: [titles.map((t) => para(b(t), { size: 7.5, alignment: "center" }))],
    },
    layout: {
      hLineWidth: () => LINE,
      vLineWidth: (i: number) => (i === 0 || i === 3 ? LINE : 0.25),
      hLineColor: black,
      vLineColor: black,
      paddingLeft: () => 0.75,
      paddingRight: () => 0.75,
      paddingTop: () => 0.75,
      paddingBottom: () => 0.75,
    },
    margin: [0, -LINE, 0, 0],
  };

  // "FOR PACIFIC …" at the bottom right, under APPROVED BY and above the factory address (flex-end;
  // owner, 07-12-2026: "not centred"), 10px bold; four lines down AUTHORISED SIGNATORY, centred
  // under it as the template set it.
  const signatory = {
    columns: [
      { width: "*", text: "" },
      {
        width: "auto",
        stack: [
          para(thenEmptyLines(b("FOR PACIFIC ENGINEERED SURFACE PRIVATE LIMITED"), 3), { size: 7.5 }),
          para(b("AUTHORISED SIGNATORY"), { size: 7.5, margin: [0, 2.25, 0, 2.25] }),
        ],
        alignment: "center",
      },
    ],
    margin: [0, 15, 0, 0],
    unbreakable: true,
  };

  const content = [
    ...itemPages(s, () => templateHeading(s, assets.logo), measure, { product: "itemName", overlap: LINE }),
    ...afterItems,
    { stack: [summary, signatures], margin: [0, 7.5, 0, 0], unbreakable: true },
    signatory,
    factoryFooter(TEMPLATE_FACTORY, 3, TIGHT),
  ];
  return sheetDocument(s, content, assets.logo);
}
