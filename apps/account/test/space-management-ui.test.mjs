import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import test from "node:test";

const source=readFileSync(new URL("../public/center.js",import.meta.url),"utf8");
const A="spc_"+"a".repeat(32),B="spc_"+"b".repeat(32),USER="usr_test";
const info={id:A,name:"Space A",timezone:"UTC",version:2,access:"owner"};
const member={userId:"usr_child",displayName:"Child",role:"editor",version:3};
const token="LS-ABCD-EFGH-JKLM-NPQR";
const invite={id:"inv_"+"c".repeat(32),tokenPrefix:"LS-ABCD",role:"editor",status:"active",usedCount:0,maxUses:1,expiresAt:"2026-11-18T00:00:00Z"};
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function node(tag="div"){
  return {tag,textContent:"",value:"",children:[],hidden:false,disabled:false,dataset:{},events:new Map(),
    classList:{add(){},remove(){},toggle(){},contains(){return false;}},
    append(...children){this.children.push(...children);},
    replaceChildren(...children){this.children=children;},
    setAttribute(){},removeAttribute(){},addEventListener(type,fn){this.events.set(type,fn);},
    querySelectorAll(){return [];},showModal(){this.open=true;},close(){this.open=false;},
  };
}
function contains(node,text){return node.textContent.includes(text)||node.children.some(child=>contains(child,text));}
async function fixture(hash,access="owner",holdInvites=false){
  const nodes=new Map(),requests=[],location={hash};
  let releaseInvites;
  const element=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
  const fetch=async (url,options={})=>{
    requests.push({url,options});
    if(url==="/api/session?include=login-email")return Response.json({data:{user:{id:USER,displayName:"Test",avatarUrl:null},csrfToken:"test-csrf",loginEmail:{email:null,status:"unlinked",version:0}}});
    if(url==="/api/account/spaces")return Response.json({data:[{id:A,name:"Space A",role:access},{id:B,name:"Space B",role:"owner"}]});
    const base="/api/account/spaces/"+A;
    if(url===base)return Response.json({data:{...info,access}});
    if(url===base+"/members")return Response.json({data:[member]});
    if(url===base+"/encryption")return Response.json({data:null});
    if(url===base+"/invites"){
      if(holdInvites){holdInvites=false;return new Promise(resolve=>{releaseInvites=()=>resolve(Response.json({data:[invite]}));});}
      return Response.json({data:[invite]});
    }
    if(url===base+"/invites/create")return Response.json({data:{...invite,token}},{status:201});
    throw Error("Unexpected request "+url);
  };
  const window={addEventListener(){},history:{replaceState(_state,_title,hash){location.hash=hash;}}};
  const exposed=runInNewContext(source+"\n;({state,loadSpaces,selectSpacePage,navigate,openSpaceOperation})",{
    document:{getElementById:element,createElement:node,querySelectorAll:()=>[]},
    window,location,fetch,Response,URL,
  });
  await flush();await flush();
  return {element,requests,exposed,location,releaseInvites:()=>releaseInvites?.()};
}
test("Deep-linked invitation tab loads only selected Space and invites, member and settings tabs are real views",async()=>{
  const t=await fixture("#spaces/"+A+"/invites");
  assert.equal(t.exposed.state.space,A);
  assert.ok(t.requests.some(r=>r.url.endsWith("/invites")));
  assert.ok(!t.requests.some(r=>r.url.endsWith("/members")));
  assert.ok(contains(t.element("space-detail"),"创建邀请"));
  t.exposed.selectSpacePage(A,"members");await flush();
  assert.ok(contains(t.element("space-detail"),"Child"));
  assert.ok(contains(t.element("space-detail"),"调整角色"));
  t.exposed.selectSpacePage(A,"settings");await flush();
  assert.ok(contains(t.element("space-detail"),"注销空间"));
  assert.equal(t.location.hash,"#spaces/"+A+"/settings");
});
test("Unavailable deep link does not silently select a different Space",async()=>{
  const t=await fixture("#spaces/spc_missing/settings");
  assert.equal(t.exposed.state.space,null);
  assert.ok(contains(t.element("space-detail"),"当前不可访问"));
  assert.ok(!t.requests.some(r=>r.url.startsWith("/api/account/spaces/")));
});
test("Viewer cannot load invitations even from direct hash, and never sees owner close",async()=>{
  const t=await fixture("#spaces/"+A+"/invites","viewer");
  assert.ok(!t.requests.some(r=>r.url.endsWith("/invites")));
  assert.ok(contains(t.element("space-detail"),"不能管理邀请"));
  t.exposed.selectSpacePage(A,"settings");await flush();
  assert.ok(contains(t.element("space-detail"),"退出空间"));
  assert.ok(!contains(t.element("space-detail"),"注销空间"));
});
test("Stale invitation response cannot append into a newer settings view",async()=>{
  const t=await fixture("#spaces/"+A+"/invites","owner",true);
  t.exposed.selectSpacePage(A,"settings");await flush();
  t.releaseInvites();await flush();
  assert.ok(contains(t.element("space-detail"),"注销空间"));
  assert.ok(!contains(t.element("space-detail"),"LS-ABCD"));
});
test("Invitation plaintext stays in the one-time dialog and is cleared on close",async()=>{
  const t=await fixture("#spaces/"+A+"/invites");
  t.exposed.openSpaceOperation(info,"invite-create");
  const form=t.element("space-operation-form");
  await form.onsubmit({preventDefault(){}});
  assert.equal(t.element("space-operation-code").value,token);
  const mutation=t.requests.find(r=>r.url.endsWith("/invites/create"));
  assert.deepEqual(JSON.parse(mutation.options.body),{confirmSpaceId:A,intent:"create-space-invite",role:"editor",expiresInMinutes:1440,maxUses:1});
  t.element("space-operation-cancel").onclick();
  assert.equal(t.element("space-operation-code").value,"");
  assert.equal(t.element("space-operation-dialog").open,false);
  assert.ok(!contains(t.element("space-detail"),token));
});

