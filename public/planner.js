import { ROOMS, FLOORS, itemsFor } from './catalog.js';
import { grouped } from './groups.js';
import { newDesign, addItem, place, rotate, checks, estimate, spec, invalid, uid } from './design.js';
import { createPlan } from './plan2d.js';
import { LOGO } from './icons.js';
import * as store from './storage.js';
import { getSettings, len, size3, money as fmtMoney, toUnit, fromUnit } from './settings.js';
import { generate, EXAMPLES } from './jay.js';
import { snapItem, applyFix, autoFix } from './fit.js';
import { fixOptions } from './fixes.js';
import { toItem } from './product.js';
import { FINISHES, SLOTS, EXTRAS, finishMenu } from './materials.js';
import { electricalPlan, electricalCsv } from './electrical.js';
import { api, whoAmI } from './api.js';

const S = getSettings();

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => fmtMoney(n, S);

$('brand').innerHTML = LOGO;
if (S.units === 'in') $('unit-note').textContent = 'All sizes in inches. Change units in Settings.';

// ---------- State ----------
const params = new URLSearchParams(location.search);
let designId = params.get('id');
const projectId = params.get('project');
let projectVersion = 0;
let autosaveTimer = null;
let design;
let selected = null;
let dirty = false;
let lastProblems = new Set();
let lastChecks = [];
let guides = [];
let showElectric = false;
const L = n => len(n, S);
const past = [], future = [];

function snapshot() { return JSON.stringify(design); }
function commit(before) {
  if (before === snapshot()) return;
  past.push(before); if (past.length > 100) past.shift();
  future.length = 0;
  markDirty();
}
function markDirty() {
  dirty = true;
  if (projectId) {
    $('save-state').textContent = 'Saving soon…';
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => save(), 2500);
  } else {
    if (S.autosave) store.saveDraft(designId || 'new-' + design.roomType, design);
    $('save-state').textContent = 'Unsaved changes';
  }
  renderAll();
}

// ---------- Views ----------
// Smart snapping first (edges, corners, cabinets below); the plain grid only when nothing is close.
function snap(it) {
  if (!it) return;
  const r = snapItem(design, it, it.x, it.y);
  guides = r.guides;
  if (!r.snapped && S.snap) place(design, it, Math.round(it.x / S.snap) * S.snap, Math.round(it.y / S.snap) * S.snap);
}
const plan = createPlan($('plan'), {
  labels: S.labels,
  units: S.units,
  onSelect: id => select(id),
  onMove: it => { snap(it); renderAll({ quick: true }); },
  onMoveEnd: endDrag,
});
let dragStart = null;
function endDrag() {
  guides = [];
  const changed = dragStart !== null && dragStart !== snapshot();
  commit(dragStart); dragStart = null;
  if (!changed) renderAll({ quick: true });
}
$('plan').addEventListener('pointerdown', () => { dragStart = snapshot(); }, true);

let view = null;
import('./view3d.js').then(m => {
  view = m.createView($('view3d'), {
    onSelect: id => select(id),
    onMove: it => { snap(it); renderAll({ quick: true }); },
    onMoveEnd: endDrag,
  });
  $('view3d').addEventListener('pointerdown', () => { dragStart = snapshot(); }, true);
  view.setQuality(S.quality);
  view.setLighting(S.lighting);
  renderAll();
}).catch(err => {
  console.error(err);
  $('view3d').insertAdjacentHTML('beforeend', '<p class="empty-hint">3D needs WebGL, which this browser has switched off.</p>');
});

function select(id) {
  selected = id;
  renderAll();
}

function renderAll({ quick = false } = {}) {
  if (!design) return;
  const list = checks(design, L);
  lastChecks = list;
  lastProblems = new Set(list.filter(c => c.level === 'problem').flatMap(c => c.items));
  const elec = showElectric ? electricalPlan(design) : null;
  plan.render(design, selected, lastProblems, guides, elec);
  if (elec && !quick) renderElectric(elec);
  view?.render(design, selected);
  $('empty-hint').hidden = design.items.length > 0;
  if (quick) return;
  renderSelected();
  renderChecks(list);
  renderCounts(list);
  renderEstimate();
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
  document.title = `${design.name} · My Next Space Studio`;
}

// Products from the server (your company's own and the platform catalog), for the room being designed.
let customProducts = [];
async function loadCustomProducts() {
  try {
    const { products } = await api('GET', `/api/catalog?room=${encodeURIComponent(design.roomType)}`);
    customProducts = products.filter(p => p.product.identity.roomType === design.roomType);
  } catch { customProducts = []; }
  renderCatalog();
}
const customItem = p => toItem(p.ref, p.product);

