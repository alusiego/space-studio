// Dashboard → Products: a company's own catalog (and, for admins in admin mode, the platform catalog).
import { api, esc } from './api.js';
import { ROOMS } from './catalog.js';
import { AVAILABILITY, ProductError } from './product.js';
import { artFor, formHtml, wireForm, readForm, uploadPdf } from './product-ui.js';
import { getSettings, size3, money } from './settings.js';

const S = getSettings();
const $ = id => document.getElementById(id);
let me, toast, list = [], editing = null, wired = false;

const canAdd = () => ['owner', 'designer'].includes(me.role) || !!me.adminModeUntil;

export async function showProducts(who, toastFn) {
  me = who; toast = toastFn;
  if (!wired) wire();
  $('prod-add').hidden = !canAdd();
  if (!canAdd()) $('prod-intro').textContent += ' Sales members can view products; owners and designers add them.';
  await load();
}

async function load() {
  try { list = (await api('GET', '/api/catalog')).products.filter(p => p.scope === 'company' || me.adminModeUntil); }
  catch (err) { $('prod-list').innerHTML = `<p class="form-error">${esc(err.message)}</p>`; return; }
  render();
}

function render() {
  const q = $('prod-search').value.trim().toLowerCase();
  const shown = list.filter(x => !q || `${x.product.identity.name} ${x.product.identity.brand} ${x.product.identity.model} ${x.product.identity.sku}`.toLowerCase().includes(q));
  $('prod-count').textContent = `${shown.length} of ${list.length}`;
  if (!list.length) {
    $('prod-list').innerHTML = `<p class="muted" style="padding:10px 0">No products yet.${canAdd() ? ' Click <strong>Add a product</strong> to put your first one in the catalog.' : ''}</p>`;
    return;
  }
  $('prod-list').innerHTML = `<table class="prod-table"><thead><tr><th></th><th>Product</th><th>Room</th><th>Size</th><th>Price</th><th>Availability</th><th>Files</th><th></th></tr></thead><tbody>
    ${shown.map(x => {
      const p = x.product, id = p.identity;
      return `<tr>
        <td class="art-mini">${artFor(p)}</td>
        <td><strong>${esc(id.name)}</strong>${x.scope === 'platform' ? ' <span class="badge-inline">Everyone</span>' : ''}<br><span class="muted small">${esc([id.brand, id.model, id.sku].filter(Boolean).join(' · '))}</span></td>
        <td>${esc(ROOMS[id.roomType]?.label)}</td>
        <td>${esc(size3(p.dimensions.w, p.dimensions.d, p.dimensions.h, S))}</td>
        <td>${p.pricing.price != null ? esc(money(p.pricing.price, S)) : '<span class="muted">—</span>'}</td>
        <td>${esc(AVAILABILITY[p.availability.status])}</td>
        <td>${x.files.length || '<span class="muted">0</span>'}</td>
        <td class="actions"><a class="btn small ghost" href="./planner?room=${encodeURIComponent(id.roomType)}&add=${encodeURIComponent(x.ref)}">Use in a design</a> <button class="btn small" data-edit="${esc(x.id)}">${x.canEdit ? 'Edit' : 'View'}</button></td>
      </tr>`;
    }).join('')}</tbody></table>`;
}

function openForm(x) {
  editing = x || null;
  $('prod-title').textContent = x ? (x.canEdit ? `Edit ${x.product.identity.name}` : x.product.identity.name) : 'Add a product';
  $('prod-fields').innerHTML = formHtml(x?.product || null, S, { platformOption: !x && !!me.adminModeUntil });
  const readOnly = x && !x.canEdit;
  $('prod-fields').querySelectorAll('input, select, textarea, button').forEach(el => { el.disabled = !!readOnly; });
  $('prod-save').hidden = !!readOnly;
  $('prod-delete').hidden = !x || !x.canEdit;
  $('prod-error').textContent = '';
  renderFiles();
  $('prod-dialog').showModal();
  $('prod-fields').querySelector('input[name="name"]')?.focus();
}

function renderFiles() {
  const x = editing;
  $('prod-files').hidden = !x;
  if (!x) return;
  $('prod-file').closest('label').hidden = !x.canEdit;
  $('prod-file-list').innerHTML = x.files.map(f => `<div class="file"><a href="./api/files/${encodeURIComponent(f.id)}" download>${esc(f.name)}</a><span class="muted small">${esc(Math.max(1, Math.round(f.size / 1024)))} KB</span>${x.canEdit ? `<button type="button" class="btn small ghost" data-file-del="${esc(f.id)}">Remove</button>` : ''}</div>`).join('')
    || '<p class="muted small">No documents yet.</p>';
}

function wire() {
  wired = true;
  wireForm($('prod-form'));
  $('prod-search').addEventListener('input', render);
  $('prod-add').onclick = () => openForm(null);
  $('prod-cancel').onclick = () => $('prod-dialog').close();
  $('prod-list').addEventListener('click', e => {
    const b = e.target.closest('[data-edit]');
    if (b) openForm(list.find(x => x.id === b.dataset.edit));
  });
  $('prod-form').addEventListener('submit', async e => {
    e.preventDefault();
    $('prod-error').textContent = '';
    let product;
    try { product = readForm($('prod-form'), S); }
    catch (err) { if (err instanceof ProductError) { $('prod-error').textContent = err.message; return; } throw err; }
    const platform = !editing && $('prod-form').querySelector('input[name="platform"]')?.checked;
    $('prod-save').disabled = true;
    try {
      const saved = editing
        ? await api('PUT', `/api/catalog/${encodeURIComponent(editing.id)}`, { product })
        : await api('POST', '/api/catalog', { product, ...(platform ? { scope: 'platform' } : {}) });
      const wasNew = !editing;
      await load();
      editing = list.find(x => x.id === saved.id) || saved;
      if (wasNew) {
        toast('Product saved. You can add PDF documents now.');
        $('prod-title').textContent = `Edit ${saved.product.identity.name}`;
        $('prod-delete').hidden = false;
        renderFiles();
      } else { toast('Product saved.'); $('prod-dialog').close(); }
    } catch (err) { $('prod-error').textContent = err.message; }
    finally { $('prod-save').disabled = false; }
  });
  $('prod-delete').onclick = async () => {
    if (!editing || !confirm(`Delete "${editing.product.identity.name}"? Designs that already use it keep their copy.`)) return;
    try { await api('DELETE', `/api/catalog/${encodeURIComponent(editing.id)}`); $('prod-dialog').close(); toast('Product deleted.'); await load(); }
    catch (err) { $('prod-error').textContent = err.message; }
  };
  $('prod-file').addEventListener('change', async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file || !editing) return;
    $('prod-error').textContent = '';
    try {
      await uploadPdf(editing.id, file);
      await load(); editing = list.find(x => x.id === editing.id); renderFiles();
      toast(`Uploaded ${file.name}.`);
    } catch (err) { $('prod-error').textContent = err.message; }
  });
  $('prod-file-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-file-del]');
    if (!b || !confirm('Remove this document?')) return;
    try { await api('DELETE', `/api/files/${encodeURIComponent(b.dataset.fileDel)}`); await load(); editing = list.find(x => x.id === editing.id); renderFiles(); }
    catch (err) { $('prod-error').textContent = err.message; }
  });
}
