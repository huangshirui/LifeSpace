const $ = id => document.getElementById(id);
const REQUEST = /^arq_[a-f0-9]{32}$/u;
const labels = {content_list:"查看补充内容",content_create:"添加补充内容",content_update:"修改补充内容",content_delete:"删除补充内容",content_file_read:"下载内容附件",content_file_upload:"上传内容附件",get:"读取单条记录",query:"查询记录",file_read:"读取记录附件",file_upload:"上传附件（创建及完成上传会话）",create:"创建记录",update:"修改记录",delete:"删除记录",relation_create:"创建语义关系",relation_get:"读取语义关系",relation_query:"查询语义关系",relation_delete:"删除语义关系（不删除记录）"};
const id = new URL(location.href).searchParams.get("request_id");
let csrf = "", busy = false, record = null;
const chosenMode=()=>document.querySelector('input[name="delegation-mode"]:checked')?.value||"once";
const requestedOperations=()=>record?.operations??(record?[{modelKey:record.modelKey,operation:record.operation}]:[]);
function updateLifetime(){
  const once=document.querySelector('input[name="delegation-mode"][value="once"]');
  const timed=document.querySelector('input[name="delegation-mode"][value="timed"]');
  const upload=requestedOperations().some(item=>["file_upload","content_file_upload"].includes(item.operation));
  if(once){once.disabled=upload;if(upload&&once.checked&&timed)timed.checked=true;}
  const mode=chosenMode();
  $("duration").disabled=mode!=="timed";
  $("approve").textContent=mode==="once"?"允许这一次":mode==="timed"?"允许限时操作":"允许长期操作";
  $("lifetime-warning").textContent=mode==="once"?(requestedOperations().length>1?"每项操作最多执行一次；批准后 30 分钟内有效。":"仅一次执行；批准后 30 分钟内有效。")
    :mode==="timed"?"授权期间可反复执行上述模型操作，直到过期或被你撤销。"
    :"高权限提醒：此授权不会自动过期，Agent 可持续执行上述模型操作，直到你主动撤销。";
  if(upload)$("lifetime-warning").textContent+=" 上传需要创建及完成两个步骤，不支持一次性委托。此授权不包含记录创建或修改。";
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
  const models=[...new Set(items.map(x=>x.modelKey))];
  const fields = {
    agent:request.agentId,application:request.applicationId,client:request.clientId,
    space:request.spaceId,resource:request.resource,model:models.join("、"),
    operation:items.length===1?(labels[items[0].operation]||items[0].operation):items.length+" 项独立操作",
    reason:request.reason,expiry:new Date(request.expiresAt).toLocaleString(),
  };
  for(const [key,value] of Object.entries(fields))$(key).textContent=value;
  const list=$("operations-list");
  list.replaceChildren();
  for(const item of items){
    const row=document.createElement("li");
    row.textContent=item.modelKey+" · "+(labels[item.operation]||item.operation);
    list.append(row);
  }
  $("user").textContent="已登录："+user.displayName;
}
function finish(status) {
  show("loading",false);show("error",false);show("content",false);show("done",true);
  $("done-title").textContent=status==="approved"?"委托已获批准":"已拒绝本次委托";
  $("done-message").textContent=status==="approved"?
    "已记录你选择的委托期限，仍须实时满足 OAuth、Space / Grant 与模型权限。你可以在授权管理页撤销。":
    "本次申请未产生 Delegation。";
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
    const detail=mode==="timed"?"在 "+$("duration").selectedOptions[0].textContent+" 内可重复执行"
      :"长期有效，直到你主动撤销";
    if(!confirm("确认允许这个 Agent "+detail+"？\\n它可以在授权范围内重复执行所选操作。"))return;
  }
  busy=true;$("approve").disabled=true;$("deny").disabled=true;
  try{
    const status=await call("/api/delegation/"+(approve?"approve":"deny"),{
      method:"POST",headers:{"content-type":"application/json","x-lifespace-csrf":csrf},
      body:JSON.stringify({intent:approve?"approve-user-delegation":"deny-user-delegation",requestId:id,
        ...(approve?{mode,...(mode==="timed"?{durationMinutes:Number($("duration").value)}:{})}:{})}),
    });
    finish(status.status);
  }catch(e){error(e.message||"委托确认失败");}
  finally{busy=false;$("approve").disabled=false;$("deny").disabled=false;}
}
document.querySelectorAll('input[name="delegation-mode"]').forEach(el=>el.addEventListener("change",updateLifetime));
updateLifetime();
$("retry").addEventListener("click",()=>{show("error",false);show("loading",true);init();});
$("approve").addEventListener("click",()=>decide(true));
$("deny").addEventListener("click",()=>decide(false));
init();
