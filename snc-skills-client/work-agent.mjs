// The work agent: every task in the session's work folder is Codex's (Codex CLI, `codex exec`). The app runs it,
// shows what it says, runs and changes as steps, keeps each changed file so the run can be undone, and gives it the
// app's own tools as an MCP server: commands outside its sandbox, the work browser (browser_open/read/act and the
// multi-cursor swarm of Codex agents), Playwright E2E, the knowledge bank and the user's API/MCP connections.
import {spawn} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {constants as fsConstants, existsSync} from 'node:fs';
import {copyFile, link, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, stat, unlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createMouseSwarm, swarmReport, swarmTasks} from './mouse-swarm.mjs';
import {gentle} from './background.mjs';
import {repairPatch} from './patch-text.mjs';
import {codexCatalog, codexConfig, exploration, forkCodexThread, reasoningEfforts, windowsSandboxSettings, findCodex, mcpResponder, overrideCodex, quietCodexNotice, shownCommand, startCodexGateway} from './codex-engine.mjs';
import {codexHome, codexPin, codexSetup, installedCodex, prepareCodex} from './codex-install.mjs';
import {claudeEnvironment, claudeHome, claudeMessageBefore, claudePin, claudeSetup, installedClaude, overrideClaude, prepareClaude, startClaudeGateway} from './claude-engine.mjs';
import {lessonsText, validScope} from './lessons.mjs';
import {gitProgram} from './git-program.mjs';
import {plainError} from './plain-error.mjs';
import {compareLines} from './web/file-changes-view.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// estimate: how long the work would take, without doing it.
const modes = ['task', 'goal', 'script', 'estimate'];
// Reasoning levels the command prompt offers for one request (the levels the app's Codex model catalog declares).
export const efforts = reasoningEfforts;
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
const skipDirs = new Set(['.git','node_modules','.venv','venv','__pycache__','dist','build','.next','.nuxt','coverage','target',
  '.idea','.vscode','.gradle','out','.cache','.turbo','.pytest_cache','.mypy_cache','.svelte-kit','bower_components','test-results',
  'playwright-report','site-packages','.tox','.parcel-cache','.angular']);
// Never read or changed: Git internals and secrets.
const secretPart = /^(?:\.git|\.ssh|\.aws|\.gnupg|\.kube|\.azure|\.env(?:\.(?!example$|sample$|template$)[^/]*)?|id_rsa[^/]*|id_ed25519[^/]*|credentials(?:\.json)?|secrets?(?:\.json|\.ya?ml)?)$/iu;
const labels = {plan:'계획',list:'목록',read:'읽기',search:'검색',write:'작성',edit:'수정',delete:'삭제',run:'명령 실행',
  e2e:'E2E 테스트',pdf:'PDF 저장',web_open:'브라우저 열기',web_read:'브라우저 읽기',web_act:'브라우저 조작',swarm:'멀티 커서 작업',batch:'여러 파일 확인',serve:'로컬 서버',service:'백그라운드 명령',done:'완료',ask:'질문',patch:'패치',
  connections:'연결 목록',connection:'외부 연결',knowledge:'지식 검색',document:'지식 문서',lesson:'학습'};
const browserTools = {browser_open: 'web_open', browser_read: 'web_read', browser_act: 'web_act'};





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
  if (action.action === 'pdf') return `${name} · ${String(action.path ?? action.title ?? '').slice(0,100)}`;
  if (action.action === 'lesson') return `${name} · ${String(action.text ?? '').replace(/\s+/gu, ' ').slice(0, 100)}`;
  if (action.action === 'web_open') return `${name} · ${String(action.url ?? '').slice(0,100)}`;
  if (action.action === 'web_act') return `${name} · ${String(action.kind ?? '')}${action.id ? ' ' + action.id + '번' : ''}${action.text ? ' "' + String(action.text).slice(0, 40) + '"' : action.key ? ' ' + action.key : ''}`;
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



const clip = (text, head, tail = 0) => {
  const value = String(text ?? '');
  if (value.length <= head + tail) return value;
  return value.slice(0, head) + `\n… (${value.length - head - tail}자 생략) …\n` + (tail ? value.slice(-tail) : '');
};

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
      child = spawn(gitProgram(), ['-c', 'core.quotePath=false', 'ls-files', '-co', '--exclude-standard', '-z', '--', '.'],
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







const fileHash = buffer => buffer ? createHash('sha256').update(buffer).digest('hex') : null;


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

/** An answer that opens with a progress remark ("…확인했습니다. 결과를 정리해 드리겠습니다.") instead of its conclusion. */

/** Checks whose last run failed, when the answer's first sentence does not say so: [{command, code}]. */

const driftLead ='\n\n주의 · 파일 형식이 바뀌었습니다 (줄 비교에는 보이지 않음):\n';

/** Paths in `git status --porcelain=v1 -z` output: each changed or untracked file (a rename's new and old path). */

function track(run, name, kind) {
  const previous = run.changes.find(change => change.path === name);
  if (!previous) run.changes.push({path: name, kind});
  else if (kind === 'deleted') previous.kind = previous.kind === 'added' ? 'removed-new' : 'deleted';
  else if (previous.kind === 'deleted') previous.kind = 'modified';
  run.changes = run.changes.filter(change => change.kind !== 'removed-new');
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
    else {
      // Asked to end first, so it ends what it started itself (a shell command in a process group of its own);
      // killed if it has not ended two seconds later.
      process.kill(-child.pid, 'SIGTERM');
      const pid = child.pid;
      setTimeout(() => { if (child.exitCode === null && child.signalCode === null) { try { process.kill(-pid, 'SIGKILL'); } catch {} } }, 2000).unref();
    }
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
    // timeout 0: no limit (a script the user runs without a time budget).
    const timer = timeout ? setTimeout(() => { timedOut = true; killTree(child); }, timeout) : null;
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
  'HTTP_PROXY','HTTPS_PROXY','NO_PROXY','http_proxy','https_proxy','no_proxy','NODE_EXTRA_CA_CERTS','SSL_CERT_FILE','CLAUDE_CODE_GIT_BASH_PATH'];
/** The environment for commands: ordinary OS settings only, never the app's keys, plus the bundled runtime and E2E modules. */
// Codex's own directives in its answers (the Codex app draws them as file cards): a citation of a file becomes the
// file's path, relative to the work folder when it is inside it.
export function codexMarkup(text, root = '') {
  return String(text ?? '').replace(/:codex-file-citation\{([^}\n]*)\}/gu, (whole, attributes) => {
    const file = /\bpath="([^"]+)"/u.exec(attributes)?.[1];
    if (!file) return '';
    const relative = root && path.isAbsolute(file) ? path.relative(root, file) : file;
    return '📄 `' + (relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative.split(path.sep).join('/') : file) + '`';
  }).replace(/\n{3,}/gu, '\n\n').trim();
}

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

/** A change that takes something out: a deleted file, or more than a few removed or changed lines. */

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

// projectMap(folder): the analysed file and resource maps of the project that holds the folder, as a summary
// ({brief}) or null (project-maps.mjs briefForFolder).
// knowledge: the 지식 뱅크 (skills, workflows, 업무·직원·프로젝트 documents, the user's records) as {search(query), read(kind, id)}.
// codexData: where the app installs its pinned Codex when the app folder has none (see codex-install.mjs).
// A Codex failure from the model server's limits: 'usage' (a used-up plan window or balance — GLM 1308/1310/1113),
// 'limit' (429 too many at once or too often, model busy — GLM 1302/1303/1305), 'busy' (502/503/504, a dropped
// stream), else null.
export function rateLimited(error) {
  const text = String(error ?? '');
  if (/\b(?:1308|1310|1113)\b|usage limit|insufficient[_ ](?:quota|balance)|quota exceeded|使用上限|额度|余额不足/iu.test(text)) return 'usage';
  // Said outright (429, the server's own limit codes): a limit.
  if (/\b429\b|too many requests|rate[ _-]?limit|\b(?:1302|1303|1305)\b|并发|频率/iu.test(text)) return 'limit';
  // Briefly down (502/503/504/529, a dropped stream) — also when it says "overloaded" or "busy" with it: waited out.
  if (/\b(?:50[234]|529)\b|bad gateway|service unavailable|gateway time-?out|stream disconnected|exceeded retry limit/iu.test(text)) return 'busy';
  if (/concurren|overloaded|server (?:is )?busy|繁忙/iu.test(text)) return 'limit';
  return null;
}

// The conversation a session's next request goes on with (one per engine, work folder and mode), from its runs:
// the thread of the last run still in the conversation. Right after going back to a past point (rewind: the runs from
// that point on left the conversation, but their turns are still in that thread) it is the thread as it was at that
// point — the rewind's branch (a fork Codex made, or for Claude Code the message to resume at).
// → {previous: {codexThread, resumeAt, codexRules, lessonsGiven} | null, rewound, lost (the past conversation could
// not be gone back to: a new one starts), kept: the runs still in the conversation}.
export function conversationHead(records, run) {
  const mine = item => item.id !== run.id && item.folder === run.folder && (item.codexMode ?? 'api') === (run.codexMode ?? 'api') && (item.engine ?? 'codex') === run.engine;
  const same = records.filter(mine).sort((a, b) => a.started - b.started);
  const out = item => item.rewound === true || Boolean(item.rewoundFrom);
  const kept = same.filter(item => !out(item));
  const last = kept.filter(item => item.codexThread).at(-1) ?? null;
  if (!same.some(item => out(item) && item.started > (last?.started ?? -Infinity))) return {previous: last, rewound: false, lost: false, kept};
  const branch = records.filter(item => item.branch && Number.isFinite(item.branch.at)).sort((a, b) => a.branch.at - b.branch.at).at(-1)?.branch;
  if (branch && branch.engine === run.engine && branch.folder === run.folder && (branch.mode ?? 'api') === (run.codexMode ?? 'api') && branch.at > (last?.started ?? -Infinity))
    return {previous: branch.thread ? {codexThread: branch.thread, resumeAt: branch.resumeAt ?? null, codexRules: last?.codexRules, lessonsGiven: last?.lessonsGiven} : null,
      rewound: true, lost: !branch.thread && Boolean(branch.failed), kept};
  return {previous: null, rewound: true, lost: true, kept};
}

// Codex's record files (sessions/YYYY/MM/DD/rollout-…-<thread>.jsonl) of the given threads: thread → {path, size, modified}.
export async function threadFiles(folder, threads) {
  const found = new Map();
  if (!threads.size) return found;
  const walk = async (dir, depth) => {
    let entries = [];
    try { entries = await readdir(dir, {withFileTypes: true}); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && depth < 4) await walk(full, depth + 1);
      else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        const thread = [...threads].find(id => entry.name.includes(id));
        if (thread) { const info = await stat(full).catch(() => null); if (info) found.set(thread, {path: full, size: info.size, modified: info.mtimeMs}); }
      }
    }
  };
  await walk(folder, 0);
  return found;
}

// A line without what looks like a key or token (a report is copied and sent on).
export const masked = line => String(line)
  .replace(/\bsk-[A-Za-z0-9_-]{8,}/gu, 'sk-…')
  .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/giu, '$1 …')
  .replace(/\b([A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Za-z0-9_]*)(\\?["']?\s*[=:]\s*\\?["']?)[^\s"'\\,}]{4,}/giu, '$1$2…');

// The last lines of a file (read from its last 64 KB), each cut to 400 characters.
export async function tailLines(file, count) {
  let handle;
  try {
    handle = await open(file, 'r');
    const {size} = await handle.stat();
    const length = Math.min(size, 64 * 1024);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    const lines = buffer.toString('utf8').split(/\r?\n/u).filter(Boolean);
    if (size > length) lines.shift();
    return lines.slice(-count).map(line => line.length > 400 ? line.slice(0, 400) + '…' : line);
  } catch { return []; } finally { await handle?.close().catch(() => {}); }
}

