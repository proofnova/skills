export const historyLabels = {project: '프로젝트', employee: '직원', workflow: '업무', skill: '스킬'};
export const historyBases = {project:['all','employee','workflow','skill'], employee:['all','workflow','skill'], workflow:['all','skill']};
const scopeLayers = {
  project: ['project', 'employee', 'workflow', 'skill'],
  employee: ['employee', 'workflow', 'skill'],
  workflow: ['workflow', 'skill'],
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
const date = value => new Date(value).toLocaleString('ko-KR');
const byId = items => new Map(items.map(item => [item.id, item]));
const assigned = (item, field) => [...new Set((item.stages ?? [])
  .flatMap(stage => (stage.tasks ?? []).map(task => task[field]).filter(Boolean)))];
const revisionName = {created: '등록', updated: '수정', deleted: '삭제'};
const stageStatus = {ready: '준비', in_progress: '진행 중', done: '완료', blocked: '차단'};

function currentTargets(data, kind) {
  if (kind === 'workflow') return data.workflows;
  return data.organization[kind === 'project' ? 'projects' : 'employees'];
}

function requestTargets(request, kind) {
  if (request.kind === kind) return [request.targetSnapshot];
  if (kind === 'employee' && request.kind === 'project') {
    return request.history?.employees ?? request.assignments.map(item => item.employee).filter(Boolean);
  }
  return [];
}

function requestContext(request, target) {
  return {target, employees: request.history?.employees ?? requestTargets(request, 'employee'),
    workflows: request.history?.workflows ?? request.workflowDefinitions,
    pieces: request.history?.pieces, partial: !request.history};
}

export function historyTargets(data, kind) {
  const targets = byId(currentTargets(data, kind));
  const events = (data.organization.events ?? []).filter(event => event.type.startsWith(kind + '.'));
  const requests = data.organization.requests ?? [];
  const historical = [
    ...events.map(event => ({at: event.at, items: [event.after ?? event.before]})),
    ...requests.map(request => ({at: request.at, items: requestTargets(request, kind)})),
  ].sort((a, b) => b.at.localeCompare(a.at));
  for (const {items} of historical) {
    for (const item of items) if (item?.id && !targets.has(item.id)) targets.set(item.id, item);
  }
  for (const task of data.tasks) {
    const item = kind === 'workflow'
      ? {id: task.workflowId, name: task.workflowSnapshot?.name ?? task.workflowId}
      : task.handoff?.[kind];
    if (item?.id && !targets.has(item.id)) targets.set(item.id, item);
  }
  return [...targets.values()];
}

export function historySources(data, kind, targetId) {
  const sources = [];
  const current = currentTargets(data, kind).find(item => item.id === targetId);
  if (current) sources.push({id: 'current', label: '현재 구성', target: current, employees: data.organization.employees,
    workflows: data.workflows, pieces: data.skills});
  const past = [];
  for (const request of data.organization.requests ?? []) {
    const targets = requestTargets(request, kind);
    const target = targets.find(item => item.id === targetId);
    if (!target) continue;
    past.push({id: 'request:' + request.id, at: request.at, requestId: request.id,
      label: `지시 준비 · ${date(request.at)} · ${request.request.slice(0, 55)}`,
      ...requestContext(request, target)});
  }
  for (const event of data.organization.events ?? []) {
    if (event.entityId !== targetId || !event.type.startsWith(kind + '.')) continue;
    const target = event.after ?? event.before;
    if (!target) continue;
    const verb = revisionName[event.type.split('.')[1]] ?? '변경';
    past.push({id: 'event:' + event.id, at: event.at, target,
      label: `구성 ${verb} · r${event.revision} · ${date(event.at)}`,
      employees: event.history?.employees, workflows: event.history?.workflows, pieces: event.history?.pieces, partial: !event.history});
  }
  return [...sources, ...past.sort((a, b) => b.at.localeCompare(a.at))];
}

export function scopedHistoryTasks(tasks, kind, targetId) {
  return tasks.filter(task => {
    if (kind === 'workflow') return !targetId || task.workflowId === targetId;
    const id = task.handoff?.[kind]?.id;
    return !!id && (!targetId || id === targetId);
  });
}

function skillsFor(workflow) {
  if (workflow.skills) return workflow.skills;
  return (workflow.resolvedStages ?? workflow.stages ?? []).flatMap(stage => [
    ...(stage.skills ?? []),
    ...(stage.tasks ?? []).flatMap(task => [task.pieceId, ...(task.supportSkills ?? [])].filter(Boolean)),
  ]);
}

function graphBuilder(kinds) {
  const layers = kinds.map(kind => ({kind, nodes: []}));
  const nodes = new Map(), edges = [], links = new Set();
  const incoming = new Map(), outgoing = new Map();
  function add(kind, item, parent) {
    const key = kind + ':' + item.id;
    if (!nodes.has(key)) {
      const node = {...item, key, kind, name: item.name ?? item.id};
      nodes.set(key, node);
      layers.find(layer => layer.kind === kind).nodes.push(node);
    }
    const link = parent + '>' + key;
    if (parent && !links.has(link)) {
      links.add(link);
      const edge = {from: parent, to: key};
      edges.push(edge);
      if (!incoming.has(key)) incoming.set(key, []);
      if (!outgoing.has(parent)) outgoing.set(parent, []);
      incoming.get(key).push(edge);
      outgoing.get(parent).push(edge);
    }
    return key;
  }
  return {add, graph: {layers, nodes, edges, incoming, outgoing}};
}

function addAssignments(kind, source, add, recordedWorkflowId) {
  const people = byId(source.employees ?? []);
  const workflows = byId(source.workflows ?? []);
  const pieces = byId(source.pieces ?? []);
  const expandedWorkflows = new Set();
  function expandWorkflow(workflow, parent) {
    const key = add('workflow', workflow, parent);
    // The selected workflow's skills come from the saved task revision.
    if (workflow.id === recordedWorkflowId || expandedWorkflows.has(key)) return;
    expandedWorkflows.add(key);
    for (const id of skillsFor(workflow)) add('skill', pieces.get(id) ?? {id}, key);
  }
  function expandEmployee(employee, parent) {
    const key = add('employee', employee, parent);
    for (const id of assigned(employee, 'workflowId')) expandWorkflow(workflows.get(id) ?? {id}, key);
  }
  if (kind === 'project') {
    const key = add('project', source.target);
    for (const id of assigned(source.target, 'employeeId')) expandEmployee(people.get(id) ?? {id}, key);
  } else if (kind === 'employee') expandEmployee(source.target);
  else expandWorkflow(source.target);
}

export function historyGraph(kind, source) {
  if (!source?.target) return null;
  const {add, graph} = graphBuilder(scopeLayers[kind]);
  addAssignments(kind, source, add);
  return graph;
}

export function savedHistoryRevision(events, task, revision) {
  return events?.find(event => event.taskId === task.id && event.revision === revision)?.after ?? task;
}

export function savedHistoryTargets(record) {
  return [
    ['project', record.handoff?.project],
    ['employee', record.handoff?.employee],
    ['workflow', {id: record.workflowId, name: record.workflowSnapshot?.name ?? record.workflowId,
      domain: record.workflowSnapshot?.domain ?? record.domain,
      description: record.workflowSnapshot?.description}],
  ].filter(([, item]) => item?.id);
}

export function savedHistorySource(record, requests = []) {
  const [kind, root] = savedHistoryTargets(record)[0] ?? [];
  const request = requests.find(item => item.id === record.handoff?.requestId &&
    item.kind === kind && item.targetSnapshot?.id === root?.id);
  return request && kind !== 'workflow' ? {...requestContext(request, request.targetSnapshot),
    definitions: request.workflowDefinitions} : null;
}

export function savedHistoryGraph(record, requests = []) {
  const targets = savedHistoryTargets(record);
  const [rootKind] = targets[0] ?? [];
  const {add, graph} = graphBuilder(scopeLayers[rootKind] ?? scopeLayers.workflow);
  const source = savedHistorySource(record, requests);
  const staffById = byId(source?.employees ?? []);
  let parent;
  for (const [kind, target] of targets) {
    const detail = kind === 'project' ? source?.target : kind === 'employee' ? staffById.get(target.id) : null;
    parent = add(kind, {...detail, ...target}, parent);
  }
  const pieces = byId(record.skillSnapshot ?? []);
  const stagesBySkill = new Map();
  for (const stage of record.stages ?? []) {
    for (const id of new Set(stage.skills ?? [])) {
      if (!stagesBySkill.has(id)) stagesBySkill.set(id, []);
      stagesBySkill.get(id).push({name: stage.name, status: stage.status});
    }
  }
  for (const [id, linkedStages] of stagesBySkill) add('skill', {...pieces.get(id), id, linkedStages}, parent);
  graph.recorded = {nodes: new Set(graph.nodes.keys()), edges: new Set(graph.edges)};
  if (source) addAssignments(rootKind, source, add, record.workflowId);
  graph.partial = rootKind !== 'workflow' && (!source || source.partial);
  return graph;
}

export function historyFocus(graph, key) {
  if (!key) return graph.recorded ?? null;
  const nodes = new Set([key]), edges = new Set();
  for (const [adjacent, direction] of [[graph.incoming, 'from'], [graph.outgoing, 'to']]) {
    const visited = new Set([key]), queue = [key];
    for (const current of queue) {
      for (const edge of adjacent.get(current) ?? []) {
        edges.add(edge);
        const next = edge[direction];
        if (visited.has(next)) continue;
        visited.add(next);
        nodes.add(next);
        queue.push(next);
      }
    }
  }
  return {nodes, edges};
}

export function requestEmployees(request, workflowId) {
  if (request?.kind !== 'project') return [];
  return [...byId(request.assignments
    .filter(item => item.employee && item.workflowCandidates.includes(workflowId))
    .map(item => item.employee)).values()];
}

const option = (value, label, selected) =>
  `<option value="${escape(value)}"${selected ? ' selected' : ''}>${escape(label)}</option>`;

export function historyFilters({kind, targetId, targets}) {
  const targetOptions = option('', '모든 ' + historyLabels[kind], !targetId) +
    targets.map(item => option(item.id, item.name, targetId === item.id)).join('');
  const scopeButtons = Object.keys(scopeLayers).map(scope =>
    `<button type="button" data-history-scope="${scope}" aria-pressed="${scope === kind}"${scope === kind ? ' class="selected"' : ''}>${historyLabels[scope]}</button>`).join('');
  return `<div class="history-map-controls history-list-controls">
    <div class="filter-tabs" role="group" aria-label="이력 기준">${scopeButtons}</div>
    <label class="sr-only" for="history-target">${historyLabels[kind]} 필터</label><select id="history-target">${targetOptions}</select>
  </div>`;
}

export function historyRevisionControl(revisions, latest, selected) {
  if (revisions.length < 2) return `<span class="history-revision-label">r${escape(latest)}</span>`;
  const options = revisions.map(revision => option(revision, `r${revision}${revision === latest ? ' · 최신' : ''}`,
    revision === selected)).join('');
  return `<label>업무 이력 버전<select id="history-map-revision">${options}</select></label>`;
}

export function historyConfigControl(sources, selected) {
  if (!sources.length) return '';
  return `<label>구성 시점<select id="history-source">${sources.map(item => option(item.id, item.label, item.id === selected)).join('')}</select></label>`;
}

function nodeMark(node, initials) {
  if (node.kind === 'skill' || node.kind === 'workflow') {
    const mark = initials({kind: node.kind, id: node.id, label: node.name, domain: node.domain});
    if (node.kind === 'skill' && mark.length === 1) return node.id.split('-').at(-1).slice(0, 2).toUpperCase();
    if (mark !== 'WF') return mark;
  }
  const firstWord = node.name.match(/[\p{L}\p{N}]+/u)?.[0] ?? node.name;
  return firstWord.slice(0, /^[A-Z]+$/u.test(firstWord) ? 3 : 2).toUpperCase();
}

function recordedPath(graph, visibleKinds) {
  return [...(graph.recorded?.nodes ?? [])].map(key => graph.nodes.get(key))
    .filter(node => node.kind !== 'skill' && visibleKinds.has(node.kind)).map(node => node.name).join(' → ');
}

export function historyPanel({id, title, subtitle, controls = '', graph, startKind, note, empty, initials, showRecordedPath = true, canvas, basis}) {
  const startIndex = Math.max(0, graph?.layers.findIndex(layer => layer.kind === startKind) ?? 0);
  const visibleLayers = graph?.layers.slice(startIndex) ?? [];
  const path = graph && showRecordedPath ? recordedPath(graph, new Set(visibleLayers.map(layer => layer.kind))) : '';
  const headingKind = visibleLayers[0]?.kind ?? startKind;
  const heading = headingKind ? `${historyLabels[headingKind]} ${title}` : title;
  const displayedLayers = visibleLayers.filter(layer=>layer.nodes.length&&(!basis||basis==='all'||layer.kind===basis));
  const columns = canvas ? '' : displayedLayers.map(({kind, nodes}) => `<section class="history-map-lane" data-history-layer="${kind}">
      <div class="history-map-nodes">${nodes.map(node =>
        `<button type="button" class="history-map-node workflow-object" data-history-node="${escape(node.key)}" data-domain-tone="${escape(node.domain ?? node.id.split('-')[1])}"
          title="${escape(node.name)}" aria-label="${escape(node.name)}" aria-pressed="false" data-highlight="idle">
          <svg class="history-map-mark" viewBox="0 0 50 50" aria-hidden="true"><circle cx="25" cy="25" r="22"/><text class="workflow-initial" x="25" y="25" dy=".35em">${escape(nodeMark(node, initials))}</text></svg>
          ${kind === 'skill' ? '' : `<span class="history-map-node-name">${escape(node.name)}</span>`}</button>`
      ).join('')}</div></section>`).join('');
  return `<section class="history-map" id="${id}" aria-labelledby="${id}-heading">
    <header class="history-map-header"><div><h2 id="${id}-heading">${heading}</h2>
      ${subtitle ? `<p class="history-map-subtitle">${escape(subtitle)}</p>` : ''}</div>
      ${controls ? `<div class="history-map-controls">${controls}</div>` : ''}</header>
    ${path ? `<p class="history-map-recorded-path"><span>기록 경로</span> <b>${escape(path)}</b></p>` : ''}
    ${note ? `<p class="history-map-note">${escape(note)}</p>` : ''}
    ${canvas ?? (columns ? `<div class="history-map-scroll workflow-map" tabindex="0" role="region" aria-label="이력 지도 연결">
      <div class="history-map-grid" style="--history-owners:${displayedLayers.length - 1}">
        <svg class="history-map-lines" aria-hidden="true"><defs><marker id="${id}-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="var(--theme-accent)"/></marker></defs></svg>${columns}
      </div>
    </div><aside class="history-pipeline-card history-map-inspector" role="region" aria-label="선택한 객체 설명" tabindex="-1" hidden></aside>`
    : `<p class="history-map-note">${escape(empty)}</p>`)}
  </section>`;
}

export function mountHistoryMap(root, graph, {focusKey, onDrill, scope} = {}) {
  const grid = root.querySelector('.history-map-grid');
  if (!grid || !graph) return;
  const svg = grid.querySelector('svg');
  const inspector = root.querySelector('.history-map-inspector');
  const kind = scope ?? grid.querySelector('[data-history-layer]').dataset.historyLayer;
  const initialFocus = kind === 'employee' ? [...(graph.recorded?.nodes ?? [])].find(key => graph.nodes.get(key).kind === kind) : undefined;
  const buttons = new Map([...grid.querySelectorAll('[data-history-node]')].map(button => [button.dataset.historyNode, button]));
  const paths = graph.edges.filter(edge => buttons.has(edge.from) && buttons.has(edge.to)).map(edge => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const skill = graph.nodes.get(edge.to).kind === 'skill';
    element.classList.add('workflow-link');
    if (skill) element.classList.add('history-map-skill-line');
    element.dataset.highlight = 'idle';
    element.dataset.historyFrom = edge.from;
    element.dataset.historyTo = edge.to;
    element.setAttribute('marker-end', `url(#${root.id}-arrow)`);
    svg.append(element);
    return {edge, element, skill};
  });
  let focus = buttons.has(focusKey) ? focusKey : undefined;
  let frame;
  function draw() {
    if (!paths.length) return;
    const layout = grid.getBoundingClientRect();
    const boxes = new Map([...buttons].map(([key, button]) => [key, button.querySelector('circle').getBoundingClientRect()]));
    const skillLane = grid.querySelector('[data-history-layer="skill"]')?.getBoundingClientRect();
    for (const {edge, element, skill} of paths) {
      const from = boxes.get(edge.from), to = boxes.get(edge.to);
      const startX = from.right - layout.left + 2;
      const startY = from.top + from.height / 2 - layout.top, endY = to.top + to.height / 2 - layout.top;
      if (skill) {
        const entryX = skillLane.left - layout.left - 8, top = to.top - layout.top - 2;
        const centerX = to.left + to.width / 2 - layout.left, row = top - 7;
        const bend = Math.max(6, (entryX - startX) / 2);
        element.setAttribute('d', `M${startX} ${startY} C${startX+bend} ${startY} ${entryX-bend} ${row} ${entryX} ${row} H${centerX-5} Q${centerX} ${row} ${centerX} ${top}`);
        continue;
      }
      const endX = to.left - layout.left - 2;
      const middleX = (startX + endX) / 2;
      element.setAttribute('d', `M${startX} ${startY} C${middleX} ${startY} ${middleX} ${endY} ${endX} ${endY}`);
    }
  }
  const observe = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  });
  observe.observe(grid);
  for (const button of buttons.values()) observe.observe(button);
  function renderFocus() {
    const related = historyFocus(graph, focus || initialFocus);
    for (const [key, nodeButton] of buttons) {
      nodeButton.setAttribute('aria-pressed', String(key === focus));
      nodeButton.dataset.highlight = key === focus ? 'selected' : related?.nodes.has(key) ? 'related' : focus ? 'muted' : 'idle';
    }
    for (const {edge, element} of paths) {
      const highlighted = related?.edges.has(edge);
      element.dataset.highlight = highlighted ? 'focused' : focus ? 'muted' : 'idle';
      if (highlighted) svg.append(element);
    }
    renderInspector();
  }
  function renderInspector() {
    const node = graph.nodes.get(focus);
    inspector.hidden = !node;
    if (!node) {
      inspector.replaceChildren();
      return;
    }
    const header = document.createElement('header');
    const title = document.createElement('h3');
    const close = document.createElement('button');
    title.textContent = `${historyLabels[node.kind]} · ${node.name}`;
    close.type = 'button';
    close.className = 'button secondary';
    close.setAttribute('data-pipeline-close', '');
    close.setAttribute('aria-label', '설명 닫기');
    close.textContent = '×';
    close.addEventListener('click', () => {
      const button = buttons.get(focus);
      focus = undefined;
      renderFocus();
      button?.focus({preventScroll:true});
    });
    header.append(title,close);
    inspector.replaceChildren(header);
    for (const text of [node.role, node.description, node.kind === 'skill' && node.sha256 ? 'SHA-256 ' + node.sha256 : ''].filter(Boolean)) {
      const line = document.createElement('p');
      line.textContent = text;
      inspector.append(line);
    }
    if (node.linkedStages?.length) {
      const list = document.createElement('ul');
      list.setAttribute('aria-label', '연결된 업무 단계');
      for (const stage of node.linkedStages) {
        const item = document.createElement('li');
        item.textContent = [stage.name, stageStatus[stage.status]].filter(Boolean).join(' · ');
        list.append(item);
      }
      inspector.append(list);
    }
    if (onDrill && node.kind !== kind && node.kind !== 'skill') {
      const drill = document.createElement('button');
      drill.type = 'button';
      drill.className = 'button primary';
      drill.setAttribute('data-pipeline-drill','');
      drill.textContent = historyLabels[node.kind]+' 지도 열기';
      drill.addEventListener('click', () => onDrill(node));
      inspector.append(drill);
    }
    inspector.focus({preventScroll:true});
  }
  function selectNode(event) {
    const button = event.target.closest('[data-history-node]');
    if (!button) return;
    const key = button.dataset.historyNode;
    focus = focus === key ? undefined : key;
    renderFocus();
  }
  grid.addEventListener('click', selectNode);
  renderFocus();
  draw();
  return () => {
    grid.removeEventListener('click', selectNode);
    observe.disconnect();
    cancelAnimationFrame(frame);
  };
}
