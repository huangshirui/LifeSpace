## Generic Operations candidate · encrypted Native File protocol

The current Native file_upload operation input schema requires `data.encryption=lsf1` on begin for encrypted fields only, and forbids it on complete or ordinary fields. Core forwards the explicit client declaration, never automatically adds it. file_read may return encrypted opaque bytes with transfer metadata. Existing operation selector, authority and External schema unchanged. Adapter/client schema handling still requires joint acceptance. Not deployed.

## Kernel 0.59.0 candidate · Native encrypted upload opt-in

Create File Upload Session accepts optional body `encryption: "lsf1"` on both canonical and model-scoped routes. It is required for Native encrypted fields and must be omitted for ordinary, Icon and External targets. After normal authority checks, mismatched/unknown declarations return 422 before session creation or URL signing. The model is authoritative; this is a protocol acknowledgement, not a new Grant or proof of encryption. No change to unencrypted upload semantics. Not deployed.

## Kernel 0.59.0 candidate · Model-scoped Space wrapper read

Optional `modelKey` on GET Space encryption selects the current Native encrypted model, requires direct User `resources:read` and current model read authority/policy, returns the same source Space wrapper or null; inaccessible model is opaque 404. No new path, operation fingerprint, Scope or Grant. Space-wide GET without modelKey and owner-only POST/PATCH unchanged. Candidate only, not deployed.

## Kernel 0.59.0 · Space encryption envelope / 空间密钥封套（开发候选，未部署）

Additive Candidate Public GET/POST/PATCH `/api/v1/spaces/{spaceId}/encryption`. GET returns current envelope or null, POST initializes revision 1 once, PATCH uses `expectedRevision` and `envelope` to rewrap the same key version. Exact bounded Argon2id v19 (64 MiB, 3 iterations, parallelism 1) and AES-256-GCM wrapper shape, canonical base64url, no server password processing; parameters remain provisional pending client benchmarks and protocol acceptance. Direct User scopes and Space authority apply, mutations require Owner. Responses carrying envelope are no-store. No stable operation is removed or changed; no Model Contract change or encrypted field activation. Model-only Grant projection pending. Do not deploy this incomplete feature separately.

## Generic Operations 0.7.0 · Exact approved-operation contract preview (development candidate)

The existing current operation discovery route accepts represented OAuth only for an exact approved modelKey + operation and its matching signed Delegation header. Current OAuth, server exposure, actual credential scopes, Application/Space authority and the live Delegation chain are checked. It reuses the existing Core-owned schema projection (Native immutable Model Contract, Person and External current contract) without consuming a single-use Delegation or exposing record data. No generic invoke route or broader authority is added. Native PATCH missing/invalid version retains INVALID_REQUEST/400 and may include bounded data.version diagnostics after current model write authority. Provider-specific schema completeness remains subject to the canonical provider contract. Pending CI and real acceptance; not deployed.

### Kernel 0.58.0 · Authorized model-field diagnostics / 已授权字段错误定位（开发候选，未发布）

Core Native/External Create/Update input validation still uses the authoritative published Model Definition or current Provider snapshot. Once **current model write authority has been accepted**, safe caller-input validation 400/422 errors (`INVALID_RESOURCE` / `VALIDATION_ERROR`) may include optional `error.details: {fieldPath,reasonCode,repair}` pointing to `data.<fieldKey>`. Missing, unknown, read-only, immutable, type/constraint and enum errors use bounded field names and static repair hints; no submitted field value, Provider raw text, record existence, schema contents, token, grant or policy details are included. The original `error.code/message/requestId` remain unchanged for existing consumers. Unauthenticated, denied, hidden/missing, policy and Provider failures never receive these details. This is a protocol-neutral Core error projection, **not** an Agent/MCP-specific validation layer or a new dynamic Input Schema.

MCP Adapter may project this Core-owned detail only on exact approved delegated mutations, preserving the existing legacy `INVALID_MUTATION_ARGUMENTS` text and a coarser fallback for older Core versions. Do not broaden Agent Discovery or grant, reimplement model validation or forward arbitrary Core error bodies. Existing immutable `mct_*` Model Contract revisions are unchanged; this is an additive Kernel error-envelope contract. Staging/Production availability requires exact-version paired deployment and Hermes deny/positive tests.

### Account OAuth Consent 0.5.0 · 组合授权申请（开发候选，未发布）

第三方 OAuth MCP Agent 可一次申请 **2–8 个明确的 Model / Operation**（如 `health_document.query/get/file_read`），只产生一条短期 `arq_*` 和一个 Account 确认 URL。Core 针对每一项独立校验当前 OAuth `resources:read/write`、Server 显式暴露的 Operation、当前 User/App/Space/Model/Provider Authority；重复项和非法请求全部拒绝。Account 用户一次确认/拒绝，Core 使用既有批量授权颁发机制原子生成 **每项独立 `dlg_*`**，执行仍按该 `dlg_*` 所在 `ordinal` 与 Model/Operation/Resource 精确校验，不引入广义 Model Grant。现有单项 `modelKey + operation` 申请与返回保持兼容。授权期限由 Account User 统一选择，组合项包含 `file_upload` 时禁止 single-use；授权可逐项撤销，不代表所有操作共享一个 `dlg_*`。Adapter 只把 `operations[]` 翻译为 MCP Tool 输入/结果，不拥有授权状态、审批与期限。Account BFF 只展示受限操作和期限，绝不放宽后端权限。需 Core + Account + Adapter 的 Staging 联合验收后才可宣称交付；Production 未变更。

### Kernel 0.57.0 · Provider-backed File read + upload aligned (candidate, not Production)

Core file_read now supports active External models with readable Provider `file_ref_list` fields and a live `get` capability. Core rechecks current model/record authority and fresh Provider reference before returning an HTTPS URL; Provider-supplied expiry is preserved, never fabricated. Native File lookup remains `fileId`; Provider references use bounded zero-based `fileIndex`. Both are represented as one source-neutral Operation with Core-owned schema; the MCP Adapter never branches on Provider/Native. The public File download request adds an alternate fileIndex selector and response alternative without weakening existing native fileId behavior; Generic Operation Projection Candidate advances to v0.6. External file upload remains a separate Provider `upload.supported` capability, even when the file_ref_list field is not editable through ordinary record updates (Notion). This change adds no durable File copies, File ACLs, extra Provider secrets or binary proxy. External public links without expiry must not be labeled short-lived. Only CI and staging/Hermes E2E can establish acceptance; no production claim.

### Kernel 0.56.0 · Protocol-neutral read-only Delegation eligibility (candidate, not deployed)

Core now exposes `GET /api/v1/spaces/{spaceId}/_authority/delegation-eligibility`. An independently authenticated User asks about one exact Model/operation; an Identity-bound OAuth Agent receives only currently eligible Model/operation metadata selected from its verified User, Application, Space, active Resource/Server ceiling and OAuth Scope. The Core Authority evaluator owns Native/External field and Provider support. The response contains only `eligibleOperations: [{modelKey,operation,requiredScopes}]`; it never returns record data, executable `operationRef`, schema, Credential, Data Grant or Delegation. Core rechecks authorization on every subsequent request and execution. Unsupported operations are absent; that does not imply every External Provider supports Native file transfers. This Candidate version is not Production and requires deployment verification. The previous MCP `_discovery/operations?mode=delegation_request` is retained only as a compatibility projection during consumer migration; the updated Adapter is directed to the generic Authority API.

## Native File upload operation projection (candidate / 开发候选)

Generic Operations 0.5.0, Platform Admin 0.11.0 and Account OAuth Consent 0.4.0 add explicit model operation `file_upload` for writable native `file` / `file_list` fields. The operation uses `data.phase=begin` with fieldKey, optional recordId, name, contentType and size, or `data.phase=complete` with uploadId. It reuses the existing Kernel FileUploadSessionResponse, signed PUT, completion verification, permanent File promotion and File metadata. Model-scoped OAuth routes bind both phases to current authority and the same model/session. No change to Kernel file upload or immutable ordinary Model Contract; no binary proxy or new storage. Native record attachment remains a separately authorized Create/Update. Multi-step uploads cannot use single-use Delegation; explicitly approved timed or until-revoked authority is required for represented execution. External upload and record icons retain their existing REST surface and are outside this projection candidate.

## 2026-11-19 · Native File read operation projection (candidate / 开发候选)

Generic Operation Projection 0.4.0 adds an explicit, read-only `file_read` operation for published models with native `file` / `file_list` fields. Platform Admin 0.10.0 accepts this operation in a Server's current selected model operations; Core Account OAuth Consent 0.3.0 includes it in the bounded preview and exact-operation Delegation request. Existing Server configurations do not implicitly enable it. The Kernel file transfer contract and Model Contract remain unchanged.

Direct invocation uses the existing opaque operation selector. For exact represented OAuth execution, the companion route `POST /api/v1/spaces/{spaceId}/models/{modelKey}/records/{recordId}/file-downloads` binds the current Space, model and record in the path and accepts only fieldKey and fileId. Core reuses native File read authorization, record policy, current link validation and single-use consumption. The existing FileDownloadResponse, including its short-lived URL, is returned to the authorized consumer for direct transfer. The URL is a bearer credential, not a durable File identity; never log it, persist it as a record or share it. Protocol adapters need not proxy file bytes. External file references, icon transfers, upload/delete and generic represented invocation are outside this candidate.

