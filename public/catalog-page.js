import { ROOMS, allItems } from './catalog.js';
import { LOGO } from './icons.js';
import { getSettings, size3, money } from './settings.js';

const S = getSettings();
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
$('brand').innerHTML = LOGO + '<span class="brand-name">My Next Space Studio</span>';

const items = allItems();
let room = 'all', brandsOnly = false;

$('filters').innerHTML = [['all', 'Everything'], ...Object.entries(ROOMS).map(([k, r]) => [k, r.label])]
  .map(([k, l]) => `<button class="chip" data-room="${k}" aria-pressed="${k === 'all'}">${esc(l)}</button>`).join('');
$('filters').addEventListener('click', e => {
  const b = e.target.closest('[data-room]'); if (!b) return;
  room = b.dataset.room;
  for (const x of $('filters').children) x.setAttribute('aria-pressed', String(x === b));
  render();
});
$('brands-only').onclick = e => { brandsOnly = !brandsOnly; e.currentTarget.setAttribute('aria-pressed', String(brandsOnly)); render(); };
$('q').addEventListener('input', render);

/** A clean front view drawing of an item, to scale inside its card. */
function art(i) {
  const W = 200, H = 150, pad = 14;
  const k = Math.min((W - pad * 2) / i.w, (H - pad * 2) / Math.max(i.h, 30));
  const w = i.w * k, h = Math.max(i.h * k, 6), x = (W - w) / 2, y = H - pad - h;
  const c = esc(i.color), line = '#6b6157';
  const r = (X, Y, ww, hh, f = c, extra = '') => `<rect x="${X}" y="${Y}" width="${ww}" height="${hh}" rx="2" fill="${f}" stroke="${line}" stroke-width="1.2" ${extra}/>`;
  let body = r(x, y, w, h);
  switch (i.shape) {
    case 'cabinet': case 'vanity': case 'sink': {
      const doors = i.w > 70 ? 2 : 1;
      for (let n = 0; n < doors; n++) body += r(x + 3 + n * (w - 6) / doors, y + 3, (w - 6) / doors - 2, h - 6, c);
      body += `<rect x="${x + w / 2 - 10}" y="${y + 8}" width="20" height="2.5" rx="1" fill="#8b9299"/>`;
      if (i.shape !== 'cabinet') body += `<rect x="${x - 2}" y="${y - 4}" width="${w + 4}" height="5" fill="#ece7df" stroke="${line}"/>`;
      break;
    }
    case 'drawers': for (let n = 0; n < 3; n++) body += r(x + 3, y + 3 + n * (h - 6) / 3, w - 6, (h - 6) / 3 - 2) + `<rect x="${x + w / 2 - 9}" y="${y + 8 + n * (h - 6) / 3}" width="18" height="2.5" rx="1" fill="#8b9299"/>`; break;
    case 'appliance': body += `<line x1="${x}" y1="${y + h * .62}" x2="${x + w}" y2="${y + h * .62}" stroke="${line}"/><rect x="${x + w - 9}" y="${y + 10}" width="3" height="${h * .4}" fill="#8b9299"/>`; break;
    case 'oven': case 'range': body += r(x + 6, y + h * .2, w - 12, h * .55, '#0c0d0f') + `<rect x="${x + 8}" y="${y + h * .14}" width="${w - 16}" height="3" fill="#8b9299"/>`; break;
    case 'microwave': body += r(x + 5, y + 4, w * .62, h - 8, '#0c0d0f'); break;
    case 'crib': { body = r(x, y + h * .35, w, h * .25, c); for (let n = 0; n <= 12; n++) body += `<line x1="${x + n * w / 12}" y1="${y}" x2="${x + n * w / 12}" y2="${y + h}" stroke="${line}" stroke-width="1.6"/>`; body += `<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y}" stroke="${line}" stroke-width="3"/>`; break; }
    case 'bathtub': body = `<path d="M${x} ${y}h${w}v${h * .6}a${w * .08} ${h * .4} 0 0 1 -${w * .08} ${h * .4}h-${w * .84}a${w * .08} ${h * .4} 0 0 1 -${w * .08} -${h * .4}z" fill="${c}" stroke="${line}" stroke-width="1.2"/>`; break;
    case 'toilet': body = r(x + w * .15, y, w * .7, h * .45) + `<path d="M${x} ${y + h * .45}h${w}l-${w * .15} ${h * .55}h-${w * .7}z" fill="${c}" stroke="${line}"/>`; break;
    case 'desk': body = r(x, y, w, 6) + r(x + 4, y + 6, 6, h - 6) + r(x + w - 10, y + 6, 6, h - 6); break;
    case 'chair': case 'armchair': case 'sofa': body = r(x + w * .1, y, w * .8, h * .55) + r(x, y + h * .5, w, h * .3) + r(x + w * .1, y + h * .8, 4, h * .2) + r(x + w * .9 - 4, y + h * .8, 4, h * .2); break;
    case 'bookcase': for (let n = 1; n < 5; n++) body += `<line x1="${x}" y1="${y + n * h / 5}" x2="${x + w}" y2="${y + n * h / 5}" stroke="${line}"/>`; break;
    case 'plant': body = r(x + w * .25, y + h * .7, w * .5, h * .3, '#c86e48') + `<circle cx="${x + w / 2}" cy="${y + h * .38}" r="${Math.min(w, h) * .38}" fill="${c}"/>`; break;
    case 'lamp': body = `<path d="M${x + w * .2} ${y + h * .2}h${w * .6}l${w * .15} -${h * .2}h-${w * .9}z" fill="${c}" stroke="${line}"/><rect x="${x + w / 2 - 1.5}" y="${y + h * .2}" width="3" height="${h * .78}" fill="#2b2f33"/>`; break;
    case 'rug': body = `<ellipse cx="${W / 2}" cy="${H - pad - 6}" rx="${w / 2}" ry="10" fill="${c}" stroke="${line}"/>`; break;
    case 'shower': body = r(x, y, w, h, '#dceaf0', 'fill-opacity=".6"') + `<rect x="${x}" y="${y + h - 6}" width="${w}" height="6" fill="#fff" stroke="${line}"/>`; break;
    default: break;
  }
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><line x1="6" y1="${H - pad}" x2="${W - 6}" y2="${H - pad}" stroke="#d5ccbd"/>${body}</svg>`;
}

function render() {
  const q = $('q').value.trim().toLowerCase();
  const list = items.filter(i => (room === 'all' || i.room === room) && (!brandsOnly || i.brand) &&
    (!q || `${i.name} ${i.brand || ''} ${i.model || ''} ${i.roomLabel}`.toLowerCase().includes(q)));
  list.sort((a, b) => (b.brand ? 1 : 0) - (a.brand ? 1 : 0));
  $('grid').innerHTML = list.map(i => `
    <article class="product">
      <div class="art">${i.brand ? `<span class="badge">${esc(i.brand)}</span>` : ''}${art(i)}</div>
      <div class="info">
        <span class="brand-line">${esc(i.brand ? `${i.brand} · ${i.model}` : i.roomLabel)}</span>
        <h3>${esc(i.name)}</h3>
        <span class="dims">${esc(size3(i.w, i.d, i.h, S))}${i.note ? ` · ${esc(i.note)}` : ''}</span>
        <div class="row2">
          ${i.brand ? `<a class="src" href="${esc(i.source)}" target="_blank" rel="noopener">Maker's page ↗</a>` : `<span class="price">${money(i.price, S)}</span>`}
          <a class="btn small primary" href="./planner?room=${esc(i.room)}&add=${encodeURIComponent(i.ref)}">Add to a design</a>
        </div>
      </div>
    </article>`).join('') || '<p class="muted">Nothing matches. Try another word.</p>';
}
render();
