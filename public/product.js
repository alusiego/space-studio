// Product records for the catalog: one shape for built-in items, company products and platform products.
// cleanProduct() is the single gatekeeper. The server runs it on every save, and the browser
// runs it on product copies stored inside designs, so a bad record never gets drawn or saved.
import { ROOMS } from './catalog.js';

/** Shapes the 2D plan and 3D view know how to draw. */
export const SHAPES = ['cabinet', 'drawers', 'sink', 'appliance', 'range', 'oven', 'microwave', 'island', 'stool',
  'bathtub', 'shower', 'toilet', 'vanity', 'mirror', 'rail', 'crib', 'armchair', 'shelf', 'rug', 'desk', 'chair',
  'bookcase', 'sofa', 'plant', 'lamp', 'hood', 'hood-island', 'glass-cabinet', 'wine', 'aquarium', 'aquarium-low', 'heater'];
export const CATEGORIES = { cabinets: 'Cabinets', appliances: 'Appliances', fixtures: 'Fixtures', furniture: 'Furniture', storage: 'Storage', lighting: 'Lighting', decor: 'Decor' };
export const ROLES = { '': 'Nothing special', sink: 'Kitchen sink', stove: 'Cooker / oven', fridge: 'Fridge', toilet: 'Toilet', basin: 'Washbasin', crib: 'Crib', desk: 'Desk', 'wall-shelf': 'Wall shelf', hood: 'Extractor hood', aquarium: 'Aquarium', heater: 'Heater' };
export const MOUNTS = { floor: 'Stands on the floor', wall: 'Against / on a wall', worktop: 'Sits on a worktop' };
export const AVAILABILITY = { 'in-stock': 'In stock', 'made-to-order': 'Made to order', 'pre-order': 'Pre-order', discontinued: 'Discontinued' };
export const NEEDS = { electric: 'Electric socket', water: 'Water supply', drain: 'Drain', gas: 'Gas', vent: 'Vent / extraction' };

/** The groups shown on product pages and in the product form, in order. */
export const GROUPS = [
  ['identity', 'Identity'], ['dimensions', 'Dimensions'], ['appearance', 'Appearance'], ['material', 'Material'],
  ['geometry', 'Geometry'], ['pricing', 'Pricing'], ['availability', 'Availability'], ['compatibility', 'Compatibility'],
  ['documentation', 'Documentation'],
];

export class ProductError extends Error {}
const bad = msg => { throw new ProductError(msg); };
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
const HEX = /^#[0-9a-f]{6}$/i;

function text(v, label, max, required = false) {
  if (v == null || v === '') { if (required) bad(`${label} is required.`); return ''; }
  if (typeof v !== 'string') bad(`${label} must be text.`);
  if (CONTROL.test(v)) bad(`${label} contains characters that aren't allowed.`);
  const t = v.trim().replace(/[ \t]+/g, ' ');
  if (required && !t) bad(`${label} is required.`);
  if (t.length > max) bad(`${label} must be ${max} characters or fewer.`);
  return t;
}
function num(v, label, min, max, { required = false, decimals = 1 } = {}) {
  if (v == null || v === '') { if (required) bad(`${label} is required.`); return null; }
  const n = typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) bad(`${label} must be a number.`);
  if (n < min || n > max) bad(`${label} must be between ${min} and ${max}.`);
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}
function pick(v, label, table, fallback) {
  if (v == null || v === '') return fallback;
  if (typeof v !== 'string' || !own(table, v)) bad(`${label} isn't one of the allowed choices.`);
  return v;
}
function color(v, label, fallback) {
  if (v == null || v === '') return fallback;
  if (typeof v !== 'string' || !HEX.test(v)) bad(`${label} must be a colour like #aabbcc.`);
  return v.toLowerCase();
}
/** Only plain https links to real hosts: no javascript:, data:, passwords in the link, or local addresses. */
export function cleanUrl(v, label = 'Link') {
  if (v == null || v === '') return '';
  const t = text(v, label, 500);
  let u;
  try { u = new URL(t); } catch { bad(`${label} must be a full web address starting with https://`); }
  if (u.protocol !== 'https:') bad(`${label} must start with https://`);
  if (u.username || u.password) bad(`${label} can't contain a username or password.`);
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) || /^(localhost|.*\.local|.*\.internal)$/i.test(u.hostname)) bad(`${label} must point to a public website.`);
  return u.href;
}

