// Electrical planning: where sockets, switches and lights go, and which circuits they need.
// Based on the 2023 US National Electrical Code (NEC) as summarised by inspectors and manufacturers:
//  - kitchen worktop: GFCI sockets, no point more than 24" (61 cm) from one, at most 48" (122 cm) apart,
//    at most 20" (50 cm) above the worktop, fed by at least two 20 A small-appliance circuits;
//  - all kitchen sockets GFCI (2023); kitchen circuits AFCI too;
//  - own circuits: range 240 V 50 A, fridge 20 A, dishwasher 20 A, built-in microwave 20 A;
//  - bathrooms: a GFCI socket within 3 ft (91 cm) of each basin on a 20 A bathroom circuit; heater fans their own 20 A;
//  - other rooms: no point along a wall more than 6 ft (183 cm) from a socket; all sockets tamper-resistant;
//  - a wall switch for the lights near each entrance; whole-home surge protection at the panel (10 kA or more).
// It is a planning guide. Local rules vary, and wiring must be done by a licensed electrician with a permit.
import { spec, footprint } from './design.js';

export const CODE = '2023 NEC';
const MAX_POINTS = 400;
const WORKTOP_H = 92;

const lengthOf = (d, rot) => (rot === 0 || rot === 180 ? d.room.w : d.room.d);
const spanOf = (d, it) => { const f = footprint(d, it); return it.rot === 0 || it.rot === 180 ? [f.x1, f.x2] : [f.y1, f.y2]; };
/** A point on a wall, given the distance along it. */
function onWall(d, rot, along) {
  const { w: W, d: D } = d.room;
  return { 0: { x: along, y: 0 }, 180: { x: along, y: D }, 90: { x: 0, y: along }, 270: { x: W, y: along } }[rot];
}
const r1 = n => Math.round(n * 10) / 10;

/**
 * Build the electrical plan for a design.
 * Returns { code, circuits: [{ id, name, volts, amps, gfci, afci, dedicated, note }],
 *           points: [{ kind, x, y, wall, height, label, circuit, item }], notes: [text] }.
 * kind: 'socket' (120 V duplex), 'socket240', 'hardwired', 'switch', 'light'.
 */