## 2026-11-17 · Account Space management 扩展（candidate v0.8.0，尚未部署）

Account adds explicit member role/removal, manager invitation list/create/revoke and version-bound avatar upload using current User credentials and fixed Core routes. Member list adds membership version; invitation list projects only prefixes and nonsecret metadata, create alone returns one-time invite token. Existing Core role/lifecycle semantics remain unchanged, including Owner immutability, no version on member removal, and logical close. No new scope, database or platform contract. Four Space subpages and same-origin deep links are Experience, not authority. HomeMew is unchanged pending Account acceptance.

## 2026-11-17 · Account 通用空间管理（候选 v0.7.0，尚未部署）

Account BFF adds three explicit same-origin, current-user and CSRF-protected Space operations: update (Core PATCH with version), close (existing owner-only logical close with version), leave (existing non-owner membership exit). Account validates exact confirmation Space ID and bounded input; all durable authorization and lifecycle semantics remain in Core. No scope, Identity/Core contract, persistent state or deployment change. Account becomes the generic self-service experience, not a required proxy for application-specific business workflows. HomeMew retains existing management until Account is mature and equivalent on supported clients. Further members/invites/avatar/subpage work remains #514.

## 2026-11-10 · Account Center 用户自助能力与体验重构（候选 v0.4.0，尚未部署）

Account BFF `apps/account/openapi.json` Candidate 0.4.0 在既有 OAuth Consent / Delegation / current-user read 基础上新增：当前 User 的 Identity 姓名更新、头像上传、登录邮箱变更（仅声明待验证，不自动合并或证明新邮箱归属），以及 Core 的通用 Space 创建、邀请预览/加入。全部变更经过 Account 自己的 Cloudflare Access 会话、Same-Origin、CSRF、明确的 `profile:write` 或 `spaces:write` Scope 与 Identity/Core 当前权限重算；不新增 Account D1 / 管理员执行器。浏览器只接收白名单用户信息，不接收 Credential、Token 或 Provider Secret。

Staging Account Application 允许 Scope 由固定旧组合 `profile:read spaces:read spaces:manage` 升级为经本次用户评审授权的固定新组合 `profile:read profile:write spaces:read spaces:write spaces:manage`。仅 Staging 的 Owner 手动部署流程允许对**准确匹配旧组合**的 Account Application 执行一次受控迁移，其他配置漂移拒绝。HomeMew 的家庭目录/人数/业务约束不自动传播至通用 Space；应用专属家庭创建/加入仍由 HomeMew 管理。

Account UI 用本地 SVG Lucide 图标统一中文主界面和空间布局，OAuth Client URI、Application/Space/Agent/Resource ID 收进技术详情，名称优先使用用户有权读取的 Space 和 OAuth 候选投影；显示名不是第三方品牌验证。日常 Agent Delegation 管理跳转统一 Account 标签，独立 `/delegation` 交易确认页保持原行为。用户级 Delegation 执行审计、Agent/Service/Event Push 完整自助管理不在本补丁完成范围，页面不得声称已覆盖。此处仅描述**候选代码与下一次 Staging 验收目标**，不表示已部署或可发布 Production。

## 2026-11-10 · Account Center 只读用户界面契约（开发候选）

Account BFF `apps/account/openapi.json` Candidate 0.3.0 新增 user-scoped 只读页面接口：已声明登录邮箱、当前用户空间列表、单个 Space 详情和成员列表。接口只通过已验证的 Account Access 会话签发短期 User Token 调用 Identity/Core；服务端沿用原始权限计算，不共享 D1，不发布新的 Connector / Credential / Grant 概念。前端 `/` 进入 Account Center，OAuth Consent、User Delegation 保持独立且不会默认进入请求过期页。V7 UX 调整版原型仅作为体验参考。本批新增 Identity 当前用户 OAuth Authorization list/get/revoke，单条授权撤销立即阻断旧 Token 且不会停用复用 Agent 的其他授权；Activity 审计读取仍待 #481/#514 后端契约。候选实现须 Staging 实测，不能标记为已交付或已部署。Production 仍以 `docs/production/*` 与部署证据为准。

## 2026-11-09 · MCP OAuth discoverability versus execution / 授权范围与工具发现（待 Staging 验收）

Generic Operation Projection `apps/core/mcp-operations.openapi.yaml` advances from Candidate 0.1.0 to 0.2.0. Its new required `requiredScopes` descriptor field distinguishes a currently discoverable operation from one executable by the current OAuth token. Core may preview a write operation requiring explicit OAuth step-up only after checking the same Agent's already-current underlying write authority; the actual read-only token cannot execute it. The Core-owned prerequisite survives across Native, Person, External, and Action surfaces without Adapter-local authority decisions. The Adapter maps this to per-tool `securitySchemes`, and insufficient-scope calls fail with HTTP 403 and the RFC 6750/MCP `WWW-Authenticate` step-up challenge. An additional tool-result `mcp/www_authenticate` hint is compatibility metadata, never execution authority. Upgrade requires a new explicit Client OAuth request and Account user approval; no silent Scope widening.

**Deployment order:** Stage Core before the matching MCP Adapter; previous Adapter ignores the newly added field, whereas the new Adapter requires it and fails closed when absent. Existing OAuth tokens keep their original Scope, so after Staging deployment reauthorization must be performed by a client actually requesting write Scope. Real MCP E2E and independent User Delegation lifetime/revocation tests are still release gates, not implied by CI.

# LifeSpace Contract Strategy

## 2026-11-09 · Unified current Operation Projection candidate / 通用操作投影契约

`apps/core/mcp-operations.openapi.yaml` 0.1.0 (Candidate) is the **Core-owned protocol-neutral current operation catalog and invoker** for the OAuth MCP selected Space. It returns an `operationRef`, model identity, operation, input JSON Schema and display metadata without exposing Native/Person Directory/External Provider classification. The opaque operation reference is never authority; every invocation must re-evaluate the current OAuth Authorization, Application × Model Access, Resource Server allowlist, Space/Grant, Model Policy, Delegate/Actor binding, Provider capability and current record rules. No consumer synthesizes Person/External/Native-specific operation schemas or resolves Provider paths.

**Release gates:** the existing trusted n8n Person-specific tool and External origin checks, Console `resources:person_directory` selection, and third-party OAuth User Delegation's still-Native-only request/represented execution must be reconciled with this contract before the entire multi-consumer feature is described as Production complete. Current candidate invocation has only Agent Direct verification; no generalized User Delegation claim is made. The three independent confirmation UX paths (ALOHA in-app, WeCom trusted chat, third-party Account web) are unchanged. This is **not** an already deployed production contract.


## External Model + Connection companions / 外部模型与连接契约

`apps/core/external-connection.openapi.yaml` 0.4.0 owns the product setup and binding-lifecycle flow shared by Console and downstream applications: Space-scoped Provider discovery, Dynamic Connection lifecycle, Provider Resource discovery, bindable External Model Definition discovery, Definition × Connection × Resource binding, binding list/access-disable management, stored latest-schema inspection and schema refresh. Stored schema inspection is configuration-only: it reads the latest Core snapshot without a Provider call and never substitutes for runtime Space Discovery or business execution authority. It requires direct User `spaces:manage` plus current Space `manage`; Core generates the opaque `cnx_*` reference and clients never submit or read `credentialRef`. Provider selection is deployment-routed by `providerKey` to provider-specific private Service Bindings and transport secrets, while Core cursor signing uses an independent `EXTERNAL_CURSOR_SECRET`. `apps/core/external-connection-adapter.contract.json` version 1 owns the authenticated private Adapter management contract. Provider credential plaintext is transient and credential persistence is Adapter-owned per-Connection Durable Object state encrypted at rest with AES-256-GCM. There is no deployment-managed/static provider credential provisioning API in parallel with this path.

`apps/core/external-model.openapi.yaml` 0.5.0 owns provider-neutral External model binding/runtime representation and reuses the same LifeSpace Canonical Field Language as Native models, while `apps/core/external-adapter.contract.json` version 1 owns authenticated internal Adapter execution. Kernel 0.52.0 owns the Native/External Discovery union and business-definition binding identity. External registration is Space-local and provider-authoritative: only the latest compatible snapshot exists, with schemaHash/observedAt and honest execution capability downgrade. External business definitions use Registry/mct for stable business semantics only; Provider schema snapshots have no immutable history and external records have no Native versions. Native Model Contract generation, existing stable representations and runtime auth semantics remain unchanged. External bindings require an existing Dynamic Connection; `/api/v1/model-admin/external-sources`, Space `/external-sources`, caller-provided `sourceId` and deployment-managed credential references are retired.

## Identity 0.16.0 — self-only trusted Application inspection

Identity 0.16.0 adds `GET /internal/v1/applications/self`: a trusted server-only `lsa_*` credential may inspect only its own active Application's non-secret metadata. The route takes no target Application ID and cannot modify credentials/scopes or create an administrative actor. This removes one unnecessary privileged Bootstrap read from Staging acceptance while keeping human Platform Admin dual-authorization and Bootstrap recovery separate. Production availability requires a successful exact-candidate production deployment; this text defines mainline contract intent rather than claiming 0.16.0 is deployed.

## Identity 0.15.0 — globally unique login mailbox

