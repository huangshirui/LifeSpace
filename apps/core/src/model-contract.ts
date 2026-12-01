import { hasEncryptedText } from "./encrypted-mutation";
import { MAX_ENCRYPTED_TEXT_WIRE_LENGTH } from "./field-encryption";
import { recurrenceRuleSchema } from "./recurrence-rule";
import { entityRefSchema } from "./entity-ref";
import { locationValueSchema } from "./location-value";
import { fileRefListSchema } from "./file-ref";
import { applySemanticRelationContract } from "./semantic-relation-model-contract";
import { calendarViewingWindowSemanticQuery } from "./calendar-query-semantics";
import { canonicalQueryContractSchemas } from "./canonical-query-contract";
import type { FieldDefinition, ModelDefinition } from "./model-definition";
import type { PublishedModel } from "./model-registry";
import { referenceLabelSemantic } from "./reference-label";
import { genericComparisonFieldSemantics } from "./query-semantics";
import { addContentContract, contentEnabled, contentSchemas } from "./content-model-contract";

export type JsonSchema = Record<string, unknown>;
export type OpenApiDocument = Record<string, unknown>;

export type ModelContractSnapshot = {
  id: string;
  hash: string;
  manifest: {
    kind: "lifespace-model-contract";
    models: Array<{ key: string; version: number; schemaHash: string }>;
  };
  openapi: OpenApiDocument;
  jsonSchema: JsonSchema;
};

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object") return value;
  const object = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(object).sort().map((key) => [key, canonicalize(object[key])]));
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function nullable(schema: JsonSchema, field: FieldDefinition): JsonSchema {
  if (!field.nullable) return schema;
  return { anyOf: [schema, { type: "null" }] };
}

function relationMetadata(field: FieldDefinition): JsonSchema | null {
  switch (field.type) {

    case "person":
      return { targetModel: "person", cardinality: "one" };
    case "person_list":
      return { targetModel: "person", cardinality: "many" };
    case "record":
      return { targetModel: field.targetModel, cardinality: "one" };
    case "record_list":
      return { targetModel: field.targetModel, cardinality: "many" };
    default:
      return null;
  }
}

function fieldSchema(field: FieldDefinition): JsonSchema {
  let schema: JsonSchema;
  switch (field.type) {
    case "recurrence_rule": schema = recurrenceRuleSchema(); break;
    case "entity_ref": schema = entityRefSchema(); break;
    case "location": schema = locationValueSchema(); break;
    case "string":
    case "text":
      schema = field.encrypted ? {
        type: "string",
        pattern: "^lsenc1\\.[1-9][0-9]{0,9}\\.[A-Za-z0-9_-]{16}\\.[A-Za-z0-9_-]{22,}$",
        maxLength: MAX_ENCRYPTED_TEXT_WIRE_LENGTH,
      } : {
        type: "string",
        ...(field.minLength === undefined ? {} : { minLength: field.minLength }),
        ...(field.maxLength === undefined ? {} : { maxLength: field.maxLength }),
      };
      break;
    case "integer":
    case "number":
      schema = {
        type: field.type,
        ...(field.minimum === undefined ? {} : { minimum: field.minimum }),
        ...(field.maximum === undefined ? {} : { maximum: field.maximum }),
      };
      break;
    case "boolean":
      schema = { type: "boolean" };
      break;
    case "date":
      schema = { type: "string", format: "date" };
      break;
    case "instant":
    case "datetime":
      schema = { type: "string", format: "date-time" };
      break;
    case "range<date>":
      schema = {
        type: "object",
        additionalProperties: false,
        required: ["start", "endExclusive"],
        properties: {
          start: { type: "string", format: "date" },
          endExclusive: { type: "string", format: "date" },
        },
      };
      break;
    case "range<instant>":
      schema = {
        type: "object",
        additionalProperties: false,
        required: ["start", "endExclusive"],
        properties: {
          start: { type: "string", format: "date-time" },
          endExclusive: { type: "string", format: "date-time" },
        },
      };
      break;
    case "timezone":
      schema = { type: "string", "x-lifespace-format": "iana-timezone" };
      break;
    case "enum":
      schema = { type: "string", enum: field.values ?? [] };
      break;
    case "enum_list":
      schema = {
        type: "array",
        uniqueItems: true,
        items: { type: "string", enum: field.values ?? [] },
      };
      break;
    case "file":
      schema = { type: "string", pattern: "^fil_[a-f0-9]{32}$" };
      break;
    case "file_list":
      schema = {
        type: "array",
        maxItems: 100,
        uniqueItems: true,
        items: { type: "string", pattern: "^fil_[a-f0-9]{32}$" },
      };
      break;
    case "file_ref_list":
      schema = fileRefListSchema();
      break;
    case "person":
      schema = { type: "string", pattern: "^per_" };
      break;
    case "person_list":
      schema = { type: "array", uniqueItems: true, items: { type: "string", pattern: "^per_" } };
      break;
    case "record":
      schema = { type: "string", pattern: "^rec_", "x-lifespace-target-model": field.targetModel };
      break;
    case "record_list":
      schema = {
        type: "array",
        uniqueItems: true,
        items: { type: "string", pattern: "^rec_", "x-lifespace-target-model": field.targetModel },
      };
      break;
    case "temporal_range":
      schema = {
        oneOf: [
          {
            type: "object",
            additionalProperties: false,
            properties: {
              kind: { const: "date" },
              start: { type: "string", format: "date" },
              endExclusive: { type: "string", format: "date" },
            },
            required: ["kind", "start", "endExclusive"],
          },
          {
            type: "object",
            additionalProperties: false,
            properties: {
              kind: { const: "instant" },
              start: { type: "string", format: "date-time" },
              endExclusive: { type: "string", format: "date-time" },
            },
            required: ["kind", "start", "endExclusive"],
          },
        ],
        "x-lifespace-type": "temporal_range",
        "x-lifespace-bounds": "[)",
      };
      break;
  }
  const result = nullable(schema, field);
  if (field.encrypted) result["x-lifespace-encryption"] = {
    mode: "client", logicalType: field.type,
    ...(field.type === "string" || field.type === "text" ? {
      wireFormat: "lsenc1",
      ...(field.minLength === undefined ? {} : { plaintextMinLength: field.minLength }),
      ...(field.maxLength === undefined ? {} : { plaintextMaxLength: field.maxLength }),
    } : { contentOnly: true }),
  };
  const relation = relationMetadata(field);
  if (relation) result["x-lifespace-relation"] = relation;
  if (field.title) result.title = field.title;
  if (field.description) result.description = field.description;
  if (field.readOnly) result.readOnly = true;
  return result;
}

