-- Content v2: JSON value storage with a temporary legacy-write compatibility bridge.
-- Preserve parent/entry/change/delegation identities, versions and attribution.
-- Keep file_id as the relational File projection, and old text/link columns until
-- all old Worker instances are retired. No type-specific DDL for new JSON kinds.
-- Refuse a divergent schema before touching the old tables.
CREATE TABLE _content90_preflight (version TEXT NOT NULL CHECK(version='89'));
INSERT INTO _content90_preflight VALUES((SELECT value FROM schema_metadata WHERE key='schema_version'));
DROP TABLE _content90_preflight;
DROP TRIGGER trg_content_parent_insert;
DROP TRIGGER trg_content_identity_immutable;
DROP TRIGGER trg_content_parent_update;
DROP TRIGGER trg_content_file_insert;
DROP TRIGGER trg_content_file_update;
DROP TRIGGER trg_content_file_delete_guard;
DROP TRIGGER trg_content_change_delegation_consume;
DROP INDEX idx_content_entries_parent_order;
DROP INDEX idx_content_entries_file_active;
DROP INDEX idx_content_entry_changes_entry_time;
DROP INDEX idx_content_entry_change_delegations_delegation;
ALTER TABLE content_entries RENAME TO _content_entries_89;
ALTER TABLE content_entry_changes RENAME TO _content_entry_changes_89;
ALTER TABLE content_entry_change_delegations RENAME TO _content_entry_change_delegations_89;

