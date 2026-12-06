import { env } from "cloudflare:workers";
import { sign } from "hono/jwt";
import { describe, expect, it } from "vitest";
import type { Bindings, Principal } from "../src/env";
import { getRuntimeModel, publishModelDefinition } from "../src/model-registry";
import { createGenericResource, deleteGenericResource, getGenericResource, updateGenericResource } from "../src/generic-resource";
import { addRecurrenceDays, spaceRecurrenceDate } from "../src/recurrence-rule";
import { executeWorkflowAction } from "../src/workflow";
import { executeNativeModelBatch } from "../src/native-model-batch";
import { rollRecurrenceWindow } from "../src/recurrence-runtime";
import { expireTasks } from "../src/task-expiry";
import { countingDatabase, type DatabaseCost } from "./support/counting-database";
import { createApp } from "../src/app";
import { runRecurrenceSmoke } from "../../../infra/scripts/recurrence-staging-smoke.mjs";

async function fixture(explicit = false) {
  const db = (env as unknown as { DB: D1Database }).DB;
  const suffix = crypto.randomUUID().replaceAll("-", "");
  const spaceId = `spc_${suffix}`, userId = `usr_${suffix}`, modelKey = `plan_${suffix.slice(0, 8)}`, clientId = `app_${suffix}`;
  const bindings = { DB: db, ENVIRONMENT: "test", RECURRENCE_WINDOW_DAYS: "5", CORE_IDENTITY_SHARED_SECRET: "test-internal",
    IDENTITY: { fetch: async (_url: string, init: RequestInit) => { const body = JSON.parse(String(init.body)); return Response.json({ data: { roots: body.roots.map((root: any) => ({ ...root, active: true, scopes: ["resources:read", "resources:write"] })) } }); } } } as unknown as Bindings;
  const principal: Principal = { type: "user", id: userId, clientId, scopes: ["resources:read", "resources:write"], tokenId: suffix };
  const timestamp = new Date().toISOString();
  await db.batch([
    db.prepare("INSERT INTO spaces(id,name,created_by_user_id,created_at,updated_at,timezone) VALUES(?,?,?,?,?,'Asia/Shanghai')").bind(spaceId, "Recurrence", userId, timestamp, timestamp),
    db.prepare("INSERT INTO space_memberships(id,space_id,user_id,role,created_at,updated_at) VALUES(?,?,?,'owner',?,?)").bind(`mem_${suffix}`, spaceId, userId, timestamp, timestamp),
    db.prepare("INSERT INTO space_people(id,space_id,linked_user_id,display_name,created_at,updated_at) VALUES(?,?,?,'Owner',?,?)").bind(`per_${suffix}`, spaceId, userId, timestamp, timestamp),
    ...["task", modelKey].map(key => db.prepare("INSERT INTO application_model_access(application_id,model_key,max_access,created_by_type,created_by_id) VALUES(?,?,'write','user',?)").bind(clientId, key, userId)),
  ]);
  await publishModelDefinition(bindings, { type: "service", id: "svc_test", clientId: "platform", scopes: ["models:manage"], tokenId: suffix }, {
    definitionVersion: 1, key: modelKey, display: { singular: "Plan", plural: "Plans" }, access: ["read", "write"],
    fields: { title: { type: "string", required: true }, firstDue: { type: "date", nullable: true }, repeat: { type: "recurrence_rule", nullable: true }, status: { type: "enum", values: ["active", "paused", "ended"], required: true }, end: { type: "date", nullable: true }, who: { type: "person", nullable: true },
      ...(explicit ? { leadDays: { type: "integer", nullable: true }, expiryDays: { type: "integer", nullable: true }, accumulates: { type: "boolean", nullable: true } } : {}) },
    defaults: { status: "active" }, capabilities: { recurrence: { ruleField: "repeat", firstDueDateField: "firstDue", statusField: "status", endDateField: "end",
      ...(explicit ? { targetModel: "task", generateAheadDaysField: "leadDays", expireAfterDaysField: "expiryDays", allowAccumulationField: "accumulates" } : {}), task: { nameField: "title", subjectField: "who" } } },
  }, "initial");
  const planModel = (await getRuntimeModel(bindings, modelKey))!, taskModel = (await getRuntimeModel(bindings, "task"))!;
  const fresh = () => ({ ...principal, tokenId: crypto.randomUUID() });
  const tasks = async (planId: string) => (await db.prepare("SELECT t.*,o.id occurrenceId,o.outcome FROM mdl_task t JOIN recurrence_occurrences o ON o.task_record_id=t.record_id WHERE o.plan_record_id=? ORDER BY o.due_date,o.id").bind(planId).all<any>()).results;
  return { db, bindings, principal, fresh, spaceId, modelKey, planModel, taskModel, tasks, personId: `per_${suffix}` };
}
const completion = { mode: "after_completion", interval: { value: 30, unit: "day" } };

