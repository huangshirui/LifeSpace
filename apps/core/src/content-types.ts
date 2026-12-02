import { ApiError } from "./http";
import type { JsonSchema } from "./model-contract";

type StoredContentValue = { value_json: string; text_value: string | null; file_id: string | null; link_url: string | null };
type LegacyProjection = Partial<Omit<StoredContentValue,"value_json">>;
type ContentTypeDefinition = {
  inputSchema: JsonSchema;
  responseSchema?: JsonSchema;
  normalize: (value: unknown) => unknown;
  legacyProjection?: (value: unknown) => LegacyProjection;
};
const string={type:"string"};
export const contentFileIdSchema={type:"string",pattern:"^fil_[a-f0-9]{32}$"};
const fileId=contentFileIdSchema;
const obj=(properties:Record<string,unknown>,required:string[]=[]):JsonSchema=>({type:"object",additionalProperties:false,properties,required});
export const contentFileMetadata={name:string,contentType:string,size:{type:"integer",minimum:1},createdAt:{type:"string",format:"date-time"}};
const invalid=(message:string):never=>{throw new ApiError("VALIDATION_ERROR",message,422);};
function onlyObject(value:unknown,allowed:string[]):Record<string,unknown>{
  if(!value||typeof value!=="object"||Array.isArray(value))throw new ApiError("INVALID_REQUEST","Expected a JSON object",400);
  const v=value as Record<string,unknown>;
  if(Object.keys(v).some(k=>!allowed.includes(k)))throw new ApiError("INVALID_REQUEST","Unsupported Content field",400);
  return v;
}

// Code-owned registry: input/response schema and normalization have one source.
// To add an ordinary JSON kind, add a definition here; no physical schema change.
// Only the three legacy types need projections during the Worker rollout.
const registry={
  text:{
    inputSchema:{type:"string",minLength:1,maxLength:20000},
    normalize(value:unknown){
      if(typeof value!=="string"||!value.trim()||value.length>20_000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value))return invalid("Invalid Content text");
      return value;
    },
    legacyProjection(value:unknown){return {text_value:value as string};}
  },
  file:{
    inputSchema:obj({fileId},["fileId"]),
    responseSchema:obj({fileId,...contentFileMetadata},["fileId","name","contentType","size","createdAt"]),
    normalize(value:unknown){
      const v=onlyObject(value,["fileId"]);
      if(typeof v.fileId!=="string"||!/^fil_[a-f0-9]{32}$/u.test(v.fileId))return invalid("Invalid Content fileId");
      return {fileId:v.fileId};
    },
    legacyProjection(value:unknown){return {file_id:(value as {fileId:string}).fileId};}
  },
  link:{
    inputSchema:obj({url:{type:"string",format:"uri",pattern:"^https?://",maxLength:2048}},["url"]),
    normalize(value:unknown){
      const v=onlyObject(value,["url"]);
      if(typeof v.url!=="string"||v.url.length>2048)return invalid("Invalid Content URL");
      let url:URL;
      try{url=new URL(v.url);}catch{return invalid("Invalid Content URL");}
      if(!["http:","https:"].includes(url.protocol)||url.username||url.password||url.href.length>2048)return invalid("Content URL must be HTTP(S) without embedded credentials");
      return {url:url.href};
    },
    legacyProjection(value:unknown){return {link_url:(value as {url:string}).url};}
  },
} satisfies Record<string,ContentTypeDefinition>;
export type ContentKind=keyof typeof registry;
export function isContentKind(value:unknown):value is ContentKind{
  return typeof value==="string"&&Object.prototype.hasOwnProperty.call(registry,value);
}
export function contentTypeDefinitions():[ContentKind,ContentTypeDefinition][]{
  return Object.entries(registry) as [ContentKind,ContentTypeDefinition][];
}
export function normalizeContentValue(kind:ContentKind,value:unknown):StoredContentValue{
  if(!isContentKind(kind))return invalid("Invalid Content type");
  const definition:ContentTypeDefinition=registry[kind];
  const normalized=definition.normalize(value);
  const json=JSON.stringify(normalized);
  if(json===undefined||new TextEncoder().encode(json).length>160_000)return invalid("Invalid or oversized Content JSON value");
  return {value_json:json,text_value:null,file_id:null,link_url:null,...definition.legacyProjection?.(normalized)};
}
