import assert from 'node:assert/strict';
import {chmod, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import {createAgentBrowser} from '../agent-browser.mjs';
import {agentResult, evidenceOnPage, maxAgents, swarmTasks} from '../mouse-swarm.mjs';
import {createWorkAgent} from '../work-agent.mjs';

test('swarm tasks: strings or {name, task}, named and colored per agent, at most four', () => {
  const list = swarmTasks(['가격 확인', {name: '재고', task: '재고 확인'}, {goal: '배송 확인'}]);
  assert.deepEqual(list.map(item => item.name), ['에이전트 A', '재고', '에이전트 C']);
  assert.equal(new Set(list.map(item => item.color)).size, 3);
  assert.equal(list[2].task, '배송 확인');
  assert.throws(() => swarmTasks([]), /하나 이상/u);
  assert.throws(() => swarmTasks(Array.from({length: maxAgents + 1}, (_, index) => 'task ' + index)), /4개까지/u);
});

test('evidence counts only when the page shows it (spacing and case aside); an agent\'s answer is read as JSON or words', () => {
  const page = {text: '주문 번호\n  A-1024  저장됨', title: 'Order', url: 'http://x/order', elements: [{name: '다시 저장'}]};
  assert.equal(evidenceOnPage('a-1024 저장됨', page), true);
  assert.equal(evidenceOnPage('"다시 저장"', page), true);
  assert.equal(evidenceOnPage('결제 완료', page), false);
  assert.equal(evidenceOnPage('', page), false);
  assert.deepEqual(agentResult('확인했습니다.\n```json\n{"result":"pass","summary":"가격 확인","evidence":"12,000원"}\n```'),
    {result: 'pass', summary: '가격 확인', evidence: '12,000원'});
  assert.deepEqual(agentResult('찾지 못했습니다'), {result: 'info', summary: '찾지 못했습니다', evidence: ''});
});

// A stand-in for Codex. The main Codex (workspace-write) hands three parts to browser_swarm; each agent of the swarm
// (read-only, its own codex exec) opens its page, clicks 상세 보기 and answers with the price as evidence. Agent B's
// first click names a control that is not there.
const swarmCodex = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const url = JSON.parse(args.find(arg => arg.startsWith('mcp_servers.snc.url=')).slice('mcp_servers.snc.url='.length));
const agent = args[args.indexOf('-s') + 1] === 'read-only';
const LOG = require('node:path').join(__dirname, 'swarm.log');
const say = event => process.stdout.write(JSON.stringify(event) + '\\n');
let id = 0;
const rpc = (method, params) => fetch(url, {method: 'POST', headers: {'content-type': 'application/json', authorization: 'Bearer ' + process.env.SNC_CODEX_TOKEN},
  body: JSON.stringify({jsonrpc: '2.0', id: ++id, method, params})}).then(response => response.json());
const tool = async (name, input) => { const reply = (await rpc('tools/call', {name, arguments: input})).result; return {text: reply.content[0].text, error: reply.isError}; };
let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { prompt += chunk; });
process.stdin.on('end', async () => {
  say({type: 'thread.started', thread_id: agent ? 'agent' : 'main'});
  say({type: 'turn.started'});
  await rpc('initialize', {protocolVersion: '2025-06-18'});
  const names = (await rpc('tools/list')).result.tools.map(item => item.name);
  if (!agent) {
    const origin = /http:\\/\\/127\\.0\\.0\\.1:\\d+/.exec(prompt)[0];
    const report = await tool('browser_swarm', {tasks: [{name: '가격 A', task: origin + '/a 상세 가격 확인'}, {name: '가격 B', task: origin + '/b 상세 가격 확인'}, origin + '/c 상세 가격 확인']});
    say({type: 'item.completed', item: {id: 'm', type: 'agent_message', text: JSON.stringify({names, report: report.text})}});
  } else {
    fs.appendFileSync(LOG, JSON.stringify({names, at: 'start', time: Date.now()}) + '\\n');
    const target = /http:\\/\\/\\S+/.exec(prompt)[0];
    let page = (await tool('browser_open', {url: target})).text;
    if (target.endsWith('/b')) await tool('browser_act', {kind: 'click', id: 99});
    const control = page.split('CONTROLS')[1].split('\\n').find(line => line.includes('상세 보기')).split(' ')[0];
    await new Promise(resolve => setTimeout(resolve, 400));
    page = (await tool('browser_act', {kind: 'click', id: Number(control)})).text;
    for (let attempt = 0; attempt < 10 && !/가격 [\\d,]+원/.test(page); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 200));
      page = (await tool('browser_read', {})).text;
    }
    const price = /가격 [\\d,]+원/.exec(page)[0];
    fs.appendFileSync(LOG, JSON.stringify({at: 'end', time: Date.now()}) + '\\n');
    say({type: 'item.completed', item: {id: 'm', type: 'agent_message', text: JSON.stringify({result: 'pass', summary: price, evidence: price})}});
  }
  say({type: 'turn.completed', usage: {input_tokens: 1, output_tokens: 1}});
});
`;

test('mouse swarm: Codex hands parts to Codex agents that work at once, each in its own tab with its own cursor, with checked evidence', {timeout: 120000}, async t => {
  const store = await mkdtemp(path.join(os.tmpdir(), 'snc-swarm-'));
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-swarm-work-'));
  t.after(() => Promise.all([rm(store, {recursive: true, force: true}), rm(root, {recursive: true, force: true})]));
  const bin = path.join(store, 'codex');
  await writeFile(bin, swarmCodex);
  await chmod(bin, 0o755);
  const log = path.join(store, 'swarm.log');
  const previous = process.env.SNC_CODEX_BIN;
  process.env.SNC_CODEX_BIN = bin;
  t.after(() => { if (previous === undefined) delete process.env.SNC_CODEX_BIN; else process.env.SNC_CODEX_BIN = previous; });
  const browser = createAgentBrowser();
  t.after(() => browser.close());
  const pages = {'/a': ['상품 A', '가격 12,000원'], '/b': ['상품 B', '가격 34,000원'], '/c': ['상품 C', '가격 56,000원']};
  const source = createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    const [title, price] = pages[request.url.replace(/\/detail$/u, '')] ?? ['없음', ''];
    if (request.url.endsWith('/detail')) response.end(`<title>${title} 상세</title><main><h1>${title}</h1><p>${price}</p></main>`);
    else response.end(`<title>${title}</title><main><h1>${title}</h1><a href="${request.url}/detail">상세 보기</a></main>`);
  });
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { source.close(resolve); source.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${source.address().port}`;

  const model = {workEngine: {engine: 'codex', wire_api: 'responses', model: 'm'}, forward: async () => new Response('{}')};
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: (action, input) => browser.request(action, input)});
  const {id} = agent.start({sessionId: 'swarm', goal: `${origin} 세 상품 가격을 멀티 커서로 확인해줘`, connection: async () => model});
  let state;
  for (const deadline = Date.now() + 100000; Date.now() < deadline; await delay(200)) { state = agent.status({id}); if (state.status !== 'RUNNING') break; }
  assert.equal(state.status, 'COMPLETED', state.error);
  const {names, report} = JSON.parse(state.summary);
  if (process.env.SWARM_DEBUG) console.log(report);
  // The main Codex has the work browser and the swarm; an agent of the swarm only its tab's browser tools.
  assert.ok(['browser_open', 'browser_read', 'browser_act', 'browser_swarm'].every(name => names.includes(name)), names.join(', '));
  const events = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(events.find(event => event.names).names, ['browser_open', 'browser_read', 'browser_act']);
  // The three agents worked at the same time.
  const starts = events.filter(event => event.at === 'start').map(event => event.time), ends = events.filter(event => event.at === 'end').map(event => event.time);
  assert.equal(starts.length, 3);
  assert.ok(Math.max(...starts) < Math.min(...ends), 'every agent started before the first one finished');
  for (const [name, price] of [['가격 A', '12,000'], ['가격 B', '34,000'], ['에이전트 C', '56,000']])
    assert.match(report, new RegExp(`## ${name} — 통과 · 화면 근거 확인: "가격 ${price}원"`, 'u'), report);
  // Agent B's click on a control that was not there shows as a failed step, and it went on.
  assert.match(report, /## 가격 B[^#]*실패 후 다시 시도 1번[^#]*조작 · click 99번 → 실패[^#]*조작 · click \d+번 → 성공/u);

  // Each agent's tab shows its own named cursor where it clicked; the swarm's tabs are distinct.
  const {browsers} = await browser.request('status');
  const cdp = await chromium.connectOverCDP(browsers[0].endpoint);
  t.after(() => cdp.close());
  const labels = [];
  for (const context of cdp.contexts()) for (const page of context.pages())
    labels.push(...await page.locator('[data-snc-agent-pointer]').allInnerTexts());
  assert.deepEqual(labels.sort(), ['가격 A', '가격 B', '에이전트 C']);
});
