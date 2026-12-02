// TOP-UP FROM THE OLD SITE'S EXCEL EXPORT (30 Nov 2026; the old site's last day). The module is in use since the
// Excel load of 25 Nov 2026, so the reload guard (load.ts) rightly refuses a full reload. A top-up adds what the
// old site made since, and brings across what it changed, without emptying anything:
//
//   * a record whose id is not in the database is ADDED (every id is importId(kind, the old document's name),
//     so a record is never duplicated) — unless another record already holds its name or code (a unique
//     column), which is a CONFLICT;
//   * a record that is there is UPDATED only when the old site changed it (its version — the `modified` kept in
//     `legacy`, else its updated_at — differs from the stored one) AND nobody touched it here since the last
//     import (its updated_at, or the `modified` a save here stamps into legacy, is after that import). Changed on
//     both sides: a CONFLICT, listed for the owner, never overwritten. Unchanged: SAME, skipped;
//   * a child row (a PO's items, a receipt's rows…) follows its parent: added with a new parent, brought in line
//     with an updated parent (its rows the export no longer has are removed — only rows the import wrote, never a
//     row made here), left alone with a parent that is the same or in conflict;
//   * the module's own work is kept: timeline events, attachments, files, likes and users are only ever ADDED
//     where missing (INSERT_ONLY), the numbering counters are only ever raised (NUMBERED, as run-xlsx.ts), and a
//     PO's letter head stays linked.
//
// The plan is pure (planTopup, on the built export and the database's state as stateOf reads it), so the
// decisions are unit-tested (tests/purchase/topup.test.ts); topupStatements turns it into the SQL of ONE
// transaction, whose last statement refuses (rolling it all back) unless every added id is there exactly once.
// Runner: scripts/purchase/topup-xlsx.ts (dry run by default).
import { Prisma } from "@prisma/client";
import { INSERT_ORDER, type Built } from "./build";

export type Key = (typeof INSERT_ORDER)[number];
type Rec = Record<string, unknown>;

/** Only ever added where missing: the module's own work lives in these too (load.ts's KEEP, run-xlsx.ts's RESTORE). */
export const INSERT_ONLY: ReadonlySet<Key> = new Set<Key>(["users", "letterHeads", "orderEvents", "docEvents", "attachments", "likes"]);
/** Never written by a top-up: the counters are raised by COUNTER_SQL instead. */
export const NOT_TOPPED_UP: ReadonlySet<Key> = new Set<Key>(["namingSeries"]);
/** Columns an update never writes: what the ERP links after a load (the PO's letter head, run-xlsx.ts RESTORE). */
const KEEP_COLUMNS: ReadonlySet<string> = new Set(["letter_head_id"]);

/** Documents whose numbers come from purchase_naming_series (run-xlsx.ts NUMBERED). */
const NUMBERED = [
  "purchase_orders", "purchase_gate_entries", "purchase_receipts", "purchase_material_requests", "purchase_stock_entries",
  "purchase_stock_reconciliations", "purchase_quality_inspections", "purchase_delivery_notes", "purchase_packing_slips",
  "purchase_landed_cost_vouchers",
] as const;

/** Each counter at least the highest number its documents use (run-xlsx.ts RESTORE's last statement). */
export const COUNTER_SQL = `INSERT INTO purchase_naming_series (prefix, current)
   SELECT prefix, max(n)::int FROM (
     ${NUMBERED.map((t) => `SELECT substring(number from '^(.*?)[0-9]+$') AS prefix, substring(number from '([0-9]+)$')::bigint AS n
       FROM ${t} WHERE number ~ '[0-9]$' AND number !~ '[0-9]+-[0-9]{1,2}$'`).join("\n     UNION ALL ")}
   ) s WHERE prefix IS NOT NULL AND prefix <> '' GROUP BY prefix
   ON CONFLICT (prefix) DO UPDATE SET current = GREATEST(purchase_naming_series.current, EXCLUDED.current)`;

/** A new PO's letter head, by the name the old site gave it (run-xlsx.ts RESTORE). */
const LETTER_HEAD_SQL = `UPDATE purchase_orders o SET letter_head_id = l.id FROM purchase_letter_heads l
     WHERE o.letter_head_id IS NULL AND l.code = o.legacy->>'letter_head'`;

