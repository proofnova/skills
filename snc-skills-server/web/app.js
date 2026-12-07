import { createGraph3D, createWorkflowMap, initials, workflowFocus, subgraph, knowledgeScope, taskSnapshotGraph } from '/graph3d.js';
import {createOrganizationUI} from '/organization.js';
import {createConsoleView} from '/console-view.mjs';
const $ = (s, root = document) => root.querySelector(s);
const main = $('#main'), modal = $('#modal');
let data, query = '', domain = 'all', selectedFlow = 'all', selectedTask = null;
let graphView = null, knowledgeScopeId = 'all', historyRevision = null;
let knowledgeSource='wiki';
let registrationKind='skill',registrationPreviewToken=0;
const graphKinds = {file:'파일',symbol:'심볼',function:'함수',class:'클래스',module:'모듈',resource:'리소스',entity:'개체',domain:'업무 영역',knowledge:'지식',skill:'스킬',workflow:'업무',stage:'업무 단계',concept:'개념',source:'출처',task:'업무 기록',event:'변경 이력','task-stage':'저장한 단계'};
const viewNames = Object.fromEntries(Array.from(document.querySelectorAll('.sidebar [data-nav]'),
  link => [link.dataset.nav, link.querySelector('.nav-label').textContent.trim()]));
const organizationUI=createOrganizationUI({getData:()=>data,api,refresh:reload,redraw:render,showModal,toast,
  openWorkflow(id,request,assignment){
    selectWorkflow(id);
    if(currentView()==='workflows')render();else location.hash='workflows';
    if(request&&assignment)prepare(id,{request,assignment});
  },
  openTask(id){
    selectedTask=id; historyRevision=null; domain='all'; query='';
    if(currentView()==='tasks')render();else location.hash='tasks';
  },
});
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
async function reload() { data = await api('/api/snapshot'); $('#nav-count').textContent = data.skills.length; render(); }
function showModal(title, content) { $('#modal-title').textContent = title; $('#modal-content').innerHTML = content; if(!modal.open)modal.showModal(); }
function filters(extra = '') {
  return `<div class="filters"><div class="filter-tabs" aria-label="업무 영역 필터"><button data-domain="all" class="${domain === 'all' ? 'selected' : ''}" aria-pressed="${domain === 'all'}">전체</button>${data.domains.map(d => `<button data-domain="${d.id}" class="${domain === d.id ? 'selected' : ''}" aria-pressed="${domain === d.id}">${escape(d.name)}</button>`).join('')}${extra}</div><label class="search"><span aria-hidden="true">⌕</span><input id="search" type="search" placeholder="검색어를 입력하세요" aria-label="목록 검색" value="${escape(query)}"><kbd>/</kbd></label></div>`;
}
function pageHeading(title, description, action = '') { return `<div class="page-heading"><div><h1>${title}</h1><p>${description}</p></div>${action}</div>`; }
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
function cachePolicyPanel(){
  const c=data.cache||{};
  return `<section class="settings-card cache-policy"><span class="eyebrow">SNC CACHE LIFECYCLE</span><h2>캐시 정책</h2><div class="cache-policy-grid"><div><b>3일</b><span>응답 캐시 · 적중해도 만료 연장 없음</span></div><div><b>7일</b><span>Wiki 갱신·출처 재검토 주기</span></div><div><b>7일 미사용</b><span>Graphify·Graft 파생 캐시 정리</span></div></div><p>namespace·모델·프롬프트·도구·검색 원본·권한·정책·출력 스키마 버전이 일치하는 응답만 재사용합니다. 원본 지식·지도 revision·업무 이력은 유지합니다.</p><p>로컬 exact 캐시 ${c.backend==='LOCAL_EXACT_READY'?'준비됨':'상태 미확인'} · 응답 ${c.entries||0}개 · 지도 캐시 ${c.derivedCaches||0}개 · Wiki 출처 검토 대기 ${c.wikiReviewDue?.length||0}개</p><small>모델 자동 연결 미설정 · 의미 유사도 캐시는 평가 전 비활성입니다. 현재 근거는 실제 호출·조회 결과로 확인합니다.</small></section>`;
}
function flowCard(flow, index) {
  const d = domainInfo(flow.domain);
  return `<button class="flow-card" data-flow="${flow.id}" style="--accent:${d.color}"><div class="flow-card-top">${glyph(d)}<span class="card-no">0${index + 1} <span>↗</span></span></div><span class="flow-en">${escape(flow.subtitle)}</span><h3>${escape(flow.name)}</h3><p>${escape(flow.description)}</p><div class="flow-card-bottom"><span>${flow.stages.length} STEPS</span><span>${new Set(flow.stages.flatMap(s=>s.skills)).size}개 조각 연결 <i>→</i></span></div></button>`;
}
function workflowDetail(flow, compact = false) {
  const d = domainInfo(flow.domain);
  const definition=flow;
  flow={...flow,stages:flow.resolvedStages||flow.stages};
  const commonInfo=definition.required?`<details class="common-contract"><summary>공통 구조와 반복 이벤트 보기</summary><p>시작 전 4단계 → 전문 업무 → 검토·보완·종료 3단계. 동일한 공통 소유자를 공유합니다.</p>${definition.stages.map(s=>`<div><b>${escape(s.name)}</b><ul>${s.tasks.map(t=>`<li>${escape(t.label)}${t.supportSkills?.length?`<small>연결 조각: ${t.supportSkills.map(id=>escape(data.skills.find(s=>s.id===id)?.name||id)).join(' · ')}</small>`:''}</li>`).join('')}</ul></div>`).join('')}<p>Desktop Agent는 상황별 화면 입력에 포함되며 독립 업무로 등록하지 않습니다.</p>${Object.entries(definition.events).map(([event,ids])=>`<p><b>${escape(event)}</b><small>${ids.map(id=>escape(data.skills.find(s=>s.id===id)?.name||id)).join(' · ')}</small></p>`).join('')}<small>이 구성은 실행 계약입니다. 실제 연결·실행 근거가 없으면 실행 성공으로 기록하지 않습니다.</small></details>`:`<div class="common-notice">◈ 필수 공통 업무 포함 · Desktop Agent 공통 지원</div><button class="button secondary" data-pipeline-editor="${flow.id}">업무 파이프라인 구성</button>`;
  return `<div class="flow-detail ${compact ? 'compact' : ''}"><div class="detail-top">${glyph(d)}<div><span class="eyebrow">${flow.required?'REQUIRED COMMON WORKFLOW':'WORKFLOW PREVIEW'}</span><h3>${escape(flow.name)}</h3></div><span class="outline-badge">${flow.stages.length} 단계</span></div><p class="detail-description">${escape(flow.description)}</p>${commonInfo}<div class="step-list">${flow.stages.map((s, i) => `<div class="step-row ${s.phase==='common'?'common-phase':''}"><span class="step-no">${String(i + 1).padStart(2, '0')}</span><div><b>${escape(s.name)}</b><button class="text-link" data-doc="${s.skills[0]}" data-kind="skill">${escape(s.skills[0])} ↗</button>${s.skills.length>1?`<div class="stage-skills">${s.skills.slice(1).map(id=>`<button class="text-link" data-doc="${escape(id)}" data-kind="skill">${escape(data.skills.find(p=>p.id===id)?.name||id)} ↗</button>`).join('')}</div>`:''}${stageContract(s)}</div><span class="step-point"></span></div>`).join('')}</div><div class="detail-bottom"><span>공통 준비 → 전문 업무 → 검증·종료</span><button class="button primary" data-prepare="${flow.id}">업무 준비 <span>↗</span></button></div></div>`;
}
function overview() {
  const active = data.tasks.filter(t => progress(t) < 100), flow = data.workflows.find(f => f.id === selectedFlow) || data.workflows[0];
  return `<section class="hero"><div class="hero-content"><h1>${viewNames.overview}</h1><p>프로젝트와 업무를 관리하고, 필요한 스킬과 지식을 찾아 작업을 시작하세요.</p><div class="hero-actions"><a class="button primary" href="#console">명령 프롬프트 열기 <span aria-hidden="true">↗</span></a><a class="button secondary" href="#workflows">업무 보기</a></div></div></section>
  <section class="stats" aria-label="Workspace 현황">${[[data.workflows.length,viewNames.workflows,"⤢","workflows"],[data.skills.length,viewNames.skills,"◇","skills"],[data.knowledge.documents.length,"지식 문서","◉","knowledge"],[active.length,"열린 업무","☷","tasks"]].map(([n,title,icon,route]) => `<a class="stat" href="#${route}"><div><strong>${n}</strong><span class="stat-label">${title}</span></div><span class="stat-icon" aria-hidden="true">${icon}</span></a>`).join("")}</section>
  <div class="section-heading"><h2>${viewNames.workflows}</h2><a class="text-link" href="#workflows">모든 업무 보기 ↗</a></div>
  <div class="workbench-grid"><section class="workflow-grid" aria-label="SNC 업무">${data.workflows.map(flowCard).join('')}</section><aside class="preview-panel">${workflowDetail(flow, true)}</aside></div>
  <section class="knowledge-strip"><div class="knowledge-strip-art" aria-hidden="true"><span></span><span></span><span></span><i>◉</i></div><div><span class="eyebrow">YOUR KNOWLEDGE, EVERYWHERE</span><h2>쌓인 지식이 다음 업무의 시작이 되도록.</h2><p>ai-data-bank의 지식을 찾고, 나만의 OpenViking에 연결하세요.</p></div><a class="button secondary" href="#knowledge">지식 탐색 <span>↗</span></a></section>`;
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
  return pageHeading(viewNames.workflows, '업무 객체를 선택해 경로를 강조하고, 스킬에 마우스를 올려 설명을 확인하세요.','<div class="workflow-page-actions"><button class="button primary" data-register-workflow>+ 업무 등록</button><button class="button secondary" data-pipeline-editor="snc-development">업무 파이프라인 등록 ↗</button></div>') + graphShell('workflows') + '<div class="common-notice">◈ 필수 공통 업무는 하나의 업무 객체로 표시합니다. Desktop Agent와 공통 필수 스킬은 그 안에 포함됩니다.</div>' + filters() + `<div class="flows-layout"><section class="workflow-grid">${shown.length ? shown.map(flowCard).join('') : empty('검색 결과가 없습니다', '다른 검색어나 영역을 선택하세요.')}</section>${flow ? `<aside class="preview-panel">${workflowDetail(flow)}</aside>` : ''}</div><p class="subtle-note">업무 객체만 선택합니다. 중간 스킬은 호버로 설명을 보고 클릭으로 고정·재클릭으로 해제합니다.</p>`;
}
function skillsView() {
  const shown = data.skills.filter(s => (domain === 'all' || s.domain === domain) && match(s.id, s.name, s.description, s.inputs));
  return pageHeading(viewNames.skills, '각자의 역할은 작고 명확하게. 필요한 역량을 골라 연결하세요.', `<span class="large-count">${data.skills.length}<small>SKILLS</small></span>`) + filters(`<button data-domain="knowledge" class="${domain === 'knowledge' ? 'selected' : ''}" aria-pressed="${domain === 'knowledge'}">공통 지식</button>`) + `<div class="result-caption">${shown.length}개의 스킬</div><div class="skill-grid">${shown.length ? shown.map(s => { const d = domainInfo(s.domain); return `<button class="skill-card" data-doc="${s.id}" data-kind="skill"><div class="skill-top">${glyph(d, true)}<span class="tag" style="--accent:${d.color}">${escape(d.name)}</span><span class="card-arrow">↗</span></div><h3>${escape(s.name)}</h3><p>${escape(s.description)}</p><code>${escape(s.id)}</code><div class="skill-output"><span>OUTPUT</span>${escape(s.output)}</div></button>`; }).join('') : empty('검색 결과가 없습니다', '스킬 이름이나 업무 키워드로 검색하세요.')}</div>`;
}
function graphShell(mode){
  return `<section class="graph-explorer ${mode==='knowledge'?'knowledge-map':''}" data-graph-mode="${mode}" aria-label="${mode==='workflows'?'전체 업무 지도':mode==='task'?'이력 업무 그래프':'지식 지도'}"><div class="graph-toolbar"><div><span class="eyebrow">SNC ${mode==='workflows'?'WORKFLOW ATLAS':mode==='task'?'SAVED WORKFLOW':'KNOWLEDGE UNIVERSE'}</span><h2>${mode==='workflows'?'전체 업무 지도':mode==='task'?'당시 구성과 단계 상태':'지식 지도'}</h2></div>${mode==='task'?'':`<label>${mode==='workflows'?'강조할 업무':'업무별 지식'}<select id="map-scope"><option value="all">전체 업무</option>${data.workflows.map(w=>`<option value="${w.id}" ${(mode==='workflows'?selectedFlow:knowledgeScopeId)===w.id?'selected':''}>${escape(w.name)}</option>`).join('')}</select></label>`}<span id="graph-counts" class="outline-badge"></span></div><div class="graph-body"><div class="graph-stage"><div class="graph-canvas"></div><span class="graph-space-label">SNC · CONNECTED INTELLIGENCE</span><div class="graph-controls"><button type="button" data-map-control="in" aria-label="지도 확대">+</button><button type="button" data-map-control="out" aria-label="지도 축소">−</button><button type="button" data-map-control="reset">시점 초기화</button><button type="button" data-map-control="rotate" aria-pressed="false">자동 회전</button></div><div class="graph-tooltip" role="tooltip" hidden></div><div class="graph-help">드래그 회전 · 휠 확대 · 우클릭 이동 · 객체 클릭</div></div><aside class="graph-inspector"><label>객체 찾기<select id="map-object" aria-label="지도 객체 선택"><option value="">객체를 선택하세요</option></select></label><div id="map-inspector"><span class="inspector-initial">SN</span><h3>연결을 따라 탐색하세요</h3><p>객체에 마우스를 올리면 이름을, 선택하면 관계와 출처를 확인합니다.</p></div></aside></div><div class="graph-legend"><span><i style="background:#8cbcff"></i>업무·스킬</span><span><i style="background:#66dfc1"></i>지식·개념</span><span><i style="background:#f2c078"></i>상태·증적</span><span id="graph-focus-note" role="status"></span></div></section>`;
}
function mountGraph(){
  const root=$('[data-graph-mode]');if(!root)return;
  const mode=root.dataset.graphMode;let graph=data.graph||{nodes:[],edges:[]},focus=[];
  if(mode==='workflows'){graph=subgraph(graph,['workflow','stage','skill']);focus=workflowFocus(graph,selectedFlow);}
  else if(mode==='knowledge'){graph=knowledgeScope(data.knowledgeMaps?.sources[knowledgeSource]?.graph||{nodes:[],edges:[]},domain);if(knowledgeScopeId!=='all'){const ids=new Set(graph.nodes.filter(n=>n.workflowIds?.includes(knowledgeScopeId)).map(n=>n.id));if(ids.size){for(const e of graph.edges)if(ids.has(e.source))ids.add(e.target);graph={nodes:graph.nodes.filter(n=>ids.has(n.id)),edges:graph.edges.filter(e=>ids.has(e.source)&&ids.has(e.target))};}}}
  else{const task=data.tasks.find(t=>t.id===selectedTask);const viewed=(data.events||[]).find(e=>e.taskId===task?.id&&e.revision===historyRevision)?.after||task;graph=taskSnapshotGraph(viewed);}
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
  graphView=(flat?createWorkflowMap:createGraph3D)(canvas,{graph,mode,focusIds:focus,onSelect(node){if(mode==='workflows'&&!node){selectedFlow='all';render();return;}if(mode==='workflows'&&node?.kind==='workflow'&&node.refId!==selectedFlow){selectWorkflow(node.refId);render();return;}inspect(node);},onHover(node,event){tooltip.hidden=!node;if(node){tooltip.textContent=`${initials(node)} · ${node.label} · ${graphKinds[node.kind]||node.kind}`;const r=$('.graph-stage',root).getBoundingClientRect();tooltip.style.left=Math.max(8,Math.min(event.clientX-r.left+12,r.width-225))+'px';tooltip.style.top=Math.max(10,event.clientY-r.top-40)+'px';}}});
  root.dataset.renderer=flat?'flow-2d':graphView.available?'webgl-3d':'unavailable';
  if(flat){$('#graph-counts',root).textContent=mode==='workflows'?`${graph.nodes.filter(n=>n.kind==='workflow').length} 업무 · 공통 묶음 1개`:`${graph.nodes.filter(n=>n.kind==='task-stage').length} 단계 · ${graph.nodes.filter(n=>n.kind==='skill').length} 스킬`;$('[data-map-control="rotate"]',root).remove();$('.graph-space-label',root).textContent='SNC · WORKFLOW COMPOSITION';$('.graph-help',root).textContent='업무 클릭 → 경로 선택 · 스킬 호버 → 설명 · 클릭 → 고정 / 재클릭 → 닫기';if(mode==='workflows'&&selectedFlow==='all')note.textContent='선택한 업무 없음 · 업무 객체를 눌러 경로를 선택하세요';}
  if(!graphView.available)canvas.innerHTML='<p class="graph-unavailable">이 환경에서 WebGL 3D 화면을 열 수 없습니다. 옆의 객체 목록으로 같은 관계와 원문을 조회할 수 있습니다.</p>';
  selector.onchange=()=>{if(graphView.available)graphView.select(selector.value);else inspect(graph.nodes.find(n=>n.id===selector.value));};
  root.addEventListener('click',event=>{const b=event.target.closest('button');if(!b)return;if(b.dataset.mapNode){if(graphView.available)graphView.select(b.dataset.mapNode);else inspect(graph.nodes.find(n=>n.id===b.dataset.mapNode));}const action=b.dataset.mapControl;if(action==='in')graphView.zoom(.8);if(action==='out')graphView.zoom(1.25);if(action==='reset')graphView.reset();if(action==='rotate')b.setAttribute('aria-pressed',String(graphView.rotate()));});
  const scope=$('#map-scope',root);if(scope)scope.onchange=()=>{if(mode==='workflows')selectWorkflow(scope.value);else{knowledgeScopeId=scope.value;domain=data.workflows.find(w=>w.id===scope.value)?.domain||'all';}render();};
  if(mode==='workflows'&&selectedFlow!=='all')inspect(graph.nodes.find(n=>n.id==='workflow:'+selectedFlow));
}
function knowledgeMap() {
  const source=data.knowledgeMaps?.sources[knowledgeSource],labels=data.canAnalyze?{wiki:'Wiki',graphify:'리소스 지도',graft:'파일 지도'}:{wiki:'Wiki'};
  const engine = {graft:'Graft',graphify:'Graphify'}[knowledgeSource];
  return `<section class="knowledge-maps-region"><div class="map-source-tabs" role="tablist" aria-label="지식 지도 저장소">${Object.entries(labels).map(([id,label])=>`<button role="tab" data-knowledge-source="${id}" aria-selected="${knowledgeSource===id}">${label}<small>${id==='wiki'?'기술 지식':id==='graft'?'Graft · 파일·심볼·의존 관계':'Graphify · API·패키지·설정·자원'}</small></button>`).join('')}</div><div class="map-source-info"><div><b>${labels[knowledgeSource]}${engine?` (${engine})`:""} · ${({READY:'조회 가능',UNAVAILABLE:'지도 확인 필요'})[source?.status]||'지도 미등록'}</b><p>${knowledgeSource==='wiki'?`공통 필수 스킬 snc-knowledge-wiki · 명시적으로 등록한 기술 지식 ${source?.pages||0}개`:source?.project?`${escape(source.project)} · r${source.revision} · ${source.engine?.name==='snc-static-analysis'?'SNC 읽기 전용 정적 분석':'외부 지도 가져오기'}`:escape(source?.message||'아직 등록한 지도가 없습니다.')}</p></div>${data.canAnalyze?'<button class="button secondary" data-open-analysis>시스템 분석</button>':''}${knowledgeSource!=='wiki'?'<button class="button secondary" data-choose-map>JSON 가져오기</button><input type="file" id="map-import" accept="application/json,.json" hidden aria-label="지도 JSON 파일">':''}</div>`+graphShell('knowledge')+'</section>';
}
function analysisPanel(){
  if(!data.canAnalyze)return '<p class="form-note">시스템 분석을 사용하려면 앱의 SNC 메뉴에서 관리자 라이선스를 여세요.</p>';
  return `<section class="analysis-guide"><h3>작업 전 시스템 분석 안내</h3><p>작업을 시작하기 전에 대상 시스템을 분석하세요. 파일·심볼·의존 관계는 <b>Graft</b>, API·패키지·설정·자원은 <b>Graphify</b>에 자동 분리하여 저장합니다. Wiki 기술 지식은 별도로 조회합니다.</p><p class="form-note">SNC 정적 분석기가 파일을 읽어 추출합니다. 대상 코드를 실행하지 않으며, Graft·Graphify 외부 엔진을 실행한 것으로 표시하지 않습니다. 분석 시점 이후 변경된 파일은 다시 분석하세요.</p><label>분석할 프로젝트 폴더<input id="analysis-root" value="${escape(data.paths.skills)}"></label><label>프로젝트 이름<input id="analysis-project" value="SNC"></label><button type="button" class="button secondary" data-run-analysis>시스템 분석 실행</button><p id="analysis-result" role="status">분석 미실행 · 읽기 전용으로 분석 후 두 지도에 함께 저장합니다.</p><input type="hidden" name="analysisId" value=""></section>`;
}
async function runAnalysis(button){
  const panel=button.closest('.analysis-guide'),result=$('#analysis-result',panel);button.disabled=true;result.textContent='파일과 리소스를 분석하고 있습니다…';
  try{const value=await api('/api/analysis',{method:'POST',body:JSON.stringify({root:$('#analysis-root',panel).value,project:$('#analysis-project',panel).value,expectedRevisions:Object.fromEntries(['graft','graphify'].map(s=>[s,data.knowledgeMaps?.sources[s]?.revision||0]))})});
    $('[name="analysisId"]',panel).value=value.analysis.id;result.textContent=`저장 완료 · 파일 ${value.analysis.summary.files} · 심볼 ${value.analysis.summary.symbols} · 리소스 ${value.analysis.summary.resources} · ${value.status==='PARTIAL'?'일부 추출 제한 있음':'분석 완료'}`;data=await api('/api/snapshot');
  }catch(error){result.textContent=error.message;}finally{button.disabled=false;}
}

