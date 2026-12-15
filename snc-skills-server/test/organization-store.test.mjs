import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, utimes, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {atomicJson} from '../scripts/model.mjs';
import {methodologyProjectId, organizationDefaults} from '../scripts/organization-defaults.mjs';
import {compactOrganization, createOrganizationStore, fullHistoryEvents, maxEntityEvents} from '../scripts/organization-store.mjs';
import {staleLock, stateRecord} from '../scripts/state-record.mjs';
import {composeWorkflow} from '../scripts/workflows.mjs';
import {validateOrganization} from '../src/organization-model.mjs';

const workflows = JSON.parse(await readFile(new URL('../config/workflows.json', import.meta.url))).workflows;
const workflowStore = {get:async()=>({workflows,revision:1,compiledWorkflows:workflows.map(flow=>composeWorkflow(workflows,flow.id))})};
const installed = {type:'organization.defaults.installed',revision:1,upgrades:['organization-assignments-2026-12']};

async function withStore(callback, extra={}) {
  const bank = await mkdtemp(path.join(os.tmpdir(), 'snc-org-store-'));
  try {
    await atomicJson(path.join(bank,'runtime/organization.json'),
      {schemaVersion:1,revision:1,...organizationDefaults(workflows),requests:[],events:[installed],...extra});
    return await callback(await createOrganizationStore({bank,workflowStore}), bank);
  } finally { await rm(bank, {recursive:true,force:true}); }
}

test('지시 준비만 있었던 뒤에는 열어 둔 편집 창의 저장을 충돌로 막지 않는다', async () => {
  await withStore(async store => {
    const opened = await store.get();
    await store.command({revision:opened.revision,workflowRevision:1,kind:'employee',targetId:'snc-staff-development',request:'로그인 오류를 고칩니다.'});
    const employee = structuredClone(opened.employees.find(item => item.id==='snc-staff-development'));
    employee.description = '개발과 자체 검사를 맡습니다.';
    const saved = await store.save('employee', {revision:opened.revision,employee});
    assert.equal(saved.employees.find(item => item.id===employee.id).description, employee.description);
    // A real configuration change since the editor opened is still a conflict.
    await assert.rejects(store.save('employee', {revision:opened.revision,employee}), error => error.status===409);
  });
});

test('지시를 준비한 뒤 담당 직원이 삭제되면 그 지시로 업무를 넘기지 않는다', async () => {
  await withStore(async store => {
    const value = await store.get();
    const {prepared,revision} = await store.command({revision:value.revision,workflowRevision:1,kind:'employee',targetId:'snc-staff-esh',request:'통제 절차를 점검합니다.'});
    const current = await store.get();
    const project = current.projects.find(item => item.id==='snc-project-esh');
    await store.remove('project', project.id, {revision});
    await store.remove('employee', 'snc-staff-esh', {revision:(await store.get()).revision});
    await assert.rejects(store.handoff(prepared.id, 'snc-esh'), error => error.status===409 && /삭제/u.test(error.message));
  });
});

test('방법론 프로젝트 단계 담당에게 해당 방법론 업무가 없으면 저장 단계에서 거부한다', () => {
  const value = organizationDefaults(workflows);
  validateOrganization(value, workflows);
  const owner = value.projects.find(item => item.id===methodologyProjectId).stages.find(stage => stage.id==='design').tasks[0].employeeId;
  const broken = structuredClone(value);
  broken.employees.find(item => item.id===owner).stages[0].tasks[0].workflowId = 'snc-code';
  assert.throws(() => validateOrganization(broken, workflows), /설계 확정.*snc-methodology-design/u);
});

test('조직 기록은 오래된 이력 스냅샷을 덜어 내되 시작 보강 기록과 최근 이력은 보존한다', () => {
  const entityEvents = Array.from({length:maxEntityEvents+50}, (unused, index) =>
    ({id:'e'+index,type:'employee.updated',revision:index+2,entityId:'x',before:{},after:{},history:{employees:[]}}));
  const value = {events:[installed,...entityEvents], requests:Array.from({length:100}, (unused, index) => ({id:'r'+index,history:{}}))};
  compactOrganization(value);
  assert.equal(value.events[0], installed);
  assert.equal(value.events.length, maxEntityEvents+1);
  assert.equal(value.events[1].id, 'e50');
  assert.equal(value.events.filter(event => event.history).length, fullHistoryEvents);
  assert.ok(value.events.at(-1).history && value.events.at(-1).before);
  assert.equal(value.requests.filter(request => request.history).length, 64);
  assert.ok(value.requests.at(-1).history);
});

