// Which instructions the work agent (work-agent.mjs) carries out in the session's work folder, and how.
//   /목표 … or 목표: …      goal mode: works until an independent check agrees the goal is met
//   /에이전트 … or /agent …  one task with files, commands and tests
//   /대화 … or /chat …       a written answer only
// Without a prefix, work on the folder (implement, fix, create, delete, run, test, E2E) goes to the agent and questions
// (explain, summarize, plan, compare) to the answer. A goal is only made when the user asks for one.
const goalPrefix = /^\s*(?:\/(?:goal|목표)(?=\s|$)|목표\s*[:：])\s*/iu;
const agentPrefix = /^\s*\/(?:agent|에이전트|작업)(?=\s|$)\s*/iu;
const chatPrefix = /^\s*\/(?:chat|대화)(?=\s|$)\s*/iu;
const doing = /(구현|개발해|수정해|수정하고|고쳐|고치고|리팩(?:터|토)링|추가해|추가하고|만들어|작성해|작성하고|써\s*줘|써\s*주세요|생성해|삭제해|지워|없애|바꿔|변경해|적용해|반영해|실행해|돌려|빌드|설치해|테스트(?:를|도|가)?\s*(?:작성|실행|돌려|통과|추가|만들|해|하고)|\be2e\b|플레이라이트|playwright|버그|에러|오류|실패하는|커밋해|마이그레이션|업데이트해|업그레이드해|세팅해|셋업|구성해|자동화해)/iu;
const removingFiles = /(?:파일|폴더|\.[A-Za-z0-9]{1,10}(?=$|[\s,은는을를도이가]))[^\n]{0,80}?(?:삭제|지워|없애|제거)/u;
const asking = /(설명해|설명\s*좀|알려\s*줘|알려\s*주세요|뭐야|뭔가요|무엇인|어떻게\s*(?:하|해야|하면|되)|왜\s|요약|정리해|비교해|계획(?:을|만)?\s*(?:세워|짜)|표로|리뷰해|검토해|분석해|추천해|의견)/u;

// An instruction to do something on this PC is carried out by the agent itself (it runs the commands, changes the
// files and reports what happened) instead of being answered with a script to run: commands to run, delete, move,
// install, build, start or stop anything, and requests to list, count, find, show, create or change files, folders,
// logs, processes and the like. Questions (what, how, why, compare) and writing (reports, plans, mails, summaries)
// stay written answers.
const strongAction = /(실행해|실행시켜|돌려|삭제해|지워|없애|제거해|옮겨|이동시켜|이동해|복사해|설치해|빌드해|압축해|압축\s*풀어|백업해|커밋해|푸시해|배포해|시작해|중지해|멈춰|재시작|세\s*줘|세어\s*줘|출력해|(?<!시)켜\s*줘|(?<!시)꺼\s*줘)/u;
const weakAction = /(정리해|확인해|보여\s*줘|찾아|만들어|생성해|추가해|바꿔|변경해|수정해|고쳐|적용해|업데이트해|설정해|구성해|알려\s*줘|개수|목록|출력하)/u;
const question = /(설명해|설명\s*좀|뭐야|뭔가요|무엇인|어떻게|왜\s|비교해|추천해|의견|원칙|개념|뜻|의미|이유|종류|장단점|특징|팁|베스트\s*프랙티스|모범\s*사례|방법\s*(?:을|이|좀)?\s*(?:알려|뭐|있|가르쳐|설명)|방법\s*$|(?:예시|예제)\s*(?:를|좀)?\s*(?:보여|알려|들어)|차이(?:가|점)|\?\s*$)/u;
const writing = /(보고서|문서|메일|이메일|글을|시나리오|계획|기획|초안|요약|번역|문구|카피|아이디어|설계|체크리스트|표로|가이드|매뉴얼|설명서|회의록)/u;
const onThisPc = /(파일|폴더|디렉터리|경로|로그|프로세스|포트|패키지|의존성|브랜치|저장소|이미지|사진|스크립트|명령|디스크|용량|코드|소스|\.[A-Za-z0-9]{1,6}(?![A-Za-z0-9])|[\/\\]\w)/u;
const namesFile = /(파일|폴더|\.[A-Za-z0-9]{1,6}(?![A-Za-z0-9]))/u;
export function instructsAction(text) {
  const value = String(text ?? '');
  if (question.test(value)) return false;
  if (onThisPc.test(value) && (strongAction.test(value) || weakAction.test(value))) return !writing.test(value) || namesFile.test(value);
  return strongAction.test(value) && !writing.test(value);
}

