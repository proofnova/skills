import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,copyFile,rm,access} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {createDashboard,ROOT} from '../scripts/server.mjs';
import {consoleRevision} from '../scripts/console-operations.mjs';

test('SNC 콘솔은 실제 호환 API·대상·스킬·소스 분석·파일 작업·세션을 연결하고 이력과 키를 분리한다',{timeout:90000},async()=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'snc-console-')),bank=path.join(temp,'bank'),work=path.join(temp,'작업 폴더');
  await mkdir(work,{recursive:true});await mkdir(path.join(work,'src'));
  await writeFile(path.join(work,'자료.md'),'# 검토할 자료');await writeFile(path.join(work,'src/main.js'),'export const visibleSource = 42;');
  await writeFile(path.join(work,'.env'),'PASSWORD=private-local-value');
  await mkdir(path.join(bank,'scripts'),{recursive:true});
  for(const name of ['analyze.py','bank.py','skill_source.py','knowledge_maps.py','project_map_scan.py']){
    await copyFile(path.join(ROOT,'../ai-data-bank/scripts',name),path.join(bank,'scripts',name));
  }
  const requests=[],routeQuestions=[];let routeReply='{"type":null,"id":null}';let streamRes,app,base,snapshot,revision,preflights=0;
  const provider=http.createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const data=chunks.length?JSON.parse(Buffer.concat(chunks)):null;
    // The routing question for a line the rules cannot settle: answered here and counted apart from answers.
    const routing=JSON.stringify(data?.messages?.[0]??'').includes('You route one request');
    if(routing){routeQuestions.push(data);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:routeReply}}],usage:{total_tokens:3}}));return;}
    requests.push({url:req.url,data,auth:req.headers.authorization});
    if(data&&JSON.stringify(data).includes('스트리밍 취소')){
      res.writeHead(200,{'Content-Type':'text/event-stream'});res.write('data: {"choices":[{"delta":{"content":"중간 응답"}}]}\n\n');streamRes=res;return;
    }
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify(!data?{data:[{id:'snc-local-test'}]}:req.url.endsWith('/responses')?{output:[{type:'message',content:[{type:'output_text',text:'응답 API 결과'}]}]}:{choices:[{message:{content:'```python\nprint("SNC")\n```'},finish_reason:'stop'}],usage:{total_tokens:12}}));
  });
  const vaultValues=new Map(),vault={persistent:false,has:ref=>vaultValues.has(ref),seal:async key=>{const ref=randomUUID();vaultValues.set(ref,key);return ref;},open:async ref=>vaultValues.get(ref)||'',clear:()=>vaultValues.clear()};
  const boot=async()=>{app=await createDashboard({testTransport:true,bank,port:0,runtime:async()=>{preflights++;},consoleOptions:{workspace:work,vault}});base='http://127.0.0.1:'+(await app.listen()).port;snapshot=await(await fetch(base+'/api/snapshot')).json();revision=consoleRevision(snapshot.organization.revision,snapshot.workflowRevision);};
  const stop=async()=>{app.server.closeAllConnections();await new Promise((resolve,reject)=>app.server.close(e=>e?reject(e):resolve()));app=null;};
  const post=async(action,data={},status=200,headers={})=>{const response=await fetch(base+'/api/console/'+action,{method:'POST',headers:{Origin:base,'X-SNC-Token':snapshot.token,'Content-Type':'application/json',...headers},body:JSON.stringify(data)});const value=await response.json();assert.equal(response.status,status,JSON.stringify(value));return value;};
  const wait=async(id,turnId)=>{for(let i=0;i<100;i++){const s=await post('session',{id});const t=s.turns.find(t=>t.id===turnId);if(t&&t.status!=='RUNNING')return t;await delay(30);}throw new Error('No terminal console result');};
  try{
    await new Promise(resolve=>provider.listen(0,'127.0.0.1',resolve));await boot();
    const taskState=()=>readFile(path.join(bank,'runtime/state.json')).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
    const stateBefore=await taskState();
    await post('profile',{},403,{'X-SNC-Token':'wrong'});await post('profile',{},403,{Origin:'https://other.invalid'});
    assert.equal((await fetch(base+'/console-view.mjs')).headers.get('content-type'),'text/javascript; charset=utf-8');
    const settings={baseUrl:'http://127.0.0.1:'+provider.address().port+'/v1',model:'snc-local-test',wire_api:'chat',timeoutSeconds:5,maxOutputTokens:64,temperature:null,maxRequestsPerMinute:60,maxAttempts:1,retryDelaySeconds:1,quality:'standard',apiKey:'synthetic-snc-console-key-98765',clearKey:false};
    const saved=await post('save-profile',settings);assert(saved.keyConfigured);assert(!JSON.stringify(saved).includes(settings.apiKey));
    assert.equal((await post('test-provider')).status,'CONNECTED');
    // Agent work without a chosen target asks which 업무·직원·프로젝트 its request belongs to (no model call, nothing saved).
    assert.deepEqual(await post('route',{prompt:'지난 분기 매출 데이터 분석해서 시사점 정리해줘'}),{target:{type:'business',id:'snc-analysis',name:'분석 업무'},selectedBy:'AUTOMATIC',routedBy:'RULES'});
    assert.equal(routeQuestions.length,0);
    // A line the rules cannot settle is put to the model with the catalog; its answer is checked against the catalog.
    routeReply='{"type":"business","id":"snc-erp"}';
    assert.deepEqual(await post('route',{prompt:'FB60 처리하다 막혔는데 좀 봐줄래'}),{target:{type:'business',id:'snc-erp',name:'ERP 업무'},selectedBy:'AUTOMATIC',routedBy:'MODEL'});
    assert.equal(routeQuestions.length,1);
    assert.match(routeQuestions[0].messages[1].content,/snc-staff-analysis/u);
    // Asked with thinking off, so a reasoning model answers in about a second.
    assert.deepEqual(routeQuestions[0].chat_template_kwargs,{enable_thinking:false});
    routeReply='{"type":"business","id":"snc-made-up"}';
    assert.equal((await post('route',{prompt:'FB60 처리하다 막혔는데 좀 봐줄래'})).routedBy,'RULES');
    routeReply='{"type":null,"id":null}';
    // An answer sent with the line (the Client asked its own model) is used without asking here.
    assert.deepEqual(await post('route',{prompt:'FB60 처리하다 막혔는데 좀 봐줄래',answer:'```json\n{"why":"T-code","type":"business","id":"snc-erp"}\n```'}),{target:{type:'business',id:'snc-erp',name:'ERP 업무'},selectedBy:'AUTOMATIC',routedBy:'MODEL'});
    // A colleague the line does not name is not taken from an answer.
    assert.equal((await post('route',{prompt:'FB60 처리하다 막혔는데 좀 봐줄래',answer:'{"type":"employee","id":"snc-staff-erp"}'})).routedBy,'RULES');
    assert.equal(routeQuestions.length,2);
    assert.deepEqual((await post('route',{prompt:'하은님 이탈 고객 분석 부탁드려요'})).target,{type:'employee',id:'snc-staff-analysis',name:'하은'});
    assert.deepEqual(await post('route',{prompt:'점심 뭐 먹을까?'}),{target:null,selectedBy:null,routedBy:'RULES'});
    // rulesOnly (the app's command prompt): the rules' choice at once, never the model — a test request is the 테스트
    // 업무, a line the rules cannot settle has none (the model picked wrong 업무 there), and sure says how certain.
    const asked=routeQuestions.length;
    assert.deepEqual(await post('route',{prompt:'로그인 E2E 테스트 해줘',rulesOnly:true}),{target:{type:'business',id:'snc-testing',name:'테스트 업무'},selectedBy:'AUTOMATIC',routedBy:'RULES',sure:true});
    assert.equal((await post('route',{prompt:'test 진행해줘',rulesOnly:true})).target?.id,'snc-testing');
    // A transaction code alone (FB60) is ERP; a line with no subject goes without a 업무.
    assert.deepEqual(await post('route',{prompt:'FB60 처리하다 막혔는데 좀 봐줄래',rulesOnly:true}),{target:{type:'business',id:'snc-erp',name:'ERP 업무'},selectedBy:'AUTOMATIC',routedBy:'RULES',sure:false});
    assert.deepEqual(await post('route',{prompt:'이거 좀 손봐줘',rulesOnly:true}),{target:null,selectedBy:null,routedBy:'RULES',sure:false});
    assert.equal(routeQuestions.length,asked,'no model was asked');
    await post('route',{prompt:'테스트',rulesOnly:'yes'},400);
    await post('route',{prompt:''},400);
    const selected=await post('create-session',{title:'SNC 개발 대화',folder:work,target:{type:'employee',id:'snc-staff-development'},expectedRevision:revision});
    const turnId=randomUUID();const input={sessionId:selected.id,turnId,prompt:'현재 책임과 인계 기준을 설명해줘'.padEnd(6500,'가'),files:['자료.md'],skills:['snc-code-review'],expectedRevision:revision};
    await post('send',input);let result=await wait(selected.id,turnId);assert.equal(result.status,'COMPLETED');assert.equal(result.route.target.id,'snc-staff-development');assert.equal(result.route.execution,'HANDOFF_ONLY');
    const body=requests.at(-1).data;assert(JSON.stringify(body).includes('검토할 자료'));assert(JSON.stringify(body).includes('snc-code-review'));assert.equal(requests.at(-1).auth,'Bearer '+settings.apiKey);
    assert(result.route.assignments.every(a=>a.instruction&&a.expectedOutput&&a.acceptance));
    assert.equal(result.contextEvidence.transport,'HTTP_RESPONSE');assert.equal(result.contextEvidence.httpStatus,200);
    assert.equal(result.contextEvidence.payloadSha256,createHash('sha256').update(JSON.stringify(body)).digest('hex'));
    assert.equal(result.contextEvidence.files[0].sha256,createHash('sha256').update('# 검토할 자료').digest('hex'));
    assert.equal(result.contextEvidence.selectedSkills[0].id,'snc-code-review');
    assert(result.contextEvidence.pipelineSkills.some(s=>s.id==='snc-interpret-intent'));
    for(const pipeline of result.contextEvidence.pipelines)assert.deepEqual(pipeline.stages.map(s=>s.id),snapshot.workflows.find(w=>w.id===pipeline.id).resolvedStages.map(s=>s.id));
    assert.equal(result.contextEvidence.stageExecution,'NOT_STARTED');
    const count=requests.length;await post('send',input);assert.equal(requests.length,count);await post('send',{...input,prompt:'원문 변경'},409);
    await post('send',{...input,turnId:randomUUID(),expectedRevision:'stale'},409);
    await post('send',{...input,turnId:randomUUID(),files:['../자료.md']},400);
    await post('send',{...input,turnId:randomUUID(),files:['.env']},400);
    await post('save-output',{sessionId:selected.id,turnId,name:'결과.py',codeOnly:true});assert.equal(await readFile(path.join(work,'결과.py'),'utf8'),'print("SNC")\n');
    await post('save-output',{sessionId:selected.id,turnId,name:'결과.py',codeOnly:true},409);
    const next=randomUUID();await post('send',{...input,turnId:next,prompt:'선택한 작업 폴더의 소스를 분석해줘',files:[],skills:[]});result=await wait(selected.id,next);
    assert.equal(result.status,'COMPLETED');assert(result.source_files.includes('src/main.js'));assert(!result.source_files.includes('.env'));assert(result.route.analysis.mapVersions.graft);
    const maps=JSON.parse(await readFile(path.join(bank,'knowledge-maps/state.json'),'utf8'));assert(maps.sources.graft);assert(maps.sources.graphify);
    await post('favorite-session',{id:selected.id,favorite:true});await post('edit-session',{id:selected.id,title:'수정한 세션',archived:false,folder:work});
    const fileTurn=randomUUID();const preview=await post('send',{...input,turnId:fileTurn,prompt:'파일 추가 새파일.txt: SNC 파일 작업',files:[],skills:[]});assert.equal(preview.fileAction.kind,'create');await assert.rejects(access(path.join(work,'새파일.txt')));
    const applied=await post('apply-file',{sessionId:selected.id,turnId:fileTurn});assert.equal(applied.turns.at(-1).status,'COMPLETED');assert.equal(await readFile(path.join(work,'새파일.txt'),'utf8'),'SNC 파일 작업');assert.equal(requests.length,count+1);
    const change=randomUUID();await post('send',{...input,turnId:change,prompt:'파일 변경 새파일.txt: 바꿀 내용',files:[],skills:[]});await writeFile(path.join(work,'새파일.txt'),'외부 변경');
    const stale=await post('apply-file',{sessionId:selected.id,turnId:change});assert.equal(stale.turns.at(-1).status,'FAILED');assert.equal(await readFile(path.join(work,'새파일.txt'),'utf8'),'외부 변경');
    const replaceId=randomUUID();await post('send',{...input,turnId:replaceId,prompt:'파일 변경 새파일.txt: 정상 변경',files:[],skills:[]});
    assert.equal((await post('apply-file',{sessionId:selected.id,turnId:replaceId})).turns.at(-1).status,'COMPLETED');assert.equal(await readFile(path.join(work,'새파일.txt'),'utf8'),'정상 변경');
    const removeId=randomUUID();await post('send',{...input,turnId:removeId,prompt:'파일 삭제 새파일.txt',files:[],skills:[]});
    assert.equal((await post('apply-file',{sessionId:selected.id,turnId:removeId})).turns.at(-1).status,'COMPLETED');await assert.rejects(access(path.join(work,'새파일.txt')));assert.equal(requests.length,count+1);
    const cancelId=randomUUID();await post('send',{...input,turnId:cancelId,prompt:'스트리밍 취소',files:[],skills:[]});
    for(let i=0;i<100&&!streamRes;i++)await delay(20);assert(streamRes);
    // While this session's request runs, the same session refuses another, and a different session works.
    await post('send',{...input,turnId:randomUUID(),prompt:'같은 세션 두 번째',files:[],skills:[]},409);
    const parallel=await post('create-session',{title:'동시 작업',folder:work,expectedRevision:revision});
    const parallelTurn=randomUUID();await post('send',{...input,sessionId:parallel.id,turnId:parallelTurn,prompt:'다른 세션 요청',files:[],skills:[]});
    assert.equal((await wait(parallel.id,parallelTurn)).status,'COMPLETED');
    const progress=await post('turn-progress',{sessionId:selected.id,turnId:cancelId});assert.equal(progress.status,'RUNNING');await post('cancel',{sessionId:selected.id,turnId:cancelId});assert(['CANCELLED','INCOMPLETE'].includes((await wait(selected.id,cancelId)).status));streamRes.end();
    await post('save-profile',{...settings,wire_api:'responses',apiKey:''});const responseId=randomUUID();await post('send',{...input,turnId:responseId,prompt:'응답 API 검증',files:[],skills:[]});assert.equal((await wait(selected.id,responseId)).output,'응답 API 결과');
    assert.equal(requests.at(-1).url,'/v1/responses');
    const engineering=await post('create-session',{title:'SNC 방법론 대화',folder:work,expectedRevision:revision});
    // A planning request reads the pipeline skill sources; a short question is a quick answer without them.
    for (const [prompt,targetId,gates,quick] of [
      ['SNC 방법론으로 개발을 진행할 계획을 정리해줘','snc-methodology',['G1','G3','G6'],false],
      ['snc-methodology-proof 단계의 인계 내용을 확인해줘','snc-methodology-proof',['G6'],true],
      ['프로젝트 SNC 방법론 · 개발 과제: 담당자별 인계를 정리해줘','snc-project-methodology',['G1','G3','G6'],true],
    ]) {
      const methodTurn=randomUUID();
      await post('send',{sessionId:engineering.id,turnId:methodTurn,prompt,files:[],skills:[],expectedRevision:revision});
      const methodResult=await wait(engineering.id,methodTurn);
      assert.equal(methodResult.status,'COMPLETED');
      assert.equal(methodResult.route.target.id,targetId);
      assert.deepEqual(methodResult.route.pipelines.flatMap(p=>p.stages.flatMap(stage=>stage.gate?[stage.gate.code]:[])),gates);
      assert.equal(methodResult.contextEvidence.pipelineSkills.some(skill=>skill.id==='snc-engineering-proof'),!quick);
      assert.equal(methodResult.contextEvidence.stageExecution,'NOT_STARTED');
    }
    await stop();await boot();const restored=await post('session',{id:selected.id});assert.equal(restored.title,'수정한 세션');assert(restored.favorite);assert.equal(restored.turns.length,8);
    assert((await post('sessions')).sessions.some(s=>s.id===selected.id));
    const exported=await readFile(path.join(bank,'runtime/records/console',selected.id+'.md'),'utf8');assert(exported.includes('응답 API 결과'));assert(!exported.includes(settings.apiKey));
    assert(!(await readFile(path.join(bank,'runtime/console/console.sqlite'))).includes(Buffer.from(settings.apiKey)));
    assert.deepEqual(await taskState(),stateBefore);assert(preflights>=10);
    await post('delete-session',{id:selected.id});await post('session',{id:selected.id},404);await assert.rejects(access(path.join(bank,'runtime/records/console',selected.id+'.md')));
  }finally{streamRes?.end();if(app)await stop();await new Promise(resolve=>{provider.closeAllConnections();provider.close(resolve);});await rm(temp,{recursive:true,force:true});}
});
