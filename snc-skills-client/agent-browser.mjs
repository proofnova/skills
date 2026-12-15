import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {access,copyFile,mkdir,mkdtemp,readFile,readdir,rm,stat,utimes,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {pointerExpression} from './agent-browser-pointer.mjs';

// Where a browser's debugging port answers: a port of this PC (a number), or http://host:port of another PC's browser
// (공개 테스트: a viewer's browser that the tests run in).
const getAddress = where => typeof where === 'string' ? where : `http://127.0.0.1:${where}`;
const socketBase = where => getAddress(where).replace(/^http/u,'ws');
const targetId = /^[a-z0-9_-]{1,128}$/iu;
const maxFrame = 4 * 1024 * 1024;
const launchWait = 20_000;
const launched = {ok:null,failed:new Set()};
// Kept profile copies a work browser of this app has open now (a second one gets a temporary copy).
const mirrorsInUse = new Set();

function localPort(value) {
  const parsed = /^(?:http:\/\/(?:localhost|127\.0\.0\.1):)?([1-9]\d{0,4})\/?$/u.exec(String(value ?? '').trim());
  const port = Number(parsed?.[1]);
  if (!port || port > 65535) throw new Error('로컬 Chromium의 디버깅 포트 또는 http://127.0.0.1:포트 형식의 주소를 입력하세요.');
  return port;
}
// A debugging address to connect to: this PC's port, or — only when remote is allowed — another PC's http://IP:port
// (Chromium answers remote debugging only to an IP address or localhost in the Host header).
export function debuggingAddress(value, {remote = false} = {}) {
  const text = String(value ?? '').trim();
  try { return localPort(text); } catch (error) { if (!remote) throw error; }
  let url;
  try { url = new URL(text); } catch { throw new Error('다른 PC 브라우저의 원격 디버깅 주소를 http://IP:포트 형식으로 입력하세요.'); }
  const port = Number(url.port);
  if (url.protocol !== 'http:' || !port || url.username || url.password || url.search || url.hash || !['/',''].includes(url.pathname) ||
      !/^(?:\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:]+\])$/iu.test(url.hostname))
    throw new Error('다른 PC 브라우저의 원격 디버깅 주소를 http://IP:포트 형식으로 입력하세요. 예: http://192.168.0.20:9222');
  return `http://${url.hostname}:${port}`;
}

// The work browser is the one this computer uses: Microsoft Edge first, then Google Chrome; only without either,
// Playwright's Chromium, a system Chromium, and last the app's own (work-browser/).
export async function chromiumPath({platform = process.platform, env = process.env, home = os.homedir(),
  exists = file => access(file).then(()=>true,()=>false), electron = Boolean(process.versions.electron)} = {}) {
  const join = platform === 'win32' ? path.win32.join : path.posix.join;
  const roots = [env['ProgramFiles(x86)'],env.ProgramFiles,env.LOCALAPPDATA].filter(Boolean);
  const edge = platform === 'win32' ? roots.map(root=>join(root,'Microsoft/Edge/Application/msedge.exe'))
    : ['/usr/bin/microsoft-edge-stable','/usr/bin/microsoft-edge'];
  const chrome = platform === 'win32' ? roots.map(root=>join(root,'Google/Chrome/Application/chrome.exe'))
    : ['/usr/bin/google-chrome-stable','/usr/bin/google-chrome'];
  const chromium = platform === 'win32' ? [] : ['/usr/bin/chromium','/usr/bin/chromium-browser'];
  const playwright = [];
  const cache = env.PLAYWRIGHT_BROWSERS_PATH === '0' ? null : env.PLAYWRIGHT_BROWSERS_PATH ||
    (platform === 'win32' ? env.LOCALAPPDATA && join(env.LOCALAPPDATA,'ms-playwright') : join(home,'.cache','ms-playwright'));
  if (cache) {
    const stations = await readdir(cache,{withFileTypes:true}).catch(()=>[]);
    const installed = stations.filter(item=>item.isDirectory() && /^chromium-\d+$/u.test(item.name))
      .sort((a,b)=>b.name.localeCompare(a.name,undefined,{numeric:true})).slice(0,2);
    for (const item of installed) {
      const names = platform === 'win32' ? ['chrome-win64/chrome.exe','chrome-win/chrome.exe'] : ['chrome-linux64/chrome','chrome-linux/chrome'];
      playwright.push(...names.map(name=>join(cache,item.name,name)));
    }
  }
  // One of each kind, in this order: Edge, Chrome, then one Chromium.
  const found = [];
  for (const group of [edge,chrome,[...playwright,...chromium]]) {
    for (const file of group) if (await exists(file)) { found.push(file); break; }
  }
  const fallback = electron ? [electronBrowser] : [];
  if (found.length || fallback.length) return [...found,...fallback];
  throw new Error('Edge, Chrome 또는 Playwright Chromium을 찾지 못했습니다. 설치된 브라우저에서 열거나 에이전트의 로컬 CDP 주소로 연결하세요.');
}

// This computer's Edge or Chrome settings for the work browser: languages, fonts, default zoom and default site
// permissions from the profile the user last used. Never logins, cookies, passwords, history or extensions: the work
// browser starts in its own empty profile with these settings copied in.
const settingKeys = [['intl','accept_languages'],['intl','selected_languages'],['webkit','webprefs'],['partition','default_zoom_level'],
  ['profile','default_content_setting_values'],['profile','block_third_party_cookies'],['profile','cookie_controls_mode']];
