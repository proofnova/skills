import {reportTemplates} from './report-templates.mjs';

const esc = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const field = (label,value)=>({label,value:Array.isArray(value)?value.filter(Boolean).join('\n'):String(value??'')});
const fields = (...values)=>values.filter(item=>item.value.trim());
const row = (title,...values)=>({title,fields:fields(...values)});
const section = (heading,rows)=>({heading,rows});
const numberOf = (value,unit)=>`${value}${unit}`;

export function reportButton(kind,id,revision = '') {
  return `<button type="button" class="button secondary" data-report-kind="${esc(kind)}" data-report-id="${esc(id)}" data-report-revision="${esc(revision)}">PDF 저장</button>`;
}

export function reportSettings() {
  return `<section class="settings-card pdf-settings"><h2>PDF 양식</h2><p>선택한 양식은 프로젝트, 직원, 업무 흐름과 이력 PDF에 적용됩니다.</p><fieldset><legend class="sr-only">PDF 양식 선택</legend><div class="pdf-template-grid">${reportTemplates.map(template=>`<label class="pdf-template-option"><img src="/assets/report-${template.id}.png" width="330" height="467" alt=""><span class="pdf-template-caption"><input type="radio" name="report-template" value="${template.id}" disabled><strong>${template.name}</strong><small>${template.description}</small></span></label>`).join('')}</div></fieldset><p class="pdf-template-status" role="status"></p></section>`;
}

export async function mountReportSettings(container,api) {
  if (!container) return;
  const radios = [...container.querySelectorAll('input[type=radio]')];
  const status = container.querySelector('.pdf-template-status');
  let selected;
  function setSelection(value) {
    selected = value;
    for (const radio of radios) radio.checked = radio.value === value;
  }
  try { setSelection((await api('/api/local-report/preferences')).template); }
  catch (error) { status.textContent = error.message; return; }
  for (const radio of radios) radio.disabled = false;
  container.addEventListener('change',async event=>{
    const choice = event.target;
    if (!radios.includes(choice)) return;
    for (const radio of radios) radio.disabled = true;
    status.textContent = 'PDF 양식을 저장하는 중…';
    try {
      const result = await api('/api/local-report/preferences',{method:'POST',body:JSON.stringify({template:choice.value})});
      setSelection(result.template);
      status.textContent = `저장된 PDF 양식 · ${reportTemplates.find(item=>item.id===result.template)?.name ?? '기본 양식'}`;
    } catch (error) {
      setSelection(selected);
      status.textContent = error.message;
    } finally { for (const radio of radios) radio.disabled = false; }
  });
}

export function buildReport(data,kind,id,revision) {
  const {projects = [],employees = []} = data.organization ?? {};
  const {workflows = [],skills = [],tasks = [],events = []} = data;
  const find = (items,id)=>items.find(item=>item.id===id);
  const name = (items,id)=>find(items,id)?.name ?? id;
  const mentions = (entity,key,id)=>entity.stages.some(stage=>stage.tasks.some(task=>task[key]===id));
  const projectNames = people=>projects.filter(project=>people.some(person=>mentions(project,'employeeId',person.id))).map(project=>project.name);
  const stageFields = stage=>fields(field('연결 스킬',(stage.skills??[]).map(id=>name(skills,id))),field('입력 조건',stage.contract?.inputs),
    field('산출물',stage.contract?.outputs),field('완료 기준',stage.contract?.checks),field('승인 관문',stage.gate?.code),
    ...(stage.gate?.fields??[]).map(item=>field(item.label,stage.gateEvidence?.values[item.id])),
    field('승인 기록 시각',stage.gateEvidence?.recordedAt));

  if (kind === 'project' || kind === 'employee') {
    const entity = find(kind==='project'?projects:employees,id);
    if (!entity) throw new Error('PDF로 저장할 대상을 찾을 수 없습니다.');
    const project = kind === 'project';
    const stages = entity.stages;
    const assignments = stages.flatMap(stage=>stage.tasks);
    const linked = project ? [...new Set(assignments.map(task=>name(employees,task.employeeId)))] : projectNames([entity]);
    const sections = stages.map(stage=>section(stage.name,[row(stage.mode==='parallel'?'병렬 배정':'순차 배정'),...stage.tasks.map(task=>{
      const target = project ? find(employees,task.employeeId) : find(workflows,task.workflowId);
      return row(target?.name ?? task.employeeId ?? task.workflowId,field('역할',target?.role),field('담당 지시',task.instruction),field('인계 산출물',task.expectedOutput),field('완료 기준',task.acceptance),field('업무 설명',project?null:target?.description));
    })]));
    if (linked.length) sections.push(section(project?'연결된 직원':'참여 프로젝트',linked.map(title=>row(title))));
    return {kind,title:entity.name,summary:entity.description??'',facts:fields(field('역할',entity.role),field('단계',numberOf(stages.length,'단계')),field('배정',numberOf(assignments.length,'건'))),sections};
  }
  if (kind === 'workflow') {
    const flow = find(workflows,id);
    if (!flow) throw new Error('PDF로 저장할 업무를 찾을 수 없습니다.');
    const stages = flow.resolvedStages ?? flow.stages;
    const assigned = employees.filter(person=>mentions(person,'workflowId',id));
    const sections = [section('업무 단계',stages.map(stage=>row(stage.name,...stageFields(stage))))];
    const related = fields(field('직원',assigned.map(person=>person.name)),field('프로젝트',projectNames(assigned)));
    if (related.length) sections.push(section('연결된 담당과 프로젝트',[row('등록된 배정',...related)]));
    return {kind,title:flow.name,summary:flow.description??'',facts:fields(field('단계',numberOf(stages.length,'단계')),
      field('연결 스킬',numberOf(new Set(stages.flatMap(stage=>stage.skills??[])).size,'개')),field('배정 직원',numberOf(assigned.length,'명'))),sections};
  }
  const current = find(tasks,id);
  const task = current?.revision===revision || !revision ? current : events.find(event=>event.taskId===id&&event.revision===revision)?.after;
  if (!task || kind!=='task') throw new Error('선택한 업무 기록을 찾을 수 없습니다.');
  const status = {ready:'준비',in_progress:'진행 중',done:'완료',blocked:'차단'};
  const sections = [section('범위와 기준',[row('업무 조건',field('대상·범위',task.scope),field('완료 조건',task.acceptance))]),
    section('단계별 상태와 근거',task.stages.map(stage=>row(stage.name,field('상태',status[stage.status]??stage.status),field('검증 근거',stage.evidence),...stageFields(stage))))];
  if (task.handoff) {
    const {project,employee,assignment}=task.handoff;
    const route=fields(field('프로젝트',project?.name),field('직원',employee?.name),field('단계',assignment?.stageName),
      field('담당 지시',assignment?.instruction),field('인계 산출물',assignment?.expectedOutput),field('배정 완료 기준',assignment?.acceptance),
      field('선행 근거',assignment?.prerequisites?.map(item=>[item.stageName,item.name,item.expectedOutput].filter(Boolean).join(' · '))));
    if(route.length)sections.unshift(section('저장된 배정',[row('업무 인계',...route)]));
  }
  return {kind,title:task.title,summary:task.objective??'',facts:fields(field('업무',name(workflows,task.workflowId)),field('이력 버전',`r${task.revision}`),
    field('완료 단계',`${task.stages.filter(stage=>stage.status==='done').length} / ${task.stages.length}`)),sections};
}
