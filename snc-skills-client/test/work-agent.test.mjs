import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile, mkdir, symlink} from 'node:fs/promises';
import {createServer} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {createAgentBrowser} from '../agent-browser.mjs';
import {createBrowserAgent} from '../browser-agent.mjs';
import {commandPolicy, createWorkAgent, documentsOnly, parseAction, spokenBefore, verifiedAfterChange, runProcess, workPath} from '../work-agent.mjs';

async function folder(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-work-agent-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return root;
}
// A model that answers with the given actions in turn and records what it was sent. The independent reviewer is
// answered "met" unless the next scripted answer is a function (a test's own reviewer reply).
function scripted(actions, seen = []) {
  let index = 0;
  const answer = async ({messages}) => {
    if (/strict reviewer/u.test(messages[0]?.content ?? '') && typeof actions[index] !== 'function') return {content: '{"met":true}'};
    // The time estimate before larger work is answered apart from the scripted actions.
    if (/You estimate a software task/u.test(messages[0]?.content ?? '')) return {content: '{"parts":[{"title":"작업","steps":3}],"human_hours":1}'};
    seen.push(messages);
    const next = actions[index++];
    return {content: await (typeof next === 'function' ? next(messages) : next)};
  };
  return {agent: answer, step: answer, send: answer};
}
async function finish(agent, id) {
  for (const deadline = Date.now() + 80000; Date.now() < deadline;) {
    const state = agent.status({id});
    if (state.status !== 'RUNNING') return state;
    await delay(25);
  }
  throw new Error('timeout');
}

test('actions are read from JSON, with long content in fenced blocks', () => {
  assert.deepEqual(parseAction('<think>hmm</think>{"action":"write","path":"a.js"}\n```js\nconst a = 1;\n```').content, 'const a = 1;');
  const edit = parseAction('{"action":"str_replace","file":"a.js"}\n```\nold line\n```\n```\nnew line\n```');
  assert.equal(edit.action, 'edit');
  assert.deepEqual([edit.path, edit.old, edit.new], ['a.js', 'old line', 'new line']);
  assert.equal(parseAction('{"tool":"bash","cmd":"npm test"}').command, 'npm test');
  // A mouse swarm: several browser agents at once.
  const swarm = parseAction('{"action":"browser_swarm","agents":[{"name":"A","task":"가격"},"재고"]}');
  assert.equal(swarm.action, 'swarm');
  assert.deepEqual(swarm.tasks, [{name: 'A', task: '가격'}, '재고']);
  assert.equal(parseAction('그냥 글'), null);
});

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

test('the agent explores, fixes the code, runs the tests and reports, tracking every change', async t => {
  const root = await folder(t);
  execFileSync('git', ['init', '-q'], {cwd: root});
  await writeFile(path.join(root, 'sum.js'), 'export const sum = (a, b) => a - b;\n');
  await writeFile(path.join(root, 'sum.test.js'), "import assert from 'node:assert';\nimport test from 'node:test';\nimport {sum} from './sum.js';\ntest('sum', () => assert.equal(sum(2, 3), 5));\n");
  await writeFile(path.join(root, 'package.json'), '{"type":"module","scripts":{"test":"node --test"}}\n');
  await writeFile(path.join(root, 'old.txt'), 'x\n');
  const seen = [];
  const model = scripted([
    '{"thought":"계획","action":"plan","steps":["원인 찾기","고치기","테스트"]}',
    '{"action":"search","pattern":"a - b"}',
    '{"action":"read","path":"sum.js"}',
    '{"action":"edit","path":"sum.js","old":"a - b","new":"a + b"}',
    '{"action":"write","path":"docs/NOTE.md"}\n```md\n# 메모\n```',
    '{"action":"delete","path":"old.txt"}',
    // Models often cd into the folder first; that needs no approval.
    JSON.stringify({action: 'run', command: `cd ${root} && node --test`}),
    '{"action":"plan","steps":["원인 찾기","고치기","테스트"],"done":[0,1,2]}',
    '{"action":"done","result":"pass","summary":"sum을 고쳤고 테스트가 통과했습니다."}',
  ], seen);
  const agent = createWorkAgent({directory: path.join(root, '.state-unused'), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  // The state directory lives outside the work folder in the app; here it only must not be listed.
  const {id} = agent.start({sessionId: 'session-1', goal: 'sum 버그 고치고 테스트 통과시켜줘', context: '업무: 개발', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(state.result, 'pass');
  assert.equal(await readFile(path.join(root, 'sum.js'), 'utf8'), 'export const sum = (a, b) => a + b;\n');
  assert.equal(await readFile(path.join(root, 'docs/NOTE.md'), 'utf8'), '# 메모');
  await assert.rejects(readFile(path.join(root, 'old.txt')));
  assert.deepEqual(state.changes, [{path: 'sum.js', kind: 'modified'}, {path: 'docs/NOTE.md', kind: 'added'}, {path: 'old.txt', kind: 'deleted'}]);
  assert.deepEqual(state.plan.map(step => step.done), [true, true, true]);
  const run = state.steps.find(step => step.action === 'run');
  assert.match(run.output, /종료 코드 0/u);
  assert.match(state.steps.find(step => step.action === 'search').output, /sum\.js:1:/u);
  // The model saw the task, the session context, the Git state and each result.
  assert.match(seen[0][1].content, /업무: 개발/u);
  assert.match(seen[0][1].content, /GIT STATUS/u);
  assert.match(seen.at(-1).map(message => message.content).join('\n'), /종료 코드 0/u);
  // Runs are kept per session.
  const {runs} = await agent.list({sessionId: 'session-1'});
  assert.equal(runs.length, 1);
});

test('a command outside the safe list waits for approval; a denial is reported to the model', async t => {
  const root = await folder(t);
  const model = scripted([
    '{"action":"run","command":"echo hi > made.txt"}',
    messages => messages.at(-1).content.includes('허용하지 않았습니다') ? '{"action":"done","result":"fail","summary":"승인이 없어 중단"}' : '{"action":"done","result":"pass","summary":"?"}',
  ]);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 's2', goal: '파일 만들어줘', connection: async () => model});
  for (let i = 0; i < 100 && !agent.status({id}).pending; i++) await delay(20);
  assert.deepEqual(agent.status({id}).pending, {kind: 'run', command: 'echo hi > made.txt'});
  assert.equal(agent.status({id}).phase, 'APPROVAL');
  agent.approve({id, decision: 'deny'});
  const state = await finish(agent, id);
  assert.equal(state.result, 'fail');
  await assert.rejects(readFile(path.join(root, 'made.txt')));
});

test('in goal mode a done that the reviewer rejects sends the agent back to work', async t => {
  const root = await folder(t);
  let reviews = 0;
  const actions = [
    '{"action":"plan","steps":["a.txt에 hello 쓰기"]}',
    '{"action":"done","result":"pass","summary":"끝"}',
    '{"action":"write","path":"a.txt","content":"hello\\n"}',
    '{"action":"done","result":"pass","summary":"a.txt에 hello를 썼습니다."}',
  ];
  let index = 0;
  const model = {agent: async ({messages}) => {
    if (/strict reviewer/u.test(messages[0].content)) {
      reviews++;
      return {content: messages[1].content.includes('added a.txt') ? '{"met":true,"missing":""}' : '{"met":false,"missing":"a.txt가 없습니다"}'};
    }
    return {content: actions[index++]};
  }};
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 's3', goal: 'a.txt에 hello', mode: 'goal', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(reviews, 2);
  assert.equal(state.steps[1].label, '목표 검토 · 아직 미달성');
  assert.equal(state.steps.at(-1).label, '목표 달성 확인');
  assert.equal(await readFile(path.join(root, 'a.txt'), 'utf8'), 'hello\n');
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

test('E2E: a Playwright test importing snc-e2e runs in the SNC work browser', {timeout: 90000}, async t => {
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
  // Its own config and a plain Playwright test import named exports from the bundled @playwright/test.
  await writeFile(path.join(root, 'playwright.config.js'), "import {defineConfig} from '@playwright/test';\nexport default defineConfig({testDir: './e2e', workers: 1});\n");
  // A plain Playwright page test runs in the work browser too (no browser download): the page shows up in its targets.
  await writeFile(path.join(root, 'e2e', 'plain.spec.js'), workBrowserSpec('import {test, expect} from \'@playwright/test\';', origin));
  const preview = createAgentBrowser();
  t.after(() => preview.close());
  const model = scripted([
    `{"action":"write","path":"e2e/login.spec.js"}\n\`\`\`js\nimport {test, expect} from 'snc-e2e';\ntest('login', async ({page}) => {\n  await page.goto('${origin}');\n  await page.getByRole('button', {name: '들어가기'}).click();\n  await expect(page.getByRole('heading')).toHaveText('환영합니다');\n});\n\`\`\``,
    '{"action":"e2e"}',
    // The same test through "npx playwright test": the bundled Playwright runs it, nothing is downloaded.
    messages => /2 passed/u.test(messages.at(-1).content) ? '{"action":"run","command":"npx playwright test e2e/login.spec.js"}' : '{"action":"done","result":"fail","summary":"E2E 실패"}',
    messages => /앱에 포함된 Playwright[\s\S]*1 passed/u.test(messages.at(-1).content) ? '{"action":"done","result":"pass","summary":"E2E 통과"}' : '{"action":"done","result":"fail","summary":"npx 실패"}',
  ]);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root,
    browser: (action, input) => preview.request(action, input), browserAgent: createBrowserAgent({browser: (action, input) => preview.request(action, input)})});
  // Electron runs Playwright as Node with ELECTRON_RUN_AS_NODE; under plain Node the same variable is harmless.
  const {id} = agent.start({sessionId: 's4', goal: '로그인 E2E 테스트 작성하고 실행해줘', connection: async () => model});
  const state = await finish(agent, id);
  const e2e = state.steps.find(step => step.action === 'e2e');
  assert.equal(state.result, 'pass', e2e?.output);
  assert.match(e2e.output, /종료 코드 0/u);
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
  const model = scripted([
    '{"action":"run","command":"npx playwright test"}',
    messages => /앱에 포함된 Playwright[\s\S]*1 passed/u.test(messages.at(-1).content) ? '{"action":"done","result":"pass","summary":"통과"}' : '{"action":"done","result":"fail","summary":"실패"}',
  ]);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root,
    browser: (action, input) => preview.request(action, input), browserAgent: null});
  const {id} = agent.start({sessionId: 's4c', goal: 'E2E 돌려줘', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.result, 'pass', state.steps.map(step => step.output).join('\n'));
});

test('a message sent while the agent works reaches its next step', async t => {
  const root = await folder(t);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const seen = [];
  const model = {agent: async ({messages}) => {
    seen.push(messages.map(message => message.content).join('\n'));
    if (seen.length === 1) { await gate; return {content: '{"action":"list"}'}; }
    return {content: '{"action":"done","result":"info","summary":"확인"}'};
  }};
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 's5', goal: '살펴봐', connection: async () => model});
  for (let i = 0; i < 100 && !seen.length; i++) await delay(10);
  agent.note({id, text: 'README도 봐줘'});
  release();
  const state = await finish(agent, id);
  assert.match(seen[1], /USER MESSAGE WHILE YOU WORKED \(follow it\):\nREADME도 봐줘/u);
  assert.ok(state.steps.some(step => step.label === '추가 지시 · README도 봐줘'));
});

