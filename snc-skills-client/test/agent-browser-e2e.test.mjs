import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';
import {chromium} from 'playwright';
import {createAgentBrowser} from '../agent-browser.mjs';

const playwrightCli = createRequire(import.meta.url).resolve('@playwright/test/cli');
const run = promisify(execFile);

test('Playwright Test submits a form in the SNC browser and the live preview follows it', {timeout: 45000}, async t => {
  const preview = createAgentBrowser();
  t.after(() => preview.close());
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'snc-playwright-'));
  t.after(() => rm(temporary, {recursive: true, force: true}));
  let saved = false;
  let seen = false;
  const source = createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (request.url === '/seen') {
      response.writeHead(seen ? 200 : 202).end();
    } else if (request.method === 'POST' && request.url === '/saved') {
      saved = true;
      response.end('<title>Saved</title><h1>Saved in SNC E2E</h1>');
    } else {
      response.end('<title>Form</title><form action="/saved" method="post"><button>Save</button></form>');
    }
  });
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {
    source.close(resolve);
    source.closeAllConnections();
  }));
  const origin = `http://127.0.0.1:${source.address().port}`;
  const {browsers: [{endpoint, id}]} = await preview.request('start');
  const config = path.join(temporary, 'playwright.config.mjs');
  await writeFile(config, `export default {testDir:'.', workers:1, use:{baseURL:${JSON.stringify(origin)}}};`);
  await writeFile(path.join(temporary, 'form.spec.mjs'), `
    import {expect, test as base} from ${JSON.stringify(import.meta.resolve('@playwright/test'))};
    import {withSNCBrowser} from ${JSON.stringify(new URL('../playwright-fixture.mjs', import.meta.url))};
    const test = withSNCBrowser(base);
    test('save form', async ({page}) => {
      await page.goto('/');
      await page.getByRole('button', {name:'Save'}).click();
      await expect(page).toHaveURL('/saved');
      await expect(page.getByRole('heading', {name:'Saved in SNC E2E'})).toBeVisible();
      await expect.poll(async () => (await page.request.get('/seen')).status(), {timeout:20000}).toBe(200);
    });
  `);

  const result = run(process.execPath, [playwrightCli, 'test', '--config', config, '--reporter=line'], {
    cwd: temporary, env: {...process.env, SNC_BROWSER_CDP: endpoint, SNC_E2E_SLOW_MO: '0'}, timeout: 32000,
  });
  const observe = async () => {
    const deadline = Date.now() + 19000;
    while (Date.now() < deadline) {
      const live = await preview.request('frame', {browserId: id});
      if (live.frame && live.tabs.some(tab => tab.id === live.tab && tab.url === origin + '/saved')) {
        assert(Buffer.from(live.frame, 'base64').subarray(0, 2).equals(Buffer.from([0xff, 0xd8])));
        return;
      }
      await delay(250);
    }
    assert.fail('The preview did not show the form submission in the SNC browser.');
  };
  await Promise.race([observe(), result.then(() => assert.fail('Playwright finished before the preview saw the result.'))]);
  assert.equal(saved, true);
  seen = true;
  await result;
  assert.equal((await fetch(endpoint + '/json/version')).ok, true);
});

