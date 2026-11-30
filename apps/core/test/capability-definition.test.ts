import { describe, expect, it } from "vitest";
import { DAY_RECORD_MODEL_DEFINITION } from "../src/builtin-models";
import { validateModelDefinition } from "../src/model-definition";

function codes(input: unknown): string[] {
  const result = validateModelDefinition(input);
  return result.valid ? [] : result.issues.map((issue) => issue.code);
}

describe("Capability Model Definition", () => {
  it("accepts the registered Temporal capability mapping", () => {
    const result = validateModelDefinition(DAY_RECORD_MODEL_DEFINITION);
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.definition.capabilities?.temporal).toMatchObject({
      kindField: "kind",
      anchorDateField: "anchorDate",
      cycleDaysField: "cycleDays",
      occurrences: true,
    });
  });

  it.each([true, false])("validates the explicit Content switch (%s) without adding model fields", (enabled) => {
    const input = { ...structuredClone(DAY_RECORD_MODEL_DEFINITION),
      capabilities: { ...DAY_RECORD_MODEL_DEFINITION.capabilities, content: { enabled } } };
    const result = validateModelDefinition(input);
    const original = validateModelDefinition(DAY_RECORD_MODEL_DEFINITION);
    expect(result.valid).toBe(true);
    if (!result.valid || !original.valid) throw new Error("Expected valid model definitions");
    expect(result.definition.capabilities?.content).toEqual({ enabled });
    expect(result.definition.fields).toEqual(original.definition.fields);
    expect(original.definition.capabilities?.content).toBeUndefined();
  });

  it.each([true, false, {}, { enabled: "true" }, { enabled: true, types: ["text"] }])
  ("rejects unsupported Content metadata (%j)", (content) => {
    const input = { ...structuredClone(DAY_RECORD_MODEL_DEFINITION),
      capabilities: { ...DAY_RECORD_MODEL_DEFINITION.capabilities, content } };
    expect(validateModelDefinition(input).valid).toBe(false);
  });

  it("rejects Content on External Models", () => {
    const input = { definitionVersion: DAY_RECORD_MODEL_DEFINITION.definitionVersion,
      origin: "external", key: "ext_content_test", display: { singular: "Test", plural: "Tests" },
      fields: {}, access: ["read"], capabilities: { content: { enabled: true } } };
    expect(codes(input)).toContain("EXTERNAL_NATIVE_SEMANTICS_UNSUPPORTED");
  });

  it("rejects unknown capabilities", () => {
    const input = structuredClone(DAY_RECORD_MODEL_DEFINITION) as typeof DAY_RECORD_MODEL_DEFINITION;
    (input.capabilities as unknown as Record<string, unknown>).executeSql = { enabled: true };
    expect(codes(input)).toContain("UNSUPPORTED_CAPABILITY");
  });

  it("rejects temporal mappings to the wrong field type", () => {
    const input = structuredClone(DAY_RECORD_MODEL_DEFINITION) as typeof DAY_RECORD_MODEL_DEFINITION;
    input.capabilities!.temporal!.anchorDateField = "name";
    expect(codes(input)).toContain("INVALID_CAPABILITY_FIELD_TYPE");
  });

  it("requires temporal kind and status enums to expose the platform vocabulary", () => {
    const input = structuredClone(DAY_RECORD_MODEL_DEFINITION) as typeof DAY_RECORD_MODEL_DEFINITION;
    input.fields.kind = { type: "enum", required: true, immutable: true, values: ["elapsed", "countdown"] };
    expect(codes(input)).toContain("INVALID_TEMPORAL_KIND_ENUM");
  });
});
