import {changeCache,recordVersion,stateRecord} from './state-record.mjs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {readJson,problem,textField} from './model.mjs';
import {workflowReferences,workflowMapStages} from '../src/workflow-definition.mjs';
import {upgradeTemplates} from './template-upgrade.mjs';

export const COMMON_WORKFLOW='snc-common';
const LIMITS={depth:4,stages:120,pipelines:16};
const safeId=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9-]{0,79}$/.test(value);

export function validateWorkflows(workflows){
  const map=new Map(workflows.map(w=>[w.id,w]));
  if(map.size!==workflows.length)throw problem('업무 ID가 중복됩니다.');
  const core=map.get(COMMON_WORKFLOW);
  if(!core?.lifecycle?.beforeWork?.length||!core.lifecycle.afterWork?.length)throw problem('필수 공통 업무가 없습니다.');
  const phases=[...core.lifecycle.beforeWork,...core.lifecycle.afterWork];
  if(new Set(phases).size!==core.stages.length||phases.some(id=>!core.stages.some(s=>s.id===id)))throw problem('공통 업무의 준비·종료 단계가 올바르지 않습니다.');
  for(const w of workflows){
    if(!safeId(w.id)||!w.stages.length||new Set(w.stages.map(s=>s.id)).size!==w.stages.length)throw problem('업무 단계 정의를 확인하세요.');
    if(w.id!==COMMON_WORKFLOW&&w.requiredWorkflowId!==COMMON_WORKFLOW)throw problem('필수 공통 업무 연결을 유지해야 합니다.');
    if(!Array.isArray(w.pipelines)||w.pipelines.length>LIMITS.pipelines)throw problem('업무별 파이프라인은 최대 16개입니다.');
    if(w.id===COMMON_WORKFLOW&&w.pipelines.length)throw problem('필수 공통 업무에는 다른 업무를 연결할 수 없습니다.');
    const ids=new Set();
    for(const child of workflowReferences(w)){
      if(!map.has(child))throw problem('연결할 업무를 찾을 수 없습니다.');
      if(child===COMMON_WORKFLOW)throw problem('필수 공통 업무는 자동으로 한 번 적용됩니다.');
    }
    for(const p of w.pipelines){
      if(!safeId(p.id)||ids.has(p.id))throw problem('파이프라인 ID가 올바르지 않거나 중복됩니다.');ids.add(p.id);
      if(!map.has(p.workflowId))throw problem('연결할 업무를 찾을 수 없습니다.');
      if(p.workflowId===COMMON_WORKFLOW)throw problem('필수 공통 업무는 자동으로 한 번 적용됩니다.');
      if(p.afterStageId!=='start'&&!w.stages.some(s=>s.id===p.afterStageId))throw problem('파이프라인 삽입 위치를 확인하세요.');
    }
  }
  const visit=(id,stack)=>{
    if(stack.includes(id))throw problem('업무 파이프라인에 순환 연결이 있습니다. 자기 자신 또는 상위 업무를 연결할 수 없습니다.');
    if(stack.length>LIMITS.depth)throw problem('업무 파이프라인 연결 깊이는 최대 4단계입니다.');
    for(const child of workflowReferences(map.get(id)))visit(child,[...stack,id]);
  };
  for(const w of workflows)visit(w.id,[]);
  return map;
}

