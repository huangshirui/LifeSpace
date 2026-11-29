// Local WebAssembly KDF, pinned by the repository's frozen dependency lock.
// Bundle into the dedicated client Worker, NEVER import into BFF/Core.
import {argon2id} from "hash-wasm";
import {KDF_PROFILE} from "./protocol.mjs";
export function validateArgon2Input(password,salt,profile){
  if(!(password instanceof Uint8Array)||password.length<1||password.length>4096||
    !(salt instanceof Uint8Array)||salt.length!==16||
    !profile||Object.keys(profile).length!==6||
    Object.entries(KDF_PROFILE).some(([k,v])=>profile[k]!==v)||profile.outputBytes!==32){
    throw new TypeError("Unsupported Argon2id input");
  }
}
export async function deriveLocalArgon2id(password,salt,profile){
  validateArgon2Input(password,salt,profile);
  const result=await argon2id({password,salt,parallelism:profile.parallelism,
    iterations:profile.iterations,memorySize:profile.memoryKiB,hashLength:profile.outputBytes,outputType:"binary"});
  if(!(result instanceof Uint8Array)||result.length!==32)throw new Error("Argon2id failed");
  return result;
}
