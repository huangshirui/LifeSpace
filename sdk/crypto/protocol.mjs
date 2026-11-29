// Client wire protocol. All sizes are bytes, not UTF-16 code units.
export const KDF_PROFILE = Object.freeze({algorithm:"argon2id",version:19,memoryKiB:65536,iterations:3,parallelism:1});
export const MAX_TEXT_BYTES = 65536;
export const MAX_FILE_BYTES = 100*1024*1024;
export const FILE_OVERHEAD = 36;
const encoder = new TextEncoder();
const exact = (v,re) => typeof v==="string" && re.exec(v)?.[0]===v;
const spacePattern=/^spc_[a-f0-9]{32}$/u;
const recordPattern=/^rec_[a-f0-9]{32}$/u;
const filePattern=/^fil_[a-f0-9]{32}$/u;
const modelPattern=/^[a-z][a-z0-9_]{1,62}$/u;
const fieldPattern=/^[a-z][A-Za-z0-9]{0,62}$/u;
export function requireSpaceId(id){if(!exact(id,spacePattern))throw new TypeError("Invalid source Space ID");return id;}
export function newRecordId(){return "rec_"+globalThis.crypto.randomUUID().replaceAll("-","");}
function requireV1(v){if(v!==1)throw new TypeError("Unsupported key version");}
function tuple(...parts){return encoder.encode(JSON.stringify(["LifeSpace",...parts]));}
export function textAad({spaceId,modelKey,recordId,fieldKey},v=1){
  requireSpaceId(spaceId);requireV1(v);
  if(!exact(modelKey,modelPattern)||!exact(recordId,recordPattern)||!exact(fieldKey,fieldPattern))throw new TypeError("Invalid encrypted field context");
  return tuple("field",1,v,spaceId,modelKey,recordId,fieldKey);
}
export function fileAad({spaceId,fileId},v=1){
  requireSpaceId(spaceId);requireV1(v);
  if(!exact(fileId,filePattern))throw new TypeError("Invalid encrypted File ID");
  return tuple("file",1,v,spaceId,fileId);
}
export function b64(bytes){
  let binary="";
  for(const b of bytes)binary+=String.fromCharCode(b);
  return btoa(binary).replaceAll("+","-").replaceAll("/","_").replace(/=+$/u,"");
}
export function unb64(value,min,max=min){
  if(typeof value!=="string"||value.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/u.test(value)||value.length%4===1)throw new TypeError("Invalid base64url");
  let raw;
  try{raw=atob(value.replaceAll("-","+").replaceAll("_","/"));}catch{throw new TypeError("Invalid base64url");}
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  if(bytes.length<min||bytes.length>max||b64(bytes)!==value)throw new TypeError("Noncanonical base64url");
  return bytes;
}
function closed(v,keys){return v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));}
export function parseKdf(k){
  if(!closed(k,[...Object.keys(KDF_PROFILE),"salt"])||Object.entries(KDF_PROFILE).some(([name,value])=>k[name]!==value))throw new TypeError("Unsupported KDF profile");
  unb64(k.salt,16);return {...KDF_PROFILE,salt:k.salt};
}
export function wrapAad(spaceId,kdf){
  requireSpaceId(spaceId);const k=parseKdf(kdf);
  return tuple("wrap",1,1,spaceId,k.algorithm,k.version,k.memoryKiB,k.iterations,k.parallelism,k.salt);
}
export function parseConfig(value){
  if(!closed(value,["keyVersion","revision","kdf","wrappedDek"])||value.keyVersion!==1||
    !Number.isInteger(value.revision)||value.revision<1||value.revision>0xffffffff)throw new TypeError("Invalid Space encryption configuration");
  const kdf=parseKdf(value.kdf),w=value.wrappedDek;
  if(!closed(w,["algorithm","nonce","ciphertext"])||w.algorithm!=="A256GCM")throw new TypeError("Invalid wrapped DEK");
  unb64(w.nonce,12);unb64(w.ciphertext,48);
  return {keyVersion:1,revision:value.revision,kdf,wrappedDek:{algorithm:"A256GCM",nonce:w.nonce,ciphertext:w.ciphertext}};
}
export function encodeText({nonce,ciphertext}){
  if(!(nonce instanceof Uint8Array)||nonce.length!==12||!(ciphertext instanceof Uint8Array)||ciphertext.length<16||ciphertext.length>MAX_TEXT_BYTES+16)throw new TypeError("Invalid text envelope");
  return "lsenc1.1."+b64(nonce)+"."+b64(ciphertext);
}
export function decodeText(value){
  if(typeof value!=="string"||value.length>6+3+10+16+Math.ceil((MAX_TEXT_BYTES+16)*4/3))throw new TypeError("Invalid text envelope");
  const p=value.split(".");
  if(p.length!==4||p[0]!=="lsenc1"||p[1]!=="1")throw new TypeError("Invalid text envelope");
  return {nonce:unb64(p[2],12),ciphertext:unb64(p[3],16,MAX_TEXT_BYTES+16)};
}
export function encodeFile({nonce,ciphertext}){
  if(!(nonce instanceof Uint8Array)||nonce.length!==12||!(ciphertext instanceof Uint8Array)||ciphertext.length<17||ciphertext.length>MAX_FILE_BYTES+16)throw new TypeError("Invalid File envelope");
  const bytes=new Uint8Array(ciphertext.length+20);
  bytes.set([76,83,70,49,0,0,0,1]);bytes.set(nonce,8);bytes.set(ciphertext,20);return bytes;
}
export function decodeFile(bytes,originalSize){
  if(!Number.isInteger(originalSize)||originalSize<1||originalSize>MAX_FILE_BYTES||!(bytes instanceof Uint8Array)||bytes.length!==originalSize+FILE_OVERHEAD||
    ![76,83,70,49,0,0,0,1].every((v,i)=>bytes[i]===v))throw new TypeError("Invalid File envelope");
  return {nonce:bytes.subarray(8,20),ciphertext:bytes.subarray(20)};
}
