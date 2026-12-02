// The Buying DocTypes the final audit added (30-11-2026, docs/purchase/16-final-audit-buying.md), generated from the
// old site's backup by scripts/purchase/layout-from-backup.py (the same definitions the live capture of 21-11-2026
// served; that generator reproduces the captured Supplier, Address, Contact and Purchase Order layouts field for
// field). Kept out of index.ts's numbered imports so the other lanes' layouts merge without renumbering.
import type { DoctypeLayout } from "../layout";
import buyingSettings from "./buying-settings.json";
import supplierGroup from "./supplier-group.json";

export const BUYING_LAYOUTS: Record<string, DoctypeLayout> = {
  "Buying Settings": buyingSettings as DoctypeLayout,
  "Supplier Group": supplierGroup as DoctypeLayout,
};
