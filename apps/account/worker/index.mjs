import {parseConfig} from "../../../sdk/crypto/protocol.mjs";
// LifeSpace Account: same-origin OAuth Consent BFF, no independent data store.
// Access JWT and LifeSpace tokens must never enter browser responses or logs.
const ACCESS_HEADER = "cf-access-jwt-assertion";
const CSRF_COOKIE = "__Host-lifespace-consent";
const CSRF_TTL_SECONDS = 600;
const SCOPES = ["profile:read", "profile:write", "spaces:read", "spaces:write", "spaces:manage"];
const REQUEST = /^oar_[A-Za-z0-9_-]{16,128}$/u;
const DELEGATION_REQUEST = /^arq_[a-f0-9]{32}$/u;
const DELEGATION_ID = /^dlg_[A-Za-z0-9_-]+$/u;
const APPROVAL_MODES = new Set(["once","timed","until_revoked"]);
const APPROVAL_DURATIONS = new Set([60,1440,10080]);
const SPACE = /^spc_[A-Za-z0-9_-]{3,128}$/u;
const AGENT = /^agt_[A-Za-z0-9_-]{3,128}$/u;
const APPLICATION = /^app_[A-Za-z0-9_-]{3,128}$/u;
const JSON_TYPE = "application/json; charset=utf-8";
const ACCOUNT_EXTERNAL = /^\/api\/account\/spaces\/(spc_[A-Za-z0-9_-]{3,128})\/external-connections$/u;
const ACCOUNT_AUTHORIZATION = /^\/api\/account\/authorizations\/(oaz_[A-Za-z0-9_-]{16,128})(?:\/(revoke))?$/u;
const ACCOUNT_SPACE_MEMBER = /^\/api\/account\/spaces\/(spc_[A-Za-z0-9_-]{3,128})\/members\/(usr_[A-Za-z0-9_-]{3,128})\/(role|remove)$/u;
const ACCOUNT_SPACE_INVITES = /^\/api\/account\/spaces\/(spc_[A-Za-z0-9_-]{3,128})\/invites(?:\/(create)|(\/inv_[A-Za-z0-9_-]{3,128})\/(revoke))?$/u;
const ACCOUNT_SPACE_AVATAR = /^\/api\/account\/spaces\/(spc_[A-Za-z0-9_-]{3,128})\/avatar$/u;
const INVITABLE_ROLES = new Set(["admin","editor","viewer"]);
const INVITE_ID = /^inv_[A-Za-z0-9_-]{3,128}$/u;
const INVITE_TOKEN = /^LS-(?:[A-HJ-NP-Z2-9]{4}-){3}[A-HJ-NP-Z2-9]{4}$/u;
function spaceAvatarUrl(value, spaceId, env) {
  if(!safeText(value,2048))return null;
  try{
    const parsed=new URL(value),base=new URL(env.CORE_BASE_URL);
    return parsed.origin===base.origin&&parsed.pathname==="/assets/spaces/"+encodedPath(spaceId)+"/avatar"
      &&!parsed.search&&!parsed.hash?parsed.href:null;
  }catch{return null;}
}
function projectInvite(item,created=false) {
  if(!isObject(item)||!INVITE_ID.test(item.id||"")||!INVITABLE_ROLES.has(item.role)
    ||!["active","expired","exhausted","revoked"].includes(item.status)
    ||!safeText(item.expiresAt,80)||!safeText(item.createdAt,80)
    ||!Number.isInteger(item.maxUses)||item.maxUses<1||item.maxUses>100
    ||!Number.isInteger(item.usedCount)||item.usedCount<0||item.usedCount>item.maxUses
    ||(created?!INVITE_TOKEN.test(item.token||""):!safeText(item.tokenPrefix,16)))return null;
  return {id:item.id,role:item.role,status:item.status,expiresAt:item.expiresAt,
    createdAt:item.createdAt,maxUses:item.maxUses,usedCount:item.usedCount,
    ...(created?{token:item.token}:{tokenPrefix:item.tokenPrefix})};
}
const ACCOUNT_SPACE_SETTINGS = /^\/api\/account\/spaces\/(spc_[A-Za-z0-9_-]{3,128})\/(update|close|leave)$/u;
const ACCOUNT_SPACE_ENCRYPTION = new RegExp("^/api/account/spaces/(spc_[a-f0-9]{32})/encryption(?:/(initialize|rewrap))?$","u");
const ACCOUNT_SPACE_DETAIL = /^\/api\/account\/spaces\/(spc_[A-Za-z0-9_-]{3,128})(?:\/(members))?$/u;
const SPACE_ROLES = new Set(["owner","admin","editor","viewer"]);
const ACCOUNT_MODEL_ACCESS = /^\/api\/account\/spaces\/(spc_[A-Za-z0-9_-]{3,124})\/members\/(usr_[A-Za-z0-9_-]{3,124})\/model-access(?:\/([a-z][a-z0-9_]{1,62}))?$/u;
const CEILING_VALUES = new Set(["none","read","write","manage",null]);
function projectMemberModelAccess(item,spaceId,userId) {
  const validAccess=values=>Array.isArray(values)&&values.length<=3
    &&values.every(value=>["read","write","manage"].includes(value));
  if(!isObject(item)||item.spaceId!==spaceId||item.userId!==userId
    ||(item.role!==null&&!SPACE_ROLES.has(item.role))||!Array.isArray(item.models)||item.models.length>2000
    ||item.models.some(model=>!isObject(model)||!safeText(model.modelKey,63)||!/^[a-z][a-z0-9_]{1,62}$/u.test(model.modelKey)
      ||!safeText(model.displayName,200)||typeof model.available!=="boolean"||!CEILING_VALUES.has(model.ceiling)
      ||!validAccess(model.baseAccess)||!validAccess(model.boundedAccess))) return null;
  return {spaceId,userId,role:item.role,models:item.models.map(model=>({
    modelKey:model.modelKey,displayName:model.displayName,available:model.available,ceiling:model.ceiling,
    baseAccess:model.baseAccess,boundedAccess:model.boundedAccess,
  }))};
}
function memberModelAccessPath(match) {
  return "/api/v1/spaces/"+encodedPath(match[1])+"/members/"+encodedPath(match[2])+"/model-access"
    +(match[3]?"/"+encodedPath(match[3]):"");
}
function validAuthorization(item) {
  return isObject(item) && /^oaz_[A-Za-z0-9_-]{16,128}$/u.test(item.id||"")
    && safeText(item.clientId,1024) && safeText(item.clientName,200)
    && safeText(item.resource,1024) && APPLICATION.test(item.applicationId||"")
    && SPACE.test(item.spaceId||"") && AGENT.test(item.agentId||"")
    && typeof item.allowUserAuthorization==="boolean"
    && Array.isArray(item.scopes) && item.scopes.length<=2
    && item.scopes.every(scope=>["resources:read","resources:write"].includes(scope))
    && ["active","revoked"].includes(item.status) && safeText(item.createdAt,80)
    && (item.revokedAt===null || safeText(item.revokedAt,80));
}
// Explicitly project account-facing fields. An added upstream property must
// never silently become an Account browser response (especially OAuth material).
function authorizationDto(item) {
  return {
    id: item.id, clientId: item.clientId, clientName: item.clientName,
    verifiedVendor: false, resource: item.resource,
    applicationId: item.applicationId, spaceId: item.spaceId, agentId: item.agentId,
    allowUserAuthorization: item.allowUserAuthorization,
    scopes: [...item.scopes], status: item.status,
    createdAt: item.createdAt, revokedAt: item.revokedAt,
  };
}
function avatarFromIdentity(profile, env) {
  if (!safeText(profile?.avatarUrl, 2048)) return null;
  try {
    const parsed = new URL(profile.avatarUrl);
    const base = new URL(env.IDENTITY_BASE_URL);
    return parsed.origin === base.origin
      && parsed.pathname === "/assets/users/" + encodeURIComponent(profile.id) + "/avatar"
      && !parsed.search && !parsed.hash ? parsed.href : null;
  } catch { return null; }
}

