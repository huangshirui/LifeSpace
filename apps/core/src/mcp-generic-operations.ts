import { isContentOperation, contentOperationAccess, type ContentOperation } from "./content-operations";
// Current authorized operation catalog for protocol-neutral consumers.
// Storage kind and source model are strictly Core-internal. The public DTO
// contains no origin, provider, Person Directory identifier or route binding.
import type { Context, Hono } from "hono";
import { nativeFileReadFields, nativeFileUploadFields, nativeEncryptedFileFields, externalFileUploadFields, externalFileReadFields } from "./file-read-fields";
import { requireDirectoryAccess } from "./person-directory";
import { requireAgentDelegationSelection } from "./agent-delegation-selection";
import { currentMcpOAuthQueryPolicy } from "./mcp-oauth-server-policy";
import { applicationModelCatalog, configurationAccess } from "./configuration-model-discovery";
import { getExternalModel, externalAuthorityModel } from "./external-model";
import { externalSemanticDetail } from "./external-runtime";
import { evaluateModelAccessMany, type ModelAccessRequest, type ModelAuthorityTarget } from "./model-authorization";
import { getRuntimeModel } from "./model-registry";
import { isSemanticRelationOperation, semanticRelationOperationAccess, type SemanticRelationOperation } from "./semantic-relation-definition";
import { semanticRelationOperationInputSchema } from "./semantic-relation-model-contract";
import { discoveryPrincipal, evaluateDelegationEligibleModels, projectPersonAuthorityOperations } from "./authority-capability-discovery";
import { projectModelSemanticFacts } from "./model-semantic-projection";
import { getActiveModelContract } from "./model-contract-store";
import { getOrCreateActiveModelContract } from "./model-contract-service";
import { authorityD1Observer, measurePerformancePhase } from "./performance-timing";
import type { Bindings, Principal, Variables } from "./env";
import { ApiError, success } from "./http";
import { batchBaseOperation, oauthBatchSelection, projectNativeBatchInput, type BatchProjectionOperation } from "./mcp-batch-operation";

type AppEnv={Bindings:Bindings;Variables:Variables};
type ContextApp=Context<AppEnv>;
type Access="read"|"write";
type Kind="native"|"external"|"person"|"action";
type Operation=ContentOperation|"query"|"get"|"create"|"update"|"delete"|"file_read"|"file_upload"|SemanticRelationOperation|BatchProjectionOperation|`action:${string}`;
type Contract={ contractId?:string; modelKey:string; display:string; operation:Operation;
  operationRef:string; inputSchema:Record<string,unknown>; title:string; description:string;
  requiredScopes:string[]; };
