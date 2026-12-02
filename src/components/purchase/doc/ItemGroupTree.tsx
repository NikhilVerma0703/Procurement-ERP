"use client";

// The Item Group Tree (owner, 24-11-2026), as the old site's tree view drew it (frappe.views.TreeView,
// captured 23-11-2026): "Item Group Tree", Collapse All / Expand All, ⋯ (View List, Refresh), New;
// the root "All Item Groups" open, groups as folders, leaves as files, children in name order. A
// click selects a node and shows its buttons: Edit, Add Child (groups only), Delete. Add Child and New
// ask for the new group's name and whether it is a group ("Group Node"), as the old dialog did.
// Rename is not offered here (docs/14 §3).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen, MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import { deleteDocAction, saveDocAction } from "@/app/purchase/doc-actions";
import { cn } from "@/lib/purchase/cn";
import { ConfirmDialog } from "../form/Grid";
import { CHECKBOX } from "../list/selection";
import { usePopover } from "../ui/usePopover";

export interface TreeNode {
  id: string;
  name: string;
  parent: string | null;
  isGroup: boolean;
}

const byName = (a: TreeNode, b: TreeNode) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });

/**
 * Which tree: Item Group's (the default), or Warehouse's (Stock › Settings, 30-11-2026: warehouse_tree.js —
 * the same view, each node's stock value beside it, and a new node's company taken from its parent).
 */
export interface TreeKind {
  screenKey: "itemGroups" | "warehouses";
  doctype: string;
  crumb: string;
  /** The new node's document, as the tree's dialog saved it. */
  newDoc: (name: string, isGroup: boolean, parent: string) => Record<string, unknown>;
}

export const ITEM_GROUP_TREE: TreeKind = {
  screenKey: "itemGroups",
  doctype: "Item Group",
  crumb: "Stock › Items and Pricing",
  newDoc: (name, isGroup, parent) => ({ __islocal: 1, item_group_name: name, is_group: isGroup ? 1 : 0, parent_item_group: parent }),
};

/** Warehouse's tree: several real warehouses have no parent (only Item Group has one root to keep). */
const WAREHOUSE_TREE: TreeKind = {
  screenKey: "warehouses",
  doctype: "Warehouse",
  crumb: "Stock › Settings",
  newDoc: (name, isGroup, parent) => ({ __islocal: 1, warehouse_name: name, is_group: isGroup ? 1 : 0, parent_warehouse: parent }),
};

/** Which tree, by name (a server page cannot hand a client component a function). */
const TREE_KINDS = { itemGroups: ITEM_GROUP_TREE, warehouses: WAREHOUSE_TREE } as const;

