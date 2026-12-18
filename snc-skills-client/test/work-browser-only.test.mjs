import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, rm, symlink, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createAgentBrowser} from '../agent-browser.mjs';
import {commandEnvironment, systemBrowserCommand} from '../work-agent.mjs';

const run = promisify(execFile);
const here = fileURLToPath(new URL('..', import.meta.url));

test('commands that would open the system browser or a browser of their own are recognized', () => {
  for (const [command, url] of [['start http://localhost:3000', 'http://localhost:3000'], ['cmd /c start "" https://a.b/c', 'https://a.b/c'],
    ['xdg-open http://127.0.0.1:5173/', 'http://127.0.0.1:5173/'], ['explorer.exe https://x.y', 'https://x.y'], ['Start-Process https://x.y', 'https://x.y'],
    ['python -m webbrowser -t http://x.y', 'http://x.y'], ['"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" http://x.y', 'http://x.y'],
    ['msedge.exe --new-window http://x.y', 'http://x.y']])
    assert.deepEqual(systemBrowserCommand(command), {part: command, url, only: true}, command);
  assert.equal(systemBrowserCommand('npm run dev && start http://localhost:3000').only, false);
  assert.equal(systemBrowserCommand('xdg-open report.html').url, null);
  for (const command of ['npx playwright codegen http://x', 'npx playwright test --ui', 'PWDEBUG=1 npx playwright test'])
    assert.ok(systemBrowserCommand(command), command);
  for (const command of ['start npm run dev', 'start /b node server.js', 'open README.md', 'npx playwright test', 'node chrome-check.js',
    'npm test', 'chromedriver --port=9515', 'python app.py'])
    assert.equal(systemBrowserCommand(command), null, command);
});

test('a project\'s own Playwright launch connects to the work browser, and is refused when none is open', {timeout: 90000}, async t => {
  const project = await mkdtemp(path.join(os.tmpdir(), 'snc-work-browser-only-'));
  t.after(() => rm(project, {recursive: true, force: true}));
  await symlink(path.join(here, 'node_modules'), path.join(project, 'node_modules'), 'junction');
  await writeFile(path.join(project, 'esm.mjs'), `import {chromium, webkit} from 'playwright';
const browser = await chromium.launch({headless: false});
const page = await browser.newPage();
await page.setContent('<h1>앱 안</h1>');
const other = await webkit.launch();
console.log(JSON.stringify({text: await page.textContent('h1'), version: browser.version(), webkit: other.version()}));
await other.close();
await browser.close();`);
  await writeFile(path.join(project, 'cjs.cjs'), `require('playwright-core').chromium.launch().then(b => b.close().then(() => console.log('connected')), e => console.log(e.message));`);
  const state = await mkdtemp(path.join(os.tmpdir(), 'snc-state-'));
  t.after(() => rm(state, {recursive: true, force: true}));
  // No work browser: refused (no browser of its own is started).
  const refused = await run(process.execPath, ['cjs.cjs'], {cwd: project, env: {...commandEnvironment({SNC_BROWSER_CDP: ''}), XDG_STATE_HOME: state, LOCALAPPDATA: state}});
  assert.match(refused.stdout, /앱 안의 작업 브라우저에서만/u);

  const browser = createAgentBrowser();
  t.after(() => browser.close());
  const {selected, browsers} = await browser.request('start');
  const endpoint = browsers.find(item => item.id === selected).endpoint;
  const {Browser: version} = await (await fetch(endpoint + '/json/version')).json();
  const env = commandEnvironment({SNC_BROWSER_CDP: endpoint});
  const esm = JSON.parse((await run(process.execPath, ['esm.mjs'], {cwd: project, env})).stdout);
  assert.equal(esm.text, '앱 안');
  assert.equal(version.split('/')[1], esm.version, 'the work browser, not a Chromium of its own');
  assert.equal(esm.webkit, esm.version, 'WebKit runs in the work browser too');
  assert.match((await run(process.execPath, ['cjs.cjs'], {cwd: project, env})).stdout, /connected/u);
  // Closing the test's browser leaves the work browser running.
  assert.equal((await (await fetch(endpoint + '/json/version')).json()).Browser, version);
});
