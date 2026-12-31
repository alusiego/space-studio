// Smart fitting and the deeper design checker.
// Everything here is plain room maths (no browser code) so it runs in tests too.
//
// Words used below:
//   wall    which wall an item is on: 0 = back, 90 = left, 180 = front, 270 = right (same as its rot)
//   along   position measured along that wall (x for back/front walls, y for left/right walls)
//   span    [start, end] of an item along its wall
//   layer   'base' = things standing on the floor below worktop height; 'upper' = wall cabinets, shelves.
//           Tall units (pantry, fridge) are in both layers.
import { spec, footprint, place, addItem } from './design.js';
import { itemsFor } from './catalog.js';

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
  return { start, end: L - end, startCorner: start > 0, endCorner: end > 0, length: L };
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
    .filter(s => s.wall && !s.brand && !s.structure && !s.role && (s.shape === 'cabinet' || s.shape === 'drawers'))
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
      if ([0, 90, 180, 270].includes(op.rot) && spec(design, it)?.wall) it.rot = op.rot;
      place(design, it, op.x, op.y, op.keepWall === true || [0, 90, 180, 270].includes(op.rot)); changed = true;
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
  let count = 0;
  for (let round = 0; round < 30; round++) {
    const next = fitChecks(design, fmt).find(c => c.fix?.auto);
    if (!next) break;
    const before = JSON.stringify(design.items);
    applyFix(design, next.fix);
    if (JSON.stringify(design.items) === before) break;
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
        const cornerSide = cornerLeft && cabinetish(right) ? right : cornerRight && cabinetish(left) ? left : null;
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

  // 5. Kitchen safety and comfort.
  if (kitchen) {
    for (const st of design.items.filter(i => spec(design, i)?.role === 'stove')) {
      const s = spec(design, st), [a1, a2] = span(design, st);
      const windows = design.items.filter(w => w.ref === 'window' && w.rot === st.rot);
      for (const w of windows) {
        const [w1, w2] = span(design, w);
        if (a1 < w2 && w1 < a2) out.push({ level: 'problem', kind: 'safety', text: `The ${lc(s)} is under a window. Curtains and blinds near a flame are a fire risk, and there's nowhere for a hood.`, items: [st.uid, w.uid] });
      }
      const run = wallRun(design, st.rot, 'base');
      const touching = side => run.find(p => p.it.uid !== st.uid && Math.abs(side === 'L' ? p.a[1] - a1 : p.a[0] - a2) <= 2);
      const counter = p => p && p.s.h <= 95 && !['appliance'].includes(p.s.shape) && p.s.role !== 'stove';
      const L = touching('L'), R = touching('R');
      if (run.length > 1 && !counter(L) && !counter(R)) out.push({ level: 'tip', kind: 'landing', text: `Give the ${lc(s)} some worktop on at least one side (about ${fmt(30)}) to put hot pans down.`, items: [st.uid] });
      for (const p of [L, R]) {
        if (p && p.s.role === 'fridge') out.push({ level: 'tip', kind: 'heat', text: `The ${lc(s)} is right next to the ${lc(p.s)}. Put a cabinet between them so the heat doesn't make the fridge work harder.`, items: [st.uid, p.it.uid] });
      }
    }
    const sink = design.items.find(i => spec(design, i)?.role === 'sink');
    for (const dw of design.items.filter(i => i.ref === 'dishwasher')) {
      if (!sink) continue;
      const a = footprint(design, sink), b = footprint(design, dw);
      const gap = Math.hypot(Math.max(0, b.x1 - a.x2, a.x1 - b.x2), Math.max(0, b.y1 - a.y2, a.y1 - b.y2));
      if (gap > 60) out.push({ level: 'tip', kind: 'plumbing', text: `Put the dishwasher next to the sink unit (it's ${fmt(gap)} away). It keeps pipes short and drips off the floor.`, items: [dw.uid, sink.uid] });
    }
  }

  return out;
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
