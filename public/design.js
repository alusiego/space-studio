// Room logic with no browser code, so it runs in tests too.
// Coordinates: the room is a rectangle from (0,0) at the back-left corner to (room.w, room.d).
// x grows to the right, y grows towards the front. All sizes in centimetres.
// An item's x,y is its centre. rot is 0, 90, 180 or 270.
// At rot 0 the item's back is against the back wall and its front faces +y.
import { ROOMS, findItem } from './catalog.js';
import { fitChecks } from './fit.js';
import { toItem, cleanDesignProducts, CUSTOM_REF, ProductError } from './product.js';
import { isFinish, SLOTS, EXTRAS } from './materials.js';
import { FLOORS } from './catalog.js';

export const ROTATIONS = [0, 90, 180, 270];
const FRONT = { 0: [0, 1], 90: [1, 0], 180: [0, -1], 270: [-1, 0] };

let counter = 0;
export function uid() {
  counter = (counter + 1) % 1e6;
  return Date.now().toString(36) + counter.toString(36) + Math.random().toString(36).slice(2, 6);
}

export function newDesign(roomType = 'kitchen') {
  const r = ROOMS[roomType] || ROOMS.kitchen;
  return {
    version: 1,
    name: `My ${r.label.toLowerCase()}`,
    roomType: ROOMS[roomType] ? roomType : 'kitchen',
    room: { ...r.room },
    wallColor: r.wallColor,
    floor: r.floor,
    items: [],
  };
}

// Custom products live inside the design (design.products), keyed by a ref like "c:abc123xyz".
const itemCache = new WeakMap();
export function lookup(design, ref) {
  const map = design.products;
  if (map && typeof ref === 'string' && CUSTOM_REF.test(ref) && Object.prototype.hasOwnProperty.call(map, ref)) {
    const p = map[ref];
    if (!p || typeof p !== 'object') return null;
    if (!itemCache.has(p)) itemCache.set(p, toItem(ref, p));
    return itemCache.get(p);
  }
  return findItem(design.roomType, ref);
}
export function spec(design, item) {
  return lookup(design, item.ref);
}

/** Footprint rectangle {x1,y1,x2,y2} of a placed item. */
export function footprint(design, item) {
  const s = spec(design, item);
  if (!s) return null;
  const turned = item.rot === 90 || item.rot === 270;
  const fw = turned ? s.d : s.w, fd = turned ? s.w : s.d;
  return { x1: item.x - fw / 2, y1: item.y - fd / 2, x2: item.x + fw / 2, y2: item.y + fd / 2, w: fw, d: fd };
}

export function heightRange(design, item) {
  const s = spec(design, item);
  const lift = s?.lift || 0;
  return [lift, lift + (s?.h || 0)];
}

const round = v => Math.round(v * 10) / 10;

/**
 * Clamp an item inside the room; wall items are pushed flat against the nearest wall.
 * keepWall = true keeps a wall item on the wall it is already on (used by fixes and snapping,
 * so sliding a cabinet into a corner never flips it onto the side wall).
 */
export function place(design, item, x, y, keepWall = false) {
  const s = spec(design, item);
  if (!s) return item;
  // A broken number (from a bad drag, a typo or a bad fix) never moves anything: keep where it was.
  if (!Number.isFinite(x)) x = Number.isFinite(item.x) ? item.x : design.room.w / 2;
  if (!Number.isFinite(y)) y = Number.isFinite(item.y) ? item.y : design.room.d / 2;
  const { w: W, d: D } = design.room;
  if (s.wall) {
    const dist = { 0: y, 180: D - y, 90: x, 270: W - x };
    const rot = keepWall && ROTATIONS.includes(item.rot) ? item.rot : ROTATIONS.reduce((best, r) => (dist[r] < dist[best] ? r : best), 0);
    item.rot = rot;
    const half = s.d / 2, along = s.w / 2;
    if (rot === 0) { item.y = half; item.x = clamp(x, along, W - along); }
    if (rot === 180) { item.y = D - half; item.x = clamp(x, along, W - along); }
    if (rot === 90) { item.x = half; item.y = clamp(y, along, D - along); }
    if (rot === 270) { item.x = W - half; item.y = clamp(y, along, D - along); }
  } else {
    item.x = x; item.y = y;
    const f = footprint(design, item);
    item.x = clamp(x, f.w / 2, W - f.w / 2);
    item.y = clamp(y, f.d / 2, D - f.d / 2);
  }
  item.x = round(item.x); item.y = round(item.y);
  return item;
}

