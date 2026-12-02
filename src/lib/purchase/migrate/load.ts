// Writes a built import into the database — all of it or none of it.
//
// One transaction: empty the module's tables (TRUNCATE … CASCADE), then insert
// every table in INSERT_ORDER in chunks. Any failure rolls the whole thing
// back and the database is exactly as it was. KEEP_ON_RELOAD is never
// emptied: the history of the imports themselves, and the sign-in accounts.
//
// A RELOAD, NOT A MERGE: this is for bringing the old site's data in before
// go-live (again on the final backup). Once POs have been raised in this
// system, reloading would wipe them — so assertReloadAllowed() refuses unless
// the caller forces it. It reads every table the load empties (guardedTables,
// from the schema itself), Phase II's stock tables and purchase_documents included.
import { Prisma, type PrismaClient } from "@prisma/client";
import { INSERT_ORDER, type Built } from "./build";
import { importId, SOURCE_UTC_OFFSET_MINUTES } from "./convert";
import { STOCK_INSERT_ORDER } from "./stock-build";

/** Each Built list → the Prisma delegate that stores it. */
export const DELEGATE: Record<(typeof INSERT_ORDER)[number], string> = {
  companies: "purchaseCompany", currencies: "purchaseCurrency", currencyExchanges: "purchaseCurrencyExchange",
  uoms: "purchaseUom", priceLists: "purchasePriceList", taxCategories: "purchaseTaxCategory", accounts: "purchaseAccount",
  costCenters: "purchaseCostCenter", warehouses: "purchaseWarehouse", letterHeads: "purchaseLetterHead",
  namingSeries: "purchaseNamingSeries", taxTemplates: "purchaseTaxTemplate", taxTemplateRows: "purchaseTaxTemplateRow",
  itemTaxTemplates: "purchaseItemTaxTemplate", itemTaxTemplateRates: "purchaseItemTaxTemplateRate",
  paymentTerms: "purchasePaymentTerm", paymentTermsTemplates: "purchasePaymentTermsTemplate",
  paymentTermsTemplateRows: "purchasePaymentTermsTemplateRow", termsTemplates: "purchaseTermsTemplate",
  supplierGroups: "purchaseSupplierGroup", addresses: "purchaseAddress", contacts: "purchaseContact",
  contactEmails: "purchaseContactEmail", contactPhones: "purchaseContactPhone", customers: "purchaseCustomer",
  suppliers: "purchaseSupplier", addressLinks: "purchaseAddressLink", contactLinks: "purchaseContactLink",
  itemGroups: "purchaseItemGroup", items: "purchaseItem", itemUomConversions: "purchaseItemUomConversion",
  itemDefaults: "purchaseItemDefault", itemTaxes: "purchaseItemTax", itemAttributes: "purchaseItemAttribute",
  itemAttributeValues: "purchaseItemAttributeValue", itemVariantAttributes: "purchaseItemVariantAttribute", hsnCodes: "purchaseHsnCode",
  orders: "purchaseOrder", orderItems: "purchaseOrderItem",
  orderTaxes: "purchaseOrderTax", orderCostOverheads: "purchaseOrderCostOverhead",
  orderPaymentSchedules: "purchaseOrderPaymentSchedule", orderLinks: "purchaseOrderLink", orderEvents: "purchaseOrderEvent",
  attachments: "purchaseAttachment", users: "purchaseUser", likes: "purchaseLike", docEvents: "purchaseDocEvent",
  // Phase II: the Stock module's documents.
  stockEntryTypes: "purchaseStockEntryType", gateEntries: "purchaseGateEntry", gateEntryItems: "purchaseGateEntryItem",
  receipts: "purchaseReceipt", receiptItems: "purchaseReceiptItem", receiptTaxes: "purchaseReceiptTax",
  landedCostVouchers: "purchaseLandedCostVoucher", landedCostReceipts: "purchaseLandedCostReceipt",
  landedCostItems: "purchaseLandedCostItem", landedCostTaxes: "purchaseLandedCostTax",
  materialRequests: "purchaseMaterialRequest", materialRequestItems: "purchaseMaterialRequestItem",
  stockEntries: "purchaseStockEntry", stockEntryDetails: "purchaseStockEntryDetail",
  stockReconciliations: "purchaseStockReconciliation", stockReconciliationItems: "purchaseStockReconciliationItem",
  deliveryNotes: "purchaseDeliveryNote", deliveryNoteItems: "purchaseDeliveryNoteItem", deliveryNoteTaxes: "purchaseDeliveryNoteTax",
  packingSlips: "purchasePackingSlip", packingSlipItems: "purchasePackingSlipItem", stockLedgerEntries: "purchaseStockLedgerEntry",
  bins: "purchaseBin", itemPrices: "purchaseItemPrice", serialNos: "purchaseSerialNo", batches: "purchaseBatch",
  qualityInspections: "purchaseQualityInspection", qualityInspectionReadings: "purchaseQualityInspectionReading",
  receiptServiceItems: "purchaseReceiptServiceItem", packingSlipSampleItems: "purchasePackingSlipSampleItem",
  deliveryNoteSalesTeam: "purchaseDeliveryNoteSalesTeam",
};

