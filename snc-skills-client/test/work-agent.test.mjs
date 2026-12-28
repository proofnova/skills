import assert from 'node:assert/strict';
import {chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {createAgentBrowser} from '../agent-browser.mjs';
import {commandPolicy, conversationHead, createWorkAgent, runProcess, workPath} from '../work-agent.mjs';

async function folder(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-work-agent-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return root;
}
async function finish(agent, id, onPending = () => {}) {
  for (const deadline = Date.now() + 80000; Date.now() < deadline;) {
    const state = agent.status({id});
    if (state.pending) onPending(state);
    if (state.status !== 'RUNNING') return state;
    await delay(25);
  }
  throw new Error('timeout');
}

// A stand-in for Codex that calls the app's tools listed in calls.json next to it, one after another, and answers with
// their outputs (a {fetchFrom: n} entry fetches the address shown in output n instead, as Codex would look at it).
const toolsCodex = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const url = JSON.parse(args.find(arg => arg.startsWith('mcp_servers.snc.url=')).slice('mcp_servers.snc.url='.length));
const say = event => process.stdout.write(JSON.stringify(event) + String.fromCharCode(10));
let id = 0;
const rpc = (method, params) => fetch(url, {method: 'POST', headers: {'content-type': 'application/json', authorization: 'Bearer ' + process.env.SNC_CODEX_TOKEN},
  body: JSON.stringify({jsonrpc: '2.0', id: ++id, method, params})}).then(response => response.json());
const address = text => (text.match(/http:[/][/]127[.]0[.]0[.]1:[0-9]+[/]?/) ?? [])[0];
fs.writeFileSync(path.join(__dirname, 'args.json'), JSON.stringify(args));
process.stdin.resume();
process.stdin.on('end', async () => {
  say({type: 'thread.started', thread_id: 'thread'});
  say({type: 'turn.started'});
  await rpc('initialize', {protocolVersion: '2025-06-18'});
  const outputs = [];
  for (const call of JSON.parse(fs.readFileSync(path.join(__dirname, 'calls.json'), 'utf8'))) {
    if (call.fetchFrom !== undefined) {
      outputs.push({text: await fetch(address(outputs[call.fetchFrom].text)).then(response => response.text(), error => 'ERR ' + error.message)});
      continue;
    }
    const reply = (await rpc('tools/call', {name: call.tool, arguments: call.args ?? {}})).result;
    outputs.push({text: reply.content[0].text, error: Boolean(reply.isError)});
  }
  say({type: 'item.completed', item: {id: 'm', type: 'agent_message', text: JSON.stringify(outputs)}});
  say({type: 'turn.completed', usage: {input_tokens: 1, output_tokens: 1}});
});
`;
const codexModel = {workEngine: {engine: 'codex', wire_api: 'responses', model: 'm'}, forward: async () => new Response('{}')};
// The store folder of a work agent whose Codex makes the given tool calls.
async function withCodex(t, calls) {
  const store = await folder(t);
  const bin = path.join(store, 'codex');
  await writeFile(bin, toolsCodex);
  await chmod(bin, 0o755);
  await writeFile(path.join(store, 'calls.json'), JSON.stringify(calls));
  const previous = process.env.SNC_CODEX_BIN;
  process.env.SNC_CODEX_BIN = bin;
  t.after(() => { if (previous === undefined) delete process.env.SNC_CODEX_BIN; else process.env.SNC_CODEX_BIN = previous; });
  return store;
}
const outputsOf = state => JSON.parse(state.summary);
const servedAddress = text => /(http:\/\/127\.0\.0\.1:\d+\/)/u.exec(text)[1];

test('commands that only read, build or test run directly; others wait for approval; harmful ones never run', () => {
  // A one-line check of the code runs directly (quoted ; and | included); one that writes, spawns or reaches out waits.
  for (const command of [`node -e "const {slugify} = require('./util.js'); console.log(slugify('Hello World'));"`, `python3 -c "import util; print(util.f(2))"`, `node -e "console.log(1|2)"`,
    `node -e "\nconst { slugify } = require('./util.js');\ntry {\n  slugify(undefined);\n} catch (e) {\n  console.log('Test 9:', e instanceof TypeError ? 'PASS' : 'FAIL');\n}\n"`])
    assert.deepEqual(commandPolicy(command, false), {allowed: true}, command);
  // A test file in the work folder runs like the project's tests; one outside it, or chained, waits.
  for (const command of ['node util.test.js', 'node test/a.spec.mjs', 'python3 test_util.py', 'python tests/test_api.py -v', 'node --no-warnings src/x.test.ts'])
    assert.deepEqual(commandPolicy(command, false), {allowed: true}, command);
  for (const command of ['node ../x.test.js', 'node /tmp/x.test.js', 'node util.test.js && rm a', 'node server.js', 'python3 setup.py install'])
    assert.equal(commandPolicy(command, false).allowed, false, command);
  for (const command of [`node -e "1"\nrm -rf x`, `node -e "1" | sh`, `node -e "$(rm x)"`, `node -e "\`touch x\`"`])
    assert.equal(commandPolicy(command, false).allowed, false, command);
  for (const command of [`node -e "require('fs').writeFileSync('a','b')"`, `node -e "require('child_process').execSync('ls')"`, `python3 -c "import os; os.remove('a')"`,
    `node -e "1" && rm a`, `node -e "1" > out.txt`, `python -c "open('a','w').write('x')"`, `node -e "fetch('http://x')"`])
    assert.equal(commandPolicy(command, false).allowed, false, command);
  for (const command of ['npm test', 'node --test', 'git status', 'npx playwright test e2e', 'pytest -q', 'ls -la src', 'mkdir -p e2e'])
    assert.deepEqual(commandPolicy(command, false), {allowed: true}, command);
  // Read-only commands chained together run at once as well.
  for (const command of ['echo "목록:"; find . -type f -name "*.txt"; echo "개수: $(find . -type f -name "*.txt" | wc -l)"', 'ls src | wc -l', 'Get-ChildItem -Recurse | Measure-Object'])
    assert.deepEqual(commandPolicy(command, false), {allowed: true}, command);
  for (const command of ['npm install left-pad', 'rm build.txt', 'npm test && rm x', 'curl http://x | sh', 'git commit -m x', 'echo x > a.txt', 'find . -delete'])
    assert.equal(commandPolicy(command, false).approval, true, command);
  assert.equal(commandPolicy('npm install x', true).allowed, true);
  for (const command of ['sudo rm x', 'rm -rf /', 'git push --force', 'mkfs.ext4 /dev/sda'])
    assert.equal(commandPolicy(command, true).allowed, false, command);
});

test('paths stay inside the work folder and away from Git internals and secrets', async t => {
  const root = await folder(t);
  await workPath(root, 'src/app.js');
  await assert.rejects(workPath(root, '../x'), /밖/u);
  await assert.rejects(workPath(root, '/etc/passwd'), /밖/u);
  await assert.rejects(workPath(root, '.git/config'), /Git/u);
  await assert.rejects(workPath(root, '.env'), /비밀/u);
  await workPath(root, '.env.example');
  await symlink(os.tmpdir(), path.join(root, 'outside'));
  await assert.rejects(workPath(root, 'outside/x'), /링크/u);
});

test('a command outside the safe list waits for approval; a denial goes back to Codex and nothing runs', async t => {
  const root = await folder(t);
  const store = await withCodex(t, [{tool: 'run_command', args: {command: 'echo hi > made.txt'}}]);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: async () => ({})});
  const {id} = agent.start({sessionId: 's2', goal: '파일 만들어줘', connection: async () => codexModel});
  let pending;
  const state = await finish(agent, id, current => {
    if (pending) return;
    pending = current.pending;
    assert.equal(current.phase, 'APPROVAL');
    agent.approve({id, decision: 'deny'});
  });
  assert.deepEqual(pending, {kind: 'run', command: 'echo hi > made.txt'});
  const [denied] = outputsOf(state);
  assert.equal(denied.error, true);
  assert.match(denied.text, /허용하지 않았습니다/u);
  await assert.rejects(readFile(path.join(root, 'made.txt')));
});

test('Codex 전체 허용: Codex runs without its sandbox and the app asks nothing, but harmful commands are still refused', async t => {
  const root = await folder(t);
  const store = await withCodex(t, [{tool: 'run_command', args: {command: 'echo hi > made.txt'}}, {tool: 'run_command', args: {command: 'sudo rm -rf build'}}]);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: async () => ({})});
  const full = {...codexModel, workEngine: {...codexModel.workEngine, fullAccess: true}};
  const {id} = agent.start({sessionId: 'fa', goal: '파일 만들어줘', connection: async () => full});
  let asked = false;
  const state = await finish(agent, id, () => { asked = true; });
  assert.equal(asked, false, 'no approval card');
  const [made, harmful] = outputsOf(state);
  assert.match(made.text, /^종료 코드 0/u);
  assert.equal((await readFile(path.join(root, 'made.txt'), 'utf8')).trim(), 'hi');
  assert.equal(harmful.error, true);
  assert.match(harmful.text, /되돌릴 수 없는 명령/u);
  const args = JSON.parse(await readFile(path.join(store, 'args.json'), 'utf8'));
  assert.equal(args[args.indexOf('-s') + 1], 'danger-full-access');
  assert.match(args.find(arg => arg.startsWith('developer_instructions=')), /full access/u);
  // Off (the default): the workspace-write sandbox.
  const other = await withCodex(t, []);
  const second = createWorkAgent({directory: other, folderOf: async () => root, browser: async () => ({})});
  await finish(second, second.start({sessionId: 'fb', goal: '확인', connection: async () => codexModel}).id);
  const defaults = JSON.parse(await readFile(path.join(other, 'args.json'), 'utf8'));
  assert.equal(defaults[defaults.indexOf('-s') + 1], 'workspace-write');
});

test('Codex file citations in an answer show as the files they name, relative to the work folder', async () => {
  const {codexMarkup} = await import('../work-agent.mjs');
  assert.equal(codexMarkup('PDF로 정리했습니다.\n\n:codex-file-citation{path="/work/app/reports/a.pdf" purpose="output"}', '/work/app'),
    'PDF로 정리했습니다.\n\n📄 `reports/a.pdf`');
  assert.equal(codexMarkup(':codex-file-citation{path="/elsewhere/b.txt"}', '/work/app'), '📄 `/elsewhere/b.txt`');
  assert.equal(codexMarkup('그대로 :codex-file-citation{purpose="x"} 끝'), '그대로  끝');
});

test('save_pdf: Codex saves a report as a PDF in the chosen template inside the work folder, shown as a new file', async t => {
  const root = await folder(t);
  const report = {title: '주간 보고', summary: '요약', facts: [{label: '완료', value: '3건'}], sections: [{heading: '진행', rows: [{title: '로그인', fields: [{label: '상태', value: '완료'}]}]}]};
  const store = await withCodex(t, [{tool: 'save_pdf', args: report}, {tool: 'save_pdf', args: {title: '밖', path: '../escape.pdf'}},
    {tool: 'save_pdf', args: {title: '경로 지정', path: 'docs/out'}}]);
  const rendered = [];
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: async () => ({}),
    renderPdf: async input => { rendered.push(input); return {bytes: Buffer.from('%PDF-1.7 test'), template: 'review'}; }});
  const {id} = agent.start({sessionId: 'pdf', goal: '주간 보고 PDF로 만들어줘', connection: async () => codexModel});
  const state = await finish(agent, id);
  const [saved, escaped, named] = outputsOf(state);
  assert.ok(saved.text.startsWith('reports/주간 보고.pdf에 PDF를 저장했습니다 (양식: review'), saved.text);
  assert.equal((await readFile(path.join(root, 'reports', '주간 보고.pdf'))).toString(), '%PDF-1.7 test');
  assert.deepEqual(rendered[0], {kind: 'document', ...report});
  assert.equal(escaped.error, true, 'outside the work folder');
  assert.ok(named.text.startsWith('docs/out.pdf에 PDF를 저장'), named.text);
  // The new PDF shows as a change of the run (and can be undone with it).
  assert.ok(state.changes.some(change => change.path === 'reports/주간 보고.pdf'), JSON.stringify(state.changes));
});

// A spec that opens the site and proves the page is a tab of the SNC work browser (listed by its DevTools endpoint).
const workBrowserSpec = (importLine, origin) => `${importLine}
test('plain page', async ({page}) => {
  await page.goto('${origin}');
  await expect(page.getByRole('heading')).toHaveText('로그인');
  const tabs = await (await fetch(process.env.SNC_BROWSER_CDP.replace(/\\/?$/, '/json/list'))).json();
  expect(tabs.some(tab => tab.url.startsWith('${origin}'))).toBe(true);
});
`;

test('E2E: Codex runs a snc-e2e test and a plain Playwright test in the SNC work browser (e2e_test and npx playwright test)', {timeout: 90000}, async t => {
  const root = await folder(t);
  const site = createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end('<title>Login</title><h1>로그인</h1><button onclick="document.querySelector(\'h1\').textContent=\'환영합니다\'">들어가기</button>');
  });
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { site.close(resolve); site.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${site.address().port}`;
  await mkdir(path.join(root, 'e2e'));
  // An ES module project: 'snc-e2e' is resolved by the app's hook, not NODE_PATH.
  await writeFile(path.join(root, 'package.json'), '{"type":"module"}\n');
  await writeFile(path.join(root, 'playwright.config.js'), "import {defineConfig} from '@playwright/test';\nexport default defineConfig({testDir: './e2e', workers: 1});\n");
  await writeFile(path.join(root, 'e2e', 'plain.spec.js'), workBrowserSpec('import {test, expect} from \'@playwright/test\';', origin));
  // The test Codex wrote in its sandbox.
  await writeFile(path.join(root, 'e2e', 'login.spec.js'), `import {test, expect} from 'snc-e2e';\ntest('login', async ({page}) => {\n  await page.goto('${origin}');\n  await page.getByRole('button', {name: '들어가기'}).click();\n  await expect(page.getByRole('heading')).toHaveText('환영합니다');\n});\n`);
  const preview = createAgentBrowser();
  t.after(() => preview.close());
  const store = await withCodex(t, [{tool: 'e2e_test'}, {tool: 'run_command', args: {command: 'npx playwright test e2e/login.spec.js'}}]);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: (action, input) => preview.request(action, input)});
  const {id} = agent.start({sessionId: 's4', goal: '로그인 E2E 테스트 실행해줘', connection: async () => codexModel});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  const [e2e, npx] = outputsOf(state);
  assert.match(e2e.text, /종료 코드 0[\s\S]*2 passed/u, e2e.text);
  // The same test through "npx playwright test": the bundled Playwright runs it, nothing is downloaded.
  assert.match(npx.text, /앱에 포함된 Playwright[\s\S]*1 passed/u, npx.text);
});