function hasDefault(definition: ModelDefinition, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(definition.defaults ?? {}, key);
}

function schemaWithDefault(definition: ModelDefinition, key: string, field: FieldDefinition): JsonSchema {
  const schema = fieldSchema(field);
  return hasDefault(definition, key) ? { ...schema, default: structuredClone(definition.defaults![key]) } : schema;
}

function writableFields(definition: ModelDefinition, mode: "create" | "update"): Array<[string, FieldDefinition]> {
  return Object.entries(definition.fields).filter(([, field]) => {
    if (field.readOnly) return false;
    if (mode === "update" && field.immutable) return false;
    return true;
  });
}

function calendarCreateConstraint(model: PublishedModel): JsonSchema | null {
  const c = model.definition.capabilities?.calendar;
  if (!c || "rangeField" in c) return null;
  return {
    oneOf: [
      {
        title: "All-day Calendar resource",
        required: [c.allDayField, c.allDayStartField, c.allDayEndExclusiveField],
        properties: {
          [c.allDayField]: { const: true },
          [c.allDayStartField]: { type: "string", format: "date" },
          [c.allDayEndExclusiveField]: { type: "string", format: "date" },
          [c.timedStartField]: { type: "null" },
          [c.timedEndField]: { type: "null" },
          [c.startTimezoneField]: { type: "null" },
          [c.endTimezoneField]: { type: "null" },
        },
      },
      {
        title: "Timed Calendar resource",
        required: [c.allDayField, c.timedStartField, c.timedEndField, c.startTimezoneField, c.endTimezoneField],
        properties: {
          [c.allDayField]: { const: false },
          [c.timedStartField]: { type: "string", format: "date-time" },
          [c.timedEndField]: { type: "string", format: "date-time" },
          [c.startTimezoneField]: { type: "string", "x-lifespace-format": "iana-timezone" },
          [c.endTimezoneField]: { type: "string", "x-lifespace-format": "iana-timezone" },
          [c.allDayStartField]: { type: "null" },
          [c.allDayEndExclusiveField]: { type: "null" },
        },
      },
    ],
    "x-lifespace-range-semantics": "half-open; end must be later than start",
  };
}

function createSchema(model: PublishedModel): JsonSchema {
  const definition = model.definition;
  const fields = writableFields(definition, "create");
  const base: JsonSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
      ...Object.fromEntries(fields.map(([key, field]) => [key, schemaWithDefault(definition, key, field)])),
      ...(hasEncryptedText(definition) ? { id: { type: "string", pattern: "^rec_[a-f0-9]{12}4[a-f0-9]{3}[89ab][a-f0-9]{15}$", description: "Client-generated Record identity for encrypted text AAD; not a business field." } } : {}),
      presentation: recordPresentationSchema(),
    },
    required: fields
      .filter(([key, field]) => field.required && !hasDefault(definition, key))
      .map(([key]) => key),
  };
  const calendar = calendarCreateConstraint(model);
  const recurrence = model.definition.capabilities?.recurrence;
  const conditions: JsonSchema[] = calendar ? [calendar] : [];
  for (const [key, field] of fields) {
    if (field.encrypted && (field.type === "string" || field.type === "text")) conditions.push({ if: { required: [key], properties: { [key]: { type: "string" } } }, then: { required: ["id"] } });
  }
  if (recurrence) conditions.push({ if: { required: [recurrence.ruleField], properties: { [recurrence.ruleField]: { type: "object" } } }, then: { required: [recurrence.firstDueDateField], properties: { [recurrence.firstDueDateField]: { type: "string", format: "date" } } } });
  return conditions.length ? { ...base, allOf: conditions } : base;
}

function concurrencyVersionSchema(): JsonSchema {
  return {
    type: "integer",
    minimum: 1,
    description: "Current record version used for optimistic concurrency. This is technical mutation metadata, not semantic Action input.",
    "x-lifespace-input-role": "concurrency",
  };
}

function actionConcurrencyMetadata(): JsonSchema {
  return {
    strategy: "record-version",
    required: true,
    transport: { in: "body", name: "version" },
  };
}

function updateSchema(model: PublishedModel): JsonSchema {
  const fields = writableFields(model.definition, "update");
  const calendar = model.definition.capabilities?.calendar;
  return {
    type: "object",
    additionalProperties: false,
    minProperties: 2,
    properties: {
      version: concurrencyVersionSchema(),
      presentation: recordPresentationSchema(),
      ...Object.fromEntries(fields.map(([key, field]) => [key, fieldSchema(field)])),
    },
    required: ["version"],
    anyOf: [...fields.map(([key]) => ({ required: [key] })), { required: ["presentation"] }],
    ...(calendar && !("rangeField" in calendar)
      ? { "x-lifespace-calendar-update": "A mode switch must provide a complete valid timed or all-day Calendar shape." }
      : {}),
  };
}

function batchUpdateDataSchema(model: PublishedModel): JsonSchema {
  const fields = writableFields(model.definition, "update");
  const calendar = model.definition.capabilities?.calendar;
  return {
    type: "object",
    additionalProperties: false,
    minProperties: 1,
    properties: Object.fromEntries(fields.map(([key, field]) => [key, fieldSchema(field)])),
    ...(fields.length
      ? { anyOf: fields.map(([key]) => ({ required: [key] })) }
      : { not: {} }),
    ...(calendar && !("rangeField" in calendar)
      ? { "x-lifespace-calendar-update": "A mode switch must provide a complete valid timed or all-day Calendar shape." }
      : {}),
  };
}

function delegationIdSchema(): JsonSchema {
  return {
    type: "string",
    pattern: "^dlg_[A-Za-z0-9_-]+$",
    description: "Opaque Delegation selector. Required by execution semantics when the verified Actor differs from the Principal; possession alone grants no authority.",
  };
}

