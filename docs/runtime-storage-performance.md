# LifeSpace Runtime Storage and Performance

Updated: 2026-09-28

## External runtime budgets / 外部运行时预算

The typed-storage and Native RTT budgets below apply to Native models. Adding External support adds zero required External metadata D1/Provider I/O to Native CRUD. External metadata/connection state is checked locally before execution; record payloads are never persisted. Ordinary External Get/Query uses one Adapter call and no schema preflight. External Bulk (1–20 items) loads one joined catalog, de-duplicates Authority once, writes pending operation audit together, fans out at concurrency <=3, and finalizes audit/identity linkage together: four normal-path D1 round trips, independent of item count. Schema mismatch/revocation/uncertain-write paths are separate bounded exceptions. Provider client quotas/retry and wall-time are Adapter concerns; local synthetic timings are not a live Provider p50/p95 SLO. `docs/external-models.md` specifies measurement/rollout prerequisites.

## 中文摘要

LifeSpace 的性能目标不是通过牺牲一致性或授权实时性来换取速度，而是减少不必要的 Worker↔D1 往返、N+1 查询和重复 Registry 解析。

本文件是当前性能与物理存储规范，不记录历史 Phase 状态或具体消费应用的迁移门槛。

## 1. Governing principle

The logical Model Platform remains metadata-driven, while ordinary business data uses deterministic typed persistence and bounded runtime I/O.

The performance invariant is:

> Preserve current-state authority and platform semantics while eliminating avoidable serialized network round trips and repeated metadata interpretation.

## 2. Runtime metadata

D1 Model Registry remains durable authority.

Ordinary hot requests use a Worker-isolate compiled snapshot:

```text
Published Model Registry
  -> load / validate
  -> compile Runtime Model Descriptors
  -> isolate-memory map by modelKey
  -> Generic Runtime
```

A compiled descriptor contains the stable information required for dispatch, validation, field/query planning, relation handling, Policy/Action evaluation and Capability bindings.

Hot-cache ordinary requests must perform zero Model Registry D1 reads.

Publication, supersession and retirement invalidate local metadata snapshots. Cross-isolate freshness is bounded and must never convert stale metadata into authorization proof.

## 3. Typed physical storage

Ordinary scalar business values are stored in deterministic typed model tables:

```text
resource_records
  -> identity / ownership / audit / lifecycle envelope

mdl_<model_key>
  -> typed scalar fields
  -> duplicated immutable space_id for query locality

resource_relations
  -> Person / record relation values

Capability projections
  -> specialized query/correctness structures
```

The Generic Runtime owns persistence behavior. Model publication owns safe physical schema planning.

Do not reintroduce:

- universal mutable JSON business storage;
- per-model handwritten routers/services;
- application-generated raw DDL;
- per-record hydration queries inside list mapping.

## 4. Authority performance boundary

Mutable authority remains current-state data.

The Runtime may compile/cache stable model metadata, but it must not use a long-lived positive authorization cache for:

- Membership;
- Data Grants;
- Application × Model Access;
- revocable Service Principal state;
- Agent Delegation;
- other mutable authorization facts.

Principle:

> Cache stable rules; evaluate mutable authority from current state.

Independent current-state queries should be combined with D1 `batch()` when semantics permit. Policy-only Space Person context may be physically co-fetched with current Authority state, but the returned API keeps it separate from the Authority decision. For the ordinary direct User hot path, Principal and Actor are the same User, so Core performs one User -> Space Person lookup and reuses that result for both policy identities rather than issuing duplicate identical scalar subqueries.

A represented Principal/Actor operation uses an explicit Delegation selector. Delegation lookup is an indexed current-state lookup inside the same Authority round trip; Core must not scan for or choose a best matching Delegation.

First-class Batch mutation resolves the verified Execution Context once. Base Authority facts are de-duplicated by Application + Principal + Space + Model independently from Delegation state; explicit Delegation snapshots are de-duplicated by Principal + Actor + Application + Space + Delegation ID. Record ID participates only in per-operation record-scope evaluation, not in repeated base-Authority reads. Distinct current-state snapshots are prepared together and sent through bounded D1 batch I/O; item count must not become serialized Worker -> D1 authorization round trips or hidden duplicate base-Authority SQL inside one RTT.

Business data must not be fetched before the required authority decision merely to reduce one network hop.

## 5. D1 round-trip budgets