test('E2E: a CommonJS project\'s plain @playwright/test page test runs in the work browser', {timeout: 90000}, async t => {
  const root = await folder(t);
  const site = createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end('<title>Login</title><h1>로그인</h1>');
  });
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { site.close(resolve); site.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${site.address().port}`;
  await mkdir(path.join(root, 'tests'));
  await writeFile(path.join(root, 'package.json'), '{"name":"cjs-site"}\n');
  await writeFile(path.join(root, 'tests', 'home.spec.js'), workBrowserSpec("const {test, expect} = require('@playwright/test');", origin));
  const preview = createAgentBrowser();
  t.after(() => preview.close());
  const store = await withCodex(t, [{tool: 'run_command', args: {command: 'npx playwright test'}}]);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: (action, input) => preview.request(action, input)});
  const {id} = agent.start({sessionId: 's4c', goal: 'E2E 돌려줘', connection: async () => codexModel});
  const [run] = outputsOf(await finish(agent, id));
  assert.match(run.text, /앱에 포함된 Playwright[\s\S]*1 passed/u, run.text);
});

test('E2E: a page served with serve_folder opens by relative path (baseURL is the served address)', {timeout: 90000}, async t => {
  const root = await folder(t);
  await writeFile(path.join(root, 'index.html'), '<title>Home</title><h1>홈</h1>');
  await mkdir(path.join(root, 'e2e'));
  await writeFile(path.join(root, 'e2e', 'home.spec.js'), "const {test, expect} = require('@playwright/test');\ntest('home', async ({page}) => {\n  await page.goto('/index.html');\n  await expect(page.getByRole('heading')).toHaveText('홈');\n});\n");
  const preview = createAgentBrowser();
  t.after(() => preview.close());
  const store = await withCodex(t, [{tool: 'serve_folder', args: {path: '.'}}, {tool: 'e2e_test'}]);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: (action, input) => preview.request(action, input)});
  const {id} = agent.start({sessionId: 'sb', goal: 'E2E', connection: async () => codexModel});
  const [served, e2e] = outputsOf(await finish(agent, id));
  assert.match(served.text, /상대 경로/u);
  assert.match(e2e.text, /1 passed/u, e2e.text);
});

test('serve_folder gives a static folder an http address, and a background command keeps running until the work ends', async t => {
  const root = await folder(t);
  await mkdir(path.join(root, 'site'));
  await writeFile(path.join(root, 'site', 'index.html'), '<h1>안녕</h1>');
  await writeFile(path.join(root, 'server.cjs'), "require('http').createServer((q,s)=>s.end('pong')).listen(0,'127.0.0.1',function(){console.log('listening on http://127.0.0.1:'+this.address().port+'/')});");
  const store = await withCodex(t, [{tool: 'serve_folder', args: {path: 'site'}}, {fetchFrom: 0},
    {tool: 'run_command', args: {command: 'node server.cjs', background: true}}, {tool: 'background_output', args: {id: 1}}, {fetchFrom: 3}]);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: async () => ({})});
  const {id} = agent.start({sessionId: 's7', goal: '서버', connection: async () => codexModel});
  let asked;
  // "node server.cjs" is not a read/build/test command: it waits for approval.
  const state = await finish(agent, id, current => { if (!asked) { asked = current.pending.command; agent.approve({id, decision: 'once'}); } });
  assert.equal(asked, 'node server.cjs');
  const outputs = outputsOf(state);
  assert.match(outputs[1].text, /안녕/u);
  assert.match(outputs[3].text, /#1 node server\.cjs · 실행 중/u);
  assert.equal(outputs[4].text, 'pong');
  // Both ended with the work.
  await delay(300);
  for (const index of [0, 3]) await assert.rejects(fetch(servedAddress(outputs[index].text)));
});

test('a command that exits with an error shows as a failed step, with a one-line label', async t => {
  const root = await folder(t);
  const store = await withCodex(t, [{tool: 'run_command', args: {command: 'node --test missing.test.js\n# 두 번째 줄'}}]);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: async () => ({})});
  const {id} = agent.start({sessionId: 's9', goal: '테스트', connection: async () => codexModel});
  // A test run and a comment only read: no approval needed.
  const state = await finish(agent, id);
  const step = state.steps.find(item => item.action === 'run');
  assert.equal(step.ok, false);
  assert.equal(step.label, '명령 실행 · node --test missing.test.js …');
});

test('a timed-out command is ended with everything it started, even after its shell exited', {skip: process.platform === 'win32'}, async () => {
  const started = Date.now();
  const result = await runProcess(`"${process.execPath}" -e "setInterval(() => {}, 1000)" & echo started`, [], {cwd: os.tmpdir(), shell: true, timeout: 1500, env: process.env});
  assert.equal(result.timedOut, true);
  assert.match(result.output, /started/u);
  assert.ok(Date.now() - started < 6000);
});

test('a script from an answer runs in the work folder: safe lines at once, changes after approval, harmful never', async t => {
  const {scriptPolicy, scriptRunner} = await import('../work-agent.mjs');
  assert.deepEqual(scriptPolicy('# list\nls -la\necho done', false), {allowed: true});
  assert.equal(scriptPolicy('touch a.txt', false).approval, true);
  // A script that only reads runs at once, also with pipes, $(…), variables and loops, in bash or PowerShell.
  for (const script of ['find . -name "*.txt" | sort\ncount=$(find . -name "*.txt" | wc -l)\necho "총 $count"', 'for f in *.txt; do wc -l "$f"; done',
    'Get-ChildItem -Recurse -Filter *.txt | Select-Object FullName\n$count = (Get-ChildItem -Recurse -Filter *.txt | Measure-Object).Count\nWrite-Output "총 $count"'])
    assert.deepEqual(scriptPolicy(script, false), {allowed: true}, script);
  // Writing, deleting, installing, downloading or redirecting into a file asks first.
  for (const script of ['find . -name "*.log" -delete', 'echo hi > a.txt', 'Get-ChildItem *.tmp | Remove-Item', 'npm install lodash', 'ls | xargs rm', 'sed -i s/a/b/ f', '(Remove-Item x)'])
    assert.equal(scriptPolicy(script, false).approval, true, script);
  assert.equal(scriptPolicy('ls\nsudo rm -rf /x', true).allowed, false);
  assert.equal(scriptRunner('powershell', 'win32').run('s.ps1')[0], 'powershell.exe');
  assert.equal(scriptRunner('cmd', 'linux').error !== undefined, true);
  assert.equal(scriptRunner('bash', 'linux').run('s.sh')[0], 'bash');
  if (process.platform === 'win32') return;
  const root = await folder(t);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({})});
  const safe = agent.start({sessionId: 'sc1', goal: '스크립트', mode: 'script', script: 'echo 안녕\nls', language: 'bash', connection: async () => null});
  const done = await finish(agent, safe.id);
  assert.equal(done.status, 'COMPLETED', done.error);
  assert.equal(done.result, 'pass');
  assert.match(done.summary, /안녕/u);
  const asked = agent.start({sessionId: 'sc2', goal: '스크립트', mode: 'script', script: 'printf hi > made.txt', language: 'sh', connection: async () => null});
  for (let index = 0; index < 100 && !agent.status({id: asked.id}).pending; index++) await delay(20);
  assert.equal(agent.status({id: asked.id}).pending.kind, 'script');
  agent.approve({id: asked.id, decision: 'once'});
  assert.equal((await finish(agent, asked.id)).result, 'pass');
  assert.equal(await readFile(path.join(root, 'made.txt'), 'utf8'), 'hi');
  const failing = agent.start({sessionId: 'sc3', goal: '스크립트', mode: 'script', script: 'ls no-such-dir', language: 'bash', connection: async () => null});
  assert.equal((await finish(agent, failing.id)).result, 'fail');
  assert.throws(() => agent.start({sessionId: 'sc4', goal: 'x', mode: 'script', script: 'ls', language: 'python', connection: async () => null}), /스크립트/u);
});

test('command output stays UTF-8 when a Korean character is split across chunks, and CP949 output is read on Windows', async () => {
  const {outputDecoder, utf8Shell, commandEnvironment} = await import('../work-agent.mjs');
  const bytes = Buffer.from('한글 출력 ✓ 😀 끝', 'utf8');
  const split = outputDecoder('linux');
  let text = '';
  for (const byte of bytes) text += split(Buffer.from([byte]));
  assert.equal(text + split.end(), '한글 출력 ✓ 😀 끝');
  // "한글 오류" in CP949, as cmd.exe or PowerShell writes it to a pipe on a Korean Windows PC, cut mid-character.
  const legacy = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x20, 0xbf, 0xc0, 0xb7, 0xf9]);
  const windows = outputDecoder('win32');
  assert.equal(windows(Buffer.from('ok ')) + windows(legacy.subarray(0, 3)) + windows(legacy.subarray(3)) + windows.end(), 'ok 한글 오류');
  assert.equal(utf8Shell('dir', 'win32'), 'chcp 65001>nul & dir');
  assert.equal(utf8Shell('ls', 'linux'), 'ls');
  assert.equal(commandEnvironment().PYTHONUTF8, '1');
  const script = 'const b=Buffer.from("가나다라 마바사","utf8");let i=0;const t=setInterval(()=>{process.stdout.write(b.subarray(i,i+1));if(++i>=b.length)clearInterval(t);},2);';
  const result = await runProcess(process.execPath, ['-e', script], {cwd: os.tmpdir(), timeout: 10000, env: process.env});
  assert.equal(result.output, '가나다라 마바사');
});

test('what comes with a request (files, images, skills) reaches Codex: files and images saved for it, images attached, skills named', async t => {
  const root = await folder(t);
  const store = await withCodex(t, []);
  // This Codex answers with what it was given: its prompt, its arguments and the attached file as it read it.
  await writeFile(path.join(store, 'codex'), `#!/usr/bin/env node
const fs = require('node:fs');
let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { prompt += chunk; });
process.stdin.on('end', () => {
  const file = prompt.split(String.fromCharCode(10)).find(line => line.endsWith('요구사항.txt')).slice(2);
  const text = JSON.stringify({prompt, args: process.argv.slice(2), file: fs.readFileSync(file, 'utf8')});
  process.stdout.write(JSON.stringify({type: 'item.completed', item: {id: 'm', type: 'agent_message', text}}) + String.fromCharCode(10));
});
`);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: async () => ({})});
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const {id} = agent.start({sessionId: 'al', goal: '첨부를 보고 정리해줘', connection: async () => codexModel,
    attachments: [{name: '../요구사항.txt', text: '로그인은 이메일로'}], images: [{name: '화면.png', mime: 'image/png', base64: png}], skills: ['snc-review']});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  const given = JSON.parse(state.summary);
  assert.match(given.prompt, /^첨부를 보고 정리해줘\n\n첨부 파일 \(사용자가 보낸 파일, 읽기만\):\n- .*요구사항\.txt\n첨부 이미지 \(함께 보냄\):\n- .*화면\.png\n적용할 스킬 .*: snc-review$/u);
  // The file's name is kept to itself (no ../), and its content is there for Codex to read.
  assert.doesNotMatch(given.prompt, /\.\.\//u);
  assert.equal(given.file, '로그인은 이메일로');
  const image = given.args.find(arg => arg.startsWith('--image='));
  assert.match(image, /화면\.png$/u);
  assert.equal(given.args.at(-1), '-');
  assert.equal(state.along, undefined, 'what came along is not kept in the run\'s status');
  // The saved copies are removed when the work ends.
  await assert.rejects(readFile(image.slice('--image='.length)));
});

test('file and folder tags reach Codex as paths (relative to the work folder when inside it) and stay with the run', async t => {
  const root = await folder(t);
  const store = await withCodex(t, []);
  await writeFile(path.join(store, 'codex'), `#!/usr/bin/env node
