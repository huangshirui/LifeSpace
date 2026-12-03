# Core D1 Migrations

Numbered Core database migrations will live here once implementation begins.

Migration history is append-only after deployment. Do not edit an already-applied production migration to change its meaning; add a new migration instead.


## 0057 Recurrence rollout

Preserve canonical Core-first → Identity rollout. Apply Core migrations in numeric order (0054 Relations, 0055 External, 0056 Relation integrity, 0057 Recurrence, 0058 review fixes), deploy Core, then deploy Identity 0.12.0. New generation fails closed until current-root introspection is available. Task subject/occurrence columns preserve existing data; the catalog snapshot is compatible and prior Registry/Contract history remains. Recurrence tables/indexes are capability projections, not per-business-model CRUD tables. Rollback pauses Plans/rolls back Workers and retains additive migrations; never delete history as a rollback shortcut.

## 0058 Runtime review fixes / 审核修复

Adds the indexed executable External refresh queue and Source disable/reactivate lifecycle, plus a commit-time guard against deleting the current completion-based Task. Historical generated Tasks remain deletable; cancel/skip/removing the recurrence rule remain explicit operations. Apply this additive migration before the integrated Worker; do not edit historical migration snapshots.

## 0059–0061 External business bindings / 外部业务绑定

Continue numeric order after 0058: 0059 binds a published External business definition to one active Space registration; 0060 extends the semantic junction to external identity metadata while retaining Native live-endpoint and atomic cleanup guards; 0061 adds bounded identity-presence observation and lifecycle queue parking. Existing payloads and Native history are retained. Apply all three before the integrated Core Worker. No Provider payload is copied into D1. Provider writes and local links have separate failure boundaries; rollback requires pausing affected bindings and retaining migration history. Staging must verify the exact candidate and isolated Provider Service Binding/Secrets before production rollout.

## 0062 Definition queue lifecycle / 定义生命周期调度

Parks existing schema work for retired External definitions, parks future retire operations, and resumes eligible schema/identity work after same-origin republication. Source reactivation retains the published-definition gate; legacy untyped registrations remain executable. Apply after 0061 before the repaired Worker. It retains bindings, observed identities, Provider records and Registry history; no Provider write or secret migration occurs.

## 0068 External record identity ownership / 外部记录身份归属

Existing External record IDs and mappings remain unchanged. Add a BEFORE INSERT trigger on `external_record_identities` so an Adapter cannot silently reuse a global recordId already owned by another External binding or source Space. Same-owner UPSERT remains allowed. The trigger executes inside the existing D1 audit/identity batch, without another Worker↔D1 round trip. A collision is an opaque contract failure on reads and an unknown write outcome after Provider mutation; never retry an uncertain Provider write automatically. Apply this migration before the corresponding Core Worker. No Provider data or bytes are copied or migrated.

## 0069 Record Icon one-time cutover / 图标元数据迁移

User-approved BREAKING migration. The migration adds `resource_records.icon_json`, copies
nonempty `mdl_day_record.icon` values into `{"type":"emoji","value":"…"}`, removes
`mdl_day_record.icon`, and publishes Baseline DayRecord version 6 with the new
hash `3a1d8cfdeaeb17b336359c4b2d7e7c9b5c6dda0e547cbb7622f60b4390f39dc7`.
Before applying in production, audit nonempty historical DayRecord icon strings:
unsupported non-Emoji values must be corrected before destructive migration.
Back up the production D1 database and perform an explicit Staging migration
and data-count/identity verification before the manually approved rollout.
Old HomeMew Mini clients are intentionally unsupported for the Days surface
during WeChat review. Do NOT implement a protocol compatibility layer.

## 0073 Baseline Description Compression / 模型描述压缩

Compatible description-only revisions for PersonGroup, Anniversary, Activity, Goal, PersonProfile and Habit. The migration checks expected old hashes, preserves published-version history, advances the published Registry and invalidates its contract cache. It changes no business data, fields, permissions, Actions or policies. Apply before the corresponding Worker; validate Staging before Production.

## 0076 Record Icon File link preservation and repair / 图标附件关联修复

The generic File projection previously removed every `resource_file_links` row on
normal Record PATCH, including the separate `__record_icon` link when the Icon
metadata was intentionally omitted. Core now preserves this field and only
`recordIconLinkStatements` may attach, replace or clear an Icon image link.

Migration 0076 restores only unambiguous missing Icon links: live Native Records
with image metadata, matching ready Files in the same Space, a completed Icon
upload session for the same Model/uploader, and no competing File link.
It changes no `icon_json`, File status, model definition, permissions, business
fields or record version/audit timestamps. Ineligible records are deliberately
left untouched for manual review. R2 bytes cannot be verified in D1; check any
remaining 404 against the corresponding `files.object_key` in the correct R2
bucket. Back up D1, validate candidate counts and affected Record downloads in
Staging, then use the normal manually approved Production release gates. Never
blindly re-upload or infer a different File ID.


## 0077 MCP domain Server definitions / 领域 MCP Server 发布目录

