import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDesign, addItem, checks, footprint } from '../public/design.js';
import { snapItem, bestFill, fitChecks, applyFix, autoFix, limits, span } from '../public/fit.js';

const kitchen = () => { const d = newDesign('kitchen'); d.items = []; return d; };
const back = (d, ref, x) => addItem(d, ref, { x, y: 1 });          // on the back wall at centre x
const left = (d, ref, y) => addItem(d, ref, { x: 1, y });          // on the left wall at centre y
const kinds = (d, kind) => fitChecks(d).filter(c => c.kind === kind);

test('dragging a cabinet near a neighbour clicks it flush', () => {
  const d = kitchen();
  back(d, 'base-60', 100);                 // spans 70..130
  const b = back(d, 'base-60', 250);
  const r = snapItem(d, b, 168, 30);       // would span 138..198: 8 cm gap
  assert.equal(r.snapped, true);
  assert.deepEqual(span(d, b), [130, 190]);
  assert.equal(r.guides.length, 1);
});

test('no snap when the edge is far away', () => {
  const d = kitchen();
  back(d, 'base-60', 100);
  const b = back(d, 'base-60', 250);
  assert.equal(snapItem(d, b, 200, 30).snapped, false);
  assert.deepEqual(span(d, b), [170, 230]);
});

test('corner cabinets on the side wall take the corner, and the run snaps to them', () => {
  const d = kitchen();
  left(d, 'base-60', 30);                  // left wall, in the back corner, 60 deep
  assert.equal(limits(d, 0, 'base').start, 60);
  const b = back(d, 'base-60', 200);
  snapItem(d, b, 96, 30);                  // left edge at 66: 6 cm from the corner cabinet
  assert.deepEqual(span(d, b), [60, 120]);
});

test('wall cabinets snap to the cabinet edges below them', () => {
  const d = kitchen();
  back(d, 'base-90', 145);                 // 100..190
  const w = addItem(d, 'wall-60', { x: 300, y: 1 });
  snapItem(d, w, 135, 17.5);               // would be 105..165: 5 cm off the base edge at 100
  assert.deepEqual(span(d, w), [100, 160]);
});

test('free items line up with other items', () => {
  const d = kitchen();
  const isl = addItem(d, 'island', { x: 210, y: 220 });
  const st = addItem(d, 'stool', { x: 100, y: 300 });
  snapItem(d, st, 206, 300);               // centre 4 cm off the island's centre
  assert.equal(st.x, isl.x);
});

test('best mix of cabinet widths', () => {
  assert.deepEqual(bestFill(75, [90, 60, 45, 30]).pieces, [45, 30]);
  assert.deepEqual(bestFill(150, [90, 60, 45, 30]).pieces, [90, 60]);
  const odd = bestFill(100, [90, 60, 45, 30]);
  assert.equal(odd.used, 90); assert.equal(odd.left, 10); assert.deepEqual(odd.pieces, [90]);
  assert.deepEqual(bestFill(10, [30]).pieces, []);
  assert.deepEqual(bestFill(-5, [30]).pieces, []);
});

test('small gaps are found and the fix closes them', () => {
  const d = kitchen();
  back(d, 'base-60', 30);                  // 0..60, in the corner
  back(d, 'base-60', 98);                  // 68..128: 8 cm gap
  const [g] = kinds(d, 'gap');
  assert.ok(g && g.fix.auto);
  assert.match(g.text, /8 cm gap/);
  applyFix(d, g.fix);
  assert.equal(kinds(d, 'gap').length, 0);
  assert.deepEqual(span(d, d.items[1]), [60, 120]);
});

test('open wall between cabinets can be filled with the right widths', () => {
  const d = kitchen();
  back(d, 'sink-90', 45);                  // 0..90
  back(d, 'range', 255);                   // 225..285: 135 cm open
  const [f] = kinds(d, 'fill');
  assert.ok(f, 'fill suggestion');
  assert.match(f.text, /135 cm/);
  applyFix(d, f.fix);
  assert.equal(d.items.length, 4);         // 90 + 45
  assert.equal(checks(d).filter(c => c.level === 'problem').length, 0);
  assert.equal(kinds(d, 'fill').length, 0);
});

test('cabinets meeting in a corner get a 5 cm tip', () => {
  const d = kitchen();
  left(d, 'base-60', 30);
  back(d, 'base-60', 90);                  // 60..120, flush against the corner cabinet
  const [c] = kinds(d, 'corner');
  assert.ok(c && c.fix.auto);
  applyFix(d, c.fix);
  assert.deepEqual(span(d, d.items[1]), [65, 125]);
  assert.equal(kinds(d, 'corner').length, 0, '5 cm is the target, so no new tip');
  // A 2 cm gap at the corner is also moved to 5 cm, not closed to zero.
  const e = kitchen(); left(e, 'base-60', 30); back(e, 'base-60', 92);
  autoFix(e);
  assert.deepEqual(span(e, e.items[1]), [65, 125]);
});