function bankStatus(){
  const value=data.sync||{},stale=value.checkedAt&&Date.now()-new Date(value.checkedAt).getTime()>90000;
  const label=stale?'마지막 확인이 오래되었습니다':({READY:'로컬 OpenViking 동기화 확인',SYNCING:'전체 자료를 OpenViking에 저장 중',ERROR:'OpenViking 연결 확인 필요',NOT_CONFIGURED:'로컬 OpenViking 준비 중'}[value.status]||'연결 상태 확인 중');
  return `<div class="bank-state ${value.status==='READY'&&!stale?'ready':''}"><span class="status-dot"></span><div><b>${label}</b><p>ai-data-bank · 지식 ${data.knowledge.documents.length} · 스킬 ${data.skills.length} · 업무 ${data.workflows.length} · 기록 ${data.tasks.length} · 변경 이력 ${(data.events||[]).length}${value.counts?` · 전체 저장 자료 ${value.counts.allRecords}`:''}</p>${value.message?`<small>${escape(value.message)}</small>`:''}</div>${value.checkedAt?`<time>${new Date(value.checkedAt).toLocaleTimeString('ko-KR')} 확인</time>`:''}</div>`;
}
function knowledgeView() {
  const shown = data.knowledge.documents.filter(d => (domain === 'all' || d.domain === domain) && match(d.title, d.summary, d.domain));
  return pageHeading(viewNames.knowledge, '스킬·업무·지식·이력을 하나의 기억으로 연결합니다.', '<a href="#settings" class="button secondary">OpenViking 연결 ↗</a>') + `<div data-bank-status>${bankStatus()}</div>` + knowledgeMap() + filters(`<button data-domain="openviking" class="${domain === 'openviking' ? 'selected' : ''}" aria-pressed="${domain === 'openviking'}">OpenViking</button><button data-domain="snc" class="${domain === 'snc' ? 'selected' : ''}" aria-pressed="${domain === 'snc'}">SNC</button>`) + `<div class="result-caption">로컬 문서 검색 <span>·</span> ${shown.length}개 문서 <span>·</span> 원문 해시 확인</div><div class="knowledge-list">${data.knowledge.status !== 'available' ? empty('지식 뱅크를 찾을 수 없습니다', escape(data.knowledge.message)) : shown.length ? shown.map(doc => { const d = domainInfo(doc.domain); return `<button class="knowledge-row" data-doc="${doc.id}" data-kind="knowledge">${glyph(d, true)}<div><span class="doc-domain">${escape(d.english)}</span><h3>${escape(doc.title)}</h3><p>${escape(doc.summary)}</p><code>${escape(doc.path)}</code></div><span class="doc-date">${escape(doc.updated)}<small>PUBLIC · MARKDOWN</small></span><span>↗</span></button>`; }).join('') : empty('검색 결과가 없습니다', '다른 영역이나 검색어를 선택하세요.')}</div><div class="info-bar"><span>◉</span><p>원본과 업무 이력은 ai-data-bank에 함께 보관합니다. 연결한 로컬 OpenViking에는 전체 자료를 동기화하며, Git 공개 범위는 별도로 관리합니다.</p></div>`;
}
function tasksView() {
  const shown = data.tasks.filter(t => (domain === 'all' || t.domain === domain) && match(t.title, t.objective));
  const task = data.tasks.find(t => t.id === selectedTask);
  return pageHeading(viewNames.tasks, '업무를 준비하고, 실제로 수행한 결과와 근거를 단계별로 남기세요.', '<a href="#workflows" class="button primary">+ 새 업무 준비</a>') + filters() + (data.tasks.length ? `<div class="task-layout"><section class="task-list">${shown.length ? shown.map(t => `<button class="task-card ${selectedTask === t.id ? 'selected-task' : ''}" data-task="${t.id}"><div><span class="tag">${escape(domainInfo(t.domain).name)}</span><span class="task-percent">${progress(t)}%</span></div><h3>${escape(t.title)}</h3><p>${escape(t.objective)}</p><progress value="${progress(t)}" max="100" aria-label="업무 진행률">${progress(t)}%</progress><small>${new Date(t.updatedAt).toLocaleDateString('ko-KR')} 업데이트 · ${t.stages.filter(s => s.status === 'done').length}/${t.stages.length} 단계 완료</small></button>`).join('') : empty('검색 결과가 없습니다', '다른 검색어로 찾아보세요.')}</section><section class="task-detail">${task ? taskDetail(task) : empty('업무를 선택하세요', '목표와 단계별 근거를 확인할 수 있습니다.')}</section></div>` : empty('첫 업무를 준비해 보세요', '영역별 업무 화면에서 목표와 완료 조건을 작성하면 여기에 기록됩니다.', '<a class="button primary" href="#workflows">${viewNames.workflows} 열기 ↗</a>'));
}
function taskHandoff(handoff){
  if(!handoff?.assignment)return '';
  const {assignment,request,project,employee}=handoff;
  const route=[project?.name,employee?.name,assignment.stageName].filter(Boolean).join(' → ');
  return `<div class="info-bar"><div><b>업무 인계${route?' · '+escape(route):''}</b>
    ${request?`<p>${escape(request)}</p>`:''}
    ${assignment.expectedOutput?`<small>인계 산출물 · ${escape(assignment.expectedOutput)}</small>`:''}</div></div>`;
}
function taskDetail(task) {
  const events=(data.events||[]).filter(e=>e.taskId===task.id).sort((a,b)=>b.revision-a.revision);
  const viewed=events.find(e=>e.revision===historyRevision)?.after||task;
  const historical=viewed.revision!==task.revision;
  return `<div class="detail-top">${glyph(domainInfo(task.domain))}<div><span class="eyebrow">WORK RECORD · REVISION ${viewed.revision}</span><h2>${escape(task.title)}</h2></div></div>${taskHandoff(viewed.handoff)}<dl class="task-info"><dt>목표</dt><dd>${escape(task.objective)}</dd><dt>대상·범위</dt><dd>${escape(task.scope)}</dd><dt>완료 조건</dt><dd>${escape(task.acceptance)}</dd><dt>작업 전 분석</dt><dd>${viewed.analysis?.id?`${escape(viewed.analysis.project)} · ${escape(viewed.analysis.status)} · ${escape(viewed.analysis.at)}<small>Graft r${viewed.analysis.mapVersions?.graft?.revision||'—'} · Graphify r${viewed.analysis.mapVersions?.graphify?.revision||'—'}</small>`:'저장된 분석 기록 없음 · 작업 시작 전 시스템 분석을 실행하세요.'}</dd></dl><button class="button secondary" data-prompt="${task.id}">에이전트 요청문 보기 ↗</button><div class="history-heading"><h3>저장한 업무 그래프</h3><span class="outline-badge">${historical?'과거 기록 · 읽기 전용':'최신 기록'} · r${viewed.revision}</span></div>${viewed.snapshotOrigin==='legacy-stage-state'?'<p class="subtle-note">이전 기록은 스킬 연결이 보존되지 않아 저장된 단계 상태만 표시합니다.</p>':''}${graphShell('task')}<div class="history-heading"><h3>변경 이력</h3><span>${events.length}개 실제 이벤트</span></div><div class="history-timeline">${events.map(e=>`<button class="history-event ${viewed.revision===e.revision?'active':''}" data-revision="${e.revision}"><b>r${e.revision}</b><span>${e.type==='task.created'?'업무 준비':'단계 변경'}<small>${new Date(e.at).toLocaleString('ko-KR')}</small></span><span>${e.after.stages.filter(s=>s.status==='done').length}/${e.after.stages.length} 완료</span></button>`).join('')||'<p class="subtle-note">보존된 변경 이벤트가 없습니다.</p>'}</div>${historical?'<p class="info-bar">선택한 시점의 단계·스킬·원문 해시를 보고 있습니다. 최신 기록을 선택하면 편집할 수 있습니다.</p>':''}<div class="task-stages">${viewed.stages.map((s, i) => `<form class="stage-form" data-stage="${s.id}" data-task-id="${task.id}"><div class="stage-heading"><span class="step-no">${String(i + 1).padStart(2, '0')}</span><b>${escape(s.name)}</b><span class="status-pill ${s.status}">${statusName(s.status)}</span></div>${stageContract(s)}${renderGateFields(s,historical)}<label>결과·검증 근거<textarea name="evidence" rows="2" maxlength="8000" ${historical?'readonly':''} placeholder="결과 파일, 실행 명령과 결과, 확인한 내용을 기록하세요.">${escape(s.evidence)}</textarea></label>${historical?'':`<div class="stage-controls"><label><span class="sr-only">단계 상태</span><select name="status">${['ready', 'in_progress', 'done', 'blocked'].map(v => `<option value="${v}" ${s.status === v ? 'selected' : ''}>${statusName(v)}</option>`).join('')}</select></label><button class="button secondary" type="submit">단계 저장</button></div>`}</form>`).join('')}</div>`;
}
function settingsView() {
  return pageHeading(viewNames.settings, '개인마다 OpenViking 연결을 구성하고 같은 지식 원본을 재사용하세요.') + cachePolicyPanel() + `<div class="settings-grid"><section class="settings-card"><span class="eyebrow">OPENVIKING PROFILES</span><h2>내 지식 서버 연결</h2><p>프로필은 ai-data-bank의 로컬 설정에 저장됩니다. 키 값은 환경변수로만 읽습니다.</p><form id="profile-form"><div class="form-grid"><label>프로필 이름<input name="name" required pattern="[a-z0-9][a-z0-9-]*" maxlength="60" placeholder="personal"></label><label>서버 URL<input name="url" type="url" required placeholder="http://127.0.0.1:1933"></label><label>계정<input name="account" required value="default" maxlength="100"></label><label>사용자<input name="user" required placeholder="your-name" maxlength="100"></label><label class="full">Namespace <span>선택</span><input name="namespace" placeholder="viking://resources/snc/personal"></label><label class="full">API 키 환경변수 이름 <span>선택</span><input name="apiKeyEnv" placeholder="SNC_OV_PERSONAL_API_KEY"></label></div><button class="button primary" type="submit">프로필 저장 <span>↗</span></button><p class="form-note">저장 후 아래에서 연결을 확인하세요. 원격 서버는 HTTPS를 사용합니다.</p></form></section><section class="settings-card"><span class="eyebrow">MY CONNECTIONS</span><h2>저장한 프로필</h2>${data.profiles.length ? data.profiles.map(p => `<div class="profile-card"><div class="profile-title"><b>${escape(p.name)}</b><span class="outline-badge">미확인</span></div><code>${escape(p.url)}</code><p>${escape(p.account)} / ${escape(p.user)}</p><small>${escape(p.namespace)}</small><small>KEY ENV · ${escape(p.apiKeyEnv)}</small><button class="button secondary" data-probe="${escape(p.name)}">연결 확인</button><div class="probe-result" data-probe-result="${escape(p.name)}" role="status"></div></div>`).join('') : empty('저장한 연결이 없습니다', '로컬 지식 검색은 연결 없이 사용할 수 있습니다.')}</section></div><section class="settings-card portable"><div><span class="eyebrow">PORTABLE KNOWLEDGE</span><h2>다른 PC에서도, 같은 업무 맥락으로.</h2><p>ai-data-bank를 별도 Git 저장소로 관리하고 clone한 뒤 개인 프로필을 설정하세요.</p></div><pre>python scripts/bank.py check\npython scripts/bank.py search "작업허가"\npython scripts/bank.py sync --profile personal --dry-run</pre><div class="local-paths"><span>SKILLS <code>${escape(data.paths.skills)}</code></span><span>KNOWLEDGE <code>${escape(data.paths.bank)}</code></span></div><button class="text-link" data-doc="bank-portability" data-kind="knowledge">업데이트·이동 안내 읽기 ↗</button><button class="text-link" data-doc="openviking-operations" data-kind="knowledge">서버 준비 안내 읽기 ↗</button></section>`;
}
let consoleTarget=null;
const consoleContainer=document.createElement('section'),providerContainer=document.createElement('section');
consoleContainer.id='snc-console';providerContainer.id='snc-provider';
const consoleSnapshot=()=>({...data,revision:`${data.organization.revision}:${data.workflowRevision}`,projects:data.organization.projects,employees:data.organization.employees,pieces:data.skills.map(s=>({...s,availability:'AVAILABLE'})),commandConsoleReferences:true});
const commandView=createConsoleView({providerContainer,getSnapshot:consoleSnapshot,get:api,onTargetChange(target){consoleTarget=target;if(currentView()!=='console')location.hash='console';},post:(url,input)=>api(url,{method:'POST',body:JSON.stringify(input)})});
function consolePage(){return pageHeading(viewNames.console,'작업 폴더·대상·파일·스킬을 연결해 API와 대화하세요. 요청과 응답은 데이터 뱅크에 보관합니다.','<a class="button secondary" href="#provider">API 설정 ↗</a>');}
function providerPage(){return pageHeading(viewNames.provider,'OpenAI 호환 API 연결과 응답·재요청 정책을 설정하세요.','<a class="button secondary" href="#console">명령 프롬프트 열기 ↗</a>');}
function licensesPage(){
  return `<div class="page-heading"><div><h1>${viewNames.licenses}</h1><p>현재 등록된 키의 유효 기간을 확인하고 일반 키를 발급하세요.</p></div></div><section class="settings-card" id="license-management" aria-live="polite">라이선스 정보를 확인하고 있습니다.</section>`;
}
const licenseDate = value => value ? new Intl.DateTimeFormat('ko-KR',{dateStyle:'long',timeStyle:'short'}).format(value) : '—';
async function loadLicenses(panel){
  try{
    const {admin,current,issuerAvailable,issued,directory}=await api('/api/licenses/status',{method:'POST'});
    if(!panel.isConnected)return;
    panel.innerHTML=`<h2>현재 라이선스</h2>
      <dl><dt>관리자 키 만료</dt><dd>${escape(licenseDate(admin.expires))}</dd><dt>일반 키 만료</dt><dd>${escape(licenseDate(current?.expires))}</dd></dl>
      <h2>일반 키 발급</h2><p>발급 파일은 <code>${escape(directory)}</code>에 저장됩니다.</p>
      ${issuerAvailable?'<form id="license-issue-form"><label>유효 기간(일)<input name="days" type="number" min="1" max="3650" value="365" required></label><button class="button primary" type="submit">일반 키 발급</button></form>':'<p>이 사용자 폴더에서 발급용 개인키를 찾을 수 없습니다.</p>'}
      <p id="license-result" role="status"></p><h2>이 PC에서 발급한 키</h2>
      ${issued.length?`<ul>${issued.map(item=>`<li><code>${escape(item.name)}</code> · ${item.claims?escape(licenseDate(item.claims.expires))+' 만료':'만료 또는 유효하지 않음'}</li>`).join('')}</ul>`:'<p>이 탭에서 발급한 일반 키가 없습니다.</p>'}`;
    $('#license-issue-form',panel)?.addEventListener('submit',async event=>{
      event.preventDefault();
      const form=event.currentTarget, button=form.querySelector('button'), status=$('#license-result',panel);
      button.disabled=true;
      try{
        const {file}=await api('/api/licenses/issue',{method:'POST',body:JSON.stringify({days:Number(new FormData(form).get('days'))})});
        await loadLicenses(panel);
        const result=$('#license-result',panel);if(result)result.textContent=`발급 파일을 저장했습니다. ${file}`;
      }catch(error){status.textContent=error.message;}
      finally{button.disabled=false;}
    });
  }catch(error){panel.textContent=error.message;}
}
function mountConsole(actual){
  if(actual==='provider'){main.append(providerContainer);void commandView.loadProfile();return;}
  const inline=['projects','employees','workflows'].includes(actual);
  if(actual!=='console'&&!inline)return;
  let target=actual==='console'?consoleTarget:actual==='projects'?organizationUI.selection('project'):actual==='employees'?organizationUI.selection('employee'):actual==='workflows'&&selectedFlow!=='all'&&selectedFlow!=='snc-common'?{type:'business',id:selectedFlow}:null;
  main.insertAdjacentHTML('beforeend','<p class="form-note console-analysis-guidance">작업 전 시스템 분석 안내: 소스 분석 요청은 파일·심볼을 Graft, API·설정·자원을 Graphify에 분리 저장합니다. 모델 응답과 실제 업무 실행·검증은 구분합니다.</p>');
  if(target)consoleTarget=target;main.append(consoleContainer);commandView.attach(consoleContainer,target);
}
function render() {
  if (!data) return;
  commandView.detach();
  graphView?.dispose(); graphView=null;
  organizationUI.dispose();
  if(!selectedTask&&data.tasks.length)selectedTask=data.tasks[0].id;
  if(!data.canAnalyze)knowledgeSource='wiki';
  const canManageLicenses = data.desktop && data.canAnalyze;
  $('[data-nav="licenses"]').hidden = !canManageLicenses;
  const view = currentView();
  const actual = Object.hasOwn(viewNames,view) && (view!=='licenses' || canManageLicenses) ? view : 'overview';
  document.querySelectorAll('[data-nav]').forEach(a => { const active = a.dataset.nav === actual; a.classList.toggle('active', active); if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $('#breadcrumb').textContent = viewNames[actual];
  main.innerHTML = ({ overview,console:consolePage,provider:providerPage,licenses:licensesPage,projects:()=>organizationUI.render('project',viewNames.projects),employees:()=>organizationUI.render('employee',viewNames.employees), workflows: workflowsView, skills: skillsView, knowledge: knowledgeView, tasks: tasksView, settings: settingsView }[actual])();
  if(actual==='licenses')void loadLicenses($('#license-management'));
  if(actual==='overview')main.querySelector('.stats')?.insertAdjacentHTML('afterend',organizationUI.overview());
  if(actual==='projects'||actual==='employees')organizationUI.mount(actual==='projects'?'project':'employee');else mountGraph();
  mountConsole(actual);
}
async function openDocument(id, kind) {
  const task=currentView()==='tasks'&&kind==='skill'?data.tasks.find(t=>t.id===selectedTask):null;
  const doc = task?await api(`/api/history-document?id=${task.id}&revision=${historyRevision||task.revision}&skill=${encodeURIComponent(id)}`):await api(`/api/document?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`);
  showModal(doc.title, `<div class="document-path">${escape(doc.path)}</div><pre class="document-body">${escape(doc.content)}</pre><button class="button secondary" id="copy-document">본문 복사</button>`);
  $('#copy-document').onclick = () => copyText(doc.content);
  if(kind==='skill'&&!task){const control=document.createElement('button');control.className='button primary';control.textContent='명령 프롬프트에 스킬 첨부';control.onclick=()=>{modal.close();location.hash='console';render();commandView.addSkill(id);};document.querySelector('#modal-content').append(control);}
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
function prepare(id, source) {
  const flow = data.workflows.find(f => f.id === id);
  if(!flow)return;
  const assignment=source?.assignment;
  const route=source?[source.request.targetName,assignment.employee?.name,assignment.stageName].filter(Boolean).join(' → '):'';
  showModal(`${flow.name} 준비`, `<p class="modal-description">목표와 완료 조건을 정리하면 업무 흐름과 요청문을 연결해 저장합니다.</p><form id="prepare-form" data-workflow="${id}" data-handoff-request="${escape(source?.request.id??'')}" data-handoff-assignment="${escape(assignment?.assignmentId??'')}">${route?`<p class="info-bar">${escape(route)}</p>`: ''}${analysisPanel()}<label>업무 이름<input name="title" required maxlength="160" placeholder="예: 안전작업허가 승인 화면 개선"></label><label>목표<textarea name="objective" required maxlength="4000" rows="3" placeholder="어떤 문제를 해결하나요?">${escape(assignment?.instruction??(source?.request.request.length<=4000?source.request.request:''))}</textarea></label><label>대상·범위<input name="scope" required maxlength="4000" placeholder="저장소, 대상 시스템과 변경 범위"></label><label>완료 조건<textarea name="acceptance" required maxlength="4000" rows="2" placeholder="어떤 결과를 확인하면 완료인가요?">${escape(assignment?.acceptance??'')}</textarea></label><div class="info-bar"><p>${(flow.resolvedStages||flow.stages).map(s => escape(s.name)).join(' → ')}</p></div><button class="button primary" type="submit">업무 준비 저장 ↗</button></form>`);
}
document.addEventListener('click', async event => {
  const target = event.target.closest('button, a'); if (!target) return;
  try {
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
    if (target.dataset.flow) { selectedFlow = target.dataset.flow; if (currentView() === 'overview') location.hash = 'workflows'; else render(); }
    if (target.dataset.domain) { domain = target.dataset.domain; knowledgeScopeId=data.workflows.find(w=>w.domain===domain)?.id||'all'; render(); }
    if (target.dataset.doc) await openDocument(target.dataset.doc, target.dataset.kind);
    if (target.dataset.prepare) prepare(target.dataset.prepare);
    if(target.dataset.knowledgeSource){knowledgeSource=target.dataset.knowledgeSource;domain='all';knowledgeScopeId='all';if(knowledgeSource!=='wiki')api('/api/map-cache/'+knowledgeSource,{method:'POST',body:'{}'}).catch(()=>{});render();}
    if(target.hasAttribute('data-open-analysis'))showModal('시스템 분석',analysisPanel());
    if(target.hasAttribute('data-run-analysis'))await runAnalysis(target);
    if(target.hasAttribute('data-choose-map'))$('#map-import').click();
    if (target.dataset.task) { selectedTask = target.dataset.task; historyRevision=null; render(); }
    if (target.dataset.revision) { historyRevision=Number(target.dataset.revision); render(); }
    if (target.dataset.prompt) { const { prompt } = await api(`/api/prompt?id=${target.dataset.prompt}`); showModal('에이전트 요청문', `<p class="modal-description">사용 중인 에이전트에 전달할 요청문입니다. 이 화면에서는 실행하지 않습니다.</p><pre class="document-body">${escape(prompt)}</pre><button id="copy-prompt" class="button primary">요청문 복사</button>`); $('#copy-prompt').onclick = () => copyText(prompt); }
    if (target.dataset.probe) {
      target.disabled = true; const result = target.parentElement.querySelector('.probe-result'); result.textContent = '서버 상태와 접근 권한을 확인하고 있습니다…';
      try { const value = await api('/api/probe', { method: 'POST', body: JSON.stringify({ profile: target.dataset.probe }) }); result.textContent = `연결 확인 · health ${value.health} / ready ${value.ready} / access ${value.access}`; target.parentElement.querySelector('.outline-badge').textContent = '연결 확인'; }
      catch (error) { result.textContent = error.message; target.parentElement.querySelector('.outline-badge').textContent = '연결 실패'; }
      finally { target.disabled = false; }
    }
  } catch (error) { toast(error.message); }
});
document.addEventListener('input', event => {
  if(event.target.id==='registration-search'){renderRegistrationCatalog();return;}
  if(event.target.hasAttribute('data-stage-name')){syncRegistrationTargets();return;}
  if (event.target.id === 'search') {
    query = event.target.value; const pos = event.target.selectionStart; render(); const search = $('#search'); search.focus(); if (search.type !== 'search') search.setSelectionRange(pos, pos);
  }
});
document.addEventListener('submit', async event => {
  const form = event.target; event.preventDefault(); const button = form.querySelector('button[type="submit"]'); if (button) button.disabled = true;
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
      const { task } = await api('/api/tasks', { method: 'POST', body: JSON.stringify({ ...input, workflowId: form.dataset.workflow,handoffRequestId,handoffAssignmentId }) });
      selectedTask = task.id;
      historyRevision = null;
      modal.close(); location.hash = 'tasks'; await reload(); toast('업무 준비를 저장했습니다.');
    } else if (form.classList.contains('stage-form')) {
      const task = data.tasks.find(t => t.id === form.dataset.taskId);
      await api(`/api/tasks/${task.id}`, { method: 'PATCH', body: JSON.stringify({ ...input, revision: task.revision, stageId: form.dataset.stage }) });
      if (selectedTask === task.id && historyRevision === task.revision) historyRevision = null;
      await reload(); toast('단계와 근거를 저장했습니다.');
    } else if (form.id === 'profile-form') {
      await api('/api/profiles', { method: 'POST', body: JSON.stringify(input) }); await reload(); toast('개별 프로필을 저장했습니다.');
    }
  } catch (error) { const inline=form.querySelector('[role="alert"]');if(inline)inline.textContent=error.message;toast(error.message); }
  finally { if (button) button.disabled = false; }
});
document.addEventListener('change',event=>{if(event.target.id==='pipeline-parent')editPipelines(event.target.value);});
$('#close-modal').onclick = () => modal.close();
$('.skip').onclick = event => { event.preventDefault(); main.focus(); main.scrollIntoView(); };
modal.addEventListener('click', event => { if (event.target === modal) { const r = modal.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) modal.close(); } });
$('#refresh').onclick = () => reload().then(() => toast('최신 로컬 데이터를 불러왔습니다.')).catch(e => toast(e.message));
window.addEventListener('hashchange', () => { query = ''; domain = 'all'; knowledgeScopeId='all'; render(); window.scrollTo({ top: 0, behavior: 'instant' }); });
setInterval(async()=>{const target=$('[data-bank-status]');if(!target)return;try{data.sync=await api('/api/sync-status');target.innerHTML=bankStatus();}catch{}},10000);
document.addEventListener('keydown', event => { if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && !modal.open && $('#search')) { event.preventDefault(); $('#search').focus(); } });
reload().catch(error => { main.innerHTML = empty('Workspace를 불러오지 못했습니다', escape(error.message), '<button class="button primary" id="retry">다시 시도</button>'); $('#retry').onclick = () => location.reload(); });

document.addEventListener('change',async event=>{if(event.target.id!=='map-import')return;const file=event.target.files[0];if(!file)return;try{if(file.size>4*1024*1024)throw new Error('지도 파일은 4 MiB 이하여야 합니다.');const graph=JSON.parse(await file.text());await api('/api/knowledge-maps/'+knowledgeSource,{method:'POST',body:JSON.stringify({project:file.name.replace(/\.json$/i,''),revision:data.knowledgeMaps.sources[knowledgeSource].revision,graph})});await reload();toast('선택한 지도에 저장했습니다.');}catch(error){toast(error.message);}finally{event.target.value='';}});
