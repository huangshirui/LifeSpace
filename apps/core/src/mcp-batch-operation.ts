// Narrow an existing Native Batch contract, never define a second mutation runtime.
import { ApiError } from "./http";
import type { ModelContractSnapshot, JsonSchema } from "./model-contract";

export type BatchBaseOperation = "create" | "update" | "delete";
export type BatchProjectionOperation = `batch_${BatchBaseOperation}`;
export type OAuthBatchSelection = { modelKey: string; operation: BatchBaseOperation; count: number };
const object = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
export function batchBaseOperation(value: string): BatchBaseOperation | null {
  if (value === "batch_create") return "create";
  if (value === "batch_update") return "update";
  if (value === "batch_delete") return "delete";
  return null;
}
export function isOAuthBatchPath(method: string, path: string): boolean {
  return method === "POST" && /^\/api\/v1\/spaces\/spc_[A-Za-z0-9_-]+\/models\/batch$/u.test(path);
}
const invalid = () => new ApiError("INVALID_REQUEST", "OAuth Batch requires 1-20 homogeneous model operations without selector overrides or semantic relations", 400);
// Validate every item before any mutation (also on non-atomic requests).
// The signed request-wide selector is the ONLY represented authority.
// Canonical runtime still owns field/schema/version validation and per-item errors.
export function oauthBatchSelection(raw: unknown): OAuthBatchSelection {
  const body = object(raw);
  if (!body || Object.keys(body).some(k => !["operations","atomicConsistency"].includes(k))
    || !Array.isArray(body.operations) || body.operations.length < 1 || body.operations.length > 20
    || (body.atomicConsistency !== undefined && typeof body.atomicConsistency !== "boolean")) throw invalid();
  const first = object(body.operations[0]);
  if (!first || typeof first.modelKey !== "string" || !/^[a-z][a-z0-9_]{1,62}$/u.test(first.modelKey)
    || !["create","update","delete"].includes(String(first.operation))) throw invalid();
  const operation = first.operation as BatchBaseOperation;
  const allowed = operation === "create" ? ["operation","modelKey","data"]
    : operation === "update" ? ["operation","modelKey","recordId","version","data"]
    : ["operation","modelKey","recordId","version"];
  for (const rawItem of body.operations) {
    const item = object(rawItem);
    if (!item || item.modelKey !== first.modelKey || item.operation !== operation
      || Object.keys(item).some(k => !allowed.includes(k))) throw invalid();
  }
  return { modelKey: first.modelKey, operation, count: body.operations.length };
}

// Project the immutable generated OpenAPI Batch variant; preserve its closed
// canonical model fields and constraints, removing only disallowed transport
// extensions. Rewrite component references into a self-contained JSON Schema.
export function projectNativeBatchInput(contract: ModelContractSnapshot, key: string, operation: BatchBaseOperation): JsonSchema | null {
  const components = object(contract.openapi.components);
  const schemas = object(components?.schemas);
  const request = object(schemas?.BatchMutationRequest);
  const requestProperties = object(request?.properties);
  const operations = object(requestProperties?.operations);
  const union = object(schemas?.BatchOperation);
  if (!schemas || !operations || !requestProperties?.atomicConsistency || !Array.isArray(union?.oneOf)) return null;
  const prefix = "#/components/schemas/";
  let selected: Record<string, unknown> | null = null;
  for (const rawVariant of union.oneOf) {
    const ref = object(rawVariant)?.$ref;
    if (typeof ref !== "string" || !ref.startsWith(prefix)) continue;
    const variant = object(schemas[ref.slice(prefix.length)]);
    const props = object(variant?.properties);
    if (object(props?.operation)?.const !== operation) continue;
    const model = object(props?.modelKey);
    if (model?.const === key || Array.isArray(model?.enum) && model.enum.includes(key)) {
      selected = variant; break;
    }
  }
  if (!selected) return null;
  const item = structuredClone(selected);
  const props = object(item.properties)!;
  props.modelKey = { const: key };
  for (const name of ["delegationId","clientRef","semanticRelations"]) delete props[name];
  const defs: Record<string, unknown> = {};
  const rewrite = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(rewrite);
    const row = object(value);
    if (!row) return value;
    const result: Record<string, unknown> = {};
    for (const [name, child] of Object.entries(row)) {
      if (name === "$ref") {
        if (typeof child !== "string" || !child.startsWith(prefix)) throw invalid();
        const definition = child.slice(prefix.length);
        if (!Object.hasOwn(defs, definition)) {
          if (!object(schemas[definition]) || Object.keys(defs).length >= 64) throw invalid();
          defs[definition] = {};
          defs[definition] = rewrite(schemas[definition]);
        }
        result[name] = "#/$defs/" + definition;
      } else result[name] = rewrite(child);
    }
    return result;
  };
  return { type: "object", additionalProperties: false, required: ["operations"],
    properties: { operations: { ...operations, items: rewrite(item) }, atomicConsistency: rewrite(requestProperties.atomicConsistency) },
    ...(Object.keys(defs).length ? { $defs: defs } : {}) };
}
