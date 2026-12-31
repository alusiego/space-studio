import { api, whoAmI, esc } from './api.js';
import { LOGO } from './icons.js';
import { ROOMS } from './catalog.js';
import './settings.js';

const $ = id => document.getElementById(id);
$('brand').innerHTML = LOGO + '<span class="brand-name">My Next Space Studio</span>';
let me, tick, toastTimer;
const toast = msg => { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3000); };
const date = iso => iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const ACTIONS = { admin_mode_on: 'Entered admin mode', admin_mode_off: 'Left admin mode', admin_mode_denied: 'Wrong admin password', user_disable: 'Disabled account', user_enable: 'Enabled account', user_unlock: 'Unlocked account' };

(async () => {
  me = await whoAmI(true);
  if (!me) { location.replace('./login?next=%2Fadmin'); return; }
  if (!me.isPlatformAdmin || !me.adminModeUntil) { location.replace('./app'); return; }
  const until = new Date(me.adminModeUntil);
  const update = () => {
    const mins = Math.ceil((until - Date.now()) / 60000);
    if (mins <= 0) { location.replace('./app'); return; }
    $('admin-left').textContent = `Ends in ${mins} min (at ${until.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
  };
  update(); tick = setInterval(update, 20000);
  show();
})();

$('exit').onclick = async () => { await api('POST', '/api/admin/exit').catch(() => {}); location.replace('./app'); };
addEventListener('hashchange', show);

async function show() {
  const tab = (location.hash || '#overview').slice(1);
  document.querySelectorAll('[data-tab]').forEach(a => a.toggleAttribute('aria-current', a.dataset.tab === tab));
  try {
    if (tab === 'companies') return companies();
    if (tab === 'users') return users();
    if (tab === 'activity') return activity();
    return overview();
  } catch (err) {
    if (err.status === 403) { location.replace('./app'); return; }
    $('main').innerHTML = `<p class="form-error">${esc(err.message)}</p>`;
  }
}

async function overview() {
  const o = await api('GET', '/api/admin/overview');
  const card = (label, value, sub = '') => `<div class="metric"><span>${esc(label)}</span><strong>${Number(value).toLocaleString()}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  const bars = (rows, label) => {
    const max = Math.max(1, ...rows.map(r => r.n));
    return rows.length ? rows.sort((a, b) => b.n - a.n).map(r => `<div class="bar-row"><span>${esc(label(r))}</span><i style="width:${(r.n / max) * 100}%"></i><b>${r.n}</b></div>`).join('') : '<p class="muted small">No projects yet.</p>';
  };
  $('main').innerHTML = `<h1 class="dash-title">Platform overview</h1>
    <div class="metrics">
      ${card('Users', o.users, `${o.usersThisWeek} new this week`)}
      ${card('Companies', o.companies, `${o.personalSpaces} personal ${o.personalSpaces === 1 ? 'space' : 'spaces'}`)}
      ${card('Projects', o.projects, `${o.projectsThisWeek} new this week`)}
      ${card('Saves today', o.savesToday)}
      ${card('Logged-in users', o.activeSessions, 'with an active session')}
    </div>
    <div class="two-col">
      <div class="card"><h2>How projects start</h2>${bars(o.byMode, r => ({ guided: 'Guided', jay: 'JAY', blank: 'Blank slate' }[r.mode] || r.mode))}</div>
      <div class="card"><h2>Rooms being designed</h2>${bars(o.byRoom, r => ROOMS[r.room]?.label || r.room)}</div>
    </div>
    <p class="muted small">Admin mode shows counts and accounts only. Customers' designs stay private to their company.</p>`;
}

async function companies() {
  const { companies: list } = await api('GET', '/api/admin/companies');
  $('main').innerHTML = `<h1 class="dash-title">Companies <small class="muted">(${list.length})</small></h1>
    <input class="cat-search" id="filter" type="search" placeholder="Search by name or owner email" style="max-width:360px;margin-bottom:12px">
    <div class="card"><table class="team-table"><thead><tr><th>Name</th><th>Type</th><th>Owner</th><th>Members</th><th>Projects</th><th>Last active</th><th>Created</th></tr></thead>
    <tbody id="rows">${list.map(c => `<tr data-q="${esc(`${c.name} ${c.owner_email}`.toLowerCase())}"><td><strong>${esc(c.name)}</strong></td><td>${c.kind === 'company' ? 'Company' : 'Personal'}</td><td>${esc(c.owner_email || '—')}</td><td>${c.members}</td><td>${c.projects}</td><td>${date(c.last_active)}</td><td>${date(c.created_at)}</td></tr>`).join('')}</tbody></table></div>`;
  filterRows();
}

async function users() {
  const { users: list } = await api('GET', '/api/admin/users');
  const status = u => u.disabled_at ? '<span class="pill bad">Disabled</span>' : u.locked_until ? '<span class="pill warn">Locked</span>' : u.platform_role === 'admin' ? '<span class="pill gold">Admin</span>' : '<span class="pill">Active</span>';
  const actions = u => u.id === me.user.id ? '' : [
    u.locked_until ? `<button class="btn small" data-act="unlock" data-id="${esc(u.id)}">Unlock</button>` : '',
    u.platform_role === 'admin' ? '' : u.disabled_at ? `<button class="btn small" data-act="enable" data-id="${esc(u.id)}">Enable</button>` : `<button class="btn small ghost danger" data-act="disable" data-id="${esc(u.id)}" data-email="${esc(u.email)}">Disable</button>`,
  ].join(' ');
  $('main').innerHTML = `<h1 class="dash-title">Users <small class="muted">(${list.length})</small></h1>
    <input class="cat-search" id="filter" type="search" placeholder="Search by name or email" style="max-width:360px;margin-bottom:12px">
    <div class="card"><table class="team-table"><thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Workspaces</th><th>Last login</th><th>Joined</th><th></th></tr></thead>
    <tbody id="rows">${list.map(u => `<tr data-q="${esc(`${u.name} ${u.email}`.toLowerCase())}"><td><strong>${esc(u.name)}</strong></td><td>${esc(u.email)}</td><td>${status(u)}</td><td>${u.workspaces}</td><td>${date(u.last_login)}</td><td>${date(u.created_at)}</td><td>${actions(u)}</td></tr>`).join('')}</tbody></table></div>`;
  filterRows();
  $('rows').addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'disable' && !confirm(`Disable ${b.dataset.email}? They are logged out now and can't log in until you enable them again.`)) return;
    try { await api('POST', `/api/admin/users/${b.dataset.id}/${b.dataset.act}`); toast('Done.'); users(); } catch (err) { toast(err.message); }
  });
}

async function activity() {
  const { audit } = await api('GET', '/api/admin/audit');
  $('main').innerHTML = `<h1 class="dash-title">Activity log</h1><p class="muted">Every admin action is recorded here and can't be edited.</p>
    <div class="card"><table class="team-table"><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>On</th><th>From</th></tr></thead>
    <tbody>${audit.map(a => `<tr><td>${date(a.at)}</td><td>${esc(a.admin)}</td><td>${esc(ACTIONS[a.action] || a.action)}</td><td>${esc(a.target || '—')}</td><td class="muted small">${esc(a.ip || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nothing yet.</td></tr>'}</tbody></table></div>`;
}

function filterRows() {
  $('filter')?.addEventListener('input', e => {
    const v = e.target.value.trim().toLowerCase();
    document.querySelectorAll('#rows tr').forEach(r => { r.hidden = v && !r.dataset.q.includes(v); });
  });
}