let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { prompt += chunk; });
process.stdin.on('end', () => {
  process.stdout.write(JSON.stringify({type: 'item.completed', item: {id: 'm', type: 'agent_message', text: JSON.stringify({prompt})}}) + String.fromCharCode(10));
});
`);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: async () => ({})});
  const outside = path.join(os.tmpdir(), '다른 폴더', 'spec.md');
  const {id} = agent.start({sessionId: 'tags', goal: '태그한 것 보고 정리해줘', connection: async () => codexModel,
    references: [{path: 'src/app.js', kind: 'file'}, {path: path.join(root, 'docs'), kind: 'folder'}, {path: outside, kind: 'file'},
      {path: 'bad', kind: 'drive'}, {path: '', kind: 'file'}]});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  const {prompt} = JSON.parse(state.summary);
  assert.ok(prompt.endsWith(['태그한 것 보고 정리해줘', '',
    '사용자가 태그로 직접 고른 파일·폴더 (요청이 가리키는 대상입니다. 아래 경로를 그대로 써서 먼저 읽으세요. 작업 폴더 밖의 경로도 사용자가 고른 것이니 읽어도 됩니다):',
    '- 파일: "src/app.js"', '- 폴더: "docs"', `- 파일: "${outside}"`].join('\n')), prompt);
  assert.deepEqual(state.tags.map(tag => tag.path), ['src/app.js', path.join(root, 'docs'), outside]);
  assert.equal(state.along, undefined);
});

test('a run reuses: an unchanged file\'s copy for undo is linked from the last run, and its timing shows each part of starting', async t => {
  const {readdir, stat} = await import('node:fs/promises');
  const root = await folder(t);
  await writeFile(path.join(root, 'kept.txt'), 'same\n');
  await writeFile(path.join(root, 'edited.txt'), 'before\n');
  const store = await withCodex(t, []);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: async () => ({})});
  const first = await finish(agent, agent.start({sessionId: 'r1', goal: '하나', connection: async () => codexModel}).id);
  for (const name of ['loop', 'context', 'launch', 'snapshot', 'spawn', 'thread', 'turn', 'first']) assert.ok(Number.isInteger(first.timing[name]), name);
  await writeFile(path.join(root, 'edited.txt'), 'after, longer\n');
  const second = await finish(agent, agent.start({sessionId: 'r1', goal: '둘', connection: async () => codexModel}).id);
  // The shared copies of the work folder: the edited file replaced, the unchanged one the same file (inode) as before.
  const {createHash} = await import('node:crypto');
  const base = path.join(store, 'backups', '.base');
  const [shared] = await readdir(base);
  const inode = async name => (await stat(path.join(base, shared, createHash('sha256').update(name).digest('hex')))).ino;
  assert.equal(await readFile(path.join(base, shared, createHash('sha256').update('edited.txt').digest('hex')), 'utf8'), 'after, longer\n');
  const keptBefore = await inode('kept.txt');
  await writeFile(path.join(root, 'third.txt'), 'new\n');
  await finish(agent, agent.start({sessionId: 'r1', goal: '셋', connection: async () => codexModel}).id);
  assert.equal(await inode('kept.txt'), keptBefore, 'an unchanged file is not copied again');
  assert.ok(second.timing.snapshot >= 0);
  // Undo still has every file's content from before the run (the edited file as it was then).
  assert.equal((await readdir(path.join(base, shared))).length, 3);
});

test('공개 테스트: with viewers\' browsers connected, an E2E test runs in each of them at once, at a person\'s pace with the cursor shown', {timeout: 120000}, async t => {
  const root = await folder(t);
  const site = createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end('<title>Login</title><h1>로그인</h1><button onclick="document.querySelector(\'h1\').textContent=\'환영합니다\'">들어가기</button>');
  });
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { site.close(resolve); site.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${site.address().port}`;
  await mkdir(path.join(root, 'e2e'));
  await writeFile(path.join(root, 'package.json'), '{"type":"module"}\n');
  await writeFile(path.join(root, 'playwright.config.js'), "import {defineConfig} from '@playwright/test';\nexport default defineConfig({testDir: './e2e', workers: 1});\n");
  await writeFile(path.join(root, 'e2e', 'login.spec.js'), `import {test, expect} from 'snc-e2e';
test('login', async ({page}) => {
  expect(process.env.SNC_E2E_SLOW_MO).toBe('450');
  await page.goto('${origin}');
  await expect(page.locator('[data-snc-cursor]')).toHaveCount(1);
  await page.getByRole('button', {name: '들어가기'}).click();
  await expect(page.getByRole('heading')).toHaveText('환영합니다');
});\n`);
  // Two viewers' browsers (two browsers of this PC stand in for them), connected for 공개 테스트.
  const viewers = createAgentBrowser();
  t.after(() => viewers.close());
  await viewers.request('start', {});
  const opened = await viewers.request('start', {});
  const endpoints = opened.browsers.map(item => item.endpoint);
  assert.equal(endpoints.length, 2);
  const preview = createAgentBrowser();
  t.after(() => preview.close());
  for (const endpoint of endpoints) await preview.request('connect', {endpoint, presentation: true, remote: true});
  assert.deepEqual((await preview.request('status', {})).browsers.map(item => item.presentation), [true, true]);
  const store = await withCodex(t, [{tool: 'e2e_test'}]);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: (action, input) => preview.request(action, input)});
  const {id} = agent.start({sessionId: 's-public', goal: '로그인 테스트 공개해줘', connection: async () => codexModel});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  const [e2e] = outputsOf(state);
  for (const [index, endpoint] of endpoints.entries())
    assert.match(e2e.text, new RegExp(`공개 테스트 ${index + 1}/2 · ${endpoint.replace(/[.]/gu, '\\.')} · 통과[\\s\\S]*?1 passed`, 'u'), e2e.text);
});

