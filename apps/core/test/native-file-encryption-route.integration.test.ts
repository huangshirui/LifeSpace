import { env } from "cloudflare:workers";
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { Bindings, Principal, Variables } from "../src/env";
import { ApiError } from "../src/http";
import { getRuntimeModel, invalidateRuntimeModelRegistry, publishModelDefinition } from "../src/model-registry";
import { initializeSpaceEncryption, SPACE_KDF_PROFILE } from "../src/space-encryption";
import { registerFileRoutes } from "../src/file-routes";
import { createGenericResource } from "../src/generic-resource";
import { nativeFileAad, textFieldAad, encodeEncryptedText } from "../src/field-encryption";
import { registerGenericResourceRoutes } from "../src/generic-resource-routes";
import { registerSpaceEncryptionRoutes } from "../src/space-encryption-routes";

describe("published Native encrypted model routes",()=>{
  it("denies old clients before creating sessions, then promotes and reads encrypted File/list with actual D1/R2",async()=>{
    const {DB:db,ASSETS:bucket}=env as unknown as {DB:D1Database;ASSETS:R2Bucket};
    const suffix=crypto.randomUUID().replaceAll("-","");
    const space="spc_"+suffix, model="enc_file_"+suffix.slice(0,12), now=new Date().toISOString();
    const principal:Principal={type:"user",id:"usr_"+suffix,clientId:"app_"+suffix,tokenId:"tok_"+suffix,scopes:["spaces:read","spaces:manage","resources:read","resources:write"]};
    const bindings={DB:db,ASSETS:bucket,ENVIRONMENT:"test",R2_S3_ACCOUNT_ID:"synthetic",R2_S3_ACCESS_KEY_ID:"synthetic",R2_S3_SECRET_ACCESS_KEY:"synthetic"} as unknown as Bindings;
    await db.batch([
      db.prepare("INSERT INTO spaces(id,name,created_by_user_id,created_at,updated_at,timezone) VALUES(?,?,?,?,?,?)").bind(space,"Synthetic encrypted files",principal.id,now,now,"UTC"),
      db.prepare("INSERT INTO space_memberships(id,space_id,user_id,role,created_at,updated_at) VALUES(?,?,?,?,?,?)").bind("mem_"+suffix,space,principal.id,"owner",now,now),
    ]);
    await publishModelDefinition(bindings,{type:"service",id:"svc_"+suffix,clientId:"lifespace-platform-admin",scopes:["models:manage"],tokenId:"tok_admin_"+suffix},{
      definitionVersion:1,key:model,display:{singular:"File holder",plural:"File holders"},
      fields:{attachment:{type:"file",nullable:true,encrypted:true},attachments:{type:"file_list",encrypted:true},ordinary:{type:"file",nullable:true},secret:{type:"text",encrypted:true,nullable:true}},access:["read","write"],
    },"initial");
    await db.prepare("INSERT INTO application_model_access(application_id,model_key,max_access,created_by_type,created_by_id) VALUES(?,?,?,?,?)").bind(principal.clientId,model,"write","service","svc_"+suffix).run();
    const descriptor=await getRuntimeModel(bindings,model);
    if(!descriptor)throw new Error("Synthetic runtime descriptor missing");
    expect(descriptor.definition.fields.attachment.encrypted).toBe(true);
    expect(descriptor.definition.fields.attachments.encrypted).toBe(true);
    expect(descriptor.definition.fields.secret.encrypted).toBe(true);
    invalidateRuntimeModelRegistry(bindings);
    expect((await getRuntimeModel(bindings,model))?.definition.fields.secret.encrypted).toBe(true);
    const app=new Hono<{Bindings:Bindings;Variables:Variables}>();
    app.use("*",async(c,next)=>{c.set("principal",principal);await next();});
    app.onError((error,c)=>c.json({error:{code:error instanceof ApiError?error.code:"INTERNAL_ERROR"}},error instanceof ApiError?error.status:500));
    registerFileRoutes(app);
    registerGenericResourceRoutes(app);
    registerSpaceEncryptionRoutes(app);
    const path="/api/v1/spaces/"+space;
    const request=async(url:string,data?:unknown,method="POST")=>{
      const ctx=createExecutionContext();
      const response=await app.request("http://localhost"+url,{method,...(data===undefined?{}:{headers:{"content-type":"application/json"},body:JSON.stringify(data)})},bindings,ctx);
      await waitOnExecutionContext(ctx);
      return response;
    };
    const raw=new TextEncoder().encode("synthetic protected attachment");
    const base={modelKey:model,fieldKey:"attachment",name:"synthetic.txt",contentType:"text/plain",size:raw.length};
    const sessionCount=async()=>Number((await db.prepare("SELECT COUNT(*) AS count FROM file_upload_sessions WHERE space_id=?").bind(space).first<{count:number}>())?.count);
    const objectKeys:string[]=[];
    try{
      for(const [body,code] of [[base,"FILE_ENCRYPTION_REQUIRED"],[{...base,encryption:"lsf2"},"FILE_ENCRYPTION_UNSUPPORTED"],[{...base,fieldKey:"ordinary",encryption:"lsf1"},"FILE_ENCRYPTION_NOT_ALLOWED"]] as const){
        const response=await request(path+"/file-uploads",body);
        expect(response.status).toBe(422);
        expect(await response.json()).toEqual({error:{code}});
      }
      const {modelKey:_ignored,...scoped}=base;
      const legacy=await request(path+"/models/"+model+"/file-uploads",scoped);
      expect(legacy.status).toBe(422);
      expect(await legacy.json()).toEqual({error:{code:"FILE_ENCRYPTION_REQUIRED"}});
      const uninitialized=await request(path+"/file-uploads",{...base,encryption:"lsf1"});
      expect(uninitialized.status).toBe(409);
      expect(await sessionCount()).toBe(0);
      const b64=(n:number)=>btoa(String.fromCharCode(...new Uint8Array(n))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/u,"");
      await initializeSpaceEncryption(bindings,principal,space,{keyVersion:1,kdf:{...SPACE_KDF_PROFILE,salt:b64(16)},wrappedDek:{algorithm:"A256GCM",nonce:b64(12),ciphertext:b64(48)}});
      const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
      const begin=await request(path+"/models/"+model+"/file-uploads",{...scoped,encryption:"lsf1"});
      expect(begin.status).toBe(201);
      const {data:session}=await begin.json<{data:{id:string;fileId:string;encryption:{format:string;transferSize:number};upload:{headers:Record<string,string>}}}>();
      expect(session.encryption).toMatchObject({format:"lsf1",transferSize:raw.length+36});
      expect(session.upload.headers["content-type"]).toBe("application/octet-stream");
      const stage="uploads/native/"+space+"/"+session.id,permanent="files/"+space+"/"+session.fileId;
      objectKeys.push(stage,permanent);
      const nonce=crypto.getRandomValues(new Uint8Array(12)),aad=nativeFileAad(space,session.fileId,1);
      const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,additionalData:aad},key,raw));
      const bytes=new Uint8Array(raw.length+36);bytes.set([76,83,70,49,0,0,0,1]);bytes.set(nonce,8);bytes.set(ciphertext,20);
      // Simulate bytes received through the signed PUT, without calling remote R2.
      await bucket.put(stage,bytes,{httpMetadata:{contentType:"application/octet-stream"}});
      const complete=await request(path+"/file-uploads/"+session.id+"/complete");
      expect(complete.status).toBe(200);
      expect(await complete.json()).toMatchObject({data:{id:session.fileId,name:"synthetic.txt",contentType:"text/plain",size:raw.length,encryption:{format:"lsf1"}}});
      expect(await db.prepare("SELECT encryption_key_version,size_bytes,content_type FROM files WHERE id=?").bind(session.fileId).first()).toEqual({encryption_key_version:1,size_bytes:raw.length,content_type:"text/plain"});
      const recordId="rec_"+crypto.randomUUID().replaceAll("-","");
      const textNonce=crypto.getRandomValues(new Uint8Array(12));
      const textAad=textFieldAad(space,model,recordId,"secret",1);
      const secret="synthetic private text";
      const textBytes=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:textNonce,additionalData:textAad},key,new TextEncoder().encode(secret)));
      const wire=encodeEncryptedText({keyVersion:1,nonce:textNonce,ciphertext:textBytes});
      const collection=path+"/models/"+model+"/records";
      const invalid=await request(collection,{secret});
      expect(invalid.status).toBe(400);
      const noId=await request(collection,{secret:wire});
      expect(noId.status).toBe(400);
      const created=await request(collection,{id:recordId,secret:wire,attachment:session.fileId,attachments:[session.fileId]});
      expect(created.status).toBe(201);
      const responseBody=await created.json<{data:{id:string;data:Record<string,unknown>}}>();
      expect(responseBody.data.id).toBe(recordId);
      expect(JSON.stringify(responseBody)).toContain(wire);
      expect(JSON.stringify(responseBody)).not.toContain(secret);
      const duplicate=await request(collection,{id:recordId,secret:wire});
      expect(duplicate.status).toBeGreaterThanOrEqual(400);
      const record=await request(collection+"/"+recordId,undefined,"GET");
      expect(record.status).toBe(200);
      expect(JSON.stringify(await record.json())).toContain(wire);
      const updated=await request(collection+"/"+recordId,{version:1,secret:null},"PATCH");
      expect(updated.status).toBe(200);
      const envelopeRead=await request(path+"/encryption?modelKey="+model,undefined,"GET");
      expect(envelopeRead.status).toBe(200);
      await expect(createGenericResource(bindings,principal,space,descriptor,{ordinary:session.fileId})).rejects.toMatchObject({code:"INVALID_FILE_REFERENCE"});
      for(const fieldKey of ["attachment","attachments"]){
        const response=await request(path+"/file-downloads",{modelKey:model,recordId,fieldKey,fileId:session.fileId});
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({data:{id:session.fileId,encryption:{format:"lsf1",transferSize:raw.length+36}}});
      }
      const downloaded=new Uint8Array(await (await bucket.get(permanent))!.arrayBuffer());
      expect(downloaded).toEqual(bytes);
      expect(new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:downloaded.slice(8,20),additionalData:aad},key,downloaded.slice(20)))).toEqual(raw);
      const ordinary=await request(path+"/file-uploads",{...base,fieldKey:"ordinary"});
      expect(ordinary.status).toBe(201);
      const ordinaryBody=await ordinary.json<{data:{encryption?:unknown;upload:{headers:Record<string,string>}}}>();
      expect(ordinaryBody.data.encryption).toBeUndefined();
      expect(ordinaryBody.data.upload.headers["content-type"]).toBe("text/plain");
    }finally{
      invalidateRuntimeModelRegistry(bindings);
      if(objectKeys.length)await bucket.delete(objectKeys);
    }
  },20000);
});