Identity Schema 14 adds a user-owned, globally unique login email reservation independent of Access principals and Applications. Email declaration/change/unlink requires a LifeSpace user bearer and optimistic revision; registered Access JWT verification may complete a reserved mailbox's principal association, while email-only claims not reserved by any user grant nothing. Unrelated Access principals and the global `usr_*` remain active on mailbox changes. Legacy ambiguous email metadata is not silently merged; conflicts are audited for reconciliation. The compatible `GET/PATCH /api/v1/me/web-login` contract gains DELETE and `EMAIL_ALREADY_LINKED` 409.

## Identity 0.11.0 / Platform Admin 0.5.0 — client-agnostic Application subject

Identity `0.11.0` removes the obsolete Application `clientType` classification. `Application` remains the stable registered application access subject while Web, Mini Program, PWA, BFF, Worker and deployment topology stay inside the owning product. One Application may hold multiple independently rotatable/revocable `lsa_*` trusted-backend credentials without creating additional Application identities. Cloudflare Access audiences bind protected entry points to active trusted Applications and no longer imply a `web` Application type. Platform Admin `0.5.0` removes the same client classification from Application administration while preserving the existing dual human-actor/executor boundary and the Agent credential governance introduced in `0.4.0`.

## Identity 0.10.0 / Platform Admin 0.4.0 — first-class Agent API credential

Identity 0.10.0 adds revocable opaque `lsp_agt_*` Agent API credentials bound to Application + Agent Actor. Credential possession grants no Space/model/User Authority: direct execution remains `Principal=Agent / Actor=Agent`, while represented execution requires an explicit current `dlg_*` and resolves only `Principal=User / Actor=Agent`. Platform Admin 0.4.0 adds create/list/reduce/revoke governance for the same credential lifecycle; one-time plaintext remains write-only. Canonical Service API Tokens remain `lsp_svc_*`, with legacy `lsp_pat_*` accepted only as migration input until rotate/revoke.

## Kernel 0.49.0 — configuration-time model semantic discovery

Kernel 0.49.0 adds authenticated Application/credential-scoped model inventory and semantic-detail discovery under `/api/v1/me/_discovery/models*`. Configuration eligibility is bounded by credential `resources:*` scopes, current Application × Model Access and published model capability, but deliberately does not require Space Membership, Data Grant or Delegation. This lets generic consumers bind a future `spc_*` target and model before data Authority exists; every concrete Runtime operation still rechecks the complete current Authority intersection.

## Kernel 0.43.0 — Atomic multi-Delegation issuance

Kernel 0.43.0 adds `POST /api/v1/spaces/{spaceId}/delegations/batch` for one confirmed business intent that must materialize 1..20 independent Delegations atomically. The operation reuses the generalized Root/Child Delegation primitive, validates all requested Authority/chain narrowing before one all-or-none commit, preserves one immutable scope per `dlg_*`, and never consumes a single-use parent merely by issuing a Child.


## Identity 0.17.0 / Platform Admin 0.6.0 — Bootstrap contract ownership (Issue #93)

The six legacy Bootstrap Application/Credential/Access Audience paths are documented only in the already-existing Identity Platform Admin companion contract, alongside Bootstrap administrator assignment/recovery. All nine operations require only the explicit `x-bootstrap-secret`; they do **not** accept an interactive Platform Admin actor proof as a substitute. The ordinary Identity Application OpenAPI no longer advertises any `/bootstrap/*` path. This is a contract-ownership change, **not** a runtime-route removal or a Production release: the current twelve Bootstrap method routes and their controlled initial-seed/recovery/staging consumers remain until separately retired. No new API/Worker/permission model is introduced. Candidate contracts must pass stability and security checks before release.

## Ownership

Canonical service contracts live with the service implementation in this repository.

Identity now has two explicit contract surfaces:

1. **Identity Application Contract** — `apps/identity/openapi.yaml`, used by ordinary user/application authentication, profile, trusted application exchange, Cloudflare Access principal linking, service authentication and application-owned Agent authentication. Its candidate version is `0.19.0` (Production deployment remains separately evidenced); 0.19.0 adds the optional private Resource Server execution-token context projection without changing existing clients; 0.18.0 adds the independent interactive OAuth Authorization Server contract without changing Service client_credentials behavior; 0.17.0 moved Bootstrap-only operations out of this contract; 0.16.0 adds self-only trusted Application inspection, while 0.11.0 previously removed obsolete Application client classification and 0.10.0 introduced first-class `lsp_agt_*` Agent API credentials.
2. **Identity Platform Admin Contract** — `apps/identity/platform-admin.openapi.yaml`, used only by the LifeSpace Console and approved break-glass/platform-control workflows. Its current candidate version is `0.6.0`; 0.6.0 owns Bootstrap Application/Credential/Audience operations, while 0.5.0 removes `clientType` from Application administration while retaining the Agent API credential governance and dual actor/executor control-plane boundary introduced in 0.4.0.

**Account Consent BFF 0.1.0** — `apps/account/openapi.json` is an independently deployable user-facing Worker contract. It contains only same-origin Access user session, Identity pending request, Core-filtered choices and CSRF-protected confirm routes. It does not hold a generic Connection, OAuth Token, Space Grant or Delegation database. Its browser presentation is not a control-plane API and must never receive Platform Admin authority.

Core has seven contract layers:

1. **Kernel Contract** — explicit application/runtime APIs such as Space, Membership, Data Grant, Runtime Discovery and governed Change History. The checked-in contract is `apps/core/openapi.yaml`; Kernel `0.49.0` separates configuration-time model semantic discovery from Space data Authority while preserving execution-time authorization. Kernel `0.44.0` adds first-class opaque Agent API credential authentication on top of the generalized Authority v3 Root/Child Delegation model and bounded atomic `1..20` multi-Delegation issuance. Every resulting `dlg_*` remains an independent immutable single-scope Delegation; all requested current Principal Authority and parent-chain narrowing checks complete before one all-or-none D1 commit, and Child issuance does not consume a single-use parent. First-class Generic Runtime resource Batch remains ordinary-model syntax projected through immutable Model Contracts rather than the Kernel. Production availability remains separately tracked under `docs/production/*`.
Kernel `0.39.0` completes the explicit breaking removal of deprecated `Space.kind` from Space create/read and invitation-preview representations and migration 0045 removes the storage column. Kernel 0.38.0 had already removed every behavioral dependency on the field and made create-time `kind` optional/deprecated. There is no replacement Kernel field because business classification is not a platform semantic. The Stable `core-space-membership` group remains Stable; after the recorded deprecation and breaking-removal decision, the accepted Stable schema evidence is deliberately regenerated for the 0.39.0 representation rather than downgrading maturity or silently refreshing evidence to bypass compatibility review.

2. **Integration / Eventing Contract** — `apps/core/integration-eventing.openapi.yaml`, the independently versioned public contract for Webhook Endpoint/Event Subscription management, delivery diagnostics/test-send and signed reference-only outbound Webhook representation. Current version `0.3.0` preserves the ordinary reference-only `recordChange` webhook and adds `changeSetCommitted`: one explicit atomic Runtime Batch keeps N governed Changes / N Domain Event references but is transported as one signed callback envelope per eligible Webhook Endpoint. Unrelated changes are never time-window coalesced; the same Core Worker still executes the routes.
3. **External Connection Contract** — `apps/core/external-connection.openapi.yaml` 0.4.0, independently versioned Space-scoped product configuration for provider-routed discovery, Dynamic Connection create/list/update/revoke, Provider Resource discovery, bindable External business definition discovery, binding create/list/access-disable lifecycle, stored latest-schema inspection and schema refresh. The schema-inspection read is local/configuration-only and does not grant Runtime model/data access. It uses ordinary direct-User Space management rather than Platform Admin authority; creating a Connection itself grants no Membership, Data Grant, Application × Model Access or binding. This is the only Provider credential provisioning contract.
4. **Model Control Plane Contract** — `apps/core/model-control-plane.openapi.yaml`, the independently versioned service-automation contract for Model Definition validation/publication/retirement, immutable Model Contract evidence and the optional AI-assisted proposal lifecycle. Version `0.2.0` removes the independent model route identity; every operation remains service-principal-only with `models:manage`.
5. **Platform Admin Contract** — `apps/core/platform-admin.openapi.yaml`, a privileged Console companion profile for Application × Model Access, global read-only Space inspection, platform audit and human-attributed Console model mutations. Version `0.3.0` removes the retired Space kind filter/representation from the privileged inspector while preserving the platform-admin authority boundary.
6. **Model Contract Revision** — immutable OpenAPI/JSON Schema snapshots generated from the published Model Registry plus registered Capability contract contributions.
7. **Account OAuth Consent Bridge Contract** — `apps/core/oauth-consent.openapi.yaml` 0.1.0 (candidate), a dedicated Account-only bridge that accepts the Account Application user JWT, requires `spaces:manage` and live Space `manage`, and calls Identity over a trusted Service Binding using its independently provisioned `OAUTH_CORE_APPROVER_SECRET`. This is not part of the Kernel API or a general OAuth authorization authority; the returned Code remains Identity-owned, and no Data Grant/Delegation is created by this bridge.

Current first-class Batch Model Contract semantics allow update/delete items to omit `version`. A supplied version is the caller's explicit optimistic-concurrency expectation; when omitted, Core resolves the current version from the same bounded set-wise target snapshot already required by Batch preparation and still commits conditionally on that version. This is a compatible input relaxation for existing Batch callers and does not move ordinary Batch syntax into the Kernel OpenAPI.

