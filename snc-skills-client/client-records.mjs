import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readdir,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {commandHistoryDetail,commandHistoryRows,workHistoryDetail,workHistoryLifetime,workHistoryRows} from './command-history.mjs';

const initialConsole=()=>({sessions:[],turns:[],turn_dispatch:[]});
const readOptional=file=>readFile(file,'utf8').then(JSON.parse).catch(error=>{
  if(error.code!=='ENOENT')throw error;
  return undefined;
});
async function save(file,value){
  const tmp=file+'.'+randomUUID()+'.tmp';
  try{
    await writeFile(tmp,JSON.stringify(value),{flag:'wx',mode:0o600});
    await rename(tmp,file);
  }finally{await unlink(tmp).catch(()=>{});}
}
const upsert=(rows,changes)=>[...new Map([...rows,...changes].map(row=>[row.id,row])).values()];
const taskId=/^\/api\/tasks\/([a-f0-9-]{36})(?:\/history)?$/u;
const profileName=/^[a-f0-9]{64}$/u;
const methodologyProjectId='snc-project-methodology';

export function pruneWorkHistory(history,now=Date.now()){
  if(!Array.isArray(history?.tasks)||!Array.isArray(history.events))return history;
  const cutoff=now-workHistoryLifetime;
  const retained=(...dates)=>{
    const timestamp=dates.map(date=>typeof date==='string'?Date.parse(date):NaN).find(Number.isFinite);
    return timestamp===undefined||timestamp>cutoff;
  };
  const tasks=history.tasks.filter(task=>retained(task.updatedAt,task.createdAt));
  const ids=new Set(tasks.map(task=>task.id));
  const events=history.events.filter(event=>ids.has(event.taskId)&&retained(event.at,event.after?.updatedAt,event.after?.createdAt));
  return tasks.length===history.tasks.length&&events.length===history.events.length?history:{...history,tasks,events};
}

function recordsFor(state,route,method,input){
  const {pathname,searchParams}=new URL(route,'http://localhost');
  const {workflows,organization,tasks}=state;
  if(pathname==='/api/snapshot')return {workflows,organization,tasks};
  if(/^\/api\/(?:projects|employees|commands|organization)(?:\/|$)/u.test(pathname))return {workflows,organization};
  if(/^\/api\/workflows(?:\/|$)/u.test(pathname))return {workflows};
  if(pathname==='/api/tasks'){
    const handoff=method==='POST'&&organization?.requests.find(request=>request.id===input?.handoffRequestId);
    const related=handoff?.kind==='project' && handoff.targetId===methodologyProjectId && tasks ? {
      schemaVersion:tasks.schemaVersion,
      tasks:tasks.tasks.filter(task=>task.handoff?.requestId===handoff.id && task.handoff.project?.id===methodologyProjectId),
      events:[],
    } : undefined;
    return {workflows,organization:handoff?{...organization,events:[],requests:[handoff]}:undefined,tasks:related};
  }
  const selected=taskId.exec(pathname)?.[1]??(pathname==='/api/history-document'||pathname==='/api/prompt'?searchParams.get('id'):null);
  if(selected && tasks){
    const target=tasks.tasks.find(task=>task.id===selected);
    const routeNeedsPeers=method==='PATCH'||pathname==='/api/prompt';
    const linked=routeNeedsPeers && target?.handoff?.project?.id===methodologyProjectId && target.handoff.assignment;
    return {workflows,tasks:{schemaVersion:tasks.schemaVersion,
      tasks:tasks.tasks.filter(task=>task.id===selected || (linked && task.handoff?.requestId===target.handoff.requestId && task.handoff.project?.id===methodologyProjectId)),
      events:method==='PATCH'?[]:tasks.events.filter(event=>event.taskId===selected)}};
  }
  if(pathname==='/api/console/create-session'||pathname==='/api/console/send')
    return {workflows:workflows&&{...workflows,events:[],compiledWorkflows:undefined},
      // Organization-level events stay: the server's start-up upgrades look for them.
      organization:organization&&{...organization,requests:[],events:organization.events.filter(event=>event.type?.startsWith('organization.'))}};
  return {};
}