// How big a job is, on a scale of 1 to 50, so it is run the way it needs. Ten bands of five: 1–5 a look (list, show,
// count), 6–10 one small change, 11–20 a focused change, 21–30 a feature-sized task, 31–50 several parts, a whole
// area or a rebuild, planned from success criteria and reviewed until done. The band comes from what the request asks
// for; the place inside the band from how much of it there is (length, parts, files named). "/규모 N" (or /size N)
// sets it; /단기 is 8 and /장기 is 38. The agent raises the level when the work turns out bigger.
export const maxLevel = 50;
const levelPrefix = /^\s*\/(?:규모|size|level)\s*(\d{1,3})(?=\s|$)\s*/iu;
const longPrefix = /^\s*\/(?:장기|long)(?=\s|$)\s*/iu;
const shortPrefix = /^\s*\/(?:단기|short)(?=\s|$)\s*/iu;
const reading = /(보여|알려|확인해|출력|개수|목록|읽어|열어|찾아|검색해|세어|조회|살펴)/u;
const changing = /(만들|추가|작성|구현|개발|수정|고쳐|바꿔|변경|삭제|지워|제거|옮겨|이동|설치|연동|배포|설정|리팩|마이그레이션|통과|실행해|돌려|생성|업데이트|적용|구축|정리해|짜\s*줘|넣어)/u;
const smallChange = /(오타|이름만|한\s*줄|한\s*개|하나|삭제|지워|제거|(?<!시)켜\s*줘|(?<!시)꺼\s*줘|바꿔|고쳐|실행해|돌려)/u;
const deliverables = /(구현|만들|추가|작성|개발|연동|배포|설정|마이그레이션|리팩|구축|설계|문서화|최적화|적용)/gu;
const pieces = /(기능|화면|페이지|API|모듈|컴포넌트|서비스|엔드포인트|스키마|테이블|폼|대시보드)/iu;
const building = /(구현|개발|연동|자동화|파이프라인|통합|인증|권한|결제)/u;
const rebuilding = /(마이그레이션|리팩(?:터|토)링|구축|아키텍처|처음부터|전면|대규모|재작성|재설계|전환)/u;
const wholeArea = /(전체|전부|모든|프로젝트|여러\s*(?:파일|화면|기능|모듈|페이지)|기능들|화면들|페이지들)/u;
const verifying = /(테스트|E2E|검증|통과)/iu;
export function workLevel(text) {
  const value = String(text ?? '').trim();
  const set = levelPrefix.exec(value);
  if (set) return Math.max(1, Math.min(maxLevel, Number(set[1])));
  if (longPrefix.test(value)) return 38;
  if (shortPrefix.test(value)) return 8;
  const items = (value.match(/^\s*(?:[-*•]|\d+[.)])\s+/gmu) ?? []).length;
  const parts = (value.match(/(?:그리고|및|하고\s|하고,|한\s*뒤|한\s*다음|다음에|이후|,|;|\n)/gu) ?? []).length;
  const made = new Set(value.match(deliverables) ?? []).size;
  const changes = changing.test(value), whole = wholeArea.test(value);
  // Where it starts: only looking, one small change, or a change of its own.
  const looking = !changes && reading.test(value);
  let level = looking ? 1
    : smallChange.test(value) && value.length <= 60 && made <= 1 && !whole && !rebuilding.test(value) ? 2 : 3;
  // How much more there is: length, and the most of listed items, joined parts or separate deliverables.
  level += [80, 160, 300].filter(limit => value.length > limit).length;
  level += Math.min(3, Math.max(items, Math.floor(parts / 2), made - 1));
  // What kind of work: pieces of an app, building something (unless already counted as deliverables), a rebuild,
  // a change across a whole area, and tests that must pass.
  if (pieces.test(value)) level += 1;
  if (building.test(value) && made <= 1) level += 1;
  if (rebuilding.test(value)) level += 2;
  if (whole) level += changes ? 2 : 1;
  if (verifying.test(value) && changes) level += /(E2E|브라우저|모두\s*통과|전부\s*통과)/iu.test(value) ? 2 : 1;
  const band = Math.max(1, Math.min(10, level));
  // Where in its band of five: how far into its length bracket, an odd joined part, files named, and how far the
  // score went past the top band.
  const brackets = [0, 80, 160, 300, 600], length = value.length;
  const bracket = brackets.findIndex((limit, index) => length < (brackets[index + 1] ?? Infinity));
  const into = Math.min(1, (length - brackets[bracket]) / ((brackets[bracket + 1] ?? 900) - brackets[bracket]));
  const files = new Set(value.match(/[\w.-]+\/[\w./-]*|[\w-]+\.(?:[a-z]{1,5})\b/giu) ?? []).size;
  // Several kinds of pieces (화면 and API), several kinds of change (고치고 추가) and conditions (예외, 검증) add detail.
  const kinds = new Set(value.match(new RegExp(pieces.source, 'giu')) ?? []).size;
  const verbs = new Set(value.match(new RegExp(changing.source, 'gu')) ?? []).size;
  const conditions = (value.match(/(예외|에러|오류\s*처리|검증|유효성|경계|엣지|성능|보안|접근성|반응형|다국어|로그|캐시)/gu) ?? []).length;
  const place = Math.min(1, Math.max(0, 0.35 * into + 0.15 * (parts % 2) + 0.15 * Math.min(1, Math.max(0, files - 1) / 3) +
    0.15 * Math.min(1, Math.max(0, kinds - 1) / 2) + 0.1 * Math.min(1, Math.max(0, verbs - 1) / 2) + 0.15 * Math.min(1, conditions / 2) +
    0.25 * Math.min(1, Math.max(0, level - 10) / 3) - (looking ? 0.1 : 0)));
  return (band - 1) * 5 + 1 + Math.round(place * 4);
}

