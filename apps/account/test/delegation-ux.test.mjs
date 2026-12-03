import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { displayModelName } from "../public/capability-labels.js";

const html=readFileSync(new URL("../public/delegation.html",import.meta.url),"utf8");
const script=readFileSync(new URL("../public/delegation.js",import.meta.url),"utf8");
function harness(){
  const create=()=>({textContent:"",dataset:{},children:[],hidden:false,disabled:false,
    classList:{toggle(){}},append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},addEventListener(){}});
  const nodes=new Map([...html.matchAll(/\bid="([^"]+)"/gu)].map(m=>[m[1],create()]));
  const once={value:"once",checked:true,disabled:false,addEventListener(){}};
  const timed={value:"timed",checked:false,disabled:false,addEventListener(){}};
  const long={value:"until_revoked",checked:false,disabled:false,addEventListener(){}};
  const radios=[once,timed,long];
  const duration=nodes.get("duration");
  duration.value="60";duration.selectedOptions=[{textContent:"1 小时"}];
  const calls=[];
  const context={displayModelName,URL,location:{href:"https://account.example.test/delegation?request_id=arq_"+"a".repeat(32)},
    document:{getElementById:id=>nodes.get(id),createElement:create,
      querySelector:s=>s.endsWith(":checked")?radios.find(r=>r.checked):radios.find(r=>s.includes('value="'+r.value+'"')),
      querySelectorAll:()=>radios},
    confirm:()=>true,fetch:async(path,options)=>{calls.push({path,options});return {ok:true,json:async()=>({data:{status:"approved"}})};}};
  runInNewContext(script.replace(/^import .*\n/u,"").replace(/\ninit\(\);\s*$/u,""),context);
  const set=(ops)=>runInNewContext("record = "+JSON.stringify({
    operations:ops,status:"pending",agentId:"agt_"+"a".repeat(32),applicationId:"app_"+"b".repeat(32),
    spaceId:"spc_"+"c".repeat(32),clientId:"https://example.test/client.json",
    resource:"https://core.example.test/mcp/resource",reason:"test reason",expiresAt:"2026-12-03T00:00:00Z"
  })+";csrf='test-csrf';fill(record,{displayName:'Test User'});updateLifetime();",context);
  const choose=mode=>{radios.forEach(r=>r.checked=r.value===mode);runInNewContext("updateLifetime()",context);};
  return {nodes,radios,context,set,choose,calls};
}
test("read-only composite approval uses shared model labels and exact once semantics",()=>{
  const h=harness();
  h.set([{modelKey:"health_concern",operation:"query"},{modelKey:"health_assessment",operation:"get"}]);
  assert.match(h.nodes.get("operation-warning").textContent,/仅允许读取/u);
  assert.match(h.nodes.get("operation-warning").textContent,/健康相关数据/u);
  assert.equal(h.nodes.get("operation-warning").dataset.level,"read");
  assert.equal(h.nodes.get("operations-list").children[0].children[0].textContent,"健康关注");
  assert.equal(h.nodes.get("exact-operations").children[0].textContent,"health_concern / query");
  assert.match(h.nodes.get("once-description").textContent,/每项操作最多执行一次/u);
  assert.equal(h.nodes.get("client-label").textContent,"example.test");
});
test("timed selection reflects exact duration and preserves approve payload and CSRF",async()=>{
  const h=harness();
  h.set([{modelKey:"activity",operation:"update"},{modelKey:"activity",operation:"delete"}]);
  assert.equal(h.nodes.get("operation-warning").dataset.level,"danger");
  assert.match(h.nodes.get("operation-warning").textContent,/删除记录/u);
  assert.equal(h.nodes.get("operations-list").children.length,1);
  h.choose("timed");
  const d=h.nodes.get("duration");d.value="1440";d.selectedOptions=[{textContent:"24 小时"}];
  runInNewContext("updateLifetime()",h.context);
  assert.equal(h.nodes.get("approve").textContent,"允许 24 小时");
  await runInNewContext("decide(true)",h.context);
  assert.deepEqual(JSON.parse(h.calls[0].options.body),{intent:"approve-user-delegation",requestId:"arq_"+"a".repeat(32),mode:"timed",durationMinutes:1440});
  assert.equal(h.calls[0].options.headers["x-lifespace-csrf"],"test-csrf");
});
test("upload disables once and switches to timed, deny payload remains unchanged",async()=>{
  const h=harness();
  h.set([{modelKey:"activity",operation:"file_upload"}]);
  assert.equal(h.radios[0].disabled,true);
  assert.equal(h.radios[1].checked,true);
  assert.match(h.nodes.get("once-description").textContent,/不支持仅本次/u);
  await runInNewContext("decide(false)",h.context);
  assert.equal(h.calls[0].path,"/api/delegation/deny");
  assert.deepEqual(JSON.parse(h.calls[0].options.body),{intent:"deny-user-delegation",requestId:"arq_"+"a".repeat(32)});
});
test("long-term authorization and exact relation deletion remain distinct",()=>{
  const h=harness();
  h.set([{modelKey:"activity",operation:"relation_delete"}]);
  assert.match(h.nodes.get("operation-warning").textContent,/删除语义关系/u);
  h.choose("until_revoked");
  assert.equal(h.nodes.get("approve").textContent,"允许长期授权");
  assert.match(h.nodes.get("lifetime-warning").textContent,/不会自动过期/u);
  assert.equal(h.nodes.get("duration").disabled,true);
});