type Entry={dto:Contract;kind:Kind;target:string;actionKey?:string};
type JsonSchema=Record<string,unknown>;
const MODEL=/^[a-z][a-z0-9_]{1,62}$/u;
const ID=/^[A-Za-z0-9_-]{1,160}$/u;
const OP_REF=/^op_[a-f0-9]{64}$/u;
const MAX_OPERATIONS=128;
const denied=()=>new ApiError("NOT_FOUND","Operation unavailable",404);
const schemaString={type:"string",minLength:1,maxLength:160};
const version={type:"integer",minimum:1};
function operationSchema(spaceId:string,op:Operation,data?:JsonSchema,recordId?:JsonSchema):JsonSchema {
  const properties:JsonSchema={spaceId:{type:"string",enum:[spaceId]}};
  const required=["spaceId"];
  if(op==="get"||op==="update"||op==="delete"||op==="file_read"||op.startsWith("action:")||isContentOperation(op)) {
    properties.recordId=recordId??schemaString;
    required.push("recordId");
  }
  if(op==="content_update"||op==="content_delete"||op==="content_file_read"){
    properties.entryId={type:"string",pattern:"^cnt_[a-f0-9]{32}$"};required.push("entryId");
  }
  let definitions:Record<string,unknown>|undefined;
  if(op!=="get"&&op!=="content_file_read"){
    const wireData=structuredClone(data??{type:"object",additionalProperties:false});
    if(wireData.$defs && typeof wireData.$defs==="object"&&!Array.isArray(wireData.$defs)){
      definitions=wireData.$defs as Record<string,unknown>;
      delete wireData.$defs;
    }
    properties.data=wireData;
    if(op!=="query"&&op!=="content_list")required.push("data");
  }
  return {type:"object",additionalProperties:false,properties,required,
    ...(definitions?{$defs:definitions}:{})};
}
export function fileUploadInputSchema(fieldKeys: string[], external: boolean, encryptedFieldKeys: readonly string[] = []): JsonSchema {
  const encrypted = external ? [] : fieldKeys.filter(key => encryptedFieldKeys.includes(key));
  const ordinary = fieldKeys.filter(key => !encrypted.includes(key));
  const beginRequired = ["fieldKey",...(external?["recordId"]:[]),"name","contentType","size"];
  // Keep the unencrypted/External projection byte-for-byte compatible.
  const begin = encrypted.length ? [
    ...(ordinary.length ? [{properties:{phase:{const:"begin"},fieldKey:{enum:ordinary}},required:beginRequired,
      not:{anyOf:[{required:["uploadId"]},{required:["encryption"]}]}}] : []),
    {properties:{phase:{const:"begin"},fieldKey:{enum:encrypted}},required:[...beginRequired,"encryption"],not:{required:["uploadId"]}},
  ] : [{properties:{phase:{const:"begin"}},required:beginRequired,not:{required:["uploadId"]}}];
  return {
    type: "object", additionalProperties: false,
    properties: {
      phase: {type:"string",enum:["begin","complete"]},
      fieldKey: {type:"string",enum:fieldKeys},
      recordId: {type:"string",pattern:"^rec_[A-Za-z0-9_-]+$",maxLength:256},
      name: {type:"string",minLength:1,maxLength:512},
      contentType: {type:"string",minLength:1,maxLength:255},
      size: {type:"integer",minimum:1},
      uploadId: {type:"string",pattern:"^upl_[a-f0-9]{32}$"},
      ...(encrypted.length ? {encryption:{type:"string",const:"lsf1",description:"Required on begin for encrypted fields. Encrypt locally before PUT; never upload plaintext."}} : {}),
    },
    required: ["phase"],
    oneOf: [
      ...begin,
      {properties:{phase:{const:"complete"}},required:["uploadId"],
        not:{anyOf:["fieldKey","recordId","name","contentType","size",...(encrypted.length?["encryption"]:[])].map(key=>({required:[key]}))}},
    ],
  };
}
async function ref(key:string) {
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key));
  return "op_"+Array.from(new Uint8Array(hash)).map(x=>x.toString(16).padStart(2,"0")).join("");
}
function names(value:unknown):string {
  return typeof value==="string"&&value.trim()?value:"Model";
}
function canonicalFieldSchema(field:Record<string,unknown>):JsonSchema {
  if(field.valueSchema && typeof field.valueSchema==="object"&&!Array.isArray(field.valueSchema))
    return structuredClone(field.valueSchema as JsonSchema);
  const type=field.type;
  if(type==="integer"||type==="number"||type==="boolean")return {type};
  if(type==="person_list"||type==="record_list"||type==="file_list")return {type:"array"};
  if(type==="date")return {type:"string",format:"date"};
  if(type==="instant")return {type:"string",format:"date-time"};
  if(type==="text"||type==="string"||type==="enum")return {type:"string"};
  // Unknown provider-specific syntax is never guessed. Core is the final
  // validator; permissive schema here is preferable to false semantics.
  return {};
}
function externalDataSchema(detail:ReturnType<typeof externalSemanticDetail>):JsonSchema {
  const fields=detail.fields.filter(f=>f.writable);
  const properties=Object.fromEntries(fields.map(f=>[f.key,canonicalFieldSchema(f as unknown as Record<string,unknown>)]));
  return {type:"object",additionalProperties:false,properties};
}
const personName={type:"string",minLength:1,maxLength:100};
const altNames={type:"array",maxItems:20,items:personName};
const personPatch={type:"object",additionalProperties:false,
  properties:{set:altNames,add:altNames,remove:altNames,
    rename:{type:"array",maxItems:20,items:{type:"object",additionalProperties:false,
      properties:{from:personName,to:personName},required:["from","to"]}}}};
