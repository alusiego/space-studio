import { api, whoAmI, esc, safeNext } from './api.js';
import { LOGO } from './icons.js';
import './settings.js';

const $ = id => document.getElementById(id);
$('brand').innerHTML = LOGO + '<span class="brand-name">My Next Space Studio</span>';
const params = new URLSearchParams(location.search);
const next = safeNext(params.get('next'));
const page = location.pathname.replace(/\/$/, '').split('/').pop().replace('.html', '') || 'login';

// Keep "next" when switching between log in and sign up.
if ($('alt') && params.get('next')) $('alt').href += `?next=${encodeURIComponent(next)}`;

function showError(msg) { $('error').textContent = msg || ''; }

if (page === 'login' || page === 'signup') {
  whoAmI().then(me => { if (me) location.replace(next); });
  const form = $('form');
  form.addEventListener('input', () => showError(''));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (!data.email || !data.password || (page === 'signup' && !data.name)) { showError('Fill in every required field.'); return; }
    if (page === 'signup' && data.password.length < 10) { showError('Use at least 10 characters for your password.'); return; }
    $('submit').disabled = true;
    $('submit').textContent = page === 'login' ? 'Logging in…' : 'Creating your account…';
    try {
      await api('POST', `/api/auth/${page}`, data);
      location.replace(next);
    } catch (err) {
      showError(err.message);
      $('submit').disabled = false;
      $('submit').textContent = page === 'login' ? 'Log in' : 'Create account';
    }
  });
}

if (page === 'invite') {
  const token = params.get('token') || '';
  (async () => {
    if (!/^[\w-]{10,200}$/.test(token)) { $('lead').textContent = ''; showError('This invite link is missing its code or was cut short. Ask for a new link.'); return; }
    let info;
    try { info = await api('POST', '/api/invites/info', { token }); }
    catch (err) { $('lead').textContent = ''; showError(err.message); return; }
    $('title').textContent = `Join ${info.company}`;
    $('lead').innerHTML = `You've been invited to <strong>${esc(info.company)}</strong> as <strong>${esc(info.role)}</strong>. This invite is for <strong>${esc(info.email)}</strong>.`;
    const me = await whoAmI();
    const back = encodeURIComponent(location.pathname + location.search);
    if (!me) {
      $('actions').innerHTML = `<a class="btn primary wide" href="./signup?next=${back}">Create an account to join</a>
        <p class="muted small" style="text-align:center">Already have an account? <a href="./login?next=${back}">Log in</a></p>`;
      return;
    }
    if (me.user.email.toLowerCase() !== info.email) {
      $('actions').innerHTML = `<p class="muted">You're logged in as ${esc(me.user.email)}. Log out and log in as ${esc(info.email)} to accept.</p>
        <button class="btn wide" id="out">Log out</button>`;
      $('out').onclick = async () => { await api('POST', '/api/auth/logout'); location.reload(); };
      return;
    }
    $('actions').innerHTML = '<button class="btn primary wide" id="accept">Accept and join</button>';
    $('accept').onclick = async () => {
      try { await api('POST', '/api/invites/accept', { token }); location.replace('./app'); }
      catch (err) { showError(err.message); }
    };
  })();
}