/** How one Built list is stored, from the schema itself. */
export interface TableMeta {
  key: Key;
  table: string;
  /** Primary key column, and its field. */
  pk: { field: string; column: string };
  /** field → column, every scalar and enum field. */
  columns: Record<string, string>;
  /** The `legacy` json column, if any. */
  legacy: string | null;
  /** The @updatedAt column, if any. */
  updatedAt: string | null;
  /** Unique column sets other than the primary key (each a list of fields). */
  uniques: string[][];
  /** The parent this row is a child of (a Cascade relation to another Built list): its key and the field holding its id. */
  parent: { key: Key; field: string } | null;
  /** Enum fields: each value's name → the value stored (an enum value's @map). */
  enums: Record<string, Record<string, string>>;
}

const DELEGATE_MODEL: Record<string, string> = {};

/** The tables of the Built lists, read from Prisma's datamodel (the delegate names are load.ts's). */
export function tableMetas(delegates: Record<Key, string>): Map<Key, TableMeta> {
  const models = Prisma.dmmf.datamodel.models;
  const keyOfModel = new Map<string, Key>();
  for (const [key, delegate] of Object.entries(delegates) as [Key, string][]) {
    const model = delegate[0].toUpperCase() + delegate.slice(1);
    DELEGATE_MODEL[key] = model;
    keyOfModel.set(model, key);
  }
  const out = new Map<Key, TableMeta>();
  for (const key of INSERT_ORDER) {
    const m = models.find((x) => x.name === DELEGATE_MODEL[key]);
    if (!m) throw new Error(`top-up: no model for ${key}`);
    const scalars = m.fields.filter((f) => f.kind === "scalar" || f.kind === "enum");
    const columns = Object.fromEntries(scalars.map((f) => [f.name, f.dbName ?? f.name]));
    const id = m.fields.find((f) => f.isId) ?? (m.primaryKey ? m.fields.find((f) => f.name === m.primaryKey!.fields[0]) : undefined);
    if (!id) throw new Error(`top-up: ${m.name} has no single primary key`);
    const legacy = scalars.find((f) => f.name === "legacy" && f.type === "Json");
    const enums = Object.fromEntries(
      scalars.filter((f) => f.kind === "enum").map((f) => {
        const e = Prisma.dmmf.datamodel.enums.find((x) => x.name === f.type)!;
        return [f.name, Object.fromEntries(e.values.map((v) => [v.name, v.dbName ?? v.name]))];
      }),
    );
    const upd = scalars.find((f) => f.isUpdatedAt);
    const parentRel = m.fields.find(
      (f) => f.kind === "object" && f.relationOnDelete === "Cascade" && (f.relationFromFields?.length ?? 0) === 1 && keyOfModel.has(f.type),
    );
    out.set(key, {
      key,
      table: m.dbName ?? m.name,
      pk: { field: id.name, column: id.dbName ?? id.name },
      columns,
      legacy: legacy ? (legacy.dbName ?? legacy.name) : null,
      updatedAt: upd ? (upd.dbName ?? upd.name) : null,
      uniques: [...scalars.filter((f) => f.isUnique && !f.isId).map((f) => [f.name]), ...m.uniqueFields.map((u) => [...u])],
      parent: parentRel ? { key: keyOfModel.get(parentRel.type)!, field: parentRel.relationFromFields![0] } : null,
      enums,
    });
  }
  return out;
}

/** A row's version as the old site left it: legacy.modified, else its updatedAt (ms, as text). null: none. */
export function versionOf(row: Rec): string | null {
  const legacy = row.legacy as Rec | null | undefined;
  if (legacy && typeof legacy === "object" && typeof legacy.modified === "string") return legacy.modified;
  const u = row.updatedAt;
  if (u instanceof Date) return String(u.getTime());
  return null;
}

/** What the database holds of one table's ids (stateQueries reads it). */
export interface RowState {
  /** The stored version, read the way versionOf reads a built row. */
  version: string | null;
  /** Saved here after the last import. */
  touched: boolean;
  /** Written by an import (has legacy, or the table has none): only such a child row is ever removed. */
  imported: boolean;
  /** For a child table: its parent's id. */
  parentId?: string | null;
}
export interface DbState {
  /** Per key: pk → state, for every pk the export has, and for every stored child of a parent the export has. */
  rows: Map<Key, Map<string, RowState>>;
  /** Per key: unique values (joined by \u0000, "field=value|…") the database holds under ANOTHER pk. */
  taken: Map<Key, Map<string, string>>;
}

