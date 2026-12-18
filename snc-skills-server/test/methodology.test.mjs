import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {atomicJson, changeTask, newTask} from '../scripts/model.mjs';
import {methodologyOrganization, methodologyProjectId, organizationDefaults} from '../scripts/organization-defaults.mjs';
import {createOrganizationStore} from '../scripts/organization-store.mjs';
import {createDashboard} from '../scripts/server.mjs';
import {composeWorkflow} from '../scripts/workflows.mjs';
import {targetPlan, workHandoff} from '../src/organization-model.mjs';

const workflows = JSON.parse(await readFile(new URL('../config/workflows.json', import.meta.url))).workflows;
const fields = {title:'정산 흐름 개선',objective:'기존 규칙을 유지하며 조회를 개선',scope:'격리된 조회 기능',acceptance:'정상·권한 거부 경로 확인'};
const designHash = 'a'.repeat(64);
const approvals = {
  G1:{requirements:'spec.md#REQ-1',scopeReview:'scope-check.md',approver:'책임자',approval:'G1 승인'},
  G3:{design:'design.md',featureList:'feature_list.json',scopeReview:'spec-check.md',designSha256:designHash,approver:'책임자',approval:'G3 승인'},
  G6:{traceability:'trace.md',revision:'tree-7af038c',results:'coverage.xml',testSha256:'c'.repeat(64),coverageSha256:'d'.repeat(64),pendingAcceptance:'0',openDesignDefects:'0',designSha256:designHash,implementer:'개발자 A',
    verifier:'검증자 B',openCriticalHigh:'0',approver:'책임자',approval:'G6 승인'},
};
const approve = (code, overrides={}) => Object.fromEntries(Object.entries({...approvals[code],...overrides}).map(([key,value])=>['gate-'+key,value]));
const change = (task, stage, extra={}) => ({revision:task.revision,stageId:stage.id,status:'done',evidence:'격리 검증 · '+stage.name,...approve(stage.gate?.code),...extra});

test('방법론 프로젝트에서는 담당자의 다른 업무로 관문을 우회할 수 없고 전각 구분자 뒤 원문을 보존한다',()=>{
  const organization=organizationDefaults();
  const employee=organization.employees.find(item=>item.id==='snc-staff-methodology-spec');
  employee.stages[0].tasks.push({id:'code',workflowId:'snc-code'});
  const snapshot={...organization,workflows};
  const request='요구 내용을 확인：예외 조건은 별도 기록';
  const input={prompt:'프로젝트 '+methodologyProjectId+'：  '+request};
  const prepared=targetPlan(snapshot,input);
  assert.equal(prepared.request,request);
  assert.deepEqual(prepared.assignments[0].workflowCandidates,['snc-methodology-spec']);
  assert.deepEqual(targetPlan(snapshot,{kind:'employee',targetId:employee.id,request}).assignments.map(a=>a.workflowId),['snc-methodology-spec','snc-code']);
  const legacy={id:'request-id',...structuredClone(prepared)};
  legacy.workflowDefinitions.push(workflows.find(item=>item.id==='snc-code'));
  legacy.assignments[0].workflowCandidates.push('snc-code');
  assert.throws(()=>workHandoff(legacy,'snc-code',undefined,'spec/spec'),/지정된 방법론 업무/);
  employee.stages[0].tasks.shift();
  assert.throws(()=>targetPlan(snapshot,input),/담당 직원에게/);
});