Adds Core-owned platform-control-plane MCP Server drafts and immutable versioned publication manifests. Each server has a stable `/mcp/{key}` path and a bounded list of published models and explicit operations. Publishing pins current Model Registry `version/schema_hash` and audits the human platform administrator and controlled executor. This does **not** create an active MCP transport, grant a client data authority, or configure OAuth. Adapter consumption and runtime exposure require a separately reviewed integration. The superseded V6 `unified_connections` migration 0077 was never merged; never combine it with this new migration. Rollback retains the additive table and publication history.


## 0078 MCP Server simple configuration lifecycle

Replaces the Schema 77 Draft/Publish catalog with one canonical current Server configuration (`config_json`), enabled flag and internal optimistic revision. It is an append-only **breaking control-plane** migration and must be applied before Core Worker and Console BFF/UI release. It preserves existing Server IDs, names, created/updated metadata and effective capability selections. If a Server had been published, the migration restores the published manifest's effective selected model operations rather than a separately edited uncommitted draft; legacy draft/withdrawn entries become disabled. The old version-history table is intentionally retired because MCP protocol does not require configuration publication versions; platform audit rows remain. Revert the Worker, not the data, if staging release fails. Run a Staging backup / snapshot before applying; Production is separately gated.

## 0079 Activity explicit lifecycle / 活动状态

Compatible additive model release (Issue #578): a required read-only status with server default active and five guarded Actions. Date fields are independent. Existing records all receive active as the conservative migration default, not an inferred completion fact. Preserves IDs, record versions, dates, relations, icons and historical Registry rows; updates only model version and new status. Fails closed unless schema 78 and the reviewed Activity v2 hash are active, and verifies record/storage counts. The SQL storage default protects legacy inserts during migration/Worker rollout. Apply before the Core Worker; verify staging and exact active Model Contract, and obtain explicit Production approval. Use the normal pre-release D1 snapshot/Time Travel gate; do not down-migrate or restore production data without Owner approval.


## 0080 Model Access Ceiling / 模型访问权限上限 (development candidate)

Additive sparse Core Authority storage for #589; no records backfilled, no Registry revision or Model Contract change. Only User entity type can be persisted in V1. Apply before candidate Worker. No configuration surface is exposed until all enforcement paths and governance checks are complete. Before a ceiling is set an old Worker can ignore the empty table; after activation never roll back to an implementation that ignores ceilings. No historical migration edits.

Schema 80 also adds a separate transaction-time Recurrence generation guard for User ceilings (Plan and Task) and a secret-free configuration audit table; no ordinary mutation round trip is added. Audit/configuration writers are not exposed by the partial implementation.


## 0085 Space encryption configuration (development candidate)

Additive, empty tables for the wrapped Space DEK and metadata-only revision audit (#663). No business data migration, record or File mutation, public route, or model declaration activation. Apply before any future consuming Worker. Do not roll back by deleting key envelopes; once encrypted data exists, an older Worker must not be used to read/write it. Staging acceptance required.


## 0086 Native File encryption (development candidate)

Add nullable immutable encryption key version to files and upload sessions. NULL is existing plaintext. Original metadata stays in existing columns; transfer MIME and size are derived from the candidate binary format. No file backfill or External change. Apply only with complete reviewed release.


## 0087 Content capability foundation (development candidate, #672)

Additive, empty ContentEntry, Change and Delegation evidence storage for optional Native Model Content. No baseline definition, existing record, parent version or File is changed. Parent ownership and file upload binding are guarded; retain active file references when the parent is soft-deleted or Content disabled. V1 types are plaintext text/file/link; encrypted content is a future separate type. This foundation alone is not a usable capability: do not deploy or publish enabled models until REST, authority, generated contracts, Console/MCP and integration acceptance are complete. Apply migration before the reviewed consuming Worker, and retain the tables on rollback.

## 0088 Content File isolation (development candidate, #672)

Prevents files uploaded specifically to Content from being attached through ordinary structured File fields, preserving the parent-record authorization boundary. Adds an indexed lookup for completed Content upload sessions. No existing data is rewritten. Schema 88 is still a development candidate; deployment requires full contract, authority and integration verification.


### 0091 Content JSON reference bridge

Additive migration after schema 90; old Workers continue to use original payload columns, new Workers use JSON-only content_json_entries view. Active File references are backfilled from JSON and synchronized transactionally for both write paths; File delete guard uses indexed content_file_links. No old column removal in this migration. After bridge deployment and retirement of pre-bridge Workers, a separately reviewed migration can rebuild Content tables without text_value, link_url or file_id while preserving the stable JSON write surface, history and reference projection. Rollback to pre-bridge code is permitted only while compatibility columns remain and no new kinds exist. Verify populated migration, old/new writes, reference integrity and audit/CAS before deployment.


### 0092 Final Content JSON-only storage

Preflight checks schema 91, canonical payload equivalence and exact active File projection. Rebuild Content tables, retaining all canonical rows, history and delegation evidence without replaying consumption; remove all three legacy payload columns and compatibility sync triggers. Keep the schema-91 view and its mutation semantics so the current Staging Worker remains compatible during migration-before-deploy. Native File links derive from JSON; the indexed delete guard remains. Production baseline 86 can apply 87..92 consecutively without intermediate Worker deployments. No pre-bridge Content Worker rollback after 92; use schema-91-compatible Worker or the documented recovery procedure. Do not modify historical migrations.