export function browserDataFolders({platform = process.platform, env = process.env, home = os.homedir()} = {}) {
  const join = platform === 'win32' ? path.win32.join : path.posix.join;
  if (platform === 'win32') return env.LOCALAPPDATA ? {edge:join(env.LOCALAPPDATA,'Microsoft','Edge','User Data'),chrome:join(env.LOCALAPPDATA,'Google','Chrome','User Data')} : {};
  if (platform === 'darwin') return {edge:join(home,'Library','Application Support','Microsoft Edge'),chrome:join(home,'Library','Application Support','Google','Chrome')};
  return {edge:join(home,'.config','microsoft-edge'),chrome:join(home,'.config','google-chrome')};
}
async function readJson(file) {
  const text = await readFile(file,'utf8').catch(()=>null);
  if (!text || text.length > 16 * 1024 * 1024) return null;
  try { return JSON.parse(text); } catch { return null; }
}
export async function computerBrowserSettings(exe, options = {}) {
  const folders = browserDataFolders(options);
  // The browser's own settings; for a Chromium (Playwright's is also named chrome) or the app's browser, Edge's
  // (else Chrome's).
  const kind = profileKind(exe);
  const order = kind ? [kind] : ['edge','chrome'];
  for (const vendor of order) {
    const root = folders[vendor];
    if (!root) continue;
    const state = await readJson(path.join(root,'Local State'));
    const last = typeof state?.profile?.last_used === 'string' && /^[\w .-]{1,64}$/u.test(state.profile.last_used) ? state.profile.last_used : 'Default';
    const preferences = await readJson(path.join(root,last,'Preferences')) ?? await readJson(path.join(root,'Default','Preferences'));
    if (!state && !preferences) continue;
    const prefs = {};
    for (const [group,key] of settingKeys) {
      const value = preferences?.[group]?.[key];
      if (value !== undefined) (prefs[group] ??= {})[key] = value;
    }
    const locale = typeof state?.intl?.app_locale === 'string' && /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/u.test(state.intl.app_locale) ? state.intl.app_locale : null;
    const languages = typeof prefs.intl?.accept_languages === 'string' && /^[\w,-]{2,200}$/u.test(prefs.intl.accept_languages) ? prefs.intl.accept_languages : null;
    return {from:vendor,prefs,locale,languages};
  }
  return null;
}
// ── This computer's Edge (or Chrome) environment, the same: the work browser runs on a copy of the profile the user
// last used — logins (cookies), saved passwords, autofill, site storage, extensions and settings. The browser's own
// folder cannot be used: Edge/Chrome refuse remote control on it and it is locked while open. The copy is kept and
// brought up to date before each start (only files that changed; files gone from the browser go from the copy too, so
// no stale database journal is left). Caches, crash reports and lock files are not copied. A file the open browser
// keeps locked (on Windows often the cookies) stays as it was copied last time, and the start says so.
const notCopied = /^(?:Cache|Code Cache|GPUCache|DawnCache|DawnGraphiteCache|DawnWebGPUCache|GrShaderCache|GraphiteDawnCache|ShaderCache|CacheStorage|ScriptCache|Crashpad|Crash Reports|BrowserMetrics|BrowserMetrics-spare\.pma|component_crx_cache|extensions_crx_cache|optimization_guide_[\w-]*|OptimizationHints|Safe Browsing|segmentation_platform|LOCK|lockfile|SingletonLock|SingletonCookie|SingletonSocket|RunningChromeVersion|DevToolsActivePort|[^/]*\.tmp)$/u;
const important = /(?:^|\/)(?:Network\/)?(?:Cookies|Login Data|Web Data|Local State)$/u;
export function profileKind(exe) {
  const file = typeof exe === 'string' ? exe : '';
  const name = path.basename(file.replaceAll('\\','/')).toLowerCase();
  if (/msedge|microsoft-edge/u.test(name)) return 'edge';
  return /^(?:chrome\.exe|google-chrome(?:-stable)?)$/u.test(name) && !/ms-playwright/iu.test(file) ? 'chrome' : null;
}
export async function mirrorBrowserProfile(source, target, profile) {
  const report = {copied:0,kept:0,removed:0,locked:[]};
  const same = (a,b) => b && a.size === b.size && Math.abs(a.mtimeMs - b.mtimeMs) < 2;
  async function copyOne(from, to, relative) {
    const [stats,existing] = await Promise.all([stat(from),stat(to).catch(()=>null)]);
    if (same(stats,existing)) { report.kept++; return; }
    try {
      await mkdir(path.dirname(to),{recursive:true});
      await copyFile(from,to);
      await utimes(to,stats.atime,stats.mtime).catch(()=>{});
      report.copied++;
    } catch (error) {
      if (['EBUSY','EPERM','EACCES','ENOENT'].includes(error.code)) report.locked.push(relative); else throw error;
    }
  }
  async function walk(relative) {
    const from = path.join(source,relative), to = path.join(target,relative);
    const [entries,present] = await Promise.all([readdir(from,{withFileTypes:true}),readdir(to,{withFileTypes:true}).catch(()=>[])]);
    const names = new Set();
    for (const entry of entries) {
      if (notCopied.test(entry.name) || entry.isSymbolicLink()) continue;
      names.add(entry.name);
      const inside = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(inside);
      else if (entry.isFile()) await copyOne(path.join(from,entry.name),path.join(to,entry.name),inside);
    }
    // Gone from the browser: gone from the copy (what is not copied, like caches, stays).
    for (const entry of present) {
      if (names.has(entry.name) || notCopied.test(entry.name)) continue;
      await rm(path.join(to,entry.name),{recursive:true,force:true});
      report.removed++;
    }
  }
  await mkdir(target,{recursive:true});
  await copyOne(path.join(source,'Local State'),path.join(target,'Local State'),'Local State');
  await walk(profile);
  report.lockedImportant = report.locked.filter(item=>important.test(item));
  return report;
}

// Writes the settings into a new profile folder and gives the switches that go with them.
async function applyBrowserSettings(profile, settings) {
  if (!settings) return [];
  await mkdir(path.join(profile,'Default'),{recursive:true});
  await writeFile(path.join(profile,'Default','Preferences'),JSON.stringify(settings.prefs));
  if (settings.locale) await writeFile(path.join(profile,'Local State'),JSON.stringify({intl:{app_locale:settings.locale}}));
  return [...(settings.locale ? [`--lang=${settings.locale}`] : []),...(settings.languages ? [`--accept-lang=${settings.languages}`] : [])];
}
const electronBrowser = {name:'SNC 앱 내장 브라우저',exe:process.execPath,args:[fileURLToPath(new URL('./work-browser/',import.meta.url))]};
const browserName = exe => typeof exe === 'string' ? path.basename(exe) : exe.name;
const browserKey = exe => typeof exe === 'string' ? exe : exe.name;

