import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {atomicJson} from '../scripts/model.mjs';
import {organizationDefaults} from '../scripts/organization-defaults.mjs';
import {createOrganizationStore} from '../scripts/organization-store.mjs';
import {composeWorkflow} from '../scripts/workflows.mjs';
import {routeAnswer, routeCommand, routeDecision, routeQuestion} from '../src/command-router.mjs';

const workflows = JSON.parse(await readFile(new URL('../config/workflows.json', import.meta.url))).workflows;
const {cases} = JSON.parse(await readFile(new URL('./fixtures/command-routes.json', import.meta.url)));
const snapshot = {...organizationDefaults(workflows), workflows};
// The route lines also call 서윤 and 지후 by name (default roles until 2026-12-15): an organization that kept them.
const before = JSON.parse(await readFile(new URL('./fixtures/organization-before-consolidation.json', import.meta.url)));
const kept = {...snapshot, employees: [...snapshot.employees, ...before.employees.filter(employee => !snapshot.employees.some(item => item.id === employee.id))]};

test('한 줄 지시는 이름을 부른 직원, 이름을 댄 프로젝트, 가장 맞는 업무 순으로 대상을 고르고 일반 대화는 대상 없이 둔다', () => {
  const wrong = cases.filter(([prompt, expected]) => {
    const route = routeCommand(kept, prompt);
    return (route ? route.type + ':' + route.id : null) !== expected;
  });
  assert.deepEqual(wrong, []);
});

// Everyday lines as people type them (short, English, no spaces, typos, polite, negations, two 업무 at once, chat), and
// each request stem said with many endings, openings and spacing: the 업무 found must not change with how it is said.
// The rules alone decide these (what the app uses), in well under a millisecond each.
test('일상적인 지시와 끝맺음·띄어쓰기를 바꾼 수천 가지 표현도 같은 업무로 판별하고, 판별은 1ms 안에 끝난다', async () => {
  const everyday = JSON.parse(await readFile(new URL('./fixtures/command-routes-everyday.json', import.meta.url))).cases;
  const wrong = everyday.filter(([prompt, expected]) => { const route = routeCommand(kept, prompt); return (route ? route.type + ':' + route.id : null) !== expected; });
  assert.deepEqual(wrong, []);
  const {stems, endings, openings} = JSON.parse(await readFile(new URL('./fixtures/command-route-stems.json', import.meta.url)));
  const changed = [];
  let count = 0;
  const started = performance.now();
  for (const [stem, expected] of stems) for (const opening of openings) for (const ending of endings) for (const line of [opening + stem + ending, (opening + stem + ending).replace(/\s+/gu, '')]) {
    count++;
    const route = routeCommand(kept, line);
    if ((route ? route.type + ':' + route.id : null) !== expected) changed.push([line, expected]);
  }
  assert.deepEqual(changed, []);
  assert.ok((performance.now() - started) / count < 1, 'one decision takes under a millisecond');
});

test('다른 사람 이름의 일부나 프로젝트를 가리키지 않는 “이 프로젝트”로는 대상을 바꾸지 않는다', () => {
  assert.equal(routeCommand(snapshot, '이유진 님 메일 주소 알려줘'), null);
  assert.deepEqual(routeCommand(snapshot, '이 프로젝트에서 ERP 전표 대사 확인해줘'), {type:'business', id:'snc-erp'});
  assert.deepEqual(routeCommand(snapshot, '도윤이랑 민서한테 같이 봐 달라고 해'), null);
});