// What a failed Codex turn says about the model server's limits: a 429 (the work stops for 다시 이어서 하기), briefly
// down (waited out, the work goes on) or a used-up plan window or balance (said plainly), else not about limits.
test('rate limits in a Codex failure: a 429 stops at once, brief outages are waited out, a used-up plan is said plainly', async () => {
  const {rateLimited} = await import('../work-agent.mjs');
  assert.equal(rateLimited('exceeded retry limit, last status: 429 Too Many Requests'), 'limit');
  assert.equal(rateLimited('{"error":{"code":"1302","message":"并发数过高"}}'), 'limit');
  assert.equal(rateLimited('stream disconnected before completion'), 'busy');
  assert.equal(rateLimited('503 Service Unavailable'), 'busy');
  assert.equal(rateLimited('{"error":{"code":"1308","message":"usage limit"}}'), 'usage');
  assert.equal(rateLimited('insufficient_quota'), 'usage');
  assert.equal(rateLimited('file not found at line 13080'), null);
  assert.equal(rateLimited('invalid model'), null);
});

// 세션 진단: Codex's record file of a thread is found under sessions/YYYY/MM/DD, and its last lines are read.
test('the session debug view finds a thread\'s Codex record and reads its last lines', async t => {
  const {threadFiles, tailLines} = await import('../work-agent.mjs');
  const folder = await mkdtemp(path.join(os.tmpdir(), 'snc-debug-'));
  t.after(() => rm(folder, {recursive: true, force: true}));
  const day = path.join(folder, '2026', '12', '23');
  await mkdir(day, {recursive: true});
  const file = path.join(day, 'rollout-2026-12-23T10-00-00-thread-abc.jsonl');
  await writeFile(file, Array.from({length: 30}, (_, index) => JSON.stringify({n: index, text: 'x'.repeat(index === 29 ? 500 : 3)})).join('\n') + '\n');
  await writeFile(path.join(day, 'rollout-other.jsonl'), '{}\n');
  const found = await threadFiles(folder, new Set(['thread-abc', 'thread-gone']));
  assert.equal(found.get('thread-abc')?.path, file);
  assert.equal(found.has('thread-gone'), false);
  const tail = await tailLines(file, 3);
  assert.equal(tail.length, 3);
  assert.match(tail[0], /"n":27/u);
  assert.ok(tail[2].endsWith('…') && tail[2].length === 401);
  assert.deepEqual(await tailLines(path.join(folder, 'none.jsonl'), 3), []);
  assert.deepEqual([...(await threadFiles(path.join(folder, 'missing'), new Set(['a'])))], []);
});

