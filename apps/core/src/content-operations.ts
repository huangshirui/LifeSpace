export const CONTENT_OPERATIONS=["content_list","content_create","content_update","content_delete","content_file_read","content_file_upload"] as const;
export type ContentOperation=typeof CONTENT_OPERATIONS[number];
export function isContentOperation(value:unknown):value is ContentOperation{
  return typeof value==="string"&&(CONTENT_OPERATIONS as readonly string[]).includes(value);
}
export function contentOperationAccess(op:ContentOperation):"read"|"write"{
  return op==="content_list"||op==="content_file_read"?"read":"write";
}
export function contentRouteOperation(method:string,path:string):{spaceId:string;modelKey:string;operation:ContentOperation}|null{
  const m=/^\/api\/v1\/spaces\/(spc_[A-Za-z0-9_-]+)\/models\/([a-z][a-z0-9_]{1,62})\/records\/rec_[A-Za-z0-9_-]+\/content(\/.*)?$/u.exec(path);
  if(!m)return null;
  const tail=m[3]??"";
  let operation:ContentOperation|null=null;
  if(!tail)operation=method==="GET"?"content_list":method==="POST"?"content_create":null;
  else if(/^\/cnt_[a-f0-9]{32}$/u.test(tail))operation=method==="PATCH"?"content_update":method==="DELETE"?"content_delete":null;
  else if(method==="POST"&&/^\/cnt_[a-f0-9]{32}\/file-download$/u.test(tail))operation="content_file_read";
  else if(method==="POST"&&/^\/file-uploads(?:\/upl_[a-f0-9]{32}\/complete)?$/u.test(tail))operation="content_file_upload";
  return operation?{spaceId:m[1]!,modelKey:m[2]!,operation}:null;
}
