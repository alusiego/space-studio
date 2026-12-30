import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, clientIp } from '../server.mjs';
import { newDesign, addItem } from '../public/design.js';

let server, base, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'space-studio-'));
  server = createApp({ dataDir: dir, writesPerMinute: 1000 });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });

const json = (method, path, body, headers = {}) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

test('pages and scripts are served with security headers', async () => {
  for (const [path, type] of [['/', 'text/html'], ['/planner', 'text/html'], ['/catalog', 'text/html'], ['/settings', 'text/html'], ['/planner.js', 'text/javascript'], ['/vendor/three.module.js', 'text/javascript'], ['/styles.css', 'text/css']]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.ok(res.headers.get('content-type').startsWith(type), path);
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('permissions-policy'), /camera=\(\)/);
  }
  assert.equal((await fetch(base + '/nope')).status, 404);
  assert.equal((await fetch(base + '/..%2fserver.mjs')).status, 404);
  assert.equal((await fetch(base + '/%2e%2e/package.json')).status, 404);
});

test('save, load, update with the key, refuse without it', async () => {
  const d = newDesign('nursery');
  addItem(d, 'crib');
  let res = await json('POST', '/api/designs', d);
  assert.equal(res.status, 201);
  const { id, key } = await res.json();
  assert.match(id, /^[a-z0-9]{10}$/);
  assert.ok(key.length > 20);

  res = await fetch(`${base}/api/designs/${id}`);
  const loaded = await res.json();
  assert.equal(loaded.design.items.length, 1);
  assert.equal(loaded.design.roomType, 'nursery');

  d.name = 'Baby room';
  res = await json('PUT', `/api/designs/${id}`, d);
  assert.equal(res.status, 403);
  res = await json('PUT', `/api/designs/${id}`, d, { 'X-Edit-Key': 'wrong-key-wrong-key-wrong' });
  assert.equal(res.status, 403);
  res = await json('PUT', `/api/designs/${id}`, d, { 'X-Edit-Key': key });
  assert.equal(res.status, 200);
  assert.equal((await (await fetch(`${base}/api/designs/${id}`)).json()).design.name, 'Baby room');

  // The key itself is never stored, only its hash.
  const files = await readdir(join(dir, 'designs'));
  const raw = await readFile(join(dir, 'designs', files[0]), 'utf8');
  assert.ok(!raw.includes(key));
});

test('bad input is refused', async () => {
  assert.equal((await json('POST', '/api/designs', { roomType: 'garage' })).status, 400);
  assert.equal((await fetch(base + '/api/designs', { method: 'POST', body: 'not json' })).status, 400);
  assert.equal((await fetch(base + '/api/designs', { method: 'POST', body: 'x'.repeat(300 * 1024) })).status, 413);
  assert.equal((await fetch(base + '/api/designs/../../etc')).status, 404);
  assert.equal((await fetch(base + '/api/designs/abcdefghij')).status, 404);
  const extra = newDesign('office');
  extra.evil = '<script>';
  const res = await json('POST', '/api/designs', extra);
  const { id } = await res.json();
  const stored = (await (await fetch(`${base}/api/designs/${id}`)).json()).design;
  assert.equal(stored.evil, undefined);
});

test('saving is rate limited', async () => {
  const app = createApp({ dataDir: dir, writesPerMinute: 2 });
  await new Promise(ok => app.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${app.address().port}/api/designs`;
  const post = () => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(newDesign('kitchen')) });
  assert.equal((await post()).status, 201);
  assert.equal((await post()).status, 201);
  assert.equal((await post()).status, 429);
  app.close();
});

test('the API as a whole is rate limited too', async () => {
  const app = createApp({ dataDir: dir, apiPerMinute: 3 });
  await new Promise(ok => app.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${app.address().port}/api/designs/abcdefghij`;
  for (let i = 0; i < 3; i++) assert.equal((await fetch(url)).status, 404);
  const r = await fetch(url);
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '60');
  app.close();
});

test('behind the proxy, the visitor address comes from the last X-Forwarded-For entry', () => {
  const req = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' } };
  assert.equal(clientIp(req), '127.0.0.1');
  process.env.TRUST_PROXY = '1';
  assert.equal(clientIp(req), '203.0.113.9');
  assert.equal(clientIp({ socket: { remoteAddress: '127.0.0.1' }, headers: {} }), '127.0.0.1');
  delete process.env.TRUST_PROXY;
});
