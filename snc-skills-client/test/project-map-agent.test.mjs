import assert from 'node:assert/strict';
import {chmod, mkdir, mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createProjectMaps} from '../project-maps.mjs';
import {createWorkAgent} from '../work-agent.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('the analysed project map of the work folder (or the project around it) reaches the work agent', async t => {
  const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'snc-map-agent-')));
  t.after(() => rm(temp, {recursive: true, force: true}));
  const project = path.join(temp, 'shop'), bank = path.join(temp, 'bank'), store = path.join(temp, 'store');
  await mkdir(path.join(project, 'src'), {recursive: true});
  await mkdir(bank);
  await writeFile(path.join(project, 'src', 'orders.py'),
    'from fastapi import APIRouter\nrouter = APIRouter()\n@router.get("/orders/{order_id}")\ndef read_order(order_id: int):\n    return {}\n');
  const maps = createProjectMaps({directory: bank, account: () => 'owner', pickFolder: () => project,
    lookupProject: id => id === 'shop' ? {name: 'shop'} : null});
  assert.equal(await maps.briefForFolder(project), null, 'no map before an analysis');
  await maps('choose', {projectId: 'shop', section: 'files'});
  await maps('analyze', {projectId: 'shop', section: 'files', folder: project});
  // The project's own folder and a folder inside it both find the map; another folder does not.
  const own = await maps.briefForFolder(project);
  assert.equal(own.folder, project);
  assert.match(own.brief, /\/orders\/\{order_id\}/u);
  assert.match((await maps.briefForFolder(path.join(project, 'src'))).brief, /orders/u);
  assert.equal(await maps.briefForFolder(bank), null);

  // Codex gets the summary in its developer instructions, so it knows the project before reading files. (This Codex
  // answers with the instructions it was started with.)
  await mkdir(store);
  const bin = path.join(store, 'codex');
  await writeFile(bin, `#!/usr/bin/env node
const developer = process.argv.find(arg => arg.startsWith('developer_instructions='));
process.stdin.resume();
process.stdin.on('end', () => process.stdout.write(JSON.stringify({type: 'item.completed', item: {id: 'm', type: 'agent_message', text: developer}}) + String.fromCharCode(10)));
`);
  await chmod(bin, 0o755);
  const previous = process.env.SNC_CODEX_BIN;
  process.env.SNC_CODEX_BIN = bin;
  t.after(() => { if (previous === undefined) delete process.env.SNC_CODEX_BIN; else process.env.SNC_CODEX_BIN = previous; });
  const model = {workEngine: {engine: 'codex', wire_api: 'responses', model: 'm'}, forward: async () => new Response('{}')};
  const agent = createWorkAgent({directory: store, folderOf: async () => project, projectMap: folder => maps.briefForFolder(folder)});
  const {id} = agent.start({sessionId: 's1', goal: '주문 조회 API는 어디에 있어?', connection: async () => model});
  for (const deadline = Date.now() + 30000; Date.now() < deadline && agent.status({id}).status === 'RUNNING'; await delay(30));
  const state = agent.status({id});
  assert.equal(state.status, 'COMPLETED', state.error);
  assert.match(state.summary, /Project map/u);
  assert.match(state.summary, /\/orders\/\{order_id\}/u);
});