CREATE TABLE content_entries (
  id TEXT PRIMARY KEY CHECK(length(id)=36 AND substr(id,1,4)='cnt_' AND substr(id,5) NOT GLOB '*[^a-f0-9]*'),
  space_id TEXT NOT NULL REFERENCES spaces(id),
  parent_model_key TEXT NOT NULL,
  parent_record_id TEXT NOT NULL REFERENCES resource_records(id),
  kind TEXT NOT NULL CHECK(length(kind) BETWEEN 1 AND 63 AND substr(kind,1,1) GLOB '[a-z]' AND kind NOT GLOB '*[^a-z0-9_]*'),
  title TEXT CHECK(title IS NULL OR length(title) BETWEEN 1 AND 160),
  text_value TEXT,
  file_id TEXT REFERENCES files(id),
  link_url TEXT,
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
  value_json TEXT CHECK(value_json IS NULL OR json_valid(value_json)),
  CHECK(
    (kind='text' AND text_value IS NOT NULL AND length(text_value) BETWEEN 1 AND 20000 AND file_id IS NULL AND link_url IS NULL)
    OR (kind='file' AND text_value IS NULL AND file_id IS NOT NULL AND link_url IS NULL)
    OR (kind='link' AND text_value IS NULL AND file_id IS NULL AND link_url IS NOT NULL AND length(link_url) BETWEEN 1 AND 2048)
    OR (kind NOT IN ('text','file','link') AND value_json IS NOT NULL AND text_value IS NULL AND file_id IS NULL AND link_url IS NULL)
  )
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

INSERT INTO content_entries SELECT c.*, CASE kind WHEN 'text' THEN json_quote(text_value) WHEN 'file' THEN json_object('fileId',file_id) WHEN 'link' THEN json_object('url',link_url) END FROM _content_entries_89 c;
INSERT INTO content_entry_changes SELECT * FROM _content_entry_changes_89;
INSERT INTO content_entry_change_delegations SELECT * FROM _content_entry_change_delegations_89;

-- Assert counts and populated values before removing previous tables.
CREATE TABLE _content90_guard (ok INTEGER NOT NULL CHECK(ok=1));
INSERT INTO _content90_guard SELECT CASE WHEN
  (SELECT count(*) FROM content_entries)=(SELECT count(*) FROM _content_entries_89)
  AND (SELECT count(*) FROM content_entry_changes)=(SELECT count(*) FROM _content_entry_changes_89)
  AND (SELECT count(*) FROM content_entry_change_delegations)=(SELECT count(*) FROM _content_entry_change_delegations_89)
  AND NOT EXISTS(SELECT 1 FROM content_entries WHERE value_json IS NULL)
  THEN 1 ELSE 0 END;
DROP TABLE _content90_guard;
DROP TABLE _content_entry_change_delegations_89;
DROP TABLE _content_entry_changes_89;
DROP TABLE _content_entries_89;

CREATE INDEX idx_content_entries_parent_order
  ON content_entries(space_id,parent_model_key,parent_record_id,deleted_at,sort_order,created_at,id);
CREATE INDEX idx_content_entries_file_active ON content_entries(file_id) WHERE deleted_at IS NULL;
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
BEFORE UPDATE OF title,text_value,file_id,link_url,value_json,sort_order,deleted_at,version ON content_entries
WHEN NOT EXISTS (
  SELECT 1 FROM resource_records r WHERE r.id=NEW.parent_record_id
  AND r.space_id=NEW.space_id AND r.model_key=NEW.parent_model_key AND r.deleted_at IS NULL
)
BEGIN SELECT RAISE(ABORT,'CONTENT_PARENT_UNAVAILABLE'); END;

CREATE TRIGGER trg_content_file_insert
BEFORE INSERT ON content_entries
WHEN NEW.kind='file' AND NOT EXISTS (
  SELECT 1 FROM files f JOIN file_upload_sessions u ON u.file_id=f.id
  WHERE f.id=NEW.file_id AND f.space_id=NEW.space_id AND f.status='ready' AND f.encryption_key_version IS NULL
    AND u.space_id=NEW.space_id AND u.model_key=NEW.parent_model_key AND u.record_id=NEW.parent_record_id
    AND u.field_key='__content' AND u.destination='native' AND u.status='completed' AND u.encryption_key_version IS NULL
)
BEGIN SELECT RAISE(ABORT,'CONTENT_FILE_UNAVAILABLE'); END;

CREATE TRIGGER trg_content_file_update
BEFORE UPDATE OF file_id ON content_entries
WHEN NEW.kind='file' AND NEW.file_id IS NOT OLD.file_id AND NOT EXISTS (
  SELECT 1 FROM files f JOIN file_upload_sessions u ON u.file_id=f.id
  WHERE f.id=NEW.file_id AND f.space_id=NEW.space_id AND f.status='ready' AND f.encryption_key_version IS NULL
    AND u.space_id=NEW.space_id AND u.model_key=NEW.parent_model_key AND u.record_id=NEW.parent_record_id
    AND u.field_key='__content' AND u.destination='native' AND u.status='completed' AND u.encryption_key_version IS NULL
)
BEGIN SELECT RAISE(ABORT,'CONTENT_FILE_UNAVAILABLE'); END;

CREATE TRIGGER trg_content_file_delete_guard
BEFORE UPDATE OF status ON files
WHEN NEW.status<>'ready' AND OLD.status='ready' AND EXISTS (
  SELECT 1 FROM content_entries c WHERE c.file_id=OLD.id AND c.deleted_at IS NULL
)
BEGIN SELECT RAISE(ABORT,'CONTENT_FILE_IN_USE'); END;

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

-- Old Worker may still insert/update the three legacy kinds during rollout.
-- Synchronize in the same SQL transaction; new Worker writes matching projections.
CREATE TRIGGER trg_content_json_legacy_insert AFTER INSERT ON content_entries
WHEN NEW.kind IN ('text','file','link') AND NEW.value_json IS NOT (CASE NEW.kind WHEN 'text' THEN json_quote(NEW.text_value) WHEN 'file' THEN json_object('fileId',NEW.file_id) WHEN 'link' THEN json_object('url',NEW.link_url) END)
BEGIN
  UPDATE content_entries SET value_json=(CASE NEW.kind WHEN 'text' THEN json_quote(NEW.text_value) WHEN 'file' THEN json_object('fileId',NEW.file_id) WHEN 'link' THEN json_object('url',NEW.link_url) END) WHERE id=NEW.id;
END;
CREATE TRIGGER trg_content_json_legacy_update AFTER UPDATE OF text_value,file_id,link_url,value_json ON content_entries
WHEN NEW.kind IN ('text','file','link') AND NEW.value_json IS NOT (CASE NEW.kind WHEN 'text' THEN json_quote(NEW.text_value) WHEN 'file' THEN json_object('fileId',NEW.file_id) WHEN 'link' THEN json_object('url',NEW.link_url) END)
BEGIN
  UPDATE content_entries SET value_json=(CASE NEW.kind WHEN 'text' THEN json_quote(NEW.text_value) WHEN 'file' THEN json_object('fileId',NEW.file_id) WHEN 'link' THEN json_object('url',NEW.link_url) END) WHERE id=NEW.id;
END;

UPDATE schema_metadata SET value='90' WHERE key='schema_version';
