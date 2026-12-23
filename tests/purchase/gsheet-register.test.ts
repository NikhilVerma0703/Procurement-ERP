import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mayOpenPoRegister } from "@/lib/purchase/access";
import { COLUMN_TAG, ERP_KEYS, FIRST_DATA_ROW, HEADER_ROW, MANUAL_KEYS, REGISTER_COLUMNS, TRACKED_KEYS, columnLetter, quoteTab } from "@/lib/purchase/gsheet/columns";
import { FONT, MONEY_PATTERN, newSpreadsheetBody, rebuildRequests, rowRequests, setupRequests, setupValues } from "@/lib/purchase/gsheet/layout";
import { isEdited, markOf, marksFromCell, marksToCell } from "@/lib/purchase/gsheet/marks";
import { isActivePo, isRegisterPo, newestFirst, OWN_POS_SINCE, parsePoNumber, REGISTER_LOGIN } from "@/lib/purchase/gsheet/numbers";
import { columnMap, planSync, RegisterLayoutError, runsOf, sameValue, writeRanges, type ErpRow, type PlanInput, type SyncPlan } from "@/lib/purchase/gsheet/plan";
import { deliveryStatusOf, deliveryTermsOf, paymentTermsOf, registerValues, serialToText, toSerial, type CellValue, type RegisterSource } from "@/lib/purchase/gsheet/rows";

// The PO Tracking Register (owner, 18-12-2026 and 22-12-2026; docs/17): one-way ERP → Google Sheet.
// The sheet is played here by an array of rows; applying a plan to it must leave the manager's
// columns alone.

const HEADER = REGISTER_COLUMNS.map((c) => c.header);
const col = (key: string) => REGISTER_COLUMNS.findIndex((c) => c.key === key);

function source(over: Partial<RegisterSource> = {}): RegisterSource {
  return {
    id: "po1",
    number: "PUR-ORD/26-27/09001",
    transactionDate: new Date(Date.UTC(2026, 11, 18)),
    scheduleDate: new Date(Date.UTC(2026, 11, 18)),
    supplierName: "Sample Electricals",
    totalInr: 1652,
    status: "To Bill",
    workflowState: "Approved",
    docStatus: "Submitted",
    supplierGstin: "29ABCDE1234F1Z5",
    paymentTermsTemplate: "100% Advance Payment",
    paymentScheduleTerms: ["100% Advance Payment"],
    termsTemplate: "Immediate",
    createdBy: REGISTER_LOGIN,
    createdAt: new Date("2026-12-24T05:00:00Z"),
    terms: "<p>As per the Quotations - 7 -13-Oct-26</p>",
    ...over,
  };
}

const erpRow = (over: Partial<RegisterSource> = {}): ErpRow => {
  const s = source(over);
  return { id: s.id, number: s.number, values: registerValues(s) };
};

/** What Google would hold after the plan, by the very requests sent: rows out, rows in, cells written. */
function apply(rows: unknown[][], plan: SyncPlan): unknown[][] {
  const out = rows.map((r) => [...r]);
  const r0 = FIRST_DATA_ROW - 1;
  for (const q of rowRequests(plan.removals, plan.inserts.map((i) => i.at)) as Record<string, { range: { startIndex: number; endIndex: number } }>[]) {
    const cut = q.deleteDimension?.range;
    const add = q.insertDimension?.range;
    if (cut) out.splice(cut.startIndex - r0, cut.endIndex - cut.startIndex);
    if (add) out.splice(add.startIndex - r0, 0, ...Array.from({ length: add.endIndex - add.startIndex }, () => [] as unknown[]));
  }
  for (const i of plan.inserts) out[i.at] = [...i.values];
  for (const w of plan.writes) {
    const row = out[w.row]!;
    while (row.length <= w.col) row.push("");
    row[w.col] = w.value;
  }
  expect(out.map((r) => String(r[plan.columns.erpRef] ?? ""))).toEqual(plan.refsAfter);
  return out;
}

const plan = (rows: unknown[][], erp: ErpRow[], more: Partial<PlanInput> = {}) => planSync({ header: HEADER, rows, erp, ...more });
const shown = (sheet: unknown[][]) => sheet.map((r) => [r[col("slNo")], r[col("poNumber")]]);