The primary structural performance metric is Worker↔D1 round trips, not raw SQL statement count.

For temporal and check-in ordinary list/query responses, once current Authority and Model Policy checks succeed, fetch the *current* Space timezone concurrently with the authorized query. Pass the same request-scoped timezone snapshot to list Capability projection rather than starting an additional serialized D1 lookup **after** query hydration. The read count and current-state timezone semantics remain unchanged; this is critical-path overlap, not a timezone/Authority cache, and it does not repair unrelated probe-to-Core transport tails.

Current hot-path budgets:

| Runtime path | Maximum Core D1 round trips | Required shape |
| --- | ---: | --- |
| Single resource GET | 2 | authority batch, then resource/scalar/relation read batch |
| Canonical Query / translated list | 3 | authority batch, main query, bounded relation hydration |
| CREATE without relation targets | 2 | authority batch, atomic mutation batch |
| PATCH with relation validation | 4 | authority batch, current resource read, batched target validation, atomic mutation |
| Batch CREATE, 1-20 operations, no relation targets | 2 | one de-duplicated authority batch, one atomic ChangeSet mutation batch |
| General Batch mutation, 1-20 operations | O(1) in item count | authority once; bounded grouped record/relation preparation; one atomic ChangeSet mutation batch |
| Non-atomic Bulk mutation, 1-20 operations | O(1) common path in item count | set-wise authority/target/relation preparation; one grouped mutation batch with independent guarded item outcomes |
| Bulk single-use contention slow path | O(N), bounded N<=20 | only after grouped commit is aborted by current single-use Delegation contention; replay survivors independently so unrelated items still commit |
| Single-use mutation | no extra standalone RTT | consume inside the same atomic mutation/Change batch |
| Single-use read | ordinary read budget + at most 1 | conditional successful-use consumption is an explicit slow-path exception |
| Ordinary list mapping | O(1) in result count | no per-record D1 calls |
| Hot Model Registry lookup | 0 | isolate descriptor snapshot |

Tests must fail when these structural budgets regress unless an explicit architecture decision documents a justified exception.

## 6. Query and hydration rules

- Query filtering/sorting uses typed physical columns and declared indexes.
- Canonical fixed-field relation membership must use a source-Space/model-scoped independent target-set lookup (Person or record), not a target-leading correlated scan repeated per candidate. Reuse the first two bound parameters to preserve the existing query complexity limit. Preserve Boolean, cursor, relation integrity and current Authority semantics. In addition to round trips, relation-heavy regression fixtures must check actual D1 `meta.rows_read` and indexed `EXPLAIN QUERY PLAN` evidence. This is a storage execution optimization, not a new Model or contract. Production rollout/measurement is tracked in #591.
- Relation hydration is batched.
- Person/reference labels must not create N+1 D1 access.
- Capability projections may be joined/batched when required for correctness or performance.
- Reusing already-loaded record/audit evidence is preferred to write-then-read-back when the response can be constructed safely from authoritative values already in the mutation context.
- Relation target checks across multiple fields are batched rather than awaited field by field.

## 6.1 Scheduled maintenance cost / 定时维护成本

Core keeps a single minute Cron for Eventing. `apps/core/scheduled-jobs.json` is the deployment-owned configuration: Staging and Production have independent interval maps (minutes), both defaulting to Eventing 1, External reconciliation 30, Task expiry 15, Recurrence 15 and File cleanup 60. Local development retains minute ticks. Changes to one environment's map do not change the other and take effect on its normal deployment. No additional D1 scheduler state, network calls or long-lived Authority cache; jobs not due are skipped before I/O. Use the scheduled UTC timestamp to avoid skipping a job merely because invocation was late. Eventing remains first; failures are isolated among jobs due that tick. Missed ticks retry via the existing durable pending/due state on the next relevant sweep; no new public trigger route. Local/CI integration tests call handlers directly.

External schema/identity per-row eligibility (including EXTERNAL_SCHEMA_REFRESH_SECONDS) remains separate from the polling cadence; scheduled observation may lag up to 30 minutes in a healthy, non-backlogged environment. Recurrence rechecks current Authority and keeps on-demand materialization; scheduled rolling may lag 15 minutes. Task expiry is independently scheduled before Recurrence and may lag 15 minutes in a healthy non-backlogged environment. File cleanup only repairs abandoned staging bytes and pending tombstones; synchronous upload/delete behavior and 24-hour executing / 7-day unknown retention thresholds are unchanged. Repair may lag one hour, and bounded batches (50 uploads and 20 deletion tombstones per sweep) limit throughput; if backlog requires more capacity, tune that environment rather than weakening safety.

