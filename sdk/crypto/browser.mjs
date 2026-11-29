// Headless browser provider; Worker script and all dependencies must be bundled
// and served by the application from the SAME origin. No runtime CDN fallback.
import {createCryptoSdk} from "./index.mjs";
import {KDF_PROFILE} from "./protocol.mjs";

export function createBrowserArgon2id({workerUrl=new URL("./argon2-worker.mjs",import.meta.url),WorkerClass=globalThis.Worker}={}){
  if(typeof WorkerClass!=="function")throw new Error("Local Web Worker support is required");
  let pending=null;
  async function deriveArgon2id(password,salt,profile){
    if(pending)throw new Error("Password derivation is already running");
    if(!(password instanceof Uint8Array)||password.length<1||password.length>4096||
      !(salt instanceof Uint8Array)||salt.length!==16||!profile||
      Object.keys(profile).length!==6||Object.entries(KDF_PROFILE).some(([k,v])=>profile[k]!==v)||profile.outputBytes!==32)
      throw new TypeError("Unsupported Argon2id input");
    // Caller-owned bytes remain intact; transfer only dedicated copies.
    const pw=password.slice(),s=salt.slice();
    return new Promise((resolve,reject)=>{
      let worker,settled=false;
      const finish=(error,key)=>{
        if(settled){if(key instanceof Uint8Array)key.fill(0);return;}
        settled=true;pending=null;
        if(worker){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;worker.terminate();}
        if(pw.byteLength)pw.fill(0);if(s.byteLength)s.fill(0);
        if(error){if(key instanceof Uint8Array)key.fill(0);reject(error);}
        else resolve(key);
      };
      try{
        worker=new WorkerClass(workerUrl,{type:"module"});
        pending={cancel:()=>finish(new Error("Password derivation cancelled"))};
        worker.onmessage=({data})=>{
          if(data?.ok===true&&data.key instanceof Uint8Array&&data.key.length===32)finish(null,data.key);
          else finish(new Error("Local Argon2id failed"),data?.key);
        };
        worker.onerror=(event)=>{event.preventDefault?.();finish(new Error("Local Argon2id Worker failed"));};
        worker.onmessageerror=()=>finish(new Error("Invalid local Argon2id response"));
        worker.postMessage({password:pw,salt:s,profile:{...KDF_PROFILE,outputBytes:32}},[pw.buffer,s.buffer]);
      }catch{finish(new Error("Local Argon2id Worker unavailable"));}
    });
  }
  return Object.freeze({deriveArgon2id,cancel:()=>pending?.cancel()});
}
export function createBrowserCryptoSdk(options){
  const provider=createBrowserArgon2id(options);
  const sdk=createCryptoSdk({deriveArgon2id:provider.deriveArgon2id});
  return Object.freeze({...sdk,lockAll(){sdk.lockAll();provider.cancel();}});
}
