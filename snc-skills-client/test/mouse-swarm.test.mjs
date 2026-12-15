import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import {createAgentBrowser} from '../agent-browser.mjs';
import {createBrowserAgent, evidenceOnPage} from '../browser-agent.mjs';
import {createMouseSwarm, maxAgents, swarmReport, swarmTasks} from '../mouse-swarm.mjs';

test('swarm tasks: strings or {name, task}, named and colored per agent, at most four', () => {
  const list = swarmTasks(['가격 확인', {name: '재고', task: '재고 확인'}, {goal: '배송 확인'}]);
  assert.deepEqual(list.map(item => item.name), ['에이전트 A', '재고', '에이전트 C']);
  assert.equal(new Set(list.map(item => item.color)).size, 3);
  assert.equal(list[2].task, '배송 확인');
  assert.throws(() => swarmTasks([]), /하나 이상/u);
  assert.throws(() => swarmTasks(Array.from({length: maxAgents + 1}, (_, index) => 'task ' + index)), /4개까지/u);
});

test('evidence counts only when the page shows it (spacing and case aside)', () => {
  const page = {text: '주문 번호\n  A-1024  저장됨', title: 'Order', url: 'http://x/order', elements: [{name: '다시 저장'}]};
  assert.equal(evidenceOnPage('a-1024 저장됨', page), true);
  assert.equal(evidenceOnPage('"다시 저장"', page), true);
  assert.equal(evidenceOnPage('결제 완료', page), false);
  assert.equal(evidenceOnPage('', page), false);
});

test('mouse swarm: three agents work at once, each in its own window with its own cursor, and report verified results', {timeout: 90000}, async t => {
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
  const {selected: browserId} = await browser.request('start');

  // A scripted model per task: open the page, click 상세 보기, then finish with the price as evidence. The first
  // click of agent B fails once (a missing element) to exercise recovery.
  let concurrent = 0, peak = 0;
  const model = {step: async ({messages}) => {
    concurrent++; peak = Math.max(peak, concurrent);
    await delay(250);
    concurrent--;
    const task = messages[1].content;
    const path = /\/[abc]\b/u.exec(task)[0];
    const page = JSON.parse(messages.at(-1).content.slice('Current page:\n'.length));
    if (!page.url.startsWith(origin)) return {content: JSON.stringify({action: 'navigate', url: origin + path})};
    if (!page.url.endsWith('/detail')) {
      const recovering = messages.some(message => /^Recovery:/u.test(message.content));
      const failed = messages.filter(message => /^Result: 실패/u.test(message.content)).length;
      if (path === '/b' && !failed && !recovering) return {content: JSON.stringify({action: 'click', id: 99})};
      if (path === '/b' && failed === 1 && !recovering) return {content: JSON.stringify({action: 'click', id: 98})};
      return {content: JSON.stringify({action: 'click', id: page.elements.find(item => item.name === '상세 보기').id})};
    }
    const price = /가격 [\d,]+원/u.exec(page.text)[0];
    return {content: JSON.stringify({action: 'done', result: 'pass', summary: price, evidence: price})};
  }};
  const browserAgent = createBrowserAgent({browser: (action, input) => browser.request(action, input)});
  const swarm = createMouseSwarm({browser: (action, input) => browser.request(action, input), browserAgent, thumbEvery: 300});
  const {id} = await swarm.start({browserId, connection: async () => model, tasks: [
    {name: '가격 A', task: `${origin}/a 상세 가격 확인`}, {name: '가격 B', task: `${origin}/b 상세 가격 확인`}, `${origin}/c 상세 가격 확인`]});
  let state;
  for (let attempt = 0; attempt < 200; attempt++) { await delay(300); state = swarm.status({id}); if (state.status !== 'RUNNING') break; }
  assert.equal(state.status, 'COMPLETED', swarmReport(state));
  assert(peak >= 2, 'the agents thought at the same time (peak ' + peak + ')');
  assert.equal(new Set(state.agents.map(agent => agent.tab)).size, 3);
  for (const agent of state.agents) {
    assert.equal(agent.result, 'pass', swarmReport(state));
    assert.equal(agent.verified, true);
    assert.match(agent.thumb, /^data:image\/jpeg;base64,/u);
    // Where its cursor is on the picture (the app draws it there at full size).
    assert(agent.screen?.width > 0 && agent.screen?.height > 0, 'picture size');
    assert(agent.cursor && agent.cursor.x > 0 && agent.cursor.x < 1 && agent.cursor.y > 0 && agent.cursor.y < 1, JSON.stringify(agent.cursor));
  }
  assert.deepEqual(state.agents.map(agent => agent.evidence), ['가격 12,000원', '가격 34,000원', '가격 56,000원']);
  assert(state.agents[1].recoveries >= 1, 'agent B recovered after two failed clicks');
  assert.match(swarmReport(state), /## 가격 B — 통과 · 화면 근거 확인/u);

  // Each agent's tab shows its own named cursor where it clicked.
  const {browsers} = await browser.request('status');
  const cdp = await chromium.connectOverCDP(browsers.find(item => item.id === browserId).endpoint);
  t.after(() => cdp.close());
  const labels = [];
  for (const context of cdp.contexts()) for (const page of context.pages())
    labels.push(...await page.locator('[data-snc-agent-pointer]').allInnerTexts());
  assert.deepEqual(labels.sort(), ['가격 A', '가격 B', '에이전트 C']);
});