function addBatchContract(
  models: PublishedModel[],
  schemas: Record<string, JsonSchema>,
  paths: Record<string, unknown>,
): void {
  const createVariants: JsonSchema[] = [];
  const updateVariants: JsonSchema[] = [];
  for (const model of models) {
    const prefix = schemaName(model, "");
    const createOperationName = `${prefix}BatchCreateOperation`;
    const updateDataName = `${prefix}BatchUpdateData`;
    const updateOperationName = `${prefix}BatchUpdateOperation`;
    schemas[updateDataName] = batchUpdateDataSchema(model);
    schemas[createOperationName] = {
      type: "object",
      additionalProperties: false,
      required: ["operation", "modelKey", "data"],
      properties: {
        operation: { const: "create" },
        modelKey: { const: model.key },
        data: { $ref: `#/components/schemas/${prefix}Create` },
        delegationId: delegationIdSchema(),
      },
    };
    schemas[updateOperationName] = {
      type: "object",
      additionalProperties: false,
      required: ["operation", "modelKey", "recordId", "data"],
      properties: {
        operation: { const: "update" },
        modelKey: { const: model.key },
        recordId: { type: "string", pattern: "^rec_[A-Za-z0-9_-]+$" },
        version: {
          ...concurrencyVersionSchema(),
          description: "Optional expected record version. When omitted, Core resolves the current version set-wise before atomic commit and still rejects a concurrent change before commit.",
        },
        data: { $ref: `#/components/schemas/${updateDataName}` },
        delegationId: delegationIdSchema(),
      },
    };
    createVariants.push({ $ref: `#/components/schemas/${createOperationName}` });
    updateVariants.push({ $ref: `#/components/schemas/${updateOperationName}` });
  }

  schemas.BatchDeleteOperation = {
    type: "object",
    additionalProperties: false,
    required: ["operation", "modelKey", "recordId"],
    properties: {
      operation: { const: "delete" },
      modelKey: { type: "string", enum: models.map((model) => model.key) },
      recordId: { type: "string", pattern: "^rec_[A-Za-z0-9_-]+$" },
      version: {
        ...concurrencyVersionSchema(),
        description: "Optional expected record version. When omitted, Core resolves the current version set-wise before atomic commit and still rejects a concurrent change before commit.",
      },
      delegationId: delegationIdSchema(),
    },
  };
  schemas.BatchOperation = {
    oneOf: [
      ...createVariants,
      ...updateVariants,
      { $ref: "#/components/schemas/BatchDeleteOperation" },
    ],
    description: "One atomic Batch create/update/delete item. One existing record may appear at most once in a Batch. Update/delete version is optional: supplied values enforce caller-known optimistic concurrency; omitted values are resolved from the current set-wise target snapshot before atomic commit.",
  };
  schemas.BatchMutationRequest = {
    type: "object",
    additionalProperties: false,
    required: ["operations"],
    properties: {
      operations: {
        type: "array",
        minItems: 1,
        maxItems: 20,
        items: { $ref: "#/components/schemas/BatchOperation" },
      },
    },
  };
  schemas.BatchMutationResultItem = {
    type: "object",
    additionalProperties: false,
    required: ["index", "operation", "modelKey", "recordId", "version"],
    properties: {
      index: { type: "integer", minimum: 0, maximum: 19 },
      operation: { type: "string", enum: ["create", "update", "delete"] },
      modelKey: { type: "string", enum: models.map((model) => model.key) },
      recordId: { type: "string", pattern: "^rec_[A-Za-z0-9_-]+$" },
      version: { type: "integer", minimum: 1 },
    },
  };
  schemas.BulkMutationResultItem = {
    oneOf: [
      {
        type: "object",
        additionalProperties: false,
        required: ["index", "operation", "modelKey", "status", "recordId", "version"],
        properties: {
          index: { type: "integer", minimum: 0, maximum: 19 },
          operation: { type: "string", enum: ["create", "update", "delete"] },
          modelKey: { type: "string", enum: models.map((model) => model.key) },
          status: { const: "succeeded" },
          recordId: { type: "string", pattern: "^rec_[A-Za-z0-9_-]+$" },
          version: { type: "integer", minimum: 1 },
        },
      },
      {
        type: "object",
        additionalProperties: false,
        required: ["index", "status", "error"],
        properties: {
          index: { type: "integer", minimum: 0, maximum: 19 },
          operation: { anyOf: [{ type: "string", enum: ["create", "update", "delete"] }, { type: "null" }] },
          modelKey: { anyOf: [{ type: "string" }, { type: "null" }] },
          status: { const: "failed" },
          error: {
            type: "object",
            additionalProperties: false,
            required: ["code", "message", "status"],
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              status: { type: "integer", minimum: 400, maximum: 599 },
            },
          },
        },
      },
    ],
  };
  schemas.BulkOperation = {
    oneOf: [
      ...createVariants,
      ...updateVariants,
      { $ref: "#/components/schemas/BatchDeleteOperation" },
    ],
    description: "One non-atomic Bulk create/update/delete item. Items share one bounded transport/performance request but are validated and committed independently; one item failure does not roll back another successful item. One existing record may appear at most once in a Bulk. Update/delete version is optional: supplied values enforce caller-known optimistic concurrency; omitted values are resolved from the current set-wise target snapshot before that item commits.",
  };
  schemas.BulkMutationRequest = {
    type: "object",
    additionalProperties: false,
    required: ["operations"],
    properties: {
      operations: { type: "array", minItems: 1, maxItems: 20, items: { $ref: "#/components/schemas/BulkOperation" } },
    },
  };
  schemas.BulkMutationResponse = {
    type: "object",
    additionalProperties: false,
    required: ["data"],
    properties: {
      data: {
        type: "object",
        additionalProperties: false,
        required: ["bulkId", "items"],
        properties: {
          bulkId: { type: "string", pattern: "^blk_[A-Za-z0-9_-]+$" },
          items: { type: "array", minItems: 1, maxItems: 20, items: { $ref: "#/components/schemas/BulkMutationResultItem" } },
        },
      },
    },
  };
  schemas.BatchMutationResponse = {
    type: "object",
    additionalProperties: false,
    required: ["data"],
    properties: {
      data: {
        type: "object",
        additionalProperties: false,
        required: ["changeSetId", "items"],
        properties: {
          changeSetId: { type: "string", pattern: "^cgs_[A-Za-z0-9_-]+$" },
          items: {
            type: "array",
            minItems: 1,
            maxItems: 20,
            items: { $ref: "#/components/schemas/BatchMutationResultItem" },
          },
        },
      },
    },
  };
  paths["/api/v1/spaces/{spaceId}/models/bulk"] = {
    parameters: [{ $ref: "#/components/parameters/SpaceId" }],
    post: {
      operationId: "bulk_mutate_models",
      tags: ["Batch"],
      description: "Applies 1-20 create/update/delete operations in one source Space with independent per-item outcomes. Shared execution and Authority work is resolved set-wise; successful items commit ordinary governed Changes correlated by one Bulk ID while failures commit no Change.",
      requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/BulkMutationRequest" } } } },
      responses: {
        "200": { description: "Bulk completed with independent per-item results", content: { "application/json": { schema: { $ref: "#/components/schemas/BulkMutationResponse" } } } },
        "400": { description: "Invalid Bulk envelope" },
        "403": { description: "Request-level Execution Context inconsistency" },
      },
      "x-lifespace-batch-semantics": {
        atomic: false,
        maxOperations: 20,
        result: "independent-per-item",
        changeEvidence: "one-change-per-success-plus-one-bulk-id",
        authority: "verified-once-and-de-duplicated-by-authority-key",
        concurrency: "per-item-optional-client-version-or-current-set-wise-snapshot",
      },
    },
  };
  paths["/api/v1/spaces/{spaceId}/models/batch"] = {
    parameters: [{ $ref: "#/components/parameters/SpaceId" }],
    post: {
      operationId: "batch_mutate_models",
      tags: ["Batch"],
      description: "Atomically applies 1-20 create/update/delete operations in one source Space. ExecutionContext is resolved once; equal Authority keys are de-duplicated; every committed item produces one governed Change sharing one ChangeSet.",
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/BatchMutationRequest" },
          },
        },
      },
      responses: {
        "200": {
          description: "Atomic Batch committed",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/BatchMutationResponse" },
            },
          },
        },
        "400": { description: "Invalid Batch shape or duplicate existing-record target" },
        "403": { description: "Authority/Delegation denied for at least one item" },
        "404": { description: "A required model or target record was not found" },
        "409": { description: "Optimistic concurrency conflict; the entire Batch is rolled back" },
      },
      "x-lifespace-batch-semantics": {
        atomic: true,
        maxOperations: 20,
        changeEvidence: "one-change-per-item-plus-one-change-set",
        authority: "verified-once-and-de-duplicated-by-authority-key",
        concurrency: "optional-client-version-or-current-set-wise-snapshot",
      },
    },
  };
}

