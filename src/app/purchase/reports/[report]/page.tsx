import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable } from "@/components/purchase/stock/ReportTable";
import { db } from "@/lib/purchase/server/db";
import { purchasePageGate } from "@/lib/purchase/server/page";
import { reportFilterValues, runStockMoreReport, stockMoreReportBySegment, stockMoreToday } from "@/lib/purchase/stock/reports-stock-more-data";
import { formatCount } from "@/lib/purchase/format";

// The Stock workspace's other reports (Key Reports, Other Reports, Serial No and Batch; final comparison of
// 30-11-2026, docs/purchase/16): one page for each, drawn from its entry in stock/reports-stock-more-data.ts —
// the old report's filters (their defaults filled in), its columns, ↻ and ⋯ (Refresh, Print, PDF, Export), and
// its refusal where it had one. Read only.

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ report: string }> }): Promise<Metadata> {
  return { title: stockMoreReportBySegment((await params).report)?.title ?? "Not found" };
}

export default async function StockMoreReportPage({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const r = stockMoreReportBySegment((await params).report);
  if (!r) notFound();
  await purchasePageGate("stock");
  const today = stockMoreToday();
  const fields = r.filters(today);
  const values = reportFilterValues(r, await searchParams, today);
  const answer = await runStockMoreReport(db, r, values, today);
  const columns = [...r.columns, ...(answer.columns ?? [])];
  return (
    <>
      <PageHeader crumbs={["Stock", r.card]} title={r.title} actions={<ReportMenu title={r.title} columns={columns} rows={answer.rows} />} />
      <section className="po-card">
        {fields.length ? <ReportFilters fields={fields} values={values} /> : null}
        {answer.refusal ? <p className="m-3 rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-700">{answer.refusal}</p> : null}
        {answer.note ? <p className="m-3 rounded-md bg-blue-50 px-3 py-2 text-[13px] text-blue-800">{answer.note}</p> : null}
        {typeof answer.total === "number" ? (
          <p className="px-3 pt-2 text-xs text-gray-500">{formatCount(Math.min(answer.rows.length, answer.total))} of {formatCount(answer.total)}</p>
        ) : null}
        {answer.refusal ? null : <ReportTable columns={columns} rows={answer.rows} />}
      </section>
    </>
  );
}
