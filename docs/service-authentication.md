## 2026-11-22 · Protocol-neutral model-bound File route (development candidate)

The post-Production model-bound upload and download aliases now delegate to canonical Core File permission/session checks without consulting MCP-specific Server/Agent registration from inside File business routes. Direct `lsp_agt_*` Agent credential execution remains restricted by its verified identity, scopes, Application Model Access, Space Grant and selected Delegation when present; a server enrollment tuple is not an additional Grant. OAuth MCP execution retains the transport-specific current Resource/Server, selected operation, exact path and represented User approval checks in the existing authentication/authority gate. Removing a duplicated File-handler MCP guard must **not** make the unbound File routes available to OAuth or bypass current OAuth grant narrowing.

## 2026-11-22 · Existing Agent identity with MCP adapter (candidate, not Production)

The Adapter may accept the existing `lsp_agt_*` Agent credential. Identity verifies active Agent and Application binding; Core does not require a second MCP Server enrollment tuple or invent an Agent identity. An authenticated Agent can connect without a Delegation and discover only currently executable direct rights. An explicit `dlg_*` is a selector, never authentication; Core validates its current delegation chain, Space and Agent association before execution and never falls back on independent rights when the selector fails. Current MCP Resource/Server operations constrain protocol exposure separately from effective Data Grants. The canonical Core handlers remain the only execution authority.

Account zero-Grant OAuth uses a verified pending request plus known `spc_*` / `agt_*` look-up for an Account User who manages that Space; it does not globally enumerate Agent identities or create an Agent enrollment, Data Grant, or Delegation. Actual User approval remains an independent Account step.

## OAuth MCP native File upload (candidate)

The Identity-signed execution context is unchanged. Core adds only exact selected-Space/model upload begin and completion routes; both require the current Server file_upload operation and write Scope. Represented execution requires a current matching approved timed or until-revoked Delegation; Core rejects once-only approval. The same application/Principal/Actor must complete the upload, and both phases revalidate current authority. Signed PUT URLs remain short-lived bearer credentials; clients transfer directly, never persist or log them, and cannot use them to mutate a permanent object. Existing REST file consumers remain unchanged.

## 2026-11-19 · OAuth MCP file read (candidate)

The Identity-signed OAuth execution context is unchanged. Core adds only an exact selected-Space/model/record file transfer route and checks the current Server `file_read` capability before execution. Represented execution requires a signed matching Delegation selector and current exact approved operation; ordinary Agent API credentials continue using existing canonical File API authority. No broad credential or User bearer substitution. Signed file-transfer URLs remain secrets; do not persist or log them. Trusted Agent MCP authentication/selection is an independent compatibility gate, not assumed by this candidate.

# Service and Automation Authentication

## Status

LifeSpace supports both opaque Service API Tokens and OAuth `client_credentials`. OAuth is not mandatory for owner-controlled trusted workloads.

Normal service syntax is part of the Identity application/user/service contract. Platform-wide cross-application service administration for LifeSpace Console is a separate Platform Admin control-plane surface.

## Credential modes

### Opaque Service API Token

Recommended for owner-controlled workflow automation, scripts, cron jobs, MCP servers and trusted backend automation:

```text
lsp_svc_<cryptographically-random-secret>
```

The caller sends it directly to Core:

```http
Authorization: Bearer lsp_svc_...
```

`lsp_svc_*` is the canonical prefix for every newly issued opaque Service API Token. Existing `lsp_pat_*` tokens remain accepted as migration credentials until each token is normally rotated or revoked. No database rewrite is required because Identity stores only the hash plus display metadata; both prefixes pass through the same current-state hash lookup, scope, expiry, principal/application status and revocation checks.

From the caller's point of view this remains one business HTTP request. Core recognizes the opaque token and asks Identity for current introspection through the internal service boundary.

### OAuth `client_credentials`

Recommended when a third party, enterprise policy or automatic short-lived credential rotation requires OAuth.

The service exchanges its OAuth client credential at Identity for a short-lived service JWT, then calls Core with that JWT.

Both modes normalize to the same `service` principal and the same Core authorization model.

## Effective service authority

A valid service credential does not grant arbitrary Space/model access.

Effective authority remains:

```text
verified service principal
∩ current credential scopes
∩ registered application scope ceiling
∩ service-principal maxScopes
∩ Application × Model Access
∩ current Data Grants
∩ model capability/policy
```

