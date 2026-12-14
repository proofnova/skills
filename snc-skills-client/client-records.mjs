import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readdir,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import path from 'node:path';
import {hasIntegrationReference} from './web/integration-reference.mjs';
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

function consoleFor(all,action,input){
  if(!action)return {};
  const id=input.sessionId||input.id;
  if(action==='sessions')return {sessions:all.sessions.filter(row=>{
    if(!input.target)return true;
    const target=JSON.parse(row.target);
    return target?.id===input.target.id && target?.type===input.target.type;
  })};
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
function localSession(console,id,progress){
  const {target,archived,favorite,...session}=console.sessions.find(row=>row.id===id);
  return {...session,target:JSON.parse(target),archived:Boolean(archived),favorite:Boolean(favorite),
    turns:console.turns.filter(turn=>turn.session===id).map(row=>{
      const {session,expires,attachments,skills,source_files,context_evidence,route,usage,...turn}=row;
      const dispatch=console.turn_dispatch.find(item=>item.id===row.id);
      return {...turn,attachments:JSON.parse(attachments),skills:JSON.parse(skills),source_files:JSON.parse(source_files),
        contextEvidence:JSON.parse(context_evidence),route:JSON.parse(route),usage:JSON.parse(usage),
        attempts:dispatch?.attempts??null,retryAt:dispatch?.retry_at??null,progress:progress?.get(row.id)??null};
    })};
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

export function createClientRecords({directory,request,index,prepareIntegration,modelProvider,now=Date.now}){
  const root=path.join(directory,'runtime','client-records');
  let queue=Promise.resolve();
  const modelJobs=new Map();
  // Highest quality-pass step started per turn, and the last streamed answer text.
  const modelSteps=new Map();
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
    const folder=path.join(root,account);
    await mkdir(folder,{recursive:true,mode:0o700});
    const file=path.join(folder,'records.json');
    let state=await readOptional(file);
    if(!state){
      const reply=await request(settings,'GET','/api/client/import');
      if(!reply.ok)throw Object.assign(new Error('기존 SNC 기록을 확인하지 못했습니다.'),{status:reply.status});
      const imported=await reply.json();
      state={deviceId:randomUUID(),records:imported.records??{},console:imported.console??initialConsole()};
      if(state.records.tasks)state.records.tasks=pruneWorkHistory(state.records.tasks,now());
      await save(file,state);
    }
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
    index(account,state);
    return true;
  }
  function runModel(settings,{account,state,supportsQualityPasses},input,provider,modelRequest){
    const {turnId,sessionId}=input;
    const key=account+':'+turnId;
    const step=Number.isSafeInteger(modelRequest.step)?modelRequest.step:1;
    const seen=modelSteps.get(key);
    if(modelRequest.turnId!==turnId||modelJobs.has(key)||!Array.isArray(modelRequest.messages)||step<=(seen?.step??0))return;
    const stream=modelRequest.stream!==false;
    const controller=new AbortController();
    const job={controller,sessionId,output:stream?'':seen?.output??'',retryAt:null,step};
    modelJobs.set(key,job);
    modelSteps.set(key,{step,output:job.output});
    void (async()=>{
      const result=await provider.send({messages:modelRequest.messages,signal:controller.signal,cacheKey:'snc-console-'+sessionId,
        // Every step streams over the wire (so a slow model is judged by silence, not length); only streamed steps
        // show their text while it is written.
        onText:stream?text=>{job.output=text;job.retryAt=null;modelSteps.set(key,{step,output:text});}:()=>{},
        onWait(at){job.retryAt=at;}});
      const body=JSON.stringify({method:'POST',route:'/api/console/model-result',deviceId:state.deviceId,
        input:{sessionId,turnId,result,...(supportsQualityPasses?{step}:{})}});
      for(const milliseconds of [0,500,1500,4000]){
        if(milliseconds)await delay(milliseconds);
        const response=await request(settings,'POST','/api/client/command',null,body).catch(()=>null);
        await response?.body?.cancel().catch(()=>{});
        if(response&&response.status<500)break;
      }
    })().catch(()=>{}).finally(()=>{
      if(modelJobs.get(key)===job)modelJobs.delete(key);
      if(!controller.signal.aborted)void followTurn(settings,sessionId,turnId,key);
    });
  }
  // The next model step is handed out on turn-progress. The window polls the session it shows; a session in the
  // background (the reader opened another) is moved on from here so it does not stall.
  const following=new Set();
  async function followTurn(settings,sessionId,turnId,key){
    if(following.has(key))return;
    following.add(key);
    try{
      for(let attempt=0;attempt<1200;attempt++){
        await delay(500);
        if(modelJobs.has(key))return;
        const reply=await service.command(settings,'POST','/api/console/turn-progress',{sessionId,turnId}).catch(()=>null);
        const value=reply?.ok?await reply.json().catch(()=>null):null;
        if(!value||value.status!=='RUNNING'||modelJobs.has(key))return;
      }
    }finally{following.delete(key);}
  }
  const service={
    sweepWorkHistory(){return serial(async()=>{
      const profiles=await readdir(root,{withFileTypes:true}).catch(error=>{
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
            const file=path.join(root,account,'records.json');
            const state=await readOptional(file);
            if(state)await expire({file,account,state},time);
          }
        }catch(error){failure??=error;}
      }
      if(failure)throw failure;
    });},
    prepare(settings){return serial(async()=>{
      const current=await workspace(settings);
      if(!await expire(current,now()))index(current.account,current.state);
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
    // A line sent without a chosen 업무·직원·프로젝트 is identified first. The server's rules settle most lines; one
    // they cannot settle comes back as a question for this PC's own model, asked outside the records lock so other
    // requests do not wait, and its answer goes with the line. Without a model (or on any failure) the rules decide.
    async command(settings,method,route,input){
      if(method==='POST'&&route==='/api/console/route'&&input?.answer===undefined)return (await identify(settings,input)).reply;
      if(method==='POST'&&route==='/api/console/send'&&modelProvider&&typeof input?.prompt==='string'&&input.routeAnswer===undefined){
        const scope=await serial(async()=>{
          const current=await workspace(settings);
          const row=current.state.console.sessions.find(item=>item.id===input.sessionId);
          return {supported:current.supportsRouteQuestions===true,open:Boolean(row)&&!JSON.parse(row.target??'null'),
            known:current.state.console.turns.some(turn=>turn.id===input.turnId)};
        }).catch(()=>null);
        if(scope?.supported&&scope.open&&!scope.known&&!/^\s*(?:프로젝트|직원|업무)\s/u.test(input.prompt)){
          const {answer}=await identify(settings,{prompt:input.prompt}).catch(()=>({}));
          if(answer!==undefined)input={...input,routeAnswer:answer};
        }
      }
      return lockedCommand(settings,method,route,input);
    },
  };
  async function identify(settings,input){
    const reply=await lockedCommand(settings,'POST','/api/console/route',input);
    if(!reply.ok)return {reply};
    const value=await reply.clone().json();
    if(!Array.isArray(value.question))return {reply};
    const {question,limits,...rest}=value;
    const current=await serial(()=>workspace(settings));
    const provider=await modelProvider?.connection(current.account).catch(()=>null);
    const answer=await provider?.route?.({messages:question,limits}).catch(()=>undefined);
    if(typeof answer!=='string')return {reply:Response.json(rest,{status:reply.status})};
    return {reply:await lockedCommand(settings,'POST','/api/console/route',{...input,answer}),answer};
  }
  function lockedCommand(settings,method,route,input){return serial(async()=>{
      const current=await workspace(settings);
      const {file,account,state}=current;
      const pathname=route.split('?')[0];
      if(['/api/snapshot','/api/tasks','/api/history-document','/api/prompt'].includes(pathname)||taskId.test(pathname))
        await expire(current,now());
      const action=route.startsWith('/api/console/')?route.slice('/api/console/'.length):'';
      let provider;
      const modelJob=modelJobs.get(account+':'+input.turnId);
      const records=recordsFor(state.records,route,method,input);
      const console=consoleFor(state.console,action,input);
      if(action==='session' && console.sessions.length && !console.turns.some(turn=>turn.status==='RUNNING')){
        const auth=await request(settings,'GET','/api/client/authorize');
        return auth.ok?Response.json(localSession(state.console,input.id)):auth;
      }
      if(action==='session'){
        console.turns=console.turns.filter(turn=>turn.status==='RUNNING');
        console.turn_dispatch=[];
      }
      if(action==='send'){
        const {integrations:discarded,...promptInput}=input;
        input=promptInput;
        provider=await modelProvider?.connection(account);
        if(provider&&!current.supportsClientProvider)
          throw Object.assign(new Error('이 PC의 AI API를 명령 프롬프트에서 사용하려면 SNC 서버를 업데이트하고 새로고침하세요.'),{status:409});
        if(prepareIntegration && console.sessions.some(row=>!row.archived) && !console.turns.some(row=>row.status==='RUNNING'||row.id===input.turnId)
          && hasIntegrationReference(input.prompt)){
          if(!current.supportsIntegrations)throw Object.assign(new Error('프롬프트 연결을 사용하려면 SNC 서버를 업데이트하고 새로고침하세요.'),{status:409});
          const auth=await request(settings,'GET','/api/client/authorize');
          if(!auth.ok)return auth;
          const plan=provider?.plan??(current.supportsIntegrationPlanning?async draft=>{
            const reply=await request(settings,'POST','/api/client/command',null,JSON.stringify({
              method:'POST',route:'/api/console/plan-integration',input:draft,deviceId:state.deviceId,
            }));
            if(!reply.ok)throw Object.assign(new Error('자동 파라미터를 만들지 못했습니다. SNC 모델 연결과 호출 한도를 확인하세요.'),{integration:true,status:422});
            return (await reply.json()).result;
          }:undefined);
          const integrations=await prepareIntegration(account,input,plan);
          if(integrations.length)input={...input,integrations};
        }
      }
      const stepKey=account+':'+input.turnId;
      if(action==='turn-progress'&&current.supportsQualityPasses)input={...input,modelStep:modelSteps.get(stepKey)?.step??0};
      // Older servers get no quality key, or the strongest mode they announced.
      const descriptor=provider&&(current.supportsQualityPasses?{...provider.descriptor,
        ...(provider.descriptor.quality&&!current.qualityModes.includes(provider.descriptor.quality)?{quality:'enhanced'}:{})}:
        Object.fromEntries(Object.entries(provider.descriptor).filter(([name])=>name!=='quality')));
      const reply=await request(settings,'POST','/api/client/command',null,JSON.stringify({
        method,route,input,deviceId:state.deviceId,records,console,localModel:descriptor,
      }));
      if(!reply.ok)return reply;
      if(action==='cancel'&&modelJob?.sessionId===input.sessionId)modelJob.controller.abort();
      const value=await reply.json();
      if(route==='/api/snapshot'){
        current.supportsIntegrations=value.result.commandConsoleIntegrations===true;
        current.supportsIntegrationPlanning=value.result.commandConsoleIntegrationPlanning===true;
        current.supportsClientProvider=value.result.commandConsoleClientProvider===true;
        current.supportsQualityPasses=value.result.commandConsoleQualityPasses===true;
        current.supportsRouteQuestions=value.result.commandConsoleRouteQuestions===true;
        current.qualityModes=Array.isArray(value.result.commandConsoleQualityModes)?value.result.commandConsoleQualityModes:['enhanced','standard'];
      }
      const next=structuredClone(state);
      if(apply(next,route,method,value) && JSON.stringify(next)!==JSON.stringify(state)){
        await save(file,next);
        Object.assign(state,next);
        index(account,state);
      }
      if(action==='send'&&provider&&value.modelRequest)runModel(settings,current,input,provider,value.modelRequest);
      if(action==='turn-progress'&&value.modelRequest&&value.result.status==='RUNNING'){
        const next=await modelProvider?.connection(account).catch(()=>null);
        if(next)runModel(settings,current,input,next,value.modelRequest);
      }
      const activeJob=modelJobs.get(stepKey);
      if(action==='turn-progress'&&value.result.status==='RUNNING'&&(activeJob?.sessionId===input.sessionId||modelSteps.has(stepKey))){
        const output=activeJob?.output||modelSteps.get(stepKey)?.output||'';
        value.result.progress={phase:value.result.progress?.phase&&value.result.progress.phase!=='WAITING'?
          value.result.progress.phase:output?'RECEIVING':'WAITING',output,
          ...(value.result.progress?.speed?{speed:value.result.progress.speed}:{})};
        value.result.retryAt=activeJob?.retryAt??null;
      }
      if(action==='turn-progress'&&value.result.status!=='RUNNING')modelSteps.delete(stepKey);
      if(action==='session' || action==='send'){
        const finished=value.console?.turns?.filter(turn=>turn.status!=='RUNNING').map(turn=>turn.id)??[];
        if(finished.length)void request(settings,'POST','/api/client/ack',null,
          JSON.stringify({deviceId:state.deviceId,turnIds:finished})).catch(()=>{});
      }
      const result=action==='session' && console.sessions.length
        ?localSession(state.console,input.id,new Map(value.result.turns.map(turn=>[turn.id,turn.progress])))
        :value.result;
      return Response.json(result,{status:reply.status});
    });}
  return service;
}
