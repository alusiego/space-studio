import { ROOMS } from './catalog.js';
import { LOGO, ROOM_ICONS } from './icons.js';
import { recentDesigns } from './storage.js';
import './settings.js';
import { whoAmI } from './api.js';

document.getElementById('brand').insertAdjacentHTML('afterbegin', LOGO);
document.getElementById('year').textContent = new Date().getFullYear();

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

document.getElementById('room-cards').innerHTML = Object.entries(ROOMS).map(([key, r]) => `
  <a class="room-card" href="./planner?room=${key}">
    <span class="icon">${ROOM_ICONS[key] || ''}</span>
    <h3>${esc(r.label)}</h3>
    <p>${esc(r.blurb)}</p>
    <span class="go">Start a ${esc(r.label.toLowerCase())} →</span>
  </a>`).join('') + `
  `;

const recent = recentDesigns();
if (recent.length) {
  document.getElementById('recent-section').hidden = false;
  document.getElementById('recent').innerHTML = recent.map(d => `
    <a href="./planner?id=${encodeURIComponent(d.id)}"><strong>${esc(d.name)}</strong>
    <small>${esc(ROOMS[d.roomType]?.label || '')} · ${new Date(d.updated).toLocaleDateString()}</small></a>`).join('');
}

document.getElementById('hero-jay').addEventListener('submit', e => {
  const v = document.getElementById('hero-jay-text').value.trim();
  if (v.length < 3) { e.preventDefault(); document.getElementById('hero-jay-text').focus(); }
});

whoAmI().then(me => {
  if (me) document.getElementById('account-links').innerHTML = '<a class="btn primary" href="./app">My dashboard</a>';
});
