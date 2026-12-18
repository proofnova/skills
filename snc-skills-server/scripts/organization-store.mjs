import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {problem} from './model.mjs';
import {changeCache,recordVersion,stateRecord} from './state-record.mjs';
import {validateOrganization,targetPlan,workHandoff} from '../src/organization-model.mjs';
import {analysisUpgradeId,applyAnalysis,applyConsolidation,consolidationUpgradeId,applySupportAssignments,assignmentUpgradeId,logCacheAssignments,logCacheWorkflowId,methodologyOrganization,methodologyProjectId,monitoringEmployeeId,monitoringProjectId,organizationDefaults} from './organization-defaults.mjs';
export const maxPreparedRequests=256;
// organization.json must stay under 16MB or every save fails. Older events and prepared requests keep their
// before/after and targets but drop the large history snapshot (history maps show them as partial).
export const fullHistoryEvents=200, fullHistoryRequests=64, maxEntityEvents=2000;
export function compactOrganization(value){
  const events=value.events;
  // Organization-level events (defaults, methodology, upgrades) are never dropped: start-up upgrades look for them.
  const entity=events.filter(event=>!event.type.startsWith('organization.'));
  const drop=new Set(entity.slice(0,Math.max(0,entity.length-maxEntityEvents)));
  value.events=events.filter(event=>!drop.has(event));
  value.events.slice(0,-fullHistoryEvents).forEach(event=>{delete event.history;});
  value.requests.slice(0,-fullHistoryRequests).forEach(request=>{delete request.history;});
  return value;
}
// Only prepared 지시 since the editor's revision: the configuration itself did not change.
const onlyCommandsSince=(value,revision)=>Number.isSafeInteger(revision)&&revision<value.revision&&
  value.events.some(event=>event.revision===revision+1)&&
  value.events.filter(event=>event.revision>revision).every(event=>event.type==='command.prepared');