test("Space settings shows encryption initialization only to Owner",async()=>{
  for(const access of ["owner","admin","viewer"]){
    const t=await fixture("#spaces/"+A+"/settings",access);await flush();
    assert.ok(contains(t.element("space-detail"),"数据加密"));
    assert.ok(contains(t.element("space-detail"),"尚未设置加密密码"));
    assert.equal(contains(t.element("space-detail"),"设置加密密码")&& !contains(t.element("space-detail"),"仅空间所有者"),access==="owner");
  }
});

test("Leaving and returning to Space settings refreshes encryption metadata",async()=>{
  const t=await fixture("#spaces/"+A+"/settings");await flush();
  const count=()=>t.requests.filter(r=>r.url.endsWith("/encryption")).length;
  const before=count();assert.ok(before>=1);
  t.location.hash="#account";t.exposed.navigate();
  t.location.hash="#spaces/"+A+"/settings";t.exposed.navigate();await flush();await flush();
  assert.ok(count()>before);
  assert.ok(contains(t.element("space-detail"),"尚未设置加密密码"));
});


test("Encryption form has a hidden initial status, native checkbox and grouped actions",async()=>{
  const t=await fixture("#spaces/"+A+"/settings");await flush();
  const find=(n,p)=>p(n)?n:n.children.map(c=>find(c,p)).find(Boolean);
  const root=t.element("space-detail");
  find(root,n=>n.tag==="button"&&n.textContent==="设置加密密码").events.get("click")();
  const panel=find(root,n=>n.className==="space-encryption-form");
  const result=find(panel,n=>n.className==="action-status");
  const ack=find(panel,n=>n.className==="space-encryption-ack");
  const actions=find(panel,n=>n.className==="space-encryption-actions");
  assert.equal(result.hidden,true);assert.equal(result.textContent,"");
  assert.equal(ack.tag,"label");assert.equal(ack.children[0].type,"checkbox");
  assert.equal(ack.children[1].tag,"span");
  assert.deepEqual(actions.children.map(n=>n.textContent),["确认设置","取消"]);
  await actions.children[0].events.get("click")();
  assert.equal(result.hidden,false);assert.equal(result.dataset.error,"true");
  assert.match(result.textContent,/请完整输入密码/);
  assert.ok(!t.requests.some(r=>r.url.endsWith("/encryption/initialize")));
  actions.children[1].events.get("click")();
  assert.ok(!find(root,n=>n.className==="space-encryption-form"));
  find(root,n=>n.tag==="button"&&n.textContent==="设置加密密码").events.get("click")();
  assert.equal(find(root,n=>n.className==="action-status").hidden,true);
});
