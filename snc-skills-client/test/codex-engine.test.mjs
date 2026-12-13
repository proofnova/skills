import assert from 'node:assert/strict';
import {chmod, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {codexCandidates, codexConfig, exploration, fromServerEvent, shownCommand, sseTransformer, startCodexGateway, toServerRequest} from '../codex-engine.mjs';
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
  assert.equal(exploration('cat a.js > b.js'), null);
  assert.equal(exploration('npm test'), null);
});

// A stand-in for Codex CLI: it answers the first turn with an edit that leaves the project's test failing, and the
// next turn (resume, with the final check's message) with the fix.
const fakeCodex = `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const root = args[args.indexOf('-C') + 1];
const resume = args.includes('resume');
let prompt = '';
process.stdin.on('data', chunk => { prompt += chunk; });
process.stdin.on('end', () => {
  fs.appendFileSync(path.join(process.env.CODEX_HOME, 'turns.log'), JSON.stringify({resume, prompt, token: Boolean(process.env.SNC_CODEX_TOKEN), args}) + '\\n');
  const say = event => process.stdout.write(JSON.stringify(event) + '\\n');
  say({type: 'thread.started', thread_id: 'thread-1'});
  say({type: 'turn.started'});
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

test('the Codex engine shows Codex\'s work as steps, holds it to the project\'s tests and can be undone', async t => {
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
  const forwarded = [];
  const model = {
    workEngine: {engine: 'codex', wire_api: 'responses', model: 'qwen3.6'},
    forward: async request => { forwarded.push(request); return new Response('{}'); },
    agent: async () => ({content: '{"met":true}'}), review: async () => ({content: '{"met":true}'}),
  };
  const agent = createWorkAgent({directory: store, folderOf: async () => root, retryDelay: 10});
  const {id} = agent.start({sessionId: 's1', goal: '할인 계산을 고쳐줘', connection: async () => model});
  let state;
  for (const deadline = Date.now() + 60000; Date.now() < deadline; await delay(50)) if ((state = agent.status({id})).status !== 'RUNNING') break;
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.equal(state.result, 'pass');
  assert.equal(state.engine, 'codex');
  assert.match(state.summary, /할인 계산을 고쳤습니다/u);
  assert.equal(await readFile(path.join(root, 'src/cart.js'), 'utf8'), 'export const total = (sum, percent) => sum * (100 - percent) / 100;\n');
  // Two turns: the first edit failed the project's tests, so the final check sent Codex back in the same thread.
  const turns = (await readFile(path.join(store, 'codex-home', 'turns.log'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(turns.map(turn => turn.resume), [false, true]);
  assert.ok(turns.every(turn => turn.token));
  assert.match(turns[0].prompt, /TASK: 할인 계산을 고쳐줘/u);
  assert.match(turns[0].prompt, /PROJECT TEST COMMAND.*npm test/u);
  assert.match(turns[1].prompt, /FINAL CHECK: the project's tests fail/u);
  assert.ok(turns[1].args.includes('thread-1'));
  const config = await readFile(path.join(store, 'codex-home', 'config.toml'), 'utf8');
  assert.match(config, /Reuse before you write/u);
  // The steps read like the work agent's: what Codex said, what it read, the files it changed with their diff, the
  // failed final check, the plan and the passing final check.
  const labels = state.steps.map(step => step.label);
  assert.ok(labels.includes('읽기 · src/cart.js'), labels.join('\n'));
  assert.ok(labels.includes('최종 확인 · npm test 실패'), labels.join('\n'));
  assert.ok(labels.includes('최종 확인 · npm test'), labels.join('\n'));
  assert.ok(labels.includes('작성 · src/notes.md'), labels.join('\n'));
  const edits = state.steps.filter(step => step.label === '수정 · src/cart.js');
  assert.equal(edits.length, 2);
  assert.match(edits[0].output, /수정 완료 \(-1줄 \+1줄\)/u);
  assert.equal(state.steps.find(step => step.label === '읽기 · src/cart.js').thought, '할인 계산을 확인합니다.');
  assert.deepEqual(state.todo, [{title: '할인 계산 고치기', done: true}]);
  assert.deepEqual(state.changes.map(change => change.path + ' ' + change.kind).sort(), ['src/cart.js modified', 'src/notes.md added']);
  assert.deepEqual(state.usage, {input: 200, output: 40});
  // 되돌리기 puts the file back as it was before Codex and removes the file it made.
  const undone = await agent.revert({id});
  assert.deepEqual(undone.restored.sort(), ['src/cart.js', 'src/notes.md']);
  assert.equal(await readFile(path.join(root, 'src/cart.js'), 'utf8'), original);
  await assert.rejects(readFile(path.join(root, 'src/notes.md')));
});

test('without a Codex binary the work agent does the task, saying why', async t => {
  const root = await folder(t);
  const store = await folder(t);
  const previous = process.env.SNC_CODEX_BIN, previousPath = process.env.PATH;
  process.env.SNC_CODEX_BIN = path.join(store, 'missing-codex');
  t.after(() => { if (previous === undefined) delete process.env.SNC_CODEX_BIN; else process.env.SNC_CODEX_BIN = previous; process.env.PATH = previousPath; });
  const answer = async () => ({content: '{"thought":"답합니다.","action":"done","result":"info","summary":"확인했습니다."}'});
  const model = {workEngine: {engine: 'codex', wire_api: 'chat', model: 'm'}, agent: answer, review: answer};
  const agent = createWorkAgent({directory: store, folderOf: async () => root});
  const {id} = agent.start({sessionId: 's2', goal: '이 폴더에 뭐가 있어?', connection: async () => model});
  let state;
  for (const deadline = Date.now() + 30000; Date.now() < deadline; await delay(25)) if ((state = agent.status({id})).status !== 'RUNNING') break;
  assert.equal(state.status, 'COMPLETED');
  assert.equal(state.summary, '확인했습니다.');
  assert.equal(state.steps[0].label, 'Codex 엔진을 쓸 수 없어 기본 엔진으로 진행');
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
  say({type: 'item.completed', item: {id: 'm1', type: 'agent_message', text: JSON.stringify({names, list, deploy, command})}});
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
  const agent = createWorkAgent({directory: store, folderOf: async () => root});
  const {id} = agent.start({sessionId: 's3', goal: '배포하고 확인해줘', connection: async () => model, integrations});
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
  assert.deepEqual(report.names, ['run_command', 'background_output', 'serve_folder', 'e2e_test', 'browser_task', 'list_connections', 'call_connection']);
  assert.match(report.list, /deploy: HTTP POST .*승인 필요/u);
  assert.match(report.deploy, /^성공 · HTTP 200 · deploy\n배포 시작/u);
  assert.match(report.command, /^종료 코드 0 · [\d.]+초\n42/u);
  assert.deepEqual(called, [{name: 'deploy', request: '스테이징에 배포', args: undefined}]);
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

// T8 with the Codex engine: a shell edit that turned CRLF into LF goes back to Codex once (the line diff hides it),
// and a user's earlier uncommitted change Codex wiped out goes back too.
test('with the Codex engine a broken file format and wiped-out user work are sent back before done', async t => {
  const {execFileSync} = await import('node:child_process');
  const root = await folder(t, 'snc-codex-fmt-');
  const store = await folder(t, 'snc-codex-fmt-store-');
  await writeFile(path.join(root, 'conf.txt'), '﻿name=데모\r\nmode=old\r\n');
  await writeFile(path.join(root, 'notes.md'), '# 메모\n');
  const git = (...args) => execFileSync('git', args, {cwd: root, stdio: 'ignore'});
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'start');
  await writeFile(path.join(root, 'notes.md'), '# 메모\n\n- 사용자가 작성 중인 메모\n');
  const bin = path.join(store, 'codex');
  await writeFile(bin, `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const root = args[args.indexOf('-C') + 1];
