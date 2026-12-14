import assert from 'node:assert/strict';
import {mkdir, mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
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

  // The work agent puts the summary in its task, so the model knows the project before reading files.
  const prompts = [];
  const model = {agent: async ({messages}) => {
    prompts.push(messages.map(message => message.content).join('\n'));
    return {content: '{"thought":"지도에서 주문 조회 라우트를 확인했습니다.","action":"done","result":"info","summary":"주문 조회는 src/orders.py에 있습니다."}'};
  }};
  const agent = createWorkAgent({directory: store, folderOf: async () => project, projectMap: folder => maps.briefForFolder(folder), retryDelay: 10});
  const {id} = agent.start({sessionId: 's1', goal: '주문 조회 API는 어디에 있어?', level: 3, connection: async () => model});
  for (const deadline = Date.now() + 30000; Date.now() < deadline && agent.status({id}).status === 'RUNNING'; await delay(30));
  assert.equal(agent.status({id}).status, 'COMPLETED', agent.status({id}).error);
  assert.match(prompts[0], /PROJECT MAP/u);
  assert.match(prompts[0], /\/orders\/\{order_id\}/u);
});
