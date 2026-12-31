// Attack tests for extras, hoods, aquariums, opening doors and backsplash finishes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDesign, addItem, invalid, cleanDesign, checks } from '../public/design.js';
import { EXTRAS, SLOTS, FINISHES } from '../public/materials.js';
import { cleanProduct } from '../public/product.js';
import { generate } from '../public/jay.js';

const base = () => { const d = newDesign('kitchen'); d.items = []; addItem(d, 'base-60', { x: 100, y: 1 }); return d; };
const src = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('E1. Unknown extras are refused', () => { const d = base(); d.extras = { fireworks: true }; assert.match(invalid(d), /Unknown extra/); });
test('E2. Hidden names are not extras', () => {
  for (const k of ['__proto__', 'constructor', 'toString']) { const d = base(); d.extras = JSON.parse(`{"${k}": true}`); assert.notEqual(invalid(d), null, k); }
});
test('E3. Extras must be true or false, not text or numbers', () => {
  for (const v of ['yes', 1, 0, null, {}, [], 'true']) { const d = base(); d.extras = { leds: v }; assert.match(invalid(d), /on or off/, String(v)); }
});
test('E4. The extras list must be an object', () => { for (const v of ['all', ['leds'], 5, true]) { const d = base(); d.extras = v; assert.match(invalid(d), /Extras must be an object/); } });
test('E5. Saving keeps only switches that are on', () => {
  const d = base(); d.extras = { backsplash: true, pendants: false, leds: true };
  assert.deepEqual(cleanDesign(d).extras, { backsplash: true, leds: true });
});
test('E6. Backsplash finish: only real finishes', () => {
  const d = base();
  d.finishes = { backsplash: '<img src=x onerror=alert(1)>' }; assert.match(invalid(d), /finish/i);
  d.finishes = { backsplash: '__proto__' }; assert.match(invalid(d), /finish/i);
  d.finishes = { backsplash: 'zellige-green' }; assert.equal(invalid(d), null);
});
test('E7. Every tile finish has sane tile sizes and grout colours', () => {
  for (const [id, f] of Object.entries(FINISHES)) if (f.tex === 'subway') {
    assert.ok(f.tile.w >= 5 && f.tile.w <= 60 && f.tile.h >= 5 && f.tile.h <= 60, id);
    assert.match(f.tile.grout, /^#[0-9a-f]{6}$/i, id);
    assert.ok(f.tile.vary >= 0 && f.tile.vary <= .3, id);
  }
});
test('E8. The extras and slot lists have no hidden names', () => {
  assert.equal(Object.hasOwn(EXTRAS, '__proto__'), false);
  assert.equal(Object.hasOwn(SLOTS, 'constructor'), false);
  assert.ok(Object.hasOwn(SLOTS, 'backsplash'));
});
test('E9. The planner only accepts known extras from its checkboxes', () => {
  assert.match(src('planner.js'), /Object\.prototype\.hasOwnProperty\.call\(EXTRAS, k\)/);
});
test('E10. Products cannot make themselves an aquarium or hood with hidden powers', () => {
  const p = cleanProduct({ identity: { name: 'Tank', roomType: 'kitchen', role: 'aquarium' }, dimensions: { w: 100, d: 40, h: 120 }, geometry: { shape: 'aquarium' }, fish: 1e9, water: 'lava' });
  assert.equal(p.fish, undefined); assert.equal(p.water, undefined);
  assert.equal(p.identity.role, 'aquarium');
});
test('E11. Hood checks cope with hoods that have no cooker, and cookers with many hoods', () => {
  const d = base();
  addItem(d, 'hood-60', { x: 300, y: 1 });
  assert.doesNotThrow(() => checks(d));
  addItem(d, 'range', { x: 200, y: 1 });
  for (let i = 0; i < 20; i++) d.items.push({ uid: 'h' + i, ref: 'hood-90', x: 200, y: 25, rot: 0 });
  assert.doesNotThrow(() => checks(d));
});
test('E12. Aquarium checks cope with many aquariums, windows and cookers', () => {
  const d = newDesign('kitchen'); d.items = []; d.room = { w: 2000, d: 2000, h: 260 };
  for (let i = 0; i < 100; i++) d.items.push({ uid: 'a' + i, ref: ['aquarium-120', 'window', 'range'][i % 3], x: (i * 97) % 1900 + 50, y: i % 2 ? 1 : 1999, rot: i % 2 ? 0 : 180 });
  const t = performance.now(); checks(d); assert.ok(performance.now() - t < 3000);
});
test('E13. A hood inside a wall cabinet is reported as an overlap, not hidden', () => {
  const d = base(); addItem(d, 'range', { x: 200, y: 1 }); addItem(d, 'hood-60', { x: 200, y: 1 });
  d.items.push({ uid: 'w', ref: 'wall-60', x: 200, y: 17.5, rot: 0 });
  assert.ok(checks(d).some(c => c.level === 'problem'));
});
test('E14. Wall cabinets low over a hob are a problem even when an extractor is also there', () => {
  const d = base(); addItem(d, 'range', { x: 200, y: 1 }); addItem(d, 'hood-90', { x: 290, y: 1 });
  d.items.push({ uid: 'w2', ref: 'wall-30', x: 185, y: 17.5, rot: 0 });
  assert.ok(checks(d).some(c => c.level === 'problem' && /fire risk/.test(c.text)));
});
test('E15. JAY keyword tricks do not create problems', () => {
  for (const t of ['aquarium aquarium aquarium fish fish', 'kitchen with led led led and pendants pendants', 'tiny 1.5 by 1.5 m kitchen with an aquarium, island and wine cooler', '<script>alert(1)</script> kitchen with glass cabinets']) {
    const { design } = generate(t);
    assert.equal(invalid(design), null, t);
    assert.equal(checks(design).filter(c => c.level === 'problem').length, 0, t);
    assert.ok(design.items.filter(i => i.ref.startsWith('aquarium')).length <= 1, 'one aquarium at most');
  }
});
test('E16. Text from the description never ends up inside a design', () => {
  const { design } = generate('kitchen <img src=x onerror=alert(1)> with an aquarium');
  assert.doesNotMatch(JSON.stringify(design), /onerror/);
});
test('E17. Opening doors is view-only: nothing about open doors is saved', () => {
  const d = base(); d.items[0].open = true; d.items[0].t = 1;
  const c = cleanDesign(d);
  assert.equal(c.items[0].open, undefined); assert.equal(c.items[0].t, undefined);
});
test('E18. The 3D view only animates parts it built itself', () => {
  const v = src('view3d.js');
  assert.match(v, /const parts = g\.userData\.parts = \[\]/);
  assert.match(v, /setOpen\(uid, on\) \{ if \(on\) openTarget\.add\(uid\)/);
});
test('E19. Pendant and LED lights are capped, so a big design cannot overload the graphics card', () => {
  const v = src('view3d.js');
  assert.match(v, /o\.userData\.pendant && lights < 4/);
  assert.match(v, /if \(lights < 8\)/);
});
test('E20. Water in the aquarium and glass stay see-through materials, not page content', () => {
  const v = src('view3d.js');
  assert.doesNotMatch(v, /innerHTML/);
});
test('E21. A hood or aquarium from another room cannot be smuggled into a bathroom', () => {
  const d = newDesign('bathroom'); d.items = [{ uid: 'x', ref: 'hood-60', x: 50, y: 25, rot: 0 }];
  assert.match(invalid(d), /Unknown item/);
});
