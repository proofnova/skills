import {backgroundHeaders,loading} from '/loading.mjs';
import { createGraph3D, createWorkflowMap, initials, workflowFocus, subgraph, knowledgeScope, taskSnapshotGraph } from '/graph3d.js';
import {createOrganizationUI} from '/organization.js';
import {historyGraph,historyPanel,historySources,historyTargets,historyFilters,historyBases,historyLabels,historyRevisionControl,
  historyConfigControl,mountHistoryMap,requestEmployees,savedHistoryGraph,savedHistoryRevision,savedHistoryTargets,scopedHistoryTasks} from '/history-map.mjs';
import {historyPipeline,historyPipelineCanvas,historyPipelineGraph,mountHistoryPipeline} from '/history-pipeline.mjs';
import {mountModelProvider} from '/model-provider-view.mjs';
import {mountProjectMaps} from '/project-maps-view.mjs';
import {integrationsPage,mountIntegrations} from '/integrations-view.mjs';
import {createConsoleView} from '/console-view.mjs';
import {createLessonsPanel} from '/lessons-view.mjs';
import {buildReport,mountReportSettings,reportButton,reportSettings} from '/report-view.mjs';
import {appearanceSettings,applyAppearance,loadAppearance,mountAppearanceSettings} from '/appearance.mjs';
// 화면 테마·아이콘·글꼴 (설정 › 화면) before anything is drawn.
applyAppearance(loadAppearance());
const $ = (s, root = document) => root.querySelector(s);
const main = $('#main'), modal = $('#modal');
const workspaceMenu = $('#workspace-menu');
const workspaceMenuToggle = $('#workspace-menu-toggle');
const workspaceMenuKey = 'snc.workspace.menuCollapsed';

function setWorkspaceMenuCollapsed(collapsed) {
  const label = collapsed ? '메뉴 펼치기' : '메뉴 접기';
  workspaceMenu.hidden = collapsed;
  workspaceMenuToggle.setAttribute('aria-expanded', String(!collapsed));
  workspaceMenuToggle.setAttribute('aria-label', label);
  workspaceMenuToggle.title = label;
}

try {
  setWorkspaceMenuCollapsed(localStorage.getItem(workspaceMenuKey) === 'true');
} catch { /* The menu remains usable when storage is unavailable. */ }

workspaceMenuToggle.addEventListener('click', () => {
  const collapsed = !workspaceMenu.hidden;
  setWorkspaceMenuCollapsed(collapsed);
  try {
    localStorage.setItem(workspaceMenuKey, String(collapsed));
  } catch { /* Keep the current layout for this session. */ }
});

let data, connectionError = '', query = '', domain = 'all', selectedFlow = 'all', selectedTask = null;
let graphView = null, knowledgeScopeId = 'all', historyRevision = null;
// A redraw of the same page (choosing an item in a list or on a map) keeps the map's zoom and the scroll positions.
let renderedView = null, keptMapView;
function scrollKey(element){
  // Items keep their identity across a redraw through their data attributes; other boxes by position.
  const classes=element.tagName.toLowerCase()+[...element.classList].filter(name=>name!=='selected').map(name=>'.'+CSS.escape(name)).join('');
  const identity=['orgId','flow'].find(name=>element.dataset?.[name]);
  if(identity)return [classes+'[data-'+identity.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())+'="'+CSS.escape(element.dataset[identity])+'"]',0];
  const selector=element.id?'#'+CSS.escape(element.id):classes;
  return [selector,[...main.querySelectorAll(selector)].indexOf(element)];
}
const findKey=([selector,index])=>main.querySelectorAll(selector)[index];
// The control the reader just clicked (or pressed Enter on); a redraw keeps it where it was on screen.
let lastPressed;
document.addEventListener('click',event=>{lastPressed={element:event.target.closest?.('button,a,[role="button"]'),at:performance.now()};},true);
function keepScroll(){
  const page=document.scrollingElement,top=page.scrollTop;
  const boxes=[...main.querySelectorAll('*')].filter(element=>element.scrollTop>0||element.scrollLeft>0).map(element=>({key:scrollKey(element),top:element.scrollTop,left:element.scrollLeft}));
  // The item just chosen stays under the pointer: a sticky list or a shorter detail would otherwise move it.
  // Map objects are left out: the map moves them itself.
  const pressed=lastPressed&&performance.now()-lastPressed.at<1000?lastPressed.element:null;
  const anchor=pressed instanceof HTMLElement&&main.contains(pressed)&&!pressed.closest('svg')?{key:scrollKey(pressed),top:pressed.getBoundingClientRect().top}:null;
  return ()=>{
    for(const box of boxes){const element=findKey(box.key);if(element){element.scrollTop=box.top;element.scrollLeft=box.left;}}
    page.scrollTop=top;
    const chosen=anchor&&findKey(anchor.key);
    if(chosen){
      const shift=chosen.getBoundingClientRect().top-anchor.top;
      if(Math.abs(shift)>1)page.scrollTop+=shift;
      chosen.focus({preventScroll:true});
    }
  };
}
let historySelection = {kind:'workflow',targetId:'',sourceId:'',showConfig:false};
let historyBranch;
let commandHistoryRows=[], commandHistoryError='', commandHistoryLoading=false, commandHistoryTimer;
const commandHistoryDetails=new Map(), commandDetailLoads=new Set();
const commandHistoryStatuses={RUNNING:'답변 대기',COMPLETED:'응답 수신',INCOMPLETE:'일부 응답',FAILED:'요청 실패',CANCELLED:'요청 취소',UNKNOWN:'응답 미확인'};
let mountHistoryViews=[], disposeHistoryMaps=[];
let pendingHandoff;
const knowledgeMapLabels = {wiki: 'Wiki', files: '파일 지도', resources: '리소스 지도'};
let knowledgeMapSource = 'wiki', knowledgeProjectId = '', disposeKnowledgeMaps;

let registrationKind='skill',registrationPreviewToken=0;
const graphKinds = {file:'파일',symbol:'심볼',function:'함수',class:'클래스',module:'모듈',resource:'리소스',entity:'개체',domain:'업무 영역',knowledge:'지식',skill:'스킬',workflow:'업무',stage:'업무 단계',concept:'개념',source:'출처',task:'업무 기록',event:'변경 이력','task-stage':'저장한 단계'};
const viewNames = Object.fromEntries(Array.from(document.querySelectorAll('.sidebar [data-nav]'),
  link => [link.dataset.nav, link.querySelector('.nav-label').textContent.trim()]));