describe("register row values", () => {
  it("maps a PO as the owner listed the columns", () => {
    const v = registerValues(source());
    expect(serialToText(v.date as number)).toBe("18-12-2026");
    expect(v.poNumber).toBe("PUR-ORD/26-27/09001");
    expect(v.supplierName).toBe("Sample Electricals");
    expect(v.totalAmount).toBe(1652);
    expect(v.paymentTerms).toBe("100% Advance Payment");
    expect(v.deliveryTerms).toBe("Immediate");
    expect(v.deliveryStatus).toBe("Approved");
    expect(v.poStatus).toBe("To Bill");
    expect(v.supplierGstin).toBe("29ABCDE1234F1Z5");
    expect(v.erpRef).toBe("po1");
  });

  it("Delivery Status: Created → Pending, Approved → Approved; cancelled and rejected say so", () => {
    expect(deliveryStatusOf({ workflowState: "Created", docStatus: "Draft" })).toBe("Pending");
    expect(deliveryStatusOf({ workflowState: "Approved", docStatus: "Submitted" })).toBe("Approved");
    expect(deliveryStatusOf({ workflowState: "Rejected", docStatus: "Submitted" })).toBe("Rejected");
    expect(deliveryStatusOf({ workflowState: "Approved", docStatus: "Cancelled" })).toBe("Cancelled");
  });

  it("Delivery Terms: the Terms field first, else the delivery line of the text, else blank", () => {
    expect(deliveryTermsOf("1 WEEK", "<p>DELIVERY AT PACIFIC</p>")).toBe("1 WEEK");
    expect(deliveryTermsOf(null, "<p>DELIVERY AT PACIFIC</p>")).toBe("DELIVERY AT PACIFIC");
    expect(deliveryTermsOf(null, "<p>Price: firm</p><p>Delivery Term - 30 days from receipt of the advance payment</p>")).toBe("30 days from receipt of the advance payment");
    expect(deliveryTermsOf(null, "<p>As per mutually agreed terms.</p>")).toBe("");
    expect(deliveryTermsOf("  ", null)).toBe("");
  });

  it("Payment Terms: the template, else the schedule's terms once each", () => {
    expect(paymentTermsOf("30 DAYS CREDIT", ["x"])).toBe("30 DAYS CREDIT");
    expect(paymentTermsOf(null, ["50% Advance", "50% Advance", "Balance"])).toBe("50% Advance + Balance");
    expect(paymentTermsOf(null, [])).toBe("");
  });

  it("missing data is a blank cell, not an error", () => {
    const v = registerValues(source({ scheduleDate: null, supplierGstin: null, paymentTermsTemplate: null, paymentScheduleTerms: [], termsTemplate: null, terms: null }));
    expect(v.expectedDelivery).toBe("");
    expect(v.supplierGstin).toBe("");
    expect(v.paymentTerms).toBe("");
    expect(v.deliveryTerms).toBe("");
  });

  it("dates as Google serials", () => {
    expect(toSerial(new Date(Date.UTC(1899, 11, 31)))).toBe(1);
    expect(serialToText(toSerial(new Date(Date.UTC(2026, 11, 18))))).toBe("18-12-2026");
  });
});

describe("which POs, and in what order (owner, 22-12-2026)", () => {
  it("reads a PO number, amended or not", () => {
    expect(parsePoNumber("PUR-ORD/26-27/02662")).toEqual({ year: 26, serial: 2662, amendment: 0 });
    expect(parsePoNumber("PUR-ORD/25-26/01023-2")).toEqual({ year: 25, serial: 1023, amendment: 2 });
    expect(parsePoNumber("something else")).toBeNull();
  });

  it("active: not cancelled, numbered from 2025-26 on; a draft counts, 2024-25 does not", () => {
    expect(isActivePo({ number: "PUR-ORD/26-27/02662", docStatus: "Draft" })).toBe(true);
    expect(isActivePo({ number: "PUR-ORD/25-26/00001", docStatus: "Submitted" })).toBe(true);
    expect(isActivePo({ number: "PUR-ORD/25-26/01514", docStatus: "Cancelled" })).toBe(false);
    expect(isActivePo({ number: "PUR-ORD/24-25/00653", docStatus: "Submitted" })).toBe(false);
  });

  it("latest first; 2026-27 carries on 2025-26's count, 2027-28 starts its own above both", () => {
    const n = ["PUR-ORD/25-26/02567", "PUR-ORD/26-27/02662", "PUR-ORD/25-26/02568", "PUR-ORD/27-28/00001", "PUR-ORD/26-27/02568", "PUR-ORD/25-26/02587", "PUR-ORD/25-26/01023-1", "PUR-ORD/25-26/01023-2", "PUR-ORD/26-27/02661"];
    expect([...n].sort(newestFirst)).toEqual([
      "PUR-ORD/27-28/00001", "PUR-ORD/26-27/02662", "PUR-ORD/26-27/02661", "PUR-ORD/25-26/02587", "PUR-ORD/26-27/02568", "PUR-ORD/25-26/02568", "PUR-ORD/25-26/02567",
      "PUR-ORD/25-26/01023-2", "PUR-ORD/25-26/01023-1",
    ]);
  });
});

