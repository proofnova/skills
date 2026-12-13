import http from 'node:http';
import {mapSnapshot,analyzeProject,importMap,analysisReference,pythonTool} from './knowledge-maps.mjs';
import { readFile, realpath } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { readJson, problem, preparePrompt, textField } from './model.mjs';
import {clientSkillsRoot,openSkillSource,readSkill,skillPath} from './skill-source.mjs';
import { createBankStore, methodologyPrerequisites, withRuntimeGraph } from './bank-store.mjs';
import {createWorkflowStore,withWorkflowGraph} from './workflows.mjs';
import {createOrganizationStore} from './organization-store.mjs';
import {ensureLocalIndex} from './local-index.mjs';
import {createConsoleOperations} from './console-operations.mjs';
import {createLocalCommandConsole} from './local-command-console.mjs';
import {consoleSendLimit} from './console-images.mjs';
import {createLicenseManager} from './license-manager.mjs';
import {createMonitoringSearch} from './monitoring-search.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_BANK = path.resolve(ROOT, '../ai-data-bank');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

async function checkTestBank(bank) {
  const temporary = await realpath(os.tmpdir());
  let existing = bank;
  while (true) {
    try {
      const resolved = await realpath(existing);
      const target = path.join(resolved,path.relative(existing,bank));
      const relative = path.relative(temporary,target);
      if (!relative || relative==='..' || relative.startsWith('..'+path.sep) || path.isAbsolute(relative)) {
        throw new Error('HTTP 테스트는 시스템 임시 폴더의 격리 데이터 뱅크만 사용할 수 있습니다.');
      }
      return;
    } catch(error) {
      if(error.code!=='ENOENT')throw error;
      existing=path.dirname(existing);
    }
  }
}
export async function createDashboard({ root = ROOT, bank = process.env.SNC_DATA_BANK || DEFAULT_BANK, state, port = 8890,runtime=ensureLocalIndex,consoleOptions={}, desktopPolicy, desktopTools, records, skillSource=clientSkillsRoot(root), testTransport=false, monitoring } = {}) {
  if (!desktopPolicy && !testTransport) throw new Error('SNC 데스크톱 앱으로 실행하세요.');
  bank = path.resolve(bank);
  if(testTransport)await checkTestBank(bank);
  // false is reserved for isolated fixtures; normal callers always prepare the local service.
  const ensureRuntime=runtime===false?async()=>({status:'ISOLATED_TEST'}):()=>runtime({bank});
  const skillsRoot=await openSkillSource(skillSource);
  await ensureRuntime();
  const token = randomBytes(32).toString('hex');
  const domains = (await readJson(path.join(root, 'config/domains.json'))).domains;
  const skills = (await readJson(path.join(root, 'config/catalog.json'))).skills;
  const store = await createBankStore({ root, bank, state, records, skillsRoot });
  const workflowStore=await createWorkflowStore({root,bank,records});
  const organizationStore=await createOrganizationStore({bank,workflowStore,records,skills});
  const consoleOperations=await createConsoleOperations({root,bank,workflowStore,organizationStore,desktopPolicy,skillsRoot});
  const licenseManager=desktopPolicy ? createLicenseManager(root,desktopPolicy) : undefined;
  const monitor=monitoring??createMonitoringSearch({bank});
  const commandConsole=await createLocalCommandConsole({...consoleOptions,directory:path.join(bank,'runtime/console'),recordsDirectory:path.join(bank,'runtime/records/console'),workspace:consoleOptions.workspace||root,operations:consoleOperations,desktopPolicy});
  let queue = Promise.resolve();
  const serial = fn => { const operation = queue.then(fn); queue = operation.catch(() => {}); return operation; };
  const tasks = store.get;
  async function knowledge() {
    try {
      const value = await readJson(path.join(bank, 'index.json'));
      if (value.schemaVersion !== 1 || !Array.isArray(value.documents)) throw new Error('Invalid index');
      return { status: 'available', documents: value.documents };
    } catch { return { status: 'unavailable', documents: [], message: 'ai-data-bank 색인이 없습니다. 경로와 bank.py index를 확인하세요.' }; }
  }
  async function body(req,limit=65536) {
    const chunks = []; let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > limit) throw problem('요청 크기 한도를 넘었습니다.', 413); chunks.push(chunk); }
    try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); return value; } catch { throw problem('올바른 JSON 요청이 아닙니다.'); }
  }
  async function bankCommand(args) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.env.SNC_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-X', 'utf8', path.join(bank, 'scripts/bank.py'), ...args], { cwd: bank, windowsHide: true, shell: false, env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' } });
      const chunks = []; let size = 0;
      const timer = setTimeout(() => { child.kill(); reject(problem('연결 확인 시간이 초과되었습니다.', 504)); }, 45000);
      child.stdout.on('data', data => { size += data.length; if (size < 1024 * 1024) chunks.push(data); else child.kill(); });
      child.on('error', () => { clearTimeout(timer); reject(problem('Python 실행기를 확인하세요. SNC_PYTHON으로 지정할 수 있습니다.', 503)); });
      child.on('close', code => {
        clearTimeout(timer);
        try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (code !== 0) reject(problem(value.message || '지식 도구 실행 실패', 503)); else resolve(value); }
        catch { reject(problem('지식 도구 응답을 읽을 수 없습니다.', 503)); }
      });
    });
  }
  const handleRequest = async (req, res) => {
    const json = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)); };
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const host = req.headers.host;
      if (!host || !/^127\.0\.0\.1:\d+$/.test(host)) throw problem('로컬 주소 127.0.0.1을 사용하세요.', 403);
      const url = new URL(req.url, `http://${host}`);
      if (!['GET', 'POST', 'PATCH','DELETE'].includes(req.method)) throw problem('지원하지 않는 메서드입니다.', 405);
      if (req.method !== 'GET' && (req.headers['x-snc-token'] !== token || req.headers.origin !== `http://${host}`)) throw problem('현재 대시보드에서 다시 요청하세요.', 403);
      if (req.method === 'GET' && url.pathname === '/api/snapshot') {
        const connection = await readJson(path.join(bank, '.local/profiles.json'), { profiles: {} });
        const definitions=await workflowStore.get();
        const workflows=definitions.workflows.map(w=>({...w,resolvedStages:definitions.compiledWorkflows.find(c=>c.id===w.id).stages,composition:definitions.compiledWorkflows.find(c=>c.id===w.id).composition}));
        const all = await tasks(); const graph = withRuntimeGraph(withWorkflowGraph(await readJson(path.join(bank,'graph/graph.json'), {nodes:[],edges:[]}),definitions,skills,domains),all);
        const sync = await readJson(path.join(bank,'.local/sync-status.json'), {status:'NOT_CONFIGURED'});
        const canAnalyze = desktopPolicy?.canAnalyze() ?? true;
        return json({ release:'snc-projects-employees-v1',token, desktop:!!desktopPolicy, canAnalyze, domains, skills, workflows,workflowRevision:definitions.revision,workflowEvents:definitions.events,organization:await organizationStore.get(), knowledge: await knowledge(), knowledgeMaps: await mapSnapshot(bank,{wikiOnly:!canAnalyze}),cache:await readJson(path.join(bank,'runtime/cache/status.json'),{backend:'NOT_CONFIGURED'}).catch(()=>({backend:'BYPASS',reason:'CACHE_ERROR'})), tasks: all.tasks, events: all.events || [], graph, sync,
          profiles: Object.entries(connection.profiles).map(([name, p]) => ({ name, url: p.url, account: p.account, user: p.user, namespace: p.namespace, apiKeyEnv: p.apiKeyEnv })),
          paths: { skills: root, bank, runtime: store.runtime }, execution: 'manual-tracking', commandConsoleImages: true, commandConsoleIntegrations: true, commandConsoleIntegrationPlanning: true,
          desktopTools: !!desktopTools && !testTransport });
      }
      if(req.method==='GET'&&url.pathname==='/api/organization')return json(await organizationStore.get());
      if(req.method==='GET'&&url.pathname==='/api/monitoring/sources'){
        if(!monitoring)desktopPolicy?.requireAnalysis();
        return json(await monitor.list());
      }
      if(req.method==='POST'&&url.pathname==='/api/monitoring/search'){
        if(!monitoring)desktopPolicy?.requireAnalysis();
        return json(await monitor.search(await body(req,4096)));
      }
      if(req.method==='POST' && ['/api/licenses/status','/api/licenses/issue'].includes(url.pathname)){
        if(!licenseManager)throw problem('라이선스 관리는 데스크톱 앱에서 사용할 수 있습니다.',403);
        desktopPolicy.requireAnalysis();
        if(url.pathname==='/api/licenses/status')return json(await licenseManager.status());
        const input=await body(req);
        return json(await licenseManager.issue(input.days),201);
      }
      if(req.method==='POST'&&url.pathname.startsWith('/api/console/')){
        const action=url.pathname.slice('/api/console/'.length),input=await body(req,action==='send'?consoleSendLimit:262144);
        if(['send','apply-file','test-provider','plan-integration'].includes(action))await ensureRuntime();
        return json(await commandConsole.handle(action,input));
      }
      const localTool = /^\/api\/(browser-view|local-changes)\/([a-z-]+)$/u.exec(url.pathname);
      if (localTool && req.method === 'POST' && desktopTools && !testTransport) {
        const input = await body(req,65536);
        try { return json(await desktopTools[localTool[1]](localTool[2],input)); }
        catch (error) { throw problem(error.message,error.status || 400); }
      }
      if(req.method==='POST'&&['/api/employees','/api/projects'].includes(url.pathname)){
        const input=await body(req,262144),kind=url.pathname==='/api/employees'?'employee':'project';
        return json({organization:await serial(()=>organizationStore.save(kind,input))},201);
      }
      if(req.method==='DELETE'&&/^\/api\/(employees|projects)\/[a-z0-9-]+$/.test(url.pathname)){
        const input=await body(req),parts=url.pathname.split('/');
        return json({organization:await serial(()=>organizationStore.remove(parts[2]==='employees'?'employee':'project',parts[3],input))});
      }
      if(req.method==='POST'&&url.pathname==='/api/commands'){
        const input=await body(req);return json(await serial(async()=>{await ensureRuntime();return organizationStore.command(input);}),201);
      }
      if(req.method==='POST'&&url.pathname==='/api/analysis'){desktopPolicy?.requireAnalysis();const input=await body(req);return json(await serial(()=>analyzeProject(bank,input,desktopPolicy)),201);}
      if(req.method==='POST'&&/^\/api\/knowledge-maps\/(graft|graphify)$/.test(url.pathname)){desktopPolicy?.requireAnalysis();const input=await body(req,4*1024*1024);return json(await serial(()=>importMap(bank,url.pathname.split('/').pop(),input,desktopPolicy)),201);}
      if(req.method==='POST'&&/^\/api\/map-cache\/(graft|graphify)$/.test(url.pathname)){
        desktopPolicy?.requireAnalysis();
        const args=['--bank-root',bank];
        if(desktopPolicy)args.push('--admin-license',desktopPolicy.licensePath());
        return json(await pythonTool(bank,'cache_engine.py',[...args,'derive','--source',url.pathname.split('/').pop()]));
      }
      if (req.method === 'GET' && url.pathname === '/api/sync-status') return json(await readJson(path.join(bank,'.local/sync-status.json'), {status:'NOT_CONFIGURED'}));
      if (req.method === 'GET' && url.pathname === '/api/document') {
        const kind = url.searchParams.get('kind'); const id = url.searchParams.get('id');
        const item = kind === 'skill' ? skills.find(s => s.id === id) : kind === 'knowledge' ? (await knowledge()).documents.find(d => d.id === id) : null;
        if (!item) throw problem('문서를 찾을 수 없습니다.', 404);
        const relativePath = kind==='skill'?skillPath(item.id):item.path;
        let bytes;
        if(kind==='skill')bytes=await readSkill(skillsRoot,item.id);
        else {
          const file=await realpath(path.resolve(bank,relativePath));
          const relative=path.relative(await realpath(bank),file);
          if(relative.startsWith('..') || path.isAbsolute(relative) || path.extname(file)!=='.md')throw problem('문서 범위 오류',403);
          bytes=await readFile(file);
        }
        if (createHash('sha256').update(bytes).digest('hex') !== item.sha256) throw problem('문서가 변경되었습니다. 색인 또는 카탈로그를 갱신하세요.', 409);
        return json({ id, title: item.title || item.name, path: relativePath, content: bytes.toString('utf8') });
      }
      if (req.method === 'POST' && url.pathname === '/api/tasks') {
        const input = await body(req);
        if(input.analysisId)desktopPolicy?.requireAnalysis();
        await ensureRuntime();
        input.analysis=await analysisReference(bank,input.analysisId);
        return json(await serial(async()=>{
          const {handoffRequestId,handoffEmployeeId,handoffAssignmentId,...fields}=input;
          if(handoffAssignmentId!==undefined && !handoffRequestId)throw problem('배정을 연결할 지시 준비 기록을 확인하세요.');
          const definitions=await workflowStore.get();
          const handoff=handoffRequestId?await organizationStore.handoff(handoffRequestId,fields.workflowId,handoffEmployeeId,handoffAssignmentId,definitions.revision):undefined;
          const flow=definitions.compiledWorkflows.find(item=>item.id===fields.workflowId);
          return store.create(fields,flow,handoff);
        }),201);
      }
      if(req.method==='PATCH'&&/^\/api\/workflows\/snc-[a-z0-9-]+$/.test(url.pathname)){
        const input=await body(req),id=url.pathname.split('/').pop();
        return json(await serial(async()=>{const result=await workflowStore.update(id,input);return {revision:result.revision,workflow:result.workflows.find(w=>w.id===id)};}));
      }
      if(req.method==='POST'&&url.pathname==='/api/workflows'){
        const input=await body(req);return json(await serial(()=>workflowStore.create(input)),201);
      }
      if (req.method === 'PATCH' && /^\/api\/tasks\/[a-f0-9-]+$/.test(url.pathname)) {
        const id = url.pathname.split('/').pop(); const input = await body(req);
        return json(await serial(() => store.update(id,input)));
      }
      if (req.method === 'GET' && /^\/api\/tasks\/[a-f0-9-]+\/history$/.test(url.pathname)) return json({events:await store.history(url.pathname.split('/')[3])});
      if (req.method === 'GET' && url.pathname === '/api/history-document') {
        const all=await tasks(),id=url.searchParams.get('id'),revision=Number(url.searchParams.get('revision'));
        const task=all.events.find(e=>e.taskId===id&&e.revision===revision)?.after||all.tasks.find(t=>t.id===id&&t.revision===revision);
        const snapshot=task?.skillSnapshot?.find(s=>s.id===url.searchParams.get('skill'));
        if(!snapshot)throw problem('해당 시점의 스킬 기록이 없습니다.',404);
        let content=snapshot.content;
        if(!content){
          const bytes=await readSkill(skillsRoot,snapshot.id).catch(()=>{throw problem('당시 원문을 복원할 수 없습니다.',409);});
          content=bytes.toString('utf8');
        }
        if(createHash('sha256').update(content).digest('hex')!==snapshot.sha256)throw problem('당시 원문을 복원할 수 없습니다. 보존된 해시만 확인할 수 있습니다.',409);
        return json({title:snapshot.name,content,sha256:snapshot.sha256,revision,path:`ai-data-bank 업무 ${id} · r${revision} · ${snapshot.id}`});
      }
      if (req.method === 'GET' && url.pathname === '/api/prompt') {
        const all = (await tasks()).tasks;
        const task = all.find(t => t.id === url.searchParams.get('id'));
        if (!task) throw problem('업무를 찾을 수 없습니다.', 404);
        await ensureRuntime();
        return json({ prompt: preparePrompt(task, (await workflowStore.get()).compiledWorkflows.find(w => w.id === task.workflowId), methodologyPrerequisites(task, all)) });
      }
      if (req.method === 'POST' && url.pathname === '/api/profiles') {
        const input = await body(req); const name = textField(input.name, '프로필 이름', 60);
        if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw problem('프로필 이름은 영문 소문자·숫자·하이픈을 사용하세요.');
        const args = ['profile', 'set', name, '--url', textField(input.url, 'URL', 500), '--account', textField(input.account, '계정', 100), '--user', textField(input.user, '사용자', 100)];
        if (input.namespace?.trim()) args.push('--namespace', textField(input.namespace, 'namespace', 300));
        if (input.apiKeyEnv?.trim()) args.push('--api-key-env', textField(input.apiKeyEnv, '키 환경변수', 100));
        return json(await serial(() => bankCommand(args)));
      }
      if (req.method === 'POST' && url.pathname === '/api/probe') {
        const input = await body(req); return json(await bankCommand(['doctor', '--profile', textField(input.profile, '프로필', 100)]));
      }
      if (url.pathname.startsWith('/api/')) throw problem('API를 찾을 수 없습니다.', 404);
      if (req.method !== 'GET') throw problem('페이지를 찾을 수 없습니다.', 404);
      const files = new Set(['index.html', 'app.js','organization.js','organization.css','typography.css','theme.css','console-view.mjs','console.css','monitoring-command.mjs','browser-view.mjs','file-changes-view.mjs','desktop-tools.css', 'graph3d.js', 'style.css', 'assets/snc-ui-variable.woff2','assets/snc-heading-variable.woff2','assets/snc-sans-regular.woff2', 'assets/snc-sans-bold.woff2', 'assets/snc-display.woff2', 'assets/snc-glass.webp']);
      const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      if (!files.has(name)) throw problem('파일을 찾을 수 없습니다.', 404);
      const data = await readFile(path.join(root, 'web', name));
      res.writeHead(200, { 'Content-Type': MIME[path.extname(name)] || 'application/octet-stream' }); res.end(data);
    } catch (error) { if (!res.headersSent) json({ error: error.status ? error.message : '처리 중 오류가 발생했습니다. 파일·설정을 확인하세요.',...(error.code?{code:error.code}:{}) }, error.status || 500); else res.end(); }
  };
  // Cache maintenance is independent of model execution and native sync.
  // This also keeps expiry active when an older sync worker is still running.
  let cacheMaintenanceRunning=false;
  const cacheTimer=setInterval(async()=>{
    if(cacheMaintenanceRunning)return;
    cacheMaintenanceRunning=true;
    try{if(await readJson(path.join(bank,'policies/cache.json'),null))await pythonTool(bank,'cache_engine.py',['--bank-root',bank,'maintain']);}catch{}finally{cacheMaintenanceRunning=false;}
  },45000);cacheTimer.unref();
  if (records) clearInterval(cacheTimer);
  let consoleClosed;
  const finishConsole=()=>{clearInterval(cacheTimer);return consoleClosed??=(commandConsole.close());};
  if(!testTransport)return {handleRequest,token,close:finishConsole,consoleState:commandConsole.portableState};
  const server=http.createServer(handleRequest);
  server.once('close',()=>{clearInterval(cacheTimer);void finishConsole().catch(()=>{});});
  const closeServer=server.close.bind(server);
  server.close=callback=>closeServer(error=>{void finishConsole().then(()=>callback?.(error),failure=>callback?.(failure));});
  return { server, listen: () => new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', () => resolve(server.address())); }) };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.error('웹 서버 실행은 종료되었습니다. npm start로 SNC 데스크톱 앱을 여세요.');
  process.exitCode = 1;
}
