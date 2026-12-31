import { api, whoAmI, esc } from './api.js';
import { LOGO, ROOM_ICONS } from './icons.js';
import { ROOMS } from './catalog.js';
import { newDesign } from './design.js';
import { generate, EXAMPLES } from './jay.js';
import { getSettings, toUnit, fromUnit } from './settings.js';

const S = getSettings();
const $ = id => document.getElementById(id);
$('brand').innerHTML = LOGO + '<span class="brand-name">My Next Space Studio</span>';

let me, projects = [];
let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3000); }
const ago = iso => {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

// ---------- start ----------
(async () => {
  me = await whoAmI(true);
  if (!me) { location.replace(`./login?next=${encodeURIComponent('/app' + location.hash)}`); return; }
  $('hello').textContent = `Welcome, ${me.user.name.split(' ')[0]} · ${me.company.name}`;
  $('workspace').innerHTML = me.companies.map(c => `<option value="${esc(c.id)}" ${c.id === me.company.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  $('workspace').hidden = me.companies.length < 2;
  if (me.isPlatformAdmin) {
    $('admin').hidden = false;
    if (me.adminModeUntil) $('admin').textContent = 'Admin mode ●';
  }
  showView();
  loadProjects();
})();

$('admin').onclick = () => {
  if (me.adminModeUntil) { location.href = './admin'; return; }
  $('admin-error').textContent = ''; $('admin-password').value = '';
  $('admin-dialog').showModal(); $('admin-password').focus();
};
$('admin-cancel').onclick = () => $('admin-dialog').close();
$('admin-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (!$('admin-password').value) { $('admin-error').textContent = 'Type your password.'; return; }
  try { await api('POST', '/api/admin/enter', { password: $('admin-password').value }); location.href = './admin'; }
  catch (err) { $('admin-error').textContent = err.message; $('admin-password').select(); }
});

$('workspace').addEventListener('change', async e => {
  try { await api('POST', '/api/auth/switch', { companyId: e.target.value }); location.reload(); }
  catch (err) { toast(err.message); }
});
$('logout').onclick = async () => { await api('POST', '/api/auth/logout').catch(() => {}); location.replace('./'); };

function showView() {
  const view = { '#team': 'team', '#products': 'products' }[location.hash] || 'projects';
  $('view-projects').hidden = view !== 'projects'; $('view-team').hidden = view !== 'team'; $('view-products').hidden = view !== 'products';
  document.querySelectorAll('[data-view]').forEach(a => a.toggleAttribute('aria-current', a.dataset.view === view));
  if (view === 'team') loadTeam();
  if (view === 'products') import('./products-page.js').then(m => m.showProducts(me, toast));
}
addEventListener('hashchange', showView);

// ---------- projects ----------
async function loadProjects() {
  try { projects = (await api('GET', '/api/projects')).projects; } catch (err) { toast(err.message); projects = []; }
  renderProjects();
}
$('search').addEventListener('input', renderProjects);

function renderProjects() {
  const q = $('search').value.trim().toLowerCase();
  const list = projects.filter(p => !q || `${p.name} ${ROOMS[p.roomType]?.label} ${p.createdBy}`.toLowerCase().includes(q));
  if (!projects.length) { $('projects').innerHTML = '<p class="muted empty">No projects yet. Pick a way to start above: your first design takes about a minute.</p>'; return; }
  $('projects').innerHTML = list.map(p => `
    <article class="project">
      <a class="project-open" href="./planner?project=${encodeURIComponent(p.id)}">
        <span class="icon">${ROOM_ICONS[p.roomType] || ''}</span>
        <span><strong>${esc(p.name)}</strong>
        <small>${esc(ROOMS[p.roomType]?.label || '')} · ${esc({ guided: 'Guided', blank: 'Blank slate', jay: 'JAY' }[p.mode])} · ${esc(ago(p.updatedAt))} · ${esc(p.createdBy)}</small></span>
      </a>
      <div class="project-actions">
        <button class="btn small ghost" data-dup="${esc(p.id)}" title="Duplicate">Duplicate</button>
        <button class="btn small ghost danger" data-del="${esc(p.id)}" title="Delete">Delete</button>
      </div>
    </article>`).join('') || '<p class="muted empty">No projects match that search.</p>';
}

$('projects').addEventListener('click', async e => {
  const dup = e.target.closest('[data-dup]'), del = e.target.closest('[data-del]');
  try {
    if (dup) { await api('POST', `/api/projects/${dup.dataset.dup}/duplicate`); toast('Duplicated.'); loadProjects(); }
    if (del) {
      const p = projects.find(x => x.id === del.dataset.del);
      if (!confirm(`Delete "${p?.name}"? You can't undo this from here.`)) return;
      await api('DELETE', `/api/projects/${del.dataset.del}`); toast('Deleted.'); loadProjects();
    }
  } catch (err) { toast(err.message); }
});

