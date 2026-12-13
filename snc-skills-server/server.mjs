import {createServer as http} from 'node:http';
import {createServer as https} from 'node:https';
import {createHash} from 'node:crypto';
import {copyFile,lstat,mkdir,mkdtemp,readFile,readdir,realpath,rm,rmdir,unlink,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {Readable} from 'node:stream';
import {clientSkillsRoot,openSkillSource} from './scripts/skill-source.mjs';
import {createDashboard} from './scripts/server.mjs';
import {ensureLocalIndex,indexBank,watchChanges} from './scripts/local-index.mjs';
import {atomicJson,problem} from './scripts/model.mjs';
import {consoleSendLimit} from './scripts/console-images.mjs';
import {qualityModes} from './scripts/quality-harness.mjs';
import {createMonitoringSearch} from './scripts/monitoring-search.mjs';
import {authenticate,dataBank,root} from './access.mjs';
import {clientRequest,createClientCommands,legacyRecords} from './client-records.mjs';

const host='127.0.0.1:0';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const fileName=/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,111}\.(txt|md|json|csv|js|mjs|ts|tsx|jsx|css|html|py|java|go|rs|sql|xml|ya?ml|toml|ini|sh|ps1)$/iu;
const routes={
  GET:[/^\/api\/(?:snapshot|organization|document|history-document|prompt|monitoring\/sources)$/u,/^\/api\/tasks\/[a-f0-9-]{36}\/history$/u],
  POST:[/^\/api\/(?:tasks|workflows|projects|employees|commands|monitoring\/search)$/u,/^\/api\/console\/(?:sessions|session|create-session|edit-session|delete-session|favorite-session|send|cancel|turn-progress|plan-integration|model-result|route)$/u],
  PATCH:[/^\/api\/tasks\/[a-f0-9-]{36}$/u,/^\/api\/workflows\/snc-[a-z0-9-]+$/u],
  DELETE:[/^\/api\/(?:employees|projects)\/[a-z0-9-]+$/u],
};
const readJson=async file=>JSON.parse(await readFile(file,'utf8'));

async function copyPublicKnowledge(bank,destination){
  const read=relative=>readJson(path.join(bank,relative));
  const write=(relative,value)=>atomicJson(path.join(destination,relative),value);
  const index=await read('index.json');
  const documents=index.documents.filter(doc=>doc.visibility==='public' &&
    /^knowledge\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.md$/u.test(doc.path));
  const publicIds=new Set(documents.map(doc=>doc.id));
  const knowledgeRoot=await realpath(path.join(bank,'knowledge'));
  for(const doc of documents){
    const source=await realpath(path.join(bank,doc.path));
    if(!source.startsWith(knowledgeRoot+path.sep))throw new Error('공개 Wiki 문서 경로가 유효하지 않습니다.');
    const target=path.join(destination,doc.path);
    await mkdir(path.dirname(target),{recursive:true,mode:0o700});
    await copyFile(source,target);
  }
  const wiki=await read('wiki/index.json');
  const graph=await read('wiki/graph.json');
  const eligible=new Set(graph.nodes.filter(node=>node.kind==='knowledge' && publicIds.has(node.refId)).map(node=>node.id));
  const adjacent=new Set(eligible);
  for(const edge of graph.edges){
    if(eligible.has(edge.source))adjacent.add(edge.target);
    if(eligible.has(edge.target))adjacent.add(edge.source);
  }
  graph.nodes=graph.nodes.filter(node=>node.kind==='knowledge'?eligible.has(node.id):adjacent.has(node.id));
  const visible=new Set(graph.nodes.map(node=>node.id));
  graph.edges=graph.edges.filter(edge=>visible.has(edge.source) && visible.has(edge.target));
  await mkdir(path.join(destination,'wiki'),{recursive:true,mode:0o700});
  await write('index.json',{schemaVersion:1,documents});
  await write('wiki/index.json',{schemaVersion:1,ownerSkill:wiki.ownerSkill,root:wiki.root,documents:wiki.documents.filter(doc=>publicIds.has(doc.id))});
  await write('wiki/graph.json',graph);
}

