import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmod, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {claudeEnvironment, claudeMessageBefore, collectMessage, installClaude, installedClaude, messagesStream, startClaudeGateway, toResponsesRequest} from '../claude-engine.mjs';
import {createWorkAgent} from '../work-agent.mjs';

async function folder(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-claude-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return root;
}
const sse = events => new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), {headers: {'content-type': 'text/event-stream'}});

// Claude Code's Messages request becomes a Responses request for the AI API's model: system as instructions, text and
// images as input parts, tool calls and their results as function calls and outputs, tools as functions.
test('a Messages request is sent to the AI API as a Responses request', () => {
  const body = toResponsesRequest({model: 'claude-x', max_tokens: 64000, system: [{type: 'text', text: '규칙'}, {type: 'text', text: '둘째'}],
    tools: [{name: 'Bash', description: 'run', input_schema: {$schema: 'http://json-schema.org/draft-07/schema#', type: 'object', properties: {command: {type: 'string'}}}},
      {type: 'web_search_20250305', name: 'web_search'}],
    tool_choice: {type: 'auto'},
    messages: [
      {role: 'user', content: '안녕'},
      {role: 'assistant', content: [{type: 'thinking', thinking: '...', signature: 's'}, {type: 'text', text: '보겠습니다'}, {type: 'tool_use', id: 't1', name: 'Bash', input: {command: 'ls'}}]},
      {role: 'user', content: [{type: 'tool_result', tool_use_id: 't1', content: [{type: 'text', text: 'a.txt'}]}, {type: 'text', text: '다음'},
        {type: 'image', source: {type: 'base64', media_type: 'image/png', data: 'QQ=='}}]},
    ]}, {model: 'glm', effort: 'high', maxOutputTokens: 32768});
  assert.equal(body.model, 'glm');
  assert.equal(body.instructions, '규칙\n둘째');
  assert.equal(body.max_output_tokens, 32768);
  assert.deepEqual(body.reasoning, {effort: 'high'});
  assert.equal(body.stream, true);
  assert.deepEqual(body.tools, [{type: 'function', name: 'Bash', description: 'run', parameters: {type: 'object', properties: {command: {type: 'string'}}}}]);
  assert.equal(body.tool_choice, 'auto');
  assert.deepEqual(body.input, [
    {role: 'user', content: [{type: 'input_text', text: '안녕'}]},
    {role: 'assistant', content: [{type: 'output_text', text: '보겠습니다'}]},
    {type: 'function_call', call_id: 't1', name: 'Bash', arguments: '{"command":"ls"}'},
    {type: 'function_call_output', call_id: 't1', output: 'a.txt'},
    {role: 'user', content: [{type: 'input_text', text: '다음'}, {type: 'input_image', image_url: 'data:image/png;base64,QQ=='}]},
  ]);
});

// The AI API's Responses events become Messages events: text deltas, a function call as a tool_use block with its
// arguments, and the stop reason.
test('the AI API\'s answer comes back to Claude Code as Messages events', () => {
  const stream = messagesStream({model: 'glm', id: 'msg_1'});
  const events = [
    {type: 'response.created', response: {id: 'r'}},
    {type: 'response.output_text.delta', item_id: 'm1', delta: '안'},
    {type: 'response.output_text.delta', item_id: 'm1', delta: '녕'},
    {type: 'response.output_item.done', item: {type: 'message', id: 'm1', content: [{type: 'output_text', text: '안녕'}]}},
    {type: 'response.output_item.done', item: {type: 'function_call', id: 'f1', call_id: 'c1', name: 'Write', arguments: '{"file_path":"a"}'}},
    {type: 'response.completed', response: {usage: {input_tokens: 5, output_tokens: 2}}},
  ].flatMap(event => stream.push(event)).concat(stream.end());
  assert.deepEqual(events.map(event => event.type), ['message_start', 'content_block_start', 'content_block_delta', 'content_block_delta', 'content_block_stop',
    'content_block_start', 'content_block_delta', 'content_block_stop', 'message_delta', 'message_stop']);
  const message = collectMessage(events);
  assert.deepEqual(message.content, [{type: 'text', text: '안녕'}, {type: 'tool_use', id: 'c1', name: 'Write', input: {file_path: 'a'}}]);
  assert.equal(message.stop_reason, 'tool_use');
  assert.deepEqual(message.usage, {input_tokens: 5, output_tokens: 2});
});