test('규칙으로 확실히 정한 줄만 바로 정하고, 정하지 못한 줄은 모델에 물을 질문과 답 해석을 준다', () => {
  // Clear lines are settled by the rules alone.
  for (const prompt of ['도윤아 결제 화면 만들어줄 수 있어?', '매입전표 기표 오류 원인 분석해서 대사 결과 정리해줘', '점심 뭐 먹을까?', 'MSDS가 무슨 뜻인가요?'])
    assert.equal(routeDecision(snapshot, prompt).sure, true, prompt);
  // Unknown words, a weak score or a name used without a clear request are left to a closer reading.
  for (const prompt of ['FB60 처리하다 막혔는데 좀 봐줄래', '하은이 발표 자료 어디 있더라', '이거 좀 손봐줘'])
    assert.equal(routeDecision(snapshot, prompt).sure, false, prompt);
  const [system, user] = routeQuestion(snapshot, 'FB60 처리하다 막혔는데 좀 봐줄래');
  assert.match(system.content, /one JSON object only/u);
  const asked = JSON.parse(user.content);
  assert.equal(asked.request, 'FB60 처리하다 막혔는데 좀 봐줄래');
  assert.ok(asked.catalog.business.some(item => item.id === 'snc-erp') && asked.catalog.employee.some(item => item.name === '유진'));
  assert.ok(!asked.catalog.business.some(item => item.id === 'snc-common'));
  // The answer is read only against the catalog; anything else leaves the rules' choice (undefined).
  assert.deepEqual(routeAnswer(snapshot, '{"type":"business","id":"snc-erp"}'), {type: 'business', id: 'snc-erp'});
  assert.deepEqual(routeAnswer(snapshot, '<think>음</think>\n```json\n{"type":"employee","id":"유진"}\n```'), {type: 'employee', id: 'snc-staff-erp'});
  assert.equal(routeAnswer(snapshot, '{"type":null,"id":null}'), null);
  // A colleague the request does not name is not taken from the model.
  assert.equal(routeAnswer(snapshot, '{"type":"employee","id":"snc-staff-monitoring"}', '인시던트 타임라인 정리해줘'), undefined);
  assert.deepEqual(routeAnswer(snapshot, '{"type":"employee","id":"snc-staff-monitoring"}', '가온 씨 인시던트 타임라인 정리 좀'), {type: 'employee', id: 'snc-staff-monitoring'});
  for (const answer of ['{"type":"business","id":"snc-common"}', '{"type":"business","id":"snc-made-up"}', '{"type":"project"}', 'ERP 업무입니다', '[1]', 42])
    assert.equal(routeAnswer(snapshot, answer), undefined, String(answer));
});

test('지시 대상 확인용 조직 보기는 저장된 기록이 바뀔 때만 다시 읽고 바뀌면 즉시 반영한다', async () => {
  const bank = await mkdtemp(path.join(os.tmpdir(), 'snc-org-view-'));
  try {
    const file = path.join(bank, 'runtime/organization.json');
    await atomicJson(file, {schemaVersion:1, revision:1, ...organizationDefaults(workflows), requests:[],
      events:[{type:'organization.defaults.installed', revision:1, upgrades:['organization-assignments-2026-12']}]});
    const store = await createOrganizationStore({bank, workflowStore:{get:async()=>({workflows, revision:1, compiledWorkflows:workflows.map(flow => composeWorkflow(workflows, flow.id))})}});
    const first = await store.view();
    first.employees[0].name = '바뀐 사본';
    assert.notEqual((await store.view()).employees[0].name, '바뀐 사본');
    const employee = structuredClone(first.employees[1]);
    employee.description = '저장 후 바로 보여야 합니다.';
    await store.save('employee', {revision:first.revision, employee});
    const saved = await store.view();
    assert.equal(saved.revision, first.revision + 1);
    assert.equal(saved.employees[1].description, employee.description);
    // Another process replacing the file is seen too.
    const raw = JSON.parse(await readFile(file, 'utf8'));
    raw.revision += 5;
    await writeFile(file, JSON.stringify(raw, null, 2) + '\n');
    assert.equal((await store.view()).revision, saved.revision + 5);
  } finally { await rm(bank, {recursive:true, force:true}); }
});

test('업무 구성 보기도 저장된 업무가 바뀌면 바로 반영하고, 받은 값은 고칠 수 없다', async () => {
  const bank = await mkdtemp(path.join(os.tmpdir(), 'snc-workflow-view-'));
  try {
    const {createWorkflowStore} = await import('../scripts/workflows.mjs');
    const store = await createWorkflowStore({root:path.resolve(import.meta.dirname, '..'), bank});
    const first = await store.view();
    assert.equal(first, await store.view());
    assert.throws(() => { first.workflows[0].name = '변경'; }, TypeError);
    const file = path.join(bank, 'registry/workflows.json');
    const raw = JSON.parse(await readFile(file, 'utf8'));
    raw.revision += 1;
    await writeFile(file, JSON.stringify(raw, null, 2) + '\n');
    assert.equal((await store.view()).revision, first.revision + 1);
  } finally { await rm(bank, {recursive:true, force:true}); }
});