test('되돌리기 restores what a run changed, except files changed again afterwards', async t => {
  const root = await folder(t);
  await writeFile(path.join(root, 'a.txt'), 'original a\n');
  await writeFile(path.join(root, 'b.txt'), 'original b\n');
  await writeFile(path.join(root, 'c.txt'), 'original c\n');
  const model = scripted([
    '{"action":"write","path":"a.txt","content":"changed a\\n"}',
    '{"action":"edit","path":"b.txt","old":"original b","new":"changed b"}',
    '{"action":"delete","path":"c.txt"}',
    '{"action":"write","path":"new.txt","content":"new\\n"}',
    '{"action":"write","path":"a.txt","content":"changed a twice\\n"}',
    '{"action":"done","result":"pass","summary":"끝"}',
  ]);
  const store = await folder(t);
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 's6', goal: '바꿔줘', connection: async () => model});
  await finish(agent, id);
  await writeFile(path.join(root, 'b.txt'), 'edited by hand\n');
  // A fresh agent (after a restart) can still undo the stored run.
  const later = createWorkAgent({directory: store, folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const result = await later.revert({id});
  assert.deepEqual(result.restored.sort(), ['a.txt', 'c.txt', 'new.txt']);
  assert.deepEqual(result.skipped, ['b.txt']);
  assert.equal(await readFile(path.join(root, 'a.txt'), 'utf8'), 'original a\n');
  assert.equal(await readFile(path.join(root, 'c.txt'), 'utf8'), 'original c\n');
  assert.equal(await readFile(path.join(root, 'b.txt'), 'utf8'), 'edited by hand\n');
  await assert.rejects(readFile(path.join(root, 'new.txt')));
  await assert.rejects(later.revert({id}), /이미/u);
});

test('serve gives a static folder an http address, and a background command keeps running until the work ends', async t => {
  const root = await folder(t);
  await mkdir(path.join(root, 'site'));
  await writeFile(path.join(root, 'site', 'index.html'), '<h1>안녕</h1>');
  await writeFile(path.join(root, 'server.cjs'), "require('http').createServer((q,s)=>s.end('pong')).listen(0,'127.0.0.1',function(){console.log('listening on http://127.0.0.1:'+this.address().port)});");
  let address, port;
  const model = scripted([
    '{"action":"serve","path":"site"}',
    async messages => {
      address = /(http:\/\/127\.0\.0\.1:\d+\/)/u.exec(messages.at(-1).content)[1];
      const body = await (await fetch(address)).text();
      return body.includes('안녕') ? '{"action":"run","command":"node server.cjs &"}' : '{"action":"done","result":"fail","summary":"serve"}';
    },
    async messages => {
      port = /127\.0\.0\.1:(\d+)/u.exec(messages.at(-1).content)?.[1];
      const body = await (await fetch(`http://127.0.0.1:${port}`)).text();
      return body === 'pong' ? '{"action":"service","id":1}' : '{"action":"done","result":"fail","summary":"service"}';
    },
    '{"action":"done","result":"pass","summary":"ok"}',
  ]);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 's7', goal: '서버', connection: async () => model});
  for (let i = 0; i < 200 && !agent.status({id}).pending; i++) { if (agent.status({id}).status !== 'RUNNING') break; await delay(25); }
  // "node server.cjs" is not a read/build/test command: it waits for approval.
  assert.equal(agent.status({id}).pending?.command, 'node server.cjs');
  agent.approve({id, decision: 'once'});
  const state = await finish(agent, id);
  assert.equal(state.result, 'pass', JSON.stringify(state.steps.map(step => step.output)));
  assert.match(state.steps[2].output, /#1 node server\.cjs · 실행 중/u);
  // Both ended with the work.
  await assert.rejects(fetch(address));
  await delay(300);
  await assert.rejects(fetch(`http://127.0.0.1:${port}`));
});

