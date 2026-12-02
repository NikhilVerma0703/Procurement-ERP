"use client";

// The Supplier Creation page (the owner, 30-11-2026): India Compliance's quick entry as a page of its
// own, drawn by MasterScreen / MasterForm (variant "create", screens.ts suppliers.create), so a new
// supplier made from the Supplier list or from a PO's Supplier field ("+ Create a new Supplier", which
// opens this page with ?supplier_name=…&link_token=…) saves exactly as a new record does everywhere
// else. Save makes the supplier with its primary contact and address; "Edit Full Form" opens the full
// Supplier form for the fields this page leaves out, with what was typed and the URL's own parameters.
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { MasterScreen } from "@/components/purchase/masters/MasterScreen";
import { supplierPrefillParams } from "@/lib/purchase/masters/supplier/spec";
import type { Values } from "@/lib/purchase/masters/spec";
import { masterNewPath } from "@/lib/purchase/routes";
import { quickSaveSupplierAction } from "../actions";

export function SupplierCreate({ initial, passThrough }: { initial: Values; passThrough: Record<string, string> }) {
  const router = useRouter();
  const values = useRef<Values>(initial);
  return (
    <MasterScreen
      master="suppliers"
      variant="create"
      isNew
      initial={initial}
      title="New Supplier"
      editable
      save={quickSaveSupplierAction}
      onValues={(v) => {
        values.current = v;
      }}
      actions={
        <button type="button" className="po-btn-secondary" onClick={() => router.push(masterNewPath("suppliers", { ...passThrough, ...supplierPrefillParams(values.current), full: "1" }))}>
          Edit Full Form
        </button>
      }
    />
  );
}