// "Add" in three steps: 1. what kind of thing, 2. which one, 3. wood or finish. Search sits underneath for people
// who already know the name. Everything is built from the catalog, so new items find their group by themselves.
let pickGroup = '', pickRef = '';
function catalogEntries() {
  return [
    ...customProducts.filter(p => p.scope === 'company').map(p => ({ item: customItem(p), source: 'company' })),
    ...customProducts.filter(p => p.scope === 'platform').map(p => ({ item: customItem(p), source: 'platform' })),
    ...itemsFor(design.roomType).map(item => ({ item })),
  ];
}
function renderCatalog() {
  const groups = grouped(catalogEntries(), design.roomType);
  if (!groups.some(([g]) => g === pickGroup)) pickGroup = groups.find(([g]) => g !== 'Your catalog' && g !== 'My Next Space catalog')?.[0] || groups[0]?.[0] || '';
  $('pick-group').innerHTML = groups.map(([g, list]) => `<option value="${esc(g)}" ${g === pickGroup ? 'selected' : ''}>${esc(g)} (${list.length})</option>`).join('');
  const list = groups.find(([g]) => g === pickGroup)?.[1] || [];
  if (!list.some(i => i.ref === pickRef)) pickRef = list[0]?.ref || '';
  $('pick-item').innerHTML = list.map(i => `<option value="${esc(i.ref)}" ${i.ref === pickRef ? 'selected' : ''}>${esc(i.name)}${i.price ? ` · ${money(i.price)}` : ''}</option>`).join('');
  const it = list.find(i => i.ref === pickRef);
  const finishable = it && !it.structure;
  $('pick-finish-step').hidden = !finishable;
  if (finishable && !$('pick-finish').options.length) $('pick-finish').innerHTML = menuHtml(finishMenu(), '', 'Same as the room style');
  const pf = FINISHES[$('pick-finish').value];
  const swatch = pf && !pf.tint ? pf.color : it?.color;
  $('pick-card').innerHTML = it ? `<span class="swatch" style="background:${esc(swatch || '#fff')}"></span>
    <span><span class="nm">${esc(it.name)}</span><br><span class="sz">${size3(it.w, it.d, it.h, S)}${it.lift ? ` · ${len(it.lift, S)} off the floor` : ''}${it.price ? ` · ${money(it.price)}` : it.brand ? ` · ${esc(it.brand)}` : ''}</span>
    ${it.note ? `<br><span class="sz">${esc(it.note)}</span>` : ''}</span>` : '<span class="muted">Nothing to add in this room yet.</span>';
  $('pick-add').disabled = !it;

  const q = $('search').value.trim().toLowerCase();
  if (!q) { $('catalog').innerHTML = ''; return; }
  const hits = catalogEntries().filter(e => e.item.name.toLowerCase().includes(q)).slice(0, 40);
  $('catalog').innerHTML = hits.map(({ item: i }) => `
    <button type="button" data-ref="${esc(i.ref)}">
      <span class="swatch" style="background:${esc(i.color)}"></span>
      <span><span class="nm">${esc(i.name)}</span><br><span class="sz">${size3(i.w, i.d, i.h, S)}</span></span>
      <span class="pr">${i.price ? money(i.price) : i.brand ? esc(i.brand) : ''}</span>
    </button>`).join('') || '<p class="muted">Nothing matches that search.</p>';
}
$('pick-group').addEventListener('change', e => { pickGroup = e.target.value; pickRef = ''; renderCatalog(); });
$('pick-item').addEventListener('change', e => { pickRef = e.target.value; renderCatalog(); });
$('pick-finish').addEventListener('change', () => renderCatalog());
$('pick-add').addEventListener('click', () => {
  if (!pickRef) return;
  const f = $('pick-finish-step').hidden ? '' : $('pick-finish').value;
  addFromCatalog(pickRef, Object.prototype.hasOwnProperty.call(FINISHES, f) ? f : '');
  toast('Added. Drag it on the plan to place it, or press R to turn it.');
});

// Left-hand tabs: Add, Room, Style. Arrow keys move between tabs, as screen readers expect.
const ptabs = [...document.querySelectorAll('[data-ptab]')];
function showTab(name) {
  for (const t of ptabs) {
    const on = t.dataset.ptab === name;
    t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
    $(`pane-${t.dataset.ptab}`).hidden = !on;
  }
}
for (const t of ptabs) {
  t.addEventListener('click', () => showTab(t.dataset.ptab));
  t.addEventListener('keydown', e => {
    const i = ptabs.indexOf(t), n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!n) return;
    const next = ptabs[(i + n + ptabs.length) % ptabs.length]; showTab(next.dataset.ptab); next.focus();
  });
}

