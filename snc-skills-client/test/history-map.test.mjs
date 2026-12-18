import assert from 'node:assert/strict';
import {test} from 'node:test';
import {historyFocus, historyGraph, historyPanel, historySources, historyTargets, savedHistoryGraph, savedHistoryRevision, scopedHistoryTasks} from '../web/history-map.mjs';

const assign = (field, ...ids) => [{tasks: ids.map(id => ({[field]: id}))}];

test('project and employee history follow captured assignments and merge shared nodes', () => {
  const project = {id: 'p', name: '과거 프로젝트', stages: assign('employeeId', 'a', 'b', 'a')};
  const first = {id: 'a', name: '과거 담당자', stages: assign('workflowId', 'work', 'work')};
  const second = {id: 'b', name: '공동 담당자', stages: assign('workflowId', 'work')};
  const skill = {id: 'piece', name: '과거 스킬', sha256: 'past'};
  const workflow = {id: 'work', name: '과거 업무', skills: [skill.id, skill.id]};
  const request = {id: 'request', kind: 'project', targetSnapshot: project, at: '2026-01-01', request: '업무를 준비합니다',
    history: {employees: [first, second], workflows: [workflow], pieces: [skill]}};
  const task = {id: 'task', workflowId: 'work', handoff: {requestId: request.id, project, employee: first}};
  const data = {organization: {projects: [{...project, name: '현재 프로젝트'}], employees: [], requests: [request], events: []},
    workflows: [{id: 'work', name: '현재 업무'}], skills: [{...skill, name: '현재 스킬'}],
    tasks: [task, {id: 'legacy', workflowId: 'work'}]};
  const saved = historySources(data, 'project', project.id)[1];
  const graph = historyGraph('project', saved);
  assert.deepEqual(graph.layers.map(({kind, nodes}) => [kind, nodes.length]),
    [['project', 1], ['employee', 2], ['workflow', 1], ['skill', 1]]);
  assert.equal(graph.edges.length, 5);
  assert.equal(graph.nodes.get('skill:piece').sha256, 'past');
  assert.equal(graph.nodes.get('workflow:work').name, workflow.name);
  assert.deepEqual(historyTargets(data, 'employee').map(item => item.id), ['a', 'b']);
  const worker = historySources(data, 'employee', first.id)[0];
  assert.equal(historyGraph('employee', worker).layers[0].nodes[0].name, first.name);
  assert.deepEqual(scopedHistoryTasks(data.tasks, 'project', project.id), [task]);
  assert.deepEqual(scopedHistoryTasks(data.tasks, 'employee', ''), [task]);
  assert.deepEqual(scopedHistoryTasks(data.tasks, 'employee', second.id), []);
  assert.deepEqual(scopedHistoryTasks(data.tasks, 'workflow', 'work').map(item => item.id), ['task', 'legacy']);
});

test('the selected record revision shows only its actual handoff, workflow and linked skills', () => {
  const task = {id: 'task', revision: 2, workflowId: 'work', workflowSnapshot: {name: '저장한 업무'},
    handoff: {project: {id: 'p', name: '프로젝트'}, employee: {id: 'a', name: '담당 직원'}},
    stages: [{skills: ['new-piece']}], skillSnapshot: [{id: 'new-piece', name: '최신 기록 스킬'}]};
  const after = {...task, revision: 1, stages: [{name: '검토', status: 'ready', skills: ['old-piece']}],
    skillSnapshot: [{id: 'old-piece', name: '기록에 저장된 이름'}]};
  const events = [{taskId: task.id, revision: 1, after}];
  const graph = savedHistoryGraph(savedHistoryRevision(events, task, 1));
  assert.deepEqual(graph.layers.map(layer => layer.nodes.map(node => node.name)),
    [['프로젝트'], ['담당 직원'], ['저장한 업무'], ['기록에 저장된 이름']]);
  assert.deepEqual(graph.edges, [
    {from: 'project:p', to: 'employee:a'}, {from: 'employee:a', to: 'workflow:work'},
    {from: 'workflow:work', to: 'skill:old-piece'},
  ]);
  assert.deepEqual(graph.nodes.get('skill:old-piece').linkedStages, [{name: '검토', status: 'ready'}]);
  assert.deepEqual(savedHistoryGraph({...task, handoff: undefined}).layers.map(layer => layer.kind), ['workflow', 'skill']);
});

