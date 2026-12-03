"use client";

// Stock Consumption's entry form (owner, 03-12-2026; lib/purchase/stock/consumption.ts): what was used, by which
// department, from which warehouse, and for which batch — the Consumables ERP's quick entry, saved as a submitted
// Material Issue so the stock falls at once. Each line shows the item's unit and what the warehouse holds now, and
// warns when the quantity is more than that (the server refuses it: the old site never allowed negative stock).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Minus, Plus } from "lucide-react";
import { consumptionItemAction, saveConsumptionAction } from "@/app/purchase/consumption-actions";
import { DateInput, LinkInput, NumberInput, TextArea, TextInput } from "@/components/purchase/form/controls";

type Line = { key: number; itemCode: string | null; qty: number; itemName: string; stockUom: string; available: number | null };
let seq = 0;
const blankLine = (): Line => ({ key: ++seq, itemCode: null, qty: 0, itemName: "", stockUom: "", available: null });
const fmt = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });

export function ConsumptionForm({ today, defaultWarehouse }: { today: string; defaultWarehouse: string | null }) {
  const router = useRouter();
  const [date, setDate] = useState<string | null>(today);
  const [department, setDepartment] = useState<string | null>(null);
  const [warehouse, setWarehouse] = useState<string | null>(defaultWarehouse);
  const [batch, setBatch] = useState("");
  const [station, setStation] = useState("");
  const [usedBy, setUsedBy] = useState("");
  const [remarks, setRemarks] = useState("");
  const [lines, setLines] = useState<Line[]>(() => [blankLine()]);
  const [saved, setSaved] = useState<{ name: string; href: string } | null>(null);
  const [busy, start] = useTransition();

  const setLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const lookUp = (key: number, itemCode: string | null, wh: string | null) => {
    if (!itemCode) return setLine(key, { itemName: "", stockUom: "", available: null });
    void consumptionItemAction(itemCode, wh ?? "").then((r) => {
      if (!r.ok) return void toast.error(r.error);
      setLine(key, { itemName: r.value.itemName, stockUom: r.value.stockUom, available: wh ? r.value.available : null });
    });
  };
  const changeWarehouse = (wh: string | null) => {
    setWarehouse(wh);
    for (const l of lines) if (l.itemCode) lookUp(l.key, l.itemCode, wh);
  };

  const submit = () => {
    const items = lines.filter((l) => l.itemCode || l.qty).map((l) => ({ itemCode: l.itemCode ?? "", qty: l.qty }));
    if (!date || !department || !warehouse) return void toast.error("Date, Department and Warehouse are required.");
    if (!items.length) return void toast.error("Add at least one item.");
    if (items.some((i) => !i.itemCode || !(i.qty > 0))) return void toast.error("Every line needs an item and a quantity more than 0.");
    start(async () => {
      const r = await saveConsumptionAction({ postingDate: date, department, warehouse, batch, station, usedBy, remarks, items });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${r.value.name} saved — the stock has been reduced.`);
      setSaved({ name: r.value.name, href: r.value.href });
      setLines([blankLine()]);
      setBatch("");
      setRemarks("");
      router.refresh();
    });
  };

  return (
    <section className="po-card p-5" aria-busy={busy}>
      <div className="grid gap-4 text-sm md:grid-cols-3">
        <label className="block">
          <span className="po-field-label">Posting Date <span className="text-red-600">*</span></span>
          <DateInput value={date} onChange={setDate} />
        </label>
        <label className="block">
          <span className="po-field-label">Consumed By Department <span className="text-red-600">*</span></span>
          <LinkInput type="consumptionDepartment" value={department} onChange={setDepartment} />
        </label>
        <label className="block">
          <span className="po-field-label">From Warehouse <span className="text-red-600">*</span></span>
          <LinkInput type="warehouse" value={warehouse} onChange={changeWarehouse} />
        </label>
        <label className="block">
          <span className="po-field-label">For Batch</span>
          <TextInput value={batch} onChange={setBatch} placeholder="e.g. D1425" />
        </label>
        <label className="block">
          <span className="po-field-label">Station / Machine</span>
          <TextInput value={station} onChange={setStation} placeholder="e.g. Press" />
        </label>
        <label className="block">
          <span className="po-field-label">Used By</span>
          <TextInput value={usedBy} onChange={setUsedBy} />
        </label>
      </div>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-left text-xs text-gray-600">
              <th className="w-8 py-2">#</th>
              <th className="py-2">Item <span className="text-red-600">*</span></th>
              <th className="w-36 py-2 text-right">Quantity <span className="text-red-600">*</span></th>
              <th className="w-20 py-2 pl-3">Unit</th>
              <th className="w-36 py-2 text-right">Available now</th>
              <th className="w-10 py-2" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const short = l.available !== null && l.qty > l.available;
              return (
                <tr key={l.key} className="border-b border-gray-100 align-top">
                  <td className="py-2 text-gray-500">{i + 1}</td>
                  <td className="py-2 pr-3">
                    <LinkInput type="stdItem" params={{ stock: "1" }} value={l.itemCode} onChange={(v) => { setLine(l.key, { itemCode: v }); lookUp(l.key, v, warehouse); }} />
                    {l.itemName && l.itemName !== l.itemCode ? <div className="mt-1 text-xs text-gray-500">{l.itemName}</div> : null}
                  </td>
                  <td className="py-2">
                    <NumberInput value={l.qty} onChange={(v) => setLine(l.key, { qty: v })} error={short ? "more than available" : undefined} />
                  </td>
                  <td className="py-2 pl-3 pt-4 text-gray-700">{l.stockUom}</td>
                  <td className={`py-2 pt-4 text-right tabular-nums ${short ? "font-semibold text-red-600" : "text-gray-700"}`}>
                    {l.available === null ? "" : fmt(l.available)}
                    {short ? <div className="text-xs font-normal">short by {fmt(l.qty - (l.available ?? 0))}</div> : null}
                  </td>
                  <td className="py-2 pt-3 text-right">
                    <button type="button" className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                      <Minus className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <button type="button" className="po-btn-secondary mt-3" disabled={lines.length >= 50} onClick={() => setLines((ls) => [...ls, blankLine()])}>
          <Plus className="h-4 w-4" /> Add Item
        </button>
      </div>

      <label className="mt-5 block text-sm">
        <span className="po-field-label">Remarks</span>
        <TextArea value={remarks} onChange={setRemarks} rows={2} />
      </label>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-4">
        <p className="text-xs text-gray-500">Saved as a submitted Material Issue: the stock is reduced at once. To undo, cancel that Stock Entry.</p>
        <div className="flex items-center gap-3">
          {saved ? <Link className="text-sm text-brand underline" href={saved.href}>Open {saved.name}</Link> : null}
          <button type="button" className="po-btn-primary" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save Consumption"}</button>
        </div>
      </div>
    </section>
  );
}
