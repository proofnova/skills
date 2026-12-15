import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {access,cp,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {test} from 'node:test';
import {dataBank,registerLicense} from '../access.mjs';
import {startServer} from '../server.mjs';

test('Client records survive server restart without creating a server tenant or staging attachments',async()=>{
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc-client-storage-test-'));
  let server;
  const calls=[];
  const model=createServer(async(req,res)=>{
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    calls.push(JSON.parse(Buffer.concat(chunks)));
    await delay(30);
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{message:{content:'완료'},finish_reason:'stop'}]}));
  });
  try{
    for(const name of ['index.json','knowledge','wiki'])await cp(path.join(dataBank,name),path.join(bank,name),{recursive:true});
    const {publicKey,privateKey}=generateKeyPairSync('ed25519');
    await mkdir(path.join(bank,'config'));
    await writeFile(path.join(bank,'config/license-public.pem'),publicKey.export({type:'spki',format:'pem'}));
    const claims={id:randomUUID(),product:'snc-workspace',version:1,role:'standard',expires:Date.now()+86400000};
    const license=JSON.stringify({claims,signature:sign(null,Buffer.from(JSON.stringify(claims)),privateKey).toString('base64url')});
    await registerLicense(bank,license,bank);
    await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve));
    const boot=()=>startServer({bank,port:0,licenseRoot:bank,runtime:async()=>{},provider:{
      baseUrl:'http://127.0.0.1:'+model.address().port+'/v1',model:'storage-fixture',wire_api:'chat',apiKey:'test-key',quality:'standard',
    }});
    server=await boot();
    async function request(route,input){
      const response=await fetch('http://127.0.0.1:'+server.address.port+route,{
        method:input?'POST':'GET',headers:{'X-SNC-Client':'1',Authorization:'Bearer '+Buffer.from(license).toString('base64url')},
        body:input&&JSON.stringify(input),
      });
      return {status:response.status,value:await response.json()};
    }
    const deviceId=randomUUID();
    const command=async (route,{method='GET',input={},records={},console={}}={})=>{
      const response=await request('/api/client/command',{deviceId,route,method,input,records,console});
      assert(response.status<300,JSON.stringify(response));
      return response.value;
    };
    assert.deepEqual((await request('/api/client/authorize')).value,{storage:'client',licenseId:claims.id});
    assert.equal((await request('/api/snapshot')).status,426);
    assert.deepEqual((await request('/api/client/import')).value.console.turns,[]);
    const initial=await command('/api/snapshot');
    const records=initial.records;
    assert.equal(initial.result.token,undefined);
    const revision=records.organization.revision+':'+records.workflows.revision;
    const created=await command('/api/tasks',{method:'POST',records:{workflows:records.workflows},
      input:{workflowId:'snc-development',title:'Client 원본 검증',objective:'파일을 저장',scope:'테스트 저장소',acceptance:'보존 확인'}});
    records.tasks=created.records.tasks;
    const session=await command('/api/console/create-session',{method:'POST',records:{
      organization:records.organization,workflows:records.workflows},
      input:{title:'테스트 대화',expectedRevision:revision,target:{type:'business',id:'snc-development'}}});
    const id=session.result.id;
    const turnId=randomUUID();
    const sent=await command('/api/console/send',{method:'POST',records,console:session.console,input:{
      sessionId:id,turnId,expectedRevision:revision,prompt:'연결된 업무를 확인하세요.',files:['src/note.md'],
      // A work-folder file is sent under its relative path.
      uploads:[{name:'src/note.md',text:'selected fixture attachment'}],
    }});
    assert.equal(sent.result.turnId,turnId);
    let sessionState=sent.console;
    for(let i=0;i<100 && sessionState.turns[0].status==='RUNNING';i++){
      await delay(10);
      sessionState=(await command('/api/console/session',{method:'POST',input:{id},console:sessionState})).console;
    }
    assert.equal(sessionState.turns[0].status,'COMPLETED',JSON.stringify(sessionState.turns[0]));
    assert.equal(sessionState.turns[0].output,'완료');
    assert.equal(calls.length,1);
    assert.match(calls[0].messages.at(-1).content,/selected fixture attachment/u);
    await request('/api/client/ack',{deviceId,turnIds:[turnId]});
    await assert.rejects(access(path.join(bank,'runtime/client-tenants')),{code:'ENOENT'});
    await server.close();
    server=await boot();
    const restored=await command('/api/snapshot',{records});
    assert.equal(restored.result.tasks[0].title,'Client 원본 검증');
    const restoredSession=await command('/api/console/session',{method:'POST',input:{id},console:sessionState});
    assert.equal(restoredSession.result.turns[0].output,'완료');
    assert.equal((await command('/api/snapshot')).result.tasks.length,0);
    await assert.rejects(access(path.join(bank,'runtime/client-tenants')),{code:'ENOENT'});
  }finally{
    await server?.close();
    model.closeAllConnections();
    await new Promise(resolve=>model.close(resolve));
    await rm(bank,{recursive:true,force:true});
  }
});
