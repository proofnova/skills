import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import test from 'node:test';

test('every web module the app imports is in the app\'s served-file list', async () => {
  const desktop = await readFile(new URL('../desktop.mjs', import.meta.url), 'utf8');
  const listed = new Set([...desktop.slice(desktop.indexOf('const files=new Map('), desktop.indexOf(']);')).matchAll(/'([\w.-]+\.(?:mjs|js|css))'/gu)].map(match => match[1]));
  const web = new URL('../web/', import.meta.url);
  const missing = [];
  for (const name of await readdir(web)) {
    if (!/\.(?:mjs|js)$/u.test(name) || name === 'activation.js') continue;
    const source = await readFile(new URL(name, web), 'utf8');
    for (const [, imported] of source.matchAll(/(?:from|import\()\s*['"]\.\/([\w.-]+)['"]/gu))
      if (!listed.has(imported)) missing.push(`${name} → ${imported}`);
  }
  assert.deepEqual(missing, []);
});
