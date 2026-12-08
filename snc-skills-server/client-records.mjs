import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { problem } from './scripts/model.mjs';
import { qualityCallBudget, qualityModes } from './scripts/quality-harness.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const keys = ['workflows','organization','tasks'];
const tables = ['sessions','turns','turn_dispatch'];
const optionalJson = file => readFile(file,'utf8').then(JSON.parse).catch(error => {
  if (error.code!=='ENOENT') throw error;
  return undefined;
});

export async function legacyRecords(bank,id) {
  const directory=path.join(bank,'runtime','client-tenants',id,'bank');
  const records=Object.fromEntries(await Promise.all([
    ['workflows','registry/workflows.json'], ['organization','runtime/organization.json'], ['tasks','runtime/state.json'],
  ].map(async ([key,relative])=>[key,await optionalJson(path.join(directory,relative))])));
  const console=Object.fromEntries(tables.map(table=>[table,[]]));
  let db;
  try{
    db=new DatabaseSync(path.join(directory,'runtime/console/console.sqlite'),{readOnly:true});
    for(const table of tables) console[table]=db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
  }catch(error){
    if(!['ERR_SQLITE_ERROR','ERR_SQLITE_CANTOPEN'].includes(error.code)||!/unable to open database file/i.test(error.message))throw error;
  }finally{db?.close();}
  for(const session of console.sessions)delete session.folder;
  for(const turn of console.turns){
    turn.attachments=JSON.stringify(JSON.parse(turn.attachments).map(file=>path.posix.basename(file)));
    turn.skills??='[]';
    turn.source_files='[]';
    const evidence=JSON.parse(turn.context_evidence??'{}');
    delete evidence.endpoint;
    for(const file of evidence.files??[])file.path=path.posix.basename(file.path);
    turn.context_evidence=JSON.stringify(evidence);
    if(turn.status==='RUNNING'){turn.status='UNKNOWN';turn.error='PROVIDER_OUTCOME_UNKNOWN';}
  }
  for(const session of console.sessions)session.favorite??=0;
  return {records,console};
}

export function clientRequest(envelope,allowed){
  const {method,route,deviceId,input={},records={},console={},localModel}=envelope;
  if(typeof deviceId!=='string'||!uuid.test(deviceId)||typeof route!=='string'||!route.startsWith('/api/'))
    throw problem('클라이언트 작업 요청을 확인하세요.',400);
  const url=new URL(route,'http://127.0.0.1');
  if(!allowed[method]?.some(pattern=>pattern.test(url.pathname))||url.hash)
    throw problem('API를 찾을 수 없습니다.',404);
  if([input,records,console].some(value=>!value||Object.getPrototypeOf(value)!==Object.prototype)||
    Object.keys(records).some(key=>!keys.includes(key))||Object.keys(console).some(table=>!tables.includes(table)&&!['turnCount','sessionCount'].includes(table))||
    tables.some(table=>console[table]!==undefined&&(!Array.isArray(console[table])||console[table].length>40000))||
    ['turnCount','sessionCount'].some(key=>console[key]!==undefined&&(!Number.isSafeInteger(console[key])||console[key]<0))||
    (console.sessions?.length??0)>250)
    throw problem('클라이언트 저장 데이터의 형식을 확인하세요.',400);
  if(records.tasks && (!Array.isArray(records.tasks.tasks)||!Array.isArray(records.tasks.events)) ||
     records.organization && (!Array.isArray(records.organization.projects)||!Array.isArray(records.organization.employees)||
        !Array.isArray(records.organization.requests)||!Array.isArray(records.organization.events)) ||
     records.workflows && !Array.isArray(records.workflows.workflows))
    throw problem('클라이언트 기록을 읽을 수 없습니다.',400);
  if(localModel!==undefined && (url.pathname!=='/api/console/send'||!validLocalModel(localModel)))
    throw problem('Client AI API 모델 설정을 확인하세요.',400);
  return {method,route:url.pathname+url.search,deviceId,input,records,console,localModel};
}

function validLocalModel(value){
  const limits={timeoutSeconds:[5,600],maxAttempts:[1,10],retryDelaySeconds:[1,300]};
  return value&&Object.getPrototypeOf(value)===Object.prototype&&
    Object.keys(value).every(key=>key==='model'||key==='quality'||Object.hasOwn(limits,key))&&
    (value.quality===undefined||qualityModes.includes(value.quality))&&
    typeof value.model==='string'&&value.model.trim()&&value.model.length<=160&&!value.model.includes('\0')&&
    Object.entries(limits).every(([key,[min,max]])=>Number.isInteger(value[key])&&value[key]>=min&&value[key]<=max);
}

