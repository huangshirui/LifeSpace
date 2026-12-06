# Recurrence / 通用计划到任务生成

Development contract for #338; not a production release claim. Recurrence is Shared World (durable Plan/Task/occurrence), supported by Semantics and governed Change. It serves Space Boundary, Durable Shared Reality, Bounded Authority and Governed Change. Temporal `cycle` remains a separate time-state/history capability and creates no Task.


## Next-task policy enhancement / 周期任务生成策略（#697，开发中）

This section defines the candidate behavior for #697. It supersedes the rolling-window behavior below only after the complete implementation, migration, contract and acceptance gates converge. It is not a production release claim.

- Recurrence is a model-agnostic platform capability; any eligible native source Model may opt in. TaskPlan has no special Kernel status. The source Model declares the generation target and field mappings; only `task` is accepted in this release. No generalized expression or mapping engine is introduced.
- Keep the existing `recurrence_rule` field semantics. Add optional declared field bindings `generateAheadDaysField` (integer, 0..3650), `expireAfterDaysField` (nullable integer, 0..3650), and `allowAccumulationField` (boolean). `targetModel` may be omitted only by legacy definitions; any new explicit policy binding must declare `targetModel: "task"`. Business parameter values live in source records. No literal policy values are embedded in the capability binding.
- All source models, including previously published definitions without policy bindings, use the same defaults: missing generation lead is 0 days, missing/null expiry means no automatic expiry, and missing accumulation is false. Old binding shapes remain readable but do not retain the old rolling-window behavior. Completion-based rules generate the next Task immediately following completion or cancellation, never accumulate and do not set a Recurrence-derived expiry date; Task's independently editable expiry is unaffected. Non-neutral policy values on completion-based records are rejected.
- Calendar: earliest eligible occurrence is processed in date order. Generation becomes eligible at dueDate minus lead days, interpreted in Space timezone. At most one occurrence with a due date strictly after the current local date may be pre-generated; this limit is independent of accumulation and must not be bypassed by completing/cancelling a future Task. When accumulation is disabled, automatic generation is blocked while a pending Task from that source exists; blocked dates that pass are skipped rather than backfilled. A legitimate Task reopen may leave multiple pending records; accumulation does not constrain the reopen Action and does not cancel other Tasks. On initial enrollment do not generate dates before enrollment; a live schedule's cursor supports bounded recovery after missed scheduler invocations. If expiry is configured, recovery skips candidate dates whose inclusive expiry date is already before today; a null expiry retains unexpired overdue obligations for bounded recovery. Existing rule calendar phase remains anchored at firstDueDate.
- Expiry: Recurrence calculates the Task's initial expiresOn as dueDate + expireAfterDays (inclusive last execution date), or null. Task independently owns this writable optional date, including manual Tasks. At create or explicit date change, the Task runtime resolves the next local midnight using the Space timezone and stores a derived, indexed expiry instant in the same governed transaction. Source edits do not change existing Task dates. Task expires at that recorded boundary; an expired Task is not actionable. Task's automatic expiry does not depend on the source, occurrence, enrolled authority or Identity availability. If an occurrence exists, synchronize its outcome atomically with the Task Change; this does not advance a completion-based schedule.
- Generation provenance: the generated record's create Change must independently retain the mechanism, source model key, source record ID and version, occurrence ID and schedule revision. Preserve Principal/Actor/Application attribution separately. Retain generated_from as the semantic relation, not the only historical evidence. No backfill of prior Changes; do not copy unnecessary business values into provenance.
- Do not migrate historical business records or delete old tasks/occurrences. Add only necessary schema/contract changes, preserving all history. Before release verify remaining active legacy sources and stop deployment on incompatible preexisting state until a separate resolution is approved.
- When no occurrence is currently eligible, compute the next calendar date directly (including weekly/monthly/yearly rules) and schedule at dueDate minus lead days; do not poll daily while an idle Plan waits outside its generation window. A non-accumulating Plan with a pending Task and no pre-generated future slot retains a bounded daily wake so an early completion, expiry or deletion cannot be missed; a known future slot sleeps until its due date. Continue set-wise current authority checks, indexed bounded scheduling, atomic Task/occurrence/relation/Change commits, optimistic guards, stable uniqueness, and explicit Task cancellation and independent Plan termination behavior. Test with arbitrary ordinary source models and all seven Blueprint cases; update consumers, reproducible contracts, and release evidence before deployment.

