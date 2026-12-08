import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {createDashboard} from '../scripts/server.mjs';
import {organizationDefaults} from '../scripts/organization-defaults.mjs';
import {validateOrganization,assignmentsFor,targetPlan,organizationProjection,workHandoff} from '../src/organization-model.mjs';
import {workflowProjection} from '../src/workflow-map.mjs';
const workflows=JSON.parse(await readFile(new URL('../config/workflows.json',import.meta.url),'utf8')).workflows;
const snapshot=()=>({...organizationDefaults(),workflows});
const fingerprint=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
test('프로젝트는 직원만, 직원은 전문 업무만 배정하며 공통 코어·스킬과 잘못된 입력을 거부한다',()=>{
  const value=snapshot();validateOrganization(value,workflows);assert.equal(value.employees.length,14);assert.equal(value.projects.length,6);
  for(const workflowId of ['snc-common','snc-knowledge-wiki','missing']){
    const copy=structuredClone(value);copy.employees[0].stages[0].tasks[0].workflowId=workflowId;assert.throws(()=>validateOrganization(copy,workflows),/전문 업무/);
  }
  const bad=structuredClone(value);bad.projects[0].stages[0].tasks[0].employeeId='snc-development';assert.throws(()=>validateOrganization(bad,workflows),/직원만/);
  const extra=structuredClone(value);extra.employees[0].stages[0].tasks[0].pieceId='snc-code-debug';assert.throws(()=>validateOrganization(extra,workflows),/필드/);
  const duplicate=structuredClone(value);duplicate.projects[0].stages.push(structuredClone(duplicate.projects[0].stages[0]));assert.throws(()=>validateOrganization(duplicate,workflows),/단계 ID/);
});
test('병렬 배정 모두가 다음 단계의 선행 조건이며 순차 배정은 이전 담당에게 연결된다',()=>{
  const project=snapshot().projects[1],a=assignmentsFor(project,'employee');assert.equal(a.length,6);
  assert.deepEqual(a[0].dependsOn,[]);assert.deepEqual(a[1].dependsOn,[]);assert.deepEqual(a[2].dependsOn,[a[0].assignmentId,a[1].assignmentId]);
  assert.deepEqual(a[3].dependsOn,[a[2].assignmentId]);assert.deepEqual(a[4].dependsOn,[a[2].assignmentId]);assert.deepEqual(a[5].dependsOn,[a[3].assignmentId,a[4].assignmentId]);
  const staff=snapshot().employees.find(e=>e.id==='snc-staff-development'),s=assignmentsFor(staff,'workflow');assert.deepEqual(s[1].dependsOn,[s[0].assignmentId]);
});
test('지도는 직원/업무를 ID별 한 객체로 합치며 선택 경로는 중앙에 놓이고 소스는 보존된다',()=>{
  const s=snapshot(),before=fingerprint(s),graph=organizationProjection('project',s.projects,s.employees,s.workflows),selected='workflow:'+s.projects[1].id;
  const layout=workflowProjection(graph,selected),middle=layout.nodes.filter(n=>!['start','end'].includes(n.type));
  assert.equal(new Set(middle.map(n=>n.source.id)).size,middle.length);assert(middle.every(n=>n.source.entityKind==='employee'));
  const active=middle.filter(n=>n.workflows.has(selected));assert(active.length>1);assert.equal(new Set(active.map(n=>n.y)).size,1);
  const employeeGraph=organizationProjection('employee',s.employees,s.employees,s.workflows);assert(employeeGraph.nodes.filter(n=>n.kind==='skill').every(n=>n.entityKind==='workflow'&&n.refId!=='snc-common'));
  assert.equal(fingerprint(s),before);
});
test('대상 지정은 정확한 ID/이름과 원문을 보존하며 다른 기준·없는 대상·중복 이름을 대체하지 않는다',()=>{
  const s=snapshot(),request='경로 C:\\data\\a 파일을 유지해. $(echo bad) `문자`\n삭제하지 마.';
  for(const [kind,target] of [['project',s.projects[0]],['employee',s.employees[1]],['workflow',workflows.find(w=>w.id==='snc-development')]]){
    const result=targetPlan(s,{kind,targetId:target.id,request});assert.equal(result.request,request);assert.equal(result.execution,'NOT_STARTED');assert.equal(result.commonWorkflowId,'snc-common');assert(result.assignments.every(a=>a.workflowCandidates.every(id=>id!=='snc-common')));
  }
  assert.equal(targetPlan(s,{prompt:'프로젝트 "제품 개발·독립 검증": '+request}).request,request);
  assert.throws(()=>targetPlan(s,{kind:'employee',targetId:s.projects[0].id,request}),/찾을 수 없습니다/);
  assert.throws(()=>targetPlan(s,{kind:'employee',targetId:'도',request}),/찾을 수 없습니다/);
  s.employees[0].name=s.employees[1].name;assert.throws(()=>targetPlan(s,{kind:'employee',targetId:s.employees[0].name,request}),/같은 이름/);
});
test('프로젝트 지시의 업무 후보가 겹치면 실제로 배정된 직원을 지정한다',()=>{
  const s=snapshot(),project=s.projects[1];
  const ids=[...new Set(assignmentsFor(project,'employee').map(item=>item.employeeId))];
  const staff=ids.slice(0,2).map(id=>s.employees.find(item=>item.id===id));
  const workflowId=staff[0].stages[0].tasks[0].workflowId;
  staff[1].stages[0].tasks[0].workflowId=workflowId;
  const request={id:'request-id',...targetPlan(s,{kind:'project',targetId:project.id,request:'보존된 배정 경로를 확인하세요.'})};
  assert.throws(()=>workHandoff(request,workflowId),/담당 직원/);
  assert.throws(()=>workHandoff(request,workflowId,'unrelated-staff'),/담당 직원/);
  assert.throws(()=>workHandoff(request,'unrelated-workflow',staff[1].id),/지시 준비 기록/);
  assert.deepEqual(workHandoff(request,workflowId,staff[1].id),{requestId:request.id,
    project:{id:project.id,name:project.name},employee:{id:staff[1].id,name:staff[1].name}});
});
test('반복 배정의 선택한 단계와 인계 근거를 업무에 저장하고 정의 변경 뒤에는 다시 준비한다',async()=>{
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc-handoff-'));
  let app;
  try{
    app=await createDashboard({testTransport:true,bank,port:0,runtime:false});
    const base='http://127.0.0.1:'+(await app.listen()).port;
    const read=async route=>(await fetch(base+route)).json();
    const snapshot=await read('/api/snapshot');
    const send=(route,input,method='POST')=>fetch(base+route,{method,headers:{'Content-Type':'application/json','X-SNC-Token':snapshot.token,Origin:base},
      body:JSON.stringify(input)});
    const request='테스트 환경에서 ERP 연계 근거를 검증하세요.';
    const ready=await send('/api/commands',{revision:snapshot.organization.revision,workflowRevision:snapshot.workflowRevision,
      kind:'project',targetId:'snc-project-erp',request});
    assert.equal(ready.status,201);
    const {prepared}=await ready.json();
    const repeated=prepared.assignments.filter(item=>item.employee.id==='snc-staff-erp');
    assert.equal(repeated.length,2);
    const chosen=repeated[1];
    const fields={handoffRequestId:prepared.id,handoffAssignmentId:chosen.assignmentId,workflowId:'snc-erp',
      title:'ERP 인계 검증',objective:chosen.instruction,scope:'테스트 설정',acceptance:chosen.acceptance};
    assert.equal((await send('/api/tasks',{...fields,workflowId:'snc-testing'})).status,400);
    const saved=await send('/api/tasks',fields);
    assert.equal(saved.status,201);
    const {task,event}=await saved.json();
    assert.equal(task.handoff.request,request);
    assert.equal(task.handoff.assignment.id,chosen.assignmentId);
    assert.notEqual(task.handoff.assignment.stageName,repeated[0].stageName);
    assert.equal(task.handoff.assignment.expectedOutput,chosen.expectedOutput);
    assert.deepEqual(task.handoff.assignment.prerequisites.map(item=>item.id),chosen.dependsOn);
    assert.deepEqual(event.after.handoff,task.handoff);
    const promptUrl=base+'/api/prompt?id='+task.id;
    const {prompt}=await (await fetch(promptUrl,{headers:{'X-SNC-Token':snapshot.token,Origin:base}})).json();
    for(const text of [request,chosen.stageName,chosen.expectedOutput,chosen.acceptance,'선행 근거 확인'])assert(prompt.includes(text));
    assert.equal((await send('/api/workflows/snc-erp',{revision:snapshot.workflowRevision,pipelines:[]},'PATCH')).status,200);
    assert.equal((await send('/api/tasks',fields)).status,409);
    const refreshed=await read('/api/snapshot');
    assert.deepEqual(refreshed.tasks.find(item=>item.id===task.id).handoff,task.handoff);
  }finally{
    if(app?.server.listening)await new Promise(resolve=>{app.server.closeAllConnections();app.server.close(resolve);});
    await rm(bank,{recursive:true,force:true});
  }
});
test('실제 API는 Origin/토큰·낡은 revision·참조 삭제를 막고 재시작/삭제 뒤에도 구성 이력과 준비 원문을 보존한다',async()=>{
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc-org-'));let app,base;
  const boot=async()=>{app=await createDashboard({testTransport:true,bank,port:0,runtime:false});base='http://127.0.0.1:'+(await app.listen()).port;};
  const stop=()=>new Promise(resolve=>{app.server.closeAllConnections();app.server.close(resolve);});
  try{
    await boot();let s=await(await fetch(base+'/api/snapshot')).json();const beforeWorkflows=fingerprint(s.workflows);
    const send=(route,body,method='POST',headers={})=>fetch(base+route,{method,headers:{'Content-Type':'application/json','X-SNC-Token':s.token,Origin:base,...headers},body:JSON.stringify(body)});
    assert.equal((await send('/api/employees',{},'POST',{'X-SNC-Token':'bad'})).status,403);
    assert.equal((await send('/api/employees',{},'POST',{Origin:'https://other.test'})).status,403);
    const first=s.organization.employees[0];assert.equal((await send('/api/employees/'+first.id,{revision:s.organization.revision},'DELETE')).status,409);
    const employee=structuredClone(first);employee.id='snc-staff-custom';employee.name='SNC 검증 담당';
    const result=await send('/api/employees',{revision:s.organization.revision,employee});assert.equal(result.status,201);const created=(await result.json()).organization;
    assert.equal((await send('/api/employees',{revision:s.organization.revision,employee})).status,409);
    s=await(await fetch(base+'/api/snapshot')).json();
    const bad=structuredClone(employee);bad.stages[0].tasks[0].workflowId='snc-common';assert.equal((await send('/api/employees',{revision:s.organization.revision,employee:bad})).status,400);
    const response=await send('/api/commands',{revision:s.organization.revision,workflowRevision:s.workflowRevision,kind:'employee',targetId:employee.id,request:'현재 범위만 확인하고 기존 파일을 보존하세요.'});assert.equal(response.status,201);const {prepared}=await response.json();
    assert.equal(prepared.execution,'NOT_STARTED');assert.equal(prepared.targetSnapshot.name,employee.name);
    const flow=prepared.history.workflows.find(item=>item.id===prepared.workflowDefinitions[0].id);
    assert(flow.skills.length>0);
    assert(flow.skills.every(id=>prepared.history.pieces.some(item=>item.id===id&&item.sha256?.length===64)));
    s=await(await fetch(base+'/api/snapshot')).json();assert.equal(s.tasks.length,0);assert.equal(s.events.length,0);assert.equal(fingerprint(s.workflows),beforeWorkflows);
    const fields={handoffRequestId:prepared.id,workflowId:flow.id,title:'업무 기록',objective:'배정 확인',scope:'기존 범위',acceptance:'기록 확인'};
    assert.equal((await send('/api/tasks',{...fields,handoffEmployeeId:'wrong-staff'})).status,400);
    const saved=await send('/api/tasks',fields);assert.equal(saved.status,201);const {task,event}=await saved.json();
    assert.deepEqual(task.handoff,{requestId:prepared.id,employee:{id:employee.id,name:employee.name}});
    assert.deepEqual(event.after.handoff,task.handoff);
    assert.equal((await send('/api/employees/'+employee.id,{revision:s.organization.revision},'DELETE')).status,200);
    await stop();await boot();s=await(await fetch(base+'/api/snapshot')).json();assert(!s.organization.employees.some(e=>e.id===employee.id));assert.equal(s.organization.requests[0].targetSnapshot.name,employee.name);assert.equal(s.organization.events.filter(e=>e.entityId===employee.id).length,2);assert.equal(s.organization.projects.length,6);
    assert.deepEqual(s.tasks.find(item=>item.id===task.id).handoff,task.handoff);
    // An intentionally empty configuration stays empty after restart.
    const p=path.join(bank,'runtime/organization.json'),empty=JSON.parse(await readFile(p,'utf8'));empty.employees=[];empty.projects=[];await writeFile(p,JSON.stringify(empty));await stop();await boot();s=await(await fetch(base+'/api/snapshot')).json();assert.equal(s.organization.employees.length,0);assert.equal(s.organization.projects.length,0);
  }finally{if(app?.server.listening)await stop();await rm(bank,{recursive:true,force:true});}
});
