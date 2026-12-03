// GET /api/purchase/lookup and the Stock module's records (ERP merge review, 25 Nov 2026).
//
// Every lookup type sat behind purchaseGate("view"), so a PURCHASE buyer (no "stock" action,
// lib/purchase/access.ts) could list gate entries, batches and stock entry types. The Stock forms'
// lookups (lib/purchase/lookup-access.ts STOCK_LOOKUPS) now need "stock"; every other type keeps
// "view". Here: the route run for every type and every tier, and every caller a buyer can reach
// (the PO form and list, the Buying masters' forms and lists) shown to ask none of the gated types.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ user: null as null | { id: string; email: string; name: string; role: string } }));
vi.mock("@/lib/purchase/server/current-user", () => ({ currentUser: vi.fn(async () => state.user) }));
// Every table answers empty: what is asked here is who may search, not what is found.
vi.mock("@/lib/purchase/server/db", () => {
  const model = new Proxy({}, { get: (_t, method: string) => async () => (method === "findMany" ? [] : method === "count" ? 0 : null) });
  const db = new Proxy({}, { get: (_t, key: string) => (key.startsWith("$query") ? async () => [] : model) });
  return { db };
});

import { GET } from "@/app/api/purchase/lookup/route";
import { purchaseCan } from "@/lib/purchase/access";
import { LINK_LOOKUP, lookupFor } from "@/lib/purchase/doc/master-form";
import { standardFilters } from "@/lib/purchase/doc/list-view";
import { DOC_SCREENS, GATE_ENTRY_SCREEN, layoutOf, MASTER_SCREENS, RECEIPT_SCREEN } from "@/lib/purchase/doc/screens";
import { lookupAction, STOCK_LOOKUPS } from "@/lib/purchase/lookup-access";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (rel: string) => readFileSync(`${ROOT}${rel}`, "utf8").replace(/\r\n/g, "\n");
const walk = (dir: string): string[] =>
  readdirSync(`${ROOT}${dir}`).flatMap((n) => (statSync(`${ROOT}${dir}/${n}`).isDirectory() ? walk(`${dir}/${n}`) : /\.(ts|tsx)$/.test(n) ? [`${dir}/${n}`] : []));

/** The route's lookup types, as its LOOKUPS table names them. */
const ROUTE = read("src/app/api/purchase/lookup/route.ts");
const TYPES = [...(ROUTE.slice(ROUTE.indexOf("const LOOKUPS"), ROUTE.indexOf("\n};\n", ROUTE.indexOf("const LOOKUPS"))).matchAll(/^ {2}(\w+): async /gm))].map((m) => m[1]);

const user = (role: string) => ({ id: `u-${role}`, email: `${role.toLowerCase()}@pacific.test`, name: role, role });
const BUYER = user("PURCHASE");
const ask = async (type: string) => {
  const res = await GET(new NextRequest(`http://erp.test/api/purchase/lookup?type=${encodeURIComponent(type)}&q=`));
  return { status: res.status, body: (await res.json()) as { results?: unknown[]; error?: string } };
};

beforeEach(() => {
  state.user = null;
});

describe("which lookups need the Stock action", () => {
  it("reads the route's whole table, and every gated type is one of its types", () => {
    expect(TYPES.length).toBeGreaterThanOrEqual(43);
    for (const t of ["supplier", "item", "warehouse", "uom", "gateEntry", "batch", "stockEntryType"]) expect(TYPES).toContain(t);
    for (const t of STOCK_LOOKUPS) expect(TYPES).toContain(t);
  });

  it("gates the Stock module's records and the Stock forms' own pickers, nothing else", () => {
    expect([...STOCK_LOOKUPS].sort()).toEqual([
      "batch", "consumptionDepartment", "fiscalYear", "gateEntry", "gateEntryOrder", "parentWarehouse", "productBundle", "purchaseOrder", "qiItem", "qiReference", "qiTemplate", "receiptRowInspection",
      "stockEntryType", "submittedReceipt", "uomCategory", "warehouseType",
    ]);
    for (const t of TYPES) expect(lookupAction(t)).toBe(STOCK_LOOKUPS.has(t) ? "stock" : "view");
    expect(lookupAction("")).toBe("view");
    expect(lookupAction("constructor")).toBe("view");
  });
});