Core Kernel `0.37.0` adds the canonical Model Definition temporal vocabulary needed by Runtime Discovery and generated contracts: new definitions may use `instant`, `range<date>` and `range<instant>`. Existing published `datetime` fields remain a compatibility spelling and keep their immutable model-definition/schema-hash identity; new publication cannot introduce that legacy spelling. Top-level `timeRanges` is likewise retained only for already-published structural compatibility, while new range-valued state uses a first-class Range field. This release does not perform the separately gated Event -> TemporalRange migration and does not define ordinary fixed-Range sorting.

Core Kernel `0.37.0` also evolves Calendar Capability bindings to make one `temporal_range` field the canonical Calendar time truth. Runtime Discovery and progressive static semantic detail expose Calendar binding as a canonical `{ rangeField, attendeePersonField? }` shape while retaining the prior split-field binding only for historical published Model Definitions. Canonical Calendar models use the normal Canonical Query surface over the bound TemporalRange field; legacy `calendar.window` and split-field GET transport remain compatibility behavior only for historical definitions. Event v6 is the first shipped model using this representation.

Core Kernel `0.35.0` adds the preferred grouped `calendar.window` viewing-window semantic query to progressive static detail and generated Model Contracts. Callers provide concrete `windowStartDate` / `windowEndDateExclusive` plus explicit `viewingTimezone`; Core reuses the shared DST-safe Time Semantics conversion for timed overlap, keeps all-day overlap date-based, and defines mixed Calendar ordering in viewing-timezone semantics. The prior `rangeStart` / `rangeEnd` / `dateStart` / `dateEndExclusive` transport remains compatibility syntax and is not mixed with the preferred group. No recurrence/free-busy behavior is introduced.

Core Kernel `0.34.0` adds explicit Generic Query comparison semantics to progressive static detail and generated Model Contracts. Legacy `field` / `fieldFrom` / `fieldTo` remain eq/gte/lte with inclusive `fieldTo`; new collision-free `field.operator` transport provides eq/lt/lte/gt/gte, platform envelope `createdAt` / `updatedAt` become first-class datetime comparison fields, and datetime local-date windows delegate DST-safe boundary conversion to the shared Time Semantics primitive. Schema migration 0038 adds the Space+Model-scoped updatedAt index required by the new envelope query shape.

Core Kernel `0.33.0` adds canonical structural `timeRanges` to progressive single-model semantic detail. Model-declared ranges and Calendar-derived timed/all-day ranges are projected from their authoritative semantic sources; the projection does not itself introduce overlap/interval query syntax. The Model Control Plane remains independently versioned because its `ModelDefinition` wire envelope deliberately delegates detailed DSL semantics to the normative Model Definition specification and validator. Because progressive semantic detail is a Kernel wire representation, a cache that may survive Kernel deployment must use `(Kernel contractVersion, key, version,schemaHash)` rather than treating the model semantic tuple alone as a cross-version representation identity.

As of Core Kernel `0.32.0`, ordinary model paths/schemas remain deliberately absent from `apps/core/openapi.yaml`. They exist only in a concrete immutable Model Contract Revision. CI rejects concrete business-model or generic Runtime paths if they are reintroduced into the Kernel OpenAPI. Kernel `0.13.0` introduced whole-Space and published-model collection Data Grant targeting; Kernel `0.14.0` introduced model-agnostic Eventing; Kernel `0.15.0` separates reusable Webhook Endpoint transport/signing from model/event subscription filters so multiple models can share one callback and signing secret. Kernel `0.16.0` adds owner-only logical Space close. Kernel `0.17.0` adds User -> Agent Delegation management and governed Change History. Kernel `0.18.0` adds cross-Space current-principal Runtime Discovery through `GET /api/v1/me/_discovery` while leaving ordinary model CRUD/action syntax in immutable `mct_*` contracts. Kernel `0.19.0` makes declared Model server defaults an explicit Runtime Discovery contract while preserving the same defaults as a Generic Runtime create invariant. Kernel `0.20.0` makes Action semantic input and optimistic-concurrency metadata mechanically distinct in Runtime Discovery while keeping the current Action wire transport compatible. Kernel `0.21.0` removes Space invitation possession bearer tokens from API URL paths and carries them only in bounded JSON request bodies for preview/join; invitation authorization, expiry, exhaustion and replay semantics are unchanged. Kernel `0.22.0` adds ordered repeatable Generic Query sort metadata and canonical human-facing field `title` metadata to Runtime Discovery while preserving stable machine field keys; generated Model Contracts project the same titles and keep relation target/cardinality metadata structurally separate. Kernel `0.23.0` adds source-field-aware Relation Target Lookup for `person` / `person_list`: callers with current source-model read authority can resolve active Space Person references as minimal `{id,label}` values without Space membership-management authority. Discovery advertises the lookup contract; lookup is not proof of create/update authority, and mutation-time Policy/relation validation remains authoritative. `record` / `record_list` lookup is explicitly unsupported until canonical record reference-label semantics are defined rather than guessed from model-specific field names. Kernel `0.24.0` adds a minimal current `spaceName` label to already-authorized Runtime Discovery Space references; the label is Context Projection, not Space-detail or membership-management authority. Kernel `0.25.0` adds bounded `capabilityBindings` for standard Capability field roles, beginning with Calendar, while preserving the existing `capabilities` inventory; the bindings are semantic Context Projection, not UI layout or mutation authority. Kernel `0.26.0` adds progressive single-model static semantic detail behind a current Space visibility gate, with an authority-independent successful body identified by `(key, version,schemaHash)` and opaque missing/invisible 404 semantics. Kernel `0.27.0` adds a compact current-principal capability inventory that de-duplicates coarse static model facts from per-Space visibility/access edges and links deterministically to the 0.26 detail surface; full Discovery remains compatible and optional. Kernel `0.28.0` adds bounded source-field-aware batch Reference Resolution for existing relation IDs: Person references resolve to minimal same-Space active Space Person labels, each valid input ID returns only `resolved` or opaque `unavailable` results, input order/duplicates are preserved, and record/reference hydration remains explicitly unsupported until canonical ordinary-record label semantics exists. Kernel `0.29.0` adds model-owned canonical ordinary-record `referenceLabel` semantics, exposes them in Runtime Discovery and progressive static detail, and enables `record` / `record_list` Relation Target Lookup plus Batch Reference Resolution using that same projection. Missing/blank label input falls back to stable record ID; record lookup/resolution additionally rechecks current read authority to the target Model, and all writes still recheck mutation-time authority, Policy and relation integrity. Kernel `0.30.0` makes governed Change History an explicit record-scoped collection at `GET /api/v1/spaces/{spaceId}/changes?recordId=...` with bounded `limit` + opaque `cursor` pagination; the older `/changes/{recordId}` representation remains a deprecated Kernel 0.29 compatibility alias returning at most the latest 100 entries. Kernel `0.30.0` also removes `/model-admin/*` operations from Kernel ownership because those routes now belong to the separately versioned Model Control Plane `0.1.0` contract. Kernel `0.31.0` removes Webhook Endpoint/Event Subscription and delivery/test representation from Kernel ownership; Integration/Eventing `0.1.0` becomes their canonical public contract without moving runtime state, Queue delivery, authorization, revocation or signing out of the Core Worker. Kernel `0.32.0` makes `modelKey` the sole ordinary Runtime address, removes `route` from Definition/Registry/Discovery/Model Contract identity, and standardizes generated paths under `/models/{modelKey}/records`; the four previously deployed business paths remain explicit time-bounded compatibility aliases only.

A concrete environment/build handoff may include one immutable Model Contract Revision as exact generated API/schema evidence:

```text
Identity Application Contract:  <pinned version>
Kernel Contract:                <pinned version>
Model Contract evidence:        mct_<hash>
Integration/Eventing Contract:  <pinned version; only when the consumer uses Eventing>
External Connection Contract:   <pinned version; only when the consumer configures External providers>
```

That `mct_*` is not automatically the cross-environment application compatibility identity. Model Registry versions are monotonic **inside one environment**, and an `mct_*` manifest contains those environment-local versions plus the complete published Registry snapshot. Staging and production may therefore have different valid `mct_*` IDs while exposing the same application-relevant model semantics.

When an application release must be compared across environments, the stable compatibility identity must pin semantic identity rather than accidentally pinning environment-local representation. A downstream consumer should pin:

```text
Identity Application Contract version
+ Kernel Contract version
+ Model Semantic Fingerprint
+ Integration/Eventing Contract version when that consumer uses Eventing
+ External Connection Contract version when that consumer configures External providers
```

The Model Semantic Fingerprint is content-addressed over the selected application models' stable `key + schemaHash`, sorted by model key. Environment-local Model Registry `version` and the environment-wide `mct_*` revision ID are deliberately excluded. Each environment still retains its own immutable `mct_*` as exact deployment/code-generation evidence, and that environment-local contract must contain model identities matching the accepted semantic fingerprint.

A platform operator surface such as LifeSpace Console additionally pins the two Platform Admin companion contracts:

```text
Identity Platform Admin Contract: 0.6.0
Core Platform Admin Contract:     0.3.0
```

