// The work agent: the configured model works in the session's work folder the way a coding agent does. It looks
// around (list, search, read), changes files (write, edit, delete), runs commands and Playwright E2E tests, drives
// the work browser, and repeats until the task is done and verified. In goal mode it keeps going until an
// independent check agrees that the goal is met. Actions are JSON in plain text (one per answer), so it works with
// wire_api chat and responses alike, without tool-call support.
import {spawn} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {chmod, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, unlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {objects} from './browser-agent.mjs';
import {compareLines} from './web/file-changes-view.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const modes = ['task', 'goal', 'script'];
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
const skipDirs = new Set(['.git','node_modules','.venv','venv','__pycache__','dist','build','.next','.nuxt','coverage','target',
  '.idea','.vscode','.gradle','out','.cache','.turbo','.pytest_cache','.mypy_cache','.svelte-kit','bower_components','test-results',
  'playwright-report']);
// Never read or changed: Git internals and secrets.
const secretPart = /^(?:\.git|\.ssh|\.aws|\.gnupg|\.kube|\.azure|\.env(?:\.(?!example$|sample$|template$)[^/]*)?|id_rsa[^/]*|id_ed25519[^/]*|credentials(?:\.json)?|secrets?(?:\.json|\.ya?ml)?)$/iu;
const labels = {plan:'계획',list:'목록',read:'읽기',search:'검색',write:'작성',edit:'수정',delete:'삭제',run:'명령 실행',
  e2e:'E2E 테스트',browser:'브라우저 작업',batch:'여러 파일 확인',serve:'로컬 서버',service:'백그라운드 명령',done:'완료',ask:'질문',patch:'패치'};
const aliases = {ls:'list',tree:'list',dir:'list',list_files:'list',open:'read',cat:'read',view:'read',read_file:'read',
  grep:'search',find:'search',search_files:'search',create:'write',save:'write',write_file:'write',create_file:'write',
  replace:'edit',patch:'edit',edit_file:'edit',str_replace:'edit',remove:'delete',rm:'delete',delete_file:'delete',
  shell:'run',bash:'run',exec:'run',command:'run',run_command:'run',terminal:'run',playwright:'e2e',test_e2e:'e2e',
  browse:'browser',browser_task:'browser',static_server:'serve',http_server:'serve',start_server:'serve',logs:'service',process:'service',finish:'done',complete:'done',completed:'done',final:'done',answer:'done',report:'done',
  question:'ask',ask_user:'ask',todo:'plan',update_plan:'plan',checklist:'plan',apply_patch:'patch',applypatch:'patch',multi_edit:'edit',multiedit:'edit'};

const instructions = ({goal, level = 5, git, platform}) => `You are SNC Work Agent, an autonomous senior software engineer working in the user's work folder${git ? ' (a Git repository)' : ''} on ${platform}.
You finish the user's task yourself by taking actions one at a time. Each answer is exactly one JSON object (the action); you then get its result.
Long text for write/edit may follow the JSON in fenced blocks instead of JSON strings: write takes the first block as content; edit takes the first block as old and the second as new.
Actions:
{"action":"plan","steps":["...","..."],"done":[0]}  a short checklist of the work (and for a goal, its success criteria); update it as you go
{"action":"list","path":".","depth":2}
{"action":"batch","actions":[{"action":"read","path":"a.js"},{"action":"search","pattern":"login"}]}  up to 6 list/read/search at once (faster)
{"action":"search","pattern":"regex","path":"src","glob":"*.js"}
{"action":"read","path":"src/app.js","start":1,"end":300}
{"action":"write","path":"src/app.js","content":"the whole file"}
{"action":"edit","path":"src/app.js","old":"exact current text (unique)","new":"replacement","all":false}  returns the changed lines with their numbers
{"action":"edit","path":"src/app.js","edits":[{"old":"...","new":"..."},{"old":"...","new":"..."}]}  several changes to one file at once (all or none)
{"action":"patch","patch":"*** Begin Patch\n*** Update File: src/app.js\n@@ function login\n-  old line\n+  new line\n*** Add File: src/new.js\n+content\n*** Delete File: old.js\n*** End Patch"}  changes to several files at once (Codex apply_patch format; a fenced block after the JSON may hold the patch)
{"action":"delete","path":"old.txt"}
{"action":"run","command":"npm test","timeout":180}  shell command, already run in the work folder (no cd needed); one command at a time; reading, building and testing run at once, other commands wait for the user's approval
{"action":"run","command":"npm run dev","background":true}  a dev server or watcher: keeps running in the background (never use & or nohup); returns its first output and a service id
{"action":"service","id":1,"stop":false}  read a background command's latest output, or stop it
{"action":"serve","path":"."}  serve a folder of static files (HTML/JS/CSS) over http://127.0.0.1 for E2E or the browser, offline; returns the URL
{"action":"e2e","spec":"e2e/login.spec.js","grep":"optional test name"}  run Playwright E2E tests in the SNC work browser (Playwright is bundled; no install needed)
{"action":"browser","task":"what to do or check in the work browser, in Korean"}  the browser agent does it and reports
{"action":"ask","question":"..."}  only when you cannot continue without the user's decision or data
{"action":"done","result":"pass|fail|info","summary":"Korean Markdown report"}
Every action may carry "thought": one short Korean sentence on why.
How to work:
- Explore before changing: list, search and read the relevant files; read a file before you edit it.
- Use edit for focused changes (old must match the file exactly, including indentation), edits or patch to change several places or files in one step, write for new files or full rewrites. Prefer fewer, complete steps: batch reads, group related edits.
- Follow the project's conventions, language, style and existing tools. Keep changes minimal and complete; no placeholders or TODOs for the requested work.
- Verify like a careful engineer: run the project's tests, build, type check or lint (and E2E for UI flows); read failures, fix the cause, run again until they pass. If the project has no tests for the change, add a focused test or check it with a command.
- E2E tests: run them with the e2e action (not npx, which may download another Playwright). Write Playwright tests that import {test, expect} from 'snc-e2e' (Playwright Test connected to the SNC work browser), for example e2e/login.spec.js, and run them with the e2e action. A project with its own Playwright setup keeps it. A static page is served with serve; tests then open it by relative path (page.goto('/index.html')), because baseURL is set to the served address (never hard-code its port); an app with a dev server is started with run background:true first. Background servers stop when your work ends.
- The network may be unavailable: prefer what is installed (node, npm scripts, the bundled Playwright) over downloading packages.
- Keep the project's existing tests: never delete, replace or weaken them to make something pass; add new test files (E2E under e2e/) instead. When you finish, the project's own test command is run once more and must still pass.
- Never touch .git, secrets (.env, keys, credentials) or files outside the work folder; never invent credentials; no destructive commands (rm -rf, git reset --hard, force push) unless the user asked.
- When CONTEXT names a 업무, 직원 or 프로젝트, work in that role: plan by its stages and meet its completion criteria; report each criterion with its evidence.
- Done summary (Korean Markdown): what was done, the changed files, how it was verified (commands and results), and anything left. Use result pass when the task is done and verified, fail when it could not be done, info for answers without changes.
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
      const items = (Array.isArray(value.actions) ? value.actions : []).map(item => parseAction(JSON.stringify(item))).filter(item => item && ['list','read','search'].includes(item.action)).slice(0, 6);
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
  if (action.action === 'batch') return `${name} · ` + action.items.map(item => describe(item).replace(/^[^·]+· /u, '')).join(', ').slice(0, 120);
  return name;
}

const clip = (text, head, tail = 0) => {
  const value = String(text ?? '');
  if (value.length <= head + tail) return value;
  return value.slice(0, head) + `\n… (${value.length - head - tail}자 생략) …\n` + (tail ? value.slice(-tail) : '');
};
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

async function listFolder(root, input) {
  const {full, name} = await workPath(root, input.path || '.');
  const maxDepth = Math.min(5, Math.max(1, Number(input.depth) || 2));
  const lines = [];
  for await (const item of walk(root, full, 0, maxDepth)) {
    if (lines.length >= 400) { lines.push('… (400개까지 표시)'); break; }
    const relative = path.relative(full, item.full).split(path.sep).join('/');
    if (item.dir) lines.push('  '.repeat(item.depth) + relative.split('/').at(-1) + '/' + (item.skipped ? ' (생략)' : ''));
    else {
      const size = await stat(item.full).then(info => info.size).catch(() => 0);
      lines.push('  '.repeat(item.depth) + relative.split('/').at(-1) + ` (${size < 1024 ? size + 'B' : Math.round(size / 1024) + 'KB'})`);
    }
  }
  return `${name}/\n` + (lines.join('\n') || '(비어 있음)');
}

async function readText(root, input) {
  const {full, name} = await workPath(root, input.path);
  const info = await stat(full).catch(() => null);
  if (!info) throw new Error('파일이 없습니다: ' + name);
  if (info.isDirectory()) return listFolder(root, {path: name, depth: 1});
  if (info.size > 4 * 1024 * 1024) throw new Error('4MB가 넘는 파일은 읽지 않습니다: ' + name);
  const buffer = await readFile(full);
  if (isBinary(buffer)) return `${name}: 바이너리 파일 (${info.size}B)`;
  const lines = buffer.toString('utf8').split(/\r?\n/u);
  const start = Math.max(1, Number(input.start) || 1);
  const end = Math.min(lines.length, Number(input.end) || start + 599);
  const width = String(end).length;
  let body = '';
  for (let line = start; line <= end; line++) {
    body += String(line).padStart(width) + '| ' + lines[line - 1] + '\n';
    if (body.length > 60000) { body += `… (${line}줄까지 표시, start/end로 나머지를 읽으세요)\n`; break; }
  }
  return `${name} (${lines.length}줄${start > 1 || end < lines.length ? `, ${start}-${end}줄` : ''})\n${body}`;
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
  const matches = globTest(input.glob);
  const found = [];
  let files = 0;
  for await (const item of walk(root, full, 0, 12)) {
    if (item.dir || found.length >= 150 || files >= 6000) continue;
    const name = path.relative(root, item.full).split(path.sep).join('/');
    if (!matches(name)) continue;
    files++;
    const info = await stat(item.full).catch(() => null);
    if (!info || info.size > 1024 * 1024) continue;
    if (pattern.test(name)) found.push(`${name}: (파일 이름)`);
    const buffer = await readFile(item.full).catch(() => null);
    if (!buffer || isBinary(buffer)) continue;
    const lines = buffer.toString('utf8').split(/\r?\n/u);
    for (let index = 0; index < lines.length && found.length < 150; index++)
      if (pattern.test(lines[index])) found.push(`${name}:${index + 1}: ${lines[index].trim().slice(0, 220)}`);
  }
  return found.length ? found.join('\n') + (found.length >= 150 ? '\n… (150개까지 표시)' : '') : `"${input.pattern}"와 맞는 곳이 없습니다 (${files}개 파일 검색).`;
}

const fileHash = buffer => buffer ? createHash('sha256').update(buffer).digest('hex') : null;

async function writeText(root, run, name, content) {
  const target = await workPath(root, name);
  if (typeof content !== 'string') throw new Error('저장할 내용(content)이 없습니다.');
  if (Buffer.byteLength(content) > 2 * 1024 * 1024) throw new Error('2MB가 넘는 내용은 저장하지 않습니다.');
  const before = await readFile(target.full).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (before && isBinary(before)) throw new Error('바이너리 파일은 바꾸지 않습니다: ' + target.name);
  // Keep the file's line endings.
  const text = before && before.includes('\r\n') ? content.replace(/\r?\n/gu, '\r\n') : content;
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

// The changed lines with their numbers (like Claude Code's edit result), so the model sees what the file now says.
function changedLines(text, next) {
  if (!next) return '';
  const at = text.indexOf(next);
  if (at < 0) return '';
  const lines = text.split('\n'), first = text.slice(0, at).split('\n').length - 1, last = first + next.split('\n').length - 1;
  const from = Math.max(0, first - 2), to = Math.min(lines.length - 1, last + 2, from + 24);
  return lines.slice(from, to + 1).map((line, index) => `${String(from + index + 1).padStart(5)}  ${line}`).join('\n');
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
  let removed = 0, added = 0, places = 0, last = '';
  for (const [index, item] of edits.entries()) {
    if (typeof item.old !== 'string' || !item.old) throw new Error(`바꿀 원래 내용(old)을 지정하세요.${edits.length > 1 ? ` (${index + 1}번째 수정)` : ''}`);
    if (typeof item.new !== 'string') throw new Error(`새 내용(new)을 지정하세요.${edits.length > 1 ? ` (${index + 1}번째 수정)` : ''}`);
    const old = item.old.replace(/\r\n/gu, '\n'), next = item.new.replace(/\r\n/gu, '\n');
    try { text = replaceText(text, name, old, next, item.all).updated; }
    catch (error) { throw new Error(error.message + (edits.length > 1 ? ` (${index + 1}번째 수정, 파일은 바뀌지 않았습니다)` : '')); }
    places += 1;
    removed += old.split('\n').length;
    added += next.split('\n').length;
    last = next;
  }
  await writeText(root, run, name, crlf ? text.replace(/\n/gu, '\r\n') : text);
  const view = changedLines(text, last);
  return `${name} 수정 완료 (${places}곳, -${removed}줄 +${added}줄)` + (view ? '\n' + view : '');
}

// Codex's patch format (*** Begin Patch … *** End Patch): add, update (with @@ hunks, optional move) and delete
// files in one action. Every hunk is checked first; nothing is written unless all of them apply.
export function parsePatch(text) {
  const lines = String(text ?? '').replace(/\r\n/gu, '\n').split('\n');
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
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1', ...extra};
}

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

export function createWorkAgent({directory, account = () => '', browser, browserAgent, folderOf, retries = 4, retryDelay = 8000}) {
  const runs = new Map();
  const trusted = new Set();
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
    const {controller, connection, approvals, live, keep, notes, servers, services, ...rest} = run;
    const steps = rest.steps.map(step => ({...step, output: stored ? clip(step.output, 2500, 1500) : clip(step.output, 6000, 2000)}));
    return stored ? {...rest, steps} : {...rest, steps, live: live ?? ''};
  }

  // The address of the folder served last (serve): E2E tests open pages by relative path against it.
  const baseAddress = run => run.servers?.length ? {SNC_BASE_URL: run.servers.at(-1).url} : {};

  // The project's own test command, run once more when the work is reported done (as a careful engineer would).
  async function projectTest(root) {
    const scripts = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8').catch(() => '{}') || '{}')?.scripts ?? {};
    return typeof scripts.test === 'string' && !/no test specified/u.test(scripts.test) ? 'npm test' : null;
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
        const parts = await Promise.all(action.items.map(item => act(run, root, item).then(text => text, error => '실패: ' + error.message)));
        return action.items.map((item, index) => `### ${describe(item)}\n${clip(parts[index], 20000)}`).join('\n\n');
      }
      case 'list': return listFolder(root, action);
      case 'read': return readText(root, action);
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
          run.lastChecks = [...(run.lastChecks ?? []), {command: action.command, code: result.code, output: clip(result.output, 1500, 2500)}].slice(-4);
          return `(앱에 포함된 Playwright로 작업 브라우저에서 실행) 종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과)' : ''} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
        }
        const entry = /playwright|snc-e2e|e2e/iu.test(action.command) ? await ensureBrowser().catch(() => null) : null;
        if (action.background) return startService(run, action.command, cwd, commandEnvironment(entry ? {SNC_BROWSER_CDP: entry.endpoint, ...baseAddress(run)} : {}));
        const result = await runProcess(action.command, [], {cwd, shell: true, signal: run.controller.signal,
          timeout: Math.min(900, Math.max(5, Number(action.timeout) || 180)) * 1000,
          env: commandEnvironment(entry ? {SNC_BROWSER_CDP: entry.endpoint, ...baseAddress(run)} : {}), onOutput: text => { run.live = text; }});
        run.lastChecks = [...(run.lastChecks ?? []), {command: action.command, code: result.code, output: clip(result.output, 1500, 2500)}].slice(-4);
        return `종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과로 중단)' : ''}${result.error ? ' · ' + result.error : ''} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
      }
      case 'e2e': {
        const result = await e2e(run, root, action);
        run.lastChecks = [...(run.lastChecks ?? []), {command: 'e2e ' + (action.spec ?? ''), code: result.code, output: clip(result.output, 1500, 2500)}].slice(-4);
        return `Playwright 종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과)' : ''} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
      }
      case 'browser': return browserTask(run, action.task ?? '');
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
      default: throw new Error('알 수 없는 동작입니다.');
    }
  }

  async function gitState(root) {
    const result = await runProcess('git', ['status', '--short', '--branch'], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
    return result?.code === 0 ? result.output.trim() : null;
  }
  async function gitDiff(root) {
    const result = await runProcess('git', ['diff', '--stat', 'HEAD'], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
    const patch = await runProcess('git', ['diff', 'HEAD'], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
    return result?.code === 0 ? clip(result.output + '\n' + (patch?.output ?? ''), 9000, 0) : '';
  }

  // Without Git, the change of each file this run touched, from the copy kept before its first change (lines removed
  // and added, enough for a reviewer to see what was taken out).
  // Without Git, the change of each file this run touched as a real line diff against the copy kept before its first
  // change (with two lines of context), so a reviewer sees exactly what was added and taken out, repeated lines included.
  // What the reviewer reads: Git's diff plus the new files Git does not track yet, or the backup diff without Git.
  async function workDiff(run, root) {
    if (!run.git) return backupDiff(run, root);
    const tracked = await gitDiff(root);
    const untracked = await runProcess('git', ['ls-files', '--others', '--exclude-standard'], {cwd: root, timeout: 8000, env: commandEnvironment()}).catch(() => null);
    const fresh = new Set(String(untracked?.output ?? '').split('\n').map(line => line.trim()).filter(Boolean));
    const added = [];
    for (const change of run.changes.filter(item => item.kind === 'added' && fresh.has(item.path)).slice(0, 8)) {
      const text = await readFile(path.join(root, change.path), 'utf8').catch(() => null);
      if (text !== null) added.push(`--- /dev/null\n+++ ${change.path} (새 파일)\n` + lineDiff('', text));
    }
    return clip([tracked, ...added].filter(Boolean).join('\n\n'), 16000, 0);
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
    return {met: false, missing: '검토 결과를 받지 못했습니다. 남은 확인(테스트 실행과 기준별 근거)을 마친 뒤 다시 완료하세요.'};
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
    }
  }

  async function loop(run) {
    const trail = [];
    try {
      const model = await run.connection();
      if (!model) throw new Error('설정에서 AI API를 먼저 등록하세요.');
      const root = await folderOf(run.sessionId);
      if (!root) throw new Error('먼저 작업 폴더를 선택하세요. (프롬프트의 폴더 버튼)');
      run.folder = root;
      const git = await gitState(root);
      run.git = Boolean(git);
      const top = await listFolder(root, {path: '.', depth: levelProfile(run.level).context}).catch(() => '');
      // The project's own instructions for agents, as Codex (AGENTS.md) and Claude Code (CLAUDE.md) read them.
      const guides = [];
      for (const name of ['AGENTS.md', 'CLAUDE.md', '.snc/instructions.md', '.github/copilot-instructions.md', 'CONTRIBUTING.md']) {
        const text = await readFile(path.join(root, name), 'utf8').catch(() => null);
        if (text?.trim()) guides.push(`--- ${name} ---\n${clip(text.trim(), 5000)}`);
        if (guides.join('').length > 8000) break;
      }
      const earlier = (await history_(run.sessionId)).filter(item => item.id !== run.id).slice(-3)
        .map(item => `- ${item.mode === 'goal' ? '목표' : '작업'}: ${clip(item.goal, 200)} → ${item.status}/${item.result ?? ''}: ${clip(item.summary ?? item.error ?? '', 600)}`);
      const intro = [`${run.mode === 'goal' ? 'GOAL' : 'TASK'}: ${run.goal}`,
        run.context ? 'CONTEXT (the session\'s work target; follow it):\n' + clip(run.context, 4000) : '',
        earlier.length ? 'EARLIER IN THIS SESSION:\n' + earlier.join('\n') : '',
        guides.length ? 'PROJECT INSTRUCTIONS (follow them):\n' + guides.join('\n\n') : '',
        `WORK FOLDER: ${root}`, git ? 'GIT STATUS:\n' + clip(git, 1500) : 'Not a Git repository.', 'FILES:\n' + clip(top, run.level <= 10 ? 3000 : 6000)].filter(Boolean).join('\n\n');
      let limit = levelProfile(run.level);
      let reviews = 0, finals = 0, unreadable = 0;
      // A goal (or long task) starts from its success criteria: checkable statements the work and the reviewer are held to.
      const planCriteria = async () => {
        run.phase = 'PLANNING';
        const reply = await model.agent({signal: run.controller.signal, onText: () => {}, messages: [
          {role: 'system', content: 'List the success criteria of the goal: 3 to 7 short, checkable Korean statements (what must exist or pass, and how it is verified). Answer with one JSON object: {"criteria":["..."]}.'},
          {role: 'user', content: intro}]}).catch(() => null);
        for (const candidate of objects(String(reply?.content ?? '').replace(/<think>[\s\S]*?<\/think>/giu, ''))) {
          try {
            const value = JSON.parse(candidate);
            const criteria = (value.criteria ?? value.steps ?? []).map(item => String(typeof item === 'object' ? item.title ?? item.text ?? JSON.stringify(item) : item).slice(0, 200)).filter(Boolean).slice(0, 10);
            if (criteria.length) { run.plan = criteria.map(title => ({title, done: false})); run.criteria = true; break; }
          } catch {}
        }
        if (run.plan.length) run.steps.push({step: run.steps.length ? run.steps.at(-1).step : 0, action: 'plan', label: '성공 기준 정리 · ' + run.plan.length + '개', ok: true, started: Date.now(),
          output: run.plan.map((item, index) => `${index}. ${item.title}`).join('\n')});
      };
      if (deepWork(run) && !run.plan.length) await planCriteria();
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
          if (deepWork(run) && !run.criteria) await planCriteria();
          if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
        }
        if (step > limit.steps || Date.now() - run.started > limit.minutes * 60000) break;
        const older = trail.slice(0, -(run.window ?? keep)).map(item => `${item.step}. ${item.label} → ${clip(item.output, 160).replace(/\s+/gu, ' ')}`).slice(run.window ? -60 : -200);
        const messages = [{role: 'system', content: instructions({goal: run.mode === 'goal', level: run.level, git: run.git, platform: process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux'})},
          {role: 'user', content: intro + (older.length ? '\n\nEARLIER STEPS (summarized):\n' + older.join('\n') : '') +
            (run.plan?.length ? (run.criteria ? '\n\nSUCCESS CRITERIA:\n' : '\n\nCURRENT PLAN:\n') + run.plan.map((item, index) => `${item.done ? '[x]' : '[ ]'} ${index}. ${item.title}`).join('\n') : '') +
            (run.todo?.length ? '\n\nWORK PLAN:\n' + run.todo.map((item, index) => `${item.done ? '[x]' : '[ ]'} ${index}. ${item.title}`).join('\n') : '')}];
        // When the model's context overflowed, fewer steps are kept word for word and results are cut shorter (Codex
        // compacts the same way before going on).
        // Only the latest two results go in full; older ones in the window are cut short, so each request stays small
        // and a local model answers faster (what it needs again it can read again).
        const window = run.window ?? keep, room = run.window ? [3000, 1000] : [9000, 3000];
        const kept = trail.slice(-window);
        kept.forEach((item, index) => messages.push({role: 'assistant', content: index >= kept.length - 2 ? item.raw : clip(item.raw, 1200)},
          {role: 'user', content: 'RESULT:\n' + (index >= kept.length - 2 ? clip(item.output, ...room) : clip(item.output, 1200, 400))}));
        if (!trail.length) messages.push({role: 'user', content: 'Begin. Answer with one JSON action.'});
        // Messages the user sent while the agent worked are followed from the next step.
        if (run.notes.length) {
          const said = run.notes.splice(0).join('\n');
          if (trail.length) trail.at(-1).output += '\n\nUSER MESSAGE WHILE YOU WORKED (follow it):\n' + said;
          else messages.push({role: 'user', content: 'USER MESSAGE (follow it):\n' + said});
          if (trail.length) messages[messages.length - 1].content = 'RESULT:\n' + clip(trail.at(-1).output, ...room);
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
        for (let retry = 0; !action && reply.error && !['PROVIDER_CANCELLED', 'PROVIDER_QUOTA_EXHAUSTED', 'CONSOLE_API_KEY_UNAVAILABLE'].includes(reply.error) &&
            !/^PROVIDER_HTTP_(?:400|401|403|404)$/u.test(reply.error) && retry < tries && !run.controller.signal.aborted; retry++) {
          run.live = `AI API 응답 오류(${reply.error}) · ${retry + 1}번째 다시 요청`;
          await new Promise(resolve => setTimeout(resolve, Math.min(60_000, retryDelay * (retry + 1))));
          if (run.controller.signal.aborted) break;
          reply = await ask(reply.error === 'PROVIDER_EMPTY_OUTPUT' ? [...messages, {role: 'user', content: 'Your last answer was empty. Answer with exactly one JSON action.'}] : messages);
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
        if (!action) throw new Error(reply.error ? 'AI API 요청이 실패했습니다: ' + reply.error
          : 'AI 응답에서 동작을 읽지 못했습니다. 받은 응답: ' + String(reply.content ?? '').replace(/\s+/gu, ' ').slice(0, 200));
        // Absolute paths inside the work folder are shown and used relative to it.
        if (typeof action.path === 'string' && path.isAbsolute(action.path)) {
          const relative = path.relative(root, action.path);
          if (!relative.startsWith('..') && !path.isAbsolute(relative)) action.path = relative.split(path.sep).join('/') || '.';
        }
        // A command keeps its whole text, shown while it runs (the label keeps only its first line).
        const entry = {step, action: action.action, label: describe(action), thought: String(action.thought ?? '').slice(0, 400), started: Date.now(),
          ...(action.action === 'run' && typeof action.command === 'string' ? {command: await withScript(root, action.command.slice(0, 20000))} : {})};
        run.steps.push(entry);
        if (action.action === 'done' || action.action === 'ask') {
          const summary = action.action === 'ask' ? action.question : action.summary;
          // After changes, the project's tests must still pass before the work counts as done.
          const command = action.action === 'done' && action.result !== 'fail' && run.changes.length && finals < 6 && step < limit.steps ? await projectTest(root) : null;
          if (command) {
            finals++;
            run.phase = 'VERIFYING';
            const result = await runProcess(command, [], {cwd: root, shell: true, signal: run.controller.signal, timeout: 300_000,
              env: commandEnvironment(), onOutput: text => { run.live = text; }});
            const output = `종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과)' : ''} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
            run.lastChecks = [...(run.lastChecks ?? []), {command, code: result.code, output: clip(result.output, 1500, 2500)}].slice(-4);
            if (result.code !== 0) {
              entry.label = '최종 확인 · ' + command + ' 실패';
              entry.output = output;
              entry.ok = false;
              trail.push({step, label: entry.label, raw: JSON.stringify({action: 'done', result: action.result, summary: clip(summary, 800)}),
                output: `FINAL CHECK: the project's tests fail after your change (${command}). Fix the cause; keep the existing tests (do not delete or rewrite them).\n` + clip(output, 6000, 2000)});
              continue;
            }
            run.steps.splice(run.steps.indexOf(entry), 0, {step, action: 'run', label: '최종 확인 · ' + command, output, ok: true, started: Date.now(), seconds: result.seconds});
          }
          const deep = deepWork(run), goal = run.mode === 'goal';
          let checked = deep || (action.result === 'pass' && run.changes.length > 0 && reviews < limit.reviews);
          const diff = checked && action.action === 'done' ? await workDiff(run, root).catch(() => '') : '';
          // A small task that only adds (nothing removed or deleted) and whose project tests passed is done without
          // the extra review call, so simple work finishes fast; anything that takes something out is still reviewed.
          // A short task is reviewed only when it took something out: a deleted file or more than a few lines (a
          // one-line fix is checked by its own verification, not a second model).
          if (checked && !deep && (smallAddition(diff, run.changes) || (run.level <= 10 && !removes(diff, run.changes, 5)))) checked = false;
          if (checked && action.action === 'done' && reviews < limit.reviews && step < limit.steps) {
            run.phase = 'REVIEWING';
            const verdict = await review(run, root, model, action, diff);
            reviews++;
            run.lastVerdict = verdict;
            if (!verdict.met) {
              entry.label = goal ? '목표 검토 · 아직 미달성' : deep ? '작업 검토 · 아직 미완료' : '변경 검토 · 보완 필요';
              entry.output = verdict.missing || (goal ? '목표가 아직 충족되지 않았습니다.' : deep ? '작업이 아직 끝나지 않았습니다.' : '변경을 보완해야 합니다.');
              trail.push({step, label: entry.label, raw: JSON.stringify({action: 'done', result: action.result, summary: clip(summary, 800)}),
                output: `REVIEWER: the ${goal ? 'goal is NOT met' : deep ? 'task is NOT complete' : 'change is NOT acceptable'} yet. Missing: ` + entry.output + '\nContinue working until it is fixed and verified, then done again.'});
              continue;
            }
            entry.label = goal ? '목표 달성 확인' : deep ? '작업 완료 확인' : '변경 검토 통과';
            if (deep) run.plan = run.plan.map(item => ({...item, done: true}));
          }
          run.result = action.action === 'ask' ? 'question' : ['pass', 'fail'].includes(action.result) ? action.result : 'info';
          run.summary = String(summary ?? '').slice(0, 12000) || '(요약 없음)';
          // Out of reviews with the goal still not met: reported as not met, with what is missing, never as a pass.
          if (action.action === 'done' && deepWork(run) && run.lastVerdict && !run.lastVerdict.met && !/^(?:목표 달성|작업 완료) 확인/u.test(entry.label)) {
            run.result = 'fail';
            entry.label = run.mode === 'goal' ? '목표 검토 한도 · 미달성' : '작업 검토 한도 · 미완료';
            run.summary += '\n\n**검토 결과 아직 남은 일**\n' + run.lastVerdict.missing;
          }
          entry.output = action.action === 'ask' ? '사용자 답변 대기' : '완료';
          run.status = 'COMPLETED';
          return;
        }
        run.phase = 'ACTING';
        let output;
        // A command or test that ended with a non-zero exit code counts as a failed step.
        try { output = String(await act(run, root, action)); entry.ok = !/^(?:\(앱에 포함된 Playwright[^)]*\) |Playwright )?종료 코드 (?!0 )/u.test(output); }
        catch (error) { output = '실패: ' + error.message; entry.ok = false; }
        entry.output = output;
        entry.seconds = Math.round((Date.now() - entry.started) / 100) / 10;
        run.live = '';
        const raw = JSON.stringify({...action, ...(action.content !== undefined ? {content: clip(action.content, 1200)} : {}),
          ...(action.old !== undefined ? {old: clip(action.old, 600), new: clip(action.new, 600)} : {})});
        trail.push({step, label: entry.label, raw, output});
        void persist(run);
      }
      run.result = 'info';
      run.summary = `작업 한도(${limit.steps}단계 또는 ${limit.minutes}분)에 도달했습니다. 지금까지의 변경은 작업 폴더에 남아 있습니다. 이어서 진행하려면 같은 목표를 다시 지시하세요.`;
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
    }
  }
  const history_ = async sessionId => (await history()).filter(item => item.sessionId === sessionId);

  return {
    start({sessionId, goal, mode = 'task', level, size, route, context = '', connection, script, language}) {
      if (typeof sessionId !== 'string' || !/^[A-Za-z0-9-]{1,80}$/u.test(sessionId)) throw new Error('세션을 확인하세요.');
      if (typeof goal !== 'string' || !goal.trim() || goal.length > 8000) throw new Error('작업 내용을 확인하세요.');
      if (mode === 'script' && (typeof script !== 'string' || !script.trim() || script.length > 20000 || !scriptShells.test(String(language ?? ''))))
        throw new Error('실행할 스크립트를 확인하세요.');
      if (!modes.includes(mode)) throw new Error('작업 방식을 확인하세요.');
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
        steps: [], changes: [], plan: [], notes: [], backups: {}, after: {}, servers: [], services: [], controller: new AbortController(), started: Date.now()};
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
      if (run.status === 'RUNNING') throw new Error('작업을 먼저 중지하세요.');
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
      const stored = (await history_(sessionId)).filter(item => !active.some(run => run.id === item.id));
      return {runs: [...stored, ...active].sort((a, b) => a.started - b.started)};
    },
  };
}

export {parseAction};
