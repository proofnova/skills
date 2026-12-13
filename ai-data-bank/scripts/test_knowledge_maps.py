import json
from pathlib import Path
import tempfile
import unittest
import bank
import knowledge_maps as maps
import analyze

class KnowledgeMapsTests(unittest.TestCase):
    def test_analysis_routes_files_and_resources_without_executing_project(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)/'project';root.mkdir();destination=Path(directory)/'bank'
            (root/'main.py').write_text('def run():\n    return 1\nraise RuntimeError("MUST NOT RUN")\n',encoding='utf-8')
            (root/'app.js').write_text("import './lib.js';\napp.get('/health',()=>{});\nprocess.env.SNC_TOKEN;",encoding='utf-8')
            (root/'lib.js').write_text('export function helper(){}',encoding='utf-8')
            (root/'package.json').write_text('{"dependencies":{"three":"0.180.0"},"secret":"PRIVATE_VALUE"}',encoding='utf-8')
            (root/'.env').write_text('SECRET=DO_NOT_COPY',encoding='utf-8')
            before={p.name:p.read_bytes() for p in root.iterdir()}
            result=analyze.run(root,destination,'fixture')
            snap=maps.snapshot(destination)
            self.assertEqual(set(result['published']),{'graft','graphify'})
            graft=snap['sources']['graft']['graph'];resources=snap['sources']['graphify']['graph']
            self.assertTrue(all(n['kind'] in {'file','function','class','symbol','module'} for n in graft['nodes']))
            self.assertTrue(all(n['kind']=='resource' for n in resources['nodes']))
            self.assertTrue(any(e['relation']=='imports' for e in graft['edges']))
            self.assertTrue(any(n['label']=='GET /health' for n in resources['nodes']))
            stored=json.dumps(snap)
            self.assertNotIn('PRIVATE_VALUE',stored);self.assertNotIn('DO_NOT_COPY',stored);self.assertNotIn('.env',stored)
            self.assertEqual(before,{p.name:p.read_bytes() for p in root.iterdir()})
            self.assertFalse(resources['engine']['thirdPartyEngineExecuted'])
            state_bytes=(destination/'knowledge-maps/state.json').read_bytes()
            with self.assertRaises(ValueError):maps.commit_maps(destination,{'graft':graft,'graphify':resources},'fixture',{'graft':0,'graphify':1})
            self.assertEqual(state_bytes,(destination/'knowledge-maps/state.json').read_bytes())

    def test_imports_validate_source_and_endpoints(self):
        with self.assertRaises(ValueError):maps.normalize({'nodes':[{'id':'x','kind':'file'}],'edges':[]},'graphify')
        with self.assertRaisesRegex(ValueError,'Graphify'):maps.normalize({'nodes':[{'id':'x','kind':'resource'}],'edges':[]},'graft')
        with self.assertRaises(ValueError):maps.normalize({'nodes':[{'id':'x','kind':'file'}],'edges':[{'source':'x','target':'missing'}]},'graft')
        with self.assertRaisesRegex(ValueError,'상대 경로'):maps.normalize({'nodes':[{'id':'x','kind':'file','path':'../secret'}],'edges':[]},'graft')
        normalized=maps.normalize({'nodes':[{'id':'x','kind':'file'}],'edges':[]},'graft')
        self.assertEqual(normalized['nodes'][0]['id'],'graft:x')

    def test_wiki_is_explicit_and_hash_checked(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);(root/'knowledge').mkdir()
            documents=[]
            for name,wiki in [('technical','true'),('personal','false')]:
                p=root/'knowledge'/(name+'.md');p.write_text(name,encoding='utf-8')
                documents.append({'id':name,'wiki':wiki,'path':f'knowledge/{name}.md','sha256':maps.digest(p.read_bytes()),'title':name,'domain':'code','summary':name,'updated':'2026-11-14','source':'https://example.org','tags':'API'})
            bank.save(root/'index.json',{'documents':documents});bank.save(root/'wiki/config.json',{'ownerSkill':'snc-knowledge-wiki','root':'knowledge'})
            maps.refresh_wiki(root);snap=maps.snapshot(root)['sources']['wiki']
            self.assertEqual(snap['pages'],1)
            self.assertEqual(set(n['kind'] for n in snap['graph']['nodes']),{'knowledge','concept','source'})
            self.assertNotIn('knowledge:personal',json.dumps(snap))
            (root/'knowledge/technical.md').write_text('changed',encoding='utf-8')
            with self.assertRaises(ValueError):maps.refresh_wiki(root)

if __name__=='__main__':unittest.main()
