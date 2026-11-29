import {describe,expect,it} from "vitest";
import {nativeFileEncryptionMetadata,validateEncryptedFileBytes,MAX_ENCRYPTED_FILE_BYTES,encryptedFileTransferSize,requireFileUploadEncryption} from "../src/native-file-encryption";
import {nativeFileAad} from "../src/field-encryption";
describe("candidate Native file encryption container",()=>{
  it("requires exact opt-in only for encrypted targets",()=>{
    expect(()=>requireFileUploadEncryption(true,"lsf1")).not.toThrow();
    expect(()=>requireFileUploadEncryption(false,undefined)).not.toThrow();
    expect(()=>requireFileUploadEncryption(true,undefined)).toThrow(expect.objectContaining({code:"FILE_ENCRYPTION_REQUIRED",status:422}));
    expect(()=>requireFileUploadEncryption(false,"lsf1")).toThrow(expect.objectContaining({code:"FILE_ENCRYPTION_NOT_ALLOWED",status:422}));
    for(const value of [null,true,{},1,"LSF1"," lsf1","lsf2",""]){
      for(const mode of [true,false]) expect(()=>requireFileUploadEncryption(mode,value)).toThrow(expect.objectContaining({code:"FILE_ENCRYPTION_UNSUPPORTED",status:422}));
    }
  });
  it("uses fixed overhead and preserves original metadata outside the opaque transfer",()=>{
    expect(nativeFileEncryptionMetadata(10,1)).toEqual({format:"lsf1",keyVersion:1,transferSize:46,transferContentType:"application/octet-stream"});
    expect(MAX_ENCRYPTED_FILE_BYTES).toBe(100*1024*1024);
    expect(encryptedFileTransferSize(MAX_ENCRYPTED_FILE_BYTES)).toBe(104857636);
    for(const bad of [0,-1,1.5,MAX_ENCRYPTED_FILE_BYTES+1])expect(()=>encryptedFileTransferSize(bad)).toThrow();
    expect(()=>nativeFileEncryptionMetadata(10,2)).toThrow();
  });
  it("checks container shape; clients authenticate bytes and stable File identity",async()=>{
    const raw=new TextEncoder().encode("synthetic content");
    const space="spc_"+"a".repeat(32), file="fil_"+"b".repeat(32);
    const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
    const nonce=crypto.getRandomValues(new Uint8Array(12));
    const aad=nativeFileAad(space,file,1);
    const ct=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,additionalData:aad},key,raw));
    const bytes=new Uint8Array(raw.length+36);
    bytes.set([0x4c,0x53,0x46,0x31,0,0,0,1]);bytes.set(nonce,8);bytes.set(ct,20);
    expect(validateEncryptedFileBytes(bytes,raw.length,1)).toBe(true);
    expect(validateEncryptedFileBytes(raw,raw.length,1)).toBe(false);
    expect(validateEncryptedFileBytes(bytes,raw.length+1,1)).toBe(false);
    const wrong=bytes.slice();wrong[7]=2;
    expect(validateEncryptedFileBytes(wrong,raw.length,1)).toBe(false);
    expect(new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(8,20),additionalData:aad},key,bytes.slice(20)))).toEqual(raw);
    await expect(crypto.subtle.decrypt({name:"AES-GCM",iv:nonce,additionalData:nativeFileAad(space,"fil_"+"c".repeat(32),1)},key,ct)).rejects.toThrow();
  });
});
