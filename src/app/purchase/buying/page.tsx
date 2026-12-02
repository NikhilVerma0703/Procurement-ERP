import type { Metadata } from "next";
import Link from "next/link";
import { BuyingChart } from "@/components/purchase/buying/BuyingChart";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { purchaseCan } from "@/lib/purchase/access";
import { BUYING_SHORTCUTS, BUYING_WORKSPACE } from "@/lib/purchase/buying/catalog";
import { defaultBuyingCompany } from "@/lib/purchase/buying/report-data";
import { poTrendsChart, shortcutCounts } from "@/lib/purchase/buying/workspace-data";
import { siteToday } from "@/lib/purchase/format";
import { purchasePageGate } from "@/lib/purchase/server/page";

// The old Buying workspace (the final Buying audit, 30-11-2026; docs/purchase/16 §1.1), as /app/buying drew it: its
// shortcuts with their live counts, the Purchase Order Trends chart, then its cards of links (lib/purchase/buying/
// catalog.ts). A link opens where its page is here and this login may open it; one with nothing here says why.

export const metadata: Metadata = { title: "Buying" };
export const dynamic = "force-dynamic";

const PILL = { green: "bg-green-50 text-green-700", yellow: "bg-amber-50 text-amber-700" } as const;

export default async function BuyingWorkspacePage() {
  const gate = await purchasePageGate("view");
  const user = gate.user;
  const today = siteToday();
  const company = (await defaultBuyingCompany()) ?? "";
  const [counts, chart] = await Promise.all([shortcutCounts(), poTrendsChart(company, today)]);
  return (
    <>
      <PageHeader crumbs={["Buying"]} title="Buying" />
      <section className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Your Shortcuts">
        {BUYING_SHORTCUTS.filter((s) => !("action" in s) || purchaseCan(user, s.action)).map((s) => (
          <Link key={s.label} href={s.href} className="po-card flex items-center justify-between gap-2 px-3 py-3 text-[13px] font-medium text-gray-800 hover:bg-gray-50">
            <span className="truncate">{s.label}</span>
            {"count" in s && (
              <span className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${PILL[s.colour]}`}>
                {counts[s.count]} {s.count === "enabledItems" ? "" : s.count === "pendingRequests" ? "Pending" : "To Receive"}
              </span>
            )}
          </Link>
        ))}
      </section>
      <section className="po-card mb-4">
        <BuyingChart title="Purchase Order Trends" type="line" labels={chart.labels} series={[{ name: "Monthly Purchase Value", values: chart.values }]} />
      </section>
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Reports & Masters">
        {BUYING_WORKSPACE.map((card) => (
          <div key={card.label} className="po-card p-4">
            <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-gray-500">{card.label}</h2>
            <ul className="space-y-1.5 text-[13px]">
              {card.links.map((l) => {
                const open = l.href && purchaseCan(user, l.action ?? "view");
                return (
                  <li key={l.label}>
                    {open ? (
                      <Link href={l.href!} className="text-gray-800 hover:text-brand-700 hover:underline">{l.label}</Link>
                    ) : (
                      <span className="text-gray-400" title={l.href ? "Not in your part of the Procurement ERP" : l.why}>{l.label}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>
    </>
  );
}
