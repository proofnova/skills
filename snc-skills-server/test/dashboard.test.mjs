import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, cp, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDashboard } from '../scripts/server.mjs';
import { newTask, changeTask, preparePrompt } from '../scripts/model.mjs';
import { workflowFocus, taskSnapshotGraph, selectionNeighborhood } from '../src/graph-logic.mjs';
import {workflowProjection,skillInitials} from '../src/workflow-map.mjs';
import {withWorkflowGraph,composeWorkflow} from '../scripts/workflows.mjs';

const flow = { id: 'flow', domain: 'esh', stages: [{ id: 'a', name: '신청' }, { id: 'b', name: '검토' }] };
const input = { title: '허가 화면', objective: '승인 권한 검증', scope: '로컬 시스템', acceptance: '허용 역할만 승인' };
test('완료 근거·선행 단계·충돌 검사와 재개', () => {
  let task = newTask(input, flow);
  assert.throws(() => changeTask(task, { revision: 1, stageId: 'a', status: 'done' }), /완료 근거/);
  assert.throws(() => changeTask(task, { revision: 1, stageId: 'b', status: 'in_progress' }), /앞 단계/);
  task = changeTask(task, { revision: 1, stageId: 'a', status: 'done', evidence: '권한 테스트 통과' });
  assert.throws(() => changeTask(task, { revision: 1, stageId: 'a', status: 'ready' }), /다른 창/);
  task = changeTask(task, { revision: 2, stageId: 'b', status: 'in_progress' });
  assert.throws(() => changeTask(task, { revision: 3, stageId: 'a', status: 'ready' }), /뒤 단계/);
  task = changeTask(task, { revision: 3, stageId: 'b', status: 'blocked', evidence: '외부 검증 환경 없음' });
  assert.equal(task.stages[1].status, 'blocked');
});
test('API 원문 조회, 로컬 업무 지속 저장, 동시 수정과 외부 요청 거부', async () => {
  const state = await mkdtemp(path.join(os.tmpdir(), 'snc-api-'));
  const skillSource=path.join(state,'client-skills');
  await cp(new URL('../../snc-skills-client/knowledge/skills/',import.meta.url),skillSource,{recursive:true});
  let app, base;
  const boot = async () => { app = await createDashboard({testTransport:true, state, skillSource, bank:path.join(state,'bank'), port: 0,runtime:false }); const address = await app.listen(); base = `http://127.0.0.1:${address.port}`; };
  const close = () => new Promise(resolve => { app.server.closeAllConnections(); app.server.close(resolve); });
  try {
    await boot();
    let snapshot = await (await fetch(`${base}/api/snapshot`)).json();
    const catalog = JSON.parse(await readFile(new URL('../config/catalog.json', import.meta.url), 'utf8'));
    const definitions = JSON.parse(await readFile(new URL('../config/workflows.json', import.meta.url), 'utf8'));
    assert.deepEqual(snapshot.skills.map(({id}) => id).sort(), catalog.skills.map(({id}) => id).sort());
    assert.deepEqual(snapshot.workflows.map(({id}) => id).sort(), definitions.workflows.map(({id}) => id).sort());
    const send = (route, body, method = 'POST', token = snapshot.token) => fetch(base + route, { method, headers: { 'Content-Type': 'application/json', 'X-SNC-Token': token, Origin: base }, body: JSON.stringify(body) });
    const doc = await (await fetch(`${base}/api/document?kind=skill&id=snc-esh-permit`)).json();
    assert.match(doc.content, /안전작업허가/);
    assert.equal((await fetch(`${base}/api/document?kind=skill&id=../../README.md`)).status, 404);
    assert.equal((await fetch(`${base}/assets/../config/catalog.json`)).status, 404);
    assert.equal((await send('/api/tasks', {}, 'POST', 'wrong')).status, 403);
    const create = await send('/api/tasks', { ...input, workflowId: 'snc-esh' }); assert.equal(create.status, 201);
    let { task } = await create.json();
    assert.match(task.skillSnapshot[0].content,/SNC/);
    await assert.rejects(access(path.join(state,'bank/skills')), {code:'ENOENT'});
    await writeFile(path.join(skillSource,'snc-esh-process/SKILL.md'),'changed after creation');
    assert.equal((await fetch(`${base}/api/document?kind=skill&id=snc-esh-process`)).status,409);
    const historicalDoc=await(await fetch(`${base}/api/history-document?id=${task.id}&revision=1&skill=snc-esh-process`)).json();
    assert.match(historicalDoc.content,/SNC/);
    const change = { revision: task.revision, stageId: task.stages[0].id, status: 'done', evidence: '업무 절차 원문 확인' };
    const responses = await Promise.all([send(`/api/tasks/${task.id}`, change, 'PATCH'), send(`/api/tasks/${task.id}`, change, 'PATCH')]);
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
    const prompt = await (await fetch(`${base}/api/prompt?id=${task.id}`)).json(); assert.match(prompt.prompt, /snc-esh-permit/);
    await close(); await boot();
    snapshot = await (await fetch(`${base}/api/snapshot`)).json();
    assert.equal(snapshot.tasks.length, 1); assert.equal(snapshot.tasks[0].stages[0].status, 'done');
    const persisted=JSON.parse(await readFile(path.join(state, 'state.json'), 'utf8'));
    assert.equal(persisted.tasks[0].revision, 2);
    assert.equal(persisted.events.length, 2);
    assert.equal(persisted.events[0].after.stages[0].status,'ready');
    assert.equal(persisted.events[1].after.stages[0].status,'done');
    assert.equal(persisted.events[0].after.workflowSnapshot.stages[0].skills[0],'snc-interpret-intent');
    const history=await(await fetch(`${base}/api/tasks/${task.id}/history`)).json();assert.equal(history.events[0].revision,2);
  } finally { if (app) await close(); await rm(state, { recursive: true, force: true }); }
});
test('업무·스킬 스냅샷과 전체 지도 선택 범위는 현재 템플릿 변경에 영향받지 않는다',()=>{
  const template={id:'snc-esh',domain:'esh',name:'ESH 업무',stages:[{id:'permit',name:'작업허가',skills:['snc-esh-permit']}]};
  const task=newTask(input,template,[{id:'snc-esh-permit',name:'허가',sha256:'original'}]);
  template.stages[0].skills[0]='changed';template.stages[0].name='변경됨';
  assert.equal(task.workflowSnapshot.stages[0].name,'작업허가');
  assert.match(preparePrompt(task,template),/snc-esh-permit/);
  const graph=taskSnapshotGraph(task);assert.equal(graph.nodes.find(n=>n.kind==='skill').sha256,'original');
  const atlas={nodes:[],edges:[{source:'workflow:snc-esh',target:'stage:permit',relation:'has-stage'},{source:'stage:permit',target:'skill:permit',relation:'uses-skill'},{source:'workflow:other',target:'stage:other',relation:'has-stage'}]};
  const focus=workflowFocus(atlas,'snc-esh');assert(focus.includes('skill:permit'));assert(!focus.includes('stage:other'));
});
test('지식 객체 선택은 양방향 직접 연결만 강조하고 무관한 객체를 포함하지 않는다',()=>{
  const graph={nodes:['a','b','c','d','e'].map(id=>({id})),edges:[{source:'a',target:'b'},{source:'c',target:'a'},{source:'b',target:'d'},{source:'e',target:'d'},{source:'a',target:'b'}]};
  const selected=selectionNeighborhood(graph,'a');
  assert.deepEqual([...selected.related].sort(),['b','c']);
  assert.deepEqual([...selected.active].sort(),['a','b','c']);
  assert.equal(selectionNeighborhood(graph,null),null);
  assert.equal(selectionNeighborhood(graph,'missing'),null);
});