/** The module's tables, read from the schema itself (purchase_* except the run log). */
/**
 * Module tables a reload leaves alone: the import log, the standalone app's sign-in accounts, and the
 * notifications' settings and send log (scripts/0184: what an admin set here, never the old site's data).
 */
export const KEEP_ON_RELOAD: readonly string[] = ["purchase_import_runs", "purchase_logins", "purchase_settings", "purchase_notification_log"];

export function moduleTables(): string[] {
  return moduleModels().map((m) => m.dbName ?? m.name);
}

// ---------------------------------------------------------------------------------------------
// THE RELOAD GUARD. ERP merge review, 25 Nov 2026: loadAll empties every table moduleTables() names
// (81 with Phase II's 33 and purchase_documents), but the guard read Phase I's tables only, so a
// gate entry, receipt, item price or Stock screen record made here before the Phase II import was
// wiped without a word. It now reads every table the load empties, each found from the schema
// itself (guardedTables), so a table added later is guarded without anyone listing it. Reading
// (readReloadState) and judging (reloadChanges, pure) are apart, so the decision is unit-tested.

type ImportKey = (typeof INSERT_ORDER)[number];

/**
 * Filled again by the run itself after the load (run.ts): the module's file store, the attachments'
 * files and the letter-head logo (by model name). The guard reads its rows' count and created_at only,
 * never a file's bytes, which lib/fileStore alone handles.
 */
const RESTORED_BY_RUN: readonly string[] = ["PurchaseFile"];

/** How the guard reads one table the load empties. */
export interface GuardedTable {
  table: string;
  /** Its Prisma delegate (db[delegate]). */
  delegate: string;
  /** The INSERT_ORDER key that loads it; null when the import never loads it. */
  key: ImportKey | null;
  /** Never loaded by the import nor refilled by the run (purchase_documents): any row is work done here. */
  neverImported: boolean;
  /** Its `legacy` column (the old site's row), if it has one. */
  legacy: string | null;
  /**
   * How a row saved after the last import shows: a column (the @updatedAt; else a write-once
   * @default(now()), the file store's created_at), or the old site's `modified` kept in legacy, which
   * every save here stamps again (doc/doc-save.ts, stock/*-save.ts, stock/stock-post.ts). null: only
   * its row count shows a change.
   */
  stamp: { column: string } | { legacy: string } | null;
}

/** The module's models the load empties, from the schema (purchase_* except KEEP_ON_RELOAD). */
function moduleModels() {
  return Prisma.dmmf.datamodel.models.filter((m) => {
    const t = m.dbName ?? m.name;
    return t.startsWith("purchase_") && !KEEP_ON_RELOAD.includes(t);
  });
}

