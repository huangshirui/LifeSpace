import { CONTENT_OPERATIONS, isContentOperation, contentOperationAccess, contentRouteOperation, type ContentOperation } from "./content-operations";
import type { Hono } from "hono";
import { nativeFileReadFields, nativeFileUploadFields, externalFileUploadFields, externalFileReadFields } from "./file-read-fields";
import type { Bindings, Principal, Variables } from "./env";
import { ApiError, success } from "./http";
import { oauthMcpServerId, oauthRelationOperation } from "./mcp-oauth-server-policy";
import { batchBaseOperation, isOAuthBatchPath, type OAuthBatchSelection } from "./mcp-batch-operation";
import { isSemanticRelationOperation, semanticRelationOperationAccess, SEMANTIC_RELATION_OPERATIONS, type SemanticRelationOperation } from "./semantic-relation-definition";
import { getRuntimeModel } from "./model-registry";
import { getExternalModel, externalAuthorityModel } from "./external-model";
import { evaluateDelegationEligibleModels, projectPersonAuthorityOperations } from "./authority-capability-discovery";
import { requirePersonDirectoryPermission } from "./authorization";
import { delegationIssueStatements, delegationIssueDtos, prepareDelegationIssues } from "./delegation-routes";

// This is a transport-specific pending-approval bridge, NOT a second
// Delegation authority. Trusted in-app / WeCom arq_* routes are untouched.
type App = Hono<{ Bindings: Bindings; Variables: Variables }>;
type Op = ContentOperation | "get" | "query" | "create" | "update" | "delete" | "file_read" | "file_upload" | SemanticRelationOperation | `action:${string}`;
type Access = "read" | "write";
type BoundOperation = {modelKey:string; operation:Op; requestedAccess?:Access};
type Binding = {
  channel: "oauth_mcp"; authorizationId: string; clientId: string;
  resource: string; reason: string;
  // Legacy single-operation request remains valid for existing MCP clients.
  modelKey?: string; operation?: Op; requestedAccess?: Access;
  // A composite request keeps one approval and one independently scoped
  // Delegation per selected operation. No broad model-level shortcut.
  operations?: BoundOperation[];
};
const requestedOperations = (binding: Binding): BoundOperation[] => binding.operations ??
  [{modelKey:binding.modelKey!,operation:binding.operation!,requestedAccess:binding.requestedAccess}];
const MAX_COMPOSITE_OPERATIONS = 64;
// Preserve the original maximum number of distinct models per request to bound live authority lookups.
const MAX_COMPOSITE_MODELS = 8;
type RequestRow = {
  id: string; application_id: string; requesting_agent_id: string;
  intended_user_id: string; source_space_id: string; correlation_json: string | null;
  created_at: string; expires_at: string; transition_status: string | null;
};
type ItemRow = {
  ordinal: number; target_type: string; target_id: string; max_access: "read" | "write";
  max_uses: 1 | null; delegation_expires_at: string | null; remaining_redelegation_depth: number;
};
const ARQ = /^arq_[a-f0-9]{32}$/u;
const MODEL = /^[a-z][a-z0-9_]{1,62}$/u;
const PERSON_MODEL = "person";
const PERSON_TARGET = "person_directory";
const delegationTarget = (modelKey: string) => modelKey === PERSON_MODEL ? PERSON_TARGET : modelKey;
const OPS = new Set<string>(["get","query","create","update","delete","file_read","file_upload",...SEMANTIC_RELATION_OPERATIONS,...CONTENT_OPERATIONS]);
const ACTION = /^action:([a-z][a-z0-9_-]{0,62})$/u;
const validOp = (value: unknown): value is Op => typeof value === "string"
  && (OPS.has(value) || ACTION.test(value));
const ACCOUNT_TIMEOUT_MINUTES = 10;
const DELEGATION_TIMEOUT_MINUTES = 30;
const TIMED_DELEGATION_MINUTES = new Set([60, 1440, 10080]); // 1 hour, 1 day, 7 days
type LifetimeMode = "once" | "timed" | "until_revoked";
type ApprovalLifetime = { mode: LifetimeMode; durationMinutes?: number; maxUses: 1 | null; expiresAt: string | null };
function approvalLifetime(raw: string, now: Date): ApprovalLifetime {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new ApiError("INVALID_REQUEST","Invalid Delegation approval",400); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ApiError("INVALID_REQUEST","Invalid Delegation approval",400);
  const body=value as Record<string,unknown>;
  if (Object.keys(body).some(k=>!["mode","durationMinutes"].includes(k)))
    throw new ApiError("INVALID_REQUEST","Unsupported Delegation approval field",400);
  const mode=body.mode === undefined ? "once" : body.mode;
  if (mode === "once" && body.durationMinutes === undefined)
    return {mode,maxUses:1,expiresAt:new Date(now.getTime()+DELEGATION_TIMEOUT_MINUTES*60_000).toISOString()};
  if (mode === "timed" && typeof body.durationMinutes === "number"
    && TIMED_DELEGATION_MINUTES.has(body.durationMinutes))
    return {mode,durationMinutes:body.durationMinutes,maxUses:null,
      expiresAt:new Date(now.getTime()+body.durationMinutes*60_000).toISOString()};
  if (mode === "until_revoked" && body.durationMinutes === undefined)
    return {mode,maxUses:null,expiresAt:null};
  throw new ApiError("INVALID_REQUEST","Unsupported Delegation lifetime",400);
}
const APPROVAL_LIMIT = 10;
const fail = () => new ApiError("OAUTH_DELEGATION_NOT_FOUND", "Delegation request is not available", 404);
const statusOf = (row: RequestRow) => row.transition_status ||
  (Date.parse(row.expires_at) <= Date.now() ? "expired" : "pending");