test('the Claude gateway answers through forward, hands a 429 back at once and keeps out other callers', async t => {
  const asked = [];
  let refuse = false;
  const gateway = await startClaudeGateway({model: 'glm', forward: async request => {
    asked.push(JSON.parse(request.body));
    if (refuse) return Response.json({error: {code: '1302', message: 'too many'}}, {status: 429, headers: {'retry-after': '0'}});
    return sse([{type: 'response.created'}, {type: 'response.output_item.done', item: {type: 'message', id: 'm', content: [{type: 'output_text', text: '네'}]}},
      {type: 'response.completed', response: {usage: {input_tokens: 1, output_tokens: 1}}}]);
  }});
  t.after(() => gateway.close());
  const ask = (body, key = gateway.token) => fetch(gateway.url + '/v1/messages?beta=true', {method: 'POST', headers: {'x-api-key': key, 'content-type': 'application/json'}, body: JSON.stringify(body)});
  assert.equal((await ask({messages: []}, 'wrong')).status, 401);
  const whole = await (await ask({model: 'claude', max_tokens: 10, messages: [{role: 'user', content: '안녕'}]})).json();
  assert.deepEqual(whole.content, [{type: 'text', text: '네'}]);
  assert.equal(whole.stop_reason, 'end_turn');
  const streamed = await (await ask({model: 'claude', max_tokens: 10, stream: true, messages: [{role: 'user', content: '안녕'}]})).text();
  assert.match(streamed, /event: message_start[\s\S]*text_delta[\s\S]*event: message_stop/u);
  // A 429: once, passed back as a rate_limit_error that Claude Code must not retry.
  refuse = true;
  const before = asked.length;
  const limited = await ask({max_tokens: 10, messages: [{role: 'user', content: 'x'}]});
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('x-should-retry'), 'false');
  assert.equal((await limited.json()).error.type, 'rate_limit_error');
  assert.equal(asked.length - before, 1);
  const counted = await (await fetch(gateway.url + '/v1/messages/count_tokens', {method: 'POST', headers: {'x-api-key': gateway.token}, body: JSON.stringify({messages: [{role: 'user', content: 'abcd'.repeat(10)}]})})).json();
  assert.ok(counted.input_tokens > 0);
});

test('Claude Code runs with nothing of a Claude login or key on this PC', () => {
  const env = claudeEnvironment({PATH: '/bin', ANTHROPIC_API_KEY: 'mine', ANTHROPIC_AUTH_TOKEN: 'oauth', CLAUDE_CODE_OAUTH_TOKEN: 'x', CLAUDE_CONFIG_DIR: '/home/me/.claude', CLAUDECODE: '1'},
    {home: '/app/claude/home', url: 'http://127.0.0.1:1', token: 'sk-snc-t', model: 'glm'});
  assert.equal(env.ANTHROPIC_API_KEY, 'sk-snc-t');
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, undefined);
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  assert.equal(env.CLAUDECODE, undefined);
  assert.equal(env.CLAUDE_CONFIG_DIR, '/app/claude/home');
  assert.equal(env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:1');
  assert.equal(env.CLAUDE_CODE_MAX_RETRIES, '0');
  assert.equal(env.PATH, '/bin');
});

// The pinned package: checked against its SHA-512 before it is unpacked; a different one is refused.
test('the pinned Claude Code is installed only when its SHA-512 matches', async t => {
  const root = await folder(t);
  const build = path.join(root, 'build', 'package');
  await mkdir(build, {recursive: true});
  await writeFile(path.join(build, 'claude'), '#!/bin/sh\necho claude\n');
  const archive = path.join(root, 'pkg.tgz');
  execFileSync('tar', ['-czf', archive, '-C', path.join(root, 'build'), 'package']);
  const bytes = await readFile(archive);
  const pin = {version: '9.9.9', packages: {'linux-x64': 'sha512-' + createHash('sha512').update(bytes).digest('base64')}};
  const asked = [];
  const fetchOk = async url => { asked.push(url); return new Response(bytes); };
  const dest = path.join(root, 'claude', 'linux-x64');
  const binary = await installClaude({dest, platform: 'linux', arch: 'x64', pin, fetch: fetchOk, registry: 'https://mirror.example/npm'});
  assert.equal(binary, path.join(dest, 'claude'));
  assert.deepEqual(asked, ['https://mirror.example/npm/@anthropic-ai/claude-code-linux-x64/-/claude-code-linux-x64-9.9.9.tgz']);
  assert.equal(await installedClaude({appDir: root, platform: 'linux', arch: 'x64', pin}), binary);
  const bad = {...pin, packages: {'linux-x64': 'sha512-AAAA'}};
  await assert.rejects(installClaude({dest: path.join(root, 'other'), platform: 'linux', arch: 'x64', pin: bad, fetch: fetchOk}), /SHA-512/u);
  assert.equal(await installedClaude({appDir: root, platform: 'linux', arch: 'x64', pin: {...pin, version: '1.0.0'}}), null);
});