function personData(op:Operation):JsonSchema {
  if(op==="query")return {type:"object",additionalProperties:false,properties:{
    search:{type:"string",minLength:1,maxLength:100},limit:{type:"integer",minimum:1,maximum:100},
    cursor:{type:"string",minLength:1,maxLength:2048}}};
  if(op==="create")return {type:"object",additionalProperties:false,
    properties:{displayName:personName,alternateNames:altNames},required:["displayName"]};
  if(op==="update")return {type:"object",additionalProperties:false,
    properties:{version,displayName:personName,alternateNames:personPatch},required:["version"]};
  if(op==="delete")return {type:"object",additionalProperties:false,properties:{version},required:["version"]};
  return {type:"object",additionalProperties:false};
}
type ProjectionFilter={modelKey:string;operation?:string};
type ProjectionOptions={filter?:ProjectionFilter;eligibility:boolean;configuration:boolean;includeBatch:boolean};
function projectionOptions(c:ContextApp):ProjectionOptions{
  const params=new URL(c.req.url).searchParams;
  const modelKey=params.get("modelKey"),operation=params.get("operation"),mode=params.get("mode"),includeBatch=params.get("includeBatch");
  if([...params.keys()].some(key=>key!=="modelKey"&&key!=="operation"&&key!=="mode"&&key!=="includeBatch")
    ||params.getAll("modelKey").length>1||params.getAll("operation").length>1||params.getAll("mode").length>1
    ||params.getAll("includeBatch").length>1||(includeBatch!==null&&includeBatch!=="true")
    ||(mode!==null&&mode!=="delegation_request"&&mode!=="configuration")
    ||(modelKey!==null&&!MODEL.test(modelKey))
    ||(operation!==null&&(!modelKey||!/^(query|get|create|update|delete|batch_create|batch_update|batch_delete|file_read|file_upload|content_list|content_create|content_update|content_delete|content_file_read|content_file_upload|relation_create|relation_get|relation_query|relation_delete|action:[a-z][a-z0-9_-]{0,62})$/u.test(operation))))
    throw new ApiError("INVALID_REQUEST","Invalid operation projection filter",400);
  return {eligibility:mode==="delegation_request",configuration:mode==="configuration",includeBatch:includeBatch==="true",...(modelKey?{filter:{modelKey,...(operation===null?{}:{operation})}}:{})};
}
async function manifest(c:ContextApp,targetRef?:string,filter?:ProjectionFilter,eligibility=false,configuration=false,includeBatch=false):Promise<Entry[]>{
  const principal=c.get("principal"),execution=principal.oauthExecution;
  const spaceId=c.req.param("spaceId");
  if(!spaceId)throw denied();
  const trusted=principal.purpose==="agent_api"&&principal.type==="agent"&&!principal.actor;
  const represented=principal.purpose==="oauth_agent_execution"&&principal.type==="user"&&Boolean(principal.actor);
  const selector=trusted||represented?c.req.header("x-lifespace-delegation-id"):undefined;
  // The auth middleware validates the exact approved operation in the query.
  // Never accept represented OAuth on the generic invoke route or other modes.
  if(represented&&(!selector||selector!==execution?.delegationId||targetRef||eligibility||configuration
    ||!filter?.modelKey||!filter.operation||c.req.method!=="GET"
    ||c.req.path!=="/api/v1/spaces/"+spaceId+"/_discovery/operations"))throw denied();
  const trustedResource=trusted?c.req.header("x-lifespace-mcp-resource"):undefined;
  if(!trusted&&(principal.purpose!=="oauth_agent_execution"||!execution||execution.spaceId!==spaceId
    ||(principal.actor&&!represented)||!execution.serverId||!execution.modelOperations||!execution.personOperations))throw denied();
  if(trusted&&eligibility)throw denied();
  if(configuration&&(!trusted||selector!==undefined||targetRef))throw denied();
  const metadataOnly=eligibility||configuration;
  // Opt-in keeps older protocol consumers on their unchanged catalog. The
  // opaque ref and an exact batch filter are explicit opt-ins as well.
  const allowBatch=!trusted&&!metadataOnly&&(includeBatch||Boolean(targetRef)||Boolean(batchBaseOperation(filter?.operation??"")));
  // Identity authenticates Agent×Application. MCP Resource narrows operation
  // exposure; it is not a Space enrollment or an independent Data Grant.
  if(trusted){
    if(!trustedResource)throw denied();
    await requireAgentDelegationSelection(c.env,principal,spaceId,selector);
  }
  const policy=trusted?await currentMcpOAuthQueryPolicy(c.env.DB,trustedResource!,"GET",
      "/api/v1/spaces/"+spaceId+"/_discovery/operations")
    :{serverId:execution!.serverId!,modelOperations:execution!.modelOperations!,
      personOperations:execution!.personOperations!};
  // Eligibility is an explicit, non-executing projection of the intended
  // User's current authority, using only the live Identity-bound OAuth User.
  // It never accepts a caller-supplied User, mints a token, selects a Delegation
  // or changes the authenticated Principal used for invocation.
  if(eligibility&&(targetRef||!execution?.allowUserAuthorization||!execution.userId
    ||principal.type!=="agent"||!principal.scopes.includes("resources:read")))throw denied();
  const projectedPrincipal:Principal=eligibility
    ?{type:"user",id:execution!.userId!,clientId:principal.clientId,tokenId:principal.tokenId,scopes:[...principal.scopes]}
    :trusted||represented?principal:discoveryPrincipal(principal,"write");
  const out:Entry[]=[];
  const operationRef=(kind:Kind,key:string,op:string)=>ref([policy.serverId,spaceId,key,op,kind].join(":"));
  const matches=async(kind:Kind,key:string,op:string)=>
    (!filter||(filter.modelKey===key&&(!filter.operation||filter.operation===op)))
    &&(!targetRef||await operationRef(kind,key,op)===targetRef);
  const validCrud=(op:string)=>["query","get","create","update","delete"].includes(op);
  type Candidate={key:string;configured:string[];model:NonNullable<Awaited<ReturnType<typeof getRuntimeModel>>>;
    bound:Awaited<ReturnType<typeof getExternalModel>>;authority:ModelAuthorityTarget;
    semantic?:ReturnType<typeof projectModelSemanticFacts>};
  const candidates:Candidate[]=[];
  const requests:ModelAccessRequest[]=[];
  const requested:{key:string;access:Access}[]=[];
  // Resolve stable metadata and select the opaque target before any mutable
  // model authority or External binding reads. Full discovery batches every
  // selected model's current authority, de-duplicating read/write snapshots.
  for(const [key,operations] of Object.entries(policy.modelOperations)){
    if(!MODEL.test(key)||!Array.isArray(operations)||!operations.length)throw denied();
    if(filter&&filter.modelKey!==key)continue;
    const model=await getRuntimeModel(c.env,key);
    if(!model)continue;
    const external=model.definition.origin==="external";
    const configured:string[]=[];
    for(const op of operations){
      if(validCrud(op)){
        if(await matches(external?"external":"native",key,op))configured.push(op);
        if(allowBatch&&!external&&["create","update","delete"].includes(op)&&await matches("native",key,"batch_"+op))configured.push("batch_"+op);
      }else if(op==="file_read"&&(
        external?await matches("external",key,op):nativeFileReadFields(model.definition).length&&await matches("native",key,op)
      ))configured.push(op);
      else if(op==="file_upload"&&(
        external?await matches("external",key,op):nativeFileUploadFields(model.definition).length&&await matches("native",key,op)
      ))configured.push(op);
      else if(!external&&isContentOperation(op)&&model.definition.capabilities?.content?.enabled===true&&await matches("native",key,op))configured.push(op);
      else if(!external&&op.startsWith("action:")&&await matches("action",key,op))configured.push(op);
    }
    if(!configured.length)continue;
    const bound=external?await getExternalModel(c.env,spaceId,key):null;
    if(external&&!bound)continue;
    const authority=bound?externalAuthorityModel(bound):model;
    const semantic=external?undefined:projectModelSemanticFacts(model);
    candidates.push({key,configured,model,bound,authority,semantic});
    const needed=new Set<Access>();
    for(const op of configured){
      if(isContentOperation(op))needed.add(contentOperationAccess(op));
      else if(op==="query"||op==="get"||op==="file_read")needed.add("read");
      else if(validCrud(op)||op==="file_upload"||batchBaseOperation(op))needed.add("write");
      else{
        const action=semantic?.actions.find(a=>a.key===op.slice(7));
        if(action?.access==="read"||action?.access==="write")needed.add(action.access);
      }
    }
    for(const access of needed){
      if((eligibility||trusted||represented)&&!principal.scopes.includes("resources:"+access))continue;
      requested.push({key,access});
      requests.push({model:authority,required:access,...((trusted||represented)&&selector!==undefined?{selector:{delegationId:selector}}:{}),observeAuthorityBatch:authorityD1Observer(c)});
    }
  }
  const permissions=new Map<string,{read:boolean;write:boolean}>();
  if(configuration){
    const catalog=await applicationModelCatalog(c.env,principal.clientId);
    for(const {key,model} of candidates){
      const max=catalog.get(key);
      const access=max?configurationAccess(principal,model,max):[];
      permissions.set(key,{read:access.includes("read"),write:access.includes("write")});
    }
  }else if(principal.scopes.includes("resources:read")&&requests.length){
    // The hypothetical write Scope only controls discoverability, never
    // invocation. Both levels read the same current base-Authority snapshot.
    const eligible=eligibility
      ? await evaluateDelegationEligibleModels(c.env,projectedPrincipal,spaceId,requests)
      : (await evaluateModelAccessMany(c.env,projectedPrincipal,spaceId,requests)).map(result=>{
          if(!result.ok&&![403,404,405].includes(result.error.status))throw result.error;
          return result.ok;
        });
    eligible.forEach((allowed,i)=>{
      const {key,access}=requested[i]!;
      const permission=permissions.get(key)??{read:false,write:false};
      permission[access]=allowed;
      permissions.set(key,permission);
    });
  }
  // One immutable contract read per tool-list request, not one D1 lookup
  // for each model and operation.
  let contractCache: Awaited<ReturnType<typeof getOrCreateActiveModelContract>> | undefined;
  const currentContract=async()=>{
    if(!contractCache) contractCache=(await getActiveModelContract(c.env))
      ??(await getOrCreateActiveModelContract(c.env));
    return contractCache;
  };
  const push=async(kind:Kind,modelKey:string,display:string,operation:Operation,data?:JsonSchema,actionKey?:string,access:Access=["query","get","file_read"].includes(operation)?"read":"write")=>{
    if(out.length>=(allowBatch?MAX_OPERATIONS+96:MAX_OPERATIONS))throw new ApiError("OPERATION_LIMIT","Too many configured MCP operations",413);
    const opRef=await operationRef(kind,modelKey,operation);
    if(targetRef&&opRef!==targetRef)return;
    const dataSchema=metadataOnly?{}:operationSchema(spaceId,operation,data);
    const toolOp=operation.startsWith("action:")?"action":operation;
    out.push({kind,target:modelKey,actionKey,
      dto:{modelKey,display,operation,operationRef:opRef,
        inputSchema:dataSchema,title:toolOp+" "+display,
        requiredScopes:access==="read"?["resources:read"]:["resources:read","resources:write"],
        description:batchBaseOperation(operation)
          ?"Execute 1-20 records of this exact model and operation using native Batch. Default atomicConsistency=true; false returns independent item outcomes. Multi-item represented execution requires repeatable approval of the matching single operation. No selector overrides or semantic relations."
          :operation==="file_read"
          ?"Resolve the selected record-linked file using current Core authority. Native files return a short-lived signed URL; Provider files return a freshly retrieved HTTPS reference, with expiry only if the Provider supplies it. Fetch directly; keep the URL confidential. When encryption metadata is returned, bytes are opaque ciphertext requiring client-side decryption. Do not persist it as File identity."
          :operation==="file_upload"
          ?"Begin or complete a file upload supported by the current model field. Begin returns a temporary signed PUT URL and required headers; transfer bytes directly, then complete with uploadId. If the selected field requires encryption, explicitly acknowledge the protocol on begin and encrypt locally before PUT; never upload plaintext to such a session. Keep the URL secret. Core returns its authoritative completion result; any separate record attachment requires its own permission. Multi-step uploads require timed or until-revoked Delegation, not once-only."
          :"LifeSpace "+toolOp+". Current Core Resource, Space, Model, Policy and Delegation are revalidated at execution."}});
  };
  for(const {key,configured,model,bound,semantic} of candidates){
    const {read,write}=permissions.get(key)??{read:false,write:false};
    if(bound){
      const detail=externalSemanticDetail(bound,[...(read?["read"]:[]),...(write?["write"]:[])]);
      for(const op of configured){
        if(op==="file_read"){
          const fieldKeys=externalFileReadFields(bound);
          if(read&&fieldKeys.length)await push("external",key,names(detail.display.singular),op,{
            type:"object",additionalProperties:false,
            properties:{fieldKey:{type:"string",enum:fieldKeys},fileIndex:{type:"integer",minimum:0,maximum:99}},
            required:["fieldKey","fileIndex"],
          });
          continue;
        }
        if(op==="file_upload"){
          const fieldKeys=externalFileUploadFields(bound);
          if(write&&fieldKeys.length)await push("external",key,names(detail.display.singular),op,
            fileUploadInputSchema(fieldKeys,true));
          continue;
        }
        if(!["query","get","create","update","delete"].includes(op))continue;
        if(!(op==="get"||op==="query"?read:write)
          ||detail.runtimeCapabilities[op as keyof typeof detail.runtimeCapabilities]!==true)continue;
        const input=op==="query"?{type:"object",description:"Canonical Query. Core validates current provider fields, filters, sorting and cursor."}
          :op==="create"||op==="update"?externalDataSchema(detail):{type:"object",additionalProperties:false};
        await push("external",key,names(detail.display.singular),op as Operation,input);
      }
      continue;
    }
    if(!semantic)continue;
    for(const op of configured){
      if(op==="file_read"){
        const fieldKeys=nativeFileReadFields(model.definition);
        if(read&&fieldKeys.length)await push("native",key,names(semantic.display.singular),op,{
          type:"object",additionalProperties:false,
          properties:{fieldKey:{type:"string",enum:fieldKeys,...(nativeEncryptedFileFields(model.definition).length?{description:"Encrypted fields return opaque ciphertext; the consumer must decrypt locally using the source Space key."}:{})},fileId:{type:"string",pattern:"^fil_[a-f0-9]{32}$"}},
          required:["fieldKey","fileId"],
        });
      }else if(op==="file_upload"){
        const fieldKeys=nativeFileUploadFields(model.definition);
        if(write&&fieldKeys.length)await push("native",key,names(semantic.display.singular),op,
          fileUploadInputSchema(fieldKeys,false,nativeEncryptedFileFields(model.definition,true)));
      }else if(isContentOperation(op)){
        const access=contentOperationAccess(op);
        if(!(access==="read"?read:write))continue;
        if(metadataOnly||op==="content_file_read"){await push("native",key,names(semantic.display.singular),op,undefined,undefined,access);continue;}
        const contract=await currentContract();
        if(!contract.manifest.models.some(m=>m.key===key&&m.version===model.version&&m.schemaHash===model.schemaHash))continue;
        const metadata=(contract.jsonSchema["x-lifespace-models"] as Record<string,Record<string,unknown>>)?.[key];
        const defs=contract.jsonSchema.$defs as Record<string,JsonSchema>;
        let schema:JsonSchema;
        if(op==="content_file_upload"){
          const uploadRef=metadata?.contentFileUploadSchema;
          if(typeof uploadRef!=="string"||!uploadRef.startsWith("#/$defs/")||!defs?.[uploadRef.slice(8)])continue;
          const begin=defs[uploadRef.slice(8)]!;
          schema={oneOf:[{...begin,properties:{...(begin.properties as Record<string,unknown>),phase:{const:"begin"}},required:["phase","name","contentType","size"]},
            {type:"object",additionalProperties:false,properties:{phase:{const:"complete"},uploadId:{type:"string",pattern:"^upl_[a-f0-9]{32}$"}},required:["phase","uploadId"]}]};
        }else{
          const property=op==="content_list"?"contentListQuerySchema":op==="content_create"?"contentCreateSchema":op==="content_update"?"contentUpdateSchema":"contentDeleteSchema";
          const inputRef=metadata?.[property];
          if(typeof inputRef!=="string"||!inputRef.startsWith("#/$defs/")||!defs?.[inputRef.slice(8)])continue;
          schema={$ref:inputRef,$defs:{[inputRef.slice(8)]:structuredClone(defs[inputRef.slice(8)])}};
        }
        await push("native",key,names(semantic.display.singular),op,schema,undefined,access);
      }else if(batchBaseOperation(op)){
        if(!write)continue;
        const contract=await currentContract();
        if(!contract.manifest.models.some(m=>m.key===key&&m.version===model.version&&m.schemaHash===model.schemaHash))continue;
        const schema=projectNativeBatchInput(contract,key,batchBaseOperation(op)!);
        if(schema)await push("native",key,names(semantic.display.singular),op as BatchProjectionOperation,schema);
      }else if(["query","get","create","update","delete"].includes(op)){
        if(!(op==="query"||op==="get"?read:write))continue;
        if(metadataOnly){await push("native",key,names(semantic.display.singular),op as Operation);continue;}
        let schema:JsonSchema={type:"object",additionalProperties:false};
        if(op==="delete")schema={type:"object",additionalProperties:false,properties:{version},required:["version"]};
        else if(op==="query"||op==="create"||op==="update"){
          // Canonical Query and mutation schemas are already generated by the
          // immutable Model Contract. Do not rebuild them in any Adapter.
          const contract=await currentContract();
          const metadata=(contract.jsonSchema["x-lifespace-models"] as Record<string,Record<string,unknown>>)?.[key];
          const property=op==="query"?"canonicalQuerySchema":op==="create"?"createSchema":"updateSchema";
          const inputRef=metadata?.[property];
          if(typeof inputRef!=="string")continue;
          const defs=contract.jsonSchema.$defs as Record<string,JsonSchema>;
          if(!defs||!inputRef.startsWith("#/$defs/")||!defs[inputRef.slice(8)]
            ||metadata?.schemaHash!==model.schemaHash||metadata?.version!==model.version)continue;
          const selected:Record<string,JsonSchema>={};
          const include=(source:string):void=>{
            if(!source.startsWith("#/$defs/"))throw denied();
            const name=source.slice(8);
            if(selected[name])return;
            if(!defs[name]||Object.keys(selected).length>=64)throw denied();
            selected[name]=structuredClone(defs[name]);
            const visit=(value:unknown):void=>{
              if(!value||typeof value!=="object")return;
              if(Array.isArray(value)){for(const child of value)visit(child);return;}
              const record=value as Record<string,unknown>;
              if(typeof record.$ref==="string")include(record.$ref);
              for(const child of Object.values(record))visit(child);
            };
            visit(defs[name]);
          };
          include(inputRef);
          schema={$ref:inputRef,$defs:selected};
        }
        await push("native",key,names(semantic.display.singular),op as Operation,schema);
      }else if(op.startsWith("action:")){
        const actionKey=op.slice(7);
        const action=semantic.actions.find(a=>a.key===actionKey);
        // OAuth MCP advertises only read/write credential scopes. A published
        // manage-only Action must stay unavailable instead of being silently
        // downgraded to write in the projected tool contract.
        if(!action||(action.access!=="read"&&action.access!=="write")
          ||!(action.access==="read"?read:write))continue;
        await push("action",key,names(semantic.display.singular),op as Operation,
          action.kind==="workflow"
            ?{type:"object",additionalProperties:false,properties:{version},required:["version"]}
            :{type:"object",description:"Published Capability action input, validated by Core."},actionKey,action.access==="read"?"read":"write");
      }
    }
  }
  const choices:string[]=[];
  for(const op of policy.personOperations){
    const normalized=op==="list"?"query":op;
    if(validCrud(normalized)&&(!(eligibility||trusted||represented)||principal.scopes.includes("resources:"+(["query","get"].includes(normalized)?"read":"write")))
      &&await matches("person","person",normalized))choices.push(normalized);
  }
  let personChoices:string[];
  if(configuration)personChoices=choices;
  else if(trusted||represented){
    const may=async(access:Access)=>{
      try{await requireDirectoryAccess(c,spaceId,access);return true;}
      catch(error){if(error instanceof ApiError&&[403,404,405].includes(error.status))return false;throw error;}
    };
    const [read,write]=await Promise.all([choices.some(op=>["query","get"].includes(op))?may("read"):false,
      choices.some(op=>!["query","get"].includes(op))?may("write"):false]);
    personChoices=choices.filter(op=>["query","get"].includes(op)?read:write);
  }else personChoices=await projectPersonAuthorityOperations(c.env,eligibility?projectedPrincipal:principal,spaceId,choices);
  for(const normalized of personChoices){
    await push("person","person","Person",normalized as Operation,personData(normalized as Operation));
  }
  return out;
}
function targetRequest(c:ContextApp,item:Entry,args:Record<string,unknown>) {
  const spaceId=c.req.param("spaceId");
  if(typeof spaceId!=="string"||!/^spc_[A-Za-z0-9_-]+$/u.test(spaceId))throw denied();
  const op=item.dto.operation;
  const content=isContentOperation(op);
  if(Object.keys(args).some(k=>!(content?["spaceId","recordId","entryId","data"]:["spaceId","recordId","data"]).includes(k))
    ||args.spaceId!==spaceId)throw denied();
  const entryRequired=op==="content_update"||op==="content_delete"||op==="content_file_read";
  if(entryRequired?(typeof args.entryId!=="string"||!/^cnt_[a-f0-9]{32}$/u.test(args.entryId)):args.entryId!==undefined)throw denied();
  const refId=args.recordId;
  if(content||["get","update","delete","file_read"].includes(op)||op.startsWith("action:")){
    if(typeof refId!=="string"||!ID.test(refId))throw denied();
  }else if(refId!==undefined)throw denied();
  // Empty Query has the same meaning on all Core-owned model families.
  const data=(op==="query"||op==="content_list")&&args.data===undefined?{}:args.data;
  if(op==="content_file_read"&&args.data!==undefined)throw denied();
  if(op!=="get"&&op!=="content_file_read"&&(data===undefined||typeof data!=="object"||data===null||Array.isArray(data)))
    throw new ApiError("INVALID_REQUEST","Operation requires an object payload",400);
  const base="/api/v1/spaces/"+encodeURIComponent(spaceId);
  let method="GET",path="";
  let body:unknown=undefined;
  if(item.kind==="person"){
    const personBase=base+"/people";
    if(op==="query"){
      const query=data as Record<string,unknown>;
      if(Object.keys(query).some(k=>!["search","limit","cursor"].includes(k)))throw denied();
      const params=new URLSearchParams();
      if(typeof query.search==="string")params.set("q",query.search);
      if(Number.isInteger(query.limit))params.set("limit",String(query.limit as number));
      if(typeof query.cursor==="string")params.set("cursor",query.cursor);
      path=personBase+(params.size?"?"+params:"");
    }else{
      method=op==="get"?"GET":op==="create"?"POST":op==="update"?"PATCH":"DELETE";
      path=personBase+(op==="create"?"":"/"+encodeURIComponent(refId as string));
      body=data;
    }
  }else{
    const modelBase=base+"/models/"+encodeURIComponent(item.target)+"/records";
    if(content){
      if(item.kind!=="native")throw denied();
      const root=modelBase+"/"+encodeURIComponent(refId as string)+"/content";
      const input=(data??{}) as Record<string,unknown>;
      if(op==="content_list"){
        if(Object.keys(input).some(k=>!["limit","cursor"].includes(k)))throw denied();
        const q=new URLSearchParams();
        if(input.limit!==undefined){if(!Number.isInteger(input.limit)||Number(input.limit)<1||Number(input.limit)>100)throw denied();q.set("limit",String(input.limit));}
        if(input.cursor!==undefined){if(typeof input.cursor!=="string")throw denied();q.set("cursor",input.cursor);}
        path=root+(q.size?"?"+q:"");
      }else if(op==="content_create"){method="POST";path=root;body=data;}
      else if(op==="content_update"||op==="content_delete"){method=op==="content_update"?"PATCH":"DELETE";path=root+"/"+encodeURIComponent(args.entryId as string);body=data;}
      else if(op==="content_file_read"){method="POST";path=root+"/"+encodeURIComponent(args.entryId as string)+"/file-download";}
      else if(op==="content_file_upload"){
        method="POST";
        if(input.phase==="begin"){
          if(Object.keys(input).some(k=>!["phase","name","contentType","size"].includes(k)))throw denied();
          const {phase,...payload}=input;path=root+"/file-uploads";body=payload;
        }else if(input.phase==="complete"){
          if(Object.keys(input).some(k=>!["phase","uploadId"].includes(k))||typeof input.uploadId!=="string"||!/^upl_[a-f0-9]{32}$/u.test(input.uploadId))throw denied();
          path=root+"/file-uploads/"+encodeURIComponent(input.uploadId)+"/complete";
        }else throw denied();
      }
    }else if(batchBaseOperation(op)){
      const selection=oauthBatchSelection(data);
      if(item.kind!=="native"||selection.modelKey!==item.target||selection.operation!==batchBaseOperation(op))throw denied();
      method="POST";path=base+"/models/batch";body=data;
    }
    else if(op==="query"){method="POST";path=modelBase+"/query";body=data;}
    else if(op==="get"){path=modelBase+"/"+encodeURIComponent(refId as string);}
    else if(op==="file_upload"){
      const input=data as Record<string,unknown>;
      const uploadBase=base+"/models/"+encodeURIComponent(item.target)+"/file-uploads";
      method="POST";
      if(input.phase==="begin"){
        if(Object.keys(input).some(k=>!["phase","fieldKey","recordId","name","contentType","size",...(item.kind==="native"?["encryption"]:[])].includes(k)))throw denied();
        const {phase,...payload}=input;
        path=uploadBase;body=payload;
      }else if(input.phase==="complete"){
        if(Object.keys(input).some(k=>!["phase","uploadId"].includes(k))||typeof input.uploadId!=="string"||!/^upl_[a-f0-9]{32}$/u.test(input.uploadId))throw denied();
        path=uploadBase+"/"+encodeURIComponent(input.uploadId)+"/complete";
      }else throw denied();
    }
    else if(op==="file_read"){method="POST";path=modelBase+"/"+encodeURIComponent(refId as string)+"/file-downloads";body=data;}
    else if(op.startsWith("action:")){method="POST";path=modelBase+"/"+encodeURIComponent(refId as string)
      +"/actions/"+encodeURIComponent(item.actionKey!);body=data;}
    else{method=op==="create"?"POST":op==="update"?"PATCH":"DELETE";
      path=modelBase+(op==="create"?"":"/"+encodeURIComponent(refId as string));body=data;}
  }
  return {method,path,body};
}
// Exact represented relation contract preview. The ordinary generic manifest
// remains unchanged: this descriptor is never a direct/invocable tool.
async function relationContractPreview(c:ContextApp,filter:ProjectionFilter):Promise<Contract[]>{
  const principal=c.get("principal"), execution=principal.oauthExecution;
  const spaceId=c.req.param("spaceId"),op=filter.operation!;
  const selector=c.req.header("x-lifespace-delegation-id");
  if(principal.purpose!=="oauth_agent_execution"||!principal.actor||!execution||!selector
    ||execution.delegationId!==selector||execution.spaceId!==spaceId||!isSemanticRelationOperation(op)
    ||!execution.modelOperations?.[filter.modelKey]?.includes(op))throw denied();
  const model=await getRuntimeModel(c.env,filter.modelKey);
  if(!model?.definition.semanticRelations?.outgoing?.length)return [];
  const required=semanticRelationOperationAccess(op);
  const requiredScopes=required==="read"?["resources:read"]:["resources:read","resources:write"];
  if(!requiredScopes.every(scope=>principal.scopes.includes(scope)))return [];
  const bound=model.definition.origin==="external"?await getExternalModel(c.env,spaceId,model.key):null;
  if(model.definition.origin==="external"&&(!bound||!bound.snapshot.capabilities.get))return [];
  const [decision]=await evaluateModelAccessMany(c.env,principal,spaceId,[{
    model:bound?externalAuthorityModel(bound):model,required,selector:{delegationId:selector},
  }]);
  if(!decision?.ok)return [];
  const display=names(model.definition.display.singular);
  return [{modelKey:model.key,display,operation:op,
    operationRef:await ref([execution.serverId,spaceId,model.key,op,"represented_relation"].join(":")),
    title:op+" "+display,description:"Standalone Semantic Relation. Use the exact approved source operation and a separate approved target get selector. Core rechecks both endpoint authorities and predicate semantics.",
    requiredScopes,inputSchema:{type:"object",additionalProperties:false,
      required:["spaceId","targetDelegationId","data"],
      properties:{spaceId:{type:"string",enum:[spaceId]},targetDelegationId:{type:"string",pattern:"^dlg_[A-Za-z0-9_-]+$"},
        data:semanticRelationOperationInputSchema(model,op)}}}];
}

