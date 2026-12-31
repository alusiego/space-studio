// Attack tests for finishes, floors, lighting and the real-life access rules.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newDesign, addItem, invalid, cleanDesign, checks, footprint } from '../public/design.js';
import { applyFix, fitChecks } from '../public/fit.js';
import { FINISHES, FLOOR_FINISHES, isFinish, isFloor, kelvin, finishMenu } from '../public/materials.js';
import { cleanProduct, toItem } from '../public/product.js';
import { generate } from '../public/jay.js';
import { createApp } from '../server.mjs';

const kitchen = () => { const d = newDesign('kitchen'); d.items = []; return d; };
const withItem = () => { const d = kitchen(); addItem(d, 'base-60', { x: 100, y: 1 }); return d; };

let server, base, dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mnss-real-'));
  server = createApp({ dataDir: dir, writesPerMinute: 1000, apiPerMinute: 100000 });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });
const post = design => fetch(base + '/api/designs', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-MNSS': '1' }, body: JSON.stringify(design) });

test('R1. Unknown item finishes are refused', () => {
  const d = withItem(); d.items[0].finish = 'unobtainium';
  assert.match(invalid(d), /finish/i);
});
test('R2. Hidden JavaScript names are not finishes', () => {
  for (const f of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
    const d = withItem(); d.items[0].finish = f;
    assert.match(invalid(d), /finish/i, f);
    assert.equal(isFinish(f), false); assert.equal(FINISHES[f], undefined);
  }
});
test('R3. Finishes that are not text are refused', () => {
  for (const f of [1, true, {}, [], ['walnut'], { toString: () => 'walnut' }]) {
    const d = withItem(); d.items[0].finish = f;
    assert.notEqual(invalid(d), null, JSON.stringify(f));
  }
});
test('R4. Room finish slots: only worktop, handles and appliances', () => {
  const d = withItem();
  d.finishes = { worktop: 'carrara', roof: 'gold' }; assert.match(invalid(d), /slot/);
  d.finishes = JSON.parse('{"__proto__": "gold"}'); assert.match(invalid(d), /slot/);
  d.finishes = { constructor: 'gold' }; assert.match(invalid(d), /slot/);
});
test('R5. Room finish values must be real finishes, and the slot list must be an object', () => {
  const d = withItem();
  for (const f of [{ worktop: 'lava' }, { handles: '<script>' }, { appliances: 5 }]) { d.finishes = f; assert.match(invalid(d), /finish/i); }
  for (const f of ['walnut', ['walnut'], 7]) { d.finishes = f; assert.match(invalid(d), /Finishes must be an object/); }
});
test('R6. Floors must be from the list', () => {
  for (const f of ['__proto__', 'constructor', 'lava', 7, '', 'oak '.repeat(20)]) {
    const d = withItem(); d.floor = f;
    assert.match(invalid(d), /floor/i, String(f));
  }
  for (const k of Object.keys(FLOOR_FINISHES)) { const d = withItem(); d.floor = k; assert.equal(invalid(d), null, k); }
  for (const old of ['oak', 'walnut', 'tile', 'carpet', 'concrete']) assert.ok(isFloor(old), `old saved designs still load: ${old}`);
});
test('R7. Saving keeps only known finish fields', () => {
  const d = withItem();
  d.items[0].finish = 'walnut'; d.items[0].evil = '<script>';
  d.finishes = { worktop: 'carrara', handles: null };
  const c = cleanDesign(d);
  assert.equal(c.items[0].finish, 'walnut'); assert.equal(c.items[0].evil, undefined);
  assert.deepEqual(c.finishes, { worktop: 'carrara' });
});
test('R8. The server refuses bad finishes and keeps good ones', async () => {
  const bad = withItem(); bad.items[0].finish = '__proto__';
  assert.equal((await post(bad)).status, 400);
  const bad2 = withItem(); bad2.finishes = { worktop: 'javascript:alert(1)' };
  assert.equal((await post(bad2)).status, 400);
  const good = withItem(); good.items[0].finish = 'brushed-brass'; good.finishes = { worktop: 'black-granite' }; good.floor = 'herringbone-oak';
  const r = await post(good); assert.equal(r.status, 201);
  const { id } = await r.json();
  const back = await (await fetch(`${base}/api/designs/${id}`)).json();
  assert.equal(back.design.items[0].finish, 'brushed-brass'); assert.equal(back.design.finishes.worktop, 'black-granite'); assert.equal(back.design.floor, 'herringbone-oak');
});
test('R9. Every finish has sane physical values (no glowing, negative or impossible materials)', () => {
  for (const [id, f] of Object.entries(FINISHES)) {
    assert.ok(/^#[0-9a-f]{6}$/i.test(f.color), id);
    assert.ok(f.roughness >= 0 && f.roughness <= 1, id);
    assert.ok(f.metalness === 0 || f.metalness === 1, `${id} is metal or not`);
    for (const k of ['clearcoat', 'clearcoatRoughness', 'anisotropy', 'sheen', 'sheenRoughness', 'transmission']) if (f[k] != null) assert.ok(f[k] >= 0 && f[k] <= 1, `${id}.${k}`);
    if (f.metalness === 1) { const v = parseInt(f.color.slice(1), 16); const lum = ((v >> 16 & 255) + (v >> 8 & 255) + (v & 255)) / 3; assert.ok(lum >= 60, `${id}: metals reflect a lot`); }
  }
});
test('R10. Colour temperature never produces a broken colour', () => {
  for (const k of [NaN, Infinity, -Infinity, -5, 0, 1e9, '2700', null]) assert.match(kelvin(k), /^#[0-9a-f]{6}$/, String(k));
  assert.equal(kelvin(6500).slice(0, 3), '#ff');
});
test('R11. Finish menus cope with odd requests', () => {
  assert.doesNotThrow(() => finishMenu({ groups: ['__proto__'] }));
  assert.deepEqual(finishMenu({ only: [] }), {});
  assert.ok(Object.keys(finishMenu()).includes('Wood'));
});
test('R12. Unknown lighting names cannot break the 3D view', () => {
  const src = readFileSync(new URL('../public/view3d.js', import.meta.url), 'utf8');
  assert.match(src, /const LIGHTING = Object\.assign\(Object\.create\(null\)/);
  assert.match(src, /lighting = LIGHTING\[mode\] \? mode : 'day'/);
});
test('R13. Products cannot pretend to be blind-corner units or worktop items through hidden fields', () => {
  const p = cleanProduct({ identity: { name: 'X', roomType: 'kitchen' }, dimensions: { w: 60, d: 60, h: 90, mount: 'wall' }, blind: 60, onTop: true, structure: true });
  const it = toItem('c:AbCdEfGh12345678', p);
  assert.equal(it.blind, undefined); assert.equal(it.onTop, undefined); assert.equal(it.structure, undefined);
});
test('R14. Extra fields on items cannot switch off the access check', () => {
  const d = kitchen();
  addItem(d, 'fridge', { x: 35, y: 1 });
  const c = addItem(d, 'base-60', { x: 1, y: 100 });
  Object.assign(c, { blind: 500, structure: true, shape: 'rug', lift: 200 });
  assert.ok(checks(d).some(x => x.kind === 'access' && x.level === 'problem'));
});
test('R15. Access checks stay fast on the biggest allowed design', () => {
  const d = kitchen(); d.room = { w: 2000, d: 2000, h: 260 };
  for (let i = 0; i < 300; i++) d.items.push({ uid: 'a' + i, ref: ['fridge', 'base-60', 'dishwasher', 'range', 'tall-60'][i % 5], x: (i * 61) % 1950 + 25, y: (i * 37) % 1950 + 25, rot: [0, 90, 180, 270][i % 4] });
  assert.equal(invalid(d), null);
  const t = performance.now(); checks(d); const ms = performance.now() - t;
  assert.ok(ms < 4000, `${Math.round(ms)} ms`);
});
test('R16. Items far outside the room do not crash the checker', () => {
  const d = kitchen();
  d.items.push({ uid: 'z', ref: 'fridge', x: -1e6, y: 1e6, rot: 0 }, { uid: 'y', ref: 'base-60', x: 1e300, y: -1e300, rot: 90 });
  assert.doesNotThrow(() => checks(d));
});
test('R17. "Move it out of the way" fixes never push anything out of the room', () => {
  const d = kitchen();
  addItem(d, 'fridge', { x: 35, y: 1 });
  addItem(d, 'base-60', { x: 1, y: 100 });
  for (const c of fitChecks(d).filter(c => c.fix)) {
    const copy = structuredClone(d);
    applyFix(copy, c.fix);
    for (const it of copy.items) { const f = footprint(copy, it); assert.ok(f.x1 >= -0.5 && f.y1 >= -0.5 && f.x2 <= copy.room.w + .5 && f.y2 <= copy.room.d + .5); }
  }
});
test('R18. Every design JAY makes passes the same checks the server uses', () => {
  for (const t of ['walnut luxury kitchen 6 by 5 m with an island', 'dark moody kitchen', 'scandinavian bathroom', 'bright nursery', 'industrial home office with books', 'warm wood kitchen with a pantry']) {
    const { design } = generate(t);
    assert.equal(invalid(design), null, t);
    assert.doesNotThrow(() => cleanDesign(design));
  }
});
test('R19. A stool or chair never hides a real access problem', () => {
  const d = kitchen();
  addItem(d, 'fridge', { x: 35, y: 1 });
  addItem(d, 'stool', { x: 35, y: 100 });
  addItem(d, 'base-60', { x: 1, y: 110 });
  assert.ok(checks(d).some(c => c.level === 'problem' && c.kind === 'access'));
});
test('R20. Item colours stay hex only, even with a finish that takes colour', () => {
  const d = withItem(); d.items[0].finish = 'gloss-lacquer'; d.items[0].color = 'red;background:url(x)';
  assert.match(invalid(d), /colour/i);
});