export function electricalPlan(design) {
  const d = design;
  const circuits = [], points = [], notes = [];
  const kitchen = d.roomType === 'kitchen', bath = d.roomType === 'bathroom';
  const add = (c) => { circuits.push(c); return c.id; };
  const point = p => { if (points.length < MAX_POINTS) points.push({ ...p, x: r1(p.x), y: r1(p.y), height: Math.round(p.height) }); };
  const items = d.items.map(it => ({ it, s: spec(d, it) })).filter(p => p.s);
  const roleOf = (role) => items.filter(p => p.s.role === role);

  // ---------- Kitchen ----------
  if (kitchen) {
    const sa = [add({ id: 'SA1', name: 'Small-appliance circuit 1 (worktop sockets)', volts: 120, amps: 20, gfci: true, afci: true, dedicated: false }),
      add({ id: 'SA2', name: 'Small-appliance circuit 2 (worktop sockets)', volts: 120, amps: 20, gfci: true, afci: true, dedicated: false })];
    let n = 0;
    // Worktop runs on each wall, broken by cookers, fridges and tall units (you can't plug in behind those).
    for (const rot of [0, 90, 180, 270]) {
      const run = items.filter(p => p.s.wall && p.it.rot === rot && !p.s.lift && !p.s.structure && p.s.h <= 96 && p.s.h >= 80)
        .map(p => ({ ...p, a: spanOf(d, p.it) })).sort((p, q) => p.a[0] - q.a[0]);
      const segments = [];
      let cur = null;
      for (const p of run) {
        const breaks = p.s.role === 'stove' || p.s.role === 'fridge';
        if (breaks) { if (cur) segments.push(cur); cur = null; continue; }
        if (cur && p.a[0] - cur[1] <= 2) cur[1] = p.a[1];
        else { if (cur) segments.push(cur); cur = [p.a[0], p.a[1]]; }
      }
      if (cur) segments.push(cur);
      for (const [a1, a2] of segments) {
        const len = a2 - a1;
        if (len < 30) continue; // under 12": no socket required
        const count = Math.max(1, Math.ceil(len / 122)); // spacing ≤ 48", ends ≤ 24"
        for (let i = 0; i < count; i++) {
          const at = a1 + len * (i + .5) / count;
          point({ kind: 'socket', ...onWall(d, rot, at), wall: rot, height: WORKTOP_H + 20, label: 'Worktop socket (GFCI)', circuit: sa[n++ % 2] });
        }
      }
    }
    const islands = items.filter(p => p.s.shape === 'island');
    if (islands.length) notes.push('Island: a socket is optional under the 2023 code. If you add one, it must be on or above the worktop (a pop-up socket), not on the side.');

    for (const { it, s } of roleOf('fridge')) {
      const id = add({ id: `FR${circuits.length}`, name: `${s.name}`, volts: 120, amps: 20, gfci: true, afci: true, dedicated: true, note: 'Own circuit recommended so a tripped worktop socket never switches the fridge off.' });
      point({ kind: 'socket', x: it.x, y: it.y, wall: it.rot, height: 40, label: 'Fridge socket, behind the fridge', circuit: id, item: it.uid });
    }
    for (const { it, s } of roleOf('stove')) {
      if (s.shape === 'range') {
        const id = add({ id: `RG${circuits.length}`, name: s.name, volts: 240, amps: 50, gfci: true, afci: false, dedicated: true, note: 'NEMA 14-50 socket behind the range, near the floor. GFCI protection for ranges is new in 2023.' });
        point({ kind: 'socket240', x: it.x, y: it.y, wall: it.rot, height: 10, label: 'Range socket 240 V 50 A', circuit: id, item: it.uid });
      } else {
        const id = add({ id: `OV${circuits.length}`, name: s.name, volts: 240, amps: 30, gfci: true, afci: false, dedicated: true, note: 'Built-in ovens are usually hard-wired; check the oven manual for the exact amps (often 30-40 A).' });
        point({ kind: 'hardwired', x: it.x, y: it.y, wall: it.rot, height: 30, label: 'Oven connection 240 V', circuit: id, item: it.uid });
      }
    }
    for (const { it, s } of items.filter(p => p.it.ref === 'dishwasher' || (p.s.shape === 'appliance' && p.s.h < 100))) {
      const id = add({ id: `DW${circuits.length}`, name: s.name, volts: 120, amps: 20, gfci: true, afci: true, dedicated: true, note: 'Socket in the cabinet next to it (usually the sink cabinet), not behind the dishwasher.' });
      const sink = roleOf('sink')[0];
      const at = sink ? sink.it : it;
      point({ kind: 'socket', x: at.x, y: at.y, wall: at.rot, height: 30, label: 'Dishwasher socket (in the sink cabinet)', circuit: id, item: it.uid });
    }
    for (const { it, s } of items.filter(p => p.s.shape === 'microwave')) {
      point({ kind: 'socket', x: it.x, y: it.y, wall: it.rot, height: WORKTOP_H + 20, label: 'Microwave plugs into a worktop socket', circuit: 'SA1', item: it.uid });
      if (s.wall && !s.onTop) notes.push('A built-in microwave needs its own 20 A circuit.');
    }
    for (const { it, s } of items.filter(p => p.s.shape === 'wine')) {
      const id = add({ id: `WC${circuits.length}`, name: s.name, volts: 120, amps: 15, gfci: true, afci: true, dedicated: true, note: 'Own circuit recommended.' });
      point({ kind: 'socket', x: it.x, y: it.y, wall: it.rot, height: 30, label: 'Wine cooler socket', circuit: id, item: it.uid });
    }
    for (const { it, s } of roleOf('hood')) {
      point({ kind: 'hardwired', x: it.x, y: it.y, wall: s.wall ? it.rot : null, height: (s.lift || 0) + s.h - 10, label: 'Extractor hood (hard-wired, with its own switch)', circuit: 'L1', item: it.uid });
    }
  }

  // ---------- Bathroom ----------
  if (bath) {
    const id = add({ id: 'BA1', name: 'Bathroom sockets', volts: 120, amps: 20, gfci: true, afci: false, dedicated: true, note: 'Serves this bathroom only.' });
    for (const { it, s } of roleOf('basin')) {
      const [a1, a2] = spanOf(d, it), L = lengthOf(d, it.rot);
      if (s.w >= 110) {
        // Double basin: one socket between the two reaches both (within 3 ft of each), just above the vanity, under the mirror.
        point({ kind: 'socket', ...onWall(d, it.rot, (a1 + a2) / 2), wall: it.rot, height: s.h + 13, label: `Socket between the basins of the ${s.name.toLowerCase()} (GFCI)`, circuit: id, item: it.uid });
      } else {
        const side = a2 + 25 <= L ? a2 + 20 : a1 - 20; // beside the basin, within 3 ft of its edge
        point({ kind: 'socket', ...onWall(d, it.rot, Math.max(5, Math.min(L - 5, side))), wall: it.rot, height: 105, label: `Socket by the ${s.name.toLowerCase()} (GFCI)`, circuit: id, item: it.uid });
      }
    }
    if (!roleOf('basin').length) notes.push('Add a vanity or basin to place the required socket within 3 ft (91 cm) of it.');
    for (const { it } of items.filter(p => p.it.ref === 'towel-rail')) {
      point({ kind: 'hardwired', x: it.x, y: it.y, wall: it.rot, height: 50, label: 'Heated towel rail (hard-wired, GFCI)', circuit: id, item: it.uid });
    }
    // Extractor fan over the shower or bath, where the steam is.
    const wet = items.find(p => p.s.shape === 'shower') || items.find(p => p.s.shape === 'bathtub');
    point({ kind: 'hardwired', x: wet ? wet.it.x : d.room.w / 2 + 40, y: wet ? wet.it.y : d.room.d / 2, wall: null, height: d.room.h, label: 'Extractor fan (ceiling, over the shower or bath)', circuit: 'L1' });
    notes.push('Lights within 3 ft sideways and 8 ft up from the bath or shower must be rated for damp or wet locations.');
  }

  // ---------- Living spaces (nursery, office, and any other room) ----------
  const REACH = 183; // 6 ft
  if (!kitchen && !bath) {
    const id = add({ id: 'R1', name: 'Room sockets', volts: 120, amps: 15, gfci: false, afci: true, dedicated: false, note: 'All sockets tamper-resistant (required in homes).' });
    const doors = items.filter(p => p.it.ref === 'door');
    for (const rot of [0, 90, 180, 270]) {
      const L = lengthOf(d, rot);
      // Wall spaces between doors on this wall.
      const cuts = doors.filter(p => p.it.rot === rot).map(p => spanOf(d, p.it)).sort((a, b) => a[0] - b[0]);
      let from = 0; const spaces = [];
      for (const [c1, c2] of cuts) { if (c1 - from >= 61) spaces.push([from, c1]); from = c2; }
      if (L - from >= 61) spaces.push([from, L]);
      for (const [a1, a2] of spaces) {
        const len = a2 - a1, count = Math.max(1, Math.ceil(len / 366)); // ≤ 6 ft from any point
        // Never behind a crib: slide the socket past the crib's end.
        const cribs = items.filter(p => p.s.role === 'crib').map(p => { const f = footprint(d, p.it); return rot === 0 || rot === 180 ? [f.x1, f.x2, rot === 0 ? f.y1 : d.room.d - f.y2] : [f.y1, f.y2, rot === 90 ? f.x1 : d.room.w - f.x2]; }).filter(c => c[2] < 15);
        const ok = at => at >= a1 + 5 && at <= a2 - 5 && !cribs.some(([c1, c2]) => at > c1 - 15 && at < c2 + 15);
        // The allowed spot nearest to where we'd like a socket, within reach of the point that needs it.
        const nearest = (want, lo, hi) => { for (let k = 0; k <= 400; k += 5) for (const at of [want - k, want + k]) if (at >= lo && at <= hi && ok(at)) return at; return null; };
        const at = [];
        for (let i = 0; i < count; i++) { const x = nearest(a1 + len * (i + .5) / count, a1, a2); if (x !== null) at.push(x); }
        // Moving sockets away from the crib can leave a stretch of wall too far from any socket: fill those gaps.
        for (let guard = 0; guard < 12; guard++) {
          at.sort((p, q) => p - q);
          let need = null;
          if (!at.length || at[0] - a1 > REACH) need = [a1, a1 + REACH];
          else if (a2 - at.at(-1) > REACH) need = [a2 - REACH, a2];
          else for (let i = 1; i < at.length; i++) if (at[i] - at[i - 1] > 2 * REACH) { need = [at[i] - REACH, at[i - 1] + REACH]; break; }
          if (!need) break;
          const mid = (need[0] + need[1]) / 2, x = nearest(mid, Math.min(...need), Math.max(...need));
          if (x === null) break;
          at.push(x);
        }
        for (const x of at) point({ kind: 'socket', ...onWall(d, rot, x), wall: rot, height: 30, label: 'Wall socket (tamper-resistant)', circuit: id });
      }
    }
    for (const { it } of roleOf('desk')) {
      point({ kind: 'socket', x: it.x, y: it.y, wall: it.rot, height: 30, label: 'Extra sockets at the desk (use a surge-protected strip for computers)', circuit: id, item: it.uid });
    }
    if (d.roomType === 'nursery') notes.push('Nursery: keep cords and sockets out of reach of the crib, and never run cords along the crib.');
  }

  // ---------- Everything with its own power needs ----------
  for (const { it, s } of roleOf('aquarium')) {
    const aid = add({ id: `AQ${circuits.length}`, name: s.name, volts: 120, amps: 20, gfci: true, afci: true, dedicated: true, note: 'Filter, heater and lights run all day. Leave a drip loop in every cable so water can\'t run into the socket.' });
    point({ kind: 'socket', x: it.x, y: it.y, wall: s.wall ? it.rot : null, height: 30, label: 'Aquarium socket (within 90 cm, GFCI)', circuit: aid, item: it.uid });
  }
  for (const { it, s } of roleOf('heater')) {
    const hid = add({ id: `HT${circuits.length}`, name: s.name, volts: 240, amps: 20, gfci: bath, afci: !bath, dedicated: true, note: 'Wall heaters are hard-wired on their own circuit; size it from the heater label.' });
    point({ kind: 'hardwired', x: it.x, y: it.y, wall: it.rot, height: (s.lift || 0) + s.h, label: `${s.name} (hard-wired, own thermostat)`, circuit: hid, item: it.uid });
  }

  // ---------- Lights and switches ----------
  const lid = add({ id: 'L1', name: 'Lighting', volts: 120, amps: 15, gfci: false, afci: true, dedicated: false });
  const { w: W, d: D } = d.room;
  const nx = Math.max(1, Math.round(W / 220)), ny = Math.max(1, Math.round(D / 220));
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) point({ kind: 'light', x: (i + .5) * W / nx, y: (j + .5) * D / ny, wall: null, height: d.room.h, label: 'Ceiling light', circuit: lid });
  if (kitchen && d.extras?.pendants) for (const { it } of items.filter(p => p.s.shape === 'island')) point({ kind: 'light', x: it.x, y: it.y, wall: null, height: d.room.h, label: 'Pendant lights over the island (own switch, dimmable)', circuit: lid, item: it.uid });
  if (kitchen && d.extras?.leds) notes.push('LED strips need a low-voltage driver in a cabinet near a socket, switched from the door.');
  const door = items.find(p => p.it.ref === 'door');
  const switches = ['Ceiling lights'];
  if (kitchen && d.extras?.pendants) switches.push('Pendants');
  if (kitchen && d.extras?.leds) switches.push('Under-cabinet LEDs');
  if (bath) switches.push('Extractor fan');
  if (door) {
    const [a1, a2] = spanOf(d, door.it), L = lengthOf(d, door.it.rot);
    const at = a2 + 15 <= L ? a2 + 12 : a1 - 12; // just beside the door, on the side away from the corner
    point({ kind: 'switch', ...onWall(d, door.it.rot, Math.max(3, Math.min(L - 3, at))), wall: door.it.rot, height: 120, label: `Light switches by the door: ${switches.join(', ')}`, circuit: lid });
  } else notes.push('Add a door to the plan so the light switch can go beside it (switches must be near the entrance).');

  notes.push('Whole-home surge protection at the main panel (rated 10 kA or more) is required for homes; it protects every appliance.');
  notes.push(`This is a planning guide based on the ${CODE}. Local rules can differ. A licensed electrician must do the wiring, with a permit and inspection.`);
  return { code: CODE, circuits: circuits.filter(c => c.id === 'L1' || points.some(p => p.circuit === c.id)), points, notes };
}