async function tabsAt(port) {
  const response = await fetch(`${getAddress(port)}/json/list`,{redirect:'error',signal:AbortSignal.timeout(2600)});
  if (!response.ok) throw new Error('Chromium의 CDP 탭 목록을 읽을 수 없습니다.');
  const buffer = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 512 * 1024) throw new Error('브라우저 탭 목록이 너무 큽니다.');
    buffer.push(chunk);
  }
  const values = JSON.parse(Buffer.concat(buffer).toString('utf8'));
  if (!Array.isArray(values)) throw new Error('연결 주소가 Chromium CDP 탭 목록을 반환하지 않습니다.');
  return values.filter(tab=>tab?.type === 'page' && typeof tab.id === 'string' && targetId.test(tab.id) &&
    typeof tab.webSocketDebuggerUrl === 'string' && typeof tab.url === 'string' && /^(?:https?:\/\/|about:blank$)/u.test(tab.url))
    .map(tab=>{
      const url = new URL(tab.url);
      url.username = url.password = '';
      url.search = url.hash = '';
      return {id:tab.id,title:typeof tab.title === 'string' ? tab.title.slice(0,180) : '',url:url.href.slice(0,400)};
    });
}

// A new tab for one agent of a swarm, and closing it again (Chromium's /json endpoints; new needs PUT).
// Each agent gets a window of its own: a tab in the background is not drawn (its pictures come out blank), a window is.
async function openTab(port) {
  const version = await fetch(`${getAddress(port)}/json/version`,{redirect:'error',signal:AbortSignal.timeout(4000)}).then(response=>response.json()).catch(()=>null);
  const socketUrl = typeof version?.webSocketDebuggerUrl === 'string' ? new URL(version.webSocketDebuggerUrl) : null;
  if (socketUrl) {
    const id = await new Promise(resolve=>{
      const socket = new WebSocket(`${socketBase(port)}${socketUrl.pathname}`);
      const done = value=>{ clearTimeout(timer); try { socket.close(); } catch {} resolve(value); };
      const timer = setTimeout(()=>done(null),4000);
      socket.addEventListener('error',()=>done(null),{once:true});
      socket.addEventListener('open',()=>socket.send(JSON.stringify({id:1,method:'Target.createTarget',params:{url:'about:blank',newWindow:true}})),{once:true});
      socket.addEventListener('message',event=>{
        let reply;
        try { reply = JSON.parse(event.data); } catch { return; }
        if (reply.id === 1) done(reply.result?.targetId ?? null);
      });
    });
    if (typeof id === 'string' && targetId.test(id)) return id;
  }
  const response = await fetch(`${getAddress(port)}/json/new?about:blank`,{method:'PUT',redirect:'error',signal:AbortSignal.timeout(4000)}).catch(()=>null);
  const tab = response?.ok ? await response.json().catch(()=>null) : null;
  if (tab && typeof tab.id === 'string' && targetId.test(tab.id)) return tab.id;
  // The app's own browser (work-browser/, Electron) has neither: a page opens the window, and the app's browser
  // makes it another hidden page of its own, so the swarm stays inside the app there too.
  const before = await tabsAt(port);
  const opener = before.find(item=>item.url === 'about:blank') ?? before[0];
  if (opener) {
    await withPage(port,opener.id,send=>send('Runtime.evaluate',{expression:"void window.open('about:blank','_blank')",userGesture:true})).catch(()=>{});
    for (const started = Date.now(); Date.now()-started < 4000; await delay(100)) {
      const added = (await tabsAt(port).catch(()=>[])).find(item=>!before.some(old=>old.id === item.id));
      if (added) return added.id;
    }
  }
  throw new Error('작업 브라우저에 새 탭을 열지 못했습니다.');
}
async function closeTab(port,tab) {
  if (typeof tab !== 'string' || !targetId.test(tab)) return;
  const response = await fetch(`${getAddress(port)}/json/close/${tab}`,{redirect:'error',signal:AbortSignal.timeout(4000)}).catch(()=>null);
  // The app's own browser closes a page that asks to close itself.
  if (!response?.ok) await withPage(port,tab,send=>send('Runtime.evaluate',{expression:'window.close()'})).catch(()=>{});
}

// A small picture of one tab (an agent's own tab in a swarm), whichever tab the preview follows.
async function captureThumb(port,tab) {
  return withPage(port,tab,async send=>{
    const {cssVisualViewport:view} = await send('Page.getLayoutMetrics');
    const scale = view?.clientWidth > 0 ? Math.min(1,480/view.clientWidth) : 0.4;
    const clip = view?.clientWidth > 0 ? {x:view.pageX,y:view.pageY,width:view.clientWidth,height:view.clientHeight,scale} : undefined;
    const {data} = await send('Page.captureScreenshot',{format:'jpeg',quality:55,fromSurface:true,captureBeyondViewport:false,clip});
    if (typeof data !== 'string' || data.length > maxFrame || !/^[a-z0-9+/]+={0,2}$/iu.test(data)) throw new Error('탭 화면을 캡처할 수 없습니다.');
    // Where the agent's cursor is on this tab, so the app can draw it over the picture at a size that can be seen.
    let cursor = null;
    for (const [key,point] of cursorAt) if (key.startsWith(tab+'\n')) cursor = point;
    return {thumb:data,width:view?.clientWidth ?? null,height:view?.clientHeight ?? null,cursor};
  });
}

// The agent's labeled cursor (name, color) where it acts, so the user can tell agents apart on the page. It is
// drawn again where it last was after each action, since a page the action opened starts without it.
const cursorAt = new Map();
function agentCursor(agent,point,pressed,tab) {
  if (!agent || typeof agent !== 'object' || typeof agent.name !== 'string' || !point) return null;
  const key = tab+'\n'+agent.name;
  cursorAt.delete(key);
  cursorAt.set(key,point);
  if (cursorAt.size > 64) cursorAt.delete(cursorAt.keys().next().value);
  return pointerExpression({id:'snc-'+agent.name,name:agent.name,color:agent.color,x:point.x,y:point.y,pressed});
}
const lastCursor = (agent,tab) => typeof agent?.name === 'string' ? cursorAt.get(tab+'\n'+agent.name) ?? {x:24,y:24} : null;

