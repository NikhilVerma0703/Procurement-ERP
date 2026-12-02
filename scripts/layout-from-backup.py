#!/usr/bin/env python3
"""A DocType's form layout, in src/lib/purchase/doc/layouts/*.json's shape, from the old site's backup.

The layouts there were generated on 21-11-2026 from the live site's served meta (scripts/analysis/extract_layouts.py,
not in the repo). The live site is no longer read; the owner's backup of 30-11-2026 holds the same definitions:
tabDocType, tabDocField, tabCustom Field (placed after insert_after) and tabProperty Setter (applied last), which is
how Frappe 14 built the meta it served. Read-only over `psql -d erpnext_backup_test`.

  python3 scripts/layout-from-backup.py "Supplier Group" > src/lib/purchase/doc/layouts/supplier-group.json
"""
import json, subprocess, sys

DB = "erpnext_backup_test"


def rows(sql):
    out = subprocess.run(["psql", "-d", DB, "-tA", "-c", f"COPY ({sql}) TO STDOUT WITH (FORMAT csv, HEADER true)"], capture_output=True, text=True, check=True).stdout
    import csv, io
    return list(csv.DictReader(io.StringIO(out)))


def q(s):
    return "'" + s.replace("'", "''") + "'"


COLS = "fieldname, print_width, label, fieldtype, options, hidden, reqd, read_only, depends_on, mandatory_depends_on, read_only_depends_on, collapsible, collapsible_depends_on, bold, in_list_view, in_standard_filter, columns, precision, description, allow_on_submit, \"default\", fetch_from, print_hide, non_negative, no_copy, permlevel"

BOOL = {"hidden": "hidden", "reqd": "reqd", "read_only": "readOnly", "collapsible": "collapsible", "bold": "bold", "in_list_view": "inListView",
        "in_standard_filter": "inStandardFilter", "allow_on_submit": "allowOnSubmit", "print_hide": "printHide", "non_negative": "nonNegative", "no_copy": "noCopy"}
TEXT = {"label": "label", "options": "options", "depends_on": "dependsOn", "mandatory_depends_on": "mandatoryDependsOn", "read_only_depends_on": "readOnlyDependsOn",
        "collapsible_depends_on": "collapsibleDependsOn", "precision": "precision", "description": "description", "default": "default", "fetch_from": "fetchFrom"}
PROP = {"hidden": "hidden", "reqd": "reqd", "read_only": "read_only", "bold": "bold", "in_list_view": "in_list_view", "in_standard_filter": "in_standard_filter",
        "label": "label", "options": "options", "depends_on": "depends_on", "mandatory_depends_on": "mandatory_depends_on", "default": "default", "fieldtype": "fieldtype",
        "fetch_from": "fetch_from", "description": "description", "collapsible": "collapsible", "allow_on_submit": "allow_on_submit", "print_hide": "print_hide",
        "read_only_depends_on": "read_only_depends_on", "precision": "precision", "columns": "columns", "no_copy": "no_copy", "print_width": "print_width"}


def field(r):
    f = {"fieldname": r["fieldname"]}
    if r.get("label"):
        f["label"] = r["label"]
    f["fieldtype"] = r["fieldtype"]
    for k, out in TEXT.items():
        if k in ("label",):
            continue
        v = r.get(k)
        if v and not (k == "default" and v == "0"):  # the served meta's layouts carry no "0" default
            f[out] = v
    for k, out in BOOL.items():
        if str(r.get(k) or "0") not in ("0", ""):
            f[out] = True
    if r.get("print_width"):
        f["printWidth"] = r["print_width"]
    if str(r.get("columns") or "0") not in ("0", ""):
        f["columns"] = int(r["columns"])
    if str(r.get("permlevel") or "0") not in ("0", ""):
        f["permlevel"] = int(r["permlevel"])
    return f


def layout(dt):
    d = rows(f"SELECT module, istable, issingle, is_submittable, autoname, show_title_field_in_link, title_field, sort_field, sort_order, search_fields, default_print_format FROM erpnext_legacy.\"tabDocType\" WHERE name = {q(dt)}")
    if not d:
        sys.exit(f"No DocType {dt}")
    d = d[0]
    std = rows(f"SELECT {COLS} FROM erpnext_legacy.\"tabDocField\" WHERE parent = {q(dt)} ORDER BY idx")
    custom = rows(f"SELECT {COLS}, insert_after FROM erpnext_legacy.\"tabCustom Field\" WHERE dt = {q(dt)} ORDER BY idx")
    fields = list(std)
    # Custom fields after their insert_after field (Frappe 14 Meta.add_custom_fields): those whose field is
    # there yet first, again until none is placed; the rest at the end.
    pending = list(custom)
    while pending:
        names = [f["fieldname"] for f in fields]
        placed = [c for c in pending if c.get("insert_after") in names]
        if not placed:
            fields.extend(pending)
            break
        for c in placed:
            names = [f["fieldname"] for f in fields]
            fields.insert(names.index(c["insert_after"]) + 1, c)
            pending.remove(c)
    props = rows(f"SELECT field_name, property, value, doctype_or_field FROM erpnext_legacy.\"tabProperty Setter\" WHERE doc_type = {q(dt)}")
    by = {f["fieldname"]: f for f in fields}
    meta = {}
    for p in props:
        if p["doctype_or_field"] == "DocType" or not p["field_name"]:
            meta[p["property"]] = p["value"]
            continue
        f = by.get(p["field_name"])
        if f is not None and p["property"] in PROP:
            f[PROP[p["property"]]] = p["value"]
    if meta.get("field_order"):
        order = json.loads(meta["field_order"])
        known = [by[n] for n in order if n in by]
        rest = [f for f in fields if f["fieldname"] not in order]
        fields = known + rest
    return {
        "doctype": dt,
        "module": d["module"] or None,
        "istable": d["istable"] == "1",
        "issingle": d["issingle"] == "1",
        "isSubmittable": d["is_submittable"] == "1",
        "autoname": meta.get("autoname", d["autoname"]) or None,
        "showTitleFieldInLink": d["show_title_field_in_link"] == "1",
        "titleField": meta.get("title_field", d["title_field"]) or None,
        "sortField": meta.get("sort_field", d["sort_field"]) or "modified",
        "sortOrder": meta.get("sort_order", d["sort_order"]) or "DESC",
        "searchFields": meta.get("search_fields", d["search_fields"]) or None,
        "defaultPrintFormat": meta.get("default_print_format", d["default_print_format"]) or None,
        "fields": [field(f) for f in fields],
    }


if __name__ == "__main__":
    print(json.dumps(layout(sys.argv[1]), indent=1, ensure_ascii=False))
