// Dedicated one-shot browser module Worker. Never makes a network request.
// Termination by the client releases the WASM memory arena after each KDF.
import {deriveLocalArgon2id} from "./argon2-provider.mjs";
self.onmessage=async(event)=>{
  const {password,salt,profile}=event.data??{};
  let result;
  try{
    result=await deriveLocalArgon2id(password,salt,profile);
    self.postMessage({ok:true,key:result},[result.buffer]);
  }catch{
    self.postMessage({ok:false});
  }finally{
    if(password instanceof Uint8Array)password.fill(0);
    if(salt instanceof Uint8Array)salt.fill(0);
    if(result instanceof Uint8Array&&result.byteLength)result.fill(0);
    self.close();
  }
};
