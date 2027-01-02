// Photo mode: the real-light (path-traced) renderer, its clean-up and the dialog. Attack tests included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { despeckle, soften } from '../public/photo-clean.js';

const src = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const img = (w, h, v = 100) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; } return d; };
const px = (d, w, x, y) => Array.from(d.slice((y * w + x) * 4, (y * w + x) * 4 + 3));

test('P1. A single bright speckle (firefly) is removed', () => {
  const w = 9, h = 9, d = img(w, h); const i = (4 * w + 4) * 4; d[i] = d[i + 1] = d[i + 2] = 255;
  despeckle(d, w, h, 2); assert.deepEqual(px(d, w, 4, 4), [100, 100, 100]);
});
test('P2. A real highlight (bigger than one pixel) stays', () => {
  const w = 9, h = 9, d = img(w, h);
  for (let y = 3; y <= 5; y++) for (let x = 3; x <= 5; x++) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 250; }
  despeckle(d, w, h, 2); assert.deepEqual(px(d, w, 4, 4), [250, 250, 250]);
});
test('P3. Softening keeps a hard edge sharp', () => {
  const w = 12, h = 12, d = img(w, h, 30);
  for (let y = 0; y < h; y++) for (let x = 6; x < w; x++) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 220; }
  soften(d, w, h, .6); assert.deepEqual(px(d, w, 5, 6), [30, 30, 30]); assert.deepEqual(px(d, w, 6, 6), [220, 220, 220]);
});
test('P4. Softening fades grain on a flat wall', () => {
  const w = 20, h = 20, d = img(w, h, 120);
  for (let i = 0; i < d.length; i += 4) { const n = ((i * 7919) % 17) - 8; d[i] = d[i + 1] = d[i + 2] = 120 + n; }
  const spread = a => { let lo = 255, hi = 0; for (let y = 4; y < 16; y++) for (let x = 4; x < 16; x++) { const v = a[(y * w + x) * 4]; lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };
  const before = spread(d); soften(d, w, h, .6); assert.ok(spread(d) < before, `${spread(d)} vs ${before}`);
});
test('P5. Wrong image sizes are ignored, never crash or read past the end', () => {
  const d = img(4, 4);
  for (const [w, h] of [[5, 4], [-1, 4], [4.5, 4], [NaN, 4], [1e9, 1e9], [0, 0], ['4', 4]]) { assert.doesNotThrow(() => despeckle(d, w, h)); assert.doesNotThrow(() => soften(d, w, h, .5)); }
});
test('P6. Junk pixel data is ignored', () => {
  for (const junk of [null, undefined, [], 'abc', {}, new Float64Array(64)]) { assert.doesNotThrow(() => despeckle(junk, 4, 4)); assert.doesNotThrow(() => soften(junk, 4, 4, .5)); }
});
test('P7. A huge "passes" number cannot freeze the page (capped at 4)', () => {
  const d = img(50, 50); const t = performance.now(); despeckle(d, 50, 50, 1e9); assert.ok(performance.now() - t < 500);
});
test('P8. Negative or junk strength does nothing', () => {
  const d = img(8, 8); d[0] = 3; const copy = new Uint8ClampedArray(d);
  for (const s of [-1, 0, NaN, 'x', null]) soften(d, 8, 8, s);
  assert.deepEqual(d, copy);
});
test('P9. Clean-up of a full laptop-size photo stays under 2.5 seconds', () => {
  const w = 1400, h = 1000, d = img(w, h); const t = performance.now(); despeckle(d, w, h, 3); soften(d, w, h, .6);
  assert.ok(performance.now() - t < 2500, `${Math.round(performance.now() - t)} ms`);
});
test('P10. Sample count and time limit are clamped (no endless or zero-length photos)', () => {
  const v = src('view3d.js');
  assert.match(v, /samples = Math\.min\(2000, Math\.max\(16, Math\.round\(Number\(samples\) \|\| 400\)\)\);/);
  assert.match(v, /maxMs = Math\.min\(300000, Math\.max\(5000, Number\(maxMs\) \|\| 120000\)\);/);
});
test('P11. Only one photo at a time', () => {
  assert.match(src('view3d.js'), /if \(photoing\) throw new Error\('A photo is already being made\.'\);/);
});
test('P12. The normal 3D drawing pauses while a photo is made (they never fight over the screen)', () => {
  assert.match(src('view3d.js'), /if \(document\.hidden \|\| !onScreen \|\| photoing\) return;/);
});
test('P13. Changing the design mid-photo stops the photo (no picture of an old design)', () => {
  assert.match(src('view3d.js'), /render\(d, sel\) \{ if \(photoing\) photoing\.cancelled = true;/);
});
test('P14. After a photo (done, stopped or failed) lighting, controls and selection are put back', () => {
  const v = src('view3d.js');
  assert.match(v, /scene\.environment = saved\.env; scene\.environmentIntensity = saved\.envI; scene\.background = saved\.bg; controls\.enabled = saved\.ctrl;/);
  assert.match(v, /photoSize\(false\);\n\s*leaveStudio\(\);/);
  assert.equal((v.match(/finish\(\);/g) || []).length >= 4, true);
});
test('P15. Devices without WebGL 2 get a clear message, not a crash', () => {
  assert.match(src('view3d.js'), /it needs WebGL 2/);
});
test('P16. Running out of graphics memory ends the photo politely', () => {
  assert.match(src('view3d.js'), /ran out of graphics memory/);
});
test('P17. The light engine loads only from our own site, only when asked', () => {
  const v = src('view3d.js');
  assert.match(v, /await import\('\.\/vendor\/pathtracer\.js'\)/);
  assert.doesNotMatch(v, /^import .*pathtracer/m);
  const p = src('vendor/pathtracer.js');
  assert.doesNotMatch(p, /https?:\/\/[^\s"']*\.(js|wasm)|importScripts|new Function\(|eval\(/);
  const imports = [...p.matchAll(/from"([^"]+)"/g)].map(m => m[1]);
  assert.ok(imports.every(i => i === './three.module.js'), [...new Set(imports)].join(','));
});
test('P18. Licences are kept for the bundled light engine', () => {
  assert.match(src('vendor/pathtracer.js').slice(0, 400), /MIT/);
  assert.match(src('vendor/PATHTRACER-LICENSE.txt'), /Garrett Johnson/);
});
test('P19. The light engine is small enough (under 260 KB) and never loaded with the page', () => {
  assert.ok(statSync(new URL('../public/vendor/pathtracer.js', import.meta.url)).size < 260_000);
  assert.doesNotMatch(src('planner.html'), /pathtracer/);
});
test('P20. Downloads only ever hand over an image, with a safe file name', () => {
  const p = src('planner.js');
  assert.match(p, /if \(!photoUrl\.startsWith\('data:image\/'\)\) return;/);
  assert.match(p, /design\.name\.replace\(\/\[\^\\w\\- \]\+\/g, ''\)/);
});
test('P21. Closing or pressing Escape stops a photo in progress', () => {
  const p = src('planner.js');
  assert.match(p, /photoDlg\.addEventListener\('cancel', \(\) => view\?\.stopPhoto\(\)\);/);
  assert.match(p, /photoDlg\.addEventListener\('close', \(\) => view\?\.stopPhoto\(\)\);/);
});
test('P22. Photo text on the page is set as text, never as HTML', () => {
  const p = src('planner.js');
  const block = p.slice(p.indexOf('// ---------- Photo:'), p.indexOf("window.addEventListener('beforeunload'"));
  assert.doesNotMatch(block, /innerHTML/);
});
test('P23. Nothing is uploaded: the photo is made and kept on the device', () => {
  const p = src('planner.js');
  const block = p.slice(p.indexOf('// ---------- Photo:'), p.indexOf("window.addEventListener('beforeunload'"));
  assert.doesNotMatch(block, /fetch\(|api\(|XMLHttpRequest|sendBeacon/);
});
test('P24. The selection glow is hidden in the photo and comes back after', () => {
  const v = src('view3d.js');
  assert.match(v, /if \(selected\) \{ selected = null; render\(design, null\); \}/);
  assert.match(v, /if \(saved\.sel\) \{ selected = saved\.sel; render\(design, selected\); \}/);
});
test('P25. The dialog says what is happening at each slow step (never looks frozen)', () => {
  const v = src('view3d.js');
  assert.match(v, /onStage\('Measuring your room/);
  assert.match(v, /onStage\('Warming up your graphics card/);
  assert.match(v, /await nextFrame\(\);/);
});
test('P26. No broken-image icon before the first preview', () => {
  assert.match(src('styles.css'), /\.photo-frame img:not\(\[src\]\) \{ visibility: hidden; \}/);
});
test('P27. Stopping during the warm-up really stops (no photo starts afterwards)', () => {
  assert.equal((src('view3d.js').match(/if \(job\.cancelled\) \{ finish\(\); const e = new Error\('Photo stopped\.'\)/g) || []).length >= 2, true);
});

test('P28. Fast graphics cards trace more rays automatically, but never more than 1,200 per pixel', () => {
  assert.match(src('view3d.js'), /samples = Math\.round\(Math\.min\(1200, Math\.max\(samples, n \/ \(\(t - t0\) \/ 1000\) \* 50\)\)\);/);
});