// 다시 이어서 하기 from a past step: files changed at that step or after it (in that run and later runs) go back to
// their content right before it; a file made after it is removed; earlier changes stay.
test('rewind puts the work folder back to right before a chosen step', async t => {
  const {createHash} = await import('node:crypto');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'snc-rewind-'));
  const folder = await mkdtemp(path.join(os.tmpdir(), 'snc-rewind-work-'));
  t.after(() => Promise.all([rm(directory, {recursive: true, force: true}), rm(folder, {recursive: true, force: true})]));
  const keep = async (run, step, text) => { await mkdir(path.join(directory, 'backups', run, 'steps'), {recursive: true}); await writeFile(path.join(directory, 'backups', run, 'steps', String(step)), text); };
  // run a: step 1 edits a.txt (v0→v1), step 2 edits a.txt (v1→v2), step 3 makes new.txt; run b: step 1 edits b.txt (b0→b1).
  await keep('a', 1, 'v0'); await keep('a', 2, 'v1'); await keep('b', 1, 'b0');
  await writeFile(path.join(folder, 'a.txt'), 'v2'); await writeFile(path.join(folder, 'new.txt'), 'n'); await writeFile(path.join(folder, 'b.txt'), 'b1');
  const runs = [
    {id: 'a', sessionId: 's1', folder, status: 'FAILED', started: 1, steps: [
      {step: 1, action: 'edit', path: 'a.txt', before: 'kept'}, {step: 2, action: 'edit', path: 'a.txt', before: 'kept'}, {step: 3, action: 'write', path: 'new.txt', before: 'none'}]},
    {id: 'b', sessionId: 's1', folder, status: 'FAILED', started: 2, steps: [{step: 1, action: 'edit', path: 'b.txt', before: 'kept'}, {step: 2, action: 'edit', path: 'big.bin'}]},
  ];
  await writeFile(path.join(directory, createHash('sha256').update('local').digest('hex').slice(0, 32) + '.json'), JSON.stringify({runs}));
  const agent = createWorkAgent({directory, browser: null, folderOf: async () => folder});
  const back = await agent.rewind({sessionId: 's1', runId: 'a', step: 2});
  assert.equal(await readFile(path.join(folder, 'a.txt'), 'utf8'), 'v1');
  assert.equal(await readFile(path.join(folder, 'new.txt'), 'utf8').catch(() => null), null);
  assert.equal(await readFile(path.join(folder, 'b.txt'), 'utf8'), 'b0');
  assert.deepEqual(back.missing, ['big.bin']);
  assert.equal(back.restored.length, 3);
  // The conversation goes back too, and stays so after a restart: run a up to step 2, run b hidden.
  assert.deepEqual([back.cut, back.hidden], [{runId: 'a', step: 2}, ['b']]);
  const again = createWorkAgent({directory, browser: null, folderOf: async () => folder});
  const {runs: listed} = await again.list({sessionId: 's1'});
  assert.deepEqual(listed.map(run => [run.id, run.rewoundFrom ?? null, run.rewound ?? false]), [['a', 2, false], ['b', null, true]]);
  await assert.rejects(agent.rewind({sessionId: 's1', runId: 'zz', step: 1}), /찾지 못했습니다/u);
});

