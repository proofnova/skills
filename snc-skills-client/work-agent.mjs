// The work agent: the configured model works in the session's work folder the way a coding agent does. It looks
// around (list, search, read), changes files (write, edit, delete), runs commands and Playwright E2E tests, drives
// the work browser, and repeats until the task is done and verified. In goal mode it keeps going until an
// independent check agrees that the goal is met. Actions are JSON in plain text (one per answer), so it works with
// wire_api chat and responses alike, without tool-call support.
import {spawn} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {constants as fsConstants, existsSync} from 'node:fs';
import {chmod, copyFile, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, unlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {objects} from './browser-agent.mjs';
import {createMouseSwarm, swarmReport, swarmTasks} from './mouse-swarm.mjs';
import {copiedCode, copiedNote, helperIndex, isSource} from './code-reuse.mjs';
import {gentle} from './background.mjs';
import {repairPatch} from './patch-text.mjs';
import {codexCatalog, codexConfig, codexSignedIn, exploration, findCodex, mcpResponder, shownCommand, startCodexGateway} from './codex-engine.mjs';
import {compareLines} from './web/file-changes-view.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// estimate: how long the work would take, without doing it.
const modes = ['task', 'goal', 'script', 'estimate'];
// A task runs at its level (1–50): the higher, the more steps and time it may take, the more reviews it gets, and from
// 31 it is planned from success criteria and reviewed until they are met. A goal runs at 50. Each level's limits lie
// on smooth curves through these points, so every level is a little roomier than the one below. A level rises while
// the work turns out bigger than it looked (steps, changed files or time), so it is never cut short at a low limit.
export const maxLevel = 50;
const deepFrom = 31;
const curves = {
  steps: [[1, 8], [5, 12], [10, 20], [15, 30], [20, 45], [25, 60], [30, 80], [35, 120], [40, 180], [45, 240], [50, 300]],
  minutes: [[1, 4], [5, 6], [10, 10], [15, 20], [20, 30], [25, 45], [30, 60], [35, 90], [40, 150], [45, 200], [50, 240]],
  reviews: [[1, 1], [20, 1], [21, 2], [30, 2], [31, 3], [40, 4], [45, 6], [50, 8]],
  // Changed files a level expects; more raise it.
  files: [[1, 1], [5, 1], [10, 2], [15, 3], [20, 5], [25, 8], [30, 12], [35, 20], [40, 30], [45, 50], [49, 80]],
};
function onCurve(points, level) {
  const after = points.findIndex(([at]) => at >= level);
  if (after <= 0) return points[after < 0 ? points.length - 1 : 0][1];
  const [x0, y0] = points[after - 1], [x1, y1] = points[after];
  return y0 + (y1 - y0) * (level - x0) / (x1 - x0);
}
/** What a level allows: steps, minutes, reviews, expected files, folder depth shown first, and a retry factor. */
export function levelProfile(value) {
  const level = Math.max(1, Math.min(maxLevel, Math.round(Number(value) || 1)));
  return {level, steps: Math.round(onCurve(curves.steps, level)), minutes: Math.round(onCurve(curves.minutes, level)),
    reviews: Math.round(onCurve(curves.reviews, level)), files: level >= maxLevel ? Infinity : Math.max(1, Math.round(onCurve(curves.files, level))),
    context: level <= 10 ? 1 : 2, tries: level <= 10 ? 0.5 : level >= deepFrom ? 2 : 1, deep: level >= deepFrom};
}
// Older callers sent a size: short, normal or long.
const sizeLevels = {short: 8, normal: 23, long: 38};
const levelOf = (mode, level, size) => mode === 'goal' ? maxLevel : Number.isInteger(level) ? level : sizeLevels[size] ?? 23;
// From level 31 (and a goal) the work is planned from success criteria and reviewed until they are met.
const deepWork = run => run.mode === 'goal' || run.level >= deepFrom;
// The level the work has grown into. When it passes 60% of its level's steps, 80% of its time or more files than the
// level expects, it moves to the lowest level with room to spare (its steps used at most half, its time at most 60%,
// its files enough), so it rises in one clear move instead of one level per step.
export function grownLevel(run, step, now = Date.now()) {
  if (run.mode !== 'task' || run.level >= maxLevel) return run.level;
  const profile = levelProfile(run.level), elapsed = now - run.started;
  if (!(run.changes.length > profile.files || step > Math.ceil(profile.steps * 0.6) || elapsed > profile.minutes * 60000 * 0.8)) return run.level;
  let level = run.level + 1;
  for (; level < maxLevel; level++) {
    const next = levelProfile(level);
    if (run.changes.length <= next.files && step <= next.steps * 0.5 && elapsed <= next.minutes * 60000 * 0.6) break;
  }
  return level;
}
const levelName = level => level > 30 ? '장기' : level > 15 ? '중기' : '단기';
const keep = 8;
// Reads, lists and searches one answer may ask for at once.
const batchLimit = 10;
const skipDirs = new Set(['.git','node_modules','.venv','venv','__pycache__','dist','build','.next','.nuxt','coverage','target',
  '.idea','.vscode','.gradle','out','.cache','.turbo','.pytest_cache','.mypy_cache','.svelte-kit','bower_components','test-results',
  'playwright-report','site-packages','.tox','.parcel-cache','.angular']);
// Never read or changed: Git internals and secrets.
const secretPart = /^(?:\.git|\.ssh|\.aws|\.gnupg|\.kube|\.azure|\.env(?:\.(?!example$|sample$|template$)[^/]*)?|id_rsa[^/]*|id_ed25519[^/]*|credentials(?:\.json)?|secrets?(?:\.json|\.ya?ml)?)$/iu;
const labels = {plan:'계획',list:'목록',read:'읽기',search:'검색',write:'작성',edit:'수정',delete:'삭제',run:'명령 실행',
  e2e:'E2E 테스트',browser:'브라우저 작업',swarm:'멀티 커서 작업',batch:'여러 파일 확인',serve:'로컬 서버',service:'백그라운드 명령',done:'완료',ask:'질문',patch:'패치',
  connections:'연결 목록',connection:'외부 연결',knowledge:'지식 검색',document:'지식 문서'};
const aliases = {ls:'list',tree:'list',dir:'list',list_files:'list',open:'read',cat:'read',view:'read',read_file:'read',
  grep:'search',find:'search',search_files:'search',create:'write',save:'write',write_file:'write',create_file:'write',
  replace:'edit',patch:'edit',edit_file:'edit',str_replace:'edit',remove:'delete',rm:'delete',delete_file:'delete',
  shell:'run',bash:'run',exec:'run',command:'run',run_command:'run',terminal:'run',playwright:'e2e',test_e2e:'e2e',
  browse:'browser',browser_task:'browser',browser_swarm:'swarm',mouse_swarm:'swarm',multi_cursor:'swarm',multi_browser:'swarm',parallel_browser:'swarm',static_server:'serve',http_server:'serve',start_server:'serve',logs:'service',process:'service',finish:'done',complete:'done',completed:'done',final:'done',answer:'done',report:'done',
  question:'ask',ask_user:'ask',todo:'plan',update_plan:'plan',checklist:'plan',apply_patch:'patch',applypatch:'patch',multi_edit:'edit',multiedit:'edit'};

// The engineering rules both engines follow: the work agent's prompt and Codex's developer instructions.
const engineeringRules = {
  depth: '- Work at a senior expert\'s depth: ground the result in the existing code and files, and cover the subject\'s real rules, edge cases and failure cases (for a coupon: its kinds, validity period, minimum order, duplicates, rounding and compatibility with the current calculation), whether you write code, tests or documents. Documents are concrete and complete (rules, examples with numbers, open questions), not outlines of generic sections.',
  conventions: '- Follow the project\'s conventions, language, style and existing tools. Keep changes minimal and complete; no placeholders or TODOs for the requested work.',
  reuse: '- Reuse before you write: check REUSABLE CODE and search the project for a function that already does the job (formatting, validation, parsing, dates, money, errors, API calls) and import it; never copy its logic. When the same logic is needed in two or more places, including the code you are adding, put it in one shared function (next to the project\'s existing helpers, or a small new module) and make every place use it, keeping behaviour and the names and exports others rely on. No abstraction for a single use. A result that reports 중복 코드 shows code that already exists elsewhere: reuse or extract it.',
  verify: '- Verify like a careful engineer: run the project\'s tests, build, type check or lint (and E2E for UI flows); read failures, fix the cause, run again until they pass. If the project has no tests for the change, add a focused test or check it with a command.',
  tests: '- Keep the project\'s existing tests: never delete, replace or weaken them to make something pass; add new test files (E2E under e2e/) instead. When you finish, the project\'s own test command is run once more and must still pass.',
  safety: '- Never touch .git, secrets (.env, keys, credentials) or files outside the work folder; never invent credentials; no destructive commands (rm -rf, git reset --hard, force push) unless the user asked. Uncommitted changes that were in the folder before you started (USER\'S EARLIER CHANGES) are the user\'s work: leave them exactly as they are (no git checkout, restore, stash or clean) unless the task asks to change them.',
  evidence: '- Ground every conclusion in what you checked here: name the file and key or function (and the command with its exit code) it rests on. When the asked value is decided outside the folder (injected at deploy time, a secret, another service), say in the first sentence that it cannot be confirmed here, then give the default and where the real value comes from; never present a default or an example as the answer. Read a file again before answering about it when it may have changed. Judge a check by its exit code: non-zero is a failure even when the output ends with OK; report it as 실패 with the code, and a check you did not run as 미실행.',
  role: '- When CONTEXT names a 업무, 직원 or 프로젝트, work in that role and apply its stages and completion criteria only as far as the request covers them: deliver what the request asks and nothing beyond it (a request for documents gets documents, not an implementation, a server or E2E tests). Mention each criterion that applies briefly with its evidence in the done summary.',
};

const instructions = ({goal, level = 5, git, platform}) => `You are SNC Work Agent, an autonomous senior software engineer working in the user's work folder${git ? ' (a Git repository)' : ''} on ${platform}.
You finish the user's task yourself by taking actions one at a time. Each answer is exactly one JSON object (the action), starting with its "thought" for the user; you then get its result.
Long text for write/edit may follow the JSON in fenced blocks instead of JSON strings: write takes the first block as content; edit takes the first block as old and the second as new.
Actions:
{"thought":"…","action":"plan","steps":["...","..."],"done":[0]}  a short checklist of the work (and for a goal, its success criteria); update it as you go
{"thought":"…","action":"list","path":".","depth":2}
{"thought":"로그인 처리 코드와 테스트를 같이 보겠습니다.","action":"read","paths":["src/app.js","src/app.test.js"]}  several whole files in one step (up to 10)
{"thought":"…","action":"batch","actions":[{"action":"read","path":"a.js"},{"action":"search","pattern":"login"}]}  up to 10 list/read/search at once
{"thought":"…","action":"search","pattern":"regex","path":"src","glob":"*.js"}
{"thought":"…","action":"read","path":"src/app.js"}  the whole file (a long one in pages; the result says where the next page starts)
{"thought":"…","action":"write","path":"src/app.js","content":"the whole file"}
{"thought":"…","action":"edit","path":"src/app.js","old":"exact current text (unique)","new":"replacement","all":false}  returns the change as a diff (- removed, + added lines)
{"thought":"…","action":"edit","path":"src/app.js","edits":[{"old":"...","new":"..."},{"old":"...","new":"..."}]}  several changes to one file at once (all or none)
{"thought":"…","action":"patch","patch":"*** Begin Patch\n*** Update File: src/app.js\n@@ function login\n-  old line\n+  new line\n*** Add File: src/new.js\n+content\n*** Delete File: old.js\n*** End Patch"}  changes to several files at once (Codex apply_patch format; a fenced block after the JSON may hold the patch)
{"thought":"…","action":"delete","path":"old.txt"}
{"thought":"할인 계산을 고쳤으니 기존 테스트로 확인하겠습니다.","action":"run","command":"npm test","timeout":180}  shell command, already run in the work folder (no cd needed); one command at a time; reading, building and testing run at once, other commands wait for the user's approval
{"thought":"…","action":"run","command":"npm run dev","background":true}  a dev server or watcher: keeps running in the background (never use & or nohup); returns its first output and a service id
{"thought":"…","action":"service","id":1,"stop":false}  read a background command's latest output, or stop it
{"thought":"…","action":"serve","path":"."}  serve a folder of static files (HTML/JS/CSS) over http://127.0.0.1 for E2E or the browser, offline; returns the URL
{"thought":"…","action":"e2e","spec":"e2e/login.spec.js","grep":"optional test name"}  run Playwright E2E tests in the SNC work browser (Playwright is bundled; no install needed)
{"thought":"…","action":"browser","task":"what to do or check in the work browser, in Korean"}  the browser agent does it and reports
{"thought":"…","action":"swarm","tasks":[{"name":"short agent name","task":"one independent part, in Korean"}]}  2-4 browser agents at once, each in its own tab with its own cursor (independent parts only: different sites, pages or checks); reports each one's result
{"thought":"…","action":"connections"}  the user's registered API/MCP connections (설정 › 연결)
{"thought":"…","action":"connection","name":"jira","request":"what to look up or do, in Korean","args":{}}  call one (args for a manual one); a call that may change data waits for the user's approval
{"thought":"…","action":"ask","question":"..."}  only when you cannot continue without the user's decision or data
{"thought":"…","action":"done","result":"pass|fail|info","summary":"Korean Markdown report"}
Every action starts with "thought": one or two short Korean sentences to the user, shown in the chat like a colleague's progress update — what you found so far and what you will do next (it may also be written before the JSON):
{"thought":"cart.js의 할인 계산이 퍼센트를 그대로 곱하고 있습니다. 100으로 나누도록 고치고 테스트를 다시 돌리겠습니다.","action":"edit","path":"src/cart.js","old":"...","new":"..."}
Give facts you learned, not generic intentions, and do not repeat the previous one. An action without a thought leaves the user without an update.
How to work:
- Explore before changing: list, search and read the relevant files; read a file before you edit it. Each step costs a model turn, so read every file you will need in one step (paths or batch) rather than one by one, and do not read again what FILES ALREADY READ or an earlier result already shows.
- Use edit for focused changes (old must match the file exactly, including indentation), edits or patch to change several places or files in one step, write for new files or full rewrites. Prefer fewer, complete steps: batch reads, group related edits.
${engineeringRules.depth}
${engineeringRules.conventions}
${engineeringRules.reuse}
${engineeringRules.verify}
- Browser work runs only in the SNC work browser inside the app: use browser (one sequence), swarm (independent parts at once), e2e (tests) and serve (static pages). Never open the system browser (start, xdg-open, open, explorer, Start-Process) or start a browser of your own (chrome --headless, a headed run, Selenium); a project's own Playwright connects to the work browser by itself.
- E2E tests: run them with the e2e action (not npx, which may download another Playwright). Write Playwright tests that import {test, expect} from 'snc-e2e' (Playwright Test connected to the SNC work browser), for example e2e/login.spec.js, and run them with the e2e action. A project with its own Playwright setup keeps it. A static page is served with serve; tests then open it by relative path (page.goto('/index.html')), because baseURL is set to the served address (never hard-code its port); an app with a dev server is started with run background:true first. Background servers stop when your work ends.
- The network may be unavailable: prefer what is installed (node, npm scripts, the bundled Playwright) over downloading packages.
${engineeringRules.tests}
${engineeringRules.safety}
${engineeringRules.evidence}
${engineeringRules.role}
- Done summary (Korean Markdown), written like a senior engineer's chat reply, not a report: start with one **bold** sentence giving the outcome; then 2–6 short bullets — the changed files as \`path\` with what changed (and the shared functions reused or extracted), how it was verified (the command and its numbers, e.g. "npm test 8개 통과"), and anything left, not verified or found but not fixed. No title or heading, no "완료 보고서", no tables unless the user asked for one. Answers without changes give the answer directly. Use result pass when the task is done and verified, fail when it could not be done, info for answers without changes.
${goal ? '' : `This task is level ${level} of 50 (1 = a quick look, 50 = a large multi-part job). ` + [
  'A LOOK: answer from what you read or run; change nothing that was not asked; finish in as few steps as possible.',
  'A SHORT task: one clear thing. Do it directly (no plan, no exploring beyond what it needs), check it once, then done.',
  'A FOCUSED task: read only what the change needs, make it, verify it once with the relevant test or check, then done.',
  'A FOCUSED task: read only what the change needs, make it, verify it with the relevant tests, then done.',
  'A FEATURE-SIZED task: read the related code first, make a short plan, implement, and verify with tests.',
  'A FEATURE-SIZED task with several parts: keep a short work plan (plan action) and mark items done as you go; verify each part with tests.',
  'A LONG task: work through the success criteria one by one, verify each, and do not stop at a partial result. An independent reviewer checks your done against every criterion; if anything is missing you continue.',
  'A LONG task: work through the success criteria one by one, verify each, and do not stop at a partial result. An independent reviewer checks your done against every criterion; if anything is missing you continue.',
  'A VERY LARGE task: split it into milestones in your work plan; finish and verify one milestone at a time (run the tests after each); never stop at a partial result. An independent reviewer checks every success criterion; if anything is missing you continue.',
  'A VERY LARGE task: split it into milestones in your work plan; finish and verify one milestone at a time (run the tests after each); never stop at a partial result. An independent reviewer checks every success criterion; if anything is missing you continue.',
][Math.min(10, Math.max(1, Math.ceil(level / 5))) - 1] + '\n'}${goal ? `This is a GOAL. Work autonomously until every success criterion is met and verified; do not stop at a partial result or ask for confirmation of routine steps. Start with a plan whose steps are the success criteria. An independent reviewer checks your done against the goal; if it is not met you continue.` : `Finish with done as soon as the task is complete and verified, or cannot continue.`}`;

// What the model said in words before its JSON action ("파일 구조를 확인했습니다. 이제 …하겠습니다."), used as the
// step's progress line when the action itself carries no thought, the way Codex shows its commentary.
export function spokenBefore(text) {
  if (typeof text !== 'string') return '';
  const body = text.replace(/<think>[\s\S]*?<\/think>/giu, '').replace(/<think>[\s\S]*$/iu, '');
  const start = body.search(/\{\s*"|`{3}/u);
  const words = (start < 0 ? '' : body.slice(0, start)).replace(/^\s*(?:json|action)\s*:?\s*$/gimu, '').replace(/[#*>_]+/gu, '').replace(/\s+/gu, ' ').trim();
  return /[가-힣A-Za-z]{2}/u.test(words) ? words.slice(-300) : '';
}

function parseAction(text) {
  if (typeof text !== 'string') return null;
  const body = text.replace(/<think>[\s\S]*?<\/think>/giu,'').replace(/<think>[\s\S]*$/iu,'');
  for (const candidate of objects(body)) {
    let value;
    try { value = JSON.parse(candidate); } catch { continue; }
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const raw = String(value.action ?? value.tool ?? value.type ?? value.name ?? '').trim().toLowerCase().replace(/[\s-]+/gu,'_');
    const action = Object.hasOwn(labels,raw) ? raw : aliases[raw] ?? (Array.isArray(value.actions) ? 'batch' : undefined);
    if (!action) continue;
    if (action === 'batch') {
      const items = (Array.isArray(value.actions) ? value.actions : []).map(item => parseAction(JSON.stringify(item)))
        .flatMap(item => item?.action === 'batch' ? item.items : [item]).filter(item => item && ['list','read','search'].includes(item.action)).slice(0, batchLimit);
      if (items.length) return {action: 'batch', items, thought: value.thought};
      continue;
    }
    // Several files in one read ("paths":[…]) are read together, like a batch.
    const many = action === 'read' ? [value.paths, value.files, value.path, value.file].find(Array.isArray) : null;
    if (many) {
      const items = many.map(item => item && typeof item === 'object' ? {action: 'read', path: String(item.path ?? item.file ?? ''),
        ...(item.start !== undefined ? {start: item.start} : {}), ...(item.end !== undefined ? {end: item.end} : {})} : {action: 'read', path: String(item ?? '')})
        .filter(item => item.path.trim()).slice(0, batchLimit);
      if (items.length === 1) return {...items[0], thought: value.thought};
      if (items.length) return {action: 'batch', items, thought: value.thought};
      continue;
    }
    // Fenced blocks after the JSON carry long content.
    const after = body.slice(body.indexOf(candidate) + candidate.length);
    const blocks = [...after.matchAll(/(^|\n)\s*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n\s*\2[ \t]*(?=\n|$)/gu)].map(match=>match[3]);
    const pick = (...keys) => { for (const key of keys) if (value[key] !== undefined && value[key] !== null) return value[key]; };
    const result = {...value, action};
    const file = pick('path','file','filename','file_path','target');
    if (file !== undefined) result.path = String(file);
    if (action === 'write') { const content = pick('content','text','code','body','data'); result.content = content !== undefined ? String(content) : blocks[0]; }
    if (action === 'edit') {
      const old = pick('old','old_text','old_str','search','find','before','from');
      const next = pick('new','new_text','new_str','replace','replacement','after','to');
      result.old = old !== undefined ? String(old) : blocks[0];
      result.new = next !== undefined ? String(next) : blocks[old !== undefined ? 0 : 1];
    }
    if (action === 'patch') { const given = pick('patch','input','diff','content'); result.patch = typeof given === 'string' ? given : rawPatch(body) ?? blocks[0]; }
    if (action === 'run') result.command = String(pick('command','cmd','script','args') ?? (Array.isArray(value.args) ? value.args.join(' ') : ''));
    if (action === 'search') result.pattern = String(pick('pattern','query','regex','text','keyword') ?? '');
    if (action === 'browser') result.task = String(pick('task','goal','instruction','text') ?? '');
    if (action === 'swarm') result.tasks = pick('tasks','agents','items','goals') ?? [];
    if (action === 'ask') result.question = String(pick('question','text','message') ?? '');
    if (action === 'done') result.summary = String(pick('summary','message','answer','report','text') ?? '');
    return result;
  }
  // A model trained on Codex may answer with the patch alone.
  const patch = rawPatch(body);
  return patch ? {action: 'patch', patch} : null;
}
const rawPatch = text => /\*\*\* Begin Patch[\s\S]*?\*\*\* End Patch/u.exec(text ?? '')?.[0] ?? null;

function describe(action) {
  const name = labels[action.action];
  if (['read','write','edit','delete'].includes(action.action)) return `${name} · ${action.path ?? ''}`;
  if (action.action === 'list') return `${name} · ${action.path || '.'}`;
  if (action.action === 'search') return `${name} · ${String(action.pattern).slice(0,60)}${action.path ? ' · ' + action.path : ''}`;
  if (action.action === 'run') {
    const lines = String(action.command).trim().split('\n');
    return `${name} · ${lines[0].slice(0,100)}${lines.length > 1 || lines[0].length > 100 ? ' …' : ''}${action.background ? ' (백그라운드)' : ''}`;
  }
  if (action.action === 'e2e') return `${name}${action.spec ? ' · ' + action.spec : ''}`;
  if (action.action === 'patch') return `${name} · ` + [...String(action.patch ?? '').matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gmu)].map(match => match[1].trim()).join(', ').slice(0, 120);
  if (action.action === 'browser') return `${name} · ${String(action.task).slice(0,80)}`;
  if (action.action === 'swarm') {
    const tasks = Array.isArray(action.tasks) ? action.tasks : [];
    return `${name} · ${tasks.length}개 동시 · ` + tasks.map(item => typeof item === 'string' ? item : item?.name ?? item?.task ?? '').join(' / ').slice(0, 100);
  }
  if (action.action === 'connection') return `${name} · ${String(action.name ?? '')} · ${String(action.request ?? '').slice(0,80)}`;
  if (action.action === 'serve') return `${name} · ${action.path || '.'}`;
  if (action.action === 'knowledge') return `${name} · ${String(action.query ?? '').slice(0,80)}`;
  if (action.action === 'document') return `${name} · ${String(action.title ?? action.id ?? '').slice(0,80)}`;
  if (action.action === 'batch') return `${name} · ` + action.items.map(item => describe(item).replace(/^[^·]+· /u, '')).join(', ').slice(0, 120);
  return name;
}

// Whether a command or test the agent ran itself (not the final project check) passed after its last file change.
export function verifiedAfterChange(run) {
  const steps = run.steps ?? [];
  const last = steps.findLastIndex(step => ['write', 'edit', 'patch', 'delete'].includes(step.action) && step.ok !== false);
  if (last < 0) return false;
  const after = steps.slice(last + 1).filter(step => ['run', 'e2e'].includes(step.action) && !/^최종 확인/u.test(step.label ?? ''));
  return after.length > 0 && after.every(step => step.ok === true);
}

// A request for documents (설계 문서, 시나리오, 보고서 …) that does not ask for the thing to be built.
const documentLike = /(문서|시나리오|보고서|명세|설계서|가이드|\.md\b)/u;
const noBuilding = /구현(?:은|하지)?\s*(?:하지\s*)?말|구현\s*없이|코드는?\s*(?:바꾸지|수정하지|건드리지)\s*말/u;
const building = /(구현|개발해|추가해|고쳐|수정해)/u;
export const documentsOnly = goal => documentLike.test(goal) && (noBuilding.test(goal) || !building.test(goal));
const screenCheck = /\d{3,4}\s*px|반응형|브레이크포인트|뷰포트|E2E|브라우저\s*(?:에뮬|테스트)|화면\s*크기/iu;

const clip = (text, head, tail = 0) => {
  const value = String(text ?? '');
  if (value.length <= head + tail) return value;
  return value.slice(0, head) + `\n… (${value.length - head - tail}자 생략) …\n` + (tail ? value.slice(-tail) : '');
};
// How much of a file a result holds: less once the model's context has overflowed (run.window).
const readRoom = run => run.window ? 6000 : 36000;
const fileActions = new Set(['read', 'batch']);
const isBinary = buffer => buffer.subarray(0, 8000).includes(0);

/** Resolve a path of the work folder; throws for paths outside it, through links or into secrets. */
export async function workPath(root, name) {
  if (typeof name !== 'string' || !name.trim() || name.length > 500 || name.includes('\0')) throw new Error('경로를 지정하세요.');
  const clean = name.trim().replace(/^["'`]+|["'`]+$/gu,'').replace(/\\/gu,'/');
  const full = path.resolve(root, clean);
  const relative = path.relative(root, full);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('작업 폴더 밖의 경로입니다: ' + name);
  const parts = relative.split(path.sep).filter(Boolean);
  if (parts.some(part => secretPart.test(part))) throw new Error('Git 내부 파일과 비밀 정보 파일은 다루지 않습니다: ' + name);
  for (let probe = full; ; probe = path.dirname(probe)) {
    const real = await realpath(probe).catch(error => { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null; throw error; });
    if (real) {
      const inside = path.relative(root, real);
      if (inside.startsWith('..') || path.isAbsolute(inside)) throw new Error('작업 폴더 밖을 가리키는 링크입니다: ' + name);
      break;
    }
    if (path.dirname(probe) === probe) break;
  }
  return {full, name: parts.join('/') || '.'};
}

async function* walk(root, dir, depth, maxDepth) {
  let entries;
  try { entries = await readdir(dir, {withFileTypes: true}); } catch { return; }
  // A Python virtual environment, whatever its folder is called, is installed packages, not the project.
  if (depth > 0 && entries.some(entry => entry.name === 'pyvenv.cfg' && entry.isFile())) return;
  entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (secretPart.test(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) { yield {full, dir: true, depth, skipped: true}; continue; }
      yield {full, dir: true, depth};
      if (depth + 1 < maxDepth) yield* walk(root, full, depth + 1, maxDepth);
    } else if (entry.isFile()) yield {full, dir: false, depth};
  }
}

// Runs fn over items with at most `width` at a time, keeping their order.
async function inParallel(items, width, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({length: Math.min(width, items.length)}, async () => {
    while (next < items.length) { const index = next++; results[index] = await fn(items[index], index); }
  }));
  return results;
}

// The files of git ls-files (tracked and untracked, without what .gitignore leaves out), relative to dir; null
// outside a Git repository or without git.
function gitFiles(dir) {
  return new Promise(resolve => {
    let child;
    try {
      child = spawn('git', ['-c', 'core.quotePath=false', 'ls-files', '-co', '--exclude-standard', '-z', '--', '.'],
        {cwd: dir, env: commandEnvironment(), windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']});
    } catch { resolve(null); return; }
    const chunks = [];
    let size = 0;
    const timer = setTimeout(() => child.kill(), 8000);
    child.stdout.on('data', chunk => { size += chunk.length; if (size < 64 * 1024 * 1024) chunks.push(chunk); });
    child.on('error', () => { clearTimeout(timer); resolve(null); });
    child.on('close', code => {
      clearTimeout(timer);
      resolve(code === 0 ? Buffer.concat(chunks).toString('utf8').split('\0').filter(Boolean) : null);
    });
  });
}

/** The project's files under folder `full` (paths relative to root, with /): Git's list in a repository, so ignored
 * files stay out; otherwise a walk that skips dependency and build folders. */
async function projectFiles(root, full, limit = 20000) {
  const listed = await gitFiles(full);
  if (listed) {
    const names = [];
    // Virtual environments Git does not ignore (a folder with pyvenv.cfg) stay out too.
    const venvs = listed.filter(name => name === 'pyvenv.cfg' || name.endsWith('/pyvenv.cfg')).map(name => name.slice(0, -'pyvenv.cfg'.length));
    for (const name of listed) {
      const parts = name.split('/');
      if (parts.some(part => secretPart.test(part)) || parts.slice(0, -1).some(part => skipDirs.has(part))) continue;
      if (venvs.some(folder => folder && name.startsWith(folder))) continue;
      const relative = path.relative(root, path.join(full, name)).split(path.sep).join('/');
      if (relative.startsWith('..')) continue;
      names.push(relative);
      if (names.length >= limit) break;
    }
    return names;
  }
  const names = [];
  for await (const item of walk(root, full, 0, 12)) {
    if (item.dir) continue;
    names.push(path.relative(root, item.full).split(path.sep).join('/'));
    if (names.length >= limit) break;
  }
  return names;
}

async function listFolder(root, input) {
  const {full, name} = await workPath(root, input.path || '.');
  const maxDepth = Math.min(5, Math.max(1, Number(input.depth) || 2));
  const items = [];
  let more = false;
  for await (const item of walk(root, full, 0, maxDepth)) {
    if (items.length >= 400) { more = true; break; }
    items.push(item);
  }
  const sizes = await inParallel(items, 32, item => item.dir ? 0 : stat(item.full).then(info => info.size).catch(() => 0));
  const lines = items.map((item, index) => {
    const base = path.basename(item.full), size = sizes[index];
    return '  '.repeat(item.depth) + (item.dir ? base + '/' + (item.skipped ? ' (생략)' : '')
      : base + ` (${size < 1024 ? size + 'B' : Math.round(size / 1024) + 'KB'})`);
  });
  if (more) lines.push('… (400개까지 표시)');
  return `${name}/\n` + (lines.join('\n') || '(비어 있음)');
}

// One page of a text file with line numbers. A page ends at a line, within `budget` characters, and says where the
// rest starts, so the model never gets a file cut in the middle.
async function readText(root, input, budget = 36000) {
  const {full, name} = await workPath(root, input.path);
  const info = await stat(full).catch(() => null);
  if (!info) throw new Error('파일이 없습니다: ' + name);
  if (info.isDirectory()) return listFolder(root, {path: name, depth: 1});
  if (info.size > 4 * 1024 * 1024) throw new Error('4MB가 넘는 파일은 읽지 않습니다: ' + name);
  const buffer = await readFile(full);
  if (isBinary(buffer)) return `${name}: 바이너리 파일 (${info.size}B)`;
  const lines = buffer.toString('utf8').split(/\r?\n/u);
  if (lines.length > 1 && lines.at(-1) === '') lines.pop();
  const start = Math.min(Math.max(1, Math.floor(Number(input.start) || 1)), Math.max(1, lines.length));
  const asked = Math.floor(Number(input.end)) || 0;
  const end = Math.min(lines.length, asked >= start ? asked : start + 1999);
  const width = String(end).length;
  let body = '', last = start - 1;
  for (let line = start; line <= end; line++) {
    const text = String(line).padStart(width) + '| ' + (lines[line - 1].length > 2000 ? lines[line - 1].slice(0, 2000) + ' …(줄이 길어 생략)' : lines[line - 1]) + '\n';
    if (body && body.length + text.length > budget) break;
    body += text;
    last = line;
  }
  const whole = start === 1 && last === lines.length;
  const more = last < lines.length ? `… (${last}줄까지 표시. 나머지는 {"action":"read","path":"${name}","start":${last + 1}}로 읽으세요)\n` : '';
  return `${name} (${lines.length}줄${whole ? '' : `, ${start}-${last}줄`})\n${body}${more}`;
}

// The test of a source file, or the source of a test, when the project has exactly one.
async function relatedFile(root, name) {
  const base = path.posix.basename(name), ext = path.posix.extname(base);
  if (!ext || !/^\.(?:[cm]?[jt]sx?|py|go|rb|java|kt|cs|php|rs|vue|svelte)$/u.test(ext)) return null;
  const stem = base.slice(0, -ext.length);
  const testStem = /^(?:test_(.+)|(.+?)(?:[._-](?:test|spec)|_test|Tests?))$/u.exec(stem);
  const wanted = testStem ? new Set([(testStem[1] ?? testStem[2]) + ext]) :
    new Set([`${stem}.test${ext}`, `${stem}.spec${ext}`, `${stem}_test${ext}`, `test_${stem}${ext}`, `${stem}Test${ext}`, `${stem}Tests${ext}`]);
  const found = (await projectFiles(root, root, 20000)).filter(file => file !== name && wanted.has(path.posix.basename(file)));
  if (found.length === 1) return found[0];
  // Several candidates: the one nearest in the folder tree, if only one shares the most folders.
  const shared = file => { const a = file.split('/'), b = name.split('/'); let n = 0; while (n < a.length - 1 && a[n] === b[n]) n++; return n; };
  const best = Math.max(...found.map(shared));
  const nearest = found.filter(file => shared(file) === best);
  return nearest.length === 1 ? nearest[0] : null;
}

// The files a task names ("src/app.js", or "app.js" when only one file has that name) with their tests, and the
// project's small manifest (package.json and the like), read before the first step: the model would spend its first steps on them.
async function filesForTask(root, text, budget) {
  const named = [];
  const tokens = [...new Set(String(text ?? '').match(/[\w@.\-/\\]*[\w@\-][\w@.\-/\\]*\.[A-Za-z][A-Za-z0-9]{0,7}\b/gu) ?? [])].slice(0, 30);
  let all = null;
  for (const token of tokens) {
    if (named.length >= 6) break;
    const target = await workPath(root, token).catch(() => null);
    const info = target && await lstat(target.full).catch(() => null);
    if (info?.isFile()) { named.push(target.name); continue; }
    if (/[/\\]/u.test(token)) continue;
    all ??= await projectFiles(root, root, 20000).catch(() => []);
    const same = all.filter(file => path.posix.basename(file) === token);
    if (same.length === 1) named.push(same[0]);
  }
  // With each named file, its test (or the source of a named test).
  for (const name of [...named]) {
    const other = await relatedFile(root, name).catch(() => null);
    if (other && !named.includes(other)) named.splice(named.indexOf(name) + 1, 0, other);
  }
  for (const manifest of ['package.json', 'pyproject.toml', 'requirements.txt', 'go.mod', 'Cargo.toml', 'composer.json']) {
    if (named.filter(name => !name.includes('/')).length >= 8) break;
    const info = await lstat(path.join(root, manifest)).catch(() => null);
    if (info?.isFile() && info.size <= 4000) named.push(manifest);
  }
  const parts = [], read = [];
  let left = budget;
  for (const name of [...new Set(named)]) {
    if (left < 1500) break;
    const body = await readText(root, {path: name}, left).catch(() => null);
    if (!body || /^.+: 바이너리 파일/u.test(body)) continue;
    parts.push('### ' + body);
    read.push(name);
    left -= body.length;
  }
  return {read, text: parts.join('\n')};
}

function globTest(glob) {
  if (!glob) return () => true;
  const pattern = new RegExp('^' + String(glob).split(/[,\s]+/u).filter(Boolean).map(part =>
    '(?:' + part.replace(/[.+^${}()|[\]\\]/gu, '\\$&').replace(/\*\*\/?/gu, '\u0000').replace(/\*/gu, '[^/]*').replace(/\?/gu, '.')
      .replace(/\u0000/gu, '.*') + ')').join('|') + '$', 'iu');
  return name => pattern.test(name) || pattern.test(name.split('/').at(-1));
}

async function searchFolder(root, input) {
  if (!input.pattern) throw new Error('검색할 패턴을 지정하세요.');
  let pattern;
  try { pattern = new RegExp(input.pattern, input.case ? 'u' : 'iu'); }
  catch { pattern = new RegExp(String(input.pattern).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'iu'); }
  const {full} = await workPath(root, input.path || '.');
  // A quick test of the whole file first (lines as lines: m), then line by line only in files that match.
  const anywhere = new RegExp(pattern.source, pattern.flags + 'm');
  const matches = globTest(input.glob);
  const names = (await projectFiles(root, full, 50000)).filter(name => matches(name));
  const found = [];
  let files = 0;
  // Files are read 32 at a time; matches keep the files' order.
  for (let at = 0; at < names.length && found.length < 150; at += 256) {
    const chunk = names.slice(at, at + 256);
    const hits = await inParallel(chunk, 32, async name => {
      const lines = [];
      if (pattern.test(name)) lines.push(`${name}: (파일 이름)`);
      // Links are not followed (they may point outside the work folder); files over 1MB are skipped.
      const info = await lstat(path.join(root, name)).catch(() => null);
      if (!info?.isFile() || info.size > 1024 * 1024) return lines;
      const buffer = await readFile(path.join(root, name)).catch(() => null);
      if (!buffer || isBinary(buffer)) return lines;
      const text = buffer.toString('utf8').replace(/\r\n/gu, '\n');
      if (!anywhere.test(text)) return lines;
      const all = text.split('\n');
      for (let index = 0; index < all.length && lines.length < 150; index++)
        if (pattern.test(all[index])) lines.push(`${name}:${index + 1}: ${all[index].trim().slice(0, 220)}`);
      return lines;
    });
    files += chunk.length;
    for (const lines of hits) for (const line of lines) if (found.length < 150) found.push(line);
  }
  return found.length ? found.join('\n') + (found.length >= 150 ? '\n… (150개까지 표시, path나 glob으로 좁히세요)' : '') : `"${input.pattern}"와 맞는 곳이 없습니다 (${files}개 파일 검색).`;
}

const fileHash = buffer => buffer ? createHash('sha256').update(buffer).digest('hex') : null;

async function writeText(root, run, name, content) {
  const target = await workPath(root, name);
  if (typeof content !== 'string') throw new Error('저장할 내용(content)이 없습니다.');
  if (Buffer.byteLength(content) > 2 * 1024 * 1024) throw new Error('2MB가 넘는 내용은 저장하지 않습니다.');
  const before = await readFile(target.full).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (before && isBinary(before)) throw new Error('바이너리 파일은 바꾸지 않습니다: ' + target.name);
  // Keep the line endings and byte order mark the file had before this run (models write text without either, and
  // may write CRLF into an LF file); a file with mixed line endings keeps what the model wrote.
  run.formats ??= {};
  if (!Object.hasOwn(run.formats, target.name)) run.formats[target.name] = before ? textFormat(before.toString('utf8')) : null;
  const format = run.formats[target.name];
  const ended = format?.eol === 'crlf' ? content.replace(/\r?\n/gu, '\r\n') : format?.eol === 'lf' ? content.replace(/\r\n/gu, '\n') : content;
  const text = format?.bom && !ended.startsWith('﻿') ? '﻿' + ended : ended;
  await run.keep?.(target.name, before);
  await mkdir(path.dirname(target.full), {recursive: true});
  const temporary = target.full + '.' + randomUUID().slice(0, 8) + '.snc-tmp';
  try {
    await writeFile(temporary, text, {flag: 'wx'});
    if (before) await chmod(temporary, (await stat(target.full)).mode);
    await rename(temporary, target.full);
  } finally { await unlink(temporary).catch(() => {}); }
  track(run, target.name, before ? 'modified' : 'added');
  const lines = text.split(/\r?\n/u).length;
  return {name: target.name, before, lines};
}

/**
 * What a change did to a text file's format that a line diff does not show: a byte order mark removed or added, and
 * line endings mixed or switched (a CRLF file that now has LF lines, or the reverse). [] when the format is kept.
 */
export function formatDrift(before, after) {
  if (typeof before !== 'string' || typeof after !== 'string' || !before || !after) return [];
  const issues = [];
  const was = textFormat(before), now = textFormat(after);
  if (was.bom && !now.bom) issues.push('파일 앞의 BOM(UTF-8 서명)이 사라졌습니다');
  if (!was.bom && now.bom) issues.push('파일 앞에 BOM이 새로 생겼습니다');
  if (was.eol === 'crlf' && now.lf) issues.push(`줄바꿈이 CRLF인 파일에 LF 줄바꿈 ${now.lf}곳이 생겼습니다 (원래대로 CRLF)`);
  if (was.eol === 'lf' && now.crlf) issues.push(`줄바꿈이 LF인 파일에 CRLF 줄바꿈 ${now.crlf}곳이 생겼습니다 (원래대로 LF)`);
  return issues;
}

/** A text's byte order mark and line endings: eol 'crlf' or 'lf' when all its line breaks are alike, else null. */
function textFormat(text) {
  const crlf = (text.match(/\r\n/gu) ?? []).length, lf = (text.match(/(?<!\r)\n/gu) ?? []).length;
  return {bom: text.startsWith('﻿'), crlf, lf, eol: crlf && !lf ? 'crlf' : lf && !crlf ? 'lf' : null};
}

// A command's result for the reviewer (the latest four) and, for test/check/build commands, the last exit code of each,
// so a check that ended failing and was not run again successfully is known when the work is reported.
// The project check a command runs, as a key ("npm test", "npm run verify", "node --test", "pytest", "make test"), or
// null for any other command (reading, listing, writing files): paths and file arguments never make a command a check,
// and the same check run on one file or on all shares its key, so a later passing run clears an earlier failure.
const checkRunners = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const checkTools = new Set(['pytest', 'jest', 'vitest', 'mocha', 'tsc', 'eslint', 'ruff', 'mypy', 'playwright']);
const checkTargets = new Set(['make', 'cargo', 'go', 'gradle', 'gradlew', 'mvn', 'deno']);
const checkWord = /^(?:test|tests|check|checks|verify|lint|build|typecheck|e2e|ci)(?:[:_-][\w:-]*)?$/iu;
export function checkKey(command) {
  const plain = String(command ?? '').replace(/^\s*\/bin\/(?:ba)?sh\s+-l?c\s+(["'])(.*)\1\s*$/su, '$2')
    .replace(/^(?:\s*cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*)+/u, '').replace(/^(?:\s*[A-Z_][A-Z0-9_]*=\S*\s+)+/u, '').trim();
  const words = plain.split(/[\s;&|]+/u).filter(Boolean);
  const program = (words[0] ?? '').split('/').at(-1);
  const rest = words.slice(1).filter(word => !word.startsWith('-') && !word.includes('/') && !/\.\w+$/u.test(word));
  if (checkRunners.has(program)) {
    if (rest[0] === 'run' && checkWord.test(rest[1] ?? '')) return `${program} run ${rest[1]}`;
    return checkWord.test(rest[0] ?? '') ? `${program} ${rest[0]}` : null;
  }
  if (program === 'npx') return checkTools.has(rest[0]) ? `npx ${rest[0]}` : null;
  if (program === 'node') return words.includes('--test') ? 'node --test' : null;
  if (/^python\d?(?:\.\d+)?$/u.test(program)) return words[1] === '-m' && /^(?:pytest|unittest)$/u.test(words[2] ?? '') ? `python -m ${words[2]}` : null;
  if (checkTools.has(program)) return program;
  if (checkTargets.has(program)) return checkWord.test(rest[0] ?? '') ? `${program} ${rest[0]}` : null;
  return program === 'e2e' ? 'e2e' : null;
}
export function noteCheck(run, command, code, output) {
  run.lastChecks = [...(run.lastChecks ?? []), {command, code, output: clip(output, 1500, 2500)}].slice(-4);
  const key = checkKey(command);
  if (!key) return;
  run.exits ??= {};
  // The project's tests run through different commands (npm test runs node --test, pytest or jest): a passing test run
  // settles earlier failing ones; lint, build and other checks stay apart.
  const tests = name => /(?:^|\s)(?:test|tests|--test|jest|vitest|mocha|pytest|unittest)$/u.test(name);
  if (code === 0 && tests(key)) for (const name of Object.keys(run.exits)) if (tests(name)) delete run.exits[name];
  delete run.exits[key];
  run.exits[key] = {command: String(command).slice(0, 200), code: code ?? null};
  for (const old of Object.keys(run.exits).slice(0, -30)) delete run.exits[old];
}
/** An answer that opens with a progress remark ("…확인했습니다. 결과를 정리해 드리겠습니다.") instead of its conclusion. */
export function opensWithPreamble(summary) {
  // Only the first sentence counts: "모든 테스트가 통과했습니다. 정리하겠습니다." already leads with its conclusion.
  const line = String(summary ?? '').split('\n').filter(text => !/^\s*#/u.test(text)).map(text => text.trim()).find(Boolean) ?? '';
  const lead = line.match(/^.*?(?:[.!?。](?=\s|$)|:$|$)/u)[0].trim();
  return !lead.startsWith('**') && (/(?:정리|요약|설명|말씀)해 드(?:리겠습니다|립니다)|(?:정리|요약)(?:하겠습니다|합니다)[.:]?$|다음과 같습니다[.:]?$/u.test(lead) ||
    /^.{0,60}(?:확인|살펴|분석|검토|조사)(?:했습니다|해 봤습니다|하였습니다)\.?$/u.test(lead) || /^(?:실행 )?결과(?:는)?\s*[:：]?$/u.test(lead));
}

/** Checks whose last run failed, when the answer's first sentence does not say so: [{command, code}]. */
export function unreportedFailures(run, summary) {
  const failed = Object.values(run.exits ?? {}).filter(item => item.code !== 0);
  if (!failed.length) return [];
  const lead = String(summary ?? '').split('\n').filter(line => !/^\s*#/u.test(line)).map(line => line.replace(/[*_`>|-]+/gu, ' ').trim()).find(Boolean) ?? '';
  return /실패|오류|에러|비정상|안 됩니다|통과하지 못|깨집니다|깨졌|fail|error|(?:종료 코드|exit code)\s*[1-9]/iu.test(lead) ? [] : failed;
}

const driftLead ='\n\n주의 · 파일 형식이 바뀌었습니다 (줄 비교에는 보이지 않음):\n';

/** Paths in `git status --porcelain=v1 -z` output: each changed or untracked file (a rename's new and old path). */
export function statusPaths(output) {
  const parts = String(output ?? '').split('\0');
  const names = [];
  for (let index = 0; index < parts.length; index++) {
    const entry = parts[index];
    if (entry.length < 4) continue;
    names.push(entry.slice(3));
    if (/^[RC]/u.test(entry)) names.push(parts[++index]);
  }
  return names.filter(Boolean);
}

function track(run, name, kind) {
  const previous = run.changes.find(change => change.path === name);
  if (!previous) run.changes.push({path: name, kind});
  else if (kind === 'deleted') previous.kind = previous.kind === 'added' ? 'removed-new' : 'deleted';
  else if (previous.kind === 'deleted') previous.kind = 'modified';
  run.changes = run.changes.filter(change => change.kind !== 'removed-new');
}

// One replacement of old by new in text: exact (once, or every place with all), else the same lines apart from
// indentation and trailing spaces.
function replaceText(text, name, old, next, all) {
  let count = text.split(old).length - 1;
  if (count === 1 || (count > 1 && all)) return {updated: text.split(old).join(next), count};
  if (count > 1) throw new Error(`old가 ${count}곳과 같습니다. 앞뒤 줄을 더 넣어 한 곳만 가리키거나 all:true를 쓰세요.`);
  const lines = text.split('\n'), want = old.split('\n').map(line => line.trim());
  while (want.length && !want.at(-1)) want.pop();
  const spans = [];
  for (let index = 0; want.length && index + want.length <= lines.length; index++)
    if (want.every((line, offset) => lines[index + offset].trim() === line)) spans.push(index);
  if (spans.length !== 1) throw new Error(`old와 같은 내용을 ${name}에서 찾지 못했습니다. read로 현재 내용을 다시 확인하세요.`);
  const indent = /^\s*/u.exec(lines[spans[0]])[0], given = /^\s*/u.exec(old.split('\n')[0])[0];
  const shifted = next.split('\n').map(line => line.startsWith(given) ? indent + line.slice(given.length) : line).join('\n');
  lines.splice(spans[0], want.length, ...shifted.split('\n'));
  return {updated: lines.join('\n'), count: 1};
}

async function editText(root, run, input) {
  const {full, name} = await workPath(root, input.path);
  const buffer = await readFile(full).catch(() => null);
  if (!buffer) throw new Error('파일이 없습니다: ' + name + ' (새 파일은 write로 만드세요)');
  if (isBinary(buffer)) throw new Error('바이너리 파일은 바꾸지 않습니다: ' + name);
  // Several replacements in one file at once ("edits":[{old,new}], like Claude Code's MultiEdit): all or none.
  const edits = Array.isArray(input.edits) && input.edits.length ? input.edits.slice(0, 30).map(item => ({old: item?.old ?? item?.old_string ?? item?.search,
    new: item?.new ?? item?.new_string ?? item?.replace, all: Boolean(item?.all ?? item?.replace_all)})) : [{old: input.old, new: input.new, all: input.all}];
  const crlf = buffer.includes('\r\n');
  let text = buffer.toString('utf8').replace(/\r\n/gu, '\n');
  const original = text;
  let removed = 0, added = 0, places = 0;
  for (const [index, item] of edits.entries()) {
    if (typeof item.old !== 'string' || !item.old) throw new Error(`바꿀 원래 내용(old)을 지정하세요.${edits.length > 1 ? ` (${index + 1}번째 수정)` : ''}`);
    if (typeof item.new !== 'string') throw new Error(`새 내용(new)을 지정하세요.${edits.length > 1 ? ` (${index + 1}번째 수정)` : ''}`);
    const old = item.old.replace(/\r\n/gu, '\n'), next = item.new.replace(/\r\n/gu, '\n');
    try { text = replaceText(text, name, old, next, item.all).updated; }
    catch (error) { throw new Error(error.message + (edits.length > 1 ? ` (${index + 1}번째 수정, 파일은 바뀌지 않았습니다)` : '')); }
    places += 1;
    removed += old.split('\n').length;
    added += next.split('\n').length;
  }
  await writeText(root, run, name, crlf ? text.replace(/\n/gu, '\r\n') : text);
  // Like Codex: the change as removed (-) and added (+) lines with a little context, so the reader and the model
  // see what went away, not only the new text; a very long change keeps its first 80 lines.
  const rows = lineDiff(original, text).split('\n');
  const view = rows.length > 80 ? rows.slice(0, 80).join('\n') + `\n… +${rows.length - 80}줄` : rows.join('\n');
  return `${name} 수정 완료 (${places}곳, -${removed}줄 +${added}줄)` + (view.trim() ? '\n' + view : '');
}

// Codex's patch format (*** Begin Patch … *** End Patch): add, update (with @@ hunks, optional move) and delete
// files in one action. Every hunk is checked first; nothing is written unless all of them apply.
export function parsePatch(text) {
  const lines = repairPatch(text).split('\n');
  const begin = lines.findIndex(line => line.trim() === '*** Begin Patch');
  if (begin < 0) throw new Error('패치는 *** Begin Patch로 시작해야 합니다.');
  const files = [];
  let current = null, hunk = null;
  for (let index = begin + 1; index < lines.length; index++) {
    const line = lines[index];
    if (line.trim() === '*** End Patch') return files;
    let match;
    if ((match = /^\*\*\* (Add|Update|Delete) File: (.+)$/u.exec(line))) {
      current = {kind: match[1].toLowerCase(), path: match[2].trim(), lines: [], hunks: []};
      hunk = null;
      files.push(current);
      continue;
    }
    if (!current) { if (line.trim()) throw new Error('패치 형식을 확인하세요: ' + line.slice(0, 80)); continue; }
    if ((match = /^\*\*\* Move to: (.+)$/u.exec(line))) { current.moveTo = match[1].trim(); continue; }
    if (line.trim() === '*** End of File') { if (hunk) hunk.end = true; continue; }
    if (current.kind === 'add') {
      if (!line.startsWith('+') && line.trim()) throw new Error(`새 파일 ${current.path}의 줄은 +로 시작해야 합니다.`);
      if (line.startsWith('+')) current.lines.push(line.slice(1));
      continue;
    }
    if (current.kind === 'delete') continue;
    if (line.startsWith('@@')) { hunk = {anchor: line.slice(2).trim(), lines: []}; current.hunks.push(hunk); continue; }
    if (!hunk) { hunk = {anchor: '', lines: []}; current.hunks.push(hunk); }
    if (line === '') { hunk.lines.push(' '); continue; }
    if (!/^[ +-]/u.test(line)) throw new Error(`${current.path}의 패치 줄은 공백·+·-로 시작해야 합니다: ${line.slice(0, 80)}`);
    hunk.lines.push(line);
  }
  throw new Error('패치는 *** End Patch로 끝나야 합니다.');
}

// Finds lines in the file from a position: exactly, then ignoring trailing spaces, then ignoring all surrounding space.
function seek(lines, wanted, from, end) {
  if (!wanted.length) return end ? lines.length : from;
  const tests = [(a, b) => a === b, (a, b) => a.trimEnd() === b.trimEnd(), (a, b) => a.trim() === b.trim()];
  for (const same of tests) {
    const starts = end ? [lines.length - wanted.length] : Array.from({length: Math.max(0, lines.length - wanted.length - from + 1)}, (_, offset) => from + offset);
    for (const start of starts) if (start >= 0 && wanted.every((line, offset) => same(lines[start + offset], line))) return start;
  }
  return -1;
}

function applyHunks(text, file) {
  const trailing = text.endsWith('\n');
  const lines = (trailing ? text.slice(0, -1) : text).split('\n');
  let cursor = 0;
  for (const hunk of file.hunks) {
    if (hunk.anchor) {
      const at = seek(lines, [hunk.anchor], cursor, false);
      if (at < 0) throw new Error(`${file.path}에서 @@ ${hunk.anchor.slice(0, 60)} 위치를 찾지 못했습니다.`);
      cursor = at + 1;
    }
    const before = hunk.lines.filter(line => !line.startsWith('+')).map(line => line.slice(1));
    const after = hunk.lines.filter(line => !line.startsWith('-')).map(line => line.slice(1));
    while (before.length && after.length && !before.at(-1).trim() && !after.at(-1).trim()) { before.pop(); after.pop(); }
    const at = seek(lines, before, cursor, Boolean(hunk.end));
    if (at < 0) throw new Error(`${file.path}에서 바꿀 줄을 찾지 못했습니다 (파일이 바뀌었으면 read로 다시 확인하세요): ${before.slice(0, 3).join(' / ').slice(0, 120)}`);
    lines.splice(at, before.length, ...after);
    cursor = at + after.length;
  }
  return lines.join('\n') + (trailing || !text ? '\n' : '');
}

async function applyPatch(root, run, patch) {
  const files = parsePatch(patch);
  if (!files.length) throw new Error('패치에 바꿀 파일이 없습니다.');
  const planned = [];
  for (const file of files) {
    const target = await workPath(root, file.path);
    const buffer = await readFile(target.full).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (buffer && isBinary(buffer)) throw new Error('바이너리 파일은 바꾸지 않습니다: ' + target.name);
    if (file.kind === 'add') { if (buffer) throw new Error(`${target.name}은 이미 있습니다 (Update File로 바꾸세요).`); planned.push({file, name: target.name, content: file.lines.join('\n') + '\n'}); continue; }
    if (!buffer) throw new Error('파일이 없습니다: ' + target.name);
    if (file.kind === 'delete') { planned.push({file, name: target.name, remove: true}); continue; }
    const crlf = buffer.includes('\r\n');
    const updated = applyHunks(buffer.toString('utf8').replace(/\r\n/gu, '\n'), file);
    const moveTo = file.moveTo ? (await workPath(root, file.moveTo)).name : null;
    planned.push({file, name: target.name, content: crlf ? updated.replace(/\n/gu, '\r\n') : updated, moveTo});
  }
  const report = [];
  for (const item of planned) {
    if (item.remove) { await deletePath(root, run, {path: item.name}); report.push(`삭제 ${item.name}`); continue; }
    if (item.moveTo && item.moveTo !== item.name) {
      await writeText(root, run, item.moveTo, item.content);
      await deletePath(root, run, {path: item.name});
      report.push(`이동·수정 ${item.name} → ${item.moveTo}`);
      continue;
    }
    const saved = await writeText(root, run, item.name, item.content);
    const plus = item.file.hunks.flatMap(hunk => hunk.lines).filter(line => line.startsWith('+')).length;
    const minus = item.file.hunks.flatMap(hunk => hunk.lines).filter(line => line.startsWith('-')).length;
    report.push(item.file.kind === 'add' ? `추가 ${saved.name} (${saved.lines}줄)` : `수정 ${saved.name} (-${minus}줄 +${plus}줄)`);
  }
  return '패치 적용 완료\n' + report.join('\n');
}

async function deletePath(root, run, input) {
  const {full, name} = await workPath(root, input.path);
  const info = await lstat(full).catch(() => null);
  if (!info) throw new Error('파일이 없습니다: ' + name);
  if (name === '.') throw new Error('작업 폴더 전체는 삭제하지 않습니다.');
  if (info.isDirectory()) {
    const inside = await readdir(full);
    if (inside.length && !input.recursive) throw new Error(`${name}은 비어 있지 않은 폴더입니다. 폴더째 지우려면 recursive:true를 쓰세요.`);
    await rm(full, {recursive: true});
    run.partial = true;
  } else {
    await run.keep?.(name, await readFile(full));
    await unlink(full);
  }
  track(run, name, 'deleted');
  return `${name} 삭제 완료`;
}

// Commands that only read, build or test run without asking; anything else (installs, deletes, network, chains,
// redirection) waits for the user's approval unless the session allowed all commands.
const testFile = /^(?:node|python3?|py)\s+(?:--?[\w-]+\s+)*(?![/\\]|[A-Za-z]:)[\w./\\-]*(?:\.(?:test|spec)\.[cm]?[jt]s|(?<=[\s/\\])test_[\w-]*\.py|_test\.py)(?:\s+[\w./=-]+)*$/iu;
const quickCheck = /^(?:node\s+(?:-e|-p|--eval|--print)|python3?\s+-c|py\s+-c)\s+\S/iu;
const checkSideEffects = /(writeFile|appendFile|unlink|rmSync|rmdir|\brm\(|renameSync|rename\(|copyFile|mkdir|child_process|\bexec|spawn|fork\(|process\.kill|\bfetch\(|https?\.|\bnet\.|require\(['"](?:http|https|net|dgram|child_process|cluster)['"]\)|os\.(?:remove|unlink|rmdir|system|rename)|shutil|subprocess|open\([^)]*['"][wax+]|urllib|requests\.|socket)/u;
const safeCommand = /^(?:ls|dir|pwd|mkdir|cat|type|head|tail|wc|echo|grep|rg|findstr|tree|which|where|stat|file|du|diff|sort|uniq|cut|node\s+(?:-v|--version|--test|--check)|python3?\s+(?:-V|--version|-m\s+(?:pytest|unittest|py_compile|compileall))|pytest|npm\s+(?:-v|--version|ls|test|t|run\s+(?:test|lint|build|typecheck|type-check|check|e2e|format:check)[\w:-]*)|pnpm\s+(?:test|run\s+(?:test|lint|build|typecheck)[\w:-]*)|yarn\s+(?:test|lint|build|typecheck)|npx\s+(?:--no-install\s+)?(?:playwright\s+test|tsc|eslint|vitest(?:\s+run)?|jest|prettier\s+--check)|go\s+(?:test|build|vet)|cargo\s+(?:test|build|check|clippy)|mvn\s+(?:-q\s+)?(?:test|compile|verify)|gradle\s+(?:test|build)|\.\/gradlew\s+(?:test|build)|gradlew(?:\.bat)?\s+(?:test|build)|dotnet\s+(?:test|build)|make\s+(?:test|check|build)?|git\s+(?:status|diff|log|show|branch|rev-parse|ls-files|blame|remote\s+-v))(?:\s|$)/iu;
const chained = /[;&|`<>]|\$\(|\n/u;
const forbidden = /(?:^|[\s;&|])(?:sudo|su|mkfs(?:\.\w+)?|shutdown|reboot|halt|poweroff|format\s+[a-z]:|diskpart|dd\s+if=)(?:\s|$)|rm\s+-[a-z]*r[a-z]*f?\s+(?:\/|~|\$HOME|\*)(?:\s|$)|:\(\)\s*\{|git\s+push\s+(?:-f|--force)/iu;
export function commandPolicy(command, trusted) {
  if (typeof command !== 'string' || !command.trim() || command.length > 2000) return {allowed: false, reason: '실행할 명령을 지정하세요.'};
  if (forbidden.test(command)) return {allowed: false, reason: '시스템을 바꾸거나 되돌릴 수 없는 명령은 실행하지 않습니다.'};
  if (trusted) return {allowed: true};
  const plain = command.replace(/\s+2>&1\s*$/u, '').trim();
  if (safeCommand.test(plain) && !chained.test(plain)) return {allowed: true};
  // A one-line check of the code (node -e/-p, python -c) runs directly like the project's tests do, unless it writes,
  // deletes, spawns processes or reaches the network.
  // Running a test file in the work folder is what node --test and pytest already do.
  if (testFile.test(plain) && !chained.test(plain) && !/(?:^|[\s/\\])\.\.[/\\]/u.test(plain)) return {allowed: true};
  // The code may span lines inside its quotes; outside them it must be the one command (no pipe, chain or redirect).
  const outside = plain.replace(/(["'])(?:\\[\s\S]|(?!\1)[\s\S])*\1/gu, '""');
  if (quickCheck.test(plain) && !checkSideEffects.test(plain) && !/`|\$\(/u.test(plain) && !/[\r\n]/u.test(outside) && !/(?:^|[^|])\|(?!\|)|;\s*\S|&&|>\s*\S|</u.test(outside))
    return {allowed: true};
  // Several commands that only read (find | wc, echo; ls, $(…)) run at once too.
  if (plain.split(/\r?\n/u).map(line => line.trim()).filter(Boolean).every(line => /^(?:#|::|rem\s)/iu.test(line) || readOnlyLine(line))) return {allowed: true};
  return {allowed: false, approval: true};
}

// A script an answer gave (```bash, ```powershell, ```cmd): how to run it on this computer, or why it cannot run.
export const scriptShells = /^(?:bash|sh|shell|zsh|powershell|pwsh|ps1|ps|cmd|bat|batch)$/iu;
export function scriptRunner(language, platform = process.platform) {
  const kind = /^(?:powershell|pwsh|ps1|ps)$/iu.test(language) ? 'powershell' : /^(?:cmd|bat|batch)$/iu.test(language) ? 'cmd' : 'sh';
  if (kind === 'powershell') return platform === 'win32'
    ? {kind, extension: '.ps1', run: file => ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file]]}
    : {kind, extension: '.ps1', run: file => ['pwsh', ['-NoProfile', '-NonInteractive', '-File', file]]};
  if (kind === 'cmd') return platform === 'win32'
    ? {kind, extension: '.cmd', run: file => ['cmd.exe', ['/d', '/c', file]]}
    : {kind, error: 'cmd 스크립트는 Windows에서만 실행합니다.'};
  // On Windows a shell script runs in Git Bash (bash on PATH) when it is installed.
  return {kind, extension: '.sh', run: file => ['bash', [file]]};
}
// A script line that only reads (listing, searching, counting, printing; pipes, && and $(…) between such commands,
// variables, loops) in bash or PowerShell. Anything that writes, moves, deletes, installs, downloads or redirects
// into a file is not.
const scriptWrites = /(?:^|[\s;|&({])(?:Remove-Item|Set-Content|Add-Content|Out-File|New-Item|Move-Item|Copy-Item|Rename-Item|Clear-Content|Set-Item|Start-Process|Stop-Process|Invoke-\w+|iex|Restart-\w+|rm|rmdir|del|erase|rd|mv|cp|move|copy|ren|rename|mkdir|md|touch|chmod|chown|ln|truncate|tee|curl|wget|scp|ssh|kill|pkill|npm\s+(?:i|install|ci|uninstall|publish)|pnpm\s+(?:add|install)|yarn\s+add|pip3?\s+install|git\s+(?:commit|push|pull|reset|checkout|clean|merge|rebase|stash|rm|mv))(?=\s|$|;|\))|>{1,2}(?!&\d)|`|\bsed\s+-i\b|-delete\b|-exec\b|\bxargs\s+(?!(?:wc|cat|grep|head|tail|ls)\b)/iu;
const readOnlyStatement = /^(?:if|then|else|elif|fi|for|do|done|while|until|case|esac|in|\{|\}|\(|\)|\[\[?|test|true|false|exit(?:\s+\d+)?|set\s+-[euxo]+|foreach|return|param|break|continue)(?:\s|$|\()/iu;
const readOnlyTool = /^(?:printf|sort|uniq|wc|head|tail|cut|awk|sed\s+-n|tr|basename|dirname|date|realpath|readlink|find|ls|cat|grep|echo|xargs|du|df|stat|file|tree|pwd|env|printenv|whoami|hostname|uname|node\s+-[ep]\b|python3?\s+-c\b|Get-\w+|Measure-Object|Select-Object|Select-String|Where-Object|Sort-Object|Group-Object|Format-(?:Table|List|Wide)|Test-Path|Write-(?:Output|Host)|Out-String|Out-Host|ConvertTo-Json|ConvertFrom-Json|ForEach-Object|Resolve-Path|Split-Path|Join-Path|Compare-Object|\$[\w:.]+|"|')/iu;
export function readOnlyLine(line) {
  if (scriptWrites.test(line)) return false;
  // Inline code (node -e, python -c) counts as reading only when it does not write, delete, spawn or reach the network.
  if (/(?:^|[\s;&|(])(?:node\s+(?:-e|-p|--eval|--print)|python3?\s+-c|py\s+-c)\s/iu.test(line) && checkSideEffects.test(line)) return false;
  const inner = [...line.matchAll(/\$\(([^()]*)\)/gu)].map(match => match[1]);
  const outer = line.replace(/\$\(([^()]*)\)/gu, 'X');
  return [outer, ...inner].every(part => part.split(/\|\||&&|\||;/u).map(segment => segment.trim()).filter(Boolean).every(segment => {
    const command = segment.replace(/^(?:[A-Za-z_]\w*=\S*\s*)+/u, '').replace(/^\$[\w:]+\s*[+-]?=\s*/u, '').replace(/^[{(]*\s*/u, '').trim();
    return !command || command === 'X' || readOnlyStatement.test(command) || safeCommand.test(command) || readOnlyTool.test(command);
  }));
}
/** The script's lines checked like the agent's commands: harmful ones never run; one that only reads runs at once;
 * anything else asks first. */
export function scriptPolicy(script, trusted) {
  const lines = String(script ?? '').split(/\r?\n/u).map(line => line.trim()).filter(line => line && !/^(?:#|::|rem\s|REM\s)/u.test(line));
  if (!lines.length) return {allowed: false, reason: '실행할 명령이 없습니다.'};
  for (const line of lines) {
    const policy = commandPolicy(line.replace(/^\$\s+/u, ''), trusted);
    if (!policy.allowed && !policy.approval) return policy;
  }
  if (trusted) return {allowed: true};
  return lines.every(line => readOnlyLine(line.replace(/^\$\s+/u, ''))) ? {allowed: true} : {allowed: false, approval: true};
}

// How long a Codex turn may run: to the end of its time, less a reserve for wrapping up when the user set a budget
// (15% of it, at most 5 minutes). Codex is stopped there and asked, in the same thread, to finish what is in progress,
// test it and report; that turn gets the rest and a minute more.
export function turnTimeout({total, used, budget, wrapped}) {
  const reserve = budget && !wrapped ? Math.min(5 * 60000, total * 0.15) : 0;
  return Math.max(30_000, total - reserve - used + (wrapped ? 60_000 : 0));
}

// Removes the folders `depth` levels below dir that were last changed before `before` (ms).
async function pruneFolders(dir, depth, before) {
  for (const entry of await readdir(dir, {withFileTypes: true}).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    if (depth > 1) { await pruneFolders(full, depth - 1, before); continue; }
    if ((await stat(full)).mtimeMs < before) await rm(full, {recursive: true, force: true});
  }
}

// A path Codex names (absolute, or relative to the work folder) as a work-folder name; null outside it.
function relativeTo(root, name) {
  const relative = path.relative(root, path.resolve(root, String(name ?? '')));
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative.split(path.sep).join('/') : null;
}

// The whole process group, even when the shell itself already exited (a command left running with &).
function killTree(child) {
  if (!child.pid) return;
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {windowsHide: true, stdio: 'ignore'});
    else process.kill(-child.pid, 'SIGKILL');
  } catch { try { child.kill('SIGKILL'); } catch {} }
}

// A command that runs a script file of the work folder (bash x.sh, ./x.sh, powershell -File x.ps1, node x.js, python x.py)
// is shown with that file's content, so the user sees what is running.
const scriptFile = /(?:^|[\s;&|])(?:(?:bash|sh|zsh|node|python3?|py|cmd(?:\.exe)?\s+\/c|call)\s+|(?:powershell(?:\.exe)?|pwsh)\s+(?:-\w+(?:\s+(?!-)[^\s-]\S*)?\s+)*?-File\s+|\.[\/\\]|&\s*)["']?([\w.\/\\-]+\.(?:sh|bash|zsh|ps1|cmd|bat|js|mjs|cjs|py))["']?/iu;
async function withScript(root, command) {
  const name = scriptFile.exec(command)?.[1];
  if (!name) return command;
  const target = await workPath(root, name).catch(() => null);
  const text = target && await readFile(target.full, 'utf8').catch(() => null);
  return text && text.length <= 20000 && !text.includes('\0') ? `${command}\n\n# ── ${target.name} ──\n${text.replace(/\s+$/u, '')}` : command;
}

// A trailing UTF-8 sequence the next chunk completes (a Korean character is 3 bytes and a pipe may cut it).
function incompleteTail(bytes) {
  for (let index = bytes.length - 1; index >= Math.max(0, bytes.length - 3); index--) {
    const byte = bytes[index];
    if ((byte & 0xc0) === 0x80) continue;
    const size = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
    return size > bytes.length - index ? bytes.subarray(index) : bytes.subarray(bytes.length);
  }
  return bytes.subarray(bytes.length);
}
/**
 * Command output as text, one decoder per stream: UTF-8 first, with a character split across chunks kept whole.
 * Output that is not UTF-8 (a Windows program writing in the console code page, CP949) is read in that code page from there on.
 */
export function outputDecoder(platform = process.platform) {
  const utf8 = new TextDecoder('utf-8', {fatal: true});
  let legacy = null, carry = Buffer.alloc(0);
  const decode = chunk => {
    if (legacy) return legacy.decode(chunk, {stream: true});
    const bytes = carry.length ? Buffer.concat([carry, chunk]) : chunk;
    try {
      const text = utf8.decode(chunk, {stream: true});
      carry = Buffer.from(incompleteTail(bytes));
      return text;
    } catch {
      legacy = new TextDecoder(platform === 'win32' ? 'euc-kr' : 'utf-8');
      return legacy.decode(bytes, {stream: true});
    }
  };
  decode.end = () => {
    if (legacy) return legacy.decode();
    try { return utf8.decode(); } catch { return '\ufffd'; }
  };
  return decode;
}
// cmd.exe on Windows switches its console to UTF-8 (code page 65001) before the command, so Korean output stays intact.
export function utf8Shell(command, platform = process.platform) {
  return platform === 'win32' ? 'chcp 65001>nul & ' + command : command;
}

/** Run a process and collect its output (head and tail kept). */
export function runProcess(file, args, {cwd, env, timeout, signal, shell = false, onOutput}) {
  return new Promise(resolve => {
    const started = Date.now();
    let all = '', head = '', tail = '', total = 0, overflow = false, timedOut = false, settled = false;
    const child = spawn(shell ? utf8Shell(file) : file, args, {cwd, env, shell, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe']});
    // The agent's commands, tests and builds run below normal priority, so the PC stays responsive meanwhile.
    gentle(child);
    const take = text => {
      if (!text) return;
      total += text.length;
      if (!overflow) {
        all += text;
        if (all.length > 18000) { overflow = true; head = all.slice(0, 6000); tail = all.slice(-12000); all = ''; }
      } else tail = (tail + text).slice(-12000);
      onOutput?.((overflow ? tail : all).slice(-3000));
    };
    const streams = [child.stdout, child.stderr].map(stream => {
      const decode = outputDecoder();
      stream.on('data', chunk => take(decode(chunk)));
      return decode;
    });
    const finish = (code, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      for (const decode of streams) take(decode.end());
      const output = overflow ? head + `\n… (${total - 18000}자 생략) …\n` + tail : all;
      resolve({code, output: output.replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, ''), timedOut, seconds: Math.round((Date.now() - started) / 100) / 10, error});
    };
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeout);
    const abort = () => killTree(child);
    signal?.addEventListener('abort', abort, {once: true});
    child.on('error', error => finish(null, error.message));
    child.on('close', code => finish(code));
  });
}

function runtimePath() {
  // The bundled runtime next to the app (.snc-tools/runtime/node) comes first, so node/npm work offline.
  const candidates = [path.resolve(here, '..', '.snc-tools', 'runtime', 'node', 'bin'), path.resolve(here, '..', '.snc-tools', 'runtime', 'node'),
    path.resolve(here, '..', '..', '.snc-tools', 'runtime', 'node', 'bin'), path.resolve(here, '..', '..', '.snc-tools', 'runtime', 'node')];
  return candidates.filter(candidate => existsSync(path.join(candidate, process.platform === 'win32' ? 'node.exe' : 'node')));
}
const environmentNames = ['PATH','Path','HOME','USERPROFILE','SystemRoot','SYSTEMROOT','WINDIR','ProgramData','ProgramFiles','ProgramFiles(x86)',
  'TEMP','TMP','TMPDIR','LANG','LC_ALL','LC_CTYPE','COMSPEC','PATHEXT','APPDATA','LOCALAPPDATA','HOMEDRIVE','HOMEPATH','JAVA_HOME',
  'GOPATH','GOROOT','CARGO_HOME','RUSTUP_HOME','PYTHONPATH','VIRTUAL_ENV','NVM_DIR','SHELL','USER','USERNAME','LOGNAME','XDG_RUNTIME_DIR','DISPLAY',
  'HTTP_PROXY','HTTPS_PROXY','NO_PROXY','http_proxy','https_proxy','no_proxy','NODE_EXTRA_CA_CERTS','SSL_CERT_FILE'];
/** The environment for commands: ordinary OS settings only, never the app's keys, plus the bundled runtime and E2E modules. */
export function commandEnvironment(extra = {}) {
  const env = Object.fromEntries(environmentNames.filter(name => typeof process.env[name] === 'string').map(name => [name, process.env[name]]));
  const key = Object.hasOwn(env, 'Path') && !Object.hasOwn(env, 'PATH') ? 'Path' : 'PATH';
  env[key] = [...runtimePath(), env[key] ?? ''].filter(Boolean).join(path.delimiter);
  // Python writes UTF-8 to the pipe on Windows too (it would use the console code page otherwise).
  return {...env, CI: '1', FORCE_COLOR: '0', PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', NODE_PATH: [path.join(here, 'e2e-modules'), path.join(here, 'node_modules')].join(path.delimiter),
    // ES module projects resolve 'snc-e2e' (and the bundled Playwright) through a resolution hook.
    NODE_OPTIONS: '--import=' + registerHooks,
    // Python Playwright connects to the work browser too (e2e-modules/python/sitecustomize.py).
    PYTHONPATH: [path.join(here, 'e2e-modules', 'python'), env.PYTHONPATH ?? ''].filter(Boolean).join(path.delimiter),
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1', ...extra};
}

// Browser work happens only in the app's work browser: a command that would open the system browser (start,
// xdg-open, open, explorer, Start-Process, python -m webbrowser, chrome/msedge/firefox …) is not run.
const browserOpeners = /^(?:cmd(?:\.exe)?\s+\/[ck]\s+)?(?:start(?:\s+""|\s+\/(?:b|min|max|wait))*(?:\s+(?:chrome|msedge|firefox|iexplore)(?:\.exe)?)?|explorer(?:\.exe)?|xdg-open|gio\s+open|sensible-browser|x-www-browser|www-browser|open(?:\s+-a\s+(?:"[^"]+"|\S+))?|rundll32(?:\.exe)?\s+url\.dll,\s*FileProtocolHandler|(?:powershell(?:\.exe)?|pwsh)(?:\s+-\w+)*\s+(?:-c(?:ommand)?\s+)?["']?start-process|start-process|py(?:thon3?)?\s+-m\s+webbrowser(?:\s+-[nt])?|(?:"[^"]*(?:chrome|msedge|firefox|chromium)[^"]*"|\S*(?:google-chrome(?:-stable)?|chromium(?:-browser)?|chrome|msedge|microsoft-edge|firefox)(?:\.exe)?))(?=\s|$)/iu;
export function systemBrowserCommand(command) {
  const parts = String(command ?? '').split(/&&|\|\||;|\n|(?<![>&])&(?![>&])|\|/u).map(part => part.trim()).filter(Boolean);
  for (const part of parts) {
    const opener = browserOpeners.exec(part);
    if (!opener) continue;
    // "open" and "start" are browsers only for an address or a web page (open file.txt, start npm … stay commands).
    const rest = part.slice(opener[0].length).trim();
    const url = /(?:^|\s)["']?(https?:\/\/[^\s"']+)/iu.exec(rest)?.[1] ?? null;
    if (/^(?:open|start(?:\s+[^c]\S*)*)$/iu.test(opener[0].trim()) && !url && !/\.html?(?:["'\s]|$)/iu.test(rest)) continue;
    return {part, url, only: parts.length === 1};
  }
  // Playwright's own windows: codegen, open, the UI mode and the inspector (--ui, --debug, PWDEBUG).
  const own = parts.find(part => /^(?:npx\s+(?:--no-install\s+|-y\s+)?)?playwright\s+(?:open|codegen|cr|ff|wk|show-trace)\b|\bplaywright\s+test\b.*\s--(?:ui|debug)\b|\bPWDEBUG=/iu.test(part));
  return own ? {part: own, url: null, only: false} : null;
}
const browserCommand = /playwright|puppeteer|selenium|webdriver|cypress|snc-e2e|\be2e\b|chrom|browser|headless/iu;

const mimeTypes = {'.html':'text/html; charset=utf-8','.htm':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml',
  '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.ico':'image/x-icon',
  '.woff2':'font/woff2','.woff':'font/woff','.txt':'text/plain; charset=utf-8','.map':'application/json','.wasm':'application/wasm'};
/** A static file server for a folder of the work folder on 127.0.0.1 (for E2E tests and the work browser). */
export function staticServer(root, folder) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://local').pathname);
      let {full} = await workPath(root, path.relative(root, path.join(folder, pathname)) || '.');
      let info = await stat(full).catch(() => null);
      if (info?.isDirectory()) { full = path.join(full, 'index.html'); info = await stat(full).catch(() => null); }
      if (!info?.isFile()) { response.writeHead(404, {'Content-Type': 'text/plain; charset=utf-8'}).end('Not found'); return; }
      response.writeHead(200, {'Content-Type': mimeTypes[path.extname(full).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-store'});
      response.end(request.method === 'HEAD' ? undefined : await readFile(full));
    } catch { response.writeHead(403, {'Content-Type': 'text/plain; charset=utf-8'}).end('Forbidden'); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({folder, server, url: `http://127.0.0.1:${server.address().port}/`,
      close: () => new Promise(done => { server.close(done); server.closeAllConnections(); })}));
  });
}

/** A command left running (a dev server): its first output is returned once it settles or says it is ready. */
async function startService(run, command, cwd, env) {
  const child = spawn(utf8Shell(command), [], {cwd, env, shell: true, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe']});
  gentle(child);
  const service = {id: run.services.length + 1, command, child, output: ''};
  run.services.push(service);
  for (const stream of [child.stdout, child.stderr]) {
    const decode = outputDecoder();
    stream.on('data', chunk => { service.output = (service.output + decode(chunk).replace(/\x1b\[[0-9;?]*[A-Za-z]/gu, '')).slice(-20000); });
  }
  child.on('error', error => { service.output += '\n' + error.message; });
  for (let waited = 0; waited < 15000 && child.exitCode === null; waited += 250) {
    await new Promise(resolve => setTimeout(resolve, 250));
    if (/(?:listening|ready|started|running at|server running|compiled|localhost:\d+|127\.0\.0\.1:\d+|https?:\/\/)/iu.test(service.output) && waited >= 1000) break;
  }
  const state = child.exitCode === null ? '백그라운드에서 실행 중' : '종료됨 (종료 코드 ' + child.exitCode + ')';
  return `#${service.id} ${command} · ${state}\n${service.output.slice(-6000) || '(아직 출력 없음)'}`;
}

const registerHooks = new URL('./e2e-modules/register.mjs', import.meta.url).href;
const configNames = ['playwright.config.ts','playwright.config.js','playwright.config.mjs','playwright.config.cjs'];

/** A change that only adds a few lines: no line removed or changed, no file deleted. */
export function smallAddition(diff, changes = []) {
  if (!diff || changes.some(change => change.kind === 'deleted')) return false;
  const lines = diff.split('\n');
  const added = lines.filter(line => line.startsWith('+') && !line.startsWith('+++')).length;
  return added > 0 && added <= 30 && !lines.some(line => line.startsWith('-') && !line.startsWith('---'));
}

/** A change that takes something out: a deleted file, or more than a few removed or changed lines. */
export function removes(diff, changes = [], allowed = 0) {
  return changes.some(change => change.kind === 'deleted') ||
    String(diff ?? '').split('\n').filter(line => line.startsWith('-') && !line.startsWith('---')).length > allowed;
}

/** A unified-style diff body: changed lines with - and +, two unchanged lines of context around them, … between. */
// The line numbers of after that before does not have (each line of before used once): the lines a change added.
export function addedLines(before, after) {
  const left = new Map();
  for (const line of String(before ?? '').split(/\r?\n/u)) left.set(line.trim(), (left.get(line.trim()) ?? 0) + 1);
  const added = new Set();
  String(after ?? '').split(/\r?\n/u).forEach((line, index) => {
    const count = left.get(line.trim()) ?? 0;
    if (count) left.set(line.trim(), count - 1); else added.add(index + 1);
  });
  return added;
}

// A program on PATH (with Windows' executable extensions), without running it.
async function onPath(name) {
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  for (const folder of String(process.env.PATH ?? '').split(path.delimiter).filter(Boolean))
    for (const extension of extensions)
      if (await stat(path.join(folder, name + extension)).then(info => info.isFile(), () => false)) return true;
  return false;
}

// A Python project's own test command: pytest when the project is set up for it and it is installed, unittest
// discovery when its tests are unittest tests (run from the folder, so the package imports), otherwise none.
export async function pythonTest(root, files) {
  files ??= await projectFiles(root, root, 5000).catch(() => []);
  const tests = files.filter(name => /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py$/u.test(name)).slice(0, 20);
  if (!tests.length) return null;
  const python = process.platform === 'win32' ? 'python' : 'python3';
  if (!await onPath(python)) return null;
  const pyproject = await readFile(path.join(root, 'pyproject.toml'), 'utf8').catch(() => '');
  const configured = files.some(name => /(?:^|\/)(?:conftest\.py|pytest\.ini)$/u.test(name)) || /\[tool\.pytest/u.test(pyproject);
  const bodies = await Promise.all(tests.map(name => readFile(path.join(root, name), 'utf8').catch(() => '')));
  if (bodies.every(body => /\bunittest\b/u.test(body))) return `${python} -m unittest discover -q`;
  if (configured || bodies.some(body => /\bpytest\b/u.test(body))) {
    const found = await runProcess(python, ['-c', 'import pytest'], {cwd: root, timeout: 15_000}).catch(() => ({code: 1}));
    if (found.code === 0) return `${python} -m pytest -q`;
  }
  return null;
}

// The files a write, edit or patch action changes (as given; resolved against the work folder later).
function actionTargets(action) {
  if (['write', 'edit'].includes(action.action) && typeof action.path === 'string') return [action.path];
  if (action.action === 'patch') { try { return parsePatch(action.patch).filter(file => file.kind !== 'delete').map(file => file.path); } catch { return []; } }
  return [];
}

export function lineDiff(before, after, context = 2) {
  const rows = [];
  for (const group of compareLines(before, after).groups ?? []) {
    const mark = group.kind === 'removed' ? '-' : group.kind === 'added' ? '+' : ' ';
    for (const value of group.values) rows.push(mark + value);
  }
  const keep = rows.map((row, index) => row[0] !== ' ' || rows.slice(Math.max(0, index - context), index + context + 1).some(near => near[0] !== ' '));
  const out = [];
  rows.forEach((row, index) => { if (keep[index]) out.push(row); else if (keep[index - 1]) out.push('…'); });
  return out.join('\n');
}

// projectMap(folder): the analysed file and resource maps of the project that holds the folder, as a summary
// ({brief}) or null (project-maps.mjs briefForFolder).
// knowledge: the 지식 뱅크 (skills, workflows, 업무·직원·프로젝트 documents, the user's records) as {search(query), read(kind, id)}.
export function createWorkAgent({directory, account = () => '', browser, browserAgent, folderOf, projectMap = async () => null, knowledge = null, retries = 4, retryDelay = 8000}) {
  const runs = new Map();
  const trusted = new Set();
  const mouseSwarm = browserAgent ? createMouseSwarm({browser, browserAgent}) : null;
  let loaded;
  const storeFile = () => path.join(directory, createHash('sha256').update(account() || 'local').digest('hex').slice(0, 32) + '.json');

  async function history() {
    const file = storeFile();
    if (loaded?.file === file) return loaded.runs;
    let saved = [];
    try { saved = JSON.parse(await readFile(file, 'utf8')).runs ?? []; } catch {}
    loaded = {file, runs: saved.filter(run => run && typeof run.id === 'string')};
    return loaded.runs;
  }
  let writing = Promise.resolve();
  function persist(run) {
    writing = writing.then(async () => {
      const list = await history();
      const record = visible(run, true);
      const index = list.findIndex(item => item.id === run.id);
      if (index >= 0) list[index] = record; else list.push(record);
      // The newest 60 runs, 12 per session.
      const perSession = new Map();
      loaded.runs = list.slice().reverse().filter(item => {
        const count = (perSession.get(item.sessionId) ?? 0) + 1;
        perSession.set(item.sessionId, count);
        return count <= 12;
      }).slice(0, 60).reverse();
      await mkdir(directory, {recursive: true, mode: 0o700});
      const kept = new Set(loaded.runs.map(item => item.id));
      for (const item of list) if (!kept.has(item.id)) await rm(path.join(directory, 'backups', item.id), {recursive: true, force: true}).catch(() => {});
      const temporary = loaded.file + '.' + randomUUID().slice(0, 8) + '.tmp';
      await writeFile(temporary, JSON.stringify({runs: loaded.runs}), {mode: 0o600});
      await rename(temporary, loaded.file);
    }).catch(() => {});
    return writing;
  }

  function visible(run, stored = false) {
    const {controller, connection, approvals, live, keep, notes, servers, services, child, settled, integrations, trustedConnections, preexisting, swarm, ...rest} = run;
    const steps = rest.steps.map(step => ({...step, output: stored ? clip(step.output, 2500, 1500) : clip(step.output, 6000, 2000)}));
    if (stored) return {...rest, steps};
    // A run counts as finished once its record (with what 되돌리기 needs) is saved.
    // The swarm's live pictures are shown while it runs and never stored.
    return {...rest, steps, live: live ?? '', ...(swarm ? {swarm} : {}), ...(rest.status !== 'RUNNING' && !settled ? {status: 'RUNNING'} : {})};
  }

  // The address of the folder served last (serve): E2E tests open pages by relative path against it.
  const baseAddress = run => run.servers?.length ? {SNC_BASE_URL: run.servers.at(-1).url} : {};

  // The project's own test command, run once more when the work is reported done (as a careful engineer would).
  async function projectTest(root) {
    const scripts = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8').catch(() => '{}') || '{}')?.scripts ?? {};
    if (typeof scripts.test === 'string' && !/no test specified/u.test(scripts.test)) return 'npm test';
    return pythonTest(root);
  }

  async function ensureBrowser() {
    const overview = await browser('status', {});
    let entry = overview.browsers?.find(item => item.endpoint);
    if (!entry) {
      const started = await browser('start', {});
      entry = started.browsers?.find(item => item.id === started.selected) ?? started.browsers?.at(-1);
    }
    if (!entry?.endpoint) throw new Error('작업 브라우저를 열지 못했습니다.');
    return entry;
  }

  // The work browser when one is open, without starting it.
  async function openBrowser() {
    try { return (await browser('status', {})).browsers?.find(item => item.endpoint) ?? null; } catch { return null; }
  }
  // A test or script run of a project that uses a browser library (Playwright, Puppeteer, Selenium).
  async function drivesBrowser(root, command) {
    if (!/^(?:npm|npx|pnpm|yarn|bun|node|deno|pytest|python3?|py|uv|poetry)\b/iu.test(command.trim())) return false;
    for (const name of ['package.json', 'requirements.txt', 'requirements-dev.txt', 'pyproject.toml']) {
      const text = await readFile(path.join(root, name), 'utf8').catch(() => '');
      if (/playwright|puppeteer|selenium/iu.test(text)) return true;
    }
    return false;
  }

  async function e2e(run, root, input) {
    const entry = await ensureBrowser();
    const own = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
    let cli = own;
    if (!existsSync(own)) {
      try { cli = createRequire(import.meta.url).resolve('@playwright/test/cli'); }
      catch { throw new Error('이 PC에서 Playwright를 찾지 못했습니다. 프로젝트에 @playwright/test를 설치(npm i -D @playwright/test)하거나 SNC 앱의 개발 도구(npm install)를 준비하세요.'); }
    }
    let config = input.config ? (await workPath(root, String(input.config))).full : configNames.map(name => path.join(root, name)).find(file => existsSync(file));
    let scratch;
    if (!config) {
      scratch = await mkdtemp(path.join(os.tmpdir(), 'snc-e2e-'));
      config = path.join(scratch, 'playwright.config.cjs');
      await writeFile(config, `module.exports = ${JSON.stringify({testDir: root, outputDir: path.join(scratch, 'results'), workers: 1, timeout: 30000,
        testMatch: ['**/e2e/**/*.@(spec|test).@(js|mjs|cjs|ts)', '**/tests/**/*.e2e.@(js|mjs|cjs|ts)', '**/*.e2e.@(js|mjs|cjs|ts)', '**/*.spec.@(js|mjs|cjs|ts)'],
        testIgnore: ['**/node_modules/**', '**/.git/**'], ...(input.baseURL || run.servers.length ? {use: {baseURL: String(input.baseURL || run.servers.at(-1).url)}} : {})}, null, 1)};\n`);
    }
    const args = ['--import', registerHooks, cli, 'test', '--config', config, '--reporter=line', '--workers=1'];
    if (input.spec) args.push((await workPath(root, String(input.spec))).name);
    if (input.grep) args.push('--grep', String(input.grep));
    if (Array.isArray(input.extra)) args.push(...input.extra);
    try {
      const result = await runProcess(process.execPath, args, {cwd: root, timeout: Math.min(600, Math.max(30, Number(input.timeout) || 300)) * 1000,
        signal: run.controller.signal, env: commandEnvironment({ELECTRON_RUN_AS_NODE: '1', SNC_BROWSER_CDP: entry.endpoint, SNC_E2E_SLOW_MO: '0', ...baseAddress(run)}),
        onOutput: text => { run.live = text; }});
      return result;
    } finally { if (scratch) await rm(scratch, {recursive: true, force: true}).catch(() => {}); }
  }

  async function browserTask(run, task) {
    if (!task.trim()) throw new Error('브라우저에서 할 일을 지정하세요.');
    const entry = await ensureBrowser();
    const {id} = browserAgent.start({browserId: entry.id, goal: task, connection: run.connection});
    const abort = () => browserAgent.stop({id});
    run.controller.signal.addEventListener('abort', abort, {once: true});
    try {
      for (;;) {
        await new Promise(resolve => setTimeout(resolve, 800));
        const state = browserAgent.status({id});
        run.live = (state.steps ?? []).map(step => `${step.step}. ${step.label} → ${step.outcome ?? '진행 중'}`).join('\n');
        if (state.status !== 'RUNNING') {
          const steps = (state.steps ?? []).map(step => `${step.step}. ${step.label} (${step.title || step.url}) → ${step.outcome ?? ''}`).join('\n');
          if (state.status === 'FAILED') throw new Error('브라우저 작업 실패: ' + state.error + (steps ? '\n' + steps : ''));
          return `결과: ${state.result ?? 'info'}\n${state.summary ?? ''}\n\n단계:\n${steps}`;
        }
      }
    } finally { run.controller.signal.removeEventListener('abort', abort); }
  }

  // Mouse swarm: independent browser parts at once, each agent in its own tab with its own cursor. The console
  // shows each agent's live picture (run.swarm) while it runs; the record keeps the report only.
  async function swarmTask(run, tasks) {
    const list = swarmTasks(tasks);
    if (!mouseSwarm) throw new Error('작업 브라우저 에이전트를 사용할 수 없습니다.');
    const entry = await ensureBrowser();
    const {id} = await mouseSwarm.start({browserId: entry.id, tasks: list, connection: run.connection});
    const abort = () => mouseSwarm.stop({id});
    run.controller.signal.addEventListener('abort', abort, {once: true});
    try {
      for (;;) {
        await new Promise(resolve => setTimeout(resolve, 800));
        const state = mouseSwarm.status({id});
        run.swarm = state.agents.map(({history, task, ...agent}) => ({...agent, task: task.slice(0, 200)}));
        run.live = state.agents.map(agent => `[${agent.name}] ${agent.label || '시작 중'}`).join('\n');
        if (state.status !== 'RUNNING') {
          if (state.agents.every(agent => agent.status === 'FAILED')) throw new Error(swarmReport(state));
          return swarmReport(state);
        }
      }
    } finally {
      run.controller.signal.removeEventListener('abort', abort);
      run.swarm = null;
    }
  }

  function waitApproval(run, request) {
    return new Promise(resolve => {
      run.pending = request;
      run.phase = 'APPROVAL';
      run.approvals = decision => { run.pending = null; run.approvals = null; resolve(decision); };
      run.controller.signal.addEventListener('abort', () => run.approvals?.('deny'), {once: true});
    });
  }

  async function act(run, root, action) {
    switch (action.action) {
      case 'plan': {
        // A goal keeps its success criteria; the model's own checklist is its work plan (todo).
        const key = run.criteria ? 'todo' : 'plan';
        // Numbering the model adds ("1.", "[0]", "작업 2:") is dropped: the list itself shows the order.
        const clean = text => String(text).replace(/^\s*(?:[-*]\s*)?(?:\[[ xX✓]?\]\s*)?(?:\[\d+\]\s*)?(?:(?:작업|단계|step)\s*\d+\s*[.):]?\s*)?(?:\d+[.)]\s*)?(?:\[[ xX✓]?\]\s*)?/iu, '').trim().slice(0, 200);
        const raw = Array.isArray(action.steps) ? action.steps : [];
        const steps = raw.map(step => clean(typeof step === 'object' && step ? step.title ?? step.step ?? step.text ?? step.task ?? JSON.stringify(step) : step)).filter(Boolean).slice(0, 20);
        const done = new Set((Array.isArray(action.done) ? action.done : []).map(Number));
        raw.forEach((step, index) => {
          if ((step && typeof step === 'object' && /done|complete|완료/iu.test(String(step.status ?? step.state ?? ''))) || /^\s*(?:[-*]\s*)?(?:\d+[.)]\s*)?\[[xX✓]\]/u.test(String(step))) done.add(index);
        });
        const list = steps.length ? steps.map(title => ({title, done: false})) : run[key] ?? [];
        run[key] = list.map((item, index) => ({...item, done: done.has(index) || (Boolean(item.done) && !steps.length)}));
        return (key === 'todo' ? '작업 계획을 기록했습니다 (성공 기준은 그대로).\n' : '계획을 기록했습니다.\n') +
          run[key].map((item, index) => `${item.done ? '[x]' : '[ ]'} ${index}. ${item.title}`).join('\n');
      }
      case 'batch': {
        // The files share the room one result has, each ending at a whole line.
        const share = Math.max(3000, Math.floor(readRoom(run) / action.items.length));
        const parts = await Promise.all(action.items.map(item => (item.action === 'read' ? readText(root, item, share) : act(run, root, item))
          .then(text => text, error => '실패: ' + error.message)));
        return action.items.map((item, index) => `### ${describe(item)}\n${item.action === 'read' ? parts[index] : clip(parts[index], share)}`).join('\n\n');
      }
      case 'list': return listFolder(root, action);
      case 'read': {
        const room = readRoom(run);
        const text = await readText(root, action, room);
        // A source file comes with its test (and a test with its source) the first time, when both fit: the model
        // would read it next.
        const name = /^(.+?) \(\d+줄\)\n/u.exec(text)?.[1];
        run.related ??= new Set();
        if (!name || run.related.has(name)) return text;
        run.related.add(name);
        const other = await relatedFile(root, name).catch(() => null);
        if (!other || run.related.has(other)) return text;
        const extra = await readText(root, {path: other}, room - text.length).catch(() => '');
        if (!/^.+? \(\d+줄\)\n/u.test(extra) || text.length + extra.length > room) return text + `\n관련 파일: ${other} (필요하면 읽으세요)`;
        run.related.add(other);
        return text + '\n### 관련 파일 (함께 읽음) · ' + extra;
      }
      case 'search': return searchFolder(root, action);
      case 'write': {
        if (!action.path) throw new Error('저장할 경로(path)를 지정하세요.');
        const saved = await writeText(root, run, action.path, action.content);
        return `${saved.name} ${saved.before ? '덮어씀' : '새로 만듦'} (${saved.lines}줄)`;
      }
      case 'edit': return editText(root, run, action);
      case 'patch': return applyPatch(root, run, action.patch);
      case 'delete': return deletePath(root, run, action);
      case 'run': {
        // Commands already run in the work folder: a leading "cd <folder inside it> &&" becomes the working directory.
        let cwd = root;
        const moved = /^\s*cd\s+(?:\/d\s+)?("[^"]+"|'[^']+'|[^\s&;|]+)\s*(?:&&|;)\s*/iu.exec(action.command);
        if (moved) {
          const target = await workPath(root, path.relative(root, path.resolve(root, moved[1].replace(/^["']|["']$/gu, ''))) || '.').catch(() => null);
          if (target && (await stat(target.full).catch(() => null))?.isDirectory()) { cwd = target.full; action.command = action.command.slice(moved[0].length); }
        }
        const trailing = /^(?:nohup\s+)?([\s\S]*?)\s*(?:>\s*\S+\s*)?(?:2>&1\s*)?&\s*$/u.exec(action.command);
        if (trailing && !/&&\s*$/u.test(action.command)) { action.command = trailing[1]; action.background = true; }
        const policy = commandPolicy(action.command, trusted.has(run.sessionId));
        if (!policy.allowed && !policy.approval) throw new Error(policy.reason);
        if (!policy.allowed) {
          const decision = await waitApproval(run, {kind: 'run', command: action.command});
          run.phase = 'ACTING';
          if (decision === 'always') trusted.add(run.sessionId);
          if (decision === 'deny') throw new Error('사용자가 이 명령의 실행을 허용하지 않았습니다. 다른 방법을 쓰거나 필요한 이유를 done/ask로 알리세요.');
        }
        // "npx playwright test …" in a project without its own Playwright runs the bundled one in the work browser
        // (npx would download another version, which cannot load the tests).
        const playwright = /^npx\s+(?:--no-install\s+|-y\s+)?playwright\s+test\b([^&|;<>`$]*)$/iu.exec(action.command.trim());
        if (playwright && !existsSync(path.join(root, 'node_modules', '@playwright', 'test'))) {
          const words = [...playwright[1].matchAll(/"([^"]*)"|'([^']*)'|(\S+)/gu)].map(match => match[1] ?? match[2] ?? match[3]);
          const config = words.findIndex(word => word === '--config' || word === '-c');
          const inline = words.find(word => word.startsWith('--config='));
          const extra = words.filter((word, index) => (config < 0 || (index !== config && index !== config + 1)) && word !== inline && !/^--(?:reporter|workers)(?:=|$)/u.test(word));
          const chosen = inline?.slice(9) ?? (config >= 0 ? words[config + 1] : undefined);
          const result = await e2e(run, root, {extra, ...(chosen ? {config: chosen} : {})});
          noteCheck(run, action.command, result.code, result.output);
          return `(앱에 포함된 Playwright로 작업 브라우저에서 실행) 종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과)' : ''} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
        }
        const opener = systemBrowserCommand(action.command);
        if (opener) {
          if (!opener.only || !opener.url)
            throw new Error(`앱 밖의 브라우저는 열지 않습니다(${opener.part.slice(0, 80)}). 브라우저 확인은 앱의 작업 브라우저에서 합니다: 페이지는 browser 작업, 테스트는 e2e, 정적 폴더는 serve로 띄운 뒤 그 주소를 쓰세요.`);
          const target = await ensureBrowser();
          await browser('act', {browserId: target.id, kind: 'navigate', url: opener.url});
          return `시스템 브라우저 대신 앱의 작업 브라우저에서 ${opener.url} 을(를) 열었습니다. 화면 확인·조작은 browser 작업으로 하세요.`;
        }
        // Commands that may drive a browser get the work browser's address (their Playwright connects to it, see
        // e2e-modules/work-browser-only.cjs); others get it when the work browser is already open.
        const install = /^\S+\s+(?:install|i|ci|add|uninstall|remove)\b|^pip3?\s|-m\s+pip\b/iu.test(action.command.trim());
        const entry = !install && (browserCommand.test(action.command) || await drivesBrowser(root, action.command))
          ? await ensureBrowser().catch(() => null) : await openBrowser();
        if (action.background) return startService(run, action.command, cwd, commandEnvironment(entry ? {SNC_BROWSER_CDP: entry.endpoint, ...baseAddress(run)} : {}));
        const result = await runProcess(action.command, [], {cwd, shell: true, signal: run.controller.signal,
          timeout: Math.min(900, Math.max(5, Number(action.timeout) || 180)) * 1000,
          env: commandEnvironment(entry ? {SNC_BROWSER_CDP: entry.endpoint, ...baseAddress(run)} : {}), onOutput: text => { run.live = text; }});
        noteCheck(run, action.command, result.code, result.output);
        return `종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과로 중단)' : ''}${result.error ? ' · ' + result.error : ''} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
      }
      case 'e2e': {
        const result = await e2e(run, root, action);
        noteCheck(run, 'e2e ' + (action.spec ?? ''), result.code, result.output);
        return `Playwright 종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과)' : ''} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
      }
      case 'browser': return browserTask(run, action.task ?? '');
      case 'swarm': return swarmTask(run, action.tasks);
      case 'serve': {
        const {full, name} = await workPath(root, action.path || '.');
        if (!(await stat(full).catch(() => null))?.isDirectory()) throw new Error('제공할 폴더가 없습니다: ' + name);
        const existing = run.servers.find(server => server.folder === full);
        if (existing) return `이미 제공 중입니다: ${existing.url}`;
        const server = await staticServer(root, full);
        run.servers.push(server);
        return `${name}/ 폴더를 ${server.url} 에서 제공합니다 (작업이 끝나면 닫힘). 예: ${server.url}index.html\nE2E 테스트의 baseURL이 이 주소로 정해집니다: page.goto('/index.html')처럼 상대 경로를 쓰세요 (포트를 코드에 적지 마세요).`;
      }
      case 'service': {
        const service = run.services.find(item => item.id === Number(action.id)) ?? (run.services.length === 1 ? run.services[0] : null);
        if (!service) throw new Error('백그라운드 명령 번호를 확인하세요: ' + run.services.map(item => `#${item.id} ${item.command}`).join(', '));
        if (action.stop) { killTree(service.child); return `#${service.id} 중지했습니다.`; }
        return `#${service.id} ${service.command} · ${service.child.exitCode === null ? '실행 중' : '종료 코드 ' + service.child.exitCode}\n${service.output.slice(-6000) || '(출력 없음)'}`;
      }
      // The 지식 뱅크: search it, then read a document it found.
      case 'knowledge': {
        if (!knowledge) throw new Error('이 실행에서는 지식 뱅크를 쓸 수 없습니다.');
        const query = String(action.query ?? '').trim();
        if (!query) throw new Error('query를 지정하세요.');
        const {results = []} = await knowledge.search(query.slice(0, 500)) ?? {};
        if (!results.length) return '지식 뱅크에서 찾은 문서가 없습니다.';
        return results.map((item, index) => `${index + 1}. ${item.title} (kind: ${item.kind}, id: ${item.id})\n   ${String(item.abstract ?? '').replace(/\s+/gu, ' ').slice(0, 400)}` +
          (item.related?.length ? `\n   관련: ${item.related.map(other => `${other.title} (${other.kind}/${other.id})`).join(', ')}` : '')).join('\n');
      }
      case 'document': {
        if (!knowledge) throw new Error('이 실행에서는 지식 뱅크를 쓸 수 없습니다.');
        const document = await knowledge.read(String(action.kind ?? ''), String(action.id ?? ''));
        if (!document) throw new Error('문서를 찾지 못했습니다. search_knowledge의 kind와 id를 그대로 쓰세요.');
        if (typeof document === 'string') return document;
        return [document.title ? '# ' + document.title : '', document.content ?? document.body ?? document.text ?? JSON.stringify(document)].filter(Boolean).join('\n\n');
      }
      // The user's API/MCP connections (설정 › 연결), as in chat: lookups run at once, a call that may change data waits
      // for the user's approval.
      case 'connections': {
        if (!run.integrations) throw new Error('이 실행에서는 외부 연결을 쓸 수 없습니다.');
        const list = await run.integrations.list();
        if (!list.length) return '등록되어 사용 중인 외부 연결이 없습니다 (설정 › 연결).';
        return list.map(item => `- ${item.name}: ${item.protocol.toUpperCase()}${item.method ? ' ' + item.method : ''}${item.tool ? ' 도구 ' + item.tool : ''} · ${item.mode === 'auto' ? '자동(요청을 말로 전달)' : '수동(args로 파라미터 지정)'} · ${item.url}${item.params.length ? ' · 파라미터: ' + item.params.join(', ') : ''}${item.writes ? ' · 데이터를 바꿀 수 있어 승인 필요' : ''}`).join('\n');
      }
      case 'connection': {
        if (!run.integrations) throw new Error('이 실행에서는 외부 연결을 쓸 수 없습니다.');
        const name = String(action.name ?? '').trim();
        if (!name) throw new Error('연결 이름을 지정하세요 (connections로 목록 확인).');
        if (await run.integrations.writes(name) && !run.trustedConnections?.has(name)) {
          const decision = await waitApproval(run, {kind: 'connection', command: `${name}: ${String(action.request ?? '').slice(0, 300)}${action.args ? ' ' + JSON.stringify(action.args).slice(0, 300) : ''}`});
          run.phase = 'ACTING';
          if (decision === 'always') (run.trustedConnections ??= new Set()).add(name);
          if (decision === 'deny') throw new Error('사용자가 이 연결 호출을 허용하지 않았습니다.');
        }
        const result = await run.integrations.call({name, request: action.request ?? run.goal, args: action.args}, run.controller.signal);
        return `${result.ok ? '성공' : '실패'}${result.status ? ' · HTTP ' + result.status : ''} · ${result.name ?? name}\n${result.text ?? ''}${result.truncated ? '\n(일부만 표시)' : ''}`;
      }
      default: throw new Error('알 수 없는 동작입니다.');
    }
  }

  async function gitState(root) {
    const result = await runProcess('git', ['status', '--short', '--branch'], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
    return result?.code === 0 ? result.output.trim() : null;
  }
  // The user's own uncommitted work when the run starts (changed and untracked files, as they were), so the run's
  // review sees only what the run did and a change the run makes to them shows against the user's version.
  // A repository without a commit yet has nothing to tell the user's work from the project, so none is kept.
  async function userChanges(root) {
    const kept = new Map();
    const head = await runProcess('git', ['rev-parse', '--verify', '-q', 'HEAD'], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
    if (head?.code !== 0) return kept;
    const result = await runProcess('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
    if (result?.code !== 0) return kept;
    let total = 0;
    for (const name of statusPaths(result.output).slice(0, 300)) {
      const info = await stat(path.join(root, name)).catch(() => null);
      const small = info?.isFile() && info.size <= 1024 * 1024 && total + info.size <= 16 * 1024 * 1024;
      if (small) total += info.size;
      kept.set(name, {exists: Boolean(info?.isFile()), content: small ? await readFile(path.join(root, name)).catch(() => null) : null});
    }
    return kept;
  }
  // The user's earlier changes this run changed since it started: [{name, before, after}] (texts; null when unknown).
  async function touchedUserChanges(run, root) {
    const touched = [];
    for (const [name, kept] of run.preexisting ?? []) {
      const now = await readFile(path.join(root, name)).catch(() => null);
      if (kept.content ? now && Buffer.compare(now, kept.content) === 0 : !kept.exists ? !now : true) continue;
      touched.push({name, before: kept.content?.toString('utf8') ?? (kept.exists ? null : ''), after: now?.toString('utf8') ?? ''});
    }
    return touched;
  }
  // The user's earlier work this run took away: a file of theirs deleted, or lines they had added (against the last
  // commit) no longer there. Changing their file around those lines is the task's business and is not reported.
  async function undoneUserChanges(run, root) {
    const undone = [];
    for (const item of await touchedUserChanges(run, root)) {
      if (item.before === null) continue;
      const exists = await stat(path.join(root, item.name)).then(info => info.isFile(), () => false);
      if (!exists) { if (item.before !== '' || run.preexisting.get(item.name)?.exists) undone.push({...item, lost: ['(파일이 삭제됨)']}); continue; }
      const committed = await runProcess('git', ['show', 'HEAD:' + item.name], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
      const head = committed?.code === 0 ? committed.output : '';
      const lines = item.before.split(/\r?\n/u);
      const now = new Set(item.after.split(/\r?\n/u).map(line => line.trim()));
      const lost = [...addedLines(head, item.before)].map(number => lines[number - 1]).filter(line => line?.trim() && !now.has(line.trim()));
      if (lost.length) undone.push({...item, lost});
    }
    return undone;
  }

  // Without Git, the change of each file this run touched, from the copy kept before its first change (lines removed
  // and added, enough for a reviewer to see what was taken out).
  // Without Git, the change of each file this run touched as a real line diff against the copy kept before its first
  // change (with two lines of context), so a reviewer sees exactly what was added and taken out, repeated lines included.
  // What the reviewer reads: Git's diff plus the new files Git does not track yet, or the backup diff without Git.
  // The user's uncommitted work from before the run is left out: a file they had changed shows only what the run
  // changed on top of their version, and the others are listed as theirs, so a reviewer never asks to undo them.
  async function workDiff(run, root) {
    if (!run.git) return backupDiff(run, root);
    const theirs = run.preexisting ?? new Map();
    const listed = await runProcess('git', ['diff', '--name-only', '-z', 'HEAD'], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
    const own = String(listed?.output ?? '').split('\0').filter(name => name && !theirs.has(name));
    let tracked = '';
    if (own.length) {
      const args = ['--literal-pathspecs', 'diff'];
      const stat_ = await runProcess('git', [...args, '--stat', 'HEAD', '--', ...own], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
      const patch = await runProcess('git', [...args, 'HEAD', '--', ...own], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
      tracked = stat_?.code === 0 ? (stat_.output + '\n' + (patch?.output ?? '')).trim() : '';
    }
    const untracked = await runProcess('git', ['ls-files', '--others', '--exclude-standard'], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
    const fresh = new Set(String(untracked?.output ?? '').split('\n').map(line => line.trim()).filter(name => name && !theirs.has(name)));
    const added = [];
    for (const change of run.changes.filter(item => item.kind === 'added' && fresh.has(item.path)).slice(0, 8)) {
      const text = await readFile(path.join(root, change.path), 'utf8').catch(() => null);
      if (text !== null) added.push(`--- /dev/null\n+++ ${change.path} (새 파일)\n` + lineDiff('', text));
    }
    const touched = await touchedUserChanges(run, root);
    const onTheirs = touched.map(item => `--- ${item.name} (작업 전 사용자 변경본)\n+++ ${item.name} (지금)\n` +
      (item.before === null ? '(비교할 수 없는 큰 파일)' : lineDiff(item.before, item.after)));
    const untouched = [...theirs.keys()].filter(name => !touched.some(item => item.name === name));
    const note = untouched.length ? `USER'S EARLIER CHANGES (작업 전부터 있던 사용자 변경, 이번 작업 아님 — 그대로 둬야 함): ${untouched.slice(0, 20).join(', ')}` : '';
    return clip([note, tracked, ...added, ...onTheirs].filter(Boolean).join('\n\n'), 16000, 0);
  }

  async function backupDiff(run, root) {
    const parts = [];
    for (const [name, existed] of Object.entries(run.backups ?? {}).slice(0, 8)) {
      const before = existed ? String(await readFile(path.join(directory, 'backups', run.id, createHash('sha256').update(name).digest('hex'))).catch(() => '')) : '';
      const after = String(await readFile(path.join(root, name)).catch(() => ''));
      if (before === after) continue;
      parts.push(`--- ${existed ? name : '/dev/null'}\n+++ ${after ? name : '/dev/null'}\n` + lineDiff(before, after));
    }
    return clip(parts.join('\n\n'), 16000, 0);
  }


  // An independent check of the work: the model, as a strict reviewer, compares the goal or task with what was done.
  // It also catches what an engineer easily misses: existing checks or behaviour removed without being asked.
  // An independent check of the work, as a senior reviewer would do it: every success criterion with its evidence,
  // correctness and edge cases, whether the tests really ran and pass, regressions (checks, tests or behaviour taken
  // out), leftovers (TODO, stubs) and quality. Unverified counts as not done. A review that cannot be read is asked
  // again and never counts as a pass.
  // Code a change copies from elsewhere in the project (or repeats among the changed files), as a note for the agent.
  // befores: each changed file's text before the change (null for a new file); only the lines the change added count.
  async function copiedIn(run, root, befores, {once = true, lead} = {}) {
    const changed = [];
    for (const [name, before] of befores) {
      if (!isSource(name)) continue;
      const after = await readFile(path.join(root, name), 'utf8').catch(() => null);
      if (after !== null) changed.push({path: name, added: before === null ? null : addedLines(before, after)});
    }
    if (!changed.length) return '';
    const files = await projectFiles(root, root, 20000).catch(() => []);
    run.copies ??= new Set();
    const found = (await copiedCode(root, files, changed).catch(() => [])).filter(item => {
      if (!once) return true;
      const key = [item.file, item.other].sort().join('|');
      if (run.copies.has(key)) return false;
      run.copies.add(key);
      return true;
    });
    return copiedNote(found, lead);
  }

  // A format change a line diff does not show (BOM, line endings), told with the step's result at once.
  async function driftNote(root, befores) {
    const lines = [];
    for (const [name, before] of befores) {
      const after = await readFile(path.join(root, name), 'utf8').catch(() => null);
      for (const issue of formatDrift(before, after)) lines.push(`- ${name}: ${issue}`);
    }
    return lines.length ? driftLead + lines.join('\n') : '';
  }

  // The text a changed file had before this run first changed it (from its backup), or null for a file it created.
  async function originalText(run, name) {
    if (!run.backups[name]) return null;
    return readFile(path.join(directory, 'backups', run.id, createHash('sha256').update(name).digest('hex')), 'utf8').catch(() => null);
  }

  async function review(run, root, model, action, diff) {
    const checks = (run.lastChecks ?? []).map(check => `$ ${check.command}\n종료 코드 ${check.code}\n${check.output}`).join('\n\n');
    const criteria = (run.plan ?? []).map((step, index) => `${index}. ${step.done ? '[x]' : '[ ]'} ${step.title}`).join('\n');
    const system = ['You are a strict reviewer (a senior staff engineer and QA lead) independently verifying an autonomous engineer\'s work. Be skeptical: something is done only when the diff and the command output prove it.',
      'Review every aspect:',
      '1. Each success criterion and every part of the goal: done, and verified by a command result or the diff.',
      '2. Correctness: logic errors, edge cases (empty, null, boundaries, invalid input, errors), off-by-one, wrong assumptions.',
      '3. Tests: the project\'s tests ran after the last change and passed; new behaviour has a test; no existing test was deleted, skipped or weakened.',
      '4. Regressions: validation, error handling or behaviour removed or weakened without being asked; unrelated changes.',
      '5. Completeness: no TODO, placeholder, stub or half-finished file; docs or config updated where the change needs it.',
      '6. Quality: the project\'s conventions; no obvious security, data-loss or performance problem.',
      '7. Reuse: new code that copies logic the project already has (an existing helper not imported, the same code now in several places) instead of using or extracting one shared function.',
      '8. The user\'s own uncommitted changes from before the work (USER\'S EARLIER CHANGES, and the "작업 전 사용자 변경본" side of a diff) are not part of the work: never ask to revert, restore or clean them up; a change the work made to them is a problem only when the goal did not ask for it.',
      'Unverified means not met. Report concrete, actionable problems with where they are (file:line or command) and how to fix them.',
      'Answer with one JSON object only: {"met":true|false,"criteria":[{"index":0,"met":true|false,"evidence":"Korean: the proof, or what is missing"}],"issues":[{"severity":"high|medium|low","where":"file:line or command","problem":"Korean","fix":"Korean"}],"missing":"Korean summary of what must still be done (empty when met)"}.',
      'met is true only when every criterion is met and no high or medium issue remains.'].join('\n');
    const user = `GOAL:\n${run.goal}\n\nSUCCESS CRITERIA / PLAN:\n${criteria || '(없음)'}\n\nWORK PLAN:\n${(run.todo ?? []).map(step => (step.done ? '[x] ' : '[ ] ') + step.title).join('\n') || '(없음)'}\n\nENGINEER'S REPORT (${action.result}):\n${clip(action.summary, 4000)}\n\nCHANGED FILES:\n${run.changes.map(change => change.kind + ' ' + change.path).join('\n') || '(없음)'}\n\nDIFF:\n${diff || '(없음)'}\n\nCOMMANDS RUN (latest last):\n${checks || '(실행한 확인 없음)'}`;
    let messages = [{role: 'system', content: system}, {role: 'user', content: user}];
    for (let attempt = 0; attempt < 3 && !run.controller.signal.aborted; attempt++) {
      const reply = await (model.review ?? model.agent)({signal: run.controller.signal, onText: () => {}, messages}).catch(error => ({error: error.message}));
      const text = String(reply.content ?? '').replace(/<think>[\s\S]*?<\/think>/giu, '');
      for (const candidate of objects(text)) {
        let value;
        try { value = JSON.parse(candidate); } catch { continue; }
        if (typeof value?.met !== 'boolean') continue;
        const issues = (Array.isArray(value.issues) ? value.issues : []).filter(item => item && typeof item === 'object').slice(0, 12);
        const serious = issues.filter(item => /^(?:high|medium)$/iu.test(String(item.severity ?? '')));
        const met = value.met && !serious.length;
        // The criteria the reviewer confirmed are ticked; the others stay open.
        if (Array.isArray(value.criteria) && run.plan?.length)
          for (const item of value.criteria) if (Number.isInteger(item?.index) && run.plan[item.index]) run.plan[item.index].done = Boolean(item.met);
        const lines = issues.map(item => `- [${item.severity ?? '?'}] ${item.where ? item.where + ': ' : ''}${item.problem ?? ''}${item.fix ? ' → ' + item.fix : ''}`);
        const open = (Array.isArray(value.criteria) ? value.criteria : []).filter(item => item && item.met === false)
          .map(item => `- 기준 ${item.index}${run.plan?.[item.index] ? ' (' + run.plan[item.index].title + ')' : ''}: ${item.evidence ?? '확인되지 않음'}`);
        return {met, missing: [String(value.missing ?? '').trim(), ...open, ...lines].filter(Boolean).join('\n')};
      }
      if (reply.error === 'PROVIDER_CANCELLED') break;
      if (reply.error) await new Promise(resolve => setTimeout(resolve, Math.min(60_000, retryDelay * (attempt + 1))));
      else messages = [...messages, {role: 'assistant', content: clip(text, 2000)}, {role: 'user', content: 'Return only the JSON object described, with met, criteria, issues and missing.'}];
    }
    return {met: false, unread: true, missing: '검토 결과를 받지 못했습니다. 남은 확인(테스트 실행과 기준별 근거)을 마친 뒤 다시 완료하세요.'};
  }

  // A script from an answer, run as given in the work folder (no model): approval as for the agent's commands, its
  // output and exit code as the result.
  async function runScript(run) {
    const entry = {step: 1, action: 'run', label: `스크립트 실행 · ${run.language}`, started: Date.now(), command: run.script};
    let scratch;
    try {
      const root = await folderOf(run.sessionId);
      if (!root) throw new Error('먼저 작업 폴더를 선택하세요. (프롬프트의 폴더 버튼)');
      run.folder = root;
      const runner = scriptRunner(run.language);
      if (runner.error) throw new Error(runner.error);
      const policy = scriptPolicy(run.script, trusted.has(run.sessionId));
      if (!policy.allowed && !policy.approval) throw new Error(policy.reason);
      if (!policy.allowed) {
        const decision = await waitApproval(run, {kind: 'script', command: run.script});
        if (decision === 'always') trusted.add(run.sessionId);
        if (decision === 'deny') { run.status = 'COMPLETED'; run.result = 'info'; run.summary = '스크립트를 실행하지 않았습니다 (사용자가 허용하지 않음).'; return; }
      }
      if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
      run.phase = 'ACTING';
      run.steps.push(entry);
      scratch = await mkdtemp(path.join(os.tmpdir(), 'snc-script-'));
      const file = path.join(scratch, 'script' + runner.extension);
      // PowerShell reads a script with a byte order mark as UTF-8; cmd reads it as UTF-8 after chcp 65001 (Korean text stays intact on Windows).
      await writeFile(file, (runner.kind === 'powershell' ? '\ufeff' : runner.kind === 'cmd' ? '@chcp 65001>nul\r\n' : '') + run.script.replace(/\r?\n/gu, runner.kind === 'sh' ? '\n' : '\r\n'));
      const [program, args] = runner.run(file);
      const result = await runProcess(program, args, {cwd: root, signal: run.controller.signal, timeout: 15 * 60 * 1000,
        env: commandEnvironment(), onOutput: text => { run.live = text; }});
      const missing = result.error && /ENOENT/u.test(result.error) ? ` (${program}을(를) 찾지 못했습니다${runner.kind === 'sh' && process.platform === 'win32' ? '. Git Bash를 설치하거나 PowerShell 스크립트로 요청하세요' : ''})` : '';
      entry.output = `종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과로 중단)' : ''}${missing} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
      entry.ok = result.code === 0;
      entry.seconds = result.seconds;
      run.result = result.code === 0 ? 'pass' : 'fail';
      run.summary = `${result.code === 0 ? '스크립트를 실행했습니다' : '스크립트가 실패했습니다'} (종료 코드 ${result.code ?? '없음'}${missing}).\n\n\`\`\`text\n${clip(result.output || '(출력 없음)', 4000, 2000)}\n\`\`\``;
      run.status = run.controller.signal.aborted ? 'STOPPED' : 'COMPLETED';
    } catch (error) {
      run.status = 'FAILED';
      run.error = error.message;
    } finally {
      if (scratch) await rm(scratch, {recursive: true, force: true}).catch(() => {});
      run.phase = null;
      run.pending = null;
      run.live = '';
      run.finished = Date.now();
      await persist(run).catch(() => {});
      run.settled = true;
    }
  }

  // What both engines start from: the work folder and its Git state, the project's instructions for agents, the
  // files the task names, the code there is to reuse, the project's test command and this session's earlier work.
  async function workContext(run) {
    const root = await folderOf(run.sessionId);
    if (!root) throw new Error('먼저 작업 폴더를 선택하세요. (프롬프트의 폴더 버튼)');
    run.folder = root;
    const git = await gitState(root);
    run.git = Boolean(git);
    if (git) run.preexisting = await userChanges(root);
    const top =await listFolder(root, {path: '.', depth: levelProfile(run.level).context}).catch(() => '');
    // The project's own instructions for agents, as Codex (AGENTS.md) and Claude Code (CLAUDE.md) read them.
    const guides = [];
    for (const name of ['AGENTS.md', 'CLAUDE.md', '.snc/instructions.md', '.github/copilot-instructions.md', 'CONTRIBUTING.md']) {
      const text = await readFile(path.join(root, name), 'utf8').catch(() => null);
      if (text?.trim()) guides.push({name, text: `--- ${name} ---\n${clip(text.trim(), 5000)}`});
      if (guides.map(guide => guide.text).join('').length > 8000) break;
    }
    // Files the task names and the project's manifest come with the task, so the first steps need not read them.
    const preread = await filesForTask(root, run.goal + '\n' + (run.context ?? ''), run.level <= 10 ? 12000 : 24000).catch(() => ({read: [], text: ''}));
    // What the project already has to reuse: its exported functions (shared folders and files near the task first).
    const helpers = await projectFiles(root, root, 20000)
      .then(files => helperIndex(root, files, {near: preread.read, budget: run.level <= 10 ? 1500 : 3000})).catch(() => '');
    const testCommand = await projectTest(root).catch(() => null);
    const earlier = (await history_(run.sessionId)).filter(item => item.id !== run.id).slice(-3)
      .map(item => `- ${item.mode === 'goal' ? '목표' : '작업'}: ${clip(item.goal, 200)} → ${item.status}/${item.result ?? ''}: ${clip(item.summary ?? item.error ?? '', 600)}`);
    const map = await projectMap(root).catch(() => null);
    return {root, git, top, guides, preread, helpers, testCommand, earlier, map: map?.brief ? map : null};
  }

  // The task as both engines get it: the request, its context, the project's instructions, the test command and the
  // reusable code (and for the work agent, the folder, Git state and files already read).
  function taskIntro(run, work, {engine = 'snc'} = {}) {
    const {root, git, top, guides, preread, helpers, testCommand, earlier} = work;
    // Codex reads AGENTS.md itself.
    const own = guides.filter(guide => engine !== 'codex' || guide.name !== 'AGENTS.md').map(guide => guide.text);
    return [`${run.mode === 'goal' ? 'GOAL' : 'TASK'}: ${run.goal}`,
      run.context ? 'CONTEXT (the session\'s work target; follow it):\n' + clip(run.context, 4000) : '',
      earlier.length ? 'EARLIER IN THIS SESSION:\n' + earlier.join('\n') : '',
      own.length ? 'PROJECT INSTRUCTIONS (follow them):\n' + own.join('\n\n') : '',
      work.map ? `PROJECT MAP (the analysed file and resource maps, ${work.map.at?.slice(0, 10) ?? ''}; use it to find where things are, then read the files):\n` + work.map.brief : '',
      ...(engine === 'codex' ? [] : [`WORK FOLDER: ${root}`]),
      testCommand ? `PROJECT TEST COMMAND (verify with it; it runs once more when you finish): ${testCommand}` : '',
      ...(engine === 'codex' ? [] : [git ? 'GIT STATUS:\n' + clip(git, 1500) : 'Not a Git repository.', 'FILES:\n' + clip(top, run.level <= 10 ? 3000 : 6000)]),
      run.preexisting?.size ? `USER'S EARLIER CHANGES (uncommitted before you started; the user's work — keep them as they are unless the task asks):\n${[...run.preexisting.keys()].slice(0, 30).join('\n')}` : '',
      helpers ? 'REUSABLE CODE IN THIS PROJECT (exported functions; import and use them instead of writing the same logic again):\n' + helpers : '',
      engine !== 'codex' && preread.text ? 'FILES ALREADY READ FOR YOU (their current content; do not read them again):\n' + preread.text : '',
      timeNote(run)].filter(Boolean).join('\n\n');
  }

  // ── Time: a budget the user gave, and the estimate made before the work ──
  // The minutes the work may take: the user's budget, else its level's limit.
  const minutesFor = run => run.budget ?? levelProfile(run.level).minutes;
  const usedMinutes = run => (Date.now() - run.started) / 60000;
  // The budget (and the estimate, when there is one) as the task states it.
  function timeNote(run) {
    if (!run.budget) return '';
    const over = run.estimate && run.estimate.low > run.budget;
    return `TIME BUDGET: ${run.budget} minutes in all, final checks included. Plan the work to finish and verify within it: the essential parts first, nothing beyond the request. When the time is nearly up you are told to wrap up; then finish what is in progress, run the tests and report what is done and what is left.` +
      (over ? `\nESTIMATE: about ${run.estimate.minutes} minutes, more than the budget. Do the parts in this order and leave the rest for later, saying so: ${run.estimate.parts.map(part => part.title).join(' → ')}` : '');
  }

  // How long this engine has taken per step, and how far the estimates were off, from this account's recent runs
  // (seconds per step 20 and no correction until there are some).
  async function pace(engine) {
    const done = (await history()).filter(item => item.status === 'COMPLETED' && item.finished && (item.engine ?? 'snc') === engine && item.mode !== 'estimate').slice(-30);
    const median = values => { const sorted = values.filter(Number.isFinite).sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null; };
    const actions = item => (item.steps ?? []).filter(step => !['note', 'say', 'plan', 'done', 'ask'].includes(step.action)).length;
    const perStep = median(done.filter(item => actions(item) >= 3).map(item => (item.finished - item.started) / 1000 / actions(item)));
    const off = median(done.filter(item => item.estimate?.minutes).map(item => (item.finished - item.started) / 60000 / item.estimate.minutes));
    return {seconds: Math.min(120, Math.max(5, perStep ?? 20)), factor: Math.min(3, Math.max(0.5, off ?? 1)), runs: done.length};
  }

  // The estimate: the model splits the work into parts and counts the agent's actions for each (reads, edits, commands,
  // test runs and fix rounds); the minutes come from that count and this engine's measured pace, corrected by how far
  // earlier estimates were off. It also says what a developer would need by hand, for comparison.
  async function estimateWork(run, model, intro, engine) {
    run.phase = 'PLANNING';
    const reply = await model.agent({signal: run.controller.signal, onText: () => {}, messages: [
      {role: 'system', content: 'You estimate a software task for an autonomous coding agent before it starts. Split the work into 2 to 8 parts in the order they should be done (most important first). For each part count the agent\'s actions: one action is one file read or search, one edit or new file, or one command or test run; include exploring the code it needs, writing tests, running them and one round of fixes where failures are likely. Also say how many hours a senior developer would need by hand, and the main risks. Base it on the files and code shown, not on generic numbers. Answer with one JSON object only: {"parts":[{"title":"Korean","steps":4}],"human_hours":2,"risks":["Korean"]}.'},
      {role: 'user', content: intro}]}).catch(() => null);
    let value = null;
    for (const candidate of objects(String(reply?.content ?? '').replace(/<think>[\s\S]*?<\/think>/giu, ''))) {
      try { const parsed = JSON.parse(candidate); if (Array.isArray(parsed?.parts) && parsed.parts.length) { value = parsed; break; } } catch {}
    }
    if (!value) return null;
    const parts = value.parts.slice(0, 8).map(part => ({title: String(part?.title ?? '').slice(0, 160) || '작업', steps: Math.min(60, Math.max(1, Math.round(Number(part?.steps) || 3)))}));
    const speed = await pace(engine);
    const steps = parts.reduce((sum, part) => sum + part.steps, 0);
    // The final checks: the project's tests once more, and for larger work an independent review.
    const checks = 30 + (run.level > 10 || run.mode === 'goal' ? 60 : 0);
    const minutes = Math.max(1, Math.round((steps * speed.seconds + checks) / 60 * speed.factor));
    run.estimate = {minutes, low: Math.max(1, Math.round(minutes * 0.7)), high: Math.ceil(minutes * 1.6), steps, parts,
      seconds: Math.round(speed.seconds), factor: Math.round(speed.factor * 100) / 100, runs: speed.runs,
      ...(Number(value.human_hours) > 0 ? {humanHours: Math.round(Number(value.human_hours) * 10) / 10} : {}),
      risks: (Array.isArray(value.risks) ? value.risks : []).slice(0, 5).map(item => String(item).slice(0, 200))};
    const {low, high, humanHours, risks} = run.estimate;
    const over = run.budget && low > run.budget;
    // Shown with the work's information (not as a step): the headline and how it was made.
    Object.assign(run.estimate, {over: Boolean(over), label: `예상 시간 · 약 ${minutes}분 (${low}–${high}분)` + (run.budget ? over ? ` · 정한 시간 ${run.budget}분보다 김` : ` · 정한 시간 ${run.budget}분 안` : ''),
      detail: [...parts.map((part, index) => `${index + 1}. ${part.title} · 약 ${Math.max(1, Math.round(part.steps * speed.seconds * speed.factor / 60))}분 (${part.steps}단계)`),
        '', `근거: ${steps}단계 × 단계당 ${Math.round(speed.seconds)}초${speed.factor !== 1 ? ` × 보정 ${run.estimate.factor} (지난 예상과 실제의 차이)` : ''} + 최종 확인 ${checks}초` + (speed.runs ? ` · 최근 작업 ${speed.runs}개 기준` : ' · 기록이 쌓이면 이 PC의 실제 속도로 보정'),
        ...(humanHours ? [`사람 개발자 기준: 약 ${humanHours}시간`] : []),
        ...(over ? [`정한 시간 ${run.budget}분 안에는 다 못 할 수 있습니다: 위 순서대로 중요한 것부터 하고, 남는 일은 완료 보고에 적습니다.`] : []),
        ...(risks.length ? ['', '위험:', ...risks.map(item => '- ' + item)] : [])].join('\n')});
    return run.estimate;
  }

  // Whether an estimate is made before the work: asked for (/예상), a time budget to plan to, or asked by the caller
  // (the app asks for goals and feature-sized work and larger; a focused change finishes in about the time an
  // estimate takes).
  const wantsEstimate = run => run.mode === 'estimate' || Boolean(run.budget) || Boolean(run.estimateWanted);

  // Most of the budget used: what the agent is told (both engines), the step that shows it, and the report when the
  // time ran out.
  const wrapUpNote = run => `TIME: ${Math.round(usedMinutes(run))} of ${run.budget} minutes used. Stop adding scope now: finish what is in progress, make sure it builds and the project's tests pass, then finish and report what is done and what is left.`;
  const wrapUpStep = (run, step) => ({step, action: 'note', label: `시간 마무리 · ${Math.round(usedMinutes(run))}/${run.budget}분`, ok: true, started: Date.now(),
    output: '정한 시간이 거의 다 되어, 진행 중인 일을 마무리하고 테스트로 확인한 뒤 끝냅니다.'});
  const outOfTime = run => run.budget
    ? `정한 시간(${run.budget}분)이 지나 작업을 멈췄습니다. 지금까지의 변경은 작업 폴더에 남아 있습니다. 남은 일은 같은 지시를 다시 보내 이어서 하세요.`
    : `작업 시간 한도(${minutesFor(run)}분)에 도달했습니다. 지금까지의 변경은 작업 폴더에 남아 있습니다. 이어서 진행하려면 같은 지시를 다시 보내세요.`;

  // /예상: the estimate is the answer; nothing is changed.
  function estimateAnswer(run) {
    const estimate = run.estimate;
    run.result = 'info';
    run.status = 'COMPLETED';
    if (!estimate) { run.summary = '예상 시간을 만들지 못했습니다. AI API 연결을 확인하고 다시 요청하세요.'; return; }
    run.summary = [`**예상 개발 시간: 약 ${estimate.minutes}분 (${estimate.low}–${estimate.high}분)**`,
      ...estimate.parts.map((part, index) => `${index + 1}. ${part.title} · ${part.steps}단계`),
      ...(estimate.humanHours ? [`- 사람 개발자 기준: 약 ${estimate.humanHours}시간`] : []),
      `- 근거: 에이전트 ${estimate.steps}단계 × 단계당 ${estimate.seconds}초${estimate.factor !== 1 ? ` × 보정 ${estimate.factor}` : ''} + 최종 확인`,
      ...(run.budget ? [`- 정한 시간 ${run.budget}분: ${estimate.low > run.budget ? '부족할 수 있습니다. 중요한 것부터 하고 나머지는 남깁니다.' : '안에 끝낼 수 있습니다.'}`] : []),
      ...(estimate.risks.length ? ['', '위험:', ...estimate.risks.map(item => '- ' + item)] : []),
      '', '이대로 진행하려면 같은 지시를 /예상 없이 보내세요' + (run.budget ? '' : ' (시간을 정하려면 /시간 30분처럼 앞에 붙이세요)') + '.'].join('\n');
  }

  // A goal (or long task) starts from its success criteria: checkable statements the work and the reviewer are held to.
  async function planCriteria(run, model, intro) {
    run.phase = 'PLANNING';
    const reply = await model.agent({signal: run.controller.signal, onText: () => {}, messages: [
      {role: 'system', content: 'List the success criteria of the goal: 3 to 7 short, checkable Korean statements (what must exist or pass, and how it is verified). They come from what the request asks and are about its substance: what a senior expert in that domain would expect the result to get right (the real rules, edge cases and failure cases of the subject, and fit with the existing code and files), not generic sections. A 업무, 직원 or 프로젝트 in CONTEXT adds a criterion only when the request\'s own work needs it (screen sizes only for a screen that is built, external failures only where an external call exists), never extra deliverables. Answer with one JSON object: {"criteria":["..."]}.'},
      {role: 'user', content: intro}]}).catch(() => null);
    for (const candidate of objects(String(reply?.content ?? '').replace(/<think>[\s\S]*?<\/think>/giu, ''))) {
      try {
        const value = JSON.parse(candidate);
        const criteria = (value.criteria ?? value.steps ?? []).map(item => String(typeof item === 'object' ? item.title ?? item.text ?? JSON.stringify(item) : item).slice(0, 200)).filter(Boolean).slice(0, 10);
        // A request for documents only is held to its documents: criteria that need a built screen checked at
        // breakpoints or in E2E come from the 업무's general list, not from the request, so they go.
        const kept = documentsOnly(run.goal) ? criteria.filter(item => !screenCheck.test(item)) : criteria;
        if (kept.length) { run.plan = kept.map(title => ({title, done: false})); run.criteria = true; break; }
      } catch {}
    }
    if (run.plan.length) run.steps.push({step: run.steps.length ? run.steps.at(-1).step : 0, action: 'plan', label: '성공 기준 정리 · ' + run.plan.length + '개', ok: true, started: Date.now(),
      output: run.plan.map((item, index) => `${index}. ${item.title}`).join('\n')});
  }

  // One action, as both engines do it (the work agent's own, and Codex's calls of the app's tools): the result
  // becomes the step's output, a command or test that ended with a non-zero exit code a failed step, and added code
  // that copies code from elsewhere gets a note where.
  async function perform(run, root, action, entry) {
    run.phase = 'ACTING';
    let output;
    // The changed files' text before a write, edit or patch, to tell afterwards which lines it added.
    const befores = new Map();
    for (const name of actionTargets(action)) {
      const target = await workPath(root, name).catch(() => null);
      if (target) befores.set(target.name, await readFile(target.full, 'utf8').catch(() => null));
    }
    // A command or test that ended with a non-zero exit code counts as a failed step.
    try { output = String(await act(run, root, action)); entry.ok = !/^(?:\(앱에 포함된 Playwright[^)]*\) |Playwright )?종료 코드 (?!0 )/u.test(output); }
    catch (error) { output = '실패: ' + error.message; entry.ok = false; }
    // Added code that already exists elsewhere: the agent is told where, to import or extract it instead.
    if (entry.ok && befores.size) {
      const note = await copiedIn(run, root, befores).catch(() => '');
      if (note) output += '\n\n' + note;
      output += await driftNote(root, befores);
    }
    entry.output = output;
    entry.seconds = Math.round((Date.now() - entry.started) / 100) / 10;
    run.live = '';
    return output;
  }

  // Before a finished task counts as done (both engines): after changes the project's tests once more, code the run
  // added that copies logic from elsewhere (once), and by size and risk an independent review. Returns what the
  // engineer must still do, or '' when the work is done. gate: {finals, reviews, step, limit}, counted across calls.
  async function doneGate(run, root, model, action, entry, gate) {
    const {limit} = gate;
    // Past the time budget only the project's tests still run: no reuse round and no review.
    const step = run.budget && usedMinutes(run) > run.budget ? Infinity : gate.step;
    // After changes, the project's tests must still pass before the work counts as done.
    const command = action.action === 'done' && action.result !== 'fail' && run.changes.length && gate.finals < 6 && gate.step < limit.steps ? await projectTest(root) : null;
    if (command) {
      gate.finals++;
      run.phase = 'VERIFYING';
      const result = await runProcess(command, [], {cwd: root, shell: true, signal: run.controller.signal, timeout: 300_000,
        env: commandEnvironment(), onOutput: text => { run.live = text; }});
      const output = `종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과)' : ''} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
      noteCheck(run, command, result.code, result.output);
      if (result.code !== 0) {
        entry.label = '최종 확인 · ' + command + ' 실패';
        entry.output = output;
        entry.ok = false;
        return `FINAL CHECK: the project's tests fail after your change (${command}). Fix the cause; keep the existing tests (do not delete or rewrite them).\n` + clip(output, 6000, 2000);
      }
      run.steps.splice(run.steps.indexOf(entry), 0, {step, action: 'run', label: '최종 확인 · ' + command, output, ok: true, started: Date.now(), seconds: result.seconds});
    }
    // Checks that need no model, before done counts (each sends the work back once): the user's own uncommitted
    // changes from before the run still as they were unless the task names the file, and every changed text file
    // still has its byte order mark and line endings.
    if (action.action === 'done' && action.result !== 'fail' && !run.userChecked && run.preexisting?.size) {
      run.userChecked = true;
      const undone = await undoneUserChanges(run, root);
      if (undone.length) {
        entry.label = '사용자 변경 보존 · 확인 필요';
        entry.ok = false;
        entry.output = undone.map(item => `${item.name}: 작업 전 사용자가 바꿔 둔 내용이 사라졌습니다\n` + item.lost.slice(0, 12).map(line => '- ' + line).join('\n') +
          (item.before ? '\n\n작업 전 사용자 변경본과의 차이:\n' + lineDiff(item.before, item.after) : '')).join('\n\n');
        return 'USER CHANGES: work the user had made before you started (uncommitted, not yours) is gone from these files. Unless the task itself requires removing exactly that, put it back as it was (the diff shows the user\'s version as -; do not use git checkout/restore/stash, which would also drop the rest of their work), check, then done again. If the task does require it, keep it and say so in the summary.\n' + clip(entry.output, 6000, 0);
      }
    }
    // The answer leads with its conclusion, not with a remark about the work ("확인했습니다. 정리해 드리겠습니다.").
    if (action.action === 'done' && !run.leadChecked && opensWithPreamble(action.summary)) {
      run.leadChecked = true;
      entry.label = '답변 형식 · 결론 먼저';
      entry.output = String(action.summary).split('\n').find(line => line.trim()) ?? '';
      return 'ANSWER: your final answer opens with a remark about the work instead of its conclusion. Write it again with the same facts: first one **bold** sentence with the conclusion (for a value that cannot be confirmed here, say so in that sentence; for a failed check, the failure and its exit code), then the short bullets with the evidence. Then done again.';
    }
    // A check whose last run failed is reported as failed, first: the answer's first sentence says so.
    if (action.action === 'done' && !run.claimsChecked) {
      const failed = unreportedFailures(run, action.summary);
      if (failed.length) {
        run.claimsChecked = true;
        entry.label = '결과 보고 검사 · 실패한 검사';
        entry.ok = false;
        entry.output = failed.map(item => `\`${item.command}\` → 종료 코드 ${item.code ?? '없음'}`).join('\n');
        return 'RESULT CHECK: these checks ended with a non-zero exit code (a failure, whatever their output says) and were not run again successfully, but your answer does not lead with that. Start the answer with the failure and its exit code (e.g. "`npm run verify`는 실패했습니다 (종료 코드 3)"); never call a failed check passed. If a later run under another command shows it fixed, say that in the first sentence instead. Then done again with the corrected answer.\n' + entry.output;
      }
    }
    if (action.action === 'done' && action.result !== 'fail' && !run.formatChecked && run.changes.length) {
      run.formatChecked = true;
      const drift = [];
      for (const change of run.changes.filter(item => item.kind === 'modified').slice(0, 40)) {
        const before = await originalText(run, change.path);
        const after = await readFile(path.join(root, change.path), 'utf8').catch(() => null);
        for (const issue of formatDrift(before, after)) drift.push(`${change.path}: ${issue}`);
      }
      if (drift.length) {
        entry.label = '파일 형식 검사 · 보완 필요';
        entry.ok = false;
        entry.output = drift.join('\n');
        return 'FORMAT CHECK: the change altered the file format, not only its text. Restore it so that only the requested text differs (write the bytes exactly, e.g. keep \\r\\n and the BOM), check the bytes again, then done again.\n' + entry.output;
      }
    }
    // Before done counts: code this run added that still copies logic from elsewhere goes back once, to import
    // or extract it (or to say in the summary why the copy is intended).
    if (action.action === 'done' && action.result !== 'fail' && !run.copiesChecked && run.changes.length && step < limit.steps) {
      run.copiesChecked = true;
      const befores = new Map();
      for (const change of run.changes) if (change.kind !== 'deleted') befores.set(change.path, await originalText(run, change.path));
      const note = await copiedIn(run, root, befores, {once: false, lead: '중복 코드 검토: 이번 작업에서 추가한 코드가 프로젝트의 다른 곳과 같습니다.'}).catch(() => '');
      if (note) {
        entry.label = '중복 코드 검토 · 공통화 필요';
        entry.output = note;
        return 'REUSE CHECK: ' + note + '\nReuse or extract it (then run the tests again) and finish with done; if the copy is intended, finish with done and say why in the summary.';
      }
    }
    const deep = deepWork(run), goal = run.mode === 'goal';
    let checked =deep || (action.result === 'pass' && run.changes.length > 0 && gate.reviews < limit.reviews);
    const diff = checked && action.action === 'done' ? await workDiff(run, root).catch(() => '') : '';
    // A small task that only adds (nothing removed or deleted) and whose project tests passed is done without
    // the extra review call, so simple work finishes fast; anything that takes something out is still reviewed.
    // A short task is reviewed only when it took something out: a deleted file or more than a few lines (a
    // one-line fix is checked by its own verification, not a second model).
    if (checked && !deep && (smallAddition(diff, run.changes) || (run.level <= 10 && !removes(diff, run.changes, 5)))) checked = false;
    // A focused task (up to level 25) that the agent itself verified after its last change — a command or test it
    // ran passed, and so did the project's own tests — is done like Codex finishes: no second model reviews it.
    if (checked && !deep && run.level <= 25 && verifiedAfterChange(run)) checked = false;
    // Done again with nothing changed since a review that found it incomplete (the same diff and the same commands
    // with the same results): another review would say the same, so the work ends there with what is still missing.
    const reviewed = diff + '\n' + [...new Set((run.lastChecks ?? []).map(check => check.command + ' → ' + check.code))].sort().join('\n');
    const unchanged = run.lastVerdict && !run.lastVerdict.met && !run.lastVerdict.unread && run.reviewedWork === reviewed;
    if (checked && action.action === 'done' && gate.reviews < limit.reviews && step < limit.steps && !unchanged) {
      run.phase = 'REVIEWING';
      const verdict = await review(run, root, model, action, diff);
      run.reviewedWork = reviewed;
      gate.reviews++;
      run.lastVerdict = verdict;
      if (!verdict.met) {
        entry.label = goal ? '목표 검토 · 아직 미달성' : deep ? '작업 검토 · 아직 미완료' : '변경 검토 · 보완 필요';
        entry.output = verdict.missing || (goal ? '목표가 아직 충족되지 않았습니다.' : deep ? '작업이 아직 끝나지 않았습니다.' : '변경을 보완해야 합니다.');
        return `REVIEWER: the ${goal ? 'goal is NOT met' : deep ? 'task is NOT complete' : 'change is NOT acceptable'} yet. Missing: ` + entry.output + '\nContinue working until it is fixed and verified, then done again.';
      }
      entry.label = goal ? '목표 달성 확인' : deep ? '작업 완료 확인' : '변경 검토 통과';
      if (deep) run.plan = run.plan.map(item => ({...item, done: true}));
    }
    return '';
  }

  // The finished run's result and summary (out of reviews with the goal still not met: reported as not met).
  function finish(run, action, entry) {
    const summary = action.action === 'ask' ? action.question : action.summary;
    run.result = action.action === 'ask' ? 'question' : ['pass', 'fail'].includes(action.result) ? action.result : 'info';
    run.summary = String(summary ?? '').slice(0, 12000) || '(요약 없음)';
    // Out of reviews with the goal still not met: reported as not met, with what is missing, never as a pass.
    if (action.action === 'done' && deepWork(run) && run.lastVerdict && !run.lastVerdict.met && !/^(?:목표 달성|작업 완료) 확인/u.test(entry.label)) {
      run.result = 'fail';
      entry.label = run.mode === 'goal' ? '목표 검토 한도 · 미달성' : '작업 검토 한도 · 미완료';
      run.summary += '\n\n**검토 결과 아직 남은 일**\n' + run.lastVerdict.missing;
    }
    // How long it took, against the estimate and the budget.
    if (action.action === 'done' && (run.budget || run.estimate))
      run.summary += '\n\n_' + [run.estimate ? `예상 약 ${run.estimate.minutes}분` : '', `실제 ${Math.max(1, Math.round(usedMinutes(run)))}분`, run.budget ? `정한 시간 ${run.budget}분` : ''].filter(Boolean).join(' · ') + '_';
    entry.output = action.action === 'ask' ? '사용자 답변 대기' : '완료';
    run.status = 'COMPLETED';
  }

  // ── The Codex engine ──
  // Codex CLI does the task; its events become the run's steps (what it says, the commands it ran, the files it
  // changed, its plan). The work folder's files are kept first, so every file Codex changes shows as a diff and the
  // run can be undone. Codex's final message is the answer; messages the user sends meanwhile are its next turns in
  // the same thread. Returns false when Codex cannot run here (the work agent then does the task, with a note why).
  async function codexLoop(run, model) {
    const descriptor = model.workEngine ?? {};
    const fallback = reason => {
      run.steps.push({step: 0, action: 'note', label: 'Codex 엔진을 쓸 수 없어 기본 엔진으로 진행', ok: false, started: Date.now(), output: reason});
      return false;
    };
    const binary = await findCodex({resources: process.resourcesPath});
    if (!binary) return fallback('Codex 실행 파일을 찾지 못했습니다. Codex CLI를 설치하거나 SNC_CODEX_BIN에 경로를 지정하세요.');
    // Signed in to Codex: Codex as the user knows it (their account, model, settings and threads), the same answers
    // as the Codex app. Otherwise Codex runs on the app's AI API connection through the gateway.
    const own = await codexSignedIn(binary);
    if (!own && descriptor.wire_api !== 'responses') return fallback('Codex 엔진은 Responses API로만 동작합니다. 설정 › AI API 연동에서 wire_api를 responses로 바꾸거나 이 PC에서 codex login으로 로그인하세요.');
    if (!own && typeof model.forward !== 'function') return fallback('이 AI API 연결은 Codex 엔진을 지원하지 않습니다.');
    run.engine = 'codex';
    run.codexMode = own ? 'account' : 'api';
    const work = await workContext(run);
    const {root} = work;
    // The conversation is Codex's own, as in the Codex app: the user's words go to Codex unchanged (no criteria,
    // estimate or task wrapper of ours), each session continues one Codex thread, and what Codex says, thinks, runs
    // and changes is shown as it comes. The session's work target and project notes go in as developer
    // instructions, where Codex expects them.
    const previous = (await history_(run.sessionId)).filter(item => item.codexThread && item.folder === run.folder && item.id !== run.id &&
      (item.codexMode ?? 'api') === run.codexMode).at(-1);
    if (run.controller.signal.aborted) { run.status = 'STOPPED'; return true; }
    const snapshot = await takeSnapshot(run, root);
    const state = {n: 0, items: new Map(), pending: '', final: '', texts: new Map(), seen: new Map(), snapshot, root, usage: {input: 0, output: 0}};
    let launch, gateway;
    if (own) {
      // What `codex exec` does for this user (their account, model and settings; Agent mode: the work folder writable,
      // no network), with the app's tools as an MCP server (the 지식 뱅크, the work browser, E2E, the user's API/MCP
      // connections, commands outside the sandbox) and the session's 업무·직원·프로젝트 and project map as developer
      // instructions. The model is never sent anything else of the app's.
      gateway = await startCodexGateway({forward: async () => new Response('{}', {status: 404, headers: {'content-type': 'application/json'}}),
        mcp: mcpResponder(codexTools(run, root, state))});
      const mcp = gateway.url.replace(/\/v1$/u, '/mcp');
      launch = {args: ['-s', 'workspace-write',
        '-c', `mcp_servers.snc.url=${JSON.stringify(mcp)}`, '-c', 'mcp_servers.snc.bearer_token_env_var="SNC_CODEX_TOKEN"',
        '-c', 'mcp_servers.snc.startup_timeout_sec=20', '-c', 'mcp_servers.snc.tool_timeout_sec=1800',
        '-c', 'mcp_servers.snc.default_tools_approval_mode="approve"',
        '-c', `developer_instructions=${JSON.stringify(codexRules(run, work))}`],
        env: {...(process.env.CODEX_HOME ? {CODEX_HOME: process.env.CODEX_HOME} : {}), SNC_CODEX_TOKEN: gateway.token}};
    } else {
      const home = path.join(directory, 'codex-home');
      await mkdir(home, {recursive: true, mode: 0o700});
      // Codex keeps each thread's record (sessions/YYYY/MM/DD); those older than two weeks are no longer resumed.
      await pruneFolders(path.join(home, 'sessions'), 3, Date.now() - 14 * 86400000).catch(() => {});
      const catalog = path.join(home, 'catalog.json');
      await writeFile(catalog, JSON.stringify(await codexCatalog({model: descriptor.model})), {mode: 0o600});
      await writeFile(path.join(home, 'config.toml'), codexConfig({model: descriptor.model, effort: descriptor.reasoningEffort, catalog,
        developer: codexRules(run, work)}), {mode: 0o600});
      gateway = await startCodexGateway({forward: model.forward, mcp: mcpResponder(codexTools(run, root, state))});
      launch = {args: ['-c', `model_providers.snc.base_url=${JSON.stringify(gateway.url)}`, '-c', `mcp_servers.snc.url=${JSON.stringify(gateway.url.replace(/\/v1$/u, '/mcp'))}`],
        env: {CODEX_HOME: home, SNC_CODEX_TOKEN: gateway.token}};
    }
    run.codexBinary = binary;
    try {
      let prompt = run.goal, thread = previous?.codexThread ?? null, wrapped = false;
      for (let round = 0; ; round++) {
        const timeout = turnTimeout({total: minutesFor(run) * 60000, used: Date.now() - run.started, budget: run.budget, wrapped});
        // Whether this turn goes on with the session's Codex conversation (shown under the answer).
        if (round === 0) run.codexContinued = Boolean(thread);
        let turn = await codexTurn(run, {binary, launch, root, prompt, thread, state, timeout});
        // A thread Codex no longer has (older than two weeks, another PC): the conversation starts anew.
        if (turn.error && thread && !state.thread && !state.final && round === 0) {
          run.codexContinued = false;
          thread = null;
          turn = await codexTurn(run, {binary, launch, root, prompt, thread, state, timeout});
        }
        thread = state.thread ?? thread;
        run.codexThread = thread;
        await syncChanges(run, state);
        if (run.controller.signal.aborted) { run.status = 'STOPPED'; return true; }
        if (turn.timedOut) {
          if (run.budget && !wrapped && thread) {
            wrapped = true;
            run.steps.push(wrapUpStep(run, ++state.n));
            prompt = wrapUpNote(run);
            state.final = '';
            continue;
          }
          const entry = {step: ++state.n, action: 'done', label: '시간 한도', started: Date.now()};
          run.steps.push(entry);
          finish(run, {action: 'done', result: 'info', summary: (state.final ? state.final + '\n\n' : '') + outOfTime(run)}, entry);
          return true;
        }
        if (turn.error && !state.final) throw new Error('Codex 작업이 실패했습니다: ' + turn.error);
        // Messages the user sent while Codex worked are its next turn.
        if (run.notes.length && thread) {
          const said = run.notes.splice(0).join('\n');
          run.steps.push({step: ++state.n, action: 'user', label: said, output: '', started: Date.now(), ok: true});
          prompt = said;
          state.final = '';
          continue;
        }
        // Codex's final message is the answer, as Codex gave it.
        const action = {action: 'done', result: run.changes.length ? 'pass' : 'info', summary: state.final || '(요약 없음)'};
        const entry = {step: ++state.n, action: 'done', label: '완료', started: Date.now()};
        run.steps.push(entry);
        finish(run, action, entry);
        return true;
      }
    } finally {
      await gateway?.close().catch(() => {});
      await rm(snapshot.folder, {recursive: true, force: true}).catch(() => {});
      if (state.usage.input || state.usage.output) run.usage = state.usage;
    }
  }

  // The app's tools for Codex, served as an MCP server on the gateway: what Codex's sandbox cannot do (network, Git
  // writes, processes that keep running) and what only the app has (the work browser with its Playwright, the user's
  // API/MCP connections). Each call is the work agent's own action (perform), shown as the same step, with the same
  // approvals.
  function codexTools(run, root, state) {
    const object = properties => ({type: 'object', properties});
    const tools = [
      {name: 'run_command', action: 'run', inputSchema: {...object({command: {type: 'string'}, timeout: {type: 'integer', description: 'seconds (default 180, at most 900)'}, background: {type: 'boolean'}}), required: ['command']},
        description: 'Run a shell command in the work folder outside your sandbox, as the SNC work agent does: with network access (package installs, downloads), Git commands that write (git add, commit, branch, checkout, stash, pull, push without force) and dev servers or watchers that keep running (background: true; read them with background_output). Reading, building and testing run at once; other commands wait for the user\'s approval in the SNC app. Use your own shell for everything your sandbox allows.'},
      {name: 'background_output', action: 'service', inputSchema: object({id: {type: 'integer'}, stop: {type: 'boolean'}}),
        description: 'The latest output of a command started with run_command background: true, or stop it (stop: true).'},
      {name: 'serve_folder', action: 'serve', inputSchema: object({path: {type: 'string', description: 'folder in the work folder, default .'}}),
        description: 'Serve a folder of static files (HTML/JS/CSS) over http://127.0.0.1 for E2E tests or the work browser, offline; returns the URL. E2E tests then open pages by relative path (baseURL is set; never hard-code the port).'},
      {name: 'e2e_test', action: 'e2e', inputSchema: object({spec: {type: 'string'}, grep: {type: 'string'}}),
        description: 'Run Playwright E2E tests in the SNC work browser with the Playwright bundled in the app (no install, no network). Write tests that import {test, expect} from \'snc-e2e\', for example e2e/login.spec.js; a project with its own Playwright setup keeps it.'},
      {name: 'browser_task', action: 'browser', inputSchema: {...object({task: {type: 'string', description: 'what to do or check, in Korean'}}), required: ['task']},
        description: 'Have the SNC browser agent do or check something in the SNC work browser (open a page, go through a flow, read what is shown) and report back.'},
      {name: 'browser_swarm', action: 'swarm', inputSchema: {...object({tasks: {type: 'array', minItems: 1, maxItems: 4, description: 'independent parts, one per agent',
          items: {type: 'object', properties: {name: {type: 'string', description: 'short agent name shown on its cursor'}, task: {type: 'string', description: 'what this agent does or checks, in Korean'}}, required: ['task']}}}), required: ['tasks']},
        description: 'Mouse swarm (multi-cursor AI agents): 2-4 SNC browser agents work at once in the SNC work browser, each in its own tab with its own named cursor, following the SNC Desktop Agent stages (scope, observe, interact, verify with on-page evidence, recovery). Use it for independent parts that can run side by side (several sites, pages, accounts views or checks); use browser_task for one sequence. Returns each agent\'s result, evidence and steps.'},
      {name: 'search_knowledge', action: 'knowledge', inputSchema: {...object({query: {type: 'string', description: 'what to look for, in Korean or English'}}), required: ['query']}, annotations: {readOnlyHint: true},
        description: 'Search the SNC knowledge bank (지식 뱅크): the team\'s skills, workflows (업무), employees (직원), projects (프로젝트), wiki documents and the user\'s past work records. Returns titles, kinds, ids and summaries; read one with read_knowledge.'},
      {name: 'read_knowledge', action: 'document', inputSchema: {...object({kind: {type: 'string'}, id: {type: 'string'}}), required: ['kind', 'id']}, annotations: {readOnlyHint: true},
        description: 'Read one knowledge bank document found with search_knowledge (its kind and id as given).'},
      {name: 'list_connections', action: 'connections', inputSchema: object({}), annotations: {readOnlyHint: true},
        description: 'The user\'s registered API and MCP connections (SNC 설정 › 연결): name, kind, parameters and whether a call may change data.'},
      {name: 'call_connection', action: 'connection', inputSchema: {...object({name: {type: 'string'}, request: {type: 'string', description: 'what to look up or do, in Korean'}, args: {type: 'object', description: 'parameters of a manual connection'}}), required: ['name', 'request']},
        description: 'Call one of the user\'s connections by name (list_connections first). An automatic connection plans the call from request; a manual one takes args. A call that may change data waits for the user\'s approval.'},
    ];
    const call = async (name, args) => {
      const tool = tools.find(item => item.name === name);
      const action = {...(args && typeof args === 'object' ? args : {}), action: tool.action};
      if (action.action === 'run' && (typeof action.command !== 'string' || !action.command.trim())) throw new Error('command를 지정하세요.');
      const entry = {step: ++state.n, action: action.action, label: describe(action), thought: said(state), started: Date.now(),
        ...(action.action === 'run' ? {command: await withScript(root, action.command.slice(0, 20000))} : {})};
      run.steps.push(entry);
      const output = await perform(run, root, action, entry);
      // A command outside the sandbox may change files (an install, a checkout, a formatter).
      if (action.action === 'run') await syncChanges(run, state);
      void persist(run);
      if (entry.ok === false && /^실패: /u.test(output)) throw new Error(output.slice(4));
      return clip(output, 20000, 4000);
    };
    return {tools: tools.map(({action, ...tool}) => tool), call};
  }

  // Codex's developer instructions: the same engineering rules as the work agent's, and how to report.
  // Developer instructions for Codex: only what it cannot know by itself (the app's tools beyond its sandbox, and
  // the session's work target and project notes). How to work and how to answer stay Codex's own.
  function codexRules(run, work) {
    const notes = (work?.guides ?? []).filter(guide => guide.name !== 'AGENTS.md').map(guide => guide.text);
    return ['You are running inside the SNC Workspace app. Your sandbox has no network and cannot write .git. The SNC tools (MCP server snc) do what it cannot: run_command (network, package installs, Git writes, dev servers in the background, with the user\'s approval where needed), serve_folder, e2e_test (Playwright in the SNC work browser, import from \'snc-e2e\'), browser_task, browser_swarm (several browser agents at once, each with its own tab and cursor, for independent parts), the team\'s knowledge bank (search_knowledge, read_knowledge: skills, 업무, 직원, 프로젝트, wiki, past work records) and the user\'s API/MCP connections (list_connections, call_connection).',
      'Browser work and browser tests run only in the SNC work browser, which the app shows: use browser_task, browser_swarm, e2e_test, or run_command for a project\'s own Playwright (its launch connects to the work browser by itself). Never open the system browser (start, xdg-open, open, explorer, Start-Process, python -m webbrowser), never start a browser of your own (chrome/msedge --headless, a headed run, Selenium, Puppeteer launch) and do not run browser tests inside your sandbox.',
      run.context ? `Work target of this request (SNC 업무·직원·프로젝트${run.route?.name ? `: ${run.route.name}, identified from the request` : ', chosen by the user for the session'}). Apply it as far as the request covers it, and name it when asked:\n` + clip(run.context, 4000) : '',
      notes.length ? 'Project instructions:\n' + notes.join('\n\n') : '',
      work?.map ? 'Project map (the analysed file and resource maps of this project; use it to find where things are, then read the files):\n' + work.map.brief : '',
    ].filter(Boolean).join('\n\n');
  }

  // One Codex turn (a new thread, or the next turn of the same thread): its JSON events become steps as they come.
  function codexTurn(run, {binary, launch, root, prompt, thread, state, timeout}) {
    // Codex numbers its items from the start in every turn.
    state.items = new Map();
    return new Promise(resolve => {
      const args = ['exec', '--json', '--skip-git-repo-check', '-C', root, ...launch.args, ...(thread ? ['resume', thread] : []), '-'];
      let child;
      try {
        child = spawn(binary, args, {cwd: root, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'],
          env: {...commandEnvironment(), ...launch.env}});
      } catch (error) { resolve({error: error.message}); return; }
      gentle(child);
      run.child = child;
      const stop = () => killTree(child);
      run.controller.signal.addEventListener('abort', stop, {once: true});
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; stop(); }, timeout);
      let buffer = '', stderr = '', failure = null, queue = Promise.resolve();
      const line = text => {
        if (!text.trim()) return;
        let event;
        try { event = JSON.parse(text); } catch { return; }
        queue = queue.then(() => codexEvent(run, event, state)).catch(() => {});
      };
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', chunk => {
        buffer += chunk;
        for (let index; (index = buffer.indexOf('\n')) >= 0;) { line(buffer.slice(0, index)); buffer = buffer.slice(index + 1); }
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-6000); });
      child.on('error', error => { failure = error.message; });
      child.on('close', async code => {
        clearTimeout(timer);
        run.controller.signal.removeEventListener('abort', stop);
        run.child = null;
        line(buffer);
        await queue;
        if (state.pending) { state.final = state.pending; state.pending = ''; }
        const tail = stderr.split('\n').filter(item => item.trim() && !/PATH aliases|Reading additional input/u.test(item)).slice(-3).join(' ');
        resolve({timedOut, error: failure ?? state.error ?? (code ? `종료 코드 ${code}${tail ? ': ' + tail.slice(0, 400) : ''}` : null)});
      });
      child.stdin.on('error', () => {});
      child.stdin.end(prompt);
    });
  }

  // What Codex said before an action is that step's progress line, as the work agent's thought.
  // What Codex said before an action, whole (as Codex shows it).
  const said = state => { const text = state.pending; state.pending = ''; return text; };

  async function codexEvent(run, event, state) {
    if (event.type === 'thread.started') { state.thread = event.thread_id; return; }
    if (event.type === 'turn.started') { run.phase = 'THINKING'; state.error = null; return; }
    if (event.type === 'turn.completed') {
      state.usage.input += Number(event.usage?.input_tokens) || 0;
      state.usage.output += Number(event.usage?.output_tokens) || 0;
      if (state.pending) { state.final = state.pending; state.pending = ''; }
      return;
    }
    if (event.type === 'turn.failed') { state.error = event.error?.message ?? 'Codex 턴 실패'; return; }
    if (event.type === 'error') { state.error = event.message ?? 'Codex 오류'; return; }
    const item = event.item;
    if (!item) return;
    if (item.type === 'reasoning') {
      run.phase = 'THINKING';
      run.live = String(item.text ?? '').slice(-1500);
      // Codex shows its reasoning summary in the conversation; so does the app.
      if (event.type === 'item.completed' && String(item.text ?? '').trim()) {
        if (state.pending) run.steps.push({step: ++state.n, action: 'say', label: '', thought: said(state), ok: true, started: Date.now()});
        run.steps.push({step: ++state.n, action: 'reasoning', label: '', output: String(item.text).trim(), ok: true, started: Date.now()});
      }
      return;
    }
    if (item.type === 'agent_message') {
      if (event.type !== 'item.completed') return;
      // A message followed by another one is a line of the conversation by itself.
      if (state.pending) run.steps.push({step: ++state.n, action: 'say', label: '', thought: said(state), ok: true, started: Date.now()});
      state.pending = String(item.text ?? '').trim();
      return;
    }
    if (item.type === 'command_execution') {
      let entry = state.items.get(item.id);
      if (!entry) {
        const shown = shownCommand(item.command);
        const look = exploration(shown);
        entry = {step: ++state.n, action: look?.action ?? 'run', label: look ? `${labels[look.action]} · ${look.target.slice(0, 160)}` : '명령 실행 · ' + shown.split('\n')[0].slice(0, 160),
          ...(look ? {} : {command: shown.slice(0, 20000)}), thought: said(state), started: Date.now()};
        state.items.set(item.id, entry);
        run.steps.push(entry);
        run.phase = 'ACTING';
        run.live = '';
      }
      if (event.type === 'item.updated') { run.live = String(item.aggregated_output ?? '').slice(-1500); return; }
      if (event.type !== 'item.completed') return;
      const seconds = Math.round((Date.now() - entry.started) / 100) / 10;
      const output = String(item.aggregated_output ?? '');
      entry.seconds = seconds;
      entry.ok = item.exit_code === 0;
      entry.output = entry.action === 'run' ? `종료 코드 ${item.exit_code ?? '없음'} · ${seconds}초\n${output || '(출력 없음)'}` : output || '(출력 없음)';
      if (entry.action === 'run') noteCheck(run, entry.command, item.exit_code, output);
      run.live = '';
      // A command may change files (sed -i, a heredoc, a formatter): they are found and shown after it.
      if (entry.action === 'run') await syncChanges(run, state);
      void persist(run);
      return;
    }
    if (item.type === 'file_change' && event.type === 'item.completed') {
      const thought = said(state);
      for (const change of Array.isArray(item.changes) ? item.changes : []) {
        const name = relativeTo(state.root, change.path);
        if (name) await noteChange(run, state, name, {thought, failed: item.status === 'failed'});
      }
      void persist(run);
      return;
    }
    if (item.type === 'todo_list') {
      run.todo = (Array.isArray(item.items) ? item.items : []).map(entry => ({title: String(entry.text ?? '').slice(0, 200), done: Boolean(entry.completed)}));
      if (!state.items.has(item.id)) {
        const entry = {step: ++state.n, action: 'plan', label: '계획 업데이트', thought: said(state), ok: true, started: Date.now(), output: ''};
        state.items.set(item.id, entry);
        run.steps.push(entry);
      }
      state.items.get(item.id).output = run.todo.map((entry, index) => `${entry.done ? '[x]' : '[ ]'} ${index}. ${entry.title}`).join('\n');
      return;
    }
    if (item.type === 'error' && event.type === 'item.completed') {
      // Codex's own warning that it does not know the model is answered by the catalog it gets; others are shown.
      if (/model metadata/iu.test(item.message ?? '')) return;
      // Shown as Codex sent it, with nothing of the app's added.
      const message = String(item.message ?? '').trim();
      const [first, ...rest] = message.split('\n');
      if (first) run.steps.push({step: ++state.n, action: 'note', label: first.slice(0, 300), ok: false, started: Date.now(), output: rest.join('\n').trim()});
      return;
    }
    // Calls of the app's own tools are shown by the tools themselves (codexTools).
    if (item.type === 'mcp_tool_call' && item.server === 'snc') return;
    if ((item.type === 'web_search' || item.type === 'mcp_tool_call') && event.type === 'item.completed')
      run.steps.push({step: ++state.n, action: 'note', label: item.type === 'web_search' ? '웹 검색 · ' + String(item.query ?? '').slice(0, 120) : `도구 · ${item.server ?? ''} ${item.tool ?? ''}`,
        thought: said(state), ok: item.status !== 'failed', started: Date.now(), output: ''});
  }

  // Before Codex starts: each project file's size and time, and a copy of every file up to 1 MB (64 MB in all), so
  // a file it changes shows as a diff and is restored by 되돌리기.
  async function takeSnapshot(run, root) {
    const folder = path.join(directory, 'backups', run.id, 'snapshot');
    await mkdir(folder, {recursive: true, mode: 0o700});
    const files = await projectFiles(root, root, 20000).catch(() => []);
    const entries = new Map();
    let total = 0;
    await inParallel(files, 8, async name => {
      const info = await stat(path.join(root, name)).catch(() => null);
      if (!info?.isFile()) return;
      const entry = {size: info.size, mtime: info.mtimeMs, copy: null};
      entries.set(name, entry);
      if (info.size > 1024 * 1024 || total + info.size > 64 * 1024 * 1024) return;
      total += info.size;
      const copy = path.join(folder, createHash('sha256').update(name).digest('hex'));
      if (await copyFile(path.join(root, name), copy, fsConstants.COPYFILE_FICLONE).then(() => true, () => false)) entry.copy = copy;
    });
    return {folder, entries};
  }

  // Files Codex changed that no event named (a command's edits, new and deleted files), found by size and time.
  async function syncChanges(run, state) {
    const {root, snapshot} = state;
    const now = await projectFiles(root, root, 20000).catch(() => []);
    const names = new Set([...now, ...snapshot.entries.keys(), ...state.seen.keys()]);
    for (const name of names) {
      const info = await stat(path.join(root, name)).catch(() => null);
      const known = state.seen.get(name) ?? snapshot.entries.get(name) ?? null;
      const exists = Boolean(info?.isFile());
      if (!known && !exists) continue;
      if (known && exists && known.size === info.size && known.mtime === info.mtimeMs) continue;
      if (known?.gone && !exists) continue;
      await noteChange(run, state, name, {});
    }
  }

  // One file Codex changed: kept as it was before its first change, tracked, and shown as a step with its diff.
  async function noteChange(run, state, name, {thought = '', failed = false}) {
    const {root, snapshot} = state;
    const original = snapshot.entries.get(name);
    const full = path.join(root, name);
    const info = await stat(full).catch(() => null);
    const after = info?.isFile() ? await readFile(full).catch(() => null) : null;
    if (!Object.hasOwn(run.backups, name) && (!original || original.copy)) await run.keep(name, original ? await readFile(original.copy).catch(() => null) : null);
    // Its text before this change: as last seen ('' once deleted), else from the snapshot (null: too large to keep).
    const before = state.texts.has(name) ? state.texts.get(name) ?? '' : original?.copy ? await readFile(original.copy, 'utf8').catch(() => '') : original ? null : '';
    const text = after && after.length <= 1024 * 1024 && !after.includes(0) ? after.toString('utf8') : null;
    state.seen.set(name, info?.isFile() ? {size: info.size, mtime: info.mtimeMs} : {gone: true, size: -1, mtime: -1});
    // Written again with the same content (or still missing): nothing changed.
    if (text !== null && text === before) return;
    if (!after && (state.texts.has(name) ? state.texts.get(name) === undefined : !original)) return;
    state.texts.set(name, after ? text : undefined);
    const kind = !after ? 'deleted' : original || run.changes.some(change => change.path === name && change.kind !== 'deleted') ? 'modified' : 'added';
    track(run, name, kind);
    const action = kind === 'deleted' ? 'delete' : kind === 'added' ? 'write' : 'edit';
    let output;
    if (kind === 'deleted') output = `${name} 삭제함`;
    else if (text === null || before === null) output = `${name} 수정 완료 (비교할 수 없는 파일)`;
    else {
      const diff = lineDiff(before, text);
      const removed = diff.split('\n').filter(row => row.startsWith('-')).length, added = diff.split('\n').filter(row => row.startsWith('+')).length;
      const drift = formatDrift(before, text);
      output = kind === 'added' ? `${name} 새로 만듦 (${text.split('\n').length}줄)\n${diff}` : `${name} 수정 완료 (-${removed}줄 +${added}줄)\n${diff}` +
        (drift.length ? driftLead + drift.map(issue => '- ' + issue).join('\n') : '');
    }
    run.steps.push({step: ++state.n, action, label: `${labels[action]} · ${name}`, thought, ok: !failed, started: Date.now(), output: clip(output, 20000, 2000)});
  }

  async function loop(run) {
    const trail = [];
    try {
      const model = await run.connection();
      if (!model) throw new Error('설정에서 AI API를 먼저 등록하세요.');
      // /예상: the estimate alone, the same for both engines.
      if (run.mode === 'estimate') {
        await estimateWork(run, model, taskIntro(run, await workContext(run)), model.workEngine?.engine ?? 'snc');
        if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
        estimateAnswer(run);
        return;
      }
      // The Codex engine (설정 › 작업 엔진) does the task with Codex CLI, under the same checks.
      if (model.workEngine?.engine === 'codex' && run.mode !== 'script') {
        const handled = await codexLoop(run, model);
        if (handled) return;
      }
      const work = await workContext(run);
      const {root, preread} = work;
      if (preread.read.length) {
        run.related = new Set(preread.read);
        run.steps.push({step: 0, action: 'read', label: '미리 읽기 · ' + preread.read.join(', ').slice(0, 120), ok: true, started: Date.now(), seconds: 0,
          output: preread.text});
      }
      let intro = taskIntro(run, work);
      let limit = levelProfile(run.level);
      const gate = {finals: 0, reviews: 0};
      let unreadable = 0;
      if (deepWork(run) && !run.plan.length) await planCriteria(run, model, intro);
      if (wantsEstimate(run) && !run.estimate) {
        await estimateWork(run, model, intro, 'snc');
        intro = taskIntro(run, work);
      }
      for (let step = 1; step <= levelProfile(maxLevel).steps; step++) {
        if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
        // Bigger than it looked: the level rises (more room and reviews; from 7, success criteria), with the reason.
        const grown = grownLevel(run, step);
        if (grown > run.level) {
          const from = run.level, before = levelProfile(from), files = run.changes.length > before.files;
          run.level = grown;
          limit = levelProfile(grown);
          run.steps.push({step, action: 'note', label: `작업 규모 ${from} → ${grown}`, ok: true, started: Date.now(),
            output: `규모 ${from}(${levelName(from)})로 시작했지만 ${files ? `바뀐 파일이 ${run.changes.length}개` : Date.now() - run.started > before.minutes * 48000 ? `${Math.round((Date.now() - run.started) / 60000)}분이 지나` : `${step - 1}단계가 지나`} ` +
              `규모 ${grown}(${levelName(grown)})로 이어갑니다: 최대 ${limit.steps}단계·${limit.minutes}분, 검토 최대 ${limit.reviews}회${grown >= deepFrom ? ', 성공 기준을 정하고 검토를 통과할 때까지' : ''}.`});
          if (deepWork(run) && !run.criteria) await planCriteria(run, model, intro);
          if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
        }
        if (step > limit.steps || usedMinutes(run) > minutesFor(run)) break;
        // Most of the budget used: the agent is told once to wrap up.
        if (run.budget && !run.wrapUp && usedMinutes(run) >= run.budget * 0.8 && trail.length) {
          run.wrapUp = true;
          run.steps.push(wrapUpStep(run, step));
          trail.at(-1).output += '\n\n' + wrapUpNote(run);
        }
        const older = trail.slice(0, -(run.window ?? keep)).map(item => `${item.step}. ${item.label} → ${clip(item.output, 160).replace(/\s+/gu, ' ')}`).slice(run.window ? -60 : -200);
        const messages = [{role: 'system', content: instructions({goal: run.mode === 'goal', level: run.level, git: run.git, platform: process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux'})},
          {role: 'user', content: intro + (older.length ? '\n\nEARLIER STEPS (summarized):\n' + older.join('\n') : '') +
            (run.plan?.length ? (run.criteria ? '\n\nSUCCESS CRITERIA:\n' : '\n\nCURRENT PLAN:\n') + run.plan.map((item, index) => `${item.done ? '[x]' : '[ ]'} ${index}. ${item.title}`).join('\n') : '') +
            (run.todo?.length ? '\n\nWORK PLAN:\n' + run.todo.map((item, index) => `${item.done ? '[x]' : '[ ]'} ${index}. ${item.title}`).join('\n') : '')}];
        // When the model's context overflowed, fewer steps are kept word for word and results are cut shorter (Codex
        // compacts the same way before going on).
        // Only the latest two results go in full; older ones in the window are cut short, so each request stays small
        // and a local model answers faster (what it needs again it can read again).
        // File contents (read, batch) get the room readText already fitted them to, so they arrive whole.
        // Only the latest file result is sent whole; the one before it is cut to a few pages, so a file read once is
        // not sent in full twice (large requests are what a provider's token limit refuses with 429).
        const window = run.window ?? keep, room = (item, latest) => fileActions.has(item?.action) ? latest ? [readRoom(run) + 4000, 2000] : [6000, 1000]
          : run.window ? [3000, 1000] : [9000, 3000];
        const kept = trail.slice(-window);
        kept.forEach((item, index) => messages.push({role: 'assistant', content: index >= kept.length - 2 ? item.raw : clip(item.raw, 1200)},
          {role: 'user', content: 'RESULT:\n' + (index >= kept.length - 2 ? clip(item.output, ...room(item, index === kept.length - 1)) : clip(item.output, 1200, 400))}));
        if (!trail.length) messages.push({role: 'user', content: 'Begin. Answer with one JSON action.'});
        // A long context makes a model forget the progress line, so the last message asks for it (the chat shows it).
        messages[messages.length - 1] = {...messages.at(-1), content: messages.at(-1).content + (run.budget ? `\n\nTIME: ${Math.round(usedMinutes(run))} of ${run.budget} minutes used.` : '') + '\n\nNext: one JSON action that starts with "thought" — one or two Korean sentences telling the user what you found and what you do next.'};
        // Messages the user sent while the agent worked are followed from the next step.
        if (run.notes.length) {
          const said = run.notes.splice(0).join('\n');
          if (trail.length) trail.at(-1).output += '\n\nUSER MESSAGE WHILE YOU WORKED (follow it):\n' + said;
          else messages.push({role: 'user', content: 'USER MESSAGE (follow it):\n' + said});
          if (trail.length) messages[messages.length - 1].content = 'RESULT:\n' + clip(trail.at(-1).output, ...room(trail.at(-1), true));
          run.steps.push({step, action: 'note', label: '추가 지시 · ' + said.replace(/\s+/gu, ' ').slice(0, 80), output: said, started: Date.now(), ok: true});
        }
        run.phase = 'THINKING';
        run.live = '';
        // One cache key per run: the system prompt and intro repeat every step, so a server with prompt caching
        // answers later steps faster.
        const ask = list => model.agent({messages: list, signal: run.controller.signal, cacheKey: 'snc-work-' + run.id, onText: text => { run.live = text.slice(-1500); }});
        let reply = await ask(messages);
        // Too long for the model: shorten what is kept (twice at most) and ask again.
        for (let shrink = 0; reply.error === 'PROVIDER_CONTEXT_LIMIT' && shrink < 2 && !run.controller.signal.aborted; shrink++) {
          run.window = Math.max(2, Math.floor((run.window ?? keep) / 2));
          run.live = `대화가 모델의 한도를 넘어 앞 단계를 요약하고 다시 요청합니다 (최근 ${run.window}단계 유지)`;
          const shorter = messages.slice(0, 2).concat(messages.slice(2).slice(-run.window * 2)).map(message => message.role === 'user' && message.content.startsWith('RESULT:')
            ? {...message, content: clip(message.content, 3000, 1000)} : message);
          reply = await ask(shorter);
        }
        let action = parseAction(reply.content);
        if (!action && !run.controller.signal.aborted && (!reply.error || reply.error === 'PROVIDER_EMPTY_OUTPUT')) {
          reply = await ask([...messages, ...(reply.content ? [{role: 'assistant', content: clip(reply.content, 3000)}] : []),
            {role: 'user', content: 'Answer with exactly one JSON action as described, for example {"thought":"...","action":"read","path":"README.md"}.'}]);
          action = parseAction(reply.content);
        }
        // A failed request (timeout, dropped connection, busy server) is tried again with longer pauses before the work
        // stops; a goal waits longer, so a slow or briefly unavailable model does not end it.
        const tries = run.mode === 'goal' ? retries * 2 : Math.max(2, Math.ceil(retries * levelProfile(run.level).tries));
        for (let retry = 0; !action && reply.error && !['PROVIDER_CANCELLED', 'PROVIDER_QUOTA_EXHAUSTED', 'PROVIDER_USAGE_LIMIT', 'CONSOLE_API_KEY_UNAVAILABLE'].includes(reply.error) &&
            !/^PROVIDER_HTTP_(?:400|401|403|404)$/u.test(reply.error) && retry < tries && !run.controller.signal.aborted; retry++) {
          // Still limited (429) after the provider's own waits: the request is split down (fewer steps word for word,
          // shorter results), since a token-per-minute limit counts its size, and sent when the provider allows.
          const limited = reply.error === 'PROVIDER_HTTP_429' || reply.error === 'PROVIDER_REQUEST_LIMIT';
          if (limited) run.window = Math.max(2, Math.floor((run.window ?? keep) / 2));
          const until = limited && reply.retryAt > Date.now() ? Math.min(reply.retryAt - Date.now(), 5 * 60_000) : 0;
          run.live = limited ? `AI API 요청 한도(429) · 요청을 줄여 ${Math.max(1, Math.round((until || retryDelay * (retry + 1)) / 1000))}초 뒤 다시 요청 (${retry + 1}번째)`
            : `AI API 응답 오류(${reply.error}) · ${retry + 1}번째 다시 요청`;
          await new Promise(resolve => setTimeout(resolve, until || Math.min(60_000, retryDelay * (retry + 1))));
          if (run.controller.signal.aborted) break;
          const smaller = limited ? messages.slice(0, 2).concat(messages.slice(2).slice(-run.window * 2)).map(message => message.role === 'user' && message.content.startsWith('RESULT:')
            ? {...message, content: clip(message.content, readRoom(run), 1000)} : message) : messages;
          reply = await ask(reply.error === 'PROVIDER_EMPTY_OUTPUT' ? [...messages, {role: 'user', content: 'Your last answer was empty. Answer with exactly one JSON action.'}] : smaller);
          action = parseAction(reply.content);
        }
        if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
        // An answer that cannot be read as an action is sent back (up to three in a row) instead of ending the work.
        if (!action && !reply.error && (unreadable = (unreadable ?? 0) + 1) <= 3) {
          const said = String(reply.content ?? '').replace(/\s+/gu, ' ').slice(0, 300);
          run.steps.push({step, action: 'note', label: '응답 형식 다시 요청', output: said || '(빈 응답)', ok: false, started: Date.now()});
          trail.push({step, label: '응답 형식 다시 요청', raw: clip(reply.content ?? '', 1500),
            output: 'FORMAT: that answer was not one JSON action, so nothing was done. Answer with exactly one JSON action as described (for example {"thought":"...","action":"read","path":"README.md"}), or done when the work is finished.'});
          continue;
        }
        if (action) unreadable = 0;
        if (!action && reply.error === 'PROVIDER_USAGE_LIMIT') throw new Error('AI API 사용량 한도(요금제의 시간당·주간 한도)에 도달했습니다' +
          (reply.reset ? ` (초기화: ${reply.reset})` : '') + '. 한도가 초기화된 뒤 같은 작업을 다시 지시하세요. 지금까지의 변경은 작업 폴더에 남아 있습니다.');
        if (!action) throw new Error(reply.error ? 'AI API 요청이 실패했습니다: ' + reply.error
          : 'AI 응답에서 동작을 읽지 못했습니다. 받은 응답: ' + String(reply.content ?? '').replace(/\s+/gu, ' ').slice(0, 200));
        // Absolute paths inside the work folder are shown and used relative to it.
        if (typeof action.path === 'string' && path.isAbsolute(action.path)) {
          const relative = path.relative(root, action.path);
          if (!relative.startsWith('..') && !path.isAbsolute(relative)) action.path = relative.split(path.sep).join('/') || '.';
        }
        // A command keeps its whole text, shown while it runs (the label keeps only its first line).
        const entry = {step, action: action.action, label: describe(action), thought: String((/[가-힣A-Za-z]/u.test(action.thought ?? '') ? action.thought : '') || spokenBefore(reply.content) || '').slice(0, 400), started: Date.now(),
          ...(action.action === 'run' && typeof action.command === 'string' ? {command: await withScript(root, action.command.slice(0, 20000))} : {})};
        run.steps.push(entry);
        if (action.action === 'done' || action.action === 'ask') {
          const summary = action.action === 'ask' ? action.question : action.summary;
          const again = action.action === 'done' ? await doneGate(run, root, model, action, entry, Object.assign(gate, {step, limit})) : '';
          if (again) {
            trail.push({step, label: entry.label, raw: JSON.stringify({action: 'done', result: action.result, summary: clip(summary, 800)}), output: again});
            continue;
          }
          finish(run, action, entry);
          return;
        }
        const output = await perform(run, root, action, entry);
        const raw = JSON.stringify({...action, ...(action.content !== undefined ? {content: clip(action.content, 1200)} : {}),
          ...(action.old !== undefined ? {old: clip(action.old, 600), new: clip(action.new, 600)} : {})});
        trail.push({step, action: action.action, label: entry.label, raw, output});
        void persist(run);
      }
      run.result = 'info';
      run.summary = usedMinutes(run) > minutesFor(run) ? outOfTime(run) : `작업 한도(${limit.steps}단계)에 도달했습니다. 지금까지의 변경은 작업 폴더에 남아 있습니다. 이어서 진행하려면 같은 목표를 다시 지시하세요.`;
      run.status = 'COMPLETED';
    } catch (error) {
      if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
      run.status = 'FAILED';
      run.error = error.message;
    } finally {
      // Background commands and file servers end with the work.
      for (const service of run.services) killTree(service.child);
      await Promise.all(run.servers.map(server => server.close().catch(() => {})));
      run.phase = null;
      run.pending = null;
      run.live = '';
      run.finished = Date.now();
      // The content each changed file has now; 되돌리기 restores only files still like this.
      if (run.folder) for (const name of Object.keys(run.backups)) run.after[name] = fileHash(await readFile(path.join(run.folder, name)).catch(() => null));
      await persist(run);
      run.settled = true;
    }
  }
  const history_ = async sessionId => (await history()).filter(item => item.sessionId === sessionId);

  return {
    // integrations: the user's API/MCP connections for this run ({list(), writes(name), call({name, request, args}, signal)}).
    // minutes: a time budget (1–1440) the work is planned to and ends by; estimate: estimate the time before working.
    start({sessionId, goal, mode = 'task', level, size, route, context = '', connection, script, language, integrations, minutes, estimate}) {
      if (typeof sessionId !== 'string' || !/^[A-Za-z0-9-]{1,80}$/u.test(sessionId)) throw new Error('세션을 확인하세요.');
      if (typeof goal !== 'string' || !goal.trim() || goal.length > 8000) throw new Error('작업 내용을 확인하세요.');
      if (mode === 'script' && (typeof script !== 'string' || !script.trim() || script.length > 20000 || !scriptShells.test(String(language ?? ''))))
        throw new Error('실행할 스크립트를 확인하세요.');
      if (!modes.includes(mode)) throw new Error('작업 방식을 확인하세요.');
      if (minutes !== undefined && minutes !== null && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440)) throw new Error('작업 시간은 1분에서 24시간 사이로 정하세요.');
      if ((level !== undefined && !(Number.isInteger(level) && level >= 1 && level <= maxLevel)) || (size !== undefined && !Object.hasOwn(sizeLevels, size)))
        throw new Error(`작업 규모를 확인하세요 (1–${maxLevel}).`);
      if ([...runs.values()].some(run => run.status === 'RUNNING' && run.sessionId === sessionId)) throw new Error('이 세션에서 다른 작업이 진행 중입니다.');
      for (const [id, run] of runs) if (run.finished && Date.now() - run.finished > 30 * 60 * 1000) runs.delete(id);
      const id = randomUUID();
      // The 업무·직원·프로젝트 the request was identified as, kept with the run to show.
      const known = route && typeof route === 'object' && ['business', 'employee', 'project'].includes(route.type) && typeof route.id === 'string' && typeof route.name === 'string'
        ? {type: route.type, id: route.id.slice(0, 120), name: route.name.slice(0, 120), ...(route.by === 'MODEL' ? {by: 'MODEL'} : {})} : undefined;
      const run = {id, sessionId, mode, level: levelOf(mode, level, size), ...(known ? {route: known} : {}), goal: goal.trim(), context: String(context ?? '').slice(0, 6000), connection, status: 'RUNNING', phase: 'READING',
        ...(mode === 'script' ? {script, language: String(language).toLowerCase()} : {}),
        steps: [], changes: [], plan: [], notes: [], backups: {}, after: {}, servers: [], services: [], controller: new AbortController(), started: Date.now(),
        ...(integrations ? {integrations} : {}), ...(minutes ? {budget: minutes} : {}), ...(estimate === true ? {estimateWanted: true} : {})};
      // The content a file had before this run first changed it, kept so the run can be undone.
      run.keep = async (name, before) => {
        if (Object.hasOwn(run.backups, name)) return;
        run.backups[name] = Boolean(before);
        if (before) {
          const folder = path.join(directory, 'backups', id);
          await mkdir(folder, {recursive: true, mode: 0o700});
          await writeFile(path.join(folder, createHash('sha256').update(name).digest('hex')), before, {mode: 0o600});
        }
      };
      runs.set(id, run);
      void (mode === 'script' ? runScript(run) : loop(run));
      return {id};
    },
    status({id}) {
      const run = runs.get(id);
      if (!run) throw new Error('작업을 찾지 못했습니다.');
      return visible(run);
    },
    stop({id}) {
      const run = runs.get(id);
      if (run?.status === 'RUNNING') run.controller.abort();
      return {stopped: true};
    },
    note({id, text}) {
      const run = runs.get(id);
      if (run?.status !== 'RUNNING') throw new Error('진행 중인 작업이 없습니다.');
      if (typeof text !== 'string' || !text.trim() || text.length > 4000) throw new Error('전달할 내용을 입력하세요.');
      run.notes.push(text.trim());
      return {accepted: true};
    },
    // Undo a finished run: each file it changed goes back to its content before the run, unless it changed since.
    async revert({id}) {
      const run = runs.get(id) ?? (await history()).find(item => item.id === id);
      if (!run) throw new Error('작업을 찾지 못했습니다.');
      if (run.status === 'RUNNING' || (runs.has(id) && !run.settled)) throw new Error('작업을 먼저 중지하세요.');
      if (run.reverted) throw new Error('이미 되돌린 작업입니다.');
      const root = await folderOf(run.sessionId);
      if (!root || root !== run.folder) throw new Error('이 작업의 작업 폴더가 바뀌어 되돌릴 수 없습니다.');
      const restored = [], skipped = [];
      for (const [name, existed] of Object.entries(run.backups ?? {})) {
        const target = await workPath(root, name);
        const now = await readFile(target.full).catch(() => null);
        if (fileHash(now) !== (run.after?.[name] ?? null)) { skipped.push(name); continue; }
        if (existed) {
          const before = await readFile(path.join(directory, 'backups', run.id, createHash('sha256').update(name).digest('hex'))).catch(() => null);
          if (!before) { skipped.push(name); continue; }
          await mkdir(path.dirname(target.full), {recursive: true});
          await writeFile(target.full, before);
        } else if (now) await unlink(target.full);
        restored.push(name);
      }
      run.reverted = {at: Date.now(), restored, skipped};
      await persist(run);
      return run.reverted;
    },
    approve({id, decision}) {
      const run = runs.get(id);
      if (!run?.approvals || !['once', 'always', 'deny'].includes(decision)) throw new Error('승인할 요청이 없습니다.');
      run.approvals(decision);
      return {accepted: true};
    },
    async list({sessionId}) {
      if (typeof sessionId !== 'string') return {runs: []};
      const active = [...runs.values()].filter(run => run.sessionId === sessionId).map(run => visible(run));
      // A run saved as running whose process is gone (the app or PC restarted) is shown as interrupted, so the
      // prompt does not keep sending instructions to a run that no longer exists.
      const stored = (await history_(sessionId)).filter(item => !active.some(run => run.id === item.id))
        .map(item => item.status === 'RUNNING' ? {...item, status: 'STOPPED', error: '앱이 다시 시작되어 중단된 작업입니다.'} : item);
      return {runs: [...stored, ...active].sort((a, b) => a.started - b.started)};
    },
    // Every saved and running run in short, for 내 업무 기록 (the request, its answer and the 업무·직원·프로젝트 it was for).
    async records() {
      const active = [...runs.values()];
      const stored = (await history()).filter(item => !runs.has(item.id))
        .map(item => item.status === 'RUNNING' ? {...item, status: 'STOPPED', error: '앱이 다시 시작되어 중단된 작업입니다.'} : item);
      return [...stored, ...active].map(run => ({id: run.id, sessionId: run.sessionId, mode: run.mode, goal: run.goal, status: run.status,
        result: run.result, started: run.started, finished: run.finished, summary: run.summary, error: run.error, route: run.route,
        engine: run.engine ?? 'snc', changes: (run.changes ?? []).length}));
    },
  };
}

export {parseAction, listFolder, readText, searchFolder};
