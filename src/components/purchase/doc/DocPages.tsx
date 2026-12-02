// The pages of a Stock screen drawn from its definition (owner, 24-11-2026: "make all these
// remainings"): its list (doc/DocList, the old list view), one record (the old form: editable for
// the masters of Items and Pricing, read-only for the transactions), and a new record. Server
// components; each starts with purchasePageGate("stock") (CLAUDE.md, seams). The Buying masters'
// lists are drawn here too (screens.ts MASTER_SCREENS, owner 25-11-2026), behind their own gate.

import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight, Printer } from "lucide-react";
import { OrderFooter } from "@/components/purchase/activity/OrderFooter";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { purchaseCan } from "@/lib/purchase/access";
import { loadDocActivity } from "@/lib/purchase/doc/activity";
import { amendDoc, duplicateDoc, newDoc } from "@/lib/purchase/doc/doc-save";
import { defaultLetterHead, stockEntryFromMaterialRequest, stockEntryFromReceipt } from "@/lib/purchase/stock/stock-entry";
import { materialRequestFromStockEntry } from "@/lib/purchase/stock/stock-txn-maps";
import { db } from "@/lib/purchase/server/db";
import type { DoctypeLayout, LayoutField } from "@/lib/purchase/doc/layout";
import { linkHrefs } from "@/lib/purchase/doc/link-hrefs";
import { adjacentDocs, currencyDisplays, currencyOfField, listDocs, loadDoc, siteMoment } from "@/lib/purchase/doc/list-data";
import {
  countLabel, docIndicator, docListParams, isEstimatedCount, isValueField, listCell, listColumns, NUMERIC_TYPES, parseDocListQuery, sortOptions,
  standardFilters, type ListColumnView,
} from "@/lib/purchase/doc/list-view";
import { formButtons, LINK_LOOKUP } from "@/lib/purchase/doc/master-form";
import { childLayoutsOf, DOC_SCREENS, layoutOf, screenOf as screenOfDoctype, type DocScreen } from "@/lib/purchase/doc/screens";
import { bulkEditFields } from "@/lib/purchase/doc/bulk-edit";
import type { BulkSpec } from "./DocBulkDialog";
import { SETTINGS_NOTE } from "@/lib/purchase/doc/screens-stock";
import { StockSettingsUse } from "./StockMasterPages";
import { displayValue } from "@/lib/purchase/doc/values";
import { formatCurrency, formatDateTime } from "@/lib/purchase/format";
import { likesOf, NO_LIKES } from "@/lib/purchase/likes";
import { openAssignments } from "@/lib/purchase/collab/assignments";
import { savedFilters, tagsOf } from "@/lib/purchase/collab/tags";
import { RecordSidebar } from "@/components/purchase/collab/FormSidebar";
import { recordAttachments } from "@/lib/purchase/orders/attachments";
import type { ListField, ListFieldType } from "@/lib/purchase/orders/list";
import { PURCHASE_API_ROOT, PURCHASE_PATHS } from "@/lib/purchase/routes";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { DocEditor } from "./DocEditor";
import { DocList, type DocListRow, type DocListStandardFilter } from "./DocList";
import { DocumentView } from "./DocumentView";
import { Connections } from "./Connections";
import { deliveryNoteConnections, materialRequestConnections } from "@/lib/purchase/stock/txn-connections";
import { IndicatorPill } from "./IndicatorPill";

type Params = Record<string, string | string[] | undefined>;
type Doc = Record<string, unknown>;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** The filter builder's fields: ID, the DocType's value fields, then Frappe's standard ones. */
function filterFieldsOf(l: DoctypeLayout): ListField[] {
  const typeOf = (f: LayoutField): ListFieldType =>
    f.fieldtype === "Link" || f.fieldtype === "Dynamic Link" ? "link"
      : f.fieldtype === "Select" ? "select"
      : f.fieldtype === "Date" ? "date"
      : f.fieldtype === "Datetime" ? "datetime"
      : f.fieldtype === "Percent" ? "percent"
      : NUMERIC_TYPES.has(f.fieldtype) || f.fieldtype === "Check" ? "number"
      : "data";
  const out: ListField[] = [{ key: "name", label: "ID", type: "data" }];
  const seen = new Set(["name"]);
  for (const f of l.fields) {
    if (!isValueField(f) || f.hidden || seen.has(f.fieldname)) continue;
    seen.add(f.fieldname);
    out.push({ key: f.fieldname, label: f.label ?? f.fieldname, type: typeOf(f), options: f.fieldtype === "Select" ? (f.options ?? "").split("\n").filter(Boolean) : undefined });
  }
  out.push(
    { key: "owner", label: "Created By", type: "link" },
    { key: "modified_by", label: "Last Updated By", type: "link" },
    { key: "creation", label: "Created On", type: "datetime" },
    { key: "modified", label: "Last Updated On", type: "datetime" },
    { key: "_liked_by", label: "Liked By", type: "data" },
    { key: "_assign", label: "Assigned To", type: "data" },
    { key: "_user_tags", label: "Tags", type: "data" },
  );
  return out;
}

