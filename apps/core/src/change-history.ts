import type { Hono } from "hono";
import type { ActorType, Bindings, PrincipalType, Variables } from "./env";
import { ApiError, success } from "./http";
import { consumeSingleUseRead, requireModelAccess, type ModelAccessDecision } from "./model-authorization";
import { getRuntimeModel } from "./model-registry";
import { getGenericResource, type ChangeGenerationSource } from "./generic-resource";
import { requireModelPolicy } from "./policy";

type AppEnv = { Bindings: Bindings; Variables: Variables };
type App = Hono<AppEnv>;

type ResourceRow = { model_key: string };
type ChangeRow = {
  id: string;
  record_id: string;
  space_id: string;
  model_key: string;
  operation: "create" | "update" | "action" | "delete";
  action_key: string | null;
  version_before: number | null;
  version_after: number;
  principal_type: PrincipalType;
  principal_id: string;
  actor_type: ActorType;
  actor_id: string;
  application_id: string;
  delegation_id: string | null;
  change_set_id: string | null;
  changed_fields_json: string;
  field_changes_json: string | null;
  occurred_at: string;
  generation_source_json?: string | null;
};

type ChangeCursor = {
  v: 1;
  recordId: string;
  versionAfter: number;
  occurredAt: string;
  id: string;
};

function dto(row: ChangeRow) {
  let changedFields: string[] = [];
  try {
    const parsed = JSON.parse(row.changed_fields_json) as unknown;
    if (Array.isArray(parsed) && parsed.every((entry) => typeof entry === "string")) changedFields = parsed;
  } catch {
    changedFields = [];
  }
  return {
    id: row.id,
    recordId: row.record_id,
    spaceId: row.space_id,
    modelKey: row.model_key,
    operation: row.operation,
    actionKey: row.action_key,
    versionBefore: row.version_before,
    versionAfter: row.version_after,
    principal: { type: row.principal_type, id: row.principal_id },
    actor: { type: row.actor_type, id: row.actor_id },
    applicationId: row.application_id,
    delegationId: row.delegation_id,
    changeSetId: row.change_set_id,
    changedFields,
    detailAvailable: row.field_changes_json !== null,
    occurredAt: row.occurred_at,
  };
}

