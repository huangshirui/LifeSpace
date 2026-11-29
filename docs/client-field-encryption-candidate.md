# Client-side Field Encryption / 客户端字段加密

Status: **Implementation candidate / 实施候选** — #663. Not a published contract, not deployed. Until the validator, runtime, public contracts and tests converge, encrypted field declarations remain unsupported. This document does not override the current Model Definition v1 specification.

## 1. Accepted scope

- One password and independent randomly generated data encryption key (DEK) per source Space. The password-derived key encryption key (KEK) wraps the DEK; no server-side encryption or decryption and no plaintext key/password sent to the platform.
- Native Model Definition opts in using a proposed boolean `encrypted: true` for `string`, `text`, `file`, `file_list` only. Missing/false retains existing semantics. No record-level toggle, other logical types, External Models or `file_ref_list`.
- File / file_list encrypt each original binary payload separately; stable File IDs, list order, original filename, MIME, size, relationship and audit metadata remain visible. File content is never embedded in a Record.
- Core owns the Space key envelope and field policy, not a user's unlock state. Account is the Space self-service experience; applications decide unlock duration, page navigation and logout cleanup. SDK does not persist raw keys or plaintext.
- Space Owner initializes and changes the wrapping password. Members can use the same Space password. No password recovery, forced reset, DEK rotation, disable/decrypt migration or per-member cryptographic key distribution in v1.
- Ordinary fields remain usable without a key. Optional encrypted fields may remain absent/null under existing required/nullable semantics. Any non-null encrypted write requires an initialized key. No existing plaintext field may silently switch to encrypted or back.

## 2. Architecture and threat model

This is a Semantics / storage confidentiality mechanism over durable Shared World and Shared Knowledge; it supports Space Boundary, Durable Shared Reality, Bounded Authority and Governed Change. It is not a new top-level ontology, independent service, identity system or application-specific model. Source Space ownership and existing Principal / Actor / Application Context, Data Grant, Delegation, model policy, File transfer and audit rules remain authoritative.

Database/R2/backup disclosure or honest-but-curious servers must reveal no protected content without the password. Visible metadata, equality of File IDs, sizes, access patterns, record existence and nonencrypted fields are not hidden. This is not protection against malicious client code, compromised devices, weak-password offline guessing, data intentionally disclosed by a recipient, or a malicious writer uploading fabricated envelopes. Core can check shape and authorization, not authenticate the secret plaintext or prove it was encrypted correctly. AEAD verification belongs to the client. A revoked Grant blocks subsequent authorized access, not cached bytes or keys; changing the password only rewraps the same DEK and cannot revoke a previous holder of the key. Users must be warned of irreversible loss and the absence of key-compromise recovery in v1.

## 3. Proposed wire and key contract

Candidate cipher: AES-256-GCM with a fresh 96-bit CSPRNG nonce for every encryption (including each DEK wrap), 128-bit authentication tag, and domain-separated authenticated additional data (AAD). The client uses an audited crypto implementation, never custom cipher code. The DEK is 32 random bytes generated on the client; distinguish immutable DEK version from optimistic wrapping configuration revision. A password change creates a fresh KDF salt and wrapping nonce and changes only the wrapping revision. A key version is never reused for a different key. Do not reuse nonces or deterministically encrypt to enable query.

KDF candidate: Argon2id with stored salt, algorithm version and bounded memory/time/parallelism parameters; select the exact interoperable profile after browser/target-client benchmarks and security review. Do not silently downgrade to an alternate KDF. Strictly validate untrusted profile parameters before allocating memory; no remote fallback, password verifier or recoverable server copy. All crypto values have a versioned canonical representation; binary text uses canonical unpadded base64url.

Proposed Space encryption configuration representation (names and bounds finalized with OpenAPI implementation):

```json
{
  "keyVersion": 1,
  "revision": 1,
  "kdf": {"algorithm": "argon2id", "salt": "...", "memoryKiB": 65536, "iterations": 3, "parallelism": 1},
  "wrappedDek": {"algorithm": "A256GCM", "nonce": "...", "ciphertext": "..."}
}
```

