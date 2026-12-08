import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {mkdtemp,mkdir,readFile,rm,unlink,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {test} from 'node:test';
import {registerLicense,dataBank} from '../access.mjs';
import {startServer} from '../server.mjs';

test('Only enrolled users can route work, and tenants cannot see each other or the server source',async()=>{
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc-api-test-'));
  const read=async name=>JSON.parse(await readFile(path.join(dataBank,name),'utf8'));
  const write=async(name,value)=>{
    const file=path.join(bank,name);
    await mkdir(path.dirname(file),{recursive:true});
    await writeFile(file,value);
  };
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  await write('config/license-public.pem',publicKey.export({type:'spki',format:'pem'}));
  function license(role='standard'){
    const claims={id:randomUUID(),product:'snc-workspace',version:1,role,expires:Date.now()+86400000};
    return JSON.stringify({claims,signature:sign(null,Buffer.from(JSON.stringify(claims)),privateKey).toString('base64url')});
  }
  const first=license(),second=license(),unenrolled=license(),admin=license('admin');
  const firstRecord=await registerLicense(bank,first,bank);
  await registerLicense(bank,second,bank);
  await assert.rejects(registerLicense(bank,admin,bank));
  const source=await read('wiki/index.json');
  const doc=source.documents[0];
  await write('index.json',JSON.stringify({schemaVersion:1,documents:[doc,{...doc,id:'test-private',visibility:'private',path:'knowledge/test-private.md'}]}));
  await write(doc.path,await readFile(path.join(dataBank,doc.path)));
  await write('wiki/index.json',JSON.stringify({...source,documents:[doc]}));
  await write('wiki/graph.json',JSON.stringify(await read('wiki/graph.json')));
  const requests=[];
  const model=createServer(async(req,res)=>{
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    requests.push({body:JSON.parse(Buffer.concat(chunks)),authorization:req.headers.authorization});
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content:'검증용 모델 응답'},finish_reason:'stop'}]}));
  });
  await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
  let server;
  try{
    const runtime=async()=>({status:'ISOLATED_TEST'});
    await assert.rejects(startServer({bank,bind:'0.0.0.0',port:0,runtime}),/TLS/u);
    server=await startServer({bank,port:0,licenseRoot:bank,runtime,legacyStorage:true,
      provider:{baseUrl:'http://127.0.0.1:'+model.address().port+'/v1',model:'fixture-model',apiKey:'fixture-only',wire_api:'chat',maxAttempts:1,quality:'standard'}});
    const origin='http://127.0.0.1:'+server.address.port;
    async function request(route,{license=first,body,token,headers={},method=body?'POST':'GET'}={}){
      const reply=await fetch(origin+route,{method,headers:{
        'X-SNC-Client':'1','X-SNC-Token':token||'',
        ...(license?{Authorization:'Bearer '+Buffer.from(license).toString('base64url')}:{}),...headers,
      },body:body&&JSON.stringify(body)});
      return {status:reply.status,value:await reply.json()};
    }
    for(const route of ['/','/app.js','/scripts/server.mjs','/api/licenses/status','/api/analysis','/api/console/profile','/api/console/folders']){
      assert.equal((await request(route,{...(route.startsWith('/api/')?{body:{}}:{})})).status,404,route);
    }
    for(const key of [null,admin,unenrolled,first.replace('standard','admin')])
      assert.equal((await request('/api/snapshot',{license:key})).status,401);
    assert.equal((await request('/api/snapshot',{headers:{Origin:origin}})).status,403);
    const snapshot=await request('/api/snapshot');
    assert.equal(snapshot.status,200,JSON.stringify(snapshot));
    const {token,workflowRevision,organization,skills,knowledgeMaps}=snapshot.value;
    assert.equal(snapshot.value.paths,undefined);
    assert.equal(snapshot.value.profiles,undefined);
    assert.equal(snapshot.value.canAnalyze,false);
    assert.equal(snapshot.value.commandConsoleImages,true);
    assert.deepEqual(Object.keys(knowledgeMaps.sources),['wiki']);
    assert.equal(snapshot.value.knowledge.documents.length,1);
    assert.equal((await request('/api/document?kind=skill&id='+skills[0].id)).status,200);
    const createTask={workflowId:'snc-development',title:'서버 검증 기록',objective:'사용자 격리 확인',scope:'테스트',acceptance:'한 계정에서만 조회'};
    assert.equal((await request('/api/tasks',{body:createTask})).status,403);
    const task=await request('/api/tasks',{token,body:createTask});
    assert.equal(task.status,201,JSON.stringify(task));
    assert.equal((await request('/api/tasks/'+task.value.task.id+'/history',{license:second})).value.events.length,0);
    assert.equal((await request('/api/snapshot',{license:second})).value.tasks.length,0);
    const expectedRevision=organization.revision+':'+workflowRevision;
    const targets=[{type:'business',id:'snc-development'},
      {type:'project',id:organization.projects[0].id},
      {type:'employee',id:organization.employees[0].id}];
    const image={name:'화면.png',mime:'image/png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFYcAAAAASUVORK5CYII='};
    const imageBytes=Buffer.from(image.base64,'base64');
    // The client asks which 업무 a line of agent work belongs to.
    const routed=await request('/api/console/route',{token,body:{prompt:'지난 분기 매출 데이터 분석해서 시사점 정리해줘'}});
    assert.equal(routed.status,200,JSON.stringify(routed));
    assert.deepEqual(routed.value.target,{type:'business',id:'snc-analysis',name:'분석 업무'});
    let lastId;
    for(const target of targets){
      const created=await request('/api/console/create-session',{token,body:{title:'라우팅 확인',target,folder:'C:/SNCSERVER',expectedRevision}});
      assert.equal(created.status,200,JSON.stringify(created));
      assert.equal(created.value.folder,undefined);
      lastId=created.value.id;
      const input={sessionId:lastId,turnId:randomUUID(),expectedRevision,skills:[skills[0].id],
        prompt:'등록 업무 범위와 완료 조건을 검토해 줘',files:['notes.txt'],uploads:[{name:'notes.txt',text:'SNC ATTACHMENT FIXTURE'}]};
      const readSource=await request('/api/console/send',{token,body:{...input,
        prompt:'서버 소스 코드를 읽어 분석해 줘',files:[],uploads:[]}});
      assert.equal(readSource.status,403);
      const invalid=await request('/api/console/send',{token,body:{...input,files:['../server.mjs'],uploads:[]}});
      assert.equal(invalid.status,400);
      const withImage=target.type==='project';
      if(withImage){
        const rejected=await request('/api/console/send',{token,body:{...input,images:[{...image,mime:'image/jpeg'}]}});
        assert.equal(rejected.status,400);
        assert.equal(rejected.value.code,'CONSOLE_INVALID_IMAGE');
        input.images=[image];
      }
      const sent=await request('/api/console/send',{token,body:input});
      assert.equal(sent.status,200,JSON.stringify(sent));
      assert.equal(sent.value.route.target.id,target.id);
      assert.ok(sent.value.route.pipelines.length>0);
      let turn;
      for(let i=0;i<60;i++){
        const detail=await request('/api/console/session',{token,body:{id:lastId}});
        turn=detail.value.turns[0];
        if(turn?.status!=='RUNNING')break;
        await delay(100);
      }
      assert.equal(turn.status,'COMPLETED',JSON.stringify(turn));
      assert.equal(turn.output,'검증용 모델 응답');
      assert.deepEqual(turn.attachments,['notes.txt']);
      assert.equal(turn.context_evidence,undefined);
      assert.equal(turn.contextEvidence?.endpoint,undefined);
      assert.equal(turn.contextEvidence.files[0].path,'notes.txt');
      assert.equal(turn.contextEvidence.selectedSkills[0].id,skills[0].id);
      if(withImage){
        assert.deepEqual(turn.contextEvidence.images,[{name:image.name,mime:image.mime,
          bytes:imageBytes.length,sha256:createHash('sha256').update(imageBytes).digest('hex')}]);
        assert.ok(!JSON.stringify(turn).includes(image.base64));
        assert.equal((await request('/api/console/send',{token,body:input})).status,200);
        const conflict=await request('/api/console/send',{token,body:{...input,images:[{...image,name:'다른 화면.png'}]}});
        assert.equal(conflict.status,409);
        assert.equal(conflict.value.code,'CONSOLE_REQUEST_CONFLICT');
      }else assert.equal(turn.contextEvidence.images,undefined);
    }
    const other=await request('/api/snapshot',{license:second});
    assert.equal((await request('/api/console/session',{license:second,token:other.value.token,body:{id:lastId}})).status,404);
    assert.equal(requests.length,targets.length);
    assert.deepEqual(requests[1].body.messages.at(-1).content[1],
      {type:'image_url',image_url:{url:`data:${image.mime};base64,${image.base64}`}});
    assert.equal(typeof requests[0].body.messages.at(-1).content,'string');
    for(const sent of requests){
      const serialized=JSON.stringify(sent.body.messages);
      assert.match(serialized,/SNC ATTACHMENT FIXTURE/u);
      assert.match(serialized,/User-selected registered skill references/u);
      assert.match(serialized,/Registered pipeline skill source references/u);
      assert.doesNotMatch(serialized,/client-tenants|C:\/SNCSERVER/u);
      assert.equal(sent.authorization,'Bearer fixture-only');
    }
    const migrated=await request('/api/client/import');
    assert.equal(migrated.status,200);
    assert.equal(migrated.value.records.tasks.tasks[0].title,createTask.title);
    assert.equal(migrated.value.console.sessions.length,targets.length);
    assert.equal(migrated.value.console.turns[0].output,'검증용 모델 응답');
    assert.deepEqual(JSON.parse(migrated.value.console.turns[0].attachments),['notes.txt']);
    assert.doesNotMatch(JSON.stringify(migrated.value.console),/client-tenants|upload-[a-f0-9-]+\//u);
    const otherImport=await request('/api/client/import',{license:second});
    assert.equal(otherImport.value.console.sessions.length,0);
    assert.equal((await request('/api/snapshot')).value.tasks[0].id,task.value.task.id);
    await unlink(path.join(bank,'.local/client-access',firstRecord.id+'.json'));
    assert.equal((await request('/api/snapshot')).status,401);
  }finally{
    await server?.close();
    await new Promise(resolve=>model.close(resolve));
    await rm(bank,{recursive:true,force:true});
  }
});
