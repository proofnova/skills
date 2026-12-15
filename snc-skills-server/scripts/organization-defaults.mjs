// SNC virtual roles: configurations, never employment or measured performance.
import {createHash} from 'node:crypto';
import {methodologyProjectId} from '../src/organization-model.mjs';
export {methodologyProjectId};
const stage=(name,ids,mode='sequential')=>({id:'phase-1',name,mode,tasks:ids.map((workflowId,i)=>({id:'work-'+i,workflowId}))});
export const monitoringEmployeeId='snc-staff-monitoring';
export const monitoringProjectId='snc-project-monitoring';
export const logCacheWorkflowId='snc-log-cache';
export const assignmentUpgradeId='organization-assignments-2026-12';
export const analysisEmployeeId='snc-staff-analysis';
export const analysisProjectId='snc-project-analysis';
export const analysisUpgradeId='organization-analysis-2026-12';

// Assignments added after first release: methodology bugfix/retro owners and the ESH handoff.
export function supportAssignments(){
  return {
    employees:[
      ['snc-staff-methodology-build',{id:'bugfix',name:'결함 수정',mode:'sequential',tasks:[{id:'bugfix',workflowId:'snc-methodology-bugfix'}]}],
      ['snc-staff-methodology-proof',{id:'retro',name:'개발 회고',mode:'sequential',tasks:[{id:'retro',workflowId:'snc-methodology-retro'}]}],
    ],
    projects:[
      ['snc-project-esh',{id:'esh-handoff',name:'현장 적용 인계',mode:'sequential',tasks:[{
        id:'esh-handoff',employeeId:'snc-staff-esh',
        instruction:'통제 검증 결과·미해결 위험·현장 승인 주체와 적용 일정을 정리해 현장에 인계하세요.',
        expectedOutput:'현장 적용 인계서·승인 요청 목록·미해결 통제',
        acceptance:'현장 승인 전에는 완료로 표시하지 않고, 미해결 통제와 테스트 결함을 담당·기한과 함께 보존해야 합니다.',
      }]}],
    ],
  };
}
// Adds missing support assignments to existing entities only; never recreates deleted ones.
export function applySupportAssignments(value){
  const {employees,projects}=supportAssignments(),applied={employees:[],projects:[]};
  const staff=new Set(value.employees.map(item=>item.id));
  for(const [kind,list,key] of [['employees',employees,'workflowId'],['projects',projects,'employeeId']]){
    for(const [entityId,stage] of list){
      const entity=value[kind].find(item=>item.id===entityId);
      if(!entity||entity.stages.length>=16)continue;
      if(entity.stages.some(item=>item.id===stage.id||(kind==='employees'&&item.tasks.some(task=>task.workflowId===stage.tasks[0].workflowId))))continue;
      if(kind==='projects'&&(!staff.has(stage.tasks[0][key])||entity.stages.reduce((sum,item)=>sum+item.tasks.length,0)>=64))continue;
      entity.stages.push(structuredClone(stage));
      applied[kind].push(entityId);
    }
  }
  return applied;
}