let prompt = '';
process.stdin.on('data', chunk => { prompt += chunk; });
process.stdin.on('end', () => {
  fs.appendFileSync(path.join(process.env.CODEX_HOME, 'turns.log'), JSON.stringify({prompt}) + '\\n');
  const say = event => process.stdout.write(JSON.stringify(event) + '\\n');
  say({type: 'thread.started', thread_id: 'thread-f'});
  say({type: 'turn.started'});
  const conf = path.join(root, 'conf.txt'), notes = path.join(root, 'notes.md');
  if (/FORMAT CHECK/.test(prompt)) fs.writeFileSync(conf, '\\ufeffname=데모\\r\\nmode=new\\r\\n');
  else if (/USER CHANGES/.test(prompt)) fs.writeFileSync(notes, '# 메모\\n\\n- 사용자가 작성 중인 메모\\n');
  else { fs.writeFileSync(conf, 'name=데모\\nmode=new\\n'); fs.writeFileSync(notes, '# 메모\\n'); }
  say({type: 'item.completed', item: {id: 'c1', type: 'command_execution', command: "/bin/bash -lc 'sed -i s/old/new/ conf.txt'", aggregated_output: '', exit_code: 0, status: 'completed'}});
  say({type: 'item.completed', item: {id: 'm1', type: 'agent_message', text: '**mode를 new로 바꿨습니다.**'}});
  say({type: 'turn.completed', usage: {input_tokens: 1, output_tokens: 1}});
});
`);
  await chmod(bin, 0o755);
  const previous = process.env.SNC_CODEX_BIN;
  process.env.SNC_CODEX_BIN = bin;
  t.after(() => { if (previous === undefined) delete process.env.SNC_CODEX_BIN; else process.env.SNC_CODEX_BIN = previous; });
  const model = {workEngine: {engine: 'codex', wire_api: 'responses', model: 'qwen3.6'}, forward: async () => new Response('{}'),
    agent: async () => ({content: '{"met":true}'}), review: async () => ({content: '{"met":true}'})};
  const agent = createWorkAgent({directory: store, folderOf: async () => root, retryDelay: 10});
  const {id} = agent.start({sessionId: 's-fmt', goal: 'conf.txt의 mode=old를 mode=new로 바꿔줘', connection: async () => model});
  let state;
  for (const deadline = Date.now() + 60000; Date.now() < deadline; await delay(50)) if ((state = agent.status({id})).status !== 'RUNNING') break;
  assert.equal(state.status, 'COMPLETED', state.error);
  const turns = (await readFile(path.join(store, 'codex-home', 'turns.log'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.match(turns[0].prompt, /USER'S EARLIER CHANGES[^\n]*\nnotes\.md/u);
  assert.match(turns[1].prompt, /USER CHANGES[\s\S]*사용자가 작성 중인 메모/u);
  assert.match(turns[2].prompt, /FORMAT CHECK[\s\S]*conf\.txt: 파일 앞의 BOM[\s\S]*CRLF/u);
  assert.match(state.steps.find(step => step.label === '수정 · conf.txt')?.output ?? '', /주의 · 파일 형식/u);
  assert.equal(await readFile(path.join(root, 'conf.txt'), 'utf8'), '﻿name=데모\r\nmode=new\r\n');
  assert.equal(await readFile(path.join(root, 'notes.md'), 'utf8'), '# 메모\n\n- 사용자가 작성 중인 메모\n');
});
