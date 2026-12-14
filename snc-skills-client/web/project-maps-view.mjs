import {createGraph3D} from './graph3d.js';

const labels = {files: '파일 지도', resources: '리소스 지도', cache: '캐시 지도'};
const formatDate = value => new Date(value).toLocaleString('ko-KR');

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function cacheGraph(entries, logs) {
  const root = {id: 'cache-project', label: '프로젝트 지도 캐시', kind: 'resource', domain: 'snc'};
  const nodes = [root], edges = [];
  for (const log of logs) {
    const id = 'log:' + log.id;
    nodes.push({id, label: log.name, kind: 'file', domain: 'operations', path: log.path,
      summary: log.bytes.toLocaleString('ko-KR') + ' B · 만료 ' + formatDate(log.expiresAt)});
    edges.push({source: root.id, target: id, relation: '로그 캐시', basis: '파일명 기준'});
  }
  for (const entry of entries) {
    const id = 'cache-' + entry.kind;
    const name = labels[entry.kind];
    nodes.push({id, label: name + ' 미리보기', kind: 'resource', domain: 'knowledge',
      summary: entry.nodes.length + '개 객체 · ' + entry.edges + '개 연결 · 마지막 사용 ' + formatDate(entry.lastUsedAt)});
    edges.push({source: root.id, target: id, relation: '캐시', basis: '분석 r' + entry.revision});
    for (const item of entry.nodes) {
      const key = id + ':' + item.id;
      nodes.push({id: key, label: item.label, kind: item.kind, domain: 'snc', path: item.path, resourceType: item.resourceType});
      edges.push({source: id, target: key, relation: '미리보기 객체'});
    }
  }
  return {nodes, edges};
}

