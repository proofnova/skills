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
  return {document, window, field, key, listeners, release: () => release()};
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
  // Uncovered once the screen has been drawn with the answer.
  await delay(80);
  assert.equal(sign.hidden, true);
  assert.ok(!document.body.attributes.has('aria-busy'));
  assert.equal(document.activeElement, field, 'the field gets focus back');
  assert.equal(key().prevented, false);
});

test('every screen change and every button\'s work is covered until answered (screens seen before too); polling never is', async () => {
  const {document, window, key, release, listeners} = page();
  const loading = installLoading(document, window);
  const sign = document.body.children[0];
  const load = async (url, init) => {
    const answer = window.fetch(url, init);
    await delay(200);
    const shown = !sign.hidden;
    release();
    await answer;
    await delay(80);
    return [shown, !sign.hidden];
  };
  loading.open();
  assert.deepEqual(await load('/api/tasks'), [true, false], 'covered while loading, uncovered once drawn');
  loading.open();
  assert.deepEqual(await load('/api/tasks'), [true, false], 'the same screen again is covered too');
  assert.deepEqual(await load('/api/local-changes/commit', {method: 'POST'}), [true, false]);
  assert.deepEqual(await load('/api/console/route', {method: 'POST'}), [true, false], 'sending to Codex is covered');
  // Polling of status and progress is never covered.
  for (const url of ['/api/work-agent/status', '/api/console/turn-progress', '/api/local-search/status', '/api/browser-view/frame'])
    assert.deepEqual(await load(url, {method: 'POST'}), [false, false], url);
  // hold(): covered until the work settles, e.g. Codex starting.
  let done;
  loading.hold(new Promise(resolve => { done = resolve; }));
  await delay(100);
  assert.equal(sign.hidden, false);
  assert.ok(key().prevented);
  done();
  await delay(80);
  assert.equal(sign.hidden, true);
  // A screen change (hashchange) covers the screen at once, and uncovers it once drawn when nothing is asked.
  listeners.find(item => item.type === 'hashchange').handler();
  assert.equal(sign.hidden, false);
  await delay(80);
  assert.equal(sign.hidden, true);
  assert.equal(key().prevented, false);
});

test('a quick answer is uncovered right away (the icon itself appears only after 150 ms, in the style sheet)', async () => {
  const {document, window, key, release} = page();
  const loading = installLoading(document, window);
  loading.open();
  const answer = window.fetch('/api/tasks');
  release();
  await answer;
  await delay(80);
  assert.equal(document.body.children[0].hidden, true);
  assert.equal(key().prevented, false);
});

test('an area (data-loading-scope, the command prompt window) is covered alone: the rest stays usable', async () => {
  const listeners = [], documentListeners = [];
  const element = (cls = '') => ({hidden: false, className: cls, attributes: new Map(), children: [], parent: null,
    setAttribute(name, value) { this.attributes.set(name, value); }, toggleAttribute(name, on) { if (on) this.attributes.set(name, ''); else this.attributes.delete(name); },
    append(...items) { for (const item of items) { item.parent = this; this.children.push(item); } },
    get isConnected() { return true; },
    contains(node) { for (let at = node; at; at = at.parent) if (at === this) return true; return false; },
    closest(selector) { for (let at = this; at; at = at.parent) { if (selector.includes('data-loading-scope') ? at.attributes.has('data-loading-scope') : at.button) return at; } return null; }});
  const body = element();
  const document = {body, activeElement: body, createElement: () => element(), addEventListener(type, handler) { documentListeners.push({type, handler}); }};
  let release;
  const window = {fetch: () => new Promise(resolve => { release = () => resolve(new Response('{}')); }),
    addEventListener(type, handler, options) { listeners.push({type, handler, options}); }, setTimeout, clearTimeout};
  const loading = installLoading(document, window);
  const whole = body.children[0];
  const panel = element('console-panel');
  panel.setAttribute('data-loading-scope', '');
  const send = element(); send.button = true; panel.append(send);
  const outside = element(); outside.button = true; body.append(panel, outside);
  const key = target => { const event = {target, prevented: false, preventDefault() { this.prevented = true; }, stopImmediatePropagation() {}}; for (const item of listeners.filter(entry => entry.type === 'keydown')) item.handler(event); return event.prevented; };
  await delay(3100); // past the first start's window
  // Sending (hold with the area): only the area is covered, and only keys inside it are held back.
  let done;
  loading.hold(new Promise(resolve => { done = resolve; }), panel);
  const cover = panel.children.find(child => String(child.className).includes('page-loading-area'));
  assert.equal(cover.hidden, false);
  assert.equal(whole.hidden, true, 'the window is not covered');
  assert.ok(panel.attributes.has('aria-busy') && !body.attributes.has('aria-busy'));
  assert.equal(key(send), true, 'a key in the area waits');
  assert.equal(key(outside), false, 'a key elsewhere works');
  done();
  await delay(80);
  assert.equal(cover.hidden, true);
  // A click in the area: the requests it starts cover the area, not the window.
  documentListeners.find(item => item.type === 'click').handler({target: send});
  const answer = window.fetch('/api/console/session');
  await delay(30);
  assert.equal(cover.hidden, false);
  assert.equal(whole.hidden, true);
  release(); await answer; await delay(80);
  assert.equal(cover.hidden, true);
  // A click elsewhere covers the window as before.
  documentListeners.find(item => item.type === 'click').handler({target: outside});
  const other = window.fetch('/api/tasks');
  await delay(30);
  assert.equal(whole.hidden, false);
  release(); await other; await delay(80);
  assert.equal(whole.hidden, true);
});
