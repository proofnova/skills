import {app,BrowserWindow,clipboard,dialog,Menu,net,protocol,safeStorage,session,shell} from 'electron';
import {codexPin,codexSetup,prepareCodex} from './codex-install.mjs';
import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as tls from 'node:tls';
import {clientRoot,createLocalSearch,knowledgeRoot,localBank,localDocument} from './local-search.mjs';
import {createFileChanges} from './file-changes.mjs';
import {createAgentBrowser} from './agent-browser.mjs';
import {customTitleBar,defaultTitleBar,titleBarCss,titleBarHeight,titleBarScript,validTitleBar} from './title-bar.mjs';
import {directLoopback,writeEndpoint} from './browser-endpoint.mjs';
import {createWorkAgent} from './work-agent.mjs';
import {createLessons} from './lessons.mjs';
import {plainError} from './plain-error.mjs';
import {createProjectMaps} from './project-maps.mjs';
import {createBlogStore} from './knowledge-blog.mjs';
import {createKnowledgeBlogService} from './knowledge-blog-service.mjs';
import {createBlogReader} from './blog-reader.mjs';
import {createClientRecords} from './client-records.mjs';
import {createModelProvider} from './model-provider.mjs';
import {createIntegrations} from './integrations.mjs';
import {createReportService} from './pdf-report.mjs';
import {reportTemplates} from './web/report-templates.mjs';

// Before any connection pool exists: the work browser and local server never go through a proxy.
directLoopback();
const address='snc-client://workspace';
// The app window's storage is kept on disk (persist:), so what the screens remember survives a restart: 화면 테마·글꼴,
// 명령 이력, 추론 수준, 세션 폴더 표시, 목표, 메뉴 접힘 (an in-memory partition lost them all on every restart).
// The app's files are served with no-store, so nothing of the app itself is kept stale.
const partition='persist:snc-client';
const activationToken=randomUUID();
const localServer = /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/u.test(process.env.SNC_CLIENT_DEFAULT_SERVER || '')
  ? process.env.SNC_CLIENT_DEFAULT_SERVER : '';
