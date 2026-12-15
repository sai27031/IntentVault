// Browser-only explanations. Work from source facts and small, recognizable
// operations. No evaluation, imports or execution of the selected program.
function explainCode({question, file, facts, notes=[]}){
 const q=question.trim(),rows=facts.rows;
 const python=/\.py$/i.test(file.path);
 const js=/\.[cm]?[jt]sx?$/i.test(file.path);
 const words=q.toLowerCase().match(/[a-z_$][\w$]*/g)||[];
 const named=facts.defs.find(d=>words.includes(String(d.label).toLowerCase())&&
  !(d.label==='total'&&/\b(?:order total|total (?:is|of|amount|price)|total\s*[=\d])\b/i.test(q)));
 const why=/\b(why|purpose|used for|use of|reason|need for|benefit|what is .+ for)\b/i.test(q);
 const flow=/\b(how|doing|what does|what .+ do|what if|when|works?|walk me through|step by step|flow|happens?|example|output|result|returns?)\b/i.test(q);
 const issue=/\b(fail\w*|bug\w*|errors?|wrong|broken|syntax|crash\w*|missing colon|won.t run|doesn.t run)\b/i.test(q);
 const explain=/\b(explain|describe|understand|meaning|summari[sz]e|summary|break (?:it|this) down|what is|what.s|tell me about)\b/i.test(q);
 if(!(why||flow||issue||explain))return null;
 if(/\b(imports?|exports?|libraries|dependencies|hooks?|variables?|useState|useEffect|routes?|api calls?|unused|performance|html|jsx|css|repository|codebase|project|line\s*\d+)\b/i.test(q))return null;
 const specific=/\b(discount|threshold|rounding|rounded|floor division|empty|no items|subtotal|total|amount|\d+)\b|\/\//i.test(q);
 const selected=/\b(this|these|it|file|code|script|program|function|snippet|module|component|logic|summary|purpose|output|example|work|flow)\b/i.test(q)||q.toLowerCase().includes(file.path.split('/').pop().toLowerCase());
 if(!selected&&!named&&!specific&&!issue)return null;
 if(!named&&/\b(?:list|count|how many|names? of|which)\b/i.test(q)&&!specific)return null;
 if(!python&&!js)return null;
 if(/\b(complexity|optimi[sz]\w*|alternatives?|rewrite|refactor|replac\w*|improve|instead of)\b/i.test(q))return null;
 const quoted=s=>'`'+String(s).replaceAll('`','').slice(0,130)+'`';
 const number=n=>n.toLocaleString('en-US',{maximumFractionDigits:6});
 const refs=[];
 function cite(d){
  if(!d||refs.some(r=>r.line===d.line))return;
  let end=d.end||d.line;
  while(end>d.line&&!rows[end-1]?.trim())end--;
  refs.push({path:file.path,line:d.line,end,method:'analysis'})
 }
 let fault='',problem;
 if(python){
  problem=facts.defs.find(d=>/^\s*(?:async\s+)?def\s+\w+\s*\([^#]*\)\s*$/.test(rows[d.line-1])&&
   rows[d.line]?.trim()&&rows[d.line].search(/\S/)>rows[d.line-1].search(/\S/));
  if(problem)fault='Python stops at line '+problem.line+' because the function header is missing a colon. Change it to '+quoted(rows[problem.line-1].trim()+':')+'.'
 }else if(facts.error)fault='The parser reported '+facts.error+'.';
 function answer(text){
  if(problem)cite(problem);
  if(why&&!issue&&notes.length)text+='\n\nRecorded decision for this file — '+notes[0].title+'\n'+notes[0].why;
  if(fault&&!issue)text+='\n\n**Before running it**\n'+fault;
  return {text,refs:refs.slice(0,5)}
 }
 if(issue)return fault?answer(fault):null;

 // Reduce common Python statements to a few facts. Keep indentation so a
 // conditional return cannot be mistaken for an unconditional result.
 function readBlock(d){
  const raw=rows[d.line-1],header=raw.match(/^\s*(?:async\s+)?def\s+\w+\s*\(([^)]*)\)\s*(?:->[^:]+)?\s*:?\s*(.*)$/);
  const body=[];
  if(python&&header){
   if(header[2]&&!header[2].startsWith('#'))body.push({s:header[2],indent:1});
   for(let i=d.line;i<d.end&&body.length<70;i++){
    const s=rows[i].trim();
    if(s&&!s.startsWith('#'))body.push({s:s.replace(/\s+#.*$/,''),indent:rows[i].search(/\S/)})
   }
  }
  const params=header?header[1].split(',').map(s=>s.split(/[:=]/)[0].trim()).filter(Boolean):d.params||[];
  const returns=python?body.map(r=>r.s.match(/^return\s+(.+)$/)?.[1]).filter(Boolean):d.results||[];
  const calls=python?body.flatMap(r=>Array.from(r.s.matchAll(/\b([A-Za-z_]\w*)\s*\(/g),m=>m[1])):[...(d.invokes||[])];
  return {...d,params,body,returns,calls}
 }
 const blocks=facts.defs.slice(0,250).map(readBlock);
 if(named&&!blocks.some(b=>b.line===named.line))blocks.push(readBlock(named));
 const byName=new Map(blocks.map(b=>[b.label,b]));
 const focus=named&&byName.get(named.label);
 const callers=b=>blocks.filter(other=>other!==b&&other.calls.includes(b.label));
 const unit=/\bcents?\b/i.test(rows.slice(0,8).filter(r=>/^\s*(#|\/\/)/.test(r)).join(' '))?' cents':'';
 function money(value){return number(value)+unit}
 const line=(b,i)=>b.body[i]?.s||'';

 // Detect a guarded scale-and-return operation, including the unchanged
 // branch. Bind the operand and both returns to the same parameter.
 function scale(b){
  if(!b||b.params.length!==1||b.body.length!==3)return;
  const test=line(b,0).match(/^if\s+(\w+)\s*(>=|>)\s*(\d[\d_]*)\s*:$/);
  const ret=line(b,1).match(/^return\s+(\w+)\s*\*\s*(\d+)\s*(\/\/|\/)\s*(\d+)$/);
  if(!test||!ret||test[1]!==b.params[0]||test[1]!==ret[1]||line(b,2)!=='return '+test[1]||
   b.body[1].indent<=b.body[0].indent||b.body[2].indent!==b.body[0].indent)return;
  const limit=Number(test[3].replaceAll('_','')),n=Number(ret[2]),den=Number(ret[4]),floor=ret[3]==='//';
  if(!den||![limit,n,den,(limit+1)*n].every(Number.isSafeInteger))return;
  return {limit,n,den,floor,op:test[2],strict:test[2]==='>'}
 }
 // Trace an input through a sum and a conditional adjustment only when
 // the call arguments, local variables and return values actually connect.
 function trace(b){
  if(b.params.length!==1||b.body.length>4)return;
  const param=b.params[0];
  const empty=line(b,0)==='if not '+param+':'&&line(b,1)==='return 0'&&b.body[1].indent>b.body[0].indent;
  const at=empty?2:0;
  if(b.body.length!==at+2||b.body[at].indent!==b.body[0].indent||b.body[at+1].indent!==b.body[0].indent)return;
  const first=line(b,at).match(/^(\w+)\s*=\s*(\w+)\((\w+)\)$/);
  const next=line(b,at+1).match(/^return\s+(\w+)\((\w+)\)$/);
  if(!first||!next||first[3]!==param||next[2]!==first[1])return;
  const sum=byName.get(first[2]),adj=byName.get(next[1]),rule=scale(adj);
  if(!rule||!sum||sum.body.length!==1||sum.params.length!==1||line(sum,0)!=='return sum('+sum.params[0]+')')return;
  return {root:b,sum,adj,rule,empty}
 }
 const chains=python?blocks.map(trace).filter(Boolean):[];
 const chain=chains.find(c=>!focus||[c.root,c.adj,c.sum].includes(focus));
 const target=focus||chain?.root||(blocks.length===1?blocks[0]:null);
 const rule=scale(target)||(chain&&target===chain.root?chain.rule:null);
 if(rule){
  const {limit,n,den,floor,strict,op}=rule;
  const whole=chain&&target===chain.root;
  // Accept only literal inputs. Calculate the recognized operations directly.
  const array=q.match(/\[\s*(\d+(?:\s*,\s*\d+)*)?\s*\]/);
  const items=whole&&array?(array[1]?array[1].split(',').map(Number):[]):null;
  const numeric=q.match(/(?:\b(?:subtotal|amount|total|price|value|input|is|of|for|with)\s*(?:is|=|of)?\s*|\()(\d{1,3}(?:,\d{3})+|\d+)\b/i);
  const specified=items?items.reduce((a,b)=>a+b,0):(numeric&&!why?Number(numeric[1].replaceAll(',','')):null);
  if(specified!=null&&(!Number.isSafeInteger(specified)||!Number.isSafeInteger(specified*n)))return null;
  if((q.includes('[')&&!items)||/\b\d+\.\d+\b/.test(q))return null;
  const amount=specified??(limit+Number(strict)),left=Math.floor(amount/2);
  const applies=strict?amount>limit:amount>=limit;
  const result=!applies?amount:floor?Math.floor(amount*n/den):amount*n/den;
  const pct=(den-n)*100/den,discount=pct>0&&pct<=100&&Number.isInteger(pct);
  const condition=(strict?'above ':'at or above ')+money(limit);
  const price=chain&&/order|price|cart|checkout|discount/i.test([chain.root.label,chain.adj.label,rows[0]].join(' '));
  const adj=chain?.adj||target,fn=quoted(adj.label);
  const action=discount?'applies a '+number(pct)+'% '+(price?'discount':'reduction'):'multiplies the amount by '+n+' and divides by '+den;
  const policy='For amounts '+condition+', '+fn+' '+action+(floor?', rounding the result down'+(unit?' to a whole cent':' to an integer'):'')+'. Otherwise it returns the original amount.';
  const calc=quoted(amount+' * '+n+' '+(floor?'//':'/')+' '+den)+' gives '+money(result)+'.';
  const example=whole?'For example, with '+quoted('['+left+', '+(amount-left)+']')+', the subtotal is '+money(amount)+'. Then '+calc:'For example, '+calc;
  const empty=whole&&chain.empty?'An empty list returns 0 before any calculation.':'';
  if(whole){cite(chain.root);cite(chain.sum)}
  cite(adj);
  if((/\b(empty|no items)\b/i.test(q)||items?.length===0)&&chain?.empty){
   cite(chain.root);
   return answer(quoted(chain.root.label+'([])')+' returns 0. The empty-list check exits before calling '+quoted(chain.sum.label)+' or '+fn+'.')
  }
  if(/\/\/|floor division|round(?:ing|ed)?\b/i.test(q)&&floor)return answer('Python’s '+quoted('//')+' rounds the quotient down. '+fn+' uses it to keep the result in whole '+(unit?'cents':'units')+'. '+calc);
  if(why&&(/\b(threshold|percent|rate)\b|\d/.test(q))){
   return answer(policy+' The condition '+quoted(adj.params[0]+' '+op+' '+limit)+' tells us when the rule applies. The calculation alone doesn’t establish why those numbers were chosen.')
  }
  if(specified!=null){
   const start=items?quoted(chain.root.label+'(['+items.join(', ')+'])')+' adds the values to get '+money(amount)+'. ':'';
   return answer(start+(applies?'The amount qualifies because '+quoted(amount+' '+op+' '+limit)+' is true. '+calc:'The condition '+quoted(amount+' '+op+' '+limit)+' is false. '+fn+' returns '+money(amount)+' unchanged.'))
  }
  if(!why&&!named&&/\b(when|discount threshold)\b/i.test(q))return answer(policy);
  if(!whole){
   return answer((why&&chain?fn+' keeps the adjustment separate from '+quoted(chain.root.label)+', so the rule can change in one place. ':'')+policy+'\n\n'+example)
  }
  const entry=quoted(chain.root.label),sum=quoted(chain.sum.label);
  const adds=sum+' adds up the '+(price?'item prices':'input values')+(unit?' in cents':'')+'.';
  if(why){
   const purpose=price?'This code gives the shop one consistent way to calculate what a customer owes.':'This gives callers one operation for adding the inputs and applying the adjustment.';
   return answer(purpose+' '+entry+' handles the list, '+sum+' adds the values and '+fn+' decides when to adjust the total.\n\nIf the '+(discount&&price?'discount':'adjustment')+' changes, only '+fn+' needs an update. You can change the threshold of '+money(limit)+' or the '+(discount?number(pct)+'%':'scaling')+' rate without rewriting the addition.')
  }
  if(flow){
   const steps=[empty,adds,entry+' passes the subtotal to '+fn+'. '+policy].filter(Boolean);
   return answer('Here’s how '+entry+' processes '+quoted(chain.root.params[0])+'.\n'+steps.map((s,i)=>(i+1)+'. '+s).join('\n')+'\n\n'+example)
  }
  return answer((price?'This file calculates the final order total'+(unit?' in cents':'')+'.':'This file adds a list of values and adjusts the total based on a threshold.')+' '+adds+' '+entry+' passes that sum to '+fn+'. '+empty+'\n\n'+policy)
 }
 if(specific&&!named&&!selected)return null;
 const describe=value=>{
  const expr=value.trim().replace(/;$/,'');
  const aggregate=expr.match(/^(sum|len|max|min|sorted|abs|str|int|float|round|Math\.round|Math\.floor)\(([\w$.]+)\)$/);
  if(aggregate){
   const phrases={sum:'the sum of all values in',len:'the number of elements in',max:'the largest value in',min:'the smallest value in',sorted:'a sorted copy of',abs:'the absolute value of',str:'a string representation of',int:'the integer conversion of',float:'the floating-point conversion of',round:'the rounded value of','Math.round':'the rounded value of','Math.floor':'the rounded-down value of'};
   return phrases[aggregate[1]]+' '+quoted(aggregate[2])
  }
  const op=expr.match(/^([\w.$]+)\s*(===|==|!=|>=|<=|>|<|\*\*|\*|\/\/|\/|\+|-|%)\s*([\w.$]+)$/);
  if(op){
   const [_,l,k,r]=op,a=quoted(l),b=quoted(r);
   const ops={'+':'the result of adding '+a+' and '+b,'-':b+' subtracted from '+a,'*':'the product of '+a+' and '+b,'/':a+' divided by '+b,'//':a+' divided by '+b+', rounded down','%':'the remainder when '+a+' is divided by '+b,'**':a+' raised to the power '+b};
   return ops[k]||'whether '+a+' '+({'==':'equals','===':'strictly equals','!=':'differs from','>':'is greater than','<':'is less than','>=':'is at least','<=':'is at most'})[k]+' '+b
  }
  if(/^\[.+\sfor\s/.test(expr))return 'a new list built by '+quoted(expr);
  if(/^<|^\(\s*</.test(expr))return 'the UI described by its JSX';
  const method=expr.match(/^([\w$.]+)\.(filter|map|reduce|sort|join|split|json)\(/);
  if(method)return ({filter:'the matching elements of ',map:'a transformed array from ',reduce:'a single accumulated result from ',sort:'the sorted contents of ',join:'a string formed by joining ',split:'parts of the string ',json:'the parsed JSON body of '})[method[2]]+quoted(method[1]);
  return quoted(expr)
 };
 function behavior(b){
  const fn=quoted(b.label),input=b.params.map(quoted).join(', ');
  const parts=[];
  for(let i=0;i<b.body.length&&parts.length<5;i++){
   const s=line(b,i),cond=s.match(/^(?:if|elif)\s+(.+):$/),result=line(b,i+1).match(/^return\s+(.+)$/);
   if(cond&&result&&b.body[i+1].indent>b.body[i].indent){
    const test=cond[1].match(/^not (\w+)$/);
    parts.push('returns '+describe(result[1])+' if '+(test?quoted(test[1])+' is empty or false':quoted(cond[1])));i++;continue
   }
   const ret=s.match(/^return\s+(.+)$/),assignment=s.match(/^(\w+)\s*=\s*(.+)$/),out=s.match(/^print\((.+)\)$/);
   if(ret)parts.push('returns '+describe(ret[1]));
   else if(assignment)parts.push('sets '+quoted(assignment[1])+' to '+describe(assignment[2]));
   else if(out)parts.push('prints '+quoted(out[1]))
  }
  if(js){
   const api=facts.calls.find(c=>c.api&&c.line>=b.line&&c.line<=b.end);
   if(api)parts.push('calls '+quoted(api.label));
   const hooks=facts.hooks.filter(c=>c.line>=b.line&&c.line<=b.end);
   if(hooks.some(c=>c.label.includes('useState')))parts.push('keeps component state with '+quoted('useState'));
   if(b.returns.length)parts.push('returns '+b.returns.slice(0,3).map(describe).join(' or '))
  }
  if(!parts.length&&b.calls.length)parts.push('calls '+[...new Set(b.calls)].slice(0,4).map(quoted).join(', '));
  if(!parts.length)return '';
  cite(b);
  const users=callers(b);
  const reason=why&&users.length?' '+users.slice(0,3).map(c=>quoted(c.label)).join(' and ')+(users.length>1?' call ':' calls ')+fn+' to reuse that logic.':'';
  if(reason)users.slice(0,2).forEach(cite);
  const title=fn+(input?' takes '+input+' and ':' ');
  if(flow&&!why&&parts.length>1){
   return fn+(input?' takes '+input+'.':'')+' '+parts.map((s,i)=>(i?'Then it ':'It ')+s+'.').join(' ')
  }
  return title+parts.join(', then ')+'.'+reason
 }
 // Give an explicit worked example for a single arithmetic expression.
 const single=focus||blocks.length===1&&blocks[0];
 if(single&&flow&&!why&&single.returns.length===1&&single.params.length===2){
  const [a,b]=single.params;
  const op=single.returns[0].match(/^(\w+)\s*([+*/%-])\s*(\w+)$/);
  if(op&&a===op[1]&&b===op[3]&&(!python||single.body.length===1)){
   const values=q.match(/\(\s*(\d{1,6})\s*,\s*(\d{1,6})\s*\)/);
   const x=values?+values[1]:8,y=values?+values[2]:2;
   if(y||!['/','%'].includes(op[2])){
    const value={'+':x+y,'-':x-y,'*':x*y,'/':x/y,'%':x%y}[op[2]];
    return answer(behavior(single)+'\n\nFor numeric inputs, '+quoted(single.label+'('+x+', '+y+')')+' calculates '+quoted(x+' '+op[2]+' '+y)+' and returns '+number(value)+'.')
   }
  }
 }
 const chosen=focus?[focus]:blocks.slice(0,5);
 const details=chosen.map(behavior).filter(Boolean);
 if(details.length){
  let lead='';
  const entry=chosen.find(b=>!callers(b).length&&b.calls.some(c=>byName.has(c)));
  if(entry&&!focus&&flow&&!why){
   const calls=[...new Set(entry.calls.filter(c=>byName.has(c)))];
   lead='Start with '+quoted(entry.label)+'. It calls '+calls.map(quoted).join(' and ')+'.\n\n'
  }
  if(why&&!notes.length&&chosen.length===1&&!callers(chosen[0]).length){
   const b=chosen[0];
   const role=b.returns.length===1&&describe(b.returns[0]);
   if(role&&!role.startsWith('`'))return answer(quoted(b.label)+' lets callers get '+role+' without repeating the operation. I can’t confirm the original design reason from this file alone.');
   lead='The source shows the behavior, but it doesn’t document the author’s reason.\n\n'
  }
  const formatted=details.map(s=>details.length>1?'- '+s:s).join('\n');
  return answer(lead+formatted)
 }
 if(fault)return answer(fault);
 const outputs=rows.map((r,i)=>({line:i+1,value:r.match(/^\s*(?:print|console\.log)\((.+)\)\s*;?\s*$/)?.[1]})).filter(o=>o.value);
 if(!focus&&outputs.length){cite(outputs[0]);return answer('This script prints '+outputs.slice(0,3).map(o=>describe(o.value)).join(', ')+' to the console.')}
 return null
}
export {explainCode}
