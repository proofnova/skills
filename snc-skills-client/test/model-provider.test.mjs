import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createModelProvider} from '../model-provider.mjs';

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
    temperature:null,maxRequestsPerMinute:60,maxAttempts:10,retryDelaySeconds:120,quality:'enhanced',reasoningEffort:'',
    keyConfigured:false,keyPersistence:'PROCESS_ONLY',
  });
  const input={...defaults,baseUrl:'http://127.0.0.1:9999/v1/',model:'test-model',apiKey,clearKey:false};
  assert.equal((await provider.save(account,input)).keyConfigured,true);
  assert(!(await readFile(path.join(directory,'account.json'),'utf8')).includes(apiKey));
  assert.deepEqual(await provider.test(account),{status:'CONNECTED',modelListed:true});
  const connection=await provider.connection(account);
  assert.deepEqual(connection.descriptor,{model:'test-model',timeoutSeconds:90,maxAttempts:10,retryDelaySeconds:120,quality:'enhanced'});
  assert.equal((await connection.send({messages:[{role:'user',content:'hello'}]})).content,'Response [API key redacted]');
  assert.equal(calls[1].options.headers.Authorization,'Bearer '+apiKey);
  assert.equal(JSON.parse(calls[1].options.body).max_output_tokens,32768);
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
