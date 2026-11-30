// Renames existing documents to the financial year of their own date (owner, 30-11-2026: "all FY
// accordingly (in all previous records also)"): only the year part of the number changes, the running
// number stays — PUR-ORD/25-26/02562 dated 24-11-2026 becomes PUR-ORD/26-27/02562 — for every series that
// carries a financial year (financial-year.ts). Calendar-year series (MAT-MR-2026-…) are not touched.
//
// Every place the old name is held is renamed in the same transaction: each table's own name columns, every
// text column whose whole value is a renamed name (links: a receipt's PO, a gate entry's receipt, a ledger
// entry's voucher, a timeline's document…), the old rows kept in `legacy` (each value that is a renamed name,
// in the record and its child rows), and the naming series counters (a renamed year's count is at least its
// highest number). Run it again after any new import of the old site's backup (the old site keeps the old
// names). Without --apply it only reports.
//
//   npx tsx --conditions=react-server scripts/fy-rename.ts            (report)
//   npx tsx --conditions=react-server scripts/fy-rename.ts --apply    (rename)
import { Prisma } from "@prisma/client";
import { fyStartOf, hasFinancialYear, seriesInFy } from "../src/lib/purchase/financial-year";
import { db } from "../src/lib/purchase/server/db";

const APPLY = process.argv.includes("--apply");

/** The document tables, their name column and the date their financial year is read from. */
const DOCS = [
  { table: "purchase_orders", name: "number", dates: ["transaction_date"] },
  { table: "purchase_receipts", name: "number", dates: ["posting_date"] },
  { table: "purchase_gate_entries", name: "number", dates: ["gate_entry_date"] },
  { table: "purchase_stock_entries", name: "number", dates: ["posting_date"] },
  { table: "purchase_delivery_notes", name: "number", dates: ["posting_date"] },
  { table: "purchase_landed_cost_vouchers", name: "number", dates: ["posting_date"] },
  { table: "purchase_stock_reconciliations", name: "number", dates: ["posting_date"] },
  { table: "purchase_packing_slips", name: "number", dates: [] },
  { table: "purchase_quality_inspections", name: "number", dates: ["report_date"] },
  { table: "purchase_material_requests", name: "number", dates: ["transaction_date"] },
] as const;

type Rename = { table: string; from: string; to: string };

/** A financial-year document number inside text (PUR-ORD/25-26/02562, PR/25-26/MM-03461, GE-25-26-01024, …-1): the stored rows that hold one are the only ones read again. */
const NAME_PATTERN = "'([A-Z]+(?:-[A-Z]+)*[/-][0-9]{2}-[0-9]{2}[/-](?:[A-Z]+-)?[0-9]+(?:-[0-9]+)?)'";

async function columns(table: string): Promise<Set<string>> {
  const rows = await db.$queryRaw<{ c: string }[]>`SELECT column_name AS c FROM information_schema.columns WHERE table_name = ${table}`;
  return new Set(rows.map((r) => r.c));
}

/** Each document whose number's year is not its date's. */
async function plan(): Promise<Rename[]> {
  const out: Rename[] = [];
  for (const d of DOCS) {
    const cols = await columns(d.table);
    if (!cols.size) continue;
    const date = d.dates.find((c) => cols.has(c));
    const when = date ? Prisma.sql`COALESCE(${Prisma.raw(`"${date}"`)}::date, (legacy->>'creation')::date, created_at::date)` : Prisma.sql`COALESCE((legacy->>'creation')::date, created_at::date)`;
    const rows = await db.$queryRaw<{ name: string; day: Date | null }[]>`SELECT ${Prisma.raw(`"${d.name}"`)} AS name, ${when} AS day FROM ${Prisma.raw(`"${d.table}"`)}`;
    for (const r of rows) {
      if (!r.day || !hasFinancialYear(r.name)) continue;
      const to = seriesInFy(r.name, fyStartOf(r.day.toISOString().slice(0, 10)));
      if (to !== r.name) out.push({ table: d.table, from: r.name, to });
    }
  }
  return out;
}