async function withPage(port, tab, use) {
  const socket = new WebSocket(`${socketBase(port)}/devtools/page/${tab}`);
  const pending = new Map();
  let number = 0;
  let stopped;
  const failure = new Promise((_,reject)=>{ stopped = reject; });
  const unavailable = () => stopped(new Error('브라우저 탭 연결을 확인하세요.'));
  socket.addEventListener('error',unavailable,{once:true});
  socket.addEventListener('close',unavailable,{once:true});
  socket.addEventListener('message',event=>{
    if (typeof event.data !== 'string' || event.data.length > maxFrame*2) { unavailable(); return; }
    let reply;
    try { reply = JSON.parse(event.data); } catch { return; }
    const command = pending.get(reply.id);
    if (!command) return;
    pending.delete(reply.id);
    if (reply.error) command.reject(new Error('브라우저가 요청을 처리하지 못했습니다.'));
    else command.resolve(reply.result);
  });
  // Four seconds to connect to the tab; after that each command has its own limit, so a longer piece of work (a
  // page read that waits for its controls) is not cut off as a lost connection.
  const timer = setTimeout(unavailable,4000);
  const timers = new Set();
  try {
    const opened = new Promise(resolve=>socket.addEventListener('open',()=>{ clearTimeout(timer); resolve(); },{once:true}));
    return await Promise.race([failure,opened.then(()=>use((method,params)=>new Promise((resolve,reject)=>{
      const id = ++number;
      const limit = setTimeout(()=>{ pending.delete(id); timers.delete(limit); reject(new Error('브라우저가 응답하지 않습니다. 페이지를 확인하세요.')); },20000);
      timers.add(limit);
      pending.set(id,{resolve:value=>{ clearTimeout(limit); timers.delete(limit); resolve(value); },
        reject:error=>{ clearTimeout(limit); timers.delete(limit); reject(error); }});
      socket.send(JSON.stringify({id,method,params}));
    })))]);
  } finally {
    clearTimeout(timer);
    for (const limit of timers) clearTimeout(limit);
    for (const command of pending.values()) command.reject(new Error('브라우저 탭 연결이 종료되었습니다.'));
    socket.close();
  }
}

async function captureFrame(port,tab) {
  return withPage(port,tab,async send=>{
    const {cssVisualViewport:view} = await send('Page.getLayoutMetrics');
    const size = view?.clientWidth > 0 && view?.clientHeight > 0
      ? {tab,width:view.clientWidth,height:view.clientHeight} : null;
    const scale = size ? Math.min(1,1440/size.width,960/size.height) : 1;
    const clip = scale < 1 ? {x:view.pageX,y:view.pageY,width:size.width,height:size.height,scale} : undefined;
    const {data:frame} = await send('Page.captureScreenshot',{format:'jpeg',quality:70,fromSurface:true,captureBeyondViewport:false,clip});
    if (typeof frame !== 'string' || frame.length > maxFrame || !/^[a-z0-9+/]+={0,2}$/iu.test(frame))
      throw new Error('미리 보기용 화면을 캡처할 수 없습니다.');
    return {frame,size};
  });
}

const invalidInput = () => new Error('브라우저 입력을 확인하세요.');
const isInteger = (value,min,max) => Number.isInteger(value) && value >= min && value <= max;
const isFraction = value => Number.isFinite(value) && value >= 0 && value <= 1;

function pageInput(event, view) {
  if (!event || !isInteger(event.modifiers,0,15)) throw invalidInput();
  const {kind,modifiers} = event;
  if (kind === 'text') {
    if (typeof event.text !== 'string' || event.text.length > 16384 || !event.text) throw invalidInput();
    return ['Input.insertText',{text:event.text}];
  }
  if (kind === 'keyDown' || kind === 'keyUp') {
    const {key,code,keyCode,repeat,text} = event;
    if (typeof key !== 'string' || key.length > 48 || typeof code !== 'string' || code.length > 48 ||
        !isInteger(keyCode,0,255) || typeof repeat !== 'boolean' || typeof text !== 'string' || text.length > 2 ||
        (text && (kind !== 'keyDown' || key !== text || modifiers & 7))) throw invalidInput();
    return ['Input.dispatchKeyEvent',{type:kind === 'keyDown' && !text ? 'rawKeyDown' : kind,
      key,code,modifiers,windowsVirtualKeyCode:keyCode,autoRepeat:repeat,text:text || undefined}];
  }
  if (!view || !isFraction(event.x) || !isFraction(event.y) || !isInteger(event.buttons,0,7)) throw invalidInput();
  const point = {x:Math.min(view.width-1,event.x*view.width),y:Math.min(view.height-1,event.y*view.height),
    buttons:event.buttons,modifiers};
  if (kind === 'mouseWheel') {
    if (![event.deltaX,event.deltaY].every(value=>Number.isFinite(value) && Math.abs(value)<=5000)) throw invalidInput();
    return ['Input.dispatchMouseEvent',{type:kind,...point,deltaX:event.deltaX,deltaY:event.deltaY}];
  }
  if (kind === 'mouseMoved') return ['Input.dispatchMouseEvent',{type:kind,...point}];
  if (!['mousePressed','mouseReleased'].includes(kind) || !['left','middle','right'].includes(event.button) ||
      !isInteger(event.clickCount,1,3)) throw invalidInput();
  return ['Input.dispatchMouseEvent',{type:kind,...point,button:event.button,clickCount:event.clickCount}];
}

function browserUrl(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) throw new Error('웹 주소를 확인하세요.');
  let url;
  try { url = new URL(value); } catch {}
  if (!url || !['http:','https:'].includes(url.protocol) || url.username || url.password)
    throw new Error('계정 정보가 없는 HTTP 또는 HTTPS 주소를 입력하세요.');
  return url.href;
}

