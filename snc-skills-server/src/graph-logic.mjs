import {workflowMapStages} from './workflow-definition.mjs';
export function workflowFocus(graph, workflowId) {
  if (!workflowId || workflowId === 'all') return [];
  const focus = new Set([`workflow:${workflowId}`]);
  for (const edge of graph.edges) if (edge.source === `workflow:${workflowId}`&&['has-stage','uses-skill'].includes(edge.relation)) focus.add(edge.target);
  for (const edge of graph.edges) if (focus.has(edge.source) && edge.relation === 'uses-skill') focus.add(edge.target);
  return [...focus];
}
export function selectionNeighborhood(graph, selectedId) {
  if (!graph.nodes.some(node => node.id === selectedId)) return null;
  const related = new Set();
  for (const edge of graph.edges) {
    if (edge.source === selectedId && edge.target !== selectedId) related.add(edge.target);
    if (edge.target === selectedId && edge.source !== selectedId) related.add(edge.source);
  }
  return { selectedId, related, active: new Set([selectedId, ...related]) };
}
export function subgraph(graph, kinds) {
  const nodes=graph.nodes.filter(n=>kinds.includes(n.kind)), ids=new Set(nodes.map(n=>n.id));
  return {nodes,edges:graph.edges.filter(e=>ids.has(e.source)&&ids.has(e.target))};
}
export function knowledgeScope(graph, domain='all') {
  const base=subgraph(graph,['knowledge','concept','source','file','symbol','function','class','module','resource','entity']);
  if(domain==='all')return base;
  const focus=new Set(base.nodes.filter(n=>n.domain===domain&&n.kind!=='source').map(n=>n.id));
  for(const edge of base.edges)if(focus.has(edge.source)&&['cites','explains','related-to','used-by','supports'].includes(edge.relation))focus.add(edge.target);
  const nodes=base.nodes.filter(n=>focus.has(n.id)),ids=new Set(nodes.map(n=>n.id));return {nodes,edges:base.edges.filter(e=>ids.has(e.source)&&ids.has(e.target))};
}
export function taskSnapshotGraph(task) {
  const definitions=task.workflowSnapshot?.composition?.definitions;
  const raw=definitions?.find(w=>w.id===task.workflowId);
  const mapStages=raw?(raw.id==='snc-common'?[{id:'common-core',mode:'sequential',tasks:[{pieceId:'workflow:snc-common'}]}]:workflowMapStages(raw)):undefined;
  const nodes=[{id:`task:${task.id}`,refId:task.id,label:task.title,kind:'task',domain:task.domain,revision:task.revision,mapStages}],edges=[];
  const displayed=new Set((mapStages||[]).flatMap(s=>s.tasks.map(t=>t.pieceId)));
  if(definitions)for(const w of definitions){
    if(!displayed.has('workflow:'+w.id))continue;
    const common=task.stages.filter(s=>s.phase==='common'),completed=common.filter(s=>s.status==='done').length;
    nodes.push({id:'workflow:'+w.id,refId:w.id,label:w.name,kind:'workflow',domain:w.domain,required:w.id==='snc-common',nestedOnly:true,historical:true,summary:w.description,...(w.id==='snc-common'?{completed,totalStages:common.length,status:common.some(s=>s.status==='blocked')?'blocked':completed===common.length?'done':common.some(s=>s.status!=='ready')?'in_progress':'ready'}:{})});
  }
  let previous;
  for(const stage of task.stages){const id=`task-stage:${task.id}:${stage.id}`;nodes.push({id,label:stage.name,kind:'task-stage',domain:task.domain,status:stage.status,evidence:stage.evidence,stageId:stage.id,mode:stage.mode,phase:stage.phase});edges.push({source:`task:${task.id}`,target:id,relation:'has-stage',basis:'저장된 업무 revision '+task.revision});if(previous)edges.push({source:previous,target:id,relation:'next',basis:'saved stage order'});
    for(const sid of stage.skills||[]){const snapshot=task.skillSnapshot?.find(s=>s.id===sid);if(!nodes.some(n=>n.id==='skill:'+sid))nodes.push({id:'skill:'+sid,refId:sid,label:snapshot?.name||sid,kind:'skill',domain:task.domain,sha256:snapshot?.sha256,path:snapshot?.path,summary:snapshot?.description});edges.push({source:id,target:'skill:'+sid,relation:'uses-skill',basis:'saved workflow snapshot'});}previous=id;}
  return {nodes,edges};
}
