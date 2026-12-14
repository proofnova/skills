import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {chooseModel,createModelProvider,providerRequest,rateHeaders,rateLimitKind} from '../model-provider.mjs';

test('the client uses the original model defaults and keeps API keys out of profiles and model results', async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-model-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const account='account';
  const apiKey='fixture-model-key';
  const calls=[];
  const fetcher=async (url,options)=>{
    calls.push({url,options});
    if(url.endsWith('/models'))return Response.json({data:[{id:'test-model'}]});
    return Response.json({output_text:'Response '+apiKey,usage:{output_tokens:2,ignored:1}});
  };
  const provider=createModelProvider({directory,fetcher});
  const defaults=await provider.profile(account);
  assert.deepEqual(defaults,{
    baseUrl:'',model:'',wire_api:'responses',timeoutSeconds:90,maxOutputTokens:32768,
    temperature:null,maxRequestsPerMinute:60,maxConcurrentRequests:3,maxAttempts:10,retryDelaySeconds:120,quality:'enhanced',reasoningEffort:'',engine:'codex',
    keyConfigured:false,keyPersistence:'PROCESS_ONLY',
  });
  const input={...defaults,baseUrl:'http://127.0.0.1:9999/v1/',model:'test-model',apiKey,clearKey:false};
  assert.equal((await provider.save(account,input)).keyConfigured,true);
  assert(!(await readFile(path.join(directory,'account.json'),'utf8')).includes(apiKey));
  assert.deepEqual(await provider.test(account),{status:'CONNECTED',modelListed:true,models:['test-model']});
  const connection=await provider.connection(account);
  assert.deepEqual(connection.descriptor,{model:'test-model',timeoutSeconds:90,maxAttempts:10,retryDelaySeconds:120,quality:'enhanced'});
  assert.equal((await connection.send({messages:[{role:'user',content:'hello'}]})).content,'Response [API key redacted]');
  // Saving and the check each read the model list; then the request.
  assert.deepEqual(calls.map(call=>call.url.split('/').at(-1)),['models','models','responses']);
  assert.equal(calls[2].options.headers.Authorization,'Bearer '+apiKey);
  assert.equal(JSON.parse(calls[2].options.body).max_output_tokens,32768);
  const restarted=createModelProvider({directory,fetcher});
  await assert.rejects(restarted.connection(account),{code:'CONSOLE_API_KEY_UNAVAILABLE'});
  assert.equal((await provider.save(account,{...input,apiKey:'',clearKey:true})).keyConfigured,false);
  await provider.test(account);
  assert.equal(calls.at(-1).options.headers.Authorization,undefined);
});

test('the model base URL accepts http or https on any host and rejects credentials, queries and other schemes', async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-model-url-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const provider=createModelProvider({directory,fetcher:async()=>Response.json({data:[]})});
  const input={...await provider.profile('account'),model:'test-model',apiKey:'',clearKey:false};
  for(const [given,saved] of [['http://common.llm.snc.com/v1/','http://common.llm.snc.com/v1'],['http://10.0.0.5:8000/v1','http://10.0.0.5:8000/v1'],
    ['https://api.example.com/v1','https://api.example.com/v1'],['http://localhost:11434/v1','http://localhost:11434/v1']])
    assert.equal((await provider.save('account',{...input,baseUrl:given})).baseUrl,saved);
  for(const given of ['common.llm.snc.com/v1','ftp://common.llm.snc.com/v1','http://user:pw@common.llm.snc.com/v1','https://api.example.com/v1?api-version=1','https://api.example.com/v1#x'])
    await assert.rejects(provider.save('account',{...input,baseUrl:given}),{code:'CONSOLE_INVALID_URL'},given);
});

