import test from "node:test";
import assert from "node:assert/strict";
import {createCryptoSdk,newRecordId,KDF_PROFILE,MAX_FILE_BYTES} from "./index.mjs";
import {textAad,fileAad,wrapAad,parseConfig} from "./protocol.mjs";
import {parseEncryptedText,textFieldAad,nativeFileAad} from "../../apps/core/src/field-encryption.ts";
const spaceId="spc_"+"a".repeat(32),other="spc_"+"b".repeat(32);
const textContext={spaceId,modelKey:"credential",recordId:newRecordId(),fieldKey:"secret"};
const fileContext={spaceId,fileId:"fil_"+"c".repeat(32)};
// TEST ONLY deterministic provider; not Argon2id. Production must supply
// an actual local Argon2id implementation, verified separately.
async function testKdf(pw,salt,profile){
  assert.deepEqual(profile,{...KDF_PROFILE,outputBytes:32});
  const material=new Uint8Array(pw.length+salt.length);material.set(pw);material.set(salt,pw.length);
  try{return new Uint8Array(await crypto.subtle.digest("SHA-256",material));}finally{material.fill(0);}
}
async function fixture(){
  const sdk=createCryptoSdk({deriveArgon2id:testKdf});
  const config={...await sdk.initialize(spaceId,"old"),revision:1};
  await sdk.unlock(spaceId,"old",config);return {sdk,config};
}
test("strict KDF provider, wrapping AAD and Core field/File protocol interoperability",async()=>{
  assert.throws(()=>createCryptoSdk(),/provider/);
  const {sdk,config}=await fixture();
  assert.deepEqual(textAad(textContext),textFieldAad(spaceId,textContext.modelKey,textContext.recordId,textContext.fieldKey,1));
  assert.deepEqual(fileAad(fileContext),nativeFileAad(spaceId,fileContext.fileId,1));
  const expected=["LifeSpace","wrap",1,1,spaceId,"argon2id",19,65536,3,1,config.kdf.salt];
  assert.equal(new TextDecoder().decode(wrapAad(spaceId,config.kdf)),JSON.stringify(expected));
  const value="  中文🙂\ufeff\n ";
  const wire=await sdk.encryptText(textContext,value);
  assert.equal(parseEncryptedText(wire)?.keyVersion,1);
  assert.equal(await sdk.decryptText(textContext,wire),value);
  assert.notEqual(await sdk.encryptText(textContext,value),wire);
  await assert.rejects(sdk.decryptText({...textContext,recordId:newRecordId()},wire));
  await assert.rejects(sdk.decryptText({...textContext,fieldKey:"other"},wire));
  await assert.rejects(sdk.decryptText(textContext,wire+"="));
  await assert.rejects(sdk.encryptText(textContext,"\ud800"));
  await assert.rejects(sdk.encryptText(textContext,"中".repeat(22000)));
});
test("wrong password, wrong Space and hostile profile fail without unlock",async()=>{
  const {sdk,config}=await fixture();
  await assert.rejects(sdk.unlock(spaceId,"wrong",config));
  assert.equal(sdk.isUnlocked(spaceId),false);
  await assert.rejects(sdk.unlock(other,"old",config));
  assert.equal(sdk.isUnlocked(other),false);
  let called=0;
  const guard=createCryptoSdk({deriveArgon2id:async()=>{called++;return new Uint8Array(32);}});
  await assert.rejects(guard.unlock(spaceId,"old",{...config,kdf:{...config.kdf,memoryKiB:2**30}}));
  assert.equal(called,0);
  assert.throws(()=>parseConfig({...config,revision:0}));
});
test("password change rewraps same DEK with fresh salt and nonce",async()=>{
  const {sdk,config}=await fixture();
  const wire=await sdk.encryptText(textContext,"original");
  await assert.rejects(sdk.changePassword(spaceId,"wrong","new",config));
  const patch=await sdk.changePassword(spaceId,"old","new",config);
  assert.equal(patch.expectedRevision,1);
  assert.notEqual(patch.envelope.kdf.salt,config.kdf.salt);
  assert.notEqual(patch.envelope.wrappedDek.nonce,config.wrappedDek.nonce);
  sdk.lockAll();
  const next={...patch.envelope,revision:2};
  await assert.rejects(sdk.unlock(spaceId,"old",next));
  await sdk.unlock(spaceId,"new",next);
  assert.equal(await sdk.decryptText(textContext,wire),"original");
});
test("binary File format roundtrip and tampering or wrong identity rejected",async()=>{
  const {sdk}=await fixture();
  const input=Uint8Array.of(0,1,255,2);
  const wire=await sdk.encryptFile(fileContext,input);
  assert.equal(wire.length,input.length+36);
  assert.deepEqual([...wire.slice(0,8)],[76,83,70,49,0,0,0,1]);
  assert.deepEqual(await sdk.decryptFile(fileContext,wire,input.length),input);
  assert.equal(MAX_FILE_BYTES,104857600);
  await assert.rejects(sdk.decryptFile({...fileContext,fileId:"fil_"+"d".repeat(32)},wire,input.length));
  await assert.rejects(sdk.decryptFile(fileContext,wire,input.length+1));
  wire[wire.length-1]^=1;
  await assert.rejects(sdk.decryptFile(fileContext,wire,input.length));
});
test("lockAll during KDF prevents stale unlock from resurrecting key",async()=>{
  const {config}=await fixture();
  let release;
  const gate=new Promise(r=>{release=r;});
  let rawResult;
  const sdk=createCryptoSdk({deriveArgon2id:async(...args)=>{await gate;rawResult=await testKdf(...args);return rawResult;}});
  const pending=sdk.unlock(spaceId,"old",config);
  sdk.lockAll();release();
  await assert.rejects(pending,/locked or operation was superseded/);
  assert.equal(sdk.isUnlocked(spaceId),false);
  assert.ok(rawResult.every(v=>v===0));
  await assert.rejects(sdk.encryptText(textContext,"secret"),/locked/);
});
