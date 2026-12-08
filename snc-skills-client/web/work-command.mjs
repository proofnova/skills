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

/** {mode:'goal'|'task', goal} for the work agent, {mode:'chat', text} for a written answer. */
export function workRequest(text, hasFolder = false) {
  const value = String(text ?? '');
  if (goalPrefix.test(value)) return {mode: 'goal', goal: value.replace(goalPrefix, '').trim()};
  if (agentPrefix.test(value)) return {mode: 'task', goal: value.replace(agentPrefix, '').trim()};
  if (chatPrefix.test(value)) return {mode: 'chat', text: value.replace(chatPrefix, '').trim()};
  if (hasFolder && doing.test(value) && !asking.test(value)) return {mode: 'task', goal: value.trim()};
  // Deleting files needs the work folder: without one the agent asks for it, instead of a written answer that
  // only knows the server's folder.
  if (!hasFolder && removingFiles.test(value) && !asking.test(value)) return {mode: 'task', goal: value.trim()};
  return {mode: 'chat', text: value};
}

const bullets = (items, limit = 8) => (Array.isArray(items) ? items : []).slice(0, limit).map(item => '- ' + String(item).slice(0, 300)).join('\n');
const stageNames = stages => (Array.isArray(stages) ? stages : []).map((stage, index) => `${index + 1}. ${stage.name ?? stage.label ?? stage.id}`).join(' → ');
function workflowBrief(workflow) {
  const lines = [`업무 「${workflow.name}」${workflow.description ? ': ' + workflow.description : ''}`];
  if (workflow.inputs?.length) lines.push('필요한 입력:\n' + bullets(workflow.inputs));
  if (workflow.stages?.length) lines.push('단계 (이 순서로 수행): ' + stageNames(workflow.stages));
  if (workflow.acceptance?.length) lines.push('완료 기준 (모두 충족):\n' + bullets(workflow.acceptance, 10));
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
  parts.push('이 대상의 단계 중 이번 요청에 해당하는 것만 계획(plan)에 반영하고, 요청과 관계없는 단계·도구·시스템(예: 패키지 저장소, 배포)은 건너뛰세요. 완료 보고에는 해당 기준별 충족 근거(파일·명령 결과)를 적으세요.');
  return parts.join('\n\n').slice(0, 6000);
}