const accessOf = (operation: Op, actual?: Access): Access => {
  if(isContentOperation(operation))return contentOperationAccess(operation);
  if(isSemanticRelationOperation(operation))return semanticRelationOperationAccess(operation);
  if (ACTION.test(operation)) {
    if (actual !== "read" && actual !== "write") throw fail();
    return actual;
  }
  return operation === "get" || operation === "query" || operation === "file_read" ? "read" : "write";
};
const uuid = (prefix: string) => prefix + "_" + crypto.randomUUID().replaceAll("-", "");

function agent(principal: Principal) {
  const x = principal.oauthExecution;
  if (principal.purpose !== "oauth_agent_execution" || principal.type !== "agent"
    || principal.actor || !x || x.agentId !== principal.id || x.applicationId !== principal.clientId
    || !x.allowUserAuthorization || !x.userId) throw new ApiError("FORBIDDEN", "Explicit User Delegation is unavailable", 403);
  return x;
}
function account(principal: Principal, env: Bindings) {
  if (!env.OAUTH_ACCOUNT_APPLICATION_ID || principal.type !== "user" || principal.actor
    || principal.purpose || principal.clientId !== env.OAUTH_ACCOUNT_APPLICATION_ID
    || !principal.scopes.includes("profile:read")) {
    throw new ApiError("FORBIDDEN", "An authenticated LifeSpace Account User is required", 403);
  }
  return principal.id;
}
function approvalOrigin(env: Bindings): string {
  // These are deployment routes, not authorization semantics.
  // An explicit owner-configured override may replace the canonical host.
  const value = env.MCP_DELEGATION_ACCOUNT_ORIGIN ||
    (env.ENVIRONMENT === "staging" ? "https://account-staging.aisr.online"
      : env.ENVIRONMENT === "production" ? "https://account.aisr.online" : "");
  if (typeof value !== "string") throw new ApiError("OAUTH_NOT_CONFIGURED", "Delegation confirmation page is unavailable", 503);
  let url: URL;
  try { url = new URL(value); } catch { throw new ApiError("OAUTH_NOT_CONFIGURED", "Invalid approval origin", 503); }
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash
    || url.username || url.password) throw new ApiError("OAUTH_NOT_CONFIGURED", "Invalid approval origin", 503);
  return url.origin;
}
type OperationValidationCache = {config?:unknown; models:Map<string,Awaited<ReturnType<typeof getRuntimeModel>>>; external:Map<string,Awaited<ReturnType<typeof getExternalModel>>>};
const validationCache = ():OperationValidationCache => ({models:new Map(),external:new Map()});
async function serverOperation(env: Bindings, resource: string, spaceId: string, modelKey: string, operation: Op, cache=validationCache()) {
  const serverId = oauthMcpServerId(resource);
  if (!serverId) throw fail();
  if (cache.config === undefined) {
    const row = await env.DB.prepare("SELECT enabled,config_json FROM mcp_server_definitions WHERE id=?")
      .bind(serverId).first<{enabled:number;config_json:string}>();
    if (!row || row.enabled !== 1) throw fail();
    try { cache.config = JSON.parse(row.config_json); } catch { throw fail(); }
  }
  const config = cache.config;
  if (!config || typeof config !== "object" || Array.isArray(config)) throw fail();
  // Person is exposed as an ordinary consumer-facing "person" model, but
  // the exact Kernel target and current Grant stay Core-private.
  if (modelKey === PERSON_MODEL) {
    if (isContentOperation(operation) || ACTION.test(operation) || operation === "file_read" || operation === "file_upload" || isSemanticRelationOperation(operation)) throw fail();
    const resources = (config as {resources?: unknown}).resources;
    if (!Array.isArray(resources)) throw fail();
    const person = resources.find(r => r && typeof r === "object" && !Array.isArray(r)
      && (r as {resourceKey?:unknown}).resourceKey === PERSON_TARGET) as
        {operations?:unknown} | undefined;
    const selected = operation === "query" ? "list" : operation;
    if (!person || !Array.isArray(person.operations) || !person.operations.includes(selected)) throw fail();
    return accessOf(operation);
  }
  const entry = (config as {models?: unknown}).models;
  if (!Array.isArray(entry) || entry.length > 32) throw fail();
  const chosen = entry.find(x => x && typeof x === "object" && !Array.isArray(x)
    && (x as {modelKey?:unknown}).modelKey === modelKey) as {operations?: unknown} | undefined;
  if (!chosen || !Array.isArray(chosen.operations) || !chosen.operations.includes(operation)) throw fail();
  // OAuth Account approval must never issue an unusable Delegation just
  // because an MCP Server configuration lists an operation. Use the same
  // published Model origin and current Provider capability as Core runtime.
  if (!cache.models.has(modelKey)) cache.models.set(modelKey,await getRuntimeModel(env,modelKey));
  const model=cache.models.get(modelKey);
  if (!model) throw fail();
  if(isContentOperation(operation)){
    const required=contentOperationAccess(operation);
    if(model.definition.origin==="external"||model.definition.capabilities?.content?.enabled!==true||!model.definition.access.includes(required))throw fail();
    return required;
  }
  if(isSemanticRelationOperation(operation)){
    const required=semanticRelationOperationAccess(operation);
    if(!model.definition.semanticRelations?.outgoing?.length || !model.definition.access.includes(required))throw fail();
    if(model.definition.origin==="external"){
      if(!cache.external.has(modelKey))cache.external.set(modelKey,await getExternalModel(env,spaceId,modelKey));
      const bound=cache.external.get(modelKey);
      if(!bound || bound.status!=="active" || !bound.snapshot.capabilities.get
        ||(required==="write"&&bound.declared_access!=="write"))throw fail();
    }
    return required;
  }
  if (operation === "file_read" && model.definition.origin !== "external"
    && !nativeFileReadFields(model.definition).length) throw fail();
  if (operation === "file_upload" && model.definition.origin !== "external"
    && !nativeFileUploadFields(model.definition).length) throw fail();
  if (model.definition.origin === "external") {
    // Read and upload both require a live Space-bound Provider field,
    // not an assumed Native File capability or a new ACL.
    if (ACTION.test(operation)) throw fail();
    if (!cache.external.has(modelKey)) cache.external.set(modelKey,await getExternalModel(env,spaceId,modelKey));
    const bound=cache.external.get(modelKey);
    if (!bound || bound.status!=="active"
      || (operation === "file_read" ? !externalFileReadFields(bound).length
        : operation === "file_upload" ? !externalFileUploadFields(bound).length
          : !bound.snapshot.capabilities[operation as "get"|"query"|"create"|"update"|"delete"])
      || (accessOf(operation)==="write" && bound.declared_access!=="write")) throw fail();
    // Single-use External mutations are permitted. The Core External
    // Runtime consumes current Delegation in D1 BEFORE one Provider write
    // attempt; error/timeout never releases the Delegation. The Account
    // approval binds the same exact operation, scope, Client and Space.
  } else {
    const action=ACTION.exec(operation);
    const required:Access = action
      ? model.definition.actions?.[action[1]]?.access as Access
      : accessOf(operation);
    if ((required!=="read" && required!=="write")
      || !model.definition.access.includes(required)) throw fail();
    return required;
  }
  return accessOf(operation);
}
async function load(env: Bindings, id: string) {
  if (!ARQ.test(id)) throw fail();
  const row = await env.DB.prepare(
    "SELECT r.id,r.application_id,r.requesting_agent_id,r.intended_user_id,r.source_space_id," +
    "r.correlation_json,r.created_at,r.expires_at,t.status AS transition_status " +
    "FROM authorization_requests r LEFT JOIN authorization_request_transitions t ON t.request_id=r.id WHERE r.id=?"
  ).bind(id).first<RequestRow>();
  if (!row) throw fail();
  let binding: Binding | null = null;
  try { binding = JSON.parse(row.correlation_json || "null") as Binding; } catch { throw fail(); }
  if (!binding || binding.channel !== "oauth_mcp"
    || typeof binding.authorizationId !== "string" || !/^oaz_[A-Za-z0-9_-]{10,128}$/u.test(binding.authorizationId)
    || typeof binding.resource !== "string" || !oauthMcpServerId(binding.resource)
    || typeof binding.clientId !== "string" || typeof binding.reason !== "string") throw fail();
  const composite=binding.operations!==undefined;
  if (composite ? (binding.modelKey!==undefined || binding.operation!==undefined
    || !Array.isArray(binding.operations) || binding.operations.length<2
    || binding.operations.length>MAX_COMPOSITE_OPERATIONS)
    : (typeof binding.modelKey!=="string" || !MODEL.test(binding.modelKey)
      || !validOp(binding.operation))) throw fail();
  const operations=requestedOperations(binding);
  const unique=new Set<string>();
  for (const op of operations) {
    if (!op || typeof op!=="object" || Array.isArray(op)
      || typeof op.modelKey!=="string" || !MODEL.test(op.modelKey)
      || !validOp(op.operation) || (op.requestedAccess!==undefined
        && op.requestedAccess!=="read" && op.requestedAccess!=="write")) throw fail();
    const key=op.modelKey+":"+op.operation;
    if (unique.has(key)) throw fail();
    unique.add(key);
  }
  if (new Set(operations.map(op=>op.modelKey)).size>MAX_COMPOSITE_MODELS) throw fail();
  const details=await env.DB.prepare(
    "SELECT ordinal,target_type,target_id,max_access,max_uses,delegation_expires_at,remaining_redelegation_depth " +
    "FROM authorization_request_items WHERE request_id=? ORDER BY ordinal"
  ).bind(id).all<ItemRow>();
  if (details.results.length!==operations.length || details.results.some((item,i)=>
    item.ordinal!==i || item.target_type!=="model"
    || item.target_id!==delegationTarget(operations[i]!.modelKey)
    || item.max_access!==accessOf(operations[i]!.operation,operations[i]!.requestedAccess)
    || (item.max_uses!==1 && item.max_uses!==null)
    || (item.delegation_expires_at!==null && !Number.isFinite(Date.parse(item.delegation_expires_at)))
    || item.remaining_redelegation_depth!==0)) throw fail();
  return {row,binding,items:details.results};
}
async function delegationIds(env: Bindings, id: string): Promise<Map<number,string>> {
  const rows=await env.DB.prepare(
    "SELECT ordinal,delegation_id FROM authorization_request_delegations WHERE request_id=? ORDER BY ordinal"
  ).bind(id).all<{ordinal:number;delegation_id:string}>();
  return new Map(rows.results.map(x=>[x.ordinal,x.delegation_id]));
}
function summary(row: RequestRow, binding: Binding, delegations: Map<number,string>, items: ItemRow[]) {
  const operations=requestedOperations(binding);
  const shared={id:row.id,status:statusOf(row),applicationId:row.application_id,
    agentId:row.requesting_agent_id,spaceId:row.source_space_id,resource:binding.resource,
    clientId:binding.clientId,reason:binding.reason,expiresAt:row.expires_at};
  const lifetime=(i:number)=>({mode:items[i]?.max_uses===1?"once":items[i]?.delegation_expires_at?"timed":"until_revoked",
    maxUses:items[i]?.max_uses??null,expiresAt:items[i]?.delegation_expires_at??null});
  if (binding.operations) return {...shared,operations:operations.map((op,i)=>({
    modelKey:op.modelKey,operation:op.operation,
    ...(delegations.get(i)?{delegationId:delegations.get(i),lifetime:lifetime(i)}:{}),
  }))};
  const delegationId=delegations.get(0);
  return {...shared,modelKey:operations[0]!.modelKey,operation:operations[0]!.operation,
    ...(delegationId?{delegationId,lifetime:lifetime(0)}:{})};
}
async function liveConsent(env: Bindings, row: RequestRow, binding: Binding, selectedOrdinal?:number) {
  if (!env.IDENTITY || !env.CORE_IDENTITY_SHARED_SECRET) throw new ApiError("OAUTH_NOT_CONFIGURED", "OAuth introspection unavailable", 503);
  let response: Response;
  try {
    response = await env.IDENTITY.fetch("https://identity.internal/introspection/v1/oauth-delegation-authorizations", {
      method:"POST",
      headers: {"content-type":"application/json","x-lifespace-internal-secret":env.CORE_IDENTITY_SHARED_SECRET},
      body:JSON.stringify({
        authorizationId:binding.authorizationId,clientId:binding.clientId,resource:binding.resource,
        applicationId:row.application_id,agentId:row.requesting_agent_id,
        userId:row.intended_user_id,spaceId:row.source_space_id,
      }),
    });
  } catch { throw new ApiError("OAUTH_UNAVAILABLE", "Current OAuth authorization cannot be verified", 503); }
  const result = response.ok ? await response.json<{data?:{active?:boolean;scopes?:unknown;presentation?:{clientName?:unknown;applicationName?:unknown;agentName?:unknown;verifiedVendor?:unknown}}}>().catch(()=>null) : null;
  const scopes = result?.data?.scopes;
  if (result?.data?.active !== true || !Array.isArray(scopes)) {
    throw new ApiError("OAUTH_AUTHORIZATION_REVOKED", "OAuth authorization is unavailable", 403);
  }
  const operations=requestedOperations(binding);
  const selected=selectedOrdinal===undefined?operations:[operations[selectedOrdinal]];
  if (selected.some(op=>!op)) throw fail();
  const cache=validationCache();
  for (const op of selected) {
    const required=accessOf(op!.operation,op!.requestedAccess);
    if (!scopes.includes("resources:"+required))
      throw new ApiError("OAUTH_AUTHORIZATION_REVOKED","OAuth authorization is unavailable",403);
    const current=await serverOperation(env,binding.resource,row.source_space_id,op!.modelKey,op!.operation,cache);
    if (current!==required) throw fail();
  }
  return {scopes:scopes as string[],cache,identityPresentation:result.data.presentation};
}

