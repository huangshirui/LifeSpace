## Space encryption model-scoped read / 模型级密钥封套（开发候选，未部署）

Candidate GET `/api/v1/spaces/{spaceId}/encryption?modelKey=...` selects the current Native encrypted model and requires direct User with `resources:read`, ordinary effective Application × Model × Space authority and the model's read policy. Missing, ordinary, External or unauthorized model returns opaque 404; no `spaces:read` or manage permission is created. Without modelKey, the existing Space-wide read rule remains. The wrapper is the same source-Space DEK envelope, not cryptographic field/model isolation; prior recipients with saved keys remain able to decrypt saved ciphertext. Real published encrypted-model route acceptance is pending activation gates.

## Space encryption envelope authority / 空间密钥封套（开发候选，未部署）

Kernel 0.59.0 adds Space-wide envelope self-service. Direct User + `spaces:read` and current Space-wide read authority can read the wrapped DEK; direct User + `spaces:manage` and active Owner membership can initialize or rewrap under optimistic revision, with commit-time Owner/active Space check. Admin, service, Agent and represented execution cannot mutate. No password, raw DEK, KEK, server unlock session or reset endpoint; audit only actor/application/revision. Model-only Grants do not confer Space-wide read; their model-scoped envelope projection is pending and must preserve ordinary model authority. The password is not a Grant; revocation cannot erase cached keys or ciphertext. No field encryption is activated by this candidate.

## 2026-11-22 · File transfer authority is protocol-neutral (development, not deployed)

The model-bound File transfer paths added after the Production baseline are aliases of the existing canonical Core File API. They do not establish separate MCP authorization or a new File ACL. Core validates current Application/Model/Space/Grant/Delegation, model-field capability, file-link integrity, upload-session Principal/Actor binding, expiry and current record Policy on every applicable phase. A direct Agent API credential may invoke these ordinary routes only within its existing effective Core authority; no MCP Server enrollment tuple gives it additional data rights. **The OAuth transport still requires its existing current, enabled Resource/Server/operation selection and exact signed Delegation** in Core authentication middleware before any route can execute. The ordinary unbound File transfer paths remain forbidden to OAuth execution.

Native/External transfer implementations remain Core/Provider-internal. A model-scoped upload session may use either implementation where the currently bound field/Provider supports upload; unsupported operations fail in Core. This does not announce universal External download capability or give an Adapter permission to select a different backend. Signed URLs are temporary bearer credentials and must not be logged. Multi-phase upload cannot use single-use Delegation; completion verifies authority again.

## 2026-11-22 · C/D unshipped MCP enrollment removed (development candidate)

No Space × Application × Agent configuration is a source of LifeSpace authority or a prerequisite for Agent execution. The existing Identity Agent × Application binding authenticates the Agent; Core current Space / Application Model Access / Data Grant / Delegation and current model restrictions govern execution. MCP Resource/Server configuration narrows only which operations are exposed, not who can act in a Space.

For a zero-direct-Grant OAuth consent, the verified Account User must already manage the target Space and explicitly resolve one known opaque Agent ID. Core verifies the current Identity Agent × Application relationship and that the selected MCP Resource is enabled, without listing global Agents or minting a Grant. Enabling `allowUserAuthorization` permits requesting an independent `arq_*`; only Account's subsequent exact user confirmation can issue `dlg_*`. With a trusted `lsp_agt_*` Agent credential, a missing selector means direct current authority, while an explicitly supplied, expired, revoked or invalid `dlg_*` is rejected without fallback. These changes are unshipped.

## MCP native File upload (candidate / 上传权限)

`file_upload` is an explicit Server-selected write operation, not an independent Grant or a record mutation. Begin and completion require current resources:read + resources:write, selected Space, current enabled Server and Model capability, existing Application × Model Access, and current Agent Direct or exact represented User Delegation authority. Completion checks the stored model, current writable field, current authority and matching application/Principal/Actor before returning status or promoting verified staged bytes. A signed PUT is bounded to a temporary object; no issued PUT can overwrite permanent File bytes. Revocation blocks new issuance and completion, not already issued temporary PUT before expiry. Single-use Delegation is unavailable for the multi-step upload. A completed File ID does not authorize attachment to a record; ordinary mutation authorization and policy still apply.

## 2026-11-19 · MCP native File read / 文件读取（开发候选）

`file_read` is a Server-selected read operation, not an additional Data Grant or a File ACL. OAuth execution requires the selected Space, current enabled Server and explicit Model operation, `resources:read`, existing Application × Model Access and current Agent Direct or exact OAuth User Delegation authority. The original record-linked file permission, field/link integrity, current model policy and single-use consumption remain authoritative. The unbound ordinary REST transfer route remains unavailable to OAuth execution. An issued short-lived transfer URL remains a bearer credential until expiration; revocation blocks new issuance, not an already issued URL before its expiry or bytes already delivered. No storage-origin distinction is introduced into the generic Grant model.

