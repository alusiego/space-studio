import { getSettings, saveSettings, resetSettings, CURRENCIES } from './settings.js';
import { ROOMS } from './catalog.js';
import { LOGO } from './icons.js';
import { recentDesigns } from './storage.js';

const $ = id => document.getElementById(id);
$('brand').innerHTML = LOGO;
$('currency').innerHTML = Object.entries(CURRENCIES).map(([k, c]) => `<option value="${k}">${k} · ${c.name}</option>`).join('');
$('default-room').innerHTML = Object.entries(ROOMS).map(([k, r]) => `<option value="${k}">${r.label}</option>`).join('');

const form = $('form');
function fill() {
  const s = getSettings();
  for (const el of form.elements) {
    if (!el.name || !(el.name in s)) continue;
    if (el.type === 'checkbox') el.checked = !!s[el.name];
    else el.value = s[el.name] === 1 && el.name === 'rate' && s.currency === 'USD' ? '' : s[el.name];
  }
  $('rate-row').hidden = s.currency === 'USD';
}
fill();

let t;
function toast(msg) { const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(t); t = setTimeout(() => el.classList.remove('show'), 2200); }

form.addEventListener('change', e => {
  const el = e.target;
  if (!el.name) return;
  let value = el.type === 'checkbox' ? el.checked : el.value;
  if (el.name === 'snap') value = Number(value);
  if (el.name === 'rate') value = value === '' ? 1 : Math.max(0, Number(value));
  saveSettings({ [el.name]: value });
  $('rate-row').hidden = getSettings().currency === 'USD';
  toast('Saved');
});

$('reset').onclick = () => { resetSettings(); fill(); toast('Settings reset'); };

$('export').onclick = async () => {
  const list = recentDesigns();
  if (!list.length) { toast('No saved designs on this device yet.'); return; }
  const designs = [];
  for (const d of list) {
    try { const r = await fetch(`./api/designs/${encodeURIComponent(d.id)}`); if (r.ok) designs.push(await r.json()); } catch { /* skip */ }
  }
  const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), designs }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'my-next-space-designs.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

$('forget').onclick = () => {
  if (!confirm('Remove your edit keys, drafts and settings from this browser? Saved designs stay online, but you will not be able to change them from here.')) return;
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('space-studio:') || k.startsWith('mnss:')) localStorage.removeItem(k);
  } catch { /* ignore */ }
  resetSettings(); fill(); toast('This device has been forgotten.');
};
