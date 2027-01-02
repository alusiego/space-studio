// Smart fitting and the deeper design checker.
// Everything here is plain room maths (no browser code) so it runs in tests too.
//
// Words used below:
//   wall    which wall an item is on: 0 = back, 90 = left, 180 = front, 270 = right (same as its rot)
//   along   position measured along that wall (x for back/front walls, y for left/right walls)
//   span    [start, end] of an item along its wall
//   layer   'base' = things standing on the floor below worktop height; 'upper' = wall cabinets, shelves.
//           Tall units (pantry, fridge) are in both layers.
import { spec, footprint, place, addItem, frontZone, checks } from './design.js';
import { itemsFor } from './catalog.js';
import { heaterClearance } from './electrical.js';

export const SNAP_DISTANCE = 12;   // cm: how close an edge must be before it clicks into place
const SMALL_GAP = 15;              // cm: gaps smaller than this look like mistakes
const TOLERANCE = 1.3;             // cm: gaps under about half an inch are normal fitting tolerance
const CORNER_REACH = 65;           // cm: how far from a corner a perpendicular cabinet "owns" the corner
const ALIGN_MAX = 8;               // cm: upper/base edges this close are probably meant to line up
const CM = n => `${Math.round(n)} cm`;
// Generic names read better in lower case mid-sentence; brand names keep their capitals.
const lc = s => (s.brand ? s.name : s.name.toLowerCase());

const isWallItem = (design, it) => !!spec(design, it)?.wall;
const wallLength = (design, wall) => (wall === 0 || wall === 180 ? design.room.w : design.room.d);
const WALL_NAME = { 0: 'back wall', 90: 'left wall', 180: 'front wall', 270: 'right wall' };

export function span(design, it) {
  const f = footprint(design, it);
  return it.rot === 0 || it.rot === 180 ? [f.x1, f.x2] : [f.y1, f.y2];
}
function depthOf(design, it) {
  const f = footprint(design, it);
  return it.rot === 0 || it.rot === 180 ? f.d : f.w;
}
function inLayer(s, layer) {
  if (!s || s.structure || s.onTop || s.shape === 'rug') return false;
  const bottom = s.lift || 0, top = bottom + s.h;
  return layer === 'base' ? bottom < 100 : top > 140;
}
/** Items on one wall in one layer, sorted along the wall. */
export function wallRun(design, wall, layer) {
  return design.items
    .filter(it => isWallItem(design, it) && it.rot === wall && inLayer(spec(design, it), layer))
    .map(it => ({ it, s: spec(design, it), a: span(design, it) }))
    .sort((p, q) => p.a[0] - q.a[0]);
}
/** Doors (and, for wall cabinets, windows) that a run must stop at. */
function stops(design, wall, layer) {
  return design.items.filter(it => {
    const s = spec(design, it);
    if (!s?.structure || it.rot !== wall) return false;
    return it.ref === 'door' || (layer === 'upper' && it.ref === 'window');
  }).map(it => ({ it, s: spec(design, it), a: span(design, it), stop: true }));
}

/** Where a run on this wall can start and end, after cabinets on the two side walls take the corners. */
export function limits(design, wall, layer) {
  const L = wallLength(design, wall);
  // For each end of this wall: which side wall meets it, and where along that side wall the corner is.
  const ends = {
    0: [[90, 0], [270, 0]],
    180: [[90, design.room.d], [270, design.room.d]],
    90: [[0, 0], [180, 0]],
    270: [[0, design.room.w], [180, design.room.w]],
  }[wall];
  const block = ([side, corner]) => {
    let deepest = 0;
    for (const { it, a } of wallRun(design, side, layer)) {
      const reach = Math.min(Math.abs(a[0] - corner), Math.abs(a[1] - corner));
      if (reach < CORNER_REACH) deepest = Math.max(deepest, depthOf(design, it));
    }
    return deepest;
  };
  const start = block(ends[0]), end = block(ends[1]);
  // What sits in each corner on the side wall: a low base cabinet (a real corner cabinet) or something tall like a fridge.
  const kind = ([side, corner]) => {
    const near = wallRun(design, side, layer).filter(({ a }) => Math.min(Math.abs(a[0] - corner), Math.abs(a[1] - corner)) < CORNER_REACH);
    if (!near.length) return null;
    return near.some(p => p.s.h > 100 || p.s.role === 'fridge') ? 'tall' : 'base';
  };
  return { start, end: L - end, startCorner: start > 0, endCorner: end > 0, startKind: kind(ends[0]), endKind: kind(ends[1]), length: L };
}

// ---------- Snapping while dragging ----------

/**
 * Move an item to (x, y) and click its edges onto nearby edges: neighbours on the same wall,
 * the corners, and (for wall cabinets) the cabinets underneath. Returns { snapped, guides }.
 * guides are short lines in room coordinates for the plan to draw.
 */
export function snapItem(design, item, x, y, tol = SNAP_DISTANCE) {
  place(design, item, x, y);
  const s = spec(design, item);
  if (!s) return { snapped: false, guides: [] };
  return s.wall ? snapOnWall(design, item, s, tol) : snapFree(design, item, tol);
}

