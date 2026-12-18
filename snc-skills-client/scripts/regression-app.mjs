#!/usr/bin/env node
// 앱 회귀 시험: what users ran into on screen so far, checked in the real app (Electron) — on a copy of this app folder
// with its own profile, a stand-in model (no LLM) and the folder dialog answered by the test. The real app and its
// settings are not touched. Unit tests (npm test) cover the logic; this covers what only shows in the app.
//
//   node scripts/regression-app.mjs            all scenarios on the stand-in model
//   node scripts/regression-app.mjs --real     also a short conversation on the real AI API of this PC's app
//                                              (its model-provider settings are copied encrypted, the key is not read)
//   node scripts/regression-app.mjs --keep     keep the copy and profile afterwards (to look at them)
//
// Needs: the Electron runtime (.snc-tools/runtime/electron or SNC_ELECTRON), an SNC server and this PC's app
// connection (SNC_REGRESSION_CONNECTION, default: the local app's connection.json), free ports 9335/9340 (127.0.0.1).
// Prints a table of the scenarios and the issue each one guards, and writes report.json beside the copy.
import {execFileSync, spawn} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, cpSync, linkSync, readdirSync, statSync} from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const client = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspace = path.dirname(client);
const args = new Set(process.argv.slice(2));
const home = os.homedir();
const root = path.join(home, '.cache', 'snc-regression');
const app = path.join(root, 'app', 'snc-skills-client');
const profile = path.join(root, 'profile');
const work = path.join(root, '작업 폴더들');
const config = process.platform === 'win32' ? process.env.APPDATA : process.env.XDG_CONFIG_HOME || path.join(home, '.config');
const realProfile = path.join(config, 'SNC Workspace Client Local');
const connectionFile = process.env.SNC_REGRESSION_CONNECTION || path.join(realProfile, 'connection.json');
const electron = process.env.SNC_ELECTRON || path.join(workspace, '.snc-tools', 'runtime', 'electron', process.platform === 'win32' ? 'electron.exe' : 'electron');
const results = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── Setup: a copy of the app (tracked and new files; the app's Codex linked, not copied) ──
function copyApp() {
  rmSync(root, {recursive: true, force: true});
  mkdirSync(app, {recursive: true});
  const files = execFileSync('git', ['-C', client, 'ls-files', '-co', '--exclude-standard', '-z']).toString().split('\0').filter(f => f && !f.startsWith('docs/reviews'));
  for (const file of files) {
    const from = path.join(client, file);
    if (!existsSync(from) || !statSync(from).isFile()) continue;
    mkdirSync(path.dirname(path.join(app, file)), {recursive: true});
    cpSync(from, path.join(app, file));
  }
  const key = `${process.platform}-${process.arch}`;
  const codex = path.join(client, 'codex', key);
  if (existsSync(codex)) linkTree(codex, path.join(app, 'codex', key));
  // The clone's offline bundle beside it, so the app can install its Codex again with no network.
  const offline = path.join(workspace, 'snc-skills-server', 'offline');
  if (existsSync(offline)) { mkdirSync(path.join(root, 'app', 'snc-skills-server'), {recursive: true}); linkTree(offline, path.join(root, 'app', 'snc-skills-server', 'offline')); }
  mkdirSync(profile, {recursive: true});
  cpSync(connectionFile, path.join(profile, 'connection.json'));
}
function linkTree(from, to) {
  mkdirSync(to, {recursive: true});
  for (const entry of readdirSync(from, {withFileTypes: true})) {
    const a = path.join(from, entry.name), b = path.join(to, entry.name);
    if (entry.isDirectory()) linkTree(a, b);
    else try { linkSync(a, b); } catch { cpSync(a, b); }
  }
}

// ── A stand-in model: "#N: <request>" (N = user messages it got), with markers for failures and tools ──
function standIn() {
  const failed = new Set();
  let count = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, {'content-type': 'application/json'}); return res.end(JSON.stringify({data: [{id: 'stand-in'}]})); }
      const json = JSON.parse(body || '{}'), n = ++count;
      const text = item => (item.content ?? []).map(part => part.text ?? '').join(' ');
      const users = (json.input ?? []).filter(item => item.role === 'user').map(text).filter(t => !/^<environment_context>|^# AGENTS|<user_instructions>/u.test(t.trim()));
      const asked = (users.at(-1) ?? '').replace(/^[\s\S]*\[요청\]\n/u, '');
      const all = JSON.stringify(json.input ?? []);
      const toolDone = (json.input ?? []).at(-1)?.type === 'function_call_output';
      const key = asked + '|' + toolDone;
      for (const [marker, status] of [['오류500', 500], ['429', 429]]) if (asked.includes(marker) && !failed.has(key + marker)) {
        failed.add(key + marker);
        res.writeHead(status, {'content-type': 'application/json', ...(status === 429 ? {'retry-after': '1'} : {})});
        return res.end(JSON.stringify({error: {message: 'stand-in ' + status}}));
      }
      const id = 'resp_' + n;
      res.writeHead(200, {'content-type': 'text/event-stream'});
      const send = e => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
      send({type: 'response.created', response: {id}});
      if (asked.includes('끊김') && !failed.has(key + '끊김')) { failed.add(key + '끊김'); return req.socket.destroy(); }
      if (asked.includes('느리게') && !toolDone) await sleep(6000);
      // File and folder tags come after the request: counted ("[태그 N]"), and not read as the request itself.
      const tagged = (asked.match(/^- (?:파일|폴더): /gmu) ?? []).length;
      const request = asked.split('\n\n사용자가 태그로')[0];
      const learn = request.includes('학습해'), file = request.includes('파일');
      const knows = all.includes('테스트는 npm test로 돌린다');
      const item = !toolDone && learn ? {type: 'function_call', id: 'f' + n, call_id: 'c' + n, name: 'mcp__snc__save_lesson', arguments: JSON.stringify({text: '테스트는 npm test로 돌린다.'})}
        : !toolDone && file ? {type: 'function_call', id: 'f' + n, call_id: 'c' + n, name: 'apply_patch', arguments: JSON.stringify({input: `*** Begin Patch\n*** Add File: note-${n}.txt\n+${n}\n*** End Patch\n`})}
        : {type: 'message', id: 'm' + n, role: 'assistant', content: [{type: 'output_text', text: `#${users.length}: ${request.slice(0, 60)}${knows ? ' [학습 받음]' : ''}${tagged ? ` [태그 ${tagged}]` : ''}`}]};
      send({type: 'response.output_item.done', output_index: 0, item});
      send({type: 'response.completed', response: {id, usage: {input_tokens: 1, output_tokens: 1, total_tokens: 2}}});
      res.end();
    });
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({server, url: `http://127.0.0.1:${server.address().port}/v1`})));
}

// ── The test app: launch, CDP to its page and its main process ──
let child = null;
async function launch({env = {}} = {}) {
  await stop();
  child = spawn(electron, ['--inspect=127.0.0.1:9340', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=9335',
    '--class=snc-workspace-client', `--user-data-dir=${profile}`, app], {cwd: path.dirname(app), detached: process.platform !== 'win32', stdio: 'ignore',
    env: {...process.env, SNC_CODEX_BIN: '', ...env}});
  for (let i = 0; i < 120; i++) {
    try { const list = await (await fetch('http://127.0.0.1:9335/json/list')).json(); if (list.some(p => p.url.startsWith('snc-client://'))) break; } catch {}
    await sleep(250);
  }
  await sleep(3500);
  return connect();
}
async function stop() {
  if (!child) return;
  try { process.platform === 'win32' ? child.kill() : process.kill(-child.pid); } catch {}
  child = null;
  await sleep(2000);
}
async function mainEval(expression) {
  const [{webSocketDebuggerUrl}] = await (await fetch('http://127.0.0.1:9340/json/list')).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, {once: true}));
  const reply = new Promise(r => ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id === 1) r(m); }));
  ws.send(JSON.stringify({id: 1, method: 'Runtime.evaluate', params: {expression, awaitPromise: true, returnByValue: true}}));
  const m = await reply; ws.close(); return m.result?.result?.value;
}
// The folder dialog of the test app answers with this folder (and counts how often it was opened).
const answerDialog = folder => mainEval(`(() => { const b = process._linkedBinding('electron_browser_dialog'); globalThis.__asked ??= 0;
  b.showOpenDialog = async () => { globalThis.__asked++; return {canceled: false, filePaths: [${JSON.stringify(folder)}]}; }; return 'ok'; })()`);
async function connect() {
  const list = await (await fetch('http://127.0.0.1:9335/json/list')).json();
  const page = list.find(item => item.type === 'page' && item.url.startsWith('snc-client://'));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, {once: true}));
  let id = 0; const w = new Map();
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && w.has(m.id)) { w.get(m.id)(m); w.delete(m.id); } });
  const send = (method, params = {}) => new Promise(r => { const n = ++id; w.set(n, r); ws.send(JSON.stringify({id: n, method, params})); });
  const ev = async expr => { const r = await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true}); if (r.result?.exceptionDetails) throw new Error((r.result.exceptionDetails.exception?.description ?? '').slice(0, 300)); return r.result?.result?.value; };
  const until = async (expr, what, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expr).catch(() => false)) return; await sleep(100); } throw new Error('시간 초과: ' + what); };
  const api = (url, body) => ev(`fetch(${JSON.stringify(url)}, ${body === undefined ? '{}' : `{method:'POST', headers:{'Content-Type':'application/json'}, body:${JSON.stringify(JSON.stringify(body))}}`}).then(async r => ({status: r.status, body: await r.json().catch(() => null)}))`);
  await send('Page.enable');
  return {ws, send, ev, until, api, close: () => ws.close()};
}