Illustrative parameters only; not production configuration. The encrypted DEK includes the authentication tag. Wrapping AAD includes format/domain, source Space ID, key version and canonical KDF profile. There is no server-side unlock endpoint. Proposed control plane is ordinary Space self-service, not Console platform-admin and not Identity: read authorized wrapped metadata, initialize once, replace wrapping with expected revision. Only an active direct User Owner with the appropriate existing Space manage scope may initialize or replace. The client verifies the old password by unwrapping, then rewraps the same DEK. Core cannot independently prove the new wrapping contains the same DEK, so owner-controlled mutation remains a destructive-risk operation. Audit only nonsecret version/revision and actor evidence; never log wrapped key payloads, salts unnecessarily, passwords, raw keys or signed URLs.

Wrapped metadata must be obtainable by a direct User with current source Space data access, including a model-only Data Grant, without granting Space membership/detail/management access. Finalize a narrowly authorized model-bound projection or equivalent existing authority check for nonmembers; do not broaden `spaces:read` or grant hidden authority. Machine/Agent paths do not receive keys automatically; ordinary ciphertext CRUD remains bounded by existing model authority.

## 4. Model and record contract

Example proposed logical definition:

```json
{
  "documentNumber": {"type":"string","encrypted":true},
  "notes": {"type":"text","encrypted":true,"nullable":true},
  "attachments": {"type":"file_list","encrypted":true}
}
```

- Reject encryption metadata on all other types and External origin. Normalize absent/false compatibly without changing existing model schema hashes. Expose logical type, encryption flag, and exact wire schema in immutable mct, Runtime semantic Discovery and Generic Operation projection. Never manually edit generated artifacts.
- String/Text non-null wire value uses a strict versioned encrypted envelope with DEK version, nonce and ciphertext+tag (proposed compact string format to preserve typed TEXT storage). Reject unknown versions, malformed encodings, invalid nonce/tag lengths, oversized payload and plaintext downgrade. Never trim or normalize ciphertext as if it were plaintext. Client applies existing logical constraints before encrypting; server applies separately bounded wire constraints and cannot enforce plaintext length/content. Use bounded ciphertext storage and payload limits; account for base64/AEAD expansion.
- Domain-separated AAD must bind source Space, model and field. Existing create paths allocate `rec_*` inside Core (generic-resource.ts); finalize record binding design before freezing the v1 wire format. Either provide a safe immutable pre-encryption identity for Create/Batch or explicitly document the lack of within-field cross-record replay binding; do not pretend a server-assigned record ID is already known at encryption time. AEAD is not a substitute for record optimistic concurrency.
- Exclude encrypted fields from query/search/filter/sort/aggregation and indexes, including Canonical Query, legacy projections and reference labels/templates. Reject defaults, action/guard/policy/Capability field dependencies that require plaintext; existing identity and record access policy stays enforced. No silently incomplete query or server-side computed plaintext.
- Write validation applies to Create, Update, Bulk, Batch, actions, import, and every other mutation route. Required/nullability and current key initialization checked before persistence; changes to an already-published field's encryption state rejected in v1. Preserve unencrypted existing models and contract hashes. Never automatically migrate existing records or rewrite historical snapshots.
- Store only ciphertext in ordinary typed rows, audit/change history, outbox, cache, backup/export and any derived context. Eventing stays reference-only. Validation errors must contain static field/reason hints, never submitted contents. Existing consumers may retain opaque values or explicitly reject unsupported encrypted-field writes; adapters must not decrypt.

## 5. Native File contract

Current flow in `apps/core/src/file-routes.ts`: begin session -> presigned PUT to uploads/native -> verify object size/MIME -> promote to permanent R2 files -> publish File row -> separate record attachment. Download is authorized record-field-linked signed GET. Reuse this flow and its current authorization, original upload model ceiling, Principal/Actor/session binding, expiry, lifecycle and race protections.

- Extend session/ready File metadata with versioned encryption profile, keyVersion and separate original vs transmitted size/MIME. Preserve File ID/list logical schema. Encrypted bytes use an authenticated versioned binary format with fresh nonce, tag, and source Space/File identity AAD. The encrypted upload body is served as opaque binary (not executable original MIME); original metadata remains available to clients. Begin can preallocate File ID before client encryption; ensure exact encrypted-size calculation and return the immutable identity needed for AAD, or finalize an equivalent stable binding before implementation.
- Encrypt before PUT, never promote plain bytes into encrypted-field File records. Server validates transfer shape, encrypted-format metadata, size and header where applicable, not the AEAD tag. Encrypted ready File reference is legal only for encrypted Native file/file_list, same Space and correct key version; do not let ordinary files be attached to encrypted fields or encrypted files be used as ordinary public icons/previews. Existing File identity may be referenced by multiple permitted fields; no record-specific key.
- For each list item validate with set-wise existing File projection mechanism; no per-file/per-record database I/O. Finalize rechecks current field semantics and session ownership, no stale session bypass; maintain safe cleanup and no writable permanent URL.
- Signed GET returns ciphertext, original metadata and encryption format. Client verifies tag and expected AAD before using bytes. No server OCR/thumbnail/content indexing, plaintext hashes, public assets or automatic AI processing. Preview only after client decryption using bounded memory; large-file streaming/chunking requires an explicit authenticated format and is not silently inferred.
- Keep native existing unencrypted File behavior and all External Provider operations unchanged.