/** The comments the old row counted (_comments, the cache its list read). */
function commentCount(doc: Doc): number {
  try {
    const c = JSON.parse(str(doc._comments) || "[]") as unknown;
    return Array.isArray(c) ? c.length : 0;
  } catch {
    return 0;
  }
}

/** The list (the old list view) of a screen. */
export async function DocListPage({ screen, searchParams, views }: { screen: DocScreen; searchParams: Params; views?: { label: string; href: string; active: boolean }[] }) {
  const gate = await purchasePageGate(screen.gate ?? "stock");
  const user = gate.user!;
  const canWrite = (screen.editable || !!screen.ownForm) && purchaseCan(user, screen.write ?? "stock");
  const quickEntry = canWrite ? screen.quickEntry : undefined;
  const l = layoutOf(screen);
  const defaults = { sort: screen.sort.field, order: screen.sort.order };
  const q = parseDocListQuery(l, searchParams, defaults);
  const [{ rows, total }, currencies] = await Promise.all([listDocs(screen, q), currencyDisplays()]);
  const ids = rows.map((r) => r.id);
  const [likes, assigned, tags, saved] = await Promise.all([
    likesOf(screen.key, ids, user.email),
    openAssignments(screen.doctype, ids),
    tagsOf(screen.doctype, ids),
    savedFilters(screen.doctype, user),
  ]);
  const columns = listColumns(l, { hideNameColumn: screen.hideNameColumn, settings: screen.listSettings });
  const format = (f: LayoutField, v: unknown, doc: Doc) => {
    if (f.fieldtype !== "Currency") return displayValue(f, v);
    const code = currencyOfField(f, doc, "INR");
    const c = currencies[code];
    return formatCurrency(Number(v), { symbol: c?.symbol ?? code, fractionUnits: c?.fractionUnits });
  };
  const titleField = l.titleField;
  const view: DocListRow[] = rows.map(({ id, doc }) => {
    const modified = siteMoment(doc.modified) ?? new Date(0);
    return {
      id,
      name: str(doc.name),
      subject: (titleField && str(doc[titleField])) || str(doc.name),
      indicator: docIndicator(l, doc),
      docstatus: Number(doc.docstatus ?? 0) || 0,
      cells: columns.map((c) => (c.kind === "field" && c.field ? listCell(c.field, doc, format) : null)),
      comments: commentCount(doc),
      modified: modified.toISOString(),
      // A record that keeps no stamps (a UOM: typed columns only) shows none, not 1970.
      modifiedTitle: doc.modified ? formatDateTime(modified) : "",
      likes: likes[id] ?? NO_LIKES,
      assignees: assigned[id] ?? [],
      tags: tags[id] ?? [],
    };
  });
  const standard: DocListStandardFilter[] = standardFilters(l).map((s) => ({ ...s, lookup: s.fieldtype === "Link" ? LINK_LOOKUP[s.options ?? ""] ?? null : null }));
  const columnView: ListColumnView[] = columns.map((c) => ({ kind: c.kind, label: c.label, from: c.from, numeric: Boolean(c.field && NUMERIC_TYPES.has(c.field.fieldtype)) }));
  const params = docListParams({ ...q, limit: q.pageLength, exact: false }, defaults).toString();
  return (
    <DocList
      doctype={screen.doctype}
      crumbs={screen.card === "Buying" ? ["Buying"] : ["Stock", screen.card]}
      basePath={screen.path}
      likeKind={screen.key}
      viewer={user.email}
      canLike={purchaseCan(user, "like")}
      canDelete={canWrite && screen.deletable !== false}
      newHref={canWrite && !quickEntry ? `${screen.path}/new` : null}
      quickEntry={quickEntry}
      openQuickEntry={Boolean(quickEntry) && searchParams.new === "1"}
      columns={columnView}
      rows={view}
      total={total}
      countText={countLabel(view.length, total, q.exact)}
      estimated={isEstimatedCount(total, q.exact)}
      query={q}
      defaults={defaults}
      standard={standard}
      filterFields={filterFieldsOf(l)}
      sortOptions={sortOptions(l)}
      exportHref={`${PURCHASE_API_ROOT}/doc-export/${screen.key}${params ? `?${params}` : ""}`}
      views={views}
      now={new Date().toISOString()}
      groupFields={groupFieldsOf(l)}
      saved={saved}
      canGlobal={purchaseCan(user, "manage")}
      bulk={bulkSpecOf(screen, canWrite)}
    />
  );
}

