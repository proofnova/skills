import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createClientRecords} from '../client-records.mjs';

// A line the server's rules cannot settle comes back with a question; this PC's model answers it and the answer goes
// with the line. A settled line, or one whose question gets no answer, is sent as it is.
test('규칙으로 정하지 못한 줄은 이 PC의 모델에 물어 답을 함께 보내고, 정해진 줄은 그대로 보낸다', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'snc-client-route-'));
  const sessionId = randomUUID(), envelopes = [], asked = [];
  const question = [{role: 'system', content: 'You route one request'}, {role: 'user', content: '{"request":"FB60 막힘"}'}];
  const request = async (settings, method, route, unused, body) => {
    if (route === '/api/client/authorize') return Response.json({storage: 'client', licenseId: settings.license});
    if (route === '/api/client/import') return Response.json({records: {}, console: {
      sessions: [{id: sessionId, title: '세션', target: 'null', folder: null, archived: 0, favorite: 0, created: 1, updated: 1}], turns: [], turn_dispatch: []}});
    if (route === '/api/client/ack') return Response.json({acknowledged: true});
    const envelope = JSON.parse(body);
    envelopes.push(envelope);
    if (envelope.route === '/api/snapshot') return Response.json({result: {commandConsoleClientProvider: true, commandConsoleRouteQuestions: true}, records: {}});
    if (envelope.route === '/api/console/route') {
      const {prompt, answer} = envelope.input;
      if (answer !== undefined) return Response.json({result: {target: {type: 'business', id: 'snc-erp', name: 'ERP 업무'}, selectedBy: 'AUTOMATIC', routedBy: 'MODEL'}});
      if (prompt.startsWith('FB60')) return Response.json({result: {target: null, selectedBy: null, routedBy: 'RULES', question, limits: {timeoutSeconds: 25, maxOutputTokens: 2000}}});
      return Response.json({result: {target: {type: 'business', id: 'snc-testing', name: '테스트 업무'}, selectedBy: 'AUTOMATIC', routedBy: 'RULES'}});
    }
    if (envelope.route === '/api/console/send') return Response.json({result: {turnId: envelope.input.turnId}, console: {}});
    throw new Error('unexpected ' + envelope.route);
  };
  let reply = '{"type":"business","id":"snc-erp"}';
  const modelProvider = {connection: async () => ({
    descriptor: {model: 'm', timeoutSeconds: 30, maxAttempts: 1, retryDelaySeconds: 1},
    async route({messages, limits}) { asked.push({messages, limits}); return reply; },
    async send() { return {content: '답'}; },
  })};
  const client = createClientRecords({directory, request, modelProvider, index() {}});
  const settings = {server: 'https://snc.example', license: 'primary'};
  const json = response => response.json();
  try {
    await client.command(settings, 'GET', '/api/snapshot', {});
    // Agent work asks for the target: the question goes to the model and its answer back to the server.
    assert.deepEqual(await json(await client.command(settings, 'POST', '/api/console/route', {prompt: 'FB60 막힘'})),
      {target: {type: 'business', id: 'snc-erp', name: 'ERP 업무'}, selectedBy: 'AUTOMATIC', routedBy: 'MODEL'});
    assert.deepEqual(asked[0], {messages: question, limits: {timeoutSeconds: 25, maxOutputTokens: 2000}});
    assert.equal(envelopes.filter(item => item.route === '/api/console/route').at(-1).input.answer, reply);
    // A settled line asks no model.
    assert.equal((await json(await client.command(settings, 'POST', '/api/console/route', {prompt: '회귀 테스트 돌려줘'}))).routedBy, 'RULES');
    assert.equal(asked.length, 1);
    // A line sent in a session without a target carries the model's answer.
    await client.command(settings, 'POST', '/api/console/send', {sessionId, turnId: randomUUID(), prompt: 'FB60 막힘', files: []});
    assert.equal(envelopes.at(-1).route, '/api/console/send');
    assert.equal(envelopes.at(-1).input.routeAnswer, reply);
    await client.command(settings, 'POST', '/api/console/send', {sessionId, turnId: randomUUID(), prompt: '회귀 테스트 돌려줘', files: []});
    assert.equal(envelopes.at(-1).input.routeAnswer, undefined);
    // No answer from the model: the question is dropped and the rules' choice stands.
    reply = undefined;
    assert.deepEqual(await json(await client.command(settings, 'POST', '/api/console/route', {prompt: 'FB60 막힘'})),
      {target: null, selectedBy: null, routedBy: 'RULES'});
  } finally { await rm(directory, {recursive: true, force: true}); }
});
