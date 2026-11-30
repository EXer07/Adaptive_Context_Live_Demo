"""Local web demo. Python 3.10+, no pip install or GPU required.

Replay is fully offline. Live answer mode sends one final context to QwenCloud.
The API key remains on this Python server and is never returned to the browser.
"""
from __future__ import annotations
import argparse
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import string
import time
from urllib import request, error
from urllib.parse import urlparse
import webbrowser
from engine import plan, render, RULES

ROOT=Path(__file__).resolve().parent
PUBLIC=json.loads((ROOT/'data/cases.json').read_text(encoding='utf-8'))
CASES={x['id']:x for x in PUBLIC['cases']}
EVALUATION=json.loads((ROOT/'data/evaluation.json').read_text(encoding='utf-8'))
SUMMARY=json.loads((ROOT/'data/summary.json').read_text(encoding='utf-8'))
DEFAULT_URL='https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1'


def load_env():
    file=ROOT/'.env'
    if file.exists():
        for line in file.read_text(encoding='utf-8-sig').splitlines():
            if not line.strip() or line.lstrip().startswith('#') or '=' not in line: continue
            key,value=line.split('=',1)
            key=key.strip()
            if key in ('DASHSCOPE_API_KEY','QWEN_MODEL','QWEN_BASE_URL'):
                os.environ.setdefault(key,value.strip().strip('\"\''))


def normalize(s):
    s=s.lower()
    s=''.join(c for c in s if c not in string.punctuation)
    s=re.sub(r'\b(a|an|the)\b',' ',s)
    return ' '.join(s.split())


def evaluate(prediction, label, selected, case):
    p,g=normalize(prediction),normalize(label['answer'])
    em=float(p==g)
    if (p in ('yes','no','noanswer') or g in ('yes','no','noanswer')) and p!=g:
        f1=0.
    else:
        common=sum((Counter(p.split()) & Counter(g.split())).values())
        precision=common/len(p.split()) if p.split() else 0.
        recall=common/len(g.split()) if g.split() else 0.
        f1=2*precision*recall/(precision+recall) if common else 0.
    facts={(case['units'][i]['title'],case['units'][i]['sentence_id']) for i in selected}
    gold={tuple(x) for x in label['supporting_facts']}
    return dict(em=em,f1=f1,evidence_recall=len(gold & facts)/len(gold) if gold else 1.)


