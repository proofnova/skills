import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {installedCodex} from '../codex-install.mjs';
import {createLessons} from '../lessons.mjs';
import {createWorkAgent} from '../work-agent.mjs';

// The app's own pinned Codex (codex/<platform> in the app folder), end to end on a stand-in model (no LLM): a file made
// with apply_patch, a lesson saved with save_lesson for the chosen 업무, and that lesson given to Codex in the next work
// for the same 업무. Skipped when this app folder has no pinned Codex yet.
const binary = await installedCodex({dataDir: path.join(os.tmpdir(), 'snc-no-codex-data')});

test('the pinned Codex makes a file, saves a lesson for the 업무 and gets it again next time', {skip: !binary && 'no pinned Codex in this app folder'}, async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-real-work-')), store = await mkdtemp(path.join(os.tmpdir(), 'snc-real-store-'));
  t.after(async () => { await rm(root, {recursive: true, force: true}); await rm(store, {recursive: true, force: true}); });
  const previous = process.env.SNC_CODEX_BIN;
  delete process.env.SNC_CODEX_BIN;
  t.after(() => { if (previous !== undefined) process.env.SNC_CODEX_BIN = previous; });
  const requests = [];
  const sse = events => new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''), {headers: {'content-type': 'text/event-stream'}});
  // The stand-in model: one tool call per request, then an answer that says whether the lesson was in what it got.
  const forward = async ({route, body}) => {
    if (route !== '/responses') return Response.json({data: [{id: 'stand-in'}]});
    const json = JSON.parse(body), text = JSON.stringify(json.input);
    const asked = JSON.stringify(json.input.filter(item => item.role === 'user').at(-1)?.content ?? '');
    const done = /function_call_output/u.test(text), learning = asked.includes('학습해'), knows = text.includes('테스트는 npm test로 돌린다');
    requests.push({effort: json.reasoning?.effort, metadata: 'client_metadata' in json, knows, tools: json.tools.map(tool => tool.name)});
    const id = 'resp_' + requests.length;
    const item = done ? {type: 'message', id: 'm' + id, role: 'assistant', content: [{type: 'output_text', text: (learning ? '학습했습니다.' : '만들었습니다.') + (knows ? ' [학습 받음]' : '')}]}
      : learning ? {type: 'function_call', id: 'f' + id, call_id: 'c' + id, name: 'mcp__snc__save_lesson', arguments: JSON.stringify({text: '테스트는 npm test로 돌린다.'})}
      : {type: 'function_call', id: 'f' + id, call_id: 'c' + id, name: 'apply_patch', arguments: JSON.stringify({input: '*** Begin Patch\n*** Add File: hello.txt\n+안녕하세요\n*** End Patch\n'})};
    return sse([{type: 'response.created', response: {id}}, {type: 'response.output_item.done', output_index: 0, item}, {type: 'response.completed', response: {id, usage: {input_tokens: 1, output_tokens: 1, total_tokens: 2}}}]);
  };
  const model = {workEngine: {engine: 'codex', wire_api: 'responses', model: 'stand-in'}, forward};
  const lessons = createLessons({directory: path.join(store, 'lessons'), account: () => 'a'});
  const agent = createWorkAgent({directory: store, folderOf: async () => root, codexData: path.join(store, 'codex'), lessons});
  const pay = {type: 'business', id: 'pay', name: '결제 업무'};
  const run = async input => {
    const {id} = agent.start({connection: async () => model, ...input});
    for (const end = Date.now() + 90000; Date.now() < end && agent.status({id}).status === 'RUNNING'; await delay(50));
    return agent.status({id});
  };
  const made = await run({sessionId: 'a', goal: 'hello.txt 만들어줘', target: pay, effort: 'low'});
  assert.equal(made.status, 'COMPLETED', made.error);
  assert.equal(made.codexBinary, binary);
  assert.equal(await readFile(path.join(root, 'hello.txt'), 'utf8'), '안녕하세요\n');
  assert.equal(requests[0].effort, 'low');
  assert.equal(requests[0].metadata, false, 'client_metadata is not sent');
  assert.ok(requests[0].tools.includes('mcp__snc__save_lesson'), requests[0].tools.join(','));
  const learned = await run({sessionId: 'b', goal: '테스트 방법 학습해', target: pay});
  assert.equal(learned.status, 'COMPLETED', learned.error);
  assert.ok(learned.steps.some(step => step.action === 'lesson' && /테스트는 npm test로 돌린다/u.test(step.label)), learned.steps.map(step => step.label).join('\n'));
  assert.deepEqual((await lessons.list({scope: pay})).map(lesson => lesson.text), ['테스트는 npm test로 돌린다.']);
  // Next work for the same 업무 (a new session): Codex gets the lesson; work for another 업무 does not.
  const reused = await run({sessionId: 'c', goal: 'hello.txt 만들어줘', target: pay});
  assert.match(reused.summary, /\[학습 받음\]/u);
  assert.ok(reused.steps.some(step => step.label === '학습 1개 적용'));
  const other = await run({sessionId: 'd', goal: 'hello.txt 만들어줘', target: {type: 'business', id: 'hr', name: '인사 업무'}});
  assert.doesNotMatch(other.summary, /\[학습 받음\]/u);
});