test('wall cabinet slightly off the base below: tip and automatic fix', () => {
  const d = kitchen();
  back(d, 'base-60', 130);                 // 100..160
  addItem(d, 'wall-60', { x: 134, y: 1 }); // 104..164
  const [a] = kinds(d, 'align');
  assert.ok(a);
  assert.equal(autoFix(d) >= 1, true);
  assert.equal(kinds(d, 'align').length, 0);
});

test('a microwave with no worktop under it is floating, and the fix puts it on one', () => {
  const d = kitchen();
  back(d, 'base-60', 60);
  const m = addItem(d, 'sam-ms23k3513', { x: 300, y: 1 });
  const [f] = kinds(d, 'floating');
  assert.equal(f.level, 'problem');
  applyFix(d, f.fix);
  assert.equal(kinds(d, 'floating').length, 0);
  assert.equal(m.x, 60);
});

test('the same item twice in one spot is reported once as a duplicate, not an overlap', () => {
  const d = kitchen();
  back(d, 'base-60', 100);
  back(d, 'base-60', 100);
  const all = checks(d);
  assert.equal(all.filter(c => /overlap/.test(c.text)).length, 0);
  assert.equal(kinds(d, 'duplicate').length, 1);
  autoFix(d);
  assert.equal(d.items.length, 1);
});

test('kitchen safety: cooker under a window, next to the fridge, with no worktop; dishwasher far from sink', () => {
  const d = kitchen();
  addItem(d, 'window', { x: 200, y: 1 });
  back(d, 'range', 200);
  back(d, 'fridge', 135);                  // touching the range's left side
  back(d, 'tall-60', 260);                 // tall unit on the right: no worktop either side
  assert.equal(kinds(d, 'safety').length, 1);
  assert.equal(kinds(d, 'heat').length, 1);
  assert.ok(kinds(d, 'landing').some(c => /range cooker/.test(c.text)));
  left(d, 'sink-90', 200);
  addItem(d, 'dishwasher', { x: 419, y: 200 });
  assert.equal(kinds(d, 'plumbing').length, 1);
});

test('checks speak inches when asked', () => {
  const d = kitchen();
  back(d, 'base-60', 30); back(d, 'base-60', 98);
  back(d, 'sink-90', 300);
  const inch = n => `${Math.round(n / 2.54)} in`;
  const text = checks(d, inch).map(c => c.text).join(' ');
  assert.doesNotMatch(text, /\d cm/);
  assert.match(text, /3 in gap/);
});

test('fixes from outside cannot break a design', () => {
  const d = kitchen();
  const a = back(d, 'base-60', 100);
  const before = JSON.stringify(d);
  assert.equal(applyFix(d, null), false);
  assert.equal(applyFix(d, { ops: 'nope' }), false);
  applyFix(d, { ops: [{ op: 'move', uid: 'nobody', x: 1, y: 1 }, { op: 'move', uid: a.uid, x: NaN, y: 1 }, { op: 'add', ref: '../evil', x: 1, y: 1 }, { op: 'eval', code: 'x' }, null, 7] });
  assert.equal(JSON.stringify(d), before);
  applyFix(d, JSON.parse('{"ops":[{"op":"add","ref":"base-30","x":300,"y":1,"__proto__":{"hacked":true}}]}'));
  assert.equal(({}).hacked, undefined);
  applyFix(d, { ops: Array.from({ length: 500 }, () => ({ op: 'add', ref: 'base-30', x: 200, y: 1 })) });
  assert.ok(d.items.length <= 42, 'capped');
  applyFix(d, { ops: [{ op: 'move', uid: a.uid, x: 1e9, y: -1e9 }] });
  const f = footprint(d, a);
  assert.ok(f.x2 <= d.room.w && f.y1 >= 0, 'moves stay inside the room');
});

test('loose furniture in other rooms is not nagged about small gaps; mirrors are centred', () => {
  const b = newDesign('bathroom'); b.items = [];
  addItem(b, 'vanity-80', { x: 150, y: 1 });
  addItem(b, 'mirror', { x: 155, y: 1 });
  const [a] = fitChecks(b).filter(c => c.kind === 'align');
  assert.match(a.text, /off centre/);
  autoFix(b);
  assert.equal(b.items[1].x, 150);
  const o = newDesign('office'); o.items = [];
  addItem(o, 'bookcase', { x: 45, y: 1 }); // 5 cm from the wall
  assert.equal(fitChecks(o).filter(c => c.kind === 'gap').length, 0);
});

test('autoFix stops and never loops forever', () => {
  const d = kitchen();
  for (let i = 0; i < 6; i++) back(d, 'base-30', 20 + i * 37);  // a row of 7 cm gaps
  const n = autoFix(d);
  assert.ok(n >= 1 && n <= 30);
  assert.equal(kinds(d, 'gap').length, 0);
});

test('feet and inches never show 12″', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { len } = await import('../public/settings.js');
  const S = { units: 'in' };
  assert.equal(len(91.4, S), '3′ 0″');
  assert.equal(len(60.9, S), '2′ 0″');
  assert.equal(len(30, S), '12″');
});