// Projection only for an already verified Account request. Reuse the exact
// current model descriptors from liveConsent; no extra per-operation lookups.
const presentationName=(value:unknown,max=200):string|null=>typeof value==="string"&&value.trim()&&value.length<=max?value:null;
async function accountPresentation(env:Bindings,row:RequestRow,binding:Binding,live:Awaited<ReturnType<typeof liveConsent>>,accountPrincipal:Principal){
  const requested=requestedOperations(binding);
  const identity=live.identityPresentation;
  // The user and application are derived from the verified Account request and
  // exact live Identity binding, never from browser input. Current model/Person
  // eligibility gates *labels* only; a lost Grant cannot leak newly renamed
  // metadata, and the user can still refuse the original exact request.
  const user:Principal={type:"user",id:row.intended_user_id,clientId:row.application_id,scopes:live.scopes,tokenId:accountPrincipal.tokenId};
  const candidates=requested.flatMap((op,index)=>{
    if(op.modelKey===PERSON_MODEL)return [];
    const native=live.cache.models.get(op.modelKey);
    if(!native)return [];
    const external=live.cache.external.get(op.modelKey);
    const model=native.definition.origin==="external"?(external?externalAuthorityModel(external):null):native;
    return model?[{index,model,required:accessOf(op.operation,op.requestedAccess)}]:[];
  });
  const person=requested.filter(op=>op.modelKey===PERSON_MODEL);
  const [eligible,personOps]=await Promise.all([
    evaluateDelegationEligibleModels(env,user,row.source_space_id,candidates.map(({model,required})=>({model,required}))),
    person.length?projectPersonAuthorityOperations(env,user,row.source_space_id,person.map(op=>op.operation)):Promise.resolve([]),
  ]);
  const allowed=new Set(candidates.filter((_item,i)=>eligible[i]).map(item=>item.index));
  requested.forEach((op,i)=>{if(op.modelKey===PERSON_MODEL&&personOps.includes(op.operation))allowed.add(i);});
  const space=allowed.size?await env.DB.prepare("SELECT name FROM spaces WHERE id=? AND deleted_at IS NULL").bind(row.source_space_id).first<{name:string}>():null;
  return {
    clientName:presentationName(identity?.clientName),applicationName:presentationName(identity?.applicationName),
    agentName:presentationName(identity?.agentName),verifiedVendor:false,spaceName:presentationName(space?.name),
    operations:requested.map((op,index)=>{
      const model=allowed.has(index)?live.cache.models.get(op.modelKey):null;
      const action=ACTION.exec(op.operation);
      return {modelKey:op.modelKey,operation:op.operation,access:accessOf(op.operation,op.requestedAccess),
        modelName:allowed.has(index)&&op.modelKey===PERSON_MODEL?"人物":presentationName(model?.definition.display.singular),
        operationName:action?presentationName(model?.definition.actions?.[action[1]]?.title)??action[1]:op.operation};
    }),
  };
}
function assertAgentOwner(principal: Principal, row: RequestRow, binding: Binding) {
  const x=agent(principal);
  if (row.application_id !== principal.clientId || row.requesting_agent_id !== principal.id
    || row.intended_user_id !== x.userId || row.source_space_id !== x.spaceId
    || binding.clientId !== x.clientId || binding.authorizationId !== x.authorizationId
    || binding.resource !== x.resource) throw fail();
}
function assertAccountOwner(principal: Principal, env: Bindings, row: RequestRow) {
  const userId=account(principal,env);
  if (row.intended_user_id !== userId) throw fail();
}