const organizationUI=createOrganizationUI({getData:()=>data,api,refresh:reload,redraw:render,showModal,toast,openWorkflow(id,requestId,assignmentId){
  if(!data.workflows.some(flow=>flow.id===id)){toast('현재 업무 목록에서 찾을 수 없습니다.');return;}
  pendingHandoff=requestId?{workflowId:id,requestId,assignmentId}:undefined;
  selectWorkflow(id);
  if(currentView()==='workflows')render();else location.hash='workflows';
},openTask(id){
  selectedTask=id;
  historyRevision=null;
  historySelection={kind:'workflow',targetId:'',sourceId:'',showConfig:false};
  historyBranch=undefined;
  if(currentView()==='tasks')render();else location.hash='tasks';
}});
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const domainInfo = id => data.domains.find(d => d.id === id) || { name: id === 'knowledge' ? '공통 지식' : id === 'openviking' ? 'OpenViking' : 'SNC', icon: '◉', color: '#89b3ff', english: 'Knowledge' };
const statusName = status => ({ ready: '준비', in_progress: '진행 중', done: '완료', blocked: '차단' }[status]);
const progress = task => Math.round(task.stages.filter(s => s.status === 'done').length / task.stages.length * 100);
const currentView = () => location.hash.slice(1).split('?')[0] || 'overview';
const match = (...values) => values.join(' ').toLowerCase().includes(query.toLowerCase());
const glyph = (d, small = false) => `<span class="domain-icon ${small ? 'small' : ''}" style="--accent:${d.color}">${escape(d.icon)}</span>`;
async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', 'X-SNC-Token': data?.token || '', ...options.headers } });
  const result = await response.json(); if (!response.ok) throw Object.assign(new Error(result.error || '요청에 실패했습니다.'),{code:result.code,status:response.status}); return result;
}
function toast(message) { $('#toast').textContent = message; $('#toast').classList.add('visible'); setTimeout(() => $('#toast').classList.remove('visible'), 3500); }
async function reload() { data = await api('/api/snapshot'); $('#nav-count').textContent = data.skills.length; render(); if(currentView()==='tasks')void refreshCommandHistory(); }
function showModal(title, content) { $('#modal-title').textContent = title; $('#modal-content').innerHTML = content; if(!modal.open)modal.showModal(); }
// Re-renders the page but keeps the search box being typed in: the same element goes back in place of the new one,
// so its caret and selection stay where they were. Before, a fresh box got focus with the caret at the start and
// each next letter landed in front of the last ("abc" came out "cba").
let searchComposing = false;
function renderKeepingSearch(){
  const field=$('#search');
  const typing=field&&document.activeElement===field;
  const selection=typing&&[field.selectionStart,field.selectionEnd,field.selectionDirection];
  render();
  const fresh=$('#search');
  if(!typing||!fresh)return;
  if(fresh!==field){
    if(field.value!==fresh.value)field.value=fresh.value;
    fresh.replaceWith(field);
  }
  field.focus({preventScroll:true});
  if(selection&&selection[0]<=field.value.length)field.setSelectionRange(...selection);
}
function searchField(placeholder='검색어를 입력하세요',label='목록 검색'){
  return `<label class="search"><span aria-hidden="true">⌕</span><input id="search" type="search" placeholder="${placeholder}" aria-label="${label}" value="${escape(query)}"><kbd>/</kbd></label>`;
}
function filters(extra = '') {
  return `<div class="filters"><div class="filter-tabs" aria-label="업무 영역 필터"><button data-domain="all" class="${domain === 'all' ? 'selected' : ''}" aria-pressed="${domain === 'all'}">전체</button>${data.domains.map(d => `<button data-domain="${d.id}" class="${domain === d.id ? 'selected' : ''}" aria-pressed="${domain === d.id}">${escape(d.name)}</button>`).join('')}${extra}</div>${searchField()}</div>`;
}
function pageHeading(title, description, action = '') { return `<div class="page-heading"><div><h1>${title}</h1>${description ? `<p>${description}</p>` : ''}</div>${action}</div>`; }
function empty(title, description, button = '') { return `<div class="empty-state"><span>◇</span><h3>${title}</h3><p>${description}</p>${button}</div>`; }
function renderGateFields(stage, historical) {
  if (!stage.gate) return '';
  const {code,fields} = stage.gate;
  const values = stage.gateEvidence?.values ?? {};
  return `<fieldset class="stage-approval"><legend>${escape(code)} 승인 기록</legend>
    <p class="form-note">완료로 저장하려면 모든 승인 항목을 입력하세요.</p><div class="form-grid">
    ${fields.map(({id,label,type})=>{
      const placeholder = type === 'approval' ? `${code} 승인` : type === 'sha256' ? '64자리 SHA-256' : type === 'zero' ? '0' : '문서 경로, 기록 ID 또는 이름';
      return `<label>${escape(label)}<input name="gate-${escape(id)}" value="${escape(values[id]??'')}" maxlength="${type==='sha256'?64:500}" placeholder="${escape(placeholder)}" ${type==='zero'?'inputmode="numeric"':''} ${historical?'readonly':''}></label>`;
    }).join('')}</div></fieldset>`;
}
function stageContract(stage){
  if(!stage.contract)return '';
  const contract=stage.contract;
  return `<details class="stage-contract"><summary>입력·산출물·통과 기준${stage.gate?` · ${escape(stage.gate.code)} 승인`: ''}</summary><dl><dt>입력</dt><dd>${contract.inputs.map(escape).join(' · ')}</dd><dt>산출물</dt><dd>${contract.outputs.map(escape).join(' · ')}</dd><dt>통과 기준</dt><dd>${contract.checks.map(escape).join(' · ')}</dd>${contract.handoffStageName?`<dt>다음 단계</dt><dd>${escape(contract.handoffStageName)}</dd>`:''}</dl></details>`;
}
function flowCard(flow) {
  const d = domainInfo(flow.domain);
  return `<button class="flow-card" data-flow="${flow.id}" style="--accent:${d.color}"><div class="flow-card-top">${glyph(d)}<span class="workspace-arrow" aria-hidden="true">↗</span></div><span class="flow-en">${escape(flow.subtitle)}</span><h3>${escape(flow.name)}</h3><p>${escape(flow.description)}</p><div class="flow-card-bottom"><span>${flow.stages.length}단계</span><span>스킬 ${new Set(flow.stages.flatMap(s=>s.skills)).size}개</span></div></button>`;
}
function workflowDetail(flow, compact = false) {
  const d = domainInfo(flow.domain);
  const definition=flow;
  flow={...flow,stages:flow.resolvedStages||flow.stages};
  const commonInfo=definition.required?`<details class="common-contract"><summary>공통 구조와 반복 이벤트 보기</summary><p>시작 전 4단계 → 전문 업무 → 검토·보완·종료 3단계. 동일한 공통 소유자를 공유합니다.</p>${definition.stages.map(s=>`<div><b>${escape(s.name)}</b><ul>${s.tasks.map(t=>`<li>${escape(t.label)}${t.supportSkills?.length?`<small>연결 조각: ${t.supportSkills.map(id=>escape(data.skills.find(s=>s.id===id)?.name||id)).join(' · ')}</small>`:''}</li>`).join('')}</ul></div>`).join('')}<p>Desktop Agent는 상황별 화면 입력에 포함되며 독립 업무로 등록하지 않습니다.</p>${Object.entries(definition.events).map(([event,ids])=>`<p><b>${escape(event)}</b><small>${ids.map(id=>escape(data.skills.find(s=>s.id===id)?.name||id)).join(' · ')}</small></p>`).join('')}<small>이 구성은 실행 계약입니다. 실제 연결·실행 근거가 없으면 실행 성공으로 기록하지 않습니다.</small></details>`:`<div class="common-notice">◈ 필수 공통 업무 포함 · Desktop Agent 공통 지원</div><button class="button secondary" data-pipeline-editor="${flow.id}">업무 파이프라인 구성</button>`;
  return `<div class="flow-detail ${compact ? 'compact' : ''}"><div class="detail-top">${glyph(d)}<div><span class="eyebrow">${flow.required?'REQUIRED COMMON WORKFLOW':'WORKFLOW PREVIEW'}</span><h3>${escape(flow.name)}</h3></div><span class="outline-badge">${flow.stages.length} 단계</span></div><p class="detail-description">${escape(flow.description)}</p>${commonInfo}${compact?'':organizationUI.workLinks(flow.id)}<div class="step-list">${flow.stages.map((s, i) => `<div class="step-row ${s.phase==='common'?'common-phase':''}"><span class="step-no">${String(i + 1).padStart(2, '0')}</span><div><b>${escape(s.name)}</b><button class="text-link" data-doc="${s.skills[0]}" data-kind="skill">${escape(s.skills[0])} ↗</button>${s.skills.length>1?`<div class="stage-skills">${s.skills.slice(1).map(id=>`<button class="text-link" data-doc="${escape(id)}" data-kind="skill">${escape(data.skills.find(p=>p.id===id)?.name||id)} ↗</button>`).join('')}</div>`:''}${stageContract(s)}</div><span class="step-point"></span></div>`).join('')}</div><div class="detail-bottom"><span>공통 준비 → 전문 업무 → 검증·종료</span>
    ${!compact&&!flow.required&&!flow.lifecycle&&flow.domain!=='common'?`<button type="button" class="button secondary" data-org-action="command" data-org-kind="workflow" data-org-id="${escape(flow.id)}">업무에 지시</button>`:''}
    <button class="button primary" data-prepare="${flow.id}">업무 준비 <span>↗</span></button><button type="button" class="button secondary" data-history-kind="workflow" data-history-target="${escape(flow.id)}">이력 지도</button>${reportButton("workflow",flow.id)}</div></div>`;
}
function overview() {
  const active = data.tasks.filter(t => progress(t) < 100), flow = data.workflows.find(f => f.id === selectedFlow) || data.workflows[0];
  const stats = [[data.workflows.length,viewNames.workflows,'⤢','workflows'],[data.skills.length,viewNames.skills,'◇','skills'],
    [data.knowledge.documents.length,'지식 문서','◉','knowledge'],[active.length,'열린 업무','☷','tasks']];
  return `<section class="hero"><div class="hero-content"><h1>${viewNames.overview}</h1><p>프로젝트와 업무를 관리하고, 필요한 스킬과 지식을 찾아 작업을 시작하세요.</p><div class="hero-actions"><a class="button primary" href="#console">명령 프롬프트 열기 <span aria-hidden="true">↗</span></a><a class="button secondary" href="#workflows">${viewNames.workflows} 보기</a></div></div></section>
  <section class="stats" aria-label="Workspace 현황">${stats.map(([count,title,icon,view])=>`<a class="stat" href="#${view}"><span class="stat-icon" aria-hidden="true">${icon}</span><div><strong>${count}</strong><span class="stat-label">${title}</span></div><span class="workspace-arrow" aria-hidden="true">↗</span></a>`).join('')}</section>
  <div class="section-heading"><h2>${viewNames.workflows}</h2><a class="text-link" href="#workflows">모든 업무 보기 ↗</a></div>
  <div class="workbench-grid"><section class="workflow-grid" aria-label="SNC 업무">${data.workflows.map(flowCard).join('')}</section>${flow ? `<aside class="preview-panel">${workflowDetail(flow,true)}</aside>` : ''}</div>`;
}
function selectWorkflow(id) {
  selectedFlow=id;
  const flow=data.workflows.find(item=>item.id===id);
  if(!flow)return;
  if(domain!=='all' && domain!==flow.domain)domain='all';
  if(!match(flow.name,flow.subtitle,flow.description))query='';
}
function workflowsView() {
  const shown = data.workflows.filter(f => (domain === 'all' || domain === f.domain) && match(f.name, f.subtitle, f.description));
  const flow = shown.find(f => f.id === selectedFlow) || shown[0];
  const request=pendingHandoff?.workflowId===selectedFlow?data.organization.requests.find(item=>item.id===pendingHandoff.requestId):undefined;
  const linkedFlow=request?data.workflows.find(item=>item.id===pendingHandoff.workflowId):undefined;
  const assignment=request?.assignments.find(item=>item.assignmentId===pendingHandoff.assignmentId);
  const prep=linkedFlow?`<section class="org-linked-details org-work-handoff"><div><h3>인계할 업무</h3>
    <p>${[request.targetName,assignment?.employee?.name,assignment?.stageName,linkedFlow.name].filter(Boolean).map(escape).join(' → ')}</p></div>
    <button type="button" class="button primary" data-prepare="${escape(linkedFlow.id)}">배정 업무 준비</button></section>`:'';
  return pageHeading(viewNames.workflows, '업무 객체를 선택해 경로를 강조하고, 스킬에 마우스를 올려 설명을 확인하세요.','<div class="workflow-page-actions"><button class="button primary" data-register-workflow>+ 업무 등록</button><button class="button secondary" data-pipeline-editor="snc-development">업무 파이프라인 등록 ↗</button></div>') + prep + graphShell('workflows') + '<div class="common-notice">◈ 필수 공통 업무는 하나의 업무 객체로 표시합니다. Desktop Agent와 공통 필수 스킬은 그 안에 포함됩니다.</div>' + filters() + `<div class="flows-layout"><section class="workflow-grid">${shown.length ? shown.map(flowCard).join('') : empty('검색 결과가 없습니다', '다른 검색어나 영역을 선택하세요.')}</section>${flow ? `<aside class="preview-panel">${workflowDetail(flow)}</aside>` : ''}</div><p class="subtle-note">업무 객체만 선택합니다. 중간 스킬은 호버로 설명을 보고 클릭으로 고정·재클릭으로 해제합니다.</p>`;
}
function skillsView() {
  const shown = data.skills.filter(s => (domain === 'all' || s.domain === domain) && match(s.id, s.name, s.description, s.inputs));
  return pageHeading(viewNames.skills, '스킬의 입력 조건과 결과를 확인하고 작업에 첨부할 수 있습니다.', `<span class="large-count">${data.skills.length}<small>SKILLS</small></span>`) + filters(`<button data-domain="knowledge" class="${domain === 'knowledge' ? 'selected' : ''}" aria-pressed="${domain === 'knowledge'}">공통 지식</button>`) + `<div class="result-caption">${shown.length}개의 스킬</div><div class="skill-grid">${shown.length ? shown.map(s => { const d = domainInfo(s.domain); return `<button class="skill-card" data-doc="${s.id}" data-kind="skill"><div class="skill-top">${glyph(d, true)}<span class="tag" style="--accent:${d.color}">${escape(d.name)}</span><span class="card-arrow">↗</span></div><h3>${escape(s.name)}</h3><p>${escape(s.description)}</p><code>${escape(s.id)}</code><div class="skill-output"><span>OUTPUT</span>${escape(s.output)}</div></button>`; }).join('') : empty('검색 결과가 없습니다', '스킬 이름이나 업무 키워드로 검색하세요.')}</div>`;
}
function graphShell(mode){
  return `<section class="graph-explorer ${mode==='knowledge'?'knowledge-map':''}" data-graph-mode="${mode}" aria-label="${mode==='workflows'?'전체 업무 지도':mode==='task'?'이력 업무 그래프':'지식 지도'}"><div class="graph-toolbar"><div><span class="eyebrow">SNC ${mode==='workflows'?'WORKFLOW ATLAS':mode==='task'?'SAVED WORKFLOW':'KNOWLEDGE UNIVERSE'}</span><h2>${mode==='workflows'?'전체 업무 지도':mode==='task'?'당시 구성과 단계 상태':'지식 지도'}</h2></div>${mode==='task'?'':`<label>${mode==='workflows'?'강조할 업무':'업무별 지식'}<select id="map-scope"><option value="all">전체 업무</option>${data.workflows.map(w=>`<option value="${w.id}" ${(mode==='workflows'?selectedFlow:knowledgeScopeId)===w.id?'selected':''}>${escape(w.name)}</option>`).join('')}</select></label>`}<span id="graph-counts" class="outline-badge"></span></div><div class="graph-body"><div class="graph-stage"><div class="graph-canvas"></div><span class="graph-space-label">SNC · CONNECTED INTELLIGENCE</span><div class="graph-controls"><button type="button" data-map-control="in" aria-label="지도 확대">+</button><button type="button" data-map-control="out" aria-label="지도 축소">−</button><button type="button" data-map-control="reset">시점 초기화</button><button type="button" data-map-control="rotate" aria-pressed="false">자동 회전</button></div><div class="graph-tooltip" role="tooltip" hidden></div><div class="graph-help">드래그 회전 · 휠 확대 · 우클릭 이동 · 객체 클릭</div></div><aside class="graph-inspector"><label>객체 찾기<select id="map-object" aria-label="지도 객체 선택"><option value="">객체를 선택하세요</option></select></label><div id="map-inspector"><span class="inspector-initial">SN</span><h3>연결을 따라 탐색하세요</h3><p>객체에 마우스를 올리면 이름을, 선택하면 관계와 출처를 확인합니다.</p></div></aside></div><div class="graph-legend"><span><i style="background:#8cbcff"></i>업무·스킬</span><span><i style="background:#66dfc1"></i>지식·개념</span><span><i style="background:#f2c078"></i>상태·증적</span><span id="graph-focus-note" role="status"></span></div></section>`;
}
// The 3D knowledge map is kept (parked) when the screen changes and put back when the same map comes again — the same
// map data, scope and theme — so it is not built anew on every visit. Another map replaces (disposes) it.
let keptGraph=null, graphKey=null, graphCount=0;
const graphIds=new WeakMap();
function placeGraph(flat,canvas,options){
  graphKey=null;
  if(flat)return createWorkflowMap(canvas,options);
  const source=data.knowledgeMaps?.sources.wiki?.graph;
  if(source&&typeof source==='object'&&!graphIds.has(source))graphIds.set(source,++graphCount);
  const key=[options.mode,source&&typeof source==='object'?graphIds.get(source):0,domain,knowledgeScopeId,
    getComputedStyle(canvas).getPropertyValue('--map-bg').trim(),getComputedStyle(canvas).getPropertyValue('--map-ink').trim(),options.graph.nodes.length,options.graph.edges.length].join('|');
  if(keptGraph?.key===key&&keptGraph.view.attach?.(canvas,options)){const view=keptGraph.view;keptGraph=null;graphKey=key;return view;}
  keptGraph?.view.dispose();keptGraph=null;
  const view=createGraph3D(canvas,options);
  if(view.available&&view.park)graphKey=key;
  return view;
}
function mountGraph(){
  const root=$('[data-graph-mode]');if(!root)return;
  const mode=root.dataset.graphMode;let graph=data.graph||{nodes:[],edges:[]},focus=[];
  if(mode==='workflows'){graph=subgraph(graph,['workflow','stage','skill']);focus=workflowFocus(graph,selectedFlow);}
  else if(mode==='knowledge'){graph=knowledgeScope(data.knowledgeMaps?.sources.wiki?.graph||{nodes:[],edges:[]},domain);if(knowledgeScopeId!=='all'){const ids=new Set(graph.nodes.filter(n=>n.workflowIds?.includes(knowledgeScopeId)).map(n=>n.id));if(ids.size){for(const e of graph.edges)if(ids.has(e.source))ids.add(e.target);graph={nodes:graph.nodes.filter(n=>ids.has(n.id)),edges:graph.edges.filter(e=>ids.has(e.source)&&ids.has(e.target))};}}}
  else{const task=data.tasks.find(t=>t.id===selectedTask);graph=taskSnapshotGraph(savedHistoryRevision(data.events,task,historyRevision));}
  $('#graph-counts',root).textContent=`${graph.nodes.length} 객체 · ${graph.edges.length} 관계`;
  $('#graph-focus-note',root).textContent=mode==='workflows'&&focus.length?`${data.workflows.find(w=>w.id===selectedFlow)?.name} 경로 강조 · 나머지 연결 흐리게`:mode==='task'?'저장한 시점의 스킬·상태·해시':domain==='all'?'전체 지식 연결':`${domainInfo(domain).name} 관련 지식`;
  const note=$('#graph-focus-note',root);for(const item of [...$('.graph-legend',root).children])if(item!==note)item.remove();note.insertAdjacentHTML('beforebegin',data.domains.map(d=>`<span><i style="background:${d.color}"></i>${escape(d.name)}</span>`).join(''));
  const selector=$('#map-object',root);selector.innerHTML='<option value="">'+(mode==='knowledge'?'객체를 선택하세요':'업무를 선택하세요')+'</option>'+graph.nodes.filter(n=>mode==='knowledge'||['workflow','task'].includes(n.kind)).sort((a,b)=>a.label.localeCompare(b.label,'ko')).map(n=>`<option value="${escape(n.id)}">${escape(n.label)} · ${graphKinds[n.kind]||n.kind}</option>`).join('');
  const emptyInspector=$('#map-inspector',root).innerHTML, defaultNote=note.textContent;
  function inspect(node){
    selector.value=node?.id||'';
    if(!node){$('#map-inspector',root).innerHTML=emptyInspector;note.textContent=defaultNote;$('.graph-tooltip',root).hidden=true;return;}
    const relations=graph.edges.filter(e=>e.source===node.id||e.target===node.id);
    const neighborIds=[...new Set(relations.map(e=>e.source===node.id?e.target:e.source))];
    const related=neighborIds.map(id=>graph.nodes.find(n=>n.id===id)).filter(Boolean);
    note.textContent=mode==='workflows'&&node.kind==='workflow'?`${node.label} 경로 강조 · 나머지 연결 흐리게`:`선택 1개 · 연관 ${related.length}개 강조 · 나머지 ${graph.nodes.length-related.length-1}개 흐리게`;
    $('#map-inspector',root).innerHTML=`<span class="inspector-initial" style="--accent:${domainInfo(node.domain).color}">${escape(initials(node))}</span><span class="eyebrow">${graphKinds[node.kind]||node.kind}</span><h3>${escape(node.label)}</h3>${node.status?`<span class="status-pill ${node.status}">${statusName(node.status)}</span>`:''}<p>${escape(node.summary||node.evidence||'등록된 원본 정의와 명시적 관계에서 가져온 객체입니다.')}</p>${node.sha256?`<div class="graph-hash">SHA-256 <code>${escape(node.sha256)}</code></div>`:''}${(node.kind==='knowledge'&&node.ownerSource==='wiki')||node.kind==='skill'?`<button class="button secondary" data-doc="${escape(node.refId)}" data-kind="${node.kind}">원문 열기 ↗</button>`:''}${node.kind==='workflow'&&!node.historical?`<button class="button secondary" data-prepare="${escape(node.refId)}">업무 준비 ↗</button>`:''}${node.url?`<a class="text-link" href="${escape(node.url)}" target="_blank" rel="noopener noreferrer">공식 출처 열기 ↗</a>`:''}<div class="graph-neighbors"><b>직접 연결 ${related.length}</b>${related.map(n=>`<button type="button" data-map-node="${escape(n.id)}"><span>${escape(initials(n))}</span>${escape(n.label)}</button>`).join('')}</div><div class="graph-basis">${[...new Set(relations.map(e=>e.basis))].map(b=>escape(b)).join('<br>')}</div>`;
  }
  const canvas=$('.graph-canvas',root),tooltip=$('.graph-tooltip',root);
  const flat=mode!=='knowledge';
  if(!flat&&!graph.nodes.length){canvas.innerHTML='<p class="graph-unavailable">이 범위의 지도 데이터가 없습니다. 시스템 분석을 실행하거나 선택한 지도의 JSON을 가져오세요.</p>';root.dataset.renderer='empty';const scope=$('#map-scope',root);if(scope)scope.onchange=()=>{knowledgeScopeId=scope.value;domain=data.workflows.find(w=>w.id===scope.value)?.domain||'all';render();};return;}
  graphView=placeGraph(flat,canvas,{graph,mode,focusIds:focus,view:flat?keptMapView:undefined,onSelect(node){if(mode==='workflows'&&!node){pendingHandoff=undefined;selectedFlow='all';render();return;}if(mode==='workflows'&&node?.kind==='workflow'&&node.refId!==selectedFlow){pendingHandoff=undefined;selectWorkflow(node.refId);render();return;}inspect(node);},onHover(node,event){tooltip.hidden=!node;if(node){tooltip.textContent=`${initials(node)} · ${node.label} · ${graphKinds[node.kind]||node.kind}`;const r=$('.graph-stage',root).getBoundingClientRect();tooltip.style.left=Math.max(8,Math.min(event.clientX-r.left+12,r.width-225))+'px';tooltip.style.top=Math.max(10,event.clientY-r.top-40)+'px';}}});
  root.dataset.renderer=flat?'flow-2d':graphView.available?'webgl-3d':'unavailable';
  if(flat){$('#graph-counts',root).textContent=mode==='workflows'?`${graph.nodes.filter(n=>n.kind==='workflow').length} 업무 · 공통 묶음 1개`:`${graph.nodes.filter(n=>n.kind==='task-stage').length} 단계 · ${graph.nodes.filter(n=>n.kind==='skill').length} 스킬`;$('[data-map-control="rotate"]',root).remove();$('.graph-space-label',root).textContent='SNC · WORKFLOW COMPOSITION';$('.graph-help',root).textContent='업무 클릭 → 경로 선택 · 스킬 호버 → 설명 · 클릭 → 고정 / 재클릭 → 닫기';if(mode==='workflows'&&selectedFlow==='all')note.textContent='선택한 업무 없음 · 업무 객체를 눌러 경로를 선택하세요';}
  if(!graphView.available)canvas.innerHTML='<p class="graph-unavailable">이 환경에서 WebGL 3D 화면을 열 수 없습니다. 옆의 객체 목록으로 같은 관계와 원문을 조회할 수 있습니다.</p>';
  selector.onchange=()=>{if(graphView.available)graphView.select(selector.value);else inspect(graph.nodes.find(n=>n.id===selector.value));};
  root.addEventListener('click',event=>{const b=event.target.closest('button');if(!b)return;if(b.dataset.mapNode){if(graphView.available)graphView.select(b.dataset.mapNode);else inspect(graph.nodes.find(n=>n.id===b.dataset.mapNode));}const action=b.dataset.mapControl;if(action==='in')graphView.zoom(.8);if(action==='out')graphView.zoom(1.25);if(action==='reset')graphView.reset();if(action==='rotate')b.setAttribute('aria-pressed',String(graphView.rotate()));});
  const scope=$('#map-scope',root);if(scope)scope.onchange=()=>{if(mode==='workflows'){if(selectedFlow!==scope.value)pendingHandoff=undefined;selectWorkflow(scope.value);}else{knowledgeScopeId=scope.value;domain=data.workflows.find(w=>w.id===scope.value)?.domain||'all';}render();};
  if(mode==='workflows'&&selectedFlow!=='all')inspect(graph.nodes.find(n=>n.id==='workflow:'+selectedFlow));
}
function knowledgeMap() {
  const tabs = Object.entries(knowledgeMapLabels).map(([source, name]) =>
    `<button type="button" data-knowledge-map="${source}" aria-pressed="${source === knowledgeMapSource}">${name}</button>`).join('');
  let content;
  if (knowledgeMapSource === 'wiki') {
    const wiki = data.knowledgeMaps?.sources.wiki;
    content = `<div class="map-source-info"><div><b>Wiki</b><p>공통 필수 스킬 snc-knowledge-wiki · 기술 지식 ${wiki?.pages || 0}개</p></div></div>` + graphShell('knowledge');
  } else if (data.organization.projects.length) {
    const options = data.organization.projects.map(project =>
      `<option value="${escape(project.id)}">${escape(project.name)}</option>`).join('');
    content = `<div class="knowledge-project-map"><label>지도에서 볼 프로젝트<select id="knowledge-project">${options}</select></label>
      <div class="project-maps" id="knowledge-project-map"></div></div>`;
  } else {
    content = empty('등록된 프로젝트가 없습니다', '프로젝트를 등록하고 폴더를 연결하면 로컬 지도를 볼 수 있습니다.',
      '<a class="button secondary" href="#projects">프로젝트 열기 ↗</a>');
  }
  return `<section class="knowledge-maps-region"><div class="map-source-tabs" role="group" aria-label="지식 지도 종류">${tabs}</div>${content}</section>`;
}
function mountKnowledgeProjectMap() {
  const select = $('#knowledge-project');
  if (!select) return;
  const projects = data.organization.projects;
  const preferred = knowledgeProjectId || organizationUI.selection('project')?.id;
  select.value = projects.some(project => project.id === preferred) ? preferred : projects[0].id;
  function showProject() {
    disposeKnowledgeMaps?.();
    knowledgeProjectId = select.value;
    disposeKnowledgeMaps = mountProjectMaps($('#knowledge-project-map'), {
      api, projectId: knowledgeProjectId, sections: [knowledgeMapSource],
    });
  }
  select.addEventListener('change', showProject);
  showProject();
}
function analysisPanel(){
  return '<section class="analysis-guide"><h3>작업 전 시스템 분석 안내</h3><p>작업을 시작하기 전에 분석 대상 폴더를 확인하세요. 지식 뱅크에서 프로젝트를 선택해 파일·심볼은 파일 지도, API·설정·자원은 리소스 지도에서 확인할 수 있습니다.</p></section>';
}
let viking={status:'STARTING',indexed:0,total:0};
function bankStatus(){
  const labels={STARTING:'로컬 검색 준비 중',INDEXING:'클라이언트 지식 색인 중',READY:'로컬 검색 준비됨',INDEX_ERROR:'로컬 검색 색인 확인 필요'};
  return `<div class="bank-state ${viking.status==='READY'?'ready':''}"><span class="status-dot"></span><div><b>${labels[viking.status]||labels.STARTING}</b><p>공개 Wiki·조각 스킬 ${viking.indexed} / ${viking.total}개 색인</p></div></div>`;
}
async function refreshViking(){
  try{viking=await api('/api/local-search/status');}catch{}
  for(const target of document.querySelectorAll('[data-bank-status]'))target.innerHTML=bankStatus();
}
function knowledgeView() {
  const heading = pageHeading(viewNames.knowledge, 'Wiki와 로컬 프로젝트 지도를 확인하세요.', '<a href="#settings" class="button secondary">로컬 검색 ↗</a>');
  if (knowledgeMapSource !== 'wiki') return heading + knowledgeMap();
  const shown = data.knowledge.documents.filter(d => (domain === 'all' || d.domain === domain) && match(d.title, d.summary, d.domain));
  return heading + `<div data-bank-status>${bankStatus()}</div>` + knowledgeMap() + filters(`<button data-domain="openviking" class="${domain === 'openviking' ? 'selected' : ''}" aria-pressed="${domain === 'openviking'}">OpenViking</button><button data-domain="snc" class="${domain === 'snc' ? 'selected' : ''}" aria-pressed="${domain === 'snc'}">SNC</button>`) + `<div class="result-caption">로컬 문서 검색 <span>·</span> ${shown.length}개 문서 <span>·</span> 원문 해시 확인</div><div class="knowledge-list">${data.knowledge.status !== 'available' ? empty('지식 뱅크를 찾을 수 없습니다', escape(data.knowledge.message)) : shown.length ? shown.map(doc => { const d = domainInfo(doc.domain); return `<button class="knowledge-row" data-doc="${doc.id}" data-kind="knowledge">${glyph(d, true)}<div><span class="doc-domain">${escape(d.english)}</span><h3>${escape(doc.title)}</h3><p>${escape(doc.summary)}</p><code>${escape(doc.path)}</code></div><span class="doc-date">${escape(doc.updated)}<small>PUBLIC · MARKDOWN</small></span><span>↗</span></button>`; }).join('') : empty('검색 결과가 없습니다', '다른 영역이나 검색어를 선택하세요.')}</div><div class="info-bar"><span>◉</span><p>공개 Wiki와 조각 스킬, 이 PC에 저장한 업무·이력·대화 기록은 로컬 OpenViking에서 검색합니다.</p></div>`;
}
function openHistory(kind,targetId=''){
  historySelection={kind,targetId,sourceId:'',showConfig:false};
  historyBranch=undefined;
  selectedTask=null;
  historyRevision=null;
  if(currentView()==='tasks'){render();void refreshCommandHistory();}
  else location.hash='tasks';
}
function openHistoryBranch(node,record){
  historyBranch={node:{id:node.id,key:node.key,name:node.name},taskId:record.id,revision:record.revision};
  const basis=historyBases[node.kind].includes(historySelection.basis)?historySelection.basis:undefined;
  historySelection={kind:node.kind,targetId:node.id,sourceId:'',showConfig:false,basis};
  selectedTask=record.source==='command'?record.id:null;
  historyRevision=null;
  query='';
  render();
  $('#history-record-map [data-history-basis][aria-pressed="true"]')?.focus({preventScroll:true});
}
function updateHistoryView(){
  // Not in the middle of a Korean syllable in the search box: compositionend re-renders with the new records.
  if(currentView()!=='tasks'||searchComposing)return;
  const previous=selectedTask;
  const listScroll=$('.history-list-rows')?.scrollTop;
  const viewport=$('#history-record-map .history-pipeline-viewport');
  const viewportScroll=viewport&&[viewport.scrollLeft,viewport.scrollTop];
  renderKeepingSearch();
  const list=$('.history-list-rows');
  if(list&&listScroll!==undefined)list.scrollTop=listScroll;
  if(previous===selectedTask&&viewportScroll){
    $('#history-record-map .history-pipeline-viewport')?.scrollTo(...viewportScroll);
  }
}
async function refreshCommandHistory(){
  if(!data||currentView()!=='tasks'||commandHistoryLoading)return;
  clearTimeout(commandHistoryTimer);
  commandHistoryLoading=true;
  try{
    const {records}=await api('/api/local-history/commands');
    if(JSON.stringify(records)!==JSON.stringify(commandHistoryRows)||commandHistoryError){
      const statuses=new Map(records.map(record=>[record.id,record.status]));
      for(const [id,detail] of commandHistoryDetails){
        if(statuses.get(id)!==detail.status)commandHistoryDetails.delete(id);
      }
      commandHistoryRows=records;
      commandHistoryError='';
      updateHistoryView();
    }
  }catch(error){
    if(commandHistoryError!==error.message){
      commandHistoryError=error.message;
      updateHistoryView();
    }
  }finally{
    commandHistoryLoading=false;
    if(currentView()==='tasks')
      commandHistoryTimer=setTimeout(refreshCommandHistory,commandHistoryRows.some(record=>record.status==='RUNNING')?1800:60000);
  }
}
function loadCommandHistoryDetail(record){
  if(commandHistoryDetails.has(record.id)||commandDetailLoads.has(record.id))return;
  commandDetailLoads.add(record.id);
  void api('/api/local-history/command?id='+encodeURIComponent(record.id))
    .then(detail=>commandHistoryDetails.set(record.id,detail))
    .catch(error=>commandHistoryDetails.set(record.id,{status:record.status,errorMessage:error.message}))
    .finally(()=>{
      commandDetailLoads.delete(record.id);
      if(selectedTask===record.id)updateHistoryView();
    });
}
function commandTargetContext(detail,kind,targetId){
  const items=kind==='project'?[detail.project]:kind==='employee'?detail.employees:detail.workflows;
  const target=items.find(item=>item?.id===targetId)??items[0];
  return target&&{target,employees:detail.employees,workflows:detail.workflows,pieces:detail.pieces};
}
function historyTargetsForRow(task){
  return task.source==='command'
    ? Object.values(task.targets).flat()
    : savedHistoryTargets(task).map(([,target])=>target);
}
function taskHistoryRow(task) {
  const timestamp=task.updatedAt??task.createdAt;
  const command=task.source==='command';
  const path=command
    ? Object.values(task.targets).filter(items=>items.length).map(items=>escape(items[0].name)+(items.length>1?' 외 '+(items.length-1):'')).join(' → ')
    : historyTargetsForRow(task).map(target=>escape(target.name)).join(' → ');
  const status=command ? commandHistoryStatuses[task.status]??'명령 요청'
    : task.stages.every(stage=>stage.status==='done')?'완료':task.stages.some(stage=>stage.status==='blocked')?'차단':
    task.stages.some(stage=>stage.status!=='ready')?'진행 중':'준비';
  const selected=selectedTask===task.id;
  return `<li><button type="button" class="history-list-row${selected?' selected':''}" data-task="${escape(task.id)}"${command?' data-history-command':''} aria-pressed="${selected}">
    <span class="history-list-meta"><span>${escape(status)}</span>${timestamp?`<time datetime="${escape(timestamp)}">${new Date(timestamp).toLocaleDateString('ko-KR')}</time>`:''}</span>
    <strong>${escape(task.title)}</strong>
    <span class="history-list-route">${path}</span>
  </button></li>`;
}
function renderHistoryMap(panel,model,actions={}){
  const bases=historyBases[panel.startKind];
  const basis=bases.includes(historySelection.basis)?historySelection.basis:bases[0];
  const controls=`<div class="filter-tabs history-map-bases" role="group" aria-label="지도 기준">
      ${bases.map(kind=>`<button type="button" data-history-basis="${kind}" class="${basis===kind?'selected':''}" aria-pressed="${basis===kind}">${kind==='all'?'전체':historyLabels[kind]+' 기준'}</button>`).join('')}
    </div>`+(panel.controls??'');
  if(model){
    const chart=historyPipelineGraph(model,{basis});
    mountHistoryViews.push(()=>mountHistoryPipeline(document.getElementById(panel.id),model,chart,actions));
    return historyPanel({...panel,controls,canvas:historyPipelineCanvas(model,chart,panel.id)});
  }
  if(panel.graph)mountHistoryViews.push(()=>mountHistoryMap(document.getElementById(panel.id),panel.graph,{...actions,scope:panel.startKind}));
  return historyPanel({...panel,controls,basis});
}
function tasksView() {
  const {kind}=historySelection;
  const targetMap=new Map(historyTargets(data,kind).map(target=>[target.id,target]));
  for(const record of commandHistoryRows){
    for(const target of record.targets[kind]){
      if(!targetMap.has(target.id))targetMap.set(target.id,target);
    }
  }
  const targets=[...targetMap.values()];
  if(historyBranch&&!targets.some(item=>item.id===historyBranch.node.id))targets.push(historyBranch.node);
  if(historySelection.targetId&&!targets.some(item=>item.id===historySelection.targetId)){
    historySelection.targetId='';
    historySelection.sourceId='';
    historySelection.showConfig=false;
  }
  const {targetId,sourceId,showConfig}=historySelection;
  const commands=commandHistoryRows.filter(record=>targetId?record.targets[kind].some(target=>target.id===targetId)
    : kind==='workflow'||record.targets[kind].length);
  const records=[...scopedHistoryTasks(data.tasks,kind,targetId),...commands];
  const shown=records.filter(task=>
    match(task.title,task.objective,...historyTargetsForRow(task).map(target=>target.name)))
    .sort((a,b)=>(b.updatedAt??b.createdAt??'').localeCompare(a.updatedAt??a.createdAt??''));
  const task=shown.find(item=>item.id===selectedTask)??shown[0];
  if(!task||task.id!==selectedTask){
    selectedTask=task?.id??null;
    historyRevision=null;
  }
  const command=task?.source==='command';
  const details=command?commandHistoryDetails.get(task.id):undefined;
  if(command&&!details)loadCommandHistoryDetail(task);
  const commandContext=details&&!details.errorMessage?commandTargetContext(details,kind,targetId):null;
  const events=task&&!command?(data.events??[]).filter(event=>event.taskId===task.id).sort((a,b)=>b.revision-a.revision):[];
  const viewed=task&&!command?savedHistoryRevision(events,task,historyRevision):null;
  const branchTask=!task&&!query&&historyBranch?data.tasks.find(item=>item.id===historyBranch.taskId):null;
  const displayRecord=command?details:viewed??(branchTask?savedHistoryRevision(data.events,branchTask,historyBranch.revision):null);
  const revisions=viewed?[...new Set([task.revision,...events.filter(event=>event.after).map(event=>event.revision)])].sort((a,b)=>b-a):[];
  const recordMap=command?historyGraph(kind,commandContext):displayRecord?savedHistoryGraph(displayRecord,data.organization.requests):null;
  const recordControls=viewed?historyRevisionControl(revisions,task.revision,viewed.revision):'';
  const recordNote=commandContext&&command?'명령 프롬프트에 저장된 요청 경로'
    : branchTask?'이 항목의 업무 이력이 없어 원본 이력에 저장된 연결을 표시합니다.'
    : recordMap?.partial||viewed?.snapshotOrigin==='legacy-stage-state'?'이 기록에 저장된 연결만 표시합니다.':'';
  const model=commandContext?historyPipeline({kind,targetId,configuration:commandContext})
    : !command&&displayRecord?historyPipeline({kind,targetId,record:displayRecord,requests:data.organization.requests,events:data.events}):null;
  const record=renderHistoryMap({id:'history-record-map',title:'이력 지도',initials,
    subtitle:task?.title??displayRecord?.title,controls:recordControls,graph:recordMap,startKind:kind,note:recordNote,showRecordedPath:false,
    empty:command?details?.errorMessage??(details?'저장된 요청 경로가 없습니다.':'요청 경로를 불러오는 중입니다.'):'표시할 이력이 없습니다.'},
    model,{focusKey:historyBranch?.node.key,onDrill:node=>openHistoryBranch(node,displayRecord)});

  const sources=showConfig&&targetId?historySources(data,kind,targetId):[];
  const source=sources.find(item=>item.id===sourceId)??sources[0];
  const config=showConfig&&targetId?renderHistoryMap({id:'history-config-map',title:'구성 지도',initials,
    subtitle:source?.target.name,controls:kind!=='workflow'?historyConfigControl(sources,source?.id):'',
    graph:historyGraph(kind,source),startKind:kind,note:source?.partial?'이 시점에 저장된 구성만 표시합니다.':'',
    empty:'표시할 구성이 없습니다.'},source?historyPipeline({kind,targetId,configuration:source}):null):'';
  const list=`<aside class="history-list" aria-labelledby="history-list-heading">
    <div class="history-list-header"><h2 id="history-list-heading">이력 목록</h2><span>${shown.length}건</span></div>
    ${searchField('이력 검색','이력 목록 검색')}
    ${historyFilters({kind,targetId,targets})}
    ${targetId?`<button type="button" class="text-link history-config-toggle" data-history-config aria-expanded="${showConfig}">${showConfig?'구성 지도 닫기':'구성 지도 보기'}</button>`:''}
    ${commandHistoryError?`<p class="history-list-empty" role="status">${escape(commandHistoryError)}</p>`:''}
    ${shown.length?`<ul class="history-list-rows">${shown.map(taskHistoryRow).join('')}</ul>`:
      `<p class="history-list-empty">${data.tasks.length||commandHistoryRows.length?'조건에 맞는 이력이 없습니다.':'저장된 업무 이력이 없습니다.'}</p>`}
  </aside>`;
  return pageHeading(viewNames.tasks,'저장된 업무의 경로와 단계별 근거를 확인하세요.',
    '<a href="#workflows" class="button primary">+ 새 업무 준비</a>')
    +`<div class="task-layout history-layout">${list}<div class="history-detail">${record}${config}${task?`<section class="task-detail">${command?commandHistoryCard(task,details):taskDetail(task,viewed,events)}</section>`:''}</div></div>`;
}
function commandHistoryCard(record,detail){
  if(!detail||detail.errorMessage)return `<p role="status">${escape(detail?.errorMessage??'명령 기록을 불러오는 중입니다.')}</p>`;
  return `<div class="detail-top"><div><h2>${escape(record.title)}</h2><p>명령 프롬프트 · ${escape(commandHistoryStatuses[detail.status]??'요청')}</p></div></div>
    <dl class="task-info"><dt>대화 세션</dt><dd>${escape(detail.sessionTitle)}</dd><dt>모델</dt><dd>${escape(detail.model)}</dd>
      <dt>요청 시각</dt><dd>${escape(new Date(detail.createdAt).toLocaleString('ko-KR'))}</dd></dl>
    <h3>요청</h3><pre class="document-body">${escape(detail.request)}</pre>
    ${detail.output?`<h3>응답</h3><pre class="document-body">${escape(detail.output)}</pre>`:''}
    ${detail.error?`<p class="form-note">${escape(detail.error)}</p>`:''}`;
}
function assignmentDetail(assignment) {
  if(!assignment)return '';
  const fields=[
    ['담당 지시',assignment.instruction],
    ['인계 산출물',assignment.expectedOutput],
    ['배정 완료 기준',assignment.acceptance],
    ['선행 근거',assignment.prerequisites?.map(item=>[item.stageName,item.name,item.expectedOutput].filter(Boolean).join(' · ')).filter(Boolean).join(' / ')],
  ].filter(([,value])=>value);
  return fields.length?`<dl class="task-info org-handoff-facts">${fields.map(([label,value])=>`<dt>${escape(label)}</dt><dd>${escape(value)}</dd>`).join('')}</dl>`:'';
}
function taskHandoff(handoff,objective) {
  if(!handoff)return '';
  const route=[handoff.project?.name,handoff.employee?.name,handoff.assignment?.stageName].filter(Boolean).join(' → ');
  const original=handoff.request&&handoff.request!==objective
    ?`<details><summary>지시 원문</summary><p class="org-handoff-instruction">${escape(handoff.request)}</p></details>`:'';
  return (route||handoff.assignment?.id==='direct')?`<section class="org-linked-details"><h3>저장된 배정</h3>
    <p>${escape(route||'업무 직접 지정')}</p>${assignmentDetail(handoff.assignment)}${original}</section>`:'';
}
function taskDetail(task,viewed,events) {
  const historical=viewed.revision!==task.revision;
  return `<div class="detail-top">${glyph(domainInfo(task.domain))}<div><span class="eyebrow">WORK RECORD · REVISION ${viewed.revision}</span><h2>${escape(task.title)}</h2></div></div>${taskHandoff(viewed.handoff,task.objective)}<dl class="task-info"><dt>목표</dt><dd>${escape(task.objective)}</dd><dt>대상·범위</dt><dd>${escape(task.scope)}</dd><dt>완료 조건</dt><dd>${escape(task.acceptance)}</dd><dt>작업 전 분석</dt><dd>${viewed.analysis?.id?`${escape(viewed.analysis.project)} · ${escape(viewed.analysis.status)} · ${escape(viewed.analysis.at)}<small>파일 지도 r${viewed.analysis.mapVersions?.graft?.revision||'—'} · 리소스 지도 r${viewed.analysis.mapVersions?.graphify?.revision||'—'}</small>`:'저장된 분석 기록 없음 · 작업 시작 전 시스템 분석을 실행하세요.'}</dd></dl><button class="button secondary" data-prompt="${task.id}">에이전트 요청문 보기 ↗</button> ${reportButton("task",task.id,viewed.revision)}<div class="history-heading"><h3>저장한 업무 그래프</h3><span class="outline-badge">${historical?'과거 기록 · 읽기 전용':'최신 기록'} · r${viewed.revision}</span></div>${viewed.snapshotOrigin==='legacy-stage-state'?'<p class="subtle-note">이전 기록은 스킬 연결이 보존되지 않아 저장된 단계 상태만 표시합니다.</p>':''}${graphShell('task')}<div class="history-heading"><h3>변경 이력</h3><span>${events.length}개 실제 이벤트</span></div><div class="history-timeline">${events.map(e=>`<button class="history-event ${viewed.revision===e.revision?'active':''}" data-revision="${e.revision}"><b>r${e.revision}</b><span>${e.type==='task.created'?'업무 준비':'단계 변경'}<small>${new Date(e.at).toLocaleString('ko-KR')}</small></span><span>${e.after.stages.filter(s=>s.status==='done').length}/${e.after.stages.length} 완료</span></button>`).join('')||'<p class="subtle-note">보존된 변경 이벤트가 없습니다.</p>'}</div>${historical?'<p class="info-bar">선택한 시점의 단계·스킬·원문 해시를 보고 있습니다. 최신 기록을 선택하면 편집할 수 있습니다.</p>':''}<div class="task-stages">${viewed.stages.map((s, i) => `<form class="stage-form" data-stage="${s.id}" data-task-id="${task.id}"><div class="stage-heading"><span class="step-no">${String(i + 1).padStart(2, '0')}</span><b>${escape(s.name)}</b><span class="status-pill ${s.status}">${statusName(s.status)}</span></div>${stageContract(s)}${renderGateFields(s,historical)}<label>결과·검증 근거<textarea name="evidence" rows="2" maxlength="8000" ${historical?'readonly':''} placeholder="결과 파일, 실행 명령과 결과, 확인한 내용을 기록하세요.">${escape(s.evidence)}</textarea></label>${historical?'':`<div class="stage-controls"><label><span class="sr-only">단계 상태</span><select name="status">${['ready', 'in_progress', 'done', 'blocked'].map(v => `<option value="${v}" ${s.status === v ? 'selected' : ''}>${statusName(v)}</option>`).join('')}</select></label><button class="button secondary" type="submit">단계 저장</button></div>`}</form>`).join('')}</div>`;
}
function settingsView() {
  return pageHeading(viewNames.settings,'서버 주소와 일반 라이선스는 앱의 SNC 메뉴에서 변경합니다.')+appearanceSettings()+
    `<section class="model-provider-settings"></section><section class="settings-card"><h2>로컬 검색</h2><div data-bank-status>${bankStatus()}</div>
      <form id="viking-search"><label>스킬·Wiki 검색<input name="query" type="search" maxlength="500" required placeholder="예: Spring Boot 업그레이드"></label>
      <button class="button primary" type="submit">검색</button><div id="viking-results" role="status"></div></form></section>`+reportSettings();
}
const consoleContainer=document.createElement('section');
consoleContainer.id='snc-console';
const consoleSnapshot=()=>({...data,revision:`${data.organization.revision}:${data.workflowRevision}`,projects:data.organization.projects,employees:data.organization.employees,pieces:data.skills.map(s=>({...s,availability:'AVAILABLE'})),commandConsoleReferences:true});
// {background:true}: a refresh of what is already shown, not covered by the loading screen (loading.mjs).
const commandView=createConsoleView({document,getSnapshot:consoleSnapshot,onTargetChange(){},
  get:(url,options={})=>api(url,options.background?{headers:backgroundHeaders}:{}),
  post:(url,input,options={})=>api(url,{method:'POST',body:JSON.stringify(input),...(options.background?{headers:backgroundHeaders}:{})})});