## Model binding / 模型绑定

An ordinary Plan-like model opts in through declared fields, without domain-model dispatch:

```json
{
  "capabilities": {
    "recurrence": {
      "ruleField": "recurrence",
      "firstDueDateField": "firstDueDate",
      "statusField": "status",
      "endDateField": "endDate",
      "task": {
        "nameField": "name",
        "descriptionField": "instructions",
        "subjectField": "subjectPersonId",
        "assigneePersonField": "assignees"
      }
    }
  }
}
```

`ruleField: recurrence_rule`, `firstDueDateField: date`, `statusField: enum` containing `active/paused`; any other status stops new materialization. `endDateField: date` is optional. Task title is string/text, description is optional string/text, subject is optional person/record/entity_ref, assignee is optional person/person_list. Business values remain model fields; metadata only assigns roles. A non-null rule requires firstDueDate; startDate never substitutes for it. End date must not precede firstDueDate. The generated `task` target cannot itself opt in as a Plan.

No HealthRegimen, MaintenancePlan or other new ordinary model is made a baseline by this feature. They can be published normally with this binding.

## Rules / 周期规则

```json
{"mode":"calendar","frequency":"daily","interval":1}
{"mode":"calendar","frequency":"weekly","interval":2,"weekdays":["MO","WE"]}
{"mode":"calendar","frequency":"monthly","interval":1,"monthDays":[1,31]}
{"mode":"calendar","frequency":"yearly","interval":1,"dates":[{"month":2,"day":29}]}
{"mode":"after_completion","interval":{"value":30,"unit":"day"}}
```

Values are closed, canonical structured objects. Intervals are positive integers bounded at 10000. Empty/duplicate selection arrays, unknown properties, impossible yearly month/day pairs and Cron/code are rejected. Week starts Monday. Interval phase starts with the calendar period containing firstDueDate. For example Wednesday 2026-10-14 + every two weeks on Monday first produces 2026-10-26. Calendar month-day 31 skips February/April; yearly February 29 skips non-leap years. Completion month/year arithmetic clamps: January 31 + one month = February 28; February 29 + one year = February 28.

Task dueDate remains date-only. Completion or cancellation instant is converted to a date in the current Space timezone. The rule does not store firstDueDate or a timezone. Hourly/time-of-day recurrence, holiday calendars, nth weekdays and condition/external-event triggers are outside V1.

## Runtime and lifecycle / 运行与生命周期