def live_answer(question, context):
    key=os.environ.get('DASHSCOPE_API_KEY','').strip()
    if not key: raise ValueError('DASHSCOPE_API_KEY is not set. Add it to .env and restart the server. See README_TH.md for setup instructions.')
    base=os.environ.get('QWEN_BASE_URL',DEFAULT_URL).rstrip('/')
    if not base.startswith('https://'): raise ValueError('QWEN_BASE_URL must use HTTPS.')
    body=dict(model=os.environ.get('QWEN_MODEL','qwen3.8-27b'),
        messages=[dict(role='user',content='Answer the question using the context. Give only the short answer.\n'+f'Context:\n{context}\nQuestion: {question}\nAnswer:')],
        temperature=0,seed=42,max_tokens=64,enable_thinking=False,stream=False)
    req=request.Request(base+'/chat/completions',data=json.dumps(body).encode(),
        headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'},method='POST')
    started=time.perf_counter()
    try:
        with request.urlopen(req,timeout=120) as response:
            obj=json.loads(response.read(4_000_000))
    except error.HTTPError as exc:
        try: code=json.loads(exc.read(100_000)).get('error',{}).get('code','unknown')
        except Exception: code='unknown'
        code=re.sub(r'[^a-zA-Z0-9_.-]','',str(code))[:80]
        if code=='data_inspection_failed':
            return dict(prediction='',response_status='provider_blocked',usage=None,seconds=time.perf_counter()-started,source='Live Qwen API')
        raise ValueError(f'Qwen HTTP {exc.code} ({code}). Check key region, model access, and endpoint. No automatic retry was made.') from None
    except (error.URLError,TimeoutError):
        raise ValueError('Qwen network failure / timeout. Check the connection before retrying; the provider may already have processed the request.') from None
    try:
        choice=obj['choices'][0]
        answer=choice['message'].get('content') or ''
        if not isinstance(answer,str): raise TypeError()
    except (KeyError,IndexError,TypeError):
        raise ValueError('Unexpected Qwen response; no answer was fabricated.') from None
    # Do not return chain-of-thought fields, raw headers, or API credentials.
    return dict(prediction=answer.strip(),response_status='completed',usage=obj.get('usage'),
                seconds=time.perf_counter()-started,source='Live Qwen API',served_model=obj.get('model'))


def answer_for(case,p,mode):
    selected=p['rounds'][-1]['selection']['selected']
    evaluation=EVALUATION[case['id']]
    if mode=='live':
        result=live_answer(case['question'],p['context'])
    elif mode=='replay':
        records=evaluation['records']
        saved=records.get(p['method'])
        if not saved or saved['selected_indices']!=selected:
            saved=next((x for x in records.values() if x['selected_indices']==selected),None)
        if not saved:
            return dict(available=False,source='Recorded experiment',message='No recorded answer is available for this selection. Choose a recorded method or use Live Qwen to generate a new answer.')
        result=dict(available=True,prediction=saved['prediction'],response_status=saved['response_status'],
                    usage=saved.get('usage'),seconds=saved['seconds'],source='Recorded experiment · no new API call',recorded_method=saved['method'])
    else: raise ValueError('Unknown answer mode.')
    result['available']=True
    result['evaluation']=evaluate(result['prediction'],evaluation,selected,case)
    result['note']='Gold labels are used only here, after generation, to display evaluation scores.'
    return result


class Handler(BaseHTTPRequestHandler):
    server_version='ContextDemo/1.0'
    def log_message(self,format,*args): pass
    def respond(self,obj,status=200):
        payload=json.dumps(obj,ensure_ascii=False,allow_nan=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Content-Length',str(len(payload)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.end_headers();self.wfile.write(payload)
    def do_GET(self):
        path=urlparse(self.path).path
        if path=='/api/cases':
            return self.respond(dict(cases=[dict(id=c['id'],question=c['question'],tag=c.get('tag','Dataset question')) for c in PUBLIC['cases']],metadata=PUBLIC['metadata']))
        if path=='/api/status':
            return self.respond(dict(api_configured=bool(os.environ.get('DASHSCOPE_API_KEY','').strip()),model=os.environ.get('QWEN_MODEL','qwen3.8-27b'),rules=RULES))
        if path=='/api/summary': return self.respond(SUMMARY)
        files={'/':'index.html','/app.js':'app.js','/style.css':'style.css'}
        if path not in files: return self.respond(dict(error='Not found'),404)
        file=ROOT/'static'/files[path]
        payload=file.read_bytes()
        mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'}[file.suffix]
        self.send_response(200);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(payload)))
        self.send_header('Cache-Control','no-cache');self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers();self.wfile.write(payload)
    def do_POST(self):
        origin=self.headers.get('Origin')
        if origin and origin not in (f'http://127.0.0.1:{self.server.server_port}',f'http://localhost:{self.server.server_port}'):
            return self.respond(dict(error='Cross-origin requests are not accepted.'),403)
        if self.headers.get('Content-Type','').split(';')[0]!='application/json':
            return self.respond(dict(error='Expected application/json'),415)
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=16_384: raise ValueError('Invalid request size.')
            body=json.loads(self.rfile.read(size))
            if not isinstance(body,dict): raise ValueError('Expected JSON object.')
            case=CASES.get(body.get('id'))
            if case is None: raise ValueError('Choose a dataset question first.')
            path=urlparse(self.path).path
            if path=='/api/reference':
                label=EVALUATION[case['id']]
                return self.respond(dict(answer=label['answer'],supporting_facts=label['supporting_facts']))
            p=plan(case,body.get('method','verified'),body.get('manual_level',.4))
            if path=='/api/plan': return self.respond(dict(plan=p,case=case))
            if path=='/api/answer': return self.respond(answer_for(case,p,body.get('mode','replay')))
            return self.respond(dict(error='Not found'),404)
        except (ValueError,TypeError,KeyError):
            import sys
            exc=sys.exc_info()[1]
            message=str(exc) if isinstance(exc,ValueError) else 'Invalid request fields.'
            return self.respond(dict(error=message),400)
        except Exception:
            return self.respond(dict(error='The local demo could not complete this request. Restart the server and try again.'),500)


def main():
    load_env()
    parser=argparse.ArgumentParser(description='Adaptive context compression local demo')
    parser.add_argument('--port',type=int,default=8765)
    parser.add_argument('--no-browser',action='store_true')
    args=parser.parse_args()
    try: server=ThreadingHTTPServer(('127.0.0.1',args.port),Handler)
    except OSError:
        parser.exit(1,f'Port {args.port} is busy. Try: python server.py --port {args.port+1}\n')
    url=f'http://127.0.0.1:{server.server_port}'
    print('\nAdaptive Context Compression — local live demo\n'+url)
    print(f'{len(CASES)} HotpotQA questions ready. Replay works offline. Ctrl+C to stop.\n')
    if not args.no_browser: webbrowser.open(url)
    try: server.serve_forever()
    except KeyboardInterrupt: print('\nStopped.')
    finally: server.server_close()

if __name__=='__main__': main()