async function approvedOperation(env:Bindings,principal:Principal,providedId:string){
  const x=principal.oauthExecution;
  if(!x?.delegationId || principal.type !== "user"
    || principal.id !== x.userId || principal.actor?.id !== x.agentId || !x.allowUserAuthorization) throw fail();
  const bindingRow = await env.DB.prepare(
    "SELECT r.id,r.application_id,r.requesting_agent_id,r.intended_user_id,r.source_space_id," +
    "r.correlation_json,r.created_at,r.expires_at,t.status AS transition_status,d.ordinal AS selected_ordinal " +
    "FROM authorization_request_delegations d JOIN authorization_requests r ON r.id=d.request_id " +
    "JOIN authorization_request_transitions t ON t.request_id=r.id " +
    "WHERE d.delegation_id=? AND t.status='approved'"
  ).bind(providedId).first<RequestRow & {selected_ordinal:number}>();
  if (!bindingRow) throw fail();
  const loaded=await load(env,bindingRow.id);
  if (loaded.row.application_id !== principal.clientId
    || loaded.row.intended_user_id !== principal.id || loaded.row.requesting_agent_id !== x.agentId
    || loaded.row.source_space_id !== x.spaceId || loaded.binding.authorizationId !== x.authorizationId
    || loaded.binding.clientId !== x.clientId || loaded.binding.resource !== x.resource) throw fail();
  const selected=requestedOperations(loaded.binding)[bindingRow.selected_ordinal];
  if (!selected || loaded.items[bindingRow.selected_ordinal]?.ordinal!==bindingRow.selected_ordinal) throw fail();
  return {loaded,selected,ordinal:bindingRow.selected_ordinal};
}

