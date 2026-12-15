"""Run JSON input cases on a limited subset of pure Python functions."""
import ast
import json
import math
import subprocess
import sys
from pathlib import Path

LIMIT = 16
MAX_SOURCE = 60000

class Unsupported(Exception):
    pass

def run_cases(request):
    """Keep parsing and function evaluation in a short-lived, isolated interpreter."""
    if not isinstance(request,dict):
        raise ValueError()
    cases = request.get('cases')
    if not isinstance(cases,list) or not 1 <= len(cases) <= LIMIT:
        raise ValueError()
    for case in cases:
        if not isinstance(case,dict) or not isinstance(case.get('args'),list) or not isinstance(case.get('name'),str):
            raise ValueError()
    if len(json.dumps(cases))>80000:
        raise ValueError()
    source=request.get('source')
    if not isinstance(source,str) or len(source)>MAX_SOURCE:
        raise ValueError()
    blocked = {'blocked':'Python runner stopped at its resource limit.'}
    try:
        result=subprocess.run([sys.executable,'-I','-S','-B',str(Path(__file__).resolve())],
            input=json.dumps(request).encode(),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
            timeout=3,env={},cwd='/')
        if result.returncode!=0:
            return blocked
        return json.loads(result.stdout)
    except (subprocess.TimeoutExpired,ValueError,OSError):
        return blocked

_work = 0
def checked(value):
    """Limit all intermediate data to small scalar and JSON structures."""
    budget=8192
    def visit(x,depth):
        nonlocal budget
        budget-=1
        if depth>15 or budget<0:
            raise Unsupported('Value too large or deeply nested.')
        if isinstance(x,int):
            if x.bit_length()>53:raise Unsupported('Integer exceeds the exact JSON comparison range.')
        elif isinstance(x,float):
            if not math.isfinite(x):raise Unsupported('Non-finite numeric result.')
        elif isinstance(x,str):
            budget-=len(x)
            if budget<0:raise Unsupported('String too long.')
        elif isinstance(x,(list,tuple)):
            for item in x:visit(item,depth+1)
        elif isinstance(x,dict):
            for key,item in x.items():
                if type(key)!=str:raise Unsupported('Only string keys are supported.')
                visit(key,depth+1)
                visit(item,depth+1)
        elif x is not None:
            raise Unsupported('Use JSON-compatible values.')
    global _work
    visit(value,0)
    _work+=8192-budget
    if _work>300000:
        raise Unsupported('Test reached its calculation limit.')
    return value

def multiply(a,b):
    for value,count in ((a,b),(b,a)):
        if isinstance(value,(str,list,tuple)) and isinstance(count,int) and len(value)*count>8192:
            raise Unsupported('Sequence repetition too large.')
    return checked(a*b)

SAFE = {'sum':sum,'len':len,'min':min,'max':max,'abs':abs,'round':round,'all':all,'any':any,
        'sorted':sorted,'bool':bool,'int':int,'float':float}
NODES = (ast.FunctionDef,ast.arguments,ast.arg,ast.Return,ast.If,ast.Assign,ast.Name,ast.Load,
         ast.Store,ast.Constant,ast.List,ast.Dict,ast.Tuple,ast.Subscript,ast.Slice,
         ast.BinOp,ast.Add,ast.Sub,ast.Mult,ast.FloorDiv,ast.Div,ast.UnaryOp,ast.USub,ast.UAdd,
         ast.Not,ast.BoolOp,ast.And,ast.Or,ast.Compare,ast.Eq,ast.NotEq,ast.Gt,ast.GtE,
         ast.Lt,ast.LtE,ast.In,ast.NotIn,ast.Is,ast.IsNot,ast.IfExp,ast.Call,ast.Pass,ast.Expr)

class Guard(ast.NodeTransformer):
    def visit_BinOp(self,node):
        self.generic_visit(node)
        if isinstance(node.op,ast.Mult):
            return ast.copy_location(ast.Call(ast.Name('_multiply',ast.Load()),[node.left,node.right],[]),node)
        return ast.copy_location(ast.Call(ast.Name('_checked',ast.Load()),[node],[]),node)
    def visit_Name(self,node):
        if isinstance(node.ctx,ast.Load):
            return ast.copy_location(ast.Call(ast.Name('_checked',ast.Load()),[node],[]),node)
        return node
    # A call is only allowed to directly name one of the approved functions.
    def visit_Call(self,node):
        node.args=[self.visit(a) for a in node.args]
        return ast.copy_location(ast.Call(ast.Name('_checked',ast.Load()),[node],[]),node)