test('비정상 종료로 남은 잠금은 소유 프로세스가 없으면 넘겨받고, 살아 있는 소유자의 잠금은 지킨다', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'snc-lock-'));
  try {
    const file = path.join(folder, 'organization.json'), lockFile = path.join(folder, 'organization.lock');
    const record = await stateRecord(file, lockFile, '저장 중', undefined, 'organization');
    await writeFile(lockFile, JSON.stringify({pid:2**30,host:os.hostname(),at:Date.now()}));
    assert.equal(await staleLock(lockFile), true);
    const release = await record.lock();
    assert.equal(JSON.parse(await readFile(lockFile, 'utf8')).pid, process.pid);
    await assert.rejects(record.lock(), error => error.status===409);
    await release();
    // A lock without an owner record is only taken over once it is old.
    await writeFile(lockFile, '');
    await assert.rejects(record.lock(), error => error.status===409);
    const old = new Date(Date.now()-11*60*1000);
    await utimes(lockFile, old, old);
    await (await record.lock())();
  } finally { await rm(folder, {recursive:true,force:true}); }
});

test('12월 배정 보강이 검증에 실패하면 기록을 남기지 않고 저장한 구성을 그대로 둔다', async () => {
  const defaults = organizationDefaults(workflows);
  // The methodology build owner no longer holds its phase workflow, so the saved data fails validation.
  defaults.employees.find(item => item.id==='snc-staff-methodology-build').stages = [{id:'phase-1',name:'담당 업무',mode:'sequential',tasks:[{id:'w',workflowId:'snc-code'}]}];
  await withStore(async (store, bank) => {
    const value = await store.get();
    assert.equal(value.revision, 1);
    assert.equal(value.events.some(event => event.type==='organization.assignments.upgraded'), false);
    assert.ok(JSON.parse(await readFile(path.join(bank,'runtime/organization.json'),'utf8')));
  }, {...defaults, events:[{type:'organization.defaults.installed',revision:1}]});
});

test('Client가 events를 뺀 사본으로 보낸 조직은 시작 업그레이드로 revision을 올리지 않는다', async () => {
  const bank = await mkdtemp(path.join(os.tmpdir(), 'snc-org-partial-'));
  try {
    // A console request carries the organization without its events; upgrading it would change the revision
    // the Client checks its instruction against (REVISION_CONFLICT).
    const partial = {organization:{schemaVersion:1,revision:1,...organizationDefaults(workflows),requests:[],events:[]}};
    assert.equal((await (await createOrganizationStore({bank,workflowStore,records:partial})).get()).revision, 1);
    // A complete record that has never been upgraded still is.
    const complete = {organization:{schemaVersion:1,revision:1,...organizationDefaults(workflows),requests:[],
      events:[{type:'organization.defaults.installed',revision:1}]}};
    // (the December assignments, the analysis employee·project and the consolidation)
    assert.equal((await (await createOrganizationStore({bank,workflowStore,records:complete})).get()).revision, 4);
  } finally { await rm(bank, {recursive:true,force:true}); }
});

test('an organization from before the analysis work gets its employee and project once; a deletion stays deleted', async () => {
  const {analysisEmployeeId, analysisProjectId} = await import('../scripts/organization-defaults.mjs');
  const bank = await mkdtemp(path.join(os.tmpdir(), 'snc-org-analysis-'));
  try {
    const defaults = organizationDefaults(workflows);
    const legacy = {schemaVersion:1,revision:7,requests:[],employees:defaults.employees.filter(item => item.id !== analysisEmployeeId),
      projects:defaults.projects.filter(item => item.id !== analysisProjectId),
      events:[{type:'organization.defaults.installed',revision:1,upgrades:['organization-assignments-2026-12']}]};
    await atomicJson(path.join(bank,'runtime/organization.json'), legacy);
    const store = await createOrganizationStore({bank,workflowStore});
    const upgraded = await store.get();
    assert.equal(upgraded.revision, 9);
    assert.equal(upgraded.employees.find(item => item.id === analysisEmployeeId).name, '하은');
    assert.deepEqual(upgraded.projects.find(item => item.id === analysisProjectId).stages.map(stage => stage.name), ['질문 합의·자료 분석','독립 검토','결론·권고 인계']);
    assert.deepEqual(upgraded.events.at(-2).projects, [analysisProjectId]);
    const removed = await store.remove('project', analysisProjectId, {revision: upgraded.revision});
    const restarted = await (await createOrganizationStore({bank,workflowStore})).get();
    assert.equal(restarted.revision, removed.revision);
    assert(!restarted.projects.some(item => item.id === analysisProjectId));
  } finally { await rm(bank, {recursive:true,force:true}); }
});

