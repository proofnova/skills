import {randomUUID} from 'node:crypto';

export function upgradeTemplates(value,defaults){
  const before=new Map(value.workflows.map(w=>[w.id,w])),changes=[];
  const workflows=defaults.workflows.map(template=>{
    const saved=before.get(template.id);
    if(!saved){const after=structuredClone(template);changes.push({before:null,after});return after;}
    const newer=(template.contentVersion||1)>(saved.contentVersion||1);
    if(!newer)return template.id==='snc-common'?structuredClone(template):{...template,...saved,requiredWorkflowId:'snc-common',pipelines:saved.pipelines||[]};
    const stages=saved.stages.map(old=>{
      const base=template.stages.find(s=>s.id===old.id);if(!base)return structuredClone(old);
      const stage={...structuredClone(old),...structuredClone(base),name:old.name||base.name,skills:[...new Set([...base.skills,...old.skills])]};
      if(old.tasks){stage.tasks=structuredClone(old.tasks);const known=new Set(stage.tasks.map(t=>t.pieceId));for(const id of base.skills)if(!known.has(id))stage.tasks.push({id:'template-'+id,pieceId:id});stage.skills=[...new Set(stage.tasks.filter(t=>t.pieceId).map(t=>t.pieceId))];}
      return stage;
    });
    for(const stage of template.stages)if(!stages.some(s=>s.id===stage.id))stages.push(structuredClone(stage));
    const after=template.id==='snc-common'?structuredClone(template):{...saved,...structuredClone(template),name:saved.name||template.name,pipelines:structuredClone(saved.pipelines||[]),stages,inputs:[...new Set([...template.inputs,...saved.inputs])],acceptance:[...new Set([...template.acceptance,...saved.acceptance])]};
    changes.push({before:structuredClone(saved),after:structuredClone(after)});return after;
  });
  workflows.push(...value.workflows.filter(w=>w.id!=='snc-desktop'&&!defaults.workflows.some(d=>d.id===w.id)));
  const revision=(value.revision||1)+(changes.length?1:0);
  const events=[...(value.events||[]),...changes.map(change=>({id:randomUUID(),type:change.before?'workflow.template.upgraded':'workflow.template.added',workflowId:change.after.id,revision,at:new Date().toISOString(),...change}))];
  return {...value,revision,events,workflows};
}
