import assert from 'node:assert/strict';
import {test} from 'node:test';
import {historyPipeline,historyPipelineCanvas,historyPipelineGraph,pipelineSkillTrail} from '../web/history-pipeline.mjs';

const stage = (id,name,mode,tasks) => ({id,name,mode,tasks});
const assign = (key,...ids) => ids.map((id,i)=>({id:'assignment-'+i,[key]:id}));

test('project and employee snapshots preserve stage order, parallel assignments and repetitions', () => {
  const project = {id:'p',name:'과거 프로젝트',stages:[
    stage('analysis','영향 분석','parallel',assign('employeeId','a','b')),
    stage('release','검증','sequential',assign('employeeId','a')),
  ]};
  const first = {id:'a',name:'도윤',stages:[stage('work','담당 업무','sequential',assign('workflowId','w','v','w'))]};
  const second = {id:'b',name:'시우',stages:[]};
  const work = {id:'w',name:'코드 업무'}, linked = {id:'v',name:'개발 업무'};
  const request = {id:'req',kind:'project',targetSnapshot:project,workflowDefinitions:[work,linked],
    history:{employees:[first,second],workflows:[work,linked]}};
  const record = {id:'r',title:'연결 작업',workflowId:'w',handoff:{requestId:request.id,project,employee:first},stages:[{status:'done'},{status:'ready'}]};
  const projectPipeline = historyPipeline({kind:'project',record,requests:[request]});
  assert.deepEqual(projectPipeline.rows.map(row=>[row.name,row.mode]),[['영향 분석','parallel'],['검증','sequential']]);
  assert.deepEqual(projectPipeline.rows.flatMap(row=>row.items).map(item=>[item.name,item.position,item.total]),[
    ['도윤',1,2],['시우',1,1],['도윤',2,2],
  ]);
  assert.deepEqual(projectPipeline.linkedRecord,{title:'연결 작업',done:1,total:2});
  const employeePipeline = historyPipeline({kind:'employee',targetId:'a',record,requests:[request]});
  assert.deepEqual(employeePipeline.rows[0].items.map(item=>[item.name,item.position,item.total]),[
    ['코드 업무',1,2],['개발 업무',1,1],['코드 업무',2,2],
  ]);
  const graph = historyPipelineGraph(projectPipeline);
  const html = historyPipelineCanvas(projectPipeline,graph,'project-map');
  assert.match(html, /data-pipeline-mode="parallel"/);
  assert.match(html, /반복 2\/2/);
  assert.deepEqual(graph.edges.filter(edge=>edge.type==='backbone').map(({from,to})=>[from,to]),
    [['root','stage:0'],['stage:0','stage:1']]);
  assert.deepEqual(graph.edges.filter(edge=>edge.type==='step'&&edge.from==='stage:0').map(edge=>edge.to),
    ['item:0:0','item:0:1']);
});

test('workflow snapshots keep skill order and repeated instances, and only show changes through the selected revision', () => {
  const stages = [
    {id:'prepare',name:'준비',skills:['a','b'],mode:'sequential',status:'done',evidence:'<근거>'},
    {id:'i1/check',name:'검토 업무 · 검증',skills:['b','c'],mode:'sequential',status:'ready',sourceWorkflowId:'review',instanceId:'i1/'},
    {id:'i2/check',name:'검토 업무 · 검증',skills:['b','c'],mode:'parallel',status:'ready',sourceWorkflowId:'review',instanceId:'i2/'},
  ];
  const workflowSnapshot = {name:'코드 업무',stages,composition:{definitions:[{id:'review',name:'검토 업무'}]}};
  const record = {id:'r',revision:2,workflowId:'code',stages,workflowSnapshot,management:{events:{RESULT_SUBMITTED:['b']}},
    skillSnapshot:[{id:'a',name:'공통'},{id:'b',name:'검토'},{id:'c',name:'확인'}]};
  const event = (revision,after) => ({taskId:'r',revision,at:'2026-11-30T00:00:00.000Z',after:{stages:after}});
  const old = stages.map(row=>({...row,status:'ready',evidence:''}));
  const model = historyPipeline({kind:'workflow',record,events:[event(1,old),event(2,stages),event(3,old)]});
  assert.deepEqual(model.rows.map(row=>row.items.map(item=>item.id)),[['a','b'],['b','c'],['b','c']]);
  assert.deepEqual(model.rows.flatMap(row=>row.items).filter(item=>item.id==='b').map(item=>[item.position,item.total]),[[1,3],[2,3],[3,3]]);
  assert.deepEqual(model.rows.filter(row=>row.instance).map(({instance})=>[instance.id,instance.position,instance.total]),[['i1/',1,2],['i2/',2,2]]);
  assert.deepEqual(model.rows[0].changes.map(change=>change.revision),[2]);
  assert.deepEqual(model.progress.map(change=>[change.revision,change.name,change.status]),[[2,'준비','done']]);
  assert.equal(model.rows[0].status,'done');
  assert.deepEqual(model.triggers,[{name:'결과 제출',skills:['검토']}]);
  const graph = historyPipelineGraph(model);
  assert.equal(graph.nodes.get('stage:0').evidence,'<근거>');
  assert(graph.edges.some(edge=>edge.from==='item:0:0'&&edge.to==='item:0:1'));
  assert.equal(graph.nodes.get('item:0:1').id,graph.nodes.get('item:2:0').id);
  const missingHistory = historyPipeline({kind:'workflow',record,events:[event(2,stages)]});
  assert.equal(missingHistory.rows[0].changes.length,0);
});

