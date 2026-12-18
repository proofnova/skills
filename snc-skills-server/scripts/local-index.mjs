// The server's local search store: ai-data-bank (knowledge, skills, workflows, records) and each client's
// synchronized records in one SQLite file, <bank>/.local/search.db. It shares search-index.mjs with the
// desktop client (node:sqlite FTS5), so no OpenViking, Python worker or open port is needed. Meaning vectors
// (snc-skills-client/semantic.mjs, one thread, released when idle) are added in the background when the model
// is installed; without it, or with SNC_SEMANTIC=0, the search is words only.
// Python only lists the bank (bank.py snapshot), as the rest of the server already does.
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmod,mkdir,readdir,readFile,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defaultExpansions,fillVectors,openSearchIndex} from '../../snc-skills-client/search-index.mjs';
import {bundledVectors,createEmbedder} from '../../snc-skills-client/semantic.mjs';
import {atomicJson} from './model.mjs';
import {clientSkillsRoot} from './skill-source.mjs';

const CORE_ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const DEFAULT_BANK=path.resolve(CORE_ROOT,'../ai-data-bank');
const MAX_TEXT=512*1024;
const INTERVAL_MS=30000;
const FULL_PASS_MS=10*60*1000;

// Runs the bank scan (a Python process) only after something in the folder changed, instead of every 30 s.
// Each check lists the files' sizes and modification times (a few ms for a few hundred files; no file
// watchers, which on Linux cost one kernel watch per file and can exhaust the system limit). The list is
// taken again right after our own pass, so the files the scan itself rewrites do not count as changes.
// The search store (.local), Git's files and node_modules are left out; a full pass still runs every 10 min.
export function watchChanges(folder){
  let seen,last=0;
  async function fingerprint(){
    const hash=createHash('sha256');
    async function walk(dir){
      const entries=await readdir(dir,{withFileTypes:true}).catch(()=>[]);
      entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
      for(const entry of entries){
        if(entry.name==='.local'||entry.name==='.git'||entry.name==='node_modules')continue;
        const full=path.join(dir,entry.name);
        if(entry.isDirectory())await walk(full);
        else if(entry.isFile()){
          const info=await stat(full).catch(()=>null);
          if(info)hash.update(full+'\0'+info.size+'\0'+info.mtimeMs+'\n');
        }
      }
    }
    await walk(folder);
    return hash.digest('hex');
  }
  return {
    async due(now=Date.now()){
      if(!seen||now-last>=FULL_PASS_MS)return true;
      return await fingerprint()!==seen;
    },
    async pass(work){
      try{return await work();}
      finally{last=Date.now();seen=await fingerprint();}
    },
    close(){},
  };
}

const python=()=>process.env.SNC_PYTHON||(process.platform==='win32'?'python':'python3');
const busy=message=>/다른 bank 작업이 실행 중/u.test(message);

