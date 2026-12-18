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
