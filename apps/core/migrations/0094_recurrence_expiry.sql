-- Extend closed lifecycle constraints and preserve all existing rows verbatim.
-- No historical Task outcomes, Change evidence or Record versions are rewritten.
CREATE TABLE _schema94_recurrence_guard(
 schema_version INTEGER CHECK(schema_version=93),
 task_definition_count INTEGER CHECK(task_definition_count=1)
);
INSERT INTO _schema94_recurrence_guard SELECT
 (SELECT CAST(value AS INTEGER) FROM schema_metadata WHERE key='schema_version'),
 (SELECT COUNT(*) FROM model_definitions WHERE model_key='task' AND state='published' AND schema_hash='c60cf0857c9e5026ed50debfea59956989fca30d8aac98e40dc4bdd2e31030a0');
DROP TABLE _schema94_recurrence_guard;
CREATE TABLE mdl_task_expiry (
 record_id TEXT PRIMARY KEY REFERENCES resource_records(id) ON DELETE CASCADE,
 space_id TEXT NOT NULL REFERENCES spaces(id),
 completedAt TEXT, completedById TEXT,
 completedByType TEXT CHECK(completedByType IS NULL OR completedByType IN ('user','service','device','agent')),
 description TEXT, dueDate TEXT, name TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','completed','cancelled','expired')),
 subject TEXT CHECK(subject IS NULL OR (json_valid(subject) AND json_type(subject)='object')),
 recurrenceOccurrenceId TEXT, expiresOn TEXT,
 UNIQUE(space_id,record_id)
);
INSERT INTO mdl_task_expiry(record_id,space_id,completedAt,completedById,completedByType,description,dueDate,name,status,subject,recurrenceOccurrenceId)
 SELECT record_id,space_id,completedAt,completedById,completedByType,description,dueDate,name,status,subject,recurrenceOccurrenceId FROM mdl_task;
DROP TABLE mdl_task;
ALTER TABLE mdl_task_expiry RENAME TO mdl_task;
CREATE INDEX idx_mdl_task_dueDate ON mdl_task(space_id,dueDate,record_id);
CREATE INDEX idx_mdl_task_name ON mdl_task(space_id,name,record_id);
CREATE INDEX idx_mdl_task_status ON mdl_task(space_id,status,record_id);
CREATE UNIQUE INDEX idx_mdl_task_recurrence_occurrence ON mdl_task(recurrenceOccurrenceId) WHERE recurrenceOccurrenceId IS NOT NULL;