function callCore(core,method,url,token,body){
  return new Promise((resolve,reject)=>{
    const request=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);
    Object.assign(request,{method,url,headers:{host,origin:'http://'+host,'x-snc-token':token}});
    const response={
      status:200, headersSent:false,
      setHeader(){},
      writeHead(status){this.status=status;this.headersSent=true;},
      end(value){
        try{resolve({status:this.status,value:JSON.parse(value)});}
        catch(error){reject(error);}
      },
    };
    core.handleRequest(request,response).catch(reject);
  });
}

// What a Client may do on the server. The personal setup (start-with-client: server and app together on one
// computer, for that computer's user) holds nothing back as an administrator feature. A shared server keeps each
// Client to its own workspace.
const localPolicy={canAnalyze:()=>true,canRead:()=>true,canReadAsStandard:()=>true,canBrowse:()=>true,
  requireAnalysis(){},requireWrite(){},requireRead(){}};
export function clientPolicy(workspace,local){
  if(local)return localPolicy;
  const deny=()=>{throw problem('관리자 기능은 서버에서만 실행할 수 있습니다.',403);};
  const canRead=file=>file===workspace || file.startsWith(workspace+path.sep);
  return {canAnalyze:()=>false,canRead,canReadAsStandard:canRead,canBrowse:canRead,
    requireAnalysis:deny,requireWrite:deny,requireRead(file){if(!canRead(file))deny();}};
}

async function createTenant(bank,id,runtime,provider,local){
  const tenant=path.join(bank,'runtime/client-tenants',id);
  const workspace=path.join(tenant,'workspace');
  const destination=path.join(tenant,'bank');
  await mkdir(workspace,{recursive:true,mode:0o700});
  await copyPublicKnowledge(bank,destination);
  const desktopPolicy=clientPolicy(workspace,local);
  const core=await createDashboard({
    root,bank:destination,state:path.join(destination,'runtime'),
    runtime,desktopPolicy,monitoring:createMonitoringSearch({bank,account:id}),consoleOptions:{workspace,workspaceOnly:true,managedProvider:provider},
  });
  return {core,workspace};
}

async function body(req,limit=640000){
  const chunks=[];
  let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>limit)throw problem('요청 크기 한도를 넘었습니다.',413);
    chunks.push(chunk);
  }
  try{
    const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!value || typeof value!=='object' || Array.isArray(value))throw new Error();
    return value;
  }catch{throw problem('올바른 JSON 요청이 필요합니다.',400);}
}

async function send(tenant,url,token,input){
  const {uploads=[],...data}=input;
  if(typeof data.turnId!=='string' || !uuid.test(data.turnId) || !Array.isArray(uploads) || uploads.length>4 ||
      !Array.isArray(data.files) || uploads.length!==data.files.length ||
      uploads.some((upload,index)=>!upload || typeof upload.name!=='string' ||
        upload.name!==data.files[index] || !fileName.test(upload.name) ||
        typeof upload.text!=='string' || upload.text.includes('\0') ||
        Buffer.byteLength(upload.text)>24000) ||
      new Set(uploads.map(upload=>upload.name.toLowerCase())).size!==uploads.length)
    throw problem('첨부 파일은 UTF-8 텍스트 4개까지, 파일당 24KB까지 선택할 수 있습니다.',400);
  if(!uploads.length)return callCore(tenant.core,'POST',url,token,data);
  const digest=createHash('sha256').update(JSON.stringify(uploads.map(({name,text})=>[name,text]))).digest('hex').slice(0,32);
  const relative='upload-'+data.turnId+'-'+digest;
  const folder=path.join(tenant.workspace,relative);
  const written=[];
  try{
    await mkdir(folder,{recursive:true,mode:0o700});
    if(!(await lstat(folder)).isDirectory() || await realpath(folder)!==folder)
      throw problem('첨부 파일 저장 범위를 확인하세요.',403);
    for(const {name,text} of uploads){
      const file=path.join(folder,name);
      await writeFile(file,text,{flag:'wx',mode:0o600});
      written.push(file);
    }
    data.files=uploads.map(({name})=>relative+'/'+name);
    return await callCore(tenant.core,'POST',url,token,data);
  }catch(error){
    if(error.code==='EEXIST')throw problem('이 요청의 첨부를 처리하고 있습니다.',409);
    throw error;
  }finally{
    await Promise.all(written.map(file=>unlink(file).catch(()=>{})));
    await rmdir(folder).catch(()=>{});
  }
}