/**
 * Check and tidy a product from anywhere (a form, the API, a design file).
 * Returns a fresh object with only known fields; throws ProductError with a plain message.
 */
export function cleanProduct(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) bad('Product must be an object.');
  const g = k => (own(input, k) && input[k] && typeof input[k] === 'object' && !Array.isArray(input[k]) ? input[k] : {});
  const id = g('identity'), dim = g('dimensions'), look = g('appearance'), mat = g('material'), geo = g('geometry'),
    price = g('pricing'), avail = g('availability'), comp = g('compatibility'), doc = g('documentation');

  const roomType = typeof id.roomType === 'string' && own(ROOMS, id.roomType) ? id.roomType : bad('Pick a room for this product.');
  const mount = pick(dim.mount, 'Mounting', MOUNTS, 'floor');
  let lift = num(dim.lift, 'Height off the floor', 0, 250) ?? 0;
  if (mount === 'worktop' && lift === 0) lift = 92;
  if (mount === 'floor') lift = 0;

  const finishes = Array.isArray(look.finishes) ? look.finishes : look.finishes == null ? [] : bad('Finishes must be a list.');
  if (finishes.length > 8) bad('Up to 8 finishes per product.');
  const needs = Array.isArray(comp.needs) ? comp.needs : comp.needs == null ? [] : bad('Needs must be a list.');
  if (needs.length > 5) bad('Too many needs.');
  const regions = Array.isArray(avail.regions) ? avail.regions : avail.regions == null ? [] : bad('Regions must be a list.');
  if (regions.length > 20) bad('Up to 20 regions.');

  return {
    identity: {
      name: text(id.name, 'Name', 80, true),
      brand: text(id.brand, 'Brand', 40),
      model: text(id.model, 'Model', 60),
      sku: text(id.sku, 'SKU', 40),
      category: pick(id.category, 'Category', CATEGORIES, 'furniture'),
      roomType,
      role: pick(id.role, 'Works as', ROLES, ''),
      description: text(id.description, 'Description', 500),
    },
    dimensions: {
      w: num(dim.w, 'Width', 5, 500, { required: true }),
      d: num(dim.d, 'Depth', 2, 500, { required: true }),
      h: num(dim.h, 'Height', 1, 400, { required: true }),
      lift,
      mount,
    },
    appearance: {
      color: color(look.color, 'Main colour', '#d9d4cc'),
      finishes: finishes.map((f, i) => {
        if (!f || typeof f !== 'object') bad(`Finish ${i + 1} is not valid.`);
        return { name: text(f.name, `Finish ${i + 1} name`, 30, true), color: color(f.color, `Finish ${i + 1} colour`, '#d9d4cc') };
      }),
    },
    material: { body: text(mat.body, 'Body material', 60), front: text(mat.front, 'Front material', 60), top: text(mat.top, 'Top material', 60) },
    geometry: { shape: pick(geo.shape, 'Shape', Object.fromEntries(SHAPES.map(s => [s, s])), 'cabinet') },
    pricing: {
      price: num(price.price, 'Price', 0, 1_000_000, { decimals: 2 }),
      currency: 'USD',
      note: text(price.note, 'Price note', 80),
    },
    availability: {
      status: pick(avail.status, 'Availability', AVAILABILITY, 'in-stock'),
      leadTimeWeeks: num(avail.leadTimeWeeks, 'Lead time', 0, 52, { decimals: 0 }),
      regions: [...new Set(regions.map((r, i) => text(r, `Region ${i + 1}`, 30, true)))],
    },
    compatibility: {
      needs: [...new Set(needs.map(n => pick(n, 'Needs', NEEDS)))],
      clearanceFront: num(comp.clearanceFront, 'Free space in front', 0, 200),
      fitsWith: text(comp.fitsWith, 'Fits with', 200),
    },
    documentation: { sourceUrl: cleanUrl(doc.sourceUrl, "Maker's page") },
  };
}