function snapOnWall(design, item, s, tol) {
  const wall = item.rot;
  const layers = ['base', 'upper'].filter(l => inLayer(s, l));
  if (!layers.length && !s.structure) return { snapped: false, guides: [] };
  const targets = [];
  for (const layer of (layers.length ? layers : ['base'])) {
    const lim = limits(design, wall, layer);
    targets.push(lim.start, lim.end);
    for (const o of [...wallRun(design, wall, layer), ...stops(design, wall, layer)]) {
      if (o.it.uid !== item.uid) targets.push(o.a[0], o.a[1]);
    }
  }
  // Wall cabinets also line up with the edges of the cabinets below them, and the other way round.
  const other = layers.includes('upper') && !layers.includes('base') ? 'base' : layers.includes('base') && !layers.includes('upper') ? 'upper' : null;
  if (other) for (const o of wallRun(design, wall, other)) targets.push(o.a[0], o.a[1]);

  const [a1, a2] = span(design, item);
  let best = null;
  for (const t of targets) {
    for (const edge of [a1, a2]) {
      const shift = t - edge;
      if (Math.abs(shift) <= tol && Math.abs(shift) > 0.05 && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, at: t };
    }
  }
  if (!best) {
    const exact = targets.find(t => Math.abs(t - a1) <= 0.05 || Math.abs(t - a2) <= 0.05);
    return { snapped: exact !== undefined, guides: exact !== undefined ? [guide(design, wall, exact)] : [] };
  }
  const before = { x: item.x, y: item.y };
  const along = wall === 0 || wall === 180 ? 'x' : 'y';
  place(design, item, item.x + (along === 'x' ? best.shift : 0), item.y + (along === 'y' ? best.shift : 0), true);
  if (clashes(design, item)) { place(design, item, before.x, before.y, true); return { snapped: false, guides: [] }; }
  return { snapped: true, guides: [guide(design, wall, best.at)] };
}

function snapFree(design, item, tol) {
  const f = footprint(design, item);
  const { w: W, d: D } = design.room;
  const xs = [0, W], ys = [0, D], cx = [], cy = [];
  for (const o of design.items) {
    if (o.uid === item.uid || spec(design, o)?.shape === 'rug') continue;
    const g = footprint(design, o);
    if (!g) continue;
    xs.push(g.x1, g.x2); ys.push(g.y1, g.y2); cx.push(o.x); cy.push(o.y);
  }
  const pick = (edges, mine, centres, c) => {
    let best = null;
    for (const t of edges) for (const e of mine) { const sh = t - e; if (Math.abs(sh) <= tol && Math.abs(sh) > 0.05 && (!best || Math.abs(sh) < Math.abs(best.sh))) best = { sh, at: t }; }
    for (const t of centres) { const sh = t - c; if (Math.abs(sh) <= tol / 2 && Math.abs(sh) > 0.05 && (!best || Math.abs(sh) < Math.abs(best.sh))) best = { sh, at: t }; }
    return best;
  };
  const bx = pick(xs, [f.x1, f.x2], cx, item.x), by = pick(ys, [f.y1, f.y2], cy, item.y);
  if (!bx && !by) return { snapped: false, guides: [] };
  const before = { x: item.x, y: item.y };
  place(design, item, item.x + (bx?.sh || 0), item.y + (by?.sh || 0));
  if (clashes(design, item)) { place(design, item, before.x, before.y); return { snapped: false, guides: [] }; }
  const guides = [];
  if (bx) guides.push({ x1: bx.at, y1: 0, x2: bx.at, y2: D });
  if (by) guides.push({ x1: 0, y1: by.at, x2: W, y2: by.at });
  return { snapped: true, guides };
}

function guide(design, wall, at) {
  const { w: W, d: D } = design.room;
  if (wall === 0) return { x1: at, y1: 0, x2: at, y2: 130 };
  if (wall === 180) return { x1: at, y1: D - 130, x2: at, y2: D };
  if (wall === 90) return { x1: 0, y1: at, x2: 130, y2: at };
  return { x1: W - 130, y1: at, x2: W, y2: at };
}

function clashes(design, item) {
  const s = spec(design, item), f = footprint(design, item);
  const lo = s.lift || 0, hi = lo + s.h;
  return design.items.some(o => {
    if (o.uid === item.uid) return false;
    const so = spec(design, o);
    if (!so || so.shape === 'rug' || so.structure && s.structure) return false;
    const olo = so.lift || 0, ohi = olo + so.h;
    if (ohi <= lo || hi <= olo) return false;
    const g = footprint(design, o);
    return f.x1 < g.x2 - 0.5 && g.x1 < f.x2 - 0.5 && f.y1 < g.y2 - 0.5 && g.y1 < f.y2 - 0.5;
  });
}

// ---------- Filling gaps with standard cabinet widths ----------

/** Cabinets JAY/fitting may use to fill a run, widest first. */
export function fillers(roomType, layer) {
  return itemsFor(roomType)
    .filter(s => s.wall && !s.brand && !s.structure && !s.role && !s.blind && (s.shape === 'cabinet' || s.shape === 'drawers'))
    .filter(s => layer === 'upper' ? (s.lift || 0) >= 100 : !s.lift && s.h <= 95)
    .sort((a, b) => b.w - a.w);
}

/** Best mix of cabinet widths for a gap: fills as much as possible, then uses as few boxes as possible. */
export function bestFill(gap, widths) {
  const G = Math.floor(gap + 0.001);
  if (G <= 0 || !widths.length) return { pieces: [], used: 0, left: Math.max(0, gap) };
  const best = new Array(G + 1).fill(null);
  best[0] = [];
  for (let g = 1; g <= G; g++) {
    for (const w of widths) {
      if (w <= g && best[g - w] && (!best[g] || best[g - w].length + 1 < best[g].length)) best[g] = [...best[g - w], w];
    }
  }
  for (let g = G; g >= 0; g--) if (best[g]) return { pieces: best[g].sort((a, b) => b - a), used: g, left: Math.round((gap - g) * 10) / 10 };
  return { pieces: [], used: 0, left: gap };
}

function centreFor(design, wall, along, depth) {
  const { w: W, d: D } = design.room;
  if (wall === 0) return { x: along, y: depth / 2 };
  if (wall === 180) return { x: along, y: D - depth / 2 };
  if (wall === 90) return { x: depth / 2, y: along };
  return { x: W - depth / 2, y: along };
}

function fillOps(design, wall, layer, from, to) {
  const kinds = fillers(design.roomType, layer);
  const byWidth = new Map();
  for (const k of kinds) if (!byWidth.has(k.w)) byWidth.set(k.w, k);
  const plan = bestFill(to - from, [...byWidth.keys()]);
  if (!plan.pieces.length) return null;
  const ops = [];
  let at = from; // pieces sit flush from the left; any leftover becomes one filler strip at the right
  for (const w of plan.pieces) {
    const k = byWidth.get(w);
    const c = centreFor(design, wall, at + w / 2, k.d);
    ops.push({ op: 'add', ref: k.ref, x: c.x, y: c.y, rot: wall });
    at += w;
  }
  return { plan, ops, names: plan.pieces.map(w => byWidth.get(w).name) };
}