- Calendar occurrence dates are independent of Task completion. New sources preserve their firstDueDate calendar phase without backfilling before enrollment. Generation obeys the lead, expiry and accumulation policies above; persisted cursors resume eligible remaining work. Existing occurrences/history are never recomputed.
- Completion-based Plans materialize the first Task at firstDueDate. Successful `complete` advances from the actual completion date; `cancel` advances from the actual cancellation date without recording completion. Both act only on the current Task. Overdue Tasks do not jump. To stop subsequent generation, pause or terminate the source Plan (e.g. TaskPlan.retire); cancel does not change the Plan's lifecycle. Stop the Plan before cancelling if no new successor should be created. The redundant `skip-occurrence` caller Action is removed in #702.
- Completion or cancellation, successor Task, generated_from, governed Changes and cursor/occurrence state commit in one D1 transaction. Stable database uniqueness and optimistic state guards reject concurrent duplicate advancement. Reopening an older Task does not reclaim the cursor or create a second successor.
- Pausing retains existing Tasks and stops new generation. Completing or cancelling while paused records the anchor without creating a successor. Resume retains a current unfinished Task; otherwise it creates the next Task, clamping a past candidate to the resume date. Calendar resume skips paused history and preserves already materialized future Tasks.
- Rule/firstDueDate edits and changes to explicit generation policy or Task field-role bindings cancel unfinished future Tasks from the old revision, preserve due/completed history, increment scheduling revision and create replacement occurrences under the new policy. Existing Tasks retain their initially assigned `expiresOn`; changing source `expireAfterDays` never rewrites their deadline, but explicit authorized Task edits can change or clear it. Legacy bindings without explicit policy fields retain their old two-value schedule fingerprint to avoid unnecessary state revision; generation uses the same new defaults as all other bindings. Removing the rule cancels future unfinished generated Tasks and stops scheduling. EndDate stops generation beyond it; already materialized Tasks remain independent records.
- Task title/description/subject/assignees are copied at generation. Task.subject is a first-class Person/Record entity_ref; generated_from is the existing Semantic Relation. The read-only immutable recurrenceOccurrenceId lets ordinary Task completion avoid any recurrence query.
- The current completion-based Task cannot be deleted while its occurrence is active/cancelled. Complete or cancel to advance an active Plan. If the occurrence remains current (e.g. paused or terminated Plan), remove the Plan rule before deletion. Deletion itself never advances a cycle. A database guard enforces this for single, atomic Batch and non-atomic Batch deletion, including concurrent completion. Historical and calendar Tasks remain independently deletable. 删除当前任务不能静默推进或留下不可操作的游标。

## Authority / 权限与内部执行

Enrolling or materially replacing a recurring intent requires current Plan write and Task write through the calling Application and selected Delegation, when represented. One selected Delegation must cover both accesses; a Space-scoped Delegation can do this. Record/model-scoped Delegations cannot silently expand to the Task collection. User/Service/Agent roots are supported; Device roots are outside this Identity projection.

Enrollment stores only the verified Root Principal, Application and a bounded scope ceiling. No credential, JWT or short-lived dlg is saved. Expiry/revocation of the original invocation credential is not the cancellation mechanism for an already-authorized durable Plan. Pause/remove the rule, revoke current Membership/Data Grant/Application Model Access, or disable the enrolled Root/Application to stop generation. For represented User/Agent enrollment the durable Root remains User; replacement of that originating Actor does not replace the User's Plan.

Every generating request/rolling batch performs one set-wise Identity call for current Root/Application status and scope ceilings, plus set-wise current Core Authority and model Policy checks. Current Core Space/Membership/Grant/Application access is checked again inside the generation commit guard. Identity failure fails closed. There is no positive authority cache across requests. The service Actor is `svc_lifespace_recurrence`; its unforgeable in-process context is issued only by the recurrence engine. HTTP bodies/JWT claims cannot manufacture that internal exemption. Each committed Change preserves Root Principal, internal Actor and Application.

If successor generation is denied, an active completion-based complete/cancel transaction fails as a whole; it does not partly complete and create an unauthorized Task. Pausing the Plan allows completion or cancellation to record the anchor without generating a successor.

## Scheduling and performance / 调度与性能

Core's existing Scheduled handler drains bounded indexed work. The batch selects the oldest due Space and at most 20 due Plans in that Space, preserving the existing one-Space mutation boundary. Global and Space-local next_materialize_at indexes prevent full-plan scans; this instant derives from a local date boundary, so UTC polling does not starve other timezones. Active future occurrences use a partial plan/date index; current/history lookups use stable IDs.

`RECURRENCE_WINDOW_DAYS` no longer controls generation. The declared source record policy determines the generation lead, with a zero-day default for all models. One invocation materializes at most 20 Tasks across the selected Plans. Mixed batches reserve completion-based first/successor Task slots before expanding calendar windows. Persisted cursor/state revisions make bounded continuation/retry recoverable. Same-root generated Changes share a batch ChangeSet/event envelope. Different roots retain distinct attribution groups; application notification aggregation stays downstream.