const files=new Map([
  ['/','index.html'],['/activation/','activation.html'],['/activation/style.css','activation.css'],
  ['/activation/form.js','activation.js'],
  ...['app.js','loading.mjs','toast.mjs','lessons-view.mjs','prompt-history.mjs','transcript-pages.mjs','console-view.mjs','file-changes-view.mjs','browser-view.mjs','report-view.mjs','report-templates.mjs','report-print.css','console.css','graph3d.js','organization.js','project-maps-view.mjs','knowledge-blog-view.mjs','blog-progress.mjs','dashboard-view.mjs','organization.css','style.css','typography.css','workspace.css','theme.css','monitoring-command.mjs','file-proposals.mjs','work-command.mjs','integrations-view.mjs','integration-reference.mjs','integrations.css',
    'history-map.mjs','history-pipeline.mjs','history-map.css','model-provider-view.mjs',...reportTemplates.map(template=>`assets/report-${template.id}.png`),
    'assets/snc-ui-variable.woff2','assets/snc-heading-variable.woff2','assets/snc-sans-regular.woff2',
    'assets/snc-sans-bold.woff2','assets/snc-display.woff2','assets/snc-glass.webp','appearance.mjs','themes.css',
    // 화면 글꼴 (설정 › 화면): in the app, so every PC has the same fonts.
    ...['D2Coding-Regular.ttf','D2Coding-Bold.ttf','NanumGothicCoding-Regular.ttf','NanumGothicCoding-Bold.ttf','NanumGothic-Regular.ttf',
      'NanumGothic-Bold.ttf','JetBrainsMono-Regular.woff2','JetBrainsMono-Bold.woff2','PretendardVariable.woff2'].map(name=>'assets/fonts/d2codingfont-master/'+name)].map(name=>['/'+name,name]),
]);
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.mjs':'text/javascript; charset=utf-8','.woff2':'font/woff2','.ttf':'font/ttf','.webp':'image/webp','.png':'image/png'};
const headers={
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const search=createLocalSearch();
let modelProvider;
function modelConnection(){
  modelProvider ??= createModelProvider({directory:path.join(app.getPath('userData'),'model-provider'),
    canEncrypt:()=>safeStorage.isEncryptionAvailable()&&(process.platform!=='linux'||safeStorage.getSelectedStorageBackend()!=='basic_text'),
    encrypt:key=>safeStorage.encryptString(key).toString('base64'),
    decrypt:key=>safeStorage.decryptString(Buffer.from(key,'base64')),
  });
  return modelProvider;
}
let connectionStore;
// Secrets at rest (connection keys, the task blog passwords): the OS keychain through safeStorage when there is one.
const sealText=text=>safeStorage.isEncryptionAvailable() && (process.platform!=='linux'||safeStorage.getSelectedStorageBackend()!=='basic_text')
  ? 'encrypted:'+safeStorage.encryptString(text).toString('base64') : 'local:'+text;
const unsealText=text=>text.startsWith('encrypted:')?safeStorage.decryptString(Buffer.from(text.slice(10),'base64')):text.slice(6);
function integrations(){
  connectionStore ??= createIntegrations({directory:path.join(app.getPath('userData'),'integrations'),seal:sealText,unseal:unsealText});
  return connectionStore;
}
// 세션·대화 기록: the app's user profile (kept across updates), not the app folder; earlier versions' records move once.
const records=createClientRecords({directory:()=>app.getPath('userData'),legacy:()=>[localBank()],request:requestServer,index:(account,state)=>search.indexRecords(account,state)});
let window,connection,fileChanges,workAgent,reportService,registering=false,quitting=false;
// 앱 메뉴 (창 메뉴 줄, 그리고 앱이 그리는 제목 줄의 SNC·편집 단추).
const windowMenus={
  snc:[{label:'서버 연결 변경',click:()=>void navigate('/activation/')},
    {label:'에이전트 브라우저 · Playwright E2E 연결',click:()=>{
      if (!connection || !window?.webContents.getURL().startsWith(address+'/')) return;
      void window.webContents.executeJavaScript('location.hash="console"; dispatchEvent(new Event("snc-browser-connections"));').catch(()=>{});
    }},{role:'quit',label:'앱 종료'}],
  edit:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}],
};
const printPages=new Map();
const connectionIdentity=()=>connection ? JSON.stringify([connection.server,connection.license]) : '';
// The work browser runs on a kept copy of this computer's Edge (else Chrome) profile — the same logins, passwords,
// extensions and settings (SNC_WORK_BROWSER_COPY=0: a new profile with the settings only).
const agentBrowser=createAgentBrowser({account:connectionIdentity,publishEndpoint:writeEndpoint,profileStore:()=>path.join(app.getPath('userData'),'work-browser-profile')});
// The session work folders and their Git changes (file-changes.mjs), created on first use.
function changes(){
  fileChanges ??= createFileChanges(path.join(app.getPath('userData'),'file-changes'),async (last,{place}={})=>{
    // A blog request (지식 블로그·대시보드) with no work folder chosen: the app's blog folder, where its files are.
    if(place==='blog'){const folder=path.join(localBank(),'knowledge-blog');await mkdir(folder,{recursive:true,mode:0o700});return folder;}
    // Opens in the folder chosen last (kept across restarts), so the same or a nearby folder is one click away.
    const selection=await dialog.showOpenDialog(window,{title:'변경점을 확인할 작업 폴더 선택',properties:['openDirectory'],...(last?{defaultPath:last}:{})});
    return selection.canceled ? null : selection.filePaths[0];
  },{account:connectionIdentity,
    // PR/MR pages open in the system browser (PR/MR use this PC user's Git login; no token is kept).
    openExternal:url=>shell.openExternal(url),
    // 파일 태그·폴더 태그 in the command prompt: several at once, opening in the work folder.
    pickPaths:async (kind,near)=>{
      const selection=await dialog.showOpenDialog(window,{title:kind==='folder'?'태그할 폴더 선택':'태그할 파일 선택',
        properties:[kind==='folder'?'openDirectory':'openFile','multiSelections'],...(near?{defaultPath:near}:{})});
      return selection.canceled ? [] : selection.filePaths;
    }});
  return fileChanges;
}
let projectIndex={owner:'',projects:new Map()};
const projectMaps=createProjectMaps({
  directory:localBank(),account:connectionIdentity,
  lookupProject:id=>projectIndex.owner===connectionIdentity() ? projectIndex.projects.get(id) : null,
  pickFolder:async project=>{
    const result=await dialog.showOpenDialog(window,{title:project+' 프로젝트 폴더 선택',properties:['openDirectory']});
    return result.canceled ? null : result.filePaths[0];
  },
  pickLog:async (project,folder)=>{
    const result=await dialog.showOpenDialog(window,{title:project+' 로그 파일 선택',defaultPath:folder,
      properties:['openFile'],filters:[{name:'텍스트 로그',extensions:['log','out','err','jsonl']},{name:'모든 파일',extensions:['*']}]});
    return result.canceled ? null : result.filePaths[0];
  },
});
// 브라우저 원격 디버깅 and 공개 테스트 connections (MCP & API): each enabled browser that answers joins the work browsers; one turned off
// or deleted leaves them (the browser itself keeps running). Returns the work browsers after.
const joinedBrowsers=new Set();
async function connectBrowsers(){
  const settings=connection&&await loadSettings();
  if(!settings)return null;
  const {account}=await records.prepare(settings);
  const listed=await integrations().browserEndpoints(account);
  const wanted=new Set(listed.map(item=>item.endpoint.replace(/\/$/u,'')));
  let overview=await agentBrowser.request('status',{});
  // 공개 테스트 browsers (another PC allowed) go at a person's pace with the cursor shown.
  for(const {endpoint,presentation,remote} of listed){
    const address=endpoint.replace(/\/$/u,'');
    if(overview.browsers.some(item=>item.endpoint===address))continue;
    try{overview=await agentBrowser.request('connect',{endpoint:address,presentation,remote});joinedBrowsers.add(address);}catch{}
  }
  for(const address of [...joinedBrowsers]){
    if(wanted.has(address))continue;
    const entry=overview.browsers.find(item=>item.endpoint===address);
    if(entry)overview=await agentBrowser.request('disconnect',{browserId:entry.id}).catch(()=>overview);
    joinedBrowsers.delete(address);
  }
  return overview;
}

