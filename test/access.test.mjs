// Real-life use: doors and drawers must open, people must be able to stand at things.
// These come from real mistakes (a fridge with a cabinet in front of its door) and from the
// NKBA kitchen planning guidelines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDesign, addItem, checks } from '../public/design.js';
import { generate } from '../public/jay.js';

const room = (type = 'kitchen', w = 420, d = 360) => { const x = newDesign(type); x.items = []; x.room = { w, d, h: 260 }; return x; };
const kind = (d, k) => checks(d).filter(c => c.kind === k);
const problems = d => checks(d).filter(c => c.level === 'problem');

test('the real case: fridge in the corner with a cabinet in front of its door is a problem, not a "5 cm" tip', () => {
  const d = room();
  const fridge = addItem(d, 'fridge', { x: 35, y: 1 });          // back wall, back-left corner, 68 deep
  const cab = addItem(d, 'base-60', { x: 1, y: 100 });           // left wall, y 70..130: right in front of the fridge
  const p = problems(d).find(c => c.kind === 'access');
  assert.ok(p, 'access problem reported');
  assert.match(p.text, /fridge freezer can't be used/i);
  assert.deepEqual(p.items.sort(), [fridge.uid, cab.uid].sort());
  assert.equal(kind(d, 'corner').length, 0, 'no corner-spacing tip about a fridge');
  assert.ok(!checks(d).some(c => /No clashes/.test(c.text)));
});

test('a normal cabinet in a corner is blocked by the other run; a blind corner cabinet is made for it', () => {
  const d = room();
  addItem(d, 'base-60', { x: 1, y: 30 });                        // left wall in the corner, faces right
  addItem(d, 'base-60', { x: 95, y: 1 });                        // back wall 65..125: in front of its door
  assert.ok(problems(d).some(c => c.kind === 'access'));
  const e = room();
  addItem(e, 'corner-blind', { x: 1, y: 52.5 });                 // left wall 0..105, hidden 60 at the corner
  addItem(e, 'base-60', { x: 95, y: 1 });
  assert.equal(problems(e).length, 0);
});

test('appliance doors that hit each other are a problem (dishwasher across from the oven)', () => {
  const d = room('kitchen', 420, 200);
  addItem(d, 'dishwasher', { x: 200, y: 1 });                    // back wall, door opens 58
  addItem(d, 'range', { x: 200, y: 199 });                       // front wall facing it, 200 - 58 - 62 = 80 apart
  assert.ok(kind(d, 'doors').some(c => c.level === 'problem'));
});

test('the room door swinging into an appliance door is a problem', () => {
  const d = room();
  addItem(d, 'door', { x: 300, y: 360 });
  addItem(d, 'fridge', { x: 419, y: 300 });                      // right wall near the door
  assert.ok(kind(d, 'doors').some(c => /room door/.test(c.text)));
});

test('stools and chairs in the way are a tip, not a problem; wall cabinets never block', () => {
  const d = room();
  addItem(d, 'base-60', { x: 200, y: 1 });
  addItem(d, 'stool', { x: 200, y: 80 });
  addItem(d, 'wall-60', { x: 200, y: 1 });
  assert.equal(problems(d).length, 0);
  assert.ok(kind(d, 'access').some(c => c.level === 'tip' && /stool/.test(c.text)));
});

test('a towel rail where the shower door swings is a problem', () => {
  const d = room('bathroom', 300, 250);
  addItem(d, 'shower', { x: 45, y: 1 });
  addItem(d, 'towel-rail', { x: 1, y: 120 });                    // left wall, inside the door swing
  assert.ok(problems(d).some(c => c.kind === 'access' && /shower/.test(c.text)));
});

test('NKBA: dishwasher 53 cm from the corner, within 91 cm of the sink', () => {
  const d = room();
  addItem(d, 'corner-blind', { x: 1, y: 52.5 });
  addItem(d, 'dishwasher', { x: 95, y: 1 });                     // 65..125: 5 cm from the corner run
  addItem(d, 'sink-90', { x: 350, y: 1 });                       // 305..395: 180 cm away
  assert.ok(kind(d, 'corner').some(c => /dishwasher/.test(c.text)));
  assert.ok(kind(d, 'plumbing').length === 1);
});

test('NKBA: worktop beside the cooker, fridge and sink', () => {
  const d = room();
  addItem(d, 'fridge', { x: 40, y: 1 });
  addItem(d, 'range', { x: 105, y: 1 });                         // fridge on one side, nothing on the other
  addItem(d, 'sink-90', { x: 300, y: 1 });
  const landing = kind(d, 'landing').map(c => c.text).join(' ');
  assert.match(landing, /range cooker/);
  assert.match(landing, /fridge freezer/);
  assert.match(landing, /sink/);
  assert.ok(kind(d, 'heat').length === 1);
});

test('NKBA: work aisles are measured to what is opposite, not around a corner', () => {
  const d = room('kitchen', 420, 250);
  addItem(d, 'base-60', { x: 200, y: 1 });
  addItem(d, 'base-60', { x: 200, y: 249 });                     // 250 - 120 = 130 apart: fine
  assert.equal(kind(d, 'aisle').length, 0);
  const e = room('kitchen', 420, 220);
  addItem(e, 'base-60', { x: 200, y: 1 });
  addItem(e, 'base-60', { x: 200, y: 219 });                     // 100 apart: under 107
  assert.ok(kind(e, 'aisle').some(c => /100 cm/.test(c.text)));
});

test('fridge boxed in on both sides gets a hinge tip', () => {
  const d = room();
  addItem(d, 'tall-60', { x: 30, y: 1 });
  addItem(d, 'fridge', { x: 95, y: 1 });
  addItem(d, 'tall-60', { x: 160, y: 1 });
  assert.ok(kind(d, 'hinge').some(c => /boxed in/.test(c.text)));
});

test('JAY never hands over a room with a problem (every room type, many sizes and wishes)', () => {
  const sizes = ['small', '', 'large', '3 by 3 m', '6 by 5 m', '2.5 x 4 m', '3.2 by 2.6 m'];
  const wishes = ['', 'with an island and 3 stools', 'with a pantry', 'with a bathtub and a shower', 'double vanity', 'with a glider and rug', 'standing desk with books', 'with a sofa for guests'];
  for (const r of ['kitchen', 'bathroom', 'baby nursery', 'home office']) for (const s of sizes) for (const w of wishes) {
    const text = `${s} ${r} ${w}`.trim();
    const bad = problems(generate(text).design);
    assert.equal(bad.length, 0, `${text}: ${bad.map(c => c.text).join(' / ')}`);
  }
});

test('JAY kitchens: blind corner, cooker with worktop both sides, fridge at the open end', () => {
  const { design: d } = generate('kitchen');
  assert.ok(d.items.some(i => i.ref === 'corner-blind'));
  assert.equal(kind(d, 'landing').length, 0);
  assert.equal(kind(d, 'access').length, 0);
  assert.equal(kind(d, 'doors').length, 0);
});
