import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = file => readFileSync(path.join(root, file), 'utf8');

// Every module the app loads (desktop.mjs and what it imports, at the app's top level) is in each package, so an
// installed app never fails at start with a missing module.
test('packaging lists every top-level module the app imports', () => {
  const seen = new Set();
  const queue = ['desktop.mjs'];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const match of read(file).matchAll(/(?:import|from|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/gu)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1]));
      if (!target.includes('/')) queue.push(target);
    }
  }
  const modules = [...seen, 'codex-instructions.md'];
  const files = JSON.parse(read('package.json')).files;
  const deb = read('packaging/deb_from_zip.py');
  const build = read('packaging/build.sh');
  for (const name of modules) {
    assert.ok(files.includes(name), `package.json files: ${name}`);
    assert.ok(deb.includes(`"${name}"`), `deb_from_zip.py APP_FILES: ${name}`);
    assert.ok(build.includes(`/${name}"`), `build.sh: ${name}`);
  }
});
