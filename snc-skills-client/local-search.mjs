import {createHash} from 'node:crypto';
import {appendFile,chmod,mkdir,readFile,rename,rm,stat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defaultExpansions,fillVectors,openSearchIndex} from './search-index.mjs';
import {bundledVectors,createEmbedder} from './semantic.mjs';

export const clientRoot=fileURLToPath(new URL('./',import.meta.url));
export const knowledgeRoot=path.join(clientRoot,'knowledge');
const clientDirectory=path.resolve(clientRoot);
const packagedDirectory=path.resolve(path.dirname(process.execPath),'resources','app');
const packagedClient=process.platform==='win32'
  ? clientDirectory.toLowerCase()===packagedDirectory.toLowerCase()
  : clientDirectory===packagedDirectory;
export const defaultBank=()=>{
  if(!packagedClient){
    const bank=path.join(clientDirectory,'ai-data-bank');
    const sharedWindowsCheckout=process.platform==='linux' && process.env.WSL_DISTRO_NAME && /^\/mnt\/[a-z](?:\/|$)/iu.test(clientDirectory);
    return sharedWindowsCheckout ? path.join(bank,'linux') : bank;
  }
  const home=process.platform==='win32'
    ? process.env.LOCALAPPDATA || path.join(homedir(),'AppData','Local')
    : process.env.XDG_DATA_HOME || path.join(homedir(),'.local','share');
  return path.resolve(home,'SNC-Workspace-Client','ai-data-bank');
};
export const localBank=()=>{
  const configured=process.env.SNC_CLIENT_DATA_BANK;
  return configured ? path.resolve(packagedClient ? process.cwd() : clientDirectory,configured) : defaultBank();
};
const manifest=JSON.parse(await readFile(path.join(knowledgeRoot,'manifest.json'),'utf8'));
const byId=new Map(manifest.map(doc=>[doc.kind+':'+doc.id,doc]));
export async function localDocument(kind,id){
  const doc=byId.get(kind+':'+id);
  if(!doc)return null;
  const content=await readFile(path.join(knowledgeRoot,doc.path),'utf8');
  if(createHash('sha256').update(content).digest('hex')!==doc.sha256)throw new Error('로컬 지식 원문의 해시를 확인하세요.');
  return {...doc,content};
}

function privateDocuments(state){
  const documents=new Map();
  const add=(kind,id,title,record)=>{
    const key=createHash('sha256').update(kind+':'+id).digest('hex').slice(0,32);
    const content='# '+title+'\n\n'+JSON.stringify(record,null,2);
    documents.set(key,{id:key,title,kind:'record',content});
  };
  const {workflows,organization,tasks}=state.records;
  for(const workflow of workflows?.workflows??[])
    add('workflow',workflow.id,'업무 · '+workflow.name,{workflow,history:workflows.events?.filter(e=>e.workflowId===workflow.id)});
  for(const [kind,label] of [['projects','프로젝트'],['employees','직원']]){
    for(const item of organization?.[kind]??[])add(kind,item.id,label+' · '+item.name,item);
  }
  for(const event of organization?.events??[])
    add('organization-event',event.id,'조직 변경 · '+(event.after?.name??event.before?.name??event.type),event);
  for(const item of organization?.requests??[])
    add('command',item.id,'지시 준비 · '+item.targetName,item);
  for(const task of tasks?.tasks??[]){
    const compact=({skillSnapshot,workflowSnapshot,...value})=>value;
    add('task',task.id,'업무 이력 · '+task.title,{task:compact(task),history:tasks.events.filter(e=>e.taskId===task.id)
      .map(({after,...event})=>({...event,after:after&&compact(after)}))});
  }
  for(const session of state.console.sessions){
    const turns=state.console.turns.filter(t=>t.session===session.id&&t.status!=='RUNNING').map(turn=>({
      request:turn.request,output:turn.output,status:turn.status,attachments:JSON.parse(turn.attachments),
      evidence:JSON.parse(turn.context_evidence),started:turn.started,
    }));
    add('console',session.id,'대화 · '+session.title,{turns});
  }
  return documents;
}

// A record is stored as JSON; its preview is the first sentences inside it, not the braces around them.
export function recordAbstract(content,limit=180){
  const texts=[];
  const walk=value=>{
    if(texts.join(' ').length>limit)return;
    if(typeof value==='string'){if(/\s/u.test(value.trim())||/[^\x00-\x7f]/u.test(value))texts.push(value.replace(/\s+/gu,' ').trim());}
    else if(Array.isArray(value))value.forEach(walk);
    else if(value&&typeof value==='object')Object.values(value).forEach(walk);
  };
  try{walk(JSON.parse(content.slice(content.indexOf('\n\n')+2)));}catch{}
  const text=texts.join(' · ');
  return text.length>limit?text.slice(0,limit-1)+'…':text;
}

