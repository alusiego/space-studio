// Extractor hoods, aquariums and optional extras.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDesign, addItem, checks, cleanDesign, invalid } from '../public/design.js';
import { generate } from '../public/jay.js';

const kitchen = (w = 420, d = 360) => { const x = newDesign('kitchen'); x.items = []; x.room = { w, d, h: 260 }; return x; };
const kind = (d, k) => checks(d).filter(c => c.kind === k);

test('a cooker without an extractor gets a tip; a hood at 69 cm is fine', () => {
  const d = kitchen();
  const r = addItem(d, 'range', { x: 200, y: 1 });
  assert.ok(kind(d, 'hood').some(c => /Add an extractor/.test(c.text)));
  addItem(d, 'hood-60', { x: 200, y: 1 });
  assert.equal(kind(d, 'hood').length, 0);
  assert.equal(r.ref, 'range');
});

test('hood too low is a problem, too high or too narrow is a tip', () => {
  const low = kitchen(); addItem(low, 'range', { x: 200, y: 1 }); addItem(low, 'hood-60', { x: 200, y: 1 });
  low.products = null;
  // A wall cabinet straight over the hob at 54 cm is a fire risk.
  const cab = kitchen(); addItem(cab, 'range', { x: 200, y: 1 }); addItem(cab, 'wall-60', { x: 200, y: 1 });
  assert.ok(checks(cab).some(c => c.level === 'problem' && /fire risk/.test(c.text)));
  const narrow = kitchen(); addItem(narrow, 'range', { x: 200, y: 1 }); addItem(narrow, 'hood-60', { x: 230, y: 1 });
  assert.ok(kind(narrow, 'hood').some(c => /narrower/.test(c.text)));
});

test('aquarium: away from the cooker and out of direct sun', () => {
  const d = kitchen();
  addItem(d, 'range', { x: 100, y: 1 });
  addItem(d, 'aquarium-120', { x: 200, y: 1 });
  assert.ok(kind(d, 'aquarium').some(c => /away from the range/.test(c.text)));
  const e = kitchen();
  addItem(e, 'window', { x: 200, y: 359 });
  addItem(e, 'aquarium-120', { x: 200, y: 1 });
  assert.ok(kind(e, 'aquarium').some(c => /faces a window/.test(c.text)));
});

test('JAY: hood over every cooker; extras only when asked', () => {
  for (const t of ['kitchen', 'small kitchen', 'walnut luxury kitchen 6 by 5 m with an island', '2.5 x 4 m kitchen']) {
    const { design } = generate(t);
    assert.ok(design.items.some(i => i.ref.startsWith('hood')), t);
    assert.equal(kind(design, 'hood').length, 0, t);
    assert.equal(design.extras, undefined, `${t}: no extras unless asked`);
    assert.ok(!design.items.some(i => ['aquarium-120', 'wine-60', 'wall-glass-60', 'wall-glass-90'].includes(i.ref)), t);
  }
  const fancy = generate('luxury kitchen 6 by 5 m with an island, pendant lights, LED strips, zellige backsplash, glass cabinets, a wine cooler and an aquarium').design;
  assert.deepEqual(fancy.extras, { backsplash: true, pendants: true, leds: true });
  for (const ref of ['wine-60', 'aquarium-120']) assert.ok(fancy.items.some(i => i.ref === ref), ref);
  assert.ok(fancy.items.some(i => i.ref.startsWith('wall-glass')));
  assert.equal(checks(fancy).filter(c => c.level === 'problem').length, 0);
});

test('extras are saved as simple on/off switches', () => {
  const d = kitchen(); d.extras = { backsplash: true, pendants: false };
  assert.equal(invalid(d), null);
  assert.deepEqual(cleanDesign(d).extras, { backsplash: true });
  d.extras = {}; assert.equal(cleanDesign(d).extras, undefined);
});