export async function requireOAuthMcpDelegatedOperation(
  env: Bindings, principal: Principal, method: string, path: string, providedId: string,
  targetDelegationId?:string, query?:URLSearchParams, batch?:OAuthBatchSelection,
): Promise<void|NonNullable<NonNullable<Principal["oauthExecution"]>["relationEndpoints"]>> {
  const x=principal.oauthExecution;
  if(!x || providedId!==x.delegationId)throw fail();
  const {loaded,selected,ordinal}=await approvedOperation(env,principal,providedId);
  const op=selected.operation;
  if (isOAuthBatchPath(method,path)) {
    if (path!=="/api/v1/spaces/"+x.spaceId+"/models/batch" || targetDelegationId || !batch
      || batch.modelKey!==selected.modelKey || batch.operation!==op || selected.modelKey===PERSON_MODEL
      || (batch.count>1 && loaded.items[ordinal]?.max_uses===1)) throw fail();
    await liveConsent(env,loaded.row,loaded.binding,ordinal);
    return;
  }
  // A non-consuming exact approved-operation preview is not business execution.
  // The discovery handler rechecks the current chain and actual scopes for both
  // ordinary and relation operations. A target selector is never accepted here.
  if(method==="GET"&&path==="/api/v1/spaces/"+x.spaceId+"/_discovery/operations"){
    if(targetDelegationId||!query||[...query.keys()].length!==2
      ||query.getAll("modelKey").length!==1||query.getAll("operation").length!==1
      ||query.get("modelKey")!==selected.modelKey
      ||(query.get("operation")!==op && (batchBaseOperation(query.get("operation")??"")!==op || selected.modelKey===PERSON_MODEL)))throw fail();
    await liveConsent(env,loaded.row,loaded.binding,ordinal);
    return;
  }
  const relation=oauthRelationOperation(method,path);
  if(relation){
    // Both explicit selectors must be approvals under the SAME current
    // verified OAuth authorization and exact operations. No second User
    // credential or model-wide fallback is accepted.
    if(op!==relation || !targetDelegationId || targetDelegationId===providedId
      || !/^dlg_[A-Za-z0-9_-]{1,128}$/u.test(targetDelegationId))throw fail();
    const target=await approvedOperation(env,principal,targetDelegationId);
    if(target.selected.operation!=="get" || target.selected.modelKey===PERSON_MODEL)throw fail();
    await liveConsent(env,loaded.row,loaded.binding,ordinal);
    await liveConsent(env,target.loaded.row,target.loaded.binding,target.ordinal);
    return {sourceModelKey:selected.modelKey,targetModelKey:target.selected.modelKey,
      operation:relation,targetDelegationId};
  }
  if(targetDelegationId || isSemanticRelationOperation(op))throw fail();
  const personPrefix="/api/v1/spaces/" + x.spaceId + "/people";
  if (selected.modelKey === PERSON_MODEL) {
    const personRecord=new RegExp("^"+personPrefix+"/per_[A-Za-z0-9_-]+$","u").test(path);
    const validPerson = op === "query" ? method === "GET" && path === personPrefix
      : op === "create" ? method === "POST" && path === personPrefix
      : op === "get" ? method === "GET" && personRecord
      : op === "update" ? method === "PATCH" && personRecord
      : op === "delete" ? method === "DELETE" && personRecord : false;
    if (!validPerson) throw fail();
    await liveConsent(env,loaded.row,loaded.binding,ordinal);
    return;
  }
  const prefix="/api/v1/spaces/" + x.spaceId + "/models/" + selected.modelKey + "/records";
  const action=ACTION.exec(op);
  const content=contentRouteOperation(method,path);
  const valid = isContentOperation(op)?content?.spaceId===x.spaceId&&content.modelKey===selected.modelKey&&content.operation===op : action
    ? method==="POST" && path.startsWith(prefix+"/")
      && /^rec_[A-Za-z0-9_-]+$/u.test(path.slice(prefix.length+1).split("/")[0])
      && path === prefix+"/"+path.slice(prefix.length+1).split("/")[0]+"/actions/"+action[1]
    : op==="file_upload" ? method==="POST" && (path===prefix.slice(0,-8)+"/file-uploads"
      || path.startsWith(prefix.slice(0,-8)+"/file-uploads/") && /^upl_[a-f0-9]{32}\/complete$/u.test(path.slice((prefix.slice(0,-8)+"/file-uploads/").length)))
    : op==="file_read" ? method==="POST" && path.startsWith(prefix+"/")
      && /^rec_[A-Za-z0-9_-]+\/file-downloads$/u.test(path.slice(prefix.length+1))
    : op==="query" ? method==="POST" && path===prefix+"/query"
    : op==="create" ? method==="POST" && path===prefix
    : op==="get" ? method==="GET" && /^rec_[A-Za-z0-9_-]+$/u.test(path.slice(prefix.length+1)) && path.startsWith(prefix+"/")
    : (op==="update" || op==="delete") && method===(op==="update"?"PATCH":"DELETE")
      && path.startsWith(prefix+"/") && /^rec_[A-Za-z0-9_-]+$/u.test(path.slice(prefix.length+1));
  if (!valid) throw fail();
  await liveConsent(env,loaded.row,loaded.binding,ordinal);
}

