import type { Metadata } from "next";
import { TrendsReport } from "@/components/purchase/buying/TrendsReport";

// Buying › Purchase Receipt Trends (the final Buying audit, 30-11-2026): components/purchase/buying/TrendsReport.tsx.

export const metadata: Metadata = { title: "Purchase Receipt Trends" };
export const dynamic = "force-dynamic";

export default async function PurchaseReceiptTrendsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <TrendsReport trans="Purchase Receipt" searchParams={await searchParams} />;
}
