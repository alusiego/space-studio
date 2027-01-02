// Small hand-drawn style icons for the four rooms, plus the logo.
const stroke = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';

export const LOGO = `<svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true">
  <rect x="1" y="1" width="38" height="38" rx="10" fill="#111111"/>
  <path d="M10 30V10l10 12 10-12v20" fill="none" stroke="#ffffff" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
  <path d="M20 22v8" stroke="#C9A646" stroke-width="3" stroke-linecap="round"/>
</svg>`;

export const ROOM_ICONS = {
  kitchen: `<svg viewBox="0 0 32 32" ${stroke}><rect x="4" y="14" width="24" height="13" rx="1.5"/><path d="M4 18h24M16 18v9M11 22h2M19 22h2"/><rect x="7" y="5" width="8" height="6" rx="1"/><path d="M21 5v6M24 5v6"/></svg>`,
  bathroom: `<svg viewBox="0 0 32 32" ${stroke}><path d="M4 16h24v3a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z"/><path d="M8 16V7a3 3 0 0 1 6 0"/><path d="M9 25l-1 3M23 25l1 3"/></svg>`,
  nursery: `<svg viewBox="0 0 32 32" ${stroke}><path d="M5 9v18M27 9v18M5 24h22M5 13h22"/><path d="M9 13v11M13 13v11M17 13v11M21 13v11M25 13v11"/><circle cx="16" cy="6" r="2"/></svg>`,
  office: `<svg viewBox="0 0 32 32" ${stroke}><rect x="6" y="5" width="20" height="12" rx="1.5"/><path d="M13 21h6M16 17v4M3 25h26"/></svg>`,
};