describe("the sync plan", () => {
  const po = (serial: number, over: Partial<RegisterSource> = {}) => erpRow({ id: `id${serial}`, number: `PUR-ORD/26-27/${String(serial).padStart(5, "0")}`, ...over });
  const [a, b, c] = [po(2660), po(2661, { workflowState: "Created", docStatus: "Draft", status: "Draft" }), po(2662)];

  it("first fill: the latest PO number on top as S. No. 1, the manager's columns blank", () => {
    const sheet = apply([], plan([], [b, a, c]));
    expect(shown(sheet)).toEqual([[1, c.number], [2, b.number], [3, a.number]]);
    expect(sheet[0]![col("paymentStatus")]).toBe("");
    expect(sheet[0]![col("pendingAmount")]).toBe("");
  });

  it("a second sync with nothing changed writes nothing", () => {
    const again = plan(apply([], plan([], [a, b, c])), [a, b, c]);
    expect([again.inserts, again.writes, again.removals]).toEqual([[], [], []]);
  });

  it("a new PO goes in on top as S. No. 1, the others move up by one, typed values stay with their PO", () => {
    const sheet = apply([], plan([], [a, b, c]));
    sheet[0]![col("paymentStatus")] = "Advance Paid";
    sheet[0]![col("pendingAmount")] = 5000;
    const p = plan(sheet, [a, b, c, po(2663)]);
    const after = apply(sheet, p);
    expect(shown(after)).toEqual([[1, "PUR-ORD/26-27/02663"], [2, c.number], [3, b.number], [4, a.number]]);
    expect(after[1]![col("paymentStatus")]).toBe("Advance Paid");
    expect(after[1]![col("pendingAmount")]).toBe(5000);
    expect(after[0]![col("paymentStatus")]).toBe("");
    expect(p.counts).toMatchObject({ added: 1, updatedRows: 0, cellsChanged: 0, removed: 0 });
  });

  it("a PO that belongs lower down (an amended one) goes in at its place", () => {
    const sheet = apply([], plan([], [a, c, po(2658)]));
    const amended = erpRow({ id: "am", number: "PUR-ORD/26-27/02660-1" });
    expect(shown(apply(sheet, plan(sheet, [a, b, c, po(2658), amended])))).toEqual([
      [1, c.number], [2, b.number], [3, amended.number], [4, a.number], [5, "PUR-ORD/26-27/02658"],
    ]);
  });

  it("Created → Approved changes the status cells only, and the manager's columns stay as typed", () => {
    const sheet = apply([], plan([], [a, b, c]));
    sheet[1]![col("paymentStatus")] = "Partially Paid";
    sheet[1]![col("pendingAmount")] = 5000;
    const p = plan(sheet, [a, po(2661, { status: "To Receive and Bill" }), c]);
    expect(p.writes.map((w) => REGISTER_COLUMNS[w.col]!.key).sort()).toEqual(["deliveryStatus", "poStatus", "syncState"]);
    const after = apply(sheet, p);
    expect(after[1]![col("deliveryStatus")]).toBe("Approved");
    expect(after[1]![col("paymentStatus")]).toBe("Partially Paid");
    expect(after[1]![col("pendingAmount")]).toBe(5000);
  });

  it("a value typed over an ERP column stays (owner, 23-12-2026)", () => {
    const sheet = apply([], plan([], [a]));
    sheet[0]![col("supplierName")] = "typed by hand";
    const p = plan(sheet, [a]);
    expect(p.writes).toEqual([]);
    expect(p.counts).toMatchObject({ handEdited: 1, cellsChanged: 0 });
  });

  it("after the manager sorted the sheet: no row moves, every S. No. stays with its PO", () => {
    const sheet = apply([], plan([], [a, b, c])).reverse();
    expect(plan(sheet, [a, b, c]).writes).toEqual([]);
    const after = apply(sheet, plan(sheet, [a, b, c, po(2663)]));
    expect(shown(after)).toEqual([[1, "PUR-ORD/26-27/02663"], [4, a.number], [3, b.number], [2, c.number]]);
  });

  it("a renamed PO keeps its row (found by the hidden ERP Ref) and the manager's values", () => {
    const sheet = apply([], plan([], [a]));
    sheet[0]![col("paymentStatus")] = "Fully Paid";
    const after = apply(sheet, plan(sheet, [erpRow({ id: a.id, number: "PUR-ORD/25-26/02660" })]));
    expect(shown(after)).toEqual([[1, "PUR-ORD/25-26/02660"]]);
    expect(after[0]![col("paymentStatus")]).toBe("Fully Paid");
  });

  it("a row the manager typed by PO Number (no ERP Ref) is adopted, not duplicated", () => {
    const row: CellValue[] = new Array(HEADER.length).fill("");
    row[col("poNumber")] = a.number;
    row[col("paymentStatus")] = "Not Paid";
    const after = apply([row], plan([row], [a]));
    expect(after).toHaveLength(1);
    expect(after[0]![col("erpRef")]).toBe(a.id);
    expect(after[0]![col("paymentStatus")]).toBe("Not Paid");
  });

  it("no PO's row is ever taken out: cancelled or deleted, it says so, keeps its values and the numbers close up (owner, 23-12-2026)", () => {
    const sheet = apply([], plan([], [a, b, c]));
    for (const [cancelled, says] of [[new Set([b.id]), "Cancelled"], [undefined, "Not in ERP"]] as const) {
      const p = plan(sheet, [a, c], { cancelled });
      expect(p.removals).toEqual([]);
      const after = apply(sheet, p);
      expect(shown(after)).toEqual([[1, c.number], ["", b.number], [2, a.number]]);
      expect(after[1]![col("deliveryStatus")]).toBe(says);
      for (const key of ["date", "supplierName", "totalAmount", "paymentTerms", "supplierGstin"] as const) expect(after[1]![col(key)]).toBe(sheet[1]![col(key)]);
      expect(plan(after, [a, c], { cancelled }).writes).toEqual([]);
    }
  });

  it("a copied row goes; of two rows for one PO, the one typed in stays", () => {
    const sheet = apply([], plan([], [a, c]));
    sheet.push([...sheet[0]!]);
    sheet[2]![col("paymentStatus")] = "Fully Paid";
    const after = apply(sheet, plan(sheet, [a, c]));
    expect(shown(after)).toEqual([[2, a.number], [1, c.number]]);
    expect(after[1]![col("paymentStatus")]).toBe("Fully Paid");
  });

  it("a wrong or empty database is refused: many rows never leave at once unless asked for", () => {
    const many = Array.from({ length: 60 }, (_, i) => po(i + 3001));
    const sheet = apply([], plan([], many));
    expect(() => plan(sheet, many.slice(0, 20))).toThrow(/wrong or an incomplete database/);
    // Asked for by a person, they are marked; not one row goes.
    const marked = apply(sheet, plan(sheet, many.slice(0, 20), { allowRemovals: true }));
    expect(marked).toHaveLength(60);
    expect(marked.filter((r) => r[col("deliveryStatus")] === "Not in ERP")).toHaveLength(40);
    expect(plan(sheet, many.slice(0, 55)).counts).toMatchObject({ removed: 0, notInErp: 5 });
  });

  it("a damaged database is refused: the supplier, amount, date or number of many POs never changes at once", () => {
    const many = Array.from({ length: 60 }, (_, i) => po(i + 3001));
    const sheet = apply([], plan([], many));
    const spoilt = (n: number, over: Partial<RegisterSource>) => many.map((m, i) => (i < n ? po(i + 3001, over) : m));
    for (const over of [{ supplierName: "x" }, { totalInr: 0 }, { supplierName: "" }, { transactionDate: new Date(Date.UTC(2000, 0, 1)) }]) {
      expect(() => plan(sheet, spoilt(26, over))).toThrow(/damaged or the wrong database/);
      expect(plan(sheet, spoilt(25, over)).counts.updatedRows).toBe(25);
      expect(plan(sheet, spoilt(60, over), { allowRemovals: true }).counts.updatedRows).toBe(60);
    }
    // A day on which 40 POs are approved is an ordinary one.
    expect(plan(sheet, spoilt(40, { status: "Completed" })).counts.updatedRows).toBe(40);
  });

  it("only the changed POs come with values: the same sheet as when every PO is read", () => {
    const sheet = apply([], plan([], [a, b, c]));
    sheet[2]![col("supplierName")] = "edited by hand";
    const now = [a, po(2661, { status: "To Receive and Bill" }), c, po(2663)];
    const light = now.map((e) => (e.id === "id2661" || e.id === "id2663" ? e : { ...e, values: null }));
    const quick = planSync({ header: HEADER, rows: sheet, erp: light });
    expect(quick.needsValues).toBe(false);
    expect(apply(sheet, quick)).toEqual(apply(sheet, plan(sheet, now)));
    // A row deleted by hand, or one without its marks: every PO must be read after all.
    expect(planSync({ header: HEADER, rows: sheet.slice(1), erp: light }).needsValues).toBe(true);
    const bare = sheet.map((r) => [...r]);
    bare[0]![col("syncState")] = "";
    expect(planSync({ header: HEADER, rows: bare, erp: light }).needsValues).toBe(true);
  });

  it("a rebuilt sheet gets back what the manager had typed", () => {
    const sheet = apply([], plan([], [a, b, c], { carried: new Map([[b.id, { paymentStatus: "Advance Paid", pendingAmount: 1200.5 }]]) }));
    expect(sheet.map((r) => [r[col("paymentStatus")], r[col("pendingAmount")]])).toEqual([["", ""], ["Advance Paid", 1200.5], ["", ""]]);
  });

  it("Invoice Receipt Status: blank on a new PO, and Finance's Yes / No outlives every kind of sync (owner, 23-12-2026)", () => {
    const sheet = apply([], plan([], [a, b, c]));
    expect(sheet.map((r) => r[col("invoiceReceipt")])).toEqual(["", "", ""]);
    sheet[0]![col("invoiceReceipt")] = "Yes";
    sheet[1]![col("invoiceReceipt")] = "No";
    sheet[1]![col("paymentStatus")] = "50% by NEFT, balance after inspection";
    const p = plan(sheet, [a, po(2661, { status: "To Receive and Bill" }), c, po(2663)]);
    for (const w of p.writes) expect(MANUAL_KEYS).not.toContain(REGISTER_COLUMNS[w.col]!.key);
    const after = apply(sheet, p);
    expect(after.map((r) => [r[col("poNumber")], r[col("invoiceReceipt")], r[col("paymentStatus")]])).toEqual([
      ["PUR-ORD/26-27/02663", "", ""], [c.number, "Yes", ""], [b.number, "No", "50% by NEFT, balance after inspection"], [a.number, "", ""],
    ]);
    // A later PO with nothing but a Yes against it is not taken out when it is cancelled.
    const later = apply([], plan([], [po(2690), po(2691)]));
    later[0]![col("invoiceReceipt")] = "Yes";
    const kept = plan(later, [po(2690)], { cancelled: new Set(["id2691"]) });
    expect(kept.removals).toEqual([]);
    expect(apply(later, kept)[0]![col("invoiceReceipt")]).toBe("Yes");
    // Over a rebuild, also from values put aside before the column existed.
    const rebuilt = apply([], plan([], [a, b], { carried: new Map([[a.id, { invoiceReceipt: "No" }], [b.id, { paymentStatus: "Paid", pendingAmount: 0 }]]) }));
    expect(rebuilt.map((r) => MANUAL_KEYS.map((k) => r[col(k)]))).toEqual([["Paid", 0, ""], ["", "", "No"]]);
  });

  it("columns are found by heading: a column the manager inserted does not shift the writes, and its notes keep a row", () => {
    const header = [...HEADER.slice(0, 5), "My Notes", ...HEADER.slice(5)];
    const p = plan([], [a], { header });
    expect(p.columns.paymentTerms).toBe(col("paymentTerms") + 1);
    expect(p.inserts[0]!.values[5]).toBe("");
    expect(p.inserts[0]!.values[p.columns.paymentTerms]).toBe("100% Advance Payment");
    const row = [...p.inserts[0]!.values];
    row[5] = "call the supplier";
    expect(plan([row], [c], { header }).counts).toMatchObject({ removed: 0, notInErp: 1, added: 1 });
  });

  it("a heading renamed or deleted stops the sync before any write", () => {
    const header = HEADER.map((h) => (h === "Delivery Terms" ? "Delivery" : h));
    expect(() => plan([], [a], { header })).toThrow(RegisterLayoutError);
    expect(() => columnMap(header)).toThrow(/Row 3 .*Delivery Terms/);
  });

  it("compares as the sheet stores: numbers to the paisa, blanks alike", () => {
    expect(sameValue(1652.001, 1652)).toBe(true);
    expect(sameValue(undefined, "")).toBe(true);
    expect(sameValue("", 0)).toBe(false);
    expect(sameValue("Immediate ", "Immediate")).toBe(false);
  });

  it("writes go as few ranges: S. No. down the column, the rest along the row", () => {
    const at = (row: number, c: number, value: CellValue) => ({ row, col: c, value });
    expect(writeRanges([at(0, 0, 2), at(1, 0, 3), at(4, 0, 6), at(0, 9, "Approved"), at(0, 10, "To Bill"), at(3, 3, "X")], FIRST_DATA_ROW, [0], columnLetter)).toEqual([
      { range: "A4:A5", values: [[2], [3]] },
      { range: "A8", values: [[6]] },
      { range: "J4:K4", values: [["Approved", "To Bill"]] },
      { range: "D7", values: [["X"]] },
    ]);
    expect(runsOf([3, 4, 5, 9])).toEqual([[3, 6], [9, 10]]);
  });
});

