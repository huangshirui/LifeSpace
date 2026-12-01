-- Schema 89: additive Task subject filtering (#674).
-- Existing reference values and indexed relation projections are unchanged.
-- Preserve immutable Model Definition history; no new scalar index.
CREATE TABLE _schema89_task_subject_guard (
  schema_version INTEGER NOT NULL CHECK(schema_version=88),
  old_hash_count INTEGER NOT NULL CHECK(old_hash_count=1)
);
INSERT INTO _schema89_task_subject_guard
SELECT (SELECT CAST(value AS INTEGER) FROM schema_metadata WHERE key='schema_version'),
  (SELECT COUNT(*) FROM model_definitions WHERE model_key='task' AND state='published' AND schema_hash='c1aac009972a2c5676f07ce9df610bb089569abb7c0792ead3cca4c35bb293d4');
UPDATE model_definitions SET state='superseded',superseded_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE model_key='task' AND state='published' AND schema_hash='c1aac009972a2c5676f07ce9df610bb089569abb7c0792ead3cca4c35bb293d4';
INSERT INTO model_definitions (
  id,model_key,route_segment,version,state,definition_version,definition_json,
  schema_hash,compatibility,published_by_type,published_by_id,published_by_name_snapshot,published_at
)
SELECT 'mdl_catalog_task_20261201_subject_query','task','task',
  COALESCE((SELECT MAX(version) FROM model_definitions WHERE model_key='task'),0)+1,
  'published',1,'{"access":["read","write"],"actions":{"cancel":{"access":"write","guards":[{"errorCode":"TASK_ALREADY_CANCELLED","field":"status","message":"Task is already cancelled","op":"neq","value":"cancelled"}],"set":{"completedAt":null,"completedById":null,"completedByType":null,"status":"cancelled"}},"complete":{"access":"write","guards":[{"errorCode":"TASK_ALREADY_COMPLETED","field":"status","message":"Task is already completed","op":"neq","value":"completed"}],"set":{"completedAt":{"$ref":"now"},"completedById":{"$ref":"actor.id"},"completedByType":{"$ref":"actor.type"},"status":"completed"}},"reopen":{"access":"write","guards":[{"errorCode":"TASK_ALREADY_PENDING","field":"status","message":"Task is already pending","op":"neq","value":"pending"}],"set":{"completedAt":null,"completedById":null,"completedByType":null,"status":"pending"}},"skip-occurrence":{"access":"write","guards":[{"errorCode":"ACTION_NOT_AVAILABLE","field":"recurrenceOccurrenceId","message":"Only generated Tasks have a recurrence occurrence","op":"neq","value":null}],"set":{"completedAt":null,"completedById":null,"completedByType":null,"status":"cancelled"}}},"defaults":{"status":"pending"},"definitionVersion":1,"description":"Actionable work that someone intends or needs to complete. Use for chores, errands, reminders, follow-ups, purchases, submissions, calls, and other concrete to-dos. A due date is a deadline, not a scheduled time block. Do not use for an event merely because it has a date, or for a future aspiration with no concrete commitment. Examples: 明天交电费；提醒我买牛奶；周五前提交报告。","display":{"plural":"Tasks","singular":"Task"},"fields":{"assigneePersonIds":{"description":"People responsible for completing the task.","title":"Assignees","type":"person_list"},"completedAt":{"description":"When the task was completed, set by the authoritative completion Action.","nullable":true,"readOnly":true,"title":"Completed At","type":"datetime"},"completedById":{"description":"Identifier of the Actor that completed the task, set by the authoritative completion Action.","maxLength":100,"nullable":true,"readOnly":true,"title":"Completed By","type":"string"},"completedByType":{"description":"Type of Actor that completed the task, set by the authoritative completion Action.","nullable":true,"readOnly":true,"title":"Completed By Type","type":"enum","values":["user","service","device","agent"]},"description":{"description":"Supporting details about how or why to complete the task.","maxLength":5000,"nullable":true,"title":"Description","type":"text"},"dueDate":{"description":"The deadline date for completing the task, not a calendar time block.","nullable":true,"title":"Due Date","type":"date"},"name":{"description":"The concrete action or to-do to complete.","maxLength":100,"minLength":1,"required":true,"title":"Name","type":"string"},"recurrenceOccurrenceId":{"description":"Platform-owned stable occurrence identity for generated tasks.","immutable":true,"nullable":true,"readOnly":true,"title":"Recurrence Occurrence","type":"string"},"status":{"description":"Current lifecycle state of the task.","readOnly":true,"required":true,"title":"Status","type":"enum","values":["pending","completed","cancelled"]},"subject":{"description":"Business subject of the work: a Space Person or native Record.","nullable":true,"title":"Subject","type":"entity_ref"}},"key":"task","lifecycle":{"optimisticConcurrency":true,"softDelete":true},"query":{"filterable":["status","dueDate","assigneePersonIds","subject"],"searchable":["name","description"],"sortable":["dueDate","name"]},"referenceLabel":{"field":"name"},"semanticRelations":{"outgoing":["generated_from"]}}','c60cf0857c9e5026ed50debfea59956989fca30d8aac98e40dc4bdd2e31030a0','compatible',
  'service','svc_lifespace_bootstrap','LifeSpace schema 89 Task subject query',
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE EXISTS (SELECT 1 FROM model_definitions WHERE model_key='task' AND state='superseded' AND schema_hash='c1aac009972a2c5676f07ce9df610bb089569abb7c0792ead3cca4c35bb293d4');
UPDATE resource_records SET model_version=(SELECT version FROM model_definitions WHERE model_key='task' AND state='published')
WHERE model_key='task';
CREATE TABLE _schema89_task_subject_postflight (
  published_count INTEGER NOT NULL CHECK(published_count=1),
  new_hash_count INTEGER NOT NULL CHECK(new_hash_count=1),
  version_count INTEGER NOT NULL CHECK(version_count=0)
);
INSERT INTO _schema89_task_subject_postflight
SELECT (SELECT COUNT(*) FROM model_definitions WHERE model_key='task' AND state='published'),
  (SELECT COUNT(*) FROM model_definitions WHERE model_key='task' AND state='published' AND schema_hash='c60cf0857c9e5026ed50debfea59956989fca30d8aac98e40dc4bdd2e31030a0' AND compatibility='compatible'),
  (SELECT COUNT(*) FROM resource_records r JOIN model_definitions m ON m.model_key=r.model_key AND m.state='published' WHERE r.model_key='task' AND r.model_version<>m.version);
DROP TABLE _schema89_task_subject_postflight;
DROP TABLE _schema89_task_subject_guard;
UPDATE model_registry_state SET revision=revision+1,mutation_token=NULL,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE singleton=1;
DELETE FROM model_contract_state;
UPDATE schema_metadata SET value='89' WHERE key='schema_version';