# LifeSpace Permission Model

## External Model Authority / 外部模型权限

A source Space model target resolves to a Native published model **or** that Space's active External registration. Both use the same current scopes, Application × Model Access, Membership/Data Grant and Delegation evaluation. Registration never creates application access or Data Grants. Declared access and provider capability only narrow execution. Dynamic External Connection configuration is a separate direct-User Space-management operation: a caller needs credential scope `spaces:manage` plus current Space `manage`, and Core generates the opaque `credentialRef`; the caller can never choose/read an arbitrary credential reference. Creating a Connection grants no model binding, Application × Model Access, Membership or Data Grant. The legacy deployment/bootstrap path that provisions an External Source from a server-owned credential reference remains service-only `models:manage`. Direct provider edits are outside LifeSpace Authority. External single-use delegated writes are rejected until provider success and consumption can be honestly guaranteed; ordinary Delegations and conditional single-use reads remain supported. Known external record identity linkage permits existing record-scoped Delegations, without storing provider payloads.

## Core concepts

- **User**: global human LifeSpace identity (`usr_*`) resolved by LifeSpace Identity after an approved authentication path. For owner-controlled Web/PWA applications, Cloudflare Access proves the Web user and Identity resolves the verified Access principal to the global LifeSpace user.
- **Authenticated principal context**: the current implementation's normalized authenticated identity context, such as a user or service identity carried by a verified credential. Existing contracts/code may use the shorter term `principal`; this is implementation vocabulary, not a claim that `Principal -> User | Agent | Application | Service` is the long-term entity ontology.
- **Principal role**: in the North Star authority model, whose authority is being exercised for an operation.
- **Actor role**: who/what actually executes or initiates an operation. Principal and Actor may be the same entity or different entities.
- **Application context**: the registered LifeSpace application through which an operation occurs; this is distinct from saying an Application entity is automatically the Principal or Actor.
- **Space**: source ownership, default authorization and durable Shared Reality boundary for business data.
- **Space membership**: role-based relationship between a user and a Space.
- **Data Grant**: permission that exposes a Space or approved resource target to another authenticated identity/principal target or Space without changing ownership. Kernel 0.13.0 implements whole-Space and model-collection targets; record/view targets remain future contract work.
- **Credential scope**: stable permission carried by the current credential, such as `resources:read`, `resources:write`, `resources:manage`, or a Kernel-specific scope.
- **Application × Model Access**: Core catalog entry declaring the maximum `read` / `write` / `manage` access one application may exercise for one published model.
- **Model access capability**: `read`, `write`, or `manage` capability declared by the published Model Definition.
- **Model policy**: optional record/input-level restriction evaluated after authenticated identity, credential/application and Space/Data Grant authority.
- **Service API Token**: long-lived opaque bearer credential for one trusted service principal representation and client context; it is individually scoped, optionally expiring, and revocable.

Do not use `Data Grant` to mean OAuth authorization code/grant flow.

## Entity type and operation role

Long-term conceptual design keeps entity type and operation role orthogonal:

```text
Entity type
  User | Agent | Application | Service | future identifiable entity types

Operation
  principal          = whose authority is exercised
  actor              = who/what executes or initiates the operation
  applicationContext = through which registered application context it occurs
```

A direct user action can have `principal == actor`. A user-delegated Agent action can have the user as Principal and the Agent as Actor. An Agent with explicitly granted independent authority may itself fill both roles.

An Agent is therefore a possible first-class Actor and authority-bearing entity, but it never obtains user authority merely because it executes a user-requested operation. Delegation must be explicit and bounded.

A Space Person (`per_*`) remains Shared Reality business identity, not an Authority-bearing identity. Policy may bridge a User Principal or User Actor to its active Space Person without changing the Authority model. For represented User -> Agent execution, `principal.personId` may resolve to the user's Space Person while `actor.personId` is null because the Agent is not itself a Person. This policy context may be co-fetched with Authority state for D1 efficiency, but Membership/Data Grant/Application Access/Delegation decisions remain based on Principal/Actor identities rather than Person records. The Runtime interface must preserve that distinction as well: Authority facts are returned as an Authority decision, while `principalPersonId / actorPersonId` are returned under a separate Policy Identity result even when one SQL statement physically supplies both.

This clarification does not retroactively add a universal Agent/Actor persistence model or require an immediate rename of deployed `principal`, `principal_type`, service-principal or token claims. Those are current contract/implementation terms and remain authoritative for supported behavior.

## Effective permission

Every ordinary Runtime operation executes under a verified **Execution Context**:

```text
application
principal
actor
delegationId?   // opaque selector only
```