export function mountProjectMaps(root, {api, projectId, sections = Object.keys(labels)}) {
  root.innerHTML = `
    <h3>프로젝트 지도</h3>
    <p>분석 전에 폴더와 범위를 확인하세요. 선택한 폴더의 파일·선언·리소스 이름을 읽어 로컬에 저장합니다.</p>
    <div class="project-map-actions">
      <button type="button" class="button secondary" data-map-choose>폴더 연결</button>
      <button type="button" class="button primary" data-map-analyze disabled>분석 실행</button>
    </div>
    <p class="project-map-folder" data-map-folder></p>
    <div class="project-map-tabs" role="tablist" aria-label="프로젝트 지도 종류"></div>
    <p class="form-note" data-map-status role="status"></p>
    <div id="project-map-panel" role="tabpanel" tabindex="0"></div>`;
  const tabs = root.querySelector('[role=tablist]');
  const panel = root.querySelector('[role=tabpanel]');
  const folderText = root.querySelector('[data-map-folder]');
  const status = root.querySelector('[data-map-status]');
  const choose = root.querySelector('[data-map-choose]');
  const analyze = root.querySelector('[data-map-analyze]');
  let section = sections[0], data = {}, viewer, busy = false, disposed = false;

  tabs.hidden = sections.length === 1;
  if (tabs.hidden) panel.removeAttribute('role');
  const tabButtons = (tabs.hidden ? [] : sections).map(key => {
    const tab = node('button', labels[key], 'button secondary');
    tab.type = 'button';
    tab.id = 'project-map-tab-' + key;
    tab.dataset.section = key;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    tab.addEventListener('click', () => void load('view', key));
    tabs.append(tab);
    return tab;
  });

  function tabState() {
    for (const tab of tabButtons) {
      const selected = tab.dataset.section === section;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected) panel.setAttribute('aria-labelledby', tab.id);
    }
  }

  tabs.addEventListener('keydown', event => {
    const index = tabButtons.indexOf(event.target);
    if (busy || index < 0) return;
    const next = {
      ArrowRight: (index + 1) % tabButtons.length,
      ArrowLeft: (index + tabButtons.length - 1) % tabButtons.length,
      Home: 0, End: tabButtons.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabButtons[next].focus();
    tabButtons[next].click();
  });

  function draw(graph, preview) {
    const stage = node('div', null, 'graph-stage');
    const canvas = node('div', null, 'graph-canvas');
    stage.append(canvas);
    const picker = node('select');
    picker.setAttribute('aria-label', labels[section] + ' 객체 선택');
    const prompt = node('option', '객체를 선택하세요');
    prompt.value = '';
    picker.append(prompt);
    const nodes = new Map(graph.nodes.map(item => [item.id, item]));
    for (const item of nodes.values()) {
      const option = node('option', item.label);
      option.value = item.id;
      picker.append(option);
    }
    const details = node('div', null, 'project-map-selection');
    const inspect = item => {
      picker.value = item?.id || '';
      details.replaceChildren();
      if (!item) return;
      details.append(node('strong', item.label));
      if (item.path) details.append(node('p', item.path + (item.line ? ' · ' + item.line + '행' : '')));
      if (item.summary) details.append(node('p', item.summary));
      if (item.outline?.length) details.append(node('p', '목차: ' + item.outline.join(' · ')));
      if (item.annotations?.length) details.append(node('p', '어노테이션: ' + item.annotations.join(', ')));
      if (item.locations?.length > 1) details.append(node('p', '사용 위치 ' + (item.refs || item.locations.length) + '곳: ' + item.locations.join(', ')));
      if (item.usedBy?.length) details.append(node('p', '사용 파일: ' + item.usedBy.join(', ')));
      const connections = graph.edges.filter(edge => edge.source === item.id || edge.target === item.id);
      if (connections.length) {
        const list = node('ul');
        for (const edge of connections.slice(0, 120)) {
          const neighbor = nodes.get(edge.source === item.id ? edge.target : edge.source);
          if (neighbor) list.append(node('li', neighbor.label + ' · ' + edge.relation + (edge.basis ? ' · ' + edge.basis : '')));
        }
        details.append(node('p', '직접 연결 ' + connections.length + '개'), list);
        if (connections.length > 120) details.append(node('p', '처음 120개 연결을 표시합니다.', 'form-note'));
      }
    };
    const renderPreview = view => {
      viewer?.dispose();
      canvas.replaceChildren();
      viewer = createGraph3D(canvas, {graph: view, onSelect: inspect});
      stage.hidden = !viewer.available;
    };
    panel.append(stage, picker, details);
    renderPreview(preview);
    if (!viewer.available) picker.before(node('p', '객체 목록에서 지도와 관계를 확인할 수 있습니다.', 'form-note'));
    picker.addEventListener('change', () => {
      const item = nodes.get(picker.value);
      if (!viewer.available) { inspect(item); return; }
      if (!item) { renderPreview(preview); inspect(null); return; }
      const ids = new Set([item.id]);
      for (const edge of graph.edges) {
        if (ids.size >= 120) break;
        if (edge.source === item.id) ids.add(edge.target);
        else if (edge.target === item.id) ids.add(edge.source);
      }
      for (const candidate of preview.nodes) {
        if (ids.size >= 120) break;
        ids.add(candidate.id);
      }
      renderPreview({nodes: [...ids].map(id => nodes.get(id)).filter(Boolean),
        edges: graph.edges.filter(edge => ids.has(edge.source) && ids.has(edge.target))});
      inspect(item);
      viewer.select(item.id);
    });
  }

  function paint() {
    viewer?.dispose(); viewer = null;
    panel.replaceChildren();
    folderText.textContent = data.folder || '분석할 폴더를 연결하세요.';
    choose.textContent = data.folder ? '폴더 변경' : '폴더 연결';
    analyze.disabled = !data.folder || busy;
    analyze.textContent = data.analysis ? '다시 분석' : '분석 실행';
    tabState();
    if (section === 'cache') {
      panel.append(node('p', '이 프로젝트의 지도 미리보기와 선택한 로그 파일 캐시를 표시합니다.', 'form-note'));
      const cacheLog = node('button', '로그 파일 캐시', 'button secondary');
      cacheLog.type = 'button';
      cacheLog.disabled = !data.folder;
      cacheLog.addEventListener('click', () => void load('cache-log', 'cache'));
      panel.append(cacheLog);
      const logs = data.logs || [];
      for (const log of logs) {
        const row = node('article', null, 'project-map-cache');
        const actions = node('div', null, 'project-map-actions');
        for (const [action, label] of [['read-log', '로그 보기'], ['delete-log', '캐시 삭제']]) {
          const button = node('button', label, 'button secondary');
          button.type = 'button';
          button.setAttribute('aria-label', log.name + ' ' + label);
          button.addEventListener('click', () => void load(action, 'cache', {logId: log.id}));
          actions.append(button);
        }
        row.append(node('strong', log.name), node('p', log.path + ' · ' + log.bytes.toLocaleString('ko-KR') + ' B'),
          node('p', '저장 ' + formatDate(log.cachedAt) + ' · 만료 ' + formatDate(log.expiresAt)), actions);
        panel.append(row);
      }
      if (data.log) {
        panel.append(node('h4', data.log.name));
        if (data.log.truncated) panel.append(node('p', '파일 끝부분의 캐시를 표시합니다.', 'form-note'));
        panel.append(node('pre', data.log.text, 'project-map-log'));
      }
      const entries = data.cache || [];
      if (!entries.length && !logs.length) {
        panel.append(node('p', '재사용할 캐시가 없습니다. 지도를 열거나 로그 파일을 선택하세요.', 'form-note'));
        return;
      }
      for (const entry of entries) {
        const row = node('details', null, 'project-map-cache');
        row.append(node('summary', labels[entry.kind] + ' · ' + entry.nodes.length + '개 객체 · ' + entry.edges + '개 연결'));
        row.append(node('p', '분석 r' + entry.revision + ' · ' + entry.bytes.toLocaleString('ko-KR') + ' B · 재사용 ' + entry.hits + '회'));
        row.append(node('p', '마지막 사용 ' + formatDate(entry.lastUsedAt) + ' · 만료 ' + formatDate(entry.expiresAt)));
        const list = node('ul');
        for (const item of entry.nodes) list.append(node('li', item.label + (item.resourceType ? ' · ' + item.resourceType : '')));
        row.append(list);
        panel.append(row);
      }
      const graph = cacheGraph(entries, logs);
      const nodes = graph.nodes.slice(0, 120), ids = new Set(nodes.map(item => item.id));
      draw(graph, {nodes, edges: graph.edges.filter(edge => ids.has(edge.source) && ids.has(edge.target))});
      return;
    }
    if (!data.analysis) {
      panel.append(node('p', '폴더를 연결하고 분석을 실행하면 지도가 표시됩니다.', 'form-note'));
      return;
    }
    const {at, summary} = data.analysis;
    const revision = '분석 r' + data.revision + ' · ' + formatDate(at);
    panel.append(node('p', revision + ' · 객체 ' + data.graph.nodes.length + '개 · 분석 제한 ' + summary.skipped + '건', 'form-note'));
    if (summary.coverage) {
      const languages = Object.entries(summary.coverage).filter(([key]) => !['binary', 'other', 'data'].includes(key))
        .slice(0, 8).map(([key, value]) => key + ' ' + value.files + '개' + (value.symbols ? '(선언 ' + value.symbols + ')' : ''));
      panel.append(node('p', '파일 ' + summary.files + '/' + summary.filesSeen + '개 분석 · ' + languages.join(', '), 'form-note'));
    }
    const dropped = Object.entries(summary.truncated || {}).map(([key, value]) =>
      ({files: '파일', symbols: '선언', edges: '연결', resources: '리소스'}[key] || key) + ' ' +
      (typeof value === 'number' ? value : Object.values(value).reduce((sum, count) => sum + count, 0)) + '개');
    if (dropped.length) panel.append(node('p', '한도로 지도에서 빠진 항목: ' + dropped.join(' · ') + '. 폴더 범위를 좁히면 더 자세히 분석합니다.', 'form-note'));
    const excluded = Object.entries(summary.excluded || {}).map(([key, value]) =>
      ({'gitignore': '.gitignore', 'excluded-directory': '생성·의존성 폴더', 'git-worktree': 'git 워크트리 사본', 'secret-excluded': '비밀 파일', 'symlink': '링크'}[key] || key) + ' ' + value);
    if (excluded.length) panel.append(node('p', '분석에서 제외: ' + excluded.join(' · '), 'form-note'));
    if (data.graph.nodes.length > data.projection.nodes.length)
      panel.append(node('p', '전체 객체는 아래 선택 목록에서 찾을 수 있습니다.', 'form-note'));
    draw(data.graph, data.projection);
  }

  async function load(action, target = section, values = {}) {
    if (busy) return;
    busy = true;
    choose.disabled = analyze.disabled = true;
    status.textContent = action === 'analyze' ? '선택한 프로젝트를 분석하는 중…' : '프로젝트 지도 확인 중…';
    try {
      const result = await api('/api/project-maps/' + action, {method: 'POST',
        body: JSON.stringify({projectId, section: target, ...values,
          ...(['analyze', 'cache-log'].includes(action) ? {folder: data.folder} : {})})});
      if (disposed) return;
      data = result;
      section = target;
      paint();
      status.textContent = action === 'analyze' ? '프로젝트 지도를 저장했습니다.' :
        action === 'delete-log' ? '로그 캐시를 삭제했습니다.' : '';
    } catch (error) {
      if (!disposed) status.textContent = error.message;
    } finally {
      busy = false;
      choose.disabled = false;
      analyze.disabled = !data.folder;
    }
  }

  choose.addEventListener('click', () => void load('choose'));
  analyze.addEventListener('click', () => void load('analyze', section === 'cache' ? 'files' : section));
  paint();
  void load('view');
  return () => {disposed = true; viewer?.dispose();};
}