/** Every table loadAll empties, and how the guard reads it. */
export function guardedTables(): GuardedTable[] {
  const keyOf = new Map(Object.entries(DELEGATE).map(([key, delegate]) => [delegate, key as ImportKey]));
  return moduleModels().map((m) => {
    const table = m.dbName ?? m.name;
    const delegate = m.name[0].toLowerCase() + m.name.slice(1);
    const key = keyOf.get(delegate) ?? null;
    const dateField =
      m.fields.find((f) => f.isUpdatedAt) ??
      m.fields.find((f) => f.type === "DateTime" && (f.default as { name?: string } | undefined)?.name === "now");
    const legacyField = m.fields.find((f) => f.name === "legacy" && f.type === "Json");
    const legacy = legacyField ? (legacyField.dbName ?? legacyField.name) : null;
    return {
      table,
      delegate,
      key,
      neverImported: key === null && !RESTORED_BY_RUN.includes(m.name),
      legacy,
      stamp: dateField ? { column: dateField.name } : legacy ? { legacy } : null,
    };
  });
}

/**
 * Phase I's records made here (Step 8): `legacy` empty. The importer fills it on every row it
 * writes but the placeholders it adds for a PO's missing supplier or item (build.ts ensureSupplier,
 * ensureItem), whose id is importId(placeholder, code); one made here has a cuid. (ERP merge review,
 * 25 Nov 2026: a placeholder counted as made here, so a backup that needed one could be re-run only
 * with --force, which skips every check.)
 */
const MADE_HERE_PHASE_I: readonly { key: ImportKey; one: string; many: string; placeholder?: string }[] = [
  { key: "orders", one: "purchase order", many: "purchase orders" },
  { key: "suppliers", one: "supplier", many: "suppliers", placeholder: "su" },
  { key: "items", one: "item", many: "items", placeholder: "it" },
  { key: "addresses", one: "address", many: "addresses" },
  { key: "contacts", one: "contact", many: "contacts" },
];

/**
 * Phase II tables the ERP writes WITH `legacy`, the old site's row as the importer stores one
 * (stock/gate-entry-save.ts, stock/receipt-save.ts, stock/stock-post.ts, doc/doc-save.ts, and since the round of
 * 26 Nov 2026 stock/material-request.ts and stock/stock-entry.ts): there an
 * empty legacy marks nothing, and their row counts and stamps say what was done here. On every
 * other Phase II table with a legacy column (stock-build.ts fills it on every row) an empty one
 * can only have been written here.
 */
export const LEGACY_WRITTEN_HERE: ReadonlySet<ImportKey> = new Set<ImportKey>([
  "gateEntries", "gateEntryItems", "receipts", "receiptItems", "receiptTaxes", "receiptServiceItems",
  "stockLedgerEntries", "bins", "itemPrices",
  "materialRequests", "materialRequestItems", "stockEntries", "stockEntryDetails",
  // Serial No and Batch, saved on their forms since the final comparison of 30 Nov 2026 (doc/stock-masters-save.ts).
  "serialNos", "batches",
  // The Tools card, entered here since the final audit of 30-11-2026 (stock/landed-cost.ts, quality-inspection.ts,
  // stock-reconciliation.ts write their rows with legacy).
  "landedCostVouchers", "landedCostReceipts", "landedCostItems", "landedCostTaxes",
  "qualityInspections", "qualityInspectionReadings", "stockReconciliations", "stockReconciliationItems",
]);

/** A table's rows in words: purchase_gate_entries → "gate entries" (purchase_orders → "purchase orders"). */
const wordsOf = (table: string) => {
  const w = table.replace(/^purchase_/, "").replace(/_/g, " ");
  return w.startsWith("order") ? `purchase ${w}` : w;
};
/** One row of those words: "gate entries" → "gate entry", "batches" → "batch", "serial nos" → "serial no". */
const oneOf = (many: string) =>
  many.endsWith("ies") ? `${many.slice(0, -3)}y` : /(ch|sh|x|ss)es$/.test(many) ? many.slice(0, -2) : many.endsWith("s") ? many.slice(0, -1) : `${many} row`;