test('contextual workflows use saved expanded stages or legacy references at the saved insertion points', () => {
  const employee = {id:'a',name:'도윤',stages:[]};
  const branch = {id:'other',name:'테스트 업무',stages:[
    stage('business','테스트 단계','sequential',[{pieceId:'s'},{workflowId:'child'},{pieceId:'s'}]),
  ],pipelines:[{workflowId:'child',afterStageId:'start'},{workflowId:'child',afterStageId:'business'}]};
  const request = {id:'req',kind:'employee',targetSnapshot:employee,assignments:[],
    workflowDefinitions:[branch,{id:'child',name:'검토 업무'}]};
  const record = {workflowId:'w',stages:[],handoff:{requestId:'req',employee}};
  const legacy = historyPipeline({kind:'workflow',targetId:'other',record,requests:[request]});
  assert.deepEqual(legacy.rows.map(row=>row.items.map(item=>item.id)),[['child'],['s','child','s'],['child']]);
  assert(legacy.rows.every(row=>row.status===undefined));
  const captured = {...request,history:{employees:[employee],workflows:[{id:'other',name:branch.name,skills:['s'],
    workflowNames:{unassigned:'오래된 업무'},stages:[
      {id:'a/',name:'오래된 업무 · 확인',mode:'sequential',skills:['s'],sourceWorkflowId:'unassigned',instanceId:'saved/'},
    ]}]}};
  const model = historyPipeline({kind:'workflow',targetId:'other',record,requests:[captured]});
  assert.equal(model.rows[0].name,'확인');
  assert.equal(model.rows[0].instance.name,'오래된 업무');
});

test('project flow shows each employee, their assigned workflow occurrences and the corresponding skills together', () => {
  const project={id:'p',name:'프로젝트',stages:[stage('plan','분석','parallel',assign('employeeId','a','b'))]};
  const first={id:'a',name:'유진',stages:[stage('assigned','담당 업무','sequential',assign('workflowId','erp','erp'))]};
  const second={id:'b',name:'시우',stages:[stage('assigned','담당 업무','sequential',assign('workflowId','code'))]};
  const erp={id:'erp',name:'ERP 업무',skills:['shared','reconcile'],stages:[
    {name:'분석',skills:['reconcile','shared']},{name:'검증',skills:['reconcile']},
  ]};
  const code={id:'code',name:'코드 업무',stages:[{name:'검토',skills:['shared','review']}]};
  const source={target:project,employees:[first,second],workflows:[erp,code],pieces:[{id:'reconcile',name:'대사 확인'}]};
  const model=historyPipeline({kind:'project',configuration:source});
  const graph=historyPipelineGraph(model);
  const [a,b]=graph.columns[0].items;
  assert.deepEqual(a.workflows.map(work=>[work.name,work.position,work.total]),[['ERP 업무',1,2],['ERP 업무',2,2]]);
  assert.deepEqual(a.workflows[0].skills.map(skill=>skill.name),['대사 확인','shared']);
  assert.deepEqual(a.workflows[0].skills[0].skillPositions.map(item=>item.stage),['분석','검증']);
  assert.deepEqual(b.workflows[0].skills.map(skill=>skill.id),['shared','review']);
  assert.notEqual(a.workflows[0].skills[1].key,b.workflows[0].skills[0].key);
  assert(graph.edges.some(edge=>edge.type==='assignment'&&edge.from===a.key&&edge.to===a.workflows[1].key));
  assert(graph.edges.some(edge=>edge.type==='project-skill'&&edge.from===a.workflows[1].key&&edge.to===a.workflows[1].skills[0].key));
  const html=historyPipelineCanvas(model,graph,'project-map');
  assert.match(html,/aria-label="ERP 업무 스킬"/);
  assert.match(html,/data-pipeline-ref="skill:reconcile"/);
});

