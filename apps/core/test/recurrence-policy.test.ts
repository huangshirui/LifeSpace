import { describe, expect, it } from "vitest";
import { resolveRecurrencePolicy, validateRecurrenceCapability, type RecurrenceCapabilityDefinition, type RecurrencePolicy } from "../src/recurrence-definition";
import { recurrenceExpiresOn, selectCalendarGeneration, type CalendarGenerationInput } from "../src/recurrence-policy";
import type { RecurrenceRule } from "../src/recurrence-rule";
import type { FieldDefinition } from "../src/model-definition";

const calendar = { mode: "calendar", frequency: "daily", interval: 1 } as const;
const completion = { mode: "after_completion", interval: { value: 1, unit: "month" } } as const;
const legacy: RecurrenceCapabilityDefinition = { ruleField: "repeat", firstDueDateField: "start", statusField: "state", task: { nameField: "label" } };
const binding: RecurrenceCapabilityDefinition = { ...legacy, targetModel: "task", generateAheadDaysField: "lead", expireAfterDaysField: "grace", allowAccumulationField: "backlog" };
const policy: RecurrencePolicy = { generateAheadDays: 30, expireAfterDays: null, allowAccumulation: true };
const select = (overrides: Partial<CalendarGenerationInput> = {}) => selectCalendarGeneration({
  rule: calendar, firstDueDate: "2026-11-01", cursorDate: null, today: "2026-12-06",
  endDate: null, policy, capacity: 20, pendingCount: 0, futureDueDate: null, ...overrides,
});

describe("Recurrence policy bindings", () => {
  it("reads business values through arbitrary source-field names, with identical defaults for old and new bindings", () => {
    expect(resolveRecurrencePolicy(binding, { lead: 90, grace: 0, backlog: true }, calendar)).toEqual({ generateAheadDays: 90, expireAfterDays: 0, allowAccumulation: true });
    expect(resolveRecurrencePolicy(binding, {}, calendar)).toEqual({ generateAheadDays: 0, expireAfterDays: null, allowAccumulation: false });
    expect(resolveRecurrencePolicy(legacy, {}, calendar)).toEqual({ generateAheadDays: 0, expireAfterDays: null, allowAccumulation: false });
    expect(resolveRecurrencePolicy(legacy, {}, completion)).toEqual({ generateAheadDays: 0, expireAfterDays: null, allowAccumulation: false });
  });

  it("rejects invalid values and incompatible completion-based policies", () => {
    for (const data of [{ lead: -1 }, { lead: 1.5 }, { lead: 3651 }, { grace: -1 }, { grace: "0" }, { backlog: 1 }]) {
      expect(() => resolveRecurrencePolicy(binding, data, calendar)).toThrow();
    }
    for (const data of [{ lead: 1 }, { grace: 0 }, { backlog: true }]) {
      expect(() => resolveRecurrencePolicy(binding, data, completion)).toThrow();
    }
  });

  it("validates a generic source model and restricts the declared target to task", () => {
    const fields = {
      repeat: { type: "recurrence_rule" }, start: { type: "date" },
      state: { type: "enum", values: ["active", "paused"] }, label: { type: "string" },
      lead: { type: "integer" }, grace: { type: "integer", nullable: true }, backlog: { type: "boolean" },
    } as Record<string, FieldDefinition>;
    expect(validateRecurrenceCapability(binding, fields).definition).toEqual(binding);
    expect(validateRecurrenceCapability(legacy, fields).definition).toEqual(legacy);
    expect(validateRecurrenceCapability({ ...binding, targetModel: "other" }, fields).issues.length).toBeGreaterThan(0);
    const { targetModel: _target, ...missingTarget } = binding;
    expect(validateRecurrenceCapability(missingTarget, fields).issues.some(issue => issue.path.endsWith("targetModel"))).toBe(true);
    expect(validateRecurrenceCapability({ ...binding, generateAheadDaysField: "label" }, fields).issues.length).toBeGreaterThan(0);
    expect(validateRecurrenceCapability({ ...binding, generateAheadDaysField: "grace" }, fields).issues.length).toBeGreaterThan(0);
  });
});