// The work agent (Codex and its tools), created on first use: the work folders, the browser, the project maps and
// the 지식 뱅크 (search_knowledge / read_knowledge) for the signed-in account.
const codexData=()=>path.join(app.getPath('userData'),'codex');
// 학습 (lessons.mjs): what work taught, per account, for the 업무·직원·프로젝트 pages and the next work.
let lessonStore;
const lessons=()=>lessonStore??=createLessons({directory:path.join(app.getPath('userData'),'lessons'),account:connectionIdentity});
// 지식 블로그: the knowledge maps kept on the company knowledge blog (knowledge-blog.mjs). The blog is read in the work
// browser (logged in with the company SSO there) and written by Codex there; this PC keeps what came from it.
let blogService;
async function workBrowserEndpoint(){
  let overview=await agentBrowser.request('status',{});
  if(!overview.browsers?.length)overview=await agentBrowser.request('start',{});
  // The app's own blog work: the first work browser (boards' own browsers come after it).
  const endpoint=overview.browsers?.find(item=>item.endpoint)?.endpoint;
  if(!endpoint)throw new Error('작업 브라우저를 열지 못했습니다. 명령 프롬프트 아래 브라우저 작업 화면을 확인하세요.');
  return endpoint;
}
// The analysed resource maps of this account's projects, with their connection points (리소스 지도 board).
async function analysedProjects(){
  const out=[];
  for(const [id,project] of projectIndex.owner===connectionIdentity()?projectIndex.projects:[]){
    const found=await projectMaps('brief',{projectId:id,section:'resources',maxChars:20000}).catch(()=>null);
    if(found?.brief&&found.analysis)out.push({id,name:project.name??id,brief:found.brief,at:found.analysis.at});
  }
  return out;
}
const knowledgeBlog=()=>blogService??=createKnowledgeBlogService({file:path.join(app.getPath('userData'),'knowledge-blog.json'),
  store:createBlogStore(localBank()),knowledgeRoot,lessons,projects:analysedProjects,search,seal:sealText,unseal:unsealText,
  reader:createBlogReader({endpoint:workBrowserEndpoint}),readerFor:endpoint=>createBlogReader({endpoint:async()=>endpoint})});
function agent(){
  // Codex's settings and conversations (CODEX_HOME) live in the app folder's codex/home, beside the app's Codex, so they
  // move with the app folder (codex-install.mjs codexHome).
  workAgent??=createWorkAgent({directory:path.join(app.getPath('userData'),'work-agent'),codexData:codexData(),codexAppDir:path.dirname(fileURLToPath(import.meta.url)),account:connectionIdentity,lessons:lessons(),
    // Before Codex opens a work browser of its own: a registered 브라우저 원격 디버깅 browser that is running now.
    // A board's own browser: logged in to the company blog with the account in 설정 (the app does it, not Codex).
    prepareBrowser:(entry,url)=>knowledgeBlog().signInBrowser({endpoint:entry.endpoint,url}),
    browser:async(name,value)=>{
      // fresh: a board's own browser (지식 지도, 리소스 지도 …) — always a new one.
      if(name==='start'&&!value?.fresh){
        const joined=await connectBrowsers().catch(()=>null);
        if(joined?.browsers?.length)return joined;
      }
      return agentBrowser.request(name,value);
    },
    // Codex's PDF reports come out in the template chosen in 설정 › PDF 양식.
    renderPdf:input=>reports().render(input),
    folderOf:async id=>(await changes()('folder',{id})).folder,
    // The analysed project maps (지식 뱅크 › 프로젝트 지도) reach the agent and Codex as a summary.
    projectMap:folder=>projectMaps.briefForFolder(folder),
    knowledge:{
      async search(query){
        const {account}=await records.prepare(await loadSettings());
        return search.search(query,account);
      },
      async read(kind,id){
        if(kind==='record'){
          const {account}=await records.prepare(await loadSettings());
          return search.privateDocument(account,id);
        }
        if(kind==='blog')return search.blogDocument(id);
        return localDocument(kind,id);
      },
    }});
  return workAgent;
}
const sweepLogCache=()=>projectMaps.sweepLogs().catch(()=>{});
const sweepWorkHistory=()=>records.sweepWorkHistory().catch(error=>console.error('업무 이력 정리 실패:',error.message));
setInterval(sweepLogCache,60000).unref();
app.whenReady().then(sweepLogCache);
const settingsFile=()=>path.join(app.getPath('userData'),'connection.json');
// 창 제목 줄의 색 (화면 테마에서 온 것): 다음 실행 때 첫 화면 전에 바로 칠하려고 저장해 둡니다.
const titleBarFile=()=>path.join(app.getPath('userData'),'title-bar.json');
let titleBar=null;
async function loadTitleBar(){
  try{return validTitleBar(JSON.parse(await readFile(titleBarFile(),'utf8')));}catch{return null;}
}
function paintTitleBar(bar){
  if(!window||!customTitleBar(process.platform))return;
  window.setTitleBarOverlay({color:bar.color,symbolColor:bar.ink,height:titleBarHeight});
  window.setBackgroundColor(bar.color);
}
const json=(data,status=200)=>Response.json(data,{status,headers});
const navigate=pathname=>window?.loadURL(address+pathname).catch(()=>{});

