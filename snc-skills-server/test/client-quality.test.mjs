import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {cp,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {test} from 'node:test';
import {dataBank,registerLicense} from '../access.mjs';
import {startServer} from '../server.mjs';

// The Client PC model answers each numbered quality step that the server hands out.
function weakClientModel(){
  let reviews=0;
  return messages=>{
    const system=messages[0].content,last=messages.at(-1).content;
    if(system.includes('extract a requirement checklist'))return '{"requirements":["원인을 설명한다","재발 방지책을 제시한다"]}';
    if(system.includes('strict reviewer'))return reviews++?'{"results":[{"id":"R1","status":"met"},{"id":"R2","status":"met"}],"issues":[]}':
      '{"results":[{"id":"R1","status":"met"},{"id":"R2","status":"missing","fix":"재발 방지책 추가"}],"issues":[]}';
    if(last.includes('Findings:'))return '원인: 설정 누락\n재발 방지: 배포 전 설정 검사';
    return '원인: 설정 누락';
  };
}

test('Client AI API는 품질 단계를 번호 순서로 받아 수정본을 완성하고, 이전 Client는 한 번만 호출한다',async()=>{
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc-client-quality-'));
  let server;
  try{
    for(const name of ['index.json','knowledge','wiki'])await cp(path.join(dataBank,name),path.join(bank,name),{recursive:true});
    const {publicKey,privateKey}=generateKeyPairSync('ed25519');
    await mkdir(path.join(bank,'config'));
    await writeFile(path.join(bank,'config/license-public.pem'),publicKey.export({type:'spki',format:'pem'}));
    const claims={id:randomUUID(),product:'snc-workspace',version:1,role:'standard',expires:Date.now()+86400000};
    const license=JSON.stringify({claims,signature:sign(null,Buffer.from(JSON.stringify(claims)),privateKey).toString('base64url')});
    await registerLicense(bank,license,bank);
    server=await startServer({bank,port:0,licenseRoot:bank,runtime:async()=>{}});
    const deviceId=randomUUID();
    const command=async (route,{method='POST',input={},records={},console={},localModel}={},status=200)=>{
      const response=await fetch('http://127.0.0.1:'+server.address.port+'/api/client/command',{method:'POST',
        headers:{'X-SNC-Client':'1',Authorization:'Bearer '+Buffer.from(license).toString('base64url')},
        body:JSON.stringify({deviceId,route,method,input,records,console,...(localModel?{localModel}:{})})});
      const value=await response.json();
      assert.equal(response.status,status,JSON.stringify(value));
      return value;
    };
    const initial=await command('/api/snapshot',{method:'GET'});
    assert.equal(initial.result.commandConsoleQualityPasses,true);
    assert.deepEqual(initial.result.commandConsoleQualityModes,['maximum','enhanced','standard']);
    const records=initial.records;
    const revision=records.organization.revision+':'+records.workflows.revision;
    const session=await command('/api/console/create-session',{records:{organization:records.organization,workflows:records.workflows},
      input:{title:'품질 단계',expectedRevision:revision,target:null}});
    const sessionId=session.result.id;
    const descriptor={model:'client-weak',timeoutSeconds:30,maxAttempts:1,retryDelaySeconds:1};

    let consoleState=session.console;
    async function run(localModel,answer,extra={}){
      const turnId=randomUUID(),steps=[],seen=[];
      // A request no workflow takes, so only the request's own checklist drives the steps (a routed one adds its workflow's checks).
      const sent=await command('/api/console/send',{records,console:consoleState,localModel,input:{
        sessionId,turnId,expectedRevision:revision,prompt:'지난 문제의 원인과 다시 생기지 않게 할 방법을 정리해줘',files:[],uploads:[],...extra}});
      let request=sent.modelRequest,state=sent.console;
      for(let i=0;i<400;i++){
        if(request){
          const step=request.step;
          steps.push({step,stream:request.stream});
          seen.push(request.messages);
          // The previous step's result comes back with its number; a stale number is refused.
          if(step>1)await command('/api/console/model-result',{input:{sessionId,turnId,step:step-1,result:{content:'늦은 응답'}}},409);
          await command('/api/console/model-result',{input:{sessionId,turnId,...(localModel.quality?{step}:{}),result:{content:answer(request.messages),usage:{total_tokens:3}}}});
        }
        const progress=await command('/api/console/turn-progress',{console:state,
          input:{sessionId,turnId,...(localModel.quality?{modelStep:steps.at(-1)?.step??0}:{})}});
        if(progress.result.status!=='RUNNING')break;
        // Without the step number an older Client never gets later steps on progress polls.
        if(!localModel.quality)assert.equal(progress.modelRequest,undefined);
        request=progress.modelRequest;
        if(!request)await delay(10);
      }
      const done=(await command('/api/console/session',{input:{id:sessionId},console:state})).console;
      consoleState=done;
      return {steps,seen,turn:done.turns.find(turn=>turn.id===turnId)};
    }

    const enhanced=await run({...descriptor,quality:'enhanced'},weakClientModel());
    assert.equal(enhanced.turn.status,'COMPLETED',JSON.stringify(enhanced.turn));
    assert.equal(enhanced.turn.output,'원인: 설정 누락\n재발 방지: 배포 전 설정 검사');
    assert.deepEqual(enhanced.steps,[{step:1,stream:false},{step:2,stream:true},{step:3,stream:false},{step:4,stream:true},{step:5,stream:false}]);
    const evidence=JSON.parse(enhanced.turn.context_evidence);
    assert.equal(evidence.quality.status,'PASSED');
    assert.equal(evidence.quality.calls,5);

    const legacy=await run(descriptor,()=> '한 번의 응답');
    assert.equal(legacy.turn.status,'COMPLETED',JSON.stringify(legacy.turn));
    assert.equal(legacy.turn.output,'한 번의 응답');
    assert.deepEqual(legacy.steps,[{step:1,stream:true}]);
    assert.equal(JSON.parse(legacy.turn.context_evidence).quality.mode,'standard');

    // The work folder chosen in the Client goes along: the answer is told its path and files, not the server's folder.
    const folder={path:'C:\\work\\pay',files:['README.md','src/cancel.js'],total:2};
    const asked=await run({...descriptor,quality:'enhanced'},()=> 'README.md와 src/cancel.js가 있습니다.',
      {prompt:'이 폴더에 어떤 파일들이 있어?',folder,os:'Windows'});
    assert.equal(asked.turn.status,'COMPLETED',JSON.stringify(asked.turn));
    assert.deepEqual(asked.steps,[{step:1,stream:true}]);
    const [system,...rest]=asked.seen[0];
    assert.ok(system.content.includes(JSON.stringify(folder.path)),system.content);
    // On a Windows PC, scripts are asked for in PowerShell and are known to run right after the answer.
    assert.match(system.content,/runs Windows[\s\S]*```powershell[\s\S]*runs that block/u);
    assert.ok(rest.at(-1).content.includes('Work folder files (JSON data):\n["README.md","src/cancel.js"]'));
    assert.deepEqual(JSON.parse(asked.turn.context_evidence).clientFolder,{path:'C:\\work\\pay',listed:2,total:2});
    // A malformed folder is refused.
    await command('/api/console/send',{records,console:consoleState,localModel:descriptor,input:{sessionId,turnId:randomUUID(),
      expectedRevision:revision,prompt:'폴더',files:[],uploads:[],folder:{path:'C:\\x',files:'a',total:1}}},400);
  }finally{
    await server?.close();
    await rm(bank,{recursive:true,force:true});
  }
});