export function ItemGroupTree({ nodes, basePath, listHref, canWrite, tree = "itemGroups", values, newDocExtra }: {
  nodes: TreeNode[]; basePath: string; listHref: string; canWrite: boolean; tree?: keyof typeof TREE_KINDS;
  /** A figure shown beside each node (the Warehouse tree's stock value), by name. */
  values?: Record<string, string>;
  /** Fields a new node takes from its parent (a warehouse's company), by the parent's name. */
  newDocExtra?: Record<string, Record<string, unknown>>;
}) {
  const kind = TREE_KINDS[tree];
  // Item Group's single root ("All Item Groups") is read only and not deleted; a warehouse without a parent is an ordinary one.
  const fixedRoot = tree === "itemGroups";
  const router = useRouter();
  const [busy, start] = useTransition();
  const children = useMemo(() => {
    const m = new Map<string, TreeNode[]>();
    for (const n of nodes) {
      const k = n.parent ?? "";
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(n);
    }
    for (const list of m.values()) list.sort(byName);
    return m;
  }, [nodes]);
  const roots = children.get("") ?? [];
  const [open, setOpen] = useState<Set<string>>(() => new Set(roots.map((r) => r.name)));
  const [selected, setSelected] = useState<string | null>(roots[0]?.name ?? null);
  const [adding, setAdding] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<TreeNode | null>(null);
  const menu = usePopover<HTMLDivElement>();
  const groups = nodes.filter((n) => n.isGroup).map((n) => n.name);
  const selectedNode = nodes.find((n) => n.name === selected) ?? null;

  const toggle = (name: string) => setOpen((s) => {
    const next = new Set(s);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    return next;
  });

  const remove = (n: TreeNode) =>
    start(async () => {
      const r = await deleteDocAction(kind.screenKey, n.id);
      setConfirm(null);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Deleted");
      router.refresh();
    });

  const render = (n: TreeNode, depth: number): React.ReactNode => {
    const kids = children.get(n.name) ?? [];
    const isOpen = open.has(n.name);
    const isRoot = fixedRoot && n.parent === null;
    return (
      <li key={n.id}>
        <div className={cn("group flex items-center gap-2 rounded-md py-1 pr-2", selected === n.name && "bg-gray-100")} style={{ paddingLeft: depth * 20 + 6 }}>
          <button
            type="button"
            className="flex min-w-0 items-center gap-1.5 text-left text-[13px] text-gray-800"
            onClick={() => {
              setSelected(n.name);
              if (n.isGroup) toggle(n.name);
            }}
          >
            {n.isGroup ? (
              <>
                {isOpen ? <ChevronDown className="h-3.5 w-3.5 text-gray-400" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5 text-gray-400" aria-hidden />}
                {isOpen ? <FolderOpen className="h-4 w-4 text-gray-500" aria-hidden /> : <Folder className="h-4 w-4 text-gray-500" aria-hidden />}
              </>
            ) : (
              <>
                <span className="w-3.5" aria-hidden />
                <FileText className="h-4 w-4 text-gray-400" aria-hidden />
              </>
            )}
            <span className="truncate">{n.name}</span>
            {values?.[n.name] ? <span className="ml-2 shrink-0 text-xs text-gray-500">{values[n.name]}</span> : null}
          </button>
          {selected === n.name && (
            <span className="ml-2 inline-flex flex-wrap gap-1">
              {!isRoot && <Link href={`${basePath}/${encodeURIComponent(n.id)}`} className="po-btn-secondary px-2 py-0.5 text-xs">Edit</Link>}
              {canWrite && n.isGroup && (
                <button type="button" className="po-btn-secondary px-2 py-0.5 text-xs" onClick={() => setAdding(n.name)}>Add Child</button>
              )}
              {canWrite && !isRoot && (
                <button type="button" className="po-btn-secondary px-2 py-0.5 text-xs" onClick={() => setConfirm(n)}>Delete</button>
              )}
            </span>
          )}
        </div>
        {n.isGroup && isOpen && kids.length > 0 && <ul>{kids.map((k) => render(k, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="mb-1 text-sm text-gray-500">{kind.crumb}</nav>
          <h1 className="truncate text-2xl font-bold tracking-tight text-pacific-dark">{kind.doctype} Tree</h1>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className="po-btn-secondary" onClick={() => setOpen(new Set())}>Collapse All</button>
          <button type="button" className="po-btn-secondary" onClick={() => setOpen(new Set(groups))}>Expand All</button>
          <div ref={menu.ref} className="relative">
            <button type="button" className="po-btn-secondary px-2" title="Menu" aria-label="Menu" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
              <MoreHorizontal className="h-4 w-4" aria-hidden />
            </button>
            {menu.open && (
              <div role="menu" className="absolute right-0 top-full z-30 mt-1 min-w-[160px] rounded-md border border-gray-200 bg-white py-1 shadow-lg">
                <Link role="menuitem" href={listHref} className="block px-3 py-1.5 text-[13px] text-gray-800 hover:bg-gray-50">View List</Link>
                <button type="button" role="menuitem" className="block w-full px-3 py-1.5 text-left text-[13px] text-gray-800 hover:bg-gray-50" onClick={() => { menu.setOpen(false); router.refresh(); }}>
                  Refresh
                </button>
              </div>
            )}
          </div>
          {canWrite && (
            <button
              type="button"
              className="po-btn-primary"
              onClick={() => setAdding(selectedNode?.isGroup ? selectedNode.name : selectedNode?.parent ?? (fixedRoot ? roots[0]?.name ?? "All Item Groups" : ""))}
            >
              <Plus className="h-4 w-4" aria-hidden /> New
            </button>
          )}
        </div>
      </div>
      <section className="po-card min-h-[300px] p-4">
        <ul className={cn(busy && "opacity-60")}>{roots.map((r) => render(r, 0))}</ul>
      </section>
      {adding !== null && <NewNodeDialog kind={kind} extra={newDocExtra?.[adding] ?? {}} parent={adding} onClose={() => setAdding(null)} onDone={(name) => { setAdding(null); setOpen((s) => new Set([...s, adding])); setSelected(name); router.refresh(); }} />}
      {confirm && <ConfirmDialog message={`Permanently delete ${confirm.name}?`} busy={busy} onNo={() => setConfirm(null)} onYes={() => remove(confirm)} />}
    </>
  );
}

/** The tree's "New Item Group" (or "New Warehouse") dialog: the name and "Group Node", under the chosen parent. */
function NewNodeDialog({ kind, extra, parent, onClose, onDone }: { kind: TreeKind; extra: Record<string, unknown>; parent: string; onClose: () => void; onDone: (name: string) => void }) {
  const [name, setName] = useState("");
  const [isGroup, setIsGroup] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const create = () =>
    start(async () => {
      const r = await saveDocAction(kind.screenKey, { id: null, doc: { ...extra, ...kind.newDoc(name.trim(), isGroup, parent) }, modified: null });
      if (!r.ok) return setError(r.error);
      toast.success("Saved");
      onDone(r.value.name);
    });
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label={`New ${kind.doctype}`}>
      <div className="w-full max-w-md rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
          <h2 className="text-base font-semibold text-gray-900">New {kind.doctype}</h2>
          <button type="button" className="text-gray-400 hover:text-gray-700" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="space-y-3 px-4 py-4">
          <label className="block">
            <span className="mb-1 block text-xs text-gray-600">New {kind.doctype} Name<span className="ml-0.5 text-red-500">*</span></span>
            <input className="po-field-input w-full" value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) create(); }} />
          </label>
          <label className="flex items-start gap-2 text-[13px] text-gray-700">
            <input type="checkbox" className={cn(CHECKBOX, "mt-0.5")} checked={isGroup} onChange={(e) => setIsGroup(e.target.checked)} />
            <span>
              Group Node
              <span className="block text-xs text-gray-500">Further nodes can be only created under &apos;Group&apos; type nodes</span>
            </span>
          </label>
          {parent ? <p className="text-xs text-gray-500">Parent: {parent}</p> : null}
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-gray-100 px-4 py-3">
          <button type="button" className="po-btn-primary" disabled={busy || !name.trim()} onClick={create}>{busy ? "Creating…" : "Create New"}</button>
        </div>
      </div>
    </div>
  );
}