// ---------- Applying fixes ----------

/**
 * Apply a fix from a check. Ops: move {uid,x,y}, add {ref,x,y}, remove {uid}.
 * Unknown items are skipped, so a stale fix can never break a design.
 */
export function applyFix(design, fix) {
  if (!fix || !Array.isArray(fix.ops)) return false;
  let changed = false;
  for (const op of fix.ops.slice(0, 40)) {
    if (!op || typeof op !== 'object') continue;
    if (op.op === 'move' || op.op === 'remove') {
      const it = design.items.find(i => i.uid === op.uid);
      if (!it) continue;
      if (op.op === 'remove') { design.items = design.items.filter(i => i !== it); changed = true; continue; }
      if (![op.x, op.y].every(Number.isFinite)) continue;
      if ([0, 90, 180, 270].includes(op.rot)) it.rot = op.rot;
      place(design, it, op.x, op.y, op.keepWall === true || [0, 90, 180, 270].includes(op.rot)); changed = true;
    } else if (op.op === 'swap') {
      // Change an item for another catalog item (same colour and finish), e.g. a narrower cabinet.
      const it = design.items.find(i => i.uid === op.uid);
      if (!it || typeof op.ref !== 'string' || ![op.x, op.y].every(Number.isFinite)) continue;
      const next = spec({ ...design, items: [] }, { ref: op.ref });
      if (!next) continue;
      it.ref = op.ref;
      place(design, it, op.x, op.y, true);
      changed = true;
    } else if (op.op === 'add') {
      if (![op.x, op.y].every(Number.isFinite) || design.items.length >= 300) continue;
      try {
        const it = addItem(design, op.ref, { x: op.x, y: op.y });
        if ([0, 90, 180, 270].includes(op.rot) && spec(design, it).wall) { it.rot = op.rot; place(design, it, op.x, op.y, true); }
        changed = true;
      } catch { /* unknown item: skip */ }
    }
  }
  return changed;
}

/** Keep applying the safe automatic fixes until nothing is left to fix (max 30 rounds). */
export function autoFix(design, fmt = CM) {
  // Tidy up only keeps a fix if it doesn't cause a new problem somewhere else (e.g. moving a microwave onto a
  // worktop that something else is crowding). A fix that would make things worse is skipped.
  const problemsNow = () => new Set(checks(design, fmt).filter(c => c.level === 'problem').map(c => c.text));
  let count = 0;
  const skipped = new Set();
  for (let round = 0; round < 40; round++) {
    const next = fitChecks(design, fmt).find(c => c.fix?.auto && !skipped.has(c.text));
    if (!next) break;
    const before = JSON.stringify(design.items), had = problemsNow();
    applyFix(design, next.fix);
    const now = JSON.stringify(design.items);
    if (now === before) { skipped.add(next.text); continue; }
    const after = problemsNow();
    if ([...after].some(t => !had.has(t)) || after.size > had.size) { design.items = JSON.parse(before); skipped.add(next.text); continue; }
    count++;
  }
  return count;
}

// ---------- The checker ----------

/**
 * Fitting checks. Same shape as design.js checks ({ level, text, items }) plus an optional
 * fix: { label, ops, auto } that the planner shows as a button.
 * fmt turns centimetres into text in the person's units.
 */