def prepare(source):
    module=ast.parse(source)
    definitions={}
    ignored_print=False
    for node in module.body:
        if isinstance(node,ast.Expr) and isinstance(node.value,ast.Constant) and isinstance(node.value.value,str):continue
        if isinstance(node,ast.Expr) and isinstance(node.value,ast.Call) and isinstance(node.value.func,ast.Name) and node.value.func.id=='print':
            ignored_print=True
            continue
        if not isinstance(node,ast.FunctionDef):
            raise Unsupported('Only standalone functions are supported. Remove imports, globals or other top-level statements.')
        if node.name.startswith('_') or node.name in SAFE or node.name in definitions:
            raise Unsupported('Use unique public function names without built-in name conflicts.')
        if node.decorator_list or getattr(node,'type_params',None) or node.args.vararg or node.args.kwarg or node.args.kwonlyargs:
            raise Unsupported('Decorators, generic functions and variable argument lists are unsupported.')
        node.returns=None
        for arg in node.args.args+node.args.posonlyargs:
            arg.annotation=None
        if any(not isinstance(d,ast.Constant) for d in node.args.defaults):
            raise Unsupported('Only constant defaults are supported.')
        definitions[node.name]=node
    allowed=set(definitions)|set(SAFE)
    for fn in definitions.values():
        for node in ast.walk(fn):
            if isinstance(node,ast.FunctionDef) and node is not fn:
                raise Unsupported('Nested functions are unsupported.')
            if not isinstance(node,NODES):
                raise Unsupported(f'{type(node).__name__} is outside the supported Python subset.')
            if isinstance(node,(ast.Name,ast.arg)):
                name=node.id if isinstance(node,ast.Name) else node.arg
                if name.startswith('_') or (name in allowed and (isinstance(node,ast.arg) or isinstance(node.ctx,ast.Store))):
                    raise Unsupported('Reserved name in function.')
            if isinstance(node,ast.Constant):
                checked(node.value)
            if isinstance(node,ast.Assign) and any(not isinstance(t,ast.Name) for t in node.targets):
                raise Unsupported('Only simple local assignments are supported.')
            if isinstance(node,ast.Call) and (not isinstance(node.func,ast.Name) or node.func.id not in allowed):
                raise Unsupported('Only local helper calls and supported built-ins are available.')
    module.body=list(definitions.values())
    return compile(ast.fix_missing_locations(Guard().visit(module)),'<function test>','exec',dont_inherit=True),definitions,ignored_print

def evaluate(data):
    global _work
    try:
        program,names,ignored=prepare(data['source'])
    except SyntaxError as error:
        return {'syntax':f'Line {error.lineno} · {error.msg}'}
    except (Unsupported,ValueError,OverflowError,RecursionError) as error:
        return {'blocked':str(error)[:240]}
    results=[]
    for case in data['cases']:
        _work=0
        if case['name'] not in names:
            results.append({'blocked':'Function not found in this file.'})
            continue
        scope={'__builtins__':{},**SAFE,'_checked':checked,'_multiply':multiply}
        try:
            # Only the validated, instrumented function definitions reach CPython.
            exec(program,scope)
            value=checked(scope[case['name']](*checked(case['args'])))
            if isinstance(value,tuple):raise Unsupported('Return a JSON array instead of a tuple.')
            results.append({'value':value})
        except (Unsupported,RecursionError,MemoryError) as error:
            results.append({'blocked':str(error)[:180] or 'Resource limit reached.'})
        except Exception as error:
            results.append({'error':f'{type(error).__name__} · {str(error)[:180]}'})
    return {'rows':results,'ignoredPrint':ignored}

if __name__=='__main__':
    import resource
    resource.setrlimit(resource.RLIMIT_CPU,(2,2))
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    sys.setrecursionlimit(220)
    try:
        print(json.dumps(evaluate(json.load(sys.stdin)),allow_nan=False))
    except Exception:
        print(json.dumps({'blocked':'Unsupported program or input.'}))
