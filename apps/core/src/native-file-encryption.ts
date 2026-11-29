import { ApiError } from "./http";
/** Candidate binary format: ASCII LSF1, uint32 big-endian keyVersion,
 * 12-byte nonce, AES-GCM ciphertext with trailing 16-byte tag.
 * No keys or plaintext are processed by Core. */
export const FILE_ENCRYPTION_FORMAT = "lsf1";
export const FILE_CIPHERTEXT_MIME = "application/octet-stream";
export const FILE_HEADER_BYTES = 20;
export const FILE_ENCRYPTION_OVERHEAD = 36;
// One platform limit for original Native File bytes, irrespective of encryption.
export const NATIVE_MAX_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_ENCRYPTED_FILE_BYTES = NATIVE_MAX_FILE_BYTES;
export const FILE_KEY_VERSION = 1;

export function encryptedFileTransferSize(originalSize:number):number {
  if (!Number.isInteger(originalSize) || originalSize < 1 || originalSize > MAX_ENCRYPTED_FILE_BYTES) throw new TypeError("Invalid encrypted file size");
  return originalSize + FILE_ENCRYPTION_OVERHEAD;
}

export function nativeFileEncryptionMetadata(originalSize:number, keyVersion:number) {
  if(keyVersion!==FILE_KEY_VERSION) throw new TypeError("Unsupported file key version");
  return {format:FILE_ENCRYPTION_FORMAT,keyVersion,transferSize:encryptedFileTransferSize(originalSize),transferContentType:FILE_CIPHERTEXT_MIME};
}

export function validateEncryptedFileBytes(bytes:Uint8Array, originalSize:number, keyVersion:number):boolean {
  if(keyVersion!==FILE_KEY_VERSION || !Number.isInteger(originalSize) || originalSize<1 || originalSize>MAX_ENCRYPTED_FILE_BYTES
    || bytes.byteLength!==originalSize+FILE_ENCRYPTION_OVERHEAD) return false;
  return validateEncryptedFileHeader(bytes.subarray(0,FILE_HEADER_BYTES),keyVersion);
}

export function validateEncryptedFileHeader(header: Uint8Array, keyVersion: number): boolean {
  return keyVersion===FILE_KEY_VERSION && header.byteLength===FILE_HEADER_BYTES
    && header[0]===0x4c && header[1]===0x53 && header[2]===0x46 && header[3]===0x31
    && new DataView(header.buffer,header.byteOffset,header.byteLength).getUint32(4,false)===keyVersion;
}

function invalidContainer(): ApiError {
  return new ApiError("UPLOAD_MISMATCH", "Invalid encrypted File container", 409);
}

/** Read exactly the header from the same snapshot, then forward every byte with
 * backpressure. Holds only the header and source stream chunks, never the full
 * file. FixedLengthStream supplies the known length required by R2.put.
 * The server checks framing and length only, not the authentication tag.
 */
export async function promoteEncryptedFile(
  bucket: R2Bucket, permanentKey: string, body: ReadableStream<Uint8Array>,
  originalSize: number, keyVersion: number,
): Promise<R2Object | null> {
  const expected = encryptedFileTransferSize(originalSize);
  const reader = body.getReader();
  const header = new Uint8Array(FILE_HEADER_BYTES);
  let offset = 0;
  let total = 0;
  let remainder: Uint8Array | undefined;
  let released = false;
  const release = () => { if (!released) { released = true; reader.releaseLock(); } };
  const cancel = async (reason: unknown) => {
    if (released) return;
    try { await reader.cancel(reason); } catch { /* preserve original failure */ }
    finally { release(); }
  };
  try {
    while (offset < header.length) {
      const result = await reader.read();
      if (result.done) throw invalidContainer();
      const chunk = result.value;
      total += chunk.byteLength;
      if (total > expected) throw invalidContainer();
      const take = Math.min(header.length-offset,chunk.byteLength);
      header.set(chunk.subarray(0,take),offset);
      offset += take;
      if (take < chunk.byteLength) remainder=chunk.subarray(take);
    }
    if (!validateEncryptedFileHeader(header,keyVersion)) throw invalidContainer();
  } catch (error) {
    await cancel(error);
    throw error;
  }
  let sendHeader = true;
  const source = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (sendHeader) { sendHeader=false; controller.enqueue(header); return; }
        if (remainder) { const chunk=remainder; remainder=undefined; controller.enqueue(chunk); return; }
        const result=await reader.read();
        if (result.done) {
          if (total!==expected) throw invalidContainer();
          release(); controller.close(); return;
        }
        total+=result.value.byteLength;
        if(total>expected) throw invalidContainer();
        controller.enqueue(result.value);
      } catch(error) {
        controller.error(error);
        await cancel(error);
      }
    },
    cancel,
  }, {highWaterMark:0});
  const fixed = new FixedLengthStream(expected);
  const abort = new AbortController();
  // Run both sides concurrently; failure on either side cancels the other.
  const forwarding=source.pipeTo(fixed.writable,{signal:abort.signal});
  const writing=Promise.resolve().then(()=>bucket.put(permanentKey,fixed.readable,{httpMetadata:{contentType:FILE_CIPHERTEXT_MIME}}));
  try {
    const [,stored]=await Promise.all([forwarding,writing]);
    return stored;
  } catch(error) {
    abort.abort(error);
    // R2 may reject before consuming the stream; release an unlocked reader.
    if(!fixed.readable.locked) void fixed.readable.cancel(error).catch(()=>undefined);
    await cancel(error);
    throw error;
  }
}


/** Explicit opt-in is per upload, not an Application grant. An old client must
 * never receive a writable staging URL for an encrypted field. */
export function requireFileUploadEncryption(encrypted: boolean, declaration: unknown): void {
  if (encrypted && declaration === undefined) {
    throw new ApiError("FILE_ENCRYPTION_REQUIRED", "This field requires a supported encrypted File upload protocol", 422);
  }
  if (declaration !== undefined && declaration !== FILE_ENCRYPTION_FORMAT) {
    throw new ApiError("FILE_ENCRYPTION_UNSUPPORTED", "Unsupported File encryption protocol", 422);
  }
  if (!encrypted && declaration !== undefined) {
    throw new ApiError("FILE_ENCRYPTION_NOT_ALLOWED", "This field does not support encrypted File uploads", 422);
  }
}