The control-plane split is intentional. Adding Console governance capabilities must not force downstream business applications to repin their ordinary Kernel/Identity contract when callable business/authentication syntax did not change. Conversely, downstream applications and their Agents should not discover platform-admin capabilities merely by consuming their ordinary application contract.

Do not create a separately hand-maintained contract repository.

## Integration / Eventing Contract

`apps/core/integration-eventing.openapi.yaml` is the canonical public Eventing contract and is currently version `0.3.0`. It owns Webhook Endpoint/Event Subscription management, delivery diagnostics/test-send, the signed reference-only ordinary-record change payload, `endpoint.test`, required `X-LifeSpace-*` headers, HMAC-SHA256 signature representation and at-least-once delivery semantics.

It does **not** own ordinary-model Change production, model mutation semantics or a separate authorization model. The same Core Worker remains authoritative for Endpoint/Subscription state, Application × Model Access, Data Grants, subscriber Service Principal/application eligibility, Queue delivery and current revocation. Splitting the contract lifecycle therefore does not split the runtime or create another truth source.

Runtime-only consumers omit this contract. Eventing consumers pin `Integration/Eventing 0.4.0` independently so future Eventing representation changes do not force unrelated Runtime consumers to repin Kernel, and vice versa.

## External Connection Contract

`apps/core/external-connection.openapi.yaml` 0.4.0 is the canonical public setup/lifecycle contract for a product that lets a Space manager connect provider-authoritative data. It is intentionally separate from both the business-facing Kernel and privileged Model Control Plane. Console is the first proving client; ALOHA, HomeMew and future applications may implement the same journey directly.

The contract owns Provider capability descriptors, Dynamic Connection CRUD, bounded Provider Resource discovery, bindable published External business definitions, binding create/reactivation, binding list, local latest-schema inspection, read/write ceiling update, disable and schema refresh. Local schema inspection is protected by the same direct-User Space-management boundary, reads the stored snapshot without Provider I/O, and is not runtime execution authority; runtime clients continue to use Space Discovery. Connection setup requires direct User `spaces:manage` plus current Space `manage`; delegated Actors cannot configure it. The client supplies Provider credential material only on create/rotation, never a credential reference. Core generates `cnx_*`, stores only secret-free metadata/opaque reference, and routes by `providerKey` to a provider-specific private Adapter; that Adapter owns per-Connection encrypted credential persistence. A Connection alone grants no Runtime/Application/Data Authority. Connection and Definition access are both hard ceilings over binding write capability; Connection downgrade also narrows attached write bindings in D1.

The independently versioned private `apps/core/external-connection-adapter.contract.json` defines Core→Adapter management calls. It is not application-callable. Provider-specific Service Bindings/transport secrets and Adapter vault keys are deployment-owned; Core cursor HMAC uses a separate `EXTERNAL_CURSOR_SECRET`. Static/deployment-managed Provider credential maps and Source-provisioning routes are deliberately absent; test/staging tokens are inputs to this same public Dynamic Connection flow, not a second credential system.

## Platform Admin control-plane contract

The Platform Admin contracts are first-class canonical contracts, not undocumented internal endpoints. They live beside the owning service implementation, have explicit versions, and are covered by service CI.

They are companion contracts rather than alternative service implementations: the routes execute in the same Identity/Core Workers, but their consumers, authentication requirements and compatibility lifecycle are distinct from ordinary application clients.

Normative rules:

- `apps/identity/platform-admin.openapi.yaml` and `apps/core/platform-admin.openapi.yaml` are the only editable OpenAPI sources for the new Console control plane.
- Identity Platform Admin is `0.5.0`; Core Platform Admin is `0.3.0`. Their versions advance independently when each service's admin syntax changes.
- Console privileged operations use the dual identity model from `docs/permissions.md`: a controlled server-side executor plus `X-LifeSpace-Actor-Token` carrying the dedicated short-lived human actor proof.
- The actor proof is not a reusable general user credential. Identity issues it only from an ordinary authenticated LifeSpace user session after current `platform_administrators` assignment checks, and the proof is bound to `purpose=platform_admin_actor` with a maximum five-minute lifetime.
- Bootstrap administrator-assignment routes are included only as provisioning/break-glass control-plane syntax. The bootstrap secret is never a Console runtime credential.
- Core's Console Model Admin paths reuse the Model Control Plane request/response schemas rather than authoring a second Model Definition contract. The Model Control Plane owns governance wire syntax; the Platform Admin contract adds the human-proof/audit profile.
- Read-only User/Access-principal and Space/member/Grant inspector surfaces remain control-plane-only. They do not create ordinary user/Space permissions.
- One-time `lsa_*`, `lsp_svc_*` and `lsp_agt_*` plaintext fields remain write-only contract data; legacy `lsp_pat_*` is accepted input only and are never returned by list/read surfaces.

A Console release should pin the ordinary contracts it needs for normal profile/session/model metadata reads plus explicit Platform Admin versions. The future `apps/console` build must not call an unversioned undocumented admin route.

## Model Control Plane contract

Model Registry governance is a first-class control plane rather than ordinary Runtime syntax. `apps/core/model-control-plane.openapi.yaml` is the canonical wire contract for service automation that validates, publishes, retires or inspects Model Definitions/Model Contract revisions. It also explicitly contracts the optional `/api/v1/model-admin/ai/proposals*` lifecycle so staging-verified production behavior cannot exist outside contract ownership.

The Model Control Plane does **not** redefine Model Definition semantics. `docs/model-definition-spec.md` plus the Core validator/Registry remain the semantic authority; the control-plane OpenAPI defines request/response representation around that authority. AI proposal generation is optional intelligence and cannot bypass normal validation, compatibility classification or publication.

Non-interactive service automation continues to authenticate as a service principal with `models:manage`. LifeSpace Console uses the same underlying Model Registry routes but adds the separate Platform Admin human actor proof and pending -> success/failure audit profile. Human actor proof is therefore an interactive governance overlay, not a new baseline requirement for CI/automation.

A model-governance consumer pins `Model Control Plane 0.2.0` independently from `Kernel 0.32.0`; an ordinary application that never administers models does not need to pin or discover the Model Control Plane.

## Model-driven generation

Publishing an ordinary model is sufficient to derive its standard CRUD/query/action contract surface from the Model Registry and Generic Runtime semantics.

The generator owns model-derived:

- concrete Space model collection/item paths;
- request/response schemas;
- server-default semantics;
- field constraints;
- relation identifiers;
- model-owned canonical ordinary-record reference-label semantics;
- declared search/filter/range/sort/cursor parameters;
- lifecycle/version fields;
- workflow action paths;
- Action semantic-input schemas plus technical mutation/concurrency annotations;
- Capability-specific additions registered deterministically by the Capability.

Current Capability contributions include Temporal computed/query/occurrence/action surfaces and Calendar timed/all-day/dual-window query semantics.

AI Admin never edits OpenAPI directly. It proposes Model Definitions; normal validation/publication drives contract generation.

## Immutable Model Contract Revisions

Every successful Model Registry publish or retire operation atomically activates a concrete Model Contract Revision.

A revision contains:

- a manifest of model key, model version and schema hash;
- generated concrete OpenAPI paths/schemas;
- a generated JSON Schema bundle;
- immutable creator/timestamp evidence.

Its identity is content-addressed:

```text
mct_<sha256(canonical(manifest + openapi + jsonSchema))>
```

The content hash does **not** include the mutable Registry revision counter. If the active model contract later returns to exactly the same content, the same immutable `mct_*` artifact is reused. `model_contract_state.registry_revision` separately records which Registry mutation currently activates that artifact.

Because the manifest includes environment-local Model Registry versions and the complete published model set, `mct_*` is exact immutable **environment contract evidence**, not by itself a promise of one globally identical revision ID across staging, production or other independently evolved registries. Stable cross-environment compatibility must be expressed using the semantic identity that actually needs to remain invariant.

Registry mutation and contract activation are one D1 transaction guarded by the global Registry revision/mutation token. Core must never commit a model publication while leaving the active contract on the previous model set.

If a migrated environment has a Registry state but no active contract pointer, first contract read may initialize the matching revision. Initialization is Registry-revision guarded and cannot overwrite a concurrent publication.

A code-owned Model Contract generator change may also change the contract bytes while the published Model Registry itself is unchanged. In that case `getOrCreateActiveModelContract()` deterministically regenerates the snapshot, preserves the current stable Registry revision, inserts/reuses the new immutable `mct_*` revision, and atomically reconciles the active pointer. Historical `mct_*` revisions remain immutable. A generator-only contract evolution therefore does not require a fake Model Definition publication or schema migration merely to refresh the active contract evidence.

## Kernel Contract

The Kernel OpenAPI is intentionally explicit and comparatively stable. It currently covers:

- health/status and authentication-facing Core principal behavior;
- single-Space and cross-Space Runtime Discovery capability previews;
- authorized source-field-aware Relation Target Lookup for generated clients;
- bounded source-field-aware Reference Resolution/Hydration for existing relation IDs;
- User -> Agent Delegation lifecycle and governed Change History;
- Space, Membership, Space Person-facing membership operations and invitations;
- Space avatar replacement/public reads;
- Data Grant lifecycle and target syntax;
- governed Change History as a bounded record-scoped collection.

Model Registry administration and immutable Model Contract governance are intentionally absent from Kernel 0.32.0 and live in the Model Control Plane contract instead. Eventing representation is likewise absent from Kernel 0.32.0 and lives in Integration/Eventing 0.1.0.

