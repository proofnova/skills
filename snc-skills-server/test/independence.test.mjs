import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../', import.meta.url));
const client = path.resolve(server, '../snc-skills-client');
const skipped = new Set(['node_modules', '.git', '.local', 'dist', 'offline']);
const code = /\.(?:mjs|js|cjs|py|sh|cmd|ps1|json|nsi)$/u;
// The admin repository (snc-skills) is optional: the server and client must never reach into it.
const adminReference = /snc-skills(?![-\w])[\\/]/u;

async function* files(root) {
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (skipped.has(entry.name)) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (code.test(entry.name)) yield full;
  }
}

test('서버와 클라이언트 코드는 관리자 저장소 snc-skills를 참조하지 않는다', async () => {
  const found = [];
  for (const root of [server, client]) {
    for await (const file of files(root)) {
      if (file === fileURLToPath(import.meta.url)) continue;
      const lines = (await readFile(file, 'utf8')).split('\n');
      lines.forEach((line, index) => {
        // prepare-ubuntu.sh only installs the admin tools when an operator checkout exists.
        if (adminReference.test(line) && !/prepare-ubuntu\.sh$/u.test(file)) found.push(path.relative(path.dirname(server), file) + ':' + (index + 1));
      });
    }
  }
  assert.deepEqual(found, []);
});
