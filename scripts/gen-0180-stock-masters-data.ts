// Writes scripts/0180-purchase-stock-settings-masters.sql from the old site's final backup (30-11-2026,
// Postgres database erpnext_backup_test, schema erpnext_legacy): the records of Stock › Settings that the
// importer never loaded — Brand (with its Item Defaults), UOM Conversion Factor, UOM Category, Warehouse
// Type, and the two settings forms, Stock Settings and Item Variant Settings (with its Variant Fields) —
// as rows of purchase_documents, each the old row in the backup's own text form (what doc/doc-save.ts and
// the importer store: datetimes "2024-03-23 13:25:11.919133", decimals with 9 places, numbers as text).
//
//   npx tsx scripts/gen-0180-stock-masters-data.ts
//
// Reads only (psql). The script it writes is idempotent and is NOT run by this lane.

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { importId } from "../src/lib/purchase/migrate/convert";

const DB = process.env.ERPNEXT_PG_DB ?? "erpnext_backup_test";
type Row = Record<string, string | null>;

function q<T = Row>(sql: string): T[] {
  const out = execFileSync("psql", ["-d", DB, "-Atq", "-c", `set search_path=erpnext_legacy; select coalesce(json_agg(t), '[]') from (${sql}) t`], { encoding: "utf8", maxBuffer: 64 << 20 });
  return JSON.parse(out.trim() || "[]") as T[];
}
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** Every column of a backup table, in text as the MariaDB backup wrote it. */
function textRows(table: string, where = "TRUE", order = "name"): Row[] {
  const cols = q<{ column_name: string; data_type: string }>(
    `select column_name, data_type from information_schema.columns where table_schema = 'erpnext_legacy' and table_name = ${lit(table)} order by ordinal_position`,
  );
  const expr = cols.map(({ column_name: c, data_type: t }) => {
    const col = `"${c}"`;
    if (t.startsWith("timestamp")) return `to_char(${col}, 'YYYY-MM-DD HH24:MI:SS.US') AS ${col}`;
    if (t === "date") return `to_char(${col}, 'YYYY-MM-DD') AS ${col}`;
    if (t === "numeric") return `CASE WHEN ${col} IS NULL THEN NULL ELSE to_char(${col}, 'FM999999999990.000000000') END AS ${col}`;
    return `${col}::text AS ${col}`;
  });
  return q(`select ${expr.join(", ")} from "${table}" where ${where} order by ${order}`);
}

/** A single DocType's values (tabSingles), as its one row; its creation (blank in Singles) is its last change. */
function single(doctype: string): Row {
  const out: Row = { name: doctype, doctype };
  for (const r of q<{ field: string; value: string | null }>(`select field, value from "tabSingles" where doctype = ${lit(doctype)} order by field`)) out[r.field] = r.value;
  if (!out.creation) out.creation = out.modified ?? null;
  return out;
}

interface Rec {
  doctype: string;
  name: string;
  legacy: Record<string, unknown>;
}

const recs: Rec[] = [];
for (const b of textRows("tabBrand")) {
  const defaults = textRows("tabItem Default", `parenttype = 'Brand' and parent = ${lit(b.name!)}`, "idx");
  recs.push({ doctype: "Brand", name: b.name!, legacy: { ...b, brand_defaults: defaults } });
}
for (const r of textRows("tabUOM Category")) recs.push({ doctype: "UOM Category", name: r.name!, legacy: r });
for (const r of textRows("tabUOM Conversion Factor")) recs.push({ doctype: "UOM Conversion Factor", name: r.name!, legacy: r });
for (const r of textRows("tabWarehouse Type")) recs.push({ doctype: "Warehouse Type", name: r.name!, legacy: r });
recs.push({ doctype: "Stock Settings", name: "Stock Settings", legacy: single("Stock Settings") });
recs.push({
  doctype: "Item Variant Settings",
  name: "Item Variant Settings",
  legacy: { ...single("Item Variant Settings"), fields: textRows("tabVariant Field", `parent = 'Item Variant Settings'`, "idx") },
});

/** The old site's IST stamp as UTC, for created_at / updated_at. */
const utc = (v: unknown) => {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(\.\d+)?/.exec(String(v ?? ""));
  return m ? new Date(`${m[1]}T${m[2]}${(m[3] ?? "").slice(0, 4)}+05:30`).toISOString().replace("T", " ").replace("Z", "") : null;
};

const counts = new Map<string, number>();
for (const r of recs) counts.set(r.doctype, (counts.get(r.doctype) ?? 0) + 1);
const values = recs.map((r) => {
  const id = importId("pdoc", `${r.doctype}\u0000${r.name}`);
  const created = utc(r.legacy.creation) ?? utc(r.legacy.modified);
  const modified = utc(r.legacy.modified) ?? created;
  const stamp = (v: string | null) => (v ? `${lit(v)}::timestamp` : "now()");
  return `  (${lit(id)}, ${lit(r.doctype)}, ${lit(r.name)}, ${lit(JSON.stringify(r.legacy))}::jsonb, ${stamp(created)}, ${stamp(modified)}, ${r.legacy.owner ? lit(String(r.legacy.owner)) : "NULL"}, ${r.legacy.modified_by ? lit(String(r.legacy.modified_by)) : "NULL"})`;
});