describe("every cell can be edited, and the edit stays in the sheet (owner, 23-12-2026)", () => {
  const po = (serial: number, over: Partial<RegisterSource> = {}) => erpRow({ id: `id${serial}`, number: `PUR-ORD/26-27/0${serial}`, ...over });
  /** The same PO with every value changed in the ERP. */
  const changed = (serial: number) =>
    po(serial, {
      number: `PUR-ORD/26-27/0${serial}-1`, supplierName: "Other Supplier", totalInr: 99, status: "Closed", workflowState: "Rejected", supplierGstin: "33ZZZZZ9999Z1Z9",
      paymentTermsTemplate: "60 DAYS", termsTemplate: "2 WEEKS", transactionDate: new Date(Date.UTC(2026, 11, 1)), scheduleDate: new Date(Date.UTC(2027, 0, 9)),
    });

  it("each visible cell of a row, edited one at a time: the edit outlives every sync, the rest of the row follows the ERP", () => {
    for (const key of [...TRACKED_KEYS, ...MANUAL_KEYS]) {
      for (const typed of ["my own text", 777, ""]) {
        const sheet = apply([], plan([], [po(2690), po(2691)]));
        sheet[1]![col(key)] = typed;
        // Nothing new; then the PO changed in every value and a new one on top; then nothing new again.
        let now = apply(sheet, plan(sheet, [po(2690), po(2691)]));
        const erp = [changed(2690), po(2691), po(2692)];
        const p = plan(now, erp);
        now = apply(now, p);
        now = apply(now, plan(now, erp));
        const where = `${key} = ${JSON.stringify(typed)}`;
        expect(now[2]![col(key)], where).toBe(typed);
        for (const other of ERP_KEYS) if (other !== key) expect(now[2]![col(other)], `${where}: ${other}`).toBe(changed(2690).values[other as keyof ErpRow["values"]]);
        expect(plan(now, erp).writes, where).toEqual([]);
        expect(now).toHaveLength(3);
      }
    }
  });

  it("a whole row edited stays as typed, and none of it is in what the sync returns to the ERP: it returns nothing", () => {
    const sheet = apply([], plan([], [po(2690)]));
    REGISTER_COLUMNS.forEach((c, i) => c.filler !== "hidden" && (sheet[0]![i] = `edited ${i}`));
    const p = plan(sheet, [changed(2690)]);
    expect(p.writes.filter((w) => REGISTER_COLUMNS[w.col]!.filler !== "hidden")).toEqual([]);
    expect(p.counts.handEdited).toBe(TRACKED_KEYS.length);
    expect(Object.keys(p).sort()).toEqual(["columns", "counts", "inserts", "needsValues", "refsAfter", "removals", "width", "writes"]);
  });

  it("an edited cell follows the ERP again once it says the same as the ERP", () => {
    let now = apply([], plan([], [po(2690)]));
    now[0]![col("totalAmount")] = 5;
    now = apply(now, plan(now, [po(2690, { totalInr: 1700 })]));
    expect(now[0]![col("totalAmount")]).toBe(5);
    now[0]![col("totalAmount")] = 1700;
    now = apply(now, plan(now, [po(2690, { totalInr: 1700 })]));
    expect(apply(now, plan(now, [po(2690, { totalInr: 1800 })]))[0]![col("totalAmount")]).toBe(1800);
  });

  it("a row with an edit in it is never taken out; a cancelled PO's edited Delivery Status stays as typed", () => {
    const sheet = apply([], plan([], [po(2690), po(2691), po(2692)]));
    sheet[0]![col("poNumber")] = "see 02690";
    sheet[1]![col("deliveryStatus")] = "Delivered";
    const p = plan(sheet, [po(2690)], { cancelled: new Set(["id2691", "id2692"]) });
    expect(p.removals).toEqual([]);
    const now = apply(sheet, p);
    expect([now[0]![col("poNumber")], now[0]![col("deliveryStatus")]]).toEqual(["see 02690", "Cancelled"]);
    expect(now[1]![col("deliveryStatus")]).toBe("Delivered");
    expect(plan(now, [po(2690)], { cancelled: new Set(["id2691", "id2692"]) }).writes).toEqual([]);
  });

  it("a row someone typed for themselves is left alone", () => {
    const own: CellValue[] = new Array(HEADER.length).fill("");
    own[col("poNumber")] = "Cash purchase";
    own[col("totalAmount")] = 450;
    const sheet = [own, ...apply([], plan([], [po(2690)]))];
    const now = apply(sheet, plan(sheet, [po(2690), po(2691)]));
    expect(now.find((r) => r[col("poNumber")] === "Cash purchase")).toEqual(own);
    expect(now).toHaveLength(3);
  });

  it("sorting moves the marks with their row", () => {
    const sheet = apply([], plan([], [po(2690), po(2691)]));
    sheet[0]![col("supplierName")] = "mine";
    const now = apply(sheet.reverse(), plan(sheet, [changed(2690), po(2691, { supplierName: "New Name" })]));
    expect(now.map((r) => r[col("supplierName")])).toEqual(["Other Supplier", "mine"]);
  });

  it("over a rebuild an edited cell comes back, and still counts as edited", () => {
    const now = apply([], plan([], [po(2690)], { carried: new Map([["id2690", { supplierName: "mine", deliveryTerms: "", paymentStatus: "Paid" }]]) }));
    const later = apply(now, plan(now, [changed(2690)]));
    expect([later[0]![col("supplierName")], later[0]![col("deliveryTerms")], later[0]![col("paymentStatus")], later[0]![col("totalAmount")]]).toEqual(["mine", "", "Paid", 99]);
  });

  it("headings can be edited: a tagged column is found whatever it is called and wherever it stands", () => {
    const sheet = apply([], plan([], [po(2690)]));
    const tagged = Object.fromEntries(REGISTER_COLUMNS.map((c, i) => [c.key, i]));
    const header = HEADER.map((_, i) => (i % 2 ? "" : `My heading ${i}`));
    const p = plan(sheet, [changed(2690)], { header, tagged });
    expect(apply(sheet, p)[0]![col("supplierName")]).toBe("Other Supplier");
    // A deleted column has neither its tag nor its heading: nothing is written.
    const { deliveryTerms: _gone, ...left } = tagged;
    expect(() => plan(sheet, [po(2690)], { header, tagged: left })).toThrow(/Row 3 .*Delivery Terms/);
  });

  it("the marks: one for each filled column, blank for blank, a number to the paisa", () => {
    const marks = Object.fromEntries(TRACKED_KEYS.map((k, i) => [k, markOf(`v${i}`)]));
    expect(marksFromCell(marksToCell(marks))).toEqual(marks);
    expect(Object.keys(marks)).toHaveLength(11);
    expect(marksFromCell(undefined)).toEqual({});
    expect([markOf(undefined), markOf(null)]).toEqual([markOf(""), markOf("")]);
    expect(markOf(1652.001)).toBe(markOf(1652));
    expect(markOf("1652")).not.toBe(markOf(1652));
    expect([isEdited("", undefined), isEdited("x", undefined), isEdited("x", markOf("x")), isEdited("", markOf("x"))]).toEqual([false, true, false, true]);
  });
});

