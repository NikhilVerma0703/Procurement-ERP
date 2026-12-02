// The Stock workspace's Tools card (final audit, 30-11-2026, docs/purchase/16): the layouts the capture of
// 21-11-2026 did not hold, generated from the old site's own definitions in its backup of 30-11-2026
// (erpnext_legacy "tabDocType", "tabDocField", "tabCustom Field", "tabProperty Setter"), in the capture's
// shape. Quality Inspection Template (and its parameter row) was never used on the old site (0 records,
// hidden on the inspection by a property setter); Quick Stock Balance is a single (a tool, no records).
import type { DoctypeLayout } from "../layout";
import qit from "./quality-inspection-template.json";
import iqip from "./item-quality-inspection-parameter.json";
import qsb from "./quick-stock-balance.json";

export const STOCK_TOOL_LAYOUTS: Record<string, DoctypeLayout> = {
  "Quality Inspection Template": qit as DoctypeLayout,
  "Item Quality Inspection Parameter": iqip as DoctypeLayout,
  "Quick Stock Balance": qsb as DoctypeLayout,
};
