"""Console exports are private; provider profiles and raw DB are never synchronized."""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from uuid import uuid4
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from corpus import inventory

class ConsoleInventoryTests(unittest.TestCase):
    def test_only_declared_conversations_are_private_records(self):
        with tempfile.TemporaryDirectory() as temporary:
            root=Path(temporary);identity=str(uuid4())
            local=root/'runtime/console';local.mkdir(parents=True)
            records=root/'runtime/records/console';records.mkdir(parents=True)
            (local/'console.sqlite').write_text('synthetic-provider-secret')
            (local/'manifest.json').write_text(json.dumps({'sessions':[{'id':identity,'title':'실제 대화'}]}),encoding='utf-8')
            (records/(identity+'.md')).write_text('# 실제 대화\n검증된 응답',encoding='utf-8')
            (records/'orphan.md').write_text('not indexed')
            self.assertEqual(inventory(root,False),[])
            private=inventory(root,True)
            self.assertEqual(len(private),2)
            self.assertTrue(all(r['visibility']=='private' for r in private))
            self.assertFalse(any(r['path'].endswith('.sqlite') for r in private))
            self.assertEqual([r['kind'] for r in private].count('conversation'),1)
            (local/'manifest.json').write_text(json.dumps({'sessions':[{'id':'../escape','title':'잘못된 경로'}]}))
            with self.assertRaisesRegex(ValueError,'세션 ID'):
                inventory(root,True)

if __name__=='__main__':unittest.main()