// Wiki, skills and this PC's own records are searched in one SQLite file (node:sqlite FTS5, see search-index.mjs)
// inside the app process: nothing to install, no worker process, no model. The old local OpenViking data
// (openviking-data, venv, models) is left alone; deleting it frees the disk space.
export function createLocalSearch(directory=localBank()){
  let index,starting,embedder;
  let state={status:'STARTING',indexed:0,total:manifest.length,semantic:'OFF'};
  // Meaning vectors are filled one scope at a time, in the background, after the word index is ready.
  let filling=Promise.resolve();
  const fill=(scope,documents)=>{
    filling=filling.then(async()=>{
      if(!embedder||!index)return;
      try{await fillVectors(index,scope,documents,embedder,await bundledVectors());}
      catch(error){void logError(error);}
    });
    return filling;
  };
  const privateIndex=new Map();
  async function logError(error){
    await appendFile(path.join(directory,'local-search.log'),new Date().toISOString()+' '+error.message+'\n',{mode:0o600}).catch(()=>{});
  }
  async function open(){
    await mkdir(directory,{recursive:true,mode:0o700});
    const file=path.join(directory,'search.db');
    try{index=openSearchIndex(file);}
    catch(error){
      // A damaged file is only an index: rebuild it from the bundled knowledge and the records.
      await logError(error);
      await Promise.all(['','-wal','-shm'].map(suffix=>rm(file+suffix,{force:true})));
      index=openSearchIndex(file);
    }
    // The file holds this account's own records; only this user may read it.
    await Promise.all(['','-wal','-shm'].map(suffix=>chmod(file+suffix,0o600).catch(()=>{})));
    state.status='INDEXING';
    const documents=[];
    for(const doc of manifest){
      const {content}=await localDocument(doc.kind,doc.id);
      documents.push({id:doc.kind+':'+doc.id,kind:doc.kind,title:doc.title,content,
        keywords:doc.id.replace(/^snc-/u,'').replaceAll('-',' '),asks:defaultExpansions()[doc.kind+':'+doc.id]});
    }
    index.replaceScope('public',documents);
    state.indexed=index.count('public');
    state.status='READY';
    for(const [account,records] of privateIndex)indexAccount(account,records);
    void startSemantic(documents);
  }
  // Meaning search (semantic.mjs) is optional: without the model, or with SNC_SEMANTIC=0, words only.
  async function startSemantic(documents){
    if(process.env.SNC_SEMANTIC==='0')return;
    state.semantic='LOADING';
    try{embedder=await createEmbedder();}
    catch(error){embedder=null;void logError(error);}
    if(!embedder||!index){state.semantic=embedder===null?'OFF':'ERROR';return;}
    await fill('public',documents);
    // Records indexed before the model was ready get their vectors now.
    for(const [account,records] of privateIndex)indexAccount(account,records);
    await filling;
    state.semantic='READY';
    state.vectors=index?.vectorCount('public')??0;
  }
  function indexAccount(account,documents){
    try{
      const list=[...documents.values()].map(({id,title,content})=>({id,kind:'record',title,content,abstract:recordAbstract(content)}));
      index.replaceScope('private:'+account,list);
      state.privateIndexError=false;
      void fill('private:'+account,list);
    }catch(error){state.privateIndexError=true;void logError(error);}
  }
  // Real searches and the result opened after them become an evaluation set (eval/search-eval.mjs --set log).
  // The file stays in this PC's bank (mode 600), holds public document ids only, and rolls over at 2MB.
  // SNC_SEARCH_LOG=0 turns it off.
  const logFile=path.join(directory,'search-log.jsonl');
  const recent=new Map();
  async function logSearch(entry){
    if(process.env.SNC_SEARCH_LOG==='0')return;
    try{
      if(((await stat(logFile).catch(()=>null))?.size??0)>2*1048576)await rename(logFile,logFile+'.1');
      await appendFile(logFile,JSON.stringify({t:new Date().toISOString(),...entry})+'\n',{mode:0o600});
    }catch(error){void logError(error);}
  }
  return {
    start(){return starting??=open().catch(error=>{state.status='INDEX_ERROR';void logError(error);});},
    status(){return {...state};},
    indexRecords(account,records){
      const documents=privateDocuments(records);
      privateIndex.set(account,documents);
      if(state.status==='READY')indexAccount(account,documents);
    },
    privateDocument(account,id){
      const record=privateIndex.get(account)?.get(id);
      return record&&{...record,path:'Client 데이터 뱅크 · '+record.title};
    },
    async search(query,account){
      if(state.status!=='READY')throw new Error('로컬 검색 색인을 준비하고 있습니다. 잠시 후 다시 검색하세요.');
      if(typeof query!=='string' || !query.trim() || query.length>500)throw new Error('검색어를 500자 이내로 입력하세요.');
      const scopes=['public',...(account&&privateIndex.get(account)?.size?['private:'+account]:[])];
      let vector;
      if(embedder&&state.semantic==='READY'){
        try{[vector]=await embedder.embed([query.trim()],'query');}catch(error){void logError(error);}
      }
      const shown=item=>item.scope==='public'?{id:item.id.slice(item.id.indexOf(':')+1),kind:item.kind,title:item.title}
        :{id:item.id,kind:'record',title:item.title};
      const results=index.search(query.trim(),scopes,10,{vector}).map(({scope,id,kind,title,abstract,score},rank)=>({
        ...(scope==='public'
          ? {uri:'snc-client/'+id.replace(':','/'),abstract,score,id:id.slice(id.indexOf(':')+1),kind,title}
          : {uri:'snc-client-private/'+id,abstract,score,id,kind:'record',title}),
        // The top results also name the documents that mean the most alike, to read next.
        related:rank<3&&vector?index.related(scope,id,scopes,3).map(shown):[]}));
      const searchId=randomUUID();
      recent.set(searchId,results.filter(r=>r.kind!=='record').map(r=>r.kind+':'+r.id));
      if(recent.size>200)recent.delete(recent.keys().next().value);
      await logSearch({search:searchId,q:query.trim(),results:recent.get(searchId)});
      return {results,searchId};
    },
    // The user opened a result of an earlier search: that document answered the question.
    async opened(searchId,kind,id){
      const ids=recent.get(searchId);
      if(!ids||kind==='record')return {logged:false};
      const doc=kind+':'+id;
      await logSearch({search:searchId,open:doc,rank:ids.indexOf(doc)+1||null});
      return {logged:true};
    },
    close(){index?.close();index=undefined;void embedder?.close();embedder=undefined;},
  };
}
