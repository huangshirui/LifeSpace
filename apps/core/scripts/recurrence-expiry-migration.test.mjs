import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

test("schema 93/94/95 retains existing records and immutable occurrence and Change history", () => {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  const migration = name => readFileSync(new URL(name, dir), "utf8");
  try {
    for (const name of readdirSync(dir).sort().filter(name => /^\d{4}_.+\.sql$/u.test(name) && name < "0093"))
      db.exec(migration(name));
    db.exec(`
      INSERT INTO spaces(id,name,created_by_user_id,created_at,updated_at) VALUES('spc_test','Test','usr_test','old','old');
      INSERT INTO resource_records(id,space_id,model_key,model_version,created_by_type,created_by_id,updated_by_type,updated_by_id,version,created_at,updated_at,created_by_name_snapshot,updated_by_name_snapshot)
      VALUES ('rec_plan','spc_test','goal',3,'user','usr_test','user','usr_test',1,'old','old','Tester','Tester'),
             ('rec_task1','spc_test','task',11,'user','usr_test','user','usr_test',1,'old','old','Tester','Tester'),
             ('rec_task2','spc_test','task',11,'user','usr_test','user','usr_test',1,'old','old','Tester','Tester');
      INSERT INTO mdl_task(record_id,space_id,name,status,recurrenceOccurrenceId)
      VALUES('rec_task1','spc_test','History','completed','rco_first'),('rec_task2','spc_test','Current','pending','rco_next');
      INSERT INTO recurrence_plans(plan_record_id,space_id,model_key,revision,config_json,version,principal_type,principal_id,application_id,scopes_json,current_occurrence_id)
      VALUES('rec_plan','spc_test','goal',1,'[{"mode":"after_completion"},null]',1,'user','usr_test','app_test','[]','rco_next');
      INSERT INTO recurrence_occurrences(id,plan_record_id,revision,identity,due_date,task_record_id,outcome,predecessor_id)
      VALUES ('rco_first','rec_plan',1,'first','2026-11-01','rec_task1','completed',NULL),
             ('rco_next','rec_plan',1,'next','2026-12-01','rec_task2','active','rco_first');
      INSERT INTO resource_changes(id,record_id,space_id,model_key,operation,version_after,principal_type,principal_id,actor_type,actor_id,application_id,changed_fields_json,occurred_at)
      VALUES('chg_old','rec_task1','spc_test','task','create',1,'user','usr_test','service','svc_lifespace_recurrence','app_test','[]','old');
    `);
    const read = table => db.prepare("SELECT * FROM " + table + " ORDER BY rowid").all();
    const retained = Object.fromEntries(["resource_records","mdl_task","recurrence_occurrences","recurrence_plans","resource_changes"].map(table=>[table,read(table)]));
    for (const name of ["0093_resource_change_generation_source.sql","0094_recurrence_expiry.sql","0095_task_cancel_recurrence.sql"]) db.exec(migration(name));
    const added = new Set(["expiresOn","expires_at","expiry_next_attempt_at","generation_source_json"]);
    for (const [table, before] of Object.entries(retained))
      assert.deepEqual(read(table).map(row => Object.fromEntries(Object.entries(row).filter(([key])=>!added.has(key)))), before.map(row => ({...row})));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM task_expiry_schedule").get().n, 0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.throws(()=>db.exec("UPDATE resource_records SET deleted_at='new' WHERE id='rec_task2'"),/RECURRENCE_CURRENT_TASK_DELETE_FORBIDDEN/u);
  } finally { db.close(); }
});
