// The PO form's Tools › Link to Material Request (purchase_order.js, ERPNext 14.92; the final Buying audit, 30-11-2026):
// each row not yet from a request is matched, by its item, with the open Purchase requests' rows (buying/utils.py
// get_linked_material_requests: Qty − Ordered Qty still to order), taking as much as each gives; a row bigger than the
// request's quantity is split, the rest on a new row with no request. The old script read only the first item's list
// of requests (r.message[0]), so it linked one item's rows; here each item's rows are matched with that item's
// requests. Its messages are the old ones. Pure.

export interface LinkableRow {
  itemCode: string | null;
  qty: number;
  conversionFactor: number;
  materialRequest: string | null;
  materialRequestItem: string | null;
}

export interface OpenRequestRow {
  mrName: string;
  /** The request row's own name. */
  mrItem: string;
  itemCode: string;
  /** Qty − Ordered Qty. */
  qty: number;
}

export interface LinkResult<R extends LinkableRow> {
  rows: R[];
  /** For each row, the row it came from (a split row: the row it was split off). */
  sources: number[];
  messages: string[];
  changed: boolean;
}

export function linkToMaterialRequests<R extends LinkableRow>(rows: readonly R[], open: readonly OpenRequestRow[]): LinkResult<R> {
  const left = open.map((o) => ({ ...o }));
  const out: R[] = rows.map((r) => ({ ...r }));
  const sources = rows.map((_, i) => i);
  const messages: string[] = [];
  let changed = false;
  for (let i = 0; i < out.length; i++) {
    let qty = out[i].qty;
    for (const d of left) {
      const row = out[i];
      if (!(d.qty > 0 && qty > 0 && row.itemCode === d.itemCode && !row.materialRequestItem)) continue;
      const mine = Math.min(qty, d.qty);
      qty -= mine;
      d.qty -= mine;
      // Stock Qty follows (qty × conversion factor) when the form recomputes.
      out[i] = { ...row, materialRequest: d.mrName, materialRequestItem: d.mrItem, qty: mine };
      changed = true;
      messages.push(`Assigning ${d.mrName} to ${d.itemCode} (row ${i + 1})`);
      if (qty > 0) {
        messages.push(`Splitting ${qty} units of ${d.itemCode}`);
        out.push({ ...out[i], qty, materialRequest: null, materialRequestItem: null });
        sources.push(sources[i]);
      }
    }
  }
  return { rows: out, sources, messages, changed };
}
