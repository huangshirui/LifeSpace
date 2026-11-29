/** Candidate binary format: ASCII LSF1, uint32 big-endian keyVersion,
 * 12-byte nonce, AES-GCM ciphertext with trailing 16-byte tag.
 * No keys or plaintext are processed by Core. */
export const FILE_ENCRYPTION_FORMAT = "lsf1";
export const FILE_CIPHERTEXT_MIME = "application/octet-stream";
export const FILE_HEADER_BYTES = 20;
export const FILE_ENCRYPTION_OVERHEAD = 36;
// Candidate client/Worker bounded-buffer limit; revisit with target benchmarks.
export const MAX_ENCRYPTED_FILE_BYTES = 16 * 1024 * 1024;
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
  if(bytes[0]!==0x4c || bytes[1]!==0x53 || bytes[2]!==0x46 || bytes[3]!==0x31) return false;
  return new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(4,false)===keyVersion;
}