A service principal is never made a hidden Space member or administrator merely so it can call an API.

## Identity/Core ownership

Identity owns:

- service principals;
- opaque Service API Token hashes/metadata;
- OAuth client credentials;
- service JWT issuance;
- application scope ceilings;
- current credential/principal status.

Core owns:

- Data Grants;
- Application × Model Access;
- Space/model authorization;
- business execution.

Core must not duplicate Identity credential hashes or directly read Identity D1.

## Opaque token storage and lifecycle

Service API Token requirements:

- generate at least 256 bits of cryptographically secure random secret material;
- store only the token hash plus non-secret lookup/display metadata;
- return plaintext exactly once at creation;
- never return plaintext or hashes from list/get APIs;
- allow explicit label and scope metadata;
- allow `expiresAt = null` for owner-controlled trusted workloads;
- support immediate revocation;
- support service-principal disablement;
- support rotation by creating a replacement then revoking the old token;
- support per-token scope reduction;
- never allow an existing token to gain new authority merely because a service principal/application ceiling was later expanded;
- use separate credentials for staging and production.

A long-lived token is opaque rather than a long-lived JWT so revocation and scope reduction remain current-state decisions.

Credential `lastUsedAt` is operational usage metadata, not authorization or revocation evidence. Successful opaque-token introspection and OAuth token issuance may record it as best-effort asynchronous work after the authentication result is established; failure or delay of that metadata write must not change the authentication decision or keep the business request on a synchronous D1 write path.

## Core verification paths

Core has explicit authentication adapters that produce the same normalized principal context:

```text
RS256 user JWT
  -> local signature/claim/lifetime verification

RS256 service JWT
  -> local signature/claim/lifetime verification
  -> current Service Principal + owning Application eligibility through the internal Service Binding

opaque lsp_svc_* / legacy lsp_pat_*
  -> Identity introspection through internal Service Binding
  -> current token + principal state
```

For an already-issued service JWT, the locally verified token remains the signed source of its token-bounded claims, but it is not an authority lease for Service Principal or owning Application active state. Core must confirm those two current states with Identity before accepting the normalized service principal. Missing/inactive status denies the request; inability to establish required current status fails closed rather than falling back to the locally valid JWT.

Positive opaque-token or service-principal-eligibility caching is not part of the correctness boundary unless future measured performance work introduces a revocation-safe design.

### Passive Eventing subscriber eligibility

Normal Eventing Webhook delivery is different from an inbound Core API request: the subscriber does not present its `lsp_svc_*`, legacy `lsp_pat_*` or service JWT to LifeSpace for every outgoing notification. A stale Data Grant or subscription must therefore never become a substitute for current service identity state.

Core keeps only the stable subscriber `svc_*` reference. After current Core-owned Endpoint/Subscription, Application × Model Access and Data Grant checks pass, the Queue consumer performs a final current-state eligibility read against Identity through the existing authenticated Core -> Identity Service Binding immediately before any outbound Webhook attempt. The internal implementation route is:

```text
GET /introspection/v1/service-principals/{principalId}
X-LifeSpace-Internal-Secret: <Core/Identity internal secret>
```

Identity returns current eligibility and, for an eligible principal, its Identity-owned human-readable `displayName`. Eligibility still requires both the Service Principal and its owning registered application to be active. Missing/malformed principals are ineligible. The display name is presentation/audit metadata only: Core never treats it as authority and never accepts a caller-supplied service name as a substitute for the verified `svc_*` identity.

The same trusted metadata is carried by opaque Service API Token introspection. Core attaches it to the normalized service principal context and snapshots it into common audit presentation such as `createdBy.displayName` / `updatedBy.displayName` and Temporal occurrence attribution. The stable `svc_*` remains the audit identity. During a Core-first rolling deployment, an older Identity may temporarily omit this additive metadata; Core continues to authenticate the service and falls back to the stable ID until Identity is upgraded.

This endpoint is a private Core↔Identity runtime boundary, not ordinary application/service client syntax. It is not exposed as a downstream application API and does not by itself change the public Identity Application Contract. The externally observable authority result was already part of the service-disable semantics: a disabled Service Principal must not continue receiving platform-authorized work merely because another service retains stale cleanup state.

