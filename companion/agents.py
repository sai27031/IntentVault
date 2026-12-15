"""Local LangGraph review. All source is data. No repository code is imported or run."""
import json, re, secrets, threading, time
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from typing import TypedDict
from langgraph.graph import START, END, StateGraph
from assistant import Handler, HOST, PORT, ROOT, SESSION

TICKET = ROOT / 'IntentVault-agents.js'
CAPACITY = threading.BoundedSemaphore(2)

class Review(TypedDict, total=False):
    path: str
    source: str
    goal: str
    checks: str
    issues: list
    related: list
    target: dict
    context: dict
    summary: str
    patch: str
    detail: str
    case: str

def ask(text, question, fix=False):
    key = re.fullmatch(r'window.ivLocalKey="([0-9a-f]{48})";', SESSION.read_text())
    conn = HTTPConnection(HOST, PORT, timeout=185)
    try:
        body = json.dumps(dict(q=question[:1200], text=text if fix else json.dumps(text), fix=fix),ensure_ascii=False).encode()
        conn.request('POST', '/ask', body, {'Origin':'null','Content-Type':'application/json','X-Vault':key[1]})
        response = conn.getresponse()
        if response.status != 200:
            return ''
        return json.loads(response.read()).get('code' if fix else 'answer','')
    except (ValueError, OSError):
        return ''
    finally:
        conn.close()

def syntax(source):
    try:
        compile(source, '<review>', 'exec', dont_inherit=True)
    except (SyntaxError, ValueError, OverflowError, RecursionError) as error:
        return {'line':getattr(error,'lineno',1) or 1, 'title':'Python syntax error',
                'priority':'High', 'advice':getattr(error,'msg','Could not compile this source.')}

def planner(s):
    issues = list(s['issues'])
    checks = s['checks']
    if s['path'].lower().endswith('.py'):
        error = syntax(s['source'])
        checks += ' and Python compilation'
        if error:
            issues = [error] + [i for i in issues if i['line'] != error['line']]
        else:
            issues = [i for i in issues if i['title'] != 'Possible missing colon']
    target = issues[0] if issues else {}
    line = target.get('line',1)
    rows = s['source'].split('\n')
    start = max(0,line-9)
    excerpt = '\n'.join(f'{k+1} {rows[k][:350]}' for k in range(start,min(start+55,len(rows))))[:4100]
    related = s['related']
    context = {'selected':s['path'], 'excerpts':[{'file':s['path'],'source':excerpt}]+related}
    plan = ('Investigate the first finding at line '+str(line) if issues else 'Trace the selected code and identify a boundary case')
    return dict(issues=issues, target=target, context=context, checks=checks,
                detail=plan+'. '+str(len(related))+' related excerpts available. '+s['goal'])

def analysis(s):
    focus = s['target']
    topic = ('Explain the effect of '+focus['title']+' on line '+str(focus['line'])+'. '+focus['advice'] if focus
             else 'Describe one observable behavior of the selected file. Do not invent a defect.')
    question = ('In two sentences at most, '+topic+' Use precise evidence from the selected file first. '
                'Then suggest one test input or action and expected outcome. No code blocks. Review focus: '+s['goal'])
    result = ask(s['context'], question)
    return dict(summary=result, detail=result or 'Qwen did not return an analysis. Continuing with static checks only.')

def reviewer(s):
    issue = s['target']
    if not issue:
        msg = 'No findings from these checks. Logic and runtime behavior still need testing.'
    else:
        msg = f"{issue['priority']} · L{issue['line']} · {issue['title']}. {issue['advice']}"
        if len(s['issues'])>1:
            msg += ' Other findings are outside this patch.'
    return dict(detail=s['checks']+' · '+msg)

def fixer(s):
    source, target = s['source'], s['target']
    rows = source.split('\n')
    index = target['line']-1
    patch = ''
    origin = 'Local Qwen'
    if (target['title']=='Python syntax error' and "expected ':'" in target['advice'] and
            index<len(rows) and re.match(r'^\s*(?:(?:async\s+)?(?:def|class|if|elif|for|while|with|except)\b|else|try|finally)', rows[index])):
        original = rows[index]
        if '#' not in original and not original.rstrip().endswith(':'):
            header = original.rstrip()
            rows[index] = header+':'+original[len(header):]
            patch = '\n'.join(rows)
            origin = 'Header repair'
    if not patch and len(source)<=5400:
        patch = ask(source, f"Fix only {target['title']} at line {index+1}. {target['advice']} Preserve behavior elsewhere.",True)
    if not patch or not patch.strip() or patch==source:
        reason = 'File exceeds the 5,400 character model edit limit.' if len(source)>5400 else 'No usable edit was returned.'
        return dict(patch='',detail=reason+' Review the finding manually.')
    return dict(patch=patch, detail=origin+' proposed an edit for line '+str(index+1)+'. Original file unchanged.')

