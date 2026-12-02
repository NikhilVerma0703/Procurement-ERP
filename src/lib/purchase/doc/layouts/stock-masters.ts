// The layouts the live capture of 21-11-2026 did not hold, generated from the final backup of
// 30-11-2026 by scripts/purchase/extract-layouts-pg.ts (the old site's tabDocType, tabDocField, Custom
// Fields and Property Setters): Stock › Settings' masters and the two settings forms (lane
// audit-stock-masters, 30-11-2026; docs/purchase/16-final-audit-stock-masters.md). Merged into LAYOUTS.
import type { DoctypeLayout } from "../layout";
import itemAttribute from "./item-attribute.json";
import itemAttributeValue from "./item-attribute-value.json";
import itemVariantSettings from "./item-variant-settings.json";
import stockSettings from "./stock-settings.json";
import uomCategory from "./uom-category.json";
import uomConversionFactor from "./uom-conversion-factor.json";
import variantField from "./variant-field.json";
import warehouseType from "./warehouse-type.json";

export const STOCK_MASTER_LAYOUTS: Record<string, DoctypeLayout> = {
  "Item Attribute": itemAttribute as DoctypeLayout,
  "Item Attribute Value": itemAttributeValue as DoctypeLayout,
  "Item Variant Settings": itemVariantSettings as DoctypeLayout,
  "Stock Settings": stockSettings as DoctypeLayout,
  "UOM Category": uomCategory as DoctypeLayout,
  "UOM Conversion Factor": uomConversionFactor as DoctypeLayout,
  "Variant Field": variantField as DoctypeLayout,
  "Warehouse Type": warehouseType as DoctypeLayout,
};