describe("Metadata-driven Recurrence runtime", () => {
  it("protects the current completion Task in single and batch deletes; historical tasks remain deletable", async () => {
    const f = await fixture();
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title: "Delete", firstDue: "2026-11-01", repeat: completion });
    const task = (await f.tasks(plan.id))[0];
    await expect(deleteGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel, task.record_id, 1)).rejects.toThrow("RECURRENCE_CURRENT_TASK_DELETE_FORBIDDEN");
    const result = await executeNativeModelBatch(f.bindings, f.fresh(), f.spaceId, { atomicConsistency: false, operations: [{ operation: "delete", modelKey: "task", recordId: task.record_id, version: 1 }] });
    expect(result.items[0]?.status).toBe("failed");
    expect(await getGenericResource(f.bindings, f.spaceId, f.taskModel, task.record_id)).not.toBeNull();
    await executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, task.record_id, "complete", 1);
    await deleteGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel, task.record_id, 2);
    expect(await getGenericResource(f.bindings, f.spaceId, f.taskModel, task.record_id)).toBeNull();
    expect(await f.tasks(plan.id)).toHaveLength(2);
  });
  it("requires firstDueDate only with a rule; creates Task subject/link/occurrence atomically", async () => {
    const f = await fixture();
    await expect(createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title: "Invalid", repeat: completion })).rejects.toThrow("firstDueDate");
    const plain = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title: "Plain" });
    expect(await f.tasks(plain.id)).toHaveLength(0);
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title: "Filter", firstDue: "2026-11-01", repeat: completion, who: f.personId });
    const tasks = await f.tasks(plan.id); expect(tasks).toHaveLength(1); expect(tasks[0].dueDate).toBe("2026-11-01");
    expect(JSON.parse(tasks[0].subject)).toEqual({ kind: "person", personId: f.personId });
    const evidence = await f.db.prepare("SELECT generation_source_json,principal_id,actor_id,application_id FROM resource_changes WHERE record_id=? AND operation='create'").bind(tasks[0].record_id)
      .first<{generation_source_json: string; principal_id: string; actor_id: string; application_id: string}>();
    expect(JSON.parse(evidence!.generation_source_json)).toEqual({
      mechanism: "recurrence", sourceModelKey: f.modelKey, sourceRecordId: plan.id,
      sourceRecordVersion: 1, occurrenceId: tasks[0].occurrenceId, scheduleRevision: 1,
    });
    expect(evidence).toMatchObject({ principal_id: f.principal.id, actor_id: "svc_lifespace_recurrence", application_id: f.principal.clientId });
    const plainEvidence = await f.db.prepare("SELECT generation_source_json FROM resource_changes WHERE record_id=?").bind(plain.id)
      .first<{generation_source_json: string | null}>();
    expect(plainEvidence?.generation_source_json).toBeNull();
    expect((await f.db.prepare("SELECT COUNT(*) n FROM semantic_relations WHERE target_record_id=? AND predicate='generated_from'").bind(plan.id).first<any>()).n).toBe(1);
    const read = await getGenericResource(f.bindings, f.spaceId, f.planModel, plan.id);
    expect(read!.data.repeat).toEqual(completion);
  });
  it("advances from actual completion; reopen and concurrent retries create one successor", async () => {
    const f = await fixture();
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title: "Regimen", firstDue: "2026-11-01", repeat: completion });
    const task = (await f.tasks(plan.id))[0];
    const attempts = await Promise.allSettled([1, 2].map(() => executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, task.record_id, "complete", 1)));
    expect(attempts.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const initialTasks = await f.tasks(plan.id);
    expect(initialTasks).toHaveLength(2);
    // Reopening/re-completing must preserve the already materialized successor.
    // A fixed excluded date is invalid when completion genuinely lands 30 days before it.
    const successorDueDate = initialTasks[1].dueDate;
    const successorOccurrenceId = initialTasks[1].occurrenceId;
    const completed = await getGenericResource(f.bindings, f.spaceId, f.taskModel, task.record_id);
    const reopened = await executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, task.record_id, "reopen", completed!.version);
    await executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, task.record_id, "complete", reopened.version);
    const afterRetryTasks = await f.tasks(plan.id);
    expect(afterRetryTasks).toHaveLength(2);
    expect(afterRetryTasks[1].dueDate).toBe(successorDueDate);
    expect(afterRetryTasks[1].occurrenceId).toBe(successorOccurrenceId);
  });
  it("pause completion records anchor; resume creates one next Task", async () => {
    const f = await fixture();
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title: "Maintenance", firstDue: "2026-11-01", repeat: completion });
    const first = (await f.tasks(plan.id))[0];
    const paused = await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, plan.id, 1, { status: "paused" });
    await executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, first.record_id, "complete", 1);
    expect(await f.tasks(plan.id)).toHaveLength(1);
    await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, plan.id, paused.version, { status: "active" });
    expect(await f.tasks(plan.id)).toHaveLength(2);
  });

  it("cancel advances current completion-based recurrence from the cancellation date without completing or terminating the Plan", async () => {
    const f = await fixture();
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title: "Cancel", firstDue: "2026-11-01", repeat: completion });
    const [first] = await f.tasks(plan.id);
    const before = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    await expect(executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, first.record_id, "skip-occurrence", 1)).rejects.toThrow("not defined");
    const attempts = await Promise.allSettled([1, 2].map(() => executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, first.record_id, "cancel", 1)));
    expect(attempts.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const tasks = await f.tasks(plan.id);
    expect(tasks).toHaveLength(2);
    const cancelled = tasks.find(t => t.record_id === first.record_id);
    expect(cancelled).toMatchObject({ status: "cancelled", outcome: "cancelled", completedAt: null });
    const anchor = await f.db.prepare("SELECT anchor_date FROM recurrence_occurrences WHERE id=?").bind(first.occurrenceId).first<{anchor_date:string}>();
    expect([before, spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai")]).toContain(anchor!.anchor_date);
    const successor = tasks.find(t => t.record_id !== first.record_id)!;
    expect(successor).toMatchObject({ dueDate: addRecurrenceDays(anchor!.anchor_date, 30), status: "pending" });
    expect((await getGenericResource(f.bindings, f.spaceId, f.planModel, plan.id))!.data.status).toBe("active");
    const reopened = await executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, first.record_id, "reopen", 2);
    await executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, first.record_id, "cancel", reopened.version);
    expect((await f.tasks(plan.id)).map(t=>t.record_id).sort()).toEqual(tasks.map(t=>t.record_id).sort());
  });

  it("cancel while paused records the anchor; terminating the source separately prevents further generation", async () => {
    const f = await fixture();
    for (const status of ["paused", "ended"]) {
      const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title: status, firstDue: "2026-11-01", repeat: completion });
      const [first] = await f.tasks(plan.id);
      const stopped = await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, plan.id, 1, { status });
      await executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, first.record_id, "cancel", 1);
      expect(await f.tasks(plan.id)).toHaveLength(1);
      const state = await f.db.prepare("SELECT anchor_date,stopped,next_materialize_date FROM recurrence_plans WHERE plan_record_id=?").bind(plan.id).first<{anchor_date:string;stopped:number;next_materialize_date:string|null}>();
      expect(state).toMatchObject({ stopped: 0, next_materialize_date: null });
      expect(state!.anchor_date).toBeTruthy();
      expect((await getGenericResource(f.bindings, f.spaceId, f.planModel, plan.id))!.data.status).toBe(status);
      if (status === "paused") {
        await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, plan.id, stopped.version, { status: "active" });
        expect((await f.tasks(plan.id)).find(t=>t.record_id!==first.record_id)).toMatchObject({ dueDate: addRecurrenceDays(state!.anchor_date,30), status:"pending" });
      }
    }
  });

  it("calendar cancellation retains calendar phase and the active source", async () => {
    const f = await fixture(true);
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title:"Calendar cancel",firstDue:today,repeat:{mode:"calendar",frequency:"daily",interval:1} });
    const [first] = await f.tasks(plan.id);
    await executeWorkflowAction(f.bindings,f.fresh(),f.spaceId,f.taskModel,first.record_id,"cancel",1);
    const nextDate=addRecurrenceDays(today,1);
    await f.db.prepare("UPDATE recurrence_plans SET next_materialize_at='2099-01-01T00:00:00.000Z' WHERE space_id<>? AND next_materialize_at IS NOT NULL").bind(f.spaceId).run();
    await rollRecurrenceWindow(f.bindings,new Date(Date.parse(nextDate+"T12:00:00+08:00")).toISOString());
    const tasks=await f.tasks(plan.id);
    expect(tasks.map(t=>[t.dueDate,t.status])).toEqual([[today,"cancelled"],[nextDate,"pending"]]);
    expect((await getGenericResource(f.bindings,f.spaceId,f.planModel,plan.id))!.data.status).toBe("active");
  });
  it("calendar with explicit accumulation does not wait for completion; endDate bounds tasks; rule edits cancel only future tasks", async () => {
    const f = await fixture(true);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title: "Calendar", firstDue: today, repeat: { mode: "calendar", frequency: "daily", interval: 1 }, leadDays: 5, accumulates: true });
    expect(await f.tasks(plan.id)).toHaveLength(2);
    await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, plan.id, 1, { repeat: { mode: "calendar", frequency: "daily", interval: 2 } });
    const tasks = await f.tasks(plan.id);
    expect(tasks.filter(t => t.status === "cancelled")).toHaveLength(1);
    expect(tasks.filter(t => t.dueDate === today)).toHaveLength(1);
    const bounded = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title: "End", firstDue: today, end: today, repeat: { mode: "calendar", frequency: "daily", interval: 1 } });
    expect(await f.tasks(bounded.id)).toHaveLength(1);
  });
  it("uses zero lead and no accumulation for an old model binding; history can be reopened", async () => {
    const f = await fixture();
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, {
      title: "Default policy", firstDue: today,
      repeat: { mode: "calendar", frequency: "daily", interval: 1 },
    });
    expect(await f.tasks(plan.id)).toHaveLength(1);
    const [first] = await f.tasks(plan.id);
    const tomorrow = addRecurrenceDays(today, 1);
    const future = new Date(Date.parse(tomorrow + "T12:00:00+08:00")).toISOString();
    await f.db.prepare("UPDATE recurrence_plans SET next_materialize_at='2099-01-01T00:00:00.000Z' WHERE space_id<>? AND next_materialize_at IS NOT NULL").bind(f.spaceId).run();
    await rollRecurrenceWindow(f.bindings, future);
    expect(await f.tasks(plan.id)).toHaveLength(1);
    const completed = await executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, first.record_id, "complete", 1);
    await rollRecurrenceWindow(f.bindings, future);
    expect(await f.tasks(plan.id)).toHaveLength(2);
    await executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, first.record_id, "reopen", completed.version);
    expect((await f.tasks(plan.id)).filter(task => task.status === "pending")).toHaveLength(2);
    await rollRecurrenceWindow(f.bindings, new Date(Date.parse(addRecurrenceDays(today, 2) + "T12:00:00+08:00")).toISOString());
    expect(await f.tasks(plan.id)).toHaveLength(2);
  });

  it("revisions a generic schedule when policy fields change and snapshots each Task expiry", async () => {
    const f = await fixture(true);
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, {
      title: "Policy revision", firstDue: today,
      repeat: { mode: "calendar", frequency: "daily", interval: 1 },
      leadDays: 3, expiryDays: null, accumulates: true,
    });
    const initial = await f.tasks(plan.id);
    expect(initial).toHaveLength(2);
    expect(initial.map(task => task.dueDate)).toEqual([today, addRecurrenceDays(today, 1)]);
    const updated = await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, plan.id, 1, { leadDays: 0 });
    expect(updated.version).toBe(2);
    let after = await f.tasks(plan.id);
    expect(after).toHaveLength(2);
    expect(after.find(task => task.dueDate === today)?.status).toBe("pending");
    expect(after.find(task => task.dueDate === addRecurrenceDays(today, 1))?.status).toBe("cancelled");
    let state = await f.db.prepare("SELECT revision FROM recurrence_plans WHERE plan_record_id=?")
      .bind(plan.id).first<{ revision: number }>();
    expect(state?.revision).toBe(2);

    const expiryUpdate = await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, plan.id, 2,
      { leadDays: 30, expiryDays: 0 });
    expect(expiryUpdate.version).toBe(3);
    after = await f.tasks(plan.id);
    expect(after).toHaveLength(3);
    expect(after.find(task => task.dueDate === today)?.expiresOn).toBeNull();
    const originalFuture = initial.find(task => task.dueDate === addRecurrenceDays(today, 1));
    expect(after.find(task => task.record_id === originalFuture?.record_id)?.status).toBe("cancelled");
    const replacement = after.find(task => task.dueDate === addRecurrenceDays(today, 1) && task.status === "pending");
    expect(replacement?.expiresOn).toBe(addRecurrenceDays(today, 1));
    state = await f.db.prepare("SELECT revision FROM recurrence_plans WHERE plan_record_id=?")
      .bind(plan.id).first<{ revision: number }>();
    expect(state?.revision).toBe(3);
    const source = await f.db.prepare("SELECT generation_source_json FROM resource_changes WHERE record_id=? AND operation='create'")
      .bind(replacement!.record_id).first<{ generation_source_json: string }>();
    expect(JSON.parse(source!.generation_source_json)).toMatchObject({ sourceRecordId: plan.id, sourceRecordVersion: 3, scheduleRevision: 3 });
  });

  it("accumulates overdue obligations without pre-generating more than one future Task", async () => {
    const f = await fixture(true);
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, {
      title: "Accumulating", firstDue: today,
      repeat: { mode: "calendar", frequency: "daily", interval: 1 },
      leadDays: 30, expiryDays: null, accumulates: true,
    });
    expect(await f.tasks(plan.id)).toHaveLength(2);
    const recoveryDate = addRecurrenceDays(today, 3);
    // The scheduler deliberately selects the oldest due Space; isolate this
    // fixture from prior tests while retaining the global scheduler behavior.
    await f.db.prepare("UPDATE recurrence_plans SET next_materialize_at='2099-01-01T00:00:00.000Z' WHERE space_id<>? AND next_materialize_at IS NOT NULL").bind(f.spaceId).run();
    await rollRecurrenceWindow(f.bindings, new Date(Date.parse(recoveryDate + "T12:00:00+08:00")).toISOString());
    const tasks = await f.tasks(plan.id);
    expect(tasks.filter(task => task.dueDate <= recoveryDate)).toHaveLength(4);
    expect(tasks.filter(task => task.dueDate > recoveryDate)).toHaveLength(1);
  });

  it("does not recover calendar periods blocked before a Task logically expired during an outage", async () => {
    const f = await fixture(true);
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, {
      title: "Blocked during outage", firstDue: today,
      repeat: { mode: "calendar", frequency: "daily", interval: 1 },
      leadDays: 0, expiryDays: 4, accumulates: false,
    });
    expect(await f.tasks(plan.id)).toHaveLength(1);
    // Simulate no scheduler invocation while the first Task remains actionable.
    // The recovery tick runs expiry before recurrence.
    const releaseDate = addRecurrenceDays(today, 5);
    const recovery = new Date(Date.parse(releaseDate + "T00:00:00+08:00")).toISOString();
    await f.db.prepare("UPDATE task_expiry_schedule SET expires_at='2099-01-01T00:00:00.000Z' WHERE space_id<>?").bind(f.spaceId).run();
    await f.db.prepare("UPDATE recurrence_plans SET next_materialize_at='2099-01-01T00:00:00.000Z' WHERE space_id<>? AND next_materialize_at IS NOT NULL").bind(f.spaceId).run();
    expect(await expireTasks(f.bindings, recovery)).toBe(1);
    await rollRecurrenceWindow(f.bindings, recovery);
    const tasks = await f.tasks(plan.id);
    expect(tasks.map(task => [task.dueDate, task.status])).toEqual([[today, "expired"], [releaseDate, "pending"]]);
  });

  it("recovers a missed unexpired final calendar occurrence after the source end date", async () => {
    const f = await fixture(true);
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const end = addRecurrenceDays(today, 1);
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, {
      title: "Final obligation", firstDue: today, end,
      repeat: { mode: "calendar", frequency: "daily", interval: 1 },
      leadDays: 0, expiryDays: null, accumulates: true,
    });
    expect(await f.tasks(plan.id)).toHaveLength(1);
    await f.db.prepare("UPDATE recurrence_plans SET next_materialize_at='2099-01-01T00:00:00.000Z' WHERE space_id<>? AND next_materialize_at IS NOT NULL").bind(f.spaceId).run();
    const recovery = new Date(Date.parse(addRecurrenceDays(today, 2) + "T12:00:00+08:00")).toISOString();
    await rollRecurrenceWindow(f.bindings, recovery);
    expect((await f.tasks(plan.id)).map(task => task.dueDate)).toEqual([today, end]);
    await rollRecurrenceWindow(f.bindings, recovery);
    expect(await f.tasks(plan.id)).toHaveLength(2);
  });

    it("expires a pending Task at the next Shanghai midnight while its generic Plan is paused", async () => {
    const f = await fixture(true);
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel,
      { title: "Daily", firstDue: today, repeat: { mode: "calendar", frequency: "daily", interval: 1 }, expiryDays: 0 });
    const [task] = await f.tasks(plan.id);
    expect(task.expiresOn).toBe(today);
    const cutoff = new Date(Date.parse(addRecurrenceDays(today, 1) + "T00:00:00+08:00"));
    await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, plan.id, 1, { status: "paused" });
    await f.db.prepare("UPDATE task_expiry_schedule SET expires_at='2099-01-01T00:00:00.000Z' WHERE space_id<>?").bind(f.spaceId).run();
    expect(await expireTasks(f.bindings, new Date(+cutoff - 1).toISOString())).toBe(0);
    expect(await expireTasks(f.bindings, cutoff.toISOString())).toBe(1);
    expect(await expireTasks(f.bindings, cutoff.toISOString())).toBe(0);
    expect((await f.tasks(plan.id))[0]).toMatchObject({ status: "expired", outcome: "expired" });
    const change = await f.db.prepare("SELECT action_key,actor_id FROM resource_changes WHERE record_id=? AND operation='action'").bind(task.record_id).first();
    expect(change).toMatchObject({ action_key: "expire", actor_id: "svc_lifespace_task_expiry" });
    await expect(executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, task.record_id, "complete", 2)).rejects.toThrow("Expired");
  });

  it("expires ordinary Tasks without recurrence, and reschedules edited or cleared deadlines", async () => {
    const f = await fixture();
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const tomorrow = addRecurrenceDays(today, 1);
    const cutoff = new Date(Date.parse(tomorrow + "T00:00:00+08:00")).toISOString();
    const plain = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel, { name: "Manual expiry", expiresOn: today });
    const moved = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel, { name: "Moved expiry", expiresOn: today });
    const cleared = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel, { name: "Cleared expiry", expiresOn: today });
    const finished = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel, { name: "Completed before expiry", expiresOn: today });
    const noDeadline = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel, { name: "No expiry" });
    await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel, moved.id, 1, { expiresOn: tomorrow });
    await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel, cleared.id, 1, { expiresOn: null });
    await executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, finished.id, "complete", 1);
    await f.db.prepare("UPDATE task_expiry_schedule SET expires_at='2099-01-01T00:00:00.000Z' WHERE space_id<>?").bind(f.spaceId).run();
    await f.db.prepare("DELETE FROM application_model_access WHERE application_id=?").bind(f.principal.clientId).run();
    const independent = { ...f.bindings, IDENTITY: { fetch: async () => { throw new Error("Identity must not be consulted"); } } } as unknown as Bindings;
    expect(await expireTasks(independent, new Date(Date.parse(cutoff)-1).toISOString())).toBe(0);
    expect(await expireTasks(independent, cutoff)).toBe(1);
    expect(await expireTasks(independent, cutoff)).toBe(0);
    expect((await getGenericResource(f.bindings, f.spaceId, f.taskModel, plain.id))?.data.status).toBe("expired");
    for (const task of [moved, cleared, noDeadline]) expect((await getGenericResource(f.bindings, f.spaceId, f.taskModel, task.id))?.data.status).toBe("pending");
    expect((await getGenericResource(f.bindings, f.spaceId, f.taskModel, finished.id))?.data.status).toBe("completed");
    const evidence = await f.db.prepare("SELECT action_key,principal_id,actor_id,generation_source_json FROM resource_changes WHERE record_id=? AND operation='action'").bind(plain.id).first();
    expect(evidence).toMatchObject({ action_key: "expire", principal_id: "svc_lifespace_task_expiry", actor_id: "svc_lifespace_task_expiry", generation_source_json: null });
    expect(await f.db.prepare("SELECT COUNT(*) AS n FROM recurrence_occurrences WHERE task_record_id=?").bind(plain.id).first()).toMatchObject({ n: 0 });
  });

  it("expires generated Tasks after source deletion and revocation, with no Identity dependency", async () => {
    const f = await fixture(true);
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel,
      { title: "Deleted source", firstDue: today, repeat: { mode: "calendar", frequency: "daily", interval: 1 }, expiryDays: 0 });
    const [task] = await f.tasks(plan.id);
    await deleteGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, plan.id, 1);
    await f.db.prepare("DELETE FROM application_model_access WHERE application_id=?").bind(f.principal.clientId).run();
    await f.db.prepare("UPDATE space_memberships SET deleted_at=? WHERE space_id=?").bind(new Date().toISOString(), f.spaceId).run();
    await f.db.prepare("UPDATE task_expiry_schedule SET expires_at='2099-01-01T00:00:00.000Z' WHERE space_id<>?").bind(f.spaceId).run();
    const independent = { ...f.bindings, IDENTITY: { fetch: async () => { throw new Error("Identity must not be consulted"); } } } as unknown as Bindings;
    const cutoff = new Date(Date.parse(addRecurrenceDays(today, 1) + "T00:00:00+08:00")).toISOString();
    expect(await expireTasks(independent, cutoff)).toBe(1);
    expect((await getGenericResource(f.bindings, f.spaceId, f.taskModel, task.record_id))?.data.status).toBe("expired");
    expect((await f.tasks(plan.id))[0]?.outcome).toBe("expired");
  });

  it("does not depend on a recurrence instance when a generated Task expires", async () => {
    const f = await fixture(true);
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel,
      { title: "Missing occurrence", firstDue: today, repeat: { mode: "calendar", frequency: "daily", interval: 1 }, expiryDays: 0 });
    const [task] = await f.tasks(plan.id);
    await f.db.prepare("DELETE FROM recurrence_occurrences WHERE id=?").bind(task.occurrenceId).run();
    await f.db.prepare("UPDATE task_expiry_schedule SET expires_at='2099-01-01T00:00:00.000Z' WHERE space_id<>?").bind(f.spaceId).run();
    const cutoff = new Date(Date.parse(addRecurrenceDays(today, 1) + "T00:00:00+08:00")).toISOString();
    expect(await expireTasks(f.bindings, cutoff)).toBe(1);
    expect((await getGenericResource(f.bindings, f.spaceId, f.taskModel, task.record_id))?.data.status).toBe("expired");
  });

    it("rejects forged expiry actions and does not overwrite concurrent Task deadline edits", async () => {
    const f = await fixture();
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const tomorrow = addRecurrenceDays(today, 1);
    const cutoff = new Date(Date.parse(tomorrow + "T00:00:00+08:00")).toISOString();
    const task = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel, { name: "Race", expiresOn: today });
    const forged: Principal = { type: "service", id: "svc_lifespace_task_expiry", clientId: "internal", scopes: [], tokenId: "forged" };
    await expect(updateGenericResource(f.bindings, forged, f.spaceId, f.taskModel, task.id, 1,
      { status: "expired" }, "action", undefined, undefined, "expire")).rejects.toThrow("bounded platform lifecycle");
    await f.db.prepare("UPDATE task_expiry_schedule SET expires_at='2099-01-01T00:00:00.000Z' WHERE space_id<>?").bind(f.spaceId).run();
    let raced = false;
    const db = countingDatabase(f.db, { roundTrips: 0, rowsRead: 0, sql: [] }, async statements => {
      if (!raced && statements.some(sql => sql.includes("UPDATE resource_records SET") && sql.includes("FROM task_expiry_schedule e"))) {
        raced = true;
        await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel, task.id, 1, { expiresOn: tomorrow });
      }
    });
    expect(await expireTasks({ ...f.bindings, DB: db }, cutoff)).toBe(0);
    expect(raced).toBe(true);
    const current = await getGenericResource(f.bindings, f.spaceId, f.taskModel, task.id);
    expect(current).toMatchObject({ version: 2, data: { status: "pending", expiresOn: tomorrow } });
    expect(await f.db.prepare("SELECT COUNT(*) AS n FROM resource_changes WHERE record_id=? AND action_key='expire'").bind(task.id).first()).toMatchObject({ n: 0 });
  });

  it("does not allow completing an ordinary Task past its expiry before the sweep", async () => {
    const f = await fixture();
    const today = spaceRecurrenceDate(new Date().toISOString(), "Asia/Shanghai");
    const task = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.taskModel,
      { name: "Past expiry", expiresOn: addRecurrenceDays(today, -1) });
    await expect(executeWorkflowAction(f.bindings, f.fresh(), f.spaceId, f.taskModel, task.id, "complete", 1)).rejects.toThrow("Expired");
    expect((await getGenericResource(f.bindings, f.spaceId, f.taskModel, task.id))?.version).toBe(1);
  });

    it("20-plan batch stays bounded and current authority revocation blocks rolling generation", async () => {
    const f = await fixture(); const cost: DatabaseCost = { roundTrips: 0, rowsRead: 0, sql: [] };
    const bindings = { ...f.bindings, DB: countingDatabase(f.db, cost) };
    const result = await executeNativeModelBatch(bindings, f.fresh(), f.spaceId, { operations: Array.from({ length: 20 }, (_, i) => ({ operation: "create", modelKey: f.modelKey, data: { title: `Plan ${i}`, firstDue: "2026-11-01", repeat: completion, who: f.personId } })) });
    expect(result.items).toHaveLength(20);
    expect(cost.roundTrips).toBeLessThanOrEqual(8);
    expect((await f.db.prepare("SELECT COUNT(DISTINCT c.change_set_id) n FROM resource_changes c JOIN recurrence_occurrences o ON o.task_record_id=c.record_id WHERE c.space_id=? AND c.operation='create'").bind(f.spaceId).first<any>()).n).toBe(1);
    expect((await f.db.prepare("SELECT COUNT(*) n FROM recurrence_occurrences WHERE plan_record_id IN (SELECT plan_record_id FROM recurrence_plans WHERE space_id=?)").bind(f.spaceId).first<any>()).n).toBe(20);
    await f.db.prepare("DELETE FROM application_model_access WHERE application_id=? AND model_key='task'").bind(f.principal.clientId).run();
    await expect(createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, { title: "Denied", firstDue: "2026-11-01", repeat: completion })).rejects.toThrow();
    expect(await rollRecurrenceWindow(f.bindings)).toBe(0);
  });
  it("reserves completion-based first Tasks when a mixed batch also expands calendar windows", async () => {
    const f = await fixture();
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const result = await executeNativeModelBatch(f.bindings, f.fresh(), f.spaceId, { operations: Array.from({ length: 20 }, (_, index) => ({ operation: "create", modelKey: f.modelKey, data: { title: `Mixed ${index}`, firstDue: index === 0 ? today : "2026-11-01", repeat: index === 0 ? { mode: "calendar", frequency: "daily", interval: 1 } : completion } })) });
    for (const item of result.items) expect(await f.tasks(String(item.recordId))).toHaveLength(1);
    expect((await f.db.prepare("SELECT COUNT(*) n FROM recurrence_occurrences WHERE plan_record_id IN (SELECT plan_record_id FROM recurrence_plans WHERE space_id=?)").bind(f.spaceId).first<any>()).n).toBe(20);
  });
  it("rolls through indexed due plans among 1000 parked plans and retries without duplicates", async () => {
    const f = await fixture();
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const b = { ...f.bindings, RECURRENCE_WINDOW_DAYS: "0" };
    const plan = await createGenericResource(b, f.fresh(), f.spaceId, f.planModel, { title: "Rolling", firstDue: today, repeat: { mode: "calendar", frequency: "daily", interval: 1 } });
    const prefix = `rec_scale_${crypto.randomUUID().replaceAll("-", "")}_`;
    const columns = (await f.db.prepare("PRAGMA table_info(resource_records)").all<{ name: string }>()).results.map(row => row.name).filter(name => name !== "id");
    const sqlColumns = columns.map(name => `"${name}"`).join(",");
    await f.db.batch([
      f.db.prepare(`WITH RECURSIVE n(value) AS (SELECT 1 UNION ALL SELECT value+1 FROM n WHERE value<1000)
        INSERT INTO resource_records(id,${sqlColumns}) SELECT ?||n.value,${columns.map(name => `r."${name}"`).join(",")} FROM resource_records r,n WHERE r.id=?`).bind(prefix, plan.id),
      f.db.prepare(`INSERT INTO recurrence_plans(plan_record_id,space_id,model_key,revision,config_json,version,principal_type,principal_id,application_id,scopes_json,next_materialize_date,next_materialize_at,stopped)
        SELECT r.id,p.space_id,p.model_key,p.revision,p.config_json,1,p.principal_type,p.principal_id,p.application_id,p.scopes_json,'2099-01-01','2099-01-01T00:00:00.000Z',0
        FROM resource_records r,recurrence_plans p WHERE p.plan_record_id=? AND r.id LIKE ?`).bind(plan.id, `${prefix}%`),
    ]);
    const explain = await f.db.prepare("EXPLAIN QUERY PLAN SELECT * FROM recurrence_plans WHERE next_materialize_at IS NOT NULL AND next_materialize_at<=? ORDER BY next_materialize_at,plan_record_id LIMIT 20").bind("2026-12-01T00:00:00.000Z").all<{ detail: string }>();
    expect(explain.results.some(row => row.detail.includes("idx_recurrence_due"))).toBe(true);
    await f.db.prepare("UPDATE recurrence_plans SET next_materialize_at='2099-01-01T00:00:00.000Z' WHERE space_id<>? AND next_materialize_at IS NOT NULL").bind(f.spaceId).run();
    const cost: DatabaseCost = { roundTrips: 0, rowsRead: 0, sql: [] };
    const bindings = { ...b, DB: countingDatabase(f.db, cost) };
    await getRuntimeModel(bindings, f.modelKey); cost.roundTrips = 0; cost.rowsRead = 0; cost.sql = [];
    const [first] = await f.tasks(plan.id);
    await executeWorkflowAction(b, f.fresh(), f.spaceId, f.taskModel, first.record_id, "complete", 1);
    cost.roundTrips = 0; cost.rowsRead = 0; cost.sql = [];
    const tomorrow = new Date(Date.now() + 86400000).toISOString();
    await rollRecurrenceWindow(bindings, tomorrow);
    expect(await f.tasks(plan.id)).toHaveLength(2);
    expect(cost.roundTrips).toBeLessThanOrEqual(8);
    expect(cost.rowsRead).toBeLessThan(1000);
    await rollRecurrenceWindow(bindings, tomorrow);
    expect(await f.tasks(plan.id)).toHaveLength(2);
  });
  it("does not preserve disabled Identity authority and rejects forged internal executors", async () => {
    const f = await fixture();
    const disabled = { ...f.bindings, IDENTITY: { fetch: async (_url: string, init: RequestInit) => Response.json({ data: { roots: JSON.parse(String(init.body)).roots.map((root: any) => ({ ...root, active: false, scopes: [] })) } }) } } as unknown as Bindings;
    await expect(createGenericResource(disabled, f.fresh(), f.spaceId, f.planModel, { title: "Disabled", firstDue: "2026-11-01", repeat: completion })).rejects.toThrow("disabled");
    await expect(createGenericResource(f.bindings, { ...f.fresh(), actor: { type: "service", id: "svc_lifespace_recurrence" } }, f.spaceId, f.taskModel, { name: "Forged" })).rejects.toThrow("Delegation");
  });
  it("rolls back Plan, Task, relation and occurrence when current authority is revoked at commit", async () => {
    const f = await fixture(), cost: DatabaseCost = { roundTrips: 0, rowsRead: 0, sql: [] };
    let revoked = false;
    const db = countingDatabase(f.db, cost, async sql => {
      if (!revoked && sql.some(statement => statement.includes("INSERT INTO resource_records"))) {
        revoked = true;
        await f.db.prepare("UPDATE space_memberships SET deleted_at=? WHERE space_id=?").bind(new Date().toISOString(), f.spaceId).run();
      }
    });
    await expect(createGenericResource({ ...f.bindings, DB: db }, f.fresh(), f.spaceId, f.planModel, { title: "Atomic denial", firstDue: "2026-11-01", repeat: completion })).rejects.toThrow("RECURRENCE_AUTHORITY_UNAVAILABLE");
    expect((await f.db.prepare("SELECT COUNT(*) n FROM resource_records WHERE space_id=?").bind(f.spaceId).first<any>()).n).toBe(0);
    expect((await f.db.prepare("SELECT COUNT(*) n FROM recurrence_plans WHERE space_id=?").bind(f.spaceId).first<any>()).n).toBe(0);
    expect((await f.db.prepare("SELECT COUNT(*) n FROM semantic_relations WHERE space_id=?").bind(f.spaceId).first<any>()).n).toBe(0);
  });
  it.each(["plan", "task"] as const)("rolls back generation when %s ceiling is narrowed at commit", async target => {
    const f = await fixture();
    // A protected ordinary member, not a trusted Owner.
    await f.db.prepare("UPDATE space_memberships SET role='editor' WHERE space_id=? AND user_id=?").bind(f.spaceId,f.principal.id).run();
    const cost: DatabaseCost = { roundTrips: 0, rowsRead: 0, sql: [] };
    let narrowed = false;
    const db = countingDatabase(f.db, cost, async sql => {
      if (!narrowed && sql.some(statement => statement.includes("INSERT INTO resource_records"))) {
        narrowed = true;
        const now = new Date().toISOString();
        await f.db.prepare(`INSERT INTO model_access_ceilings
          (space_id,entity_type,entity_id,model_key,max_access,created_by_user_id,updated_by_user_id,created_at,updated_at)
          VALUES(?,'user',?,?,'read',?,?,?,?)`)
          .bind(f.spaceId,f.principal.id,target==="plan"?f.modelKey:"task","usr_manager","usr_manager",now,now).run();
      }
    });
    await expect(createGenericResource({...f.bindings,DB:db}, f.fresh(), f.spaceId, f.planModel, {
      title:"Ceiling commit race",firstDue:"2026-11-01",repeat:completion,
    })).rejects.toThrow("RECURRENCE_AUTHORITY_UNAVAILABLE");
    expect(narrowed).toBe(true);
    for (const table of ["resource_records","recurrence_plans","semantic_relations"]) {
      expect((await f.db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE space_id=?`).bind(f.spaceId).first<{n:number}>())?.n).toBe(0);
    }
  });
  it("measures real User JWT, Service Token and represented Agent Token 20-plan paths", async () => {
    const f = await fixture(), pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
    const pem = (label: string, bytes: ArrayBuffer) => `-----BEGIN ${label}-----\n${btoa(String.fromCharCode(...new Uint8Array(bytes))).match(/.{1,64}/g)!.join("\n")}\n-----END ${label}-----`;
    const privateKey = pem("PRIVATE KEY", await crypto.subtle.exportKey("pkcs8", pair.privateKey)), publicKey = pem("PUBLIC KEY", await crypto.subtle.exportKey("spki", pair.publicKey));
    const now = Math.floor(Date.now() / 1000);
    const jwt = await sign({ iss: "lifespace-identity", aud: "lifespace-core", sub: f.principal.id, azp: f.principal.clientId, principal_type: "user", scope: "resources:read resources:write", iat: now, exp: now + 900, jti: crypto.randomUUID() }, privateKey, "RS256");
    const service: Principal = { ...f.principal, type: "service", id: `svc_${crypto.randomUUID().replaceAll("-", "")}` };
    const agent: Principal = { ...f.principal, type: "agent", id: `agt_${crypto.randomUUID().replaceAll("-", "")}`, purpose: "agent_api" };
    await f.db.prepare("INSERT INTO data_grants(id,source_space_id,grantee_type,grantee_id,resource_type,resource_id,permission,created_by_user_id,created_at) VALUES(?,?,'service',?,'space',NULL,'write',?,?)").bind(`grt_${crypto.randomUUID()}`, f.spaceId, service.id, f.principal.id, new Date().toISOString()).run();
    let authenticationCalls = 0, rootCalls = 0;
    const identity = { fetch: async (url: string, init: RequestInit) => {
      if (String(url).endsWith("/recurrence-roots")) { rootCalls++; return Response.json({ data: { roots: JSON.parse(String(init.body)).roots.map((root: any) => ({ ...root, active: true, scopes: ["resources:read", "resources:write"] })) } }); }
      authenticationCalls++;
      return Response.json({ data: { active: true, audience: "lifespace-core", principal: String(url).endsWith("/agent-credentials") ? agent : service } });
    } };
    const b = { ...f.bindings, IDENTITY: identity, IDENTITY_PUBLIC_KEY: publicKey } as unknown as Bindings;
    const app = createApp();
    const issued = await app.request(`http://test/api/v1/spaces/${f.spaceId}/delegations`, { method: "POST", headers: { authorization: `Bearer ${jwt}`, "content-type": "application/json" }, body: JSON.stringify({ actor: { type: "agent", id: agent.id }, scope: { target: { type: "space", id: f.spaceId }, maxAccess: "write" } }) }, b);
    expect(issued.status).toBe(201);
    const delegationId = (await issued.json<any>()).data.id;
    for (const profile of [{ token: jwt, extra: {}, budget: 8, introspections: 0 }, { token: "lsp_svc_test", extra: {}, budget: 8, introspections: 1 }, { token: "lsp_agt_test", extra: { "x-lifespace-delegation-id": delegationId }, budget: 9, introspections: 1 }]) {
      const cost: DatabaseCost = { roundTrips: 0, rowsRead: 0, sql: [] }, bindings = { ...b, DB: countingDatabase(f.db, cost) };
      await getRuntimeModel(bindings, f.modelKey); cost.roundTrips = 0; cost.rowsRead = 0; cost.sql = []; authenticationCalls = 0; rootCalls = 0;
      const response = await app.request(`http://test/api/v1/spaces/${f.spaceId}/models/batch`, { method: "POST", headers: { authorization: `Bearer ${profile.token}`, "content-type": "application/json", ...profile.extra }, body: JSON.stringify({ operations: Array.from({ length: 20 }, (_, i) => ({ operation: "create", modelKey: f.modelKey, data: { title: `Authenticated ${i}`, firstDue: "2026-11-01", repeat: completion } })) }) }, bindings);
      expect(response.status, JSON.stringify(await response.clone().json())).toBe(200);
      expect(cost.roundTrips).toBeLessThanOrEqual(profile.budget);
      expect(authenticationCalls).toBe(profile.introspections); expect(rootCalls).toBe(1);
      if (profile.introspections === 0) {
        const firstPlan = (await response.clone().json<any>()).data.items[0].recordId;
        const current = (await f.tasks(firstPlan))[0];
        const bulk = await app.request(`http://test/api/v1/spaces/${f.spaceId}/models/bulk`, { method: "POST", headers: { authorization: `Bearer ${profile.token}`, "content-type": "application/json" }, body: JSON.stringify({ operations: [
          { operation: "delete", modelKey: "task", recordId: current.record_id, version: 1 },
          { operation: "create", modelKey: "task", data: { name: "Independent Task" } },
        ] }) }, bindings);
        expect(bulk.status).toBe(200);
        const items = (await bulk.json<any>()).data.items;
        expect(items[0].error.code).toBe("RECURRENCE_CURRENT_TASK_DELETE_FORBIDDEN");
        expect(items[1].status).toBe("succeeded");
      }
    }
  });
  it("runs the exact staging Recurrence acceptance against real HTTP routes and migrated D1", async () => {
    const f = await fixture();
    const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
    const pem = (label: string, bytes: ArrayBuffer) => `-----BEGIN ${label}-----\n${btoa(String.fromCharCode(...new Uint8Array(bytes))).match(/.{1,64}/g)!.join("\n")}\n-----END ${label}-----`;
    const privateKey = pem("PRIVATE KEY", await crypto.subtle.exportKey("pkcs8", pair.privateKey));
    f.bindings.IDENTITY_PUBLIC_KEY = pem("PUBLIC KEY", await crypto.subtle.exportKey("spki", pair.publicKey));
    const now = Math.floor(Date.now() / 1000);
    const token = async (admin: boolean) => sign({ iss: "lifespace-identity", aud: "lifespace-core", sub: admin ? "svc_staging_smoke" : f.principal.id, azp: f.principal.clientId, principal_type: admin ? "service" : "user", scope: admin ? "models:manage" : "resources:read resources:write", iat: now, exp: now + 900, jti: crypto.randomUUID() }, privateKey, "RS256");
    const roots = f.bindings.IDENTITY!;
    f.bindings.IDENTITY = { fetch: async (url: any, init: any) => String(url).includes("/service-principals/") ? Response.json({ data: { active: true } }) : roots.fetch(url, init) } as unknown as Fetcher;
    const app = createApp();
    const result = await runRecurrenceSmoke({ marker: crypto.randomUUID().replaceAll("-", "").slice(0, 8), spaceId: f.spaceId,
      request: async (path: string, { method, body, role }: any) => {
        const response = await app.request(`http://test${path}`, { method, headers: { authorization: `Bearer ${await token(role === "admin")}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, f.bindings);
        return { status: response.status, payload: response.status === 204 ? null : await response.json() };
      },
      allowModel: async (key: string) => { await f.db.prepare("INSERT INTO application_model_access(application_id,model_key,max_access,created_by_type,created_by_id) VALUES(?,?,'write','user',?)").bind(f.principal.clientId, key, f.principal.id).run(); },
      tasksForPlan: async (id: string) => (await f.db.prepare("SELECT o.task_record_id id,r.version FROM recurrence_occurrences o JOIN resource_records r ON r.id=o.task_record_id WHERE o.plan_record_id=? AND r.space_id=? AND r.deleted_at IS NULL ORDER BY o.due_date,o.id").bind(id, f.spaceId).all()).results,
      cleanupAccess: async (key: string) => { await f.db.prepare("DELETE FROM application_model_access WHERE application_id=? AND model_key=?").bind(f.principal.clientId, key).run(); },
    });
    expect(result.completionSuccessor).toBe(true);
    const plan = await createGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel,
      { title: "Provenance", firstDue: "2026-11-01", repeat: completion });
    const [task] = await f.tasks(plan.id);
    const change = await f.db.prepare("SELECT id FROM resource_changes WHERE record_id=? AND operation='create'")
      .bind(task.record_id).first<{id: string}>();
    const history = async () => app.request(`http://test/api/v1/spaces/${f.spaceId}/changes/by-id/${change!.id}`,
      { headers: { authorization: `Bearer ${await token(false)}` } }, f.bindings);
    await updateGenericResource(f.bindings, f.fresh(), f.spaceId, f.planModel, plan.id, 1, { title: "Renamed" });
    const allowed = await history();
    expect(allowed.status).toBe(200);
    expect((await allowed.json<any>()).data.generationSource).toMatchObject({ sourceRecordId: plan.id, sourceRecordVersion: 1 });
    await f.db.prepare("DELETE FROM application_model_access WHERE application_id=? AND model_key=?")
      .bind(f.principal.clientId, f.modelKey).run();
    const limited = await history();
    expect(limited.status).toBe(200);
    expect((await limited.json<any>()).data).not.toHaveProperty("generationSource");
  });

});