// The session list (command prompt, 업무·직원·프로젝트 pages) is read a page at a time as it is scrolled down: newest
// first (starred ones on top), as the server orders it. Only that page (and one more row, so the server can tell a next
// page exists) goes with the request, not every session of the account.
export const sessionListSize=30;
export function sessionListPage(rows,{target=null,cursor=null}={}){
  const order=(a,b)=>Number(b.favorite)-Number(a.favorite)||Number(b.updated)-Number(a.updated)||(a.id<b.id?1:a.id>b.id?-1:0);
  const after=row=>!cursor||Number(row.favorite)<Number(cursor.favorite)||(Number(row.favorite)===Number(cursor.favorite)&&
    (Number(row.updated)<cursor.updated||(Number(row.updated)===cursor.updated&&row.id<cursor.id)));
  return rows.filter(row=>{
    if(Number(row.archived))return false;
    if(!target)return true;
    const value=typeof row.target==='string'?JSON.parse(row.target):row.target;
    return value?.id===target.id && value?.type===target.type;
  }).filter(after).sort(order).slice(0,sessionListSize+1);
}

function consoleFor(all,action,input){
  if(!action)return {};
  const id=input.sessionId||input.id;
  if(action==='sessions')return {sessions:sessionListPage(all.sessions,input)};
  const sessions=action==='create-session'?[]:all.sessions.filter(row=>row.id===id);
  if(action==='create-session')return {sessionCount:all.sessions.length};
  const turns=all.turns.filter(turn=>turn.session===id);
  if(action==='send'){
    // Another session's running request does not block this one; the server keeps one per session.
    const history=turns.filter(turn=>turn.status==='COMPLETED'&&turn.provider!=='local-script').slice(-8);
    const required=new Set([...history.map(turn=>turn.id),input.turnId]);
    return {sessions,turns:turns.filter(turn=>required.has(turn.id)||turn.status==='RUNNING'),turnCount:turns.length};
  }
  const required=new Set(turns.map(turn=>turn.id));
  return {sessions,turns,turn_dispatch:all.turn_dispatch.filter(row=>required.has(row.id))};
}
// page {limit, before}: only the newest `limit` turns (those before the turn `before`) are read and sent, with
// turnsBefore: how many older turns were left out — a long session opens with its last part, and its older turns are
// read as it is scrolled up (as the SNC server's console answers it). Without a limit: every turn, no turnsBefore.
export function sessionPage(rows,{limit,before}={}){
  const size=Number.isSafeInteger(limit)&&limit>0?Math.min(limit,500):null;
  if(!size)return {rows};
  const at=typeof before==='string'?rows.findIndex(row=>row.id===before):rows.length;
  // A turn `before` that is not (or no longer) there: nothing older to give.
  const end=at<0?0:at, turnsBefore=Math.max(0,end-size);
  return {rows:rows.slice(turnsBefore,end),turnsBefore};
}
function localSession(console,id,progress,page){
  const {target,archived,favorite,...session}=console.sessions.find(row=>row.id===id);
  const {rows,turnsBefore}=sessionPage(console.turns.filter(turn=>turn.session===id),page);
  const shown=new Set(rows.map(row=>row.id));
  const dispatches=new Map(console.turn_dispatch.filter(item=>shown.has(item.id)).map(item=>[item.id,item]));
  return {...session,target:JSON.parse(target),archived:Boolean(archived),favorite:Boolean(favorite),
    turns:rows.map(row=>{
      const {session,expires,attachments,skills,source_files,context_evidence,route,usage,...turn}=row;
      const dispatch=dispatches.get(row.id);
      return {...turn,attachments:JSON.parse(attachments),skills:JSON.parse(skills),source_files:JSON.parse(source_files),
        contextEvidence:JSON.parse(context_evidence),route:JSON.parse(route),usage:JSON.parse(usage),
        attempts:dispatch?.attempts??null,retryAt:dispatch?.retry_at??null,progress:progress?.get(row.id)??null};
    }),...(turnsBefore===undefined?{}:{turnsBefore})};
}
function apply(state,route,method,payload){
  const pathname=route.split('?')[0], records=payload.records??{};
  let changed=false;
  if(!pathname.startsWith('/api/console/')){
    if(records.workflows){state.records.workflows=records.workflows;changed=true;}
    if(records.organization){state.records.organization=records.organization;changed=true;}
    if(records.tasks && (pathname==='/api/snapshot'||method!=='GET')){
      const old=state.records.tasks;
      const created=pathname==='/api/tasks' && method==='POST' && payload.result?.task?.id;
      state.records.tasks=old&&pathname!=='/api/snapshot'?{
        ...old,tasks:created?[...records.tasks.tasks.filter(task=>task.id===created),...old.tasks]:upsert(old.tasks,records.tasks.tasks),events:upsert(old.events,records.tasks.events),
      }:records.tasks;
      changed=true;
    }
  }
  const action=pathname.split('/')[3];
  if(payload.console && !['sessions','turn-progress'].includes(action)){
    const current=state.console;
    if(action==='delete-session'){
      const id=payload.result.id;
      const removed=new Set(current.turns.filter(turn=>turn.session===id).map(turn=>turn.id));
      current.sessions=current.sessions.filter(session=>session.id!==id);
      current.turns=current.turns.filter(turn=>turn.session!==id);
      current.turn_dispatch=current.turn_dispatch.filter(row=>!removed.has(row.id));
    }else{
      current.sessions=upsert(current.sessions,payload.console.sessions??[]);
      current.turns=upsert(current.turns,payload.console.turns??[]);
      current.turn_dispatch=upsert(current.turn_dispatch,payload.console.turn_dispatch??[]);
    }
    changed=true;
  }
  return changed;
}