const names={project:'프로젝트',employee:'직원',workflow:'업무'};
export async function createOrganizationStore({bank,workflowStore,records,skills=[]}){
  const directory=path.join(bank,'runtime'),file=path.join(directory,'organization.json'),lockfile=path.join(directory,'organization.lock');
  const record=await stateRecord(file,lockfile,'다른 창에서 프로젝트·직원을 저장 중입니다. 다시 저장하세요.',records,'organization');
  const lock=record.lock,get=()=>record.read();
  const handle=await lock();
  try {
    const current=await record.read(null);
    // A Client sends console requests with the organization's events left out. Start-up upgrades look for
    // their marker events, so they run only on a complete record (one with events), never on that copy.
    const partial=records&&current&&!current.events?.length;
    if(!current){
      const defaults=organizationDefaults(),definitions=await workflowStore.get();
      validateOrganization(defaults,definitions.workflows);
      await record.write({schemaVersion:1,revision:1,...defaults,requests:[],events:[{id:randomUUID(),type:'organization.defaults.installed',revision:1,at:new Date().toISOString(),execution:'NOT_STARTED',upgrades:[assignmentUpgradeId,analysisUpgradeId,consolidationUpgradeId],employees:defaults.employees.map(e=>e.id),projects:defaults.projects.map(p=>p.id)}]});
    }else if(!partial && current.employees.length && current.projects.length &&
        !current.projects.some(project=>project.id===methodologyProjectId) &&
        !current.events.some(event=>event.projects?.includes(methodologyProjectId))){
      const {employees,project}=methodologyOrganization();
      const missing=employees.filter(employee=>!current.employees.some(saved=>saved.id===employee.id));
      if(current.employees.length+missing.length<=64 && current.projects.length<40){
        const definitions=await workflowStore.get();
        const next=structuredClone({...current,revision:current.revision+1,employees:[...current.employees,...missing],projects:[...current.projects,project]});
        const upgraded=current.events.some(event=>event.upgrades?.includes(assignmentUpgradeId));
        let installable=true;
        const support=upgraded?{employees:[],projects:[]}:applySupportAssignments(next);
        try{validateOrganization(next,definitions.workflows);}
        catch(error){console.warn("SNC 방법론 구성을 추가하지 못했습니다:",error.message);installable=false;}
        if(installable)next.events=[...current.events,{id:randomUUID(),type:'organization.methodology.installed',revision:next.revision,
          at:new Date().toISOString(),execution:'NOT_STARTED',...(upgraded?{}:{upgrades:[assignmentUpgradeId],supportAssignments:support}),
          employees:missing.map(employee=>employee.id),projects:[project.id]}];
        if(installable&&Buffer.byteLength(JSON.stringify(next))<=16*1024*1024)await record.write(next);
      }
    }
    const saved=await record.read(null);
    if(saved && !partial && !saved.events.some(event=>event.upgrades?.includes(assignmentUpgradeId))){
      const next=structuredClone(saved),support=applySupportAssignments(next),definitions=await workflowStore.get();
      let valid=true;
      try{validateOrganization(next,definitions.workflows);}
      catch(error){valid=false;console.warn('12월 배정 추가를 적용하지 못했습니다:',error.message);}
      next.revision=saved.revision+1;
      next.events=[...saved.events,{id:randomUUID(),type:'organization.assignments.upgraded',revision:next.revision,at:new Date().toISOString(),
        execution:'NOT_STARTED',upgrades:[assignmentUpgradeId],employees:support.employees,projects:support.projects}];
      compactOrganization(next);
      if(valid&&Buffer.byteLength(JSON.stringify(next))<=16*1024*1024)await record.write(next);
    }
    // The analysis employee and project (2026-12), once per organization.
    const latest=await record.read(null);
    if(latest && !partial && latest.events?.length && !latest.events.some(event=>event.upgrades?.includes(analysisUpgradeId))){
      const next=structuredClone(latest),definitions=await workflowStore.get();
      const applied=applyAnalysis(next,new Set(definitions.workflows.map(flow=>flow.id)));
      let valid=true;
      try{validateOrganization(next,definitions.workflows);}
      catch(error){valid=false;console.warn('분석 직원·프로젝트를 추가하지 못했습니다:',error.message);}
      if(valid){
        next.revision=latest.revision+1;
        next.events=[...latest.events,{id:randomUUID(),type:'organization.analysis.installed',revision:next.revision,at:new Date().toISOString(),
          execution:'NOT_STARTED',upgrades:[analysisUpgradeId],employees:applied.employees,projects:applied.projects}];
        compactOrganization(next);
        if(Buffer.byteLength(JSON.stringify(next))<=16*1024*1024)await record.write(next);
      }
    }
    // Fewer roles for the same work (2026-12-15), once per organization: see applyConsolidation.
    const settled=await record.read(null);
    if(settled && !partial && settled.events?.length && !settled.events.some(event=>event.upgrades?.includes(consolidationUpgradeId))){
      const next=structuredClone(settled),definitions=await workflowStore.get();
      const applied=applyConsolidation(next);
      let valid=true;
      try{validateOrganization(next,definitions.workflows);}
      catch(error){valid=false;console.warn('직원·프로젝트 통합을 적용하지 못했습니다:',error.message);}
      if(valid){
        next.revision=settled.revision+1;
        next.events=[...settled.events,{id:randomUUID(),type:'organization.consolidated',revision:next.revision,at:new Date().toISOString(),
          execution:'NOT_STARTED',upgrades:[consolidationUpgradeId],employees:applied.employees,projects:applied.projects,removedEmployees:applied.removed}];
        compactOrganization(next);
        if(Buffer.byteLength(JSON.stringify(next))<=16*1024*1024)await record.write(next);
      }
    }
  }finally{await handle();}
  const skillCatalog=new Map(skills.map(skill=>[skill.id,skill]));
  const flowIds=employee=>employee.stages.flatMap(stage=>stage.tasks.map(task=>task.workflowId));
  function historyContext(kind,target,value,definitions){
    const ids=new Set(kind==='project'?target.stages.flatMap(stage=>stage.tasks.map(task=>task.employeeId)):[target.id]);
    const employees=kind==='project'?value.employees.filter(employee=>ids.has(employee.id)):[target];
    const assigned=new Set(employees.flatMap(flowIds));
    const workflows=definitions.compiledWorkflows.filter(flow=>assigned.has(flow.id)).map(flow=>({
      id:flow.id,name:flow.name,domain:flow.domain,description:flow.description,
      skills:[...new Set(flow.stages.flatMap(stage=>stage.skills??[]))],
      workflowNames:Object.fromEntries(flow.composition.definitions.map(({id,name})=>[id,name])),
      stages:flow.stages.map(({id,name,mode,skills,gate,instanceId,sourceWorkflowId,phase,tasks})=>({
        id,name,mode,skills,gate,instanceId,sourceWorkflowId,phase,
        supportSkills:tasks?.flatMap(task=>task.supportSkills??[]),
      })),
    }));
    const pieces=[...new Set(workflows.flatMap(flow=>flow.skills))].map(id=>{
      const skill=skillCatalog.get(id);
      return {id,name:skill?.name??id,sha256:skill?.sha256,description:skill?.description};
    });
    return {employees:structuredClone(employees),workflows,pieces,workflowRevision:definitions.revision};
  }
  async function mutate(input,callback){
    const handle=await lock();
    try{
      const value=await get();
      if(input.revision!==value.revision&&!onlyCommandsSince(value,input.revision))throw problem('프로젝트·직원 구성이 변경되었습니다. 새로고침 후 다시 저장하세요.',409);
      const definitions=await workflowStore.get(),next=structuredClone(value),event=await callback(next,definitions);
      validateOrganization(next,definitions.workflows);
      const kind=event.type.split('.')[0];
      if(event.after&&(kind==='project'||kind==='employee'))event.history=historyContext(kind,event.after,next,definitions);
      next.revision++;next.events.push({id:randomUUID(),at:new Date().toISOString(),revision:next.revision,execution:'NOT_STARTED',...event});
      compactOrganization(next);
      if(Buffer.byteLength(JSON.stringify(next))>16*1024*1024)throw problem('프로젝트·직원 저장 한도에 도달했습니다.',413);
      await record.write(next);
      if (!await record.verify(next)) throw problem('저장 후 원문 확인에 실패했습니다.',503);
      return next;
    }finally{await handle();}
  }
  // The console routes every instruction against employees, projects and the revision only. Events and prepared
  // requests make the record grow to megabytes, so that part is kept until the saved record itself changes.
  const kept=changeCache(()=>recordVersion(file,records,'organization'),async()=>{
    const {revision,employees,projects}=await get();
    return {revision,employees,projects};
  });
  const view=async()=>structuredClone(await kept());
  return {file,get,view,async handoff(requestId,workflowId,employeeId,assignmentId,workflowRevision){
    const value=await get();
    const request=value.requests.find(request=>request.id===requestId);
    if(!request)throw problem('지시 준비 기록이 없거나 오래되어 정리되었습니다. 새로 지시를 준비하세요.',410);
    if(request?.kind==='project' && request.targetId===methodologyProjectId && !assignmentId)
      throw problem('SNC 방법론 프로젝트의 지시에서 해당 업무의 배정 단계를 선택하세요.');
    const handoff=workHandoff(request,workflowId,employeeId,assignmentId);
    const staff=new Set(value.employees.map(item=>item.id));
    const target=request.kind==='project'?value.projects.some(item=>item.id===request.targetId):
      request.kind==='employee'?staff.has(request.targetId):true;
    if(!target||(handoff.employee&&!staff.has(handoff.employee.id)))
      throw problem('지시를 준비한 뒤 대상 '+(target?'직원':names[request.kind])+'이(가) 삭제되었습니다. 현재 구성으로 새 지시를 준비하세요.',409);
    if(assignmentId!==undefined && request.workflowRevision!==workflowRevision)
      throw problem('업무 정의가 바뀌었습니다. 새 지시를 준비해 현재 단계와 인계 조건을 확인하세요.',409);
    return handoff;
  },async installMonitoring(){
    const current=await get();
    const employee=current.employees.find(e=>e.id===monitoringEmployeeId);
    const project=current.projects.find(p=>p.id===monitoringProjectId);
    if(employee&&project)return current;
    return mutate({revision:current.revision},next=>{
      const defaults=organizationDefaults();
      if(!employee)next.employees.push(defaults.employees.find(e=>e.id===monitoringEmployeeId));
      if(!project){
        const selected=defaults.projects.find(p=>p.id===monitoringProjectId);
        const staff=new Set(next.employees.map(e=>e.id));
        if(selected.stages.some(s=>s.tasks.some(t=>!staff.has(t.employeeId))))
          throw problem('모니터링 프로젝트를 등록하려면 기존 운영·개발·테스트 담당 직원을 지정하세요.',409);
        if(employee&&!employee.stages.some(s=>s.tasks.some(t=>t.workflowId==='snc-monitoring')))
          throw problem('모니터링 담당에게 모니터링·장애 개선 업무를 배정한 뒤 프로젝트를 등록하세요.',409);
        next.projects.push(selected);
      }
      return {type:'organization.monitoring.installed',employees:employee?[]:[monitoringEmployeeId],projects:project?[]:[monitoringProjectId]};
    });
  },async installLogCache(){
    const current=await this.installMonitoring();
    const {employeeStage,projectStage}=logCacheAssignments();
    const employee=current.employees.find(item=>item.id===monitoringEmployeeId);
    const project=current.projects.find(item=>item.id===monitoringProjectId);
    const staffLinked=employee.stages.some(stage=>stage.tasks.some(task=>task.workflowId===logCacheWorkflowId));
    const projectLinked=project.stages.some(stage=>stage.id===projectStage.id);
    if(staffLinked && projectLinked)return current;
    return mutate({revision:current.revision},next=>{
      if(!staffLinked)next.employees.find(item=>item.id===monitoringEmployeeId).stages.push(employeeStage);
      if(!projectLinked)next.projects.find(item=>item.id===monitoringProjectId).stages.push(projectStage);
      return {type:'organization.log-cache.installed',workflowId:logCacheWorkflowId,
        employees:staffLinked?[]:[monitoringEmployeeId],projects:projectLinked?[]:[monitoringProjectId]};
    });
  },save(kind,input){
    const key=kind==='employee'?'employees':'projects';
    if(!input||Object.keys(input).some(k=>!['revision',kind].includes(k)))throw problem('저장 요청 필드를 확인하세요.');
    return mutate(input,next=>{const entity=structuredClone(input[kind]);if(!entity||typeof entity!=='object'||Array.isArray(entity))throw problem('등록 내용을 확인하세요.');
      while(entity.id===undefined||(!input[kind].id&&next[key].some(e=>e.id===entity.id)))entity.id='snc-'+kind+'-'+randomUUID().slice(0,8);
      const before=next[key].find(e=>e.id===entity.id)||null;
      next[key]=before?next[key].map(e=>e.id===entity.id?entity:e):[...next[key],entity];
      return {type:kind+(before?'.updated':'.created'),entityId:entity.id,before,after:entity};
    });
  },remove(kind,id,input){
    if(!input||Object.keys(input).some(k=>k!=='revision'))throw problem('삭제 요청 필드를 확인하세요.');
    return mutate(input,(next,definitions)=>{const key=kind==='employee'?'employees':'projects',before=next[key].find(e=>e.id===id);if(!before)throw problem('삭제할 항목을 찾을 수 없습니다.',404);
      if(kind==='employee'&&next.projects.some(p=>p.stages.some(s=>s.tasks.some(t=>t.employeeId===id))))throw problem('프로젝트에서 사용 중인 직원입니다. 프로젝트 배정을 먼저 해제하세요.',409);
      const history=historyContext(kind,before,next,definitions);
      next[key]=next[key].filter(e=>e.id!==id);return {type:kind+'.deleted',entityId:id,before,after:null,history};
    });
  },async command(input){
    let prepared;
    const next=await mutate(input,(value,definitions)=>{
      if(input.workflowRevision!==definitions.revision)throw problem('업무 정의가 변경되었습니다. 새로고침 후 지시를 준비하세요.',409);
      // Keep the latest prepared commands; the oldest ones leave so new commands never get blocked.
      const pruned=value.requests.length>=maxPreparedRequests?value.requests.splice(0,value.requests.length-maxPreparedRequests+1).map(request=>request.id):[];
      prepared={id:randomUUID(),at:new Date().toISOString(),organizationRevision:value.revision,workflowRevision:definitions.revision,
        ...targetPlan({...value,workflows:definitions.workflows},input)};
      if(prepared.kind!=='workflow')
        prepared.history=historyContext(prepared.kind,prepared.targetSnapshot,value,definitions);
      prepared.sourceSha256=createHash('sha256').update(JSON.stringify({target:prepared.targetSnapshot,assignments:prepared.assignments,workflows:prepared.workflowDefinitions})).digest('hex');
      value.requests.push(prepared);return {type:'command.prepared',entityId:prepared.id,targetKind:prepared.kind,targetId:prepared.targetId,...(pruned.length?{pruned}:{})};
    });return {prepared,revision:next.revision};
  }};
}
