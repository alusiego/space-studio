import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createApp } from '../server.mjs';
import { cleanProduct, toItem, fromBuiltIn } from '../public/product.js';
import { newDesign, addItem, invalid, cleanDesign, checks, spec } from '../public/design.js';
import { ROOMS } from '../public/catalog.js';

export const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
export const product = (over = {}) => ({
  identity: { name: 'Shaker base 60', brand: 'Acme', model: 'SB60', sku: 'A-1', category: 'cabinets', roomType: 'kitchen', description: 'Solid oak.' },
  dimensions: { w: 60, d: 58, h: 88, mount: 'wall' },
  appearance: { color: '#2f4f4f', finishes: [{ name: 'Sage', color: '#9cae9b' }] },
  material: { body: 'Birch ply', front: 'Oak', top: 'Quartz' },
  geometry: { shape: 'cabinet' },
  pricing: { price: 489.5, note: 'Each' },
  availability: { status: 'made-to-order', leadTimeWeeks: 6, regions: ['US'] },
  compatibility: { needs: [], clearanceFront: 90, fitsWith: 'Shaker wall 60' },
  documentation: { sourceUrl: 'https://example.com/sb60' },
  ...over,
});

let server, base, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mnss-cat-'));
  server = createApp({ dataDir: dir, writesPerMinute: 1000, apiPerMinute: 100000, authPerMinute: 100000 });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });

export function agent(baseUrl = () => base) {
  let cookie = '';
  const call = async (method, path, body, headers = {}) => {
    const raw = Buffer.isBuffer(body);
    const res = await fetch(baseUrl() + path, {
      method, redirect: 'manual',
      headers: { ...(raw ? {} : { 'Content-Type': 'application/json' }), 'X-MNSS': '1', ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : raw || typeof body === 'string' ? body : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json().catch(() => null) : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  };
  Object.defineProperty(call, 'cookie', { get: () => cookie, set: v => { cookie = v; } });
  return call;
}
let n = 0;
async function user(company = 'Acme Kitchens') {
  const a = agent(); n++;
  a.email = `cat${n}@example.com`; a.password = `long-password-${n}-cat`;
  assert.equal((await a('POST', '/api/auth/signup', { name: 'C', email: a.email, password: a.password, company })).status, 201);
  return a;
}

test('product rules keep known fields and tidy values', () => {
  const p = cleanProduct({ ...product(), extra: 1, identity: { ...product().identity, hacker: true } });
  assert.equal(p.identity.hacker, undefined); assert.equal(p.extra, undefined);
  assert.equal(p.pricing.currency, 'USD');
  assert.equal(cleanProduct(product({ dimensions: { w: '60', d: 58, h: 88, mount: 'worktop' } })).dimensions.lift, 92);
  const item = toItem('c:abcdefgh12', p);
  assert.equal(item.name, 'Acme Shaker base 60'); assert.equal(item.wall, true); assert.equal(item.price, 489.5);
  for (const [k, r] of Object.entries(ROOMS)) for (const it of r.items) assert.doesNotThrow(() => cleanProduct(fromBuiltIn(it, k)), it.ref);
});

test('a company adds, edits, lists and removes its own products', async () => {
  const a = await user();
  const c = await a('POST', '/api/catalog', { product: product() });
  assert.equal(c.status, 201); assert.equal(c.data.scope, 'company'); assert.equal(c.data.canEdit, true);
  assert.match(c.data.ref, /^c:/);
  const e = await a('PUT', `/api/catalog/${c.data.id}`, { product: product({ pricing: { price: 500 } }) });
  assert.equal(e.data.product.pricing.price, 500);
  const l = await a('GET', '/api/catalog?room=kitchen');
  assert.equal(l.data.products.length, 1);
  assert.equal((await a('GET', '/api/catalog?room=bathroom')).data.products.length, 0);
  assert.equal((await a('DELETE', `/api/catalog/${c.data.id}`)).status, 200);
  assert.equal((await a('GET', '/api/catalog')).data.products.length, 0);
});

test('PDF documents upload, list, download and delete', async () => {
  const a = await user();
  const { data: p } = await a('POST', '/api/catalog', { product: product() });
  const up = await a('POST', `/api/catalog/${p.id}/files`, PDF, { 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent('Spec sheet 2026.pdf') });
  assert.equal(up.status, 201); assert.equal(up.data.name, 'Spec sheet 2026.pdf');
  const got = await a('GET', `/api/catalog/${p.id}`);
  assert.equal(got.data.files.length, 1);
  const dl = await a('GET', `/api/files/${up.data.id}`);
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-type'), 'application/pdf');
  assert.match(dl.headers.get('content-disposition'), /^attachment;/);
  assert.match(dl.headers.get('content-security-policy'), /sandbox/);
  assert.deepEqual(dl.data, PDF);
  assert.equal((await a('DELETE', `/api/files/${up.data.id}`)).status, 200);
  assert.equal((await a('GET', `/api/files/${up.data.id}`)).status, 404);
});

test('platform products: only admins in admin mode publish them, and everyone sees them', async () => {
  const boss = await user('Platform Co');
  assert.equal((await boss('POST', '/api/catalog', { scope: 'platform', product: product() })).status, 403);
  execFileSync(process.execPath, ['--no-warnings', 'scripts/make-admin.mjs', boss.email], { env: { ...process.env, DATA_DIR: dir } });
  await boss('POST', '/api/admin/enter', { password: boss.password });
  const c = await boss('POST', '/api/catalog', { scope: 'platform', product: product({ identity: { ...product().identity, name: 'Everyone fridge' } }) });
  assert.equal(c.status, 201); assert.equal(c.data.scope, 'platform');
  const other = await user('Someone else');
  const seen = (await other('GET', '/api/catalog')).data.products;
  assert.ok(seen.some(x => x.id === c.data.id && !x.canEdit));
  const anon = (await agent()('GET', '/api/catalog')).data.products;
  assert.ok(anon.some(x => x.id === c.data.id), 'visitors see platform products');
  assert.equal((await other('PUT', `/api/catalog/${c.data.id}`, { product: product() })).status, 403);
  const log = (await boss('GET', '/api/admin/audit')).data.audit;
  assert.ok(log.some(r => r.action === 'platform_product_add'));
});

test('designs carry a checked copy of custom products and draw them', () => {
  const d = newDesign('kitchen'); d.items = [];
  d.products = { 'c:AbCdEfGh12345678': cleanProduct(product()) };
  const it = addItem(d, 'c:AbCdEfGh12345678', { x: 100, y: 1 });
  assert.equal(spec(d, it).name, 'Acme Shaker base 60');
  assert.equal(invalid(d), null);
  const c = cleanDesign(d);
  assert.ok(c.products['c:AbCdEfGh12345678']);
  assert.ok(Array.isArray(checks(d)));
  // A product nobody uses is dropped when saving.
  d.products['c:Unused0000000000'] = cleanProduct(product());
  assert.equal(Object.keys(cleanDesign(d).products).length, 1);
});

test('projects using custom products save and load', async () => {
  const a = await user();
  const { data: p } = await a('POST', '/api/catalog', { product: product() });
  const d = newDesign('kitchen'); d.items = [];
  d.products = { [p.ref]: p.product };
  addItem(d, p.ref, { x: 100, y: 1 });
  const r = await a('POST', '/api/projects', { design: d, mode: 'blank' });
  assert.equal(r.status, 201);
  assert.equal(r.data.design.products[p.ref].identity.name, 'Shaker base 60');
});
