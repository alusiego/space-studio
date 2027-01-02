// Attack tests for the new Add / Room / Style tools, the background fix worker, on-demand 3D drawing
// and the file fingerprints (ETags) that make repeat visits fast.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import { createApp } from '../server.mjs';
import { groupOf, grouped, GROUP_ORDER } from '../public/groups.js';
import { ROOMS, itemsFor } from '../public/catalog.js';

let server, base, dir, port;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mnss-tools-'));
  server = createApp({ dataDir: dir, writesPerMinute: 1000, apiPerMinute: 100000, authPerMinute: 100000 });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  port = server.address().port; base = `http://127.0.0.1:${port}`;
});
after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });
const src = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const raw = path => new Promise(ok => {
  const s = net.connect(port, '127.0.0.1', () => s.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
  let out = ''; s.on('data', d => { out += d; }); s.on('end', () => ok(out)); s.on('error', () => ok(out));
});

// ---- Groups and the Add steps ----
test('T1. Every catalog item lands in exactly one known group, in every room', () => {
  for (const r in ROOMS) for (const it of itemsFor(r)) assert.ok(GROUP_ORDER.includes(groupOf(it, undefined, r)), `${r}/${it.ref}`);
});
test('T2. Junk items never crash grouping', () => {
  for (const junk of [null, undefined, {}, { shape: 5 }, { shape: '__proto__' }, { shape: { toString: null } }, { lift: 'x', wall: 1, shape: 'cabinet' }])
    assert.ok(GROUP_ORDER.includes(groupOf(junk, undefined, 'kitchen')));
});
test('T3. A company product called "__proto__" or "constructor" is still just a product', () => {
  const g = grouped([{ item: { ref: 'custom:1', name: '__proto__', shape: 'constructor' }, source: 'company' }, { item: { ref: 'x', name: 'constructor', shape: '__proto__' } }], 'kitchen');
  assert.equal(g[0][0], 'Your catalog'); assert.equal(({}).length, undefined);
});
test('T4. A product cannot pretend to be a group by its name', () => {
  assert.equal(groupOf({ name: 'Your catalog', shape: 'cabinet' }, undefined, 'office'), 'Storage');
});
test('T5. Group, item and card text is escaped on the page (names come from companies)', () => {
  const p = src('planner.js');
  assert.match(p, /<option value="\$\{esc\(g\)\}"[^`]*>\$\{esc\(g\)\}/);
  assert.match(p, /<option value="\$\{esc\(i\.ref\)\}"[^`]*>\$\{esc\(i\.name\)\}/);
  assert.match(p, /<span class="nm">\$\{esc\(it\.name\)\}<\/span>/);
  assert.match(p, /\$\{it\.note \? `<br><span class="sz">\$\{esc\(it\.note\)\}/);
});
test('T6. Only a real finish can be set when adding (no made-up or hidden names)', () => {
  assert.match(src('planner.js'), /Object\.prototype\.hasOwnProperty\.call\(FINISHES, f\) \? f : ''/);
});
test('T7. Adding an item that is not in this room shows a message instead of breaking the page', () => {
  assert.match(src('planner.js'), /try \{ it = addItem\(design, ref\); \} catch \{ toast\('That item is not available in this room\.'\); return; \}/);
});
test('T8. Search results are capped so a huge catalog cannot freeze the list', () => {
  assert.match(src('planner.js'), /\.slice\(0, 40\)/);
});
test('T9. Tabs work with the keyboard and screen readers (roles, selected state, arrow keys)', () => {
  const h = src('planner.html');
  assert.equal((h.match(/role="tab"/g) || []).length, 3);
  assert.equal((h.match(/role="tabpanel"/g) || []).length, 3);
  assert.match(src('planner.js'), /e\.key === 'ArrowRight'/);
});
test('T10. Every old control still exists after the move into tabs', () => {
  const h = src('planner.html');
  for (const id of ['room-w', 'room-d', 'room-h', 'wall-color', 'floor', 'fin-worktop', 'fin-handles', 'fin-backsplash', 'fin-appliances', 'extras', 'search', 'catalog', 'checks', 'estimate', 'electric'])
    assert.match(h, new RegExp(`id="${id}"`), id);
});

// ---- Background fix worker ----
test('T11. The worker ignores junk messages and answers with nothing useful', async () => {
  let sent = [];
  globalThis.self = { postMessage: m => sent.push(m) };
  await import('../public/fix-worker.js?t=' + Date.now());
  for (const junk of [null, 5, 'x', {}, { id: 1, design: null }, { id: 2, design: { items: 'no' } }, { id: 3, design: { __proto__: { items: [] } } }]) self.onmessage({ data: junk });
  assert.ok(sent.every(m => m.options === null || Array.isArray(m.options)));
  assert.ok(sent.filter(m => m.id === 2 || m.id === 1).every(m => m.options === null || m.options.length === 0));
  delete globalThis.self;
});
test('T12. The page only uses worker answers for the latest question (old or fake answers are dropped)', () => {
  assert.match(src('planner.js'), /if \(data\?\.id !== job \|\| job !== optionsJob \|\| !Array\.isArray\(data\.options\)\) return;/);
});
test('T13. Worker option labels are escaped before showing', () => {
  assert.match(src('planner.js'), /data-opt="\$\{i\}:\$\{j\}">\$\{esc\(o\.label\)\}/);
});
test('T14. The worker loads only from our own site (no outside scripts)', () => {
  assert.match(src('planner.js'), /new Worker\('\.\/fix-worker\.js'/);
  assert.doesNotMatch(src('fix-worker.js'), /importScripts|fetch\(|https?:/);
});
test('T15. Units sent to the worker are limited to cm or inches', () => {
  assert.match(src('fix-worker.js'), /settings\?\.units === 'in' \? 'in' : 'cm'/);
});

// ---- 3D drawing on demand ----
test('T16. The 3D view rests when nothing moves, when hidden, or off screen', () => {
  const v = src('view3d.js');
  assert.match(v, /if \(document\.hidden \|\| !onScreen \|\| photoing\) return;/);
  assert.match(v, /if \(!busy && wake <= 0\) return;/);
});
test('T17. Fish stop swimming (and stop costing power) when reduced motion is on', () => {
  assert.match(src('view3d.js'), /if \(fishTanks && !reduceMotion\(\)\) busy = true;/);
});

// ---- Fingerprints (ETags) and caching ----
test('T18. A matching fingerprint gets "304 not changed" with no body', async () => {
  const a = await fetch(base + '/styles.css'); const etag = a.headers.get('etag'); await a.text();
  assert.match(etag, /^"[\w-]{22}"$/);
  const b = await fetch(base + '/styles.css', { headers: { 'If-None-Match': etag } });
  assert.equal(b.status, 304); assert.equal((await b.text()).length, 0);
});
test('T19. A wrong or forged fingerprint gets the real file', async () => {
  for (const h of ['"nope"', '*', 'W/"x"', '"' + 'a'.repeat(5000) + '"']) {
    const r = await fetch(base + '/styles.css', { headers: { 'If-None-Match': h } });
    assert.equal(r.status, 200, h.slice(0, 10)); assert.ok((await r.text()).length > 1000);
  }
});
test('T20. Fingerprints never open files outside the site folder', async () => {
  for (const p of ['/../server.mjs', '/..%2fserver.mjs', '/%2e%2e/%2e%2e/etc/passwd', '/vendor/../../package.json', '/....//server.mjs']) {
    const out = await raw(p);
    assert.doesNotMatch(out, /createApp|"name"|root:x:/, p);
  }
});
test('T21. Folders are not served as files', async () => {
  const r = await fetch(base + '/vendor/'); assert.notEqual(r.status, 200); await r.text();
});
test('T22. Only the 3D library is kept by browsers for a week; pages always check for updates', async () => {
  const v = await fetch(base + '/vendor/three.core.js'); await v.arrayBuffer();
  assert.equal(v.headers.get('cache-control'), 'public, max-age=604800');
  const p = await fetch(base + '/planner.js'); await p.text();
  assert.equal(p.headers.get('cache-control'), 'no-cache');
  const h = await fetch(base + '/planner'); await h.text();
  assert.equal(h.headers.get('cache-control'), 'no-cache');
});
test('T23. Security headers are still on 304 answers', async () => {
  const a = await fetch(base + '/app.js'); const etag = a.headers.get('etag'); await a.text();
  const b = await fetch(base + '/app.js', { headers: { 'If-None-Match': etag } });
  assert.equal(b.status, 304); assert.match(b.headers.get('content-security-policy') || '', /default-src 'self'/);
});
test('T24. A changed file gets a new fingerprint (no stale code after an update)', async () => {
  const s = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(s, /hit\.mtime !== st\.mtimeMs \|\| hit\.size !== st\.size/);
});
test('T25. Only GET and HEAD can read files', async () => {
  const r = await fetch(base + '/styles.css', { method: 'DELETE' }); assert.equal(r.status, 405); await r.text();
});
test('T26. Dark mode: selected view button, toast and step numbers stay readable (no white on white)', () => {
  const css = src('styles.css');
  assert.doesNotMatch(css, /background: var\(--ink\); color: #fff;/);
});
test('T27. Room icons follow the theme colour (never fixed black that vanishes in dark mode)', () => {
  assert.doesNotMatch(src('icons.js').split('\n')[1], /#111111/);
  assert.match(src('styles.css'), /:root\[data-theme="dark"\] \.project-open \.icon/);
});
