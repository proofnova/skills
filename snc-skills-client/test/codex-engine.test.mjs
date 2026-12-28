import assert from 'node:assert/strict';
import {chmod, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {codexCandidates, codexConfig, exploration, forkCodexThread, fromServerEvent, shownCommand, sseTransformer, startCodexGateway, toServerRequest, turnsKept, turnStarted} from '../codex-engine.mjs';
import {repairPatch} from '../patch-text.mjs';
import {createWorkAgent, parsePatch} from '../work-agent.mjs';

async function folder(t, name = 'snc-codex-') {
  const root = await mkdtemp(path.join(os.tmpdir(), name));
  t.after(() => rm(root, {recursive: true, force: true}));
  return root;
}

test('patches as models write them are made strict for both engines', () => {
  // Missing Begin, an End between files, @@ in a new file, a context line without its space.
  const fixed = repairPatch('*** Add File: src/a.js\n@@\n+export const a = 1;\n*** End Patch\n\n*** Update File: src/b.js\n@@ export function b() {\n-  return 1;\n+  return 2;\n}\n');
  assert.equal(fixed, '*** Begin Patch\n*** Add File: src/a.js\n+export const a = 1;\n*** Update File: src/b.js\n@@ export function b() {\n-  return 1;\n+  return 2;\n }\n*** End Patch\n');
  // Unified-diff hunk headers, an empty @@ @@, a fence and a Move to the same file.
  assert.equal(repairPatch('```diff\n*** Begin Patch\n*** Update File: a.js\n*** Move to: a.js\n@@ -1,6 +1,8 @@\n-x\n+y\n@@ @@\n-p\n+q\n*** End Patch\n```'),
    '*** Begin Patch\n*** Update File: a.js\n@@\n-x\n+y\n@@\n-p\n+q\n*** End Patch\n');
  // A strict patch stays as it is.
  const strict = '*** Begin Patch\n*** Update File: a.js\n@@ function f\n-a\n+b\n*** Delete File: c.js\n*** End Patch\n';
  assert.equal(repairPatch(strict), strict);
  // The work agent's own patch action reads the repaired form.
  assert.deepEqual(parsePatch('*** Update File: a.js\n@@ -1 +1 @@\n-a\n+b').map(file => [file.kind, file.path, file.hunks[0].lines]), [['update', 'a.js', ['-a', '+b']]]);
});

test('custom tools go to the server as functions and come back as custom tool calls with a strict patch', () => {
  const {body, custom} = toServerRequest({model: 'm', tools: [{type: 'function', name: 'exec_command'}, {type: 'custom', name: 'apply_patch', description: 'Edit files.', format: {type: 'grammar', definition: 'start: x'}}],
    input: [{role: 'user', content: 'hi'}, {type: 'custom_tool_call', call_id: 'c1', name: 'apply_patch', input: '*** Begin Patch\n*** End Patch'},
      {type: 'custom_tool_call_output', call_id: 'c1', output: [{type: 'input_text', text: 'Success'}]}]});
  assert.deepEqual([...custom], ['apply_patch']);
  assert.equal(body.tools[1].type, 'function');
  assert.deepEqual(body.tools[1].parameters.required, ['input']);
  assert.match(body.tools[1].description, /Grammar of input/u);
  assert.deepEqual(body.input[1], {type: 'function_call', call_id: 'c1', name: 'apply_patch', arguments: JSON.stringify({input: '*** Begin Patch\n*** End Patch'})});
  assert.deepEqual(body.input[2], {type: 'function_call_output', call_id: 'c1', output: 'Success'});

  const state = {custom, ids: new Set()};
  const call = {type: 'function_call', id: 'fc_1', call_id: 'c2', name: 'apply_patch', arguments: JSON.stringify({input: '*** Add File: n.js\n+1'}), status: 'completed'};
  const added = fromServerEvent({type: 'response.output_item.added', item: {...call, arguments: '', status: 'in_progress'}}, state);
  assert.equal(added.item.type, 'custom_tool_call');
  assert.equal(fromServerEvent({type: 'response.function_call_arguments.delta', item_id: 'fc_1', delta: '{"in'}, state), null);
  const done = fromServerEvent({type: 'response.output_item.done', item: call}, state);
  assert.deepEqual(done.item, {type: 'custom_tool_call', id: 'fc_1', call_id: 'c2', name: 'apply_patch', input: '*** Begin Patch\n*** Add File: n.js\n+1\n*** End Patch\n', status: 'completed'});
  // Other function calls pass unchanged.
  const other = {type: 'response.output_item.done', item: {type: 'function_call', name: 'exec_command', arguments: '{}'}};
  assert.equal(fromServerEvent(other, state), other);
  // Streamed events split anywhere are converted block by block.
  const sse = sseTransformer({custom, ids: new Set()});
  const text = `event: response.output_item.done\ndata: ${JSON.stringify({type: 'response.output_item.done', item: call})}\n\nevent: response.completed\ndata: ${JSON.stringify({type: 'response.completed', response: {output: [call]}})}\n\n`;
  const out = sse.push(text.slice(0, 50)) + sse.push(text.slice(50)) + sse.end();
  const events = out.split('\n\n').filter(Boolean).map(block => JSON.parse(block.split('\n').find(line => line.startsWith('data:')).slice(5)));
  assert.deepEqual(events.map(event => event.item?.type ?? event.response.output[0].type), ['custom_tool_call', 'custom_tool_call']);
});

test('the gateway takes only its token, adds the key on the app side and converts the stream', async t => {
  const sent = [];
  const gateway = await startCodexGateway({forward: async request => {
    sent.push(request);
    const call = {type: 'function_call', id: 'fc_1', call_id: 'c1', name: 'apply_patch', arguments: JSON.stringify({input: '*** Add File: a.js\n+1'})};
    return new Response(`data: ${JSON.stringify({type: 'response.output_item.done', item: call})}\n\n`, {headers: {'content-type': 'text/event-stream'}});
  }});
  t.after(() => gateway.close());
  assert.match(gateway.url, /^http:\/\/127\.0\.0\.1:\d+\/v1$/u);
  const body = JSON.stringify({model: 'm', stream: true, tools: [{type: 'custom', name: 'apply_patch'}], input: []});
  assert.equal((await fetch(gateway.url + '/responses', {method: 'POST', body, headers: {authorization: 'Bearer wrong'}})).status, 401);
  assert.equal((await fetch(gateway.url + '/admin', {headers: {authorization: 'Bearer ' + gateway.token}})).status, 404);
  const response = await fetch(gateway.url + '/responses', {method: 'POST', body, headers: {authorization: 'Bearer ' + gateway.token, accept: 'text/event-stream'}});
  assert.equal(response.status, 200);
  const event = JSON.parse((await response.text()).split('\n').find(line => line.startsWith('data:')).slice(5));
  assert.equal(event.item.type, 'custom_tool_call');
  assert.equal(event.item.input, '*** Begin Patch\n*** Add File: a.js\n+1\n*** End Patch\n');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].route, '/responses');
  // The request reaches the server without Codex's token; the key is the forwarder's business.
  assert.equal(sent[0].headers.authorization, undefined);
  assert.equal(JSON.parse(sent[0].body).tools[0].type, 'function');
});

