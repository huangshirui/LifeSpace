import { fileUploadInputSchema } from "../src/mcp-generic-operations";
import { describe, expect, it } from "vitest";
import { normalizeCanonicalFieldValue } from "../src/generic-resource";
import { validateModelDefinition } from "../src/model-definition";
import { compilePhysicalSchema } from "../src/physical-schema";
import { nativeFileReadFields, nativeFileUploadFields, nativeEncryptedFileFields } from "../src/file-read-fields";

const fileId = "fil_0123456789abcdef0123456789abcdef";

function definition(type: "file" | "file_list") {
  return {
    definitionVersion: 1 as const,
    key: `file_${type.replaceAll("_", "")}`,
    display: { singular: "File holder", plural: "File holders" },
    access: ["read", "write"] as const,
    fields: { attachment: { type } },
  };
}

describe("Native File canonical field contract", () => {
  it("accepts file and file_list as Canonical Field Types with stable IDs", () => {
    for (const type of ["file", "file_list"] as const) {
      const result = validateModelDefinition(definition(type));
      expect(result.valid).toBe(true);
    }
    expect(normalizeCanonicalFieldValue("attachment", { type: "file" }, fileId)).toBe(fileId);
    expect(normalizeCanonicalFieldValue("attachment", { type: "file_list" }, [fileId])).toEqual([fileId]);
  });

  it("projects only native File fields and never external references or record icons", () => {
    expect(nativeFileReadFields({fields:{
      attachment:{type:"file"}, evidence:{type:"file_list"}, label:{type:"string"},
      externalRef:{type:"file_ref_list"},
    }})).toEqual(["attachment","evidence"]);
    expect(nativeFileReadFields({origin:"external",fields:{attachment:{type:"file"}}})).toEqual([]);
    expect(nativeFileReadFields({fields:{label:{type:"string"}}})).toEqual([]);
  });

  it("projects upload only for writable native file fields", () => {
    expect(nativeFileUploadFields({fields:{a:{type:"file"},b:{type:"file_list",readOnly:true},c:{type:"file_ref_list"}}})).toEqual(["a"]);
    expect(nativeFileUploadFields({origin:"external",fields:{a:{type:"file"}}})).toEqual([]);
  });

  it("projects encrypted upload protocol only for eligible Native fields",()=>{
    const model={fields:{plain:{type:"file"},secret:{type:"file_list",encrypted:true},readOnly:{type:"file",encrypted:true,readOnly:true},other:{type:"text",encrypted:true}}};
    expect(nativeEncryptedFileFields(model)).toEqual(["readOnly","secret"]);
    expect(nativeEncryptedFileFields(model,true)).toEqual(["secret"]);
    expect(nativeEncryptedFileFields({...model,origin:"external"},true)).toEqual([]);
    const schema=fileUploadInputSchema(nativeFileUploadFields(model),false,nativeEncryptedFileFields(model,true));
    expect(schema.properties).toMatchObject({encryption:{const:"lsf1"}});
    expect(schema.oneOf).toEqual([
      expect.objectContaining({properties:{phase:{const:"begin"},fieldKey:{enum:["plain"]}},not:{anyOf:[{required:["uploadId"]},{required:["encryption"]}]}}),
      expect.objectContaining({properties:{phase:{const:"begin"},fieldKey:{enum:["secret"]}},required:expect.arrayContaining(["encryption"])}),
      expect.objectContaining({properties:{phase:{const:"complete"}},not:{anyOf:expect.arrayContaining([{required:["encryption"]}])}}),
    ]);
    expect(fileUploadInputSchema(["plain"],false)).toEqual(fileUploadInputSchema(["plain"],false,["unavailable"]));
    expect(fileUploadInputSchema(["plain"],true,["plain"])).toEqual(fileUploadInputSchema(["plain"],true));
  });
  it("rejects malformed and duplicate file identities", () => {
    expect(() => normalizeCanonicalFieldValue("attachment", { type: "file" }, "https://example.com/a.pdf")).toThrow();
    expect(() => normalizeCanonicalFieldValue("attachment", { type: "file_list" }, [fileId, fileId])).toThrow();
  });

  it("stores one file as scalar identity and file_list as JSON without scalar indexes", () => {
    const one = validateModelDefinition(definition("file"));
    const many = validateModelDefinition(definition("file_list"));
    if (!one.valid || !many.valid) throw new Error("fixture invalid");
    const onePlan = compilePhysicalSchema(one.definition);
    const manyPlan = compilePhysicalSchema(many.definition);
    expect(onePlan.columns.find((column) => column.logicalFieldKey === "attachment")?.sqlType).toBe("TEXT");
    expect(manyPlan.columns.find((column) => column.logicalFieldKey === "attachment")?.checkSql).toContain("json_type");
  });
});
