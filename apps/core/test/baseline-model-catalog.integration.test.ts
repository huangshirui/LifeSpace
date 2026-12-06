import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  ANNIVERSARY_MODEL_DEFINITION,
  ACTIVITY_MODEL_DEFINITION,
  GOAL_MODEL_DEFINITION,
  PERSON_PROFILE_MODEL_DEFINITION,
  HABIT_MODEL_DEFINITION,
  DAY_RECORD_MODEL_DEFINITION,
  EVENT_MODEL_DEFINITION,
  PERSON_GROUP_MODEL_DEFINITION,
  TASK_MODEL_DEFINITION,
  WISH_MODEL_DEFINITION,
} from "../src/builtin-models";
import { validateDefinition } from "../src/model-registry";

type TestEnv = { DB: D1Database };

type PublishedDefinitionRow = {
  model_key: string;
  route_segment: string;
  version: number;
  definition_json: string;
  schema_hash: string;
  compatibility: string;
};

type HistoricalDefinitionRow = {
  version: number;
  state: string;
  definition_json: string;
  schema_hash: string;
};

const BASELINE_MODELS = [
  TASK_MODEL_DEFINITION,
  WISH_MODEL_DEFINITION,
  DAY_RECORD_MODEL_DEFINITION,
  EVENT_MODEL_DEFINITION,
  PERSON_GROUP_MODEL_DEFINITION,
  ANNIVERSARY_MODEL_DEFINITION,
  ACTIVITY_MODEL_DEFINITION,
  GOAL_MODEL_DEFINITION,
  PERSON_PROFILE_MODEL_DEFINITION,
  HABIT_MODEL_DEFINITION,
] as const;

const RELEASE_HISTORY = Object.freeze({
  task: Object.freeze({ previousVersion: 6, previousHash: "1fdfb9eb954382f3509cdca14431a7235cb1a954b8a6d425670a4150c8402837", previousRoute: "tasks", currentVersion: 13, currentCompatibility: "breaking" }),
  wish: Object.freeze({ previousVersion: 6, previousHash: "4d34e89df332b9b2c34549699e4210a3166db6eaddabe0ac59de5d4770c206c3", previousRoute: "wishes", currentVersion: 9, currentCompatibility: "breaking" }),
  day_record: Object.freeze({ previousVersion: 3, previousHash: "7793d9959277e45d9af52c6c71820040034f9c84ee487d8f0e6b00320e5c10aa", previousRoute: "day-records", currentVersion: 7, currentCompatibility: "breaking" }),
  event: Object.freeze({ previousVersion: 4, previousHash: "66832c4dae9fd9f99b1f4f49cfdb53e7c91a55512c0b3cf8b8cddaee2111f6c4", previousRoute: "events", currentVersion: 8, currentCompatibility: "breaking" }),
  person_group: Object.freeze({ currentVersion: 2, currentCompatibility: "compatible" }),
  anniversary: Object.freeze({ currentVersion: 2, currentCompatibility: "compatible" }),
  activity: Object.freeze({ currentVersion: 3, currentCompatibility: "compatible" }),
  goal: Object.freeze({ currentVersion: 3, currentCompatibility: "compatible" }),
  person_profile: Object.freeze({ currentVersion: 2, currentCompatibility: "compatible" }),
  habit: Object.freeze({ currentVersion: 3, currentCompatibility: "compatible" }),
});

const HISTORICAL_BASELINE_MODELS = [
  TASK_MODEL_DEFINITION,
  WISH_MODEL_DEFINITION,
  DAY_RECORD_MODEL_DEFINITION,
  EVENT_MODEL_DEFINITION,
] as const;

function withLegacySkip(definition: typeof TASK_MODEL_DEFINITION) {
  const previous = structuredClone(definition);
  previous.actions = { ...previous.actions, "skip-occurrence": {
    access: "write",
    guards: [
      { field: "status", op: "neq", value: "expired", errorCode: "TASK_EXPIRED", message: "Expired tasks are no longer actionable" },
      { field: "recurrenceOccurrenceId", op: "neq", value: null, errorCode: "ACTION_NOT_AVAILABLE", message: "Only generated Tasks have a recurrence occurrence" },
    ],
    set: { status: "cancelled", completedAt: null, completedByType: null, completedById: null },
  }};
  return previous;
}
function withoutTaskExpiry(definition: typeof TASK_MODEL_DEFINITION) {
  const previous = withLegacySkip(definition);
  delete previous.fields.expiresOn;
  previous.fields.status!.values = previous.fields.status!.values!.filter(value => value !== "expired");
  for (const action of Object.values(previous.actions ?? {}))
    action.guards = action.guards?.filter(guard => guard.errorCode !== "TASK_EXPIRED");
  return previous;
}

