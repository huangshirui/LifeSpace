# LifeSpace Production Feature Matrix

> 快速检索当前 production 能力。状态只能由成功的 production deployment 推进为 ✅。

## Status legend

- ✅ Production
- 🚧 In development / not yet production
- 🧭 Planned
- 🗑️ Retired / removed from current production capability
- ❓ Needs verification / historical baseline lacks exact release evidence

## Platform

| Domain | Feature | Status | Notes |
|---|---|---:|---|
| Identity | Global LifeSpace user identity | ✅ | 跨应用 LifeSpace 用户身份 |
| Identity | Cloudflare Access principal mapping | ✅ | Identity 负责 verified `(iss, sub) -> usr_*` |
| Identity | Trusted application backend exchange (`lsa_*`) | ✅ | 应用后端身份上下文 |
| Identity | Agent identity / principal | ✅ | `agt_*` 是正式 Identity-capable Entity |
| Identity | Agent API Credential (`lsp_agt_*`) | ✅ | revocable；绑定 Application + Agent；credential possession 不授予业务 Authority |
| Service Auth | Opaque Service API Token (`lsp_svc_*`) | ✅ | canonical scoped / revocable service credential；legacy `lsp_pat_*` 仅兼容 |
| Service Auth | OAuth `client_credentials` | ✅ | 面向第三方/策略控制服务 |
| OAuth | Authorization code / PKCE, refresh / revoke, Resource-bound execution | ✅ | Identity 0.19.0 已部署；真实 Production CIMD 授权、撤销及重连通过；未重放旧 Token |
| OAuth | Console-managed CIMD / DCR admission | ✅ | 当前 Identity 准入策略、网络和 limiter 约束；CIMD 显式 freshness 上限五分钟；ChatGPT 冷缓存上游 403 仍待解决 #580 |
| MCP | Current Server configuration / enabled state | ✅ | Core schema 86，配置不产生底层 Authority |
| MCP | Core generic Operation Projection / private protocol Adapter | ✅ | Core 7268db2 + private Adapter 018844c；本次部署通过，历史 Discovery/读取/重连验收不替代新功能 E2E |
| OAuth | Core/Account Person Directory consent projection | ✅ | Core 7268db2 and Account 7268db2 deployed; historical Person preview/read #581 closed |
| MCP | Private Resource Server credential recovery | ✅ | #43602173685 actual synthetic negative-token probe passed after Adapter-only synchronization; real positive read and reconnect passed, #585 closed |
| MCP | Real Production CIMD consent / discovery / read / cold-cache reconnect | ✅ | 2026-11-15 two successful cycles, old authorization revoked; #580 intermittent availability remains open |
| MCP | Real Production OAuth/Delegation E2E on latest release | ❓ | 独立验收，不能用 Staging 或部署成功替代 |
| Space | Space membership | ✅ | 普通业务授权基础 |
| Space | Data Grant | ✅ | 显式、可撤销的数据授权 |
| Person | First-class Person Directory CRUD/list/search | ✅ | Kernel `per_*`，不是普通 metadata model |
| Person | Alternate names / aliases | ✅ | primary + alternate names 参与检索 |
| Console | Person Directory Data Grant governance | ✅ | #661；Platform Admin 0.12.0，create/edit/revoke，仅 read/write，独立 Kernel 资源；Owner Staging 验收，Production 浏览器操作未独立复验 |
| Person | 独立只读/读写 Person Directory Data Grant（Service / Agent） | ✅ | Kernel `0.58.0`，独立 `/person-directory/grants`；需要 Scope + Grant， 不开放 User/Membership、整个 Space 或普通模型 |
| Authorization | Application × Model Access | ✅ | 与 credential scope / Space authority 共同生效 |
| Authorization | Core-side effective authorization | ✅ | UI/BFF 不是安全边界 |
| Authorization | Principal / Actor attribution | ✅ | Change 记录执行主体与代表关系 |
| Authorization | Generalized entity capability | ✅ | `canBePrincipal` / delegation eligibility 由平台能力控制 |
| Authorization | Authorization Request -> Confirm -> Delegation | ✅ | 用户确认后才产生代表 Authority；exact-candidate Golden Flow 已验证 |
| Discovery | Configuration-time Model Semantic Discovery | ✅ | `/api/v1/me/_discovery/models` 与 `/{modelKey}`；静态模型语义与具体 Space Membership / Data Grant / Delegation 分离，不授予 Space 数据 Authority |
| Delegation | Root / Child Delegation | ✅ | 独立 immutable single-scope `dlg_*` |
| Delegation | Delegation chain / bounded re-delegation | ✅ | Child 必须收窄 parent Authority |
| Delegation | Single-use ancestor consumption | ✅ | mutation commit 时原子消费 Authority chain |
| Delegation | Account-approved once / time-limited / until revoked | ✅ | 用户确认时选择时效，当前 Scope、Resource、Space、Actor 与操作约束不变；External 单次写入限制保留 |
| Delegation | Atomic multi-Delegation issuance (`1..20`) | ✅ | `/delegations/batch`；全部成功或零落地 |
| Delegation | Composite OAuth User approval | ✅ | #651，单项或 2–64 项/最多 8 模型；每项独立 selector、原子签发；真实大组合及 D1 成本待实测 |
| Delegation | Exact approved-operation input contract preview | ✅ | #646，Core 权威 Schema，Adapter describe；不消费、不授予执行权限；真实 Agent E2E 待验收 |
| Authorization | User Model Access Ceiling V1 | ✅ | schema80，Space × User × Model，仅收窄正向权限；Owner 豁免，None/Read/Write/Manage 或 inherit |
| Authorization | Core delegation eligibility projection | ✅ | 当前 `_authority/delegation-eligibility` 只返回资格，不产生 Grant 或批准 |
| Runtime | Safe Native PATCH version diagnostics | ✅ | #646，version 必需；有限字段级诊断，仍保持乐观并发 |
| Models | Explicit dual-endpoint Semantic Relation Delegations | ✅ | #652，schema84；standalone create/get/query/delete；source 独立 relation op + 同 OAuth 上下文 target get；pair query 需完整双 refs；不含 direct OAuth 或双 selector Batch |
| Performance | Scheduled cleanup and OAuth/webhook history indexes | ✅ | Core schema81/82、Identity schema20；保留历史/权限语义，不宣称真实成本降幅 |
| Models | Metadata-driven Model Definition / Registry | ✅ | 普通模型由元数据驱动 |
| Models | Immutable Model Contract revision | ✅ | `mct_*` revision |
| Models | New baseline ordinary models (Anniversary / Activity / Goal / Person Profile / Habit) | ✅ | Current Model Contract has 19 published ordinary models (10 baseline + 2 football + 7 health) |
| Models | Goal lifecycle | ✅ | `active / paused / achieved / abandoned`; guarded Actions |
| Models | Habit ownership and Check-in | ✅ | immutable single `subjectPersonId`, owner-controlled Check-in and lifecycle |
| Models | Record icon metadata + image File link preservation | ✅ | schema 76 preserves image attachment on ordinary PATCH; safe legacy link recovery (D1/R2 verified) |
| Models | Semantic relations | ✅ | model-declared outgoing relation support; authority checked by Core |
| Runtime | Generic CRUD | ✅ | ordinary models |
| Runtime | Optimistic concurrency / version checks | ✅ | 更新/删除并发正确性 |
| Runtime | Canonical Query | ✅ | 统一 Query Contract |
| Runtime | Cross-Space `/api/v1/me/...` aggregation | ✅ | Core capability |
| Runtime | Relation Target Lookup / Reference Resolution | ✅ | Person / ordinary record reference projection; schema 75 canonical reference labels on Task/Wish/DayRecord/Event |
| Runtime | Model Capability / Action mechanism | ✅ | 具体模型 Action 以 active contract 为准 |
| Runtime | Atomic Batch create/update/delete | ✅ | `/models/batch`，bounded `1..20`，同 Space 可跨 Model，全部成功或回滚 |
| Runtime | Batch update/delete server-resolved version | ✅ | 可省略 version，仍保持 optimistic concurrency |
| Runtime | Non-atomic Bulk mixed create/update/delete | ✅ | `/models/bulk`；bounded；per-item 独立结果；允许部分成功 |
| Runtime | Native File upload / attach / download | ✅ | 已部署 #453 临时对象 GET 校验与发布后异步清理；正式 PUT/HEAD/原子发布不变；60/60 合成 Staging 基准，不是生产 UI 耗时 |
| Runtime | Batch Execute Action | 🚧 | 尚未作为 production contract 提供 |
| Change | Explicit ChangeSet (`cgs_*`) | ✅ | Atomic Batch 的 Governed Change 原子边界 |
| Change | Bulk correlation (`blk_*`) | ✅ | Non-atomic Bulk 关联；不制造 atomicity |
| Eventing | Domain Event | ✅ | durable mutation 事件 |
| Eventing | Outbox / Queue delivery | ✅ | 集成事件投递基础 |
| Eventing | Subscription / Webhook | ✅ | Integration/Eventing contract |
| Eventing | HMAC webhook signing | ✅ | webhook authenticity |
| Eventing | `change_set.committed` aggregation | ✅ | 同一显式 atomic ChangeSet 按 endpoint 聚合投递 |
| Eventing | Current-authority revocation boundary | ✅ | disabled subscriber / revoked authority fail closed |
| Change / Audit | Operation Attribution | ✅ | Application / Principal / Actor / Delegation / ChangeSet/Bulk correlation / occurredAt |
| Legacy | Creation Draft API/runtime/current storage | 🗑️ | 当前 API/contract/runtime 已移除，schema 53 删除 runtime table；历史 migrations 保留 |
| Provenance | Generic Resource Provenance envelope | 🧭 | 当前 concept-only；无 production 平台能力 |
| Console | Platform Console | ✅ | 独立 Production #45943138606，c744608；可搜索 Grant 对象与独立编辑流程；真实浏览器操作待独立验收 |
| Account | Account Center / approval UI | ✅ | 独立 Production #46268834005，7268db2；Space 密钥初始化/改密；其他自助管理及审计按既有边界 |
| Performance | OAuth execution context / live authorization optimization | ✅ | Identity 0.19.0、Adapter 018844c；保留独立 Core 实时授权；不宣称生产耗时提升 |
| Control Plane | Identity Platform Admin API | ✅ | Identity `0.17.0` 普通 API 不再声明 Bootstrap 管理契约；必要 Seed/Break-glass 路由仍由独立 companion 管理 |
| Control Plane | Bootstrap-free routine platform production release | ✅ | 默认保留 Identity Bootstrap Secret；Model Admin 通过预配置 `models:manage` Service Token 验证，不以 Bootstrap 日常创建身份 |
| Control Plane | Core Platform Admin API | ✅ | 与普通 Kernel API 分离 |
| Control Plane | Model Control Plane API | ✅ | Registry / Model Contract governance |
| External Provider | Notion private Adapter routing / encrypted dynamic Connection Vault | ✅ | #42 部署级私有路由及 Secret/DO 验证；真实生产 Notion 数据不执行破坏性 smoke |
| Federated Truth | Complete Own / Mirror / Reference / Query framework | 🧭 | North Star / 后续专项；不能将已部署 Notion Query Adapter 误写为完整四模式框架 |

