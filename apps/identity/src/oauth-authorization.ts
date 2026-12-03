import type { Context, Hono } from "hono";
import { verify } from "hono/jwt";
import type { Bindings, Variables } from "./env";
import { configuredOAuthResource, liveOAuthResource } from "./oauth-mcp-resource";
import { cimdClientId, CIMD_MAX_FRESHNESS_MS, fetchClientMetadataResult } from "./oauth-client-metadata";
import {
  loadOAuthClientAdmissionPolicy, mayUseCimd, mayRegisterDcr, callbackAllowed,
  type OAuthClientAdmissionPolicy,
} from "./oauth-client-admission-policy";

type AppEnv = { Bindings: Bindings; Variables: Variables };
type App = Hono<AppEnv>;
type Form = Record<string, string>;
type OAuthClient = { id: string; redirect_uris: string; status: string };
type OAuthRequest = {
  id: string; client_id: string; redirect_uri: string; state: string | null;
  resource: string; scopes: string; code_challenge: string; status: string; expires_at: string;
};
type Authorization = {
  id: string; client_id: string; user_id: string; application_id: string; space_id: string; agent_id: string;
  resource: string; scopes: string; status: string; allow_user_authorization: number;
  userStatus: string; appStatus: string; agentStatus: string; bindingStatus: string; bindingRevoked: string | null;
  clientStatus: string; allowedScopes: string;
  clientName?: string; applicationName?: string; agentName?: string;
};
type CodeRow = { code_hash: string; client_id: string; redirect_uri: string; code_challenge: string; authorization_id: string; expires_at: string; consumed_at: string | null };
type RefreshRow = { authorization_id: string; client_id: string; family_id: string; expires_at: string; consumed_at: string | null; revoked_at: string | null };
const id = (prefix: string) => prefix + "_" + crypto.randomUUID().replaceAll("-", "");
const instant = () => new Date().toISOString();
const secondsFromNow = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
const MAX_LIVE_PENDING_OAUTH_REQUESTS = 1000;

// Bounded opportunistic GC. Keep approved requests and every referenced
// authorization/code/token untouched; only dead, unreferenced attempts can go.
// This runs behind the registration/authorization rate-limit gates.
async function cleanupStaleOAuthAttempts(db: D1Database): Promise<void> {
  await db.prepare(
    "DELETE FROM oauth_authorization_requests WHERE id IN ("
    + "SELECT r.id FROM oauth_authorization_requests r WHERE r.expires_at<? "
    + "AND NOT EXISTS (SELECT 1 FROM oauth_authorizations a WHERE a.request_id=r.id) "
    + "ORDER BY r.expires_at LIMIT 50)"
  ).bind(secondsFromNow(-3600)).run();
}

// An unused anonymous client may be reclaimed after seven days. No Client
// with any request/authorization history is eligible until dead requests are
// safely cleaned above; the DB foreign keys are a final safety boundary.
async function cleanupOrphanOAuthClients(db: D1Database): Promise<void> {
  await db.prepare(
    "DELETE FROM oauth_clients WHERE id IN ("
    + "SELECT c.id FROM oauth_clients c WHERE "
    + "(c.id LIKE 'ocli_%' OR c.id LIKE 'https://%') AND c.status='active' AND c.created_at<? "
    + "AND NOT EXISTS (SELECT 1 FROM oauth_authorization_requests r WHERE r.client_id=c.id) "
    + "AND NOT EXISTS (SELECT 1 FROM oauth_authorizations a WHERE a.client_id=c.id) "
    + "AND NOT EXISTS (SELECT 1 FROM oauth_authorization_codes ac WHERE ac.client_id=c.id) "
    + "AND NOT EXISTS (SELECT 1 FROM oauth_access_tokens at WHERE at.client_id=c.id) "
    + "AND NOT EXISTS (SELECT 1 FROM oauth_refresh_tokens rt WHERE rt.client_id=c.id) "
    + "ORDER BY c.created_at LIMIT 25)"
  ).bind(secondsFromNow(-7 * 86400)).run();
}
const json = (value: string) => {
  try {
    const result: unknown = JSON.parse(value);
    return Array.isArray(result) ? result.filter((item): item is string => typeof item === "string") : [];
  } catch { return []; }
};
const oauthError = (c: Context<AppEnv>, status: 400 | 401 | 403 | 429 | 503, error: string, description: string) =>
  c.json({ error, error_description: description }, status);

