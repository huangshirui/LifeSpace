import type { JsonSchema } from "./model-contract";
import type { PublishedModel } from "./model-registry";
const string={type:"string"};
const id={type:"string",pattern:"^cnt_[a-f0-9]{32}$"};
const fileId={type:"string",pattern:"^fil_[a-f0-9]{32}$"};
const dateTime={type:"string",format:"date-time"};
const version={type:"integer",minimum:1};
const sortOrder={type:"integer",minimum:0,maximum:1000000000};
const title={anyOf:[{type:"string",minLength:1,maxLength:160},{type:"null"}]};
const obj=(properties:Record<string,unknown>,required:string[]=[]):JsonSchema=>({type:"object",additionalProperties:false,properties,required});
const textValue={type:"string",minLength:1,maxLength:20000};
const linkValue=obj({url:{type:"string",format:"uri",pattern:"^https?://",maxLength:2048}},["url"]);
const fileValue=obj({fileId},["fileId"]);
const fileMetadata={name:string,contentType:string,size:{type:"integer",minimum:1},createdAt:dateTime};
const fileResponseValue=obj({fileId,...fileMetadata},["fileId","name","contentType","size","createdAt"]);
const values=[["text",textValue],["file",fileValue],["link",linkValue]] as const;
const kinds={type:"string",enum:["text","file","link"]};
const identity=obj({type:string,id:string},["type","id"]);
const audit=obj({principal:obj({type:string,id:string,displayName:string},["type","id","displayName"]),actor:identity},["principal","actor"]);
export function contentSchemas():Record<string,JsonSchema>{
  const entryProps={id,parent:obj({modelKey:string,recordId:string},["modelKey","recordId"]),type:kinds,title,value:{oneOf:[textValue,fileResponseValue,linkValue]},sortOrder,version,createdAt:dateTime,updatedAt:dateTime,createdBy:audit,updatedBy:audit};
  return {
    ContentEntry:{...obj(entryProps,Object.keys(entryProps)),oneOf:values.map(([kind,v])=>({properties:{type:{const:kind},value:kind==="file"?fileResponseValue:v}}))},
    ContentCreateRequest:{...obj({type:kinds,title,value:{oneOf:values.map(v=>v[1])},sortOrder},["type","value"]),oneOf:values.map(([kind,v])=>({properties:{type:{const:kind},value:v}}))},
    ContentUpdateRequest:{...obj({version,title,value:{oneOf:values.map(v=>v[1])},sortOrder},["version"]),minProperties:2},
    ContentDeleteRequest:obj({version},["version"]),
    ContentListQuery:obj({limit:{type:"integer",minimum:1,maximum:100,default:50},cursor:{type:"string",minLength:1,maxLength:1024}}),
    ContentFileUploadRequest:obj({name:{type:"string",minLength:1,maxLength:512},contentType:{type:"string",minLength:1,maxLength:255},size:{type:"integer",minimum:1}},["name","contentType","size"]),
    ContentFileUploadSession:obj({id:{type:"string",pattern:"^upl_[a-f0-9]{32}$"},destination:{const:"native"},upload:obj({method:{const:"PUT"},url:{type:"string",format:"uri"},headers:{type:"object",additionalProperties:string},expiresAt:dateTime},["method","url","headers","expiresAt"])},["id","destination","upload"]),
    ContentFile:obj({id:fileId,...fileMetadata},["id","name","contentType","size","createdAt"]),
    ContentFileDownload:obj({id:fileId,...fileMetadata,url:{type:"string",format:"uri"},expiresAt:dateTime},["id","name","contentType","size","createdAt","url","expiresAt"]),
  };
}
export function contentEnabled(model:PublishedModel):boolean{
  return model.definition.origin!=="external"&&model.definition.capabilities?.content?.enabled===true;
}
export function addContentContract(model:PublishedModel,schemas:Record<string,JsonSchema>,paths:Record<string,unknown>,recordPath:string,prefix:string){
  if(!contentEnabled(model))return;
  const ref=(suffix:string)=>({$ref:"#/components/schemas/"+prefix+suffix});
  const envelope=(schema:JsonSchema)=>({type:"object",required:["data"],properties:{data:schema}});
  const request=(suffix:string)=>({required:true,content:{"application/json":{schema:ref(suffix)}}});
  const response=(schema:JsonSchema,description:string)=>({description,content:{"application/json":{schema:envelope(schema)}}});
  for(const [suffix,schema] of Object.entries(contentSchemas()))schemas[prefix+suffix]=schema;
  const params=[{$ref:"#/components/parameters/SpaceId"},{$ref:"#/components/parameters/RecordId"},{$ref:"#/components/parameters/DelegationId"}];
  const entryParams=[...params,{name:"entryId",in:"path",required:true,schema:id}];
  const tag=[model.definition.display.plural];
  const base=recordPath+"/content";
  const op=(name:string)=>({operationId:name+"_"+model.key,tags:tag});
  const read=model.definition.access.includes("read"),write=model.definition.access.includes("write");
  if(read||write)paths[base]={parameters:params,
    ...(read?{get:{...op("list_content"),parameters:[{name:"limit",in:"query",schema:{type:"integer",minimum:1,maximum:100,default:50}},{name:"cursor",in:"query",schema:{type:"string",maxLength:1024}}],responses:{"200":response(obj({items:{type:"array",items:ref("ContentEntry")},nextCursor:{anyOf:[string,{type:"null"}]}},["items","nextCursor"]),"Content entries")}}}:{}),
    ...(write?{post:{...op("create_content"),requestBody:request("ContentCreateRequest"),responses:{"201":response(ref("ContentEntry"),"Content created")}}}:{})};
  if(write){
    paths[base+"/{entryId}"]={parameters:entryParams,patch:{...op("update_content"),requestBody:request("ContentUpdateRequest"),responses:{"200":response(ref("ContentEntry"),"Content updated"),"409":{description:"Version conflict"}}},delete:{...op("delete_content"),requestBody:request("ContentDeleteRequest"),responses:{"204":{description:"Content deleted"},"409":{description:"Version conflict"}}}};
    paths[base+"/file-uploads"]={parameters:params,post:{...op("begin_content_file_upload"),requestBody:request("ContentFileUploadRequest"),responses:{"201":response(ref("ContentFileUploadSession"),"Upload session")}}};
    paths[base+"/file-uploads/{uploadId}/complete"]={parameters:[...params,{name:"uploadId",in:"path",required:true,schema:{type:"string",pattern:"^upl_[a-f0-9]{32}$"}}],post:{...op("complete_content_file_upload"),responses:{"200":response(ref("ContentFile"),"File uploaded")}}};
  }
  if(read)paths[base+"/{entryId}/file-download"]={parameters:entryParams,post:{...op("download_content_file"),responses:{"200":response(ref("ContentFileDownload"),"Short-lived download URL")}}};
}
