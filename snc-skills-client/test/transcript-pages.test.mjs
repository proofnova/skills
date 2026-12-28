import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createClientRecords, sessionPage} from '../client-records.mjs';
import {earlierStart, pageView, pinnedStart, turnPage, withNewest, withOlder} from '../web/transcript-pages.mjs';

// A long session opens with its last part only; older turns are read and drawn a page at a time as it is scrolled up.
const chat = turn => !turn.monitoring;
const turn = index => ({id: 't' + index, request: '요청 ' + index, started: 1000 + index * 10});
const run = (index, started) => ({id: 'w' + index, monitoring: true, work: {id: 'w' + index}, started});
// A console that pages (as the SNC server and this Client's records do), or one from before paging (answers all).
const console_ = (turns, {pages = true} = {}) => input => {
  if (!pages) return {id: 's', turns};
  const {rows, turnsBefore} = sessionPage(turns, input);
  return {id: 's', turns: rows, ...(turnsBefore === undefined ? {} : {turnsBefore})};
};
const items = (session, runs = []) => [...session.turns, ...runs].sort((a, b) => a.started - b.started);

test('records: a session is read a page at a time (limit, before) with how many older turns are left; no limit reads it whole', () => {
  const rows = Array.from({length: 45}, (_, index) => turn(index));
  assert.deepEqual(sessionPage(rows), {rows});
  const newest = sessionPage(rows, {limit: 20});
  assert.deepEqual([newest.rows[0].id, newest.rows.length, newest.turnsBefore], ['t25', 20, 25]);
  const older = sessionPage(rows, {limit: 20, before: 't25'});
  assert.deepEqual([older.rows[0].id, older.rows.at(-1).id, older.turnsBefore], ['t5', 't24', 5]);
  assert.deepEqual(sessionPage(rows, {limit: 20, before: 't5'}).rows.map(row => row.id), ['t0', 't1', 't2', 't3', 't4']);
  // Before the first turn or one that is not there: nothing older.
  assert.deepEqual(sessionPage(rows, {limit: 20, before: 't0'}), {rows: [], turnsBefore: 0});
  assert.deepEqual(sessionPage(rows, {limit: 20, before: 'gone'}), {rows: [], turnsBefore: 0});
  // Not a positive whole number: the whole session (as before paging).
  for (const limit of [0, -1, 1.5, '20', null]) assert.deepEqual(sessionPage(rows, {limit}), {rows});
});

test('the Client\'s records answer a session page by page, and whole to a request without a limit', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'snc-console-pages-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const json = value => JSON.stringify(value);
  const turns = Array.from({length: 30}, (_, index) => ({id: 'turn-' + index, session: 's1', request: '요청 ' + index, attachments: '[]', skills: '[]',
    source_files: '[]', context_evidence: '{}', route: 'null', usage: '{}', provider: 'model', status: 'COMPLETED', output: '답 ' + index, error: null,
    started: 1000 + index, expires: 9e15}));
  turns.splice(3, 0, {...turns[0], id: 'other', session: 's2'});
  const request = async (settings, method, route) => route === '/api/client/authorize' ? Response.json({storage: 'client', licenseId: settings.license})
    : route === '/api/client/import' ? Response.json({records: {}, console: {sessions: [{id: 's1', title: '긴 세션', target: 'null'}, {id: 's2', title: '짧은 세션', target: 'null'}],
      turns, turn_dispatch: [{id: 'turn-29', attempts: 3, retry_at: 77}]}}) : Response.json({error: 'not asked'}, {status: 500});
  const client = createClientRecords({directory, request, index() {}});
  const settings = {server: 'https://snc.example', license: 'pages'};
  const call = async input => (await client.command(settings, 'POST', '/api/console/session', input)).json();
  const whole = await call({id: 's1'});
  assert.equal(whole.turns.length, 30);
  assert.equal('turnsBefore' in whole, false);
  const newest = await call({id: 's1', limit: 20});
  assert.deepEqual([newest.turns.length, newest.turns[0].id, newest.turnsBefore, newest.title], [20, 'turn-10', 10, '긴 세션']);
  assert.equal(json(newest.turns.at(-1)), json(whole.turns.at(-1)));
  assert.deepEqual([newest.turns.at(-1).attempts, newest.turns.at(-1).retryAt], [3, 77]);
  const older = await call({id: 's1', limit: 20, before: 'turn-10'});
  assert.deepEqual([older.turns.map(item => item.id), older.turnsBefore], [Array.from({length: 10}, (_, index) => 'turn-' + index), 0]);
  assert.deepEqual(await call({id: 's2', limit: 20}).then(value => [value.turns.length, value.turnsBefore]), [1, 0]);
});

