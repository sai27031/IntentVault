// New accounts store a stable step key in their existing versioned snapshot.
// Replaying the guide never reopens onboarding or changes the saved view.
let onboarding=null,tourStarted=false;
const workspaceGuide=(()=>{
 const dialog=$('guide'),card=$('guideCard'),spot=$('guideSpot');
 const steps=[
  {key:'welcome',title:'Welcome to IntentVault',
   text:'Take a short tour of your workspace. Follow the highlights to import a repository, ask questions about your code and review fixes. You can replay the tour anytime from Guide.'},
  {key:'github',target:'#gitOpen',title:'Import a GitHub repository',
   text:'Choose Import GitHub and paste a public GitHub URL or owner/repository. Select List files, review the file list, then choose Import files.'},
  {key:'add',target:'#add',title:'Add files from your device',
   text:'Choose Add project, then Choose folder or Choose files. Review the selection and choose Upload. Leave out passwords, keys and any code you don’t have permission to store.'},
  {key:'switch',target:'.projectChoice',title:'Switch between projects',
   text:'Open the project name to switch repositories, even during an import. Each project keeps its own files, conversations and notes. Use the three dots for project details.'},
  {key:'files',target:'.finder',pane:'files',title:'Open a file in Explorer',
   text:'Filter by filename and select a file to read its code. Use the plus button in Explorer to add files to the current project without creating a new one.'},
  {key:'search',target:'#findCode',pane:'files',title:'Search across the repository',
   text:'Choose Search code and enter a function name or keywords. In Sample shop, try “discount”. Choose a result to open the matching lines.'},
  {key:'code',target:'.editor .bar',pane:'code',title:'Read the source',
   text:'Check the file name, language and line count. Use the wrap button to fit long lines or the copy button to copy the source. In orders.py, Check Python headers finds a missing colon.'},
  {key:'ask',target:'#ask',pane:'assistant',title:'Ask about your code',
   text:'Select a file and open Assistant. Leave the mode on Auto, type “Explain this file” and choose Send. When a reply includes a source link, select it to jump to the relevant code.'},
  {key:'fix',target:'#paste',title:'Try a quick fix',
   text:'Choose Quick fix, pick a language, paste a snippet and select Open snippet. Ask for a supported fix, compare Original and Proposed, then discard it or download a reviewed copy.'},
  {key:'run',target:'.drawerBar',pane:'inventory',title:'Inspect and run files',
   text:'Open Project files for languages, sizes and line counts. Select files and choose Inspect, or use Run JS for trusted plain JavaScript. Open Run history to review the results.'},
  {key:'overview',target:'[data-view="overview"]',title:'Explore the project overview',
   text:'Open Overview to see your project totals and languages by line count. Select a file in Source inventory to return to that file in the workspace.'},
  {key:'tools',target:'[data-view="tools"]',title:'Review changes in Tools',
   text:'Pick a focus file. Use Code review to check for issues, Dependency map to follow imports and Change impact to see affected files. Test fixes lets you check expected results.'},
  {key:'handoff',target:'[data-view="handoff"]',title:'Leave a handoff',
   text:'Record why you made a change in Tools under Decision memory. In Handoff, write what changed and what to check next. Choose Export Markdown to share the notes.'},
  {key:'mode',target:'#connection',title:'Choose your connection',
   text:'Browser mode supports code search and basic analysis. Open this control to connect optional local AI, semantic search, agents and Python tests. Use the sun or moon beside it to switch themes.'},
  {key:'cloud',target:'#cloudOpen',title:demoMode?'Keep your own projects':'Keep your progress',
   text:demoMode?'The live demo resets on refresh. Open Demo · Unsaved to access your private workspace. Demo changes stay in this tab.': 'Files and questions save automatically. Wait for Cloud saved before leaving. Select the cloud status to check storage, make a backup or sign out. Use Guide to replay this tour.'}
 ];
 let index=0,previous=null,automatic=false,frame=0;
 const jump=$('guideJump');
 steps.slice(1).forEach((step,i)=>jump.add(new Option((i+1)+'. '+step.title,step.key)));

 function place(){
  if(!dialog.open)return;
  const step=steps[index],el=step.target&&document.querySelector(step.target);
  const rect=el?.getBoundingClientRect();
  const w=dialog.clientWidth,h=dialog.clientHeight,pad=14,gap=20;
  const clamp=(x,min,max)=>Math.max(min,Math.min(x,max));
  const width=card.offsetWidth;
  card.style.maxHeight='';
  const height=card.offsetHeight;
  let x=(w-width)/2,y=(h-height)/2;
  const visible=rect&&rect.width>0&&rect.height>0&&rect.top<h&&rect.left<w&&rect.bottom>0&&rect.right>0;
  spot.classList.toggle('center',!visible);
  if(visible){
   const left=Math.max(4,rect.left-4),right=Math.min(w-4,rect.right+4);
   const top=Math.max(4,rect.top-4),bottom=Math.min(h-4,rect.bottom+4);
   Object.assign(spot.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'});
   x=(left+right-width)/2;
   const below=h-bottom-gap-pad,above=top-gap-pad;
   if(height<=below)y=bottom+gap;
   else if(height<=above)y=top-gap-height;
   else if(w-right>=width+gap+pad||left>=width+gap+pad){
    x=left>=width+gap+pad?left-width-gap:right+gap;
    y=(top+bottom-height)/2
   }else{
    const room=Math.max(above,below);
    if(room>=160){
     card.style.maxHeight=room+'px';
     y=below>=above?bottom+gap:pad
    }else{
     spot.classList.add('center');spot.removeAttribute('style');x=(w-width)/2
    }
   }
  }else spot.removeAttribute('style');
  card.style.left=Math.round(clamp(x,pad,w-width-pad))+'px';
  card.style.top=Math.round(clamp(y,pad,h-card.offsetHeight-pad))+'px'
 }
 function reposition(){
  if(dialog.open&&!frame)frame=requestAnimationFrame(()=>{frame=0;place()})
 }
 function remember(value){
  if(!automatic||onboarding===value)return;
  onboarding=value;
  // Opening the popup on a legacy account must not rewrite its saved projects.
  if(value==='welcome')return;
  tourStarted=true;dirty=true;void commitWorkspace()
 }
 function render(i){
  index=i;
  const step=steps[i],last=i===steps.length-1;
  choosePane(step.pane||'code');
  $('guideCount').textContent=i?'Step '+i+' of '+(steps.length-1):'Workspace guide';
  $('guideTitle').textContent=step.title;
  $('guideText').textContent=step.text;
  // Keep one modal open. Only Start tour can leave its welcome screen.
  dialog.classList.toggle('welcoming',i===0);
  $('guideSkip').hidden=i===0;
  jump.disabled=jump.hidden=i===0;
  $('guideTrack').hidden=!i;
  $('guideProgress').style.width=(i*100/(steps.length-1))+'%';
  $('guideBack').hidden=i<=1;
  $('guideSkip').textContent=automatic?'Skip tour':'Close';
  $('guideNext').textContent=!i?'Start tour':last?(pendingGitHub()?'Open GitHub import':'Finish'):'Next';
  jump.value=step.key;
  if(!dialog.open)dialog.showModal();
  if(document.activeElement!==jump)$('guideNext').focus({preventScroll:true});
  card.scrollTop=0;
  place();remember(step.key)
 }
 function open(firstVisit=false){
  if(dialog.open)return;
  automatic=firstVisit;
  const panel=$('workspace');
  previous={pane:panel.dataset.pane,full:panel.classList.contains('fullCode'),collapsed:panel.classList.contains('collapsed')};
  document.body.dataset.guiding='true';
  renderView('workspace');
  panel.classList.remove('collapsed','fullCode');
  const saved=steps.findIndex(step=>step.key===onboarding);
  render(automatic?Math.max(0,saved):0)
 }
 function finish(outcome){
  if(!dialog.open||index===0)return;
  dialog.close();
  delete document.body.dataset.guiding;
  renderView(viewName);
  choosePane(previous.pane);
  $('workspace').classList.toggle('fullCode',previous.full);
  $('workspace').classList.toggle('collapsed',previous.collapsed);
  if(automatic)markTourVisit(false);
  remember(outcome);
  automatic=false;
  if(pendingGitHub())openGitHubImport();
  else $('guideOpen').focus({preventScroll:true})
 }
 function pendingGitHub(){return location.pathname==='/workspace/github'}
 function openGitHubImport(){
  window.history.replaceState(null,'','/workspace');
  $('gitOpen').click()
 }
 // A visit marker distinguishes a refresh from a later login. If browser
 // history is unavailable, the account's welcome must still open.
 function markTourVisit(active){
  const state={...window.history.state};
  if(active)state.ivFirstTour=true;
  else delete state.ivFirstTour;
  try{window.history.replaceState(state,'')}catch{}
 }
 function start(data){
  onboarding=data?.onboarding??null;
  // A workspace can predate the guide. Older builds also recorded step 1
  // just by opening the app, before anyone actually pressed Start tour.
  const tourLink=new URL(location.href).searchParams.get('tour')==='1';
  if(tourLink)window.history.replaceState(window.history.state,'',location.pathname);
  const ended=onboarding==='completed'||onboarding==='skipped';
  tourStarted=data?.tourStarted===true||ended;
  if(!tourStarted){
   onboarding='welcome';
   markTourVisit(true);
   open(true)
  }else if(tourLink)open();
  else if(!ended&&window.history.state?.ivFirstTour===true&&steps.some(step=>step.key===onboarding)){
   open(true)
  }else if(pendingGitHub())openGitHubImport()
 }
 $('guideOpen').onclick=()=>open();
 $('guideSkip').onclick=()=>finish('skipped');
 $('guideBack').onclick=()=>{if(index>1)render(index-1)};
 $('guideNext').onclick=()=>index<steps.length-1?render(index+1):finish('completed');
 jump.onchange=()=>{if(index>0&&jump.selectedIndex>=0)render(jump.selectedIndex+1)};
 dialog.oncancel=e=>{e.preventDefault();finish('skipped')};
 dialog.onkeydown=e=>{
  e.stopPropagation();
  if(index===0){
   if(e.key==='Escape')e.preventDefault();
   return
  }
  if(e.target===jump||e.altKey||e.metaKey||e.ctrlKey)return;
  if(e.key==='ArrowLeft'&&!$('guideBack').hidden){e.preventDefault();render(index-1)}
  if(e.key==='ArrowRight'&&index<steps.length-1){e.preventDefault();render(index+1)}
 };
 window.addEventListener('resize',reposition);
 if(typeof ResizeObserver==='function'){
  const observer=new ResizeObserver(reposition);
  observer.observe(dialog);observer.observe($('libraryBar'));observer.observe(document.querySelector('nav'))
 }
 return {start}
})();