DROP TRIGGER recurrence_current_task_delete;
CREATE TABLE recurrence_occurrences_expiry (
 id TEXT PRIMARY KEY, plan_record_id TEXT NOT NULL REFERENCES recurrence_plans(plan_record_id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, identity TEXT NOT NULL, due_date TEXT NOT NULL,
 task_record_id TEXT NOT NULL UNIQUE REFERENCES resource_records(id),
 predecessor_id TEXT REFERENCES recurrence_occurrences_expiry(id),
 outcome TEXT NOT NULL CHECK(outcome IN ('active','completed','cancelled','skipped','expired')),
 anchor_date TEXT,
 UNIQUE(plan_record_id,revision,identity)
);
INSERT INTO recurrence_occurrences_expiry(id,plan_record_id,revision,identity,due_date,task_record_id,predecessor_id,outcome,anchor_date)
 SELECT id,plan_record_id,revision,identity,due_date,task_record_id,predecessor_id,outcome,anchor_date FROM recurrence_occurrences;
DROP TABLE recurrence_occurrences;
ALTER TABLE recurrence_occurrences_expiry RENAME TO recurrence_occurrences;
CREATE UNIQUE INDEX idx_recurrence_predecessor ON recurrence_occurrences(predecessor_id,revision) WHERE predecessor_id IS NOT NULL;
CREATE INDEX idx_recurrence_active_future ON recurrence_occurrences(plan_record_id,due_date) WHERE outcome='active';
CREATE INDEX idx_recurrence_plan_occurrences ON recurrence_occurrences(plan_record_id,revision,due_date);
-- Task-owned derived scheduling index. Existing Tasks have no expiry; no backfill.
CREATE TABLE task_expiry_schedule (
 record_id TEXT PRIMARY KEY REFERENCES resource_records(id) ON DELETE CASCADE,
 space_id TEXT NOT NULL REFERENCES spaces(id),
 expires_at TEXT NOT NULL,
 pending INTEGER NOT NULL CHECK(pending IN (0,1))
);
CREATE INDEX idx_task_expiry_due ON task_expiry_schedule(expires_at,record_id) WHERE pending=1;
CREATE TRIGGER task_expiry_delete AFTER UPDATE OF deleted_at ON resource_records
WHEN NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL AND NEW.model_key='task'
BEGIN DELETE FROM task_expiry_schedule WHERE record_id=NEW.id; END;
CREATE TRIGGER recurrence_current_task_delete BEFORE UPDATE OF deleted_at ON resource_records
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL AND OLD.model_key='task'
AND EXISTS(SELECT 1 FROM recurrence_occurrences o JOIN recurrence_plans p ON p.plan_record_id=o.plan_record_id
  JOIN resource_records plan ON plan.id=p.plan_record_id AND plan.deleted_at IS NULL
  WHERE o.task_record_id=OLD.id AND p.current_occurrence_id=o.id
    AND o.outcome IN ('active','cancelled') AND json_extract(p.config_json,'$[0].mode')='after_completion')
BEGIN SELECT RAISE(ABORT,'RECURRENCE_CURRENT_TASK_DELETE_FORBIDDEN'); END;

UPDATE model_definitions SET state='superseded',superseded_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE model_key='task' AND state='published' AND schema_hash='c60cf0857c9e5026ed50debfea59956989fca30d8aac98e40dc4bdd2e31030a0';
INSERT INTO model_definitions(id,model_key,route_segment,version,state,definition_version,definition_json,
 schema_hash,compatibility,published_by_type,published_by_id,published_by_name_snapshot,published_at)
 SELECT 'mdl_catalog_task_recurrence_expiry','task','task',COALESCE(MAX(version),0)+1,'published',1,
 '{"access":["read","write"],"actions":{"cancel":{"access":"write","guards":[{"errorCode":"TASK_EXPIRED","field":"status","message":"Expired tasks are no longer actionable","op":"neq","value":"expired"},{"errorCode":"TASK_ALREADY_CANCELLED","field":"status","message":"Task is already cancelled","op":"neq","value":"cancelled"}],"set":{"completedAt":null,"completedById":null,"completedByType":null,"status":"cancelled"}},"complete":{"access":"write","guards":[{"errorCode":"TASK_EXPIRED","field":"status","message":"Expired tasks are no longer actionable","op":"neq","value":"expired"},{"errorCode":"TASK_ALREADY_COMPLETED","field":"status","message":"Task is already completed","op":"neq","value":"completed"}],"set":{"completedAt":{"$ref":"now"},"completedById":{"$ref":"actor.id"},"completedByType":{"$ref":"actor.type"},"status":"completed"}},"reopen":{"access":"write","guards":[{"errorCode":"TASK_EXPIRED","field":"status","message":"Expired tasks are no longer actionable","op":"neq","value":"expired"},{"errorCode":"TASK_ALREADY_PENDING","field":"status","message":"Task is already pending","op":"neq","value":"pending"}],"set":{"completedAt":null,"completedById":null,"completedByType":null,"status":"pending"}},"skip-occurrence":{"access":"write","guards":[{"errorCode":"TASK_EXPIRED","field":"status","message":"Expired tasks are no longer actionable","op":"neq","value":"expired"},{"errorCode":"ACTION_NOT_AVAILABLE","field":"recurrenceOccurrenceId","message":"Only generated Tasks have a recurrence occurrence","op":"neq","value":null}],"set":{"completedAt":null,"completedById":null,"completedByType":null,"status":"cancelled"}}},"defaults":{"status":"pending"},"definitionVersion":1,"description":"Actionable work that someone intends or needs to complete. Use for chores, errands, reminders, follow-ups, purchases, submissions, calls, and other concrete to-dos. A due date is a deadline, not a scheduled time block. Do not use for an event merely because it has a date, or for a future aspiration with no concrete commitment. Examples: 明天交电费；提醒我买牛奶；周五前提交报告。","display":{"plural":"Tasks","singular":"Task"},"fields":{"assigneePersonIds":{"description":"People responsible for completing the task.","title":"Assignees","type":"person_list"},"completedAt":{"description":"When the task was completed, set by the authoritative completion Action.","nullable":true,"readOnly":true,"title":"Completed At","type":"datetime"},"completedById":{"description":"Identifier of the Actor that completed the task, set by the authoritative completion Action.","maxLength":100,"nullable":true,"readOnly":true,"title":"Completed By","type":"string"},"completedByType":{"description":"Type of Actor that completed the task, set by the authoritative completion Action.","nullable":true,"readOnly":true,"title":"Completed By Type","type":"enum","values":["user","service","device","agent"]},"description":{"description":"Supporting details about how or why to complete the task.","maxLength":5000,"nullable":true,"title":"Description","type":"text"},"dueDate":{"description":"The deadline date for completing the task, not a calendar time block.","nullable":true,"title":"Due Date","type":"date"},"expiresOn":{"description":"Last local date on which this Task remains actionable; null means no automatic expiry.","nullable":true,"title":"Expires On","type":"date"},"name":{"description":"The concrete action or to-do to complete.","maxLength":100,"minLength":1,"required":true,"title":"Name","type":"string"},"recurrenceOccurrenceId":{"description":"Platform-owned stable occurrence identity for generated tasks.","immutable":true,"nullable":true,"readOnly":true,"title":"Recurrence Occurrence","type":"string"},"status":{"description":"Current lifecycle state of the task.","readOnly":true,"required":true,"title":"Status","type":"enum","values":["pending","completed","cancelled","expired"]},"subject":{"description":"Business subject of the work: a Space Person or native Record.","nullable":true,"title":"Subject","type":"entity_ref"}},"key":"task","lifecycle":{"optimisticConcurrency":true,"softDelete":true},"query":{"filterable":["status","dueDate","assigneePersonIds","subject"],"searchable":["name","description"],"sortable":["dueDate","name"]},"referenceLabel":{"field":"name"},"semanticRelations":{"outgoing":["generated_from"]}}','75677c58e09aa9c2015c02f898e58855a203e3325c5a097931e73947a310d001','breaking','service','svc_lifespace_bootstrap',
 'LifeSpace schema 94 recurrence expiry',strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM model_definitions WHERE model_key='task';
UPDATE model_registry_state SET revision=revision+1,mutation_token=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE singleton=1;
DELETE FROM model_contract_state;
UPDATE schema_metadata SET value='94' WHERE key='schema_version';
