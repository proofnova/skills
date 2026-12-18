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

test('a report renders without a save dialog in the chosen template (for Codex), cancelling saves nothing, one export at a time',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-pdf-render-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const printed=[];
  const service=createReportService({directory,chooseFile:async()=>null,print:async html=>{ printed.push(html); return Buffer.from('%PDF-1.7'); }});
  const report={kind:'document',title:'월간 <보고>',summary:'요약',facts:[{label:'건수',value:'3'}],sections:[{heading:'결과',rows:[{title:'항목',fields:[{label:'상태',value:'완료'}]}]}]};
  for (const template of ['brief','technical','formal']) {
    await service.select(template);
    const {bytes,template:used}=await service.render(report);
    assert.equal(used,template);
    assert.equal(bytes.toString(),'%PDF-1.7');
    assert.ok(printed.at(-1).includes(`<body class="report-${template}">`));
    assert.match(printed.at(-1),/문서 · <time>/u);
    assert.ok(printed.at(-1).includes('월간 &lt;보고&gt;'),'text is escaped');
  }
  await assert.rejects(service.select('nope'),/PDF 양식/u);
  // The save dialog cancelled: nothing printed or saved.
  const before=printed.length;
  assert.deepEqual(await service.export(report),{saved:false});
  assert.equal(printed.length,before);
  // A second export while one is printing is refused; the first one is saved in the chosen template.
  const saving=createReportService({directory,chooseFile:async()=>path.join(directory,'a'),print:async()=>{ await new Promise(resolve=>setTimeout(resolve,200)); return Buffer.from('%PDF'); }});
  const first=saving.export(report);
  await assert.rejects(saving.export(report),/다른 PDF를 저장하는 중/u);
  assert.deepEqual(await first,{saved:true,template:'formal'});
  assert.equal((await readFile(path.join(directory,'a.pdf'))).toString(),'%PDF','.pdf is added to a name without it');
  await assert.rejects(service.render({kind:'unknown',title:'x'}),/PDF로 저장할 문서 정보/u);
});
