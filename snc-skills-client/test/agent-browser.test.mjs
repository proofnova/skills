import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import test from 'node:test';
import {createAgentBrowser} from '../agent-browser.mjs';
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
