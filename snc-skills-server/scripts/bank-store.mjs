import { mkdir, copyFile } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import path from 'node:path';
import { readJson, newTask, changeTask, problem } from './model.mjs';
import {methodologyProjectId} from './organization-defaults.mjs';

import {readSkill} from './skill-source.mjs';
import {stateRecord} from "./state-record.mjs";

const isMethodologyProjectTask = task => task.handoff?.project?.id === methodologyProjectId && task.handoff.assignment;
const isCompleted = task => task?.stages.length && task.stages.every(stage=>stage.status === 'done');
const sameRequest = (task, other) => isMethodologyProjectTask(other) && task.handoff.requestId === other.handoff.requestId;
const isActive = task => task.stages.some(stage=>['in_progress','done'].includes(stage.status));
const acceptedPrerequisite = (task, assignmentId) => task.handoff.prerequisiteRecords?.some(record=>record.assignmentId===assignmentId);

export function methodologyPrerequisites(task, tasks) {
  if (!isMethodologyProjectTask(task)) return [];
  if (task.handoff.prerequisiteRecords) return task.handoff.prerequisiteRecords;
  const assignments = new Map(tasks.filter(other=>sameRequest(task, other)).map(other=>[other.handoff.assignment.id,other]));
  const ordered = new Map(), visited = new Set([task.handoff.assignment.id]);
  function collect(item) {
    if (item.handoff.prerequisiteRecords) {
      for (const reference of item.handoff.prerequisiteRecords) ordered.set(reference.assignmentId,reference);
      return;
    }
    for (const {id} of item.handoff.assignment.prerequisites ?? []) {
      if (visited.has(id)||ordered.has(id)) continue;
      visited.add(id);
      const predecessor = assignments.get(id);
      if (!isCompleted(predecessor)) continue;
      collect(predecessor);
      const {title,revision,workflowId,stages}=predecessor;
      ordered.set(id,{assignmentId:id,taskId:predecessor.id,title,revision,workflowId,
        stages:stages.filter(stage=>stage.phase!=='common').map(({name,sourceWorkflowId,evidence,gate,gateEvidence,status})=>
          ({name,sourceWorkflowId,evidence,gate,gateEvidence,status}))});
    }
  }
  collect(task);
  return [...ordered.values()];
}

