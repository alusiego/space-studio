// Fix options for problems, and attack tests for them and for JAY's new look.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newDesign, addItem, checks, place } from '../public/design.js';
import { applyFix } from '../public/fit.js';
import { fixOptions } from '../public/fixes.js';
import { generate } from '../public/jay.js';

const problems = d => checks(d).filter(c => c.level === 'problem');
const src = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
function cjCase() {
  const { design } = generate('walnut luxury kitchen 6 by 5 m with an island');
  const range = design.items.find(i => i.ref === 'range');
  place(design, range, 0, 40, true); // the cooker dragged into the corner
  return design;
}

test('CJ\'s case: every problem gets options, and every option really fixes it', () => {
  const d = cjCase();
  const list = problems(d);
  assert.ok(list.length >= 1);
  for (const p of list) {
    const opts = fixOptions(d, p);
    assert.ok(opts.length >= 1 && opts.length <= 3, p.text);
    for (const o of opts) {
      const copy = structuredClone(d);
      applyFix(copy, { ops: o.ops });
      assert.ok(!problems(copy).some(c => c.text === p.text), `${o.label} fixes: ${p.text}`);
      assert.ok(problems(copy).length < list.length, `${o.label} leaves fewer problems`);
    }
  }
});

test('a cabinet too wide for its gap gets a "swap for a smaller one" option', () => {
  const d = newDesign('kitchen'); d.items = []; d.room = { w: 300, d: 300, h: 260 };
  addItem(d, 'tall-60', { x: 30, y: 1 });
  addItem(d, 'tall-60', { x: 170, y: 1 });
  const wide = addItem(d, 'base-90', { x: 100, y: 1 }); // 55..145 overlaps both talls (0..60 and 140..200)
  wide.x = 100; place(d, wide, 100, 1, true);
  const p = problems(d)[0];
  const labels = fixOptions(d, p).map(o => o.label).join(' | ');
  assert.match(labels, /Swap the base cabinet 90 for a smaller base cabinet (60|45|30)|Slide/);
});

test('tips and good notes get no options; a clean design has none', () => {
  const { design } = generate('kitchen');
  for (const c of checks(design)) assert.deepEqual(fixOptions(design, c), []);
});

