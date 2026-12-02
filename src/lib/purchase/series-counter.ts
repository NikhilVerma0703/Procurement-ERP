// Takes the next number of a naming series inside a save's transaction (purchase_naming_series holds each
// prefix's count, carried on from the old site's tabSeries; the row lock orders two saves). A prefix met
// for the first time starts from the count of the year before when financial-year.ts says so (FY 2026-27,
// owner 26-11-2026), else from 1.
import "server-only";
import type { Prisma } from "@prisma/client";
import { carryOverPrefixes } from "./financial-year";

export async function nextInSeries(tx: Prisma.TransactionClient, prefix: string, digits = 5): Promise<string> {
  // The latest earlier year with a count (carryOverPrefixes lists them latest first).
  const from = carryOverPrefixes(prefix);
  // A carried prefix stays AHEAD of the year it carries from, not only on its first number (owner, 1 Dec 2026:
  // "last PI ended at 2587 in the old ERP, our ERP is starting from some lower number"). The old site's
  // documents keep arriving under the old year's prefix (the top-up of 30-11-2026 brought PUR-ORD/25-26/02567 to
  // 02587 and raised that counter), while PUR-ORD/26-27/ had already started at 02567 on 25-11-2026; it went on
  // from there and reused numbers the old site had taken. So the next number is one past the HIGHER of the two.
  const rows = await tx.$queryRaw<{ current: number }[]>`
    WITH carried AS (
      SELECT COALESCE((SELECT s.current FROM purchase_naming_series s WHERE s.prefix = ANY(${from}::text[])
                       ORDER BY array_position(${from}::text[], s.prefix) LIMIT 1), 0) AS n
    )
    INSERT INTO purchase_naming_series (prefix, current)
    VALUES (${prefix}, (SELECT n FROM carried) + 1)
    ON CONFLICT (prefix) DO UPDATE SET current = GREATEST(purchase_naming_series.current, (SELECT n FROM carried)) + 1
    RETURNING current`;
  return `${prefix}${String(rows[0].current).padStart(digits, "0")}`;
}
