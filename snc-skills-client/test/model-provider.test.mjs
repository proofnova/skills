import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {chooseModel,createModelProvider,providerRequest} from '../model-provider.mjs';

test('the client uses the original model defaults and keeps API keys out of profiles and away from Codex', async t=>{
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
    temperature:null,maxRequestsPerMinute:60,maxConcurrentRequests:3,maxAttempts:10,retryDelaySeconds:120,quality:'enhanced',reasoningEffort:'',engine:'codex',fullAccess:false,
    keyConfigured:false,keyPersistence:'PROCESS_ONLY',
  });
  const input={...defaults,baseUrl:'http://127.0.0.1:9999/v1/',model:'test-model',apiKey,clearKey:false};
  assert.equal((await provider.save(account,input)).keyConfigured,true);
  assert(!(await readFile(path.join(directory,'account.json'),'utf8')).includes(apiKey));
  assert.deepEqual(await provider.test(account),{status:'CONNECTED',modelListed:true,models:['test-model']});
  const connection=await provider.connection(account);
  assert.deepEqual(connection.descriptor,{model:'test-model',timeoutSeconds:90,maxAttempts:10,retryDelaySeconds:120,quality:'enhanced'});
  // Codex's requests go through the gateway: the key is added here, never given to Codex.
  await connection.forward({route:'/responses',method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:'test-model',input:'hello'})});
  // Saving and the check each read the model list; then Codex's request.
  assert.deepEqual(calls.map(call=>call.url.split('/').at(-1)),['models','models','responses']);
  assert.equal(calls[2].options.headers.Authorization,'Bearer '+apiKey);
  assert.equal(connection.send,undefined,'answers come from Codex only');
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

test('a 429 that outlasts the time limit returns with the time the provider allows again', async ()=>{
  const result=await providerRequest({baseUrl:'http://127.0.0.1:9105/v1',model:'m',wire_api:'chat',timeoutSeconds:5,maxOutputTokens:100,
    maxAttempts:2,retryDelaySeconds:1,jobTimeoutSeconds:3},'',{messages:[{role:'user',content:'x'}],
    fetcher:async ()=>new Response(JSON.stringify({error:{message:'slow down'}}),{status:429,headers:{'retry-after':'60'}})});
  assert.equal(result.error,'PROVIDER_HTTP_429');
  assert.ok(result.retryAt>Date.now()+50000);
});

