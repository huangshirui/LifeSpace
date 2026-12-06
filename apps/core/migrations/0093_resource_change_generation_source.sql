-- Optional, immutable evidence on new generated Create Changes only.
-- No historical data mutation; old workers can continue to insert without it.
ALTER TABLE resource_changes ADD COLUMN generation_source_json TEXT
  CHECK(generation_source_json IS NULL OR (
    operation='create' AND json_valid(generation_source_json)
    AND json_type(generation_source_json)='object'
  ));
UPDATE schema_metadata SET value='93' WHERE key='schema_version';
