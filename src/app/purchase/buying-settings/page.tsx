import type { Metadata } from "next";
import { DocumentView } from "@/components/purchase/doc/DocumentView";
import { PageHeader } from "@/components/purchase/layout/PageHeader";
import { BUYING_SETTINGS_HERE, buyingSettingsDoc, OLD_BUYING_SETTINGS_SAVED } from "@/lib/purchase/buying-settings";
import { LAYOUTS } from "@/lib/purchase/doc/layouts";
import { purchasePageGate } from "@/lib/purchase/server/page";

// Buying › Settings › Buying Settings (the final Buying audit, 30-11-2026; docs/purchase/16 §5): the old site's
// settings, in its form, read only — they were set once in March 2024 and this ERP keeps them as they were
// (lib/purchase/buying-settings.ts says where each one is followed).

export const metadata: Metadata = { title: "Buying Settings" };
export const dynamic = "force-dynamic";

export default async function BuyingSettingsPage() {
  await purchasePageGate("view");
  const layout = LAYOUTS["Buying Settings"];
  const labels = new Map(layout.fields.map((f) => [f.fieldname, f.label ?? f.fieldname]));
  return (
    <>
      <PageHeader crumbs={["Buying", "Settings"]} title="Buying Settings" />
      <div className="mb-3 rounded-md border border-blue-100 bg-blue-50 px-3 py-2 text-[13px] text-blue-800">
        These are the old site&apos;s Buying Settings, last saved there on 23-03-2024 by {OLD_BUYING_SETTINGS_SAVED.modifiedBy}. This ERP follows
        them as they were; they are shown here and not changed.
      </div>
      <section className="po-card">
        <DocumentView layout={layout} doc={buyingSettingsDoc()} options={{ currency: "INR" }} />
      </section>
      <section className="po-card mt-4 p-4">
        <h2 className="mb-2 text-sm font-semibold text-gray-900">Where each setting is followed here</h2>
        <table className="w-full text-[13px]">
          <tbody>
            {BUYING_SETTINGS_HERE.map((r) => (
              <tr key={r.fieldname} className="border-t border-gray-100 align-top">
                <td className="w-1/3 py-1.5 pr-3 font-medium text-gray-700">{labels.get(r.fieldname)}</td>
                <td className="py-1.5 text-gray-600">{r.here}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