test('an empty model ID is registered from the server model list, with the saved key; an older engine name is read as Codex', async t=>{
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
  // 작업 엔진: Claude Code is kept and reaches the work engine with the model and the output limit; anything else is refused.
  const claude=await provider.save('account',{...input,apiKey:'',model:'my-model',engine:'claude',maxOutputTokens:8000});
  assert.equal(claude.engine,'claude');
  assert.equal((await provider.profile('account')).engine,'claude');
  assert.deepEqual(((({engine,model,maxOutputTokens})=>({engine,model,maxOutputTokens}))((await provider.connection('account')).workEngine)),{engine:'claude',model:'my-model',maxOutputTokens:8000});
  await assert.rejects(provider.save('account',{...input,apiKey:'',engine:'gpt'}));
  assert.equal((await provider.save('account',{...input,apiKey:'',model:'my-model',engine:'codex'})).engine,'codex');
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

test('Codex 전체 허용 is saved with the profile and reaches the work engine; it is off unless turned on', async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-model-full-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const provider=createModelProvider({directory,fetcher:async()=>Response.json({data:[{id:'m'}]})});
  const base={...(await provider.profile('a')),baseUrl:'http://127.0.0.1:9/v1',model:'m',apiKey:'',clearKey:false};
  assert.equal((await provider.save('a',base)).fullAccess,false);
  assert.equal((await provider.connection('a')).workEngine.fullAccess,false);
  assert.equal((await provider.save('a',{...base,fullAccess:true})).fullAccess,true);
  assert.equal((await provider.connection('a')).workEngine.fullAccess,true);
  await assert.rejects(provider.save('a',{...base,fullAccess:'yes'}),{code:'CONSOLE_INVALID_PROFILE'});
});

test('the routing question (명령 프롬프트, rules unsure) is one short chat request with thinking off; a server without chat is asked its own way', async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-model-route-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const calls=[];
  let chat=true;
  const answer='{"why":"테스트 요청","type":"business","id":"snc-testing"}';
  const fetcher=async(url,options={})=>{
    calls.push({url,body:options.body?JSON.parse(options.body):null});
    if(url.endsWith('/models'))return Response.json({data:[{id:'route-model'}]});
    if(url.endsWith('/chat/completions'))return chat?Response.json({choices:[{message:{content:'<think>짧게</think>'+answer}}],usage:{total_tokens:5}}):new Response('not found',{status:404});
    return Response.json({output:[{type:'message',content:[{type:'output_text',text:answer}]}],status:'completed',usage:{total_tokens:5}});
  };
  const provider=createModelProvider({directory,fetcher});
  const account='route@example.test';
  const defaults=await provider.profile(account);
  await provider.save(account,{...defaults,baseUrl:'http://127.0.0.1:9998/v1',model:'route-model',apiKey:'k-route',clearKey:false});
  const messages=[{role:'system',content:'route'},{role:'user',content:'{"request":"로그인 E2E 테스트 해줘"}'}];
  const first=await (await provider.connection(account)).classify({messages});
  assert.equal(first.content,answer,'the thinking part is dropped');
  const sent=calls.find(call=>call.url.endsWith('/chat/completions')).body;
  assert.deepEqual(sent.chat_template_kwargs,{enable_thinking:false});
  assert(sent.max_tokens<=1500);
  // A server with no chat endpoint: asked with the profile's own (Responses) from then on.
  chat=false;
  const other=createModelProvider({directory,fetcher});
  await other.save(account,{...defaults,baseUrl:'http://127.0.0.1:9997/v1',model:'route-model',apiKey:'k-route',clearKey:false});
  calls.length=0;
  assert.equal((await (await other.connection(account)).classify({messages})).content,answer);
  assert.deepEqual(calls.map(call=>call.url.split('/').at(-1)),['chat','responses'].map(name=>name==='chat'?'completions':name));
  calls.length=0;
  await (await other.connection(account)).classify({messages});
  assert.deepEqual(calls.map(call=>call.url.split('/').at(-1)),['responses']);
});

// Codex's requests share the server's lane with the app's other model requests: with one allowed at once, the second
// waits until the first answer has streamed to the end; a 429 is marked with its kind for the gateway.
test('Codex requests wait their turn in the lane until the answer has streamed; a 429 says its kind', async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-lane-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let open=0,most=0,mode='ok';
  const fetcher=async url=>{
    if(url.endsWith('/models'))return Response.json({data:[{id:'glm'}]});
    if(mode==='usage')return Response.json({error:{code:'1308',message:'usage limit, reset at 2026-12-22 18:00:00'}},{status:429});
    open++;most=Math.max(most,open);
    let sent=0;
    const body=new ReadableStream({async pull(controller){
      await new Promise(resolve=>setTimeout(resolve,40));
      if(sent++<2)controller.enqueue(new TextEncoder().encode('data: {"type":"response.output_text.delta"}\n\n'));
      else{open--;controller.close();}
    }});
    return new Response(body,{headers:{'content-type':'text/event-stream'}});
  };
  const provider=createModelProvider({directory,fetcher});
  const defaults=await provider.profile('a');
  delete defaults.keyConfigured;delete defaults.keyPersistence;
  await provider.save('a',{...defaults,baseUrl:'http://127.0.0.1:9998/v1',model:'glm',apiKey:'k',clearKey:false,maxConcurrentRequests:1});
  const connection=await provider.connection('a');
  const ask=()=>connection.forward({route:'/responses',method:'POST',headers:{},body:'{}'}).then(response=>response.text());
  await Promise.all([ask(),ask(),ask()]);
  assert.equal(most,1,'one at a time');
  mode='usage';
  const refused=await connection.forward({route:'/responses',method:'POST',headers:{},body:'{}'});
  assert.equal(refused.status,429);
  assert.equal(refused.headers.get('x-snc-rate-limit'),'usage');
});