function clamp(v, lo, hi) { return hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)); }

export function addItem(design, ref, at) {
  const s = lookup(design, ref);
  if (!s) throw new Error(`Unknown item ${ref}`);
  const item = { uid: uid(), ref, x: 0, y: 0, rot: 0 };
  const start = at || freeSpot(design, s);
  place(design, item, start.x, start.y);
  design.items.push(item);
  return item;
}

/** Find a spot for a new item: walk along the walls, then the middle, avoiding overlaps. */
function freeSpot(design, s) {
  const { w: W, d: D } = design.room;
  const tries = [];
  for (let x = s.w / 2; x <= W - s.w / 2; x += 10) tries.push({ x, y: 0 });
  for (let y = s.w / 2; y <= D - s.w / 2; y += 10) tries.push({ x: 0, y }, { x: W, y });
  if (!s.wall) {
    // Start near the middle and spiral outwards so free items land somewhere sensible.
    const grid = [];
    for (let y = 0; y <= D; y += 15) for (let x = 0; x <= W; x += 15) grid.push({ x, y });
    grid.sort((a, b) => Math.hypot(a.x - W / 2, a.y - D * .55) - Math.hypot(b.x - W / 2, b.y - D * .55));
    tries.unshift(...grid);
  }
  for (const t of tries) {
    const probe = { uid: '_probe', ref: s.ref, x: 0, y: 0, rot: 0 };
    place(design, probe, t.x, t.y);
    const clash = design.items.some(o => overlaps(design, probe, o));
    if (!clash) return t;
  }
  return { x: W / 2, y: D / 2 };
}

export function rotate(design, item) {
  const s = spec(design, item);
  if (s?.wall) {
    // Wall items move to the next wall clockwise, keeping their spot along it.
    const { w: W, d: D } = design.room;
    const next = { 0: [W, item.x / W * D], 270: [item.y / D * W, D], 180: [0, item.x / W * D], 90: [item.y / D * W, 0] }[item.rot];
    return place(design, item, next[0], next[1]);
  }
  item.rot = (item.rot + 90) % 360;
  return place(design, item, item.x, item.y);
}

function rectsOverlap(a, b, gap = 0.5) {
  return a.x1 < b.x2 - gap && b.x1 < a.x2 - gap && a.y1 < b.y2 - gap && b.y1 < a.y2 - gap;
}

export function overlaps(design, a, b) {
  if (a.uid === b.uid) return false;
  const sa = spec(design, a), sb = spec(design, b);
  if (!sa || !sb) return false;
  if (sa.shape === 'rug' || sb.shape === 'rug') return false;
  const [a1, a2] = heightRange(design, a), [b1, b2] = heightRange(design, b);
  if (a2 <= b1 || b2 <= a1) return false; // one is above the other (wall cabinet over base cabinet)
  return rectsOverlap(footprint(design, a), footprint(design, b));
}

/** Rectangle of free floor needed in front of an item. */
export function frontZone(design, item, depth) {
  const f = footprint(design, item);
  const [fx, fy] = FRONT[item.rot];
  if (fy === 1) return { x1: f.x1, x2: f.x2, y1: f.y2, y2: f.y2 + depth };
  if (fy === -1) return { x1: f.x1, x2: f.x2, y1: f.y1 - depth, y2: f.y1 };
  if (fx === 1) return { x1: f.x2, x2: f.x2 + depth, y1: f.y1, y2: f.y2 };
  return { x1: f.x1 - depth, x2: f.x1, y1: f.y1, y2: f.y2 };
}

let blockedBy = null;
function zoneBlocked(design, zone, except, ignoreShapes = []) {
  blockedBy = null;
  const { w: W, d: D } = design.room;
  if (zone.x1 < -0.5 || zone.y1 < -0.5 || zone.x2 > W + 0.5 || zone.y2 > D + 0.5) return Object.assign('the wall', {});
  for (const o of design.items) {
    if (o.uid === except.uid) continue;
    const s = spec(design, o);
    if (!s || s.shape === 'rug' || s.structure || (s.lift || 0) >= 100 || ignoreShapes.includes(s.shape)) continue;
    if (rectsOverlap(zone, footprint(design, o))) { blockedBy = o.uid; return s.name.toLowerCase(); }
  }
  return null;
}