test('a long session shows its newest page, keeps its top while turns are added, and scrolled up reads and shows each older page', () => {
  const all = Array.from({length: 75}, (_, index) => turn(index));
  const read = console_(all);
  // Work runs among the turns: one near the start, one in the middle, one after the last turn.
  const runs = [run(1, 1000 + 2 * 10 + 5), run(2, 1000 + 60 * 10 + 5), run(3, 1000 + 80 * 10)];
  let session = withNewest(null, read({limit: turnPage}));
  assert.deepEqual([session.turns.length, session.turnsBefore], [20, 55]);
  // Before the session is open (from null): the newest page; older work runs wait above with the unread turns.
  let view = pageView(items(session, runs), {from: null, turnsBefore: session.turnsBefore, chat});
  assert.deepEqual(view.turns.map(item => item.id), ['t57', 't58', 't59', 't60', 'w2', ...all.slice(61).map(item => item.id), 'w3']);
  assert.equal(view.hidden, 2 + 55 + 1, 'two read turns, the unread turns and the first work run are above');
  let from = pinnedStart(items(session, runs), {turnsBefore: session.turnsBefore, chat});
  assert.equal(from, all[57].started);
  // A new turn at the bottom does not push the top away.
  const added = [...all, turn(90)];
  session = withNewest(session, console_(added)({limit: turnPage}));
  assert.deepEqual([session.turns.length, session.turnsBefore, session.turns.at(-1).id], [21, 55, 't90']);
  view = pageView(items(session, runs), {from, turnsBefore: session.turnsBefore, chat});
  assert.equal(view.turns[0].id, 't57');
  // Scrolled to the top, page after page, until the first turn: every turn and run once, in order.
  const reads = [];
  for (let guard = 0; guard < 10 && view.hidden; guard++) {
    let step = earlierStart(items(session, runs), {from, turnsBefore: session.turnsBefore, chat});
    if (step.fetch) {
      reads.push(session.turns[0].id);
      session = withOlder(session, console_(added)({limit: turnPage, before: session.turns[0].id}));
      step = earlierStart(items(session, runs), {from, turnsBefore: session.turnsBefore, chat, read: true});
      assert.equal(step.fetch, false);
    }
    assert.ok(step.from < from, 'the start moves up');
    from = step.from;
    const next = pageView(items(session, runs), {from, turnsBefore: session.turnsBefore, chat});
    assert.ok(next.turns.length > view.turns.length && next.hidden < view.hidden);
    // What was shown stays, below what was added.
    assert.deepEqual(next.turns.slice(-view.turns.length), view.turns);
    view = next;
  }
  assert.equal(view.hidden, 0);
  assert.deepEqual(reads, ['t55', 't35', 't15']);
  assert.deepEqual(view.turns.map(item => item.id), items({turns: added}, runs).map(item => item.id));
  assert.equal(from, -Infinity);
});

test('a console from before paging answers the whole session: it is drawn a page at a time, with nothing more to read', () => {
  const all = Array.from({length: 45}, (_, index) => turn(index));
  const read = console_(all, {pages: false});
  let session = withNewest(null, read({limit: turnPage}));
  assert.equal(session.turns.length, 45);
  let from = pinnedStart(items(session), {turnsBefore: session.turnsBefore, chat});
  let view = pageView(items(session), {from, turnsBefore: session.turnsBefore, chat});
  assert.deepEqual([view.turns.length, view.hidden], [20, 25]);
  let step = earlierStart(items(session), {from, turnsBefore: session.turnsBefore, chat});
  assert.equal(step.fetch, false);
  view = pageView(items(session), {from: step.from, turnsBefore: session.turnsBefore, chat});
  assert.deepEqual([view.turns.length, view.hidden], [40, 5]);
  step = earlierStart(items(session), {from: step.from, turnsBefore: session.turnsBefore, chat});
  assert.equal(step.from, -Infinity);
  // The newest page read again from it replaces the session (whole again); an older page from it is the whole session.
  assert.equal(withNewest(session, read({limit: turnPage})).turns.length, 45);
  const paged = withNewest(null, console_(all)({limit: turnPage}));
  assert.deepEqual(withOlder(paged, read({limit: turnPage, before: paged.turns[0].id})), {...paged, turns: all, turnsBefore: 0});
});