// PDF reports (설정 › PDF 양식): the app's PDF buttons, and Codex's save_pdf tool through the work agent.
function reports(){
  reportService ??= createReportService({directory:app.getPath('userData'),print:printReport,chooseFile:async name=>{
    const result=await dialog.showSaveDialog(window,{title:'PDF 저장',defaultPath:name,filters:[{name:'PDF',extensions:['pdf']}]});
    return result.canceled ? null : result.filePath;
  }});
  return reportService;
}
async function printReport(source){
  const route='/report/'+randomUUID();
  printPages.set(route,source);
  const printer=new BrowserWindow({show:false,webPreferences:{partition,contextIsolation:true,nodeIntegration:false,sandbox:true}});
  try{
    await printer.loadURL(address+route);
    await printer.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    return await printer.webContents.printToPDF({preferCSSPageSize:true,printBackground:true,generateTaggedPDF:true});
  }finally{
    printPages.delete(route);
    printer.destroy();
  }
}

protocol.registerSchemesAsPrivileged([{scheme:'snc-client',privileges:{
  standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,
}}]);
// Trust the operating system's certificate store as well as Node's roots, the way curl does: a server certificate
// added to the store directly (an in-house server whose CA is not installed, e.g. llm.heo.net.crt) is accepted as
// well as one signed by a trusted CA. Certificate checks stay on; anything the store does not trust is refused.
async function trustSystemStore(){
  if(typeof tls.getCACertificates!=='function')return;
  const ca=[...new Set([...tls.getCACertificates('default'),...tls.getCACertificates('system')])];
  if(typeof tls.setDefaultCACertificates==='function')tls.setDefaultCACertificates(ca);
  // fetch() uses its own connection pool; give it the same roots and accept directly trusted certificates.
  const dispatcher=Symbol.for('undici.globalDispatcher.1');
  if(!globalThis[dispatcher])await fetch('http://127.0.0.1:9/',{signal:AbortSignal.timeout(300)}).catch(()=>{});
  const Agent=globalThis[dispatcher]?.constructor;
  // Behind a company proxy (NODE_USE_ENV_PROXY) the pool is a proxy agent: the server's TLS settings are its
  // requestTls and the proxy's its proxyTls; connect covers direct connections.
  const trust={ca,allowPartialTrustChain:true},trusted={connect:trust,requestTls:trust,proxyTls:trust};
  if(typeof Agent==='function'){
    globalThis[dispatcher]=new Agent(trusted);
    // Model calls get their own pool without undici's 5-minute header/body limits: a model may queue or reason for
    // longer before it answers, and model-provider.mjs times calls out by silence and an overall budget itself.
    globalThis[Symbol.for('snc.modelDispatcher')]=new Agent({...trusted,headersTimeout:0,bodyTimeout:0});
  }
}
await trustSystemStore().catch(()=>{});

function validateSettings({server,license}){
  const url=new URL(server.trim());
  if(url.username || url.password || url.search || url.hash || url.pathname!=='/' ||
      !(url.protocol==='https:' || (url.protocol==='http:' && url.hostname==='127.0.0.1')))
    throw new Error('서버 주소에는 HTTPS를 사용하세요. 로컬 검증은 127.0.0.1을 사용할 수 있습니다.');
  if(typeof license!=='string' || !license.trim() || Buffer.byteLength(license)>4096)
    throw new Error('일반 라이선스 파일의 전체 내용을 입력하세요.');
  return {server:url.origin,license:license.trim()};
}

// SNC_DEBUG_SERVER_DELAY (ms, for measuring only): every request to the SNC server waits that long first, as over a
// company network, and is listed in globalThis.sncServerRequests (how many round trips a screen needs).
const serverDelay=Number(process.env.SNC_DEBUG_SERVER_DELAY)||0;
if(serverDelay)globalThis.sncServerRequests=[];
async function requestServer(settings,method,route,token,body){
  if(serverDelay){globalThis.sncServerRequests.push(route);await new Promise(resolve=>setTimeout(resolve,serverDelay));}
  return fetch(settings.server+route,{
    method,body,headers:{
      Authorization:'Bearer '+Buffer.from(settings.license).toString('base64url'),
      'X-SNC-Client':'1','X-SNC-Token':token||'','Accept':'application/json',
      'Content-Type':'application/json',
    },
    redirect:'error',signal:AbortSignal.timeout(90000),
  });
}

async function save(settings){
  const file=settingsFile(),temporary=file+'.'+randomUUID()+'.tmp';
  await mkdir(path.dirname(file),{recursive:true,mode:0o700});
  try{
    await writeFile(temporary,JSON.stringify(settings),{flag:'wx',mode:0o600});
    await rename(temporary,file);
  }finally{await unlink(temporary).catch(()=>{});}
}

