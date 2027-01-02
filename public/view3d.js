// The 3D view. Units are centimetres. Room centre is at x=0, z=0; y is up.
// An item at rot 0 faces +z (into the room), matching the plan's +y.
import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { spec, footprint, place } from './design.js';
import { FLOORS } from './catalog.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { RoundedBoxGeometry } from './vendor/RoundedBoxGeometry.js';
import { cleanFireflies, despeckle, guidedDenoise } from './photo-clean.js';
import { buildDecor } from './staging.js';
import { FINISHES, FLOOR_FINISHES, kelvin } from './materials.js';
import { finishTexture, floorTexture } from './textures.js';

const mats = new Map();
const WINDOW_GLASS = new THREE.MeshStandardMaterial({ color: '#9fbfd8', emissive: new THREE.Color('#cfe2f1'), emissiveIntensity: .5, roughness: .1 });
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: .72, metalness: 0, ...opts }));
  return mats.get(key);
}
const shade = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
const safeHex = c => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#cccccc');

// Real finishes (wood, metal, stone, glass…). 'high' quality uses MeshPhysicalMaterial with clear coat,
// brushed-metal anisotropy, fabric sheen and glass transmission; 'low' uses the cheaper standard material.
let QUALITY = 'high';
const fmats = new Map();
function finishMat(id, tint) {
  const f = FINISHES[id] || FINISHES['satin-paint'];
  const color = safeHex(f.tint && tint ? tint : f.color);
  const key = `${id}|${color}|${QUALITY}`;
  if (fmats.has(key)) return fmats.get(key);
  const map = finishTexture(id);
  const base = { color: map ? '#ffffff' : color, roughness: f.roughness, metalness: f.metalness, ...(map ? { map } : {}) };
  let m;
  if (QUALITY === 'low') m = new THREE.MeshStandardMaterial(base);
  else {
    const extra = {};
    if (f.clearcoat) Object.assign(extra, { clearcoat: f.clearcoat, clearcoatRoughness: f.clearcoatRoughness ?? .1 });
    if (f.anisotropy) Object.assign(extra, { anisotropy: f.anisotropy, anisotropyRotation: Math.PI / 2 });
    if (f.sheen) Object.assign(extra, { sheen: f.sheen, sheenRoughness: f.sheenRoughness ?? .5, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), .4) });
    if (f.transmission) Object.assign(extra, { transmission: f.transmission, ior: f.ior || 1.5, thickness: f.thickness || .5, transparent: true });
    m = new THREE.MeshPhysicalMaterial({ ...base, ...extra });
  }
  fmats.set(key, m);
  return m;
}
const luminance = hex => { const c = new THREE.Color(safeHex(hex)); return .2126 * c.r + .7152 * c.g + .0722 * c.b; };
/** Which finish an item's body uses when nobody picked one. */
function defaultFinish(s, it, room) {
  if (['appliance', 'range', 'oven', 'microwave'].includes(s.shape)) {
    if (it.color) return 'gloss-lacquer';
    return room.appliances || (luminance(s.color) > .35 ? 'stainless-brushed' : 'black-stainless');
  }
  if (['bathtub', 'toilet'].includes(s.shape)) return 'ceramic-gloss';
  if (['sofa', 'armchair'].includes(s.shape)) return 'linen';
  return 'satin-paint';
}

/** Box UVs in metres, so wood grain and stone keep their real size on every surface. */
function worldUv(geo, w, h, d) {
  const uv = geo.attributes.uv, faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * faces[f][0] / 100, uv.getY(i) * faces[f][1] / 100);
  }
  uv.needsUpdate = true;
  return geo;
}
/** UVs for any shape, projected from its main facing side, in metres (so grain and tiles keep their real size). */
function boxUv(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const [u, v] = ax >= ay && ax >= az ? [p.getZ(i), p.getY(i)] : ay >= az ? [p.getX(i), p.getZ(i)] : [p.getX(i), p.getY(i)];
    uv.setXY(i, u / 100 + .5, v / 100 + .5);
  }
  uv.needsUpdate = true;
  return geo;
}
/**
 * Real things have softly rounded edges that catch the light; perfectly sharp boxes read as "computer".
 * Every box gets a small rounded edge (up to 1.2 cm), unless it's paper-thin or the 3D quality is set to low.
 * Shapes are shared between identical boxes to save memory.
 */
const geoCache = new Map();
function boxGeo(w, h, d) {
  const r = Math.min(1.2, Math.min(w, h, d) * .18);
  const round = QUALITY !== 'low' && r >= .35;
  const key = `${round ? 'r' : 'b'}|${w.toFixed(1)}|${h.toFixed(1)}|${d.toFixed(1)}`;
  let geo = geoCache.get(key);
  if (!geo) {
    geo = round ? boxUv(new RoundedBoxGeometry(w, h, d, 2, r)) : worldUv(new THREE.BoxGeometry(w, h, d), w, h, d);
    if (geoCache.size > 3000) geoCache.clear();
    geoCache.set(key, geo);
  }
  return geo;
}
function box(g, w, h, d, x, y, z, material) {
  const m = new THREE.Mesh(boxGeo(w, h, d), material);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m); return m;
}
function cyl(g, rTop, rBot, h, x, y, z, material, seg = 24) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), material);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m); return m;
}