// Which engine conversation a session's next request goes on with — and, after going back, the one as it was then.
test('the next request goes on with the last run of the conversation, or after going back with the thread as it was then', () => {
  const run = (id, started, more = {}) => ({id, sessionId: 's', folder: '/w', engine: 'codex', codexThread: 'T', started, ...more});
  const next = {id: 'new', folder: '/w', engine: 'codex', codexMode: 'api'};
  // No going back: the last run with a conversation (same engine, folder).
  assert.equal(conversationHead([run('a', 1), run('b', 2, {codexThread: 'T2'}), run('c', 3, {engine: 'claude', codexThread: 'C'})], next).previous.codexThread, 'T2');
  assert.equal(conversationHead([run('a', 1, {folder: '/other'})], next).previous, null);
  // Gone back to before b (b and c left; the fork F holds a only): the next request goes on with F.
  const back = [run('a', 1, {codexRules: 'r1'}), run('b', 2, {rewound: true, branch: {engine: 'codex', folder: '/w', mode: 'api', thread: 'F', at: 10}}), run('c', 3, {rewound: true})];
  assert.deepEqual(conversationHead(back, next), {previous: {codexThread: 'F', resumeAt: null, codexRules: 'r1', lessonsGiven: undefined}, rewound: true, lost: false, kept: [back[0]]});
  // A run done since then (on F) is the conversation again.
  const since = [...back, run('d', 20, {codexThread: 'F'})];
  assert.deepEqual([conversationHead(since, next).previous.id, conversationHead(since, next).rewound], ['d', false]);
  // Gone back again, to before a: nothing was said before it — a new conversation, not a lost one.
  const first = [run('a', 1, {rewound: true, branch: {engine: 'codex', folder: '/w', mode: 'api', thread: null, at: 30}}), ...since.slice(1).map(item => ({...item, rewound: true}))];
  assert.deepEqual([conversationHead(first, next).previous, conversationHead(first, next).rewound, conversationHead(first, next).lost], [null, true, false]);
  // Into a run (a step of b): b shows its first steps and is no longer the conversation; Claude Code resumes at a message.
  const cut = [run('a', 1, {engine: 'claude'}), run('b', 2, {engine: 'claude', rewoundFrom: 3, branch: {engine: 'claude', folder: '/w', mode: 'api', thread: 'T', resumeAt: 'm1', at: 10}})];
  assert.deepEqual(conversationHead(cut, {...next, engine: 'claude'}).previous, {codexThread: 'T', resumeAt: 'm1', codexRules: undefined, lessonsGiven: undefined});
  // It could not be gone back to (the fork failed), or the rewind's record is gone: a new conversation, told the past.
  const failed = [run('a', 1), run('b', 2, {rewound: true, branch: {engine: 'codex', folder: '/w', mode: 'api', thread: null, failed: 'x', at: 10}})];
  assert.deepEqual([conversationHead(failed, next).previous, conversationHead(failed, next).lost], [null, true]);
  assert.deepEqual([conversationHead([run('a', 1), run('b', 2, {rewound: true})], next).previous, conversationHead([run('a', 1), run('b', 2, {rewound: true})], next).lost], [null, true]);
});

