-- Candidate Native content encryption. Existing files/sessions remain plaintext.
-- Original metadata remains in existing columns; transfer attributes are derived.
ALTER TABLE files ADD COLUMN encryption_key_version INTEGER CHECK(encryption_key_version IS NULL OR encryption_key_version=1);
ALTER TABLE file_upload_sessions ADD COLUMN encryption_key_version INTEGER CHECK(encryption_key_version IS NULL OR (encryption_key_version=1 AND destination='native' AND field_key<>'__record_icon'));
CREATE TRIGGER trg_file_encryption_immutable
BEFORE UPDATE OF encryption_key_version ON files
WHEN NEW.encryption_key_version IS NOT OLD.encryption_key_version
BEGIN
  SELECT RAISE(ABORT,'FILE_ENCRYPTION_IMMUTABLE');
END;
CREATE TRIGGER trg_upload_encryption_immutable
BEFORE UPDATE OF encryption_key_version ON file_upload_sessions
WHEN NEW.encryption_key_version IS NOT OLD.encryption_key_version
BEGIN
  SELECT RAISE(ABORT,'FILE_ENCRYPTION_IMMUTABLE');
END;
UPDATE schema_metadata SET value='86' WHERE key='schema_version';
