// JAY: turns a plain description into a finished, editable room design.
// This version runs on rules (no AI cost, instant, works offline). A language model can be added
// behind the same function later: it only has to return the same "brief" object that read() returns.
import { autoFix } from './fit.js';
import { ROOMS, findItem } from './catalog.js';
import { newDesign, addItem, place, checks, estimate } from './design.js';

const WORDS = {
  kitchen: /\b(kitchen|cook|cooking|chef|island|pantry|fridge|oven|stove)\b/,
  bathroom: /\b(bath|bathroom|toilet|shower|ensuite|en-suite|washroom|restroom|vanity|wc)\b/,
  nursery: /\b(nursery|baby|babies|crib|cot|infant|newborn|toddler)\b/,
  office: /\b(office|desk|study|work from home|wfh|workspace|home office)\b/,
};

const STYLES = [
  { re: /\b(pink|blush)\b/, wall: '#f6e3e1', cabinet: '#e9c9c4', name: 'soft pink' },
  { re: /\b(navy|blue)\b/, cabinet: '#34506b', name: 'blue' },
  { re: /\b(green|sage|olive)\b/, cabinet: '#6f8f7a', name: 'sage green' },
  { re: /\b(dark|moody|black|charcoal)\b/, wall: '#3a3f44', cabinet: '#2f3439', name: 'dark and moody' },
  { re: /\b(grey|gray|industrial|concrete)\b/, wall: '#e7e7e4', cabinet: '#8a9096', floor: 'concrete', name: 'grey industrial' },
  { re: /\b(luxury|luxurious|walnut|elegant)\b/, wall: '#ece6dd', cabinet: '#5b3f2c', floor: 'walnut', name: 'walnut luxury' },
  { re: /\b(scandi|scandinavian|nordic|minimal|minimalist)\b/, wall: '#f4f1ea', cabinet: '#f7f5f0', floor: 'oak', name: 'Scandinavian' },
  { re: /\b(warm|wood|wooden|rustic|cosy|cozy|farmhouse)\b/, wall: '#efe4d4', cabinet: '#a87c52', floor: 'oak', name: 'warm wood' },
  { re: /\b(bright|white|light|airy|clean)\b/, wall: '#f8f6f1', cabinet: '#ffffff', name: 'bright and airy' },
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
    if (color && !s.structure && ['cabinet', 'drawers', 'sink', 'vanity', 'island'].includes(s.shape)) it.color = color;
    placed.push(it);
    at += s.w;
  }
  return { end: at, placed };
}

function fillCabinets(design, wall, from, to, color) {
  const refs = [];
  let left = to - from;
  while (left >= 90) { refs.push(left >= 150 || left === 90 ? 'base-90' : 'base-60'); left -= refs.at(-1) === 'base-90' ? 90 : 60; }
  while (left >= 60) { refs.push('base-60'); left -= 60; }
  return run(design, wall, refs, from, color);
}

function sizeFor(brief) {
  const base = ROOMS[brief.roomType].room;
  if (brief.size === 'small') return { w: Math.round(base.w * .75 / 10) * 10, d: Math.round(base.d * .8 / 10) * 10, h: base.h };
  if (brief.size === 'large') return { w: Math.round(base.w * 1.35 / 10) * 10, d: Math.round(base.d * 1.3 / 10) * 10, h: base.h };
  if (brief.size) return { ...brief.size, h: base.h };
  return { ...base };
}

