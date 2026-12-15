from pathlib import Path
import copy,json,tempfile,unittest
import bank,cache_engine as cache,knowledge_maps as maps

POLICY=Path(__file__).resolve().parents[1]/'policies/cache.json'

class CacheTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name);bank.save(self.root/'policies/cache.json',json.loads(POLICY.read_text(encoding='utf-8')))
        self.time=1000000000.0;self.clock=lambda:self.time
        p=cache.policy(self.root)
        self.request={'cacheable':True,'prompt':'Reusable technical explanation','validated':True,'response':{'text':'Example technical answer'},'validation':{'evidence':'isolated-fixture'},'identity':{key:key+'-v1' for key in p['response']['requiredIdentity']}}
        self.request['identity'].update(embeddingDimension=512,generationParameters={'temperature':0})
        for key in ('systemPromptHash','toolSchemaHash','outputSchemaHash'):self.request['identity'][key]=cache.sha(key+'-v1')
    def tearDown(self):self.temp.cleanup()
    def test_absolute_three_day_ttl_and_no_hit_extension(self):
        stored=cache.put(self.root,self.request,self.clock);expires=stored['expiresAt']
        self.time+=2*86400;hit=cache.get(self.root,self.request,self.clock)
        self.assertEqual(hit['status'],'HIT');self.assertEqual(hit['expiresAt'],expires)
        self.time=expires;result=cache.get(self.root,self.request,self.clock)
        self.assertEqual(result,{'status':'MISS','reason':'TTL_EXPIRED'});self.assertFalse(list((self.root/'runtime/cache/responses').glob('*.json')))
    def test_every_context_identity_field_isolates_cache(self):
        cache.put(self.root,self.request,self.clock)
        for key in self.request['identity']:
            request=copy.deepcopy(self.request)
            request['identity'][key]={'temperature':0.5} if key=='generationParameters' else 1024 if key=='embeddingDimension' else key+'-v2'
            if key in ('systemPromptHash','toolSchemaHash','outputSchemaHash'):request['identity'][key]=cache.sha(key+'-v2')
            self.assertEqual(cache.get(self.root,request,self.clock)['status'],'MISS',key)
        changed=copy.deepcopy(self.request);changed['prompt']='Different question';self.assertEqual(cache.get(self.root,changed,self.clock)['status'],'MISS')
    def test_unsafe_workloads_and_unvalidated_responses_are_not_cached(self):
        for flag in cache.policy(self.root)['response']['bypassFlags']:
            request={**self.request,'flags':{flag:True}}
            self.assertEqual(cache.put(self.root,request,self.clock)['status'],'BYPASS')
            self.assertEqual(cache.get(self.root,request,self.clock)['status'],'BYPASS')
        request={**self.request,'validated':False}
        with self.assertRaises(ValueError):cache.put(self.root,request,self.clock)
        self.assertFalse((self.root/'runtime/cache/responses').exists())
    def test_targeted_invalidation_and_payload_free_logs(self):
        request=copy.deepcopy(self.request);request['identity']['namespace']='other'
        cache.put(self.root,self.request,self.clock);cache.put(self.root,request,self.clock)
        result=cache.invalidate(self.root,self.request['identity']['namespace'],'corpus-version-changed')
        self.assertEqual(result['entries'],1);self.assertEqual(cache.get(self.root,request,self.clock)['status'],'HIT')
        logs=(self.root/'runtime/cache/events.jsonl').read_text(encoding='utf-8')
        self.assertNotIn(self.request['prompt'],logs);self.assertNotIn(self.request['response']['text'],logs)
    def test_corrupt_or_busy_cache_bypasses_without_returning_response(self):
        result=cache.put(self.root,self.request,self.clock)
        file=self.root/'runtime/cache/responses'/(result['key']+'.json');file.write_text('{broken',encoding='utf-8')
        self.assertEqual(cache.get(self.root,self.request,self.clock),{'status':'BYPASS','reason':'CACHE_ERROR'})
        with bank.lock(self.root,'cache'):self.assertEqual(cache.get(self.root,self.request,self.clock)['status'],'BYPASS')
    def test_seven_day_map_idle_cleanup_preserves_canonical_and_history(self):
        graph=maps.normalize({'nodes':[{'id':'file','kind':'file','label':'file.py'}],'edges':[]},'graft')
        published=maps.commit_maps(self.root,{'graft':graph},'fixture')
        canonical=self.root/published['graft']['path'];before=canonical.read_bytes();bank.save(self.root/'runtime/state.json',{'tasks':['preserve']})
        cache.derive(self.root,'graft',self.clock);self.time+=6*86400;cache.derive(self.root,'graft',self.clock)
        self.time+=2*86400;cache.maintain(self.root,self.clock);self.assertTrue((self.root/'runtime/cache/derived/graft.json').exists())
        self.time+=5*86400;status=cache.maintain(self.root,self.clock)
        self.assertEqual(status['derivedEvictedThisRun'],1);self.assertFalse((self.root/'runtime/cache/derived/graft.json').exists())
        self.assertEqual(canonical.read_bytes(),before);self.assertEqual(bank.load(self.root/'runtime/state.json'),{'tasks':['preserve']})
    def test_wiki_review_due_is_not_a_false_source_verification(self):
        self.time=cache.dt.datetime.fromisoformat('2026-11-15T00:00:00+00:00').timestamp()
        bank.save(self.root/'wiki/index.json',{'documents':[{'id':'old','updated':'2025-01-01'},{'id':'recent','updated':'2026-11-14'}]})
        result=cache.maintain(self.root,self.clock)
        self.assertIn('old',result['wikiReviewDue']);self.assertNotIn('recent',result['wikiReviewDue'])
        self.assertEqual(result['semantic'],'DISABLED_UNTIL_EVALUATED');self.assertEqual(result['automaticModelIntegration'],'NOT_CONNECTED')
    def test_seven_day_wiki_index_refresh_keeps_source_review_due(self):
        import os
        self.time=cache.dt.datetime.fromisoformat('2026-11-15T00:00:00+00:00').timestamp()
        file=self.root/'knowledge/page.md';file.parent.mkdir();file.write_text('---\nid: page\ntitle: Technical page\ndomain: code\nupdated: 2025-01-01\nsource: https://example.org\nvisibility: public\nwiki: true\n---\n\nTechnical text.\n',encoding='utf-8')
        bank.save(self.root/'wiki/config.json',{'ownerSkill':'snc-knowledge-wiki','root':'knowledge'})
        bank.save(self.root/'wiki/index.json',{'documents':[]});os.utime(self.root/'wiki/index.json',(self.time-8*86400,self.time-8*86400))
        result=cache.maintain(self.root,self.clock)
        self.assertTrue(result['wikiIndexRefreshedThisRun']);self.assertIn('page',result['wikiReviewDue'])
        self.assertEqual(bank.load(self.root/'wiki/index.json')['documents'][0]['id'],'page')
    def test_policy_snapshot_is_exact_and_preserves_operator_text(self):
        file=self.root/'knowledge/openviking/cache-policy.md';file.parent.mkdir(parents=True)
        file.write_text('---\nid: policy\ntitle: Policy\ndomain: openviking\nupdated: 2026-11-14\nsource: SNC policy\nvisibility: public\nwiki: false\n---\n\nKeep this operator note.\n',encoding='utf-8')
        cache.maintain(self.root,self.clock);first=file.read_text(encoding='utf-8')
        digest=cache.hashlib.sha256((self.root/'policies/cache.json').read_bytes()).hexdigest()
        self.assertIn(digest,first);self.assertIn('Keep this operator note.',first);self.assertIn('"ttlSeconds": 259200',first)
        cache.maintain(self.root,self.clock);self.assertEqual(file.read_text(encoding='utf-8'),first)
    def test_weakened_isolation_and_unvalidated_semantic_mode_are_rejected(self):
        original=cache.policy(self.root)
        for mutation in ('identity','semantic','retention'):
            value=copy.deepcopy(original)
            if mutation=='identity':value['response']['requiredIdentity'].remove('namespace')
            if mutation=='semantic':value['response']['semantic']['enabled']=True
            if mutation=='retention':value['derivedMaps']['deleteCanonical']=True
            bank.save(self.root/'policies/cache.json',value)
            self.assertEqual(cache.get(self.root,self.request,self.clock),{'status':'BYPASS','reason':'CACHE_ERROR'})
            with self.assertRaises(ValueError):cache.put(self.root,self.request,self.clock)

if __name__=='__main__':unittest.main()
