import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDesign, addItem, place, rotate, footprint, checks, estimate, invalid, overlaps } from '../public/design.js';
import { ROOMS, itemsFor } from '../public/catalog.js';

const texts = d => checks(d).map(c => `${c.level}: ${c.text}`);

test('every room has a valid starting design and a unique catalog', () => {
  for (const room of Object.keys(ROOMS)) {
    const d = newDesign(room);
    assert.equal(invalid(d), null, room);
    const refs = itemsFor(room).map(i => i.ref);
    assert.equal(new Set(refs).size, refs.length, `duplicate refs in ${room}`);
    for (const i of itemsFor(room)) assert.ok(i.w > 0 && i.d > 0 && i.h > 0 && /^#[0-9a-f]{6}$/i.test(i.color), i.ref);
  }
});

test('wall items snap flat against the nearest wall and face into the room', () => {
  const d = newDesign('kitchen'); // 420 x 360
  const it = addItem(d, 'base-60', { x: 200, y: 20 });
  assert.deepEqual([it.x, it.y, it.rot], [200, 30, 0]);
  place(d, it, 10, 200); // near left wall
  assert.deepEqual([it.x, it.y, it.rot], [30, 200, 90]);
  place(d, it, 415, 180); // near right wall
  assert.deepEqual([it.x, it.y, it.rot], [390, 180, 270]);
  place(d, it, 200, 355); // near front wall
  assert.deepEqual([it.x, it.y, it.rot], [200, 330, 180]);
  place(d, it, -500, 5); // clamped into the corner
  assert.deepEqual([it.x, it.y], [30, 30]);
});

test('free items stay inside the room and turn in place', () => {
  const d = newDesign('kitchen');
  const island = addItem(d, 'island', { x: 210, y: 200 });
  assert.equal(island.rot, 0);
  rotate(d, island);
  assert.equal(island.rot, 90);
  const f = footprint(d, island);
  assert.equal(f.w, 90); assert.equal(f.d, 180);
  place(d, island, 9999, 9999);
  const g = footprint(d, island);
  assert.ok(g.x2 <= 420 && g.y2 <= 360);
});

test('turning a wall item moves it to the next wall', () => {
  const d = newDesign('bathroom');
  const t = addItem(d, 'toilet', { x: 150, y: 0 });
  const seen = [t.rot];
  for (let i = 0; i < 4; i++) { rotate(d, t); seen.push(t.rot); }
  assert.equal(new Set(seen).size, 4);
  assert.equal(seen[0], seen[4]);
});

test('new items find free space instead of stacking', () => {
  const d = newDesign('kitchen');
  const a = addItem(d, 'base-60'), b = addItem(d, 'base-60'), c = addItem(d, 'base-90');
  assert.ok(!overlaps(d, a, b) && !overlaps(d, b, c) && !overlaps(d, a, c));
  assert.ok(!texts(d).some(t => t.includes('overlap')));
});

test('overlaps are found, but a wall cabinet above a base cabinet is fine', () => {
  const d = newDesign('kitchen');
  addItem(d, 'base-60', { x: 100, y: 0 });
  addItem(d, 'wall-60', { x: 100, y: 0 });
  assert.ok(!texts(d).some(t => t.includes('overlap')));
  addItem(d, 'drawers-60', { x: 120, y: 0 });
  assert.ok(texts(d).some(t => t.startsWith('problem') && t.includes('overlap')));
});

test('kitchen work triangle: good, too spread out, and missing', () => {
  const d = newDesign('kitchen');
  assert.ok(texts(d).some(t => t.includes('Add a sink unit')));
  addItem(d, 'sink-90', { x: 160, y: 0 });
  addItem(d, 'range', { x: 0, y: 170 });
  addItem(d, 'fridge', { x: 35, y: 0 });
  assert.ok(texts(d).some(t => t.startsWith('good: Good work triangle')), texts(d).join('\n'));
  const big = newDesign('kitchen'); big.room = { w: 900, d: 700, h: 260 };
  addItem(big, 'sink-90', { x: 60, y: 0 });
  addItem(big, 'range', { x: 860, y: 0 });
  addItem(big, 'fridge', { x: 450, y: 700 });
  assert.ok(texts(big).some(t => t.startsWith('tip: Work triangle')), texts(big).join('\n'));
});

test('nursery: crib by a window and a shelf over the crib are flagged', () => {
  const d = newDesign('nursery');
  const crib = addItem(d, 'crib', { x: 160, y: 40 });
  assert.ok(!texts(d).some(t => t.startsWith('problem')));
  addItem(d, 'window', { x: 160, y: 0 });
  assert.ok(texts(d).some(t => t.includes('away from the window')));
  place(d, crib, 160, 200);
  assert.ok(!texts(d).some(t => t.includes('away from the window')), texts(d).join('\n'));
  addItem(d, 'shelf', { x: 160, y: 300 });
  place(d, crib, 160, 260);
  assert.ok(texts(d).some(t => t.includes('shelves over the crib')), texts(d).join('\n'));
});

test('bathroom: toilet needs space in front; doors need room to swing', () => {
  const d = newDesign('bathroom'); // 300 x 250
  addItem(d, 'toilet', { x: 150, y: 0 });
  assert.ok(!texts(d).some(t => t.includes('in front')));
  addItem(d, 'bathtub', { x: 150, y: 250 }); // tub on the opposite wall, 75 deep
  // toilet front edge at 65, tub starts at 175: 110 cm free
  assert.ok(!texts(d).some(t => t.includes('toilet needs')));
  d.room.d = 180; for (const it of d.items) place(d, it, it.x, it.y);
  assert.ok(texts(d).some(t => t.includes('toilet needs')), texts(d).join('\n'));

  const o = newDesign('office');
  addItem(o, 'door', { x: 60, y: 300 });
  addItem(o, 'plant', { x: 60, y: 240 });
  assert.ok(texts(o).some(t => t.includes("door can't open")), texts(o).join('\n'));
});

test('office: desk needs room for the chair', () => {
  const d = newDesign('office');
  addItem(d, 'desk-140', { x: 165, y: 40 });
  assert.ok(!texts(d).some(t => t.includes('behind the desk')));
  addItem(d, 'sofa', { x: 165, y: 140 });
  // sofa snaps to the nearest wall; put a bookcase-free obstacle right behind the desk instead
  d.items.pop();
  addItem(d, 'plant', { x: 165, y: 110 });
  assert.ok(texts(d).some(t => t.includes('behind the desk')), texts(d).join('\n'));
});

test('estimate groups items and adds them up', () => {
  const d = newDesign('kitchen');
  addItem(d, 'base-60'); addItem(d, 'base-60'); addItem(d, 'fridge'); addItem(d, 'door');
  const e = estimate(d);
  assert.equal(e.total, 320 * 2 + 1100);
  assert.deepEqual(e.lines.map(l => [l.ref, l.qty]), [['fridge', 1], ['base-60', 2]]);
});

test('invalid() rejects bad designs', () => {
  const good = newDesign('office');
  addItem(good, 'desk-140');
  assert.equal(invalid(good), null);
  const bad = [
    null, { ...good, roomType: 'garage' }, { ...good, room: { w: 50, d: 300, h: 250 } },
    { ...good, name: 'x'.repeat(81) }, { ...good, items: [{ uid: 'a', ref: 'nope', x: 1, y: 1, rot: 0 }] },
    { ...good, items: [{ uid: 'a', ref: 'desk-140', x: 1, y: 1, rot: 45 }] },
    { ...good, items: [{ uid: 'a', ref: 'desk-140', x: 1, y: 1, rot: 0, color: 'red;x' }] },
    { ...good, wallColor: 'url(x)' }, { ...good, items: Array(301).fill(good.items[0]) },
  ];
  for (const b of bad) assert.notEqual(invalid(b), null, JSON.stringify(b)?.slice(0, 80));
});

test('the desk chair does not count as blocking the desk, and free items avoid each other', () => {
  const d = newDesign('office');
  addItem(d, 'desk-140', { x: 165, y: 40 });
  addItem(d, 'chair', { x: 165, y: 110 });
  assert.ok(!texts(d).some(t => t.includes('behind the desk')), texts(d).join('\n'));
  const o = newDesign('office');
  for (const r of ['desk-140', 'desk-l', 'chair', 'plant', 'lamp', 'sofa', 'bookcase']) addItem(o, r);
  assert.ok(!texts(o).some(t => t.includes('overlap')), texts(o).join('\n'));
});
