// The PO Tracking Register's look, as Google Sheets API requests (docs/17). Pure:
// sync.ts sends what these build. Made once, when the ERP creates or rebuilds the register;
// afterwards the sync only inserts rows (which take the format of the row below them),
// takes rows out and writes values.
// 22-12-2026, owner: one tab, no legend line, larger text in every cell.
import {
  DELIVERY_STATUS,
  FIRST_DATA_ROW,
  HEADER_ROW,
  OLD_SHEET_IDS,
  PAYMENT_STATUS_CHOICES,
  REGISTER_COLUMNS,
  REGISTER_SHEET_ID,
  REGISTER_TAB,
  REGISTER_TITLE,
  STATUS_ROW,
  TITLE_ROW,
  columnLetter,
  quoteTab,
  type CellType,
  type ColumnKey,
} from "./columns";
import { runsOf } from "./plan";

type Rgb = { red: number; green: number; blue: number };
const rgb = (hex: string): Rgb => ({
  red: parseInt(hex.slice(1, 3), 16) / 255,
  green: parseInt(hex.slice(3, 5), 16) / 255,
  blue: parseInt(hex.slice(5, 7), 16) / 255,
});

const COLOR = {
  title: rgb("#17375E"),
  erpHeader: rgb("#1F4E79"),
  manualHeader: rgb("#FFD966"),
  manualHeaderText: rgb("#3F3000"),
  manualCell: rgb("#FFF8E1"),
  muted: rgb("#4B5563"),
  border: rgb("#BFCBDA"),
  headerBorder: rgb("#17375E"),
  zebra: rgb("#F5F8FC"),
  white: rgb("#FFFFFF"),
  pending: [rgb("#FFF0C2"), rgb("#7A5200")],
  approved: [rgb("#D4EDDA"), rgb("#1B5E20")],
  rejected: [rgb("#F8D7DA"), rgb("#8B1A1A")],
  cancelled: [rgb("#E5E7EB"), rgb("#4B5563")],
  paid: [rgb("#D4EDDA"), rgb("#1B5E20")],
  partly: [rgb("#FFF0C2"), rgb("#7A5200")],
  advance: [rgb("#DCEBFA"), rgb("#1F4E79")],
  unpaid: [rgb("#F8D7DA"), rgb("#8B1A1A")],
} as const;

/** Text sizes in points (the first layout had 15 / 9 / 10 / 10; owner, 22-12-2026: larger). */
export const FONT = { title: 22, status: 12, heading: 13, cell: 13 } as const;
const ROW_PX = { title: 54, status: 30, heading: 60, data: 32 } as const;

const R = REGISTER_SHEET_ID;
const COLS = REGISTER_COLUMNS.length;
/** The visible columns (the last, ERP Ref, is hidden): title rows span these. */
const VISIBLE = REGISTER_COLUMNS.filter((c) => c.filler !== "hidden").length;
const idx = (key: ColumnKey) => REGISTER_COLUMNS.findIndex((c) => c.key === key);

type GridRange = { sheetId: number; startRowIndex?: number; endRowIndex?: number; startColumnIndex?: number; endColumnIndex?: number };
/** Rows and columns 0-based, end exclusive; an end left out runs to the sheet's edge. */
const range = (sheetId: number, r0: number, r1: number | undefined, c0: number, c1: number): GridRange => ({
  sheetId,
  startRowIndex: r0,
  ...(r1 === undefined ? {} : { endRowIndex: r1 }),
  startColumnIndex: c0,
  endColumnIndex: c1,
});

/** Indian grouping (1,23,45,678.00), which a plain #,##0 pattern does not give. */
export const MONEY_PATTERN = '[>=10000000]"₹"##\\,##\\,##\\,##0.00;[>=100000]"₹"##\\,##\\,##0.00;"₹"#,##0.00';

const NUMBER_FORMAT: Record<CellType, { type: string; pattern: string }> = {
  serial: { type: "NUMBER", pattern: "0" },
  date: { type: "DATE", pattern: "dd-mm-yyyy" },
  money: { type: "NUMBER", pattern: MONEY_PATTERN },
  text: { type: "TEXT", pattern: "@" },
};

export const NOT_SYNCED_TEXT = "Not synced yet.";