// One Client model call at a time; quality passes issue several numbered steps per turn.
function localModelBridge(descriptor){
  // Clients that do not announce quality passes can only answer the first step.
  const profile={...descriptor,quality:descriptor.quality??'standard'};
  let pending, step=0;
  return {
    profile,
    announced:descriptor.quality!==undefined,
    request({messages,signal,stream=true}){
      return new Promise(resolve=>{
        let deadline;
        const abort=()=>finish({error:'PROVIDER_CANCELLED'});
        function finish(result){
          clearTimeout(deadline);
          signal.removeEventListener('abort',abort);
          pending=undefined;
          resolve(result);
        }
        if(signal.aborted){abort();return;}
        signal.addEventListener('abort',abort,{once:true});
        const seconds=profile.maxAttempts*profile.timeoutSeconds+(profile.maxAttempts-1)*profile.retryDelaySeconds;
        deadline=setTimeout(()=>finish({error:'PROVIDER_TIMEOUT'}),(seconds+30)*1000);
        deadline.unref();
        pending={step:++step,stream,messages,finish};
      });
    },
    messages(){return pending?.messages;},
    pending(){return pending&&{step:pending.step,stream:pending.stream,messages:pending.messages};},
    complete(result,resultStep){
      if(!result||Object.getPrototypeOf(result)!==Object.prototype||
        (result.content!==undefined&&(typeof result.content!=='string'||result.content.length>64000))||
        (result.error!==undefined&&(typeof result.error!=='string'||!/^PROVIDER_[A-Z_0-9]{1,70}$/u.test(result.error)))||
        (result.incomplete!==undefined&&typeof result.incomplete!=='boolean')||
        (!result.error&&!result.content?.trim()))
        throw problem('Client AI API 응답의 형식을 확인하세요.',400);
      // Older Clients omit the step; they only ever receive step 1.
      if(!pending||(resultStep??1)!==pending.step)throw problem('Client AI API 요청 단계가 일치하지 않습니다.',409);
      const usage=Object.fromEntries(['prompt_tokens','completion_tokens','input_tokens','output_tokens','total_tokens']
        .map(key=>[key,result.usage?.[key]]).filter(([,value])=>Number.isSafeInteger(value)&&value>=0));
      pending.finish({content:result.content,error:result.error,incomplete:result.incomplete,usage});
    },
  };
}

