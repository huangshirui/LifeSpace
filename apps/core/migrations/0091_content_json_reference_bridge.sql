-- Additive bridge: the canonical owner workflow migrates before deploying Core.
-- Never drop legacy columns until the bridge Worker is deployed and older
-- Workers have retired. New Worker only writes the JSON view; legacy Workers
-- continue to use the physical table. No new Content kinds in this window.
CREATE TABLE _content91_preflight (ok INTEGER NOT NULL CHECK(ok=1));
INSERT INTO _content91_preflight SELECT CASE WHEN
  (SELECT value FROM schema_metadata WHERE key='schema_version')='90'
  AND NOT EXISTS(SELECT 1 FROM content_entries WHERE value_json IS NULL OR NOT json_valid(value_json))
  AND NOT EXISTS(SELECT 1 FROM content_entries WHERE kind='file' AND json_extract(value_json,'$.fileId') IS NOT file_id)
  THEN 1 ELSE 0 END;
DROP TABLE _content91_preflight;

CREATE TABLE content_file_links (
  content_entry_id TEXT NOT NULL REFERENCES content_entries(id),
  reference_path TEXT NOT NULL CHECK(length(reference_path) BETWEEN 1 AND 512 AND substr(reference_path,1,1)='/'),
  file_id TEXT NOT NULL REFERENCES files(id),
  PRIMARY KEY(content_entry_id,reference_path)
);
CREATE INDEX idx_content_file_links_file ON content_file_links(file_id);
-- Backfill active references only. Historical soft-deleted entries retain JSON.
INSERT INTO content_file_links(content_entry_id,reference_path,file_id)
SELECT id,'/fileId',json_extract(value_json,'$.fileId') FROM content_entries
WHERE kind='file' AND deleted_at IS NULL;

-- Any projected reference must remain a completed, ready, parent-bound
-- unencrypted Content upload. Existing references remain protected even when
-- the parent Record is hidden by soft deletion.
CREATE TRIGGER trg_content_file_link_insert
BEFORE INSERT ON content_file_links
WHEN NOT EXISTS (
  SELECT 1 FROM content_entries c JOIN files f ON f.id=NEW.file_id
  JOIN file_upload_sessions u ON u.file_id=f.id
  WHERE c.id=NEW.content_entry_id AND c.deleted_at IS NULL
  AND f.space_id=c.space_id AND f.status='ready' AND f.encryption_key_version IS NULL
  AND u.space_id=c.space_id AND u.model_key=c.parent_model_key
  AND u.record_id=c.parent_record_id AND u.field_key='__content'
  AND u.destination='native' AND u.status='completed' AND u.encryption_key_version IS NULL
)
BEGIN
  SELECT RAISE(ABORT,'CONTENT_FILE_UNAVAILABLE');
END;
CREATE TRIGGER trg_content_file_link_immutable
BEFORE UPDATE ON content_file_links
BEGIN
  SELECT RAISE(ABORT,'CONTENT_FILE_LINK_IMMUTABLE');
END;

-- During coexistence the legacy file_id is a synchronized compatibility
-- projection of value_json (schema 90). These triggers cover old writers too.
CREATE TRIGGER trg_content_file_link_sync_insert
AFTER INSERT ON content_entries
WHEN NEW.kind='file' AND NEW.deleted_at IS NULL
BEGIN
  INSERT INTO content_file_links(content_entry_id,reference_path,file_id)
  VALUES(NEW.id,'/fileId',NEW.file_id);
END;
CREATE TRIGGER trg_content_file_link_sync_update
AFTER UPDATE OF file_id,deleted_at ON content_entries
WHEN NEW.kind='file' AND (NEW.file_id IS NOT OLD.file_id OR NEW.deleted_at IS NOT OLD.deleted_at)
BEGIN
  DELETE FROM content_file_links WHERE content_entry_id=NEW.id AND reference_path='/fileId';
  INSERT INTO content_file_links(content_entry_id,reference_path,file_id)
  SELECT NEW.id,'/fileId',NEW.file_id WHERE NEW.deleted_at IS NULL;
END;
DROP TRIGGER trg_content_file_delete_guard;
CREATE TRIGGER trg_content_file_delete_guard
BEFORE UPDATE OF status ON files
WHEN NEW.status<>'ready' AND OLD.status='ready' AND EXISTS (
  SELECT 1 FROM content_file_links WHERE file_id=OLD.id
)
BEGIN
  SELECT RAISE(ABORT,'CONTENT_FILE_IN_USE');
