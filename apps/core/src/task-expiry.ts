import type { Bindings, Principal } from "./env";
import { ApiError } from "./http";
import { planUpdateGenericMutation, prepareUpdateGenericMutation, type GenericResource } from "./generic-resource";
import { getRuntimeModel, type PublishedModel } from "./model-registry";
import { localDateWindowToInstantRange } from "./time-semantics";
import { getTypedResourcesByIds } from "./typed-resource-batch";

// Internal, non-HTTP authority for this one committed lifecycle rule. No
// represented User, external credential, membership or general write scope.
const executors = new WeakSet<Principal>();
export function isTaskExpiryExecutor(principal: Principal): boolean {
  return executors.has(principal);
}
const requestTimezones = new WeakMap<Principal, Map<string, Promise<string>>>();
async function timezoneFor(env: Bindings, principal: Principal, spaceId: string): Promise<string> {
  let spaces = requestTimezones.get(principal);
  if (!spaces) { spaces = new Map(); requestTimezones.set(principal, spaces); }
  let pending = spaces.get(spaceId);
  if (!pending) {
    pending = (async () => {
      const row = await env.DB.prepare("SELECT timezone FROM spaces WHERE id=? AND deleted_at IS NULL").bind(spaceId).first<{ timezone: string }>();
      if (!row) throw new ApiError("SPACE_NOT_FOUND", "Space unavailable", 404);
      return row.timezone;
    })();
    spaces.set(spaceId, pending);
  }
  return pending;
}

function expiryInstant(date: string, timezone: string): string {
  try {
    const next = new Date(Date.parse(date + "T00:00:00.000Z") + 86_400_000).toISOString().slice(0, 10);
    return localDateWindowToInstantRange({ dateStart: date, dateEndExclusive: next, timezone }).endExclusive;
  } catch {
    throw new ApiError("INVALID_RESOURCE", "Task expiresOn must resolve to a valid local execution date", 400);
  }
}

/** This hook owns the derived Task schedule and deadline checks for ordinary
 * mutations, including Batch. The supplied timezone is only a request-local
 * optimization for trusted generated Tasks; ordinary callers cannot supply it.
 * Schedule writes are guarded by the same Record mutation token as Change.
 */
export async function taskExpiryMutationStatements(
  env: Bindings, principal: Principal, spaceId: string, model: PublishedModel,
  recordId: string, data: Record<string, unknown>, previous: GenericResource | undefined,
  mutationToken: string, timestamp: string, actionKey?: string, preparedTimezone?: string,
): Promise<D1PreparedStatement[]> {
  if ((model.key === "task" && actionKey === "expire") || isTaskExpiryExecutor(principal)) {
    if (!isTaskExpiryExecutor(principal) || actionKey !== "expire" || model.key !== "task" ||
      previous?.data.status !== "pending" || data.status !== "expired" ||
      typeof previous.data.expiresOn !== "string" || previous.data.expiresOn !== data.expiresOn)
      throw new ApiError("ACTION_NOT_AVAILABLE", "Task expiry is a bounded platform lifecycle transition", 409);
  }
  if (model.key !== "task" || !model.definition.fields.expiresOn) return [];
  const before = previous?.data.expiresOn ?? null;
  const after = data.expiresOn ?? null;
  const pending = data.status === "pending" ? 1 : 0;
  if (before !== null && actionKey && ["complete", "cancel", "reopen", "skip-occurrence"].includes(actionKey)) {
    const row = await env.DB.prepare("SELECT expires_at FROM task_expiry_schedule WHERE record_id=? AND space_id=?").bind(recordId, spaceId).first<{ expires_at: string }>();
    if (!row) throw new ApiError("TASK_EXPIRY_STATE_UNAVAILABLE", "Task expiry schedule is unavailable", 409);
    if (row.expires_at <= timestamp) throw new ApiError("TASK_EXPIRED", "Expired tasks are no longer actionable", 409);
  }
  const guard = "EXISTS(SELECT 1 FROM resource_records WHERE id=? AND space_id=? AND model_key='task' AND mutation_token=?)";
  if (after === null) {
    return before === null ? [] : [env.DB.prepare(`DELETE FROM task_expiry_schedule WHERE record_id=? AND space_id=? AND ${guard}`)
      .bind(recordId, spaceId, recordId, spaceId, mutationToken)];
  }
  if (typeof after !== "string") throw new ApiError("INVALID_RESOURCE", "Invalid Task expiry date", 400);
  if (after !== before) {
    const timezone = preparedTimezone ?? await timezoneFor(env, principal, spaceId);
    const expiresAt = expiryInstant(after, timezone);
    return [env.DB.prepare(`INSERT INTO task_expiry_schedule(record_id,space_id,expires_at,pending)
      SELECT ?,?,?,? WHERE ${guard}
      ON CONFLICT(record_id) DO UPDATE SET expires_at=excluded.expires_at,pending=excluded.pending
      WHERE task_expiry_schedule.space_id=excluded.space_id`).bind(recordId, spaceId, expiresAt, pending, recordId, spaceId, mutationToken)];
  }
  if (previous?.data.status === data.status) return [];
  return [env.DB.prepare(`UPDATE task_expiry_schedule SET pending=? WHERE record_id=? AND space_id=? AND ${guard}`)
    .bind(pending, recordId, spaceId, recordId, spaceId, mutationToken)];
}

