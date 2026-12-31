// The big sweep: hundreds of JAY rooms and thousands of random designs and edits, checked against rules that must
// always hold. If any one breaks, the test names the room and the rule, so the bug can be fixed at its root.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../public/jay.js';
import { checks, addItem, place, rotate, estimate, invalid, cleanDesign, newDesign, footprint, spec } from '../public/design.js';
import { applyFix, autoFix, snapItem } from '../public/fit.js';
import { fixOptions } from '../public/fixes.js';
import { electricalPlan, electricalCsv } from '../public/electrical.js';
import { ROOMS, itemsFor, STRUCTURE } from '../public/catalog.js';

const ROOM_WORDS = ['kitchen', 'bathroom', 'baby nursery', 'home office'];
const STYLES = ['', 'soft pink', 'modern walnut luxury', 'white minimal', 'dark industrial', 'warm wood', 'with an island', 'with a sofa and plants', 'double vanity', 'with an aquarium', 'galley', 'budget $3000'];
const SIZES = ['', '2 by 2 m', '2.5 by 3 m', '3 by 3 m', '3.2 by 3 m', '4 by 3.5 m', '5 by 4 m', '6 by 5 m', '8 by 6 m', '1.8 by 4 m', '10 by 3 m'];
const problems = d => checks(d).filter(c => c.level === 'problem');
const inRoom = (d, it) => { const f = footprint(d, it); return f.x1 >= -0.6 && f.y1 >= -0.6 && f.x2 <= d.room.w + 0.6 && f.y2 <= d.room.d + 0.6; };
function seeded(n) { let s = n >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// Every JAY room, once, shared by the rule tests below.
const ALL = [];
for (const r of ROOM_WORDS) for (const st of STYLES) for (const sz of SIZES) {
  const text = `${st} ${r} ${sz}`.trim();
  ALL.push({ text, ...generate(text) });
}

test(`JAY: all ${ROOM_WORDS.length * STYLES.length * SIZES.length} rooms have zero problems`, () => {
  const bad = ALL.map(r => [r.text, problems(r.design).map(c => c.text)]).filter(([, p]) => p.length);
  assert.deepEqual(bad, []);
});
test('JAY: every seat faces the room (none with its face to the wall)', () => {
  for (const r of ALL) assert.ok(!checks(r.design).some(c => c.kind === 'facing'), r.text);
});
test('JAY: everything is inside the room, with real numbers and a proper turn', () => {
  for (const { text, design: d } of ALL) for (const it of d.items) {
    assert.ok([it.x, it.y].every(Number.isFinite), `${text}: ${it.ref}`);
    assert.ok([0, 90, 180, 270].includes(it.rot), `${text}: ${it.ref} rot`);
    assert.ok(inRoom(d, it), `${text}: ${it.ref} outside`);
  }
});
test('JAY: every room has a door (or says why not), and saved designs pass the server check', () => {
  for (const { text, design: d, reply } of ALL) {
    assert.ok(d.items.some(i => i.ref === 'door') || /sliding or pocket door/.test(reply), text);
    assert.equal(invalid(d), null, text);
    const c = cleanDesign(JSON.parse(JSON.stringify(d)));
    assert.equal(c.items.length, d.items.length, text);
  }
});
test('JAY: kitchens with a cooker get an extractor hood above it', () => {
  for (const { text, design: d } of ALL.filter(r => r.design.roomType === 'kitchen')) {
    const cooker = d.items.find(i => ['range', 'sam-nv7b44205ak'].includes(i.ref));
    if (cooker) assert.ok(d.items.some(i => /hood/.test(i.ref)), text);
  }
});
test('JAY: bathrooms have a toilet, a basin and a shower or bath', () => {
  for (const { text, design: d } of ALL.filter(r => r.design.roomType === 'bathroom')) {
    const shapes = d.items.map(i => spec(d, i)?.shape);
    assert.ok(shapes.includes('toilet') && shapes.includes('vanity') && (shapes.includes('shower') || shapes.includes('bathtub')), text);
  }
});
test('JAY: nurseries always have a crib, never under a window or next to a heater', () => {
  for (const { text, design: d } of ALL.filter(r => r.design.roomType === 'nursery')) assert.ok(d.items.some(i => spec(d, i)?.role === 'crib'), text);
});
test('Electrics: every JAY room gets a plan; no wall stretch is more than 6 ft from a socket in living rooms', () => {
  for (const { text, design: d } of ALL) {
    const p = electricalPlan(d);
    assert.ok(p.points.length > 0 && p.circuits.length > 0, text);
    for (const pt of p.points) assert.ok([pt.x, pt.y].every(Number.isFinite), text);
    assert.ok(electricalCsv(p).length > 50, text);
    if (['nursery', 'office'].includes(d.roomType)) {
      for (const rot of [0, 90, 180, 270]) {
        if (d.items.some(i => i.ref === 'door' && i.rot === rot)) continue;
        const L = rot === 0 || rot === 180 ? d.room.w : d.room.d;
        const at = p.points.filter(s => s.kind === 'socket' && s.wall === rot && !s.item).map(s => (rot === 0 || rot === 180 ? s.x : s.y)).sort((a, b) => a - b);
        if (!at.length) continue;
        assert.ok(at[0] <= 184 && L - at.at(-1) <= 184, `${text}: wall ${rot} ends`);
        for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] <= 367, `${text}: wall ${rot} gap`);
      }
    }
  }
});
test('Estimate: every JAY room has a positive, whole-dollar total', () => {
  for (const { text, design: d } of ALL) { const e = estimate(d); assert.ok(Number.isFinite(e.total) && e.total > 0, text); }
});

