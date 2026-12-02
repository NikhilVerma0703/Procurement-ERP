import type { Metadata } from "next";
import { TrendsReport } from "@/components/purchase/buying/TrendsReport";

// Buying › Purchase Order Trends (the final Buying audit, 30-11-2026): components/purchase/buying/TrendsReport.tsx.

export const metadata: Metadata = { title: "Purchase Order Trends" };
export const dynamic = "force-dynamic";

export default async function PurchaseOrderTrendsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <TrendsReport trans="Purchase Order" searchParams={await searchParams} />;
}