async function createAndOpen(design, mode, reply) {
  const p = await api('POST', '/api/projects', { design, mode });
  if (reply) { try { sessionStorage.setItem(`mnss:jay-reply:${p.id}`, reply); } catch { /* ignore */ } }
  location.href = `./planner?project=${encodeURIComponent(p.id)}`;
}

// ---------- the three start modes ----------
const STYLES = [
  ['bright', 'Bright and airy', '#f8f6f1', '#ffffff'], ['scandinavian', 'Scandinavian', '#f4f1ea', '#e9dcc5'],
  ['warm wood', 'Warm wood', '#efe4d4', '#a87c52'], ['walnut luxury', 'Walnut luxury', '#ece6dd', '#5b3f2c'],
  ['dark moody', 'Dark and moody', '#3a3f44', '#2f3439'], ['navy', 'Navy', '#f4f2ee', '#34506b'],
  ['sage green', 'Sage green', '#f2f0ea', '#6f8f7a'], ['grey industrial', 'Grey industrial', '#e7e7e4', '#8a9096'],
  ['soft pink', 'Soft pink', '#f6e3e1', '#e9c9c4'],
];
const WANTS = {
  kitchen: [['island', 'An island', true], ['3 stools', 'Bar stools at the island', true], ['lots of storage', 'Lots of storage (tall pantry)', false], ['no dishwasher', 'No dishwasher', false]],
  bathroom: [['bathtub', 'A bathtub', true], ['shower', 'A shower', false], ['double vanity', 'A double vanity', false]],
  nursery: [['glider chair', 'A glider chair for feeding', true], ['no wardrobe', 'No wardrobe', false], ['no rug', 'No rug', false]],
  office: [['standing desk', 'A standing desk', false], ['books', 'Bookcases', true], ['sofa for guests', 'A sofa for guests', false]],
};
const SIZES = { small: 0.8, medium: 1, large: 1.3 };

let wiz;
const unit = S.units === 'in' ? 'in' : 'cm';

function roomPicker(selected) {
  return `<div class="pick-grid">${Object.entries(ROOMS).map(([k, r]) => `
    <button type="button" class="pick ${k === selected ? 'on' : ''}" data-room="${k}" aria-pressed="${k === selected}">
      <span class="icon">${ROOM_ICONS[k]}</span><strong>${esc(r.label)}</strong></button>`).join('')}</div>`;
}

function openMode(mode) {
  wiz = { mode, step: 0, room: S.defaultRoom in ROOMS ? S.defaultRoom : 'kitchen', size: 'medium', w: null, d: null, style: 'bright', wants: null, text: '' };
  $('wiz-title').textContent = { guided: 'Guided design', jay: 'Ask JAY', blank: 'Blank slate' }[mode];
  renderStep();
  $('wizard').showModal();
}
document.querySelectorAll('.mode').forEach(b => b.onclick = () => openMode(b.dataset.mode));

function steps() {
  if (wiz.mode === 'jay') return ['jay'];
  if (wiz.mode === 'blank') return ['room', 'size'];
  return ['room', 'size', 'style', 'wants'];
}