test('workspace browser input drives the displayed Chromium tab', {timeout: 20000}, async t => {
  const preview = createAgentBrowser();
  t.after(() => preview.close());
  const fixture = createServer((request,response)=>{
    response.setHeader('Content-Type','text/html; charset=utf-8');
    response.end('<title>Manual</title><input aria-label="Name"><button>Save</button><output></output>' +
      '<script>document.querySelector("button").onclick=()=>document.querySelector("output").value=document.querySelector("input").value;</script>');
  });
  await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>{fixture.close(resolve);fixture.closeAllConnections();}));

  const {browsers:[{id:browserId,tabs:[{id:tab}],endpoint}]} = await preview.request('start');
  const target = {browserId,tab};
  await assert.rejects(preview.request('navigate',{...target,url:'file:///tmp/file'}),/HTTP/u);
  await assert.rejects(preview.request('navigate',{...target,tab:'unknown',url:'http://127.0.0.1/'}),/화면이 바뀌었습니다/u);
  await preview.request('navigate',{...target,url:'http://127.0.0.1:'+fixture.address().port});
  const connected = await chromium.connectOverCDP(endpoint);
  t.after(()=>connected.close().catch(()=>{}));
  const page = connected.contexts()[0].pages()[0];
  const form = page.getByRole('textbox',{name:'Name'});
  await form.waitFor();
  assert.equal((await preview.request('frame',{browserId})).interactive,true);

  async function click(locator) {
    const point = await locator.evaluate(element=>{
      const bounds = element.getBoundingClientRect();
      return {x:(bounds.x+bounds.width/2)/innerWidth,y:(bounds.y+bounds.height/2)/innerHeight};
    });
    const left = {...point,button:'left',clickCount:1,modifiers:0};
    return preview.request('input',{...target,events:[{kind:'mousePressed',buttons:1,...left},{kind:'mouseReleased',buttons:0,...left}]});
  }
  await click(form);
  await preview.request('input',{...target,events:[{kind:'keyDown',key:'A',code:'KeyA',keyCode:65,repeat:false,modifiers:8,text:'A'},
    {kind:'text',text:' 한글',modifiers:0}]});
  await click(page.getByRole('button',{name:'Save'}));
  assert.equal(await page.locator('output').textContent(),'A 한글');
});

test('the browser agent reads on-screen controls first, reaches results below a long menu, and follows a new tab', {timeout: 60000}, async t => {
  const {createBrowserAgent} = await import('../browser-agent.mjs');
  const browser = createAgentBrowser();
  t.after(() => browser.close());
  const menu = Array.from({length: 150}, (_, index) => `<a href="/menu/${index}">메뉴 ${index}</a>`).join(' ');
  const source = createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (request.url.startsWith('/result')) response.end('<title>결과</title><main><h1>검색 결과</h1><a href="/target" target="_blank">첫 번째 결과 페이지</a></main>');
    else if (request.url === '/target') response.end('<title>대상</title><main><h1>도착했습니다</h1><button>확인</button></main>');
    else response.end(`<title>검색</title><nav style="height:2000px">${menu}</nav><form action="/result"><input name="q" placeholder="검색어"><button>검색</button></form>`);
  });
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { source.close(resolve); source.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${source.address().port}`;
  const {selected: browserId, browsers: [{tabs: [{id: tab}]}]} = await browser.request('start');
  await browser.request('navigate', {browserId, tab, url: origin + '/'});
  const seen = [];
  const model = {step: async ({messages}) => {
    const page = JSON.parse(messages.at(-1).content.slice('Current page:\n'.length));
    seen.push(page);
    const find = test => page.elements.find(test);
    if (page.title === '검색') return {content: JSON.stringify({action: 'type', id: find(e => e.tag === 'input').id, text: 'SNC', submit: true})};
    if (page.title === '결과') return {content: '<think>{결과}</think> {"action":"click","element":' + find(e => e.name === '첫 번째 결과 페이지').id + '}'};
    return {content: JSON.stringify({action: 'done', result: page.text.includes('도착했습니다') ? 'pass' : 'fail', summary: page.title})};
  }};
  const agent = createBrowserAgent({browser: (action, input) => browser.request(action, input)});
  const {id} = agent.start({browserId, goal: '검색하고 첫 결과 열기', connection: async () => model});
  let state;
  for (let attempt = 0; attempt < 100; attempt++) { await delay(300); state = agent.status({id}); if (state.status !== 'RUNNING') break; }
  assert.equal(state.status, 'COMPLETED', JSON.stringify({error: state.error, steps: state.steps, seen: seen.map(page => page.title + ':' + page.elements.length)}));
  assert.equal(state.result, 'pass');
  // The form below 150 menu links was offered (in at most 120 controls), and the new tab was read once loaded.
  assert(seen[0].elements.length <= 120 && seen[0].elements.some(e => e.tag === 'input'));
  assert.equal(seen.at(-1).title, '대상');
  assert(seen.at(-1).elements.length > 0);
});
