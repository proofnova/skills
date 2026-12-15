import assert from 'node:assert/strict';
import test from 'node:test';
import {createPromptHistory,historyKey} from '../web/prompt-history.mjs';

const memory = () => { const map = new Map(); return {getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value)}; };

test('↑ goes back through the instructions sent, ↓ forward, and past the newest the text being written comes back', () => {
  const storage = memory();
  const history = createPromptHistory(storage);
  for (const text of ['첫 번째', '두 번째', '  ', '세 번째']) history.add(text);
  assert.deepEqual(history.items, ['첫 번째', '두 번째', '세 번째'], 'blank ones are not kept');
  assert.equal(history.move(1, '쓰는 중'), null, '↓ with nothing recalled leaves the key alone');
  assert.equal(history.move(-1, '쓰는 중'), '세 번째');
  assert.equal(history.move(-1, '세 번째'), '두 번째');
  assert.equal(history.move(-1, '두 번째'), '첫 번째');
  assert.equal(history.move(-1, '첫 번째'), null, 'the oldest stays');
  assert.equal(history.move(1, '첫 번째'), '두 번째');
  assert.equal(history.move(1, '두 번째'), '세 번째');
  assert.equal(history.move(1, '세 번째'), '쓰는 중', 'the text being written before ↑ comes back');
  assert.equal(history.browsing, false);
  // Sending one again moves it to the end; it is kept for the next start.
  history.add('첫 번째');
  assert.deepEqual(createPromptHistory(storage).items, ['두 번째', '세 번째', '첫 번째']);
  // Typing in a recalled one makes it the text being written.
  assert.equal(history.move(-1, ''), '첫 번째');
  history.edited();
  assert.equal(history.move(-1, '첫 번째 고침'), '첫 번째');
  assert.equal(history.move(1, '첫 번째'), '첫 번째 고침');
});

test('only the latest 200 are kept, and broken storage does not stop the prompt', () => {
  const storage = memory();
  const history = createPromptHistory(storage);
  for (let index = 0; index < 230; index++) history.add(`명령 ${index}`);
  assert.equal(history.items.length, 200);
  assert.equal(history.items[0], '명령 30');
  const broken = createPromptHistory({getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }});
  broken.add('그래도 됩니다');
  assert.equal(broken.move(-1, ''), '그래도 됩니다');
  storage.setItem('snc.console.promptHistory', '{not json');
  assert.deepEqual(createPromptHistory(storage).items, []);
});

test('the arrows move through the history only from the first line (↑) or the last line (↓), with no modifier or selection', () => {
  const area = (value, start, end = start) => ({value, selectionStart: start, selectionEnd: end});
  const key = (name, extra = {}) => ({key: name, ...extra});
  assert.equal(historyKey(key('ArrowUp'), area('한 줄', 2)), -1);
  assert.equal(historyKey(key('ArrowDown'), area('한 줄', 2)), 1);
  assert.equal(historyKey(key('ArrowUp'), area('첫 줄\n둘째 줄', 7)), 0, 'on the second line ↑ moves the caret up');
  assert.equal(historyKey(key('ArrowUp'), area('첫 줄\n둘째 줄', 1)), -1);
  assert.equal(historyKey(key('ArrowDown'), area('첫 줄\n둘째 줄', 1)), 0, 'on the first of two lines ↓ moves the caret down');
  assert.equal(historyKey(key('ArrowDown'), area('첫 줄\n둘째 줄', 8)), 1);
  assert.equal(historyKey(key('ArrowUp', {shiftKey: true}), area('a', 0)), 0);
  assert.equal(historyKey(key('ArrowUp', {ctrlKey: true}), area('a', 0)), 0);
  assert.equal(historyKey(key('ArrowUp'), area('abc', 0, 2)), 0, 'a selection is left alone');
  assert.equal(historyKey(key('ArrowLeft'), area('a', 0)), 0);
});
