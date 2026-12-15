import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,copyFile,rm} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {createDashboard,ROOT} from '../scripts/server.mjs';
import {consoleRevision} from '../scripts/console-operations.mjs';

test('품질 강화 모드는 실제 콘솔에서 체크리스트·초안·검토·수정을 거쳐 수정본과 점검 근거를 저장한다',{timeout:90000},async()=>{
  const temp=await mkdtemp(path.join(os.tmpdir(),'snc-console-quality-')),bank=path.join(temp,'bank'),work=path.join(temp,'work');
  await mkdir(work,{recursive:true});await mkdir(path.join(bank,'scripts'),{recursive:true});
  for(const name of ['analyze.py','bank.py','skill_source.py','knowledge_maps.py','project_map_scan.py'])
    await copyFile(path.join(ROOT,'../ai-data-bank/scripts',name),path.join(bank,'scripts',name));
  await writeFile(path.join(work,'요구.md'),'# 요구');
  const requests=[];let reviews=0;
  // A weak model: plain draft first, then fixes only what the reviewer names.
  const provider=http.createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const data=chunks.length?JSON.parse(Buffer.concat(chunks)):null;
    res.setHeader('Content-Type','application/json');
    if(!data){res.end(JSON.stringify({data:[{id:'weak-model'}]}));return;}
    const system=data.messages[0].content,last=data.messages.at(-1).content;
    let content;
    // A line the rules cannot settle is first put to the model once to find its 업무 (not part of the quality passes).
    if(system.includes('You route one request')){res.end(JSON.stringify({choices:[{message:{content:'{"type":null,"id":null}'},finish_reason:'stop'}]}));return;}
    if(system.includes('extract a requirement checklist'))content='{"requirements":[{"id":"R1","text":"잠금 정책을 설명한다"},{"id":"R2","text":"표로 정리한다","kind":"constraint"}]}';
    else if(system.includes('strict reviewer'))content=reviews++?'{"results":[{"id":"R1","status":"met"},{"id":"R2","status":"met"}],"issues":[]}':
      '{"results":[{"id":"R1","status":"met"},{"id":"R2","status":"missing","fix":"표 형식"}],"issues":[]}';
    else if(last.includes('Findings:'))content='| 정책 | 값 |\n|---|---|\n| 잠금 | 5회 실패 |';
    else content='잠금은 5회 실패 후 적용됩니다.';
    requests.push({phase:system.includes('extract')?'requirements':system.includes('strict reviewer')?'review':last.includes('Findings:')?'revise':'draft',data});
    res.end(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}],usage:{total_tokens:5}}));
  });
  let app;
  try{
    await new Promise(resolve=>provider.listen(0,'127.0.0.1',resolve));
    app=await createDashboard({testTransport:true,bank,port:0,runtime:async()=>{},consoleOptions:{workspace:work}});
    const base='http://127.0.0.1:'+(await app.listen()).port;
    const snapshot=await(await fetch(base+'/api/snapshot')).json();
    const revision=consoleRevision(snapshot.organization.revision,snapshot.workflowRevision);
    const post=async(action,body={},status=200)=>{const response=await fetch(base+'/api/console/'+action,{method:'POST',headers:{Origin:base,'X-SNC-Token':snapshot.token,'Content-Type':'application/json'},body:JSON.stringify(body)});const value=await response.json();assert.equal(response.status,status,JSON.stringify(value));return value;};
    assert.equal((await post('profile')).quality,'enhanced');
    const settings={baseUrl:'http://127.0.0.1:'+provider.address().port+'/v1',model:'weak-model',wire_api:'chat',timeoutSeconds:5,maxOutputTokens:256,temperature:null,maxRequestsPerMinute:60,maxAttempts:1,retryDelaySeconds:1,apiKey:'',clearKey:false};
    await post('save-profile',{...settings,quality:'ultra'},400);
    assert.equal((await post('save-profile',settings)).quality,'enhanced');
    await post('save-profile',{...settings,reviewModel:'x'.repeat(161)},400);
    assert.equal((await post('save-profile',{...settings,reviewModel:' strong-model '})).reviewModel,'strong-model');
    const session=await post('create-session',{title:'품질 점검',folder:work,target:null,expectedRevision:revision});
    const turnId=randomUUID();
    await post('send',{sessionId:session.id,turnId,prompt:'로그인 잠금 정책을 표로 정리해줘',files:['요구.md'],skills:[],expectedRevision:revision});
    let turn;
    for(let i=0;i<200&&!(turn&&turn.status!=='RUNNING');i++){turn=(await post('session',{id:session.id})).turns.find(item=>item.id===turnId);await delay(25);}
    assert.equal(turn.status,'COMPLETED');
    assert.equal(turn.output,'| 정책 | 값 |\n|---|---|\n| 잠금 | 5회 실패 |');
    assert.deepEqual(requests.map(item=>item.phase),['requirements','draft','review','revise','review']);
    const draft=requests.find(item=>item.phase==='draft').data.messages[0].content;
    assert.match(draft,/You are the SNC workspace assistant/u);
    assert.match(draft,/R2\. 표로 정리한다/u);
    assert.match(JSON.stringify(requests.find(item=>item.phase==='draft').data),/# 요구/u);
    const quality=turn.contextEvidence.quality;
    assert.equal(quality.status,'PASSED');
    assert.equal(quality.calls,5);
    // The review model writes the checklist and reviews; the main model drafts and rewrites.
    assert.deepEqual(requests.map(item=>item.data.model),['strong-model','weak-model','strong-model','weak-model','strong-model']);
    assert.equal(quality.reviewModel,'strong-model');
    assert.ok(quality.checks.some(item=>item.id==='table'&&item.ok));
    assert.deepEqual(quality.rounds.map(round=>round.revision??null),['APPLIED',null]);
    assert.equal(JSON.parse(JSON.stringify(turn.usage)).total_tokens,25);
    // A simple request with nothing attached is one fast pass: no checklist, review or rewrite.
    requests.length=0;
    const quickId=randomUUID();
    await post('send',{sessionId:session.id,turnId:quickId,prompt:'요구.md에 잠금 몇 회야?',files:['요구.md'],skills:[],expectedRevision:revision});
    let quick;
    for(let i=0;i<200&&!(quick&&quick.status!=='RUNNING');i++){quick=(await post('session',{id:session.id})).turns.find(item=>item.id===quickId);await delay(25);}
    assert.equal(quick.status,'COMPLETED');
    assert.deepEqual(requests.map(item=>item.phase),['draft']);
    assert.match(requests[0].data.messages[0].content,/This is a quick request/u);
    assert.match(JSON.stringify(requests[0].data.messages.at(-1)),/# 요구/u);
    assert.equal(quick.contextEvidence.quality.mode,'standard');
    assert.equal(quick.contextEvidence.quality.speed,'QUICK');
    // "/꼼꼼히" asks for the full loop even for a short request, and the prefix is not sent to the model.
    requests.length=0;reviews=1;
    const fullId=randomUUID();
    await post('send',{sessionId:session.id,turnId:fullId,prompt:'/꼼꼼히 잠금 몇 회야?',files:[],skills:[],expectedRevision:revision});
    let full;
    for(let i=0;i<200&&!(full&&full.status!=='RUNNING');i++){full=(await post('session',{id:session.id})).turns.find(item=>item.id===fullId);await delay(25);}
    assert.equal(full.status,'COMPLETED');
    assert.equal(requests[0].phase,'requirements');
    assert.equal(full.contextEvidence.quality.speed,'FULL');
    assert.equal(requests.find(item=>item.phase==='draft').data.messages.at(-1).content,'잠금 몇 회야?');
  }finally{
    if(app){app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));}
    provider.close();
    await rm(temp,{recursive:true,force:true});
  }
});
