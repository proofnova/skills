import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {validateWorkflows,composeWorkflow} from '../scripts/workflows.mjs';
import {createDashboard} from '../scripts/server.mjs';
const definitions=JSON.parse(await readFile(new URL('../config/workflows.json',import.meta.url),'utf8')).workflows;
const clone=()=>structuredClone(definitions);
const input={title:'파이프라인 스냅샷',objective:'하위 업무 연결 확인',scope:'격리 테스트',acceptance:'기존 이력 유지'};

test('필수 공통 코어는 원본의 7단계·22개 기본 조각·의존 관계·반복 이벤트를 유지한다',()=>{
  const core=definitions.find(w=>w.id==='snc-common');
  assert.deepEqual(core.stages.map(s=>s.id),['scope','recall','context','plan','review','repair','verify']);
  assert.deepEqual(core.stages.map(s=>s.tasks.length),[4,4,4,4,2,1,3]);
  core.stages.forEach((s,i)=>{assert.equal(s.mode,'sequential');assert.deepEqual(s.dependsOn,i?[core.stages[i-1].id]:[]);});
  assert.deepEqual(core.lifecycle,{beforeWork:['scope','recall','context','plan'],afterWork:['review','repair','verify']});
  assert.deepEqual(Object.keys(core.events),['BEFORE_MODEL_REQUEST','STATE_CHANGED','REQUIREMENTS_CHANGED','RESULT_SUBMITTED','ARTIFACT_CHANGED']);
  assert(core.reviewContract.every(c=>c.requiredReviews.join(',')==='positive,negative'));
  assert.equal(core.stages[0].tasks[3].pieceId,'snc-ui-input-routing');
  assert.equal(core.stages[0].tasks[3].supportSkills.length,5);
  assert(!definitions.some(w=>w.id==='snc-desktop'));
  assert(definitions.filter(w=>!w.required).every(w=>w.requiredWorkflowId==='snc-common'));
});

test('하위 업무를 반복·중첩 연결해도 공통 절차는 최상위에 한 번, 인스턴스는 따로 보존한다',()=>{
  const flows=clone();
  flows.find(w=>w.id==='snc-development').pipelines=[{id:'erp-one',workflowId:'snc-erp',afterStageId:'architecture'},{id:'erp-two',workflowId:'snc-erp',afterStageId:'architecture'}];
  flows.find(w=>w.id==='snc-erp').pipelines=[{id:'qa',workflowId:'snc-testing',afterStageId:'start'}];
  const result=composeWorkflow(flows,'snc-development',9);
  assert.equal(result.stages.filter(s=>s.phase==='common').length,7);
  assert.equal(result.stages.filter(s=>s.sourceWorkflowId==='snc-erp').length,10);
  assert.equal(result.stages.filter(s=>s.sourceWorkflowId==='snc-testing').length,10);
  assert.equal(new Set(result.stages.map(s=>s.id)).size,result.stages.length);
  assert.equal(result.stages[0].id,'common:scope');assert.equal(result.stages.at(-1).id,'common:verify');
  const architecture=result.stages.findIndex(s=>s.id==='architecture');
  assert.equal(result.stages[architecture+1].sourceWorkflowId,'snc-testing');
  assert.equal(result.composition.definitionRevision,9);
  assert.equal(result.composition.coreExecution,'SINGLE_OWNER_WITH_RECURRING_EVENTS');
  assert.equal(result.composition.pipelines.length,4);
});