// Do not materialize a caller-controlled oversized DCR body before checking
// its byte count. Content-Length is only a quick rejection, not the boundary.
async function boundedRequestText(request: Request, maxBytes: number): Promise<string | null> {
  const advertised = request.headers.get("content-length");
  if (advertised && Number(advertised) > maxBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    await reader.cancel().catch(() => undefined);
    return null;
  }
}
const randomSecret = (prefix: string) => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return prefix + btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
};
async function hash(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function sha256Url(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}
async function equal(left: string, right: string): Promise<boolean> {
  const a = await hash(left), b = await hash(right);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function httpsUrl(value: unknown, allowLoopback = false): string | null {
  if (typeof value !== "string" || value.length > 1024) return null;
  try {
    const url = new URL(value);
    const loopback = allowLoopback && url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !loopback) || url.username || url.password || url.hash || url.hostname.includes("*")) return null;
    return url.href;
  } catch { return null; }
}
function issuer(c: Context<AppEnv>): string | null {
  const url = httpsUrl(c.env.OAUTH_ISSUER);
  return url && new URL(url).pathname === "/" && !new URL(url).search ? new URL(url).origin : null;
}
function allowedResource(c: Context<AppEnv>, value: unknown): string | null {
  return configuredOAuthResource(c.env, value);
}
function scopes(value: unknown): string[] | null {
  if (typeof value !== "string" || value.length > 1000) return null;
  const entries = value.trim() ? value.trim().split(/\s+/) : [];
  if (entries.some((s) => s.length > 100 || !/^[\x21-\x7e]+$/u.test(s)) || new Set(entries).size !== entries.length) return null;
  return entries;
}
function formField(body: Record<string, unknown> | null, key: string): string {
  const item = body?.[key];
  return typeof item === "string" ? item : "";
}
async function form(c: Context<AppEnv>): Promise<Form | null> {
  if (!(c.req.header("content-type") || "").includes("application/x-www-form-urlencoded")) return null;
  const body = await c.req.parseBody<Record<string, string | File>>().catch(() => null);
  if (!body || Object.values(body).some((v) => typeof v !== "string")) return null;
  return body as Form;
}
async function client(db: D1Database, clientId: string): Promise<OAuthClient | null> {
  if (!clientId || clientId.length > 256) return null;
  return db.prepare("SELECT id,redirect_uris,status FROM oauth_clients WHERE id=?").bind(clientId).first<OAuthClient>();
}
// A URL-form Client ID is unverified public metadata, not User/Agent authority.
// Only a previously validated document with unexpired publisher-declared
// HTTP freshness can be reused. The D1 cache crosses Worker isolates; no
// cached entry bypasses the current admission policy or registered callback.
function oauthDiagnostic(c: Context<AppEnv>, phase: "authorize" | "consent", reason: string, details?: {
  upstreamStatus?: number;
}): void {
  console.warn({ message: "LifeSpace OAuth diagnostic", requestId: c.get("requestId"), phase, reason, ...details });
}
type CachedOAuthClient = OAuthClient & {
  cachedRedirects: string | null;
  cachedPolicyRevision: number | null;
  freshUntilMs: number | null;
};
async function cachedCimdClient(db: D1Database, clientId: string): Promise<CachedOAuthClient | null> {
  return db.prepare(
    "SELECT c.id,c.redirect_uris,c.status,m.redirect_uris cachedRedirects," +
    "m.policy_revision cachedPolicyRevision,m.fresh_until_ms freshUntilMs " +
    "FROM oauth_clients c LEFT JOIN oauth_cimd_metadata_cache m ON m.client_id=c.id WHERE c.id=?"
  ).bind(clientId).first<CachedOAuthClient>();
}
async function clientForAuthorization(c: Context<AppEnv>, clientId: string, phase: "authorize" | "consent"): Promise<OAuthClient | null> {
  const reject = (reason: string) => {
    oauthDiagnostic(c, phase, reason);
    return null;
  };
  if (!cimdClientId(clientId)) {
    const registered = await client(c.env.DB, clientId);
    return registered || reject("client_not_registered");
  }
  const policy = await loadOAuthClientAdmissionPolicy(c.env.DB);
  if (!cimdReady(c.env, policy) || !mayUseCimd(policy, clientId)) return reject("cimd_admission_denied");
  const existing = await cachedCimdClient(c.env.DB, clientId);
  if (existing && existing.status !== "active") return reject("client_disabled");
  const now = Date.now();
  if (existing && existing.cachedRedirects === existing.redirect_uris
    && existing.cachedPolicyRevision === policy.revision
    && typeof existing.freshUntilMs === "number" && Number.isSafeInteger(existing.freshUntilMs)
    && existing.freshUntilMs > now && existing.freshUntilMs <= now + CIMD_MAX_FRESHNESS_MS) {
    return existing;
  }
  // A cache miss/expiry must perform the full bounded DNS + strict-public
  // HTTPS validation. The existing limiter guards each actual outbound fetch;
  // a failed fetch never falls back to stale data or retries speculatively.
  const limiter = c.env.OAUTH_DCR_RATE_LIMITER;
  if (!limiter) return reject("cimd_limiter_unavailable");
  try {
    const limit = await limiter.limit({ key: "oauth-cimd-fetch" });
    if (limit.success !== true) return reject("cimd_rate_limited");
  } catch { return reject("cimd_limiter_unavailable"); }
  // The deployment MUST enable global_fetch_strictly_public; the DNS
  // precheck is defense in depth, not connection pinning. Never use a private
  // network binding for untrusted metadata.
  const result = await fetchClientMetadataResult(clientId);
  if (!result.ok) {
    oauthDiagnostic(c, phase, result.reason, { upstreamStatus: result.status });
    return null;
  }
  const redirects = JSON.stringify(result.metadata.redirectUris);
  // Recheck live policy after the network request; a changed revision may
  // not publish or use an entry validated under the previous policy.
  const currentPolicy = await loadOAuthClientAdmissionPolicy(c.env.DB);
  if (!cimdReady(c.env, currentPolicy) || !mayUseCimd(currentPolicy, clientId)
    || currentPolicy.revision !== policy.revision) return reject("cimd_policy_changed");
  if (!existing) {
    // Preserve the atomic global quota and immutable registered callbacks.
    const inserted = await c.env.DB.prepare(
      "INSERT OR IGNORE INTO oauth_clients(id,display_name,redirect_uris,status,created_at) " +
      "SELECT ?,?,?,'active',? WHERE (SELECT count(*) FROM oauth_clients WHERE id LIKE 'https://%') < 1000"
    ).bind(clientId, result.metadata.displayName, redirects, instant()).run();
    if (inserted.meta.changes !== 1) {
      const raced = await client(c.env.DB, clientId);
      if (!raced || raced.status !== "active" || raced.redirect_uris !== redirects) return reject("cimd_registration_conflict_or_quota");
    }
  } else if (existing.redirect_uris !== redirects) {
    await c.env.DB.prepare("DELETE FROM oauth_cimd_metadata_cache WHERE client_id=?").bind(clientId).run();
    return reject("cimd_redirect_drift");
  }
  const registered = await client(c.env.DB, clientId);
  if (!registered || registered.status !== "active" || registered.redirect_uris !== redirects) {
    return reject("cimd_registration_changed");
  }
  if (result.freshUntilMs !== null && result.freshUntilMs > Date.now()) {
    // Cache only a valid 200, bound to the exact current registration and
    // current admission revision. A subsequent disable, callback edit,
    // revision change or expiration invalidates reuse immediately.
    const cached = await c.env.DB.prepare(
      "INSERT INTO oauth_cimd_metadata_cache(client_id,redirect_uris,policy_revision,fresh_until_ms) " +
      "SELECT c.id,c.redirect_uris,p.revision,? FROM oauth_clients c JOIN oauth_client_admission_policy p ON p.id=1 " +
      "WHERE c.id=? AND c.status='active' AND c.redirect_uris=? AND p.cimd_enabled=1 AND p.revision=? " +
      "ON CONFLICT(client_id) DO UPDATE SET redirect_uris=excluded.redirect_uris," +
      "policy_revision=excluded.policy_revision,fresh_until_ms=excluded.fresh_until_ms"
    ).bind(result.freshUntilMs,clientId,redirects,policy.revision).run();
    if (cached.meta.changes !== 1) return reject("cimd_registration_or_policy_changed");
  } else {
    // A newly validated but noncacheable representation does not renew or
    // retain earlier freshness. Never promote an old cache entry on failure.
    await c.env.DB.prepare("DELETE FROM oauth_cimd_metadata_cache WHERE client_id=?").bind(clientId).run();
  }
  return registered;
}

