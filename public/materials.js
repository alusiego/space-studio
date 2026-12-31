// Real-world finishes for the 3D view, with physically based values.
// Sources: measured metal reflectance (Filament / Google "Crafting physically-based materials": silver 250,249,245,
// aluminium 244,245,245, iron 192,189,186, copper 251,216,184, gold 255,220,157, brass 244,228,173), the PBR rule that
// non-metals stay between about 10 and 240 in sRGB, clearcoat for lacquer and varnish, anisotropy for brushed metal,
// sheen for fabric, and common wood species colours (oak tan, walnut chocolate, maple cream, cherry pink-brown,
// teak golden, ash pale grey-beige, espresso near-black).
//
// Each finish: label, group, colour (sRGB), roughness (0 mirror … 1 chalk), metalness (0 or 1),
// optional clearcoat / clearcoatRoughness (a lacquer layer), anisotropy (brushed metal), sheen (fabric),
// transmission (glass), tex (procedural texture), tint (true = uses the item's own colour, for paint and fabric).

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

const wood = (label, color, grain, extra = {}) => ({ label, group: 'Wood', color, roughness: .58, metalness: 0, clearcoat: .3, clearcoatRoughness: .45, tex: 'wood', grain, ...extra });
const metal = (label, color, roughness, extra = {}) => ({ label, group: 'Metal', color, roughness, metalness: 1, ...extra });

