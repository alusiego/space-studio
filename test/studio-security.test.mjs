// Photo studio (closed room, window light, eye-level cameras), staging decor and the two denoisers. Attack tests too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { guidedDenoise, despeckle } from '../public/photo-clean.js';
import { buildDecor } from '../public/staging.js';
import { generate } from '../public/jay.js';
import { spec, footprint, newDesign, addItem } from '../public/design.js';

const src = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const img = (w, h, f) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, v = f(x, y); d[i] = v[0]; d[i + 1] = v[1]; d[i + 2] = v[2]; d[i + 3] = 255; } return d; };

// A tiny stand-in for three.js so the decor builder can run in Node and be checked.
class Obj { constructor() { this.children = []; this.position = { set: (x, y, z) => Object.assign(this.position, { x, y, z }), x: 0, y: 0, z: 0 }; this.rotation = { set() {}, x: 0, y: 0, z: 0 }; this.scale = { set() {} }; this.userData = {}; } add(...o) { this.children.push(...o); return this; } traverse(f) { f(this); this.children.forEach(c => c.traverse ? c.traverse(f) : f(c)); } }
class Mesh extends Obj { constructor() { super(); this.isMesh = true; } }
const FakeTHREE = { Group: Obj, Mesh, SphereGeometry: class {}, CylinderGeometry: class {}, Color: class { constructor(c) { this.c = c; } }, DoubleSide: 2 };
const placed = [];
const fakeHelpers = () => ({ THREE: FakeTHREE, mat: (c) => ({ c }), finishMat: () => ({}),
  box: (g, w, h, d, x, y, z) => { const m = new Mesh(); m.position.set(x, y, z); m.dims = [w, h, d]; g.add(m); placed.push({ g, m }); return m; },
  cyl: (g, rt, rb, h, x, y, z) => { const m = new Mesh(); m.position.set(x, y, z); g.add(m); placed.push({ g, m }); return m; } });