test('이니셜 지도는 공통 업무를 하나로 접고 전문 스킬과 실제 순서를 유지한다',async()=>{
  const definitions=JSON.parse(await readFile('config/workflows.json','utf8')).workflows;
  const skills=JSON.parse(await readFile('config/catalog.json','utf8')).skills,domains=JSON.parse(await readFile('config/domains.json','utf8')).domains;
  const graph=withWorkflowGraph({}, {revision:1,workflows:definitions,compiledWorkflows:definitions.map(w=>composeWorkflow(definitions,w.id))},skills,domains);
  const source={nodes:graph.nodes.filter(n=>['workflow','skill','stage'].includes(n.kind)),edges:graph.edges};
  const managed=new Set(definitions.find(w=>w.required).managedSkills.map(id=>'skill:'+id));
  const expected=source.nodes.filter(n=>n.kind==='skill'&&!managed.has(n.id)).map(n=>n.id).sort();
  for(const owner of source.nodes.filter(n=>n.kind==='workflow'&&!n.required)){
    const map=workflowProjection(source,owner.id),skills=map.nodes.filter(n=>n.source.kind==='skill');
    assert.deepEqual([...new Set(skills.map(n=>n.source.id))].sort(),expected);
    assert.equal(map.nodes.filter(n=>n.source.id==='workflow:snc-common').length,1);
    assert(!skills.some(n=>managed.has(n.source.id)));
    assert(map.nodes.every(n=>!n.obscured&&Number.isFinite(n.x)&&Number.isFinite(n.y)));
    const route=map.routes.get(owner.id),start=map.nodes.find(n=>n.key===route.start),end=map.nodes.find(n=>n.key===route.end);
    assert.equal(start.y,end.y);
    const active=skills.filter(n=>n.workflows.has(owner.id)).sort((a,b)=>a.stage-b.stage);
    assert(active.every(n=>n.y===start.y));
    assert(active.every((n,i)=>i===0||n.x>=active[i-1].x));
  }
  assert.equal(skillInitials({refId:'snc-development-implementation'}),'IM');
  assert.equal(skillInitials({refId:'snc-knowledge-recall'}),'KR');
});

