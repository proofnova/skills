import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import test from 'node:test';
import {chromiumPath,computerBrowserSettings,createAgentBrowser,mirrorBrowserProfile} from '../agent-browser.mjs';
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

// A stand-in Edge "User Data" folder: the last used profile with logins, storage, a cache and a lock file.
async function edgeData(root) {
  const {mkdir,writeFile} = await import('node:fs/promises');
  const path = await import('node:path');
  const profile = path.join(root,'Profile 1');
  for (const folder of ['Network','Cache/Cache_Data','Local Storage/leveldb','Extensions/abc/1.0']) await mkdir(path.join(profile,folder),{recursive:true});
  await writeFile(path.join(root,'Local State'),JSON.stringify({profile:{last_used:'Profile 1'},os_crypt:{encrypted_key:'KEY'}}));
  await writeFile(path.join(profile,'Preferences'),'{"intl":{"accept_languages":"ko-KR"}}');
  await writeFile(path.join(profile,'Network','Cookies'),'cookies-v1');
  await writeFile(path.join(profile,'Login Data'),'passwords');
  await writeFile(path.join(profile,'Local Storage','leveldb','000003.log'),'storage');
  await writeFile(path.join(profile,'Extensions','abc','1.0','manifest.json'),'{}');
  await writeFile(path.join(profile,'Cache','Cache_Data','data_0'),'big cache');
  await writeFile(path.join(profile,'LOCK'),'');
  return profile;
}

test('the user\'s Edge profile is copied the same — logins, passwords, storage, extensions — without caches or locks, and kept up to date', async t => {
  const {mkdtemp,readFile,writeFile,rm,chmod,access} = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const root = await mkdtemp(path.join(os.tmpdir(),'snc-edge-copy-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const source = path.join(root,'User Data'), target = path.join(root,'copy');
  const profile = await edgeData(source);
  const exists = file => access(file).then(()=>true,()=>false);
  const first = await mirrorBrowserProfile(source,target,'Profile 1');
  assert.equal(first.copied,6);
  for (const file of ['Local State','Profile 1/Network/Cookies','Profile 1/Login Data','Profile 1/Local Storage/leveldb/000003.log','Profile 1/Extensions/abc/1.0/manifest.json'])
    assert.ok(await exists(path.join(target,file)),file);
  assert.ok(!await exists(path.join(target,'Profile 1','Cache')),'no cache');
  assert.ok(!await exists(path.join(target,'Profile 1','LOCK')),'no lock file');
  // Only what changed is copied again; what is gone from Edge goes from the copy (no stale journal is left).
  const again = await mirrorBrowserProfile(source,target,'Profile 1');
  assert.deepEqual([again.copied,again.kept],[0,6]);
  await writeFile(path.join(profile,'Network','Cookies'),'cookies-v2-longer');
  await writeFile(path.join(target,'Profile 1','Network','Cookies-journal'),'stale');
  await rm(path.join(profile,'Login Data'));
  const updated = await mirrorBrowserProfile(source,target,'Profile 1');
  assert.equal(updated.copied,1);
  assert.equal(await readFile(path.join(target,'Profile 1','Network','Cookies'),'utf8'),'cookies-v2-longer');
  assert.ok(!await exists(path.join(target,'Profile 1','Network','Cookies-journal')));
  assert.ok(!await exists(path.join(target,'Profile 1','Login Data')));
  // A file the open browser keeps locked stays as copied last time, and is named.
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    await writeFile(path.join(profile,'Network','Cookies'),'cookies-v3-even-longer');
    await chmod(path.join(profile,'Network','Cookies'),0o000);
    t.after(()=>chmod(path.join(profile,'Network','Cookies'),0o600).catch(()=>{}));
    const locked = await mirrorBrowserProfile(source,target,'Profile 1');
    assert.deepEqual(locked.lockedImportant,['Profile 1/Network/Cookies']);
    assert.equal(await readFile(path.join(target,'Profile 1','Network','Cookies'),'utf8'),'cookies-v2-longer');
  }
});

test('Edge starts on that copy with the profile the user last used; a second one at once gets its own copy; closing keeps the copy', async t => {
  if (process.platform === 'win32') return t.skip('shell scripts');
  const {mkdtemp,writeFile,chmod,readFile,rm,access} = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const home = await mkdtemp(path.join(os.tmpdir(),'snc-edge-home-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  await edgeData(path.join(home,'.config','microsoft-edge'));
  const store = path.join(home,'store');
  const port = await cdpEndpoint(t,'Edge');
  const exe = path.join(home,'microsoft-edge');
  await writeFile(exe,`#!/bin/sh\nfor a in "$@"; do case "$a" in --user-data-dir=*) d="\${a#--user-data-dir=}";; esac; done\nprintf '%s\\n' "$@" >> "${home}/args.txt"\nprintf -- '--\\n' >> "${home}/args.txt"\nprintf '${port}\\n/devtools/browser/x\\n' > "$d/DevToolsActivePort"\nexec sleep 30\n`);
  await chmod(exe,0o755);
  const browser = createAgentBrowser({browserPath:async()=>[exe],profileStore:()=>store,profileSource:{platform:'linux',home}});
  t.after(()=>browser.close());
  await browser.request('start');
  await browser.request('start');
  const runs = (await readFile(path.join(home,'args.txt'),'utf8')).split('--\n').filter(Boolean).map(run=>run.split('\n'));
  const dirs = runs.map(args=>args.find(arg=>arg.startsWith('--user-data-dir=')).slice('--user-data-dir='.length));
  assert.equal(dirs[0],path.join(store,'edge'),'the kept copy');
  assert.notEqual(dirs[1],dirs[0],'a second browser at the same time: its own copy');
  for (const args of runs) assert.ok(args.includes('--profile-directory=Profile 1'));
  for (const dir of dirs) assert.equal(await readFile(path.join(dir,'Profile 1','Network','Cookies'),'utf8'),'cookies-v1');
  await browser.close();
  assert.ok(await access(path.join(store,'edge','Profile 1','Login Data')).then(()=>true,()=>false),'the kept copy stays');
  assert.ok(!await access(dirs[1]).then(()=>true,()=>false),'the temporary copy goes');
});
