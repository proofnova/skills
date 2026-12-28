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
import {createFakeKnowledgeBlog} from './fake-knowledge-blog.mjs';
import {commonDocuments, createBlogStore, defaultLayout, postBody} from '../knowledge-blog.mjs';
import {taskMarker} from '../task-board.mjs';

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
  // The app's Claude Code too, when it is installed here (it is never kept in the repository).
  const claude = path.join(client, 'claude', key);
  if (existsSync(claude)) linkTree(claude, path.join(app, 'claude', key));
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

const routeQuestions = [];
// What the model got with each 다시 이어서 하기 request (the conversation so far: whether the history went along).
const resumeInputs = [];
// The user's messages the model got with each request, newest last (what a conversation gone back in still holds).
const modelUsers = [];
// ── A stand-in model: "#N: <request>" (N = user messages it got), with markers for failures and tools ──
function standIn() {
  const failed = new Set();
  let count = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', async () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, {'content-type': 'application/json'}); return res.end(JSON.stringify({data: [{id: 'stand-in'}]})); }
      // The routing question (명령 프롬프트, a line the rules could not settle): building a blog is development.
      if (req.url.endsWith('/chat/completions') && body.includes('You route one request')) {
        routeQuestions.push(body);
        const choice = body.includes('블로그 개발') ? {why: '블로그를 새로 만드는 일', type: 'business', id: 'snc-development'} : {why: '맞는 대상 없음', type: null, id: null};
        res.writeHead(200, {'content-type': 'application/json'});
        return res.end(JSON.stringify({choices: [{message: {content: JSON.stringify(choice)}}], usage: {total_tokens: 3}}));
      }
      const json = JSON.parse(body || '{}'), n = ++count;
      // (Claude Code's reminders and its environment message are not the user's words.)
      const text = item => (item.content ?? []).filter(part => !/^<system-reminder>/u.test(part.text ?? '')).map(part => part.text ?? '').join(' ');
      const users = (json.input ?? []).filter(item => item.role === 'user').map(text).filter(t => t.trim() && !/^<environment_context>|^# AGENTS|<user_instructions>|^# Environment/u.test(t.trim()));
      const asked = (users.at(-1) ?? '').replace(/^[\s\S]*\[요청\]\n/u, '');
      const all = JSON.stringify(json.input ?? []);
      const toolDone = (json.input ?? []).at(-1)?.type === 'function_call_output';
      const key = asked + '|' + toolDone;
      if (asked.includes('멈춘 작업을') && !toolDone) resumeInputs.push(all);
      modelUsers.push(users.map(text => text.replace(/^[\s\S]*\[요청\]\n/u, '').trim()));
      if (modelUsers.length > 200) modelUsers.shift();
      // 파일후429: two files are made, then the server refuses (until 다시 이어서 하기 — from where it stopped or a past step).
      const outputs = (json.input ?? []).filter(item => item.type === 'function_call_output').length;
      const twoFiles = all.includes('파일후429') && !asked.includes('멈춘 작업을');
      if (twoFiles && toolDone && outputs >= 2) {
        res.writeHead(429, {'content-type': 'application/json'});
        return res.end(JSON.stringify({error: {code: '1302', message: 'stand-in too many at once'}}));
      }
      // 계속429: the server keeps refusing (the work stops on its limits; 다시 이어서 하기 goes on).
      // (the first 다시 이어서 하기 is refused too: a rebind after a rebind keeps the history)
      if (all.includes('계속429') && (!asked.includes('멈춘 작업을 이어서 해 주세요') || resumeInputs.filter(input => input.includes('계속429')).length === 1)) {
        res.writeHead(429, {'content-type': 'application/json'});
        return res.end(JSON.stringify({error: {code: '1303', message: 'stand-in too many requests'}}));
      }
      for (const [marker, status] of [['오류500', 500], ['바쁨503', 503]]) if (asked.includes(marker) && !failed.has(key + marker)) {
        failed.add(key + marker);
        res.writeHead(status, {'content-type': 'application/json', ...(status === 503 ? {'retry-after': '1'} : {})});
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
      const learn = request.includes('학습해'), file = request.includes('파일') && (!toolDone || twoFiles);
      const knows = all.includes('테스트는 npm test로 돌린다');
      const item = !toolDone && learn ? {type: 'function_call', id: 'f' + n, call_id: 'c' + n, name: 'mcp__snc__save_lesson', arguments: JSON.stringify({text: '테스트는 npm test로 돌린다.'})}
        // Claude Code's own shell, for a command that needs the user's approval in the app.
        : !toolDone && request.includes('승인명령') && (json.tools ?? []).some(tool => tool.name === 'Bash') ? {type: 'function_call', id: 'f' + n, call_id: 'c' + n, name: 'Bash',
          arguments: JSON.stringify({command: 'echo ok > approved.txt', description: 'write a file'})}
        // Claude Code writes files with its Write tool (a full path in its work folder).
        : !toolDone && file && (json.tools ?? []).some(tool => tool.name === 'Write') ? {type: 'function_call', id: 'f' + n, call_id: 'c' + n, name: 'Write',
          arguments: JSON.stringify({file_path: (/Primary working directory: (.+?)\\n/u.exec(all)?.[1] ?? '.') + `/note-${n}.txt`, content: `${n}\n`})}
        : file ? {type: 'function_call', id: 'f' + n, call_id: 'c' + n, name: 'apply_patch', arguments: JSON.stringify({input: `*** Begin Patch\n*** Add File: note-${n}.txt\n+${n}\n*** End Patch\n`})}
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
    env: {...process.env, SNC_CODEX_BIN: '', SNC_WORK_BROWSER_COPY: '0', SNC_DEBUG_RATE_WAITS: 'fast', ...env}});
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

// A screenshot for the report; one that does not come in 20 s is skipped (it must not hold the run).
const capture = (c, params) => Promise.race([c.send('Page.captureScreenshot', params), sleep(20000).then(() => ({}))]);
// ── Helpers on the command prompt ──
const consoleText = c => c.ev(`document.querySelector('#snc-console')?.innerText ?? ''`);
const folderShown = c => c.ev(`document.querySelector('.console-folder-name')?.textContent ?? ''`);
const marks = async c => (await consoleText(c)).match(/(?:Codex|Claude) (?:새 대화|대화 이어서)/g) ?? [];
async function toConsole(c) {
  await c.ev(`location.hash = '#console'`);
  // (Not drawn: what the page shows instead is said, an error of the screen's code most of all.)
  await c.until(`!!document.querySelector('[aria-label="새 세션"]')`, '명령 프롬프트').catch(async error => {
    throw new Error(error.message + ' · 화면: ' + String(await c.ev(`(document.querySelector('main') ?? document.body).innerText.slice(0, 500)`).catch(() => '')).replace(/\s+/gu, ' '));
  });
  await sleep(800);
}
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
      return {n: m ? Number(m[1]) : null, mark: now.at(-1), text: after, failed: /(?:Codex|Claude) 작업이 실패했습니다/u.test(after.slice(after.lastIndexOf(text)))};
    }
    await sleep(150);
  }
  return {failed: true, text: '시간 초과'};
}
// 여기로 되돌아가기 on a request of the conversation: its ↩, the popup, 되돌아가기.
async function goBackTo(c, request, {files = true} = {}) {
  const found = await c.ev(`(() => { const turn = [...document.querySelectorAll('#snc-console .console-turn')].reverse().find(item => item.querySelector('.console-user-text')?.textContent === ${JSON.stringify(request)});
    const button = turn?.querySelector('[data-rewind-here]'); if (!button) return false; button.click(); return true; })()`);
  if (!found) throw new Error('되돌아가기 단추가 없음: ' + request);
  await c.until(`!!document.querySelector('.console-rewind-dialog[open]')`, '되돌아가기 팝업', 10000);
  const dialog = await c.ev(`document.querySelector('.console-rewind-dialog').innerText`);
  const shot = await capture(c, {format: 'png'});
  if (shot.result?.data) writeFileSync(path.join(root, 'console-go-back.png'), Buffer.from(shot.result.data, 'base64'));
  if (!files) await c.ev(`(() => { const box = document.querySelector('.console-rewind-dialog input[type=checkbox]'); if (box.checked) box.click(); })()`);
  await c.ev(`document.querySelector('.console-rewind-dialog [data-rewind-confirm]').click()`);
  await c.until(`!document.querySelector('.console-rewind-dialog[open]')`, '되돌아감', 90000);
  return {dialog, prompt: await c.ev(`document.querySelector('#snc-console textarea').value`), status: await c.ev(`document.querySelector('#snc-console .console-compose-status')?.textContent ?? ''`), text: await consoleText(c)};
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

// --only=<글자>: only the scenarios whose issue or name has it. Each scenario stops after 10 minutes (a hang does not
// take the whole run).
const only = process.argv.find(arg => arg.startsWith('--only='))?.slice('--only='.length);
async function scenario(issue, name, fn) {
  if (only && !issue.includes(only) && !name.includes(only)) return;
  const started = Date.now();
  let limit;
  try {
    const detail = await Promise.race([fn(), new Promise((_, reject) => { limit = setTimeout(() => reject(new Error('10분 안에 끝나지 않음')), 600000); })]).finally(() => clearTimeout(limit));
    results.push({issue, name, ok: true, detail: detail ?? '', ms: Date.now() - started});
    console.log(`  ✔ ${name}${detail ? ' · ' + detail : ''}`);
  } catch (error) {
    // What the screen showed when it stopped (the report keeps it).
    const seen = await Promise.race([c.ev(`location.hash + ' | ' + (document.querySelector('#snc-console')?.innerText ?? document.querySelector('#main')?.innerText ?? '').replace(/\\s+/g, ' ').slice(-700)`), sleep(5000).then(() => '(화면 응답 없음)')]).catch(() => '');
    if (only) console.log('    화면: ' + seen);
    results.push({issue, name, ok: false, detail: error.message.slice(0, 300), screen: seen, ms: Date.now() - started});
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
await scenario('모델 서버 잠깐 오류에 작업 실패 (12-16)', '503·500·끊김 뒤에도 이어짐', async () => {
  await c.until(`!!document.querySelector('#snc-console .console-send:not([hidden])')`, '보내기 가능', 30000);
  const got = [];
  for (const text of ['바쁨503 일곱', '오류500 여덟', '끊김 아홉']) { const r = await say(c, text); got.push(r.n); expect(!r.failed, text + ' 실패: ' + r.text.slice(-200)); }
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
await scenario('LLM에 막 던지는 요청 (12-22)', '규칙으로 못 정한 요청은 AI에 업무를 물어 정함(AI 판단 표시), 정한 요청은 AI에 안 물음', async () => {
  await toConsole(c); await newSession(c); await chooseFolder(c, folders.a);
  const before = routeQuestions.length;
  const sure = await say(c, '회귀 테스트 돌려줘');
  expect(/업무 · 테스트 업무 \(자동 선택\)/u.test(sure.text) && routeQuestions.length === before, '규칙으로 정한 줄: ' + sure.text.slice(-200) + ' · AI 질문 ' + (routeQuestions.length - before));
  await newSession(c);
  const r = await say(c, '블로그 개발해줘');
  const tail = r.text.replace(/\s+/gu, ' ');
  expect(routeQuestions.length > before, 'AI에 업무를 묻지 않음');
  expect(/업무 · 개발 업무 \(자동 선택 · AI 판단\)/u.test(tail), 'AI 판단 표시 없음: ' + tail.slice(0, 300));
  return `규칙 확정 줄은 AI 질문 0 · "블로그 개발해줘" → AI가 개발 업무로 (질문 ${routeQuestions.length - before}번)`;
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
  const pages = ['overview', 'dashboard', 'projects', 'employees', 'workflows', 'console', 'skills', 'knowledge', 'integrations', 'tasks', 'settings'];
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
    const shot = await capture(c, {format: 'png', clip: {x: 0, y: 0, width: 900, height: 120, scale: 1}});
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
await scenario('@를 쓰면 목록이 전체 화면을 차지함 (12-22)', '어두운 테마에서도 @·/ 목록이 입력창 위의 작은 상자로 뜸', async () => {
  await toConsole(c); await newSession(c);
  const seen = [];
  for (const theme of ['snc-dark', 'dracula', 'snc-light']) {
    await c.ev(`import('/appearance.mjs').then(m => m.applyAppearance({...m.defaults, theme: '${theme}'}))`); await sleep(250);
    for (const typed of ['@', '/']) {
      await typeAt(typed);
      await c.until(`!document.querySelector('.console-integration-picker')?.hidden`, typed + ' 목록', 5000);
      const box = await c.ev(`(() => { const picker = document.querySelector('.console-integration-picker'), r = picker.getBoundingClientRect();
        const icon = picker.querySelector('svg')?.getBoundingClientRect(), compose = document.querySelector('.console-compose-box').getBoundingClientRect();
        return {position: getComputedStyle(picker).position, width: Math.round(r.width), height: Math.round(r.height), bottom: Math.round(r.bottom),
          composeTop: Math.round(compose.top), composeHeight: Math.round(compose.height), icon: icon ? Math.round(icon.width) : 0}; })()`);
      expect(box.position === 'absolute' && box.width <= 360 && box.height <= 320 && box.composeHeight < 300 && box.icon <= 20 && box.bottom <= box.composeTop + 2,
        `${theme} ${typed}: ${JSON.stringify(box)}`);
      if (typed === '@') {
        const shot = await capture(c, {format: 'png', clip: {x: 0, y: 0, width: 1360, height: 920, scale: .6}});
        if (shot.result?.data) writeFileSync(path.join(root, `at-list-${theme}.png`), Buffer.from(shot.result.data, 'base64'));
      }
      seen.push(`${theme} ${typed} ${box.width}×${box.height}`);
    }
    await typeAt('');
  }
  await c.ev(`import('/appearance.mjs').then(m => m.applyAppearance(m.defaults))`);
  return seen.join(' · ');
});
// A request another screen handed Codex: the conversation shows a short plain request with 작업 지시.md attached, and
// the detailed instruction is in that file (as the app saved it for Codex).
// What the page sends to start Codex's work, kept for attached() (the run deletes its attachment files when it ends).
const watchSent = () => c.ev(`(() => { if (window.__sentWork) return; window.__sentWork = []; const send = window.fetch;
  window.fetch = (url, options) => { if (String(url).includes('/api/work-agent/start') && options?.body) window.__sentWork.push(String(options.body)); return send(url, options); }; })()`);
async function attached(pattern, what) {
  await watchSent();
  for (const end = Date.now() + 30000; Date.now() < end; await sleep(300)) {
    const sent = await c.ev(`window.__sentWork ?? []`);
    const found = sent.map(body => JSON.parse(body)).find(body => (body.attachments ?? []).some(file => file.name === '작업 지시.md' && pattern.test(file.text)));
    if (found) {
      expect(await c.ev(`[...document.querySelectorAll('#snc-console .console-message-files')].some(row => /작업 지시.md/.test(row.innerText))`), what + ': 작업 지시.md 첨부가 대화에 안 보임');
      return;
    }
  }
  throw new Error(what + ': 작업 지시.md에 자세한 지시가 없음');
}
// A blog request handed to Codex: 명령 프롬프트 shows the blog page in its 브라우저 작업 화면 (open), where Codex works.
async function shownBlog(blog, name) {
  await c.until(`!!document.querySelector('.console-agent-browser[open]')`, name + ' 브라우저 작업 화면 펼침', 30000);
  for (const end = Date.now() + 30000; Date.now() < end; await sleep(500)) {
    const {browsers = []} = (await c.api('/api/browser-view/status', {})).body ?? {};
    if (browsers.some(browser => (browser.tabs ?? []).some(tab => tab.url?.startsWith(blog)))) {
      await sleep(1500);
      const shot = await capture(c, {format: 'png'});
      if (shot.result?.data) writeFileSync(path.join(root, name === 'task 블로그' ? 'console-task-blog.png' : 'console-knowledge-blog.png'), Buffer.from(shot.result.data, 'base64'));
      return;
    }
  }
  throw new Error(name + ' 화면이 브라우저 작업 화면에 없음');
}
await scenario('지식 블로그로 지식 지도 관리 (12-22)', '지식 블로그: 주소 없으면 잠금 → 설정 › 블로그 연결에 주소·회사 계정 ID·패스워드 → 틀린 패스워드는 로그인 실패, 맞으면 앱이 SSO 화면에서 스스로 로그인 → 화면을 열면 비교, 블로그 새 글 받기, 없는 글은 Codex에 올리기 요청 → 올린 뒤 비교하면 같음', async () => {
  // (The blog shows posts as its editor's HTML: other spaces and line breaks, no markdown signs — still the same posts.)
  const fake = createFakeKnowledgeBlog({accounts: {E7777: 'pw-7777'}, rich: true});
  await fake.ready;
  await watchSent();
  try {
    // A lesson of this person's own (개별 지식 지도), whether or not earlier scenarios made one.
    expect((await c.api('/api/lessons/add', {text: '블로그 시험: 배포 전 회귀 시험을 돌린다.'})).status === 200, '학습 추가 실패');
    fake.write('common', {title: '블로그에서 쓴 공통 지식', body: postBody({id: 'wiki/blog-only-note', content: '# 블로그 문서\n블로그에서 쓴 공통 지식입니다.', updated: '2026-12-10T00:00:00.000Z'})});
    // No blog addresses yet: 지식 뱅크 is locked and sends to 설정.
    await c.ev(`location.hash = '#knowledge'`);
    await c.until(`/지식 뱅크가 잠겨 있습니다/.test(document.querySelector('#main').innerText) && document.querySelector('[data-nav=knowledge]').classList.contains('locked')`, '지식 뱅크 잠금', 10000);
    await c.ev(`location.hash = '#settings'`);
    await c.until(`!!document.querySelector('.blog-settings form')`, '설정 › 블로그 연결', 10000);
    const blog = fake.blogUrl();
    await c.ev(`(() => { const form = document.querySelector('.blog-settings form'); const set = (name, value) => { form.elements[name].value = value; };
      set('common', ${JSON.stringify(blog + '/common')}); set('personal', ${JSON.stringify(blog + '/personal')}); set('resources', ${JSON.stringify(blog + '/resources')});
      set('login.account', 'E7777'); set('login.password', 'wrong-pw');
      for (const [key, value] of Object.entries(${JSON.stringify(defaultLayout)})) set('layout.knowledge.' + key, value);
      form.requestSubmit(); })()`);
    await c.until(`/저장했습니다/.test(document.querySelector('.blog-settings')?.innerText ?? '')`, '설정 저장', 10000);
    expect(!await c.ev(`document.querySelector('[data-nav=knowledge]').classList.contains('locked')`), '저장 뒤에도 지식 뱅크 잠김');
    expect(await c.ev(`document.querySelector('[data-nav=dashboard]').classList.contains('locked')`), 'task 주소 없이 대시보드가 열림');
    expect(!readFileSync(path.join(profile, 'knowledge-blog.json'), 'utf8').includes('wrong-pw'), '패스워드가 그대로 저장됨');
    // 로그인 확인: the blog sends the work browser to the SSO page; the app types the account there. A wrong password fails.
    await c.ev(`document.querySelector('.blog-settings [data-blog-check]').click()`);
    await c.until(`/로그인하지 못했습니다/.test(document.querySelector('.blog-settings')?.innerText ?? '')`, '틀린 패스워드로 로그인 실패', 90000);
    expect(fake.failures.includes('E7777') && !fake.logins.includes('E7777'), 'SSO 시도: ' + JSON.stringify({failures: fake.failures, logins: fake.logins}));
    await c.ev(`(() => { const form = document.querySelector('.blog-settings form'); form.elements['login.password'].value = 'pw-7777'; form.requestSubmit(); })()`);
    await c.until(`/저장했습니다/.test(document.querySelector('.blog-settings')?.innerText ?? '')`, '패스워드 다시 저장', 10000);
    await c.ev(`document.querySelector('.blog-settings [data-blog-check]').click()`);
    await c.until(`/계정 E7777.{0,4}로 블로그에 로그인했습니다/.test(document.querySelector('.blog-settings')?.innerText ?? '')`, '앱이 SSO 로그인', 90000);
    expect(fake.logins.includes('E7777'), '앱이 회사 계정으로 로그인하지 않음: ' + JSON.stringify(fake.logins));
    // Opening the screen: nothing starts and the screen stays until a button is pressed.
    await c.ev(`location.hash = '#overview'`); await sleep(600);
    await c.ev(`location.hash = '#knowledge'`);
    await c.until(`!!document.querySelector('.knowledge-blog-board[data-board=common] [data-blog-action=pull]:not([disabled])')`, '받기 단추', 30000);
    await sleep(3000);
    expect(await c.ev(`location.hash`) === '#knowledge' && !(await c.api('/api/knowledge-blog/state', {})).body.last?.common, '버튼을 누르지 않았는데 작업이 시작됨');
    // 블로그에서 받기: 명령 프롬프트 opens and shows the work.
    await c.ev(`document.querySelector('.knowledge-blog-board[data-board=common] [data-blog-action=pull]').click()`);
    await c.until(`location.hash === '#console'`, '받기 누르면 명령 프롬프트로', 30000);
    await c.until(`/지식 지도 · 블로그에서 받기/.test(document.querySelector('.blog-progress')?.innerText ?? '') && /받음 1/.test(document.querySelector('.blog-progress')?.innerText ?? '')`, '명령 프롬프트의 받기 작업', 120000);
    // 블로그에 올리기 (each board): 명령 프롬프트 opens and shows the work; what the blog lacks goes to Codex there.
    await c.ev(`location.hash = '#knowledge'`);
    await c.until(`!!document.querySelector('.knowledge-blog-board[data-board=common] [data-blog-action=prepare]:not([disabled])')`, '올리기 단추', 30000);
    await c.ev(`document.querySelector('.knowledge-blog-board[data-board=common] [data-blog-action=prepare]').click()`);
    await c.until(`location.hash === '#console'`, '올리기 누르면 명령 프롬프트로', 30000);
    await c.until(`/지식 지도 · 블로그에 올리기/.test(document.querySelector('.blog-progress')?.innerText ?? '')`, '명령 프롬프트의 블로그 작업', 30000);
    await c.until(`/지식 지도 블로그에 글 올리기/.test(document.querySelector('#snc-console')?.innerText ?? '')`, '지식 지도 올리기 요청(읽기 쉬운 요약)', 120000);
    await attached(/지식 블로그의 지식 지도 게시판/u, '지식 지도 올리기');
    await c.ev(`location.hash = '#knowledge'`);
    await c.until(`!!document.querySelector('.knowledge-blog-board[data-board=personal] [data-blog-action=prepare]:not([disabled])')`, '개별 올리기 단추', 30000);
    await c.ev(`document.querySelector('.knowledge-blog-board[data-board=personal] [data-blog-action=prepare]').click()`);
    await c.until(`location.hash === '#console'`, '개별 올리기 누르면 명령 프롬프트로', 30000);
    await c.until(`/개별 지식 지도 블로그에 글 /.test(document.querySelector('#snc-console')?.innerText ?? '')`, '두 게시판 요청', 60000);
    await attached(/개별 지식 지도 게시판/u, '개별 지식 지도 올리기');
    // Each board's work has its own work browser: 지식 지도 and 개별 지식 지도 are open in two different browsers (the
    // page each browser shows now, asked of the browser itself).
    let split = null, seen = [];
    for (const end = Date.now() + 120000; Date.now() < end && !split; await sleep(1000)) {
      const {browsers = []} = (await c.api('/api/browser-view/status', {})).body ?? {};
      seen = [];
      for (const browser of browsers) seen.push([browser.id, (await c.api('/api/browser-view/inspect', {browserId: browser.id})).body?.url ?? '']);
      const common = seen.filter(([, url]) => url.startsWith(blog + '/common')).map(([id]) => id), mine = seen.filter(([, url]) => url.startsWith(blog + '/personal')).map(([id]) => id);
      if (common.length && mine.length && !common.some(id => mine.includes(id))) split = {common, mine, count: browsers.length};
    }
    expect(split, '지식 지도와 개별 지식 지도가 브라우저 하나를 같이 씀: ' + JSON.stringify(seen));
    expect(!/\[SNC id=|list\.json/u.test(await c.ev(`document.querySelector('#snc-console .console-user-text')?.innerText ?? ''`)), '대화에 기술적인 지시가 그대로 보임');
    await c.until(`/업무 · 지식 블로그 관리/.test(document.querySelector('#snc-console')?.innerText ?? '')`, '지식 블로그 관리 업무로', 30000);
    expect(!/개발 업무/u.test(await c.ev(`document.querySelector('#snc-console').innerText`)), '블로그 요청이 개발 업무로 감');
    await shownBlog(blog, '지식 블로그');
    // 블로그 작업 at the top of 명령 프롬프트: what the app did on each board, as it did it.
    await c.until(`/받음 1/.test(document.querySelector('.blog-progress')?.innerText ?? '') && /개별 지식 지도 · 블로그에 올리기/.test(document.querySelector('.blog-progress')?.innerText ?? '') && /올릴 글 3\\d\\d/.test(document.querySelector('.blog-progress')?.innerText ?? '')`, '명령 프롬프트의 블로그 작업 표시(받음·올릴 글)', 60000);
    const bank = path.join(app, 'ai-data-bank', 'knowledge-blog');
    expect(existsSync(path.join(bank, 'common', 'wiki_blog-only-note.json')), '블로그에만 있던 글을 받지 않음');
    const outbox = path.join(bank, 'outbox', 'common');
    const list = JSON.parse(readFileSync(path.join(outbox, 'list.json'), 'utf8'));
    expect(list.length > 200 && list.every(item => !item.url), '올릴 공통 글 ' + list.length);
    // What Codex does on the blog's write page, done here over HTTP with the same SSO account.
    const signed = await fetch(fake.ssoUrl() + '/login', {method: 'POST', redirect: 'manual', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: 'username=E7777&password=pw-7777'});
    const cookie = signed.headers.get('set-cookie').split(';')[0];
    const statuses = {};
    for (const item of list) {
      const [title, ...rest] = readFileSync(path.join(outbox, item.file), 'utf8').replace(/\n$/u, '').split('\n');
      const posted = await fetch(blog + '/common/write', {method: 'POST', redirect: 'manual', headers: {cookie, 'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({title, body: rest.join('\n')})});
      statuses[posted.status] = (statuses[posted.status] ?? 0) + 1;
    }
    expect(fake.boards.get('common').length === list.length + 1, `블로그 글 ${fake.boards.get('common').length}개 · 응답 ${JSON.stringify(statuses)}`);
    await c.ev(`location.hash = '#knowledge'`);
    await c.until(`!!document.querySelector('.knowledge-blog-board[data-board=common] [data-blog-action=compare]:not([disabled])')`, '비교 단추', 30000);
    const before = (await c.api('/api/knowledge-blog/state', {})).body.last?.common?.at;
    await c.ev(`document.querySelector('.knowledge-blog-board[data-board=common] [data-blog-action=compare]').click()`);
    // A press shows the job in 명령 프롬프트 too.
    await c.until(`location.hash === '#console' && /지식 지도 · 블로그와 비교/.test(document.querySelector('.blog-progress')?.innerText ?? '')`, '비교가 명령 프롬프트에', 30000);
    for (const end = Date.now() + 180000; Date.now() < end; await sleep(500)) {
      const now = (await c.api('/api/knowledge-blog/state', {})).body;
      if (now.job?.error) throw new Error('다시 비교 실패: ' + now.job.error);
      if (!now.job?.running && now.last?.common?.at !== before) break;
    }
    await c.until(`/같음 ${list.length + 1}/.test(document.querySelector('.blog-progress')?.innerText ?? '')`, '비교 결과가 명령 프롬프트에', 30000);
    const progressShot = await capture(c, {format: 'png'});
    if (progressShot.result?.data) writeFileSync(path.join(root, 'console-blog-progress.png'), Buffer.from(progressShot.result.data, 'base64'));
    await c.ev(`location.hash = '#knowledge'`);
    await c.until(`!!document.querySelector('.knowledge-blog-board[data-board=common] .knowledge-blog-counts')`, '지식 뱅크 카드', 30000);
    await sleep(1000);
    const counts = await c.ev(`Object.fromEntries([...document.querySelectorAll('.knowledge-blog-board[data-board=common] .knowledge-blog-counts div')].map(d => [d.querySelector('dt').textContent, Number(d.querySelector('dd').textContent)]))`);
    expect(counts['같음'] === list.length + 1 && counts['블로그에 없음'] === 0, '다시 비교: ' + JSON.stringify(counts) + ' · 받아 둔 글 ' + readdirSync(path.join(bank, 'common')).join(',') + ' · 화면 ' + (await c.ev(`document.querySelector('.knowledge-blog-board[data-board=common]').innerText`)).slice(0, 300));
    const shot = await capture(c, {format: 'png'});
    if (shot.result?.data) writeFileSync(path.join(root, 'knowledge-blog.png'), Buffer.from(shot.result.data, 'base64'));
    const personal = (await c.api('/api/knowledge-blog/state', {})).body.last?.personal;
    expect(personal?.counts?.upload === personal?.upload?.count, '개별 지식 지도 수: ' + JSON.stringify({counts: personal?.counts, upload: personal?.upload?.count}));
    expect(personal?.url === blog + '/personal/E7777', '사번 메뉴로 찾은 개별 게시판: ' + personal?.url);
    return `틀린 패스워드 로그인 실패 → 앱이 SSO에 E7777 로그인 · 사번 메뉴 E7777 → ${personal.url.slice(blog.length)} · 블로그 글 1개 받음 · 공통 ${list.length}개·개별 요청 Codex에 전달 · 올린 뒤 같음 ${counts['같음']}`;
  } finally { await fake.close(); }
});
await scenario('파일 지도 없애고 리소스 지도를 단계별·연결점으로 (12-22)', '리소스 지도: ① 리소스 이름 → ② 리소스 파일 → ③ 소스 내용, 연결점은 호출을 따라감', async () => {
  const shop = path.join(work, '리소스 지도 예제');
  const write = (name, lines) => { mkdirSync(path.dirname(path.join(shop, name)), {recursive: true}); writeFileSync(path.join(shop, name), lines.join('\n') + '\n'); };
  write('src/orders.js', ["import {saveOrder} from './db/orders-repo.js';", 'const app = express();',
    "app.post('/api/orders', async (req, res) => { const key = process.env.PAYMENT_KEY; res.json(await saveOrder(req.body)); });",
    "app.get('/api/health', (req, res) => res.send('ok'));"]);
  write('src/db/orders-repo.js', ["export async function saveOrder(order) { return db.query('INSERT INTO orders (id) VALUES (1)'); }", 'const url = process.env.ORDER_DB_URL;']);
  write('schema.sql', ['CREATE TABLE orders (id int);']);
  await c.ev(`location.hash = '#knowledge'`); await sleep(1500);
  const tabs = await c.ev(`[...document.querySelectorAll('[data-knowledge-map]')].map(b => b.textContent).join(',')`);
  expect(tabs === 'Wiki,리소스 지도', '지식 뱅크 탭: ' + tabs);
  await c.ev(`document.querySelector('[data-knowledge-map=resources]').click()`);
  await c.until(`!!document.querySelector('[data-map-choose]')`, '리소스 지도', 10000);
  await answerDialog(shop);
  await c.ev(`document.querySelector('[data-map-choose]').click()`);
  await c.until(`!document.querySelector('[data-map-analyze]').disabled`, '폴더 연결', 10000);
  await c.ev(`document.querySelector('[data-map-analyze]').click()`);
  await c.until(`/① 리소스/.test(document.querySelector('#project-map-panel')?.innerText ?? '')`, '분석 결과', 60000);
  await c.ev(`(() => { const s = document.querySelector('#project-map-panel select'); s.value = 'api:POST:/api/orders'; s.dispatchEvent(new Event('change')); })()`);
  await c.until(`!!document.querySelector('.resource-levels')`, '단계 보기', 5000);
  const levels = await c.ev(`[...document.querySelectorAll('.resource-level')].map(part => part.innerText.replace(/\\s+/g, ' ').trim())`);
  expect(/① 리소스 이름 1/.test(levels[0]) && /② 리소스 파일 1 src\/orders\.js/.test(levels[1]) && /③ 소스 내용 1 POST \/api\/orders 처리부/.test(levels[2]), '단계: ' + levels.slice(0, 3).join(' | '));
  expect(/사용 · orders/.test(levels[3] ?? '') && /사용 · ORDER_DB_URL/.test(levels[3]) && /saveOrder/.test(levels[3]), '연결점: ' + (levels[3] ?? '없음'));
  const shot = await capture(c, {format: 'png'});
  if (shot.result?.data) writeFileSync(path.join(root, 'resource-map-levels.png'), Buffer.from(shot.result.data, 'base64'));
  return '탭 Wiki·리소스 지도 · POST /api/orders → src/orders.js → 처리부 · 연결점 orders·ORDER_DB_URL·PAYMENT_KEY (saveOrder 경유)';
});
await scenario('대시보드 탭: 개발·테스트 요청을 task 블로그로 (12-22)', '대시보드: 주소 없으면 잠금 → 설정에 task·task-end 주소와 회사 계정 ID·패스워드 → 앱이 SSO에 로그인해 목록 읽기 → 요청은 Codex가 문서화해 올림 → 완료 처리는 Codex가 task-end로', async () => {
  const step = text => { if (only) console.log('    · ' + text); };
  const fake = createFakeKnowledgeBlog();
  await fake.ready;
  await watchSent();
  try {
    const blog = fake.blogUrl();
    await c.ev(`location.hash = '#dashboard'`);
    await c.until(`/대시보드가 잠겨 있습니다/.test(document.querySelector('#main').innerText)`, '대시보드 잠금', 10000);
    step('1');
    await c.ev(`location.hash = '#settings'`);
    await c.until(`!!document.querySelector('.blog-settings form [name="task"]')`, '설정 › 블로그 연결', 10000);
    step('2');
    await c.ev(`(() => { const form = document.querySelector('.blog-settings form'); const set = (name, value) => { form.elements[name].value = value; };
      set('task', ${JSON.stringify(blog + '/task')}); set('task-end', ${JSON.stringify(blog + '/task-end')}); set('messenger', ${JSON.stringify(blog + '/messenger')});
      set('login.account', 'D3003'); set('login.password', 'pw-task');
      for (const [key, value] of Object.entries(${JSON.stringify(defaultLayout)})) set('layout.task.' + key, value);
      form.requestSubmit(); })()`);
    await c.until(`/저장했습니다/.test(document.querySelector('.blog-settings')?.innerText ?? '') && !document.querySelector('[data-nav=dashboard]').classList.contains('locked')`, '설정 저장·잠금 풀림', 10000);
    step('3');
    await c.ev(`document.querySelector('.blog-settings').scrollIntoView()`);
    const settingsShot = await capture(c, {format: 'png'});
    if (settingsShot.result?.data) writeFileSync(path.join(root, 'blog-settings.png'), Buffer.from(settingsShot.result.data, 'base64'));
    const kept = readFileSync(path.join(profile, 'knowledge-blog.json'), 'utf8');
    expect(!kept.includes('pw-task'), '패스워드가 그대로 저장됨');
    expect(await c.ev(`document.querySelector('.blog-settings [name="login.password"]').value === '' && /저장됨/.test(document.querySelector('.blog-settings [name="login.password"]').placeholder)`), '패스워드 칸이 비지 않음');
    // Opening: the app logs the work browser in with the account and reads both boards.
    await c.ev(`location.hash = '#dashboard'`);
    await c.until(`/블로그에서 읽음/.test(document.querySelector('.dashboard-bar')?.innerText ?? '')`, '블로그 읽기', 90000);
    step('4');
    expect(fake.logins.includes('D3003'), '앱이 회사 계정으로 로그인하지 않음: ' + JSON.stringify(fake.logins));
    // 요청: Codex gets it in 명령 프롬프트 to write up and post.
    await c.ev(`(() => { const form = document.querySelector('.dashboard-request'); form.querySelector('input[value="테스트"]').click();
      const to = form.querySelector('input[name=to]'); to.value = 'Q5005'; to.dispatchEvent(new Event('input'));
      const text = form.querySelector('textarea'); text.value = '결제 화면 회귀 테스트 요청\\n카드·계좌이체 결제 후 주문 상태 확인'; text.dispatchEvent(new Event('input'));
      form.requestSubmit(); })()`);
    await c.until(`location.hash === '#console'`, 'Codex에 요청', 60000);
    step('5');
    await c.until(`/테스트 요청 등록: 결제 화면 회귀 테스트 요청/.test(document.querySelector('#snc-console')?.innerText ?? '')`, '문서화 요청(읽기 쉬운 요약)', 60000);
    await attached(/테스트 요청을 task 문서로 정리해 task 블로그/u, '요청 문서화');
    step('문서화 요청');
    await c.until(`/업무 · 개발·테스트 요청 관리/.test(document.querySelector('#snc-console')?.innerText ?? '')`, '요청 관리 업무로', 30000);
    await shownBlog(blog, 'task 블로그');
    await c.until(`/담당자 Q5005에게 메신저로 올린 글 주소를 알려/.test(document.querySelector('#snc-console')?.innerText ?? '')`, '담당자 메신저 알림 요청', 30000);
    await attached(/담당자 Q5005에게 메신저로 알려줘/u, '담당자 메신저 알림');
    step('6');
    const asked = (await c.api('/api/knowledge-blog/state', {})).body.last.task.tasks.find(task => task.status === 'posting');
    expect(asked?.kind === '테스트' && asked.by === 'D3003', '올리는 중인 요청: ' + JSON.stringify(asked));
    // What Codex does on the blog, done here over HTTP with the same account.
    const signed = await fetch(fake.ssoUrl() + '/login', {method: 'POST', redirect: 'manual', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: 'username=D3003&password=pw-task'});
    const cookie = signed.headers.get('set-cookie').split(';')[0];
    const write = (board, title, body) => fetch(`${blog}/${board}/write`, {method: 'POST', redirect: 'manual', headers: {cookie, 'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({title, body})});
    await write('task', '[테스트] 결제 화면 회귀 테스트', '## 요청 내용\n결제 후 주문 상태 확인\n\n' + taskMarker(asked));
    await c.ev(`location.hash = '#dashboard'`);
    await c.until(`!!document.querySelector('.dashboard-task.open [data-task-complete]')`, '진행 중 요청', 90000);
    step('7');
    await c.ev(`document.querySelector('.dashboard-task.open [data-task-complete]').click()`);
    await c.until(`!!document.querySelector('.dashboard-complete textarea')`, '완료 내용 칸', 5000);
    step('8');
    expect(await c.ev(`document.querySelector('.dashboard-complete input[name=notify]').value`) === 'D3003', '완료 보고 받을 사번 기본값이 요청자가 아님');
    await c.ev(`(() => { const form = document.querySelector('.dashboard-complete'); form.querySelector('textarea').value = '회귀 테스트 12건 통과'; form.requestSubmit(); })()`);
    await c.until(`location.hash === '#console'`, 'Codex에 완료 처리', 60000);
    step('9');
    await attached(/완료 처리하고 D3003에게 메신저로 테스트 완료 보고[\s\S]*회귀 테스트 12건 통과/u, '완료 처리');
    await c.until(`/테스트 완료 처리: \\[테스트\\] 결제 화면 회귀 테스트/.test(document.querySelector('#snc-console')?.innerText ?? '') && /D3003에게 메신저로 완료 보고/.test(document.querySelector('#snc-console')?.innerText ?? '')`, '완료 처리·완료 보고 요청', 60000);
    step('10');
    const done = new Date().toISOString();
    await write('task-end', '[완료] [테스트] 결제 화면 회귀 테스트', '## 요청 내용\n결제 후 주문 상태 확인\n## 완료 처리\n12건 통과\n\n' + taskMarker({...asked, done, doneBy: 'D3003'}));
    await fetch(`${blog}/task/post/${fake.boards.get('task')[0].id}/delete`, {method: 'POST', redirect: 'manual', headers: {cookie}});
    await c.ev(`location.hash = '#dashboard'`);
    await c.until(`!!([...document.querySelectorAll('.dashboard-column')].at(-1)?.querySelector('.dashboard-task.done') && !document.querySelector('.dashboard-task.open'))`, '완료 칸으로', 90000);
    step('11');
    const stats = await c.ev(`Object.fromEntries([...document.querySelectorAll('.dashboard-stat')].map(t => [t.querySelector('span').textContent, t.querySelector('b').textContent]))`);
    expect(stats['완료'] === '1' && stats['진행 중'] === '0' && stats['테스트'] === '1', '통계: ' + JSON.stringify(stats));
    const shot = await capture(c, {format: 'png'});
    if (shot.result?.data) writeFileSync(path.join(root, 'dashboard.png'), Buffer.from(shot.result.data, 'base64'));
    return `잠금 → 설정 저장(패스워드 암호화·메신저 URL) → 앱 로그인 D3003 → 테스트 요청 Codex 문서화·담당자 Q5005 메신저 알림 요청 → 진행 중 → 완료 처리·D3003 완료 보고 요청 → task-end 완료 ${stats['완료']}`;
  } finally { await fake.close(); }
});
await scenario('지식 블로그 화면 모를 때 명령 프롬프트로 안 넘어감 (12-22)', '느린 블로그·화면 규격 모름: 블로그와 비교 → Codex에 익히기 요청이 명령 프롬프트 새 세션에 바로 들어감(브라우저가 느려도 기다리지 않음) → 익히는 중에도 단추가 눌림', async () => {
  const fake = createFakeKnowledgeBlog({pageDelay: 12000});
  await fake.ready;
  await watchSent();
  try {
    const blog = fake.blogUrl();
    const saved = await c.api('/api/knowledge-blog/save', {settings: {urls: {common: blog + '/common', personal: blog + '/personal', resources: blog + '/resources'},
      login: {account: 'S9009', password: 'pw-s'}, layouts: {knowledge: {layout: {}}, task: {layout: {}}}}});
    expect(saved.status === 200 && !saved.body.layoutReady.knowledge, '화면 규격이 지워지지 않음: ' + JSON.stringify(saved.body.layoutReady));
    await c.ev(`location.hash = '#overview'`); await sleep(300);
    await c.ev(`location.hash = '#knowledge'`);
    await c.until(`!!document.querySelector('[data-knowledge-map=wiki]')`, 'Wiki 탭', 30000);
    await c.ev(`document.querySelector('[data-knowledge-map=wiki]').click()`);
    await c.until(`!!document.querySelector('.knowledge-blog-board[data-board=common] [data-blog-action=compare]:not([disabled])')`, '비교 단추', 30000);
    expect(!await c.ev(`!!document.querySelector('[data-blog-action=learn]')`), '익히기 단추가 남아 있음');
    await sleep(2000);
    expect(await c.ev(`location.hash`) === '#knowledge', '버튼을 누르지 않았는데 명령 프롬프트로 넘어감');
    await c.ev(`document.querySelector('.knowledge-blog-board[data-board=common] [data-blog-action=compare]').click()`);
    await c.until(`location.hash === '#console' && /지식 지도 · 블로그와 비교/.test(document.querySelector('.blog-progress')?.innerText ?? '')`, '누르자마자 명령 프롬프트에 작업 표시', 10000);
    // The app logs in and reads the slow blog first; once it hands Codex the learning, the request goes at once.
    await c.until(`/Codex에 맡겼습니다: 블로그 화면 규격 익히기/.test(document.querySelector('.blog-progress')?.innerText ?? '')`, 'Codex에 맡김 표시', 180000);
    const switched = Date.now();
    await c.until(`/지식 지도 블로그 화면 익히기/.test(document.querySelector('#snc-console')?.innerText ?? '') && !document.querySelector('#snc-console textarea')?.value`, '익히기 요청이 보내짐', 15000);
    await attached(/화면 규격을 익혀줘/u, '화면 익히기');
    const seconds = Math.round((Date.now() - switched) / 1000);
    expect(seconds <= 10, `느린 블로그 화면을 기다리느라 요청이 ${seconds}초 늦음`);
    // Back on the screen while Codex learns: the buttons still work (a press asks Codex again).
    await c.ev(`location.hash = '#knowledge'`);
    await c.until(`/Codex가 블로그 화면을 익히는 중/.test(document.querySelector('.knowledge-blog')?.innerText ?? '')`, '익히는 중 표시', 30000);
    expect(await c.ev(`!document.querySelector('.knowledge-blog-board[data-board=common] [data-blog-action=compare]').disabled`), '익히는 중에 단추가 잠김');
    return `느린 블로그(12초)에서도 누르자마자 명령 프롬프트에 작업 표시 · Codex에 맡긴 뒤 ${seconds}초 안에 익히기 요청 · 익히는 중에도 단추 눌림`;
  } finally {
    // The press above started another learning job on the slow blog: done before the next scenario.
    for (const end = Date.now() + 120000; Date.now() < end && (await c.api('/api/knowledge-blog/state', {})).body.job?.running; ) await sleep(500);
    await fake.close();
  }
});
await scenario('학습한 블로그·메신저 조작으로 빠르게 (12-22)', '학습한 조작: Codex가 저장한 글쓰기·삭제·메신저 방법으로 앱이 직접 → 개별 지식 지도 글 올리기, 완료 처리(task-end 올림·원래 글 삭제·메신저 완료 보고)를 Codex 없이 몇 초 안에', async () => {
  const fake = createFakeKnowledgeBlog();
  await fake.ready;
  try {
    const blog = fake.blogUrl();
    const bank = path.join(app, 'ai-data-bank', 'knowledge-blog');
    // What Codex saved the first time it worked the blog's write page and the messenger.
    mkdirSync(path.join(bank, 'recipes'), {recursive: true});
    const page = {button: 'a.write', title: 'input[name=title]', body: 'textarea[name=body]', submit: 'button[type=submit]'};
    writeFileSync(path.join(bank, 'recipes', 'knowledge.json'), JSON.stringify({write: page, edit: {button: '.post-edit', title: page.title, body: page.body, submit: page.submit}}));
    writeFileSync(path.join(bank, 'recipes', 'task.json'), JSON.stringify({write: page, delete: {button: '.post-delete'}}));
    writeFileSync(path.join(bank, 'recipes', 'messenger.json'), JSON.stringify({search: '.find-box', searchButton: '.find-button', result: '.person', who: '.chat-with', input: '.message', send: '.send-button'}));
    const saved = await c.api('/api/knowledge-blog/save', {settings: {urls: {common: blog + '/common', personal: blog + '/personal', resources: blog + '/resources', task: blog + '/task', 'task-end': blog + '/task-end'},
      messenger: blog + '/messenger', login: {account: 'R8008', password: 'pw-r'}, layouts: {knowledge: {layout: defaultLayout}, task: {layout: defaultLayout}}}});
    expect(saved.status === 200 && saved.body.recipes?.task && saved.body.recipes?.messenger && saved.body.recipes?.knowledge, '학습한 방법: ' + JSON.stringify(saved.body.recipes ?? saved.body));
    await c.ev(`location.hash = '#settings'`);
    await c.until(`document.querySelectorAll('.blog-recipes .blog-recipe .status-pill.done').length === 3`, '설정에 학습한 방법 3개', 10000);
    // 개별 지식 지도: the app posts the person's lessons itself, the learned way.
    expect((await c.api('/api/lessons/add', {text: '학습한 방법 시험: 배포 전 백업을 확인한다.'})).status === 200, '학습 추가 실패');
    const startedAt = Date.now();
    expect((await c.api('/api/knowledge-blog/start', {board: 'personal', action: 'prepare'})).status === 200, '개별 올리기 시작 실패');
    let personal;
    for (const end = Date.now() + 180000; Date.now() < end; await sleep(500)) {
      const now = (await c.api('/api/knowledge-blog/state', {})).body;
      if (now.job?.error) throw new Error('개별 올리기 실패: ' + now.job.error);
      if (!now.job?.running && now.last?.personal) { personal = now.last.personal; break; }
    }
    const mine = fake.boards.get('personal/R8008') ?? [];
    expect(personal?.posted > 0 && personal.upload.count === 0 && mine.length === personal.posted && mine.some(post => /배포 전 백업/u.test(post.body)),
      '앱이 올린 개별 글: ' + JSON.stringify({posted: personal?.posted, left: personal?.upload?.count, error: personal?.recipeError, onBlog: mine.length}));
    const knowledgeSeconds = Math.round((Date.now() - startedAt) / 1000);
    // 완료 처리: a task on the board (posted earlier by Codex), finished by the app alone.
    const task = {id: 'task-20261222-0900-abcd', kind: '개발', by: 'D3003', to: 'R8008', at: '2026-12-22T09:00:00.000Z'};
    fake.write('task', {title: '[개발] 정산 화면 합계', body: '## 요청 내용\n합계 표시\n\n' + taskMarker(task), author: 'D3003'});
    await c.ev(`location.hash = '#overview'`); await sleep(300);
    await c.ev(`location.hash = '#dashboard'`);
    await c.until(`!!document.querySelector('.dashboard-task.open [data-task-complete]')`, '진행 중 요청', 90000);
    await c.ev(`document.querySelector('.dashboard-task.open [data-task-complete]').click()`);
    await c.until(`!!document.querySelector('.dashboard-complete textarea')`, '완료 내용 칸', 5000);
    const finishAt = Date.now();
    await c.ev(`(() => { const form = document.querySelector('.dashboard-complete'); form.querySelector('textarea').value = '합계 표시 구현'; form.requestSubmit(); })()`);
    await c.until(`/학습한 방법으로 완료 처리했습니다/.test(document.querySelector('.dashboard')?.innerText ?? '')`, '앱이 완료 처리', 120000);
    const finishSeconds = Math.round((Date.now() - finishAt) / 1000);
    expect(await c.ev(`location.hash`) === "#dashboard", "Codex로 넘어감");
    const ended = fake.boards.get('task-end') ?? [];
    expect(ended.length === 1 && ended[0].title === '[완료] [개발] 정산 화면 합계' && /## 완료 처리[\s\S]*합계 표시 구현[\s\S]*doneBy=R8008\]$/u.test(ended[0].body), 'task-end 글: ' + JSON.stringify(ended.map(post => [post.title, post.body.slice(-160)])));
    expect((fake.boards.get('task') ?? []).length === 0, '원래 글이 남음');
    const sent = fake.messages.at(-1);
    expect(sent?.to === 'D3003' && sent.from === 'R8008' && sent.text === `[개발 완료] [개발] 정산 화면 합계 · 완료 R8008 · ${blog}/task-end/post/${ended[0].id}`, '메신저: ' + JSON.stringify(fake.messages));
    await c.until(`!!document.querySelector('.dashboard-task.done') && !document.querySelector('.dashboard-task.open')`, '완료 칸으로', 60000);
    return `Codex 없이 개별 글 ${personal.posted}개 ${knowledgeSeconds}초 · 완료 처리(task-end 올림·원래 글 삭제·메신저 D3003 보고) ${finishSeconds}초`;
  } finally { await fake.close(); }
});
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
// (The app writes what the screens keep to disk every two seconds; it is stopped here harder than a person closes
// it — every process at once — so that write is waited for.)
await sleep(2600);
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
await scenario('429면 재시도 없이 바로 다시 이어서 하기 (12-23)', '모델 서버 429 → 앱이 다시 보내지 않고 바로 멈춤 → "다시 이어서 하기" 팝업이 바로 뜸 → 이어갈 지점 고르기 → 같은 Codex 대화로 이어서 끝남 (앞 대화·멈춘 요청이 함께 감)', async () => {
  await toConsole(c); await newSession(c); await chooseFolder(c, folders.big);
  await say(c, '첫요청 앞대화 기억', {timeout: 120000});
  await say(c, '계속429 목록 정리해줘', {timeout: 120000});
  // No retries: the first 429 stops the work and the popup to go on opens by itself (the button stays for later).
  const asked = Date.now();
  await c.until(`!!document.querySelector('.console-resume-dialog[open] input[name=resume-from][value=end]:checked')`, '이어갈 지점 팝업이 바로 뜸', 60000);
  const took = Math.round((Date.now() - asked) / 1000);
  const stopped = await consoleText(c);
  expect(/요청 제한\(429\)으로 작업이 멈췄습니다/u.test(stopped) && !/이어서 계속 \(\d\/3\)|모델 서버 대기/u.test(stopped) && await c.ev(`!!document.querySelector('#snc-console .console-resume')`),
    '재시도 없이 바로 멈추지 않음: ' + stopped.slice(-300));
  const choices = await c.ev(`[...document.querySelectorAll('.console-resume-dialog .console-resume-choice span')].map(item => item.textContent)`);
  const before = resumeInputs.length;
  // The first 다시 이어서 하기 meets a 429 again: the popup opens again, and the next one goes on.
  await c.ev(`document.querySelector('.console-resume-dialog [data-resume-confirm]').click()`);
  await c.until(`!document.querySelector('.console-resume-dialog[open]')`, '팝업 닫힘', 5000);
  await c.until(`!!document.querySelector('.console-resume-dialog[open] input[name=resume-from][value=end]:checked')`, '두 번째 429 뒤 팝업', 90000);
  // The popup keeps the rebinds so far: stopped twice, the steps from the first request on.
  const history = await c.ev(`document.querySelector('.console-resume-dialog [data-resume-history]')?.textContent ?? ''`);
  expect(/2번 멈췄습니다/u.test(history) && history.includes('계속429'), '팝업에 리바인드 이력이 없음: ' + history);
  await c.ev(`document.querySelector('.console-resume-dialog [data-resume-confirm]').click()`);
  await c.until(`/요청 제한으로 멈춘 작업을 이어서 해 주세요/.test(document.querySelector('#snc-console')?.innerText ?? '')`, '이어서 하기 요청', 30000);
  await c.until(`(() => { const text = document.querySelector('#snc-console')?.innerText ?? ''; return /작업 시간/.test(text.slice(text.lastIndexOf('멈춘 작업을 이어서 해 주세요'))); })()`, '이어서 끝남', 90000);
  const after = await consoleText(c);
  const resumed = after.slice(after.lastIndexOf('요청 제한으로 멈춘 작업을 이어서'));
  expect(!/Codex 작업이 실패했습니다/u.test(resumed), '이어서 하기가 끝나지 않음: ' + resumed.slice(0, 300));
  // The history goes on: the same Codex conversation, and the model gets the earlier request and the stopped one.
  const sent = resumeInputs.slice(before).join('\n');
  expect(/Codex 대화 이어서/u.test(resumed), '이어서 하기가 새 대화로 시작함(이력 끊김): ' + resumed.slice(0, 300));
  expect(sent.includes('첫요청 앞대화 기억') && sent.includes('계속429 목록 정리해줘'), '이어서 하기에 앞 대화·멈춘 요청이 안 감: ' + sent.slice(0, 300));
  // 세션 진단: the runs, their Codex conversation and the 429s, readable and saved as a file.
  await c.ev(`document.querySelector('#snc-console .console-debug-session').click()`);
  await c.until(`/모델 요청/.test(document.querySelector('.console-debug-dialog[open] .console-debug-text')?.textContent ?? '')`, '세션 진단', 20000);
  const report = await c.ev(`document.querySelector('.console-debug-dialog .console-debug-text').textContent`);
  await c.ev(`document.querySelector('.console-debug-dialog .console-resume-actions .button.primary').click()`);
  expect(/429 \d+번/u.test(report) && /429×/u.test(report) && /Codex 대화: \S+ · 이어서/u.test(report) && /Codex 기록 파일: \//u.test(report) && /■ 4번 작업 · COMPLETED/u.test(report),
    '세션 진단에 429·대화·기록 파일이 안 보임: ' + report.slice(0, 600));
  return `429 → 재시도 없이 ${took}초 만에 팝업 → 다시 429 → 팝업에 "2번 멈춤" 이력 → 같은 Codex 대화로 이어서 완료 (앞 대화·멈춘 요청 함께) → 세션 진단에 작업 4개·429·기록 파일`;
});

await scenario('429 뒤 과거 단계로 되돌아가 다시 (12-23)', '파일 2개를 만든 뒤 429 → 팝업 단계 목록은 최근 단계가 맨 위 → 먼저 파일을 만든 단계를 고름 → 두 파일이 되돌려지고(지워짐) 새 대화가 그 단계까지의 이력만 가지고 시작 → 그 단계부터 다시 해서 끝남', async () => {
  await toConsole(c); await newSession(c); await chooseFolder(c, folders.big);
  const before = new Set(readdirSync(folders.big).filter(name => /^note-\d+\.txt$/u.test(name)));
  await say(c, '파일후429 파일 만들어줘', {timeout: 120000});
  await c.until(`!!document.querySelector('.console-resume-dialog[open]')`, '429 뒤 팝업', 60000);
  const made = readdirSync(folders.big).filter(name => /^note-\d+\.txt$/u.test(name) && !before.has(name)).sort((a, b) => parseInt(a.slice(5)) - parseInt(b.slice(5)));
  expect(made.length === 2, '파일이 두 개 만들어지지 않음: ' + made.join());
  // Newest first: the step where the work stopped (the second file) is the top row.
  const rows = await c.ev(`[...document.querySelectorAll('.console-resume-dialog .console-resume-steps .console-resume-choice')].map(item => ({value: Number(item.querySelector('input').value), text: item.textContent}))`);
  const order = rows.map(row => row.value);
  expect(order.length > 1 && order.every((value, index) => !index || value < order[index - 1]) && rows[0].text.includes(made[1]),
    '단계 목록이 최근 순이 아님: ' + rows.map(row => row.text).join(' / '));
  // The step that made the first file, picked from the popup: both files go back.
  const picked = await c.ev(`(() => { const rows = [...document.querySelectorAll('.console-resume-dialog .console-resume-steps .console-resume-choice')];
    const row = rows.find(item => item.textContent.includes(${JSON.stringify(made[0])})); if (!row) return ''; row.querySelector('input').click(); return row.textContent; })()`);
  expect(picked, '팝업에 파일을 만든 단계가 없음');
  const asked = resumeInputs.length;
  await c.ev(`document.querySelector('.console-resume-dialog [data-resume-confirm]').click()`);
  await c.until(`/단계 직전으로 되돌려 다시 합니다/.test(document.querySelector('#snc-console')?.innerText ?? '')`, '되돌린 뒤 다시 하기 요청', 30000);
  await c.until(`(() => { const text = document.querySelector('#snc-console')?.innerText ?? ''; return /작업 시간/.test(text.slice(text.lastIndexOf('단계 직전으로 되돌려 다시 합니다'))); })()`, '다시 해서 끝남', 90000);
  const text = await consoleText(c);
  const redo = text.slice(text.indexOf('단계 직전으로 되돌려 다시 합니다'));
  // The conversation went back to that step: the stopped work shows its steps before it (not the files made from it
  // on, not the 429 stop), and the redo goes on below it under one ↩ line.
  const back = await c.ev(`(() => { const cut = document.querySelector('#snc-console [data-rewound-from]'); const note = document.querySelector('#snc-console [data-rewind-note]');
    return {cut: cut?.innerText ?? null, note: note?.innerText ?? null, stop: /요청 제한\(429\)으로 작업이 멈췄습니다/u.test(document.querySelector('#snc-console')?.innerText ?? ''),
      again: document.querySelectorAll('#snc-console .console-resume').length}; })()`);
  expect(back.cut !== null && !made.some(name => back.cut.includes(name)) && back.note?.includes('↩') && !back.stop && back.again === 0,
    '대화가 되돌린 시점으로 돌아가지 않음: ' + JSON.stringify(back));
  await c.ev(`(() => { document.querySelectorAll('.app-toast').forEach(toast => toast.remove()); const turn = document.querySelector('#snc-console [data-rewound-from]')?.closest('.console-turn'); const box = turn?.parentElement; if (box) box.scrollTop = Math.max(0, turn.offsetTop - box.offsetTop - 8); })()`);
  const shot = await capture(c, {format: 'png'});
  if (shot.result?.data) writeFileSync(path.join(root, 'console-rewind.png'), Buffer.from(shot.result.data, 'base64'));
  // The conversation shows one short line; the long history (처음 요청, 한 일, 작업 폴더) went to the model only.
  expect(!/\[처음 요청\]|\[그 단계 전까지 한 일\]|\[작업 폴더\]/u.test(redo.split('작업 시간')[0]), '화면에 긴 이력 명령이 그대로 보임: ' + redo.slice(0, 300));
  const sent = resumeInputs.slice(asked).join('\n');
  const now = readdirSync(folders.big).filter(name => /^note-\d+\.txt$/u.test(name) && !before.has(name));
  expect(made.every(name => !existsSync(path.join(folders.big, name))), '되돌린 파일이 남아 있음: ' + made.join());
  expect(/Codex 새 대화 \(처음으로 되돌아감\)/u.test(redo), '과거 단계에서 처음으로 돌아가 새 대화로 시작하지 않음: ' + redo.slice(0, 300));
  expect(sent.includes('[처음 요청]') && sent.includes('파일후429') && !/function_call/u.test(sent), '새 대화에 그 단계 뒤의 이력이 들어감: ' + sent.slice(0, 400));
  expect(/되돌린 파일 2개/u.test(redo) && !/Codex 작업이 실패했습니다/u.test(redo), '되돌리기·다시 하기 결과가 다름: ' + redo.slice(0, 300));
  for (const name of readdirSync(folders.big)) if (/^note-\d+\.txt$/u.test(name) && !before.has(name)) rmSync(path.join(folders.big, name), {force: true});
  return `${made.join(', ')} 만든 뒤 429 → 팝업 단계 ${order.length}개 최근 순(맨 위 ${order[0] + 1}번 ${made[1]}) → ${made[0]} 단계 골라 되돌림(파일 2개 지움) → 대화도 그 시점으로(뒤 단계·429 멈춤 숨김, ↩ 한 줄) → 새 대화(그 단계 전 이력만) → 그 단계부터 다시 → ${now.join(', ') || '새 파일 없음'}`;
});

await scenario('대화에서 과거 요청으로 되돌아가기 (12-28)', '요청 3개(둘째가 파일을 만듦) → 둘째 요청의 ↩ 여기로 되돌아가기 → 둘째·셋째가 대화에서 빠지고 파일이 되돌려지며 요청은 입력창에 → 새 요청은 Codex 대화의 그 시점에서 이어짐(모델은 첫 요청과 새 요청만 받음) → 첫 요청으로 되돌아가면 새 대화', async () => {
  await toConsole(c); await newSession(c); await chooseFolder(c, folders.big);
  const before = new Set(readdirSync(folders.big).filter(name => /^note-\d+\.txt$/u.test(name)));
  const made = () => readdirSync(folders.big).filter(name => /^note-\d+\.txt$/u.test(name) && !before.has(name));
  const first = await say(c, '되돌기준 첫째 요청', {timeout: 120000});
  const second = await say(c, '되돌둘째 파일 만들어줘', {timeout: 120000});
  const third = await say(c, '되돌셋째 요청', {timeout: 120000});
  expect(!first.failed && !second.failed && !third.failed && third.n === 3 && made().length === 1, '준비한 대화가 다름: ' + third.text.slice(-300));
  const file = made()[0];
  // No command is sent: the conversation and the files go back, and the request waits in the prompt.
  const asked = modelUsers.length;
  const back = await goBackTo(c, '되돌둘째 파일 만들어줘');
  expect(/그 뒤의 요청 1개/u.test(back.dialog) && /바뀐 파일 1개/u.test(back.dialog), '되돌아가기 팝업 내용이 다름: ' + back.dialog);
  expect(back.text.includes('되돌기준 첫째 요청') && !back.text.includes('되돌둘째') && !back.text.includes('되돌셋째') && back.prompt === '되돌둘째 파일 만들어줘',
    '대화가 그 시점으로 돌아가지 않음: 입력창 "' + back.prompt + '" · ' + back.text.slice(-300));
  expect(!existsSync(path.join(folders.big, file)) && /되돌린 파일 1개/u.test(back.status) && /Codex 대화: 그 시점에서 이어 갑니다/u.test(back.status), '파일·Codex 대화가 되돌아가지 않음: ' + back.status);
  expect(modelUsers.length === asked, '되돌아가면서 모델에 명령을 보냄');
  // The next request goes on in Codex's conversation as it was then: the model gets the first request and this one.
  const next = await say(c, '되돌넷째 요청', {timeout: 120000});
  const got = modelUsers.at(-1);
  expect(!next.failed && next.n === 2 && got.join('|') === '되돌기준 첫째 요청|되돌넷째 요청', '되돌아간 시점에서 이어지지 않음: 모델이 받은 요청 ' + JSON.stringify(got));
  expect(/Codex 대화 이어서 \(되돌아간 시점부터\)/u.test(next.text.slice(next.text.lastIndexOf('되돌넷째 요청'))), '되돌아간 시점부터 이었다고 보이지 않음: ' + next.text.slice(-200));
  // It stays so after the session is opened again (read from the records).
  await newSession(c); await openSession(c, '되돌기준 첫째 요청');
  await c.until(`document.querySelector('#snc-console')?.innerText.includes('되돌넷째 요청')`, '다시 연 세션', 15000);
  const reopened = await consoleText(c);
  expect(reopened.includes('되돌기준 첫째 요청') && !reopened.includes('되돌둘째') && !reopened.includes('되돌셋째'), '다시 열면 되돌아가기 전 대화가 보임: ' + reopened.slice(-300));
  // Back to the very first request: nothing was said before it — the next request starts a new conversation.
  const start = await goBackTo(c, '되돌기준 첫째 요청', {files: false});
  expect(/처음으로 돌아가 새 대화/u.test(start.status) && /파일은 그대로/u.test(start.status), '처음으로 되돌아가기가 다름: ' + start.status);
  const fresh = await say(c, '되돌다섯째 요청', {timeout: 120000});
  expect(!fresh.failed && fresh.n === 1 && /Codex 새 대화 \(처음으로 되돌아감\)/u.test(fresh.text.slice(fresh.text.lastIndexOf('되돌다섯째 요청'))), '처음으로 돌아가 새 대화로 시작하지 않음: ' + fresh.text.slice(-200));
  for (const name of made()) rmSync(path.join(folders.big, name), {force: true});
  return `둘째 요청으로 되돌아감(명령 없이) → 대화에서 둘째·셋째 빠짐, ${file} 지움, 입력창에 요청 → 새 요청 #${next.n}(모델: ${got.join(' / ')}) → 다시 열어도 같음 → 첫 요청으로 되돌아가면 새 대화 #${fresh.n}`;
});

await scenario('작업 대화를 위로 올릴 때만 더 읽기 (12-28)', '한 세션에서 요청 13개 → 세션을 다시 열면 최근 5개만 → "이전 대화 더 보기"로 5개씩 더 → 저장 한도(12개)를 넘은 맨 처음 요청도 보관본에서 읽힘(되돌아가기 단추 없음)', async () => {
  await toConsole(c); await newSession(c); await chooseFolder(c, folders.big);
  for (let index = 1; index <= 13; index++) {
    const answer = await say(c, `쪽요청 ${String(index).padStart(2, '0')}번`, {timeout: 120000});
    expect(!answer.failed, `요청 ${index} 실패: ` + answer.text.slice(-200));
  }
  const seen = () => c.ev(`[...document.querySelectorAll('#snc-console .console-user-text')].map(item => item.textContent).filter(text => text.startsWith('쪽요청'))`);
  await newSession(c); await openSession(c, '쪽요청 01번');
  await c.until(`document.querySelector('#snc-console')?.innerText.includes('쪽요청 13번')`, '다시 연 세션', 15000);
  await c.until(`/이전 대화 더 보기 · 8개/u.test(document.querySelector('#snc-console .console-older')?.textContent ?? '')`, '이전 대화 8개 남음', 15000)
    .catch(async error => {
      const id = await c.ev(`[...document.querySelectorAll('#snc-console .console-session')].find(item => item.innerText.includes('쪽요청 01번'))?.parentElement.querySelector('.console-star')?.dataset.sessionId ?? ''`);
      const listed = (await c.api('/api/work-agent/list', {sessionId: id, limit: 50})).body;
      const whole = (await c.api('/api/work-agent/list', {sessionId: id})).body;
      throw new Error(error.message + ' · 단추: ' + await c.ev(`document.querySelector('#snc-console .console-older')?.textContent ?? '(없음)'`) + ' · 보이는 요청: ' + (await seen()).join()
        + ` · 서버 쪽(${id}): ` + (listed.runs ?? []).map(run => run.goal.slice(4, 6) + (run.archived ? 'A' : '')).join() + ' before ' + listed.runsBefore + ' · 전체: ' + (whole.runs ?? []).map(run => run.goal.slice(4, 6)).join());
    });
  const opened = await seen();
  expect(opened.length === 5 && opened[0] === '쪽요청 09번', '다시 열면 최근 5개만 보이지 않음: ' + opened.join());
  await c.ev(`document.querySelector('#snc-console .console-older').click()`);
  await c.until(`/이전 대화 더 보기 · 3개/u.test(document.querySelector('#snc-console .console-older')?.textContent ?? '')`, '한 쪽 더 읽음', 15000);
  const more = await seen();
  expect(more.length === 10 && more[0] === '쪽요청 04번', '위로 한 쪽(5개) 더 읽지 않음: ' + more.join());
  // Scrolled to the top: the rest is read by itself.
  await c.ev(`(() => { const box = document.querySelector('#snc-console .console-older').parentElement; box.scrollTop = 0; box.dispatchEvent(new Event('scroll')); })()`);
  await c.until(`!document.querySelector('#snc-console .console-older')`, '끝까지 읽음', 15000);
  const all = await seen();
  const buttons = await c.ev(`[...document.querySelectorAll('#snc-console .console-turn')].filter(item => item.querySelector('.console-user-text')?.textContent.startsWith('쪽요청')).map(item => Boolean(item.querySelector('[data-rewind-here]')))`);
  expect(all.length === 13 && all[0] === '쪽요청 01번' && buttons[0] === false && buttons.at(-1) === true, '끝까지 읽지 못함·보관본 표시가 다름: ' + all.join() + ' · ' + buttons.join());
  return `13개 요청 → 다시 열면 ${opened.length}개(${opened[0]}부터) + 이전 8개 → ${more.length}개 → 위로 올려 ${all.length}개, 맨 처음 요청은 보관본(되돌아가기 없음)`;
});

await scenario('Claude Code로도 작업 (12-23)', '설정 › AI API 연동에서 작업 엔진을 Claude Code로 → 명령 프롬프트 요청을 Claude Code가 앱의 AI API로 답(Claude 새 대화) → 파일 만들기 → 다음 요청은 같은 Claude 대화 → 429면 재시도 없이 바로 팝업', async () => {
  if (!existsSync(path.join(client, 'claude', `${process.platform}-${process.arch}`))) return '건너뜀: 이 PC에 앱의 Claude Code가 설치되어 있지 않음';
  const saved = (await c.api('/api/local-model/profile')).body;
  const save = engine => c.api('/api/local-model/save', {...saved, baseUrl: modelUrl, model: 'stand-in', wire_api: 'responses', apiKey: '', clearKey: false, engine});
  expect((await save('claude')).status === 200, '작업 엔진 저장 실패');
  try {
    expect((await c.api('/api/local-model/profile')).body.engine === 'claude', '설정에 Claude Code가 저장되지 않음');
    // 설정 › AI API 연동 shows it: the 작업 엔진 select on Claude Code.
    await c.ev(`location.hash = '#settings'`);
    await c.until(`[...document.querySelectorAll('.model-provider-settings legend')].some(item => item.textContent === '작업 엔진') && [...document.querySelectorAll('.model-provider-settings select')].some(item => item.value === 'claude' && [...item.options].map(option => option.textContent).join() === 'Codex,Claude Code')`, '설정의 작업 엔진 선택', 20000);
    await toConsole(c); await newSession(c); await chooseFolder(c, folders.big);
    const hello = await say(c, '클로드 안녕', {timeout: 120000});
    expect(!hello.failed && /Claude 새 대화/u.test(hello.text.slice(hello.text.lastIndexOf('클로드 안녕'))), 'Claude Code가 답하지 않음: ' + hello.text.slice(-400));
    const before = new Set(readdirSync(folders.big));
    const made = await say(c, '클로드 파일 만들어', {timeout: 120000});
    const added = readdirSync(folders.big).filter(name => !before.has(name));
    const tail = made.text.slice(made.text.lastIndexOf('클로드 파일 만들어'));
    expect(!made.failed && added.length === 1 && /Claude 대화 이어서/u.test(tail) && tail.includes(added[0]), 'Claude Code 파일 작업·대화 이어짐이 다름: ' + added.join() + ' ' + tail.slice(0, 400));
    for (const name of added) rmSync(path.join(folders.big, name), {force: true});
    // 여기로 되돌아가기: Claude Code's own conversation goes back too (resumed at what it said before that request).
    const back = await goBackTo(c, '클로드 파일 만들어');
    expect(/Claude 대화: 그 시점에서 이어 갑니다/u.test(back.status) && back.prompt === '클로드 파일 만들어' && !back.text.includes('클로드 파일 만들어'), 'Claude 대화가 되돌아가지 않음: ' + back.status);
    const went = await say(c, '클로드 되돌린뒤', {timeout: 120000});
    expect(!went.failed && went.n === 2 && modelUsers.at(-1).join('|') === '클로드 안녕|클로드 되돌린뒤' && /Claude 대화 이어서 \(되돌아간 시점부터\)/u.test(went.text.slice(went.text.lastIndexOf('클로드 되돌린뒤'))),
      'Claude가 되돌아간 시점에서 잇지 않음: ' + JSON.stringify(modelUsers.at(-1)) + ' ' + went.text.slice(-200));
    // Its shell: a command that writes waits for the app's approval card (mcp__snc__approve), then runs.
    await c.ev(`(() => { const p = document.querySelector('#snc-console textarea'); p.value = '클로드 승인명령'; p.dispatchEvent(new Event('input', {bubbles: true})); })()`);
    await c.ev(`document.querySelector('#snc-console .console-send:not([hidden])').click()`);
    await c.until(`!!document.querySelector('#snc-console .console-approval .console-primary')`, 'Claude 명령 승인 카드', 60000);
    const card = await c.ev(`document.querySelector('#snc-console .console-approval code')?.textContent ?? ''`);
    await c.ev(`document.querySelector('#snc-console .console-approval .console-primary').click()`);
    await c.until(`!!document.querySelector('#snc-console .console-send:not([hidden])') && /승인명령[\\s\\S]*작업 시간/.test(document.querySelector('#snc-console').innerText)`, '승인 뒤 끝남', 60000);
    expect(card.includes('echo ok > approved.txt') && existsSync(path.join(folders.big, 'approved.txt')), 'Claude 명령 승인·실행이 다름: ' + card);
    rmSync(path.join(folders.big, 'approved.txt'), {force: true});
    // The app's tools (mcp__snc__…): a lesson saved through save_lesson.
    const learned = await say(c, '클로드 학습해', {timeout: 120000});
    expect(!learned.failed && /학습/u.test(learned.text.slice(learned.text.lastIndexOf('클로드 학습해'))) && /테스트는 npm test로 돌린다/u.test(learned.text), 'Claude가 앱 도구(save_lesson)를 쓰지 못함: ' + learned.text.slice(-400));
    await say(c, '계속429 클로드', {timeout: 120000});
    await c.until(`!!document.querySelector('.console-resume-dialog[open]')`, 'Claude 429 뒤 팝업', 60000);
    const stopped = await consoleText(c);
    expect(/요청 제한\(429\)으로 작업이 멈췄습니다/u.test(stopped), 'Claude 429가 바로 멈추지 않음: ' + stopped.slice(-300));
    await c.ev(`document.querySelector('.console-resume-dialog .console-resume-actions .button.secondary').click()`);
    return `Claude Code ${hello.mark} → 파일 ${added[0]} (Claude 대화 이어서) → 명령 승인 카드 "${card}" → 실행 → 앱 도구 save_lesson → 429 바로 팝업`;
  } finally { await save('codex'); }
});

await scenario('블로그마다 다른 조회 방법 (12-23)', '목록·본문이 iframe이고 글이 javascript:goView로만 열리는 사내 블로그: 앱이 올린 글을 못 찾으면 "블로그에 없음"만 띄우지 않고 Codex가 그 블로그의 조회 방법을 다시 익힘 → 익힌 방법(iframe·글 번호→글 주소·스크립트 다음 페이지)으로 다시 비교하면 같음', async () => {
  const fake = createFakeKnowledgeBlog({accounts: {E7777: 'pw-7777'}, rich: true, custom: true});
  await fake.ready;
  await watchSent();
  try {
    const blog = fake.blogUrl();
    const saved = await c.api('/api/knowledge-blog/save', {settings: {urls: {common: blog + '/common', personal: blog + '/personal', resources: blog + '/resources'}, login: {account: 'E7777', password: 'pw-7777'}, layouts: {knowledge: {layout: defaultLayout}}}});
    expect(saved.status === 200, '블로그 설정 저장 실패: ' + JSON.stringify(saved.body).slice(0, 200));
    // (Saved without the screen: the page reads the blogs again.)
    await c.ev(`location.reload()`);
    await sleep(4000);
    await c.until(`!!document.querySelector('[data-nav=knowledge]') && !document.querySelector('[data-nav=knowledge]').classList.contains('locked')`, '지식 뱅크 열림', 30000);
    await watchSent();
    // The app's posts are already there (put earlier, by Codex or the app's learned way): every 지식 지도 document.
    const local = await commonDocuments(path.join(app, 'knowledge'), createBlogStore(path.join(app, 'ai-data-bank')));
    for (const doc of local.filter(doc => doc.origin === 'app')) fake.write('common', {title: doc.title, body: postBody(doc), author: 'E7777'});
    const posted = fake.boards.get('common').length;
    expect(posted > 20, '블로그에 올라간 글 ' + posted);
    // 블로그와 비교: the plain-link way finds none of them → not "블로그에 없음" for all, but Codex learns this blog's way.
    await c.ev(`location.hash = '#knowledge'`);
    await c.until(`!!document.querySelector('.knowledge-blog-board[data-board=common] [data-blog-action=compare]:not([disabled])')`, '비교 단추', 30000);
    await c.ev(`document.querySelector('.knowledge-blog-board[data-board=common] [data-blog-action=compare]').click()`);
    await attached(/다시 익히는 이유: 앱이 이 게시판[\s\S]*찾지 못했습니다[\s\S]*idPattern[\s\S]*postFrame/u, '조회 방법 다시 익히기 요청');
    const learn = (await c.api('/api/knowledge-blog/state', {})).body.last?.common?.learn;
    expect(learn?.folder, '익히기 폴더 없음');
    // What Codex saves after looking at the pages: this blog's own read way.
    writeFileSync(path.join(learn.folder, 'layout.json'), JSON.stringify({frame: '#list-frame', item: 'tr.row', link: 'td.subj a', title: 'td.subj a', next: 'a.pg-next',
      idFrom: 'onclick', idPattern: "goView\\('(\\d+)'\\)", postUrl: '/common/view?seq={id}', postFrame: '#body-frame', postTitle: '.view-title', postBody: '.content', postDate: '.date',
      checked: {listItems: 20, firstTitle: '', markers: 1}}));
    let last = null;
    for (const end = Date.now() + 300000; Date.now() < end; await sleep(1000)) {
      const now = (await c.api('/api/knowledge-blog/state', {})).body;
      if (now.job?.error && !now.job.running && now.settings?.layouts?.knowledge?.layout?.idPattern) throw new Error('익힌 방법으로 비교 실패: ' + now.job.error);
      // (The compare after learning replaces the learning's record, which still carried the earlier counts.)
      if (!now.job?.running && now.last?.common?.counts && !now.last.common.learn && now.settings?.layouts?.knowledge?.layout?.idPattern) { last = now.last.common; break; }
    }
    expect(last, '익힌 조회 방법으로 다시 비교하지 않음');
    expect(last.counts.same === posted && last.counts.upload === local.length - posted && last.counts.toApp === 0, '익힌 방법으로 비교: ' + JSON.stringify(last.counts) + ` (블로그 글 ${posted}, 앱 문서 ${local.length})`);
    return `iframe·goView 블로그에서 앱의 글 ${posted}개를 못 찾음 → Codex에 조회 방법 다시 익히기 → 익힌 방법으로 같음 ${last.counts.same} · 블로그에 없음 ${last.counts.upload}`;
  } finally { await fake.close(); }
});

await scenario('블로그 중복 글 정리 (12-24)', '올린 글의 주소를 남기고, 목록에 안 보이는 글은 그 주소·게시판 검색으로 확인해 다시 올리지 않음 · 같은 글이 두 번 이상 올라가 있으면 1개만 남기고 학습한 방법으로 삭제(확인 창 있는 삭제 단추, iframe 블로그)', async () => {
  const fake = createFakeKnowledgeBlog({accounts: {E5555: 'pw-5555'}, rich: true, custom: true});
  await fake.ready;
  try {
    const blog = fake.blogUrl();
    const bank = path.join(app, 'ai-data-bank', 'knowledge-blog');
    mkdirSync(path.join(bank, 'recipes'), {recursive: true});
    // What Codex saved: the write page, and the delete button of a post (a browser confirm box follows).
    writeFileSync(path.join(bank, 'recipes', 'knowledge.json'), JSON.stringify({write: {open: '{board}/write', title: 'input[name=title]', body: 'textarea[name=body]', submit: 'button[type=submit]'},
      delete: {button: '.btn-del'}}));
    // This blog's read way, with its search (a box and a script button in the list's iframe).
    const layout = {frame: '#list-frame', item: 'tr.row', link: 'td.subj a', title: 'td.subj a', next: 'a.pg-next', idFrom: 'onclick', idPattern: "goView\\('(\\d+)'\\)",
      postUrl: 'view?seq={id}', postFrame: '#body-frame', postTitle: '.view-title', postBody: '.content', postDate: '.date', searchInput: '#kw', searchButton: '.btn-search'};
    const saved = await c.api('/api/knowledge-blog/save', {settings: {urls: {common: blog + '/common', personal: blog + '/personal', resources: blog + '/resources'}, login: {account: 'E5555', password: 'pw-5555'},
      layouts: {knowledge: {layout}}}});
    expect(saved.status === 200 && saved.body.recipes?.knowledge, '블로그 설정 저장 실패: ' + JSON.stringify(saved.body).slice(0, 200));
    for (const text of ['중복 시험: 올린 글은 주소를 남긴다.', '중복 시험: 올리기 전에 게시판을 검색한다.', '중복 시험: 같은 글은 1개만 남긴다.'])
      expect((await c.api('/api/lessons/add', {text})).status === 200, '학습 추가 실패');
    const run = async action => {
      expect((await c.api('/api/knowledge-blog/start', {board: 'personal', action})).status === 200, action + ' 시작 실패');
      for (const end = Date.now() + 300000; Date.now() < end; await sleep(500)) {
        const now = (await c.api('/api/knowledge-blog/state', {})).body;
        if (!now.job?.running) { if (now.job?.error) throw new Error(action + ' 실패: ' + now.job.error); return now.last.personal; }
      }
      throw new Error(action + ' 끝나지 않음');
    };
    // First: every lesson posted the learned way, each address written down.
    const first = await run('prepare');
    const mine = () => fake.boards.get('personal/E5555') ?? [];
    expect(first.posted > 0 && first.upload.count === 0 && mine().length === first.posted, '처음 올리기: ' + JSON.stringify({posted: first.posted, left: first.upload, error: first.recipeError, onBlog: mine().length}));
    const addressFile = path.join(bank, 'posted.json');
    // (Earlier scenarios' blogs have their own lines: this blog's board, by its address.)
    const key = Object.keys(JSON.parse(readFileSync(addressFile, 'utf8'))).find(name => name.startsWith(`personal ${blog}/personal/E5555`));
    const addresses = JSON.parse(readFileSync(addressFile, 'utf8'))[key];
    expect(Object.keys(addresses).length === first.posted, '남긴 주소: ' + JSON.stringify(addresses));
    // Then: one post copied twice (posted again by mistake), one the list misses (its address known), one the list
    // misses with no address kept (only the search finds it).
    const posts = [...mine()];
    expect(posts.length >= 3, '시험할 글이 3개 미만: ' + posts.length);
    const [copied, atAddress, bySearch] = posts;
    for (const day of [1, 2]) fake.write('personal/E5555', {title: copied.title, body: copied.body, author: 'E5555', updatedAt: new Date(Date.now() + day * 1000).toISOString()});
    fake.hidden.add(atAddress.id).add(bySearch.id);
    const searchId = /\[SNC id=(\S+)/u.exec(bySearch.body)[1];
    const all = JSON.parse(readFileSync(addressFile, 'utf8'));
    delete all[key][searchId];
    writeFileSync(addressFile, JSON.stringify(all));
    const before = mine().length;
    // 블로그에 올리기: nothing posted again, the two copies deleted (the first posted one stays).
    const second = await run('prepare');
    const left = mine();
    // (The counts are as things are after the run: the two copies found (before) are deleted, none left.)
    expect(second.removed === 2 && second.before?.copies === 2 && second.counts.copies === 0 && second.found?.byAddress === 1 && second.found?.bySearch === 1 && second.counts.upload === 0 && !second.posted,
      '중복 정리: ' + JSON.stringify({before: second.before, counts: second.counts, read: second.read, held: second.titles?.held, found: second.found, removed: second.removed, copies: second.copies, posted: second.posted, error: second.recipeError}));
    expect(left.length === before - 2 && left.filter(post => post.title === copied.title && post.body === copied.body).map(post => post.id).join() === String(copied.id),
      '블로그에 남은 글: ' + JSON.stringify(left.map(post => [post.id, post.title])));
    // Once more: all the same, nothing twice.
    const third = await run('compare');
    expect(third.counts.copies === 0 && third.counts.upload === 0 && third.counts.same === left.length, '다시 비교: ' + JSON.stringify(third.counts));
    return `개별 글 ${first.posted}개 올림·주소 기록 → 같은 글 2개 더 올라감·2개는 목록에 안 보임 → 기록한 주소로 ${second.found.byAddress}·검색으로 ${second.found.bySearch} 찾아 다시 안 올림, 중복 ${second.removed}개 삭제(원래 글 남김) → 다시 비교 같음 ${third.counts.same}·중복 0`;
  } finally { await fake.close(); }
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
