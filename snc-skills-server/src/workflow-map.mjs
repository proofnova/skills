import {buildWorkflowMap,layoutSelectedWorkflow} from './workflow-layout.mjs';
import {workflowFocus} from './graph-logic.mjs';
const palette={development:'#82b4ff',code:'#b5a1ff',testing:'#73dec3',esh:'#f2c078',erp:'#8cbcff',operations:'#f098a8',desktop:'#b3b9ff',knowledge:'#72d6f0',common:'#72d6f0'};
const ns='http://www.w3.org/2000/svg';
export function workflowInitials(node){
  const id=node.refId||node.id.replace(/^workflow:/,'');
  const known={'snc-common':'CM','snc-development':'DV','snc-code':'CD','snc-testing':'QA','snc-esh':'ESH','snc-erp':'ERP','snc-monitoring':'MON','snc-desktop':'DA'};
  if(known[id])return known[id];
  const words=(node.label.match(/[\p{L}\p{N}]+/gu)||[]).filter(word=>word.toUpperCase()!=='SNC');
  return (words.length>1?words.slice(0,2).map(word=>word[0]).join(''):words[0]?.slice(0,2)||'WF').toUpperCase();
}
export function skillInitials(node){
  if(node.initials)return node.initials;
  if((node.refId||node.id).endsWith('knowledge-recall'))return 'KR';
  if((node.refId||node.id).endsWith('knowledge-update'))return 'KU';
  const words=(node.refId||node.id).replace(/^skill:/,'').replace(/^snc-/,'').split('-');
  if(words.length>1&&Object.hasOwn(palette,words[0]))words.shift();
  return (words.length===1?words[0].slice(0,2):words.map(w=>w[0]).join('').slice(0,3)).toUpperCase();
}
// Use the original piece-map layout with SNC source relations and saved snapshots.
export function workflowProjection(graph,selectedOwner){
  const byId=new Map(graph.nodes.map(n=>[n.id,n])),stagesByOwner=new Map();
  const workflows=graph.nodes.filter(n=>!n.nestedOnly&&(n.kind==='task'||n.kind==='workflow'&&n.id!=='workflow:snc-common')).map(owner=>{
    const stages=graph.edges.filter(e=>e.source===owner.id&&e.relation==='has-stage').map(e=>byId.get(e.target)).filter(Boolean).sort((a,b)=>(a.order||0)-(b.order||0));
    stagesByOwner.set(owner.id,stages);
    const steps=owner.mapStages?structuredClone(owner.mapStages):stages.map(s=>{const tasks=graph.edges.filter(e=>e.source===s.id&&e.relation==='uses-skill').map(e=>({pieceId:e.target}));return {id:s.id,mode:s.mode||'parallel',tasks:tasks.length?tasks:[{pieceId:s.id}]};});
    const shared=graph.edges.filter(e=>e.source===owner.id&&e.relation==='uses-skill').map(e=>e.target);
    for(const id of shared.filter(id=>!steps.some(s=>s.tasks.some(t=>t.pieceId===id)))){
      const step={id:owner.id+':'+id,tasks:[{pieceId:id}]};
      if(id.endsWith('knowledge-recall'))steps.unshift(step);else steps.push(step);
    }
    return {id:owner.id,name:owner.label,description:owner.summary||'',stages:steps.map((s,i)=>({...s,mode:s.mode||'parallel',dependsOn:i?[steps[i-1].id]:[]}))};
  });
  let layout=buildWorkflowMap(workflows);
  if(selectedOwner)layout=layoutSelectedWorkflow(layout,selectedOwner);
  // A map object represents an identity. Repeated pipeline occurrences remain
  // in the source routes and execution snapshot, never as duplicate objects.
  const identities=new Map(),aliases=new Map(),unique=[];
  for(const original of layout.nodes){
    if(['start','end'].includes(original.type)){unique.push({...original});aliases.set(original.key,original.key);continue;}
    let node=identities.get(original.label);
    if(!node){node={...original,type:'piece',workflows:new Set(original.workflows),occurrences:[]};identities.set(original.label,node);unique.push(node);}
    for(const id of original.workflows)node.workflows.add(id);
    node.occurrences.push({key:original.key,stage:original.stage});
    aliases.set(original.key,node.key);
  }
  const edges=new Map();
  for(const edge of layout.edges){
    const from=aliases.get(edge.from),to=aliases.get(edge.to);if(!from||!to||from===to)continue;
    const key=from+'>'+to;
    if(!edges.has(key))edges.set(key,{...edge,from,to,workflows:new Set()});
    for(const id of edge.workflows)edges.get(key).workflows.add(id);
  }
  layout={...layout,nodes:unique,edges:[...edges.values()]};
  for(const n of layout.nodes)n.source=byId.get(['start','end'].includes(n.type)?[...n.workflows][0]:n.label);
  if(selectedOwner){
    const route=layout.routes.get(selectedOwner),start=layout.nodes.find(n=>n.key===route?.start),end=layout.nodes.find(n=>n.key===route?.end);
    const starts=layout.nodes.filter(n=>n.type==='start');
    const center=starts.reduce((sum,n)=>sum+n.y,0)/Math.max(1,starts.length);
    const left=start?.x??Math.min(...starts.map(n=>n.x));
    const right=end?.x??Math.max(...layout.nodes.filter(n=>n.type==='end').map(n=>n.x));
    const active=layout.nodes.filter(n=>!['start','end'].includes(n.type)&&(n.workflows.has(selectedOwner)||n.source?.id===selectedOwner)).sort((a,b)=>(a.stage||0)-(b.stage||0)||a.x-b.x||a.y-b.y);
    active.forEach((node,index)=>{node.x=left+92+(index+1)*(right-left-184)/(active.length+1);node.y=center;});
    if(start)start.y=center;if(end)end.y=center;
    const occupied=[...active,...[start,end].filter(Boolean)];
    const extent=n=>['start','end'].includes(n.type)?{w:92,h:27}:n.source?.kind==='workflow'?{w:26,h:26}:{w:23,h:23};
    for(const node of layout.nodes.filter(n=>!occupied.includes(n))){
      let attempts=0;
      while(occupied.some(o=>Math.abs(o.x-node.x)<extent(node).w+extent(o).w+8&&Math.abs(o.y-node.y)<extent(node).h+extent(o).h+8)&&attempts++<100)node.y+=60;
      occupied.push(node);
    }
    for(const node of layout.nodes)node.obscured=false;
  }
  return {...layout,byId,stagesByOwner,sourceGraph:graph};
}
// view: a previous viewState() of the same map, so a redraw keeps the reader's zoom and position.
export function createWorkflowMap(container,{graph,focusIds=[],onSelect=()=>{},onHover=()=>{},onOpen=()=>{},labels={},view:previous}){
  const doc=container.ownerDocument,controller=new AbortController(),signal=controller.signal;
  const make=(tag,attrs={},text)=>{const el=doc.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))el.setAttribute(k,String(v));if(text!==undefined)el.textContent=text;return el;};
  const viewport=doc.createElement('div');viewport.className='workflow-map';
  const svg=make('svg',{class:'workflow-map-svg',role:'group','aria-label':labels.map||'전체 업무와 이니셜 조각 스킬 2D 연결 지도'});
  viewport.append(svg);container.append(viewport);
  const defs=make('defs'),marker=make('marker',{id:'snc-workflow-arrow',viewBox:'0 0 8 8',refX:7,refY:4,markerWidth:5,markerHeight:5,orient:'auto'});
  marker.append(make('path',{d:'M0 0 L8 4 L0 8 Z',fill:'var(--theme-accent, #235fc1)'}));defs.append(marker);svg.append(defs);
  const world=make('g');svg.append(world);
  const popup=doc.createElement('div');popup.className='workflow-popup';popup.id='workflow-piece-popup';popup.setAttribute('role','tooltip');popup.hidden=true;viewport.append(popup);
  let focus=new Set(focusIds),selected=null,owner=graph.nodes.find(n=>n.kind==='task'||n.kind==='workflow'&&focus.has(n.id))?.id;
  selected=owner||null;
  let layout,positions,center={x:640,y:480},cameraTarget={...center},zoom=1,frame=0,drag=null,moved=false,renderController,pinned=null,popupId=null,popupKey=null;
  // Once the reader zooms or pans, selections move the camera without changing the zoom.
  let manual=false;
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const view=()=>{const width=viewport.clientWidth||1000,height=viewport.clientHeight||540,span=1440/zoom;return {w:span,h:span*height/width};};
  function camera(target,animate=true){
    cameraTarget={x:target.x,y:target.y};
    cancelAnimationFrame(frame);const from={...center},start=performance.now();
    const tick=time=>{const t=animate&&!reduce?Math.min(1,(time-start)/280):1,e=1-(1-t)**3;center={x:from.x+(target.x-from.x)*e,y:from.y+(target.y-from.y)*e};const v=view();svg.setAttribute('viewBox',`${center.x-v.w/2} ${center.y-v.h/2} ${v.w} ${v.h}`);positionPopup();if(t<1)frame=requestAnimationFrame(tick);};
    frame=requestAnimationFrame(tick);
  }
  function fit(target){
    const x=layout.nodes.map(n=>n.x),y=layout.nodes.map(n=>n.y);
    target ||= {x:(Math.min(...x)+Math.max(...x))/2,y:(Math.min(...y)+Math.max(...y))/2};
    const halfW=Math.max(...x.map(v=>Math.abs(v-target.x)))+140,halfH=Math.max(...y.map(v=>Math.abs(v-target.y)))+78,aspect=(viewport.clientWidth||1000)/(viewport.clientHeight||540);
    zoom=1440/Math.max(halfW*2,halfH*2*aspect);camera(target,false);
  }
  const place=(target,animate=true)=>{if(manual){if(target)camera(target,animate);}else fit(target);};
  function routeTarget(id){const route=layout.routes.get(id),start=positions.get(route?.start),end=positions.get(route?.end);return start?{x:(start.x+end.x)/2,y:start.y}:layout.nodes.find(n=>n.source?.id===id);}
  function render(){
    renderController?.abort();renderController=new AbortController();
    layout=workflowProjection(graph,owner);positions=new Map(layout.nodes.map(n=>[n.key,n]));world.replaceChildren();
    const chosen=selected&&layout.byId.get(selected);
    const active=chosen?.kind==='task'?new Set(graph.nodes.map(n=>n.id)):chosen?new Set(workflowFocus(graph,chosen.refId)):new Set();
    const visualActive=node=>node?.source?.id===selected||node?.workflows.has(owner);
    for(const edge of layout.edges){
      const a=positions.get(edge.from),b=positions.get(edge.to);if(!a?.source||!b?.source)continue;
      const ax=a.x+(a.type==='start'?92:a.source.kind==='workflow'?26:22),bx=b.x-(b.type==='end'?92:b.source.kind==='workflow'?26:22),dx=Math.max(25,Math.abs(bx-ax)*.45),hot=visualActive(a)&&visualActive(b)&&edge.workflows.has(owner);
      world.append(make('path',{class:'workflow-link','data-highlight':!chosen?'idle':hot?'focused':'muted','marker-end':'url(#snc-workflow-arrow)',d:`M ${ax} ${a.y} C ${ax+dx} ${a.y} ${bx-dx} ${b.y} ${bx} ${b.y}`}));
    }
    for(const n of layout.nodes){
      const node=n.source;if(!node)continue;
      const endpoint=['start','end'].includes(n.type),business=endpoint||['workflow','task'].includes(node.kind),state=node.id===selected?'selected':!chosen?'idle':visualActive(n)?'focused':'muted';
      const g=make('g',{class:`workflow-object ${endpoint?'endpoint':business?'embedded-workflow':'skill-object'}`,transform:`translate(${n.x} ${n.y})`,'data-node-id':node.id,'data-map-key':n.key,'data-highlight':state,'data-map-x':n.x,'data-map-y':n.y,role:'button',tabindex:0,'aria-label':`${node.label}${endpoint?n.type==='start'?` · ${labels.owner||'업무'} 시작`:` · ${labels.owner||'업무'} 끝`:business?' · 연결 업무':''}`});
      if(business)g.setAttribute('aria-pressed',String(node.id===selected));else g.setAttribute('aria-expanded','false');
      g.style.setProperty('--node-color',palette[node.domain]||'#8cbcff');g.append(make('title',{},node.label+' · '+(node.refId||node.id)));
      if(endpoint){
        g.append(make('rect',{x:-92,y:-27,width:184,height:54,rx:12}));
        g.append(make('text',{class:'workflow-endpoint-title',x:0,y:-1},node.label.length>17?node.label.slice(0,16)+'…':node.label),make('text',{class:'workflow-endpoint-caption',x:0,y:15},n.type==='start'?(labels.start||'WORKFLOW START'):(labels.end||'WORKFLOW END')));
      }else if(business){
        g.append(make('circle',{r:26}),make('text',{class:'workflow-initial',dy:'.35em'},workflowInitials(node)));
        if(node.status)g.append(make('circle',{class:`workflow-status ${node.status}`,cx:22,cy:20,r:5}));
        if(node.completed!==undefined){g.dataset.completed=String(node.completed);g.dataset.totalStages=String(node.totalStages);}
      }else{
        g.append(make('circle',{r:23}),make('text',{class:'workflow-initial',dy:'.35em'},skillInitials(node)));
        if(n.stage){
          const stages=(layout.stagesByOwner.get(owner)||[]).filter(s=>s.phase!=='common'),stage=stages.find(s=>s.id===node.id||graph.edges.some(e=>e.source===s.id&&e.target===node.id&&e.relation==='uses-skill'));
          const phaseNumbers=labels.phaseNumbers?(layout.byId.get(owner)?.mapStages||[]).map((s,i)=>s.tasks.some(t=>t.pieceId===node.id)?String(i+1).padStart(2,'0'):null).filter(Boolean).join('·'):null;
          const label=make('text',{class:'workflow-step',y:-36},labels.phaseNumbers?phaseNumbers:stage?String(stages.indexOf(stage)+1).padStart(2,'0'):node.id.endsWith('knowledge-recall')?'IN':'OUT');
          if(stage){label.setAttribute('data-stage-id',stage.id);label.append(make('title',{},stage.label+(stage.status?' · '+stage.status:'')));}
          g.append(label);if(stage?.status)g.append(make('circle',{class:`workflow-status ${stage.status}`,cx:19,cy:18,r:5}));
        }
      }
      const activate=()=>business?select(node.id===selected?null:node.id):showPopup(node.id,true,n.key);
      g.addEventListener('click',()=>{if(!moved)activate();},{signal:renderController.signal});
      g.addEventListener('focus',()=>{if(!business)showPopup(node.id,false,n.key);},{signal:renderController.signal});
      g.addEventListener('blur',()=>{if(!pinned)clearPopup();},{signal:renderController.signal});
      g.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();activate();if(business)[...world.querySelectorAll('[data-node-id]')].find(el=>el.dataset.nodeId===node.id)?.focus({preventScroll:true});}},{signal:renderController.signal});world.append(g);
    }
    Object.assign(viewport.dataset,{selected:selected||'',total:String(graph.nodes.length),focused:String(active.size),dimmed:String(chosen?graph.nodes.length-active.size:0),objects:String(layout.nodes.length)});
  }
  function clearPopup(){
    pinned=null;popupId=null;popupKey=null;popup.hidden=true;viewport.dataset.pinned='';
    for(const el of world.querySelectorAll('[aria-expanded]')){el.setAttribute('aria-expanded','false');el.removeAttribute('aria-describedby');}
  }
  function positionPopup(){
    if(popup.hidden)return;
    const anchor=[...world.querySelectorAll('[data-node-id]')].find(el=>popupKey?el.dataset.mapKey===popupKey:el.dataset.nodeId===popupId);
    const r=viewport.getBoundingClientRect(),a=(anchor?.querySelector('circle')||anchor)?.getBoundingClientRect();
    const x=a?a.x+a.width/2-r.x:r.width/2,y=a?a.y-r.y:r.height/2;
    popup.style.left=Math.max(10,Math.min(r.width-popup.offsetWidth-10,x-popup.offsetWidth/2))+'px';
    const above=y-popup.offsetHeight-14,below=a?a.bottom-r.y+14:y+20;
    popup.style.top=Math.max(10,Math.min(r.height-popup.offsetHeight-10,above>=10?above:below))+'px';
  }
  function showPopup(id,pin=false,key=null){
    if(pin&&pinned===id){clearPopup();return;}
    if(!pin&&pinned)return;
    const node=graph.nodes.find(n=>n.id===id);if(!node)return;
    pinned=pin?id:null;popupId=id;popupKey=key;viewport.dataset.pinned=pinned||'';
    popup.replaceChildren();
    const title=doc.createElement('b');title.textContent=node.label;
    const text=doc.createElement('p');text.textContent=node.summary||node.evidence||graph.edges.filter(e=>e.source===id&&e.relation==='uses-skill').map(e=>layout.byId.get(e.target)?.label).filter(Boolean).join(' · ')||'저장된 업무 구성에서 연결된 조각입니다.';
    const help=doc.createElement('small');help.textContent=pin?'설명 고정됨 · 같은 객체를 다시 누르면 닫힙니다.':'클릭하면 설명을 고정합니다.';
    popup.append(title,text,help);
    if(pin){
      if(node.openTarget){const open=doc.createElement('button');open.type='button';open.className='text-link workflow-popup-document';open.textContent=(node.openTarget.kind==='employee'?'직원':'업무')+' 열기 ↗';open.onclick=()=>onOpen(node.openTarget);popup.append(open);}
      else if(node.kind==='skill'&&node.refId){const open=doc.createElement('button');open.type='button';open.className='text-link workflow-popup-document';open.dataset.doc=node.refId;open.dataset.kind='skill';open.textContent='스킬 원문 조회 ↗';popup.append(open);}
      const close=doc.createElement('button');close.type='button';close.className='workflow-popup-close';close.textContent='×';close.setAttribute('aria-label','설명 닫기');close.onclick=clearPopup;popup.append(close);
    }
    popup.hidden=false;
    popup.setAttribute('role',pin?'dialog':'tooltip');popup.setAttribute('aria-label',node.label);
    for(const el of world.querySelectorAll('[aria-expanded]')){const hit=el.dataset.nodeId===id;el.setAttribute('aria-expanded',String(pin&&hit));if(hit)el.setAttribute('aria-describedby',popup.id);else el.removeAttribute('aria-describedby');}
    positionPopup();
  }
  function select(id){
    const node=graph.nodes.find(n=>n.id===id);
    if(node&&!['workflow','task'].includes(node.kind)){showPopup(id,true);return;}
    clearPopup();selected=node?.id||null;
    if(node&&['workflow','task'].includes(node.kind)){owner=node.id;focus=new Set(node.kind==='workflow'?workflowFocus(graph,node.refId):graph.nodes.map(n=>n.id));}
    if(!node){owner=graph.nodes.find(n=>n.kind==='task')?.id;selected=owner||null;focus.clear();}render();
    let target=layout.nodes.find(n=>n.key===layout.routes.get(selected)?.start)||layout.nodes.find(n=>n.source?.id===selected);
    if(node&&['workflow','task'].includes(node.kind)){const route=layout.routes.get(node.id),end=positions.get(route?.end);if(target)place(end?{x:(target.x+end.x)/2,y:target.y}:target);}
    else if(target)camera(target);else if(!manual)fit();onHover(null);onSelect(node||null);
  }
  svg.addEventListener('pointermove',e=>{
    if(drag){const v=view(),dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(Math.hypot(dx,dy)>5)moved=manual=true;if(moved)camera({x:drag.center.x-dx*v.w/viewport.clientWidth,y:drag.center.y-dy*v.h/viewport.clientHeight},false);return;}
    const business=e.target.closest('.embedded-workflow');onHover(business?layout.byId.get(business.dataset.nodeId):null,e);
    const hit=e.target.closest('.skill-object');if(hit)showPopup(hit.dataset.nodeId,false,hit.dataset.mapKey);else if(!pinned)clearPopup();
  },{signal});
  viewport.addEventListener('pointerleave',()=>{onHover(null);if(!pinned)clearPopup();},{signal});
  svg.addEventListener('pointerdown',e=>{if(e.button!==0)return;cancelAnimationFrame(frame);moved=false;drag={x:e.clientX,y:e.clientY,center:{...center}};},{signal});
  doc.defaultView.addEventListener('pointerup',()=>{drag=null;},{signal});
  svg.addEventListener('click',e=>{if(!moved&&!e.target.closest('[data-node-id]'))select(null);},{signal});
  svg.addEventListener('wheel',e=>{e.preventDefault();manual=true;zoom=Math.max(.25,Math.min(5,zoom*(e.deltaY>0?.9:1.1)));camera(center,false);},{signal,passive:false});
  viewport.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();if(popupId){clearPopup();e.stopPropagation();}else select(null);}},{signal});
  const observer=new ResizeObserver(()=>{if(manual)camera(cameraTarget,false);else fit(cameraTarget);});observer.observe(viewport);
  render();
  if(previous?.manual&&Number.isFinite(previous.zoom)&&Number.isFinite(previous.center?.x)&&Number.isFinite(previous.center?.y)){
    // Same zoom and position as before the redraw; a newly chosen route is brought into view at that zoom.
    manual=true;zoom=Math.max(.25,Math.min(5,previous.zoom));center={...previous.center};cameraTarget={...center};
    camera(previous.owner!==owner&&owner?routeTarget(owner)??center:center,previous.owner!==owner);
  }else fit(routeTarget(owner));
  return {available:true,select,setFocus(ids){clearPopup();focus=new Set(ids);owner=graph.nodes.find(n=>focus.has(n.id)&&['workflow','task'].includes(n.kind))?.id;selected=owner||null;render();place(routeTarget(owner));},reset(){manual=false;select(null);},viewState(){return {center:{...cameraTarget},zoom,manual,owner:owner??null};},zoom(factor){manual=true;zoom=Math.max(.25,Math.min(5,zoom/factor));camera(center,false);},rotate(){return false;},dispose(){controller.abort();renderController?.abort();observer.disconnect();cancelAnimationFrame(frame);viewport.remove();}};
}
