# LifeSpace Production Changelog

本文件只记录**已经成功发布到 production** 的变化。开发中、staging、PR 或 main 上的变化不得提前写成 production changelog。

## 2026-12-07 (UTC+8) — Recurrence policy, Task expiry/cancel and MCP catalog budget

- Release date: **2026-12-07 (UTC+8)**
- Deployed release SHA: `3afaaf8a3ab951a6ca2ac6c159fe0647656263a0`
- Production workflow: **[Platform #47673813976](https://github.com/huangshirui/LifeSpace/actions/runs/47673813976)** ✅ (attempt 2)
- Production Core: Kernel `0.62.0`, schema `95`; Identity contract `0.19.0`, schema `20`.
- Active Model Contract: `mct_c96c742843d47e6ce32a84ad4cf2a3ba081ab6260ec01fdcd7b501f20a3ff1f8` after independent TaskPlan v2 publication. Live Registry/contract readback confirms 25 published Native models (19 baseline + 6 independently registered models); Task v13 and TaskPlan v2 schema hashes match the accepted Staging definitions (TaskPlan v3 there).
- Independent releases: [Console #47136037867](https://github.com/huangshirui/LifeSpace/actions/runs/47136037867), `eed0b25`; [Account #47089939429](https://github.com/huangshirui/LifeSpace/actions/runs/47089939429), `eed0b25`; [private MCP Adapter #47677146581](https://github.com/huangshirui/lifespace-adapters/actions/runs/47677146581), `db85365`; [HomeMew Web #47677838999](https://github.com/huangshirui/HomeMew/actions/runs/47677838999); [ALOHA Health #47677868069](https://github.com/huangshirui/aloha/actions/runs/47677868069). Independent releases do not establish business E2E.
- Release confidence: exact [Staging #47665420629](https://github.com/huangshirui/LifeSpace/actions/runs/47665420629) and [Main Check #47665026801](https://github.com/huangshirui/LifeSpace/actions/runs/47665026801) passed; provenance, APAC, D1 recovery, migrations, HTTP/schema, isolation/bindings and Model Admin service authentication passed on Production attempt 2. Identity Smart Placement transient failure recovered (#662). Live Model Contract readback after TaskPlan publication and independent Adapter/application deployment verified. Production business-operation acceptance remains separate.
- Historical release and remaining consumer/security acceptance tracked in #499, #646, #652, #662, #670, #697 and #702.

- ✅ Production: #697/#698/#702/#703, migrations 93–95; optional immutable generationSource on generated Create Change (source model/record/version, occurrence and schedule revision, disclosed only with current source read/policy). Historical Changes are not backfilled.
- ✅ Production: independent Task expiresOn inclusive local date (nullable), indexed next-midnight expiry and platform-only governed transition to expired, independent of source/occurrence or enrollment authority. Expired tasks are not actionable; normal authorized Task edits may set/clear the deadline. Healthy scheduler lag may be up to 15 minutes; backlog can increase lag.
- ✅ Production: model-declared Recurrence target task and optional lead/expiry/accumulation role bindings. All source models default to 0 lead, null expiry, no accumulation. Calendar phase remains anchored; at most one future occurrence; no backfill before enrollment; bounded recovery. Completion-based generation uses actual completion or cancellation local date, never accumulates or sets recurrence-derived expiry. Cancellation ends only that Task, with successor for an active plan; pause/retire the plan first to prevent subsequent generation. skip-occurrence removed from current Task v13 public Actions. Historical records and previous definitions/Changes retained; no historical business-state rewrite. TaskPlan v2 independently published after platform rollout.
- ✅ Production: private MCP Adapter #84 separates full unfiltered authorized catalog response limit (2 MiB) from filtered/ordinary results (128 KiB); bounded UTF-8 streaming, existing operation count and authorization checks preserved. No new Core grant or schema. Exact Staging real OAuth Direct discovery, plan creation, cancellation successor, pause/no successor, retire and cleanup passed; Production Adapter deployment succeeded, real Production OAuth/Delegation acceptance remains independent.
- **Downstream evidence:** HomeMew Web and ALOHA Health independent Production deployment workflows succeeded. UI interactions, Mini Program and n8n saved workflows, single-environment Assistant Lite rollout, and Production business E2E are not established by these release records.

---

## 2026-12-03 (UTC+8) — Independent Console and private MCP Adapter rollout

- **Console:** [#47136037867](https://github.com/huangshirui/LifeSpace/actions/runs/47136037867) at `eed0b252dd55a390e104f19bd8f956c7b8cc4d98`; independent production job passed provenance, Access, existing Worker credentials, isolated deployment and protected hostname checks. No platform schema or authority change from this rollout; no new browser business acceptance inferred.
- **Private MCP Adapter:** [#47135267959](https://github.com/huangshirui/lifespace-adapters/actions/runs/47135267959) at `dbd63ad341ac5558c89eec09a8375e57eb224cf1`; exact Staging signoff/main CI and production protocol, isolation, live Identity credential verification and private-only deployment passed. [Adapter #82](https://github.com/huangshirui/lifespace-adapters/pull/82) projects six optional Core Content operations through existing direct/represented transport, preserving exact selectors and backward compatibility. Public MCP route, configured Server exposure and real consumer acceptance are not proved by this private deployment. No new platform migration or Grant.

---

## 2026-12-03 (UTC+8) — Content JSON-only cleanup and standalone Delegation approval / 授权确认体验

- **Verified release:** `eed0b252dd55a390e104f19bd8f956c7b8cc4d98`; [Platform Staging #47084433026](https://github.com/huangshirui/LifeSpace/actions/runs/47084433026), [Account Staging #47086542629](https://github.com/huangshirui/LifeSpace/actions/runs/47086542629), [Platform #47087243364](https://github.com/huangshirui/LifeSpace/actions/runs/47087243364), [Account #47089939429](https://github.com/huangshirui/LifeSpace/actions/runs/47089939429) all successful; exact main [Check #47081871804](https://github.com/huangshirui/LifeSpace/actions/runs/47081871804) passed. Cloudflare readback: Staging Identity V608/Core V728/Account V45; Production Identity V104/Core V166/Account V12, each 100% traffic.
- **Versions:** Core 0.61.0/schema92 (91→92); Identity 0.19.0/schema20; active `mct_30667b9b76908ebb91b7df81d4a5b86d46f98908c352436af623c6e6fab7fb9e`; verifier reports 19 baseline-manifest models and no semantic model republished. APAC and production validation passed.
- **Changed:** #683 removes Content compatibility columns, keeping canonical JSON and existing governed Change/File projection. #686/#687/#690/#693: authoritative names and exact operation metadata, standalone confirmation page, direct duration radios, distinct read/write/delete labels, state-specific browser titles and terminal result card. Fresh approve/deny attempts close after a cancelable 5-second countdown; blocked close retains manual fallback. Historical results and errors never auto-close. No authorization widening or untrusted return navigation.
- **Acceptance:** Owner confirmed actual production authorization on 2026-12-03. Account automated regression tests 104/104 passed; no claim of separate manual testing of all browser/security/operation variants. Trusted Return URL #691 and MCP completion notification [Adapter #83](https://github.com/huangshirui/lifespace-adapters/issues/83) remain follow-ups, not deployed. Other Content and consumer acceptance remains independent.

---

## 2026-12-03 (UTC+8) — Content JSON bridge、entity_ref query and Delegation confirmation

- **Verified:** [Platform #47029383520](https://github.com/huangshirui/LifeSpace/actions/runs/47029383520) at `fba334e79dbb82e0c1629a839b0aceabef88d453`; exact [Staging #47015576780](https://github.com/huangshirui/LifeSpace/actions/runs/47015576780); [Account Staging #47028181777](https://github.com/huangshirui/LifeSpace/actions/runs/47028181777) and [Account Production #47075425265](https://github.com/huangshirui/LifeSpace/actions/runs/47075425265) succeeded. All three platform jobs passed including APAC and production migration/verification.
- **Versions:** Core 0.61.0/schema91 (previous 86; migrations 87–91), Identity 0.19.0/schema20; active `mct_30667b9b76908ebb91b7df81d4a5b86d46f98908c352436af623c6e6fab7fb9e`; verifier 19 baseline models, Task v11, no semantic model republished by verifier.
- **Added:** #672 opt-in parent-owned Content capability, #677 JSON payload and #681 shipped declarative type catalog, indexed parent-bound File projection; #674 complete identity entity_ref filtering with Task.subject. #687 delegation confirmation trusted metadata and Action operation support.
- **Limits:** compatibility columns remain at schema91; #683 schema92 not deployed. No governed runtime type publication, Content retrieval or independent Content encryption claim. Deploy success is not full live business E2E or downstream release. Later main changes are not assumed deployed.

---

## 2026-11-29 (UTC+8) — OAuth MCP Native Batch / 批量写入 #665

- **Verified releases:** [Platform #46276594641](https://github.com/huangshirui/LifeSpace/actions/runs/46276594641) at `1ca3e04c479d81c9330ad2692e3a177aaa662a96`; [private MCP Adapter #46278461236](https://github.com/huangshirui/lifespace-adapters/actions/runs/46278461236) at `5639fdd387fc5e8237bb2a43d207a6408628e2fa`; exact Staging [#46270242200](https://github.com/huangshirui/LifeSpace/actions/runs/46270242200) and [#46271515304](https://github.com/huangshirui/lifespace-adapters/actions/runs/46271515304) successful. Production APAC, HTTP/schema/isolation, Model Admin service authentication and Adapter isolation/credential gate passed.
- **Versions:** Core 0.59.0/schema86, Identity 0.19.0/schema20, active Model Contract `mct_e915b2c08bb199005f1fd438d3d3f41a98fa6cd148ea0a58c0cccf82e75b35a1` (19 models, no semantic model republished). No new migration for #665.
- **Added:** native homogeneous OAuth MCP model batch create/update/delete, 1–20 items, default atomic ChangeSet or optional non-atomic Bulk; Core-owned runtime and current exact authority, no adapter loop or new grants. Multi-item represented execution requires matching repeatable base approval; trusted bearer, mixed operations/models, External/Person and semantic relations excluded.
- **Acceptance and limits:** synthetic Staging direct Agent 20/20 create, update, delete, atomic conflict/rollback and partial success verified, cleanup readback empty. 2026-11-30 Owner confirmed Production acceptance. This records owner signoff, not independent evidence of every represented-user negative-path scenario; detailed OAuth/Delegation security acceptance remains tracked in #499. No separate Account/Console release needed for #665. Historical release documentation and remaining per-feature verification tracked in [#670](https://github.com/huangshirui/LifeSpace/issues/670).

---

## 2026-11-29 (UTC+8) — 客户端字段加密 MVP / Client-side field encryption

- **Verified release:** `7268db23c4868773fd7e25a6ca0cdadc75533d4d`; [Platform Staging #46264365834](https://github.com/huangshirui/LifeSpace/actions/runs/46264365834), [Account Staging #46265460090](https://github.com/huangshirui/LifeSpace/actions/runs/46265460090), [Platform #46266299436](https://github.com/huangshirui/LifeSpace/actions/runs/46266299436) (attempt 3), [Account Production #46268834005](https://github.com/huangshirui/LifeSpace/actions/runs/46268834005) all succeeded at exact SHA.
- **#663/#664/#666:** Native encrypted string/text/file/file_list fields, wrapped source-Space DEK (Owner initialize/rewrap), ciphertext-only CRUD/Batch/Bulk and history, explicit lsf1 native encrypted uploads (100 MiB original +36 bytes, metadata plaintext), local browser AES-256-GCM/Argon2id SDK, Account Space settings and layout correction. Core 0.59.0/schema86 (85/86 additive); Identity 0.19.0/schema20; Account BFF 0.9.0. No existing model/data migration or change to existing authority. Active `mct_e915b2c08bb199005f1fd438d3d3f41a98fa6cd148ea0a58c0cccf82e75b35a1`, 19 models, no semantic model republication.
- **Verified:** APAC, HTTP convergence, isolation/bindings, Model Contract and configured service token passed; Account isolated rollout passed. Initial Identity Smart Placement transient failure recovered; attempt 3 passed (#662 recurring follow-up). No new Console/MCP Adapter rollout.
- **Limits:** no password recovery or DEK rotation; former key holder not cryptographically revoked; no External/file_ref_list encryption, server plaintext query/AI or encrypted icons. Actual browser password/remote encrypted record/File/MCP and target-device capacity not independently tested. ALOHA/HomeMew not released; n8n compatibility #118 merged, no npm release.

---

## 2026-11-27 (UTC+8) — Console Person Directory 独立授权治理

- **Verified release:** `c7446080a155bf30ec52b59bb12c454102e3563e`; [Platform Staging #45938912766](https://github.com/huangshirui/LifeSpace/actions/runs/45938912766), [Console Staging #45940314189](https://github.com/huangshirui/LifeSpace/actions/runs/45940314189), [Platform Production #45940677990](https://github.com/huangshirui/LifeSpace/actions/runs/45940677990) attempt 2 and [Console Production #45943138606](https://github.com/huangshirui/LifeSpace/actions/runs/45943138606) all succeeded on exact SHA.
- **#660/#661:** Console Space → Data Grants 可创建、展示、编辑及撤销独立 Person Directory Grant（`person_directory`，`resourceId=null`，仅 `read/write`）；Platform Admin 0.12.0，沿用同一 Core 权威存储、双重管理员证明及审计；不增加 Membership、整 Space 或普通模型权限。Stable Space `/grants` 不变，无迁移。
- **Verification:** APAC, HTTP convergence, Cloudflare isolation/bindings and Service Auth/Model Contract gates passed. #662 first attempt failed on transient Identity Smart Placement status; analysis returned SUCCESS and retry passed. Core Kernel 0.58.0/schema84; Identity 0.19.0/schema20; active contract `mct_e915b2c08bb199005f1fd438d3d3f41a98fa6cd148ea0a58c0cccf82e75b35a1`, 19 models unchanged. Owner confirmed Staging acceptance; real Production grant mutation not independently exercised. No downstream or Account/Adapter release in this change.

---

## 2026-11-25 (UTC+8) — CIMD User-Agent 维护 (#656)

- **Verified release:** `5d8ff5c8f8d7f5e039d467674d4665332a3cf3ac`; [Staging #45578817186](https://github.com/huangshirui/LifeSpace/actions/runs/45578817186), [Production #45581359030](https://github.com/huangshirui/LifeSpace/actions/runs/45581359030) success.
- Identity identifies CIMD metadata requests with truthful User-Agent; validation, no stale fallback and security boundaries unchanged. No capability-level, Schema or Authority change. #580 remains unresolved; owner cold-cache retest observed upstream 403.

---

## 2026-11-25 (UTC+8) — Agent exact operation contracts, composite approvals and Semantic Relations

- **Verified release:** [Platform #45552990116](https://github.com/huangshirui/LifeSpace/actions/runs/45552990116), SHA `3be8d4c454843c4069e5163bd2bccc1ee09138bf`; [Account #45554361890](https://github.com/huangshirui/LifeSpace/actions/runs/45554361890) and [Console #45554381800](https://github.com/huangshirui/LifeSpace/actions/runs/45554381800) same SHA; [private MCP Adapter #45555658087](https://github.com/huangshirui/lifespace-adapters/actions/runs/45555658087), `018844ca90fca0bbcc0f8a412c7479e4b3899ba4`. Exact platform Staging [#45548566650](https://github.com/huangshirui/LifeSpace/actions/runs/45548566650), APAC gate and all Production jobs succeeded. Core Kernel 0.58.0/schema84, Identity 0.19.0/schema20. Active contract `mct_e915b2c08bb199005f1fd438d3d3f41a98fa6cd148ea0a58c0cccf82e75b35a1`, 19 models, verified via configured production service token.
- **#646:** exact approved-operation canonical input discovery; MCP describe tool projects it without consuming an approval or adding Authority. Native PATCH version diagnostics preserve existing error status and concurrency control.
- **#651:** Schema83, single or 2–64 exact operations across at most 8 models in one Account decision; independent selectors/revocation, set-oriented issuance; generic 20-item API unchanged.
- **#652:** Schema84, standalone relation endpoint selectors, current independent source/target authority, atomic endpoint-specific evidence/consumption, exact OAuth source relation operations plus separately approved target get. Console/Account and Adapter projection deployed; explicit paired query, no direct OAuth relation or dual-selector Batch.
- **Catch-up from 2026-11-14 documented baseline:** current verified snapshot also includes User-only Model Access Ceiling V1 (schema80), scheduled cleanup and webhook history indexes (81/82), OAuth client-reference indexes (Identity20), Core authority eligibility projection and intervening exact delegated file-operation capabilities subject to published model/provider and approval constraints. Intermediate dates not inferred.
- **Limits:** production deployment and workflow verification passed, not an independently observed new OAuth Agent business E2E; large-bundle/live D1, migration retention, revoked/cross-authorization and external endpoint cases remain acceptance work. Adapter workflow is private-only. User chose to skip additional manual staging matrix; no claim that it was completed. #646/#651/#652 open; #580 unresolved by this release. No downstream ALOHA/HomeMew/n8n deployment.

---

## 2026-11-23 (UTC+8) — MCP File / authority boundary and production credential recovery

- **Verified:** [Platform #45189083089](https://github.com/huangshirui/LifeSpace/actions/runs/45189083089) and [Console #45194627648](https://github.com/huangshirui/LifeSpace/actions/runs/45194627648) at `8014a66530957e1e9b7eb7cde35cf3d6efcc25f6`; Core 0.58.0/schema82, Identity 0.19.0/schema20; active `mct_143d1f71246161628208ae657ef4a73b1c20fe4714384bc2e2e22d886fda1b56`, 19 baseline models. Platform provenance/APAC/deploy jobs succeeded.
- **Changes:** #629/#632/#633/#639 separate current authority from MCP selection, permit connection without selected delegation while keeping execution bounded; #641/#642 model-bound supported Native/External File operations, #644 composite approval foundation, #647 safe field diagnostics. Account/Adapter integration not independently inferred from platform rollout.
- **Operational maintenance:** owner-only paired MCP Resource Secret rotation [#45179161684](https://github.com/huangshirui/LifeSpace/actions/runs/45179161684) completed; no new grants or domain semantics. Real consumer/File/delegation negative-path evidence remains independent.

---

## 2026-11-18 (UTC+8) — Core Singapore Placement、D1 优化与分层性能验收（Production #44244215052）

- **Verified release:** `fce1d434a1f3ed620e69158b1c434e4aeb5ba190`; [Staging #44242292198](https://github.com/huangshirui/LifeSpace/actions/runs/44242292198), [Production #44244215052](https://github.com/huangshirui/LifeSpace/actions/runs/44244215052) all three jobs passed. Core 0.55.0/schema82, Identity 0.19.0/schema20, unchanged 19 models / `mct_143d1f71246161628208ae657ef4a73b1c20fe4714384bc2e2e22d886fda1b56`.
- **D1:** #599 bounded Delegation-chain reads, #600 endpoint Webhook history (schema82), #601 OAuth Client reference indexes (schema20). Preserve live authorization and query semantics. No measured production daily savings asserted.
- **Placement:** both Core environments target Singapore; both Identity environments Smart. Actual production settings and isolation verified. No D1/R2/Queue migration or read-replica changes. Owner-approved #625.
- **Acceptance:** #623 layered relative cost and unchanged absolute thresholds; canonical APAC gate on staging passed directly, 356/282/324 observations, 324/324 matched telemetry, zero transport failures and cleanup warnings. Endpoint P90 inherit/read GET120/75, List147/76, Discovery70/76 ms; attributable P90 .6/.6, .6/.5, 2.2/1.9 ms. Discovery has no absolute target. #618/#621 test fixture isolation and closure evidence validated by canonical Staging; production subscription semantics unchanged.
- **No new user-visible capability beyond the prior V1 release:** deployment adds performance/storage indexes and placement, no ordinary model version change. #607 Account Space-management code not independently released by platform workflow. #615/#617 transport reliability, #613 load/cleanup, #618 subscription creation-time policy, #580/#499 actual OAuth acceptance remain separate. No claim of Shanghai access reliability or global latency improvement.

---

## 2026-11-17 (UTC+8) — V1 Model Access Ceiling、D1 成本控制与账户去重（Production #44015053875）

- **Verified release:** `5da9a06a9c54b15985c6a7007c7e10ac71ec00b4`; [Staging #44011515055](https://github.com/huangshirui/LifeSpace/actions/runs/44011515055), [Production #44015053875](https://github.com/huangshirui/LifeSpace/actions/runs/44015053875), [Account #44019995766](https://github.com/huangshirui/LifeSpace/actions/runs/44019995766), [Console #44020015527](https://github.com/huangshirui/LifeSpace/actions/runs/44020015527) succeeded at same SHA. Core 0.55.0/schema81, Identity 0.19.0/schema19; unchanged active Model Contract.
- **Added:** #590 V1 member Model Access Ceiling (schema80), Space × User × Model current constraint, no new grant; Native/External unified; Owner exempt, non-User independent roots unchanged; Person Directory and Space governance out of scope. Staging direct/represented and revocation acceptance verified; administrator remains trusted governance. Owner confirmed manual UI acceptance per #602.
- **Performance:** #591 generic relation filter scan amplification repair, #594 independent scheduled cadence/pending indexes (schema81), #589 co-batched Discovery state. No weakened live authority; no proven daily quota elimination.
- **Account:** #596 duplicate External Connection card race repair in independently deployed Account. Prior production capabilities and secret safety retained. Subsequent #44065939188 was blocked before production mutation, then resolved by 11-18 exact candidate release.

---

## 2026-11-14 (UTC+8) — Activity v3、CIMD freshness、Person Consent / OAuth 生产恢复

- **Verified releases:** Platform [#43595262721](https://github.com/huangshirui/LifeSpace/actions/runs/43595262721) at `542c0b052b7fbc620eab05e0e84c4254fca02149`, then Platform [#43605536269](https://github.com/huangshirui/LifeSpace/actions/runs/43605536269) and Account [#43606678174](https://github.com/huangshirui/LifeSpace/actions/runs/43606678174) at `95c3fb5d4d40a88cf68f9e32a65aedb9c4dfa159`; exact-candidate Staging [#43603770149](https://github.com/huangshirui/LifeSpace/actions/runs/43603770149) / [#43605033109](https://github.com/huangshirui/LifeSpace/actions/runs/43605033109), APAC and Production gates successful.
- **Model:** #579 Activity v3, explicit lifecycle and five guarded Actions; schema79, 19 active models, contract `mct_143d1f71246161628208ae657ef4a73b1c20fe4714384bc2e2e22d886fda1b56`. Legacy active backfill provisional, dates/relations unchanged.
- **OAuth:** #582/#584 Identity schema19, bounded validated public metadata HTTP freshness (max five minutes), no stale fallback or retained cookies; live policy and authority, exact callback and active registration rechecked. #587 Core/Account Person consent projection uses the configured operations and current independent Person/whole-Space Grant and requested scopes. No new grants.
- **Recovery:** owner-only [#43602173685](https://github.com/huangshirui/LifeSpace/actions/runs/43602173685) updated only private Adapter Resource Secret; canonical Identity authentication and actual synthetic invalid-token challenge passed. Core/Identity routine secrets preserved. Adapter redeploy guard merged separately but not deployed.
- **Limits:** Core 0.54.0/schema79, Identity 0.19.0/schema19. Real ChatGPT production cold-cache CIMD repeatedly returned upstream 403 after successful release; #580 open. Follow-up on 2026-11-15: two actual CIMD consent/discovery/read cycles in both environments succeeded after freshness expiry, previous authorization rows revoked; owner confirmed Person preview. Production nonempty paginated Football Match, Football Performance, Person, Person Group and Activity reads succeeded. #581/#585 closed; #580 remains open. DCR remains enabled; broader write/Delegation and negative old-token replay tests not performed in this acceptance. No further production change in documentation closeout.

---

## 2026-11-14 (UTC+8) — 依赖安全、CodeQL 与 Console UX / Security and UX（Production #43530179347）

- **Verified release:** SHA `533321d0884675ada6aba8558a850d686e700608`；Staging platform [#43450310604](https://github.com/huangshirui/LifeSpace/actions/runs/43450310604)（attempt 4）、Console [#43527880000](https://github.com/huangshirui/LifeSpace/actions/runs/43527880000)、Account [#43528290890](https://github.com/huangshirui/LifeSpace/actions/runs/43528290890) 均成功；Production platform [#43530179347](https://github.com/huangshirui/LifeSpace/actions/runs/43530179347)、Console [#43533673820](https://github.com/huangshirui/LifeSpace/actions/runs/43533673820)、Account [#43534485019](https://github.com/huangshirui/LifeSpace/actions/runs/43534485019) 均为同一 SHA。平台三个 Job（发布来源、APAC gate、生产部署及验证）全通过。
- **Security:** #567 修复剩余 43 条 Dependabot 告警；#575/#576 分两轮修复日志与异常泄露、URL 校验等 CodeQL 告警。Owner 确认两类开放告警均为零；main [#43449474890](https://github.com/huangshirui/LifeSpace/actions/runs/43449474890) 与 CodeQL [#43449474278](https://github.com/huangshirui/LifeSpace/actions/runs/43449474278) 成功，无告警 dismiss。保留 Hono 4.13.16；升级 Wrangler 4.161.0、Vite 8.3.8、Vitest 4.1.12 等工具链，新增经审计的官方 Actions masking 工具库。零告警不等同于全面安全审计。
- **Console UX:** #564/#570/#571/#573/#574 的可搜索 Grant 授权对象、独立编辑对话框、Application/凭据/External Data 分离编辑、MCP/OAuth 只读详情与显式编辑已独立部署。Account 代码更新保留既有凭据；private MCP Adapter 仍为前次独立发布 cc15736。
- **No platform capability-level changes / 平台能力层不变：** Core 0.54.0 / schema 78；Identity 0.19.0 / schema 18；active Model Contract `mct_3bb7219eafc9834084e7643251ed8f6103f26196f579b6807246fed4b4b6b2f4`；19 个普通模型，无重复语义发布。Notion Provider 固定 revision `4a95fde4ce2a00e359f67a2c02b136a5de668223` 部署成功。API、授权策略、数据库结构不变。
- **Limits:** 生产 HTTP/schema/Model Contract/Service Token/隔离及 External private route 验证成功；Staging Eventing 与撤权通过。Console 可选真实控制面写验收未启用；生产 OAuth/MCP/Delegation、Notion 业务 CRUD 与浏览器场景仍需独立验收。此前 Staging Cloudflare 10013 经重试恢复，根因未确定。无下游应用自动发布。

---

## 2026-11-13 — Hono 安全维护 / Security patch（Production #43383749799）

- **Verified release:** SHA `07d2eafe83fefb55b74bc1645fa9061eff783150`；[Dependabot #557](https://github.com/huangshirui/LifeSpace/pull/557)、[Staging #43381875181](https://github.com/huangshirui/LifeSpace/actions/runs/43381875181)、[Production #43383749799](https://github.com/huangshirui/LifeSpace/actions/runs/43383749799) 成功；Production 三个 Job（发布来源、APAC gate、正式部署与验证）全部通过。
- **Security:** Core 与 Identity 的 Hono 从 `4.13.1` 升级到 `4.13.16`，覆盖上游路由/中间件、表单校验、HTML 注入、CSRF 和 JWT 校验安全修复。依赖声明与 lockfile 一并更新。
- **No capability-level changes / 无能力层变化：** Core Kernel 0.54.0 / schema 78；Identity 0.19.0 / schema 18；active Model Contract `mct_3bb7219eafc9834084e7643251ed8f6103f26196f579b6807246fed4b4b6b2f4`；未重复发布模型语义，未变更 API、数据库结构或授权策略。既有独立 Console、Account 和 MCP Adapter 部署记录保持不变。
- **Limits:** 生产 HTTP、schema、Model Contract、Service Token、隔离与 External private route 发布验证通过；真实生产 OAuth/MCP、用户审批及下游业务场景仍按既有边界独立验收。未核实完整 Dependabot 告警清单，不声称告警清零。后续 [Production #43393528444](https://github.com/huangshirui/LifeSpace/actions/runs/43393528444) 在发布来源检查因新 SHA 尚无 exact Staging 成功证据而被拒绝，未执行部署，不改变上述生产基线。

---

## 2026-11-13 — OAuth / MCP、Account、Native File 与平台性能（Production #43360660813）

- **Verified release:** `4161c2b6132e5b1e17550384ffe962e0b86d5210`；[Staging #43355839007](https://github.com/huangshirui/LifeSpace/actions/runs/43355839007)、[APAC #43359902997](https://github.com/huangshirui/LifeSpace/actions/runs/43359902997) 和 [Production #43360660813](https://github.com/huangshirui/LifeSpace/actions/runs/43360660813) 成功；正式发布三个 Job 全部 PASS。此条补齐自本目录 10-28 基线以来的累计已部署变化，不将所有变化误称本次首次上线。
- **Versions:** Core Kernel 0.54.0/schema 78；Identity 0.19.0/schema 18；active Model Contract `mct_3bb7219eafc9834084e7643251ed8f6103f26196f579b6807246fed4b4b6b2f4`，19 个普通模型（原 12 + Health Assessment / Concern / Document / Event / Metric / Observation / Regimen v1）。本次生产 verifier 无重复模型语义发布。
- **Added / changed:** Core current MCP Server 配置和管理审计（schema 77–78）、Core 通用 Operation Projection；Identity OAuth 授权码/PKCE、Resource、Scope、refresh/revoke 与 Console 管理的 CIMD/DCR 准入；独立 Account 用户审批一次/限时/长期 Delegation。部署不自动授予 Agent/User/Space 权限，External 单次写入限制仍在。
- **Performance:** #453 Native File 临时对象 GET 校验、发布后异步清理，保留正式 PUT→HEAD→D1 原子发布；#553–555 OAuth 实时状态单次查询与同快照执行上下文，Adapter 消费新契约，Core 保持独立当前权限判断。[File Staging #43357543732](https://github.com/huangshirui/LifeSpace/actions/runs/43357543732) 60/60 完整生命周期及清理成功；这是合成 Staging 基线，非生产或 Health UI 同条件性能收益。
- **Independent deployments:** private MCP Adapter `cc1573600a919cc435298be5be5d0f547dcb2fe7` [#43362441505](https://github.com/huangshirui/lifespace-adapters/actions/runs/43362441505)；Console [#43364398729](https://github.com/huangshirui/LifeSpace/actions/runs/43364398729) 与 Account [#43365032204](https://github.com/huangshirui/LifeSpace/actions/runs/43365032204) 均为平台同 SHA `4161c2b`。各自 exact staging gate 与部署验证成功，既有 Access、凭据与隔离规则保持。
- **Limits:** 生产 HTTP/schema/Model Contract/Service Token/隔离/External private route 验证成功；实际生产 OAuth、Delegation、Account/Console 登录与用户操作尚待独立验收；不声称下游消费者已发布。#452、#543、#544 后续监测/性能范围与 #499/#511 安全验收独立。文档不得把 Staging 写入、真实用户审批或历史性能样本标为本次 Production E2E。

---

## 2026-10-28 — Person Directory 独立授权（Production #40716878438）

- **Verified release:** SHA `f68e9f572eac53b0de8df6c8b324f3a8040def46`；[Staging #40712010968](https://github.com/huangshirui/LifeSpace/actions/runs/40712010968) 和 [Production #40716878438](https://github.com/huangshirui/LifeSpace/actions/runs/40716878438) 均成功。Production 三个 Job（owner 直接发布来源验证、APAC 严格性能门禁、真实 Production 部署与校验）全部 Success。
- **当前生产版本：** Core Kernel `0.54.0` / schema `76`（旧 `0.53.0`）；Identity contract `0.17.0` / schema `14`（无语义升级）。本次没有新的 D1 schema migration。
- **Added / 新能力：** Kernel 人员目录 `per_*` 现支持独立只读/读写 Data Grant（内部 `resourceType=person_directory`、`resourceId=null`），不再要求 Service/Agent 取得整个 Space Grant。授权与 User `usr_*`/Membership 创建独立；Person 新建不创建 User。
- **稳定契约边界：** 重用原有 `data_grants` 状态、撤销、到期机制；通过 Candidate `GET/POST /spaces/{spaceId}/person-directory/grants` 与 `PATCH/DELETE .../{grantId}` 管理，不扩展旧 Stable `/grants` 枚举。Credential `resources:read/write`、当前 Grant、必要的 Delegation 仍独立核验；该授权不开放 Space 管理、Identity、User 或普通模型；已绑定 User 的 Person 修改规则不放宽。
- **普通模型未重新发布：** Active Model Contract `mct_21ac4fd66f72ea4dfe259974970a0eb55c1e02a4424003404897862d2e8629d3` 保持，仍为原 12 个普通模型；Person Directory 不属于普通 Model Registry，因此无需 Application × Model Access。
- **运维边界：** 本次验证 Production HTTP 收敛、Cloudflare 资源隔离、R2/External provider 路由与独立 Secret、专用 Service Token 模型管理和 Active Model Contract。Bootstrap 与 Core↔Identity 共享 Secret 恢复开关均为 `false`，原值保留；不代表 HomeMew Web 已部署，也不等同于在生产环境执行人员授权的真实增删改/撤销端到端测试。HomeMew Web 需独立发布并验证。

---

## 2026-10-28 — Identity Bootstrap 日常发布依赖收敛（Production #40628917903）

- **Verified release:** SHA `c5c1efa631cba7cee191a14a8bfab78dff033887`；[Staging #40626481504](https://github.com/huangshirui/LifeSpace/actions/runs/40626481504) 和 [Production #40628917903](https://github.com/huangshirui/LifeSpace/actions/runs/40628917903) 成功。Production 三个 Job 全部通过：人工发布来源确认、严格 APAC 性能验收、真实 Production Core/Identity 部署与验证。
- **当前已发布版本：** Core Kernel `0.53.0` / schema `76`（保持不变）；Identity Application contract `0.17.0` / schema `14`（此前生产为 `0.15.0`）。Identity 普通 Application OpenAPI 已将 Bootstrap 管理操作归入单独的 Platform Admin companion contract（源文件版本 `0.6.0`，仍保持 Bootstrap-only 安全约束），**没有删除服务端首次 Seed/Break-glass 路由**。
- **生产日常发布不再调用 Bootstrap 做管理：** 默认只检查 Identity Worker 现有 `BOOTSTRAP_SECRET` 的存在性并保留值，不再每次重新写入；本次执行时明确输出 `bootstrapSecret: preserved`。本次未勾选 `sync_production_bootstrap_secret` 或 `repair_core_identity_shared_secret`；既有 RS256 signing 和 Core↔Identity shared authentication secret 均保留。
- **Model Admin 真实验证：** 由现有 GitHub production Environment 的独立 `LIFESPACE_PRODUCTION_MODEL_ADMIN_BEARER`（canonical `lsp_svc_*`，`models:manage`）完成真实 Core↔Identity service introspection、必要的兼容模型语义发布和 Active Model Contract 精确校验；日志报告 `serviceAuthentication: lsp_svc_to_core_introspection_passed`、`identityMutationsByVerifier: false`、`publishedSemanticModels: []`。正常发布不再通过 Bootstrap 新建生产临时 Application/User/Service Principal，也不再执行 Identity D1 删除测试身份。
- **模型契约保持：** Active `mct_21ac4fd66f72ea4dfe259974970a0eb55c1e02a4424003404897862d2e8629d3`，仍为 **12** 个普通模型（Task v10、Wish v10、Day Record v7、Event v8、Person Group v2、Anniversary v2、Activity v2、Goal v3、Person Profile v2、Habit v3、Football Match v1、Football Performance v1），本次没有重复发布模型。
- **验收与边界：** 正式 APAC 门禁（User JWT + Service API Token，场景级 P50/P90）通过，临时 Probe 和测试凭证已清理；Production HTTP/schema/contract、Cloudflare 资源隔离、External Provider 私有路由/Secret/Vault 绑定均通过。此发布**没有重新部署 Console、HomeMew、n8n 或 ALOHA**，也没有验证真实生产 Notion 业务 CRUD。首次初始化和显式失联恢复仍保留独立 Bootstrap 流程，不能将本次常规发布成功解释为已实测 break-glass 流程。

---

## 2026-10-27 — Reference labels, Record Icon file link repair and current Model Contract (Production #50)

- **Verified release:** SHA `0ab94ccf4aeeaa6e9309b6a344d7280051691a21`; [Staging](https://github.com/huangshirui/LifeSpace/actions/runs/40436370316) and [Production #50](https://github.com/huangshirui/LifeSpace/actions/runs/40438311024) completed/success. All three production jobs passed, including exact-candidate provenance and APAC performance gate.
- **Core:** Kernel `0.53.0` / schema `76`. **Identity:** contract `0.15.0` / schema `14`. These are verified production database/service versions, not implied by main branch alone.
- **Active Model Contract:** `mct_21ac4fd66f72ea4dfe259974970a0eb55c1e02a4424003404897862d2e8629d3`, verified against Production D1 with **12** ordinary models: Task v10, Wish v10, Day Record v7, Event v8, Person Group v2, Anniversary v2, Activity v2, Goal v3, Person Profile v2, Habit v3, Football Match v1 and Football Performance v1. The two football models are verified as published, but this workflow does not deploy or validate HomeMew's football UI/stats.
- **Schema 75 reference labels:** Task `name`, Wish `title`, Day Record `name`, Event `summary` now supply their declared canonical Reference Resolution display labels; labels for other models remain model-defined (or use contract-supported fallback).
- **Schema 76 Record Icon repair:** a normal business-field update no longer detaches an unchanged `presentation.icon` image File; the migration restores only unambiguous legacy missing `__record_icon` links. Post-release production inspection found **two** active image Icons and **zero** missing links, including the previously affected HomeMew 「明强」 team; both corresponding R2 objects exist and file sizes match. Actual HomeMew browser download/rendering still requires consumer-side acceptance.
- **Changed release verifiers:** schema 75 published model hashes are now correctly pinned by Staging/Production proving checks, without bypassing strict equality or release version floors ([PR #421](https://github.com/huangshirui/LifeSpace/pull/421)); Staging D1 convergence, authenticated R2 upload/download, Model Contract, Golden Flow, Eventing and performance checks all passed.
- **Boundaries/limits:** No new Space/Grant authority or bypass, no automatic downstream deployment; Notion production business CRUD was not proven by this deployment. Generic Batch Execute Action, full Federated Truth and generic Provenance remain outside verified production claims. Console rollout is separately governed.

---

## 2026-10-22 — Core/Identity and baseline models production release #42

- **Verified release:** SHA `4e2eb18aa35738aae9f908e86ee55063a58c4466`; [Staging #147](https://github.com/huangshirui/LifeSpace/actions/runs/39750058970) and [Production #42](https://github.com/huangshirui/LifeSpace/actions/runs/39752702491) successful.
- **Core:** Kernel 0.53.0 / schema 72 (was 0.49.0 / 53). **Identity:** contract 0.12.0 / schema 11 (was 0.11.0 / 11).
- **Active Model Contract:** `mct_ee9aa79db15247e204572f14703ffb8e5bdab90854133224f13f02df8518f172`; ten published models: Task v9, Wish v9, Day Record v6, Event v6, Person Group v1, Anniversary v1, Activity v1, Goal v2, Person Profile v1, Habit v2.
- **New capabilities:** Goal lifecycle via Actions; Habit one-person ownership and authorized Check-in; five new baseline models; independently routed production Notion External Provider deployment verified. R2 integration prerequisites passed.
- **Production verification:** database migrations, Core/Identity deployment, APAC performance and Golden Flow, environment isolation, live Service authentication and active Model Contract all passed.
- **Operational change:** APAC promotion uses 45 timed samples per scenario with unchanged P50/P90 targets. This improves the percentile estimate, not measured runtime speed.
- **Limits:** Production provider business CRUD is not claimed from deployment checks alone; model availability does not automatically configure consumer application access or ship HomeMew UI. Football Match/Goal are excluded from baseline pending manual publication. Generic batch Action, complete Federated Truth modes and generic provenance are not claimed here.
- **Consumer impact:** HomeMew / ALOHA / n8n can adopt the published models after explicit Application × Model Access and consumer deployment. No HomeMew deployment is performed by this platform release.

---

## 2026-10-09 — Configuration-time Model Semantic Discovery 与当前 0.49/0.11 Production 基线

### Release metadata

- SHA: `6659ad86c5ea8a893f22f28a42f89f2e0371523c`
- Production workflow: **Deploy LifeSpace platform production #37** / run `37936055161` — ✅ success
- Core: Kernel `0.49.0` / schema `53`
- Identity: contract `0.11.0` / schema `11`
- Active Model Contract: `mct_bc784389d406c580cbaf1a9cafaa48a155732771e1b24f058fcb884bffcb2345`
- Active models: Task v8 / Wish v9 / Day Record v5 / Event v6 / Person Group v1
- Exact-candidate APAC performance gate + Platform Golden Flow: ✅ passed before production mutation
- Production HTTP convergence, Cloudflare isolation/bindings, canonical `lsp_svc_*` service authentication and active Model Contract verification: ✅ passed
- Core↔Identity shared-secret repair requested: `false`

### Added / production-confirmed

- Configuration-time Model Semantic Discovery：新增 `GET /api/v1/me/_discovery/models` 与 `GET /api/v1/me/_discovery/models/{modelKey}`，让消费者在配置阶段获取当前 Application 可配置的静态模型语义，而不要求调用方已经拥有某个具体 Space 的 Membership、Data Grant 或 Delegation。
- 配置期可见性与运行时数据 Authority 正式分离：选择/填写某个 Space 或 Record Type 不等于获得对应数据权限；真正执行仍由 Direct Authority 或有效 Delegation 决定。
- Exact-candidate production gate 再次验证现有 Agent Credential / Authorization Request / Delegation / Runtime / Model Contract 闭环，并确认新增配置期 discovery 不改变运行时授权边界。

### Changed

- Core Kernel 从 `0.48.0` 升至 `0.49.0`；schema 保持 `53`，本次 release 无新的 Core D1 migration。
- 当前 Production Identity 基线为 contract `0.11.0` / schema `11`；本次 #37 exact candidate 无新的 Identity D1 migration，production verifier 对该状态重新确认。
- Active Model Contract 与普通模型集合保持不变，仍为 5 个模型：Task v8 / Wish v9 / Day Record v5 / Event v6 / Person Group v1。
- Production runtime signing material 与 Core↔Identity shared authentication secret 均保留既有值；真实 `lsp_svc_* -> Core -> Identity introspection` gate 通过，因此本次未触发 shared-secret repair。

### Known limitations

- 通用 Execute Action Batch 尚未作为 production contract 提供。
- Federated Truth / Own-Mirror-Reference-Query 仍是后续专项，不属于当前 production capability。
- 通用 Information Provenance / External Reference / transformation lineage 尚未提供平台级 contract。
- n8n / HomeMew / ALOHA 的适配与发布是 downstream lifecycle，不由本次平台 Production workflow 自动完成。
- Console application 有独立 Production rollout；本 release 的 Core/Identity 成功不等价于新 Console application version 已 rollout。

### Human-readable impact

- Consumer 可以先配置“目标 Space + Record Type”，即使 Agent 当前还没有这个 Space 的 Direct Data Grant；配置动作本身不会越权。
- Agent 运行时有 Direct Grant 就直接执行；需要代表 User 时仍通过 Authorization Request / Confirm / `dlg_*` 获取受限 Authority；没有任何有效 Authority 时继续 fail closed。
- n8n 等 adapter 可以把 Space 选择器作为便利功能、允许直接填写 `spc_*`，同时通过新的静态 Model Semantic Discovery 获取 Record Type schema，而不再把编辑器配置能力错误地绑定到当前 Space 数据权限。

> 注：`docs/production` 在 #37 成功后补齐到当前 exact-candidate 基线。Identity `0.11.0` / schema `11` 是 #37 production verifier 已确认的当前状态；本条不反向推断此前未记录 release 的首次上线时点。

---

## 2026-10-08 — Agent Credential / Authorization Request、Person Directory、Non-atomic Bulk 与 Creation Draft retirement

### Release metadata

- SHA: `cc60fa13071b72b2f4d75db43999be38648cacd6`
- Production workflow: **Deploy LifeSpace platform production #34** / run `37651204090` — ✅ success
- Core: Kernel `0.48.0` / schema `53`
- Identity: contract `0.10.0` / schema `9`
- Active Model Contract: `mct_bc784389d406c580cbaf1a9cafaa48a155732771e1b24f058fcb884bffcb2345`
- Active models: Task v8 / Wish v9 / Day Record v5 / Event v6 / Person Group v1
- Exact-candidate APAC performance gate + Platform Golden Flow: ✅ passed before production mutation
- Production HTTP convergence, Cloudflare isolation/bindings, canonical `lsp_svc_*` service authentication and active Model Contract verification: ✅ passed

### Added / production-confirmed

- First-class Agent API Credential：canonical `lsp_agt_*`，绑定 Application + Agent，可撤销；持有 credential 本身不授予 Space / Model / User Authority。
- Authorization Request protocol：Agent/Application 可提交待确认授权请求；用户 Confirm 后产生 Delegation，deny/cancel/pending 均不产生代表 Authority。
- Exact-candidate Platform Golden Flow 已验证 `Agent Credential -> Authorization Request -> Confirm -> Delegation -> governed mutation`。
- First-class Person Directory CRUD/list/search：Space Person (`per_*`) 继续是 Kernel business-policy context，而不是 Authority-bearing identity。
- Person alternate names / aliases：primary display name 与 alternate names 可用于人物检索。
- Person Group v1：作为普通 metadata-driven model 进入 active Model Contract，用于人物分组/圈子等领域关系，不把 Person Group 硬编码进 Kernel。
- Non-atomic Runtime Bulk：`POST /api/v1/spaces/{spaceId}/models/bulk`，bounded mixed create/update/delete；每项独立 success/failure，允许部分成功，同时保持 set-wise preparation 与 `blk_*` correlation。

### Changed

- Canonical Service API Token 前缀统一为 `lsp_svc_*`；legacy `lsp_pat_*` 只保留运行时/迁移兼容。Consumer-facing OpenAPI/contract metadata 已由 CI guard 防止回退。
- Core 从 Kernel `0.43.0` / schema `48` 升至 `0.48.0` / schema `53`，Production 应用 migrations `0049_authorization_requests.sql`、`0050_non_atomic_bulk.sql`、`0051_space_person_names.sql`、`0052_person_group_model.sql`、`0053_remove_creation_draft_jobs.sql`。
- Identity 从 contract `0.8.0` / schema `8` 升至 `0.10.0` / schema `9`，Production 应用 `0009_agent_api_credentials.sql`。
- Production promotion 的 APAC prerequisite 不再只做版本/性能检查：同一 exact candidate 会重新执行 Platform Golden Flow，避免 alternate staging path 绕过 Agent Credential / Authorization Request / Person / Bulk 治理闭环。
- Active Model Contract 从 4 个普通模型扩展为 5 个，新增 Person Group v1。

### Removed / retired

- Creation Draft 已退出当前 Production：当前 API / contracts / runtime / tests 不再提供该能力，schema 53 删除 `creation_draft_jobs` runtime table。
- 历史 `0009_creation_draft_jobs.sql`、`0015_registry_creation_drafts.sql` 等 migration 文件继续保留，原因是已执行 migration history 必须不可变；它们不是当前能力声明。

### Production incident / operational hardening

本 release 第一次 Production 尝试在最终 Model Admin service-auth gate 暴露了历史 Core↔Identity `CORE_IDENTITY_SHARED_SECRET` 值漂移：Cloudflare secret API 只能证明两端**存在同名 secret**，不能证明 write-only secret 的值相同。

PR #329 因此增加显式、default-off 的 recovery control：只有 operator 明确请求时才重新生成并同步两端 runtime shared secret；普通 release 不自动轮换，bootstrap secret 也不复用为 runtime authentication secret。成功 run #34 执行一次 repair 后，真实 `lsp_svc_* -> Core -> Identity introspection` 与 Model Contract gate 通过。

### Known limitations

- 通用 Execute Action Batch 尚未作为 production contract 提供。
- Federated Truth / Own-Mirror-Reference-Query 仍是后续专项，不属于当前 production capability。
- 通用 Information Provenance / External Reference / transformation lineage 尚未提供平台级 contract。
- n8n / HomeMew / ALOHA 的适配与发布是 downstream lifecycle，不由本次平台 Production workflow 自动完成。
- Console application 有独立 Production rollout；本 release 的 Core/Identity 成功不等价于新 Console application version 已 rollout。

### Human-readable impact

- Agent 现在可以只持有一个正式 `lsp_agt_*` credential，并通过标准 Authorization Request / Delegation 流程获得用户明确确认后的代表权限。
- “人物”成为可检索、支持多个称呼的 first-class Space Directory；人物分组则保持普通模型，可独立演进。
- Consumer 可以按业务需求选择 Atomic Batch（全部成功或回滚）或 Non-atomic Bulk（逐项独立结果、允许部分成功），不再把“性能批量”和“原子一致性”混为一件事。
- Creation Draft 不再是平台当前概念，减少了一套不再需要的 API/runtime/storage 基础设施。

---

## 2026-10-05 — Authority v3、First-class Batch 与首个 exact-SHA production baseline

这是 Production Documentation 机制建立后的第一条与成功 production workflow 精确绑定的 release 记录。

### Release metadata

- SHA: `0b28eeb202f0a5535a4b802f6d474f7289b2e382`
- Production workflow: **Deploy LifeSpace platform production #30** / run `37248751610` — ✅ success
- Core: Kernel `0.43.0` / schema `48`
- Identity: contract `0.8.0` / schema `8`
- Active Model Contract: `mct_90595ab8f69914ddf156ae699361204db0fba5fb95fcc93bed06881ef44efcab`
- Active models: Task v8 / Wish v9 / Day Record v5 / Event v6
- APAC performance gate: ✅ passed for the same exact candidate SHA before production mutation
- Production HTTP convergence, Cloudflare isolation/bindings and active Model Contract verification: ✅ passed

### Added / production-confirmed

- Authority v3 generalized entity capability：Identity-capable Entity 是否可作为 Principal / 接收 Delegation 由平台 capability 控制。
- Agent Principal / Actor 正式进入 production Authority 与 Change attribution 路径。
- Root / Child Delegation 与 bounded re-delegation chain。
- Single-use Delegation ancestor consumption：在真实 mutation commit 时原子消费 Authority chain。
- Atomic multi-Delegation issuance：`POST /api/v1/spaces/{spaceId}/delegations/batch`，bounded `1..20`，每项仍为独立 immutable single-scope `dlg_*`，整批全成功或零落地。
- First-class Runtime Batch：`POST /api/v1/spaces/{spaceId}/models/batch`，同一 Space 内跨普通 Model 的 atomic `create / update / delete`。
- Explicit `cgs_*` ChangeSet 作为 Runtime Batch 的 Governed Change 原子边界。
- Batch update/delete 支持服务端解析当前 version，同时保持同一 atomic ChangeSet。
- Integration/Eventing `change_set.committed` 聚合投递；每条 mutation 仍保留独立 Change / Domain Event evidence。
- Eventing current-authority revocation boundary：subscriber / Service 当前 Authority 失效后 fail closed。

### Changed

- Production Core 应用了 `0047_authority_v2_batch_changeset.sql` 与 `0048_authority_role_capability_redelegation.sql`。
- Kernel contract 升至 `0.43.0`；runtime `/api/v1/status`、OpenAPI `info.version` 与 `StatusResponse.contractVersion` 现在由 repository gate 强制一致。
- Identity contract 升至 `0.8.0`；本次无新的 Identity schema migration，schema 保持 `8`。
- Information Provenance 平台边界收敛为 **concept only**：不提供通用 Resource Provenance envelope / 独立存储 / lineage graph；可验证的 Change / Operation Attribution 继续作为当前平台 durable evidence。

### Known limitations

- 通用 Execute Action Batch 尚未作为 production contract 提供。
- Federated Truth / Own-Mirror-Reference-Query 仍是后续专项，不属于当前 production capability。
- 通用 Information Provenance / External Reference / transformation lineage 尚未提供平台级 contract。

### Human-readable impact

- Agent 可以在更清晰的 Principal / Actor / Delegation Authority 模型下执行，且 re-delegation 与 single-use Authority 有平台级约束，而不是由 Adapter 自行约定。
- 一个用户确认需要多个 scope 时，应用可以一次原子签发多条独立 Delegation，不会出现只成功一部分的 Authority 状态。
- ALOHA / HomeMew / n8n 等消费者可以使用同一 First-class Runtime Batch 一次性提交多个 create/update/delete，并获得平台级 atomicity、ChangeSet 与聚合 Eventing。
- Production 状态从本 release 开始有 exact SHA、contract/schema、active Model Contract 的可追溯基线。

---

## 2026-10-03 — Production documentation baseline established

这是 Production Documentation 机制的建立时间，不代表一次新的 production deployment。

- 新增 Production Capability Guide；
- 新增 Feature Matrix；
- 建立 release metadata / exact SHA 绑定规则；
- 建立“production workflow 成功后必须同步文档，才算发布完整收尾”的规则；
- 对无法从历史文档精确绑定到 production release SHA 的能力使用 `❓ Needs verification`，不进行猜测。

### Release metadata

- Production deployment SHA: **not backfilled**
- Reason: 在本机制建立前，仓库没有保存“最后一次成功 production deployment SHA → 人类可读 feature snapshot”的映射。
- Resolution: 首个 exact-SHA baseline 已由 **2026-10-05 release** 建立；本历史条目不反向猜测此前 production SHA。

---

## Entry template for future production releases

```md
## YYYY-MM-DD — <short release title>

### Release metadata
- SHA: `<exact production workflow candidate SHA>`
- Core contract/schema: ...
- Identity contract/schema: ...
- Active Model Contract: ...

### Added
- ...

### Changed
- ...

### Removed / deprecated
- ...

### Known limitations
- ...

### Human-readable impact
- 对普通用户 / consumer app / Agent / operator 有什么变化。
```
