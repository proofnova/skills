export const COMMON_ID='snc-common';
export const stageTasks=stage=>stage.tasks||stage.skills.map((pieceId,i)=>({id:'piece-'+i,pieceId}));
export const workflowReferences=workflow=>[
  ...(workflow.pipelines||[]).map(p=>p.workflowId),
  ...workflow.stages.flatMap(s=>(s.tasks||[]).filter(t=>t.workflowId).map(t=>t.workflowId))
];

// Display references as one business object; execution keeps its expanded snapshot.
export function workflowMapStages(workflow){
  if(workflow.id===COMMON_ID)return [];
  const result=[];
  if(workflow.requiredWorkflowId===COMMON_ID)result.push({id:'required-common',name:'필수 공통 업무',mode:'sequential',tasks:[{pieceId:'workflow:'+COMMON_ID}]});
  const pipelines=after=>{for(const p of (workflow.pipelines||[]).filter(p=>p.afterStageId===after))result.push({id:'pipeline:'+p.id,name:'연결 업무',mode:'sequential',tasks:[{pieceId:'workflow:'+p.workflowId}]});};
  pipelines('start');
  for(const s of workflow.stages){
    result.push({id:s.id,name:s.name,mode:s.mode||'sequential',tasks:stageTasks(s).map(t=>({pieceId:t.workflowId?'workflow:'+t.workflowId:'skill:'+t.pieceId}))});pipelines(s.id);
  }
  return result;
}