test('통합 업그레이드: 그대로인 기본 직원·프로젝트는 새 기본으로, 서윤·지후 배정은 이어받는 직원으로 한 번만 옮기고 사용자가 바꾼 것은 둔다', async () => {
  const before = JSON.parse(await readFile(new URL('./fixtures/organization-before-consolidation.json', import.meta.url)));
  const defaults = organizationDefaults(workflows);
  const task = (id, employeeId, instruction) => ({id, employeeId, instruction, expectedOutput:id+' 산출물', acceptance:id+' 기준'});
  // A project the user made with the retired roles: a planning-only phase, planning beside others, and operations.
  const custom = {id:'snc-project-mine', name:'내 프로젝트', role:'협업', description:'사용자 프로젝트', stages:[
    {id:'p1', name:'요구', mode:'sequential', tasks:[task('a','snc-staff-planning','요구를 정리하세요.')]},
    {id:'p2', name:'개발', mode:'parallel', tasks:[task('b','snc-staff-development','구현하세요.'), task('c','snc-staff-planning','화면 흐름을 정리하세요.')]},
    {id:'p3', name:'검토', mode:'parallel', tasks:[task('d','snc-staff-operations','운영 조건을 보세요.'), task('e','snc-staff-evidence','근거를 보세요.')]},
  ]};
  const changedEsh = {...structuredClone(before.projects.find(item => item.id === 'snc-project-esh')), description:'사용자가 바꾼 ESH 프로젝트'};
  const legacy = {schemaVersion:1, revision:5, requests:[],
    employees:structuredClone(before.employees),
    projects:[...before.projects.filter(item => item.id !== 'snc-project-esh').map(item => structuredClone(item)), changedEsh, custom],
    events:[{type:'organization.defaults.installed', revision:1, upgrades:['organization-assignments-2026-12','organization-analysis-2026-12']}]};
  const bank = await mkdtemp(path.join(os.tmpdir(), 'snc-org-consolidate-'));
  try {
    await atomicJson(path.join(bank,'runtime/organization.json'), legacy);
    const upgraded = await (await createOrganizationStore({bank,workflowStore})).get();
    assert.equal(upgraded.revision, 6);
    assert.deepEqual(upgraded.employees, defaults.employees);
    for (const project of defaults.projects.filter(item => item.id !== 'snc-project-esh'))
      assert.deepEqual(upgraded.projects.find(item => item.id === project.id), project, project.id);
    const esh = upgraded.projects.find(item => item.id === 'snc-project-esh');
    assert.equal(esh.description, '사용자가 바꾼 ESH 프로젝트');
    assert.deepEqual(esh.stages[0].tasks.map(item => item.employeeId), ['snc-staff-esh']);
    const mine = upgraded.projects.find(item => item.id === custom.id);
    assert.deepEqual(mine.stages.map(stage => [stage.id, stage.tasks.map(item => item.employeeId)]),
      [['p2',['snc-staff-development']],['p3',['snc-staff-evidence']]]);
    assert.equal(mine.stages[0].tasks[0].instruction, '요구를 정리하세요. 그다음 구현하세요.');
    assert.equal(mine.stages[1].tasks[0].instruction, '운영 조건을 보세요. 근거를 보세요.');
    const event = upgraded.events.at(-1);
    assert.equal(event.type, 'organization.consolidated');
    assert.deepEqual(event.removedEmployees, ['snc-staff-planning','snc-staff-operations']);
    // Once: a restart changes nothing.
    assert.equal((await (await createOrganizationStore({bank,workflowStore})).get()).revision, 6);
  } finally { await rm(bank, {recursive:true,force:true}); }

  // A retired employee the user changed stays, and so do the projects that use them.
  const bank2 = await mkdtemp(path.join(os.tmpdir(), 'snc-org-consolidate-kept-'));
  try {
    const kept = structuredClone(legacy);
    kept.employees.find(item => item.id === 'snc-staff-planning').description = '사용자가 바꾼 기획 담당';
    kept.projects = kept.projects.filter(item => item.id !== custom.id);
    await atomicJson(path.join(bank2,'runtime/organization.json'), kept);
    const upgraded = await (await createOrganizationStore({bank:bank2,workflowStore})).get();
    assert.ok(upgraded.employees.some(item => item.id === 'snc-staff-planning'));
    assert.ok(!upgraded.employees.some(item => item.id === 'snc-staff-operations'));
    assert.ok(upgraded.projects.find(item => item.id === 'snc-project-esh').stages[0].tasks.some(item => item.employeeId === 'snc-staff-planning'));
  } finally { await rm(bank2, {recursive:true,force:true}); }
});
