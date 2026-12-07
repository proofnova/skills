// SNC project -> virtual employee -> specialist workflow contracts.
export const methodologyProjectId='snc-project-methodology';
const methodologyPhaseKeys=['spec','design','build','review','proof'];
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const exact=(v,keys)=>{if(!v||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).some(k=>!keys.includes(k)))fail('등록 항목의 필드를 확인하세요.');};
const id=v=>{if(typeof v!=='string'||!/^[a-z0-9][a-z0-9-]{0,79}$/.test(v))fail('ID 형식을 확인하세요.');};
const text=(v,label,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v))fail(`${label}: 필수 입력과 ${max}자 한도를 확인하세요.`);};
export const specialistWorkflows=workflows=>workflows.filter(w=>w.id!=='snc-common'&&!w.required&&!w.lifecycle&&w.domain!=='common');
function requiredProjectWorkflow(projectId,assignment){
  const phase=assignment?.stageId;
  return projectId===methodologyProjectId && methodologyPhaseKeys.includes(phase) &&
    assignment.assignmentId===phase+'/'+phase ? 'snc-methodology-'+phase : undefined;
}
export function validateOrganization(value,workflows){
  if(!Array.isArray(value.employees)||value.employees.length>64||!Array.isArray(value.projects)||value.projects.length>40)fail('직원은 최대 64명, 프로젝트는 최대 40개입니다.');
  const businesses=new Set(specialistWorkflows(workflows).map(w=>w.id));
  for(const [kind,items,allowed] of [['employee',value.employees,businesses],['project',value.projects,new Set(value.employees.map(e=>e.id))]]){
    const seen=new Set();
    for(const item of items){
      exact(item,['id','name','role','description','stages']);id(item.id);text(item.name,'이름',60);text(item.role,'역할',100);text(item.description,'책임·설명',1200);
      if(seen.has(item.id))fail('ID가 중복됩니다.');seen.add(item.id);
      if(!Array.isArray(item.stages)||!item.stages.length||item.stages.length>16)fail('단계는 1개 이상 16개 이하입니다.');
      const phases=new Set(),tasks=new Set();
      for(const phase of item.stages){
        exact(phase,['id','name','mode','tasks']);id(phase.id);text(phase.name,'단계 이름',100);
        if(phases.has(phase.id)||!['sequential','parallel'].includes(phase.mode))fail('단계 ID 또는 실행 순서를 확인하세요.');phases.add(phase.id);
        if(!Array.isArray(phase.tasks)||!phase.tasks.length||phase.tasks.length>8)fail('단계마다 배정을 1개 이상 8개 이하로 추가하세요.');
        for(const task of phase.tasks){
          const field=kind==='project'?'employeeId':'workflowId';
          exact(task,kind==='project'?['id',field,'instruction','expectedOutput','acceptance']:['id',field]);id(task.id);id(task[field]);
          if(tasks.has(task.id))fail('배정 ID가 중복됩니다.');tasks.add(task.id);
          if(!allowed.has(task[field]))fail(kind==='project'?'프로젝트에는 등록된 직원만 배정할 수 있습니다.':'직원에는 전문 업무만 배정할 수 있습니다. 공통 업무·개별 스킬은 업무 내부에서 관리합니다.');
          if(kind==='project'){text(task.instruction,'담당 지시',1200);text(task.expectedOutput,'인계 산출물',600);text(task.acceptance,'완료 기준',1200);}
        }
      }
      if(tasks.size>64)fail('전체 배정은 최대 64개입니다.');
    }
  }
  // The methodology project's phase owners must hold that phase's workflow; checked on save, not only when a 지시 is prepared.
  const methodology=value.projects.find(project=>project.id===methodologyProjectId);
  if(methodology){
    const staff=new Map(value.employees.map(employee=>[employee.id,employee]));
    for(const assignment of assignmentsFor(methodology,'employee')){
      const required=requiredProjectWorkflow(methodology.id,assignment);
      const owner=staff.get(assignment.employeeId);
      if(required && !owner.stages.some(stage=>stage.tasks.some(task=>task.workflowId===required)))
        fail(`SNC 방법론 프로젝트 ‘${assignment.stageName}’ 단계의 담당 직원(${owner.name})에게 ‘${required}’ 업무를 배정하세요.`,409);
    }
  }
  return value;
}
export function assignmentsFor(entity,kind){
  let previous=[];const result=[];
  for(const stage of entity.stages){
    const ends=[];
    for(const task of stage.tasks){
      const assignmentId=stage.id+'/'+task.id;
      result.push({...structuredClone(task),assignmentId,stageId:stage.id,stageName:stage.name,mode:stage.mode,
        dependsOn:stage.mode==='sequential'&&ends.length?[ends.at(-1)]:[...previous],kind});
      ends.push(assignmentId);
    }
    previous=stage.mode==='sequential'?ends.slice(-1):ends;
  }
  return result;
}
export function resolveTarget(snapshot,input,maxRequest=5000){
  let {kind,targetId,request}=input;
  if(input.prompt!==undefined){
    text(input.prompt,'대상 지정 지시',maxRequest+1000);
    const match=/^\s*(프로젝트|직원|업무)\s+(?:"([^"\n]+)"|'([^'\n]+)'|([^:：\n]+))\s*[:：]\s*([\s\S]+)$/u.exec(input.prompt);
    if(!match)fail('프로젝트/직원/업무 이름: 요청 형식 또는 대상 선택을 사용하세요.');
    kind=({'프로젝트':'project','직원':'employee','업무':'workflow'})[match[1]];targetId=(match[2]||match[3]||match[4]).trim();request=match[5];
  }
  text(request,'지시 원문',maxRequest);
  if(!['project','employee','workflow'].includes(kind))fail('프로젝트·직원·업무 중 지시 대상을 선택하세요.');
  text(targetId,'지시 대상',160);
  const items=kind==='project'?snapshot.projects:kind==='employee'?snapshot.employees:specialistWorkflows(snapshot.workflows);
  let matches=items.filter(e=>e.id===targetId);if(!matches.length)matches=items.filter(e=>e.name===targetId);
  if(matches.length!==1)fail(matches.length?'같은 이름이 여러 개입니다. 대상 ID를 선택하세요.':'등록된 대상을 찾을 수 없습니다. 다른 기준으로 대체하지 않습니다.',matches.length?409:404);
  return {kind,target:matches[0],request};
}
export function targetPlan(snapshot,input,{maxRequest=5000}={}){
  const {kind,target,request}=resolveTarget(snapshot,input,maxRequest);
  const staff=new Map(snapshot.employees.map(e=>[e.id,e])),flows=new Map(specialistWorkflows(snapshot.workflows).map(w=>[w.id,w]));
  const assignments=kind==='project'?assignmentsFor(target,'employee').map(a=>{
    const employee=staff.get(a.employeeId);
    const available=[...new Set(employee.stages.flatMap(s=>s.tasks.map(t=>t.workflowId)))];
    const required=requiredProjectWorkflow(target.id,a);
    if(required && !available.includes(required))
      fail(`‘${a.stageName}’ 단계의 담당 직원에게 ‘${flows.get(required)?.name??required}’ 업무를 배정하세요.`,409);
    return {...a,employee:structuredClone(employee),workflowCandidates:required?[required]:available};
  }):
    kind==='employee'?assignmentsFor(target,'workflow').map(a=>({...a,employeeId:target.id,workflowCandidates:[a.workflowId]})):
    [{assignmentId:'direct',kind:'workflow',workflowId:target.id,workflowCandidates:[target.id],dependsOn:[]}];
  const workflowIds=[...new Set(assignments.flatMap(a=>a.workflowCandidates))];
  if(workflowIds.some(id=>!flows.has(id)))fail('배정 업무가 변경되었습니다. 구성을 다시 확인하세요.',409);
  return {kind,targetId:target.id,targetName:target.name,request,targetSnapshot:structuredClone(target),assignments,
    workflowDefinitions:workflowIds.map(id=>structuredClone(flows.get(id))),
    commonWorkflowId:'snc-common',execution:'NOT_STARTED',status:'READY_FOR_WORK_PLANNING',
    guidance:'작업 전에 분석 범위를 확인하세요. 프로젝트의 파일 지도에서 파일·심볼을, 리소스 지도에서 API·설정·자원을 확인하고 Wiki 근거를 대조하세요. 담당자에게 배정된 업무 후보 중 필요한 업무를 선택해 인계하세요.',
    handoffRule:'뒤 단계는 앞 단계의 실제 산출물·검증 근거를 확인한 후 진행합니다. 병렬 배정은 모두 확인한 후 다음 단계로 인계합니다. 프로젝트·직원 등록과 지시 준비는 실제 실행 완료를 의미하지 않습니다.'};
}
export function workHandoff(request,workflowId,employeeId,assignmentId){
  if(!request?.workflowDefinitions?.some(flow=>flow.id===workflowId))
    fail('선택한 업무를 연결할 지시 준비 기록을 확인하세요.',400);
  const result={requestId:request.id};
  if(assignmentId!==undefined){
    const selected=request.assignments.find(item=>item.assignmentId===assignmentId && item.workflowCandidates?.includes(workflowId));
    if(!selected || (request.kind==='project' && !selected.employee) ||
        (employeeId && employeeId!==(selected.employee?.id??selected.employeeId)))
      fail('저장된 지시에서 해당 업무와 배정 단계를 다시 선택하세요.');
    if(request.kind==='project'){
      const required=requiredProjectWorkflow(request.targetId,selected);
      if(required && workflowId!==required)
        fail('SNC 방법론 프로젝트의 이 단계에는 지정된 방법론 업무를 연결하세요.');
      result.project={id:request.targetId,name:request.targetName};
      result.employee={id:selected.employee.id,name:selected.employee.name};
    }else if(request.kind==='employee')result.employee={id:request.targetId,name:request.targetName};
    const byId=new Map(request.assignments.map(item=>[item.assignmentId,item]));
    result.assignment={id:selected.assignmentId,stageId:selected.stageId,stageName:selected.stageName,mode:selected.mode,
      instruction:selected.instruction,expectedOutput:selected.expectedOutput,acceptance:selected.acceptance,
      prerequisites:(selected.dependsOn??[]).map(id=>{
        const item=byId.get(id);
        return {id,stageName:item?.stageName,name:item?.employee?.name??request.workflowDefinitions.find(flow=>flow.id===item?.workflowId)?.name,
          expectedOutput:item?.expectedOutput};
      })};
    result.request=request.request;
    return result;
  }
  if(request.kind==='employee'){
    if(employeeId&&employeeId!==request.targetId)fail('직원 지시와 담당자가 일치하지 않습니다.');
    result.employee={id:request.targetId,name:request.targetName};
  }else if(request.kind==='project'){
    result.project={id:request.targetId,name:request.targetName};
    const eligible=new Map(request.assignments.filter(a=>a.employee&&a.workflowCandidates.includes(workflowId))
      .map(a=>[a.employee.id,a.employee]));
    const employee=employeeId?eligible.get(employeeId):eligible.size===1?[...eligible.values()][0]:null;
    if(!employee)fail('이 지시에 배정된 담당 직원을 선택하세요.');
    result.employee={id:employee.id,name:employee.name};
  }else if(employeeId)fail('직원 배정이 저장된 지시를 선택하세요.');
  return result;
}
export function organizationProjection(kind,entities,employees,workflows){
  const items=kind==='project'?employees:specialistWorkflows(workflows),byId=new Map(items.map(e=>[e.id,e])),nodes=[],edges=[],used=new Set();
  for(const entity of entities){
    const rid='workflow:'+entity.id;
    nodes.push({id:rid,refId:entity.id,kind:'workflow',entityKind:kind,label:entity.name,domain:'development',summary:entity.role+' · '+entity.description,
      mapStages:entity.stages.map(s=>({id:s.id,mode:s.mode,tasks:s.tasks.map(t=>({pieceId:(kind==='project'?'employee:':'business:')+(t.employeeId||t.workflowId)}))}))});
    for(const stage of entity.stages)for(const task of stage.tasks){
      const childId=task.employeeId||task.workflowId,child=byId.get(childId);if(!child)continue;
      const cid=(kind==='project'?'employee:':'business:')+childId;
      edges.push({source:rid,target:cid,relation:'uses-skill',basis:stage.name+' · '+(stage.mode==='parallel'?'병렬':'순차')});
      if(!used.has(cid)){used.add(cid);nodes.push({id:cid,refId:child.id,kind:'skill',entityKind:kind==='project'?'employee':'workflow',label:child.name,initials:child.initials||(kind==='project'?child.name.replace(/\s/g,'').slice(0,3):({'snc-development':'DV','snc-code':'CD','snc-testing':'QA','snc-esh':'ESH','snc-erp':'ERP','snc-monitoring':'MON'})[child.id]||child.name.slice(0,2)),domain:child.domain||'testing',summary:(child.role?child.role+' · ':'')+child.description,openTarget:{kind:kind==='project'?'employee':'workflow',id:child.id}});}
    }
  }
  return {nodes,edges};
}