// One Authorization state transition for Account owner revocation, RFC 7009
// refresh-token revocation and Refresh replay protection. Token-only access
// revocation remains separate: revoking one access token MUST NOT disable
// the entire Authorization.
async function revokeOAuthAuthorization(
  db: D1Database, authorizationId: string, ownerUserId?: string,
): Promise<boolean> {
  const timestamp = instant();
  const conditionalOwner = ownerUserId !== undefined;
  const statement = db.prepare(
    "UPDATE oauth_authorizations SET status='revoked',revoked_at=? "
    + "WHERE id=? AND status='active'"
    + (conditionalOwner ? " AND user_id=?" : ""),
  );
  if (ownerUserId !== undefined) {
    return (await statement.bind(timestamp, authorizationId, ownerUserId).run()).meta.changes === 1;
  }
  return (await statement.bind(timestamp, authorizationId).run()).meta.changes === 1;
}

const AUTHORIZATION_COLUMNS = "oa.*,u.status userStatus,a.status appStatus,a.allowed_scopes allowedScopes,ag.status agentStatus,aa.status bindingStatus,aa.revoked_at bindingRevoked,oc.status clientStatus";
const AUTHORIZATION_RELATIONS = "oauth_authorizations oa JOIN users u ON u.id=oa.user_id JOIN applications a ON a.id=oa.application_id JOIN agents ag ON ag.id=oa.agent_id JOIN agent_applications aa ON aa.agent_id=oa.agent_id AND aa.application_id=oa.application_id JOIN oauth_clients oc ON oc.id=oa.client_id";
export async function authorization(db: D1Database, authorizationId: string): Promise<Authorization | null> {
  return db.prepare("SELECT " + AUTHORIZATION_COLUMNS + ",oc.display_name clientName,a.name applicationName,ag.display_name agentName FROM " + AUTHORIZATION_RELATIONS + " WHERE oa.id=?")
    .bind(authorizationId).first<Authorization>();
}

type AccessSnapshot = Authorization & {
  accessClientId: string; accessResource: string; accessScopes: string;
  accessExpiresAt: string; accessRevokedAt: string | null;
};
// One current-state SQL snapshot for all three OAuth access verification
// entrypoints. The Token hash is indexed; no authority cache or extra trust
// in the token/JWT. The same eligibility predicate applies as before.
export async function currentOAuthAccess(db: D1Database, tokenHash: string, resource: string) {
  const snapshot = await db.prepare(
    "SELECT " + AUTHORIZATION_COLUMNS + ",at.client_id accessClientId,at.resource accessResource,"
    + "at.scopes accessScopes,at.expires_at accessExpiresAt,at.revoked_at accessRevokedAt "
    + "FROM " + AUTHORIZATION_RELATIONS
    + " JOIN oauth_access_tokens at ON oa.id=at.authorization_id WHERE at.token_hash=?"
  ).bind(tokenHash).first<AccessSnapshot>();
  if (!eligible(snapshot) || snapshot.accessResource !== resource || snapshot.resource !== snapshot.accessResource
    || snapshot.client_id !== snapshot.accessClientId || snapshot.accessRevokedAt
    || !Number.isFinite(Date.parse(snapshot.accessExpiresAt)) || Date.parse(snapshot.accessExpiresAt) <= Date.now()) return null;
  const { accessClientId, accessResource, accessScopes, accessExpiresAt, accessRevokedAt, ...selected } = snapshot;
  return { selected, row: { client_id: accessClientId, resource: accessResource,
    scopes: accessScopes, expires_at: accessExpiresAt, revoked_at: accessRevokedAt } };
}
export function eligible(a: Authorization | null): a is Authorization {
  return Boolean(a) && a!.status === "active" && a!.userStatus === "active" && a!.appStatus === "active"
    && a!.agentStatus === "active" && a!.bindingStatus === "active" && !a!.bindingRevoked
    && a!.clientStatus === "active" && json(a!.scopes).every((s) => json(a!.allowedScopes).includes(s));
}
async function issueTokens(c: Context<AppEnv>, a: Authorization, familyId: string) {
  const access = randomSecret("lsp_oat_");
  const refresh = randomSecret("lsp_ort_");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO oauth_access_tokens(token_hash,authorization_id,client_id,resource,scopes,expires_at) VALUES(?,?,?,?,?,?)")
      .bind(await hash(access), a.id, a.client_id, a.resource, a.scopes, secondsFromNow(300)),
    c.env.DB.prepare("INSERT INTO oauth_refresh_tokens(token_hash,authorization_id,client_id,family_id,expires_at) VALUES(?,?,?,?,?)")
      .bind(await hash(refresh), a.id, a.client_id, familyId, secondsFromNow(14 * 86400)),
  ]);
  return c.json({
    access_token: access, token_type: "Bearer", expires_in: 300, refresh_token: refresh,
    scope: json(a.scopes).join(" "), resource: a.resource,
  }, 200, { "cache-control": "no-store", pragma: "no-cache" });
}

