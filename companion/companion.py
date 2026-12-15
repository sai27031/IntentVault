"""Opt-in loopback bridge between one hosted IntentVault origin and the Mac tools."""
import json
import os
import re
import secrets
import signal
import subprocess
import sys
import threading
import time
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from assistant import ROOT, SESSION, HOST, PORT, service_ready

SITE='https://intentvault-sai27031.lyricalboar8.chatgpt.site'
if os.getenv('INTENTVAULT_PREVIEW') == '1':
    SITE='http://127.0.0.1:4173'
WEB_PORT=18742
CAPACITY=threading.BoundedSemaphore(4)
ROUTES={'/ask':'session','/status':'session','/ready':'vectors','/embed':'vectors','/workflow':'agents','/verify':'agents'}

def local_route(path):
    kind=ROUTES[path]
    raw=(ROOT/f'IntentVault-{kind}.js').read_text().strip()
    data=json.loads(raw.split('=',1)[1].removesuffix(';'))
    if kind=='session':data={'port':PORT,'key':data}
    if not re.fullmatch('[a-f0-9]{48}',data['key']) or type(data['port']) is not int or not 1024<=data['port']<=65535:
        raise ValueError()
    return data

def client(path):
    info=local_route(path)
    conn=HTTPConnection(HOST,info['port'],timeout=600 if path=='/workflow' else 185)
    return conn,{'Origin':'null','X-Vault':info['key'],'Content-Type':'application/json'},info

class MacHandler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def allowed(self):
        return (self.path in ROUTES and self.headers.get('Origin')==SITE and
                self.headers.get('Host')==f'{HOST}:{self.server.server_port}')
    def start(self,status,kind='application/json'):
        self.send_response(status)
        self.send_header('Content-Type',kind)
        self.send_header('Access-Control-Allow-Origin',SITE)
        self.send_header('Access-Control-Allow-Headers','Content-Type, X-Vault')
        self.send_header('Access-Control-Allow-Methods','POST, OPTIONS')
        self.send_header('Access-Control-Allow-Private-Network','true')
        self.send_header('Cache-Control','no-store')
        self.send_header('Vary','Origin')
        self.end_headers()
    def do_OPTIONS(self):
        if not self.allowed():return self.send_error(403)
        self.start(204)
    def do_POST(self):
        if not self.allowed() or not secrets.compare_digest(self.headers.get('X-Vault','').encode(),self.server.code.encode()):
            return self.send_error(403)
        if not CAPACITY.acquire(False):return self.start(429)
        conn=None
        started=False
        try:
            self.connection.settimeout(10)
            n=int(self.headers.get('Content-Length','0'))
            if not 0<=n<=4000000:return self.start(413)
            body=self.rfile.read(n) or b'{}'
            conn,headers,info=client(self.path)
            conn.request('POST',self.path,body,headers)
            response=conn.getresponse()
            self.start(response.status,'application/x-ndjson' if self.path=='/workflow' else 'application/json')
            started=True
            if self.path=='/workflow':
                for row in response:self.wfile.write(row)
            elif self.path=='/ready' and response.status==200:
                data=json.loads(response.read())
                self.wfile.write(json.dumps({'ready':bool(data.get('ready')),'model':info['model']}).encode())
            else:self.wfile.write(response.read())
        except (ValueError,OSError,HTTPException,KeyError,IndexError,TypeError):
            if not started:self.start(503)
        finally:
            if conn:conn.close()
            CAPACITY.release()

def ready():
    conn=None
    try:
        conn,headers,_=client('/status')
        conn.timeout=1
        conn.request('POST','/status',b'{}',headers)
        res=conn.getresponse()
        return res.status==200 and json.loads(res.read()).get('state')=='ready'
    except (OSError,ValueError,IndexError,HTTPException,KeyError):return False
    finally:
        if conn:conn.close()

def main():
    owned=[]
    def launch(executable,file,*args):
        proc=subprocess.Popen([str(executable),'-B',str(ROOT/file),*args],cwd=ROOT,start_new_session=True)
        owned.append(proc)
        return proc
    def stop(*args):raise KeyboardInterrupt()
    signal.signal(signal.SIGTERM,stop)
    signal.signal(signal.SIGHUP,stop)
    try:
        with ThreadingHTTPServer((HOST,WEB_PORT),MacHandler) as server:
            if not ready():
                print('Starting the local AI services…',flush=True)
                process=launch(sys.executable,'assistant.py')
                for _ in range(240):
                    if ready():break
                    if process.poll() is not None:break
                    time.sleep(.25)
                if not ready():raise SystemExit('Check the local model and llama-server installation, then retry.')
            else:
                if not service_ready('vectors'):launch(sys.executable,'retrieval.py')
                python=ROOT/'.agents-env/bin/python'
                if python.is_file() and not service_ready('agents'):launch(python,'agents.py')
            server.code=secrets.token_hex(16)
            print('Open',SITE,'in Chrome on this Mac. Choose Connect Mac.')
            print('Paste this temporary code only into that page. Do not share it.')
            print(server.code,flush=True)
            print('Keep Terminal open. Control+C disconnects the website.',flush=True)
            server.serve_forever()
    except KeyboardInterrupt:pass
    except OSError:raise SystemExit('Cannot open the local connection. Check for an existing Connect-Web window.')
    finally:
        for proc in owned:
            if proc.poll() is None:
                try:
                    os.killpg(proc.pid,signal.SIGINT)
                    proc.wait(timeout=6)
                except (ProcessLookupError,subprocess.TimeoutExpired):
                    if proc.poll() is None:proc.terminate()

if __name__=='__main__':main()
