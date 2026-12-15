import assert from 'node:assert/strict';
import {test} from 'node:test';
import {providerUrl} from '../scripts/local-provider.mjs';

test('the model base URL accepts http or https on any host and rejects credentials, queries and other schemes',()=>{
  assert.equal(providerUrl('http://common.llm.snc.com/v1/'),'http://common.llm.snc.com/v1');
  assert.equal(providerUrl('http://10.0.0.5:8000/v1'),'http://10.0.0.5:8000/v1');
  assert.equal(providerUrl('https://api.example.com/v1'),'https://api.example.com/v1');
  for(const given of ['common.llm.snc.com/v1','ftp://common.llm.snc.com/v1','http://user:pw@common.llm.snc.com/v1','https://api.example.com/v1?api-version=1'])
    assert.throws(()=>providerUrl(given),{code:'CONSOLE_INVALID_URL'},given);
});
