// Excel import, 25 Nov 2026 (the owner: "process the data and put on ERP now", from the old site's
// Excel export of that day): runImport's steps over an Excel export instead of a MariaDB backup.
// The export holds every table the builders read but three — Version (the change history behind the
// PO timeline), tabSeries (the numbering counters) and the Letter Head — and no file's bytes. So the
// one load transaction keeps those from the database it replaces: before its TRUNCATE it sets aside
// the Version-sourced PO events, the files and attachments, the letter heads, the counters and the
// module's users; after the inserts it puts them back (never over a row the export brought), links
// the POs to their letter head again, and raises each counter to the highest number its documents
// use, so the next PO, Gate Entry or Receipt never takes a number already used.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Prisma, PrismaClient } from "@prisma/client";
import { build, SOURCE_TABLES } from "./build";
import { assertReloadAllowed, loadAll } from "./load";
import { reconcile } from "./reconcile";
import { readXlsx } from "./xlsx";

export interface XlsxImportOptions {
  /** The export as scripts/purchase/xlsx-to-jsonl.py writes it (index.json + one .jsonl per sheet). */
  sheetsDir: string;
  /** The original .xlsx, for the run's name and SHA-256. */
  xlsxPath: string;
  reportDir: string;
  dryRun?: boolean;
  force?: boolean;
  log?: (msg: string) => void;
}

/** Documents whose numbers come from purchase_naming_series. */
const NUMBERED = [
  "purchase_orders", "purchase_gate_entries", "purchase_receipts", "purchase_material_requests", "purchase_stock_entries",
  "purchase_stock_reconciliations", "purchase_quality_inspections", "purchase_delivery_notes", "purchase_packing_slips",
  "purchase_landed_cost_vouchers",
] as const;

const KEEP = `
CREATE TEMP TABLE keep_events ON COMMIT DROP AS SELECT * FROM purchase_order_events WHERE source = 'Version';
CREATE TEMP TABLE keep_files ON COMMIT DROP AS SELECT * FROM purchase_files;
CREATE TEMP TABLE keep_attach ON COMMIT DROP AS SELECT * FROM purchase_attachments;
CREATE TEMP TABLE keep_letter ON COMMIT DROP AS SELECT * FROM purchase_letter_heads;
CREATE TEMP TABLE keep_series ON COMMIT DROP AS SELECT * FROM purchase_naming_series;
CREATE TEMP TABLE keep_users ON COMMIT DROP AS SELECT * FROM purchase_users;`;

const RESTORE = [
  `INSERT INTO purchase_letter_heads SELECT * FROM keep_letter ON CONFLICT DO NOTHING`,
  `UPDATE purchase_orders o SET letter_head_id = l.id FROM purchase_letter_heads l
     WHERE o.letter_head_id IS NULL AND l.code = o.legacy->>'letter_head'`,
  `INSERT INTO purchase_files SELECT * FROM keep_files ON CONFLICT DO NOTHING`,
  `UPDATE purchase_attachments a SET storage_path = k.storage_path FROM keep_attach k
     WHERE a.storage_path IS NULL AND k.storage_path IS NOT NULL AND (a.id = k.id OR a.file_url = k.file_url)`,
  `INSERT INTO purchase_attachments SELECT k.* FROM keep_attach k
     WHERE NOT EXISTS (SELECT 1 FROM purchase_attachments a WHERE a.id = k.id OR a.file_url = k.file_url)
       AND (k.order_id IS NULL OR EXISTS (SELECT 1 FROM purchase_orders o WHERE o.id = k.order_id))
     ON CONFLICT DO NOTHING`,
  `INSERT INTO purchase_order_events (id, erpnext_name, source, order_id, order_number, kind, at, by_email, subject, content, data)
   SELECT k.id, k.erpnext_name, k.source,
          CASE WHEN EXISTS (SELECT 1 FROM purchase_orders o WHERE o.id = k.order_id) THEN k.order_id END,
          k.order_number, k.kind, k.at, k.by_email, k.subject, k.content, k.data
     FROM keep_events k ON CONFLICT DO NOTHING`,
  `INSERT INTO purchase_users SELECT * FROM keep_users ON CONFLICT DO NOTHING`,
  `INSERT INTO purchase_naming_series SELECT * FROM keep_series
     ON CONFLICT (prefix) DO UPDATE SET current = GREATEST(purchase_naming_series.current, EXCLUDED.current)`,
  // Each counter at least the highest number its documents use (an amendment's "-1" is not a number of the series).
  `INSERT INTO purchase_naming_series (prefix, current)
   SELECT prefix, max(n)::int FROM (
     ${NUMBERED.map((t) => `SELECT substring(number from '^(.*?)[0-9]+$') AS prefix, substring(number from '([0-9]+)$')::bigint AS n
       FROM ${t} WHERE number ~ '[0-9]$' AND number !~ '[0-9]+-[0-9]{1,2}$'`).join("\n     UNION ALL ")}
   ) s WHERE prefix IS NOT NULL AND prefix <> '' GROUP BY prefix
   ON CONFLICT (prefix) DO UPDATE SET current = GREATEST(purchase_naming_series.current, EXCLUDED.current)`,
];