END;

-- Stable JSON-only mutation surface for the new Worker. SQLite INSTEAD OF
-- triggers do not report base-row changes; Core checks the conditional audit
-- insert in the same D1 batch instead. No extra network round trip.
CREATE VIEW content_json_entries AS
SELECT id, space_id, parent_model_key, parent_record_id, kind, title, value_json, sort_order, version, created_at, updated_at, deleted_at, created_by_principal_type, created_by_principal_id, created_by_principal_name_snapshot, created_by_actor_type, created_by_actor_id, updated_by_principal_type, updated_by_principal_id, updated_by_principal_name_snapshot, updated_by_actor_type, updated_by_actor_id, mutation_token FROM content_entries;
CREATE TRIGGER trg_content_json_entries_insert
INSTEAD OF INSERT ON content_json_entries
BEGIN
  SELECT (CASE WHEN NEW.value_json IS NULL OR NOT json_valid(NEW.value_json)
    THEN RAISE(ABORT,'CONTENT_VALUE_INVALID') END);
  INSERT INTO content_entries(id, space_id, parent_model_key, parent_record_id, kind, title, value_json, sort_order, version, created_at, updated_at, deleted_at, created_by_principal_type, created_by_principal_id, created_by_principal_name_snapshot, created_by_actor_type, created_by_actor_id, updated_by_principal_type, updated_by_principal_id, updated_by_principal_name_snapshot, updated_by_actor_type, updated_by_actor_id, mutation_token, text_value, file_id, link_url)
  VALUES(NEW.id, NEW.space_id, NEW.parent_model_key, NEW.parent_record_id, NEW.kind, NEW.title, NEW.value_json, NEW.sort_order, NEW.version, NEW.created_at, NEW.updated_at, NEW.deleted_at, NEW.created_by_principal_type, NEW.created_by_principal_id, NEW.created_by_principal_name_snapshot, NEW.created_by_actor_type, NEW.created_by_actor_id, NEW.updated_by_principal_type, NEW.updated_by_principal_id, NEW.updated_by_principal_name_snapshot, NEW.updated_by_actor_type, NEW.updated_by_actor_id, NEW.mutation_token, CASE WHEN NEW.kind='text' THEN json_extract(NEW.value_json,'$') END, CASE WHEN NEW.kind='file' THEN json_extract(NEW.value_json,'$.fileId') END, CASE WHEN NEW.kind='link' THEN json_extract(NEW.value_json,'$.url') END);
END;
CREATE TRIGGER trg_content_json_entries_update
INSTEAD OF UPDATE ON content_json_entries
BEGIN
  SELECT (CASE WHEN NEW.id IS NOT OLD.id OR NEW.space_id IS NOT OLD.space_id
    OR NEW.parent_model_key IS NOT OLD.parent_model_key OR NEW.parent_record_id IS NOT OLD.parent_record_id
    OR NEW.kind IS NOT OLD.kind THEN RAISE(ABORT,'CONTENT_IDENTITY_IMMUTABLE') END);
  SELECT (CASE WHEN NEW.value_json IS NULL OR NOT json_valid(NEW.value_json)
    THEN RAISE(ABORT,'CONTENT_VALUE_INVALID') END);
  UPDATE content_entries SET title=NEW.title, value_json=NEW.value_json, sort_order=NEW.sort_order, version=NEW.version, updated_at=NEW.updated_at, deleted_at=NEW.deleted_at, updated_by_principal_type=NEW.updated_by_principal_type, updated_by_principal_id=NEW.updated_by_principal_id, updated_by_principal_name_snapshot=NEW.updated_by_principal_name_snapshot, updated_by_actor_type=NEW.updated_by_actor_type, updated_by_actor_id=NEW.updated_by_actor_id, mutation_token=NEW.mutation_token, text_value=CASE WHEN NEW.kind='text' THEN json_extract(NEW.value_json,'$') END, file_id=CASE WHEN NEW.kind='file' THEN json_extract(NEW.value_json,'$.fileId') END, link_url=CASE WHEN NEW.kind='link' THEN json_extract(NEW.value_json,'$.url') END
  WHERE id=OLD.id AND version=OLD.version;
END;

UPDATE schema_metadata SET value='91' WHERE key='schema_version';
