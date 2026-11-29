import { describe, expect, it } from "vitest";
import { batchBaseOperation, isOAuthBatchPath, oauthBatchSelection, projectNativeBatchInput } from "../src/mcp-batch-operation";
import { oauthExecutionRouteAllowed } from "../src/auth";
import type { ModelContractSnapshot } from "../src/model-contract";
const path = "/api/v1/spaces/spc_example/models/batch";
const create = (modelKey = "task") => ({operation:"create",modelKey,data:{name:"Synthetic"}});
describe("OAuth Native Batch narrow boundary", () => {
  it("allows only the selected Space write route and bounded homogeneous items", () => {
    expect(isOAuthBatchPath("POST",path)).toBe(true);
    expect(oauthExecutionRouteAllowed("POST",path,"spc_example",false)).toBe(false);
    expect(oauthExecutionRouteAllowed("POST",path,"spc_other",true)).toBe(false);
    expect(oauthExecutionRouteAllowed("POST",path,"spc_example",true)).toBe(true);
    for(const size of [1,20]) expect(oauthBatchSelection({operations:Array.from({length:size},()=>create())})).toEqual({modelKey:"task",operation:"create",count:size});
    for(const size of [0,21]) expect(()=>oauthBatchSelection({operations:Array.from({length:size},()=>create())})).toThrow();
    expect(batchBaseOperation("batch_create")).toBe("create");
    expect(batchBaseOperation("batch_query")).toBeNull();
  });
  it("denies mixed operations, model, selector overrides, relation edges and malformed flags before any mutation", () => {
    for(const atomicConsistency of [true,false]) {
      for(const operations of [[create(),create("event")],[create(),{operation:"delete",modelKey:"task",recordId:"rec_fake"}],
        [{...create(),delegationId:"dlg_fake"}],[{...create(),clientRef:"fake"}],[{...create(),semanticRelations:[]}],[null]]) {
        expect(()=>oauthBatchSelection({operations,atomicConsistency})).toThrow();
      }
      expect(()=>oauthBatchSelection({operations:[create()],atomicConsistency,delegationId:"dlg_fake"})).toThrow();
    }
    expect(()=>oauthBatchSelection({operations:[create()],atomicConsistency:"false"})).toThrow();
  });
  it("projects immutable Batch variant without exposing unrelated models or duplicating field schema", () => {
    const contract = {openapi:{components:{schemas:{
      BatchMutationRequest:{properties:{operations:{type:"array",minItems:1,maxItems:20},atomicConsistency:{type:"boolean",default:true}}},
      BatchOperation:{oneOf:[{$ref:"#/components/schemas/TaskBatchCreateOperation"}]},
      TaskBatchCreateOperation:{type:"object",required:["operation","modelKey","data"],additionalProperties:false,properties:{
        operation:{const:"create"},modelKey:{const:"task"},data:{$ref:"#/components/schemas/TaskCreate"},delegationId:{type:"string"},clientRef:{type:"string"},semanticRelations:{type:"array"}}},
      TaskCreate:{type:"object",required:["name"],properties:{name:{type:"string"}},additionalProperties:false},
    }}}} as unknown as ModelContractSnapshot;
    const projected=projectNativeBatchInput(contract,"task","create");
    expect(projected).toMatchObject({properties:{operations:{minItems:1,maxItems:20,items:{properties:{operation:{const:"create"},modelKey:{const:"task"},data:{$ref:"#/$defs/TaskCreate"}}}}},$defs:{TaskCreate:{required:["name"]}}});
    expect(JSON.stringify(projected)).not.toContain("delegationId");
    expect(JSON.stringify(projected)).not.toContain("semanticRelations");
    expect(projectNativeBatchInput(contract,"event","create")).toBeNull();
  });
});