test('별도 하위 업무로 조합한 G3와 G6도 같은 업무의 승인 설계 해시를 대조한다',()=>{
  const root={id:'snc-composed-methodology',name:'설계와 검증',requiredWorkflowId:'snc-common',pipelines:[],stages:[{
    id:'validation',name:'설계와 검증',skills:[],tasks:[
      {id:'design',workflowId:'snc-methodology-design'},{id:'proof',workflowId:'snc-methodology-proof'},
    ],
  }]};
  let task=newTask(fields,composeWorkflow([...workflows,root],root.id));
  for(const stage of task.stages){
    if(stage.gate?.code==='G6')assert.throws(()=>changeTask(task,change(task,stage,approve('G6',{designSha256:'b'.repeat(64)}))),/G3에서 승인/);
    task=changeTask(task,change(task,stage));
  }
  assert.deepEqual(task.stages.find(stage=>stage.gate?.code==='G6').gateEvidence.values,approvals.G6);
});
test('개발 전체 업무는 G1·G3·G6을 순서대로 거치며 승인값과 중단 이력을 별도로 보존할 수 있다',()=>{
  const flow = composeWorkflow(workflows,'snc-methodology');
  assert.deepEqual(flow.stages.flatMap(stage=>stage.gate?[stage.gate.code]:[]),['G1','G3','G6']);
  const original = newTask(fields,flow);
  let task = original;
  for (const stage of original.stages) {
    if (stage.gate?.code==='G1') {
      assert.throws(()=>changeTask(task,change(task,stage,approve('G1',{requirements:''}))),/요구사항/);
      assert.throws(()=>changeTask(task,change(task,stage,approve('G1',{approval:'승인'}))),/G1 승인/);
    }
    if (stage.gate?.code==='G3') {
      assert.throws(()=>changeTask(task,change(task,stage,approve('G3',{designSha256:'123'}))),/64자리/);
    }
    if (stage.gate?.code==='G6') {
      assert.throws(()=>changeTask(task,change(task,stage,approve('G6',{designSha256:'b'.repeat(64)}))),/G3에서 승인/);
      assert.throws(()=>changeTask(task,change(task,stage,approve('G6',{implementer:'Dev A',verifier:'ｄｅｖａ'}))),/서로 달라/);
      assert.throws(()=>changeTask(task,change(task,stage,approve('G6',{openCriticalHigh:'1'}))),/Critical/);
      assert.throws(()=>changeTask(task,change(task,stage,approve('G6',{pendingAcceptance:'1'}))),/수용 조건 건수/);
    }
    task = changeTask(task,change(task,stage));
  }
  const proof = task.stages.find(stage=>stage.gate?.code==='G6');
  const design = task.stages.find(stage=>stage.gate?.code==='G3');
  assert.throws(()=>changeTask(task,change(task,design,approve('G3',{designSha256:'b'.repeat(64)}))),/다음 단계에서/);
  assert.equal(original.stages.find(stage=>stage.gate?.code==='G6').gateEvidence,undefined);
  assert.deepEqual(proof.gateEvidence.values,approvals.G6);
  assert(Number.isFinite(Date.parse(proof.gateEvidence.recordedAt)));
  assert.throws(()=>changeTask(task,change(task,proof,{status:'blocked'})),/뒤 단계를/);
  for (const stage of task.stages.slice(task.stages.indexOf(proof)+1).reverse()) task=changeTask(task,change(task,stage,{status:'ready'}));
  assert.equal(changeTask(task,change(task,proof,{status:'blocked'})).stages.find(stage=>stage.id===proof.id).gateEvidence,undefined);
});