// The page as a browser agent sees it: address, title, visible text and numbered controls. Each control gets
// a data-snc-agent number that the act control uses to find it again.
const inspectScript = `(() => {
  const shown = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  document.querySelectorAll('[data-snc-agent]').forEach(el => el.removeAttribute('data-snc-agent'));
  const selector = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=link],[role=tab],' +
    '[role=checkbox],[role=menuitem],[role=option],[role=textbox],[role=searchbox],[contenteditable=""],[contenteditable=true]';
  // What is on screen comes first, then what is below it (reachable by scrolling), then the rest, so a long
  // header or menu does not crowd out the content (search results, forms) the task is about.
  const where = el => { const r = el.getBoundingClientRect(); return r.bottom <= 0 ? 'above' : r.top >= innerHeight ? 'below' : 'view'; };
  const label = el => String(el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || el.title || el.alt || el.name || '')
    .replace(/\\s+/g, ' ').trim();
  const found = [...document.querySelectorAll(selector)].filter(shown)
    .filter(el => label(el) || ['input','textarea','select'].includes(el.tagName.toLowerCase()))
    .filter(el => !/^javascript:/i.test(el.getAttribute('href') || '') || label(el));
  // Fields to fill in always come first wherever they are; a page rarely has many.
  const field = el => ['input','textarea','select'].includes(el.tagName.toLowerCase()) || el.isContentEditable ||
    ['textbox','searchbox','combobox'].includes(el.getAttribute('role'));
  const rank = {view: 1, below: 2, above: 3};
  const ordered = found.map((el, order) => ({el, order, place: where(el), group: field(el) ? 0 : rank[where(el)]}))
    .sort((a, b) => a.group - b.group || a.order - b.order).slice(0, 120);
  const elements = ordered.map(({el, place}, index) => {
    el.setAttribute('data-snc-agent', String(index + 1));
    const tag = el.tagName.toLowerCase();
    return {id: index + 1, tag, type: el.getAttribute('type') || el.getAttribute('role') || '', name: label(el).slice(0, 80),
      ...(place !== 'view' ? {where: place} : {}), ...(el.href && !/^javascript:/i.test(el.href) ? {href: String(el.href).slice(0, 160)} : {}),
      ...(['input','textarea','select'].includes(tag) && el.value ? {value: String(el.value).slice(0, 60)} : {})};
  });
  // The page text, main content first when the page marks it.
  const main = document.querySelector('main, [role=main], #main_pack, #content, #contents, article');
  const body = document.body ? document.body.innerText : '';
  const text = ((main && main.innerText.length > 200 ? main.innerText + '\\n\\n' : '') + body).replace(/\\n{3,}/g, '\\n\\n').slice(0, 4000);
  return {url: location.href, title: document.title, text, elements, scroll: {y: Math.round(scrollY), height: document.documentElement.scrollHeight, view: innerHeight}};
})()`;
const keyCodes = {Enter:13,Tab:9,Escape:27,Backspace:8,ArrowDown:40,ArrowUp:38,ArrowLeft:37,ArrowRight:39,PageDown:34,PageUp:33,Space:32};

async function evaluate(send,expression) {
  const reply = await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if (reply.exceptionDetails) throw new Error('페이지에서 동작을 실행하지 못했습니다.');
  return reply.result?.value;
}

// Waits for the page an action led to (or the same page) to finish loading, at most about four seconds.
async function settle(send) {
  for (let attempt = 0; attempt < 16; attempt++) {
    await delay(attempt ? 250 : 400);
    const ready = await evaluate(send,'document.readyState').catch(()=>'loading');
    if (ready === 'complete' && attempt >= 2) return;
  }
}

// 공개 테스트 (a browser connected with presentation): actions go at a pace a person can follow — the cursor (drawn on
// the page, e2e-modules/snc-cursor.js) glides to what is clicked, text is typed key by key, and each action pauses
// a moment after.
const cursorScript = readFileSync(new URL('./e2e-modules/snc-cursor.js',import.meta.url),'utf8');
const human = {steps:16,stepMs:22,before:180,press:90,after:700,key:75,load:900};
const pointerAt = new Map();
async function glide(send,tab,to) {
  const from = pointerAt.get(tab) ?? {x:40,y:40};
  for (let step = 1; step <= human.steps; step++) {
    const t = step / human.steps, eased = t < .5 ? 2*t*t : 1 - (-2*t + 2) ** 2 / 2;
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:from.x + (to.x - from.x) * eased,y:from.y + (to.y - from.y) * eased});
    await delay(human.stepMs);
  }
  pointerAt.set(tab,to);
  if (pointerAt.size > 64) pointerAt.delete(pointerAt.keys().next().value);
}
async function humanClick(send,tab,point) {
  await glide(send,tab,point);
  await delay(human.before);
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',clickCount:1});
  await delay(human.press);
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',clickCount:1});
}

