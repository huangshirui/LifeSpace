-- Prevent reattachment of parent-bound Content uploads through ordinary File fields.
CREATE TRIGGER trg_content_file_reserved_link
BEFORE INSERT ON resource_file_links
WHEN EXISTS(SELECT 1 FROM file_upload_sessions u WHERE u.file_id=NEW.file_id AND u.field_key='__content' AND u.status='completed')
BEGIN SELECT RAISE(ABORT,'CONTENT_FILE_RESERVED'); END;
CREATE INDEX idx_file_upload_sessions_content_file ON file_upload_sessions(file_id) WHERE field_key='__content' AND status='completed';
UPDATE schema_metadata SET value='88' WHERE key='schema_version';