function temporalComputedSchema(): JsonSchema {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      today: { type: "string", format: "date" },
      state: {
        type: "string",
        enum: ["normal", "threshold_reached", "future", "upcoming", "today", "past", "due", "overdue"],
      },
      attentionLevel: { type: "string", enum: ["none", "info", "warning", "critical"] },
      isAttentionRequired: { type: "boolean" },
      elapsedDays: { type: "integer" },
      remainingDays: { anyOf: [{ type: "integer" }, { type: "null" }] },
      progressRatio: { type: "number" },
      nextDueDate: { type: "string", format: "date" },
    },
    required: ["today", "state", "attentionLevel", "isAttentionRequired"],
  };
}

function resourceAuditActorSchema(): JsonSchema {
  return {
    type: "object",
    additionalProperties: false,
    readOnly: true,
    properties: {
      type: { type: "string", enum: ["user", "service", "device"] },
      id: { type: "string", minLength: 1 },
      displayName: { type: "string", minLength: 1 },
    },
    required: ["type", "id", "displayName"],
  };
}

function recordIconSchema(): JsonSchema {
  return {
    oneOf: [
      { type: "null" },
      {
        type: "object", additionalProperties: false,
        properties: { type: { const: "emoji" }, value: { type: "string", minLength: 1, maxLength: 40 } },
        required: ["type", "value"],
      },
      {
        type: "object", additionalProperties: false,
        properties: { type: { const: "image" }, fileId: { type: "string", pattern: "^fil_[0-9a-f]{32}$" } },
        required: ["type", "fileId"],
      },
    ],
  };
}

function recordPresentationSchema(): JsonSchema {
  return {
    type: "object", additionalProperties: false,
    properties: { icon: recordIconSchema() }, required: ["icon"],
  };
}

function resourceSchema(model: PublishedModel): JsonSchema {
  const definition = model.definition;
  const properties: Record<string, unknown> = {
    id: { type: "string", pattern: "^rec_" },
    spaceId: { type: "string", pattern: "^spc_" },
    modelKey: { type: "string", const: definition.key },
    modelVersion: { type: "integer", minimum: 1 },
    presentation: recordPresentationSchema(),
    ...Object.fromEntries(Object.entries(definition.fields).map(([key, field]) => [key, fieldSchema(field)])),
    createdBy: resourceAuditActorSchema(),
    updatedBy: resourceAuditActorSchema(),
    version: { type: "integer", minimum: 1 },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  };
  const required = [
    "id",
    "spaceId",
    "modelKey",
    "modelVersion",
    ...Object.entries(definition.fields).filter(([, field]) => field.required).map(([key]) => key),
    "createdBy",
    "updatedBy",
    "version",
    "createdAt",
    "updatedAt",
  ];
  if (definition.capabilities?.checkIn) {
    properties.computed = {
      type: "object", additionalProperties: false, readOnly: true,
      properties: { checkIn: {
        type: "object", additionalProperties: false,
        properties: {
          today: { type: "string", format: "date" },
          streakDays: { type: "integer", minimum: 0 },
          checkedInToday: { type: "boolean" },
        },
        required: ["today", "streakDays", "checkedInToday"],
      } },
      required: ["checkIn"],
    };
    required.push("computed");
  }
  if (definition.capabilities?.temporal) {
    properties.computed = {
      type: "object",
      additionalProperties: false,
      properties: { temporal: temporalComputedSchema() },
      required: ["temporal"],
      readOnly: true,
    };
    required.push("computed");
  }
  return {
    type: "object",
    additionalProperties: false,
    properties,
    required,
    "x-lifespace-reference-label": referenceLabelSemantic(definition),
  };
}

