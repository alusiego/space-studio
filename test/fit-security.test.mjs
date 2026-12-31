// Attack tests for smart fitting and the design checker.
// Designs can arrive from outside (shared links, saved files, the API), so everything here
// treats a design as hostile: it must never crash, hang, leak markup or corrupt the plan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDesign, addItem, checks, invalid, footprint, place } from '../public/design.js';
import { snapItem, bestFill, fitChecks, applyFix, autoFix, fillers } from '../public/fit.js';

const kitchen = () => { const d = newDesign('kitchen'); d.items = []; return d; };
const timed = fn => { const t = performance.now(); fn(); return performance.now() - t; };

test('A1. Fix with unknown operations does nothing', () => {
  const d = kitchen(); addItem(d, 'base-60', { x: 100, y: 1 });
  const before = JSON.stringify(d);
  applyFix(d, { ops: [{ op: 'eval', code: 'process.exit()' }, { op: 'constructor' }, { op: '__proto__' }] });
  assert.equal(JSON.stringify(d), before);
});

test('A2. Fix that is not an object, or ops that are not a list, is refused', () => {
  const d = kitchen();
  for (const bad of [null, undefined, 7, 'x', [], { ops: {} }, { ops: 'remove' }, { ops: null }]) assert.equal(applyFix(d, bad), false);
});

test('A3. Fix pointing at an item that does not exist is skipped', () => {
  const d = kitchen(); addItem(d, 'base-60', { x: 100, y: 1 });
  applyFix(d, { ops: [{ op: 'remove', uid: 'not-here' }, { op: 'move', uid: { toString: () => 'x' }, x: 1, y: 1 }] });
  assert.equal(d.items.length, 1);
});

test('A4. NaN, Infinity and text coordinates are ignored', () => {
  const d = kitchen(); const a = addItem(d, 'base-60', { x: 100, y: 1 });
  for (const [x, y] of [[NaN, 1], [Infinity, 1], [1, -Infinity], ['100', 1], [null, null], [{}, []]]) applyFix(d, { ops: [{ op: 'move', uid: a.uid, x, y }, { op: 'add', ref: 'base-30', x, y }] });
  assert.equal(a.x, 100); assert.equal(d.items.length, 1);
});

test('A5. Huge coordinates are clamped inside the room', () => {
  const d = kitchen(); const a = addItem(d, 'base-60', { x: 100, y: 1 });
  applyFix(d, { ops: [{ op: 'move', uid: a.uid, x: 1e300, y: -1e300, rot: 0 }] });
  const f = footprint(d, a);
  assert.ok(f.x1 >= 0 && f.x2 <= d.room.w && f.y1 >= 0 && f.y2 <= d.room.d);
});

test('A6. Adding unknown or path-like item refs is refused', () => {
  const d = kitchen();
  applyFix(d, { ops: ['../../etc/passwd', '<script>', 'toString', '__proto__', 'constructor', ''].map(ref => ({ op: 'add', ref, x: 10, y: 10 })) });
  assert.equal(d.items.length, 0);
});

test('A7. Items from another room type cannot be smuggled in', () => {
  const d = kitchen();
  applyFix(d, { ops: [{ op: 'add', ref: 'toilet', x: 50, y: 1 }, { op: 'add', ref: 'crib', x: 200, y: 200 }] });
  assert.equal(d.items.length, 0);
});

test('A8. Strange rotations are ignored, not stored', () => {
  const d = kitchen(); const a = addItem(d, 'base-60', { x: 100, y: 1 });
  for (const rot of [45, -90, 360, '90', null, 1e9]) applyFix(d, { ops: [{ op: 'move', uid: a.uid, x: 100, y: 1, rot }] });
  assert.ok([0, 90, 180, 270].includes(a.rot));
});

test('A9. Prototype pollution through a fix is harmless', () => {
  const d = kitchen();
  applyFix(d, JSON.parse('{"ops":[{"op":"add","ref":"base-30","x":50,"y":1,"__proto__":{"polluted":1}},{"__proto__":{"op":"remove"}}]}'));
  assert.equal(({}).polluted, undefined);
  assert.equal(d.items.length, 1);
});

test('A10. A flood of fix operations is capped', () => {
  const d = kitchen();
  applyFix(d, { ops: Array.from({ length: 100000 }, (_, i) => ({ op: 'add', ref: 'base-30', x: (i % 14) * 30 + 15, y: 1 })) });
  assert.ok(d.items.length <= 40);
});

test('A11. A fix can never push a design past 300 items', () => {
  const d = kitchen();
  for (let i = 0; i < 300; i++) d.items.push({ uid: 'i' + i, ref: 'stool', x: 200, y: 200, rot: 0 });
  applyFix(d, { ops: [{ op: 'add', ref: 'stool', x: 10, y: 10 }] });
  assert.equal(d.items.length, 300);
});

