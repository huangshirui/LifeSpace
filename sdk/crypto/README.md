# LifeSpace Crypto SDK (development candidate)

Headless client library, no UI, network, persistence or automatic unlock timer.
Use `createCryptoSdk({deriveArgon2id})` from `index.mjs`. The required provider
must be a reviewed local Argon2id v19 implementation; no weaker fallback.
The included tests use a clearly marked test-only deterministic KDF, NOT
a production provider. Actual browser provider and benchmarks remain pending.

- `initialize(spaceId,password)` returns only a candidate POST envelope.
- `unlock(spaceId,password,confirmedConfig)` imports a nonextractable DEK.
- `lock(spaceId)`, `lockAll()`, `isUnlocked(spaceId)` manage memory only.
- `changePassword(spaceId,oldPassword,newPassword,config)` returns the PATCH
  body, preserving the DEK. The caller handles server commit and conflicts.
- `encryptText/decryptText({spaceId,modelKey,recordId,fieldKey},value)` use lsenc1.
- `encryptFile/decryptFile({spaceId,fileId},bytes[,originalSize])` use lsf1.
  The caller provides original-size metadata and owns one-shot file buffers.
- `newRecordId()` supplies canonical UUIDv4 record identity before encryption.

Applications supply authorized source-Space config, enforce logical field
constraints, decide when to lock and discard rendered plaintext, and handle
File begin/PUT/complete. Never send password/raw DEK to BFF/Core or log them.
JavaScript cannot guarantee full memory erasure; a locked SDK cannot erase
plaintext already returned to application code. Lock invalidates in-flight
results. Password rewrap cannot revoke a prior key holder.

Run `node --test sdk/crypto/*.test.mjs` on Node >=24. Protocol tests import the
actual Core field codec for interoperability. Not a published package, not
production-ready; real Argon2id provider, Account, devices and activation pending.

## Browser provider candidate

`createBrowserCryptoSdk()` from `browser.mjs` uses one-shot module Workers with the pinned `hash-wasm` 4.12.0 Argon2id v19 implementation. The Worker must be bundled with its dependency and served from the application's same origin; never load crypto code from a runtime CDN. The application build/CSP must explicitly support local WebAssembly and same-origin workers (no `unsafe-eval`). One KDF at a time per provider; `lockAll()` cancels a pending worker. The direct provider exists for interop tests and browser Worker only, not server-side use. Browser/device benchmarks and Account asset integration remain pending. The repository root devDependency is for bundling/testing, not a runtime network dependency.