/** Build a simple, readable model for each kind of item. Footprint is centred; front faces +z. */
function build(s, color, it = {}, room = {}) {
  const g = new THREE.Group();
  const { w, d, h } = s;
  const bodyId = it.finish && FINISHES[it.finish] ? it.finish : defaultFinish(s, it, room);
  const bf = FINISHES[bodyId];
  const body = finishMat(bodyId, color);
  const dark = bf.tint ? finishMat(bodyId, shade(color, .78)) : body;
  const metal = finishMat(room.handles && FINISHES[room.handles] ? room.handles : 'stainless-brushed');
  const counter = finishMat(room.worktop && FINISHES[room.worktop] ? room.worktop : 'white-quartz');
  const ceramic = finishMat('ceramic-gloss'), steel = finishMat('stainless-polished');
  // Fitted base units (cabinets, drawers, dishwasher) sit under one continuous worktop, like a real kitchen.
  const underWorktop = s.wall && !s.lift && h >= 80 && h <= 92 && room.kitchen && (['cabinet', 'drawers', 'wine'].includes(s.shape) || (s.shape === 'appliance' && h < 100));
  if (underWorktop) { box(g, w, 4, d + 2, 0, h - 4, 1, counter); }
  const H = underWorktop ? h - 4 : h; // the unit itself is the worktop thickness shorter
  const handle = (x, y, parent = g) => box(parent, Math.min(14, w * .3), 1.5, 2, x, y, d / 2 + 1, metal);
  // Moving parts: doors swing on their hinge, drawers slide, appliance doors drop down. The view animates them.
  const parts = g.userData.parts = [];
  const inside = mat('#efece6', { roughness: .8 }), shadowInside = mat('#3a3631', { roughness: .9 });
  /** A door hinged on one side. Returns its group; things added to it move with the door. */
  function swingDoor(x, y, width, height, hingeLeft, material = body, z = d / 2 - 1, thick = 2) {
    const pivot = new THREE.Group();
    pivot.position.set(x + (hingeLeft ? -width / 2 : width / 2), y, z + thick / 2);
    const door = new THREE.Group(); door.position.set(hingeLeft ? width / 2 : -width / 2, 0, -thick / 2);
    pivot.add(door); g.add(pivot);
    box(door, width, height, thick, 0, 0, 0, material);
    parts.push({ obj: pivot, kind: 'rotY', open: (hingeLeft ? -1 : 1) * 1.75 });
    return door;
  }
  /** A door hinged at the bottom (dishwasher, oven). */
  function dropDoor(y, width, height, material = body, z = d / 2 - 1, thick = 2) {
    const pivot = new THREE.Group(); pivot.position.set(0, y, z + thick / 2);
    const door = new THREE.Group(); door.position.set(0, 0, -thick / 2);
    pivot.add(door); g.add(pivot);
    box(door, width, height, thick, 0, 0, 0, material);
    parts.push({ obj: pivot, kind: 'rotX', open: 1.5 });
    return door;
  }
  /** A drawer front that slides out. */
  function drawer(y, width, height, out) {
    const grp = new THREE.Group(); g.add(grp);
    box(grp, width, height, 2, 0, y, d / 2 - 1, body);
    box(grp, width - 4, height - 4, d * .7, 0, y + 1, d / 2 - 2 - d * .35, inside);
    parts.push({ obj: grp, kind: 'slideZ', open: out });
    return grp;
  }
  /** The open-able carcass: what you see behind the doors (sides, back and a shelf). */
  function carcassInside(y0, height, depthIn = d - 6) {
    box(g, w - 3, height - 2, .5, 0, y0 + 1, d / 2 - 2.5, shadowInside);
    box(g, w - 4, 1.6, depthIn, 0, y0 + height * .5, d / 2 - 3 - depthIn / 2, inside);
  }
  switch (s.shape) {
    case 'cabinet': {
      // Fitted base units stand on a recessed plinth (toe kick) like real kitchens; the doors start above it.
      const P = underWorktop ? 10 : 0;
      if (P) box(g, w, P, d - 8, 0, 0, -4, finishMat('matte-black'));
      box(g, w, H - P, d - 4, 0, P, -2, body);
      carcassInside(P, H - P);
      const doors = w > 70 ? 2 : 1;
      const blind = s.blind ? Math.min(s.blind, w - 30) : 0;
      const left = (room.blindSide ?? -1) < 0; // which end of the unit is hidden in the corner
      if (blind) box(g, blind, H - P - 2, 2, (left ? -1 : 1) * (w / 2 - blind / 2), P + 1, d / 2 - 1, body);
      for (let i = 0; i < doors; i++) {
        const span = (w - blind) / doors, dw = span - 1, x = -w / 2 + (left ? blind : 0) + (i + .5) * span;
        const hingeLeft = doors === 2 ? i === 0 : true;
        const door = swingDoor(x, P + 1, dw, H - P - 2, hingeLeft);
        box(door, 1.2, Math.min(14, (H - P) * .3), 2, hingeLeft ? dw / 2 - 4 : -dw / 2 + 4, (H - P) * (underWorktop ? .78 : .5) - 1, 1.8, metal);
      }
      break;
    }
    case 'drawers': {
      const P = underWorktop ? 10 : 0;
      if (P) box(g, w, P, d - 8, 0, 0, -4, finishMat('matte-black'));
      box(g, w, H - P, d - 4, 0, P, -2, body);
      box(g, w - 3, H - P - 2, .5, 0, P + 1, d / 2 - 2.5, shadowInside);
      const n = H - P > 75 ? 3 : 2;
      for (let i = 0; i < n; i++) { const dh = (H - P - 2) / n; const dr = drawer(P + 1 + i * dh, w - 1, dh - 1, d * .65); handle(0, P + 1 + i * dh + dh * .6, dr); }
      if (s.ref === 'changing') { box(g, w - 6, 8, d - 6, 0, h, 0, mat('#ffffff')); }
      break;
    }
    case 'sink': {
      box(g, w, h - 4, d - 4, 0, 0, -2, body);
      box(g, w, 4, d, 0, h - 4, 0, counter);
      box(g, w * .55, 1, d * .55, 0, h, -2, steel);
      // Tap: a tall arched spout in the handle finish.
      cyl(g, 1.4, 1.6, 30, 0, h, -d / 2 + 7, metal, 14);
      box(g, 2.4, 2.4, 16, 0, h + 28, -d / 2 + 14, metal);
      carcassInside(0, h - 6);
      const doors = w > 70 ? 2 : 1;
      for (let i = 0; i < doors; i++) {
        const dw = w / doors - 1, x = -w / 2 + (i + .5) * (w / doors), hingeLeft = doors === 2 ? i === 0 : true;
        const door = swingDoor(x, 1, dw, h - 7, hingeLeft);
        box(door, 1.2, 12, 2, hingeLeft ? dw / 2 - 4 : -dw / 2 + 4, (h - 7) * .78, 1.8, metal);
      }
      break;
    }
    case 'appliance': {
      if (H > 150) {
        // Fridge: lit white inside with shelves; the door swings open.
        box(g, w, H, d - 6, 0, 0, -3, body);
        box(g, w - 6, H - 8, .5, 0, 4, d / 2 - 6, mat('#f7f7f5', { emissive: new THREE.Color('#f3f7ff'), emissiveIntensity: .25 }));
        for (let y = 30; y < H - 20; y += 32) box(g, w - 8, 1, d - 14, 0, y, -1, finishMat('clear-glass'));
        const door = swingDoor(0, 0, w - 1, H, true, body, d / 2 - 3, 5);
        box(door, 2, Math.min(60, H * .4), 3, w / 2 - 7, H * .45, 4, metal);
        box(door, w - 2, .6, 1, 0, H * .62, 2.8, dark);
      } else {
        // Dishwasher under the worktop: the door drops down to show the racks.
        box(g, w, H, d - 4, 0, 0, -2, body);
        box(g, w - 4, H - 8, .5, 0, 4, d / 2 - 4.5, mat('#9da3a8', { metalness: 1, roughness: .35 }));
        for (const y of [H * .28, H * .62]) box(g, w - 8, 1, d - 10, 0, y, -2, mat('#8a9096', { roughness: .5 }));
        const door = dropDoor(0, w - 1, H, body, d / 2 - 2);
        if (underWorktop) box(door, w - 8, 1.8, 3, 0, H - 8, 2, metal);
        else box(door, 2, Math.min(60, h * .4), 3, w / 2 - 6, h * .45, 2, metal);
      }
      break;
    }
    case 'range': {
      box(g, w, h - 2, d - 4, 0, 0, -2, body);
      box(g, w, 2, d, 0, h - 2, 0, mat('#1a1c1f', { roughness: .15 }));
      for (const [bx, bz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) cyl(g, 7, 7, 1, bx * w * .22, h, bz * d * .2, mat('#444a52'), 20);
      for (let i = 0; i < 4; i++) cyl(g, 1.4, 1.4, 2, -w * .3 + i * w * .2, h - 9, d / 2 - 1, metal, 12).rotation.x = Math.PI / 2;
      box(g, w - 6, h * .5, .5, 0, h * .14, d / 2 - 4.5, mat('#1b1d20', { emissive: new THREE.Color('#ff7a2e'), emissiveIntensity: .06 }));
      const door = dropDoor(h * .12, w - 2, h * .58, body, d / 2 - 3);
      box(door, w * .8, h * .38, 1, 0, h * .08, 1.4, mat('#202326', { roughness: .1 }));
      box(door, w - 12, 1.6, 3, 0, h * .52, 2.5, metal);
      break;
    }
    case 'oven': {
      box(g, w, h - 4, d - 4, 0, 0, -2, mat('#ffffff'));
      box(g, w, 4, d, 0, h - 4, 0, counter);
      box(g, w - 6, 50, .5, 0, 20, d / 2 - 4.5, mat('#1b1d20', { emissive: new THREE.Color('#ff7a2e'), emissiveIntensity: .06 }));
      const door = dropDoor(18, w - 4, 58, body, d / 2 - 3);
      box(door, w - 14, 34, 1, 0, 8, 1.4, mat('#0c0d0f', { roughness: .15, metalness: .3 }));
      box(door, w - 12, 1.6, 3, 0, 54, 2.5, metal);
      break;
    }
    case 'microwave': {
      box(g, w, h, d, 0, 0, 0, body);
      box(g, w * .66, h - 6, 1, -w * .14, 3, d / 2 + .4, mat('#0c0d0f', { roughness: .15 }));
      box(g, w * .22, h - 8, 1, w * .36, 4, d / 2 + .4, mat('#3b3f44'));
      break;
    }
    case 'island': {
      box(g, w - 20, h - 4, d - 10, 0, 0, -5, body);
      box(g, w, 4, d, 0, h - 4, 0, counter);
      break;
    }
    case 'stool': {
      cyl(g, w / 2, w / 2, 5, 0, h - 5, 0, body);
      for (const a of [0, 1, 2, 3]) { const x = Math.cos(a * Math.PI / 2 + .78) * w * .32, z = Math.sin(a * Math.PI / 2 + .78) * w * .32; cyl(g, 1.3, 1.3, h - 5, x, 0, z, metal, 8); }
      break;
    }
    case 'bathtub': {
      box(g, w, h, d, 0, 0, 0, body);
      box(g, w - 14, 2, d - 14, 0, h - 1.5, 0, ceramic);
      cyl(g, 1.5, 1.5, 14, -w / 2 + 12, h, -d / 2 + 6, metal, 10);
      break;
    }
    case 'shower': {
      box(g, w, 6, d, 0, 0, 0, mat('#ffffff'));
      const glass = QUALITY === 'low' ? mat('#cfe3ea', { transparent: true, opacity: .28, roughness: .05 }) : finishMat('clear-glass');
      box(g, w, h - 6, 1, 0, 6, d / 2 - .5, glass);
      box(g, 1, h - 6, d, w / 2 - .5, 6, 0, glass);
      cyl(g, 9, 9, 1, 0, h - 20, -d / 2 + 14, metal, 20);
      break;
    }
    case 'toilet': {
      box(g, w, 38, 18, 0, 40, -d / 2 + 9, body);
      cyl(g, w * .46, w * .36, 40, 0, 0, d * .12, body, 28);
      box(g, w * .9, 3, d * .62, 0, 40, d * .1, body);
      break;
    }
    case 'vanity': {
      box(g, w, h - 4, d - 2, 0, 0, -1, body);
      box(g, w, 4, d, 0, h - 4, 0, counter);
      const basins = w >= 110 ? [-w / 4, w / 4] : [0];
      for (const x of basins) { cyl(g, 17, 14, 1, x, h, 0, ceramic, 28); cyl(g, 1.1, 1.1, 16, x, h, -d / 2 + 5, metal, 10); }
      carcassInside(2, h - 8);
      { const doors = w > 70 ? 2 : 1; for (let i = 0; i < doors; i++) { const dw = w / doors - 2, x = -w / 2 + (i + .5) * (w / doors), hl = doors === 2 ? i === 0 : true; const dr = swingDoor(x, 2, dw, h - 8, hl, dark); box(dr, 1.2, 12, 2, hl ? dw / 2 - 4 : -dw / 2 + 4, (h - 8) * .75, 1.8, metal); } }
      break;
    }
    case 'mirror': {
      box(g, w, h, d - 2, 0, 0, -1, mat('#d9d4cc'));
      box(g, w - 4, h - 4, 1, 0, 2, d / 2 - 1, finishMat('mirror'));
      break;
    }
    case 'rail': {
      for (const x of [-w / 2 + 2, w / 2 - 2]) cyl(g, 1.5, 1.5, h, x, 0, 0, metal, 10);
      for (let y = 6; y < h; y += 10) { const bar = box(g, w, 2, 2, 0, y, 0, metal); bar.castShadow = false; }
      break;
    }
    case 'crib': {
      const post = mat('#ffffff');
      for (const x of [-w / 2 + 2.5, w / 2 - 2.5]) for (const z of [-d / 2 + 2.5, d / 2 - 2.5]) box(g, 5, h, 5, x, 0, z, post);
      box(g, w - 4, 12, d - 4, 0, 28, 0, mat('#ffffff'));
      box(g, w - 8, 10, d - 8, 0, 34, 0, mat(color === '#f2f2f2' ? '#e8f0f6' : shade(color, 1.05)));
      for (const z of [-d / 2 + 2, d / 2 - 2]) { box(g, w - 5, 4, 3, 0, h - 4, z, post); for (let x = -w / 2 + 9; x < w / 2 - 6; x += 9) box(g, 2.2, h - 30, 2.2, x, 26, z, post); }
      for (const x of [-w / 2 + 2, w / 2 - 2]) { box(g, 3, 4, d - 5, x, h - 4, 0, post); for (let z = -d / 2 + 9; z < d / 2 - 6; z += 9) box(g, 2.2, h - 30, 2.2, x, 26, z, post); }
      break;
    }
    case 'armchair': {
      box(g, w - 16, 18, d - 10, 0, 22, 5, body);
      box(g, w - 16, h - 22, 14, 0, 22, -d / 2 + 7, body);
      for (const x of [-w / 2 + 8, w / 2 - 8]) box(g, 14, 42, d, x, 18, 0, dark);
      box(g, w, 18, d, 0, 0, 0, mat('#c7b9a5'));
      break;
    }
    case 'shelf': {
      box(g, w, h, d, 0, 0, 0, body);
      for (const x of [-w / 3, w / 3]) box(g, 2, 10, d * .8, x, -10, -d * .1, metal);
      break;
    }
    case 'rug': {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, 1, 48), body);
      m.position.y = .5; m.receiveShadow = true; g.add(m);
      break;
    }
    case 'desk': {
      box(g, w, 4, d, 0, h - 4, 0, body);
      const leg = s.ref === 'desk-l' ? mat('#2b2f33') : dark;
      for (const x of [-w / 2 + 4, w / 2 - 4]) { box(g, 5, h - 4, d - 10, x, 0, 0, leg); }
      box(g, 50, 30, 2, 0, h, -d / 2 + 12, mat('#1d2125'));
      box(g, 8, 8, 8, 0, h, -d / 2 + 12, mat('#1d2125'));
      break;
    }
    case 'chair': {
      // Like every other item, the chair's front (where you sit facing) is its +z side; the backrest is at the back.
      cyl(g, w * .42, w * .42, 3, 0, 0, 0, mat('#2b2f33'), 5);
      cyl(g, 2.5, 2.5, 40, 0, 3, 0, metal, 10);
      box(g, w * .8, 9, d * .75, 0, 43, 3, body);
      box(g, w * .74, h - 55, 7, 0, 55, -d / 2 + 10, body);
      break;
    }
    case 'bookcase': {
      const frame = body;
      box(g, w, h, 2, 0, 0, -d / 2 + 1, dark);
      for (const x of [-w / 2 + 1.5, w / 2 - 1.5]) box(g, 3, h, d, x, 0, 0, frame);
      for (let y = 0; y <= h - 2; y += (h - 2) / 5) box(g, w - 3, 2, d - 1, 0, y, .5, frame);
      const bookColors = ['#7a3e2f', '#2f4d6b', '#c9a86a', '#556b4e', '#8f8f8f'];
      for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) { const bw = 5 + (i % 3) * 2; box(g, bw, 22 + (i % 2) * 5, d - 10, -w / 2 + 8 + i * 11, 2 + r * (h - 2) / 5, 0, mat(bookColors[(i + r) % 5])); }
      break;
    }
    case 'sofa': {
      box(g, w, 20, d, 0, 8, 0, body);
      box(g, w, h - 28, 18, 0, 28, -d / 2 + 9, body);
      for (const x of [-w / 2 + 8, w / 2 - 8]) box(g, 16, 30, d, x, 8, 0, dark);
      for (const x of [-w / 4 + 4, w / 4 - 4]) box(g, w / 2 - 22, 12, d - 24, x, 28, 6, mat(shade(color, 1.08)));
      break;
    }
    case 'plant': {
      cyl(g, w * .32, w * .25, 36, 0, 0, 0, mat('#c86e48'));
      const leaf = mat(color);
      for (const [x, y, z, r] of [[0, 75, 0, w * .38], [-8, 100, 4, w * .3], [7, 112, -5, w * .26], [4, 62, 8, w * .28]]) {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), leaf);
        m.position.set(x, y, z); m.castShadow = true; g.add(m);
      }
      break;
    }
    case 'lamp': {
      cyl(g, w * .35, w * .35, 3, 0, 0, 0, mat('#2b2f33'));
      cyl(g, 1.2, 1.2, h - 30, 0, 3, 0, mat('#2b2f33'), 8);
      cyl(g, w * .28, w / 2, 28, 0, h - 28, 0, mat(color, { emissive: new THREE.Color('#ffd9a0'), emissiveIntensity: .35, side: THREE.DoubleSide }));
      break;
    }
    case 'door': {
      box(g, w, h, 4, 0, 0, 2, mat(color));
      box(g, 2, 2, 6, w / 2 - 8, h * .48, 4, metal);
      break;
    }
    case 'window': {
      box(g, w, h, 3, 0, 0, 3, mat('#f2f2f2'));
      box(g, w - 8, h - 8, 1, 0, 4, 5, WINDOW_GLASS);
      box(g, 2, h - 8, 2, 0, 4, 5.5, mat('#f2f2f2'));
      box(g, w + 6, 3, 12, 0, -3, 6, mat('#f2f2f2'));
      break;
    }
    case 'heater': {
      // Slim wall panel heater with a grille along the top.
      box(g, w, h, d, 0, 0, 0, body);
      for (let x = -w / 2 + 6; x < w / 2 - 4; x += 4) box(g, 1.2, 1, d * .6, x, h - 6, 0, mat('#9aa0a6'));
      box(g, 6, 3, 1, w / 2 - 8, h * .2, d / 2, mat('#30343a'));
      break;
    }
    case 'hood': {
      // Chimney hood: a tapered canopy with lights underneath, and a chimney up to the ceiling.
      const ch = 14, chimney = Math.max(10, (room.h || 260) - (s.lift || 0) - ch - 10);
      const canopy = new THREE.Mesh(new THREE.CylinderGeometry(.5, Math.SQRT2 / 2, 1, 4, 1).rotateY(Math.PI / 4), body);
      canopy.scale.set(w, ch, d); canopy.position.set(0, 4 + ch / 2, 0); canopy.castShadow = true; g.add(canopy);
      box(g, w, 4, d, 0, 0, 0, body);
      box(g, 28, chimney, 22, 0, 4 + ch, -d / 2 + 13, body);
      for (const x of [-w / 4, w / 4]) cyl(g, 3, 3, .4, x, -.3, d * .15, new THREE.MeshStandardMaterial({ color: '#fff6e8', emissive: '#ffe3b5', emissiveIntensity: 1.2 }), 16);
      box(g, w - 10, .4, d - 14, 0, -.2, -2, mat('#6d7277', { metalness: 1, roughness: .5 }));
      break;
    }
    case 'hood-island': {
      const ch = 16, chimney = Math.max(10, (room.h || 260) - (s.lift || 0) - ch);
      const canopy = new THREE.Mesh(new THREE.CylinderGeometry(.5, Math.SQRT2 / 2, 1, 4, 1).rotateY(Math.PI / 4), body);
      canopy.scale.set(w, ch, d); canopy.position.set(0, 4 + ch / 2, 0); g.add(canopy);
      box(g, w, 4, d, 0, 0, 0, body);
      box(g, 26, chimney, 26, 0, 4 + ch, 0, body);
      for (const x of [-w / 4, w / 4]) cyl(g, 3, 3, .4, x, -.3, 0, new THREE.MeshStandardMaterial({ color: '#fff6e8', emissive: '#ffe3b5', emissiveIntensity: 1.2 }), 16);
      break;
    }
    case 'glass-cabinet': {
      // Glass doors with lit shelves and plates inside.
      box(g, w, h, d - 4, 0, 0, -2, body);
      box(g, w - 4, h - 4, .5, 0, 2, d / 2 - 4.5, mat('#e9e5de'));
      box(g, w - 6, .8, d - 8, 0, h - 3, -2, new THREE.MeshStandardMaterial({ color: '#fff6e8', emissive: '#ffe1b0', emissiveIntensity: 1.1 }));
      const plate = mat('#f6f5f2', { roughness: .2 });
      for (const y of [h * .36, h * .68]) {
        box(g, w - 5, 1, d - 8, 0, y, -2, finishMat('clear-glass'));
        for (let x = -w / 2 + 10; x < w / 2 - 6; x += 10) { const p = cyl(g, 4.5, 4.5, .6, x, y + 1, -d / 2 + 10, plate, 18); p.rotation.x = -1.2; p.position.y += 4; }
      }
      const doors = w > 70 ? 2 : 1;
      for (let i = 0; i < doors; i++) {
        const dw = w / doors - 1, x = -w / 2 + (i + .5) * (w / doors), hl = doors === 2 ? i === 0 : true;
        const door = swingDoor(x, 1, dw, h - 2, hl, body);
        door.children[0].visible = false; // keep the frame only
        for (const [fw, fh, fx, fy] of [[dw, 4, 0, 0], [dw, 4, 0, h - 6], [4, h - 2, -dw / 2 + 2, 0], [4, h - 2, dw / 2 - 2, 0]]) box(door, fw, fh, 2, fx, fy, 0, body);
        box(door, dw - 7, h - 10, .6, 0, 4, 0, QUALITY === 'low' ? mat('#cfe3ea', { transparent: true, opacity: .25 }) : finishMat('clear-glass'));
        box(door, 1.2, 12, 2, hl ? dw / 2 - 5 : -dw / 2 + 5, 4, 1.8, metal);
      }
      break;
    }
    case 'wine': {
      const P = underWorktop ? 10 : 0;
      if (P) box(g, w, P, d - 8, 0, 0, -4, finishMat('matte-black'));
      box(g, w, H - P, d - 4, 0, P, -2, body);
      box(g, w - 4, H - P - 4, .5, 0, P + 2, d / 2 - 4.5, new THREE.MeshStandardMaterial({ color: '#10141a', emissive: '#7fb2ff', emissiveIntensity: .25 }));
      const bottle = mat('#1f3a26', { roughness: .15 });
      for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) { const b = cyl(g, 3.6, 3.6, d - 16, -w / 2 + 7 + i * (w - 12) / 5, 0, 0, bottle, 10); b.rotation.x = Math.PI / 2; b.position.set(b.position.x, P + 8 + r * (H - P - 16) / 4, -2); }
      const door = swingDoor(0, P + 1, w - 1, H - P - 2, true, mat('#2a2d31', { metalness: .5, roughness: .3 }));
      box(door, w - 9, H - P - 12, .6, 0, 5, 0, QUALITY === 'low' ? mat('#2a3440', { transparent: true, opacity: .35 }) : finishMat('frosted-glass'));
      box(door, 1.6, (H - P) * .6, 2.5, w / 2 - 5, (H - P) * .2, 2, metal);
      break;
    }
    case 'aquarium':
    case 'aquarium-low': {
      // Stand (or island end) with doors, then a glass tank: water, sand, rocks, plants, fish and a light on top.
      const low = s.shape === 'aquarium-low';
      const standH = low ? 0 : 72, tankH = low ? h - 6 : h - 72 - 8;
      if (!low) {
        box(g, w, standH, d, 0, 0, 0, body);
        for (const i of [0, 1]) { const dw = w / 2 - 1; const door = swingDoor(-w / 4 + i * w / 2, 2, dw, standH - 4, i === 0, body); box(door, 1.2, 12, 2, i === 0 ? dw / 2 - 4 : -dw / 2 + 4, standH * .6, 1.8, metal); }
      }
      const y0 = standH;
      const glass = QUALITY === 'low' ? mat('#d8eef2', { transparent: true, opacity: .18, roughness: .05 }) : finishMat('clear-glass');
      const water = new THREE.MeshPhysicalMaterial({ color: '#5fa9c9', transparent: true, opacity: .32, roughness: .05, transmission: QUALITY === 'low' ? 0 : .6, ior: 1.33, emissive: '#1d6c8f', emissiveIntensity: .18 });
      box(g, w, tankH, d, 0, y0, 0, glass);
      box(g, w - 2, tankH - 8, d - 2, 0, y0 + 1, 0, water);
      box(g, w - 2, 5, d - 2, 0, y0 + 1, 0, mat('#d9c39a', { roughness: 1 }));
      for (const [x, z, r] of [[-w * .3, -d * .15, 7], [w * .2, d * .05, 5], [w * .35, -d * .2, 9]]) { const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), mat('#6f6a63', { roughness: .9 })); rock.position.set(x, y0 + 6, z); g.add(rock); }
      const weed = mat('#2f8a4a', { roughness: .7 });
      for (let i = 0; i < 9; i++) { const ph = tankH * (.35 + (i % 4) * .12); const c = cyl(g, .4, 2.2, ph, -w / 2 + 8 + i * (w - 16) / 8, y0 + 5, -d / 2 + 6 + (i % 3) * 5, weed, 6); c.rotation.z = ((i % 3) - 1) * .12; }
      const fishColors = ['#ff7b2e', '#2fa8ff', '#ffd23f', '#ff4f7b', '#7cff6b', '#ffffff'];
      const school = new THREE.Group(); school.userData.fish = true; school.userData.box = { w: w - 14, h: tankH - 22, d: d - 14, y: y0 + 12 };
      for (let i = 0; i < 10; i++) {
        const f = new THREE.Group();
        const bodyM = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 8), new THREE.MeshStandardMaterial({ color: fishColors[i % fishColors.length], roughness: .35, emissive: fishColors[i % fishColors.length], emissiveIntensity: .15 }));
        bodyM.scale.set(1.8, 1, .6); f.add(bodyM);
        const tail = new THREE.Mesh(new THREE.ConeGeometry(1.6, 2.6, 4), bodyM.material); tail.rotation.z = Math.PI / 2; tail.position.x = -4.6; f.add(tail);
        f.userData.seed = i * 1.7;
        school.add(f);
      }
      g.add(school);
      box(g, w, 6, d, 0, y0 + tankH, 0, body);
      box(g, w - 6, .4, d - 6, 0, y0 + tankH - .4, 0, new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#bfe6ff', emissiveIntensity: 1.4 }));
      break;
    }
    default:
      box(g, w, h, d, 0, 0, 0, body);
  }
  return g;
}