def testing(s):
    patch, target = s.get('patch',''), s['target']
    if patch and s['path'].lower().endswith('.py'):
        error = syntax(patch)
        if error:
            patch = ''
            status = 'Withheld the proposal because Python compilation failed. '
        else:
            status = 'Python compilation passed for the proposal. '
    else:
        status = ''
    if target:
        case = ask(s['context'], 'For '+target['title']+' at line '+str(target['line'])+
                   ', write one concrete regression test for the intended behavior after a fix. Specify input, action and expected result in under 65 words. No claims of execution. '+s['goal'])
        case = case or 'Reproduce the finding on the original, then check the same input on the proposed version.'
    else:
        case = ('Use the suggested case in the analysis to check behavior locally.' if s['summary']
                else 'Check normal, empty and invalid inputs against the intended behavior.')
    return dict(patch=patch,case=case,detail=status+'Test plan only. No project tests ran. '+case)

def build():
    graph = StateGraph(Review)
    for fn in (planner, analysis, reviewer, fixer, testing):
        graph.add_node(fn.__name__,fn)
    graph.add_edge(START,'planner')
    graph.add_edge('planner','analysis')
    graph.add_edge('analysis','reviewer')
    graph.add_conditional_edges('reviewer',lambda s: 'fixer' if s['target'] else 'testing', ['fixer','testing'])
    graph.add_edge('fixer','testing')
    graph.add_edge('testing',END)
    return graph.compile()

WORKFLOW = build()

def validate(data):
    def string(v,limit):
        if not isinstance(v,str) or not v.strip() or len(v)>limit:raise ValueError()
        return v
    state = {k:string(data[k],n) for k,n in [('path',600),('source',600000),('goal',300),('checks',100)]}
    state['related'] = [dict(file=string(x['file'],600),source=string(x['source'],1800)) for x in data['related'][:3]]
    state['issues'] = []
    total = state['source'].count('\n')+1
    for x in data['issues'][:20]:
        if type(x['line'])!=int or not 1<=x['line']<=total:raise ValueError()
        state['issues'].append(dict(line=x['line'],priority=string(x['priority'],10),
            title=string(x['title'],128), advice=string(x['advice'],500)))
    return state

class AgentHandler(Handler):
    def allowed(self):
        return (self.headers.get('Host')==f'{HOST}:{self.server.server_port}' and
                self.headers.get('Origin')=='null' and self.path in ['/workflow','/ready','/verify'])
    def do_POST(self):
        if not self.allowed() or not secrets.compare_digest(self.headers.get('X-Vault','').encode(),self.server.key.encode()):
            return self.send_error(403)
        if self.path=='/ready':return self.reply(200,dict(ready=True))
        if not CAPACITY.acquire(False):return self.reply(429,{})
        try:
            self.connection.settimeout(10)
            try:
                n = int(self.headers.get('Content-Length',0))
                if not 0<n<=4000000:raise ValueError()
                payload = json.loads(self.rfile.read(n))
                if self.path=='/verify':
                    from verification import run_cases
                    return self.reply(200,run_cases(payload))
                state = validate(payload)
            except (KeyError,ValueError,TypeError,AttributeError,RecursionError):
                return self.reply(400,{})
            self.send_response(200)
            self.send_header('Access-Control-Allow-Origin','null')
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Type','application/x-ndjson')
            self.end_headers()
            for update in WORKFLOW.stream(state, stream_mode='updates'):
                for name, values in update.items():
                    event = dict(stage=name, detail=values['detail'])
                    if name=='planner':event['target']=values['target']
                    if name=='testing':event['patch']=values['patch']
                    self.wfile.write((json.dumps(event)+'\n').encode())
        except (BrokenPipeError,ConnectionResetError):pass
        finally:
            CAPACITY.release()

def main():
    previous = SESSION.read_bytes()
    with ThreadingHTTPServer((HOST,0),AgentHandler) as server:
        server.key = secrets.token_hex(24)
        server.timeout = 2
        ticket = 'window.ivAgentSession='+json.dumps(dict(key=server.key,port=server.server_port))+';'
        tmp = TICKET.with_suffix('.tmp')
        tmp.write_text(ticket)
        tmp.chmod(0o600)
        tmp.replace(TICKET)
        print('IntentVault agent workflow ready',flush=True)
        try:
            while SESSION.exists() and SESSION.read_bytes()==previous and TICKET.exists() and TICKET.read_text()==ticket:
                server.handle_request()
        except KeyboardInterrupt:pass
        finally:
            if TICKET.exists() and TICKET.read_text()==ticket:TICKET.unlink(missing_ok=True)

if __name__=='__main__':
    main()