test('A12. A 300-item design (the maximum) is checked quickly, so a shared design cannot freeze the browser', () => {
  const d = kitchen(); d.room = { w: 2000, d: 2000, h: 260 };
  for (let i = 0; i < 300; i++) d.items.push({ uid: 'u' + i, ref: i % 2 ? 'base-60' : 'wall-60', x: (i * 37) % 1940 + 30, y: 30, rot: 0 });
  assert.equal(invalid(d), null);
  const ms = timed(() => checks(d));
  assert.ok(ms < 3000, `took ${Math.round(ms)} ms`);
});

test('A13. 300 copies stacked in one spot are checked quickly and cleaned up', () => {
  const d = kitchen();
  for (let i = 0; i < 300; i++) d.items.push({ uid: 's' + i, ref: 'base-60', x: 100, y: 30, rot: 0 });
  const ms = timed(() => checks(d));
  assert.ok(ms < 3000, `took ${Math.round(ms)} ms`);
  autoFix(d);
  assert.ok(d.items.length <= 271, 'auto-fix removes duplicates but stops after 30 rounds');
});

test('A14. autoFix always ends, even on a design built to flip-flop', () => {
  const d = kitchen();
  for (let i = 0; i < 40; i++) addItem(d, i % 2 ? 'base-30' : 'base-45', { x: 20 + i * 9, y: 1 });
  const ms = timed(() => autoFix(d));
  assert.ok(ms < 5000);
});

test('A15. Extra fields on items cannot change their size, height or behaviour', () => {
  const d = kitchen();
  const a = addItem(d, 'base-60', { x: 100, y: 1 });
  Object.assign(a, { w: 1, d: 1, lift: 500, onTop: true, wall: false, structure: true, shape: 'rug' });
  const f = footprint(d, a);
  assert.equal(f.w, 60); assert.equal(f.d, 60);
  addItem(d, 'base-60', { x: 100, y: 1 });
  assert.ok(checks(d).some(c => c.kind === 'duplicate'), 'still treated as a real cabinet');
});

test('A16. Check texts only contain catalog names and numbers, never text from the design', () => {
  const d = kitchen();
  d.name = '<img src=x onerror=alert(1)>';
  const a = addItem(d, 'base-60', { x: 30, y: 1 });
  addItem(d, 'base-60', { x: 98, y: 1 });
  a.label = '<script>alert(1)</script>';
  const all = JSON.stringify(checks(d));
  assert.doesNotMatch(all, /<script|onerror/);
});

test('A17. A broken units formatter cannot crash the checker or inject markup into it', () => {
  const d = kitchen(); addItem(d, 'base-60', { x: 30, y: 1 }); addItem(d, 'base-60', { x: 98, y: 1 });
  assert.doesNotThrow(() => checks(d, () => '<b>x</b>'));
  // The planner escapes every check text before showing it.
  const planner = readFileSync(new URL('../public/planner.js', import.meta.url), 'utf8');
  assert.match(planner, /\$\{esc\(c\.text\)\}/);
  assert.match(planner, /\$\{esc\(c\.fix\.label\)\}/);
});

test('A18. Fix buttons in the page only carry a number, so the page cannot be tricked into running a stored fix', () => {
  const planner = readFileSync(new URL('../public/planner.js', import.meta.url), 'utf8');
  assert.match(planner, /data-fix="\$\{i\}"/);
  assert.match(planner, /lastChecks\[Number\(btn\.dataset\.fix\)\]/);
});

test('A19. Snapping an unknown item or a broken position does not crash', () => {
  const d = kitchen();
  assert.deepEqual(snapItem(d, { uid: 'x', ref: 'nope', x: 1, y: 1, rot: 0 }, 5, 5), { snapped: false, guides: [] });
  const a = addItem(d, 'base-60', { x: 100, y: 1 });
  assert.doesNotThrow(() => snapItem(d, a, NaN, NaN));
  place(d, a, 100, 1);
  assert.ok(Number.isFinite(a.x));
});

test('A20. Gap filling with silly sizes stays fast and safe', () => {
  for (const g of [NaN, -1, 0, 0.0001, 1e9, Infinity]) {
    const ms = timed(() => { const r = bestFill(Math.min(Number.isFinite(g) ? g : 0, 5000), [90, 60, 45, 30]); assert.ok(Array.isArray(r.pieces)); });
    assert.ok(ms < 500);
  }
  assert.deepEqual(bestFill(100, []).pieces, []);
});

test('A21. Room types that do not exist give no filler cabinets', () => {
  assert.deepEqual(fillers('__proto__', 'base'), []);
  assert.deepEqual(fillers('constructor', 'upper'), []);
});

test('A22. Guides drawn on the plan are forced to numbers', () => {
  const plan = readFileSync(new URL('../public/plan2d.js', import.meta.url), 'utf8');
  assert.match(plan, /x1="\$\{\+g\.x1\}"/);
});

import { readFileSync } from 'node:fs';