/** Turn a stored product into the small item record the planner draws. */
export function toItem(ref, p) {
  const { identity: id, dimensions: dim } = p;
  return {
    ref, name: id.brand && !id.name.toLowerCase().startsWith(id.brand.toLowerCase()) ? `${id.brand} ${id.name}` : id.name,
    ...(id.brand ? { brand: id.brand, model: id.model || id.name } : {}),
    w: dim.w, d: dim.d, h: dim.h,
    ...(dim.lift ? { lift: dim.lift } : {}),
    ...(dim.mount !== 'floor' ? { wall: true } : {}),
    ...(dim.mount === 'worktop' ? { onTop: true } : {}),
    shape: p.geometry.shape, color: p.appearance.color,
    ...(p.pricing.price != null ? { price: p.pricing.price } : {}),
    ...(id.role ? { role: id.role } : {}),
    ...(p.documentation.sourceUrl ? { source: p.documentation.sourceUrl } : {}),
    custom: true,
  };
}

/** A built-in catalog item shown in the same product layout (fields we don't know stay empty). */
export function fromBuiltIn(item, roomType) {
  const category = item.role === 'stove' || item.role === 'fridge' || ['appliance', 'oven', 'microwave', 'range'].includes(item.shape) ? 'appliances'
    : ['cabinet', 'drawers', 'sink', 'island'].includes(item.shape) && roomType === 'kitchen' ? 'cabinets'
    : ['bathtub', 'shower', 'toilet', 'vanity', 'mirror', 'rail'].includes(item.shape) ? 'fixtures'
    : item.shape === 'lamp' ? 'lighting' : item.shape === 'plant' || item.shape === 'rug' ? 'decor'
    : ['bookcase', 'shelf', 'cabinet', 'drawers'].includes(item.shape) ? 'storage' : 'furniture';
  return {
    identity: { name: item.name, brand: item.brand || '', model: item.model || '', sku: '', category, roomType, role: item.role || '', description: item.note || '' },
    dimensions: { w: item.w, d: item.d, h: item.h, lift: item.lift || 0, mount: item.onTop ? 'worktop' : item.wall ? 'wall' : 'floor' },
    appearance: { color: item.color, finishes: [] },
    material: { body: '', front: '', top: '' },
    geometry: { shape: item.shape },
    pricing: { price: item.price ?? null, currency: 'USD', note: item.brand ? "Check the maker for today's price" : 'Guide price' },
    availability: { status: 'in-stock', leadTimeWeeks: null, regions: [] },
    compatibility: { needs: [], clearanceFront: null, fitsWith: '' },
    documentation: { sourceUrl: item.source || '' },
  };
}

/** Designs keep a copy of each custom product they use, so they still draw if the product changes later. */
export const MAX_DESIGN_PRODUCTS = 100;
export const CUSTOM_REF = /^c:[A-Za-z0-9_-]{8,24}$/;
export function cleanDesignProducts(map) {
  if (map == null) return null;
  if (typeof map !== 'object' || Array.isArray(map)) bad('Design products must be an object.');
  const keys = Object.keys(map);
  if (keys.length > MAX_DESIGN_PRODUCTS) bad(`A design can use up to ${MAX_DESIGN_PRODUCTS} custom products.`);
  const out = Object.create(null);
  for (const k of keys) {
    if (!CUSTOM_REF.test(k)) bad('Custom product id is not valid.');
    out[k] = cleanProduct(map[k]);
  }
  return out;
}
