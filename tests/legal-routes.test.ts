/**
 * Extensionless legal URLs serve the legal pages, not the SPA.
 *
 * Run with:
 *   npx tsx --test tests/legal-routes.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { mountProductionStatic } from '../server.ts';

function makeDist(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'linx-dist-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<title>LINX · Cleaning, connected</title>');
  fs.mkdirSync(path.join(dir, 'legal'));
  fs.writeFileSync(path.join(dir, 'legal', 'terms.html'), '<title>Terms of Service | LINX</title>');
  fs.writeFileSync(path.join(dir, 'legal', 'sms-opt-in.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  return dir;
}

async function withServer(fn: (base: string) => Promise<void>): Promise<void> {
  const dist = makeDist();
  const app = express();
  app.get('/api/public/ping', (_req, res) => res.json({ ok: true }));
  mountProductionStatic(app, dist);
  const server = app.listen(0);
  try {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
    fs.rmSync(dist, { recursive: true, force: true });
  }
}

test('/legal/terms and /legal/terms.html both serve the legal page', async () => {
  await withServer(async (base) => {
    for (const p of ['/legal/terms', '/legal/terms.html']) {
      const res = await fetch(`${base}${p}`);
      assert.equal(res.status, 200, p);
      assert.match(res.headers.get('content-type') || '', /text\/html/);
      assert.match(await res.text(), /Terms of Service \| LINX/, p);
    }
  });
});

test('legal assets and the SPA still work; unknown /api paths stay JSON 404', async () => {
  await withServer(async (base) => {
    const png = await fetch(`${base}/legal/sms-opt-in.png`);
    assert.equal(png.status, 200);
    assert.match(png.headers.get('content-type') || '', /image\/png/);

    const spa = await fetch(`${base}/hosts`);
    assert.equal(spa.status, 200);
    assert.match(await spa.text(), /Cleaning, connected/);

    const api = await fetch(`${base}/api/nope`);
    assert.equal(api.status, 404);
    assert.equal((await api.json()).code, 'NOT_FOUND');

    const real = await fetch(`${base}/api/public/ping`);
    assert.equal(real.status, 200);
  });
});
