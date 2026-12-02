import { BuyingChart } from "@/components/purchase/buying/BuyingChart";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters, type ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { defaultBuyingCompany, loadTrendsLines } from "@/lib/purchase/buying/report-data";
import { choice, one } from "@/lib/purchase/buying/report-params";
import { fiscalYearNamed, fiscalYearNames, fiscalYearOf, topTrendsRows, trends, trendsChart, type TrendsBasedOn, type TrendsGroupBy, type TrendsPeriod } from "@/lib/purchase/buying/reports";
import { siteToday } from "@/lib/purchase/format";
import { purchasePageGate } from "@/lib/purchase/server/page";

// Purchase Order Trends and Purchase Receipt Trends (the final Buying audit, 30-11-2026; docs/purchase/16 §8):
// ERPNext 14.92's controllers/trends.py for one fiscal year (buying/reports.ts trends). Purchase Order Trends draws
// each period's value as a line; Purchase Receipt Trends its ten largest rows as bars (the Buying dashboard's "Top
// Suppliers"). A receipt's period is read from its Posting Date, as its "Period based On" default.

const PERIODS = ["Monthly", "Quarterly", "Half-Yearly", "Yearly"] as const;
const BASED_ON = ["Item", "Item Group", "Supplier", "Supplier Group", "Project"] as const;
const GROUP_BY = ["", "Item", "Supplier"] as const;

export async function TrendsReport({ trans, searchParams }: { trans: "Purchase Order" | "Purchase Receipt"; searchParams: Record<string, string | string[] | undefined> }) {
  await purchasePageGate("view");
  const today = siteToday();
  const years = fiscalYearNames(today);
  const fyName = choice(searchParams.fiscal_year, years, fiscalYearOf(today).name);
  const fy = fiscalYearNamed(fyName)!;
  const period = choice(searchParams.period, PERIODS) as TrendsPeriod;
  const basedOn = choice(searchParams.based_on, BASED_ON) as TrendsBasedOn;
  const groupBy = choice(searchParams.group_by, GROUP_BY) as TrendsGroupBy;
  const company = one(searchParams.company) ?? (await defaultBuyingCompany()) ?? "";
  const fields: ReportFilterField[] = [
    { name: "period", label: "Period", kind: "select", options: PERIODS },
    { name: "based_on", label: "Based On", kind: "select", options: BASED_ON },
    { name: "group_by", label: "Group By", kind: "select", options: GROUP_BY },
    // The fiscal year this one is in first, as the old filter's default; the others after it.
    { name: "fiscal_year", label: "Fiscal Year", kind: "select", options: [fiscalYearOf(today).name, ...years.filter((y) => y !== fiscalYearOf(today).name).reverse()] },
    { name: "company", label: "Company", kind: "link", lookup: "company", required: true },
  ];
  const same = groupBy !== "" && groupBy === basedOn;
  const result = same ? null : trends(await loadTrendsLines(trans, company, fy), { basedOn, groupBy, period, fiscalYear: fy });
  const columns: ReportColumn[] = (result?.columns ?? []).map((c) => ({ key: c.key, label: c.label, kind: c.kind, width: 120 }));
  const chart = result && result.rows.length
    ? trans === "Purchase Order" ? trendsChart(result.columns, result.rows, groupBy) : topTrendsRows(result.rows, result.columns, groupBy)
    : null;
  const title = `${trans} Trends`;
  return (
    <>
      <PageHeader
        crumbs={["Buying", trans === "Purchase Order" ? "Key Reports" : "Other Reports"]}
        title={title}
        actions={<ReportMenu title={title} columns={columns} rows={result?.rows ?? []} />}
      />
      <section className="po-card">
        <ReportFilters
          fields={fields}
          values={{ period: period === "Monthly" ? null : period, based_on: basedOn === "Item" ? null : basedOn, group_by: groupBy || null, fiscal_year: fyName === fiscalYearOf(today).name ? null : fyName, company }}
        />
        {same && <p className="border-b border-gray-200 px-4 py-3 text-[13px] text-red-700">&apos;Based On&apos; and &apos;Group By&apos; can not be same</p>}
        {chart && (
          <BuyingChart
            title={trans === "Purchase Order" ? `${period} Purchase Value` : "Top 10 by Total(Amt)"}
            type={trans === "Purchase Order" ? "line" : "bar"}
            labels={chart.labels}
            series={[{ name: trans === "Purchase Order" ? `${period} Purchase Value` : "Total(Amt)", values: chart.values }]}
          />
        )}
        <ReportTable columns={columns} rows={result?.rows ?? []} />
      </section>
    </>
  );
}