Application / Principal / Actor are established from verified credential/runtime context and are never accepted as unsigned request identity. The request may carry `delegationId` only as an opaque selector; possession of a Delegation ID grants nothing.

A direct operation has `principal == actor` and requires no Delegation. A represented operation has `principal != actor` and requires a current valid Delegation bound to the verified Principal, Actor and Application.

Effective permission for an ordinary model is the intersection of:

1. verified Execution Context;
2. the current credential's stable `resources:*` scope required by the operation;
3. the calling application's current Application × Model Access catalog entry;
4. the Principal's current Space membership / Data Grant authorization;
5. a current Delegation when Principal and Actor differ;
6. the published model's declared access capability;
7. model policy / Capability-specific restrictions.

In short:

```text
verified Execution Context
∩ stable resources:* credential scope
∩ Application × Model Access
∩ Principal current Space membership/Data Grant
∩ Delegation when principal != actor
∩ published model access capability
∩ model policy/Capability restrictions
```

Delegation only narrows the Principal's current Authority. Actor-owned Authority cannot fill a gap when another Principal is declared. Revoking or narrowing Membership/Data Grant/Application Access/Delegation affects the next current-state check even when a credential is still cryptographically valid.

Core does not scan for a more permissive or “best matching” Delegation. A represented operation identifies the Delegation it intends to exercise and Core validates that selector against current state. One Delegation contains one Scope: one Space/Model/Record target plus one access ceiling. Record-scoped read authorizes only an already-known record and never collection enumeration.

No application is trusted merely because of its hostname or product name. Publishing a model does not automatically grant every application or service access to it.

For Access-authenticated Web requests, Cloudflare authentication alone satisfies none of the business-authority layers above. Identity must first validate the Access assertion, resolve `(iss, sub)` to a LifeSpace `usr_*`, bind the Access `aud` to the intended LifeSpace application context and issue/authorize the appropriate LifeSpace credential. Core authorization then proceeds exactly as for the same `usr_*` reached through any other approved authentication path.

For delegated Agent execution, the Agent token authenticates User Principal + Agent Actor + Application. The specific `delegationId` is intentionally not a bearer claim: it remains a request selector that Core rechecks against those verified identities and current Delegation state.

### Accepted Agent Principal / re-delegation target

The released credential profile above is the current implementation, not the permanent Authority ontology. The accepted target in `docs/authority-role-capability-redelegation.md` generalizes execution without changing the effective-authority intersection:

- Entity Type and operation role stay orthogonal; code-owned Entity Role Capability determines whether a type may be Principal / Actor / delegation issuer/receiver, but never grants business Authority.
- An Agent with explicit current Authority may execute as `Principal = Actor = Agent`.
- Identity converges on a short-lived Agent Execution Token where `sub` identifies the authenticated Agent Actor while Principal is an independent signed claim; Delegation remains a Core-validated request selector rather than bearer Authority.
- Ordinary `Agent A -> Agent B` delegation of A's own Authority uses `Principal=A, Actor=B`.
- Re-delegation preserves the original Root Principal and requires an explicit parent chain. Each child can only narrow scope, access ceiling, expiry and remaining propagation depth and remains in the same Application Context in the initial implementation.
- Clients submit only the leaf Delegation ID. Core resolves and validates the bounded ancestor chain from current state.
- Parent revoke / expiry / single-use consumption invalidates descendants without cascade-updating descendant rows.
- Successful mutation consumes every required single-use Delegation in the chain atomically with business Change / ChangeSet evidence; creating a Child Delegation does not itself consume a single-use parent.
- Governed Change must preserve the actual chain relied on at commit time rather than reconstructing historical Authority from mutable current state.

These target semantics are tracked by #302 and must not be described as deployed until the corresponding contracts/runtime/tests are released.

## Model authorization

Ordinary metadata-driven models declare `read`, `write`, and optionally `manage` access capabilities. Identity does **not** mint a new token-scope vocabulary for every model.

Stable credential scopes are:

```text
resources:read
resources:write
resources:manage
```

A credential with `resources:write` is still unable to write model `task` unless the calling application's Core catalog entry allows `task` at `write` or higher. Likewise, a catalog entry alone grants nothing when the credential lacks the stable resource scope or the authenticated identity lacks current Space/Data Grant authority.

Example:

```text
JWT / Service API Token scopes:
  resources:read resources:write

Application × Model Access:
  app_example × task       -> write
  app_example × wish       -> write
  app_example × day_record -> write
  app_example × event      -> write
```

This split is deliberate. Publishing a new ordinary model does not require an Identity deployment or an update to every application's Identity `allowed_scopes`. The model is unavailable to an application until an authorized Core administrator creates the corresponding Application × Model Access entry.

Runtime addressing reads `modelKey` directly from the canonical `/models/{modelKey}/records/...` path and derives the required `read` / `write` / `manage` level from the published definition; it never trusts a client-provided model scope name or requires Discovery to translate another identity.