// xhigh, max and ultra go to the server as asked; a server that refuses such a level gets the request again at high,
// and every later request of the run goes at high. Other refusals come back as they are.
// A strict internal model server: Codex's own bookkeeping (client_metadata) is never sent, and an optional field the
// server names in a refusal goes again without it for the rest of the run.
test('the gateway leaves out client_metadata and retries without an optional field the server refuses', async t => {
  const {windowsSandboxSettings} = await import('../codex-engine.mjs');
  const sent = [];
  const gateway = await startCodexGateway({forward: async request => {
    const body = JSON.parse(request.body);
    sent.push(Object.keys(body).sort().join(','));
    if ('include' in body) return Response.json({error: {message: "1 validation error: 'include' is not supported"}}, {status: 400});
    return Response.json({output: []});
  }});
  t.after(() => gateway.close());
  const ask = () => fetch(gateway.url + '/responses', {method: 'POST', headers: {authorization: 'Bearer ' + gateway.token},
    body: JSON.stringify({model: 'm', input: [], include: ['reasoning.encrypted_content'], prompt_cache_key: 'k', client_metadata: {installation_id: 'x'}})});
  assert.equal((await ask()).status, 200);
  assert.equal((await ask()).status, 200);
  assert.deepEqual(sent, ['include,input,model,prompt_cache_key', 'input,model,prompt_cache_key', 'input,model,prompt_cache_key']);
  // Windows: the [windows] table of the user's own Codex config goes into the app's (nothing elsewhere).
  const home = await folder(t, 'snc-codex-winhome-');
  await mkdir(path.join(home, '.codex'));
  await writeFile(path.join(home, '.codex', 'config.toml'), 'model = "gpt"\n\n[windows]\nsandbox = "elevated"\n\n[tui]\ntheme = "x"\n');
  assert.equal(await windowsSandboxSettings({platform: 'win32', home, env: {}}), '[windows]\nsandbox = "elevated"\n');
  assert.equal(await windowsSandboxSettings({platform: 'linux', home, env: {}}), '');
});

// The model server briefly down (503, 502, no connection): the gateway waits and asks again, so the conversation
// does not break; past the total it answers. A 429 is not asked again: it goes back to Codex at once (the work stops
// and the user goes on with 다시 이어서 하기).
test('the gateway waits out brief outages of the model server, and hands a 429 back at once', async t => {
  let calls = 0;
  const waited = [];
  const gateway = await startCodexGateway({waits: {first: 10, longest: 50, total: 2000}, onWait: info => waited.push(info), forward: async () => {
    calls++;
    if (calls === 1) return Response.json({error: {message: 'unavailable'}}, {status: 503, headers: {'retry-after': '0'}});
    if (calls === 2) return Response.json({error: {message: 'bad gateway'}}, {status: 502});
    if (calls === 3) throw new TypeError('fetch failed');
    return Response.json({output: []});
  }});
  t.after(() => gateway.close());
  const ask = () => fetch(gateway.url + '/responses', {method: 'POST', headers: {authorization: 'Bearer ' + gateway.token}, body: JSON.stringify({model: 'm', input: []})});
  assert.equal((await ask()).status, 200);
  assert.equal(calls, 4);
  assert.deepEqual(waited.map(item => item.status), [503, 502, 'connection']);
  // Still down after the total wait: the refusal goes to Codex as it is.
  const down = await startCodexGateway({waits: {first: 20, longest: 20, total: 100}, forward: async () => Response.json({error: {message: 'down'}}, {status: 503})});
  t.after(() => down.close());
  const refused = await fetch(down.url + '/responses', {method: 'POST', headers: {authorization: 'Bearer ' + down.token}, body: JSON.stringify({model: 'm', input: []})});
  assert.equal(refused.status, 503);
  // A 429: one request, no wait.
  let tries = 0;
  const limited = await startCodexGateway({waits: {first: 10, longest: 50, total: 2000}, onWait: info => waited.push(info), forward: async () => {
    tries++;
    return Response.json({error: {message: 'busy'}}, {status: 429, headers: {'retry-after': '0'}});
  }});
  t.after(() => limited.close());
  assert.equal((await fetch(limited.url + '/responses', {method: 'POST', headers: {authorization: 'Bearer ' + limited.token}, body: '{"model":"m","input":[]}'})).status, 429);
  assert.equal(tries, 1);
  assert.equal(waited.length, 3);
});

test('a reasoning level above high that the server refuses is sent again at high', async t => {
  const efforts = [];
  const gateway = await startCodexGateway({forward: async request => {
    const effort = JSON.parse(request.body).reasoning?.effort;
    efforts.push(effort);
    if (!['low', 'medium', 'high'].includes(effort)) return Response.json({error: {message: `reasoning.effort '${effort}' is not supported`}}, {status: 400});
    return Response.json({output: []});
  }});
  t.after(() => gateway.close());
  const ask = effort => fetch(gateway.url + '/responses', {method: 'POST', headers: {authorization: 'Bearer ' + gateway.token},
    body: JSON.stringify({model: 'm', input: [], reasoning: {effort}})});
  assert.equal((await ask('high')).status, 200);
  assert.equal((await ask('ultra')).status, 200);
  assert.equal((await ask('max')).status, 200);
  assert.deepEqual(efforts, ['high', 'ultra', 'high', 'high']);
  const other = await startCodexGateway({forward: async () => Response.json({error: {message: 'context too long'}}, {status: 400})});
  t.after(() => other.close());
  const refused = await fetch(other.url + '/responses', {method: 'POST', headers: {authorization: 'Bearer ' + other.token},
    body: JSON.stringify({model: 'm', input: [], reasoning: {effort: 'xhigh'}})});
  assert.equal(refused.status, 400);
  assert.match(await refused.text(), /context too long/u);
});

