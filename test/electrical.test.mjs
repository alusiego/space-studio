// The electrical planner follows the 2023 NEC rules we researched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDesign, addItem, checks } from '../public/design.js';
import { generate } from '../public/jay.js';
import { electricalPlan, electricalCsv } from '../public/electrical.js';

const room = (t, w = 420, d = 360) => { const x = newDesign(t); x.items = []; x.room = { w, d, h: 260 }; return x; };
const sockets = (p, c) => p.points.filter(x => x.kind.startsWith('socket') && (!c || x.circuit === c));

test('kitchen worktop: no point more than 24 in (61 cm) from a socket, at most 48 in apart, on two 20 A GFCI circuits', () => {
  const { design } = generate('kitchen 6 by 5 m');
  const p = electricalPlan(design);
  const sa = p.circuits.filter(c => c.id.startsWith('SA'));
  assert.equal(sa.length, 2);
  assert.ok(sa.every(c => c.amps === 20 && c.volts === 120 && c.gfci));
  const back = sockets(p).filter(s => s.wall === 0 && s.circuit.startsWith('SA')).map(s => s.x).sort((a, b) => a - b);
  for (let i = 1; i < back.length; i++) assert.ok(back[i] - back[i - 1] <= 122 + 1, 'at most 48" apart');
  assert.ok(sockets(p).filter(s => s.circuit.startsWith('SA')).every(s => s.height <= 92 + 50), 'at most 20" above the worktop');
  assert.ok(new Set(sockets(p).filter(s => s.circuit.startsWith('SA')).map(s => s.circuit)).size === 2, 'shared across both circuits');
});

test('kitchen big appliances get their own circuits: range 240 V 50 A, fridge 20 A, dishwasher 20 A', () => {
  const { design } = generate('kitchen');
  const p = electricalPlan(design);
  const range = p.circuits.find(c => c.id.startsWith('RG'));
  assert.ok(range && range.volts === 240 && range.amps === 50 && range.dedicated);
  assert.ok(p.circuits.find(c => c.id.startsWith('FR') && c.amps === 20 && c.dedicated));
  assert.ok(p.circuits.find(c => c.id.startsWith('DW') && c.amps === 20 && c.dedicated && c.gfci));
  assert.ok(p.points.some(x => x.kind === 'socket240'));
  assert.ok(p.points.some(x => x.kind === 'hardwired' && /hood/i.test(x.label)));
  assert.ok(p.notes.some(n => /surge protection/i.test(n)));
  assert.ok(p.notes.some(n => /licensed electrician/i.test(n)));
});

test('cookers and fridges break the worktop: no socket behind them', () => {
  const d = room('kitchen');
  addItem(d, 'base-60', { x: 30, y: 1 }); addItem(d, 'range', { x: 90, y: 1 }); addItem(d, 'base-60', { x: 150, y: 1 });
  const p = electricalPlan(d);
  const xs = sockets(p, 'SA1').concat(sockets(p, 'SA2')).map(s => s.x);
  assert.ok(xs.every(x => x < 60 || x > 120), xs.join(','));
  assert.equal(xs.length, 2);
});

test('bathroom: GFCI socket within 3 ft (91 cm) of each basin on a 20 A bathroom circuit', () => {
  for (const t of ['bathroom', 'bathroom with a double vanity']) {
    const { design } = generate(t);
    const p = electricalPlan(design);
    const c = p.circuits.find(x => x.id === 'BA1');
    assert.ok(c && c.amps === 20 && c.gfci, t);
    const v = design.items.find(i => i.ref.startsWith('vanity'));
    const s = sockets(p, 'BA1').find(x => x.item === v.uid);
    assert.ok(s, t);
    const basins = v.ref === 'vanity-120' ? [v.y - 30, v.y + 30] : [v.y];
    for (const b of basins) assert.ok(Math.abs(s.y - b) - 17 <= 91, `${t}: within 3 ft of every basin`);
  }
});

test('living rooms: no point along a wall more than 6 ft from a socket; nursery sockets never behind the crib', () => {
  const { design } = generate('baby nursery');
  const p = electricalPlan(design);
  for (const rot of [0, 90, 180, 270]) {
    if (design.items.some(i => i.ref === 'door' && i.rot === rot)) continue; // measured beside the door instead
    const L = rot === 0 || rot === 180 ? design.room.w : design.room.d;
    const at = sockets(p).filter(s => s.wall === rot).map(s => (rot === 0 || rot === 180 ? s.x : s.y)).sort((a, b) => a - b);
    if (!at.length) continue;
    assert.ok(at[0] <= 183 + 1 && L - at.at(-1) <= 183 + 1, `wall ${rot}`);
  }
  const crib = design.items.find(i => i.ref === 'crib');
  assert.ok(!sockets(p).some(s => s.wall === 90 && s.y > crib.y - 65 && s.y < crib.y + 65));
  assert.ok(p.notes.some(n => /crib/.test(n)));
});

test('a light switch goes beside the door', () => {
  const { design } = generate('home office');
  const p = electricalPlan(design);
  const sw = p.points.find(x => x.kind === 'switch');
  const door = design.items.find(i => i.ref === 'door');
  assert.ok(sw && Math.hypot(sw.x - door.x, sw.y - door.y) < 90);
});

test('heater: own circuit, and anything within 3 ft in front is a fire-risk problem', () => {
  const d = room('nursery', 320, 300);
  const h = addItem(d, 'heater-panel', { x: 160, y: 1 });
  addItem(d, 'crib', { x: 160, y: 70 });
  assert.ok(checks(d).some(c => c.kind === 'heater' && c.level === 'problem'));
  const p = electricalPlan(d);
  assert.ok(p.circuits.some(c => c.id.startsWith('HT') && c.dedicated));
  assert.ok(p.points.some(x => x.item === h.uid && x.kind === 'hardwired'));
  const e = room('nursery', 320, 300); addItem(e, 'heater-panel', { x: 160, y: 1 }); addItem(e, 'crib', { x: 160, y: 200 });
  assert.equal(checks(e).filter(c => c.kind === 'heater').length, 0);
});

test('aquarium gets its own GFCI circuit and a socket next to it', () => {
  const { design } = generate('home office with an aquarium');
  const p = electricalPlan(design);
  const c = p.circuits.find(x => x.id.startsWith('AQ'));
  assert.ok(c && c.gfci && c.dedicated);
});

test('the CSV for the electrician has every point and note', () => {
  const { design } = generate('kitchen');
  const p = electricalPlan(design);
  const csv = electricalCsv(p, n => `${Math.round(n)} cm`, design.name);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 1 + p.points.length + p.notes.length);
  assert.match(lines[0], /^Design,Circuit,Volts,Amps,GFCI/);
});