export function registerMcpGenericOperationRoutes(app:Hono<AppEnv>):void {
  app.get("/api/v1/spaces/:spaceId/_discovery/operations",async c=>{
    const options=projectionOptions(c);
    if(options.filter?.operation&&isSemanticRelationOperation(options.filter.operation)&&!options.eligibility&&!options.configuration){
      return c.json(success({operations:await relationContractPreview(c,options.filter)}),200,{"cache-control":"no-store"});
    }
    const all=await measurePerformancePhase(c,"operation.discovery",
      ()=>manifest(c,undefined,options.filter,options.eligibility,options.configuration,options.includeBatch));
    if(options.configuration){
      return c.json(success({configuredOperations:all.map(({dto})=>({
        modelKey:dto.modelKey,operation:dto.operation,requiredScopes:dto.requiredScopes,
      }))}),200,{"cache-control":"no-store"});
    }
    if(options.eligibility){
      // Deliberately different envelope and no schemas, operationRef or
      // executable tool bindings. The existing independent Account approval
      // and exact represented execution are still required.
      return c.json(success({eligibleOperations:all.map(({dto})=>({
        modelKey:dto.modelKey,operation:dto.operation,requiredScopes:dto.requiredScopes,
      }))}),200,{"cache-control":"no-store"});
    }
    return c.json(success({operations:all.map(e=>e.dto)}),200,{"cache-control":"no-store"});
  });
  app.post("/api/v1/spaces/:spaceId/_operations/:operationRef/invoke",async c=>{
    if(!OP_REF.test(c.req.param("operationRef")))throw denied();
    const raw=await c.req.text();
    if(raw.length>65536)throw new ApiError("REQUEST_TOO_LARGE","Operation payload too large",413);
    let input:unknown;
    try{input=JSON.parse(raw);}catch{throw new ApiError("INVALID_REQUEST","JSON required",400);}
    if(!input||typeof input!=="object"||Array.isArray(input)
      ||Object.keys(input).length!==1||!("arguments" in input))throw denied();
    const args=(input as {arguments:unknown}).arguments;
    if(!args||typeof args!=="object"||Array.isArray(args))throw denied();
    const item=(await measurePerformancePhase(c,"operation.target_projection",
      ()=>manifest(c,c.req.param("operationRef"))))[0];
    if(!item)throw denied();
    // A discoverable write operation is not executable with a read-only token.
    // Scope upgrade is an independent OAuth consent; do not pass the preview
    // Principal through to the canonical operation or the provider.
    if(!item.dto.requiredScopes.every(scope=>c.get("principal").scopes.includes(scope)))
      throw new ApiError("CREDENTIAL_SCOPE_INSUFFICIENT","OAuth write Scope required",403);
    const {method,path,body}=targetRequest(c,item,args as Record<string,unknown>);
    const headers=new Headers({authorization:c.req.header("authorization")||"",
      accept:"application/json",...(body===undefined?{}:{"content-type":"application/json"})});
    const selector=c.req.header("x-lifespace-delegation-id");
    if(selector)headers.set("x-lifespace-delegation-id",selector);
    const resource=c.req.header("x-lifespace-mcp-resource");
    if(c.get("principal").purpose==="agent_api"&&resource)headers.set("x-lifespace-mcp-resource",resource);
    // Call the same Core Worker app, never a remote Provider/Adapter directly.
    // The inner canonical route independently rechecks full current authority.
    const response=await measurePerformancePhase(c,"operation.canonical_execution",
      async()=>app.fetch(new Request("https://core.internal"+path,{
        method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),
      }),c.env));
    const resultHeaders=new Headers(response.headers);
    resultHeaders.set("cache-control","no-store");
    return new Response(response.body,{status:response.status,headers:resultHeaders});
  });
}
