import { ROOMS, FLOORS, itemsFor } from './catalog.js';
import { newDesign, addItem, place, rotate, checks, estimate, spec, invalid, uid } from './design.js';
import { createPlan } from './plan2d.js';
import { LOGO } from './icons.js';
import * as store from './storage.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Math.round(n).toLocaleString('en-US');

$('brand').innerHTML = LOGO;

// ---------- State ----------
const params = new URLSearchParams(location.search);
let designId = params.get('id');
let design;
let selected = null;
let dirty = false;
let lastProblems = new Set();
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
  store.saveDraft(designId || 'new-' + design.roomType, design);
  $('save-state').textContent = 'Unsaved changes';
  renderAll();
}

// ---------- Views ----------
const plan = createPlan($('plan'), {
  onSelect: id => select(id),
  onMove: () => renderAll({ quick: true }),
  onMoveEnd: () => { commit(dragStart); dragStart = null; },
});
let dragStart = null;
$('plan').addEventListener('pointerdown', () => { dragStart = snapshot(); }, true);

let view = null;
import('./view3d.js').then(m => {
  view = m.createView($('view3d'), {
    onSelect: id => select(id),
    onMove: () => renderAll({ quick: true }),
    onMoveEnd: () => { commit(dragStart); dragStart = null; },
  });
  $('view3d').addEventListener('pointerdown', () => { dragStart = snapshot(); }, true);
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
  const list = checks(design);
  lastProblems = new Set(list.filter(c => c.level === 'problem').flatMap(c => c.items));
  plan.render(design, selected, lastProblems);
  view?.render(design, selected);
  $('empty-hint').hidden = design.items.length > 0;
  if (quick) return;
  renderSelected();
  renderChecks(list);
  renderEstimate();
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
  document.title = `${design.name} · My Next Space Studio`;
}

function renderCatalog() {
  const q = $('search').value.trim().toLowerCase();
  const items = itemsFor(design.roomType).filter(i => !q || i.name.toLowerCase().includes(q));
  const group = (title, list) => list.length ? `<h3>${title}</h3>` + list.map(i => `
    <button type="button" data-ref="${esc(i.ref)}">
      <span class="swatch" style="background:${esc(i.color)}"></span>
      <span><span class="nm">${esc(i.name)}</span><br><span class="sz">${i.w}×${i.d}×${i.h} cm</span></span>
      <span class="pr">${i.price ? money(i.price) : ''}</span>
    </button>`).join('') : '';
  $('catalog').innerHTML = group(ROOMS[design.roomType].label, items.filter(i => !i.structure)) + group('Doors and windows', items.filter(i => i.structure))
    || '<p class="muted">Nothing matches that search.</p>';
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
    <p class="meta">${s.w}×${s.d}×${s.h} cm${s.lift ? ` · ${s.lift} cm off the floor` : ''}${s.price ? ` · ${money(s.price)}` : ''}</p>
    <div class="row">
      <label class="field">From left<input id="sel-x" type="number" step="1" value="${Math.round(it.x)}"></label>
      <label class="field">From back<input id="sel-y" type="number" step="1" value="${Math.round(it.y)}"></label>
      ${s.structure ? '' : `<label class="field">Colour<input id="sel-color" type="color" value="${esc(it.color || s.color)}"></label>`}
    </div>
    <div class="actions">
      <button class="btn small" id="sel-rotate">Turn <kbd>R</kbd></button>
      <button class="btn small" id="sel-copy">Copy</button>
      <button class="btn small danger" id="sel-delete">Remove</button>
    </div>`;
  const move = () => { const before = snapshot(); place(design, it, Number($('sel-x').value), Number($('sel-y').value)); commit(before); };
  $('sel-x').addEventListener('change', move);
  $('sel-y').addEventListener('change', move);
  $('sel-color')?.addEventListener('change', e => { const before = snapshot(); it.color = e.target.value; commit(before); });
  $('sel-rotate').onclick = () => turnSelected();
  $('sel-copy').onclick = () => copySelected();
  $('sel-delete').onclick = () => deleteSelected();
}

function renderChecks(list) {
  if (!design.items.length) { $('checks').innerHTML = '<li class="tip"><span class="dot"></span><span>Add some furniture and checks will appear here.</span></li>'; return; }
  $('checks').innerHTML = list.map(c => `<li class="${c.level}" ${c.items.length ? `data-items="${esc(c.items.join(','))}" tabindex="0" title="Show on the plan"` : ''}><span class="dot"></span><span>${esc(c.text)}</span></li>`).join('');
}
$('checks').addEventListener('click', e => {
  const li = e.target.closest('li[data-items]');
  if (li) select(li.dataset.items.split(',')[0]);
});

function renderEstimate() {
  const est = estimate(design);
  if (!est.lines.length) { $('estimate').innerHTML = '<p class="muted">Nothing priced yet.</p>'; return; }
  $('estimate').innerHTML = `<table><tbody>
    ${est.lines.map(l => `<tr><td>${l.qty} × ${esc(l.name)}</td><td>${money(l.total)}</td></tr>`).join('')}
    <tr class="total"><td>Total</td><td>${money(est.total)}</td></tr></tbody></table>`;
}

// ---------- Actions ----------
function addFromCatalog(ref) {
  const before = snapshot();
  const it = addItem(design, ref);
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
  $('room-w').value = design.room.w; $('room-d').value = design.room.d; $('room-h').value = design.room.h;
  $('wall-color').value = design.wallColor || '#f3efe7';
  $('floor').value = design.floor;
}
$('floor').innerHTML = Object.entries(FLOORS).map(([k, f]) => `<option value="${k}">${esc(f.label)}</option>`).join('');
for (const [id, key] of [['room-w', 'w'], ['room-d', 'd'], ['room-h', 'h']]) {
  $(id).addEventListener('change', e => {
    const v = Math.round(Number(e.target.value));
    const lo = key === 'h' ? 200 : 100, hi = key === 'h' ? 600 : 2000;
    if (!Number.isFinite(v) || v < lo || v > hi) { toast(`Use a number between ${lo} and ${hi} cm.`); roomInputs(); return; }
    const before = snapshot();
    design.room[key] = v;
    for (const it of design.items) place(design, it, it.x, it.y);
    commit(before);
  });
}
$('wall-color').addEventListener('change', e => { const b = snapshot(); design.wallColor = e.target.value; commit(b); });
$('floor').addEventListener('change', e => { const b = snapshot(); design.floor = e.target.value; commit(b); });
$('name').addEventListener('change', e => { const b = snapshot(); design.name = e.target.value.trim().slice(0, 80) || 'Untitled design'; e.target.value = design.name; commit(b); });

// View mode
document.querySelector('.view-tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-mode]'); if (!b) return;
  document.querySelectorAll('.view-tabs button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  $('views').dataset.mode = b.dataset.mode;
  requestAnimationFrame(() => view?.resize());
});

// ---------- Saving and sharing ----------
async function save() {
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
  if ((!designId || dirty) && !(await save())) return;
  const url = `${location.origin}${location.pathname}?id=${designId}`;
  try { await navigator.clipboard.writeText(url); toast('Link copied. Anyone with it can view this design.'); }
  catch { prompt('Copy this link:', url); }
};

$('picture').onclick = () => {
  if (!view) { toast('3D is not ready yet.'); return; }
  const a = document.createElement('a');
  a.href = view.snapshot();
  a.download = `${design.name.replace(/[^\w\- ]+/g, '').trim() || 'my-next-space-studio'}.png`;
  a.click();
};

window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

let toastTimer;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ---------- Start ----------
function afterLoad() {
  $('name').value = design.name;
  $('room-chip').textContent = ROOMS[design.roomType].label;
  roomInputs();
  renderCatalog();
  if (selected && !design.items.some(i => i.uid === selected)) selected = null;
}

async function start() {
  if (designId) {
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
    const room = ROOMS[params.get('room')] ? params.get('room') : 'kitchen';
    const draft = store.loadDraft('new-' + room);
    design = draft && !invalid(draft.design) ? draft.design : newDesign(room);
    if (draft) { dirty = true; $('save-state').textContent = 'Unsaved changes'; }
  }
  afterLoad();
  renderAll();
}
start();