Regression budgets: hot 20-Plan User JWT/Service Token path <=8 Core D1 RTT; represented opaque Agent <=9 (one bounded chain-resolution RTT). One current-root Identity call per request/batch, plus one credential introspection for each opaque authenticated request. Indexed rolling one-Space batch <=8 Core D1 RTT. The 1000 parked-Plan fixture reads <1000 D1 rows; this is a fixture-specific guard, not a universal rows-read SLA. Ordinary Runtime/Temporal paths retain their existing gates.

## Contract and rollout / 契约与发布

Kernel development version 0.51.0 exposes the new field types, structured valueSchema and Recurrence bindings in Space/configuration semantic Discovery. Immutable Model Contracts carry the full schemas, conditional creation constraint, binding metadata and Task lifecycle Actions. Generic n8n/MCP/Agent/UI consumers should read these projections, not infer field names or implement their own scheduler. Strict generated consumers must pin compatible new Kernel/Model revisions; production pins remain unchanged until release.

Preserve the canonical release order: apply additive Core migration 0057 and deploy Core first, then migrate/deploy Identity 0.12.0. Until Identity's internal recurrence-roots projection (classified Candidate Internal) is available, Recurrence activation/completion that requires generation and background rolling fail closed without committing partial work. Existing outbox dispatch still runs if rolling fails; the Scheduled invocation retains the failure for observability. Accept Recurrence only after both services converge and the live generation path succeeds. Existing Task fields/data and historical Model/Change records are retained. Do not remove migration 0057 on rollback; pause Plans and roll back the Worker. Exact-candidate staging and real deployed JWT/Service/Agent latency measurements remain required release gates, and production documentation advances only after successful production deployment. The repository owner must manually start the canonical staging/production workflows from main; CI does not dispatch them.

## Candidate rollout / #697 发布门禁

- Core Kernel 0.62.0 adds optional generation evidence to the single Change detail response; collection shape stays unchanged. Current source Model/Record read authority and policy are required to see provenance. Removing that access hides it without deleting stored evidence.
- Schema 93 adds optional Create Change evidence. Schema 94 extends the closed Task and occurrence lifecycle constraints, publishing a new Task Model Definition. It preserves existing rows, record versions, old definitions and prior Change evidence verbatim; no expiry is inferred for existing Tasks and nothing is backfilled or deleted. Consumers must tolerate the new Task `expired` state and the optional writable `expiresOn` date before enabling expiry in real models.
- Schema 95 publishes Task v13 as a breaking Model Definition revision removing `skip-occurrence`. The Kernel API shape and TaskPlan field bindings are unchanged; preserve historical definitions, Changes, occurrence outcomes and previously stopped plans. No historical data rewrite or automatic restart. Generic consumers rediscover Actions; dedicated callers remove the obsolete operation.
- Scheduled Task expiry is an independent indexed, bounded same-Space job, running before Recurrence at the existing 15-minute cadence. It acts only on live pending Tasks with a committed due expiry, using the platform's narrow internal `svc_lifespace_task_expiry` Principal/Actor, not the source's enrolled authority or the Task creator's authority. No HTTP credential or general record-write permission is granted. It checks the live Space, due schedule, pending status and optimistic Record version at commit; it records the governed `expire` Action Change and synchronizes an existing occurrence, atomically. `expire` is not a caller action. Completed/cancelled Tasks are not auto-expired; no expiry date means no automatic expiry. A Task cannot be completed or reopened after its committed expiry boundary even before the sweep. Task field writes use normal Task authority. No historical schedule backfill. Existing valid Reopen actions remain separate from accumulation control.
- Snapshot the exact candidate and validate Registry and current legacy sources in each target environment. Run fresh and populated migration checks, the Staging smoke, consumer checks and an actual scheduled expiry check before production. Owner-only environment workflows remain unchanged. Do not use production documentation as proof of prerelease behavior.