async function loadSettings(){
  try{return validateSettings(JSON.parse(await readFile(settingsFile(),'utf8')));}
  catch{return null;}
}

async function activate(request){
  if(request.headers.get('x-snc-activation')!==activationToken)return json({error:'라이선스 등록 화면을 다시 여세요.'},403);
  if(registering)return json({error:'등록이 진행 중입니다.'},409);
  registering=true;
  try{
    const body=await request.text();
    if(body.length>10000)return json({error:'라이선스 등록 내용을 확인하세요.'},400);
    let settings;
    try{settings=validateSettings(JSON.parse(body));}
    catch(error){return json({error:error.message},400);}
    await records.prepare(settings);
    await save(settings);
    connection=settings;
    setImmediate(()=>void navigate('/'));
    return json({registered:true});
  }catch(error){
    return json({error:error.status?error.message:'서버 연결과 Client 데이터 폴더를 확인하세요.'},error.status||503);
  }finally{registering=false;}
}

async function serve(request){
  const url=new URL(request.url);
  if(url.protocol!=='snc-client:' || url.host!=='workspace')return json({},404);
  const origin=request.headers.get('origin');
  if(origin && origin!==address)return json({},403);
  const route=url.pathname;
  if(request.method==='GET' && printPages.has(route))return new Response(printPages.get(route),{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
  if(route==='/activation/install' && request.method==='POST')return activate(request);
  if(route==='/window/title-bar' && request.method==='POST'){
    const body=await request.text();
    const bar=body.length<=512?validTitleBar(JSON.parse(body||'{}')):null;
    if(!bar)return json({error:'제목 줄 색을 확인하세요.'},400);
    if(bar.color!==titleBar?.color||bar.ink!==titleBar?.ink){
      titleBar=bar;
      paintTitleBar(bar);
      void writeFile(titleBarFile(),JSON.stringify(bar)).catch(()=>{});
    }
    return json({painted:customTitleBar(process.platform)});
  }
  if(route==='/window/menu' && request.method==='POST'){
    const body=await request.text();
    const {menu,x,y}=body.length<=512?JSON.parse(body||'{}'):{};
    const items=Object.hasOwn(windowMenus,menu)?windowMenus[menu]:null;
    if(!items||!window)return json({},404);
    // The menu under its button; the answer comes once it closes, so the button stays pressed while it is open.
    await new Promise(resolve=>Menu.buildFromTemplate(items).popup({window,x:Math.max(0,Math.round(Number(x)||0)),y:Math.max(0,Math.round(Number(y)||0)),callback:resolve}));
    return json({closed:true});
  }
  if(route.startsWith('/api/')){
    if(!connection)return json({error:'서버 연결과 일반 라이선스를 등록하세요.'},401);
    const settings=await loadSettings();
    if(!settings || settings.license!==connection.license || settings.server!==connection.server){
      connection=null;
      void agentBrowser.close();
      setImmediate(()=>void navigate('/activation/'));
      return json({error:'일반 라이선스를 다시 등록하세요.'},401);
    }
    try{
      if(route==='/api/local-history/commands'||route==='/api/local-history/command'){
        if(request.method!=='GET')return json({},405);
        const id=url.searchParams.get('id');
        if(route.endsWith('/command')&&!/^[a-f0-9-]{36}$/u.test(id??''))return json({error:'명령 이력 ID를 확인하세요.'},400);
        const result=await records.commandHistory(settings,route.endsWith('/command')?id:undefined,()=>agent().records());
        return result?json(result):json({error:'이 PC에서 명령 이력을 찾을 수 없습니다.'},404);
      }
      // The work agent: the model works in the session's work folder (files, commands, E2E, browser) until done.
      if(route.startsWith('/api/work-agent/')){
        const action=route.slice('/api/work-agent/'.length);
        if(!['start','status','stop','approve','list','note','revert','debug','rewind'].includes(action))return json({},404);
        if(request.method!=='POST')return json({},405);
        const body=await request.text();
        if(Buffer.byteLength(body)>(action==='start'?40*1024*1024:64000))return json({error:'작업 요청이 너무 큽니다.'},413);
        const input=JSON.parse(body);
        if(action!=='start')return json(await agent()[action](input));
        const {account}=await records.prepare(settings);
        // Codex reaches the user's API/MCP connections (설정 › 연결) and chooses each call itself.
        return json(agent().start({...input,connection:()=>modelConnection().connection(account),integrations:{
          list:()=>integrations().agentList(account),writes:name=>integrations().agentWrites(account,name),
          call:(call,signal)=>integrations().agentCall(account,call,signal)}}));
      }
      // 학습: the lessons of a 업무·직원·프로젝트 (or a folder), added, edited and removed by the user.
      if(route.startsWith('/api/lessons/')){
        const action=route.slice('/api/lessons/'.length);
        if(!['list','add','update','remove'].includes(action))return json({},404);
        if(request.method!=='POST')return json({},405);
        const body=await request.text();
        if(Buffer.byteLength(body)>16000)return json({error:'학습 요청이 너무 큽니다.'},413);
        await records.prepare(settings);
        const input=JSON.parse(body||'{}');
        try{
          if(action==='list')return json({lessons:await lessons().list({scope:input.scope,folder:input.folder})});
          if(action==='add')return json(await lessons().add({text:input.text,scope:input.scope,folder:input.folder,by:'user'}));
          if(action==='update')return json(await lessons().update({id:input.id,text:input.text}));
          return json(await lessons().remove({id:input.id}));
        }catch(error){return json({error:plainError(error.message)},409);}
      }
      if(route.startsWith('/api/local-model/')){
        const action=route.slice('/api/local-model/'.length);
        if(!['profile','save','test','models','select','route'].includes(action))return json({},404);
        if(request.method!==(action==='profile'?'GET':'POST'))return json({},405);
        const {account}=await records.prepare(settings);
        if(action==='profile')return json(await modelConnection().profile(account));
        if(action==='test')return json(await modelConnection().test(account,request.signal));
        const body=await request.text();
        // The routing question the SNC server gave for a request its rules could not settle (명령 프롬프트).
        if(action==='route'){
          if(Buffer.byteLength(body)>64*1024)return json({error:'업무 판별 질문이 너무 큽니다.'},413);
          let input;
          try{input=JSON.parse(body);}catch{return json({error:'올바른 JSON 요청이 필요합니다.'},400);}
          const messages=input?.messages;
          if(!Array.isArray(messages)||!messages.length||messages.length>4||!messages.every(item=>['system','user'].includes(item?.role)&&typeof item.content==='string'&&item.content.length<=40000))
            return json({error:'업무 판별 질문을 확인하세요.'},400);
          const selected=await modelConnection().connection(account);
          if(!selected)return json({content:null});
          return json(await selected.classify({messages:messages.map(({role,content})=>({role,content})),signal:request.signal}));
        }
        if(action==='models'||action==='select'){
          let input={};
          try{input=JSON.parse(body||'{}');}catch{return json({error:'올바른 JSON 요청이 필요합니다.'},400);}
          return json(action==='models'?await modelConnection().models(account,{refresh:input?.refresh===true})
            :await modelConnection().select(account,String(input?.model??'')));
        }
        if(Buffer.byteLength(body)>12000)return json({error:'AI API 설정의 크기 한도를 넘었습니다.'},413);
        let input;
        try{input=JSON.parse(body);}catch{return json({error:'올바른 JSON 요청이 필요합니다.'},400);}
        if(!input||Object.getPrototypeOf(input)!==Object.prototype)return json({error:'AI API 설정을 확인하세요.'},400);
        return json(await modelConnection().save(account,input));
      }
      if(route.startsWith('/api/integrations/')){
        const tool=route.slice('/api/integrations/'.length);
        if(request.method!==(tool==='list'?'GET':'POST'))return json({},405);
        const {account}=await records.prepare(settings);
        if(tool==='list')return json(await integrations().list(account));
        const raw=await request.text();
        if(Buffer.byteLength(raw)>262144)return json({error:'연결 설정의 크기 한도를 넘었습니다.'},413);
        let payload;
        try{payload=JSON.parse(raw);}catch{return json({error:'올바른 JSON 요청이 필요합니다.'},400);}
        if(!payload||typeof payload!=='object'||Array.isArray(payload))return json({error:'연결 설정을 확인하세요.'},400);
        if(tool==='save'){const saved=await integrations().save(account,payload);void connectBrowsers().catch(()=>{});return json(saved);}
        if(tool==='delete'){const deleted=await integrations().delete(account,payload.id);void connectBrowsers().catch(()=>{});return json(deleted);}
        if(tool==='trial')return json(await integrations().trial(account,payload,request.signal));
        return json({},404);
      }
      if(route.startsWith('/api/local-report/')){
        reports();
        if(route==='/api/local-report/preferences' && request.method==='GET')return json(await reportService.preferences());
        if(request.method!=='POST')return json({},405);
        const body=await request.text();
        if(Buffer.byteLength(body)>2*1024*1024)return json({error:'PDF로 저장할 문서가 너무 큽니다.'},413);
        const payload=JSON.parse(body);
        if(route==='/api/local-report/preferences')return json(await reportService.select(payload.template));
        if(route==='/api/local-report/export')return json(await reportService.export(payload));
        return json({},404);
      }
      if(route.startsWith('/api/browser-view/')){
        if(request.method!=='POST')return json({},405);
        const body=await request.text();
        if(Buffer.byteLength(body)>128*1024)return json({error:'브라우저 입력이 너무 큽니다.'},413);
        return json(await agentBrowser.request(route.slice('/api/browser-view/'.length),JSON.parse(body)));
      }
      if(route.startsWith('/api/knowledge-blog/')){
        const action=route.slice('/api/knowledge-blog/'.length);
        if(!['state','save','check','forget','start','task-request','task-complete'].includes(action))return json({},404);
        if(request.method!=='POST')return json({},405);
        const body=await request.text();
        if(Buffer.byteLength(body)>128*1024)return json({error:'블로그 요청이 너무 큽니다.'},413);
        const input=JSON.parse(body||'{}');
        try{
          if(action==='state')return json(await knowledgeBlog().state());
          if(action==='save')return json(await knowledgeBlog().save(input.settings));
          if(action==='check')return json(await knowledgeBlog().check());
          if(action==='forget')return json(await knowledgeBlog().forget(input.kind));
          if(action==='task-request')return json(await knowledgeBlog().requestTask(input));
          if(action==='task-complete')return json(await knowledgeBlog().completeTask(input));
          return json(await knowledgeBlog().start(input.board,input.action));
        }catch(error){return json({error:plainError(error.message)},409);}
      }
      if(route.startsWith('/api/project-maps/')){
        if(request.method!=='POST')return json({},405);
        const body=await request.text();
        if(Buffer.byteLength(body)>65536)return json({error:'프로젝트 지도 요청이 너무 큽니다.'},413);
        return json(await projectMaps(route.slice('/api/project-maps/'.length),JSON.parse(body)));
      }
      // 복사 (변경 파일 목록, 답변·코드): the app's own clipboard, which works whether or not the page may use it.
      if(route==='/api/clipboard/write'){
        if(request.method!=='POST')return json({},405);
        const body=await request.text();
        if(Buffer.byteLength(body)>4*1024*1024)return json({error:'복사할 내용이 너무 큽니다.'},413);
        const {text}=JSON.parse(body||'{}');
        if(typeof text!=='string')return json({error:'복사할 내용을 확인하세요.'},400);
        clipboard.writeText(text);
        return json({copied:true});
      }
      if(route.startsWith('/api/local-changes/')){
        if(request.method!=='POST')return json({},405);
        return json(await changes()(route.slice('/api/local-changes/'.length),await request.json()));
      }
      if(route==='/api/local-search/status' && request.method==='GET')return json(search.status());
      if(route==='/api/local-search/search' && request.method==='POST'){
        const payload=await request.json();
        const {account}=await records.prepare(settings);
        return json(await search.search(payload.query,account));
      }
      if(route==='/api/local-search/opened' && request.method==='POST'){
        const {searchId,kind,id}=await request.json();
        if(typeof searchId!=='string'||typeof kind!=='string'||typeof id!=='string')return json({error:'잘못된 요청입니다.'},400);
        return json(await search.opened(searchId,kind,id));
      }
      if(route==='/api/document' && request.method==='GET'){
        if(url.searchParams.get('kind')==='record'){
          const {account}=await records.prepare(settings);
          const record=search.privateDocument(account,url.searchParams.get('id'));
          return record?json(record):json({error:'이 Client에서 기록을 찾을 수 없습니다.'},404);
        }
        const local=await localDocument(url.searchParams.get('kind'),url.searchParams.get('id'));
        if(local)return json(local);
      }
      const owner=connectionIdentity();
      let input={};
      if(request.method!=='GET'){
        const raw=await request.text();
        const limit=route==='/api/console/send'?6*1024*1024:262144;
        if(Buffer.byteLength(raw)>limit)return json({error:'요청 크기 한도를 넘었습니다.'},413);
        try{input=JSON.parse(raw);}catch{return json({error:'올바른 JSON 요청이 필요합니다.'},400);}
      }
      const response=await records.command(settings,request.method,route+url.search,input);
      if(response.ok && (route==='/api/snapshot'||/^\/api\/projects(?:\/|$)/u.test(route))){
        const value=await response.clone().json().catch(()=>null);
        if(owner===connectionIdentity() && Array.isArray(value?.organization?.projects))
          projectIndex={owner,projects:new Map(value.organization.projects.map(project=>[project.id,project]))};
      }
      if(response.status===401){
        connection=null;
        void agentBrowser.close();
        setImmediate(()=>void navigate('/activation/'));
      }
      return new Response(response.body,{status:response.status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
    }catch(error){
      // System errors (ENOENT, EACCES …) in a message are said plainly, never as "spawn git ENOENT".
      if(typeof error?.message==='string')try{error.message=plainError(error.message);}catch{}
      if(error.integration)return json({error:error.message},error.status);
      if(route.startsWith('/api/local-model/')&&error.status!==401)
        return json({error:error.status?error.message:'이 PC의 AI API 설정을 읽거나 저장할 수 없습니다.',
          ...(error.code?{code:error.code}:{})},error.status||503);
      if(route.startsWith('/api/integrations/')&&error.status!==401)
        return json({error:error.status?error.message:'이 PC의 연결 설정을 읽거나 저장할 수 없습니다.'},error.status||503);
      if(route.startsWith('/api/local-report/'))return json({error:error.code?'PDF 파일을 저장할 경로와 폴더 권한을 확인하세요.':error.message},503);
      if(route.startsWith('/api/work-agent/')&&error.status!==401)return json({error:error instanceof SyntaxError?'작업 요청을 확인하세요.':error.message},409);
      if(route.startsWith('/api/browser-view/')){
        const message=error.name==='TimeoutError' || error instanceof TypeError ? '로컬 브라우저 연결을 확인하세요.' : error.message;
        return json({error:message},503);
      }
      if(route.startsWith('/api/project-maps/'))return json({error:error.code?'로컬 분석 폴더와 데이터 뱅크를 확인하세요.':error.message},503);
      if(route.startsWith('/api/local-changes/')){
        const message=error.code ? '작업 폴더 또는 로컬 기준 파일을 읽을 수 없습니다. 폴더 위치와 접근 권한을 확인하세요.' : error.message;
        return json({error:message},503);
      }
      if(error.status===401){connection=null;void agentBrowser.close();setImmediate(()=>void navigate('/activation/'));}
      return json({error:route.startsWith('/api/local-search/')||error.status?error.message:'SNC 서버 연결과 Client 원본 저장소를 확인하세요.',
        ...(error.code?{code:error.code}:{})},error.status||503);
    }
  }
  if(request.method!=='GET' || !files.has(route))return json({},404);
  if(route==='/' && !connection)return Response.redirect(address+'/activation/');
  const file=files.get(route);
  const bytes=await readFile(path.join(clientRoot,'web',file));
  return new Response(route==='/activation/'?bytes.toString('utf8').replace('%%ACTIVATION_TOKEN%%',activationToken)
    .replace('%%SNC_SERVER_DEFAULT%%',localServer):bytes,
    {headers:{...headers,'Content-Type':mime[path.extname(file)]}});
}

if(!app.requestSingleInstanceLock())app.quit();
else{
  setInterval(sweepWorkHistory,60*60*1000).unref();
  app.whenReady().then(sweepWorkHistory);
  app.on('second-instance',()=>{if(window?.isMinimized())window.restore();window?.focus();});
  app.whenReady().then(async()=>{
    void search.start();
    // The 공통 pages taken from the knowledge blog earlier are searchable again (지식 블로그).
    void createBlogStore(localBank()).list('common').then(docs=>{if(docs.length)search.indexBlog(docs);}).catch(()=>{});
    // The app's pinned Codex: already in the app folder (installers) or the data folder, or installed there now in
    // the background with the system's proxy and certificates (net.fetch), so the first message finds it ready.
    void prepareCodex({dataDir:codexData(),fetch:url=>net.fetch(url)}).then(binary=>{
      if(!binary&&codexSetup.error)console.error('Codex '+codexPin.version+' 설치 실패: '+codexSetup.error);
    });
    connection=await loadSettings();
    // Registered 브라우저 원격 디버깅 browsers that are running join the work browsers shortly after the start.
    if(connection)setTimeout(()=>void connectBrowsers().catch(()=>{}),2000);
    const isolated=session.fromPartition(partition);
    // What the screens keep (theme, fonts, 추론 수준, 명령 이력: localStorage) is written to disk every two seconds, not
    // only when Chromium gets to it: an app or PC that is cut off (a kill, a freeze) loses at most the last moment.
    setInterval(()=>{try{isolated.flushStorageData();}catch{}},2000).unref();
    isolated.setPermissionRequestHandler((_contents,permission,callback)=>callback(permission==='clipboard-sanitized-write'));
    isolated.setPermissionCheckHandler((_contents,permission)=>permission==='clipboard-sanitized-write');
    isolated.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!details.url.startsWith(address+'/') && !details.url.startsWith('data:')}));
    isolated.protocol.handle('snc-client',serve);
    titleBar=await loadTitleBar();
    const ownTitleBar=customTitleBar(process.platform),bar=titleBar??defaultTitleBar;
    window=new BrowserWindow({width:1360,height:920,minWidth:420,minHeight:560,
      ...(ownTitleBar?{titleBarStyle:'hidden',titleBarOverlay:{color:bar.color,symbolColor:bar.ink,height:titleBarHeight},backgroundColor:bar.color}:{}),
      webPreferences:{partition,contextIsolation:true,nodeIntegration:false,sandbox:true,devTools:false,spellcheck:false}});
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    window.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith(address+'/'))event.preventDefault();});
    window.webContents.on('will-frame-navigate',event=>{if(!event.url.startsWith(address+'/'))event.preventDefault();});
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {label:'SNC',submenu:windowMenus.snc},{label:'편집',submenu:windowMenus.edit},
    ]));
    // 앱이 그리는 제목 줄: 창이 여는 화면마다 (앱 화면, 라이선스 등록).
    if(ownTitleBar)window.webContents.on('dom-ready',()=>{
      void window.webContents.insertCSS(titleBarCss(titleBar??defaultTitleBar)).catch(()=>{});
      void window.webContents.executeJavaScript(titleBarScript).catch(()=>{});
    });
    await navigate(connection?'/':'/activation/');
  }).catch(error=>{console.error(error.message);app.quit();});
}
app.on('before-quit',event=>{
  if(quitting)return;
  event.preventDefault();
  quitting=true;
  try{session.fromPartition(partition).flushStorageData();}catch{}
  search.close();
  void agentBrowser.close().finally(()=>app.quit());
});
app.on('window-all-closed',()=>app.quit());