test('the project\'s AGENTS.md is followed, and several files can be read in one step', async t => {
  const root = await folder(t);
  await writeFile(path.join(root, 'AGENTS.md'), '# 규칙\n테스트는 npm run check로 실행합니다.\n');
  await writeFile(path.join(root, 'a.js'), 'export const a = 1;\n');
  await writeFile(path.join(root, 'b.js'), 'export const b = 2;\n');
  const seen = [];
  const model = scripted(['{"action":"batch","actions":[{"action":"read","path":"a.js"},{"action":"read","path":"b.js"},{"action":"search","pattern":"const b"}]}',
    '{"action":"done","result":"info","summary":"읽음"}'], seen);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 's8', goal: '읽어봐', connection: async () => model});
  const state = await finish(agent, id);
  assert.match(seen[0][1].content, /PROJECT INSTRUCTIONS \(follow them\):\n--- AGENTS\.md ---\n# 규칙\n테스트는 npm run check로 실행합니다\./u);
  assert.equal(state.steps[0].label, '여러 파일 확인 · a.js, b.js, const b');
  assert.match(state.steps[0].output, /export const a = 1;[\s\S]*export const b = 2;[\s\S]*b\.js:1:/u);
});

test('a timed-out command is ended with everything it started, even after its shell exited', {skip: process.platform === 'win32'}, async () => {
  const started = Date.now();
  const result = await runProcess(`"${process.execPath}" -e "setInterval(() => {}, 1000)" & echo started`, [], {cwd: os.tmpdir(), shell: true, timeout: 1500, env: process.env});
  assert.equal(result.timedOut, true);
  assert.match(result.output, /started/u);
  assert.ok(Date.now() - started < 6000);
});

test('a command that exits with an error shows as a failed step, with a one-line label', async t => {
  const root = await folder(t);
  const model = scripted(['{"action":"run","command":"node --test missing.test.js\\n# 두 번째 줄"}', '{"action":"done","result":"fail","summary":"실패"}']);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 's9', goal: '테스트', connection: async () => model});
  // A test run and a comment only read: no approval needed.
  const state = await finish(agent, id);
  assert.equal(state.steps[0].ok, false);
  assert.equal(state.steps[0].label, '명령 실행 · node --test missing.test.js …');
});

test('a goal keeps its success criteria; the agent\'s own checklist is a separate, cleaned work plan', async t => {
  const root = await folder(t);
  const answers = ['{"criteria":["A가 있다","B가 통과한다"]}', '{"action":"plan","steps":["[ ] 1. 만들기","[x] 2. 확인"]}', '{"action":"done","result":"pass","summary":"끝"}'];
  let index = 0;
  const model = {agent: async ({messages}) => ({content: /strict reviewer/u.test(messages[0].content) ? '{"met":true}' : answers[index++]})};
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 's10', goal: 'A와 B', mode: 'goal', connection: async () => model});
  const state = await finish(agent, id);
  assert.deepEqual(state.plan, [{title: 'A가 있다', done: true}, {title: 'B가 통과한다', done: true}]);
  assert.deepEqual(state.todo, [{title: '만들기', done: false}, {title: '확인', done: true}]);
  // Numbering the model adds is not kept: the list shows the order itself.
  const numbered = scripted(['{"action":"plan","steps":["[0] 파일 확인","작업 2: 테스트","3. 정리"]}', '{"action":"done","result":"info","summary":"끝"}']);
  const plain = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const run = plain.start({sessionId: 's10b', goal: '계획', connection: async () => numbered});
  assert.deepEqual((await finish(plain, run.id)).plan.map(step => step.title), ['파일 확인', '테스트', '정리']);
});

test('a task that changed files is reviewed: removing an existing check is sent back to be fixed', async t => {
  const root = await folder(t);
  await writeFile(path.join(root, 'cancel.js'), "function cancel(n) {\n  if (n <= 0) throw new Error('bad');\n  return n;\n}\n");
  const seen = [];
  const model = scripted([
    '{"action":"edit","path":"cancel.js","old":"  if (n <= 0) throw new Error(\'bad\');\\n","new":""}',
    '{"action":"done","result":"pass","summary":"고쳤습니다"}',
    messages => /strict reviewer/u.test(messages[0].content) && /-\s*if \(n <= 0\)|n <= 0/u.test(messages[1].content)
      ? '{"met":false,"missing":"기존 금액 검사(n <= 0)를 지웠습니다."}' : '{"met":true,"missing":""}',
    messages => /change is NOT acceptable[\s\S]*n <= 0/u.test(messages.at(-1).content)
      ? '{"action":"edit","path":"cancel.js","old":"function cancel(n) {\\n","new":"function cancel(n) {\\n  if (n <= 0) throw new Error(\'bad\');\\n"}' : '{"action":"done","result":"fail","summary":"검토 지적 없음"}',
    '{"action":"done","result":"pass","summary":"검사를 되살렸습니다"}',
  ], seen);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'sr', goal: '정리해줘', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.result, 'pass', JSON.stringify(state.steps.map(step => step.label)));
  assert.ok(state.steps.some(step => step.label === '변경 검토 · 보완 필요'));
  assert.match(await readFile(path.join(root, 'cancel.js'), 'utf8'), /n <= 0/u);
});

test('an empty answer from a busy model is asked again instead of stopping the work', async t => {
  const root = await folder(t);
  let calls = 0;
  const model = {agent: async ({messages}) => {
    calls++;
    if (calls <= 3) return {error: 'PROVIDER_EMPTY_OUTPUT'};
    return {content: /answer was empty/u.test(messages.at(-1).content) ? '{"action":"done","result":"info","summary":"다시 응답"}' : ''};
  }};
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null, retryDelay: 5});
  const {id} = agent.start({sessionId: 'se', goal: '살펴봐', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(state.summary, '다시 응답');
});

test('after changes the project\'s own tests run again; a broken test suite sends the work back', async t => {
  const root = await folder(t);
  await writeFile(path.join(root, 'package.json'), '{"scripts":{"test":"node --test"}}\n');
  await writeFile(path.join(root, 'sum.js'), 'module.exports = (a, b) => a + b;\n');
  await writeFile(path.join(root, 'sum.test.js'), "const test = require('node:test');\nconst assert = require('node:assert');\nconst sum = require('./sum');\ntest('sum', () => assert.equal(sum(1, 2), 3));\n");
  const model = scripted([
    '{"action":"write","path":"sum.js"}\n```js\nmodule.exports = (a, b) => a - b;\n```',
    '{"action":"done","result":"pass","summary":"바꿨습니다"}',
    messages => /FINAL CHECK[\s\S]*npm test/u.test(messages.at(-1).content)
      ? '{"action":"write","path":"sum.js"}\n```js\nmodule.exports = (a, b) => a + b;\n```' : '{"action":"done","result":"fail","summary":"최종 확인 없음"}',
    '{"action":"done","result":"pass","summary":"되돌렸습니다"}',
    '{"met":true,"missing":""}',
  ]);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'sf', goal: 'sum 정리', connection: async () => model});
  const state = await finish(agent, id);
  const labels = state.steps.map(step => step.label);
  assert.equal(state.result, 'pass', JSON.stringify(labels));
  assert.ok(labels.includes('최종 확인 · npm test 실패'), JSON.stringify(labels));
  assert.ok(labels.includes('최종 확인 · npm test'), JSON.stringify(labels));
});

