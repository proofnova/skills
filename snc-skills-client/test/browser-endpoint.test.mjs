import assert from 'node:assert/strict';
import test from 'node:test';
import {directLoopback} from '../browser-endpoint.mjs';

test('this computer\'s addresses bypass a company proxy, keeping the existing exceptions', () => {
  const env = {no_proxy: 'corp.example, .internal', HTTP_PROXY: 'http://proxy.example:8080'};
  assert.equal(directLoopback(env), 'corp.example,.internal,127.0.0.1,localhost,::1');
  assert.equal(env.NO_PROXY, env.no_proxy);
  assert.equal(directLoopback(env), 'corp.example,.internal,127.0.0.1,localhost,::1');
  assert.equal(directLoopback({}), '127.0.0.1,localhost,::1');
});