describe("whose POs (owner, 23-12-2026)", () => {
  const OTHER = "other.login@example.com";
  const made = (createdAt: string, createdBy: string | null, over: Partial<RegisterSource> = {}) => source({ createdAt: new Date(createdAt), createdBy, ...over });
  const before = "2026-12-23T07:52:00Z";
  const after = "2026-12-24T05:00:00Z";
  const old = (serial: number, over: Partial<RegisterSource> = {}) => erpRow({ id: `old${serial}`, number: `PUR-ORD/26-27/0${serial}`, createdBy: OTHER, createdAt: new Date(before), ...over });

  it("a new PO comes in only when it was made with the Procurement Manager's login", () => {
    expect(isRegisterPo(made(after, "procurement@pacific-surfaces.com"))).toBe(true);
    expect(isRegisterPo(made(after, " Procurement@Pacific-Surfaces.com "))).toBe(true);
    for (const who of [OTHER, "third.login@example.com", "procurement@example.com", "xprocurement@pacific-surfaces.com", "Procurement Manager", "", null]) {
      expect(isRegisterPo(made(after, who)), String(who)).toBe(false);
    }
  });

  it("every active PO made by then stays in, whoever made it; a cancelled or 2024-25 one is still out", () => {
    for (const who of [OTHER, "third.login@example.com", null]) expect(isRegisterPo(made(before, who))).toBe(true);
    expect(isRegisterPo(made(before, OTHER, { docStatus: "Cancelled" }))).toBe(false);
    expect(isRegisterPo(made(before, REGISTER_LOGIN, { number: "PUR-ORD/24-25/00012" }))).toBe(false);
    expect(isRegisterPo(made(new Date(OWN_POS_SINCE.getTime() - 1).toISOString(), OTHER))).toBe(true);
    expect(isRegisterPo(made(OWN_POS_SINCE.toISOString(), OTHER))).toBe(false);
  });

  it("an old PO amended by the other login is a new PO of that login", () => {
    expect(isRegisterPo(made(after, OTHER, { number: "PUR-ORD/26-27/02650-1" }))).toBe(false);
    expect(isRegisterPo(made(after, REGISTER_LOGIN, { number: "PUR-ORD/26-27/02650-1" }))).toBe(true);
  });

  it("the other login's old PO goes on following the ERP, and its typed payment details stay", () => {
    const sheet = apply([], plan([], [old(2664, { workflowState: "Created", docStatus: "Draft", status: "Draft" }), old(2663)]));
    sheet[0]![col("paymentStatus")] = "Advance Paid";
    const p = plan(sheet, [old(2664), old(2663)]);
    expect(p.counts).toMatchObject({ added: 0, removed: 0, updatedRows: 1 });
    const now = apply(sheet, p);
    expect(now[0]![col("deliveryStatus")]).toBe("Approved");
    expect(now[0]![col("paymentStatus")]).toBe("Advance Paid");
  });

  it("an old PO cancelled or deleted since keeps its row, marked, once and for all", () => {
    const sheet = apply([], plan([], [old(2664), old(2663), old(2662)]));
    const p = plan(sheet, [old(2664), old(2662)], { cancelled: new Set(["old2663"]) });
    expect(p.removals).toEqual([]);
    const now = apply(sheet, p);
    expect(shown(now)).toEqual([[1, "PUR-ORD/26-27/02664"], ["", "PUR-ORD/26-27/02663"], [2, "PUR-ORD/26-27/02662"]]);
    expect(now[1]![col("deliveryStatus")]).toBe("Cancelled");
    expect(now[1]![col("totalAmount")]).toBe(sheet[1]![col("totalAmount")]);
    expect(plan(now, [old(2664), old(2662)], { cancelled: new Set(["old2663"]) }).writes).toEqual([]);
    expect(apply(sheet, plan(sheet, [old(2664), old(2662)]))[1]![col("deliveryStatus")]).toBe("Not in ERP");
  });

  it("a wrong database cannot mark the old rows as gone either", () => {
    const many = Array.from({ length: 60 }, (_, i) => old(1001 + i));
    const sheet = apply([], plan([], many));
    expect(() => plan(sheet, many.slice(0, 20))).toThrow(/wrong or an incomplete database/);
  });

  it("goes by the login the server stamped: the form cannot send one, and both the loader and the save say so", () => {
    const src = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
    expect(src("src/lib/purchase/gsheet/source.ts")).toContain("all.filter(isRegisterPo)");
    expect(src("src/lib/purchase/orders/save.ts")).toContain("createdBy: user.email,");
    expect(src("src/lib/purchase/orders/form-schema.ts")).not.toMatch(/createdBy|createdAt/);
  });
});

