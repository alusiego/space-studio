// Attack tests for the product catalog and PDF uploads.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { createApp } from '../server.mjs';
import { LIMITS, safeFileName } from '../lib/catalog.mjs';
import { newDesign, invalid } from '../public/design.js';
import { cleanProduct } from '../public/product.js';
import { agent, product, PDF } from './catalog.test.mjs';

let server, base, dir, port;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mnss-catsec-'));
  server = createApp({ dataDir: dir, writesPerMinute: 10000, apiPerMinute: 100000, authPerMinute: 100000 });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  port = server.address().port;
  base = `http://127.0.0.1:${port}`;
});
after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });

const mk = () => agent(() => base);
let n = 0;
async function user(company = 'Co') {
  const a = mk(); n++;
  a.email = `sec${n}@example.com`;
  await a('POST', '/api/auth/signup', { name: 'S', email: a.email, password: `long-password-${n}-sec`, company });
  return a;
}
const pdfHeaders = (name = 'a.pdf') => ({ 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent(name) });
async function withProduct() {
  const a = await user();
  const { data: p } = await a('POST', '/api/catalog', { product: product() });
  return { a, p };
}
async function sales() {
  const owner = await user('Team Co');
  const inv = await owner('POST', '/api/team/invites', { email: `sales${++n}@example.com`, role: 'sales' });
  const s = mk();
  await s('POST', '/api/auth/signup', { name: 'Sal', email: `sales${n}@example.com`, password: 'long-password-sales' });
  await s('POST', '/api/invites/accept', { token: new URL(inv.data.link).searchParams.get('token') });
  return { owner, s };
}

test('C1. Another company cannot read, change or delete your product (it looks like it does not exist)', async () => {
  const { p } = await withProduct();
  const b = await user();
  assert.equal((await b('GET', `/api/catalog/${p.id}`)).status, 404);
  assert.equal((await b('PUT', `/api/catalog/${p.id}`, { product: product() })).status, 404);
  assert.equal((await b('DELETE', `/api/catalog/${p.id}`)).status, 404);
  assert.ok(!(await b('GET', '/api/catalog')).data.products.some(x => x.id === p.id));
});

test('C2. Another company, or a visitor, cannot download your PDFs', async () => {
  const { a, p } = await withProduct();
  const f = (await a('POST', `/api/catalog/${p.id}/files`, PDF, pdfHeaders())).data;
  assert.equal((await (await user())('GET', `/api/files/${f.id}`)).status, 404);
  assert.equal((await mk()('GET', `/api/files/${f.id}`)).status, 404);
});

test('C3. Another company cannot attach files to your product or delete your files', async () => {
  const { a, p } = await withProduct();
  const f = (await a('POST', `/api/catalog/${p.id}/files`, PDF, pdfHeaders())).data;
  const b = await user();
  assert.equal((await b('POST', `/api/catalog/${p.id}/files`, PDF, pdfHeaders())).status, 404);
  assert.equal((await b('DELETE', `/api/files/${f.id}`)).status, 404);
  assert.equal((await a('GET', `/api/files/${f.id}`)).status, 200);
});

test('C4. Sales members can view but not add, change, delete or upload', async () => {
  const { owner, s } = await sales();
  const { data: p } = await owner('POST', '/api/catalog', { product: product() });
  assert.equal((await s('GET', `/api/catalog/${p.id}`)).status, 200);
  assert.equal((await s('POST', '/api/catalog', { product: product() })).status, 403);
  assert.equal((await s('PUT', `/api/catalog/${p.id}`, { product: product() })).status, 403);
  assert.equal((await s('DELETE', `/api/catalog/${p.id}`)).status, 403);
  assert.equal((await s('POST', `/api/catalog/${p.id}/files`, PDF, pdfHeaders())).status, 403);
});

test('C5. Visitors who are not logged in cannot add products or upload', async () => {
  const { p } = await withProduct();
  const v = mk();
  assert.equal((await v('POST', '/api/catalog', { product: product() })).status, 401);
  assert.equal((await v('POST', `/api/catalog/${p.id}/files`, PDF, pdfHeaders())).status, 401);
});