// ── Helpers on the command prompt ──
const consoleText = c => c.ev(`document.querySelector('#snc-console')?.innerText ?? ''`);
const folderShown = c => c.ev(`document.querySelector('.console-folder-name')?.textContent ?? ''`);
const marks = async c => (await consoleText(c)).match(/Codex (?:새 대화|대화 이어서)/g) ?? [];
async function toConsole(c) { await c.ev(`location.hash = '#console'`); await c.until(`!!document.querySelector('[aria-label="새 세션"]')`, '명령 프롬프트'); await sleep(800); }
async function newSession(c) { await c.ev(`document.querySelector('[aria-label="새 세션"]').click()`); await sleep(500); }
async function chooseFolder(c, folder) {
  await answerDialog(folder);
  await c.ev(`document.querySelector('.console-folder-control').click()`);
  await c.until(`document.querySelector('.console-folder-name')?.textContent === ${JSON.stringify(path.basename(folder))}`, '폴더 표시');
}
async function say(c, text, {timeout = 90000} = {}) {
  const before = (await marks(c)).length;
  await c.ev(`(() => { const p = document.querySelector('#snc-console textarea'); p.value = ${JSON.stringify(text)}; p.dispatchEvent(new Event('input', {bubbles: true})); })()`);
  await c.ev(`document.querySelector('#snc-console .console-send:not([hidden])').click()`);
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const all = await consoleText(c), now = await marks(c);
    if (now.length > before) {
      // Until the work has ended (a real model's work can take minutes).
      await c.until(`!!document.querySelector('#snc-console .console-send:not([hidden])')`, '보내기 가능', Math.max(30000, timeout)).catch(() => {});
      const after = (await consoleText(c));
      const m = new RegExp('#(\\d+): ' + text.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).exec(after);
      return {n: m ? Number(m[1]) : null, mark: now.at(-1), text: after, failed: /Codex 작업이 실패했습니다/u.test(after.slice(after.lastIndexOf(text)))};
    }
    await sleep(150);
  }
  return {failed: true, text: '시간 초과'};
}
async function openSession(c, title) {
  await c.until(`[...document.querySelectorAll('.console-session')].some(e => e.innerText.includes(${JSON.stringify(title)}))`, '세션 ' + title);
  await c.ev(`[...document.querySelectorAll('.console-session')].find(e => e.innerText.includes(${JSON.stringify(title)})).click()`);
  await sleep(1200);
}
// How long the loading cover hides the command prompt (or the window) while fn runs.
// Only what the reader sees counts: the cover appears 150 ms after it is put up (style.css: page-loading-in .15s), so
// the moment a screen change blocks input while it is drawn (a frame or two) is not a loading screen.
async function covered(c, fn) {
  await c.ev(`window.__covered = 0; window.__coverSince = 0; window.__coverWatch = setInterval(() => {
    const up = document.querySelector('.page-loading:not([hidden]):not(.page-loading-area), [data-loading-scope] .page-loading-area:not([hidden])');
    if (!up) { window.__coverSince = 0; return; }
    window.__coverSince ||= performance.now();
    if (performance.now() - window.__coverSince >= 150) window.__covered += 20; }, 20)`);
  const value = await fn();
  return {value, ms: await c.ev(`(clearInterval(window.__coverWatch), window.__covered)`)};
}

async function scenario(issue, name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({issue, name, ok: true, detail: detail ?? '', ms: Date.now() - started});
    console.log(`  ✔ ${name}${detail ? ' · ' + detail : ''}`);
  } catch (error) {
    results.push({issue, name, ok: false, detail: error.message.slice(0, 300), ms: Date.now() - started});
    console.log(`  ✘ ${name} · ${error.message.slice(0, 300)}`);
  }
}
const expect = (ok, message) => { if (!ok) throw new Error(message); };

// ── Folders the scenarios work in ──
function makeFolders() {
  const big = path.join(work, '큰 폴더 (Git 아님)');
  mkdirSync(path.join(big, 'docs'), {recursive: true});
  for (let i = 0; i < 1500; i++) writeFileSync(path.join(big, 'docs', `page-${i}.md`), `# ${i}\n`);
  const repo = path.join(big, '저장소');
  mkdirSync(repo, {recursive: true});
  execFileSync('git', ['-C', repo, 'init', '-q', '-b', 'main']);
  for (const name of ['폴더 A', '폴더 B', '대화 폴더', '태그 폴더']) { mkdirSync(path.join(work, name), {recursive: true}); writeFileSync(path.join(work, name, 'README.md'), '# ' + name + '\n'); }
  const tags = path.join(work, '태그 폴더');
  for (const name of ['src/app.js', 'src/app/main.js', 'docs/guide.md', 'node_modules/app/index.js']) { mkdirSync(path.dirname(path.join(tags, name)), {recursive: true}); writeFileSync(path.join(tags, name), 'x\n'); }
  return {big, a: path.join(work, '폴더 A'), b: path.join(work, '폴더 B'), talk: path.join(work, '대화 폴더'), tags};
}

// ── Run ──
const started = Date.now();
if (!existsSync(electron)) { console.error('Electron을 찾지 못했습니다: ' + electron + ' (SNC_ELECTRON으로 지정)'); process.exit(2); }
if (!existsSync(connectionFile)) { console.error('앱 연결 정보가 없습니다: ' + connectionFile + ' (SNC_REGRESSION_CONNECTION으로 지정)'); process.exit(2); }
console.log('앱 복사본 준비:', app);
copyApp();
const folders = makeFolders();
const {server: modelServer, url: modelUrl} = await standIn();
let c = await launch();
const profileNow = (await c.api('/api/local-model/profile')).body;
await c.api('/api/local-model/save', {...profileNow, baseUrl: modelUrl, model: 'stand-in', wire_api: 'responses', apiKey: '', clearKey: true, engine: 'codex'});
console.log('가짜 모델:', modelUrl);

console.log('\n[화면]');
await scenario('목록 검색칸에 한글이 거꾸로 입력됨 (12-16)', '검색칸 한글 입력', async () => {
  await c.ev(`location.hash = '#skills'`); await c.until(`!!document.querySelector('#search')`, '검색칸');
  await c.ev(`document.querySelector('#search').focus()`);
  for (const [parts, done] of [[['ㅅ', '스'], '스'], [['ㅋ', '키', '킬'], '킬']]) {
    for (const part of parts) { await c.send('Input.imeSetComposition', {text: part, selectionStart: part.length, selectionEnd: part.length}); await sleep(60); }
    await c.send('Input.insertText', {text: done}); await sleep(120);
  }
  const value = await c.ev(`document.querySelector('#search').value`);
  expect(value === '스킬', `입력값 "${value}"`);
  return `"${value}"`;
});
await scenario('화면·세션 전환마다 로딩 화면이 뜨고 느림 (12-16)', '화면 전환에 로딩 화면 없음', async () => {
  for (const page of ['#projects', '#employees', '#workflows', '#console']) { await c.ev(`location.hash = '${page}'`); await sleep(1200); }
  const {ms} = await covered(c, async () => { for (const page of ['#projects', '#employees', '#workflows', '#console']) { await c.ev(`location.hash = '${page}'`); await sleep(700); } });
  // A loading screen the reader sees (up longer than 150 ms): none on a second visit.
  expect(ms === 0, `보이는 로딩 화면 ${ms}ms`);
  return `두 번째 방문부터 보이는 로딩 화면 ${ms}ms`;
});
await scenario('추론 수준을 영어로, "추론" 없이 (12-16)', '추론 수준 표시', async () => {
  await toConsole(c);
  const labels = await c.ev(`[...document.querySelector('.console-effort-picker').options].map(o => o.textContent).join('/')`);
  expect(labels === 'Default/Low/Medium/High/XHigh/Max/Ultra', labels);
  return labels;
});