test('Codex config, binary search and how its commands are shown', () => {
  const config = codexConfig({model: 'qwen "3.6"', effort: 'low', catalog: '/x/catalog.json', developer: 'Korean\nrules'});
  assert.match(config, /^model = "qwen \\"3\.6\\""$/mu);
  assert.match(config, /^model_reasoning_effort = "low"$/mu);
  assert.match(config, /^developer_instructions = "Korean\\nrules"$/mu);
  assert.match(config, /^approval_policy = "never"$/mu);
  assert.match(config, /^sandbox_mode = "workspace-write"$/mu);
  assert.match(config, /^env_key = "SNC_CODEX_TOKEN"$/mu);
  assert.match(config, /^\[agents\]\nenabled = false$/mu);
  // Top-level keys come before the first table.
  assert.ok(config.indexOf('developer_instructions') < config.indexOf('['));
  assert.equal(codexCandidates({env: {SNC_CODEX_BIN: '/opt/codex', PATH: '/usr/bin'}, platform: 'linux', arch: 'x64'})[0], '/opt/codex');
  assert.ok(codexCandidates({env: {PATH: 'C:\\bin', LOCALAPPDATA: 'C:\\L'}, platform: 'win32', arch: 'x64'}).some(item => item.endsWith('codex.exe')));
  assert.equal(shownCommand("/bin/bash -lc 'cat src/a.js'"), 'cat src/a.js');
  assert.equal(shownCommand("/bin/bash -lc 'echo '\\''hi'\\'''"), "echo 'hi'");
  assert.equal(shownCommand('/bin/bash -lc "sed -i \\"s/a/b/\\" x"'), 'sed -i "s/a/b/" x');
  assert.equal(shownCommand('npm test'), 'npm test');
  assert.deepEqual(exploration('cat -n src/a.js'), {action: 'read', target: 'src/a.js'});
  assert.deepEqual(exploration("sed -n '1,40p' src/a.js"), {action: 'read', target: 'src/a.js'});
  assert.deepEqual(exploration('rg -n "formatWon" src'), {action: 'search', target: 'formatWon src'});
  assert.deepEqual(exploration('ls src'), {action: 'list', target: 'src'});
  // Codex quotes a quote inside single quotes as '"'"'; rg --files lists, and option values are not targets.
  assert.equal(shownCommand(`/bin/bash -lc 'rg --files -g '"'"'!.git'"'"''`), "rg --files -g '!.git'");
  assert.deepEqual(exploration("rg --files --hidden -g '!.git'"), {action: 'list', target: '.'});
  assert.deepEqual(exploration('rg -n "formatWon" -g "*.js" src'), {action: 'search', target: 'formatWon src'});
  assert.deepEqual(exploration("find . -path './.git' -prune -o -type f -print"), {action: 'list', target: '.'});
  assert.equal(exploration('cat a.js > b.js'), null);
  assert.equal(exploration('npm test'), null);
});

// A stand-in for Codex CLI: the first turn of a thread makes an edit that still fails the project's test, the next
// turn (resume) fixes it.
const fakeCodex = `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
if (args[0] === 'login') {
  // Signed in only when the test says so (FAKE_CODEX_SIGNED_IN=1).
  if (process.env.FAKE_CODEX_SIGNED_IN === '1') { console.log('Logged in using ChatGPT'); process.exit(0); }
  console.log('Not logged in'); process.exit(1);
}
const root = args[args.indexOf('-C') + 1];
const resume = args.includes('resume');
let prompt = '';
process.stdin.on('data', chunk => { prompt += chunk; });
process.stdin.on('end', () => {
  fs.appendFileSync(path.join(process.env.CODEX_HOME, 'turns.log'), JSON.stringify({resume, prompt, token: Boolean(process.env.SNC_CODEX_TOKEN), args}) + '\\n');
  const say = event => process.stdout.write(JSON.stringify(event) + '\\n');
  say({type: 'thread.started', thread_id: 'thread-1'});
  say({type: 'turn.started'});
  say({type: 'item.completed', item: {id: 'r0', type: 'reasoning', text: '**Checking the discount** 계산식을 먼저 봐야 한다.'}});
  say({type: 'item.completed', item: {id: 'm0', type: 'agent_message', text: resume ? '테스트가 실패해 다시 고칩니다.' : '할인 계산을 확인합니다.'}});
  say({type: 'item.started', item: {id: 'c0', type: 'command_execution', command: "/bin/bash -lc 'cat src/cart.js'", aggregated_output: '', exit_code: null, status: 'in_progress'}});
  say({type: 'item.completed', item: {id: 'c0', type: 'command_execution', command: "/bin/bash -lc 'cat src/cart.js'", aggregated_output: fs.readFileSync(path.join(root, 'src/cart.js'), 'utf8'), exit_code: 0, status: 'completed'}});
  say({type: 'item.completed', item: {id: 't0', type: 'todo_list', items: [{text: '할인 계산 고치기', completed: resume}]}});
  if (!resume) {
    fs.writeFileSync(path.join(root, 'src/cart.js'), 'export const total = (sum, percent) => sum - percent;\\n');
    say({type: 'item.completed', item: {id: 'f0', type: 'file_change', changes: [{path: path.join(root, 'src/cart.js'), kind: 'update'}], status: 'completed'}});
  } else {
    // A shell edit (no file_change event) and a new file.
    fs.writeFileSync(path.join(root, 'src/cart.js'), 'export const total = (sum, percent) => sum * (100 - percent) / 100;\\n');
    fs.writeFileSync(path.join(root, 'src/notes.md'), '# 메모\\n');
    say({type: 'item.started', item: {id: 'c1', type: 'command_execution', command: "/bin/bash -lc 'node fix.js'", aggregated_output: '', exit_code: null, status: 'in_progress'}});
    say({type: 'item.completed', item: {id: 'c1', type: 'command_execution', command: "/bin/bash -lc 'node fix.js'", aggregated_output: '', exit_code: 0, status: 'completed'}});
  }
  say({type: 'item.completed', item: {id: 'm1', type: 'agent_message', text: '**할인 계산을 고쳤습니다.**\\n- \`src/cart.js\`'}});
  say({type: 'turn.completed', usage: {input_tokens: 100, output_tokens: 20}});
});
`;

