import assert from 'node:assert/strict';
import test from 'node:test';
import {sessionListPage, sessionListSize} from '../client-records.mjs';

// The session list goes 30 at a time, newest first (starred on top), for every page (명령 프롬프트, 업무·직원·프로젝트):
// only that page goes with the request.
test('세션 목록은 최신순으로 30개씩 나눠 보내고, 이어 읽으면 빠짐·중복 없이 끝까지 간다', () => {
  const rows = [];
  for (let n = 0; n < 75; n++) rows.push({id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, title: `세션 ${n}`, target: 'null', archived: 0, favorite: 0, updated: 1000 + n});
  for (let n = 0; n < 40; n++) rows.push({id: `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`, title: `분석 ${n}`, target: JSON.stringify({type: 'business', id: 'snc-analysis'}), archived: 0, favorite: 0, updated: 500 + n});
  rows.push({id: '20000000-0000-4000-8000-000000000000', title: '별표', target: 'null', archived: 0, favorite: 1, updated: 1});
  rows.push({id: '30000000-0000-4000-8000-000000000000', title: '보관', target: 'null', archived: 1, favorite: 0, updated: 99999});
  rows.push({id: '40000000-0000-4000-8000-000000000000', title: '같은 시각 a', target: 'null', archived: 0, favorite: 0, updated: 1074});
  const walk = target => {
    const seen = [];
    let cursor = null;
    for (let page = 0; page < 20; page++) {
      const got = sessionListPage(rows, {target, cursor});
      assert.ok(got.length <= sessionListSize + 1);
      const shown = got.slice(0, sessionListSize);
      seen.push(...shown.map(row => row.title));
      if (got.length <= sessionListSize) break;
      const last = shown.at(-1);
      cursor = {favorite: Boolean(last.favorite), updated: last.updated, id: last.id};
    }
    return seen;
  };
  const all = walk(null);
  assert.equal(all[0], '별표', 'a starred session first');
  // Then the newest; at the same time, the larger id first (as the server orders it).
  assert.deepEqual(all.slice(1, 3), ['같은 시각 a', '세션 74']);
  assert.equal(all.length, 75 + 40 + 2);
  assert.equal(new Set(all).size, all.length);
  assert.ok(!all.includes('보관'));
  const business = walk({type: 'business', id: 'snc-analysis'});
  assert.deepEqual(business, Array.from({length: 40}, (_, i) => `분석 ${39 - i}`));
  assert.equal(sessionListPage(rows, {target: null}).length, sessionListSize + 1, 'one more than a page, so the server knows a next page exists');
});