export async function createBankStore({ root, bank, state, records, skillsRoot }) {
  const runtime = state || path.join(bank, 'runtime');
  const skills = (await readJson(path.join(root, 'config/catalog.json'))).skills;
  if (!records) {
    await mkdir(path.join(bank, 'registry'), { recursive: true });
    await mkdir(runtime, { recursive: true });
    for (const name of ['catalog.json', 'domains.json']) await copyFile(path.join(root, 'config', name), path.join(bank, 'registry', name));
    if(!await readJson(path.join(bank,'registry/workflows.json'),null))await copyFile(path.join(root,'config/workflows.json'),path.join(bank,'registry/workflows.json'));
  }
  const file = path.join(runtime, 'state.json');
  const record = await stateRecord(file,path.join(runtime,'state.lock'),'다른 프로세스가 저장 중입니다. 잠시 후 다시 저장하세요.',records,'tasks');
  const get = () => record.read({ schemaVersion: 2, tasks: [], events: [] });
  // Migrate the old local store without deleting or inventing historical events.
  if (!state && !records) {
    const existing = await readJson(file, null);
    if (!existing) {
      const legacy = await readJson(path.join(root, '.local/tasks.json'), { tasks: [] });
      if (legacy.tasks.length) await record.write({ schemaVersion: 2, tasks: legacy.tasks.map(t => ({ ...t, snapshotOrigin: 'legacy-stage-state', workflowSnapshot: null })), events: [], migratedAt: new Date().toISOString() });
    }
  }
  const mutate = async (type, callback) => {
    const unlock = await record.lock();
    try {
      const all = await get(); const task = callback(all);
      const event = { id: randomUUID(), taskId: task.id, revision: task.revision, type, at: new Date().toISOString(), after: structuredClone(task) };
      all.events ||= []; all.events.push(event); all.schemaVersion = 2;
      await record.write(all);
      return { task, event };
    } finally { await unlock(); }
  };
  return { file, runtime, get,
    create: async (input, flow, handoff) => {
      const snapshots=await Promise.all(skills.filter(s=>flow?.stages.some(stage=>(stage.skills||[]).includes(s.id))).map(async s=>{const bytes=await readSkill(skillsRoot,s.id);if(createHash('sha256').update(bytes).digest('hex')!==s.sha256)throw problem('스킬 원문이 변경되었습니다. 카탈로그를 갱신하고 재시작하세요.',409);return {...s,content:bytes.toString('utf8')};}));
      return mutate('task.created', all => {
        const task = newTask(input, flow, snapshots);
        if(handoff) task.handoff=structuredClone(handoff);
        if(isMethodologyProjectTask(task) && all.tasks.some(other=>sameRequest(task,other) &&
            (other.handoff.assignment.id===task.handoff.assignment.id || acceptedPrerequisite(other,task.handoff.assignment.id))))
          throw problem('이 프로젝트 지시에 이미 준비한 배정 업무가 있습니다. 업무 이력에서 해당 업무를 이어 진행하세요.', 409);
        all.tasks.unshift(task);
        return task;
      });
    },
    update: (id, input) => mutate('stage.updated', all => {
      const index = all.tasks.findIndex(t => t.id === id);
      if (index < 0) throw problem('업무를 찾을 수 없습니다.', 404);
      const current = all.tasks[index];
      const predecessors = methodologyPrerequisites(current, all.tasks);
      if (isMethodologyProjectTask(current)) {
        const {assignment} = current.handoff;
        if (['in_progress','done'].includes(input.status)) {
          const completed = new Set(predecessors.map(record=>record.assignmentId));
          const missing = (assignment.prerequisites ?? []).find(item=>!completed.has(item.id));
          if (missing) throw problem(`먼저 같은 프로젝트 지시의 ‘${missing.stageName ?? missing.id}’ 배정 업무를 완료하세요.`,409);
        }
        if (isCompleted(current) && all.tasks.some(other=>sameRequest(current,other) &&
            (acceptedPrerequisite(other,assignment.id) ||
              (isActive(other) && other.handoff.assignment.prerequisites.some(item=>item.id===assignment.id)))))
          throw problem('다음 배정에서 이 완료 근거를 사용 중입니다. 다음 배정을 준비 상태로 되돌린 뒤 수정하세요.',409);
      }
      const design = predecessors.find(record=>record.assignmentId==='design/design'&&record.workflowId==='snc-methodology-design');
      const approvedDesign = design?.stages.find(stage=>stage.gate?.code==='G3' && stage.sourceWorkflowId===design.workflowId);
      const task = changeTask(current, input, {
        projectDesignSha256:approvedDesign?.gateEvidence?.values.designSha256,
        requireProjectDesign:isMethodologyProjectTask(current) && current.handoff.assignment.id==='proof/proof',
      });
      if (isMethodologyProjectTask(task)) {
        task.handoff={...task.handoff};
        if (task.stages.every(stage=>stage.status==='ready')) delete task.handoff.prerequisiteRecords;
        else if (predecessors.length && isActive(task)) task.handoff.prerequisiteRecords=structuredClone(predecessors);
      }
      all.tasks[index] = task;
      return task;
    }),
    history: async id => (await get()).events.filter(e => e.taskId === id).sort((a,b) => b.revision-a.revision)
  };
}

export function withRuntimeGraph(base, state) {
  const nodes = [...(base.nodes || [])], edges = [...(base.edges || [])];
  const add = (id, label, kind, domain, extra = {}) => { nodes.push({ id, label, kind, domain, ...extra }); return id; };
  const link = (source, target, relation) => edges.push({ source, target, relation, basis: 'ai-data-bank/runtime/state.json snapshot' });
  for (const task of state.tasks) {
    const tid = add(`task:${task.id}`, task.title, 'task', task.domain, { refId: task.id, revision: task.revision });
    link(tid, `workflow:${task.workflowId}`, 'instantiates'); let previous;
    for (const stage of task.stages) {
      const sid = add(`task-stage:${task.id}:${stage.id}`, stage.name, 'task-stage', task.domain, { taskId: task.id, status: stage.status });
      link(tid, sid, 'has-stage'); if (previous) link(previous, sid, 'next');
      for (const skill of stage.skills || []) link(sid, `skill:${skill}`, 'uses-skill'); previous = sid;
    }
  }
  for (const event of state.events || []) { const eid = add(`event:${event.id}`, `변경 #${event.revision}`, 'event', event.after.domain, { taskId: event.taskId, refId: event.id, at: event.at }); link(eid, `task:${event.taskId}`, 'revision-of'); }
  const ids = new Set(nodes.map(n => n.id));
  return { schemaVersion: 1, origin: 'explicit-record-relations', includesRuntime: true, nodes, edges: edges.filter(e => ids.has(e.source) && ids.has(e.target)) };
}
