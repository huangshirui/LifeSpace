-- Final Content payload storage. Compatible with schema-91 Worker SQL and
-- the pre-Content production baseline (schema 86). No intermediate deploy.
-- Preserve historical migrations. Do not roll back to schema 87..90 Workers.
-- Verify existing JSON and active reference projection before rebuilding.
CREATE TABLE _content92_guard(ok INTEGER NOT NULL CHECK(ok=1));
INSERT INTO _content92_guard SELECT CASE WHEN
  (SELECT value FROM schema_metadata WHERE key='schema_version')='91'
  AND NOT EXISTS(SELECT 1 FROM content_entries WHERE value_json IS NULL OR NOT json_valid(value_json))
  AND NOT EXISTS(SELECT 1 FROM content_entries WHERE kind IN ('text','link','file') AND
    value_json IS NOT (CASE kind WHEN 'text' THEN json_quote(text_value) WHEN 'link' THEN json_object('url',link_url) WHEN 'file' THEN json_object('fileId',file_id) END))
  AND NOT EXISTS(SELECT 1 FROM content_entries c WHERE c.kind='file' AND c.deleted_at IS NULL AND NOT EXISTS(
    SELECT 1 FROM content_file_links p WHERE p.content_entry_id=c.id AND p.reference_path='/fileId' AND p.file_id=json_extract(c.value_json,'$.fileId')))
  AND NOT EXISTS(SELECT 1 FROM content_file_links p JOIN content_entries c ON c.id=p.content_entry_id
    WHERE c.kind<>'file' OR c.deleted_at IS NOT NULL OR p.reference_path<>'/fileId' OR p.file_id IS NOT json_extract(c.value_json,'$.fileId'))
  THEN 1 ELSE 0 END;

DROP TRIGGER trg_content_json_entries_insert;
DROP TRIGGER trg_content_json_entries_update;
DROP VIEW content_json_entries;
DROP TRIGGER trg_content_parent_insert;
DROP TRIGGER trg_content_identity_immutable;
DROP TRIGGER trg_content_parent_update;
DROP TRIGGER trg_content_file_insert;
DROP TRIGGER trg_content_file_update;
DROP TRIGGER trg_content_file_delete_guard;
DROP TRIGGER trg_content_change_delegation_consume;
DROP TRIGGER trg_content_json_legacy_insert;
DROP TRIGGER trg_content_json_legacy_update;
DROP TRIGGER trg_content_file_link_insert;
DROP TRIGGER trg_content_file_link_immutable;
DROP TRIGGER trg_content_file_link_sync_insert;
DROP TRIGGER trg_content_file_link_sync_update;
DROP INDEX idx_content_entries_parent_order;
DROP INDEX idx_content_entries_file_active;
DROP INDEX idx_content_entry_changes_entry_time;
DROP INDEX idx_content_entry_change_delegations_delegation;
DROP INDEX idx_content_file_links_file;

ALTER TABLE content_entries RENAME TO _content_entries_91;
ALTER TABLE content_entry_changes RENAME TO _content_entry_changes_91;
ALTER TABLE content_entry_change_delegations RENAME TO _content_entry_change_delegations_91;
ALTER TABLE content_file_links RENAME TO _content_file_links_91;