describe("canonical baseline Model Catalog", () => {
  it("matches the published Registry produced by a fresh migration chain", async () => {
    const db = (env as unknown as TestEnv).DB;
    const columns = await db.prepare("SELECT name FROM pragma_table_info('model_definitions')").all<{ name: string }>();
    expect(columns.results.map((column) => column.name)).toContain("route_segment");

    for (const canonical of BASELINE_MODELS) {
      const expected = await validateDefinition(canonical);
      expect(expected.valid, `${canonical.key} canonical definition must validate`).toBe(true);
      if (!expected.valid) continue;

      const release = RELEASE_HISTORY[canonical.key as keyof typeof RELEASE_HISTORY];
      const row = await db.prepare(`SELECT model_key,route_segment,version,definition_json,schema_hash,compatibility
          FROM model_definitions
          WHERE model_key=? AND state='published'`)
        .bind(canonical.key)
        .first<PublishedDefinitionRow>();

      expect(row, `${canonical.key} must have exactly one current published definition`).not.toBeNull();
      if (!row) continue;

      expect(row.model_key).toBe(canonical.key);
      expect(row.route_segment).toBe(canonical.key);
      expect(row.version).toBe(release.currentVersion);
      expect(row.schema_hash).toBe(expected.schemaHash);
      expect(row.compatibility).toBe(release.currentCompatibility);
      expect(JSON.parse(row.definition_json)).toEqual(expected.definition);
    }
  });

  it("publishes canonical labels with breaking semantics while preserving the previous model versions", async () => {
    const db = (env as unknown as TestEnv).DB;
    const expectedLabels: Record<string, string> = {
      task: "name", wish: "title", day_record: "name", event: "summary",
    };
    for (const canonical of BASELINE_MODELS.filter(model => model.key in expectedLabels)) {
      const label = { field: expectedLabels[canonical.key] };
      expect(canonical.referenceLabel).toEqual(label);
      // Assert the historical label publication itself, not the latest version's classification.
      const labelVersion = canonical.key === "task" ? 10 : RELEASE_HISTORY[canonical.key as keyof typeof RELEASE_HISTORY].currentVersion;
      const current = await db.prepare(
        "SELECT version,compatibility,definition_json FROM model_definitions WHERE model_key=? AND version=?",
      ).bind(canonical.key, labelVersion).first<{ version: number; compatibility: string; definition_json: string }>();
      expect(current?.compatibility).toBe("breaking");
      expect(JSON.parse(current!.definition_json).referenceLabel).toEqual(label);
      const historical = await db.prepare(
        "SELECT state,definition_json FROM model_definitions WHERE model_key=? AND version=?",
      ).bind(canonical.key, labelVersion - 1).first<{ state: string; definition_json: string }>();
      expect(historical?.state).toBe("superseded");
      const withoutLabel = canonical.key === "task" ? withoutTaskExpiry(canonical) : structuredClone(canonical);
      delete withoutLabel.referenceLabel;
      if (canonical.key === "task") withoutLabel.query!.filterable = withoutLabel.query!.filterable!.filter(field => field !== "subject");
      expect(JSON.parse(historical!.definition_json)).toEqual(withoutLabel);
    }
  });

  it("keeps previous Baseline definitions and changes descriptions only", async () => {
    const db = (env as unknown as TestEnv).DB;
    const strip = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(strip);
      if (value && typeof value === "object") return Object.fromEntries(
        Object.entries(value).filter(([key]) => key !== "description").map(([key, val]) => [key, strip(val)]));
      return value;
    };
    for (const definition of BASELINE_MODELS.filter(model =>
      ["person_group", "anniversary", "goal", "person_profile", "habit"].includes(model.key))) {
      const release = RELEASE_HISTORY[definition.key as keyof typeof RELEASE_HISTORY];
      const previous = await db.prepare("SELECT state,definition_json FROM model_definitions WHERE model_key=? AND version=?")
        .bind(definition.key, release.currentVersion - 1)
        .first<{ state: string; definition_json: string }>();
      expect(previous?.state).toBe("superseded");
      expect(strip(JSON.parse(previous!.definition_json))).toEqual(strip(definition));
      expect(definition.description.length).toBeLessThanOrEqual(180);
      for (const field of Object.values(definition.fields))
        if (field.description) expect(field.description.length).toBeLessThanOrEqual(160);
    }
  });

  it("preserves Task v10 and adds only subject filtering in v11", async () => {
    const db = (env as unknown as TestEnv).DB;
    const previous = await db.prepare("SELECT state,definition_json,schema_hash,compatibility FROM model_definitions WHERE model_key='task' AND version=10")
      .first<{ state: string; definition_json: string; schema_hash: string; compatibility: string }>();
    expect(previous?.state).toBe("superseded");
    expect(previous?.compatibility).toBe("breaking");
    expect(previous?.schema_hash).toBe("c1aac009972a2c5676f07ce9df610bb089569abb7c0792ead3cca4c35bb293d4");
    const prior = withoutTaskExpiry(TASK_MODEL_DEFINITION);
    prior.query!.filterable = prior.query!.filterable!.filter(field => field !== "subject");
    expect(JSON.parse(previous!.definition_json)).toEqual(prior);
    expect(TASK_MODEL_DEFINITION.query!.filterable).toContain("subject");
  });

  it("preserves the immutable Task v11 contract before publishing expiry", async () => {
    const db = (env as unknown as TestEnv).DB;
    const row = await db.prepare("SELECT state,definition_json,schema_hash FROM model_definitions WHERE model_key='task' AND version=11")
      .first<HistoricalDefinitionRow>();
    expect(row?.state).toBe("superseded");
    expect(row?.schema_hash).toBe("c60cf0857c9e5026ed50debfea59956989fca30d8aac98e40dc4bdd2e31030a0");
    expect(JSON.parse(row!.definition_json)).toEqual(withoutTaskExpiry(TASK_MODEL_DEFINITION));
  });

  it("preserves the immutable Task v12 publication while removing skip-occurrence in v13", async () => {
    const db = (env as unknown as TestEnv).DB;
    const row = await db.prepare("SELECT state,definition_json,schema_hash FROM model_definitions WHERE model_key='task' AND version=12").first<HistoricalDefinitionRow>();
    expect(row?.state).toBe("superseded");
    expect(row?.schema_hash).toBe("75677c58e09aa9c2015c02f898e58855a203e3325c5a097931e73947a310d001");
    expect(JSON.parse(row!.definition_json)).toEqual(withLegacySkip(TASK_MODEL_DEFINITION));
    expect(Object.keys(TASK_MODEL_DEFINITION.actions ?? {}).sort()).toEqual(["cancel","complete","reopen"]);
  });

  it("preserves Activity v2 and publishes the additive lifecycle", async () => {
    const db = (env as unknown as TestEnv).DB;
    const previous = await db.prepare("SELECT state,definition_json,schema_hash FROM model_definitions WHERE model_key='activity' AND version=2")
      .first<{ state: string; definition_json: string; schema_hash: string }>();
    expect(previous?.state).toBe("superseded");
    expect(previous?.schema_hash).toBe("4fc8e1508b90e26f69ce5612d5291250bf87b5032431df4f54dfb15ef896c67c");
    const prior = structuredClone(ACTIVITY_MODEL_DEFINITION);
    delete prior.fields.status;
    prior.query!.filterable = prior.query!.filterable!.filter(field => field !== "status");
    delete prior.defaults;
    delete prior.actions;
    expect(JSON.parse(previous!.definition_json)).toEqual(prior);
  });

  it("keeps the pre-0.32 route-bearing versions immutable as superseded evidence", async () => {
    const db = (env as unknown as TestEnv).DB;

    for (const canonical of HISTORICAL_BASELINE_MODELS) {
      const release = RELEASE_HISTORY[canonical.key as keyof typeof RELEASE_HISTORY] as {
        previousVersion: number;
        previousHash: string;
        previousRoute: string;
      };
      const historical = await db.prepare(`SELECT version,state,definition_json,schema_hash
          FROM model_definitions
          WHERE model_key=? AND version=? AND schema_hash=?`)
        .bind(canonical.key, release.previousVersion, release.previousHash)
        .first<HistoricalDefinitionRow>();

      expect(historical, `${canonical.key} pre-0.32 version must remain stored`).not.toBeNull();
      if (!historical) continue;

      expect(historical.state).toBe("superseded");
      expect(historical.version).toBe(release.previousVersion);
      expect(historical.schema_hash).toBe(release.previousHash);
      const stored = JSON.parse(historical.definition_json) as { key?: string; route?: string };
      expect(stored.key).toBe(canonical.key);
      expect(stored.route).toBe(release.previousRoute);
    }
  });
});