// 학습: the lessons of the 업무·프로젝트·직원 chosen on its page, above its prompt (read quietly, not covered).
const lessonsPanel=createLessonsPanel({document,post:(url,input)=>api(url,{method:'POST',body:JSON.stringify(input),...(url.endsWith('/list')?{headers:backgroundHeaders}:{})})});
function consolePage(){return pageHeading(viewNames.console,'');}
let pendingIntegrationReference;
function openIntegrationPrompt(reference){
  pendingIntegrationReference=reference;
  location.hash='console';
}
function mountConsole(actual){
  const inline=['projects','employees','workflows'].includes(actual);
  if(actual!=='console'&&!inline)return;
  // Each page tags the prompt with its own kind only: 프로젝트 a project, 직원 an employee, 업무 a workflow — the one
  // chosen on the page, else the first — and the tag cannot be taken off there. 명령 프롬프트 takes no tag from another
  // page (a session keeps the target it was started with).
  const first=list=>list?.[0]?{id:list[0].id}:null;
  const pick=(type,chosen,fallback)=>{const item=chosen??fallback;return item?{type,id:item.id}:null;};
  const flows=(data.workflows??[]).filter(flow=>flow.id!=='snc-common');
  const target=actual==='projects'?pick('project',organizationUI.selection('project'),first(data.organization?.projects))
    :actual==='employees'?pick('employee',organizationUI.selection('employee'),first(data.organization?.employees))
    :actual==='workflows'?pick('business',flows.some(flow=>flow.id===selectedFlow)?{id:selectedFlow}:null,first(flows)):null;
  main.insertAdjacentHTML('beforeend','<p class="form-note console-analysis-guidance">작업을 시작하기 전에 지식 뱅크에서 프로젝트의 파일 지도와 리소스 지도를 확인하세요.</p>');
  // On its own page the prompt fills the window like Codex's conversation; inside other pages it stays a panel.
  consoleContainer.classList.toggle('console-full',actual==='console');
  if(inline&&target){
    const list=target.type==='business'?flows:target.type==='employee'?data.organization?.employees:data.organization?.projects;
    main.append(lessonsPanel.element);
    void lessonsPanel.show({...target,name:list?.find(item=>item.id===target.id)?.name??target.id});
  }
  // Picked on the page (not the page's first item by default): the prompt keeps it; else the request's own 업무 of the
  // page's kind is found by the SNC rules when it is sent.
  const chosen=actual==='projects'?Boolean(organizationUI.selection('project')):actual==='employees'?Boolean(organizationUI.selection('employee'))
    :actual==='workflows'?flows.some(flow=>flow.id===selectedFlow):true;
  main.append(consoleContainer);commandView.attach(consoleContainer,target,{locked:inline,chosen});
  if(actual==='console'&&pendingIntegrationReference){
    commandView.insertIntegrationReference(pendingIntegrationReference);
    pendingIntegrationReference=undefined;
  }
}
function render() {
  if(!data){
    if(currentView()==='settings'){
      $('#breadcrumb').textContent=viewNames.settings;
      main.innerHTML=settingsView();
      mountAppearanceSettings($('.appearance-settings'));mountModelProvider($('.model-provider-settings'),api);
      void refreshViking();
      void mountReportSettings($('.pdf-settings'),api);
    }else if(connectionError){
      main.innerHTML=empty('서버에 연결할 수 없습니다',escape(connectionError),
        '<button class="button primary" id="retry">다시 시도</button> <a href="#settings" class="button secondary">로컬 검색 열기</a>');
      $('#retry').onclick=()=>location.reload();
    }
    return;
  }
  const upcoming=Object.hasOwn(viewNames,currentView())?currentView():'overview',same=upcoming===renderedView;
  keptMapView=same?graphView?.viewState?.():undefined;
  const restoreScroll=same?keepScroll():null;
  commandView.detach();
  // The 3D knowledge map is parked for the next visit (placeGraph); other maps are disposed.
  if(graphView?.park&&graphKey){keptGraph?.view.dispose();graphView.park();keptGraph={key:graphKey,view:graphView};}
  else graphView?.dispose();
  graphView=null;graphKey=null;
  organizationUI.dispose(same);
  disposeKnowledgeMaps?.();
  disposeKnowledgeMaps = undefined;
  for(const dispose of disposeHistoryMaps)dispose();
  disposeHistoryMaps=[];
  mountHistoryViews=[];
  const view = currentView();
  const actual = Object.hasOwn(viewNames,view) ? view : 'overview';
  document.querySelectorAll('[data-nav]').forEach(a => { const active = a.dataset.nav === actual; a.classList.toggle('active', active); if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $('#breadcrumb').textContent = viewNames[actual];
  main.innerHTML = ({ overview,console:consolePage,projects:()=>organizationUI.render('project',viewNames.projects),employees:()=>organizationUI.render('employee',viewNames.employees), workflows: workflowsView, skills: skillsView, knowledge: knowledgeView, tasks: tasksView, settings: settingsView, integrations:()=>pageHeading(viewNames.integrations,'연결을 등록하고 명령 프롬프트에서 이름으로 호출하세요.')+integrationsPage() }[actual])();
  if(actual==='overview')main.querySelector('.stats')?.insertAdjacentHTML('afterend',organizationUI.overview());
  if(actual==='projects'||actual==='employees')organizationUI.mount(actual==='projects'?'project':'employee');else mountGraph();
  for(const mount of mountHistoryViews)disposeHistoryMaps.push(mount());
  mountConsole(actual);
  if (actual === 'knowledge') mountKnowledgeProjectMap();
  if(actual==='settings'||(actual==='knowledge' && knowledgeMapSource==='wiki'))void refreshViking();
  if(actual==='settings'){
    mountAppearanceSettings($('.appearance-settings'));mountModelProvider($('.model-provider-settings'),api);
    void mountReportSettings($('.pdf-settings'),api);
  }
  if(actual==='integrations')mountIntegrations($('.integrations-workspace'),api,openIntegrationPrompt);
  renderedView=actual;keptMapView=undefined;
  restoreScroll?.();
}
async function openDocument(id, kind) {
  const task=currentView()==='tasks'&&kind==='skill'?data.tasks.find(t=>t.id===selectedTask):null;
  const doc = task?await api(`/api/history-document?id=${task.id}&revision=${historyRevision||task.revision}&skill=${encodeURIComponent(id)}`):await api(`/api/document?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`);
  showModal(doc.title, `<div class="document-path">${escape(doc.path)}</div><pre class="document-body">${escape(doc.content)}</pre><button class="button secondary" id="copy-document">본문 복사</button>`);
  $('#copy-document').onclick = () => copyText(doc.content);
  if(data&&kind==='skill'&&!task){const control=document.createElement('button');control.className='button primary';control.textContent='명령 프롬프트에 스킬 첨부';control.onclick=()=>{modal.close();location.hash='console';render();commandView.addSkill(id);};document.querySelector('#modal-content').append(control);}
}
async function copyText(text) { try { await navigator.clipboard.writeText(text); toast('클립보드에 복사했습니다.'); } catch { toast('복사하지 못했습니다. 본문을 선택해 복사하세요.'); } }
function pipelineRow(flow,pipeline){
  return `<div class="pipeline-row" data-pipeline-id="${escape(pipeline.id)}"><label>연결할 업무<select data-pipeline-child>${data.workflows.filter(w=>!w.required&&w.id!==flow.id).map(w=>`<option value="${w.id}" ${pipeline.workflowId===w.id?'selected':''}>${escape(w.name)}</option>`).join('')}</select></label><label>삽입 위치<select data-pipeline-position><option value="start" ${pipeline.afterStageId==='start'?'selected':''}>전문 업무 시작 전</option>${flow.stages.map(s=>`<option value="${escape(s.id)}" ${pipeline.afterStageId===s.id?'selected':''}>${escape(s.name)} 뒤</option>`).join('')}</select></label><div class="pipeline-actions"><button type="button" data-pipeline-view>업무 조회</button><button type="button" data-pipeline-move="up" aria-label="파이프라인 위로">↑</button><button type="button" data-pipeline-move="down" aria-label="파이프라인 아래로">↓</button><button type="button" data-pipeline-remove aria-label="파이프라인 삭제">×</button></div></div>`;
}
function registrationStage(index){
  return `<section class="registration-stage" data-stage-key="${crypto.randomUUID()}"><div class="registration-stage-heading"><label>단계 이름<input data-stage-name required maxlength="160" value="단계 ${index}"></label><button type="button" class="text-link" data-registration-remove-stage>단계 삭제</button></div><div class="registration-items"></div><p class="form-note">오른쪽에서 스킬 또는 업무를 조회한 뒤 이 단계에 추가하세요.</p></section>`;
}
function syncRegistrationTargets(){
  const select=$('#registration-target');if(!select)return;const previous=select.value;
  select.innerHTML=[...document.querySelectorAll('.registration-stage')].map((stage,i)=>`<option value="${stage.dataset.stageKey}">${i+1}. ${escape($('[data-stage-name]',stage).value||'단계')}</option>`).join('');
  if([...select.options].some(o=>o.value===previous))select.value=previous;
}
function renderRegistrationCatalog(){
  const list=$('#registration-catalog');if(!list)return;
  const q=$('#registration-search').value.toLowerCase(),workflow=registrationKind==='workflow';
  const source=workflow?data.workflows:data.skills,managed=new Set(data.workflows.find(w=>w.required).managedSkills);
  const words=q.split(/\s+/u).filter(Boolean),score=item=>{const name=item.name.toLowerCase(),text=[item.name,item.description,item.id,...(item.stages||[]).map(s=>s.name)].join(' ').toLowerCase();if(!words.every(word=>text.includes(word)))return -1;return words.reduce((sum,word)=>sum+(name.includes(word)?4:0)+(item.id.toLowerCase().includes(word)?2:0)+1,0);};
  // Every word must match; names that contain them come first, then the catalog order.
  const shown=source.map((item,index)=>({item,index,score:score(item)})).filter(entry=>entry.score>=0).sort((a,b)=>b.score-a.score||a.index-b.index).map(entry=>entry.item);
  list.innerHTML=shown.map(item=>{const included=workflow?item.required:managed.has(item.id);return `<div class="registration-catalog-row"><div><b>${escape(item.name)}</b><p>${escape(item.description)}</p></div><div class="registration-catalog-actions"><button type="button" class="text-link" data-registration-view="${item.id}" data-lookup-kind="${registrationKind}">${workflow?'업무':'스킬'} 조회</button><button type="button" class="button secondary" data-registration-add="${item.id}" data-lookup-kind="${registrationKind}" ${included?'disabled':''}>${included?'공통에 포함':(workflow?'업무':'스킬')+' 추가'}</button></div></div>`;}).join('')||'<p class="form-note">검색 결과가 없습니다.</p>';
  for(const button of document.querySelectorAll('[data-registration-kind]'))button.setAttribute('aria-pressed',String(button.dataset.registrationKind===registrationKind));
}
function registerWorkflow(){
  registrationKind='skill';registrationPreviewToken++;
  showModal('업무 등록',`<p class="modal-description">단계별로 스킬과 다른 업무를 함께 추가합니다. 조회 패널을 열어도 작성 중인 내용은 유지됩니다.</p><form id="workflow-register-form" data-revision="${data.workflowRevision}"><div class="form-grid"><label>업무 이름<input name="name" required maxlength="160"></label><label>업무 영역<select name="domain">${data.domains.filter(d=>d.id!=='common').map(d=>`<option value="${d.id}">${escape(d.name)}</option>`).join('')}</select></label><label class="full">업무 설명<textarea name="description" required maxlength="4000" rows="2"></textarea></label></div><div class="common-notice registration-common"><span>◈ 필수 공통 업무 · 하나의 업무로 자동 포함</span><button type="button" class="text-link" data-registration-view="snc-common" data-lookup-kind="workflow">공통 업무 조회</button></div><div class="registration-layout"><div><h3>단계 구성</h3><div id="registration-stages">${registrationStage(1)}</div><button type="button" class="button secondary" data-registration-add-stage>+ 단계 추가</button></div><aside class="registration-picker"><h3>업무·스킬 조회 및 추가</h3><div class="registration-tabs"><button type="button" data-registration-kind="skill" aria-pressed="true">스킬 ${data.skills.length}</button><button type="button" data-registration-kind="workflow" aria-pressed="false">업무 ${data.workflows.length}</button></div><label>업무·스킬 검색<input id="registration-search" type="search" placeholder="이름, 설명, 단계로 검색"></label><label>추가할 단계<select id="registration-target"></select></label><div id="registration-catalog"></div><section id="registration-preview" aria-live="polite" tabindex="0" aria-label="업무·스킬 상세"><p>조회할 업무 또는 스킬을 선택하세요.</p></section></aside></div><p id="registration-error" role="alert"></p><div class="registration-submit"><span>각 단계 안의 스킬·업무는 목록 순서로 연결합니다.</span><button type="submit" class="button primary">업무 등록 저장 ↗</button></div></form>`);
  syncRegistrationTargets();renderRegistrationCatalog();
}
async function previewRegistration(kind,id,targetSelector='#registration-preview'){
  const token=++registrationPreviewToken,preview=$(targetSelector);if(!preview)return;
  if(kind==='workflow'){
    const flow=data.workflows.find(w=>w.id===id);if(!flow)return;
    preview.innerHTML=`<span class="eyebrow">${flow.required?'필수 공통 업무':'업무 조회'}</span><h3>${escape(flow.name)}</h3><p>${escape(flow.description)}</p><b>${flow.stages.length}개 단계${flow.required?' · 기본 조각 22개 · Desktop 공통 지원':''}</b><ol>${flow.stages.map(s=>`<li><b>${escape(s.name)}</b><p>${(s.tasks||s.skills.map(pieceId=>({pieceId}))).map(t=>escape(t.workflowId?data.workflows.find(w=>w.id===t.workflowId)?.name:data.skills.find(p=>p.id===t.pieceId)?.name)).join(' → ')}</p></li>`).join('')}</ol>${flow.required?'<p>준비 4단계와 검토·보완·종료 3단계를 같은 공통 소유자가 관리합니다. Desktop Agent는 상황별 화면 입력 아래에 연결됩니다.</p>':''}`;
  }else{
    preview.innerHTML='<p>스킬 원문을 읽고 있습니다…</p>';
    try{const value=await api('/api/document?kind=skill&id='+encodeURIComponent(id));if(token===registrationPreviewToken&&preview.isConnected)preview.innerHTML=`<h3>${escape(value.title)}</h3><pre class="registration-skill-document">${escape(value.content)}</pre>`;}catch(error){if(token===registrationPreviewToken)preview.textContent=error.message;}
  }
}
function addRegistrationItem(kind,id){
  const source=(kind==='workflow'?data.workflows:data.skills).find(item=>item.id===id),target=[...document.querySelectorAll('.registration-stage')].find(stage=>stage.dataset.stageKey===$('#registration-target').value);
  const core=data.workflows.find(w=>w.required);
  if(!source||!target)return;
  if(source.required||core.managedSkills.includes(id)){toast('필수 공통 업무에 이미 포함되어 있습니다.');return;}
  $('.registration-items',target).insertAdjacentHTML('beforeend',`<div class="registration-item" data-item-id="${id}" data-item-kind="${kind}"><span><small>${kind==='workflow'?'연결 업무':'스킬'}</small><b>${escape(source.name)}</b></span><div><button type="button" class="text-link" data-registration-view="${id}" data-lookup-kind="${kind}">${kind==='workflow'?'업무':'스킬'} 조회</button><button type="button" data-registration-item-move="up" aria-label="항목 위로">↑</button><button type="button" data-registration-item-move="down" aria-label="항목 아래로">↓</button><button type="button" data-registration-item-remove aria-label="항목 삭제">×</button></div></div>`);
}
function editPipelines(id){
  const flow=data.workflows.find(w=>w.id===id&&!w.required)||data.workflows.find(w=>!w.required);
  showModal('업무 파이프라인 구성',`<p class="modal-description">다른 전문 업무를 현재 업무의 단계 사이에 연결합니다. 시작·종료의 공통 절차는 최상위 업무에서 한 번 적용하고 반복 이벤트 정책은 공유합니다.</p><div class="common-notice">필수 공통 업무 · 자동 포함 / 삭제 불가</div><form id="pipeline-form" data-revision="${data.workflowRevision}"><label>구성할 업무<select id="pipeline-parent" name="parent">${data.workflows.filter(w=>!w.required).map(w=>`<option value="${w.id}" ${w.id===flow.id?'selected':''}>${escape(w.name)}</option>`).join('')}</select></label><div id="pipeline-list">${flow.pipelines.map(p=>pipelineRow(flow,p)).join('')}</div><button class="button secondary" type="button" data-pipeline-add>+ 업무 연결 추가</button><p class="form-note">같은 삽입 위치의 연결은 목록 순서대로 진행합니다. 자기 자신·순환 연결은 저장할 수 없습니다. 변경은 새로 준비하는 업무부터 적용됩니다.</p><button class="button primary" type="submit">파이프라인 저장 ↗</button></form><section id="pipeline-workflow-preview" tabindex="0" aria-live="polite" aria-label="연결 업무 상세"><p>연결할 업무의 조회 버튼을 누르면 설명과 단계를 확인할 수 있습니다.</p></section><div class="pipeline-history"><h3>구성 변경 이력</h3>${(data.workflowEvents||[]).filter(e=>e.workflowId===flow.id).slice(-5).reverse().map(e=>`<p>r${e.revision} · 연결 ${e.after.pipelines.length}개 · ${new Date(e.at).toLocaleString('ko-KR')}</p>`).join('')||'<p>저장한 구성 변경이 없습니다.</p>'}</div>`);
}
function prepare(id) {
  const flow=data.workflows.find(item=>item.id===id);
  if(!flow)return;
  const source=pendingHandoff?.workflowId===id?pendingHandoff:undefined;
  const request=source?data.organization.requests.find(item=>item.id===source.requestId):undefined;
  const assignment=request?.assignments.find(item=>item.assignmentId===source.assignmentId&&item.workflowCandidates?.includes(id));
  if(source?.assignmentId && !assignment){toast('지시 준비 목록에서 배정을 다시 선택하세요.');return;}
  const eligible=assignment?[]:requestEmployees(request,id);
  const route=assignment?[request.targetName,assignment.employee?.name,assignment.stageName,flow.name].filter(Boolean).join(' → '):request?.targetName;
  const prerequisites=assignment?.dependsOn?.map(key=>{
    const prior=request.assignments.find(item=>item.assignmentId===key);
    return {stageName:prior?.stageName,name:prior?.employee?.name??request.workflowDefinitions.find(item=>item.id===prior?.workflowId)?.name,expectedOutput:prior?.expectedOutput};
  });
  const objective=assignment?.instruction??(request?.request?.length<=4000?request.request:'');
  const handoff=route?`<section class="org-linked-details"><h3>업무 인계</h3><p>${escape(route)}</p>
    ${assignmentDetail(assignment&&{...assignment,prerequisites})}
    ${request.request&&request.request!==objective?`<details><summary>지시 원문</summary><p class="org-handoff-instruction">${escape(request.request)}</p></details>`:''}
    ${eligible.length>1?`<label>담당 직원<select name="handoffEmployeeId" required><option value="">직원 선택</option>${eligible.map(employee=>`<option value="${escape(employee.id)}">${escape(employee.name)}</option>`).join('')}</select></label>`:''}</section>`:'';
  showModal(`${flow.name} 준비`, `<p class="modal-description">목표와 완료 조건을 정리하면 업무 흐름과 요청문을 연결해 저장합니다.</p>
    <form id="prepare-form" data-workflow="${escape(id)}" data-handoff-request="${escape(request?.id)}" data-handoff-assignment="${escape(assignment?.assignmentId)}">
    ${handoff}${analysisPanel()}
    <label>업무 이름<input name="title" required maxlength="160" placeholder="예: 안전작업허가 승인 화면 개선"></label>
    <label>목표<textarea name="objective" required maxlength="4000" rows="3" placeholder="어떤 문제를 해결하나요?">${escape(objective)}</textarea></label>
    <label>대상·범위<input name="scope" required maxlength="4000" placeholder="저장소, 대상 시스템과 변경 범위"></label>
    <label>완료 조건<textarea name="acceptance" required maxlength="4000" rows="2" placeholder="어떤 결과를 확인하면 완료인가요?">${escape(assignment?.acceptance)}</textarea></label>
    <div class="info-bar"><p>${(flow.resolvedStages||flow.stages).map(stage=>escape(stage.name)).join(' → ')}</p></div>
    <button class="button primary" type="submit">업무 준비 저장 ↗</button></form>`);
}
document.addEventListener('click', async event => {
  const target = event.target.closest('button, a'); if (!target) return;
  try {
    if (target.dataset.reportKind) {
      if (target.disabled) return;
      target.disabled=true;
      try {
        const report=buildReport(data,target.dataset.reportKind,target.dataset.reportId,Number(target.dataset.reportRevision));
        const result=await api('/api/local-report/export',{method:'POST',body:JSON.stringify(report)});
        if (result.saved) toast('PDF를 저장했습니다.');
      } finally { target.disabled=false; }
      return;
    }
    if (target.dataset.knowledgeMap) {
      knowledgeMapSource = target.dataset.knowledgeMap;
      render();
      $(`[data-knowledge-map="${knowledgeMapSource}"]`).focus();
      return;
    }
    if(target.hasAttribute('data-register-workflow')){registerWorkflow();return;}
    if(target.dataset.registrationKind){registrationKind=target.dataset.registrationKind;renderRegistrationCatalog();return;}
    if(target.dataset.registrationView){await previewRegistration(target.dataset.lookupKind,target.dataset.registrationView);return;}
    if(target.dataset.registrationAdd){addRegistrationItem(target.dataset.lookupKind,target.dataset.registrationAdd);return;}
    if(target.hasAttribute('data-registration-add-stage')){$('#registration-stages').insertAdjacentHTML('beforeend',registrationStage(document.querySelectorAll('.registration-stage').length+1));syncRegistrationTargets();$('#registration-target').value=$('.registration-stage:last-child').dataset.stageKey;return;}
    if(target.hasAttribute('data-registration-remove-stage')){if(document.querySelectorAll('.registration-stage').length===1){toast('업무 단계는 한 개 이상 필요합니다.');return;}target.closest('.registration-stage').remove();syncRegistrationTargets();return;}
    if(target.hasAttribute('data-registration-item-remove')){target.closest('.registration-item').remove();return;}
    if(target.dataset.registrationItemMove){const row=target.closest('.registration-item');if(target.dataset.registrationItemMove==='up'&&row.previousElementSibling)row.previousElementSibling.before(row);if(target.dataset.registrationItemMove==='down'&&row.nextElementSibling)row.nextElementSibling.after(row);return;}
    if(target.hasAttribute('data-pipeline-view')){await previewRegistration('workflow',target.closest('.pipeline-row').querySelector('[data-pipeline-child]').value,'#pipeline-workflow-preview');return;}
    if(target.dataset.pipelineEditor){editPipelines(target.dataset.pipelineEditor);return;}
    if(target.hasAttribute('data-pipeline-add')){const flow=data.workflows.find(w=>w.id===$('#pipeline-parent').value);$('#pipeline-list').insertAdjacentHTML('beforeend',pipelineRow(flow,{id:'p-'+crypto.randomUUID(),workflowId:data.workflows.find(w=>!w.required&&w.id!==flow.id)?.id,afterStageId:'start'}));return;}
    if(target.hasAttribute('data-pipeline-remove')){target.closest('.pipeline-row').remove();return;}
    if(target.dataset.pipelineMove){const row=target.closest('.pipeline-row');if(target.dataset.pipelineMove==='up'&&row.previousElementSibling)row.previousElementSibling.before(row);if(target.dataset.pipelineMove==='down'&&row.nextElementSibling)row.nextElementSibling.after(row);return;}
    if(target.dataset.nav==='tasks'){
      event.preventDefault();
      query='';
      openHistory('workflow');
      window.scrollTo({top:0,behavior:'instant'});
      return;
    }
    if(target.dataset.historyKind){openHistory(target.dataset.historyKind,target.dataset.historyTarget);return;}
    if(target.dataset.historyScope){
      if(target.dataset.historyScope!==historySelection.kind||historyBranch){
        openHistory(target.dataset.historyScope);
        $('.history-list [aria-pressed="true"]')?.focus();
      }
      return;
    }
    if(target.dataset.historyBasis){
      const basis=target.dataset.historyBasis;
      if(target.getAttribute('aria-pressed')!=='true'&&historyBases[historySelection.kind].includes(basis)){
        const panel=target.closest('.history-map').id;
        historySelection.basis=basis;
        render();
        $('[data-history-basis="'+basis+'"]',document.getElementById(panel))?.focus({preventScroll:true});
      }
      return;
    }
    if(target.hasAttribute('data-history-config')){
      historySelection.showConfig=!historySelection.showConfig;
      render();
      $('[data-history-config]').focus();
      if(historySelection.showConfig)$('#history-config-map').scrollIntoView({block:'nearest'});
      return;
    }
    if (target.dataset.flow) { pendingHandoff=undefined; selectedFlow = target.dataset.flow; if (currentView() === 'overview') location.hash = 'workflows'; else render(); }
    if (target.dataset.domain) { domain = target.dataset.domain; knowledgeScopeId=data.workflows.find(w=>w.domain===domain)?.id||'all'; render(); }
    if (target.dataset.doc) {
      if(target.dataset.search)void api('/api/local-search/opened',{method:'POST',body:JSON.stringify({searchId:target.dataset.search,kind:target.dataset.kind,id:target.dataset.doc})}).catch(()=>{});
      await openDocument(target.dataset.doc, target.dataset.kind);
    }
    if (target.dataset.prepare) prepare(target.dataset.prepare);
    if(target.dataset.task){
      selectedTask=target.dataset.task;
      historyRevision=null;
      const listScroll=$('.history-list-rows')?.scrollTop??0;
      render();
      const list=$('.history-list-rows');
      if(list)list.scrollTop=listScroll;
      $('[data-task][aria-pressed="true"]')?.focus({preventScroll:true});
      if(matchMedia('(max-width: 980px)').matches)$('#history-record-map').scrollIntoView({block:'start'});
      return;
    }
    if (target.dataset.revision) { historyRevision=Number(target.dataset.revision); render(); }
    if (target.dataset.prompt) { const { prompt } = await api(`/api/prompt?id=${target.dataset.prompt}`); showModal('에이전트 요청문', `<p class="modal-description">사용 중인 에이전트에 전달할 요청문입니다. 이 화면에서는 실행하지 않습니다.</p><pre class="document-body">${escape(prompt)}</pre><button id="copy-prompt" class="button primary">요청문 복사</button>`); $('#copy-prompt').onclick = () => copyText(prompt); }
  } catch (error) { toast(error.message); }
});
document.addEventListener('input', event => {
  if(event.target.id==='registration-search'){renderRegistrationCatalog();return;}
  if(event.target.hasAttribute('data-stage-name')){syncRegistrationTargets();return;}
  if (event.target.id === 'search') {
    // Korean is typed as a composition: the list follows when the syllable is done (compositionend), so the box is
    // not taken out from under the IME halfway through a letter.
    if (event.isComposing) return;
    query = event.target.value; renderKeepingSearch();
  }
});
document.addEventListener('compositionstart', event => { if (event.target.id === 'search') searchComposing = true; });
// A box that leaves mid-syllable (another page, a click elsewhere) gets no compositionend.
document.addEventListener('focusout', event => { if (event.target.id === 'search') searchComposing = false; });
document.addEventListener('compositionend', event => {
  if (event.target.id !== 'search') return;
  searchComposing = false;
  query = event.target.value; renderKeepingSearch();
});
document.addEventListener('submit', async event => {
  const form=event.target;event.preventDefault();
  const button=form.querySelector('button[type="submit"]');
  if(form.id==='prepare-form'&&button?.disabled)return;
  if(button)button.disabled=true;
  try {
    const input = Object.fromEntries(new FormData(form));
    if(form.id==='workflow-register-form'){
      $('#registration-error').textContent='';
      const stages=[...form.querySelectorAll('.registration-stage')].map(stage=>({name:$('[data-stage-name]',stage).value,tasks:[...stage.querySelectorAll('.registration-item')].map(item=>item.dataset.itemKind==='workflow'?{workflowId:item.dataset.itemId}:{pieceId:item.dataset.itemId})}));
      const result=await api('/api/workflows',{method:'POST',body:JSON.stringify({revision:Number(form.dataset.revision),name:input.name,description:input.description,domain:input.domain,stages})});selectedFlow=result.workflow.id;modal.close();await reload();toast('업무를 등록했습니다.');
    }else if(form.id==='pipeline-form'){
      const pipelines=[...form.querySelectorAll('.pipeline-row')].map(row=>({id:row.dataset.pipelineId,workflowId:row.querySelector('[data-pipeline-child]').value,afterStageId:row.querySelector('[data-pipeline-position]').value}));
      await api('/api/workflows/'+input.parent,{method:'PATCH',body:JSON.stringify({revision:Number(form.dataset.revision),pipelines})});selectedFlow=input.parent;modal.close();await reload();toast('업무 파이프라인을 저장했습니다.');
    }else if (form.id === 'prepare-form') {
      const handoffRequestId=form.dataset.handoffRequest||undefined;
      const handoffAssignmentId=form.dataset.handoffAssignment||undefined;
      const {task}=await api('/api/tasks',{method:'POST',body:JSON.stringify({...input,workflowId:form.dataset.workflow,handoffRequestId,handoffAssignmentId})});
      pendingHandoff=undefined;
      historySelection={kind:'workflow',targetId:'',sourceId:'',showConfig:false};
      historyBranch=undefined;
      selectedTask = task.id;
      historyRevision = null;
      modal.close(); await reload(); location.hash = 'tasks'; toast('업무 준비를 저장했습니다.');
    } else if (form.classList.contains('stage-form')) {
      const task = data.tasks.find(t => t.id === form.dataset.taskId);
      await api(`/api/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify({ ...input, revision: task.revision, stageId: form.dataset.stage }) });
      if (selectedTask === task.id && historyRevision === task.revision) historyRevision = null;
      await reload(); toast('단계와 근거를 저장했습니다.');
    } else if (form.id === 'viking-search') {
      const result=$('#viking-results');
      result.textContent='검색 중…';
      try{
        const {results,searchId}=await api('/api/local-search/search',{method:'POST',body:JSON.stringify(input)});
        result.innerHTML=results.length?`<ul>${results.map(item=>`<li><button type="button" class="text-link" data-doc="${escape(item.id)}" data-kind="${escape(item.kind)}" data-search="${escape(searchId||'')}">${escape(item.title)} ↗</button><p>${escape(item.abstract)}</p>${item.related?.length?`<p class="related-docs">관련: ${item.related.map(other=>`<button type="button" class="text-link" data-doc="${escape(other.id)}" data-kind="${escape(other.kind)}">${escape(other.title)}</button>`).join(' · ')}</p>`:''}</li>`).join('')}</ul>`:'검색 결과가 없습니다. 색인 상태와 검색어를 확인하세요.';
      }catch(error){result.textContent=error.message;}
    }
  } catch (error) { const inline=form.querySelector('[role="alert"]');if(inline)inline.textContent=error.message;toast(error.message); }
  finally { if (button) button.disabled = false; }
});
document.addEventListener('change',event=>{
  const {id,value}=event.target;
  if(id==='pipeline-parent')editPipelines(value);
  if(id==='history-target'||id==='history-source'||id==='history-map-revision'){
    if(id==='history-map-revision'){
      const task=data.tasks.find(item=>item.id===selectedTask);
      historyRevision=Number(value)===task?.revision?null:Number(value);
    }else if(id==='history-source'){
      historySelection.sourceId=value;
    }else{
      historySelection.targetId=value;
      historySelection.sourceId='';
      historyBranch=undefined;
      if(!value)historySelection.showConfig=false;
    }
    render();
    document.getElementById(id)?.focus();
  }
});
$('#close-modal').onclick = () => modal.close();
$('.skip').onclick = event => { event.preventDefault(); main.focus(); main.scrollIntoView(); };
modal.addEventListener('click', event => { if (event.target === modal) { const r = modal.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) modal.close(); } });
$('#refresh').onclick = () => reload().then(() => toast('최신 로컬 데이터를 불러왔습니다.')).catch(e => toast(e.message));
window.addEventListener('hashchange', () => { query = ''; domain = 'all'; knowledgeScopeId='all'; if(currentView()!=='workflows')pendingHandoff=undefined; render(); if(currentView()==='tasks')void refreshCommandHistory();else clearTimeout(commandHistoryTimer); window.scrollTo({ top: 0, behavior: 'instant' }); });
setInterval(refreshViking,3000);
document.addEventListener('keydown', event => { if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && !modal.open && $('#search')) { event.preventDefault(); $('#search').focus(); } });
// The first start is covered by the loading icon until the first screen is drawn with its data.
loading?.hold(reload().catch(error=>{connectionError=error.message;render();}));