export interface Conflict { key: Key; id: string; name: string; why: string }
export interface KeyPlan {
  add: Rec[];
  update: Rec[];
  /** Child rows removed with an updated parent (pks). */
  remove: string[];
  same: number;
  conflicts: Conflict[];
  /** Rows not added because their parent is in conflict or was left alone (no version to compare). */
  skipped: number;
}
export type Plan = Map<Key, KeyPlan>;

const nameOf = (row: Rec, meta: TableMeta) =>
  String(row.number ?? row.code ?? row.erpnextName ?? row.name ?? row[meta.pk.field] ?? "");

const uniqueKeys = (row: Rec, meta: TableMeta): string[] =>
  meta.uniques
    .filter((u) => u.every((f) => row[f] !== null && row[f] !== undefined))
    .map((u) => u.map((f) => `${f}=${String(jsonValue(row[f]))}`).join("|"));

/** The top-up's decisions (pure). */
export function planTopup(built: Built, metas: Map<Key, TableMeta>, state: DbState): Plan {
  const plan: Plan = new Map();
  /** Per key: pk → what happened to it (for its children). */
  const fate = new Map<Key, Map<string, "add" | "update" | "same" | "conflict">>();
  for (const key of INSERT_ORDER) {
    const meta = metas.get(key)!;
    const kp: KeyPlan = { add: [], update: [], remove: [], same: 0, conflicts: [], skipped: 0 };
    plan.set(key, kp);
    const mine = new Map<string, "add" | "update" | "same" | "conflict">();
    fate.set(key, mine);
    if (NOT_TOPPED_UP.has(key)) continue;
    const rows = (built[key] as unknown as Rec[]) ?? [];
    const stored = state.rows.get(key) ?? new Map<string, RowState>();
    const taken = state.taken.get(key) ?? new Map<string, string>();
    const parentFate = meta.parent ? fate.get(meta.parent.key)! : null;
    const exportPks = new Set<string>();
    for (const row of rows) {
      const pk = String(row[meta.pk.field]);
      exportPks.add(pk);
      const s = stored.get(pk);
      const pf = parentFate && meta.parent ? parentFate.get(String(row[meta.parent.field])) : undefined;
      if (pf === "conflict") {
        kp.skipped++;
        continue;
      }
      if (!s) {
        const clash = uniqueKeys(row, meta).map((u) => taken.get(u)).find(Boolean);
        if (clash) {
          kp.conflicts.push({ key, id: pk, name: nameOf(row, meta), why: `its name is already used here by another record (${clash})` });
          mine.set(pk, "conflict");
        } else {
          kp.add.push(row);
          mine.set(pk, "add");
        }
        continue;
      }
      if (INSERT_ONLY.has(key)) {
        kp.same++;
        mine.set(pk, "same");
        continue;
      }
      const v = versionOf(row);
      // A child row with no version of its own follows its parent.
      const changed = v !== null ? v !== s.version : pf === "update";
      if (!changed) {
        kp.same++;
        mine.set(pk, "same");
        continue;
      }
      if (s.touched) {
        kp.conflicts.push({ key, id: pk, name: nameOf(row, meta), why: "changed on the old site AND saved in this ERP since the last import" });
        mine.set(pk, "conflict");
        continue;
      }
      kp.update.push(row);
      mine.set(pk, "update");
    }
    // An updated parent's stored rows that the export no longer has: removed, if the import wrote them.
    if (parentFate && !INSERT_ONLY.has(key)) {
      for (const [pk, s] of stored) {
        if (exportPks.has(pk) || !s.parentId || parentFate.get(s.parentId) !== "update") continue;
        if (s.imported && !s.touched) kp.remove.push(pk);
        else kp.conflicts.push({ key, id: pk, name: pk, why: "a row made here on a document the old site changed; left in place" });
      }
    }
  }
  return plan;
}

/** A value as jsonb_populate_recordset reads it into the column's type. */
function jsonValue(v: unknown): unknown {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "bigint") return v.toString();
  if (Prisma.Decimal.isDecimal(v)) return (v as Prisma.Decimal).toString();
  if (v === Prisma.DbNull || v === Prisma.JsonNull || v === Prisma.AnyNull) return null;
  if (Buffer.isBuffer(v)) return "\\x" + v.toString("hex");
  return v;
}

