import { env } from "cloudflare:workers";
import { describe,expect,it } from "vitest";
import type { Bindings,Principal } from "../src/env";
import type { ModelAccessDecision } from "../src/model-authorization";
import type { ModelDefinition } from "../src/model-definition";
import { getPublishedModel,publishModelDefinition } from "../src/model-registry";
import { createCapabilityAwareResource } from "../src/capability-runtime";
import { getGenericResource, validateFileProjectionGroups } from "../src/generic-resource";
import { createContent,listContent,mutateContent,contentDownloadFile } from "../src/content-capability";
import { generateModelContract } from "../src/model-contract";
import { projectModelSemanticFacts } from "../src/model-semantic-projection";

const bindings=()=>({DB:(env as unknown as {DB:D1Database}).DB} as Bindings);
const principal:Principal={type:"user",id:"usr_content_test",clientId:"app_test_runtime",scopes:["resources:read","resources:write"],tokenId:"tok_content_test"};
const definition:ModelDefinition={
  definitionVersion:1,key:"test_content_entry",display:{singular:"Content Test",plural:"Content Tests"},
  fields:{name:{type:"string",required:true,maxLength:150}},
  access:["read","write"],lifecycle:{optimisticConcurrency:true,softDelete:true},capabilities:{content:{enabled:true}},
};
const decision:ModelAccessDecision={principal,authority:{applicationId:principal.clientId,modelKey:definition.key,required:"write",catalogAccess:"write",spaceAuthority:"owner",delegationId:null,delegationChain:[],singleUseDelegationIds:[],singleUse:false},policyIdentity:{principalPersonId:null,actorPersonId:null}};

async function fixture(){
  const e=bindings(),spaceId="spc_"+crypto.randomUUID().replaceAll("-",""),now=new Date().toISOString();
  await e.DB.prepare("INSERT INTO spaces(id,name,created_by_user_id,created_at,updated_at,timezone) VALUES(?,?,?,?,?,?)").bind(spaceId,"Content Test",principal.id,now,now,"UTC").run();
  const publisher:Principal={type:"service",id:"svc_content_test",clientId:"lifespace-platform-admin",scopes:["models:manage"],tokenId:"tok_content_publish"};
  const model=await getPublishedModel(e,definition.key)??await publishModelDefinition(e,publisher,definition,"initial");
  const resource=await createCapabilityAwareResource(e,principal,spaceId,model,{name:"Parent"});
  const target={spaceId,modelKey:model.key,recordId:resource.id,parentVersion:resource.version};
  return {e,model,resource,target};
}