Failure semantics are deliberately asymmetric:

- explicit inactive/missing -> Core cancels and acknowledges that Eventing delivery without sending the Webhook;
- Identity unavailable/non-success/invalid response -> Core sends nothing, records a failed delivery attempt state without crossing the outbound boundary, and asks Cloudflare Queue to retry;
- no positive subscriber-eligibility cache or replicated Identity status is part of the correctness boundary.

The extra Service Binding + Identity current-state read applies only to deliveries that survive Core's own current authority checks. This preserves Identity as the status source of truth while avoiding a second service-principal-state store in Core.

## Opaque Agent API credential

A trusted application may issue an opaque `lsp_agt_*` credential for one stable `agt_*` identity. The credential authenticates exactly **Application + Agent Actor** and is accepted by Core through current Identity introspection. It is not a User credential, not a Service API Token, and does not grant Space/model/User authority by itself.

Two execution modes are intentionally distinct:

```text
Direct Agent
  lsp_agt_* -> Principal=Agent / Actor=Agent
  -> only the Agent's own current Data Grant / model authority may be used

User Delegation
  lsp_agt_* + explicit dlg_*
  -> Core resolves the current Delegation chain
  -> Principal=User / Actor=Agent
  -> the adapter never supplies principalUserId
```

Opaque Agent credential represented mode is deliberately limited to **User/Agent**. A `dlg_*` cannot use `lsp_agt_*` to turn the same credential into a Service/Agent or arbitrary Principal execution context. Direct Agent and represented User operations also cannot be mixed inside one batch, and all represented items in one batch must resolve to the same Root User Principal.

Identity owns the credential hash, Agent/Application binding, scope ceiling, expiry, last-used metadata and revocation. Existing credential scopes/expiry are reduction-only. Core owns Delegation, Data Grant, Application × Model Access and execution-time business Authority. Successful opaque Agent authentication adds one current-state Identity Service Binding read; represented execution adds one bounded Delegation-chain D1 read per business request/batch, not per item.

LifeSpace Console may create/list/reduce/revoke these credentials through Identity Platform Admin. Plaintext is returned exactly once by Identity, immediately sealed by the Console BFF into the existing <=60-second AES-GCM no-script reveal handoff, and is never returned to React as ordinary JSON.

## Delegated Agent execution is not service automation

An Agent acting under a user's authority uses a distinct execution context from a `service` principal. Identity registers a stable Agent identity (`agt_*`) inside an application context and may issue a short-lived Core-only JWT carrying `principal_type=user`, `actor_type=agent`, `actor_id=agt_*` and `purpose=agent_execution`. Core then intersects that credential with the user's current Space/model authority and an explicit current User -> Delegation.

The Agent token does not grant authority by itself, cannot be reused against Identity user-profile APIs, and does not turn the Agent into a Space member. Revoking the Core Delegation blocks later requests immediately even if the short-lived token remains cryptographically valid.

## `lsa_*` is not a service token

A trusted application credential:

```text
lsa_<random-secret>
```

authenticates a registered **application backend to Identity**. It does not represent a service principal directly to Core.

Typical application-owned identity flow:

```text
application backend resolves external provider identity -> usr_*
-> authenticates to Identity with lsa_*
-> receives short-lived app-scoped LifeSpace user JWT
-> user JWT calls Identity/Core
```

`lsa_*`, `lsp_svc_*`, legacy `lsp_pat_*`, `lsp_agt_*` and OAuth client credentials must never be exposed to browser/Mini Program/mobile client code.

See `docs/application-authentication.md` for the application and Cloudflare Access boundary.

## Self-service service-principal management

A trusted application backend may manage service principals inside its own application context through the normal Identity API:

```text
GET    /api/v1/service-principals
POST   /api/v1/service-principals
PATCH  /api/v1/service-principals/{principalId}

GET    /api/v1/service-principals/{principalId}/tokens
POST   /api/v1/service-principals/{principalId}/tokens
PATCH  /api/v1/service-principals/{principalId}/tokens/{tokenId}
DELETE /api/v1/service-principals/{principalId}/tokens/{tokenId}

GET    /api/v1/service-principals/{principalId}/oauth-credentials
POST   /api/v1/service-principals/{principalId}/oauth-credentials
DELETE /api/v1/service-principals/{principalId}/oauth-credentials/{credentialId}
```

