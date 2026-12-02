// TOP-UP from the old site's Excel export (30 Nov 2026): src/lib/purchase/migrate/topup.ts. Adds what the old site
// made since the last import, updates what it changed that nobody touched here, lists conflicts, never empties a
// table. A DRY RUN unless --apply; --apply also needs --target <host>, exactly as the importer (target.ts).
//
//   python3 -I scripts/xlsx-to-jsonl.py <export.xlsx> <sheets-dir>
//   npx tsx scripts/topup-xlsx.ts --xlsx <export.xlsx> --sheets <sheets-dir>                  (dry run)
//   npx tsx scripts/topup-xlsx.ts --xlsx <export.xlsx> --sheets <sheets-dir> --apply --target <host>
//
// The database: DATABASE_URL (or --url-file <file holding it>). Over Neon's HTTPS SQL API when the host is a Neon
// endpoint (this ERP's cloud sessions reach Neon only on 443), else Prisma.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { build, SOURCE_TABLES } from "@/lib/purchase/migrate/build";
import { SOURCE_UTC_OFFSET_MINUTES } from "@/lib/purchase/migrate/convert";
import { DELEGATE } from "@/lib/purchase/migrate/load";
import { importTargetRefusal, databaseLabel } from "@/lib/purchase/migrate/target";
import { planTopup, stateOf, tableMetas, topupCheck, topupStatements, type Executor, type Plan, type Statement } from "@/lib/purchase/migrate/topup";
import { readXlsx } from "@/lib/purchase/migrate/xlsx";

const args = process.argv.slice(2);
const valueOf = (f: string) => (args.indexOf(f) >= 0 ? args[args.indexOf(f) + 1] : undefined);
const xlsx = valueOf("--xlsx");
const sheets = valueOf("--sheets");
const apply = args.includes("--apply");
if (!xlsx || !sheets) {
  console.error("Usage: --xlsx <export.xlsx> --sheets <dir> [--url-file <file>] [--apply --target <host>] [--report-dir <dir>]");
  process.exit(1);
}
const url = (valueOf("--url-file") ? readFileSync(valueOf("--url-file")!, "utf8").trim() : process.env.DATABASE_URL) ?? "";
if (!url) {
  console.error("No database: set DATABASE_URL or --url-file.");
  process.exit(1);
}
const host = new URL(url).hostname;

/** A JS array as a Postgres array literal (Neon's HTTP API takes text parameters). */
const pgArray = (a: unknown[]) => `{${a.map((v) => (v === null ? "NULL" : `"${String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`)).join(",")}}`;
const param = (p: unknown) => (Array.isArray(p) ? pgArray(p) : p === null || p === undefined ? null : typeof p === "string" ? p : String(p));