async function sha256(path: string): Promise<string> {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(path)) h.update(chunk as Buffer);
  return h.digest("hex");
}

export async function runImportXlsx(db: PrismaClient, opts: XlsxImportOptions): Promise<{ ok: boolean; reportPath: string; runId?: string }> {
  const log = opts.log ?? (() => {});
  const name = basename(opts.xlsxPath);
  const checksum = await sha256(opts.xlsxPath);
  log(`Excel export: ${name} · SHA-256 ${checksum}`);
  log("Reading the export…");
  const tables = await readXlsx(opts.sheetsDir, SOURCE_TABLES);
  log("Mapping to the new model…");
  const built = build(tables);
  log(`  ${built.orders.length} POs, ${built.orderItems.length} lines, ${built.gateEntries.length} gate entries, ${built.receipts.length} receipts, ${built.issues.length} issue(s) noted`);
  await mkdir(opts.reportDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");

  if (opts.dryRun) {
    const reportPath = join(opts.reportDir, `import-xlsx-dry-run-${stamp}.md`);
    const lines = [
      `# ERPNext import from Excel — dry run (${name})`, "",
      ...Object.entries(built).filter(([, v]) => Array.isArray(v)).map(([k, v]) => `- ${k}: ${(v as unknown[]).length}`),
      "", `## Issues (${built.issues.length})`, "", ...built.issues.map((i) => `- ${i}`),
    ];
    await writeFile(reportPath, lines.join("\n") + "\n", "utf8");
    return { ok: true, reportPath };
  }

  await assertReloadAllowed(db, !!opts.force);
  const run = await db.purchaseImportRun.create({ data: { sourceFile: name, sourceSha256: checksum, status: "running" } });
  try {
    log("Loading (one transaction; the history, files, letter head, counters and users the export lacks are kept)…");
    const loaded = await loadAll(db, built, log, {
      before: async (tx: Prisma.TransactionClient) => {
        for (const s of KEEP.split(";").map((x) => x.trim()).filter(Boolean)) await tx.$executeRawUnsafe(s);
      },
      after: async (tx: Prisma.TransactionClient) => {
        for (const s of RESTORE) {
          const n = await tx.$executeRawUnsafe(s);
          log(`  kept: ${s.split("\n")[0].slice(0, 70)}… ${n}`);
        }
      },
    });
    log("Reconciling against the export…");
    const result = await reconcile(db, built, tables, loaded, []);
    // The run's counts are what the tables hold now, kept rows included: the reload guard compares
    // them with the tables later, and the kept history, users and counters are not work done here.
    const d = db as unknown as Record<string, { count(): Promise<number> }>;
    for (const [key, delegate] of [["orderEvents", "purchaseOrderEvent"], ["users", "purchaseUser"], ["letterHeads", "purchaseLetterHead"], ["namingSeries", "purchaseNamingSeries"], ["attachments", "purchaseAttachment"]] as const) {
      loaded[key] = await d[delegate].count();
    }
    const reportPath = join(opts.reportDir, `import-xlsx-${stamp}.md`);
    const header = `Excel \`${name}\` · SHA-256 \`${checksum}\` · run \`${run.id}\` · ${new Date().toISOString()}\n\n`;
    await writeFile(reportPath, result.markdown.replace(/\n\n/, `\n\n${header}`), "utf8");
    await db.purchaseImportRun.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        status: result.ok ? "ok" : "differences",
        counts: loaded,
        report: { ok: result.ok, failed: result.checks.filter((c) => !c.ok).map((c) => ({ ...c })), issues: result.issues.length, reportFile: reportPath, source: "excel" },
      },
    });
    return { ok: result.ok, reportPath, runId: run.id };
  } catch (err) {
    await db.purchaseImportRun.update({
      where: { id: run.id },
      data: { finishedAt: new Date(), status: "failed", report: { error: String(err instanceof Error ? err.message : err) } },
    });
    throw err;
  }
}