## 6. Implementation and release gates

1. Finish precise crypto byte format/KDF, authorization routes, compatibility and error codes; update normative DSL/collection specification, owning OpenAPI contracts, permissions and architecture in the same implementation PR. This candidate is not a second normative specification.
2. Space key migration and owner-only management, authorized key metadata projection, descriptor/validator/typed storage/runtime/contract/discovery changes. Tests for valid and denied paths, default/required/null, old model hashes, stale writes, query/guard/label rejection, history and reference-only event behavior.
3. Native encrypted File/file_list session/metadata/validation/download integration and race/cleanup tests; no External changes.
4. Client SDK and Account self-service; independent interoperability vectors, wrong password, tampering, wrong Space/field/File, nonce uniqueness, size bounds, password rewrap, logout memory cleanup; test real Web and target Mini Program constraints before claiming support.
5. Adapter checks including REST/MCP/n8n, no broadened authority, ciphertext-preserving projection, old-client explicit failure; local/CI build, typecheck, contract regeneration and D1 performance regression.
6. Staging E2E with synthetic data, inspect D1/R2/history/event/log absence of plaintext, confirm cross-Space denial and old clients; no production release until explicitly approved and verified. Do not activate existing production model fields as part of infrastructure rollout.

## Evidence and remaining implementation checks

Current main baseline `c7446080a155bf30ec52b59bb12c454102e3563e`: `model-definition.ts` has no encryption property; `model-contract.ts` generates schemas; `generic-resource.ts` normalizes strings, allocates record IDs, validates File projections; `file-routes.ts` validates expected_size/content_type and returns ready File metadata; `docs/model-definition-collection-types.md` defines native file/file_list and reference-only file_ref_list. Contract paths and actual runtime must be checked comprehensively before coding connected behavior. No code execution, schema migration or production behavior is changed by this document.

## 7. Candidate wire codec implementation (not activated)

`apps/core/src/field-encryption.ts` implements a strict candidate text envelope `lsenc1.<keyVersion>.<nonce>.<ciphertextAndTag>`: unsigned 32-bit positive canonical decimal keyVersion, 12-byte nonce, at least 16-byte ciphertext including GCM tag, unpadded canonical base64url. Maximum plaintext UTF-8 byte length is provisionally 64 KiB per field (separate from logical string/text character constraints); aggregate record/request and D1 limits still require integration checks. The parser validates structure only, never asserts cryptographic authenticity.

AAD candidate: UTF-8 JSON arrays `["LifeSpace","field",1,keyVersion,spaceId,modelKey,recordId,fieldKey]` and `["LifeSpace","file",1,keyVersion,spaceId,fileId]`. Existing generated IDs use the prefix plus 32 lowercase hexadecimal characters. Confirm legacy Space identifiers before finalizing. Binding text to immutable Record identity prevents transplant across records, but requires the eventual Create/Batch contract to establish this ID before client encryption. No Record identity API change is included in this slice; native File identity binding also requires upload-session integration. Reuse the codec from the eventual shared client package rather than maintain divergent copies.

The allowlist, canonical codec and AAD have six isolated tests under Core's existing scripts test glob. Node 22 local tests and standalone TypeScript check pass; full repository CI is required. No DSL publication, ordinary mutation, key persistence, file transfer, public API or adapter behavior is enabled by this slice.


## 8. Candidate Space key persistence (not activated)

Schema 85 adds one wrapped DEK row per Space and atomic revision audit. The internal Space-wide read requires direct User + spaces:read + current Space read authority. Initialize and rewrap require direct User + spaces:manage + active Owner; the SQL write rechecks the active Owner and Space, initialization is insert-only, and rewrap compares wrapping revision and requires fresh salt and nonce relative to the current envelope. No key version changes or reset. SQL triggers audit actor, application and revisions only. No public route yet; model-only Grant projection and API contracts remain pending. Candidate KDF profile is Argon2id v19, 64 MiB, 3 iterations, parallelism 1, 16-byte salt; no server KDF, no raw key fields. Profile remains provisional until client benchmarks and interoperable SDK are verified; no production keys should be created with this candidate. Wrap AAD is UTF-8 JSON tuple [LifeSpace,wrap,1,keyVersion,spaceId,algorithm,version,memoryKiB,iterations,parallelism,salt].