/** Make a value safe for a spreadsheet: no formulas (=, +, -, @ at the start) and no line breaks. */
export function csvCell(v) {
  let s = String(v ?? '').replace(/[\r\n\t]+/g, ' ');
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The circuit and point list as CSV, for an electrician. Heights in the person's units. */
export function electricalCsv(plan, fmt = n => `${Math.round(n)} cm`, title = 'Room') {
  const byId = Object.fromEntries(plan.circuits.map(c => [c.id, c]));
  const wallName = { 0: 'Back wall', 90: 'Left wall', 180: 'Front wall', 270: 'Right wall' };
  const rows = [['Design', 'Circuit', 'Volts', 'Amps', 'GFCI', 'AFCI', 'Own circuit', 'Point', 'Where', 'Height', 'Note']];
  for (const p of plan.points) {
    const c = byId[p.circuit] || {};
    rows.push([title, c.name || p.circuit, c.volts ?? '', c.amps ?? '', c.gfci ? 'Yes' : 'No', c.afci ? 'Yes' : 'No', c.dedicated ? 'Yes' : 'No', p.label,
      p.wall == null ? `Ceiling/floor at ${fmt(p.x)} from left, ${fmt(p.y)} from back` : `${wallName[p.wall]}, ${fmt(p.wall === 0 || p.wall === 180 ? p.x : p.y)} along`, fmt(p.height), c.note || '']);
  }
  for (const n of plan.notes) rows.push([title, '', '', '', '', '', '', 'Note', '', '', n]);
  return rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}

/** Heaters need 3 ft (about 90 cm) clear of anything that can burn: furniture, beds, cribs, curtains, rugs. */
export function heaterClearance(design, heater) {
  const s = spec(design, heater), f = footprint(design, heater);
  const reach = 90;
  const zone = heater.rot === 0 ? { x1: f.x1 - reach / 3, x2: f.x2 + reach / 3, y1: f.y2, y2: f.y2 + reach }
    : heater.rot === 180 ? { x1: f.x1 - reach / 3, x2: f.x2 + reach / 3, y1: f.y1 - reach, y2: f.y1 }
      : heater.rot === 90 ? { x1: f.x2, x2: f.x2 + reach, y1: f.y1 - reach / 3, y2: f.y2 + reach / 3 }
        : { x1: f.x1 - reach, x2: f.x1, y1: f.y1 - reach / 3, y2: f.y2 + reach / 3 };
  return design.items.filter(o => {
    if (o.uid === heater.uid) return false;
    const so = spec(design, o);
    if (!so || so.structure || so.role === 'heater' || (so.lift || 0) >= 100) return false;
    const g = footprint(design, o);
    return zone.x1 < g.x2 && g.x1 < zone.x2 && zone.y1 < g.y2 && g.y1 < zone.y2;
  }).map(o => ({ it: o, s: spec(design, o), heater: s }));
}