// A time budget for the work: "/시간 30분" (/time 45m, 1시간 30분, 2h) before the request, or "30분 안에", "1시간 이내로",
// "2시간 내로" in it. 1 minute to 24 hours.
const amount = String.raw`(?:\d+(?:\.\d+)?\s*(?:시간|h|hours?|hrs?|분|m|mins?|minutes?)\s*)+`;
const timePrefix = new RegExp(String.raw`^\s*\/(?:시간|time|제한)\s+(${amount})(?=\s|$)\s*`, 'iu');
const timeWithin = new RegExp(String.raw`(?:^|\s)((?:\d+(?:\.\d+)?\s*(?:시간|분)\s*)+)(?:안에|이내(?:로|에)?|내(?:로|에))`, 'u');
export function minutesOf(text) {
  let minutes = 0;
  for (const [, number, unit] of String(text ?? '').matchAll(/(\d+(?:\.\d+)?)\s*(시간|h|hours?|hrs?|분|m|mins?|minutes?)/giu))
    minutes += Number(number) * (/^(?:시간|h)/iu.test(unit) ? 60 : 1);
  return minutes >= 1 ? Math.min(1440, Math.round(minutes)) : null;
}
// {minutes, text}: the budget, and the text without a /시간 prefix (a budget said in the request stays in it).
export function workBudget(text) {
  const value = String(text ?? '');
  const prefixed = timePrefix.exec(value);
  if (prefixed) return {minutes: minutesOf(prefixed[1]), text: value.slice(prefixed[0].length)};
  const said = timeWithin.exec(value);
  return {minutes: said ? minutesOf(said[1]) : null, text: value};
}
// "/예상 …": how long the work would take, without doing it.
const estimatePrefix = /^\s*\/(?:예상|estimate)(?=\s|$)\s*/iu;

/** {mode:'goal'|'task'|'estimate', goal, level, minutes?} for the work agent, {mode:'chat', text} for a written answer. */
export function workRequest(text, hasFolder = false) {
  // A time budget may come first ("/시간 30분 /목표 …") or right after the way of working ("/목표 /시간 1시간 …").
  const first = timePrefix.test(String(text ?? '')) ? workBudget(text) : {minutes: null, text};
  const request = requestOf(first.text, hasFolder);
  if (request.mode === 'chat') return request;
  const inner = first.minutes ? {minutes: first.minutes, text: request.goal} : workBudget(request.goal);
  return {...request, goal: inner.text.trim(), ...(inner.minutes ? {minutes: inner.minutes} : {})};
}
// A speed prefix (/빠르게, /꼼꼼히) may come before the others ("/빠르게 /대화 …"); the answer keeps it.
const speedPrefix = /^\s*\/(?:빠르게|빨리|quick|fast|꼼꼼히|꼼꼼하게|자세히|상세히|full)(?=\s|$)\s*/iu;
function requestOf(text, hasFolder) {
  const whole = String(text ?? '');
  const speed = speedPrefix.exec(whole)?.[0] ?? '';
  const value = whole.slice(speed.length);
  if (speed && chatPrefix.test(value)) return {mode: 'chat', text: speed.trim() + ' ' + value.replace(chatPrefix, '').trim()};
  if (goalPrefix.test(value)) return {mode: 'goal', goal: value.replace(goalPrefix, '').trim(), level: maxLevel};
  if (estimatePrefix.test(value)) {
    const goal = value.replace(estimatePrefix, '');
    return {mode: 'estimate', goal: goal.trim(), level: workLevel(workBudget(goal).text)};
  }
  // /규모 N, /장기 and /단기 always mean work for the agent, at that level.
  for (const prefix of [levelPrefix, longPrefix, shortPrefix])
    if (prefix.test(value)) return {mode: 'task', goal: value.replace(prefix, '').trim(), level: workLevel(value)};
  const task = goal => ({mode: 'task', goal, level: workLevel(goal)});
  if (agentPrefix.test(value)) return task(value.replace(agentPrefix, '').trim());
  if (chatPrefix.test(value)) return {mode: 'chat', text: value.replace(chatPrefix, '').trim()};
  if (hasFolder && doing.test(value) && !asking.test(value)) return task(value.trim());
  // Without a folder too: the agent asks for one, then does the work.
  if (instructsAction(value)) return task(value.trim());
  // Deleting files needs the work folder: without one the agent asks for it, instead of a written answer that
  // only knows the server's folder.
  if (!hasFolder && removingFiles.test(value) && !asking.test(value)) return task(value.trim());
  return {mode: 'chat', text: value};
}