test('a streamed answer that keeps arriving is not cut at the timeout; a silent one is', {timeout: 60000}, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'snc-model-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  let pause = 0, lead = 1200;
  // 8 deltas, 1.2 s apart (about 9.6 s in all: longer than the 5 s timeout, within the 4 × 5 + 3 s budget), or silence.
  const fetcher = async (url, options) => new Response(new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      for (let index = 0; index < 8; index++) {
        await new Promise(resolve => setTimeout(resolve, index === 0 ? lead : index === 4 ? pause : 1200));
        if (options.signal?.aborted) { controller.error(options.signal.reason); return; }
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({type: 'response.output_text.delta', delta: String(index)})}\n\n`));
      }
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({type: 'response.completed', response: {}})}\n\n`));
      controller.close();
    },
  }), {headers: {'Content-Type': 'text/event-stream'}});
  const provider = createModelProvider({directory, fetcher});
  const profile = await provider.profile('account');
  await provider.save('account', {...profile, baseUrl: 'http://127.0.0.1:9/v1', model: 'm', timeoutSeconds: 5, maxAttempts: 4, retryDelaySeconds: 1, apiKey: '', clearKey: false});
  const connection = await provider.connection('account');
  const streamed = await connection.send({messages: [{role: 'user', content: 'hi'}], onText: () => {}});
  assert.equal(streamed.content, '01234567');
  // A reasoning model may think in silence before the first text: 7 s is allowed there.
  lead = 7000;
  const thoughtFirst = await connection.send({messages: [{role: 'user', content: 'hi'}], onText: () => {}});
  assert.equal(thoughtFirst.error, undefined);
  lead = 1200;
  pause = 7000;
  const silent = await connection.send({messages: [{role: 'user', content: 'hi'}], onText: () => {}});
  assert.equal(silent.error, 'PROVIDER_TIMEOUT');
});

test('a routing question is asked over chat completions with thinking off, and with the profile\'s own endpoint where that is refused', async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-model-route-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const calls=[];
  let chatStatus=200;
  const fetcher=async (url,options)=>{
    const body=JSON.parse(options.body);
    calls.push({url,body});
    if(url.endsWith('/chat/completions'))return chatStatus===200
      ?Response.json({choices:[{message:{content:'<think></think>{"type":"business","id":"snc-erp"}'},finish_reason:'stop'}]})
      :new Response('not found',{status:chatStatus});
    return Response.json({output_text:'{"type":null,"id":null}'});
  };
  const messages=[{role:'system',content:'You route one request'},{role:'user',content:'{}'}];
  for(const [baseUrl,status,answer,urls] of [
    ['http://127.0.0.1:9997/v1',200,'{"type":"business","id":"snc-erp"}',['/chat/completions']],
    ['http://127.0.0.1:9998/v1',404,'{"type":null,"id":null}',['/chat/completions','/responses']],
  ]){
    chatStatus=status;calls.length=0;
    const provider=createModelProvider({directory,fetcher});
    await provider.save('a',{baseUrl,model:'qwen',wire_api:'responses',timeoutSeconds:90,maxOutputTokens:32768,temperature:null,
      maxRequestsPerMinute:60,maxAttempts:10,retryDelaySeconds:120,quality:'enhanced',reasoningEffort:'',apiKey:'',clearKey:false});
    const connection=await provider.connection('a');
    assert.equal(await connection.route({messages,limits:{timeoutSeconds:25,maxOutputTokens:2000}}),answer);
    assert.deepEqual(calls.map(call=>new URL(call.url).pathname.replace('/v1','')),urls);
    assert.deepEqual(calls[0].body.chat_template_kwargs,{enable_thinking:false});
    assert.equal(calls[0].body.max_tokens,2000);
    assert.equal(calls[0].body.stream,false);
    if(urls[1])assert.equal(calls[1].body.chat_template_kwargs,undefined);
  }
});

const glmProfile=(baseUrl,extra={})=>({baseUrl,model:'glm-5.2',wire_api:'chat',timeoutSeconds:90,maxOutputTokens:32768,temperature:null,
  maxRequestsPerMinute:600,maxConcurrentRequests:3,maxAttempts:10,retryDelaySeconds:1,quality:'enhanced',reasoningEffort:'',apiKey:'',clearKey:false,...extra});
const glmAnswer=text=>Response.json({choices:[{message:{content:text},finish_reason:'stop'}]});
const glm429=(code,message)=>Response.json({error:{code,message}},{status:429});

