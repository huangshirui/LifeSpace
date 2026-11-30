import {describe,it,expect} from "vitest";
import {contentRouteOperation,contentOperationAccess,CONTENT_OPERATIONS} from "../src/content-operations";
import {oauthExecutionRouteAllowed} from "../src/auth";
describe("Content operation boundaries",()=>{
  const root="/api/v1/spaces/spc_test/models/managed_thing/records/rec_test/content";
  const entry="/cnt_"+"a".repeat(32);
  const cases=[["GET","","content_list"],["POST","","content_create"],["PATCH",entry,"content_update"],["DELETE",entry,"content_delete"],["POST",entry+"/file-download","content_file_read"],["POST","/file-uploads","content_file_upload"],["POST","/file-uploads/upl_"+"a".repeat(32)+"/complete","content_file_upload"]] as const;
  it.each(cases)("matches exact %s %s", (method,tail,operation)=>{
    expect(contentRouteOperation(method,root+tail)).toEqual({spaceId:"spc_test",modelKey:"managed_thing",operation});
    expect(oauthExecutionRouteAllowed(method,root+tail,"spc_test",true)).toBe(true);
    expect(oauthExecutionRouteAllowed(method,root+tail,"spc_test",false)).toBe(contentOperationAccess(operation)==="read");
    expect(oauthExecutionRouteAllowed(method,root+tail,"spc_other",true)).toBe(false);
  });
  it("rejects invalid methods and tails",()=>{
    expect(contentRouteOperation("GET",root+entry)).toBeNull();
    expect(contentRouteOperation("POST",root+"/file-uploads/wrong/complete")).toBeNull();
    expect(contentRouteOperation("PATCH",root+"/wrong")).toBeNull();
    expect(CONTENT_OPERATIONS).toHaveLength(6);
  });
});