CREATE TABLE content_entries (
  id TEXT PRIMARY KEY CHECK(length(id)=36 AND substr(id,1,4)='cnt_' AND substr(id,5) NOT GLOB '*[^a-f0-9]*'),
  space_id TEXT NOT NULL REFERENCES spaces(id),
  parent_model_key TEXT NOT NULL,
  parent_record_id TEXT NOT NULL REFERENCES resource_records(id),
  kind TEXT NOT NULL CHECK(length(kind) BETWEEN 1 AND 63 AND substr(kind,1,1) GLOB '[a-z]' AND kind NOT GLOB '*[^a-z0-9_]*'),
  title TEXT CHECK(title IS NULL OR length(title) BETWEEN 1 AND 160),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(typeof(sort_order)='integer' AND sort_order BETWEEN 0 AND 1000000000),
  version INTEGER NOT NULL DEFAULT 1 CHECK(typeof(version)='integer' AND version>=1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  created_by_principal_type TEXT NOT NULL,
  created_by_principal_id TEXT NOT NULL,
  created_by_principal_name_snapshot TEXT NOT NULL,
  created_by_actor_type TEXT NOT NULL,
  created_by_actor_id TEXT NOT NULL,
  updated_by_principal_type TEXT NOT NULL,
  updated_by_principal_id TEXT NOT NULL,
  updated_by_principal_name_snapshot TEXT NOT NULL,
  updated_by_actor_type TEXT NOT NULL,
  updated_by_actor_id TEXT NOT NULL,
  mutation_token TEXT,
  value_json TEXT NOT NULL CHECK(json_valid(value_json))
);
CREATE TABLE content_entry_changes (
  id TEXT PRIMARY KEY CHECK(length(id)=37 AND substr(id,1,5)='cchg_' AND substr(id,6) NOT GLOB '*[^a-f0-9]*'),
  content_entry_id TEXT NOT NULL REFERENCES content_entries(id),
  space_id TEXT NOT NULL REFERENCES spaces(id),
  parent_model_key TEXT NOT NULL,
  parent_record_id TEXT NOT NULL REFERENCES resource_records(id),
  operation TEXT NOT NULL CHECK(operation IN ('create','update','delete')),
  version_before INTEGER,
  version_after INTEGER NOT NULL CHECK(version_after>=1),
  principal_type TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  application_id TEXT NOT NULL,
  delegation_id TEXT REFERENCES delegations(id),
  changed_fields_json TEXT NOT NULL CHECK(json_valid(changed_fields_json) AND json_type(changed_fields_json)='array'),
  occurred_at TEXT NOT NULL,
  UNIQUE(content_entry_id,version_after),
  CHECK((operation='create' AND version_before IS NULL AND version_after=1)
    OR (operation IN ('update','delete') AND version_before IS NOT NULL AND version_after=version_before+1))
);
CREATE TABLE content_entry_change_delegations (
  change_id TEXT NOT NULL REFERENCES content_entry_changes(id),
  delegation_id TEXT NOT NULL REFERENCES delegations(id),
  chain_position INTEGER NOT NULL CHECK(chain_position BETWEEN 0 AND 3),
  PRIMARY KEY(change_id,chain_position),
  UNIQUE(change_id,delegation_id)
);
CREATE TABLE content_file_links (
  content_entry_id TEXT NOT NULL REFERENCES content_entries(id),
  reference_path TEXT NOT NULL CHECK(length(reference_path) BETWEEN 1 AND 512 AND substr(reference_path,1,1)='/'),
  file_id TEXT NOT NULL REFERENCES files(id),
  PRIMARY KEY(content_entry_id,reference_path)
);
CREATE INDEX idx_content_file_links_file ON content_file_links(file_id);

INSERT INTO content_entries(id, space_id, parent_model_key, parent_record_id, kind, title, value_json, sort_order, version, created_at, updated_at, deleted_at, created_by_principal_type, created_by_principal_id, created_by_principal_name_snapshot, created_by_actor_type, created_by_actor_id, updated_by_principal_type, updated_by_principal_id, updated_by_principal_name_snapshot, updated_by_actor_type, updated_by_actor_id, mutation_token) SELECT id, space_id, parent_model_key, parent_record_id, kind, title, value_json, sort_order, version, created_at, updated_at, deleted_at, created_by_principal_type, created_by_principal_id, created_by_principal_name_snapshot, created_by_actor_type, created_by_actor_id, updated_by_principal_type, updated_by_principal_id, updated_by_principal_name_snapshot, updated_by_actor_type, updated_by_actor_id, mutation_token FROM _content_entries_91;
INSERT INTO content_entry_changes SELECT * FROM _content_entry_changes_91;
INSERT INTO content_entry_change_delegations SELECT * FROM _content_entry_change_delegations_91;
INSERT INTO content_file_links SELECT * FROM _content_file_links_91;
INSERT INTO _content92_guard SELECT CASE WHEN
  (SELECT count(*) FROM content_entries)=(SELECT count(*) FROM _content_entries_91)
  AND (SELECT count(*) FROM content_entry_changes)=(SELECT count(*) FROM _content_entry_changes_91)
  AND (SELECT count(*) FROM content_entry_change_delegations)=(SELECT count(*) FROM _content_entry_change_delegations_91)
  AND (SELECT count(*) FROM content_file_links)=(SELECT count(*) FROM _content_file_links_91)
  THEN 1 ELSE 0 END;
DROP TABLE _content_file_links_91;
DROP TABLE _content_entry_change_delegations_91;
DROP TABLE _content_entry_changes_91;
DROP TABLE _content_entries_91;
DROP TABLE _content92_guard;
CREATE INDEX idx_content_entries_parent_order
  ON content_entries(space_id,parent_model_key,parent_record_id,deleted_at,sort_order,created_at,id);
CREATE INDEX idx_content_entry_changes_entry_time ON content_entry_changes(content_entry_id,version_after DESC);
CREATE INDEX idx_content_entry_change_delegations_delegation ON content_entry_change_delegations(delegation_id,change_id);

CREATE TRIGGER trg_content_parent_insert
BEFORE INSERT ON content_entries
WHEN NOT EXISTS (
  SELECT 1 FROM resource_records r WHERE r.id=NEW.parent_record_id
  AND r.space_id=NEW.space_id AND r.model_key=NEW.parent_model_key AND r.deleted_at IS NULL
)
BEGIN SELECT RAISE(ABORT,'CONTENT_PARENT_UNAVAILABLE'); END;

CREATE TRIGGER trg_content_identity_immutable
BEFORE UPDATE OF id,space_id,parent_model_key,parent_record_id,kind ON content_entries
WHEN NEW.id IS NOT OLD.id OR NEW.space_id IS NOT OLD.space_id
  OR NEW.parent_model_key IS NOT OLD.parent_model_key OR NEW.parent_record_id IS NOT OLD.parent_record_id
  OR NEW.kind IS NOT OLD.kind
BEGIN SELECT RAISE(ABORT,'CONTENT_IDENTITY_IMMUTABLE'); END;

CREATE TRIGGER trg_content_parent_update
BEFORE UPDATE OF title,value_json,sort_order,deleted_at,version ON content_entries
WHEN NOT EXISTS (
  SELECT 1 FROM resource_records r WHERE r.id=NEW.parent_record_id
  AND r.space_id=NEW.space_id AND r.model_key=NEW.parent_model_key AND r.deleted_at IS NULL
)
BEGIN SELECT RAISE(ABORT,'CONTENT_PARENT_UNAVAILABLE'); END;

-- Retain the original built-in File reference semantics, including validation
-- on replacement of a soft-deleted entry's file. No per-kind payload columns.
CREATE TRIGGER trg_content_file_insert
BEFORE INSERT ON content_entries
WHEN NEW.kind='file' AND NOT EXISTS (
  SELECT 1 FROM files f JOIN file_upload_sessions u ON u.file_id=f.id
  WHERE f.id=json_extract(NEW.value_json,'$.fileId') AND f.space_id=NEW.space_id
  AND f.status='ready' AND f.encryption_key_version IS NULL
  AND u.space_id=NEW.space_id AND u.model_key=NEW.parent_model_key AND u.record_id=NEW.parent_record_id
  AND u.field_key='__content' AND u.destination='native' AND u.status='completed' AND u.encryption_key_version IS NULL
)
BEGIN SELECT RAISE(ABORT,'CONTENT_FILE_UNAVAILABLE'); END;

CREATE TRIGGER trg_content_file_update
BEFORE UPDATE OF value_json ON content_entries
WHEN NEW.kind='file' AND json_extract(NEW.value_json,'$.fileId') IS NOT json_extract(OLD.value_json,'$.fileId')
AND NOT EXISTS (
  SELECT 1 FROM files f JOIN file_upload_sessions u ON u.file_id=f.id
  WHERE f.id=json_extract(NEW.value_json,'$.fileId') AND f.space_id=NEW.space_id
  AND f.status='ready' AND f.encryption_key_version IS NULL
  AND u.space_id=NEW.space_id AND u.model_key=NEW.parent_model_key AND u.record_id=NEW.parent_record_id
  AND u.field_key='__content' AND u.destination='native' AND u.status='completed' AND u.encryption_key_version IS NULL
)
BEGIN SELECT RAISE(ABORT,'CONTENT_FILE_UNAVAILABLE'); END;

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
CREATE TRIGGER trg_content_file_link_sync_insert
AFTER INSERT ON content_entries
WHEN NEW.kind='file' AND NEW.deleted_at IS NULL
BEGIN
  INSERT INTO content_file_links(content_entry_id,reference_path,file_id)
  VALUES(NEW.id,'/fileId',json_extract(NEW.value_json,'$.fileId'));
END;
CREATE TRIGGER trg_content_file_link_sync_update
AFTER UPDATE OF value_json,deleted_at ON content_entries
WHEN NEW.kind='file' AND (json_extract(NEW.value_json,'$.fileId') IS NOT json_extract(OLD.value_json,'$.fileId') OR NEW.deleted_at IS NOT OLD.deleted_at)
BEGIN
  DELETE FROM content_file_links WHERE content_entry_id=NEW.id AND reference_path='/fileId';
  INSERT INTO content_file_links(content_entry_id,reference_path,file_id)
  SELECT NEW.id,'/fileId',json_extract(NEW.value_json,'$.fileId') WHERE NEW.deleted_at IS NULL;
END;

CREATE TRIGGER trg_content_file_delete_guard
BEFORE UPDATE OF status ON files
WHEN NEW.status<>'ready' AND OLD.status='ready' AND EXISTS (
  SELECT 1 FROM content_file_links WHERE file_id=OLD.id
)
BEGIN
  SELECT RAISE(ABORT,'CONTENT_FILE_IN_USE');
END;

CREATE TRIGGER trg_content_change_delegation_consume
BEFORE INSERT ON content_entry_change_delegations
WHEN EXISTS(SELECT 1 FROM delegations WHERE id=NEW.delegation_id AND max_uses=1)
BEGIN
  UPDATE delegations SET consumed_at=(SELECT occurred_at FROM content_entry_changes WHERE id=NEW.change_id),
    consumed_by_change_id=NEW.change_id
  WHERE id=NEW.delegation_id AND max_uses=1 AND consumed_at IS NULL AND revoked_at IS NULL
    AND (expires_at IS NULL OR julianday(expires_at)>julianday('now'));
  SELECT (CASE WHEN NOT EXISTS (
    SELECT 1 FROM delegations WHERE id=NEW.delegation_id AND max_uses=1 AND consumed_by_change_id=NEW.change_id
  ) THEN RAISE(ABORT,'DELEGATION_SINGLE_USE_UNAVAILABLE') END);
END;

-- Preserve schema-91 Worker write surface and conditional audit CAS behavior.
-- Compatibility view contains only canonical columns and no legacy sync.
CREATE VIEW content_json_entries AS SELECT id, space_id, parent_model_key, parent_record_id, kind, title, value_json, sort_order, version, created_at, updated_at, deleted_at, created_by_principal_type, created_by_principal_id, created_by_principal_name_snapshot, created_by_actor_type, created_by_actor_id, updated_by_principal_type, updated_by_principal_id, updated_by_principal_name_snapshot, updated_by_actor_type, updated_by_actor_id, mutation_token FROM content_entries;
CREATE TRIGGER trg_content_json_entries_insert
INSTEAD OF INSERT ON content_json_entries
BEGIN
  SELECT (CASE WHEN NEW.value_json IS NULL OR NOT json_valid(NEW.value_json)
    THEN RAISE(ABORT,'CONTENT_VALUE_INVALID') END);
  INSERT INTO content_entries(id, space_id, parent_model_key, parent_record_id, kind, title, value_json, sort_order, version, created_at, updated_at, deleted_at, created_by_principal_type, created_by_principal_id, created_by_principal_name_snapshot, created_by_actor_type, created_by_actor_id, updated_by_principal_type, updated_by_principal_id, updated_by_principal_name_snapshot, updated_by_actor_type, updated_by_actor_id, mutation_token) VALUES(NEW.id, NEW.space_id, NEW.parent_model_key, NEW.parent_record_id, NEW.kind, NEW.title, NEW.value_json, NEW.sort_order, NEW.version, NEW.created_at, NEW.updated_at, NEW.deleted_at, NEW.created_by_principal_type, NEW.created_by_principal_id, NEW.created_by_principal_name_snapshot, NEW.created_by_actor_type, NEW.created_by_actor_id, NEW.updated_by_principal_type, NEW.updated_by_principal_id, NEW.updated_by_principal_name_snapshot, NEW.updated_by_actor_type, NEW.updated_by_actor_id, NEW.mutation_token);
END;
CREATE TRIGGER trg_content_json_entries_update
INSTEAD OF UPDATE ON content_json_entries
BEGIN
  SELECT (CASE WHEN NEW.id IS NOT OLD.id OR NEW.space_id IS NOT OLD.space_id
    OR NEW.parent_model_key IS NOT OLD.parent_model_key OR NEW.parent_record_id IS NOT OLD.parent_record_id
    OR NEW.kind IS NOT OLD.kind THEN RAISE(ABORT,'CONTENT_IDENTITY_IMMUTABLE') END);
  SELECT (CASE WHEN NEW.value_json IS NULL OR NOT json_valid(NEW.value_json)
    THEN RAISE(ABORT,'CONTENT_VALUE_INVALID') END);
  UPDATE content_entries SET title=NEW.title, value_json=NEW.value_json, sort_order=NEW.sort_order, version=NEW.version, updated_at=NEW.updated_at, deleted_at=NEW.deleted_at, updated_by_principal_type=NEW.updated_by_principal_type, updated_by_principal_id=NEW.updated_by_principal_id, updated_by_principal_name_snapshot=NEW.updated_by_principal_name_snapshot, updated_by_actor_type=NEW.updated_by_actor_type, updated_by_actor_id=NEW.updated_by_actor_id, mutation_token=NEW.mutation_token WHERE id=OLD.id AND version=OLD.version;
END;

UPDATE schema_metadata SET value='92' WHERE key='schema_version';