export function methodologyOrganization() {
  const phases = [
    ['spec', '요구사항 담당', '목표를 확인하고 정상·예외 수용 조건을 명세한 뒤 독립 범위 검토를 요청합니다.',
      '요구사항 명세 · G1 승인', 'REQ-ID·우선순위·EARS·정상/예외 수용 조건을 작성하고 범위 확정을 확인하세요.',
      '요구사항 명세, 독립 범위 검토, G1 승인', '각 요구에 검사 가능한 수용 조건이 있고 미해결 범위 결정을 기록했습니다.'],
    ['design', '설계 담당', '명세를 기능 목록에 연결하고 대안 평가와 독립 설계 확인에 책임을 집니다.',
      '설계 확정 · G3 승인', '승인된 G1 명세로 설계 대안을 비교하고 기능 목록과 승인본 해시를 보존하세요.',
      '설계서, 기능 목록, 범위 검사, G3 승인 설계 SHA-256', '설계와 기능 목록이 요구를 포함하고 독립 명세 검토를 완료했습니다.'],
    ['build', '구현 담당', '격리 검사 환경을 준비하고 확인된 실패를 수정하며 변경 트리를 검증 담당에게 전달합니다.',
      '하네스 · 기능 구현', '스모크, 수정 전 실패, 최소 수정, 빠른 검사, 같은 트리 독립 확인을 기능별로 기록하세요.',
      '하네스, 실패·통과 근거, 기능별 변경 및 같은 트리 식별자', '선택한 기능의 실제 실패와 수정 후 검증을 추적할 수 있습니다.'],
    ['review', '독립 리뷰 담당', '구현 담당과 분리하여 같은 변경 트리의 전체 회귀 및 남은 결함을 평가합니다.',
      '전체 회귀 · 독립 리뷰', '동일 변경 트리의 기능·권한·오류·회귀를 재실행하고 미실행과 미해결 결함을 보고하세요.',
      '독립 실행 결과, 결함 심각도, 미검증 범위', 'Critical·High 미해결 건수가 0이며 검토 대상 트리가 일치합니다.'],
    ['proof', '증적·승인 담당', '요구–검사–리비전 추적과 승인 기록을 보관하고 후속 검증을 인계합니다.',
      '증적 검토 · G6 승인', 'G3 해시와 독립 리뷰 리비전을 대조하고 요구부터 검사·결과까지 연결한 뒤 G6 승인을 남기세요.',
      '추적표, 검사·커버리지 증적, G6 승인', '구현자와 독립 검증자가 구분되고 G3 설계 및 G6 검증 근거가 연결됩니다.'],
  ];
  const employees = phases.map(([key,name,description])=>({
    id:'snc-staff-methodology-'+key, name, role:'SNC 방법론 · '+name, description,
    stages:[stage('담당 업무',['snc-methodology-'+key])],
  }));
  for(const [employeeId,support] of supportAssignments().employees)
    employees.find(item=>item.id===employeeId).stages.push(structuredClone(support));
  const project = {
    id:methodologyProjectId, name:'SNC 방법론 · 개발 과제', role:'요구·설계·구현·독립 리뷰·증적 승인',
    description:'하나의 지시에서 다섯 담당자가 승인된 요구와 설계, 변경·검사 결과를 순차 인계합니다. 결함 수정과 회고는 필요할 때 별도 업무로 실행합니다.',
    stages:phases.map(([key,,,name,instruction,expectedOutput,acceptance],index)=>({
      id:key, name, mode:'sequential',
      tasks:[{id:key,employeeId:employees[index].id,instruction,expectedOutput,acceptance}],
    })),
  };
  return {employees, project};
}
// The analysis employee and project for organizations installed before they existed: added once, only what is
// missing, and the project only when its staff are still there.
export function applyAnalysis(value,workflowIds){
  const defaults=organizationDefaults(),applied={employees:[],projects:[]};
  if(!workflowIds.has('snc-analysis'))return applied;
  if(!value.employees.some(item=>item.id===analysisEmployeeId)&&value.employees.length<64){
    value.employees.push(structuredClone(defaults.employees.find(item=>item.id===analysisEmployeeId)));
    applied.employees.push(analysisEmployeeId);
  }
  const project=defaults.projects.find(item=>item.id===analysisProjectId);
  const staff=new Set(value.employees.map(item=>item.id));
  if(!value.projects.some(item=>item.id===analysisProjectId)&&value.projects.length<40&&
      project.stages.every(stage=>stage.tasks.every(task=>staff.has(task.employeeId)))){
    value.projects.push(structuredClone(project));
    applied.projects.push(analysisProjectId);
  }
  return applied;
}
// 2026-12-15 consolidation: fewer roles, same work. 서윤 (planning) only ran the development 업무, whose first stage
// is requirements, so 도윤 plans and builds; 지후 (operations) held exactly 시우's 업무, so 시우 also reviews operations
// readiness. Existing organizations are upgraded once:
// - a default employee or project still exactly as released is replaced by its new default;
// - a retired employee still exactly as released leaves, and every project that used them is rewritten — a planning
//   task beside others is dropped (the next owner's 업무 plans), a planning-only phase folds its instruction into the
//   next phase, and other tasks go to the successor. Anything the user changed is kept as it is.
export const consolidationUpgradeId='organization-consolidation-2026-12';
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,16);
const retired={'snc-staff-planning':{successor:'snc-staff-development',released:'7641c5ad139a4df6',plans:true},
  'snc-staff-operations':{successor:'snc-staff-evidence',released:'9dd97b67f0ca4e2a'}};
