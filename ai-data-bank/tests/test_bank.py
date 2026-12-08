import importlib.util
import json
from pathlib import Path
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import unittest
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))

spec = importlib.util.spec_from_file_location('bank', Path(__file__).resolve().parents[1] / 'scripts/bank.py')
bank = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bank)

DOC = '''---
id: snc-test
title: 테스트 지식
domain: erp
updated: 2026-11-14
source: 로컬 테스트
visibility: public
---

# ERP

중복 기표와 응답 유실 후 재처리를 검증한다.
'''

class BankTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / 'knowledge/erp').mkdir(parents=True)
        (self.root / 'knowledge/erp/test.md').write_text(DOC, encoding='utf-8', newline='\n')
        bank.save(self.root / 'index.json', bank.scan(self.root))

    def tearDown(self):
        self.temp.cleanup()

    def test_search_read_and_stale_index(self):
        self.assertEqual(bank.local_search('중복', self.root)[0]['id'], 'snc-test')
        self.assertEqual(bank.local_search('중복', self.root, 'esh'), [])
        (self.root / 'knowledge/erp/test.md').write_text(DOC + '\n변경\n', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '색인'):
            bank.checked_index(self.root)

    def test_metadata_duplicate_private_and_secret_rejected(self):
        other = self.root / 'knowledge/erp/other.md'
        other.write_text(DOC, encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '중복'): bank.scan(self.root)
        other.unlink()
        file = self.root / 'knowledge/erp/test.md'
        file.write_text(DOC.replace('visibility: public', 'visibility: private'), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '공개 문서'): bank.scan(self.root)
        file.write_text(DOC + '\nsk-' + 'a'*25, encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '자격증명'): bank.scan(self.root)

    def test_profile_validation(self):
        p = dict(url='http://127.0.0.1:1933', account='default', user='tester', namespace='viking://resources/snc/test', apiKeyEnv='SNC_OV_TEST_API_KEY')
        self.assertEqual(bank.validate_profile(p), p)
        with self.assertRaisesRegex(ValueError, 'HTTPS'): bank.validate_profile({**p, 'url': 'http://remote.example'})
        with self.assertRaisesRegex(ValueError, 'URL'): bank.validate_profile({**p, 'url': 'https://user:password@remote.example'})

    def test_complete_inventory_graph_and_private_history(self):
        spec=importlib.util.spec_from_file_location('corpus',Path(__file__).resolve().parents[1]/'scripts/corpus.py')
        corpus=importlib.util.module_from_spec(spec);spec.loader.exec_module(corpus)
        skills=[{'id':'snc-esh-permit','name':'작업허가','domain':'esh','sha256':'test'}, {'id':'snc-knowledge-recall','name':'검색','domain':'knowledge','sha256':'test'}, {'id':'snc-knowledge-update','name':'갱신','domain':'knowledge','sha256':'test'}]
        import hashlib
        from unittest.mock import patch
        contents='실제 테스트 원문'.encode()
        skills_root=self.root/'client-skills'
        patcher=patch.dict('os.environ',{'SNC_SKILLS_SOURCE':str(skills_root)})
        patcher.start();self.addCleanup(patcher.stop)
        for skill in skills:
            skill['description']=skill['name']+' 테스트 계약'
            skill['sha256']=hashlib.sha256(contents).hexdigest()
        bank.save(self.root/'registry/catalog.json',{'skills':skills})
        bank.save(self.root/'registry/domains.json',{'domains':[{'id':'esh','name':'ESH'},{'id':'erp','name':'ERP'}]})
        flow={'id':'snc-esh','name':'ESH 업무','domain':'esh','description':'허가 검증','stages':[{'id':'permit','name':'허가','skills':['snc-esh-permit']}]}
        bank.save(self.root/'registry/workflows.json',{'workflows':[flow]})
        for skill in skills:
            file=skills_root/skill['id']/'SKILL.md';file.parent.mkdir(parents=True);file.write_bytes(contents)
        task={'id':'test-task','title':'검증 기록','objective':'저장 검증','domain':'esh','workflowId':'snc-esh','revision':1,'stages':[{'id':'permit','name':'허가','skills':['snc-esh-permit'],'status':'ready'}]}
        event={'id':'test-event','taskId':'test-task','revision':1,'type':'task.created','at':'2026-11-14T08:00:00Z','after':task}
        bank.save(self.root/'runtime/state.json',{'tasks':[task],'events':[event]})
        employee={'id':'staff-qa','name':'검증 담당','role':'독립 검사','description':'검증 설계','stages':[{'id':'a','name':'점검','mode':'sequential','tasks':[{'id':'t','workflowId':'snc-esh'}]}]}
        project={'id':'project-esh','name':'통제 검증','role':'검증 협업','description':'인계','stages':[{'id':'a','name':'확인','mode':'parallel','tasks':[{'id':'t','employeeId':'staff-qa','instruction':'점검','expectedOutput':'근거','acceptance':'일치'}]}]}
        command={'id':'command-1','kind':'project','targetId':project['id'],'targetName':project['name'],'sourceSha256':'hash','execution':'NOT_STARTED','targetSnapshot':project}
        bank.save(self.root/'runtime/organization.json',{'revision':1,'employees':[employee],'projects':[project],'requests':[command],'events':[{'id':'org-event-1','type':'project.created','after':project}]})
        counts=corpus.refresh(self.root)
        self.assertEqual(counts['tasks'],1);self.assertEqual(counts['events'],1)
        self.assertFalse((self.root/'skills').exists())
        self.assertEqual(bank.local_search('실제 테스트 원문',self.root,kind='skill')[0]['kind'],'skill')
        public=corpus.inventory(self.root,False);complete=corpus.inventory(self.root,True)
        self.assertFalse(any(r['path'].startswith('runtime/') for r in public))
        self.assertFalse(any(r['kind'] in ('employee','project','command','organization-event') for r in public))
        self.assertTrue({'employee','project','command','organization-event'}.issubset({r['kind'] for r in complete}))
        self.assertTrue(all(r['visibility']=='private' for r in complete if r['kind'] in ('employee','project','command','organization-event')))
        self.assertEqual(counts['employees'],1);self.assertEqual(counts['projects'],1)
        self.assertTrue({'task','event','state','skill','workflow','knowledge','graph','registry'}.issubset({r['kind'] for r in complete}))
        # A server that is not this computer gets public knowledge and skills only: no 업무, 직원, 프로젝트 or records.
        remote=dict(url='https://ov.example.com',account='default',user='tester',namespace='viking://resources/snc/test',apiKeyEnv='SNC_OV_TEST_API_KEY')
        sent={r['id']:r for r in complete if r['id'] in bank.sync(remote,self.root,True)['pending']}
        self.assertTrue(sent and all(r['kind'] in ('knowledge','skill') and r['visibility']=='public' for r in sent.values()))
        self.assertTrue(any(r['kind']=='skill' for r in sent.values()))
        with self.assertRaisesRegex(ValueError,'원격'):bank.sync(remote,self.root,True,tenant_records_only=True)
        local=dict(remote,url='http://127.0.0.1:1933')
        self.assertTrue({'employee','project','workflow'}.issubset({r['kind'] for r in complete if r['id'] in bank.sync(local,self.root,True)['pending']}))
        graph=corpus.build_graph(self.root,True);ids={n['id'] for n in graph['nodes']}
        self.assertTrue(all(e['source'] in ids and e['target'] in ids for e in graph['edges']))
        self.assertTrue(any(e['relation']=='revision-of' for e in graph['edges']))

    def test_sync_upload_checkpoint_resume_profile_and_stale(self):
        events = []; processing = [False]
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def respond(self, value):
                self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(json.dumps(value).encode())
            def do_GET(self):
                events.append(('GET', self.path)); self.respond({'status': 'ok', 'result': []})
            def do_POST(self):
                raw = self.rfile.read(int(self.headers['Content-Length']))
                events.append(('POST', self.path, raw))
                if self.path.endswith('temp_upload'):
                    if '중복'.encode() not in raw: raise AssertionError('file bytes not uploaded')
                    self.respond({'status': 'ok', 'result': {'temp_file_id': 'temp-1'}})
                else:
                    payload = json.loads(raw)
                    if payload.get('path') or not payload['wait']: raise AssertionError('HTTP upload contract wrong')
                    self.respond({'status': 'ok', 'result': {'root_uri': payload['to'], 'status': 'processing' if processing[0] else 'success'}})
        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
        p = dict(url=f'http://127.0.0.1:{server.server_port}', account='default', user='tester', namespace='viking://resources/snc/test', apiKeyEnv='SNC_OV_TEST_API_KEY')
        try:
            self.assertEqual(bank.sync(p, self.root, True)['pending'], ['snc-test']); self.assertEqual(events, [])
            processing[0] = True
            with self.assertRaisesRegex(ValueError, '처리 완료'): bank.sync(p, self.root)
            self.assertFalse(list((self.root / '.local').glob('sync-*.json')))
            processing[0] = False
            self.assertEqual(bank.sync(p, self.root)['completed'], ['snc-test'])
            self.assertEqual(bank.sync(p, self.root)['pending'], [])
            self.assertEqual(bank.sync({**p, 'user': 'another'}, self.root, True)['pending'], ['snc-test'])
            file = self.root / 'knowledge/erp/test.md'; file.write_text(DOC + '\n업데이트\n', encoding='utf-8')
            bank.save(self.root / 'index.json', bank.scan(self.root))
            self.assertEqual(bank.sync(p, self.root)['completed'], ['snc-test'])
            file.write_text(DOC.replace('id: snc-test', 'id: snc-new'), encoding='utf-8')
            bank.save(self.root / 'index.json', bank.scan(self.root))
            self.assertEqual(bank.sync(p, self.root, True)['staleRemoteIds'], ['snc-test'])
        finally:
            server.shutdown(); server.server_close(); thread.join()

if __name__ == '__main__': unittest.main()