Model publication/retirement and Application × Model Access administration are platform administration, not ordinary Space `manage` permissions. Model Registry governance surfaces remain service-principal-only with `models:manage` in the independently versioned Core Model Control Plane contract. Console-triggered model mutations preserve that service executor and add separately verified human Actor evidence; they do not turn the human user into a Model Admin service principal.

## Platform administration

Decision status: **accepted and implemented in the LifeSpace Console Slice 0 branch; deployment remains staging-gated.**

Platform administration is deliberately separate from Space roles and ordinary business-data authorization. Being a Space `owner` or `admin` does not make a user a LifeSpace platform administrator, and a platform-administration executor is never made a hidden member of every Space.

Cloudflare Access is the Console perimeter/SSO layer, not the final LifeSpace platform-authorization source. LifeSpace Identity owns an explicit `platform_administrators` assignment for eligible global `usr_*` users. Assignment creation/revocation is bootstrap/break-glass administration; routine Console runtime does not hold the bootstrap secret.

A privileged Console operation has two independently verified identities/roles:

```text
human actor
  active global usr_*
  ∩ active platform_administrators assignment
  ∩ dedicated <= 5 minute Identity-signed actor proof
      scope: platform:admin
      purpose: platform_admin_actor
              ∩
controlled executor
  Identity admin: server-only Console lsa_* application credential
  Core admin:     Console service principal / lsp_svc_* (legacy lsp_pat_* accepted) or equivalent service JWT
  operation-specific capability
              ∩
same LifeSpace application context (azp / clientId)
              =
platform-admin operation
```

This deployed control-plane flow deliberately uses the terms human `actor` and controlled `executor`. The executor is not silently the human's Principal, and neither role obtains ordinary Space authority from the platform-admin relationship.

Rules:

- Cloudflare Access controls entry to `lifespace.aisr.online`, but an Access session, IdP email, or Access `sub` is not by itself LifeSpace platform-administration authority.
- Identity first verifies Access, resolves `(iss, sub)` to the global `usr_*`, and establishes the ordinary app-scoped LifeSpace user session.
- A normal LifeSpace user JWT is **not** accepted as platform-admin actor proof, even if a caller attempts to place `platform:admin` in a normal requested scope list.
- `POST /api/v1/me/platform-admin-actor-token` is the dedicated privilege-elevation boundary. Identity checks the current user, current `platform_administrators` assignment, current application status, and the application's permission to request `platform:admin`, then issues a purpose-bound actor proof valid for at most five minutes.
- The actor proof is carried separately as `X-LifeSpace-Actor-Token`. A raw `actorUserId`, email, Access subject, decoded claim, or unsigned operator header is never accepted as operator identity.
- Privileged service endpoints require a separate executor credential held only by the same-origin Console BFF/Worker. Browser JavaScript never receives `lsa_*`, `lsp_pat_*`, bootstrap secrets, signing keys, or equivalent executor secrets.
- Actor proof and executor must resolve to the same registered LifeSpace application context. A proof issued to another application cannot be paired with a Console executor credential.
- Identity-owned Admin APIs verify the Console `lsa_*`, independently verify the actor proof, and re-check the actor's current `platform_administrators` assignment on every privileged request. Revoking the assignment therefore immediately denies subsequent Identity Admin calls even if an actor proof has not expired.
- Core-owned Admin APIs independently verify the service executor and the Identity-signed purpose-bound actor proof. Core does not duplicate/read Identity's administrator table; its maximum authorization staleness is therefore bounded by the five-minute actor-proof lifetime.
- Platform-admin operations emit audit evidence that distinguishes the human `usr_*` Actor from the backend/service executor and never record credential plaintext, hashes, Access assertions, or actor-proof plaintext.
- Console-triggered Model Admin mutations first persist a `pending` audit record before the Registry mutation starts, then transition it to `success` or `failure`. If audit persistence is unavailable before mutation, the mutation does not begin.
- Existing non-interactive service automation using `models:manage` remains supported without a human actor proof. Supplying `X-LifeSpace-Actor-Token` on a mutation opts into the Console human-attribution path and the proof must then validate.
- The global bootstrap secret remains provisioning/break-glass authority. It is not a normal Console runtime credential and must not be stored in the Console Worker/BFF.

Initial control-plane capabilities are explicit and revocable rather than one hidden superuser bypass:

```text
human actor proof:
  platform:admin

executor capabilities:
  applications:manage
  services:manage
  models:manage
  spaces:inspect
  identities:read
  audit:read
```

These scopes do not grant ordinary Generic Runtime business-data authority. In particular, `spaces:inspect` is a dedicated read-only platform Inspector capability; it does not create Space membership or authorize ordinary record mutations.

## Model policy safety

