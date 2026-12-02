// Buying › Supplier › Supplier Group (the final Buying audit, 30-11-2026; docs/purchase/16 §6): scripts/0178 and the
// model held to one another, the screen's place (a Buying master, the buyers' gate), its form rules and lookups.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { purchaseCan } from "@/lib/purchase/access";
import { formRules, lookupFor, LINK_LOOKUP } from "@/lib/purchase/doc/master-form";
import { layoutOf, screenBySegment, screenOf } from "@/lib/purchase/doc/screens";
import { lookupAction } from "@/lib/purchase/lookup-access";
import { LIKE_DOCTYPE } from "@/lib/purchase/like-rules";
import { PURCHASE_PATHS } from "@/lib/purchase/routes";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const SQL = read("scripts/0178-purchase-supplier-group-form.sql");
const BODY = SQL.replace(/^--.*$/gm, "");
const SCHEMA = read("prisma/schema.prisma");
const model = (name: string) => new RegExp(`^model ${name} \\{([\\s\\S]*?)^\\}`, "m").exec(SCHEMA)?.[1] ?? "";

describe("scripts/0178: the Supplier Group's legacy column", () => {
  it("adds one nullable jsonb column, which the model names", () => {
    expect(BODY).toMatch(/ALTER TABLE "purchase_supplier_groups" ADD COLUMN "legacy" JSONB;/);
    expect(model("PurchaseSupplierGroup")).toMatch(/^\s*legacy\s+Json\?\s*$/m);
    // Nothing else changes shape.
    expect((BODY.match(/ALTER TABLE/g) ?? []).length).toBe(1);
    expect(BODY.replace(/ON COMMIT DROP/g, "")).not.toMatch(/\bDROP\b|\bDELETE\s+FROM\b|CREATE TABLE "|NOT NULL DEFAULT|SET NOT NULL/);
  });

  it("is one transaction, refuses before it writes, fills only NULL rows, and logs once", () => {
    expect(BODY).toMatch(/^BEGIN;\nSET LOCAL lock_timeout = '5s';/m);
    expect(BODY).toMatch(/^COMMIT;$/m);
    expect(BODY.indexOf("RAISE EXCEPTION")).toBeLessThan(BODY.indexOf("ADD COLUMN"));
    expect(BODY).toMatch(/RAISE EXCEPTION '0178 refused: table action_log missing/);
    for (const m of BODY.matchAll(/UPDATE "purchase_supplier_groups" g[\s\S]*?WHERE ([^\n]*)/g)) expect(m[1]).toMatch(/g\."legacy" IS NULL/);
    expect(BODY).toMatch(/'action', '0178-purchase-supplier-group-form'/);
    expect(BODY).toMatch(/WHERE NOT EXISTS \(SELECT 1 FROM action_log WHERE payload->>'action' = '0178-purchase-supplier-group-form'\)/);
  });

  it("carries the old site's 15 groups, each its own row (backup of 30-11-2026)", () => {
    const rows = [...BODY.matchAll(/^\s+\('([^']+)', '(\{.*\})'::jsonb\)/gm)].map((m) => [m[1], JSON.parse(m[2]) as Record<string, string>] as const);
    expect(rows.map(([code]) => code)).toEqual([
      "All Supplier Groups", "Services", "Local", "Raw Material", "Electrical", "Hardware", "Pharmaceutical", "Distributor",
      "CHEMICAL", "PACKING", "CONSUMABLES", "CAPITAL", "Finished Goods", "Printing & Stationery", "STEEL",
    ]);
    for (const [code, row] of rows) {
      expect(row.name).toBe(code);
      expect(row.supplier_group_name).toBe(code);
      expect(row.creation).toMatch(/^20\d\d-\d\d-\d\d \d\d:\d\d:\d\d/);
      expect(row.parent_supplier_group ?? null).toBe(code === "All Supplier Groups" ? null : "All Supplier Groups");
      expect(row.is_group).toBe(code === "All Supplier Groups" ? "1" : "0");
    }
    expect(rows.find(([c]) => c === "STEEL")![1].owner).toBe("salessupport@pacific-surfaces.com");
  });
});

describe("the Supplier Group screen", () => {
  const s = screenOf("Supplier Group")!;

  it("is a Buying master at /purchase/supplier-groups, behind the buyers' gate, written by those who keep the masters", () => {
    expect(s).toBeDefined();
    expect(s.path).toBe(PURCHASE_PATHS.supplierGroups);
    expect(screenBySegment("supplier-groups")).toBe(s);
    expect(s.card).toBe("Buying");
    expect(s.store).toEqual({ kind: "table", table: "purchase_supplier_groups", children: {} });
    expect(s.editable).toBe(true);
    expect(s.gate).toBe("view");
    expect(s.write).toBe("masters");
    expect(purchaseCan({ role: "PURCHASE" }, s.gate!)).toBe(true);
    expect(purchaseCan({ role: "PURCHASE" }, s.write!)).toBe(true);
    expect(LIKE_DOCTYPE[s.key as keyof typeof LIKE_DOCTYPE]).toBe("Supplier Group");
    // Named by the group's name, as the old DocType (field:supplier_group_name); sorted as its DocType was.
    expect(layoutOf(s).autoname).toBe("field:supplier_group_name");
    expect(s.sort).toEqual({ field: "modified", order: "asc" });
  });

  it("has the old form's fields, in order", () => {
    expect(layoutOf(s).fields.filter((f) => !f.hidden).map((f) => f.fieldname)).toEqual([
      "supplier_group_name", "parent_supplier_group", "is_group", "section_credit_limit", "payment_terms", "default_payable_account", "accounts",
    ]);
  });

  it("keeps the root read only, and offers only other groups as the parent (supplier_group.js)", () => {
    expect(formRules("Supplier Group", { supplier_group_name: "All Supplier Groups" }, false).readOnly).toBe(true);
    expect(formRules("Supplier Group", { supplier_group_name: "STEEL", parent_supplier_group: "All Supplier Groups" }, false).readOnly).toBe(false);
    expect(formRules("Supplier Group", {}, true).readOnly).toBe(false);
    const parent = layoutOf(s).fields.find((f) => f.fieldname === "parent_supplier_group")!;
    expect(lookupFor("Supplier Group", null, parent, { supplier_group_name: "STEEL" })).toEqual({ type: "parentSupplierGroup", params: { exclude: "STEEL" } });
    expect(lookupAction("parentSupplierGroup")).toBe("view");
    expect(LINK_LOOKUP["Payment Terms Template"]).toBe("paymentTermsTemplate");
  });

  it("asks the screen's own gate in the record and new pages, their actions and the attachment download", () => {
    const pages = read("src/components/purchase/doc/DocPages.tsx");
    expect(pages).toMatch(/DocRecordPage[\s\S]*?purchasePageGate\(screen\.gate \?\? "stock"\)/);
    expect(pages).toMatch(/canWrite=\{purchaseCan\(gate\.user, screen\.write \?\? "stock"\)\}/);
    expect(pages).toMatch(/if \(!screen\.editable \|\| !purchaseCan\(gate\.user, screen\.write \?\? "stock"\)\) notFound\(\);/);
    const actions = read("src/app/purchase/doc-actions.ts");
    expect(actions).not.toMatch(/purchaseGate\("stock"\)[\s\S]*export async function (saveDocAction|deleteDocAction)/);
    for (const fn of ["saveDocAction", "deleteDocAction", "changeDocStatusAction", "bulkDeleteDocsAction"]) {
      expect(new RegExp(`export async function ${fn}[\\s\\S]*?purchaseGate\\(s\\.write \\?\\? "stock"\\)`).test(actions), fn).toBe(true);
    }
    expect(read("src/app/api/purchase/attachments/[id]/route.ts")).toMatch(/purchaseGate\(screenOf\(a\.doctype\)\?\.gate \?\? "stock"\)/);
  });
});