test('같은 스킬의 순서와 다른 경로에서 이름이 겹친 하위 업무 인스턴스를 보존한다',()=>{
  const flows=clone();
  const testing=flows.find(flow=>flow.id==='snc-testing');
  testing.pipelines=[{id:'embedded',workflowId:'snc-methodology-design',afterStageId:'start'}];
  const custom={id:'snc-custom-order',name:'순서 확인',requiredWorkflowId:'snc-common',
    pipelines:[{id:'deliver',workflowId:'snc-testing',afterStageId:'start'}],
    stages:[{id:'deliver',name:'인계',skills:['snc-code-review','snc-code-review'],tasks:[
      {id:'first',pieceId:'snc-code-review'},
      {id:'embedded',workflowId:'snc-methodology-design'},
      {id:'last',pieceId:'snc-code-review'},
    ]}]};
  const result=composeWorkflow([...flows,custom],custom.id);
  const local=result.stages.filter(stage=>stage.sourceWorkflowId===custom.id);
  assert.deepEqual(local.map(stage=>stage.tasks.map(task=>task.id)),[['first'],['last']]);
  assert.deepEqual(local.map(stage=>stage.skills),[['snc-code-review'],['snc-code-review']]);
  const design=result.stages.filter(stage=>stage.sourceWorkflowId==='snc-methodology-design');
  assert.equal(design.length,2);
  assert.equal(new Set(design.map(stage=>stage.instanceId)).size,2);
  assert.equal(new Set(result.stages.map(stage=>stage.id)).size,result.stages.length);
});

test('자기·상호 순환, 없는 업무·위치, 중복 ID와 공통 코어 중복 연결을 거부한다',()=>{
  const cases=[
    [{id:'self',workflowId:'snc-development',afterStageId:'start'}],
    [{id:'missing',workflowId:'snc-desktop',afterStageId:'start'}],
    [{id:'bad-position',workflowId:'snc-erp',afterStageId:'not-a-stage'}],
    [{id:'core',workflowId:'snc-common',afterStageId:'start'}],
    [{id:'same',workflowId:'snc-erp',afterStageId:'start'},{id:'same',workflowId:'snc-testing',afterStageId:'start'}]
  ];
  for(const pipelines of cases){const flows=clone();flows.find(w=>w.id==='snc-development').pipelines=pipelines;assert.throws(()=>validateWorkflows(flows));}
  const flows=clone();flows.find(w=>w.id==='snc-development').pipelines=[{id:'child',workflowId:'snc-erp',afterStageId:'start'}];flows.find(w=>w.id==='snc-erp').pipelines=[{id:'parent',workflowId:'snc-development',afterStageId:'start'}];
  assert.throws(()=>validateWorkflows(flows),/순환/);
});

