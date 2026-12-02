// ERP merge review, 25 Nov 2026 — what holds the receipt, gate entry and PO fixes when no database is at
// hand (tests/purchase/stock-races.test.ts proves them on a real Postgres, two connections at once):
//   C1  a receipt's and a gate entry's row is locked before the status and "modified" checks read it;
//   C2  a receipt's submit and cancel take the stock ledger's lock before the PO's received quantities
//       are summed, and a PO action takes it before its own row (one lock order: no deadlock);
//   D   a PO's cancel looks at the receipts and gate entries made in this module;
//   E   a typed posting time ("10:30", "9:30:00") is posted as HH:MM:SS, and what is no time is refused;
//   G   a PO's actions refresh the Bins its rows name.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LAYOUTS } from "@/lib/purchase/doc/layouts";
import { docSchema } from "@/lib/purchase/doc/store";
import { localDateTime } from "@/lib/purchase/migrate/convert";
import { RECEIPT, RECEIPT_CHILDREN } from "@/lib/purchase/stock/receipt-meta";
import { normalPostingTime } from "@/lib/purchase/stock/stock-post";

const code = (f: string) => readFileSync(new URL(`../../src/lib/purchase/${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** The text of one top-level function, up to the next top-level declaration. */
function fn(src: string, name: string): string {
  const start = src.search(new RegExp(`\\n(export )?(async )?function ${name}\\(`));
  expect(start, `${name} is defined`).toBeGreaterThan(-1);
  const rest = src.slice(start + 1);
  const end = rest.search(/\n(export |async function |function |const |\/\*\*)/);
  return end === -1 ? rest : rest.slice(0, end);
}

/** Each needle is found, in this order. */
function inOrder(text: string, needles: string[]) {
  let at = -1;
  for (const n of needles) {
    const i = text.indexOf(n, at + 1);
    expect(i, `"${n}" after "${needles[needles.indexOf(n) - 1] ?? "(start)"}"`).toBeGreaterThan(at);
    at = i;
  }
}

describe("E: a posting time", () => {
  it("is posted as HH:MM:SS (or HH:MM:SS.ffffff) whichever way the form took it", () => {
    expect(normalPostingTime("10:30")).toBe("10:30:00");
    expect(normalPostingTime("9:30")).toBe("09:30:00");
    expect(normalPostingTime("9:30:00")).toBe("09:30:00");
    expect(normalPostingTime("09:30:05")).toBe("09:30:05");
    expect(normalPostingTime("17:45:12.123456")).toBe("17:45:12.123456");
    expect(normalPostingTime("17:45:12.5")).toBe("17:45:12.500000");
    expect(normalPostingTime(" 08:00 ")).toBe("08:00:00");
    expect(normalPostingTime("0:00")).toBe("00:00:00");
    expect(normalPostingTime("23:59:59")).toBe("23:59:59");
  });

  it("is null for what is no time of day (the user is told Invalid Posting Time)", () => {
    for (const t of ["", "  ", "25:00", "24:00:00", "10:60", "10:30:60", "9.30", "930", "10:3", "123:00", "10:30:00.1234567", "10:30:00.", "ten", null, undefined, 930]) {
      expect(normalPostingTime(t), String(t)).toBeNull();
    }
  });

  it("every time the receipt form accepts and that is a time of day is one the ledger's parse reads", () => {
    const schema = docSchema(LAYOUTS[RECEIPT], RECEIPT_CHILDREN);
    for (const t of ["0:00", "9:30", "10:30", "9:30:00", "10:30:00", "23:59:59", "07:05:09.1", "07:05:09.000001", "12:00:00.999999"]) {
      const parsed = schema.safeParse({ posting_time: t });
      expect(parsed.success, t).toBe(true);
      const out = normalPostingTime(parsed.success ? parsed.data.posting_time : "");
      expect(out, t).not.toBeNull();
      expect(() => localDateTime(`2026-11-24 ${out!.slice(0, 15)}`), t).not.toThrow();
    }
    // The form's pattern lets "25:00" through; the save refuses it (receipt-save.ts) and so does the posting.
    expect(schema.safeParse({ posting_time: "25:00" }).success).toBe(true);
    expect(normalPostingTime("25:00")).toBeNull();
  });

  it("is checked at save (validate_posting_time) and normalised again at the ledger's one parse point", () => {
    const save = fn(code("stock/receipt-save.ts"), "saveReceipt");
    inOrder(save, ["if (!num(doc.set_posting_time))", "} else if (str(doc.posting_time)) {", "normalPostingTime(str(doc.posting_time))", 'refuse("Invalid Posting Time", "posting_time")']);
    const post = fn(code("stock/stock-post.ts"), "postEntries");
    inOrder(post, ["await lockLedger(tx);", "normalPostingTime(e.postingTime)", "throw new StockPostingError(`Invalid Posting Time", "localDateTime(`${e.postingDate} ${e.postingTime.slice(0, 15)}`)"]);
    // The loop reads the normalised list, never the one passed in.
    expect(post).not.toMatch(/for \(const e of entriesIn\)/);
  });
});