/** The legacy-empty counts the guard reads: Phase I's five, and Phase II's tables where legacy is a marker. */
export function madeHereChecks(tables: readonly GuardedTable[] = guardedTables()): { key: ImportKey; table: string; one: string; many: string; placeholder?: string }[] {
  const phase2 = new Set<string>(STOCK_INSERT_ORDER);
  return [
    ...MADE_HERE_PHASE_I.map((c) => ({ ...c, table: tables.find((t) => t.key === c.key)!.table })),
    ...tables
      .filter((t) => t.key && phase2.has(t.key) && !LEGACY_WRITTEN_HERE.has(t.key) && t.legacy)
      .map((t) => {
        const many = wordsOf(t.table);
        return { key: t.key!, table: t.table, one: oneOf(many), many: many.endsWith("s") ? many : `${many} rows` };
      }),
  ];
}

/** What the guard reads of the database (readReloadState), for reloadChanges to judge. */
export interface ReloadState {
  /** The last finished import (ok or with differences): when it finished and the counts it recorded; null when none finished. */
  last: { startedAt: Date; finishedAt: Date; counts: Record<string, number> } | null;
  /** A later import that did not finish (failed, or still marked running): the rows it loaded count as changes. */
  unfinished: { startedAt: Date; status: string } | null;
  /** Rows now, per table the load empties. */
  rows: Record<string, number>;
  /** Rows saved after the last import, per table (by its stamp); {} when no import finished. */
  savedAfter: Record<string, number>;
  /** Records made here, by their legacy-empty counts (madeHereChecks). */
  madeHere: { table: string; one: string; many: string; n: number }[];
}

/**
 * Judges a ReloadState (pure). `made`: records made here; `changed`: what changed after the last
 * import; `notes`: why, when it helps. Nothing in made or changed: the reload may run.
 */
export function reloadChanges(s: ReloadState, tables: readonly GuardedTable[] = guardedTables()): { made: string[]; changed: string[]; notes: string[] } {
  const made = s.madeHere.filter((m) => m.n > 0).map((m) => `${m.n} ${m.n === 1 ? m.one : m.many}`);
  const changed: string[] = [];
  for (const t of tables) {
    const now = s.rows[t.table] ?? 0;
    // purchase_documents: the generic Stock screens' records (doc/doc-save.ts) are never imported,
    // so the load would delete each one and load nothing back.
    if (t.neverImported && now > 0) made.push(`${now} ${now === 1 ? "record" : "records"} in ${t.table}, which the import never loads`);
    if (!t.key) continue;
    const was = s.last?.counts[t.key];
    if (typeof was === "number") {
      if (now !== was) changed.push(`${t.key}: ${was} loaded by the import, ${now} now`);
    } else if (now > 0) {
      // A key the last import did not record (Phase I's run of 19-11-2026 knew no stock table): it
      // left the table empty, so every row in it now was made here. So too with no import finished.
      changed.push(`${t.key}: ${now} made here, ${s.last ? "none loaded by the last import" : "and no import has finished"}`);
    }
  }
  if (s.last) {
    for (const t of tables) {
      const n = s.savedAfter[t.table] ?? 0;
      if (n) changed.push(`${n} ${wordsOf(t.table)} saved after it`);
    }
  }
  const notes =
    s.unfinished && (made.length || changed.length)
      ? [`The import started ${s.unfinished.startedAt.toISOString()} did not finish (${s.unfinished.status}): rows it loaded count as changes here.`]
      : [];
  return { made, changed, notes };
}

