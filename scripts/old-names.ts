// The checks against the old site's own output (30-11-2026): this ERP renamed documents to the financial
// year of their own date (scripts/fy-rename.ts) — PUR-ORD/25-26/02512 dated 07-11-2026 is PUR-ORD/26-27/02512
// here — while the old site's prints keep the names it gave. A check finds the record by any year of its
// name, and writes the old site's year back into what it printed (the 2026-27 documents all carried the
// 25-26 prefix there) before comparing.
import { seriesInFy } from "../src/lib/purchase/financial-year";

/** The same name in every financial year it might carry here, the name itself first (a number may exist in two years). */
export const yearsOf = (name: string): string[] => [...new Set([name, ...Array.from({ length: 8 }, (_, i) => seriesInFy(name, 2021 + i))])];

/** The first of the names that exists (the given name itself before any other year's). */
export async function findByOldName<T>(name: string, find: (n: string) => Promise<T | null>): Promise<T | null> {
  for (const n of yearsOf(name)) {
    const r = await find(n);
    if (r) return r;
  }
  return null;
}

/** A printed text with this ERP's 2026-27 document numbers as the old site printed them (…/25-26/…). */
export const asOldSite = (text: string) => text.replace(/\b((?:PUR-ORD|PR|MAT-STE|MAT-QA)\/|GE-)26-27([/-])/g, "$125-26$2");
