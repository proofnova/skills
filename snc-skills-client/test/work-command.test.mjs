import assert from 'node:assert/strict';
import test from 'node:test';
import {workRequest, workLevel} from '../web/work-command.mjs';

test('a goal is made only by the user\'s command; work on the folder goes to the agent and questions to an answer', () => {
  assert.deepEqual(workRequest('/목표 로그인 E2E 통과'), {mode: 'goal', goal: '로그인 E2E 통과', level: 50});
  assert.deepEqual(workRequest('목표: 빌드 성공'), {mode: 'goal', goal: '빌드 성공', level: 50});
  assert.deepEqual(workRequest('/에이전트 README 고쳐줘'), {mode: 'task', goal: 'README 고쳐줘', level: 6});
  assert.deepEqual(workRequest('/대화 이 코드 고쳐줘', true), {mode: 'chat', text: '이 코드 고쳐줘'});
  for (const text of ['src/app.js 버그 고쳐줘', '로그인 화면 E2E 테스트 작성하고 실행해줘', 'notes.txt 지워주고 README에 한 줄 써줘', '테스트 돌려서 실패하는 거 고쳐줘'])
    assert.equal(workRequest(text, true).mode, 'task', text);
  for (const text of ['결제 모듈 테스트 계획을 표로 정리해줘', '이 프로젝트 구조 설명해줘', 'REST와 GraphQL 비교해줘', '이번 분기 목표를 정리해줘'])
    assert.equal(workRequest(text, true).mode, 'chat', text);
  // An instruction to do something is carried out by the agent even before a folder is chosen (it asks for one);
  // nothing becomes a goal unless asked with /목표 or 목표:.
  assert.equal(workRequest('src/app.js 버그 고쳐줘', false).mode, 'task');
  for (const text of ['이 폴더의 txt 파일 목록과 개수를 출력하는 스크립트 줘', 'src 폴더 파일 개수 알려줘', '서버 재시작해줘', '3000번 포트 쓰는 프로세스 확인해줘',
    'node_modules 지우고 다시 설치해줘', 'README.md에 설치 방법 섹션 추가해줘', 'src 폴더 구조 보여줘'])
    assert.equal(workRequest(text, false).mode, 'task', text);
  // Questions and writing stay answers.
  // A speed prefix may come first; concept questions about code stay answers.
  assert.deepEqual(workRequest('/빠르게 /대화 코드 리뷰 원칙 알려줘', true), {mode: 'chat', text: '/빠르게 코드 리뷰 원칙 알려줘'});
  assert.deepEqual(workRequest('/꼼꼼히 /목표 테스트 통과', true), {mode: 'goal', goal: '테스트 통과', level: 50});
  for (const text of ['React hooks가 뭔지 알려줘', '이 업무 단계 알려줘', '장애 보고서 초안 써줘', '파일 정리하는 방법 알려줘', '이번 분기 목표를 정리해줘', '예시 보여줘', '코드 리뷰 원칙 세 가지 알려줘'])
    assert.equal(workRequest(text, false).mode, 'chat', text);
  // Deleting files is folder work even before a folder is chosen: the agent asks for the folder.
  for (const text of ['a.txt, b.txt 파일 삭제해줘', 'test 폴더 안 파일들 지워줘'])
    assert.equal(workRequest(text, false).mode, 'task', text);
  assert.equal(workRequest('오래된 브랜치 삭제 방법 설명해줘', false).mode, 'chat');
  assert.notEqual(workRequest('로그인 E2E가 통과하게 해줘', true).mode, 'goal');
});

