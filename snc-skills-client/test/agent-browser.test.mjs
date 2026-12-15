import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import test from 'node:test';
import {chromiumPath,computerBrowserSettings,createAgentBrowser} from '../agent-browser.mjs';
import {createAgentPointer} from '../agent-browser-pointer.mjs';

async function cdpEndpoint(t,title) {
  const server = createServer((request,response)=>{
    assert.equal(request.url,'/json/list');
    response.setHeader('content-type','application/json');
    response.end(JSON.stringify([
      {id:'page-a',type:'page',url:'https://user:password@example.test/work?token=123#section',title,webSocketDebuggerUrl:'ws://localhost/unused'},
      {id:'internal',type:'page',url:'chrome://settings/',title:'Settings',webSocketDebuggerUrl:'ws://localhost/unused'},
      {id:'worker',type:'worker',url:'https://example.test/worker',webSocketDebuggerUrl:'ws://localhost/unused'},
    ]));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
  return server.address().port;
}

test('CDP registrations isolate multiple local endpoints and detach leaves external browsers running',async t=>{
  const [port,other] = await Promise.all([cdpEndpoint(t,'Work'),cdpEndpoint(t,'Review')]);
  let user = 'first';
  const browser = createAgentBrowser({account:()=>user});
  t.after(()=>browser.close());
  await assert.rejects(browser.request('connect',{endpoint:'https://example.test:9222'}),/로컬 Chromium/u);
  await assert.rejects(browser.request('connect',{endpoint:'65536'}),/로컬 Chromium/u);
  const first = await browser.request('connect',{endpoint:`http://localhost:${port}/`});
  const [connected] = first.browsers;
  assert.equal(connected.endpoint,`http://127.0.0.1:${port}`);
  assert.equal(connected.managed,false);
  assert.deepEqual(connected.tabs,[{id:'page-a',title:'Work',url:'https://example.test/work'}]);
  const second = await browser.request('connect',{endpoint:String(other)});
  assert.notEqual(first.selected,second.selected);
  assert.deepEqual(second.browsers.map(entry=>entry.tabs[0].title),['Work','Review']);
  const repeat = await browser.request('connect',{endpoint:String(port)});
  assert.equal(repeat.selected,first.selected);
  assert.equal(repeat.browsers.length,2);
  const remaining = await browser.request('disconnect',{browserId:first.selected});
  assert.deepEqual(remaining.browsers.map(entry=>entry.id),[second.selected]);
  assert.deepEqual(await browser.request('frame',{browserId:first.selected}),{removed:true});
  assert.equal((await fetch(`http://127.0.0.1:${port}/json/list`)).ok,true);
  user = 'second';
  assert.deepEqual(await browser.request('status'),{browsers:[]});
  assert.equal((await fetch(`http://127.0.0.1:${other}/json/list`)).ok,true);
});

test('named agents sharing a page serialize marked mouse input',async()=>{
  const seen = [];
  const page = {
    async evaluate(_operation,metadata) { seen.push(metadata); },
    mouse:{async move(){seen.push('move');},async click(){seen.push('click');}},
  };
  const reviewer = createAgentPointer(page,{name:'Reviewer',color:'#398cff'});
  const tester = createAgentPointer(page,{name:'QA',color:'#ef8354'});
  await Promise.all([reviewer.move(12,34),tester.click(22,42)]);
  assert.deepEqual(seen.map(value=>value.label ?? value),['Reviewer','move','QA','click']);
  assert.notEqual(seen[0].id,seen[2].id);
  assert.notEqual(seen[0].tint,seen[2].tint);
  assert.equal(seen[2].pressed,true);
});

test('a browser that will not start is skipped with its reason, and the next one is used',async t=>{
  const {mkdtemp,writeFile,chmod,rm} = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const folder = await mkdtemp(path.join(os.tmpdir(),'snc-fake-browser-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const port = await cdpEndpoint(t,'Started');
  // The first "browser" exits at once; the second writes DevToolsActivePort for the fake CDP endpoint and stays up.
  const broken = path.join(folder,'broken-browser');
  await writeFile(broken,'#!/bin/sh\nexit 3\n');
  const working = path.join(folder,'working-browser');
  await writeFile(working,`#!/bin/sh\nfor a in "$@"; do case "$a" in --user-data-dir=*) d="\${a#--user-data-dir=}";; esac; done\nprintf '${port}\\n/devtools/browser/x\\n' > "$d/DevToolsActivePort"\nexec sleep 30\n`);
  await Promise.all([chmod(broken,0o755),chmod(working,0o755)]);
  if (process.platform === 'win32') return t.skip('shell scripts');
  const browser = createAgentBrowser({browserPath:async()=>[broken,working]});
  t.after(()=>browser.close());
  const opened = await browser.request('start');
  assert.equal(opened.browsers[0].endpoint,`http://127.0.0.1:${port}`);
  assert.equal(opened.browsers[0].managed,true);
  const failing = createAgentBrowser({browserPath:async()=>[broken]});
  t.after(()=>failing.close());
  await assert.rejects(failing.request('start'),/broken-browser: 시작 직후 종료됨/u);
});

test('the work browser is Edge first, then Chrome, then one Chromium; the app\'s own browser last',async()=>{
  const windows = {platform:'win32',env:{'ProgramFiles(x86)':'C:\\PF86',ProgramFiles:'C:\\PF',LOCALAPPDATA:'C:\\Users\\a\\AppData\\Local',PLAYWRIGHT_BROWSERS_PATH:'0'},electron:false};
  const all = new Set(['C:\\PF\\Google\\Chrome\\Application\\chrome.exe','C:\\PF86\\Microsoft\\Edge\\Application\\msedge.exe']);
  assert.deepEqual(await chromiumPath({...windows,exists:async file=>all.has(file)}),['C:\\PF86\\Microsoft\\Edge\\Application\\msedge.exe','C:\\PF\\Google\\Chrome\\Application\\chrome.exe']);
  assert.deepEqual(await chromiumPath({...windows,exists:async file=>file.endsWith('chrome.exe')}),['C:\\PF86\\Google\\Chrome\\Application\\chrome.exe']);
  const linux = {platform:'linux',home:'/home/a',env:{PLAYWRIGHT_BROWSERS_PATH:'0'}};
  assert.deepEqual(await chromiumPath({...linux,electron:false,exists:async file=>['/usr/bin/google-chrome','/usr/bin/microsoft-edge','/usr/bin/chromium'].includes(file)}),
    ['/usr/bin/microsoft-edge','/usr/bin/google-chrome','/usr/bin/chromium']);
  const onlyApp = await chromiumPath({...linux,electron:true,exists:async()=>false});
  assert.equal(onlyApp.length,1);
  assert.equal(onlyApp[0].name,'SNC 앱 내장 브라우저');
  await assert.rejects(chromiumPath({...linux,electron:false,exists:async()=>false}),/Edge, Chrome/u);
});

test('this computer\'s Edge (else Chrome) settings are copied: languages, fonts, zoom, site defaults — never logins or history',async t=>{
  const {mkdtemp,mkdir,writeFile,rm} = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const home = await mkdtemp(path.join(os.tmpdir(),'snc-browser-home-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const edge = path.join(home,'.config','microsoft-edge');
  await mkdir(path.join(edge,'Profile 1'),{recursive:true});
  await writeFile(path.join(edge,'Local State'),JSON.stringify({profile:{last_used:'Profile 1'},intl:{app_locale:'ko'},os_crypt:{encrypted_key:'SECRET'}}));
  await writeFile(path.join(edge,'Profile 1','Preferences'),JSON.stringify({
    intl:{accept_languages:'ko-KR,ko,en-US'},webkit:{webprefs:{default_font_size:18,fonts:{standard:{Zyyy:'Malgun Gothic'}}}},
    partition:{default_zoom_level:{x:1.5}},profile:{default_content_setting_values:{popups:1},name:'회사 계정',password_manager_enabled:true},
    account_info:[{email:'someone@example.test'}],signin:{allowed:true},browser:{last_known_google_url:'x'}}));
  const options = {platform:'linux',home};
  const settings = await computerBrowserSettings('/usr/bin/microsoft-edge',options);
  assert.equal(settings.from,'edge');
  assert.equal(settings.locale,'ko');
  assert.equal(settings.languages,'ko-KR,ko,en-US');
  assert.deepEqual(settings.prefs,{intl:{accept_languages:'ko-KR,ko,en-US'},webkit:{webprefs:{default_font_size:18,fonts:{standard:{Zyyy:'Malgun Gothic'}}}},
    partition:{default_zoom_level:{x:1.5}},profile:{default_content_setting_values:{popups:1}}});
  assert.ok(!JSON.stringify(settings).match(/someone@|SECRET|회사 계정|password/u),'no account, key or password setting');
  // Playwright's Chromium (also named chrome) and the app's browser take Edge's settings; Chrome only its own.
  assert.equal((await computerBrowserSettings('/home/a/.cache/ms-playwright/chromium-1/chrome-linux/chrome',options)).from,'edge');
  assert.equal((await computerBrowserSettings({name:'SNC 앱 내장 브라우저'},options)).from,'edge');
  assert.equal(await computerBrowserSettings('/usr/bin/google-chrome',options),null,'Chrome has no profile here');
});

test('the work browser starts with those settings: its new profile holds them and --lang/--accept-lang are passed',async t=>{
  if (process.platform === 'win32') return t.skip('shell scripts');
  const {mkdtemp,writeFile,chmod,readFile,rm} = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const folder = await mkdtemp(path.join(os.tmpdir(),'snc-fake-edge-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const port = await cdpEndpoint(t,'Edge');
  const exe = path.join(folder,'microsoft-edge');
  await writeFile(exe,`#!/bin/sh\nfor a in "$@"; do case "$a" in --user-data-dir=*) d="\${a#--user-data-dir=}";; esac; done\nprintf '%s\\n' "$@" > "${folder}/args.txt"\ncp "$d/Default/Preferences" "${folder}/prefs.json"\nprintf '${port}\\n/devtools/browser/x\\n' > "$d/DevToolsActivePort"\nexec sleep 30\n`);
  await chmod(exe,0o755);
  const browser = createAgentBrowser({browserPath:async()=>[exe],browserSettings:async()=>({from:'edge',prefs:{intl:{accept_languages:'ko-KR,ko'}},locale:'ko',languages:'ko-KR,ko'})});
  t.after(()=>browser.close());
  await browser.request('start');
  const args = (await readFile(path.join(folder,'args.txt'),'utf8')).split('\n');
  assert.ok(args.includes('--lang=ko') && args.includes('--accept-lang=ko-KR,ko'));
  assert.deepEqual(JSON.parse(await readFile(path.join(folder,'prefs.json'),'utf8')),{intl:{accept_languages:'ko-KR,ko'}});
});
