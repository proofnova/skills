import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,access} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ensureLocalIndex,indexBank,searchBank,stopLocalIndex,watchChanges} from '../scripts/local-index.mjs';
import {createDashboard,ROOT} from '../scripts/server.mjs';
const execute=promisify(execFile);
const ready={status:'READY'};
const python=process.env.SNC_PYTHON||(process.platform==='win32'?'python':'python3');
// A bank whose bank.py lists docs/*.md (or prints `reply`), counts its runs in calls.txt and honours --tenant-records.
const fakeBankPy=(reply,code)=>[
  'import json,sys,time',
  'from pathlib import Path',
  "here=Path(__file__).resolve().parents[1]",
  "p=here/'calls.txt'",
  "p.write_text(p.read_text()+'x' if p.exists() else 'x')",
  'time.sleep(.1)',
  'reply='+JSON.stringify(JSON.stringify(reply??null)),
  'if json.loads(reply) is not None:',
  '    print(reply)',
  '    raise SystemExit('+code+')',
  "root=Path(sys.argv[sys.argv.index('--root')+1])",
  "tenant='--tenant-records' in sys.argv",
  'records=[]',
  "for f in sorted((root/'docs').glob('*.md')):",
  "    private=f.stem.startswith('private')",
  '    if tenant and not private: continue',
  "    records.append({'id':f.stem,'title':f.stem,'kind':'record' if private else 'knowledge','domain':'snc','visibility':'private' if private else 'public','file':str(f)})",
  "print(json.dumps({'counts':{'allRecords':len(records)},'records':records},ensure_ascii=False))",
].join('\n');
async function fakeBank(t,{reply,code=0}={}){
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc runtime 한글 '));
  t.after(async()=>{await stopLocalIndex(bank);await rm(bank,{recursive:true,force:true});});
  await mkdir(path.join(bank,'scripts'));await mkdir(path.join(bank,'docs'));
  await writeFile(path.join(bank,'scripts/bank.py'),fakeBankPy(reply,code));
  return bank;
}
const calls=bank=>readFile(path.join(bank,'calls.txt'),'utf8');
test('동시 준비는 첫 색인 한 번을 공유하고, 공백·한글 경로도 셸 없이 전달한다',async t=>{
  const bank=await fakeBank(t);
  await writeFile(path.join(bank,'docs/erp-posting.md'),'# ERP 전표\n\n응답이 끊겨도 중복 전표를 만들지 않는다.');
  const results=await Promise.all(Array.from({length:8},()=>ensureLocalIndex({bank})));
  assert.ok(results.every(r=>r.status==='READY'&&r.records===1));
  assert.equal(await calls(bank),'x');
  assert.equal((await ensureLocalIndex({bank})).status,'READY');
  assert.equal(await calls(bank),'x');
  assert.equal((await searchBank('중복 전표를 막는 법',{bank}))[0].id,'erp-posting');
  const status=JSON.parse(await readFile(path.join(bank,'.local/sync-status.json'),'utf8'));
  assert.equal(status.status,'READY');assert.equal(status.store,'sqlite');
});
test('바뀐 문서만 다시 색인하고 지운 문서는 검색에서 빠진다',async t=>{
  const bank=await fakeBank(t);
  await writeFile(path.join(bank,'docs/a.md'),'배포 복구 절차');
  await writeFile(path.join(bank,'docs/b.md'),'모니터링 경보 기준');
  assert.equal((await indexBank({bank})).changed,2);
  assert.equal((await indexBank({bank})).changed,0);
  await rm(path.join(bank,'docs/b.md'));
  await writeFile(path.join(bank,'docs/a.md'),'롤백 순서');
  assert.equal((await indexBank({bank})).changed,2);
  assert.deepEqual(await searchBank('경보',{bank}),[]);
  assert.equal((await searchBank('롤백',{bank}))[0].id,'a');
  await assert.rejects(searchBank(' ',{bank}),e=>e.status===400);
});
test('클라이언트 기록은 라이선스별 범위로만 검색된다',async t=>{
  const bank=await fakeBank(t),tenant=await fakeBank(t);
  await writeFile(path.join(tenant,'docs/public-note.md'),'공개 문서 정산');
  await writeFile(path.join(tenant,'docs/private-settlement.md'),'분기 정산 대사 기록');
  const result=await indexBank({bank,root:tenant,scope:'tenant:one',tenant:true});
  assert.equal(result.records,1);
  assert.deepEqual(await searchBank('정산',{bank}),[]);
  assert.deepEqual((await searchBank('정산',{bank,scopes:['bank','tenant:one']})).map(r=>r.id),['private-settlement']);
  assert.deepEqual(await searchBank('정산',{bank,scopes:['tenant:two']}),[]);
});
test('목록 실패는 서버를 막지 않고 상태 파일에 남기며, 실행기 누락은 503으로 알린다',async t=>{
  const bank=await fakeBank(t,{reply:{status:'ERROR',message:'색인이 원문과 다릅니다'},code:1});
  const result=await ensureLocalIndex({bank});
  assert.equal(result.status,'ERROR');assert.match(result.message,/원문과 다릅니다/);
  assert.equal(JSON.parse(await readFile(path.join(bank,'.local/sync-status.json'),'utf8')).status,'ERROR');
  const saved=process.env.SNC_PYTHON;process.env.SNC_PYTHON='snc-missing-python-executable';
  try{await assert.rejects(indexBank({bank}),e=>e.status===503&&/SNC_PYTHON/.test(e.message));}
  finally{if(saved===undefined)delete process.env.SNC_PYTHON;else process.env.SNC_PYTHON=saved;}
});
test('서버는 준비 전에 저장소를 만들지 않고 인증된 새 지시마다 준비를 확인한다',async t=>{
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc-runtime-api-'));let app;
  t.after(async()=>{if(app){app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));}await rm(bank,{recursive:true,force:true});});
  let calls=0,unavailable=true;
  const runtime=async()=>{calls++;if(unavailable)throw Object.assign(new Error('로컬 색인 준비 실패'),{status:503});return ready;};
  await assert.rejects(createDashboard({testTransport:true,bank,port:0,runtime}),/준비 실패/);
  await assert.rejects(access(path.join(bank,'runtime/organization.json')));
  unavailable=false;app=await createDashboard({testTransport:true,bank,port:0,runtime});
  const base='http://127.0.0.1:'+(await app.listen()).port;
  let s=await(await fetch(base+'/api/snapshot')).json();assert.equal(calls,2);
  const send=(route,input,token=s.token)=>fetch(base+route,{method:'POST',headers:{Origin:base,'X-SNC-Token':token,'Content-Type':'application/json'},body:JSON.stringify(input)});
  assert.equal((await send('/api/commands',{},'bad')).status,403);assert.equal(calls,2);
  const command={revision:s.organization.revision,workflowRevision:s.workflowRevision,kind:'employee',targetId:s.organization.employees[0].id,request:'격리 검증 요청'};
  unavailable=true;
  assert.equal((await send('/api/commands',command)).status,503);
  assert.equal((await send('/api/tasks',{workflowId:'snc-testing',title:'격리 검증',objective:'확인',scope:'임시',acceptance:'통과'})).status,503);
  s=await(await fetch(base+'/api/snapshot')).json();assert.equal(s.organization.requests.length,0);assert.equal(s.tasks.length,0);assert.equal(s.events.length,0);
  unavailable=false;const response=await send('/api/commands',command);assert.equal(response.status,201);assert.equal((await response.json()).prepared.execution,'NOT_STARTED');
  assert.equal(calls,5);
  const created=await send('/api/tasks',{workflowId:'snc-testing',title:'격리 검증',objective:'API 권한 확인',scope:'임시 시스템',acceptance:'검증 통과'});assert.equal(created.status,201);
  const {task}=await created.json();unavailable=true;
  assert.equal((await fetch(base+'/api/prompt?id='+task.id)).status,503);
  unavailable=false;const prompt=await fetch(base+'/api/prompt?id='+task.id);assert.equal(prompt.status,200);assert.match((await prompt.json()).prompt,/API 권한 확인/);assert.equal(calls,8);
});
test('터미널 지시는 로컬 색인 갱신을 거치고 JSON 출력과 실행 상태를 구분한다',async t=>{
  const bank=await fakeBank(t);const app=await createDashboard({testTransport:true,bank,port:0,runtime:false});
  app.server.close();
  const result=await execute(process.execPath,[path.join(ROOT,'scripts/command.mjs'),'--bank',bank,'--type','employee','--target','snc-staff-development','--request','기존 범위를 확인하세요'],{env:{...process.env,SNC_PYTHON:python},encoding:'utf8'});
  const prepared=JSON.parse(result.stdout);assert.equal(prepared.localIndex.status,'READY');assert.equal(prepared.execution,'NOT_STARTED');assert.match(result.stderr,/로컬 검색 색인/);
  assert.equal(await calls(bank),'x');
  const help=await execute(process.execPath,[path.join(ROOT,'scripts/command.mjs'),'--help'],{env:{...process.env,SNC_PYTHON:'missing-python'},encoding:'utf8'});assert.match(help.stdout,/--prompt/);
});
test('변경이 있을 때만 다시 훑고, 자기 작업 중 생긴 변경과 .local은 무시한다',async t=>{
  const {mkdtemp,writeFile,mkdir,utimes}=await import('node:fs/promises');
  const os=await import('node:os');
  const folder=await mkdtemp(path.join(os.tmpdir(),'snc-watch-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  await mkdir(path.join(folder,'.local'));
  await writeFile(path.join(folder,'a.md'),'문서');
  const changes=watchChanges(folder);
  assert.equal(await changes.due(),true,'first pass');
  await changes.pass(async()=>{await writeFile(path.join(folder,'index.json'),'{}');});
  assert.equal(await changes.due(),false,'own writes do not count');
  await writeFile(path.join(folder,'.local','search.db'),'x');
  assert.equal(await changes.due(),false,'.local is ignored');
  await writeFile(path.join(folder,'a.md'),'바뀐 문서');
  const later=new Date(Date.now()+5000);await utimes(path.join(folder,'a.md'),later,later);
  assert.equal(await changes.due(),true,'a real change');
  await changes.pass(async()=>{});
  assert.equal(await changes.due(Date.now()+11*60*1000),true,'full pass every 10 minutes');
});