Policy is deny-capable refinement, never a way to expand authority beyond credential/application and current data authorization.

The policy language is closed and deterministic. It may inspect approved context such as `$actor`, `$space`, `$record`, `$input`, `$now`, but must not execute arbitrary JavaScript/SQL or call external services during authorization.

Any policy evaluation error fails closed.

## Service credentials

The deployed service credential model remains authoritative. See `docs/service-authentication.md`.

A service may authenticate either with a canonical opaque `lsp_svc_*` Service API Token (legacy `lsp_pat_*` accepted only as migration input) or with a short-lived service JWT obtained through OAuth `client_credentials`. OAuth is optional for owner-controlled trusted services.

The credential authenticates the current service-principal representation; it does not itself confer Space membership or broad data access. Identity constrains the credential to the application's stable scope ceiling and the service principal's maximum scopes. Core then intersects those scopes with current Application × Model Access, current Data Grants and model rules on every request.

Revoking a Token, disabling its service principal, reducing its scopes, reducing/removing Application × Model Access, or revoking a Data Grant removes the corresponding authority on subsequent requests.

Passive Eventing delivery is subject to the same current-state Service Principal rule even though the subscriber is not presenting a credential on each outgoing Webhook. Core stores only the stable `svc_*` subscriber reference and, immediately before a normal queued Webhook is sent, confirms with Identity that both the Service Principal and its owning registered application are still active. A disabled/missing principal fails closed and receives no delivery even while an old Data Grant and subscription remain. If current Identity state cannot be confirmed, the Webhook is not sent and the Queue delivery is retried rather than being authorized from stale positive state.

This makes Service Principal disablement a platform Authority kill switch for both active Core requests and passive Eventing delivery. Application cleanup may still revoke Grants and delete/disable Eventing configuration, but successful cleanup is not required for the disablement itself to stop new normal event delivery.

Service API Tokens may have `expires_at = null`, but they remain individually revocable and must never be issued to browsers, Mini Programs, downloadable clients, or permanent personal-user identities.

Example:

```text
Service principal: svc_automation_example
Application context: app_integrations_example
Token scopes: resources:read resources:write

Application × Model Access ceiling:
  event -> write
  task  -> write
  day_record -> read

Core Data Grants for spc_example_xxx:
  model:event      -> write
  model:task       -> write
  model:day_record -> read
```

A different service principal under the same application may receive a different set of model-collection Grants. This allows each external system to be authorized independently without restoring model-specific credential scopes.

The effective result is the intersection. The token cannot use a model absent from its application's catalog, and it cannot use a model/Space target absent from current membership/Data Grant authority.

## Space roles

Initial role vocabulary remains small: `owner`, `admin`, `editor`, `viewer`. Published model policy or sensitive-data Capabilities may further reduce these defaults. Roles are not a substitute for model checks.

**Owner preservation / 所有者不可被普通成员操作剥夺（#456）**: Space creation grants `owner` to the creating User. The ordinary add/invite/update member routes cannot assign or transfer `owner`. Neither an `admin` nor an `owner` may remove an Owner membership through `DELETE /api/v1/spaces/{spaceId}/members/{userId}`, and the Owner cannot leave through `POST /api/v1/spaces/{spaceId}/leave`; both cases fail with `OWNER_ROLE_IMMUTABLE` (409). An Owner may still demote/remove `admin`, `editor`, or `viewer` members, subject to current credential scope and Space authority. Owner changes require a separate governed transfer contract, which is not implemented. Member removal and leave must never leave an active Space without an Owner. Revoking Membership does not implicitly revoke independent Data Grants held by the same principal.

Kernel lifecycle rules apply uniformly to Spaces unless a future platform-level distinction is explicitly introduced. Product-specific classifications and lifecycle differences belong downstream and must not be inferred from a Space type or naming convention.

### Space lifecycle authority

Kernel 0.16.0 adds an owner-only logical Space closure path:

```http
POST /api/v1/spaces/{spaceId}/close
```

The operation is intentionally stricter than ordinary Space `manage`:

- the caller must be a current authenticated `user` with credential scope `spaces:manage`;
- the caller's current active Space Membership role must be exactly `owner`;
- `admin`, whole-Space `manage` Data Grants, service/device principals and platform-admin authority do not imply Space-close authority;
- the caller must submit the current Space `version`; stale lifecycle changes fail with optimistic-concurrency conflict.

Closing is a governed logical termination, not physical deletion. Core marks the Space closed, records a lifecycle audit event, deactivates active Memberships and linked Space People, revokes active invitations and every Data Grant issued by that Space, and disables its Webhook/Event Subscription configuration. Ordinary Space-owned Shared Reality remains stored for history/retention instead of being deleted record by record.