test('skill sequence distinguishes repeated occurrences, skips supporting branches, and leaves parallel skills unnumbered', () => {
  const sequential={id:'seq',name:'순차 작업',mode:'sequential',skills:['a','support','b','a'],
    tasks:[{pieceId:'a',supportSkills:['support']},{pieceId:'b'}]};
  const parallel={id:'parallel',name:'독립 검사',mode:'parallel',skills:['b','c']};
  const record={id:'record',revision:1,workflowId:'code',stages:[sequential,parallel],
    workflowSnapshot:{name:'코드 업무',stages:[sequential,parallel]}};
  const model=historyPipeline({kind:'workflow',record});
  const graph=historyPipelineGraph(model);
  const route=pipelineSkillTrail(graph,'item:0:2');
  assert.deepEqual(route.nodes.map(node=>[node.id,node.order,node.key]),[
    ['a',1,'item:0:0'],['b',2,'item:0:2'],['a',3,'item:0:3'],
  ]);
  assert.equal(pipelineSkillTrail(graph,'item:0:1'),null);
  const together=pipelineSkillTrail(graph,'item:1:0');
  assert.equal(together.mode,'parallel');
  assert.deepEqual(together.nodes.map(node=>node.order),[undefined,undefined]);
  assert(!graph.edges.some(edge=>edge.from==='item:1:0'&&edge.to==='item:1:1'));
  assert.match(historyPipelineCanvas(model,graph,'skill-sequence'),/data-skill-order="2"/);
});

