-- 0178 — the Procurement ERP's Supplier Group screen (the final Buying audit, 30 Nov 2026;
-- docs/purchase/16-final-audit-buying.md §6). The old site's Buying › Supplier › Supplier Group was a list and a
-- form; here the 15 groups were only a lookup behind a supplier's Supplier Group. The screen is the generic one
-- every Stock master uses (src/lib/purchase/doc), which keeps each record's old row in a `legacy` column.
--
-- WHAT. One nullable column, purchase_supplier_groups.legacy (jsonb), and its fill for the rows already there:
--   * the old site's 15 groups (the backup of 30-11-2026, tabSupplier Group, ordered as its tree) take their own
--     old row: creation, modified, owner, modified_by, lft / rgt, old_parent, idx, payment_terms (none set);
--   * any other group (made after that backup, which no screen could do) takes its row from its own columns.
-- Only rows whose legacy is still NULL are filled. Nothing else is touched: code, parent_code and is_group stay
-- as they are, and no other table is written. The Prisma side is PurchaseSupplierGroup.legacy.
--
-- ORDER. Apply BEFORE the code: the Supplier Group screen and the link check read the column.
--
-- Applied with:
--   npx prisma db execute --schema prisma/schema.prisma --file scripts/0178-purchase-supplier-group-form.sql
-- On production through the Neon SQL tool after a rehearsal on a throwaway branch and a backup branch, with the
-- owner's go-ahead (CLAUDE.md). NOT RUN by the lane that wrote it.
--
-- IDEMPOTENT. The column is added only when missing; rows are filled only while their legacy is NULL; a second run
-- changes nothing and logs nothing. One transaction. lock_timeout 5 s.
--
-- REFUSES, changing nothing, when action_log or purchase_supplier_groups is missing, or when legacy is already there
-- with another type.
--
-- Logged: one action_log row on the first run, with how many rows were filled from the old site and from columns.
--
-- UNDO (by hand, only before anyone has edited a group on the screen):
--   ALTER TABLE "purchase_supplier_groups" DROP COLUMN IF EXISTS "legacy";
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TEMP TABLE filled (source text, n int) ON COMMIT DROP;

-- ── refusals first: nothing is written unless all of it can be ─────────────
DO $$
DECLARE t text;
BEGIN
  IF to_regclass('action_log') IS NULL THEN
    RAISE EXCEPTION '0178 refused: table action_log missing. Nothing was changed.';
  END IF;
  IF to_regclass('purchase_supplier_groups') IS NULL THEN
    RAISE EXCEPTION '0178 refused: table purchase_supplier_groups missing (scripts/0159 first). Nothing was changed.';
  END IF;
  SELECT data_type INTO t FROM information_schema.columns
   WHERE table_schema = current_schema() AND table_name = 'purchase_supplier_groups' AND column_name = 'legacy';
  IF t IS NOT NULL AND t <> 'jsonb' THEN
    RAISE EXCEPTION '0178 refused: purchase_supplier_groups.legacy is already here as %, not jsonb. Nothing was changed.', t;
  END IF;
END $$;

-- ── the column ───────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = current_schema() AND table_name = 'purchase_supplier_groups' AND column_name = 'legacy') THEN
    ALTER TABLE "purchase_supplier_groups" ADD COLUMN "legacy" JSONB;
  END IF;
END $$;