async function agentAction(port,tab,input) {
  const pace = input.pace === true;
  const target = () => {
    if (!isInteger(input.id,1,500)) throw new Error('동작할 요소 번호를 확인하세요.');
    return `document.querySelector('[data-snc-agent="${input.id}"]')`;
  };
  return withPage(port,tab,async send=>{
    if (pace) await evaluate(send,cursorScript).catch(()=>{});
    if (input.kind === 'navigate') {
      const result = await send('Page.navigate',{url:browserUrl(input.url)});
      if (result.errorText) throw new Error('웹 주소를 열 수 없습니다.');
    } else if (input.kind === 'click') {
      const point = await evaluate(send,`(() => { const el = ${target()}; if (!el) return null; el.scrollIntoView({block:'center',inline:'center'});
        const r = el.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; })()`);
      if (!point) throw new Error('요소를 찾지 못했습니다. 페이지가 바뀌었을 수 있습니다.');
      if (pace) await humanClick(send,tab,point);
      else {
        const cursor = agentCursor(input.agent,point,true,tab);
        if (cursor) await evaluate(send,cursor).catch(()=>{});
        for (const type of ['mouseMoved','mousePressed','mouseReleased'])
          await send('Input.dispatchMouseEvent',{type,x:point.x,y:point.y,button:'left',clickCount:1});
      }
    } else if (input.kind === 'type') {
      if (typeof input.text !== 'string' || input.text.length > 2000) throw new Error('입력할 내용을 확인하세요.');
      const found = await evaluate(send,`(() => { const el = ${target()}; if (!el) return false; el.scrollIntoView({block:'center'}); el.focus();
        if ('value' in el) { el.value = ''; el.dispatchEvent(new Event('input', {bubbles: true})); }
        else if (el.isContentEditable) el.textContent = ''; const r = el.getBoundingClientRect();
        return {x: r.left + Math.min(24, r.width / 2), y: r.top + r.height / 2}; })()`);
      if (!found) throw new Error('입력할 요소를 찾지 못했습니다. 페이지가 바뀌었을 수 있습니다.');
      if (pace) {
        // The field is clicked, then the text typed key by key.
        await humanClick(send,tab,found);
        for (const character of input.text) { await send('Input.insertText',{text:character}); await delay(human.key); }
      } else {
        const cursor = agentCursor(input.agent,found,false,tab);
        if (cursor) await evaluate(send,cursor).catch(()=>{});
        await send('Input.insertText',{text:input.text});
      }
      if (input.submit) for (const type of ['keyDown','keyUp'])
        await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(type==='keyDown'?{text:'\r'}:{})});
    } else if (input.kind === 'press') {
      const code = keyCodes[input.key];
      if (!code) throw new Error('누를 키를 확인하세요.');
      for (const type of ['keyDown','keyUp'])
        await send('Input.dispatchKeyEvent',{type,key:input.key === 'Space' ? ' ' : input.key,code:input.key,windowsVirtualKeyCode:code,
          ...(type==='keyDown'&&input.key==='Enter'?{text:'\r'}:{})});
    } else if (input.kind === 'scroll') {
      await evaluate(send,`window.scrollBy({top: ${input.direction === 'up' ? -1 : 1} * Math.round(innerHeight * 0.8)${pace ? ", behavior: 'smooth'" : ''}})`);
    } else if (input.kind === 'back') {
      const {currentIndex,entries} = await send('Page.getNavigationHistory');
      const entry = entries[currentIndex-1];
      if (entry) await send('Page.navigateToHistoryEntry',{entryId:entry.id});
    } else if (input.kind !== 'wait') throw new Error('지원하지 않는 브라우저 동작입니다.');
    await settle(send);
    if (pace) {
      // A page the action opened gets the cursor too, where it was; then a moment for the viewer.
      await evaluate(send,cursorScript).catch(()=>{});
      const at = pointerAt.get(tab);
      if (at) await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:at.x,y:at.y}).catch(()=>{});
      await delay(input.kind === 'navigate' ? human.load : human.after);
      return {accepted:true};
    }
    const point = lastCursor(input.agent,tab);
    if (point) await evaluate(send,agentCursor(input.agent,point,false,tab)).catch(()=>{});
    return {accepted:true};
  });
}

async function controlPage(port,tab,action,input,view) {
  // A page just opened (often in a new tab) may still be loading; wait for its controls before reading it.
  if (action === 'inspect') return withPage(port,tab,async send=>{
    let page;
    for (let attempt = 0; attempt < 8; attempt++) {
      page = await evaluate(send,inspectScript);
      const ready = await evaluate(send,'document.readyState').catch(()=>'complete');
      if (page?.elements?.length && ready === 'complete') return page;
      await delay(500);
    }
    return page;
  });
  if (action === 'act') return agentAction(port,tab,input);
  if (action === 'input') {
    if (!Array.isArray(input.events) || !isInteger(input.events.length,1,16)) throw invalidInput();
    const commands = input.events.map(event=>pageInput(event,view));
    return withPage(port,tab,async send=>{
      for (const [method,params] of commands) await send(method,params);
    });
  }
  if (action === 'navigate') {
    const url = browserUrl(input.url);
    await withPage(port,tab,async send=>{
      const result = await send('Page.navigate',{url});
      if (result.errorText) throw new Error('웹 주소를 열 수 없습니다.');
    });
    return;
  }
  await withPage(port,tab,async send=>{
    if (action === 'reload') { await send('Page.reload'); return; }
    const {currentIndex,entries} = await send('Page.getNavigationHistory');
    const entry = entries[currentIndex+(action === 'back' ? -1 : 1)];
    if (entry) await send('Page.navigateToHistoryEntry',{entryId:entry.id});
  });
}

