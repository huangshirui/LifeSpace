import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html=readFileSync(new URL("../public/center.html",import.meta.url),"utf8");
const js=readFileSync(new URL("../public/center.js",import.meta.url),"utf8");
const css=readFileSync(new URL("../public/center.css",import.meta.url),"utf8");

test("Account Center binds every imperative JavaScript ID to an actual page element",()=>{
  const ids=new Set([...html.matchAll(/\bid="([^"]+)"/gu)].map(x=>x[1]));
  const used=new Set([...js.matchAll(/\$\("([^"]+)"\)/gu)].map(x=>x[1]));
  assert.ok(used.size>25,"UI must exercise the real page controller");
  assert.deepEqual([...used].filter(id=>!ids.has(id)),[]);
});

test("Account Center is not the old OAuth Consent/parallel overview implementation",()=>{
  for(const key of ["account","spaces","connections","audit"])
    assert.match(html,new RegExp('data-panel="'+key+'"'));
  assert.doesNotMatch(html,/data-panel="overview"/u);
  assert.match(html,/href="#account"/u);
  assert.match(html,/Powered by LifeSpace/u);
  assert.match(html,/data-tab="oauth"/u);
  assert.match(html,/data-tab="delegations"/u);
  assert.match(html,/data-tab="external"/u);
  assert.match(html,/id="revoke-dialog"/u);
  assert.match(html,/id="profile-form"/u);
  assert.match(html,/id="space-create-form"/u);
  assert.match(html,/id="space-invite-form"/u);
  assert.match(html,/href="#i-link-2"/u);
  assert.doesNotMatch(html,/MY SPACES|online-mark|使用独立的委托管理页/u);
  assert.doesNotMatch(js,/有效授权/u);
  assert.match(css,/@media\(max-width:650px\)/u);
});

test("Account Center and standalone authorization pages use context-specific browser titles",()=>{
  for(const file of ["center.html","index.html","delegations.html"]){
    const page=readFileSync(new URL("../public/"+file,import.meta.url),"utf8");
    assert.match(page,/<title>账户中心<\\/title>/u,file);
    assert.doesNotMatch(page,/AISR Account|AISR\\s*<|\\bAISR\\b/u,file);
  }
  const authorization=readFileSync(new URL("../public/delegation.html",import.meta.url),"utf8");
  const authorizationJs=readFileSync(new URL("../public/delegation.js",import.meta.url),"utf8");
  assert.match(authorization,/<title>授权确认 · LifeSpace<\\/title>/u);
  assert.match(authorizationJs,/document\\.title="授权确认 · LifeSpace"/u);
  assert.match(authorizationJs,/document\\.title=\\(approved\\?"授权成功":"授权已拒绝"\\)\\+" · LifeSpace"/u);
  assert.match(authorizationJs,/document\\.title=\\(expired\\?"授权已过期":"授权失败"\\)\\+" · LifeSpace"/u);
  assert.match(html,/<strong>账户中心<\\/strong>/u);
  assert.match(js,/document\\.title="账户中心"/u);
  assert.doesNotMatch(html,/data-tab="(direct|event)"|data-tab-panel="(direct|event)"/u);
  assert.doesNotMatch(js,/new Set\\(\\["oauth","delegations","direct"/u);
  assert.match(html,/其他应用内委托将在统一查询接入后显示/u);
});
test("Delegation cards expose all three lifetime labels and expiry without needing technical details",()=>{
  assert.match(js,/item\.mode==="once"\)return "一次性"/u);
  assert.match(js,/item\.mode==="timed"\)return "限时"/u);
  assert.match(js,/return "长期 · 直到撤销"/u);
  assert.match(js,/el\("span","tag",item\.expiresAt\s*\?/u);
  assert.match(js,/到期：/u);
  assert.match(js,/无固定到期时间/u);
});

test("Account Center renders upstream content as text and revocation is an explicit POST",()=>{
  assert.match(js,/function el\(tag,className,value\)/u);
  assert.match(js,/node\.textContent=String\(value\)/u);
  assert.doesNotMatch(js,/innerHTML|localStorage|sessionStorage/iu);
  assert.match(js,/intent:"revoke-oauth-authorization"/u);
  assert.match(js,/intent:"revoke-user-delegation"/u);
  assert.match(js,/method:"POST"/u);
  assert.match(js,/"x-lifespace-csrf":state\.csrf/u);
  assert.match(js,/api\("\/api\/account\/authorizations\?offset=/u);
});

// Regression: opening Account consent in a second tab can replace the
// origin's signed CSRF cookie. The Center must not submit an old proof.
test("Delegation revocation identifies the exact selector and refreshes session-bound CSRF before POST",()=>{
  assert.match(js,/\["委托 ID",item\.id\]/u);
  assert.match(js,/委托编号后 8 位：/u);
  assert.match(js,/async function refreshRevokeCsrf\(\)/u);
  assert.match(js,/const session=await api\("\/api\/session"\)/u);
  assert.match(js,/session\.user\.id!==state\.user\?\.id/u);
  assert.match(js,/state\.csrf=session\.csrfToken/u);
  const revokeBody=js.slice(js.indexOf("async function revoke() {"),js.indexOf("\nfunction busySubmit",js.indexOf("async function revoke() {")));
  assert.ok(revokeBody.indexOf("await refreshRevokeCsrf();")>=0);
  assert.ok(revokeBody.indexOf("await refreshRevokeCsrf();")<revokeBody.indexOf("await api("));
  assert.match(revokeBody,/"x-lifespace-csrf":state\.csrf/u);
  assert.match(revokeBody,/delegationId:selectedId/u);
});


test("Member model permission editing is a dedicated, lazy-loaded dialog using Core previews",()=>{
  assert.match(html,/id="member-access-dialog"/u);
  assert.match(html,/<form id="member-access-editor" hidden>/u);
  assert.match(js,/button\.addEventListener\("click",\(\)=>void openMemberAccess/u);
  assert.match(js,/member\.userId!==state\.user\?\.id&&member\.role!=="owner"/u);
  assert.match(js,/info\.access==="admin"&&\["editor","viewer"\]\.includes\(member\.role\)/u);
  assert.match(js,/model\.baseAccess\)\+" → "\+accessSummary\(model\.boundedAccess\)/u);
  assert.match(js,/maxAccess:value==="inherit"\?null:value/u);
  assert.match(js,/confirmUserId:target\.userId/u);
  assert.match(js,/confirmModelKey:model\.modelKey/u);
  assert.match(js,/memberAccess\.revision!==revision/u);
  assert.match(js,/\$\("member-access-list"\)\.hidden=true/u);
  assert.match(css,/#member-access-dialog\{width:min\(740px/u);
});

test("Space settings use a separate dialog, explicit target and optimistic version",()=>{
  assert.match(html,/id="space-settings-dialog"/u);
  assert.match(html,/id="space-settings-confirm-name"/u);
  assert.ok(js.includes('["owner","admin"].includes(info.access)'));
  assert.ok(js.includes('info.access==="owner"?"close":"leave"'));
  assert.ok(js.includes('confirmation.value!==info.name'));
  assert.ok(js.includes('confirmSpaceId:info.id'));
  assert.ok(js.includes('version:info.version'));
  assert.ok(js.includes('state.spaces=state.spaces.filter'));
  assert.ok(js.includes('revision!==spacesRevision'));
});

test("Space management has four real subpages and dedicated operation dialogs",()=>{
  assert.ok(js.includes('const SPACE_TABS = {overview:"概览",members:"成员",invites:"邀请",settings:"设置"}'));
  assert.ok(js.includes('if(spaceTab==="invites")'));
  assert.ok(js.includes('if(spaceTab==="settings")'));
  assert.match(html,/id="space-operation-dialog"/u);
  assert.match(html,/id="space-operation-code" type="text" readonly/u);
  assert.ok(js.includes('code.value=""'));
  assert.ok(js.includes('confirmUserId:item.userId'));
  assert.ok(js.includes('version:item.version'));
  assert.ok(js.includes('confirmInviteId:item.id'));
  assert.ok(js.includes('spaceHash(id,tab)'));
});

test("Create and join use dedicated dialogs, not inline forms",()=>{
  assert.match(html,/<dialog id="space-create-dialog"[^>]*><form id="space-create-form">/u);
  assert.match(html,/<dialog id="space-join-dialog"[^>]*><form id="space-invite-form">/u);
  assert.ok(js.includes('$("space-create-dialog").showModal()'));
  assert.ok(js.includes('$("space-join-dialog").showModal()'));
});
