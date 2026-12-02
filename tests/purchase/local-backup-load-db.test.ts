// LOCAL TOOL, NOT A CHECK: loads the old site's backup (erpnext_backup_test, schema erpnext_legacy: its tables as
// ERPNext had them) into a local database holding this module's schema, with the module's own importer (migrate/
// build.ts + load.ts), so tests/purchase/buying-reports-db.test.ts can compare the Buying reports with the old ones
// (the final Buying audit, 30-11-2026; docs/purchase/16 §12).
//
// DESTRUCTIVE: loadAll empties every purchase_* table of the target first. A LOCAL database of its own only:
//   createdb buying_reports && npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script \
//     | psql -q -d buying_reports
//   PURCHASE_BACKUP_LOAD_DB_URL=postgresql://localhost:5432/buying_reports ERPNEXT_BACKUP_DB_URL=postgresql://localhost:5432/erpnext_backup_test \
//     npx vitest run --config vitest.purchase.config.ts tests/purchase/local-backup-load-db.test.ts      (about 5 minutes)
// Skipped without both variables, and for any host that is not this machine.
import { PrismaClient } from "@prisma/client";
import { it } from "vitest";
import { build, SOURCE_TABLES } from "@/lib/purchase/migrate/build";
import type { DumpTable, Row } from "@/lib/purchase/migrate/dump";
import { loadAll } from "@/lib/purchase/migrate/load";
import { localDatabaseRefusal } from "@/lib/purchase/migrate/target";

const DST = process.env.PURCHASE_BACKUP_LOAD_DB_URL?.trim() ?? "";
const SRC = process.env.ERPNEXT_BACKUP_DB_URL?.trim() ?? "";
const skip = !DST || !SRC || localDatabaseRefusal(DST, "backup-load") !== null || localDatabaseRefusal(SRC, "backup-load") !== null;

it.skipIf(skip)("loads the old site's backup into the module's tables", async () => {
  const src = new PrismaClient({ datasources: { db: { url: SRC } } });
  const dst = new PrismaClient({ datasources: { db: { url: DST } } });
  try {
    const tables = new Map<string, DumpTable>();
    for (const spec of SOURCE_TABLES) {
      const cols = await src.$queryRawUnsafe<{ column_name: string; data_type: string }[]>(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'erpnext_legacy' AND table_name = $1 ORDER BY ordinal_position`, spec.table);
      if (!cols.length) {
        tables.set(spec.table, { columns: [], rows: [], scanned: 0 });
        continue;
      }
      // Every value as the backup's text (what the dump reader gives the builders).
      const pairs = cols.map((c) => `'${c.column_name.replace(/'/g, "''")}', "${c.column_name.replace(/"/g, '""')}"::text`);
      const objects: string[] = [];
      for (let i = 0; i < pairs.length; i += 50) objects.push(`jsonb_build_object(${pairs.slice(i, i + 50).join(", ")})`);
      const raw = await src.$queryRawUnsafe<{ j: Row }[]>(`SELECT (${objects.join(" || ")}) AS j FROM erpnext_legacy."${spec.table.replace(/"/g, '""')}"`);
      const rows = raw.map((r) => r.j);
      tables.set(spec.table, { columns: cols.map((c) => ({ name: c.column_name, type: c.data_type })), rows: spec.where ? rows.filter(spec.where) : rows, scanned: rows.length });
    }
    const built = build(tables);
    await loadAll(dst, built, () => undefined);
  } finally {
    await src.$disconnect();
    await dst.$disconnect();
  }
}, 900_000);