## Client-side field encryption / 客户端字段加密

| Domain | Feature | Status | Notes |
|---|---|---:|---|
| Model | Native encrypted field declaration | ✅ | string/text/file/file_list；新字段；不可切换明密文；现有模型不变 |
| Space | Wrapped DEK configuration | ✅ | migration 85；Owner initialize/rewrap，源 Space；密码无法找回；不轮换 DEK |
| Data | Ciphertext-only text CRUD / Batch / Bulk | ✅ | lsenc1；不支持服务端搜索/排序/过滤/聚合/解密 |
| File | Native encrypted binary transfer | ✅ | migration 86；lsf1 explicit opt-in；100 MiB original +36 bytes；元数据不加密 |
| Account | Owner password settings / local browser SDK | ✅ | BFF 0.9.0；AES-256-GCM、Argon2id；应用负责锁定/解锁 |
| Acceptance | Real encrypted browser/record/File/MCP and 100 MiB target-device roundtrip | ❓ | 专项远程验收未独立完成；部署不等于 E2E |
| Consumer | ALOHA/HomeMew integration and n8n npm release | 🚧 | 不包含在平台发布；n8n #118 已合并未发布 |

## Current ordinary models

当前 production active Model Contract 已验证 **19 个**普通模型：

| Model | Version | Status | Typical use |
|---|---:|---:|---|
| Event | 8 | ✅ | 日程 / Location / canonical summary reference label |
| Task | 10 | ✅ | 待办 / canonical name reference label |
| Day Record | 7 | ✅ | 日子记录 / canonical name reference label |
| Wish | 10 | ✅ | 愿望 / canonical title reference label |
| Person Group | 2 | ✅ | 人物分组 / 球队也可作为消费者领域使用场景 |
| Anniversary | 2 | ✅ | 独立纪念日模型；日程样式归消费者负责 |
| Activity | 3 | ✅ | 显式生命周期及五项 guarded Actions；原有关联与日期保持 |
| Goal | 3 | ✅ | 明确目标状态与 Action 生命周期 |
| Person Profile | 2 | ✅ | 人物档案 |
| Habit | 3 | ✅ | 归属人、打卡及 Action 生命周期 |
| Football Match | 1 | ✅ | `football_match`，比赛领域模型；具体 UI 独立发布 |
| Football Performance | 1 | ✅ | `football_performance`，比赛表现领域模型；统计与 UI 由消费者实现 |
| Health Assessment | 1 | ✅ | `health_assessment` |
| Health Concern | 1 | ✅ | `health_concern` |
| Health Document | 1 | ✅ | `health_document` |
| Health Event | 1 | ✅ | `health_event` |
| Health Metric | 1 | ✅ | `health_metric` |
| Health Observation | 1 | ✅ | `health_observation` |
| Health Regimen | 1 | ✅ | `health_regimen` |