test('등록 API는 충돌·필수 코어를 보호하고 재시작 후 구성과 생성 당시 업무 이력을 유지한다',async()=>{
  const temp=await mkdtemp(path.join(tmpdir(),'snc-pipeline-'));let app,base;
  const boot=async()=>{app=await createDashboard({testTransport:true,bank:path.join(temp,'bank'),port:0,runtime:false});const a=await app.listen();base=`http://127.0.0.1:${a.port}`;};
  const close=()=>new Promise(resolve=>{app.server.closeAllConnections();app.server.close(resolve);});
  try{
    await boot();let snapshot=await(await fetch(base+'/api/snapshot')).json();
    const send=(route,body,method='PATCH')=>fetch(base+route,{method,headers:{Origin:base,'X-SNC-Token':snapshot.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const pipelines=[{id:'erp',workflowId:'snc-erp',afterStageId:'architecture'}],body={revision:snapshot.workflowRevision,pipelines};
    const responses=await Promise.all([send('/api/workflows/snc-development',body),send('/api/workflows/snc-development',body)]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
    snapshot=await(await fetch(base+'/api/snapshot')).json();
    assert.equal((await send('/api/workflows/snc-common',{revision:snapshot.workflowRevision,pipelines:[]})).status,400);
    assert.equal((await send('/api/workflows/snc-erp',{revision:snapshot.workflowRevision,pipelines:[{id:'loop',workflowId:'snc-development',afterStageId:'start'}]})).status,400);
    const created=await send('/api/tasks',{...input,workflowId:'snc-development'},'POST');assert.equal(created.status,201);
    const {task}=await created.json();assert.equal(task.stages.filter(s=>s.phase==='common').length,7);
    assert(task.skillSnapshot.find(s=>s.id==='snc-desktop-observe')?.content);
    assert.equal(task.workflowSnapshot.composition.pipelines.length,1);
    assert.equal(task.management.events.STATE_CHANGED[0],'snc-task-observer');
    assert.equal((await send('/api/workflows/snc-development',{revision:snapshot.workflowRevision,pipelines:[]})).status,200);
    await close();await boot();snapshot=await(await fetch(base+'/api/snapshot')).json();
    assert.equal(snapshot.workflows.find(w=>w.id==='snc-development').pipelines.length,0);
    assert.equal(snapshot.workflowEvents.length,2);
    assert.equal(snapshot.tasks[0].workflowSnapshot.composition.pipelines[0].workflowId,'snc-erp');
    const prompt=await(await fetch(base+'/api/prompt?id='+task.id)).json();assert.match(prompt.prompt,/ERP 업무/);
    assert.equal(snapshot.events[0].after.workflowSnapshot.composition.definitionRevision,task.workflowSnapshot.composition.definitionRevision);
  }finally{if(app)await close();await rm(temp,{recursive:true,force:true});}
});

test('새 업무에 스킬·업무를 섞어 등록하고 순서·공통 1회·변경 이력·재시작 보존을 확인한다',async()=>{
  const temp=await mkdtemp(path.join(tmpdir(),'snc-register-'));let app,base;
  const boot=async()=>{app=await createDashboard({testTransport:true,bank:path.join(temp,'bank'),port:0,runtime:false});const a=await app.listen();base=`http://127.0.0.1:${a.port}`;};
  const close=()=>new Promise(resolve=>{app.server.closeAllConnections();app.server.close(resolve);});
  try{
    await boot();let snapshot=await(await fetch(base+'/api/snapshot')).json();
    const send=(route,body,method='POST')=>fetch(base+route,{method,headers:{Origin:base,'X-SNC-Token':snapshot.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const body={revision:snapshot.workflowRevision,name:'조합 등록 업무',description:'스킬과 업무의 순서 연결',domain:'development',stages:[{name:'복합 단계',tasks:[{pieceId:'snc-code-review'},{workflowId:'snc-erp'},{pieceId:'snc-testing-browser'}]}]};
    assert.equal((await send('/api/workflows',{...body,stages:[{name:'잘못된 공통',tasks:[{pieceId:'snc-desktop-observe'}]}]})).status,400);
    assert.equal((await send('/api/workflows',{...body,stages:[{name:'공통 중복',tasks:[{workflowId:'snc-common'}]}]})).status,400);
    const response=await send('/api/workflows',body);assert.equal(response.status,201);const {workflow}=await response.json();
    snapshot=await(await fetch(base+'/api/snapshot')).json();
    const registered=snapshot.workflows.find(w=>w.id===workflow.id),business=registered.resolvedStages.filter(s=>s.phase!=='common');
    assert.equal(registered.resolvedStages.filter(s=>s.phase==='common').length,7);
    assert.equal(business[0].skills[0],'snc-code-review');assert.equal(business[1].sourceWorkflowId,'snc-erp');assert.equal(business.at(-1).skills[0],'snc-testing-browser');
    assert.equal(snapshot.workflowEvents.at(-1).type,'workflow.created');
    assert.equal((await send('/api/workflows/snc-erp',{revision:snapshot.workflowRevision,pipelines:[{id:'loop',workflowId:workflow.id,afterStageId:'start'}]},'PATCH')).status,400);
    await close();await boot();snapshot=await(await fetch(base+'/api/snapshot')).json();
    assert.equal(snapshot.workflows.find(w=>w.id===workflow.id).stages[0].tasks[1].workflowId,'snc-erp');
    assert.equal(snapshot.graph.nodes.find(n=>n.id==='workflow:'+workflow.id).mapStages[0].tasks[0].pieceId,'workflow:snc-common');
  }finally{if(app)await close();await rm(temp,{recursive:true,force:true});}
});