## 9. Candidate Kernel route slice (not deployed)

Kernel 0.59.0 registers GET/POST/PATCH `/api/v1/spaces/{spaceId}/encryption` for direct Users only. Body is bounded to 4096 bytes, exact JSON envelope, no-store successful responses. GET requires Space-wide read; POST/PATCH require current Owner. PATCH takes `expectedRevision` plus `envelope`. No reset, server unlock or field activation. The wrap AAD function now accepts keyVersion and KDF parameters before ciphertext exists. The candidate profile is still pending SDK interoperability/performance acceptance. Model-only Grant projection remains pending.

## 10. Candidate model DSL and wire projection (not activated)

An internal-only validator opt-in recognizes the boolean encryption flag on exactly four Native field types, normalizes false to omission (preserving existing hashes), rejects readOnly, server defaults and query access, and excludes encrypted fields from server-side reference-label, time-range, capability, policy and workflow semantic validation. Registry, public validation and External provider field validation deliberately retain default rejection of the flag. Generated candidate schemas preserve logical type and plaintext constraints as annotations, not ciphertext constraints; encrypted text normalization accepts only bounded canonical envelopes and never trims. Non-null encrypted File values remain explicitly denied until File integration. No publication, encrypted record write or migration is activated. Complete existing-field transition checks, record identity, Space key checks and all runtime paths before removing the publication gate. This candidate does not supersede the normative DSL spec.

## 11. Candidate shared mutation guard and record identity

`encrypted-mutation.ts` validates the current Space key version without fetching the wrapped DEK; null/omitted values do not require initialization, ordinary models add no D1 statements. Shared create/update planners revalidate non-null encrypted values before writing, including retained values. Candidate Create payload accepts technical `id` only for models with encrypted String/Text, UUIDv4 in canonical rec_ spelling; it is stripped from business data, required for non-null ciphertext and must agree with any reserved ID. The generated Create schema declares conditional identity requirements. Single create planner accepts it; batch allocators still generate IDs and mismatched identity fails closed until explicit integration (collision, relationship resolution and authorization tests pending). A current-field transition check rejects encryption-state switches and removal of encrypted fields; historical reuse/physical storage constraints still require review. No publication enabled. A client-chosen ID is not an authority grant; normal authorization and insert-only record identity still apply. Full request limits, key-read batching, actual typed D1 storage and public end-to-end tests remain required.

## 12. Candidate batch identity integration

Native Batch and Bulk allocate the candidate canonical data.id when supplied on create, otherwise preserve server allocation. The model must contain encrypted text; normal model create cannot use client identity. Duplicate create IDs or create/existing-mutation collisions reject the ambiguous request. Native relation endpoints matching a new ID must match the model, depend on successful creation even when addressed by explicit ID, and cannot be used for relation deletion. Explicit create identity is not passed as a record-scoped authorization selector. The global resource_records primary key remains authoritative, with opaque conflict handling and bounded non-atomic replay; no global existence probe. A lazy same-Space per-request reader shares keyVersion lookup across create/update planners without cross-request caching; empty/ordinary models cause no additional lookup. Candidate code remains behind the Registry gate; real encrypted batch D1 and authority integration tests must pass before activation.

## 13. Candidate model-scoped envelope read

GET Space encryption now accepts optional modelKey. The route resolves the published Native model and uses existing model read authorization plus read policy for direct Users with resources:read. Unavailable/ordinary/external/unauthorized models fail closed with opaque 404. The original no-modelKey path remains Space-wide. No new Grant, management privilege or Scope. Added synthetic descriptor D1 authority test (actual Application access/Grant/revocation, baseline model unchanged) and denied route tests. Actual successful HTTP read of a published encrypted model is pending Registry activation and E2E. Earlier sections describing this as pending are superseded by this candidate implementation.

## 14. Candidate physical storage and historical identity protection

