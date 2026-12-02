import { ApiError } from "./http";
import type { JsonSchema } from "./model-contract";
import catalog from "../model-catalog/content-types.json";

type StoredContentValue = { value_json: string };
type ContentTypeDefinition = {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  responseSchema?: JsonSchema;
  normalize: (value: unknown) => unknown;
};
export const contentFileIdSchema=catalog.file.inputSchema.properties.fileId;
const {fileId:_fileId,...fileMetadata}=catalog.file.responseSchema.properties;
export const contentFileMetadata=fileMetadata;
const invalid=(message:string):never=>{throw new ApiError("VALIDATION_ERROR",message,422);};
function onlyObject(value:unknown,allowed:string[]):Record<string,unknown>{
  if(!value||typeof value!=="object"||Array.isArray(value))throw new ApiError("INVALID_REQUEST","Expected a JSON object",400);
  const v=value as Record<string,unknown>;
  if(Object.keys(v).some(k=>!allowed.includes(k)))throw new ApiError("INVALID_REQUEST","Unsupported Content field",400);
  return v;
}

// Data-only catalog is independent from the fixed, trusted normalization code.
// Runtime publication, generic schema compiler and arbitrary reference paths
// require separate governed registration; no executable user input.
const normalizers:Record<string,(value:unknown)=>unknown>={
  text(value){
    if(typeof value!=="string"||!value.trim()||value.length>20_000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value))return invalid("Invalid Content text");
    return value;
  },
  file(value){
    const v=onlyObject(value,["fileId"]);
    if(typeof v.fileId!=="string"||!/^fil_[a-f0-9]{32}$/u.test(v.fileId))return invalid("Invalid Content fileId");
    return {fileId:v.fileId};
  },
  http_url(value){
    const v=onlyObject(value,["url"]);
    if(typeof v.url!=="string"||v.url.length>2048)return invalid("Invalid Content URL");
    let url:URL;
    try{url=new URL(v.url);}catch{return invalid("Invalid Content URL");}
    if(!["http:","https:"].includes(url.protocol)||url.username||url.password||url.href.length>2048)return invalid("Content URL must be HTTP(S) without embedded credentials");
    return {url:url.href};
  }
};
export type ContentKind=keyof typeof catalog;
const registry=new Map<ContentKind,ContentTypeDefinition>();
for(const [key,def] of Object.entries(catalog)){
  const normalize=Object.hasOwn(normalizers,def.normalizer)?normalizers[def.normalizer]:undefined;
  if(!normalize)throw new Error("Unsupported Content normalization");
  registry.set(key as ContentKind,{name:def.name,description:def.description,inputSchema:def.inputSchema,...("responseSchema" in def?{responseSchema:def.responseSchema}:{}),normalize});
}
export function isContentKind(value:unknown):value is ContentKind{
  return typeof value==="string"&&registry.has(value as ContentKind);
}
export function contentTypeDefinitions():[ContentKind,ContentTypeDefinition][]{
  return [...registry.entries()];
}
export function normalizeContentValue(kind:ContentKind,value:unknown):StoredContentValue{
  const definition=registry.get(kind);
  if(!definition)return invalid("Invalid Content type");
  const json=JSON.stringify(definition.normalize(value));
  if(json===undefined||new TextEncoder().encode(json).length>160_000)return invalid("Invalid or oversized Content JSON value");
  return {value_json:json};
}