console.log('\n[폴더 선택]');
await scenario('폴더 선택이 느리고 화면을 막음 (12-16)', '큰 폴더도 바로 선택, 화면 막지 않음', async () => {
  await toConsole(c); await newSession(c);
  await answerDialog(folders.big);
  const t = Date.now();
  const {ms} = await covered(c, async () => {
    await c.ev(`document.querySelector('.console-folder-control').click()`);
    await c.until(`document.querySelector('.console-folder-name')?.textContent === ${JSON.stringify(path.basename(folders.big))}`, '폴더 표시', 10000);
  });
  const shown = Date.now() - t;
  expect(shown < 1000 && ms === 0, `표시 ${shown}ms, 보이는 로딩 화면 ${ms}ms`);
  return `표시 ${shown}ms · 로딩 화면 ${ms}ms (파일 1500개 + 저장소)`;
});
await scenario('폴더를 골랐는데 "폴더를 선택하세요" (12-16)', '고른 폴더로 바로 작업', async () => {
  await newSession(c); await chooseFolder(c, folders.a);
  await mainEval(`(globalThis.__asked = 0, 'ok')`);
  const r = await say(c, '폴더A 세션 첫 질문');
  const asked = await mainEval('globalThis.__asked');
  expect(!r.failed && asked === 0, `실패=${r.failed}, 폴더 창 ${asked}번`);
  return `폴더 창 0번 · ${r.mark}`;
});
await scenario('세션을 바꾸면 이전 세션 폴더가 보임 (12-16)', '세션마다 자기 폴더를 바로 표시', async () => {
  await newSession(c); await chooseFolder(c, folders.b);
  await say(c, '폴더B 세션 첫 질문');
  await openSession(c, '폴더A 세션');
  const a = await folderShown(c);
  await openSession(c, '폴더B 세션');
  const b = await folderShown(c);
  expect(a === '폴더 A' && b === '폴더 B', `A 세션 ${a}, B 세션 ${b}`);
  return `A→${a}, B→${b}`;
});
await scenario('저장소가 여러 개면 Git 쪽이 너무 느림 (12-17)', '저장소 20개 폴더: 보이는 저장소만 읽어 바로 표시, 새로고침에 전부', async () => {
  const many = path.join(work, '저장소 여러 개');
  for (let i = 1; i <= 20; i++) {
    const repo = path.join(many, i % 2 ? 'apps' : 'libs', `repo${String(i).padStart(2, '0')}`);
    mkdirSync(path.join(repo, 'src'), {recursive: true});
    for (let f = 0; f < 100; f++) writeFileSync(path.join(repo, 'src', `f${f}.js`), `export const v = ${f};\n`);
    const git = (...a) => execFileSync('git', ['-C', repo, ...a], {stdio: 'pipe'});
    git('init', '-q', '-b', 'main'); git('add', '-A');
    git('-c', 'user.name=R', '-c', 'user.email=r@example.test', '-c', 'commit.gpgSign=false', 'commit', '-qm', 'init');
  }
  const shown = `(document.querySelector('.console-file-changes-status .console-change-path')?.textContent ?? '')`;
  const repoSwitch = name => `[...document.querySelectorAll('.console-change-repo')].find(b => b.querySelector('.console-change-repo-name').textContent === ${JSON.stringify(name)})`;
  await newSession(c); await answerDialog(many);
  let t = Date.now();
  await c.ev(`document.querySelector('.console-folder-control').click()`);
  await c.until(`document.querySelectorAll('.console-change-repo').length >= 20 && ${shown}.length > 0`, 'Git 패널', 15000);
  const first = Date.now() - t;
  // Only the repository shown is read at load (the first): the other switches have no branch until chosen.
  const read = await c.ev(`document.querySelectorAll('.console-change-repo-branch').length`);
  expect(read === 1, `처음에 읽은 저장소 ${read}개`);
  // A change in a repository not shown, then another repository chosen: its files at once.
  writeFileSync(path.join(many, 'apps', 'repo03', 'src', 'f1.js'), 'changed\n');
  t = Date.now();
  await c.ev(`${repoSwitch('libs/repo10')}.click()`);
  await c.until(`${shown}.endsWith('repo10') && !!${repoSwitch('libs/repo10')}?.querySelector('.console-change-repo-branch')`, '저장소 전환', 10000);
  const switched = Date.now() - t;
  // 새로고침 reads every repository: the change in apps/repo03 is counted. @ in the prompt is answered meanwhile (it
  // used to wait for every repository's git status).
  t = Date.now();
  await c.ev(`document.querySelector('.console-change-refresh').click()`);
  const found = await c.api('/api/local-changes/find-paths', {id: null, query: 'f1'});
  const answered = Date.now() - t;
  await c.until(`${repoSwitch('apps/repo03')}?.querySelector('.console-change-repo-count')?.textContent === '1'`, '새로고침 뒤 다른 저장소의 변경 수', 10000);
  expect(found.status === 200 && found.body?.paths?.length, '@ 검색 실패');
  expect(first < 5000 && switched < 3000 && answered < 2000, `처음 ${first}ms, 전환 ${switched}ms, @ ${answered}ms`);
  return `처음 ${first}ms · 저장소 전환 ${switched}ms · 새로고침 중 @ ${answered}ms`;
});