Encrypted String/Text remains a TEXT column. The physical compiler adds a bounded prefix/length SQL CHECK for new encrypted columns (shape defense only), never creates an index for an encrypted field, and existing physical migration rules refuse plaintext-to-encrypted changes/removal. Typed encoding and hydration independently reject malformed or plaintext envelopes, and typed scalar query projections reject encrypted fields. Publication additionally checks all historical model versions for prior plaintext use of an encrypted field identity (no extra query for ordinary models), in addition to the current-state and physical compatibility checks. A D1 integration fixture uses a uniquely named synthetic descriptor and actual compiled table, a retired registry FK row, real AES-GCM test ciphertext and normal internal CRUD; verifies typed data/history, wrong key version, missing config, plaintext rejection and direct SQL constraint. This is not a successful public publication or HTTP end-to-end test; the Registry gate remains closed. File storage remains pending.

## 15. Candidate Native encrypted File storage and container

Schema 86 adds immutable nullable encryption_key_version to Files and upload sessions. NULL preserves plaintext behavior. Binary lsf1 = ASCII LSF1 (4 bytes), big-endian uint32 keyVersion (4), nonce (12), ciphertext with GCM tag (16 overhead), so transfer size is original+36, MIME application/octet-stream; AAD uses source Space/File ID/keyVersion. Original filename/MIME/size remain in existing columns. Candidate encrypted limit 16 MiB original bytes for bounded same-snapshot container inspection and client buffer; ordinary limit unchanged. Set-wise File projection requires matching immutable mode and same-Space ready File; record icon validation rejects encrypted Files. The upload/download route and encrypted field runtime remain gated in this slice. No External changes. Core cannot prove arbitrary writer uploaded authentic ciphertext; trusted client verifies AEAD. Verify all file consumers and commit-time reference integrity before activation.

## 16. Candidate Native File transfer route

Encrypted Native file/file_list begin returns preallocated File ID and encryption metadata; client encrypts before PUT. Finalize checks current authority/mode/keyVersion, size/MIME and container header, promotes same verified snapshot, never decrypts/authenticates tag. Original name/MIME/size remain in existing columns. Download returns original metadata plus optional encryption transfer metadata and denies mismatched mode; no External behavior change. Native field normalization uses unchanged File ID/list format and the mutation planner requires initialized Space key for nonempty encrypted File values. Registry remains gated. Need full R2 route tests and verification of all consumers, commit-time reference integrity and generated contracts before activation.

## 17. Accepted 100 MiB Native File limit and streaming promotion

User approved removing the provisional 16 MiB platform cap. Native ordinary and encrypted Files share 100 MiB original-size limit; lsf1 adds exactly 36 bytes (maximum 104857636 transfer bytes). Earlier 16 MiB candidate sections are superseded. Core inspects the 20-byte header of the single R2 snapshot and forwards all bytes with backpressure through FixedLengthStream, verifies exact length and opaque MIME, and never buffers the complete encrypted object. R2 errors cancel the upstream stream; existing promotion cleanup/publication behavior is retained. The current client AES-GCM format is unchanged; client memory capabilities still need real device benchmarks. Added R2 integration tests for byte preservation, fragmented headers, length rejection and upstream cancellation. No production activation or change to External files.

## 18. Explicit encrypted upload opt-in (accepted)

User approved optional Create File Upload Session request body `encryption: "lsf1"`. Both Space and model-scoped upload routes enforce the same guard after ordinary authorization and before session allocation/signing. Native encrypted targets require exact lsf1, all other targets omit the property; null/unknown values fail with 422. No new Scope, Application capability registration or global header. This prevents unaware clients from acquiring writable encrypted-field staging URLs, but cannot prove an intentionally opting-in client encrypts. Existing finalization checks remain mandatory. Candidate tests include a test-only runtime descriptor override, real local D1/R2, signed URL metadata and both native File/link types; not public Registry activation or remote signed transfer verification.

## 19. Generic Operation projection and File consumer review

Native file_upload projection now derives encrypted field selection from current model metadata, publishes exact lsf1 begin acknowledgement only for those fields and forbids it on ordinary/complete/External requests. Generic invocation passes the Native acknowledgement through to canonical File routes; it never inserts it on the client's behalf. File read descriptions identify opaque encrypted bytes. No new authority. Existing File link preflight matches immutable File encryption mode, and commit-time link insert trigger checks same Space and ready status (encryption mode cannot race a mutation); Core R2 reads are limited to File routes and separately keyed avatar paths based on source search/review. No separate Core OCR/preview consumer found in the inspected paths. Adapter-side schema forwarding, generated consumers and public activated model acceptance still pending. Keep Registry publication gate closed.

