import test from "node:test";
import assert from "node:assert/strict";
import {argon2Sync} from "node:crypto";
import {createCryptoSdk,KDF_PROFILE} from "./index.mjs";
// Node >=24.7 reference provider for CI only, NEVER for the Worker/BFF.
// Independent fixture generated with Python argon2-cffi + cryptography:
// Argon2id v19, t=3, m=65536 KiB, p=1, 32-byte key.
// Fixed salt/nonce/key are synthetic interoperability test values ONLY.
function referenceProvider(password,salt,p){
  assert.deepEqual(p,{...KDF_PROFILE,outputBytes:32});
  return argon2Sync("argon2id",{message:password,nonce:salt,memory:p.memoryKiB,passes:p.iterations,parallelism:p.parallelism,tagLength:p.outputBytes});
}
test("real Argon2id and AES-GCM interoperate with independently generated Python fixture",async()=>{
  const password="LifeSpace 测试",salt=Uint8Array.from({length:16},(_,i)=>i);
  const derived=referenceProvider(new TextEncoder().encode(password),salt,{...KDF_PROFILE,outputBytes:32});
  try{assert.equal(derived.toString("hex"),"7da9d703d352d1caeb54455ca9371bcacf9c73af12bfb6fa2353dba85bef43d4");}
  finally{derived.fill(0);}
  const sdk=createCryptoSdk({deriveArgon2id:referenceProvider});
  const spaceId="spc_"+"a".repeat(32);
  const config={keyVersion:1,revision:1,kdf:{...KDF_PROFILE,salt:"AAECAwQFBgcICQoLDA0ODw"},wrappedDek:{algorithm:"A256GCM",nonce:"AAECAwQFBgcICQoL",ciphertext:"GUfL9k8i3Pg1rJFfIBkQ0VmNVF-iwy75liNtw1CxgzO3PXfd5VV9_5_MRPph6B1S"}};
  await sdk.unlock(spaceId,password,config);
  assert.equal(await sdk.decryptText({spaceId,modelKey:"credential",recordId:"rec_"+"b".repeat(32),fieldKey:"secret"},"lsenc1.1.AAECAwQFBgcICQoL.o7hE_VZoJqYRpyIAWUbteTcXpNZ47ngZQ2Fi3p3yXw"),"互操作测试");
  sdk.lockAll();
});