// A server that says 200 and refuses inside the stream (GLM): the 429 it is — for the lane too, not a success.
test('codex gateway lane: a refusal inside the stream comes back as a 429 marked with its kind, an ordinary stream whole',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-lane-stream-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let refuse=true;
  const stream=text=>new Response(text,{headers:{'content-type':'text/event-stream'}});
  const fetcher=async url=>url.endsWith('/models')?Response.json({data:[{id:'glm'}]})
    :refuse?stream('event: error\ndata: {"type":"error","error":{"code":"1302","message":"too many concurrent requests"}}\n\n')
    :stream('data: {"type":"response.created"}\n\ndata: {"type":"response.output_text.delta","delta":"네"}\n\ndata: {"type":"response.completed"}\n\n');
  const provider=createModelProvider({directory,fetcher});
  const defaults=await provider.profile('s');
  delete defaults.keyConfigured;delete defaults.keyPersistence;
  await provider.save('s',{...defaults,baseUrl:'http://127.0.0.1:9997/v1',model:'glm',apiKey:'k',clearKey:false,maxConcurrentRequests:2});
  const connection=await provider.connection('s');
  const ask=()=>connection.forward({route:'/responses',method:'POST',headers:{},body:'{}'});
  const refused=await ask();
  assert.equal(refused.status,429);
  assert.equal(refused.headers.get('x-snc-rate-limit'),'concurrency');
  assert.match(await refused.text(),/1302/u);
  refuse=false;
  const fine=await ask();
  assert.equal(fine.status,200);
  assert.match(await fine.text(),/response\.created[\s\S]*response\.output_text\.delta[\s\S]*response\.completed/u);
});

// 429s not met at all: Codex requests keep to the requests-per-minute limit, and the number at once a server allowed
// before it said 1302 is kept on this PC, so after a restart the app starts there.
test('Codex requests keep the per-minute limit, and a server\'s 1302 limit is remembered after a restart', async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-lane2-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let refuse=true,open=0,most=0;
  const fetcher=async url=>{
    if(url.endsWith('/models'))return Response.json({data:[{id:'glm'}]});
    if(refuse){refuse=false;return Response.json({error:{code:'1302',message:'并发数过高'}},{status:429});}
    open++;most=Math.max(most,open);
    await new Promise(resolve=>setTimeout(resolve,30));
    open--;
    return Response.json({output:[]});
  };
  const save=async provider=>{
    const defaults=await provider.profile('a');
    delete defaults.keyConfigured;delete defaults.keyPersistence;
    await provider.save('a',{...defaults,baseUrl:'http://127.0.0.1:9997/v1',model:'glm',apiKey:'k',clearKey:false,maxConcurrentRequests:2,maxRequestsPerMinute:2});
    return provider.connection('a');
  };
  const first=await save(createModelProvider({directory,fetcher}));
  const ask=connection=>connection.forward({route:'/responses',method:'POST',headers:{},body:'{}'}).then(response=>response.text());
  // Two requests at once: one refused with 1302 → the limit drops (to the one that was running at the time).
  await Promise.all([ask(first),ask(first)]);
  const kept=JSON.parse(await readFile(path.join(directory,'.lanes.json'),'utf8'));
  assert.equal(kept['http://127.0.0.1:9997'].limit,1);
  // The per-minute limit (2): a third request in the same minute waits instead of going.
  const controller=new AbortController();
  const third=first.forward({route:'/responses',method:'POST',headers:{},body:'{}',signal:controller.signal});
  const settled=await Promise.race([third.then(()=>'went',()=>'stopped'),new Promise(resolve=>setTimeout(()=>resolve('waiting'),300))]);
  assert.equal(settled,'waiting');
  controller.abort();
  // Restarted (a new provider on the same folder): one at a time from the start.
  most=0;
  const again=await save(createModelProvider({directory,fetcher}));
  await Promise.all([ask(again),ask(again)]);
  assert.equal(most,1);
});