export function composeWorkflow(workflows,id,definitionRevision=1){
  const map=validateWorkflows(workflows),root=map.get(id),core=map.get(COMMON_WORKFLOW);
  if(!root)throw problem('업무를 찾을 수 없습니다.',404);
  const stages=[],definitions=new Map(),instances=[],usedStageIds=new Set(),usedInstanceIds=new Set();
  const scopedPrefix=base=>{
    let id=base+'/';
    for(let repetition=2;usedInstanceIds.has(id);repetition++)id=base+'~'+repetition+'/';
    usedInstanceIds.add(id);
    return id;
  };
  const add=(w,s,prefix,phase,instanceId)=>{
    if(stages.length>=LIMITS.stages)throw problem('조합한 업무 단계는 최대 120개입니다.');
    const baseId=prefix+s.id;
    let stageId=baseId;
    for(let repetition=2;usedStageIds.has(stageId);repetition++)stageId=baseId+'~'+repetition;
    usedStageIds.add(stageId);
    stages.push({...structuredClone(s),id:stageId,name:phase==='common'?`공통 · ${s.name}`:instanceId?`${w.name} · ${s.name}`:s.name,sourceWorkflowId:w.id,sourceStageId:s.sourceStageId||s.id,instanceId:instanceId||null,phase});
  };
  const body=(w,prefix='',instanceId=null)=>{
    definitions.set(w.id,w);
    const insert=after=>{for(const p of w.pipelines.filter(p=>p.afterStageId===after)){
      const child=map.get(p.workflowId),next=scopedPrefix(prefix+p.id);
      instances.push({...p,parentWorkflowId:w.id,instanceId:next});body(child,next,next);
    }};
    insert('start');
    for(const s of w.stages){
      if(!s.tasks){add(w,s,prefix,'business',instanceId);insert(s.id);continue;}
      let pieces=[],part=0;
      const flush=()=>{
        if(!pieces.length)return;
        add(w,{...s,id:s.id+(part?'/part-'+part:''),sourceStageId:s.id,
          skills:pieces.map(task=>task.pieceId),tasks:pieces},prefix,'business',instanceId);
        pieces=[];part++;
      };
      for(const task of s.tasks){
        if(task.pieceId){pieces.push(task);continue;}
        flush();const child=map.get(task.workflowId),next=scopedPrefix(prefix+s.id+'/'+task.id);
        instances.push({id:task.id,workflowId:child.id,parentWorkflowId:w.id,afterStageId:s.id,instanceId:next});body(child,next,next);
      }
      flush();insert(s.id);
    }
  };
  definitions.set(core.id,core);
  if(id===COMMON_WORKFLOW)for(const s of core.stages)add(core,s,'','common',null);
  else{
    for(const sid of core.lifecycle.beforeWork)add(core,core.stages.find(s=>s.id===sid),'common:','common',null);
    body(root);
    for(const sid of core.lifecycle.afterWork)add(core,core.stages.find(s=>s.id===sid),'common:','common',null);
  }
  for(const [index,stage]of stages.entries())if(stage.contract)stage.contract={...stage.contract,sourceHandoffStageId:stage.contract.handoffStageId,handoffStageId:stages[index+1]?.id||null,handoffStageName:stages[index+1]?.name||null};
  return {...structuredClone(root),stages,composition:{definitionRevision,commonWorkflowId:core.id,coreExecution:'SINGLE_OWNER_WITH_RECURRING_EVENTS',coreEvents:structuredClone(core.events),reviewContract:structuredClone(core.reviewContract),execution:'NOT_STARTED',pipelines:instances,definitions:structuredClone([...definitions.values()])}};
}

export async function createWorkflowStore({root,bank,records}){
  const file=path.join(bank,'registry/workflows.json'),defaults=await readJson(path.join(root,'config/workflows.json'));
  const compile=value=>({...value,schemaVersion:2,compiledWorkflows:value.workflows.map(w=>composeWorkflow(value.workflows,w.id,value.revision))});
  const lockFile=path.join(bank,'registry/workflows.lock');
  const record=await stateRecord(file,lockFile,'다른 창에서 업무를 저장 중입니다. 다시 저장하세요.',records,'workflows');
  const acquire=record.lock;
  const initialization=await acquire();
  try{
    const existing=await record.read(null);
    const next=compile(upgradeTemplates(existing||defaults,defaults));
    if(JSON.stringify(existing)!==JSON.stringify(next))await record.write(next);
  }finally{await initialization();}
  const get=()=>record.read();
  // Read-only callers (the console checks every instruction) share one frozen copy until the saved record changes.
  const view=changeCache(()=>recordVersion(file,records,'workflows'),get);
  return {get,view,async create(input){
    const lock=await acquire();
    try{
      const value=await get();
      if(input.revision!==value.revision)throw problem('업무 구성이 변경되었습니다. 새로고침 후 다시 등록하세요.',409);
      if(value.workflows.length>=64)throw problem('등록할 수 있는 업무는 최대 64개입니다.');
      const name=textField(input.name,'업무 이름',160),description=textField(input.description,'업무 설명',4000);
      if(value.workflows.some(w=>w.name===name))throw problem('같은 이름의 업무가 있습니다.',409);
      const domains=(await readJson(path.join(root,'config/domains.json'))).domains;
      if(!domains.some(d=>d.id===input.domain&&d.id!=='common'))throw problem('전문 업무 영역을 선택하세요.');
      if(!Array.isArray(input.stages)||!input.stages.length||input.stages.length>24)throw problem('업무 단계는 1개 이상 24개 이하로 등록하세요.');
      const catalog=(await readJson(path.join(root,'config/catalog.json'))).skills,managed=new Set(value.workflows.find(w=>w.id===COMMON_WORKFLOW).managedSkills);
      const stages=input.stages.map((s,i)=>{
        if(!s||!Array.isArray(s.tasks)||!s.tasks.length||s.tasks.length>32)throw problem('각 단계에 스킬 또는 업무를 1개 이상 32개 이하로 추가하세요.');
        const tasks=s.tasks.map((t,j)=>{
          if(!t||Boolean(t.pieceId)===Boolean(t.workflowId))throw problem('스킬 또는 업무 중 하나를 선택하세요.');
          if(t.pieceId){if(!catalog.some(p=>p.id===t.pieceId))throw problem('스킬을 찾을 수 없습니다.');if(managed.has(t.pieceId))throw problem('공통 필수 스킬은 공통 업무 안에 포함되어 있습니다.');}
          return {id:'item-'+(j+1),...(t.pieceId?{pieceId:t.pieceId}:{workflowId:t.workflowId})};
        });
        return {id:'stage-'+(i+1),name:textField(s.name,'단계 이름',160),mode:'sequential',dependsOn:i?['stage-'+i]:[],tasks,skills:tasks.filter(t=>t.pieceId).map(t=>t.pieceId)};
      });
      const workflow={id:'snc-work-'+randomUUID().slice(0,8),name,description,domain:input.domain,subtitle:domains.find(d=>d.id===input.domain).english,inputs:['업무 목표','대상·범위','완료 조건'],acceptance:['등록한 단계와 연결 업무의 결과·검증 근거가 연결됨'],requiredWorkflowId:COMMON_WORKFLOW,pipelines:[],stages,createdAt:new Date().toISOString()};
      const next=compile({...value,revision:value.revision+1,workflows:[...value.workflows,workflow]});
      next.events.push({id:randomUUID(),type:'workflow.created',workflowId:workflow.id,revision:next.revision,at:new Date().toISOString(),before:null,after:structuredClone(workflow)});
      await record.write(next);return {workflow,revision:next.revision};
    }finally{await lock();}
  },async update(id,input){
    const lock=await acquire();
    try{
      const value=await get(),flow=value.workflows.find(w=>w.id===id);
      if(!flow)throw problem('업무를 찾을 수 없습니다.',404);
      if(id===COMMON_WORKFLOW)throw problem('필수 공통 업무는 수정하거나 삭제할 수 없습니다.');
      if(input.revision!==value.revision)throw problem('업무 구성이 다른 창에서 변경되었습니다. 새로고침 후 다시 저장하세요.',409);
      if(Object.keys(input).some(k=>!['revision','pipelines'].includes(k)))throw problem('파이프라인 연결만 수정할 수 있습니다.');
      if(!Array.isArray(input.pipelines))throw problem('파이프라인 목록을 확인하세요.');
      const pipelines=input.pipelines.map(p=>{if(!p||Object.keys(p).some(k=>!['id','workflowId','afterStageId'].includes(k)))throw problem('파이프라인 정의를 확인하세요.');return {id:p.id,workflowId:p.workflowId,afterStageId:p.afterStageId};});
      const after={...flow,pipelines},next=compile({...value,revision:value.revision+1,workflows:value.workflows.map(w=>w.id===id?after:w)});
      next.events.push({id:randomUUID(),type:'workflow.pipelines.updated',workflowId:id,revision:next.revision,at:new Date().toISOString(),before:structuredClone(flow),after:structuredClone(after)});
      await record.write(next);return next;
    }finally{await lock();}
  }};
}

