import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createClientRecords} from '../client-records.mjs';

test('a request running in one session does not block sending in another session', async t => {
  const directory = await mkdtemp(join(tmpdir(),'snc-stale-turn-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const time = Date.parse('2026-12-07T10:00:00Z');
  const turn = (id,session,status,started) => ({id,session,request:'r',attachments:'[]',route:'{}',provider:'model',status,started,expires:started+17*3600e3});
  const console = {sessions:[{id:'old'},{id:'new'}],turns:[turn('11111111-1111-4111-8111-111111111111','old','RUNNING',time-30*60e3)],turn_dispatch:[]};
  let sent;
  const request = async(settings,method,route,unused,body) => {
    if(route==='/api/client/authorize')return Response.json({storage:'client',licenseId:'license'});
    if(route==='/api/client/import')return Response.json({records:{},console});
    sent = JSON.parse(body);
    return Response.json({result:{turnId:sent.input.turnId},records:{},console:{sessions:[],turns:[],turn_dispatch:[]}});
  };
  const client = createClientRecords({directory,request,now:()=>time,index(){}});
  const settings = {server:'https://snc.example',license:'license'};
  const reply = await client.command(settings,'POST','/api/console/send',{sessionId:'new',turnId:'22222222-2222-4222-8222-222222222222',prompt:'다음 요청'});
  assert.equal(reply.status,200);
  assert.equal(sent.route,'/api/console/send');
  // The other session's request is left as it is; only its own session decides its outcome.
  const stored = JSON.parse(await readFile((await client.prepare(settings)).file,'utf8'));
  assert.equal(stored.console.turns.find(item=>item.session==='old').status,'RUNNING');
});
