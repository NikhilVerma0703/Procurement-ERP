// The PO form's Get Items From › Material Request and Tools › Link to Material Request (purchase_order.js, ERPNext
// 14.92; the final Buying audit, 30-11-2026; docs/purchase/16 §2).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { linkToMaterialRequests } from "@/lib/purchase/orders/link-material-request";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const row = (itemCode: string, qty: number, mr: string | null = null) => ({ itemCode, qty, conversionFactor: 1, materialRequest: mr, materialRequestItem: mr ? `${mr}-1` : null });

describe("Link to Material Request", () => {
  it("links each row to its item's open requests, splitting what is left, with the old messages", () => {
    const r = linkToMaterialRequests(
      [row("A", 10), row("B", 2), row("C", 1, "MR-9")],
      [{ mrName: "MR-1", mrItem: "a1", itemCode: "A", qty: 4 }, { mrName: "MR-2", mrItem: "a2", itemCode: "A", qty: 3 }, { mrName: "MR-3", mrItem: "b1", itemCode: "B", qty: 5 }, { mrName: "MR-4", mrItem: "c1", itemCode: "C", qty: 5 }],
    );
    expect(r.rows.map((x) => [x.itemCode, x.qty, x.materialRequest, x.materialRequestItem])).toEqual([
      ["A", 4, "MR-1", "a1"],
      ["B", 2, "MR-3", "b1"],
      ["C", 1, "MR-9", "MR-9-1"],
      ["A", 3, "MR-2", "a2"],
      ["A", 3, null, null],
    ]);
    expect(r.sources).toEqual([0, 1, 2, 0, 0]);
    expect(r.messages).toEqual([
      "Assigning MR-1 to A (row 1)", "Splitting 6 units of A", "Assigning MR-3 to B (row 2)", "Assigning MR-2 to A (row 4)", "Splitting 3 units of A",
    ]);
    expect(r.changed).toBe(true);
  });

  it("changes nothing when no request is open for the items", () => {
    const r = linkToMaterialRequests([row("A", 1)], [{ mrName: "MR-1", mrItem: "x", itemCode: "Z", qty: 4 }]);
    expect(r.changed).toBe(false);
    expect(r.rows).toEqual([row("A", 1)]);
  });
});

describe("the PO form's menus", () => {
  const form = read("src/components/purchase/form/OrderForm.tsx");
  it("offers Get Items From › Material Request and Tools › Link to Material Request on a draft the user may edit", () => {
    expect(form).toMatch(/const getFrom = doc\.docStatus === "Draft" && f\.editable \? \[\{ label: "Material Request", run: p\.onGetFromRequests \}\] : \[\];/);
    expect(form).toMatch(/\{ label: "Update Rate as per Last Purchase", run: p\.onUpdateRates \}, \{ label: "Link to Material Request", run: p\.onLinkRequests \}/);
    expect(form).toMatch(/<Menu label="Get Items From" items=\{getFrom\}/);
  });
  it("asks the PO raisers' gate for each read", () => {
    const actions = read("src/app/purchase/orders/get-items-actions.ts");
    expect((actions.match(/await purchaseGate\("save"\)/g) ?? []).length).toBe(3);
    expect(actions).not.toMatch(/purchaseWrite|\.create\(|\.update\(|\.delete\(/);
  });
  it("maps a request's rows one way for Create › Purchase Order and Get Items From", () => {
    const load = read("src/lib/purchase/orders/form-load.ts");
    expect(load).toMatch(/export async function orderFromMaterialRequest[\s\S]*?requestRowsForOrder\(\[\{ name \}\], ctx\)/);
    expect(load).toMatch(/const wanted = req\.rowNames\?\.length \? new Set\(req\.rowNames\) : null;/);
  });
});