export function versionRequestSchema(): JsonSchema {
  return {
    type: "object",
    additionalProperties: false,
    properties: { version: concurrencyVersionSchema() },
    required: ["version"],
  };
}

function temporalOccurrenceRequestSchema(): JsonSchema {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      version: concurrencyVersionSchema(),
      occurredOn: { type: "string", format: "date" },
      note: { anyOf: [{ type: "string", maxLength: 1000 }, { type: "null" }] },
    },
    required: ["version", "occurredOn"],
  };
}

function temporalOccurrenceSchema(): JsonSchema {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      id: { type: "string", pattern: "^tmo_" },
      recordId: { type: "string", pattern: "^rec_" },
      occurredOn: { type: "string", format: "date" },
      note: { anyOf: [{ type: "string" }, { type: "null" }] },
      source: { type: "string", enum: ["initial", "manual"] },
      intervalDays: { anyOf: [{ type: "integer" }, { type: "null" }] },
      recordedBy: {
        type: "object",
        additionalProperties: false,
        properties: {
          type: { type: "string", enum: ["user", "service", "device"] },
          id: { type: "string" },
          displayName: { type: "string" },
        },
        required: ["type", "id", "displayName"],
      },
      createdAt: { type: "string", format: "date-time" },
    },
    required: ["id", "recordId", "occurredOn", "note", "source", "intervalDays", "recordedBy", "createdAt"],
  };
}

function schemaName(model: PublishedModel, suffix: string): string {
  return `${model.key.replace(/(^|_)([a-z])/g, (_match, _prefix, letter: string) => letter.toUpperCase())}${suffix}`;
}

function responseSchemaRef(name: string): JsonSchema {
  return {
    type: "object",
    required: ["data"],
    properties: { data: { $ref: `#/components/schemas/${name}` } },
  };
}

function parameterMap(model: PublishedModel): Map<string, Record<string, unknown>> {
  const parameters = new Map<string, Record<string, unknown>>();
  const put = (parameter: Record<string, unknown> & { name: string }) => parameters.set(parameter.name, parameter);

  if (model.definition.query?.searchable?.length) {
    put({ name: "q", in: "query", schema: { type: "string", minLength: 1, maxLength: 100 } });
  }

  const temporal = model.definition.capabilities?.temporal;
  const calendar = model.definition.capabilities?.calendar;
  const calendarQuery = calendar && !("rangeField" in calendar) ? calendarViewingWindowSemanticQuery() : null;

  for (const fieldKey of model.definition.query?.filterable ?? []) {
    const field = model.definition.fields[fieldKey];
    if (!field || field.type === "entity_ref" || field.type === "location" || field.type === "temporal_range" || field.type === "range<date>" || field.type === "range<instant>") continue;
    let schema = fieldSchema({ ...field, nullable: false, readOnly: false });
    if (field.type === "enum") {
      schema = { type: "string", ...(field.title ? { title: field.title } : {}), description: "One enum value, or a comma-separated set of enum values" };
    }
    if (
      (temporal?.subjectPersonField === fieldKey || calendar?.attendeePersonField === fieldKey)
      && (field.type === "person" || field.type === "person_list")
    ) {
      schema = {
        anyOf: [{ type: "string", pattern: "^per_" }, { const: "me" }],
        ...(field.title ? { title: field.title } : {}),
        ...(field.description ? { description: field.description } : {}),
        "x-lifespace-relation": relationMetadata(field),
      };
    }
    put({ name: fieldKey, in: "query", schema });
    if (["date", "instant", "datetime", "integer", "number"].includes(field.type)) {
      put({ name: `${fieldKey}From`, in: "query", schema: fieldSchema({ ...field, nullable: false, readOnly: false }) });
      put({ name: `${fieldKey}To`, in: "query", schema: fieldSchema({ ...field, nullable: false, readOnly: false }) });
    }
  }

  for (const semantic of genericComparisonFieldSemantics(model.definition)) {
    const valueSchema: JsonSchema = semantic.source === "model"
      ? fieldSchema({ ...model.definition.fields[semantic.field]!, nullable: false, readOnly: false })
      : { type: "string", format: "date-time" };
    for (const transport of semantic.operators) {
      const metadata = {
        "x-lifespace-query-field": semantic.field,
        "x-lifespace-query-source": semantic.source,
        "x-lifespace-operator": transport.operator,
        "x-lifespace-transport": transport.transport,
      };
      const existing = parameters.get(transport.parameter);
      if (existing) parameters.set(transport.parameter, { ...existing, ...metadata });
      else put({ name: transport.parameter, in: "query", schema: structuredClone(valueSchema), ...metadata });
    }
    if (semantic.localDateWindow) {
      const windowMetadata = {
        "x-lifespace-query-field": semantic.field,
        "x-lifespace-query-source": semantic.source,
        "x-lifespace-window-bounds": semantic.localDateWindow.bounds,
        "x-lifespace-window-lower-operator": semantic.localDateWindow.lowerOperator,
        "x-lifespace-window-upper-operator": semantic.localDateWindow.upperOperator,
      };
      put({
        name: semantic.localDateWindow.dateStartParameter,
        in: "query",
        schema: { type: "string", format: "date" },
        ...windowMetadata,
        "x-lifespace-local-date-window-role": "date-start",
      });
      put({
        name: semantic.localDateWindow.dateEndExclusiveParameter,
        in: "query",
        schema: { type: "string", format: "date" },
        ...windowMetadata,
        "x-lifespace-local-date-window-role": "date-end-exclusive",
      });
      put({
        name: semantic.localDateWindow.timezoneParameter,
        in: "query",
        schema: { type: "string", "x-lifespace-format": "iana-timezone" },
        ...windowMetadata,
        "x-lifespace-local-date-window-role": "viewing-timezone",
      });
    }
  }

  const genericSortValues = new Set([
    "createdAt:asc",
    "createdAt:desc",
    "updatedAt:asc",
    "updatedAt:desc",
  ]);
  for (const fieldKey of model.definition.query?.sortable ?? []) {
    if (model.definition.fields[fieldKey]?.type === "temporal_range") continue;
    genericSortValues.add(`${fieldKey}:asc`);
    genericSortValues.add(`${fieldKey}:desc`);
  }
  const semanticSortValues = new Set<string>();

  if (temporal) {
    put({ name: "attentionOnly", in: "query", schema: { type: "boolean", default: false } });
    semanticSortValues.add("attention:desc");
    semanticSortValues.add("effectiveDate:asc");
    semanticSortValues.add("effectiveDate:desc");
  }

  if (calendarQuery) {
    put({ name: "rangeStart", in: "query", schema: { type: "string", format: "date-time" }, "x-lifespace-paired-with": "rangeEnd", "x-lifespace-compatibility-for": calendarQuery.key });
    put({ name: "rangeEnd", in: "query", schema: { type: "string", format: "date-time" }, "x-lifespace-paired-with": "rangeStart", "x-lifespace-compatibility-for": calendarQuery.key });
    put({ name: "dateStart", in: "query", schema: { type: "string", format: "date" }, "x-lifespace-paired-with": "dateEndExclusive", "x-lifespace-compatibility-for": calendarQuery.key });
    put({ name: "dateEndExclusive", in: "query", schema: { type: "string", format: "date" }, "x-lifespace-paired-with": "dateStart", "x-lifespace-compatibility-for": calendarQuery.key });
    for (const parameter of calendarQuery.parameters) {
      put({
        name: parameter.parameter,
        in: "query",
        schema: parameter.type === "timezone"
          ? { type: "string", "x-lifespace-format": "iana-timezone" }
          : { type: "string", format: "date" },
        "x-lifespace-capability-query": calendarQuery.key,
        "x-lifespace-query-semantics": calendarQuery.semantics,
        "x-lifespace-query-role": parameter.role,
        "x-lifespace-required-with": calendarQuery.parameters
          .filter((candidate) => candidate.parameter !== parameter.parameter)
          .map((candidate) => candidate.parameter),
        "x-lifespace-recurrence-expansion": calendarQuery.recurrenceExpansion,
      });
    }
    for (const value of calendarQuery.ordering.values) semanticSortValues.add(value);
  }

  const genericSortSchema: JsonSchema = {
    type: "array",
    minItems: 1,
    maxItems: 8,
    items: { type: "string", enum: [...genericSortValues] },
    ...(semanticSortValues.size ? {} : { default: ["createdAt:desc"] }),
  };
  put({
    name: "sort",
    in: "query",
    style: "form",
    explode: true,
    description: semanticSortValues.size
      ? "Ordered Generic Query sort criteria may be supplied by repeating sort=field:direction up to 8 times. Capability semantic sort values are standalone and cannot be combined with Generic Query sort criteria."
      : "Ordered sort criteria. Repeat sort=field:direction up to 8 times; criterion order is significant.",
    schema: semanticSortValues.size
      ? {
          oneOf: [
            genericSortSchema,
            { type: "string", enum: [...semanticSortValues] },
          ],
          "x-lifespace-defaults": {
            generic: ["createdAt:desc"],
            ...(temporal ? { temporal: "effectiveDate:asc" } : {}),
            ...(calendarQuery ? { calendar: calendarQuery.ordering.default } : {}),
          },
        }
      : genericSortSchema,
    ...(calendarQuery ? { "x-lifespace-capability-query-ordering": structuredClone(calendarQuery.ordering) } : {}),
  });
  put({ name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 100 } });
  put({ name: "cursor", in: "query", schema: { type: "string" } });
  return parameters;
}

