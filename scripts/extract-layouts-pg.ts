// Generates form layouts (src/lib/purchase/doc/layouts/*.json) for DocTypes the live capture of
// 21-11-2026 did not hold, from the old site's own metadata in the final backup of 30-11-2026
// (Postgres database erpnext_backup_test, schema erpnext_legacy): tabDocType, tabDocField, then the
// site's Custom Fields (placed after their insert_after) and Property Setters, as Frappe's
// get_meta applied them. The JSON is the same shape scripts/analysis/extract_layouts.py wrote.
//
//   npx tsx scripts/extract-layouts-pg.ts "Stock Settings" "Item Attribute" …
//
// Reads only (psql). Writes the JSON files; the index (layouts/stock-masters.ts) is kept by hand.

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const DB = process.env.ERPNEXT_PG_DB ?? "erpnext_backup_test";
type Row = Record<string, string | number | null>;

function q(sql: string): Row[] {
  const out = execFileSync("psql", ["-d", DB, "-Atq", "-c", `set search_path=erpnext_legacy; select coalesce(json_agg(t), '[]') from (${sql}) t`], { encoding: "utf8", maxBuffer: 64 << 20 });
  return JSON.parse(out.trim() || "[]") as Row[];
}
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const on = (v: unknown) => v === 1 || v === "1" || v === true;
const s = (v: unknown) => (v === null || v === undefined || v === "" ? undefined : String(v));

function field(r: Row): Record<string, unknown> {
  const f: Record<string, unknown> = { fieldname: r.fieldname, label: s(r.label), fieldtype: r.fieldtype, options: s(r.options) };
  if (on(r.hidden)) f.hidden = true;
  if (on(r.reqd)) f.reqd = true;
  if (on(r.read_only)) f.readOnly = true;
  if (s(r.depends_on)) f.dependsOn = s(r.depends_on);
  if (s(r.mandatory_depends_on)) f.mandatoryDependsOn = s(r.mandatory_depends_on);
  if (s(r.read_only_depends_on)) f.readOnlyDependsOn = s(r.read_only_depends_on);
  if (on(r.collapsible)) f.collapsible = true;
  if (s(r.collapsible_depends_on)) f.collapsibleDependsOn = s(r.collapsible_depends_on);
  if (on(r.bold)) f.bold = true;
  if (on(r.in_list_view)) f.inListView = true;
  if (on(r.in_standard_filter)) f.inStandardFilter = true;
  if (Number(r.columns ?? 0) > 0) f.columns = Number(r.columns);
  if (s(r.precision)) f.precision = s(r.precision);
  if (s(r.description)) f.description = s(r.description);
  if (on(r.allow_on_submit)) f.allowOnSubmit = true;
  // The live capture left out a Check's default of 0 (Frappe's own); so does this.
  if (s(r.default) && !(r.fieldtype === "Check" && s(r.default) === "0")) f.default = s(r.default);
  if (s(r.fetch_from)) f.fetchFrom = s(r.fetch_from);
  if (on(r.print_hide)) f.printHide = true;
  if (on(r.non_negative)) f.nonNegative = true;
  if (on(r.no_copy)) f.noCopy = true;
  if (Number(r.permlevel ?? 0) > 0) f.permlevel = Number(r.permlevel);
  for (const k of Object.keys(f)) if (f[k] === undefined) delete f[k];
  return f;
}

const PROP: Record<string, string> = {
  hidden: "hidden", reqd: "reqd", read_only: "readOnly", depends_on: "dependsOn", mandatory_depends_on: "mandatoryDependsOn", label: "label",
  in_list_view: "inListView", in_standard_filter: "inStandardFilter", default: "default", options: "options", fieldtype: "fieldtype",
  fetch_from: "fetchFrom", description: "description", bold: "bold", collapsible: "collapsible", no_copy: "noCopy", print_hide: "printHide",
};

export function layoutOf(doctype: string): Record<string, unknown> {
  const [dt] = q(`select * from "tabDocType" where name = ${lit(doctype)}`);
  if (!dt) throw new Error(`No DocType ${doctype} in the backup`);
  const fields = q(`select * from "tabDocField" where parent = ${lit(doctype)} and parenttype = 'DocType' order by idx`).map(field);
  for (const c of q(`select * from "tabCustom Field" where dt = ${lit(doctype)} order by idx`)) {
    const f = field(c);
    const at = fields.findIndex((x) => x.fieldname === c.insert_after);
    fields.splice(at < 0 ? fields.length : at + 1, 0, f);
  }
  const props = q(`select field_name, property, value from "tabProperty Setter" where doc_type = ${lit(doctype)} and coalesce(field_name, '') <> ''`);
  for (const p of props) {
    const f = fields.find((x) => x.fieldname === p.field_name);
    const key = PROP[String(p.property)];
    if (!f || !key) continue;
    const bool = ["hidden", "reqd", "readOnly", "inListView", "inStandardFilter", "bold", "collapsible", "noCopy", "printHide"].includes(key);
    if (bool) {
      if (on(p.value)) f[key] = true;
      else delete f[key];
    } else if (s(p.value)) f[key] = String(p.value);
    else delete f[key];
  }
  return {
    doctype, module: s(dt.module) ?? null, istable: on(dt.istable), issingle: on(dt.issingle), isSubmittable: on(dt.is_submittable),
    autoname: s(dt.autoname) ?? null, showTitleFieldInLink: on(dt.show_title_field_in_link), titleField: s(dt.title_field) ?? null,
    sortField: s(dt.sort_field) ?? "modified", sortOrder: s(dt.sort_order) ?? "DESC", searchFields: s(dt.search_fields) ?? null,
    defaultPrintFormat: s(dt.default_print_format) ?? null, fields,
  };
}

const fileOf = (doctype: string) => `${doctype.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;

if (process.argv[1]?.endsWith("extract-layouts-pg.ts")) {
  const dir = join(process.cwd(), "src/lib/purchase/doc/layouts");
  for (const dt of process.argv.slice(2)) {
    writeFileSync(join(dir, fileOf(dt)), `${JSON.stringify(layoutOf(dt), null, 1)}\n`);
    console.log(`${dt} → ${fileOf(dt)}`);
  }
}
