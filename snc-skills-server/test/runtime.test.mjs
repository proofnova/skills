import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,access} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ensureOpenViking,runLocalRuntime} from '../scripts/runtime.mjs';
import {createDashboard,ROOT} from '../scripts/server.mjs';
const execute=promisify(execFile);
const ready={status:'READY',doctor:{health:'OK',ready:'OK',access:'OK'},startedServer:false};
const python=process.env.SNC_PYTHON||(process.platform==='win32'?'python':'python3');
async function fakeBank(t,reply=ready,code=0){
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc runtime 한글 '));
  t.after(()=>rm(bank,{recursive:true,force:true}));
  await mkdir(path.join(bank,'scripts'));
  await writeFile(path.join(bank,'scripts/local_runtime.py'),`import time\nfrom pathlib import Path\np=Path('calls.txt')\np.write_text(p.read_text()+'x' if p.exists() else 'x')\ntime.sleep(.1)\nprint(${JSON.stringify(JSON.stringify(reply))})\nraise SystemExit(${code})\n`);
  return bank;
}
test('동시 기동은 공유하고 다음 지시는 다시 점검한다; 공백·한글 경로도 셸 없이 전달한다',async t=>{
  const bank=await fakeBank(t);
  const results=await Promise.all(Array.from({length:8},()=>ensureOpenViking({bank,python})));
  assert.equal(results.length,8);assert.equal(await readFile(path.join(bank,'calls.txt'),'utf8'),'x');
  await ensureOpenViking({bank,python});
  assert.equal(await readFile(path.join(bank,'calls.txt'),'utf8'),'xx');
});
test('최근에 준비가 확인된 OpenViking은 상태 응답만 확인하고 Python을 다시 띄우지 않는다',async t=>{
  const {createServer}=await import('node:http');
  let healthy=true;
  const server=createServer((req,res)=>{res.writeHead(req.url==='/health'&&healthy?200:503);res.end('{}');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const bank=await fakeBank(t,{...ready,url:'http://127.0.0.1:'+server.address().port});
  await ensureOpenViking({bank,python});
  await ensureOpenViking({bank,python});
  assert.equal(await readFile(path.join(bank,'calls.txt'),'utf8'),'x');
  healthy=false;
  await ensureOpenViking({bank,python});
  assert.equal(await readFile(path.join(bank,'calls.txt'),'utf8'),'xx');
});
test('오래된 점검이라도 OpenViking이 응답하면 바로 진행하고 전체 점검은 뒤에서 다시 한다',async t=>{
  const {createServer}=await import('node:http');
  const server=createServer((req,res)=>{res.writeHead(req.url==='/health'?200:503);res.end('{}');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const bank=await fakeBank(t,{...ready,url:'http://127.0.0.1:'+server.address().port});
  await ensureOpenViking({bank,python});
  const now=Date.now;Date.now=()=>now()+10*60000;t.after(()=>{Date.now=now;});
  // The request does not wait for Python: the runtime is answering.
  assert.equal((await ensureOpenViking({bank,python})).status,'READY');
  assert.equal(await readFile(path.join(bank,'calls.txt'),'utf8'),'x');
  for(let i=0;i<100&&await readFile(path.join(bank,'calls.txt'),'utf8')!=='xx';i++)await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(await readFile(path.join(bank,'calls.txt'),'utf8'),'xx');
});
test('준비 실패·접근 미확인·실행기 누락은 503이며 재시도를 막지 않는다',async t=>{
  const bank=await fakeBank(t,{status:'ERROR',message:'모델 준비 실패'},1);
  await assert.rejects(ensureOpenViking({bank,python}),e=>e.status===503&&/모델 준비 실패/.test(e.message));
  await assert.rejects(ensureOpenViking({bank,python}),e=>e.status===503);
  assert.equal(await readFile(path.join(bank,'calls.txt'),'utf8'),'xx');
  const incomplete=await fakeBank(t,{status:'READY',doctor:{health:'OK',ready:'OK'}});
  await assert.rejects(ensureOpenViking({bank:incomplete,python}),e=>e.status===503);
  const invalid=await fakeBank(t,null);await assert.rejects(runLocalRuntime({bank:invalid,python}),e=>e.status===503&&/응답 형식/.test(e.message));
  await assert.rejects(runLocalRuntime({bank,python:'snc-missing-python-executable'}),e=>e.status===503&&/SNC_PYTHON/.test(e.message));
});
test('서버는 준비 전에 저장소를 만들지 않고 인증된 새 지시마다 준비를 확인한다',async t=>{
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc-runtime-api-'));let app;
  t.after(async()=>{if(app){app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));}await rm(bank,{recursive:true,force:true});});
  let calls=0,unavailable=true;
  const runtime=async()=>{calls++;if(unavailable)throw Object.assign(new Error('OpenViking 준비 실패'),{status:503});return ready;};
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
test('터미널 지시는 실제 공통 사전 기동을 거치고 JSON 출력과 실행 상태를 구분한다',async t=>{
  const bank=await fakeBank(t);const app=await createDashboard({testTransport:true,bank,port:0,runtime:false});
  app.server.close();
  const result=await execute(process.execPath,[path.join(ROOT,'scripts/command.mjs'),'--bank',bank,'--type','employee','--target','snc-staff-development','--request','기존 범위를 확인하세요'],{env:{...process.env,SNC_PYTHON:python},encoding:'utf8'});
  const prepared=JSON.parse(result.stdout);assert.equal(prepared.openviking.status,'READY');assert.equal(prepared.execution,'NOT_STARTED');assert.match(result.stderr,/OpenViking/);
  assert.equal(await readFile(path.join(bank,'calls.txt'),'utf8'),'x');
  const help=await execute(process.execPath,[path.join(ROOT,'scripts/command.mjs'),'--help'],{env:{...process.env,SNC_PYTHON:'missing-python'},encoding:'utf8'});assert.match(help.stdout,/--prompt/);
});
