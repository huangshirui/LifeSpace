import { describe,expect,it } from "vitest";
import { normalizeContentValue } from "../src/content-capability";
describe("Content values",()=>{
  it("preserves plain text and normalizes web links",()=>{
    expect(normalizeContentValue("text","notes\nhere").text_value).toBe("notes\nhere");
    expect(normalizeContentValue("link",{url:"https://example.com"}).link_url).toBe("https://example.com/");
  });
  it.each(["javascript:alert(1)","file:///etc/passwd","https://u:p@example.com","https://example.com/"+"x".repeat(2048)])("rejects unsafe or oversized links (%s)",url=>{
    expect(()=>normalizeContentValue("link",{url})).toThrow();
  });
  it("accepts only a File id selector, never arbitrary URLs or metadata",()=>{
    expect(normalizeContentValue("file",{fileId:"fil_"+"a".repeat(32)}).file_id).toBe("fil_"+"a".repeat(32));
    expect(()=>normalizeContentValue("file",{url:"https://example.com"})).toThrow();
    expect(()=>normalizeContentValue("file",{fileId:"fil_"+"a".repeat(32),name:"x"})).toThrow();
  });
});
