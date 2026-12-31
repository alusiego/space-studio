// "What can I do about it?" For a problem, try real fixes on a copy of the design and offer only the ones that
// actually solve it without making anything else worse: slide the item along its wall, swap it for a smaller
// size that fits, or remove it. Shortest move first.
import { checks, spec, footprint } from './design.js';
import { applyFix, fillers } from './fit.js';

const MAX_OPTIONS = 3;
const MAX_TRIES = 300;        // checks per problem: keeps the page quick even on a big design
const MAX_PROBLEMS = 6;       // only the first few problems get options
const lc = s => (s.brand ? s.name : s.name.toLowerCase());
const problems = d => checks(d).filter(c => c.level === 'problem');
const copyOf = d => ({ ...d, items: d.items.map(i => ({ ...i })) });

/** Options for one problem: [{ label, ops }]. fmt formats centimetres in the person's units. */
export function fixOptions(design, problem, fmt = n => `${Math.round(n)} cm`, index = 0) {
  if (index >= MAX_PROBLEMS) return [];
  if (!problem || problem.level !== 'problem' || !Array.isArray(problem.items) || !problem.items.length) return [];
  const beforeList = problems(design), before = beforeList.length, known = new Set(beforeList.map(c => c.text));
  let tries = Math.max(10, Math.round(MAX_TRIES * Math.min(1, 60 / Math.max(1, design.items.length))));
  const deadline = performance.now() + 1500; // never think about one problem for more than 1.5 seconds
  const works = ops => {
    if (tries-- <= 0 || performance.now() > deadline) return false;
    const d = copyOf(design);
    applyFix(d, { ops });
    const after = problems(d);
    // Solves this problem, and never swaps it for a new one somewhere else.
    return !after.some(c => c.text === problem.text) && after.length < before && after.every(c => known.has(c.text));
  };
  const found = [];
  for (const uid of problem.items.slice(0, 2)) {
    const it = design.items.find(i => i.uid === uid);
    const s = it && spec(design, it);
    if (!s) continue;
    const name = lc(s);
    // Corner units and doors/windows anchor a layout: suggest moving them only after everything else.
    const anchor = s.blind || s.structure ? 300 : 0;

    // 1. Slide along the wall (or nudge a free-standing piece), nearest first.
    const steps = [];
    for (let k = 5; k <= 60; k += 5) steps.push(k);
    for (let k = 75; k <= 1200; k += 15) steps.push(k);
    const along = it.rot === 0 || it.rot === 180 ? 'x' : 'y';
    let slid = false;
    for (const k of steps) {
      for (const dir of [1, -1]) {
        const dx = s.wall ? (along === 'x' ? dir * k : 0) : dir * k, dy = s.wall ? (along === 'y' ? dir * k : 0) : 0;
        const x = it.x + dx, y = it.y + dy;
        const f = footprint(design, { ...it, x, y });
        if (f.x1 < -0.5 || f.y1 < -0.5 || f.x2 > design.room.w + 0.5 || f.y2 > design.room.d + 0.5) continue;
        const ops = [{ op: 'move', uid, x, y, rot: it.rot }];
        if (works(ops)) { found.push({ cost: k + anchor, label: `Slide the ${name} ${fmt(k)} along the wall`, ops }); slid = true; break; }
      }
      if (slid) break;
    }
    if (!s.wall && !slid) {
      for (const k of steps) {
        const ops = [{ op: 'move', uid, x: it.x, y: it.y + k }];
        if (works(ops)) { found.push({ cost: k + 1, label: `Move the ${name} ${fmt(k)} into the room`, ops }); break; }
      }
    }

    // 2. A narrower size of the same kind of cabinet, kept against either end of where it is now.
    if (s.wall && !s.role && !s.structure && (['cabinet', 'drawers'].includes(s.shape) || s.blind)) {
      const layer = (s.lift || 0) >= 100 ? 'upper' : 'base';
      const smaller = fillers(design.roomType, layer)
        // Same kind of thing, about the same height: a smaller wardrobe is never 'a toy box'.
        .filter(k => k.w < s.w && Math.abs((k.h || 0) - (s.h || 0)) <= 20 && (k.shape === s.shape || ['cabinet', 'drawers'].includes(k.shape) && ['cabinet', 'drawers'].includes(s.shape)));
      outer: for (const k of smaller) {
        for (const keep of [-1, 1]) {
          const shift = keep * (s.w - k.w) / 2;
          const x = it.x + (along === 'x' ? shift : 0), y = it.y + (along === 'y' ? shift : 0);
          const ops = [{ op: 'swap', uid, ref: k.ref, x, y }];
          if (works(ops)) { found.push({ cost: 70 + (s.w - k.w), label: `Swap the ${name} for a smaller ${lc(k)}`, ops }); break outer; }
        }
      }
    }

    // 3. Take it out.
    if (!s.structure || it.ref === 'window') {
      const ops = [{ op: 'remove', uid }];
      if (works(ops)) found.push({ cost: 400, label: `Remove the ${name}`, ops });
    }
  }
  const seen = new Set();
  return found.sort((a, b) => a.cost - b.cost).filter(o => !seen.has(o.label) && seen.add(o.label)).slice(0, MAX_OPTIONS).map(({ label, ops }) => ({ label, ops }));
}