test('이력 이니셜 객체는 저장한 스킬 해시와 연결을 쓰고 스킬 없는 과거 단계도 보존한다',()=>{
  const graph=taskSnapshotGraph({id:'saved',title:'기록',domain:'esh',revision:2,stages:[{id:'one',name:'허가',skills:['original-skill'],status:'done'},{id:'legacy',name:'과거 단계',skills:[],status:'ready'}],skillSnapshot:[{id:'original-skill',name:'저장한 스킬',sha256:'saved-hash'}]});
  const map=workflowProjection(graph,'task:saved');
  assert.equal(map.nodes.find(n=>n.source?.kind==='skill').source.sha256,'saved-hash');
  assert(map.nodes.some(n=>n.source?.id==='task-stage:saved:legacy'));
});

test('반복 사용한 스킬과 하위 업무는 중앙 객체 하나씩으로 합치고 실행 발생 횟수는 보존한다',()=>{
  const graph={nodes:[{id:'workflow:a',refId:'a',kind:'workflow',label:'A',mapStages:[{id:'repeat',mode:'sequential',tasks:[{pieceId:'skill:s'},{pieceId:'workflow:b'},{pieceId:'skill:s'},{pieceId:'workflow:b'}]}]},{id:'workflow:b',refId:'b',kind:'workflow',label:'B',mapStages:[{id:'b',tasks:[{pieceId:'skill:s'}]}]},{id:'skill:s',refId:'s',kind:'skill',label:'Skill'}],edges:[]};
  for(const selected of [undefined,'workflow:a','workflow:b']){
    const map=workflowProjection(graph,selected),middle=map.nodes.filter(n=>!['start','end'].includes(n.type));
    assert.equal(middle.length,2);assert.equal(new Set(middle.map(n=>n.source.id)).size,middle.length);
    assert.equal(map.nodes.filter(n=>['start','end'].includes(n.type)).length,4);
    const keys=new Set(map.nodes.map(n=>n.key));assert(map.edges.every(e=>keys.has(e.from)&&keys.has(e.to)));
    assert.equal(map.routes.get('workflow:a').occurrences.length,4);
    if(selected){const route=map.routes.get(selected),start=map.nodes.find(n=>n.key===route.start),end=map.nodes.find(n=>n.key===route.end);const active=middle.filter(n=>n.workflows.has(selected)||n.source.id===selected);assert(active.every(n=>n.y===start.y&&n.x>start.x&&n.x<end.x));}
  }
});