Kernel 0.13.0 defines these Data Grant targets:

```text
resourceType=space, resourceId=null
  whole-Space authority; may authorize Kernel Space surfaces and ordinary model fallback

resourceType=model, resourceId=<published modelKey>
  model-collection authority; only Generic Runtime operations for that model in the source Space
```

Omitting `resourceType/resourceId` when creating a Grant remains backwards compatible with the pre-0.13 whole-Space behavior. Model collection targets are Kernel syntax because they govern authorization around generated model routes; the generated model CRUD schemas themselves still belong exclusively to `mct_*`.

Kernel 0.15.0 historically introduced the current Eventing resource semantics. Kernel 0.31.0 removes their wire representation from the Kernel contract only; the same Core Worker, authorization and delivery semantics remain authoritative and are now described by Integration/Eventing 0.1.0.

### Runtime Discovery

Runtime Discovery is a current capability projection, never an authorization proof.

```text
GET /api/v1/spaces/{spaceId}/_discovery
  -> given one known Space, return currently effective model/query/action metadata

GET /api/v1/me/_discovery
  -> across all currently reachable source Spaces, return only Spaces with at least one effective model capability

GET /api/v1/spaces/{spaceId}/_discovery/models/{modelKey}
  -> use the Space only as a current visibility gate, then return static semantics for one visible model identity

GET /api/v1/me/_discovery/inventory
  -> return compact request-current Space/model visibility edges plus de-duplicated coarse model facts

POST /api/v1/spaces/{spaceId}/_reference-resolutions/{modelKey}/{fieldKey}
  -> under current source-model read authority, hydrate a bounded existing-ID list into minimal labels or opaque unavailable results
```

Both surfaces use the same live authority intersection: verified Execution Context, credential scope, Application × Model Access, Principal current membership/Data Grant, the explicitly selected current Delegation when Principal and Actor differ, and published model access/capability restrictions. Execution always rechecks current authorization and record/action rules, so membership, Grant or Delegation revocation takes effect on subsequent requests.

Kernel `0.19.0` additionally exposes each visible model's declared static `defaults` in the same discovery projection. These values describe server-owned create semantics: when a caller omits a field with a declared default, Generic Runtime applies and validates that default before required-field validation; an explicit caller value wins and is validated normally. Dynamic clients can therefore distinguish `required with server default` from `required and caller must supply` without hard-coded Task/Event/Wish knowledge.

Kernel `0.20.0` separates **Action semantic input（动作语义输入）** from **concurrency metadata（并发元数据）**. `action.input.fields` contains only caller-owned domain/semantic inputs. An Action with no domain input therefore exposes an empty field list even though execution still requires optimistic-concurrency evidence. Technical mutation evidence is declared separately:

```json
{
  "input": { "fields": [] },
  "concurrency": {
    "strategy": "record-version",
    "required": true,
    "transport": { "in": "body", "name": "version" }
  }
}
```

`record-version` means the caller must execute against the current common resource-envelope version and stale evidence remains a `VERSION_CONFLICT` deny path. The `transport` object tells generic clients where that evidence is carried on the current HTTP wire representation; it is not a business field and must not be rendered as ordinary Action input. A client may resolve the current record version from the normal record read surface immediately before execution, or bind an already-known current version from its own state. Future transport cleanup may move this evidence to another HTTP location without redefining the Action's semantic input.

Generated Model Contract revisions carry the same distinction. Action request schemas may still include the current body `version` for wire compatibility, but that property is marked `x-lifespace-input-role: concurrency`, and the Action operation exposes the corresponding `x-lifespace-concurrency` annotation. Runtime Discovery, generated `mct_*` evidence and execution-time stale-write protection must remain aligned.

The cross-Space response is deliberately minimal but human-readable: each already-reachable Space entry contains stable `spaceId`, the current `spaceName` label and effective model metadata. The label is a bounded Runtime Context Projection so generated clients can identify an authorized Space without a second adapter-specific lookup. It does not expose kind, timezone, membership roles, owners or members and does not grant Space-management authority. The single-Space discovery response carries the same label only while at least one effective model capability is visible; otherwise `spaceName` is `null`. Clients that need actual Space administration/detail continue to use the normal Space APIs under their separate authority.

Kernel `0.23.0` extends this projection with relation-target resolution. A relation field's stable structural semantics remain in Model Definition / generated JSON Schema (`targetModel` + cardinality); Runtime Discovery adds whether the current relation kind has a generic target lookup. For `person` / `person_list`, `GET /api/v1/spaces/{spaceId}/_relation-targets/{modelKey}/{fieldKey}` returns only active Space Person `{id,label}` references under the caller's current source-model read authority, with bounded search and cursor pagination. The result does not expose membership roles/global user IDs and does not establish mutation authority: create/update policies and relation integrity are rechecked when a write executes. Dynamic relation targets are therefore never serialized as static JSON Schema `enum` values.

Kernel `0.29.0` extends the same relation projection to `record` / `record_list`. Each target Model owns one canonical `referenceLabel` semantic (`field`, bounded simple `template`, or stable record-ID fallback when omitted/blank). The label is projected consistently into Runtime Discovery/static detail, Relation Target Lookup and Batch Reference Resolution. Ordinary-record lookup/resolution requires current source-model read authority **and** current target-model read authority, so a source relation never becomes a label-disclosure side channel.

Kernel `0.25.0` also exposes a bounded `capabilityBindings` object on each discovered model. `capabilities` remains the backwards-compatible inventory of enabled standard Capability names. `capabilityBindings.calendar` carries only the canonical model-field roles already declared by the published Calendar Capability mapping (all-day marker, timed start/end, timezone fields, all-day date range and optional attendee field). Generic clients may use those roles to understand mutually exclusive timed/all-day shapes without guessing Event field names. Core execution remains authoritative for Calendar validation, and the projection deliberately contains no renderer/widget/layout instructions.

Kernel `0.26.0` adds the progressive **Static Semantic Plane** at `GET /api/v1/spaces/{spaceId}/_discovery/models/{modelKey}`. The Space participates only in the request-current visibility check. On success the body contains static model semantics—not Membership, Grant, Delegation or effective-access state—and is stable for the returned `(key, version,schemaHash)`. Missing and currently non-discoverable models intentionally use the same opaque 404 so semantic-detail lookup does not become a model-existence side channel. Every actual CRUD/query/Action still rechecks current authority.

Kernel `0.27.0` adds the compact **Dynamic Visibility Plane** at `GET /api/v1/me/_discovery/inventory`. It uses the same live authority intersection as aggregate Discovery, but materializes coarse static model identity/display/Capability/Action facts only once and represents each reachable Space as minimal `modelKey + effective access` edges. Heavy fields/defaults/query/action-input/Capability-binding semantics are deliberately omitted and loaded only when needed through the deterministic 0.26 semantic-detail path template. This prevents `S × M` duplication from becoming the default Agent/LLM context while preserving the existing full Discovery surfaces for compatible consumers. Cached positive inventory is never execution authority.

The Kernel contract must never be used as a second hand-maintained description of ordinary business models. A new ordinary model must not require an edit to `apps/core/openapi.yaml`.

The Platform Admin split also means Console-only governance syntax does not automatically become downstream Kernel syntax. If a future admin capability genuinely becomes a normal application-facing Kernel feature, that transition must be explicit and versioned rather than achieved by merely pointing an application at the admin contract.

A Kernel behavior change is versioned independently from model publication. The Phase-3 contract split moved Core from the Phase-2 `0.11.0` combined-domain contract to Kernel `0.12.0`; Kernel `0.13.0` added backwards-compatible model-collection Data Grant targeting for external integrations; Kernel `0.14.0` introduced generic Eventing; Kernel `0.15.0` separates shared Webhook Endpoint transport/signing from model/event subscription filters; Kernel `0.16.0` adds owner-only logical Space close; Kernel `0.17.0` adds Agent Delegation/governed Change; Kernel `0.18.0` adds cross-Space current-principal Runtime Discovery; Kernel `0.19.0` exposes authoritative Model server defaults through Runtime Discovery while keeping default application in Generic Runtime semantics; Kernel `0.20.0` separates Action semantic input from optimistic-concurrency metadata without changing the current body-based concurrency transport; Kernel `0.21.0` moves Space invitation bearer tokens from URL paths to JSON request bodies as a Candidate/Public security migration without changing invitation lifecycle semantics; Kernel `0.22.0` adds ordered multi-field Generic Query sorting and Agent-readable canonical field titles across Runtime Discovery and generated model contracts; Kernel `0.23.0` adds source-field-aware Person Relation Target Lookup; Kernel `0.24.0` adds minimal current `spaceName` Context Projection; Kernel `0.25.0` adds bounded standard Capability field-role bindings; Kernel `0.26.0` adds progressive single-model static semantic detail; Kernel `0.27.0` adds the compact current capability inventory.

## Contract publication and downstream ownership

Canonical platform contracts are owned by the service OpenAPI files and immutable Model Contract revisions listed above. LifeSpace publishes platform contract identity and reproducible model-contract evidence; it does not maintain consumer-specific integration profiles, handoff bundles or release pins in this repository.

A downstream application may generate or check in its own SDK/types/snapshot from an explicit compatible LifeSpace contract version or immutable `mct_*` evidence. That generated artifact belongs to the consumer repository and must not become a second editable source of truth.