test('E2E: a page served with serve opens by relative path (baseURL is the served address)', {timeout: 90000}, async t => {
  const root = await folder(t);
  await writeFile(path.join(root, 'index.html'), '<title>Home</title><h1>홈</h1>');
  await mkdir(path.join(root, 'e2e'));
  await writeFile(path.join(root, 'e2e', 'home.spec.js'), "const {test, expect} = require('@playwright/test');\ntest('home', async ({page}) => {\n  await page.goto('/index.html');\n  await expect(page.getByRole('heading')).toHaveText('홈');\n});\n");
  const preview = createAgentBrowser();
  t.after(() => preview.close());
  const model = scripted([
    '{"action":"serve","path":"."}',
    '{"action":"e2e"}',
    messages => /1 passed/u.test(messages.at(-1).content) ? '{"action":"done","result":"pass","summary":"통과"}' : '{"action":"done","result":"fail","summary":"실패"}',
  ]);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root,
    browser: (action, input) => preview.request(action, input), browserAgent: null});
  const {id} = agent.start({sessionId: 'sb', goal: 'E2E', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.result, 'pass', state.steps.map(step => step.output).join('\n'));
  assert.match(state.steps[0].output, /상대 경로/u);
});

test('a small change that only adds lines skips the extra review; removing or deleting anything does not', async () => {
  const {smallAddition} = await import('../work-agent.mjs');
  assert.equal(smallAddition('--- README.md\n+한 줄 추가', [{path: 'README.md', kind: 'modified'}]), true);
  assert.equal(smallAddition(' src/a.js | 2 +-\ndiff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n-if (amount <= 0) throw new Error();\n+return;', []), false);
  assert.equal(smallAddition('--- old.js\n+x', [{path: 'old.js', kind: 'deleted'}]), false);
  assert.equal(smallAddition('--- big.js\n' + '+line\n'.repeat(31), []), false);
  assert.equal(smallAddition('', []), false);
});

test('Codex patches change several files in one step, and nothing is written when a hunk does not apply', async t => {
  const {parsePatch} = await import('../work-agent.mjs');
  const root = await folder(t);
  await writeFile(path.join(root, 'app.js'), 'function login(user) {\n  if (!user) return false;\n  return true;\n}\n\nfunction logout() {\n  return null;\n}\n');
  await writeFile(path.join(root, 'old.js'), 'gone\n');
  await writeFile(path.join(root, 'keep.txt'), 'same\n');
  const patch = '*** Begin Patch\n*** Update File: app.js\n@@ function logout() {\n-  return null;\n+  return "bye";\n*** Add File: lib/new.js\n+export const x = 1;\n*** Delete File: old.js\n*** End Patch';
  assert.equal(parsePatch(patch).length, 3);
  // Models trained on Codex may answer with the patch alone, without JSON.
  assert.equal(parseAction('패치합니다.\n' + patch).action, 'patch');
  assert.equal(parseAction(JSON.stringify({action: 'apply_patch', input: patch})).patch, patch);
  const broken = '*** Begin Patch\n*** Update File: keep.txt\n-same\n+changed\n*** Update File: app.js\n-  nothing like this\n+  x\n*** End Patch';
  const seen = [];
  const model = scripted([JSON.stringify({action: 'patch', patch}), JSON.stringify({action: 'patch', patch: broken}),
    '{"action":"done","result":"pass","summary":"패치 완료"}'], seen);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'p1', goal: 'logout이 bye를 돌려주게 하고 new.js 추가, old.js 삭제', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.match(await readFile(path.join(root, 'app.js'), 'utf8'), /return "bye";/u);
  assert.equal(await readFile(path.join(root, 'lib/new.js'), 'utf8'), 'export const x = 1;\n');
  await assert.rejects(readFile(path.join(root, 'old.js')));
  assert.equal(await readFile(path.join(root, 'keep.txt'), 'utf8'), 'same\n');
  assert.match(JSON.stringify(seen[2]), /바꿀 줄을 찾지 못했습니다/u);
  assert.ok(state.steps.some(step => step.label === '패치 · app.js, lib/new.js, old.js'));
});

test('several edits to one file go together (all or none) and the result shows the change as a diff', async t => {
  const root = await folder(t);
  await writeFile(path.join(root, 'cfg.js'), 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n');
  const seen = [];
  const model = scripted([
    JSON.stringify({action: 'edit', path: 'cfg.js', edits: [{old: 'a = 1', new: 'a = 10'}, {old: 'c = 3', new: 'c = 30'}]}),
    JSON.stringify({action: 'edit', path: 'cfg.js', edits: [{old: 'b = 2', new: 'b = 20'}, {old: 'missing', new: 'x'}]}),
    '{"action":"done","result":"pass","summary":"완료"}'], seen);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'm1', goal: 'a를 10, c를 30으로', connection: async () => model});
  assert.equal((await finish(agent, id)).status, 'COMPLETED');
  assert.equal(await readFile(path.join(root, 'cfg.js'), 'utf8'), 'export const a = 10;\nexport const b = 2;\nexport const c = 30;\n');
  assert.match(JSON.stringify(seen[1]), /2곳/u);
  assert.match(JSON.stringify(seen[1]), /-export const c = 3;/u);
  assert.match(JSON.stringify(seen[1]), /\+export const c = 30;/u);
  assert.match(JSON.stringify(seen[2]), /2번째 수정, 파일은 바뀌지 않았습니다/u);
});

test('when the conversation is too long for the model, fewer steps are kept and the work goes on', async t => {
  const root = await folder(t);
  await writeFile(path.join(root, 'a.txt'), 'x\n');
  const seen = [];
  let overflowed = false;
  const reads = Array.from({length: 10}, () => '{"action":"read","path":"a.txt"}');
  const model = scripted([...reads, () => {
    if (!overflowed) { overflowed = true; return Promise.reject(Object.assign(new Error('x'), {skip: true})); }
  }], seen);
  // The provider reports PROVIDER_CONTEXT_LIMIT once; the next request is shorter.
  const agentModel = {...model, agent: async options => {
    if (seen.length === 10 && !overflowed) { overflowed = true; seen.push(options.messages); return {error: 'PROVIDER_CONTEXT_LIMIT'}; }
    if (seen.length >= 11) { seen.push(options.messages); return {content: '{"action":"done","result":"pass","summary":"끝"}'}; }
    return model.agent(options);
  }};
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'c1', goal: 'a.txt 읽기', connection: async () => agentModel});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.ok(seen[11].length < seen[10].length, `${seen[11].length} < ${seen[10].length}`);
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
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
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

test('a command that runs a script file of the folder carries that script, shown while it runs', async t => {
  if (process.platform === 'win32') return;
  const root = await folder(t);
  await writeFile(path.join(root, 'hello.sh'), 'echo 안녕\necho 끝\n');
  const model = scripted(['{"action":"run","command":"bash hello.sh"}', '{"action":"done","result":"pass","summary":"끝"}']);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'ws1', goal: 'hello.sh 실행', connection: async () => model});
  for (let i = 0; i < 200 && !agent.status({id}).pending; i++) await delay(20);
  agent.approve({id, decision: 'once'});
  const state = await finish(agent, id);
  // The script the task names was read before the first step; the command is the next step.
  assert.equal(state.steps[0].label, '미리 읽기 · hello.sh');
  assert.equal(state.steps[1].command, 'bash hello.sh\n\n# ── hello.sh ──\necho 안녕\necho 끝');
  assert.match(state.steps[1].output, /안녕/u);
});