function createBrowserConnection(browserPath, browserSettings = computerBrowserSettings, {profileStore = null, profileSource = {}} = {}) {
  let browser;
  let managed;
  let queue = Promise.resolve();
  let framePending = false;
  let closing = false;

  async function userProfile(exe) {
    const store = typeof profileStore === 'function' ? profileStore() : profileStore;
    const kind = typeof exe === 'string' && store && process.env.SNC_WORK_BROWSER_COPY !== '0' ? profileKind(exe) : null;
    const source = kind ? browserDataFolders(profileSource)[kind] : null;
    if (!source) return null;
    const label = kind === 'edge' ? 'Edge' : 'Chrome';
    try {
      const state = await readJson(path.join(source,'Local State'));
      const name = typeof state?.profile?.last_used === 'string' && /^[\w .-]{1,64}$/u.test(state.profile.last_used) ? state.profile.last_used : 'Default';
      if (!await stat(path.join(source,name)).then(item=>item.isDirectory(),()=>false)) return null;
      const kept = path.join(store,kind);
      const busy = mirrorsInUse.has(kept);
      const profile = busy ? await mkdtemp(path.join(os.tmpdir(),'snc-web-agent-')) : kept;
      if (!busy) mirrorsInUse.add(kept);
      let report;
      try { report = await mirrorBrowserProfile(source,profile,name); }
      catch (error) {
        if (busy) await rm(profile,{recursive:true,force:true}).catch(()=>{}); else mirrorsInUse.delete(kept);
        throw error;
      }
      const notice = report.lockedImportant.length
        ? `${label}가 켜져 있어 ${report.lockedImportant.join(', ')}을(를) 새로 복사하지 못했습니다(지난번 사본 사용). 최신 로그인 상태가 필요하면 ${label}를 닫고 다시 여세요.` : null;
      return {profile,name,temporary:busy,notice};
    } catch (error) {
      return {failed:error,profile:null,notice:`${label} 환경을 복사하지 못해 새 프로필로 엽니다: ${error.message}`};
    }
  }

  async function stop() {
    browser = null;
    const previous = managed;
    managed = null;
    if (!previous) return;
    if (previous.child.exitCode === null) previous.child.kill();
    await Promise.race([previous.closed,delay(1200)]);
    // The kept copy of the user's profile stays for the next start; a temporary profile goes.
    if (previous.temporary) await rm(previous.profile,{recursive:true,force:true,maxRetries:2,retryDelay:100}).catch(()=>{});
    else mirrorsInUse.delete(previous.profile);
  }

  // Starts one browser and waits for its debugging port: a first start on a slow PC (antivirus, a new profile)
  // can take well over ten seconds. Returns null on success, otherwise why it did not start.
  async function launch(exe) {
    // Edge or Chrome: the same environment as on this computer (a kept copy of the user's profile; a second one open
    // at the same time gets its own copy). Otherwise, or with SNC_WORK_BROWSER_COPY=0: a new profile with the
    // computer's settings only.
    const attempt = await userProfile(exe);
    const copied = attempt?.profile ? attempt : null;
    const profile = copied?.profile ?? await mkdtemp(path.join(os.tmpdir(),'snc-web-agent-'));
    const temporary = !copied || copied.temporary;
    await rm(path.join(profile,'DevToolsActivePort'),{force:true}).catch(()=>{});
    const debugging = [`--user-data-dir=${profile}`,...(copied ? [`--profile-directory=${copied.name}`] : []),'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'];
    let child;
    if (typeof exe === 'string') {
      const launcherFlags = /(?:^|[\\/])msedge\.exe$/iu.test(exe) ? ['--edge-skip-compat-layer-relaunch'] : [];
      // Without the copy: this computer's Edge/Chrome settings (languages, fonts, zoom, site permission defaults).
      const settings = copied ? [] : await applyBrowserSettings(profile,await browserSettings(exe).catch(()=>null)).catch(()=>[]);
      child = spawn(exe,[...debugging,'--headless=new','--window-size=1280,800','--no-first-run','--no-default-browser-check','--disable-sync',
        '--disable-background-networking',...settings,...launcherFlags,'about:blank'],{stdio:'ignore',windowsHide:true});
    } else {
      const env = {...process.env};
      delete env.ELECTRON_RUN_AS_NODE;
      child = spawn(exe.exe,[...exe.args,...debugging],{stdio:'ignore',windowsHide:true,env});
    }
    let exited = false;
    const closed = new Promise(resolve=>{
      const exit = ()=>{exited = true; resolve();};
      child.once('close',exit);
      child.once('error',exit);
    });
    managed = {child,profile,closed,temporary};
    let reason = `${Math.round(launchWait/1000)}초 안에 디버깅 포트를 열지 않음(회사 정책으로 원격 디버깅이 막혔을 수 있음)`;
    try {
      for (const started = Date.now(); Date.now()-started < launchWait;) {
        if (closing) break;
        if (exited || child.exitCode !== null) { reason = '시작 직후 종료됨'; break; }
        const address = await readFile(path.join(profile,'DevToolsActivePort'),'utf8').catch(()=> '');
        if (/^\d+\r?\n/u.test(address)) {
          const port = localPort(address.split(/\r?\n/u)[0]);
          await tabsAt(port);
          if (closing) break;
          browser = {port,managed:true,notice:attempt?.notice ?? null};
          return null;
        }
        await delay(125);
      }
    } catch (error) {
      // The port opened but its tab list could not be read: usually a proxy in the way of 127.0.0.1.
      reason = `디버깅 포트에 연결하지 못함(${error.cause?.code ?? error.message})`;
    }
    await stop();
    return reason;
  }

  async function start() {
    const resolved = await browserPath();
    const failures = [];
    // The browser that started last time goes first and one that failed goes last, so a browser blocked on this
    // PC costs its wait only once per app run.
    const rank = exe => launched.ok === browserKey(exe) ? 0 : launched.failed.has(browserKey(exe)) ? 2 : 1;
    const order = (Array.isArray(resolved) ? resolved : [resolved]).slice(0,4).map((exe,index)=>({exe,index}))
      .sort((a,b)=>rank(a.exe)-rank(b.exe) || a.index-b.index).map(item=>item.exe);
    for (const exe of order) {
      if (closing) return;
      const reason = await launch(exe);
      if (!reason) { launched.ok = browserKey(exe); launched.failed.delete(launched.ok); return; }
      launched.failed.add(browserKey(exe));
      failures.push(`${browserName(exe)}: ${reason}`);
    }
    throw new Error(`로컬 브라우저를 시작하지 못했습니다. ${failures.join(' · ')}`);
  }

  async function list() {
    if (!browser) return {connected:false,tabs:[]};
    const now = Date.now();
    if (!browser.tabs || now-browser.listed > 450) {
      const entries = await tabsAt(browser.port);
      const current = entries.find(tab=>tab.id === browser.follow);
      const opened = browser.tabs && entries.find(tab=>tab.url !== 'about:blank' && !browser.tabs.some(old=>old.id === tab.id && old.url !== 'about:blank'));
      browser.follow = (opened ?? (current?.url !== 'about:blank' ? current : null) ??
        entries.find(tab=>tab.url !== 'about:blank') ?? entries[0])?.id;
      browser.tabs = entries;
      browser.listed = now;
    }
    return {connected:true,managed:browser.managed,endpoint:getAddress(browser.port),tabs:browser.tabs,...(browser.notice ? {notice:browser.notice} : {}),
      ...(browser.presentation ? {presentation:true} : {})};
  }

  async function dispatch(action,input) {
    if (action === 'start') await start();
    if (action === 'connect') {
      const {port} = input;
      const tabs = await tabsAt(port).catch(()=>{throw new Error(typeof port === 'string'
        ? '다른 PC 브라우저의 원격 디버깅에 연결하지 못했습니다. 그 PC에서 브라우저와 포트가 열려 있는지 확인하세요.'
        : '로컬 Chromium CDP에 연결하지 못했습니다. 브라우저와 포트를 확인하세요.');});
      // 공개 테스트: everything done in this browser goes at a pace a person can follow, with the cursor shown.
      browser = {port,managed:false,presentation:input.presentation === true,tabs,listed:Date.now(),follow:(tabs.find(tab=>tab.url !== 'about:blank') ?? tabs[0])?.id};
    }
    if (action === 'open-tab') {
      if (!browser) throw new Error('작업 브라우저가 열려 있지 않습니다.');
      const tab = await openTab(browser.port);
      browser.listed = 0;
      return {tab};
    }
    if (action === 'close-tab') {
      if (browser) { await closeTab(browser.port,input.tab); browser.listed = 0; }
      return {closed:true};
    }
    const snapshot = await list();
    if (['start','connect'].includes(action)) return snapshot;
    if (action === 'thumb') {
      if (!snapshot.tabs.some(item=>item.id === input.tab)) return {removed:true};
      return captureThumb(browser.port,input.tab);
    }
    if (action !== 'frame') {
      // A browser agent works on the tab the preview follows unless it names one.
      const agent = ['inspect','act'].includes(action) && !input.tab;
      const tab = agent ? snapshot.tabs.find(item=>item.id === browser.follow) ?? snapshot.tabs[0] : snapshot.tabs.find(item=>item.id === input.tab);
      if (!tab || (action === 'input' && browser.view?.tab !== tab.id))
        throw new Error('화면이 바뀌었습니다. 브라우저 화면을 확인한 뒤 다시 조작하세요.');
      const outcome = await controlPage(browser.port,tab.id,action,browser.presentation ? {...input,pace:true} : input,browser.view);
      if (action !== 'input') browser.listed = 0;
      return action === 'inspect' ? outcome : {accepted:true};
    }
    const tab = snapshot.tabs.find(item=>item.id === browser.follow) ?? snapshot.tabs[0];
    if (!tab) return snapshot;
    try {
      const {frame,size} = await captureFrame(browser.port,tab.id);
      browser.view = size;
      return {...snapshot,tab:tab.id,frame,interactive:Boolean(size)};
    } catch {
      browser.view = null;
      return {...snapshot,tab:tab.id,waiting:true};
    }
  }

  return {
    request(action,input) {
      // Agents of a swarm each work in their own tab: their page reads, actions and pictures run side by side.
      if (['inspect','act','thumb'].includes(action) && typeof input?.tab === 'string')
        return closing ? Promise.resolve({connected:false,tabs:[]}) : dispatch(action,input);
      if (action === 'frame' && framePending) return Promise.resolve({busy:true});
      const result = queue.then(()=>closing ? {connected:false,tabs:[]} : dispatch(action,input));
      queue = result.catch(()=>{});
      if (action === 'frame') {
        framePending = true;
        queue = queue.finally(()=>{framePending=false;});
      }
      return result;
    },
    close() { closing = true; queue = queue.then(stop); return queue; },
  };
}