function publicResponse(url,result){
  const {value}=result;
  if(result.status>=400){
    if(!/^(?:CONSOLE_[A-Z_]+|REVISION_CONFLICT|COMMAND_TARGET_[A-Z_]+)$/u.test(value.code||''))delete value.code;
    if(result.status>=500)value.error='서버에서 요청을 처리할 수 없습니다. 관리자에게 문의하세요.';
  }else if(url==='/api/snapshot'){
    delete value.paths;
    delete value.profiles;
    delete value.sync;
  }else if(url.startsWith('/api/console/')){
    delete value.folder;
    delete value.workspace;
    for(const session of value.sessions||[])delete session.folder;
    for(const turn of value.turns||[]){
      turn.attachments=turn.attachments?.map(name=>name.slice(name.lastIndexOf('/')+1));
      delete turn.context_evidence;
      if(turn.contextEvidence){
        delete turn.contextEvidence.endpoint;
        for(const file of turn.contextEvidence.files||[])file.path=path.posix.basename(file.path);
      }
    }
  }
  return result;
}

// Each client's records are indexed into the host bank's local search store (scope tenant:<license ID>).
function syncRecords(bank){
  let stopped=false,pending;
  // Only after a client pushed records (or every 10 minutes), not every 45 s.
  const changes=watchChanges(path.join(bank,'runtime'));
  async function tick(){
    const entries=await readdir(path.join(bank,'runtime/client-tenants'),{withFileTypes:true})
      .catch(error=>{if(error.code==='ENOENT')return [];throw error;});
    for(const entry of entries){
      if(stopped)return;
      if(!entry.isDirectory() || !uuid.test(entry.name))continue;
      const target=path.join(bank,'runtime/client-tenants',entry.name,'bank');
      // A tenant bank must be the real directory, not a link to somewhere else.
      if(await realpath(target).catch(()=>null)!==target)continue;
      const status=path.join(target,'.local','sync-status.json');
      const checkedAt=new Date().toISOString();
      try{
        const result=await indexBank({bank,root:target,scope:'tenant:'+entry.name,tenant:true});
        await atomicJson(status,{status:'READY',store:'sqlite',checkedAt,completed:result.changed,records:result.records,scope:'tenant:'+entry.name});
      }catch(error){
        await atomicJson(status,{status:'ERROR',store:'sqlite',checkedAt,message:error.message}).catch(()=>{});
      }
    }
  }
  const timer=setInterval(()=>{
    if(pending)return;
    pending=changes.due().then(due=>due?changes.pass(tick):undefined).catch(error=>console.error('SNC 로컬 검색 동기화 오류',error.code||error.name))
      .finally(()=>{pending=undefined;});
  },45000);
  timer.unref();
  return async()=>{
    stopped=true;
    clearInterval(timer);
    changes.close();
    await pending;
  };
}