const LAYOUTS = {
  kitchen(d, b, color) {
    const { w: W, d: D } = d.room;
    // Back wall: fridge in the corner, then cabinets, sink under the window, dishwasher, more cabinets.
    const back = [];
    back.push('fridge');
    if (b.wants.pantry && W >= 360) back.push('tall-60');
    back.push('drawers-60', 'sink-90');
    if (b.wants.dishwasher) back.push('dishwasher');
    const r = run(d, 0, back, 0, color);
    const sink = r.placed.find(i => i.ref === 'sink-90');
    if (b.wants.window && sink) addItem(d, 'window', { x: sink.x, y: 0 });
    const rest = fillCabinets(d, 0, r.end, W, color);
    // Wall cabinets above the base run, skipping the window and the fridge.
    for (const base of [...r.placed, ...rest.placed]) {
      if (!['base-60', 'base-90', 'drawers-60', 'dishwasher'].includes(base.ref)) continue;
      const it = addItem(d, 'wall-60', { x: base.x, y: 0 });
      if (color) it.color = color;
      const clash = d.items.some(o => o.uid !== it.uid && (o.ref === 'window' || o.ref === 'wall-60') && Math.abs(o.x - it.x) < (o.ref === 'window' ? 90 : 60) && o.rot === 0);
      if (clash) d.items.pop();
    }
    // Left wall: cooker with drawer units either side (an L-shaped kitchen).
    const lw = run(d, 90, ['base-60', 'range', 'base-60'], 70, color);
    // Island in the middle if there's room for walkways.
    if (b.wants.island && D >= 330 && W >= 330) {
      const isl = addItem(d, 'island', { x: W / 2 + 30, y: 60 + 100 + 45 });
      if (color) isl.color = color;
      const stools = Math.min(b.wants.stools || 3, 4);
      for (let i = 0; i < stools; i++) addItem(d, 'stool', { x: isl.x - 60 + i * (120 / Math.max(1, stools - 1)), y: isl.y + 70 });
    } else if (b.wants.island) {
      d.notes.push("I left out the island: the room needs to be about 330 cm deep for comfortable walkways.");
    }
    addItem(d, 'door', { x: W - 60, y: D });
    return lw;
  },
  bathroom(d, b, color) {
    const { w: W, d: D } = d.room;
    const tub = b.wants.bathtub && W >= 230 ? 'bathtub' : null;
    const showerToo = b.wants.shower && (!tub || W >= 320);
    const back = [];
    if (tub) back.push('bathtub');
    if (showerToo) back.push('shower');
    back.push('toilet');
    const r = run(d, 0, back, 0);
    if (r.end > W) d.notes.push('The back wall is tight; consider a shower instead of a bath.');
    const vanityRef = b.wants.doubleVanity && D >= 220 ? 'vanity-120' : 'vanity-80';
    if (b.wants.doubleVanity && vanityRef === 'vanity-80') d.notes.push('A double vanity needs about 220 cm of wall, so I used a single one.');
    const v = run(d, 270, [vanityRef], 70, color).placed[0];
    if (v) addItem(d, 'mirror', { x: W, y: v.y });
    addItem(d, 'towel-rail', { x: 0, y: D - 90 });
    if (b.wants.window) addItem(d, 'window', { x: W - 70, y: 0 });
    addItem(d, 'door', { x: 70, y: D });
  },
  nursery(d, b, color) {
    const { w: W, d: D } = d.room;
    if (b.wants.window) addItem(d, 'window', { x: W - 90, y: 0 });
    // Crib on the left wall, away from the window, nothing hanging above it.
    addItem(d, 'crib', { x: 40, y: D / 2 + 10 });
    const crib = d.items.at(-1); crib.rot = 90; place(d, crib, 36, D / 2 + 10);
    run(d, 0, ['changing', 'dresser'], 10, color);
    if (b.wants.wardrobe) run(d, 270, ['wardrobe'], 90, color);
    if (b.wants.glider) addItem(d, 'glider', { x: W - 70, y: D - 60 });
    if (b.wants.rug) addItem(d, 'rug', { x: W / 2 + 20, y: D / 2 + 20 });
    run(d, 180, ['toy-box'], W / 2 - 40);
    addItem(d, 'door', { x: 60, y: D });
    if (W >= 280) addItem(d, 'shelf', { x: W - 160, y: 0 });
  },
  office(d, b, color) {
    const { w: W, d: D } = d.room;
    const deskRef = b.wants.standing ? 'desk-l' : 'desk-140';
    const desk = addItem(d, deskRef, { x: W / 2, y: 40 });
    if (color) desk.color = color;
    place(d, desk, W / 2, findItem('office', deskRef).d / 2 + 2);
    addItem(d, 'chair', { x: W / 2, y: desk.y + 75 });
    if (b.wants.window) addItem(d, 'window', { x: 0, y: D / 2 - 20 });
    if (b.wants.books) run(d, 270, ['bookcase', 'bookcase'], 40, color);
    run(d, 0, ['filing'], W / 2 + findItem('office', deskRef).w / 2 + 10);
    if (b.wants.sofa && D >= 280) run(d, 180, ['sofa'], W / 2 - 75);
    if (b.wants.plants) addItem(d, 'plant', { x: 35, y: 35 });
    addItem(d, 'lamp', { x: W - 30, y: D - 30 });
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

/** Build a full design from a brief. Returns { design, reply } where reply is JAY's explanation. */
export function generate(textOrBrief) {
  const b = typeof textOrBrief === 'string' ? read(textOrBrief) : textOrBrief;
  const d = newDesign(b.roomType);
  d.room = sizeFor(b);
  d.notes = [];
  if (b.style?.wall) d.wallColor = b.style.wall;
  if (b.style?.floor) d.floor = b.style.floor;
  d.name = `${b.style ? b.style.name[0].toUpperCase() + b.style.name.slice(1) + ' ' : ''}${ROOMS[b.roomType].label.toLowerCase()}`.slice(0, 80);
  LAYOUTS[b.roomType](d, b, b.style?.cabinet);

  tidy(d);
  // Clean-up pass: remove anything that ended up clashing, so JAY never hands over a broken plan.
  for (let i = d.items.length - 1; i >= 0; i--) {
    const it = d.items[i];
    const bad = checks(d).some(c => c.level === 'problem' && c.items.includes(it.uid) && c.text.includes('overlap'));
    if (bad) d.items.splice(i, 1);
  }
  autoFix(d); // close small gaps, line up wall cabinets, set corner spacing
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
