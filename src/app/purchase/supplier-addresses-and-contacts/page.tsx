import type { Metadata } from "next";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { ReportFilters, type ReportFilterField } from "@/components/purchase/stock/ReportFilters";
import { ReportMenu, ReportTable, type ReportColumn } from "@/components/purchase/stock/ReportTable";
import { loadSupplierAddressesAndContacts } from "@/lib/purchase/buying/report-data";
import { one } from "@/lib/purchase/buying/report-params";
import { supplierAddressesAndContacts } from "@/lib/purchase/buying/reports";
import { purchasePageGate } from "@/lib/purchase/server/page";

// Buying › Other Reports › Supplier Addresses And Contacts (the old "Address And Contacts" report with Party Type
// Supplier; the final Buying audit, 30-11-2026): each supplier with its addresses and contacts side by side
// (buying/reports.ts). The old report also took Customer and Sales Partner; this module holds suppliers.

export const metadata: Metadata = { title: "Supplier Addresses And Contacts" };
export const dynamic = "force-dynamic";

const COLUMNS: readonly ReportColumn[] = [
  { key: "supplier", label: "Supplier", kind: "text", width: 160 },
  { key: "supplierGroup", label: "Supplier Group", kind: "text", width: 150 },
  { key: "addressLine1", label: "Address Line 1", kind: "text", width: 160 },
  { key: "addressLine2", label: "Address Line 2", kind: "text", width: 120 },
  { key: "city", label: "City", kind: "text", width: 100 },
  { key: "state", label: "State", kind: "text", width: 100 },
  { key: "postalCode", label: "Postal Code", kind: "text", width: 90 },
  { key: "country", label: "Country", kind: "text", width: 90 },
  { key: "primaryAddress", label: "Is Primary Address", kind: "text", width: 80 },
  { key: "firstName", label: "First Name", kind: "text", width: 110 },
  { key: "lastName", label: "Last Name", kind: "text", width: 110 },
  { key: "phone", label: "Phone", kind: "text", width: 110 },
  { key: "mobileNo", label: "Mobile No", kind: "text", width: 110 },
  { key: "emailId", label: "Email Id", kind: "text", width: 160 },
  { key: "primaryContact", label: "Is Primary Contact", kind: "text", width: 80 },
];

export default async function SupplierAddressesAndContactsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await purchasePageGate("view");
  const sp = await searchParams;
  const supplier = one(sp.party_name);
  const fields: ReportFilterField[] = [{ name: "party_name", label: "Party Name", kind: "link", lookup: "supplier" }];
  const { parties, addresses, contacts } = await loadSupplierAddressesAndContacts(supplier);
  const rows = supplierAddressesAndContacts(parties, addresses, contacts);
  const tick = (b: boolean, any: unknown) => (any ? (b ? "Yes" : "No") : "");
  const view = rows.map((r) => ({ ...r, primaryAddress: tick(r.isPrimaryAddress, r.addressLine1 ?? r.city), primaryContact: tick(r.isPrimaryContact, r.firstName ?? r.emailId) }));
  return (
    <>
      <PageHeader crumbs={["Buying", "Other Reports"]} title="Supplier Addresses And Contacts" actions={<ReportMenu title="Supplier Addresses And Contacts" columns={COLUMNS} rows={view} />} />
      <section className="po-card">
        <ReportFilters fields={fields} values={{ party_name: supplier }} />
        <ReportTable columns={COLUMNS} rows={view} />
      </section>
    </>
  );
}