All ordinary authorization paths must treat a closed Space as outside active Space authority even if stale relationship rows exist. Restore, purge/physical deletion and ownership transfer are separate future lifecycle contracts and must not be inferred from `close`.

## Data Grant principles

- Source data keeps exactly one `space_id`.
- Spaces remain distinct under sharing; a Grant never merges source and target Space.
- Sharing must not duplicate the authoritative record.
- Grants may target a supported authenticated identity/principal representation or another Space when approved.
- Kernel 0.13.0 implements two resource targets:
  - whole Space: `resourceType=space`, `resourceId=null`;
  - model collection: `resourceType=model`, `resourceId=<published modelKey>`.
- Omitted `resourceType/resourceId` on Grant creation remains backwards-compatible with a whole-Space Grant.
- A model-collection Grant authorizes only Generic Runtime operations for that model. It never authorizes Space detail, membership, invitation, or other Kernel Space-management surfaces.
- When both a matching model Grant and a whole-Space Grant are active for the same authenticated principal target, model authorization uses the higher current permission, still bounded by credential scope and Application × Model Access.
- Permission levels are explicit. `free_busy` remains valid only at Space level; model-collection Grants use `read`, `write`, or `manage`.
- Revocation, expiry and permission downgrade take effect from current Core authorization state; do not encode long-lived mutable Space/model permission solely into JWT claims.
- Generic Runtime evaluates Grants against the resolved published `modelKey`, not merely against an arbitrary URL segment supplied by the client.
- Record/view-level Grant targets remain future work and require a concrete contract before implementation.

See `docs/model-scoped-data-grants.md` for the external-integration parity rationale and examples.

## Aggregate access

Authenticated aggregate endpoints under `/api/v1/me/...` may return records from multiple source Spaces when the model/capability explicitly supports aggregation. Each result must preserve source ownership and the caller's effective capabilities so clients can render read-only/shared data correctly.

## Actor safety

- Current authenticated identity/actor context is derived from verified credentials, never request `userId`.
- Do not infer that the authenticated credential holder is always the conceptual Principal for every future delegated operation. Where Principal and Actor differ, the delegation/authority relationship must be explicit and auditable.
- For Access-authenticated Web flows, Identity derives the current LifeSpace user identity from a verified `(iss, sub)` mapping. A BFF-supplied `sub`, email or `userId` is not sufficient authority by itself.
- Access `aud` determines approved application context, not user identity. It must be checked against the registered LifeSpace application before credentials are issued.
- Account linking is authentication state, not authorization. Linking multiple Access principals to one `usr_*` must not expand that user's Space/Data Grant authority; it only adds another approved way to reach the same global user.
- User-initiated Agent operations preserve delegated user authority and Agent Actor attribution when the platform supports that delegation path.
- An Agent is not a User and does not inherit user authority merely by executing the operation.
- Platform-admin operations preserve both a current authorized human Actor and a separately authenticated controlled executor; neither identity may be replaced by an unsigned operator field.
- Service and device identities receive only explicit stable scopes, Application × Model Access and Grants.
- A Service API Token authenticates a service-principal representation and never becomes an implicit Space membership or administrator role.
- A system identity does not become a Space member merely to gain API access.
- AI Model Designer has no implicit data/model administration authority; its output is only a proposal until an authorized publisher validates and publishes it.

## North Star relationship

This document describes the **current permission architecture**. It intentionally keeps deployed authentication/contract terms stable while aligning future design with the North Star axioms:

- **Space Boundary**: Space is the default ownership/authorization boundary; cross-Space sharing is explicit and revocable.
- **Bounded Authority**: authority is explicit; entity type and Principal/Actor roles are not conflated.
- **Governed Change**: authorization is evaluated before durable changes commit. Exact Change Detail is immutable audit evidence but is not a bypass around current authorization: reading historical before/after values rechecks current model read authority, including after soft deletion; revoked Delegations/Grants lose access immediately.

A future implementation of richer Agent identity, delegation, consent or approval must extend these foundations deliberately and update contracts/tests before being described as supported behavior.


## Opaque Agent API credential boundary

`lsp_agt_*` authenticates an active registered Application + active Agent Actor only. With no Delegation selector, Core evaluates direct Agent Authority. With an explicit current `dlg_*`, Core may resolve only a User Root Principal and executes as `Principal=User / Actor=Agent`; the adapter does not submit a `principalUserId`. Service/Agent or other represented Principal types are rejected on this credential profile. Credential scope, Application × Model Access, current User Authority and current Delegation all remain intersected at execution.


## Semantic Relation authority / 语义关系授权

Create/delete require source write and target read; target write is not required. Query/get return an edge only when both same-Space Native endpoints are live and readable, including current Application exposure, Membership/Data Grant, explicit Delegation and identity-only read Policy. Query eligibility participates before pagination. Neither cached projection nor a known edge ID grants mutation authority. Single-use consumption is atomic with the relation Change; idempotent retries recheck current authority, including commit-time consumed/revoked state. See [semantic-relations.md](semantic-relations.md).


