// Small hand-drawn style icons for the four rooms, plus the logo.
const stroke = 'fill="none" stroke="#c8643b" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';

export const LOGO = `<svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true">
  <path d="M20 1.5 37.5 11.5v18L20 39.5 2.5 29.5v-18z" fill="#1f2a2e"/>
  <path d="M5.5 12.6 20 4.6v15.6L5.5 28.2z" fill="#f2e6d8"/>
  <path d="M20 4.6l14.5 8v15.6L20 20.2z" fill="#c8643b"/>
  <path d="M20 20.2l14.5 8L20 36.2 5.5 28.2z" fill="#6f8f7a"/>
  <path d="M9.6 16.6l5-2.8v9.4l-5 2.8z" fill="#1f2a2e"/>
</svg>`;

export const ROOM_ICONS = {
  kitchen: `<svg viewBox="0 0 32 32" ${stroke}><rect x="4" y="14" width="24" height="13" rx="1.5"/><path d="M4 18h24M16 18v9M11 22h2M19 22h2"/><rect x="7" y="5" width="8" height="6" rx="1"/><path d="M21 5v6M24 5v6"/></svg>`,
  bathroom: `<svg viewBox="0 0 32 32" ${stroke}><path d="M4 16h24v3a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z"/><path d="M8 16V7a3 3 0 0 1 6 0"/><path d="M9 25l-1 3M23 25l1 3"/></svg>`,
  nursery: `<svg viewBox="0 0 32 32" ${stroke}><path d="M5 9v18M27 9v18M5 24h22M5 13h22"/><path d="M9 13v11M13 13v11M17 13v11M21 13v11M25 13v11"/><circle cx="16" cy="6" r="2"/></svg>`,
  office: `<svg viewBox="0 0 32 32" ${stroke}><rect x="6" y="5" width="20" height="12" rx="1.5"/><path d="M13 21h6M16 17v4M3 25h26"/></svg>`,
};