function queryParameters(model: PublishedModel): unknown[] {
  return [...parameterMap(model).values()];
}

function addTemporalContract(
  model: PublishedModel,
  schemas: Record<string, JsonSchema>,
  paths: Record<string, unknown>,
  recordPath: string,
  resourceName: string,
): void {
  const temporal = model.definition.capabilities?.temporal;
  if (!temporal?.occurrences) return;

  const occurrenceName = schemaName(model, "TemporalOccurrence");
  const occurrenceListName = schemaName(model, "TemporalOccurrenceListResponse");
  const occurrenceRequestName = schemaName(model, "RecordOccurrenceRequest");
  schemas[occurrenceName] = temporalOccurrenceSchema();
  schemas[occurrenceRequestName] = temporalOccurrenceRequestSchema();
  schemas[occurrenceListName] = {
    type: "object",
    required: ["data"],
    properties: {
      data: {
        type: "object",
        required: ["items", "nextCursor"],
        properties: {
          items: { type: "array", items: { $ref: `#/components/schemas/${occurrenceName}` } },
          nextCursor: { anyOf: [{ type: "string" }, { type: "null" }] },
        },
      },
    },
  };

  paths[`${recordPath}/occurrences`] = {
    parameters: [
      { $ref: "#/components/parameters/SpaceId" },
      { $ref: "#/components/parameters/RecordId" },
      { $ref: "#/components/parameters/DelegationId" },
    ],
    get: {
      operationId: `list_${model.key}_occurrences`,
      tags: [model.definition.display.plural],
      parameters: [
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 100 } },
        { name: "cursor", in: "query", schema: { type: "string" } },
      ],
      responses: {
        "200": {
          description: "Temporal occurrence history",
          content: { "application/json": { schema: { $ref: `#/components/schemas/${occurrenceListName}` } } },
        },
      },
    },
  };

  paths[`${recordPath}/actions/record-occurrence`] = {
    parameters: [
      { $ref: "#/components/parameters/SpaceId" },
      { $ref: "#/components/parameters/RecordId" },
      { $ref: "#/components/parameters/DelegationId" },
    ],
    post: {
      operationId: `record_occurrence_${model.key}`,
      tags: [model.definition.display.plural],
      "x-lifespace-concurrency": actionConcurrencyMetadata(),
      requestBody: {
        required: true,
        content: { "application/json": { schema: { $ref: `#/components/schemas/${occurrenceRequestName}` } } },
      },
      responses: {
        "200": {
          description: "Temporal occurrence recorded",
          content: { "application/json": { schema: responseSchemaRef(resourceName) } },
        },
      },
    },
  };
}