/** Bounded Task-owned sweep. No source model or enrolled-authority lookups.
 * The Generic Runtime update itself conditionally checks the due schedule,
 * live Space, pending Task and optimistic Record version at commit.
 */
export async function expireTasks(env: Bindings, timestamp = new Date().toISOString()): Promise<number> {
  const rows = await env.DB.prepare(`WITH due AS (
    SELECT e.record_id,e.space_id FROM task_expiry_schedule e
    JOIN resource_records r ON r.id=e.record_id AND r.space_id=e.space_id AND r.model_key='task' AND r.deleted_at IS NULL
    JOIN mdl_task t ON t.record_id=e.record_id AND t.space_id=e.space_id AND t.status='pending'
    JOIN spaces s ON s.id=e.space_id AND s.deleted_at IS NULL
    WHERE e.pending=1 AND e.expires_at<=?
    ORDER BY e.expires_at,e.record_id LIMIT 20
  ) SELECT * FROM due WHERE space_id=(SELECT space_id FROM due LIMIT 1)`).bind(timestamp).all<{ record_id: string; space_id: string }>();
  if (!rows.results.length) return 0;
  const spaceId = rows.results[0]!.space_id;
  const model = await getRuntimeModel(env, "task");
  if (!model?.definition.fields.expiresOn || !model.definition.fields.status?.values?.includes("expired"))
    throw new ApiError("TASK_EXPIRY_STATE_UNAVAILABLE", "Published Task expiry contract is unavailable", 409);
  const principal: Principal = { type: "service", id: "svc_lifespace_task_expiry", clientId: "internal",
    displayName: "LifeSpace Task Expiry", scopes: [], tokenId: crypto.randomUUID() };
  executors.add(principal);
  const tasks = await getTypedResourcesByIds(env, spaceId, model, rows.results.map(row => row.record_id));
  const statements: D1PreparedStatement[] = [];
  const changeIds: string[] = [];
  for (const task of tasks) {
    if (task.data.status !== "pending" || typeof task.data.expiresOn !== "string") continue;
    const next = prepareUpdateGenericMutation(model, { status: "expired" }, task, "action");
    const mutation = await planUpdateGenericMutation(env, principal, spaceId, model, task, task.version, next,
      "action", undefined, "expire", {}, timestamp);
    changeIds.push(mutation.changeId);
    statements.push(...mutation.statements);
  }
  if (!statements.length) return 0;
  // Count exact committed Changes, not D1's affected-row metadata (which
  // may also account for triggers). A stale or ineligible Task creates no
  // Change because the generic mutation token guards every side effect.
  statements.push(env.DB.prepare(`SELECT COUNT(*) AS committed FROM resource_changes
    WHERE space_id=? AND model_key='task' AND operation='action' AND action_key='expire'
      AND id IN (SELECT value FROM json_each(?))`).bind(spaceId, JSON.stringify(changeIds)));
  const result = await env.DB.batch(statements);
  return Number((result[result.length - 1]?.results[0] as { committed: number } | undefined)?.committed ?? 0);
}