// publishEndpoint receives the CDP address of the most recently opened work browser (null when none),
// so Playwright E2E runs find it without SNC_BROWSER_CDP.
export function createAgentBrowser({account = ()=>'local', browserPath = chromiumPath, browserSettings = computerBrowserSettings, profileStore = null, profileSource = {}, publishEndpoint = ()=>{}} = {}) {
  const entries = new Map();
  let identity;
  let generation = 0;
  let number = 0;
  let mutations = Promise.resolve();
  let retirement = Promise.resolve();

  let published;
  function publish() {
    const endpoint = [...entries.values()].filter(entry=>entry.state).at(-1)?.state.endpoint ?? null;
    if (endpoint === published) return;
    published = endpoint;
    Promise.resolve().then(()=>publishEndpoint(endpoint)).catch(()=>{});
  }

  function close() {
    const old = [...entries.values()];
    const pending = mutations;
    entries.clear();
    generation++;
    number = 0;
    identity = undefined;
    mutations = Promise.resolve();
    publish();
    retirement = Promise.allSettled([retirement,pending,...old.map(entry=>entry.connection.close())]).then(()=>{});
    return retirement;
  }

  const overview = () => ({browsers:[...entries.values()].filter(entry=>entry.state).map(entry=>entry.state)});

  return {
    async request(action,input = {}) {
      const controls = ['input','navigate','back','forward','reload','inspect','act','thumb','open-tab','close-tab'];
      if (!['status','start','connect','disconnect','frame',...controls].includes(action) || !input || typeof input !== 'object')
        throw new Error('브라우저 요청을 확인하세요.');
      const owner = account();
      if (!owner) throw new Error('앱에 다시 연결하세요.');
      if (identity !== owner) { void close(); identity = owner; }
      const marker = generation;
      const check = ()=>{
        if (marker !== generation || owner !== account()) throw new Error('앱에 다시 연결하세요.');
      };
      if (action === 'status') return overview();
      if (action === 'frame' || controls.includes(action)) {
        const entry = entries.get(input.browserId);
        if (!entry?.state) return {removed:true};
        const result = await entry.connection.request(action,input);
        check();
        if (entries.get(entry.id) !== entry) return {removed:true};
        if (action !== 'frame' || result.busy) return result;
        const {frame,tab,waiting,interactive,...state} = result;
        entry.state = {id:entry.id,number:entry.number,...state};
        return {...entry.state,frame,tab,waiting,interactive};
      }
      const result = mutations.then(async()=>{
        check();
        if (action === 'disconnect') {
          const entry = entries.get(input.browserId);
          if (entry) { entries.delete(entry.id); await entry.connection.close(); }
          check();
          publish();
          return overview();
        }
        const port = action === 'connect' ? debuggingAddress(input.endpoint,{remote:input.remote === true}) : null;
        const existing = port && [...entries.values()].find(entry=>entry.state?.endpoint === getAddress(port));
        if (existing) return {...overview(),selected:existing.id};
        const id = randomUUID();
        const entry = {id,number:++number,connection:createBrowserConnection(browserPath,browserSettings,{profileStore,profileSource})};
        entries.set(id,entry);
        try {
          const snapshot = await entry.connection.request(action,{port,presentation:input.presentation === true});
          check();
          entry.state = {id,number:entry.number,...snapshot};
          publish();
          return {...overview(),selected:id};
        } catch (error) {
          entries.delete(id);
          await entry.connection.close();
          throw error;
        }
      });
      mutations = result.catch(()=>{});
      return result;
    },
    close,
  };
}