describe("Content storage and independent Change evidence",()=>{
  it("projects all Content routes and schemas only for opted-in models",async()=>{
    const {model}=await fixture();
    const base="/api/v1/spaces/{spaceId}/models/"+model.key+"/records/{recordId}/content";
    const enabled=await generateModelContract([model]);
    const paths=enabled.openapi.paths as Record<string,Record<string,unknown>>;
    expect(paths[base]?.get).toBeTruthy();
    expect(paths[base]?.post).toBeTruthy();
    expect(paths[base+"/{entryId}"]?.patch).toBeTruthy();
    expect(paths[base+"/{entryId}"]?.delete).toBeTruthy();
    expect(paths[base+"/file-uploads"]?.post).toBeTruthy();
    expect(paths[base+"/file-uploads/{uploadId}/complete"]?.post).toBeTruthy();
    expect(paths[base+"/{entryId}/file-download"]?.post).toBeTruthy();
    expect(projectModelSemanticFacts(model).capabilityBindings.content).toEqual({enabled:true});
    for(const content of [undefined,{enabled:false}]){
      const disabled={...model,definition:{...model.definition,capabilities:content?{content}:{}}};
      const contract=await generateModelContract([disabled]);
      expect(Object.keys(contract.openapi.paths as object).some(p=>p.startsWith(base))).toBe(false);
      expect(Object.keys(contract.jsonSchema.$defs as object).some(p=>p.endsWith("ContentEntry"))).toBe(false);
    }
  });
  it("creates, orders, pages, updates and deletes without changing the parent version",async()=>{
    const {e,model,resource,target}=await fixture();
    const b=await createContent(e,target,decision,{type:"text",value:"Second",sortOrder:20});
    const a=await createContent(e,target,decision,{type:"link",value:{url:"https://example.com"},sortOrder:10});
    const first=await listContent(e,target,1);
    expect(first.items.map(x=>x.id)).toEqual([a.id]);
    expect(first.nextCursor).toBeTruthy();
    expect((await listContent(e,target,1,first.nextCursor!)).items.map(x=>x.id)).toEqual([b.id]);
    const updated=await mutateContent(e,target,decision,b.id,{version:1,title:"Updated",sortOrder:0});
    expect(updated).toMatchObject({id:b.id,version:2,title:"Updated"});
    await expect(mutateContent(e,target,decision,b.id,{version:1,title:"Stale"})).rejects.toMatchObject({code:"VERSION_CONFLICT"});
    await mutateContent(e,target,decision,b.id,{version:2},true);
    expect((await listContent(e,target,50)).items.map(x=>x.id)).toEqual([a.id]);
    expect((await getGenericResource(e,target.spaceId,model,resource.id))?.version).toBe(resource.version);
    const audit=await e.DB.prepare("SELECT operation,version_after,principal_id,actor_id,application_id FROM content_entry_changes WHERE content_entry_id=? ORDER BY version_after").bind(b.id).all();
    expect(audit.results).toEqual(["create","update","delete"].map((operation,i)=>({operation,version_after:i+1,principal_id:principal.id,actor_id:principal.id,application_id:principal.clientId})));
  });
  it("stores canonical JSON without legacy payload columns",async()=>{
    const {e,target}=await fixture();
    const entry=await createContent(e,target,decision,{type:"text",value:"before"});
    const read=()=>e.DB.prepare("SELECT value_json FROM content_entries WHERE id=?").bind(entry.id).first<{value_json:string}>();
    expect(JSON.parse((await read())!.value_json)).toBe("before");
    await mutateContent(e,target,decision,entry.id,{version:1,value:"after"});
    expect(JSON.parse((await read())!.value_json)).toBe("after");
    const cols=await e.DB.prepare("PRAGMA table_info(content_entries)").all<{name:string}>();
    expect(cols.results.some(c=>["text_value","file_id","link_url"].includes(c.name))).toBe(false);
    expect((await listContent(e,target,50)).items[0]?.value).toBe("after");
    await expect(createContent(e,target,decision,{type:"table",value:{rows:[]}})).rejects.toMatchObject({code:"VALIDATION_ERROR"});
    await expect(createContent(e,target,decision,{type:"toString",value:"x"})).rejects.toMatchObject({code:"VALIDATION_ERROR"});
  });
  it("does not allow a Content write using a stale parent version",async()=>{
    const {e,target}=await fixture();
    await expect(createContent(e,{...target,parentVersion:target.parentVersion+1},decision,{type:"text",value:"Stale"})).rejects.toMatchObject({code:"VERSION_CONFLICT"});
    expect((await listContent(e,target,50)).items).toHaveLength(0);
  });
  it("rejects unbound File identifiers and cross-parent entry mutations",async()=>{
    const {e,target,model}=await fixture();
    await expect(createContent(e,target,decision,{type:"file",value:{fileId:"fil_"+"0".repeat(32)}})).rejects.toMatchObject({code:"CONTENT_FILE_UNAVAILABLE"});
    const a=await createContent(e,target,decision,{type:"text",value:"A"});
    const other=await createCapabilityAwareResource(e,principal,target.spaceId,model,{name:"Other"});
    await expect(mutateContent(e,{...target,recordId:other.id,parentVersion:other.version},decision,a.id,{version:1,value:"B"})).rejects.toMatchObject({code:"RESOURCE_NOT_FOUND"});
    expect((await listContent(e,target,50)).items[0]?.value).toBe("A");
  });
});