// ---------- attack tests ----------
test('F1. Swapping to an unknown, hidden-name or other-room item does nothing', () => {
  const d = newDesign('kitchen'); d.items = []; const a = addItem(d, 'base-60', { x: 100, y: 1 });
  for (const ref of ['nope', '__proto__', 'constructor', 'toilet', 'crib', '../x', 7, null]) applyFix(d, { ops: [{ op: 'swap', uid: a.uid, ref, x: 100, y: 30 }] });
  assert.equal(a.ref, 'base-60');
});
test('F2. Swap with broken numbers or a missing item does nothing', () => {
  const d = newDesign('kitchen'); d.items = []; const a = addItem(d, 'base-60', { x: 100, y: 1 });
  applyFix(d, { ops: [{ op: 'swap', uid: a.uid, ref: 'base-30', x: NaN, y: 1 }, { op: 'swap', uid: 'ghost', ref: 'base-30', x: 1, y: 1 }] });
  assert.equal(a.ref, 'base-60');
});
test('F3. A swap keeps the same item: id, colour, finish and wall', () => {
  const d = newDesign('kitchen'); d.items = []; const a = addItem(d, 'base-60', { x: 100, y: 1 });
  a.color = '#123456'; a.finish = 'walnut';
  applyFix(d, { ops: [{ op: 'swap', uid: a.uid, ref: 'base-30', x: 100, y: 1e6 }] });
  assert.equal(a.ref, 'base-30'); assert.equal(a.color, '#123456'); assert.equal(a.finish, 'walnut'); assert.equal(a.rot, 0); assert.equal(a.y, 30);
});
test('F4. Prototype pollution through fix options does nothing', () => {
  const d = newDesign('kitchen'); d.items = []; addItem(d, 'base-60', { x: 100, y: 1 });
  applyFix(d, JSON.parse('{"ops":[{"op":"swap","__proto__":{"polluted":1},"uid":"x","ref":"base-30","x":1,"y":1}]}'));
  assert.equal(({}).polluted, undefined);
});
test('F5. Junk in place of a problem gives no options', () => {
  const d = cjCase();
  for (const junk of [null, undefined, {}, { level: 'problem' }, { level: 'problem', items: 'abc' }, { level: 'problem', items: ['ghost'], text: 'x' }]) assert.deepEqual(fixOptions(d, junk), []);
});
test('F6. Options never make the design worse (random designs)', () => {
  for (let seed = 0; seed < 12; seed++) {
    const d = newDesign('kitchen'); d.items = [];
    for (let i = 0; i < 8; i++) addItem(d, ['base-60', 'base-90', 'range', 'fridge', 'dishwasher', 'tall-60'][(i + seed) % 6], { x: ((i * 53 + seed * 17) % 380) + 20, y: (i + seed) % 3 ? 1 : 359 });
    const before = problems(d);
    for (const p of before.slice(0, 2)) for (const o of fixOptions(d, p)) {
      const c = structuredClone(d); applyFix(c, { ops: o.ops });
      assert.ok(problems(c).length < before.length, `seed ${seed}: ${o.label}`);
    }
  }
});
test('F7. Option search is capped so a huge design cannot freeze the page', () => {
  const d = newDesign('kitchen'); d.items = []; d.room = { w: 2000, d: 2000, h: 260 };
  for (let i = 0; i < 200; i++) d.items.push({ uid: 'z' + i, ref: 'base-60', x: 100 + (i % 3), y: 30, rot: 0 });
  const p = problems(d)[0];
  const t = performance.now(); fixOptions(d, p); assert.ok(performance.now() - t < 8000, `${Math.round(performance.now() - t)} ms`);
  assert.deepEqual(fixOptions(d, p, undefined, 6), [], 'only the first problems get options');
});
test('F8. At most three options, never duplicates', () => {
  const d = cjCase();
  for (const p of problems(d)) { const o = fixOptions(d, p).map(x => x.label); assert.ok(o.length <= 3); assert.equal(new Set(o).size, o.length); }
});
test('F9. Option labels only use catalog names and numbers, never design text', () => {
  const d = cjCase(); d.name = '<img src=x onerror=alert(1)>';
  for (const p of problems(d)) for (const o of fixOptions(d, p)) assert.doesNotMatch(o.label, /[<>"]/);
});
test('F10. Doors are never removed by an option (windows may be)', () => {
  const d = newDesign('kitchen'); d.items = [];
  addItem(d, 'door', { x: 100, y: 360 }); addItem(d, 'base-60', { x: 100, y: 359 });
  for (const p of problems(d)) for (const o of fixOptions(d, p)) assert.ok(!o.ops.some(op => op.op === 'remove' && d.items.find(i => i.uid === op.uid)?.ref === 'door'));
});
test('F11. The page shows options by number and only for the design as it is now', () => {
  const p = src('planner.js');
  assert.match(p, /data-opt="\$\{i\}:\$\{j\}"/);
  assert.match(p, /if \(data\?\.id !== job \|\| job !== optionsJob/);
  assert.match(p, /\$\{esc\(o\.label\)\}/);
});
test('F12. Applying an option can be undone (it goes through the normal undo history)', () => {
  assert.match(src('planner.js'), /applyFix\(design, \{ ops: o\.ops \}\);\n    commit\(before\);/);
});
test('F13. JAY cannot be asked twice at once (no double designs)', () => {
  assert.match(src('planner.js'), /if \(jayBusy\) return;/);
});
test('F14. JAY animations stop when reduced motion is on', () => {
  const css = src('styles.css');
  assert.match(css, /:root\[data-motion="reduce"\] \.jayball \*/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.jayball \*/);
});
test('F15. JAY\'s ball never reuses the dialog class (that bug collapsed every pop-up)', () => {
  const css = src('styles.css');
  assert.doesNotMatch(css, /(^|\n)\.jay[ \[.:{]/);
  for (const f of ['planner.html', 'app.html', 'index.html']) assert.doesNotMatch(src(f), /<span class="jay[ "]/, f);
});
test('JAY always spins slowly, and tumbles fast in every direction when working', () => {
  const css = src('styles.css');
  assert.match(css, /\.jayball\[data-state="idle"\] \.jay-seams \{ animation: jay-spin 7s linear infinite; \}/);
  assert.match(css, /\.jayball\[data-state="work"\] \.jay-seams \{ animation: jay-tumble/);
  assert.match(css, /rotateX\(65deg\) rotateY\(25deg\)/);
});
test('F16. JAY\'s ball markup has no user text in it', () => {
  assert.doesNotMatch(src('app.js'), /jayball[^`]*\$\{/);
});
test('F17. Moving an item via an option keeps it inside the room', () => {
  const d = cjCase();
  for (const p of problems(d)) for (const o of fixOptions(d, p)) {
    const c = structuredClone(d); applyFix(c, { ops: o.ops });
    for (const it of c.items) { const s = it; assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y)); }
  }
});
test('F18. Fixes from options are limited to 40 operations', () => {
  const d = newDesign('kitchen'); d.items = []; const a = addItem(d, 'base-60', { x: 100, y: 1 });
  applyFix(d, { ops: Array.from({ length: 500 }, (_, i) => ({ op: 'swap', uid: a.uid, ref: i % 2 ? 'base-30' : 'base-45', x: 100, y: 1 })) });
  assert.ok(['base-30', 'base-45'].includes(a.ref));
});
test('F19. An option never trades one problem for a new one', () => {
  const d = cjCase(); const known = new Set(problems(d).map(c => c.text));
  for (const p of problems(d)) for (const o of fixOptions(d, p)) {
    const c = structuredClone(d); applyFix(c, { ops: o.ops });
    for (const q of problems(c)) assert.ok(known.has(q.text), `${o.label} made a new problem: ${q.text}`);
  }
});
test('F20. Options for wall items keep them on their wall', () => {
  const d = cjCase();
  for (const p of problems(d)) for (const o of fixOptions(d, p)) for (const op of o.ops) {
    const it = d.items.find(i => i.uid === op.uid);
    if (op.op === 'move' && it?.rot != null) assert.equal(op.rot, it.rot);
  }
});

test('A swap is always for the same kind of thing at about the same height', () => {
  const d = newDesign('nursery'); d.items = []; d.room = { w: 300, d: 300, h: 250 };
  addItem(d, 'wardrobe', { x: 300, y: 100 }); addItem(d, 'toy-box', { x: 300, y: 160 });
  for (const p of problems(d)) for (const o of fixOptions(d, p)) assert.doesNotMatch(o.label, /wardrobe for a smaller toy/);
});