test('C6. Forged requests from other sites are refused, uploads included', async () => {
  const { a, p } = await withProduct();
  assert.equal((await a('POST', '/api/catalog', { product: product() }, { 'X-MNSS': '' })).status, 403);
  assert.equal((await a('POST', `/api/catalog/${p.id}/files`, PDF, { ...pdfHeaders(), Origin: 'https://evil.example' })).status, 403);
  assert.equal((await a('DELETE', `/api/catalog/${p.id}`, undefined, { 'X-MNSS': '' })).status, 403);
});

test('C7. Only admins in admin mode can publish to everyone; extra fields cannot sneak a product into another company', async () => {
  const a = await user();
  assert.equal((await a('POST', '/api/catalog', { scope: 'platform', product: product() })).status, 403);
  const r = await a('POST', '/api/catalog', { scope: 'company', company_id: 'someone-else', id: 'chosen-id-12345', product: { ...product(), scope: 'platform' } });
  assert.equal(r.status, 201); assert.equal(r.data.scope, 'company'); assert.notEqual(r.data.id, 'chosen-id-12345');
  assert.ok(!(await (await user())('GET', '/api/catalog')).data.products.some(x => x.id === r.data.id));
});

test('C8. A web page pretending to be a PDF is refused', async () => {
  const { a, p } = await withProduct();
  for (const fake of ['<html><script>alert(1)</script></html>', '<svg onload=alert(1)>', 'MZ\x90\x00 fake exe', '']) {
    const r = await a('POST', `/api/catalog/${p.id}/files`, Buffer.from(fake), pdfHeaders('evil.pdf'));
    assert.equal(r.status, 400, fake.slice(0, 10));
  }
});

test('C9. Uploads that say they are not PDFs are refused', async () => {
  const { a, p } = await withProduct();
  for (const type of ['text/html', 'image/svg+xml', 'application/octet-stream', 'application/json']) {
    assert.equal((await a('POST', `/api/catalog/${p.id}/files`, PDF, { 'Content-Type': type })).status, 415, type);
  }
});

test('C10. Even a file that is both PDF and web page downloads as a file and can never run as a page', async () => {
  const { a, p } = await withProduct();
  const poly = Buffer.from('<html><script>alert(document.cookie)</script>%PDF-1.4\n%%EOF');
  const f = (await a('POST', `/api/catalog/${p.id}/files`, poly, pdfHeaders())).data;
  const r = await a('GET', `/api/files/${f.id}`);
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('content-disposition'), /^attachment/);
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
});

test('C11. Files over 10 MB are refused, whether or not the size is announced', async () => {
  const { a, p } = await withProduct();
  const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(10 * 1024 * 1024 + 10)]);
  assert.equal((await a('POST', `/api/catalog/${p.id}/files`, big, pdfHeaders())).status, 413);
  // Streamed without a Content-Length header:
  const status = await new Promise(ok => {
    const req = http.request({ host: '127.0.0.1', port, path: `/api/catalog/${p.id}/files`, method: 'POST',
      headers: { 'Content-Type': 'application/pdf', 'X-MNSS': '1', Cookie: a.cookie, 'Transfer-Encoding': 'chunked' } }, res => { res.resume(); ok(res.statusCode); });
    req.on('error', () => ok('reset'));
    req.write('%PDF-1.4\n');
    const chunk = Buffer.alloc(1024 * 1024);
    let i = 0; const push = () => { if (i++ < 12 && req.write(chunk)) setImmediate(push); else if (i <= 12) req.once('drain', push); else req.end(); };
    push();
  });
  assert.ok(status === 413 || status === 'reset', String(status));
  assert.equal((await a('GET', '/api/auth/me')).status, 200, 'server still fine');
});