const bullets = (items, limit = 8) => (Array.isArray(items) ? items : []).slice(0, limit).map(item => '- ' + String(item).slice(0, 300)).join('\n');
const stageNames = stages => (Array.isArray(stages) ? stages : []).map((stage, index) => `${index + 1}. ${stage.name ?? stage.label ?? stage.id}`).join(' → ');
function workflowBrief(workflow) {
  const lines = [`업무 「${workflow.name}」${workflow.description ? ': ' + workflow.description : ''}`];
  if (workflow.inputs?.length) lines.push('필요한 입력:\n' + bullets(workflow.inputs));
  if (workflow.stages?.length) lines.push('단계 (요청에 해당하는 것만, 이 순서로): ' + stageNames(workflow.stages));
  if (workflow.acceptance?.length) lines.push('완료 기준 (요청에 해당하는 것만):\n' + bullets(workflow.acceptance, 10));
  return lines.join('\n');
}

/** What the session's target (업무·직원·프로젝트) asks of the work: its stages, assignments and completion criteria. */
export function targetBrief(snapshot, target) {
  if (!target) return '';
  const workflows = snapshot?.workflows ?? [], employees = snapshot?.employees ?? [], projects = snapshot?.projects ?? [];
  const find = (list, id) => list.find(item => item.id === id);
  const parts = [];
  if (target.type === 'business') {
    const workflow = find(workflows, target.id);
    parts.push(workflow ? workflowBrief(workflow) : `업무 「${target.name ?? target.id}」`);
  } else if (target.type === 'employee') {
    const employee = find(employees, target.id);
    if (!employee) parts.push(`직원 「${target.name ?? target.id}」`);
    else {
      parts.push(`직원 「${employee.name}」${employee.role ? ' (' + employee.role + ')' : ''}${employee.description ? ': ' + employee.description : ''}\n이 직원의 역할과 관점으로 일하세요.`);
      const ids = [...new Set((employee.stages ?? []).flatMap(stage => (stage.tasks ?? []).map(task => task.workflowId)).filter(Boolean))];
      for (const id of ids.slice(0, 3)) { const workflow = find(workflows, id); if (workflow) parts.push(workflowBrief(workflow)); }
    }
  } else if (target.type === 'project') {
    const project = find(projects, target.id);
    if (!project) parts.push(`프로젝트 「${target.name ?? target.id}」`);
    else {
      const lines = [`프로젝트 「${project.name}」${project.role ? ' (' + project.role + ')' : ''}${project.description ? ': ' + project.description : ''}`];
      for (const [index, stage] of (project.stages ?? []).slice(0, 8).entries()) {
        lines.push(`${index + 1}단계 ${stage.name ?? ''}`);
        for (const task of (stage.tasks ?? []).slice(0, 4)) {
          const who = find(employees, task.employeeId);
          lines.push(`  - ${who ? who.name + (who.role ? '(' + who.role + ')' : '') + ': ' : ''}${task.instruction ?? ''}` +
            (task.expectedOutput ? ` → 산출물: ${task.expectedOutput}` : '') + (task.acceptance ? ` · 기준: ${task.acceptance}` : ''));
        }
      }
      parts.push(lines.join('\n'));
    }
  }
  // A 업무 lists every stage it may need; the request says which. Doing them all (a design document request that ends
  // in a new page, a server and E2E tests) multiplies the model calls, and the provider's limits answer with 429.
  parts.push('이 대상의 단계와 기준은 이번 요청이 요구하는 범위에서만 적용하세요. 요청하지 않은 산출물(예: 문서를 요청했는데 화면 구현·서버·E2E 테스트)은 만들지 말고, 요청과 관계없는 단계·도구·시스템(예: 패키지 저장소, 배포)은 건너뛰세요. 완료 보고에는 해당 기준별 충족 근거(파일·명령 결과)를 적으세요.');
  return parts.join('\n\n').slice(0, 6000);
}
