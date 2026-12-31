// Shared product screens: the drawing on a product card, the full details view, and the add/edit form.
// Every value from a product goes through esc() before it reaches the page.
import { ROOMS } from './catalog.js';
import { GROUPS, CATEGORIES, ROLES, MOUNTS, AVAILABILITY, NEEDS, SHAPES, cleanProduct } from './product.js';
import { len, size3, money } from './settings.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SAFE_COLOR = c => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#d9d4cc');

/** A clean front view drawing of an item, to scale inside its card. */
export function art(i) {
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


/** Small item record → the drawing's inputs. */
export function artFor(p) {
  return art({ w: p.dimensions.w, h: p.dimensions.h, color: SAFE_COLOR(p.appearance.color), shape: p.geometry.shape });
}

const sizeText = (cm, S) => (cm == null ? '' : len(cm, S));
const rows = list => list.filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length))
  .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('');

/** The full product, grouped like the spec: identity, dimensions, appearance … documentation. */
export function detailsHtml(p, files, S) {
  const id = p.identity, dim = p.dimensions, look = p.appearance, mat = p.material, pr = p.pricing, av = p.availability, cp = p.compatibility, doc = p.documentation;
  const swatch = c => `<span class="swatch" style="background:${SAFE_COLOR(c)}"></span>`;
  const body = {
    identity: rows([['Name', esc(id.name)], ['Brand', esc(id.brand)], ['Model', esc(id.model)], ['SKU', esc(id.sku)],
      ['Category', esc(CATEGORIES[id.category])], ['Room', esc(ROOMS[id.roomType]?.label)], ['Works as', id.role ? esc(ROLES[id.role]) : ''], ['Description', esc(id.description)]]),
    dimensions: rows([['Size (W × D × H)', esc(size3(dim.w, dim.d, dim.h, S))], ['Off the floor', dim.lift ? esc(sizeText(dim.lift, S)) : ''], ['Mounting', esc(MOUNTS[dim.mount])]]),
    appearance: rows([['Main colour', `${swatch(look.color)} ${esc(look.color)}`], ['Finishes', look.finishes.map(f => `${swatch(f.color)} ${esc(f.name)}`).join('<br>')]]),
    material: rows([['Body', esc(mat.body)], ['Front', esc(mat.front)], ['Top', esc(mat.top)]]),
    geometry: rows([['Drawn as', esc(p.geometry.shape)]]),
    pricing: rows([['Price', pr.price != null ? esc(money(pr.price, S)) : ''], ['Note', esc(pr.note)]]),
    availability: rows([['Status', esc(AVAILABILITY[av.status])], ['Lead time', av.leadTimeWeeks != null ? `${esc(av.leadTimeWeeks)} weeks` : ''], ['Regions', esc(av.regions.join(', '))]]),
    compatibility: rows([['Needs', esc(cp.needs.map(n => NEEDS[n]).join(', '))], ['Free space in front', cp.clearanceFront != null ? esc(sizeText(cp.clearanceFront, S)) : ''], ['Fits with', esc(cp.fitsWith)]]),
    documentation: rows([["Maker's page", doc.sourceUrl ? `<a href="${esc(doc.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(new URL(doc.sourceUrl).hostname)} ↗</a>` : ''],
      ['Documents', (files || []).map(f => `<a href="./api/files/${encodeURIComponent(f.id)}" download>${esc(f.name)}</a> <span class="muted small">${esc(Math.max(1, Math.round(f.size / 1024)))} KB</span>`).join('<br>')]]),
  };
  return GROUPS.map(([k, label]) => body[k] ? `<section class="pgroup"><h3>${esc(label)}</h3><dl>${body[k]}</dl></section>` : '').join('');
}