/** A moment as the old site wrote `modified`: its local time, "YYYY-MM-DD HH:MM:SS.ffffff" (doc/store.ts siteDateTime). */
const siteStamp = (d: Date) => {
  const t = new Date(d.getTime() + SOURCE_UTC_OFFSET_MINUTES * 60_000).toISOString();
  return `${t.slice(0, 10)} ${t.slice(11, 23)}000`;
};

type Counter = { count(args?: unknown): Promise<number>; findMany(args: unknown): Promise<{ id: string; code: string }[]> };

/** Runs the guard's reads a few at a time: one connection pool, and a database that may be waking up. */
async function fewAtATime(jobs: (() => Promise<void>)[], width = 4): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, async () => {
    while (next < jobs.length) await jobs[next++]();
  }));
}

/** Reads what reloadChanges judges: every guarded table's rows, stamps and legacy-empty counts. */
export async function readReloadState(db: PrismaClient): Promise<ReloadState> {
  const tables = guardedTables();
  const delegates = db as unknown as Record<string, Counter>;
  const done = await db.purchaseImportRun.findFirst({
    where: { status: { in: ["ok", "differences"] }, finishedAt: { not: null } },
    orderBy: { startedAt: "desc" },
  });
  const last = done?.finishedAt ? { startedAt: done.startedAt, finishedAt: done.finishedAt, counts: (done.counts ?? {}) as Record<string, number> } : null;
  const later = await db.purchaseImportRun.findFirst({
    where: { status: { notIn: ["ok", "differences"] }, ...(last ? { startedAt: { gt: last.startedAt } } : {}) },
    orderBy: { startedAt: "desc" },
  });

  const rows: Record<string, number> = {};
  await fewAtATime(tables.map((t) => async () => void (rows[t.table] = await delegates[t.delegate].count())));

  const savedAfter: Record<string, number> = {};
  if (last) {
    const at = siteStamp(last.finishedAt);
    await fewAtATime(
      tables.map((t) => async () => {
        const stamp = t.stamp;
        if (!stamp) return;
        savedAfter[t.table] =
          "column" in stamp
            ? await delegates[t.delegate].count({ where: { [stamp.column]: { gt: last.finishedAt } } })
            : // Imported rows keep the old site's `modified` (before its backup, so before the import);
              // a save here stamps the site's time now. The same text form, so (byte order) text order
              // is time order.
              Number(
                (
                  await db.$queryRawUnsafe<{ n: number }[]>(
                    `SELECT count(*)::int AS n FROM "${t.table}" WHERE ("${stamp.legacy}"->>'modified') COLLATE "C" > $1`,
                    at,
                  )
                )[0]?.n ?? 0,
              );
      }),
    );
  }

  const none = { legacy: { equals: Prisma.DbNull } };
  const checks = madeHereChecks(tables);
  const madeHere: ReloadState["madeHere"] = checks.map((c) => ({ table: c.table, one: c.one, many: c.many, n: 0 }));
  await fewAtATime(
    checks.map((c, i) => async () => {
      const d = delegates[tables.find((t) => t.table === c.table)!.delegate];
      const kind = c.placeholder;
      madeHere[i].n = kind
        ? (await d.findMany({ where: none, select: { id: true, code: true } })).filter((r) => r.id !== importId(kind, r.code)).length
        : await d.count({ where: none });
    }),
  );
  return { last, unfinished: later ? { startedAt: later.startedAt, status: later.status } : null, rows, savedAfter, madeHere };
}