## Durable recurring intent / 持续计划授权（#338，开发中）

Activating/materially replacing a Plan's Recurrence requires current Plan write plus Task write under the verified caller and the same selected Delegation, when represented. This enrolls a bounded durable intent for that Plan in its source Space. It does not persist a credential or short-lived Delegation. Subsequent background execution uses its enrolled Root/Application, current Identity status/scope ceilings, current Space/Membership/Grant/Application Model Access and model Policy. Current Core authority is also guarded inside the generation transaction.

The recurrence engine alone may construct an unforgeable in-process internal service Actor context for executing that intent; ordinary represented HTTP operations retain their mandatory current Delegation rule. The internal context is limited to validated Plan materialization/cancellation and carries exact governed Change attribution. It cannot be supplied in a body, inferred from an actor ID or reused as general platform administration. Pausing/removing the rule stops generation but does not erase an already generated Task's expiry. Setting, changing or clearing Task.expiresOn requires ordinary current Task write authority and Policy. After a deadline is legitimately committed, the separate Task expiry worker may perform only the pending-to-expired transition at the due boundary in a live Space, checked atomically with Record version and pending status. It uses a non-HTTP, in-process platform Principal/Actor (svc_lifespace_task_expiry); no implicit membership, Grant, credential or general write authority. It neither represents the original creator nor rechecks the source's or creator's current authority for this previously committed lifecycle rule. Revocation still blocks all ordinary writes and Recurrence materialization. Governed Change and any existing occurrence outcome are synchronized atomically without requiring a source record. Credential/Delegation expiry of the original enrollment invocation does not itself cancel the durable Plan. For denied completion-based successor generation, the active complete/skip transaction fails atomically. See [recurrence.md](./recurrence.md).

### External business model binding (development candidate)

A globally registered `origin: external` business definition is referenceable metadata, not global data availability. Each Space explicitly binds the definition to one connection/data source; business modelKey is the Runtime/Application Access/Grant/Delegation key, ext_* is registration identity. Authority requires a current binding and connection in addition to existing current-state checks. No payload mirror or second ACL is created. The same business definition can have different Provider fields/schemaHash in different Spaces. Consumers must use inventory `(spaceId,modelKey,schemaHash)` for dynamic fields, not reuse one Space's field schema across all Spaces. Native descriptor hot paths remain unchanged. Production remains unchanged until release acceptance.

## Web mailbox login authority (in development)

An authenticated user may explicitly authorize one mailbox to access their account through the current Application. This is app-scoped Identity login Authority, not a Space membership/Grant and not a verified contact-email claim. Cloudflare Access must still prove the actual mailbox identity. Conflicting existing principals cannot be reassigned or merged. See docs/application-authentication.md. Core data authorization remains unchanged.

## 2026-10-26 correction: unified Access links

The Identity 0.14/schema 13 account-link contract supersedes the earlier 0.13 mailbox-grant wording. Both entry points write `access_principals`; pending declarations grant no token and ordinary login resolves verified issuer/subject only. GET settings projects code-linked and email-prelinked state uniformly. See `application-authentication.md`. Not deployed by this correction.

## Person Directory Data Grant (Kernel 0.54.0)

The first-class Kernel Person Directory (`per_*`, not an ordinary Model Registry model) accepts `resourceType=person_directory`, `resourceId=null` Data Grants managed by the new Candidate `/person-directory/grants` API with `read` or `write` permission. Active current-state Person Directory authority is the higher of (a) existing User Membership / whole-Space Grant and (b) this dedicated Grant, always bounded by the `resources:read/write` credential scope and current explicit Space Delegation for represented execution. A Person Directory Grant never contributes to `requireSpacePermission` or Generic Runtime model authorization; it confers no Space detail or membership/Identity management. Linked Person mutation retains the existing self-service and Space-manage checks. Revocation, expiry and closed Space fail closed; no DB migration is needed.

## OAuth MCP Staging write intersection / OAuth MCP 写入边界

Staging-only Native Agent Direct single-record create/update/delete is governed by
current OAuth read+write consent, exact selected Space and enabled MCP Server
operation, Application × Model Access, Agent Data Grant, Model capability/Policy
and optimistic concurrency. Identity issues at most 60-second execution JWTs; Core
rechecks live scopes on every request. Production and existing read-only clients
remain read-only. No implicit User Delegation, External write, batch or admin
surface is added. Contract projection and release details: `docs/identity-oauth.md`.

## 2026-11-12 · Console-owned OAuth admission (candidate)

CIMD and DCR current admission policy belongs to Identity D1 and is managed only by authorized Console operators; no duplicate deployment switches. Changing discovery grants no User/Agent authority and does not revoke existing OAuth grants/tokens. Existing callback and per-operation checks remain.