// ---------- the form ----------
const opt = (table, cur) => Object.entries(table).map(([k, v]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
const roomsTable = () => Object.fromEntries(Object.entries(ROOMS).map(([k, r]) => [k, r.label]));
const unitVal = (cm, S) => (cm == null ? '' : S.units === 'in' ? Math.round(cm / 2.54 * 10) / 10 : cm);

/** The product form, grouped. `p` may be null for a new product. */
export function formHtml(p, S, { platformOption = false } = {}) {
  const u = S.units === 'in' ? 'in' : 'cm';
  const id = p?.identity || {}, dim = p?.dimensions || {}, look = p?.appearance || { finishes: [] }, mat = p?.material || {},
    pr = p?.pricing || {}, av = p?.availability || { regions: [] }, cp = p?.compatibility || { needs: [] }, doc = p?.documentation || {};
  const t = (name, label, v, extra = '') => `<label class="f">${esc(label)}<input name="${name}" value="${esc(v ?? '')}" ${extra}></label>`;
  const nm = (name, label, v, extra = '') => `<label class="f">${esc(label)}<input name="${name}" type="number" step="any" value="${esc(v ?? '')}" ${extra}></label>`;
  const sel = (name, label, table, cur) => `<label class="f">${esc(label)}<select name="${name}">${opt(table, cur)}</select></label>`;
  const finishRow = f => `<div class="finish-row"><input name="finishName" placeholder="Finish name" maxlength="30" value="${esc(f?.name || '')}" aria-label="Finish name"><input name="finishColor" type="color" value="${SAFE_COLOR(f?.color || '#d9d4cc')}" aria-label="Finish colour"><button type="button" class="btn small ghost" data-remove-finish aria-label="Remove finish">✕</button></div>`;
  return `
    ${platformOption ? `<label class="check"><input type="checkbox" name="platform"> Publish to everyone (platform catalog, admin only)</label>` : ''}
    <fieldset><legend>Identity</legend><div class="fgrid">
      ${t('name', 'Name *', id.name, 'required maxlength="80"')}${t('brand', 'Brand', id.brand, 'maxlength="40"')}${t('model', 'Model', id.model, 'maxlength="60"')}${t('sku', 'SKU', id.sku, 'maxlength="40"')}
      ${sel('category', 'Category', CATEGORIES, id.category || 'cabinets')}${sel('roomType', 'Room', roomsTable(), id.roomType || 'kitchen')}${sel('role', 'Works as', ROLES, id.role || '')}
    </div><label class="f">Description<textarea name="description" maxlength="500" rows="2">${esc(id.description || '')}</textarea></label></fieldset>
    <fieldset><legend>Dimensions (${u})</legend><div class="fgrid">
      ${nm('w', `Width *`, unitVal(dim.w, S), 'required min="0"')}${nm('d', `Depth *`, unitVal(dim.d, S), 'required min="0"')}${nm('h', `Height *`, unitVal(dim.h, S), 'required min="0"')}
      ${sel('mount', 'Mounting', MOUNTS, dim.mount || 'wall')}${nm('lift', 'Off the floor', unitVal(dim.lift || '', S), 'min="0"')}
    </div></fieldset>
    <fieldset><legend>Appearance</legend><div class="fgrid">
      <label class="f">Main colour<input name="color" type="color" value="${SAFE_COLOR(look.color || '#d9d4cc')}"></label>
    </div><div class="finishes" id="finishes">${(look.finishes || []).map(finishRow).join('')}</div>
      <button type="button" class="btn small" data-add-finish>+ Add a finish</button>
      <template id="finish-tpl">${finishRow(null)}</template></fieldset>
    <fieldset><legend>Material</legend><div class="fgrid">${t('body', 'Body', mat.body, 'maxlength="60"')}${t('front', 'Front / doors', mat.front, 'maxlength="60"')}${t('top', 'Top', mat.top, 'maxlength="60"')}</div></fieldset>
    <fieldset><legend>Geometry</legend><div class="fgrid">${sel('shape', 'Drawn as', Object.fromEntries(SHAPES.map(s => [s, s])), p?.geometry?.shape || 'cabinet')}</div>
      <p class="muted small">Pick the closest shape. The plan and 3D view draw it at your exact size and colour.</p></fieldset>
    <fieldset><legend>Pricing (USD)</legend><div class="fgrid">${nm('price', 'Price', pr.price, 'min="0"')}${t('priceNote', 'Note', pr.note, 'maxlength="80" placeholder="e.g. each, per metre"')}</div></fieldset>
    <fieldset><legend>Availability</legend><div class="fgrid">${sel('status', 'Status', AVAILABILITY, av.status || 'in-stock')}${nm('lead', 'Lead time (weeks)', av.leadTimeWeeks, 'min="0" max="52" step="1"')}${t('regions', 'Regions (comma separated)', av.regions.join(', '), 'placeholder="e.g. US, CA, TX"')}</div></fieldset>
    <fieldset><legend>Compatibility</legend><div class="needs">${Object.entries(NEEDS).map(([k, v]) => `<label class="check"><input type="checkbox" name="needs" value="${esc(k)}" ${cp.needs.includes(k) ? 'checked' : ''}> ${esc(v)}</label>`).join('')}</div>
      <div class="fgrid">${nm('clearance', `Free space in front (${u})`, unitVal(cp.clearanceFront, S), 'min="0"')}${t('fitsWith', 'Fits with', cp.fitsWith, 'maxlength="200"')}</div></fieldset>
    <fieldset><legend>Documentation</legend><div class="fgrid">${t('sourceUrl', "Maker's page (https://…)", doc.sourceUrl, 'type="url" maxlength="500" placeholder="https://"')}</div>
      <p class="muted small">PDF spec sheets and brochures can be added after the product is saved.</p></fieldset>`;
}

/** Wire the "add a finish" buttons inside a form. */
export function wireForm(form) {
  form.addEventListener('click', e => {
    if (e.target.closest('[data-add-finish]')) {
      const box = form.querySelector('#finishes');
      if (box.children.length >= 8) return;
      box.append(form.querySelector('#finish-tpl').content.cloneNode(true));
    }
    const rm = e.target.closest('[data-remove-finish]');
    if (rm) rm.closest('.finish-row').remove();
  });
}

/** Read the form back into a product, checked with the same rules as the server. Throws ProductError. */
export function readForm(form, S) {
  const f = new FormData(form);
  const v = k => String(f.get(k) ?? '').trim();
  const cm = k => { const x = v(k); if (x === '') return null; const n = Number(x); return Number.isFinite(n) ? (S.units === 'in' ? Math.round(n * 2.54 * 10) / 10 : n) : x; };
  const names = f.getAll('finishName'), colors = f.getAll('finishColor');
  return cleanProduct({
    identity: { name: v('name'), brand: v('brand'), model: v('model'), sku: v('sku'), category: v('category'), roomType: v('roomType'), role: v('role'), description: v('description') },
    dimensions: { w: cm('w'), d: cm('d'), h: cm('h'), lift: cm('lift'), mount: v('mount') },
    appearance: { color: v('color'), finishes: names.map((n, i) => ({ name: String(n).trim(), color: colors[i] })).filter(x => x.name) },
    material: { body: v('body'), front: v('front'), top: v('top') },
    geometry: { shape: v('shape') },
    pricing: { price: v('price') === '' ? null : Number(v('price')), note: v('priceNote') },
    availability: { status: v('status'), leadTimeWeeks: v('lead') === '' ? null : Number(v('lead')), regions: v('regions').split(',').map(s => s.trim()).filter(Boolean) },
    compatibility: { needs: f.getAll('needs').map(String), clearanceFront: cm('clearance'), fitsWith: v('fitsWith') },
    documentation: { sourceUrl: v('sourceUrl') },
  });
}

/** Upload one PDF for a product. */
export async function uploadPdf(productId, file) {
  if (file.size > 10 * 1024 * 1024) throw new Error('PDFs can be up to 10 MB.');
  if (file.type && file.type !== 'application/pdf') throw new Error('Only PDF files can be uploaded.');
  const res = await fetch(`./api/catalog/${encodeURIComponent(productId)}/files`, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/pdf', 'X-MNSS': '1', 'X-File-Name': encodeURIComponent(file.name.slice(0, 200)) },
    body: file,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || 'Upload failed.');
  return data;
}