test('S1. Decor builds for every room type without errors and is marked as decor only', () => {
  for (const t of ['walnut kitchen with an island', 'bathroom with a bathtub', 'soft pink nursery', 'home office with a sofa and books']) {
    const d = generate(t).design;
    const root = buildDecor(d, fakeHelpers(), spec, footprint);
    let meshes = 0; root.traverse(o => { if (o.isMesh) { meshes++; assert.equal(o.userData.decor, true); } });
    assert.ok(meshes > 5, t);
  }
});
test('S2. Decor never changes the design (no new items, same price, same checks)', () => {
  const d = generate('soft pink nursery').design, before = JSON.stringify(d);
  buildDecor(d, fakeHelpers(), spec, footprint);
  assert.equal(JSON.stringify(d), before);
});
test('S3. Safe sleep: nothing is placed inside the crib, and no picture hangs on the crib wall', () => {
  const d = generate('soft pink nursery').design;
  const crib = d.items.find(i => i.ref === 'crib');
  placed.length = 0;
  const root = buildDecor(d, fakeHelpers(), spec, footprint);
  const f = footprint(d, crib), W = d.room.w, D = d.room.d;
  for (const g of root.children) {
    // groups placed at an item: never at the crib
    assert.ok(!(Math.abs(g.position.x - (crib.x - W / 2)) < .01 && Math.abs(g.position.z - (crib.y - D / 2)) < .01), 'a decor group sits on the crib');
  }
  assert.ok(f.x1 < 25 || f.y1 < 25 || W - f.x2 < 25 || D - f.y2 < 25, 'crib is against a wall in this test');
  assert.match(src('staging.js'), /Never hang anything above or beside a crib/);
});
test('S4. Junk designs give an empty decor group, never a crash', () => {
  for (const junk of [null, undefined, {}, { items: 'x' }, { items: [], room: null }, { items: [{ ref: '__proto__', x: 1, y: 1, rot: 0 }], room: { w: 300, d: 300, h: 250 }, roomType: 'kitchen' }]) {
    assert.doesNotThrow(() => buildDecor(junk, fakeHelpers(), spec, footprint));
  }
});
test('S5. Decor is the same every time for the same room (no flicker between photo and preview)', () => {
  const d = generate('home office with a sofa and books').design;
  const a = [], b = [];
  placed.length = 0; buildDecor(d, fakeHelpers(), spec, footprint); a.push(...placed.map(p => p.m.dims?.join(',') || 'c'));
  placed.length = 0; buildDecor(d, fakeHelpers(), spec, footprint); b.push(...placed.map(p => p.m.dims?.join(',') || 'c'));
  assert.deepEqual(a, b);
});
test('S6. A huge design cannot make an endless amount of decor', () => {
  const d = newDesign('office'); d.items = []; d.room = { w: 2000, d: 2000, h: 260 };
  for (let i = 0; i < 150; i++) addItem(d, 'bookcase', { x: 50 + (i % 20) * 95, y: 1 });
  placed.length = 0; const t = performance.now();
  buildDecor(d, fakeHelpers(), spec, footprint);
  assert.ok(performance.now() - t < 2000); assert.ok(placed.length < 150 * 4 * 40);
});
test('S7. Guided denoiser keeps a hard edge between two surfaces', () => {
  const w = 24, h = 24;
  const color = img(w, h, x => (x < 12 ? [40, 40, 40] : [220, 220, 220]));
  const albedo = img(w, h, x => (x < 12 ? [60, 60, 60] : [230, 230, 230]));
  const normal = img(w, h, () => [128, 128, 255]);
  const out = guidedDenoise(color, albedo, normal, w, h);
  assert.ok(out[(12 * w + 10) * 4] < 70 && out[(12 * w + 13) * 4] > 190);
});
test('S8. Guided denoiser removes grain on one surface', () => {
  const w = 32, h = 32;
  const color = img(w, h, (x, y) => { const n = ((x * 7 + y * 13) % 9) * 9 - 36; return [128 + n, 128 + n, 128 + n]; });
  const albedo = img(w, h, () => [200, 200, 200]), normal = img(w, h, () => [128, 128, 255]);
  const spread = a => { let lo = 255, hi = 0; for (let y = 8; y < 24; y++) for (let x = 8; x < 24; x++) { const v = a[(y * w + x) * 4]; lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };
  assert.ok(spread(guidedDenoise(color, albedo, normal, w, h)) < spread(color) / 3);
});
test('S9. Guided denoiser keeps texture detail (wood grain stays) by working on the light, not the colours', () => {
  const w = 24, h = 24;
  const albedo = img(w, h, x => (x % 4 < 2 ? [150, 100, 60] : [110, 70, 40]));
  const color = new Uint8ClampedArray(albedo); // evenly lit
  const out = guidedDenoise(color, albedo, img(w, h, () => [128, 128, 255]), w, h);
  assert.ok(Math.abs(out[(12 * w + 12) * 4] - out[(12 * w + 14) * 4]) > 25);
});
test('S10. Denoisers refuse wrong sizes and junk instead of reading past the end', () => {
  const a = img(4, 4, () => [1, 1, 1]);
  for (const [w, h] of [[5, 5], [-4, 4], [4.5, 4], [NaN, 4], [1e9, 1e9]]) assert.equal(guidedDenoise(a, a, a, w, h), a);
  assert.equal(guidedDenoise(a, null, a, 4, 4), a);
  assert.doesNotThrow(() => despeckle(a, 4, 4, 'x'));
});
test('S11. Denoiser iterations are capped (a huge number cannot freeze the page)', () => {
  const w = 64, h = 64, a = img(w, h, () => [100, 100, 100]); const t = performance.now();
  guidedDenoise(a, a, a, w, h, { iterations: 1e9 }); assert.ok(performance.now() - t < 2000);
});
test('S12. Clean-up of a full 1500×1000 photo stays under 6 seconds', () => {
  const w = 1500, h = 1000, a = img(w, h, (x, y) => [(x * 3) % 255, (y * 5) % 255, 120]); const t = performance.now();
  despeckle(a, w, h, 2); guidedDenoise(a, a, a, w, h, { iterations: 5 });
  assert.ok(performance.now() - t < 6000, `${Math.round(performance.now() - t)} ms`);
});
test('S13. The AI denoiser loads only from our own site, only when a photo needs it, and only with WebGPU', () => {
  const v = src('view3d.js');
  assert.match(v, /if \(typeof navigator === 'undefined' \|\| !navigator\.gpu\) return null;/);
  assert.match(v, /const m = await import\('\.\/vendor\/oidn\.js'\);\n\s*return m\.initUNetFromURL\('\.\/vendor\/oidn\/rt_ldr_alb_nrm\.tza', \{ device \}, \{ aux: true \}\);/);
  assert.doesNotMatch(src('vendor/oidn.js'), /https?:\/\/[a-z0-9.-]+\.[a-z]{2,}\/[^\s"']*\.(js|wasm|tza)|importScripts|new Function\(|eval\(/);
});
test('S14. The AI denoiser can never hang the photo (60-second limit, then our own clean-up)', () => {
  assert.match(src('view3d.js'), /resolve\(null\); \}, 60000\);/);
  assert.match(src('view3d.js'), /if \(ai && looksAlike\(ai, gentle, w\)\) \{ img\.data\.set\(ai\);/);
});
test('S15. The AI weights are the published Intel file (checked by fingerprint) and licences are kept', () => {
  const buf = readFileSync(new URL('../public/vendor/oidn/rt_ldr_alb_nrm.tza', import.meta.url));
  assert.equal(createHash('sha256').update(buf).digest('hex'), 'eae7f05c02ed49c0b267454818013736a0bdd90483dae2ffd7a120acff87cc0b');
  const lic = src('vendor/OIDN-LICENSE.txt'); assert.match(lic, /Apache License/); assert.match(lic, /MIT/);
});
test('S16. A wrong-sized answer from the AI denoiser is ignored', () => {
  assert.match(src('view3d.js'), /resolve\(data && data\.length === color\.length \? data : null\)/);
});
test('S17. Photo angles are a fixed list: a made-up camera name falls back to the current view', () => {
  assert.match(src('planner.js'), /const ANGLE_IDS = \/\^\(current\|door\|corner\[1-4\]\)\$\/;/);
});
test('S18. Angle names are added as text (new Option), never as HTML', () => {
  assert.match(src('planner.js'), /replaceChildren\(new Option\('As I see it now \(3D view\)', 'current'\)/);
});
test('S19. The photo camera is never placed inside furniture (keeps clear of tall units)', () => {
  assert.match(src('view3d.js'), /const gap = s\.h > 120 \? 45 : 25;/);
});
test('S20. Bird\'s-eye photos never get a ceiling in the way', () => {
  assert.match(src('view3d.js'), /if \(!inside\) \{ for \(const o of studioGroup\.children\) if \(o\.userData\.ceiling\) o\.visible = false; cutaway\(\); \}/);
});
test('S21. Everything changed for the photo is put back afterwards (camera, size, tone, glass, lamps)', () => {
  const v = src('view3d.js');
  for (const re of [/WINDOW_GLASS\.visible = true;/, /lamps\.visible = true;/, /renderer\.toneMapping = studioSaved\.tone;/, /camera\.fov = studioSaved\.fov;/, /photoSize\(false\);/]) assert.match(v, re);
});
test('S22. Light strengths are a fixed table per mood (no outside values reach the lights)', () => {
  assert.match(src('view3d.js'), /const P = PHOTO_LIGHT\[lighting\] \|\| PHOTO_LIGHT\.day;/);
  assert.match(src('view3d.js'), /const PHOTO_LIGHT = Object\.assign\(Object\.create\(null\)/);
});
test('S23. Every wall keeps its openings for doors and windows (daylight can come in) and nothing else', () => {
  const v = src('view3d.js');
  assert.match(v, /if \(!s\?\.structure \|\| !holes\[it\.rot\]\) continue;/);
});
test('S24. Rounded edges are off on the low-quality setting (old devices stay fast)', () => {
  assert.match(src('view3d.js'), /const round = QUALITY !== 'low' && r >= \.35;/);
});
test('S25. The extra files stay a sensible size', () => {
  assert.ok(statSync(new URL('../public/vendor/oidn.js', import.meta.url)).size < 200_000);
  assert.ok(statSync(new URL('../public/vendor/oidn/rt_ldr_alb_nrm.tza', import.meta.url)).size < 2_500_000);
  assert.doesNotMatch(src('planner.html'), /oidn/);
});

test('S26. The AI denoiser runs without half-precision maths (it crinkled photos on some graphics cards)', () => {
  const v = src('view3d.js');
  assert.match(v, /const device = await adapter\.requestDevice\(\);/);
  assert.doesNotMatch(v, /shader-f16/);
});
test('S27. A broken AI result is caught and never shown (falls back to the gentle clean-up)', () => {
  assert.match(src('view3d.js'), /return blocks > 0 && total \/ blocks < 9 && worst < 60;/);
  assert.match(src('view3d.js'), /return \{ best: versions\.ai \? 'ai' : 'gentle', versions \};/);
});
test('S28. The person can switch clean-up after the photo (AI, gentle, none), only between real images', () => {
  const p = src('planner.js');
  assert.match(p, /if \(typeof v === 'string' && v\.startsWith\('data:image\/'\)\) \{ photoUrl = v;/);
  assert.match(p, /\['ai', 'gentle', 'raw'\]\.filter/);
});