test('work gets a level from 1 to 50: its band of five from what it asks, its place in the band from how much', () => {
  const expected = [
    [1, 'src 폴더 구조 보여줘'], [1, 'src 폴더 파일 개수 알려줘'], [6, '모든 파일 목록 보여줘'],
    [6, 'a.txt 삭제해줘'], [6, '오타 고쳐줘'], [6, '다크 모드 켜줘'], [7, 'README에 설치 방법 한 줄 추가해줘'], [6, 'a.txt 내용을 bye로 바꿔줘'],
    [11, '다크 모드 추가'], [12, '테스트 돌려서 실패하는 거 고쳐줘'], [12, 'README.md에 설치 방법 섹션 추가해줘'], [12, 'a.txt, b.txt, c.txt 삭제해줘'],
    [16, 'util.js에 slugify 함수 구현해줘'], [17, 'src/cancel.js 테스트 만들고 npm test 통과'], [17, '로그인 화면에 비밀번호 표시 버튼 추가해줘'],
    [21, '회원가입 API 구현해줘'], [23, 'util.js에 slugify 함수 구현하고 예외 처리와 유효성 검증도 넣어줘'],
    [32, 'src 폴더의 모든 컴포넌트를 TypeScript로 바꾸고 테스트까지 통과시켜줘'], [33, '로그인 기능을 구현하고 회원가입 화면도 만들어서 E2E 테스트까지 통과시켜줘'],
    [33, '- 로그인 화면\n- 회원가입 화면\n- 비밀번호 찾기\n각각 만들어줘'],
    [37, '계산기 모듈을 구현하고 calc.js에 더하기, 빼기, 곱하기, 나누기 함수를 만든 뒤 calc.test.js 테스트까지 작성해서 node --test로 통과시켜줘'],
    [41, '결제 모듈 전체 마이그레이션'], [43, '관리자 대시보드를 처음부터 구축하고 API 연동, 권한 설정, 배포 스크립트까지 작성해줘']];
  for (const [level, text] of expected) assert.equal(workLevel(text), level, text);
  // More of the same work scores higher inside its band; bigger requests never score lower than what they contain.
  assert.ok(workLevel('util.js에 slugify 함수 구현하고 예외 처리와 유효성 검증도 넣어줘') > workLevel('util.js에 slugify 함수 구현해줘'));
  assert.ok(workLevel('회원가입 API를 구현하고 단위 테스트와 E2E 테스트를 추가해서 모두 통과시켜줘') > workLevel('회원가입 API 구현해줘'));
  // "통과시켜줘" is not "켜줘" (turning something on).
  assert.ok(workLevel('회원가입 API를 구현하고 단위 테스트와 E2E 테스트를 추가해서 모두 통과시켜줘') >= 31);
  // /규모 N sets it (kept within 1–50); /단기 is 8 and /장기 is 38.
  assert.deepEqual(workRequest('/규모 27 README 정리', true), {mode: 'task', goal: 'README 정리', level: 27});
  assert.deepEqual(workRequest('/size50 전부 정리', true), {mode: 'task', goal: '전부 정리', level: 50});
  assert.equal(workRequest('/규모 99 정리', true).level, 50);
  assert.deepEqual(workRequest('/장기 README 정리', true), {mode: 'task', goal: 'README 정리', level: 38});
  assert.deepEqual(workRequest('/단기 결제 모듈 전체 마이그레이션', true), {mode: 'task', goal: '결제 모듈 전체 마이그레이션', level: 8});
  assert.deepEqual(workRequest('/빠르게 /long 문서 정리', true), {mode: 'task', goal: '문서 정리', level: 38});
  assert.equal(workRequest('결제 모듈 전체 마이그레이션해줘', true).level, 41);
  assert.equal(workRequest('a.txt 삭제해줘', true).level, 6);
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
  assert.match(business, /단계 \(요청에 해당하는 것만, 이 순서로\): 1\. 테스트 설계 → 2\. 브라우저 검증/u);
  assert.match(business, /완료 기준 \(요청에 해당하는 것만\):\n- E2E 통과\n- 회귀 없음/u);
  const employee = targetBrief(snapshot, {type: 'employee', id: 'qa'});
  assert.match(employee, /직원 「하늘」 \(독립 검증\): 실패를 재현합니다\./u);
  assert.match(employee, /업무 「테스트 업무」/u);
  const project = targetBrief(snapshot, {type: 'project', id: 'p'});
  assert.match(project, /1단계 독립 테스트\n  - 하늘\(독립 검증\): 시나리오를 실행하세요\. → 산출물: 테스트 결과 · 기준: 실패 재현 근거/u);
  assert.equal(targetBrief(snapshot, null), '');
});