Consumer compatibility acceptance is one-way: applications decide when to adopt a LifeSpace release. A consumer pin or release milestone never blocks a compatible LifeSpace platform release.

## Runtime and downstream pinning

Production Core resolves the active Model Registry at runtime. Applications do not silently consume that moving Registry as their build or release compatibility contract.

A concrete generated client/handoff may pin an immutable environment contract revision as a reproducible build input:

```text
Kernel Contract:         <version>
Model Contract evidence: mct_<hash>
```

For a release that must move across independently evolved environments, compatibility is instead pinned to the stable application-relevant semantics, for example:

```text
Identity Contract:          <version>
Kernel Contract:            <version>
Model Semantic Fingerprint: msf_<hash>
```

The target environment must then prove that its own active immutable `mct_*` contains the selected models with exactly that semantic identity. Equality with another environment's `mct_*` is required only if the release deliberately defines global Registry/version identity as part of its contract; it is not the default assumption.

Pinning an old Model Contract Revision is contract evidence and a reproducible code-generation input; it is **not** a promise that arbitrary future breaking active-model changes remain runtime-compatible forever.

Therefore:

- additive compatible model versions must preserve clients built against the compatible earlier revision;
- a semantic fingerprint change for an application-consumed model requires an explicit downstream compatibility decision before production promotion;
- a breaking model publication requires an explicit downstream migration/rollout strategy before activation;
- model retirement requires confirmation that dependent applications/integrations no longer rely on that model;
- future AI Admin diff/publish gates must surface affected Application × Model access and pinned dependency evidence before destructive activation.

Where genuine simultaneous incompatible runtime versions are later required, that must be introduced deliberately through versioned routing/storage semantics rather than pretending an old contract snapshot alone provides runtime compatibility.

## Downstream applications

Downstream applications must depend on explicit compatible ordinary contract artifacts/semantic release identities. They must not fetch an unversioned latest model contract during normal builds and must not consume Platform Admin contracts unless the application is explicitly an approved platform-operator surface.

For Coding Agents and repository-local development, an application may check in or generate a read-only snapshot containing the exact Kernel/model contract evidence it consumes. Such snapshots are generated artifacts and must not be edited manually.

LifeSpace Console is different: it is a platform-operator application. Its artifact set should include explicit pinned Identity/Core Platform Admin contract versions in addition to the ordinary Identity/Kernel contracts it uses for login/session/model reads. Its Space-scoped External Data setup UX nevertheless consumes the same External Connection public contract as ordinary applications rather than privileged Platform Admin syntax.

## Compatibility

- Published Model Definition versions are immutable.
- Model changes require explicit compatibility classification: `initial`, `compatible` or `breaking`.
- Additive compatible changes may remain on the stable modelKey-addressed Runtime surface only when earlier compatible clients remain valid.
- Breaking request/response or behavior changes require an approved downstream migration/versioning strategy before activation.
- Model retirement is an explicit lifecycle action and does not delete historical Model Definitions or Model Contract Revisions.
- Kernel deployment and package publication are coordinated where Kernel behavior changes, while model-only publication can create a new `mct_*` revision without a Worker code deployment.
- A deterministic Model Contract generator change may reconcile a new active immutable `mct_*` revision against the same stable Registry revision; this is contract evolution, not a reason to synthesize a fake model publication.
- Platform Admin contract compatibility is evaluated separately from ordinary downstream contracts; admin-only additive syntax does not itself require a Kernel/Identity application-contract version bump.
- Planned models/endpoints/fields must be clearly distinguishable from published/active ones before clients are allowed to call them.

## Required checks

Changes to public or control-plane API behavior should fail CI when canonical inputs, generated contracts, implementation and selected publication artifacts drift. Stable Public code-owned OpenAPI additionally passes a schema-aware backward-compatibility comparison against generated accepted evidence; this is intentionally narrower than the full OpenAPI sanity checks and does not apply Stable representation rules to Candidate/Experimental surfaces.

Metadata-platform checks include:

- Kernel OpenAPI contains only explicit Kernel surfaces and rejects ordinary/generic model paths;
- External Connection OpenAPI contains only the Space-scoped Dynamic Connection product setup surface, never returns `credentialRef`/Provider plaintext, and rejects any parallel static/deployment-managed Provider credential provisioning surface;
- Identity/Core Platform Admin OpenAPI contains the implemented Console control-plane routes and explicitly requires the dual actor/executor boundary where applicable;
- Platform User/Space Inspector contracts remain read-only and do not imply ordinary authorization;
- platform-managed secret creation remains one-time/write-only and list/read contracts never expose plaintext or hashes;
- Data Grant contracts preserve whole-Space compatibility and explicitly validate model-collection target semantics;
- Runtime Discovery checks preserve current authority intersection, preview-only semantics, Agent Delegation narrowing, authoritative Model defaults, Action semantic-input/concurrency separation, progressive static-detail opacity, compact inventory de-duplication/boundedness and the cross-Space no-detail-leak boundary;
- Eventing contract checks preserve model-agnostic event types, Endpoint/subscriber binding, shared one-time signing-secret behavior, model/event filter separation and reference-only payloads without copying ordinary record schemas;
- Model Definition validation;
- deterministic schema hashing;
- deterministic OpenAPI/JSON Schema generation;
- server defaults remain aligned between Runtime, AI draft generation, Runtime Discovery and generated model contract;
- Action request schemas/annotations remain aligned with Runtime Discovery concurrency metadata and execution-time stale-write protection;
- Capability contract contributions remain aligned with Capability Runtime/query semantics;
- canonical modelKey Runtime paths remain isolated under `/models/{modelKey}/records`;
- no duplicate model-derived operation IDs/schema names;
- content-addressed contract snapshot reproducibility;
- atomic Registry revision + active contract mutation;
- application semantic fingerprint reproducibility and target-environment semantic compatibility where a cross-environment release identity is declared;
- Generic Runtime behavior matching generated constraints;
- compatibility/retirement dependency gates before production use.


### Agent-ready contract split — 0.6.0 / 0.17.0

Identity Application Contract `0.6.0` owns Agent identity (`agt_*`) and trusted-application issuance of short-lived `purpose=delegated_agent` execution JWTs whose audience is Core only. Core Kernel `0.17.0` owns User -> Agent Delegation current state, Delegation-bounded Runtime Discovery/authorization and governed Change History. Identity does not read Core Delegations; a valid Agent JWT is therefore necessary but never sufficient authority. Core rechecks the mutable Delegation and all existing authorization layers at execution time. Existing accepted downstream tuples remain pinned evidence and must not be silently rewritten merely because the platform publishes a newer compatible contract.


## Canonical Query discovery authority

Runtime Discovery `query.canonical` and each immutable generated Model Contract expose the same metadata-derived Canonical Query descriptor: invocation, searchable fields, typed filter targets/operators, ordered sort, pagination limits and opaque cursor bindings. Consumers must use that descriptor instead of selecting between Generic/Standard and Capability Query modes.

The remaining GET parameter and Capability Query fields in Runtime Discovery are deprecated compatibility metadata. They may guide migration of an existing caller, but they are no longer an independent semantic authority.

- Kernel 0.45.0 adds transport-independent `arq_*` Authorization Request lifecycle endpoints. Request creation is non-authorizing; the trusted adapter/workflow supplies `principalUserId` as identity context (never as Authority or an LLM argument), Confirm/Deny bind the decision to that same User, and Confirm reuses atomic Delegation issuance with current Authority checks. No separate User Proof/token exchange is introduced.
- Kernel 0.46.0 adds first-class non-atomic ordinary-model Bulk mutation through generated Model Contracts. `/models/bulk` is a bounded 1..20 transport/performance grouping with independent per-item results and `blk_*` correlation; existing `/models/batch` remains atomic `cgs_*` ChangeSet semantics.

## Kernel 0.50.0 / Semantic Relation contribution（开发中）

Kernel discovery gains governed outgoing predicates and explicit Native-only relation execution capabilities. Relation CRUD/query and the extended unified Batch belong to generated immutable Model Contracts. One canonical generator applies the contribution before hashing on both publication and active reconciliation. Batch adds relation_create/relation_delete, clientRef and atomicConsistency; omitted atomicConsistency preserves existing atomic Batch behavior, false returns independent item results. Existing models/bulk remains compatible. Full request/response/error schemas and hydration fields are projected mechanically. External endpoints and cross-store atomicity are not advertised. Production documentation remains tied to actual deployed SHAs.


## Kernel 0.51.0 / Identity 0.12.0 / Recurrence（开发中）

Kernel semantic Discovery adds recurrence_rule and Person/Record entity_ref field types, their closed valueSchema and Recurrence capability bindings. The canonical immutable Model Contract generator projects full value schemas, conditional creation requirements, Recurrence role metadata and the generated Task skip Action. Task baseline convergence is additive (subject/immutable read-only occurrence identity/skip Action); prior immutable revisions remain available. Strict generated clients should pin a compatible new Kernel/Model revision and handle new structured types. Identity 0.12.0 adds only the internal set-wise recurrence-roots status/scope projection. Deployment and production consumer pins are not advanced by this development change. See [recurrence.md](./recurrence.md).

### Kernel 0.53.0 · File / Upload Capability