function encodeCursor(cursor: ChangeCursor): string {
  const bytes = new TextEncoder().encode(JSON.stringify(cursor));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function decodeCursor(raw: string, recordId: string): ChangeCursor {
  try {
    const base64 = raw.replaceAll("-", "+").replaceAll("_", "/");
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const value = JSON.parse(new TextDecoder().decode(bytes)) as Partial<ChangeCursor>;
    if (
      value.v !== 1
      || value.recordId !== recordId
      || !Number.isInteger(value.versionAfter)
      || Number(value.versionAfter) < 1
      || typeof value.occurredAt !== "string"
      || typeof value.id !== "string"
    ) throw new Error("invalid cursor");
    return value as ChangeCursor;
  } catch {
    throw new ApiError("INVALID_QUERY", "cursor is invalid", 400);
  }
}

function one(params: URLSearchParams, key: string): string | undefined {
  const values = params.getAll(key);
  if (values.length > 1) throw new ApiError("INVALID_QUERY", `${key} may be supplied only once`, 400);
  return values[0] ?? undefined;
}

function parseLimit(params: URLSearchParams): number {
  const raw = one(params, "limit");
  if (raw === undefined) return 50;
  if (!/^\d+$/u.test(raw) || Number(raw) < 1 || Number(raw) > 100) {
    throw new ApiError("INVALID_QUERY", "limit must be an integer between 1 and 100", 400);
  }
  return Number(raw);
}

function parseRecordId(params: URLSearchParams): string {
  const recordId = one(params, "recordId");
  if (!recordId || !/^rec_[A-Za-z0-9_-]+$/u.test(recordId) || recordId.length > 200) {
    throw new ApiError("INVALID_QUERY", "recordId must be a valid rec_* identifier", 400);
  }
  return recordId;
}

function validateQuery(params: URLSearchParams): void {
  const allowed = new Set(["recordId", "cursor", "limit"]);
  for (const key of params.keys()) {
    if (!allowed.has(key)) throw new ApiError("INVALID_QUERY", `Unsupported Change History query parameter: ${key}`, 400);
  }
}

const CHANGE_FIELDS = `
    id,record_id,space_id,model_key,operation,action_key,version_before,version_after,
    principal_type,principal_id,actor_type,actor_id,application_id,delegation_id,change_set_id,
    changed_fields_json,field_changes_json,occurred_at`;
const CHANGE_SELECT = `SELECT ${CHANGE_FIELDS} FROM resource_changes`;

async function authorizeRecord(
  appEnv: Bindings,
  principal: Variables["principal"],
  spaceId: string,
  recordId: string,
  delegationId?: string | null,
): Promise<ModelAccessDecision> {
  const resource = await appEnv.DB.prepare(`SELECT model_key FROM resource_records
    WHERE id=? AND space_id=? LIMIT 1`).bind(recordId, spaceId).first<ResourceRow>();
  if (!resource) throw new ApiError("RESOURCE_NOT_FOUND", "Resource not found", 404);
  const model = await getRuntimeModel(appEnv, resource.model_key);
  if (!model) throw new ApiError("MODEL_NOT_FOUND", "Published model not found", 404);
  return requireModelAccess(appEnv, principal, spaceId, model, "read", { delegationId, recordId });
}

async function authorizeChange(
  appEnv: Bindings,
  principal: Variables["principal"],
  spaceId: string,
  changeId: string,
  delegationId?: string | null,
): Promise<{ row: ChangeRow; access: ModelAccessDecision }> {
  if (!/^chg_[A-Za-z0-9_-]+$/u.test(changeId) || changeId.length > 200) {
    throw new ApiError("INVALID_REQUEST", "changeId must be a valid chg_* identifier", 400);
  }
  const row = await appEnv.DB.prepare(`SELECT ${CHANGE_FIELDS},generation_source_json FROM resource_changes WHERE id=? AND space_id=? LIMIT 1`)
    .bind(changeId, spaceId)
    .first<ChangeRow>();
  if (!row) throw new ApiError("CHANGE_NOT_FOUND", "Change not found", 404);
  const model = await getRuntimeModel(appEnv, row.model_key);
  if (!model) throw new ApiError("MODEL_NOT_FOUND", "Published model not found", 404);
  const access = await requireModelAccess(
    appEnv,
    principal,
    spaceId,
    model,
    "read",
    { delegationId, recordId: row.record_id },
  );
  return { row, access };
}

async function authorizedGenerationSource(
  env: Bindings, principal: Variables["principal"], row: ChangeRow, target: ModelAccessDecision,
  delegationId?: string,
): Promise<ChangeGenerationSource | undefined> {
  if (!row.generation_source_json) return;
  const source = JSON.parse(row.generation_source_json) as ChangeGenerationSource;
  const model = await getRuntimeModel(env, source.sourceModelKey);
  if (!model) return;
  try {
    const access = await requireModelAccess(env, principal, row.space_id, model, "read", {
      delegationId, recordId: source.sourceRecordId,
    });
    // This response consumes the target read ticket once. Do not disclose
    // source evidence that would require consuming a second independent ticket.
    if (access.authority.singleUseDelegationIds.some(id => !target.authority.singleUseDelegationIds.includes(id))) return;
    const record = await getGenericResource(env, row.space_id, model, source.sourceRecordId);
    if (!record) return;
    await requireModelPolicy(env, access.principal, row.space_id, model, "read", record, undefined, access.policyIdentity);
    return source;
  } catch (error) {
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) return;
    throw error;
  }
}

function detailDto(row: ChangeRow) {
  const base = dto(row);
  if (row.field_changes_json === null) {
    return { ...base, fieldChanges: null };
  }
  try {
    const parsed = JSON.parse(row.field_changes_json) as unknown;
    if (!Array.isArray(parsed)) throw new Error("field changes are not an array");
    return { ...base, fieldChanges: parsed };
  } catch {
    throw new ApiError("CHANGE_EVIDENCE_CORRUPT", `Stored exact Change detail is invalid for ${row.id}`, 500);
  }
}