export function bankSnapshot(bank,{root=bank,tenant=false}={}){
  const args=['-X','utf8',path.join(bank,'scripts/bank.py'),'snapshot','--root',root,...(tenant?['--tenant-records']:[])];
  return new Promise((resolve,reject)=>{
    const child=spawn(python(),args,{cwd:bank,windowsHide:true,shell:false,
      env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8',SNC_SKILLS_SOURCE:clientSkillsRoot(CORE_ROOT)}});
    const out=[];let size=0;
    child.stdout.on('data',chunk=>{size+=chunk.length;if(size>64*1024*1024)child.kill();else out.push(chunk);});
    child.stderr.resume();
    child.once('error',()=>reject(Object.assign(new Error('Python 3.10 이상 실행기를 확인하세요. SNC_PYTHON으로 지정할 수 있습니다.'),{status:503})));
    child.once('close',code=>{
      let value;
      try{value=JSON.parse(Buffer.concat(out).toString('utf8'));}
      catch{return reject(Object.assign(new Error('ai-data-bank 목록을 읽지 못했습니다.'),{status:503}));}
      if(code!==0||value.status==='ERROR')return reject(Object.assign(new Error(value.message||'ai-data-bank 목록을 만들지 못했습니다.'),{status:503}));
      resolve(value);
    });
  });
}

// One model per server process, loaded on first use; null when it is not installed.
let embedding;
const embedderReady=()=>process.env.SNC_SEMANTIC==='0'?Promise.resolve(null):embedding??=createEmbedder().catch(()=>null);
const filling=new Map();
function fillLater(bank,index,scope,documents){
  const previous=filling.get(bank)??Promise.resolve();
  const next=previous.then(async()=>{
    const embedder=await embedderReady();
    if(embedder&&index.missingVectors(scope).length)await fillVectors(index,scope,documents,embedder,await bundledVectors());
  }).catch(()=>{});
  filling.set(bank,next);
  return next;
}

const stores=new Map();
async function store(bank){
  if(!stores.has(bank))stores.set(bank,(async()=>{
    const file=path.join(bank,'.local','search.db');
    await mkdir(path.dirname(file),{recursive:true,mode:0o700});
    let index;
    try{index=openSearchIndex(file);}
    catch{
      // Only an index: rebuilt from the bank on the next pass.
      await Promise.all(['','-wal','-shm'].map(suffix=>rm(file+suffix,{force:true})));
      index=openSearchIndex(file);
    }
    await Promise.all(['','-wal','-shm'].map(suffix=>chmod(file+suffix,0o600).catch(()=>{})));
    return {file,index};
  })().catch(error=>{stores.delete(bank);throw error;}));
  return stores.get(bank);
}

// Indexes one bank (or a client's bank under `root`) into the host bank's store as `scope`.
export async function indexBank({bank=DEFAULT_BANK,root=bank,scope='bank',tenant=false}={}){
  bank=path.resolve(bank);
  const snapshot=await bankSnapshot(bank,{root:path.resolve(root),tenant});
  const documents=[];
  // Bank records that are the client's bundled Wiki and skills reuse their expected requests.
  const asks=defaultExpansions();
  for(const record of snapshot.records){
    const content=(await readFile(record.file,'utf8')).slice(0,MAX_TEXT);
    documents.push({id:record.id,kind:record.kind,title:record.title,content,
      keywords:[record.domain,record.kind,record.id.replace(/^snc-/u,'').replaceAll('-',' ')].filter(Boolean).join(' '),
      asks:asks[record.kind+':'+record.id]});
  }
  const {index}=await store(bank);
  const changed=index.replaceScope(scope,documents);
  void fillLater(bank,index,scope,documents);
  return {counts:snapshot.counts,records:documents.length,changed};
}

export async function searchBank(query,{bank=DEFAULT_BANK,scopes=['bank'],limit=10}={}){
  if(typeof query!=='string'||!query.trim()||query.length>500)throw Object.assign(new Error('검색어를 500자 이내로 입력하세요.'),{status:400});
  const {index}=await store(path.resolve(bank));
  let vector;
  const embedder=await embedderReady();
  if(embedder)try{[vector]=await embedder.embed([query.trim()],'query');}catch{}
  return index.search(query.trim(),scopes,limit,{vector}).map(({scope,id,kind,title,abstract,score})=>({scope,id,kind,title,abstract,score}));
}

async function refreshBank(bank){
  const status=path.join(bank,'.local','sync-status.json');
  const previous=await readFile(status,'utf8').then(JSON.parse,()=>({}));
  const checkedAt=new Date().toISOString();
  try{
    const result=await indexBank({bank});
    const value={status:'READY',store:'sqlite',checkedAt,lastSuccess:checkedAt,pending:0,counts:result.counts,
      records:result.records,completed:result.changed};
    await atomicJson(status,value);
    return value;
  }catch(error){
    if(busy(error.message)&&previous.status==='READY')return previous;
    const value={status:'ERROR',store:'sqlite',checkedAt,message:error.message,lastSuccess:previous.lastSuccess};
    await atomicJson(status,value);
    return value;
  }
}

// Replaces the old "start OpenViking and wait until it answers" gate: the first pass indexes the bank, later
// passes run in the background every 30 s and re-index only what changed. The index is a search aid, so a
// failed pass is reported in sync-status.json instead of blocking the server.
const running=new Map();
export function ensureLocalIndex(options={}){
  const bank=path.resolve(options.bank||process.env.SNC_DATA_BANK||DEFAULT_BANK);
  if(!running.has(bank)){
    const changes=watchChanges(bank);
    let pass=changes.pass(()=>refreshBank(bank));
    const timer=setInterval(()=>{
      pass=pass.then(async()=>{if(await changes.due())return changes.pass(()=>refreshBank(bank));});
    },options.interval??INTERVAL_MS);
    timer.unref();
    running.set(bank,{first:pass,timer,changes,last:()=>pass});
  }
  return running.get(bank).first.then(result=>({...result,url:undefined,file:path.join(bank,'.local','search.db')}));
}

export async function stopLocalIndex(bank){
  const entry=running.get(path.resolve(bank));
  if(!entry)return;
  clearInterval(entry.timer);
  entry.changes.close();
  running.delete(path.resolve(bank));
  await entry.last().catch(()=>{});
  await filling.get(path.resolve(bank));
  filling.delete(path.resolve(bank));
  const opened=await stores.get(path.resolve(bank))?.catch(()=>null);
  stores.delete(path.resolve(bank));
  opened?.index.close();
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [command,...rest]=process.argv.slice(2);
  const options={};
  const words=[];
  for(let i=0;i<rest.length;i++){
    if(rest[i]==='--bank')options.bank=rest[++i];
    else if(rest[i]==='--tenant')options.tenant=rest[++i];
    else words.push(rest[i]);
  }
  try{
    const bank=path.resolve(options.bank||process.env.SNC_DATA_BANK||DEFAULT_BANK);
    if(command==='sync')console.log(JSON.stringify(await indexBank({bank}),null,2));
    else if(command==='search'){
      const scopes=['bank',...(options.tenant?['tenant:'+options.tenant]:[])];
      console.log(JSON.stringify({results:await searchBank(words.join(' '),{bank,scopes})},null,2));
    }else throw new Error('사용법: node scripts/local-index.mjs sync|search "검색어" [--bank 경로] [--tenant 라이선스ID]');
    const opened=await stores.get(bank)?.catch(()=>null);
    opened?.index.close();
  }catch(error){console.error(error.message);process.exitCode=1;}
}