export async function exchangeInteractiveOAuthToken(c: Context<AppEnv>, body: Form) {
  const grantType = body.grant_type;
  if (grantType !== "authorization_code" && grantType !== "refresh_token") {
    return oauthError(c, 400, "unsupported_grant_type", "Unsupported OAuth grant type");
  }
  const clientId = formField(body, "client_id");
  const currentClient = await client(c.env.DB, clientId);
  if (!currentClient || currentClient.status !== "active") return oauthError(c, 401, "invalid_client", "Unknown or disabled OAuth client");
  if (body.client_secret || c.req.header("authorization")) return oauthError(c, 401, "invalid_client", "This registration is a public PKCE client");

  if (grantType === "authorization_code") {
    const code = formField(body, "code");
    const verifier = formField(body, "code_verifier");
    const redirect = formField(body, "redirect_uri");
    if (!code.startsWith("lsp_oac_") || !/^[A-Za-z0-9._~-]{43,128}$/u.test(verifier)) {
      return oauthError(c, 400, "invalid_grant", "Code or PKCE verifier is invalid");
    }
    const row = await c.env.DB.prepare("SELECT * FROM oauth_authorization_codes WHERE code_hash=?")
      .bind(await hash(code)).first<CodeRow>();
    if (!row || row.client_id !== clientId || row.redirect_uri !== redirect || row.consumed_at
      || Date.parse(row.expires_at) <= Date.now() || await sha256Url(verifier) !== row.code_challenge) {
      return oauthError(c, 400, "invalid_grant", "Invalid, expired or consumed authorization code");
    }
    const a = await authorization(c.env.DB, row.authorization_id);
    if (!eligible(a) || (body.resource && body.resource !== a.resource)) {
      return oauthError(c, 400, "invalid_grant", "Authorization is no longer eligible");
    }
    const consumed = await c.env.DB.prepare("UPDATE oauth_authorization_codes SET consumed_at=? WHERE code_hash=? AND consumed_at IS NULL AND expires_at>?")
      .bind(instant(), row.code_hash, instant()).run();
    if (consumed.meta.changes !== 1) return oauthError(c, 400, "invalid_grant", "Authorization code was already consumed");
    return issueTokens(c, a, id("orf"));
  }

  const refresh = formField(body, "refresh_token");
  if (!refresh.startsWith("lsp_ort_")) return oauthError(c, 400, "invalid_grant", "Refresh token is invalid");
  const refreshHash = await hash(refresh);
  const row = await c.env.DB.prepare("SELECT * FROM oauth_refresh_tokens WHERE token_hash=?").bind(refreshHash).first<RefreshRow>();
  if (!row || row.client_id !== clientId || row.revoked_at || Date.parse(row.expires_at) <= Date.now()) {
    return oauthError(c, 400, "invalid_grant", "Refresh token is invalid or expired");
  }
  if (row.consumed_at) {
    await revokeOAuthAuthorization(c.env.DB, row.authorization_id);
    return oauthError(c, 400, "invalid_grant", "Refresh reuse detected; authorization revoked");
  }
  const a = await authorization(c.env.DB, row.authorization_id);
  if (!eligible(a) || (body.resource && body.resource !== a.resource)) {
    return oauthError(c, 400, "invalid_grant", "Authorization is no longer eligible");
  }
  const consumed = await c.env.DB.prepare("UPDATE oauth_refresh_tokens SET consumed_at=? WHERE token_hash=? AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>?")
    .bind(instant(), refreshHash, instant()).run();
  if (consumed.meta.changes !== 1) {
    await revokeOAuthAuthorization(c.env.DB, row.authorization_id);
    return oauthError(c, 400, "invalid_grant", "Concurrent refresh reuse detected");
  }
  return issueTokens(c, a, row.family_id);
}

