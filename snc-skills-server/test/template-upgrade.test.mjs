import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {upgradeTemplates} from '../scripts/template-upgrade.mjs';
import {composeWorkflow} from '../scripts/workflows.mjs';
import {newTask,preparePrompt} from '../scripts/model.mjs';
const defaults=JSON.parse(await readFile(new URL('../config/workflows.json',import.meta.url),'utf8'));
const catalog=JSON.parse(await readFile(new URL('../config/catalog.json',import.meta.url),'utf8')).skills;

test('모니터링 업무 추가는 기존 구성에 revision과 등록 이벤트를 한 번 남긴다',()=>{
  const previous=structuredClone(defaults);
  previous.workflows=previous.workflows.filter(w=>w.id!=='snc-monitoring');
  const upgraded=upgradeTemplates(previous,defaults);
  assert.equal(upgraded.revision,previous.revision+1);
  assert.equal(upgraded.events.at(-1).type,'workflow.template.added');
  assert.equal(upgraded.events.at(-1).after.id,'snc-monitoring');
  assert.deepEqual(upgraded.workflows.filter(w=>w.id!=='snc-monitoring'),previous.workflows);
  assert.deepEqual(upgradeTemplates(upgraded,defaults),upgraded);
});

test('업무 보강은 사용자 파이프라인·사용자 업무를 보존하고 한 번만 적용된다',()=>{
  const previous=structuredClone(defaults);previous.revision=9;previous.events=[];
  for(const w of previous.workflows){w.contentVersion=1;for(const stage of w.stages)if(!w.required){stage.skills=stage.skills.slice(0,1);delete stage.contract;}}
  previous.workflows.find(w=>w.id==='snc-development').pipelines=[{id:'erp-existing',workflowId:'snc-erp',afterStageId:'architecture'}];
  const custom={id:'snc-user-work',domain:'code',name:'사용자 업무',description:'보존',requiredWorkflowId:'snc-common',pipelines:[],stages:[{id:'custom',name:'직접 구성',skills:['snc-code-review']}]};previous.workflows.push(custom);
  const before=structuredClone(previous),after=upgradeTemplates(previous,defaults);
  assert.deepEqual(previous,before);assert.equal(after.revision,10);assert.equal(after.events.length,6);
  assert.deepEqual(after.workflows.find(w=>w.id==='snc-user-work'),custom);
  assert.deepEqual(after.workflows.find(w=>w.id==='snc-development').pipelines,before.workflows.find(w=>w.id==='snc-development').pipelines);
  assert(after.workflows.find(w=>w.id==='snc-development').stages.some(s=>s.skills.includes('snc-development-data-change')));
  assert.deepEqual(upgradeTemplates(after,defaults),after);
});
test('반복 하위 업무·수동 단계 참조를 보강하면서 기존 순서를 지킨다',()=>{
  const previous=structuredClone(defaults);previous.revision=1;previous.events=[];
  const flow=previous.workflows.find(w=>w.id==='snc-code');flow.contentVersion=1;
  flow.stages[0].tasks=[{id:'one',workflowId:'snc-erp'},{id:'two',pieceId:'snc-code-trace'}];flow.stages[0].skills=['snc-code-trace'];
  const next=upgradeTemplates(previous,defaults),updated=next.workflows.find(w=>w.id===flow.id);
  assert.deepEqual(updated.stages[0].tasks.slice(0,2),flow.stages[0].tasks);assert(updated.stages[0].skills.includes('snc-code-dependency-security'));
  assert.equal(composeWorkflow(next.workflows,flow.id).stages.filter(s=>s.phase==='common').length,7);
  const stages=composeWorkflow(next.workflows,flow.id).stages;
  stages.forEach((stage,index)=>{if(stage.contract)assert.equal(stage.contract.handoffStageId,stages[index+1]?.id||null);});
});
test('단계·스킬 계약은 생성 시 고정되며 요청문에 실제 통과 기준과 캐시 정책이 포함된다',()=>{
  const flow=composeWorkflow(defaults.workflows,'snc-development');
  const task=newTask({title:'계약 보존',objective:'입출력 검증',scope:'격리 자료',acceptance:'기준 보존'},flow,catalog);
  const baseline=structuredClone(task);flow.stages[0].contract.checks=['changed'];catalog[0].contract.checks=['changed'];
  assert.deepEqual(task,baseline);assert(task.stages.every(s=>s.contract.inputs.length&&s.contract.outputs.length&&s.contract.checks.length));
  assert(task.skillSnapshot.every(s=>s.contract));
  const prompt=preparePrompt(task);assert(prompt.includes('통과 기준:'));assert(prompt.includes('응답 TTL 3일'));assert(prompt.includes('hit 연장 없음'));assert(prompt.includes('NOT_APPLICABLE'));assert(prompt.includes('NOT_RUN')); 
});