export function withWorkflowGraph(base,registry,skills,domains){
  const nodes=(base.nodes||[]).filter(n=>!['workflow','stage','skill'].includes(n.kind));
  const edges=(base.edges||[]).filter(e=>!e.source.startsWith('workflow:')&&!e.source.startsWith('stage:')&&!e.target.startsWith('stage:'));
  const add=(id,label,kind,domain,extra={})=>{nodes.push({id,label,kind,domain,...extra});return id;};
  const link=(source,target,relation)=>edges.push({source,target,relation,basis:`registry/workflows.json revision ${registry.revision}`});
  for(const d of domains)if(!nodes.some(n=>n.id==='domain:'+d.id))add('domain:'+d.id,d.name,'domain',d.id);
  for(const s of skills)add('skill:'+s.id,s.name,'skill',s.domain,{refId:s.id,path:`skills/${s.id}/SKILL.md`,sha256:s.sha256,summary:s.description});
  for(const w of registry.compiledWorkflows){
    const raw=registry.workflows.find(d=>d.id===w.id);
    const id=add('workflow:'+w.id,w.name,'workflow',w.domain,{refId:w.id,summary:w.description,required:w.id===COMMON_WORKFLOW,mapStages:workflowMapStages(raw)});
    link('domain:'+w.domain,id,'contains');let previous;
    for(const [index,s]of w.stages.entries()){
      const sid=add('stage:'+w.id+':'+s.id,s.name,'stage',w.domain,{workflowId:w.id,order:index+1,sourceWorkflowId:s.sourceWorkflowId,phase:s.phase,mode:s.mode||'parallel'});link(id,sid,'has-stage');
      if(previous)link(previous,sid,'next');for(const skill of s.skills)link(sid,'skill:'+skill,'uses-skill');previous=sid;
    }
    if(w.id!==COMMON_WORKFLOW)link(id,'workflow:'+COMMON_WORKFLOW,'requires-workflow');
    for(const child of workflowReferences(raw))link(id,'workflow:'+child,'includes-workflow');
  }
  const ids=new Set(nodes.map(n=>n.id)),unique=new Map(edges.filter(e=>ids.has(e.source)&&ids.has(e.target)).map(e=>[[e.source,e.target,e.relation].join('|'),e]));
  return {...base,nodes,edges:[...unique.values()]};
}