The application cannot escape its own registered application context or exceed its scope ceiling.

## LifeSpace Console cross-application service administration

LifeSpace Console needs platform governance across registered applications. It must not accomplish this by borrowing the target application's `lsa_*` credential or by using the bootstrap secret as a normal runtime credential.

Identity Platform Admin `0.4.0` therefore exposes a separate cross-application control plane under:

```text
/internal/v1/platform-admin/applications/{applicationId}/service-principals*
```

Every request requires two independent proofs:

```text
Authorization: Bearer <Console lsa_* executor>
X-LifeSpace-Actor-Token: <purpose=platform_admin_actor JWT>
```

The Console executor must have `services:manage`. The human actor must be a currently assigned LifeSpace platform administrator and the actor proof must belong to the same Console application context as the executor.

This surface supports:

- list/create service principals for a target application;
- update display metadata/maxScopes/status;
- list/create/reduce/update/revoke opaque Service API Tokens;
- one-time token plaintext return;
- secret-free platform-admin audit attribution.

The target application's current `allowedScopes` remains a hard ceiling. The Console does not manufacture authority outside registered application policy.

## Platform-admin executor service principal

Core-owned Console administration uses a dedicated service executor rather than an `lsa_*` application credential because Core authenticates service principals.

The Console Core executor should be dedicated to the Console application and granted only the capabilities needed by the deployed Console, for example:

```text
applications:manage
models:manage
spaces:inspect
audit:read
```

It is paired with the same five-minute human actor proof used by the Identity control plane. Actor and executor application context must match.

This executor is platform-control authority only. It must not receive broad Space Data Grants or become a hidden member of every Space.

## Model Control Plane automation compatibility

Existing service automation with `models:manage` remains valid for non-interactive platform workflows and pins the independently versioned Core Model Control Plane contract rather than the ordinary Kernel contract.

When LifeSpace Console triggers model publish/retire, the Console additionally supplies the purpose-bound human actor proof so Core can attribute the operation to both:

- the human `usr_*` actor;
- the service executor.

Console-triggered mutations write pending audit evidence before Registry mutation starts, then finalize success/failure. Failure to create the initial audit record prevents mutation from starting.

This preserves existing CI/automation behavior without weakening interactive Console auditability.

## Workflow automation

For an owner-controlled workflow automation instance, use one Header Auth credential:

```text
Name: Authorization
Value: Bearer lsp_svc_xxxxx
```

Then call Core directly. No token-acquisition node is needed for opaque-token mode.

If OAuth `client_credentials` is deliberately chosen, configure the automation platform's OAuth2 credential normally and allow it to cache/refresh the short-lived access token rather than manually fetching a new token before every business request.

## curl and private scripts

Store the credential in an environment variable/secret manager:

```bash
curl "https://core.aisr.online/api/v1/spaces/spc_xxx/models/task/records" \
  -H "Authorization: Bearer ${LIFESPACE_TOKEN}"
```

Do not place a real token in shell history, repository files, workflow exports, Docker images or documentation.

## Device and delegated-user cases

A household display/device should use a dedicated narrowly scoped device credential policy. It must not reuse an administrator user token or general service token.

An Agent acting on behalf of a user should preserve delegated user authority. A permanent service administrator is not a substitute for user delegation.

## Revocation semantics

The following remove authority on subsequent requests:

- revoke an opaque token;
- disable its service principal;
- reduce token scopes;
- reduce application/service-principal ceilings;
- remove/reduce Application × Model Access;
- revoke/reduce a Data Grant;
- disable the registered application.

For OAuth service JWTs, **Service Principal and owning Application active status are current-state Authority**, not claims leased until JWT expiry. After either disablement commits, the next Core request authenticated by an already-issued service JWT must fail the Identity eligibility check even when the JWT remains cryptographically valid.

JWT lifetime may still bound changes to credential claims that are intentionally encoded into an already-issued short-lived JWT and are not separately classified as current-state Authority. This token-bounded behavior must never be interpreted to preserve a disabled Service Principal/application. Opaque tokens continue to use full current token/principal introspection on the next request.