// The conversation is read a page at a time; runs that leave the store stay readable (the archive).
test('runs are listed a page at a time, the ones that left the store from the archive, without those gone back over', async t => {
  const {createHash} = await import('node:crypto');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'snc-pages-'));
  const folder = await mkdtemp(path.join(os.tmpdir(), 'snc-pages-work-'));
  t.after(() => Promise.all([rm(directory, {recursive: true, force: true}), rm(folder, {recursive: true, force: true})]));
  const key = createHash('sha256').update('local').digest('hex').slice(0, 32);
  const saved = Array.from({length: 14}, (_, index) => ({id: 'r' + index, sessionId: 's1', folder, status: 'COMPLETED', started: 100 + index, goal: '요청 ' + index,
    steps: [{step: 1, action: 'run', label: 'x', output: 'o'.repeat(5000)}], backups: {}, requests: [{status: 200}]}));
  await writeFile(path.join(directory, key + '.json'), JSON.stringify({runs: saved}));
  const agent = createWorkAgent({directory, browser: null, folderOf: async () => folder});
  // Read whole without a page (as before), a page with one.
  assert.equal((await agent.list({sessionId: 's1'})).runs.length, 14);
  const newest = await agent.list({sessionId: 's1', limit: 5});
  assert.deepEqual([newest.runs.map(run => run.id), newest.runsBefore], [['r9', 'r10', 'r11', 'r12', 'r13'], 9]);
  const older = await agent.list({sessionId: 's1', limit: 5, before: newest.runs[0].started});
  assert.deepEqual([older.runs.map(run => run.id), older.runsBefore], [['r4', 'r5', 'r6', 'r7', 'r8'], 4]);
  // Gone back to before r12: r12 and r13 are no longer in the conversation's pages (the store still has them).
  const back = await agent.rewind({sessionId: 's1', runId: 'r12'});
  assert.deepEqual([back.hidden, back.cut, back.request, back.conversation], [['r12', 'r13'], null, '요청 12', null]);
  assert.deepEqual((await agent.list({sessionId: 's1', limit: 3})).runs.map(run => run.id), ['r9', 'r10', 'r11']);
  assert.equal((await agent.list({sessionId: 's1'})).runs.filter(run => run.rewound).length, 2);
  // Saving a run keeps 12 a session in the store: the two oldest leave it and are kept to read, cut short and marked.
  await agent.rewind({sessionId: 's1', runId: 'r11', step: 1});
  const all = await agent.list({sessionId: 's1', limit: 50});
  assert.deepEqual([all.runs.length, all.runs[0].id, all.runs[0].archived, all.runs[1].archived, all.runs[2].archived ?? false, all.runsBefore], [12, 'r0', true, true, false, 0]);
  assert.ok(all.runs[0].steps[0].output.length < 1200 && !('backups' in all.runs[0]) && !('requests' in all.runs[0]));
  assert.equal(all.runs.at(-1).rewoundFrom, 1);
  // The archive is a file of the session; a new agent (the app started again) reads the same pages.
  const again = createWorkAgent({directory, browser: null, folderOf: async () => folder});
  const page = await again.list({sessionId: 's1', limit: 4, before: 104});
  assert.deepEqual([page.runs.map(run => run.id), page.runsBefore], [['r0', 'r1', 'r2', 'r3'], 0]);
  // An archived run cannot be gone back to (what that needs is not kept).
  await assert.rejects(again.rewind({sessionId: 's1', runId: 'r0'}), /찾지 못했습니다/u);
});

