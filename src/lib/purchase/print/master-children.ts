// The child rows of a Buying master for its Standard print (the final Buying audit, 30-11-2026; docs/purchase/16
// §10): the masters keep their rows in typed tables, and their list's overlay (doc/screens.ts MASTER_SCREENS) carries
// the parent's fields only, so the print reads the rows here, under the old fieldnames, in their order. Server only.

import "server-only";
import { db } from "../server/db";

type Row = Record<string, unknown>;

const links = (table: "purchase_address_links" | "purchase_contact_links", fk: "address_id" | "contact_id", id: string) =>
  db.$queryRawUnsafe<Row[]>(`SELECT link_doctype, link_name, link_title FROM ${table} WHERE ${fk} = $1 ORDER BY idx`, id);

/** The record's child tables by their fieldname, for the masters whose rows are kept apart; {} for any other. */
export async function masterChildren(doctype: string, id: string): Promise<Record<string, Row[]>> {
  switch (doctype) {
    case "Address":
      return { links: await links("purchase_address_links", "address_id", id) };
    case "Contact": {
      const [emails, phones, ls] = await Promise.all([
        db.$queryRaw<Row[]>`SELECT email_id, CASE WHEN is_primary THEN 1 ELSE 0 END AS is_primary FROM purchase_contact_emails WHERE contact_id = ${id} ORDER BY idx`,
        db.$queryRaw<Row[]>`SELECT phone, CASE WHEN is_primary_phone THEN 1 ELSE 0 END AS is_primary_phone, CASE WHEN is_primary_mobile_no THEN 1 ELSE 0 END AS is_primary_mobile_no
                            FROM purchase_contact_phones WHERE contact_id = ${id} ORDER BY idx`,
        links("purchase_contact_links", "contact_id", id),
      ]);
      return { email_ids: emails, phone_nos: phones, links: ls };
    }
    case "Purchase Taxes and Charges Template":
      return {
        taxes: await db.$queryRaw<Row[]>`
          SELECT r.category::text AS category, r.add_deduct_tax::text AS add_deduct_tax, r.charge_type::text AS charge_type, r.row_id, a.code AS account_head,
            r.description, r.rate::float8 AS rate, r.tax_amount::float8 AS tax_amount, CASE WHEN r.included_in_print_rate THEN 1 ELSE 0 END AS included_in_print_rate,
            r.gst_tax_type
          FROM purchase_tax_template_rows r LEFT JOIN purchase_accounts a ON a.id = r.account_head_id WHERE r.template_id = ${id} ORDER BY r.idx`,
      };
    case "Payment Terms Template":
      return {
        terms: await db.$queryRaw<Row[]>`
          SELECT payment_term_name AS payment_term, description, invoice_portion::float8 AS invoice_portion, mode_of_payment, due_date_based_on,
            credit_days, credit_months, discount_type, discount::float8 AS discount, discount_validity_based_on, discount_validity
          FROM purchase_payment_terms_template_rows WHERE template_id = ${id} ORDER BY idx`,
      };
    default:
      return {};
  }
}