// prepareBrowser(entry, url): a board's new browser made ready for its page (logged in to the company blog) before use.
export function createWorkAgent({directory, codexData = null, codexAppDir = null, account = () => '', browser, prepareBrowser = null, renderPdf = null, folderOf, projectMap = async () => null, knowledge = null, lessons = null, retries = 4, retryDelay = 8000}) {
  const runs = new Map();
  const trusted = new Set();
  const mouseSwarm = browser ? createMouseSwarm({browser}) : null;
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
      const gone = list.filter(item => !kept.has(item.id));
      for (const item of gone) await rm(path.join(directory, 'backups', item.id), {recursive: true, force: true}).catch(() => {});
      if (gone.length) await archive(gone).catch(() => {});
      // (One still in memory is read-only from now on, like the archive's copy: its backups are gone.)
      for (const item of gone) if (runs.has(item.id)) runs.get(item.id).archived = true;
      const temporary = loaded.file + '.' + randomUUID().slice(0, 8) + '.tmp';
      await writeFile(temporary, JSON.stringify({runs: loaded.runs}), {mode: 0o600});
      await rename(temporary, loaded.file);
    }).catch(() => {});
    return writing;
  }

  // Runs that leave the store are kept to read: the older part of a session's conversation, read a page at a time as
  // it is scrolled up to (archive/<account>/<session>.json, the newest 300 a session). Read only — what 되돌리기 and
  // going back need (file backups) is not kept; runs gone back over are not kept either.
  const archiveFile = sessionId => path.join(directory, 'archive', path.basename(storeFile(), '.json'), sessionId + '.json');
  const archives = new Map();
  async function archiveOf(sessionId) {
    if (typeof sessionId !== 'string' || !/^[A-Za-z0-9-]{1,80}$/u.test(sessionId)) return [];
    const file = archiveFile(sessionId);
    if (!archives.has(file)) {
      let saved = [];
      try { saved = JSON.parse(await readFile(file, 'utf8')).runs ?? []; } catch {}
      if (archives.size >= 24) archives.delete(archives.keys().next().value);
      archives.set(file, saved.filter(run => run && typeof run.id === 'string'));
    }
    return archives.get(file);
  }
  async function archive(gone) {
    const bySession = new Map();
    for (const run of gone) {
      if (run.rewound || typeof run.sessionId !== 'string' || !/^[A-Za-z0-9-]{1,80}$/u.test(run.sessionId)) continue;
      const {backups, after, requests, timing, branch, ...rest} = run;
      const entry = {...rest, status: rest.status === 'RUNNING' ? 'STOPPED' : rest.status, archived: true,
        steps: (run.steps ?? []).map(step => ({...step, output: clip(step.output, 600, 300)}))};
      bySession.set(run.sessionId, [...(bySession.get(run.sessionId) ?? []), entry]);
    }
    for (const [sessionId, added] of bySession) {
      const file = archiveFile(sessionId);
      const known = await archiveOf(sessionId);
      const next = [...known.filter(run => !added.some(item => item.id === run.id)), ...added].sort((a, b) => a.started - b.started).slice(-300);
      await mkdir(path.dirname(file), {recursive: true, mode: 0o700});
      const temporary = file + '.' + randomUUID().slice(0, 8) + '.tmp';
      await writeFile(temporary, JSON.stringify({runs: next}), {mode: 0o600});
      await rename(temporary, file);
      archives.set(file, next);
    }
  }
  // Conversations not added to for half a year are no longer kept (their sessions are long closed or deleted).
  void (async () => {
    const root = path.join(directory, 'archive');
    for (const account of await readdir(root).catch(() => []))
      for (const name of await readdir(path.join(root, account)).catch(() => [])) {
        const file = path.join(root, account, name);
        const info = await stat(file).catch(() => null);
        if (info?.isFile() && Date.now() - info.mtimeMs > 183 * 86400000) await rm(file, {force: true}).catch(() => {});
      }
  })();

  function visible(run, stored = false) {
    const {controller, connection, approvals, approvalQueue, live, keep, notes, servers, services, child, settled, integrations, trustedConnections, preexisting, swarm, along, prompt, ...rest} = run;
    const steps = rest.steps.map(step => ({...step, output: stored ? clip(step.output, 2500, 1500) : clip(step.output, 6000, 2000)}));
    if (stored) return {...rest, steps};
    // A run counts as finished once its record (with what 되돌리기 needs) is saved.
    // The swarm's live pictures are shown while it runs and never stored.
    return {...rest, steps, live: live ?? '', ...(swarm ? {swarm} : {}), ...(rest.status !== 'RUNNING' && !settled ? {status: 'RUNNING'} : {})};
  }

  // The address of the folder served last (serve): E2E tests open pages by relative path against it.
  const baseAddress = run => run.servers?.length ? {SNC_BASE_URL: run.servers.at(-1).url} : {};


  // Work for a board (지식 지도, 개별 지식 지도, 리소스 지도, task: run.browserKey) gets a work browser of its own, so
  // two boards worked at once never share one: kept per key while the app runs (a new one when it was closed).
  const keyedBrowsers = new Map(), keyedStarting = new Map();
  async function ensureBrowser(run) {
    const overview = await browser('status', {});
    const key = run?.browserKey;
    if (key) {
      // One start per board at a time (the board's page opening and Codex's first browser step may ask together).
      while (keyedStarting.has(key)) await keyedStarting.get(key).catch(() => {});
      const current = keyedBrowsers.get(key) ? (await browser('status', {})).browsers?.find(item => item.id === keyedBrowsers.get(key) && item.endpoint) : null;
      if (current) return (run.browserId = current.id, current);
      const starting = (async () => {
        const started = await browser('start', {fresh: true});
        const made = started.browsers?.find(item => item.id === started.selected);
        if (!made?.endpoint || [...keyedBrowsers].some(([other, id]) => other !== key && id === made.id)) throw new Error('작업 브라우저를 열지 못했습니다.');
        keyedBrowsers.set(key, made.id);
        // A new browser has its own profile: logged in to the company blog first (the app's account, never Codex).
        if (run.browserUrl && prepareBrowser) {
          const began = Date.now();
          const signed = await Promise.race([prepareBrowser(made, run.browserUrl), new Promise((resolve, reject) => setTimeout(() => reject(new Error('30초 안에 끝나지 않음')), 30000))])
            .then(done => done ? '로그인함' : '로그인 필요 없음', error => '로그인 실패: ' + error.message) + ` (${Math.round((Date.now() - began) / 1000)}초)`;
          run.steps.push({step: run.steps.length + 1, action: 'note', label: `이 게시판 전용 작업 브라우저 · ${signed}`, ok: !signed.startsWith('로그인 실패'), started: Date.now(),
            output: '이 게시판의 작업은 다른 게시판과 따로 이 브라우저에서 합니다. 브라우저 작업 화면에서 보입니다.'});
          // The login's own tab is gone: the browser's tab list is read again before the board opens.
          await new Promise(resolve => setTimeout(resolve, 700));
          await browser('status', {}).catch(() => {});
        }
        return made;
      })();
      keyedStarting.set(key, starting);
      try { const made = await starting; run.browserId = made.id; return made; }
      finally { keyedStarting.delete(key); }
    }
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

  // 공개 테스트: with viewers' browsers connected (MCP & API › 공개 테스트), the tests run in each of them at once, as
  // many as were given, at a pace a person can follow and with the cursor shown; otherwise in the work browser.
  const presentationPace = '450';
  async function e2e(run, root, input) {
    const audience = await browser('status', {}).then(overview => (overview.browsers ?? []).filter(item => item.presentation && item.endpoint), () => []);
    if (audience.length) {
      const results = await Promise.all(audience.map((entry, index) => e2eIn(run, root, input, entry, {presentation: true, output: index})));
      if (results.length === 1) return results[0];
      const failed = results.filter(result => result.code !== 0);
      return {code: failed.length ? 1 : 0, timedOut: results.some(result => result.timedOut), seconds: Math.max(...results.map(result => result.seconds ?? 0)),
        output: results.map((result, index) => `── 공개 테스트 ${index + 1}/${results.length} · ${audience[index].endpoint} · ${result.code === 0 ? '통과' : '실패'}\n${result.output}`).join('\n\n')};
    }
    return e2eIn(run, root, input, await ensureBrowser(run), {});
  }
  async function e2eIn(run, root, input, entry, {presentation = false, output = null}) {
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
    // Runs at the same time (one per viewer) each keep their own results folder.
    let results;
    if (output !== null) { results = await mkdtemp(path.join(os.tmpdir(), 'snc-e2e-results-')); args.push('--output', results); }
    if (input.spec) args.push((await workPath(root, String(input.spec))).name);
    if (input.grep) args.push('--grep', String(input.grep));
    if (Array.isArray(input.extra)) args.push(...input.extra);
    try {
      const result = await runProcess(process.execPath, args, {cwd: root, timeout: Math.min(600, Math.max(30, Number(input.timeout) || 300)) * 1000,
        signal: run.controller.signal, env: commandEnvironment({ELECTRON_RUN_AS_NODE: '1', SNC_BROWSER_CDP: entry.endpoint,
          SNC_E2E_SLOW_MO: presentation ? presentationPace : '0', ...(presentation ? {SNC_E2E_CURSOR: '1'} : {}), ...baseAddress(run)}),
        onOutput: text => { run.live = text; }});
      return result;
    } finally {
      if (scratch) await rm(scratch, {recursive: true, force: true}).catch(() => {});
      if (results) await rm(results, {recursive: true, force: true}).catch(() => {});
    }
  }

  // The work browser for Codex: it opens, reads and acts on the tab the app shows, with its own named cursor. Each
  // action answers with the page as it is after it (address, title, visible text, numbered controls).
  const codexCursor = {name: 'Codex', color: '#398cff'};
  const actKinds = ['click', 'type', 'press', 'scroll', 'back', 'wait'];
  function pageReport(page) {
    if (!page || typeof page !== 'object') return '(페이지를 읽지 못했습니다)';
    const elements = (page.elements ?? []).slice(0, 160).map(item => [item.id, item.role ?? item.tag ?? '', item.name ?? '', item.value ? `= ${String(item.value).slice(0, 60)}` : ''].filter(Boolean).join(' '));
    return `URL: ${page.url ?? ''}\nTITLE: ${page.title ?? ''}${page.scroll ? `\nSCROLL: ${page.scroll.y}/${page.scroll.height} (보이는 높이 ${page.scroll.view})` : ''}\n\nTEXT:\n${clip(page.text ?? '', 7000, 1000)}\n\nCONTROLS (id role name):\n${elements.join('\n') || '(없음)'}`;
  }
  function webInput(action) {
    const kind = String(action.kind ?? action.type ?? '').toLowerCase();
    if (!actKinds.includes(kind)) throw new Error(`kind는 ${actKinds.join(', ')} 중 하나입니다.`);
    return {kind, ...(action.id !== undefined ? {id: Number(action.id)} : {}), ...(typeof action.text === 'string' ? {text: action.text} : {}),
      ...(action.submit ? {submit: true} : {}), ...(typeof action.key === 'string' ? {key: action.key} : {}),
      ...(action.direction === 'up' ? {direction: 'up'} : {})};
  }
  async function webTool(action, {browserId, tab, agent = codexCursor, run} = {}) {
    const id = browserId ?? (await ensureBrowser(run)).id;
    const at = tab ? {tab} : {};
    if (action.action === 'web_open') await browser('act', {browserId: id, ...at, kind: 'navigate', url: String(action.url ?? ''), agent});
    if (action.action === 'web_act') await browser('act', {browserId: id, ...at, ...webInput(action), agent});
    return pageReport(await browser('inspect', {browserId: id, ...at}));
  }

  // One agent of a swarm: a Codex of its own (codex exec, no files, no shell) with only the browser tools of its
  // tab; each tool call is a step of its card. It answers with {result, summary, evidence}.
  async function codexBrowserAgent(run, {browserId, tab, agent, task, signal, onStep, onPhase}) {
    const model = await run.connection();
    const object = properties => ({type: 'object', properties});
    const tools = [
      {name: 'browser_open', inputSchema: {...object({url: {type: 'string'}}), required: ['url']}, description: 'Open a web address in your tab; returns the page.'},
      {name: 'browser_read', inputSchema: object({}), annotations: {readOnlyHint: true}, description: 'Read your tab: address, title, visible text and numbered controls.'},
      {name: 'browser_act', inputSchema: {...object({kind: {type: 'string', enum: actKinds}, id: {type: 'integer', description: 'control number from the page'},
        text: {type: 'string', description: 'type: the text'}, submit: {type: 'boolean', description: 'type: press Enter after'}, key: {type: 'string', description: 'press: Enter, Tab, Escape, ArrowDown …'},
        direction: {type: 'string', enum: ['down', 'up']}}), required: ['kind']},
        description: 'Act in your tab with your cursor (click, type, press, scroll, back, wait); returns the page after it.'},
    ];
    const call = async (name, args) => {
      const action = {...(args ?? {}), action: browserTools[name] ?? name};
      const step = onStep({label: describe(action).replace(/^브라우저 /u, ''), url: ''});
      onPhase('ACTING');
      try {
        const page = await webTool(action, {browserId, tab, agent});
        step.outcome = '성공';
        step.url = /^URL: (.*)$/mu.exec(page)?.[1] ?? '';
        return page;
      } catch (error) {
        step.outcome = '실패: ' + error.message;
        step.failed = true;
        throw error;
      } finally { onPhase('THINKING'); }
    };
    const developer = [
      `You are "${agent.name}", one agent of a mouse swarm in the SNC work browser (the app shows your tab and your named cursor). You have only your tab's tools: browser_open, browser_read and browser_act. Do the task in your tab alone, step by step: read the page, act, read the result. Never enter passwords, payment or personal data.`,
      'When the task is done (or cannot be done), answer with one JSON object only: {"result":"pass|fail|info","summary":"what you found or did, in Korean","evidence":"a short exact text that is on the page now and shows the result"}.',
    ].join('\n');
    const answer = await codexAgent(model, {developer, tools: {tools, call}, prompt: task, signal, onPhase, effort: run.effort});
    if (answer.error && !answer.final) throw new Error(answer.error);
    return answer.final;
  }

  // Mouse swarm: independent browser parts at once, each agent in its own tab with its own cursor. The console
  // shows each agent's live picture (run.swarm) while it runs; the record keeps the report only.
  async function swarmTask(run, tasks) {
    const list = swarmTasks(tasks);
    if (!mouseSwarm) throw new Error('작업 브라우저 에이전트를 사용할 수 없습니다.');
    const entry = await ensureBrowser(run);
    const {id} = await mouseSwarm.start({browserId: entry.id, tasks: list, runAgent: input => codexBrowserAgent(run, input)});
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

  // One card at a time: a second request made meanwhile (tool calls made together) waits for the first to be
  // answered — else the first would never be answered and its call never end.
  function waitApproval(run, request) {
    const asked = (run.approvalQueue ?? Promise.resolve()).then(() => new Promise(resolve => {
      if (run.controller.signal.aborted) { resolve('deny'); return; }
      run.pending = request;
      run.phase = 'APPROVAL';
      run.approvals = decision => { run.pending = null; run.approvals = null; resolve(decision); };
      run.controller.signal.addEventListener('abort', () => run.approvals?.('deny'), {once: true});
    }));
    run.approvalQueue = asked.catch(() => {});
    return asked;
  }

  async function act(run, root, action) {
    switch (action.action) {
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
        const policy = commandPolicy(action.command, run.fullAccess || trusted.has(run.sessionId));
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
          return `(앱에 포함된 Playwright로 작업 브라우저에서 실행) 종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과)' : ''} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
        }
        const opener = systemBrowserCommand(action.command);
        if (opener) {
          if (!opener.only || !opener.url)
            throw new Error(`앱 밖의 브라우저는 열지 않습니다(${opener.part.slice(0, 80)}). 브라우저 확인은 앱의 작업 브라우저에서 합니다: 페이지는 browser 작업, 테스트는 e2e, 정적 폴더는 serve로 띄운 뒤 그 주소를 쓰세요.`);
          const target = await ensureBrowser(run);
          await browser('act', {browserId: target.id, kind: 'navigate', url: opener.url});
          return `시스템 브라우저 대신 앱의 작업 브라우저에서 ${opener.url} 을(를) 열었습니다. 화면 확인·조작은 browser 작업으로 하세요.`;
        }
        // Commands that may drive a browser get the work browser's address (their Playwright connects to it, see
        // e2e-modules/work-browser-only.cjs); others get it when the work browser is already open.
        const install = /^\S+\s+(?:install|i|ci|add|uninstall|remove)\b|^pip3?\s|-m\s+pip\b/iu.test(action.command.trim());
        const entry = !install && (browserCommand.test(action.command) || await drivesBrowser(root, action.command))
          ? await ensureBrowser(run).catch(() => null)
          // Work for a board: its own browser for any script (Codex's Playwright reaches the board's browser).
          : run.browserKey && !install ? await ensureBrowser(run).catch(() => null) : await openBrowser();
        if (action.background) return startService(run, action.command, cwd, commandEnvironment(entry ? {SNC_BROWSER_CDP: entry.endpoint, ...baseAddress(run)} : {}));
        const result = await runProcess(action.command, [], {cwd, shell: true, signal: run.controller.signal,
          timeout: Math.min(900, Math.max(5, Number(action.timeout) || 180)) * 1000,
          env: commandEnvironment(entry ? {SNC_BROWSER_CDP: entry.endpoint, ...baseAddress(run)} : {}), onOutput: text => { run.live = text; }});
        return `종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과로 중단)' : ''}${result.error ? ' · ' + result.error : ''} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
      }
      case 'e2e': {
        const result = await e2e(run, root, action);
        return `Playwright 종료 코드 ${result.code ?? '없음'}${result.timedOut ? ' (시간 초과)' : ''} · ${result.seconds}초\n${result.output || '(출력 없음)'}`;
      }
      case 'web_open': case 'web_read': case 'web_act': return webTool(action, {run});
      case 'pdf': {
        // A report in the PDF template the user chose (설정 › PDF 양식), saved in the work folder.
        if (!renderPdf) throw new Error('이 앱에서는 PDF를 만들 수 없습니다.');
        const title = String(action.title ?? '').trim();
        if (!title) throw new Error('title을 지정하세요.');
        const field = item => ({label: String(item?.label ?? '').slice(0, 500), value: String(item?.value ?? '').slice(0, 16000)});
        const report = {kind: 'document', title: title.slice(0, 500), summary: String(action.summary ?? '').slice(0, 12000),
          facts: (Array.isArray(action.facts) ? action.facts : []).slice(0, 12).map(field),
          sections: (Array.isArray(action.sections) ? action.sections : []).slice(0, 180).map(section => ({heading: String(section?.heading ?? '').slice(0, 500),
            rows: (Array.isArray(section?.rows) ? section.rows : []).slice(0, 250).map(row => ({title: String(row?.title ?? '').slice(0, 500),
              fields: (Array.isArray(row?.fields) ? row.fields : []).slice(0, 32).map(field)}))}))};
        const name = String(action.path ?? '').trim() || 'reports/' + title.replace(/[<>:"/\\|?*\x00-\x1f]/gu, ' ').trim().slice(0, 80) + '.pdf';
        const target = await workPath(root, name.toLowerCase().endsWith('.pdf') ? name : name + '.pdf');
        const {bytes, template} = await renderPdf(report);
        await mkdir(path.dirname(target.full), {recursive: true});
        await writeFile(target.full, bytes);
        return `${target.name}에 PDF를 저장했습니다 (양식: ${template}, ${Math.round(bytes.length / 1024)} KB).`;
      }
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
        return list.map(item => `- ${item.name}: ${item.protocol.toUpperCase()}${item.method ? ' ' + item.method : ''}${item.tool ? ' 도구 ' + item.tool : ''} · ${item.mode === 'auto' ? '자동(operation 없이 호출해 작업 목록을 받은 뒤 operation·args로 호출)' : '수동(args로 파라미터 지정)'} · ${item.url}${item.params.length ? ' · 파라미터: ' + item.params.join(', ') : ''}${item.writes ? ' · 데이터를 바꿀 수 있어 승인 필요' : ''}`).join('\n');
      }
      case 'connection': {
        if (!run.integrations) throw new Error('이 실행에서는 외부 연결을 쓸 수 없습니다.');
        const name = String(action.name ?? '').trim();
        if (!name) throw new Error('연결 이름을 지정하세요 (connections로 목록 확인).');
        if (await run.integrations.writes(name) && !run.fullAccess && !run.trustedConnections?.has(name)) {
          const decision = await waitApproval(run, {kind: 'connection', command: `${name}: ${String(action.request ?? '').slice(0, 300)}${action.args ? ' ' + JSON.stringify(action.args).slice(0, 300) : ''}`});
          run.phase = 'ACTING';
          if (decision === 'always') (run.trustedConnections ??= new Set()).add(name);
          if (decision === 'deny') throw new Error('사용자가 이 연결 호출을 허용하지 않았습니다.');
        }
        const result = await run.integrations.call({name, request: action.request ?? run.goal, args: action.args, operation: action.operation}, run.controller.signal);
        if (result.choose) return `${result.name} (${result.service}): 아래 작업 중 하나를 골라 operation(id)과 args(input schema에 맞게)로 다시 호출하세요.\n` +
          JSON.stringify(result.operations, null, 1);
        return `${result.ok ? '성공' : '실패'}${result.status ? ' · HTTP ' + result.status : ''} · ${result.name ?? name}\n${result.text ?? ''}${result.truncated ? '\n(일부만 표시)' : ''}`;
      }
      // 학습: something this work taught that is worth reusing, kept for this 업무·직원·프로젝트, this work folder or
      // everywhere (lessons.mjs); it goes to Codex again when work starts there.
      case 'lesson': {
        if (!lessons) throw new Error('이 실행에서는 학습을 저장할 수 없습니다.');
        const where = String(action.applies_to ?? 'target');
        const scope = where === 'everywhere' ? null : where === 'folder' ? null : (run.target ?? run.route ?? null);
        const folder = where === 'everywhere' ? null : root;
        const saved = await lessons.add({text: action.text, scope, folder, source: {runId: run.id, request: run.goal}});
        return `학습으로 저장했습니다 (${saved.scope ? ({business: '업무', employee: '직원', project: '프로젝트'})[saved.scope.type] + ' ' + saved.scope.name : saved.folder ? '이 작업 폴더' : '모든 작업'}): ${saved.text}`;
      }
      default: throw new Error('알 수 없는 동작입니다.');
    }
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
      const model = await Promise.resolve(run.connection?.()).catch(() => null);
      const policy = scriptPolicy(run.script, model?.workEngine?.fullAccess === true || trusted.has(run.sessionId));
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
      const result = await runProcess(program, args, {cwd: root, signal: run.controller.signal, timeout: run.budget ? run.budget * 60000 : 0,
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
      run.error = plainError(error.message);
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
  // What Codex gets besides the request: the work folder, the project's own instructions and its analysed map.
  async function workContext(run) {
    const root = await folderOf(run.sessionId);
    if (!root) throw new Error('먼저 작업 폴더를 선택하세요. (프롬프트의 폴더 버튼)');
    run.folder = root;
    // The project's own instructions for agents, as Codex (AGENTS.md, which Codex reads itself) and Claude Code read them.
    const guides = [];
    for (const name of ['AGENTS.md', 'CLAUDE.md', '.snc/instructions.md', '.github/copilot-instructions.md', 'CONTRIBUTING.md']) {
      const text = await readFile(path.join(root, name), 'utf8').catch(() => null);
      if (text?.trim()) guides.push({name, text: `--- ${name} ---\n${clip(text.trim(), 5000)}`});
      if (guides.map(guide => guide.text).join('').length > 8000) break;
    }
    const map = await projectMap(root).catch(() => null);
    return {root, guides, map: map?.brief ? map : null};
  }



  // ── Time: a budget the user gave, and the estimate made before the work ──
  // The minutes the work may take: only a budget the user gave (/시간 …). Without one there is no limit: the work goes
  // on until Codex is done or the user presses 중지 (a limit by the work's size stopped long tasks people wanted done).
  const minutesFor = run => run.budget ?? null;
  const usedMinutes = run => (Date.now() - run.started) / 60000;




  // Most of the budget used: what the agent is told (both engines), the step that shows it, and the report when the
  // time ran out.
  const wrapUpNote = run => `TIME: ${Math.round(usedMinutes(run))} of ${run.budget} minutes used. Stop adding scope now: finish what is in progress, make sure it builds and the project's tests pass, then finish and report what is done and what is left.`;
  const wrapUpStep = (run, step) => ({step, action: 'note', label: `시간 마무리 · ${Math.round(usedMinutes(run))}/${run.budget}분`, ok: true, started: Date.now(),
    output: '정한 시간이 거의 다 되어, 진행 중인 일을 마무리하고 테스트로 확인한 뒤 끝냅니다.'});
  const outOfTime = run => `정한 시간(${run.budget}분)이 지나 작업을 멈췄습니다. 지금까지의 변경은 작업 폴더에 남아 있습니다. 남은 일은 같은 지시를 다시 보내 이어서 하세요.`;



  // One action, as both engines do it (the work agent's own, and Codex's calls of the app's tools): the result
  // becomes the step's output, a command or test that ended with a non-zero exit code a failed step, and added code
  // that copies code from elsewhere gets a note where.
  // One of the app's tools Codex called (codexTools): its output, and whether it went well.
  async function perform(run, root, action, entry) {
    run.phase = 'ACTING';
    let output;
    // A command or test that ended with a non-zero exit code counts as a failed step.
    try { output = String(await act(run, root, action)); entry.ok = !/^(?:\(앱에 포함된 Playwright[^)]*\) |Playwright )?종료 코드 (?!0 )/u.test(output); }
    catch (error) { output = '실패: ' + plainError(error.message); entry.ok = false; }
    entry.output = output;
    entry.seconds = Math.round((Date.now() - entry.started) / 100) / 10;
    run.live = '';
    return output;
  }



  // The finished run's result and summary (out of reviews with the goal still not met: reported as not met).
  function finish(run, action, entry) {
    const summary = action.action === 'ask' ? action.question : action.summary;
    run.result = action.action === 'ask' ? 'question' : ['pass', 'fail'].includes(action.result) ? action.result : 'info';
    run.summary = String(summary ?? '').slice(0, 12000) || '(요약 없음)';
    // How long it took, against the estimate and the budget.
    if (action.action === 'done' && (run.budget || run.estimate))
      run.summary += '\n\n_' + [run.estimate ? `예상 약 ${run.estimate.minutes}분` : '', `실제 ${Math.max(1, Math.round(usedMinutes(run)))}분`, run.budget ? `정한 시간 ${run.budget}분` : ''].filter(Boolean).join(' · ') + '_';
    entry.output = action.action === 'ask' ? '사용자 답변 대기' : '완료';
    run.status = 'COMPLETED';
  }

  // How Codex runs here: always on the app's AI API connection (the internal model) through the gateway, Responses API
  // only. A Codex login on this PC (its own account, model and settings in ~/.codex) is never used. mcp is the app's
  // tools as an MCP server; effort the reasoning level for this request. Throws, saying why, when Codex cannot run.
  async function codexLaunch(model, {developer, mcp, sandbox = 'workspace-write', effort, onWait, onResult}) {
    const descriptor = model.workEngine ?? {};
    // The app's pinned Codex (a working SNC_CODEX_BIN still wins). Missing — not installed yet, the folder deleted or
    // moved — it is installed now (the clone's offline bundle: seconds, no network). Another Codex on this PC (a
    // ChatGPT or npm one, another version) is used only when that install fails: its version may not take the app's
    // settings, so it is the last resort, never a silent first choice.
    const binary = await overrideCodex() ?? await installedCodex({dataDir: codexData}) ?? await prepareCodex({dataDir: codexData})
      ?? await findCodex({resources: process.resourcesPath, remember: path.join(directory, 'codex-path.json')});
    if (!binary) throw new Error('Codex 실행 파일을 찾지 못했습니다.' + (codexSetup.error ? ` 앱의 Codex ${codexPin.version} 설치 실패: ${codexSetup.error}` : '') +
      ' 앱을 다시 시작하면 클론의 오프라인 묶음(snc-skills-server/offline)에서 다시 설치합니다.');
    if (descriptor.wire_api !== 'responses') throw new Error('Codex는 Responses API로만 동작합니다. 설정 › AI API 연동에서 wire_api를 responses로 바꾸세요.');
    if (typeof model.forward !== 'function') throw new Error('이 AI API 연결은 Codex를 지원하지 않습니다.');
    // codex/home in the app folder (moves with it); the app data's codex-home only when the app folder is read-only.
    const dataHome = path.join(directory, 'codex-home');
    const home = codexAppDir ? await codexHome({dataHome, appDir: codexAppDir}) : dataHome;
    await mkdir(home, {recursive: true, mode: 0o700});
    // Codex keeps each thread's record (sessions/YYYY/MM/DD); those older than two weeks are no longer resumed.
    await pruneFolders(path.join(home, 'sessions'), 3, Date.now() - 14 * 86400000).catch(() => {});
    const catalog = path.join(home, 'catalog.json');
    // Written whole (a new file renamed into place): agents of a swarm start Codex at the same time.
    const put = async (file, text) => { const temporary = file + '.' + randomUUID().slice(0, 8); await writeFile(temporary, text, {mode: 0o600}); await rename(temporary, file); };
    await put(catalog, JSON.stringify(await codexCatalog({model: descriptor.model})));
    await put(path.join(home, 'config.toml'), codexConfig({model: descriptor.model, effort: descriptor.reasoningEffort, catalog}) + '\n' + await windowsSandboxSettings());
    const gateway = await startCodexGateway({forward: model.forward, mcp, onWait, onResult});
    const launch = {args: ['-s', sandbox, '-c', `model_providers.snc.base_url=${JSON.stringify(gateway.url)}`, '-c', `mcp_servers.snc.url=${JSON.stringify(gateway.url.replace(/\/v1$/u, '/mcp'))}`,
      '-c', `developer_instructions=${JSON.stringify(developer)}`,
      // The reasoning level chosen in the command prompt for this request (else the connection's, else the model's).
      ...(efforts.includes(effort) ? ['-c', `model_reasoning_effort=${JSON.stringify(effort)}`] : [])],
      env: {CODEX_HOME: home, SNC_CODEX_TOKEN: gateway.token}};
    return {binary, launch, gateway};
  }

  // ── Claude Code ──
  // How Claude Code runs here, like Codex: the app's pinned Claude Code, always on the app's AI API connection through
  // the gateway (Messages ⇄ Responses), never a Claude login or key on this PC (its own config folder, the gateway's
  // one-run token as its key). Every permission prompt goes to the app (manual mode, mcp__snc__approve — acceptEdits
  // would let shell commands that write files run unasked): commands by the app's rules (read/build/test at once,
  // others after the user's approval, dangerous ones refused), file edits only in the work folder; with 전체 허용
  // nothing is asked.
  async function claudeLaunch(model, {run, developer, mcp, effort, onWait, onResult}) {
    const descriptor = model.workEngine ?? {};
    const binary = await overrideClaude() ?? await installedClaude({dataDir: codexData}) ?? await prepareClaude({dataDir: codexData});
    if (!binary) throw new Error(`앱의 Claude Code ${claudePin.version}를 설치하지 못했습니다${claudeSetup.error ? ': ' + claudeSetup.error : ''}. ` +
      '인터넷이 막힌 PC는 SNC_MIRROR_NPM(사내 npm 미러)을 설정하거나, 운영자가 snc-skills-server/offline에 Claude Code 패키지를 넣어 주세요.');
    if (descriptor.wire_api !== 'responses') throw new Error('Claude Code는 이 앱에서 Responses API로만 동작합니다. 설정 › AI API 연동에서 wire_api를 responses로 바꾸세요.');
    if (typeof model.forward !== 'function') throw new Error('이 AI API 연결은 Claude Code를 지원하지 않습니다.');
    const dataHome = path.join(directory, 'claude-home');
    const home = codexAppDir ? await claudeHome({dataHome, appDir: codexAppDir}) : dataHome;
    await mkdir(home, {recursive: true, mode: 0o700});
    const gateway = await startClaudeGateway({forward: model.forward, mcp, model: descriptor.model,
      effort: efforts.includes(effort) ? effort : descriptor.reasoningEffort || '', maxOutputTokens: descriptor.maxOutputTokens ?? 32768, onWait, onResult});
    // The app's tools for this run only (its address and token), in a file only this user can read, removed after.
    const mcpFile = path.join(home, `mcp-${randomUUID().slice(0, 8)}.json`);
    await writeFile(mcpFile, JSON.stringify({mcpServers: {snc: {type: 'http', url: gateway.url + '/mcp', headers: {Authorization: 'Bearer ' + gateway.token}}}}), {mode: 0o600});
    const full = run?.fullAccess === true;
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--input-format', 'stream-json', '--model', descriptor.model || 'snc',
      '--append-system-prompt', developer, '--mcp-config', mcpFile, '--strict-mcp-config', '--setting-sources', '',
      '--settings', JSON.stringify({includeCoAuthoredBy: false, cleanupPeriodDays: 14, permissions: {deny: ['WebFetch', 'WebSearch']}}),
      '--disallowedTools', 'WebFetch,WebSearch',
      ...(full ? ['--permission-mode', 'bypassPermissions', '--allow-dangerously-skip-permissions'] : ['--permission-mode', 'manual', '--permission-prompt-tool', 'mcp__snc__approve'])];
    const env = claudeEnvironment(commandEnvironment(), {home, url: gateway.url, token: gateway.token, model: descriptor.model || 'snc'});
    // Windows: Claude Code's shell is Git Bash — the one beside the Git the app found (Git for Windows: cmd\git.exe, bin\bash.exe).
    if (process.platform === 'win32' && !env.CLAUDE_CODE_GIT_BASH_PATH) {
      const git = gitProgram();
      const bash = [path.join(path.dirname(path.dirname(git)), 'bin', 'bash.exe'), path.join(path.dirname(git), 'bash.exe')].find(file => path.isAbsolute(file) && existsSync(file));
      if (bash) env.CLAUDE_CODE_GIT_BASH_PATH = bash;
    }
    return {binary, launch: {args, env, home}, gateway: {...gateway, close: async () => { await rm(mcpFile, {force: true}).catch(() => {}); await gateway.close(); }}};
  }

  // The app's tools for Claude Code: Codex's, and approve (its permission prompts, answered by the app).
  function claudeTools(run, root, state) {
    const {tools, call} = codexTools(run, root, state);
    const approve = {name: 'approve', description: 'Permission prompts of the SNC app (used by Claude Code itself, not to be called).',
      inputSchema: {type: 'object', properties: {tool_name: {type: 'string'}, input: {type: 'object'}, tool_use_id: {type: 'string'}}, required: ['tool_name']}};
    return {tools: [...tools, approve], call: async (name, args) => name === 'approve' ? JSON.stringify(await claudeApprove(run, root, args ?? {})) : call(name, args)};
  }
  async function claudeApprove(run, root, {tool_name: name, input = {}}) {
    const allow = {behavior: 'allow', updatedInput: input ?? {}};
    const deny = message => ({behavior: 'deny', message});
    if (name === 'Bash' || name === 'PowerShell') {
      const command = String(input?.command ?? '');
      const opener = systemBrowserCommand(command);
      if (opener) return deny('앱 밖의 브라우저는 열지 않습니다. 브라우저 확인은 mcp__snc__browser_open·browser_read·browser_act, 테스트는 mcp__snc__e2e_test로 하세요.');
      // A long command (a heredoc, a long commit message) is judged like any other: asked about unless everything is
      // allowed — not refused as if no command were given (the first 2000 characters decide what it is, the card
      // shows where it was cut).
      const long = command.length > 2000;
      const policy = long ? (forbidden.test(command) ? {allowed: false, reason: '시스템을 바꾸거나 되돌릴 수 없는 명령은 실행하지 않습니다.'} : run.fullAccess || trusted.has(run.sessionId) ? {allowed: true} : {allowed: false, approval: true})
        : commandPolicy(command, run.fullAccess || trusted.has(run.sessionId));
      if (policy.allowed) return allow;
      if (!policy.approval) return deny(policy.reason ?? '시스템을 바꾸거나 되돌릴 수 없는 명령은 실행하지 않습니다.');
      const decision = await waitApproval(run, {kind: 'run', command: long ? command.slice(0, 1800) + `\n… (모두 ${command.length}자)` : command});
      run.phase = 'ACTING';
      if (decision === 'always') trusted.add(run.sessionId);
      return decision === 'deny' ? deny('사용자가 이 명령의 실행을 허용하지 않았습니다. 다른 방법을 쓰거나 필요한 이유를 알리세요.') : allow;
    }
    if (['WebFetch', 'WebSearch'].includes(name)) return deny('이 앱에서는 웹 가져오기·검색을 쓰지 않습니다.');
    // Files are changed only in the work folder. Reading goes further (as its shell's cat does): the files attached to
    // the request and the paths tagged in it are outside the work folder, and the request says to read them.
    const file = input?.file_path ?? input?.notebook_path ?? input?.path;
    const reads = ['Read', 'Grep', 'Glob', 'LS', 'NotebookRead'].includes(name);
    if (!reads && typeof file === 'string' && file && relativeTo(root, file) === null && path.resolve(root, file) !== path.resolve(root))
      return deny('작업 폴더 밖의 파일은 다루지 않습니다: ' + file);
    return allow;
  }

  // One Claude Code turn (a new conversation, or the next turn of the same one, --resume): its stream-json events
  // become steps as they come.
  function claudeTurn(run, {binary, launch, root, prompt, thread, resumeAt = null, state, timeout, images = []}) {
    state.items = new Map();
    return new Promise(resolve => {
      void (async () => {
        const content = [{type: 'text', text: prompt}];
        for (const file of images) {
          const data = await readFile(file).catch(() => null);
          const type = /\.png$/iu.test(file) ? 'image/png' : /\.gif$/iu.test(file) ? 'image/gif' : /\.webp$/iu.test(file) ? 'image/webp' : 'image/jpeg';
          if (data) content.push({type: 'image', source: {type: 'base64', media_type: type, data: data.toString('base64')}});
        }
        // After going back in the conversation: a copy of the session that ends at that message (the session itself stays).
        const args = [...launch.args, ...(thread ? ['--resume', thread, ...(resumeAt ? ['--resume-session-at', resumeAt, '--fork-session'] : [])] : [])];
        let child;
        try {
          child = spawn(binary, args, {cwd: root, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'], env: launch.env});
        } catch (error) { resolve({error: error.message}); return; }
        gentle(child);
        run.child = child;
        mark(run, 'spawn');
        const stop = () => killTree(child);
        run.controller.signal.addEventListener('abort', stop, {once: true});
        // (Stopped while it was being prepared — the snapshot of a big folder: the listener would never be called.)
        if (run.controller.signal.aborted) stop();
        let timedOut = false;
        const timer = timeout ? setTimeout(() => { timedOut = true; stop(); }, timeout) : null;
        let buffer = '', stderr = '', failure = null, queue = Promise.resolve();
        const line = text => {
          if (!text.trim()) return;
          let event;
          try { event = JSON.parse(text); } catch { return; }
          queue = queue.then(() => claudeEvent(run, event, state)).catch(() => {});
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
          if (state.pending && !state.final && !state.error) { state.final = state.pending; state.pending = ''; }
          const tail = stderr.split('\n').filter(item => item.trim() && !/unrecognized_model|^\[claude-code:/u.test(item)).slice(-3).join(' ');
          resolve({timedOut, error: failure ?? state.error ?? (code && !state.final ? `종료 코드 ${code}${tail ? ': ' + tail.slice(0, 400) : ''}` : null)});
        });
        child.stdin.on('error', () => {});
        child.stdin.end(JSON.stringify({type: 'user', message: {role: 'user', content}}) + '\n');
      })();
    });
  }

  // Claude Code's events: what it says and thinks, its tool calls (commands, reads, searches, file edits, its plan)
  // and their results, and the turn's end.
  async function claudeEvent(run, event, state) {
    if (event.type === 'system' && event.subtype === 'init') { mark(run, 'thread'); state.thread = event.session_id; run.phase = 'THINKING'; state.error = null; return; }
    if (event.type === 'result') {
      state.usage.input += Number(event.usage?.input_tokens) || 0;
      state.usage.output += Number(event.usage?.output_tokens) || 0;
      if (event.session_id) state.thread = event.session_id;
      if (event.is_error || event.subtype !== 'success') { state.error = String(event.result || (event.errors ?? []).join(' ') || event.subtype || 'Claude Code 오류'); return; }
      state.final = String(event.result ?? '').trim() || state.pending;
      state.pending = '';
      return;
    }
    const blocks = Array.isArray(event.message?.content) ? event.message.content : [];
    if (event.type === 'assistant') {
      mark(run, 'first');
      for (const block of blocks) {
        if (block.type === 'thinking' && String(block.thinking ?? '').trim()) {
          run.phase = 'THINKING';
          if (state.pending) run.steps.push({step: ++state.n, action: 'say', label: '', thought: said(state), ok: true, started: Date.now()});
          run.steps.push({step: ++state.n, action: 'reasoning', label: '', output: String(block.thinking).trim(), ok: true, started: Date.now()});
        } else if (block.type === 'text' && String(block.text ?? '').trim()) {
          if (state.pending) run.steps.push({step: ++state.n, action: 'say', label: '', thought: said(state), ok: true, started: Date.now()});
          state.pending = String(block.text).trim();
        } else if (block.type === 'tool_use') claudeToolUse(run, block, state);
      }
      return;
    }
    if (event.type === 'user') {
      for (const block of blocks) {
        if (block.type !== 'tool_result') continue;
        const known = state.items.get(block.tool_use_id);
        if (!known) continue;
        state.items.delete(block.tool_use_id);
        const text = typeof block.content === 'string' ? block.content : Array.isArray(block.content) ? block.content.filter(part => part?.type === 'text').map(part => part.text).join('\n') : '';
        if (known.file) {
          const name = relativeTo(state.root, known.file);
          if (name) await noteChange(run, state, name, {thought: known.thought, failed: block.is_error === true});
          void persist(run);
          continue;
        }
        const entry = known.entry;
        if (!entry) continue;
        const seconds = Math.round((Date.now() - entry.started) / 100) / 10;
        entry.seconds = seconds;
        entry.ok = block.is_error !== true;
        entry.output = entry.action === 'run' ? `${entry.ok ? '완료' : '오류'} · ${seconds}초\n${text || '(출력 없음)'}` : text || '(출력 없음)';
        run.live = '';
        run.phase = 'THINKING';
        if (entry.action === 'run') await syncChanges(run, state);
        void persist(run);
      }
    }
  }
  function claudeToolUse(run, block, state) {
    const input = block.input ?? {};
    const name = String(block.name ?? '');
    // The app's own tools show themselves (codexTools); approve is the app answering a permission prompt.
    if (name.startsWith('mcp__snc__')) return;
    const add = entry => { run.steps.push(entry); state.items.set(block.id, {entry}); run.phase = 'ACTING'; run.live = ''; };
    const base = () => ({step: ++state.n, thought: said(state), started: Date.now()});
    const where = file => relativeTo(state.root, file) ?? String(file ?? '');
    if (name === 'Bash' || name === 'PowerShell') {
      const shown = String(input.command ?? '');
      const look = exploration(shown);
      return add({...base(), action: look?.action ?? 'run', label: look ? `${labels[look.action]} · ${look.target.slice(0, 160)}` : '명령 실행 · ' + shown.split('\n')[0].slice(0, 160),
        ...(look ? {} : {command: shown.slice(0, 20000)})});
    }
    if (name === 'Read') return add({...base(), action: 'read', label: `${labels.read} · ${where(input.file_path).slice(0, 160)}`});
    if (name === 'Grep') return add({...base(), action: 'search', label: `${labels.search} · ${String(input.pattern ?? '').slice(0, 120)}${input.path ? ' · ' + where(input.path) : ''}`});
    if (name === 'Glob' || name === 'LS') return add({...base(), action: 'list', label: `${labels.list} · ${String(input.pattern ?? input.path ?? '.').slice(0, 160)}`});
    if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(name)) { state.items.set(block.id, {file: input.file_path ?? input.notebook_path, thought: said(state)}); run.phase = 'ACTING'; return; }
    if (name === 'TodoWrite') {
      run.todo = (Array.isArray(input.todos) ? input.todos : []).map(todo => ({title: String(todo.content ?? todo.subject ?? '').slice(0, 200), done: todo.status === 'completed'}));
      run.steps.push({...base(), action: 'plan', label: '계획 업데이트', ok: true, output: run.todo.map((todo, index) => `${todo.done ? '[x]' : '[ ]'} ${index}. ${todo.title}`).join('\n')});
      return;
    }
    if (name === 'ToolSearch') return;
    add({...base(), action: 'note', label: name === 'Task' || name === 'Agent' ? '하위 에이전트 · ' + String(input.description ?? '').slice(0, 120) : `도구 · ${name}`, output: ''});
  }

  // One Codex task outside a run's thread (an agent of a swarm): its own `codex exec` in an empty folder, read-only,
  // with only the tools given. Resolves with its last message.
  async function codexAgent(model, {developer, tools, prompt, signal, onPhase = () => {}, timeout = null, effort}) {
    const scratch = await mkdtemp(path.join(os.tmpdir(), 'snc-codex-agent-'));
    let gateway;
    try {
      const setup = await codexLaunch(model, {developer, mcp: mcpResponder(tools), sandbox: 'read-only', effort});
      gateway = setup.gateway;
      return await new Promise(resolve => {
        let child;
        try {
          child = spawn(setup.binary, ['exec', '--json', '--skip-git-repo-check', '-C', scratch, ...setup.launch.args, '-'],
            {cwd: scratch, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'], env: {...commandEnvironment(), ...setup.launch.env}});
        } catch (error) { resolve({error: error.message}); return; }
        gentle(child);
        const stop = () => killTree(child);
        signal?.addEventListener('abort', stop, {once: true});
        // No limit unless one is given: an agent of a swarm ends with its task or when the run is stopped.
        const timer = timeout ? setTimeout(stop, timeout) : null;
        let buffer = '', stderr = '', final = '', error = null;
        const line = text => {
          let event;
          try { event = JSON.parse(text); } catch { return; }
          if (event.type === 'turn.failed') error = event.error?.message ?? 'Codex 턴 실패';
          if (event.type === 'error' && !quietCodexNotice(event.message)) error = event.message ?? 'Codex 오류';
          const item = event.item;
          if (item?.type === 'reasoning') onPhase('THINKING', item.text);
          if (item?.type === 'agent_message' && event.type === 'item.completed') { final = String(item.text ?? '').trim(); onPhase('THINKING', final); }
        };
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', chunk => {
          buffer += chunk;
          for (let index; (index = buffer.indexOf('\n')) >= 0;) { line(buffer.slice(0, index)); buffer = buffer.slice(index + 1); }
        });
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
        child.on('error', failure => { error = failure.message; });
        child.on('close', code => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', stop);
          if (buffer.trim()) line(buffer);
          const tail = stderr.split('\n').filter(item => item.trim() && !quietCodexNotice(item)).slice(-2).join(' ');
          resolve({final, error: error ?? (code && !final ? `종료 코드 ${code}${tail ? ': ' + tail.slice(0, 300) : ''}` : null)});
        });
        child.stdin.on('error', () => {});
        child.stdin.end(prompt);
      });
    } catch (error) {
      return {error: error.message};
    } finally {
      await gateway?.close().catch(() => {});
      await rm(scratch, {recursive: true, force: true}).catch(() => {});
    }
  }

  // ── Codex ──
  // Codex CLI does every task; its events become the run's steps (what it says, the commands it ran, the files it
  // changed, its plan). The work folder's files are kept first, so every file Codex changes shows as a diff and the
  // run can be undone. Codex's final message is the answer; messages the user sends meanwhile are its next turns in
  // the same thread.
  // How long each part of starting took (ms after the run started): shown with the run, for finding what is slow.
  function mark(run, name) { run.timing ??= {}; if (run.timing[name] === undefined) run.timing[name] = Date.now() - run.started; }

  async function codexLoop(run, model) {
    mark(run,'loop');
    const work = await workContext(run);
    mark(run,'context');
    const {root} = work;
    // 학습: what earlier work for this 업무·직원·프로젝트, in this folder or everywhere taught, fitting this request.
    const learned = lessons ? await lessons.relevant({scope: run.target ?? run.route, folder: root, goal: run.goal}).catch(() => []) : [];
    mark(run,'lessons');
    const state = {n: 0, items: new Map(), pending: '', final: '', texts: new Map(), seen: new Map(), root, usage: {input: 0, output: 0}};
    // Codex 전체 허용 (설정 › AI API 연동): no sandbox, and the app asks no approvals.
    run.fullAccess = model.workEngine?.fullAccess === true;
    // The model server busy or briefly down: the gateway waits and asks again; the wait shows as one step.
    const onWait = ({status, seconds, attempt}) => {
      const label = `모델 서버 대기 · ${status === 'connection' ? '연결 안 됨' : status} · ${seconds}초 뒤 다시 요청 (${attempt}번째)`;
      const last = run.steps.at(-1);
      if (last?.action === 'note' && last.label?.startsWith('모델 서버 대기')) Object.assign(last, {label});
      else run.steps.push({step: ++state.n, action: 'note', label, ok: true, started: Date.now(), output: '모델 서버가 바쁘거나 잠시 응답하지 않아 기다렸다가 같은 요청을 다시 보냅니다. 대화는 이어집니다.'});
    };
    // Each model request's end (status, time) kept with the run, the last 200: the session's debug view lists them.
    const onResult = ({route, status, ms, limit, error}) => {
      if (route !== '/responses') return;
      (run.requests ??= []).push({at: Date.now(), status, ms, ...(limit ? {limit} : {}), ...(error ? {error} : {})});
      if (run.requests.length > 200) run.requests.splice(0, run.requests.length - 200);
    };
    // The work engine chosen in 설정 › AI API 연동: Codex, or Claude Code (both on the app's AI API through a gateway).
    const claude = model.workEngine?.engine === 'claude';
    run.engine = claude ? 'claude' : 'codex';
    const engineName = claude ? 'Claude' : 'Codex';
    if (claude && !await overrideClaude() && !await installedClaude({dataDir: codexData}))
      run.steps.push({step: ++state.n, action: 'note', label: `앱의 Claude Code ${claudePin.version} 설치 중 (처음 한 번)`, ok: true, started: Date.now(),
        output: '고정 버전의 Claude Code를 npm 저장소(SNC_MIRROR_NPM이 있으면 사내 미러)에서 받아 SHA-512로 확인한 뒤 앱 폴더에 설치합니다.'});
    const {binary, launch, gateway} = claude
      ? await claudeLaunch(model, {run, effort: run.effort, onWait, onResult, developer: codexRules(run, work, learned), mcp: mcpResponder(claudeTools(run, root, state))})
      : await codexLaunch(model, {effort: run.effort, onWait, onResult, developer: codexRules(run, work, learned), mcp: mcpResponder(codexTools(run, root, state)),
        sandbox: run.fullAccess ? 'danger-full-access' : 'workspace-write'});
    mark(run,'launch');
    run.codexMode = 'api';
    // The conversation is Codex's own, as in the Codex app: the user's words go to Codex unchanged, each session
    // continues one Codex thread, and what Codex says, thinks, runs and changes is shown as it comes.
    // 다시 이어서 하기 from a past step (run.fresh) starts a new conversation: the history up to that step comes with
    // the request, and what came after it is not in the model's context.
    // After going back to a past point (rewind) the conversation is the thread as it was then (see conversationHead).
    const head = run.fresh ? null : conversationHead(await history_(run.sessionId), run);
    const previous = head?.previous ?? null;
    if (head?.rewound) run.afterRewind = true;
    if (run.controller.signal.aborted) { await gateway.close().catch(() => {}); run.status = 'STOPPED'; return; }
    let snapshot;
    try { snapshot = await takeSnapshot(run, root); }
    catch (error) { await gateway.close().catch(() => {}); throw error; }
    if (run.controller.signal.aborted) { await gateway.close().catch(() => {}); run.status = 'STOPPED'; return; }
    state.snapshot = snapshot;
    mark(run,'snapshot');
    run.codexBinary = binary;
    try {
      let prompt = run.prompt ?? run.goal, thread = previous?.codexThread ?? null, resumeAt = previous?.resumeAt ?? null, wrapped = false, images = [];
      // The past conversation could not be gone back to (its record is gone, the engine refused): a new one starts,
      // told what was asked and answered before that point.
      if (head?.lost && head.kept.length)
        prompt = '[이전 대화 · 대화를 과거 시점으로 되돌리지 못해 새 대화로 시작합니다. 그 시점까지의 요청과 결과입니다. 작업 폴더의 파일이 기준입니다.]\n' +
          head.kept.slice(-8).map((item, index) => `${index + 1}. 요청: ${clip(item.goal, 300)}\n   결과: ${clip(item.summary || item.error || '', 400)}`).join('\n') + '\n\n[요청]\n' + prompt;
      // A thread started before the app's rules last changed keeps its old developer instructions: the current rules go
      // with this turn once (the record notes which rules the thread has).
      run.codexRules = createHash('sha256').update(appRules(run).join('\n')).digest('hex').slice(0, 16);
      if (thread && previous?.codexRules !== run.codexRules)
        prompt = '[SNC 앱 안내 · 이 대화가 시작된 뒤 앱의 규칙이 바뀌었습니다. 이번 요청부터 따르세요.]\n' + appRules(run).join('\n') + '\n\n[요청]\n' + prompt;
      // A continued thread has the lessons it was given; the ones it has not seen yet go with this turn.
      const given = new Set(thread ? previous?.lessonsGiven ?? [] : []);
      const fresh = learned.filter(lesson => !given.has(lesson.id));
      if (thread && fresh.length) prompt = '[SNC 학습 · 이전 작업에서 배운 것. 맞으면 그대로 쓰고, 지금 파일과 다르면 파일을 따르세요.]\n' + lessonsText(fresh) + '\n\n[요청]\n' + prompt;
      run.lessonsGiven = [...new Set([...given, ...learned.map(lesson => lesson.id)])].slice(-200);
      // Which 업무·직원·프로젝트 this work is for, shown first: picked by the user, or found by the SNC rules.
      const place = run.target ?? run.route;
      if (place) run.steps.push({step: ++state.n, action: 'note', label: `${({business: '업무', employee: '직원', project: '프로젝트'})[place.type] ?? '업무'} · ${place.name}${run.route && !run.target?.chosen ? (run.route.by === 'MODEL' ? ' (자동 선택 · AI 판단)' : ' (자동 선택)') : ''}`, ok: true, started: Date.now(), output: run.route ? (run.route.by === 'MODEL' ? 'SNC 규칙으로 정하지 못한 요청이라 AI가 요청 내용으로 고른 대상입니다.' : '요청 내용으로 SNC 규칙이 고른 대상입니다.') + ' 다른 대상이면 업무·직원·프로젝트 화면에서 골라 보내세요.' : '이 세션 또는 화면에서 고른 대상입니다.'});
      if (learned.length) run.steps.push({step: ++state.n, action: 'note', label: `학습 ${learned.length}개 적용`, ok: true, started: Date.now(), output: lessonsText(learned)});
      if (run.along) {
        const along = await writeAlong(run);
        images = along.images;
        if (along.note) prompt += '\n\n' + along.note;
      }
      for (let round = 0; ; round++) {
        const limit = minutesFor(run);
        const timeout = limit ? turnTimeout({total: limit * 60000, used: Date.now() - run.started, budget: run.budget, wrapped}) : null;
        // Whether this turn goes on with the session's Codex conversation (shown under the answer).
        if (round === 0) run.codexContinued = Boolean(thread);
        const engineTurn = claude ? claudeTurn : codexTurn;
        let turn = await engineTurn(run, {binary, launch, root, prompt, thread, resumeAt, state, timeout, images: round === 0 ? images : []});
        resumeAt = null;
        // A thread Codex no longer has (older than two weeks, another PC): the conversation starts anew.
        if (turn.error && thread && !state.thread && !state.final && round === 0) {
          run.codexContinued = false;
          thread = null;
          turn = await engineTurn(run, {binary, launch, root, prompt, thread, state, timeout, images});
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
        // The model server's 429 (too many at once or too often): not tried again — the work stops at once and the
        // command prompt offers 다시 이어서 하기 (from where it stopped or a picked step). Briefly down (502/503/504,
        // a dropped stream): the app waits and Codex goes on with the same conversation, at most three times. A
        // used-up plan window or balance is said plainly instead (waiting minutes gains nothing).
        if (turn.error && !state.final && !run.controller.signal.aborted) {
          const limit = rateLimited(turn.error);
          if (limit === 'limit') throw new Error('모델 서버 요청 제한(429)으로 작업이 멈췄습니다. "다시 이어서 하기"로 이어서 하세요. 지금까지 한 일은 그대로입니다: ' + plainError(turn.error).slice(0, 300));
          if (limit === 'busy' && (run.rateRetries ?? 0) < 3) {
            const seconds = process.env.SNC_DEBUG_RATE_WAITS === 'fast' ? 1 : [30, 90, 180][run.rateRetries ?? 0];
            run.rateRetries = (run.rateRetries ?? 0) + 1;
            run.steps.push({step: ++state.n, action: 'note', label: `모델 서버 응답 끊김 · ${seconds}초 뒤 이어서 계속 (${run.rateRetries}/3)`, ok: true, started: Date.now(),
              output: '모델 서버가 잠시 응답하지 않아(502·503·504, 끊긴 스트림) Codex가 멈췄습니다. 기다렸다가 같은 대화로 이어서 계속합니다. 지금까지 한 일은 그대로입니다.\n' + plainError(turn.error).slice(0, 400)});
            const waited = await new Promise(resolve => {
              const timer = setTimeout(() => resolve(true), seconds * 1000);
              run.controller.signal.addEventListener('abort', () => { clearTimeout(timer); resolve(false); }, {once: true});
            });
            if (!waited) { run.status = 'STOPPED'; return true; }
            if (thread) prompt = '[SNC 앱 안내 · 모델 서버가 잠시 응답하지 않아 작업이 중간에 멈췄습니다. 지금까지 한 것을 확인하고, 남은 일을 이어서 끝까지 하세요.]';
            state.final = '';
            continue;
          }
          if (limit === 'usage') throw new Error('모델 사용 한도를 다 썼습니다(요금제의 사용 시간대 한도 또는 잔액). 한도가 풀린 뒤 다시 요청하세요: ' + plainError(turn.error).slice(0, 300));
        }
        if (turn.error && !state.final) throw new Error(`${engineName} 작업이 실패했습니다: ` + plainError(turn.error));
        // Messages the user sent while Codex worked are its next turn.
        if (run.notes.length && thread) {
          const said = run.notes.splice(0).join('\n');
          run.steps.push({step: ++state.n, action: 'user', label: said, output: '', started: Date.now(), ok: true});
          prompt = said;
          state.final = '';
          continue;
        }
        // Codex's final message is the answer, as Codex gave it (its file citations shown as the files they name).
        const action = {action: 'done', result: run.changes.length ? 'pass' : 'info', summary: codexMarkup(state.final, root) || '(요약 없음)'};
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
      {name: 'browser_open', action: 'web_open', inputSchema: {...object({url: {type: 'string'}}), required: ['url']},
        description: 'Open a web address in the SNC work browser (shown in the app, with your cursor named Codex). Returns the page: address, title, visible text and numbered controls.'},
      {name: 'browser_read', action: 'web_read', inputSchema: object({}), annotations: {readOnlyHint: true},
        description: 'Read the page the SNC work browser shows now: address, title, visible text and numbered controls.'},
      {name: 'browser_act', action: 'web_act', inputSchema: {...object({kind: {type: 'string', enum: ['click', 'type', 'press', 'scroll', 'back', 'wait']},
        id: {type: 'integer', description: 'control number from the page'}, text: {type: 'string', description: 'type: the text'}, submit: {type: 'boolean', description: 'type: press Enter after'},
        key: {type: 'string', description: 'press: Enter, Tab, Escape, ArrowDown …'}, direction: {type: 'string', enum: ['down', 'up']}}), required: ['kind']},
        description: 'Act on the SNC work browser page with your cursor: click or type into a numbered control, press a key, scroll, go back or wait. Returns the page after it. Never enter passwords, payment or personal data.'},
      {name: 'browser_swarm', action: 'swarm', inputSchema: {...object({tasks: {type: 'array', minItems: 1, maxItems: 4, description: 'independent parts, one per agent',
          items: {type: 'object', properties: {name: {type: 'string', description: 'short agent name shown on its cursor'}, task: {type: 'string', description: 'what this agent does or checks, in Korean'}}, required: ['task']}}}), required: ['tasks']},
        description: 'Mouse swarm (multi-cursor AI agents): 2-4 Codex agents work at once in the SNC work browser, each in its own tab with its own named cursor, and report a result with evidence on their page (checked by the app). Use it for independent parts that can run side by side (several sites, pages or checks); do one sequence yourself with browser_open, browser_read and browser_act. Returns each agent\'s result, evidence and steps.'},
      {name: 'save_pdf', action: 'pdf', inputSchema: {...object({title: {type: 'string'}, summary: {type: 'string'}, path: {type: 'string', description: 'file in the work folder, default reports/<title>.pdf'},
        facts: {type: 'array', maxItems: 12, items: {type: 'object', properties: {label: {type: 'string'}, value: {type: 'string'}}, required: ['label', 'value']}},
        sections: {type: 'array', items: {type: 'object', properties: {heading: {type: 'string'}, rows: {type: 'array', items: {type: 'object', properties: {title: {type: 'string'},
          fields: {type: 'array', items: {type: 'object', properties: {label: {type: 'string'}, value: {type: 'string'}}, required: ['label', 'value']}}}, required: ['title']}}}, required: ['heading']}}}), required: ['title']},
        description: 'Save a report as a PDF in the work folder, in the SNC PDF template the user chose (설정 › PDF 양식): a title, a summary, up to 12 key facts and sections of titled rows with label/value fields. Use it whenever the user asks for a PDF or a report document.'},
      {name: 'search_knowledge', action: 'knowledge', inputSchema: {...object({query: {type: 'string', description: 'what to look for, in Korean or English'}}), required: ['query']}, annotations: {readOnlyHint: true},
        description: 'Search the SNC knowledge bank (지식 뱅크): the team\'s skills, workflows (업무), employees (직원), projects (프로젝트), wiki documents and the user\'s past work records. Returns titles, kinds, ids and summaries; read one with read_knowledge.'},
      {name: 'read_knowledge', action: 'document', inputSchema: {...object({kind: {type: 'string'}, id: {type: 'string'}}), required: ['kind', 'id']}, annotations: {readOnlyHint: true},
        description: 'Read one knowledge bank document found with search_knowledge (its kind and id as given).'},
      {name: 'save_lesson', action: 'lesson', inputSchema: {...object({text: {type: 'string', description: 'the lesson in one or two concrete Korean sentences (≤600 characters)'},
        applies_to: {type: 'string', enum: ['target', 'folder', 'everywhere'], description: 'target: this 업무·직원·프로젝트 (the default; the work folder when none was chosen), folder: this work folder, everywhere: all the user\'s work'}}), required: ['text']},
        description: 'Save what this work taught you that is worth reusing next time (SNC 학습): how this project builds, runs or is tested, a convention or rule here, a cause and its fix, where something is, what the user prefers. It is given to you again when work starts for the same 업무·직원·프로젝트 or in the same folder. One lesson per call, concrete (commands, file names, settings); no secrets, passwords or personal data, and nothing true only for this one request.'},
      {name: 'list_connections', action: 'connections', inputSchema: object({}), annotations: {readOnlyHint: true},
        description: 'The user\'s registered API and MCP connections (SNC 설정 › 연결): name, kind, parameters and whether a call may change data.'},
      {name: 'call_connection', action: 'connection', inputSchema: {...object({name: {type: 'string'}, request: {type: 'string', description: 'what to look up or do, in Korean'},
        operation: {type: 'string', description: 'automatic connection: the operation id you chose from the list the first call returned'},
        args: {type: 'object', description: 'manual connection: its parameters; automatic connection: the chosen operation\'s input (its schema)'}}), required: ['name', 'request']},
        description: 'Call one of the user\'s connections by name (list_connections first). A manual connection takes args. An automatic one (Nexus, OpenAPI, Elasticsearch, MCP): call it first without operation to get its operations with their input schemas, then call again with operation and args you chose. A call that may change data waits for the user\'s approval.'},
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
      if (action.action === 'run' || action.action === 'pdf') await syncChanges(run, state);
      void persist(run);
      if (entry.ok === false && /^실패: /u.test(output)) throw new Error(output.slice(4));
      return clip(output, 20000, 4000);
    };
    return {tools: tools.map(({action, ...tool}) => tool), call};
  }

  // Codex's developer instructions: the same engineering rules as the work agent's, and how to report.
  // Developer instructions for Codex: only what it cannot know by itself (the app's tools beyond its sandbox, and
  // the session's work target and project notes). How to work and how to answer stay Codex's own.
  // The app's own rules for Codex (its tools, connections, PDFs, the work browser); they go in every new thread's
  // developer instructions, and once into a thread started before they last changed (see codexLoop).
  function appRules(run) {
    if (run.engine === 'claude') return [claudeRule(run), ...appRules({...run, engine: 'codex'}).slice(1)];
    return [(run.fullAccess
      ? 'You are running inside the SNC Workspace app with full access (the user turned off your sandbox and the app\'s approvals): run commands, installs, network and Git yourself. Never change the system or do what cannot be undone (sudo, formatting disks, deleting outside the work folder, force push). The SNC tools (MCP server snc) also give you: run_command (dev servers in the background)'
      : 'You are running inside the SNC Workspace app. Your sandbox has no network and cannot write .git. The SNC tools (MCP server snc) do what it cannot: run_command (network, package installs, Git writes, dev servers in the background, with the user\'s approval where needed)') + ', serve_folder, e2e_test (Playwright in the SNC work browser, import from \'snc-e2e\'), the SNC work browser itself (browser_open, browser_read, browser_act) and browser_swarm (several Codex agents at once, each with its own tab and cursor, for independent parts), save_pdf (a PDF report in the SNC PDF template the user chose; use it whenever a PDF or report document is asked for), the team\'s knowledge bank (search_knowledge, read_knowledge: skills, 업무, 직원, 프로젝트, wiki, past work records) and the user\'s API/MCP connections (list_connections, call_connection).',
      'A word like @name or @"name with spaces" in the user\'s request names one of the user\'s connections (SNC 설정 › 연결, Nexus, MCP or API): call it with call_connection (key=value words right after it are its args).',
      'Learn as you work (SNC 학습): when this work showed you something you or a teammate would otherwise have to find out again — how to build, run or test here, a rule or convention, a cause and its fix, where something lives, what the user prefers or corrected — save it with save_lesson before you finish (at most three per request, only what is reusable).',
      'PDFs and report documents: always make them with save_pdf, which lays them out in the PDF template the user chose in SNC (설정 › PDF 양식). Gather the content first (read files, run commands, call connections), then pass it as title, summary, facts and sections; give path when the user names a file. Never make a PDF yourself (no PDF skill or plugin of yours, reportlab, cairo, LaTeX, a browser\'s print, or a converter); if save_pdf fails, say why instead.',
      'Browser work and browser tests run only in the SNC work browser, which the app shows: use browser_open/browser_read/browser_act, browser_swarm, e2e_test, or run_command for a project\'s own Playwright (its launch connects to the work browser by itself). Never open the system browser (start, xdg-open, open, explorer, Start-Process, python -m webbrowser), never start a browser of your own (chrome/msedge --headless, a headed run, Selenium, Puppeteer launch) and do not run browser tests inside your sandbox.'];
  }
  // Claude Code's first rule: no sandbox of its own — its Bash commands that need network, installs or Git writes wait
  // for the user's approval in the app (mcp__snc__approve), and the app's tools are mcp__snc__*.
  function claudeRule(run) {
    return (run.fullAccess
      ? 'You are Claude Code running inside the SNC Workspace app with full access (the user turned off the app\'s approvals): run commands, installs, network and Git yourself. Never change the system or do what cannot be undone (sudo, formatting disks, deleting outside the work folder, force push).'
      : 'You are Claude Code running inside the SNC Workspace app, on the app\'s own model. Work in the work folder. Your Bash commands that only read, build or test run at once; ones that need network, installs or Git writes wait for the user\'s approval in the app, and dangerous ones are refused. Web fetch and web search are not available.') +
      ' The SNC tools (MCP server snc, named mcp__snc__…; find them with ToolSearch when they are deferred) also give you: run_command (dev servers in the background), serve_folder, e2e_test (Playwright in the SNC work browser, import from \'snc-e2e\'), the SNC work browser itself (browser_open, browser_read, browser_act) and browser_swarm (several agents at once, each with its own tab and cursor, for independent parts), save_pdf (a PDF report in the SNC PDF template the user chose; use it whenever a PDF or report document is asked for), the team\'s knowledge bank (search_knowledge, read_knowledge: skills, 업무, 직원, 프로젝트, wiki, past work records) and the user\'s API/MCP connections (list_connections, call_connection). Answer the user in Korean.';
  }
  function codexRules(run, work, learned = []) {
    // Codex reads the project's AGENTS.md itself. Claude Code does not read CLAUDE.md here (it runs with its settings
    // sources off, so nothing of this PC's own Claude setup comes in): the app gives it with the other instructions.
    const own = run.engine === 'claude' ? null : 'AGENTS.md';
    const notes = (work?.guides ?? []).filter(guide => guide.name !== own).map(guide => guide.text);
    return [...appRules(run),
      learned.length ? 'Lessons from earlier work here (SNC 학습: saved by you or the user in earlier runs for this 업무·직원·프로젝트, this work folder or everywhere). Reuse them instead of finding the same thing out again; when one no longer matches the files, follow the files and save the corrected lesson:\n' + lessonsText(learned) : '',
      run.context ? `Work target of this request (SNC 업무·직원·프로젝트${run.route?.name ? `: ${run.route.name}, identified from the request` : ', chosen by the user for the session'}). Apply it as far as the request covers it, and name it when asked:\n` + clip(run.context, 4000) : '',
      notes.length ? 'Project instructions:\n' + notes.join('\n\n') : '',
      work?.map ? 'Project map (the analysed file and resource maps of this project; use it to find where things are, then read the files):\n' + work.map.brief : '',
    ].filter(Boolean).join('\n\n');
  }

  // One Codex turn (a new thread, or the next turn of the same thread): its JSON events become steps as they come.
  function codexTurn(run, {binary, launch, root, prompt, thread, state, timeout, images = []}) {
    // Codex numbers its items from the start in every turn.
    state.items = new Map();
    return new Promise(resolve => {
      const args = ['exec', '--json', '--skip-git-repo-check', '-C', root, ...launch.args, ...(thread ? ['resume', thread] : []), ...images.map(file => '--image=' + file), '-'];
      let child;
      try {
        child = spawn(binary, args, {cwd: root, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'],
          env: {...commandEnvironment(), ...launch.env}});
      } catch (error) { resolve({error: error.message}); return; }
      gentle(child);
      run.child = child;
      mark(run,'spawn');
      const stop = () => killTree(child);
      run.controller.signal.addEventListener('abort', stop, {once: true});
      if (run.controller.signal.aborted) stop();
      let timedOut = false;
      // No timer without a budget: the turn runs until Codex ends it or the user stops it.
      const timer = timeout ? setTimeout(() => { timedOut = true; stop(); }, timeout) : null;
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
        const tail = stderr.split('\n').filter(item => item.trim() && !quietCodexNotice(item)).slice(-3).join(' ');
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
    if (event.type === 'thread.started') { mark(run,'thread'); state.thread = event.thread_id; return; }
    if (event.type === 'turn.started') { mark(run,'turn'); run.phase = 'THINKING'; state.error = null; return; }
    if (/^item\./u.test(event.type)) mark(run,'first');
    if (event.type === 'turn.completed') {
      state.usage.input += Number(event.usage?.input_tokens) || 0;
      state.usage.output += Number(event.usage?.output_tokens) || 0;
      if (state.pending) { state.final = state.pending; state.pending = ''; }
      return;
    }
    if (event.type === 'turn.failed') { state.error = event.error?.message ?? 'Codex 턴 실패'; return; }
    if (event.type === 'error') { if (!quietCodexNotice(event.message)) state.error = event.message ?? 'Codex 오류'; return; }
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
      // Notices that change nothing in the work (an old feature key name, an unknown model answered by the catalog)
      // are not shown; other warnings are.
      if (quietCodexNotice(item.message)) return;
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
  // The work folder's files before a run (for its diffs and undo). Each work folder keeps one shared copy of its files
  // (backups/.base/…); a run's snapshot links to it (hard links: copies are never changed, so they can be shared). A
  // file unchanged since the last run there (same size and time) is not copied again; a changed one replaces its
  // shared copy (snapshots linked to the old one keep it). Without links (another drive …) files are copied as before.
  const lastSnapshots = new Map();
  async function takeSnapshot(run, root) {
    const folder = path.join(directory, 'backups', run.id, 'snapshot');
    const base = path.join(directory, 'backups', '.base', createHash('sha256').update(root).digest('hex').slice(0, 16));
    await mkdir(folder, {recursive: true, mode: 0o700});
    await mkdir(base, {recursive: true, mode: 0o700});
    const files = await projectFiles(root, root, 20000).catch(() => []);
    const entries = new Map(), known = new Map();
    const previous = lastSnapshots.get(root);
    let total = 0;
    await inParallel(files, 8, async name => {
      const info = await stat(path.join(root, name)).catch(() => null);
      if (!info?.isFile()) return;
      const entry = {size: info.size, mtime: info.mtimeMs, copy: null};
      entries.set(name, entry);
      if (info.size > 1024 * 1024 || total + info.size > 64 * 1024 * 1024) return;
      total += info.size;
      const key = createHash('sha256').update(name).digest('hex');
      const copy = path.join(folder, key), shared = path.join(base, key);
      const earlier = previous?.get(name);
      if (!(earlier && earlier.size === info.size && earlier.mtime === info.mtimeMs)) {
        const temporary = shared + '.' + randomUUID().slice(0, 8);
        if (!await copyFile(path.join(root, name), temporary, fsConstants.COPYFILE_FICLONE).then(() => rename(temporary, shared)).then(() => true, () => false)) {
          await unlink(temporary).catch(() => {});
          if (await copyFile(path.join(root, name), copy, fsConstants.COPYFILE_FICLONE).then(() => true, () => false)) entry.copy = copy;
          return;
        }
      }
      if (await link(shared, copy).then(() => true, () => false) ||
          await copyFile(path.join(root, name), copy, fsConstants.COPYFILE_FICLONE).then(() => true, () => false)) {
        entry.copy = copy;
        known.set(name, {size: info.size, mtime: info.mtimeMs});
      }
    });
    lastSnapshots.set(root, known);
    // Shared copies of files no longer in the folder go.
    const keys = new Set([...known.keys()].map(name => createHash('sha256').update(name).digest('hex')));
    for (const item of await readdir(base).catch(() => [])) if (!keys.has(item)) await rm(path.join(base, item), {force: true}).catch(() => {});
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
    const entry = {step: ++state.n, action, label: `${labels[action]} · ${name}`, thought, ok: !failed, started: Date.now(), output: clip(output, 20000, 2000), path: name};
    // The file as it was right before this change, kept so 다시 이어서 하기 can go back to before this step: its
    // text (a new file: that it did not exist). Unknown (too large, not text): this step cannot be gone back past.
    const existed = kind !== 'added';
    if (!existed || before !== null) {
      const folder = path.join(directory, 'backups', run.id, 'steps');
      await mkdir(folder, {recursive: true, mode: 0o700}).catch(() => {});
      if (existed) await writeFile(path.join(folder, String(entry.step)), before, {mode: 0o600}).catch(() => {});
      entry.before = existed ? 'kept' : 'none';
    }
    run.steps.push(entry);
  }

  // What came with the request: files (text), images and skills, checked here and written for Codex in codexLoop.
  function sentAlong({attachments, images, skills, references}) {
    const name = value => path.basename(String(value ?? '')).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 120) || 'file';
    const files = (Array.isArray(attachments) ? attachments : []).slice(0, 4).filter(item => typeof item?.text === 'string' && item.text.length <= 200000)
      .map(item => ({name: name(item.name), text: item.text}));
    const pictures = (Array.isArray(images) ? images : []).slice(0, 4).filter(item => /^image\/(?:png|jpeg|gif|webp)$/u.test(item?.mime ?? '') &&
      typeof item.base64 === 'string' && item.base64.length <= 8 * 1024 * 1024 && /^[A-Za-z0-9+/]+={0,2}$/u.test(item.base64))
      .map(item => ({name: name(item.name), mime: item.mime, base64: item.base64}));
    const ids = (Array.isArray(skills) ? skills : []).slice(0, 4).filter(id => typeof id === 'string' && /^[\w.:-]{1,120}$/u.test(id));
    // File and folder tags: paths (absolute, or relative to the work folder) Codex is pointed to; it reads them itself.
    const tags = (Array.isArray(references) ? references : []).slice(0, 20).filter(item => typeof item?.path === 'string' && item.path.trim() &&
      item.path.length <= 1000 && !item.path.includes('\0') && ['file', 'folder'].includes(item.kind)).map(item => ({path: item.path.trim(), kind: item.kind}));
    return files.length || pictures.length || ids.length || tags.length ? {files, pictures, skills: ids, references: tags} : null;
  }
  // A tag inside the work folder is shown relative to it (as Codex sees the folder), one elsewhere as it is.
  const tagPath = (folder, written) => {
    if (!folder || !path.isAbsolute(written)) return written;
    const relative = path.relative(folder, written);
    return !relative ? '.' : relative.startsWith('..') || path.isAbsolute(relative) ? written : relative.split(path.sep).join('/');
  };
  async function writeAlong(run) {
    const {files, pictures, skills, references = []} = run.along;
    const folder = path.join(directory, 'attachments', run.id);
    if (files.length || pictures.length) await mkdir(folder, {recursive: true, mode: 0o700});
    const saved = async (item, content) => {
      const file = path.join(folder, item.name);
      await writeFile(file, content, {mode: 0o600});
      return file;
    };
    const paths = await Promise.all(files.map(item => saved(item, item.text)));
    const images = await Promise.all(pictures.map(item => saved(item, Buffer.from(item.base64, 'base64'))));
    const lines = [
      ...(paths.length ? ['첨부 파일 (사용자가 보낸 파일, 읽기만):', ...paths.map(file => '- ' + file)] : []),
      ...(images.length ? ['첨부 이미지 (함께 보냄):', ...images.map(file => '- ' + file)] : []),
      ...(skills.length ? ['적용할 스킬 (지식 뱅크, read_knowledge로 kind "skill"과 id로 읽어 따르세요): ' + skills.join(', ')] : []),
      // A real model looked for a tag outside the work folder inside it and then skipped it as out of scope: the note
      // says the user chose these, that the path is exact (quoted: names may have spaces) and may be outside.
      ...(references.length ? ['사용자가 태그로 직접 고른 파일·폴더 (요청이 가리키는 대상입니다. 아래 경로를 그대로 써서 먼저 읽으세요. 작업 폴더 밖의 경로도 사용자가 고른 것이니 읽어도 됩니다):',
        ...references.map(item => `- ${item.kind === 'folder' ? '폴더' : '파일'}: "${tagPath(run.folder, item.path)}"`)] : []),
    ];
    return {images, note: lines.join('\n')};
  }

  // Every task is Codex's (codexLoop); there is no other engine.
  async function loop(run) {
    // A board's work: its own browser is ready (opened, logged in) before Codex starts, and opens on the board
    // (shown in 브라우저 작업 화면).
    if (run.browserKey && run.browserUrl) {
      const entry = await ensureBrowser(run).catch(() => null);
      const go = () => browser('act', {browserId: entry.id, kind: 'navigate', url: run.browserUrl});
      if (entry) void go().catch(async () => { await new Promise(resolve => setTimeout(resolve, 1000)); await go(); }).catch(() => {});
    }
    try {
      const model = await run.connection();
      if (!model) throw new Error('설정 › AI API 연동에서 내부 모델 API를 먼저 등록하세요.');
      // /예상: Codex answers with the estimate alone.
      if (run.mode === 'estimate') run.prompt = '작업은 하지 말고, 이 작업에 걸릴 예상 시간과 그 근거(나눌 단계, 확인할 것)만 답하세요.\n\n' + run.goal;
      await codexLoop(run, model);
    } catch (error) {
      if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
      run.status = 'FAILED';
      run.error = plainError(error.message);
    } finally {
      // Background commands and file servers end with the work.
      for (const service of run.services) killTree(service.child);
      await Promise.all(run.servers.map(server => server.close().catch(() => {})));
      run.phase = null;
      run.pending = null;
      run.live = '';
      run.finished = Date.now();
      if (run.along) await rm(path.join(directory, 'attachments', run.id), {recursive: true, force: true}).catch(() => {});
      // The content each changed file has now; 되돌리기 restores only files still like this.
      if (run.folder) for (const name of Object.keys(run.backups)) run.after[name] = fileHash(await readFile(path.join(run.folder, name)).catch(() => null));
      await persist(run);
      run.settled = true;
    }
  }
  const history_ = async sessionId => (await history()).filter(item => item.sessionId === sessionId);
  // The engine's conversation of a session as it was before a run began (see rewind): null when the session has no
  // engine conversation; else {engine, folder, mode, thread (null: a new conversation), resumeAt, same}.
  async function branchBefore(list, target) {
    const last = list.filter(run => !run.rewound && ['codex', 'claude'].includes(run.engine)).at(-1);
    if (!last) return null;
    const place = {engine: last.engine, folder: last.folder ?? null, mode: last.codexMode ?? 'api'};
    const head = conversationHead(list, {id: '', folder: last.folder, codexMode: place.mode, engine: last.engine}).previous;
    if (!head?.codexThread) return {...place, thread: null};
    if (last.engine === 'claude') {
      const dataHome = path.join(directory, 'claude-home');
      const home = codexAppDir ? await claudeHome({dataHome, appDir: codexAppDir}).catch(() => dataHome) : dataHome;
      const file = (await threadFiles(path.join(home, 'projects'), new Set([head.codexThread]))).get(head.codexThread);
      if (!file) throw new Error('Claude 대화 기록 파일이 없습니다 (2주가 지나 정리됐거나 다른 PC의 대화).');
      const message = claudeMessageBefore(await readFile(file.path, 'utf8'), target.started);
      return message ? {...place, thread: head.codexThread, resumeAt: message} : {...place, thread: null};
    }
    const binary = await overrideCodex() ?? await installedCodex({dataDir: codexData}) ?? await findCodex({resources: process.resourcesPath, remember: path.join(directory, 'codex-path.json')});
    if (!binary) throw new Error('Codex 실행 파일을 찾지 못했습니다.');
    const dataHome = path.join(directory, 'codex-home');
    const home = codexAppDir ? await codexHome({dataHome, appDir: codexAppDir}).catch(() => dataHome) : dataHome;
    const result = await forkCodexThread({binary, env: {...commandEnvironment(), CODEX_HOME: home, SNC_CODEX_TOKEN: 'none'}, thread: head.codexThread, before: target.started});
    return {...place, thread: result.thread, same: result.thread === head.codexThread};
  }

  return {
    // integrations: the user's API/MCP connections for this run ({list(), writes(name), call({name, request, args}, signal)}).
    // minutes: a time budget (1–1440) the work is planned to and ends by; estimate: estimate the time before working.
    // attachments [{name, text}], images [{name, mime, base64}], skills [id] and references (file and folder tags,
    // [{path, kind: 'file'|'folder'}]) go to Codex with the request.
    start({sessionId, goal, mode = 'task', level, size, route, target, context = '', connection, script, language, integrations, minutes, estimate, attachments, images, skills, references, effort, browserKey, browserUrl, fresh, prompt}) {
      if (typeof sessionId !== 'string' || !/^[A-Za-z0-9-]{1,80}$/u.test(sessionId)) throw new Error('세션을 확인하세요.');
      if (typeof goal !== 'string' || !goal.trim() || goal.length > 8000) throw new Error('작업 내용을 확인하세요.');
      if (mode === 'script' && (typeof script !== 'string' || !script.trim() || script.length > 20000 || !scriptShells.test(String(language ?? ''))))
        throw new Error('실행할 스크립트를 확인하세요.');
      if (!modes.includes(mode)) throw new Error('작업 방식을 확인하세요.');
      if (effort !== undefined && effort !== null && effort !== '' && !efforts.includes(effort)) throw new Error('추론 수준을 확인하세요.');
      if (minutes !== undefined && minutes !== null && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440)) throw new Error('작업 시간은 1분에서 24시간 사이로 정하세요.');
      if ((level !== undefined && !(Number.isInteger(level) && level >= 1 && level <= maxLevel)) || (size !== undefined && !Object.hasOwn(sizeLevels, size)))
        throw new Error(`작업 규모를 확인하세요 (1–${maxLevel}).`);
      if ([...runs.values()].some(run => run.status === 'RUNNING' && run.sessionId === sessionId)) throw new Error('이 세션에서 다른 작업이 진행 중입니다.');
      const along = sentAlong({attachments, images, skills, references});
      for (const [id, run] of runs) if (run.finished && Date.now() - run.finished > 30 * 60 * 1000) runs.delete(id);
      const id = randomUUID();
      // The 업무·직원·프로젝트 the request was identified as, kept with the run to show.
      const known = route && typeof route === 'object' && ['business', 'employee', 'project'].includes(route.type) && typeof route.id === 'string' && typeof route.name === 'string'
        ? {type: route.type, id: route.id.slice(0, 120), name: route.name.slice(0, 120), ...(route.by === 'MODEL' ? {by: 'MODEL'} : {})} : undefined;
      const run = {id, sessionId, mode, level: levelOf(mode, level, size), ...(known ? {route: known} : {}), goal: goal.trim(), context: String(context ?? '').slice(0, 6000), connection, status: 'RUNNING', phase: 'READING',
        ...(mode === 'script' ? {script, language: String(language).toLowerCase()} : {}),
        steps: [], changes: [], plan: [], notes: [], backups: {}, after: {}, servers: [], services: [], controller: new AbortController(), started: Date.now(),
        // The board the work is for (지식 지도, 리소스 지도 …): its own work browser.
        ...(typeof browserKey === 'string' && /^[a-z0-9-]{1,40}$/u.test(browserKey) ? {browserKey} : {}),
        ...(typeof browserUrl === 'string' && /^https?:\/\/\S{1,2000}$/u.test(browserUrl) ? {browserUrl} : {}),
        // A new conversation (다시 이어서 하기 from a past step: the history up to it goes in the request instead).
        ...(fresh === true ? {fresh: true} : {}),
        // What the model gets when it is not the request as shown (a redo after going back: the request with what was
        // done before that point).
        ...(typeof prompt === 'string' && prompt.trim() ? {prompt: prompt.slice(0, 8000)} : {}),
        ...(integrations ? {integrations} : {}), ...(minutes ? {budget: minutes} : {}), ...(along ? {along} : {}), ...(along?.references.length ? {tags: along.references} : {}), ...(effort ? {effort} : {}),
        // The 업무·직원·프로젝트 the user chose for this work (its page, or the session's): lessons are saved and found for it.
        ...(validScope(target) ? {target: validScope(target)} : {})};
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
    async list({sessionId, limit, before}) {
      if (typeof sessionId !== 'string') return {runs: []};
      const active = [...runs.values()].filter(run => run.sessionId === sessionId).map(run => visible(run));
      // A run saved as running whose process is gone (the app or PC restarted) is shown as interrupted, so the
      // prompt does not keep sending instructions to a run that no longer exists.
      const stored = (await history_(sessionId)).filter(item => !active.some(run => run.id === item.id))
        .map(item => item.status === 'RUNNING' ? {...item, status: 'STOPPED', error: '앱이 다시 시작되어 중단된 작업입니다.'} : item);
      const all = [...stored, ...active].sort((a, b) => a.started - b.started);
      if (!Number.isInteger(limit) || limit < 1) return {runs: all};
      // A page of the conversation: the newest `limit` runs begun before `before` (older ones are read as it is scrolled
      // up to, those that left the store from the archive); runs gone back over are not part of it.
      const shown = [...(await archiveOf(sessionId)).filter(run => !all.some(item => item.id === run.id)), ...all.filter(run => !run.rewound)].sort((a, b) => a.started - b.started);
      const upTo = Number.isFinite(before) ? shown.filter(run => run.started < before) : shown;
      const page = upTo.slice(-Math.min(limit, 50));
      return {runs: page, runsBefore: upTo.length - page.length};
    },
    // Going back in a session's conversation, to right before a request (no step) or right before a step of one:
    // - the work folder's files go back to how they were then (files: false leaves them): every file changed from
    //   that point on, in that run and the session's later runs, gets the content it had (one made after it is
    //   removed). Commands' other effects (installs, Git, servers) are not undone;
    // - the conversation goes back: the runs from that point on leave it (a run gone back into shows its steps
    //   before that step), and the engine's own conversation is taken back to that point the way its apps do it —
    //   Codex forks the thread through the last turn before it, Claude Code resumes at the last message before it.
    //   The next request goes on from there (conversationHead). The engine's record itself is never cut.
    // Returns the files put back and those that could not be, the runs that left, the request gone back to, and how
    // the engine's conversation went back (back: at that point · new: nothing was said before it · same: nothing came
    // after it · lost: it could not be done, the next request starts a new conversation with a summary).
    async rewind({sessionId, runId, step = null, files = true}) {
      if (typeof sessionId !== 'string' || !/^[A-Za-z0-9-]{1,80}$/u.test(sessionId)) throw new Error('세션을 확인하세요.');
      const whole = step === null || step === undefined;
      if (!whole && (!Number.isInteger(step) || step < 1)) throw new Error('되돌아갈 단계를 확인하세요.');
      if ([...runs.values()].some(run => run.sessionId === sessionId && (run.status === 'RUNNING' || !run.settled))) throw new Error('이 세션에서 작업이 진행 중입니다. 끝난 뒤 다시 하세요.');
      const {runs: list} = await this.list({sessionId});
      const at = list.findIndex(run => run.id === runId);
      if (at < 0) throw new Error('되돌아갈 작업을 찾지 못했습니다.');
      const target = list[at];
      if (target.archived) throw new Error('오래된 대화(보관본)로는 되돌아갈 수 없습니다. 그 뒤의 요청을 고르세요.');
      const seen = new Set(), restored = [], missing = [];
      for (const run of files === false ? [] : list.slice(at)) {
        for (const entry of run.steps ?? []) {
          if (!entry.path || (run.id === runId && !whole && entry.step < step) || seen.has(run.folder + '\0' + entry.path)) continue;
          seen.add(run.folder + '\0' + entry.path);
          const place = run.folder ? await workPath(run.folder, entry.path).catch(() => null) : null;
          if (!place) { missing.push(entry.path); continue; }
          try {
            if (entry.before === 'none') { await rm(place.full, {force: true}); restored.push(entry.path + ' (새로 만든 파일 지움)'); }
            else if (entry.before === 'kept') {
              const text = await readFile(path.join(directory, 'backups', run.id, 'steps', String(entry.step)), 'utf8');
              await mkdir(path.dirname(place.full), {recursive: true});
              await writeFile(place.full, text);
              restored.push(entry.path);
            } else missing.push(entry.path);
          } catch { missing.push(entry.path); }
        }
      }
      const branch = await branchBefore(list, target).catch(error => ({failed: plainError(error.message).slice(0, 300)}));
      const hidden = list.slice(whole ? at : at + 1).filter(run => !run.rewound).map(run => run.id);
      for (const id of new Set([runId, ...hidden])) {
        const run = runs.get(id) ?? (await history()).find(item => item.id === id);
        if (!run) continue;
        if (id === runId && !whole) run.rewoundFrom = step; else run.rewound = true;
        if (id === runId && branch) run.branch = {engine: branch.engine ?? null, folder: branch.folder ?? null, mode: branch.mode ?? 'api', thread: branch.thread ?? null,
          ...(branch.resumeAt ? {resumeAt: branch.resumeAt} : {}), ...(branch.failed ? {failed: branch.failed} : {}), at: Date.now()};
        await persist(run);
      }
      return {restored, missing, cut: whole ? null : {runId, step}, hidden, request: String(target.goal ?? ''),
        conversation: branch ? {engine: branch.engine ?? null, state: branch.failed ? 'lost' : !branch.thread ? 'new' : branch.same ? 'same' : 'back', ...(branch.failed ? {failed: branch.failed} : {})} : null};
    },
    // A session's debug report (세션 진단): each run's state, Codex conversation (thread, continued or new, its record
    // file and last lines), model requests (429s), timings, and the problems found — why a session broke, at a glance.
    async debug({sessionId}) {
      if (typeof sessionId !== 'string' || !/^[A-Za-z0-9-]{1,80}$/u.test(sessionId)) throw new Error('세션을 확인하세요.');
      const {runs: list} = await this.list({sessionId});
      const dataHome = path.join(directory, 'codex-home');
      const home = codexAppDir ? await codexHome({dataHome, appDir: codexAppDir}).catch(() => dataHome) : dataHome;
      const threads = new Set(list.map(run => run.codexThread).filter(Boolean));
      // Codex keeps its conversations under sessions/, Claude Code under projects/<folder>/.
      const claudeData = path.join(directory, 'claude-home');
      const claudeFolder = codexAppDir ? await claudeHome({dataHome: claudeData, appDir: codexAppDir}).catch(() => claudeData) : claudeData;
      const files = new Map([...await threadFiles(path.join(home, 'sessions'), threads), ...await threadFiles(path.join(claudeFolder, 'projects'), threads)]);
      const problems = [];
      const time = at => at ? new Date(at).toLocaleString('ko-KR', {hour12: false}) : '';
      const report = [];
      for (const [index, run] of list.entries()) {
        const label = `${index + 1}번 작업 (${time(run.started)})`;
        const earlier = list.slice(0, index).filter(item => item.codexThread && (item.codexMode ?? 'api') === (run.codexMode ?? 'api') && (item.engine ?? 'codex') === (run.engine ?? 'codex'));
        const sameFolder = earlier.filter(item => item.folder === run.folder).at(-1);
        if (['codex', 'claude'].includes(run.engine) && run.codexContinued === false && sameFolder && !run.fresh && !run.afterRewind)
          problems.push(`${label}: 이력 끊김 — 앞 작업의 Codex 대화(${sameFolder.codexThread})를 잇지 못하고 새 대화로 시작했습니다.`);
        else if (['codex', 'claude'].includes(run.engine) && run.codexContinued === false && earlier.length && !sameFolder)
          problems.push(`${label}: 작업 폴더가 앞 작업과 달라 Codex 대화를 새로 시작했습니다 (${earlier.at(-1).folder ?? '-'} → ${run.folder ?? '-'}).`);
        if (run.codexThread && !files.has(run.codexThread))
          problems.push(`${label}: Codex 대화 기록 파일이 없습니다 (${run.codexThread}). 2주가 지나 정리됐거나 다른 PC·다른 앱 폴더의 대화입니다. 다음 요청은 새 대화로 시작합니다.`);
        const refused = (run.requests ?? []).filter(item => item.status === 429).length;
        if (refused) problems.push(`${label}: 모델 서버 429 ${refused}번`);
        if (run.status === 'FAILED') problems.push(`${label}: 실패 — ${String(run.error ?? '').slice(0, 300)}`);
        if (run.status === 'STOPPED' && run.error) problems.push(`${label}: 중단 — ${String(run.error).slice(0, 200)}`);
        const file = files.get(run.codexThread);
        const byStatus = {};
        for (const item of run.requests ?? []) byStatus[item.status] = (byStatus[item.status] ?? 0) + 1;
        report.push({no: index + 1, id: run.id, started: time(run.started), finished: time(run.finished), status: run.status, result: run.result ?? null,
          request: String(run.goal ?? '').slice(0, 300), error: run.error ? String(run.error).slice(0, 1000) : null, folder: run.folder ?? null,
          mode: run.mode, engine: run.engine ?? 'snc', effort: run.effort ?? null, browserKey: run.browserKey ?? null,
          codex: ['codex', 'claude'].includes(run.engine) ? {engine: run.engine, fresh: run.fresh === true || (run.afterRewind === true && run.codexContinued === false), rewound: run.afterRewind === true, thread: run.codexThread ?? null, continued: run.codexContinued ?? null, rules: run.codexRules ?? null,
            record: file ? {path: file.path, size: file.size, modified: time(file.modified), tail: (await tailLines(file.path, 20)).map(masked)} : null} : null,
          timing: run.timing ?? null, steps: (run.steps ?? []).length,
          lastSteps: (run.steps ?? []).slice(-8).map(step => ({action: step.action, label: String(step.label ?? '').slice(0, 160), ok: step.ok ?? null})),
          modelRequests: {total: (run.requests ?? []).length, byStatus, last: (run.requests ?? []).slice(-20).map(item => ({...item, at: time(item.at)}))}});
      }
      return {sessionId, made: time(Date.now()), codexHome: home, runs: report.length, problems, report};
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