Active Model Contract: `mct_e915b2c08bb199005f1fd438d3d3f41a98fa6cd148ea0a58c0cccf82e75b35a1`

> Space Person Directory 是 Kernel first-class resource，因此不会作为 ordinary model 出现在本表。

## Release binding

- Release date: **2026-11-29 (UTC+8)**
- Exact production SHA: `7268db23c4868773fd7e25a6ca0cdadc75533d4d`
- Production workflow: [Platform #46266299436](https://github.com/huangshirui/LifeSpace/actions/runs/46266299436) (attempt 3) — ✅ success
- Core: Kernel `0.59.0` / schema `86`; Generic Operations `0.7.0`; OAuth Consent `0.6.0`; Platform Admin `0.12.0`
- Identity: contract `0.19.0` / schema `20`
- APAC exact-candidate gate, Production schema86/20, HTTP convergence, Cloudflare isolation/bindings, private External routing and active Model Contract service authentication: ✅ success
- Independent rollouts: [Console #45943138606](https://github.com/huangshirui/LifeSpace/actions/runs/45943138606), `c7446080a155bf30ec52b59bb12c454102e3563e` (unchanged); [Account #46268834005](https://github.com/huangshirui/LifeSpace/actions/runs/46268834005), current platform SHA `7268db2` (BFF 0.9.0); [private MCP Adapter #45555658087](https://github.com/huangshirui/lifespace-adapters/actions/runs/45555658087), `018844ca90fca0bbcc0f8a412c7479e4b3899ba4`.
- Latest deployed changes: #661 Person Directory Console governance; #656 truthful CIMD User-Agent (no capability change); prior #646 canonical approved-operation preview / version diagnostics; #651 bounded composite approval; #652 explicit dual-endpoint relation authority. Schema80–82 and Identity schema20 included in current verified snapshot. Historical release dates not reconstructed.
- Latest real Production OAuth/Delegation E2E: ❓ not independently verified; private Worker deploy and automated checks do not prove consumer acceptance. #646/#651/#652 remain open. #580 not resolved by this release. No downstream application deployment.

Feature Matrix 状态必须由成功的 production workflow 明确推进，不以 main / staging / downstream consumer 状态代替 production 事实。

## Development-only addition / 尚未部署

Recurrence Plan-to-Task (#338): production 行为必须依当前 Kernel 契约及已发布模型 Capability 独立验证；本次不依据历史 development-only 说明推断所有计划生成模式都完成真实生产业务验收。

Football Match / Football Performance：✅ 已在当前生产 Model Contract（v1）；HomeMew UI、足球图表和消费者端到端发布不属于本次平台生产工作流的验收范围。
