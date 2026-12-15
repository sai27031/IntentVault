// Site authentication is enforced by the host. Each signed-in user owns one
// versioned workspace snapshot. Do not trust a user identifier in the URL/body.
const LIMIT=12*1024*1024;
const release='2026.12.15';
const baseHeaders={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{...baseHeaders,...extra}});
async function objectKey(id){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('intentvault/v1/'+id));
 return 'workspaces/'+[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('')+'.json'
}
// Cache intermediaries can change ETag/If-Match. Carry the original storage
// revision separately and still enforce an atomic conditional write in R2.
function versionHeaders(object){
 return {ETag:object.httpEtag,'X-IntentVault-Revision':object.httpEtag}
}
function landing(signedIn,enter){
 const actions=signedIn
  ? '<a href="/signout-with-chatgpt?return_to=%2F" target="_top">Sign out</a><a href="/workspace" class="btn" target="_top"><span><span class="openPrefix">Open </span>workspace</span></a>'
  : '<a href="%%APP%%" target="_top">Sign in</a><a id="signUp" class="btn primary" href="/signup">Sign up</a>';
 const page=signedIn?HOME.replace(/<!--JOIN_START-->[\s\S]*?<!--JOIN_END-->/,''):HOME;
 return page.replace('%%ACCOUNT%%',actions).replaceAll('%%APP%%',enter('/workspace')).replaceAll('%%GITHUB%%',enter('/workspace/github'))
}
async function serve(req,env,url){
 const path=url.pathname,method=req.method;
 const id=req.headers.get('oai-authenticated-user-id');
 const enter=destination=>id?destination:'/signin-with-chatgpt?return_to='+encodeURIComponent(destination);
 const workspace=path==='/workspace'||path==='/workspace/github';
 const home=path==='/'||path==='/signup';
 if(method==='GET'&&(home||path==='/demo'||workspace)){
  if(id&&path==='/signup')return new Response(null,{status:302,headers:{...baseHeaders,Location:'/workspace'}});
  if(workspace&&!id){
   const destination=path==='/workspace'&&url.searchParams.get('tour')==='1'?'/workspace?tour=1':path;
   return new Response(null,{status:302,headers:{...baseHeaders,Location:enter(destination)}})
  }
  const html=home?landing(!!id,enter):PAGE.replace('<!--DEMO_ACCOUNT-->',path==='/demo'&&!id
   ? '<a href="'+enter('/workspace')+'" target="_top">Sign in</a><a href="/signup">Sign up</a>'
   : '<a href="/workspace" target="_top">Open workspace</a>');
  return new Response(html,{headers:{...baseHeaders,'Content-Type':'text/html; charset=utf-8',
   'Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src 'self' data: blob:; worker-src blob:; frame-src 'self' blob:; connect-src 'self' https://api.github.com http://127.0.0.1:18742; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}})
 }
 if(!id)return json({error:'Sign in to IntentVault.'},401);
 if(path!=='/api/workspace'&&path!=='/api/health')return json({error:'Not found'},404);
 if(!env.BUCKET)return json({error:'Storage unavailable'},503);
 const key=await objectKey(id);
 if(path==='/api/health'&&method==='GET'){
  const snapshot=await env.BUCKET.head(key);
  return json({status:'ready',release,bytes:snapshot?.size||0,saved:snapshot?.uploaded||null,limit:LIMIT})
 }
 if(path==='/api/workspace'&&method==='GET'){
  const object=await env.BUCKET.get(key);
  if(!object)return json(null);
  return new Response(object.body,{headers:{...baseHeaders,'Content-Type':'application/json; charset=utf-8',...versionHeaders(object)}})
 }
 if(path!=='/api/workspace'||method!=='PUT')return json({error:'Unsupported method'},405);
 if(req.headers.get('Origin')!==url.origin||req.headers.get('X-IntentVault')!=='workspace-v1')return json({error:'Invalid origin'},403);
 if(req.headers.get('Content-Type')?.split(';')[0]!=='application/json')return json({error:'Expected JSON'},415);
 const requested=req.headers.get('X-IntentVault-Revision');
 const create=requested!==null?requested==='*':req.headers.get('If-None-Match')==='*';
 const revision=requested!==null?(create?null:requested):req.headers.get('If-Match')?.replace(/^W\//,'');
 if(create===!!revision||(!create&&!/^"[a-zA-Z0-9._:+/=-]{1,192}"$/.test(revision)))return json({error:'Missing or invalid revision'},428);
 if(Number(req.headers.get('content-length'))>LIMIT)return json({error:'Workspace too large'},413);
 if(!req.body)return json({error:'Empty body'},400);
 const reader=req.body.getReader(),chunks=[];let size=0;
 for(;;){
  const {value,done}=await reader.read();if(done)break;
  size+=value.byteLength;
  if(size>LIMIT){await reader.cancel();return json({error:'Workspace too large'},413)}
  chunks.push(value)
 }
 const body=new Blob(chunks);
 try{
  const state=JSON.parse(await body.text());
  if(state?.schema!==2||!Array.isArray(state.projects)||!Array.isArray(state.pending)||typeof state.activeId!=='string'||
    state.projects.some(p=>!Array.isArray(p)||typeof p[0]!=='string'||!Array.isArray(p[1]?.files)||typeof p[1].name!=='string'||
    p[1].files.some(f=>typeof f?.path!=='string'||typeof f?.text!=='string'))||
    (state.projects.length&&!state.projects.some(p=>p[0]===state.activeId)))throw Error()
 }catch{return json({error:'Invalid workspace'},400)}
 const onlyIf=new Headers(create?{'If-None-Match':'*'}:{'If-Match':revision});
 const object=await env.BUCKET.put(key,await body.arrayBuffer(),{onlyIf,httpMetadata:{contentType:'application/json'}});
 if(!object)return json({error:'Another tab saved a newer version.'},412);
 return json({saved:true,bytes:size},200,versionHeaders(object))
}
export default {
 async fetch(req,env){
  const url=new URL(req.url),start=Date.now();
  let res;
  try{res=await serve(req,env,url)}catch{res=json({error:'Service unavailable. Please retry.'},503)}
  if(url.pathname.startsWith('/api/'))console.log(JSON.stringify({service:'intentvault',operation:url.pathname==='/api/health'?'health':req.method==='PUT'?'save':'load',status:res.status,ms:Date.now()-start}));
  return res
 }
}