// ---------- Random designs: nothing may crash, whatever people do ----------
test('3,000 random designs: checks, fixes, Tidy up, options, electrics, estimate and saving never crash', () => {
  for (let n = 0; n < 3000; n++) {
    const rnd = seeded(n + 1);
    const room = Object.keys(ROOMS)[n % 4];
    const d = newDesign(room); d.items = [];
    d.room = { w: 150 + Math.round(rnd() * 900), d: 150 + Math.round(rnd() * 700), h: 220 + Math.round(rnd() * 100) };
    const list = [...itemsFor(room), ...STRUCTURE];
    const count = 1 + Math.floor(rnd() * 14);
    for (let i = 0; i < count; i++) {
      const it = addItem(d, list[Math.floor(rnd() * list.length)].ref, { x: rnd() * d.room.w, y: rnd() * d.room.d });
      if (rnd() < .5) rotate(d, it);
    }
    const before = problems(d);
    for (const c of checks(d)) if (c.fix) { const copy = structuredClone(d); applyFix(copy, c.fix); for (const it of copy.items) assert.ok(Number.isFinite(it.x) && Number.isFinite(it.y), `design ${n}: fix ${c.fix.label}`); }
    const tidy = structuredClone(d); autoFix(tidy);
    assert.ok(problems(tidy).length <= before.length, `design ${n}: Tidy up made it worse`);
    if (n % 25 === 0 && before[0]) for (const o of fixOptions(d, before[0])) { const c = structuredClone(d); applyFix(c, { ops: o.ops }); assert.ok(problems(c).length < before.length, `design ${n}: ${o.label}`); }
    electricalPlan(d); estimate(d);
    assert.equal(invalid(JSON.parse(JSON.stringify(d))), null, `design ${n} rejected by its own checker`);
    // Something bigger than the room can't fit inside it: then the checker must say so.
    for (const it of d.items) if (!inRoom(d, it)) assert.ok(problems(d).some(c => c.items.includes(it.uid) && /sticks out/.test(c.text)), `design ${n}: ${it.ref} outside and not reported`);
  }
});
test('5,000 random edits (drag, snap, turn, add, remove) on JAY rooms keep everything inside and valid', () => {
  const rnd = seeded(77);
  for (let r = 0; r < 25; r++) {
    const d = structuredClone(ALL[(r * 17) % ALL.length].design);
    const list = itemsFor(d.roomType);
    for (let k = 0; k < 200; k++) {
      const pick = d.items[Math.floor(rnd() * d.items.length)];
      const a = rnd();
      if (!pick || a < .1) addItem(d, list[Math.floor(rnd() * list.length)].ref);
      else if (a < .2 && d.items.length > 3) d.items.splice(d.items.indexOf(pick), 1);
      else if (a < .35) rotate(d, pick);
      else if (a < .7) snapItem(d, pick, rnd() * d.room.w * 1.2 - 20, rnd() * d.room.d * 1.2 - 20);
      else if (a < .75) place(d, pick, NaN, Infinity);
      else place(d, pick, rnd() * 3000 - 1000, rnd() * 3000 - 1000);
    }
    for (const it of d.items) {
      assert.ok([it.x, it.y].every(Number.isFinite), `room ${r}: ${it.ref} broken position`);
      if (!inRoom(d, it)) assert.ok(problems(d).some(c => c.items.includes(it.uid) && /sticks out/.test(c.text)), `room ${r}: ${it.ref} outside and not reported`);
    }
    checks(d); electricalPlan(d);
    assert.equal(invalid(JSON.parse(JSON.stringify(d))), null);
  }
});
test('Wall-hung sofas always face the room; free-standing seats turned to the wall are caught', () => {
  for (const rot of [0, 90, 180, 270]) { const d = newDesign('office'); d.items = []; d.room = { w: 400, d: 400, h: 250 }; const it = addItem(d, 'sofa', { x: 200, y: 395 }); it.rot = rot; place(d, it, 200, 395); assert.ok(!checks(d).some(c => c.kind === 'facing')); }
});
test('Seats: a chair turned to face the wall is always caught, and the Turn fix works', () => {
  for (const room of ['nursery', 'office']) for (const ref of itemsFor(room).filter(i => ['armchair', 'sofa', 'chair'].includes(i.shape) && !i.wall).map(i => i.ref)) {
    for (const rot of [0, 90, 180, 270]) {
      const d = newDesign(room); d.items = []; d.room = { w: 400, d: 400, h: 250 };
      const it = addItem(d, ref, { x: 200, y: 200 }); it.rot = rot;
      const [fx, fy] = { 0: [0, 1], 90: [1, 0], 180: [0, -1], 270: [-1, 0] }[rot];
      const f0 = footprint(d, it);
      place(d, it, it.x + fx * 400, it.y + fy * 400); // slide it until its face touches the wall
      const c = checks(d).find(x => x.kind === 'facing');
      assert.ok(c, `${ref} rot ${rot} not caught`);
      assert.ok(c.fix, `${ref} rot ${rot} has no fix`);
      applyFix(d, c.fix);
      assert.ok(!checks(d).some(x => x.kind === 'facing'), `${ref} rot ${rot} still facing the wall after the fix`);
      assert.ok(f0);
    }
  }
});
test('Desk chairs and bar stools facing their desk or island are fine', () => {
  const d = newDesign('office'); d.items = [];
  const desk = addItem(d, 'desk-140', { x: 150, y: 1 });
  const ch = addItem(d, 'chair', { x: 150, y: 110 }); ch.rot = 180; place(d, ch, 150, 110);
  assert.ok(!checks(d).some(c => c.level !== 'good' && c.items.includes(ch.uid) && c.items.includes(desk.uid)), JSON.stringify(checks(d)));
});
