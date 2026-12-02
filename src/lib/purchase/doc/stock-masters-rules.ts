// The pure rules behind Stock › Settings and Serial No and Batch (doc/stock-masters-save.ts): a
// warehouse's name (warehouse.py autoname), the warehouse tree's numbers (Frappe's NestedSet), and a
// Serial No's maintenance status and status (serial_no.py). Pure.

/** warehouse.py autoname: "<warehouse name> - <company abbreviation>", unless it already ends so. */
export function warehouseName(warehouseNameField: string, companyAbbr: string | null): string {
  if (!companyAbbr) return warehouseNameField;
  const suffix = ` - ${companyAbbr}`;
  return warehouseNameField.endsWith(suffix) ? warehouseNameField : `${warehouseNameField}${suffix}`;
}

export interface TreeNode {
  name: string;
  parent: string | null;
  /** Its number now (null: a new node, put last under its parent, as Frappe's update_add_node did). */
  lft: number | null;
}

/**
 * NestedSet's lft / rgt for every node: depth first, each node's children in their present order (new
 * ones last). A tree numbered without gaps, as Frappe kept it, comes out unchanged; a node added, moved or
 * removed shifts the numbers after it as Frappe's update_add_node / update_move_node / remove did.
 */
export function nestedSetNumbers(nodes: readonly TreeNode[]): Map<string, { lft: number; rgt: number }> {
  const names = new Set(nodes.map((n) => n.name));
  const order = (a: TreeNode, b: TreeNode) => (a.lft ?? Infinity) - (b.lft ?? Infinity) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const kids = new Map<string | null, TreeNode[]>();
  for (const n of nodes) {
    const p = n.parent && names.has(n.parent) ? n.parent : null;
    kids.set(p, [...(kids.get(p) ?? []), n]);
  }
  for (const list of kids.values()) list.sort(order);
  const out = new Map<string, { lft: number; rgt: number }>();
  let at = 1;
  const walk = (n: TreeNode, depth: number) => {
    if (depth > 100) throw new Error(`The warehouse tree loops at ${n.name}`);
    const lft = at++;
    for (const k of kids.get(n.name) ?? []) walk(k, depth + 1);
    out.set(n.name, { lft, rgt: at++ });
  };
  for (const root of kids.get(null) ?? []) walk(root, 0);
  return out;
}

/** serial_no.py set_maintenance_status (the later rule wins, as there); null when neither date is set. */
export function serialNoMaintenanceStatus(warrantyExpiry: string, amcExpiry: string, today: string): string | null {
  let s: string | null = null;
  if (warrantyExpiry && warrantyExpiry < today) s = "Out of Warranty";
  if (amcExpiry && amcExpiry < today) s = "Out of AMC";
  if (amcExpiry && amcExpiry >= today) s = "Under AMC";
  if (warrantyExpiry && warrantyExpiry >= today) s = "Under Warranty";
  return s;
}

/** serial_no.py set_status. */
export function serialNoStatus(s: { deliveryDocumentType: string; warrantyExpiryDate: string; warehouse: string }, today: string): string {
  if (s.deliveryDocumentType) return "Delivered";
  if (s.warrantyExpiryDate && s.warrantyExpiryDate <= today) return "Expired";
  if (!s.warehouse) return "Inactive";
  return "Active";
}

/**
 * The Warehouse Tree's figure beside each warehouse (warehouse.py get_children's balance): the stock value
 * of the warehouse and of every warehouse below it.
 */
export function warehouseTreeValues(nodes: readonly { name: string; parent: string | null }[], own: ReadonlyMap<string, number>): Map<string, number> {
  const parent = new Map(nodes.map((n) => [n.name, n.parent]));
  const out = new Map<string, number>(nodes.map((n) => [n.name, 0]));
  for (const [name, value] of own) {
    let at: string | null | undefined = name;
    for (let hops = 0; at && out.has(at) && hops < 100; hops++) {
      out.set(at, (out.get(at) ?? 0) + value);
      at = parent.get(at);
    }
  }
  for (const [k, v] of out) out.set(k, Math.round(v * 100) / 100);
  return out;
}
