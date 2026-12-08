import assert from 'node:assert/strict';
import {test} from 'node:test';
import {clientPolicy} from '../server.mjs';

test('the personal setup has no administrator-only limits; a shared server keeps Clients to their workspace', () => {
  const personal = clientPolicy('/srv/tenant/workspace', true);
  assert.equal(personal.canAnalyze(), true);
  assert.doesNotThrow(() => { personal.requireAnalysis(); personal.requireWrite('/home/user/project'); personal.requireRead('/home/user/project/a.js'); });
  const shared = clientPolicy('/srv/tenant/workspace', false);
  assert.equal(shared.canAnalyze(), false);
  assert.equal(shared.canRead('/srv/tenant/workspace/a.js'), true);
  assert.throws(() => shared.requireAnalysis(), /관리자 기능/u);
  assert.throws(() => shared.requireRead('/etc/passwd'), /관리자 기능/u);
});