test('기존 조직에 방법론만 추가하며 저장한 구성과 지시를 보존하고 삭제된 템플릿은 재생성하지 않는다',async()=>{
  const bank = await mkdtemp(path.join(os.tmpdir(),'snc-methodology-upgrade-'));
  try {
    const defaults = organizationDefaults();
    const method = methodologyOrganization();
    const employees = defaults.employees.filter(item=>!method.employees.some(employee=>employee.id===item.id));
    const projects = defaults.projects.filter(item=>item.id!==methodologyProjectId);
    employees[0].description = '사용자가 변경한 요구 정리 기준';
    projects[0].description = '사용자가 변경한 프로젝트 구성';
    const before = {schemaVersion:1,revision:9,employees,projects,requests:[{id:'existing-request'}],events:[{type:'project.updated',revision:9}]};
    await atomicJson(path.join(bank,'runtime/organization.json'),before);
    const options={bank,workflowStore:{get:async()=>({workflows,compiledWorkflows:workflows.map(flow=>composeWorkflow(workflows,flow.id))})}};
    const store=await createOrganizationStore(options);
    const installed=await store.get();
    // The methodology install, then the analysis employee·project check and the consolidation (nothing left to
    // change: only their markers).
    assert.equal(installed.revision,12);
    assert.deepEqual(installed.employees,[...before.employees,...method.employees]);
    assert.deepEqual(installed.projects,[...before.projects,method.project]);
    assert.deepEqual(installed.requests,before.requests);
    assert.deepEqual(installed.events.slice(0,-3),before.events);
    assert.equal(installed.events.at(-3).type,'organization.methodology.installed');
    assert.equal(installed.events.at(-2).type,'organization.analysis.installed');
    assert.equal(installed.events.at(-1).type,'organization.consolidated');
    await store.remove('project',methodologyProjectId,{revision:installed.revision});
    const restarted=await (await createOrganizationStore(options)).get();
    assert(!restarted.projects.some(item=>item.id===methodologyProjectId));
    assert.equal(restarted.revision,13);
  } finally {
    await rm(bank,{recursive:true,force:true});
  }
});

test('프로젝트 API는 지시별 연결과 단계 순서를 검사하고 G6에 같은 지시의 G3 증적을 연결한다',async()=>{
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc-methodology-api-'));
  let app;
  try {
    app=await createDashboard({testTransport:true,bank,port:0,runtime:false});
    const base='http://127.0.0.1:'+(await app.listen()).port;
    const snapshot=await (await fetch(base+'/api/snapshot')).json();
    const read=async route=>(await fetch(base+route,{headers:{'X-SNC-Token':snapshot.token,Origin:base}})).json();
    const send=(route,body,method='POST')=>fetch(base+route,{method,headers:{'Content-Type':'application/json','X-SNC-Token':snapshot.token,Origin:base},body:JSON.stringify(body)});
    const getJson=async (response,expected)=>{
      const body=await response.json();
      assert.equal(response.status,expected,JSON.stringify(body));
      return body;
    };
    const prepare = revision => send('/api/commands',{revision,workflowRevision:snapshot.workflowRevision,kind:'project',targetId:methodologyProjectId,request:'같은 지시에서 요구부터 릴리스 증적까지 연결합니다.'});
    const {prepared,revision}=await getJson(await prepare(snapshot.organization.revision),201);
    const {prepared:unrelated}=await getJson(await prepare(revision),201);
    const create=(request, assignment, exact=true)=>send('/api/tasks',{...fields,
      workflowId:assignment.workflowCandidates[0],handoffRequestId:request.id,...(exact?{handoffAssignmentId:assignment.assignmentId}:{})});
    const save=(task,stage,overrides={})=>send('/api/tasks/'+task.id,change(task,stage,overrides),'PATCH');
    async function complete(task) {
      for (const stage of task.stages.filter(item=>item.status!=='done')) {
        ({task}=await getJson(await save(task,stage),200));
      }
      return task;
    }
    const [spec,design,build,review,proof]=prepared.assignments;
    assert.deepEqual(prepared.assignments.map(item=>item.employee.id),methodologyOrganization().employees.map(item=>item.id));
    assert.equal((await create(prepared,design,false)).status,400);
    const {task:designTask}=await getJson(await create(prepared,design),201);
    assert.equal((await create(prepared,design)).status,409);
    assert.equal((await save(designTask,designTask.stages[0],{status:'in_progress'})).status,409);
    const unrelatedSpec=await getJson(await create(unrelated,unrelated.assignments[0]),201);
    await complete(unrelatedSpec.task);
    assert.equal((await save(designTask,designTask.stages[0])).status,409);
    const requirement=await complete((await getJson(await create(prepared,spec),201)).task);
    const {prompt}=await read('/api/prompt?id='+designTask.id);
    for (const value of ['G1 승인',approvals.G1.requirements,'G3 승인 입력'])assert(prompt.includes(value));
    await complete(designTask);
    assert.equal((await save(requirement,requirement.stages.at(-1),{status:'ready'})).status,409);
    for (const assignment of [build,review])await complete((await getJson(await create(prepared,assignment),201)).task);
    const stateFile=path.join(bank,'runtime/state.json');
    const previouslyCompleted=JSON.parse(await readFile(stateFile,'utf8'));
    const expired=new Set([requirement.id,designTask.id]);
    await atomicJson(stateFile,{...previouslyCompleted,tasks:previouslyCompleted.tasks.filter(item=>!expired.has(item.id)),
      events:previouslyCompleted.events.filter(event=>!expired.has(event.taskId))});
    let {task:proofTask}=await getJson(await create(prepared,proof),201);
    for (const stage of proofTask.stages.slice(0,proofTask.stages.findIndex(item=>item.gate?.code==='G6')))
      ({task:proofTask}=await getJson(await save(proofTask,stage),200));
    assert.deepEqual(proofTask.handoff.prerequisiteRecords.map(item=>item.workflowId),[
      'snc-methodology-spec','snc-methodology-design','snc-methodology-build','snc-methodology-review',
    ]);
    // Emulate the client expiring all predecessor history while this task is still active.
    const state=JSON.parse(await readFile(stateFile,'utf8'));
    await atomicJson(stateFile,{...state,tasks:[proofTask],events:state.events.filter(event=>event.taskId===proofTask.id)});
    assert.equal((await create(prepared,design)).status,409);
    const proofStage=proofTask.stages.find(item=>item.gate?.code==='G6');
    assert.equal((await save(proofTask,proofStage,approve('G6',{designSha256:'b'.repeat(64)}))).status,409);
    const finalProof=await complete(proofTask);
    const history=await read('/api/tasks/'+finalProof.id+'/history');
    const stored=history.events[0].after.stages.find(item=>item.gate?.code==='G6');
    assert.equal(stored.gateEvidence.values.designSha256,designHash);
    assert.equal(stored.gateEvidence.values.verifier,approvals.G6.verifier);
    assert.match((await read('/api/prompt?id='+finalProof.id)).prompt,/저장된 선행 근거.*독립 리뷰/u);
  } finally {
    if(app?.server.listening)await new Promise(resolve=>{app.server.closeAllConnections();app.server.close(resolve);});
    await rm(bank,{recursive:true,force:true});
  }
});