describe("C1: a receipt's and a gate entry's row is locked before its checks", () => {
  const src = code("stock/receipt-save.ts");

  it("the receipt's save and submit lock its row, then (submit) the ledger, then read it through the transaction", () => {
    expect(src).toContain("SELECT id FROM purchase_receipts WHERE id = ${id} FOR UPDATE");
    const save = fn(src, "saveReceipt");
    inOrder(save, ["db.$transaction(async (tx) => {", "if (req.id) await lockReceipt(tx, req.id);", "if (req.submit) await lockLedger(tx);", "await storedReceiptDoc(req.id, tx)", 'stored.docStatus !== "DRAFT"', "req.modified"]);
    expect(save).toContain("{ timeout: 30_000 }");
  });

  it("the receipt's cancel too", () => {
    const cancel = fn(src, "cancelReceipt");
    inOrder(cancel, ["db.$transaction(async (tx) => {", "await lockReceipt(tx, req.id);", "await lockLedger(tx);", "await storedReceiptDoc(req.id, tx)", 'stored.docStatus !== "SUBMITTED"', "req.modified"]);
    expect(cancel).toContain("{ timeout: 30_000 }");
  });

  it("no read of the receipt inside a transaction goes around it", () => {
    expect(src.match(/storedReceiptDoc\(req\.id\)/g)).toBeNull();
  });

  it("the gate entry's submit and cancel lock its row; the submit holds its PO's row before reading its status", () => {
    const ge = code("stock/gate-entry-save.ts");
    expect(ge).toContain("SELECT id FROM purchase_gate_entries WHERE id = ${id} FOR UPDATE");
    inOrder(fn(ge, "submitGateEntry"), ["await lockGateEntry(tx, req.id);", "await storedGateEntryDoc(req.id, tx)", 'docStatus !== "DRAFT"', "FOR KEY SHARE", "tx.purchaseOrder.findUnique", 'po.docStatus === "CANCELLED"']);
    inOrder(fn(ge, "cancelGateEntry"), ["await lockGateEntry(tx, req.id);", "await storedGateEntryDoc(req.id, tx)", 'docStatus !== "SUBMITTED"', "linkedReceipt("]);
  });

  it("a receipt's submit locks the gate entry it names and refuses a cancelled one", () => {
    const link = fn(code("stock/receipt-submit.ts"), "linkGateEntry");
    inOrder(link, ["FOR NO KEY UPDATE", "tx.purchaseGateEntry.findUnique", 'if (receipt && g.docStatus === "CANCELLED") throw new StockPostingError(`Cannot link cancelled document: Gate Entry ${gateEntry}`)', "tx.purchaseGateEntry.update"]);
  });
});