export const FINISHES = Object.assign(Object.create(null), {
  // Painted and lacquered (take the item's colour)
  'matte-paint': { label: 'Matte paint', group: 'Painted', tint: true, color: '#ffffff', roughness: .86, metalness: 0 },
  'satin-paint': { label: 'Satin paint', group: 'Painted', tint: true, color: '#ffffff', roughness: .5, metalness: 0, clearcoat: .15, clearcoatRoughness: .5 },
  'gloss-lacquer': { label: 'High-gloss lacquer', group: 'Painted', tint: true, color: '#ffffff', roughness: .3, metalness: 0, clearcoat: 1, clearcoatRoughness: .04 },
  'piano-black': { label: 'Piano black lacquer', group: 'Painted', color: '#0d0d0e', roughness: .25, metalness: 0, clearcoat: 1, clearcoatRoughness: .02 },

  // Wood species (satin lacquer by default; "gloss" versions have a full clear coat)
  'white-oak': wood('White oak', '#c4a274', { rings: 34, streak: .5, contrast: .22, pores: .5 }),
  'rift-oak': wood('Rift-sawn oak', '#bf9c6c', { rings: 60, streak: .9, contrast: .14, pores: .55 }),
  'red-oak': wood('Red oak', '#b78660', { rings: 30, streak: .45, contrast: .26, pores: .6 }),
  'ash': wood('Ash (pale)', '#d6c5a8', { rings: 26, streak: .45, contrast: .2, pores: .45 }),
  'maple': wood('Maple', '#e2c79c', { rings: 70, streak: .2, contrast: .08, pores: .05 }),
  'birch': wood('Birch', '#e4d0ad', { rings: 60, streak: .2, contrast: .09, pores: .05 }),
  'cherry': wood('Cherry', '#9f5f3c', { rings: 48, streak: .3, contrast: .15, pores: .1 }),
  'walnut': wood('Walnut', '#6a4832', { rings: 36, streak: .6, contrast: .28, pores: .35 }),
  'dark-walnut': wood('Dark walnut', '#45301f', { rings: 36, streak: .6, contrast: .3, pores: .35 }),
  'teak': wood('Teak', '#a87342', { rings: 40, streak: .7, contrast: .22, pores: .3 }),
  'mahogany': wood('Mahogany', '#7a3a25', { rings: 44, streak: .8, contrast: .18, pores: .25 }),
  'pine': wood('Knotty pine', '#d7ae76', { rings: 18, streak: .3, contrast: .3, pores: 0, knots: 3 }),
  'bamboo': wood('Bamboo', '#d3b583', { rings: 90, streak: 1, contrast: .1, pores: 0, nodes: true }),
  'espresso': wood('Espresso (stained)', '#35261d', { rings: 36, streak: .5, contrast: .2, pores: .3 }),
  'wenge': wood('Wenge', '#3c2e26', { rings: 80, streak: 1, contrast: .35, pores: .2 }),
  'walnut-gloss': wood('Walnut, high gloss', '#6a4832', { rings: 36, streak: .6, contrast: .28, pores: .2 }, { roughness: .4, clearcoat: 1, clearcoatRoughness: .05 }),
  'oak-oiled': wood('Oak, natural oil (matte)', '#c09a6b', { rings: 34, streak: .5, contrast: .22, pores: .6 }, { roughness: .72, clearcoat: 0 }),
  'butcher-block': wood('Butcher block (maple)', '#d9b98a', { rings: 70, streak: .2, contrast: .12, pores: .05, strips: 9 }, { roughness: .6, clearcoat: .2 }),

  // Metals (metalness 1, colour = measured reflectance)
  'stainless-brushed': metal('Brushed stainless steel', '#c6c7c5', .34, { anisotropy: .6, tex: 'brushed' }),
  'stainless-polished': metal('Polished stainless steel', '#c6c7c5', .12),
  'chrome': metal('Polished chrome', '#d4d6d8', .04),
  'brushed-nickel': metal('Brushed nickel', '#d3ccbf', .3, { anisotropy: .6, tex: 'brushed' }),
  'aluminium': metal('Aluminium', '#e8e9e9', .38),
  'brass': metal('Polished brass', '#f4e4ad', .16),
  'brushed-brass': metal('Brushed brass', '#e9d39a', .34, { anisotropy: .6, tex: 'brushed' }),
  'copper': metal('Copper', '#fbd8b8', .24),
  'gold': metal('Gold', '#ffdc9d', .18),
  'black-stainless': metal('Black stainless steel', '#4a4b4d', .3, { anisotropy: .5, tex: 'brushed' }),
  'matte-black': { label: 'Matte black (powder coat)', group: 'Metal', color: '#1c1c1e', roughness: .62, metalness: 0 },
  'mirror': metal('Mirror', '#f2f3f3', .02),

  // Stone and worktops
  'white-quartz': { label: 'White quartz', group: 'Stone', color: '#ecebe6', roughness: .22, metalness: 0, clearcoat: .5, clearcoatRoughness: .1, tex: 'speckle', speck: { dark: '#cfcdc6', amount: .05 } },
  'grey-quartz': { label: 'Grey quartz', group: 'Stone', color: '#a9a8a3', roughness: .24, metalness: 0, clearcoat: .5, clearcoatRoughness: .1, tex: 'speckle', speck: { dark: '#7f7e79', amount: .08 } },
  'carrara': { label: 'Carrara marble', group: 'Stone', color: '#eceae6', roughness: .14, metalness: 0, clearcoat: .7, clearcoatRoughness: .06, tex: 'marble', vein: { color: '#8d8f93', width: 1, amount: .9 } },
  'calacatta': { label: 'Calacatta marble', group: 'Stone', color: '#f2eee7', roughness: .14, metalness: 0, clearcoat: .7, clearcoatRoughness: .06, tex: 'marble', vein: { color: '#a08868', width: 2.2, amount: .6 } },
  'black-granite': { label: 'Black granite', group: 'Stone', color: '#1e1f21', roughness: .18, metalness: 0, clearcoat: .7, clearcoatRoughness: .05, tex: 'speckle', speck: { dark: '#4b4c4f', amount: .22 } },
  'grey-granite': { label: 'Grey granite', group: 'Stone', color: '#8c8b88', roughness: .22, metalness: 0, clearcoat: .6, clearcoatRoughness: .08, tex: 'speckle', speck: { dark: '#2d2d2e', amount: .3 } },
  'soapstone': { label: 'Soapstone', group: 'Stone', color: '#4b4f50', roughness: .5, metalness: 0, tex: 'marble', vein: { color: '#7b8283', width: .8, amount: .5 } },
  'concrete': { label: 'Concrete', group: 'Stone', color: '#9d9b96', roughness: .86, metalness: 0, tex: 'concrete' },
  'terrazzo': { label: 'Terrazzo', group: 'Stone', color: '#e6e1d8', roughness: .3, metalness: 0, clearcoat: .4, clearcoatRoughness: .1, tex: 'terrazzo' },

  // Tiles for backsplashes (subway: 15 × 7.5 cm, laid like bricks)
  'subway-white': { label: 'White subway tile', group: 'Tile', color: '#f3f2ee', roughness: .14, metalness: 0, clearcoat: .8, clearcoatRoughness: .05, tex: 'subway', tile: { w: 15, h: 7.5, grout: '#d9d5cd', vary: .03 } },
  'subway-black': { label: 'Black subway tile', group: 'Tile', color: '#202123', roughness: .14, metalness: 0, clearcoat: .8, clearcoatRoughness: .05, tex: 'subway', tile: { w: 15, h: 7.5, grout: '#5a5a5a', vary: .05 } },
  'zellige-green': { label: 'Green zellige (handmade)', group: 'Tile', color: '#3f7a66', roughness: .12, metalness: 0, clearcoat: 1, clearcoatRoughness: .08, tex: 'subway', tile: { w: 10, h: 10, grout: '#d6d0c4', vary: .16 } },
  'zellige-white': { label: 'White zellige (handmade)', group: 'Tile', color: '#ece8df', roughness: .12, metalness: 0, clearcoat: 1, clearcoatRoughness: .08, tex: 'subway', tile: { w: 10, h: 10, grout: '#d6d0c4', vary: .07 } },
  'sage-tile': { label: 'Sage vertical tile', group: 'Tile', color: '#9fb39d', roughness: .16, metalness: 0, clearcoat: .7, clearcoatRoughness: .06, tex: 'subway', tile: { w: 7.5, h: 30, grout: '#e2ddd2', vary: .05 } },

  // Ceramic, glass, fabric
  'ceramic-gloss': { label: 'Glossy ceramic', group: 'Ceramic', tint: true, color: '#f5f5f3', roughness: .12, metalness: 0, clearcoat: .9, clearcoatRoughness: .03 },
  'ceramic-matte': { label: 'Matte ceramic', group: 'Ceramic', tint: true, color: '#efede9', roughness: .6, metalness: 0 },
  'clear-glass': { label: 'Clear glass', group: 'Glass', color: '#f4fbfb', roughness: .03, metalness: 0, transmission: .95, ior: 1.5, thickness: 1 },
  'frosted-glass': { label: 'Frosted glass', group: 'Glass', color: '#eef5f6', roughness: .45, metalness: 0, transmission: .85, ior: 1.5, thickness: 1 },
  'linen': { label: 'Linen fabric', group: 'Fabric', tint: true, color: '#cdbfa8', roughness: .92, metalness: 0, sheen: .8, sheenRoughness: .8 },
  'velvet': { label: 'Velvet', group: 'Fabric', tint: true, color: '#5b6b7a', roughness: .85, metalness: 0, sheen: 1, sheenRoughness: .35 },
  'leather': { label: 'Leather', group: 'Fabric', tint: true, color: '#7a4b2e', roughness: .5, metalness: 0, clearcoat: .2, clearcoatRoughness: .4 },
});