async function main() {
  const renames = await plan();
  const bySeries = new Map<string, number>();
  for (const r of renames) {
    const key = `${r.table}: ${r.from.replace(/\d+(-\d+)?$/, "…")} → ${r.to.replace(/\d+(-\d+)?$/, "…")}`;
    bySeries.set(key, (bySeries.get(key) ?? 0) + 1);
  }
  console.log(`${renames.length} documents to rename:`);
  for (const [k, n] of [...bySeries].sort()) console.log(`  ${n.toString().padStart(6)}  ${k}`);
  for (const r of renames.slice(0, 5)) console.log(`  e.g. ${r.from} → ${r.to}`);
  if (new Set(renames.map((r) => r.to)).size !== renames.length) throw new Error("Two documents would take the same new name.");
  // A new name another document already has, and keeps: the old site counted each year's series afresh
  // when it switched (April 2025), so a few records near the switch cannot take their year's name. They
  // keep their old names (owner, 30-11-2026); checked again until nothing clashes.
  const kept: Rename[] = [];
  for (let round = 0; round < 10; round++) {
    const moving = new Set(renames.map((r) => r.table + "|" + r.from));
    const found: Rename[] = [];
    for (const d of DOCS) {
      const mine = renames.filter((r) => r.table === d.table);
      if (!mine.length) continue;
      const rows = await db.$queryRaw<{ name: string }[]>`SELECT ${Prisma.raw(`"${d.name}"`)} AS name FROM ${Prisma.raw(`"${d.table}"`)} WHERE ${Prisma.raw(`"${d.name}"`)} = ANY(${mine.map((r) => r.to)}::text[])`;
      const staying = new Set(rows.map((r) => r.name).filter((n) => !moving.has(d.table + "|" + n)));
      found.push(...mine.filter((r) => staying.has(r.to)));
    }
    if (!found.length) break;
    for (const r of found) renames.splice(renames.indexOf(r), 1);
    kept.push(...found);
  }
  if (kept.length) {
    console.log(`${kept.length} keep their names (their year's name is another document's):`);
    console.log("  " + kept.map((r) => r.from).sort().join(", "));
  }
  console.log(`${renames.length} will be renamed.`);
  if (!APPLY) {
    console.log("Report only. Run with --apply to rename.");
    await db.$disconnect();
    return;
  }

  const textColumns = await db.$queryRaw<{ t: string; c: string }[]>`
    SELECT c.table_name AS t, c.column_name AS c FROM information_schema.columns c
    JOIN information_schema.tables x ON x.table_name = c.table_name AND x.table_schema = c.table_schema AND x.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'public' AND c.table_name LIKE 'purchase\\_%' AND c.data_type IN ('text', 'character varying')`;
  const jsonColumns = await db.$queryRaw<{ t: string; c: string }[]>`
    SELECT c.table_name AS t, c.column_name AS c FROM information_schema.columns c
    JOIN information_schema.tables x ON x.table_name = c.table_name AND x.table_schema = c.table_schema AND x.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'public' AND c.table_name LIKE 'purchase\\_%' AND c.data_type = 'jsonb' AND c.column_name IN ('legacy', 'data')`;

  await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`CREATE TEMP TABLE fy_rename (old text PRIMARY KEY, new text NOT NULL) ON COMMIT DROP`;
      for (let i = 0; i < renames.length; i += 1000) {
        const chunk = renames.slice(i, i + 1000);
        await tx.$executeRaw`INSERT INTO fy_rename (old, new) SELECT * FROM unnest(${chunk.map((r) => r.from)}::text[], ${chunk.map((r) => r.to)}::text[])`;
      }
      let cells = 0;
      // Every text column whose whole value is a renamed name.
      for (const { t, c } of textColumns) {
        // In two steps (through "~<new>"): a record may take a name another is giving up in the same pass.
        const n = await tx.$executeRawUnsafe(`UPDATE "${t}" x SET "${c}" = '~' || m.new FROM fy_rename m WHERE x."${c}" = m.old`);
        if (n) await tx.$executeRawUnsafe(`UPDATE "${t}" SET "${c}" = substr("${c}", 2) WHERE "${c}" LIKE '~%' AND substr("${c}", 2) IN (SELECT new FROM fy_rename)`);
        if (n) console.log(`  ${t}.${c}: ${n}`);
        cells += n;
      }
      // Every value in the kept old rows (and their child rows) that is a renamed name.
      await tx.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION pg_temp.fy_rename_json(j jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
          SELECT CASE jsonb_typeof(j)
            WHEN 'object' THEN (SELECT COALESCE(jsonb_object_agg(k, pg_temp.fy_rename_json(v)), '{}'::jsonb) FROM jsonb_each(j) AS e(k, v))
            WHEN 'array' THEN (SELECT COALESCE(jsonb_agg(pg_temp.fy_rename_json(v) ORDER BY i), '[]'::jsonb) FROM jsonb_array_elements(j) WITH ORDINALITY AS a(v, i))
            WHEN 'string' THEN COALESCE((SELECT to_jsonb(m.new) FROM fy_rename m WHERE m.old = j #>> '{}'), j)
            ELSE j END
        $$`);
      for (const { t, c } of jsonColumns) {
        const n = await tx.$executeRawUnsafe(`
          UPDATE "${t}" x SET "${c}" = pg_temp.fy_rename_json(x."${c}")
          WHERE x."${c}" IS NOT NULL AND x."${c}"::text ~ '[0-9]{2}-[0-9]{2}'
            AND EXISTS (SELECT 1 FROM regexp_matches(x."${c}"::text, ${NAME_PATTERN}, 'g') r JOIN fy_rename m ON m.old = r[1])`);
        if (n) console.log(`  ${t}.${c} (old rows): ${n}`);
      }
      // A renamed year's count: at least its highest number.
      const prefixes = new Map<string, number>();
      for (const r of renames) {
        // The count is the last run of five or more digits; an amendment adds "-1" after it.
        const m = /^(.*\D)(\d{5,})(-\d{1,2})?$/.exec(r.to);
        if (!m) continue;
        prefixes.set(m[1], Math.max(prefixes.get(m[1]) ?? 0, Number(m[2])));
      }
      for (const [prefix, top] of prefixes) {
        await tx.$executeRaw`
          INSERT INTO purchase_naming_series (prefix, current) VALUES (${prefix}, ${top})
          ON CONFLICT (prefix) DO UPDATE SET current = GREATEST(purchase_naming_series.current, ${top})`;
      }
      // Each rename remembered (the search finds a document by its old number; the checks map names back).
      const ids = await tx.$queryRawUnsafe<{ t: string; id: string; name: string }[]>(
        DOCS.map((d) => `SELECT '${d.table}' AS t, id, "${d.name}" AS name FROM "${d.table}" WHERE "${d.name}" IN (SELECT new FROM fy_rename)`).join(" UNION ALL "),
      );
      const byNew = new Map(renames.map((r) => [r.table + "|" + r.to, r.from]));
      const rows = ids.filter((x) => byNew.has(x.t + "|" + x.name)).map((x) => ({ tableName: x.t, recordId: x.id, oldName: byNew.get(x.t + "|" + x.name)!, newName: x.name }));
      for (let i = 0; i < rows.length; i += 1000) await tx.purchaseDocumentRename.createMany({ data: rows.slice(i, i + 1000), skipDuplicates: true });
      console.log(`${cells} linked values renamed; counters: ${[...prefixes].map(([p, n]) => `${p}${n}`).join(", ")}`);
    },
    { timeout: 1_800_000, maxWait: 60_000 },
  );
  console.log("Renamed.");
  await db.$disconnect();
}

void main();