/**
 * Actions › Edit, Print, Submit, Cancel on a list drawn from its definition (final audit, 30-11-2026): Edit, Submit
 * and Cancel on the DocTypes entered here (through each record's own save), Print (Standard) on every Stock screen.
 */
function bulkSpecOf(screen: DocScreen, canWrite: boolean): BulkSpec | null {
  const own = DOC_SCREENS.includes(screen);
  if (!own) return null;
  const l = layoutOf(screen);
  const entered = screen.editable && canWrite;
  return {
    key: screen.key,
    editFields: entered
      ? bulkEditFields(l).map((f) => ({ fieldname: f.fieldname, label: f.label ?? f.fieldname, fieldtype: f.fieldtype, options: f.options, lookup: f.fieldtype === "Link" ? LINK_LOOKUP[f.options ?? ""] ?? null : null }))
      : [],
    submittable: entered && l.isSubmittable,
    printBase: `${PURCHASE_API_ROOT}/doc-print-multi/${screen.path.replace(/^\/purchase\//, "")}`,
  };
}

/**
 * A submitted record's Create ▾ (material_request.js refresh): what each purpose of a Material Request
 * made from it. Only what this ERP enters is offered (Request for Quotation, Supplier Quotation, Work
 * Order and Pick List are not entered here — docs/12 §8, decision 2).
 */
function createMenuOf(screen: DocScreen, doc: Doc, name: string): { label: string; href: string }[] {
  if (screen.doctype !== "Material Request") return [];
  if (Number(doc.per_ordered ?? 0) >= 100) return [];
  const type = str(doc.material_request_type);
  const q = encodeURIComponent(name);
  // The Stock Entry made from a request is offered once Stock Entry is entered here.
  const entries = screenOfDoctype("Stock Entry")?.editable === true;
  if (type === "Purchase") return [{ label: "Purchase Order", href: `${PURCHASE_PATHS.orderNew}?material_request=${q}` }];
  if (type === "Material Issue" && entries) return [{ label: "Issue Material", href: `${PURCHASE_PATHS.stockEntries}/new?material_request=${q}` }];
  if (type === "Material Transfer" && entries) return [{ label: "Material Transfer", href: `${PURCHASE_PATHS.stockEntries}/new?material_request=${q}` }];
  if (type === "Customer Provided" && entries) return [{ label: "Material Receipt", href: `${PURCHASE_PATHS.stockEntries}/new?material_request=${q}` }];
  return [];
}

/**
 * A submitted stock document's View ▾ (stock_controller.js show_stock_ledger): the Stock Ledger report
 * for this voucher, from its posting date. Accounting Ledger is not offered: this module keeps no
 * accounts (docs/12 §8, decision 3).
 */
function viewMenuOf(screen: DocScreen, doc: Doc, name: string): { label: string; href: string }[] {
  // Stock Reconciliation is a StockController form too (stock_reconciliation.js; final audit, 30-11-2026).
  if (screen.doctype !== "Stock Entry" && screen.doctype !== "Stock Reconciliation") return [];
  const q = new URLSearchParams({ voucher_no: name, company: str(doc.company), from_date: str(doc.posting_date), to_date: str(doc.modified).slice(0, 10) || str(doc.posting_date) });
  return [{ label: "Stock Ledger", href: `${PURCHASE_PATHS.stockLedger}?${q}` }];
}

/** Edit Filters' fields: the DocType's Select, Link, Data, Int and Check fields (list_sidebar_group_by.js). */
const GROUP_TYPES = new Set(["Select", "Link", "Data", "Int", "Check"]);
function groupFieldsOf(l: DoctypeLayout) {
  const seen = new Set<string>();
  return l.fields.flatMap((f) => {
    if (!GROUP_TYPES.has(f.fieldtype) || seen.has(f.fieldname)) return [];
    seen.add(f.fieldname);
    return [{ fieldname: f.fieldname, label: f.label ?? f.fieldname, fieldtype: f.fieldtype }];
  });
}