## 20. Headless Crypto SDK candidate

User confirmed no UI component library. Shared SDK in sdk/crypto now implements strict v1 envelope/AAD and memory-only nonextractable DEK state, initialization envelope, confirmed-config unlock, lock/lockAll, text and binary File operations and authenticated same-DEK password rewrap PATCH. Applications own authorized API calls, logical field constraints, plaintext lifecycle, UI and timeouts. Lock invalidates pending crypto results; JavaScript erasure is best-effort. SDK requires an injected reviewed local Argon2id provider with fixed v19 64 MiB/3/1 parameters, no fallback; test-only provider is not Argon2id. Real browser provider, interop KDF vectors, device benchmarks and Account integration remain release gates. Root check now runs SDK tests, including actual Core field codec interoperability. No published package, no model activation or deployment.

## 21. Browser KDF implementation candidate

Pinned hash-wasm 4.12.0 (MIT, Argon2id v19) with exact profile and no fallback, executed in a one-shot dedicated module Web Worker. Transfer only copies of password/salt, terminate the Worker after success/error/cancellation, at most one concurrent KDF per provider; lockAll cancels pending browser derivation. Same-origin bundled assets only; no runtime CDN or remote KDF. Tests exercise actual WASM against independent Argon2id/AES-GCM vector and worker lifecycle using a simulated Worker. Root frozen lock includes the exact package integrity; local npm DNS is unavailable, so actual dependency installation and full check are pending CI. Account static bundle generation, narrowly scoped CSP, same-origin BFF wrapper-only endpoints, UI and real browser/mobile benchmarks remain pending. No production activation.

## 22. Account BFF and reproducible browser assets candidate

Account BFF adds GET encryption and explicit initialize/rewrap POST routes, existing verified Access user/CSRF/Origin/Fetch Metadata gates and Core current Owner check. Strict 4096-byte body, exact intent/Space ID/envelope/revision, no plaintext password or key, no new scopes, no persistence. Core response is strictly projected, no-store. Account 0.9.0 candidate contract reuses Core envelope schemas. Build generates local ESM client and one-shot KDF Worker via pinned esbuild, generated assets ignored, normal build/deploy scripts generate them. Worker response alone gets wasm-unsafe-eval with connect-src none; no unsafe-eval or CDN. UI still pending. No deployment.

## 23. Account Space settings UX candidate

Space settings exposes read status and Owner-only setup/change (no reset/disable). Passwords and confirmation are local inputs, no named form submission; only envelope/intent/Space ID/revision POST after local wrapping and verification. Cancel/pagehide/Space navigation/logout clears inputs, locks SDK and invalidates pending local operation; already submitted mutation may commit and must be reread. No password in URL/storage/logs. UI warns about irreversible loss and same-DEK rewrap limitation. BFF tests cover CSRF/Origin, exact envelope, cap, conflict, nonowner, and worker-only WASM CSP; UI test checks role/status. Actual browser CSP/bundle behavior and full device/production acceptance still pending.

Account operation-set manifest classifies the three new BFF routes as internal candidate, with verified new digest; no stable lock changes. Cancel/navigation invalidates the local operation, disables/clears password inputs during KDF, and forces authoritative refresh when returning to settings or after an uncertain submission. Real browser tests still required.

## 24. Registry candidate activation and Account CI fix

Native model validator now admits encrypted field declarations by default; canonical External field validation explicitly excludes them. Real Registry publication and fresh runtime descriptor loading replace the test-only mutation in the File route integration fixture. Added published-model text create/read/update, required client identity, plaintext denial and model envelope read. Normative DSL/collection candidate rules updated; no existing model changed. Account worker route regex corrected after full Check failed with invalid flags; PR-only CI had passed but was insufficient. Release remains gated by latest full CI, adapter and browser acceptance, with no merge or deployment.

## 25. Published encrypted Native Batch/Bulk and Grant acceptance

Added real JWT-authenticated Core HTTP integration coverage using a freshly published encrypted model (no descriptor overrides), distinct source Spaces, actual AES-GCM ciphertext and D1. Covers atomic multi-create and rollback on plaintext/collision, missing identity/config, wrong key version, non-atomic Bulk partial success and opaque collision error, ciphertext-only history, direct nonmember model Grant envelope/record read with no Space-wide authority and denial after revocation. CI is required; no production or remote staging claim. Prior Account/SDK/Registry candidate full Check and n8n candidate CI passed.