describe("Recurrence calendar generation selection", () => {
  it("does not backfill before enrollment; permits today plus only the next future occurrence", () => {
    expect(select()).toEqual({ dates: ["2026-12-06", "2026-12-07"], cursorDate: "2026-12-08", nextMaterializeDate: "2026-12-07" });
  });

  it("does not create a more distant occurrence when the future slot is occupied", () => {
    expect(select({ cursorDate: "2026-12-08", futureDueDate: "2026-12-07" })).toEqual({ dates: [], cursorDate: "2026-12-08", nextMaterializeDate: "2026-12-07" });
  });

  it("allows due obligations to accumulate while bounding each recovery batch", () => {
    expect(select({ cursorDate: "2026-12-01", capacity: 2 })).toEqual({ dates: ["2026-12-01", "2026-12-02"], cursorDate: "2026-12-03", nextMaterializeDate: "2026-12-06" });
  });

  it("does not accumulate when a prior Task is pending", () => {
    expect(select({ cursorDate: "2026-12-01", pendingCount: 1, policy: { ...policy, allowAccumulation: false } })).toEqual({ dates: [], cursorDate: "2026-12-06", nextMaterializeDate: "2026-12-07" });
    expect(select({ cursorDate: "2026-12-06", policy: { ...policy, allowAccumulation: false } }).dates).toEqual(["2026-12-06"]);
  });
  it("does not recover already-expired periods after a scheduler outage", () => {
    const sameDayExpiry = { generateAheadDays: 0, expireAfterDays: 0, allowAccumulation: false };
    expect(select({ cursorDate: "2026-12-01", policy: sameDayExpiry })).toEqual({
      dates: ["2026-12-06"], cursorDate: "2026-12-07", nextMaterializeDate: "2026-12-07",
    });
    const shortGrace = { generateAheadDays: 30, expireAfterDays: 3, allowAccumulation: true };
    expect(select({ cursorDate: "2026-12-01", policy: shortGrace })).toEqual({
      dates: ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"],
      cursorDate: "2026-12-08", nextMaterializeDate: "2026-12-07",
    });
  });

  it("waits for an already-generated future occurrence when a non-accumulating Task is pending", () => {
    const nonAccumulating = { generateAheadDays: 30, expireAfterDays: null, allowAccumulation: false };
    expect(select({ pendingCount: 1, futureDueDate: "2026-12-10", policy: nonAccumulating }).nextMaterializeDate).toBe("2026-12-10");
  });

  it("generates only today's occurrence with zero lead, with inclusive expiry", () => {
    const dailyPolicy = { generateAheadDays: 0, expireAfterDays: 0, allowAccumulation: false };
    expect(select({ policy: dailyPolicy }).dates).toEqual(["2026-12-06"]);
    expect(recurrenceExpiresOn("2026-12-06", dailyPolicy)).toBe("2026-12-06");
    expect(recurrenceExpiresOn("2026-12-31", { ...dailyPolicy, expireAfterDays: 3 })).toBe("2027-01-03");
    expect(recurrenceExpiresOn("2026-12-06", policy)).toBeNull();
  });

  it("uses the selected weekday for weekly recovery with expiry and no accumulation", () => {
    const weekly: Extract<RecurrenceRule, { mode: "calendar" }> = {
      mode: "calendar", frequency: "weekly", interval: 1, weekdays: ["SU"],
    };
    const explicit = { generateAheadDays: 0, expireAfterDays: 1, allowAccumulation: false };
    const generated = select({ rule: weekly, policy: explicit });
    expect(generated.dates).toEqual(["2026-12-06"]);
    expect(recurrenceExpiresOn(generated.dates[0]!, explicit)).toBe("2026-12-07");
    expect(select({ rule: weekly, policy: explicit, today: "2026-12-13", cursorDate: "2026-12-07", pendingCount: 1 }).dates).toEqual([]);
  });

  it("schedules the next eligible monthly/yearly generation date instead of polling daily", () => {
    const monthly: Extract<RecurrenceRule, { mode: "calendar" }> = {
      mode: "calendar", frequency: "monthly", interval: 1, monthDays: [5],
    };
    const yearly: Extract<RecurrenceRule, { mode: "calendar" }> = {
      mode: "calendar", frequency: "yearly", interval: 1, dates: [{ month: 1, day: 15 }],
    };
    const noLead = { generateAheadDays: 0, expireAfterDays: null, allowAccumulation: true };
    expect(select({ rule: monthly, firstDueDate: "2026-11-05", cursorDate: "2026-12-06", policy: noLead }))
      .toMatchObject({ dates: [], nextMaterializeDate: "2027-01-05" });
    expect(select({ rule: yearly, firstDueDate: "2026-01-15", policy: noLead }))
      .toMatchObject({ dates: [], nextMaterializeDate: "2027-01-15" });
    expect(select({ rule: yearly, firstDueDate: "2026-01-15", policy: { ...noLead, generateAheadDays: 30 } }))
      .toMatchObject({ dates: [], nextMaterializeDate: "2026-12-16" });
  });

  it("does not materialize beyond the end date, or when batch capacity is exhausted", () => {
    expect(select({ endDate: "2026-12-06" })).toEqual({ dates: ["2026-12-06"], cursorDate: "2026-12-07", nextMaterializeDate: null });
    expect(select({ capacity: 0 }).dates).toEqual([]);
  });

  it("respects the original calendar phase for annual and monthly obligations", () => {
    const yearly: Extract<RecurrenceRule, { mode: "calendar" }> = { mode: "calendar", frequency: "yearly", interval: 1, dates: [{ month: 1, day: 15 }] };
    expect(select({ rule: yearly, policy: { ...policy, generateAheadDays: 90, allowAccumulation: false } }).dates).toEqual(["2027-01-15"]);
    const monthly: Extract<RecurrenceRule, { mode: "calendar" }> = { mode: "calendar", frequency: "monthly", interval: 1, monthDays: [5] };
    expect(select({ rule: monthly, cursorDate: "2026-11-01", policy: { ...policy, generateAheadDays: 90 } }).dates).toEqual(["2026-11-05", "2026-12-05", "2027-01-05"]);
  });
});