/** One blank, formatted data row to start with: rows the sync inserts above it take its format. */
const registerSheet = () => ({
  sheetId: R,
  title: REGISTER_TAB,
  index: 0,
  tabColor: COLOR.erpHeader,
  gridProperties: { rowCount: FIRST_DATA_ROW, columnCount: COLS, frozenRowCount: HEADER_ROW, hideGridlines: true },
});

/**
 * The body of spreadsheets.create: the one tab, Indian time. The locale is en_GB because
 * Google's API refuses en_IN ("Unsupported locale", 22-12-2026): it reads a typed 05-01-2027
 * day first, as in India; the ₹ and its Indian grouping come from MONEY_PATTERN.
 */
export function newSpreadsheetBody() {
  return {
    properties: { title: REGISTER_TITLE, locale: "en_GB", timeZone: "Asia/Kolkata" },
    sheets: [{ properties: registerSheet() }],
  };
}

/**
 * Replaces the register tab with a fresh, empty one in the same spreadsheet (same link), and
 * takes out the tabs of the first layout; tabs the manager added stay. One request, so it
 * happens whole or not at all. A spreadsheet must always have a tab: a spare holds the place.
 */
export function rebuildRequests(presentSheetIds: readonly number[]): unknown[] {
  const spare = 999_001;
  const old = [R, ...OLD_SHEET_IDS].filter((id) => presentSheetIds.includes(id));
  return [
    { addSheet: { properties: { sheetId: spare, title: `rebuilding ${spare}` } } },
    ...old.map((sheetId) => ({ deleteSheet: { sheetId } })),
    { addSheet: { properties: registerSheet() } },
    { deleteSheet: { sheetId: spare } },
    ...setupRequests(),
  ];
}

function rowHeight(sheetId: number, row1: number, px: number) {
  return { updateDimensionProperties: { range: { sheetId, dimension: "ROWS", startIndex: row1 - 1, endIndex: row1 }, properties: { pixelSize: px }, fields: "pixelSize" } };
}

function colWidth(sheetId: number, col0: number, px: number) {
  return { updateDimensionProperties: { range: { sheetId, dimension: "COLUMNS", startIndex: col0, endIndex: col0 + 1 }, properties: { pixelSize: px }, fields: "pixelSize" } };
}

const solid = (color: Rgb, style = "SOLID") => ({ style, color });

/** Thin grid lines over data rows [r0, r1) (0-based), the register's full width. */
export function dataBordersRequest(r0: number, r1: number) {
  const b = solid(COLOR.border);
  return { updateBorders: { range: range(R, r0, r1, 0, COLS), top: b, bottom: b, left: b, right: b, innerHorizontal: b, innerVertical: b } };
}

/**
 * Takes rows out, then puts blank ones in. `removals`: positions as read, taken out from the
 * bottom up so that none moves before its turn. `inserts`: positions once all are in.
 */
export function rowRequests(removals: readonly number[], inserts: readonly number[]): unknown[] {
  const r0 = FIRST_DATA_ROW - 1;
  const req: unknown[] = [];
  for (const [a, b] of runsOf(removals).reverse()) {
    req.push({ deleteDimension: { range: { sheetId: R, dimension: "ROWS", startIndex: r0 + a, endIndex: r0 + b } } });
  }
  // From the top down here: a lot's final position counts the lots above it, already in place.
  for (const [a, b] of runsOf(inserts)) {
    req.push({ insertDimension: { range: { sheetId: R, dimension: "ROWS", startIndex: r0 + a, endIndex: r0 + b }, inheritFromBefore: false } });
    req.push(dataBordersRequest(r0 + a, r0 + b + 1));
  }
  return req;
}

function textRule(sheetId: number, ranges: GridRange[], value: string, [bg, fg]: readonly Rgb[], extra: Record<string, unknown> = {}) {
  return {
    addConditionalFormatRule: {
      rule: {
        ranges,
        booleanRule: {
          condition: { type: "TEXT_EQ", values: [{ userEnteredValue: value }] },
          format: { backgroundColor: bg, textFormat: { foregroundColor: fg, bold: true, ...extra } },
        },
      },
    },
  };
}

