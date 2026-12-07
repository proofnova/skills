import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {createClientRecords} from '../client-records.mjs';

// A scripted SNC server: hands out numbered model steps until all results came back.
function scriptedServer({quality, steps, modes}){
  const sent=[], results=[], envelopes=[];
  let handed=0;
  const next=modelStep=>{
    if(handed>results.length||handed>=steps.length)return undefined;
    if(handed===results.length)handed++;
    const step=handed;
    return step>modelStep?{turnId:sent[0].turnId,step,stream:steps[step-1],messages:[{role:'user',content:'step '+step}]}:undefined;
  };
  const request=async(settings,method,route,unused,body)=>{
    if(route==='/api/client/authorize')return Response.json({storage:'client',licenseId:settings.license});
    if(route==='/api/client/import')return Response.json({records:{},console:{sessions:[],turns:[],turn_dispatch:[]}});
    if(route==='/api/client/ack')return Response.json({acknowledged:true});
    const envelope=JSON.parse(body);
    envelopes.push(envelope);
    if(envelope.route==='/api/snapshot')return Response.json({result:{commandConsoleClientProvider:true,
      ...(quality?{commandConsoleQualityPasses:true}:{}),...(modes?{commandConsoleQualityModes:modes}:{})},records:{}});
    if(envelope.route==='/api/console/send'){
      sent.push(envelope.input);
      return Response.json({result:{turnId:envelope.input.turnId},console:{},modelRequest:next(0)});
    }
    if(envelope.route==='/api/console/model-result'){
      results.push(envelope.input);
      return Response.json({result:{accepted:true}});
    }
    if(envelope.route==='/api/console/turn-progress'){
      const finished=results.length===steps.length;
      return Response.json({result:{status:finished?'COMPLETED':'RUNNING',progress:{phase:'REVIEWING',output:''}},
        modelRequest:finished?undefined:next(envelope.input.modelStep??0)});
    }
    throw new Error('unexpected '+envelope.route);
  };
  return {request,sent,results,envelopes};
}

async function drive(quality){
  const directory=await mkdtemp(join(tmpdir(),'snc-client-steps-'));
  const server=scriptedServer({quality,steps:[false,true,false]});
  const calls=[];
  const modelProvider={connection:async()=>({
    descriptor:{model:'weak',timeoutSeconds:30,maxAttempts:1,retryDelaySeconds:1,quality:'enhanced'},
    async send({messages,onText}){
      // Every step streams over the wire (judged by silence, not length); only streamed steps show their text.
      calls.push({content:messages[0].content,streamed:Boolean(onText)});
      onText?.('부분 '+messages[0].content);
      return {content:'답 '+messages[0].content};
    },
  })};
  const client=createClientRecords({directory,request:server.request,modelProvider,index(){}});
  const settings={server:'https://snc.example',license:'primary'};
  try{
    await client.command(settings,'GET','/api/snapshot',{});
    const turnId=randomUUID(),sessionId=randomUUID();
    await client.command(settings,'POST','/api/console/send',{sessionId,turnId,prompt:'요청',files:[]});
    let progress;
    for(let i=0;i<200;i++){
      await delay(5);
      progress=await (await client.command(settings,'POST','/api/console/turn-progress',{sessionId,turnId})).json();
      if(progress.status!=='RUNNING')break;
    }
    return {server,calls,progress};
  }finally{await rm(directory,{recursive:true,force:true});}
}

test('품질 단계를 지원하는 서버에서는 번호 순서대로 한 번씩 실행하고 결과에 단계 번호를 붙인다',async()=>{
  const {server,calls,progress}=await drive(true);
  assert.equal(progress.status,'COMPLETED');
  assert.deepEqual(calls,[{content:'step 1',streamed:true},{content:'step 2',streamed:true},{content:'step 3',streamed:true}]);
  assert.deepEqual(server.results.map(item=>[item.step,item.result.content]),[[1,'답 step 1'],[2,'답 step 2'],[3,'답 step 3']]);
  assert.equal(server.envelopes.find(item=>item.route==='/api/console/send').localModel.quality,'enhanced');
  assert.ok(server.envelopes.filter(item=>item.route==='/api/console/turn-progress').every(item=>Number.isInteger(item.input.modelStep)));
});

test('최고 품질 모드를 모르는 서버에는 품질 강화 모드로 낮춰 보낸다',async()=>{
  for(const [modes,expected] of [[undefined,'enhanced'],[['maximum','enhanced','standard'],'maximum']]){
    const directory=await mkdtemp(join(tmpdir(),'snc-client-modes-'));
    const server=scriptedServer({quality:true,steps:[true],modes});
    const modelProvider={connection:async()=>({
      descriptor:{model:'weak',timeoutSeconds:30,maxAttempts:1,retryDelaySeconds:1,quality:'maximum'},
      send:async()=>({content:'답'}),
    })};
    const client=createClientRecords({directory,request:server.request,modelProvider,index(){}});
    const settings={server:'https://snc.example',license:'primary'};
    try{
      await client.command(settings,'GET','/api/snapshot',{});
      await client.command(settings,'POST','/api/console/send',{sessionId:randomUUID(),turnId:randomUUID(),prompt:'요청',files:[]});
      assert.equal(server.envelopes.find(item=>item.route==='/api/console/send').localModel.quality,expected);
      for(let i=0;i<100&&!server.results.length;i++)await delay(5);
    }finally{await rm(directory,{recursive:true,force:true});}
  }
});

test('이전 서버에는 품질 설정과 단계 번호를 보내지 않는다',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'snc-client-legacy-'));
  const server=scriptedServer({quality:false,steps:[true]});
  const modelProvider={connection:async()=>({
    descriptor:{model:'weak',timeoutSeconds:30,maxAttempts:1,retryDelaySeconds:1,quality:'enhanced'},
    send:async()=>({content:'한 번'}),
  })};
  const client=createClientRecords({directory,request:server.request,modelProvider,index(){}});
  const settings={server:'https://snc.example',license:'primary'};
  try{
    await client.command(settings,'GET','/api/snapshot',{});
    const turnId=randomUUID(),sessionId=randomUUID();
    await client.command(settings,'POST','/api/console/send',{sessionId,turnId,prompt:'요청',files:[]});
    for(let i=0;i<100&&!server.results.length;i++)await delay(5);
    await client.command(settings,'POST','/api/console/turn-progress',{sessionId,turnId});
    const send=server.envelopes.find(item=>item.route==='/api/console/send');
    assert.equal(send.localModel.quality,undefined);
    assert.equal(server.results[0].step,undefined);
    assert.equal(server.envelopes.find(item=>item.route==='/api/console/turn-progress').input.modelStep,undefined);
  }finally{await rm(directory,{recursive:true,force:true});}
});