For passive Eventing, Service Principal/application status is re-checked at the final queued delivery boundary rather than inferred from a previously created Data Grant or subscription. Principal disablement therefore stops subsequent normal Webhook delivery even if Grant cleanup partially fails. The revocation window is bounded by reaching that send-time gate; it is not extended by credential TTL or a positive Identity-status cache. If Identity cannot confirm current status, delivery fails closed and follows the Queue retry/DLQ policy instead of sending.

Re-enabling a Service Principal restores only Identity eligibility. It does not recreate a revoked token, Data Grant, Application × Model Access entry, Endpoint or Subscription; those independent authorities remain current-state requirements.

For the Console human actor, administrator assignment revocation prevents new actor proofs and Identity-owned admin calls re-check current assignment. Core does not duplicate that table; already-issued purpose-bound actor proofs expire within five minutes.

## Audit and secret handling

Platform/service audit may record:

- actor/executor identifiers;
- application/principal/token IDs;
- non-secret suffix/prefix/label metadata;
- operation, target, scope changes, result, timestamp and request ID.

It must never record:

- plaintext `lsa_*`;
- plaintext `lsp_svc_*`;
- legacy plaintext `lsp_pat_*`;
- OAuth client secrets;
- credential hashes;
- Authorization headers.

## Persistence

Identity migrations establish:

- application credentials;
- service principals;
- opaque Service API Tokens;
- OAuth service credentials;
- Cloudflare Access identity state;
- platform-admin audit;
- platform-administrator assignments.

Core migration `0026_platform_admin_audit.sql` adds Core-side platform-admin audit storage. Core continues to reference stable service principal IDs in Data Grants rather than individual token IDs. Eventing follows the same ownership rule: Core stores the subscriber `svc_*` reference but not a replicated Identity status column/table.

## Contract ownership

Normal service/application syntax:

```text
apps/identity/openapi.yaml
Identity contract 0.9.0
```

LifeSpace Console privileged service administration:

```text
apps/identity/platform-admin.openapi.yaml
Identity Platform Admin contract 0.2.0
```

Core Console administration:

```text
apps/core/platform-admin.openapi.yaml
Core Platform Admin contract 0.2.0
```

Downstream applications do not need to repin their business contract merely because the platform Console gains a new privileged administration endpoint. The Core-only Service Principal eligibility read used to enforce already-declared Eventing revocation semantics is likewise not application-callable syntax and does not by itself require a business-application Identity repin.

## Non-goals

- Permanent personal-user API tokens.
- Service/application credentials in browsers, Mini Programs or downloadable clients.
- Long-lived JWTs pretending to be revocable opaque tokens.
- Hidden Space membership for services or platform executors.
- Bootstrap secret as normal Console/service runtime authority.
- One universal service token reused across environments/workloads.
- OAuth as a mandatory indirection for every owner-controlled trusted service.


## Recurrence current-root projection / 周期计划身份复核（Identity 0.12.0，开发中）

`POST /introspection/v1/recurrence-roots` is internal Core-to-Identity traffic authenticated by the existing shared secret through the Service Binding. It accepts 1..40 already-enrolled User/Service/Agent root identities, checks current Application and identity/binding state and returns scope ceilings set-wise in one D1 batch. It issues no credential, Delegation or data Authority. Core intersects the enrolled scope ceiling with this fresh projection and its own current business authority. A credential used to enroll the Plan is not retained; application/principal disable and ceiling reduction still stop subsequent materialization. Preserve the canonical Core-first → Identity rollout. Recurrence generation fails closed while the new Identity projection is unavailable; accept the capability only after both services converge. The separate Task expiry transition consumes an already committed Task deadline, not an enrolled root or external service credential, and never calls this projection. Its narrow internal platform Principal/Actor cannot be selected through an HTTP request; see permissions.md.

## OAuth Resource Server execution scope / OAuth MCP 写入边界

Staging-only Native Agent Direct single-record create/update/delete is governed by
current OAuth read+write consent, exact selected Space and enabled MCP Server
operation, Application × Model Access, Agent Data Grant, Model capability/Policy
and optimistic concurrency. Identity issues at most 60-second execution JWTs; Core
rechecks live scopes on every request. Production and existing read-only clients
remain read-only. No implicit User Delegation, External write, batch or admin
surface is added. Contract projection and release details: `docs/identity-oauth.md`.

## 2026-11-12 · Console-owned OAuth admission (candidate)