export function createView(host, { onSelect, onMove, onMoveEnd }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  host.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', '3D view. Drag to look around, scroll to zoom, drag an item to move it.');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#efebe3');
  // Image-based lighting: a soft studio room the surfaces reflect, so metal, gloss and glass look real.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  scene.environmentIntensity = .8;
  const camera = new THREE.PerspectiveCamera(45, 1, 5, 6000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * .49;
  controls.minDistance = 120; controls.maxDistance = 2200;

  const sky = new THREE.HemisphereLight('#fffaf0', '#b9ad9c', 1.1);
  scene.add(sky);
  const sun = new THREE.DirectionalLight('#fff3e0', 1.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);

  // Ceiling lights, used in the evening and at night.
  const lamps = new THREE.Group();
  scene.add(lamps);
  let lighting = 'day', quality = 'high';
  // Lighting moods. Light colours come from real colour temperatures (kelvin): candles ~1900 K, warm bulbs 2700 K,
  // halogen 3000 K, office 4000 K, noon sun 5500 K, overcast sky 6500 K.
  const LIGHTING = Object.assign(Object.create(null), {
    day: { bg: '#efebe3', sky: [kelvin(6500), '#b9ad9c', .8], sun: [kelvin(5500), 1.8], sunAt: [-.4, 2.4, .9], env: .8, lamps: 0, window: .5, exposure: 1.0 },
    overcast: { bg: '#e6e8ea', sky: [kelvin(7000), '#9c9a96', 1.25], sun: [kelvin(6500), .35], sunAt: [-.2, 3, .5], env: 1.05, lamps: 0, window: .45, exposure: 1.02, softShadows: true },
    golden: { bg: '#f1e2cf', sky: [kelvin(4200), '#8f7a66', .55], sun: [kelvin(2800), 2.4], sunAt: [-1.4, .9, .6], env: .5, lamps: 0, window: .45, exposure: 1.05 },
    studio: { bg: '#e9e7e3', sky: [kelvin(5000), '#a9a7a2', .7], sun: [kelvin(5000), 1.0], sunAt: [.3, 2.6, 1.2], env: 1.25, lamps: .6, lampK: 4000, strips: .8, window: .5, exposure: 1.0 },
    office: { bg: '#e8ebee', sky: [kelvin(6000), '#9aa0a6', .6], sun: [kelvin(5500), .6], sunAt: [-.4, 2.4, .9], env: .7, lamps: 1.0, lampK: 4000, window: .6, exposure: 1.02 },
    evening: { bg: '#2c3038', sky: ['#9fb0c8', '#3b3530', .25], sun: ['#ffd7a8', .15], sunAt: [-.6, 2, .6], env: .22, lamps: 1.1, lampK: 2700, strips: 1, window: .12, exposure: 1.08 },
    night: { bg: '#15181d', sky: ['#5d6b85', '#1d1b19', .08], sun: ['#9fb3d9', .05], sunAt: [.5, 2, -.4], env: .07, lamps: 1.6, lampK: 2700, strips: 1.2, window: .02, exposure: 1.12 },
    candle: { bg: '#120e0b', sky: ['#3a2a1e', '#120e0b', .05], sun: ['#000000', 0], sunAt: [.5, 2, -.4], env: .04, lamps: .9, lampK: 1900, strips: .5, window: .01, exposure: 1.2 },
  });

  const strips = new THREE.Group();
  scene.add(strips);
  function applyLighting() {
    const L = LIGHTING[lighting] || LIGHTING.day;
    scene.background = new THREE.Color(L.bg);
    sky.color.set(L.sky[0]); sky.groundColor.set(L.sky[1]); sky.intensity = L.sky[2];
    sun.color.set(L.sun[0]); sun.intensity = L.sun[1];
    sun.castShadow = quality !== 'low' && L.sun[1] > .3;
    sun.shadow.radius = L.softShadows ? 8 : 3;
    scene.environmentIntensity = L.env;
    renderer.toneMappingExposure = L.exposure;
    renderer.shadowMap.enabled = quality !== 'low';
    if (design) {
      const { w: W, d: D, h: H } = design.room;
      sun.position.set(W * L.sunAt[0], H * L.sunAt[1], D * L.sunAt[2]);
      lamps.clear();
      if (L.lamps) {
        const warm = kelvin(L.lampK || 2700);
        const nx = Math.max(1, Math.round(W / 220)), nz = Math.max(1, Math.round(D / 220));
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          const x = -W / 2 + (i + .5) * W / nx, z = -D / 2 + (j + .5) * D / nz;
          const bulb = new THREE.PointLight(warm, L.lamps * 9000, Math.max(W, D) * 1.6, 2);
          bulb.position.set(x, H - 25, z);
          const shade = new THREE.Mesh(new THREE.CylinderGeometry(14, 18, 8, 24), new THREE.MeshStandardMaterial({ color: '#fff3dc', emissive: warm, emissiveIntensity: 1.2 }));
          shade.position.set(x, H - 6, z);
          lamps.add(bulb, shade);
        }
      }
      placeStrips(L);
    }
    for (const m of windowGlass) m.emissiveIntensity = L.window;
    renderer.setPixelRatio(quality === 'low' ? 1 : Math.min(2, window.devicePixelRatio || 1));
  }
  // Things a real kitchen has that aren't items you place: the tiled backsplash behind the worktop,
  // and pendant lights over each island.
  const extras = new THREE.Group();
  scene.add(extras);
  function buildExtras(d) {
    extras.clear();
    if (d.roomType !== 'kitchen') return;
    const { w: W, d: D } = d.room;
    const fin = d.finishes || {}, ex = d.extras || {};
    const tile = finishMat(fin.backsplash && FINISHES[fin.backsplash] ? fin.backsplash : 'subway-white');
    for (const rot of ex.backsplash ? [0, 90, 180, 270] : []) {
      let lo = Infinity, hi = -Infinity;
      for (const it of d.items) {
        const s = spec(d, it);
        if (!s || !s.wall || it.rot !== rot || s.lift || s.h < 80 || s.h > 96) continue;
        const f = footprint(d, it), a = rot === 0 || rot === 180 ? [f.x1, f.x2] : [f.y1, f.y2];
        lo = Math.min(lo, a[0]); hi = Math.max(hi, a[1]);
      }
      if (!(hi > lo)) continue;
      const len = hi - lo, mid = (lo + hi) / 2, y0 = 92, hgt = 53;
      const geo = worldUv(new THREE.BoxGeometry(rot === 0 || rot === 180 ? len : .8, hgt, rot === 0 || rot === 180 ? .8 : len), rot === 0 || rot === 180 ? len : .8, hgt, rot === 0 || rot === 180 ? .8 : len);
      const m = new THREE.Mesh(geo, tile); m.receiveShadow = true;
      const pos = { 0: [mid - W / 2, -D / 2 + .4], 180: [mid - W / 2, D / 2 - .4], 90: [-W / 2 + .4, mid - D / 2], 270: [W / 2 - .4, mid - D / 2] }[rot];
      m.position.set(pos[0], y0 + hgt / 2, pos[1]);
      extras.add(m);
    }
    // Pendants over islands: 75 cm above the worktop, spaced along the island.
    const brass = finishMat(fin.handles && FINISHES[fin.handles] ? fin.handles : 'brushed-brass');
    for (const it of d.items) {
      const s = spec(d, it);
      if (!ex.pendants || !s || s.shape !== 'island') continue;
      const n = s.w >= 150 ? 3 : 2, H = d.room.h, y = s.h + 75;
      for (let i = 0; i < n; i++) {
        const along = -s.w / 2 + (i + .5) * s.w / n;
        const ang = it.rot * Math.PI / 180;
        const x = it.x - W / 2 + Math.cos(ang) * along, z = it.y - D / 2 - Math.sin(ang) * along;
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(.25, .25, H - y - 18), mat('#1b1b1c'));
        cord.position.set(x, y + 18 + (H - y - 18) / 2, z);
        const shadeM = new THREE.Mesh(new THREE.CylinderGeometry(4, 14, 18, 28, 1, true), brass); shadeM.position.set(x, y + 9, z);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(3.4, 16, 12), new THREE.MeshStandardMaterial({ color: '#fff5e2', emissive: kelvin(2700), emissiveIntensity: 1.6 }));
        bulb.position.set(x, y + 3, z); bulb.userData.pendant = true;
        extras.add(cord, shadeM, bulb);
      }
    }
  }
  /** Warm LED strips under wall cabinets (evening, night, studio). A few real lights, the rest glow only. */
  function placeStrips(L) {
    strips.clear();
    for (const o of extras.children) if (o.userData.pendant) o.material.emissiveIntensity = L.lamps ? 2.2 : .5;
    if (!L.strips || !design || quality === 'low') return;
    const leds = !!design.extras?.leds;
    const color = kelvin(3000);
    let lights = 0;
    // Pendant lights cast real light in the evening.
    for (const o of extras.children) if (o.userData.pendant && lights < 4) { const p = new THREE.PointLight(kelvin(2700), 2200 * L.lamps, 260, 2); p.position.copy(o.position); p.position.y -= 4; strips.add(p); lights++; }
    // Plinth (toe-kick) LEDs: a soft glow along the floor under base units (only if LED strips are turned on).
    for (const it of leds ? design.items : []) {
      const s = spec(design, it);
      if (!s || !s.wall || s.lift || s.h < 80 || s.h > 92 || !['cabinet', 'drawers', 'sink', 'wine', 'appliance'].includes(s.shape)) continue;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(s.w - 2, .5, .8), new THREE.MeshStandardMaterial({ color: '#fff6e8', emissive: color, emissiveIntensity: 1.6 * L.strips }));
      strip.position.set(0, 1, s.d / 2 - 8);
      const grp = new THREE.Group(); grp.add(strip);
      grp.position.set(it.x - design.room.w / 2, 0, it.y - design.room.d / 2); grp.rotation.y = it.rot * Math.PI / 180;
      strips.add(grp);
    }
    for (const it of design.items) {
      const s = spec(design, it);
      if (!s || !s.wall || !['cabinet', 'glass-cabinet'].includes(s.shape) || (s.lift || 0) < 100 || !leds) continue;
      const g = new THREE.Group();
      const bar = new THREE.Mesh(new THREE.BoxGeometry(s.w - 6, .6, 1.2), new THREE.MeshStandardMaterial({ color: '#fff6e8', emissive: color, emissiveIntensity: 2 * L.strips }));
      bar.position.set(0, -.4, s.d / 2 - 4);
      g.add(bar);
      if (lights < 8) { const p = new THREE.PointLight(color, 900 * L.strips, 140, 2); p.position.set(0, -6, s.d / 2 - 2); g.add(p); lights++; }
      g.position.set(it.x - design.room.w / 2, s.lift, it.y - design.room.d / 2);
      g.rotation.y = it.rot * Math.PI / 180;
      strips.add(g);
    }
  }
  const windowGlass = new Set([WINDOW_GLASS]);
  function floorMaterial(key, W, D) {
    const fl = FLOOR_FINISHES[key] || FLOOR_FINISHES.oak;
    const tex = quality === 'low' ? null : floorTexture(FLOOR_FINISHES[key] ? key : 'oak');
    const t = tex && tex.clone();
    if (t) { t.needsUpdate = true; t.repeat.set(W / 100, D / 100); }
    const f = fl.finish ? FINISHES[fl.finish] : null;
    const opts = { color: t ? '#ffffff' : (FLOORS[key]?.color || '#d8b98c'), roughness: fl.lay === 'carpet' ? .98 : fl.polish ? .22 : f ? Math.max(.25, f.roughness) : .85, metalness: 0, ...(t ? { map: t } : {}) };
    if (quality !== 'low' && (fl.polish || (f && f.clearcoat))) return new THREE.MeshPhysicalMaterial({ ...opts, clearcoat: fl.polish ? .6 : Math.min(.4, f.clearcoat), clearcoatRoughness: .2 });
    return new THREE.MeshStandardMaterial(opts);
  }

  const roomGroup = new THREE.Group(), itemsGroup = new THREE.Group();
  scene.add(roomGroup, itemsGroup);
  const outline = new THREE.BoxHelper(undefined, '#b8923a');
  outline.visible = false; scene.add(outline);

  let design = null, selected = null, roomKey = '', framed = false;
  // Which items have their doors open (kept across re-renders), and how far open each one is now (0..1).
  const openTarget = new Set(), openT = new Map();
  let openAll = false;
  function poseParts(g) {
    const t = g.userData.t || 0, e = t * t * (3 - 2 * t);
    for (const p of g.userData.parts || []) {
      if (p.kind === 'rotY') p.obj.rotation.y = p.open * e;
      else if (p.kind === 'rotX') p.obj.rotation.x = p.open * e;
      else if (p.kind === 'slideZ') p.obj.position.z = p.open * e;
    }
  }
  const byUid = new Map();

  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(() => { resize(); wake = Math.max(wake, 2); }).observe(host);

  function buildRoom(d) {
    roomGroup.clear();
    const { w: W, d: D, h: H } = d.room;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMaterial(d.floor, W, D));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; roomGroup.add(floor);
    const wallMat = mat(d.wallColor || '#f3efe7', { roughness: .95 });
    const t = 12;
    // Each wall has real openings where its windows and doors are, so daylight can come in (and you can see out).
    const holes = { 0: [], 180: [], 90: [], 270: [] };
    for (const it of d.items) {
      const s = spec(d, it);
      if (!s?.structure || !holes[it.rot]) continue;
      const f = footprint(d, it), y1 = s.lift || 0;
      const along = it.rot === 0 || it.rot === 180 ? [f.x1 - W / 2, f.x2 - W / 2] : [f.y1 - D / 2, f.y2 - D / 2];
      holes[it.rot].push({ a1: along[0] + 1, a2: along[1] - 1, y1: y1 + (y1 ? 1 : 0), y2: Math.min(H, y1 + s.h - 1) });
    }
    const wall = (rot, lo, hi, place) => {
      const grp = new THREE.Group(); roomGroup.add(grp);
      const ops = holes[rot].filter(o => o.a2 > o.a1 + 2 && o.y2 > o.y1 + 2).sort((a, b) => a.a1 - b.a1);
      const merged = [];
      for (const o of ops) { const last = merged.at(-1); if (last && o.a1 <= last.a2) { last.a2 = Math.max(last.a2, o.a2); last.y1 = Math.min(last.y1, o.y1); last.y2 = Math.max(last.y2, o.y2); } else merged.push({ ...o }); }
      const piece = (a1, a2, y1, y2) => { if (a2 - a1 > .5 && y2 - y1 > .5) { const m = place(grp, a2 - a1, y2 - y1, (a1 + a2) / 2, y1); m.castShadow = false; m.receiveShadow = true; } };
      let at = lo;
      for (const o of merged) {
        const a1 = Math.max(lo, o.a1), a2 = Math.min(hi, o.a2);
        if (a2 <= a1) continue;
        piece(at, a1, 0, H); piece(a1, a2, 0, o.y1); piece(a1, a2, o.y2, H);
        at = a2;
      }
      piece(at, hi, 0, H);
      return grp;
    };
    const back = wall(0, -W / 2 - t, W / 2 + t, (g, len, hgt, mid, y) => box(g, len, hgt, t, mid, y, -D / 2 - t / 2, wallMat));
    const front = wall(180, -W / 2 - t, W / 2 + t, (g, len, hgt, mid, y) => box(g, len, hgt, t, mid, y, D / 2 + t / 2, wallMat));
    const left = wall(90, -D / 2, D / 2, (g, len, hgt, mid, y) => box(g, t, hgt, len, -W / 2 - t / 2, y, mid, wallMat));
    const right = wall(270, -D / 2, D / 2, (g, len, hgt, mid, y) => box(g, t, hgt, len, W / 2 + t / 2, y, mid, wallMat));
    roomGroup.userData.walls = { back, left, right, front };
    const skirt = mat('#ffffff');
    box(roomGroup, W, 8, 1.5, 0, 0, -D / 2 + .75, skirt);
    box(roomGroup, 1.5, 8, D, -W / 2 + .75, 0, 0, skirt);
    box(roomGroup, 1.5, 8, D, W / 2 - .75, 0, 0, skirt);
    const big = Math.max(W, D);
    sun.position.set(-W * .4, H * 2.4, D * .9);
    sun.target.position.set(0, 0, 0);
    Object.assign(sun.shadow.camera, { left: -big, right: big, top: big, bottom: -big, near: 10, far: big * 6 });
    sun.shadow.camera.updateProjectionMatrix();
  }

  /** Hide the walls between the camera and the room so you can always see in. */
  function cutaway() {
    const w = roomGroup.userData.walls;
    if (!w || !design) return;
    const p = camera.position;
    const { w: W, d: D } = design.room;
    w.front.visible = p.z < D / 2;
    w.back.visible = p.z > -D / 2;
    w.left.visible = p.x > -W / 2;
    w.right.visible = p.x < W / 2;
    // Doors and windows disappear with the wall they are in.
    const shown = { 0: w.back.visible, 180: w.front.visible, 90: w.left.visible, 270: w.right.visible };
    for (const g of itemsGroup.children) if (g.userData.wall != null) g.visible = shown[g.userData.wall];
  }

  /** For a blind corner unit: is its hidden end at the unit's local -x (−1) or +x (+1)? */
  function blindSide(d, it) {
    const f = footprint(d, it), along = it.rot === 0 || it.rot === 180;
    const a1 = along ? f.x1 : f.y1, a2 = along ? f.x2 : f.y2, L = along ? d.room.w : d.room.d;
    const cornerAtStart = a1 <= L - a2;
    const startIsMinusX = it.rot === 0 || it.rot === 270; // which local side faces the start of the wall
    return (cornerAtStart === startIsMinusX) ? -1 : 1;
  }

  function frame() {
    const { w: W, d: D, h: H } = design.room;
    const big = Math.max(W, D);
    camera.position.set(W * .55, H + big * .85, D * 1.35 + big * .2);
    controls.target.set(0, H * .25, 0);
    controls.update();
  }

  function render(d, sel) {
    design = d; selected = sel;
    const openings = d.items.filter(i => spec(d, i)?.structure).map(i => [i.ref, Math.round(i.x), Math.round(i.y), i.rot]);
    const key = JSON.stringify([d.room, d.wallColor, d.floor, quality, openings]);
    if (key !== roomKey) { buildRoom(d); roomKey = key; applyLighting(); if (!framed) { frame(); framed = true; } }
    itemsGroup.clear(); byUid.clear();
    for (const it of d.items) {
      const s = spec(d, it);
      if (!s) continue;
      const g = build(s, it.color || s.color, it, { ...(d.finishes || {}), kitchen: d.roomType === 'kitchen', h: d.room.h, blindSide: s.blind ? blindSide(d, it) : undefined });
      g.userData.t = openT.get(it.uid) || 0;
      poseParts(g);
      if (s.structure) g.userData.wall = it.rot;
      g.position.set(it.x - d.room.w / 2, s.lift || 0, it.y - d.room.d / 2);
      g.rotation.y = it.rot * Math.PI / 180;
      g.userData.uid = it.uid;
      g.traverse(o => { o.userData.uid = it.uid; });
      itemsGroup.add(g); byUid.set(it.uid, g);
    }
    buildExtras(d);
    placeStrips(LIGHTING[lighting] || LIGHTING.day);
    const g = sel && byUid.get(sel);
    outline.visible = !!g;
    if (g) outline.setFromObject(g);
  }

  // Picking and dragging items on the floor.
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let drag = null;
  function pointer(e) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  function floorPoint() {
    const p = new THREE.Vector3();
    return ray.ray.intersectPlane(floorPlane, p) ? { x: p.x + design.room.w / 2, y: p.z + design.room.d / 2 } : null;
  }
  renderer.domElement.addEventListener('pointerdown', e => {
    if (!design) return;
    pointer(e);
    const hit = ray.intersectObjects(itemsGroup.children, true)[0];
    if (!hit) { drag = { none: true, x: e.clientX, y: e.clientY }; return; }
    const uid = hit.object.userData.uid;
    onSelect(uid);
    const it = design.items.find(i => i.uid === uid), p = floorPoint();
    if (it && p) {
      drag = { uid, dx: p.x - it.x, dy: p.y - it.y, moved: false };
      controls.enabled = false;
      renderer.domElement.setPointerCapture(e.pointerId);
    }
  });
  renderer.domElement.addEventListener('pointermove', e => {
    if (!drag || drag.none) return;
    pointer(e);
    const p = floorPoint(), it = design.items.find(i => i.uid === drag.uid);
    if (!p || !it) return;
    place(design, it, p.x - drag.dx, p.y - drag.dy);
    drag.moved = true;
    onMove(it);
  });
  const end = e => {
    if (drag?.none && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) onSelect(null);
    if (drag?.moved) onMoveEnd();
    drag = null; controls.enabled = true;
  };
  renderer.domElement.addEventListener('pointerup', end);
  renderer.domElement.addEventListener('pointercancel', end);

  // Draw only when something changed: the camera moved, a door is opening, fish are swimming, or the design
  // changed. A still picture costs nothing, so the page stays fast and phones and laptops stay cool.
  let fishTanks = false;
  let photoing = null; // the photo being made, if any (declared before the draw loop uses it)
  const reduceMotion = () => document.documentElement.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  let running = true, wake = 3, onScreen = true;
  const invalidate = () => { wake = Math.max(wake, 2); };
  controls.addEventListener('change', invalidate);
  try {
    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) invalidate(); }).observe(renderer.domElement);
  } catch { /* old browser: always on screen */ }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) invalidate(); });
  (function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    if (document.hidden || !onScreen || photoing) return;
    const moving = controls.update();
    const now = performance.now() / 1000;
    let busy = moving;
    for (const [uid, g] of byUid) {
      if (!g.userData.parts?.length) continue;
      const want = openAll || openTarget.has(uid) ? 1 : 0, t = g.userData.t || 0;
      if (t !== want) { busy = true; g.userData.t = Math.abs(want - t) < .02 ? want : t + (want - t) * .12; openT.set(uid, g.userData.t); poseParts(g); }
    }
    if (fishTanks && !reduceMotion()) busy = true;
    if (!busy && wake <= 0) return;
    wake = Math.max(0, wake - 1);
    cutaway();
    // Fish swim slow loops inside their tank.
    if (fishTanks) itemsGroup.traverse(o => {
      if (!o.userData.fish) return;
      const b = o.userData.box;
      o.children.forEach(f => {
        const k = f.userData.seed, sp = .25 + (k % 1) * .2, x = Math.sin(now * sp + k) * b.w / 2, z = Math.cos(now * sp * .7 + k * 2) * b.d / 2.6;
        f.position.set(x, b.y + (Math.sin(now * .4 + k * 3) * .5 + .5) * b.h, z);
        f.rotation.y = Math.cos(now * sp + k) >= 0 ? 0 : Math.PI;
      });
    });
    renderer.render(scene, camera);
  })();

  // ---------- Photo mode: real light, traced ray by ray (path tracing) on the person's own graphics card ----------
  // The same scene, the same sizes and finishes: only the light is calculated the way it really behaves, so the
  // picture gets sharper every frame. Nothing is sent anywhere. The library loads only when someone asks for a photo.
  // ---------- Photo studio: the room the way a photographer shoots it ----------
  // A closed room (ceiling on, every wall up), daylight coming in only through the real window openings, room
  // lights where the mood needs them, an eye-level camera with straight walls, and optional staging decor.
  // Light strengths are tuned per mood for the path tracer (centimetre units, AgX tone mapping).
  const PHOTO_LIGHT = Object.assign(Object.create(null), {
    day: { win: [6500, 7.5], sun: [5300, 3, 38], sky: ['#cfe3f5', '#a9b4a2', 1.4], lamps: 0, exposure: 1.35 },
    overcast: { win: [7000, 9], sun: null, sky: ['#dfe4ea', '#b3b6b4', 1.6], lamps: 0, exposure: 1.4 },
    golden: { win: [4300, 6.5], sun: [2900, 4.5, 16], sky: ['#f6d2a2', '#8f7a66', 1.3], lamps: .3, exposure: 1.7 },
    studio: { win: [5600, 6], sun: null, sky: ['#e9e7e3', '#a9a7a2', 1.2], lamps: .8, exposure: 1.3 },
    office: { win: [6000, 4.5], sun: null, sky: ['#dfe6ec', '#9aa0a6', 1], lamps: 1, exposure: 1.3 },
    evening: { win: [9000, .5], sun: null, sky: ['#6d7fa3', '#2b2723', .35], lamps: 1.2, exposure: 1.3 },
    night: { win: [12000, .08], sun: null, sky: ['#1d2533', '#0d0c0b', .1], lamps: 1.5, exposure: 1.3 },
    candle: { win: [12000, .02], sun: null, sky: ['#120e0b', '#050403', .04], lamps: .9, exposure: 1.4 },
  });
  const studioGroup = new THREE.Group();
  scene.add(studioGroup);
  let studioSaved = null;
  const FRONT_DIR = { 0: [0, 1], 90: [1, 0], 180: [0, -1], 270: [-1, 0] };
  /** Eye-level viewpoints a photographer would use: from the doorway and from each corner, never inside furniture. */
  function photoAngles() {
    if (!design) return [];
    const d = design, { w: W, d: D, h: H } = d.room, eye = Math.min(150, H * .58);
    const blocked = (x, z) => d.items.some(it => {
      const s = spec(d, it);
      if (!s || s.structure || s.shape === 'rug' || (s.lift || 0) >= eye + 20) return false;
      const f = footprint(d, it);
      const gap = s.h > 120 ? 45 : 25;
      return x + W / 2 > f.x1 - gap && x + W / 2 < f.x2 + gap && z + D / 2 > f.y1 - gap && z + D / 2 < f.y2 + gap;
    });
    const settle = (x, z) => { for (let k = 0; k < 14; k++) { if (!blocked(x, z)) return [x, z]; x *= .87; z *= .87; } return [x, z]; };
    const view = (id, label, x, z, tx, tz) => ({ id, label, pos: new THREE.Vector3(x, eye, z), target: new THREE.Vector3(tx, eye * .62, tz), fov: 50 });
    const out = [];
    const door = d.items.find(i => i.ref === 'door');
    if (door) {
      const [fx, fz] = FRONT_DIR[door.rot] || [0, 1];
      const [x, z] = settle(door.x - W / 2 + fx * 45, door.y - D / 2 + fz * 45);
      out.push(view('door', 'From the doorway', x, z, -x * .3 + fx * 80, -z * .3 + fz * 80));
    }
    [[-1, -1, 'back-left'], [1, -1, 'back-right'], [1, 1, 'front-right'], [-1, 1, 'front-left']].forEach(([sx, sz, name], i) => {
      const [x, z] = settle(sx * (W / 2 - 30), sz * (D / 2 - 30));
      out.push(view(`corner${i + 1}`, `Corner, ${name}`, x, z, -sx * W * .2, -sz * D * .2));
    });
    return out;
  }
  function enterStudio({ angle = 'current', staging = true } = {}) {
    if (!design || studioSaved) return;
    const d = design, { w: W, d: D, h: H } = d.room;
    const P = PHOTO_LIGHT[lighting] || PHOTO_LIGHT.day;
    studioSaved = { pos: camera.position.clone(), target: controls.target.clone(), fov: camera.fov, tone: renderer.toneMapping, exposure: renderer.toneMappingExposure, outline: outline.visible, sky: sky.visible };
    studioGroup.clear();
    const walls = roomGroup.userData.walls || {};
    for (const k in walls) walls[k].visible = true;
    for (const g of itemsGroup.children) g.visible = true;
    // Ceiling, and ground outside so the windows look out onto something.
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W + 30, D + 30), mat('#f7f5f0', { roughness: .95 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.y = H + .05; studioGroup.add(ceil);
    ceil.userData.ceiling = true;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), mat('#9aa38f', { roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -3; studioGroup.add(ground);
    WINDOW_GLASS.visible = false; // clear glass: the light comes straight in
    // Daylight through each window opening (a soft panel of light the size of the window), plus the sun.
    let windows = 0;
    for (const it of d.items) {
      const s = spec(d, it);
      if (!s?.structure || it.ref === 'door' || !FRONT_DIR[it.rot]) continue;
      const [fx, fz] = FRONT_DIR[it.rot];
      const cx = it.x - W / 2 - fx * (it.y < 20 || it.y > D - 20 || it.x < 20 || it.x > W - 20 ? 0 : 0), cz = it.y - D / 2;
      const y = (s.lift || 0) + s.h / 2;
      // Light sits just outside the wall, facing into the room.
      const ox = cx - fx * (s.d / 2 + 14), oz = cz - fz * (s.d / 2 + 14);
      const panel = new THREE.RectAreaLight(kelvin(P.win[0]), P.win[1], Math.max(20, s.w - 8), Math.max(20, s.h - 8));
      panel.position.set(ox, y, oz); panel.lookAt(ox + fx * 100, y, oz + fz * 100);
      panel.userData.photoOnly = true;
      studioGroup.add(panel);
      if (P.sun && windows === 0) {
        const el = P.sun[2] * Math.PI / 180, dist = 900;
        const sunL = new THREE.DirectionalLight(kelvin(P.sun[0]), P.sun[1]);
        sunL.position.set(ox - fx * dist * Math.cos(el) + 120, y + dist * Math.sin(el), oz - fz * dist * Math.cos(el) + 80);
        sunL.target.position.set(ox + fx * 150, 0, oz + fz * 150);
        studioGroup.add(sunL, sunL.target);
      }
      windows++;
    }
    // No window, or an evening mood: switch the room lights on.
    if (!windows || P.lamps) {
      const k = Math.max(P.lamps, windows ? 0 : .9);
      const nx = Math.max(1, Math.round(W / 220)), nz = Math.max(1, Math.round(D / 220));
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const x = -W / 2 + (i + .5) * W / nx, z = -D / 2 + (j + .5) * D / nz;
        const bulb = new THREE.PointLight(kelvin(2900), 2.6e4 * k, 0, 2); bulb.position.set(x, H - 30, z);
        const shadeM = new THREE.Mesh(new THREE.CylinderGeometry(16, 20, 14, 32, 1, true), mat('#f6efe2', { roughness: .9, side: THREE.DoubleSide, emissive: kelvin(2900), emissiveIntensity: .4 * k }));
        shadeM.position.set(x, H - 22, z);
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, 15), mat('#222222')); cord.position.set(x, H - 7.5, z);
        studioGroup.add(bulb, shadeM, cord);
      }
    }
    lamps.visible = false; // the studio has its own fittings
    if (staging) studioGroup.add(buildDecor(d, { THREE, box, cyl, mat, finishMat }, spec, footprint));
    // Camera: eye level, straight walls.
    const v = photoAngles().find(a => a.id === angle);
    if (v) { camera.position.copy(v.pos); controls.target.copy(v.target); camera.fov = v.fov; }
    camera.lookAt(controls.target); camera.updateProjectionMatrix();
    // Seen from outside the room (the usual bird's-eye 3D view): no ceiling, and the near walls stay cut away.
    const p = camera.position, inside = p.y < H - 5 && Math.abs(p.x) < W / 2 && Math.abs(p.z) < D / 2;
    if (!inside) { for (const o of studioGroup.children) if (o.userData.ceiling) o.visible = false; cutaway(); }
    outline.visible = false;
    // Neutral tone mapping keeps the colours true (pink stays pink), which matters for choosing finishes.
    renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = P.exposure;
    studioSky = P.sky;
  }
  let studioSky = null;
  function leaveStudio() {
    if (!studioSaved) return;
    studioGroup.clear();
    WINDOW_GLASS.visible = true;
    lamps.visible = true;
    camera.position.copy(studioSaved.pos); controls.target.copy(studioSaved.target); camera.fov = studioSaved.fov; camera.updateProjectionMatrix();
    renderer.toneMapping = studioSaved.tone; renderer.toneMappingExposure = studioSaved.exposure;
    outline.visible = studioSaved.outline;
    studioSaved = null; studioSky = null;
    cutaway(); wake = Math.max(wake, 2);
  }
  /** Photo size: a 3:2 picture whatever shape the 3D panel is (a tall panel made tall, odd photos). */
  function photoSize(on) {
    if (on) {
      const big = QUALITY === 'low' ? 1050 : 1500;
      renderer.setPixelRatio(1); renderer.setSize(big, Math.round(big / 1.5), false);
      camera.aspect = 1.5; camera.updateProjectionMatrix();
    } else { renderer.setPixelRatio(quality === 'low' ? 1 : Math.min(2, window.devicePixelRatio || 1)); resize(); }
  }
  /**
   * Helper pictures for the denoiser, drawn with the normal 3D renderer in a blink: every surface's own colour
   * (albedo) and which way it faces (normal). Returns RGBA byte arrays at the photo size.
   */
  function auxPasses() {
    const w = renderer.domElement.width, h = renderer.domElement.height;
    const grab = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(renderer.domElement, 0, 0); return g.getImageData(0, 0, w, h).data; };
    const bg = scene.background, tone = renderer.toneMapping;
    scene.background = new THREE.Color('#000000'); renderer.toneMapping = THREE.NoToneMapping;
    const normalMat = new THREE.MeshNormalMaterial();
    scene.overrideMaterial = normalMat; renderer.render(scene, camera);
    const normal = grab();
    scene.overrideMaterial = null;
    const swapped = [];
    scene.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      const m = o.material;
      const em = m.emissiveIntensity > .3 && m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > .3;
      const basic = new THREE.MeshBasicMaterial({ color: em ? '#ffffff' : (m.color || new THREE.Color('#cccccc')), map: m.map || null, side: m.side, transparent: false });
      swapped.push([o, m, basic]); o.material = basic;
    });
    renderer.render(scene, camera);
    const albedo = grab();
    for (const [o, m, basic] of swapped) { o.material = m; basic.dispose(); }
    normalMat.dispose();
    scene.background = bg; renderer.toneMapping = tone;
    return { normal, albedo, w, h };
  }
  /**
   * Intel's AI denoiser (Open Image Denoise), run on the graphics card through WebGPU where the browser has it.
   * Loaded only when a photo needs it (its "brain" file is about 1.8 MB, kept for a week by the browser).
   * Resolves to cleaned RGBA bytes, or null if WebGPU isn't there or anything goes wrong (then we use our own).
   */
  let unetPromise = null;
  async function aiDenoise(color, aux) {
    if (typeof navigator === 'undefined' || !navigator.gpu) return null;
    try {
      // Our own graphics-card connection with no "half-precision" maths: some cards produce a crinkled,
      // over-coloured picture with it on. Full precision is a little slower but correct everywhere.
      if (!unetPromise) unetPromise = (async () => {
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (!adapter) throw new Error('no adapter');
        const device = await adapter.requestDevice();
        const m = await import('./vendor/oidn.js');
        return m.initUNetFromURL('./vendor/oidn/rt_ldr_alb_nrm.tza', { device }, { aux: true });
      })();
      const unet = await unetPromise;
      const { w, h } = aux;
      return await new Promise((resolve) => {
        let abort = null;
        const timer = setTimeout(() => { try { if (typeof abort === 'function') abort(); } catch { /* ignore */ } resolve(null); }, 60000);
        abort = unet.tileExecute({
          color: { data: color, width: w, height: h },
          albedo: { data: aux.albedo, width: w, height: h },
          normal: { data: aux.normal, width: w, height: h },
          done(out) { clearTimeout(timer); const data = out?.data || out; resolve(data && data.length === color.length ? data : null); },
        });
      });
    } catch { unetPromise = null; return null; }
  }
  /**
   * Final clean-up of a path-traced picture. Makes up to three versions so the person can choose:
   * raw (as traced), gentle (our own edge-keeping clean-up) and AI (Intel's denoiser, where WebGPU works).
   * The AI version is only offered if it looks like the same picture as the gentle one: a denoiser that has gone
   * wrong (crinkled patterns, shifted colours) is caught and left out. Returns { best, versions }.
   */
  async function finishPicture(aux, samplesDone, samplesWanted) {
    const { w, h } = aux;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(renderer.domElement, 0, 0);
    const img = g.getImageData(0, 0, w, h);
    const versions = { raw: c.toDataURL('image/png') };
    despeckle(img.data, w, h, 2);
    const cleanInput = new Uint8ClampedArray(img.data);
    const passes = samplesDone >= samplesWanted * .9 ? 3 : samplesDone >= samplesWanted * .3 ? 4 : 5;
    const gentle = guidedDenoise(cleanInput, aux.albedo, aux.normal, w, h, { iterations: passes });
    img.data.set(gentle); g.putImageData(img, 0, 0);
    versions.gentle = c.toDataURL('image/png');
    const ai = await aiDenoise(new Uint8ClampedArray(cleanInput), aux);
    if (ai && !looksAlike(ai, gentle, w)) console.warn('Photo: the AI clean-up looked wrong on this device, so the gentle clean-up is used.');
    if (ai && looksAlike(ai, gentle, w)) { img.data.set(ai); g.putImageData(img, 0, 0); versions.ai = c.toDataURL('image/png'); }
    return { best: versions.ai ? 'ai' : 'gentle', versions };
  }
  /**
   * Same picture? Compare both versions in 24×24-pixel blocks (the overall look, not the grain, which the two
   * clean-ups treat differently). A broken denoiser shifts colours or leaves dark crinkled patches, which shows up
   * as blocks that differ a lot. w = width of the picture in pixels.
   */
  function looksAlike(a, b, w) {
    const B = 24, h = a.length / 4 / w;
    let worst = 0, total = 0, blocks = 0;
    for (let by = 0; by + B <= h; by += B) for (let bx = 0; bx + B <= w; bx += B) {
      let d = 0;
      for (let c = 0; c < 3; c++) {
        let sa = 0, sb = 0;
        for (let y = by; y < by + B; y += 3) for (let x = bx; x < bx + B; x += 3) { const i = (y * w + x) * 4 + c; sa += a[i]; sb += b[i]; }
        d += Math.abs(sa - sb) / 64;
      }
      worst = Math.max(worst, d / 3); total += d / 3; blocks++;
    }
    return blocks > 0 && total / blocks < 9 && worst < 60;
  }
  /** A quick look at a photo angle (normal 3D drawing, a second or less), for choosing before the real photo. */
  function previewAngle(angle, staging = true) {
    if (photoing || !design) return '';
    enterStudio({ angle, staging });
    photoSize(true);
    for (const o of studioGroup.children) if (o.isRectAreaLight) o.visible = false; // the quick view can't draw these
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/jpeg', .85);
    photoSize(false);
    leaveStudio();
    renderer.render(scene, camera);
    return url;
  }

  async function takePhoto({ samples = 400, maxMs = 120000, angle = 'current', staging = true, onProgress = () => {}, onPreview = () => {}, onStage = () => {}, onVersions = () => {} } = {}) {
    if (photoing) throw new Error('A photo is already being made.');
    const gl = renderer.getContext();
    if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) throw new Error("This device can't make real-light photos (it needs WebGL 2). Try a computer, or use Quick picture.");
    samples = Math.min(2000, Math.max(16, Math.round(Number(samples) || 400)));
    maxMs = Math.min(300000, Math.max(5000, Number(maxMs) || 120000));
    const job = { cancelled: false, finishNow: false };
    photoing = job;
    const { WebGLPathTracer, GradientEquirectTexture } = await import('./vendor/pathtracer.js');
    const saved = { env: scene.environment, envI: scene.environmentIntensity, ctrl: controls.enabled, sel: selected, bg: scene.background };
    if (selected) { selected = null; render(design, null); } // no selection glow in the photo
    enterStudio({ angle, staging });
    photoSize(true);
    let aux = null;
    try { for (const o of studioGroup.children) if (o.isRectAreaLight) o.visible = false; aux = auxPasses(); } catch { aux = null; }
    for (const o of studioGroup.children) if (o.isRectAreaLight) o.visible = true;
    const skyTex = new GradientEquirectTexture();
    skyTex.topColor.set(studioSky[0]); skyTex.bottomColor.set(studioSky[1]); skyTex.update();
    scene.environment = skyTex;
    scene.background = skyTex;
    scene.environmentIntensity = studioSky[2];
    controls.enabled = false;
    let tracer = null;
    const finish = () => {
      try { tracer?.dispose(); } catch { /* ignore */ }
      skyTex.dispose();
      scene.environment = saved.env; scene.environmentIntensity = saved.envI; scene.background = saved.bg; controls.enabled = saved.ctrl;
      photoSize(false);
      leaveStudio();
      if (saved.sel) { selected = saved.sel; render(design, selected); }
      photoing = null; wake = Math.max(wake, 2);
    };
    // Let the page paint each message before the heavy steps, so it never looks frozen.
    const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    try {
      onStage('Measuring your room for the light engine…');
      await nextFrame();
      if (job.cancelled) { finish(); const e = new Error('Photo stopped.'); e.cancelled = true; throw e; }
      tracer = new WebGLPathTracer(renderer);
      tracer.tiles.set(2, 2);
      tracer.renderDelay = 0; tracer.fadeDuration = 0; tracer.minSamples = 1;
      tracer.dynamicLowRes = false; // one shader to prepare instead of two
      tracer.filterGlossyFactor = .5;
      tracer.setScene(scene, camera);
      onStage('Warming up your graphics card. The first photo on a device can take up to a minute; after that it starts fast.');
      await nextFrame();
      if (job.cancelled) { finish(); const e = new Error('Photo stopped.'); e.cancelled = true; throw e; }
    } catch (e) { if (e.cancelled) throw e; finish(); throw new Error("Couldn't start the photo on this device. Try Quick picture."); }
    const t0 = performance.now();
    let lastPreview = 0;
    return new Promise((resolve, reject) => {
      const step = () => {
        if (job.cancelled) { finish(); const e = new Error('Photo stopped.'); e.cancelled = true; return reject(e); }
        try { tracer.renderSample(); } catch (e) { finish(); return reject(new Error("The photo stopped: this device ran out of graphics memory. Try Quick picture.")); }
        const n = tracer.samples, t = performance.now();
        // A strong graphics card (a gaming laptop) gets through rays much faster: after a few seconds, raise the
        // target so it spends about 50 seconds making a cleaner photo, up to 1,200 rays per pixel.
        if (!job.tuned && t - t0 > 4000 && n > 0) { job.tuned = true; samples = Math.round(Math.min(1200, Math.max(samples, n / ((t - t0) / 1000) * 50))); }
        onProgress(Math.min(1, n / samples), n);
        if (t - lastPreview > 900) { lastPreview = t; onPreview(renderer.domElement.toDataURL('image/jpeg', .8)); }
        if (n >= samples || job.finishNow || t - t0 > maxMs) {
          onStage('Cleaning up the photo…');
          (async () => {
            let url, versions = null;
            // Fewer rays traced (slow device, or stopped early) means more grain, so the clean-up smooths more.
            try {
              if (aux) { const r = await finishPicture(aux, n, samples); versions = r.versions; url = r.versions[r.best]; }
              else url = cleanFireflies(renderer.domElement, 3, n >= samples * .75 ? 0 : Math.min(.6, 1 - n / samples));
            } catch { url = renderer.domElement.toDataURL('image/png'); }
            finish();
            onVersions(versions);
            resolve(url);
          })();
          return;
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  return {
    /** Real-light photo. Returns a PNG data URL. stopPhoto() cancels, finishPhoto() keeps it as it is now. */
    photo: takePhoto,
    /** Eye-level photo viewpoints for this room: [{ id, label }]. */
    photoAngles: () => photoAngles().map(({ id, label }) => ({ id, label })),
    previewAngle,
    stopPhoto() { if (photoing) photoing.cancelled = true; },
    finishPhoto() { if (photoing) photoing.finishNow = true; },
    isPhotoing: () => !!photoing,
    render(d, sel) { if (photoing) photoing.cancelled = true; render(d, sel); fishTanks = false; itemsGroup.traverse(o => { if (o.userData.fish) fishTanks = true; }); invalidate(); },
    resize() { resize(); invalidate(); },
    resetCamera: frame,
    /** Open or close one item's doors and drawers (animated). */
    setOpen(uid, on) { if (on) openTarget.add(uid); else openTarget.delete(uid); invalidate(); },
    isOpen(uid) { return openAll || openTarget.has(uid); },
    setOpenAll(on) { openAll = !!on; if (!on) openTarget.clear(); invalidate(); },
    canOpen(uid) { return !!byUid.get(uid)?.userData.parts?.length; },
    setLighting(mode) { lighting = LIGHTING[mode] ? mode : 'day'; applyLighting(); invalidate(); },
    setQuality(q) {
      quality = q === 'low' ? 'low' : 'high';
      if (QUALITY !== quality) { QUALITY = quality; fmats.clear(); roomKey = ''; if (design) render(design, selected); }
      applyLighting(); resize(); invalidate();
    },
    snapshot() { renderer.render(scene, camera); return renderer.domElement.toDataURL('image/png'); },
    stop() { running = false; },
  };
}
