// The catalog page: built-in items plus platform products (everyone) and your company's products (when logged in).
import { ROOMS } from './catalog.js';
import { LOGO } from './icons.js';
import { getSettings, size3, money } from './settings.js';
import { fromBuiltIn, CATEGORIES, AVAILABILITY } from './product.js';
import { artFor, detailsHtml } from './product-ui.js';
import { api, esc } from './api.js';

const S = getSettings();
const $ = id => document.getElementById(id);
$('brand').innerHTML = LOGO + '<span class="brand-name">My Next Space Studio</span>';

let all = [];
let room = 'all', brandsOnly = false;

const builtIns = () => Object.entries(ROOMS).flatMap(([k, r]) => r.items.map(i => ({ key: `b:${i.ref}`, ref: i.ref, room: k, product: fromBuiltIn(i, k), files: [], source: 'built-in' })));

async function load() {
  all = builtIns();
  try {
    const { products } = await api('GET', '/api/catalog');
    all.push(...products.map(p => ({ key: p.id, ref: p.ref, room: p.product.identity.roomType, product: p.product, files: p.files, source: p.scope })));
  } catch { /* the built-in catalog still works offline */ }
  const brands = [...new Set(all.map(x => x.product.identity.brand).filter(Boolean))].sort();
  $('brand-filter').innerHTML = '<option value="">All brands</option>' + brands.map(b => `<option>${esc(b)}</option>`).join('');
  render();
}

$('filters').innerHTML = [['all', 'Everything'], ...Object.entries(ROOMS).map(([k, r]) => [k, r.label])]
  .map(([k, l]) => `<button class="chip" data-room="${esc(k)}" aria-pressed="${k === 'all'}">${esc(l)}</button>`).join('');
$('cat-filter').innerHTML = '<option value="">All categories</option>' + Object.entries(CATEGORIES).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');
$('avail-filter').innerHTML = '<option value="">Any availability</option>' + Object.entries(AVAILABILITY).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');
$('filters').addEventListener('click', e => {
  const b = e.target.closest('[data-room]'); if (!b) return;
  room = b.dataset.room;
  for (const x of $('filters').children) x.setAttribute('aria-pressed', String(x === b));
  render();
});
$('brands-only').onclick = e => { brandsOnly = !brandsOnly; e.currentTarget.setAttribute('aria-pressed', String(brandsOnly)); render(); };
for (const id of ['q', 'cat-filter', 'brand-filter', 'avail-filter', 'max-price']) $(id).addEventListener('input', render);

function render() {
  const q = $('q').value.trim().toLowerCase();
  const cat = $('cat-filter').value, brand = $('brand-filter').value, avail = $('avail-filter').value;
  const max = Number($('max-price').value) || 0;
  const list = all.filter(x => {
    const p = x.product, id = p.identity;
    if (room !== 'all' && x.room !== room) return false;
    if (brandsOnly && !id.brand) return false;
    if (cat && id.category !== cat) return false;
    if (brand && id.brand !== brand) return false;
    if (avail && p.availability.status !== avail) return false;
    if (max && (p.pricing.price == null || p.pricing.price > max)) return false;
    return !q || `${id.name} ${id.brand} ${id.model} ${id.sku} ${id.description} ${p.material.body} ${p.material.front} ${ROOMS[x.room]?.label}`.toLowerCase().includes(q);
  });
  list.sort((a, b) => (b.source !== 'built-in') - (a.source !== 'built-in') || (b.product.identity.brand ? 1 : 0) - (a.product.identity.brand ? 1 : 0));
  $('count').textContent = `${list.length} product${list.length === 1 ? '' : 's'}`;
  $('grid').innerHTML = list.map(x => {
    const p = x.product, id = p.identity;
    const badge = x.source === 'company' ? 'Your catalog' : id.brand;
    return `
    <article class="product" data-key="${esc(x.key)}" tabindex="0" role="button" aria-label="${esc(id.name)}: see details">
      <div class="art">${badge ? `<span class="badge">${esc(badge)}</span>` : ''}${artFor(p)}</div>
      <div class="info">
        <span class="brand-line">${esc(id.brand ? [id.brand, id.model].filter(Boolean).join(' · ') : ROOMS[x.room]?.label)}</span>
        <h3>${esc(id.name)}</h3>
        <span class="dims">${esc(size3(p.dimensions.w, p.dimensions.d, p.dimensions.h, S))}${p.availability.status !== 'in-stock' ? ` · ${esc(AVAILABILITY[p.availability.status])}` : ''}</span>
        <div class="row2">
          ${p.pricing.price != null ? `<span class="price">${esc(money(p.pricing.price, S))}</span>` : `<span class="src">See details</span>`}
          <a class="btn small primary" href="./planner?room=${encodeURIComponent(x.room)}&add=${encodeURIComponent(x.ref)}">Add to a design</a>
        </div>
      </div>
    </article>`;
  }).join('') || '<p class="muted">Nothing matches. Try another word or clear a filter.</p>';
}

function open(key) {
  const x = all.find(i => i.key === key);
  if (!x) return;
  $('pd-title').textContent = x.product.identity.name;
  $('pd-sub').textContent = x.source === 'company' ? 'From your catalog' : x.source === 'platform' ? 'From the My Next Space catalog' : x.product.identity.brand ? "Size from the maker's published specs" : 'Built-in item';
  $('pd-art').innerHTML = artFor(x.product);
  $('pd-body').innerHTML = detailsHtml(x.product, x.files, S);
  $('pd-add').href = `./planner?room=${encodeURIComponent(x.room)}&add=${encodeURIComponent(x.ref)}`;
  $('product-dialog').showModal();
}
$('grid').addEventListener('click', e => {
  if (e.target.closest('a')) return;
  const card = e.target.closest('[data-key]'); if (card) open(card.dataset.key);
});
$('grid').addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-key]')) { e.preventDefault(); open(e.target.dataset.key); }
});
$('pd-close').onclick = () => $('product-dialog').close();

load();