test('skill basis expands the saved skill occurrences for project and employee scopes', () => {
  const employee={id:'a',name:'시우',stages:[stage('assigned','담당 업무','sequential',assign('workflowId','code'))]};
  const project={id:'p',name:'연계 프로젝트',stages:[stage('plan','배정','sequential',assign('employeeId','a'))]};
  const workflow={id:'code',name:'코드 업무',stages:[
    {id:'one',name:'분석',mode:'sequential',skills:['a','b','a']},
    {id:'two',name:'처리',mode:'sequential',skills:['c','b']},
    {id:'three',name:'검증',mode:'parallel',skills:['d','e']},
  ]};
  const source={employees:[employee],workflows:[workflow]};
  for(const [kind,target] of [['project',project],['employee',employee]]){
    const model=historyPipeline({kind,configuration:{...source,target}});
    const map=historyPipelineGraph(model,{basis:'skill'});
    const scope=map.columns[0].items[0];
    const work=scope.workflows?.[0]??scope;
    const [[a,b,again],[c],parallel]=work.skillGroups.map(group=>group.items);
    assert.deepEqual(work.skills.map(skill=>skill.id),['a','b','a','c','b','d','e']);
    assert.deepEqual([a,again].map(skill=>[skill.order,skill.position,skill.total]),[[1,1,2],[3,2,2]]);
    assert(map.edges.some(edge=>edge.type==='skill-step'&&edge.from===a.key&&edge.to===b.key));
    assert(map.edges.some(edge=>edge.type==='skill-handoff'&&edge.from===again.key&&edge.to===c.key));
    assert(parallel.every(skill=>skill.order===undefined));
    assert(!map.edges.some(edge=>edge.from===parallel[0].key&&edge.to===parallel[1].key));
    const html=historyPipelineCanvas(model,map,'ordered');
    assert.match(html,/1단계 · 분석 · 순차/);
    assert.deepEqual(new Set([...html.matchAll(/data-pipeline-kind="([^"]+)"/g)].map(([,type])=>type)),new Set(['skill']));
    assert(map.projection.edges.every(edge=>map.nodes.get(edge.from).kind==='skill'&&map.nodes.get(edge.to).kind==='skill'));
  }
});

test('project bases retain employee phases, ordered workflows and parallel groups without rendering other object types', () => {
  const first={id:'a',name:'도윤',stages:[
    stage('check','검토','parallel',assign('workflowId','review','verify')),
    stage('work','작업','sequential',assign('workflowId','code','verify','code')),
  ]};
  const second={id:'b',name:'시우',stages:[stage('check','검토','sequential',assign('workflowId','review'))]};
  const project={id:'p',name:'프로젝트',stages:[
    stage('empty','미배정','sequential',[]),
    stage('assign','배정','parallel',assign('employeeId','a','b')),
  ]};
  const configuration={target:project,employees:[first,second],workflows:['code','review','verify'].map(id=>({id,name:id}))};
  const model=historyPipeline({kind:'project',configuration});
  for(const basis of ['employee','workflow']){
    const graph=historyPipelineGraph(model,{basis});
    const html=historyPipelineCanvas(model,graph,'basis-map');
    assert.deepEqual(new Set([...html.matchAll(/data-pipeline-kind="([^"]+)"/g)].map(([,type])=>type)),new Set([basis]));
    assert.doesNotMatch(html,/미배정/);
    assert.match(html,/data-pipeline-stage="assign" data-pipeline-mode="parallel"/);
    assert.doesNotMatch(html,/<h[34]>|<small>/);
    assert.deepEqual(graph.projection.edges.map(({from,to})=>[graph.nodes.get(from).id,graph.nodes.get(to).id]),
      basis==='workflow'?[['code','verify'],['verify','code']]:[]);
  }
});

test('all shows only real objects and links the scope through the saved serial and parallel paths', () => {
  const project={id:'p',name:'프로젝트',stages:[stage('start','숨긴 단계 이름','parallel',assign('employeeId','a','b'))]};
  const first={id:'a',name:'도윤',stages:[stage('work','담당 업무','sequential',assign('workflowId','w','w'))]};
  const second={id:'b',name:'시우',stages:[]};
  const workflow={id:'w',name:'코드 업무',stages:[{id:'review',name:'내부 검토',mode:'sequential',skills:['s','t','s']}]};
  const model=historyPipeline({kind:'project',configuration:{target:project,employees:[first,second],workflows:[workflow]}});
  const graph=historyPipelineGraph(model,{basis:'all'});
  const html=historyPipelineCanvas(model,graph,'all');
  assert.deepEqual(new Set([...html.matchAll(/data-pipeline-kind="([^"]+)"/g)].map(([,type])=>type)),
    new Set(['project','employee','workflow','skill']));
  assert.doesNotMatch(html,/<h[34]>|<small>|<p>/);
  assert(graph.projection.edges.every(edge=>[edge.from,edge.to].every(key=>graph.nodes.get(key).kind!=='stage')));
  assert.deepEqual(graph.projection.edges.filter(edge=>edge.from==='root').map(edge=>graph.nodes.get(edge.to).name),['도윤','시우']);
  assert.deepEqual(graph.projection.edges.filter(edge=>edge.type==='step').map(({from,to})=>[graph.nodes.get(from).order,graph.nodes.get(to).order]),[[1,2]]);
  assert.deepEqual([...html.matchAll(/data-skill-order="(\d+)"/g)].map(([,order])=>Number(order)),[1,2,3,1,2,3]);
  const skillMarks=[...html.matchAll(/data-pipeline-kind="skill"[^>]*>\s*<svg[^>]*><circle[^>]*\/><text[^>]*>([^<]+)<\/text>/g)]
    .map(([,mark])=>mark);
  assert.deepEqual(skillMarks,['S','T','S','S','T','S']);
  assert.doesNotMatch(html,/<text[^>]+>\d+<\/text>/);
  assert.doesNotMatch(html,/history-named-skill-track/);
});

test('older handoffs use recorded stage order for repeated skills without inventing a wider assignment', () => {
  const record={workflowId:'w',handoff:{project:{id:'p',name:'프로젝트'},employee:{id:'a',name:'도윤'}},
    workflowSnapshot:{name:'코드 업무'},
    stages:[{id:'first',name:'준비',mode:'sequential',skills:['s','t','s']}]};
  for(const kind of ['project','employee']){
    const model=historyPipeline({kind,record});
    const graph=historyPipelineGraph(model,{basis:'skill'});
    const html=historyPipelineCanvas(model,graph,'older-record');
    assert.match(html,/기록된 배정/);
    assert.deepEqual([...html.matchAll(/data-pipeline-ref="([^"]+)"/g)].map(([,ref])=>ref),['skill:s','skill:t','skill:s']);
    assert.deepEqual(graph.projection.edges.map(({from,to})=>[graph.nodes.get(from).order,graph.nodes.get(to).order]),[[1,2],[2,3]]);
  }
});

test('the all and skill views follow saved handoffs and branches while support stays off the main path', () => {
  const stages=[
    {id:'prepare',name:'준비',mode:'sequential',skills:['s','helper','t','old-helper'],supportSkills:['old-helper'],
      tasks:[{pieceId:'s',supportSkills:['helper']},{pieceId:'t'}],contract:{handoffStageId:'fork'}},
    {id:'separate',name:'독립 단계',mode:'sequential',skills:['other'],contract:{handoffStageId:null}},
    {id:'fork',name:'병렬 검증',mode:'parallel',skills:['a','b'],contract:{handoffStageId:'finish'}},
    {id:'finish',name:'종료',mode:'sequential',skills:['s'],contract:{handoffStageId:null}},
  ];
  const workflow={id:'w',name:'검증 업무',stages};
  const employee={id:'e',name:'도윤',stages:[stage('assign','배정','sequential',assign('workflowId','w'))]};
  const project={id:'p',name:'프로젝트',stages:[stage('team','조직','parallel',assign('employeeId','e'))]};
  const pieces=[{id:'s',name:'스킬 원문 이해'},{id:'a',name:'병렬 검사 A'},{id:'b',name:'병렬 검사 B'}];
  for (const [kind,target] of [['project',project],['employee',employee],['workflow',workflow]]) {
    const model=historyPipeline({kind,configuration:{target,employees:[employee],workflows:[workflow],pieces}});
    for(const basis of ['all','skill']){
      const graph=historyPipelineGraph(model,{basis});
      const html=historyPipelineCanvas(model,graph,'named-skills');
      const links=graph.projection.edges.map(({from,to,type})=>[
        graph.nodes.get(from).id,graph.nodes.get(to).id,type,
      ]);
      assert.deepEqual(links.filter(([, ,type])=>type==='skill-handoff'),[
        ['t','a','skill-handoff'],['t','b','skill-handoff'],['a','s','skill-handoff'],['b','s','skill-handoff'],
      ]);
      assert.deepEqual(links.filter(([, ,type])=>type==='skill-support'),[['s','helper','skill-support']]);
      assert(links.some(([from,to])=>from==='s'&&to==='t'));
      assert(!links.some(([from,to])=>from==='a'&&to==='b'));
      assert(!links.some(([,to,type])=>['a','b','helper'].includes(to)&&['scope-link','scope-support','project-skill'].includes(type)));
      assert.equal([...html.matchAll(/<strong>스킬 원문 이해<\/strong>/g)].length,2);
      assert.match(html,/<strong>병렬 검사 A<\/strong>/);
    }
  }
});

test('the skill basis continues into the next assigned workflow only when the assignment is sequential', () => {
  const works=['w','x'].map(id=>({id,name:id,stages:[
    {id:'end',name:'업무 단계',mode:'sequential',skills:[id+'-start',id+'-end']},
  ]}));
  for (const mode of ['sequential','parallel']) {
    const employee={id:'e',name:'담당 직원',stages:[stage('assign','배정',mode,assign('workflowId','w','x'))]};
    const project={id:'p',name:'프로젝트',stages:[stage('team','조직','parallel',assign('employeeId','e'))]};
    for (const [kind,target] of [['employee',employee],['project',project]]) {
      const model=historyPipeline({kind,configuration:{target,employees:[employee],workflows:works}});
      const graph=historyPipelineGraph(model,{basis:'skill'});
      const links=graph.projection.edges.filter(edge=>edge.type==='skill-work-handoff')
        .map(({from,to})=>[graph.nodes.get(from).id,graph.nodes.get(to).id]);
      assert.deepEqual(links,mode==='sequential' ? [['w-end','x-start']] : []);
    }
  }
});
