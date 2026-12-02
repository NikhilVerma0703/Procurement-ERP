// Saving and deleting the masters of Stock › Settings and Serial No and Batch (lane audit-stock-masters,
// 30-11-2026; docs/purchase/16): Warehouse, UOM, Item Attribute, Batch, Serial No — each with ERPNext
// 14.92's own rules (warehouse.py, uom.py, item_attribute.py, batch.py, serial_no.py) and Frappe's
// NestedSet for the warehouse tree — and the four kept whole in purchase_documents (Brand, UOM
// Conversion Factor, UOM Category, Warehouse Type), which need nothing beyond the generic save.
//
// doc/doc-save.ts calls these at its seams (its rules, a new record's name, writing the record and its
// table's columns, the delete checks); everything else — the schema, merging what may be typed, the
// fetches, Frappe's mandatory and link checks, the one transaction — stays doc-save's. Server only.

import "server-only";
import { Prisma } from "@prisma/client";
import { flt } from "../calc/pymath";
import { siteToday } from "../format";
import type { ActionResult } from "../orders/form-schema";
import { db } from "../server/db";
import { siteDateTime } from "./store";
import { logPurchaseDelete } from "../server/audit";
import type { PurchaseUser } from "../server/current-user";
import { nextInSeries } from "../series-counter";
import { nestedSetNumbers, serialNoMaintenanceStatus, serialNoStatus, warehouseName } from "./stock-masters-rules";
import type { Doc } from "./store";

type Tx = Prisma.TransactionClient;
export type Refuse = (message: string, field?: string) => never;
type Ctx = { isNew: boolean; name: string | null };

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const rowsOf = (v: unknown): Doc[] => (Array.isArray(v) ? (v as Doc[]) : []);
const json = (v: Doc) => v as unknown as Prisma.InputJsonValue;
const textOrNull = (v: unknown) => (str(v) ? str(v) : null);
const dateOrNull = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? new Date(`${str(v)}T00:00:00Z`) : null);
const dec = (v: unknown) => new Prisma.Decimal(str(v) || "0");

/** The DocTypes whose saving this file handles (beyond the generic save). */
export const STOCK_MASTER_DOCTYPES: ReadonlySet<string> = new Set(["Warehouse", "UOM", "Item Attribute", "Batch", "Serial No"]);

async function itemOf(tx: Tx, code: string) {
  return tx.purchaseItem.findUnique({
    where: { code },
    select: { id: true, code: true, itemName: true, description: true, brand: true, stockUom: true, hasBatchNo: true, hasSerialNo: true, legacy: true, itemGroup: { select: { code: true } } },
  });
}

// ---------------------------------------------------------------------------------------------
// The rules (validate, before_save).

