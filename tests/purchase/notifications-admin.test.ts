// The notifications admin screen (/purchase/notifications; docs/purchase/16-notifications.md): where each rule
// stands, and its one write — an ERP admin only, bad addresses refused, every unticked rule saved OFF, through
// the View-as seam. The gate, the seam and the store are mocked.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOTIFY_RULES, ruleByKey, ruleReadiness } from "@/lib/purchase/notify/rules";

const h = vi.hoisted(() => ({
  gate: { ok: true, status: 200, user: { id: "u1", email: "owner@pacific.example", name: "Owner", role: "ADMIN" }, tier: "ADMIN" } as Record<string, unknown>,
  written: [] as unknown[],
  viewing: false,
}));
vi.mock("@/lib/purchase/server/gate", () => ({ purchaseGate: async () => h.gate, purchaseRefusal: () => "You do not have access to the Purchase module." }));
vi.mock("@/lib/purchase/server/write", () => ({
  purchaseWrite: async (_u: unknown, fn: () => Promise<unknown>) => (h.viewing ? { done: false, refusal: "Viewing as someone else: nothing is saved." } : { done: true, value: await fn() }),
}));
vi.mock("@/lib/purchase/notify/settings", () => ({ writeNotifySettings: async (s: unknown, by: string) => void h.written.push({ s, by }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { saveNotificationSettingsAction } = await import("@/app/purchase/notifications/actions");

describe("where each rule stands", () => {
  const rule = (k: string) => ruleByKey(k)!;
  it("cannot send here: the two with blank recipients, and the receipt flag nothing sets", () => {
    expect(ruleReadiness(rule("purchase-receipt-saved"), { "Quality Head": ["q@x.example"] }).kind).toBe("cannot");
    expect(ruleReadiness(rule("material-request-received"), {}).kind).toBe("cannot");
    expect(ruleReadiness(rule("new-fiscal-year"), {}).kind).toBe("cannot");
    // Quality Inspections are entered here since the final audit: rule 15 waits only for its roles.
    expect(ruleReadiness(rule("quality-inspection-submitted"), { "Store Head": ["a@x.example"] })).toEqual({ kind: "partial", missing: ["Admin", "Molding Head", "R&D Head"] });
  });
  it("waits for its roles; partly mapped sends to the mapped ones; the PO's own addresses need no mapping", () => {
    expect(ruleReadiness(rule("grn-completed"), {})).toEqual({ kind: "needs-mapping", roles: ["Store Head", "Admin"] });
    expect(ruleReadiness(rule("grn-completed"), { "Store Head": ["a@x.example"] })).toEqual({ kind: "partial", missing: ["Admin"] });
    expect(ruleReadiness(rule("grn-completed"), { "Store Head": ["a@x.example"], Admin: ["b@x.example"] })).toEqual({ kind: "ready" });
    expect(ruleReadiness(rule("purchase-order-approved"), {})).toEqual({ kind: "ready" });
    expect(ruleReadiness(rule("purchase-order-submitted"), {})).toEqual({ kind: "needs-mapping", roles: ["Admin", "Supplier", "Store Head", "Purchase Head", "Request Dept Head"] });
  });
  it("every rule has a state", () => {
    for (const r of NOTIFY_RULES) expect(["cannot", "needs-mapping", "partial", "ready"]).toContain(ruleReadiness(r, {}).kind);
  });
});

describe("saving the settings", () => {
  beforeEach(() => {
    h.gate = { ok: true, status: 200, user: { id: "u1", email: "owner@pacific.example", name: "Owner", role: "ADMIN" }, tier: "ADMIN" };
    h.written = [];
    h.viewing = false;
  });

  it("an ERP admin saves the switches and the role map; a rule not ticked is saved OFF", async () => {
    const r = await saveNotificationSettingsAction({
      rules: { "grn-completed": true, "indent-done": false, "made-up": true } as Record<string, boolean>,
      roles: { "Store Head": "thiru@pacific.example\nTHIRU@pacific.example", Admin: "althaf@pacific.example, owner@pacific.example" },
    });
    expect(r.ok).toBe(true);
    expect(h.written).toEqual([
      { s: { rules: { "grn-completed": true }, roles: { "Store Head": ["thiru@pacific.example"], Admin: ["althaf@pacific.example", "owner@pacific.example"] } }, by: "owner@pacific.example" },
    ]);
  });

  it("refuses anyone but an ERP admin, and writes nothing", async () => {
    h.gate = { ok: true, status: 200, user: { id: "u2", email: "thiru@pacific.example", name: "Thiru", role: "STORE" }, tier: "STORE" };
    const r = await saveNotificationSettingsAction({ rules: { "grn-completed": true }, roles: {} });
    expect(r).toEqual({ ok: false, error: "Only an ERP admin may change the notifications." });
    expect(h.written).toEqual([]);
  });

  it("refuses an address that is not one, naming it, and writes nothing", async () => {
    const r = await saveNotificationSettingsAction({ rules: {}, roles: { "Quality Head": "qc@pacific.example, quality head" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors).toEqual({ "Quality Head": "Not an email address: quality, head" });
    expect(h.written).toEqual([]);
  });

  it("under View-as: the module's refusal, nothing written", async () => {
    h.viewing = true;
    const r = await saveNotificationSettingsAction({ rules: { "grn-completed": true }, roles: {} });
    expect(r).toEqual({ ok: false, error: "Viewing as someone else: nothing is saved." });
    expect(h.written).toEqual([]);
  });
});