CIMD and DCR public-client admission has one Console-managed Identity policy per environment; no runtime feature-variable or relay credential. Service client_credentials, machine credentials and all OAuth token lifecycles remain unchanged. Network and limiter deployment prerequisites are audited separately.


### OAuth current access snapshot (performance implementation)

Interactive OAuth access-token introspection, private execution-token issuance and Core execution introspection share one current Identity D1 statement joining the indexed opaque token hash to Authorization and current User, Application, Agent, Agent/Application binding and Client. The existing eligibility, exact Resource/Client, expiry and revocation checks remain; malformed expiry fails closed. The execution scope remains the intersection of token and consent scopes. No positive authorization cache, credential format, public response contract, TTL, or cross-service trust change. Other independent execution-time Core checks remain mandatory. One database round trip per Identity validation replaces two; real latency requires deployment and equivalent live measurement.


### Optional combined OAuth execution context (Identity 0.19.0 candidate)

The existing private Resource Server `POST /oauth/execution-tokens` accepts optional `includeContext: true`. It returns an additive `data.context` projection from the same fresh token/Authorization/identity snapshot that signs the execution JWT. Context scope is the effective token-and-consent intersection; context expiry is the original access-token expiry. The context is for the trusted Resource Server only, not a Core credential or user Delegation. No positive cache or new trust relationship. Existing requests omit the opt-in and retain their original response. Core continues to independently verify current execution state, Server policy, grants and canonical authority. A new consumer may retry the original contract only if an older Identity explicitly rejects the opt-in as unsupported; never turn authentication denial or malformed context into a successful fallback. No application client repin is needed for this private additive projection.


### Opaque Agent MCP transport correction (candidate)

The configured MCP Resource and selected Space are transport context, not authority. `lsp_agt_*` authenticates independently of `dlg_*`; absent selector means direct Agent authority, explicit selector means represented User authority only after current checks. An invalid supplied selector fails closed. The configuration-only operation inventory uses actual credential scopes and Application exposure without granting access. User-specific eligibility and independent application-hosted approval remain a separate design/implementation gate; the transport does not expose a confirmation endpoint. Not deployed by this correction.

### OAuth composite User Delegation capacity (candidate, #651)

The explicit Account approval supports 2–64 exact operations across at most eight distinct models (including Person), while generic authorization requests remain capped at 20 items. The request and issuance transactions use set-oriented statements; operation capabilities are checked with a request-local cache that is never shared between requests. Existing approval and Delegation IDs survive migration. Each approved operation retains independent lifetime and revocation. The larger bound is subject to CI and staging D1 budget verification before rollout.

### Exact OAuth Semantic Relation approvals (development candidate)
A source relation operation is an explicit independent approval, never implicitly supplied by ordinary `update` or `get`. Standalone edge operations require the signed source selector and explicit target `get` selector from the same current verified OAuth authorization. Core verifies both approved bindings and actual endpoint models; existing single-scope Delegations, identity and record authority remain unchanged. No new Identity credential format. Adapter may only project the canonical relation contract after companion discovery/UI support is available.

## OAuth Native homogeneous Batch projection / 批量写入（开发候选，未部署）

Issue #665: Batch is an existing Core-owned Change primitive. Generic Operations 0.8 adds opt-in `batch_create`, `batch_update`, `batch_delete` descriptors for the current configured Native ordinary operation. Older catalogs are unchanged without opt-in. The immutable generated Model Contract's Batch variant is narrowed to one model and operation, with no body delegation selectors, clientRef or semantic relations. Core dispatches one existing `POST /models/batch`, preserving default atomic ChangeSet and explicit `atomicConsistency=false` independent outcomes, per-record attribution and grouped runtime I/O. Existing `/models/bulk` clients remain unchanged. The Adapter projects the schema and forwards one request; it has no authority engine.

Direct OAuth Agent authority and represented User authority remain distinct. Both require read+write scopes at execution, the selected Space, live enabled Server/operation, current Application × Model Access, current Grant and Policy. Represented execution uses only the signed request-wide selector for the exact base operation; a once-only selector or ancestor cannot authorize a multi-item batch (even non-atomic). Exact preview is non-consuming. Mixed model/operation, External/Person and semantic relation batches remain unavailable on this surface. The underlying canonical REST APIs retain their existing behavior. Staging integration, CI and separate production approval remain required.
