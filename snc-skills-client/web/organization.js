import {mountProjectMaps} from '/project-maps-view.mjs';
import {createWorkflowMap,organizationProjection} from './graph3d.js';
import {reportButton} from './report-view.mjs';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const names={project:'프로젝트',employee:'직원',workflow:'업무'};
// Korean particle by final consonant: josa('프로젝트','을','를') -> '프로젝트를'.
const josa=(word,withFinal,withoutFinal)=>{const code=String(word).trim().slice(-1).charCodeAt(0)-0xac00;
  return word+(code>=0&&code<=11171&&code%28!==0?withFinal:withoutFinal);};
// Short avatar/map labels: drop the shared "SNC 방법론 ·" prefix and a trailing "담당" so names stay distinct.
const fixedInitials={'snc-development':'DV','snc-code':'CD','snc-testing':'QA','snc-esh':'ESH','snc-erp':'ERP','snc-monitoring':'MON','snc-log-cache':'LOG',
  'snc-methodology':'방법','snc-methodology-spec':'요구','snc-methodology-design':'설계','snc-methodology-build':'구현','snc-methodology-review':'리뷰',
  'snc-methodology-proof':'증적','snc-methodology-bugfix':'결함','snc-methodology-retro':'회고'};
const short=(v,id)=>{if(fixedInitials[id])return fixedInitials[id];
  const words=String(v??'').replace(/^SNC\s*방법론\s*·\s*/u,'').replace(/\s*담당$/u,'').match(/[\p{L}\p{N}]+/gu)||['?'];
  return /[가-힣]/u.test(words[0])?words.join('').slice(0,2):(words.length>1?words.map(w=>w[0]).join('').slice(0,3):words[0].slice(0,3)).toUpperCase();};
const specialists=data=>data.workflows.filter(w=>w.id!=='snc-common'&&!w.required&&!w.lifecycle&&w.domain!=='common');
const eventLabels={'organization.defaults.installed':'기본 구성','organization.methodology.installed':'방법론 구성 추가',
  'organization.assignments.upgraded':'배정 추가','organization.monitoring.installed':'모니터링 구성 추가','organization.log-cache.installed':'로그 캐시 업무 추가'};
