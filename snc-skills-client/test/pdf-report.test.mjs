import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createReportService,renderReport} from '../pdf-report.mjs';
import {reportTemplates} from '../web/report-templates.mjs';
import {buildReport} from '../web/report-view.mjs';

test('each of the six listed PDF layouts has a matching print style',async()=>{
  assert.equal(reportTemplates.length,6);
  assert.equal(new Set(reportTemplates.map(item=>item.id)).size,6);
  const styles=await readFile(new URL('../web/report-print.css',import.meta.url),'utf8');
  for(const {id} of reportTemplates){
    const html=renderReport({kind:'workflow',title:'단계 검증',summary:'',facts:[],sections:[]},id);
    assert.ok(html.includes(`class="report-${id}"`));
    assert.ok(styles.includes(`.report-${id} `));
  }
});

test('PDF preference persists and export safely renders only validated report fields',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-report-test-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let html;
  const options={directory,chooseFile:async()=>path.join(directory,'sample'),print:async source=>{html=source;return Buffer.from('%PDF-sample');}};
  assert.deepEqual(await createReportService(options).preferences(),{template:'brief'});
  await createReportService(options).select('handoff');
  const service=createReportService(options);
  assert.deepEqual(await service.preferences(),{template:'handoff'});
  await assert.rejects(service.select('bad'),/양식/u);
  await assert.rejects(service.export({kind:'bad'}),/문서 정보/u);
  const input={kind:'project',title:'A <script>alert(1)</script>',summary:'프로젝트 테스트',facts:[],sections:[]};
  assert.deepEqual(await service.export(input),{saved:true,template:'handoff'});
  assert.match(html,/class="report-handoff"/u);
  assert.match(html,/&lt;script&gt;/u);
  assert.doesNotMatch(html,/<script>/u);
  assert.equal(await readFile(path.join(directory,'sample.pdf'),'utf8'),'%PDF-sample');
  assert.deepEqual(await createReportService({...options,chooseFile:async()=>null}).export(input),{saved:false});
});

test('project, employee and workflow reports retain configured relationships and history uses the chosen revision',()=>{
  const task={id:'t',revision:2,title:'작업',workflowId:'w',stages:[{name:'검증',status:'done',evidence:'최신 근거'}],
    handoff:{project:{name:'저장된 프로젝트'},employee:{name:'저장된 담당자'},assignment:{stageName:'검증 인계',
      expectedOutput:'이전 배정 결과',prerequisites:[{stageName:'초기 검토',expectedOutput:'초기 검토 기록'}]}}};
  const data={organization:{projects:[{id:'p',name:'프로젝트',stages:[{name:'인계',tasks:[{employeeId:'e',expectedOutput:'산출물'}]}]}],
    employees:[{id:'e',name:'담당자',stages:[{name:'배정',tasks:[{workflowId:'w'}]}]}]},
  workflows:[{id:'w',name:'검토 업무',stages:[{name:'검토',skills:['s']}]}],skills:[{id:'s',name:'검토 스킬'}],
  tasks:[task],events:[{taskId:'t',revision:1,after:{...task,revision:1,stages:[{name:'검증',status:'ready',evidence:'이전 근거'}]}}]};
  assert.match(JSON.stringify(buildReport(data,'project','p')),/담당자.*산출물/u);
  assert.match(JSON.stringify(buildReport(data,'employee','e')),/검토 업무.*참여 프로젝트/u);
  assert.match(JSON.stringify(buildReport(data,'workflow','w')),/검토 스킬.*담당자.*프로젝트/u);
  const result=JSON.stringify(buildReport(data,'task','t',1));
  assert.match(result,/r1.*이전 근거/u);
  assert.match(result,/저장된 프로젝트.*저장된 담당자.*검증 인계.*이전 배정 결과.*초기 검토 기록/u);
  assert.doesNotMatch(result,/최신 근거/u);
});