/** Floors: each one is a finish laid in planks or tiles. Keys are stored in designs, so never rename one. */
export const FLOOR_FINISHES = Object.assign(Object.create(null), {
  oak: { label: 'Light oak planks', finish: 'white-oak', lay: 'planks' },
  walnut: { label: 'Walnut planks', finish: 'walnut', lay: 'planks' },
  'herringbone-oak': { label: 'Herringbone oak', finish: 'white-oak', lay: 'herringbone' },
  'ash-planks': { label: 'Pale ash planks', finish: 'ash', lay: 'planks' },
  tile: { label: 'Grey tile', finish: 'grey-quartz', lay: 'tiles', tile: 60, grout: '#8e8e8b' },
  'marble-tile': { label: 'Marble tile', finish: 'carrara', lay: 'tiles', tile: 60, grout: '#d6d3cd' },
  'checker': { label: 'Black and white checker', finish: 'ceramic-matte', lay: 'checker', tile: 30 },
  carpet: { label: 'Soft carpet', finish: null, color: '#e4d9cc', lay: 'carpet' },
  concrete: { label: 'Concrete', finish: 'concrete', lay: 'plain' },
  'polished-concrete': { label: 'Polished concrete', finish: 'concrete', lay: 'plain', polish: true },
  terrazzo: { label: 'Terrazzo', finish: 'terrazzo', lay: 'tiles', tile: 60, grout: '#d9d3c8' },
});

/** Choices for the room-wide finish menus. */
export const SLOTS = {
  worktop: { label: 'Worktop', groups: ['Stone', 'Wood'], default: 'white-quartz' },
  handles: { label: 'Handles and taps', groups: ['Metal'], default: 'stainless-brushed' },
  backsplash: { label: 'Backsplash', groups: ['Tile', 'Stone'], default: 'subway-white' },
  appliances: { label: 'Appliances', only: ['stainless-brushed', 'black-stainless', 'matte-black', 'gloss-lacquer', 'piano-black'], default: null },
};

/** Optional accessories for a room, all off unless someone turns them on. */
export const EXTRAS = { backsplash: 'Tiled backsplash', pendants: 'Pendant lights over the island', leds: 'LED strips under cabinets and plinths' };

export const isFinish = id => typeof id === 'string' && own(FINISHES, id);
export const isFloor = id => typeof id === 'string' && own(FLOOR_FINISHES, id);

/** Finishes grouped for a menu, optionally limited to some groups or ids. */
export function finishMenu({ groups, only } = {}) {
  const out = {};
  for (const [id, f] of Object.entries(FINISHES)) {
    if (only && !only.includes(id)) continue;
    if (groups && !groups.includes(f.group)) continue;
    (out[f.group] ||= []).push([id, f.label]);
  }
  return out;
}

/** Light colour for a colour temperature in kelvin (warm 2700 K … daylight 6500 K). Tanner Helland's approximation. */
export function kelvin(k) {
  const n = Number(k);
  const t = (Number.isFinite(n) ? Math.max(1000, Math.min(40000, n)) : 6500) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
