"""Run with: python -m unittest discover -s tests -v (no API calls)."""
import io
import json
import os
from pathlib import Path
import sys
import threading
import unittest
from unittest.mock import patch
from urllib import request,error

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import engine
import server


class DataAndControlTests(unittest.TestCase):
    def test_dataset_200_public_inputs_and_nested_token_budgets(self):
        self.assertEqual(len(server.CASES),200)
        for case in server.CASES.values():
            self.assertNotIn('answer',case)
            self.assertNotIn('supporting_facts',case)
            previous=set()
            for level in engine.LEVELS:
                sel=engine.select(case,level)
                self.assertTrue(previous<=set(sel['selected']))
                self.assertLessEqual(sel['tokens'],sel['budget'])
                previous=set(sel['selected'])
            self.assertEqual(len(previous),len(case['units']))

    def test_all_1000_recorded_contexts_and_scores(self):
        n=0
        for case in server.CASES.values():
            for method,saved in server.EVALUATION[case['id']]['records'].items():
                p=engine.plan(case,method)
                self.assertEqual(p['rounds'][-1]['selection']['selected'],saved['selected_indices'])
                result=server.answer_for(case,p,'replay')
                self.assertTrue(result['available'])
                self.assertEqual(result['prediction'],saved['prediction'])
                self.assertAlmostEqual(result['evaluation']['f1'],saved['f1'])
                self.assertEqual(result['evaluation']['em'],saved['em'])
                n+=1
        self.assertEqual(n,1000)

    def test_main_live_demo_missing_anchor_and_fallback(self):
        case=server.CASES['5a80721b554299485f5985ef']
        p=engine.plan(case)
        self.assertEqual(p['initial_level'],.8)
        self.assertEqual(p['final_level'],1.)
        first,last=p['rounds']
        self.assertEqual(first['selection']['tokens'],884)
        self.assertIn('60',first['verification']['missing_anchors'])
        self.assertFalse(first['verification']['passed'])
        self.assertEqual(last['selection']['tokens'],1123)
        self.assertTrue(last['verification']['fallback'])
        self.assertNotIn('prediction',p)

    def test_manual_replay_never_invents_an_answer(self):
        case=server.CASES['5a80721b554299485f5985ef']
        p=engine.plan(case,'manual',.4)
        self.assertFalse(server.answer_for(case,p,'replay')['available'])

    def test_policy_has_bounded_expansion(self):
        for case in server.CASES.values():
            p=engine.plan(case)
            self.assertLessEqual(len(p['rounds']),4)
            self.assertTrue(p['rounds'][-1]['verification']['passed'])
        with self.assertRaises(ValueError):engine.plan(case,'manual',.5)


class AdapterTests(unittest.TestCase):
    def test_live_sends_only_final_prompt_and_uses_final_content(self):
        response=io.BytesIO(json.dumps(dict(model='qwen3.8-27b',choices=[dict(message=dict(content='World War II',reasoning_content='private reasoning'))],usage=dict(prompt_tokens=42,completion_tokens=3))).encode())
        with patch.dict(os.environ,{'DASHSCOPE_API_KEY':'unit-test-placeholder'},clear=True),patch.object(server.request,'urlopen',return_value=response) as mock:
            result=server.live_answer('Which war?','final context')
            req=mock.call_args.args[0]
            body=json.loads(req.data)
            self.assertEqual(body['temperature'],0)
            self.assertFalse(body['enable_thinking'])
            self.assertEqual(body['messages'][0]['content'],'Answer the question using the context. Give only the short answer.\nContext:\nfinal context\nQuestion: Which war?\nAnswer:')
            self.assertEqual(result['prediction'],'World War II')
            self.assertNotIn('reasoning_content',json.dumps(result))
            self.assertNotIn('unit-test-placeholder',json.dumps(result))
            self.assertEqual(mock.call_count,1)

    def test_provider_block_is_explicit_and_not_retried(self):
        blocked=error.HTTPError('https://example.test',400,'blocked',{},io.BytesIO(b'{"error":{"code":"data_inspection_failed"}}'))
        with patch.dict(os.environ,{'DASHSCOPE_API_KEY':'unit-test-placeholder'},clear=True),patch.object(server.request,'urlopen',side_effect=blocked) as mock:
            result=server.live_answer('Q','C')
            self.assertEqual(result['response_status'],'provider_blocked')
            self.assertEqual(result['prediction'],'')
            self.assertIsNone(result['usage'])
            self.assertEqual(mock.call_count,1)


class HTTPTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        cls.thread=threading.Thread(target=cls.http.serve_forever,daemon=True)
        cls.thread.start();cls.base=f'http://127.0.0.1:{cls.http.server_port}'
    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown();cls.http.server_close();cls.thread.join()
    def post(self,path,body,origin=None):
        headers={'Content-Type':'application/json'}
        if origin:headers['Origin']=origin
        with request.urlopen(request.Request(self.base+path,data=json.dumps(body).encode(),headers=headers)) as response:
            return json.loads(response.read())
    def test_http_plan_replay_and_protected_paths(self):
        with request.urlopen(self.base+'/api/cases') as response:
            cases=json.loads(response.read())['cases']
        self.assertEqual(len(cases),200)
        body=dict(id=cases[0]['id'],method='verified',mode='replay')
        p=self.post('/api/plan',body)
        self.assertEqual(p['plan']['final_level'],1.)
        self.assertNotIn('answer',p['case'])
        a=self.post('/api/answer',body)
        self.assertEqual(a['prediction'],'World War II')
        with self.assertRaises(error.HTTPError) as exc:request.urlopen(self.base+'/.env')
        self.assertEqual(exc.exception.code,404)
        with self.assertRaises(error.HTTPError) as exc:self.post('/api/answer',body,origin='https://example.test')
        self.assertEqual(exc.exception.code,403)
    def test_html_and_all_static_assets(self):
        for path in ['/','/style.css','/app.js']:
            with request.urlopen(self.base+path) as response:self.assertEqual(response.status,200)
    def test_invalid_requests_are_readable_errors(self):
        with self.assertRaises(error.HTTPError) as exc:self.post('/api/plan',dict(id='missing'))
        self.assertEqual(exc.exception.code,400)
        self.assertIn('Choose a dataset',json.loads(exc.exception.read())['error'])

if __name__=='__main__':unittest.main()