test('a short session is drawn whole, as before paging, also once its work runs are read', () => {
  const session = withNewest(null, console_(Array.from({length: 6}, (_, index) => turn(index)))({limit: turnPage}));
  assert.equal(session.turnsBefore, 0);
  const runs = Array.from({length: 12}, (_, index) => run(index, 995 + index * 5));
  const list = items(session, runs);
  const from = pinnedStart(list, {turnsBefore: session.turnsBefore, chat});
  assert.equal(from, -Infinity);
  assert.deepEqual(pageView(list, {from, turnsBefore: 0, chat}), {turns: list, start: 0, hidden: 0});
  // A new conversation (from -Infinity) keeps every turn as it grows.
  const long = Array.from({length: 50}, (_, index) => turn(index));
  assert.equal(pageView(long, {from: -Infinity, chat}).turns.length, 50);
});

test('the newest page read again keeps the older pages read before, unless more than a page came meanwhile', () => {
  const all = Array.from({length: 70}, (_, index) => turn(index));
  let session = withNewest(null, console_(all)({limit: turnPage}));
  session = withOlder(session, console_(all)({limit: turnPage, before: session.turns[0].id}));
  assert.deepEqual([session.turns.length, session.turnsBefore], [40, 30]);
  // A finished answer: the same newest page with its last turn changed.
  const finished = all.map(item => item.id === 't69' ? {...item, output: '완료'} : item);
  const again = withNewest(session, console_(finished)({limit: turnPage}));
  assert.deepEqual([again.turns.length, again.turnsBefore, again.turns.at(-1).output, again.turns[0].id], [40, 30, '완료', 't30']);
  // Another session's answer, or a whole session, replaces it.
  assert.equal(withNewest({...session, id: 'other'}, console_(all)({limit: turnPage})).turns.length, 20);
  // More new turns than a page: the older pages no longer join up, so only the newest page stays.
  const grown = [...all, ...Array.from({length: 25}, (_, index) => turn(100 + index))];
  const jumped = withNewest(session, console_(grown)({limit: turnPage}));
  assert.deepEqual([jumped.turns.length, jumped.turns[0].id, jumped.turnsBefore], [20, 't105', 75]);
  // An older page that repeats a turn already read adds it once.
  const repeated = withOlder(session, {id: 's', turns: [all[29], all[30]], turnsBefore: 29});
  assert.deepEqual([repeated.turns.length, repeated.turns[0].id, repeated.turnsBefore], [41, 't29', 29]);
});

// Work runs are read in pages too: what is older than the oldest run read waits, and scrolling up asks for more.
test('work runs read a page at a time: older turns wait with the runs not read yet, and the top asks for the next page', () => {
  const session = {id: 's', turns: [turn(0), turn(1), turn(50)]};
  // Runs 5..9 read (started 1045..1085), 5 older ones not yet: the turns before the oldest run read wait above.
  const runs = Array.from({length: 5}, (_, index) => run(index + 5, 1045 + index * 10));
  const all = items(session, runs);
  const page = pageView(all, {runsBefore: 5, chat});
  assert.deepEqual([page.turns.map(item => item.id), page.hidden], [['w5', 'w6', 'w7', 'w8', 'w9', 't50'], 7]);
  assert.notEqual(pinnedStart(all, {runsBefore: 5, chat}), -Infinity);
  assert.deepEqual(earlierStart(all, {from: 1045, runsBefore: 5, chat}), {fetch: true, from: 1045});
  // The older page read (runs 0..4, none left): everything is in view once the top is reached again.
  const older = Array.from({length: 5}, (_, index) => run(index, 1002 + index * 8));
  const whole = items(session, [...older, ...runs]);
  assert.deepEqual(earlierStart(whole, {from: 1045, runsBefore: 0, chat, read: true}), {fetch: false, from: -Infinity});
  assert.equal(pageView(whole, {from: -Infinity, chat}).hidden, 0);
  // Turns and runs both unread: the later of the two oldest ones read is where the view starts.
  const both = pageView(items({id: 's', turns: [turn(10), turn(20)]}, [run(1, 1050), run(2, 1250)]), {turnsBefore: 3, runsBefore: 2, chat});
  assert.deepEqual([both.turns.map(item => item.id), both.hidden], [['t10', 't20', 'w2'], 6]);
});