const summary = [...counts].map(([d, n]) => `${d} ${n}`).join(", ");
const sql = `-- 0180 — Stock › Settings: the old site's records the importer never loaded (lane audit-stock-masters, 30 Nov 2026;
-- docs/purchase/16-final-audit-stock-masters.md). GENERATED by scripts/gen-0180-stock-masters-data.ts from the
-- old site's final backup of 30 Nov 2026 (database erpnext_backup_test, schema erpnext_legacy): do not edit by hand.
--
-- WHAT. Data only, no DDL: ${recs.length} rows into purchase_documents (${summary}), each the old record
-- whole in \`legacy\` (child rows inside it: Brand's brand_defaults, Item Variant Settings' fields), as the generic
-- Stock screens keep a record (doc/screens.ts, doc/doc-save.ts). The two settings are single DocTypes: one row each,
-- named by the DocType. The ids are importId('pdoc', doctype + NUL + name), so a second generation gives the same ids.
--
-- ORDER. Any time after 0167 (purchase_documents). The code reads these rows when present and shows an empty list
-- or "not loaded" without them, so it may deploy before or after.
--
-- NOTE ON THE RELOAD GUARD. migrate/load.ts counts every row of purchase_documents as work done here (the importer
-- never loads that table), so after this script a reload of the old site's backup is refused unless --force — as it
-- already is on production, where the team works in the module.
--
-- Applied with:
--   npx prisma db execute --schema prisma/schema.prisma --file scripts/0180-purchase-stock-settings-masters.sql
--
-- IDEMPOTENT. A record already here (same doctype and name) is left as it is, edits included; a second run inserts
-- nothing and logs nothing. One transaction.
--
-- COUNTER. UOM Conversion Factor is named MAT-UOM-CNV-.#####: purchase_naming_series' MAT-UOM-CNV- is raised to the
-- highest number in use (never lowered), so the next one made here follows the old ones.
--
-- REFUSES, changing nothing, when action_log, purchase_documents or purchase_naming_series is missing.
--
-- UNDO (by hand, only before anyone edited one of these records here):
--   DELETE FROM purchase_documents WHERE id IN (SELECT jsonb_array_elements_text(payload->'ids') FROM action_log
--     WHERE payload->>'action' = '0180-purchase-stock-settings-masters');
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('action_log') IS NULL THEN
    RAISE EXCEPTION '0180 refused: table action_log missing. Nothing was changed.';
  END IF;
  IF to_regclass('purchase_documents') IS NULL THEN
    RAISE EXCEPTION '0180 refused: table purchase_documents missing (0167 first). Nothing was changed.';
  END IF;
  IF to_regclass('purchase_naming_series') IS NULL THEN
    RAISE EXCEPTION '0180 refused: table purchase_naming_series missing (0159 first). Nothing was changed.';
  END IF;
END $$;

WITH src (id, doctype, erpnext_name, legacy, created_at, updated_at, created_by, updated_by) AS (VALUES
${values.join(",\n")}
), ins AS (
  INSERT INTO purchase_documents (id, doctype, erpnext_name, doc_status, legacy, created_at, updated_at, created_by, updated_by)
  SELECT id, doctype, erpnext_name, 0, legacy, created_at, updated_at, created_by, updated_by FROM src
  ON CONFLICT (doctype, erpnext_name) DO NOTHING
  RETURNING id, doctype
)
INSERT INTO action_log (id, actor, kind, model, summary, payload)
SELECT gen_random_uuid()::text, 'data load (scripts/0180)', 'create', 'PurchaseDocument',
       format('Procurement ERP: the old site''s Stock Settings records loaded (scripts/0180): %s.',
              string_agg(doctype || ' ' || n, ', ' ORDER BY doctype)),
       jsonb_build_object('action', '0180-purchase-stock-settings-masters',
                          'ids', (SELECT jsonb_agg(id ORDER BY id) FROM ins))
FROM (SELECT doctype, count(*) AS n FROM ins GROUP BY doctype) c
HAVING count(*) > 0;

INSERT INTO purchase_naming_series (prefix, current)
SELECT 'MAT-UOM-CNV-', max(substring(erpnext_name FROM '^MAT-UOM-CNV-([0-9]+)$')::int)
FROM purchase_documents WHERE doctype = 'UOM Conversion Factor' AND erpnext_name ~ '^MAT-UOM-CNV-[0-9]+$'
HAVING count(*) > 0
ON CONFLICT (prefix) DO UPDATE SET current = GREATEST(purchase_naming_series.current, EXCLUDED.current);

COMMIT;
`;
writeFileSync(join(process.cwd(), "scripts/0180-purchase-stock-settings-masters.sql"), sql);
console.log(`0180: ${recs.length} rows (${summary})`);
