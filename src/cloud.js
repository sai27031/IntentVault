const demoMode=location.pathname==='/demo';
let cloudTag=null,cloudOK=false,cloudWriting=null,cloudConflict=false;
const cloudLimit=12*1024*1024;
function cloudState(){
 snapshot();return JSON.stringify({schema:2,onboarding,tourStarted,activeId,projects:[...books],pending:[...importsPending]})
}
function cloudLabel(status,issue=false){
 $('cloudOpen').textContent=status;$('cloudOpen').classList.toggle('alert',issue);
 $('saveState').textContent=status
}
function cloudError(message){
 $('cloudMessage').textContent=message;cloudLabel(cloudConflict?'Save conflict':'Save paused',true)
}
async function cloudFetch(path,options={}){
 if(demoMode)throw Error('Demo projects only live in this tab.');
 const response=await fetch('/api/'+path,{cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(25000),...options});
 if(response.status===412){cloudConflict=true;throw Error('Another tab has a newer version. Export your current changes before reloading the saved copy.')}
 if(response.status===428)throw Error('The saved revision could not be verified. Export a backup before reloading.');
 if(response.status===413)throw Error('This workspace exceeds 12 MiB. Export a backup and remove unused projects.');
 if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw Error('Cloud service unavailable. Check your connection and sign-in, then retry.');
 return response
}
function cloudRevision(response){
 return response.headers.get('X-IntentVault-Revision')||response.headers.get('etag')?.replace(/^W\//,'')||null
}
async function cloudLoad(){
 const response=await cloudFetch('workspace');
 const state=await response.json();cloudTag=cloudRevision(response);
 if(state!==null&&(!cloudTag||state.schema!==2||!Array.isArray(state.projects)))throw Error('Saved data could not be verified.');
 return state
}
async function cloudWrite(){
 while(dirty&&cloudOK&&!cloudConflict){
  clearTimeout(saveTimer);clearTimeout(posTimer);dirty=false;
  try{
   const body=cloudState();
   if(new Blob([body]).size>cloudLimit)throw Error('Workspace exceeds 12 MiB. Export a copy and remove unused projects.');
   const headers={'Content-Type':'application/json','X-IntentVault':'workspace-v1'};
   headers['X-IntentVault-Revision']=cloudTag||'*';
   cloudLabel('Saving…');
   const response=await cloudFetch('workspace',{method:'PUT',headers,body});
   const tag=cloudRevision(response);
   if(!tag)throw Error('Save could not be confirmed. Check the service before retrying.');
   cloudTag=tag;$('cloudMessage').textContent='';cloudLabel('Cloud saved')
  }catch(err){
   dirty=true;cloudError(err.message);return
  }
 }
}
async function commitWorkspace(){
 if(!cloudOK||starting||restoring||cloudConflict)return;
 if(!cloudWriting)cloudWriting=cloudWrite().finally(()=>{cloudWriting=null});
 return cloudWriting
}
async function startWorkspace(){
 if(demoMode){
  sample();starting=false;
  $('picker').querySelector('p').textContent='Explore a public repository or your own files in this temporary tab. Files and answers disappear on refresh. Do not import secrets.';
  $('privacy').querySelector('p:last-child').textContent='This demo does not save your workspace. Browser search runs in this tab. If you connect local AI, it receives relevant code excerpts and recent questions.';
  $('quick').querySelector('p').textContent='Paste a snippet to try a quick fix in this temporary demo.';
  $('prToken').disabled=true;$('prToken').placeholder='Open a signed-in workspace to publish';
  $('prConfirm').disabled=true;
  cloudLabel('Demo · Unsaved');$('cloudOpen').classList.add('demo');
  $('cloudOpen').title='Temporary session. Open your private workspace to save projects.';
  $('cloudOpen').onclick=()=>$('demoNotice').showModal();
  $('status').textContent='Demo changes disappear on refresh. Open your workspace to save projects.';
  return
 }
 let data;
 document.body.inert=true;cloudLabel('Loading…');
 try{
  data=await cloudLoad();
  if(data===null)sample();
  else{
   books=new Map(data.projects);activeId=data.activeId;
   for(const b of books.values())for(const r of b.runs||[])if(r.status==='Running'){r.status='Interrupted';r.output='Previous run interrupted.'}
   if(books.size)activate(activeId,false);else load('Your workspace',[],'Add a project or paste a snippet.');
   for(const [key,pending] of data.pending||[]){
    importsPending.set(key,pending);
    const job=item('div','');$('jobs').append(job);recoverImport(key,pending,job)
   }
  }
  cloudOK=true;cloudLabel(data?'Cloud saved':'Cloud ready');
 }catch{
  cloudOK=false;cloudLabel('Load failed',true);
  $('cloudMessage').textContent='Could not load your workspace. Reload to retry. Saving is disabled to protect your data.';
  $('cloudClose').disabled=$('cloudImport').disabled=$('cloudRetry').disabled=$('cloudExport').disabled=true;
  $('cloudPanel').oncancel=e=>e.preventDefault();$('cloudPanel').showModal()
 }finally{starting=false;document.body.inert=false}
 if(cloudOK)workspaceGuide.start(data)
}
async function cloudCheck(){
 const box=$('cloudHealth');box.textContent='Checking service…';
 try{
  const data=await (await cloudFetch('health')).json();
  box.textContent='Signed in · Storage online · '+(data.bytes/1048576).toFixed(2)+' of 12 MiB · '+(data.saved?'Last save '+new Date(data.saved).toLocaleString():'No snapshot yet')+' · Release '+data.release
 }catch{box.textContent='Service unavailable. Check your connection and sign-in.'}
}
function setupCloud(){
 $('cloudOpen').onclick=()=>{$('cloudPanel').showModal();cloudCheck()};
 $('cloudClose').onclick=()=>$('cloudPanel').close();
 $('cloudCheck').onclick=cloudCheck;
 $('cloudRetry').onclick=async()=>{
  if(cloudConflict)return cloudError('Export this version first, then reload the newer saved copy.');
  dirty=true;await commitWorkspace();await cloudCheck()
 };
 $('cloudReload').onclick=()=>{
  if(cloudWriting)return;
  if(dirty&&!confirm('Reload the cloud copy and discard unsaved changes in this tab?'))return;
  dirty=false;clearTimeout(posTimer);clearTimeout(saveTimer);location.reload()
 };
 $('cloudExport').onclick=()=>download('IntentVault-workspace.json',cloudState());
 $('cloudImport').onclick=()=>$('cloudFile').click();
 $('cloudFile').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  try{
   if(file.size>cloudLimit)throw Error('This backup exceeds 12 MiB.');
   const state=JSON.parse(await file.text());
   if(state.schema!==2||!Array.isArray(state.projects)||!state.projects.length||state.projects.some(pair=>!Array.isArray(pair)||typeof pair[1]?.name!=='string'||!Array.isArray(pair[1].files)||pair[1].files.some(f=>typeof f.path!=='string'||typeof f.text!=='string'||!allowed(f.path))))throw Error('Select a trusted IntentVault workspace backup with supported files.');
   if(file.size+new Blob([cloudState()]).size>cloudLimit)throw Error('The combined workspace would exceed 12 MiB.');
   if(!confirm('Add '+state.projects.length+' projects, including files and chat, to this private cloud workspace? Only import your own trusted backup.'))return;
   snapshot();let chosen;
   for(const [oldId,project] of state.projects){
    const id=freshId();if(!chosen||oldId===state.activeId)chosen=id;
    if(!['tools','overview','workspace','handoff'].includes(project.viewName))project.viewName='workspace';
    for(const run of project.runs||[])if(run.status==='Running')run.status='Interrupted';
    books.set(id,project)
   }
   activate(chosen,false);await commitWorkspace();
   if(!dirty){$('cloudMessage').textContent='Imported '+state.projects.length+' projects.';cloudCheck()}
  }catch(error){$('cloudMessage').textContent=error.message}
 };
 window.addEventListener('beforeunload',e=>{if(dirty||cloudWriting){e.preventDefault();e.returnValue=''}});
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 $('macLink').onclick=async()=>{
  const input=$('macCode'),code=input.value.trim();input.value='';
  if(!/^[0-9a-f]{32}$/.test(code)){$('help').textContent='Paste the connection code shown by Connect-Web.command.';return}
  token=code;embedSession=null;await checkAI()
 };
 $('macOff').onclick=()=>{token='';embedSession=null;memoryVectors.clear();setState('preview')};
 $('settings').addEventListener('close',()=>{$('macCode').value=''})
}