export async function startServer({bank=dataBank,bind='127.0.0.1',port=8897,tls,runtime=()=>ensureLocalIndex({bank}),provider,licenseRoot=root,sync=false,legacyStorage=false,personal=false}={}){
  if(bind!=='127.0.0.1' && !tls)throw new Error('외부 연결에는 TLS 인증서와 개인키가 필요합니다.');
  if(!Number.isInteger(port) || port<0 || port>65535)throw new Error('서버 포트를 확인하세요.');
  bank=await realpath(bank);
  await openSkillSource(clientSkillsRoot(root));
  await runtime();
  const tenants=new Map();
  // Only the public catalog is materialized here; Client requests use in-memory records and SQLite.
  const publicBank=await mkdtemp(path.join(tmpdir(),'snc-public-'));
  try{await copyPublicKnowledge(bank,publicBank);}
  catch(error){await rm(publicBank,{recursive:true,force:true});throw error;}
  const workspace=path.join(publicBank,'workspace');
  await mkdir(workspace,{mode:0o700});
  // Only for a loopback server: a personal setup must not be reachable from other computers.
  const local=personal && bind==='127.0.0.1';
  const desktopPolicy=clientPolicy(workspace,local);
  const commands=createClientCommands({callCore,publicResponse,async createCore(id,records,memoryState,localProvider){
    const core=await createDashboard({root,bank:publicBank,runtime,desktopPolicy,records,
      monitoring:createMonitoringSearch({bank,account:id}),consoleOptions:{workspace,workspaceOnly:true,managedProvider:provider,memoryState,localProvider}});
    try{
      // The dashboard token stays inside the server; the external request is license-authenticated.
      return {core,token:core.token};
    }catch(error){await core.close();throw error;}
  }});
  const handle=async(req,res)=>{
    const json=(status,value)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(JSON.stringify(value));
    };
    try{
      if(!req.url?.startsWith('/api/'))return json(404,{error:'API를 찾을 수 없습니다.'});
      const url=new URL(req.url,'http://'+host);
      const clientRoutes={ '/api/client/authorize':'GET', '/api/client/import':'GET', '/api/client/command':'POST', '/api/client/ack':'POST' };
      if(clientRoutes[url.pathname]!==req.method && !routes[req.method]?.some(pattern=>pattern.test(url.pathname)))
        return json(404,{error:'API를 찾을 수 없습니다.'});
      if(req.headers.origin || req.headers['sec-fetch-site'] || req.headers['x-snc-client']!=='1')
        return json(403,{error:'SNC 데스크톱 클라이언트에서 접속하세요.'});
      let claims;
      try{claims=await authenticate(bank,req.headers.authorization,licenseRoot);}
      catch{return json(401,{error:'서버에 등록된 유효한 일반 라이선스가 필요합니다.'});}
      if(url.pathname==='/api/client/authorize')return json(200,{storage:'client',licenseId:claims.id});
      if(url.pathname==='/api/client/ack')return json(200,await commands.acknowledge(claims.id,await body(req,10000)));
      if(url.pathname==='/api/client/import')return json(200,await legacyRecords(bank,claims.id));
      if(url.pathname==='/api/client/command'){
        const result=await commands.request(claims.id,clientRequest(await body(req,64*1024*1024),routes));
        return json(result.status,result.value);
      }
      if(!legacyStorage)return json(426,{error:'Client PC에 저장하는 SNC Workspace Client로 업데이트하세요.'});

      let tenant=tenants.get(claims.id);
      if(!tenant){
        tenant=createTenant(bank,claims.id,runtime,provider,local);
        tenants.set(claims.id,tenant);
        tenant.catch(()=>tenants.delete(claims.id));
      }
      const current=await tenant;
      const token=req.headers['x-snc-token'];
      const isConsoleSend=url.pathname==='/api/console/send';
      const input=req.method==='GET'?undefined:await body(req,isConsoleSend?consoleSendLimit:url.pathname==='/api/monitoring/search'?4096:undefined);
      if(input && (url.pathname==='/api/console/create-session' || url.pathname==='/api/console/edit-session'))
        delete input.folder;
      if(isConsoleSend && token!==current.token){
        // A request must authenticate to the core before an attachment is staged.
        const snapshot=await callCore(current.core,'GET','/api/snapshot');
        current.token=snapshot.value.token;
        if(token!==current.token)throw problem('현재 대시보드에서 다시 요청하세요.',403);
      }
      const result=isConsoleSend
        ?await send(current,url.pathname,token,input)
        :await callCore(current.core,req.method,url.pathname+url.search,token,input);
      const safe=publicResponse(url.pathname,result);
      if(url.pathname==='/api/snapshot' && safe.status===200)current.token=safe.value.token;
      json(safe.status,safe.value);
    }catch(error){
      if(!res.destroyed)json(error.status||500,{error:error.status?error.message:'서버에서 요청을 처리할 수 없습니다. 관리자에게 문의하세요.'});
      if(!error.status)console.error('SNC 서버 요청 오류',error.code||error.name);
    }
  };
  const server=tls?https(tls,handle):http(handle);
  server.requestTimeout=15000;
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(port,bind,()=>{server.off('error',reject);resolve();});
  });
  const stopSync=sync && legacyStorage?syncRecords(bank):undefined;
  return {address:server.address(),async close(){
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    const opened=await Promise.allSettled(tenants.values());
    await Promise.all(opened.filter(item=>item.status==='fulfilled').map(item=>item.value.core.close()));
    await stopSync?.();
    await commands.close();
    await rm(publicBank,{recursive:true,force:true});
  }};
}

