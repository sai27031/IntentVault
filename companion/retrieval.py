"""Loopback-only Nomic embeddings for IntentVault. No repository or query logs."""
import atexit
import json
import math
import os
import secrets
import socket
import subprocess
import threading
import time
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path

ROOT=Path(__file__).resolve().parent
TICKET=ROOT/'IntentVault-vectors.js'
HOST='127.0.0.1'
MODEL='nomic-embed-text'

def weights():
    root=Path(os.getenv('OLLAMA_MODELS',Path.home()/'.ollama/models'))
    manifest=root/'manifests/registry.ollama.ai/library'/MODEL/'latest'
    meta=json.loads(manifest.read_text())
    digest=next(layer['digest'] for layer in meta['layers'] if layer['mediaType'].endswith('.model'))
    sha=digest.removeprefix('sha256:')
    if len(sha)!=64 or set(sha)-set('0123456789abcdef'):raise ValueError('Invalid Nomic digest')
    path=root/'blobs'/('sha256-'+sha)
    if not path.is_file():raise FileNotFoundError()
    return path,sha

class Encoder:
    def __init__(self,binary,model):
        self.key=secrets.token_hex(24)
        self.lock=threading.Lock()
        with socket.socket() as sock:
            sock.bind((HOST,0))
            self.port=sock.getsockname()[1]
        self.proc=subprocess.Popen([str(binary),'--model',str(model),'--device','none','--no-op-offload','--no-kv-offload','-ngl','0','-c','2048','-np','1','-b','2048','-ub','2048','--embedding','--pooling','mean','--offline','--no-webui','--host',HOST,'--port',str(self.port),'--api-key',self.key],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        atexit.register(self.close)

    def close(self):
        if self.proc.poll() is None:
            self.proc.terminate()
            try:self.proc.wait(3)
            except subprocess.TimeoutExpired:self.proc.kill();self.proc.wait()

    def call(self,payload=None):
        c=HTTPConnection(HOST,self.port,timeout=60 if payload else 2)
        try:
            c.request('POST' if payload else 'GET','/v1/embeddings' if payload else '/health',
                      json.dumps(payload) if payload else None,
                      {'Authorization':'Bearer '+self.key,'Content-Type':'application/json'})
            res=c.getresponse()
            if res.status!=200:raise RuntimeError('Embedding runtime unavailable')
            return json.loads(res.read())
        finally:c.close()

    def encode(self,data):
        kind=data['kind']
        inputs=data['inputs']
        if kind not in ('query','document') or not isinstance(inputs,list) or not 1<=len(inputs)<=8:
            raise ValueError()
        if not all(isinstance(x,str) and 0<len(x)<=1800 for x in inputs):raise ValueError()
        with self.lock:
            result=self.call({'model':MODEL,'input':['search_'+kind+': '+x for x in inputs]})
        rows=sorted(result['data'],key=lambda r:r['index'])
        if len(rows)!=len(inputs):raise RuntimeError()
        vectors=[]
        for i,row in enumerate(rows):
            v=row['embedding']
            length=math.sqrt(sum(x*x for x in v))
            if row['index']!=i or len(v)!=768 or not math.isfinite(length) or length<1e-8:raise RuntimeError()
            vectors.append([round(x/length,7) for x in v])
        return vectors

class EmbeddingHandler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def allowed(self):
        return self.headers.get('Host')==f'{HOST}:{self.server.server_port}' and self.headers.get('Origin')=='null' and self.path in ('/embed','/ready')
    def reply(self,status,obj):
        raw=json.dumps(obj,separators=(',',':')).encode()
        self.send_response(status)
        self.send_header('Access-Control-Allow-Origin','null')
        self.send_header('Access-Control-Allow-Headers','Content-Type, X-Vault')
        self.send_header('Access-Control-Allow-Methods','POST, OPTIONS')
        self.send_header('Access-Control-Allow-Private-Network','true')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)
    def do_OPTIONS(self):
        if not self.allowed():return self.send_error(403)
        self.reply(200,{})
    def do_POST(self):
        if not self.allowed() or not secrets.compare_digest(self.headers.get('X-Vault','').encode(),self.server.key.encode()):
            return self.send_error(403)
        if self.path=='/ready':
            return self.reply(200,{'ready':self.server.encoder.proc.poll() is None})
        try:
            self.connection.settimeout(8)
            n=int(self.headers.get('Content-Length',0))
            if not 0<n<=100000:raise ValueError()
            vectors=self.server.encoder.encode(json.loads(self.rfile.read(n)))
        except (ValueError,KeyError,TypeError):return self.reply(400,{'error':'Invalid embedding batch'})
        except Exception:return self.reply(503,{'error':'Local embedding model unavailable'})
        self.reply(200,{'vectors':vectors})

def start(binary):
    model,sha=weights()
    encoder=Encoder(binary,model)
    try:
        for _ in range(80):
            if encoder.proc.poll() is not None:raise RuntimeError('Model exited')
            try:
                if encoder.call().get('status')=='ok':break
            except (OSError,RuntimeError):pass
            time.sleep(.15)
        else:raise RuntimeError('Embedding startup timed out')
        server=ThreadingHTTPServer((HOST,0),EmbeddingHandler)
        server.encoder=encoder
        server.key=secrets.token_hex(24)
        auth='window.ivVectorSession='+json.dumps({'key':server.key,'port':server.server_port,'model':sha})+';'
        tmp=TICKET.with_suffix('.tmp')
        tmp.write_text(auth);tmp.chmod(0o600);tmp.replace(TICKET)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        def stop():
            if TICKET.exists() and TICKET.read_text()==auth:TICKET.unlink(missing_ok=True)
            server.shutdown();server.server_close();encoder.close()
        atexit.register(stop)
        print('Semantic search ready · Nomic Embed Text',flush=True)
        return server
    except BaseException:
        encoder.close()
        raise

if __name__=='__main__':
    from assistant import SESSION,installation
    previous=SESSION.read_bytes()
    server=start(installation()[0])
    try:
        while SESSION.exists() and SESSION.read_bytes()==previous and server.encoder.proc.poll() is None:
            time.sleep(2)
    except KeyboardInterrupt:pass
