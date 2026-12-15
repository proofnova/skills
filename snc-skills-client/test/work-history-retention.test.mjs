import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createClientRecords, pruneWorkHistory} from '../client-records.mjs';

const day = 24*60*60*1000;
const today = Date.parse('2026-11-30T00:00:00Z');
const at = past => new Date(today-past).toISOString();
const task = (id, age, created = age) => ({id, updatedAt: at(age), createdAt: at(created)});
const event = (id, taskId, age) => ({id, taskId, at: at(age)});

test('work history expires at exactly 14 days while newer revisions and active work remain', () => {
  const history = {schemaVersion:2, tasks:[task('old',14*day),task('active',day,28*day),task('boundary',14*day-1)],
    events:[event('old-event','old',day),event('old-revision','active',14*day),
      event('new-revision','active',13*day),event('orphan','unknown',day)]};
  const kept = pruneWorkHistory(history,today);
  assert.deepEqual(kept.tasks.map(item=>item.id), ['active','boundary']);
  assert.deepEqual(kept.events.map(item=>item.id), ['new-revision']);
  assert.equal(history.tasks.length,3);
  assert.strictEqual(pruneWorkHistory(kept,today),kept);
  assert.equal(pruneWorkHistory(undefined,today),undefined);
});

test('local imports, command snapshots, and inactive profiles drop expired work and update their indexes', async t => {
  const directory = await mkdtemp(join(tmpdir(),'snc-work-retention-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let time = today;
  const updates = new Map();
  const organization = {requests:[{id:'request',at:at(50*day)}]};
  const console = {sessions:[{id:'conversation'}],turns:[],turn_dispatch:[]};
  const pushed = [];
  const request = async(settings,method,route,unused,body) => {
    if(route==='/api/client/authorize')return Response.json({storage:'client',licenseId:settings.license});
    if(route==='/api/client/import')return Response.json({records:{organization,tasks:{schemaVersion:2,
      tasks:[task('already-expired',20*day),task(settings.license,13*day)],
      events:[event('expired-event','already-expired',20*day),event('current-event',settings.license,13*day)]}},console});
    const envelope=JSON.parse(body);
    pushed.push(envelope.records.tasks);
    return Response.json({result:envelope.records.tasks,records:{tasks:envelope.records.tasks}});
  };
  const makeClient = () => createClientRecords({directory,request,now:()=>time,
    index(account,state){updates.set(account,structuredClone(state.records.tasks));}});
  const client = makeClient();
  const primary = {server:'https://snc.example',license:'primary'};
  const secondary = {server:'https://snc.example',license:'secondary'};
  const inactive = await client.prepare(secondary);
  const active = await client.prepare(primary);
  assert.deepEqual(active.state.records.tasks.tasks.map(item=>item.id),['primary']);
  assert.deepEqual(inactive.state.records.tasks.tasks.map(item=>item.id),['secondary']);
  time += day;
  await client.sweepWorkHistory();
  for(const current of [active,inactive]){
    const stored=JSON.parse(await readFile(current.file,'utf8'));
    assert.deepEqual(stored.records.tasks.tasks,[]);
    assert.deepEqual(stored.records.tasks.events,[]);
    assert.deepEqual(stored.records.organization,organization);
    assert.deepEqual(stored.console,console);
    assert.deepEqual(updates.get(current.account),stored.records.tasks);
  }
  const reply=await client.command(primary,'GET','/api/snapshot',{});
  assert.deepEqual((await reply.json()).tasks,[]);
  assert.deepEqual(pushed[0].tasks,[]);
  const reopened=await makeClient().prepare(secondary);
  assert.deepEqual(reopened.state.records.tasks.tasks,[]);
});

test('a workspace command after expiration persists the cleanup before sending its saved snapshot', async t => {
  const directory=await mkdtemp(join(tmpdir(),'snc-work-read-retention-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let time=today;
  const settings={server:'https://snc.example',license:'local'};
  const client=createClientRecords({directory,now:()=>time,index(){},async request(_settings,_method,route,_unused,body){
    if(route==='/api/client/authorize')return Response.json({storage:'client',licenseId:'local'});
    if(route==='/api/client/import')return Response.json({records:{tasks:{tasks:[task('work',14*day-1)],events:[event('change','work',14*day-1)]}}});
    const envelope=JSON.parse(body);
    assert.deepEqual(envelope.records.tasks,{tasks:[],events:[]});
    return Response.json({result:{tasks:[],events:[]}});
  }});
  const current=await client.prepare(settings);
  assert.equal(current.state.records.tasks.tasks.length,1);
  time++;
  assert.equal((await client.command(settings,'GET','/api/snapshot',{})).status,200);
  assert.deepEqual(JSON.parse(await readFile(current.file,'utf8')).records.tasks,{tasks:[],events:[]});
});

test('the records search index is reused: built once per opened workspace and again only when the records change', async t => {
  const directory = await mkdtemp(join(tmpdir(),'snc-index-reuse-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let indexed = 0;
  const request = async(settings,method,route,unused,body) => {
    if(route==='/api/client/import')return Response.json({records:{tasks:{schemaVersion:2,tasks:[task('kept',day)],events:[]}},console:{sessions:[],turns:[],turn_dispatch:[]}});
    if(route==='/api/client/authorize')return Response.json({storage:'client',licenseId:settings.license});
    if(route!=='/api/client/command')return Response.json({});
    const envelope=JSON.parse(body);
    const tasks={...envelope.records.tasks,tasks:[...envelope.records.tasks.tasks,task('added',0)]};
    return Response.json({result:tasks,records:{tasks}});
  };
  const client = createClientRecords({directory,request,now:()=>today,index(){indexed++;}});
  const settings = {server:'https://snc.example',license:'reuse'};
  for (let i = 0; i < 5; i++) await client.prepare(settings);
  assert.equal(indexed,1,'five requests, one index');
  await client.command(settings,'GET','/api/snapshot',{});
  assert.equal(indexed,2,'a change of the records is indexed again');
  await client.prepare(settings);
  assert.equal(indexed,2);
});
