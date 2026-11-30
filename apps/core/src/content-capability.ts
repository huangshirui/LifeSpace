import type { Bindings } from "./env";
import { ApiError } from "./http";
import type { ModelAccessDecision } from "./model-authorization";

export const CONTENT_FILE_FIELD = "__content";
export type ContentKind = "text" | "file" | "link";
export type ContentTarget = { spaceId: string; modelKey: string; recordId: string; parentVersion: number };
type Value = { text_value: string | null; file_id: string | null; link_url: string | null };
type Entry = Value & {
  id: string; kind: ContentKind; title: string | null; sort_order: number; version: number;
  created_at: string; updated_at: string;
  created_by_principal_type: string; created_by_principal_id: string; created_by_principal_name_snapshot: string;
  created_by_actor_type: string; created_by_actor_id: string;
  updated_by_principal_type: string; updated_by_principal_id: string; updated_by_principal_name_snapshot: string;
  updated_by_actor_type: string; updated_by_actor_id: string;
  file_name: string | null; file_content_type: string | null; file_size: number | null; file_created_at: string | null;
};
type Scalar = string | number | null;
const ID = /^cnt_[a-f0-9]{32}$/u;
const FILE_ID = /^fil_[a-f0-9]{32}$/u;
const parentWhere = "EXISTS(SELECT 1 FROM resource_records r WHERE r.id=? AND r.space_id=? AND r.model_key=? AND r.deleted_at IS NULL AND r.version=?)";
const parentArgs = (t: ContentTarget) => [t.recordId,t.spaceId,t.modelKey,t.parentVersion];
const scope = (t: ContentTarget) => [t.spaceId,t.modelKey,t.recordId];
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ApiError("INVALID_REQUEST","Expected a JSON object",400);
  return value as Record<string,unknown>;
}
function keys(input: Record<string,unknown>, allowed: string[]) {
  if(Object.keys(input).some(k=>!allowed.includes(k))) throw new ApiError("INVALID_REQUEST","Unsupported Content field",400);
}
function title(value: unknown): string | null {
  if(value===null || value===undefined) return null;
  if(typeof value!=="string" || !value.trim() || value.trim().length>160 || /[\u0000-\u001f]/u.test(value)) throw new ApiError("VALIDATION_ERROR","Invalid Content title",422);
  return value.trim();
}
function order(value: unknown): number {
  if(!Number.isSafeInteger(value) || Number(value)<0 || Number(value)>1_000_000_000) throw new ApiError("VALIDATION_ERROR","Invalid Content sortOrder",422);
  return Number(value);
}
function version(value: unknown): number {
  if(!Number.isSafeInteger(value) || Number(value)<1) throw new ApiError("INVALID_REQUEST","version must be a positive integer",400);
  return Number(value);
}
export function normalizeContentValue(kind: ContentKind, value: unknown): Value {
  const result: Value={text_value:null,file_id:null,link_url:null};
  if(kind==="text"){
    if(typeof value!=="string" || !value.trim() || value.length>20_000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value)) throw new ApiError("VALIDATION_ERROR","Invalid Content text",422);
    result.text_value=value;
  }else if(kind==="file"){
    const v=object(value); keys(v,["fileId"]);
    if(typeof v.fileId!=="string"||!FILE_ID.test(v.fileId)) throw new ApiError("VALIDATION_ERROR","Invalid Content fileId",422);
    result.file_id=v.fileId;
  }else{
    const v=object(value);keys(v,["url"]);
    if(typeof v.url!=="string" || v.url.length>2048) throw new ApiError("VALIDATION_ERROR","Invalid Content URL",422);
    let url:URL;
    try{url=new URL(v.url);}catch{throw new ApiError("VALIDATION_ERROR","Invalid Content URL",422);}
    if(!["http:","https:"].includes(url.protocol)||url.username||url.password||url.href.length>2048) throw new ApiError("VALIDATION_ERROR","Content URL must be HTTP(S) without embedded credentials",422);
    result.link_url=url.href;
  }
  return result;
}
function assertEntryId(id:string){if(!ID.test(id))throw new ApiError("RESOURCE_NOT_FOUND","Content entry not found",404);}
const select = "SELECT c.*,f.name AS file_name,f.content_type AS file_content_type,f.size_bytes AS file_size,f.created_at AS file_created_at FROM content_entries c LEFT JOIN files f ON f.id=c.file_id AND f.space_id=c.space_id AND f.status='ready' AND f.encryption_key_version IS NULL WHERE c.space_id=? AND c.parent_model_key=? AND c.parent_record_id=? AND c.deleted_at IS NULL AND "+parentWhere;
function dto(row:Entry,t:ContentTarget){
  const value=row.kind==="text"?row.text_value:row.kind==="link"?{url:row.link_url}:{
    fileId:row.file_id,name:row.file_name,contentType:row.file_content_type,size:row.file_size,createdAt:row.file_created_at
  };
  if(row.kind==="file"&&(!row.file_id||row.file_size===null||!row.file_name)) throw new ApiError("CONTENT_FILE_UNAVAILABLE","Content file is unavailable",409);
  return {id:row.id,parent:{modelKey:t.modelKey,recordId:t.recordId},type:row.kind,title:row.title,value,sortOrder:row.sort_order,version:row.version,
    createdAt:row.created_at,updatedAt:row.updated_at,
    createdBy:{principal:{type:row.created_by_principal_type,id:row.created_by_principal_id,displayName:row.created_by_principal_name_snapshot},actor:{type:row.created_by_actor_type,id:row.created_by_actor_id}},
    updatedBy:{principal:{type:row.updated_by_principal_type,id:row.updated_by_principal_id,displayName:row.updated_by_principal_name_snapshot},actor:{type:row.updated_by_actor_type,id:row.updated_by_actor_id}}};
}
async function get(env:Bindings,t:ContentTarget,id:string){
  assertEntryId(id);
  const row=await env.DB.prepare(select+" AND c.id=?").bind(...scope(t),...parentArgs(t),id).first<Entry>();
  if(!row)throw new ApiError("RESOURCE_NOT_FOUND","Content entry not found or parent changed",404);
  return row;
}
export async function listContent(env:Bindings,t:ContentTarget,limit:number,cursor?:string){
  if(!Number.isInteger(limit)||limit<1||limit>100)throw new ApiError("INVALID_QUERY","limit must be between 1 and 100",400);
  const args:Scalar[]=[...scope(t),...parentArgs(t)];
  let filter="";
  if(cursor!==undefined){
    try{
      if(!cursor||cursor.length>1024)throw Error();
      const c=JSON.parse(atob(cursor.replaceAll("-","+").replaceAll("_","/")));
      if(!Number.isInteger(c.order)||c.order<0||c.order>1_000_000_000||typeof c.at!=="string"||!Number.isFinite(Date.parse(c.at))||typeof c.id!=="string"||!ID.test(c.id))throw Error();
      filter=" AND (c.sort_order,c.created_at,c.id)>(?,?,?)";args.push(c.order,c.at,c.id);
    }catch{throw new ApiError("INVALID_QUERY","Invalid Content cursor",400);}
  }
  const rows=(await env.DB.prepare(select+filter+" ORDER BY c.sort_order,c.created_at,c.id LIMIT ?").bind(...args,limit+1).all<Entry>()).results;
  const items=rows.slice(0,limit),last=items.at(-1);
  return {items:items.map(row=>dto(row,t)),nextCursor:rows.length>limit&&last?btoa(JSON.stringify({order:last.sort_order,at:last.created_at,id:last.id})).replaceAll("+","-").replaceAll("/","_").replace(/=+$/u,""):null};
}
function attribution(d:ModelAccessDecision){
  const p=d.principal,a=p.actor??{type:p.type,id:p.id};
  return {p,a,name:p.displayName?.trim()||p.id};
}
function audit(env:Bindings,t:ContentTarget,d:ModelAccessDecision,id:string,operation:"create"|"update"|"delete",before:number|null,fields:string[],now:string,token:string){
  const {p,a}=attribution(d),change="cchg_"+crypto.randomUUID().replaceAll("-","");
  const chain=d.authority.delegationChain;
  if(d.authority.delegationId?chain.at(-1)!==d.authority.delegationId:chain.length!==0)throw new ApiError("CHANGE_EVIDENCE_INCOMPLETE","Content Delegation evidence is inconsistent",500);
  return [
    env.DB.prepare("INSERT INTO content_entry_changes(id,content_entry_id,space_id,parent_model_key,parent_record_id,operation,version_before,version_after,principal_type,principal_id,actor_type,actor_id,application_id,delegation_id,changed_fields_json,occurred_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM content_entries WHERE id=? AND mutation_token=?)")
      .bind(change,id,...scope(t),operation,before,(before??0)+1,p.type,p.id,a.type,a.id,p.clientId,d.authority.delegationId,JSON.stringify(fields.sort()),now,id,token),
    ...chain.map((dlg,i)=>env.DB.prepare("INSERT INTO content_entry_change_delegations(change_id,delegation_id,chain_position) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM content_entry_changes WHERE id=?)").bind(change,dlg,i,change)),
    env.DB.prepare("UPDATE content_entries SET mutation_token=NULL WHERE id=? AND mutation_token=?").bind(id,token)
  ];
}
async function commit(env:Bindings,statements:D1PreparedStatement[]){
  try{
    const r=await env.DB.batch(statements);
    if(!r[0]?.meta.changes)throw new ApiError("VERSION_CONFLICT","Content or parent Record changed",409);
  }catch(error){
    const message=error instanceof Error?error.message:String(error);
    if(message.includes("CONTENT_FILE_UNAVAILABLE"))throw new ApiError("CONTENT_FILE_UNAVAILABLE","File is not a ready Content upload for this parent",422);
    if(message.includes("CONTENT_PARENT_UNAVAILABLE"))throw new ApiError("RESOURCE_NOT_FOUND","Parent Record not found",404);
    throw error;
  }
}
export async function createContent(env:Bindings,t:ContentTarget,d:ModelAccessDecision,raw:unknown){
  const input=object(raw);keys(input,["type","title","value","sortOrder"]);
  if(input.type!=="text"&&input.type!=="file"&&input.type!=="link")throw new ApiError("VALIDATION_ERROR","Invalid Content type",422);
  const v=normalizeContentValue(input.type,input.value),label=title(input.title),sort=input.sortOrder===undefined?0:order(input.sortOrder);
  const id="cnt_"+crypto.randomUUID().replaceAll("-",""),token=crypto.randomUUID(),now=new Date().toISOString();
  const {p,a,name}=attribution(d);
  const stmt=env.DB.prepare("INSERT INTO content_entries(id,space_id,parent_model_key,parent_record_id,kind,title,text_value,file_id,link_url,sort_order,version,created_at,updated_at,created_by_principal_type,created_by_principal_id,created_by_principal_name_snapshot,created_by_actor_type,created_by_actor_id,updated_by_principal_type,updated_by_principal_id,updated_by_principal_name_snapshot,updated_by_actor_type,updated_by_actor_id,mutation_token) SELECT ?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE "+parentWhere)
    .bind(id,...scope(t),input.type,label,v.text_value,v.file_id,v.link_url,sort,now,now,p.type,p.id,name,a.type,a.id,p.type,p.id,name,a.type,a.id,token,...parentArgs(t));
  await commit(env,[stmt,...audit(env,t,d,id,"create",null,["type","title","value","sortOrder"],now,token)]);
  return dto(await get(env,t,id),t);
}
export async function mutateContent(env:Bindings,t:ContentTarget,d:ModelAccessDecision,id:string,raw:unknown,remove=false){
  const input=object(raw);keys(input,remove?["version"]:["version","title","value","sortOrder"]);
  const expected=version(input.version),old=await get(env,t,id);
  if(old.version!==expected)throw new ApiError("VERSION_CONFLICT","Content entry version conflict",409);
  const now=new Date().toISOString(),token=crypto.randomUUID(),{p,a,name}=attribution(d);
  const fields:string[]=[],sets:string[]=[],args:Scalar[]=[];
  const add=(key:string,value:Scalar)=>{sets.push(key+"=?");args.push(value);};
  if(remove){add("deleted_at",now);fields.push("deletedAt");}
  else{
    if("title" in input){add("title",title(input.title));fields.push("title");}
    if("sortOrder" in input){add("sort_order",order(input.sortOrder));fields.push("sortOrder");}
    if("value" in input){const v=normalizeContentValue(old.kind,input.value);for(const [key,value] of Object.entries(v))add(key,value);fields.push("value");}
  }
  if(!fields.length)throw new ApiError("INVALID_REQUEST","No Content changes supplied",400);
  sets.push("version=version+1");add("updated_at",now);add("updated_by_principal_type",p.type);add("updated_by_principal_id",p.id);add("updated_by_principal_name_snapshot",name);add("updated_by_actor_type",a.type);add("updated_by_actor_id",a.id);add("mutation_token",token);
  const stmt=env.DB.prepare("UPDATE content_entries SET "+sets.join(",")+" WHERE space_id=? AND parent_model_key=? AND parent_record_id=? AND id=? AND version=? AND deleted_at IS NULL AND "+parentWhere).bind(...args,...scope(t),id,expected,...parentArgs(t));
  await commit(env,[stmt,...audit(env,t,d,id,remove?"delete":"update",expected,fields,now,token)]);
  return remove?null:dto(await get(env,t,id),t);
}
export async function contentDownloadFile(env:Bindings,t:ContentTarget,id:string){
  assertEntryId(id);
  const row=await env.DB.prepare("SELECT f.id,f.name,f.content_type,f.size_bytes,f.created_at,f.object_key FROM content_entries c JOIN files f ON f.id=c.file_id AND f.space_id=c.space_id WHERE c.space_id=? AND c.parent_model_key=? AND c.parent_record_id=? AND c.id=? AND c.kind='file' AND c.deleted_at IS NULL AND f.status='ready' AND f.encryption_key_version IS NULL AND "+parentWhere)
    .bind(...scope(t),id,...parentArgs(t)).first<{id:string;name:string;content_type:string;size_bytes:number;created_at:string;object_key:string}>();
  if(!row)throw new ApiError("FILE_NOT_FOUND","Content file not found",404);
  return row;
}
