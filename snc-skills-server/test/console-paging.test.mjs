import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {createLocalCommandConsole} from '../scripts/local-command-console.mjs';

// A long session opens with its newest turns only; older ones are read page by page as it is scrolled up.
test('명령 프롬프트 세션은 limit·before로 최근 대화부터 나눠 읽고, 없으면 전체를 준다', async t => {
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-console-paging-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const session=randomUUID(),other=randomUUID();
  const turn=(id,owner,index)=>({id,session:owner,request:'요청 '+index,attachments:'[]',route:'null',provider:'model',status:'COMPLETED',
    output:'답 '+index,error:null,usage:'{}',started:1000+index,expires:9e15,source_files:'[]',skills:'[]',context_evidence:'{}'});
  const ids=Array.from({length:45},()=>randomUUID());
  const turns=ids.map((id,index)=>turn(id,session,index));
  // Another session's turns in between do not count.
  turns.splice(10,0,turn(randomUUID(),other,99));
  const commands=await createLocalCommandConsole({directory,workspace:directory,memoryState:{
    sessions:[{id:session,title:'긴 세션',target:'null',archived:0,favorite:0,updated:1},{id:other,title:'다른 세션',target:'null',archived:0,favorite:0,updated:1}],
    turns,turn_dispatch:[{id:ids[44],attempts:2,retry_at:null}]}});
  t.after(()=>commands.close());
  const requests=list=>list.turns.map(item=>item.request);

  // Without a limit (clients before paging): every turn, and no turnsBefore.
  const all=await commands.handle('session',{id:session});
  assert.equal(all.turns.length,45);
  assert.equal('turnsBefore' in all,false);

  const newest=await commands.handle('session',{id:session,limit:20});
  assert.deepEqual(requests(newest),ids.slice(25).map((id,index)=>'요청 '+(25+index)));
  assert.equal(newest.turnsBefore,25);
  assert.equal(newest.title,'긴 세션');
  // Each turn is the same as in the whole answer (parsed fields, its dispatch).
  assert.deepEqual(newest.turns.at(-1),all.turns.at(-1));
  assert.equal(newest.turns.at(-1).attempts,2);

  const older=await commands.handle('session',{id:session,limit:20,before:newest.turns[0].id});
  assert.deepEqual(requests(older),Array.from({length:20},(_,index)=>'요청 '+(5+index)));
  assert.equal(older.turnsBefore,5);
  const oldest=await commands.handle('session',{id:session,limit:20,before:older.turns[0].id});
  assert.deepEqual(requests(oldest),['요청 0','요청 1','요청 2','요청 3','요청 4']);
  assert.equal(oldest.turnsBefore,0);
  // Before the first turn, or before a turn that is not in the session: nothing.
  assert.deepEqual(await commands.handle('session',{id:session,limit:20,before:ids[0]}).then(value=>[value.turns.length,value.turnsBefore]),[0,0]);
  assert.deepEqual(await commands.handle('session',{id:session,limit:20,before:randomUUID()}).then(value=>[value.turns.length,value.turnsBefore]),[0,0]);

  // A short session is answered whole, with nothing before it.
  const short=await commands.handle('session',{id:other,limit:20});
  assert.deepEqual([short.turns.length,short.turnsBefore],[1,0]);
  // A limit that is not a positive whole number is ignored (the whole session); a large one is capped.
  for(const limit of [0,-3,2.5,'20',null])assert.equal((await commands.handle('session',{id:session,limit})).turns.length,45);
  assert.equal((await commands.handle('session',{id:session,limit:10_000})).turnsBefore,0);
});