// Registration features are advertised only when their safety gates exist.
function dcrReady(env: Bindings, policy: OAuthClientAdmissionPolicy): boolean {
  return policy.dcrEnabled && Boolean(env.OAUTH_DCR_RATE_LIMITER);
}
function cimdReady(env: Bindings, policy: OAuthClientAdmissionPolicy): boolean {
  return policy.cimdEnabled && Boolean(env.OAUTH_DCR_RATE_LIMITER)
    && Boolean(env.OAUTH_AUTHORIZE_RATE_LIMITER);
}
export function registerOAuthAuthorizationServer(app: App) {
  app.get("/.well-known/oauth-authorization-server", async (c) => {
    const base = issuer(c);
    const admission = await loadOAuthClientAdmissionPolicy(c.env.DB);
    if (!base) return oauthError(c, 503, "temporarily_unavailable", "OAuth issuer is not configured");
    return c.json({
      issuer: base, authorization_endpoint: base + "/oauth/authorize", token_endpoint: base + "/oauth/token",
      revocation_endpoint: base + "/oauth/revoke",
      introspection_endpoint: base + "/oauth/introspect",
      ...(cimdReady(c.env, admission) ? { client_id_metadata_document_supported: true } : {}),
      ...(dcrReady(c.env, admission) ? { registration_endpoint: base + "/oauth/register" } : {}),
      // RFC 9207: response redirect issued after Consent carries the exact
      // configured issuer; the issuer is never read from a request Host.
      authorization_response_iss_parameter_supported: true,
      response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token", "client_credentials"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
      code_challenge_methods_supported: ["S256"], scopes_supported: ["resources:read", "resources:write", "resources:manage"],
    }, 200, { "cache-control": "public, max-age=300" });
  });

  app.post("/oauth/register", async (c) => {
    const admission = await loadOAuthClientAdmissionPolicy(c.env.DB);
    if (!dcrReady(c.env, admission) || !issuer(c)) {
      return oauthError(c, 403, "access_denied", "Dynamic client registration is disabled");
    }
    // Regional limiter + atomic global D1 quota: no unlimited anonymous writes.
    if (!c.env.OAUTH_DCR_RATE_LIMITER) {
      return oauthError(c, 503, "temporarily_unavailable", "DCR rate limiter is unavailable");
    }
    try {
      const outcome = await c.env.OAUTH_DCR_RATE_LIMITER.limit({ key: "oauth-dcr-global" });
      if (outcome.success !== true) {
        return oauthError(c, 429, "rate_limited", "Client registration rate limit exceeded");
      }
    } catch {
      return oauthError(c, 503, "temporarily_unavailable", "DCR rate limiter is unavailable");
    }
    if (!/^application\/json(?:\s*;|$)/iu.test(c.req.header("content-type") || "")) {
      return oauthError(c, 400, "invalid_client_metadata", "Application/json is required");
    }
    const raw = await boundedRequestText(c.req.raw, 8192);
    if (raw === null) {
      return oauthError(c, 400, "invalid_client_metadata", "Client metadata is too large or invalid");
    }
    let input: Record<string, unknown> | null = null;
    try { input = JSON.parse(raw) as Record<string, unknown>; } catch { /* invalid */ }
    if (!input || Array.isArray(input) || !Array.isArray(input.redirect_uris)
      || input.redirect_uris.length < 1 || input.redirect_uris.length > 8
      || input.redirect_uris.some((v) => !httpsUrl(v, true))) {
      return oauthError(c, 400, "invalid_redirect_uri", "Exact HTTPS or native loopback redirect URIs are required");
    }
    if (input.token_endpoint_auth_method !== undefined && input.token_endpoint_auth_method !== "none") {
      return oauthError(c, 400, "invalid_client_metadata", "Only public PKCE clients are supported");
    }
    if (input.grant_types !== undefined && JSON.stringify(input.grant_types) !== JSON.stringify(["authorization_code", "refresh_token"])) {
      return oauthError(c, 400, "invalid_client_metadata", "Only Authorization Code and Refresh Token are supported");
    }
    const redirectUris = (input.redirect_uris as string[]).map((u) => httpsUrl(u, true)!);
    if (new Set(redirectUris).size !== redirectUris.length) return oauthError(c, 400, "invalid_redirect_uri", "Duplicate redirects");
    if (!mayRegisterDcr(admission, redirectUris)
      || !redirectUris.every(uri => callbackAllowed(admission, uri))) {
      return oauthError(c, 403, "access_denied", "Client callback URI is not permitted by LifeSpace Console");
    }
    const name = typeof input.client_name === "string" && input.client_name.trim() && input.client_name.length <= 100
      ? input.client_name.trim() : "Unnamed OAuth Client";
    await cleanupStaleOAuthAttempts(c.env.DB);
    await cleanupOrphanOAuthClients(c.env.DB);
    const clientId = id("ocli");
    // Atomic global capacity limit complements the per-colo limiter and prevents
    // unbounded anonymous registrations even across multiple regions.
    const inserted = await c.env.DB.prepare(
      "INSERT INTO oauth_clients(id,display_name,redirect_uris,status,created_at) "
      + "SELECT ?,?,?,'active',? WHERE (SELECT count(*) FROM oauth_clients WHERE id LIKE 'ocli_%') < 1000"
    ).bind(clientId, name, JSON.stringify(redirectUris), instant()).run();
    if (inserted.meta.changes !== 1) {
      return oauthError(c, 429, "rate_limited", "OAuth client registration capacity reached");
    }
    return c.json({
      client_id: clientId, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name,
      redirect_uris: redirectUris, token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
    }, 201, { "cache-control": "no-store" });
  });

  app.get("/oauth/authorize", async (c) => {
    const params = new URL(c.req.url).searchParams;
    const clientId = params.get("client_id") || "";
    const redirect = params.get("redirect_uri");
    const state = params.get("state");
    const challenge = params.get("code_challenge");
    const resource = allowedResource(c, params.get("resource"));
    const parsedScopes = scopes(params.get("scope") || "");
    // Missing client Scope means minimum read, not empty unusable consent.
    // The Client cannot ask for manage/admin or any unsupported OAuth MCP Scope.
    const requested = parsedScopes && parsedScopes.length ? parsedScopes : parsedScopes ? ["resources:read"] : null;
    if (params.get("response_type") !== "code" || !state || state.length < 16 || state.length > 1024
      || params.get("code_challenge_method") !== "S256" || !challenge
      || !/^[A-Za-z0-9_-]{43}$/u.test(challenge) || !resource || requested === null
      || !requested.includes("resources:read")
      || requested.some(scope => scope !== "resources:read" && scope !== "resources:write")) {
      return oauthError(c, 400, "invalid_request", "Code, state, S256 PKCE and approved resource are required");
    }
    // Anonymous authorize requests can otherwise consume Core reads and D1
    // writes without ever reaching the protected Account consent page.
    if (!c.env.OAUTH_AUTHORIZE_RATE_LIMITER) {
      return oauthError(c, 503, "temporarily_unavailable", "OAuth authorization limiter is unavailable");
    }
    try {
      const outcome = await c.env.OAUTH_AUTHORIZE_RATE_LIMITER.limit({ key: "oauth-authorize-global" });
      if (outcome.success !== true) {
        return oauthError(c, 429, "rate_limited", "OAuth authorization rate limit exceeded");
      }
    } catch {
      return oauthError(c, 503, "temporarily_unavailable", "OAuth authorization limiter is unavailable");
    }
    // A syntactically valid resource is not proof of an enabled Core MCP Server.
    if (!await liveOAuthResource(c.env, resource, requested)) {
      return oauthError(c, 400, "invalid_request", "MCP resource is not currently enabled");
    }
    // Only valid OAuth requests may trigger a bounded remote CIMD fetch.
    const registered = await clientForAuthorization(c, clientId, "authorize");
    if (!registered || registered.status !== "active") {
      return oauthError(c, 400, "invalid_client", "Client is not registered or metadata is unavailable");
    }
    const admission = await loadOAuthClientAdmissionPolicy(c.env.DB);
    if (!redirect || !json(registered.redirect_uris).includes(redirect)
      || !callbackAllowed(admission, redirect)) {
      return oauthError(c, 400, "invalid_request", "Redirect URI is not registered");
    }

    const consent = httpsUrl(c.env.OAUTH_CONSENT_URL);
    if (!issuer(c) || !consent) return oauthError(c, 503, "temporarily_unavailable", "OAuth consent service is not configured");
    await cleanupStaleOAuthAttempts(c.env.DB);
    const requestId = id("oar");
    // Atomic global admission quota; per-colo limiter alone is not a global
    // write bound under distributed traffic.
    const inserted = await c.env.DB.prepare(
      "INSERT INTO oauth_authorization_requests"
      + "(id,client_id,redirect_uri,state,resource,scopes,code_challenge,status,expires_at,created_at)"
      + " SELECT ?,?,?,?,?,?,?,'pending',?,? WHERE "
      + "(SELECT count(*) FROM oauth_authorization_requests"
      + " WHERE status='pending' AND expires_at>?)<?"
    ).bind(requestId, clientId, redirect, state, resource, JSON.stringify(requested),
      challenge, secondsFromNow(600), instant(), instant(), MAX_LIVE_PENDING_OAUTH_REQUESTS).run();
    if (inserted.meta.changes !== 1) {
      return oauthError(c, 429, "rate_limited", "OAuth authorization capacity reached");
    }
    const target = new URL(consent);
    target.searchParams.set("request_id", requestId);
    return c.redirect(target.href, 302);
  });

  // Account-only read of unbound/pending consent metadata. This never conveys
  // current Data Grants, user entitlement or successful authorization.
  app.get("/api/v1/me/oauth/requests/:requestId", async (c) => {
    const principal = c.get("principal");
    if (!c.env.OAUTH_ACCOUNT_APPLICATION_ID || principal.clientId !== c.env.OAUTH_ACCOUNT_APPLICATION_ID) {
      return oauthError(c, 403, "access_denied", "Account user session is required");
    }
    const requestId = c.req.param("requestId");
    if (!/^oar_[A-Za-z0-9_-]{16,128}$/u.test(requestId)) {
      return oauthError(c, 400, "invalid_request", "Invalid OAuth authorization request");
    }
    const row = await c.env.DB.prepare(
      "SELECT r.*, cl.display_name clientName, cl.status clientStatus FROM oauth_authorization_requests r JOIN oauth_clients cl ON cl.id=r.client_id WHERE r.id=?",
    ).bind(requestId).first<OAuthRequest & { clientName: string; clientStatus: string }>();
    if (!row || row.clientStatus !== "active" || row.status !== "pending" || Date.parse(row.expires_at) <= Date.now()) {
      return oauthError(c, 400, "invalid_request", "OAuth request is not pending");
    }
    return c.json({ data: {
      id: row.id,
      client: {
        id: row.client_id, name: row.clientName,
        redirectOrigin: new URL(row.redirect_uri).origin,
        verifiedVendor: false,
      },
      resource: row.resource, requestedScopes: json(row.scopes),
      expiresAt: row.expires_at, status: row.status,
    } }, 200, { "cache-control": "no-store" });
  });

  // Owner-only management of each OAuth Authorization. Account is the only
  // trusted interactive client; third-party OAuth clients cannot list/revoke a
  // user's authorizations, and one shared Agent never implies a shared grant.
  const accountOwner = (c: Context<AppEnv>) => {
    const principal = c.get("principal");
    return c.env.OAUTH_ACCOUNT_APPLICATION_ID
      && principal.clientId === c.env.OAUTH_ACCOUNT_APPLICATION_ID
      && principal.scopes.includes("profile:read") ? principal.id : null;
  };
  type UserAuthorization = {
    id:string;client_id:string;clientName:string;resource:string;application_id:string;
    space_id:string;agent_id:string;allow_user_authorization:number;scopes:string;
    status:string;created_at:string;revoked_at:string|null;
  };
  const toOwnerAuthorization = (row: UserAuthorization) => ({
    id:row.id,clientId:row.client_id,clientName:row.clientName,verifiedVendor:false,
    resource:row.resource,applicationId:row.application_id,spaceId:row.space_id,
    agentId:row.agent_id,allowUserAuthorization:row.allow_user_authorization===1,
    scopes:json(row.scopes),status:row.status,createdAt:row.created_at,revokedAt:row.revoked_at,
  });
  const ownerSelection = "SELECT oa.id,oa.client_id,cl.display_name clientName,oa.resource,"
    + "oa.application_id,oa.space_id,oa.agent_id,oa.allow_user_authorization,oa.scopes,"
    + "oa.status,oa.created_at,oa.revoked_at FROM oauth_authorizations oa "
    + "JOIN oauth_clients cl ON cl.id=oa.client_id WHERE oa.user_id=?";
  app.get("/api/v1/me/oauth/authorizations", async (c) => {
    const userId=accountOwner(c);
    if(!userId)return oauthError(c,403,"access_denied","Account user session required");
    const params=new URL(c.req.url).searchParams;
    const offset=params.get("offset")??"0";
    if((params.size && (params.size!==1 || !params.has("offset")))
      || !/^(0|[1-9][0-9]{0,3})$/u.test(offset))
      return oauthError(c,400,"invalid_request","Invalid authorization list offset");
    const rows=await c.env.DB.prepare(ownerSelection
      + " ORDER BY oa.created_at DESC,oa.id DESC LIMIT 21 OFFSET ?")
      .bind(userId,Number(offset)).all<UserAuthorization>();
    const items=rows.results.slice(0,20).map(toOwnerAuthorization);
    return c.json({data:{items,nextOffset:rows.results.length>20?Number(offset)+20:null}},
      200,{"cache-control":"no-store"});
  });
  app.get("/api/v1/me/oauth/authorizations/:authorizationId", async (c) => {
    const userId=accountOwner(c), authorizationId=c.req.param("authorizationId");
    if(!userId)return oauthError(c,403,"access_denied","Account user session required");
    if(!/^oaz_[A-Za-z0-9_-]{16,128}$/u.test(authorizationId))
      return oauthError(c,400,"invalid_request","Invalid authorization identifier");
    const row=await c.env.DB.prepare(ownerSelection+" AND oa.id=?")
      .bind(userId,authorizationId).first<UserAuthorization>();
    if(!row)return c.json({error:{code:"AUTHORIZATION_NOT_FOUND",message:"Authorization not found"}},404);
    return c.json({data:toOwnerAuthorization(row)},200,{"cache-control":"no-store"});
  });
  app.post("/api/v1/me/oauth/authorizations/:authorizationId/revoke", async (c) => {
    const userId=accountOwner(c), authorizationId=c.req.param("authorizationId");
    if(!userId)return oauthError(c,403,"access_denied","Account user session required");
    if(!/^oaz_[A-Za-z0-9_-]{16,128}$/u.test(authorizationId))
      return oauthError(c,400,"invalid_request","Invalid authorization identifier");
    if(!/^application\/json(?:\s*;|$)/iu.test(c.req.header("content-type")||""))
      return oauthError(c,400,"invalid_request","JSON content type required");
    const body=await c.req.json<Record<string,unknown>>().catch(()=>null);
    if(!body || Array.isArray(body) || Object.keys(body).length!==0)
      return oauthError(c,400,"invalid_request","Revocation body must be empty");
    const row=await c.env.DB.prepare("SELECT status FROM oauth_authorizations WHERE id=? AND user_id=?")
      .bind(authorizationId,userId).first<{status:string}>();
    if(!row)return c.json({error:{code:"AUTHORIZATION_NOT_FOUND",message:"Authorization not found"}},404);
    if(row.status!=="active")return c.json({error:{code:"ALREADY_REVOKED",message:"Authorization is not active"}},409);
    if(!await revokeOAuthAuthorization(c.env.DB, authorizationId, userId))
      return c.json({error:{code:"AUTHORIZATION_CHANGED",message:"Authorization changed"}},409);
    // Current-state eligibility rejects outstanding access, refresh and
    // unexchanged authorization-code use; never disable a shared Agent.
    return c.json({data:{id:authorizationId,revoked:true}},200,{"cache-control":"no-store"});
  });

  // Core-only bounded resolution of Agent/Application identities that Core has
  // already selected from a manager's current Space Data Grants.
  app.post("/oauth/core/agent-candidates", async (c) => {
    const provided = c.req.header("x-lifespace-internal-secret") || "";
    if (!c.env.CORE_IDENTITY_SHARED_SECRET || !provided || !await equal(provided, c.env.CORE_IDENTITY_SHARED_SECRET)) {
      return oauthError(c, 401, "invalid_client", "Trusted Core service is required");
    }
    const body = await c.req.json<unknown>().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((k) => k !== "agentIds")) {
      return oauthError(c, 400, "invalid_request", "Bounded Agent IDs are required");
    }
    const agentIds = (body as { agentIds?: unknown }).agentIds;
    if (!Array.isArray(agentIds) || agentIds.length < 1 || agentIds.length > 30
      || agentIds.some((v) => typeof v !== "string" || !/^agt_[A-Za-z0-9_-]{3,128}$/u.test(v))
      || new Set(agentIds).size !== agentIds.length) {
      return oauthError(c, 400, "invalid_request", "Invalid Agent candidate set");
    }
    const placeholders = agentIds.map(() => "?").join(",");
    const result = await c.env.DB.prepare(
      "SELECT ag.id agentId,ag.display_name agentName,ap.id applicationId,ap.name applicationName " +
      "FROM agents ag JOIN agent_applications aa ON aa.agent_id=ag.id " +
      "JOIN applications ap ON ap.id=aa.application_id " +
      "WHERE ag.id IN (" + placeholders + ") AND ag.status='active' " +
      "AND aa.status='active' AND aa.revoked_at IS NULL AND ap.status='active' " +
      "ORDER BY ap.name,ag.display_name LIMIT 60",
    ).bind(...agentIds).all<{ agentId: string; agentName: string; applicationId: string; applicationName: string }>();
    return c.json({ data: result.results }, 200, { "cache-control": "no-store" });
  });

  // Private Core -> Identity boundary. The Account BFF cannot directly approve OAuth.
  // Core must first verify the user's Account session and selected Space/Agent eligibility.
  app.post("/oauth/requests/:requestId/approve", async (c) => {
    const key = c.req.header("x-lifespace-oauth-approver-secret") || "";
    if (!c.env.OAUTH_CORE_APPROVER_SECRET || !key || !await equal(key, c.env.OAUTH_CORE_APPROVER_SECRET)) {
      return oauthError(c, 401, "invalid_client", "Trusted Core authorization is required");
    }
    if (!c.env.OAUTH_ACCOUNT_APPLICATION_ID || !c.env.TOKEN_PUBLIC_KEY) {
      return oauthError(c, 503, "temporarily_unavailable", "OAuth consent proof is not configured");
    }
    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (!body || typeof body.userToken !== "string" || typeof body.applicationId !== "string"
      || typeof body.spaceId !== "string" || !/^spc_[A-Za-z0-9_-]+$/u.test(body.spaceId)
      || typeof body.agentId !== "string" || !/^agt_[A-Za-z0-9_-]+$/u.test(body.agentId)
      || typeof body.allowUserAuthorization !== "boolean") {
      return oauthError(c, 400, "invalid_request", "Trusted consent context is incomplete");
    }
    let claims: Record<string, unknown>;
    try { claims = await verify(body.userToken, c.env.TOKEN_PUBLIC_KEY, "RS256"); }
    catch { return oauthError(c, 401, "invalid_grant", "Account user proof is invalid"); }
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== "lifespace-identity" || !audiences.includes("lifespace-identity")
      || claims.principal_type !== "user" || claims.azp !== c.env.OAUTH_ACCOUNT_APPLICATION_ID
      || typeof claims.sub !== "string") {
      oauthDiagnostic(c, "consent", "account_user_proof_denied");
      return oauthError(c, 403, "access_denied", "Account user proof is not eligible");
    }
    const request = await c.env.DB.prepare("SELECT * FROM oauth_authorization_requests WHERE id=?")
      .bind(c.req.param("requestId")).first<OAuthRequest>();
    if (!request || request.status !== "pending" || Date.parse(request.expires_at) <= Date.now()) {
      oauthDiagnostic(c, "consent", "request_not_pending");
      return oauthError(c, 400, "invalid_request", "Authorization request is missing, expired or completed");
    }
    // Recheck after a pending request is opened; a Server may be disabled
    // before the user confirms Consent.
    if (!await liveOAuthResource(c.env, request.resource, json(request.scopes))) {
      oauthDiagnostic(c, "consent", "mcp_resource_denied");
      return oauthError(c, 403, "access_denied", "MCP resource is no longer available");
    }
    // Revalidate current Client registration and callback at consent. CIMD\n    // may reuse only still-fresh validated public metadata; expired or absent\n    // metadata must be fetched again. No stale fallback.
    const admission = await loadOAuthClientAdmissionPolicy(c.env.DB);
    if (!callbackAllowed(admission, request.redirect_uri)) {
      oauthDiagnostic(c, "consent", "callback_policy_denied");
      return oauthError(c, 403, "access_denied", "Callback is not allowed by current platform policy");
    }
    const currentClient = await clientForAuthorization(c, request.client_id, "consent");
    if (!currentClient || currentClient.status !== "active" || !json(currentClient.redirect_uris).includes(request.redirect_uri)) {
      oauthDiagnostic(c, "consent", "client_not_eligible");
      return oauthError(c, 403, "access_denied", "Client metadata is no longer eligible");
    }
    const user = await c.env.DB.prepare("SELECT status FROM users WHERE id=?").bind(claims.sub).first<{ status: string }>();
    const agent = await c.env.DB.prepare("SELECT a.status agentStatus,aa.status bindingStatus,aa.revoked_at revokedAt,app.status appStatus,app.allowed_scopes allowedScopes FROM agents a JOIN agent_applications aa ON aa.agent_id=a.id JOIN applications app ON app.id=aa.application_id WHERE a.id=? AND app.id=?")
      .bind(body.agentId, body.applicationId).first<{ agentStatus: string; bindingStatus: string; revokedAt: string | null; appStatus: string; allowedScopes: string }>();
    if (user?.status !== "active" || !agent || agent.agentStatus !== "active" || agent.bindingStatus !== "active"
      || agent.revokedAt || agent.appStatus !== "active" || !json(request.scopes).every((s) => json(agent.allowedScopes).includes(s))) {
      oauthDiagnostic(c, "consent", user?.status !== "active" ? "user_inactive" : "agent_application_scope_denied");
      return oauthError(c, 403, "access_denied", "Selected Agent, Application or scope is not eligible");
    }
    const currentIssuer = issuer(c);
    if (!currentIssuer) return oauthError(c, 503, "temporarily_unavailable", "OAuth issuer unavailable");
    const authzId = id("oaz");
    const code = randomSecret("lsp_oac_");
    try {
      await c.env.DB.batch([
        c.env.DB.prepare("INSERT INTO oauth_authorizations(id,request_id,client_id,user_id,application_id,space_id,agent_id,allow_user_authorization,resource,scopes,status,created_at) SELECT ?,?,client_id,?,?,?,?,?,resource,scopes,'active',? FROM oauth_authorization_requests WHERE id=? AND status='pending' AND expires_at>?")
          .bind(authzId, request.id, claims.sub, body.applicationId, body.spaceId, body.agentId, body.allowUserAuthorization ? 1 : 0, instant(), request.id, instant()),
        c.env.DB.prepare("INSERT INTO oauth_authorization_codes(code_hash,authorization_id,client_id,redirect_uri,code_challenge,expires_at) VALUES(?,?,?,?,?,?)")
          .bind(await hash(code), authzId, request.client_id, request.redirect_uri, request.code_challenge, secondsFromNow(300)),
        c.env.DB.prepare("UPDATE oauth_authorization_requests SET status='approved' WHERE id=? AND status='pending'")
          .bind(request.id),
      ]);
    } catch {
      return oauthError(c, 400, "invalid_request", "Authorization request was already completed");
    }
    const redirect = new URL(request.redirect_uri);
    redirect.searchParams.set("code", code);
    if (request.state) redirect.searchParams.set("state", request.state);
    // RFC 9207 issuer identifier protects clients from AS mix-up during
    // the browser callback. Never infer this from the request Host header.
    redirect.searchParams.set("iss", currentIssuer);
    return c.json({ redirect_url: redirect.href, authorization_id: authzId }, 200, { "cache-control": "no-store" });
  });

  // Account's explicit "Decline" must return an RFC 9207 error response to
  // the already validated client redirect without issuing a code/token.
  // Only the private Core consent bridge, carrying a verified Account user
  // proof, can reject a pending request. Anonymous callers cannot cancel it.
  app.post("/oauth/requests/:requestId/deny", async (c) => {
    const key = c.req.header("x-lifespace-oauth-approver-secret") || "";
    if (!c.env.OAUTH_CORE_APPROVER_SECRET || !key || !await equal(key, c.env.OAUTH_CORE_APPROVER_SECRET)) {
      return oauthError(c, 401, "invalid_client", "Trusted Core authorization is required");
    }
    if (!c.env.OAUTH_ACCOUNT_APPLICATION_ID || !c.env.TOKEN_PUBLIC_KEY) {
      return oauthError(c, 503, "temporarily_unavailable", "OAuth consent proof is not configured");
    }
    const body = await c.req.json<{ userToken?: unknown }>().catch(() => null);
    if (!body || typeof body.userToken !== "string") {
      return oauthError(c, 400, "invalid_request", "Account user proof is required");
    }
    let claims: Record<string, unknown>;
    try { claims = await verify(body.userToken, c.env.TOKEN_PUBLIC_KEY, "RS256"); }
    catch { return oauthError(c, 401, "invalid_grant", "Account user proof is invalid"); }
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== "lifespace-identity" || !audiences.includes("lifespace-identity")
      || claims.principal_type !== "user" || claims.azp !== c.env.OAUTH_ACCOUNT_APPLICATION_ID
      || typeof claims.sub !== "string") {
      return oauthError(c, 403, "access_denied", "Account user proof is not eligible");
    }
    const user = await c.env.DB.prepare("SELECT status FROM users WHERE id=?")
      .bind(claims.sub).first<{ status: string }>();
    if (user?.status !== "active") {
      return oauthError(c, 403, "access_denied", "Account user is not active");
    }
    const request = await c.env.DB.prepare(
      "SELECT * FROM oauth_authorization_requests WHERE id=?"
    ).bind(c.req.param("requestId")).first<OAuthRequest>();
    if (!request || request.status !== "pending" || Date.parse(request.expires_at) <= Date.now()) {
      return oauthError(c, 400, "invalid_request", "Authorization request is no longer pending");
    }
    const registered = await client(c.env.DB, request.client_id);
    const admission = await loadOAuthClientAdmissionPolicy(c.env.DB);
    if (!registered || !json(registered.redirect_uris).includes(request.redirect_uri)
      || !callbackAllowed(admission, request.redirect_uri)) {
      return oauthError(c, 403, "access_denied", "Registered callback is not eligible");
    }
    const currentIssuer = issuer(c);
    if (!currentIssuer) return oauthError(c, 503, "temporarily_unavailable", "OAuth issuer unavailable");
    const result = await c.env.DB.prepare(
      "UPDATE oauth_authorization_requests SET status='denied' "
      + "WHERE id=? AND status='pending' AND expires_at>?"
    ).bind(request.id, instant()).run();
    if (result.meta.changes !== 1) {
      return oauthError(c, 400, "invalid_request", "Authorization request was already completed");
    }
    const redirect = new URL(request.redirect_uri);
    redirect.searchParams.set("error", "access_denied");
    if (request.state) redirect.searchParams.set("state", request.state);
    redirect.searchParams.set("iss", currentIssuer);
    return c.json({ redirect_url: redirect.href }, 200, { "cache-control": "no-store" });
  });

  app.post("/oauth/introspect", async (c) => {
    const key = c.req.header("x-lifespace-resource-secret") || "";
    if (!c.env.OAUTH_RESOURCE_SERVER_SECRET || !key || !await equal(key, c.env.OAUTH_RESOURCE_SERVER_SECRET)) {
      return oauthError(c, 401, "invalid_client", "Trusted Resource Server authentication is required");
    }
    const body = await form(c);
    if (!body) return oauthError(c, 400, "invalid_request", "Form encoding is required");
    const token = formField(body, "token");
    const resource = allowedResource(c, formField(body, "resource"));
    if (!token || !resource) return c.json({ active: false });
    const match = await currentOAuthAccess(c.env.DB, await hash(token), resource);
    if (!match) return c.json({ active: false });
    const { selected: a, row } = match;
    return c.json({
      active: true, client_id: a.client_id, authorization_id: a.id, sub: a.user_id,
      application_id: a.application_id, space_id: a.space_id, agent_id: a.agent_id,
      allow_user_authorization: a.allow_user_authorization === 1, resource: a.resource,
      scope: json(row.scopes).join(" "), exp: Math.floor(Date.parse(row.expires_at) / 1000),
    }, 200, { "cache-control": "no-store" });
  });

  app.post("/oauth/revoke", async (c) => {
    const body = await form(c);
    if (!body) return oauthError(c, 400, "invalid_request", "Form encoding is required");
    const clientId = formField(body, "client_id");
    const token = formField(body, "token");
    if (!await client(c.env.DB, clientId)) return oauthError(c, 401, "invalid_client", "Client is not registered");
    if (!token || token.length > 1024) return oauthError(c, 400, "invalid_request", "Token is required");
    const digest = await hash(token);
    await c.env.DB.prepare("UPDATE oauth_access_tokens SET revoked_at=? WHERE token_hash=? AND client_id=? AND revoked_at IS NULL")
      .bind(instant(), digest, clientId).run();
    const refresh = await c.env.DB.prepare("SELECT authorization_id FROM oauth_refresh_tokens WHERE token_hash=? AND client_id=?")
      .bind(digest, clientId).first<{ authorization_id: string }>();
    if (refresh) await revokeOAuthAuthorization(c.env.DB, refresh.authorization_id);
    return c.body(null, 200, { "cache-control": "no-store" });
  });
}
