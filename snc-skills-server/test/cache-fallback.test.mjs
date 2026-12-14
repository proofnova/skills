import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {mapSnapshot} from '../scripts/knowledge-maps.mjs';
import {createDashboard} from '../scripts/server.mjs';

test('파생 지도 캐시가 손상되거나 만료돼도 검증된 원본 지도를 반환한다',async()=>{
  const bank=await mkdtemp(path.join(tmpdir(),'snc-cache-map-'));
  try{
    const graph={schemaVersion:1,ownerSource:'graft',nodes:[{id:'graft:file:a',label:'a.py',kind:'file'}],edges:[]};
    const content=JSON.stringify(graph,null,2)+'\n',sha256=createHash('sha256').update(content).digest('hex');
    await mkdir(path.join(bank,'knowledge-maps/graft'),{recursive:true});await mkdir(path.join(bank,'runtime/cache/derived'),{recursive:true});
    await writeFile(path.join(bank,'knowledge-maps/graft/r1-aaaaaaaa.json'),content);
    await writeFile(path.join(bank,'knowledge-maps/state.json'),JSON.stringify({revision:1,sources:{graft:{source:'graft',revision:1,path:'knowledge-maps/graft/r1-aaaaaaaa.json',sha256}},analyses:[]}));
    const file=path.join(bank,'runtime/cache/derived/graft.json');await writeFile(file,'{broken');
    let snapshot=await mapSnapshot(bank);assert.deepEqual(snapshot.sources.graft.graph,graph);assert.equal(snapshot.sources.graft.derivedCache,'MISS');
    await writeFile(file,JSON.stringify({sha256,lastAccessAt:0,graph}));snapshot=await mapSnapshot(bank);assert.equal(snapshot.sources.graft.derivedCache,'MISS');
    await writeFile(file,JSON.stringify({sha256,lastAccessAt:Date.now()/1000,graph}));snapshot=await mapSnapshot(bank);assert.equal(snapshot.sources.graft.derivedCache,'HIT');
    await writeFile(file,JSON.stringify({sha256,lastAccessAt:Date.now()/1000,graph:{...graph,nodes:[]}}));snapshot=await mapSnapshot(bank);assert.deepEqual(snapshot.sources.graft.graph,graph);assert.equal(snapshot.sources.graft.derivedCache,'MISS');
  }finally{await rm(bank,{recursive:true,force:true});}
});

test('원본 파일 지도가 손상되어도 프로젝트·직원·업무 목록과 정상 리소스 지도를 조회한다',async()=>{
  const bank=await mkdtemp(path.join(tmpdir(),'snc-map-unavailable-'));
  let app;
  try {
    const graph={nodes:[{id:'resource:sample'}],edges:[]};
    const valid=JSON.stringify(graph);
    const names={graphify:'knowledge-maps/graphify/r2-aaaaaaaa.json',graft:'knowledge-maps/graft/r5-bbbbbbbb.json'};
    await mkdir(path.join(bank,'knowledge-maps/graphify'),{recursive:true});
    await mkdir(path.join(bank,'knowledge-maps/graft'),{recursive:true});
    await writeFile(path.join(bank,names.graphify),valid);
    await writeFile(path.join(bank,names.graft),'손상된 파일 지도');
    const sha256=createHash('sha256').update(valid).digest('hex');
    await writeFile(path.join(bank,'knowledge-maps/state.json'),JSON.stringify({revision:5,analyses:[],sources:{
      graphify:{source:'graphify',revision:2,path:names.graphify,sha256},
      graft:{source:'graft',revision:5,path:names.graft,sha256},
    }}));
    app=await createDashboard({testTransport:true,bank,port:0,runtime:false});
    const base='http://127.0.0.1:'+(await app.listen()).port;
    const response=await fetch(base+'/api/snapshot');
    assert.equal(response.status,200);
    const snapshot=await response.json();
    assert(snapshot.workflows.length && snapshot.organization.projects.length && snapshot.organization.employees.length);
    const maps=snapshot.knowledgeMaps.sources;
    assert.equal(maps.graft.status,'UNAVAILABLE');
    assert.equal(maps.graft.revision,5);
    assert.equal(maps.graphify.status,'READY');
    assert.deepEqual(maps.graphify.graph,graph);
  } finally {
    if(app?.server.listening)await new Promise(resolve=>{app.server.closeAllConnections();app.server.close(resolve);});
    await rm(bank,{recursive:true,force:true});
  }
});
