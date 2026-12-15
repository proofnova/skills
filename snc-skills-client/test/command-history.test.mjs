import assert from 'node:assert/strict';
import {test} from 'node:test';
import {commandHistoryDetail,commandHistoryRows,workHistoryDetail,workHistoryLifetime,workHistoryRows} from '../command-history.mjs';
import {historyPipeline,historyPipelineGraph} from '../web/history-pipeline.mjs';

const now=Date.UTC(2026,10,30);
const employee={id:'staff-1',name:'도윤'};
const workflow={id:'work-1',name:'검토 업무',stages:[{id:'check',name:'검토',mode:'sequential',skills:['first','last']}]};

test('recent console commands appear from their existing storage with no duplicate or expired history',()=>{
  const route={target:{type:'employee',...employee},pipelines:[workflow],
    assignments:[{assignmentId:'work/item',stageName:'담당 업무',mode:'sequential',businesses:[workflow.name]}]};
  const sessions=[{id:'session',title:'보관된 대화',target:JSON.stringify(route.target)}];
  const command=(id,started,session='session')=>({id,session,started,request:'직원  테스트\n요청',status:'COMPLETED',
    route:JSON.stringify(route),output:'모델 응답',provider:'sample-model'});
  const turns=[command('expired',now-workHistoryLifetime),command('recent',now-100),command('missing',now-10,'removed')];
  const storage={sessions,turns};
  const rows=commandHistoryRows(storage,now);
  assert.deepEqual(rows.map(row=>row.id),['recent']);
  assert.equal(rows[0].title,'직원 테스트 요청');
  assert.deepEqual(rows[0].targets,{project:[],employee:[employee],workflow:[{id:workflow.id,name:workflow.name}]});
  assert.equal(commandHistoryDetail(storage,'recent',now).output,'모델 응답');
  assert.equal(commandHistoryDetail(storage,'expired',now),null);
  assert.equal(turns.length,3);
});

test('a routed command uses the saved project and employee assignments and the saved skill order',()=>{
  const staff={...employee,stages:[{id:'assigned',name:'업무 배정',mode:'sequential',tasks:[{id:'job',workflowId:workflow.id}]}]};
  const project={id:'project-1',name:'프로젝트',stages:[{id:'staff',name:'담당 직원',mode:'parallel',tasks:[{id:'member',employeeId:employee.id}]}]};
  const route={target:{type:'project',id:project.id,name:project.name},history:{target:project,employees:[staff]},pipelines:[workflow]};
  const console={sessions:[{id:'session',title:'프로젝트 명령'}],turns:[{id:'turn',session:'session',
    request:'프로젝트 명령',status:'FAILED',started:now-1,route:JSON.stringify(route),
    context_evidence:JSON.stringify({pipelineSkills:[{id:'first',name:'첫 스킬'},{id:'last',name:'다음 스킬'}]})}]};
  const saved=commandHistoryDetail(console,'turn',now);
  assert.equal(saved.status,'FAILED');
  const configuration={target:saved.project,employees:saved.employees,workflows:saved.workflows,pieces:saved.pieces};
  const model=historyPipeline({kind:'project',configuration});
  const graph=historyPipelineGraph(model,{basis:'skill'});
  const links=graph.projection.edges.map(({from,to})=>[graph.nodes.get(from).name,graph.nodes.get(to).name]);
  assert.deepEqual(links,[['첫 스킬','다음 스킬']]);
});

test('work runs (Codex) appear in 내 업무 기록 with their request, answer and 업무·직원·프로젝트',()=>{
  const console={sessions:[{id:'session',title:'결제 작업',target:JSON.stringify({type:'employee',...employee})}],turns:[]};
  const runs=[
    {id:'run-routed',sessionId:'other',goal:'결제 API 테스트 추가',status:'COMPLETED',started:now-50,summary:'테스트 3개를 추가했습니다.',engine:'codex',
      route:{type:'project',id:'project-1',name:'결제 시스템'}},
    {id:'run-chosen',sessionId:'session',goal:'코드 검토해줘',status:'STOPPED',started:now-10,error:'중지했습니다.',engine:'codex'},
    {id:'run-old',sessionId:'session',goal:'오래된 작업',status:'COMPLETED',started:now-workHistoryLifetime,engine:'codex'},
  ];
  const rows=workHistoryRows(console,runs,now);
  assert.deepEqual(rows.map(row=>[row.id,row.title,row.status]),[['run-routed','결제 API 테스트 추가','COMPLETED'],['run-chosen','코드 검토해줘','CANCELLED']]);
  assert.deepEqual(rows[0].targets.project,[{id:'project-1',name:'결제 시스템'}]);
  assert.deepEqual(rows[1].targets.employee,[employee]);
  const detail=workHistoryDetail(console,runs[0],now);
  assert.deepEqual([detail.request,detail.output,detail.model,detail.sessionTitle],['결제 API 테스트 추가','테스트 3개를 추가했습니다.','Codex','명령 프롬프트']);
  assert.equal(workHistoryDetail(console,runs[2],now),null);
});