export function configuredProvider(env=process.env){
  const {SNC_PROVIDER_URL,SNC_PROVIDER_MODEL,SNC_PROVIDER_KEY,SNC_PROVIDER_WIRE_API,SNC_PROVIDER_QUALITY,SNC_PROVIDER_REVIEW_MODEL}=env;
  if(SNC_PROVIDER_QUALITY&&!qualityModes.includes(SNC_PROVIDER_QUALITY))
    throw new Error('SNC_PROVIDER_QUALITY는 '+qualityModes.join(', ')+' 중 하나입니다.');
  if(Boolean(SNC_PROVIDER_URL)!==Boolean(SNC_PROVIDER_MODEL) || (SNC_PROVIDER_KEY && !SNC_PROVIDER_URL))
    throw new Error('서버 모델 URL과 모델 이름을 함께 지정하세요.');
  if(SNC_PROVIDER_URL)return {baseUrl:SNC_PROVIDER_URL,model:SNC_PROVIDER_MODEL,
    apiKey:SNC_PROVIDER_KEY||'',wire_api:SNC_PROVIDER_WIRE_API||'responses',...(SNC_PROVIDER_QUALITY?{quality:SNC_PROVIDER_QUALITY}:{}),...(SNC_PROVIDER_REVIEW_MODEL?{reviewModel:SNC_PROVIDER_REVIEW_MODEL}:{})};
}

export async function configuredServer(env=process.env){
  const {SNC_BIND,SNC_PORT,SNC_TLS_CERT,SNC_TLS_KEY}=env;
  if(Boolean(SNC_TLS_CERT)!==Boolean(SNC_TLS_KEY))throw new Error('TLS 인증서와 개인키 경로를 모두 지정하세요.');
  const tls=SNC_TLS_CERT?{cert:await readFile(SNC_TLS_CERT),key:await readFile(SNC_TLS_KEY)}:undefined;
  return {bind:SNC_BIND,port:SNC_PORT===undefined?undefined:Number(SNC_PORT),tls,provider:configuredProvider(env)};
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const server=await startServer({...await configuredServer()});
    console.log('SNC API 준비 완료',server.address.address,server.address.port);
    const stop=()=>void server.close().catch(()=>{process.exitCode=1;});
    process.once('SIGINT',stop);
    process.once('SIGTERM',stop);
  }catch(error){console.error(error.message);process.exitCode=1;}
}