describe("C2: the ledger's lock comes before the PO's received quantities are read", () => {
  const src = code("stock/receipt-submit.ts");

  it("on submit", () => {
    inOrder(fn(src, "applyReceiptSubmission"), ["await lockLedger(tx);", "refreshOrdersReceived(", "postEntries("]);
  });

  it("on cancel", () => {
    inOrder(fn(src, "applyReceiptCancellation"), ["await lockLedger(tx);", "cancelEntries(", "refreshOrdersReceived("]);
  });

  it("a PO action takes it before the PO's row, so a receipt and a PO action cannot deadlock", () => {
    const on = fn(code("orders/transitions.ts"), "onOrder");
    inOrder(on, ["const bins = BIN_ACTIONS.has(action);", "if (bins) await lockLedger(tx);", "from purchase_orders where id = ${req.id} for update", "orderBinPairs(tx, before.id)", "await fn(", "refreshOrderBins(tx, [...pairsBefore, ...(await orderBinPairs(tx, before.id))], user.email)"]);
  });
});

describe("D: a PO's cancel looks at what this module submitted against it", () => {
  const src = code("orders/transitions.ts");

  it("receipts and gate entries, after the import's links, in Frappe's words", () => {
    inOrder(fn(src, "cancelOrder"), ["await submittedBackLink(s)", "Cannot delete or cancel because Purchase Order ${s.before.number} is linked with ${link.docType} ${link.docName}"]);
    const back = fn(src, "submittedBackLink");
    inOrder(back, ["s.tx.purchaseOrderLink.findMany", "s.tx.purchaseReceipt.findFirst", 'docStatus: "SUBMITTED", items: { some: againstPo }', "s.tx.purchaseGateEntry.findFirst", 'docStatus: "SUBMITTED"']);
    expect(back).toContain("OR: [{ orderId: id }, { orderNumber: number }]");
  });
});

describe("G: a PO's actions refresh its Bins", () => {
  it("after Approve, Reject, Cancel, Close, Hold, Resume, Re-open and Update Items — not after Update or Delete", () => {
    const src = code("orders/transitions.ts");
    const list = /const BIN_ACTIONS: ReadonlySet<PoAction> = new Set<PoAction>\(\[([^\]]*)\]\)/.exec(src);
    expect(list).not.toBeNull();
    expect(list![1].split(",").map((s) => s.trim().replace(/"/g, ""))).toEqual(["approve", "reject", "cancel", "close", "hold", "resume", "reopen", "updateItems"]);
  });

  it("for a stock item's row with a warehouse, not delivered by the supplier (update_ordered_qty), through the stock code's refreshBin", () => {
    const bins = code("orders/bins.ts");
    expect(bins).toContain('import { refreshBin } from "../stock/stock-post";');
    inOrder(fn(bins, "orderBinPairs"), ["JOIN purchase_items it ON it.id = i.item_id", "JOIN purchase_warehouses w ON w.id = i.warehouse_id", "it.is_stock_item AND NOT i.delivered_by_supplier"]);
    inOrder(fn(bins, "refreshOrderBins"), ["if (seen.has(key)) continue;", "await refreshBin(tx, p.itemCode, p.warehouse, { email: by, stamp }, { ordersOnly: true })"]);
    // A PO action changes a Bin's ordered and projected qty only (update_bin_qty): an existing Bin keeps
    // its own actual qty, rate and value, and the ledger is not read for it.
    const post = code("stock/stock-post.ts");
    inOrder(fn(post, "refreshBin"), [
      "const keep = Boolean(opts.ordersOnly && existing);",
      "const [last] = keep",
      'const actual = keep ? n("actual_qty") : last?.qty ?? 0;',
      "valuation_rate: keep ? (old.valuation_rate ?? dbDecimal(0))",
      "stock_value: keep ? (old.stock_value ?? dbDecimal(0))",
    ]);
  });
});