test('absolute paths in an instruction are found and rewritten relative to the work folder', async () => {
  const {writtenPaths, relativeInstruction} = await import('../web/file-proposals.mjs');
  // An unquoted Windows path may continue past a space: longer alternatives come first.
  assert.deepEqual(writtenPaths('C:\\SNC\\test\\a.txt 삭제해줘'), [['C:\\SNC\\test\\a.txt 삭제해줘', 'C:\\SNC\\test\\a.txt']]);
  assert.deepEqual(writtenPaths('C:\\Users\\me\\바탕 화면\\app 정리'), [['C:\\Users\\me\\바탕 화면\\app 정리', 'C:\\Users\\me\\바탕 화면\\app', 'C:\\Users\\me\\바탕']]);
  assert.deepEqual(writtenPaths('"C:\\My Docs\\a.txt" 지워줘'), ['"C:\\My Docs\\a.txt"']);
  assert.deepEqual(writtenPaths('D:/proj/README.md 수정해줘'), [['D:/proj/README.md 수정해줘', 'D:/proj/README.md']]);
  assert.deepEqual(writtenPaths('\\\\srv\\share\\x.txt 읽어줘'), [['\\\\srv\\share\\x.txt 읽어줘', '\\\\srv\\share\\x.txt']]);
  assert.deepEqual(writtenPaths('https://x.com/a/b 열어줘'), []);
  assert.deepEqual(writtenPaths('src/a.js 고쳐줘'), []);
  assert.equal(relativeInstruction('C:\\work\\app에서 C:\\work\\app\\a.txt 삭제해줘',
    [{written: 'C:\\work\\app에서', rest: '에서', relative: '.'}, {written: 'C:\\work\\app\\a.txt', rest: '', relative: 'a.txt'}]),
    '작업 폴더에서 a.txt 삭제해줘');
});

test('a time budget comes from /시간 or from the request, and /예상 asks for the estimate alone', async () => {
  const {workRequest, minutesOf, workBudget} = await import('../web/work-command.mjs');
  assert.deepEqual(workRequest('/시간 30분 로그인 화면 만들어줘', true), {mode: 'task', goal: '로그인 화면 만들어줘', level: workRequest('로그인 화면 만들어줘', true).level, minutes: 30});
  assert.equal(workRequest('/시간 1시간 30분 /목표 결제 E2E 통과').minutes, 90);
  assert.deepEqual(workRequest('/목표 /time 2h 결제 E2E 통과'), {mode: 'goal', goal: '결제 E2E 통과', level: 50, minutes: 120});
  // Said in the request, it stays in it.
  assert.deepEqual([workRequest('결제 모듈을 1시간 안에 리팩터링해줘', true).minutes, workRequest('결제 모듈을 1시간 안에 리팩터링해줘', true).goal], [60, '결제 모듈을 1시간 안에 리팩터링해줘']);
  assert.equal(workRequest('/예상 결제 모듈 리팩터링').mode, 'estimate');
  assert.equal(workRequest('/예상 /시간 30분 README 고쳐줘').minutes, 30);
  assert.equal(workRequest('/에이전트 README 고쳐줘').minutes, undefined);
  assert.equal(workRequest('30분 안에 뭐가 좋을까?').mode, 'chat');
  assert.deepEqual([minutesOf('1.5시간'), minutesOf('45m'), minutesOf('0분'), minutesOf('99시간')], [90, 45, null, 1440]);
  assert.deepEqual(workBudget('그냥 해줘'), {minutes: null, text: '그냥 해줘'});
});
