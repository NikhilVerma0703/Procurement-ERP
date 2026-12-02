-- 0184 — the old site's e-mail notifications in the Procurement ERP (owner, 30 Nov 2026: the final
-- completeness pass). The sixteen Notification records of the old ERPNext site, sent again on the same
-- events, need two small tables of the module's own (docs/purchase/16-notifications.md):
--
-- WHAT. Additions only. No existing row, type or constraint is touched.
--   purchase_settings            new: key (PK), value JSONB, updated_by, updated_at. The module's settings,
--                                key → JSON; "notifications" holds each rule's switch (all OFF) and what each
--                                old role stands for here. No row is inserted: no row = every rule off.
--   purchase_notification_log    new: id, rule, doctype, doc_name, event_key, value, status, recipients,
--                                subject, error, by_email, at; unique (rule, doctype, doc_name, event_key)
--                                — claimed before a mail goes, so an event is never mailed twice — and an
--                                index on at.
-- The DDL is Prisma's own for PurchaseSetting and PurchaseNotificationLog (the last two models of the
-- schema), made idempotent. Both tables are kept on a reload of the old site's data
-- (src/lib/purchase/migrate/load.ts KEEP_ON_RELOAD), as the import log is.
--
-- ORDER. Apply BEFORE the code: the admin screen /purchase/notifications and every save that could send a
-- notification read purchase_settings (a missing table reads as "every rule off", but the admin's save
-- would fail).
--
-- Applied with:
--   npx prisma db execute --schema prisma/schema.prisma --file scripts/0184-purchase-notifications.sql
-- On production through the Neon SQL tool after a rehearsal on a throwaway branch and a backup branch.
-- NOT RUN by the branch that adds it (lane/notifications, 30 Nov 2026): the owner's go-ahead first.
--
-- IDEMPOTENT. Every object is added only when missing; a second run changes nothing and logs nothing.
-- One transaction. lock_timeout 5 s.
--
-- REFUSES, changing nothing, when action_log is missing, or either table is already there without one of
-- its columns.
--
-- UNDO (by hand; it forgets every switch, every role's addresses and the record of what was sent):
--   DROP TABLE IF EXISTS "purchase_notification_log";
--   DROP TABLE IF EXISTS "purchase_settings";
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TEMP TABLE added (what text, kind text) ON COMMIT DROP;

DO $$
DECLARE hit text;
BEGIN
  IF to_regclass('action_log') IS NULL THEN
    RAISE EXCEPTION '0184 refused: table action_log missing. Nothing was changed.';
  END IF;
  IF to_regclass('purchase_settings') IS NOT NULL THEN
    SELECT string_agg(c, ', ' ORDER BY c) INTO hit
      FROM unnest(ARRAY['key','value','updated_by','updated_at']) AS c
     WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns
                        WHERE table_schema = current_schema() AND table_name = 'purchase_settings' AND column_name = c);
    IF hit IS NOT NULL THEN
      RAISE EXCEPTION '0184 refused: purchase_settings is already here without column(s) %. Nothing was changed.', hit;
    END IF;
  END IF;
  IF to_regclass('purchase_notification_log') IS NOT NULL THEN
    SELECT string_agg(c, ', ' ORDER BY c) INTO hit
      FROM unnest(ARRAY['id','rule','doctype','doc_name','event_key','value','status','recipients','subject','error','by_email','at']) AS c
     WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns
                        WHERE table_schema = current_schema() AND table_name = 'purchase_notification_log' AND column_name = c);
    IF hit IS NOT NULL THEN
      RAISE EXCEPTION '0184 refused: purchase_notification_log is already here without column(s) %. Nothing was changed.', hit;
    END IF;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('purchase_settings') IS NULL THEN
    CREATE TABLE "purchase_settings" (
      "key" TEXT NOT NULL,
      "value" JSONB NOT NULL,
      "updated_by" TEXT,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "purchase_settings_pkey" PRIMARY KEY ("key")
    );
    INSERT INTO added VALUES ('table purchase_settings', '2 table');
  END IF;

  IF to_regclass('purchase_notification_log') IS NULL THEN
    CREATE TABLE "purchase_notification_log" (
      "id" TEXT NOT NULL,
      "rule" TEXT NOT NULL,
      "doctype" TEXT NOT NULL,
      "doc_name" TEXT NOT NULL,
      "event_key" TEXT NOT NULL,
      "value" TEXT,
      "status" TEXT NOT NULL,
      "recipients" TEXT,
      "subject" TEXT,
      "error" TEXT,
      "by_email" TEXT,
      "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "purchase_notification_log_pkey" PRIMARY KEY ("id")
    );
    INSERT INTO added VALUES ('table purchase_notification_log', '2 table');
  END IF;
  IF to_regclass('purchase_notification_log_rule_doctype_doc_name_event_key_key') IS NULL THEN
    CREATE UNIQUE INDEX "purchase_notification_log_rule_doctype_doc_name_event_key_key" ON "purchase_notification_log"("rule", "doctype", "doc_name", "event_key");
    INSERT INTO added VALUES ('unique index purchase_notification_log_rule_doctype_doc_name_event_key_key', '3 index');
  END IF;
  IF to_regclass('purchase_notification_log_at_idx') IS NULL THEN
    CREATE INDEX "purchase_notification_log_at_idx" ON "purchase_notification_log"("at");
    INSERT INTO added VALUES ('index purchase_notification_log_at_idx', '3 index');
  END IF;
END $$;

INSERT INTO action_log (id, actor, kind, model, summary, payload)
SELECT gen_random_uuid()::text, 'schema change (scripts/0184)', 'edit', 'PurchaseSetting',
       format('Procurement ERP: the old site''s e-mail notifications, settings and send log (scripts/0184): %s.',
              CASE WHEN count(*) = 0 THEN 'all of it already in place'
                   ELSE string_agg(what, '; ' ORDER BY kind, what) END),
       jsonb_build_object('action', '0184-purchase-notifications',
                          'added', COALESCE(jsonb_agg(what ORDER BY kind, what), '[]'::jsonb))
FROM added
HAVING count(*) > 0
    OR NOT EXISTS (SELECT 1 FROM action_log WHERE payload->>'action' = '0184-purchase-notifications');

COMMIT;