export function fitChecks(design, fmt = CM) {
  const out = [];
  const name = it => spec(design, it).name;
  const kitchen = design.roomType === 'kitchen';
  const fitted = kitchen; // rooms built from fitted cabinet runs; loose furniture can stand where it likes

  // 1. Exact duplicates: two identical items in the same spot (one hides the other, and the 3D view flickers).
  const seen = new Map();
  for (const it of design.items) {
    const key = `${it.ref}|${Math.round(it.x)}|${Math.round(it.y)}|${it.rot}`;
    if (seen.has(key)) out.push({ level: 'problem', kind: 'duplicate', text: `Two ${lc(spec(design, it))} units are in exactly the same spot, so one hides the other.`, items: [it.uid, seen.get(key)], fix: { label: 'Remove the extra one', ops: [{ op: 'remove', uid: it.uid }], auto: true } });
    else seen.set(key, it.uid);
  }

  for (const wall of [0, 90, 180, 270]) {
    for (const layer of ['base', 'upper']) {
      const run = wallRun(design, wall, layer);
      if (!run.length) continue;
      const lim = limits(design, wall, layer);
      const fences = [...run, ...stops(design, wall, layer)].sort((p, q) => p.a[0] - q.a[0]);
      const where = WALL_NAME[wall];

      // 2. Gaps: at the ends and between neighbours.
      let prevEnd = lim.start, prevItem = null, prevCorner = lim.startCorner;
      const check = (gapStart, gapEnd, left, right, cornerLeft, cornerRight) => {
        if (!fitted || layer !== 'base') return;
        const g = gapEnd - gapStart;
        if (g < -0.5) return; // overlaps are reported elsewhere
        const cabinetish = p => p && !p.stop && ['cabinet', 'drawers', 'appliance', 'sink', 'range', 'oven'].includes(p.s.shape);
        // Next to a corner cabinet the right gap is about 5 cm, so doors and drawer handles don't hit each other.
        // Only a real corner cabinet (a low base unit) counts; a fridge or tall unit in the corner is an access problem, checked below.
        const cornerSide = cornerLeft && lim.startKind === 'base' && cabinetish(right) ? right : cornerRight && lim.endKind === 'base' && cabinetish(left) ? left : null;
        if (cornerSide) {
          if (g >= 3 && g <= 7 || g >= SMALL_GAP) return;
          const by = cornerSide === right ? 5 - g : g - 5;
          const ops = moveAlong(design, cornerSide.it, by);
          out.push({ level: 'tip', kind: 'corner', text: `Corner on the ${where}: leave about ${fmt(5)} between the ${lc(cornerSide.s)} and the corner cabinet (now ${fmt(Math.max(0, g))}) so doors and drawers don't hit each other.`, items: [cornerSide.it.uid], fix: ops && { label: `Set it to ${fmt(5)}`, ops, auto: true } });
          return;
        }
        if (g > TOLERANCE && g < SMALL_GAP) {
          const p = right && !right.stop ? right : left && !left.stop ? left : null;
          if (!p) return;
          // Up to 10 cm against a plain wall is a normal filler strip (and gives a fridge door room to swing).
          if ((!left || !right) && !(cornerLeft || cornerRight) && g <= 10) return;
          // Next to a fridge, a few centimetres is on purpose: it lets the door swing open fully.
          if ((left?.s.role === 'fridge' || right?.s.role === 'fridge') && g <= 10) return;
          const ops = moveAlong(design, p.it, p === right ? -g : g);
          const what = !left || !right ? 'the wall' : (p === right ? lc(left.s) : lc(right.s));
          out.push({ level: 'tip', kind: 'gap', text: `${fmt(g)} gap on the ${where} between the ${lc(p.s)} and ${what}. Close it, or plan a filler strip.`, items: [p.it.uid], fix: ops && { label: 'Close the gap', ops, auto: true } });
          return;
        }
        if (left && right && !left.stop && !right.stop && g >= 30) {
          const fill = fillOps(design, wall, layer, gapStart, gapEnd);
          if (fill) out.push({ level: 'tip', kind: 'fill', text: `${fmt(g)} of open wall between the ${lc(left.s)} and the ${lc(right.s)}. It fits ${fill.names.join(' + ')}${fill.plan.left > 0.5 ? ` plus ${fmt(fill.plan.left)} of filler` : ''}.`, items: [left.it.uid, right.it.uid], fix: { label: 'Fill it', ops: fill.ops } });
        }
      };
      for (const p of fences) {
        check(prevEnd, p.a[0], prevItem, p, prevItem ? false : prevCorner, false);
        if (p.a[1] > prevEnd) { prevEnd = p.a[1]; prevItem = p; }
      }
      check(prevEnd, lim.end, prevItem, null, false, lim.endCorner);
    }

    // 3. Wall cabinets and mirrors lined up with what's below: matching edges, or centred if the widths differ.
    const base = wallRun(design, wall, 'base').filter(p => p.s.h <= 150);
    for (const up of wallRun(design, wall, 'upper').filter(p => (p.s.lift || 0) >= 100)) {
      const below = base.filter(b => b.a[0] < up.a[1] + ALIGN_MAX && up.a[0] < b.a[1] + ALIGN_MAX);
      if (!below.length) continue;
      const offsets = [];
      for (const b of below) {
        const sameWidth = Math.abs((b.a[1] - b.a[0]) - (up.a[1] - up.a[0])) < 0.5;
        if (kitchen) for (const be of b.a) for (const ue of up.a) offsets.push({ d: be - ue, b, how: 'edge' });
        if (!kitchen || !sameWidth) offsets.push({ d: (b.a[0] + b.a[1]) / 2 - (up.a[0] + up.a[1]) / 2, b, how: 'centre' });
      }
      if (offsets.some(o => Math.abs(o.d) <= 0.5)) continue; // already lined up with something
      const best = offsets.filter(o => Math.abs(o.d) <= ALIGN_MAX).sort((p, q) => Math.abs(p.d) - Math.abs(q.d))[0];
      if (!best) continue;
      const ops = moveAlong(design, up.it, best.d);
      const text = best.how === 'centre'
        ? `The ${lc(up.s)} is ${fmt(Math.abs(best.d))} off centre over the ${lc(best.b.s)}. Centre it for a cleaner look.`
        : `The ${lc(up.s)} is ${fmt(Math.abs(best.d))} off the ${lc(best.b.s)} below. Line them up for a cleaner look.`;
      out.push({ level: 'tip', kind: 'align', text, items: [up.it.uid, best.b.it.uid], fix: ops && { label: best.how === 'centre' ? 'Centre it' : 'Line them up', ops, auto: true } });
    }
  }

  // 4. Floating: things that sit on a worktop need a cabinet under them.
  for (const it of design.items) {
    const s = spec(design, it);
    if (!s?.onTop) continue;
    const f = footprint(design, it);
    const under = design.items.find(o => {
      const so = spec(design, o);
      if (!so || o.uid === it.uid || (so.lift || 0) > 0) return false;
      if (Math.abs(so.h - (s.lift || 0)) > 6) return false;
      const g = footprint(design, o);
      return it.x > g.x1 && it.x < g.x2 && it.y > g.y1 && it.y < g.y2 && f.x1 >= g.x1 - 15 && f.x2 <= g.x2 + 15;
    });
    if (!under) {
      const counters = design.items.filter(o => { const so = spec(design, o); return so && !so.lift && so.wall && Math.abs(so.h - (s.lift || 0)) <= 6 && !so.role; });
      const near = counters.sort((a, b) => Math.hypot(a.x - it.x, a.y - it.y) - Math.hypot(b.x - it.x, b.y - it.y))[0];
      out.push({ level: 'problem', kind: 'floating', text: `The ${lc(s)} is floating: there's no worktop under it.`, items: [it.uid], fix: near && { label: `Put it on the ${lc(spec(design, near))}`, ops: [{ op: 'move', uid: it.uid, x: near.x, y: near.y, rot: near.rot }], auto: true } });
    }
  }

  // 4b. A desk chair belongs to its desk: if it's right next to a desk but turned away from it, nobody can work.
  for (const it of design.items) {
    const s = spec(design, it);
    if (!s || s.shape !== 'chair' || s.wall) continue;
    const f = footprint(design, it);
    const desks = design.items.map(o => ({ o, so: spec(design, o) })).filter(({ so }) => so?.shape === 'desk')
      .map(({ o, so }) => { const g = footprint(design, o); return { o, so, gap: Math.max(g.x1 - f.x2, f.x1 - g.x2, g.y1 - f.y2, f.y1 - g.y2, 0) }; })
      .filter(x => x.gap <= 40).sort((a, b) => a.gap - b.gap);
    if (!desks.length) continue;
    const { o: desk, so } = desks[0];
    const dx = desk.x - it.x, dy = desk.y - it.y, len = Math.hypot(dx, dy) || 1;
    const [fx, fy] = FRONT_DIR[it.rot] || [0, 1];
    if ((fx * dx + fy * dy) / len > -.3) continue;
    const rot = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 90 : 270) : (dy > 0 ? 0 : 180);
    out.push({
      level: 'problem', kind: 'facing',
      text: `The ${lc(s)} is turned away from the ${lc(so)}: you'd sit with your back to it. Turn it to face the ${lc(so)}.`,
      items: [it.uid, desk.uid], fix: { label: `Turn the ${lc(s)} to face the ${lc(so)}`, ops: [{ op: 'move', uid: it.uid, x: it.x, y: it.y, rot }], auto: true },
    });
  }

  // 5. Real-life use: every door and drawer must open, and there must be room to stand in front.
  //    This is what overlap checks miss: a cabinet that doesn't touch the fridge can still sit right in front of its door.
  const zones = [];
  for (const it of design.items) {
    const s = spec(design, it);
    const o = s && opening(s, it);
    if (!o) continue;
    const zone = frontZone(design, it, o.depth);
    if (s.blind && s.wall) {
      // A blind corner cabinet's hidden end sits behind the other run on purpose: only its open part needs clear floor.
      const [a1, a2] = span(design, it), L = wallLength(design, it.rot), along = it.rot === 0 || it.rot === 180;
      const atStart = a1 <= L - a2;
      if (along) { if (atStart) zone.x1 = Math.min(zone.x2, a1 + s.blind); else zone.x2 = Math.max(zone.x1, a2 - s.blind); }
      else if (atStart) zone.y1 = Math.min(zone.y2, a1 + s.blind); else zone.y2 = Math.max(zone.y1, a2 - s.blind);
    }
    zones.push({ it, s, o, zone });
    const { w: W, d: D } = design.room;
    if (zone.x1 < -0.5 || zone.y1 < -0.5 || zone.x2 > W + 0.5 || zone.y2 > D + 0.5) {
      const turn = o.seat || o.desk || !s.wall ? turnOps(design, it) : null;
      out.push({
        level: 'problem', kind: o.seat ? 'facing' : 'access',
        text: o.seat
          ? `The ${lc(s)} faces the wall, so nobody can sit in it. Turn it to face the room.`
          : o.desk ? `The ${lc(s)} faces the wall, so there's no room for a chair. Turn it around.`
            : `The ${lc(s)} faces a wall with no room to open its ${o.what}.`,
        items: [it.uid], fix: turn && { label: `Turn the ${lc(s)} around`, ops: turn },
      });
      continue;
    }
    // A comfy seat with its face close to a wall and its back to the room is the wrong way round, even if a person
    // could squeeze their legs in. (Desk chairs and stools are fine: they face their desk or worktop.)
    if (o.seat && !s.wall && ['armchair', 'sofa'].includes(s.shape)) {
      const f = footprint(design, it), [fx, fy] = FRONT_DIR[it.rot] || [0, 1];
      const ahead = fy === 1 ? D - f.y2 : fy === -1 ? f.y1 : fx === 1 ? W - f.x2 : f.x1;
      const behind = fy === 1 ? f.y1 : fy === -1 ? D - f.y2 : fx === 1 ? f.x1 : W - f.x2;
      if (ahead < 90 && behind > ahead + 30) {
        const turn = turnOps(design, it);
        out.push({ level: 'tip', kind: 'facing', text: `The ${lc(s)} has its back to the room and faces the wall close up. Turn it to face the room.`, items: [it.uid], fix: turn && { label: `Turn the ${lc(s)} around`, ops: turn } });
      }
    }
    for (const b of design.items) {
      if (b.uid === it.uid) continue;
      const sb = spec(design, b);
      if (!sb || sb.shape === 'rug' || sb.structure || sb.onTop || (sb.lift || 0) >= 90) continue;
      // A seat facing its desk, island or worktop is exactly right; so is a chair at a desk.
      if (o.seat && (['desk', 'island'].includes(sb.shape) || (s.shape === 'stool' && sb.wall && Math.abs(sb.h - 90) < 8))) continue;
      if (o.desk && ['chair'].includes(sb.shape)) continue;
      if (!rectsTouch(zone, footprint(design, b))) continue;
      const movable = ['stool', 'chair'].includes(sb.shape);
      const fix = movable ? null : clearZoneOps(design, b, zone);
      out.push({
        level: movable || o.soft ? 'tip' : 'problem', kind: 'access',
        text: movable
          ? `The ${lc(sb)} is in front of the ${lc(s)}. Fine to move it each time, but it's in the way.`
          : o.soft
            ? `The ${lc(sb)} is in front of the ${lc(s)}, so it's hard to reach (leave about ${fmt(o.depth)} clear).`
            : o.seat ? `Nobody can sit in the ${lc(s)}: the ${lc(sb)} is right in front of it (leave about ${fmt(o.depth)} for your legs).`
              : o.desk ? `There's no room for a chair at the ${lc(s)}: the ${lc(sb)} is in front of it (leave about ${fmt(o.depth)}).`
                : `The ${lc(s)} can't be used: the ${lc(sb)} is in front of it, so its ${o.what} can't open (it needs about ${fmt(o.depth)} clear in front).`,
        items: [it.uid, b.uid], fix: fix && { label: `Move the ${lc(sb)} out of the way`, ops: fix },
      });
    }
  }

  // 6. Doors that hit each other: appliance doors, and the room door swinging into them.
  const swingers = zones.filter(z => z.o.appliance);
  for (let i = 0; i < swingers.length; i++) for (let j = i + 1; j < swingers.length; j++) {
    const a = swingers[i], b = swingers[j];
    if (a.it.rot !== b.it.rot && rectsTouch(a.zone, b.zone)) {
      out.push({ level: 'problem', kind: 'doors', text: `The ${lc(a.s)} and ${lc(b.s)} doors hit each other when both are open.`, items: [a.it.uid, b.it.uid] });
    }
  }
  for (const door of design.items.filter(i => i.ref === 'door')) {
    const swing = frontZone(design, door, 90);
    for (const z of swingers) if (rectsTouch(swing, z.zone)) out.push({ level: 'problem', kind: 'doors', text: `The room door swings into the ${lc(z.s)} door. Move one of them.`, items: [door.uid, z.it.uid] });
  }

  // Heaters: 3 ft (about 90 cm) clear of anything that can burn (NFPA), including beds, cribs, sofas and rugs.
  for (const ht of design.items.filter(i => spec(design, i)?.role === 'heater')) {
    for (const c of heaterClearance(design, ht)) {
      out.push({ level: 'problem', kind: 'heater', text: `The ${lc(c.s)} is too close to the ${lc(c.heater)}: keep anything that can burn at least ${fmt(90)} away (fire risk).`, items: [ht.uid, c.it.uid] });
    }
  }

  // Aquariums: away from cooker heat and grease, out of direct sun (algae, overheating).
  for (const aq of design.items.filter(i => spec(design, i)?.role === 'aquarium')) {
    const s = spec(design, aq), f = footprint(design, aq);
    for (const st of design.items.filter(i => spec(design, i)?.role === 'stove')) {
      if (edgeGap(f, footprint(design, st)) < 120) out.push({ level: 'tip', kind: 'aquarium', text: `Move the ${lc(s)} away from the ${lc(spec(design, st))} (at least ${fmt(120)}): heat and cooking grease harm the fish.`, items: [aq.uid, st.uid] });
    }
    for (const w of design.items.filter(i => i.ref === 'window')) {
      const g = footprint(design, w);
      const facing = s.wall && w.rot === (aq.rot + 180) % 360 && (() => { const [p1, p2] = span(design, aq), [q1, q2] = span(design, w); return p1 < q2 && q1 < p2; })();
      if (edgeGap(f, g) < 60 || facing) out.push({ level: 'tip', kind: 'aquarium', text: `Keep the ${lc(s)} out of direct sun${facing ? ' (it faces a window)' : ' (it is right by a window)'}: sunlight causes algae and overheats the water.`, items: [aq.uid, w.uid] });
    }
  }

  // 7. Kitchen planning guidance (NKBA: the US National Kitchen & Bath Association guidelines).
  if (kitchen) {
    const runAt = wall => wallRun(design, wall, 'base');
    // Worktop runs over cabinets, drawers, the sink unit and the dishwasher (not over cookers or fridges).
    const isCounter = p => p && p.s.h <= 96 && !p.s.lift && p.s.role !== 'stove' && p.s.role !== 'fridge' && (['cabinet', 'drawers', 'sink', 'wine'].includes(p.s.shape) || (p.s.shape === 'appliance' && p.s.h <= 90));
    /** Worktop width running sideways from an item, over touching counter units. */
    const counterBeside = (it, side) => {
      const run = runAt(it.rot);
      let [a1, a2] = span(design, it), total = 0;
      for (let k = 0; k < 20; k++) {
        const next = run.find(p => p.it.uid !== it.uid && (side < 0 ? Math.abs(p.a[1] - a1) <= 2 : Math.abs(p.a[0] - a2) <= 2));
        if (!isCounter(next)) break;
        total += next.a[1] - next.a[0];
        [a1, a2] = next.a;
      }
      return total;
    };
    const islandNear = (it, reach) => design.items.some(o => spec(design, o)?.shape === 'island' && rectsTouch(frontZone(design, it, reach), footprint(design, o)));

    for (const st of design.items.filter(i => spec(design, i)?.role === 'stove')) {
      const s = spec(design, st), [a1, a2] = span(design, st);
      for (const w of design.items.filter(w => w.ref === 'window' && w.rot === st.rot)) {
        const [w1, w2] = span(design, w);
        if (a1 < w2 && w1 < a2) out.push({ level: 'problem', kind: 'safety', text: `The ${lc(s)} is under a window. Curtains and blinds near a flame are a fire risk, and there's nowhere for a hood.`, items: [st.uid, w.uid] });
      }
      if (s.wall) {
        // Extractor: every hob needs one, as wide as the cooker, 55-80 cm above it (gas 65 cm+); fumes escape if higher.
        const above = design.items.filter(o => o.uid !== st.uid && o.rot === st.rot && spec(design, o)?.wall && (spec(design, o).lift || 0) >= 100);
        const overlapsSt = o => { const [o1, o2] = span(design, o); return o1 < a2 - 1 && a1 + 1 < o2; };
        const hoods = above.filter(o => spec(design, o).role === 'hood' && overlapsSt(o));
        const top = s.h;
        if (!hoods.length) out.push({ level: 'tip', kind: 'hood', text: `Add an extractor hood above the ${lc(s)}. It takes away heat, steam, smoke and grease.`, items: [st.uid] });
        for (const hd of hoods) {
          const sh = spec(design, hd), [h1, h2] = span(design, hd), gap = (sh.lift || 0) - top;
          if (h1 > a1 + 1 || h2 < a2 - 1) out.push({ level: 'tip', kind: 'hood', text: `The ${lc(sh)} is narrower than the ${lc(s)}. Make it at least as wide (ideally ${fmt(7.5)} wider each side) to catch the steam.`, items: [hd.uid, st.uid] });
          if (gap < 55) out.push({ level: 'problem', kind: 'hood', text: `The ${lc(sh)} is only ${fmt(gap)} above the ${lc(s)}. It must be at least ${fmt(55)} (${fmt(65)} for gas) or it's a fire risk.`, items: [hd.uid, st.uid] });
          else if (gap > 80) out.push({ level: 'tip', kind: 'hood', text: `The ${lc(sh)} is ${fmt(gap)} above the ${lc(s)}. Above ${fmt(80)} the steam and grease escape; lower it.`, items: [hd.uid, st.uid] });
        }
        for (const cab of above.filter(o => spec(design, o).role !== 'hood' && overlapsSt(o))) {
          const sc = spec(design, cab), gap = (sc.lift || 0) - top;
          if (gap < 61) out.push({ level: 'problem', kind: 'safety', text: `The ${lc(sc)} is ${fmt(gap)} above the ${lc(s)}: too close to the heat (fire risk). Put an extractor there instead.`, items: [cab.uid, st.uid] });
          else if (gap < 76) out.push({ level: 'tip', kind: 'safety', text: `Keep cabinets at least ${fmt(76)} above the hob unless protected; the ${lc(sc)} is ${fmt(gap)} above it.`, items: [cab.uid, st.uid] });
        }
        const L = counterBeside(st, -1), R = counterBeside(st, 1);
        const lo = Math.min(L, R), hi = Math.max(L, R);
        if (!(lo >= 29.5 && hi >= 37.5)) out.push({ level: 'tip', kind: 'landing', text: `Give the ${lc(s)} worktop on both sides: about ${fmt(30)} on one side and ${fmt(38)} on the other, to put hot pans down (now ${fmt(L)} and ${fmt(R)}).`, items: [st.uid] });
        const run = runAt(st.rot);
        for (const p of run) {
          if (p.s.role === 'fridge' && (Math.abs(p.a[1] - a1) <= 2 || Math.abs(p.a[0] - a2) <= 2)) out.push({ level: 'tip', kind: 'heat', text: `The ${lc(s)} is right next to the ${lc(p.s)}. Put a cabinet between them so the heat doesn't make the fridge work harder.`, items: [st.uid, p.it.uid] });
        }
      }
    }
    for (const fr of design.items.filter(i => spec(design, i)?.role === 'fridge' && spec(design, i).wall)) {
      const s = spec(design, fr);
      if (Math.max(counterBeside(fr, -1), counterBeside(fr, 1)) < 37.5 && !islandNear(fr, 122)) out.push({ level: 'tip', kind: 'landing', text: `Leave at least ${fmt(38)} of worktop beside the ${lc(s)} (on the handle side), or an island within ${fmt(122)}, to put shopping down.`, items: [fr.uid] });
      // Doors open past 90° only if nothing tall is right beside the hinge.
      const [a1, a2] = span(design, fr), L = wallLength(design, fr.rot);
      const tallNext = p => p.s.h > 150 || p.s.role === 'fridge';
      const run = runAt(fr.rot).filter(p => p.it.uid !== fr.uid);
      const leftBlocked = a1 < 2 || run.some(p => tallNext(p) && Math.abs(p.a[1] - a1) < 2);
      const rightBlocked = L - a2 < 2 || run.some(p => tallNext(p) && Math.abs(p.a[0] - a2) < 2);
      if (leftBlocked && rightBlocked) out.push({ level: 'tip', kind: 'hinge', text: `The ${lc(s)} is boxed in on both sides. Its door can't open past 90°, so shelves and drawers won't slide out. Leave about ${fmt(5)} on the hinge side.`, items: [fr.uid] });
      else if (leftBlocked || rightBlocked) out.push({ level: 'tip', kind: 'hinge', text: `The ${lc(s)} is against a ${a1 < 2 || L - a2 < 2 ? 'wall' : 'tall unit'} on one side. Hinge its door on the other side, or leave about ${fmt(5)}, so it opens fully.`, items: [fr.uid] });
    }
    const sinks = design.items.filter(i => spec(design, i)?.role === 'sink' && spec(design, i).wall);
    for (const sk of sinks) {
      const L = counterBeside(sk, -1), R = counterBeside(sk, 1);
      if (!(Math.min(L, R) >= 45 && Math.max(L, R) >= 60)) out.push({ level: 'tip', kind: 'landing', text: `Leave worktop beside the sink: about ${fmt(61)} on one side and ${fmt(46)} on the other (now ${fmt(L)} and ${fmt(R)}).`, items: [sk.uid] });
    }
    for (const dw of design.items.filter(i => i.ref === 'dishwasher')) {
      const [a1, a2] = span(design, dw), lim = limits(design, dw.rot, 'base');
      if ((lim.startCorner && a1 - lim.start < 53) || (lim.endCorner && lim.end - a2 < 53)) {
        out.push({ level: 'tip', kind: 'corner', text: `Keep the dishwasher about ${fmt(53)} from the cabinets around the corner, so you can stand beside it with the door open.`, items: [dw.uid] });
      }
      if (sinks.length) {
        const gap = Math.min(...sinks.map(sk => edgeGap(footprint(design, sk), footprint(design, dw))));
        if (gap > 91) out.push({ level: 'tip', kind: 'plumbing', text: `Put the dishwasher within ${fmt(91)} of the sink (it's ${fmt(gap)} away). It keeps pipes short and drips off the floor.`, items: [dw.uid, sinks[0].uid] });
      }
    }
    // Work aisles: from a counter or appliance front to whatever is opposite.
    const reported = new Set();
    for (const z of zones.filter(z => z.s.wall && !(z.s.lift > 0))) {
      const reach = frontZone(design, z.it, 107);
      for (const o of design.items) {
        const so = spec(design, o);
        if (!so || o.uid === z.it.uid || so.structure || so.shape === 'rug' || so.onTop || (so.lift || 0) >= 90 || ['stool', 'chair'].includes(so.shape)) continue;
        if (so.wall && o.rot !== (z.it.rot + 180) % 360) continue; // around a corner is not an aisle
        const f = footprint(design, o);
        if (!rectsTouch(reach, f) || rectsTouch(z.zone, f)) continue; // in the door zone is already a problem
        const gap = edgeGap(footprint(design, z.it), f);
        const key = [z.it.rot, o.uid].join('|');
        if (gap < 107 && !reported.has(key)) {
          reported.add(key);
          out.push({ level: 'tip', kind: 'aisle', text: `The aisle between the ${lc(z.s)} and the ${lc(so)} is ${fmt(gap)}. Aim for ${fmt(107)} (${fmt(122)} if two people cook).`, items: [z.it.uid, o.uid] });
        }
      }
    }
  }

  return out;
}

