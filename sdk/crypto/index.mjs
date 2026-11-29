// Headless, client-only. No UI, fetch, persistence, timers or server unlock.
import {generateDekBytes,importAes256Key,encryptBytes,decryptBytes,wrapDek,unwrapDek} from "./primitives.mjs";
import {KDF_PROFILE,MAX_TEXT_BYTES,MAX_FILE_BYTES,b64,unb64,parseKdf,parseConfig,wrapAad,textAad,fileAad,encodeText,decodeText,encodeFile,decodeFile,requireSpaceId} from "./protocol.mjs";
export {newRecordId,MAX_TEXT_BYTES,MAX_FILE_BYTES,FILE_OVERHEAD,KDF_PROFILE} from "./protocol.mjs";
const encoder=new TextEncoder();
const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true});
function passwordBytes(password){
  if(typeof password!=="string"||!password.length||password.length>1024)throw new TypeError("Invalid Space password");
  const bytes=encoder.encode(password);
  if(bytes.length>4096||decoder.decode(bytes)!==password){bytes.fill(0);throw new TypeError("Invalid Space password");}
  return bytes;
}
function freshKdf(){return {...KDF_PROFILE,salt:b64(globalThis.crypto.getRandomValues(new Uint8Array(16)))};}

/** deriveArgon2id must be a trusted local implementation returning 32 fresh
 * Uint8Array bytes. It receives exact validated Argon2id v19 parameters.
 * No default or weaker fallback. Consumers must not supply a remote KDF.
 * Provider must not retain the password or returned raw key.
 */
export function createCryptoSdk({deriveArgon2id}={}){
  if(typeof deriveArgon2id!=="function")throw new TypeError("A local Argon2id provider is required");
  const keys=new Map();
  // Pending operations capture a generation token. Lock, logout and a newer
  // unlock invalidate stale completions so no key can resurrect after logout.
  const generations=new Map();
  let globalGeneration=0;
  function invalidate(spaceId){keys.delete(spaceId);generations.delete(spaceId);}
  function begin(spaceId){
    requireSpaceId(spaceId);invalidate(spaceId);
    const token={epoch:globalGeneration};
    generations.set(spaceId,token);
    return token;
  }
  function check(spaceId,token){
    if(token.epoch!==globalGeneration||generations.get(spaceId)!==token)throw new Error("Space is locked or operation was superseded");
  }
  function active(spaceId){
    requireSpaceId(spaceId);
    const entry=keys.get(spaceId);
    if(!entry)throw new Error("Space is locked");
    check(spaceId,entry.token);return entry;
  }
  async function kek(password,kdf){
    const profile=parseKdf(kdf);
    const pw=passwordBytes(password);
    const salt=unb64(profile.salt,16);
    let raw;
    try{
      raw=await deriveArgon2id(pw,salt,{...KDF_PROFILE,outputBytes:32});
      if(!(raw instanceof Uint8Array)||raw.length!==32)throw new TypeError("Invalid Argon2id result");
      return await importAes256Key(raw);
    }finally{
      pw.fill(0);salt.fill(0);if(raw instanceof Uint8Array)raw.fill(0);
    }
  }
  async function makeEnvelope(spaceId,password,rawDek){
    const kdf=freshKdf();
    const wrapped=await wrapDek(await kek(password,kdf),rawDek,wrapAad(spaceId,kdf));
    return {keyVersion:1,kdf,wrappedDek:{algorithm:"A256GCM",nonce:b64(wrapped.nonce),ciphertext:b64(wrapped.ciphertext)}};
  }
  async function unwrap(spaceId,password,config){
    requireSpaceId(spaceId);
    const c=parseConfig(config);
    return unwrapDek(await kek(password,c.kdf),{nonce:unb64(c.wrappedDek.nonce,12),ciphertext:unb64(c.wrappedDek.ciphertext,48)},wrapAad(spaceId,c.kdf));
  }
  return Object.freeze({
    // Returns envelope only. Caller POSTs it and unlocks from confirmed config.
    async initialize(spaceId,password){
      const token=begin(spaceId),raw=generateDekBytes();
      try{const envelope=await makeEnvelope(spaceId,password,raw);check(spaceId,token);return envelope;}
      finally{raw.fill(0);if(generations.get(spaceId)===token)generations.delete(spaceId);}
    },
    async unlock(spaceId,password,config){
      const token=begin(spaceId);
      let raw;
      try{
        raw=await unwrap(spaceId,password,config);
        const key=await importAes256Key(raw);
        check(spaceId,token);keys.set(spaceId,{key,token});
      }finally{
        raw?.fill(0);
        if(generations.get(spaceId)===token&&!keys.has(spaceId))generations.delete(spaceId);
      }
    },
    lock(spaceId){requireSpaceId(spaceId);invalidate(spaceId);},
    lockAll(){globalGeneration++;keys.clear();generations.clear();},
    isUnlocked(spaceId){requireSpaceId(spaceId);return keys.has(spaceId);},
    // No DEK rotation. Re-authenticate old password; produce PATCH body.
    // Keep currently unlocked key if any; caller handles commit/revision conflicts.
    async changePassword(spaceId,oldPassword,newPassword,config){
      requireSpaceId(spaceId);const parsed=parseConfig(config);
      // Rewrap is independently scoped; any lock or new unlock cancels it.
      const prior=generations.get(spaceId);
      const token=prior??begin(spaceId);
      let raw;
      try{
        raw=await unwrap(spaceId,oldPassword,parsed);check(spaceId,token);
        const envelope=await makeEnvelope(spaceId,newPassword,raw);check(spaceId,token);
        return {expectedRevision:parsed.revision,envelope};
      }finally{
        raw?.fill(0);
        if(!prior&&generations.get(spaceId)===token)generations.delete(spaceId);
      }
    },
    async encryptText(context,plaintext){
      const {spaceId}=context,entry=active(spaceId),aad=textAad(context);
      if(typeof plaintext!=="string"||plaintext.length>MAX_TEXT_BYTES)throw new TypeError("Invalid plaintext");
      const bytes=encoder.encode(plaintext);
      try{
        if(bytes.length>MAX_TEXT_BYTES||decoder.decode(bytes)!==plaintext)throw new TypeError("Invalid plaintext");
        const result=encodeText(await encryptBytes(entry.key,bytes,aad));check(spaceId,entry.token);return result;
      }finally{bytes.fill(0);}
    },
    async decryptText(context,wire){
      const {spaceId}=context,entry=active(spaceId);
      const raw=await decryptBytes(entry.key,decodeText(wire),textAad(context));
      try{check(spaceId,entry.token);return decoder.decode(raw);}finally{raw.fill(0);}
    },
    async encryptFile(context,bytes){
      const {spaceId}=context,entry=active(spaceId);
      if(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>MAX_FILE_BYTES)throw new TypeError("Invalid plaintext File size");
      const result=encodeFile(await encryptBytes(entry.key,bytes,fileAad(context)));check(spaceId,entry.token);return result;
    },
    async decryptFile(context,bytes,originalSize){
      const {spaceId}=context,entry=active(spaceId);
      const raw=await decryptBytes(entry.key,decodeFile(bytes,originalSize),fileAad(context));
      try{check(spaceId,entry.token);return raw;}catch(error){raw.fill(0);throw error;}
    },
  });
}