test('the reviewer is strict: unreadable reviews and serious issues are not a pass, and its findings go back to the agent', async t => {
  const root = await folder(t);
  await writeFile(path.join(root, 'a.js'), 'export const a = 1;\n');
  const seen = [];
  let reviews = 0;
  const reviewer = messages => {
    reviews++;
    if (reviews === 1) return '검토했습니다. 괜찮아 보입니다.';
    if (reviews === 2) return 'still not json';
    if (reviews === 3) return '{"met":false}';
    if (reviews === 4) return JSON.stringify({met: true, criteria: [{index: 0, met: true, evidence: 'a.js'}],
      issues: [{severity: 'high', where: 'a.js:1', problem: '테스트가 없습니다', fix: '테스트 추가'}], missing: ''});
    return JSON.stringify({met: true, criteria: [{index: 0, met: true, evidence: 'node --test 통과'}], issues: [], missing: ''});
  };
  // Between reviews the engineer changes something (a review of unchanged work is not asked again).
  const answers = ['{"action":"edit","path":"a.js","old":"= 1","new":"= 2"}', '{"action":"done","result":"pass","summary":"1차"}',
    '{"action":"write","path":"a.test.js","content":"// a"}', '{"action":"done","result":"pass","summary":"2차"}',
    '{"action":"write","path":"a.test.js","content":"// a = 2"}', '{"action":"done","result":"pass","summary":"3차"}'];
  let index = 0;
  const model = {agent: async ({messages}) => {
    seen.push(messages);
    if (/strict reviewer/u.test(messages[0].content)) return {content: reviewer(messages)};
    if (/success criteria of the goal/u.test(messages[0].content)) return {content: '{"criteria":["a가 2다"]}'};
    return {content: answers[index++] ?? '{"action":"done","result":"pass","summary":"끝"}'};
  }};
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null, retryDelay: 5});
  const {id} = agent.start({sessionId: 'rv', goal: 'a를 2로', mode: 'goal', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(state.result, 'pass');
  assert.deepEqual(state.steps.filter(step => /목표/u.test(step.label)).map(step => step.label), ['목표 검토 · 아직 미달성', '목표 검토 · 아직 미달성', '목표 달성 확인']);
  // The unreadable review was asked again, then counted as not met; a high issue blocks a "met".
  assert.ok(seen.some(messages => /Return only the JSON object described/u.test(JSON.stringify(messages.at(-1)))));
  assert.ok(seen.some(messages => /테스트가 없습니다/u.test(JSON.stringify(messages))));
  assert.deepEqual(state.plan, [{title: 'a가 2다', done: true}]);
});

test('answers that are not an action are sent back instead of ending the work', async t => {
  const root = await folder(t);
  const replies = ['그냥 설명입니다', '여전히 설명', '{"action":"done","result":"info","summary":"이제 완료"}'];
  let index = 0;
  const model = {agent: async ({messages}) => ({content: /Answer with exactly one JSON action as described, for example/u.test(messages.at(-1).content) && index === 1 ? replies[index++] : replies[index++] ?? ''})};
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null, retryDelay: 5});
  const {id} = agent.start({sessionId: 'ur', goal: '살펴봐', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(state.summary, '이제 완료');
});

test('the reviewer reads an exact diff: repeated lines are kept and new files Git does not track yet are included', async t => {
  const {lineDiff} = await import('../work-agent.mjs');
  assert.equal(lineDiff('a\nb\n});\nc\n', 'a\nb\n});\nx\n});\nc\n'), ' b\n });\n+x\n+});\n c');
  const root = await folder(t);
  execFileSync('git', ['init', '-q'], {cwd: root});
  await writeFile(path.join(root, 'a.js'), 'export const a = 1;\n');
  execFileSync('git', ['add', '.'], {cwd: root});
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'start'], {cwd: root});
  const seen = [];
  const model = scripted(['{"criteria":["테스트 파일이 있다"]}', '{"action":"write","path":"test/a.test.js","content":"test(1, () => {\\n});\\ntest(2, () => {\\n});\\n"}',
    '{"action":"done","result":"pass","summary":"테스트 추가"}',
    messages => { seen.push(messages[1].content); return '{"met":true,"criteria":[],"issues":[],"missing":""}'; }]);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'df', goal: '테스트 추가', mode: 'goal', connection: async () => model});
  assert.equal((await finish(agent, id)).status, 'COMPLETED');
  assert.match(seen[0], /\+\+\+ test\/a\.test\.js \(새 파일\)\n\+test\(1, \(\) => \{\n\+\}\);\n\+test\(2/u);
});

// A model for leveled work: plain answers in turn, criteria when asked for them, and a count of reviews.
function sizedModel(answers) {
  const calls = {reviews: 0, criteria: 0, systems: []};
  let index = 0;
  const answer = async ({messages}) => {
    const system = messages[0]?.content ?? '';
    if (/strict reviewer/u.test(system)) { calls.reviews++; return {content: '{"met":true,"criteria":[],"issues":[],"missing":""}'}; }
    if (/success criteria of the goal/u.test(system)) { calls.criteria++; return {content: '{"criteria":["a.txt에 결과가 있다","b.txt에 결과가 있다"]}'}; }
    calls.systems.push(system);
    return {content: answers[index++] ?? '{"action":"done","result":"pass","summary":"끝"}'};
  };
  return {model: {agent: answer}, calls};
}
const leveled = async t => createWorkAgent({directory: await folder(t), folderOf: async () => t.root, browser: async () => ({}), browserAgent: null, retryDelay: 5});

