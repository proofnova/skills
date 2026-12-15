import assert from 'node:assert/strict';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {installLoading} from '../web/loading.mjs';

// A stand-in page: just what loading.mjs touches.
function page() {
  const listeners = [];
  const element = () => ({hidden: false, attributes: new Map(), children: [], className: '',
    setAttribute(name, value) { this.attributes.set(name, value); }, append(...items) { this.children.push(...items); }});
  const field = {isConnected: true, focused: false, blur() { document.activeElement = document.body; }, focus() { document.activeElement = field; }};
  const body = {...element(), toggleAttribute(name, on) { if (on) this.attributes.set(name, ''); else this.attributes.delete(name); }};
  const document = {body, activeElement: field, createElement: element, addEventListener() {}};
  let release;
  const window = {
    fetch: () => new Promise(resolve => { release = () => resolve(new Response('{}')); }),
    addEventListener(type, handler, options) { listeners.push({type, handler, options}); },
    setTimeout, clearTimeout,
  };
  const key = () => {
    const event = {stopped: false, prevented: false, preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }};
    for (const item of listeners.filter(entry => entry.type === 'keydown' && entry.options?.capture)) item.handler(event);
    return event;
  };
  return {document, window, field, key, release: () => release()};
}

test('while a screen loads it cannot be used: keys are held back, focus leaves the page and comes back when it is ready', async () => {
  const {document, window, field, key, release} = page();
  const loading = installLoading(document, window);
  const sign = document.body.children[0];
  // An icon only, named for screen readers.
  assert.equal(sign.attributes.get('aria-label'), '불러오는 중');
  assert.equal(sign.children[1].children.length, 1);
  assert.equal(key().prevented, false, 'keys work while nothing loads');
  loading.open();
  const answer = window.fetch('/api/tasks');
  await delay(200);
  assert.equal(sign.hidden, false);
  assert.ok(document.body.attributes.has('aria-busy'));
  assert.equal(document.activeElement, document.body, 'the field behind the cover lost focus');
  const held = key();
  assert.ok(held.prevented && held.stopped, 'a key pressed while loading is held back');
  release();
  await answer;
  assert.equal(sign.hidden, true);
  assert.ok(!document.body.attributes.has('aria-busy'));
  assert.equal(document.activeElement, field, 'the field gets focus back');
  assert.equal(key().prevented, false);
});

test('moving back to a screen seen before refreshes it quietly; a button\'s work shows the icon every time', async () => {
  const {document, window, key, release} = page();
  const loading = installLoading(document, window);
  const sign = document.body.children[0];
  const load = async (url, init) => {
    const answer = window.fetch(url, init);
    await delay(200);
    const shown = !sign.hidden;
    release();
    await answer;
    return shown;
  };
  // A screen read the first time shows the icon; the same screen again does not.
  loading.open(1500, 'screen');
  assert.equal(await load('/api/tasks'), true);
  loading.open(1500, 'screen');
  assert.equal(await load('/api/tasks'), false);
  assert.equal(await load('/api/workflows'), true, 'another screen read the first time');
  // A button: its own work (POST) shows every time; moving between tabs does not start such work.
  loading.open(1500, 'action');
  assert.equal(await load('/api/local-changes/commit', {method: 'POST'}), true);
  loading.open(1500, 'action');
  assert.equal(await load('/api/local-changes/commit', {method: 'POST'}), true);
  loading.open(1500, 'screen');
  assert.equal(await load('/api/local-changes/list', {method: 'POST'}), false);
  // Sending a message and its routing never block the screen.
  loading.open(1500, 'action');
  assert.equal(await load('/api/console/route', {method: 'POST'}), false);
  assert.equal(key().prevented, false);
});

test('a quick answer (under 150 ms) shows nothing and blocks nothing', async () => {
  const {document, window, key, release} = page();
  const loading = installLoading(document, window);
  loading.open();
  const answer = window.fetch('/api/tasks');
  release();
  await answer;
  await delay(200);
  assert.equal(document.body.children[0].hidden, true);
  assert.equal(key().prevented, false);
});