test('모든 전문 업무에 담당 직원이 있고 결함 수정·회고·ESH 인계는 기존 조직에 한 번만 보강된다',async()=>{
  const defaults=organizationDefaults();
  const owned=new Set(defaults.employees.flatMap(employee=>employee.stages.flatMap(stage=>stage.tasks.map(task=>task.workflowId))));
  const specialist=workflows.filter(flow=>flow.id!=='snc-common'&&!flow.required&&!flow.lifecycle&&flow.domain!=='common');
  // The full methodology flow bundles every gate in one workflow, so it stays a direct workflow target instead of one person's duty.
  assert.deepEqual(specialist.map(flow=>flow.id).filter(id=>!owned.has(id)),['snc-methodology']);
  const esh=defaults.projects.find(project=>project.id==='snc-project-esh');
  assert.equal(esh.stages.at(-1).id,'esh-handoff');
  const planned=targetPlan({...defaults,workflows},{kind:'employee',targetId:'snc-staff-methodology-build',request:'회귀 결함을 수정합니다.'});
  assert.deepEqual(planned.assignments.map(item=>item.workflowId),['snc-methodology-build','snc-methodology-bugfix']);

  const bank=await mkdtemp(path.join(os.tmpdir(),'snc-support-upgrade-'));
  try{
    const legacy=structuredClone(defaults);
    for(const employee of legacy.employees)employee.stages=employee.stages.filter(stage=>!['bugfix','retro'].includes(stage.id));
    for(const project of legacy.projects)project.stages=project.stages.filter(stage=>stage.id!=='esh-handoff');
    legacy.employees.find(item=>item.id==='snc-staff-esh').description='사용자가 변경한 ESH 기준';
    const before={schemaVersion:1,revision:4,...legacy,requests:[{id:'kept-request'}],events:[{type:'project.updated',revision:4}]};
    await atomicJson(path.join(bank,'runtime/organization.json'),before);
    const options={bank,workflowStore:{get:async()=>({workflows,revision:1,compiledWorkflows:workflows.map(flow=>composeWorkflow(workflows,flow.id))})}};
    const store=await createOrganizationStore(options);
    const upgraded=await store.get();
    assert.equal(upgraded.revision,7);
    const assigned=upgraded.events.find(event=>event.type==='organization.assignments.upgraded');
    assert.deepEqual(assigned.employees,['snc-staff-methodology-build','snc-staff-methodology-proof']);
    assert.deepEqual(assigned.projects,['snc-project-esh']);
    assert.equal(upgraded.events.at(-2).type,'organization.analysis.installed');
    assert.equal(upgraded.events.at(-1).type,'organization.consolidated');
    assert.deepEqual(upgraded.requests,before.requests);
    assert.equal(upgraded.employees.find(item=>item.id==='snc-staff-esh').description,'사용자가 변경한 ESH 기준');
    assert.deepEqual(upgraded.employees,defaults.employees.map(item=>item.id==='snc-staff-esh'?{...item,description:'사용자가 변경한 ESH 기준'}:item));
    assert.deepEqual(upgraded.projects,defaults.projects);

    // A user who removes the added assignment keeps that choice across restarts.
    const build=structuredClone(upgraded.employees.find(item=>item.id==='snc-staff-methodology-build'));
    build.stages=build.stages.filter(stage=>stage.id!=='bugfix');
    const edited=await store.save('employee',{revision:upgraded.revision,employee:build});
    const removed=await store.remove('project','snc-project-esh',{revision:edited.revision});
    const restarted=await (await createOrganizationStore(options)).get();
    assert.equal(restarted.revision,removed.revision);
    assert(!restarted.employees.find(item=>item.id==='snc-staff-methodology-build').stages.some(stage=>stage.id==='bugfix'));
    assert(!restarted.projects.some(item=>item.id==='snc-project-esh'));
  }finally{
    await rm(bank,{recursive:true,force:true});
  }
});

