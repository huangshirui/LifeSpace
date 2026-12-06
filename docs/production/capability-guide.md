# LifeSpace Production Capability Guide

> 目的：帮助人快速理解 **当前 production 真实具备的能力**。
>
> 本文不是 North Star、目标架构或开发进度说明。只有通过 production deployment 成功发布并验证的能力才可标记为 Production。

## Production baseline

- Release date: **2026-12-07 (UTC+8)**
- Deployed release SHA: `3afaaf8a3ab951a6ca2ac6c159fe0647656263a0`
- Production workflow: **[Platform #47673813976](https://github.com/huangshirui/LifeSpace/actions/runs/47673813976)** ✅ (attempt 2)
- Production Core: Kernel `0.62.0`, schema `95`; Identity contract `0.19.0`, schema `20`.
- Active Model Contract: `mct_c96c742843d47e6ce32a84ad4cf2a3ba081ab6260ec01fdcd7b501f20a3ff1f8` after independent TaskPlan v2 publication. Live Registry/contract readback confirms 25 published Native models (19 baseline + 6 independently registered models); Task v13 and TaskPlan v2 schema hashes match the accepted Staging definitions (TaskPlan v3 there).
- Independent releases: [Console #47136037867](https://github.com/huangshirui/LifeSpace/actions/runs/47136037867), `eed0b25`; [Account #47089939429](https://github.com/huangshirui/LifeSpace/actions/runs/47089939429), `eed0b25`; [private MCP Adapter #47677146581](https://github.com/huangshirui/lifespace-adapters/actions/runs/47677146581), `db85365`; [HomeMew Web #47677838999](https://github.com/huangshirui/HomeMew/actions/runs/47677838999); [ALOHA Health #47677868069](https://github.com/huangshirui/aloha/actions/runs/47677868069). Independent releases do not establish business E2E.
- Release confidence: exact [Staging #47665420629](https://github.com/huangshirui/LifeSpace/actions/runs/47665420629) and [Main Check #47665026801](https://github.com/huangshirui/LifeSpace/actions/runs/47665026801) passed; provenance, APAC, D1 recovery, migrations, HTTP/schema, isolation/bindings and Model Admin service authentication passed on Production attempt 2. Identity Smart Placement transient failure recovered (#662). Live Model Contract readback after TaskPlan publication and independent Adapter/application deployment verified. Production business-operation acceptance remains separate.
- Historical release and remaining consumer/security acceptance tracked in #499, #646, #652, #662, #670, #697 and #702.

> 本页与成功的 production workflow 精确绑定。main、PR 或 staging 中的能力不能自动视为 Production；已部署也不等于已完成所有真实业务场景验收。

### 2026-12-07 · Recurrence / Task 独立生命周期与 MCP 工具发现

- ✅ Production: #697/#698/#702/#703, migrations 93–95; optional immutable generationSource on generated Create Change (source model/record/version, occurrence and schedule revision, disclosed only with current source read/policy). Historical Changes are not backfilled.
- ✅ Production: independent Task expiresOn inclusive local date (nullable), indexed next-midnight expiry and platform-only governed transition to expired, independent of source/occurrence or enrollment authority. Expired tasks are not actionable; normal authorized Task edits may set/clear the deadline. Healthy scheduler lag may be up to 15 minutes; backlog can increase lag.
- ✅ Production: model-declared Recurrence target task and optional lead/expiry/accumulation role bindings. All source models default to 0 lead, null expiry, no accumulation. Calendar phase remains anchored; at most one future occurrence; no backfill before enrollment; bounded recovery. Completion-based generation uses actual completion or cancellation local date, never accumulates or sets recurrence-derived expiry. Cancellation ends only that Task, with successor for an active plan; pause/retire the plan first to prevent subsequent generation. skip-occurrence removed from current Task v13 public Actions. Historical records and previous definitions/Changes retained; no historical business-state rewrite. TaskPlan v2 independently published after platform rollout.
- ✅ Production: private MCP Adapter #84 separates full unfiltered authorized catalog response limit (2 MiB) from filtered/ordinary results (128 KiB); bounded UTF-8 streaming, existing operation count and authorization checks preserved. No new Core grant or schema. Exact Staging real OAuth Direct discovery, plan creation, cancellation successor, pause/no successor, retire and cleanup passed; Production Adapter deployment succeeded, real Production OAuth/Delegation acceptance remains independent.
- **Downstream evidence:** HomeMew Web and ALOHA Health independent Production deployment workflows succeeded. UI interactions, Mini Program and n8n saved workflows, single-environment Assistant Lite rollout, and Production business E2E are not established by these release records.

### 2026-12-03 · Content、entity_ref 查询及授权确认

- Independent rollout closeout (2026-12-03 UTC+8): Console #47136037867 deployed exact eed0b25; production Access boundary, existing credential checks, build/deploy and protected hostname verified. Private MCP Adapter #47135267959 deployed exact dbd63ad, projecting six optional Core-owned Content operations (#82) with exact delegated transport; prior catalogs without Content remain supported. The private deployment passed protocol/isolation and live Identity credential gates; public MCP Content discovery, explicit Server selection and real consumer read/write/denial acceptance remain independent. No new authority, public route or platform migration from these independent rollouts.
- ✅ Production: opt-in Native Model Content capability (#672/#677/#681) with parent-owned text/link/file entries, independent version and Change evidence, parent-bound File isolation, canonical JSON and indexed File links. Schema 92 (#683) removes the compatibility columns; canonical JSON and indexed File projection remain. Governed runtime type publication and retrieval remain separate.
- ✅ Production: #674 indexed filterable entity_ref contains for complete Person/Record identity; baseline Task subject is filterable (Task v11). Does not allow partial model-kind queries or grant target access.
- ✅ Production: exact approved operation preview supports action operation identifiers and trusted display metadata in the delegation confirmation flow; #687/#690/#693 deployed in Account #47089939429: standalone approval, direct duration radios, state-specific Tab title, read/write/delete labels, result card with cancelable 5-second close attempt on fresh approval/denial. Browser refusal leaves manual fallback; historical/error pages do not auto-close. Trusted Return URL #691 and MCP completion notification (Adapter #83) are not deployed.
- Verification: exact platform and Account release workflows succeeded; Owner confirmed actual Production authorization; separate manual coverage of all browser/security cases, Content writes, encryption and downstream consumer acceptance is not inferred. No automatic application rollout or new grants.

### 2026-11-29 · OAuth MCP Native Batch / 批量写入（#665）

- ✅ Production deployment: Core canonical OAuth operation projection v0.8 and private Adapter expose model-specific `batch_create`, `batch_update`, `batch_delete` for eligible Native models, 1–20 homogeneous items per call. Reuses Core `/models/batch`; default atomic consistency and ChangeSet; `atomicConsistency=false` preserves independent Bulk results. No new write engine, per-item Adapter HTTP loop, schema migration or new grant.
- Exact model/operation, Space, OAuth scope (read + write), current server config and policy apply; Agent Direct and represented User remain separate. Represented execution uses the matching base create/update/delete Delegation; multi-item requires repeatable authority, including ancestor constraints. No mixed-model/operation, semantic-relation, External/Person or trusted bearer batch exposure in this OAuth release.
- Staging evidence: after refreshing client discovery, six Activity/Anniversary tools appeared; synthetic Activity 20/20 create, update and delete, stale-version atomic rejection and unchanged first record, non-atomic partial success, Agent attribution and empty query after cleanup. 2026-11-30 Owner confirmed Production acceptance. This records owner signoff, not independent evidence of every represented-user negative-path scenario; detailed OAuth/Delegation security acceptance remains tracked in #499.

### 2026-11-29 · 客户端字段加密 / Client-side field encryption (#663, #664, #666)

- ✅ Production：Native Model Definition 可声明 `encrypted: true`，限 `string`、`text`、`file`、`file_list`；现有字段不得在明文/密文间切换，现有模型和既有数据不自动迁移。External 和 `file_ref_list` 不支持。Core 0.59.0/schema86；Model Control Plane 0.2.0。
- ✅ Production：源 Space 密钥封套管理（migration 85）；Owner 在 Account → 我的空间 → 设置 → 数据加密初始化或修改密码。AES-256-GCM、Argon2id 本地派生（64 MiB/3/1）；服务端只保留封套和密文，不保存密码或明文密钥。密码遗失不可找回；修改密码仅重新包装同一 DEK，不撤回已复制密钥或密文。现有 Scope、Space/Grant 和当前 Model 权限继续约束密文访问。
- ✅ Production：加密文本 CRUD / Batch / Bulk、typed storage/history；Native File（migration 86）须显式确认 lsf1，客户端加密后二进制上传，服务端流式处理，原始大小上限 100 MiB，密文额外 36 bytes。文件名/MIME/原始大小/ID 等元数据仍可见；禁止加密文件作为公开图标。不支持密文字段搜索、过滤、排序、聚合或服务端解密。
- ✅ Production：Account BFF 0.9.0 与同源 browser Crypto SDK/KDF Worker 已部署，应用自己负责本地解锁、锁定、会话及明文使用。Core generic operation projection 保留加密标记及显式 opt-in；没有向 MCP/Agent 增加解密权限。
- **验收边界**：同 SHA 的 Platform/Account Staging 和 Production workflow 均成功；APAC、HTTP、Cloudflare 隔离/绑定、service authentication、active Model Contract 全部通过。19 个现有模型和 active contract ID 未变；`publishedSemanticModels: []`。真实浏览器密码设置/修改、加密文本/文件远程往返、MCP 专项及目标设备 100 MiB 能力未独立验收。该平台发布不证明 ALOHA/HomeMew 接入；n8n #118 已合并但 npm 未发布。没有新 Console 或 private MCP Adapter rollout。Identity Smart Placement 短暂失败后重跑通过，#662 的重复故障治理另行跟踪。

### 2026-11-27 · 历史生产能力与已知限制

- **Person Directory governance (#660/#661)**：Console Space → Data Grants 可创建、展示、编辑及撤销独立 Person Directory Grant（`person_directory`，`resourceId=null`，仅 `read/write`）；Platform Admin 0.12.0，沿用同一 Core 权威存储、双重管理员证明及审计；不增加 Membership、整 Space 或普通模型权限。Stable Space `/grants` 不变，无迁移。 Owner 已确认 Staging 验收；真实 Production 浏览器 Grant 操作未独立复验。
- **发布验证 (#662)**：首次 production 在 Identity Smart Placement 暂态分析状态失败；后续 Cloudflare 分析恢复 SUCCESS，重跑完整验证成功。Core 0.58.0/schema84、Identity 0.19.0/schema20 与 active Model Contract 不变；无需配置变更。
- **2026-11-25 后续维护 (#656)**：Identity CIMD 请求标识真实 User-Agent，已由 [Production #45581359030](https://github.com/huangshirui/LifeSpace/actions/runs/45581359030) 发布；无能力层、Schema 或 Authority 变化，未证明解决 #580 上游 403。

### 2026-11-25 · 已部署能力与已知限制

- **已授权操作输入契约 (#646)**：具备精确批准的操作 selector 时可按需读取 Core 权威输入 Schema；Adapter 投影为 `lifespace.describe_user_delegation`。不读取记录、不消费单次委托、不新增 Grant，不使 generic invoke 获得权限。普通 Native PATCH 必需的 version 可被发现，缺失/无效 version 有有限的字段级错误信息。
- **组合 OAuth User Delegation (#651)**：单次操作或 2–64 个不同精确操作，最多 8 个模型；Account 一次确认、各项独立 selector 与撤销，集合式 SQL 原子签发。通用 `/delegations/batch` 的 1..20 限制不变。Schema 83 已成功迁移；真实大组合签发、旧委托复用及 D1 消耗仍待专项实测。
- **Semantic Relation (#652)**：Schema 84 的独立端点授权证据、单次消费及 standalone create/get/query/delete 已部署；源关系操作独立授权，目标使用同一当前 OAuth 上下文的独立 get selector。Core 重新核对双方 Authority、Policy、声明的谓词与实际端点；pair query 需明确两端 record refs；关系删除不删除记录。普通 update 不自动授予关系操作。Console/Account/Adapter 对应版本均已部署；每个 Server 仍需显式开放操作并完成相应审批。direct OAuth relation 执行和双 selector Batch 不在此发布范围。
- **从上次文档基线至当前已部署快照**：Schema 80 User-only Space × User × Model Access Ceiling V1（None/Read/Write/Manage 或 inherit，仅收窄正向授权，Owner 豁免；Native/External 共用业务模型键）、81 文件清理索引、82 webhook endpoint 历史索引、Identity schema 20 OAuth client-reference 索引已包含在当前迁移链。当前 Authority eligibility 由 Core 提供；已部署的显式文件/关系/CRUD 委托能力以当前模型、Scope、Server、Provider 和批准契约为准。此处按本次已验证快照补齐此前文档滞后，不推断各中间发布日期或业务验收结果。
- **未独立验证**：新三项能力真实 Production OAuth Agent E2E、现有长期 selector 跨发布继续使用、64 项上限与实测 D1 预算、跨授权拒绝、External 端点边界、健康等实际关系写回。历史发布时 #646/#651/#652 保持开放；现 #651 已关闭；#580 间歇上游 CIMD 403 未由本次修复证明解决。未发布 ALOHA、HomeMew、n8n nodes。

### 2026-11-23 · MCP / File authority boundary and maintenance

- Core/Console deployment [#45189083089](https://github.com/huangshirui/LifeSpace/actions/runs/45189083089) / [#45194627648](https://github.com/huangshirui/LifeSpace/actions/runs/45194627648) at `8014a66530957e1e9b7eb7cde35cf3d6efcc25f6`, Core 0.58.0/schema82, Identity 0.19.0/schema20, 19 baseline models. Model-bound native File read/upload, supported External File transfer, protocol-neutral authority eligibility and removal of MCP enrollment as an authority prerequisite; exact operation and current permission checks remain. Independent Account/Adapter rollout and actual File E2E are not established by this platform run.
- Owner-only paired Resource Secret recovery [#45179161684](https://github.com/huangshirui/LifeSpace/actions/runs/45179161684) succeeded; no credential material is included here.

### 2026-11-18 · 历史生产能力与已知限制

- [Production #44244215052](https://github.com/huangshirui/LifeSpace/actions/runs/44244215052), exact SHA `fce1d434a1f3ed620e69158b1c434e4aeb5ba190`; [Staging #44242292198](https://github.com/huangshirui/LifeSpace/actions/runs/44242292198) successful. Core Kernel 0.55.0/schema82, Identity 0.19.0/schema20; 19 ordinary models and active Model Contract unchanged.
- Previous [Production #44015053875](https://github.com/huangshirui/LifeSpace/actions/runs/44015053875) (`5da9a06a9c54b15985c6a7007c7e10ac71ec00b4`) first deployed Core 0.55.0/schema81, Identity 0.19.0/schema19, including V1 member Model Access Ceiling (#590), Native relation-query read amplification repair (#591), independent scheduled cadence/pending indexes (#594), co-batched Discovery authority/catalog (#589). Console and Account independently deployed that same SHA; Account duplicate External Connection card repair (#596). No downstream consumer rollout inferred.
- Model Access Ceiling V1 is a current-state Space × User × Model restriction on the verified root, including Native and External; no row inherits existing positive access. None/read/write/manage can only narrow Membership/Data Grant. Owner exempt, ordinary governance requires existing eligible Owner/Admin; direct non-User roots, Person Directory, Kernel Space governance and per-record/field ACL remain out of scope. Existing governance administrators are trusted, not privacy-sandboxed. Staging tested direct/represented, discovery/history, owner/service and revoke/restore boundaries; production deployment does not imply a live user-specific mutation test.
- #599 bounded Delegation-chain query, #600 endpoint-scoped Webhook history index (schema82), #601 OAuth Client child-reference indexes (Identity schema20) deployed; no authority or public model semantic changes. Savings require separate live workload measurement. No claim of eliminating D1 quota risk.
- #543/#623/#625 Core staging and production both target Singapore (`aws:ap-southeast-1`), Identity both Smart; D1/R2 unchanged. Exact candidate production APAC gate passed directly (356 User + 282 Service + 324 Member observations, all completed, no failures; 324/324 paired Ceiling telemetry; no confirmation needed), actual production placement verified. This is staging APAC acceptance before production mutation, not Shanghai user latency. Absolute P50/P90 unchanged; attributable relative gate plus SQL/statement checks; no sample trimming. Transport interruptions (#615/#617), D1 throttling (#613), historical-event subscription policy (#618), Shanghai network diagnosis and Identity placement are follow-up, not current release blockers.
- Account complete Space-management code #607 exists in the candidate repository but has not been independently released by this platform workflow; at this historical release the verified Account deployment was `5da9a06a9c54b15985c6a7007c7e10ac71ec00b4`. Real OAuth/MCP write/Delegation negative acceptance (#499) and intermittent CIMD upstream 403 (#580) remain independent. No new production UI acceptance claimed.

### 2026-11-14 · 历史生产能力与已知限制

- Activity v3: explicit `planned/active/completed/cancelled` lifecycle, default active, guarded start/complete/cancel/reopen/reset actions; dates and relationships unchanged. Legacy records backfilled active provisionally; not historical completion evidence.
- CIMD: cache only validated explicitly public metadata during HTTP freshness (maximum five minutes); local client/policy and authority checked live; response cookies not retained. DCR/static approval rechecks active registration and exact callback. Cold-cache ChatGPT metadata requests still returned 403 in real production; #580 remains open. No stale fallback.
- Private MCP Resource Secret: owner recovery [#43602173685](https://github.com/huangshirui/LifeSpace/actions/runs/43602173685) synchronized only Adapter secret, verified actual synthetic invalid-token rejection and positive real user read calls after two CIMD connections; #585 closed.
- Core/Account Person consent preview: current Person/whole-Space Grant, configured Server operations and requested Scope; ordinary model Grant does not grant Person. Both code deployments verified; owner confirmed Person preview and real Person query returned nonempty results; #581 closed.

## 1. LifeSpace 是什么

LifeSpace 是 Shared Reality 与 Governed Change 的平台基座。它负责统一 Identity、Space 与数据授权、Person Directory、通用模型运行时、Authority / Delegation、Change、契约、事件集成以及平台级部署配置；ALOHA、HomeMew、n8n 等是其消费者或适配层，而不是平台边界本身。

理解 production 时建议按下面顺序：

1. 先看本页了解“线上能做什么”；
2. 再看 [`feature-matrix.md`](./feature-matrix.md) 快速检索单项能力；
3. 需要设计原因时再进入 `north-star.md`、`architecture.md`、`permissions.md`、`agent-ready.md`、`person-directory.md` 等规范文档；
4. 需要接口细节时查看对应 OpenAPI / Model Contract。

## 2. 当前核心能力

### 2.1 Identity / 身份与 Credential

Production 已形成独立 Identity 服务，并与 Core 分离部署。当前支持 LifeSpace 全局用户身份、应用后端身份交换、Service / machine credential、Agent identity / Agent credential，以及 Cloudflare Access 场景的平台 Web 身份映射。

关键理解：

- LifeSpace User 是跨应用的全局身份，不是某个应用自己的账号。
- 外部应用身份（例如微信 `openid`）由应用/BFF 映射，不直接成为 LifeSpace 身份。
- `lsa_*` 用于可信 Application backend 与 Identity。
- `lsp_svc_*` 是 canonical Service API Token；legacy `lsp_pat_*` 只保留运行时/迁移兼容，不再是消费者应采用的 canonical 前缀。
- `lsp_agt_*` 是 revocable Agent API Credential，绑定 Application + Agent；持有 credential 本身不会获得 Space / Model / User Authority。
- Agent 是正式 Identity-capable Entity，可作为 Principal / Actor 参与 Authority 与 Change attribution，但实际能力仍受当前 Authority、Application exposure 与 Delegation 约束。

### 2.2 Space / Grant / Authorization / Delegation

Space 是普通业务数据的所有权与默认授权边界。Production 已支持：

- Space Membership；
- Data Grant；
- Application × Model Access；
- credential scope 与模型 capability / policy 共同参与 effective authorization；
- Core 作为最终授权判断边界，而不是依赖 UI/BFF 隐藏按钮；
- Principal 与 Actor 分离的执行上下文与 Change attribution；
- Entity capability 驱动的 Principal / Delegation eligibility；
- Root / Child Delegation、bounded re-delegation、single-use ancestor consumption；
- `POST /api/v1/spaces/{spaceId}/delegations/batch` 原子签发 `1..20` 个独立 single-scope Delegation。

Authorization Request 是标准授权协议入口：Agent/Application 可提出待确认的授权请求，用户确认后产生明确 Delegation；拒绝、取消或未确认的 request 不产生业务 Authority。Production promotion 的 exact-candidate Golden Flow 已真实验证 `Agent Credential -> Authorization Request -> Confirm -> Delegation -> governed mutation`。

跨 Space 的共享不会改变原始记录所有权，也不应生成第二份权威副本。

### 2.3 Person Directory / 人物目录

Space Person (`per_*`) 是 Kernel 的 first-class Person Directory 能力，不是普通 metadata model，也不是 Authority-bearing identity。

Production 当前支持：

- Person create / read / update / delete；
- bounded list / search；
- primary display name；
- alternate names / aliases，并参与人物检索；
- Relation Target Lookup / Reference Resolution 使用同一 Space Person 语义；
- Person 作为模型 Policy / relation 的业务上下文，但 Membership / Grant / Delegation Authority 仍以 User / Principal 等身份体系为准。
- **Person Directory 独立授权（Kernel 0.54.0）**：在现有 `data_grants` 权威存储中增加 `resourceType=person_directory`、`resourceId=null` 的只读（`read`）/读写（`write`）目标；通过 Candidate `/api/v1/spaces/{spaceId}/person-directory/grants`（GET/POST）和 `/{grantId}`（PATCH/DELETE）管理。Service/Agent 经相应凭证 Scope、当前独立 Grant、必要的 Delegation 访问 `/people`，不需整 Space Grant，也不要求普通模型的 Application × Model Access。它**不**创建 `usr_*`、Identity 身份或 Membership，不开放其他普通模型与 Space 管理；已关联 User 的 Person 修改仍沿用原有目标校验。旧 Stable `/grants` 仍只对外展示 Space/Model 资源类型。

### 2.4 Generic Model Runtime / 通用模型运行时

普通业务模型采用 metadata-driven Runtime，而不是每个模型手写一套路由、service 和表。Production 已具备：

- Model Definition / Registry；
- immutable Model Contract revision；
- Generic CRUD；
- Canonical Query；
- optimistic concurrency / version 约束；
- 模型级 Capability / Action；
- typed persistence 与 runtime descriptor；
- Application × Model Access 与模型 Policy；
- Relation Target Lookup / Reference Resolution；
- configuration-time Model Semantic Discovery：`GET /api/v1/me/_discovery/models` 与 `GET /api/v1/me/_discovery/models/{modelKey}`，用于消费者在配置阶段获取当前 Application 可配置的静态模型语义；该能力与具体 Space 的 Membership / Data Grant / Delegation 分离，不授予任何 Space 数据 Authority。

当前 active Model Contract 激活 **25 个**普通模型：19 个 baseline（10 个基础、2 个足球、7 个 Health）及 6 个独立注册模型，完整版本见 Production baseline 和 Feature Matrix。`person_group` 仍与 Kernel Person Directory 严格分离。模型发布是 LifeSpace 平台事实，不自动授予 HomeMew 等 Application 的 Model Access，也不代表消费者 UI 已上线。

### 2.5 Query / 时间语义

Production 查询能力由统一 Query Contract 与模型语义驱动，包括：

- Canonical Query；
- Space 内查询；
- `/api/v1/me/...` 跨 Space aggregate；
- typed comparison / sorting；
- Calendar / TemporalRange / date / instant 语义由模型定义及 Capability 决定。

### 2.6 Write / Atomic Batch / Non-atomic Bulk / Change

普通模型 create / update / delete 均执行当前授权、模型约束、乐观并发与 Governed Change。

**Atomic Batch**：

- `POST /api/v1/spaces/{spaceId}/models/batch`；
- bounded `1..20`，同一 Space 内可跨普通 Model；
- 支持 atomic `create / update / delete`；
- 一个显式 `cgs_*` ChangeSet 作为原子边界，整批全成功或整批回滚；
- update / delete 可省略 caller-known version，由 Core 从当前 snapshot 解析，同时仍进行并发保护；
- Authority / target preparation 走 set-wise bounded I/O，不实现为逐 item HTTP waterfall。

**Non-atomic Bulk**：

- `POST /api/v1/spaces/{spaceId}/models/bulk`；
- bounded mixed `create / update / delete`；
- 每个 item 独立 success / failure，可部分成功；
- common path 使用 set-wise authority / target / relation preparation，而不是把 Bulk 简化成客户端 N 次单条调用；
- 成功 item 产生各自 Governed Change，失败 item 不产生 Change；同一请求保留 `blk_*` correlation。

**当前限制**：通用 Execute Action Batch 尚未作为 production contract 提供；客户端可循环调用 Action 不等于平台提供了 Action Batch。

### 2.7 Eventing / Integration

Core 提供独立 Integration / Eventing contract。Production 包括：

- Domain Event；
- Outbox / Queue；
- Subscription / Webhook delivery；
- HMAC signing；
- atomic ChangeSet 的 `change_set.committed` 聚合投递；
- Service / Principal current-authority revocation boundary。

独立 Non-atomic Bulk 的成功 mutation 保留逐 Change / Event evidence；它不被伪装成一个 atomic ChangeSet。

### 2.8 Agent-ready execution

当前生产 Agent 路径已经形成完整闭环：

```text
lsp_agt_* Agent API Credential
  -> verified Application + Agent identity
  -> configuration-time model semantics（不等于 Space Authority）
  -> Authorization Request（需要用户代表权限时）
  -> Confirm / Delegation
  -> current Effective Authority
  -> Generic Runtime / Person / Bulk 等平台能力
  -> Governed Change attribution
```

Credential 负责认证“谁在调用”，configuration-time discovery 负责说明“可配置哪些模型及其静态语义”，Delegation 负责表达“该 Actor 可以代表谁做什么”；三者不能互相替代。配置某个 Space / Model 目标本身不会产生对应数据 Authority，运行时仍必须通过 Direct Authority 或有效 Delegation。

### 2.9 Operation Attribution 与 Provenance 边界

Production 保留 Change / Operation Attribution 作为平台可验证证据：Application、Principal、Actor、Delegation、ChangeSet/Bulk correlation、operation/version/changed fields/occurredAt 用于回答“谁在什么 Authority 下做了什么变更”。

Information Provenance 当前仍是 **concept only**：Production 不提供通用 Resource Provenance envelope、独立 Provenance storage、External Reference 或 lineage graph。业务模型确有“来源报告 / 上游记录”等领域事实时，应使用普通字段 / Relation 表达。

### 2.10 Platform Console / Control Plane

LifeSpace Console 是平台自身的管理界面，不是普通消费者应用。平台控制面与普通业务权限分离，Production contract 体系包括：

- Identity Platform Admin；
- Core Platform Admin；
- Model Control Plane；
- 普通 Kernel / Integration API。

交互式平台管理使用 human actor proof + server-side executor credential，而不是把平台管理员伪装成所有 Space 的成员。本次 **Core/Identity Platform Production release 不等价于 Console application rollout**；Console 有独立 production deployment workflow。

### 2.11 历史发布能力（2026-10-22，Release #42）

以下为 Release #42 已验证的 **Core/Identity 平台能力**，下游应用仍需单独授权、适配与发布：

- **Goal v2**：明确 `active / paused / achieved / abandoned` 生命周期，通过模型 Action 转换；不是仅在 UI 中修改一个显示状态。
- **Habit v2**：使用不可变的 `subjectPersonId` 表达单一归属人；有权限的家庭成员可以帮他人创建 Habit，但后续变更、状态转换与 Check-in 由对应归属人经 Core 当前 Authority 校验执行。状态 `active / paused / ended`，只有 active 可打卡。
- **Activity v1 / Anniversary v1 / Person Profile v1**：通过标准普通模型 Registry/Runtime 发布；`Activity` 适用于跨 Event / Task 等记录的业务容器；Anniversary 是独立普通模型，是否合并展示在日历由消费者负责。
- **Task v9 / Day Record v6**：当时 active Model Contract 已升级；与 Event v6、Wish v9、Person Group v1 一并在生产合同中验证。
- **External Provider（Notion）**：生产独立的私有 Adapter Worker、Service Binding、shared-secret、Core cursor secret 与加密 Connection Vault 部署与路由验证通过。真实生产 Connection 配置、数据授权和业务场景需单独验收；不能从基础设施成功推断所有 Provider 业务读写已实测。
- **Record 图标／语义关联／周期及计划机制**：这些能力的可用边界以当前 Kernel/OpenAPI、已发布模型 Definition 及对应权限为准；不将 HomeMew 的日历、足球统计或图标选择器 UI 作为本次平台发布的组成部分。
- **APAC release gate**：仍维持原有 P50/P90 限制；对生产候选使用每场景 45 次计时采样以降低小样本百分位不稳定性，且不隐去慢请求。它是发布测量改进，不代表实际请求延迟被代码优化。

### 2.12 2026-10-27 验证的更新：ReferenceLabel、Record Icon、模型目录

- **模型引用显示名称 / canonical `referenceLabel`**：schema 75 为 Task (`name`)、Wish (`title`)、Day Record (`name`) 和 Event (`summary`) 发布统一显示名称定义。消费者调用标准 Reference Resolution，不应再自行推断关联记录的字段；只对已声明的模型保证对应语义。
- **Record Icon 图片关联可靠性**：schema 76 修复普通 Record 更新误删 `__record_icon` File link 的问题，并对满足同 Space、文件就绪、上传会话可核对且无冲突条件的历史丢失关联进行有限恢复。Production D1 实查为 2 条图片 Icon，2 条均已有关联，两个对应 R2 对象存在，包含 HomeMew 的「明强」球队 Logo。尚未实测浏览器端通过 HomeMew 认证后的图片 HTTP 响应。
- **2026-10-27 历史 12 个普通模型的发布状态**：当时的 Model Contract 中包含 `football_match` 与 `football_performance` v1；Model Registry/Contract 的已发布事实不代表消费者 UI、授权配置或足球统计功能都已在本次 Core/Identity 生产工作流回归。
- **部署与权限边界不变**：这两项是平台 Semantics/Context Projection 和 File projection 修复，不改变 Space/Grant/Principal Authority，也不代表 HomeMew Web/小程序已重新部署。

### 2.13 2026-10-28 验证的更新：Identity Bootstrap 与 Production 发布边界

- **普通 Identity Application API 与 Bootstrap 分离**：Identity `0.17.0` 将 Bootstrap 管理路径从普通 Application OpenAPI 的契约集合迁入既有 Platform Admin companion OpenAPI。服务端原有首次初始化和显式恢复入口仍保留，并不代表 API 运行时删除。
- **常规生产发布不再修改 Bootstrap 根信任**：正常 workflow 默认只验证已有 `BOOTSTRAP_SECRET` 名称并保留值；如需要首次 Seed/紧急恢复，须明确选择默认关闭的恢复选项。本次发布未进行恢复/轮换；RS256 与 Core↔Identity Shared Secret 也维持原值。
- **模型发布验证继续真实运行**：Production 发布复用独立的、已由现有 Identity Service Principal 机制签发的 `models:manage` `lsp_svc_*`；真实 Core↔Identity 服务认证与 Active Model Contract 检查成功。不再为每次部署创建 Bootstrap 临时 Application 或直接删除生产 Identity D1 测试行。
- **发布证据**：[2026-10-28 Production #40628917903](https://github.com/huangshirui/LifeSpace/actions/runs/40628917903) 全部 Job Success，严格 APAC 性能门禁通过；Active `mct_*` 保持前版 12 个模型。**不代表** Console 前端已独立发布，也不证明首次安装与 Break-glass 故障恢复场景在生产环境执行过。

### 2.14 2026-10-28 验证的更新：Person Directory 独立 Grant（Production #40716878438）

- **正式发布**：Kernel `0.54.0` 支持 Kernel 人员目录与 User 身份分离的专用只读/读写 Data Grant；仍复用现有 Grant 存储、过期与撤销规则。独立 Candidate 管理 API 避免扩大旧 Stable `/grants` 的返回枚举。
- **范围隔离**：不会创建 User/登录身份、授权其他普通模型或授予 Space 管理权限。Service/Agent 仍必须具备 `resources:read/write` Scope 与有效授权；代表执行时仍检查原有 Space-target Delegation。
- **发布验收**：[Staging #40712010968](https://github.com/huangshirui/LifeSpace/actions/runs/40712010968) 与 [Production #40716878438](https://github.com/huangshirui/LifeSpace/actions/runs/40716878438) 均 Success；Production 完成 APAC 代表场景性能门禁、数据库/HTTP 收敛、Cloudflare 隔离、Service Credential 和 Active Model Contract 校验。普通模型、Schema `76`、Identity `0.17.0` / `14` 不变。
- **验证局限**：平台验证不等于 HomeMew Web Production UI 已发布，也不代表在真实生产 Service/Agent 上完成独立 Person Grant 的 CRUD/撤销端到端业务操作；消费者需独立发布和验收。

### 2.15 2026-11-13 验证的更新：OAuth / MCP、账户中心与文件性能

- **MCP Server 治理（已部署）**：Core schema 77–78，当前可编辑的 Server 配置与启用状态、内部乐观版本及平台管理审计；配置选定模型操作，不直接授予 Space / Grant 或用户权限。Core 拥有通用 Operation Projection 和当前 Authority，MCP Adapter 负责协议。
- **OAuth / Delegation（已部署，真实 Production E2E 待验收）**：Identity 0.19.0 支持 OAuth 授权码 / PKCE、refresh / revoke、Resource 绑定及现有 Scope 约束；CIMD/DCR 准入由 Identity 当前策略及 Console 管理。独立 Account 审批支持一次、限时、长期至撤销的 Delegation；当前授权、选定 Resource/Space/Agent/操作与 Principal/Actor 约束不变。External 单次写入的跨系统原子性限制仍保留。是否允许某客户端注册或某 Server 执行操作由当前配置决定，部署不自动授予权限。
- **性能（已部署）**：Identity 当前 OAuth 状态单次查询、可选同快照执行上下文；Adapter 复用该上下文，Core 独立实时校验。Native File 临时对象同快照 GET 校验、正式 PUT→HEAD→D1 发布、发布后异步清理及 scheduled fallback 保留；无新的授权缓存或放宽校验。
- **Account / Console / Adapter（独立部署）**：见本页 Production baseline。Account UI/BFF 资料与安全、空间、连接与授权入口已随代码部署；完整用户自助管理与用户级审计仍有后续项。生产登录、授权、真实写入与撤销需独立验收，不能由部署成功推断。
- **普通模型**：7 个 Health v1 模型已由 Production active Model Contract 校验（见 Feature Matrix），不自动授予 ALOHA Model Access 或证明 Health UI/Agent 已验收。
- **真实性能证据边界**：[Staging File #43357543732](https://github.com/huangshirui/LifeSpace/actions/runs/43357543732) 60/60 合成文件生命周期与 SHA-256 验证，100 KiB/1/5/10 MiB 的保存 P50/P90 分别 944/1354、1030/1477、1494/2135、2416/3827 ms。不是 Production 实测或同条件 Health UI 前后对比。#452 继续跟踪 R2 转存及真实 UI 复测，#543 继续跟踪 APAC 历史长尾。

### 2.16 2026-11-14 安全维护与 Console UX / Security and UX

- **安全维护：** #567 升级构建/测试工具链（Wrangler 4.161.0、Vite 8.3.8、Vitest 4.1.12），#575/#576 收敛运维日志、Secret masking、探针异常输出与 URL 精确校验。依赖审计为零；仓库 Owner 确认 Dependabot 和 Code scanning 均无开放告警，main CI 与 CodeQL [#43449474278](https://github.com/huangshirui/LifeSpace/actions/runs/43449474278) 通过。这不是所有潜在安全漏洞均已排除的声明。
- **Console 体验：** #564/#570/#571/#573/#574 提供可搜索 Grant 授权对象、独立编辑对话框、Application/凭据/External Data 编辑分离、MCP/OAuth 只读详情与显式编辑；原有权限及 API 保持不变。Console 独立发布成功，实际浏览器操作仍需用户验收；本次未启用可选 Staging 控制面写操作验收。

## 3. API / Contract surfaces

当前 Production 契约分为：

- Identity application/user/service/agent API；
- Identity Platform Admin API；
- Core Kernel API；
- Core Integration / Eventing API；
- Core Model Control Plane API；
- Core Platform Admin API；
- ordinary models 的 immutable Model Contract revision。

消费者应依赖明确兼容版本，而不是默认追踪“最新”。

## 4. Production deployment guarantees

`Deploy LifeSpace platform production` 对 exact candidate SHA 执行：

1. main / release intent 校验；
2. exact candidate 的 staging identity / schema / Model Contract 对齐；
3. APAC performance gate，并重新执行 staging Platform Golden Flow；
4. production Core migration + deploy；
5. production Identity migration + deploy；
6. production HTTP convergence；
7. Cloudflare isolation / bindings verification；
8. canonical `lsp_svc_*` service authentication + active Model Contract verification。

历史发布记录：2026-11-14 (UTC+8) [Production #43605536269](https://github.com/huangshirui/LifeSpace/actions/runs/43605536269) exact candidate `95c3fb5d4d40a88cf68f9e32a65aedb9c4dfa159` completed all three jobs (provenance, APAC gate, deploy/verify). Core 0.54.0 / schema79; Identity 0.19.0 / schema19; 19 active models including Activity v3. Account same SHA independently deployed. Previous security release and intervening deployment are recorded in Changelog. On 2026-11-15 real CIMD authorization, Discovery, Person preview, paginated read and cold-cache reconnect/revoke succeeded. #580 remains open for intermittent upstream 403; full acceptance matrix #499 remains independent.

在上述 11 月 14 日历史发布中，Production runtime signing material、Bootstrap Secret 与 Core↔Identity shared authentication secret 由 workflow 证实原值保留；`sync_production_bootstrap_secret=false`、`repair_core_identity_shared_secret=false`。真实 `lsp_svc_* -> Core -> Identity introspection` 使用专门配置的 Model Admin Service Token 通过，并验证 Active Model Contract；正常发布不创建 Bootstrap 临时生产身份。生产 R2 S3 签名凭据与 Notion Adapter 的独立生产 Secret 由该 workflow 同步和验证。

最新验证：2026-12-03 [Production #47087243364](https://github.com/huangshirui/LifeSpace/actions/runs/47087243364) 的三个 Job 全部成功，Core schema 91→92；Identity schema 20；APAC、HTTP、隔离与 Model Contract 验证通过。详见 Changelog。

### Creation Draft retirement

Creation Draft 已从当前 Production 能力中完全退出：当前 API / contract / runtime / tests 不再提供 Creation Draft，migration `0053_remove_creation_draft_jobs.sql` 已删除其运行时表。历史 migration 文件继续保留，因为已执行 migration history 必须不可变；这不代表 Creation Draft 仍是当前平台能力。

## 5. 不应从本文推断的内容

以下内容不能因为出现在设计文档、Issue、PR、main 或 staging 就视为 Production：

- 通用 Execute Action Batch；
- planned Federated Truth；
- 通用 Information Provenance / lineage 平台能力；
- downstream n8n / HomeMew / ALOHA 的适配或发布状态；
- Console application 的某个新版本已经 rollout（其 production workflow 独立）；
- 未经成功 production workflow 或当前 Model Contract 验证的后续模型或 Capability。Football Match / Football Performance 和 7 个 Health v1 模型已存在于当前生产 Model Contract，但不等于 HomeMew / ALOHA UI 或业务能力已由平台工作流验证。

## 6. 发布后的维护要求

每次 production 成功后，本页至少更新：

- `Deployed release SHA` 与发布日期；
- 新增/删除/改变的 production 能力；
- active model / contract 有实质变化时的说明；
- 已知限制；
- 对应 [`feature-matrix.md`](./feature-matrix.md)；
- 对应 [`changelog.md`](./changelog.md)。

Production 发布完成但本目录未同步，视为发布流程尚未完整收尾。