test('429s are waited out without using up attempts: a work-agent step with two attempts survives several', async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-model-429-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let calls=0;
  const fetcher=async ()=>++calls<=4?glm429('1303','API 请求频率过高'):glmAnswer('{"action":"done"}');
  const provider=createModelProvider({directory,fetcher});
  await provider.save('a',glmProfile('http://127.0.0.1:9101/v1'));
  const waits=[];
  const result=await (await provider.connection('a')).agent({messages:[{role:'user',content:'hi'}],onWait:at=>waits.push(at)});
  assert.equal(result.content,'{"action":"done"}');
  assert.equal(calls,5);
  assert.ok(waits.length>=4);
});

test('requests to one server share slots: never more at once than allowed, and fewer after GLM says too many at once (1302)', async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-model-lane-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  // The server takes one request at a time; a second one at once gets 429 1302.
  let running=0,most=0,refused=0;
  const fetcher=async ()=>{
    if(running>=1){refused++;return glm429('1302','您当前使用该API的并发数过高');}
    running++;most=Math.max(most,running);
    await new Promise(resolve=>setTimeout(resolve,150));
    running--;
    return glmAnswer('ok');
  };
  const provider=createModelProvider({directory,fetcher});
  await provider.save('a',glmProfile('http://127.0.0.1:9102/v1',{maxConcurrentRequests:2}));
  const connection=await provider.connection('a');
  const results=await Promise.all(Array.from({length:6},()=>connection.send({messages:[{role:'user',content:'hi'}]})));
  assert.deepEqual(results.map(result=>result.content),Array(6).fill('ok'));
  assert.equal(most,1);
  // Two were sent at once before the server's limit was known; after that the lane held one at a time.
  assert.ok(refused<=3,`refused ${refused}`);
});

test('a used-up usage window (GLM 1308) and no balance (1113) end the request at once; rate headers hold the next one', async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-model-usage-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let answer=()=>glm429('1308','Usage limit reached for 5 hour. Your limit will reset at 2026-12-09 18:00:00');
  let calls=0;
  const provider=createModelProvider({directory,fetcher:async ()=>{calls++;return answer();}});
  await provider.save('a',glmProfile('http://127.0.0.1:9103/v1'));
  calls=0; // saving read the model list
  const connection=await provider.connection('a');
  const usage=await connection.agent({messages:[{role:'user',content:'hi'}]});
  assert.equal(usage.error,'PROVIDER_USAGE_LIMIT');
  assert.equal(usage.reset,'2026-12-09 18:00:00');
  assert.equal(calls,1);
  assert.deepEqual(rateLimitKind({error:{code:'1113',message:'余额不足'}}),{kind:'quota'});
  assert.deepEqual(rateLimitKind({error:{code:'1302'}}),{kind:'concurrency'});
  assert.deepEqual(rateLimitKind({error:{code:'rate_limit_exceeded'}}),{kind:'rate'});
  const now=Date.now();
  assert.equal(rateHeaders(new Headers({'x-ratelimit-remaining-requests':'0','x-ratelimit-reset-requests':'1m30s'}),now),now+90000);
  assert.equal(rateHeaders(new Headers({'x-ratelimit-remaining-tokens':'0','x-ratelimit-reset-tokens':'250ms'}),now),now+1000);
  assert.equal(rateHeaders(new Headers({'x-ratelimit-remaining-requests':'5'}),now),0);
  // A server that says its window is empty: the next request waits for the reset.
  const quota=createModelProvider({directory,fetcher:async ()=>{calls++;return answer();}});
  await quota.save('b',glmProfile('http://127.0.0.1:9104/v1'));
  answer=()=>new Response(JSON.stringify({choices:[{message:{content:'ok'},finish_reason:'stop'}]}),
    {headers:{'content-type':'application/json','x-ratelimit-remaining-requests':'0','x-ratelimit-reset-requests':'1.2s'}});
  const second=await quota.connection('b');
  await second.send({messages:[{role:'user',content:'1'}]});
  const started=Date.now();
  await second.send({messages:[{role:'user',content:'2'}]});
  assert.ok(Date.now()-started>=1000,`${Date.now()-started}ms`);
});

