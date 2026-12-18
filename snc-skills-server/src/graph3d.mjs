import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { selectionNeighborhood } from './graph-logic.mjs';
export {workflowFocus,subgraph,knowledgeScope,taskSnapshotGraph} from './graph-logic.mjs';
export {createWorkflowMap} from './workflow-map.mjs';

const palette={development:'#68a5ff',code:'#b39cff',testing:'#66dfc1',esh:'#f2c078',erp:'#8cbcff',operations:'#f098a8',desktop:'#b3b9ff',common:'#72d6f0',openviking:'#72d6f0',knowledge:'#d2b4ff',snc:'#8cbcff'};
const radius={domain:8,workflow:7,stage:4.8,skill:4.8,knowledge:4.2,concept:3.3,source:2.5,task:7,event:3,'task-stage':4};
export function initials(node){
  if(node.kind==='workflow')return {development:'DV',code:'CD',testing:'QA',esh:'ESH',erp:'ERP',operations:'MON',desktop:'DA',common:'CM'}[node.domain]||'WF';
  if(['file','symbol','function','class','module','resource','entity'].includes(node.kind))return node.label.split(/[\s/._:-]+/).filter(Boolean).map(w=>w[0]).join('').slice(-3).toUpperCase()||({function:'FN',class:'CL',symbol:'SY',file:'FL',resource:'RS'}[node.kind]||'OB');
  if(node.kind==='concept')return node.label.slice(0,2);
  if(node.kind==='source')return node.label.split('.').filter(x=>!['www','com','org'].includes(x)).map(x=>x[0]).join('').slice(0,3).toUpperCase();
  if(node.kind==='domain')return {development:'DV',code:'CD',testing:'QA',esh:'ESH',erp:'ERP',operations:'MON',desktop:'DA',common:'CM',knowledge:'KN',openviking:'OV',snc:'SNC'}[node.domain]||'SN';
  if(node.kind==='task')return 'WK';if(node.kind==='event')return 'R'+(node.label.match(/\d+/)?.[0]||'');
  const id=(node.refId||node.id).split(':').pop().replace(/^snc-/,'');const words=id.split('-').filter(x=>!Object.keys(palette).includes(x));
  return words.map(x=>x[0]).join('').slice(0,3).toUpperCase()||node.label.slice(0,2);
}
export function createGraph3D(container,{graph,mode='knowledge',focusIds=[],onSelect=()=>{},onHover=()=>{}}){
  // host and handlers change when a kept map is put back on a new screen (attach); park() sets it aside meanwhile.
  let host=container,handlers={onSelect,onHover};
  const nodes=graph.nodes,ids=new Set(nodes.map(n=>n.id)); const edges=graph.edges.filter(e=>ids.has(e.source)&&ids.has(e.target));
  const backdrop = getComputedStyle(container).getPropertyValue('--theme-inset').trim() || '#edf4fb';
  const scene=new THREE.Scene();scene.background=new THREE.Color(backdrop);scene.fog=new THREE.FogExp2(backdrop,.00065);
  const camera=new THREE.PerspectiveCamera(48,1,1,3000);camera.position.set(180,230,640);
  let renderer;try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:true,powerPreference:'low-power'});}catch{return{dispose(){},select(){},setFocus(){},reset(){},zoom(){},rotate(){},available:false};}
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));renderer.outputColorSpace=THREE.SRGBColorSpace;container.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-label',mode==='workflows'?'SNC 전체 업무 3D 연결 지도':'SNC 지식 3D 연결 지도');renderer.domElement.setAttribute('role','img');
  const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.08;controls.minDistance=130;controls.maxDistance=1300;controls.maxPolarAngle=Math.PI*.92;controls.target.set(0,0,0);controls.update();controls.saveState();
  scene.add(new THREE.AmbientLight('#bcd7ff',2));const light=new THREE.DirectionalLight('#cfe4ff',3);light.position.set(100,200,150);scene.add(light);
  const grid=new THREE.GridHelper(1100,40,'#849fbe','#b9cde3');grid.position.y=-170;grid.material.transparent=true;grid.material.opacity=.25;scene.add(grid);
  const groups=[...new Set(nodes.map(n=>n.domain))];const positions=new Map(),meshes=new Map(),labels=new Map(),lines=[];const resources=[];
  const geometry=new THREE.SphereGeometry(1,16,12);resources.push(geometry);
  function drawLabel(canvas,node){const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);ctx.font='650 36px "SUIT Variable",sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#182a41';ctx.shadowColor="#ffffff";ctx.shadowBlur=3;ctx.fillText(initials(node),64,30);}
  groups.forEach((domain,groupIndex)=>{
    const angle=groupIndex/groups.length*Math.PI*2;const center=new THREE.Vector3(Math.cos(angle)*205,Math.sin(angle*2)*55,Math.sin(angle)*160);
    const list=nodes.filter(n=>n.domain===domain).sort((a,b)=>(a.kind==='domain'?-1:b.kind==='domain'?1:a.id.localeCompare(b.id)));
    list.forEach((node,index)=>{
      const theta=index*2.399963; const spread=mode==='workflows'?67:Math.max(85,Math.sqrt(list.length)*13);const r=spread*Math.cbrt(index/Math.max(1,list.length-1));
      const vertical=1-2*((index*.61803398875)%1);const point=center.clone().add(new THREE.Vector3(Math.cos(theta)*r,vertical*r*.9,Math.sin(theta)*r));
      if(node.kind==='domain'||node.kind==='workflow')point.copy(center).add(new THREE.Vector3(0,node.kind==='domain'?65:0,0));
      positions.set(node.id,point);const color=palette[node.domain]||'#8cbcff';
      const stateColor=node.status==='done'?'#66dfb4':node.status==='blocked'?'#f2c078':color;
      const material=new THREE.MeshStandardMaterial({color:stateColor,emissive:stateColor,emissiveIntensity:.13,metalness:.3,roughness:.32,transparent:true,opacity:.9,depthWrite:false});resources.push(material);
      const mesh=new THREE.Mesh(geometry,material);mesh.position.copy(point);const size=radius[node.kind]||4;mesh.scale.setScalar(size);mesh.userData={node,size};scene.add(mesh);meshes.set(node.id,mesh);
      const canvas=document.createElement('canvas');canvas.width=128;canvas.height=64;drawLabel(canvas,node);
      const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;const labelMaterial=new THREE.SpriteMaterial({map:texture,transparent:true,opacity:.92,depthWrite:false});resources.push(texture,labelMaterial);
      const label=new THREE.Sprite(labelMaterial);label.position.copy(point).add(new THREE.Vector3(0,size+10,0));label.scale.set(36,18,1);scene.add(label);labels.set(node.id,label);
    });
  });
  const bounds=new THREE.Box3().setFromPoints([...positions.values()]);const center=bounds.getCenter(new THREE.Vector3());
  for(const [id,point] of positions){point.sub(center);meshes.get(id).position.sub(center);labels.get(id).position.sub(center);}
  const extent=bounds.getBoundingSphere(new THREE.Sphere()).radius+30;
  controls.maxDistance=Math.max(1300,extent*6);camera.far=Math.max(3000,extent*10);camera.updateProjectionMatrix();
  for(const edge of edges){const a=positions.get(edge.source),b=positions.get(edge.target);const lineGeometry=new THREE.BufferGeometry().setFromPoints([a,b]);const material=new THREE.LineBasicMaterial({color:palette[nodes.find(n=>n.id===edge.source)?.domain]||'#8cbcff',transparent:true,opacity:.16,depthWrite:false});const line=new THREE.Line(lineGeometry,material);scene.add(line);lines.push({line,edge});resources.push(lineGeometry,material);}
  // dirty: the picture must be drawn again. The map draws only when something changed (camera moved or still easing,
  // auto-rotate, selection or focus, size, fonts), not every frame, so it uses no CPU while left alone.
  let focus=new Set(focusIds),selected=null,selection=null,dirty=true;
  function paint(){
    for(const [id,mesh] of meshes){
      const active=!focus.size||focus.has(id),near=selection?.active.has(id),chosen=id===selected;
      mesh.material.opacity=selected?(chosen?1:near?.95:.045):active?.94:.16;
      mesh.material.emissiveIntensity=selected?(chosen?.58:near?.24:.015):active?.16:.06;
      mesh.scale.setScalar(mesh.userData.size*(chosen?1.7:selected&&near?1.12:1));
      labels.get(id).material.opacity=selected?(near?1:.055):active?.96:.23;
      labels.get(id).scale.set(chosen?46:36,chosen?23:18,1);
    }
    for(const {line,edge} of lines){const active=!focus.size||(focus.has(edge.source)&&focus.has(edge.target));const incident=selected&&(edge.source===selected||edge.target===selected);line.material.opacity=selected?(incident?.95:selection.active.has(edge.source)&&selection.active.has(edge.target)?.22:.018):active?.5:.065;}
    const activeCount=selection?selection.active.size:focus.size||nodes.length;
    renderer.domElement.dataset.focused=String(activeCount);renderer.domElement.dataset.related=String(selection?.related.size||0);renderer.domElement.dataset.dimmed=String(nodes.length-activeCount);renderer.domElement.dataset.selected=selected||'';
    dirty=true;
  }
  function select(id){selected=ids.has(id)?id:null;selection=selectionNeighborhood({nodes,edges},selected);paint();handlers.onSelect(selected?nodes.find(n=>n.id===selected):null);}
  paint();const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();const targets=[...meshes.values()];let start;
  const hit=event=>{const rect=renderer.domElement.getBoundingClientRect();pointer.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);raycaster.setFromCamera(pointer,camera);return raycaster.intersectObjects(targets)[0]?.object.userData.node;};
  const down=e=>{start={x:e.clientX,y:e.clientY};};const up=e=>{if(start&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<6){const node=hit(e);select(node?.id);}start=null;};
  const move=e=>{const node=hit(e);renderer.domElement.style.cursor=node?'pointer':'grab';handlers.onHover(node,e);};const leave=()=>handlers.onHover(null);
  renderer.domElement.addEventListener('pointerdown',down);renderer.domElement.addEventListener('pointerup',up);renderer.domElement.addEventListener('pointermove',move);renderer.domElement.addEventListener('pointerleave',leave);
  let fitted=false;
  const resize=new ResizeObserver(()=>{const r=host.getBoundingClientRect();if(!r.width||!r.height)return;renderer.setSize(r.width,r.height);camera.aspect=r.width/r.height;camera.updateProjectionMatrix();if(!fitted){const half=Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov/2))*Math.min(camera.aspect,1));const fit=camera.aspect>1.4?.75:1.06;camera.position.normalize().multiplyScalar(Math.max(220,extent/Math.sin(half)*fit));controls.update();controls.saveState();fitted=true;}dirty=true;});resize.observe(container);
  controls.addEventListener('change',()=>{dirty=true;});
  let frame=0,closed=false,last=0,visible=true;const observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;if(visible)dirty=true;});observer.observe(container);
  // Canvas textures need an explicit redraw when the local Korean font arrives.
  document.fonts?.load('650 36px "SUIT Variable"','SNC 지식 지도').then(()=>{if(closed)return;for(const node of nodes){const texture=labels.get(node.id).material.map;drawLabel(texture.image,node);texture.needsUpdate=true;}dirty=true;renderer.domElement.dataset.labelFont='SUIT Variable';}).catch(()=>{});
  function animate(time){if(closed)return;frame=requestAnimationFrame(animate);if(visible&&time-last>30){controls.update();if(dirty){dirty=false;renderer.render(scene,camera);}last=time;}}frame=requestAnimationFrame(animate);
  // park(): off screen until attach(); nothing runs meanwhile. attach(): back on a new screen with its handlers,
  // the camera where it was and nothing selected. False when the map was disposed.
  function park(){cancelAnimationFrame(frame);frame=0;resize.unobserve(host);observer.unobserve(host);renderer.domElement.remove();}
  function attach(next,{onSelect=()=>{},onHover=()=>{}}={}){
    if(closed)return false;
    park();host=next;handlers={onSelect,onHover};next.appendChild(renderer.domElement);resize.observe(next);observer.observe(next);
    selected=null;selection=null;paint();dirty=true;last=0;frame=requestAnimationFrame(animate);return true;
  }
  return{available:true,select,park,attach,setFocus(values){focus=new Set(values);paint();},reset(){controls.reset();select(null);},zoom(factor){camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);controls.update();},rotate(){controls.autoRotate=!controls.autoRotate;return controls.autoRotate;},dispose(){closed=true;cancelAnimationFrame(frame);resize.disconnect();observer.disconnect();controls.dispose();for(const resource of resources)resource.dispose();renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();}};
}
export {organizationProjection} from './organization-model.mjs';