describe("the sheet's layout", () => {
  it("keeps the owner's ten columns first, in order, then Invoice Receipt Status, the three added and the hidden key", () => {
    expect(HEADER).toEqual([
      "Sl. No.", "Date", "PO Number", "Supplier Name", "Total Amount (INR)", "Payment Terms", "Delivery Terms", "Payment Status", "Pending Amount (INR)", "Delivery Status",
      "Invoice Receipt Status", "PO Status", "Supplier GSTIN", "Expected Delivery Date", "ERP Ref", "ERP Sync",
    ]);
    expect(REGISTER_COLUMNS.filter((c) => c.filler === "manual").map((c) => c.key)).toEqual(["paymentStatus", "pendingAmount", "invoiceReceipt"]);
    for (const key of MANUAL_KEYS) expect(ERP_KEYS).not.toContain(key);
  });

  it("one dropdown only: Yes / No, nothing else, under Invoice Receipt Status (owner, 23-12-2026)", () => {
    type Rule = { range: { startRowIndex: number; endRowIndex?: number; startColumnIndex: number; endColumnIndex: number }; rule: { condition: { type: string; values: { userEnteredValue: string }[] }; strict: boolean; showCustomUi?: boolean } };
    const rules = (setupRequests() as { setDataValidation?: Rule }[]).flatMap((r) => (r.setDataValidation ? [r.setDataValidation] : []));
    const lists = rules.filter((r) => r.rule.condition.type !== "NUMBER_GREATER_THAN_EQ");
    expect(lists).toHaveLength(1);
    expect(lists[0]!.range).toEqual({ sheetId: 0, startRowIndex: FIRST_DATA_ROW - 1, startColumnIndex: col("invoiceReceipt"), endColumnIndex: col("invoiceReceipt") + 1 });
    expect(lists[0]!.rule).toMatchObject({ condition: { type: "ONE_OF_LIST", values: [{ userEnteredValue: "Yes" }, { userEnteredValue: "No" }] }, strict: true, showCustomUi: true });
    expect(rules.some((r) => r.range.startColumnIndex <= col("paymentStatus") && r.range.endColumnIndex > col("paymentStatus"))).toBe(false);
    expect(JSON.stringify(setupRequests())).not.toMatch(/Not Paid|Advance Paid|Partially Paid|Fully Paid/);
  });

  it("no cell is protected; every column carries its tag; only the last two are hidden (owner, 23-12-2026)", () => {
    const req = setupRequests() as Record<string, { developerMetadata?: { metadataKey: string; metadataValue: string; location: { dimensionRange: { startIndex: number } } }; range?: { startIndex: number; endIndex: number }; fields?: string }>[];
    expect(JSON.stringify(req)).not.toContain("rotectedRange");
    const tags = req.flatMap((r) => (r.createDeveloperMetadata ? [r.createDeveloperMetadata.developerMetadata!] : []));
    expect(tags.map((t) => [t.metadataKey, t.metadataValue, t.location.dimensionRange.startIndex])).toEqual(REGISTER_COLUMNS.map((c, i) => [COLUMN_TAG, c.key, i]));
    const hidden = req.flatMap((r) => (r.updateDimensionProperties?.fields === "hiddenByUser" ? [r.updateDimensionProperties.range!] : []));
    expect(hidden.map((h) => REGISTER_COLUMNS.slice(h.startIndex, h.endIndex).map((c) => c.key))).toEqual([["erpRef", "syncState"]]);
  });

  it("one tab, three rows above the POs (title, status, headings), larger text (owner, 22-12-2026)", () => {
    expect(newSpreadsheetBody().sheets.map((s) => s.properties.title)).toEqual(["PO Register"]);
    expect([HEADER_ROW, FIRST_DATA_ROW]).toEqual([3, 4]);
    expect(setupValues().map((v) => v.range)).toEqual(["'PO Register'!A1", "'PO Register'!A2", "'PO Register'!A3:P3"]);
    expect(setupValues()[2]!.values[0]).toEqual(HEADER);
    expect(JSON.stringify([setupRequests(), setupValues()])).not.toMatch(/Corrections|Guide|BLUE|YELLOW/);
    expect(Math.min(FONT.cell, FONT.heading, FONT.status)).toBeGreaterThan(10);
  });

  it("the status colours come before the row stripes, which would otherwise hide them", () => {
    const rules = (setupRequests() as { addConditionalFormatRule?: { index: number; rule: { booleanRule: { condition: { type: string } } } } }[]).flatMap((r) => (r.addConditionalFormatRule ? [r.addConditionalFormatRule] : []));
    expect(rules.map((r) => r.index)).toEqual(rules.map((_, i) => i));
    expect(rules.map((r) => r.rule.booleanRule.condition.type).indexOf("CUSTOM_FORMULA")).toBe(rules.length - 1);
  });

  it("a rebuild takes out the register, Corrections and Guide tabs and no other", () => {
    const req = rebuildRequests([0, 1, 2, 777]) as Record<string, { sheetId?: number }>[];
    expect(req.flatMap((r) => (r.deleteSheet ? [r.deleteSheet.sheetId] : []))).toEqual([0, 1, 2, 999_001]);
  });

  it("builds plain JSON requests; money in Indian grouping; column letters", () => {
    const req = setupRequests();
    expect(JSON.parse(JSON.stringify(req))).toHaveLength(req.length);
    expect(MONEY_PATTERN).toContain("##\\,##\\,##0.00");
    expect(quoteTab("Manager's view")).toBe("'Manager''s view'");
    expect([0, 13, 26].map(columnLetter)).toEqual(["A", "N", "AA"]);
  });
});

