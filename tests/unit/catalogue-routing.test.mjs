import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('shop build routes product requests only when the catalogue is enabled', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'mobdeals-routing-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, 'dist'));
  const manifest = join(cwd, 'dist/_routes.json');
  await writeFile(manifest, await readFile(new URL('../../public/_routes.json', import.meta.url)));
  const run = flag => execFileSync(process.execPath, [
    fileURLToPath(new URL('../../scripts/enable-catalogue.mjs', import.meta.url)), '--if-enabled'
  ], { cwd, env: { CATALOGUE_ENABLED: flag } });
  run('false');
  assert.deepEqual(JSON.parse(await readFile(manifest, 'utf8')).include, ['/api/*']);
  await writeFile(join(cwd, 'dist/catalogue-item.html'), '<h1>MD_ITEM_NAME</h1>');
  run('true');
  run('true');
  assert.deepEqual(JSON.parse(await readFile(manifest, 'utf8')), {
    version: 1, include: ['/api/*', '/products/*'], exclude: []
  });
});