console.log('\n[대화 이어짐]');
let n = 0;
await scenario('대화가 끊김 (12-16)', '연속 요청이 같은 대화로', async () => {
  await newSession(c); await chooseFolder(c, folders.talk);
  const one = await say(c, '대화확인 하나');
  const two = await say(c, '대화확인 둘');
  expect(one.n === 1 && two.n === 2 && /이어서/u.test(two.mark), `#${one.n}, #${two.n} ${two.mark}`);
  n = 2;
  return `#1 → #2 · ${two.mark}`;
});
await scenario('대화가 끊김 (12-16)', '세션 전환·새로고침 뒤에도 이어짐', async () => {
  await openSession(c, '폴더A 세션');
  await openSession(c, '대화확인 하나');
  const r = await say(c, '대화확인 셋'); n++;
  await c.send('Page.reload', {}); await sleep(4000); await toConsole(c);
  await openSession(c, '대화확인 하나');
  const s = await say(c, '대화확인 넷'); n++;
  expect(r.n === 3 && s.n === 4, `#${r.n}, #${s.n}`);
  return `#3, #4 · ${s.mark}`;
});
await scenario('작업 중 보낸 지시가 사라짐', '작업 중 보낸 지시는 대기열 → 같은 대화', async () => {
  const before = (await marks(c)).length;
  await c.ev(`(() => { const p = document.querySelector('#snc-console textarea'); p.value = '느리게 다섯'; p.dispatchEvent(new Event('input', {bubbles: true})); })()`);
  await c.ev(`document.querySelector('#snc-console .console-send:not([hidden])').click()`);
  await sleep(1500);
  await c.ev(`(() => { const p = document.querySelector('#snc-console textarea'); p.value = '작업중 여섯'; p.dispatchEvent(new Event('input', {bubbles: true})); p.form.requestSubmit(); })()`);
  await c.until(`/#\\d+: 작업중 여섯/.test(document.querySelector('#snc-console').innerText)`, '대기열 답', 60000);
  const all = await consoleText(c);
  const five = Number(/#(\d+): 느리게 다섯/.exec(all)?.[1]), six = Number(/#(\d+): 작업중 여섯/.exec(all)?.[1]);
  expect(five === 5 && six === 6 && (await marks(c)).length >= before + 2, `#${five}, #${six}`);
  return `#5, #6`;
});
await scenario('모델 서버 429 한 번에 작업 실패 (12-16)', '429·500·끊김 뒤에도 이어짐', async () => {
  await c.until(`!!document.querySelector('#snc-console .console-send:not([hidden])')`, '보내기 가능', 30000);
  const got = [];
  for (const text of ['429 일곱', '오류500 여덟', '끊김 아홉']) { const r = await say(c, text); got.push(r.n); expect(!r.failed, text + ' 실패: ' + r.text.slice(-200)); }
  expect(got.join() === '7,8,9', got.join());
  return '#7, #8, #9';
});
await scenario('작업 시간 한도로 멈춤 (12-16)', '파일 작업도 이어짐', async () => {
  const r = await say(c, '파일 만들어 열');
  expect(!r.failed && r.n === 10, `#${r.n}`);
  return `#10 · note 파일 생성`;
});

console.log('\n[업무 판별]');
await scenario('지시했을 때 엉뚱한 업무로 들어감 (12-16)', '명령 프롬프트: 테스트 요청은 테스트 업무로', async () => {
  await toConsole(c); await newSession(c); await chooseFolder(c, folders.a);
  const r = await say(c, '로그인 E2E 테스트 해줘');
  expect(/업무 · 테스트 업무 \(자동 선택\)/u.test(r.text), '판별 줄이 없음: ' + r.text.slice(-300));
  const plain = await say(c, '안녕 한 줄로 답해');
  const tail = plain.text.slice(plain.text.lastIndexOf('안녕 한 줄로 답해'));
  expect(!/업무 · /u.test(tail), '잡담에 업무가 붙음');
  return '테스트 업무(자동) · 잡담은 업무 없음';
});
await scenario('지시했을 때 엉뚱한 업무로 들어감 (12-16)', '업무 화면에서 안 골랐으면 요청으로 판별(첫 업무 아님)', async () => {
  await c.ev(`location.hash = '#workflows'`); await c.until(`!!document.querySelector('#snc-console textarea')`, '업무 화면');
  await sleep(800);
  await newSession(c);
  const tag = await c.ev(`document.querySelector('.console-reference-chip, .console-chip')?.innerText ?? document.querySelector('#snc-console form')?.innerText ?? ''`);
  await chooseFolder(c, folders.a);
  const r = await say(c, '단위 테스트 돌려줘');
  expect(/업무 · 테스트 업무 \(자동 선택\)/u.test(r.text) && !/업무 · 개발 업무/u.test(r.text.slice(r.text.lastIndexOf('단위 테스트 돌려줘'))), '판별 결과: ' + r.text.slice(-300));
  return '테스트 업무(자동) · 입력창 표시 "' + (tag.match(/업무 · [^\n]*/u)?.[0] ?? tag.slice(0, 30)) + '"';
});
await scenario('지시했을 때 엉뚱한 업무로 들어감 (12-16)', '업무 화면에서 고른 업무는 그대로', async () => {
  await c.ev(`document.querySelector('[data-flow="snc-analysis"]')?.click()`);
  await c.until(`/분석 업무/.test(document.querySelector('#snc-console form')?.innerText ?? '')`, '분석 업무 선택', 10000);
  await newSession(c); await chooseFolder(c, folders.a);
  const r = await say(c, '테스트 해줘 분석쪽');
  const tail = r.text.slice(r.text.lastIndexOf('테스트 해줘 분석쪽'));
  expect(/업무 · 분석 업무/u.test(tail) && !/자동 선택/u.test(tail), '고른 업무가 아님: ' + tail.slice(0, 200));
  return '분석 업무(고른 그대로)';
});

console.log('\n[학습]');
await scenario('학습 기능 (12-16)', '업무 화면에서 학습 → 다음 세션에 재사용', async () => {
  await c.ev(`location.hash = '#workflows'`); await c.until(`!!document.querySelector('.lessons-panel:not([hidden])')`, '학습 패널');
  await newSession(c); await chooseFolder(c, folders.a);
  await say(c, '규칙 학습해');
  await c.until(`/테스트는 npm test로 돌린다/.test(document.querySelector('.lessons-panel').innerText)`, '패널에 학습', 10000);
  await newSession(c); await chooseFolder(c, folders.a);
  const r = await say(c, '규칙 확인');
  expect(/\[학습 받음\]/u.test(r.text) && /학습 1개 적용/u.test(r.text), '다음 세션에 학습이 전달되지 않음');
  return '패널 표시 · 새 세션에서 "학습 1개 적용"';
});
await scenario('학습 기능 (12-16)', '직원·프로젝트 화면 학습 추가·삭제, 섞이지 않음', async () => {
  for (const [page, kind] of [['#employees', '직원'], ['#projects', '프로젝트']]) {
    await c.ev(`location.hash = '${page}'`);
    await c.until(`document.querySelector('.lessons-panel:not([hidden]) .lessons-intro')?.textContent.includes('${kind}')`, kind + ' 패널');
    expect(!/테스트는 npm test로 돌린다/u.test(await c.ev(`document.querySelector('.lessons-panel').innerText`)), kind + ' 패널에 업무 학습이 섞임');
    const before = Number(await c.ev(`document.querySelector('.lessons-count').textContent`) || 0);
    await c.ev(`document.querySelector('.lessons-add').click()`);
    await c.ev(`document.querySelector('.lessons-form textarea').value = '${kind} 보고서는 표로 정리한다.'`);
    await c.ev(`document.querySelector('.lessons-form').requestSubmit()`);
    await c.until(`Number(document.querySelector('.lessons-count').textContent || 0) === ${before + 1}`, kind + ' 추가');
    await c.ev(`document.querySelector('.lessons-item .lessons-actions button:last-child').click()`);
    await c.ev(`document.querySelector('.lessons-danger').click()`);
    await c.until(`Number(document.querySelector('.lessons-count').textContent || 0) === ${before}`, kind + ' 삭제');
  }
  return '직원·프로젝트 모두 추가·삭제';
});

console.log('\n[오류 문구·알림]');
await scenario('ENOENT 이벤트 (12-16)', '작업 폴더가 지워져도 ENOENT 없이 안내', async () => {
  await toConsole(c);
  const gone = path.join(work, '지울 폴더');
  mkdirSync(gone, {recursive: true});
  await newSession(c); await chooseFolder(c, gone);
  await say(c, '지울폴더 세션');
  rmSync(gone, {recursive: true, force: true});
  await openSession(c, '폴더A 세션'); await openSession(c, '지울폴더 세션');
  await sleep(1500);
  const text = await c.ev(`document.body.innerText`);
  expect(!/ENOENT|EACCES|spawn /u.test(text), 'ENOENT가 화면에 보임');
  const toasts = await c.ev(`document.querySelectorAll('.app-toast').length`);
  return `ENOENT 없음 · 팝업 ${toasts}개`;
});
await scenario('결과·오류를 상단 팝업으로 (12-16)', '알림 팝업', async () => {
  await c.ev(`(() => { const s = document.querySelector('.console-effort-picker'); s.value = 'low'; s.dispatchEvent(new Event('change')); })()`);
  await c.until(`[...document.querySelectorAll('.app-toast')].some(t => t.innerText.includes('Low'))`, '팝업', 5000);
  await c.ev(`(() => { const s = document.querySelector('.console-effort-picker'); s.value = ''; s.dispatchEvent(new Event('change')); })()`);
  return '추론 수준 변경 팝업';
});
// Git 패널: 선택 폐기 · 전부 폐기, and a Pull that cannot go on (no upstream) told without opening the branch manager.
await scenario('변경점 선택·전부 폐기, Pull 오류에 브랜치 창 안 뜸 (12-17)', '선택 폐기 → 고른 파일만, 전부 폐기 → 추가 파일 삭제, Pull 오류는 알림만', async () => {
  const repo = path.join(work, '폐기 저장소');
  mkdirSync(repo, {recursive: true});
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], {stdio: 'pipe'}).toString();
  for (const name of ['a.txt', 'b.txt']) writeFileSync(path.join(repo, name), '원래\n');
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('-c', 'user.name=R', '-c', 'user.email=r@example.test', '-c', 'commit.gpgSign=false', 'commit', '-qm', 'init');
  // A remote the branch does not track: Pull cannot go on.
  const remote = path.join(work, '폐기 원격.git');
  execFileSync('git', ['init', '-q', '--bare', remote]); git('remote', 'add', 'origin', remote);
  writeFileSync(path.join(repo, 'a.txt'), '바뀜\n'); writeFileSync(path.join(repo, 'b.txt'), '바뀜\n'); writeFileSync(path.join(repo, 'new.txt'), '새 파일\n');
  await toConsole(c); await newSession(c); await chooseFolder(c, repo);
  await c.until(`document.querySelectorAll('#snc-console .console-change-select').length === 3`, '폐기 선택 상자', 15000);
  await c.ev(`[...document.querySelectorAll('#snc-console details')].find(d => d.dataset.name === 'a.txt').querySelector('.console-change-select').click()`);
  const press = label => c.ev(`[...document.querySelectorAll('#snc-console .console-discard-bar button')].find(b => b.textContent.startsWith(${JSON.stringify(label)})).click()`);
  await press('선택 폐기'); await press('1개 폐기 확인');
  await c.until(`document.querySelectorAll('#snc-console .console-change-select').length === 2`, '선택 폐기 반영', 10000);
  expect(readFileSync(path.join(repo, 'a.txt'), 'utf8') === '원래\n' && readFileSync(path.join(repo, 'b.txt'), 'utf8') === '바뀜\n', '선택 폐기가 고른 파일만이 아님');
  await press('전부 폐기'); await press('2개 폐기 확인');
  await c.until(`!document.querySelectorAll('#snc-console .console-change-select').length`, '전부 폐기 반영', 10000);
  expect(readFileSync(path.join(repo, 'b.txt'), 'utf8') === '원래\n' && !existsSync(path.join(repo, 'new.txt')), '전부 폐기 후 파일이 남음');
  // Pull: told in the notice, the branch manager stays closed.
  await c.until(`!!document.querySelector('#snc-console .console-change-sync:not([hidden])') || true`, 'Pull 버튼', 3000);
  const pulled = await c.ev(`(async () => { const b = [...document.querySelectorAll('#snc-console button')].find(x => x.textContent.startsWith('Pull') && !x.hidden && !x.closest('dialog')); if (!b) return 'no-button'; b.click(); await new Promise(r => setTimeout(r, 2500));
    return (document.querySelector('dialog[open]') ? 'dialog ' : '') + (document.querySelector('#snc-console .console-file-changes-status')?.parentElement?.innerText ?? '') + ' ' + [...document.querySelectorAll('.app-toast')].map(t => t.innerText).join(' '); })()`);
  expect(pulled !== 'no-button', 'Pull 버튼이 없음');
  expect(!/^dialog /u.test(pulled), 'Pull 오류에 브랜치 창이 뜸');
  expect(/연결된 원격 브랜치가 없습니다/u.test(pulled), 'Pull 오류 안내가 없음: ' + pulled.slice(0, 200));
  return '선택 폐기 1개 · 전부 폐기(추가 파일 삭제) · Pull 오류는 브랜치 창 없이 알림';
});
await scenario('Commit 기능·Push 확인·Commit 골라 Push (12-17)', '선택 Commit → Push 할까요? 팝업 → 고른 Commit까지만 Push, Push 버튼도 팝업', async () => {
  const repo = path.join(work, 'Commit 저장소'), remote = path.join(work, 'Commit 원격.git');
  mkdirSync(repo, {recursive: true});
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], {stdio: 'pipe'}).toString();
  for (const name of ['a.txt', 'b.txt']) writeFileSync(path.join(repo, name), '원래\n');
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 'R'); git('config', 'user.email', 'r@example.test'); git('config', 'commit.gpgSign', 'false');
  git('add', '-A'); git('commit', '-qm', 'init'); git('remote', 'add', 'origin', remote); git('push', '-q', '-u', 'origin', 'main');
  writeFileSync(path.join(repo, 'a.txt'), '바뀜\n'); writeFileSync(path.join(repo, 'b.txt'), '바뀜\n');
  await toConsole(c); await newSession(c); await chooseFolder(c, repo);
  await c.until(`document.querySelectorAll('#snc-console .console-change-select').length === 2`, '변경 목록', 15000);
  // 변경 파일 목록 복사 (icon button): path/name.ext, one per line, on the clipboard.
  await c.ev(`document.querySelector('#snc-console .console-copy-paths:not([hidden])').click()`);
  await c.until(`[...document.querySelectorAll('.app-toast')].some(t => t.innerText.includes('변경 파일 2개의 경로를 복사했습니다'))`, '복사 알림', 5000);
  // What was copied, pasted into the prompt (Ctrl+V).
  await c.ev(`(() => { const p = document.querySelector('#snc-console textarea'); p.value = ''; p.focus(); })()`);
  await c.send('Input.dispatchKeyEvent', {type: 'keyDown', modifiers: 2, key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, commands: ['paste']});
  await c.send('Input.dispatchKeyEvent', {type: 'keyUp', modifiers: 2, key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86});
  await sleep(400);
  const copied = await c.ev(`(() => { const p = document.querySelector('#snc-console textarea'); const v = p.value; p.value = ''; p.dispatchEvent(new Event('input', {bubbles: true})); return v; })()`);
  expect(copied === 'a.txt\nb.txt', '복사한 내용: ' + JSON.stringify(copied));
  // The search box and the bar below it are apart.
  const space = await c.ev(`(() => { const bar = document.querySelector('#snc-console .console-discard-bar'); const before = [...bar.parentElement.children].slice(0, [...bar.parentElement.children].indexOf(bar)).filter(e => !e.hidden && e.getBoundingClientRect().height > 0).at(-1);
    return Math.round(bar.getBoundingClientRect().top - before.getBoundingClientRect().bottom); })()`);
  expect(space >= 10, `검색칸과 버튼 간격 ${space}px`);
  // 선택 Commit (a.txt only) → asked to Push → 나중에.
  await c.ev(`[...document.querySelectorAll('#snc-console details')].find(d => d.dataset.name === 'a.txt').querySelector('.console-change-select').click()`);
  const press = label => c.ev(`[...document.querySelectorAll('#snc-console .console-discard-bar button')].find(b => b.textContent.startsWith(${JSON.stringify(label)})).click()`);
  const commit = async text => { await c.ev(`(() => { const t = document.querySelector('#snc-console .console-commit-form textarea'); t.value = ${JSON.stringify(text)}; document.querySelector('#snc-console .console-commit-form').requestSubmit(); })()`); };
  await press('선택 Commit');
  expect(/고른 파일 1개만/u.test(await c.ev(`document.querySelector('#snc-console .console-commit-scope').textContent`)), '선택 Commit 안내가 없음');
  await commit('a만 Commit');
  await c.until(`!!document.querySelector('dialog.console-push-ask[open] .console-push-commit')`, 'Push 확인 팝업', 10000);
  expect(git('show', '--name-only', '--format=', 'HEAD').trim() === 'a.txt' && /M b\.txt/u.test(git('status', '--porcelain')), '선택 Commit이 고른 파일만이 아님');
  await c.ev(`[...document.querySelectorAll('dialog.console-push-ask[open] button')].find(b => b.textContent === '나중에').click()`);
  // 전체 Commit → the popup lists 2 commits; the newest unchecked → only the first goes.
  await c.until(`document.querySelectorAll('#snc-console .console-change-select').length === 1`, '남은 변경', 10000);
  await press('전체 Commit'); await commit('b Commit');
  await c.until(`document.querySelectorAll('dialog.console-push-ask[open] .console-push-commit').length === 2`, 'Commit 2개 목록', 10000);
  // Which commits go and what they changed can be seen in the popup.
  await c.ev(`document.querySelector('dialog.console-push-ask[open] .console-push-files-toggle').click()`);
  await c.until(`/b\\.txt/.test(document.querySelector('dialog.console-push-ask[open] .console-push-files')?.innerText ?? '')`, 'Commit의 바뀐 파일', 10000);
  const shown = await c.ev(`[...document.querySelectorAll('dialog.console-push-ask[open] .console-push-commit label span')].map(e => e.textContent)`);
  expect(shown.join('|') === 'b Commit|a만 Commit', 'Push 목록: ' + shown.join('|'));
  await c.ev(`(() => { const box = document.querySelector('dialog.console-push-ask[open] .console-push-commit input'); box.checked = false; box.dispatchEvent(new Event('change')); })()`);
  const label = await c.ev(`[...document.querySelectorAll('dialog.console-push-ask[open] button')].find(b => b.textContent.startsWith('Commit')).textContent`);
  expect(label === 'Commit 1개 Push', '버튼 ' + label);
  await c.ev(`[...document.querySelectorAll('dialog.console-push-ask[open] button')].find(b => b.textContent.startsWith('Commit')).click()`);
  const first = git('rev-parse', 'HEAD~1').trim();
  for (let i = 0; i < 50 && execFileSync('git', ['-C', remote, 'rev-parse', 'main']).toString().trim() !== first; i++) await sleep(200);
  expect(execFileSync('git', ['-C', remote, 'rev-parse', 'main']).toString().trim() === first, '고른 Commit까지만 Push되지 않음');
  // The Push button asks too, with the one left.
  await sleep(800);
  await c.ev(`document.querySelector('#snc-console .console-change-sync[data-kind=push]').click()`);
  await c.until(`document.querySelectorAll('dialog.console-push-ask[open] .console-push-commit').length === 1`, 'Push 버튼 팝업', 10000);
  await c.ev(`[...document.querySelectorAll('dialog.console-push-ask[open] button')].find(b => b.textContent.startsWith('Commit')).click()`);
  const head = git('rev-parse', 'HEAD').trim();
  for (let i = 0; i < 50 && execFileSync('git', ['-C', remote, 'rev-parse', 'main']).toString().trim() !== head; i++) await sleep(200);
  expect(execFileSync('git', ['-C', remote, 'rev-parse', 'main']).toString().trim() === head, 'Push 버튼으로 나머지가 Push되지 않음');
  return `간격 ${space}px · 선택 Commit → 팝업 · 2개 중 1개만 Push · Push 버튼 팝업으로 나머지`;
});
// 테마: every screen in dark and light themes — nothing left bright in a dark theme, no text harder to read than in
// the app's own look (SNC 라이트), the 3D map's background following the theme, and back to the app's colors after.
await scenario('테마가 MCP & API·지식 지도에 안 맞음 (12-17)', '모든 화면 × 테마: 밝게 남은 영역·안 읽히는 글자 없음', async () => {
  const {pageAudit, lowText} = await import('./theme-audit.mjs');
  const apply = theme => c.ev(`import('/appearance.mjs').then(async m => { m.applyAppearance({theme: '${theme}', icons: 'material', font: 'default', codeFont: 'default'}); await new Promise(r => setTimeout(r, 120)); return getComputedStyle(document.documentElement).getPropertyValue('--map-bg').trim(); })`);
  const pages = ['overview', 'projects', 'employees', 'workflows', 'console', 'skills', 'knowledge', 'integrations', 'tasks', 'settings'];
  const themes = ['snc-dark', 'dracula', 'material-default', 'slack-dark', 'solarized-dark', 'github-light', 'slack-aubergine', 'slack-hoth', 'solarized-light', 'material-lighter'];
  const problems = [];
  let checked = 0;
  for (const page of pages) {
    await c.ev(`location.hash = '#${page}'`); await sleep(1300);
    await apply('snc-light');
    const own = new Set((await c.ev(pageAudit)).low.map(lowText));
    for (const theme of themes) {
      const mapBg = await apply(theme);
      if (/^#?$/u.test(mapBg)) problems.push(`${page}/${theme}: 지도 배경 없음`);
      const {bright, low} = await c.ev(pageAudit);
      checked++;
      for (const item of bright) problems.push(`${page}/${theme}: 밝게 남음 ${item}`);
      for (const item of low.filter(entry => !own.has(lowText(entry)))) problems.push(`${page}/${theme}: 안 읽힘 ${item}`);
    }
  }
  await c.ev(`import('/appearance.mjs').then(m => m.applyAppearance(m.defaults))`);
  const back = await c.ev(`getComputedStyle(document.documentElement).getPropertyValue('--theme-accent').trim()`);
  expect(back === '#235fc1', 'SNC 라이트로 돌아오지 않음: ' + back);
  expect(!problems.length, problems.slice(0, 8).join(' / '));
  return `${pages.length}개 화면 × ${themes.length}개 테마 = ${checked}가지 문제 없음`;
});
// 창 제목 줄 (Windows·Linux: 앱이 그림): 테마의 메뉴 색, 읽히는 글자, 화면은 그 아래부터, 창 단추 색은 앱에 저장.
const titleBar = () => c.ev(`(() => { const bar = document.querySelector('#snc-title-bar'), side = document.querySelector('.sidebar');
  if (!bar) return null;
  const rgb = v => v.match(/[\\d.]+/g).slice(0, 3).map(Number), lum = ([r, g, b]) => [r, g, b].map(x => (x /= 255) <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4).reduce((s, x, i) => s + x * [.2126, .7152, .0722][i], 0);
  const bg = getComputedStyle(bar).backgroundColor, ink = getComputedStyle(bar).color, [a, b] = [lum(rgb(bg)), lum(rgb(ink))].sort((x, y) => y - x);
  const top = document.elementFromPoint(innerWidth / 2, 10);
  return {bg, side: getComputedStyle(side).backgroundColor, contrast: (a + .05) / (b + .05), height: bar.getBoundingClientRect().height,
    covers: bar.contains(top), sideTop: side.getBoundingClientRect().top, shellTop: document.querySelector('.shell').getBoundingClientRect().top,
    menus: [...bar.querySelectorAll('button')].map(x => x.textContent).join(','), drag: getComputedStyle(bar).webkitAppRegion ?? getComputedStyle(bar).getPropertyValue('-webkit-app-region'),
    sent: getComputedStyle(document.documentElement).getPropertyValue('--title-bar-bg').trim()}; })()`);
const savedTitleBar = () => { try { return JSON.parse(readFileSync(path.join(profile, 'title-bar.json'), 'utf8')); } catch { return null; } };
const hexOfRgb = value => '#' + value.match(/\d+/g).slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join('');
await scenario('Windows 창 상단 색이 테마를 안 따름 (12-18)', '창 제목 줄: 테마의 메뉴 색·읽히는 글자, 화면은 그 아래부터, 창 단추 색 저장', async () => {
  await c.ev(`location.hash = '#overview'`); await sleep(800);
  const seen = [];
  for (const theme of ['slack-aubergine', 'dracula', 'github-light', 'snc-dark']) {
    await c.ev(`import('/appearance.mjs').then(m => m.applyAppearance({...m.defaults, theme: '${theme}'}))`); await sleep(250);
    const bar = await titleBar();
    expect(bar, '제목 줄 없음');
    expect(bar.bg === bar.side, `${theme}: 제목 줄 ${bar.bg}, 메뉴 ${bar.side}`);
    expect(bar.contrast >= 4.5, `${theme}: 글자 대비 ${bar.contrast.toFixed(2)}`);
    expect(bar.height === 34 && bar.covers && bar.sideTop === 34 && bar.shellTop >= 34, `${theme}: 높이 ${bar.height}, 메뉴 위치 ${bar.sideTop}, 본문 위치 ${bar.shellTop}`);
    expect(bar.menus === 'SNC,편집' && bar.drag === 'drag', `${theme}: 메뉴 ${bar.menus}, 끌기 ${bar.drag}`);
    // The window's own buttons (최소화·최대화·닫기) get the same color, kept for the next start.
    const want = hexOfRgb(bar.bg); let saved = null;
    for (let i = 0; i < 20 && saved?.color !== want; i++) { await sleep(100); saved = savedTitleBar(); }
    expect(saved?.color === want, `${theme}: 저장된 창 색 ${saved?.color}, 화면 ${want}`);
    // A picture of the top of the window for each theme, beside the report (the window buttons are drawn by the system, not in it).
    const shot = await c.send('Page.captureScreenshot', {format: 'png', clip: {x: 0, y: 0, width: 900, height: 120, scale: 1}});
    if (shot.result?.data) writeFileSync(path.join(root, `title-bar-${theme}.png`), Buffer.from(shot.result.data, 'base64'));
    seen.push(`${theme} ${want}`);
  }
  const wrong = await c.api('/window/menu', {menu: 'none'});
  expect(wrong.status === 404, '없는 메뉴 ' + wrong.status);
  const bad = await c.api('/window/title-bar', {color: 'red;}', ink: '#ffffff'});
  expect(bad.status === 400, '잘못된 색 ' + bad.status);
  await c.ev(`import('/appearance.mjs').then(m => m.applyAppearance(m.defaults))`);
  return seen.join(' · ');
});
// 명령 프롬프트에서만 업무·직원·프로젝트를 고르고, 스킬은 @로도 고른다.
const typeAt = (text) => c.ev(`(() => { const p = document.querySelector('#snc-console textarea'); p.focus(); p.value = ${JSON.stringify(text)}; p.setSelectionRange(p.value.length, p.value.length); p.dispatchEvent(new Event('input', {bubbles: true})); })()`);
const pickOption = (match) => c.ev(`(() => { const p = document.querySelector('#snc-console textarea'); const i = [...document.querySelectorAll('#snc-console-integration-options [role=option]')].findIndex(o => ${match});
  if (i < 0) return false; for (let k = 0; k < i; k++) p.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}));
  p.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); return true; })()`);
await scenario('업무·직원·프로젝트·스킬 선택 (12-17)', '명령 프롬프트에서 @·+ 메뉴로 업무·직원·스킬을 고르면 그대로 진행', async () => {
  await toConsole(c); await newSession(c); await chooseFolder(c, folders.a);
  // @분석 → 분석 업무; the request (a test request the rules would send to 테스트 업무) goes with the one picked.
  await typeAt('@분석');
  await c.until(`[...document.querySelectorAll('.console-pick-option')].some(o => o.innerText.includes('분석 업무'))`, '@ 업무 목록', 5000);
  expect(await pickOption(`o.classList.contains('console-pick-option') && o.innerText.includes('분석 업무')`), '분석 업무 항목 없음');
  await c.until(`/업무 · 분석 업무/.test(document.querySelector('.console-compose-box .console-attachments')?.innerText ?? '')`, '업무 태그', 3000);
  expect(await c.ev(`document.querySelector('#snc-console textarea').value`) === '', '@분석 글자가 남음');
  // A skill from @ as well.
  await typeAt('@');
  await c.until(`[...document.querySelectorAll('.console-pick-option')].some(o => /스킬/.test(o.innerText))`, '@ 스킬 목록', 5000);
  const skillName = await c.ev(`[...document.querySelectorAll('.console-pick-option')].find(o => /스킬/.test(o.innerText)).innerText.split('\\n')[0].trim()`);
  expect(await pickOption(`o.classList.contains('console-pick-option') && /스킬/.test(o.innerText)`), '스킬 항목 없음');
  await c.until(`[...document.querySelectorAll('.console-compose-box .console-attachment[data-kind=skill]')].length === 1`, '스킬 태그', 3000);
  const r = await say(c, '선택확인 로그인 E2E 테스트 해줘');
  const tail = r.text.slice(r.text.lastIndexOf('선택확인 로그인 E2E 테스트 해줘'));
  expect(/업무 · 분석 업무/u.test(tail) && !/자동 선택/u.test(tail), '고른 업무로 진행하지 않음: ' + tail.slice(0, 300));
  // + 메뉴 › 업무·직원·프로젝트 선택: a 직원 in a new session.
  await newSession(c);
  await c.ev(`(() => { const menu = document.querySelector('#snc-console .console-context-menu'); menu.open = true; menu.querySelector('summary').click(); menu.open = true;
    [...menu.querySelectorAll('.console-context-choice')].find(b => b.textContent.includes('업무·직원·프로젝트')).click(); })()`);
  await c.until(`document.querySelector('dialog.console-picker[open] .console-target-choice')`, '대상 선택 창', 5000);
  const employee = await c.ev(`(() => { const groups = [...document.querySelectorAll('dialog.console-picker[open] .console-picker-group')]; const head = groups.find(g => g.textContent === '직원');
    const row = head.nextElementSibling; const name = row.querySelector('strong').textContent; row.click(); return name; })()`);
  await c.until(`(document.querySelector('.console-compose-box .console-attachments')?.innerText ?? '').includes(${JSON.stringify('직원 · ' + employee)})`, '직원 태그', 3000);
  // On a 업무 page the + menu has no 업무·직원·프로젝트 choice and @ lists none of them.
  await c.ev(`location.hash = '#workflows'`); await sleep(1500);
  await c.ev(`(() => { const menu = document.querySelector('#snc-console .console-context-menu'); menu?.querySelector('summary')?.click(); })()`);
  const hidden = await c.ev(`[...document.querySelectorAll('#snc-console .console-context-choice')].find(b => b.textContent.includes('업무·직원·프로젝트'))?.hidden`);
  expect(hidden === true, '업무 화면에서도 대상 선택이 보임');
  return `@분석 → 분석 업무로 진행 · @스킬 ${skillName} · + 메뉴 직원 ${employee} · 업무 화면에는 없음`;
});
await scenario('파일·폴더 선택 태그 (12-17)', '@와 + 메뉴로 파일·폴더 태그 → Codex에 경로로', async () => {
  await newSession(c); await chooseFolder(c, folders.tags);
  // @app: the work folder's src/app.js (node_modules left out); Enter makes it a tag and takes @app out of the text.
  await c.ev(`(() => { const p = document.querySelector('#snc-console textarea'); p.focus(); p.value = '@app'; p.setSelectionRange(4, 4); p.dispatchEvent(new Event('input', {bubbles: true})); })()`);
  await c.until(`[...document.querySelectorAll('.console-path-option')].some(o => o.innerText.includes('src/app.js'))`, '@ 파일 목록', 5000);
  const listed = await c.ev(`[...document.querySelectorAll('.console-path-option')].map(o => o.innerText.split('\\n')[0])`);
  expect(!listed.some(item => item.includes('node_modules')), 'node_modules가 목록에 보임: ' + listed.join(', '));
  await c.ev(`(() => { const p = document.querySelector('#snc-console textarea'); const i = [...document.querySelectorAll('#snc-console-integration-options [role=option]')].findIndex(o => o.innerText.includes('src/app.js'));
    for (let k = 0; k < i; k++) p.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}));
    p.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); })()`);
  await c.until(`[...document.querySelectorAll('.console-compose-box .console-tag')].some(t => t.innerText.includes('src/app.js'))`, '파일 태그', 3000);
  expect(await c.ev(`document.querySelector('#snc-console textarea').value`) === '', '@app 글자가 남음');
  // + 메뉴 › 폴더 태그: the system dialog (answered by the test) opens in the work folder.
  await answerDialog(path.join(folders.tags, 'docs'));
  await c.ev(`(() => { const menu = document.querySelector('#snc-console .console-context-menu'); menu.open = true;
    [...menu.querySelectorAll('.console-context-choice')].find(b => b.textContent.includes('폴더 태그')).click(); })()`);
  await c.until(`[...document.querySelectorAll('.console-compose-box .console-tag')].some(t => t.innerText.trim() === 'docs')`, '폴더 태그', 5000);
  const sent = await say(c, '태그확인 정리');
  expect(/\[태그 2\]/u.test(sent.text.slice(sent.text.lastIndexOf('태그확인 정리'))), 'Codex가 태그 2개를 받지 못함');
  const shown = await c.ev(`[...document.querySelectorAll('.console-turn .console-tag')].map(t => t.innerText.trim())`);
  expect(shown.includes('src/app.js') && shown.includes('docs'), '대화에 태그가 안 보임: ' + shown.join(', '));
  expect(!(await c.ev(`document.querySelectorAll('.console-compose-box .console-tag').length`)), '보낸 뒤에도 입력창에 태그가 남음');
  return '@app → src/app.js · 폴더 태그 docs · Codex [태그 2]';
});

console.log('\n[긴 세션]');
// A session with 70 answers is written into this copy's records (while the app is stopped) and opened.
c.close();
await stop();
{
  // The records live in the app's profile (kept across updates), not in the app folder.
  const folder = path.join(profile, 'runtime', 'client-records');
  for (const account of existsSync(folder) ? readdirSync(folder) : []) {
    const file = path.join(folder, account, 'records.json');
    if (!existsSync(file)) continue;
    const state = JSON.parse(readFileSync(file, 'utf8'));
    const id = crypto.randomUUID(), now = Date.now();
    state.console.sessions.push({id, title: '긴 대화 세션', target: 'null', archived: 0, favorite: 0, updated: now});
    // Many sessions (the list is read 30 at a time): 75 with no target, 40 for 분석 업무; newer numbers are newer.
    for (let n = 0; n < 75; n++) state.console.sessions.push({id: crypto.randomUUID(), title: `목록 세션 ${String(n).padStart(2, '0')}`, target: 'null', archived: 0, favorite: 0, updated: now - 600000 + n * 1000});
    for (let n = 0; n < 40; n++) state.console.sessions.push({id: crypto.randomUUID(), title: `분석 세션 ${String(n).padStart(2, '0')}`,
      target: JSON.stringify({type: 'business', id: 'snc-analysis'}), archived: 0, favorite: 0, updated: now - 900000 + n * 1000});
    const answer = n => `## 답변 ${n}\n\n` + Array.from({length: 12}, (_, k) => `긴 대화 ${n}번째 답의 ${k}번째 문단입니다. 결제 취소 흐름과 검증 단계를 설명합니다.`).join('\n\n');
    for (let n = 0; n < 70; n++) state.console.turns.push({id: crypto.randomUUID(), session: id, request: `긴대화 요청 ${n}번`, attachments: '[]', skills: '[]', source_files: '[]',
      context_evidence: '{}', route: 'null', usage: '{}', provider: 'model', status: 'COMPLETED', output: answer(n), error: null, started: now - (70 - n) * 60000, expires: now + 3600000});
    writeFileSync(file, JSON.stringify(state));
  }
}
c = await launch();
await scenario('긴 대화의 세션을 열 때 전체를 읽어 느림 (12-17)', '긴 세션은 최근 20개만 열고, 위로 올리면 이전 대화를 이어 읽음', async () => {
  await toConsole(c);
  const turns = `[...document.querySelectorAll('#snc-console .console-turn .console-user-text')].map(e => e.textContent)`;
  await c.until(`[...document.querySelectorAll('.console-session')].some(e => e.innerText.includes('긴 대화 세션'))`, '긴 대화 세션');
  const opened = await c.ev(`(async () => { const t0 = performance.now();
    [...document.querySelectorAll('.console-session')].find(e => e.innerText.includes('긴 대화 세션')).click();
    while (!${turns}.includes('긴대화 요청 69번')) await new Promise(r => setTimeout(r, 5));
    return Math.round(performance.now() - t0); })()`);
  await sleep(800);
  const first = await c.ev(turns);
  expect(first.length === 20 && first[0] === '긴대화 요청 50번' && first.at(-1) === '긴대화 요청 69번', `처음에 ${first.length}개 · ${first[0]} … ${first.at(-1)}`);
  expect(await c.ev(`/이전 대화 더 보기 · 50개/u.test(document.querySelector('#snc-console .console-older')?.textContent ?? '')`), '이전 대화 버튼이 없음');
  const below = await c.ev(`(() => { const t = document.querySelector('#snc-console .console-transcript'); return [t.scrollHeight, t.clientHeight, t.scrollTop]; })()`);
  expect(below[0] - below[1] - below[2] < 4, '맨 아래가 아님 · ' + below.join('/'));
  // Scrolled to the top: 20 more above; the turn that was first stays where it was on screen.
  const where = text => `(() => { const e = [...document.querySelectorAll('#snc-console .console-user-text')].find(x => x.textContent === ${JSON.stringify(text)});
    return e.closest('.console-turn').getBoundingClientRect().top; })()`;
  // (where it shows once the conversation is at its very top, before the older ones come)
  const want = await c.ev(`(() => { const t = document.querySelector('#snc-console .console-transcript');
    const offset = ${where('긴대화 요청 50번')} - t.getBoundingClientRect().top + t.scrollTop; t.scrollTop = 0; return offset; })()`);
  await c.until(`${turns}.length === 40`, '이전 20개', 10000);
  await sleep(300);
  const second = await c.ev(turns);
  expect(second[0] === '긴대화 요청 30번' && second[20] === '긴대화 요청 50번', `위로 올린 뒤 ${second[0]} … ${second[20]}`);
  const top = await c.ev(`(() => { const t = document.querySelector('#snc-console .console-transcript'); return t.scrollTop; })()`);
  expect(top > 200, `위로 올린 뒤 화면이 맨 위로 튐 (scrollTop ${top})`);
  const shownAt = await c.ev(`${where('긴대화 요청 50번')} - document.querySelector('#snc-console .console-transcript').getBoundingClientRect().top`);
  expect(Math.abs(shownAt - want) <= 3, `이전 첫 대화가 ${Math.round(want)}px → ${Math.round(shownAt)}px로 움직임`);
  // The rest, to the first answer.
  for (let i = 0; i < 4 && await c.ev(`!!document.querySelector('#snc-console .console-older')`); i++) {
    await c.ev(`document.querySelector('#snc-console .console-older').click()`);
    await sleep(500);
  }
  const all = await c.ev(turns);
  expect(all.length === 70 && all[0] === '긴대화 요청 0번' && new Set(all).size === 70, `끝까지 ${all.length}개 · ${all[0]}`);
  return `열기 ${opened}ms · 처음 20개(50–69번) · 위로 올리면 30–69번(제자리) · 끝까지 70개`;
});
await scenario('세션이 많으면 목록이 느림 (12-17)', '세션 목록: 30개씩 최신순, 아래로 내리면 이어 읽음 (명령 프롬프트·업무 화면)', async () => {
  const titles = `[...document.querySelectorAll('#snc-console .console-session')].map(e => e.textContent.trim())`;
  const count = `document.querySelectorAll('#snc-console .console-session').length`;
  const scrollDown = `(() => { const l = document.querySelector('#snc-console .console-session-list'); l.scrollTop = l.scrollHeight; l.dispatchEvent(new Event('scroll')); })()`;
  async function readAll(label) {
    await c.until(`${count} > 0`, label + ' 목록', 10000); await sleep(600);
    const first = await c.ev(count);
    let seen = first;
    for (let i = 0; i < 12; i++) {
      await c.ev(scrollDown);
      const before = seen;
      await c.until(`${count} > ${before}`, label + ' 다음 페이지', 4000).catch(() => {});
      seen = await c.ev(count);
      if (seen === before) break;
    }
    const all = await c.ev(titles);
    return {first, all};
  }
  // 명령 프롬프트: every session, newest first.
  await toConsole(c);
  const general = await readAll('명령 프롬프트');
  const listed = general.all.filter(t => /^목록 세션 \d\d/u.test(t));
  expect(general.first === 30, `처음에 ${general.first}개`);
  expect(listed.length === 75 && new Set(general.all).size === general.all.length, `목록 세션 ${listed.length}개, 중복 ${general.all.length - new Set(general.all).size}`);
  expect(listed.every((t, i) => i === 0 || t < listed[i - 1]), '최신순이 아님: ' + listed.slice(0, 5).join(', '));
  // 업무 화면 (분석 업무): its sessions only, newest first, 30 at a time too.
  await c.ev(`location.hash = '#workflows'`); await sleep(1500);
  await c.ev(`document.querySelector('[data-flow="snc-analysis"]')?.click()`);
  await c.until(`/분석 업무/.test(document.querySelector('#snc-console form')?.innerText ?? '')`, '분석 업무 선택', 10000);
  const business = await readAll('업무 화면');
  const analysis = business.all.filter(t => /^분석 세션 \d\d/u.test(t));
  expect(business.first === 30 && analysis.length === 40 && !business.all.some(t => /^목록 세션/u.test(t)), `업무 화면 처음 ${business.first}개, 분석 세션 ${analysis.length}개`);
  expect(analysis.every((t, i) => i === 0 || t < analysis[i - 1]), '업무 화면 최신순이 아님');
  return `명령 프롬프트 30개 → ${general.all.length}개(최신순) · 업무 화면 30개 → ${business.all.length}개`;
});

console.log('\n[재시작]');
// What the screens remember, chosen as a person does before the restart: 설정 › 화면 (Dracula, D2Coding, 코드 글꼴
// JetBrains Mono, Material 아이콘), 추론 수준 Low, a 명령 이력 entry.
await c.ev(`location.hash = '#settings'`);
await c.until(`!!document.querySelector('.appearance-settings [data-theme-id="dracula"]')`, '설정 › 화면', 10000);
await c.ev(`(() => { const box = document.querySelector('.appearance-settings');
  box.querySelector('[data-theme-id="dracula"]').click(); box.querySelector('[data-icons="material"]').click();
  for (const [sel, value] of [['[data-font]', 'd2coding'], ['[data-code-font]', 'jetbrains-mono']]) { const s = box.querySelector(sel); s.value = value; s.dispatchEvent(new Event('change')); } })()`);
await toConsole(c);
await c.ev(`(() => { const s = document.querySelector('.console-effort-picker'); s.value = 'low'; s.dispatchEvent(new Event('change')); })()`);
c.close();
// An update that replaces the app folder: what earlier versions kept there (ai-data-bank/runtime) is gone.
const appBank = process.env.SNC_CLIENT_DATA_BANK ? path.resolve(app, process.env.SNC_CLIENT_DATA_BANK) : path.join(app, 'ai-data-bank');
await stop();
rmSync(path.join(appBank, 'runtime'), {recursive: true, force: true});
c = await launch();
await scenario('테마·폰트가 껐다 켜면 저장 안 됨 (12-17)', '재시작 뒤 테마·아이콘·화면/코드 글꼴·추론 수준 유지', async () => {
  const kept = await c.ev(`(() => { const root = document.documentElement, style = getComputedStyle(document.body);
    return {theme: root.dataset.theme, icons: root.dataset.icons, font: root.style.getPropertyValue('--font-ui'), code: root.style.getPropertyValue('--font-code'), body: style.fontFamily}; })()`);
  expect(kept.theme === 'dracula' && kept.icons === 'material', `테마 ${kept.theme}, 아이콘 ${kept.icons}`);
  expect(/D2Coding/u.test(kept.font) && /D2Coding/u.test(kept.body) && /JetBrains Mono/u.test(kept.code), `화면 글꼴 ${kept.font} (본문 ${kept.body}), 코드 글꼴 ${kept.code}`);
  // The fonts are drawn from the app's files (loaded), not only named.
  await c.until(`document.fonts.ready.then(() => [...document.fonts].some(f => f.family.replace(/"/g, '') === 'D2Coding' && f.status === 'loaded'))`, 'D2Coding 글꼴 파일', 10000);
  // The window's title line starts in the saved theme's color too.
  const bar = await titleBar(), saved = savedTitleBar();
  expect(bar && bar.bg === bar.side && saved?.color === hexOfRgb(bar.bg), `재시작 뒤 제목 줄 ${bar?.bg}, 메뉴 ${bar?.side}, 저장 ${saved?.color}`);
  await toConsole(c);
  const effort = await c.ev(`document.querySelector('.console-effort-picker').value`);
  expect(effort === 'low', '추론 수준 ' + effort);
  // Back to the app's own look for what follows.
  await c.ev(`(() => { const s = document.querySelector('.console-effort-picker'); s.value = ''; s.dispatchEvent(new Event('change')); })()`);
  await c.ev(`import('/appearance.mjs').then(m => { m.saveAppearance(m.defaults); m.applyAppearance(m.defaults); })`);
  return 'Dracula · Material 아이콘 · D2Coding(파일로 그림) · JetBrains Mono · Low 유지';
});
await scenario('앱을 껐다 켜면 폴더 선택이 날아감 (12-16)', '재시작 뒤 새 세션·세션 폴더 유지', async () => {
  await toConsole(c);
  const draft = await folderShown(c);
  await openSession(c, '폴더B 세션');
  const b = await folderShown(c);
  expect(b === '폴더 B' && draft && draft !== '폴더 선택', `새 세션 ${draft}, 폴더B 세션 ${b}`);
  return `새 세션 ${draft} · 폴더B 세션 ${b}`;
});
await scenario('대화가 끊김 (12-16)', '재시작 뒤에도 같은 대화', async () => {
  await openSession(c, '대화확인 하나');
  const r = await say(c, '재시작 뒤 열하나');
  expect(r.n === 11 && /이어서/u.test(r.mark), `#${r.n} ${r.mark}`);
  return `#11 · ${r.mark}`;
});
await scenario('파일 업데이트 때 세션이 사라짐 (12-18)', '앱 폴더의 기록 폴더를 지우고 재시작해도 세션 목록·대화 그대로 (기록은 사용자 프로필에)', async () => {
  await toConsole(c);
  for (const title of ['폴더B 세션', '긴 대화 세션']) await c.until(`[...document.querySelectorAll('.console-session')].some(e => e.innerText.includes(${JSON.stringify(title)}))`, '세션 ' + title, 15000);
  // The session open now, opened again afterwards (what follows keeps working in it).
  const before = await c.ev(`(document.querySelector('.console-session.active, .console-session[aria-current="true"]')?.innerText ?? '').split('\\n')[0].trim()`);
  await openSession(c, '긴 대화 세션');
  await c.until(`document.querySelector('#snc-console')?.innerText.includes('긴대화 요청 69번')`, '긴 대화 내용', 15000);
  if (before) await openSession(c, before);
  expect(!existsSync(path.join(appBank, 'runtime', 'client-records')), '기록이 다시 앱 폴더에 생김');
  expect(existsSync(path.join(profile, 'runtime', 'client-records')), '프로필에 기록 없음');
  return '폴더B 세션 · 긴 대화 세션(마지막 대화까지) 유지, 기록은 프로필에만';
});

console.log('\n[Codex]');
await scenario('Codex 파일을 못 찾음·다른 버전 사용 (12-16)', 'Codex를 지워도 앱 전용 Codex를 다시 설치해 씀', async () => {
  const key = `${process.platform}-${process.arch}`;
  rmSync(path.join(app, 'codex', key), {recursive: true, force: true});
  const r = await say(c, 'Codex 다시 설치 확인', {timeout: 180000});
  const runs = (await c.api('/api/work-agent/list', {sessionId: await c.ev(`(document.querySelector('.console-session.active, .console-session[aria-current="true"]') ?? {}).dataset?.sessionId ?? ''`)})).body?.runs ?? [];
  expect(!r.failed && existsSync(path.join(app, 'codex', key, 'VERSION')), '다시 설치되지 않음: ' + r.text.slice(-200));
  return `codex/${key} 다시 설치 · ${r.mark}`;
});

console.log('\n[Git 없는 PC]');
c.close();
c = await launch({env: {PATH: path.join(root, 'no-git-here')}});
await scenario('Git이 없으면 폴더 선택 실패·재시작 때 사라짐 (12-16)', 'Git 없이도 폴더 선택·유지', async () => {
  await toConsole(c); await newSession(c);
  await chooseFolder(c, folders.big);
  const text = await c.ev(`document.body.innerText`);
  expect(!/ENOENT|spawn git/u.test(text), 'ENOENT가 보임');
  c.close();
  c = await launch({env: {PATH: path.join(root, 'no-git-here')}});
  await toConsole(c);
  const shown = await folderShown(c);
  expect(shown === path.basename(folders.big), `재시작 뒤 ${shown}`);
  return `재시작 뒤 ${shown}`;
});

if (args.has('--real')) {
  console.log('\n[실제 AI API]');
  c.close();
  const providers = path.join(realProfile, 'model-provider');
  if (existsSync(providers)) cpSync(providers, path.join(profile, 'model-provider'), {recursive: true});
  c = await launch();
  await scenario('실제 내부 모델로 대화가 이어짐', '실제 모델: 기억·파일·이어짐', async () => {
    await toConsole(c); await newSession(c); await chooseFolder(c, folders.talk);
    const one = await say(c, '실모델 회귀: 내 별명은 파란고래야. "알겠습니다"라고만 답해.', {timeout: 600000});
    const two = await say(c, '내 별명이 뭐였지? 별명만 답해.', {timeout: 600000});
    expect(!one.failed && !two.failed && /파란고래/u.test(two.text.slice(two.text.lastIndexOf('별명만 답해'))) && /이어서/u.test(two.mark), two.text.slice(-200));
    return `${two.mark}`;
  });
  // The model must read what was tagged: codes it cannot guess, a decoy folder beside the tagged one, and a file
  // tag outside the work folder.
  await scenario('파일·폴더 선택 태그 (12-17)', '실제 모델: 태그한 폴더·파일을 읽고 그대로 답함', async () => {
    const base = path.join(work, '실모델 태그');
    const files = {'회의록/1차.txt': '안건: 결제 화면\n확인 코드: QX-4821\n', '회의록/2차.txt': '안건: 정산 대사\n확인 코드: MV-7390\n', '잡음/메모.txt': '확인 코드: DD-0000\n'};
    for (const [name, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(base, name)), {recursive: true}); writeFileSync(path.join(base, name), text); }
    const outside = path.join(work, '바깥 자료', '참고.txt');
    mkdirSync(path.dirname(outside), {recursive: true});
    writeFileSync(outside, '확인 코드: ZR-1156\n');
    await toConsole(c); await newSession(c); await chooseFolder(c, base);
    const tag = async (kind, chosen) => {
      await answerDialog(chosen);
      await c.ev(`(() => { const menu = document.querySelector('#snc-console .console-context-menu'); menu.open = true;
        [...menu.querySelectorAll('.console-context-choice')].find(b => b.textContent.includes(${JSON.stringify(kind)})).click(); })()`);
    };
    await tag('폴더 태그', path.join(base, '회의록'));
    await c.until(`[...document.querySelectorAll('.console-compose-box .console-tag')].some(t => t.innerText.trim() === '회의록')`, '폴더 태그', 5000);
    await tag('파일 태그', outside);
    await c.until(`document.querySelectorAll('.console-compose-box .console-tag').length === 2`, '파일 태그', 5000);
    const sent = await say(c, '태그한 폴더의 파일마다 파일 이름과 확인 코드를 적고, 태그한 파일의 확인 코드도 적어줘. 태그하지 않은 폴더는 보지 마.', {timeout: 600000});
    const answer = sent.text.slice(sent.text.lastIndexOf('태그하지 않은 폴더는 보지 마.'));
    const has = code => answer.includes(code);
    expect(!sent.failed && has('QX-4821') && has('MV-7390') && has('ZR-1156') && !has('DD-0000'), '답: ' + answer.slice(0, 600));
    return 'QX-4821 · MV-7390 (폴더 태그) · ZR-1156 (작업 폴더 밖 파일 태그) · 다른 폴더 코드 없음';
  });
}

await stop();
modelServer.close();
const report = {at: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 1000), results};
writeFileSync(path.join(root, 'report.json'), JSON.stringify(report, null, 1));
const failed = results.filter(r => !r.ok);
console.log(`\n결과: ${results.length - failed.length}/${results.length} 통과 · ${report.seconds}초 · 보고서 ${path.join(root, 'report.json')}`);
for (const r of failed) console.log(`  ✘ ${r.name} — ${r.issue}: ${r.detail}`);
if (!args.has('--keep')) {
  // The report and the pictures stay; the app copy and profile go.
  const kept = readdirSync(root).filter(name => name === 'report.json' || name.endsWith('.png')).map(name => [name, readFileSync(path.join(root, name))]);
  rmSync(root, {recursive: true, force: true}); mkdirSync(root, {recursive: true});
  for (const [name, bytes] of kept) writeFileSync(path.join(root, name), bytes);
}
process.exit(failed.length ? 1 : 0);