function renderStep() {
  const list = steps(), name = list[wiz.step];
  $('wiz-step').textContent = list.length > 1 ? `Step ${wiz.step + 1} of ${list.length}` : 'Describe your room and JAY designs it.';
  $('wiz-back').hidden = wiz.step === 0;
  $('wiz-next').textContent = wiz.step === list.length - 1 ? (wiz.mode === 'blank' ? 'Create empty room' : 'Design it') : 'Next';
  $('wiz-error').textContent = '';
  const base = ROOMS[wiz.room].room;
  if (wiz.w == null) { wiz.w = base.w; wiz.d = base.d; }
  const body = $('wiz-body');
  if (name === 'room') body.innerHTML = `<h3 class="wiz-q">Which room?</h3>${roomPicker(wiz.room)}`;
  if (name === 'size') body.innerHTML = `<h3 class="wiz-q">How big is the room?</h3>
    <div class="pick-grid three">${Object.keys(SIZES).map(k => `<button type="button" class="pick ${wiz.size === k ? 'on' : ''}" data-size="${k}" aria-pressed="${wiz.size === k}"><strong>${k[0].toUpperCase() + k.slice(1)}</strong><small>${toUnit(Math.round(base.w * SIZES[k] / 10) * 10, S)} × ${toUnit(Math.round(base.d * SIZES[k] / 10) * 10, S)} ${unit}</small></button>`).join('')}</div>
    <p class="muted small">Or type the exact size (wall to wall):</p>
    <div class="row"><label class="field">Width (${unit})<input id="wiz-w" type="number" step="any" value="${toUnit(wiz.w, S)}"></label><label class="field">Depth (${unit})<input id="wiz-d" type="number" step="any" value="${toUnit(wiz.d, S)}"></label></div>`;
  if (name === 'style') body.innerHTML = `<h3 class="wiz-q">Pick a style</h3><div class="pick-grid three">${STYLES.map(([k, label, wall, cab]) => `
    <button type="button" class="pick style ${wiz.style === k ? 'on' : ''}" data-style="${k}" aria-pressed="${wiz.style === k}">
      <span class="swatches"><i style="background:${wall}"></i><i style="background:${cab}"></i></span><strong>${esc(label)}</strong></button>`).join('')}</div>`;
  if (name === 'wants') {
    if (!wiz.wants) wiz.wants = Object.fromEntries(WANTS[wiz.room].map(([k, , on]) => [k, on]));
    body.innerHTML = `<h3 class="wiz-q">What do you want in it?</h3><div class="checks-list">${WANTS[wiz.room].map(([k, label]) => `
      <label class="check"><input type="checkbox" data-want="${esc(k)}" ${wiz.wants[k] ? 'checked' : ''}> ${esc(label)}</label>`).join('')}</div>
      <p class="muted small">Doors, windows and safety checks are added for you. You can change anything afterwards.</p>`;
  }
  if (name === 'jay') body.innerHTML = `<label class="sr-only" for="wiz-text">Describe your room</label>
    <textarea id="wiz-text" maxlength="500" placeholder="e.g. An L-shaped kitchen with white cabinets, 4 by 3.5 metres, with an island">${esc(wiz.text)}</textarea>
    <div class="jay-examples">${EXAMPLES.map(x => `<button type="button" data-example>${esc(x)}</button>`).join('')}</div>`;
}

$('wiz-body').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.room) { if (wiz.room !== b.dataset.room) { wiz.room = b.dataset.room; wiz.w = wiz.d = null; wiz.wants = null; } renderStep(); }
  if (b.dataset.size) { const base = ROOMS[wiz.room].room; wiz.size = b.dataset.size; wiz.w = Math.round(base.w * SIZES[wiz.size] / 10) * 10; wiz.d = Math.round(base.d * SIZES[wiz.size] / 10) * 10; renderStep(); }
  if (b.dataset.style) { wiz.style = b.dataset.style; renderStep(); }
  if (b.hasAttribute('data-example')) { $('wiz-text').value = b.textContent; $('wiz-text').focus(); }
});
$('wiz-body').addEventListener('change', e => {
  if (e.target.dataset.want) wiz.wants[e.target.dataset.want] = e.target.checked;
  if (e.target.id === 'wiz-w') wiz.w = fromUnit(Number(e.target.value), S);
  if (e.target.id === 'wiz-d') wiz.d = fromUnit(Number(e.target.value), S);
});
$('wiz-back').onclick = () => { wiz.step = Math.max(0, wiz.step - 1); renderStep(); };