describe("GET /api/purchase/lookup, every type, every tier", () => {
  it("a PURCHASE buyer is refused the Stock lookups (403, the route's refusal) and answered every other", async () => {
    state.user = BUYER;
    for (const t of TYPES) {
      const r = await ask(t);
      if (STOCK_LOOKUPS.has(t)) {
        expect(r, t).toEqual({ status: 403, body: { error: "You do not have access to the Purchase module." } });
      } else {
        expect(r.status, t).toBe(200);
        expect(Array.isArray(r.body.results), t).toBe(true);
      }
    }
  });

  it("the storekeeper (STORE) and an ADMIN are answered every type", async () => {
    for (const role of ["STORE", "ADMIN"]) {
      state.user = user(role);
      for (const t of TYPES) expect((await ask(t)).status, `${role} ${t}`).toBe(200);
    }
  });

  it("signed out: 401 for both kinds, as before; an unknown type is still 400 once signed in", async () => {
    expect((await ask("gateEntry")).status).toBe(401);
    expect((await ask("supplier")).status).toBe(401);
    state.user = BUYER;
    expect((await ask("notALookup")).status).toBe(400);
    expect((await ask("constructor")).status).toBe(400);
  });
});

describe("no screen a buyer can open asks a gated lookup", () => {
  it("the lists a buyer opens (the Buying masters): their standard filters", () => {
    const screens = [...DOC_SCREENS, ...MASTER_SCREENS, RECEIPT_SCREEN, GATE_ENTRY_SCREEN].filter((s) => purchaseCan(BUYER, s.gate ?? "stock"));
    // …and Supplier Group, a Buying master drawn by the generic form (the final Buying audit, 30-11-2026).
    expect(screens.map((s) => s.key).sort()).toEqual([...MASTER_SCREENS.map((s) => s.key), "supplierGroups"].sort());
    for (const s of screens) {
      for (const f of standardFilters(layoutOf(s))) {
        const t = f.fieldtype === "Link" ? LINK_LOOKUP[f.options ?? ""] : undefined;
        if (t) expect(STOCK_LOOKUPS.has(t), `${s.doctype} filter ${f.fieldname} → ${t}`).toBe(false);
      }
      // And their fields' links, should one of them ever be drawn by the generic form.
      for (const f of layoutOf(s).fields) {
        const l = lookupFor(s.doctype, null, f, {});
        if (l) expect(STOCK_LOOKUPS.has(l.type), `${s.doctype} ${f.fieldname} → ${l.type}`).toBe(false);
      }
    }
  });

  it("the PO form and list, the Buying masters' forms, every component outside the Stock screens", () => {
    // Where a gated type may be named: the Stock forms, the Stock screens' generic form, the rule itself, the route,
    // and the Stock reports' registry (its page asks the stock gate first: app/purchase/reports/[report]).
    const STOCK_FILES = [/^src\/components\/purchase\/stock\//, /^src\/lib\/purchase\/doc\/master-form\.ts$/, /^src\/lib\/purchase\/lookup-access\.ts$/, /^src\/lib\/purchase\/stock\/stock-entry\.ts$/, /^src\/lib\/purchase\/stock\/tool-form\.ts$/, /^src\/lib\/purchase\/stock\/reports-stock-more-data\.ts$/, /^src\/app\/api\/purchase\/lookup\//,
      // Stock Consumption's reports (owner, 03-12-2026): their pages ask the stock gate first.
      /^src\/app\/purchase\/(item|department)-wise-consumption\//];
    const files = [...walk("src/components/purchase"), ...walk("src/app/purchase"), ...walk("src/lib/purchase")].filter((f) => !f.includes("/migrate/"));
    expect(files.length).toBeGreaterThan(100);
    const found: string[] = [];
    for (const f of files) {
      if (STOCK_FILES.some((re) => re.test(f))) continue;
      for (const m of read(f).matchAll(/["'`](\w+)["'`]/g)) if (STOCK_LOOKUPS.has(m[1])) found.push(`${f}: ${m[1]}`);
    }
    expect(found).toEqual([]);
    // The Buying masters' links (spec link: and the Dynamic Links' table) are all "view" lookups.
    const masterLinks = walk("src/lib/purchase/masters").flatMap((f) => [...read(f).matchAll(/\blink: "(\w+)"/g)].map((m) => m[1]));
    expect(masterLinks.length).toBeGreaterThan(20);
    for (const t of masterLinks) {
      expect(TYPES, t).toContain(t);
      expect(lookupAction(t), t).toBe("view");
    }
  });
});