-- ── the old site's 15 groups, their own rows (backup of 30-11-2026) ─────────
WITH old(code, legacy) AS (VALUES
    ('All Supplier Groups', '{"idx": "1", "lft": "1", "rgt": "30", "name": "All Supplier Groups", "owner": "Administrator", "creation": "2024-03-23 13:25:06.676177", "is_group": "1", "modified": "2024-03-23 13:25:06.676177", "docstatus": "0", "modified_by": "Administrator", "supplier_group_name": "All Supplier Groups"}'::jsonb),
    ('Services', '{"idx": "3", "lft": "2", "rgt": "3", "name": "Services", "owner": "Administrator", "creation": "2024-03-23 13:25:06.704997", "is_group": "0", "modified": "2024-03-23 13:25:06.704997", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "Administrator", "supplier_group_name": "Services", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('Local', '{"idx": "0", "lft": "4", "rgt": "5", "name": "Local", "owner": "Administrator", "creation": "2024-03-23 13:25:06.731553", "is_group": "0", "modified": "2024-03-23 13:25:06.731553", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "Administrator", "supplier_group_name": "Local", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('Raw Material', '{"idx": "9", "lft": "6", "rgt": "7", "name": "Raw Material", "owner": "Administrator", "creation": "2024-03-23 13:25:06.750019", "is_group": "0", "modified": "2024-03-23 13:25:06.750019", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "Administrator", "supplier_group_name": "Raw Material", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('Electrical', '{"idx": "13", "lft": "8", "rgt": "9", "name": "Electrical", "owner": "Administrator", "creation": "2024-03-23 13:25:06.769258", "is_group": "0", "modified": "2024-03-23 13:25:06.769258", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "Administrator", "supplier_group_name": "Electrical", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('Hardware', '{"idx": "16", "lft": "10", "rgt": "11", "name": "Hardware", "owner": "Administrator", "creation": "2024-03-23 13:25:06.793221", "is_group": "0", "modified": "2024-03-23 13:25:06.793221", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "Administrator", "supplier_group_name": "Hardware", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('Pharmaceutical', '{"idx": "0", "lft": "12", "rgt": "13", "name": "Pharmaceutical", "owner": "Administrator", "creation": "2024-03-23 13:25:06.806525", "is_group": "0", "modified": "2024-03-23 13:25:06.806525", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "Administrator", "supplier_group_name": "Pharmaceutical", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('Distributor', '{"idx": "0", "lft": "14", "rgt": "15", "name": "Distributor", "owner": "Administrator", "creation": "2024-03-23 13:25:06.822711", "is_group": "0", "modified": "2024-03-23 13:25:06.822711", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "Administrator", "supplier_group_name": "Distributor", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('CHEMICAL', '{"idx": "7", "lft": "16", "rgt": "17", "name": "CHEMICAL", "owner": "Administrator", "creation": "2024-03-29 11:43:33.404252", "is_group": "0", "modified": "2024-03-29 11:43:33.404252", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "Administrator", "supplier_group_name": "CHEMICAL", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('PACKING', '{"idx": "0", "lft": "18", "rgt": "19", "name": "PACKING", "owner": "Administrator", "creation": "2024-03-29 11:44:13.52773", "is_group": "0", "modified": "2024-03-29 11:44:13.52773", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "Administrator", "supplier_group_name": "PACKING", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('CONSUMABLES', '{"idx": "139", "lft": "20", "rgt": "21", "name": "CONSUMABLES", "owner": "Administrator", "creation": "2024-03-29 11:44:41.006056", "is_group": "0", "modified": "2024-03-29 11:44:41.006056", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "Administrator", "supplier_group_name": "CONSUMABLES", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('CAPITAL', '{"idx": "8", "lft": "22", "rgt": "23", "name": "CAPITAL", "owner": "Administrator", "creation": "2024-03-29 11:45:15.71978", "is_group": "0", "modified": "2024-03-29 11:45:15.71978", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "Administrator", "supplier_group_name": "CAPITAL", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('Finished Goods', '{"idx": "0", "lft": "24", "rgt": "25", "name": "Finished Goods", "owner": "padmakara@thepacific.group", "creation": "2024-04-15 18:05:50.795386", "is_group": "0", "modified": "2024-04-15 18:05:50.795386", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "padmakara@thepacific.group", "supplier_group_name": "Finished Goods", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('Printing & Stationery', '{"idx": "8", "lft": "26", "rgt": "27", "name": "Printing & Stationery", "owner": "padmakara@thepacific.group", "creation": "2024-10-29 11:55:46.986276", "is_group": "0", "modified": "2024-10-29 11:55:46.986276", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "padmakara@thepacific.group", "supplier_group_name": "Printing & Stationery", "parent_supplier_group": "All Supplier Groups"}'::jsonb),
    ('STEEL', '{"idx": "1", "lft": "28", "rgt": "29", "name": "STEEL", "owner": "salessupport@pacific-surfaces.com", "creation": "2025-10-27 16:09:18.529178", "is_group": "0", "modified": "2025-10-27 16:09:18.529178", "docstatus": "0", "old_parent": "All Supplier Groups", "modified_by": "salessupport@pacific-surfaces.com", "supplier_group_name": "STEEL", "parent_supplier_group": "All Supplier Groups"}'::jsonb)
), done AS (
  UPDATE "purchase_supplier_groups" g SET "legacy" = old.legacy
    FROM old
   WHERE g.code = old.code AND g."legacy" IS NULL
  RETURNING 1
)
INSERT INTO filled SELECT 'old site', count(*) FROM done;

-- ── any other group, from its own columns ───────────────────────────────────
WITH done AS (
  UPDATE "purchase_supplier_groups" g
     SET "legacy" = jsonb_strip_nulls(jsonb_build_object(
           'name', g.code, 'supplier_group_name', g.code, 'parent_supplier_group', g.parent_code,
           'old_parent', g.parent_code, 'is_group', CASE WHEN g.is_group THEN '1' ELSE '0' END, 'docstatus', '0', 'idx', '0'))
   WHERE g."legacy" IS NULL
  RETURNING 1
)
INSERT INTO filled SELECT 'columns', count(*) FROM done;

INSERT INTO action_log (id, actor, kind, model, summary, payload)
SELECT gen_random_uuid()::text, 'schema change (scripts/0178)', 'edit', 'PurchaseSupplierGroup',
       format('Procurement ERP Supplier Group screen (scripts/0178): legacy column; %s rows from the old site, %s from columns.',
              (SELECT n FROM filled WHERE source = 'old site'), (SELECT n FROM filled WHERE source = 'columns')),
       jsonb_build_object('action', '0178-purchase-supplier-group-form',
                          'filled_old_site', (SELECT n FROM filled WHERE source = 'old site'),
                          'filled_columns', (SELECT n FROM filled WHERE source = 'columns'))
WHERE NOT EXISTS (SELECT 1 FROM action_log WHERE payload->>'action' = '0178-purchase-supplier-group-form')
   OR (SELECT sum(n) FROM filled) > 0;

COMMIT;