/** Everything that makes the register look the way it does (sent once, right after create). */
export function setupRequests(): unknown[] {
  const req: unknown[] = [];
  const dataRow0 = FIRST_DATA_ROW - 1;

  // Title and status, centred over the first six columns: all of them fit a laptop's screen, so the
  // title is in view without scrolling (the whole register is wider). The title's colour runs on.
  for (const row of [TITLE_ROW, STATUS_ROW]) {
    req.push({ mergeCells: { range: range(R, row - 1, row, 0, idx("paymentTerms") + 1), mergeType: "MERGE_ALL" } });
  }
  req.push({
    repeatCell: {
      range: range(R, TITLE_ROW - 1, TITLE_ROW, 0, VISIBLE),
      cell: { userEnteredFormat: { backgroundColor: COLOR.title, horizontalAlignment: "CENTER", verticalAlignment: "MIDDLE", textFormat: { foregroundColor: COLOR.white, bold: true, fontSize: FONT.title } } },
      fields: "userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat)",
    },
  });
  req.push({
    repeatCell: {
      range: range(R, STATUS_ROW - 1, STATUS_ROW, 0, VISIBLE),
      cell: { userEnteredFormat: { horizontalAlignment: "CENTER", verticalAlignment: "MIDDLE", textFormat: { foregroundColor: COLOR.muted, italic: true, fontSize: FONT.status } } },
      fields: "userEnteredFormat(horizontalAlignment,verticalAlignment,textFormat)",
    },
  });
  req.push(rowHeight(R, TITLE_ROW, ROW_PX.title), rowHeight(R, STATUS_ROW, ROW_PX.status), rowHeight(R, HEADER_ROW, ROW_PX.heading), rowHeight(R, FIRST_DATA_ROW, ROW_PX.data));

  // Headings: blue where the ERP fills the column, yellow where the manager does.
  REGISTER_COLUMNS.forEach((c, i) => {
    const manual = c.filler === "manual";
    req.push({
      repeatCell: {
        range: range(R, HEADER_ROW - 1, HEADER_ROW, i, i + 1),
        cell: {
          userEnteredFormat: {
            backgroundColor: manual ? COLOR.manualHeader : COLOR.erpHeader,
            horizontalAlignment: "CENTER",
            verticalAlignment: "MIDDLE",
            wrapStrategy: "WRAP",
            textFormat: { foregroundColor: manual ? COLOR.manualHeaderText : COLOR.white, bold: true, fontSize: FONT.heading },
          },
        },
        fields: "userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,wrapStrategy,textFormat)",
      },
    });
    // Data cells of the column, to the sheet's last row (and rows inserted later inherit it).
    req.push({
      repeatCell: {
        range: range(R, dataRow0, undefined, i, i + 1),
        cell: {
          userEnteredFormat: {
            numberFormat: NUMBER_FORMAT[c.type],
            horizontalAlignment: c.align,
            verticalAlignment: "MIDDLE",
            wrapStrategy: "CLIP",
            backgroundColor: manual ? COLOR.manualCell : COLOR.white,
            textFormat: { fontSize: FONT.cell },
          },
        },
        fields: "userEnteredFormat(numberFormat,horizontalAlignment,verticalAlignment,wrapStrategy,backgroundColor,textFormat)",
      },
    });
    req.push(colWidth(R, i, c.width));
  });
  req.push({ updateDimensionProperties: { range: { sheetId: R, dimension: "COLUMNS", startIndex: idx("erpRef"), endIndex: idx("erpRef") + 1 }, properties: { hiddenByUser: true }, fields: "hiddenByUser" } });

  // Borders: a strong line under the headings, light grid over the data.
  req.push({ updateBorders: { range: range(R, HEADER_ROW - 1, HEADER_ROW, 0, COLS), top: solid(COLOR.headerBorder), bottom: solid(COLOR.headerBorder, "SOLID_MEDIUM"), left: solid(COLOR.headerBorder), right: solid(COLOR.headerBorder), innerVertical: solid(COLOR.border) } });
  req.push(dataBordersRequest(dataRow0, FIRST_DATA_ROW));

  // Conditional colours, first match wins: the statuses, then the stripes.
  const poLetter = columnLetter(idx("poNumber"));
  const status = [range(R, dataRow0, undefined, idx("deliveryStatus"), idx("deliveryStatus") + 1)];
  req.push(textRule(R, status, DELIVERY_STATUS.pending, COLOR.pending));
  req.push(textRule(R, status, DELIVERY_STATUS.approved, COLOR.approved));
  req.push(textRule(R, status, DELIVERY_STATUS.rejected, COLOR.rejected));
  req.push(textRule(R, status, DELIVERY_STATUS.cancelled, COLOR.cancelled));
  req.push(textRule(R, status, DELIVERY_STATUS.notInErp, COLOR.cancelled, { strikethrough: true }));
  req.push(textRule(R, status, DELIVERY_STATUS.duplicate, COLOR.cancelled, { italic: true }));
  const pay = [range(R, dataRow0, undefined, idx("paymentStatus"), idx("paymentStatus") + 1)];
  req.push(textRule(R, pay, "Fully Paid", COLOR.paid));
  req.push(textRule(R, pay, "Partially Paid", COLOR.partly));
  req.push(textRule(R, pay, "Advance Paid", COLOR.advance));
  req.push(textRule(R, pay, "Not Paid", COLOR.unpaid));
  const striped = REGISTER_COLUMNS.map((c, i) => ({ c, i })).filter(({ c }) => c.filler !== "manual").map(({ i }) => range(R, dataRow0, undefined, i, i + 1));
  req.push({
    addConditionalFormatRule: {
      rule: {
        ranges: striped,
        booleanRule: {
          condition: { type: "CUSTOM_FORMULA", values: [{ userEnteredValue: `=AND(ISEVEN(ROW()),$${poLetter}${FIRST_DATA_ROW}<>"")` }] },
          format: { backgroundColor: COLOR.zebra },
        },
      },
    },
  });

  // The manager's columns: a suggestion list for Payment Status, a number for Pending Amount (warnings, not refusals).
  req.push({
    setDataValidation: {
      range: range(R, dataRow0, undefined, idx("paymentStatus"), idx("paymentStatus") + 1),
      rule: {
        condition: { type: "ONE_OF_LIST", values: PAYMENT_STATUS_CHOICES.map((v) => ({ userEnteredValue: v })) },
        strict: false,
        showCustomUi: true,
        inputMessage: "Kept by you: pick from the list or type your own. The sync never changes it.",
      },
    },
  });
  req.push({
    setDataValidation: {
      range: range(R, dataRow0, undefined, idx("pendingAmount"), idx("pendingAmount") + 1),
      rule: { condition: { type: "NUMBER_GREATER_THAN_EQ", values: [{ userEnteredValue: "0" }] }, strict: false, inputMessage: "Kept by you: the amount still to be paid, in INR." },
    },
  });

  // Everything the sync fills: a warning before anyone types there. The range starts at row 1,
  // not at the first data row: a row inserted at a range's very top pushes the range down
  // instead of joining it (seen on the first sheet, 22-12-2026: only its last row was covered).
  const warn = (r: GridRange, description: string) => req.push({ addProtectedRange: { protectedRange: { range: r, description, warningOnly: true } } });
  for (const [c0, c1] of runsOf(REGISTER_COLUMNS.flatMap((c, i) => (c.filler === "manual" ? [] : [i])))) {
    warn(range(R, 0, undefined, c0, c1), "Filled from the Procurement ERP: a value typed here is overwritten at the next sync. Change it in the ERP instead.");
  }
  for (const [c0, c1] of runsOf(REGISTER_COLUMNS.flatMap((c, i) => (c.filler === "manual" ? [i] : [])))) {
    warn(range(R, 0, HEADER_ROW, c0, c1), `Headings: the sync finds its columns by the headings in row ${HEADER_ROW}.`);
  }

  req.push({ setBasicFilter: { filter: { range: range(R, HEADER_ROW - 1, FIRST_DATA_ROW, 0, COLS) } } });

  // The first matching colour rule wins, and Google puts a rule sent without a place on top of the
  // others: the stripes, sent last, hid the status colours on every second row (22-12-2026).
  let place = 0;
  for (const r of req as { addConditionalFormatRule?: { index?: number } }[]) {
    if (r.addConditionalFormatRule) r.addConditionalFormatRule.index = place++;
  }
  return req;
}

/** Values the setup writes: the title and the headings. RAW. */
export function setupValues(): { range: string; values: (string | number)[][] }[] {
  const reg = quoteTab(REGISTER_TAB);
  return [
    { range: `${reg}!A${TITLE_ROW}`, values: [[REGISTER_TITLE]] },
    { range: `${reg}!A${STATUS_ROW}`, values: [[NOT_SYNCED_TEXT]] },
    { range: `${reg}!A${HEADER_ROW}:${columnLetter(COLS - 1)}${HEADER_ROW}`, values: [REGISTER_COLUMNS.map((c) => c.header)] },
  ];
}