test('the Codex engine is Codex\'s own conversation: the user\'s words unchanged, its output as it gave it, one thread per session', async t => {
  const root = await folder(t, 'snc-codex-work-');
  const store = await folder(t, 'snc-codex-store-');
  await mkdir(path.join(root, 'src'));
  await mkdir(path.join(root, 'test'));
  const original = 'export const total = (sum, percent) => sum - sum * percent;\n';
  await writeFile(path.join(root, 'src/cart.js'), original);
  await writeFile(path.join(root, 'package.json'), JSON.stringify({type: 'module', scripts: {test: 'node --test'}}));
  await writeFile(path.join(root, 'test/cart.test.js'), "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport {total} from '../src/cart.js';\ntest('10%', () => assert.equal(total(1000, 10), 900));\n");
  const bin = path.join(store, 'codex');
  await writeFile(bin, fakeCodex);
  await chmod(bin, 0o755);
  const previous = process.env.SNC_CODEX_BIN;
  process.env.SNC_CODEX_BIN = bin;
  t.after(() => { if (previous === undefined) delete process.env.SNC_CODEX_BIN; else process.env.SNC_CODEX_BIN = previous; });
  const model = {
    workEngine: {engine: 'codex', wire_api: 'responses', model: 'qwen3.6'},
    forward: async () => new Response('{}'),
    agent: async () => { throw new Error('the app must not ask its own model around Codex'); },
    review: async () => { throw new Error('the app must not review Codex\'s answer'); },
  };
  const agent = createWorkAgent({directory: store, folderOf: async () => root, retryDelay: 10});
  const finished = async id => {
    for (const deadline = Date.now() + 60000; Date.now() < deadline; await delay(50)) if (agent.status({id}).status !== 'RUNNING') break;
    return agent.status({id});
  };
  const first = agent.start({sessionId: 's1', goal: '할인 계산을 고쳐줘', connection: async () => model});
  const one = await finished(first.id);
  assert.equal(one.status, 'COMPLETED', one.error);
  assert.equal(one.engine, 'codex');
  // Codex's final message is the answer, unchanged; no check of the app sent it back.
  assert.equal(one.summary, '**할인 계산을 고쳤습니다.**\n- `src/cart.js`');
  assert.equal(await readFile(path.join(root, 'src/cart.js'), 'utf8'), 'export const total = (sum, percent) => sum - percent;\n');
  // What Codex said and thought is kept whole.
  assert.ok(one.steps.some(step => step.action === 'reasoning' && step.output === '**Checking the discount** 계산식을 먼저 봐야 한다.'));
  assert.equal(one.steps.find(step => step.label === '읽기 · src/cart.js').thought, '할인 계산을 확인합니다.');
  assert.ok(!one.steps.some(step => /Codex 엔진으로 진행|최종 확인|성공 기준/u.test(step.label ?? '')), one.steps.map(step => step.label).join('\n'));
  assert.deepEqual(one.usage, {input: 100, output: 20});
  // The next instruction in the session continues the same Codex thread with the user's words as they are.
  const second = agent.start({sessionId: 's1', goal: '테스트도 통과하게 해줘', connection: async () => model});
  const two = await finished(second.id);
  assert.equal(two.status, 'COMPLETED', two.error);
  assert.equal(await readFile(path.join(root, 'src/cart.js'), 'utf8'), 'export const total = (sum, percent) => sum * (100 - percent) / 100;\n');
  const turns = (await readFile(path.join(store, 'codex-home', 'turns.log'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(turns.map(turn => turn.prompt), ['할인 계산을 고쳐줘', '테스트도 통과하게 해줘']);
  assert.deepEqual(turns.map(turn => turn.resume), [false, true]);
  assert.ok(turns[1].args.includes('thread-1'));
  // The answer says whether Codex went on with the session's conversation.
  assert.deepEqual([one.codexContinued, two.codexContinued], [false, true]);
  assert.ok(turns.every(turn => turn.token));
  // Developer instructions say only what Codex cannot know (the app's tools); how to work and answer stay Codex's.
  const developer = turns[0].args.find(arg => arg.startsWith('developer_instructions='));
  assert.match(developer, /SNC tools/u);
  assert.doesNotMatch(developer, /Reuse before you write|Final answer/u);
  // Files Codex changed show with their diff and each run can be undone.
  const labels = two.steps.map(step => step.label);
  assert.ok(labels.includes('작성 · src/notes.md'), labels.join('\n'));
  assert.match(two.steps.find(step => step.label === '수정 · src/cart.js').output, /수정 완료 \(-1줄 \+1줄\)/u);
  assert.deepEqual(two.todo, [{title: '할인 계산 고치기', done: true}]);
  const undone = await agent.revert({id: second.id});
  assert.deepEqual(undone.restored.sort(), ['src/cart.js', 'src/notes.md']);
  assert.equal(await readFile(path.join(root, 'src/cart.js'), 'utf8'), 'export const total = (sum, percent) => sum - percent;\n');
  await assert.rejects(readFile(path.join(root, 'src/notes.md')));
  assert.notEqual(original, await readFile(path.join(root, 'src/cart.js'), 'utf8'));
});

test('even signed in to Codex on this PC, Codex runs only on the app\'s AI API (the internal model), at the reasoning level asked for', async t => {
  const root = await folder(t, 'snc-codex-own-');
  const store = await folder(t, 'snc-codex-own-store-');
  const userHome = await folder(t, 'snc-codex-user-home-');
  await mkdir(path.join(root, 'src'));
  await writeFile(path.join(root, 'src/cart.js'), 'export const total = (sum, percent) => sum - sum * percent;\n');
  const bin = path.join(store, 'codex');
  await writeFile(bin, fakeCodex);
  await chmod(bin, 0o755);
  const saved = {bin: process.env.SNC_CODEX_BIN, home: process.env.CODEX_HOME, signed: process.env.FAKE_CODEX_SIGNED_IN};
  Object.assign(process.env, {SNC_CODEX_BIN: bin, CODEX_HOME: userHome, FAKE_CODEX_SIGNED_IN: '1'});
  t.after(() => {
    for (const [key, name] of [['bin', 'SNC_CODEX_BIN'], ['home', 'CODEX_HOME'], ['signed', 'FAKE_CODEX_SIGNED_IN']])
      if (saved[key] === undefined) delete process.env[name]; else process.env[name] = saved[key];
  });
  const model = {workEngine: {engine: 'codex', wire_api: 'responses', model: 'qwen3.6'}, forward: async () => new Response('{}'),
    agent: async () => { throw new Error('not used'); }, review: async () => { throw new Error('not used'); }};
  const agent = createWorkAgent({directory: store, folderOf: async () => root, retryDelay: 10});
  assert.throws(() => agent.start({sessionId: 's0', goal: '할인', effort: 'extreme', connection: async () => model}), /추론 수준/u);
  const {id} = agent.start({sessionId: 's1', goal: '할인 계산을 고쳐줘', effort: 'low', connection: async () => model});
  for (const deadline = Date.now() + 60000; Date.now() < deadline && agent.status({id}).status === 'RUNNING'; await delay(50));
  const state = agent.status({id});
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(state.codexMode, 'api');
  assert.equal(state.effort, 'low');
  // The user's own Codex home (its account, its model, its settings) is never used: Codex ran in the app's home on the
  // internal model through the gateway, with the user's words unchanged and the level chosen for this request.
  await assert.rejects(readFile(path.join(userHome, 'turns.log')));
  const [turn] = (await readFile(path.join(store, 'codex-home', 'turns.log'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(turn.prompt, '할인 계산을 고쳐줘');
  assert.equal(turn.token, true);
  assert.deepEqual(turn.args.slice(turn.args.indexOf('-s'), turn.args.indexOf('-s') + 2), ['-s', 'workspace-write']);
  assert.ok(turn.args.some(arg => /^model_providers\.snc\.base_url="http:\/\/127\.0\.0\.1:\d+\/v1"$/u.test(arg)), turn.args.join(' '));
  assert.ok(turn.args.includes('model_reasoning_effort="low"'), turn.args.join(' '));
  assert.ok(turn.args.some(arg => /^developer_instructions=".*search_knowledge/u.test(arg)), turn.args.join(' '));
  assert.match(await readFile(path.join(store, 'codex-home', 'config.toml'), 'utf8'), /^model = "qwen3\.6"$/mu);
  // Without a level chosen none is passed: the AI API connection's setting (config.toml) applies.
  const second = agent.start({sessionId: 's1', goal: '다시', connection: async () => model});
  for (const deadline = Date.now() + 60000; Date.now() < deadline && agent.status({id: second.id}).status === 'RUNNING'; await delay(50));
  const turns = (await readFile(path.join(store, 'codex-home', 'turns.log'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.ok(!turns[1].args.some(arg => /model_reasoning_effort/u.test(arg)), turns[1].args.join(' '));
});

test('when Codex cannot run here the task fails, saying why (there is no other engine)', async t => {
  const root = await folder(t);
  const store = await folder(t);
  const previous = process.env.SNC_CODEX_BIN;
  process.env.SNC_CODEX_BIN = path.join(store, 'missing-codex');
  t.after(() => { if (previous === undefined) delete process.env.SNC_CODEX_BIN; else process.env.SNC_CODEX_BIN = previous; });
  // An AI API connection that has no Responses API.
  const model = {workEngine: {engine: 'codex', wire_api: 'chat', model: 'm'}, forward: async () => new Response('{}')};
  const agent = createWorkAgent({directory: store, folderOf: async () => root});
  const {id} = agent.start({sessionId: 's2', goal: '이 폴더에 뭐가 있어?', connection: async () => model});
  let state;
  for (const deadline = Date.now() + 30000; Date.now() < deadline; await delay(25)) if ((state = agent.status({id})).status !== 'RUNNING') break;
  assert.equal(state.status, 'FAILED');
  assert.match(state.error, /Codex 실행 파일을 찾지 못했습니다|Responses API로만 동작합니다/u);
});

test('background work gets a few threads and low priority', async () => {
  const {backgroundPythonEnv, backgroundThreads, gentle} = await import('../background.mjs');
  assert.equal(backgroundThreads(20), 4);
  assert.equal(backgroundThreads(4), 2);
  assert.equal(backgroundThreads(8), 2);
  assert.equal(backgroundThreads(12), 3);
  assert.deepEqual(backgroundPythonEnv(3).PYTHON_CPU_COUNT, '3');
  const {spawn} = await import('node:child_process');
  const child = gentle(spawn(process.execPath, ['-e', 'setTimeout(() => {}, 2000)']));
  const os = await import('node:os');
  if (process.platform !== 'win32') assert.equal(os.getPriority(child.pid), 10);
  child.kill();
});

test('MCP tools reach a server without namespaces as plain functions, and their calls go back to the MCP server', async () => {
  const {mcpResponder} = await import('../codex-engine.mjs');
  const {body, flat} = toServerRequest({tools: [{type: 'namespace', name: 'mcp__snc', description: 'snc tools', tools: [{type: 'function', name: 'run_command', parameters: {type: 'object'}}]}],
    input: [{type: 'function_call', namespace: 'mcp__snc', name: 'run_command', call_id: 'c1', arguments: '{}'}]});
  assert.deepEqual(body.tools.map(tool => [tool.type, tool.name]), [['function', 'mcp__snc__run_command']]);
  assert.deepEqual(body.input[0], {type: 'function_call', name: 'mcp__snc__run_command', call_id: 'c1', arguments: '{}'});
  const back = fromServerEvent({type: 'response.output_item.done', item: {type: 'function_call', name: 'mcp__snc__run_command', call_id: 'c2', arguments: '{"command":"ls"}'}},
    {custom: new Set(), flat, ids: new Set()});
  assert.deepEqual([back.item.namespace, back.item.name, back.item.arguments], ['mcp__snc', 'run_command', '{"command":"ls"}']);

  const mcp = mcpResponder({tools: [{name: 'echo', description: 'Echo.', inputSchema: {type: 'object'}}],
    call: async (name, args) => { if (args.fail) throw new Error('안 됨'); return 'echo ' + args.text; }});
  assert.equal((await mcp({jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-06-18'}})).result.protocolVersion, '2025-06-18');
  assert.equal(await mcp({jsonrpc: '2.0', method: 'notifications/initialized'}), null);
  assert.deepEqual((await mcp({jsonrpc: '2.0', id: 2, method: 'tools/list'})).result.tools.map(tool => tool.name), ['echo']);
  assert.deepEqual((await mcp({jsonrpc: '2.0', id: 3, method: 'tools/call', params: {name: 'echo', arguments: {text: 'hi'}}})).result, {content: [{type: 'text', text: 'echo hi'}]});
  const failed = (await mcp({jsonrpc: '2.0', id: 4, method: 'tools/call', params: {name: 'echo', arguments: {fail: true}}})).result;
  assert.equal(failed.isError, true);
  assert.equal((await mcp({jsonrpc: '2.0', id: 5, method: 'tools/call', params: {name: 'nope'}})).error.code, -32602);
  assert.deepEqual((await mcp({jsonrpc: '2.0', id: 6, method: 'resources/list'})).result, {resources: []});
});

// A stand-in for Codex that uses the app's tools over MCP, as Codex does with mcp_servers.snc.
const toolCodex = `#!/usr/bin/env node
const args = process.argv.slice(2);
const url = JSON.parse(args.find(arg => arg.startsWith('mcp_servers.snc.url=')).slice('mcp_servers.snc.url='.length));
const say = event => process.stdout.write(JSON.stringify(event) + '\\n');
let id = 0;
const rpc = (method, params) => fetch(url, {method: 'POST', headers: {'content-type': 'application/json', authorization: 'Bearer ' + process.env.SNC_CODEX_TOKEN},
  body: JSON.stringify({jsonrpc: '2.0', id: ++id, method, params})}).then(response => response.json());
process.stdin.resume();
process.stdin.on('end', async () => {
  say({type: 'thread.started', thread_id: 'thread-2'});
  say({type: 'turn.started'});
  await rpc('initialize', {protocolVersion: '2025-06-18'});
  const names = (await rpc('tools/list')).result.tools.map(tool => tool.name);
  say({type: 'item.completed', item: {id: 'm0', type: 'agent_message', text: '연결 목록을 봅니다.'}});
  say({type: 'item.started', item: {id: 'x0', type: 'mcp_tool_call', server: 'snc', tool: 'list_connections', status: 'in_progress'}});
  const list = (await rpc('tools/call', {name: 'list_connections', arguments: {}})).result.content[0].text;
  say({type: 'item.completed', item: {id: 'x0', type: 'mcp_tool_call', server: 'snc', tool: 'list_connections', status: 'completed'}});
  const deploy = (await rpc('tools/call', {name: 'call_connection', arguments: {name: 'deploy', request: '스테이징에 배포'}})).result.content[0].text;
  const command = (await rpc('tools/call', {name: 'run_command', arguments: {command: 'node -e "console.log(41 + 1)"'}})).result.content[0].text;
  const found = (await rpc('tools/call', {name: 'search_knowledge', arguments: {query: '배포 절차'}})).result.content[0].text;
  const read = (await rpc('tools/call', {name: 'read_knowledge', arguments: {kind: 'skill', id: 'deploy-guide'}})).result.content[0].text;
  say({type: 'item.completed', item: {id: 'e0', type: 'error', message: 'Reconnecting... 1/5\\nstream disconnected'}});
  say({type: 'item.completed', item: {id: 'm1', type: 'agent_message', text: JSON.stringify({names, list, deploy, command, found, read})}});
  say({type: 'turn.completed', usage: {input_tokens: 1, output_tokens: 1}});
});
`;

test("with the Codex engine the app's tools (commands outside the sandbox, connections) work as for the work agent, approvals included", async t => {
  const root = await folder(t, 'snc-codex-tools-');
  const store = await folder(t, 'snc-codex-tools-store-');
  await writeFile(path.join(root, 'README.md'), '# 도구\n');
  const bin = path.join(store, 'codex');
  await writeFile(bin, toolCodex);
  await chmod(bin, 0o755);
  const previous = process.env.SNC_CODEX_BIN;
  process.env.SNC_CODEX_BIN = bin;
  t.after(() => { if (previous === undefined) delete process.env.SNC_CODEX_BIN; else process.env.SNC_CODEX_BIN = previous; });
  const called = [];
  const integrations = {
    list: async () => [{name: 'deploy', protocol: 'http', method: 'POST', mode: 'manual', url: 'https://ci.example/deploy', params: ['env'], writes: true}],
    writes: async name => name === 'deploy',
    call: async request => { called.push(request); return {name: 'deploy', ok: true, status: 200, text: '배포 시작'}; },
  };
  const model = {workEngine: {engine: 'codex', wire_api: 'responses', model: 'm'}, forward: async () => new Response('{}'),
    agent: async () => ({content: '{"met":true}'}), review: async () => ({content: '{"met":true}'})};
  const searched = [];
  const knowledge = {
    search: async query => { searched.push(query); return {results: [{title: '배포 가이드', kind: 'skill', id: 'deploy-guide', abstract: '스테이징 먼저 배포', related: []}]}; },
    read: async (kind, id) => kind === 'skill' && id === 'deploy-guide' ? {title: '배포 가이드', content: '1. 스테이징\n2. 운영'} : null,
  };
  const agent = createWorkAgent({directory: store, folderOf: async () => root, knowledge});
  const {id} = agent.start({sessionId: 's3', goal: '배포하고 확인해줘', connection: async () => model, integrations, route: {type: 'project', id: 'p1', name: '결제 시스템'}});
  let state, approved = false;
  for (const deadline = Date.now() + 60000; Date.now() < deadline; await delay(30)) {
    state = agent.status({id});
    if (state.pending && !approved) {
      assert.equal(state.pending.kind, 'connection');
      assert.match(state.pending.command, /^deploy: 스테이징에 배포/u);
      agent.approve({id, decision: 'once'});
      approved = true;
    }
    if (state.status !== 'RUNNING') break;
  }
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.ok(approved);
  const report = JSON.parse(state.summary);
  assert.deepEqual(report.names, ['run_command', 'background_output', 'serve_folder', 'e2e_test', 'browser_open', 'browser_read', 'browser_act', 'browser_swarm', 'save_pdf', 'search_knowledge', 'read_knowledge', 'save_lesson', 'list_connections', 'call_connection']);
  assert.match(report.found, /^1\. 배포 가이드 \(kind: skill, id: deploy-guide\)\n   스테이징 먼저 배포/u);
  assert.equal(report.read, '# 배포 가이드\n\n1. 스테이징\n2. 운영');
  assert.deepEqual(searched, ['배포 절차']);
  // Codex's own messages are shown as it sent them, with no label of the app's.
  const notice = state.steps.find(step => step.action === 'note' && /Reconnecting/u.test(step.label));
  assert.deepEqual([notice.label, notice.output], ['Reconnecting... 1/5', 'stream disconnected']);
  assert.ok(!state.steps.some(step => /Codex 알림/u.test(step.label ?? '')));
  // The run is listed for 내 업무 기록 with its request, answer and the 업무·직원·프로젝트 it was for.
  const [record] = (await agent.records()).filter(item => item.id === id);
  assert.deepEqual({goal: record.goal, status: record.status, engine: record.engine, route: record.route},
    {goal: '배포하고 확인해줘', status: 'COMPLETED', engine: 'codex', route: {type: 'project', id: 'p1', name: '결제 시스템'}});
  assert.match(report.list, /deploy: HTTP POST .*승인 필요/u);
  assert.match(report.deploy, /^성공 · HTTP 200 · deploy\n배포 시작/u);
  assert.match(report.command, /^종료 코드 0 · [\d.]+초\n42/u);
  assert.deepEqual(called, [{name: 'deploy', request: '스테이징에 배포', args: undefined, operation: undefined}]);
  // Each tool call is one step, as the work agent shows it (Codex's own record of the call is not shown twice).
  assert.deepEqual(state.steps.filter(step => ['connections', 'connection', 'run'].includes(step.action)).map(step => step.label),
    ['연결 목록', '외부 연결 · deploy · 스테이징에 배포', '명령 실행 · node -e "console.log(41 + 1)"']);
  assert.equal(state.steps.find(step => step.action === 'connections').thought, '연결 목록을 봅니다.');
});

test('a Codex turn stops before the budget ends, leaving time to wrap up', async () => {
  const {turnTimeout} = await import('../work-agent.mjs');
  // 30 minutes: 15% (4.5 min) kept back; 60 minutes: at most 5.
  assert.equal(turnTimeout({total: 30 * 60000, used: 0, budget: 30, wrapped: false}), 25.5 * 60000);
  assert.equal(turnTimeout({total: 60 * 60000, used: 10 * 60000, budget: 60, wrapped: false}), 45 * 60000);
  // The wrap-up turn gets what is left and a minute more; without a budget, the whole level limit.
  assert.equal(turnTimeout({total: 30 * 60000, used: 26 * 60000, budget: 30, wrapped: true}), 5 * 60000);
  assert.equal(turnTimeout({total: 20 * 60000, used: 0}), 20 * 60000);
  assert.equal(turnTimeout({total: 20 * 60000, used: 30 * 60000}), 30000);
});

// No work time limit: without a budget the user gave (/시간 …), a Codex turn gets no timer (it runs until Codex ends it
// or 중지); with one, the turn is timed to it.
test('without a time budget a Codex turn has no time limit; with one it is timed to the budget', async t => {
  const root = await folder(t, 'snc-codex-nolimit-');
  const store = await folder(t, 'snc-codex-nolimit-store-');
  await mkdir(path.join(root, 'src'));
  await writeFile(path.join(root, 'src/cart.js'), 'export const total = (sum, percent) => sum - sum * percent;\n');
  const bin = path.join(store, 'codex');
  await writeFile(bin, fakeCodex);
  await chmod(bin, 0o755);
  const previous = process.env.SNC_CODEX_BIN;
  process.env.SNC_CODEX_BIN = bin;
  const original = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = (callback, ms, ...rest) => { if (ms >= 25_000) delays.push(ms); return original(callback, ms, ...rest); };
  t.after(() => { globalThis.setTimeout = original; if (previous === undefined) delete process.env.SNC_CODEX_BIN; else process.env.SNC_CODEX_BIN = previous; });
  const model = {workEngine: {engine: 'codex', wire_api: 'responses', model: 'qwen3.6'}, forward: async () => new Response('{}')};
  const agent = createWorkAgent({directory: store, folderOf: async () => root, retryDelay: 10});
  const run = async input => {
    const {id} = agent.start({connection: async () => model, ...input});
    for (const deadline = Date.now() + 60000; Date.now() < deadline && agent.status({id}).status === 'RUNNING'; await delay(50));
    return agent.status({id});
  };
  delays.length = 0;
  assert.equal((await run({sessionId: 'n1', goal: '할인 계산을 고쳐줘', level: 1})).status, 'COMPLETED');
  assert.deepEqual(delays, [], 'no turn timer without a budget (level 1 used to stop at 4 minutes)');
  delays.length = 0;
  assert.equal((await run({sessionId: 'n2', goal: '할인 계산을 고쳐줘', minutes: 10})).status, 'COMPLETED');
  assert.ok(delays.some(ms => ms > 8 * 60000 && ms <= 10 * 60000), delays.join(','));
});

// 성능개선 요구사항 T11: Korean tool arguments split mid-character, a completed call sent again and another call cut off
// midway — incomplete requests run nothing, a write runs once and no call gets another call's result.
test('split Korean arguments arrive whole, a resent call runs once and a cut-off call runs nothing', async t => {
  const http = await import('node:http');
  const {mcpResponder} = await import('../codex-engine.mjs');
  const runs = [];
  const mcp = mcpResponder({tools: [{name: 'write_note', description: 'Write.', inputSchema: {type: 'object'}}],
    call: async (name, args) => { runs.push(args.text); await delay(args.wait ?? 0); return '썼습니다: ' + args.text; }});
  const gateway = await startCodexGateway({forward: async () => new Response('{}'), mcp});
  t.after(() => gateway.close());
  const url = new URL(gateway.url.replace(/\/v1$/u, '/mcp'));
  // Sends the body as the given byte pieces; `cut` ends the connection before the last piece.
  const send = (pieces, {cut = false} = {}) => new Promise(resolve => {
    const request = http.request(url, {method: 'POST', headers: {'content-type': 'application/json', authorization: 'Bearer ' + gateway.token}}, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({status: response.statusCode, text}));
    });
    request.on('error', () => resolve({status: 0, text: ''}));
    (async () => {
      for (const [index, piece] of pieces.entries()) {
        if (cut && index === pieces.length - 1) { request.destroy(); return resolve({status: 0, text: ''}); }
        request.write(piece);
        await delay(20);
      }
      request.end();
    })();
  });
  const body = (id, text, wait) => Buffer.from(JSON.stringify({jsonrpc: '2.0', id, method: 'tools/call', params: {name: 'write_note', arguments: {text, wait}}}));
  const bytes = body(1, '한글 메모');
  const middle = bytes.indexOf(Buffer.from('글')) + 1;
  const first = await send([bytes.subarray(0, middle), bytes.subarray(middle)]);
  assert.equal(first.status, 200);
  assert.equal(JSON.parse(first.text).result.content[0].text, '썼습니다: 한글 메모');
  // The same completed call again: its result, not a second write.
  const again = await send([bytes]);
  assert.equal(JSON.parse(again.text).result.content[0].text, '썼습니다: 한글 메모');
  assert.deepEqual(runs, ['한글 메모']);
  // A request whose end never arrives, and one that ends mid-JSON: nothing runs.
  const partial = body(2, '끊긴 호출');
  await send([partial.subarray(0, 30), partial.subarray(30)], {cut: true});
  assert.equal((await send([partial.subarray(0, partial.length - 5)])).status, 400);
  // Two calls at once each get their own result.
  const [slow, fast] = await Promise.all([send([body(3, '느린 호출', 150)]), send([body(4, '빠른 호출', 0)])]);
  assert.equal(JSON.parse(slow.text).result.content[0].text, '썼습니다: 느린 호출');
  assert.equal(JSON.parse(fast.text).result.content[0].text, '썼습니다: 빠른 호출');
  await delay(50);
  assert.deepEqual(runs.sort(), ['느린 호출', '빠른 호출', '한글 메모'].sort());
});

test('a model stream split inside a Korean character reaches Codex whole', async t => {
  const call = {type: 'function_call', id: 'fc_9', call_id: 'c9', name: 'apply_patch', arguments: JSON.stringify({input: '*** Add File: 메모.md\n+한글 내용'})};
  const done = {type: 'response.completed', response: {id: 'r1', output: []}};
  const bytes = Buffer.from(`data: ${JSON.stringify({type: 'response.output_item.done', item: call})}\n\ndata: ${JSON.stringify(done)}\n\n`);
  const split = bytes.indexOf(Buffer.from('내')) + 1;
  const gateway = await startCodexGateway({forward: async () => new Response(new ReadableStream({
    async start(controller) { controller.enqueue(bytes.subarray(0, split)); await delay(20); controller.enqueue(bytes.subarray(split)); controller.close(); },
  }), {headers: {'content-type': 'text/event-stream'}})});
  t.after(() => gateway.close());
  const response = await fetch(gateway.url + '/responses', {method: 'POST', headers: {authorization: 'Bearer ' + gateway.token, accept: 'text/event-stream'},
    body: JSON.stringify({model: 'm', stream: true, tools: [{type: 'custom', name: 'apply_patch'}], input: []})});
  const events = (await response.text()).split('\n').filter(line => line.startsWith('data:')).map(line => JSON.parse(line.slice(5)));
  assert.equal(events[0].item.type, 'custom_tool_call');
  assert.equal(events[0].item.input, '*** Begin Patch\n*** Add File: 메모.md\n+한글 내용\n*** End Patch\n');
  assert.equal(events.at(-1).type, 'response.completed');
});

// GLM answers 200 and then refuses inside the stream (rate limit, too many at once) before any output: the gateway
// looks at the start of the stream, treats it as a 429 and asks again; a normal stream passes through byte for byte.
test('a refusal inside a 200 stream goes back at once as a 429; a normal stream passes through whole', async t => {
  const {refusedInStream} = await import('../codex-engine.mjs');
  const sse = text => new Response(text, {status: 200, headers: {'content-type': 'text/event-stream'}});
  const refused = await refusedInStream(sse('event: error\ndata: {"type":"error","error":{"code":"1302","message":"并发数过高"}}\n\n'));
  assert.equal(refused.busy, true);
  assert.match(refused.text, /1302/u);
  const normal = 'data: {"type":"response.created"}\n\ndata: {"type":"response.output_text.delta","delta":"안녕"}\n\ndata: {"type":"response.completed"}\n\n';
  const passed = await refusedInStream(sse(normal));
  assert.equal(passed.busy, false);
  assert.equal(await passed.response.text(), normal);
  // An error that is not about limits is not retried.
  assert.equal((await refusedInStream(sse('data: {"type":"error","error":{"message":"invalid input"}}\n\n'))).busy, false);

  // A refusal inside the stream goes back to Codex at once as a 429, not asked again.
  let calls = 0;
  const waited = [];
  const gateway = await startCodexGateway({waits: {first: 10, longest: 20, total: 2000}, onWait: info => waited.push(info), forward: async () => {
    calls++;
    return calls === 1 ? sse('data: {"type":"response.failed","response":{"error":{"code":"rate_limit_exceeded","message":"Too many requests"}}}\n\n')
      : sse(normal);
  }});
  t.after(() => gateway.close());
  const answer = await fetch(gateway.url + '/responses', {method: 'POST', headers: {authorization: 'Bearer ' + gateway.token}, body: JSON.stringify({model: 'm', input: []})});
  assert.equal(answer.status, 429);
  assert.match(await answer.text(), /Too many requests/u);
  assert.equal(calls, 1);
  assert.deepEqual(waited, []);
  // A used-up plan window (marked by the app's lane) goes back to Codex at once, not waited for minutes.
  let tries = 0;
  const usage = await startCodexGateway({waits: {first: 10, longest: 20, total: 2000}, forward: async () => {
    tries++;
    return Response.json({error: {code: '1308'}}, {status: 429, headers: {'x-snc-rate-limit': 'usage'}});
  }});
  t.after(() => usage.close());
  assert.equal((await fetch(usage.url + '/responses', {method: 'POST', headers: {authorization: 'Bearer ' + usage.token}, body: '{"model":"m","input":[]}'})).status, 429);
  assert.equal(tries, 1);
});

// Going back in a conversation: the turns begun before a time stay, and Codex's own app server forks the thread
// through the last of them (the thread itself is not cut).
test('a Codex thread goes back to a past point by a fork through the last turn before it', {skip: process.platform === 'win32'}, async t => {
  assert.equal(turnStarted({startedAt: 100, items: [{type: 'userMessage', startedAtMs: 100700}]}), 100700);
  assert.equal(turnStarted({startedAt: 100, items: []}), 101000);
  const turns = [{id: 'a', items: [{startedAtMs: 1000}]}, {id: 'b', items: [{startedAtMs: 2000}]}, {id: 'c', items: [{startedAtMs: 3000}]}];
  assert.deepEqual([turnsKept(turns, 500), turnsKept(turns, 2000), turnsKept(turns, 2001), turnsKept(turns, 9000)], [0, 1, 2, 3]);
  // A stand-in app server: two pages of turns, and a fork that says through which turn it was made.
  const folder = await mkdtemp(path.join(os.tmpdir(), 'snc-fork-'));
  t.after(() => rm(folder, {recursive: true, force: true}));
  const binary = path.join(folder, 'codex');
  await writeFile(binary, `#!/usr/bin/env node
const turns = [{id: 't1', items: [{startedAtMs: 1000}]}, {id: 't2', items: [{startedAtMs: 2000}]}, {id: 't3', items: [{startedAtMs: 3000}]}];
let buffer = '';
process.stdin.on('data', chunk => {
  buffer += chunk;
  for (let index; (index = buffer.indexOf('\\n')) >= 0;) {
    const message = JSON.parse(buffer.slice(0, index)); buffer = buffer.slice(index + 1);
    if (message.id === undefined) continue;
    const answer = result => process.stdout.write(JSON.stringify({id: message.id, result}) + '\\n');
    if (message.method === 'initialize') answer({});
    else if (message.method === 'thread/turns/list') answer(message.params.cursor ? {data: turns.slice(2), nextCursor: null} : {data: turns.slice(0, 2), nextCursor: {at: 2}});
    else if (message.method === 'thread/fork') message.params.lastTurnId === 'gone' ? process.stdout.write(JSON.stringify({id: message.id, error: {message: 'turn not found'}}) + '\\n')
      : answer({thread: {id: 'fork-of-' + message.params.threadId + '-through-' + message.params.lastTurnId}});
  }
});
`);
  await chmod(binary, 0o755);
  const go = before => forkCodexThread({binary, env: process.env, thread: 'T', before});
  assert.deepEqual(await go(2500), {thread: 'fork-of-T-through-t2', kept: 2, total: 3});
  // Nothing before it: a new conversation. Nothing after it: the thread as it is.
  assert.deepEqual(await go(1000), {thread: null, kept: 0, total: 3});
  assert.deepEqual(await go(9000), {thread: 'T', kept: 3, total: 3});
  // An app server that is not there fails (the app then starts a new conversation with a summary).
  await assert.rejects(forkCodexThread({binary: path.join(folder, 'none'), env: process.env, thread: 'T', before: 2500}));
});