test('지시 준비가 256건 쌓여도 새 지시를 막지 않고 가장 오래된 기록부터 정리한다',async()=>{
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc-request-window-'));
  try{
    const defaults=organizationDefaults(workflows);
    const requests=Array.from({length:256},(unused,index)=>({id:'old-'+index}));
    await atomicJson(path.join(bank,'runtime/organization.json'),{schemaVersion:1,revision:9,...defaults,requests,
      events:[{type:'organization.defaults.installed',revision:1,upgrades:['organization-assignments-2026-12']}]});
    const options={bank,workflowStore:{get:async()=>({workflows,revision:1,compiledWorkflows:workflows.map(flow=>composeWorkflow(workflows,flow.id))})}};
    const store=await createOrganizationStore(options);
    const current=await store.get();
    const {prepared,revision}=await store.command({revision:current.revision,workflowRevision:1,kind:'employee',targetId:'snc-staff-methodology-build',request:'회귀 결함을 수정합니다.'});
    const after=await store.get();
    assert.equal(after.revision,revision);
    assert.equal(after.requests.length,256);
    assert.equal(after.requests[0].id,'old-1');
    assert.equal(after.requests.at(-1).id,prepared.id);
    assert.deepEqual(after.events.at(-1).pruned,['old-0']);
    await assert.rejects(store.handoff('old-0','snc-methodology-build'),error=>error.status===410||/정리/u.test(error.message));
  }finally{
    await rm(bank,{recursive:true,force:true});
  }
});
