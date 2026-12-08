import assert from 'node:assert/strict';
import test from 'node:test';
import {workRequest} from '../web/work-command.mjs';

test('a goal is made only by the user\'s command; work on the folder goes to the agent and questions to an answer', () => {
  assert.deepEqual(workRequest('/목표 로그인 E2E 통과'), {mode: 'goal', goal: '로그인 E2E 통과'});
  assert.deepEqual(workRequest('목표: 빌드 성공'), {mode: 'goal', goal: '빌드 성공'});
  assert.deepEqual(workRequest('/에이전트 README 고쳐줘'), {mode: 'task', goal: 'README 고쳐줘'});
  assert.deepEqual(workRequest('/대화 이 코드 고쳐줘', true), {mode: 'chat', text: '이 코드 고쳐줘'});
  for (const text of ['src/app.js 버그 고쳐줘', '로그인 화면 E2E 테스트 작성하고 실행해줘', 'notes.txt 지워주고 README에 한 줄 써줘', '테스트 돌려서 실패하는 거 고쳐줘'])
    assert.equal(workRequest(text, true).mode, 'task', text);
  for (const text of ['결제 모듈 테스트 계획을 표로 정리해줘', '이 프로젝트 구조 설명해줘', 'REST와 GraphQL 비교해줘', '이번 분기 목표를 정리해줘'])
    assert.equal(workRequest(text, true).mode, 'chat', text);
  // Without a work folder it answers; nothing becomes a goal unless asked with /목표 or 목표:.
  assert.equal(workRequest('src/app.js 버그 고쳐줘', false).mode, 'chat');
  // Deleting files is folder work even before a folder is chosen: the agent asks for the folder.
  for (const text of ['a.txt, b.txt 파일 삭제해줘', 'test 폴더 안 파일들 지워줘'])
    assert.equal(workRequest(text, false).mode, 'task', text);
  assert.equal(workRequest('오래된 브랜치 삭제 방법 설명해줘', false).mode, 'chat');
  assert.notEqual(workRequest('로그인 E2E가 통과하게 해줘', true).mode, 'goal');
});

test('a target brief gives the agent the stages, assignments and completion criteria of the 업무, 직원 or 프로젝트', async () => {
  const {targetBrief} = await import('../web/work-command.mjs');
  const snapshot = {
    workflows: [{id: 'snc-test', name: '테스트 업무', description: '근거로 검증합니다.', inputs: ['요구'], acceptance: ['E2E 통과', '회귀 없음'],
      stages: [{name: '테스트 설계'}, {name: '브라우저 검증'}]}],
    employees: [{id: 'qa', name: '하늘', role: '독립 검증', description: '실패를 재현합니다.', stages: [{tasks: [{workflowId: 'snc-test'}]}]}],
    projects: [{id: 'p', name: '제품 개발', role: '협업', description: '요구부터 운영까지', stages: [{name: '독립 테스트', tasks: [
      {employeeId: 'qa', instruction: '시나리오를 실행하세요.', expectedOutput: '테스트 결과', acceptance: '실패 재현 근거'}]}]}],
  };
  const business = targetBrief(snapshot, {type: 'business', id: 'snc-test'});
  assert.match(business, /업무 「테스트 업무」: 근거로 검증합니다\./u);
  assert.match(business, /단계 \(이 순서로 수행\): 1\. 테스트 설계 → 2\. 브라우저 검증/u);
  assert.match(business, /완료 기준 \(모두 충족\):\n- E2E 통과\n- 회귀 없음/u);
  const employee = targetBrief(snapshot, {type: 'employee', id: 'qa'});
  assert.match(employee, /직원 「하늘」 \(독립 검증\): 실패를 재현합니다\./u);
  assert.match(employee, /업무 「테스트 업무」/u);
  const project = targetBrief(snapshot, {type: 'project', id: 'p'});
  assert.match(project, /1단계 독립 테스트\n  - 하늘\(독립 검증\): 시나리오를 실행하세요\. → 산출물: 테스트 결과 · 기준: 실패 재현 근거/u);
  assert.equal(targetBrief(snapshot, null), '');
});