/**
 * Refuses a reload that would wipe or undo work done in this system. Every table the load empties
 * is read (guardedTables, from the schema: Phase I's, Phase II's stock tables, purchase_documents):
 *   * records made here: POs raised here, and suppliers, items, addresses and contacts made on the
 *     masters screens (Step 8): imported rows carry `legacy`, these do not (the importer's
 *     placeholders aside). The same for Phase II's tables that nothing here writes with legacy;
 *   * any row in a table the import never loads: purchase_documents, the generic Stock screens'
 *     records (doc/doc-save.ts), would be deleted and nothing loaded back;
 *   * anything changed since the last import (19-11-2026 for production, Phase I's): a table holding
 *     more or fewer rows than that import loaded (a comment, a like, an upload, a deleted draft), or
 *     any rows in a table that import did not load (Phase I's run recorded no stock table, so a gate
 *     entry, receipt, item price or timeline event there now was made here); and any row saved after
 *     it, in every table with a stamp: its @updatedAt (an imported PO edited or approved, a receipt
 *     submitted), or, without one, the `modified` in its legacy (an Item Group or Price List edited,
 *     a Bin moved). Imported rows keep the old site's timestamps (build.ts, stock-build.ts stamps:
 *     every Phase II builder too, tests/purchase/reload-guard.test.ts), and a row with none (a
 *     placeholder, a like) is stamped during the load, before the run records its finishedAt; so
 *     anything later was written here.
 * Production's state before the Phase II import passes: Phase I's run, its rows untouched since, and
 * every Phase II table and purchase_documents empty. After go-live this is what stops the old site's
 * data being loaded over the team's work.
 */
export async function assertReloadAllowed(db: PrismaClient, force: boolean): Promise<void> {
  const { made, changed, notes } = reloadChanges(await readReloadState(db));
  if ((made.length || changed.length) && !force) {
    const lines = [
      ...(made.length ? [`${made.join(", ")} were made in this system after the import.`] : []),
      ...(changed.length ? [`This database changed after the last import:\n  - ${changed.join("\n  - ")}`] : []),
      ...notes,
    ];
    throw new Error(
      `${lines.join("\n")}\nReloading the old site's data would delete or undo that work. Nothing was changed. ` +
        `(Run with --force only if that is really intended.)`,
    );
  }
}

/** What changed in the module's tables after the last finished import (every table the load empties); [] when nothing did. */
export async function changesSinceLastImport(db: PrismaClient): Promise<string[]> {
  return reloadChanges(await readReloadState(db)).changed;
}

type CreateMany = { createMany(args: { data: unknown[] }): Promise<{ count: number }> };

/** Postgres takes at most 65,535 bind parameters per statement; stay well under. */
const MAX_PARAMS = 30_000;

/**
 * Excel import, 25 Nov 2026: work done inside loadAll's one transaction, before its TRUNCATE and
 * after its inserts (run-xlsx.ts keeps what an Excel export cannot bring). Absent: unchanged.
 */
export interface LoadHooks {
  before?: (tx: Prisma.TransactionClient) => Promise<void>;
  after?: (tx: Prisma.TransactionClient) => Promise<void>;
}

export async function loadAll(db: PrismaClient, built: Built, log: (msg: string) => void, hooks: LoadHooks = {}): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await db.$transaction(
    async (tx) => {
      if (hooks.before) await hooks.before(tx);
      const tables = moduleTables().map((t) => `"${t}"`).join(", ");
      // All the module's tables in one statement, and no CASCADE: inside the Main ERP, a table of
      // another module pointing at one of these makes Postgres refuse rather than empty it too.
      await tx.$executeRawUnsafe(`TRUNCATE ${tables}`);
      for (const key of INSERT_ORDER) {
        const data = built[key] as unknown[];
        const delegate = (tx as unknown as Record<string, CreateMany>)[DELEGATE[key]];
        const width = Math.max(1, ...data.slice(0, 50).map((r) => Object.keys(r as object).length));
        const chunk = Math.max(1, Math.floor(MAX_PARAMS / width));
        let n = 0;
        for (let i = 0; i < data.length; i += chunk) {
          n += (await delegate.createMany({ data: data.slice(i, i + chunk) })).count;
        }
        counts[key] = n;
        log(`  ${key.padEnd(26)} ${String(n).padStart(6)}`);
      }
      if (hooks.after) await hooks.after(tx);
    },
    { timeout: 30 * 60_000, maxWait: 60_000 },
  );
  return counts;
}
