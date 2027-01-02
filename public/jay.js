// JAY: turns a plain description into a finished, editable room design.
// This version runs on rules (no AI cost, instant, works offline). A language model can be added
// behind the same function later: it only has to return the same "brief" object that read() returns.
import { autoFix, bestFill } from './fit.js';
import { ROOMS, findItem } from './catalog.js';
import { newDesign, addItem, place, checks, estimate, footprint } from './design.js';

const WORDS = {
  kitchen: /\b(kitchen|cook|cooking|chef|island|pantry|fridge|oven|stove)\b/,
  bathroom: /\b(bath|bathroom|toilet|shower|ensuite|en-suite|washroom|restroom|vanity|wc)\b/,
  nursery: /\b(nursery|baby|babies|crib|cot|infant|newborn|toddler)\b/,
  office: /\b(office|desk|study|work from home|wfh|workspace|home office)\b/,
};

const STYLES = [
  { re: /\b(pink|blush)\b/, wall: '#f6e3e1', cabinet: '#e9c9c4', name: 'soft pink', finishes: { worktop: 'white-quartz', handles: 'brushed-brass', backsplash: 'zellige-white' } },
  { re: /\b(navy|blue)\b/, cabinet: '#34506b', name: 'blue', finishes: { worktop: 'white-quartz', handles: 'brushed-brass', backsplash: 'zellige-white' } },
  { re: /\b(green|sage|olive)\b/, cabinet: '#6f8f7a', name: 'sage green', finishes: { worktop: 'butcher-block', handles: 'brushed-brass', backsplash: 'zellige-green' } },
  { re: /\b(dark|moody|black|charcoal)\b/, wall: '#3a3f44', cabinet: '#2f3439', name: 'dark and moody', cabinetFinish: 'matte-paint', finishes: { worktop: 'black-granite', handles: 'matte-black', appliances: 'black-stainless', backsplash: 'subway-black' } },
  { re: /\b(grey|gray|industrial|concrete)\b/, wall: '#e7e7e4', cabinet: '#8a9096', floor: 'polished-concrete', name: 'grey industrial', finishes: { worktop: 'concrete', handles: 'matte-black', appliances: 'stainless-brushed', backsplash: 'subway-white' } },
  { re: /\b(luxury|luxurious|walnut|elegant)\b/, wall: '#ece6dd', cabinet: '#5b3f2c', floor: 'herringbone-oak', name: 'walnut luxury', cabinetFinish: 'walnut', finishes: { worktop: 'calacatta', handles: 'brass', appliances: 'stainless-brushed', backsplash: 'calacatta' } },
  { re: /\b(scandi|scandinavian|nordic|minimal|minimalist)\b/, wall: '#f4f1ea', cabinet: '#f7f5f0', floor: 'ash-planks', name: 'Scandinavian', cabinetFinish: 'matte-paint', finishes: { worktop: 'oak-oiled', handles: 'brushed-nickel', backsplash: 'subway-white' } },
  { re: /\b(warm|wood|wooden|rustic|cosy|cozy|farmhouse)\b/, wall: '#efe4d4', cabinet: '#a87c52', floor: 'oak', name: 'warm wood', cabinetFinish: 'white-oak', finishes: { worktop: 'white-quartz', handles: 'brushed-brass', backsplash: 'zellige-white' } },
  { re: /\b(bright|white|light|airy|clean)\b/, wall: '#f8f6f1', cabinet: '#ffffff', name: 'bright and airy', cabinetFinish: 'gloss-lacquer', finishes: { worktop: 'carrara', handles: 'chrome', backsplash: 'zellige-white' } },
];

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/** Read a description into a brief: room type, size, style and wishes. */
export function read(text) {
  const t = ` ${String(text || '').toLowerCase().replace(/[×✕]/g, 'x')} `;
  const scores = Object.entries(WORDS).map(([k, re]) => [k, (t.match(new RegExp(re.source, 'g')) || []).length]);
  scores.sort((a, b) => b[1] - a[1]);
  const roomType = scores[0][1] ? scores[0][0] : 'kitchen';

  // Size: "4 by 3 metres", "4x3m", "400 x 300 cm", "12 by 10 feet", "13' x 10'".
  let size = null;
  const m = t.match(/(\d+(?:\.\d+)?)\s*(m|cm|ft|feet|foot|'|metres?|meters?)?\s*(?:x|by)\s*(\d+(?:\.\d+)?)\s*(m|cm|ft|feet|foot|'|metres?|meters?)?/);
  if (m) {
    const unit = (m[4] || m[2] || '').replace(/s$/, '');
    let a = parseFloat(m[1]), b = parseFloat(m[3]);
    const toCm = unit === 'cm' ? 1 : /^(ft|feet|foot|')$/.test(unit) ? 30.48 : unit.startsWith('m') ? 100 : (Math.max(a, b) > 30 ? 1 : 100);
    a = Math.round(a * toCm / 10) * 10; b = Math.round(b * toCm / 10) * 10;
    if (a >= 150 && b >= 150 && a <= 2000 && b <= 2000) size = { w: Math.max(a, b), d: Math.min(a, b) };
  } else if (/\b(small|tiny|compact|little)\b/.test(t)) size = 'small';
  else if (/\b(large|big room|spacious|huge|open plan|open-plan)\b/.test(t)) size = 'large';

  const style = STYLES.find(s => s.re.test(t)) || null;
  const count = (re, fallback) => {
    const n = t.match(new RegExp(`\\b(\\d|${Object.keys(NUMBER_WORDS).join('|')})\\s+${re}`));
    return n ? (NUMBER_WORDS[n[1]] || Number(n[1])) : fallback;
  };
  const budgetMatch = t.match(/(?:\$|usd\s?|budget (?:of |is |around )?\$?)\s?(\d[\d,]*)(k)?/);
  const budget = budgetMatch ? Number(budgetMatch[1].replace(/,/g, '')) * (budgetMatch[2] ? 1000 : 1) : null;

  const wants = {
    island: /\bisland\b/.test(t) && !/\bno island\b/.test(t),
    stools: count('(?:bar )?stools?', /\bstools?\b/.test(t) ? 2 : 0),
    pantry: /\b(pantry|tall cabinet|lots of storage|more storage)\b/.test(t),
    dishwasher: !/\bno dishwasher\b/.test(t),
    shower: /\bshower\b/.test(t),
    bathtub: /\b(bath ?tub|tub|soak)\b/.test(t) || (!/\bshower\b/.test(t) && !/\bno (bath|tub)\b/.test(t)),
    doubleVanity: /\b(double|two|his and hers|twin) (vanity|sinks?|basins?)\b/.test(t),
    glider: !/\bno (chair|glider)\b/.test(t),
    wardrobe: !/\bno wardrobe\b/.test(t),
    rug: !/\bno rug\b/.test(t),
    standing: /\b(standing|stand-up|sit-stand|height adjustable)\b/.test(t),
    sofa: /\b(sofa|couch|guests?|reading corner)\b/.test(t),
    plants: !/\bno plants?\b/.test(t),
    books: /\b(books?|bookcase|bookshelf|shelves|library)\b/.test(t) || !/\bno (books|shelves)\b/.test(t),
    window: !/\bno windows?\b/.test(t),
    aquarium: /\b(aquarium|fish ?tank|fishes|fish)\b/.test(t),
    backsplash: /\b(backsplash|splashback|tiles?|tiled|zellige|subway)\b/.test(t),
    pendants: /\b(pendants?|pendant lights?|hanging lights?)\b/.test(t),
    leds: /\b(led|leds|strip lights?|under.?cabinet light(ing|s)?|mood light(ing)?|ambient light(ing)?)\b/.test(t),
    glass: /\bglass(-| )?(front|door|cabinets?|display)\b/.test(t),
    wine: /\b(wine|wine cooler|wine fridge)\b/.test(t),
  };
  return { roomType, size, style, wants, budget, text: String(text || '').trim().slice(0, 500) };
}

const WALL_LEN = { 0: 'w', 180: 'w', 90: 'd', 270: 'd' };

/** Place wall items one after another along a wall, from a start offset. Returns the offset after the last one. */
function run(design, wall, refs, start = 0, color) {
  let at = start;
  const len = design.room[WALL_LEN[wall]];
  const placed = [];
  for (const ref of refs) {
    const s = findItem(design.roomType, ref);
    if (!s || at + s.w > len + 0.5) continue;
    const mid = at + s.w / 2;
    const pos = { 0: { x: mid, y: 0 }, 180: { x: mid, y: design.room.d }, 90: { x: 0, y: mid }, 270: { x: design.room.w, y: mid } }[wall];
    const it = addItem(design, ref, pos);
    if (color && !s.structure && ['cabinet', 'drawers', 'sink', 'vanity', 'island'].includes(s.shape)) { it.color = color; if (design.cabinetFinish) it.finish = design.cabinetFinish; }
    placed.push(it);
    at += s.w;
  }
  return { end: at, placed };
}

const BASE_BY_WIDTH = { 90: 'base-90', 60: 'base-60', 45: 'base-45', 30: 'base-30' };
const WALL_BY_WIDTH = { 90: 'wall-90', 60: 'wall-60', 45: 'wall-45', 30: 'wall-30' };
/** Fill a stretch of wall with the best mix of standard widths; any leftover (under 15 cm) is a filler strip at the end. */
function fillCabinets(design, wall, from, to, color) {
  const plan = bestFill(to - from, [90, 60, 45, 30]);
  return run(design, wall, plan.pieces.map(w => BASE_BY_WIDTH[w]), from, color);
}
/** Wall cabinets over base units, same widths, so the edges line up. Skips cookers, fridges, tall units and windows. */
function upperOver(design, bases, color) {
  for (const b of bases) {
    const s = findItem(design.roomType, b.ref);
    if (!s || s.role === 'stove' || s.role === 'fridge' || s.h > 100) continue;
    const ref = WALL_BY_WIDTH[s.w];
    if (!ref) continue;
    const it = addItem(design, ref, { x: b.x, y: b.y });
    it.rot = b.rot; place(design, it, b.x, b.y, true);
    if (color) { it.color = color; if (design.cabinetFinish) it.finish = design.cabinetFinish; }
    const f = footprint(design, it);
    const hitsWindow = design.items.some(o => o.ref === 'window' && o.rot === it.rot && (() => { const g = footprint(design, o); return f.x1 < g.x2 && g.x1 < f.x2 && f.y1 < g.y2 && g.y1 < f.y2; })());
    if (hitsWindow) design.items.pop();
  }
}

function sizeFor(brief) {
  const base = ROOMS[brief.roomType].room;
  if (brief.size === 'small') return { w: Math.round(base.w * .75 / 10) * 10, d: Math.round(base.d * .8 / 10) * 10, h: base.h };
  if (brief.size === 'large') return { w: Math.round(base.w * 1.35 / 10) * 10, d: Math.round(base.d * 1.3 / 10) * 10, h: base.h };
  if (brief.size) return { ...brief.size, h: base.h };
  return { ...base };
}

/**
 * Try a piece at each spot in turn and keep the first one where it causes no problem and blocks nothing
 * (no access tip involving it). If none works, leave it out and say so.
 */
/** Free-standing seats turn to face the middle of the room (towards the crib, the desk, the people). */
const FACE = { 0: [0, 1], 90: [1, 0], 180: [0, -1], 270: [-1, 0] };
function faceRoom(d, it) {
  const s = findItem(d.roomType, it.ref) || d.products?.[it.ref];
  if (!s || s.wall || !['armchair', 'sofa'].includes(s.shape)) return;
  const cx = d.room.w / 2 - it.x, cy = d.room.d / 2 - it.y;
  const best = [0, 90, 180, 270].sort((a, b) => (FACE[b][0] * cx + FACE[b][1] * cy) - (FACE[a][0] * cx + FACE[a][1] * cy))[0];
  if (best !== it.rot) { it.rot = best; place(d, it, it.x, it.y); }
}
function placeOk(d, ref, spots, color, why) {
  const s = findItem(d.roomType, ref);
  const bad = it => checks(d).some(c => c.items.includes(it.uid) && (c.level === 'problem' || c.kind === 'access' || c.kind === 'doors' || c.kind === 'facing'));
  for (const spot of spots) {
    const it = addItem(d, ref, spot);
    faceRoom(d, it);
    if (color && ['cabinet', 'drawers', 'vanity'].includes(s.shape)) { it.color = color; if (d.cabinetFinish) it.finish = d.cabinetFinish; }
    if (!bad(it)) return it;
    d.items.pop();
  }
  if (why !== false) d.notes.push(why || `I left out the ${s.name.toLowerCase()}: there was no spot where it doesn't block something.`);
  return null;
}
const along = (len, step = 20) => { const out = []; for (let a = 0; a <= len; a += step) out.push(a); return out; };

/** A door where its swing hits nothing; in a very small room, suggest a sliding or pocket door instead. */
function addDoor(d) {
  const { w: W, d: D } = d.room;
  const spots = [...along(W).reverse().map(x => ({ x, y: D })), ...along(D).reverse().map(y => ({ x: W, y })), ...along(D).reverse().map(y => ({ x: 0, y }))];
  return placeOk(d, 'door', spots, null, "There's no wall where a normal door can swing open without hitting the kitchen, so I left the door off the plan. Use a sliding or pocket door here.");
}

/** If the room door's swing hits something, move the door to a wall spot where it swings free. */
function rehomeDoor(d) {
  const door = d.items.find(i => i.ref === 'door');
  if (!door || !checks(d).some(c => c.level === 'problem' && c.items.includes(door.uid))) return;
  const { w: W, d: D } = d.room, home = { x: door.x, y: door.y, rot: door.rot };
  const spots = [...along(W).map(x => ({ x, y: D })), ...along(D).map(y => ({ x: W, y })), ...along(D).map(y => ({ x: 0, y })), ...along(W).map(x => ({ x, y: 0 }))];
  for (const sp of spots) {
    place(d, door, sp.x, sp.y);
    if (!checks(d).some(c => (c.level === 'problem' || c.kind === 'doors') && c.items.includes(door.uid))) return;
  }
  door.rot = home.rot; place(d, door, home.x, home.y, true);
}

/** Turn up to n plain 60 cm wall cabinets on the back wall into lit glass-front ones (styles that suit display). */
function glassUppers(d, n) {
  let done = 0;
  for (const it of d.items) {
    const to = { 'wall-60': 'wall-glass-60', 'wall-90': 'wall-glass-90' }[it.ref];
    if (done >= n || !to || it.rot !== 0) continue;
    it.ref = to; done++;
  }
}
/** An aquarium where it gets no cooker heat or direct sun and blocks nothing (checked, not guessed). */
function addAquarium(d, color) {
  const { w: W, d: D } = d.room;
  const ok = it => !checks(d).some(c => c.items.includes(it.uid) && (c.level === 'problem' || ['access', 'doors', 'aquarium'].includes(c.kind)));
  const spots = [...along(D).map(y => ({ x: W, y })), ...along(W).map(x => ({ x, y: D })), ...along(D).map(y => ({ x: 0, y }))];
  for (const spot of spots) {
    const it = addItem(d, 'aquarium-120', spot);
    if (ok(it)) return it;
    d.items.pop();
  }
  d.notes.push('I left out the aquarium: every free wall was too close to the cooker, a window or a doorway.');
  return null;
}

const LAYOUTS = {
  kitchen(d, b, color) {
    // An L-shaped kitchen laid out the way kitchen designers do it (NKBA guidelines):
    // - a blind corner cabinet owns the back-left corner (its door is on the open part), so no door is ever blocked;
    // - the cooker is on the left wall with worktop on both sides;
    // - the fridge closes the left run at its open end, never boxed into a corner;
    // - sink under the window on the back wall, dishwasher right beside it, at least 53 cm from the corner;
    // - an island only when there is a 107 cm work aisle all round and room for stools.
    const { w: W, d: D } = d.room;
    const CORNER = 60, GAP = 5;
    // A 60 cm cabinet between cooker and fridge keeps them 120 cm+ apart (work triangle) and the heat off the fridge.
    const left = run(d, 90, ['corner-blind', 'range', D >= 300 ? 'base-60' : 'base-45', 'fridge'], 0, color);
    if (!left.placed.some(i => i.ref === 'fridge')) { d.items = d.items.filter(i => !left.placed.includes(i)); return this.galley(d, b, color); }
    const fridgeEnd = left.end;
    // Extractor over the cooker: as wide as the cooker, 69 cm above the hob (right for gas and electric).
    const range = left.placed.find(i => i.ref === 'range');
    if (range) addItem(d, 'hood-60', { x: 0, y: range.y });
    let backEnd = W;
    if (b.wants.pantry && W >= CORNER + GAP + 210 + 60) { run(d, 0, ['tall-60'], W - 60, color); backEnd = W - 60; }
    else if (b.wants.pantry) d.notes.push('I left out the tall pantry: the walls are too short for it.');

    const start = CORNER + GAP;
    const backRefs = ['drawers-60', 'sink-90'];
    if (b.wants.dishwasher && start + 210 <= W) backRefs.push('dishwasher');
    if (b.wants.wine && start + 270 <= W) backRefs.push('wine-60');
    else if (b.wants.dishwasher) d.notes.push('I left out the dishwasher: the back wall is too short for it next to the sink.');
    const back = run(d, 0, backRefs, start, color);
    const sink = back.placed.find(i => i.ref === 'sink-90');
    if (b.wants.window && sink) addItem(d, 'window', { x: sink.x, y: 0 });
    const rest = fillCabinets(d, 0, back.end, backEnd, color);
    upperOver(d, [...back.placed, ...rest.placed, ...left.placed.filter(i => i.ref === 'base-45' || i.ref === 'base-60')], color);
    if (b.wants.glass) glassUppers(d, 2);

    // Door on the front wall, on the right, away from every appliance door.
    addDoor(d);

    if (b.wants.aquarium) addAquarium(d, color);
    if (b.wants.island) {
      const AISLE = 107, SEAT = 81, WALK = 91, ISL_W = 180, ISL_D = 90, STOOL = 40;
      const x1 = 68 + AISLE, y1 = CORNER + AISLE;
      // Walkway past the island's right end, and seating space behind the stools.
      const fits = x1 + ISL_W + WALK <= W && y1 + ISL_D + STOOL + SEAT <= D;
      if (fits) {
        const isl = addItem(d, 'island', { x: x1 + ISL_W / 2, y: y1 + ISL_D / 2 });
        if (color) { isl.color = color; if (d.cabinetFinish) isl.finish = d.cabinetFinish; }
        const stools = Math.min(b.wants.stools || 3, 4);
        for (let i = 0; i < stools; i++) addItem(d, 'stool', { x: isl.x - 60 + i * (120 / Math.max(1, stools - 1)), y: isl.y + ISL_D / 2 + 22 });
      } else {
        d.notes.push(`I left out the island: with ${Math.round(AISLE)} cm work aisles and room behind the stools, it needs a kitchen of about ${Math.ceil((x1 + ISL_W + WALK) / 10) * 10} × ${Math.ceil((y1 + ISL_D + STOOL + SEAT) / 10) * 10} cm.`);
      }
    }
  },
  galley(d, b, color) {
    // Too short for an L: one straight run along the back wall. Try the roomiest version that fits.
    const { w: W } = d.room;
    const options = [
      ['fridge', 'base-60', 'range', 'base-60', 'sink-90'],
      ['fridge', 'base-45', 'range', 'base-60', 'sink-90'],
      ['fridge', 'base-45', 'range', 'base-45', 'sink-90'],
      ['fridge', 'base-30', 'range', 'base-45', 'sink-90'],
    ];
    const width = refs => refs.reduce((t, r) => t + findItem('kitchen', r).w, 0);
    const refs = options.find(o => 5 + width(o) + 45 <= W) || options.at(-1);
    const r = run(d, 0, refs, 5, color);
    const range = r.placed.find(i => i.ref === 'range');
    if (range) addItem(d, 'hood-60', { x: range.x, y: 0 });
    if (b.wants.window) { const s = r.placed.find(i => i.ref === 'sink-90'); if (s) addItem(d, 'window', { x: s.x, y: 0 }); }
    const rest = fillCabinets(d, 0, r.end, W, color);
    upperOver(d, [...r.placed, ...rest.placed], color);
    addDoor(d);
    d.notes.push('The room is short, so I made a one-wall kitchen. Some guidelines are tight at this size; see the checks.');
  },
  bathroom(d, b, color) {
    // Back wall: bath and/or shower, then the toilet with about 40 cm from its centre to anything beside it
    // (NKBA recommends 16"). The vanity goes on the right wall, clear of the toilet's front space.
    const { w: W, d: D } = d.room;
    const SIDE = 40, VANITY_D = 46;
    let tub = b.wants.bathtub, shower = b.wants.shower || !b.wants.bathtub;
    const need = () => (tub ? 170 : 0) + (shower ? 90 : 0) + SIDE * 2;
    const room = W - VANITY_D - 19; // the toilet's front space must stay clear of the vanity
    if (tub && shower && need() > room) { shower = false; d.notes.push('A bath and a separate shower need a wider room, so I kept the bath.'); }
    if (tub && need() > room) { tub = false; shower = true; d.notes.push('A bath needs about 170 cm of wall plus room for the toilet, so I used a shower instead.'); }
    const r = run(d, 0, [...(tub ? ['bathtub'] : []), ...(shower ? ['shower'] : [])], 0);
    const c = r.end + SIDE;
    if (c + 19 <= W - VANITY_D && c + SIDE <= W) addItem(d, 'toilet', { x: c, y: 0 });
    else d.notes.push("There wasn't room for the toilet with comfortable space each side. Try a wider room.");
    const vanityRef = b.wants.doubleVanity && D >= 220 ? 'vanity-120' : 'vanity-80';
    if (b.wants.doubleVanity && vanityRef === 'vanity-80') d.notes.push('A double vanity needs about 220 cm of wall, so I used a single one.');
    const v = run(d, 270, [vanityRef], 75, color).placed[0];
    if (v) addItem(d, 'mirror', { x: W, y: v.y });
    addItem(d, 'door', { x: 70, y: D });
    // Towel rail near the shower or bath but out of the shower door's swing and the room door's.
    placeOk(d, 'towel-rail', [D - 90, D - 120, D / 2, 200].map(y => ({ x: 0, y })), null, false);
    if (b.wants.window) placeOk(d, 'window', [W - 70, W / 2, 60].map(x => ({ x, y: 0 })), null, 'There was no clear wall for a window above the fixtures, so I left it out; add one where you have it.');
  },
  nursery(d, b, color) {
    const { w: W, d: D } = d.room;
    addItem(d, 'door', { x: 60, y: D });
    // Crib in the back-left corner along the left wall: away from the window and out of the door's swing,
    // with nothing hanging above it. The changing table and dresser start past the crib.
    addItem(d, 'crib', { x: 40, y: 70 });
    const crib = d.items.at(-1); crib.rot = 90; place(d, crib, 36, 70);
    run(d, 0, ['changing', 'dresser'], W >= 215 ? 125 : 80, color); // past the crib's side where there's room, so you can reach in
    rehomeDoor(d); // in a very small room the door's swing can reach the crib: move the door first
    // Window: over nothing taller than its sill, and at least 60 cm from the crib (blind cords, draughts).
    if (b.wants.window) placeOk(d, 'window', [...along(W).reverse().map(x => ({ x, y: 0 })), ...along(D).map(y => ({ x: W, y })), ...along(W).reverse().map(x => ({ x, y: D }))], null, 'There was no safe wall for a window away from the crib, so I left it out.');
    if (b.wants.wardrobe) placeOk(d, 'wardrobe', along(D).map(y => ({ x: W, y })), color);
    placeOk(d, 'toy-box', [...along(W).reverse().map(x => ({ x, y: D })), ...along(D).reverse().map(y => ({ x: W, y }))], color, false);
    if (b.wants.glider) placeOk(d, 'glider', along(D - 60, 15).reverse().flatMap(y => along(W - 60, 15).reverse().map(x => ({ x: x + 30, y: y + 30 }))), null);
    if (b.wants.rug) placeOk(d, 'rug', [{ x: W / 2 + 20, y: D / 2 + 20 }, { x: W / 2, y: D / 2 }], null, false);
    if (W >= 280) placeOk(d, 'shelf', along(W).reverse().map(x => ({ x, y: 0 })), color, false);
  },
  office(d, b, color) {
    const { w: W, d: D } = d.room;
    const deskRef = b.wants.standing ? 'desk-l' : 'desk-140';
    const ds = findItem('office', deskRef);
    let desk, chair;
    if (D >= 320 && W >= 260) {
      // "Command position": the desk stands out from the back wall and you sit behind it, facing into the room and
      // the door. Nobody walks in behind your back, and it's how designers lay out a good home office.
      const deskY = 85 + ds.d / 2;
      desk = addItem(d, deskRef, { x: W / 2, y: deskY });
      desk.rot = 180; place(d, desk, W / 2, deskY);
      chair = addItem(d, 'chair', { x: W / 2, y: 45 });
      chair.rot = 0; place(d, chair, W / 2, 45); // facing the desk (and the room beyond it)
      d.notes.push('I put the desk facing into the room, so you can see the door while you work.');
    } else {
      // Small room: desk against the back wall, chair in front facing it.
      desk = addItem(d, deskRef, { x: W / 2, y: 40 });
      place(d, desk, W / 2, ds.d / 2 + 2);
      chair = addItem(d, 'chair', { x: W / 2, y: desk.y + 75 });
      chair.rot = 180; place(d, chair, chair.x, chair.y); // facing the desk, not away from it
    }
    if (color) desk.color = color;
    if (b.wants.window) addItem(d, 'window', { x: 0, y: D / 2 - 20 });
    run(d, 0, ['filing'], W / 2 + findItem('office', deskRef).w / 2 + 10);
    // Bookcases start past the filing cabinet and the space you need to open its drawers.
    if (b.wants.books) {
      const spots = [...along(D).map(y => ({ x: W, y })), ...along(D).map(y => ({ x: 0, y }))];
      if (placeOk(d, 'bookcase', spots, color, "I left out the bookcase: there was no wall where it doesn't block the desk or the door.")) placeOk(d, 'bookcase', spots, color, false);
    }
    if (b.wants.sofa) {
      // The sofa goes on the front wall, right of the door, but only where it blocks nothing.
      const sofa = D >= 280 && W - 150 >= 125 ? run(d, 180, ['sofa'], W - 150 - 5).placed[0] : null;
      const bad = sofa && checks(d).some(c => c.level !== 'good' && c.items.includes(sofa.uid));
      if (!sofa || bad) { if (sofa) d.items.splice(d.items.indexOf(sofa), 1); d.notes.push("I left out the sofa: there's no spot where it doesn't block the door or the shelves."); }
    }
    if (b.wants.plants) addItem(d, 'plant', { x: 35, y: 35 });
    addItem(d, 'lamp', { x: W - 30, y: D - 30 });
    if (b.wants.aquarium) addAquarium(d, color);
    addItem(d, 'door', { x: 70, y: D });
  },
};

/**
 * Tidy up: while there are problems, move the most movable item involved (loose furniture first,
 * then doors and windows, then wall units) to the first spot that lowers the number of problems.
 * Anything loose that still can't fit is left out, with a note.
 */
function tidy(d) {
  const count = () => checks(d).filter(c => c.level === 'problem').length;
  const rank = it => { const s = findItem(d.roomType, it.ref); return s.structure ? 1 : s.wall ? 2 : 0; };
  for (let pass = 0; pass < 12; pass++) {
    const problems = checks(d).filter(c => c.level === 'problem');
    if (!problems.length) return;
    const before = problems.length;
    const movers = [...new Set(problems.flatMap(c => c.items))].map(u => d.items.find(i => i.uid === u)).filter(Boolean).sort((a, b) => rank(a) - rank(b));
    let improved = false;
    for (const it of movers) {
      const { w: W, d: D } = d.room;
      const home = { x: it.x, y: it.y, rot: it.rot };
      const s = findItem(d.roomType, it.ref);
      const spots = [];
      if (s.wall) {
        for (let a = 20; a <= W - 20; a += 10) spots.push({ x: a, y: D }, { x: a, y: 0 });
        for (let a = 20; a <= D - 20; a += 10) spots.push({ x: W, y: a }, { x: 0, y: a });
      } else {
        for (let y = 20; y <= D - 20; y += 10) for (let x = 20; x <= W - 20; x += 10) spots.push({ x, y });
        spots.sort((p, q) => Math.hypot(p.x - home.x, p.y - home.y) - Math.hypot(q.x - home.x, q.y - home.y));
      }
      for (const p of spots) {
        if (!s.wall) it.rot = home.rot;
        place(d, it, p.x, p.y);
        if (count() < before) { improved = true; break; }
      }
      if (improved) break;
      Object.assign(it, home);
    }
    if (!improved) break;
  }
  // Still stuck: leave out loose pieces and windows that cause problems.
  for (const c of checks(d).filter(c => c.level === 'problem')) {
    for (const u of c.items) {
      const it = d.items.find(i => i.uid === u);
      const s = it && findItem(d.roomType, it.ref);
      if (s && it.ref !== 'door' && !s.role) {
        d.items.splice(d.items.indexOf(it), 1);
        d.notes.push(`I left out the ${s.name.toLowerCase()}: there wasn't a safe spot for it.`);
        break;
      }
    }
  }
}

/**
 * Polish: move small loose decor (lamps, plants, glider, rug) to the nearby spot with the fewest tips and problems,
 * so they never end up in front of a bookcase or a wardrobe.
 */
function polish(d) {
  const score = () => checks(d).reduce((t, c) => t + (c.level === 'problem' ? 100 : c.level === 'tip' ? 1 : 0), 0);
  const loose = d.items.filter(i => ['lamp', 'plant', 'armchair'].includes(findItem(d.roomType, i.ref)?.shape));
  const { w: W, d: D } = d.room;
  for (const it of loose) {
    let best = score(), home = { x: it.x, y: it.y };
    if (!checks(d).some(c => c.level !== 'good' && c.items.includes(it.uid))) continue;
    for (let y = 25; y <= D - 25; y += 15) for (let x = 25; x <= W - 25; x += 15) {
      place(d, it, x, y); faceRoom(d, it);
      const sc = score();
      if (sc < best) { best = sc; home = { x: it.x, y: it.y }; }
    }
    place(d, it, home.x, home.y); faceRoom(d, it);
  }
}

/** Build a full design from a brief. Returns { design, reply } where reply is JAY's explanation. */
export function generate(textOrBrief) {
  const b = typeof textOrBrief === 'string' ? read(textOrBrief) : textOrBrief;
  const d = newDesign(b.roomType);
  d.room = sizeFor(b);
  d.notes = [];
  if (b.style?.wall) d.wallColor = b.style.wall;
  if (b.style?.floor) d.floor = b.style.floor;
  if (b.style?.finishes) d.finishes = { ...b.style.finishes };
  // Accessories stay off unless the description asks for them, so a simple kitchen stays simple.
  const extras = Object.fromEntries(['backsplash', 'pendants', 'leds'].filter(k => b.wants[k]).map(k => [k, true]));
  if (Object.keys(extras).length) d.extras = extras;
  d.name = `${b.style ? b.style.name[0].toUpperCase() + b.style.name.slice(1) + ' ' : ''}${ROOMS[b.roomType].label.toLowerCase()}`.slice(0, 80);
  d.cabinetFinish = b.style?.cabinetFinish || null;
  LAYOUTS[b.roomType](d, b, b.style?.cabinet);
  delete d.cabinetFinish;

  tidy(d);
  // Clean-up pass: remove anything that ended up clashing, so JAY never hands over a broken plan.
  for (let i = d.items.length - 1; i >= 0; i--) {
    const it = d.items[i];
    const bad = checks(d).some(c => c.level === 'problem' && c.items.includes(it.uid) && c.text.includes('overlap'));
    if (bad) d.items.splice(i, 1);
  }
  autoFix(d); // close small gaps, line up wall cabinets, set corner spacing
  polish(d);
  rehomeDoor(d);
  // Last resort: anything still in a real problem is taken out and mentioned, so JAY never hands over a broken plan.
  for (let guard = 0; guard < 6; guard++) {
    const p = checks(d).find(c => c.level === 'problem');
    if (!p) break;
    const victim = p.items.map(u => d.items.find(i => i.uid === u)).filter(Boolean)
      .filter(i => !findItem(d.roomType, i.ref)?.structure && !findItem(d.roomType, i.ref)?.role)
      .sort((a, b) => (findItem(d.roomType, a.ref)?.price || 0) - (findItem(d.roomType, b.ref)?.price || 0))[0];
    if (!victim) break;
    d.items.splice(d.items.indexOf(victim), 1);
    d.notes.push(`I left out the ${findItem(d.roomType, victim.ref).name.toLowerCase()}: the room is too tight for it to fit safely.`);
  }
  const notes = d.notes; delete d.notes;
  const est = estimate(d);
  const issues = checks(d).filter(c => c.level !== 'good');
  const lines = [
    `I made a ${d.room.w} × ${d.room.d} cm ${ROOMS[b.roomType].label.toLowerCase()}${b.style ? ` in a ${b.style.name} style` : ''} with ${d.items.filter(i => !findItem(d.roomType, i.ref)?.structure).length} pieces.`,
    `Estimated cost: about $${est.total.toLocaleString('en-US')}.` + (b.budget ? (est.total > b.budget ? ` That's over your $${b.budget.toLocaleString('en-US')} budget; try removing the priciest pieces in the estimate list.` : ` That fits your $${b.budget.toLocaleString('en-US')} budget.`) : ''),
    ...notes,
    issues.length ? `Worth a look: ${issues.map(c => c.text).slice(0, 2).join(' ')}` : 'Everything passes the design checks.',
    'Drag anything to change it, or ask me again with more detail.',
  ];
  return { design: d, brief: b, reply: lines.join('\n') };
}

export const EXAMPLES = [
  'A bright 4 by 3.5 metre kitchen with an island, 3 stools and lots of storage',
  'Small bathroom with a shower and a double vanity, Scandinavian style',
  'Cosy baby nursery for a newborn, soft pink, with a glider chair',
  'Dark moody home office 3.5 x 3 m with a standing desk, books and a sofa for guests',
];