function addCheckInContract(
  model: PublishedModel, schemas: Record<string, JsonSchema>,
  paths: Record<string, unknown>, recordPath: string, resourceName: string,
): void {
  if (!model.definition.capabilities?.checkIn) return;
  const entryName = schemaName(model, "CheckInEntry");
  const historyName = schemaName(model, "CheckInHistoryResponse");
  const requestName = schemaName(model, "CheckInRequest");
  schemas[requestName] = versionRequestSchema();
  schemas[entryName] = {
    type: "object", additionalProperties: false,
    required: ["id", "recordId", "checkedOn", "recordedBy", "createdAt"],
    properties: {
      id: { type: "string", pattern: "^cki_" },
      recordId: { type: "string", pattern: "^rec_" },
      checkedOn: { type: "string", format: "date" },
      recordedBy: { type: "object", additionalProperties: false,
        properties: { type: { type: "string" }, id: { type: "string" }, displayName: { type: "string" } },
        required: ["type", "id", "displayName"] },
      createdAt: { type: "string", format: "date-time" },
    },
  };
  schemas[historyName] = {
    type: "object", required: ["data"],
    properties: { data: { type: "object", required: ["items", "nextCursor"],
      properties: { items: { type: "array", items: { $ref: "#/components/schemas/" + entryName } },
        nextCursor: { anyOf: [{ type: "string" }, { type: "null" }] } } } },
  };
  const parameters = [
    { $ref: "#/components/parameters/SpaceId" },
    { $ref: "#/components/parameters/RecordId" },
    { $ref: "#/components/parameters/DelegationId" },
  ];
  paths[recordPath + "/check-ins"] = {
    parameters,
    get: {
      operationId: "list_check_ins_" + model.key,
      tags: [model.definition.display.plural],
      parameters: [
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 100 } },
        { name: "cursor", in: "query", schema: { type: "string" } },
      ],
      responses: { "200": { description: "Check-in history", content: {
        "application/json": { schema: { $ref: "#/components/schemas/" + historyName } },
      } } },
    },
  };
  paths[recordPath + "/actions/check-in"] = {
    parameters,
    post: {
      operationId: "check_in_" + model.key,
      tags: [model.definition.display.plural],
      "x-lifespace-concurrency": actionConcurrencyMetadata(),
      requestBody: { required: true, content: {
        "application/json": { schema: { $ref: "#/components/schemas/" + requestName } },
      } },
      responses: { "200": { description: "Check-in recorded", content: {
        "application/json": { schema: responseSchemaRef(resourceName) },
      } } },
    },
  };
}

function modelOpenApi(model: PublishedModel, schemas: Record<string, JsonSchema>, paths: Record<string, unknown>): void {
  const createName = schemaName(model, "Create");
  const updateName = schemaName(model, "Update");
  const resourceName = schemaName(model, "Resource");
  const versionName = schemaName(model, "VersionRequest");
  const listName = schemaName(model, "ListResponse");
  const canonicalFilterName = schemaName(model, "CanonicalFilter");
  const canonicalQueryName = schemaName(model, "CanonicalQuery");

  schemas[createName] = createSchema(model);
  schemas[updateName] = updateSchema(model);
  schemas[resourceName] = resourceSchema(model);
  schemas[versionName] = versionRequestSchema();
  schemas[listName] = {
    type: "object",
    required: ["data"],
    properties: {
      data: {
        type: "object",
        required: ["items", "nextCursor"],
        properties: {
          items: { type: "array", items: { $ref: `#/components/schemas/${resourceName}` } },
          nextCursor: { anyOf: [{ type: "string" }, { type: "null" }] },
        },
      },
    },
  };
  const canonicalQuery = canonicalQueryContractSchemas(model, `#/components/schemas/${canonicalFilterName}`);
  schemas[canonicalFilterName] = canonicalQuery.filter;
  schemas[canonicalQueryName] = canonicalQuery.query;

  const collectionPath = `/api/v1/spaces/{spaceId}/models/${model.key}/records`;
  const recordPath = `${collectionPath}/{recordId}`;
  paths[collectionPath] = {
    parameters: [
      { $ref: "#/components/parameters/SpaceId" },
      { $ref: "#/components/parameters/DelegationId" },
    ],
    get: {
      operationId: `list_${model.key}`,
      tags: [model.definition.display.plural],
      parameters: queryParameters(model),
      responses: {
        "200": {
          description: "Model records",
          content: { "application/json": { schema: { $ref: `#/components/schemas/${listName}` } } },
        },
      },
    },
    post: {
      operationId: `create_${model.key}`,
      tags: [model.definition.display.plural],
      requestBody: {
        required: true,
        content: { "application/json": { schema: { $ref: `#/components/schemas/${createName}` } } },
      },
      responses: {
        "201": {
          description: "Created model record",
          content: { "application/json": { schema: responseSchemaRef(resourceName) } },
        },
      },
    },
  };

  paths[`${collectionPath}/query`] = {
    parameters: [
      { $ref: "#/components/parameters/SpaceId" },
      { $ref: "#/components/parameters/DelegationId" },
    ],
    post: {
      operationId: `query_${model.key}`,
      tags: [model.definition.display.plural],
      "x-lifespace-canonical-query": true,
      requestBody: {
        required: true,
        content: { "application/json": { schema: { $ref: `#/components/schemas/${canonicalQueryName}` } } },
      },
      responses: {
        "200": {
          description: "Canonical Typed Query result",
          content: { "application/json": { schema: { $ref: `#/components/schemas/${listName}` } } },
        },
      },
    },
  };

  paths[recordPath] = {
    parameters: [
      { $ref: "#/components/parameters/SpaceId" },
      { $ref: "#/components/parameters/RecordId" },
      { $ref: "#/components/parameters/DelegationId" },
    ],
    get: {
      operationId: `get_${model.key}`,
      tags: [model.definition.display.plural],
      responses: {
        "200": {
          description: "Model record",
          content: { "application/json": { schema: responseSchemaRef(resourceName) } },
        },
      },
    },
    patch: {
      operationId: `update_${model.key}`,
      tags: [model.definition.display.plural],
      requestBody: {
        required: true,
        content: { "application/json": { schema: { $ref: `#/components/schemas/${updateName}` } } },
      },
      responses: {
        "200": {
          description: "Updated model record",
          content: { "application/json": { schema: responseSchemaRef(resourceName) } },
        },
      },
    },
    delete: {
      operationId: `delete_${model.key}`,
      tags: [model.definition.display.plural],
      requestBody: {
        required: true,
        content: { "application/json": { schema: { $ref: `#/components/schemas/${versionName}` } } },
      },
      responses: { "204": { description: "Deleted" } },
    },
  };

  for (const actionKey of Object.keys(model.definition.actions ?? {}).sort()) {
    paths[`${recordPath}/actions/${actionKey}`] = {
      parameters: [
        { $ref: "#/components/parameters/SpaceId" },
        { $ref: "#/components/parameters/RecordId" },
        { $ref: "#/components/parameters/DelegationId" },
      ],
      post: {
        operationId: `${actionKey}_${model.key}`,
        tags: [model.definition.display.plural],
        "x-lifespace-concurrency": actionConcurrencyMetadata(),
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: `#/components/schemas/${versionName}` } } },
        },
        responses: {
          "200": {
            description: "Action result",
            content: { "application/json": { schema: responseSchemaRef(resourceName) } },
          },
        },
      },
    };
  }

  addTemporalContract(model, schemas, paths, recordPath, resourceName);
  addCheckInContract(model, schemas, paths, recordPath, resourceName);
  addContentContract(model, schemas, paths, recordPath, schemaName(model, ""));
}