test('incomplete older configurations never borrow current skill links', () => {
  const oldProject = {id: 'p', name: '예전 구성', stages: assign('employeeId', 'a')};
  const data = {
    workflows: [{id: 'work', name: '현재 구성', stages: [{skills: ['current-piece']}]}],
    skills: [{id: 'old-piece', name: '현재 카탈로그 이름'}],
    organization: {projects: [], employees: [{id: 'a', name: '현재 이름', stages: assign('workflowId', 'work')}],
      events: [{id: 'event', type: 'project.updated', entityId: 'p', at: '2025-01-01', after: oldProject}]},
  };
  const source = historySources(data, 'project', oldProject.id)[0];
  assert(source.partial);
  assert.deepEqual(historyGraph('project', source).layers.map(layer => layer.nodes.map(node => node.name)),
    [['예전 구성'], ['a'], [], []]);
});

test('a project record shows the saved team and isolates each selected branch through shared work and skills', () => {
  const project = {id: 'p', name: '프로젝트', stages: assign('employeeId', 'a', 'b')};
  const first = {id: 'a', name: '담당 직원', stages: assign('workflowId', 'work')};
  const second = {id: 'b', name: '공동 직원', stages: assign('workflowId', 'work', 'other')};
  const work = {id: 'work', name: '저장한 업무', skills: ['from-command']};
  const other = {id: 'other', name: '연결 업무', skills: ['saved-skill', 'extra-skill']};
  const record = {workflowId: 'work', workflowSnapshot: work, handoff: {requestId: 'request', project, employee: first},
    stages: [{skills: ['saved-skill']}], skillSnapshot: [{id: 'saved-skill', name: '실행 기록 스킬'}]};
  const request = {id: 'request', kind: 'project', targetSnapshot: project,
    history: {employees: [first, second], workflows: [work, other], pieces: [{id: 'extra-skill', name: '추가 스킬'}]}};
  const graph = savedHistoryGraph(record, [request]);
  assert.deepEqual(graph.layers[1].nodes.map(node => node.name), ['담당 직원', '공동 직원']);
  assert.equal(graph.nodes.get('skill:extra-skill').name, '추가 스킬');
  assert(!graph.nodes.has('skill:from-command'));
  assert.equal(graph.partial, false);
  const actual = historyFocus(graph);
  assert.deepEqual([...actual.nodes], ['project:p', 'employee:a', 'workflow:work', 'skill:saved-skill']);
  assert.equal(actual.edges.size, 3);

  const projectFocus = historyFocus(graph, 'project:p');
  assert.equal(projectFocus.nodes.size, graph.nodes.size);
  assert.equal(projectFocus.edges.size, graph.edges.length);
  const staffFocus = historyFocus(graph, 'employee:a');
  assert.deepEqual(staffFocus.nodes, actual.nodes);
  assert(!staffFocus.nodes.has('employee:b'));
  assert(!staffFocus.nodes.has('workflow:other'));
  const workflowFocus = historyFocus(graph, 'workflow:other');
  assert.deepEqual(workflowFocus.nodes, new Set(['project:p','employee:b','workflow:other','skill:saved-skill','skill:extra-skill']));
  assert(![...workflowFocus.edges].some(edge => edge.from === 'workflow:work'));

  const legacy = savedHistoryGraph(record, [{...request, history: undefined,
    assignments: [{employee: first}, {employee: second}], workflowDefinitions: [work, other]}]);
  assert(legacy.partial);
  assert.deepEqual(legacy.layers[1].nodes.map(node => node.name), ['담당 직원', '공동 직원']);
});

test('the selected history scope starts the map and its recorded path at that layer', () => {
  const graph = savedHistoryGraph({workflowId:'w', workflowSnapshot:{name:'업무 이름'},
    handoff:{project:{id:'p',name:'프로젝트 이름'},employee:{id:'e',name:'담당 직원'}},
    stages:[{name:'검토',skills:['skill-a']}]});
  const views = [
    ['project','프로젝트',['project','employee','workflow','skill'],'프로젝트 이름 → 담당 직원 → 업무 이름'],
    ['employee','직원',['employee','workflow','skill'],'담당 직원 → 업무 이름'],
    ['workflow','업무',['workflow','skill'],'업무 이름'],
  ];
  for (const [startKind, heading, layers, path] of views) {
    const html = historyPanel({id:'test-history',title:'이력 지도',graph,startKind,initials:()=> 'WF'});
    assert.deepEqual([...html.matchAll(/data-history-layer="(\w+)"/g)].map(match=>match[1]),layers);
    assert(html.includes(`>${heading} 이력 지도</h2>`));
    assert(html.includes(`<b>${path}</b>`));
  }
});