/** One row as {column: value}, the fields the builder set (undefined ones left out, so the column's default holds). */
export function rowJson(row: Rec, meta: TableMeta, now: Date): Rec {
  const out: Rec = {};
  for (const [field, column] of Object.entries(meta.columns)) {
    const raw = row[field];
    const v = meta.enums[field] && typeof raw === "string" ? (meta.enums[field][raw] ?? raw) : jsonValue(raw);
    if (v !== undefined) out[column] = v;
  }
  // Prisma fills @updatedAt itself; raw SQL must.
  if (meta.updatedAt && out[meta.updatedAt] === undefined) out[meta.updatedAt] = now.toISOString();
  return out;
}

export interface Statement { query: string; params: unknown[] }
const q = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** Rows grouped by their exact column set (a column left out keeps its default). */
function byColumns(rows: Rec[]): Rec[][] {
  const groups = new Map<string, Rec[]>();
  for (const r of rows) {
    const sig = Object.keys(r).sort().join(",");
    groups.set(sig, [...(groups.get(sig) ?? []), r]);
  }
  return [...groups.values()];
}

/** The plan as one transaction's statements, in INSERT_ORDER (parents first), removals children first. */
export function topupStatements(plan: Plan, metas: Map<Key, TableMeta>, now = new Date(), chunk = 2000): Statement[] {
  const out: Statement[] = [];
  for (const key of [...INSERT_ORDER].reverse()) {
    const kp = plan.get(key)!;
    const meta = metas.get(key)!;
    for (let i = 0; i < kp.remove.length; i += chunk) {
      out.push({ query: `DELETE FROM ${q(meta.table)} WHERE ${q(meta.pk.column)} = ANY($1::text[])`, params: [kp.remove.slice(i, i + chunk)] });
    }
  }
  for (const key of INSERT_ORDER) {
    const kp = plan.get(key)!;
    const meta = metas.get(key)!;
    for (const group of byColumns(kp.add.map((r) => rowJson(r, meta, now)))) {
      const cols = Object.keys(group[0]).map(q).join(", ");
      for (let i = 0; i < group.length; i += chunk) {
        out.push({
          query: `INSERT INTO ${q(meta.table)} (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::${q(meta.table)}, $1::jsonb)`,
          params: [JSON.stringify(group.slice(i, i + chunk))],
        });
      }
    }
    for (const group of byColumns(kp.update.map((r) => rowJson(r, meta, now)))) {
      const set = Object.keys(group[0]).filter((c) => c !== meta.pk.column && !KEEP_COLUMNS.has(c));
      if (!set.length) continue;
      for (let i = 0; i < group.length; i += chunk) {
        out.push({
          query: `UPDATE ${q(meta.table)} x SET (${set.map(q).join(", ")}) = ROW(${set.map((c) => `r.${q(c)}`).join(", ")})
                   FROM jsonb_populate_recordset(NULL::${q(meta.table)}, $1::jsonb) r WHERE x.${q(meta.pk.column)} = r.${q(meta.pk.column)}`,
          params: [JSON.stringify(group.slice(i, i + chunk))],
        });
      }
    }
  }
  out.push({ query: LETTER_HEAD_SQL, params: [] });
  out.push({ query: COUNTER_SQL, params: [] });
  return out;
}

/** The last statement: refuses (so the whole transaction rolls back) unless every added pk is there exactly once. */
export function topupCheck(plan: Plan, metas: Map<Key, TableMeta>): Statement {
  const parts: string[] = [];
  const params: unknown[] = [];
  for (const key of INSERT_ORDER) {
    const kp = plan.get(key)!;
    if (!kp.add.length) continue;
    const meta = metas.get(key)!;
    params.push(kp.add.map((r) => String(r[meta.pk.field])));
    parts.push(`SELECT '${key}' AS k, ${kp.add.length} AS want, count(*) AS got FROM ${q(meta.table)} WHERE ${q(meta.pk.column)} = ANY($${params.length}::text[])`);
  }
  if (!parts.length) return { query: "SELECT 'ok' AS check", params: [] };
  // A failed check casts its words to int: the statement errors and the whole transaction rolls back.
  return {
    query: `SELECT CASE WHEN bool_and(want = got) THEN 'ok'
                   ELSE ('top-up check failed, rolled back: ' || string_agg(CASE WHEN want <> got THEN k || ' ' || got || '/' || want END, ', '))::int::text END AS check
              FROM (${parts.join(" UNION ALL ")}) s`,
    params,
  };
}

/** A database the top-up reads and writes (the runner's: Neon over HTTPS, or Prisma for a local database). */
export interface Executor {
  query(sql: string, params: unknown[]): Promise<Rec[]>;
  /** All of them in one transaction; any failure rolls all back. */
  transaction(statements: Statement[]): Promise<Rec[][]>;
}