test('a 429 that outlasts the time limit returns with the time the provider allows again', async ()=>{
  const result=await providerRequest({baseUrl:'http://127.0.0.1:9105/v1',model:'m',wire_api:'chat',timeoutSeconds:5,maxOutputTokens:100,
    maxAttempts:2,retryDelaySeconds:1,jobTimeoutSeconds:3},'',{messages:[{role:'user',content:'x'}],
    fetcher:async ()=>new Response(JSON.stringify({error:{message:'slow down'}}),{status:429,headers:{'retry-after':'60'}})});
  assert.equal(result.error,'PROVIDER_HTTP_429');
  assert.ok(result.retryAt>Date.now()+50000);
});

test('an empty model ID is registered from the server model list, with the saved key; the engine is always Codex', async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-model-auto-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let listed=[{id:'text-embedding-3-small'},{id:'gpt-4.1'},{id:'gpt-5.2-codex'},{id:'gpt-5.2'}];
  const calls=[];
  const fetcher=async (url,options)=>{
    calls.push({url,options});
    return Response.json({data:listed});
  };
  const provider=createModelProvider({directory,fetcher});
  const input={...await provider.profile('account'),baseUrl:'https://api.example.com/v1',model:'',apiKey:'fixture-key',clearKey:false,engine:'snc'};
  const saved=await provider.save('account',input);
  assert.equal(saved.model,'gpt-5.2-codex');
  assert.equal(saved.modelDetected,true);
  assert.deepEqual(saved.models,['text-embedding-3-small','gpt-4.1','gpt-5.2-codex','gpt-5.2']);
  assert.equal(saved.engine,'codex');
  assert.equal(calls[0].url,'https://api.example.com/v1/models');
  assert.equal(calls[0].options.headers.Authorization,'Bearer fixture-key');
  assert.equal((await provider.connection('account')).workEngine.engine,'codex');
  // Saved again without a key and model: the kept key asks the list, and the registered model stays while listed.
  listed=[{id:'other'},{id:'gpt-5.2-codex'}];
  const again=await provider.save('account',{...input,apiKey:'',model:''});
  assert.equal(again.model,'gpt-5.2-codex');
  assert.equal(calls.at(-1).options.headers.Authorization,'Bearer fixture-key');
  // A model typed in is kept as given (the list is still read, for 명령 프롬프트).
  assert.equal((await provider.save('account',{...input,apiKey:'',model:'my-model'})).model,'my-model');
  // The list is kept with the profile; 명령 프롬프트 shows it and chooses another model from it.
  listed=[{id:'gpt-5.2-codex'},{id:'gpt-4.1'}];
  await provider.save('account',{...input,apiKey:'',model:'gpt-5.2-codex'});
  assert.deepEqual(await provider.models('account'),{model:'gpt-5.2-codex',models:['gpt-5.2-codex','gpt-4.1']});
  assert.deepEqual(await provider.select('account','gpt-4.1'),{model:'gpt-4.1',models:['gpt-5.2-codex','gpt-4.1']});
  assert.equal((await provider.connection('account')).descriptor.model,'gpt-4.1');
  assert.equal((await provider.profile('account')).baseUrl,'https://api.example.com/v1');
  listed=[{id:'gpt-4.1'},{id:'o4-mini'}];
  assert.deepEqual((await provider.models('account',{refresh:true})).models,['gpt-4.1','o4-mini']);
  await assert.rejects(provider.select('account',''),{code:'CONSOLE_INVALID_PROFILE'});
  // A server without a usable model list: the save is refused with the reason.
  listed=[{id:'bge-m3-embedding'}];
  await assert.rejects(provider.save('account',{...input,model:''}),{code:'CONSOLE_MODEL_NOT_FOUND'});
});

test('the model chosen from a list prefers the saved one, then Codex, then GPT-5, then the first text model', ()=>{
  assert.equal(chooseModel(['a','gpt-5.2-codex'],'a'),'a');
  assert.equal(chooseModel(['gpt-4.1','gpt-5.2','gpt-5.2-codex']),'gpt-5.2-codex');
  assert.equal(chooseModel(['gpt-4.1','gpt-5.2']),'gpt-5.2');
  assert.equal(chooseModel(['whisper-1','qwen3.6','glm-5']),'qwen3.6');
  assert.equal(chooseModel(['text-embedding-3-large','tts-1']),'');
  assert.equal(chooseModel([]),'');
});
