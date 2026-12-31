// Procedural textures, drawn in the browser on a canvas: wood grain, marble veins, granite speckle,
// brushed metal, concrete, terrazzo, and floors laid as planks, herringbone or tiles.
// No image files are downloaded. One texture covers 100 cm of surface; geometry UVs are in metres.
import * as THREE from './vendor/three.module.js';
import { FINISHES, FLOOR_FINISHES } from './materials.js';

const SIZE = 512;
const cache = new Map();

// Small deterministic noise, so the same finish always looks the same.
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function noise2(seed) {
  const r = rng(seed), N = 64, g = Array.from({ length: N * N }, r);
  const at = (x, y) => g[((y % N + N) % N) * N + ((x % N + N) % N)];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const s = t => t * t * (3 - 2 * t), u = s(xf), v = s(yf);
    const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * u;
    const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * u;
    return a + (b - a) * v;
  };
}
const fbm = (n, x, y, oct = 4) => { let t = 0, a = .5, f = 1; for (let i = 0; i < oct; i++) { t += a * n(x * f, y * f); a *= .5; f *= 2; } return t; };
const hex = c => { const v = parseInt(c.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const clamp = v => Math.max(0, Math.min(255, v));

function canvas() { const c = document.createElement('canvas'); c.width = c.height = SIZE; return c; }
function pixels(fn) {
  const c = canvas(), ctx = c.getContext('2d'), img = ctx.createImageData(SIZE, SIZE), d = img.data;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const [r, g, b] = fn(x, y), i = (y * SIZE + x) * 4;
    d[i] = clamp(r); d[i + 1] = clamp(g); d[i + 2] = clamp(b); d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Wood: growth rings that wander, long streaks along the grain, open pores, optional knots, strips or bamboo nodes. */
function woodPixels(f, seed = 7) {
  const [R, G, B] = hex(f.color), w = f.grain || {};
  const n = noise2(seed), m = noise2(seed + 11);
  const knots = Array.from({ length: w.knots || 0 }, (_, i) => ({ x: (i * 173 + 90) % SIZE, y: (i * 311 + 140) % SIZE, r: 10 + (i % 3) * 5 }));
  return (x, y) => {
    // The grain runs along y. Rings: distance across the board, bent by noise.
    const u = x / SIZE, v = y / SIZE;
    let bend = fbm(n, u * 3, v * 0.7) * 1.8;
    for (const k of knots) { const dx = x - k.x, dy = (y - k.y) * .35, dd = Math.hypot(dx, dy); if (dd < k.r * 6) bend += (k.r * 6 - dd) / (k.r * 6) * 2.5 * Math.sign(dx || 1); }
    const ring = Math.sin((u * (w.rings || 30) + bend) * Math.PI * 2) * .5 + .5;
    const streak = (fbm(m, u * 40, v * 1.2, 3) - .5) * (w.streak || .4);
    const pore = (w.pores || 0) * (m(x * .9, y * .08) > .78 ? -.25 : 0);
    let k = 1 - (w.contrast || .2) * Math.pow(ring, 3) + streak * .35 + pore * .5;
    if (w.strips) { const s = Math.floor(u * w.strips); k *= .92 + ((s * 37) % 7) / 50; if ((u * w.strips) % 1 < .008) k *= .7; }
    if (w.nodes && (v * 3) % 1 < .012) k *= .75;
    for (const kn of knots) { const dd = Math.hypot(x - kn.x, (y - kn.y) * .6); if (dd < kn.r) k *= .55 + dd / kn.r * .3; }
    return [R * k, G * k, B * k];
  };
}

function marblePixels(f, seed = 3) {
  const [R, G, B] = hex(f.color), [VR, VG, VB] = hex(f.vein.color), n = noise2(seed);
  return (x, y) => {
    const u = x / SIZE, v = y / SIZE;
    const t = fbm(n, u * 4, v * 4, 5);
    const vein = Math.pow(1 - Math.abs(Math.sin((u * 2.2 + v * 1.3 + t * 3.2) * Math.PI)), 28 / (f.vein.width || 1)) * (f.vein.amount ?? .8);
    const cloud = (fbm(n, u * 9 + 5, v * 9, 3) - .5) * .06;
    const k = 1 + cloud;
    return [R * k + (VR - R) * vein, G * k + (VG - G) * vein, B * k + (VB - B) * vein];
  };
}
function specklePixels(f, seed = 5) {
  const [R, G, B] = hex(f.color), [DR, DG, DB] = hex(f.speck.dark), r = rng(seed), n = noise2(seed);
  const dots = new Float32Array(SIZE * SIZE); for (let i = 0; i < dots.length; i++) dots[i] = r();
  return (x, y) => {
    const s = dots[y * SIZE + x] < f.speck.amount ? .6 + dots[(x * 7 + y) % dots.length] * .4 : 0;
    const k = 1 + (fbm(n, x / 40, y / 40, 3) - .5) * .08;
    return [R * k + (DR - R) * s, G * k + (DG - G) * s, B * k + (DB - B) * s];
  };
}
function brushedPixels(f, seed = 9) {
  const [R, G, B] = hex(f.color), n = noise2(seed);
  return (x, y) => { const k = 1 + (n(x * .02, y * 3) - .5) * .12 + (n(x * .3, y * 9) - .5) * .05; return [R * k, G * k, B * k]; };
}
function concretePixels(f, seed = 13) {
  const [R, G, B] = hex(f.color), n = noise2(seed), r = rng(seed);
  return (x, y) => { const k = 1 + (fbm(n, x / 60, y / 60, 5) - .5) * .22 + (r() - .5) * .05 - (n(x * .9, y * .9) > .93 ? .12 : 0); return [R * k, G * k, B * k]; };
}
function terrazzoPixels(f, seed = 17) {
  const [R, G, B] = hex(f.color), n = noise2(seed);
  const chips = ['#7f8c8d', '#c0392b', '#d4ac6e', '#2c3e50', '#bdc3c7'].map(hex);
  return (x, y) => {
    const cell = n(x / 9, y / 9), pick = Math.floor(n(x / 9 + 50, y / 9) * 5) % 5;
    if (cell > .72) { const [cr, cg, cb] = chips[pick]; return [cr, cg, cb]; }
    const k = 1 + (n(x / 30, y / 30) - .5) * .05; return [R * k, G * k, B * k];
  };
}

/** Tiles laid in a brick pattern with grout lines; each tile a slightly different tone (handmade tiles more). */
function subwayCanvas(f, seed) {
  const c = canvas(), ctx = c.getContext('2d'), px = SIZE / 100, r = rng(seed);
  const t = f.tile, tw = t.w * px, th = t.h * px;
  ctx.fillStyle = t.grout; ctx.fillRect(0, 0, SIZE, SIZE);
  const [R, G, B] = hex(f.color);
  for (let row = 0, y = 0; y < SIZE; row++, y += th) {
    for (let x = (row % 2) * -tw / 2; x < SIZE; x += tw) {
      const k = 1 + (r() - .5) * 2 * t.vary;
      ctx.fillStyle = `rgb(${clamp(R * k)},${clamp(G * k)},${clamp(B * k)})`;
      ctx.fillRect(x + 1, y + 1, tw - 2, th - 2);
      ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(x + 1, y + 1, tw - 2, 1.5); // glaze catching the light
    }
  }
  return c;
}

function finishCanvas(id) {
  const f = FINISHES[id];
  if (f.tex === 'subway') return subwayCanvas(f, [...id].reduce((t, ch) => t * 31 + ch.charCodeAt(0), 7));
  const fn = { wood: woodPixels, marble: marblePixels, speckle: specklePixels, brushed: brushedPixels, concrete: concretePixels, terrazzo: terrazzoPixels }[f.tex];
  return fn ? pixels(fn(f, [...id].reduce((t, ch) => t * 31 + ch.charCodeAt(0), 7))) : null;
}

function toTexture(c, repeat = 1) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  return t;
}

/** Colour texture for a finish (or null if it is a plain colour). One tile = 100 cm. */
export function finishTexture(id) {
  if (!FINISHES[id]?.tex) return null;
  if (!cache.has(id)) cache.set(id, toTexture(finishCanvas(id)));
  return cache.get(id);
}

/** Floor texture: planks, herringbone, tiles, checker, carpet or plain. One tile = 100 cm. */
export function floorTexture(key) {
  const fl = FLOOR_FINISHES[key];
  if (!fl) return null;
  const ck = 'floor:' + key;
  if (cache.has(ck)) return cache.get(ck);
  const c = canvas(), ctx = c.getContext('2d');
  const base = fl.finish ? finishCanvas(fl.finish) : null;
  const px = SIZE / 100; // pixels per centimetre
  if (fl.lay === 'planks') {
    const pw = 20 * px, len = [120, 90, 150, 105, 135];
    for (let row = 0; row * pw < SIZE; row++) {
      let x = -((row * 37) % 5) * 22 * px, i = row;
      while (x < SIZE) {
        const L = len[i++ % len.length] * px;
        ctx.save(); ctx.beginPath(); ctx.rect(x, row * pw, L, pw); ctx.clip();
        // each plank shows a different part of the grain, turned to run along the plank
        ctx.translate(x, row * pw); ctx.rotate(-Math.PI / 2); ctx.drawImage(base, (i * 97) % 300, 0, pw * 1.2, SIZE, -pw, 0, pw, L);
        ctx.restore();
        ctx.fillStyle = `rgba(0,0,0,${.04 + (i % 3) * .025})`; ctx.fillRect(x, row * pw, L, pw);
        ctx.fillStyle = 'rgba(40,28,18,.45)'; ctx.fillRect(x, row * pw, 1.2, pw);
        x += L;
      }
      ctx.fillStyle = 'rgba(40,28,18,.45)'; ctx.fillRect(0, row * pw, SIZE, 1.2);
    }
  } else if (fl.lay === 'herringbone') {
    const w = 10 * px, L = 50 * px;
    ctx.drawImage(base, 0, 0);
    for (let y = -L; y < SIZE + L; y += w * 2) for (let x = -L; x < SIZE + L; x += L) {
      for (const dir of [1, -1]) {
        ctx.save(); ctx.translate(x + (dir > 0 ? 0 : w), y); ctx.rotate(dir * Math.PI / 4);
        ctx.drawImage(base, Math.abs(Math.round((x + y) * 3)) % 300 + 50, 50, w, L, 0, 0, w, L);
        ctx.fillStyle = `rgba(0,0,0,${dir > 0 ? .06 : .1})`; ctx.fillRect(0, 0, w, L);
        ctx.strokeStyle = 'rgba(40,28,18,.45)'; ctx.lineWidth = 1; ctx.strokeRect(0, 0, w, L);
        ctx.restore();
      }
    }
  } else if (fl.lay === 'tiles' || fl.lay === 'checker') {
    const t = (fl.tile || 60) * px;
    for (let j = 0; j * t < SIZE; j++) for (let i = 0; i * t < SIZE; i++) {
      if (fl.lay === 'checker') { ctx.fillStyle = (i + j) % 2 ? '#1f1f20' : '#efede8'; ctx.fillRect(i * t, j * t, t, t); }
      else ctx.drawImage(base, (i * 131 + j * 71) % (SIZE - t), (j * 89 + i * 43) % (SIZE - t), t, t, i * t, j * t, t, t);
    }
    ctx.strokeStyle = fl.grout || '#bdb8ae'; ctx.lineWidth = 2;
    for (let k = 0; k <= SIZE; k += t) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k, SIZE); ctx.moveTo(0, k); ctx.lineTo(SIZE, k); ctx.stroke(); }
  } else if (fl.lay === 'carpet') {
    const n = noise2(21), [R, G, B] = hex(fl.color);
    return cache.set(ck, toTexture(pixels((x, y) => { const k = 1 + (n(x * .8, y * .8) - .5) * .1 + (n(x / 30, y / 30) - .5) * .04; return [R * k, G * k, B * k]; }))).get(ck);
  } else ctx.drawImage(base, 0, 0);
  return cache.set(ck, toTexture(c)).get(ck);
}