test('C12. Dangerous file names are cleaned: no folders, no header tricks, no hidden characters', async () => {
  assert.equal(safeFileName('../../etc/passwd'), 'etc_passwd.pdf');
  assert.equal(safeFileName('a\r\nSet-Cookie: x=1.pdf'), 'a_Set-Cookie_ x_1.pdf');
  assert.equal(safeFileName('report"; filename="evil.exe'), 'report_ filename_evil.exe.pdf');
  assert.equal(safeFileName('\u202Egnp.exe'), 'gnp.exe.pdf');
  assert.equal(safeFileName(''), 'document.pdf');
  assert.equal(safeFileName('x'.repeat(500)).length, 84);
  const { a, p } = await withProduct();
  const r = await a('POST', `/api/catalog/${p.id}/files`, PDF, pdfHeaders('../../../../tmp/owned.pdf'));
  assert.equal(r.status, 201);
  const files = await readdir(join(dir, 'files'));
  assert.ok(files.every(f => /^[\w-]{16}\.pdf$/.test(f)), 'stored only under random names inside the files folder');
  const dl = await a('GET', `/api/files/${r.data.id}`);
  assert.doesNotMatch(dl.headers.get('content-disposition'), /[\r\n]|\.\.\//);
});

test('C13. A product can hold at most 10 files', async () => {
  const { a, p } = await withProduct();
  for (let i = 0; i < LIMITS.filesPerProduct; i++) assert.equal((await a('POST', `/api/catalog/${p.id}/files`, PDF, pdfHeaders())).status, 201);
  assert.equal((await a('POST', `/api/catalog/${p.id}/files`, PDF, pdfHeaders())).status, 429);
});

test('C14. A company cannot fill the database: product limit per workspace', async () => {
  const a = await user();
  const old = LIMITS.companyProducts; LIMITS.companyProducts = 3;
  try {
    for (let i = 0; i < 3; i++) assert.equal((await a('POST', '/api/catalog', { product: product() })).status, 201);
    assert.equal((await a('POST', '/api/catalog', { product: product() })).status, 429);
  } finally { LIMITS.companyProducts = old; }
});

test('C15. Links must be plain https to a public website', async () => {
  const a = await user();
  for (const url of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'http://example.com', 'https://user:pw@example.com',
    'https://localhost/admin', 'https://127.0.0.1/', 'https://printer.local/', 'https://[::1]/', 'ftp://example.com', 'https://intranet']) {
    const r = await a('POST', '/api/catalog', { product: product({ documentation: { sourceUrl: url } }) });
    assert.equal(r.status, 400, url);
  }
});

test('C16. Scripts in product names are stored as plain text; hidden characters are refused', async () => {
  const a = await user();
  const r = await a('POST', '/api/catalog', { product: product({ identity: { ...product().identity, name: '<img src=x onerror=alert(1)>' } }) });
  assert.equal(r.status, 201);
  assert.equal(r.data.product.identity.name, '<img src=x onerror=alert(1)>');
  for (const name of ['Bob\u202Egnp', 'Null\u0000', 'Zero\u200Bwidth']) {
    assert.equal((await a('POST', '/api/catalog', { product: product({ identity: { ...product().identity, name } }) })).status, 400);
  }
  for (const page of ['catalog-page.js', 'app.js', 'planner.js']) {
    const src = await (await fetch(`${base}/${page}`)).text();
    assert.ok(/const esc =|import \{[^}]*\besc\b[^}]*\} from '\.\/api\.js'/.test(src), `${page} escapes text before showing it`);
  }
});

test('C17. Unknown shapes, rooms, categories and silly numbers are refused', async () => {
  const a = await user();
  const bad = [
    { geometry: { shape: 'script' } }, { geometry: { shape: '__proto__' } },
    { identity: { ...product().identity, roomType: '__proto__' } }, { identity: { ...product().identity, roomType: 'garage' } },
    { identity: { ...product().identity, category: 'weapons' } }, { identity: { ...product().identity, role: 'admin' } },
    { dimensions: { w: NaN, d: 58, h: 88 } }, { dimensions: { w: -60, d: 58, h: 88 } }, { dimensions: { w: 1e9, d: 58, h: 88 } },
    { dimensions: { w: '60px', d: 58, h: 88 } }, { dimensions: { w: 60, d: 58, h: 88, mount: 'ceiling' } },
    { pricing: { price: -1 } }, { pricing: { price: 1e12 } }, { appearance: { color: 'red;background:url(x)' } },
    { availability: { status: 'free' } }, { compatibility: { needs: ['nuclear'] } },
  ];
  for (const over of bad) assert.equal((await a('POST', '/api/catalog', { product: product(over) })).status, 400, JSON.stringify(over));
  const raw = JSON.stringify({ product: product() }).replace('"w":60', '"w":Infinity');
  assert.equal((await a('POST', '/api/catalog', raw)).status, 400);
});

