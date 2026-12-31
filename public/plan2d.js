// The 2D floor plan, drawn as SVG in centimetres.
import { spec, footprint, place } from './design.js';

const NS = 'http://www.w3.org/2000/svg';
const WALL = 12;
const MARGIN = 46;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

import { len } from './settings.js';

export function createPlan(host, { onSelect, onMove, onMoveEnd, labels = true, units = 'cm' }) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('role', 'application');
  svg.setAttribute('aria-label', 'Floor plan. Drag items to move them. Arrow keys nudge the selected item, R turns it, Delete removes it.');
  svg.setAttribute('tabindex', '0');
  host.append(svg);

  let design = null, selected = null, problems = new Set(), drag = null;

  function toRoom(evt) {
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX; pt.y = evt.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }

  function render(d, sel, bad, guides = [], electric = null) {
    design = d; selected = sel; problems = bad || new Set();
    const { w: W, d: D } = d.room;
    svg.setAttribute('viewBox', `${-MARGIN} ${-MARGIN} ${W + MARGIN * 2} ${D + MARGIN * 2}`);
    let grid = '';
    for (let x = 50; x < W; x += 50) grid += `<line class="grid" x1="${x}" y1="0" x2="${x}" y2="${D}"/>`;
    for (let y = 50; y < D; y += 50) grid += `<line class="grid" x1="0" y1="${y}" x2="${W}" y2="${y}"/>`;

    const items = d.items.map(it => itemSvg(d, it, it.uid === sel, problems.has(it.uid))).join('');
    const zones = sel ? zoneSvg(d, d.items.find(i => i.uid === sel)) : '';

    svg.innerHTML = `
      <rect x="0" y="0" width="${W}" height="${D}" fill="${floorTint(d)}"/>
      ${grid}
      <path class="wall" fill-rule="evenodd" d="M${-WALL} ${-WALL}H${W + WALL}V${D + WALL}H${-WALL}Z M0 0V${D}H${W}V0Z"/>
      <text class="dim" x="${W / 2}" y="${-WALL - 12}" text-anchor="middle">${len(W, { units })}</text>
      <text class="dim" x="${-WALL - 12}" y="${D / 2}" text-anchor="middle" transform="rotate(-90 ${-WALL - 12} ${D / 2})">${len(D, { units })}</text>
      ${zones}
      ${items}
      ${guides.map(g => `<line class="guide" x1="${+g.x1}" y1="${+g.y1}" x2="${+g.x2}" y2="${+g.y2}"/>`).join('')}
      ${electric ? electricSvg(d, electric) : ''}`;
  }

  /** Electrical symbols: sockets, 240 V sockets, hard-wired points, switches and lights, coloured by circuit. */
  function electricSvg(d, plan) {
    const colors = ['#b8923a', '#2f6fb3', '#2e8b57', '#c0392b', '#7d3c98', '#d35400', '#16a085', '#5d6d7e', '#a93226', '#1f618d'];
    const color = Object.fromEntries(plan.circuits.map((c, i) => [c.id, colors[i % colors.length]]));
    const into = { 0: [0, 1], 180: [0, -1], 90: [1, 0], 270: [-1, 0] };
    return '<g class="electric">' + plan.points.map(p => {
      const [dx, dy] = p.wall == null ? [0, 0] : into[p.wall] || [0, 0];
      const x = +p.x + dx * 7, y = +p.y + dy * 7, c = color[p.circuit] || '#444';
      const tip = `<title>${esc(p.label)} · ${esc(p.circuit)}</title>`;
      if (p.kind === 'light') return `<g>${tip}<circle cx="${x}" cy="${y}" r="7" fill="#fff" stroke="${c}" stroke-width="1.6"/><path d="M${x - 5} ${y - 5}L${x + 5} ${y + 5}M${x + 5} ${y - 5}L${x - 5} ${y + 5}" stroke="${c}" stroke-width="1.4"/></g>`;
      if (p.kind === 'switch') return `<g>${tip}<circle cx="${x}" cy="${y}" r="6" fill="${c}"/><text x="${x}" y="${y + 3}" text-anchor="middle" class="el-t">S</text></g>`;
      if (p.kind === 'hardwired') return `<g>${tip}<rect x="${x - 5}" y="${y - 5}" width="10" height="10" fill="#fff" stroke="${c}" stroke-width="1.8"/><text x="${x}" y="${y + 3}" text-anchor="middle" class="el-t" fill="${c}">H</text></g>`;
      if (p.kind === 'socket240') return `<g>${tip}<path d="M${x} ${y - 7}L${x + 7} ${y + 5}L${x - 7} ${y + 5}Z" fill="${c}"/><text x="${x}" y="${y + 3.5}" text-anchor="middle" class="el-t">240</text></g>`;
      const g = /GFCI/.test(p.label) || plan.circuits.find(k => k.id === p.circuit)?.gfci;
      return `<g>${tip}<circle cx="${x}" cy="${y}" r="5.5" fill="#fff" stroke="${c}" stroke-width="1.8"/><path d="M${x - 2} ${y - 2.5}v5M${x + 2} ${y - 2.5}v5" stroke="${c}" stroke-width="1.3"/>${g ? `<text x="${x + 8}" y="${y - 5}" class="el-g" fill="${c}">G</text>` : ''}</g>`;
    }).join('') + '</g>';
  }

  function floorTint(d) {
    return { oak: '#f4ead9', walnut: '#ece0d3', tile: '#eef0f1', carpet: '#f5efe7', concrete: '#ecebe8' }[d.floor] || '#f6f2ea';
  }

  function zoneSvg(d, it) {
    if (!it || it.ref !== 'door') return '';
    const f = footprint(d, it);
    // Door swing as a quarter circle into the room.
    const r = 90;
    const paths = {
      0: `M${f.x1} ${f.y2} L${f.x1} ${f.y2 + r} A${r} ${r} 0 0 0 ${f.x1 + r} ${f.y2}`,
      180: `M${f.x2} ${f.y1} L${f.x2} ${f.y1 - r} A${r} ${r} 0 0 0 ${f.x2 - r} ${f.y1}`,
      90: `M${f.x2} ${f.y2} L${f.x2 + r} ${f.y2} A${r} ${r} 0 0 0 ${f.x2} ${f.y2 - r}`,
      270: `M${f.x1} ${f.y1} L${f.x1 - r} ${f.y1} A${r} ${r} 0 0 0 ${f.x1} ${f.y1 + r}`,
    };
    return `<path class="zone" d="${paths[it.rot]}Z"/>`;
  }

  function itemSvg(d, it, isSel, isBad) {
    const s = spec(d, it);
    if (!s) return '';
    const f = footprint(d, it);
    const color = it.color || s.color;
    const cls = `item${isSel ? ' selected' : ''}${isBad ? ' problem' : ''}`;
    const front = { 0: [f.x1, f.y2, f.x2, f.y2], 180: [f.x1, f.y1, f.x2, f.y1], 90: [f.x2, f.y1, f.x2, f.y2], 270: [f.x1, f.y1, f.x1, f.y2] }[it.rot];
    const lifted = (s.lift || 0) >= 100;
    const round = s.shape === 'rug' || s.shape === 'plant' || s.shape === 'stool' || s.shape === 'lamp';
    const body = round
      ? `<rect class="body" x="${f.x1}" y="${f.y1}" width="${f.w}" height="${f.d}" rx="${f.w / 2}" fill="${color}" fill-opacity="${s.shape === 'rug' ? .55 : .95}"/>`
      : `<rect class="body" x="${f.x1}" y="${f.y1}" width="${f.w}" height="${f.d}" rx="2" fill="${color}" fill-opacity="${lifted ? .45 : .95}" ${lifted ? 'stroke-dasharray="6 4"' : ''}/>`;
    const small = !labels || Math.min(f.w, f.d) < 30 || s.structure;
    const label = small ? '' : `<text x="${it.x}" y="${it.y + 3.5}" text-anchor="middle">${esc(shortName(s.name, f.w))}</text>`;
    const frontLine = s.structure || round ? '' : `<line class="front" x1="${front[0]}" y1="${front[1]}" x2="${front[2]}" y2="${front[3]}"/>`;
    return `<g class="${cls}" data-uid="${esc(it.uid)}"><title>${esc(s.name)} · ${s.w}×${s.d}×${s.h} cm</title>${body}${frontLine}${label}</g>`;
  }

  function shortName(name, width) {
    const max = Math.max(3, Math.floor(width / 6.2));
    return name.length > max ? name.slice(0, max - 1) + '…' : name;
  }

  svg.addEventListener('pointerdown', e => {
    const g = e.target.closest('.item');
    if (!g) { onSelect(null); return; }
    const uid = g.dataset.uid;
    const it = design.items.find(i => i.uid === uid);
    if (!it) return;
    onSelect(uid);
    const p = toRoom(e);
    drag = { uid, dx: p.x - it.x, dy: p.y - it.y, moved: false };
    svg.setPointerCapture(e.pointerId);
    svg.classList.add('dragging');
    e.preventDefault();
  });
  svg.addEventListener('pointermove', e => {
    if (!drag) return;
    const it = design.items.find(i => i.uid === drag.uid);
    if (!it) return;
    const p = toRoom(e);
    place(design, it, p.x - drag.dx, p.y - drag.dy);
    drag.moved = true;
    onMove(it);
  });
  const end = () => {
    if (drag?.moved) onMoveEnd();
    drag = null; svg.classList.remove('dragging');
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);

  return { render, element: svg };
}
