import type { Context,Hono } from "hono";
import type { Bindings,Variables } from "./env";
import { ApiError,success } from "./http";
import { getRuntimeModel } from "./model-registry";
import { getGenericResource } from "./generic-resource";
import { requireModelAccess,consumeSingleUseRead } from "./model-authorization";
import { requireModelPolicy } from "./policy";
import { createContent,listContent,mutateContent,contentDownloadFile } from "./content-capability";
import { presignR2Object } from "./file-routes";
type AppEnv={Bindings:Bindings;Variables:Variables};
async function authorize(c:Context<AppEnv>,mode:"read"|"write"){
  const spaceId=c.req.param("spaceId")!,modelKey=c.req.param("modelKey")!,recordId=c.req.param("recordId")!;
  const model=await getRuntimeModel(c.env,modelKey);
  if(!model||model.definition.origin==="external"||model.definition.capabilities?.content?.enabled!==true)throw new ApiError("RESOURCE_NOT_FOUND","Content unavailable",404);
  const decision=await requireModelAccess(c.env,c.get("principal"),spaceId,model,mode,{delegationId:c.req.header("x-lifespace-delegation-id")?.trim()||null,recordId});
  const record=await getGenericResource(c.env,spaceId,model,recordId);
  if(!record)throw new ApiError("RESOURCE_NOT_FOUND","Parent Record not found",404);
  await requireModelPolicy(c.env,decision.principal,spaceId,model,mode==="read"?"read":"update",record,mode==="write"?{}:undefined,decision.policyIdentity);
  return {target:{spaceId,modelKey,recordId,parentVersion:record.version},decision};
}
async function body(c:Context<AppEnv>){
  const raw=await c.req.text();
  if(raw.length>65536)throw new ApiError("REQUEST_TOO_LARGE","Content request too large",413);
  try{return JSON.parse(raw);}catch{throw new ApiError("INVALID_REQUEST","Expected JSON",400);}
}
export function registerContentRoutes(app:Hono<AppEnv>){
  const base="/api/v1/spaces/:spaceId/models/:modelKey/records/:recordId/content";
  app.get(base,async c=>{
    const {target,decision}=await authorize(c,"read");
    const q=new URL(c.req.url).searchParams;
    if([...q.keys()].some(k=>!["limit","cursor"].includes(k))||q.getAll("limit").length>1||q.getAll("cursor").length>1)throw new ApiError("INVALID_QUERY","Unsupported Content query",400);
    const limit=q.get("limit");if(limit!==null&&!/^[0-9]{1,3}$/u.test(limit))throw new ApiError("INVALID_QUERY","Invalid limit",400);
    const result=await listContent(c.env,target,limit===null?50:Number(limit),q.get("cursor")??undefined);
    await consumeSingleUseRead(c.env,decision);
    return c.json(success(result),200,{"Cache-Control":"no-store"});
  });
  app.post(base,async c=>{
    const {target,decision}=await authorize(c,"write");
    return c.json(success(await createContent(c.env,target,decision,await body(c))),201,{"Cache-Control":"no-store"});
  });
  app.patch(base+"/:entryId",async c=>{
    const {target,decision}=await authorize(c,"write");
    return c.json(success(await mutateContent(c.env,target,decision,c.req.param("entryId")!,await body(c))),200,{"Cache-Control":"no-store"});
  });
  app.delete(base+"/:entryId",async c=>{
    const {target,decision}=await authorize(c,"write");
    await mutateContent(c.env,target,decision,c.req.param("entryId")!,await body(c),true);
    return c.body(null,204);
  });
  app.post(base+"/:entryId/file-download",async c=>{
    const {target,decision}=await authorize(c,"read");
    const row=await contentDownloadFile(c.env,target,c.req.param("entryId")!);
    const url=await presignR2Object(c.env,row.object_key,"GET",300);
    await consumeSingleUseRead(c.env,decision);
    return c.json(success({id:row.id,name:row.name,contentType:row.content_type,size:row.size_bytes,createdAt:row.created_at,url,expiresAt:new Date(Date.now()+300000).toISOString()}),200,{"Cache-Control":"no-store"});
  });
}
