// Quality Inspection, entered here (final audit, 30-11-2026; docs/purchase/16). ERPNext 14.92.14's
// quality_inspection.py and stock_controller.py, run as they were (the pure parts: quality-inspection-rules.ts):
//   * validate: the reference must be a document this module holds (Purchase Receipt or Stock Entry) and not
//     cancelled; readings from the item's Quality Inspection Template when none are given; each reading's
//     status and the inspection's (inspect_and_set_status); before submit every reading needs a status;
//   * submit and cancel (update_qc_reference): the reference's rows of this item get (or lose) this inspection
//     in their Quality Inspection column, and the reference's Last Updated On moves (an open form of it must
//     be refreshed before it is saved again);
//   * the receipt's Create › Quality Inspection(s) (make_quality_inspections): one draft per chosen row.
// Server-only; runs inside the caller's transaction.
import "server-only";
import { Prisma } from "@prisma/client";
import { dec, int, text } from "../migrate/convert";
import { inspectAndSetStatus, inspectionRefusal, QI_REFERENCE_TYPES, QI_ROW_TABLE, QualityInspectionError, readingsStatusRefusal } from "./quality-inspection-rules";

type Tx = Prisma.TransactionClient;
type Doc = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const rowsOf = (v: unknown): Doc[] => (Array.isArray(v) ? (v as Doc[]) : []);
const refuse = (m: string): never => {
  throw new QualityInspectionError(m);
};

/** The reference document's docstatus (null: not found). */
async function referenceStatus(tx: Tx, type: string, name: string): Promise<number | null> {
  const t = QI_ROW_TABLE[type];
  if (!t) return null;
  const [r] = await tx.$queryRaw<{ ds: string }[]>`SELECT doc_status::text AS ds FROM ${Prisma.raw(`"${t.parentTable}"`)} WHERE number = ${name} LIMIT 1`;
  return r ? ({ Draft: 0, Submitted: 1, Cancelled: 2 } as Record<string, number>)[r.ds] ?? 0 : null;
}

/** get_item_specification_details: the readings of the item's template (a Quality Inspection Template here). */
async function templateReadings(tx: Tx, template: string): Promise<Doc[]> {
  const [t] = await tx.$queryRaw<{ legacy: Doc | null }[]>`SELECT legacy FROM purchase_documents WHERE doctype = 'Quality Inspection Template' AND erpnext_name = ${template} LIMIT 1`;
  return rowsOf(t?.legacy?.item_quality_inspection_parameter).map((p, i) => ({
    __islocal: 1, name: Math.random().toString(36).slice(2, 12), idx: i + 1, docstatus: 0,
    specification: p.specification ?? "", parameter_group: p.parameter_group ?? "", value: p.value ?? "", numeric: num(p.numeric),
    min_value: num(p.min_value), max_value: num(p.max_value), formula_based_criteria: num(p.formula_based_criteria), acceptance_formula: p.acceptance_formula ?? "",
    status: "Accepted",
  }));
}

/** validate (and before_submit). */
export async function validateQualityInspection(tx: Tx, doc: Doc): Promise<void> {
  const type = str(doc.reference_type);
  if (!(QI_REFERENCE_TYPES as readonly string[]).includes(type)) refuse(`Reference Type ${type || "(empty)"} is not held in this module: an inspection here references a Purchase Receipt or a Stock Entry.`);
  const status = await referenceStatus(tx, type, str(doc.reference_name));
  if (status === null) refuse(`Could not find Reference Name: ${str(doc.reference_name)}`);
  if (status === 2) refuse(`${type} ${str(doc.reference_name)} is cancelled`);
  if (!rowsOf(doc.readings).length && str(doc.item_code)) {
    if (!str(doc.quality_inspection_template)) {
      const [it] = await tx.$queryRaw<{ t: string | null }[]>`SELECT legacy->>'quality_inspection_template' AS t FROM purchase_items WHERE code = ${str(doc.item_code)} LIMIT 1`;
      if (it?.t) doc.quality_inspection_template = it.t;
    }
    if (str(doc.quality_inspection_template)) doc.readings = await templateReadings(tx, str(doc.quality_inspection_template));
  }
  if (rowsOf(doc.readings).length) Object.assign(doc, inspectAndSetStatus(doc).doc);
  if (Number(doc.docstatus) === 1) {
    const why = readingsStatusRefusal(doc);
    if (why) refuse(why);
  }
}