Schema 81 uses partial due/terminal upload indexes and a partial covering deleting-file index. Retained cleaned/deleted rows must never be scanned by the scheduled sweep. Select only eligible candidates, keep oldest-first selection and batch limits. Existing Eventing/External/Recurrence due indexes remain in use. Regression checks use actual D1 meta.rows_read and EXPLAIN QUERY PLAN on historical/future fixtures, separately from transport latency. Apply migration before Worker deployment; old Worker SQL remains valid if rolled back. No public contract or Model Definition change. Track live cost and backlog in #593.

## 7. Mutation rules

Mutation performance optimizations must preserve:

- first-class Batch semantics: Batch is never implemented as a loop over single-operation HTTP/runtime commits;
- Batch update/delete may omit a caller-known version; Core then reuses the current version from the already-required set-wise target load as the expected version for the atomic commit, while an explicitly supplied version remains the caller's optimistic-concurrency expectation;
- omitted Batch version never means blind write: a concurrent change between target load and commit still fails the whole ChangeSet with VERSION_CONFLICT;
- one verified Execution Context per request;
- de-duplicated Authority resolution for equal batch Authority keys;
- model validation;
- current authority;
- optimistic concurrency;
- relation integrity;
- Policy and Action semantics;
- governed Change evidence;
- Principal / Actor / Application / Delegation attribution;
- one Change per committed resource mutation and one ChangeSet correlation for an explicit atomic Batch;
- one `blk_*` correlation for an explicit non-atomic Bulk while every successful item remains its own committed Change and every failed item commits no Change;
- atomic single-use Delegation consumption with the Change it authorizes;
- atomicity of the committed logical mutation.

Performance work must never turn an uncertain write into a blind retry.

## 8. Cloud placement

Core and Identity may use Cloudflare Smart or Targeted Placement where D1-heavy request paths benefit from placement near their data/services.

