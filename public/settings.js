// User settings, kept on this device. Every page calls applyTheme() so the look follows the settings.
const KEY = 'mnss:settings';

export const DEFAULTS = {
  units: 'cm',            // 'cm' | 'in'
  currency: 'USD',
  rate: 1,                // how many of `currency` per 1 USD (prices are stored in USD)
  theme: 'system',        // 'system' | 'light' | 'dark'
  textSize: 'normal',     // 'normal' | 'large'
  reduceMotion: false,
  defaultRoom: 'kitchen',
  defaultView: 'split',   // 'split' | 'plan' | '3d'
  snap: 5,                // 0 (off), 1, 5 or 10 cm
  labels: true,           // item names on the plan
  lighting: 'day',        // 'day' | 'overcast' | 'golden' | 'studio' | 'office' | 'evening' | 'night' | 'candle'
  quality: 'high',        // 'high' | 'low'
  jayMode: 'replace',     // 'replace' current design or 'new' design
  autosave: true,         // keep unsaved changes on this device
  warnOnLeave: true,
};

export const CURRENCIES = {
  USD: { symbol: '$', name: 'US dollar' },
  NGN: { symbol: '₦', name: 'Nigerian naira' },
  GBP: { symbol: '£', name: 'British pound' },
  EUR: { symbol: '€', name: 'Euro' },
  CAD: { symbol: 'CA$', name: 'Canadian dollar' },
  GHS: { symbol: 'GH₵', name: 'Ghanaian cedi' },
  KES: { symbol: 'KSh', name: 'Kenyan shilling' },
  ZAR: { symbol: 'R', name: 'South African rand' },
  PHP: { symbol: '₱', name: 'Philippine peso' },
  AED: { symbol: 'AED ', name: 'UAE dirham' },
};

// Visitors in the US (and Liberia, Myanmar) get feet and inches by default; everyone can change it.
function localDefaults() {
  try {
    const lang = (navigator.languages?.[0] || navigator.language || '').toUpperCase();
    if (/-(US|LR|MM)$/.test(lang)) return { units: 'in' };
  } catch { /* no navigator in tests */ }
  return {};
}

export function getSettings() {
  try { return { ...DEFAULTS, ...localDefaults(), ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; }
  catch { return { ...DEFAULTS, ...localDefaults() }; }
}

export function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full or blocked */ }
  applyTheme(next);
  return next;
}

export function resetSettings() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  applyTheme(DEFAULTS);
  return { ...DEFAULTS, ...localDefaults() };
}

export function applyTheme(s = getSettings()) {
  const root = document.documentElement;
  const dark = s.theme === 'dark' || (s.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.text = s.textSize;
  root.dataset.motion = s.reduceMotion ? 'reduce' : 'normal';
}

/** Show a length in the chosen unit. Lengths are always stored in centimetres. */
export function len(cm, s = getSettings()) {
  if (s.units === 'in') {
    const inches = Math.round(cm / 2.54); // round first, so 35.98″ shows as 3′ 0″, never 2′ 12″
    return inches >= 24 ? `${Math.floor(inches / 12)}′ ${inches % 12}″` : `${inches}″`;
  }
  return `${Math.round(cm)} cm`;
}
export function size3(w, d, h, s = getSettings()) {
  if (s.units === 'in') return `${Math.round(w / 2.54)}×${Math.round(d / 2.54)}×${Math.round(h / 2.54)} in`;
  return `${w}×${d}×${h} cm`;
}
export const toUnit = (cm, s = getSettings()) => s.units === 'in' ? Math.round(cm / 2.54 * 10) / 10 : Math.round(cm);
export const fromUnit = (v, s = getSettings()) => s.units === 'in' ? Math.round(v * 2.54) : Math.round(v);

/** Show a USD guide price in the chosen currency. */
export function money(usd, s = getSettings()) {
  const c = CURRENCIES[s.currency] || CURRENCIES.USD;
  const rate = s.currency === 'USD' ? 1 : Number(s.rate) > 0 ? Number(s.rate) : null;
  if (!rate) return '$' + Math.round(usd).toLocaleString('en-US');
  return c.symbol + Math.round(usd * rate).toLocaleString('en-US');
}

if (typeof document !== "undefined") applyTheme();
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme()); } catch { /* old browsers */ }