const eventLabel=type=>eventLabels[type]||(type.endsWith('created')?'등록':type.endsWith('deleted')?'삭제':'수정');
export function createOrganizationUI({getData,api,refresh,redraw,showModal,toast,openWorkflow,openTask}){
  const selected={project:null,employee:null};let map=null,keptMap,freshMap=false,disposeProjectMaps,editorEpoch=0;
  const org=()=>getData().organization||{revision:0,projects:[],employees:[],events:[],requests:[]};
  const items=kind=>kind==='project'?org().projects:kind==='employee'?org().employees:specialists(getData());
  const find=(kind,id)=>items(kind).find(e=>e.id===id);
  const modal=document.querySelector('#modal');modal.addEventListener('close',()=>{editorEpoch++;modal.classList.remove('org-wide-modal');});
  const action=(kind,id,verb,label,cls='secondary',requestId='')=>`<button type="button" class="button ${cls}" data-org-action="${verb}" data-org-kind="${kind}" data-org-id="${esc(id)}"${requestId?` data-org-request="${esc(requestId)}"`:''}>${label}</button>`;
  function open(kind,id,requestId,assignmentId){
    if(!id)return;
    if(kind==='workflow'){openWorkflow(id,requestId,assignmentId);return;}
    selected[kind]=id;const route=kind==='project'?'projects':'employees';
    if(location.hash==='#'+route)redraw();else location.hash=route;
  }
  const workflowLinks=staff=>[...new Set(staff.stages.flatMap(stage=>stage.tasks.map(task=>task.workflowId)))]
    .map(id=>find('workflow',id)).filter(Boolean);
  const projectLinks=staff=>org().projects.flatMap(project=>{
    const stages=project.stages.filter(stage=>stage.tasks.some(task=>task.employeeId===staff.id));
    return stages.length?[{project,stages}]:[];
  });
  function linkedButtons(title,kind,items) {
    if(!items.length)return '';
    return `<div class="org-live-links" aria-label="${esc(title)}"><strong>${esc(title)}</strong>${items.map(item=>
      action(kind,item.id,'open',esc(item.name)+' ↗','secondary')).join('')}</div>`;
  }
  function workLinks(id) {
    const staff=org().employees.filter(person=>workflowLinks(person).some(work=>work.id===id));
    if(!staff.length)return '';
    const projects=[...new Map(staff.flatMap(person=>projectLinks(person).map(({project})=>[project.id,project]))).values()];
    return `<section class="org-linked-details">${linkedButtons('배정 직원','employee',staff)}
      ${linkedButtons('직원 배정 프로젝트','project',projects)}</section>`;
  }
  function detail(kind,item){
    if(!item)return '<div class="empty-state"><h3>'+josa(names[kind],'을','를')+' 선택하세요</h3><p>지도나 목록에서 배정과 단계별 인계 기준을 확인할 수 있습니다.</p></div>';
    const childKind=kind==='project'?'employee':'workflow';
    const phases=item.stages.map((stage,index)=>`<li>
      <div class="org-phase-head"><span>${String(index+1).padStart(2,'0')}</span><h3>${esc(stage.name)}</h3>
      <span class="outline-badge">${stage.mode==='parallel'?'병렬 배정':'순차 배정'}</span></div>
      <div class="org-assignments">${stage.tasks.map(task=>{
        const child=find(childKind,task.employeeId??task.workflowId);
        const contract=kind==='project'?`<p>${esc(task.instruction)}</p><dl><dt>인계 산출물</dt><dd>${esc(task.expectedOutput)}</dd><dt>완료 기준</dt><dd>${esc(task.acceptance)}</dd></dl>
          ${child?linkedButtons('연결된 업무','workflow',workflowLinks(child)):''}`:`<p>${esc(child?.description)}</p>`;
        return `<article><div class="org-assignee"><span class="org-mini-avatar">${esc(short(child?.name||'?',child?.id))}</span><div>
          <h4>${esc(child?.name||'연결 확인 필요')}</h4><small>${esc(child?.role||child?.subtitle)}</small></div>
          ${child?action(childKind,child.id,'open',names[childKind]+' 보기'):''}</div>${contract}</article>`;
      }).join('')}</div></li>`).join('');
    const links=kind==='employee'?projectLinks(item):[];
    const participating=links.length?`<section class="org-linked-details"><h3>참여 프로젝트</h3>${links.map(({project,stages})=>
      `<div class="org-participation">${action('project',project.id,'open',esc(project.name)+' ↗')}
      <span>${esc(stages.map(stage=>stage.name).join(' · '))}</span></div>`).join('')}</section>`:'';
    const touches=event=>event.entityId===item.id||[event.employees,event.projects,event.supportAssignments?.employees,event.supportAssignments?.projects]
      .some(ids=>Array.isArray(ids)&&ids.includes(item.id));
    const revisions=org().events.filter(touches).slice(-8).reverse();
    return `<div class="org-detail-head"><span class="org-avatar">${esc(short(item.name,item.id))}</span><div>
      <span class="eyebrow">${kind==='project'?'PROJECT':'VIRTUAL SPECIALIST'}</span><h2>${esc(item.name)}</h2><p>${esc(item.role)}</p></div></div>
      <p class="org-description">${esc(item.description)}</p><div class="org-actions">
      ${action(kind,item.id,'command',kind==='project'?'프로젝트에 지시':'직원에게 지시','primary')}
      ${action(kind,item.id,'edit',names[kind]+' 수정')}${action(kind,item.id,'delete','삭제')}
      <button type="button" class="button secondary" data-history-kind="${kind}" data-history-target="${esc(item.id)}">이력 지도</button>
      ${reportButton(kind,item.id)}</div>
      ${kind==='project'?'<section class="project-maps" aria-label="프로젝트 지도"></section>':participating}
      <ol class="org-phases">${phases}</ol><div class="org-records"><h3>구성 변경 이력</h3>
      ${revisions.map(event=>`<p><b>${esc(eventLabel(event.type))}</b>
        <time>${esc(new Date(event.at).toLocaleString('ko-KR'))}</time><small>구성 r${event.revision}</small></p>`).join('')||'<p>기본 구성입니다.</p>'}</div>`;
  }
  function render(kind,title=names[kind]){
    const list=items(kind),count=list.reduce((n,e)=>n+e.stages.reduce((a,s)=>a+s.tasks.length,0),0),chosen=find(kind,selected[kind]);
    if(!chosen)selected[kind]=null;
    const label=names[kind],child=kind==='project'?'직원':'업무';
    const requests=org().requests.filter(request=>request.kind===kind&&(!chosen||request.targetId===chosen.id));
    return `<div class="page-heading"><div><h1>${esc(title)}</h1><p>${kind==='project'?'프로젝트별 담당 직원과 단계별 인계 기준을 확인하세요.':'역할과 책임을 정하고, 필요한 전문 업무를 배정하세요.'}</p></div>${action(kind,'','edit','+ '+label+' 등록','primary')}</div><section class="org-intro"><div><span class="eyebrow">SNC COLLABORATION</span><h2>${kind==='project'?'혼자 하는 일에서, 함께 끝내는 흐름으로.':'담당 업무를 명확하게, 검증과 인계까지.'}</h2><p>${kind==='project'?'프로젝트는 직원으로 구성합니다. 각 직원의 전문 업무와 조각 스킬은 기존 업무 흐름에서 이어집니다.':'직원은 가상 역할 구성입니다. 필수 공통 절차는 배정된 업무 내부에서 동일하게 적용됩니다.'}</p></div><div class="org-chain"><span>프로젝트</span><i>→</i><span>직원</span><i>→</i><span>업무</span><i>→</i><span>조각 스킬</span></div></section><div class="org-metrics"><div><small>${label}</small><strong>${list.length}</strong></div><div><small>단계별 ${child} 배정</small><strong>${count}</strong></div><div><small>관리 방식</small><b>설계 · 인계 준비</b><small>등록·지시 준비는 실제 실행과 구분합니다.</small></div></div><section class="graph-explorer org-atlas" data-org-atlas="${kind}" aria-label="${label} ${child} 지도"><div class="graph-toolbar"><div><span class="eyebrow">SNC COLLABORATION ATLAS</span><h2>${label}별 ${child} 지도</h2></div><label>강조할 ${label}<select id="org-map-scope"><option value="">전체 보기</option>${list.map(e=>`<option value="${esc(e.id)}" ${selected[kind]===e.id?'selected':''}>${esc(e.name)}</option>`).join('')}</select></label><button type="button" class="button secondary" data-org-action="reset-map">전체 보기</button></div><div class="org-map-stage"><div id="org-map-canvas"></div><div class="org-map-tools"><button type="button" data-org-zoom="0.8" aria-label="협업 지도 확대">+</button><button type="button" data-org-zoom="1.25" aria-label="협업 지도 축소">−</button></div></div><div class="org-map-caption"><span>양끝 ${label} · 중앙 ${josa(child,'은','는')} ID별 한 객체</span><span>선택 경로 강조 · 호버 설명 · 클릭 고정/재클릭 해제</span></div></section><section class="org-workbench"><div class="org-directory"><div class="org-list-heading"><h2>${label} 목록</h2><label><span class="sr-only">${label} 검색</span><input type="search" id="org-search" aria-label="${label} 검색" placeholder="이름·역할 검색"></label></div><div class="org-list">${list.map(e=>`<button class="org-person-card ${selected[kind]===e.id?'selected':''}" data-org-action="select" data-org-kind="${kind}" data-org-id="${esc(e.id)}" aria-pressed="${selected[kind]===e.id}" data-org-search="${esc((e.name+' '+e.role).toLowerCase())}"><span class="org-avatar">${esc(short(e.name,e.id))}</span><span><b>${esc(e.name)}</b><small>${esc(e.role)}</small><em>${e.stages.length}단계 · ${e.stages.reduce((n,s)=>n+s.tasks.length,0)}개 배정</em></span><i>↗</i></button>`).join('')||'<p class="form-note">등록한 '+josa(label,'이','가')+' 없습니다. 새 구성을 만들어 보세요.</p>'}</div><p id="org-no-results" hidden>검색 결과가 없습니다.</p></div><article class="org-detail">${detail(kind,chosen)}</article></section><section class="org-request-history"><div class="section-heading"><div><span class="eyebrow">PREPARED HANDOFFS</span><h2>최근 지시 준비</h2></div>${action(kind,selected[kind]||'','command','지시하기')}</div>${requests.slice(-5).reverse().map(r=>`<button class="org-request-row" data-org-action="request" data-org-id="${r.id}"><span><b>${esc(r.targetName)}</b><small>${esc(r.request.slice(0,160))}</small></span><span>준비됨 · 실행 전<small>${esc(new Date(r.at).toLocaleString('ko-KR'))}</small></span></button>`).join('')||'<p class="form-note">준비한 지시가 없습니다. 대상을 선택해 담당·원문·인계 기준을 저장할 수 있습니다.</p>'}</section>`;
  }
  function mount(kind){
    const projectMaps=kind==='project' && document.querySelector('.project-maps');
    if(projectMaps && selected.project)disposeProjectMaps=mountProjectMaps(projectMaps,{api,projectId:selected.project});
    const list=items(kind),container=document.querySelector('#org-map-canvas');if(!container)return;
    if(!list.length){container.innerHTML='<div class="empty-state"><h3>등록한 '+josa(names[kind],'이','가')+' 없습니다</h3><p>등록하면 전체 배정 지도를 볼 수 있습니다.</p></div>';return;}
    // Map labels and colours: each node gets distinct initials; staff take the domain of their first assigned 업무.
    const workflows=getData().workflows.map(work=>({...work,initials:short(work.name,work.id)}));
    const domainOf=new Map(workflows.map(work=>[work.id,work.domain]));
    const staff=org().employees.map(person=>({...person,initials:short(person.name,person.id),
      domain:person.domain??domainOf.get(person.stages[0]?.tasks[0]?.workflowId)}));
    const graph=organizationProjection(kind,kind==='employee'?staff:list,staff,workflows);
    map=createWorkflowMap(container,{graph,view:keptMap,focusIds:selected[kind]?['workflow:'+selected[kind]]:[],
      labels:{map:josa(names[kind],'과','와')+' 배정 대상 2D 지도',owner:names[kind],phaseNumbers:true,start:kind==='project'?'PROJECT START':'EMPLOYEE START',end:kind==='project'?'PROJECT END':'EMPLOYEE END'},
      onSelect(node){const next=node?.refId||null;if(selected[kind]!==next){selected[kind]=next;redraw();}},onOpen:target=>open(target.kind,target.id)});
    document.querySelector('[data-org-atlas]').dataset.renderer='flow-2d';
    document.querySelector('#org-map-scope').onchange=e=>{selected[kind]=e.target.value||null;freshMap=!selected[kind];redraw();};
    document.querySelector('#org-search').oninput=e=>{let count=0;document.querySelectorAll('[data-org-search]').forEach(row=>{row.hidden=!row.dataset.orgSearch.includes(e.target.value.toLowerCase());if(!row.hidden)count++;});document.querySelector('#org-no-results').hidden=count>0;};
  }
  const candidateOptions=(kind,value)=>'<option value="">선택하세요</option>'+items(kind==='project'?'employee':'workflow').map(e=>`<option value="${esc(e.id)}" ${value===e.id?'selected':''}>${esc(e.name)} · ${esc(e.role||e.subtitle||e.id)}</option>`).join('');
  function assignmentRow(kind,t={}){
    return `<div class="org-editor-assignment" data-assignment-id="${esc(t.id||'assignment-'+crypto.randomUUID().slice(0,8))}"><div class="org-editor-assignment-top"><label>${kind==='project'?'담당 직원':'배정 업무'}<select data-assignment-target required>${candidateOptions(kind,t.employeeId||t.workflowId)}</select></label><button type="button" class="button secondary" data-org-editor="lookup">조회</button><button type="button" class="icon-button" data-org-editor="assignment-up" aria-label="배정 위로">↑</button><button type="button" class="icon-button" data-org-editor="assignment-down" aria-label="배정 아래로">↓</button><button type="button" class="icon-button" data-org-editor="assignment-remove" aria-label="배정 삭제">×</button></div>${kind==='project'?`<label>담당 지시<textarea data-assignment-field="instruction" required maxlength="1200" rows="2">${esc(t.instruction||'')}</textarea></label><div class="form-grid"><label>인계 산출물<textarea data-assignment-field="expectedOutput" required maxlength="600" rows="2">${esc(t.expectedOutput||'')}</textarea></label><label>완료 기준<textarea data-assignment-field="acceptance" required maxlength="1200" rows="2">${esc(t.acceptance||'')}</textarea></label></div>`:''}</div>`;
  }
  function phaseRow(kind,s={}){
    return `<section class="org-editor-phase" data-phase-id="${esc(s.id||'phase-'+crypto.randomUUID().slice(0,8))}"><div class="org-editor-phase-top"><label>단계 이름<input data-phase-name value="${esc(s.name||'')}" required maxlength="100"></label><label>배정 순서<select data-phase-mode><option value="sequential">순차</option><option value="parallel" ${s.mode==='parallel'?'selected':''}>병렬</option></select></label><button type="button" class="icon-button" data-org-editor="phase-up" aria-label="단계 위로">↑</button><button type="button" class="icon-button" data-org-editor="phase-down" aria-label="단계 아래로">↓</button><button type="button" class="icon-button" data-org-editor="phase-remove" aria-label="단계 삭제">×</button></div><div class="org-editor-assignments">${(s.tasks||[{}]).map(t=>assignmentRow(kind,t)).join('')}</div><button type="button" class="button secondary" data-org-editor="assignment-add">+ ${kind==='project'?'직원':'업무'} 배정</button></section>`;
  }
  function edit(kind,id){
    editorEpoch++;const entity=find(kind,id),label=names[kind];
    showModal(label+(entity?' 수정':' 등록'),`<p class="modal-description">${kind==='project'?'등록된 직원만 배정합니다. 담당 지시·인계 산출물·완료 기준을 단계별로 작성하세요.':'전문 업무만 배정합니다. 필수 공통 절차와 개별 스킬은 각 업무 안에서 유지됩니다.'}</p><form id="org-editor-form" data-org-kind="${kind}" data-org-id="${esc(entity?.id||'')}" data-revision="${org().revision}"><div class="form-grid"><label>${label} 이름<input name="name" value="${esc(entity?.name||'')}" required maxlength="60"></label><label>역할·목적<input name="role" value="${esc(entity?.role||'')}" required maxlength="100"></label><label class="full">책임·설명<textarea name="description" required maxlength="1200" rows="3">${esc(entity?.description||'')}</textarea></label></div><div class="org-editor-phases">${(entity?.stages||[{}]).map(s=>phaseRow(kind,s)).join('')}</div><button type="button" class="button secondary" data-org-editor="phase-add">+ 단계 추가</button><aside class="org-lookup" aria-live="polite"><p>배정 대상을 선택하고 조회하면 작성 중인 내용을 유지하며 상세를 확인할 수 있습니다.</p></aside><p role="alert" class="org-form-error"></p><div class="org-editor-footer"><span>배정은 실행·고용·승인 상태를 변경하지 않습니다.</span><button type="submit" class="button primary">${label} 저장 ↗</button></div></form>`);
    modal.classList.add('org-wide-modal');
  }
  function remove(kind,id){
    const entity=find(kind,id);if(!entity)return;
    editorEpoch++;showModal(names[kind]+' 삭제 확인',`<form id="org-delete-form" data-org-kind="${kind}" data-org-id="${esc(id)}" data-revision="${org().revision}"><p><b>${esc(entity.name)}</b> 구성을 삭제합니다.</p><p>${kind==='project'?'직원·업무·스킬·기존 이력은 보존됩니다.':'프로젝트에서 사용 중이면 삭제할 수 없습니다. 업무·스킬·기존 이력은 보존됩니다.'}</p><p role="alert" class="org-form-error"></p><button class="button danger" type="submit">삭제 확인</button></form>`);
  }
  function command(kind='project',id=''){
    editorEpoch++;showModal('대상 지정 지시',`<p class="modal-description">프로젝트·직원·업무 중 지정한 대상을 기준으로 원문과 담당·인계 조건을 준비합니다.</p><form id="org-command-form" data-revision="${org().revision}" data-workflow-revision="${getData().workflowRevision}"><label>입력 방식<select id="org-command-mode"><option value="selection">대상 선택</option><option value="prompt">명령어 직접 입력</option></select></label><div id="org-command-selection"><div class="form-grid"><label>대상 기준<select name="kind" id="org-command-kind">${Object.entries(names).map(([k,n])=>`<option value="${k}" ${kind===k?'selected':''}>${n}</option>`).join('')}</select></label><label>등록된 대상<select name="targetId" id="org-command-target" required>${items(kind).map(e=>`<option value="${esc(e.id)}" ${e.id===id?'selected':''}>${esc(e.name)} · ${esc(e.id)}</option>`).join('')}</select></label></div><label>지시 원문<textarea name="request" id="org-command-request" required maxlength="5000" rows="5" placeholder="대상에 맡길 일과 유지·제외 범위를 작성하세요."></textarea></label></div><label id="org-command-prompt-label" hidden>대상 지정 명령<textarea name="prompt" id="org-command-prompt" maxlength="6000" rows="5" placeholder="프로젝트 제품 개발·독립 검증: API를 개선하고 독립 테스트해줘" disabled></textarea></label><div class="info-bar"><p>작업 전 시스템 분석과 Wiki 근거 확인이 필요합니다. 지시 준비 후 필요한 배정 업무를 선택해 기존 업무 흐름으로 인계합니다.</p></div><p role="alert" class="org-form-error"></p><button type="submit" class="button primary">지시 준비 저장 ↗</button></form>`);
    document.querySelector('#org-command-mode').setAttribute('aria-label','입력 방식');
    document.querySelector('#org-command-kind').setAttribute('aria-label','대상 기준');
    document.querySelector('#org-command-target').setAttribute('aria-label','등록된 대상');
  }
  function showRequest(r){
    if(!r)return;editorEpoch++;
    const find=(kind,id)=>kind==='workflow'?r.workflowDefinitions.find(w=>w.id===id):r.kind==='employee'&&r.targetSnapshot.id===id?r.targetSnapshot:r.assignments.find(a=>a.employee?.id===id)?.employee;
    const prompt=`SNC ${names[r.kind]} ${r.targetName}\n\n지시 원문:\n${r.request}\n\n${r.guidance}\n\n${r.handoffRule}\n\n담당·선행 조건:\n${r.assignments.map((a,i)=>`${i+1}. ${a.stageName||'직접 지정'} · ${a.employee?.name||find('employee',a.employeeId)?.name||find('workflow',a.workflowId)?.name||a.workflowId}\n   담당: ${a.instruction||r.request}\n   산출물: ${a.expectedOutput||'선택 업무의 계약 확인'}\n   완료 기준: ${a.acceptance||'선택 업무의 실제 검증 근거 확인'}\n   선행: ${a.dependsOn.join(', ')||'없음'}\n   배정 업무 후보: ${a.workflowCandidates.join(', ')}`).join('\n')}\n\n공통 관리: snc-common · 기존 업무 내부의 단일 공통 소유자 유지\n상태: 준비됨 · 실제 실행 전\n원본: 조직 r${r.organizationRevision} · 업무 r${r.workflowRevision} · SHA-256 ${r.sourceSha256}`;
    const methodology=r.kind==='project' && r.targetId==='snc-project-methodology';
    const records=new Map(),accepted=new Set();
    for(const task of getData().tasks??[]){
      if(task.handoff?.requestId!==r.id||!task.handoff.assignment?.id)continue;
      for(const reference of task.handoff.prerequisiteRecords??[])accepted.add(reference.assignmentId);
      const key=task.handoff.assignment.id;
      const state=records.get(key)??{total:0,completed:0,taskId:task.id};
      state.total++;
      if(task.stages?.length&&task.stages.every(stage=>stage.status==='done'))state.completed++;
      records.set(key,state);
    }
    const supported=r.assignments.filter(item=>item.assignmentId&&item.workflowCandidates?.some(id=>find('workflow',id)));
    const options=supported.length?supported.map(assignment=>{
      const choices=assignment.workflowCandidates.map(id=>find('workflow',id)).filter(Boolean);
      const label=[assignment.stageName,assignment.employee?.name??find('employee',assignment.employeeId)?.name].filter(Boolean).join(' · ')||'직접 지정';
      const state=records.get(assignment.assignmentId);
      const prerequisites=assignment.dependsOn??[];
      const withCompletion=prerequisites.filter(id=>records.get(id)?.completed||accepted.has(id)).length;
      const status=state?`업무 기록 ${state.total}건 · 완료 ${state.completed}건`:accepted.has(assignment.assignmentId)?'후속 업무에 인계 근거 보존':'업무 기록 없음';
      return `<div data-org-handoff="${esc(assignment.assignmentId)}"><div><b>${esc(label)}</b>
        ${assignment.expectedOutput?`<small>${esc(assignment.expectedOutput)}</small>`:''}
        <small data-org-handoff-progress>${status}${prerequisites.length?` · 완료 기록이 있는 선행 배정 ${withCompletion}/${prerequisites.length}`:''}</small></div>
        ${choices.length===1?`<span>${esc(choices[0].name)}</span>`:`<select aria-label="${esc(label)} 업무" data-org-handoff-workflow>
          ${choices.map(flow=>`<option value="${esc(flow.id)}">${esc(flow.name)}</option>`).join('')}</select>`}
        ${methodology && state?action('workflow',state.taskId,'resume','업무 기록 열기'):methodology && accepted.has(assignment.assignmentId)?'':action('workflow',choices[0].id,'open','업무 열기','secondary',r.id)}</div>`;
    }).join(''):r.workflowDefinitions.map(flow=>`<div><b>${esc(flow.name)}</b>${action('workflow',flow.id,'open','업무 열기','secondary',r.id)}</div>`).join('');
    showModal(r.targetName+' · 지시 준비',`<div class="org-prepared-badge">준비됨 · 실제 실행 전</div><p class="modal-description">원문·담당·선행 조건과 당시 구성을 저장했습니다. 필요한 업무를 선택해 기존 업무 준비 화면으로 이어가세요.</p><div class="org-actions"><button type="button" class="button secondary" id="org-copy-prompt">요청문 복사</button><button type="button" class="button secondary" id="org-download-request">지시 JSON 다운로드</button></div><div class="org-handoff-list">${options}</div><pre class="org-request-text">${esc(prompt)}</pre>`);
    document.querySelector('#org-copy-prompt').onclick=()=>navigator.clipboard.writeText(prompt).then(()=>toast('요청문을 복사했습니다.')).catch(()=>toast('본문을 선택해 복사하세요.'));
    document.querySelector('#org-download-request').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='snc-request-'+r.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-org-action],[data-org-editor],[data-org-zoom]');if(!b)return;
    if(!b.isConnected)return;
    const verb=b.dataset.orgAction,kind=b.dataset.orgKind,id=b.dataset.orgId;
    if(verb==='select'){selected[kind]=id;redraw();}else if(verb==='open'){
      const route=b.closest('[data-org-handoff]');
      if(modal.open)modal.close();
      open(kind,route?.querySelector('[data-org-handoff-workflow]')?.value??id,b.dataset.orgRequest,route?.dataset.orgHandoff);
    }else if(verb==='resume'){modal.close();openTask(id);}else if(verb==='edit')edit(kind,id);else if(verb==='delete')remove(kind,id);else if(verb==='command')command(kind,id);else if(verb==='request')showRequest(org().requests.find(r=>r.id===id));else if(verb==='reset-map'){const k=document.querySelector('[data-org-atlas]')?.dataset.orgAtlas;if(k){selected[k]=null;freshMap=true;redraw();}}
    if(b.dataset.orgZoom)map?.zoom(Number(b.dataset.orgZoom));
    const form=b.closest('#org-editor-form');if(!form||!b.dataset.orgEditor)return;
    const mode=b.dataset.orgEditor,phase=b.closest('.org-editor-phase'),assignment=b.closest('.org-editor-assignment'),k=form.dataset.orgKind;
    const move=(el,up)=>{if(up&&el.previousElementSibling)el.previousElementSibling.before(el);else if(!up&&el.nextElementSibling)el.nextElementSibling.after(el);};
    if(mode==='phase-add')form.querySelector('.org-editor-phases').insertAdjacentHTML('beforeend',phaseRow(k));
    if(mode==='phase-remove'){if(form.querySelectorAll('.org-editor-phase').length>1)phase.remove();else toast('단계는 최소 1개 필요합니다.');}
    if(mode==='phase-up'||mode==='phase-down')move(phase,mode.endsWith('up'));
    if(mode==='assignment-add')phase.querySelector('.org-editor-assignments').insertAdjacentHTML('beforeend',assignmentRow(k));
    if(mode==='assignment-remove'){if(phase.querySelectorAll('.org-editor-assignment').length>1)assignment.remove();else toast('단계마다 배정이 최소 1개 필요합니다.');}
    if(mode==='assignment-up'||mode==='assignment-down')move(assignment,mode.endsWith('up'));
    if(mode==='lookup'){
      const id=assignment.querySelector('[data-assignment-target]').value,childKind=k==='project'?'employee':'workflow',child=find(childKind,id),panel=form.querySelector('.org-lookup');
      panel.innerHTML=child?`<h3>${esc(child.name)}</h3><p>${esc(child.role||'')}</p><p>${esc(child.description)}</p><ol>${child.stages.map(s=>`<li>${esc(s.name)}${s.tasks?' · '+s.tasks.map(t=>esc(find('workflow',t.workflowId)?.name||t.workflowId||t.pieceId||'')).join(' · '):''}</li>`).join('')}</ol>`:'<p>조회할 대상을 선택하세요.</p>';
    }
  });
  modal.addEventListener('change',e=>{
    if(e.target.id==='org-command-kind')document.querySelector('#org-command-target').innerHTML=items(e.target.value).map(x=>`<option value="${esc(x.id)}">${esc(x.name)} · ${esc(x.id)}</option>`).join('');
    if(e.target.id==='org-command-mode'){
      const direct=e.target.value==='prompt';document.querySelector('#org-command-selection').hidden=direct;document.querySelector('#org-command-prompt-label').hidden=!direct;
      for(const id of ['org-command-kind','org-command-target','org-command-request'])document.getElementById(id).disabled=direct;
      document.querySelector('#org-command-prompt').disabled=!direct;document.querySelector('#org-command-prompt').required=direct;
    }
  });
  modal.addEventListener('submit',async e=>{
    const form=e.target;if(!['org-editor-form','org-delete-form','org-command-form'].includes(form.id))return;
    e.preventDefault();e.stopPropagation();const epoch=editorEpoch,button=form.querySelector('[type="submit"]');if(button.disabled)return;button.disabled=true;
    try{
      const revision=Number(form.dataset.revision),kind=form.dataset.orgKind,id=form.dataset.orgId;
      if(form.id==='org-editor-form'){
        const fields=Object.fromEntries(new FormData(form)),entity={...(id?{id}:{}),name:fields.name,role:fields.role,description:fields.description,stages:[...form.querySelectorAll('.org-editor-phase')].map(p=>({id:p.dataset.phaseId,name:p.querySelector('[data-phase-name]').value,mode:p.querySelector('[data-phase-mode]').value,tasks:[...p.querySelectorAll('.org-editor-assignment')].map(a=>({id:a.dataset.assignmentId,[kind==='project'?'employeeId':'workflowId']:a.querySelector('[data-assignment-target]').value,...Object.fromEntries([...a.querySelectorAll('[data-assignment-field]')].map(f=>[f.dataset.assignmentField,f.value]))}))}))};
        const result=await api('/api/'+(kind==='project'?'projects':'employees'),{method:'POST',body:JSON.stringify({revision,[kind]:entity})});
        if(epoch===editorEpoch&&form.isConnected)selected[kind]=id||result.organization[kind==='project'?'projects':'employees'].at(-1).id;
        await refresh();if(epoch===editorEpoch&&form.isConnected)modal.close();toast(names[kind]+' 구성을 저장했습니다.');
      }else if(form.id==='org-delete-form'){
        await api('/api/'+(kind==='project'?'projects':'employees')+'/'+id,{method:'DELETE',body:JSON.stringify({revision})});
        if(epoch===editorEpoch&&form.isConnected)selected[kind]=null;
        await refresh();if(epoch===editorEpoch&&form.isConnected)modal.close();toast('구성을 삭제하고 기존 이력은 보존했습니다.');
      }else{
        const fields=Object.fromEntries(new FormData(form)),input={revision,workflowRevision:Number(form.dataset.workflowRevision),...(fields.prompt?{prompt:fields.prompt}:{kind:fields.kind,targetId:fields.targetId,request:fields.request})};
        const result=await api('/api/commands',{method:'POST',body:JSON.stringify(input)});await refresh();if(epoch===editorEpoch&&form.isConnected)showRequest(result.prepared);
      }
    }catch(error){if(epoch===editorEpoch&&form.isConnected)form.querySelector('[role="alert"]').textContent=error.message;toast(error.message);}finally{if(button.isConnected)button.disabled=false;}
  });
  return {render,mount,open,workLinks,selection(kind){return selected[kind]?{type:kind,id:selected[kind]}:null;},overview(){return `<section class="org-overview"><div><h2>프로젝트와 직원</h2><p>프로젝트별 담당과 인계 기준을 확인하세요.</p></div><a href="#projects"><strong>${org().projects.length}</strong><span>협업 프로젝트<small>담당·산출물·완료 기준 ↗</small></span></a><a href="#employees"><strong>${org().employees.length}</strong><span>가상 담당<small>역할·전문 업무 배정 ↗</small></span></a></section>`;},dispose(keep=false){keptMap=keep&&!freshMap?map?.viewState?.():undefined;freshMap=false;map?.dispose();map=null;disposeProjectMaps?.();disposeProjectMaps=null;}};
}