/** The site's `modified` text for a moment (load.ts siteStamp: IST, "YYYY-MM-DD HH:MM:SS.ffffff"). */
export const siteStampOf = (d: Date, offsetMinutes: number) => {
  const t = new Date(d.getTime() + offsetMinutes * 60_000).toISOString();
  return `${t.slice(0, 10)} ${t.slice(11, 23)}000`;
};

/** Reads what planTopup needs: for each table, the state of every pk the export has (and of an exported parent's stored children), and unique values taken by other records. */
export async function stateOf(db: Executor, built: Built, metas: Map<Key, TableMeta>, since: Date, offsetMinutes: number): Promise<DbState> {
  const rows = new Map<Key, Map<string, RowState>>();
  const taken = new Map<Key, Map<string, string>>();
  const cutoffSite = siteStampOf(since, offsetMinutes);
  for (const key of INSERT_ORDER) {
    if (NOT_TOPPED_UP.has(key)) continue;
    const meta = metas.get(key)!;
    const list = (built[key] as unknown as Rec[]) ?? [];
    if (!list.length) {
      rows.set(key, new Map());
      taken.set(key, new Map());
      continue;
    }
    const pks = list.map((r) => String(r[meta.pk.field]));
    // Only the parameters a query names (Neon's HTTP API refuses one it does not).
    const params: unknown[] = [];
    const p = (v: unknown) => `$${params.push(v)}`;
    const version = meta.legacy
      ? `${q(meta.legacy)}->>'modified'`
      : meta.updatedAt
        ? `(extract(epoch from ${q(meta.updatedAt)}) * 1000)::bigint::text`
        : `NULL::text`;
    const pkList = p(pks);
    const touched = [
      meta.updatedAt ? `${q(meta.updatedAt)} > ${p(since.toISOString())}::timestamp` : null,
      meta.legacy ? `(${q(meta.legacy)}->>'modified') COLLATE "C" > ${p(cutoffSite)}` : null,
    ].filter(Boolean).join(" OR ") || "false";
    const imported = meta.legacy ? `${q(meta.legacy)} IS NOT NULL` : "true";
    const parentCol = meta.parent ? meta.columns[meta.parent.field] : null;
    const parentPks = meta.parent ? [...new Set(list.map((r) => String(r[meta.parent!.field])))] : [];
    const where = parentCol ? `${q(meta.pk.column)} = ANY(${pkList}::text[]) OR ${q(parentCol)} = ANY(${p(parentPks)}::text[])` : `${q(meta.pk.column)} = ANY(${pkList}::text[])`;
    const found = await db.query(
      `SELECT ${q(meta.pk.column)}::text AS pk, ${version} AS v, (${touched}) AS t, (${imported}) AS i${parentCol ? `, ${q(parentCol)}::text AS p` : ""}
         FROM ${q(meta.table)} WHERE ${where}`,
      params,
    );
    rows.set(key, new Map(found.map((r) => [String(r.pk), { version: r.v === null ? null : String(r.v), touched: r.t === true, imported: r.i === true, parentId: r.p === undefined ? undefined : (r.p as string | null) }])));
    // Unique values of the rows that are not there yet, held here by another record.
    const missing = list.filter((r) => !rows.get(key)!.has(String(r[meta.pk.field])));
    const t = new Map<string, string>();
    for (const u of meta.uniques) {
      const vals = missing.filter((r) => u.every((f) => r[f] !== null && r[f] !== undefined));
      if (!vals.length) continue;
      const cols = u.map((f) => meta.columns[f]);
      const tuples = vals.map((r) => u.map((f) => String(jsonValue(r[f]))));
      const hit = await db.query(
        `SELECT ${q(meta.pk.column)}::text AS pk, ${cols.map((c, i) => `${q(c)}::text AS u${i}`).join(", ")} FROM ${q(meta.table)}
          WHERE (${cols.map((c) => `${q(c)}::text`).join(", ")}) IN (SELECT ${cols.map((_, i) => `x->>${i}`).join(", ")} FROM jsonb_array_elements($1::jsonb) x)`,
        [JSON.stringify(tuples)],
      );
      for (const h of hit) t.set(u.map((f, i) => `${f}=${String(h[`u${i}`])}`).join("|"), `${u.join("+")} held by ${String(h.pk)}`);
    }
    taken.set(key, t);
  }
  return { rows, taken };
}