const released={employees:{'snc-staff-development':'1bb5e22d27a7a1de','snc-staff-testing':'c204ececbaf3457e','snc-staff-evidence':'21053581735f986f'},
  projects:{'snc-project-product':'5293cbc5ae932842','snc-project-erp':'9b5d9e64a3e359a0','snc-project-esh':'bc3d83daeac3b04a',
    'snc-project-analysis':'b69a168758907366','snc-project-monitoring':'5ed45ddb629b54a8'}};
const joined=(a,b,separator,max)=>(a===b?a:a+separator+b).slice(0,max);
export function applyConsolidation(value){
  const defaults=organizationDefaults(),applied={employees:[],projects:[],removed:[]};
  for(const key of ['employees','projects'])value[key]=value[key].map(item=>{
    if(released[key][item.id]!==fingerprint(item))return item;
    applied[key].push(item.id);
    return structuredClone(defaults[key].find(fresh=>fresh.id===item.id));
  });
  const staff=new Set(value.employees.map(item=>item.id));
  for(const [id,{successor,released:print,plans}] of Object.entries(retired)){
    const employee=value.employees.find(item=>item.id===id);
    if(!employee||fingerprint(employee)!==print||!staff.has(successor))continue;
    for(const project of value.projects){
      let changed=false;
      for(let index=0;index<project.stages.length;index++){
        const stage=project.stages[index];
        if(!stage.tasks.some(task=>task.employeeId===id))continue;
        changed=true;
        const next=project.stages[index+1];
        if(plans&&stage.tasks.some(task=>task.employeeId!==id)){stage.tasks=stage.tasks.filter(task=>task.employeeId!==id);continue;}
        if(plans&&next){
          const [first]=next.tasks,mine=stage.tasks[0];
          Object.assign(first,{instruction:joined(mine.instruction,first.instruction,' 그다음 ',1200),
            expectedOutput:joined(mine.expectedOutput,first.expectedOutput,' · ',600),acceptance:joined(mine.acceptance,first.acceptance,' ',1200)});
          project.stages.splice(index--,1);
          continue;
        }
        for(const task of stage.tasks)if(task.employeeId===id)task.employeeId=successor;
        // The successor now has two tasks in one phase: one task carries both.
        const seen=new Map();
        stage.tasks=stage.tasks.filter(task=>{
          const kept=seen.get(task.employeeId);
          if(!kept){seen.set(task.employeeId,task);return true;}
          Object.assign(kept,{instruction:joined(kept.instruction,task.instruction,' ',1200),
            expectedOutput:joined(kept.expectedOutput,task.expectedOutput,' · ',600),acceptance:joined(kept.acceptance,task.acceptance,' ',1200)});
          return false;
        });
      }
      if(changed&&!applied.projects.includes(project.id))applied.projects.push(project.id);
    }
    value.employees=value.employees.filter(item=>item.id!==id);
    applied.removed.push(id);
  }
  return applied;
}
export function logCacheAssignments(){
  return {
    employeeStage:{id:'log-cache-management',name:'로그 캐시 관리',mode:'sequential',tasks:[{id:'log-cache-work',workflowId:logCacheWorkflowId}]},
    projectStage:{id:'log-cache-verification',name:'로그 캐시 보관·정리 검증',mode:'sequential',tasks:[{
      id:'log-cache-check',employeeId:monitoringEmployeeId,
      instruction:'프로젝트 캐시 지도에서 로그 파일명과 만료를 확인하고, 키 제거 뒤 캐시 사본과 원본의 상태를 검증하세요.',
      expectedOutput:'로그 파일명별 캐시 목록과 만료·삭제 검증 기록',
      acceptance:'같은 이름의 로그가 분리되고 키가 사라지면 캐시 사본이 정리되며 원본은 보존돼야 합니다.',
    }]},
  };
}
export function organizationDefaults(){
  const employees=[
    ['development','도윤','요구 정리·개발·코드 구현','요구 원문·대상·완료 조건과 미확정 사항을 먼저 정리한 뒤, 확정 범위의 변경과 자체 검사를 수행하며 기존 정상 기능과 사용자 변경을 보존합니다.',['snc-development','snc-code']],
    ['testing','민서','독립 테스트·사용자 검증·공개 테스트','개발 결과를 요구와 대조해 정상·오류·회귀 경로를 확인하고 실제 결과와 미실행 항목을 구분합니다. 공개 테스트 브라우저가 연결되어 있으면 같은 테스트를 보는 사람 브라우저마다 사람 속도로, 마우스를 보이며 진행합니다.',['snc-testing']],
    ['esh','하린','ESH 절차·통제 검토','현장·관할·기준일·근거와 위험·통제·허가·검증을 구분합니다. 현장 승인을 대신하지 않습니다.',['snc-esh']],
    ['erp','유진','ERP 프로세스·정합성','프로세스·인터페이스·권한·트랜잭션·대사를 점검합니다. 확인하지 않은 고객 설정이나 실제 전표 처리를 주장하지 않습니다.',['snc-erp']],
    ['evidence','시우','코드·기술 근거·운영 준비 검토','기술 출처·버전·재현 조건과 증적, 의존성·관측·장애 복구와 인계 조건을 검토합니다. 검색 적중과 실제 실행 검증을 구분하고, 별도 지시 없는 배포·운영 변경을 수행하지 않습니다.',['snc-code','snc-testing']],
    ['monitoring','가온','서비스 모니터링·장애 대응','서비스 기준선과 경보를 확인하고 원인·영향·복구 지표를 연결합니다. 승인된 운영 변경 상태와 관측 근거를 남깁니다.',['snc-monitoring']],
    ['analysis','하은','데이터·업무 분석','분석 질문과 판단 기준을 정하고 자료 품질을 확인한 뒤, 가설을 검증해 원인·영향과 권고를 근거와 함께 정리합니다. 확인하지 않은 수치나 인과를 단정하지 않습니다.',['snc-analysis']],
  ].map(([id,name,role,description,ids])=>({id:'snc-staff-'+id,name,role,description,stages:[stage('담당 업무',ids)]}));
  const make=(id,name,role,description,phases)=>({id:'snc-project-'+id,name,role,description,stages:phases.map(([name,mode,assignments],i)=>({id:'phase-'+(i+1),name,mode,tasks:assignments.map(([person,instruction,expectedOutput,acceptance],j)=>({id:'assignment-'+i+'-'+j,employeeId:'snc-staff-'+person,instruction,expectedOutput,acceptance}))}))});
  const projects=[
    // The development 업무 starts with its own requirements stage, so the work is planned and built by one owner.
    make('product','제품 개발·독립 검증','개발·테스트 협업','요구 정리부터 구현·독립 검증·운영 인계까지 연결합니다.',[
      ['요구 정리·개발·자체 검사','sequential',[['development','요구 원문·유지 범위·완료 조건을 정리한 뒤, 확정 범위의 기능을 구현하고 자체 검사를 수행하세요.','요구 계약·변경 파일·검사 결과','사실과 가정을 구분하고 원문 요구가 누락되지 않아야 하며, 요구별 구현 위치와 실제 검사 근거를 연결하세요.']]],
      ['독립 테스트','sequential',[['testing','앞 단계 산출물로 정상·오류·회귀·사용자 흐름을 검증하세요.','재현 절차·결과·결함 목록','미실행을 통과로 표시하지 말고 현재 변경 버전의 근거를 남기세요.']]],
      ['운영 인계','sequential',[['evidence','실행 조건·제약·복구 절차를 정리하세요.','운영 인계서','실패·미해결 항목을 보존하고 별도 배포 지시를 확인하세요.']]],
    ]),
    make('erp','ERP 연계 변경·대사','ERP·개발·QA 협업','프로세스 영향과 구현·정합성 검증을 연결합니다.',[
      ['영향 분석','parallel',[['erp','업무·권한·인터페이스와 대사 기준을 확인하세요.','프로세스 영향·대사 기준','고객 설정과 미확인 가정을 구분하세요.'],['evidence','기술 버전·의존성·변경 경계를 확인하세요.','기술 근거·호환 조건','원출처와 실제 대상 버전을 연결하세요.']]],
      ['구현','sequential',[['development','승인된 연계 변경을 구현하고 자체 검증하세요.','변경 파일·계약 검사','멱등·권한·오류 응답을 포함하세요.']]],
      ['정합성·독립 검증','parallel',[['erp','샌드박스의 건수·금액·통화·기간과 재처리를 확인하세요.','대사·재처리 결과','실제 확인한 환경·결과와 미실행을 구분하세요.'],['testing','변경 계약·오류·회귀를 독립 검증하세요.','테스트 결과·결함','선행 산출물의 동일 버전으로 검사하세요.']]],
      ['인계','sequential',[['evidence','복구·관측·운영 전환 조건을 정리하세요.','검증 증거·복구 계획','대사 차이나 테스트 실패가 남으면 완료로 표시하지 마세요.']]],
    ]),
    make('esh','ESH 업무 개선·통제 검증','ESH·제품 협업','현장 요구·제품 변경·통제 검증과 인계를 연결합니다.',[
      ['절차·요구 확인','sequential',[['esh','현장 절차·위험·통제·권한·적용 근거를 확인하세요.','절차·통제·검증 기준','법령 참고와 실제 현장 승인을 구분하세요.']]],
      ['업무 기능 구현','sequential',[['development','사용자 흐름·대상·완료 조건을 정리한 뒤, 확정된 업무 화면과 계약을 구현하세요.','요구 계약·변경·자체 검사','미확정 승인 주체와 제외 범위를 명시하고, 입력·권한·오류·접근성 조건을 확인하세요.']]],
      ['통제·독립 검증','parallel',[['esh','통제와 증빙·현장 적용 범위를 대조하세요.','통제 검증 근거','실제 점검과 설계 검토를 구분하세요.'],['testing','정상·권한 거부·회귀와 사용자 흐름을 검사하세요.','독립 검사·결함 목록','미해결 통제·결함을 보존하세요.']]],
    ]),
    // The analysis 업무 starts with its own question stage, so the analyst agrees the question and analyzes it.
    make('analysis','데이터·업무 분석','분석·독립 검토 협업','질문을 합의하고 자료로 원인·영향을 분석한 뒤, 독립 검토를 거쳐 근거 있는 결론과 권고를 인계합니다.',[
      ['질문 합의·자료 분석','sequential',[['analysis','분석으로 답할 질문, 결정에 쓰일 곳, 대상·기간·지표와 완료 조건을 정한 뒤, 자료 출처와 품질을 확인하고 가설을 검증해 원인·영향을 정량화하세요.','분석 질문·판단 기준·자료 목록·품질 처리·가설 검증·기여도 분석','질문마다 결정과 판단 기준이 연결되고, 자료 추출 조건과 건수가 기록되며 관찰과 추론이 구분돼야 합니다.']]],
      ['독립 검토','parallel',[['evidence','분석에 쓴 자료·계산·출처를 같은 조건으로 재현해 근거를 검토하세요.','재현 결과·근거 검토 의견','핵심 수치가 재현되고 불일치는 원인과 함께 보고돼야 합니다.'],['testing','결론의 반례·누락 세그먼트·측정 오류 가능성을 점검하세요.','반례·누락 점검 결과','반증 조건을 실제로 확인하고 미확인 항목은 통과로 세지 않아야 합니다.']]],
      ['결론·권고 인계','sequential',[['analysis','질문별 결론과 권고를 근거·한계·확인 지표와 함께 정리해 인계하세요.','분석 보고서·권고·후속 과제','모든 결론에 수치 근거·출처·한계가 붙고 검토 의견이 반영돼야 합니다.']]],
    ]),
    make('monitoring','서비스 모니터링·장애 개선','모니터링·운영·개발·독립 QA','운영 신호를 확인하고 장애 원인을 좁혀 수정한 뒤, 서비스 복구와 재발 방지를 검증합니다.',[
      ['이상 감지·영향 평가','sequential',[['monitoring','서비스·환경·시간대·기준선을 정하고 메트릭·로그·트레이스에서 이상과 사용자 영향을 좁히세요.','관측 근거·시간선·영향 범위','결측·무트래픽·조회 실패를 구분하고 실제 대상과 조회 근거를 남기세요.']]],
      ['원인·변경 범위 확인','parallel',[['monitoring','정상 대조군과 실패 요청을 비교해 원인 가설을 검증하세요.','재현 절차·원인 근거','관측된 사실, 가설, 반증 조건을 구분하세요.'],['evidence','허용된 운영 변경 범위·의존성 영향·복구 조건을 정리하세요.','변경 경계·복구 절차','조회·검토용 적용·운영 반영 상태를 구분하세요.']]],
      ['문제 수정·자체 검사','sequential',[['development','재현된 문제에 한해 코드·설정을 수정하고 격리 환경에서 실패 사례 검사를 실행하세요.','변경 파일·자체 검사·되돌리기 지점','수정 버전과 변경 전후 결과를 재현 절차에 연결하세요.']]],
      ['독립 회귀·복구 검증','parallel',[['testing','같은 입력으로 변경 전 실패와 수정 후 결과를 확인하고 관련 기능을 독립 회귀 검증하세요.','재현·회귀 결과와 미해결 결함','미실행과 실패를 통과에 포함하지 마세요.'],['monitoring','실제 변경이 적용된 서비스에서 대조 구간과 같은 기준으로 사용자 경로·오류율·지연을 확인하세요.','복구 관측표·추가 관측 조건','동일 서비스·버전과 충분한 표본을 확인하고 기준 미달이면 완료를 보류하세요.']]],
      ['재발 방지·운영 인계','sequential',[['monitoring','장애 시간선·복구 증거·미해결 위험을 정리하고 재발 경보와 예방 과제의 담당·기한을 정하세요.','장애 기록·경보 검증·예방 과제','예방 과제와 실제 검증 방법을 연결하고 관측 범위를 명시하세요.']]],
    ]),
  ];
  const {employeeStage,projectStage}=logCacheAssignments();
  employees.find(item=>item.id===monitoringEmployeeId).stages.push(employeeStage);
  projects.find(item=>item.id===monitoringProjectId).stages.push(projectStage);
  for(const [projectId,support] of supportAssignments().projects)
    projects.find(item=>item.id===projectId).stages.push(structuredClone(support));
  const methodology=methodologyOrganization();
  return {employees:[...employees,...methodology.employees],projects:[...projects,methodology.project]};
}