export const STOCK_MASTER_RULES: Record<string, (tx: Tx, doc: Doc, ctx: Ctx, refuse: Refuse) => Promise<void>> = {
  // warehouse.py, and NestedSet (frappe/utils/nestedset.py): the parent is a group of the same company and
  // not the warehouse itself or one below it; a warehouse with children stays a group; Is Group and Company
  // were locked on a saved warehouse (warehouse.js) and changed by "Convert …", whose refusals apply.
  Warehouse: async (tx, doc, { isNew, name }, refuse) => {
    doc.warehouse_name = str(doc.warehouse_name);
    const self = isNew ? null : name;
    const stored = self ? await tx.purchaseWarehouse.findUnique({ where: { code: self }, select: { isGroup: true, company: { select: { code: true } } } }) : null;
    if (stored && str(doc.company) !== (stored.company?.code ?? "")) refuse("Value cannot be changed for Company", "company");
    const parentCode = str(doc.parent_warehouse);
    if (parentCode) {
      if (self && parentCode === self) refuse("Item cannot be added to its own descendants", "parent_warehouse");
      const parent = await tx.purchaseWarehouse.findUnique({ where: { code: parentCode }, select: { isGroup: true, company: { select: { code: true } } } });
      if (parent && !parent.isGroup) refuse(`Parent Warehouse ${parentCode} is not a group (its "Is Group Warehouse" is off)`, "parent_warehouse");
      if (parent && str(doc.company) && parent.company?.code && parent.company.code !== str(doc.company)) {
        refuse(`Parent Warehouse ${parentCode} does not belong to company ${str(doc.company)}`, "parent_warehouse");
      }
      if (self) {
        let at = parentCode;
        for (let hops = 0; at && hops < 100; hops++) {
          if (at === self) refuse("Item cannot be added to its own descendants", "parent_warehouse");
          at = (await tx.purchaseWarehouse.findUnique({ where: { code: at }, select: { parentCode: true } }))?.parentCode ?? "";
        }
      }
    }
    if (stored && stored.isGroup !== !!num(doc.is_group)) {
      const hasChild = !!(await tx.purchaseWarehouse.findFirst({ where: { parentCode: self! }, select: { id: true } }));
      const hasSle = !!(await tx.purchaseStockLedgerEntry.findFirst({ where: { warehouseCode: self! }, select: { id: true } }));
      if (stored.isGroup && hasChild) refuse("Warehouses with child nodes cannot be converted to ledger", "is_group");
      if (stored.isGroup && hasSle) refuse("Warehouses with existing transaction can not be converted to ledger.", "is_group");
      if (!stored.isGroup && hasSle) refuse("Warehouses with existing transaction can not be converted to group.", "is_group");
    }
    doc.old_parent = parentCode;
  },

  // item_attribute.py: numeric attributes take a range and no values; values and abbreviations once each;
  // a value a variant item uses may not be dropped (Allow Rename Attribute Value was off on the old site).
  "Item Attribute": async (tx, doc, { isNew, name }, refuse) => {
    if (num(doc.numeric_values)) {
      doc.item_attribute_values = [];
      if (flt(num(doc.from_range)) >= flt(num(doc.to_range))) refuse("From Range has to be less than To Range", "from_range");
      if (!num(doc.increment)) refuse("Increment cannot be 0", "increment");
    } else {
      doc.from_range = 0;
      doc.to_range = 0;
      doc.increment = 0;
    }
    const values: string[] = [];
    const abbrs: string[] = [];
    for (const r of rowsOf(doc.item_attribute_values)) {
      const v = str(r.attribute_value);
      const a = str(r.abbr);
      const title = (s: string) => s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
      if (values.some((x) => x.toLowerCase() === v.toLowerCase())) refuse(`Attribute value: ${title(v)} must appear only once`);
      values.push(v);
      if (abbrs.some((x) => x.toLowerCase() === a.toLowerCase())) refuse(`Abbreviation: ${title(a)} must appear only once`);
      abbrs.push(a);
    }
    if (isNew || !name) return;
    // validate_exising_items: every variant's value must still be one of the values (or in the range).
    const used = await tx.$queryRaw<{ item: string; value: string | null }[]>`
      SELECT i.code AS item, va.attribute_value AS value FROM purchase_item_variant_attributes va
      JOIN purchase_items i ON i.id = va.item_id WHERE va.attribute = ${name} AND i.variant_of_id IS NOT NULL`;
    const allowRename = await tx.$queryRaw<{ v: string | null }[]>`
      SELECT legacy->>'allow_rename_attribute_value' AS v FROM purchase_documents WHERE doctype = 'Item Variant Settings' LIMIT 1`;
    if (num(allowRename[0]?.v)) return;
    for (const u of used) {
      const v = str(u.value);
      if (num(doc.numeric_values)) {
        const x = Number(v);
        const from = num(doc.from_range);
        const step = num(doc.increment);
        const ok = Number.isFinite(x) && x >= from && x <= num(doc.to_range) && Math.abs(((x - from) / step) - Math.round((x - from) / step)) < 1e-9;
        if (!ok) refuse(`Value for Attribute ${name} must be within the range of ${from} to ${num(doc.to_range)} in the increments of ${step} for Item ${u.item}`);
      } else if (!values.includes(v)) {
        refuse(`The value ${v} is already assigned to an existing Item ${u.item}. To still proceed with editing this Attribute Value, enable Allow Rename Attribute Value in Item Variant Settings.`);
      }
    }
  },

  // batch.py: the item must have batches; a new batch is valued batch-wise unless the item is Moving
  // Average (set_batchwise_valuation); the expiry date from the item's shelf life (before_save).
  Batch: async (tx, doc, { isNew }, refuse) => {
    const item = await itemOf(tx, str(doc.item));
    if (item && !item.hasBatchNo) refuse("The selected item cannot have Batch", "item");
    const leg = (item?.legacy ?? {}) as Record<string, unknown>;
    if (isNew && str(leg.valuation_method) !== "Moving Average") doc.use_batchwise_valuation = 1;
    const shelf = num(leg.shelf_life_in_days);
    if (!str(doc.expiry_date) && num(leg.has_expiry_date) && shelf && str(doc.manufacturing_date)) {
      const d = new Date(`${str(doc.manufacturing_date)}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + shelf);
      doc.expiry_date = d.toISOString().slice(0, 10);
    }
    if (num(leg.has_expiry_date) && !str(doc.expiry_date)) {
      refuse(`Please set Expiry Date for Batch Item ${str(doc.item)}, which is used to set Expiry Date on Submit.`, "expiry_date");
    }
  },

  // serial_no.py: a new one has no warehouse (only a stock transaction gives one); the item and warehouse of
  // a saved one do not change; the item must have serial numbers, and its group, description, name, brand
  // and warranty period are taken from it; maintenance status and status are worked out.
  "Serial No": async (tx, doc, { isNew, name }, refuse) => {
    if (isNew && str(doc.warehouse)) refuse("New Serial No cannot have Warehouse. Warehouse must be set by Stock Entry or Purchase Receipt", "warehouse");
    const today = siteToday();
    doc.maintenance_status = serialNoMaintenanceStatus(str(doc.warranty_expiry_date), str(doc.amc_expiry_date), today) ?? "";
    if (!isNew && name) {
      const was = await tx.purchaseSerialNo.findUnique({ where: { code: name }, select: { itemCode: true, warehouseCode: true } });
      if (was && was.itemCode !== str(doc.item_code)) refuse("Item Code cannot be changed for Serial No.", "item_code");
      if (was && (was.warehouseCode ?? "") !== str(doc.warehouse)) refuse("Warehouse cannot be changed for Serial No.", "warehouse");
    }
    const item = await itemOf(tx, str(doc.item_code));
    if (item && !item.hasSerialNo) refuse(`Item ${str(doc.item_code)} is not setup for Serial Nos. Check Item master`, "item_code");
    if (item) {
      const leg = (item.legacy ?? {}) as Record<string, unknown>;
      Object.assign(doc, {
        item_group: item.itemGroup?.code ?? "", description: item.description ?? "", item_name: item.itemName, brand: item.brand ?? "",
        warranty_period: num(leg.warranty_period),
      });
    }
    doc.status = serialNoStatus({ deliveryDocumentType: str(doc.delivery_document_type), warrantyExpiryDate: str(doc.warranty_expiry_date), warehouse: str(doc.warehouse) }, today);
  },
};

// ---------------------------------------------------------------------------------------------
// Names.

/** A new record's name where the DocType's naming is its own (warehouse.py autoname, a .##### pattern); null otherwise. */
export async function stockMasterName(tx: Tx, doctype: string, autoname: string | null | undefined, doc: Doc): Promise<string | null> {
  if (doctype === "Warehouse") {
    const company = str(doc.company);
    const abbr = company ? (await tx.purchaseCompany.findUnique({ where: { code: company }, select: { abbr: true } }))?.abbr ?? null : null;
    return warehouseName(str(doc.warehouse_name), abbr);
  }
  // "MAT-UOM-CNV-.#####" (UOM Conversion Factor): the prefix and five digits, the count in purchase_naming_series (0180 raised it).
  const m = autoname ? /^([^.#]*)\.(#+)$/.exec(autoname) : null;
  if (m) return nextInSeries(tx, m[1], m[2].length);
  return null;
}

// ---------------------------------------------------------------------------------------------
// Writing: the record and its table's own columns.

/**
 * NestedSet's numbers again after a change. `placedLast`: a warehouse just added, or moved under another parent —
 * put last among its new siblings (update_add_node / update_move_node); a stored lft of 0 or none is new too.
 */
async function renumberWarehouses(tx: Tx, placedLast: string | null = null): Promise<void> {
  const all = await tx.$queryRaw<{ id: string; code: string; parent: string | null; lft: string | null; rgt: string | null }[]>`
    SELECT id, code, parent_code AS parent, legacy->>'lft' AS lft, legacy->>'rgt' AS rgt FROM purchase_warehouses`;
  const numbers = nestedSetNumbers(all.map((w) => ({ name: w.code, parent: w.parent, lft: w.code === placedLast ? null : Number(w.lft) > 0 ? Number(w.lft) : null })));
  for (const w of all) {
    const n = numbers.get(w.code)!;
    if (String(n.lft) === w.lft && String(n.rgt) === w.rgt) continue;
    await tx.$executeRaw`UPDATE purchase_warehouses SET legacy = COALESCE(legacy, '{}'::jsonb) || jsonb_build_object('lft', ${String(n.lft)}::text, 'rgt', ${String(n.rgt)}::text) WHERE id = ${w.id}`;
  }
}

/** Writes the record; null when the DocType is not one of these (doc-save's own writer then runs). */
export async function writeStockMaster(tx: Tx, doctype: string, id: string | null, name: string, legacy: Doc, user: PurchaseUser): Promise<string | null> {
  const doc = legacy;
  switch (doctype) {
    case "Warehouse": {
      const company = str(doc.company) ? await tx.purchaseCompany.findUnique({ where: { code: str(doc.company) }, select: { id: true } }) : null;
      const data = {
        code: name, warehouseName: str(doc.warehouse_name), parentCode: textOrNull(doc.parent_warehouse), isGroup: str(doc.is_group) === "1",
        disabled: str(doc.disabled) === "1", companyId: company?.id ?? null, legacy: json(doc),
      };
      const before = id ? await tx.purchaseWarehouse.findUnique({ where: { id }, select: { parentCode: true } }) : null;
      const out = id ? (await tx.purchaseWarehouse.update({ where: { id }, data, select: { id: true } })).id : (await tx.purchaseWarehouse.create({ data, select: { id: true } })).id;
      await renumberWarehouses(tx, !before || (before.parentCode ?? "") !== (data.parentCode ?? "") ? name : null);
      return out;
    }
    case "UOM": {
      const data = { enabled: str(doc.enabled) === "1", mustBeWholeNumber: str(doc.must_be_whole_number) === "1" };
      await tx.purchaseUom.upsert({ where: { name }, update: data, create: { name, ...data } });
      return name;
    }
    case "Item Attribute": {
      const { item_attribute_values: rows, ...head } = doc;
      const data = {
        code: name, numericValues: str(doc.numeric_values) === "1", fromRange: dec(doc.from_range), toRange: dec(doc.to_range), increment: dec(doc.increment),
        legacy: json(head),
      };
      const attrId = id ? (await tx.purchaseItemAttribute.update({ where: { id }, data, select: { id: true } })).id : (await tx.purchaseItemAttribute.create({ data, select: { id: true } })).id;
      await tx.purchaseItemAttributeValue.deleteMany({ where: { attributeId: attrId } });
      const values = rowsOf(rows);
      if (values.length) {
        await tx.purchaseItemAttributeValue.createMany({
          data: values.map((r, i) => ({ erpnextName: str(r.name) || null, attributeId: attrId, idx: i + 1, attributeValue: str(r.attribute_value), abbr: str(r.abbr) })),
        });
      }
      return attrId;
    }
    case "Batch": {
      const item = await itemOf(tx, str(doc.item));
      const data = {
        code: name, itemCode: str(doc.item), itemId: item?.id ?? null, itemName: textOrNull(doc.item_name), manufacturingDate: dateOrNull(doc.manufacturing_date),
        batchQty: dec(doc.batch_qty), stockUom: textOrNull(doc.stock_uom), useBatchwiseValuation: str(doc.use_batchwise_valuation) === "1", legacy: json(doc),
        updatedBy: user.email,
      };
      return id
        ? (await tx.purchaseBatch.update({ where: { id }, data, select: { id: true } })).id
        : (await tx.purchaseBatch.create({ data: { ...data, createdBy: user.email }, select: { id: true } })).id;
    }
    case "Serial No": {
      const [item, wh] = await Promise.all([
        itemOf(tx, str(doc.item_code)),
        str(doc.warehouse) ? tx.purchaseWarehouse.findUnique({ where: { code: str(doc.warehouse) }, select: { id: true } }) : null,
      ]);
      // The importer's columns (migrate/stock-build.ts), so a Serial No saved here reads as an imported one.
      const data = {
        code: name, itemCode: str(doc.item_code), itemId: item?.id ?? null, warehouseCode: textOrNull(doc.warehouse), warehouseId: wh?.id ?? null,
        batchNo: textOrNull(doc.batch_no), itemName: textOrNull(doc.item_name), description: textOrNull(doc.description), itemGroup: textOrNull(doc.item_group),
        purchaseDocumentType: textOrNull(doc.purchase_document_type), purchaseDocumentNo: textOrNull(doc.purchase_document_no),
        purchaseDate: dateOrNull(doc.purchase_date), purchaseTime: textOrNull(doc.purchase_time), purchaseRate: dec(doc.purchase_rate),
        deliveryDocumentType: textOrNull(doc.delivery_document_type), deliveryDocumentNo: textOrNull(doc.delivery_document_no),
        deliveryDate: dateOrNull(doc.delivery_date), deliveryTime: textOrNull(doc.delivery_time), customerCode: textOrNull(doc.customer),
        customerName: textOrNull(doc.customer_name), salesInvoice: textOrNull(doc.sales_invoice), companyCode: str(doc.company), status: str(doc.status),
        isScrap: str(doc.custom_is_scrap) === "1", length: textOrNull(doc.custom_length), width: textOrNull(doc.custom_width), weight: textOrNull(doc.custom_weight),
        defects: textOrNull(doc.custom_defects), colorCode: textOrNull(doc.custom_color_code), thickness: textOrNull(doc.custom_thickness),
        grade: textOrNull(doc.custom_grade), remarks: textOrNull(doc.custom_remarks), legacy: json(doc), updatedBy: user.email,
      };
      return id
        ? (await tx.purchaseSerialNo.update({ where: { id }, data, select: { id: true } })).id
        : (await tx.purchaseSerialNo.create({ data: { ...data, createdBy: user.email }, select: { id: true } })).id;
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Deleting.

/**
 * Why the record may not be deleted (on_trash, and Frappe's linked-document check), or null; undefined
 * when the DocType is not one of these.
 */
export async function stockMasterDeleteRefusal(tx: Tx, doctype: string, name: string): Promise<string | null | undefined> {
  const linked = (other: string, value: string) => `Cannot delete or cancel because ${doctype} ${name} is linked with ${other} ${value}`;
  const first = async (sql: Prisma.Sql) => (await tx.$queryRaw<{ v: string }[]>(sql))[0]?.v ?? null;
  switch (doctype) {
    case "Warehouse": {
      const bin = await tx.purchaseBin.findFirst({
        where: { warehouseCode: name, OR: [{ actualQty: { not: 0 } }, { reservedQty: { not: 0 } }, { orderedQty: { not: 0 } }, { indentedQty: { not: 0 } }, { projectedQty: { not: 0 } }, { plannedQty: { not: 0 } }] },
        select: { itemCode: true },
      });
      if (bin) return `Warehouse ${name} can not be deleted as quantity exists for Item ${bin.itemCode}`;
      if (await tx.purchaseStockLedgerEntry.findFirst({ where: { warehouseCode: name }, select: { id: true } })) return "Warehouse can not be deleted as stock ledger entry exists for this warehouse.";
      if (await tx.purchaseWarehouse.findFirst({ where: { parentCode: name }, select: { id: true } })) return "Child warehouse exists for this warehouse. You can not delete this warehouse.";
      const checks: [string, Prisma.Sql][] = [
        ["Purchase Order", Prisma.sql`SELECT o.number AS v FROM purchase_order_items i JOIN purchase_orders o ON o.id = i.order_id JOIN purchase_warehouses w ON w.id = i.warehouse_id WHERE w.code = ${name} LIMIT 1`],
        ["Purchase Order", Prisma.sql`SELECT o.number AS v FROM purchase_orders o JOIN purchase_warehouses w ON w.id = o.set_warehouse_id WHERE w.code = ${name} LIMIT 1`],
        ["Purchase Receipt", Prisma.sql`SELECT r.number AS v FROM purchase_receipt_items i JOIN purchase_receipts r ON r.id = i.receipt_id WHERE i.warehouse_code = ${name} LIMIT 1`],
        ["Material Request", Prisma.sql`SELECT m.number AS v FROM purchase_material_request_items i JOIN purchase_material_requests m ON m.id = i.request_id WHERE i.warehouse_code = ${name} LIMIT 1`],
        ["Item", Prisma.sql`SELECT it.code AS v FROM purchase_item_defaults d JOIN purchase_items it ON it.id = d.item_id JOIN purchase_warehouses w ON w.id = d.default_warehouse_id WHERE w.code = ${name} LIMIT 1`],
        ["Serial No", Prisma.sql`SELECT code AS v FROM purchase_serial_nos WHERE warehouse_code = ${name} LIMIT 1`],
      ];
      for (const [other, sql] of checks) {
        const v = await first(sql);
        if (v) return linked(other, v);
      }
      return null;
    }
    case "UOM": {
      const checks: [string, Prisma.Sql][] = [
        ["Item", Prisma.sql`SELECT code AS v FROM purchase_items WHERE stock_uom = ${name} OR purchase_uom = ${name} LIMIT 1`],
        ["Item", Prisma.sql`SELECT it.code AS v FROM purchase_item_uom_conversions c JOIN purchase_items it ON it.id = c.item_id WHERE c.uom = ${name} LIMIT 1`],
        ["Purchase Order", Prisma.sql`SELECT o.number AS v FROM purchase_order_items i JOIN purchase_orders o ON o.id = i.order_id WHERE i.uom = ${name} OR i.stock_uom = ${name} LIMIT 1`],
        ["UOM Conversion Factor", Prisma.sql`SELECT erpnext_name AS v FROM purchase_documents WHERE doctype = 'UOM Conversion Factor' AND (legacy->>'from_uom' = ${name} OR legacy->>'to_uom' = ${name}) LIMIT 1`],
      ];
      for (const [other, sql] of checks) {
        const v = await first(sql);
        if (v) return linked(other, v);
      }
      return null;
    }
    case "Item Attribute": {
      const v = await first(Prisma.sql`SELECT i.code AS v FROM purchase_item_variant_attributes va JOIN purchase_items i ON i.id = va.item_id WHERE va.attribute = ${name} LIMIT 1`);
      return v ? linked("Item", v) : null;
    }
    case "Batch": {
      const sle = await first(Prisma.sql`SELECT voucher_no AS v FROM purchase_stock_ledger_entries WHERE batch_no = ${name} LIMIT 1`);
      if (sle) return linked("Stock Ledger Entry", sle);
      const sn = await first(Prisma.sql`SELECT code AS v FROM purchase_serial_nos WHERE batch_no = ${name} LIMIT 1`);
      return sn ? linked("Serial No", sn) : null;
    }
    case "Serial No": {
      // serial_no.py on_trash: used in a stock transaction (an uncancelled ledger entry naming it).
      const rows = await tx.$queryRaw<{ serial_no: string | null }[]>`
        SELECT s.serial_no FROM purchase_stock_ledger_entries s JOIN purchase_serial_nos n ON n.code = ${name}
        WHERE s.item_code = n.item_code AND s.is_cancelled = false AND s.serial_no ILIKE ${`%${name}%`}`;
      const used = rows.some((r) => (r.serial_no ?? "").split(/[\n,]/).map((x) => x.trim().toUpperCase()).includes(name.toUpperCase()));
      return used ? `Cannot delete Serial No ${name}, as it is used in stock transactions` : null;
    }
    default:
      return undefined;
  }
}

/**
 * Deletes the record where its table is not the screen's own row store, with the ERP's action_log row
 * (server/audit.ts) as every permanent delete; false when doc-save's own delete applies.
 */
export async function deleteStockMaster(tx: Tx, doctype: string, id: string, name: string): Promise<boolean> {
  if (doctype === "UOM") {
    await tx.purchaseUom.delete({ where: { name } });
  } else if (doctype === "Item Attribute") {
    await tx.purchaseItemAttribute.delete({ where: { id } });
  } else if (doctype === "Warehouse") {
    // on_trash: its empty Bins go with it; then the tree is numbered again.
    await tx.purchaseBin.deleteMany({ where: { warehouseCode: name } });
    await tx.purchaseWarehouse.delete({ where: { id } });
    await renumberWarehouses(tx);
  } else return false;
  await logPurchaseDelete(tx, doctype, name, id);
  return true;
}

// ---------------------------------------------------------------------------------------------
// The Warehouse form's own buttons (warehouse.js, as served 30-11-2026).

/**
 * "Convert to Group" / "Convert to Ledger" (warehouse.py convert_to_group_or_ledger) and "Enable" / "Disable" (sets
 * Disabled and saves): one transaction, the old refusals, the record's stamps moved as a save moves them.
 */
export async function warehouseButton(user: PurchaseUser, id: string, action: "warehouseConvert" | "warehouseToggle"): Promise<ActionResult<{ id: string; name: string; modified: string }>> {
  const out = await db.$transaction(async (tx) => {
    const w = await tx.purchaseWarehouse.findUnique({ where: { id }, select: { id: true, code: true, isGroup: true, disabled: true, legacy: true } });
    if (!w) return { error: "This Warehouse no longer exists." };
    const stamp = siteDateTime();
    const legacy = (w.legacy ?? {}) as Record<string, unknown>;
    if (action === "warehouseConvert") {
      const hasChild = !!(await tx.purchaseWarehouse.findFirst({ where: { parentCode: w.code }, select: { id: true } }));
      const hasSle = !!(await tx.purchaseStockLedgerEntry.findFirst({ where: { warehouseCode: w.code }, select: { id: true } }));
      if (w.isGroup && hasChild) return { error: "Warehouses with child nodes cannot be converted to ledger" };
      if (w.isGroup && hasSle) return { error: "Warehouses with existing transaction can not be converted to ledger." };
      if (!w.isGroup && hasSle) return { error: "Warehouses with existing transaction can not be converted to group." };
      await tx.purchaseWarehouse.update({
        where: { id }, data: { isGroup: !w.isGroup, legacy: json({ ...legacy, is_group: w.isGroup ? "0" : "1", modified: stamp, modified_by: user.email }) },
      });
    } else {
      await tx.purchaseWarehouse.update({
        where: { id }, data: { disabled: !w.disabled, legacy: json({ ...legacy, disabled: w.disabled ? "0" : "1", modified: stamp, modified_by: user.email }) },
      });
    }
    return { value: { id, name: w.code, modified: stamp } };
  });
  return "error" in out ? { ok: false, error: out.error! } : { ok: true, value: out.value! };
}
