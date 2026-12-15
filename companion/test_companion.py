import json
import secrets
import threading
import unittest
from http.client import HTTPConnection
import companion

class TestConnection(unittest.TestCase):
    def setUp(self):
        self.server=companion.ThreadingHTTPServer((companion.HOST,0),companion.MacHandler)
        self.server.code=secrets.token_hex(16)
        threading.Thread(target=self.server.serve_forever,daemon=True).start()
    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
    def call(self,path='/status',method='POST',body=None,origin=companion.SITE,bad=False):
        c=HTTPConnection(companion.HOST,self.server.server_port,timeout=150)
        try:
            c.request(method,path,json.dumps(body or {}),{'Origin':origin,'X-Vault':'bad' if bad else self.server.code})
            r=c.getresponse()
            return r.status,r.read()
        finally:c.close()
    def test_boundary(self):
        self.assertEqual(self.call(origin='https://other.example')[0],403)
        self.assertEqual(self.call(bad=True)[0],403)
        self.assertEqual(self.call(path='/files')[0],403)
        self.assertEqual(self.call(method='OPTIONS')[0],204)
    @unittest.skipUnless(companion.ready(),'Connect-Web.command required for live check')
    def test_live(self):
        self.assertEqual(json.loads(self.call()[1])['state'],'ready')
        self.assertTrue(json.loads(self.call('/ready')[1])['ready'])
        vectors=json.loads(self.call('/embed',body={'kind':'query','inputs':['cart total']})[1])
        self.assertEqual(len(vectors['vectors'][0]),768)
        answer=json.loads(self.call('/ask',body=dict(q='What number does quantity return?',text=json.dumps(dict(selected='test.py',excerpts=[dict(file='test.py',source='1 def quantity(): return 42')]))))[1])
        self.assertIn('42',answer['answer'])
        tests=json.loads(self.call('/verify',body=dict(source='def add(a,b): return a+b',cases=[dict(name='add',args=[2,5])]))[1])
        self.assertEqual(tests['rows'][0]['value'],7)
        rows=self.call('/workflow',body=dict(path='test.py',source='def quantity(): return 42',goal='Describe behavior',checks='Python',related=[],issues=[]))[1]
        self.assertEqual([json.loads(r)['stage'] for r in rows.splitlines()],['planner','analysis','reviewer','testing'])
if __name__=='__main__':unittest.main()
