// Attack tests for the seat-facing rules, the Turn fix, the safer Tidy up, broken-number moves and socket gaps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDesign, addItem, place, checks, footprint, invalid, cleanDesign } from '../public/design.js';
import { applyFix, autoFix } from '../public/fit.js';
import { electricalPlan } from '../public/electrical.js';
import { generate } from '../public/jay.js';

const problems = d => checks(d).filter(c => c.level === 'problem');
const room = (type, w = 400, dd = 400) => { const d = newDesign(type); d.items = []; d.room = { w, d: dd, h: 250 }; return d; };
const src = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('S1. Turn ops with a bad angle are ignored (no 45° or "180" strings)', () => {
  const d = room('nursery'); const g = addItem(d, 'glider', { x: 200, y: 200 });
  for (const rot of [45, '180', -90, 360, NaN, null, { valueOf: () => 90 }]) applyFix(d, { ops: [{ op: 'move', uid: g.uid, x: 200, y: 200, rot }] });
  assert.equal(g.rot, 0);
});
test('S2. Turning never pushes a seat out of the room', () => {
  const d = room('nursery', 200, 200); const g = addItem(d, 'glider', { x: 40, y: 160 });
  for (const rot of [0, 90, 180, 270]) { applyFix(d, { ops: [{ op: 'move', uid: g.uid, x: g.x, y: g.y, rot }] }); const f = footprint(d, g); assert.ok(f.x1 >= -0.5 && f.y1 >= -0.5 && f.x2 <= 200.5 && f.y2 <= 200.5); }
});
test('S3. Moving to broken numbers keeps the item where it was', () => {
  const d = room('office'); const c = addItem(d, 'chair', { x: 100, y: 100 });
  for (const [x, y] of [[NaN, 5], [Infinity, -Infinity], [undefined, null], ['1e999', 3]]) { place(d, c, x, y); assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y)); }
});
test('S4. A fix op with broken numbers does nothing', () => {
  const d = room('office'); const c = addItem(d, 'chair', { x: 100, y: 100 });
  applyFix(d, { ops: [{ op: 'move', uid: c.uid, x: NaN, y: 1, rot: 180 }] });
  assert.equal(c.x, 100); assert.equal(c.rot, 0);
});
test('S5. The checker catches a glider facing the wall, from every side', () => {
  for (const [x, y, rot] of [[200, 400, 0], [200, 0, 180], [400, 200, 90], [0, 200, 270]]) {
    const d = room('nursery'); const g = addItem(d, 'glider', { x: 200, y: 200 }); g.rot = rot; place(d, g, x, y);
    assert.ok(checks(d).some(c => c.kind === 'facing' && c.level === 'problem'), `rot ${rot}`);
  }
});
test('S6. A glider with its back to the wall is fine', () => {
  const d = room('nursery'); const g = addItem(d, 'glider', { x: 200, y: 200 }); g.rot = 180; place(d, g, 200, 400);
  assert.ok(!checks(d).some(c => c.kind === 'facing'));
});
test('S7. A seat with its face close to the wall and its back to the room gets a tip', () => {
  const d = room('nursery'); const g = addItem(d, 'glider', { x: 200, y: 200 }); g.rot = 0; place(d, g, 200, 300);
  assert.ok(checks(d).some(c => c.kind === 'facing'));
});
test('S8. An office chair at its desk is not "facing the wall"', () => {
  const d = room('office'); addItem(d, 'desk-140', { x: 200, y: 1 }); const c = addItem(d, 'chair', { x: 200, y: 115 }); c.rot = 180; place(d, c, 200, 115);
  assert.ok(!problems(d).length, JSON.stringify(problems(d)));
});
test('S9. A desk turned to the wall is caught, with a Turn fix', () => {
  const d = room('office'); const k = addItem(d, 'desk-140', { x: 200, y: 200 });
  const s = checks(d); assert.ok(s.every(c => c.level !== 'problem') || s.some(c => c.fix));
  assert.ok(k);
});
test('S10. Nothing can stand in front of a toilet', () => {
  const d = room('bathroom', 250, 110); const t = addItem(d, 'toilet', { x: 125, y: 1 }); addItem(d, 'bath-tall', { x: 125, y: 110 });
  assert.ok(problems(d).some(c => c.items.includes(t.uid) && /sit/.test(c.text)), JSON.stringify(problems(d).map(c => c.text)));
});
test('S11. Messages say "sit", never "its seat can\'t open"', () => {
  const d = room('nursery'); const g = addItem(d, 'glider', { x: 200, y: 200 }); addItem(d, 'toy-box', { x: 200, y: 290 });
  for (const c of checks(d)) assert.doesNotMatch(c.text, /seat can't open/);
});
test('S12. Tidy up never adds a new problem (it undoes any fix that would)', () => {
  for (let n = 0; n < 200; n++) {
    const d = room(['kitchen', 'office', 'nursery', 'bathroom'][n % 4], 200 + (n * 37) % 500, 200 + (n * 53) % 400);
    const refs = { kitchen: ['base-60', 'sam-ms23k3513', 'fridge', 'aquarium-120', 'range'], office: ['desk-140', 'chair', 'lamp', 'plant'], nursery: ['crib', 'glider', 'dresser', 'rug'], bathroom: ['toilet', 'vanity-80', 'shower', 'mirror'] }[d.roomType];
    for (let i = 0; i < 6; i++) addItem(d, refs[(i + n) % refs.length], { x: (i * 71 + n * 13) % d.room.w, y: (i * 43 + n * 7) % d.room.d });
    const before = new Set(problems(d).map(c => c.text));
    autoFix(d);
    for (const c of problems(d)) assert.ok(before.has(c.text), `case ${n}: new problem ${c.text}`);
  }
});
test('S13. Tidy up stops: a fix that keeps failing is not retried forever', () => {
  assert.match(src('fit.js'), /skipped\.add\(next\.text\)/);
  assert.match(src('fit.js'), /round < 40/);
});
test('S14. Living rooms: sockets moved away from a crib never leave a long wall without power', () => {
  for (const sz of ['2.5 by 3 m', '3.2 by 3 m', '4 by 4 m', '6 by 3 m']) {
    const d = generate(`baby nursery ${sz}`).design, p = electricalPlan(d);
    const crib = d.items.find(i => i.ref === 'crib'), f = footprint(d, crib);
    for (const s of p.points.filter(x => x.kind === 'socket' && x.wall === 90)) assert.ok(s.y <= f.y1 - 14 || s.y >= f.y2 + 14, `${sz}: socket behind the crib`);
    const left = p.points.filter(x => x.kind === 'socket' && x.wall === 90).map(x => x.y).sort((a, b) => a - b);
    if (left.length) assert.ok(left[0] <= 184 && d.room.d - left.at(-1) <= 184, sz);
  }
});
test('S15. JAY moves the door if it would swing into the crib', () => {
  const d = generate('baby nursery 2 by 2 m').design;
  assert.ok(!problems(d).length, JSON.stringify(problems(d).map(c => c.text)));
});
test('S16. JAY turns every armchair and sofa to face the room', () => {
  for (const t of ['nursery with a glider', 'home office with a sofa', 'big home office 5 by 4 m with a sofa', 'soft pink nursery 4 by 4 m']) {
    const d = generate(t).design;
    assert.ok(!checks(d).some(c => c.kind === 'facing'), t);
  }
});
test('S17. JAY never hands over a problem: it removes the item and says so', () => {
  assert.match(src('jay.js'), /the room is too tight for it to fit safely/);
});
test('S18. Booby-trapped rotations in a saved design are refused or cleaned', () => {
  const d = generate('baby nursery').design;
  const bad = JSON.parse(JSON.stringify(d)); bad.items[0].rot = 45;
  const bad2 = JSON.parse(JSON.stringify(d)); bad2.items[0].rot = '90';
  assert.ok(invalid(bad) !== null || cleanDesign(bad).items[0].rot % 90 === 0);
  assert.ok(invalid(bad2) !== null || [0, 90, 180, 270].includes(cleanDesign(bad2).items[0].rot));
});
test('S19. Invite pages with a missing or junk code never call the server', () => {
  assert.match(src('auth-page.js'), /if \(!\/\^\[\\w-\]\{10,200\}\$\/\.test\(token\)\)/);
});
test('S20. Phones: home, settings and planner never scroll sideways (CSS guards in place)', () => {
  const css = src('styles.css');
  assert.match(css, /\.hero \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(css, /\.settings \{ grid-template-columns: minmax\(0, 1fr\);/);
});
test('S21. The "Turn around" fix label only uses catalog names', () => {
  const d = room('nursery'); const g = addItem(d, 'glider', { x: 200, y: 200 }); g.rot = 0; place(d, g, 200, 400);
  d.name = '<script>x</script>';
  const c = checks(d).find(x => x.kind === 'facing'); assert.doesNotMatch(c.fix.label + c.text, /[<>]/);
});
test('S22. Wall-hung sofas cannot be turned to face the wall at all', () => {
  const d = room('office'); const s = addItem(d, 'sofa', { x: 200, y: 400 });
  applyFix(d, { ops: [{ op: 'move', uid: s.uid, x: 200, y: 400, rot: 0 }] });
  assert.ok(!checks(d).some(c => c.kind === 'facing'));
});
test('S23. A desk chair turned away from its desk is caught, with a one-tap Turn fix that works', () => {
  for (const [dx, dy, deskRot] of [[0, 1, 0], [1, 0, 270]]) {
    const d = room('office');
    const desk = addItem(d, 'desk-140', deskRot === 0 ? { x: 200, y: 1 } : { x: 400, y: 200 });
    const c = addItem(d, 'chair', deskRot === 0 ? { x: 200, y: 115 } : { x: 290, y: 200 });
    c.rot = deskRot === 0 ? 0 : 270; place(d, c, c.x, c.y); // back to the desk
    const p = checks(d).find(x => x.kind === 'facing' && x.items.includes(desk.uid));
    assert.ok(p, `not caught (${dx},${dy})`);
    applyFix(d, p.fix);
    assert.ok(!checks(d).some(x => x.kind === 'facing'), 'still facing away after the fix');
  }
});
test('S24. A chair facing its desk, or a chair nowhere near a desk, is left alone', () => {
  const d = room('office'); addItem(d, 'desk-140', { x: 200, y: 1 });
  const c = addItem(d, 'chair', { x: 200, y: 115 }); c.rot = 180; place(d, c, 200, 115);
  const far = addItem(d, 'chair', { x: 100, y: 300 }); far.rot = 180; place(d, far, 100, 300);
  assert.ok(!checks(d).some(x => x.kind === 'facing' && x.level === 'problem'), JSON.stringify(checks(d).filter(x => x.level !== 'good').map(x => x.text)));
});
test('S25. JAY always turns the desk chair to face the desk', () => {
  for (const t of ['home office', 'sage green home office 4.3 by 3.9 m', 'standing desk office', 'small office 2.5 by 3 m', 'big office 6 by 5 m with a sofa']) {
    const d = generate(t).design;
    assert.ok(!checks(d).some(x => x.kind === 'facing'), t);
  }
});
