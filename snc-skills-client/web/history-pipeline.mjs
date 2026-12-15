import {savedHistorySource} from './history-map.mjs';

const modes = {sequential: '순차', parallel: '병렬'};
const statuses = {ready: '준비', in_progress: '진행 중', done: '완료', blocked: '차단'};
const scopeNames = {project: '프로젝트', employee: '직원', workflow: '업무'};
const eventNames = {
  BEFORE_MODEL_REQUEST: '모델 요청 전', STATE_CHANGED: '실행 상태 변경', REQUIREMENTS_CHANGED: '요구 변경',
  RESULT_SUBMITTED: '결과 제출', ARTIFACT_CHANGED: '산출물 변경',
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
const byId = items => new Map((items ?? []).map(item => [item.id, item]));
const localTime = timestamp => new Date(timestamp).toLocaleString('ko-KR');

function countOccurrences(items, keyFor) {
  const totals = new Map(), positions = new Map();
  for (const item of items) {
    const key = keyFor(item);
    totals.set(key, (totals.get(key) ?? 0) + 1);
  }
  return items.map(item => {
    const key = keyFor(item);
    const position = (positions.get(key) ?? 0) + 1;
    positions.set(key, position);
    return {...item, position, total: totals.get(key)};
  });
}

function savedChanges(record, events) {
  const changes = new Map();
  const ordered = events.filter(event => event.taskId === record.id && event.revision <= record.revision && event.after?.stages)
    .sort((a, b) => a.revision - b.revision);
  for (const [index, event] of ordered.entries()) {
    const prior = ordered[index - 1];
    if (prior?.revision !== event.revision - 1) continue;
    const before = byId(prior.after.stages);
    for (const stage of event.after.stages) {
      const old = before.get(stage.id);
      if (!old || (old.status === stage.status && (old.evidence ?? '') === (stage.evidence ?? ''))) continue;
      if (!changes.has(stage.id)) changes.set(stage.id, []);
      changes.get(stage.id).push({at: event.at, revision: event.revision, status: stage.status});
    }
  }
  return changes;
}

function workflowRows(workflow, record, pieces, definitions, events, isRaw) {
  const stageDefinitions = byId(workflow.resolvedStages ?? workflow.stages);
  const changes = record ? savedChanges(record, events) : new Map();
  const workflowName = id => workflow.workflowNames?.[id] ?? definitions.get(id)?.name ?? id;
  const skill = (id, support = false, supportedBy) => ({kind: 'skill', id, name: pieces.get(id)?.name ?? id,
    description: pieces.get(id)?.description, support, supportedBy});
  const nested = id => ({kind: 'workflow', id, name: workflowName(id),description:definitions.get(id)?.description});
  const stages = record?.stages ?? workflow.resolvedStages ?? workflow.stages ?? [];
  const instances = [...new Map(stages.filter(stage => stage.instanceId)
    .map(stage => [stage.instanceId, {id: stage.instanceId, workflowId: stage.sourceWorkflowId,
      name: workflowName(stage.sourceWorkflowId ?? stage.instanceId)}])).values()];
  const byInstance = byId(countOccurrences(instances, instance => instance.workflowId));
  const linksAfter = id => isRaw ? (workflow.pipelines ?? []).filter(pipe => pipe.afterStageId === id)
    .map(pipe => ({name: '연결 업무', mode: 'sequential', items: [nested(pipe.workflowId)]})) : [];
  const rows = linksAfter('start');
  for (const [index, stage] of stages.entries()) {
    const definition = stageDefinitions.get(stage.id) ?? stage;
    const tasks = definition.tasks ?? [];
    const primary = new Set(tasks.map(item => item.pieceId));
    const supportOwners = new Map();
    for (const {pieceId,supportSkills} of tasks) {
      for (const id of supportSkills ?? []) {
        if (!supportOwners.has(id)) supportOwners.set(id, new Set());
        if (pieceId) supportOwners.get(id).add(pieceId);
      }
    }
    const support = new Set([...(definition.supportSkills ?? []),...supportOwners.keys()]);
    const items = (isRaw && tasks.some(item => item.workflowId)) || !Array.isArray(stage.skills)
      ? tasks.flatMap(item => item.workflowId ? [nested(item.workflowId)]
        : item.pieceId ? [skill(item.pieceId), ...(item.supportSkills ?? []).map(id => skill(id, true, [item.pieceId]))] : [])
      : stage.skills.map(id => {
        const isSupport = support.has(id) && !primary.has(id);
        return skill(id,isSupport,isSupport ? supportOwners.get(id) : undefined);
      });
    const instance = byInstance.get(stage.instanceId);
    const prefix = instance ? instance.name + ' · ' : '';
    const name = prefix && stage.name.startsWith(prefix) ? stage.name.slice(prefix.length) : stage.name;
    rows.push({id:stage.id, name, mode:stage.mode ?? definition.mode, items, status:stage.status,
      handoff:definition.contract?.handoffStageId, dependencies:isRaw ? definition.dependsOn : undefined,
      evidence:stage.evidence, common:stage.phase === 'common',
      instance:stage.instanceId !== stages[index - 1]?.instanceId ? instance : undefined, workInstance:instance,
      changes:changes.get(stage.id) ?? []});
    if (stage.id !== 'start') rows.push(...linksAfter(stage.id));
  }
  return rows;
}

function capturedWorkSkills(workId, workflow, definition, pieces, definitions, record) {
  const recorded = record?.workflowId === workId ? record : null;
  const captured = recorded?.workflowSnapshot ?? (workflow?.stages || workflow?.resolvedStages ? workflow : definition ?? workflow);
  const stages = recorded?.stages ?? captured?.resolvedStages ?? captured?.stages ?? [];
  const raw = !recorded && !captured?.resolvedStages && !stages.some(stage=>stage.sourceWorkflowId);
  const rows = captured || recorded ? workflowRows(captured ?? {stages},recorded,pieces,definitions,[],raw) : [];
  const placements = new Map();
  const groups = rows.flatMap((row,index)=>{
    const items=row.items.filter(item=>item.kind==='skill');
    if(!items.length)return [];
    const mode=row.items.some(item=>item.kind==='workflow')?undefined:row.mode;
    const primary=items.filter(item=>!item.support);
    let order=0;
    return [{id:row.id,name:row.name,number:index+1,mode,handoff:row.handoff,dependencies:row.dependencies,items:items.map(item=>{
      const position=mode==='sequential'&&!item.support?++order:undefined;
      const placement={stage:row.name,number:index+1,mode,support:item.support,order:position,
        previous:position>1?primary[position-2].name:undefined,
        next:position&&position<primary.length?primary[position].name:undefined};
      if(!placements.has(item.id))placements.set(item.id,[]);
      placements.get(item.id).push(placement);
      return {...item,order:position,skillPositions:[placement]};
    })}];
  });
  const unidentified = (recorded ? [] : workflow?.skills ?? []).filter(id=>!placements.has(id));
  if(unidentified.length){
    groups.push({name:'저장된 연결 스킬',items:unidentified.map(id=>{
      placements.set(id,[]);
      return {kind:'skill',id,name:pieces.get(id)?.name??id,description:pieces.get(id)?.description,skillPositions:[]};
    })});
  }
  const occurrences=countOccurrences(groups.flatMap(group=>group.items),item=>item.id);
  let offset=0;
  const skillGroups=groups.map(group=>{
    const end=offset+group.items.length;
    const result={...group,items:occurrences.slice(offset,end)};
    offset=end;
    return result;
  });
  const skills=[...placements].map(([id,skillPositions])=>({kind:'skill',id,name:pieces.get(id)?.name??id,
    description:pieces.get(id)?.description,skillPositions}));
  return {skills,skillGroups};
}

function projectWorkflows(employee, definitions, loadSkills) {
  const assignments=(employee?.stages??[]).flatMap((stage,phase)=>stage.tasks.map((item,index)=>({
    id:item.workflowId,employeeStage:stage.name,phase:phase+1,
    order:stage.mode==='sequential'?index+1:undefined,mode:stage.mode,
  })));
  return countOccurrences(assignments,work=>work.id).map(work=>({
    ...work,kind:'workflow',name:definitions.get(work.id)?.name??work.id,
    description:definitions.get(work.id)?.description,...loadSkills(employee.id,work.id),
  }));
}
export function historyPipeline({kind, targetId, record, requests = [], events = [], configuration}) {
  const source = configuration ?? (record ? savedHistorySource(record, requests) : null);
  const people = byId(source?.employees);
  const definitions = byId(source?.definitions ?? source?.workflows);
  for (const workflow of (record?.workflowSnapshot ?? configuration?.target)?.composition?.definitions ?? [])
    definitions.set(workflow.id, workflow);
  const forRecord = !!record && kind === 'workflow' && (!targetId || targetId === record.workflowId);
  const pieces = byId(source?.pieces);
  for (const piece of record?.skillSnapshot ?? []) if (forRecord || !pieces.has(piece.id)) pieces.set(piece.id, piece);
  let rows, triggers = [], name, linkedRecord;
  if (kind === 'workflow') {
    const id = targetId || (configuration ? configuration.target.id : record?.workflowId);
    const context = source?.workflows?.find(item => item.id === id);
    const workflow = forRecord ? record.workflowSnapshot ?? {id, stages:record.stages}
      : configuration?.target ?? (context?.stages?.some(stage => 'sourceWorkflowId' in stage) ? context : definitions.get(id) ?? context);
    if (!workflow) return null;
    const raw = !forRecord && !workflow.resolvedStages && !workflow.stages?.some(stage => 'sourceWorkflowId' in stage);
    rows = workflowRows(workflow, forRecord ? record : null, pieces, definitions, events, raw);
    name = workflow.name ?? id;
    const repetitions = (forRecord ? record.management?.events : null) ?? workflow.composition?.coreEvents ?? workflow.events ?? {};
    triggers = Object.entries(repetitions).map(([event, ids]) => ({name:eventNames[event] ?? event,
      skills:ids.map(id => pieces.get(id)?.name ?? id)}));
  } else {
    const project = kind === 'project';
    const handoff = record?.handoff;
    const recordedTarget = handoff?.[kind];
    const target = configuration?.target ?? (project ? source?.target : people.get(targetId || recordedTarget?.id))
      ?? ((!targetId || targetId === recordedTarget?.id) ? recordedTarget : null);
    if (!target) return null;
    const recordedWork = record?.workflowId ? [{workflowId:record.workflowId}] : [];
    const recordedEmployee = handoff?.employee;
    const savedStages = target.stages ?? (target.id === recordedTarget?.id
      ? [{id:'recorded-assignment',name:'기록된 배정',tasks:project
        ? recordedEmployee ? [{employeeId:recordedEmployee.id}] : []
        : recordedWork}] : []);
    if (record?.workflowId && !definitions.has(record.workflowId)) {
      definitions.set(record.workflowId,record.workflowSnapshot ?? {name:record.workflowId});
    }
    if (recordedEmployee && !people.has(recordedEmployee.id)) {
      people.set(recordedEmployee.id,{...recordedEmployee,stages:[{name:'기록된 배정',tasks:recordedWork}]});
    }
    const workflows=byId(source?.workflows), employeeBranches=new Map(), skillPlans=new Map();
    const loadSkills=(employeeId,workId)=>{
      const key=employeeId+':'+workId;
      if(!skillPlans.has(key)){
        const assignedRecord=!configuration&&record?.handoff?.employee?.id===employeeId?record:null;
        skillPlans.set(key,capturedWorkSkills(workId,workflows.get(workId),definitions.get(workId),pieces,definitions,assignedRecord));
      }
      return skillPlans.get(key);
    };
    rows=savedStages.map(stage=>({id:stage.id,name:stage.name,mode:stage.mode,items:stage.tasks.map(assignment=>{
      const id=project?assignment.employeeId:assignment.workflowId;
      const assignee=project?people.get(id):definitions.get(id);
      if(project&&!employeeBranches.has(id))employeeBranches.set(id,projectWorkflows(assignee,definitions,loadSkills));
      return {kind:project?'employee':'workflow',id,name:assignee?.name??id,
        description:assignee?.description,instruction:assignment.instruction,
        ...(project?{workflows:employeeBranches.get(id)}:loadSkills(target.id,id))};
    })}));
    name = target.name;
    if (!configuration && record?.handoff?.[kind]?.id === target.id) {
      const stages = record.stages ?? [];
      linkedRecord = {title:record.title,done:stages.filter(stage => stage.status === 'done').length,total:stages.length};
    }
  }
  const items = countOccurrences(rows.flatMap(row => row.items), item => item.kind + ':' + item.id);
  let index = 0;
  const ordered = rows.map(row => {
    const end = index + row.items.length;
    const marked = {...row,items:items.slice(index,end)};
    index = end;
    return marked;
  });
  let progressRows = forRecord ? ordered : [];
  if (linkedRecord) {
    const changes = savedChanges(record, events);
    progressRows = (record.stages ?? []).map(stage => ({name:stage.name,changes:changes.get(stage.id)}));
  }
  const progress = progressRows.flatMap(row => (row.changes ?? []).map(change => ({...change,name:row.name})))
    .sort((a,b) => a.revision-b.revision);
  return {kind,name,recorded:forRecord,rows:ordered,triggers,linkedRecord,progress};
}

function skillStageLinks(groups, edges) {
  const byStage = new Map(), handoffs = new Map();
  let previous;
  for (const group of groups) {
    const active = group.items.filter(item=>item.kind==='skill'&&!item.support);
    if (active.length&&modes[group.mode]) {
      const incoming = Array.isArray(group.dependencies)
        ? group.dependencies.flatMap(id=>byStage.get(id)??[])
        : handoffs.get(group.id) ?? (previous?.handoff===undefined&&previous?.number===group.number-1 ? previous.exits : []);
      const entries = group.mode==='parallel' ? active : active.slice(0,1);
      for (const from of incoming) {
        for (const to of entries) edges.push({from:from.key,to:to.key,type:'skill-handoff'});
      }
    }
    const exits = !modes[group.mode] ? [] : group.mode==='parallel' ? active : active.slice(-1);
    previous = {number:group.number,handoff:group.handoff,exits};
    if(group.id)byStage.set(group.id,exits);
    if(group.handoff&&exits.length){
      if(!handoffs.has(group.handoff))handoffs.set(group.handoff,[]);
      handoffs.get(group.handoff).push(...exits);
    }

    const bySkill = Map.groupBy(active,item=>item.id);
    for (const to of group.items) {
      for (const id of to.supportedBy ?? []) {
        const owners = bySkill.get(id);
        if (owners?.length===1) edges.push({from:owners[0].key,to:to.key,type:'skill-support'});
      }
    }
  }
}

function linkAssignedSkillTracks(works, edges) {
  for (let index=1;index<works.length;index++) {
    const previous=works[index-1], next=works[index];
    if (!previous.order||next.order!==previous.order+1) continue;
    const last=previous.skillGroups?.at(-1), first=next.skillGroups?.[0];
    if (!modes[last?.mode]||!modes[first?.mode]) continue;
    const ends=last.items.filter(item=>!item.support);
    const starts=first.items.filter(item=>!item.support);
    for (const from of last.mode==='parallel'?ends:ends.slice(-1)) {
      for (const to of first.mode==='parallel'?starts:starts.slice(0,1)) {
        edges.push({from:from.key,to:to.key,type:'skill-work-handoff'});
      }
    }
  }
}

export function historyPipelineGraph(model, {basis} = {}) {
  const root = {kind:model.kind, key:'root', name:model.name};
  const nodes = new Map([[root.key, root]]);
  const edges = [];
  const showSkillOrder = basis==='skill'||basis==='all';
  function addWorkSkills(work, source, stage, employeeName) {
    if(basis&&!showSkillOrder)return work;
    const addSkill=(skill,key,from,type)=>{
      const linked={...skill,key,stage,employeeName,workflowName:work.name};
      nodes.set(key,linked);
      edges.push({from,to:key,type});
      return linked;
    };
    if(showSkillOrder&&source.skillGroups?.length){
      work.skillGroups=source.skillGroups.map((group,index)=>{
        let previous;
        const items=group.items.map((skill,position)=>{
          const key=work.key+':skill:'+index+':'+position;
          const sequential=group.mode==='sequential'&&!skill.support;
          const from=sequential&&previous ? previous : work.key;
          const type=from===work.key ? 'project-skill' : 'skill-step';
          const linked=addSkill(skill,key,from,type);
          if(sequential)previous=key;
          return linked;
        });
        return {...group,items};
      });
      skillStageLinks(work.skillGroups,edges);
      work.skills=work.skillGroups.flatMap(group=>group.items);
    }else{
      work.skillGroups=undefined;
      work.skills=(source.skills??[]).map((skill,index)=>addSkill(skill,work.key+':skill:'+index,work.key,'project-skill'));
    }
    return work;
  }
  const columns = model.rows.map((row, index) => {
    const stage = {...row, key:'stage:'+index, kind:'stage', number:index+1};
    nodes.set(stage.key, stage);
    edges.push({from:index ? 'stage:'+(index-1) : root.key, to:stage.key, type:'backbone'});
    let previous = stage.key, order = 0;
    const stageItems = model.kind==='workflow'&&basis==='skill' ? row.items.filter(item=>item.kind==='skill') : row.items;
    const items = stageItems.map((item, position) => {
      const key = 'item:'+index+':'+position;
      const sequence = row.mode === 'sequential' && !item.support;
      const node = {...item, key, stage, order:sequence ? ++order : undefined};
      nodes.set(key, node);
      edges.push({from:sequence ? previous : stage.key, to:key, type:item.support ? 'support' : 'step'});
      if(sequence)previous=key;
      node.workflows = basis==='employee' ? undefined : item.workflows?.map((work, index) => {
        const workflow = {...work,key:key+':workflow:'+index,stage,employeeName:node.name};
        nodes.set(workflow.key,workflow);
        const sequential=basis==='all'&&work.order>1;
        edges.push({from:sequential?key+':workflow:'+(index-1):key,to:workflow.key,type:sequential?'step':'assignment'});
        return addWorkSkills(workflow,work,stage,node.name);
      });
      if(model.kind==='employee'&&node.kind==='workflow'){
        node.employeeName=model.name;
        addWorkSkills(node,item,stage,model.name);
      }
      return node;
    });
    return {stage,items};
  });
  if(model.kind==='workflow'&&showSkillOrder){
    skillStageLinks(columns.map(({stage,items})=>({...stage,items})),edges);
  }
  const graph = {root,nodes,edges,columns,basis};
  return basis ? {...graph,projection:pipelineBasis(model,graph)} : graph;
}

function pipelineBasis(model, graph) {
  const {basis,nodes,edges,columns} = graph;
  if(basis==='all'){
    const skillContinuations=new Set(edges.filter(edge=>edge.type==='skill-handoff'||edge.type==='skill-support').map(edge=>edge.to));
    const visibleEdges=edges.flatMap(edge=>{
      if(edge.type==='backbone')return [];
      const startsAtStage=nodes.get(edge.from).kind==='stage';
      if(skillContinuations.has(edge.to)&&(startsAtStage||edge.type==='project-skill'))return [];
      if(startsAtStage)return [{...edge,from:graph.root.key,type:edge.type==='support'?'scope-support':'scope-link'}];
      return [edge];
    });
    for(const {items} of columns){
      if(model.kind==='employee')linkAssignedSkillTracks(items,visibleEdges);
      if(model.kind==='project'){
        for(const employee of items){
          for(const works of Map.groupBy(employee.workflows??[],work=>work.phase).values())linkAssignedSkillTracks(works,visibleEdges);
        }
      }
    }
    return {sections:columns.filter(({items})=>items.length),edges:visibleEdges,full:true};
  }
  const visibleEdges = edges.filter(({from,to})=>nodes.get(from).kind===basis&&nodes.get(to).kind===basis);
  const tracks = model.kind!=='workflow'&&basis==='skill';
  const sections = columns.flatMap(({stage,items})=>{
    if(model.kind==='project'&&basis!=='employee'){
      const employees = items.flatMap(employee=>{
        const works = tracks ? employee.workflows.filter(work=>work.skills?.length) : employee.workflows;
        const phases = [...Map.groupBy(works,work=>work.phase)].map(([number,works])=>{
          const {employeeStage:name,mode} = works[0];
          if(tracks)linkAssignedSkillTracks(works,visibleEdges);
          else if(mode==='sequential'){
            for(let i=1;i<works.length;i++)visibleEdges.push({from:works[i-1].key,to:works[i].key,type:'step'});
          }
          return {number,name,mode,works};
        });
        return phases.length ? [{employee,phases}] : [];
      });
      return employees.length ? [{stage,employees}] : [];
    }
    const matching = items.filter(item=>tracks ? item.skills?.length : item.kind===basis);
    if(tracks)linkAssignedSkillTracks(matching,visibleEdges);
    return matching.length ? [{stage,items:matching}] : [];
  });
  return {sections,edges:visibleEdges,tracks};
}

const letters = (item,showOrder) => {
  if (item.kind === 'stage') return item.number;
  if (item.order&&showOrder) return String(item.order).padStart(2,'0');
  if (item.kind === 'skill') return item.id.replace(/^snc-/, '').split('-').map(word=>word[0]).join('').slice(0,3).toUpperCase();
  const word = item.name.match(/[\p{L}\p{N}]+/u)?.[0] ?? item.name;
  return word.slice(0,/^[A-Z]+$/u.test(word)?3:2).toUpperCase();
};
const repetition = item => item.total > 1 ? '반복 '+item.position+'/'+item.total : '';
const skillRepeat = node => node.kind!=='skill' ? '' : node.skillPositions?.length>1 ? String(node.skillPositions.length)
  : node.total>1 ? node.position+'/'+node.total : '';
const itemLabel = item => [item.order ? item.order+'번째' : '',item.support ? '지원' : '',repetition(item)].filter(Boolean).join(' · ');
const nodeCaption = (node,caption='',{objectsOnly=false,showOrder=true}={}) => `<button type="button" class="history-pipeline-node workflow-object"
  data-pipeline-node="${node.key}" data-pipeline-kind="${node.kind}" data-highlight="idle" title="${escape(node.name)}"
  aria-label="${escape(node.name)}" aria-pressed="false"${caption ? ` aria-description="${escape(caption)}"` : ''}
  ${node.stage ? `data-pipeline-ref="${escape(node.kind+':'+node.id)}"` : ''}
  ${node.kind==='skill'&&node.order ? `data-skill-order="${node.order}"` : ''}
  ${node.support ? 'data-skill-support' : ''}
  ${skillRepeat(node) ? `data-pipeline-repeat="${skillRepeat(node)}"` : ''}>
  <svg class="history-pipeline-mark" viewBox="0 0 46 46" aria-hidden="true"><circle cx="23" cy="23" r="20"/><text class="workflow-initial" x="23" y="23" dy=".35em">${escape(letters(node,showOrder))}</text></svg>
  <span class="history-pipeline-node-label"><strong>${escape(node.name)}</strong>${caption&&!objectsOnly ? `<small>${escape(caption)}</small>` : ''}</span></button>`;

function pipelineItem(item,objectsOnly=false) {
  const label = itemLabel(item);
  if(item.kind==='workflow'&&item.skills?.length)return pipelineWorkflow(item,label,{objectsOnly});
  if (!item.workflows) return nodeCaption(item,label,{objectsOnly,showOrder:!objectsOnly});
  const employee = nodeCaption(item,label,{objectsOnly,showOrder:!objectsOnly});
  return `<div class="history-project-employee" aria-label="${escape(item.name)} 배정">${employee}
    ${item.workflows.map(work => pipelineWorkflow(work,[work.phase+'단계',work.order ? work.order+'번째' : modes[work.mode],repetition(work)].filter(Boolean).join(' · '),{objectsOnly})).join('')}</div>`;
}

function pipelineWorkflow(work,label,{track=false,objectsOnly=track}={}) {
  const skills=(items,name,mode)=>`<div class="history-project-skills" role="group" data-mode="${escape(mode)}" aria-label="${escape(name)}">
    ${items.map(skill=>nodeCaption(skill,[skill.order?skill.order+'번째':'',skill.support?'지원':'',repetition(skill)||
      (skill.skillPositions.length>1?'반복 '+skill.skillPositions.length+'회':'')].filter(Boolean).join(' · '),
      {objectsOnly,showOrder:track||!objectsOnly})).join('')}</div>`;
  return `<div class="history-project-workflow${track?' history-named-skill-track':''}" aria-label="${escape(work.name)} 연결">${track ? '' : nodeCaption(work,label,{objectsOnly,showOrder:!objectsOnly})}
    ${work.skillGroups?.length ? `<div class="history-work-skill-tracks" aria-label="${escape(work.name)} 스킬 파이프라인">${work.skillGroups.map(group=>{
      const number=group.number ? group.number+'단계' : '';
      const mode=modes[group.mode];
      const details=[number,mode].filter(Boolean).join(' · ');
      const title=[number,group.name,mode].filter(Boolean).join(' · ');
      const primary=objectsOnly ? group.items.filter(item=>!item.support) : group.items;
      const support=objectsOnly ? group.items.filter(item=>item.support) : [];
      return `<section class="history-work-skill-stage" data-skill-stage="${escape(group.number)}" data-skill-mode="${escape(group.mode)}">
        ${!objectsOnly&&group.name&&details ? `<p>${escape(details)}</p>` : ''}
        ${objectsOnly ? '' : `<h3>${escape(group.name || details)}</h3>`}
        ${primary.length ? skills(primary,title,group.mode) : ''}
        ${support.length ? `<div class="history-basis-skill-support">${skills(support,title+' 지원 스킬')}</div>` : ''}</section>`;
    }).join('')}</div>` : work.skills?.length ? skills(work.skills,work.name+' 스킬') : ''}</div>`;
}

function basisItems(items,mode,{showOrder=true}={}) {
  const primary = items.filter(item=>!item.support);
  const support = items.filter(item=>item.support);
  const caption=item=>nodeCaption(item,itemLabel(item),{objectsOnly:true,showOrder});
  return `<div class="history-basis-items" data-mode="${escape(mode)}">${primary.map(caption).join('')}</div>
    ${support.length ? `<div class="history-basis-items history-basis-support" aria-label="지원 스킬">${support.map(caption).join('')}</div>` : ''}`;
}

function basisTracks(items) {
  return `<div class="history-basis-tracks">${items.map(work=>pipelineWorkflow(work,itemLabel(work),{track:true})).join('')}</div>`;
}

function basisColumns(model,graph) {
  const {sections,tracks,full} = graph.projection;
  return sections.map(({stage,employees,items})=>{
    const content=full&&model.kind!=='workflow'
      ? `<div class="history-basis-branches history-basis-full" data-mode="${escape(stage.mode)}">${items.map(item=>pipelineItem(item,true)).join('')}</div>`
      : employees ? `<div class="history-basis-branches" data-mode="${escape(stage.mode)}">${employees.map(({employee,phases})=>
      `<section class="history-basis-employee" aria-label="${escape(employee.name)} 배정">
        ${phases.map(({number,name,mode,works})=>`<section class="history-basis-work-phase" aria-label="${escape([number+'단계',name,modes[mode]].filter(Boolean).join(' · '))}">
          ${tracks ? basisTracks(works) : basisItems(works,mode)}</section>`).join('')}
      </section>`).join('')}</div>`
      : tracks ? basisTracks(items) : basisItems(items,stage.mode,{showOrder:!full});
    return `<section class="history-basis-stage" aria-label="${escape(stage.name)}" data-pipeline-stage="${escape(stage.id)}" data-pipeline-mode="${escape(stage.mode)}">${content}</section>`;
  }).join('');
}

export function historyPipelineCanvas(model, graph, id) {
  const full = graph.projection?.full;
  const columns = graph.projection ? basisColumns(model,graph) : graph.columns.map(({stage,items}) => {
    const ordering = model.kind==='workflow' && items.some(item=>item.kind==='skill') && modes[stage.mode]
      ? modes[stage.mode]+' 스킬' : modes[stage.mode];
    const labels = [ordering,statuses[stage.status],stage.common ? '공통' : ''].filter(Boolean).join(' · ');
    const trail = stage.instance ? [stage.instance.name,repetition(stage.instance)].filter(Boolean).join(' · ') : '';
    return `<section class="history-pipeline-column" aria-label="${escape(stage.name)}" data-pipeline-stage="${escape(stage.id)}" data-pipeline-mode="${escape(stage.mode)}">
      ${nodeCaption(stage,labels)}
      ${trail ? `<small class="history-pipeline-instance" data-pipeline-instance="${escape(stage.instance.id)}">${escape(trail)}</small>` : ''}
      <div class="history-pipeline-branches">${items.map(item=>pipelineItem(item)).join('')}</div>
      </section>`;
  }).join('');
  if(!columns&&!full) return '<p class="history-map-note">이 기준으로 저장된 객체가 없습니다.</p>';
  return `<div class="history-pipeline-canvas" data-pipeline-scope="${model.kind}" data-pipeline-basis="${escape(graph.basis)}">
    <div class="history-pipeline-viewport workflow-map" tabindex="0" role="region" aria-label="파이프라인 지도">
      <div class="history-pipeline-world${graph.projection?' history-basis-world':''}">
        <svg class="history-pipeline-lines" aria-hidden="true">
          <defs><marker id="${id}-pipeline-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="var(--theme-accent)"/></marker></defs>
          <g data-pipeline-layer="context"></g><g data-pipeline-layer="main"></g><g data-pipeline-layer="selected"></g>
        </svg>
        ${!graph.projection||full ? `<div class="history-pipeline-column history-pipeline-root">${nodeCaption(graph.root,scopeNames[model.kind],{objectsOnly:full})}</div>` : ''}
        ${columns}
      </div>
    </div>
    <aside class="history-pipeline-card" role="region" aria-label="선택한 객체 설명" tabindex="-1" hidden></aside>
  </div>`;
}

function changeList(changes) {
  return `<ol>${changes.map(change => `<li>${change.name ? `<b>${escape(change.name)}</b> · ` : ''}
    ${escape(localTime(change.at))} · ${escape(statuses[change.status])} · r${escape(change.revision)}</li>`).join('')}</ol>`;
}

export function pipelineSkillTrail(graph, key) {
  const node = graph.nodes.get(key);
  if (node?.kind !== 'skill' || node.workflowName || node.support) return null;
  const stage = node.stage;
  if (stage.mode === 'parallel') return {mode:stage.mode, nodes:graph.columns[stage.number-1].items.filter(item=>item.kind==='skill'&&!item.support)};
  if (stage.mode !== 'sequential') return null;
  const previous = graph.nodes.get(graph.edges.find(edge=>edge.type==='step'&&edge.to===key)?.from);
  const next = graph.nodes.get(graph.edges.find(edge=>edge.type==='step'&&edge.from===key)?.to);
  return {mode:stage.mode, nodes:[previous?.kind==='stage' ? undefined : previous,node,next].filter(Boolean)};
}

function skillTrailCard(node, graph) {
  const trail = pipelineSkillTrail(graph,node.key);
  if (trail) {
    const sequence = trail.mode === 'sequential', list = sequence ? 'ol' : 'ul';
    return `<section class="history-skill-trail" aria-label="${sequence?'스킬 순서':'병렬 스킬'}">
      <h4>${sequence?'스킬 순서':'같은 단계의 병렬 스킬'}</h4>
      <${list} class="history-skill-trail-list" data-skill-mode="${trail.mode}">${trail.nodes.map(item=>{
        const position=sequence&&item.order ? String(item.order).padStart(2,'0'):'●';
        const label=`<span class="history-skill-rank" aria-hidden="true">${position}</span> <span>${escape(item.name)}</span>`;
        return `<li>${item.key===node.key ? `<span class="history-skill-trail-node selected" aria-current="step">${label}</span>`
          : `<button type="button" class="history-skill-trail-node" data-pipeline-jump="${item.key}">${label}</button>`}</li>`;
      }).join('')}</${list}></section>`;
  }
  if (!node.skillPositions?.length) return '';
  return `<section class="history-skill-trail" aria-label="연결 단계와 스킬 순서"><h4>연결 단계와 스킬 순서</h4>
    <ul class="history-skill-positions">${node.skillPositions.map(position=>{
      const order=position.order ? ' · 단계 내 '+position.order+'번째' : position.support ? ' · 지원' : position.mode==='parallel' ? ' · 병렬' : '';
      const route=[position.previous,node.name,position.next].filter(Boolean);
      return `<li><b>${position.number}단계 · ${escape(position.stage)}${escape(order)}</b>
        ${route.length>1 ? `<span>${route.map(escape).join(' → ')}</span>` : ''}</li>`;
    }).join('')}</ul></section>`;
}

function pipelineCard(node, model, canDrill, graph) {
  const stage = node.stage ?? (node.kind === 'stage' ? node : null);
  const metadata = [
    node.kind==='skill'?'스킬':scopeNames[node.kind],
    node.key === 'root' && model.rows.length+'개 단계',
    stage && (stage.id==='recorded-assignment' ? stage.name : stage.number+'단계'+(node.stage ? ' · '+stage.name : '')),
    stage?.common && '공통',
    node.employeeStage ? [node.employeeStage,node.order ? node.order+'번째' : modes[node.mode]].filter(Boolean).join(' · ')
      : node.stage && (node.order ? '단계 내 '+node.order+'번째' : node.support ? '지원 스킬' : modes[stage.mode]),
    node.kind === 'stage' && modes[stage.mode], repetition(node), stage && statuses[stage.status],
  ].filter(Boolean).join(' · ');
  const branchInstance = stage?.workInstance ?? stage?.instance;
  const instance = branchInstance ? [branchInstance.name,repetition(branchInstance)].filter(Boolean).join(' · ') : '';
  const adjacent = node.kind === 'stage' ? graph.edges.filter(edge => edge.type === 'backbone') : [];
  const previous = graph.nodes.get(adjacent.find(edge => edge.to === node.key)?.from);
  const next = graph.nodes.get(adjacent.find(edge => edge.from === node.key)?.to);
  const supportTargets = node.support ? [...new Set(graph.edges.filter(edge=>edge.type==='skill-support'&&edge.to===node.key)
    .map(edge=>graph.nodes.get(edge.from).name))] : [];
  return `<header><h3>${escape(node.name)}</h3><button type="button" class="button secondary" data-pipeline-close aria-label="설명 닫기">×</button></header>
    ${metadata ? `<p class="history-pipeline-card-meta">${escape(metadata)}</p>` : ''}
    ${node.kind==='skill' ? skillTrailCard(node,graph) : ''}
    ${instance ? `<p>연결 업무 · ${escape(instance)}</p>` : ''}
    ${node.employeeName ? `<p>담당 직원 · ${escape(node.employeeName)}${node.workflowName ? ' → '+escape(node.workflowName) : ''}</p>` : ''}
    ${node.kind==='skill'&&model.kind==='workflow' ? `<p>소속 업무 · ${escape(model.name)}</p>` : ''}
    ${supportTargets.length ? `<p>지원 대상 · ${supportTargets.map(escape).join(' · ')}</p>` : ''}
    ${previous?.kind === 'stage' ? `<p>앞 단계 · ${escape(previous.name)}</p>` : ''}
    ${next ? `<p>다음 단계 · ${escape(next.name)}</p>` : ''}
    ${node.description ? node.kind==='skill' ? `<details><summary>스킬 설명</summary><p>${escape(node.description)}</p></details>`
      : `<p>${escape(node.description)}</p>` : ''}
    ${node.instruction ? `<p>${escape(node.instruction)}</p>` : ''}
    ${stage?.evidence ? `<h4>단계 근거</h4><p class="history-pipeline-evidence">${escape(stage.evidence)}</p>` : ''}
    ${stage?.changes?.length ? `<h4>저장된 상태 변경</h4>${changeList(stage.changes)}` : ''}
    ${node.key === 'root' && model.linkedRecord ? `<p>${escape(model.linkedRecord.title)} · ${model.linkedRecord.done}/${model.linkedRecord.total}단계 완료</p>` : ''}
    ${node.key === 'root' && model.progress.length ? `<details><summary>진행 기록 · ${model.progress.length}건</summary>${changeList(model.progress)}</details>` : ''}
    ${node.key === 'root' && model.triggers.length ? `<details><summary>이벤트별 반복 스킬</summary><dl>${model.triggers.map(trigger =>
      `<dt>${escape(trigger.name)}</dt><dd>${trigger.skills.map(escape).join(' · ')}</dd>`).join('')}</dl></details>` : ''}
    ${canDrill ? `<button type="button" class="button primary" data-pipeline-drill>${scopeNames[node.kind]} 지도 열기</button>` : ''}`;
}

export function mountHistoryPipeline(root, model, graph, {onDrill} = {}) {
  const container = root.querySelector('.history-pipeline-canvas');
  if(!container)return;
  const world = container.querySelector('.history-pipeline-world');
  const card = container.querySelector('.history-pipeline-card');
  const layers = new Map([...world.querySelectorAll('[data-pipeline-layer]')].map(group=>[group.dataset.pipelineLayer,group]));
  const buttons = new Map([...world.querySelectorAll('[data-pipeline-node]')].map(button=>[button.dataset.pipelineNode, button]));
  const paths = (graph.projection?.edges??graph.edges).map(edge => {
    const element = document.createElementNS('http://www.w3.org/2000/svg','path');
    element.setAttribute('class','workflow-link');
    element.setAttribute('marker-end',`url(#${root.id}-pipeline-arrow)`);
    element.dataset.pipelineEdge=edge.type;
    element.dataset.from=edge.from;
    element.dataset.to=edge.to;
    return {...edge,element};
  });
  const branchLinks = paths.filter(path => (graph.projection&&path.type==='step') ||
    ['scope-link','scope-support','assignment','project-skill','skill-step','skill-handoff','skill-work-handoff','skill-support'].includes(path.type));
  const branchesFrom = new Map(), branchesTo = new Map();
  for (const path of branchLinks) {
    if (!branchesFrom.has(path.from)) branchesFrom.set(path.from, []);
    if (!branchesTo.has(path.to)) branchesTo.set(path.to, []);
    branchesFrom.get(path.from).push(path);
    branchesTo.get(path.to).push(path);
  }
  let focus, frame;
  function draw() {
    const box = world.getBoundingClientRect();
    const marks = new Map([...buttons].map(([key,button])=>[key,button.querySelector('circle').getBoundingClientRect()]));
    const groups = new Map([...world.querySelectorAll('.history-project-skills,.history-basis-items,[data-skill-stage],.history-basis-stage,.history-project-workflow')]
      .map(group=>[group,group.getBoundingClientRect()]));
    for(const {from,to,type,element} of paths){
      const start=marks.get(from), end=marks.get(to);
      if(type==='scope-link'||type==='scope-support'){
        const x=start.right-box.left+2,y=start.top+start.height/2-box.top;
        const tx=end.left-box.left-2,ty=end.top+end.height/2-box.top;
        const rail=tx-7;
        element.setAttribute('d',`M${x} ${y} H${rail-4} Q${rail} ${y} ${rail} ${y+4} V${ty-4} Q${rail} ${ty} ${rail+4} ${ty} H${tx}`);
      }else if(type==='backbone'){
        const x=start.right-box.left+2,y=start.top+start.height/2-box.top;
        const tx=end.left-box.left-2,ty=end.top+end.height/2-box.top;
        const center=(x+tx)/2;
        element.setAttribute('d',`M${x} ${y} C${center} ${y} ${center} ${ty} ${tx} ${ty}`);
      }else if(type==='assignment'){
        const x=start.left-box.left-1,y=start.top+start.height/2-box.top;
        const tx=end.left-box.left-2,ty=end.top+end.height/2-box.top;
        const rail=Math.min(x,tx)-10;
        element.setAttribute('d',`M${x} ${y} C${rail} ${y} ${rail} ${ty} ${tx} ${ty}`);
      }else if(type==='project-skill'){
        const x=start.left+start.width/2-box.left,y=start.bottom-box.top+1;
        const tx=end.left+end.width/2-box.left,ty=end.top-box.top-2;
        const rail=groups.get(buttons.get(to).parentElement).left-box.left-3,row=ty-5;
        element.setAttribute('d',`M${x} ${y} C${rail} ${y} ${rail} ${row} ${rail} ${row} H${tx-4} Q${tx} ${row} ${tx} ${ty}`);
      }else if((type==='skill-step'||type==='step')&&Math.abs(start.top-end.top)<3&&start.right<end.left){
        const x=start.right-box.left+1,tx=end.left-box.left-2,y=start.top+start.height/2-box.top;
        element.setAttribute('d',`M${x} ${y} H${tx}`);
      }else if(type==='skill-step'){
        // A wrapped row continues left-to-right through the space between rows.
        const x=start.left+start.width/2-box.left,y=start.bottom-box.top+1;
        const tx=end.left+end.width/2-box.left,ty=end.top-box.top-2;
        const turn=(y+ty)/2;
        const route=Math.abs(x-tx)<2 ? `M${x} ${y} L${tx} ${ty}`
          : `M${x} ${y} V${turn-2} Q${x} ${turn} ${x-2} ${turn} H${tx+2} Q${tx} ${turn} ${tx} ${turn+2} V${ty}`;
        element.setAttribute('d',route);
      }else if(type==='skill-work-handoff'){
        const track=key=>groups.get(buttons.get(key).closest('.history-project-workflow'));
        const x=start.left-box.left-2,y=start.top+start.height/2-box.top;
        const tx=end.left-box.left-2,ty=end.top+end.height/2-box.top;
        const fromTrack=track(from),toTrack=track(to);
        const gutter=(graph.projection.full ? toTrack.left-5 : (fromTrack.right+toTrack.left)/2)-box.left;
        const bottom=fromTrack.bottom-box.top+5;
        element.setAttribute('d',`M${x} ${y} H${x-6} V${bottom} H${gutter} V${ty} H${tx}`);
      }else if(model.kind==='workflow'&&type==='skill-handoff'){
        const source=buttons.get(from).parentElement,target=buttons.get(to).parentElement;
        const sourceStage=source.closest('.history-basis-stage'),targetStage=target.closest('.history-basis-stage');
        const x=start.left-box.left-2,y=start.top+start.height/2-box.top;
        const tx=end.left-box.left-2,ty=end.top+end.height/2-box.top;
        const exit=groups.get(source).bottom-box.top+5;
        const gutter=groups.get(sourceStage).right-box.left+8;
        const entry=sourceStage.nextElementSibling===targetStage&&target.dataset.mode!=='parallel'
          ? ty : groups.get(targetStage).top-box.top-7;
        element.setAttribute('d',`M${x} ${y} H${x-6} V${exit} H${gutter} V${entry} H${tx-6} V${ty} H${tx}`);
      }else if(type==='skill-handoff'||type==='skill-support'){
        const phase=key=>groups.get(buttons.get(key).closest('[data-skill-stage],.history-basis-stage'));
        const x=start.left-box.left-2,y=start.top+start.height/2-box.top;
        const tx=end.left-box.left-2,ty=end.top+end.height/2-box.top;
        const support=type==='skill-support';
        const entry=support ? groups.get(buttons.get(to).parentElement).top-4 : phase(to).top-7;
        const rail=x-(support?11:6),targetRail=tx-(support?10:6);
        element.setAttribute('d',`M${x} ${y} H${rail} V${entry-box.top} H${targetRail} V${ty} H${tx}`);
      }else if(graph.projection?.full&&type==='step'&&graph.nodes.get(to).kind!=='skill'&&start.bottom+35<end.top){
        const x=start.left-box.left-2,y=start.top+start.height/2-box.top;
        const tx=end.left-box.left-2,ty=end.top+end.height/2-box.top;
        const rail=Math.min(x,tx)-7;
        element.setAttribute('d',`M${x} ${y} Q${rail} ${y} ${rail} ${y+7} V${ty-7} Q${rail} ${ty} ${tx} ${ty}`);
      }else{
        const x=start.left+start.width/2-box.left,y=start.bottom-box.top+1;
        const tx=end.left+end.width/2-box.left,ty=end.top-box.top-2;
        const center=(y+ty)/2;
        element.setAttribute('d',`M${x} ${y} C${x} ${center} ${tx} ${center} ${tx} ${ty}`);
      }
    }
  }
  function updateSelection() {
    const related=new Set(focus ? [focus] : []);
    const branch=new Set();
    const picked=graph.nodes.get(focus);
    const focusBranch=(picked?.stage||(graph.projection?.full&&focus==='root'))&&(graph.projection||branchLinks.length);
    const trail=pipelineSkillTrail(graph,focus);
    const stageKeys=trail ? new Set([picked.stage.key,...graph.columns[picked.stage.number-1].items.filter(item=>!item.support).map(item=>item.key)]) : null;
    if(graph.projection&&picked?.kind==='skill'){
      const group=buttons.get(focus).closest('[data-skill-mode],.history-basis-items');
      if((group?.dataset.skillMode??group?.dataset.mode)==='parallel'){
        for(const skill of group.querySelectorAll('[data-pipeline-node]'))related.add(skill.dataset.pipelineNode);
      }
    }
    if(focusBranch){
      for(const [links,other]of [[branchesFrom,'to'],[branchesTo,'from']]){
        const visited=new Set([focus]),queue=[focus];
        for(const key of queue){
          for(const path of links.get(key)??[]){
            branch.add(path);
            if(visited.has(path[other]))continue;
            visited.add(path[other]);
            queue.push(path[other]);
          }
        }
      }
    }
    for(const path of paths){
      const {from,to,type,element}=path;
      const sameStage=type==='step'&&stageKeys?.has(from)&&stageKeys.has(to);
      const selected=focus && (from===focus||to===focus||branch.has(path)||sameStage);
      if(selected){related.add(from);related.add(to);}
      const highlight=selected?'focused':focus&&type!=='backbone'?'muted':'idle';
      element.dataset.highlight=highlight;
      const layer=layers.get(selected ? 'selected' : highlight==='muted' ? 'context' : 'main');
      if(element.parentNode!==layer)layer.append(element);
    }
    for(const [key,button] of buttons){
      button.setAttribute('aria-pressed',String(key===focus));
      const dim=(focusBranch||stageKeys)&&graph.nodes.get(key).stage;
      button.dataset.highlight=key===focus?'selected':related.has(key)?'related':dim?'muted':'idle';
    }
  }
  function dismiss() {
    const button=buttons.get(focus);
    focus=undefined;
    card.hidden=true;
    card.replaceChildren();
    updateSelection();
    button?.focus({preventScroll:true});
  }
  function selectCard(key) {
    focus=key;
    const node=graph.nodes.get(focus);
    const canDrill=onDrill&&node.stage&&['employee','workflow'].includes(node.kind);
    card.innerHTML=pipelineCard(node,model,canDrill,graph);
    card.hidden=false;
    card.scrollTop=0;
    card.focus({preventScroll:true});
    updateSelection();
    const bounds=card.getBoundingClientRect();
    if(bounds.top+Math.min(110,bounds.height)>document.documentElement.clientHeight){
      card.scrollIntoView({block:'nearest'});
    }
  }
  function click(event) {
    const button=event.target.closest('button');
    if(!button)return;
    if(button.hasAttribute('data-pipeline-close')){dismiss();return;}
    if(button.hasAttribute('data-pipeline-drill')){
      const node=graph.nodes.get(focus);
      onDrill?.({...node,key:node.kind+':'+node.id});
      return;
    }
    if(button.dataset.pipelineJump){
      const key=button.dataset.pipelineJump;
      buttons.get(key)?.scrollIntoView({block:'nearest',inline:'nearest'});
      selectCard(key);
      return;
    }
    const key=button.dataset.pipelineNode;
    if(!key)return;
    if(focus===key){dismiss();return;}
    selectCard(key);
  }
  function escapeCard(event) {
    if(event.key==='Escape'&&!card.hidden){event.preventDefault();event.stopPropagation();dismiss();}
  }
  const observer=new ResizeObserver(()=>{
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(draw);
  });
  observer.observe(world);
  for(const button of buttons.values())observer.observe(button);
  container.addEventListener('click',click);
  container.addEventListener('keydown',escapeCard);
  updateSelection();
  draw();
  return ()=>{
    observer.disconnect();
    cancelAnimationFrame(frame);
    container.removeEventListener('click',click);
    container.removeEventListener('keydown',escapeCard);
  };
}
