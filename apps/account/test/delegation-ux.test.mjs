import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const html=readFileSync(new URL("../public/delegation.html",import.meta.url),"utf8");
const script=readFileSync(new URL("../public/delegation.js",import.meta.url),"utf8");
function harness(){
  const create=()=>({textContent:"",dataset:{},children:[],hidden:false,disabled:false,
    handlers:{},classList:{toggle(name,force){if(name==="hidden")this.owner.hidden=force;}},append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},addEventListener(type,fn){this.handlers[type]=fn;},focus(){}});
  const radioGroup=(values,first)=>values.map(value=>({
    value,disabled:false,_checked:value===first,handlers:{},
    get checked(){return this._checked;},
    set checked(v){if(v)groupByRadio.get(this).forEach(other=>other._checked=false);this._checked=v;},
    addEventListener(type,fn){this.handlers[type]=fn;}
  }));
  const groupByRadio=new Map();
  const nodes=new Map([...html.matchAll(/\bid="([^"]+)"/gu)].map(m=>[m[1],create()]));
  for(const node of nodes.values())node.classList.owner=node;
  const radios=radioGroup(["once","timed","until_revoked"],"once");
  const durations=radioGroup(["60","1440","10080"],null);
  for(const group of [radios,durations])for(const radio of group)groupByRadio.set(radio,group);
  const groupFor=s=>s.includes('name="delegation-duration"')?durations:radios;
  const calls=[],timers=new Map();let nextTimer=0,closeCalls=0;
  const context={URL,setInterval:fn=>{timers.set(++nextTimer,fn);return nextTimer;},clearInterval:id=>timers.delete(id),window:{close(){closeCalls++;}},location:{href:"https://account.example.test/delegation?request_id=arq_"+"a".repeat(32)},
    document:{title:"授权确认 · LifeSpace",getElementById:id=>nodes.get(id),createElement:create,
      querySelector:s=>s.endsWith(":checked")?groupFor(s).find(r=>r.checked):groupFor(s).find(r=>s.includes('value="'+r.value+'"')),
      querySelectorAll:groupFor},
    confirm:()=>true,fetch:async(path,options)=>{calls.push({path,options});return {ok:true,json:async()=>({data:{status:path.endsWith("/deny")?"denied":"approved"}})};}};
  runInNewContext(script.replace(/^import .*\n/u,"").replace(/\ninit\(\);\s*$/u,""),context);
  const set=(ops,presentation)=>runInNewContext("record = "+JSON.stringify({
    operations:ops,presentation,status:"pending",agentId:"agt_"+"a".repeat(32),applicationId:"app_"+"b".repeat(32),
    spaceId:"spc_"+"c".repeat(32),clientId:"https://example.test/client.json",
    resource:"https://core.example.test/mcp/resource",reason:"test reason",expiresAt:"2026-12-03T00:00:00Z"
  })+";csrf='test-csrf';fill(record,{displayName:'Test User'});updateLifetime();",context);
  const choose=mode=>{radios.forEach(r=>r.checked=r.value===mode);runInNewContext("updateLifetime()",context);};
  const chooseDuration=value=>{const radio=durations.find(r=>r.value===value);radio.checked=true;radio.handlers.click();};
  return {nodes,radios,durations,context,set,choose,chooseDuration,calls,timers,tick(){for(const fn of [...timers.values()])fn();},get closeCalls(){return closeCalls;}};
}
test("read-only composite approval uses projected model labels and exact once semantics",()=>{
  const h=harness();
  const ops=[{modelKey:"health_concern",operation:"query"},{modelKey:"health_assessment",operation:"get"}];
  h.set(ops,{operations:ops.map((item,i)=>({...item,modelName:["健康关注","健康评估"][i],access:"read",operationName:item.operation}))});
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
  h.chooseDuration("1440");
  assert.equal(h.nodes.get("approve").textContent,"允许访问 24 小时");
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
  assert.equal(h.nodes.get("approve").textContent,"允许长期访问");
  assert.match(h.nodes.get("lifetime-warning").textContent,/不会自动过期/u);
  assert.equal(h.radios[2].checked,true);
  assert.equal(h.durations.some(d=>d.checked),false);
});

test("dynamic model and Action display use exact server metadata, not a local dictionary",()=>{
  const h=harness();
  const ops=[{modelKey:"custom_fixture",operation:"action:archive"}];
  h.set(ops,{clientName:"Claimed Client",applicationName:"Fixture App",agentName:"Fixture Agent",spaceName:"Fixture Space",
    verifiedVendor:false,operations:[{...ops[0],modelName:"动态对象",operationName:"归档对象",access:"write"}]});
  assert.equal(h.nodes.get("client-label").textContent,"Claimed Client · example.test");
  assert.match(h.nodes.get("space-label").textContent,/Fixture Space/u);
  assert.match(h.nodes.get("application-label").textContent,/Fixture App/u);
  assert.match(h.nodes.get("agent-label").textContent,/Fixture Agent/u);
  assert.equal(h.nodes.get("operations-list").children[0].children[0].textContent,"动态对象");
  assert.equal(h.nodes.get("operations-list").children[0].children[1].children[0].children[0].textContent,"归档对象");
  assert.equal(h.nodes.get("operations-list").children[0].children[1].children[0].children[1].textContent,"变更");
  assert.equal(h.nodes.get("operation-warning").dataset.level,"caution");
  assert.equal(h.nodes.get("exact-operations").children[0].textContent,"custom_fixture / action:archive");
});
test("older Core without metadata uses exact keys and unknown access warning",()=>{
  const h=harness();
  h.set([{modelKey:"custom_fixture",operation:"action:archive"}]);
  assert.equal(h.nodes.get("operations-list").children[0].children[0].textContent,"custom_fixture");
  assert.equal(h.nodes.get("operation-warning").dataset.level,"danger");
});

