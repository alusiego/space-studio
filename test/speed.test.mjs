// Speed budgets. Every feature we add has to stay inside these, or the tests fail and we fix it before it ships.
// Budgets are set at about 3-5 times today's real timings, so a slow machine still passes but a real slowdown can't hide.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { generate } from '../public/jay.js';
import { checks, place, cleanDesign } from '../public/design.js';
import { fixOptions } from '../public/fixes.js';
import { electricalPlan } from '../public/electrical.js';
import { autoFix } from '../public/fit.js';

const time = (f, n = 20) => { f(); const a = performance.now(); for (let i = 0; i < n; i++) f(); return (performance.now() - a) / n; };
const big = generate('walnut luxury kitchen 6 by 5 m with an island, glass cabinets, wine cooler and aquarium').design;
const cj = (() => { const { design } = generate('walnut luxury kitchen 6 by 5 m with an island'); place(design, design.items.find(i => i.ref === 'range'), 0, 40, true); return design; })();
const budget = (name, ms, limit) => assert.ok(ms < limit, `${name} took ${ms.toFixed(1)} ms (budget ${limit} ms)`);

test('design checks run on every change: under 8 ms for a full kitchen', () => budget('checks', time(() => checks(big)), 8));
test('design checks for 120 items: under 60 ms', () => {
  const d = structuredClone(big); d.room = { w: 1500, d: 1200, h: 260 };
  for (let i = 0; d.items.length < 120; i++) d.items.push({ ...big.items[i % big.items.length], uid: 'p' + i, x: 50 + (i * 37) % 1400, y: 50 + (i * 53) % 1100 });
  budget('checks 120', time(() => checks(d), 5), 60);
});
test('JAY designs a room in under 150 ms', () => budget('JAY', time(() => generate('walnut luxury kitchen 6 by 5 m with an island'), 5), 150));
test('electrical plan in under 5 ms', () => budget('electrics', time(() => electricalPlan(big)), 5));
test('cleaning a design for saving in under 5 ms', () => budget('clean', time(() => cleanDesign(structuredClone(big))), 5));
test('Tidy up in under 50 ms', () => budget('tidy', time(() => autoFix(structuredClone(cj)), 5), 50));
test('fix options: under 400 ms per problem (they run in the background, never blocking the page)', () => {
  const p = checks(cj).filter(c => c.level === 'problem');
  budget('fix options', time(() => p.forEach((c, i) => fixOptions(cj, c, undefined, i)), 3) / Math.max(1, p.length), 400);
});
test('fix options run in a background worker, not on the page', () => {
  const p = readFileSync(new URL('../public/planner.js', import.meta.url), 'utf8');
  assert.match(p, /new Worker\('\.\/fix-worker\.js', \{ type: 'module' \}\)/);
});

// Download size: what a visitor's phone has to fetch. Compressed sizes, like the server sends.
const dir = new URL('../public/', import.meta.url);
const gz = f => gzipSync(readFileSync(new URL(f, dir)), { level: 6 }).length;
test('our own code stays under 150 KB compressed', () => {
  const total = readdirSync(dir).filter(f => /\.(js|css|html)$/.test(f)).reduce((n, f) => n + gz(f), 0);
  assert.ok(total < 150_000, `${Math.round(total / 1024)} KB`);
});
test('the 3D library is the minified build (under 900 KB, was 2.1 MB)', () => {
  const total = ['three.core.js', 'three.module.js', 'OrbitControls.js', 'RoomEnvironment.js'].reduce((n, f) => n + statSync(new URL('vendor/' + f, dir)).size, 0);
  assert.ok(total < 900_000, `${Math.round(total / 1024)} KB`);
  assert.match(readFileSync(new URL('vendor/three.core.js', dir), 'utf8').slice(0, 200), /@license[\s\S]*MIT/, 'licence notice kept');
});
test('the server sends fingerprints so repeat visits only download what changed', () => {
  const s = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(s, /if-none-match/); assert.match(s, /writeHead\(304/);
});
