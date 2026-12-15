import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {targetPlan,validateOrganization} from '../src/organization-model.mjs';
import {routeCommand} from '../src/command-router.mjs';
import {changeCache,recordVersion} from './state-record.mjs';
import {readSkill} from './skill-source.mjs';
import {analyzeProject} from './knowledge-maps.mjs';

export class ConsoleProblem extends Error {
  constructor(code,status=400){super(code);this.code=code;this.status=status;}
}
const check=(yes,code,status=409)=>{if(!yes)throw new ConsoleProblem(code,status);};
export const consoleRevision=(organizationRevision,workflowRevision)=>`${organizationRevision}:${workflowRevision}`;
export async function createConsoleOperations({root,bank,workflowStore,organizationStore,desktopPolicy,skillsRoot}){
  const catalogFile=path.join(root,'config/catalog.json');
  const readCatalog=changeCache(()=>recordVersion(catalogFile),async()=>JSON.parse(await readFile(catalogFile,'utf8')));
  async function snapshot(){
    const organization=await (organizationStore.view??organizationStore.get)(),definitions=await (workflowStore.view??workflowStore.get)();
    validateOrganization(organization,definitions.workflows);
    const catalog=await readCatalog();
    return {...organization,workflows:definitions.workflows,compiled:definitions.compiledWorkflows,
      organizationRevision:organization.revision,workflowRevision:definitions.revision,
      revision:consoleRevision(organization.revision,definitions.revision),
      pieces:catalog.skills.map(s=>({...s,availability:'AVAILABLE'}))};
  }
  function prepare(s,input){
    check(input.expectedRevision===s.revision,'REVISION_CONFLICT');
    let prepared;
    try{prepared=targetPlan(s,input.prompt!==undefined?{prompt:input.prompt}:{kind:input.type==='business'?'workflow':input.type,targetId:input.target,request:input.request},{maxRequest:8000});}
    catch(e){throw new ConsoleProblem(e.status===404?'COMMAND_TARGET_NOT_FOUND':e.status===409?'COMMAND_TARGET_AMBIGUOUS':'CONSOLE_INVALID_INPUT',e.status||400);}
    const target={type:prepared.kind==='workflow'?'business':prepared.kind,id:prepared.targetId,name:prepared.targetName};
    const assignments=prepared.assignments.map(a=>{
      const eligibleBusinesses=a.workflowCandidates.map(id=>s.workflows.find(w=>w.id===id));
      const contracts=eligibleBusinesses.flatMap(w=>w.stages.map(stage=>stage.contract).filter(Boolean));
      return {...a,employee:a.employee||s.employees.find(e=>e.id===a.employeeId),eligibleBusinesses,
        instruction:a.instruction||prepared.request,
        expectedOutput:a.expectedOutput||contracts.flatMap(c=>c.outputs||[]).join(' · ')||'등록 업무 단계의 산출물·근거 확인',
        acceptance:a.acceptance||contracts.flatMap(c=>c.checks||[]).join(' · ')||'등록 업무의 완료 조건과 실제 근거 확인'};
    });
    const pipelines=prepared.workflowDefinitions.map(w=>{
      const flow=s.compiled.find(f=>f.id===w.id);
      return {id:w.id,name:w.name,commonOwner:'snc-common',skills:[...new Set(flow.stages.flatMap(stage=>stage.skills||[]))],
        stages:flow.stages.map(({id,name,skills,mode,contract,gate,instanceId,sourceWorkflowId,sourceStageId,phase,tasks})=>({
          id,name,skills:skills||[],mode,contract,gate,instanceId,sourceWorkflowId,sourceStageId,phase,
          supportSkills:tasks?.flatMap(task=>task.supportSkills??[]),
        })),
        workflowNames:Object.fromEntries((flow.composition?.definitions??[]).map(({id,name})=>[id,name]))};
    });
    const snapshot=({id,name,stages})=>({id,name,stages:stages?.map(({id,name,mode,tasks})=>({
      id,name,mode,tasks:tasks?.map(({id,employeeId,workflowId})=>({id,employeeId,workflowId})),
    }))});
    const history={target:snapshot(prepared.targetSnapshot),
      employees:[...new Map(assignments.filter(item=>item.employee).map(item=>[item.employee.id,snapshot(item.employee)])).values()]};
    return {request:{target,assignments,userRequest:prepared.request,workflowRevision:s.revision,
      organizationRevision:s.organizationRevision,execution:'HANDOFF_ONLY',guidance:prepared.guidance},pipelines,history};
  }
  return {
    snapshot,
    async assertRevision(revision){check((await snapshot()).revision===revision,'REVISION_CONFLICT');},
    async command(input){const s=await snapshot();return prepare(s,input);},
    // routed: the target already decided for this line (the rules' or a model's choice); otherwise the rules decide.
    async consoleCommand({target,prompt,expectedRevision,routed:decided}){
      const s=await snapshot();check(expectedRevision===s.revision,'REVISION_CONFLICT');
      let input,selectedBy;
      if(target){input={type:target.type,target:target.id,request:prompt};selectedBy='SELECTED_SCOPE';}
      else if(/^\s*(?:프로젝트|직원|업무)\s/u.test(prompt)){input={prompt};selectedBy='EXPLICIT_COMMAND';}
      else{
        const routed=decided===undefined?routeCommand(s,prompt):decided;
        if(!routed)return null;
        input={type:routed.type,target:routed.id,request:prompt};selectedBy='AUTOMATIC';
      }
      const result=prepare(s,{...input,expectedRevision});
      return {selectedBy,pipelines:result.pipelines,history:result.history,prepared:result};
    },
    async skillContext(ids,revision){
      if(!ids.length)return [];
      const s=await snapshot();check(revision===s.revision,'REVISION_CONFLICT');
      return Promise.all(ids.map(async id=>{
        const piece=s.pieces.find(p=>p.id===id);check(piece,'CONSOLE_SKILL_UNAVAILABLE');
        const bytes=await readSkill(skillsRoot,id).catch(()=>{throw new ConsoleProblem('CONSOLE_SKILL_UNAVAILABLE');});check(createHash('sha256').update(bytes).digest('hex')===piece.sha256,'STALE_PIECE_CATALOG');
        return {id,name:piece.name,content:new TextDecoder('utf-8',{fatal:true}).decode(bytes)};
      }));
    },
    analyze:folder=>analyzeProject(bank,{root:folder,project:'SNC 명령 프롬프트 작업 전 분석'},desktopPolicy),
  };
}