export function registerOAuthDelegationRoutes(app: App): void {

  // Account-only self-service listing and revocation; independent of current
  // OAuth consent so a user can withdraw a grant even after disconnecting the client.
  app.get("/api/v1/me/oauth/delegations",async c=>{
    const userId=account(c.get("principal"),c.env);
    const raw=c.req.query("offset")??"0";
    if (!/^(0|[1-9][0-9]{0,3})$/u.test(raw))
      throw new ApiError("INVALID_REQUEST","Invalid delegation page",400);
    const offset=Number(raw);
    const rows=await c.env.DB.prepare(`SELECT d.id,d.application_id,d.source_space_id,d.actor_id,
        d.created_at,d.expires_at,d.max_uses,r.correlation_json,rd.ordinal
      FROM delegations d
      JOIN authorization_request_delegations rd ON rd.delegation_id=d.id
      JOIN authorization_requests r ON r.id=rd.request_id
      WHERE r.intended_user_id=? AND d.principal_type='user' AND d.principal_id=?
        AND d.actor_type='agent' AND d.parent_delegation_id IS NULL
        AND d.application_id=r.application_id AND d.source_space_id=r.source_space_id
        AND d.revoked_at IS NULL AND d.consumed_at IS NULL
        AND (d.expires_at IS NULL OR julianday(d.expires_at)>julianday('now'))
        AND (CASE WHEN json_valid(r.correlation_json) THEN
          json_extract(r.correlation_json,'$.channel') ELSE '' END)='oauth_mcp'
      ORDER BY d.created_at DESC,d.id DESC LIMIT 51 OFFSET ?`)
      .bind(userId,userId,offset).all<{
        id:string;application_id:string;source_space_id:string;actor_id:string;
        created_at:string;expires_at:string|null;max_uses:number|null;correlation_json:string;ordinal:number;
      }>();
    const items=rows.results.slice(0,50).map(row=>{
      const binding=JSON.parse(row.correlation_json) as Binding;
      const selected=requestedOperations(binding)[row.ordinal];
      if (!selected) throw fail();
      return {id:row.id,applicationId:row.application_id,spaceId:row.source_space_id,
        agentId:row.actor_id,clientId:binding.clientId,resource:binding.resource,
        modelKey:selected.modelKey,operation:selected.operation,
        createdAt:row.created_at,expiresAt:row.expires_at,
        mode:row.max_uses===1?"once":row.expires_at?"timed":"until_revoked"};
    });
    c.header("Cache-Control","no-store");
    return c.json(success({items,nextOffset:rows.results.length>50?offset+50:null}));
  });
  app.post("/api/v1/me/oauth/delegations/:delegationId/revoke",async c=>{
    const userId=account(c.get("principal"),c.env);
    const id=c.req.param("delegationId");
    if (!/^dlg_[A-Za-z0-9_-]+$/u.test(id) || await c.req.text()!=="{}") throw fail();
    const eligible=await c.env.DB.prepare(`SELECT d.id FROM delegations d
      JOIN authorization_request_delegations rd ON rd.delegation_id=d.id
      JOIN authorization_requests r ON r.id=rd.request_id
      WHERE d.id=? AND r.intended_user_id=? AND d.principal_type='user' AND d.principal_id=?
        AND d.actor_type='agent' AND d.parent_delegation_id IS NULL
        AND d.application_id=r.application_id AND d.source_space_id=r.source_space_id
        AND (CASE WHEN json_valid(r.correlation_json) THEN
          json_extract(r.correlation_json,'$.channel') ELSE '' END)='oauth_mcp'
        AND d.revoked_at IS NULL AND d.consumed_at IS NULL
      LIMIT 1`).bind(id,userId,userId).first<{id:string}>();
    if (!eligible) throw fail();
    const result=await c.env.DB.prepare("UPDATE delegations SET revoked_at=? WHERE id=? AND principal_type='user' AND principal_id=? AND revoked_at IS NULL AND consumed_at IS NULL")
      .bind(new Date().toISOString(),id,userId).run();
    if (!result.meta.changes) throw fail();
    c.header("Cache-Control","no-store");
    return c.json(success({id,revoked:true}));
  });
  app.post("/api/v1/spaces/:spaceId/oauth-delegation-requests", async c=>{
    const principal=c.get("principal"), x=agent(principal);
    const spaceId=c.req.param("spaceId");
    if (x.spaceId!==spaceId) throw fail();
    const raw=await c.req.text();
    if (new TextEncoder().encode(raw).byteLength>16_384) throw new ApiError("INVALID_REQUEST","Request too large",413);
    let input:unknown;
    try {input=JSON.parse(raw);} catch {throw new ApiError("INVALID_REQUEST","Invalid request",400);}
    if (!input || typeof input!=="object" || Array.isArray(input)) throw new ApiError("INVALID_REQUEST","Invalid request",400);
    const v=input as Record<string,unknown>;
    if (Object.keys(v).some(key=>!["modelKey","operation","operations","reason"].includes(key))
      || typeof v.reason!=="string" || v.reason.trim().length<4 || v.reason.trim().length>250)
      throw new ApiError("INVALID_REQUEST","A model, supported operations and concise reason are required",400);
    const composite=v.operations!==undefined;
    const requested=composite?v.operations:[{modelKey:v.modelKey,operation:v.operation}];
    if (!Array.isArray(requested) || !requested.length
      || (composite && (v.modelKey!==undefined || v.operation!==undefined
        || requested.length<2 || requested.length>MAX_COMPOSITE_OPERATIONS))
      || requested.some(op=>!op || typeof op!=="object" || Array.isArray(op)
        || Object.keys(op).sort().join(",")!=="modelKey,operation"
        || typeof op.modelKey!=="string" || !MODEL.test(op.modelKey)
        || !validOp(op.operation)))
      throw new ApiError("INVALID_REQUEST","Invalid Model operations",400);
    const selected=requested as Array<{modelKey:string;operation:Op}>;
    if (new Set(selected.map(op=>op.modelKey+":"+op.operation)).size!==selected.length)
      throw new ApiError("INVALID_REQUEST","Duplicate operation in the same approval",400);
    if (new Set(selected.map(op=>op.modelKey)).size>MAX_COMPOSITE_MODELS)
      throw new ApiError("INVALID_REQUEST","Too many distinct models in the same approval",400);
    const operations:BoundOperation[]=[];
    const cache=validationCache();
    for (const op of selected) {
      const required=await serverOperation(c.env,x.resource,spaceId,op.modelKey,op.operation,cache);
      if (!principal.scopes.includes("resources:"+required))
        throw new ApiError("FORBIDDEN","Client did not request the operation's OAuth Scope",403);
      operations.push({...op,requestedAccess:required});
    }
    const origin=approvalOrigin(c.env);
    const now=new Date();
    const count=await c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM authorization_requests r LEFT JOIN authorization_request_transitions t ON t.request_id=r.id "+
      "WHERE r.requesting_agent_id=? AND r.intended_user_id=? AND r.source_space_id=? AND r.created_at>? AND t.request_id IS NULL"
    ).bind(x.agentId,x.userId,spaceId,new Date(now.getTime()-15*60000).toISOString()).first<{n:number}>();
    if ((count?.n||0)>=APPROVAL_LIMIT) throw new ApiError("RATE_LIMITED","Too many pending approvals",429);
    const requestId=uuid("arq");
    const expiration=new Date(now.getTime()+ACCOUNT_TIMEOUT_MINUTES*60000).toISOString();
    const delegationExpiresAt=new Date(now.getTime()+DELEGATION_TIMEOUT_MINUTES*60000).toISOString();
    const binding:Binding={channel:"oauth_mcp",authorizationId:x.authorizationId,clientId:x.clientId,
      resource:x.resource,reason:v.reason.trim(),...(composite?{operations}:{...operations[0]})};
    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO authorization_requests(id,application_id,requesting_agent_id,intended_user_id,source_space_id,"+
        "request_ttl_minutes,fingerprint,reuse_key,correlation_json,created_at,expires_at) "+
        "VALUES(?,?,?,?,?,?,?,?,?,?,?)"
      ).bind(requestId,principal.clientId,x.agentId,x.userId,spaceId,ACCOUNT_TIMEOUT_MINUTES,
        uuid("fingerprint"),uuid("oauth_reuse"),JSON.stringify(binding),now.toISOString(),expiration),
      c.env.DB.prepare(
        "INSERT INTO authorization_request_items(request_id,ordinal,target_type,target_id,max_access,max_uses,delegation_expires_at,remaining_redelegation_depth) "+
        "SELECT ?,CAST(key AS INTEGER),'model',json_extract(value,'$[0]'),json_extract(value,'$[1]'),1,?,0 FROM json_each(?)"
      ).bind(requestId,delegationExpiresAt,JSON.stringify(operations.map(op=>[delegationTarget(op.modelKey),op.requestedAccess]))),
    ]);
    c.header("Cache-Control","no-store");
    return c.json(success({id:requestId,status:"pending",approvalUrl:origin+"/delegation?request_id="+requestId,
      expiresAt:expiration,...(composite?{operations:selected}:{modelKey:selected[0]!.modelKey,operation:selected[0]!.operation})}),201);
  });
  app.get("/api/v1/spaces/:spaceId/oauth-delegation-requests/:requestId",async c=>{
    const principal=c.get("principal");
    const loaded=await load(c.env,c.req.param("requestId"));
    assertAgentOwner(principal,loaded.row,loaded.binding);
    if (loaded.row.source_space_id!==c.req.param("spaceId")) throw fail();
    c.header("Cache-Control","no-store");
    return c.json(success(summary(loaded.row,loaded.binding,
      statusOf(loaded.row)==="approved"?await delegationIds(c.env,loaded.row.id):new Map(),loaded.items)));
  });
  app.get("/api/v1/me/oauth/delegation-requests/:requestId",async c=>{
    const loaded=await load(c.env,c.req.param("requestId"));
    assertAccountOwner(c.get("principal"),c.env,loaded.row);
    const live=await liveConsent(c.env,loaded.row,loaded.binding);
    const presentation=await accountPresentation(c.env,loaded.row,loaded.binding,live,c.get("principal"));
    c.header("Cache-Control","no-store");
    return c.json(success({...summary(loaded.row,loaded.binding,
      statusOf(loaded.row)==="approved"?await delegationIds(c.env,loaded.row.id):new Map(),loaded.items),presentation}));
  });
  app.post("/api/v1/me/oauth/delegation-requests/:requestId/:decision",async c=>{
    const loaded=await load(c.env,c.req.param("requestId"));
    const principal=c.get("principal"),userId=account(principal,c.env);
    if (loaded.row.intended_user_id!==userId) throw fail();
    if (c.req.param("decision")!=="approve" && c.req.param("decision")!=="deny") throw fail();
    const body=await c.req.text();
    const isApprove=c.req.param("decision")==="approve";
    if (!isApprove && body!=="{}") throw new ApiError("INVALID_REQUEST","Deny accepts no options",400);
    // The authenticated Account User chooses the lifetime, never the OAuth Agent.
    // Legacy "{}" approvals retain the safe once-only default.
    const lifetime=isApprove ? approvalLifetime(body,new Date()) : null;
    if (isApprove && requestedOperations(loaded.binding).some(op=>op.operation==="file_upload"||op.operation==="content_file_upload")
      && lifetime?.mode==="once") {
      throw new ApiError("FILE_UPLOAD_SINGLE_USE_UNSUPPORTED","Multi-step upload requires timed or until-revoked Delegation",422);
    }
    const current=statusOf(loaded.row);
    if (current!=="pending") throw new ApiError("AUTHORIZATION_REQUEST_NOT_PENDING","Approval is no longer pending",409);
    const {scopes}=await liveConsent(c.env,loaded.row,loaded.binding);
    const now=new Date().toISOString();
    if (!isApprove) {
      await c.env.DB.prepare(
        "INSERT INTO authorization_request_transitions(request_id,status,transitioned_at,actor_type,actor_id) VALUES(?,'denied',?,'user',?)"
      ).bind(loaded.row.id,now,userId).run();
      return c.json(success({id:loaded.row.id,status:"denied"}));
    }
    const delegated:Principal={type:"user",id:userId,clientId:loaded.row.application_id,
      scopes,tokenId:principal.tokenId};
    const constraints={...(lifetime!.maxUses===1?{maxUses:1 as const}:{}),
      ...(lifetime!.expiresAt?{expiresAt:lifetime!.expiresAt}:{}),remainingRedelegationDepth:0};
    const issues=await prepareDelegationIssues(c.env,delegated,loaded.row.source_space_id,
      loaded.items.map(item=>({
        actor:{type:"agent" as const,id:loaded.row.requesting_agent_id},
        scope:{target:{type:"model" as const,id:item.target_id},maxAccess:item.max_access},
        constraints,
      })),{type:"user",id:userId});
    await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO authorization_request_transitions(request_id,status,transitioned_at,actor_type,actor_id) VALUES(?,'approved',?,'user',?)"
      ).bind(loaded.row.id,now,userId),
      c.env.DB.prepare(
        "UPDATE authorization_request_items SET max_uses=?,delegation_expires_at=? WHERE request_id=?"
      ).bind(lifetime!.maxUses,lifetime!.expiresAt,loaded.row.id),
      ...delegationIssueStatements(c.env,delegated,loaded.row.source_space_id,issues),
      c.env.DB.prepare(
        "INSERT INTO authorization_request_delegations(request_id,ordinal,delegation_id) "+
        "SELECT ?,CAST(key AS INTEGER),value FROM json_each(?)"
      ).bind(loaded.row.id,JSON.stringify(issues.map(issue=>issue.delegationId))),
    ]);
    c.header("Cache-Control","no-store");
    return c.json(success({id:loaded.row.id,status:"approved",
      delegations:delegationIssueDtos(delegated,loaded.row.source_space_id,issues)}));
  });
}
