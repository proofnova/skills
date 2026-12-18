import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createClientRecords} from '../client-records.mjs';

// Which 업무·직원·프로젝트 a line belongs to is the server's rules' choice: no model of the app is asked, and a line
// the rules cannot settle goes on without a target (Codex does the work either way).
test('규칙으로 정한 업무는 그대로 쓰고, 정하지 못한 줄은 모델에 묻지 않고 대상 없이 진행한다', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'snc-client-route-'));
  const envelopes = [];
  const request = async (settings, method, route, unused, body) => {
    if (route === '/api/client/authorize') return Response.json({storage: 'client', licenseId: settings.license});
    if (route === '/api/client/import') return Response.json({records: {}, console: {sessions: [], turns: [], turn_dispatch: []}});
    const envelope = JSON.parse(body);
    envelopes.push(envelope);
    if (envelope.route === '/api/snapshot') return Response.json({result: {}, records: {}});
    if (envelope.route === '/api/console/route') {
      if (envelope.input.prompt.startsWith('FB60'))
        return Response.json({result: {target: null, selectedBy: null, routedBy: 'RULES', question: [{role: 'system', content: 'route'}], limits: {}}});
      return Response.json({result: {target: {type: 'business', id: 'snc-testing', name: '테스트 업무'}, selectedBy: 'AUTOMATIC', routedBy: 'RULES'}});
    }
    throw new Error('unexpected ' + envelope.route);
  };
  const client = createClientRecords({directory, request, index() {}});
  const settings = {server: 'https://snc.example', license: 'primary'};
  const json = response => response.json();
  try {
    await client.command(settings, 'GET', '/api/snapshot', {});
    assert.equal((await json(await client.command(settings, 'POST', '/api/console/route', {prompt: '회귀 테스트 돌려줘'}))).target.id, 'snc-testing');
    const unsettled = await json(await client.command(settings, 'POST', '/api/console/route', {prompt: 'FB60 막힘'}));
    assert.equal(unsettled.target, null);
    // The server was asked once per line, and never with a model's answer.
    assert.deepEqual(envelopes.filter(item => item.route === '/api/console/route').map(item => item.input.answer), [undefined, undefined]);
    assert.ok(envelopes.every(item => item.localModel === undefined));
  } finally { await rm(directory, {recursive: true, force: true}); }
});