function jsonSchemaBundle(models: PublishedModel[]): JsonSchema {
  const defs: Record<string, JsonSchema> = {};
  const metadata: Record<string, unknown> = {};
  for (const model of models) {
    if (model.definition.origin === "external") {
      metadata[model.key] = { origin: "external", version: model.version, schemaHash: model.schemaHash, display: model.definition.display, description: model.definition.description ?? null, access: model.definition.access, semanticRelations: model.definition.semanticRelations ?? {}, schemaAuthority: "provider", runtimeSchema: "Space Discovery", immutableFields: false };
      continue;
    }
    const prefix = schemaName(model, "");
    const canonicalFilterName = `${prefix}CanonicalFilter`;
    const canonicalQueryName = `${prefix}CanonicalQuery`;
    const canonicalQuery = canonicalQueryContractSchemas(model, `#/$defs/${canonicalFilterName}`);
    defs[`${prefix}Create`] = createSchema(model);
    defs[`${prefix}Update`] = updateSchema(model);
    defs[`${prefix}Resource`] = resourceSchema(model);
    defs[`${prefix}VersionRequest`] = versionRequestSchema();
    if (contentEnabled(model)) for (const [suffix, schema] of Object.entries(contentSchemas())) defs[prefix + suffix] = schema;
    defs[canonicalFilterName] = canonicalQuery.filter;
    defs[canonicalQueryName] = canonicalQuery.query;
    const capabilityActions = [
      ...(model.definition.capabilities?.temporal?.occurrences ? ["record-occurrence"] : []),
      ...(model.definition.capabilities?.checkIn ? ["check-in"] : []),
    ];
    metadata[model.key] = {
      version: model.version,
      schemaHash: model.schemaHash,
      referenceLabel: referenceLabelSemantic(model.definition),
      createSchema: `#/$defs/${prefix}Create`,
      updateSchema: `#/$defs/${prefix}Update`,
      resourceSchema: `#/$defs/${prefix}Resource`,
      canonicalFilterSchema: `#/$defs/${canonicalFilterName}`,
      canonicalQuerySchema: `#/$defs/${canonicalQueryName}`,
      actions: [...Object.keys(model.definition.actions ?? {}).sort(), ...capabilityActions],
      capabilities: Object.keys(model.definition.capabilities ?? {}).sort(),
      capabilityBindings: structuredClone(model.definition.capabilities ?? {}),
      ...(contentEnabled(model) ? {
        contentListQuerySchema: "#/$defs/" + prefix + "ContentListQuery",
        contentCreateSchema: "#/$defs/" + prefix + "ContentCreateRequest",
        contentUpdateSchema: "#/$defs/" + prefix + "ContentUpdateRequest",
        contentDeleteSchema: "#/$defs/" + prefix + "ContentDeleteRequest",
        contentEntrySchema: "#/$defs/" + prefix + "ContentEntry",
        contentFileUploadSchema: "#/$defs/" + prefix + "ContentFileUploadRequest",
      } : {}),
    };
  }
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "LifeSpace Model Registry Contract",
    "x-lifespace-models": metadata,
    $defs: defs,
  };
}

export async function generateModelContract(input: PublishedModel[]): Promise<ModelContractSnapshot> {
  const models = [...input].sort((left, right) => left.key.localeCompare(right.key));
  const manifest = {
    kind: "lifespace-model-contract" as const,
    models: models.map((model) => ({
      key: model.key,
      version: model.version,
      schemaHash: model.schemaHash,
    })),
  };
  const schemas: Record<string, JsonSchema> = {};
  const paths: Record<string, unknown> = {};
  for (const model of models) if (model.definition.origin !== "external") modelOpenApi(model, schemas, paths);
  addBatchContract(models.filter(model => model.definition.origin !== "external"), schemas, paths);

  const openapi: OpenApiDocument = {
    openapi: "3.1.0",
    info: {
      title: "LifeSpace Model Registry API Snapshot",
      version: "registry",
      description: "Concrete modelKey-addressed paths generated from an immutable LifeSpace Model Registry snapshot. Kernel APIs are versioned separately.",
    },
    security: [{ bearerAuth: [] }],
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT or lsp_svc_* Service API Token (legacy lsp_pat_* accepted)" },
      },
      parameters: {
        SpaceId: {
          name: "spaceId",
          in: "path",
          required: true,
          schema: { type: "string", pattern: "^spc_" },
        },
        RecordId: {
          name: "recordId",
          in: "path",
          required: true,
          schema: { type: "string", pattern: "^rec_" },
        },
        DelegationId: {
          name: "X-LifeSpace-Delegation-Id",
          in: "header",
          required: false,
          schema: delegationIdSchema(),
          description: "Opaque selector used only when the verified Actor represents another Principal. Core validates current Delegation state; the ID is not bearer authority.",
        },
      },
      schemas,
    },
  };
  const jsonSchema = jsonSchemaBundle(models);
  applySemanticRelationContract(models, openapi, jsonSchema);
  const hash = await sha256(canonicalJson({ manifest, openapi, jsonSchema }));
  return { id: `mct_${hash}`, hash, manifest, openapi, jsonSchema };
}