/**
 * How an item is used from the front: what opens, and how much clear floor it needs.
 * Sizes are typical real-life door and drawer swings.
 */
const FRONT_DIR = { 0: [0, 1], 90: [1, 0], 180: [0, -1], 270: [-1, 0] };
function opening(s, it) {
  if (s.structure || s.onTop || (s.lift || 0) >= 90 || s.shape === 'rug') return null;
  const appliance = true;
  if (s.role === 'fridge' || (s.shape === 'appliance' && s.h >= 150)) return { what: 'door', depth: Math.min(90, Math.max(60, s.w)), appliance };
  if (it.ref === 'dishwasher' || (s.shape === 'appliance' && s.h < 100)) return { what: 'door', depth: Math.max(50, s.d), appliance };
  if (s.shape === 'range' || s.shape === 'oven') return { what: 'oven door', depth: 55, appliance };
  if (['cabinet', 'drawers', 'sink', 'vanity'].includes(s.shape)) {
    if (s.h > 150) return { what: 'doors', depth: Math.min(60, Math.max(40, s.w / (s.w > 70 ? 2 : 1))) };
    return { what: s.shape === 'drawers' ? 'drawers' : 'doors and drawers', depth: 45 };
  }
  if (s.shape === 'wine') return { what: 'door', depth: 55, appliance };
  if (s.shape === 'aquarium' || s.shape === 'aquarium-low') return { what: 'front', depth: 60, soft: true };
  if (s.shape === 'shower') return { what: 'door', depth: 60 };
  if (s.shape === 'bookcase') return { what: 'shelves', depth: 45, soft: true };
  if (s.shape === 'bathtub') return { what: 'side', depth: 50, soft: true };
  // Seats: you need somewhere to put your legs, and the seat has to face the room (or the desk / island it belongs to).
  if (['armchair', 'sofa'].includes(s.shape)) return { what: 'seat', depth: 60, seat: true };
  if (['chair', 'stool'].includes(s.shape)) return { what: 'seat', depth: 45, seat: true };
  if (s.shape === 'toilet') return { what: 'seat', depth: 53, seat: true };
  if (s.shape === 'desk') return { what: 'chair space', depth: 75, desk: true };
  if (s.shape === 'crib') return { what: 'side (to lift the baby in and out)', depth: 50, soft: true };
  return null;
}
function rectsTouch(a, b) {
  return a.x1 < b.x2 - 0.5 && b.x1 < a.x2 - 0.5 && a.y1 < b.y2 - 0.5 && b.y1 < a.y2 - 0.5;
}
function edgeGap(a, b) {
  return Math.hypot(Math.max(0, b.x1 - a.x2, a.x1 - b.x2), Math.max(0, b.y1 - a.y2, a.y1 - b.y2));
}
/** Turn a free-standing item to face the room: try half a turn, then a quarter each way, at the same spot. */
function turnOps(design, it) {
  const s = spec(design, it);
  if (!s || s.wall) return null;
  const fits = rot => {
    const f = footprint(design, { ...it, rot }), { w: W, d: D } = design.room;
    if (f.x1 < -0.5 || f.y1 < -0.5 || f.x2 > W + 0.5 || f.y2 > D + 0.5) return false;
    const o = opening(s, it), z = o && frontZone(design, { ...it, rot }, o.depth);
    return !z || (z.x1 >= -0.5 && z.y1 >= -0.5 && z.x2 <= W + 0.5 && z.y2 <= D + 0.5);
  };
  const { w: W, d: D } = design.room, cx = W / 2 - it.x, cy = D / 2 - it.y;
  const rots = [180, 90, 270].map(a => (it.rot + a) % 360)
    .sort((a, b) => (FRONT_DIR[b][0] * cx + FRONT_DIR[b][1] * cy) - (FRONT_DIR[a][0] * cx + FRONT_DIR[a][1] * cy));
  for (const rot of rots) if (fits(rot)) return [{ op: 'move', uid: it.uid, x: it.x, y: it.y, rot }];
  return null;
}
/** Ops that slide a wall item along its wall until it is out of a zone (whichever way is shorter), or null. */
function clearZoneOps(design, b, zone) {
  const sb = spec(design, b);
  if (!sb?.wall) return null;
  const [b1, b2] = span(design, b);
  const along = b.rot === 0 || b.rot === 180;
  const z1 = along ? zone.x1 : zone.y1, z2 = along ? zone.x2 : zone.y2;
  const tries = [z2 - b1, z1 - b2].sort((p, q) => Math.abs(p) - Math.abs(q));
  for (const by of tries) { const ops = moveAlong(design, b, by); if (ops) return ops; }
  return null;
}

/** Ops to slide a wall item along its wall, or null if that would hit something. */
function moveAlong(design, it, by) {
  const along = it.rot === 0 || it.rot === 180 ? 'x' : 'y';
  const probe = { ...it };
  const temp = { ...design, items: design.items.map(i => (i.uid === it.uid ? probe : i)) };
  place(temp, probe, it.x + (along === 'x' ? by : 0), it.y + (along === 'y' ? by : 0), true);
  if (Math.abs((along === 'x' ? probe.x - it.x : probe.y - it.y) - by) > 0.6) return null; // hit the room edge
  if (clashes(temp, probe)) return null;
  return [{ op: 'move', uid: it.uid, x: probe.x, y: probe.y, rot: it.rot }];
}