// From the review of 12-28.
test('limits and reports: a 5xx that says overloaded is waited out, a report shows no keys or tokens', async () => {
  const {rateLimited, masked} = await import('../work-agent.mjs');
  // Briefly down, whatever words come with it: waited out (not "stopped by the limit").
  assert.deepEqual(['503 Service Unavailable: The model is overloaded', '529 overloaded_error', '502 Bad Gateway server is busy', 'AI API stream disconnected before completion'].map(rateLimited), ['busy', 'busy', 'busy', 'busy']);
  // Said outright or by the server's own codes: the limit.
  assert.deepEqual(['429 Too Many Requests', '{"code":"1302","message":"concurrency"}', 'rate limit reached', 'server is busy', 'overloaded'].map(rateLimited), ['limit', 'limit', 'limit', 'limit', 'limit']);
  assert.equal(rateLimited('400 invalid request'), null);
  const line = masked('{"output":"ANTHROPIC_API_KEY=sk-snc-AbCdEfGhIjKlMnOp\\nSNC_CODEX_TOKEN=abcd1234efgh Authorization: Bearer abcdefghijkl1234 \\"api_key\\": \\"zzzzyyyy1234\\" path=/home/u/x"}');
  assert.doesNotMatch(line, /AbCdEfGh|abcd1234efgh|abcdefghijkl1234|zzzzyyyy1234/u);
  assert.match(line, /ANTHROPIC_API_KEY=…/u);
  assert.match(line, /path=\/home\/u\/x/u);
});
