import test from "node:test";
import assert from "node:assert/strict";
import { runRecurrenceSmoke } from "./recurrence-staging-smoke.mjs";

function fixture(failCompletion = false) {
  let completed = false, cancelled = false, version = 1, stopped = false, accessRemoved = false, visibilityReady = false;
  const deleted = [], calls = [];
  return { deleted, calls, stopped: () => stopped, accessRemoved: () => accessRemoved,
    args: { marker: "synthetic", spaceId: "spc_synthetic", allowModel: async () => {}, waitForModelVisibility: async key => { calls.push({ path: `wait:${key}`, method: "WAIT" }); visibilityReady = true; }, cleanupAccess: async () => { accessRemoved = true; }, tasksForPlan: async () => [{ id: "rec_task_first", version: completed ? 2 : 1 }, ...(completed ? [{ id: "rec_task_next", version: cancelled ? 2 : 1 }] : []), ...(cancelled ? [{ id: "rec_task_after_cancel", version: 1 }] : [])],
      async request(path, { method, body }) {
        calls.push({ path, method, body });
        const reply = (status, data, code) => ({ status, payload: { data, error: { code } } });
        if (path.endsWith("/model-admin/models")) return reply(201, {});
        if (path.includes("/_discovery/")) { assert.equal(visibilityReady, true, "visibility barrier must run before discovery"); return reply(200, { capabilityBindings: { recurrence: { ruleField: "repeat", targetModel: "task" } } }); }
        if (path.endsWith("/retire") || method === "DELETE") { deleted.push(path); return reply(204); }
        if (path.endsWith("/actions/complete")) { if (failCompletion) return reply(503, null, "IDENTITY_UNAVAILABLE"); completed = true; return reply(200, { id: "rec_task_first", version: 2, status: "completed" }); }
        if (path.endsWith("/actions/cancel")) { cancelled = true; return reply(200, { id: "rec_task_next", version: 2, status: "cancelled" }); }
        if (path.endsWith("/changes?recordId=rec_task_first")) return reply(200, { items: [{ id: "chg_first", operation: "create" }] });
        if (path.endsWith("/changes/by-id/chg_first")) return reply(200, { generationSource: {
          mechanism: "recurrence", sourceModelKey: "smoke_repeat_synthetic", sourceRecordId: "rec_plan",
          sourceRecordVersion: 1, occurrenceId: "rco_first", scheduleRevision: 1,
        } });
        if (path.includes("/models/task/")) return reply(200, { id: "rec_task_first", name: "Synthetic recurrence synthetic", version: 1, recurrenceOccurrenceId: "rco_first" });
        if (method === "PATCH") { version++; if (body.repeat === null) stopped = true; return reply(200, { id: "rec_plan", version, status: "paused" }); }
        return reply(201, { id: "rec_plan", version });
      },
    },
  };
}
test("staging Recurrence waits for Registry visibility before enrollment and clears rule before deleting Tasks", async () => {
  const f = fixture(); const result = await runRecurrenceSmoke(f.args);
  assert.equal(result.identityRootProjection, true); assert.equal(result.cancellationSuccessor, true); assert.equal(f.stopped(), true); assert.equal(f.accessRemoved(), true);
  assert.ok(f.calls.findIndex(c => c.path.endsWith("/changes/by-id/chg_first")) < f.calls.findIndex(c => c.path.endsWith("/actions/complete")));
  assert.equal(f.deleted.filter(path => path.includes("/models/task/")).length, 3);
  assert.ok(f.calls.findIndex(c => c.method === "WAIT") < f.calls.findIndex(c => c.path.includes("/_discovery/")));
  assert.ok(f.calls.findIndex(c => c.body?.repeat === null) < f.calls.findIndex(c => c.method === "DELETE"));
});
test("unavailable live Identity projection fails acceptance with the failing URL and cleans the enrolled synthetic Plan", async () => {
  const f = fixture(true); await assert.rejects(runRecurrenceSmoke(f.args), /POST .*\/actions\/complete.*IDENTITY_UNAVAILABLE/);
  assert.equal(f.stopped(), true); assert.equal(f.accessRemoved(), true);
  assert.equal(f.calls.filter(c => c.path.endsWith("/actions/complete")).length, 1);
});