// Answers come from Codex (work-agent.mjs); the records only keep the server's console state, with no model of their own.
// directory: where the records are kept — the app's user profile, which updating the app's files never touches.
// legacy: folders that kept them before (the app folder's ai-data-bank); records found there move here once.
// Both may be functions (the app's folders are known only once it has started).
export function createClientRecords({directory,legacy=[],request,index,now=Date.now}){
  const place=value=>typeof value==='function'?value():value;
  let rootPath;
  const root=()=>rootPath??=path.join(place(directory),'runtime','client-records');
  let queue=Promise.resolve();
  function serial(fn){
    const next=queue.catch(()=>{}).then(fn);
    queue=next;
    return next;
  }
  async function open(settings){
    const auth=await request(settings,'GET','/api/client/authorize');
    if(!auth.ok)throw Object.assign(new Error('Client 저장을 지원하는 SNC 서버와 등록된 일반 라이선스가 필요합니다.'),{status:auth.status});
    const identity=await auth.json();
    if(identity.storage!=='client'||typeof identity.licenseId!=='string')throw new Error('SNC 서버와 Client를 함께 업데이트하세요.');
    const account=createHash('sha256').update(JSON.stringify([settings.server,identity.licenseId])).digest('hex');
    const folder=path.join(root(),account);
    await mkdir(folder,{recursive:true,mode:0o700});
    const file=path.join(folder,'records.json'),backup=path.join(folder,'records.backup.json');
    // A damaged file (cut off by a crash or a copy) falls back to the copy made when the records were last opened.
    let state=await readOptional(file).catch(async error=>{
      const kept=await readOptional(backup).catch(()=>undefined);
      if(!kept)throw error;
      await save(file,kept);
      return kept;
    });
    // Records kept in the app folder by earlier versions: moved here, so an update that replaces that folder keeps them.
    for(const old of state?[]:place(legacy)){
      const found=await readOptional(path.join(old,'runtime','client-records',account,'records.json')).catch(()=>undefined);
      if(found?.console){state=found;await save(file,state);break;}
    }
    if(!state){
      const reply=await request(settings,'GET','/api/client/import');
      if(!reply.ok)throw Object.assign(new Error('기존 SNC 기록을 확인하지 못했습니다.'),{status:reply.status});
      const imported=await reply.json();
      state={deviceId:randomUUID(),records:imported.records??{},console:imported.console??initialConsole()};
      if(state.records.tasks)state.records.tasks=pruneWorkHistory(state.records.tasks,now());
      await save(file,state);
    }
    await save(backup,state).catch(()=>{});
    return {file,account,state};
  }
  let connection;
  function workspace(settings){
    if(connection?.key!==JSON.stringify([settings.server,settings.license])){
      connection={key:JSON.stringify([settings.server,settings.license]),opening:open(settings)};
    }
    const current=connection;
    return current.opening.catch(error=>{
      if(connection===current)connection=undefined;
      throw error;
    });
  }
  async function expire({file,account,state},time){
    const before=state.records.tasks;
    const tasks=pruneWorkHistory(before,time);
    if(tasks===before)return false;
    const next={...state,records:{...state.records,tasks}};
    await save(file,next);
    Object.assign(state,next);
    changed(state);
    index(account,state);
    return true;
  }
  const service={
    sweepWorkHistory(){return serial(async()=>{
      const profiles=await readdir(root(),{withFileTypes:true}).catch(error=>{
        if(error.code!=='ENOENT')throw error;
        return [];
      });
      const active=await connection?.opening.catch(()=>null);
      const time=now();
      let failure;
      for(const entry of profiles){
        const account=entry.name;
        if(!entry.isDirectory()||!profileName.test(account))continue;
        try{
          if(account===active?.account)await expire(active,time);
          else{
            const file=path.join(root(),account,'records.json');
            const state=await readOptional(file);
            if(state)await expire({file,account,state},time);
          }
        }catch(error){failure??=error;}
      }
      if(failure)throw failure;
    });},
    // The records' search index is built once per opened workspace and again whenever the records change (expire and
    // every saved command call index themselves), not on every request.
    prepare(settings){return serial(async()=>{
      const current=await workspace(settings);
      if(!await expire(current,now())&&!current.indexed)index(current.account,current.state);
      current.indexed=true;
      return current;
    });},
    // workRuns: the work agent's runs (Codex), listed with the chat turns.
    async commandHistory(settings,id,workRuns=async()=>[]){
      const runs=await workRuns().catch(()=>[]);
      if(id)return serial(async()=>{
        const {state}=await workspace(settings);
        const run=runs.find(item=>item.id===id);
        return run?workHistoryDetail(state.console,run,now()):commandHistoryDetail(state.console,id,now());
      });
      const pending=await serial(async()=>{
        const {state}=await workspace(settings);
        return state.console.turns.find(turn=>turn.status==='RUNNING'&&turn.started>now()-workHistoryLifetime)?.session;
      });
      if(pending)await service.command(settings,'POST','/api/console/session',{id:pending}).catch(()=>{});
      return serial(async()=>{
        const {state}=await workspace(settings);
        return {records:[...commandHistoryRows(state.console,now()),...workHistoryRows(state.console,runs,now())]
          .sort((a,b)=>b.createdAt.localeCompare(a.createdAt))};
      });
    },
    // The server's rules decide which 업무·직원·프로젝트 a line belongs to; no model is asked.
    // Choosing a request's 업무 (route) only reads the records, so it does not wait behind other commands (it runs while
    // a new session is being created, for one).
    command(settings,method,route,input){
      return route.split('?')[0]==='/api/console/route'?commandBody(settings,method,route,input,{readOnly:true}):lockedCommand(settings,method,route,input);
    },
  };
  // Reused answers, so opening the command prompt and its sessions needs no round trip to the SNC server each time:
  // - the licence check (client/authorize) for 5 minutes after the server last accepted this Client (any 401 ends it);
  // - the session list (it depends only on this PC's records) until the records change, while authorized, and never
  //   while a request is running.
  const authorizedFor=5*60*1000, authorized=new WeakMap(), revisions=new WeakMap(), sessionLists=new WeakMap();
  function changed(state){revisions.set(state,(revisions.get(state)??0)+1);}
  function lockedCommand(settings,method,route,input){return serial(()=>commandBody(settings,method,route,input));}
  async function commandBody(settings,method,route,input,{readOnly=false}={}){
      const current=await workspace(settings);
      const {file,account,state}=current;
      const fresh=now()-(authorized.get(current)??-Infinity)<authorizedFor;
      const pathname=route.split('?')[0];
      if(['/api/snapshot','/api/tasks','/api/history-document','/api/prompt'].includes(pathname)||taskId.test(pathname))
        await expire(current,now());
      const action=route.startsWith('/api/console/')?route.slice('/api/console/'.length):'';
      const records=recordsFor(state.records,route,method,input);
      const console=consoleFor(state.console,action,input);
      if(action==='session' && console.sessions.length && !console.turns.some(turn=>turn.status==='RUNNING')){
        if(fresh)return Response.json(localSession(state.console,input.id,null,input));
        const auth=await request(settings,'GET','/api/client/authorize');
        if(auth.ok)authorized.set(current,now());else if(auth.status===401)authorized.delete(current);
        return auth.ok?Response.json(localSession(state.console,input.id,null,input)):auth;
      }
      const listKey=action==='sessions'?JSON.stringify(input??{}):null;
      if(listKey&&fresh&&!state.console.turns.some(turn=>turn.status==='RUNNING')){
        const kept=sessionLists.get(current);
        if(kept?.key===listKey&&kept.revision===(revisions.get(state)??0))return Response.json(structuredClone(kept.result));
      }
      if(action==='session'){
        console.turns=console.turns.filter(turn=>turn.status==='RUNNING');
        console.turn_dispatch=[];
      }
      const reply=await request(settings,'POST','/api/client/command',null,JSON.stringify({
        method,route,input,deviceId:state.deviceId,records,console,
      }));
      if(!reply.ok){if(reply.status===401)authorized.delete(current);return reply;}
      authorized.set(current,now());
      const value=await reply.json();
      if(readOnly)return Response.json(value.result,{status:reply.status});
      if(route==='/api/snapshot'){
        current.supportsIntegrations=value.result.commandConsoleIntegrations===true;
        current.supportsIntegrationPlanning=value.result.commandConsoleIntegrationPlanning===true;
        current.supportsClientProvider=value.result.commandConsoleClientProvider===true;
        current.supportsQualityPasses=value.result.commandConsoleQualityPasses===true;
        current.supportsRouteQuestions=value.result.commandConsoleRouteQuestions===true;
        current.qualityModes=Array.isArray(value.result.commandConsoleQualityModes)?value.result.commandConsoleQualityModes:['enhanced','standard'];
      }
      // apply() only replaces state.records.* and state.console.* (upsert makes new arrays), so a shallow copy of those
      // two levels is enough, and only the parts it replaced are compared — not a deep copy of all the records.
      const next={...state,records:{...state.records},console:{...state.console}};
      const differs=(a,b)=>Object.keys({...a,...b}).some(key=>a[key]!==b[key]&&JSON.stringify(a[key])!==JSON.stringify(b[key]));
      if(apply(next,route,method,value) && (differs(next.records,state.records)||differs(next.console,state.console))){
        await save(file,next);
        Object.assign(state,next);
        changed(state);
        index(account,state);
      }
      if(action==='session' || action==='send'){
        const finished=value.console?.turns?.filter(turn=>turn.status!=='RUNNING').map(turn=>turn.id)??[];
        if(finished.length)void request(settings,'POST','/api/client/ack',null,
          JSON.stringify({deviceId:state.deviceId,turnIds:finished})).catch(()=>{});
      }
      const result=action==='session' && console.sessions.length
        ?localSession(state.console,input.id,new Map(value.result.turns.map(turn=>[turn.id,turn.progress])),input)
        :value.result;
      if(listKey&&reply.status===200)sessionLists.set(current,{key:listKey,revision:revisions.get(state)??0,result:structuredClone(result)});
      return Response.json(result,{status:reply.status});
  }
  return service;
}
