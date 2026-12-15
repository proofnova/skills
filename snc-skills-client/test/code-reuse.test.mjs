import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {codeKey, copiedCode, copiedNote, exportsOf, helperIndex, isSource} from '../code-reuse.mjs';
import {addedLines} from '../work-agent.mjs';

async function project(files) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'reuse-'));
  for (const [name, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), {recursive: true});
    await writeFile(path.join(root, name), body);
  }
  return root;
}

const email = "  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(value)) throw new Error('이메일 형식이 올바르지 않습니다');\n";

test('exportsOf reads JS, Python and Go exports with the comment above', () => {
  const js = exportsOf('src/a.js', "// 금액 표시\n// 두 번째 줄\nexport function formatWon(value, unit = '원') {}\nexport const sum = (a, b) => a + b;\nexport class Cart {}\nfunction local() {}\nexport {local as helper};\n");
  assert.deepEqual(js.map(item => [item.name, item.params, item.note]), [['formatWon', 'value, unit', '금액 표시'], ['sum', 'a, b', ''], ['Cart', null, ''], ['helper', '', '']]);
  const py = exportsOf('shop/utils.py', 'def parse_amount(text):\n    """금액을 정수로."""\n    return 1\n\ndef _private():\n    pass\n');
  assert.deepEqual(py.map(item => [item.name, item.note]), [['parse_amount', '금액을 정수로.']]);
  assert.deepEqual(exportsOf('x.go', 'func Parse(s string) int {\nfunc local() {}\n').map(item => item.name), ['Parse']);
});

test('isSource leaves out tests, configs and vendored files', () => {
  assert.equal(isSource('src/format.js'), true);
  assert.equal(isSource('test/format.test.js'), false);
  assert.equal(isSource('src/format.spec.ts'), false);
  assert.equal(isSource('tests/test_utils.py'), false);
  assert.equal(isSource('vite.config.js'), false);
  assert.equal(isSource('README.md'), false);
});

test('helperIndex lists shared folders first within the budget', async () => {
  const root = await project({'src/app.js': 'export function start() {}\n', 'src/utils/money.js': '// 원 단위 표시\nexport function formatWon(value) {}\n', 'test/app.test.js': 'export function helper() {}\n'});
  try {
    const index = await helperIndex(root, ['src/app.js', 'src/utils/money.js', 'test/app.test.js']);
    assert.equal(index, 'src/utils/money.js: formatWon(value) — 원 단위 표시\nsrc/app.js: start()');
    assert.match(await helperIndex(root, ['src/app.js', 'src/utils/money.js'], {budget: 50}), /그 밖에 1개 파일/u);
  } finally { await rm(root, {recursive: true, force: true}); }
});

test('codeKey matches the same logic under other local names', () => {
  assert.equal(codeKey('  const value = String(email ?? "").trim().toLowerCase();'), codeKey('const next = String(input ?? "").trim().toLowerCase();'));
  assert.equal(codeKey("import {a} from './a.js';"), '');
  assert.equal(codeKey('}'), '');
});

test('copiedCode reports added code that exists elsewhere, and nothing for reuse', async () => {
  const root = await project({
    'src/signup.js': `export function signup(email) {\n  const value = String(email ?? '').trim().toLowerCase();\n${email}  return value;\n}\n`,
    'src/reset.js': `export function reset(input) {\n  const clean = String(input ?? '').trim().toLowerCase();\n${email.replace('value', 'clean')}  return clean;\n}\n`,
    'src/ok.js': "import {signup} from './signup.js';\nexport const ok = email => signup(email);\n",
  });
  const files = ['src/signup.js', 'src/reset.js', 'src/ok.js'];
  try {
    const found = await copiedCode(root, files, [{path: 'src/reset.js', added: null}]);
    assert.deepEqual(found, [{file: 'src/reset.js', lines: [2, 3], other: 'src/signup.js', otherLines: [2, 3]}]);
    assert.match(copiedNote(found), /src\/reset\.js:2-3 ↔ src\/signup\.js:2-3/u);
    // Only the lines a change added count: an edit elsewhere in the file reports nothing.
    assert.deepEqual(await copiedCode(root, files, [{path: 'src/reset.js', added: new Set([4])}]), []);
    assert.deepEqual(await copiedCode(root, files, [{path: 'src/ok.js', added: null}]), []);
    assert.equal(copiedNote([]), '');
  } finally { await rm(root, {recursive: true, force: true}); }
});

test('addedLines finds the lines a change added', () => {
  assert.deepEqual([...addedLines('a\nb\nc\n', 'a\nx\nb\nc\nx\n')], [2, 5]);
  assert.deepEqual([...addedLines('a\na\n', 'a\na\na\n')], [3]);
});