function renderSelected() {
  const it = design.items.find(i => i.uid === selected);
  if (!it) {
    $('selected').innerHTML = `<h2>Selected</h2><p class="muted">Click an item on the plan or in 3D to change it.</p>`;
    return;
  }
  const s = spec(design, it);
  $('selected').innerHTML = `
    <h2>Selected</h2>
    <p class="title">${esc(s.name)}</p>
    ${s.brand ? `<p class="meta" style="margin:0">${esc(s.note || '')} <a href="${esc(s.source)}" target="_blank" rel="noopener">Maker's page ↗</a></p>` : ''}
    <p class="meta">${size3(s.w, s.d, s.h, S)}${s.lift ? ` · ${len(s.lift, S)} off the floor` : ''}${s.price ? ` · ${money(s.price)}` : ''}</p>
    <div class="row">
      <label class="field">From left<input id="sel-x" type="number" step="any" value="${toUnit(it.x, S)}"></label>
      <label class="field">From back<input id="sel-y" type="number" step="any" value="${toUnit(it.y, S)}"></label>
      ${s.structure ? '' : `<label class="field">Colour<input id="sel-color" type="color" value="${esc(it.color || s.color)}"></label>`}
    </div>
    ${s.structure ? '' : `<label class="field" style="margin-top:8px">Finish<select id="sel-finish">${menuHtml(finishMenu(), it.finish || '', 'Default for this item')}</select></label>
    <p class="meta" id="sel-finish-note" style="margin:4px 0 0">${it.finish && !FINISHES[it.finish]?.tint ? 'This finish has its own colour.' : 'Paint, ceramic and fabric use the colour above.'}</p>`}
    <div class="actions">
      ${view?.canOpen(it.uid) ? `<button class="btn small" id="sel-open" aria-pressed="${view.isOpen(it.uid)}">${view.isOpen(it.uid) ? 'Close doors' : 'Open doors'}</button>` : ''}
      <button class="btn small" id="sel-rotate">Turn <kbd>R</kbd></button>
      <button class="btn small" id="sel-copy">Copy</button>
      <button class="btn small danger" id="sel-delete">Remove</button>
    </div>`;
  const move = () => { const before = snapshot(); place(design, it, fromUnit(Number($('sel-x').value), S), fromUnit(Number($('sel-y').value), S)); commit(before); };
  $('sel-x').addEventListener('change', move);
  $('sel-y').addEventListener('change', move);
  $('sel-color')?.addEventListener('change', e => { const before = snapshot(); it.color = e.target.value; commit(before); });
  $('sel-finish')?.addEventListener('change', e => { const before = snapshot(); if (e.target.value) it.finish = e.target.value; else delete it.finish; commit(before); });
  $('sel-rotate').onclick = () => turnSelected();
  if ($('sel-open')) $('sel-open').onclick = () => { view.setOpen(it.uid, !view.isOpen(it.uid)); renderSelected(); };
  $('sel-copy').onclick = () => copySelected();
  $('sel-delete').onclick = () => deleteSelected();
}

function renderChecks(list) {
  const autos = list.filter(c => c.fix?.auto).length;
  $('fix-all').hidden = !autos;
  $('fix-all').textContent = `Tidy up (${autos})`;
  if (!design.items.length) { $('checks').innerHTML = '<li class="tip"><span class="dot"></span><span>Add some furniture and checks will appear here.</span></li>'; return; }
  $('checks').innerHTML = list.map((c, i) => `<li class="${c.level}" ${c.items.length ? `data-items="${esc(c.items.join(','))}" tabindex="0" title="Show on the plan"` : ''}><span class="dot"></span><span>${esc(c.text)}${c.fix ? `<br><button type="button" class="btn small fix" data-fix="${i}">${esc(c.fix.label)}</button>` : ''}${c.level === 'problem' ? `<span class="options" data-options="${i}"><span class="meta">Finding options…</span></span>` : ''}</span></li>`).join('');
  scheduleOptions(list);
}
function renderCounts(list) {
  const p = list.filter(c => c.level === 'problem').length;
  $('checks-count').textContent = p ? `${p} to fix` : design.items.length ? 'all good' : '';
  $('checks-count').dataset.level = p ? 'problem' : 'good';
}
// Options for problems are worked out just after the list shows (trying fixes takes a moment), and only for
// the design as it is now: if it changes in between, the old answer is thrown away.
let optionsTimer = null, lastOptions = [];
// The search runs in a background worker (fix-worker.js) so the page stays smooth. If a browser can't run one,
// it falls back to working here, one problem at a time between frames.
let fixWorker = null, optionsJob = 0;
try {
  fixWorker = new Worker('./fix-worker.js', { type: 'module' });
  fixWorker.onerror = () => { fixWorker = null; };
} catch { fixWorker = null; }
function showOptions(list, byText) {
  lastOptions = list.map(c => (c.level === 'problem' ? byText.get(c.text) || [] : []));
  list.forEach((c, i) => {
    const box = $('checks').querySelector(`[data-options="${i}"]`);
    if (!box) return;
    const opts = lastOptions[i];
    box.innerHTML = opts.length
      ? `<span class="meta">Options:</span>` + opts.map((o, j) => `<button type="button" class="btn small fix" data-opt="${i}:${j}">${esc(o.label)}</button>`).join('')
      : `<span class="meta">No automatic fix: move or remove one of these by hand.</span>`;
  });
}
function scheduleOptions(list) {
  clearTimeout(optionsTimer);
  const job = ++optionsJob;
  lastOptions = [];
  if (!list.some(c => c.level === 'problem')) return;
  optionsTimer = setTimeout(() => {
    if (job !== optionsJob) return;
    if (fixWorker) {
      fixWorker.onmessage = ({ data }) => {
        if (data?.id !== job || job !== optionsJob || !Array.isArray(data.options)) return;
        showOptions(list, new Map(data.options));
      };
      fixWorker.postMessage({ id: job, design: JSON.parse(snapshot()), settings: { units: S.units } });
      return;
    }
    const probs = list.filter(c => c.level === 'problem'), byText = new Map();
    let n = 0;
    const step = () => {
      if (job !== optionsJob) return;
      const c = probs[n]; if (!c) return showOptions(list, byText);
      byText.set(c.text, fixOptions(design, c, L, n++));
      setTimeout(step, 0);
    };
    step();
  }, 120);
}
$('checks').addEventListener('click', e => {
  const opt = e.target.closest('button[data-opt]');
  if (opt) {
    const [i, j] = opt.dataset.opt.split(':').map(Number);
    const o = lastOptions[i]?.[j];
    if (!o) return;
    const before = snapshot();
    applyFix(design, { ops: o.ops });
    commit(before);
    toast(`Done: ${o.label.toLowerCase()}. Press Ctrl+Z to undo.`);
    return;
  }
  const btn = e.target.closest('button[data-fix]');
  if (btn) {
    const c = lastChecks[Number(btn.dataset.fix)];
    if (!c?.fix) return;
    const before = snapshot();
    applyFix(design, c.fix);
    commit(before);
    toast(`Done: ${c.fix.label.toLowerCase()}. Press Ctrl+Z to undo.`);
    return;
  }
  const li = e.target.closest('li[data-items]');
  if (li) select(li.dataset.items.split(',')[0]);
});
$('checks').addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('li[data-items]')) { e.preventDefault(); select(e.target.dataset.items.split(',')[0]); }
});
$('fix-all').addEventListener('click', () => {
  const before = snapshot();
  const n = autoFix(design, L);
  commit(before);
  toast(n ? `Tidied ${n} thing${n === 1 ? '' : 's'}. Press Ctrl+Z to undo.` : 'Nothing to tidy.');
});

function renderEstimate() {
  const est = estimate(design);
  $('est-total').textContent = est.lines.length ? money(est.total) : '';
  if (!est.lines.length && !est.branded.length) { $('estimate').innerHTML = '<p class="muted">Nothing priced yet.</p>'; return; }
  $('estimate').innerHTML = `<table><tbody>
    ${est.lines.map(l => `<tr><td>${l.qty} × ${esc(l.name)}</td><td>${money(l.total)}</td></tr>`).join('')}
    <tr class="total"><td>Total</td><td>${money(est.total)}</td></tr></tbody></table>
    ${est.branded.length ? `<p class="note">Plus ${est.branded.map(b => `<a href="${esc(b.source)}" target="_blank" rel="noopener">${esc(b.name)}</a>`).join(', ')}: check the maker for today's price.</p>` : ''}`;
}

// ---------- Actions ----------
function addFromCatalog(ref, finish = '') {
  const before = snapshot();
  const custom = customProducts.find(p => p.ref === ref);
  if (custom) design.products = { ...(design.products || {}), [ref]: custom.product }; // the design keeps its own copy
  let it;
  try { it = addItem(design, ref); } catch { toast('That item is not available in this room.'); return; }
  if (finish) it.finish = finish;
  selected = it.uid;
  commit(before);
}
function turnSelected() {
  const it = design.items.find(i => i.uid === selected); if (!it) return;
  const before = snapshot(); rotate(design, it); commit(before);
}
function copySelected() {
  const it = design.items.find(i => i.uid === selected); if (!it) return;
  const before = snapshot();
  const copy = { ...it, uid: uid() };
  const s = spec(design, it);
  design.items.push(copy);
  const step = (it.rot === 90 || it.rot === 270) ? [0, s.w] : [s.w, 0];
  place(design, copy, it.x + step[0], it.y + step[1]);
  selected = copy.uid;
  commit(before);
}
function deleteSelected() {
  const i = design.items.findIndex(x => x.uid === selected); if (i < 0) return;
  const before = snapshot(); design.items.splice(i, 1); selected = null; commit(before);
}
function nudge(dx, dy) {
  const it = design.items.find(i => i.uid === selected); if (!it) return;
  const before = snapshot(); place(design, it, it.x + dx, it.y + dy); commit(before);
}
function undo() { if (!past.length) return; future.push(snapshot()); design = JSON.parse(past.pop()); afterLoad(); markDirty(); }
function redo() { if (!future.length) return; past.push(snapshot()); design = JSON.parse(future.pop()); afterLoad(); markDirty(); }

$('catalog').addEventListener('click', e => { const b = e.target.closest('button[data-ref]'); if (b) addFromCatalog(b.dataset.ref); });
$('search').addEventListener('input', renderCatalog);
$('undo').onclick = undo;
$('redo').onclick = redo;

document.addEventListener('keydown', e => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
  if (!typing && (e.key === 'j' || e.key === 'J') && !e.ctrlKey && !e.metaKey) { e.preventDefault(); openJay(); return; }
  if (typing || !selected) return;
  const step = e.shiftKey ? 10 : 1;
  const keys = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (keys[e.key]) { e.preventDefault(); nudge(...keys[e.key]); }
  else if (e.key === 'r' || e.key === 'R') turnSelected();
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
  else if (e.key === 'Escape') select(null);
});

// Room settings
function roomInputs() {
  $('room-w').value = toUnit(design.room.w, S); $('room-d').value = toUnit(design.room.d, S); $('room-h').value = toUnit(design.room.h, S);
  $('wall-color').value = design.wallColor || '#f3efe7';
  $('floor').value = design.floor;
}
$('floor').innerHTML = Object.entries(FLOORS).map(([k, f]) => `<option value="${k}">${esc(f.label)}</option>`).join('');
for (const [id, key] of [['room-w', 'w'], ['room-d', 'd'], ['room-h', 'h']]) {
  $(id).addEventListener('change', e => {
    const v = fromUnit(Number(e.target.value), S);
    const lo = key === 'h' ? 200 : 100, hi = key === 'h' ? 600 : 2000;
    if (!Number.isFinite(v) || v < lo || v > hi) { toast(`Use a size between ${len(lo, S)} and ${len(hi, S)}.`); roomInputs(); return; }
    const before = snapshot();
    design.room[key] = v;
    for (const it of design.items) place(design, it, it.x, it.y);
    commit(before);
  });
}
$('wall-color').addEventListener('change', e => { const b = snapshot(); design.wallColor = e.target.value; commit(b); });
$('floor').addEventListener('change', e => { const b = snapshot(); design.floor = e.target.value; commit(b); });
// Room-wide finishes: worktop, handles and taps, appliances.
const menuHtml = (menu, cur, auto) => `<option value="">${esc(auto)}</option>` + Object.entries(menu).map(([g, list]) => `<optgroup label="${esc(g)}">${list.map(([id, label]) => `<option value="${esc(id)}" ${id === cur ? 'selected' : ''}>${esc(label)}</option>`).join('')}</optgroup>`).join('');
function renderFinishSlots() {
  const ex = design.extras || {};
  // Backsplash and appliance finishes only mean something in a kitchen.
  for (const slot of ['backsplash', 'appliances']) $(`fin-${slot}`).closest('label').hidden = design.roomType !== 'kitchen';
  $('fin-worktop').closest('label').firstChild.textContent = design.roomType === 'bathroom' ? 'Vanity top' : 'Worktop';
  $('extras').hidden = design.roomType !== 'kitchen';
  $('extras').innerHTML = '<legend>Extras (optional)</legend>' + Object.entries(EXTRAS).map(([k, label]) => `<label class="check"><input type="checkbox" data-extra="${esc(k)}" ${ex[k] ? 'checked' : ''}> ${esc(label)}</label>`).join('');
  const f = design.finishes || {};
  for (const [slot, def] of Object.entries(SLOTS)) {
    const el = $(`fin-${slot}`);
    const auto = slot === 'appliances' ? 'As each item' : `Default (${FINISHES[def.default].label.toLowerCase()})`;
    el.innerHTML = menuHtml(finishMenu(def), f[slot] || '', auto);
    el.value = f[slot] || '';
  }
}
$('extras').addEventListener('change', e => {
  const k = e.target.dataset.extra;
  if (!k || !Object.prototype.hasOwnProperty.call(EXTRAS, k)) return;
  const b = snapshot();
  const next = { ...(design.extras || {}), [k]: e.target.checked };
  for (const key of Object.keys(next)) if (!next[key]) delete next[key];
  design.extras = Object.keys(next).length ? next : undefined;
  commit(b);
});
for (const slot of Object.keys(SLOTS)) {
  $(`fin-${slot}`).addEventListener('change', e => {
    const b = snapshot();
    const next = { ...(design.finishes || {}), [slot]: e.target.value || undefined };
    for (const k of Object.keys(next)) if (!next[k]) delete next[k];
    design.finishes = Object.keys(next).length ? next : undefined;
    commit(b);
  });
}
$('name').addEventListener('change', e => { const b = snapshot(); design.name = e.target.value.trim().slice(0, 80) || 'Untitled design'; e.target.value = design.name; commit(b); });

// View mode
document.querySelector('.view-tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-mode]'); if (!b) return;
  document.querySelectorAll('.view-tabs button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  $('views').dataset.mode = b.dataset.mode;
  requestAnimationFrame(() => view?.resize());
});

// ---------- Saving and sharing ----------
let saving = null;
async function saveProject(label) {
  if (saving) { await saving.catch(() => {}); }
  const problem = invalid(design);
  if (problem) { toast(problem); return false; }
  clearTimeout(autosaveTimer);
  $('save-state').textContent = 'Saving…';
  saving = api('PUT', `/api/projects/${encodeURIComponent(projectId)}`, { design, version: projectVersion, label });
  try {
    const r = await saving;
    projectVersion = r.version; dirty = false;
    $('save-state').textContent = `Saved · ${new Date(r.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    return true;
  } catch (err) {
    $('save-state').textContent = 'Not saved';
    if (err.status === 409) {
      if (confirm('A teammate saved this project while you were working. Load their version? (Your last changes here will be lost; press Cancel to keep working and copy what you need first.)')) location.reload();
    } else if (err.status === 401) {
      toast('You were logged out. Log in again to keep saving.');
    } else toast(err.message);
    return false;
  } finally { saving = null; }
}

async function save() {
  if (projectId) return saveProject();
  const problem = invalid(design);
  if (problem) { toast(problem); return false; }
  $('save').disabled = true;
  $('save-state').textContent = 'Saving…';
  try {
    const key = designId && store.editKey(designId);
    let res, body;
    if (designId && key) {
      res = await fetch(`./api/designs/${designId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Edit-Key': key }, body: JSON.stringify(design) });
      body = await res.json();
    } else {
      res = await fetch('./api/designs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(design) });
      body = await res.json();
      if (res.ok) {
        store.clearDraft(designId || 'new-' + design.roomType);
        if (designId) toast('Saved as your own copy.');
        designId = body.id;
        store.rememberKey(body.id, body.key);
        history.replaceState(null, '', `?id=${body.id}`);
      }
    }
    if (!res.ok) throw new Error(body.error || 'Could not save.');
    store.clearDraft(designId);
    store.rememberRecent({ id: designId, name: design.name, roomType: design.roomType, updated: body.updated });
    dirty = false;
    $('save-state').textContent = 'Saved';
    return true;
  } catch (err) {
    $('save-state').textContent = 'Not saved';
    toast(err.message || 'Could not save. Check your connection.');
    return false;
  } finally {
    $('save').disabled = false;
  }
}
$('save').onclick = save;

$('share').onclick = async () => {
  if (projectId) {
    // Projects stay private to the team; sharing makes a view-only snapshot link for the customer.
    try {
      const r = await api('POST', '/api/designs', design);
      const url = `${location.origin}${location.pathname}?id=${r.id}`;
      try { await navigator.clipboard.writeText(url); toast('View-only link copied. It shows the design as it is now.'); }
      catch { prompt('Copy this view-only link:', url); }
    } catch (err) { toast(err.message); }
    return;
  }
  if ((!designId || dirty) && !(await save())) return;
  const url = `${location.origin}${location.pathname}?id=${designId}`;
  try { await navigator.clipboard.writeText(url); toast('Link copied. Anyone with it can view this design.'); }
  catch { prompt('Copy this link:', url); }
};

// ---------- Photo: quick snapshot, or a real-light (path-traced) photo made on this device ----------
const photoDlg = $('photo-dialog');
let photoUrl = '';
const photoName = () => `${design.name.replace(/[^\w\- ]+/g, '').trim() || 'my-next-space-studio'}`;
function photoReset() {
  photoUrl = '';
  $('photo-choices').hidden = false; $('photo-setup').hidden = false; $('photo-stage').hidden = true;
  $('photo-keep').hidden = true; $('photo-download').hidden = true;
  $('photo-close').textContent = 'Close';
  $('photo-fill').style.width = '0%'; $('photo-bar').setAttribute('aria-valuenow', '0');
  $('photo-img').removeAttribute('src');
  photoVersions = null; $('photo-clean-box').hidden = true;
}
// The finished photo can come in up to three versions (AI clean-up, gentle clean-up, as traced): the person picks.
let photoVersions = null;
const CLEAN_LABELS = { ai: 'AI clean-up (sharpest)', gentle: 'Gentle clean-up', raw: 'None (as traced, grainy)' };
$('photo-clean').addEventListener('change', e => {
  const v = photoVersions?.[e.target.value];
  if (typeof v === 'string' && v.startsWith('data:image/')) { photoUrl = v; $('photo-img').src = v; }
});
const ANGLE_IDS = /^(current|door|corner[1-4])$/;
const photoAngle = () => (ANGLE_IDS.test($('photo-angle').value) ? $('photo-angle').value : 'current');
function showAnglePreview() {
  if (!view || view.isPhotoing()) return;
  const url = view.previewAngle(photoAngle(), $('photo-staging').checked);
  $('photo-stage').hidden = !url;
  if (url) { $('photo-img').src = url; $('photo-status').textContent = 'Quick look at this camera. Press Real-light photo to make it real.'; $('photo-fill').style.width = '0%'; }
}
$('picture').onclick = () => {
  if (!view) { toast('3D is not ready yet.'); return; }
  photoReset();
  const angles = view.photoAngles();
  $('photo-angle').replaceChildren(new Option('As I see it now (3D view)', 'current'), ...angles.map(a => new Option(`${a.label} (eye level)`, a.id)));
  if (angles.length) $('photo-angle').value = angles[0].id;
  photoDlg.showModal();
  showAnglePreview();
};
$('photo-angle').addEventListener('change', showAnglePreview);
$('photo-staging').addEventListener('change', showAnglePreview);
$('photo-quick').onclick = () => {
  photoUrl = photoAngle() === 'current' ? view.snapshot() : view.previewAngle(photoAngle(), $('photo-staging').checked);
  $('photo-choices').hidden = true; $('photo-setup').hidden = true; $('photo-stage').hidden = false;
  $('photo-img').src = photoUrl; $('photo-status').textContent = 'Quick picture ready.';
  $('photo-fill').style.width = '100%';
  $('photo-download').hidden = false;
};
$('photo-real').onclick = async () => {
  $('photo-choices').hidden = true; $('photo-setup').hidden = true; $('photo-stage').hidden = false;
  $('photo-keep').hidden = false; $('photo-close').textContent = 'Stop';
  $('photo-status').textContent = 'Loading the light engine…';
  const t0 = performance.now();
  try {
    photoUrl = await view.photo({
      samples: S.quality === 'low' ? 150 : 400,
      angle: photoAngle(),
      staging: $('photo-staging').checked,
      onProgress: (p) => {
        const pct = Math.round(p * 100);
        $('photo-fill').style.width = `${pct}%`; $('photo-bar').setAttribute('aria-valuenow', String(pct));
        const secs = Math.round((performance.now() - t0) / 1000);
        $('photo-status').textContent = `Tracing real light… ${pct}% (${secs} s). It gets sharper as it goes; press “Use it now” any time.`;
      },
      onPreview: (url) => { $('photo-img').src = url; },
      onStage: (text) => { $('photo-status').textContent = text; },
      onVersions: (v) => {
        photoVersions = v && typeof v === 'object' ? v : null;
        const keys = ['ai', 'gentle', 'raw'].filter(k => typeof photoVersions?.[k] === 'string');
        $('photo-clean').replaceChildren(...keys.map(k => new Option(CLEAN_LABELS[k], k)));
        $('photo-clean-box').hidden = keys.length < 2;
      },
    });
    $('photo-img').src = photoUrl;
    if (photoVersions) $('photo-clean').value = Object.keys(photoVersions).find(k => photoVersions[k] === photoUrl) || 'gentle';
    $('photo-fill').style.width = '100%';
    $('photo-status').textContent = 'Your photo is ready.';
    $('photo-keep').hidden = true; $('photo-download').hidden = false; $('photo-close').textContent = 'Close';
  } catch (err) {
    $('photo-keep').hidden = true; $('photo-close').textContent = 'Close';
    $('photo-status').textContent = err.cancelled ? 'Stopped. Nothing was saved.' : err.message;
  }
};
$('photo-keep').onclick = () => view?.finishPhoto();
$('photo-close').onclick = () => { if (view?.isPhotoing()) { view.stopPhoto(); return; } photoDlg.close(); };
photoDlg.addEventListener('cancel', () => view?.stopPhoto());
photoDlg.addEventListener('close', () => view?.stopPhoto());
$('photo-download').onclick = () => {
  if (!photoUrl.startsWith('data:image/')) return;
  const a = document.createElement('a');
  a.href = photoUrl;
  a.download = `${photoName()} photo.png`;
  a.click();
};

window.addEventListener('beforeunload', e => {
  if (projectId && dirty) { saveProject(); }
  if (dirty && S.warnOnLeave) { e.preventDefault(); e.returnValue = ''; }
});

// ---------- Restore points (projects only) ----------
$('restore').onclick = async () => {
  try {
    if (dirty) await saveProject();
    const { versions } = await api('GET', `/api/projects/${encodeURIComponent(projectId)}/versions`);
    $('restore-list').innerHTML = versions.map(v => `<li><button class="btn small" data-v="${v.version}" ${v.version === projectVersion ? 'disabled' : ''}>${v.version === projectVersion ? 'Current' : 'Restore'}</button>
      <span><strong>Version ${v.version}</strong>${v.label ? ` · ${esc(v.label)}` : ''}<br><small class="muted">${new Date(v.saved_at).toLocaleString()} · ${esc(v.saved_by)}</small></span></li>`).join('');
    $('restore-dialog').showModal();
  } catch (err) { toast(err.message); }
};
$('restore-list').addEventListener('click', async e => {
  const b = e.target.closest('[data-v]'); if (!b) return;
  try {
    const r = await api('POST', `/api/projects/${encodeURIComponent(projectId)}/restore`, { version: Number(b.dataset.v) });
    const p = await api('GET', `/api/projects/${encodeURIComponent(projectId)}`);
    past.push(snapshot()); future.length = 0;
    design = p.design; projectVersion = r.version; dirty = false; selected = null;
    afterLoad(); renderAll(); view?.resetCamera();
    $('restore-dialog').close();
    $('save-state').textContent = `Restored version ${b.dataset.v}`;
    toast('Restored. Undo brings back what you had.');
  } catch (err) { toast(err.message); }
});
$('mark-point').onclick = async () => {
  const label = prompt('Name this restore point (for example "Before customer meeting"):', '');
  if (label === null) return;
  if (await saveProject(label.trim() || 'Restore point')) { toast('Restore point saved.'); $('restore-dialog').close(); }
};

// ---------- Lighting ----------
$('show-electric').addEventListener('click', e => {
  showElectric = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', String(showElectric));
  $('electric-box').hidden = !showElectric;
  if (showElectric && document.querySelector('.view-tabs button[data-mode="3d"][aria-pressed="true"]')) document.querySelector('.view-tabs button[data-mode="split"]')?.click();
  renderAll();
});
function renderElectric(p) {
  const yes = v => (v ? '✓' : '');
  $('electric').innerHTML = `
    <p class="meta">Based on the ${esc(p.code)} (US). A planning guide: a licensed electrician does the wiring, with a permit.</p>
    <table class="el-table"><thead><tr><th>Circuit</th><th>V</th><th>A</th><th title="Shock protection">GFCI</th><th title="Arc-fault protection">AFCI</th><th title="Own circuit">Own</th></tr></thead><tbody>
    ${p.circuits.map(c => `<tr title="${esc(c.note || '')}"><td>${esc(c.name)}</td><td>${esc(c.volts)}</td><td>${esc(c.amps)}</td><td>${yes(c.gfci)}</td><td>${yes(c.afci)}</td><td>${yes(c.dedicated)}</td></tr>`).join('')}
    </tbody></table>
    <p class="meta">${[['socket', x => x.kind.startsWith('socket')], ['switch point', x => x.kind === 'switch'], ['light', x => x.kind === 'light'], ['hard-wired point', x => x.kind === 'hardwired']].map(([w, f]) => { const n = p.points.filter(f).length; return `${n} ${w}${n === 1 ? '' : 's'}`; }).join(' · ')}</p>
    <ul class="el-notes">${p.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    <button class="btn small" id="el-download" type="button">Download list for the electrician (CSV)</button>
    <p class="meta">Symbols on the plan: ◯ socket (G = GFCI), ▲ 240 V, ▢ hard-wired, ● switch, ⊗ light. Colour = circuit.</p>`;
  $('el-download').onclick = () => {
    const csv = electricalCsv(electricalPlan(design), L, design.name);
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${design.name.replace(/[^\w\- ]+/g, '').trim() || 'design'} - electrical.csv`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
}
$('open-all').addEventListener('click', e => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', String(on));
  e.currentTarget.textContent = on ? 'Close doors' : 'Open doors';
  view?.setOpenAll(on);
  if (on && S.defaultView !== '3d' && document.querySelector('.view-tabs button[data-mode="plan"][aria-pressed="true"]')) document.querySelector('.view-tabs button[data-mode="split"]')?.click();
  renderSelected();
});
$('lighting').value = S.lighting;
$('lighting').addEventListener('change', e => view?.setLighting(e.target.value));

// ---------- JAY ----------
const jay = $('jay');
$('jay-examples').innerHTML = EXAMPLES.map(x => `<button type="button">${esc(x)}</button>`).join('');
$('jay-examples').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { $('jay-text').value = b.textContent; $('jay-text').focus(); } });
function openJay(text) {
  $('jay-reply').hidden = true;
  if (text) $('jay-text').value = text;
  if (!jay.open) jay.showModal();
  $('jay-text').focus();
}
$('jay-open').onclick = () => openJay();
$('jay-form').addEventListener('submit', e => {
  if (e.submitter?.value !== 'default') return;
  e.preventDefault();
  const text = $('jay-text').value.trim();
  if (text.length < 3) { $('jay-text').focus(); return; }
  askJay(text);
});
/** JAY's mood: 'idle', 'work' or 'done' (every JAY ball on the page). */
function jayMood(state) { document.querySelectorAll('.jayball').forEach(b => { b.dataset.state = state; }); }
let jayBusy = false;
function askJay(text) {
  if (jayBusy) return;
  jayBusy = true;
  jayMood('work');
  $('jay-reply').hidden = true;
  // Let JAY roll for a moment so you see it working, then design.
  setTimeout(() => {
    try { designNow(text); } finally {
      jayMood('done');
      setTimeout(() => { jayMood('idle'); jayBusy = false; }, 900);
    }
  }, 700);
}
function designNow(text) {
  const { design: made, reply } = generate(text);
  const before = snapshot();
  if (S.jayMode === 'new' && designId && !projectId) { designId = null; history.replaceState(null, '', `?room=${made.roomType}`); }
  design = made;
  selected = null;
  afterLoad();
  commit(before);
  if (view) view.resetCamera();
  $('jay-reply').textContent = reply;
  $('jay-reply').hidden = false;
  toast('JAY designed your room. Undo brings back what you had.');
}

let toastTimer;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ---------- Start ----------
function afterLoad() {
  renderFinishSlots();
  $('name').value = design.name;
  $('room-chip').textContent = ROOMS[design.roomType].label;
  roomInputs();
  renderCatalog();
  if (selected && !design.items.some(i => i.uid === selected)) selected = null;
}

async function start() {
  if (projectId) {
    try {
      const p = await api('GET', `/api/projects/${encodeURIComponent(projectId)}`);
      design = p.design; projectVersion = p.version;
      $('save-state').textContent = `Saved · ${new Date(p.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      $('restore').hidden = false;
      $('save').textContent = 'Save now';
      $('share').textContent = 'Share view';
      $('brand').href = './app';
      $('brand').setAttribute('aria-label', 'Back to dashboard');
      let reply = null;
      try { reply = sessionStorage.getItem(`mnss:jay-reply:${projectId}`); sessionStorage.removeItem(`mnss:jay-reply:${projectId}`); } catch { /* ignore */ }
      if (reply) setTimeout(() => { jay.showModal(); $('jay-reply').textContent = reply; $('jay-reply').hidden = false; }, 400);
    } catch (err) {
      if (err.status === 401) { location.replace(`./login?next=${encodeURIComponent(location.pathname + location.search)}`); return; }
      document.body.innerHTML = `<main class="section" style="text-align:center;padding-top:15vh"><h2>${esc(err.message)}</h2><p><a class="btn primary" href="./app">Back to dashboard</a></p></main>`;
      return;
    }
  }
  if (!projectId && designId) {
    try {
      const res = await fetch(`./api/designs/${encodeURIComponent(designId)}`);
      if (!res.ok) throw new Error((await res.json()).error);
      design = (await res.json()).design;
      const draft = store.loadDraft(designId);
      if (draft && store.editKey(designId) && !invalid(draft.design)) { design = draft.design; dirty = true; }
      $('save-state').textContent = dirty ? 'Unsaved changes' : (store.editKey(designId) ? 'Saved' : 'Viewing a shared design. Save makes your own copy.');
    } catch (err) {
      toast(err.message || 'Could not open that design.');
      designId = null;
    }
  }
  if (!design) {
    const room = ROOMS[params.get('room')] ? params.get('room') : S.defaultRoom;
    const draft = store.loadDraft('new-' + room);
    design = draft && !invalid(draft.design) ? draft.design : newDesign(room);
    if (draft) { dirty = true; $('save-state').textContent = 'Unsaved changes'; }
  }
  afterLoad();
  renderAll();
  const mode = S.defaultView;
  if (mode !== 'split') document.querySelector(`.view-tabs button[data-mode="${mode}"]`)?.click();
  await loadCustomProducts();
  const add = params.get('add');
  if (add && (itemsFor(design.roomType).some(i => i.ref === add) || customProducts.some(p => p.ref === add))) { addFromCatalog(add); history.replaceState(null, '', location.pathname + (designId ? `?id=${designId}` : `?room=${design.roomType}`)); }
  if (params.get('jay')) { openJay(params.get('jay').slice(0, 500)); askJay(params.get('jay').slice(0, 500)); history.replaceState(null, '', location.pathname + `?room=${design.roomType}`); }
}
start();
