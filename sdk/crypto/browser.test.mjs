import test from "node:test";
import assert from "node:assert/strict";
import {deriveLocalArgon2id} from "./argon2-provider.mjs";
import {createBrowserArgon2id,createBrowserCryptoSdk} from "./browser.mjs";
import {KDF_PROFILE,createCryptoSdk} from "./index.mjs";
const profile={...KDF_PROFILE,outputBytes:32};
const salt=Uint8Array.from({length:16},(_,i)=>i);
const password=new TextEncoder().encode("LifeSpace 测试");
const expected="7da9d703d352d1caeb54455ca9371bcacf9c73af12bfb6fa2353dba85bef43d4";
test("real WASM Argon2id matches independent v19 vector and decrypts SDK fixture",async()=>{
  const key=await deriveLocalArgon2id(password,salt,profile);
  try{assert.equal(Buffer.from(key).toString("hex"),expected);}finally{key.fill(0);}
  const sdk=createCryptoSdk({deriveArgon2id:deriveLocalArgon2id});
  const spaceId="spc_"+"a".repeat(32);
  const config={keyVersion:1,revision:1,kdf:{...KDF_PROFILE,salt:"AAECAwQFBgcICQoLDA0ODw"},wrappedDek:{algorithm:"A256GCM",nonce:"AAECAwQFBgcICQoL",ciphertext:"GUfL9k8i3Pg1rJFfIBkQ0VmNVF-iwy75liNtw1CxgzO3PXfd5VV9_5_MRPph6B1S"}};
  await sdk.unlock(spaceId,"LifeSpace 测试",config);
  assert.equal(await sdk.decryptText({spaceId,modelKey:"credential",recordId:"rec_"+"b".repeat(32),fieldKey:"secret"},"lsenc1.1.AAECAwQFBgcICQoL.o7hE_VZoJqYRpyIAWUbteTcXpNZ47ngZQ2Fi3p3yXw"),"互操作测试");
  sdk.lockAll();
  await assert.rejects(deriveLocalArgon2id(password,salt,{...profile,memoryKiB:8}),/Unsupported/);
});
class FakeWorker{
  static instances=[];
  constructor(url,options){this.url=url;this.options=options;this.terminated=false;FakeWorker.instances.push(this);}
  postMessage(value,transfer){this.message=structuredClone(value,{transfer});}
  terminate(){this.terminated=true;}
}
test("browser provider transfers copies, limits concurrency and terminates each worker",async()=>{
  const provider=createBrowserArgon2id({workerUrl:"/crypto/kdf.js",WorkerClass:FakeWorker});
  const input=password.slice(),s=salt.slice();
  const pending=provider.deriveArgon2id(input,s,profile);
  const worker=FakeWorker.instances.at(-1);
  assert.deepEqual(worker.message.password,input);assert.deepEqual(worker.message.salt,s);
  assert.deepEqual(input,password);assert.deepEqual(s,salt);
  assert.equal(worker.options.type,"module");
  await assert.rejects(provider.deriveArgon2id(input,s,profile),/already running/);
  const key=new Uint8Array(32).fill(9);
  worker.onmessage({data:{ok:true,key}});
  assert.equal(await pending,key);assert.equal(worker.terminated,true);
  key.fill(0);
  const again=provider.deriveArgon2id(input,s,profile);
  const second=FakeWorker.instances.at(-1);
  second.onmessage({data:{ok:false}});
  await assert.rejects(again,/failed/);assert.ok(second.terminated);
});
test("logout cancels one-shot KDF and stale initialization cannot complete",async()=>{
  const sdk=createBrowserCryptoSdk({WorkerClass:FakeWorker});
  const pending=sdk.initialize("spc_"+"a".repeat(32),"synthetic");
  const worker=FakeWorker.instances.at(-1);
  sdk.lockAll();
  await assert.rejects(pending,/cancelled/);
  assert.ok(worker.terminated);assert.equal(sdk.isUnlocked("spc_"+"a".repeat(32)),false);
});
test("unsupported profile fails before starting Worker; no fallback",async()=>{
  const provider=createBrowserArgon2id({WorkerClass:FakeWorker});
  const count=FakeWorker.instances.length;
  await assert.rejects(provider.deriveArgon2id(password,salt,{...profile,iterations:1}),/Unsupported/);
  assert.equal(FakeWorker.instances.length,count);
});