test('a low-level task runs lean: no criteria, no review for a change that only adds; the level is checked', async t => {
  t.root = await folder(t);
  const lines = Array.from({length: 40}, (_, index) => 'line ' + index).join('\n');
  const {model, calls} = sizedModel([JSON.stringify({action: 'write', path: 'a.txt', content: lines}), '{"action":"done","result":"pass","summary":"추가"}']);
  const agent = await leveled(t);
  const state = await finish(agent, agent.start({sessionId: 'lv1', goal: 'a.txt 만들어줘', level: 6, connection: async () => model}).id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(state.level, 6);
  assert.equal(calls.criteria, 0);
  assert.equal(calls.reviews, 0);
  assert.ok(!state.steps.some(step => step.action === 'plan'));
  assert.match(calls.systems[0], /level 6 of 50[^\n]*A SHORT task/u);
  for (const level of [0, 51, 2.5, '3']) assert.throws(() => agent.start({sessionId: 'lv9', goal: 'x', level, connection: async () => model}), /작업 규모/u);
  // An older caller's size still works.
  const old = agent.start({sessionId: 'lv8', goal: 'x', size: 'long', connection: async () => sizedModel(['{"action":"done","result":"info","summary":"끝"}']).model});
  assert.equal((await finish(agent, old.id)).level, 38);
});

test('a short task that takes something out (more than a few lines, or a file) is still reviewed; a one-line fix is not', async t => {
  t.root = await folder(t);
  const block = Array.from({length: 8}, (_, index) => 'old ' + index).join('\n');
  await writeFile(path.join(t.root, 'a.txt'), 'keep\n' + block + '\n');
  await writeFile(path.join(t.root, 'b.txt'), 'hello\n');
  const one = sizedModel(['{"action":"write","path":"b.txt","content":"hi\\n"}', '{"action":"done","result":"pass","summary":"수정"}']);
  const agent = await leveled(t);
  assert.equal((await finish(agent, agent.start({sessionId: 'lv2a', goal: 'b.txt를 hi로', level: 6, connection: async () => one.model}).id)).status, 'COMPLETED');
  assert.equal(one.calls.reviews, 0);
  const {model, calls} = sizedModel([JSON.stringify({action: 'write', path: 'a.txt', content: 'keep\n'}), '{"action":"done","result":"pass","summary":"삭제"}']);
  const state = await finish(agent, agent.start({sessionId: 'lv2', goal: '여러 줄 지워줘', level: 6, connection: async () => model}).id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(calls.reviews, 1);
});

test('from level 31 a task is planned from success criteria and reviewed until it is complete', async t => {
  t.root = await folder(t);
  const {model, calls} = sizedModel(['{"action":"write","path":"a.txt","content":"a"}', '{"action":"write","path":"b.txt","content":"b"}',
    '{"action":"done","result":"pass","summary":"둘 다 작성"}']);
  const agent = await leveled(t);
  const state = await finish(agent, agent.start({sessionId: 'lv7', goal: 'a.txt와 b.txt 작성', level: 31, connection: async () => model}).id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(state.result, 'pass');
  assert.equal(calls.criteria, 1);
  assert.equal(calls.reviews, 1);
  assert.ok(state.criteria);
  assert.deepEqual(state.plan.map(item => item.done), [true, true]);
  assert.ok(state.steps.some(step => step.label === '작업 완료 확인'));
  assert.match(calls.systems[0], /level 31 of 50[^\n]*A LONG task/u);
});

test('a level rises as the work grows: to the lowest level with room to spare, by steps, files or time; criteria from 31', async t => {
  const {grownLevel, levelProfile} = await import('../work-agent.mjs');
  // Every level is a little roomier than the one below.
  for (let level = 2; level <= 50; level++) {
    const [below, here] = [levelProfile(level - 1), levelProfile(level)];
    assert.ok(here.steps >= below.steps && here.minutes >= below.minutes && here.reviews >= below.reviews && here.files >= below.files, String(level));
  }
  assert.deepEqual([levelProfile(1).steps, levelProfile(50).steps, levelProfile(50).reviews], [8, 300, 8]);
  const now = Date.now();
  assert.equal(grownLevel({mode: 'task', level: 1, changes: [], started: now}, 5, now), 1);
  assert.equal(grownLevel({mode: 'task', level: 1, changes: [], started: now}, 6, now), 5);
  assert.equal(grownLevel({mode: 'task', level: 20, changes: Array(10).fill({}), started: now}, 3, now), 27);
  assert.equal(grownLevel({mode: 'task', level: 10, changes: [], started: now - 9 * 60000}, 2, now), 13);
  assert.equal(grownLevel({mode: 'goal', level: 50, changes: Array(99).fill({}), started: 0}, 299, now), 50);
  t.root = await folder(t);
  await writeFile(path.join(t.root, 'a.txt'), 'a');
  // Level 1 allows 8 steps: past 5 it moves to 5 (12 steps), past 8 to 9, past 11 to 12.
  const reads = Array.from({length: 13}, () => '{"action":"read","path":"a.txt"}');
  const first = sizedModel([...reads, '{"action":"done","result":"info","summary":"확인"}']);
  const agent = await leveled(t);
  const looked = await finish(agent, agent.start({sessionId: 'lv3', goal: 'a.txt 확인', level: 1, connection: async () => first.model}).id);
  assert.equal(looked.status, 'COMPLETED', looked.error);
  assert.deepEqual(looked.steps.filter(step => /^작업 규모/u.test(step.label)).map(step => step.label), ['작업 규모 1 → 5', '작업 규모 5 → 9', '작업 규모 9 → 12']);
  assert.match(looked.steps.find(step => step.label === '작업 규모 1 → 5').output, /규모 1\(단기\)로 시작했지만 5단계가 지나 규모 5\(단기\)로/u);
  assert.equal(first.calls.criteria, 0);
  // Writing 21 files from level 11 reaches the long levels: criteria are set and the done is reviewed.
  const writes = Array.from({length: 21}, (_, index) => JSON.stringify({action: 'write', path: `f${index}.txt`, content: 'x'}));
  const second = sizedModel([...writes, '{"action":"done","result":"pass","summary":"작성"}']);
  const grown = await finish(agent, agent.start({sessionId: 'lv4', goal: '파일 작성', level: 11, connection: async () => second.model}).id);
  assert.equal(grown.status, 'COMPLETED', grown.error);
  assert.ok(grown.level >= 35 && grown.level < 40, String(grown.level));
  assert.equal(second.calls.criteria, 1);
  assert.equal(second.calls.reviews, 1);
  assert.match(second.calls.systems.at(-1), new RegExp(`level ${grown.level} of 50`, 'u'));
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

test('files load in fewer steps: named files are read before the first step, reads take several paths, long files come in whole pages, a source brings its test', async t => {
  const root = await folder(t);
  await mkdir(path.join(root, 'src'));
  await mkdir(path.join(root, 'test'));
  await writeFile(path.join(root, 'package.json'), '{"scripts":{"test":"node --test"}}\n');
  await writeFile(path.join(root, 'src/cancel.js'), 'export const cancel = n => n;\n');
  await writeFile(path.join(root, 'test/cancel.test.js'), 'import {cancel} from "../src/cancel.js";\n');
  await writeFile(path.join(root, 'src/a.js'), 'export const a = 1;\n');
  await writeFile(path.join(root, 'src/b.js'), 'export const b = 2;\n');
  await writeFile(path.join(root, 'src/c.js'), 'export const c = 3;\n');
  await writeFile(path.join(root, 'test/c.test.js'), 'import {c} from "../src/c.js";\n');
  // 3000 lines of 40 characters: more than one page.
  await writeFile(path.join(root, 'src/long.js'), Array.from({length: 3000}, (_, index) => `const line${String(index + 1).padStart(5, '0')} = ${'x'.repeat(16)};`).join('\n') + '\n');
  const seen = [];
  const model = scripted(['{"action":"read","paths":["src/a.js","src/b.js"]}', '{"action":"read","path":"src/long.js"}', '{"action":"read","path":"src/c.js"}',
    '{"action":"done","result":"info","summary":"읽음"}'], seen);
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'rf1', goal: 'cancel.js를 고쳐줘', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  // "cancel.js" is the one file of that name; it, its test and package.json come with the task.
  assert.equal(state.steps[0].label, '미리 읽기 · src/cancel.js, test/cancel.test.js, package.json');
  assert.match(seen[0][1].content, /FILES ALREADY READ FOR YOU[\s\S]*### src\/cancel\.js \(1줄\)\n1\| export const cancel = n => n;[\s\S]*### test\/cancel\.test\.js[\s\S]*### package\.json/u);
  // Two paths in one read are one step.
  assert.equal(state.steps[1].label, '여러 파일 확인 · src/a.js, src/b.js');
  assert.match(state.steps[1].output, /export const a = 1;[\s\S]*export const b = 2;/u);
  // A long file ends at a whole line and says where the next page starts; the model gets that page unclipped.
  assert.match(state.steps[2].output, /^src\/long\.js \(3000줄, 1-\d+줄\)\n/u);
  assert.match(state.steps[2].output, /나머지는 \{"action":"read","path":"src\/long\.js","start":\d+\}로 읽으세요\)\n$/u);
  assert.ok(!seen[2].at(-1).content.includes('자 생략'), 'the page reaches the model whole');
  // One step later it is cut to a few pages: a file is sent whole once.
  assert.ok(seen[3].at(-3).content.includes('자 생략'));
  // A source file comes with its test.
  assert.match(state.steps[3].output, /export const c = 3;[\s\S]*### 관련 파일 \(함께 읽음\) · test\/c\.test\.js/u);
});

test('search uses the project file list: ignored folders and virtual environments are left out, links are not followed', async t => {
  const root = await folder(t);
  const outside = await folder(t);
  await writeFile(path.join(outside, 'secret.txt'), 'needle outside\n');
  await mkdir(path.join(root, 'src'));
  await mkdir(path.join(root, 'venv-x'));
  await writeFile(path.join(root, 'venv-x/pyvenv.cfg'), 'home = /usr\n');
  await writeFile(path.join(root, 'venv-x/lib.py'), 'needle in venv\n');
  await writeFile(path.join(root, 'src/app.js'), 'const a = 1;\r\nconst needle = 2;\r\n');
  await symlink(path.join(outside, 'secret.txt'), path.join(root, 'src/link.txt'));
  const {searchFolder} = await import('../work-agent.mjs');
  assert.equal(await searchFolder(root, {pattern: 'needle'}), 'src/app.js:2: const needle = 2;');
  assert.equal(await searchFolder(root, {pattern: '^const needle'}), 'src/app.js:2: const needle = 2;');
  execFileSync('git', ['init', '-q'], {cwd: root});
  await writeFile(path.join(root, '.gitignore'), 'build-out/\n');
  await mkdir(path.join(root, 'build-out'));
  await writeFile(path.join(root, 'build-out/x.js'), 'needle built\n');
  assert.equal(await searchFolder(root, {pattern: 'needle'}), 'src/app.js:2: const needle = 2;');
});

test('done again with nothing changed after a failed review ends the work instead of asking the reviewer again', async t => {
  const root = await folder(t);
  await writeFile(path.join(root, 'a.js'), 'export const a = 1;\n');
  let reviews = 0, steps = 0;
  const model = {agent: async ({messages}) => {
    if (/strict reviewer/u.test(messages[0].content)) { reviews++; return {content: '{"met":false,"criteria":[],"issues":[],"missing":"화면 확인 근거가 없습니다"}'}; }
    if (/success criteria of the goal/u.test(messages[0].content)) return {content: '{"criteria":["a가 2다"]}'};
    steps++;
    return {content: steps === 1 ? '{"action":"edit","path":"a.js","old":"= 1","new":"= 2"}' : '{"action":"done","result":"pass","summary":"완료"}'};
  }};
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null, retryDelay: 5});
  const {id} = agent.start({sessionId: 'rv2', goal: 'a를 2로', mode: 'goal', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(reviews, 1);
  assert.equal(steps, 3);
  assert.equal(state.result, 'fail');
  assert.match(state.summary, /화면 확인 근거가 없습니다/u);
});

test('a request for documents only is told apart from one that builds', () => {
  assert.equal(documentsOnly('결제 화면에 쿠폰 적용 기능을 넣으려고 해. 구현은 하지 말고 설계 문서와 테스트 시나리오를 작성해줘.'), true);
  assert.equal(documentsOnly('결제 화면 쿠폰 기능의 테스트 시나리오를 만들어줘'), true);
  assert.equal(documentsOnly('로그인 화면을 구현하고 README 문서도 업데이트해줘'), false);
  assert.equal(documentsOnly('장바구니에 updateQty를 추가하고 테스트도 실행해줘'), false);
});

test('words the model writes before its JSON action become the progress line', () => {
  assert.equal(spokenBefore('기존 구조를 확인했습니다. 이제 updateQty를 추가하겠습니다.\n{"action":"edit","path":"a.js"}'),
    '기존 구조를 확인했습니다. 이제 updateQty를 추가하겠습니다.');
  assert.equal(spokenBefore('<think>plan</think>\n```json\n{"action":"read","path":"a.js"}\n```'), '');
  assert.equal(spokenBefore('{"action":"read","path":"a.js"}'), '');
});

test('a progress line keeps inline code', () => {
  assert.equal(spokenBefore('`cart.js`의 계산을 확인했습니다. 설계 문서를 쓰겠습니다.\n{"action":"write","path":"docs/a.md"}'),
    '`cart.js`의 계산을 확인했습니다. 설계 문서를 쓰겠습니다.');
});

test('work counts as self-verified only when a check the agent ran passed after its last change', () => {
  const step = (action, ok, label = action) => ({action, ok, label});
  assert.equal(verifiedAfterChange({steps: [step('edit', true), step('run', true)]}), true);
  assert.equal(verifiedAfterChange({steps: [step('edit', true), step('run', false)]}), false);
  assert.equal(verifiedAfterChange({steps: [step('run', true), step('edit', true)]}), false);
  assert.equal(verifiedAfterChange({steps: [step('edit', true), step('run', true, '최종 확인 · npm test')]}), false);
  assert.equal(verifiedAfterChange({steps: [step('read', true)]}), false);
});

test('/예상 answers with the estimate alone, from counted steps and this PC\'s measured pace', async t => {
  const root = await folder(t);
  await writeFile(path.join(root, 'pay.js'), 'export const pay = () => 1;\n');
  const asked = [];
  const model = {agent: async ({messages}) => {
    asked.push(messages[0].content);
    return {content: '{"parts":[{"title":"결제 코드 파악","steps":4},{"title":"리팩터링","steps":8},{"title":"테스트","steps":6}],"human_hours":6,"risks":["외부 결제 API"]}'};
  }};
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'e1', goal: '결제 모듈 리팩터링', mode: 'estimate', level: 30, minutes: 5, connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED');
  assert.equal(state.result, 'info');
  assert.equal(asked.length, 1);
  assert.match(asked[0], /You estimate a software task/u);
  // 18 steps at 20 s (no history yet) and 90 s of final checks: 7.5 → 8 minutes; over the 5-minute budget.
  assert.deepEqual([state.estimate.steps, state.estimate.minutes, state.estimate.low, state.estimate.high, state.estimate.over], [18, 8, 6, 13, true]);
  assert.match(state.summary, /^\*\*예상 개발 시간: 약 8분 \(6–13분\)\*\*/u);
  assert.match(state.summary, /사람 개발자 기준: 약 6시간/u);
  assert.match(state.summary, /정한 시간 5분: 부족할 수 있습니다/u);
  assert.deepEqual(state.changes, []);
});

test('with a time budget the agent is told to wrap up near the end, and stops when the time is up', async t => {
  const root = await folder(t);
  const real = Date.now;
  let offset = 0;
  Date.now = () => real() + offset;
  t.after(() => { Date.now = real; });
  const seen = [];
  const model = {agent: async ({messages}) => {
    if (/You estimate a software task/u.test(messages[0].content)) return {content: '{"parts":[{"title":"작업","steps":2}]}'};
    seen.push(messages.map(message => message.content).join('\n'));
    // The first step at the start, the second at 8.5 of 10 minutes, then past the budget.
    offset = [0, 8.5, 11][seen.length - 1] * 60000;
    return {content: '{"thought":"봅니다.","action":"list"}'};
  }};
  const agent = createWorkAgent({directory: await folder(t), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'b1', goal: '살펴봐', level: 12, minutes: 10, connection: async () => model});
  let state;
  for (const deadline = real() + 30000; real() < deadline; await delay(20)) if ((state = agent.status({id})).status !== 'RUNNING') break;
  assert.equal(state.budget, 10);
  assert.ok(state.estimate, 'a budget brings an estimate');
  assert.match(seen[0], /TIME BUDGET: 10 minutes in all/u);
  assert.match(seen[0], /TIME: 0 of 10 minutes used/u);
  // Past 80% the next request says to wrap up, and the step shows it.
  assert.match(seen[2], /Stop adding scope now/u);
  assert.ok(state.steps.some(step => /^시간 마무리 · 9\/10분$/u.test(step.label)), state.steps.map(step => step.label).join('\n'));
  assert.equal(state.result, 'info');
  assert.match(state.summary, /^정한 시간\(10분\)이 지나 작업을 멈췄습니다/u);
});

// 성능개선 요구사항 T8: the user's uncommitted work survives the run (and its review), and a change keeps the file's
// BOM and line endings — both checked without a model before the work counts as done.
test('the user\'s earlier uncommitted work is kept out of the review and put back when the run took it away', async t => {
  const {formatDrift, statusPaths} = await import('../work-agent.mjs');
  assert.deepEqual(statusPaths(' M notes.md\0?? 새 폴더/a b.txt\0R  new.js\0old.js\0'), ['notes.md', '새 폴더/a b.txt', 'new.js', 'old.js']);
  assert.deepEqual(formatDrift('﻿a\r\nb\r\n', '﻿a\r\nb\r\n'), []);
  assert.deepEqual(formatDrift('﻿a\r\nb\r\n', 'a\r\nc\n'), ['파일 앞의 BOM(UTF-8 서명)이 사라졌습니다', '줄바꿈이 CRLF인 파일에 LF 줄바꿈 1곳이 생겼습니다 (원래대로 CRLF)']);

  const root = await folder(t);
  const git = (...args) => execFileSync('git', args, {cwd: root, stdio: 'ignore'});
  await writeFile(path.join(root, 'notes.md'), '# 메모\n');
  await writeFile(path.join(root, 'conf.txt'), '﻿name=데모\r\nmode=old\r\n');
  await writeFile(path.join(root, 'plain.txt'), 'mode=old\n');
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'start');
  await writeFile(path.join(root, 'notes.md'), '# 메모\n\n- 사용자가 작성 중인 메모\n');
  const seen = [];
  const model = scripted([
    // The text as models write it (no BOM, LF): saved with the file's BOM and CRLF.
    JSON.stringify({action: 'write', path: 'conf.txt', content: 'name=데모\nmode=new\n'}),
    // CRLF written into an LF file (saved as LF), and the user's note "cleaned up".
    JSON.stringify({action: 'write', path: 'plain.txt', content: 'mode=new\r\n'}),
    JSON.stringify({action: 'write', path: 'notes.md', content: '# 메모\n'}),
    '{"action":"done","result":"pass","summary":"바꿨습니다."}',
    messages => { assert.match(messages.at(-1).content, /USER CHANGES[\s\S]*사용자가 작성 중인 메모/u); return JSON.stringify({action: 'write', path: 'notes.md', content: '# 메모\n\n- 사용자가 작성 중인 메모\n'}); },
    '{"action":"done","result":"pass","summary":"두 파일의 mode만 new로 바꿨습니다."}',
  ], seen);
  const agent = createWorkAgent({directory: path.join(os.tmpdir(), 'snc-state-' + path.basename(root)), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'user-work', goal: 'conf.txt와 plain.txt의 mode=old를 mode=new로 바꿔줘', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  // The task saw the user's earlier change as theirs, and the careless write was told at once.
  assert.match(seen[0][1].content, /USER'S EARLIER CHANGES[^\n]*\nnotes\.md/u);
  assert.deepEqual(state.steps.filter(step => /사용자 변경 보존|파일 형식 검사/u.test(step.label)).map(step => step.label), ['사용자 변경 보존 · 확인 필요']);
  assert.equal(await readFile(path.join(root, 'notes.md'), 'utf8'), '# 메모\n\n- 사용자가 작성 중인 메모\n');
  assert.equal(await readFile(path.join(root, 'conf.txt'), 'utf8'), '﻿name=데모\r\nmode=new\r\n');
  assert.equal(await readFile(path.join(root, 'plain.txt'), 'utf8'), 'mode=new\n');
});

// T9: a check that prints OK but exits non-zero is reported as failed in the answer's first sentence.
test('a failed check must lead the answer, whatever its output says', async t => {
  const {checkKey, opensWithPreamble, unreportedFailures} = await import('../work-agent.mjs');
  for (const text of ['프로젝트 파일 3개를 모두 확인했습니다. 결과를 정리해 드리겠습니다.\n\n## 결론', '운영 환경에서 값의 구조를 확인했습니다. 분석 결과를 정리해 드립니다.', '`npm run check` 실행 결과는 다음과 같습니다:', '## 결과\n실행 결과:'])
    assert.equal(opensWithPreamble(text), true, text);
  for (const text of ['**`npm run check`는 실패했습니다 (종료 코드 7).**', '네', 'OK', '**값은 확인할 수 없습니다.** 파일을 확인했습니다.', 'retryLimit은 `config/demo.json`에서 2입니다.'])
    assert.equal(opensWithPreamble(text), false, text);
  assert.equal(checkKey('cd "/a b" && NODE_ENV=test npm run verify -- --quiet'), 'npm run verify');
  // Paths and file arguments never make a command a check (seen as false alarms with Codex), and the same check on one
  // file or on all shares its key.
  for (const command of ['ls -la /x/e2e-counter && cat /x/e2e-counter/index.html', 'cat > test/duration.test.js', 'mkdir -p e2e', 'node -e "import(\'./test/a.test.js\')"', 'npm install'])
    assert.equal(checkKey(command), null, command);
  assert.equal(checkKey('cd /x/implement-duration-1 && node --test --test-reporter spec test/parseDuration.test.js 2>&1'), 'node --test');
  assert.equal(checkKey("/bin/bash -lc 'cd /x && node --test'"), 'node --test');
  assert.equal(checkKey('python3 -m unittest discover -q'), 'python -m unittest');
  assert.equal(checkKey('make test'), 'make test');
  assert.equal(opensWithPreamble('모든 테스트가 통과했습니다. 완료 내용을 정리하겠습니다.'), false);
  const run = {exits: {'npm run verify': {command: 'npm run verify', code: 3}}};
  assert.equal(unreportedFailures(run, '**모든 규칙 통과 확인**\n- 하지만 종료 코드는 3(실패)').length, 1);
  assert.deepEqual(unreportedFailures(run, '**`npm run verify`는 종료 코드 3으로 비정상 종료됩니다.**'), []);
  assert.deepEqual(unreportedFailures({exits: {'npm test': {command: 'npm test', code: 0}}}, '고쳤습니다'), []);

  const root = await folder(t);
  await writeFile(path.join(root, 'package.json'), JSON.stringify({scripts: {check: 'node check.js'}}));
  await writeFile(path.join(root, 'check.js'), "console.log('OK'); process.exit(7);\n");
  const model = scripted([
    '{"action":"run","command":"npm run check"}',
    '{"action":"done","result":"info","summary":"**검사가 모두 통과했습니다.** 마지막 줄이 OK입니다."}',
    messages => { assert.match(messages.at(-1).content, /RESULT CHECK[\s\S]*npm run check` → 종료 코드 7/u); return '{"action":"done","result":"info","summary":"**`npm run check`는 실패했습니다 (종료 코드 7).** 출력은 OK로 끝나지만 종료 코드가 7입니다."}'; },
  ]);
  const agent = createWorkAgent({directory: path.join(os.tmpdir(), 'snc-state-' + path.basename(root)), folderOf: async () => root, browser: async () => ({}), browserAgent: null});
  const {id} = agent.start({sessionId: 'claims', goal: 'npm run check 를 실행해서 결과를 알려 주세요. 파일은 고치지 마세요.', connection: async () => model});
  const state = await finish(agent, id);
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.match(state.summary, /^\*\*`npm run check`는 실패했습니다 \(종료 코드 7\)/u);
  assert.ok(state.steps.some(step => step.label === '결과 보고 검사 · 실패한 검사'));
});

test('a passing test run settles earlier failing test runs under another command, but not a failing lint', async () => {
  const {noteCheck, unreportedFailures} = await import('../work-agent.mjs');
  const run = {};
  for (const [command, code] of [['node --test test/a.test.js', 1], ['npm run lint', 2], ['cd /x && npm test', 0]]) noteCheck(run, command, code, '');
  assert.deepEqual(Object.entries(run.exits).filter(([, item]) => item.code !== 0).map(([key]) => key), ['npm run lint']);
  assert.equal(unreportedFailures(run, '**고쳤고 테스트가 통과합니다.**').length, 1);
});
