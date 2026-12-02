"use client";

// Quick Stock Balance's form (quick_stock_balance.js, ERPNext 14.92.14; final audit, 30-11-2026): Warehouse and
// Date first ("Please enter Warehouse and Date"), then an Item Code or an Item Barcode; each change asks the server
// again (get_stock_item_details) and shows the item's name, description, image, Qty and Value. Never saved.
// "Stock Balance Report" opens that report for the item and warehouse.
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { quickStockBalanceAction } from "@/app/purchase/stock-tool-actions";
import { DateInput, LinkInput, TextInput } from "@/components/purchase/form/controls";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";

type Result = { item: string; itemName: string; itemDescription: string; image: string; qty: number; value: number };

export function QuickStockBalanceForm({ today }: { today: string }) {
  const [warehouse, setWarehouse] = useState<string | null>(null);
  const [date, setDate] = useState<string | null>(today);
  const [barcode, setBarcode] = useState("");
  const [item, setItem] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [busy, start] = useTransition();
  const ask = (v: { warehouse: string | null; date: string | null; item: string | null; barcode: string }, by: "item" | "barcode") => {
    if (!v.item && !v.barcode) return;
    if (!v.warehouse || !v.date) {
      toast.message("Please enter Warehouse and Date");
      if (by === "item") setItem(null);
      return;
    }
    start(async () => {
      const r = await quickStockBalanceAction({ warehouse: v.warehouse!, date: v.date!, ...(by === "item" ? { item: v.item ?? "" } : { barcode: v.barcode }) });
      if (!r.ok) return void toast.error(r.error);
      setRes(r.value);
      setItem(r.value.item);
      if (by === "barcode") setBarcode("");
    });
  };
  const fmt = (n: number, d: number) => n.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
  return (
    <section className="po-card p-5">
      {item && (
        <div className="mb-4 flex justify-end">
          <Link className="po-btn-secondary" href={`${PURCHASE_PATHS.stockBalance}?item_code=${encodeURIComponent(item)}${warehouse ? `&warehouse=${encodeURIComponent(warehouse)}` : ""}`}>Stock Balance Report</Link>
        </div>
      )}
      <div className="grid gap-6 md:grid-cols-2" aria-busy={busy}>
        <div className="space-y-3 text-sm">
          <label className="block">
            <span className="mb-1 block text-xs text-gray-600">Warehouse <span className="text-red-600">*</span></span>
            <LinkInput type="warehouse" value={warehouse} onChange={(w) => { setWarehouse(w); ask({ warehouse: w, date, item, barcode }, "item"); }} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-gray-600">Date <span className="text-red-600">*</span></span>
            <DateInput value={date} onChange={(d) => { setDate(d); ask({ warehouse, date: d, item, barcode }, "item"); }} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-gray-600">Item Barcode</span>
            <TextInput value={barcode} onChange={setBarcode} onBlur={() => { if (barcode) ask({ warehouse, date, item, barcode }, "barcode"); }} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-gray-600">Item Code <span className="text-red-600">*</span></span>
            <LinkInput type="stdItem" params={{ stock: "1" }} value={item} onChange={(i) => { setItem(i); ask({ warehouse, date, item: i, barcode: "" }, "item"); }} />
          </label>
        </div>
        <div className="space-y-3 text-sm">
          <div><span className="block text-xs text-gray-600">Item Name</span><span className="text-gray-900">{res?.itemName ?? ""}</span></div>
          <div><span className="block text-xs text-gray-600">Item Description</span><span className="whitespace-pre-wrap text-gray-900">{res?.itemDescription ?? ""}</span></div>
          {res?.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={res.image} alt={res.itemName} className="max-h-40 rounded border border-gray-200" />
          ) : null}
        </div>
      </div>
      <div className="mt-6 grid gap-6 border-t border-gray-200 pt-4 md:grid-cols-2 text-sm">
        <div><span className="block text-xs text-gray-600">Available Quantity</span><span className="text-lg font-semibold tabular-nums">{res ? fmt(res.qty, 3) : ""}</span></div>
        <div><span className="block text-xs text-gray-600">Stock Value</span><span className="text-lg font-semibold tabular-nums">{res ? `₹ ${fmt(res.value, 2)}` : ""}</span></div>
      </div>
    </section>
  );
}