## Model Access Ceiling V1 / 模型访问权限上限（Production, #590）

The accepted design is Space × Entity × Model, a current-state restriction on the actual Root Principal, not a new grant or actor role. V1 supports only User targets; no row means inherit. None/read/write/manage only narrow the positive Membership/Data Grant union. Independent non-User roots are unchanged. The V1 implementation was released in [Production #44015053875](https://github.com/huangshirui/LifeSpace/actions/runs/44015053875) and retained in [#44244215052](https://github.com/huangshirui/LifeSpace/actions/runs/44244215052). Management APIs require enforcement across the relevant projection and execution paths. See [V1 specification](model-access-ceiling-v1.md) and the exact production capability guide for deployment evidence.

Candidate Kernel 0.55.0 and Platform Admin 0.9.0 expose the same model-ceiling governance service with distinct verified operator authority. Model origin is not a dimension of Data Authority. The one Space model configuration catalog uses canonical business keys, nullable ceiling (inherit), and Space-side base/bounded access previews; application/scope/delegation/policy still determine executable authority. No provider-specific ACL, new credential scope, binding permission or adapter contract. Existing clients without configured ceilings retain their data behavior.


### Opaque Agent MCP discovery and execution correction (candidate)

The authenticated Agent and current configured MCP Server/Space/Application/Agent context are sufficient to connect. A missing `dlg_*` selects only direct Agent authority; zero direct Grants yield no executable business operations. An explicit invalid/revoked/expired selector is rejected and never falls back to direct authority. Configuration-only discovery exposes bounded operation metadata, not User-specific eligibility or authority, from the same Server, published capability, Application Model Access and credential Scope. It does not disclose record data or operation schemas. Actual User eligibility requires a verified intended User context, and independent human approval remains necessary for represented authority. This change adds no Grant or approval path.

### Standalone Semantic Relation endpoint Delegations (development candidate)

For standalone relation operations, an optional explicit target Delegation selector may accompany the existing source selector. Both are independently resolved through current model Authority and Policy, must resolve to the same verified Principal/Actor/Application in the route Space, and remain single-scope. Source write and target read (or read on both endpoints for reads) are checked separately; neither grants the other. Evidence and single-use consumption across both chains commit atomically with the relation Change, including shared ancestors consumed once per Change. Existing one-selector behavior is preserved. Explicit pair queries require both full endpoint references; get uses the stored edge, and both read chains are conditionally consumed together before disclosure. OAuth exact-operation authorization and Batch remain unavailable under the new selector until separately implemented.

### OAuth Semantic Relation operation ceiling (development candidate)
The current approval bridge treats relation_create/delete as source write, relation_get/query as source read, all separately selectable and independent from CRUD; target get is independently approved read. Both exact bindings must match one verified current OAuth authorization and the actual endpoint pair. Core additionally checks current model authority, Policy, declared predicate and both chains. No direct OAuth relation admission or implicit Space authority. UI and protocol projection pending.


### Platform Admin Person Directory governance (0.12.0 candidate)

Console may create, inspect, update and revoke the same independent Person Directory Data Grant through privileged Platform Admin Space grant governance. The resource is `person_directory`, with null/omitted resourceId and read/write only. Existing human actor proof and scoped service executor checks and atomic audit remain mandatory. No membership, ordinary model access or broader Space permission is created. The Stable Space-user /grants contract remains space/model-only; the Candidate Person Directory companion remains unchanged. Not yet deployed.

## OAuth Native homogeneous Batch projection / 批量写入（开发候选，未部署）

Issue #665: Batch is an existing Core-owned Change primitive. Generic Operations 0.8 adds opt-in `batch_create`, `batch_update`, `batch_delete` descriptors for the current configured Native ordinary operation. Older catalogs are unchanged without opt-in. The immutable generated Model Contract's Batch variant is narrowed to one model and operation, with no body delegation selectors, clientRef or semantic relations. Core dispatches one existing `POST /models/batch`, preserving default atomic ChangeSet and explicit `atomicConsistency=false` independent outcomes, per-record attribution and grouped runtime I/O. Existing `/models/bulk` clients remain unchanged. The Adapter projects the schema and forwards one request; it has no authority engine.

Direct OAuth Agent authority and represented User authority remain distinct. Both require read+write scopes at execution, the selected Space, live enabled Server/operation, current Application × Model Access, current Grant and Policy. Represented execution uses only the signed request-wide selector for the exact base operation; a once-only selector or ancestor cannot authorize a multi-item batch (even non-atomic). Exact preview is non-consuming. Mixed model/operation, External/Person and semantic relation batches remain unavailable on this surface. The underlying canonical REST APIs retain their existing behavior. Staging integration, CI and separate production approval remain required.
