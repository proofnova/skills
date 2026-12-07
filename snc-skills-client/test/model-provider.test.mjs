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
    temperature:null,maxRequestsPerMinute:60,maxAttempts:10,retryDelaySeconds:120,quality:'enhanced',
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