function responseJson(payload, status = 200, extra = {}) {
  return new Response(JSON.stringify(payload), {
    status, headers: { "content-type": JSON_TYPE, "cache-control": "no-store",
      "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      "vary": "Cookie, Cf-Access-Jwt-Assertion", ...extra },
  });
}
const fail = (status, code, message) => responseJson({ error: { code, message } }, status);
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
function safeText(value, max = 150) {
  return typeof value === "string" && value.length > 0 && value.length <= max ? value : null;
}
function encodedPath(value) { return encodeURIComponent(value); }
function serviceBinding(env, which) {
  const service = env[which];
  if (service && typeof service.fetch === "function") return service;
  // Production/Staging must use explicit private Service Bindings.
  if (env.ENVIRONMENT !== "local") throw new Error("Account Service Binding missing");
  return { fetch: (request) => fetch(request) };
}
async function service(env, which, path, init = {}) {
  const base = which === "IDENTITY" ? env.IDENTITY_BASE_URL : env.CORE_BASE_URL;
  if (!base || !/^https?:\/\//u.test(base)) throw new Error("Account upstream not configured");
  const url = new URL(path, base.endsWith("/") ? base : base + "/");
  return serviceBinding(env, which).fetch(new Request(url, init));
}
async function data(response) {
  const parsed = await response.json().catch(() => null);
  return isObject(parsed) && isObject(parsed.data) ? parsed.data : null;
}
async function arrayData(response) {
  const parsed = await response.json().catch(() => null);
  return isObject(parsed) && Array.isArray(parsed.data) ? parsed.data : null;
}
function accessAssertion(req) {
  const assertion = req.headers.get(ACCESS_HEADER)?.trim() || "";
  return assertion.length > 40 && assertion.length <= 32768 && assertion.split(".").length === 3 ? assertion : null;
}
async function session(req, env, includeEmail = false) {
  const assertion = accessAssertion(req);
  if (!assertion) return fail(401, "ACCESS_REQUIRED", "请先通过 Cloudflare Access 登录");
  if (!safeText(env.IDENTITY_APPLICATION_CREDENTIAL, 1000)) {
    return fail(503, "ACCOUNT_NOT_CONFIGURED", "Account Application 尚未配置");
  }
  let exchanged;
  try {
    exchanged = await service(env, "IDENTITY", "/internal/v1/access/tokens", {
      method: "POST",
      headers: { authorization: "Bearer " + env.IDENTITY_APPLICATION_CREDENTIAL, "content-type": JSON_TYPE },
      body: JSON.stringify({ accessAssertion: assertion, requestedScopes: SCOPES }),
    });
  } catch {
    return fail(503, "IDENTITY_UNAVAILABLE", "Identity 登录验证不可用");
  }
  if (exchanged.status === 409) return fail(409, "ACCOUNT_LINK_REQUIRED", "该 Access 身份尚未关联 LifeSpace 用户");
  if (!exchanged.ok) return fail(403, "ACCESS_DENIED", "未能验证本次 Account 登录");
  const exchangedData = await data(exchanged);
  const userToken = exchangedData?.accessToken;
  if (!safeText(userToken, 8192)) return fail(502, "IDENTITY_INVALID_RESPONSE", "Identity 未返回有效用户凭据");
  // Both reads are authorized by this request's freshly issued Account token.
  // Profile remains mandatory; a failed optional email read must never make
  // an inactive profile usable or disclose data without profile validation.
  const profileRead = boundedUpstream(env, "IDENTITY", "/api/v1/me", userToken);
  const emailRead = includeEmail ? readLoginEmail(env, userToken) : Promise.resolve(null);
  const [profileResponse, loginEmail] = await Promise.all([profileRead, emailRead]);
  if (!profileResponse) return fail(503, "IDENTITY_UNAVAILABLE", "无法获取 LifeSpace 用户资料");
  const profile = profileResponse.ok ? await data(profileResponse) : null;
  if (!profile || !/^usr_[A-Za-z0-9_-]+$/u.test(profile.id || "")
    || typeof profile.displayName !== "string" || profile.status !== "active") {
    return fail(403, "ACCOUNT_USER_UNAVAILABLE", "LifeSpace 用户不存在或不可用");
  }
  return { token: userToken, user: { id: profile.id, displayName: profile.displayName, avatarUrl: avatarFromIdentity(profile, env) }, loginEmail };
}
const toUrl = (origin, path) => new URL(path, origin).href;
function sameOriginMutation(req, allowMultipart = false) {
  const url = new URL(req.url);
  return req.headers.get("origin") === url.origin
    && req.headers.get("sec-fetch-site") === "same-origin"
    && (allowMultipart
      ? /^multipart\/form-data;\s*boundary=/iu.test(req.headers.get("content-type") || "")
      : /^application\/json(?:\s*;|$)/iu.test(req.headers.get("content-type") || ""));
}
function b64(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}
function decodeB64(value) {
  try {
    const normalized = value.replace(/-/gu, "+").replace(/_/gu, "/");
    const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch { return null; }
}
async function key(env) {
  const secret = env.ACCOUNT_CSRF_SECRET;
  if (typeof secret !== "string" || secret.length < 32) return null;
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function newCsrf(env, userId) {
  const hmac = await key(env);
  if (!hmac) return null;
  const expiry = Math.floor(Date.now() / 1000) + CSRF_TTL_SECONDS;
  const nonce = b64(crypto.getRandomValues(new Uint8Array(24)));
  const base = "v1." + expiry + "." + nonce;
  const signature = await crypto.subtle.sign("HMAC", hmac, new TextEncoder().encode(base + "." + userId));
  return base + "." + b64(new Uint8Array(signature));
}
function cookie(req, name) {
  const field = req.headers.get("cookie") || "";
  for (const component of field.split(";")) {
    const [key, ...values] = component.trim().split("=");
    if (key === name) return values.join("=");
  }
  return "";
}
async function validCsrf(req, env, userId) {
  const header = req.headers.get("x-lifespace-csrf") || "";
  const stored = cookie(req, CSRF_COOKIE);
  if (!header || header.length > 300 || !stored || header !== stored) return false;
  const parts = header.split(".");
  if (parts.length !== 4 || parts[0] !== "v1" || !/^\d{10}$/u.test(parts[1])
    || !/^[A-Za-z0-9_-]{32}$/u.test(parts[2])) return false;
  const expires = Number(parts[1]), now = Math.floor(Date.now() / 1000);
  if (expires <= now || expires > now + CSRF_TTL_SECONDS) return false;
  const hmac = await key(env);
  const signature = decodeB64(parts[3]);
  return !!(hmac && signature && await crypto.subtle.verify(
    "HMAC", hmac, signature, new TextEncoder().encode(parts.slice(0, 3).join(".") + "." + userId),
  ));
}
async function boundedUpstream(env, which, path, token) {
  try { return await service(env, which, path, { headers: { authorization: "Bearer " + token, accept: JSON_TYPE } }); }
  catch { return null; }
}
async function readLoginEmail(env, token) {
  const upstream = await boundedUpstream(env, "IDENTITY", "/api/v1/me/web-login", token);
  if (!upstream?.ok) return { error: upstream?.status === 403 ? 403 : 503 };
  const state = await data(upstream);
  if (!state || !["linked", "pending", "unlinked"].includes(state.status)
    || !(state.email === null || safeText(state.email, 254))
    || typeof state.linked !== "boolean" || !Number.isSafeInteger(state.version)
    || state.version < 0) return { error: 502 };
  return { data: { email: state.email, status: state.status, linked: state.linked, version: state.version } };
}
function parseConfirm(body) {
  if (!isObject(body) || Object.keys(body).some((k) =>
    !["intent", "requestId", "applicationId", "spaceId", "agentId", "allowUserAuthorization"].includes(k))
    || body.intent !== "confirm-oauth-authorization"
    || !REQUEST.test(body.requestId || "") || !APPLICATION.test(body.applicationId || "")
    || !SPACE.test(body.spaceId || "") || !AGENT.test(body.agentId || "")
    || typeof body.allowUserAuthorization !== "boolean") return null;
  return body;
}
function callbackValid(value) {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || (url.protocol === "http:"
      && (url.hostname === "127.0.0.1" || url.hostname === "[::1]")))
      && !url.username && !url.password && url.searchParams.has("code");
  } catch { return false; }
}
function closedEncryptionObject(value,keys){
  return isObject(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
}
async function readEncryptionBody(req){
  const reader=req.body?.getReader();
  if(!reader)throw Error("INVALID_BODY");
  const decoder=new TextDecoder("utf-8",{fatal:true});
  let size=0,text="";
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>4096){await reader.cancel().catch(()=>{});throw Error("BODY_LIMIT");}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  }finally{reader.releaseLock();}
}
async function encryptionResponse(upstream,status,allowNull,expectedRevision){
  if(upstream?.status!==status){
    const code=[400,401,403,404,409,413,415,422].includes(upstream?.status)?upstream.status:503;
    return fail(code,code===409?"ENCRYPTION_CONFLICT":"ENCRYPTION_UNAVAILABLE","无法确认加密配置，请检查权限或刷新后重试");
  }
  try{
    const body=await upstream.json();
    if(!closedEncryptionObject(body,["data"]))throw Error();
    if(allowNull&&body.data===null)return responseJson({data:null});
    const config=parseConfig(body.data);
    if(expectedRevision!==undefined&&config.revision!==expectedRevision)throw Error();
    return responseJson({data:config},status);
  }catch{return fail(502,"CORE_INVALID_RESPONSE","加密配置响应异常，请刷新后检查");}
}
export async function accountFetch(req, env) {
  const url = new URL(req.url);
  const path = url.pathname;
  // The Account Center owns the root; OAuth Consent remains an isolated transaction at /oauth/consent.
  if (path === "/" && req.method === "GET") {
    return Response.redirect(new URL("/center", url), 302);
  }
  if (path === "/delegations" && req.method === "GET") {
    return Response.redirect(new URL("/center#connections/delegations",url),302);
  }
  if (!path.startsWith("/api/")) {
    if (!env.ASSETS?.fetch) return fail(503, "ACCOUNT_ASSETS_MISSING", "Account 页面不可用");
    // Static Assets' default HTML handling already maps extensionless URLs
    // such as /delegation to delegation.html. Rewriting to the .html file here
    // makes ASSETS redirect back to /delegation, creating an infinite loop.
    // Keep the original URL (including the opaque request_id query) intact.
    const asset = await env.ASSETS.fetch(req);
    const headers = new Headers(asset.headers);
    headers.set("referrer-policy", "no-referrer");
    headers.set("x-content-type-options", "nosniff");
    headers.set("content-security-policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data: https://auth-staging.aisr.online https://auth.aisr.online https://core-staging.aisr.online https://core.aisr.online; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    // Only the dedicated same-origin KDF Worker may compile local WASM.
    if (path === "/crypto/argon2-worker.mjs") {
      headers.set("content-security-policy","default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'; object-src 'none'");
      headers.set("cache-control","no-store");
    }
    if (path === "/crypto/browser.mjs") headers.set("cache-control","no-store");
    return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
  }
  if (req.method !== "GET" && req.method !== "POST") return fail(405, "METHOD_NOT_ALLOWED", "不支持此请求方式");
  if (req.method === "POST" && !sameOriginMutation(req, (path === "/api/account/profile/avatar" || ACCOUNT_SPACE_AVATAR.test(path)))) {
    return fail(403, "INVALID_ORIGIN", "请从当前 Account 页面确认授权");
  }
  if (path !== "/api/session" && path !== "/api/oauth/request"
    && path !== "/api/oauth/choices"
    && path !== "/api/oauth/capabilities"
    && path !== "/api/delegation/request"
    && path !== "/api/delegation/approve" && path !== "/api/delegation/deny"
    && path !== "/api/delegations" && path !== "/api/delegations/revoke"
    && path !== "/api/account/spaces" && path !== "/api/account/login-email"
    && !["/api/account/profile","/api/account/profile/avatar",
      "/api/account/login-email/change","/api/account/spaces/create",
      "/api/account/spaces/invite-preview","/api/account/spaces/join"].includes(path)
    && path !== "/api/account/authorizations" && !ACCOUNT_AUTHORIZATION.test(path)
    && !ACCOUNT_SPACE_DETAIL.test(path) && !ACCOUNT_SPACE_ENCRYPTION.test(path) && !ACCOUNT_EXTERNAL.test(path) && !ACCOUNT_MODEL_ACCESS.test(path)
    && !ACCOUNT_SPACE_SETTINGS.test(path) && !ACCOUNT_SPACE_MEMBER.test(path)
    && !ACCOUNT_SPACE_INVITES.test(path) && !ACCOUNT_SPACE_AVATAR.test(path)
    && path !== "/api/oauth/confirm" && path !== "/api/oauth/deny") return fail(404, "NOT_FOUND", "接口不存在");
  const memberModelAccess = ACCOUNT_MODEL_ACCESS.exec(path);
  const spaceSettings = ACCOUNT_SPACE_SETTINGS.exec(path);
  const spaceMember = ACCOUNT_SPACE_MEMBER.exec(path);
  const spaceInvites = ACCOUNT_SPACE_INVITES.exec(path);
  const spaceAvatar = ACCOUNT_SPACE_AVATAR.exec(path);
  const spaceEncryption = ACCOUNT_SPACE_ENCRYPTION.exec(path);
  const mutation = Boolean(spaceEncryption?.[2] || spaceSettings || spaceMember || spaceInvites?.[2] || spaceInvites?.[4] || spaceAvatar || memberModelAccess?.[3]) || ["/api/account/profile","/api/account/profile/avatar",
    "/api/account/login-email/change","/api/account/spaces/create",
    "/api/account/spaces/invite-preview","/api/account/spaces/join"].includes(path);
  if ((path === "/api/oauth/confirm" || path === "/api/oauth/deny"
    || path === "/api/delegation/approve" || path === "/api/delegation/deny"
    || path === "/api/delegations/revoke"
    || ACCOUNT_AUTHORIZATION.exec(path)?.[2] === "revoke" || mutation) !== (req.method === "POST")) {
    return fail(405, "METHOD_NOT_ALLOWED", "不支持此请求方式");
  }
  const includeEmail = path === "/api/session" && url.search === "?include=login-email";
  if (path === "/api/session" && url.search && !includeEmail)
    return fail(400, "INVALID_REQUEST", "账户会话参数无效");
  const linked = await session(req, env, includeEmail);
  if (linked instanceof Response) return linked;
  if (path === "/api/session") {
    const csrfToken = await newCsrf(env, linked.user.id);
    if (!csrfToken) return fail(503, "ACCOUNT_NOT_CONFIGURED", "Account CSRF 安全配置缺失");
    return responseJson({ data: { user: linked.user, csrfToken,
      ...(includeEmail ? { loginEmail: linked.loginEmail?.data ?? null } : {}),
    } }, 200, {
      "set-cookie": CSRF_COOKIE + "=" + csrfToken
        + "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" + CSRF_TTL_SECONDS,
    });
  }
  if (path === "/api/account/login-email") {
    if (url.search) return fail(400, "INVALID_REQUEST", "账号信息不接受额外参数");
    const result = await readLoginEmail(env, linked.token);
    if (result.error) return result.error === 502
      ? fail(502, "IDENTITY_INVALID_RESPONSE", "账号邮箱响应异常")
      : fail(result.error, "ACCOUNT_EMAIL_UNAVAILABLE", "无法读取已声明的登录邮箱");
    return responseJson({ data: result.data });
  }
  if (path === "/api/account/spaces") {
    if (url.search) return fail(400, "INVALID_REQUEST", "空间列表不接受额外参数");
    const upstream = await boundedUpstream(env, "CORE", "/api/v1/me/spaces", linked.token);
    if (!upstream?.ok) return fail(upstream?.status === 403 ? 403 : 503,
      "ACCOUNT_SPACES_UNAVAILABLE", "无法读取当前用户的空间");
    const spaces = await arrayData(upstream);
    if (!spaces || spaces.length > 200 || spaces.some(item => !isObject(item)
      || !SPACE.test(item.id || "") || !safeText(item.name, 160)
      || !safeText(item.timezone, 100) || !SPACE_ROLES.has(item.role))) {
      return fail(502, "CORE_INVALID_RESPONSE", "空间列表格式异常");
    }
    return responseJson({ data: spaces.map(item => ({
      id: item.id, name: item.name, timezone: item.timezone, role: item.role,
    })) });
  }
  if (path === "/api/account/authorizations") {
    const offset = url.searchParams.get("offset") ?? "0";
    if ((url.searchParams.size && (url.searchParams.size!==1 || !url.searchParams.has("offset")))
      || !/^(0|[1-9][0-9]{0,3})$/u.test(offset))
      return fail(400,"INVALID_REQUEST","授权记录页码无效");
    const upstream = await boundedUpstream(env,"IDENTITY",
      "/api/v1/me/oauth/authorizations?offset="+offset,linked.token);
    if(!upstream?.ok)return fail(upstream?.status===403?403:503,
      "AUTHORIZATIONS_UNAVAILABLE","无法读取当前用户的 OAuth 授权记录");
    const result=await data(upstream);
    if(!result || !Array.isArray(result.items) || result.items.length>20
      || result.items.some(item=>!validAuthorization(item))
      || !(result.nextOffset===null || (Number.isInteger(result.nextOffset) && result.nextOffset>=0)))
      return fail(502,"IDENTITY_INVALID_RESPONSE","OAuth 授权列表格式异常");
    return responseJson({data:{items:result.items.map(authorizationDto),nextOffset:result.nextOffset}});
  }
  const ownedAuthorization=ACCOUNT_AUTHORIZATION.exec(path);
  if(ownedAuthorization && !ownedAuthorization[2]) {
    if(url.search)return fail(400,"INVALID_REQUEST","授权详情不接受额外参数");
    const upstream=await boundedUpstream(env,"IDENTITY",
      "/api/v1/me/oauth/authorizations/"+encodedPath(ownedAuthorization[1]),linked.token);
    if(!upstream?.ok)return fail([403,404].includes(upstream?.status)?upstream.status:503,
      "AUTHORIZATION_UNAVAILABLE","授权不存在或不属于当前用户");
    const item=await data(upstream);
    if(!validAuthorization(item) || item.id!==ownedAuthorization[1])
      return fail(502,"IDENTITY_INVALID_RESPONSE","OAuth 授权详情格式异常");
    return responseJson({data:authorizationDto(item)});
  }
  const external = ACCOUNT_EXTERNAL.exec(path);
  if (external) {
    if (url.search) return fail(400,"INVALID_REQUEST","外部数据源列表不接受额外参数");
    const source=await boundedUpstream(env,"CORE",
      "/api/v1/spaces/"+encodedPath(external[1])+"/external-connections",linked.token);
    if(!source?.ok) return fail([403,404].includes(source?.status)?source.status:503,
      "EXTERNAL_CONNECTIONS_UNAVAILABLE","当前用户无法读取这个 Space 的外部数据源");
    const payload=await data(source);
    if(!payload || !Array.isArray(payload.items) || payload.items.length>500
      || payload.items.some(item=>!isObject(item)
        || !/^exs_[A-Za-z0-9_-]{8,128}$/u.test(item.id||"")
        || item.spaceId!==external[1] || !safeText(item.providerKey,100)
        || !safeText(item.displayName,100)
        || !["active","disabled","revoked"].includes(item.status)
        || !["read","write",null].includes(item.access)
        || !safeText(item.createdAt,80))) {
      return fail(502,"CORE_INVALID_RESPONSE","外部数据源列表响应异常");
    }
    return responseJson({data:{items:payload.items.map(item=>({
      id:item.id,spaceId:item.spaceId,providerKey:item.providerKey,
      displayName:item.displayName,status:item.status,access:item.access,
      createdAt:item.createdAt,
    }))}});
  }
  if(memberModelAccess&&!memberModelAccess[3]){
    if(url.search)return fail(400,"INVALID_REQUEST","模型权限不接受额外参数");
    const upstream=await boundedUpstream(env,"CORE",memberModelAccessPath(memberModelAccess),linked.token);
    if(!upstream?.ok)return fail([403,404].includes(upstream?.status)?upstream.status:503,
      "MODEL_ACCESS_UNAVAILABLE","无法读取成员模型权限");
    const projection=projectMemberModelAccess(await data(upstream),memberModelAccess[1],memberModelAccess[2]);
    if(!projection)return fail(502,"CORE_INVALID_RESPONSE","模型权限响应异常");
    return responseJson({data:projection});
  }
  if(spaceInvites&&!spaceInvites[2]&&!spaceInvites[4]){
    if(url.search)return fail(400,"INVALID_REQUEST","邀请列表不接受额外参数");
    const upstream=await boundedUpstream(env,"CORE","/api/v1/spaces/"+encodedPath(spaceInvites[1])+"/invites",linked.token);
    if(!upstream?.ok)return fail([403,404].includes(upstream?.status)?upstream.status:503,"INVITES_UNAVAILABLE","无法读取空间邀请");
    const rows=await arrayData(upstream);
    if(!rows)return fail(502,"CORE_INVALID_RESPONSE","邀请列表响应异常");
    const invites=rows.map(item=>projectInvite(item));
    if(invites.some(item=>!item))return fail(502,"CORE_INVALID_RESPONSE","邀请列表响应异常");
    return responseJson({data:invites});
  }
  if(spaceEncryption&&!spaceEncryption[2]){
    if(url.search)return fail(400,"INVALID_REQUEST","加密配置不接受额外参数");
    const upstream=await boundedUpstream(env,"CORE","/api/v1/spaces/"+encodedPath(spaceEncryption[1])+"/encryption",linked.token);
    return encryptionResponse(upstream,200,true);
  }
  const spaceDetail = ACCOUNT_SPACE_DETAIL.exec(path);
  if (spaceDetail) {
    if (url.search) return fail(400, "INVALID_REQUEST", "空间详情不接受额外参数");
    const spaceId = spaceDetail[1];
    const members = spaceDetail[2] === "members";
    const upstream = await boundedUpstream(env, "CORE",
      "/api/v1/spaces/" + encodedPath(spaceId) + (members ? "/members" : ""), linked.token);
    if (!upstream?.ok) return fail([403, 404].includes(upstream?.status) ? upstream.status : 503,
      "ACCOUNT_SPACE_UNAVAILABLE", "空间不存在或当前用户无权访问");
    if (members) {
      const rows = await arrayData(upstream);
      if (!rows || rows.length > 500 || rows.some(item => !isObject(item)
        || !safeText(item.userId, 150) || !SPACE_ROLES.has(item.role)
        || !safeText(item.displayName, 160) || !Number.isSafeInteger(item.version) || item.version<1)) {
        return fail(502, "CORE_INVALID_RESPONSE", "空间成员列表格式异常");
      }
      return responseJson({ data: rows.map(item => ({
        userId: item.userId, displayName: item.displayName, role: item.role, version:item.version,
      })) });
    }
    const item = await data(upstream);
    if (!item || item.id !== spaceId || !safeText(item.name, 160)
      || !safeText(item.timezone, 100) || !Number.isInteger(item.version)
      || !["owner","admin","editor","viewer","grant"].includes(item.access)) {
      return fail(502, "CORE_INVALID_RESPONSE", "空间详情格式异常");
    }
    return responseJson({ data: {
      id: item.id, name: item.name, timezone: item.timezone,
      version: item.version, access: item.access,
      ...(item.avatarUrl?{avatarUrl:spaceAvatarUrl(item.avatarUrl,spaceId,env)}:{}),
    } });
  }
  if (path === "/api/delegation/request") {
    const requestId = url.searchParams.get("request_id");
    if (url.searchParams.size !== 1 || !DELEGATION_REQUEST.test(requestId || "")) {
      return fail(400, "INVALID_REQUEST", "委托申请编号无效");
    }
    const source = await boundedUpstream(env, "CORE",
      "/api/v1/me/oauth/delegation-requests/" + encodedPath(requestId), linked.token);
    if (!source?.ok) return fail(source?.status === 404 ? 404 : source?.status === 403 ? 403 : 503,
      "DELEGATION_REQUEST_UNAVAILABLE", "委托申请已失效或不属于当前用户");
    const preview = await data(source);
    // Core has already verified the exact operation against current configuration and Model semantics.
    // Validate only its bounded identifier shape; never maintain a second business-operation whitelist.
    const validOperation=value=>typeof value==="string" && value.length<=90 && /^[a-z][a-z0-9_-]*(?::[a-z][a-z0-9_-]*)?$/u.test(value);
    const composite=Array.isArray(preview?.operations);
    const operations=composite?preview.operations:null;
    if (!preview || preview.id !== requestId || !DELEGATION_REQUEST.test(preview.id)
      || !SPACE.test(preview.spaceId || "") || !AGENT.test(preview.agentId || "")
      || !APPLICATION.test(preview.applicationId || "") || !safeText(preview.clientId, 1024)
      || (composite
        ? (preview.modelKey!==undefined || preview.operation!==undefined
          || operations.length<2 || operations.length>64
          || new Set(operations.map(item=>item?.modelKey)).size>8
          || operations.some(item=>!isObject(item)
            || !safeText(item.modelKey,70) || !validOperation(item.operation))
          || new Set(operations.map(item=>item.modelKey+":"+item.operation)).size!==operations.length)
        : (!safeText(preview.modelKey,70) || !validOperation(preview.operation)))
      || !["pending", "approved", "denied", "expired"].includes(preview.status)
      || !safeText(preview.resource, 1024) || !safeText(preview.reason, 300)
      || !safeText(preview.expiresAt, 80)) {
      return fail(502, "CORE_INVALID_RESPONSE", "无法验证委托申请详情");
    }
    const selected=composite?operations:[{modelKey:preview.modelKey,operation:preview.operation}];
    const presentation=preview.presentation;
    let projected;
    // A current, exact Core projection is mandatory; an older Core cannot establish
    // the operation semantics. Deploy Core before Account. Null labels are supported.
    {
      const name=value=>value===null||safeText(value,200);
      if(!isObject(presentation)||presentation.verifiedVendor!==false
        || ![presentation.clientName,presentation.applicationName,presentation.agentName,presentation.spaceName].every(name)
        || !Array.isArray(presentation.operations)||presentation.operations.length!==selected.length
        || presentation.operations.some((item,i)=>!isObject(item)
          || item.modelKey!==selected[i].modelKey||item.operation!==selected[i].operation
          || !["read","write"].includes(item.access)||!name(item.modelName)||!safeText(item.operationName,200)))
        return fail(502,"CORE_INVALID_RESPONSE","无法验证授权展示信息");
      projected={clientName:presentation.clientName,applicationName:presentation.applicationName,
        agentName:presentation.agentName,spaceName:presentation.spaceName,verifiedVendor:false,
        operations:presentation.operations.map(item=>({modelKey:item.modelKey,operation:item.operation,
          access:item.access,modelName:item.modelName,operationName:item.operationName}))};
    }
    return responseJson({ data: {
      id:preview.id, status:preview.status, applicationId:preview.applicationId,
      spaceId:preview.spaceId, agentId:preview.agentId,
      clientId:preview.clientId, resource:preview.resource,
      ...(composite?{operations:operations.map(item=>({
        modelKey:item.modelKey,operation:item.operation,
      }))}:{modelKey:preview.modelKey,operation:preview.operation}),
      reason:preview.reason, expiresAt:preview.expiresAt,
      presentation:projected,
    } });
  }

  if (path === "/api/delegations") {
    const offset = url.searchParams.get("offset") ?? "0";
    if ((url.searchParams.size && (url.searchParams.size!==1 || !url.searchParams.has("offset")))
      || !/^(0|[1-9][0-9]{0,3})$/u.test(offset))
      return fail(400,"INVALID_REQUEST","授权列表页码无效");
    const response=await boundedUpstream(env,"CORE",
      "/api/v1/me/oauth/delegations?offset="+offset,linked.token);
    if (!response?.ok) return fail(503,"DELEGATIONS_UNAVAILABLE","无法读取当前委托授权");
    const page=await data(response);
    if (!page || !Array.isArray(page.items) || page.items.length>50
      || (page.nextOffset!==null && (!Number.isInteger(page.nextOffset) || page.nextOffset<0))
      || page.items.some(item=>!isObject(item) || !DELEGATION_ID.test(item.id||"")
        || !APPLICATION.test(item.applicationId||"") || !SPACE.test(item.spaceId||"")
        || !AGENT.test(item.agentId||"") || !safeText(item.clientId,1024)
        || !safeText(item.resource,1024) || !safeText(item.modelKey,70)
        || !safeText(item.operation,90) || !safeText(item.createdAt,80)
        || !(item.expiresAt===null || safeText(item.expiresAt,80))
        || !APPROVAL_MODES.has(item.mode))) {
      return fail(502,"CORE_INVALID_RESPONSE","委托授权列表格式无效");
    }
    return responseJson({data:{items:page.items,nextOffset:page.nextOffset}});
  }
  if (path === "/api/oauth/request") {
    const requestId = url.searchParams.get("request_id");
    if (!REQUEST.test(requestId || "") || url.searchParams.size !== 1) {
      return fail(400, "INVALID_REQUEST", "OAuth 授权请求无效");
    }
    const source = await boundedUpstream(env, "IDENTITY",
      "/api/v1/me/oauth/requests/" + encodedPath(requestId), linked.token);
    if (!source || !source.ok) return fail(source?.status === 400 ? 409 : 503,
      "OAUTH_REQUEST_UNAVAILABLE", "授权请求已过期或无法读取");
    const preview = await data(source);
    if (!preview || preview.id !== requestId || !isObject(preview.client)
      || !safeText(preview.client.name) || !safeText(preview.client.redirectOrigin, 1024)
      || !safeText(preview.resource, 1024) || !Array.isArray(preview.requestedScopes)
      || !preview.requestedScopes.every((v) => typeof v === "string" && v.length < 120)) {
      return fail(502, "IDENTITY_INVALID_RESPONSE", "授权请求信息异常");
    }
    return responseJson({ data: {
      id: preview.id, client: {
        name: preview.client.name, id: preview.client.id, verifiedVendor: false,
        redirectOrigin: preview.client.redirectOrigin,
      }, resource: preview.resource, requestedScopes: preview.requestedScopes, expiresAt: preview.expiresAt,
    } });
  }
  if (path === "/api/oauth/choices") {
    const requestId=url.searchParams.get("request_id");
    const spaceId=url.searchParams.get("space_id");
    const agentId=url.searchParams.get("agent_id");
    if(url.searchParams.size!==(requestId===null?0:1)+(spaceId===null?0:1)+(agentId===null?0:1)
      ||(requestId!==null&&!REQUEST.test(requestId))
      ||(spaceId===null)!==(agentId===null)
      ||(agentId!==null&&(!requestId||!SPACE.test(spaceId||"")||!AGENT.test(agentId))))
      return fail(400,"INVALID_REQUEST","候选选择参数无效");
    let target="/api/v1/me/oauth/choices";
    if(requestId!==null){
      const pending=await boundedUpstream(env,"IDENTITY","/api/v1/me/oauth/requests/"+encodedPath(requestId),linked.token);
      if(!pending||!pending.ok)return fail(409,"OAUTH_REQUEST_EXPIRED","OAuth 授权请求已过期或不可用");
      const info=await data(pending);
      if(!info||info.id!==requestId||!safeText(info.resource,1024))
        return fail(502,"IDENTITY_INVALID_RESPONSE","授权请求信息异常");
      target+="?"+new URLSearchParams({resource:info.resource,...(spaceId&&agentId?{spaceId,agentId}:{})});
    }
    const upstream = await boundedUpstream(env, "CORE", target, linked.token);
    if (!upstream || !upstream.ok) return fail(upstream?.status === 403 ? 403 : 503,
      "OAUTH_CHOICES_UNAVAILABLE", "无法读取当前可用的应用与 Agent");
    const result = await data(upstream);
    if (!result || !Array.isArray(result.candidates) || result.candidates.length > 100)
      return fail(502, "CORE_INVALID_RESPONSE", "候选授权数据异常");
    const choices = result.candidates.filter((r) => isObject(r)
      && SPACE.test(r.spaceId || "") && APPLICATION.test(r.applicationId || "")
      && AGENT.test(r.agentId || "") && typeof r.spaceName === "string"
      && typeof r.agentName === "string" && typeof r.applicationName === "string"
      && (r.requiresUserAuthorization===undefined||typeof r.requiresUserAuthorization==="boolean"));
    if (choices.length !== result.candidates.length) {
      return fail(502, "CORE_INVALID_RESPONSE", "候选授权数据异常");
    }
    return responseJson({ data: { candidates: choices.map((r) => ({
      spaceId: r.spaceId, spaceName: r.spaceName,
      applicationId: r.applicationId, applicationName: r.applicationName,
      agentId: r.agentId, agentName: r.agentName,
      ...(r.requiresUserAuthorization===true?{requiresUserAuthorization:true}:{}),
    })) } });
  }
  if (path === "/api/oauth/capabilities") {
    const requestId = url.searchParams.get("request_id");
    const appId = url.searchParams.get("application_id");
    const spaceId = url.searchParams.get("space_id");
    const agentId = url.searchParams.get("agent_id");
    if (url.searchParams.size !== 4 || !REQUEST.test(requestId || "")
      || !APPLICATION.test(appId || "") || !SPACE.test(spaceId || "") || !AGENT.test(agentId || "")) {
      return fail(400, "INVALID_REQUEST", "授权能力预览参数无效");
    }
    // Account obtains the immutable pending client scope limit from Identity,
    // never trusting a supplied scope list to render an effective permission.
    const pending = await boundedUpstream(env, "IDENTITY",
      "/api/v1/me/oauth/requests/" + encodedPath(requestId), linked.token);
    if (!pending || !pending.ok) {
      return fail(409, "OAUTH_REQUEST_EXPIRED", "OAuth 授权请求已过期或不可用");
    }
    const requestInfo = await data(pending);
    if (!requestInfo || requestInfo.id !== requestId || !Array.isArray(requestInfo.requestedScopes)
      || !safeText(requestInfo.resource, 1024)
      || requestInfo.requestedScopes.some((scope) => typeof scope !== "string" || scope.length > 128)) {
      return fail(502, "IDENTITY_INVALID_RESPONSE", "OAuth Scope 信息不可用");
    }
    const target = "/api/v1/me/oauth/capabilities?" + new URLSearchParams({
      applicationId: appId, spaceId, agentId, resource: requestInfo.resource,
    });
    const source = await boundedUpstream(env, "CORE", target, linked.token);
    if (!source || !source.ok) return fail(source?.status === 403 ? 403 : 503,
      "CAPABILITY_UNAVAILABLE", "无法读取当前 Agent 授权范围");
    const projection = await data(source);
    if (!projection || projection.kind !== "pre_policy_upper_bound"
      || projection.resourceCapabilityApplied !== true
      || !Array.isArray(projection.models) || projection.models.length > 50
      || projection.models.some((item) => !isObject(item) || !safeText(item.key, 80)
        || !safeText(item.name, 150) || !Array.isArray(item.access)
        || item.access.some((access) => !["read", "write", "manage"].includes(access))
        || !Array.isArray(item.operations) || item.operations.length > 7
        || item.operations.some((op) => !["get", "query", "create", "update", "delete", "file_read", "file_upload", "content_list","content_create","content_update","content_delete","content_file_read","content_file_upload"].includes(op)))) {
      return fail(502, "CORE_INVALID_RESPONSE", "权限投影格式无效");
    }
    const scopes = new Set(requestInfo.requestedScopes);
    return responseJson({ data: {
      kind: "pre_policy_upper_bound",
      resourceCapabilityApplied: true,
      modelPolicyApplied: false,
      nativeModelsOnly: projection.nativeModelsOnly !== false,
      models: projection.models.map((model) => ({
        key: model.key, name: model.name,
        access: model.access.filter((operation) => scopes.has("resources:" + operation)),
        operations: model.operations.filter((operation) =>
          scopes.has(["get", "query", "file_read","content_list","content_file_read"].includes(operation) ? "resources:read" : "resources:write")),
      })).filter((model) => model.operations.length > 0),
      truncated: projection.truncated === true,
      requestedScopes: [...scopes],
    } });
  }
  // All Account mutations are same-origin, owner-session-bound and CSRF-protected.
  // Identity/Core retain the final authorization decision; Account has no admin bypass.
  if (!await validCsrf(req, env, linked.user.id)) {
    return fail(403, "INVALID_CSRF", "账户安全验证已失效，请刷新页面后重试");
  }
  if(spaceEncryption){
    if(url.search)return fail(400,"INVALID_REQUEST","加密配置不接受额外参数");
    const mode=spaceEncryption[2],spaceId=spaceEncryption[1];
    let payload;
    try{
      const input=await readEncryptionBody(req);
      const fields=mode==="initialize"?["intent","confirmSpaceId","envelope"]:["intent","confirmSpaceId","expectedRevision","envelope"];
      if(!closedEncryptionObject(input,fields)||input.confirmSpaceId!==spaceId||input.intent!==mode+"-space-encryption")throw Error();
      if(!closedEncryptionObject(input.envelope,["keyVersion","kdf","wrappedDek"]))throw Error();
      const {revision:_revision,...envelope}=parseConfig({...input.envelope,revision:1});
      if(mode==="rewrap"){
        if(!Number.isInteger(input.expectedRevision)||input.expectedRevision<1||input.expectedRevision>=0xffffffff)throw Error();
        payload={expectedRevision:input.expectedRevision,envelope};
      }else payload=envelope;
    }catch(error){return fail(error?.message==="BODY_LIMIT"?413:422,"INVALID_ENCRYPTION_ENVELOPE","仅接受有效密钥封套和确认信息");}
    let upstream;
    try{upstream=await service(env,"CORE","/api/v1/spaces/"+encodedPath(spaceId)+"/encryption",{
      method:mode==="initialize"?"POST":"PATCH",
      headers:{authorization:"Bearer "+linked.token,"content-type":JSON_TYPE},body:JSON.stringify(payload),
    });}catch{return fail(503,"CORE_UNAVAILABLE","加密配置保存结果暂无法确认，请刷新后检查");}
    return encryptionResponse(upstream,mode==="initialize"?201:200,false,mode==="initialize"?1:payload.expectedRevision+1);
  }
  if(spaceAvatar){
    if(url.search)return fail(400,"INVALID_REQUEST","上传头像不接受额外参数");
    if(Number(req.headers.get("content-length")||"0")>6*1024*1024)return fail(413,"AVATAR_TOO_LARGE","头像文件不能超过 5 MB");
    let form;try{form=await req.formData();}catch{return fail(400,"INVALID_AVATAR","头像文件格式无效");}
    if([...form.keys()].sort().join(",")!=="confirmSpaceId,file,version"||form.get("confirmSpaceId")!==spaceAvatar[1])
      return fail(400,"INVALID_REQUEST","请确认空间与头像");
    const file=form.get("file"),version=Number(form.get("version"));
    if(!(file instanceof File)||file.size<1||file.size>5*1024*1024||!["image/jpeg","image/png","image/webp"].includes(file.type)
      ||!Number.isSafeInteger(version)||version<1)return fail(422,"INVALID_AVATAR","头像仅支持 JPG、PNG、WebP，最大 5 MB；版本须有效");
    const body=new FormData();body.set("file",file,"avatar");body.set("version",String(version));
    let upstream;
    try{upstream=await service(env,"CORE","/api/v1/spaces/"+encodedPath(spaceAvatar[1])+"/avatar",{
      method:"PUT",headers:{authorization:"Bearer "+linked.token},body,
    });}catch{return fail(503,"CORE_UNAVAILABLE","头像更新结果暂无法确认，请刷新");}
    if(upstream.status!==200)return fail([400,403,404,409,413,415,422].includes(upstream.status)?upstream.status:503,
      "SPACE_AVATAR_FAILED","未确认头像已保存，请检查权限或刷新空间版本");
    const result=await data(upstream),avatarUrl=spaceAvatarUrl(result?.avatarUrl,spaceAvatar[1],env);
    if(!avatarUrl||result.version!==version+1)return fail(502,"CORE_INVALID_RESPONSE","头像更新响应异常，请刷新");
    return responseJson({data:{avatarUrl,version:result.version}});
  }
  if (path === "/api/account/profile/avatar") {
    if (url.search) return fail(400,"INVALID_REQUEST","上传头像不接受额外参数");
    const declaredLength = Number(req.headers.get("content-length") || "0");
    if (declaredLength > 6 * 1024 * 1024) return fail(413,"AVATAR_TOO_LARGE","头像文件不能超过 5 MB");
    let form;
    try { form = await req.formData(); }
    catch { return fail(400,"INVALID_AVATAR","头像文件格式无效"); }
    if ([...form.keys()].length !== 1 || !form.has("avatar")) {
      return fail(400,"INVALID_AVATAR","请选择一张头像图片");
    }
    const file=form.get("avatar");
    if (!(file instanceof File) || file.size<1 || file.size>5*1024*1024
      || !["image/jpeg","image/png","image/webp"].includes(file.type)) {
      return fail(422,"INVALID_AVATAR","头像仅支持 JPG、PNG、WebP，最大 5 MB");
    }
    const body=new FormData();body.set("avatar",file,file.name || "avatar");
    let upstream;
    try {upstream=await service(env,"IDENTITY","/api/v1/me/avatar",{
      method:"PUT",headers:{authorization:"Bearer "+linked.token},body,
    });}catch{return fail(503,"IDENTITY_UNAVAILABLE","无法保存头像");}
    if(!upstream.ok)return fail([400,403,413,415].includes(upstream.status)?upstream.status:503,
      "AVATAR_UPDATE_FAILED","无法保存头像，请更换图片后重试");
    const result=await data(upstream);
    const avatarUrl=avatarFromIdentity({id:linked.user.id,avatarUrl:result?.avatarUrl},env);
    if(!avatarUrl)return fail(502,"IDENTITY_INVALID_RESPONSE","头像已提交，但返回地址无效");
    return responseJson({data:{avatarUrl}});
  }
    const raw = await req.text();
  if (raw.length > 2048) return fail(413, "REQUEST_TOO_LARGE", "授权内容过大");
  let input;
  try { input = JSON.parse(raw); } catch { return fail(400, "INVALID_REQUEST", "授权内容无效"); }
  if(spaceMember){
    const [,spaceId,userId,action]=spaceMember;
    const edit=action==="role";
    if(url.search||!isObject(input)||Object.keys(input).sort().join(",")!==(edit?"confirmSpaceId,confirmUserId,intent,role,version":"confirmSpaceId,confirmUserId,intent")
      ||input.intent!==(edit?"change-member-role":"remove-member")||input.confirmSpaceId!==spaceId||input.confirmUserId!==userId
      ||(edit&&(!INVITABLE_ROLES.has(input.role)||!Number.isSafeInteger(input.version)||input.version<1)))
      return fail(400,"INVALID_REQUEST","请确认空间、成员及有效角色");
    let upstream;
    try{upstream=await service(env,"CORE","/api/v1/spaces/"+encodedPath(spaceId)+"/members/"+encodedPath(userId),{
      method:edit?"PATCH":"DELETE",headers:{authorization:"Bearer "+linked.token,...(edit?{"content-type":JSON_TYPE}:{})},
      ...(edit?{body:JSON.stringify({role:input.role,version:input.version})}:{}),
    });}catch{return fail(503,"CORE_UNAVAILABLE","成员操作结果暂无法确认，请刷新");}
    if(upstream.status!==(edit?200:204))return fail([400,403,404,409,422].includes(upstream.status)?upstream.status:503,
      "MEMBER_CHANGE_FAILED","成员操作未确认成功，请检查角色、权限或版本");
    if(!edit)return responseJson({data:{userId,removed:true}});
    const result=await data(upstream);
    if(!result||result.userId!==userId||result.role!==input.role||result.version!==input.version+1)
      return fail(502,"CORE_INVALID_RESPONSE","成员更新响应异常，请刷新");
    return responseJson({data:{userId,role:result.role,version:result.version}});
  }
  if(spaceInvites){
    const spaceId=spaceInvites[1],create=Boolean(spaceInvites[2]),inviteId=spaceInvites[3]?.slice(1);
    if(url.search||!isObject(input)||Object.keys(input).sort().join(",")!==(create?"confirmSpaceId,expiresInMinutes,intent,maxUses,role":"confirmInviteId,confirmSpaceId,intent")
      ||input.confirmSpaceId!==spaceId||input.intent!==(create?"create-space-invite":"revoke-space-invite")
      ||(create?(!INVITABLE_ROLES.has(input.role)||!Number.isInteger(input.expiresInMinutes)||input.expiresInMinutes<1||input.expiresInMinutes>43200
        ||!Number.isInteger(input.maxUses)||input.maxUses<1||input.maxUses>100):input.confirmInviteId!==inviteId))
      return fail(400,"INVALID_REQUEST","请确认邀请目标和参数");
    let upstream;
    try{upstream=await service(env,"CORE","/api/v1/spaces/"+encodedPath(spaceId)+"/invites"+(create?"":"/"+encodedPath(inviteId)+"/revoke"),{
      method:"POST",headers:{authorization:"Bearer "+linked.token,"content-type":JSON_TYPE},
      body:JSON.stringify(create?{role:input.role,expiresInMinutes:input.expiresInMinutes,maxUses:input.maxUses}:{}),
    });}catch{return fail(503,"CORE_UNAVAILABLE","邀请操作结果暂无法确认，请刷新");}
    if(upstream.status!==(create?201:204))return fail([400,403,404,409,422].includes(upstream.status)?upstream.status:503,
      "INVITE_CHANGE_FAILED","邀请操作未确认成功，请检查权限或刷新");
    if(!create)return responseJson({data:{inviteId,revoked:true}});
    const result=projectInvite(await data(upstream),true);
    if(!result||result.role!==input.role||result.maxUses!==input.maxUses||result.status!=="active"||result.usedCount!==0)
      return fail(502,"CORE_INVALID_RESPONSE","邀请创建响应异常，请刷新列表；无法重新读取原邀请码");
    return responseJson({data:result},201);
  }
  if (spaceSettings) {
    const [, spaceId, action] = spaceSettings;
    const expectedKeys = action === "update" ? "confirmSpaceId,intent,name,timezone,version"
      : action === "close" ? "confirmSpaceId,intent,version" : "confirmSpaceId,intent";
    if (url.search || !isObject(input) || Object.keys(input).sort().join(",") !== expectedKeys
      || input.intent !== action + "-space" || input.confirmSpaceId !== spaceId
      || (action !== "leave" && (!Number.isSafeInteger(input.version) || input.version < 1))
      || (action === "update" && (!safeText(input.name,100) || !input.name.trim()
        || !safeText(input.timezone,100) || !input.timezone.trim()))) {
      return fail(400,"INVALID_REQUEST","请确认具体空间及有效的操作参数");
    }
    const target = "/api/v1/spaces/" + encodedPath(spaceId);
    const payload = action === "update"
      ? {name:input.name.trim(),timezone:input.timezone.trim(),version:input.version}
      : action === "close" ? {version:input.version} : {};
    let upstream;
    try {
      upstream = await service(env,"CORE",target + (action === "update" ? "" : "/" + action),{
        method:action === "update" ? "PATCH" : "POST",
        headers:{authorization:"Bearer "+linked.token,"content-type":JSON_TYPE},
        body:JSON.stringify(payload),
      });
    } catch {
      return fail(503,"CORE_UNAVAILABLE","空间操作结果暂时无法确认，请刷新空间列表");
    }
    if (upstream.status !== (action === "update" ? 200 : 204)) {
      return fail([400,403,404,409,422].includes(upstream.status)?upstream.status:503,
        "SPACE_SETTINGS_FAILED",upstream.status===409
          ?"空间状态已变化或当前角色不允许此操作，请刷新后检查"
          :"空间操作未确认成功，请检查当前空间及权限");
    }
    if (action !== "update") return responseJson({data:{spaceId,action}});
    const result = await data(upstream);
    if (!result || result.id !== spaceId || !safeText(result.name,160)
      || !safeText(result.timezone,100) || !Number.isSafeInteger(result.version)
      || result.version !== input.version + 1) {
      return fail(502,"CORE_INVALID_RESPONSE","空间修改结果异常，请刷新后检查");
    }
    return responseJson({data:{id:result.id,name:result.name,timezone:result.timezone,version:result.version}});
  }
  if(memberModelAccess?.[3]){
    if(url.search||!isObject(input)||Object.keys(input).sort().join(",")!=="confirmModelKey,confirmSpaceId,confirmUserId,intent,maxAccess"
      ||input.intent!=="change-member-model-access"||input.confirmSpaceId!==memberModelAccess[1]
      ||input.confirmUserId!==memberModelAccess[2]||input.confirmModelKey!==memberModelAccess[3]
      ||!CEILING_VALUES.has(input.maxAccess))
      return fail(400,"INVALID_REQUEST","请确认具体成员、模型及权限上限");
    let upstream;
    try{upstream=await service(env,"CORE",memberModelAccessPath(memberModelAccess),{
      method:input.maxAccess===null?"DELETE":"PUT",
      headers:{authorization:"Bearer "+linked.token,...(input.maxAccess===null?{}:{"content-type":JSON_TYPE})},
      ...(input.maxAccess===null?{}:{body:JSON.stringify({maxAccess:input.maxAccess})}),
    });}catch{return fail(503,"CORE_UNAVAILABLE","模型权限保存失败");}
    if(upstream.status!==204)return fail([400,403,404,409,422].includes(upstream.status)?upstream.status:503,
      "MODEL_ACCESS_UPDATE_FAILED","权限配置未保存，请检查当前管理权限或模型状态");
    return responseJson({data:{modelKey:memberModelAccess[3],ceiling:input.maxAccess}});
  }
  if (path === "/api/account/profile") {
    if(url.search || !isObject(input) || Object.keys(input).sort().join(",")!=="displayName,intent"
      || input.intent!=="update-profile" || !safeText(input.displayName,50)
      || input.displayName.trim().length<1) return fail(400,"INVALID_REQUEST","请输入有效的姓名");
    let upstream;
    try{upstream=await service(env,"IDENTITY","/api/v1/me",{
      method:"PATCH",headers:{authorization:"Bearer "+linked.token,"content-type":JSON_TYPE},
      body:JSON.stringify({displayName:input.displayName.trim()}),
    });}catch{return fail(503,"IDENTITY_UNAVAILABLE","姓名保存失败");}
    if(!upstream.ok)return fail(upstream.status===403?403:upstream.status===422?422:503,
      "PROFILE_UPDATE_FAILED","无法保存姓名");
    const result=await data(upstream);
    if(!result || result.id!==linked.user.id || !safeText(result.displayName,50))
      return fail(502,"IDENTITY_INVALID_RESPONSE","姓名更新响应异常");
    return responseJson({data:{id:result.id,displayName:result.displayName}});
  }
  if(path==="/api/account/login-email/change") {
    if(url.search || !isObject(input) || Object.keys(input).sort().join(",")!=="email,intent,version"
      || input.intent!=="change-login-email" || !safeText(input.email,254)
      || !Number.isSafeInteger(input.version) || input.version<0)
      return fail(400,"INVALID_REQUEST","邮箱或版本信息无效");
    let upstream;
    try{upstream=await service(env,"IDENTITY","/api/v1/me/web-login",{
      method:"PATCH",headers:{authorization:"Bearer "+linked.token,"content-type":JSON_TYPE},
      body:JSON.stringify({email:input.email.trim().toLowerCase(),version:input.version}),
    });}catch{return fail(503,"IDENTITY_UNAVAILABLE","无法更新登录邮箱");}
    if(!upstream.ok)return fail([400,403,409,422].includes(upstream.status)?upstream.status:503,
      "EMAIL_CHANGE_FAILED",upstream.status===409?"邮箱已变更或被占用，请刷新重试":"邮箱变更失败");
    const state=await data(upstream);
    if(!state || !safeText(state.email,254) || !Number.isSafeInteger(state.version)
      || state.version<0 || !["linked","pending","unlinked"].includes(state.status)
      || typeof state.linked!=="boolean")
      return fail(502,"IDENTITY_INVALID_RESPONSE","邮箱变更响应异常");
    return responseJson({data:{email:state.email,status:state.status,linked:state.linked,version:state.version}});
  }
  if(path==="/api/account/spaces/create") {
    if(url.search || !isObject(input) || input.intent!=="create-space"
      || Object.keys(input).some(k=>!["intent","name","timezone"].includes(k))
      || !safeText(input.name,100) || !input.name.trim()
      || !safeText(input.timezone,100))
      return fail(400,"INVALID_REQUEST","空间名称或时区无效");
    let upstream;
    try{upstream=await service(env,"CORE","/api/v1/spaces",{
      method:"POST",headers:{authorization:"Bearer "+linked.token,"content-type":JSON_TYPE},
      body:JSON.stringify({name:input.name.trim(),timezone:input.timezone,
        ownerDisplayName:linked.user.displayName}),
    });}catch{return fail(503,"CORE_UNAVAILABLE","无法创建空间");}
    if(!upstream.ok)return fail([400,403,409,422].includes(upstream.status)?upstream.status:503,
      "SPACE_CREATE_FAILED","创建空间失败");
    const result=await data(upstream);
    if(!result || !SPACE.test(result.id||"") || !safeText(result.name,100)
      || result.role!=="owner")
      return fail(502,"CORE_INVALID_RESPONSE","新空间响应异常");
    return responseJson({data:{id:result.id,name:result.name,role:"owner"}},201);
  }
  if(path==="/api/account/spaces/invite-preview" || path==="/api/account/spaces/join") {
    const preview=path.endsWith("invite-preview");
    if(url.search || !isObject(input)
      || Object.keys(input).sort().join(",")!=="intent,token"
      || input.intent!==(preview?"preview-space-invite":"join-space")
      || !safeText(input.token,256) || input.token.trim()!==input.token)
      return fail(400,"INVALID_REQUEST","邀请码无效");
    let upstream;
    try{upstream=await service(env,"CORE",preview?
      "/api/v1/space-invites/preview":"/api/v1/space-invites/join",{
      method:"POST",headers:{authorization:"Bearer "+linked.token,"content-type":JSON_TYPE},
      body:JSON.stringify(preview?{token:input.token}:{token:input.token,displayName:linked.user.displayName}),
    });}catch{return fail(503,"CORE_UNAVAILABLE","无法验证或使用邀请码");}
    if(!upstream.ok)return fail([400,403,404,409,410,422].includes(upstream.status)?upstream.status:503,
      "SPACE_INVITE_FAILED","邀请码无效、已过期或当前无法加入");
    const result=await data(upstream);
    if(preview){
      if(!result || !isObject(result.space) || !SPACE.test(result.space.id||"")
        || !safeText(result.space.name,100) || !SPACE_ROLES.has(result.role)
        || typeof result.canJoin!=="boolean")
        return fail(502,"CORE_INVALID_RESPONSE","邀请预览异常");
      return responseJson({data:{space:{id:result.space.id,name:result.space.name},
        role:result.role,canJoin:result.canJoin}});
    }
    if(!result || !SPACE.test(result.spaceId||"") || !SPACE_ROLES.has(result.role))
      return fail(502,"CORE_INVALID_RESPONSE","加入空间响应异常");
    return responseJson({data:{spaceId:result.spaceId,role:result.role}},201);
  }
    if (ownedAuthorization?.[2] === "revoke") {
    if(!isObject(input) || Object.keys(input).length!==2
      || input.intent!=="revoke-oauth-authorization"
      || input.authorizationId!==ownedAuthorization[1])
      return fail(400,"INVALID_REQUEST","撤销 OAuth 授权请求无效");
    let source;
    try {
      source=await service(env,"IDENTITY",
        "/api/v1/me/oauth/authorizations/"+encodedPath(input.authorizationId)+"/revoke",{
          method:"POST",headers:{authorization:"Bearer "+linked.token,"content-type":JSON_TYPE},
          body:"{}",
        });
    } catch {return fail(503,"IDENTITY_UNAVAILABLE","无法撤销 OAuth 授权");}
    if(!source.ok)return fail([403,404,409].includes(source.status)?source.status:503,
      "OAUTH_REVOKE_FAILED","授权已失效、不属于当前用户或已被撤销");
    const result=await data(source);
    if(!result || result.id!==input.authorizationId || result.revoked!==true)
      return fail(502,"IDENTITY_INVALID_RESPONSE","OAuth 撤销结果异常");
    return responseJson({data:{id:result.id,revoked:true}});
  }
  if (path === "/api/delegation/approve" || path === "/api/delegation/deny") {
    const approve = path.endsWith("/approve");
    const fields=Object.keys(input||{});
    if (!isObject(input) || fields.some(k=>!["intent","requestId","mode","durationMinutes"].includes(k))
      || input.intent !== (approve ? "approve-user-delegation" : "deny-user-delegation")
      || !DELEGATION_REQUEST.test(input.requestId || "")
      || (!approve && fields.length!==2)
      || (approve && !(
        (input.mode===undefined && fields.length===2)
        || (input.mode==="once" && fields.length===3)
        || (input.mode==="until_revoked" && fields.length===3)
        || (input.mode==="timed" && fields.length===4 && APPROVAL_DURATIONS.has(input.durationMinutes))
      ))) {
      return fail(400, "INVALID_REQUEST", "委托确认请求无效");
    }
    let decision;
    try {
      decision = await service(env, "CORE",
        "/api/v1/me/oauth/delegation-requests/" + encodedPath(input.requestId)
        + (approve ? "/approve" : "/deny"), {
          method: "POST",
          headers: { authorization: "Bearer " + linked.token, "content-type": JSON_TYPE },
          body: approve ? JSON.stringify(input.mode===undefined ? {} : {
            mode:input.mode,...(input.mode==="timed"?{durationMinutes:input.durationMinutes}:{})
          }) : "{}",
        });
    } catch { return fail(503, "CORE_UNAVAILABLE", "无法完成本次委托确认"); }
    if (!decision.ok) return fail([400, 403, 404, 409, 422].includes(decision.status) ? decision.status : 503,
      "DELEGATION_DECISION_FAILED", "委托申请已失效或当前用户无权确认");
    const result = await data(decision);
    if (!result || result.id !== input.requestId
      || result.status !== (approve ? "approved" : "denied")) {
      return fail(502, "CORE_INVALID_RESPONSE", "委托确认结果无效");
    }
    return responseJson({ data: { requestId: result.id, status: result.status } });
  }

  if (path === "/api/delegations/revoke") {
    if (!isObject(input) || Object.keys(input).length!==2
      || input.intent!=="revoke-user-delegation" || !DELEGATION_ID.test(input.delegationId||""))
      return fail(400,"INVALID_REQUEST","撤销委托请求无效");
    let revoked;
    try {
      revoked=await service(env,"CORE",
        "/api/v1/me/oauth/delegations/"+encodedPath(input.delegationId)+"/revoke",{
          method:"POST",headers:{authorization:"Bearer "+linked.token,"content-type":JSON_TYPE},
          body:"{}",
        });
    } catch { return fail(503,"CORE_UNAVAILABLE","无法撤销委托授权"); }
    if (!revoked.ok) return fail([403,404].includes(revoked.status)?revoked.status:503,
      "DELEGATION_REVOKE_FAILED","委托不存在、已失效或不属于当前用户");
    const result=await data(revoked);
    if (!result || result.id!==input.delegationId || result.revoked!==true)
      return fail(502,"CORE_INVALID_RESPONSE","委托撤销结果无效");
    return responseJson({data:{id:result.id,revoked:true}});
  }
  if (path === "/api/oauth/deny") {
    if (!isObject(input) || Object.keys(input).some(k => !["intent", "requestId"].includes(k))
      || input.intent !== "deny-oauth-authorization" || !REQUEST.test(input.requestId || "")) {
      return fail(400, "INVALID_REQUEST", "拒绝授权请求无效");
    }
    let rejected;
    try {
      rejected = await service(env, "CORE",
        "/api/v1/me/oauth/requests/" + encodedPath(input.requestId) + "/deny", {
          method: "POST",
          headers: { authorization: "Bearer " + linked.token, "content-type": JSON_TYPE },
          body: "{}",
        });
    } catch { return fail(503, "CORE_UNAVAILABLE", "无法完成拒绝授权"); }
    if (!rejected.ok) return fail([400, 403, 409].includes(rejected.status) ? rejected.status : 503,
      "OAUTH_DENIAL_FAILED", "授权请求已过期或不可用");
    const result = await data(rejected);
    let redirect;
    try { redirect = new URL(result?.redirectUrl); } catch { return fail(502, "CORE_INVALID_RESPONSE", "OAuth 拒绝回调异常"); }
    if (!(redirect.protocol === "https:" ||
      (redirect.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname)))
      || redirect.username || redirect.password || redirect.searchParams.get("error") !== "access_denied"
      || redirect.searchParams.has("code") || !redirect.searchParams.get("iss")) {
      return fail(502, "CORE_INVALID_RESPONSE", "OAuth 拒绝回调异常");
    }
    return responseJson({ data: { redirectUrl: redirect.href } });
  }
  const selected = parseConfirm(input);
  if (!selected) return fail(400, "INVALID_REQUEST", "授权选择不完整");
  let approval;
  try {
    approval = await service(env, "CORE",
      "/api/v1/me/oauth/requests/" + encodedPath(selected.requestId) + "/confirm", {
        method: "POST",
        headers: { authorization: "Bearer " + linked.token, "content-type": JSON_TYPE },
        body: JSON.stringify({
          applicationId: selected.applicationId, spaceId: selected.spaceId,
          agentId: selected.agentId, allowUserAuthorization: selected.allowUserAuthorization,
        }),
      });
  } catch {
    return fail(503, "CORE_UNAVAILABLE", "无法完成授权确认");
  }
  if (!approval.ok) return fail([400, 403, 409].includes(approval.status) ? approval.status : 503,
    "OAUTH_CONFIRMATION_FAILED", "授权已失效或你当前没有所选权限");
  const result = await data(approval);
  if (!result || !/^oaz_[A-Za-z0-9_-]+$/u.test(result.authorizationId || "")
    || !callbackValid(result.redirectUrl)) {
    return fail(502, "CORE_INVALID_RESPONSE", "OAuth 回调地址异常");
  }
  return responseJson({ data: { redirectUrl: result.redirectUrl } });
}
export default { fetch: accountFetch };