Native `file` / `file_list` values are stable `fil_*` identities whose bytes remain outside ordinary typed Record storage. File transfer uses bounded `upl_*` sessions and short-lived R2 signed URLs. External `file_ref_list` keeps Provider-owned reference semantics; an External field may separately advertise upload capability while remaining unavailable to ordinary Record mutation. Consumers must never persist upload/download URLs as File identity.
## Explicit Web mailbox authorization amendment (2026-10-25)

Identity 0.13 adds an authenticated user's explicit Application-scoped mailbox login authorization. This is a deliberate Authority grant, not a verified contact field or implicit account merge. Access still verifies the actual Web identity. Existing principal conflicts are denied. See docs/application-authentication.md for scope, revocation, API and rollout rules. In development; not deployed to Production.
## 2026-10-26 correction: unified Access links

The Identity 0.14/schema 13 account-link contract supersedes the earlier 0.13 mailbox-grant wording. Both entry points write `access_principals`; pending declarations grant no token and ordinary login resolves verified issuer/subject only. GET settings projects code-linked and email-prelinked state uniformly. See `application-authentication.md`. Not deployed by this correction.


## Core Platform Admin 0.8.0 — MCP Server current-state governance (Staging candidate)

MCP Server is a directly editable current configuration, not a published immutable artifact. Core stores one configuration, enabled flag, internal optimistic revision and platform-admin audit per mcp_* Server. Only create/list/get/update remain; Draft/Publish/revisions endpoints are retired. Configuration selects published ordinary Model operations and optional separate Kernel person_directory operations; it never grants underlying Space, Model or User authority. Each operation is evaluated against current Core semantics and authority by future MCP Adapter runtime. Planned stable external URL is https://core.aisr.online/mcp/{serverId}; no /v1/ URL segment or user-selected key. Contract source: apps/core/platform-admin.openapi.yaml 0.8.0; Schema 78 migrates existing Schema 77 data by preserving effective published configuration and disabling draft/withdrawn entries.


### Generic Operation Projection 0.3.0 — targeted discovery (candidate)

`GET /api/v1/spaces/{spaceId}/_discovery/operations` accepts optional exact `modelKey` and `operation` query filters; operation requires modelKey. Omission preserves the full catalog. Invalid/duplicate parameters are rejected (400); unavailable matching operations return an empty catalog, without disclosing why. Filter before live authority reads, provider binding access and schema projection. This is the same protocol-neutral current-state discovery contract, useful for any generic consumer resolving a known operation without fetching unrelated schemas. The existing invoke selector and canonical checks remain unchanged. No cross-request authority cache, new authority concept, or MCP-specific tool naming in Core. Deploy compatible Core before the optimized Adapter for actual latency improvement; an older Core ignoring filters can still safely return the full current catalog to an Adapter that selects the exact requested tool.

Candidate Core Kernel `0.55.0` adds the Space member Model Access Ceiling GET/PUT/DELETE management contract; Core Platform Admin `0.9.0` exposes the privileged companion using the same service and Kernel request/response schemas. Native and External business keys share one representation; provider/registration identity is not an authority dimension. Both versions are additive; immutable model contracts and External/Identity companion contracts unchanged. Not deployed until verified release.

### Standalone Semantic Relation endpoint selectors (development candidate)

The existing standalone relation create/delete/get/query HTTP contract described in `docs/semantic-relations.md` accepts an optional `X-LifeSpace-Target-Delegation-Id` only alongside the current source `X-LifeSpace-Delegation-Id`. This is a protocol-neutral additive selector for the existing relation operation; no change to model definition, immutable single-scope Delegations or ordinary record input contract. Both endpoints are independently authorized; mutations audit both chains in one Change and reads conditionally consume both chains before disclosure. Pair query requires both full endpoint references. This candidate does not expose the selector to OAuth exact-operation execution or Batch; those are separate acceptance gates.

## Account 0.9.0 candidate · Space encryption management

Account adds same-origin GET Space wrapped config and CSRF-protected POST initialize/rewrap with exact confirmation target and envelope-only body, mapping to Core GET/POST/PATCH under existing current user authority. Core alone verifies Owner and revision. No password, raw key, new scope or persistence. Client assets are built locally; not deployed.

## OAuth Native homogeneous Batch projection / 批量写入（开发候选，未部署）

Issue #665: Batch is an existing Core-owned Change primitive. Generic Operations 0.8 adds opt-in `batch_create`, `batch_update`, `batch_delete` descriptors for the current configured Native ordinary operation. Older catalogs are unchanged without opt-in. The immutable generated Model Contract's Batch variant is narrowed to one model and operation, with no body delegation selectors, clientRef or semantic relations. Core dispatches one existing `POST /models/batch`, preserving default atomic ChangeSet and explicit `atomicConsistency=false` independent outcomes, per-record attribution and grouped runtime I/O. Existing `/models/bulk` clients remain unchanged. The Adapter projects the schema and forwards one request; it has no authority engine.

Direct OAuth Agent authority and represented User authority remain distinct. Both require read+write scopes at execution, the selected Space, live enabled Server/operation, current Application × Model Access, current Grant and Policy. Represented execution uses only the signed request-wide selector for the exact base operation; a once-only selector or ancestor cannot authorize a multi-item batch (even non-atomic). Exact preview is non-consuming. Mixed model/operation, External/Person and semantic relation batches remain unavailable on this surface. The underlying canonical REST APIs retain their existing behavior. Staging integration, CI and separate production approval remain required.


## Content capability candidate (not deployed)

Core Kernel candidate 0.60.0, Generic Operations 0.9.0 and Platform Admin 0.13.0. Native Model opt-in publishes per-Model Content routes and schemas via immutable model contracts; six Content operation selectors are additive to the existing Generic Operations / MCP Server configuration contracts. Existing Server selections are not expanded by default. Production versions remain as recorded in the deployed capability guide.


## Kernel 0.61.0 candidate · Native entity reference query (#674)

Native `entity_ref` fields can opt in to Canonical Query `contains` with a closed tagged Person/Record operand. The Runtime Query target descriptor exposes `valueType: entity_ref` and `operators: [contains]`; generated per-model contracts expose the operand only where the field is filterable. Existing GET filters and historical immutable revisions remain unchanged. Task adds `subject` to its filterable list in an additive Model Registry revision (schema 89); existing subject values and relations are retained. Source read authorization is unchanged; target retrieval is independently authorized. Not a Production release claim.


## Content v2 JSON storage (development candidate #677)

Keep the existing Content operation names, authority, parent lifecycle, entry identity/version and wire `type` + `value`. The generated input/response value schema is sourced from the Core-owned type registry; value unions use `anyOf` (type-discriminated create/entry branches remain `oneOf`) so future structured value shapes may overlap. Existing three kinds and payloads are unchanged. No user-defined runtime type registry, new content kinds, encryption or changes to independent ordinary Model storage. Schema 90 copies all entry/change/delegation history and derives canonical `value_json`; the temporary legacy text/link projections remain synchronized to support old Workers during migration-before-deploy and rollback while only the original kinds exist. `file_id` remains a relational projection for existing parent-bound file guarantees. Remove compatibility projections only in a subsequent migration after old Workers have retired; do not roll back to a pre-registry Worker after future kinds are written. CI, populated migration validation, staging and release acceptance are required before Production.


## Content JSON-only write bridge and File reference projection (development candidate #677 / #681)

Schema 91 adds the indexed content_file_links projection and content_json_entries view with transactional compatibility writes. Core uses only value_json as the authoritative payload, derives the existing single File reference from JSON, and uses the projection for hydration, download and File deletion protection. No per-entry D1 lookup; the conditional audit insert supplies mutation CAS evidence in the same D1 batch because INSTEAD OF writes do not report base-row changes. Old Workers may still read/write the three legacy columns. Their physical removal requires a later migration after the JSON-only bridge Worker is deployed and old instances have retired. Keep current wire shape and generated schemas. Shipped data-only type definitions move to apps/core/model-catalog/content-types.json, compiled once in isolate memory; trusted built-in normalization remains code-owned. This does not enable runtime publication, arbitrary schema execution, new kinds or retrieval. Governed runtime registration and immutable contract activation are #681; Retrieval is #679. No production claim.


## Content final JSON-only persistence (development candidate #677)

Schema 92 removes all three legacy payload columns and legacy synchronization triggers. Canonical value_json is non-null; active File links are projected from the JSON value in the same transaction, with parent-bound validation, existing lifecycle and indexed deletion guard. The schema-91 JSON-only view and conditional audit CAS remain compatible, so no intermediate Worker deployment is required. All historical migrations, immutable contracts and public operation schemas are unchanged. Production schema 86 has no Content Worker dependencies; Staging has deployed the schema-91 bridge. Verify the exact candidate in Staging before first Production release. Pre-bridge Content Worker rollback is incompatible with schema 92; schema-91 Worker rollback remains compatible. No runtime type publication or new kinds in this release.

## Kernel 0.62.0 / Recurrence policy and Change provenance (candidate)

Discovery adds optional field-role bindings and the declared Task target. The exact Create Change detail optionally returns immutable, platform-written `generationSource`; it enforces current source record read authority and does not add the field to collection responses. Task is an independent Model Contract revision with an optional writable expiresOn date (including ordinary Tasks), a new response enum value and guarded expired-state transitions, classified as breaking for pinned consumers. The automatic expire transition is internal and governed; no public Action or new Kernel endpoint is introduced. See [Recurrence](recurrence.md).