/** update_qc_reference, on submit and on cancel (the inspection already stored with its new docstatus). */
export async function applyQualityInspection(tx: Tx, doc: Doc, who: { stamp: string }): Promise<void> {
  const t = QI_ROW_TABLE[str(doc.reference_type)];
  if (!t || !str(doc.reference_name)) return;
  const submitted = Number(doc.docstatus) === 1;
  const qi = submitted ? str(doc.name) : "";
  const [parent] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM ${Prisma.raw(`"${t.parentTable}"`)} WHERE number = ${str(doc.reference_name)} FOR UPDATE`;
  if (!parent) return;
  const batch = submitted && str(doc.batch_no) ? Prisma.sql`AND c.legacy->>'batch_no' = ${str(doc.batch_no)}` : Prisma.empty;
  const own = !submitted ? Prisma.sql`AND c.legacy->>'quality_inspection' = ${str(doc.name)}` : Prisma.empty;
  const column = str(doc.reference_type) === "Purchase Receipt" ? Prisma.sql`, quality_inspection = ${qi || null}` : Prisma.empty;
  const touched = await tx.$executeRaw`
    UPDATE ${Prisma.raw(`"${t.table}"`)} c SET legacy = COALESCE(c.legacy, '{}'::jsonb) || jsonb_build_object('quality_inspection', ${qi}::text) ${column}
    WHERE c.${Prisma.raw(`"${t.fk}"`)} = ${parent.id} AND c.item_code = ${str(doc.item_code)} ${batch} ${own}`;
  if (touched) {
    await tx.$executeRaw`
      UPDATE ${Prisma.raw(`"${t.parentTable}"`)} SET updated_at = now(), legacy = COALESCE(legacy, '{}'::jsonb) || jsonb_build_object('modified', ${who.stamp}::text)
      WHERE id = ${parent.id}`;
  }
}

/** Writes the inspection and its readings (the importer's columns: migrate/stock-build.ts). */
export async function writeQualityInspection(tx: Tx, id: string | null, name: string, legacy: Doc): Promise<string> {
  const h: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(legacy)) if (!Array.isArray(v)) h[k] = v === null || v === undefined ? null : String(v);
  const DS = { "0": "DRAFT", "1": "SUBMITTED", "2": "CANCELLED" } as const;
  const [item, amended] = await Promise.all([
    tx.purchaseItem.findUnique({ where: { code: h.item_code ?? "" }, select: { id: true } }),
    h.amended_from ? tx.purchaseQualityInspection.findUnique({ where: { number: h.amended_from }, select: { id: true } }) : null,
  ]);
  const data = {
    number: name, namingSeries: h.naming_series ?? "", docStatus: DS[(h.docstatus ?? "0") as keyof typeof DS] ?? "DRAFT", reportDate: new Date(`${h.report_date}T00:00:00Z`),
    status: h.status ?? "", manualInspection: h.manual_inspection === "1", inspectionType: h.inspection_type ?? "", referenceType: h.reference_type ?? "",
    referenceName: h.reference_name ?? "", itemCode: h.item_code ?? "", itemId: item?.id ?? null, itemSerialNo: text(h.item_serial_no), batchNo: text(h.batch_no),
    sampleSize: dec(h.sample_size), itemName: text(h.item_name), description: text(h.description), inspectedBy: text(h.inspected_by), verifiedBy: text(h.verified_by),
    amendedFromId: amended?.id ?? null, legacy: h as Prisma.InputJsonObject, updatedBy: h.modified_by,
  };
  const qid = id
    ? (await tx.purchaseQualityInspection.update({ where: { id }, data, select: { id: true } })).id
    : (await tx.purchaseQualityInspection.create({ data: { ...data, createdBy: h.owner }, select: { id: true } })).id;
  await tx.purchaseQualityInspectionReading.deleteMany({ where: { inspectionId: qid } });
  const rows = rowsOf(legacy.readings).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === null || v === undefined ? null : String(v)])) as Record<string, string | null>);
  if (rows.length) {
    await tx.purchaseQualityInspectionReading.createMany({
      data: rows.map((r) => ({
        erpnextName: r.name!, inspectionId: qid, idx: int(r.idx), specification: r.specification ?? "", status: text(r.status), numeric: r.numeric === "1",
        bagWeight: dec(r.bag_weight), itemStatus: text(r.item_status), legacy: r as Prisma.InputJsonObject,
      })),
    });
  }
  return qid;
}

/**
 * validate_inspection on a receipt's submission: each stock row whose item asks for an inspection before
 * purchase must name a submitted inspection that was not rejected (Stock Settings: Stop and Stop).
 */
export async function receiptInspectionRefusal(tx: Tx, doc: Doc): Promise<string | null> {
  const rows = rowsOf(doc.items);
  const codes = [...new Set(rows.map((r) => str(r.item_code)).filter(Boolean))];
  if (!codes.length) return null;
  const required = new Set(
    (await tx.$queryRaw<{ code: string }[]>`SELECT code FROM purchase_items WHERE code IN (${Prisma.join(codes)}) AND legacy->>'inspection_required_before_purchase' = '1'`).map((r) => r.code),
  );
  if (!required.size) return null;
  const names = rows.map((r) => str(r.quality_inspection)).filter(Boolean);
  const qis = new Map(
    (names.length ? await tx.purchaseQualityInspection.findMany({ where: { number: { in: names } }, select: { number: true, docStatus: true, status: true } }) : []).map((q) => [q.number, q]),
  );
  const DS = { DRAFT: 0, SUBMITTED: 1, CANCELLED: 2 } as const;
  return inspectionRefusal(
    rows.map((r) => {
      const q = qis.get(str(r.quality_inspection));
      return { idx: num(r.idx), itemCode: str(r.item_code), required: required.has(str(r.item_code)), qi: str(r.quality_inspection), qiDocstatus: q ? DS[q.docStatus] : null, qiStatus: q?.status ?? null };
    }),
  );
}