**2026-11-18 owner-approved candidate (#543):** both Core environments target `aws:ap-southeast-1`, near the observed SIN Core D1 primaries; Identity retains Smart in both environments (production Identity D1 observed HKG, staging SIN). This is a compute hint, not a fixed machine, D1 relocation or public ingress selection. Staging diagnostic #44234867805 passed all absolute and layered relative targets with 324/324 matched Ceiling observations. The production configuration changes only after the exact candidate passes owner-dispatched canonical Staging and Production, including unchanged full APAC gates and deployed placement verification. No database, storage, authentication, contract or application change. Network diagnosis and test transport reliability are follow-up work, not prerequisites for this release. Rollback requires reviewed matching placement configuration and canonical deployment; do not bypass the gate.

Placement is an implementation/topology optimization. It does not alter:

- API contracts;
- authority semantics;
- data ownership;
- revocation guarantees.

Placement-analysis status is operational evidence, not a semantic source.

## 9. Release latency gates

Production candidates use controlled representative APAC probes for user-visible wall-time regression checks.

Current gates:

| Scenario class | P50 gate | P90 gate |
| --- | ---: | ---: |
| User JWT ordinary read: Task GET/list, Event query, Wish list | <= 150 ms | <= 250 ms |
| User JWT Day Record / Temporal read | <= 220 ms | <= 300 ms |
| User JWT Task mutation/action | <= 160 ms | <= 250 ms |
| Opaque Service API Token Task GET/list | <= 180 ms | <= 250 ms |
| Opaque Service API Token Task create/PATCH/action | <= 220 ms | <= 300 ms |

**APAC production-promotion gates** collect 45 timed samples per read and mutation/action scenario after 3 warmups (both User JWT and opaque Service API Token). Ordinary staging diagnostics keep their smaller defaults. The nearest-rank empirical P50/P90 thresholds above remain unchanged; no slow samples are trimmed, no metric values are synthesized, and no failed functional/governance validation can be accepted by a latency retest.

**Two-stage release acceptance (两阶段发布验收)**: a first round that meets all targets passes directly. A failing scenario qualifies for bounded confirmation only when its P50 already meets the target **and** its P90 exceeds the target by **no more than 10%**. Missing/invalid samples, P50 violations and larger P90 regressions block immediately. In the borderline-only case, collect two fresh independent 45-sample batches for **only the failed scenario and credential mode** (3 warmups for each batch). Promotion is permitted only when the nearest-rank P50 **and** P90 over **all 135 samples** meet their original limits **and** at least 2 of the 3 individually measured batches meet both original limits. All batch timings remain in CI evidence; a second-stage failure blocks release. This is statistical confirmation of the same latency goal, not evidence that an outlier is harmless or that an underlying Cloudflare/Core/D1 issue does not exist.

The previous 15-sample P90 was highly sensitive to two isolated spikes: in production run #41, 13/15 Task List responses were <=100ms and 2 were 267/295ms; the 14th sorted value therefore became P90=267ms even though the median was 73ms. With 45 samples the 41st sorted response defines P90; 5 or more responses above target (>=11.1% of the sample) cause an initial failure and (if within the narrow gray zone) a confirmation run. Longer confirmation windows improve estimator repeatability at the expense of extra synthetic traffic and API requests. There is **no claim** that underlying latency improves or that the original failures were harmless. Continue to inspect tail samples / Cloudflare Worker telemetry on failure.

The wall-time gate and structural D1 gate are independent:

- APAC P50/P90 protects deployed request experience and topology;
- D1 round-trip tests protect runtime request shape.

A production candidate must satisfy both.

## 10. Measurement discipline

Do not infer end-user latency from SQL execution time alone.

When investigating latency, distinguish:

- external client/probe transport;
- Identity authentication/introspection;
- Core authentication;
- current authority evaluation;
- Runtime business-data I/O;
- serialization and outbound transport.

Controlled probes must isolate the measured LifeSpace request segment from unrelated runner-to-probe latency.

On APAC performance-gate failures, retain all ordered APAC sample timings (45 normally, 135 for confirmed borderline scenarios) alongside P50/P90; query Cloudflare Workers Observability for the corresponding Core/Identity Service and scenario paths. Diagnostic-only probe metrics include fetch-to-Core-response-headers, response-body read time and GitHub-runner-to-probe time. **Only the existing fetch-to-headers \`elapsedMs\` is used for the current release threshold**; runner-to-probe transport and response-body diagnostics must not be added to that gate silently. Probe \`request.cf.colo\` is an **ingress** signal, not a proof of the compute location of the Worker when Placement / Smart Placement is enabled. The old fixed-string \`/health.placementRegion\` was not an observed location and must not be used as evidence. All scenario paths in gate logs are redacted to model route templates; no credentials, record bodies, identity tokens or Space/Record IDs are logged.

A failed P90 must not be auto-overridden just because Core Worker \`wallTimeMs\` looks lower: those observations are recorded at different layers and may differ in sampled calls, response-body timing, and network segments. Investigate Core/Identity/D1/edge-path timings before changing the performance target or rollout policy.


For APAC investigation, the probe forwards an independent per-request `X-Request-ID`; Core emits that ID in its existing `LifeSpace performance timing` observability event and the probe retains the echoed, matching ID with its measured Core-header latency. Compare *paired* Core phase `totalMs` and probe `coreHeadersMs` by this ID; unpaired aggregate P90 values cannot prove that the difference is transport overhead. This is diagnosis only and does not affect pass/fail acceptance.\n\nThe owner can execute `.github/workflows/staging-apac-diagnostics.yml` manually from `main` after deploying the exact matching Staging candidate. This diagnostic workflow reuses the canonical APAC probe, benchmarks, acceptance evaluator, cleanup and staging-only secrets, but **never deploys Production or substitutes for the Production workflow release gate**. A failing performance result is surfaced as a diagnostic workflow failure, retaining all slow-sample correlation evidence in its logs. The canonical Staging and Production deployment workflows remain owner-dispatched and unchanged.\n\nLogs may include request IDs, method/path, placement metadata and aggregate phase durations. They must not log credentials, Authorization headers, secret material or request bodies merely for performance diagnosis.

Temporary diagnostics introduced for an investigation must be removed when they are no longer operationally needed.

## 11. Non-goals

Do not introduce the following merely for anticipated scale:

- Workers KV as a Registry authority;
- Cache API as an authorization cache;
- Durable Object Registry read path;
- Space-sharded Durable Object business storage;
- distributed cache invalidation infrastructure;
- per-model generated TypeScript routers/services.

Add infrastructure only when measured evidence demonstrates that the simpler D1/Workers architecture cannot meet the current budgets.

## 12. Review checklist

Any Runtime/storage/performance change must answer:

- Does it preserve current-state revocation?
- Does it preserve the Model Registry as semantic authority?
- Does it keep ordinary models metadata-driven?
- Does it reduce or at least bound D1 network round trips?
- Does result size increase D1 call count?
- Does it introduce per-record hydration?
- Does it change the public response contract?
- Does it affect governed Change/audit attribution?
- Is a new cache storing stable metadata or mutable authority?
- Is the optimization justified by measurement rather than anticipated scale?


## Semantic Relation gates / 语义关系性能门禁

Hot Native Relation paths use isolate registry metadata and set-wise current Authority. Direct User JWT and Service Token Core RTT budgets: create 3, get 3 with hydration, query 3 with hydration (2 without), delete 4; single-use read may add 1. Represented opaque Agent Token adds one bounded chain-resolution RTT and one Identity introspection HTTP call. A 20-action mixed Batch is at most 3 Core RTT with existing endpoints, 2 when all endpoints are request-local creates; represented opaque Agent adds 1. Non-atomic common path uses one grouped commit; only endpoint/single-use commit contention allows bounded <=20 independent replay, preserving per-item atomicity.

Relation tests cover 1060 edges with 1000 hidden before 60 visible, 50+10 complete pages, no hidden continuation and query hydration <=3 RTT / <12000 D1 rows read on this fixture; this rows-read gate is fixture-specific, not an arbitrary-scale SLA. Predicate-free source/target/Space indexes preserve stable sorting; predicate-specific indexes remain. High-connectivity Native delete tests cover 2000 incident edges. Local test duration is not deployed latency; staging JWT/Service/Agent wall-time gates remain required before release. Ordinary paths keep existing budgets and no semantic hydration tax.


## Recurrence gates / 周期计划性能门禁（#338）

No recurrence query is added to ordinary Task completion or to records with no recurring intent. One-Space 20-Plan preparation uses grouped scheduling state, grouped typed hydration, de-duplicated current Authority and one current-root Identity HTTP call; opaque Service/Agent authentication adds one credential introspection. Warm User JWT/Service Token mutation budget <=8 Core D1 RTT; represented opaque Agent <=9. Indexed rolling same-Space batch budget <=8 D1 RTT. Global/Space-local next_materialize_at indexes select due work, and an active-future partial occurrence index plus stable-ID current/history lookup avoid full-plan/history scans. Task expiry uses its own partial index on task_expiry_schedule(expires_at,record_id) for pending rows and bounded same-Space hydration/mutation batches. It does not read enrolled roots or scan historical occurrences. Only mutations with an expiry date read its schedule or request-local Space timezone as needed; generated Tasks reuse the prepared Space timezone. All schedule writes are guarded by the same mutation token as the Task Change. Ordinary Tasks without expiry add no scheduling I/O. Idle calendar Plans compute the next eligible date directly and wake at dueDate minus lead days rather than polling daily; only a non-accumulating Plan blocked by a pending Task keeps a daily bounded wake (unless a known future occurrence occupies the slot). The 1000 parked-Plan test gates <1000 D1 rows read and uses query-plan evidence; its local wall time is not a deployed latency promise. All models default to zero lead days, irrespective of prior `RECURRENCE_WINDOW_DAYS` configuration. Explicit policy bindings may request up to 3650 lead days, but still materialize at most one future occurrence and no more than 20 Tasks per invocation. Cursor/CAS/unique occurrence constraints preserve concurrent retry correctness. Exact-candidate deployed JWT/Service/Agent latency remains a release gate; ordinary Runtime budgets are unchanged.

### Staging OAuth MCP mutation schema preview

Only write-authorized Native batch semantic discovery loads one active immutable
Model Contract snapshot per batch and checks version/schema hash against current
model metadata. A missing initial snapshot uses the existing canonical initializer;
a mismatched snapshot fails closed. Normal read-only discovery retains its previous
budget; no per-record I/O is added. Model write authorization remains per selected
model current-state checking, never cached with immutable schema.


### 2026-11-12 · Authority I/O diagnostics and bounded MCP projection (candidate)

Ordinary Native routes attach bounded, request-correlated `authorityD1` diagnostics to the existing performance timing event: Worker binding wall time, statement count, D1-reported SQL duration (when available), reported duration, rows read and region/colo. Missing provider metadata stays null; do not infer SQL execution from Worker wall time or placement from ingress. No additional query, SQL text, result rows, bindings, credentials or authority cache is introduced. The existing diagnostic kill switch applies. This is evidence for #543, not proof of its root cause or a change to the APAC gate.

Current OAuth MCP discovery reuses the authenticated request's already checked Server selection, resolves configured candidates, and batches model authority through the existing de-duplicated Authority evaluator. Read/write preview can share one base snapshot per model; hypothetical write Scope affects discovery only. Invoke resolves the opaque reference against the current configured operations before mutable model/binding reads, projects only that target and then independently enters the canonical route with the original credential. Unknown, revoked and unconfigured operations remain unavailable. No authority data is cached across requests. Person remains independently authorized and External provider state is still checked. The full discovery response remains bounded to 128 visible operations; invoking one explicitly configured operation does not build or count unrelated tools. Adapter-side unconditional discovery and end-to-end MCP latency remain follow-up #544. No public schema, migration, release threshold or production change is implied.


### Generic Operation Projection 0.3.0 — targeted discovery (candidate)

`GET /api/v1/spaces/{spaceId}/_discovery/operations` accepts optional exact `modelKey` and `operation` query filters; operation requires modelKey. Omission preserves the full catalog. Invalid/duplicate parameters are rejected (400); unavailable matching operations return an empty catalog, without disclosing why. Filter before live authority reads, provider binding access and schema projection. This is the same protocol-neutral current-state discovery contract, useful for any generic consumer resolving a known operation without fetching unrelated schemas. The existing invoke selector and canonical checks remain unchanged. No cross-request authority cache, new authority concept, or MCP-specific tool naming in Core. Deploy compatible Core before the optimized Adapter for actual latency improvement; an older Core ignoring filters can still safely return the full current catalog to an Adapter that selects the exact requested tool.


### Staging synthetic fixture lifecycle (candidate)

New run-scoped smoke Spaces use the existing governed owner-only logical close operation after the final test, before test Application disable. The run-local creation marker is exported immediately after successful creation; cleanup requires exact Staging origins, GitHub run/attempt, matching fixture Application, Space ID, verified original owner and exact generated Space name/current version. No historical name-based mutation, physical deletion, new lifecycle authority, or data-retention policy is introduced. Closed Space records and audit history remain stored, and existing cleanup still retires test credentials even if closure fails. Historical fixtures require a separate reviewed inventory/retention decision. Logical closure bounds growth of active fixtures, not D1 disk size; no claim that it fixes D1 latency.


### OAuth execution phase measurements (candidate)

Existing Core performance timing includes fixed-duration phases for live Identity execution-state validation, current Server policy, delegated operation authorization when present, operation discovery/target projection, and nested canonical execution. Timing scopes are inclusive and may overlap nested request logs; do not sum both. This adds no database or network requests and preserves every existing check and order. The existing diagnostics switch controls collection. No credential or payload fields are added. Use equivalent live requests to determine whether placement, Identity transport, Server policy, schema projection or canonical execution dominates before removing checks.


### Native File upload benchmark (diagnostic only)

Owner-dispatched `.github/workflows/staging-file-benchmark.yml` uses a temporary Singapore-region-hinted Worker and a run-owned synthetic model/Space. Four sizes (100 KiB, 1/5/10 MiB), 15 sequential independent samples per size, nearest-rank P50/P90/max for session creation, signed PUT, finalize headers/body, attachment, upload/save E2E and download. Verify bytes by SHA-256 and metadata; detach/delete via normal APIs. Finalize correlation IDs link Core phase logs. Runner-to-probe time includes verification/cleanup and is not browser Health UX latency. Failed or ambiguous writes are not retried; recover completed files/records only from exact run-owned fixture, pending staged objects use scheduled cleanup. Retire model and credentials; preserve audit history. No new release threshold or runtime/contract change. A comparable historical baseline still requires the same source, size and identity.

The File probe has two authenticated, read-only readiness checks: `/health` confirms local configuration and `/ready` confirms the exact synthetic model through Core. Both must succeed within the bounded fixture lifetime before timed samples begin. Polling records only allowlisted phase/status/error categories and random correlation IDs; temporary Worker invocation logging is disabled in favor of explicit sanitized readiness events. No raw upstream bodies, headers, credentials or signed URLs are emitted by these diagnostics. Readiness success is not a file-performance result.

### Per-Space Runtime Discovery current-state batch (#589)

Single-Space Discovery co-fetches active Space, current User membership and sparse Model Access Ceilings through indexed LEFT JOINs (including absent membership with a positive Grant), then batches application catalog, current Grants, any represented Delegation, the fresh published Registry query and the bounded External metadata query. Discovery retains fresh Registry metadata instead of switching to the ordinary Runtime descriptor TTL cache. A request with no active External binding uses one Core D1 round trip even when Provider routing is configured (previously two without a configured Provider or three with one). With a normal active binding and warm ordinary Registry descriptor it uses a second batch for independent current External authority (previously four); cold descriptor/schema migration paths remain separately bounded. No Provider records are fetched, no mutable authority is cached, and aggregate Discovery and ordinary Native CRUD remain unchanged. Owner exemption and current grant/ceiling intersection are unchanged. Existing performance diagnostics record the Discovery state batch (statement count, rows read, SQL and binding wall time), model resolution, Native projection, External metadata hydration and External authority/projection, with no extra database calls or secret-bearing fields. Exact-candidate APAC acceptance and relative gates remain unchanged.

### Bounded Delegation chain SQL execution

The recursive current-state Delegation query must drive both ancestor traversal and final row/scope projection from the selected bounded chain, not the full Delegation history. Explicit SQLite `CROSS JOIN` loop order with unchanged equality predicates prevents an `ORDER BY id`-driven history scan. Preserve one SQL statement, shared-ancestor `UNION` deduplication, selected-leaf markers, current revoked/expired/consumed state, existing validation and atomic exercise. Regression fixtures include unrelated history, missing leaves, shared ancestors and revocation; assert D1 read budgets and indexed plans. This is an execution optimization serving Bounded Authority, not new Authority or a cache.

### Native runtime read-binding diagnostics

Existing request-local performance diagnostics include a separate bounded `runtimeD1` array (maximum eight samples), with fixed phase labels `record_batch` (typed GET plus relation batch), `query_page`, `query_temporal_streams` and `query_relations`. It uses the same result-metadata aggregation as `authorityD1`, measures actual binding wall time and reported SQL duration/rows/region/colo without extra I/O, and preserves missing values as null. Scalar-only GET `.first()` and legacy special-query transports retain their existing outer phase timing; no fake D1 metrics. Do not log SQL, binds, result rows, credential or identity data in these samples. Diagnostics are not authority inputs or public contracts and must not alter query plans, pagination, execution count, authorization order, APAC samples or acceptance thresholds. Compare matched per-request phases, not subtracted aggregate quantiles; residual wall time is not proof of network latency. #543 tracks unresolved tail attribution.

## 2026-11-18 · Layered performance acceptance / 分层性能验收（candidate #623）

Owner-approved principle: absolute user-visible latency uses every retained end-to-end sample; relative feature cost uses the attributable measured execution phase. Do not discard slow successful requests, retrospectively reclassify historical failures, relax absolute thresholds, or infer causes from aggregate quantile subtraction. Infrastructure waits and transport residuals remain separately visible and #543 remains open. This applies first to Model Ceiling, not a blanket override of other gates.

Same candidate, same Editor/Space/records, existing alternating 3×15 retained samples per mode/scenario, 3 warmups per block. Existing Task GET/List absolute P50/P90 targets remain unchanged; Discovery retains its existing relative-only scope. Raw endpoint P50/P90/P99 and original relative comparison remain diagnostic. Match all 324 probe IDs (including warmups) to unique Staging Core performance events, requiring exact method/path/status and one successful nested authority D1 observation. On each sample compute attributable authority cost = max(0, authority phase wall − nested D1 binding wall) + D1-reported SQL duration. Only a 0.2ms rounding tolerance for nested wall is allowed. This is measured attributable elapsed cost, not CPU time or proof of external root cause. Compare the retained attributable and SQL P50/P90 with unchanged max(5ms,5%) allowance; no additional authority batch or increased maximum statement count. Retain phase wall, D1 wall/wait/SQL/rows/statements, Core total, endpoint, mode, sample sequence and IDs. Missing/duplicate/wrong route, incomplete metrics, unavailable observability or changed phase nesting blocks; bounded ingestion polling queries telemetry only and never repeats measured requests. No Core/Identity runtime or public contract change. The staging-only dry Workers Observability query uses the existing CI token if permitted or a dedicated staging Environment secret; no permission is silently broadened. Production owner dispatch, exact candidate and placement parity remain mandatory.
