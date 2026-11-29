import {env} from "cloudflare:workers";
import {describe,expect,it,vi} from "vitest";
import {promoteEncryptedFile,FILE_CIPHERTEXT_MIME} from "../src/native-file-encryption";
import {nativeFileAad} from "../src/field-encryption";

const bucket=(env as unknown as {ASSETS:R2Bucket}).ASSETS;
const objectKey=()=> "files/stream_probe/"+crypto.randomUUID();
function fragmented(bytes:Uint8Array, sizes:number[]){
  let cursor=0,index=0;
  return new ReadableStream<Uint8Array>({
    pull(c){
      if(cursor===bytes.length){c.close();return;}
      const end=Math.min(bytes.length,cursor+(sizes[index++%sizes.length]??1));
      c.enqueue(bytes.subarray(cursor,end));cursor=end;
    },
  },{highWaterMark:0});
}
function container(size:number){
  const bytes=new Uint8Array(size+36);
  bytes.set([0x4c,0x53,0x46,0x31,0,0,0,1]);
  return bytes;
}

describe("Native encrypted File streaming promotion",()=>{
  it("promotes the same fragmented R2 snapshot, byte-for-byte, with opaque MIME",async()=>{
    const key=objectKey(),stage=key+"-stage";
    const raw=new TextEncoder().encode("synthetic R2 encrypted bytes");
    const space="spc_"+"a".repeat(32), file="fil_"+"b".repeat(32);
    const dek=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
    const nonce=crypto.getRandomValues(new Uint8Array(12)), aad=nativeFileAad(space,file,1);
    const ct=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,additionalData:aad},dek,raw));
    const bytes=container(raw.length);bytes.set(nonce,8);bytes.set(ct,20);
    try{
      await bucket.put(stage,bytes,{httpMetadata:{contentType:FILE_CIPHERTEXT_MIME}});
      const snapshot=await bucket.get(stage);
      expect(snapshot).not.toBeNull();
      await promoteEncryptedFile(bucket,key,snapshot!.body,raw.length,1);
      const stored=await bucket.get(key);
      expect(stored?.size).toBe(bytes.length);
      expect(stored?.httpMetadata?.contentType).toBe(FILE_CIPHERTEXT_MIME);
      const downloaded=new Uint8Array(await stored!.arrayBuffer());
      expect(downloaded).toEqual(bytes);
      expect(new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:downloaded.slice(8,20),additionalData:aad},dek,downloaded.slice(20)))).toEqual(raw);
      await promoteEncryptedFile(bucket,key,fragmented(bytes,[1,2,3,17,5]),raw.length,1);
      expect(new Uint8Array(await (await bucket.get(key))!.arrayBuffer())).toEqual(bytes);
    }finally{await bucket.delete([key,stage]);}
  });
  it("rejects truncated header, bad magic and wrong key before calling R2 put",async()=>{
    const put=vi.fn(),fake={put} as unknown as R2Bucket;
    const wrong=container(100);wrong[7]=2;
    const bad=container(100);bad[0]=0;
    for(const bytes of [wrong,bad,new Uint8Array(12)]){
      await expect(promoteEncryptedFile(fake,objectKey(),fragmented(bytes,[1,2,3]),100,1)).rejects.toMatchObject({code:"UPLOAD_MISMATCH"});
    }
    expect(put).not.toHaveBeenCalled();
  });
  it("rejects short and overlong bodies after a valid header, with no ready object",async()=>{
    for(const size of [99,101]){
      const key=objectKey();
      try {
        await expect(promoteEncryptedFile(bucket,key,fragmented(container(size),[20,7,11]),100,1)).rejects.toThrow();
        expect(await bucket.head(key)).toBeNull();
      }finally{await bucket.delete(key);}
    }
  });
  it("cancels upstream on R2 write failure instead of buffering the remainder",async()=>{
    const cancel=vi.fn(),bytes=container(100);
    let count=0;
    const body=new ReadableStream<Uint8Array>({pull(c){count++;c.enqueue(count===1?bytes.subarray(0,20):new Uint8Array(1));},cancel},{highWaterMark:0});
    const fake={put:vi.fn(async()=>{throw new Error("synthetic R2 failure");})} as unknown as R2Bucket;
    await expect(promoteEncryptedFile(fake,objectKey(),body,100,1)).rejects.toThrow("synthetic R2 failure");
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(count).toBeLessThan(100);
  });
});