describe("Content lifecycle and parent-bound file integrity",()=>{
  it("retains active Content on parent soft delete and restores visibility",async()=>{
    const {e,target}=await fixture();
    const a=await createContent(e,target,decision,{type:"text",value:"Retained"});
    const now=new Date().toISOString();
    await e.DB.prepare("UPDATE resource_records SET deleted_at=? WHERE id=?").bind(now,target.recordId).run();
    expect((await listContent(e,target,50)).items).toHaveLength(0);
    await expect(mutateContent(e,target,decision,a.id,{version:1,title:"Hidden"})).rejects.toMatchObject({code:"RESOURCE_NOT_FOUND"});
    const persisted=await e.DB.prepare("SELECT deleted_at,version FROM content_entries WHERE id=?").bind(a.id).first();
    expect(persisted).toEqual({deleted_at:null,version:1});
    await e.DB.prepare("UPDATE resource_records SET deleted_at=NULL WHERE id=?").bind(target.recordId).run();
    expect((await listContent(e,target,50)).items[0]).toMatchObject({id:a.id,value:"Retained",version:1});
  });
  it("accepts only completed uploads bound to the same parent, and protects active file references",async()=>{
    const {e,target,model}=await fixture();
    const now=new Date().toISOString(),fileId="fil_"+crypto.randomUUID().replaceAll("-",""),uploadId="upl_"+crypto.randomUUID().replaceAll("-","");
    const objectKey="files/"+target.spaceId+"/"+fileId;
    await e.DB.batch([
      e.DB.prepare("INSERT INTO files(id,space_id,name,content_type,size_bytes,object_key,status,application_id,principal_type,principal_id,actor_type,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(fileId,target.spaceId,"sample.txt","text/plain",5,objectKey,"ready",principal.clientId,"user",principal.id,"user",principal.id,now),
      e.DB.prepare("INSERT INTO file_upload_sessions(id,space_id,model_key,field_key,record_id,destination,file_id,object_key,name,content_type,expected_size,status,application_id,principal_type,principal_id,actor_type,actor_id,expires_at,created_at,completed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(uploadId,target.spaceId,target.modelKey,"__content",target.recordId,"native",fileId,"uploads/native/"+target.spaceId+"/"+uploadId,"sample.txt","text/plain",5,"completed",principal.clientId,"user",principal.id,"user",principal.id,now,now,now),
    ]);
    const other=await createCapabilityAwareResource(e,principal,target.spaceId,model,{name:"Other"});
    const otherTarget={...target,recordId:other.id,parentVersion:other.version};
    await expect(createContent(e,otherTarget,decision,{type:"file",value:{fileId}})).rejects.toMatchObject({code:"CONTENT_FILE_UNAVAILABLE"});
    const entry=await createContent(e,target,decision,{type:"file",value:{fileId}});
    expect(entry.value).toMatchObject({fileId,name:"sample.txt",size:5});
    const stored=await e.DB.prepare("SELECT c.value_json,p.file_id FROM content_entries c JOIN content_file_links p ON p.content_entry_id=c.id WHERE c.id=?").bind(entry.id).first<{value_json:string;file_id:string}>();
    expect(JSON.parse(stored!.value_json)).toEqual({fileId});
    expect(stored!.file_id).toBe(fileId);
    expect(await contentDownloadFile(e,target,entry.id)).toMatchObject({id:fileId,object_key:objectKey});
    await expect(contentDownloadFile(e,otherTarget,entry.id)).rejects.toMatchObject({code:"FILE_NOT_FOUND"});
    const errors=await validateFileProjectionGroups(e,target.spaceId,[[{fieldKey:"attachment",fileId,ordinal:0}]]);
    expect(errors[0]?.code).toBe("INVALID_FILE_REFERENCE");
    await expect(e.DB.prepare("UPDATE files SET status='deleting' WHERE id=?").bind(fileId).run()).rejects.toThrow("CONTENT_FILE_IN_USE");
    await e.DB.prepare("UPDATE resource_records SET deleted_at=? WHERE id=?").bind(now,target.recordId).run();
    await expect(e.DB.prepare("UPDATE files SET status='deleting' WHERE id=?").bind(fileId).run()).rejects.toThrow("CONTENT_FILE_IN_USE");
    await e.DB.prepare("UPDATE resource_records SET deleted_at=NULL WHERE id=?").bind(target.recordId).run();
    await mutateContent(e,target,decision,entry.id,{version:1},true);
    expect((await e.DB.prepare("UPDATE files SET status='deleting' WHERE id=?").bind(fileId).run()).meta.changes).toBe(1);
  });
});