test("prototype uses standalone brand, direct duration radios and full-width action footer, no site header or select",()=>{
  assert.doesNotMatch(html,/<header\b|<select\b/u);
  assert.match(html,/LifeSpace <span>账户中心/u);
  assert.match(html,/目标应用/u);
  assert.match(html,/申请访问的权限/u);
  assert.match(html,/允许访问多久/u);
  assert.deepEqual([...html.matchAll(/name="delegation-duration" value="(\d+)"/gu)].map(m=>m[1]),["60","1440","10080"]);
  assert.ok(html.indexOf('id="deny"')<html.indexOf('id="expiry"'));
});
test("any duration radio directly selects timed mode and exact existing payload",async()=>{
  for(const value of ["60","1440","10080"]){
    const h=harness();
    h.set([{modelKey:"activity",operation:"query"}]);
    assert.equal(h.nodes.get("approve").textContent,"允许本次访问");
    assert.equal(h.durations.some(d=>d.checked),false);
    h.chooseDuration(value);
    assert.equal(h.radios[1].checked,true);
    assert.equal(h.radios[0].checked,false);
    await runInNewContext("decide(true)",h.context);
    assert.equal(JSON.parse(h.calls[0].options.body).durationMinutes,Number(value));
    assert.equal(JSON.parse(h.calls[0].options.body).mode,"timed");
  }
});
test("named subjects are clean and exact IDs remain in details; relation writes are not described as record updates",()=>{
  const h=harness();
  const ops=[{modelKey:"health_concern",operation:"query"},{modelKey:"health_concern",operation:"relation_create"}];
  h.set(ops,{clientName:"Client",applicationName:"App",agentName:"Agent",spaceName:"Space",
    operations:ops.map((o,i)=>({...o,modelName:"健康关注",access:i?"write":"read",operationName:o.operation}))});
  assert.equal(h.nodes.get("page-title").textContent,"Client 请求访问你的数据");
  assert.equal(h.nodes.get("application-label").textContent,"App");
  assert.equal(h.nodes.get("space-label").textContent,"Space");
  assert.equal(h.nodes.get("agent-label").textContent,"Agent");
  assert.match(h.nodes.get("application").textContent,/^app_/u);
  const entries=h.nodes.get("operations-list").children[0].children[1].children;
  assert.equal(entries[0].children[1].textContent,"只读");
  assert.equal(entries[1].children[1].textContent,"变更");
  assert.match(h.nodes.get("operation-warning").textContent,/创建列出的语义关系/u);
  assert.doesNotMatch(h.nodes.get("operation-warning").textContent,/影响多条记录/u);
});

test("fresh approved result has independent title, exact selected lifetime and five second close fallback",async()=>{
  const h=harness();
  h.set([{modelKey:"activity",operation:"query"}]);
  h.chooseDuration("1440");
  await runInNewContext("decide(true)",h.context);
  assert.equal(h.context.document.title,"授权成功 · LifeSpace");
  assert.equal(h.nodes.get("done-lifetime").textContent,"24 小时");
  assert.equal(h.nodes.get("request-heading").hidden,true);
  assert.match(h.nodes.get("close-countdown").textContent,/5 秒/u);
  for(let i=0;i<4;i++)h.tick();
  assert.equal(h.closeCalls,0);
  h.tick();
  assert.equal(h.closeCalls,1);
  assert.equal(h.timers.size,0);
  assert.equal(h.nodes.get("done").hidden,false);
  assert.match(h.nodes.get("close-hint").textContent,/手动关闭/u);
  assert.equal(h.context.location.href,"https://account.example.test/delegation?request_id=arq_"+"a".repeat(32));
});
test("fresh denied result can cancel auto close and manually close",async()=>{
  const h=harness();
  h.set([{modelKey:"activity",operation:"query"}]);
  await runInNewContext("decide(false)",h.context);
  assert.equal(h.context.document.title,"授权已拒绝 · LifeSpace");
  assert.equal(h.nodes.get("done-lifetime-row").hidden,true);
  assert.match(h.nodes.get("done-message").textContent,/未产生授权/u);
  h.nodes.get("stay-page").handlers.click();
  for(let i=0;i<6;i++)h.tick();
  assert.equal(h.closeCalls,0);
  h.nodes.get("close-page").handlers.click();
  assert.equal(h.closeCalls,1);
});
test("historical result does not close automatically or invent lifetime; errors never close",()=>{
  const h=harness();
  h.set([{modelKey:"activity",operation:"query"}]);
  runInNewContext('finish("approved")',h.context);
  assert.equal(h.timers.size,0);
  assert.equal(h.nodes.get("done-lifetime-row").hidden,true);
  runInNewContext('error("expired",true)',h.context);
  assert.equal(h.context.document.title,"授权已过期 · LifeSpace");
  assert.equal(h.timers.size,0);
  runInNewContext('error("failed")',h.context);
  assert.equal(h.context.document.title,"授权失败 · LifeSpace");
  assert.equal(h.timers.size,0);
  assert.match(html,/<title>授权确认 · LifeSpace<\/title>/u);
});