// Rank a bounded set of excerpts without sending repository contents off-site.
function browserSearch(question){
 const parts=codeChunks(files);
 const terms=queryWords(question).filter(t=>!/^(where|locate|search|across|called|defined|happen|apply|work|there|about|our|when|any|use|used|repository)$/.test(t));
 if(!terms.length)return {hits:[],count:parts.length};
 const query=terms.join(' ');
 const relevant=parts.filter(p=>{
  const body=p.document.toLowerCase();
  return terms.some(t=>body.includes(t))
 });
 const hits=rankChunks(relevant,[],query,'',false).map(p=>{
  const rows=p.raw.split('\n');
  let best=0,score=0;
  rows.forEach((row,i)=>{
   const text=row.toLowerCase();
   const matches=terms.filter(t=>text.includes(t)).length;
   const weight=matches*2+(matches&&/^\s*(?:export\s+)?(?:async\s+)?(?:class|def|function|const|func|fn)\s/.test(row)?1:0);
   if(weight>score){score=weight;best=i}
  });
  const excerpt=rows.slice(best,best+4);
  while(excerpt.length>1&&!excerpt.at(-1).trim())excerpt.pop();
  const line=p.line+best;
  return {path:p.path,line,end:line+excerpt.length-1,source:excerpt.join('\n').slice(0,500),raw:excerpt.join('\n').slice(0,500)}
 });
 return {count:parts.length,hits:hits.filter((h,i)=>i===hits.findIndex(x=>x.path===h.path&&x.line===h.line))}
}