export function createClientCommands({createCore,callCore,publicResponse}){
  const jobs=new Map(), queue=new Map(), attempts=new Map();
  const ttl=25*60*1000;
  async function drop(key){
    const job=jobs.get(key);
    if(!job)return;
    jobs.delete(key);
    clearTimeout(job.timer);
    await job.core.close();
  }
  async function execute(key,account,request){
    const {method,route,input,records,console,localModel}=request;
    const action=route.startsWith('/api/console/')?route.slice('/api/console/'.length):'';
    const sessionId=input.sessionId||input.id;
    const job=jobs.get(key);
    const active=job && job.sessionId===sessionId;
    if(action==='model-result'){
      if(!active||!job.localProvider||job.turnId!==input.turnId)throw problem('Client AI API 요청을 찾을 수 없습니다.',404);
      job.localProvider.complete(input.result,input.step);
      return {status:200,value:{result:{accepted:true}}};
    }
    if(action==='send'&&job&&!active)throw problem('다른 모델 요청이 진행 중입니다.',409);
    if(active && ['delete-session','edit-session','favorite-session'].includes(action))
      throw problem('모델 요청이 끝난 뒤 세션을 변경하세요.',409);
    // Acknowledge a completed result only after the Client sent back its durable copy.
    if(active && console.turns?.some(turn=>turn.id===job.turnId&&turn.status!=='RUNNING'))await drop(key);
    if(!jobs.has(key) && ['session','turn-progress','send'].includes(action)){
      for(const turn of console.turns??[]){
        if(turn.status==='RUNNING'){turn.status='UNKNOWN';turn.error='PROVIDER_OUTCOME_UNKNOWN';}
      }
    }
    const reuse=active && jobs.has(key) && ['send','session','cancel','turn-progress'].includes(action);
    const newSend=action==='send'&&!reuse&&!console.turns?.some(turn=>turn.id===input.turnId);
    if(newSend||action==='plan-integration'){
      const at=Date.now();
      const recent=(attempts.get(account)??[]).filter(time=>at-time<60000);
      if(recent.length>=60)throw problem('모델 요청 횟수 한도에 도달했습니다. 잠시 후 다시 요청하세요.',429);
      attempts.set(account,[...recent,at]);
      const clear=setTimeout(()=>{if((attempts.get(account)?.at(-1)??0)<=at)attempts.delete(account);},60000);
      clear.unref();
    }
    const localProvider=newSend&&localModel ? localModelBridge(localModel) : undefined;
    const {core,token}=reuse?job:await createCore(account,records,console,localProvider);
    let keep=reuse;
    try {
      const result=publicResponse(route,await callCore(core,method,route,token,method==='GET'?undefined:input));
      if(newSend && result.status<400 && result.value.turnId===input.turnId){
        const state=core.consoleState();
        if(state.turns.some(turn=>turn.id===input.turnId)){
          const lifetime=localModel?(localModel.maxAttempts*localModel.timeoutSeconds+
            (localModel.maxAttempts-1)*localModel.retryDelaySeconds+60)*1000*qualityCallBudget(localProvider.profile.quality):ttl;
          const timer=setTimeout(()=>void drop(key).catch(()=>{}),Math.max(ttl,lifetime));
          timer.unref();
          jobs.set(key,{core,token,sessionId,turnId:input.turnId,timer,localProvider});
          for(const name of keys)delete records[name];
          keep=true;
        }
      }
      if(result.status>=400)return result;
      const state = action ? core.consoleState() : undefined;
      const recordKeys = route==='/api/snapshot'?keys:
        /^\/api\/(?:projects|employees|commands)(?:\/|$)/u.test(route)?['organization']:
        /^\/api\/workflows(?:\/|$)/u.test(route)?['workflows']:
        /^\/api\/tasks(?:\/|$)/u.test(route)&&method!=='GET'?['tasks']:[];
      const changes=Object.fromEntries(recordKeys.filter(name=>records[name]).map(name=>[name,records[name]]));
      if(route==='/api/snapshot'){
        delete result.value.token;
        result.value.commandConsoleClientProvider=true;
        result.value.commandConsoleQualityPasses=true;
        result.value.commandConsoleQualityModes=qualityModes;
        result.value.commandConsoleRouteQuestions=true;
      }
      const bridge=['send','turn-progress'].includes(action)&&(localProvider??(reuse&&job.turnId===input.turnId?job.localProvider:undefined));
      const next=(action==='send'||bridge?.announced)?bridge?.pending():undefined;
      // Hand each step out until the Client reports it started it (modelStep).
      const modelRequest=next&&next.step>(Number.isSafeInteger(input.modelStep)?input.modelStep:0)?
        {turnId:input.turnId,step:next.step,stream:next.stream,messages:next.messages}:undefined;
      return {status:result.status,value:{result:result.value,records:changes,console:state,modelRequest}};
    }finally{if(!keep)await core.close();}
  }
  return {
    async acknowledge(account,{deviceId,turnIds}){
      if(typeof deviceId!=='string'||!uuid.test(deviceId)||!Array.isArray(turnIds)||turnIds.length>150||
         turnIds.some(id=>typeof id!=='string'||!uuid.test(id)))throw problem('요청 확인 정보를 확인하세요.',400);
      // Each session of this device may hold its own running request.
      for(const [key,job] of [...jobs]){
        if(!key.startsWith(account+':'+deviceId))continue;
        await queue.get(key)?.catch(()=>{});
        if(jobs.get(key)===job && turnIds.includes(job.turnId) && !job.core.consoleState().turns.some(turn=>turn.id===job.turnId&&turn.status==='RUNNING'))
          await drop(key);
      }
      return {acknowledged:true};
    },
    request(account,request){
      // Console requests are kept per session, so one session's model request does not hold up another.
      const sessionId=request.route.startsWith('/api/console/')?request.input?.sessionId||request.input?.id:undefined;
      const key=account+':'+request.deviceId+(typeof sessionId==='string'&&uuid.test(sessionId)?':'+sessionId:'');
      const next=(queue.get(key)??Promise.resolve()).catch(()=>{}).then(()=>execute(key,account,request));
      queue.set(key,next);
      return next.finally(()=>{if(queue.get(key)===next)queue.delete(key);});
    },
    async close(){
      await Promise.allSettled(queue.values());
      await Promise.allSettled([...jobs.keys()].map(drop));
    },
  };
}