$('wiz-next').onclick = async () => {
  const list = steps(), name = list[wiz.step];
  if (name === 'size') {
    wiz.w = fromUnit(Number($('wiz-w').value), S); wiz.d = fromUnit(Number($('wiz-d').value), S);
    if (![wiz.w, wiz.d].every(v => Number.isFinite(v) && v >= 150 && v <= 2000)) { $('wiz-error').textContent = `Enter a size between ${toUnit(150, S)} and ${toUnit(2000, S)} ${unit}.`; return; }
  }
  if (name === 'jay') {
    wiz.text = $('wiz-text').value.trim();
    if (wiz.text.length < 3) { $('wiz-error').textContent = 'Tell JAY a little about the room first.'; $('wiz-text').focus(); return; }
  }
  if (wiz.step < list.length - 1) { wiz.step++; renderStep(); return; }

  $('wiz-next').disabled = true; $('wiz-next').textContent = 'Creating…';
  try {
    if (wiz.mode === 'blank') {
      const d = newDesign(wiz.room); d.room.w = wiz.w; d.room.d = wiz.d;
      d.name = `New ${ROOMS[wiz.room].label.toLowerCase()}`;
      await createAndOpen(d, 'blank');
    } else if (wiz.mode === 'guided') {
      const wants = Object.entries(wiz.wants).filter(([, on]) => on).map(([k]) => k);
      if (wiz.room === 'bathroom' && wiz.wants.bathtub && wiz.wants.shower) wants.push('bathtub and a shower');
      if (wiz.room === 'office' && !wiz.wants.books) wants.push('no books');
      if (wiz.room === 'kitchen' && !wiz.wants.island) wants.push('no island');
      const text = `${wiz.style} ${ROOMS[wiz.room].label} ${wiz.w} by ${wiz.d} cm with ${wants.join(', ')}`;
      const { design, reply } = generate(text);
      await createAndOpen(design, 'guided', reply);
    } else {
      // JAY rolls in the wizard while it designs.
      $('wiz-body').innerHTML = `<div class="jay-working"><span class="jayball big" data-state="work" style="--s:56px" aria-hidden="true"><span class="jay-hop"><span class="jay-ball"><span class="jay-seams"></span><span class="jay-shine"></span></span></span><span class="jay-shadow"></span></span><p>JAY is designing your room…</p></div>`;
      await new Promise(ok => setTimeout(ok, 900));
      const { design, reply } = generate(wiz.text);
      await createAndOpen(design, 'jay', reply);
    }
  } catch (err) {
    $('wiz-error').textContent = err.message;
    $('wiz-next').disabled = false; $('wiz-next').textContent = 'Try again';
  }
};

// ---------- team ----------
async function loadTeam() {
  const owner = me.role === 'owner';
  $('company-card').innerHTML = `<h2>Workspace</h2>
    <div class="invite-row"><label class="f">Name<input id="company-name" value="${esc(me.company.name)}" maxlength="100" ${owner ? '' : 'disabled'}></label>
    ${owner ? '<button class="btn" id="rename">Save name</button>' : ''}</div>
    <p class="muted small">You are the <strong>${esc(me.role)}</strong> here.${me.company.kind === 'personal' && owner ? ' Give it your company name to turn on company mode.' : ''}</p>`;
  $('rename')?.addEventListener('click', async () => {
    try { await api('PUT', '/api/company', { name: $('company-name').value }); toast('Saved.'); me = await whoAmI(true); $('hello').textContent = `Welcome, ${me.user.name.split(' ')[0]} · ${me.company.name}`; }
    catch (err) { toast(err.message); }
  });
  $('invite-card').hidden = !owner;
  try {
    const t = await api('GET', '/api/team');
    $('members').innerHTML = `<table class="team-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead><tbody>
      ${t.members.map(m => `<tr><td>${esc(m.name)}</td><td>${esc(m.email)}</td><td>${esc(m.role)}</td>
        <td>${owner && m.id !== me.user.id ? `<button class="btn small ghost danger" data-remove="${esc(m.id)}">Remove</button>` : ''}</td></tr>`).join('')}
      ${t.invites.map(i => `<tr class="pending"><td><em>Invited</em></td><td>${esc(i.email)}</td><td>${esc(i.role)}</td><td class="muted small">until ${new Date(i.expires_at).toLocaleDateString()}</td></tr>`).join('')}
      </tbody></table>`;
  } catch (err) { $('members').textContent = err.message; }
}
$('members').addEventListener('click', async e => {
  const b = e.target.closest('[data-remove]'); if (!b) return;
  if (!confirm('Remove this person from the workspace? They lose access straight away.')) return;
  try { await api('DELETE', `/api/team/members/${b.dataset.remove}`); toast('Removed.'); loadTeam(); } catch (err) { toast(err.message); }
});
$('invite-form').addEventListener('submit', async e => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  $('invite-error').textContent = '';
  if (!data.email) { $('invite-error').textContent = 'Enter their email.'; return; }
  try {
    const { link } = await api('POST', '/api/team/invites', data);
    $('invite-link').innerHTML = `<div class="link-box"><code>${esc(link)}</code><button class="btn small" id="copy-link" type="button">Copy</button></div>`;
    $('copy-link').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch { prompt('Copy this link:', link); } };
    e.target.reset(); loadTeam();
  } catch (err) { $('invite-error').textContent = err.message; }
});
