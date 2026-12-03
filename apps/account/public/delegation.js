const $ = id => document.getElementById(id);
const REQUEST = /^arq_[a-f0-9]{32}$/u;
const labels = {content_list:"查看补充内容",content_create:"添加补充内容",content_update:"修改补充内容",content_delete:"删除补充内容",content_file_read:"下载内容附件",content_file_upload:"上传内容附件",get:"读取单条记录",query:"查询记录",file_read:"读取记录附件",file_upload:"上传附件（创建及完成上传会话）",create:"创建记录",update:"修改记录",delete:"删除记录",relation_create:"创建语义关系",relation_get:"读取语义关系",relation_query:"查询语义关系",relation_delete:"删除语义关系（不删除记录）"};
const readOps=new Set(["get","query","file_read","content_list","content_file_read","relation_get","relation_query"]);
const deleteOps=new Set(["delete","content_delete","relation_delete"]);
const writeOps=new Set(["create","update","file_upload","content_create","content_update","content_file_upload","relation_create"]);
const uploadOps=new Set(["file_upload","content_file_upload"]);
// Generic language fallback for existing untitled Actions, not a model or permission registry.
const actionVerbs=Object.freeze({complete:"完成",cancel:"取消",reopen:"重新打开",pause:"暂停",resume:"恢复",achieve:"达成",abandon:"放弃",fulfill:"实现",archive:"归档",restore:"恢复",retire:"退役"});
function operationLabel(item){
  if(Object.hasOwn(labels,item.operation))return labels[item.operation];
  if(item.operation.startsWith("action:")){
    const key=item.operation.slice(7);
    if(item.operationName&&item.operationName!==key&&item.operationName!==item.operation)return item.operationName;
    return Object.hasOwn(actionVerbs,key)?actionVerbs[key]+"（"+key+"）":"执行业务操作："+key;
  }
  return item.operationName&&item.operationName!==item.operation?item.operationName:"执行 "+item.operation;
}
const operationAccess=item=>item.access??(readOps.has(item.operation)?"read":writeOps.has(item.operation)||deleteOps.has(item.operation)?"write":null);
const shortId=value=>value.slice(0,4)+"…"+value.slice(-8);
function clientLabel(value){
  try {const url=new URL(value);if(url.protocol==="https:")return url.host;}catch {}
  return "第三方 OAuth 客户端";
}
function riskSummary(items){
  const ops=items.map(item=>item.operation);
  const hasRead=items.some(item=>operationAccess(item)==="read");
  const hasWrite=items.some(item=>operationAccess(item)==="write"&&!deleteOps.has(item.operation));
  const hasDelete=ops.some(op=>deleteOps.has(op));
  const hasUnknown=items.some(item=>operationAccess(item)===null);
  const onlyRead=items.length>0&&items.every(item=>operationAccess(item)==="read")&&!hasDelete;
  const notes=[];
  const health=items.some(item=>item.modelKey.startsWith("health_"));
  if(onlyRead)notes.push(health?"本次申请涉及健康相关数据，但仅允许读取，不包含新增、修改或删除。":"本次仅允许读取上述数据，不包含新增、修改或删除。");
  else {
    if(hasRead)notes.push("允许读取列出的数据。");
    if(hasWrite){
      if(ops.includes("relation_create"))notes.push("允许创建列出的语义关系。");
      if(items.some(item=>operationAccess(item)==="write"&&!deleteOps.has(item.operation)&&item.operation!=="relation_create"))notes.push("允许执行列出的变更操作，可能影响多条记录或附件。");
    }
    if(ops.includes("delete"))notes.push("包含删除记录权限，删除后可能无法恢复。");
    if(ops.includes("content_delete"))notes.push("包含删除补充内容权限。");
    if(ops.includes("relation_delete"))notes.push("包含删除语义关系权限，不包含因此删除记录的权限。");
    if(hasUnknown)notes.push("包含其他操作，请核对精确操作与实际影响。");
  }
  if(health&&!onlyRead)notes.push("涉及健康相关数据，请确认你愿意授权上述操作。");
  return {text:notes.join(" "),level:hasDelete||hasUnknown?"danger":hasWrite?"caution":"read"};
}
const id = new URL(location.href).searchParams.get("request_id");
let csrf = "", busy = false, record = null;
const chosenMode=()=>document.querySelector('input[name="delegation-mode"]:checked')?.value||"once";
const durations=Object.freeze({"60":"1 小时","1440":"24 小时","10080":"7 天"});
const chosenDuration=()=>document.querySelector('input[name="delegation-duration"]:checked')?.value||"60";
const durationLabel=()=>durations[chosenDuration()];
const requestedOperations=()=>record?.presentation?.operations??record?.operations??(record?[{modelKey:record.modelKey,operation:record.operation}]:[]);
function updateLifetime(){
  const once=document.querySelector('input[name="delegation-mode"][value="once"]');
  const timed=document.querySelector('input[name="delegation-mode"][value="timed"]');
  const items=requestedOperations();
  const upload=items.some(item=>uploadOps.has(item.operation));
  if(once){once.disabled=upload;if(upload&&once.checked&&timed)timed.checked=true;}
  const mode=chosenMode();
  const durationRadios=[...document.querySelectorAll('input[name="delegation-duration"]')];
  for(const el of durationRadios){
    el.disabled=false;
    if(mode!=="timed")el.checked=false;
  }
  if(mode==="timed"&&!durationRadios.some(el=>el.checked))durationRadios[0].checked=true;
  show("once-default",!upload);
  $("once-description").textContent=upload?"上传需要多个步骤，不支持仅本次授权。":items.length>1?"每项操作最多执行一次，批准后 30 分钟内有效。":"最多执行一次，批准后 30 分钟内有效。";
  const duration=durationLabel();
  $("approve").textContent=mode==="once"?"允许本次访问":mode==="timed"?"允许访问 "+duration:"允许长期访问";
  show("lifetime-warning",upload||mode==="until_revoked");
  $("lifetime-warning").textContent=mode==="once"?(items.length>1?"每项操作最多执行一次；批准后 30 分钟内有效。":"批准后 30 分钟内可执行一次。")
    :mode==="timed"?"批准后 "+duration+" 内可重复执行上述操作，直到到期或被你撤销。"
    :"此授权不会自动过期，Agent 可持续执行上述操作，直到你主动撤销。";
  $("lifetime-warning").classList.toggle("approval-long-term",mode==="until_revoked");
  if(upload)$("lifetime-warning").textContent+=" 上传权限本身不包含记录创建或修改；其他操作以上方清单为准。";
}
const show = (key,yes) => $(key).classList.toggle("hidden",!yes);
async function call(path,options={}) {
  const reply = await fetch(path,{...options,credentials:"same-origin",
    headers:{accept:"application/json",...(options.headers||{})}});
  const result = await reply.json().catch(()=>null);
  if (!reply.ok || !result?.data) throw new Error(result?.error?.message||"服务器拒绝了该请求");
  return result.data;
}
function error(message) {
  show("loading",false);show("content",false);show("done",false);show("error",true);
  $("error-message").textContent=message;
}
function fill(request,user){
  const items=requestedOperations();
  const presentation=request.presentation;
  const named=(name,id)=>name||shortId(id);
  const fields={
    agent:request.agentId,application:request.applicationId,client:request.clientId,
    space:request.spaceId,resource:request.resource,reason:request.reason,
    expiry:new Date(request.expiresAt).toLocaleString("zh-CN"),
    "page-title":(presentation?.clientName||clientLabel(request.clientId))+" 请求访问你的数据",
    "client-origin":clientLabel(request.clientId),
    "client-label":presentation?.clientName?presentation.clientName+" · "+clientLabel(request.clientId):clientLabel(request.clientId),
    "space-label":named(presentation?.spaceName,request.spaceId),
    "application-label":named(presentation?.applicationName,request.applicationId),
    "agent-label":named(presentation?.agentName,request.agentId),
    "operation-count":items.length+" 项独立操作，仅限以下范围。",
  };
  for(const [key,value] of Object.entries(fields))$(key).textContent=value;
  const list=$("operations-list"),exact=$("exact-operations");
  list.replaceChildren();exact.replaceChildren();
  const groups=new Map();
  for(const item of items){
    if(!groups.has(item.modelKey))groups.set(item.modelKey,[]);
    groups.get(item.modelKey).push(item);
    const code=document.createElement("code");
    code.textContent=item.modelKey+" / "+item.operation;
    exact.append(code);
  }
  for(const [modelKey,operations] of groups){
    const row=document.createElement("li");
    const model=document.createElement("strong");
    model.textContent=operations[0].modelName||modelKey;
    const descriptions=document.createElement("ul");
    for(const item of operations){
      const entry=document.createElement("li");
      const label=document.createElement("span");
      label.textContent=operationLabel(item);
      const chip=document.createElement("span");
      const access=operationAccess(item);
      chip.className="approval-access";
      chip.dataset.access=deleteOps.has(item.operation)?"delete":access||"unknown";
      chip.textContent=deleteOps.has(item.operation)?"删除":access==="read"?"只读":access==="write"?"变更":"核对";
      entry.append(label,chip);
      descriptions.append(entry);
    }
    row.append(model,descriptions);list.append(row);
  }
  const risk=riskSummary(items);
  $("operation-warning").textContent=risk.text;
  $("operation-warning").dataset.level=risk.level;
  $("user").textContent="已登录："+user.displayName;
}
function finish(status) {
  show("loading",false);show("error",false);show("content",false);show("done",true);
  $("done-title").textContent=status==="approved"?"委托已获批准":"已拒绝本次委托";
  $("done-message").textContent=status==="approved"?
    "已按你选择的期限批准所列操作。每次执行仍需通过当前权限检查，你可以在授权管理页撤销。":
    "本次申请未产生授权。";
}
async function init(){
  if(!REQUEST.test(id||"")) {error("无效的委托确认链接");return;}
  try {
    const [session,request]=await Promise.all([
      call("/api/session"),
      call("/api/delegation/request?request_id="+encodeURIComponent(id))
    ]);
    csrf=session.csrfToken;record=request;
    if(!csrf||!session.user?.id)throw new Error("登录会话无法确认");
    if(request.status==="approved"||request.status==="denied"){finish(request.status);return;}
    if(request.status!=="pending")throw new Error("申请已过期，请让 Agent 重新发起");
    fill(request,session.user);
    updateLifetime();
    show("loading",false);show("error",false);show("content",true);
  } catch(e){error(e.message||"无法加载委托申请");}
}
async function decide(approve){
  if(busy||!record||record.status!=="pending"||!csrf)return;
  const mode=chosenMode();
  if(approve && requestedOperations().some(item=>["file_upload","content_file_upload"].includes(item.operation)) && mode==="once")return;
  if(approve && mode!=="once"){
    const detail=mode==="timed"?"在 "+durationLabel()+" 内可重复执行"
      :"长期有效，直到你主动撤销";
    if(!confirm("确认允许这个 Agent "+detail+"？\n它可以在授权范围内重复执行所选操作。"))return;
  }
  busy=true;$("approve").disabled=true;$("deny").disabled=true;
  try{
    const status=await call("/api/delegation/"+(approve?"approve":"deny"),{
      method:"POST",headers:{"content-type":"application/json","x-lifespace-csrf":csrf},
      body:JSON.stringify({intent:approve?"approve-user-delegation":"deny-user-delegation",requestId:id,
        ...(approve?{mode,...(mode==="timed"?{durationMinutes:Number(chosenDuration())}:{})}:{})}),
    });
    finish(status.status);
  }catch(e){error(e.message||"委托确认失败");}
  finally{busy=false;$("approve").disabled=false;$("deny").disabled=false;}
}
document.querySelectorAll('input[name="delegation-mode"]').forEach(el=>el.addEventListener("change",updateLifetime));
updateLifetime();
document.querySelectorAll('input[name="delegation-duration"]').forEach(el=>{
  const selectTimed=()=>{document.querySelector('input[name="delegation-mode"][value="timed"]').checked=true;updateLifetime();};
  el.addEventListener("click",selectTimed);el.addEventListener("change",selectTimed);
});
$("retry").addEventListener("click",()=>{show("error",false);show("loading",true);init();});
$("approve").addEventListener("click",()=>decide(true));
$("deny").addEventListener("click",()=>decide(false));
init();
