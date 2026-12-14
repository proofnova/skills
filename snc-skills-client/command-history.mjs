export const workHistoryLifetime=14*24*60*60*1000;

const list=value=>Array.isArray(value)?value:[];
const unique=items=>[...new Map(items.filter(item=>item?.id&&item.name).map(item=>[item.id,item])).values()];
const identity=({id,name})=>({id,name});
function decode(value){
  if(typeof value!=='string')return value;
  try{return JSON.parse(value);}catch{return null;}
}

function commandContext(route,sessionTarget){
  const target=route?.target??sessionTarget;
  const kind=target?.type==='business'?'workflow':target?.type;
  const workflows=unique(list(route?.pipelines));
  if(kind==='workflow'&&!workflows.some(work=>work.id===target.id))
    workflows.push({...identity(target),stages:[]});
  const workflowIds=assignment=>list(assignment.workflowCandidates).length
    ? assignment.workflowCandidates
    : list(assignment.businesses).map(name=>workflows.find(work=>work.name===name)?.id).filter(Boolean);

  const ancestors=new Map();
  function assignmentStages(field,build){
    const groups=new Map();
    for(const [index,assignment] of list(route?.assignments).entries()){
      const id=assignment.stageId??assignment.assignmentId?.split('/')[0]??String(index+1);
      if(!groups.has(id))groups.set(id,{id,name:assignment.stageName??'저장된 배정',mode:assignment.mode,tasks:[]});
      const item=build(assignment);
      if(item)groups.get(id).tasks.push({id:assignment.assignmentId??String(index+1),[field]:item});
    }
    return [...groups.values()];
  }
  const saved=route?.history;
  let project;
  if(kind==='project'){
    for(const employee of list(saved?.employees))ancestors.set(employee.id,employee);
    project=saved?.target??{...identity(target),stages:assignmentStages('employeeId',assignment=>{
      const {employee:name,employeeId}=assignment;
      if(!name)return undefined;
      const id=employeeId??'recorded-employee:'+encodeURIComponent(name);
      if(!ancestors.has(id))ancestors.set(id,{id,name,stages:[{id:'saved-workflows',name:'저장된 연결 업무',
        tasks:workflowIds(assignment).map(workflowId=>({workflowId}))}]});
      return id;
    })};
  }else if(kind==='employee'){
    ancestors.set(target.id,saved?.target??{...identity(target),stages:assignmentStages('workflowId',assignment=>workflowIds(assignment)[0])});
  }
  return {project,employees:[...ancestors.values()],workflows};
}

function recent(turn,now){
  return Number.isFinite(turn.started)&&turn.started>now-workHistoryLifetime&&Boolean(new Date(turn.started).toJSON());
}

function summary(turn,context){
  const status=turn.status;
  const request=String(turn.request??'').trim().replace(/\s+/gu,' ');
  const title=request.length>110?request.slice(0,109)+'…':request;
  return {id:turn.id,source:'command',title:title||'명령 프롬프트 요청',status,createdAt:new Date(turn.started).toISOString(),
    targets:{
      project:context.project?[identity(context.project)]:[],
      employee:context.employees.map(identity),
      workflow:context.workflows.map(identity),
    }};
}

export function commandHistoryRows(console,now){
  const sessions=new Map(list(console.sessions).map(session=>[session.id,session]));
  return list(console.turns).filter(turn=>sessions.has(turn.session)&&recent(turn,now))
    .map(turn=>summary(turn,commandContext(decode(turn.route),decode(sessions.get(turn.session).target))))
    .sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}

export function commandHistoryDetail(console,id,now){
  const turn=list(console.turns).find(item=>item.id===id);
  const session=turn&&list(console.sessions).find(item=>item.id===turn.session);
  if(!session||!recent(turn,now))return null;
  const context=commandContext(decode(turn.route),decode(session.target));
  const evidence=decode(turn.context_evidence);
  return {...summary(turn,context),...context,sessionId:session.id,sessionTitle:session.title,
    request:turn.request,output:turn.output,error:turn.error,model:turn.provider,
    pieces:unique([...list(evidence?.pipelineSkills),...list(evidence?.selectedSkills)])};
}

// Work runs (Codex and the work agent) in 내 업무 기록, beside the chat turns: the request, the answer and the
// 업무·직원·프로젝트 it was identified as (or the one chosen for its session).
const runStatus=run=>run.status==='STOPPED'?'CANCELLED':['RUNNING','COMPLETED','FAILED'].includes(run.status)?run.status:'UNKNOWN';
function runTurn(run){
  return {id:run.id,session:run.sessionId,request:run.goal,status:runStatus(run),started:run.started,
    route:run.route?.type&&run.route.id&&run.route.name?{target:run.route}:null};
}
export function workHistoryRows(console,runs,now){
  const sessions=new Map(list(console.sessions).map(session=>[session.id,session]));
  return list(runs).map(runTurn).filter(turn=>recent(turn,now))
    .map(turn=>summary(turn,commandContext(turn.route,decode(sessions.get(turn.session)?.target))));
}
export function workHistoryDetail(console,run,now){
  const turn=runTurn(run);
  if(!recent(turn,now))return null;
  const session=list(console.sessions).find(item=>item.id===run.sessionId);
  const context=commandContext(turn.route,decode(session?.target));
  return {...summary(turn,context),...context,sessionId:run.sessionId,sessionTitle:session?.title??'명령 프롬프트',
    request:run.goal,output:run.summary??'',error:run.error??'',model:run.engine==='codex'?'Codex':'작업 에이전트',pieces:[]};
}
