-- Stock Consumption (owner, 03-12-2026): the departments that consume stock, as the Consumables ERP keeps them
-- (Mixer, Distributor, Press, LB Line, Raw Material, Silos, Production, Polishing). A generic-store master
-- (doc/tool-screens.ts "Consumption Department"), so the store adds or disables one on its own screen.
-- Data only; a department already there is left as it is.
INSERT INTO "purchase_documents" ("id", "doctype", "erpnext_name", "doc_status", "legacy", "created_at", "updated_at", "created_by", "updated_by")
SELECT 'pdoc-cdept-' || md5(d.name), 'Consumption Department', d.name, 0,
       jsonb_build_object('name', d.name, 'department_name', d.name, 'enabled', '1', 'description', NULL, 'docstatus', '0', 'idx', '0',
                          'owner', 'Administrator', 'modified_by', 'Administrator',
                          'creation', to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS.US'),
                          'modified', to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS.US')),
       now(), now(), 'Administrator', 'Administrator'
FROM (VALUES ('Mixer'), ('Distributor'), ('Press'), ('LB Line'), ('Raw Material'), ('Silos'), ('Production'), ('Polishing')) AS d(name)
WHERE NOT EXISTS (SELECT 1 FROM "purchase_documents" p WHERE p.doctype = 'Consumption Department' AND p.erpnext_name = d.name);
