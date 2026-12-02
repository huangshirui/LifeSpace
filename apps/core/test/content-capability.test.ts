import { describe,expect,it } from "vitest";
import { isContentKind } from "../src/content-types";
import { normalizeContentValue } from "../src/content-capability";
describe("Content values",()=>{
  it("preserves plain text and normalizes web links",()=>{
    expect(JSON.parse(normalizeContentValue("text","notes\nhere").value_json)).toBe("notes\nhere");
    expect(JSON.parse(normalizeContentValue("link",{url:"https://example.com"}).value_json)).toEqual({url:"https://example.com/"});
  });
  it("rejects unknown types and prototype names",()=>{
    expect(isContentKind("text")).toBe(true);
    expect(isContentKind("toString")).toBe(false);
    expect(isContentKind("table")).toBe(false);
  });
  it.each(["javascript:alert(1)","file:///etc/passwd","https://u:p@example.com","https://example.com/"+"x".repeat(2048)])("rejects unsafe or oversized links (%s)",url=>{
    expect(()=>normalizeContentValue("link",{url})).toThrow();
  });
  it("accepts only a File id selector, never arbitrary URLs or metadata",()=>{
    expect(JSON.parse(normalizeContentValue("file",{fileId:"fil_"+"a".repeat(32)}).value_json)).toEqual({fileId:"fil_"+"a".repeat(32)});
    expect(()=>normalizeContentValue("file",{url:"https://example.com"})).toThrow();
    expect(()=>normalizeContentValue("file",{fileId:"fil_"+"a".repeat(32),name:"x"})).toThrow();
  });
});