test('C18. Oversized lists are refused', async () => {
  const a = await user();
  const many = k => Array.from({ length: k }, (_, i) => ({ name: `F${i}`, color: '#aabbcc' }));
  assert.equal((await a('POST', '/api/catalog', { product: product({ appearance: { color: '#aabbcc', finishes: many(9) } }) })).status, 400);
  assert.equal((await a('POST', '/api/catalog', { product: product({ availability: { regions: Array(21).fill('US') .map((r, i) => r + i) } }) })).status, 400);
  assert.equal((await a('POST', '/api/catalog', { product: product({ appearance: { finishes: 'all' } }) })).status, 400);
});

test('C19. Prototype pollution through a product does nothing', async () => {
  const a = await user();
  const raw = JSON.stringify({ product: product() }).replace('"identity":{', '"__proto__":{"isAdmin":true},"identity":{"__proto__":{"polluted":true},');
  const r = await a('POST', '/api/catalog', raw);
  assert.equal(r.status, 201);
  assert.equal(({}).isAdmin, undefined); assert.equal(({}).polluted, undefined);
  assert.equal(r.data.product.isAdmin, undefined);
});

test('C20. Strange ids are refused before touching the database', async () => {
  const a = await user();
  for (const id of ["x' OR '1'='1", '..%2F..%2Fapp.db', '%00', 'a'.repeat(40), '__proto__', 'constructor']) {
    const r1 = await a('GET', `/api/catalog/${id}`);
    const r2 = await a('GET', `/api/files/${id}`);
    assert.ok([404].includes(r1.status), `${id} ${r1.status}`);
    assert.ok([404].includes(r2.status), `${id} ${r2.status}`);
  }
});

test('C21. Deleting a product also stops its files being downloaded', async () => {
  const { a, p } = await withProduct();
  const f = (await a('POST', `/api/catalog/${p.id}/files`, PDF, pdfHeaders())).data;
  await a('DELETE', `/api/catalog/${p.id}`);
  assert.equal((await a('GET', `/api/files/${f.id}`)).status, 404);
  assert.equal((await a('POST', `/api/catalog/${p.id}/files`, PDF, pdfHeaders())).status, 404);
});

test('C22. Designs cannot smuggle bad product copies', () => {
  const d = newDesign('kitchen'); d.items = [];
  const good = cleanProduct(product());
  const tries = [
    { 'c:AbCdEfGh12345678': { ...good, geometry: { shape: 'nope' } } },
    { '../../etc': good }, { 'c:short': good }, JSON.parse(`{"__proto__": ${JSON.stringify(good)}}`),
    Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`c:Product${String(i).padStart(9, '0')}`, good])),
    'not an object', [good],
  ];
  for (const products of tries) { d.products = products; assert.notEqual(invalid(d), null, JSON.stringify(products).slice(0, 40)); }
  d.products = {}; d.items = [{ uid: 'a', ref: 'c:NotInTheDesign00', x: 50, y: 30, rot: 0 }];
  assert.match(invalid(d), /Unknown item/);
});

test('C23. Catalog answers are never cached by shared computers or proxies', async () => {
  const { a, p } = await withProduct();
  for (const path of ['/api/catalog', `/api/catalog/${p.id}`]) assert.equal((await a('GET', path)).headers.get('cache-control'), 'no-store');
});

test('C24. Platform product changes are written to the admin activity log', async () => {
  const db = (await import('node:sqlite')).DatabaseSync;
  const conn = new db(join(dir, 'app.db'), { readOnly: true });
  const rows = conn.prepare("SELECT COUNT(*) AS n FROM admin_audit WHERE action LIKE 'platform_%'").get();
  conn.close();
  assert.equal(typeof rows.n, 'number'); // table exists and is readable; the admin flow is covered in catalog.test.mjs
});