function neonExecutor(): Executor {
  const endpoint = `https://${host.replace("-pooler.", ".")}/sql`;
  const headers = { "Neon-Connection-String": url, "Content-Type": "application/json" };
  const post = async (body: unknown, extra: Record<string, string> = {}) => {
    const res = await fetch(endpoint, { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`Neon ${res.status}: ${text.slice(0, 2000)}`);
    return JSON.parse(text);
  };
  return {
    async query(sql, params) {
      return (await post({ query: sql, params: params.map(param) }, { "Neon-Batch-Read-Only": "true" })).rows;
    },
    async transaction(statements) {
      const r = await post({ queries: statements.map((s) => ({ query: s.query, params: s.params.map(param) })) }, { "Neon-Batch-Isolation-Level": "ReadCommitted" });
      return (r.results as { rows: Record<string, unknown>[] }[]).map((x) => x.rows);
    },
  };
}

function prismaExecutor(db: PrismaClient): Executor {
  return {
    query: (sql, params) => db.$queryRawUnsafe(sql, ...params),
    transaction: (statements) =>
      db.$transaction(async (tx) => {
        const out: Record<string, unknown>[][] = [];
        for (const s of statements) out.push(await tx.$queryRawUnsafe(s.query, ...s.params));
        return out;
      }, { timeout: 30 * 60_000, maxWait: 60_000 }),
  };
}

async function main() {
  const isNeon = /\.neon\.tech$/.test(host);
  const prisma = isNeon ? null : new PrismaClient({ datasources: { db: { url } } });
  const db = isNeon ? neonExecutor() : prismaExecutor(prisma!);
  console.log(`Database: ${databaseLabel(url)}${apply ? "" : " (DRY RUN: nothing is written)"}`);
  if (apply) {
    const refusal = importTargetRefusal(url, valueOf("--target"));
    if (refusal) throw new Error(refusal);
  }
  const name = basename(xlsx!);
  const sha = createHash("sha256").update(readFileSync(resolve(xlsx!))).digest("hex");
  console.log(`Excel export: ${name} · SHA-256 ${sha}`);
  const last = (await db.query(`SELECT started_at, finished_at FROM purchase_import_runs WHERE status IN ('ok','differences','topup') AND finished_at IS NOT NULL ORDER BY started_at DESC LIMIT 1`, []))[0];
  if (!last) throw new Error("No finished import: a top-up needs one (run the importer first).");
  const since = new Date(String(last.finished_at).replace(" ", "T") + "Z");
  console.log(`Last import finished ${since.toISOString()}: rows saved here after it count as touched.`);

  const tables = await readXlsx(resolve(sheets!), SOURCE_TABLES);
  const built = build(tables);
  console.log(`Export: ${built.orders.length} POs, ${built.gateEntries.length} gate entries, ${built.receipts.length} receipts, ${built.stockLedgerEntries.length} ledger entries; ${built.issues.length} issue(s) noted`);
  const metas = tableMetas(DELEGATE);
  const state = await stateOf(db, built, metas, since, SOURCE_UTC_OFFSET_MINUTES);
  const plan = planTopup(built, metas, state);
  const report = reportOf(plan, built, name, sha, since);

  // Possible double entries: a PO the old site made since, with the supplier, date and grand total of a PO made here.
  const newPos = plan.get("orders")!.add;
  if (newPos.length) {
    const here = await db.query(`SELECT number, supplier_id, transaction_date::text AS d, grand_total::text AS g FROM purchase_orders WHERE legacy IS NULL`, []);
    const twins = newPos.filter((p) => here.some((h) => h.supplier_id === p.supplierId && String(h.d).slice(0, 10) === (p.transactionDate as Date)?.toISOString().slice(0, 10) && Number(h.g) === Number(String(p.grandTotal))));
    report.push("", `## Possible double entries (${twins.length})`, "", ...twins.map((p) => `- ${p.number}: a PO made here has its supplier, date and grand total`));
  }

  const dir = resolve(valueOf("--report-dir") ?? "data/reports");
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
  const path = join(dir, `topup-${apply ? "applied" : "dry-run"}-${stamp}.md`);
  writeFileSync(path, report.join("\n") + "\n", "utf8");
  console.log(report.join("\n"));
  console.log(`\nReport: ${path}`);

  if (apply) {
    const statements: Statement[] = [
      ...topupStatements(plan, metas),
      topupCheck(plan, metas),
      {
        query: `INSERT INTO purchase_import_runs (id, source_file, source_sha256, status, started_at, finished_at, counts, report)
                VALUES ($1, $2, $3, 'topup', now(), now(), $4::jsonb, $5::jsonb)`,
        params: [`topup-${stamp}`, name, sha, JSON.stringify(countsOf(plan)), JSON.stringify({ source: "excel top-up", conflicts: [...plan.values()].flatMap((k) => k.conflicts) })],
      },
    ];
    console.log(`\nApplying: ${statements.length} statements in one transaction…`);
    const results = await db.transaction(statements);
    console.log(`Check: ${JSON.stringify(results[results.length - 2])}`);
    console.log("✓ Top-up committed.");
  }
  await prisma?.$disconnect();
}

function countsOf(plan: Plan) {
  return Object.fromEntries([...plan].map(([k, p]) => [k, { add: p.add.length, update: p.update.length, remove: p.remove.length, same: p.same, conflicts: p.conflicts.length, skipped: p.skipped }]));
}

function reportOf(plan: Plan, built: ReturnType<typeof build>, name: string, sha: string, since: Date): string[] {
  const rows = [...plan].filter(([, p]) => p.add.length || p.update.length || p.remove.length || p.conflicts.length || p.skipped);
  const conflicts = [...plan.values()].flatMap((p) => p.conflicts);
  const newPos = plan.get("orders")!.add.map((p) => String(p.number)).sort();
  return [
    `# Top-up from ${name}`, "", `SHA-256 ${sha} · last import ${since.toISOString()}`, "",
    "| table | add | update | remove | same | conflict | skipped |", "|---|---:|---:|---:|---:|---:|---:|",
    ...rows.map(([k, p]) => `| ${k} | ${p.add.length} | ${p.update.length} | ${p.remove.length} | ${p.same} | ${p.conflicts.length} | ${p.skipped} |`),
    "", "Every table not listed: all its rows the same (nothing to add, update or remove).",
    "", `## New POs (${newPos.length})`, "", ...newPos.map((n) => `- ${n}`),
    "", `## Updated POs (${plan.get("orders")!.update.length})`, "", ...plan.get("orders")!.update.map((p) => `- ${p.number}`),
    "", `## Conflicts (${conflicts.length}) — not written; for the owner`, "", ...conflicts.map((c) => `- ${c.key} ${c.name}: ${c.why}`),
    "", `## Export issues (${built.issues.length})`, "", ...built.issues.slice(0, 200).map((i) => `- ${i}`),
  ];
}

main().catch((e) => {
  console.error(`\n✗ ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
});
