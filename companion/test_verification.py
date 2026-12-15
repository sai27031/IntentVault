"""Local runner tests. No AI models, repository or web service needed."""
import unittest
from verification import run_cases

def run(source, *args, name='add'):
    return run_cases(dict(source=source,cases=[dict(name=name,args=x) for x in args]))

class TestVerification(unittest.TestCase):
    def test_colon_repair(self):
        original='def add(a,b)\n    return a+b\nprint(add(5,3))'
        self.assertIn('syntax',run(original,[5,3]))
        result=run(original.replace('a,b)','a,b):'),[5,3],[0,0],[-2,5])
        self.assertEqual([x['value'] for x in result['rows']],[8,0,3])
        self.assertTrue(result['ignoredPrint'])

    def test_case_exception_does_not_skip_later_cases(self):
        result=run('def divide(a,b): return a/b',[3,0],[8,2],name='divide')
        self.assertIn('ZeroDivisionError',result['rows'][0]['error'])
        self.assertEqual(result['rows'][1]['value'],4)

    def test_project_helpers(self):
        src='def checkout(xs):\n    if not xs: return 0\n    return discount(sum(xs))\ndef discount(n):\n    return n*90//100 if n>=5000 else n'
        rows=run(src,[[]],[[4999]],[[2500,2500]],name='checkout')['rows']
        self.assertEqual([r['value'] for r in rows],[0,4999,4500])

    def test_unsupported_is_blocked(self):
        for src in ('import math\ndef add(a,b): return a+b','def add(a,b): return a.upper()',
                    'def add(a,b): return unknown(a)','def add(a,b):\n    while True: pass'):
            self.assertIn('blocked',run(src,[1,2]))

    def test_missing_target(self):
        self.assertIn('blocked',run('def other(): return 0',[])['rows'][0])

    def test_oversized_values_blocked(self):
        self.assertIn('blocked',run('def add(a,b): return a*b',['x',50000])['rows'][0])

    def test_invalid_requests(self):
        for payload in ({},None,{'cases':[]},{'source':'pass','cases':[dict(name='a',args=[])]*17}):
            with self.assertRaises(ValueError):
                run_cases(payload)

    def test_json_values(self):
        self.assertEqual(run('def reply(x): return {"ok": x > 0}',[2],name='reply')['rows'],[{'value':{'ok':True}}])

if __name__=='__main__':
    unittest.main()