/** One record: the old form, editable for a master, read-only for a transaction. */
export async function DocRecordPage({ screen, id }: { screen: DocScreen; id: string }) {
  // The screen's own area: Stock's, or the buyers' for a Buying master (Supplier Group; the final audit, 30-11-2026).
  const gate = await purchasePageGate(screen.gate ?? "stock");
  const loaded = await loadDoc(screen, id);
  if (!loaded) notFound();
  const l = layoutOf(screen);
  const children = childLayoutsOf(screen);
  // The Connections tab of a Material Request and a Delivery Note (their dashboards; final audit, 30-11-2026).
  const connections =
    screen.doctype === "Material Request" ? await materialRequestConnections(db, loaded.name)
      : screen.doctype === "Delivery Note" ? await deliveryNoteConnections(db, loaded.name)
      : null;
  const tabContent = connections ? { Connections: <Connections groups={connections} /> } : undefined;
  const [{ prev, next }, activity, hrefs, assigned, tags, attachments, likes] = await Promise.all([
    adjacentDocs(screen, id),
    loadDocActivity(screen.doctype, loaded.name, loaded.stamps),
    linkHrefs(l, loaded.doc, children),
    openAssignments(screen.doctype, [loaded.id]),
    tagsOf(screen.doctype, [loaded.id]),
    recordAttachments(screen.doctype, loaded.id),
    likesOf(screen.key, [loaded.id], gate.user?.email ?? ""),
  ]);
  const viewer = gate.user?.email ?? "";
  // The old form's left column (collab/FormSidebar.tsx).
  const sidebar = (
    <RecordSidebar
      doctype={screen.doctype}
      recordId={loaded.id}
      segment={screen.path.replace(/^\/purchase\//, "")}
      likeKind={screen.key}
      likes={likes[loaded.id] ?? NO_LIKES}
      canLike={purchaseCan(gate.user, "like")}
      viewer={viewer}
      canEdit={purchaseCan(gate.user, screen.gate ?? "stock")}
      canAttach={purchaseCan(gate.user, "attach")}
      assignees={assigned[loaded.id] ?? []}
      tags={tags[loaded.id] ?? []}
      attachments={attachments}
      commentCount={activity.items.filter((i) => i.type === "comment").length}
      created={activity.created}
      edited={activity.edited}
    />
  );
  const footer = (
    <OrderFooter
      orderId={loaded.id}
      items={activity.items}
      created={activity.created}
      edited={activity.edited}
      viewer={{ email: gate.user?.email ?? "", isAdmin: gate.tier === "ADMIN" }}
      canComment={false}
    />
  );
  if (screen.editable) {
    return (
      <>
        <DocEditor
          key={str(loaded.doc.modified)}
          screenKey={screen.key}
          doctype={screen.doctype}
          card={screen.card}
          listPath={screen.path}
          id={loaded.id}
          initial={loaded.doc}
          modified={str(loaded.doc.modified)}
          layout={l}
          childLayouts={children}
          prev={prev}
          next={next}
          buttons={formButtons(screen.doctype, loaded.name, { itemGroups: PURCHASE_PATHS.itemGroups, items: PURCHASE_PATHS.items, itemPrices: PURCHASE_PATHS.itemPrices }, loaded.doc)}
          hrefs={Object.fromEntries(hrefs)}
          canWrite={purchaseCan(gate.user, screen.write ?? "stock")}
          printHref={`${screen.path}/${encodeURIComponent(loaded.id)}/print`}
          create={createMenuOf(screen, loaded.doc, loaded.name)}
          module={screen.card === "Buying" ? "Buying" : "Stock"}
          view={viewMenuOf(screen, loaded.doc, loaded.name)}
          sidebar={sidebar}
          footer={footer}
          tabContent={tabContent}
        />
      </>
    );
  }
  const indicator = docIndicator(l, loaded.doc);
  const title = (l.titleField && str(loaded.doc[l.titleField])) || loaded.name;
  return (
    <>
      <PageHeader
        crumbs={["Stock", screen.doctype, loaded.name]}
        title={title}
        badge={indicator ? <IndicatorPill label={indicator.label} colour={indicator.colour} /> : undefined}
        actions={
          <div className="flex items-center gap-1.5">
            {/* The printer icon (Standard), on the read-only transactions too (final audit, 30-11-2026). */}
            {Number(loaded.doc.docstatus ?? 0) !== 2 && (
              <Link href={`${screen.path}/${encodeURIComponent(loaded.id)}/print`} className="po-btn-secondary" title="Print" aria-label="Print"><Printer className="h-4 w-4" /></Link>
            )}
            {prev ? <Link href={`${screen.path}/${encodeURIComponent(prev)}`} className="po-btn-secondary" title="Previous Document" aria-label="Previous Document"><ChevronLeft className="h-4 w-4" /></Link> : null}
            {next ? <Link href={`${screen.path}/${encodeURIComponent(next)}`} className="po-btn-secondary" title="Next Document" aria-label="Next Document"><ChevronRight className="h-4 w-4" /></Link> : null}
          </div>
        }
      />
      <div className="flex items-start gap-5">
        <aside className="hidden w-[200px] shrink-0 lg:block" aria-label="Form sidebar">{sidebar}</aside>
        <div className="min-w-0 flex-1">
          {SETTINGS_NOTE[screen.doctype] ? <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">{SETTINGS_NOTE[screen.doctype]}</p> : null}
          <section className="po-card">
            <DocumentView
              layout={l}
              doc={loaded.doc}
              options={{
                currency: str(loaded.doc.currency) || "INR",
                href: (_table, f, value) => (f.options ? hrefs.get(`${f.options}\u0000${value}`) ?? null : null),
                tabContent,
              }}
            />
          </section>
          {screen.doctype === "Stock Settings" ? <StockSettingsUse /> : null}
          {footer}
        </div>
      </div>
    </>
  );
}

/** A new record, with the values the page was opened with (Frappe's route options), a copy (?duplicate=) or an amendment (?amend=). */
export async function DocNewPage({ screen, searchParams }: { screen: DocScreen; searchParams: Params }) {
  const gate = await purchasePageGate(screen.gate ?? "stock");
  if (!screen.editable || !purchaseCan(gate.user, screen.write ?? "stock")) notFound();
  const { amend, duplicate, ...rest } = searchParams;
  const prefill = Object.fromEntries(Object.entries(rest).flatMap(([k, v]) => (typeof v === "string" ? [[k, v.slice(0, 140)]] : [])));
  const l = layoutOf(screen);
  const { material_request: fromRequest, purchase_receipt: fromReceipt, from_stock_entry: fromEntry, ...plain } = prefill;
  let initial = typeof amend === "string" ? await amendDoc(screen, amend) : typeof duplicate === "string" ? await duplicateDoc(screen, duplicate) : newDoc(screen, plain);
  if (!initial) notFound();
  // Create › Issue Material / Material Transfer / Material Receipt on a request (make_stock_entry).
  // …and Create › Make Stock Entry on a receipt (purchase_receipt.py make_stock_entry).
  if (screen.doctype === "Stock Entry" && (fromRequest || fromReceipt) && typeof amend !== "string" && typeof duplicate !== "string") {
    const made = fromReceipt ? await stockEntryFromReceipt(db, fromReceipt, initial) : await stockEntryFromMaterialRequest(db, fromRequest!, initial);
    if ("error" in made) {
      return (
        <section className="po-card p-8 text-center text-sm text-gray-700">
          <p className="font-medium">{String(made.error)}</p>
          <Link href={screen.path} className="mt-3 inline-block font-medium text-brand-700 hover:underline">Back to the list</Link>
        </section>
      );
    }
    initial = made;
  }
  // A field whose default is "user" is the signed-in user (Frappe's get_default_value: a Quality Inspection's
  // Inspected By; final audit, 30-11-2026).
  for (const f of l.fields) if ((f.default === "user" || f.default === "__user") && (!initial[f.fieldname] || initial[f.fieldname] === f.default)) initial[f.fieldname] = gate.user?.email ?? "";
  // A Stock Entry's Create › Material Request (stock_entry.js; final audit, 30-11-2026).
  if (screen.doctype === "Material Request" && fromEntry && typeof amend !== "string" && typeof duplicate !== "string") {
    const made = await materialRequestFromStockEntry(db, fromEntry, initial);
    if ("error" in made) notFound();
    initial = made as Doc;
  }
  // The company's default letter head (Frappe's default Letter Head on a new document).
  if (l.fields.some((f) => f.fieldname === "letter_head") && !initial.letter_head && initial.company) initial.letter_head = (await defaultLetterHead(db, String(initial.company))) || undefined;
  return (
    <DocEditor
      key={typeof amend === "string" ? `a${amend}` : typeof duplicate === "string" ? `d${duplicate}` : "new"}
      screenKey={screen.key}
      doctype={screen.doctype}
      card={screen.card}
      listPath={screen.path}
      id={null}
      initial={initial}
      modified={null}
      layout={l}
      childLayouts={childLayoutsOf(screen)}
      prev={null}
      next={null}
      buttons={formButtons(screen.doctype, null, { itemGroups: PURCHASE_PATHS.itemGroups, items: PURCHASE_PATHS.items, itemPrices: PURCHASE_PATHS.itemPrices })}
      hrefs={{}}
      canWrite
    />
  );
}
