// Excel import, 25 Nov 2026: load the old ERPNext site's Excel export (Index sheet + one sheet per
// doctype) instead of its MariaDB backup — src/lib/purchase/migrate/run-xlsx.ts, which keeps the
// change history, files, letter head, numbering counters and users the export cannot bring.
//
//   python3 -I scripts/xlsx-to-jsonl.py <export.xlsx> <sheets-dir>     # once: the sheets as JSON lines
//   npm run purchase:import:xlsx -- --xlsx <export.xlsx> --sheets <sheets-dir> --dry-run
//   npm run purchase:import:xlsx -- --xlsx <export.xlsx> --sheets <sheets-dir> --target <host>
//
// The same reload guard and the same --target rule as import-erpnext.ts (lib/purchase/migrate/target.ts).
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { runImportXlsx } from "@/lib/purchase/migrate/run-xlsx";
import { databaseLabel, importTargetRefusal, prismaDatabaseUrl } from "@/lib/purchase/migrate/target";

const args = process.argv.slice(2);
const valueOf = (flag: string) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const root = process.cwd();
const read = (file: string) => {
  const p = join(root, file);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
const xlsx = valueOf("--xlsx");
const sheets = valueOf("--sheets");
if (!xlsx || !sheets) {
  console.error("Usage: --xlsx <export.xlsx> --sheets <dir written by scripts/xlsx-to-jsonl.py> [--dry-run] [--force] [--target <host>]");
  process.exit(1);
}
const url = prismaDatabaseUrl(process.env, read);
const dryRun = args.includes("--dry-run");
console.log(`Database: ${databaseLabel(url)}${dryRun ? " (dry run: not touched)" : ""}`);
if (!dryRun) {
  const refusal = importTargetRefusal(url, valueOf("--target"));
  if (refusal) {
    console.error(`\n✗ ${refusal}`);
    process.exit(1);
  }
}
const db = new PrismaClient(url ? { datasources: { db: { url } } } : undefined);
runImportXlsx(db, {
  xlsxPath: resolve(xlsx),
  sheetsDir: resolve(sheets),
  reportDir: resolve(valueOf("--report-dir") ?? "data/reports"),
  dryRun,
  force: args.includes("--force"),
  log: (m) => console.log(m),
})
  .then((r) => {
    console.log(`\n${r.ok ? "✓" : "⚠"} ${r.reportPath}`);
    process.exitCode = r.ok ? 0 : 2;
  })
  .catch((e) => {
    console.error(`\n✗ ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