async function listPage(
  env: Bindings,
  spaceId: string,
  recordId: string,
  limit: number,
  cursor: ChangeCursor | null,
) {
  const statement = cursor
    ? env.DB.prepare(`${CHANGE_SELECT}
        WHERE record_id=? AND space_id=? AND (
          version_after < ?
          OR (version_after = ? AND occurred_at < ?)
          OR (version_after = ? AND occurred_at = ? AND id < ?)
        )
        ORDER BY version_after DESC,occurred_at DESC,id DESC
        LIMIT ?`).bind(
        recordId,
        spaceId,
        cursor.versionAfter,
        cursor.versionAfter,
        cursor.occurredAt,
        cursor.versionAfter,
        cursor.occurredAt,
        cursor.id,
        limit + 1,
      )
    : env.DB.prepare(`${CHANGE_SELECT}
        WHERE record_id=? AND space_id=?
        ORDER BY version_after DESC,occurred_at DESC,id DESC
        LIMIT ?`).bind(recordId, spaceId, limit + 1);

  const rows = await statement.all<ChangeRow>();
  const pageRows = rows.results.slice(0, limit);
  const hasMore = rows.results.length > limit;
  const last = pageRows.at(-1);
  return {
    items: pageRows.map(dto),
    nextCursor: hasMore && last
      ? encodeCursor({
        v: 1,
        recordId,
        versionAfter: last.version_after,
        occurredAt: last.occurred_at,
        id: last.id,
      })
      : null,
  };
}

async function listLegacy(env: Bindings, spaceId: string, recordId: string) {
  const rows = await env.DB.prepare(`${CHANGE_SELECT}
      WHERE record_id=? AND space_id=?
      ORDER BY version_after DESC,occurred_at DESC,id DESC
      LIMIT 100`).bind(recordId, spaceId).all<ChangeRow>();
  return { items: rows.results.map(dto) };
}

export function registerChangeHistoryRoutes(app: App): void {
  app.get("/api/v1/spaces/:spaceId/changes", async (context) => {
    const spaceId = context.req.param("spaceId");
    const params = new URL(context.req.url).searchParams;
    validateQuery(params);
    const recordId = parseRecordId(params);
    const limit = parseLimit(params);
    const rawCursor = one(params, "cursor");
    const cursor = rawCursor ? decodeCursor(rawCursor, recordId) : null;

    const access = await authorizeRecord(
      context.env,
      context.get("principal"),
      spaceId,
      recordId,
      context.req.header("x-lifespace-delegation-id"),
    );
    const page = await listPage(context.env, spaceId, recordId, limit, cursor);
    await consumeSingleUseRead(context.env, access);
    return context.json(success(page));
  });

  app.get("/api/v1/spaces/:spaceId/changes/by-id/:changeId", async (context) => {
    const spaceId = context.req.param("spaceId");
    const { row, access } = await authorizeChange(
      context.env,
      context.get("principal"),
      spaceId,
      context.req.param("changeId"),
      context.req.header("x-lifespace-delegation-id"),
    );
    const detail = detailDto(row);
    const generationSource = await authorizedGenerationSource(context.env, context.get("principal"), row, access,
      context.req.header("x-lifespace-delegation-id"));
    await consumeSingleUseRead(context.env, access);
    return context.json(success({ ...detail, ...(generationSource ? { generationSource } : {}) }));
  });

  // Kernel 0.29 compatibility alias. The canonical Change History resource is the
  // paginated collection route above; this legacy shape intentionally preserves
  // the historical first-100 response so already-pinned consumers are not broken.
  app.get("/api/v1/spaces/:spaceId/changes/:recordId", async (context) => {
    const spaceId = context.req.param("spaceId");
    const recordId = context.req.param("recordId");
    const access = await authorizeRecord(
      context.env,
      context.get("principal"),
      spaceId,
      recordId,
      context.req.header("x-lifespace-delegation-id"),
    );
    const legacy = await listLegacy(context.env, spaceId, recordId);
    await consumeSingleUseRead(context.env, access);
    return context.json(success(legacy));
  });
}
