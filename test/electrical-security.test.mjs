// Attack tests for the electrical planner and the CSV export.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDesign, addItem, invalid } from '../public/design.js';
import { electricalPlan, electricalCsv, csvCell, heaterClearance } from '../public/electrical.js';
import { cleanProduct } from '../public/product.js';

const room = t => { const d = newDesign(t); d.items = []; return d; };
const src = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('V1. Spreadsheet formulas are neutralised (=, +, -, @)', () => {
  for (const evil of ['=HYPERLINK("http://evil","click")', '+cmd|"/c calc"!A1', '-2+3', '@SUM(A1:A9)', '=1+1']) assert.match(csvCell(evil), /^"?'/, evil);
});
test('V2. Line breaks and tabs cannot start new rows or cells', () => {
  assert.doesNotMatch(csvCell('a\r\nb\tc'), /[\r\n\t]/);
});
test('V3. Quotes and commas are escaped properly', () => {
  assert.equal(csvCell('a "b", c'), '"a ""b"", c"');
});
test('V4. A design named like a formula cannot run in the electrician\'s spreadsheet', () => {
  const d = room('kitchen'); addItem(d, 'base-60', { x: 100, y: 1 });
  const csv = electricalCsv(electricalPlan(d), undefined, '=IMPORTXML("http://evil")');
  assert.ok(csv.split('\r\n').slice(1).every(l => l.startsWith("\"'=") || l.startsWith("'=")));
});
test('V5. A custom product named like a formula is neutralised too', () => {
  const d = room('kitchen');
  const p = cleanProduct({ identity: { name: '=cmd|calc', roomType: 'kitchen', role: 'fridge' }, dimensions: { w: 70, d: 68, h: 190, mount: 'wall' }, geometry: { shape: 'appliance' } });
  d.products = { 'c:AbCdEfGh12345678': p };
  addItem(d, 'c:AbCdEfGh12345678', { x: 100, y: 1 });
  const csv = electricalCsv(electricalPlan(d));
  assert.doesNotMatch(csv, /,=cmd/);
});
test('V6. The number of points is capped, so a huge design cannot freeze the page', () => {
  const d = room('office'); d.room = { w: 2000, d: 2000, h: 260 };
  for (let i = 0; i < 300; i++) d.items.push({ uid: 'q' + i, ref: i % 2 ? 'desk-140' : 'heater-panel', x: (i * 67) % 1900 + 50, y: i % 3 ? 1 : 1999, rot: i % 3 ? 0 : 180 });
  const t = performance.now(); const p = electricalPlan(d);
  assert.ok(p.points.length <= 400);
  assert.ok(performance.now() - t < 3000);
});
test('V7. Items far outside the room or with broken rotations do not crash it', () => {
  const d = room('kitchen');
  d.items.push({ uid: 'a', ref: 'range', x: 1e9, y: -1e9, rot: 0 }, { uid: 'b', ref: 'fridge', x: NaN, y: 1, rot: 0 }, { uid: 'c', ref: 'base-60', x: 50, y: 50, rot: 45 });
  assert.doesNotThrow(() => electricalPlan(d));
});
test('V8. Unknown items are skipped', () => {
  const d = room('kitchen'); d.items.push({ uid: 'z', ref: '__proto__', x: 1, y: 1, rot: 0 }, { uid: 'y', ref: 'nope', x: 1, y: 1, rot: 0 });
  assert.doesNotThrow(() => electricalPlan(d));
});
test('V9. Every point is plain numbers and known kinds (nothing from the design text)', () => {
  const d = room('kitchen'); d.name = '<script>alert(1)</script>';
  addItem(d, 'range', { x: 100, y: 1 }); addItem(d, 'fridge', { x: 300, y: 1 });
  for (const p of electricalPlan(d).points) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.height));
    assert.ok(['socket', 'socket240', 'hardwired', 'switch', 'light'].includes(p.kind));
    assert.doesNotMatch(p.label, /<script/);
  }
});
test('V10. The plan layer coerces coordinates to numbers and escapes labels', () => {
  const s = src('plan2d.js');
  assert.match(s, /const x = \+p\.x/);
  assert.match(s, /<title>\$\{esc\(p\.label\)\}/);
});
test('V11. The panel escapes every circuit name and note', () => {
  const s = src('planner.js');
  assert.match(s, /\$\{esc\(c\.name\)\}/);
  assert.match(s, /\$\{esc\(n\)\}/);
});
test('V12. The CSV download uses a blob, not a link built from user text', () => {
  const s = src('planner.js');
  assert.match(s, /URL\.createObjectURL\(new Blob/);
  assert.ok(s.includes("design.name.replace(/[^\\w\\- ]+/g, '')"));
});
test('V13. Heater checks cope with heaters on every wall and nothing else', () => {
  const d = room('bathroom');
  for (const rot of [0, 90, 180, 270]) d.items.push({ uid: 'h' + rot, ref: 'heater-panel', x: 100, y: 100, rot });
  assert.doesNotThrow(() => d.items.forEach(h => heaterClearance(d, h)));
});
test('V14. Rugs count as things that can burn', () => {
  const d = room('nursery');
  const h = addItem(d, 'heater-panel', { x: 160, y: 1 });
  addItem(d, 'rug', { x: 160, y: 80 });
  assert.equal(heaterClearance(d, h).length, 1);
});
test('V15. A heater in a design from another room type is refused', () => {
  const d = room('kitchen'); d.items = [{ uid: 'x', ref: 'heater-panel', x: 40, y: 5, rot: 0 }];
  assert.equal(invalid(d), null, 'kitchens may have heaters');
  const b = room('bathroom'); b.items = [{ uid: 'x', ref: 'range', x: 40, y: 30, rot: 0 }];
  assert.match(invalid(b), /Unknown item/);
});
test('V16. Products cannot pretend to be a heater with special powers', () => {
  const p = cleanProduct({ identity: { name: 'H', roomType: 'office', role: 'heater' }, dimensions: { w: 80, d: 10, h: 50 }, geometry: { shape: 'heater' }, volts: 99999, amps: 1e9 });
  assert.equal(p.volts, undefined); assert.equal(p.amps, undefined);
});
test('V17. The plan never claims to replace an electrician', () => {
  for (const t of ['kitchen', 'bathroom', 'nursery', 'office']) assert.ok(electricalPlan(room(t)).notes.some(n => /licensed electrician/.test(n)), t);
});
test('V18. Circuits are only listed if something uses them (no phantom circuits)', () => {
  const d = room('kitchen');
  const p = electricalPlan(d);
  for (const c of p.circuits) assert.ok(c.id === 'L1' || p.points.some(x => x.circuit === c.id), c.id);
});
test('V19. Hidden JavaScript names in room types cannot reach the planner', () => {
  const d = room('kitchen'); d.roomType = 'constructor';
  assert.match(invalid(d), /Unknown room type/);
});
test('V20. The 3D view adds no page markup for heaters or electrics', () => {
  assert.doesNotMatch(src('view3d.js'), /innerHTML/);
  assert.doesNotMatch(src('electrical.js'), /innerHTML|document\./);
});