// A stand-in for Claude Code: stream-json in and out. It writes a file (Write), asks the app's permission for a
// command (mcp__snc__approve through --mcp-config), and answers; "429" in the request makes it fail like a refused API.
const fakeClaude = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
fs.writeFileSync(path.join(__dirname, 'args-' + Date.now() + '.json'), JSON.stringify({args, env: {CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, ANTHROPIC_AUTH_TOKEN: process.env.ANTHROPIC_AUTH_TOKEN ?? null, key: process.env.ANTHROPIC_API_KEY}}));
const say = event => process.stdout.write(JSON.stringify(event) + String.fromCharCode(10));
const config = JSON.parse(fs.readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.snc;
let id = 0;
const rpc = (method, params) => fetch(config.url, {method: 'POST', headers: {'content-type': 'application/json', ...config.headers}, body: JSON.stringify({jsonrpc: '2.0', id: ++id, method, params})}).then(r => r.json());
let input = '';
process.stdin.on('data', chunk => input += chunk);
process.stdin.on('end', async () => {
  const message = JSON.parse(input.trim());
  const text = message.message.content[0].text;
  const resumed = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : null;
  const session = resumed ?? 'sess-1';
  say({type: 'system', subtype: 'init', session_id: session});
  if (text.includes('429')) { say({type: 'result', subtype: 'success', is_error: true, result: 'API Error: 429 {"type":"error","error":{"type":"rate_limit_error","message":"429 {\\\\"code\\\\":\\\\"1302\\\\"}"}}', session_id: session}); return; }
  say({type: 'assistant', message: {content: [{type: 'text', text: '파일을 만들겠습니다.'}, {type: 'tool_use', id: 'w1', name: 'Write', input: {file_path: path.join(process.cwd(), 'made.txt'), content: 'hi'}}]}});
  fs.writeFileSync(path.join(process.cwd(), 'made.txt'), 'hi');
  say({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'w1', content: 'File created'}]}});
  say({type: 'assistant', message: {content: [{type: 'tool_use', id: 'b1', name: 'Bash', input: {command: 'npm install left-pad'}}]}});
  await rpc('initialize', {protocolVersion: '2025-06-18'});
  const answer = JSON.parse((await rpc('tools/call', {name: 'approve', arguments: {tool_name: 'Bash', input: {command: 'npm install left-pad'}}})).result.content[0].text);
  say({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'b1', content: answer.behavior === 'allow' ? 'added 1 package' : answer.message, is_error: answer.behavior !== 'allow'}]}});
  say({type: 'assistant', message: {content: [{type: 'text', text: '끝났습니다: ' + answer.behavior + (resumed ? ' (이어서)' : '')}]}});
  say({type: 'result', subtype: 'success', is_error: false, result: '끝났습니다: ' + answer.behavior + (resumed ? ' (이어서)' : ''), session_id: session, usage: {input_tokens: 3, output_tokens: 2}});
});
`;
async function finish(agent, id, onPending = () => {}) {
  for (const deadline = Date.now() + 60000; Date.now() < deadline;) {
    const state = agent.status({id});
    if (state.pending) onPending(state);
    if (state.status !== 'RUNNING') return state;
    await delay(25);
  }
  throw new Error('timeout');
}
const claudeModel = {workEngine: {engine: 'claude', wire_api: 'responses', model: 'glm'}, forward: async () => new Response('{}')};

test('Claude Code does the work like Codex: steps, the app\'s approval, the same conversation next time, a 429 stops for 다시 이어서 하기', async t => {
  const root = await folder(t);
  const store = await folder(t);
  const bin = path.join(store, 'claude');
  await writeFile(bin, fakeClaude);
  await chmod(bin, 0o755);
  const previous = process.env.SNC_CLAUDE_BIN;
  process.env.SNC_CLAUDE_BIN = bin;
  t.after(() => { if (previous === undefined) delete process.env.SNC_CLAUDE_BIN; else process.env.SNC_CLAUDE_BIN = previous; });
  const agent = createWorkAgent({directory: store, folderOf: async () => root, browser: async () => ({})});
  const first = agent.start({sessionId: 'c1', goal: '파일 만들어줘', connection: async () => claudeModel}).id;
  let pending;
  const state = await finish(agent, first, current => { if (!pending) { pending = current.pending; agent.approve({id: first, decision: 'once'}); } });
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(state.engine, 'claude');
  assert.equal(state.codexThread, 'sess-1');
  assert.equal(state.codexContinued, false);
  assert.deepEqual(pending, {kind: 'run', command: 'npm install left-pad'});
  assert.match(state.summary, /끝났습니다: allow/u);
  const write = state.steps.find(step => step.action === 'write');
  assert.equal(write.path, 'made.txt');
  assert.equal(write.before, 'none');
  assert.equal(write.thought, '파일을 만들겠습니다.');
  const run = state.steps.find(step => step.action === 'run');
  assert.equal(run.command, 'npm install left-pad');
  assert.equal(run.ok, true);
  assert.deepEqual(state.changes.map(change => change.path), ['made.txt']);
  // The next request goes on in the same Claude conversation.
  const second = agent.start({sessionId: 'c1', goal: '이어서', connection: async () => claudeModel}).id;
  const next = await finish(agent, second, current => { if (current.pending) agent.approve({id: second, decision: 'deny'}); });
  assert.equal(next.codexContinued, true);
  assert.match(next.summary, /deny \(이어서\)/u);
  // A 429 stops the work at once, marked for 다시 이어서 하기.
  const third = agent.start({sessionId: 'c1', goal: '429 나게', connection: async () => claudeModel}).id;
  const stopped = await finish(agent, third);
  assert.equal(stopped.status, 'FAILED');
  assert.match(stopped.error, /요청 제한\(429\)으로 작업이 멈췄습니다/u);
  // Claude Code ran with its own config folder and the gateway's key, never a login of this PC.
  const runs = (await import('node:fs')).readdirSync(store).filter(name => name.startsWith('args-')).sort();
  const seen = JSON.parse(await readFile(path.join(store, runs[0]), 'utf8'));
  assert.ok(seen.env.CLAUDE_CONFIG_DIR.endsWith('claude-home'));
  assert.equal(seen.env.ANTHROPIC_AUTH_TOKEN, null);
  assert.match(seen.env.key, /^sk-snc-/u);
  assert.ok(seen.args.includes('--permission-prompt-tool') && seen.args.includes('mcp__snc__approve') && seen.args.includes('--strict-mcp-config'));
  assert.ok(JSON.parse(await readFile(path.join(store, runs[1]), 'utf8')).args.includes('--resume'));
});

// Going back in a conversation: Claude Code resumes at the last thing it said before that point.
test('the message a Claude Code session goes back to is the last one it said before that time', () => {
  const at = seconds => new Date(Date.UTC(2026, 11, 28, 0, 0, seconds)).toISOString(), ms = seconds => Date.UTC(2026, 11, 28, 0, 0, seconds);
  const record = [
    {type: 'user', uuid: 'u1', timestamp: at(1)}, {type: 'assistant', uuid: 'a1', timestamp: at(2)},
    {type: 'user', uuid: 'u2', timestamp: at(10)}, {type: 'assistant', uuid: 'a2-tool', timestamp: at(11)}, {type: 'user', uuid: 'u2-result', timestamp: at(12)},
    {type: 'assistant', uuid: 'a2', timestamp: at(13)}, {type: 'assistant', uuid: 'side', timestamp: at(14), isSidechain: true},
    {type: 'user', uuid: 'u3', timestamp: at(20)}, {type: 'assistant', uuid: 'a3', timestamp: at(21)},
  ].map(line => JSON.stringify(line)).join('\n') + '\nnot json\n';
  assert.equal(claudeMessageBefore(record, ms(20)), 'a2');
  assert.equal(claudeMessageBefore(record, ms(10)), 'a1');
  assert.equal(claudeMessageBefore(record, ms(1)), null);
  assert.equal(claudeMessageBefore(record, ms(99)), 'a3');
  assert.equal(claudeMessageBefore('', ms(99)), null);
});

// From the review of 12-28, each seen with the real Claude Code or in the code.
test('gateway: a tool call is answered as a kept-alive stream, a stream cut short is an error, a reasoning level above high goes again at high', async t => {
  const {mcpResponder} = await import('../codex-engine.mjs');
  let mode = 'cut';
  const asked = [];
  const gateway = await startClaudeGateway({model: 'glm', effort: 'xhigh',
    mcp: mcpResponder({tools: [{name: 'slow', description: 'd', inputSchema: {type: 'object', properties: {}}}], call: async () => { await delay(120); return '끝'; }}),
    forward: async request => {
      const body = JSON.parse(request.body);
      asked.push(body);
      if (mode === 'effort' && body.reasoning?.effort === 'xhigh') return Response.json({error: {message: "Invalid value: 'xhigh'. Supported reasoning effort values are 'low', 'medium', 'high'."}}, {status: 400});
      return sse([{type: 'response.created'}, {type: 'response.output_item.done', item: {type: 'message', id: 'm', content: [{type: 'output_text', text: '반쯤'}]}},
        ...(mode === 'cut' ? [] : [{type: 'response.completed', response: {usage: {input_tokens: 1, output_tokens: 1}}}])]);
    }});
  t.after(() => gateway.close());
  const ask = body => fetch(gateway.url + '/v1/messages', {method: 'POST', headers: {'x-api-key': gateway.token, 'content-type': 'application/json'}, body: JSON.stringify(body)});
  // The answer's stream ended without its end: not an answer (the app waits and goes on, as with Codex).
  const cut = await ask({max_tokens: 10, messages: [{role: 'user', content: 'x'}]});
  assert.equal(cut.status, 500);
  assert.match((await cut.json()).error.message, /stream disconnected before completion/u);
  const streamed = await (await ask({max_tokens: 10, stream: true, messages: [{role: 'user', content: 'x'}]})).text();
  assert.match(streamed, /event: error[\s\S]*stream disconnected before completion/u);
  assert.doesNotMatch(streamed, /message_stop/u);
  // xhigh refused: once more at high, and high from then on.
  mode = 'effort';
  const before = asked.length;
  assert.equal((await ask({max_tokens: 10, messages: [{role: 'user', content: 'x'}]})).status, 200);
  assert.deepEqual(asked.slice(before).map(body => body.reasoning?.effort), ['xhigh', 'high']);
  assert.equal((await ask({max_tokens: 10, messages: [{role: 'user', content: 'x'}]})).status, 200);
  assert.equal(asked.at(-1).reasoning?.effort, 'high');
  // The app's tools: a call answers at once as an event stream (Claude Code gives a call 60 s to answer), its
  // result as the stream's message; other requests as plain JSON.
  const mcp = (message, accept) => fetch(gateway.url + '/mcp', {method: 'POST', headers: {authorization: 'Bearer ' + gateway.token, 'content-type': 'application/json', accept}, body: JSON.stringify(message)});
  const call = await mcp({jsonrpc: '2.0', id: 7, method: 'tools/call', params: {name: 'slow', arguments: {}}}, 'application/json, text/event-stream');
  assert.match(call.headers.get('content-type'), /text\/event-stream/u);
  const text = await call.text();
  assert.match(text, /^: working\n\n/u);
  assert.deepEqual(JSON.parse(/event: message\ndata: (.*)\n/u.exec(text)[1]), {jsonrpc: '2.0', id: 7, result: {content: [{type: 'text', text: '끝'}]}});
  const listed = await mcp({jsonrpc: '2.0', id: 8, method: 'tools/list'}, 'application/json, text/event-stream');
  assert.match(listed.headers.get('content-type'), /application\/json/u);
  assert.equal((await listed.json()).result.tools[0].name, 'slow');
  const plain = await mcp({jsonrpc: '2.0', id: 9, method: 'tools/call', params: {name: 'slow', arguments: {}}}, 'application/json');
  assert.equal((await plain.json()).result.content[0].text, '끝');
});