function centreDistance(design, a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function gapBetween(fa, fb) {
  const dx = Math.max(0, fb.x1 - fa.x2, fa.x1 - fb.x2);
  const dy = Math.max(0, fb.y1 - fa.y2, fa.y1 - fb.y2);
  return Math.hypot(dx, dy);
}

/**
 * Design checks. Each check: { level: 'problem' | 'tip' | 'good', text, items: [uid] }.
 * The guidance numbers are common planning rules of thumb, not building codes.
 */
export function checks(design, fmt = n => `${Math.round(n)} cm`) {
  const out = [];
  const { w: W, d: D } = design.room;
  const byRole = role => design.items.filter(i => spec(design, i)?.role === role);

  for (const it of design.items) {
    const f = footprint(design, it);
    if (!f) { out.push({ level: 'problem', text: `Unknown item "${it.ref}".`, items: [it.uid] }); continue; }
    if (f.x1 < -0.5 || f.y1 < -0.5 || f.x2 > W + 0.5 || f.y2 > D + 0.5) {
      out.push({ level: 'problem', text: `${spec(design, it).name} sticks out of the room.`, items: [it.uid] });
    }
  }
  for (let i = 0; i < design.items.length; i++) {
    for (let j = i + 1; j < design.items.length; j++) {
      const a = design.items[i], b = design.items[j];
      const twin = a.ref === b.ref && a.rot === b.rot && Math.round(a.x) === Math.round(b.x) && Math.round(a.y) === Math.round(b.y);
      if (!twin && overlaps(design, a, b)) {
        out.push({ level: 'problem', text: `${spec(design, a).name} and ${spec(design, b).name} overlap.`, items: [a.uid, b.uid] });
      }
    }
  }
  for (const door of design.items.filter(i => i.ref === 'door')) {
    const zone = frontZone(design, door, 90);
    const by = zoneBlocked(design, zone, door);
    if (by && by !== 'the wall') out.push({ level: 'problem', text: `The door can't open fully: the ${by} is in the way.`, items: [door.uid, blockedBy] });
  }

  if (design.roomType === 'kitchen') {
    const [sink] = byRole('sink'), [stove] = byRole('stove'), [fridge] = byRole('fridge');
    if (sink && stove && fridge) {
      const legs = [centreDistance(design, sink, stove), centreDistance(design, stove, fridge), centreDistance(design, fridge, sink)];
      const total = legs.reduce((a, b) => a + b, 0);
      const short = legs.some(l => l < 120), long = legs.some(l => l > 275);
      if (total > 790 || long) out.push({ level: 'tip', text: `Work triangle is ${fmt(total)}. Sink, cooker and fridge are a long walk apart (aim for each side ${fmt(120)}–${fmt(275)}, total under ${fmt(790)}).`, items: [sink.uid, stove.uid, fridge.uid] });
      else if (short) out.push({ level: 'tip', text: `Sink, cooker and fridge are very close together. Leave at least ${fmt(120)} between each for counter space.`, items: [sink.uid, stove.uid, fridge.uid] });
      else out.push({ level: 'good', text: `Good work triangle: ${fmt(total)} between sink, cooker and fridge.`, items: [sink.uid, stove.uid, fridge.uid] });
    } else {
      out.push({ level: 'tip', text: 'Add a sink unit, a cooker and a fridge to check the work triangle.', items: [] });
    }
    for (const it of design.items.filter(i => spec(design, i)?.shape === 'island')) {
      const f = footprint(design, it);
      // NKBA: 107 cm (42") work aisle facing counters, 91 cm (36") walkway past plain walls.
      const tight = design.items.some(o => o.uid !== it.uid && spec(design, o)?.wall && !spec(design, o).structure && (spec(design, o).lift || 0) < 90 && gapBetween(f, footprint(design, o)) < 107);
      const wallGap = Math.min(f.x1, f.y1, W - f.x2, D - f.y2);
      if (tight) out.push({ level: 'tip', kind: 'aisle', text: `Leave about ${fmt(107)} between the island and the counters (${fmt(122)} if two people cook).`, items: [it.uid] });
      else if (wallGap < 91) out.push({ level: 'tip', kind: 'aisle', text: `Leave at least ${fmt(91)} of walkway around the island.`, items: [it.uid] });
    }
  }

  if (design.roomType === 'bathroom') {
    for (const t of byRole('toilet')) {
      const by = zoneBlocked(design, frontZone(design, t, 60), t);
      if (by) out.push({ level: 'problem', text: `The toilet needs about ${fmt(60)} of free space in front; the ${by} is in the way.`, items: [t.uid, blockedBy].filter(Boolean) });
      const s = spec(design, t);
      const side = { ...footprint(design, t) };
      const sideways = t.rot === 0 || t.rot === 180;
      const zone = sideways ? { x1: t.x - 40, x2: t.x + 40, y1: side.y1, y2: side.y2 } : { x1: side.x1, x2: side.x2, y1: t.y - 40, y2: t.y + 40 };
      const cramped = zone.x1 < -0.5 || zone.y1 < -0.5 || zone.x2 > W + 0.5 || zone.y2 > D + 0.5 ||
        design.items.some(o => o.uid !== t.uid && !spec(design, o).structure && rectsOverlap(zone, footprint(design, o)) && (spec(design, o).lift || 0) < 100);
      if (cramped) out.push({ level: 'tip', text: `Give the ${s.name.toLowerCase()} about ${fmt(40)} from its centre to anything on either side.`, items: [t.uid] });
    }
    for (const b of byRole('basin')) {
      const by = zoneBlocked(design, frontZone(design, b, 70), b);
      if (by) out.push({ level: 'tip', text: `Leave about ${fmt(70)} in front of the vanity; the ${by} is close.`, items: [b.uid, blockedBy].filter(Boolean) });
    }
  }

  if (design.roomType === 'nursery') {
    const cribs = byRole('crib');
    for (const c of cribs) {
      const fc = footprint(design, c);
      for (const w of design.items.filter(i => i.ref === 'window')) {
        if (gapBetween(fc, footprint(design, w)) < 60) out.push({ level: 'problem', text: 'Move the crib away from the window: blind cords and draughts are a risk for babies.', items: [c.uid, w.uid] });
      }
      for (const sh of byRole('wall-shelf')) {
        if (gapBetween(fc, footprint(design, sh)) < 1) out.push({ level: 'problem', text: "Don't hang shelves over the crib: things can fall in.", items: [c.uid, sh.uid] });
      }
    }
    if (!cribs.length) out.push({ level: 'tip', text: 'Add a crib to get baby-safety checks.', items: [] });
  }

  if (design.roomType === 'office') {
    for (const desk of byRole('desk')) {
      const by = zoneBlocked(design, frontZone(design, desk, 90), desk, ['chair']);
      if (by) out.push({ level: 'tip', text: `Leave about ${fmt(90)} behind the desk to move your chair; the ${by} is in the way.`, items: [desk.uid, blockedBy].filter(Boolean) });
    }
  }

  out.push(...fitChecks(design, fmt));

  if (!out.some(c => c.level === 'problem') && design.items.length) {
    out.unshift({ level: 'good', text: 'No clashes: everything fits.', items: [] });
  }
  // Problems first (things that can't work), then what's good, then tips.
  const rank = { problem: 0, good: 1, tip: 2 };
  return out.map((c, i) => [c, i]).sort((a, b) => rank[a[0].level] - rank[b[0].level] || a[1] - b[1]).map(([c]) => c);
}

/** Shopping list grouped by item, with a total. */
export function estimate(design) {
  const lines = new Map();
  for (const it of design.items) {
    const s = spec(design, it);
    if (!s || !s.price) continue;
    const line = lines.get(s.ref) || { ref: s.ref, name: s.name, qty: 0, unit: s.price, total: 0 };
    line.qty += 1; line.total += s.price;
    lines.set(s.ref, line);
  }
  const list = [...lines.values()].sort((a, b) => b.total - a.total);
  const branded = [...new Map(design.items.map(i => spec(design, i)).filter(s => s && s.brand && !s.price).map(s => [s.ref, s])).values()];
  return { lines: list, total: list.reduce((a, l) => a + l.total, 0), branded };
}

/** Check a design that came from outside (a saved file or the API). Returns an error message or null. */
export function invalid(design) {
  if (!design || typeof design !== 'object') return 'Design must be an object.';
  if (!ROOMS[design.roomType]) return 'Unknown room type.';
  const r = design.room;
  if (!r || ![r.w, r.d, r.h].every(v => Number.isFinite(v) && v >= 100 && v <= 2000)) return 'Room sizes must be between 100 and 2000 cm.';
  if (typeof design.name !== 'string' || design.name.length > 80) return 'Name must be text up to 80 characters.';
  if (!Array.isArray(design.items) || design.items.length > 300) return 'Too many items (300 max).';
  if (design.products != null) {
    try { cleanDesignProducts(design.products); } catch (e) { if (e instanceof ProductError) return e.message; throw e; }
  }
  for (const it of design.items) {
    if (!it || typeof it.uid !== 'string' || it.uid.length > 40) return 'Each item needs an id.';
    if (!lookup(design, it.ref)) return `Unknown item "${String(it.ref).slice(0, 40)}".`;
    if (![it.x, it.y].every(Number.isFinite) || !ROTATIONS.includes(it.rot)) return 'Item position or rotation is wrong.';
    if (it.color != null && !/^#[0-9a-f]{6}$/i.test(it.color)) return 'Item colours must look like #aabbcc.';
    if (it.finish != null && !isFinish(it.finish)) return 'Unknown finish.';
  }
  if (design.wallColor != null && !/^#[0-9a-f]{6}$/i.test(design.wallColor)) return 'Wall colour must look like #aabbcc.';
  if (design.floor != null && !(typeof design.floor === 'string' && Object.prototype.hasOwnProperty.call(FLOORS, design.floor))) return 'Unknown floor.';
  if (design.extras != null) {
    if (typeof design.extras !== 'object' || Array.isArray(design.extras)) return 'Extras must be an object.';
    for (const [k, v] of Object.entries(design.extras)) {
      if (!Object.prototype.hasOwnProperty.call(EXTRAS, k)) return 'Unknown extra.';
      if (typeof v !== 'boolean') return 'Extras are on or off.';
    }
  }
  if (design.finishes != null) {
    if (typeof design.finishes !== 'object' || Array.isArray(design.finishes)) return 'Finishes must be an object.';
    for (const [k, v] of Object.entries(design.finishes)) {
      if (!Object.prototype.hasOwnProperty.call(SLOTS, k)) return 'Unknown finish slot.';
      if (v != null && !isFinish(v)) return 'Unknown finish.';
    }
  }
  return null;
}

/**
 * A clean copy of a design that already passed invalid(): only known fields are kept,
 * and custom products are re-checked and stripped of anything unexpected. Used by the server on every save.
 */
export function cleanDesign(d) {
  const products = cleanDesignProducts(d.products);
  const used = new Set(d.items.map(i => i.ref));
  const keep = products && Object.fromEntries(Object.entries(products).filter(([k]) => used.has(k)));
  return {
    version: 1,
    name: d.name.trim() || 'Untitled design',
    roomType: d.roomType,
    room: { w: d.room.w, d: d.room.d, h: d.room.h },
    wallColor: d.wallColor || null,
    floor: typeof d.floor === 'string' ? d.floor : null,
    ...(d.extras && Object.values(d.extras).some(Boolean) ? { extras: Object.fromEntries(Object.entries(d.extras).filter(([, v]) => v === true)) } : {}),
    ...(d.finishes && Object.values(d.finishes).some(Boolean) ? { finishes: Object.fromEntries(Object.entries(d.finishes).filter(([, v]) => v)) } : {}),
    items: d.items.map(i => ({ uid: i.uid, ref: i.ref, x: i.x, y: i.y, rot: i.rot, ...(i.color ? { color: i.color } : {}), ...(i.finish ? { finish: i.finish } : {}) })),
    ...(keep && Object.keys(keep).length ? { products: keep } : {}),
  };
}

