import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT' && fallback !== undefined) return fallback; throw error; }
}
export async function atomicJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await rename(temp, file);
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
}
export function problem(message, status = 400) { return Object.assign(new Error(message), { status }); }
export function textField(value, name, max = 4000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw problem(`${name}을(를) 입력하세요. 최대 ${max}자입니다.`);
  return value.trim();
}
function approvalEvidence(stage, input, completedDesign) {
  const {code, fields} = stage.gate;
  const values = {};
  for (const field of fields) {
    const value = textField(input['gate-' + field.id], field.label, 500);
    if (field.type === 'sha256' && !/^[0-9a-f]{64}$/i.test(value)) throw problem(`${field.label}은 64자리 SHA-256 값이어야 합니다.`);
    if (field.type === 'approval' && value !== `${code} 승인`) throw problem(`승인 확인란에 "${code} 승인"을 입력하세요.`);
    if (field.type === 'zero' && value !== '0') throw problem(`${field.label}이 0일 때만 승인할 수 있습니다.`);
    values[field.id] = field.type === 'sha256' ? value.toLowerCase() : value;
  }
  if (code === 'G6') {
    const identity = value => value.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
    if (identity(values.implementer) === identity(values.verifier)) throw problem('구현자와 독립 검증자는 서로 달라야 합니다.');
    if (completedDesign && values.designSha256 !== completedDesign) throw problem('G3에서 승인한 설계 SHA-256과 일치해야 합니다.', 409);
  }
  return {values, recordedAt: new Date().toISOString()};
}
export function newTask(input, workflow, skills = []) {
  if (!workflow) throw problem('업무를 찾을 수 없습니다.', 404);
  const now = new Date().toISOString();
  return { id: randomUUID(), revision: 1, workflowId: workflow.id, domain: workflow.domain,
    title: textField(input.title, '업무 이름', 160), objective: textField(input.objective, '목표'),
    scope: textField(input.scope, '대상'), acceptance: textField(input.acceptance, '완료 조건'),
    analysis: structuredClone(input.analysis||{guidanceRequired:true,status:'NOT_ANALYZED'}),
    createdAt: now, updatedAt: now, snapshotOrigin: 'captured-at-creation',
    workflowSnapshot: structuredClone(workflow),management:workflow.composition?{coreWorkflowId:workflow.composition.commonWorkflowId,coreExecution:workflow.composition.coreExecution,events:structuredClone(workflow.composition.coreEvents),reviewContract:structuredClone(workflow.composition.reviewContract),execution:'NOT_STARTED'}:undefined,
    skillSnapshot: skills.filter(s => workflow.stages.some(stage => (stage.skills || []).includes(s.id))).map(s => ({ id: s.id, name: s.name,description:s.description,contract:structuredClone(s.contract), sha256: s.sha256, path: `skills/${s.id}/SKILL.md`, content: s.content || null })),
    stages: workflow.stages.map(stage => ({ id: stage.id, name: stage.name, skills: [...(stage.skills || [])],contract:structuredClone(stage.contract),mode:stage.mode, sourceWorkflowId:stage.sourceWorkflowId,sourceStageId:stage.sourceStageId,instanceId:stage.instanceId,phase:stage.phase,status: 'ready', evidence: '', ...(stage.gate ? {gate: structuredClone(stage.gate)} : {}) })) };
}
export function changeTask(task, input, {projectDesignSha256, requireProjectDesign} = {}) {
  if (input.revision !== task.revision) throw problem('다른 창에서 변경되었습니다. 새로고침 후 다시 저장하세요.', 409);
  const stage = task.stages.find(s => s.id === input.stageId);
  if (!stage) throw problem('단계를 찾을 수 없습니다.', 404);
  if (!['ready', 'in_progress', 'done', 'blocked'].includes(input.status)) throw problem('지원하지 않는 상태입니다.');
  const evidence = typeof input.evidence === 'string' ? input.evidence.trim() : '';
  if (evidence.length > 8000) throw problem('근거는 8000자 이내로 작성하세요.');
  if (input.status === 'done' && !evidence) throw problem('완료 근거를 작성하세요.');
  const index = task.stages.indexOf(stage);
  if (['in_progress', 'done'].includes(input.status) && task.stages.slice(0, index).some(s => s.status !== 'done')) throw problem('앞 단계를 완료한 뒤 진행하세요.');
  if (input.status !== 'done' && task.stages.slice(index + 1).some(s => s.status !== 'ready')) throw problem('뒤 단계를 준비 상태로 되돌린 뒤 변경하세요.');
  const changed = { ...stage, status: input.status, evidence };
  if (stage.gate && input.status === 'done') {
    let expectedDesign;
    if (stage.gate.code === 'G6') {
      if (requireProjectDesign && stage.sourceWorkflowId==='snc-methodology-proof' && !stage.instanceId) {
        if (!projectDesignSha256) throw problem('같은 프로젝트 지시의 G3 설계 승인 기록을 확인하세요.',409);
        expectedDesign=projectDesignSha256;
      } else {
        const designs=task.stages.slice(0,index).filter(item=>item.gate?.code==='G3' && item.status==='done');
        const design=designs.findLast(item=>item.instanceId===stage.instanceId) ??
          (stage.sourceWorkflowId==='snc-methodology-proof'?designs.at(-1):undefined);
        expectedDesign=design?.gateEvidence?.values.designSha256;
      }
    }
    changed.gateEvidence = approvalEvidence(stage, input, expectedDesign);
    if (stage.gateEvidence && task.stages.slice(index+1).some(s=>s.status!=='ready') &&
        (evidence !== stage.evidence || JSON.stringify(changed.gateEvidence.values)!==JSON.stringify(stage.gateEvidence.values)))
      throw problem('다음 단계에서 이 승인 근거를 사용 중입니다. 다음 단계를 준비 상태로 되돌린 뒤 다시 승인하세요.',409);
    if (stage.gateEvidence && JSON.stringify(changed.gateEvidence.values)===JSON.stringify(stage.gateEvidence.values))
      changed.gateEvidence=stage.gateEvidence;
  } else if (stage.gate) {
    delete changed.gateEvidence;
  }
  return { ...task, revision: task.revision + 1, updatedAt: new Date().toISOString(),
    stages: task.stages.map(s => s.id === stage.id ? changed : s) };
}
export function preparePrompt(task, workflow, prerequisiteRecords = []) {
  workflow = task.workflowSnapshot || {name:workflow?.name||task.title,stages:task.stages};
  const handoff=task.handoff;
  const assignment=handoff?.assignment;
  const route=assignment ? [
    '저장된 업무 인계',
    [handoff.project?.name,handoff.employee?.name,assignment.stageName,workflow.name].filter(Boolean).join(' → '),
    handoff.request && '기존 지시 원문: '+handoff.request,
    assignment.instruction && '담당 지시: '+assignment.instruction,
    assignment.expectedOutput && '인계 산출물: '+assignment.expectedOutput,
    assignment.acceptance && '배정 완료 기준: '+assignment.acceptance,
    ...(assignment.prerequisites??[]).map(item=>'선행 근거 확인: '+[item.stageName,item.name,item.expectedOutput].filter(Boolean).join(' · ')),
    ...prerequisiteRecords.flatMap(record=>record.stages.filter(stage=>stage.phase !== 'common' && stage.status==='done' && (stage.evidence || stage.gateEvidence)).map(stage=>{
      const values = stage.gate?.fields.map(field=>[field.label,stage.gateEvidence?.values[field.id]]).filter(([,value])=>value) ?? [];
      return `저장된 선행 근거 (${record.title} r${record.revision} · ${stage.name}): ${stage.evidence}${values.map(([label,value])=>`\n   ${label}: ${value}`).join('')}`;
    })),
  ].filter(Boolean).join('\n')+'\n\n' : '';
  const describeGate = stage => stage.gate ? `\n   ${stage.gate.code} 승인 입력: ${stage.gate.fields.map(field=>field.label).join(' · ')}. 실제 검토 근거를 기록하고 승인자가 확인한 뒤 단계 상태를 저장하세요.` : '';
  const management=workflow.composition?`\n\n공통 관리: ${workflow.composition.commonWorkflowId} · ${workflow.composition.coreExecution}\n공통 준비·종료는 최상위 업무에서 한 번 적용하고 다음 사건에서 필요한 검사를 반복합니다.\n${Object.entries(workflow.composition.coreEvents).map(([event,ids])=>`${event}: ${ids.join(', ')}`).join('\n')}\nDesktop Agent는 snc-ui-input-routing 아래의 공통 지원 역량입니다. 실제 연결·실행 근거가 없으면 해당 기능을 실행 성공으로 기록하지 않습니다.\n파이프라인 인스턴스: ${workflow.composition.pipelines.map(p=>`${p.instanceId} = ${p.workflowId}`).join(', ')||'없음'}\n정의 revision: ${workflow.composition.definitionRevision}`:'';
  return `SNC ${workflow.name}\n\n목표: ${task.objective}\n대상·범위: ${task.scope}\n완료 조건: ${task.acceptance}\n\n${route}작업 전 시스템 분석 안내(필수): 변경 전에 대상 시스템을 분석하세요. 파일·심볼·의존 관계는 Graft, API·패키지·설정·자원은 Graphify에 각각 저장합니다. Wiki는 snc-knowledge-wiki가 관리하는 검증 가능한 기술 지식 원문을 조회합니다. 분석은 읽기 전용이며 대상 코드 실행을 대신하지 않습니다.\n분석 기록: ${task.analysis?.id ? `${task.analysis.project} · ${task.analysis.id} · ${task.analysis.at} · ${task.analysis.status}` : '미실행 — 작업 시작 전 분석을 실행하고 현재 소스와의 일치 여부를 확인하세요.'}\n\n캐시 정책: ai-data-bank/policies/cache.json · 응답 TTL 3일, hit 연장 없음 · Wiki 7일 검토 · 지도 파생 캐시 7일 미사용 정리. 모델 호출 전 신원·버전·권한·출력 스키마를 대조하고 부작용·최신성·고위험 응답은 우회하세요. 자동 모델 연결은 미설정이며 미연결 기능의 실행을 주장하지 마세요.\n\n적용 판단: ${workflow.applicability||'공통 준비·검토·전달 확인을 현재 요청 범위에서 수행하고 미연결 기능은 미실행으로 남깁니다.'}\n\n업무 흐름:\n${workflow.stages.map((s, i) => `${i + 1}. ${s.name}: ${(s.skills||[]).map(id => `snc-skills-client/knowledge/skills/${id}/SKILL.md`).join(', ')}${s.contract?`\n   입력: ${s.contract.inputs.join(' · ')}\n   산출물: ${s.contract.outputs.join(' · ')}\n   통과 기준: ${s.contract.checks.join(' · ')}`:''}${describeGate(s)}`).join('\n')}${management}\n\n시작 전 snc-knowledge-recall 조각으로 ai-data-bank의 관련 지식을 확인하고, 결과 제출 후 snc-knowledge-update 조각으로 검증한 공개 지식을 갱신하세요. 현재 저장소 지침을 따르고 확인한 근거와 미검증 항목을 구분하세요. 업무 단계 상태는 실제 결과를 확인한 뒤 기록하세요. 이 요청 준비 자체는 에이전트 실행·배포·push를 수행하지 않습니다.`;
}