describe("the register's page, its 2-minute job and its one way (docs/17)", () => {
  const src = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
  const DIR = "src/lib/purchase/gsheet";

  it("opens for the Procurement Manager and an admin alone (the owner, 22-12-2026)", () => {
    expect(["PURCHASE", "ADMIN", "STORE", "APPROVER", ""].map((role) => mayOpenPoRegister({ role }))).toEqual([true, true, false, false, false]);
    expect(mayOpenPoRegister(null)).toBe(false);
    expect(src("src/app/purchase/orders/google-sheet/page.tsx")).toContain("if (!mayOpenPoRegister(gate.user)) redirect(PURCHASE_REFUSED);");
    expect(src("src/app/purchase/orders/google-sheet/actions.ts")).toContain("if (!mayOpenPoRegister(g.user)) return { ok: false");
  });

  it("the scheduler's route asks for its secret and works through every PO only when one has changed", () => {
    const route = src("src/app/api/purchase/cron/gsheet/route.ts");
    expect(route).toContain("if (!authorised(req))");
    expect(route).toContain("if (!secret) return false;");
    expect(route).toContain("onlyIfChanged: true, changedOnly: true");
    expect(src(`${DIR}/trigger.ts`)).toContain("changedOnly: true");
  });

  it("nothing in it writes anything but its own rows in purchase_settings", () => {
    for (const f of readdirSync(DIR)) {
      const code = src(`${DIR}/${f}`);
      for (const m of code.matchAll(/db\.(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g)) expect(m[1], `${f}: ${m[0]}`).toBe("purchaseSetting");
      for (const m of code.matchAll(/(?:INSERT INTO|DELETE FROM|UPDATE) (purchase_\w+)/g)) expect(m[1], `${f}: ${m[0]}`).toBe("purchase_settings");
    }
  });
});
