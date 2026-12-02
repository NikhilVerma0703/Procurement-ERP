// Actions › Edit on a list (Frappe 14.101 list_view.js bulk_edit, is_field_editable; final audit, 30-11-2026): the
// fields one value may be set on for every ticked record — a value field (not a table, a layout break, HTML,
// an image or a button), not hidden, not read only, not "Read Only", named — under its label. Pure.
import type { DoctypeLayout, LayoutField } from "./layout";
import { layoutOf, type DocScreen } from "./screens";

const NOT_VALUE = new Set(["Section Break", "Column Break", "Tab Break", "HTML", "Button", "Image", "Fold", "Heading", "Table", "Table MultiSelect", "Read Only", "Attach", "Attach Image", "Signature", "Geolocation"]);

export function bulkEditFields(l: DoctypeLayout): LayoutField[] {
  const seen = new Set<string>();
  return l.fields.filter((f) => {
    if (!f.fieldname || NOT_VALUE.has(f.fieldtype) || f.hidden || f.readOnly || !f.label || seen.has(f.fieldname)) return false;
    seen.add(f.fieldname);
    return true;
  });
}

/** The field's name when it may be edited in bulk on this screen, else null. */
export function bulkEditField(s: DocScreen, fieldname: string): string | null {
  return bulkEditFields(layoutOf(s)).some((f) => f.fieldname === fieldname) ? fieldname : null;
}
