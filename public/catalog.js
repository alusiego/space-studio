// My Next Space Studio catalog: room types and the items people can place in them.
// Sizes are in centimetres: w = width (left-right), d = depth (front-back), h = height.
// lift = height above the floor (for wall-mounted things like wall cabinets or mirrors).
// wall = true means the item snaps flat against the nearest wall.
// onTop = true means it sits on a worktop (the checker warns if nothing is under it).
// blind = length (cm) at the corner end with no door: that part is meant to sit behind the cabinets on the other wall.
// price = rough guide price in USD, used for the estimate list.

export const STRUCTURE = [
  { ref: 'door', name: 'Door', w: 90, d: 10, h: 210, price: 0, color: '#b9935a', shape: 'door', wall: true, structure: true },
  { ref: 'window', name: 'Window', w: 120, d: 10, h: 120, lift: 90, price: 0, color: '#bcd7ea', shape: 'window', wall: true, structure: true },
];

// Built on a null prototype so names like __proto__ or constructor are never mistaken for rooms.
export const ROOMS = Object.assign(Object.create(null), {
  kitchen: {
    label: 'Kitchen',
    blurb: 'Cabinets, appliances, an island and a work triangle check.',
    room: { w: 420, d: 360, h: 260 },
    wallColor: '#f3efe7',
    floor: 'oak',
    items: [
      { ref: 'base-30', name: 'Base cabinet 30', w: 30, d: 60, h: 90, price: 210, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'base-45', name: 'Base cabinet 45', w: 45, d: 60, h: 90, price: 270, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'corner-blind', name: 'Blind corner cabinet 105', w: 105, d: 60, h: 90, price: 540, color: '#ffffff', shape: 'cabinet', wall: true, blind: 60, note: 'Goes in a corner: the hidden 60 cm sits behind the cabinets on the other wall, the door is on the open 45 cm.' },
      { ref: 'base-60', name: 'Base cabinet 60', w: 60, d: 60, h: 90, price: 320, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'base-90', name: 'Base cabinet 90', w: 90, d: 60, h: 90, price: 420, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'drawers-60', name: 'Drawer unit 60', w: 60, d: 60, h: 90, price: 460, color: '#ffffff', shape: 'drawers', wall: true },
      { ref: 'sink-90', name: 'Sink unit 90', w: 90, d: 60, h: 90, price: 610, color: '#ffffff', shape: 'sink', wall: true, role: 'sink' },
      { ref: 'wall-30', name: 'Wall cabinet 30', w: 30, d: 35, h: 72, lift: 145, price: 150, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'wall-45', name: 'Wall cabinet 45', w: 45, d: 35, h: 72, lift: 145, price: 185, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'wall-60', name: 'Wall cabinet 60', w: 60, d: 35, h: 72, lift: 145, price: 220, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'wall-90', name: 'Wall cabinet 90', w: 90, d: 35, h: 72, lift: 145, price: 290, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'tall-60', name: 'Tall pantry 60', w: 60, d: 60, h: 220, price: 780, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'fridge', name: 'Fridge freezer', w: 70, d: 68, h: 190, price: 1100, color: '#d9dde2', shape: 'appliance', wall: true, role: 'fridge' },
      { ref: 'range', name: 'Range cooker 60', w: 60, d: 62, h: 91, price: 900, color: '#2c3035', shape: 'range', wall: true, role: 'stove' },
      { ref: 'dishwasher', name: 'Dishwasher 60', w: 60, d: 58, h: 85, price: 550, color: '#d9dde2', shape: 'appliance', wall: true },
      { ref: 'hood-60', name: 'Chimney extractor hood 60', w: 60, d: 50, h: 95, lift: 160, price: 450, color: '#c6c7c5', shape: 'hood', wall: true, role: 'hood', note: 'Hang 55-80 cm above the hob (gas 65 cm+). At least as wide as the cooker.' },
      { ref: 'hood-90', name: 'Chimney extractor hood 90', w: 90, d: 50, h: 95, lift: 160, price: 650, color: '#c6c7c5', shape: 'hood', wall: true, role: 'hood', note: 'Wider than a 60 cm cooker: catches more steam and grease.' },
      { ref: 'island-hood', name: 'Island extractor hood 90', w: 90, d: 60, h: 90, lift: 165, price: 1200, color: '#c6c7c5', shape: 'hood-island', role: 'hood', note: 'Hangs from the ceiling over an island hob.' },
      { ref: 'wall-glass-60', name: 'Glass-front wall cabinet 60 (lit)', w: 60, d: 35, h: 72, lift: 145, price: 340, color: '#ffffff', shape: 'glass-cabinet', wall: true, note: 'Glass doors with LED lighting inside.' },
      { ref: 'wall-glass-90', name: 'Glass-front wall cabinet 90 (lit)', w: 90, d: 35, h: 72, lift: 145, price: 460, color: '#ffffff', shape: 'glass-cabinet', wall: true, note: 'Glass doors with LED lighting inside.' },
      { ref: 'open-shelf-90', name: 'Open shelf 90', w: 90, d: 25, h: 4, lift: 150, price: 120, color: '#c4a274', shape: 'shelf', wall: true },
      { ref: 'wine-60', name: 'Wine cooler 60 (under worktop)', w: 60, d: 57, h: 82, price: 900, color: '#2a2c2f', shape: 'wine', wall: true, note: 'Glass door, about 40 bottles. Fits under the worktop.' },
      { ref: 'aquarium-120', name: 'Aquarium 120 on stand', w: 120, d: 45, h: 150, price: 1600, color: '#2b2f33', shape: 'aquarium', wall: true, role: 'aquarium', note: 'About 240 litres: over 250 kg when full, so it needs a solid floor, a socket nearby, and no direct sun or cooker heat.' },
      { ref: 'aquarium-island', name: 'Island-end aquarium 90', w: 90, d: 40, h: 92, price: 1900, color: '#2b2f33', shape: 'aquarium-low', role: 'aquarium', note: 'Built into the end of an island. About 120 litres.' },
      { ref: 'island', name: 'Kitchen island', w: 180, d: 90, h: 92, price: 1800, color: '#3f5a73', shape: 'island' },
      { ref: 'heater-panel', name: 'Wall panel heater', w: 80, d: 10, h: 50, lift: 15, price: 260, color: '#f2f2f0', shape: 'heater', wall: true, role: 'heater', note: 'Keep 90 cm (3 ft) clear in front of anything that can burn. Hard-wired on its own circuit.' },
      { ref: 'stool', name: 'Bar stool', w: 40, d: 40, h: 75, price: 120, color: '#8a6a4a', shape: 'stool' },
      { ref: 'pana-nr-bx471', brand: 'Panasonic', model: 'NR-BX471', name: 'Panasonic NR-BX471 fridge', w: 68.6, d: 69.5, h: 179, color: '#c9ced3', shape: 'appliance', wall: true, role: 'fridge', note: '2-door bottom freezer. 686 × 695 × 1790 mm.', source: 'https://www.panasonic.com/ph/consumer/kitchen-appliance/refrigerator/2-door-bottom-freezer-refrigerator/nr-bx471cpsp.html' },
      { ref: 'sam-nv7b44205ak', brand: 'Samsung', model: 'NV7B44205AK', name: 'Samsung Dual Cook oven, in base unit', w: 60, d: 60, h: 90, color: '#1d2023', shape: 'oven', wall: true, role: 'stove', note: 'Built-in oven 595 × 596 × 570 mm, shown in a 60 cm base housing.', source: 'https://markselectrical.co.uk/nv7b44205ak/u4_samsung-built-in-electric-single-oven' },
      { ref: 'sam-ms23k3513', brand: 'Samsung', model: 'MS23K3513AS', name: 'Samsung 23 L microwave', w: 48.9, d: 37.4, h: 27.5, lift: 92, color: '#2a2d31', shape: 'microwave', wall: true, onTop: true, note: 'Freestanding, sits on the worktop. 489 × 275 × 374 mm.', source: 'https://www.samsung.com/africa_en/microwave-ovens/solo/microwave-solo-ms23k3513ak-eu' },
      { ref: 'ikea-metod-60', brand: 'IKEA', model: 'METOD 60×60×80', name: 'IKEA METOD base cabinet 60', w: 60, d: 60, h: 92, color: '#ffffff', shape: 'cabinet', wall: true, note: 'Frame 60 × 60 × 80 cm; shown with 8 cm legs and a worktop.', source: 'https://www.ikea.com/sg/en/p/metod-base-cabinet-white-90270889/' },
    ],
  },
  bathroom: {
    label: 'Bathroom',
    blurb: 'Tubs, showers, vanities, with space checks in front of each fixture.',
    room: { w: 300, d: 250, h: 250 },
    wallColor: '#eef3f4',
    floor: 'tile',
    items: [
      { ref: 'bathtub', name: 'Bathtub 170', w: 170, d: 75, h: 58, price: 700, color: '#ffffff', shape: 'bathtub', wall: true },
      { ref: 'shower', name: 'Shower 90×90', w: 90, d: 90, h: 200, price: 850, color: '#cfe3ea', shape: 'shower', wall: true },
      { ref: 'toilet', name: 'Toilet', w: 38, d: 65, h: 78, price: 300, color: '#ffffff', shape: 'toilet', wall: true, role: 'toilet' },
      { ref: 'vanity-80', name: 'Vanity 80', w: 80, d: 46, h: 85, price: 520, color: '#c8b08c', shape: 'vanity', wall: true, role: 'basin' },
      { ref: 'vanity-120', name: 'Double vanity 120', w: 120, d: 46, h: 85, price: 890, color: '#c8b08c', shape: 'vanity', wall: true, role: 'basin' },
      { ref: 'mirror', name: 'Mirror cabinet', w: 70, d: 14, h: 70, lift: 110, price: 180, color: '#e6eef2', shape: 'mirror', wall: true },
      { ref: 'towel-rail', name: 'Heated towel rail', w: 50, d: 8, h: 100, lift: 40, price: 160, color: '#9aa3ab', shape: 'rail', wall: true },
      { ref: 'heater-panel', name: 'Wall panel heater', w: 80, d: 10, h: 50, lift: 15, price: 260, color: '#f2f2f0', shape: 'heater', wall: true, role: 'heater', note: 'Keep 90 cm (3 ft) clear in front of anything that can burn. Hard-wired on its own circuit.' },
      { ref: 'bath-tall', name: 'Tall storage unit', w: 40, d: 30, h: 170, price: 260, color: '#c8b08c', shape: 'cabinet', wall: true },
    ],
  },
  nursery: {
    label: 'Baby nursery',
    blurb: 'Crib, changing station and storage, with baby-safety checks.',
    room: { w: 320, d: 300, h: 250 },
    wallColor: '#f6ede4',
    floor: 'carpet',
    items: [
      { ref: 'crib', name: 'Crib', w: 130, d: 70, h: 90, price: 350, color: '#f2f2f2', shape: 'crib', role: 'crib' },
      { ref: 'changing', name: 'Changing table', w: 90, d: 55, h: 95, price: 240, color: '#e9d8c4', shape: 'drawers', wall: true },
      { ref: 'dresser', name: 'Dresser', w: 100, d: 50, h: 80, price: 330, color: '#e9d8c4', shape: 'drawers', wall: true },
      { ref: 'wardrobe', name: 'Wardrobe', w: 100, d: 55, h: 190, price: 480, color: '#e9d8c4', shape: 'cabinet', wall: true },
      { ref: 'glider', name: 'Glider chair', w: 75, d: 80, h: 100, price: 420, color: '#a7b9a1', shape: 'armchair' },
      { ref: 'toy-box', name: 'Toy storage', w: 80, d: 40, h: 60, price: 110, color: '#f0c987', shape: 'cabinet', wall: true },
      { ref: 'shelf', name: 'Wall shelf', w: 80, d: 20, h: 4, lift: 140, price: 45, color: '#e9d8c4', shape: 'shelf', wall: true, role: 'wall-shelf' },
      { ref: 'heater-panel', name: 'Wall panel heater', w: 80, d: 10, h: 50, lift: 15, price: 260, color: '#f2f2f0', shape: 'heater', wall: true, role: 'heater', note: 'Keep 90 cm (3 ft) clear in front of anything that can burn. Hard-wired on its own circuit.' },
      { ref: 'rug', name: 'Round rug', w: 140, d: 140, h: 1, price: 90, color: '#d9c7e8', shape: 'rug' },
      { ref: 'ikea-sniglar-us', brand: 'IKEA', model: 'SNIGLAR 70×132', name: 'IKEA SNIGLAR crib (US size)', w: 137, d: 74, h: 84, color: '#e2c9a2', shape: 'crib', role: 'crib', note: 'Beech. Outside 137 × 74 × 84 cm, for a 70 × 132 cm mattress.', source: 'https://www.ikea.com/ca/en/p/sniglar-crib-beech-50248541/' },
      { ref: 'ikea-sniglar-eu', brand: 'IKEA', model: 'SNIGLAR 60×120', name: 'IKEA SNIGLAR cot (EU size)', w: 124, d: 66, h: 80, color: '#e2c9a2', shape: 'crib', role: 'crib', note: 'Beech. Outside 124 × 66 × 80 cm, for a 60 × 120 cm mattress.', source: 'https://www.ikea.com/ee/en/p/sniglar-cot-beech-30248537/' },
    ],
  },
  office: {
    label: 'Home office',
    blurb: 'Desks, storage and seating, with room-to-move checks.',
    room: { w: 330, d: 300, h: 260 },
    wallColor: '#eceff1',
    floor: 'walnut',
    items: [
      { ref: 'desk-140', name: 'Desk 140', w: 140, d: 70, h: 75, price: 380, color: '#9c7b58', shape: 'desk', role: 'desk' },
      { ref: 'desk-l', name: 'Standing desk 160', w: 160, d: 80, h: 75, price: 650, color: '#f0f0f0', shape: 'desk', role: 'desk' },
      { ref: 'chair', name: 'Office chair', w: 65, d: 65, h: 110, price: 290, color: '#2d3a44', shape: 'chair' },
      { ref: 'bookcase', name: 'Bookcase', w: 80, d: 35, h: 200, price: 260, color: '#9c7b58', shape: 'bookcase', wall: true },
      { ref: 'filing', name: 'Filing cabinet', w: 45, d: 55, h: 70, price: 180, color: '#6b7883', shape: 'drawers', wall: true },
      { ref: 'sofa', name: 'Two-seat sofa', w: 150, d: 85, h: 80, price: 700, color: '#7d8f9e', shape: 'sofa', wall: true },
      { ref: 'plant', name: 'Floor plant', w: 45, d: 45, h: 130, price: 70, color: '#4f7d4a', shape: 'plant' },
      { ref: 'aquarium-120', name: 'Aquarium 120 on stand', w: 120, d: 45, h: 150, price: 1600, color: '#2b2f33', shape: 'aquarium', wall: true, role: 'aquarium', note: 'About 240 litres: over 250 kg when full, so it needs a solid floor, a socket nearby, and no direct sun.' },
      { ref: 'heater-panel', name: 'Wall panel heater', w: 80, d: 10, h: 50, lift: 15, price: 260, color: '#f2f2f0', shape: 'heater', wall: true, role: 'heater', note: 'Keep 90 cm (3 ft) clear in front of anything that can burn. Hard-wired on its own circuit.' },
      { ref: 'lamp', name: 'Floor lamp', w: 35, d: 35, h: 165, price: 95, color: '#c9a86a', shape: 'lamp' },
    ],
  },
});

export const FLOORS = Object.assign(Object.create(null), {
  oak: { label: 'Light oak planks', color: '#d8b98c' },
  walnut: { label: 'Walnut planks', color: '#8a6446' },
  'herringbone-oak': { label: 'Herringbone oak', color: '#d2b07f' },
  'ash-planks': { label: 'Pale ash planks', color: '#e2d3b8' },
  tile: { label: 'Grey tile', color: '#c9cdd1' },
  'marble-tile': { label: 'Marble tile', color: '#ecebe7' },
  checker: { label: 'Black and white checker', color: '#9a9a98' },
  carpet: { label: 'Soft carpet', color: '#e4d9cc' },
  concrete: { label: 'Concrete', color: '#a9a9a6' },
  'polished-concrete': { label: 'Polished concrete', color: '#b4b3af' },
  terrazzo: { label: 'Terrazzo', color: '#e6e1d8' },
});

export function itemsFor(roomType) {
  const room = ROOMS[roomType];
  return room ? [...room.items, ...STRUCTURE] : [...STRUCTURE];
}

// Looking items up happens thousands of times per check, so each room's items are indexed once (rebuilt if the
// catalog grows). The first item with a name wins, exactly as a plain search would.
const findIndex = new Map();
export function findItem(roomType, ref) {
  if (typeof ref !== 'string') return null;
  const room = ROOMS[roomType], key = room ? roomType : '';
  const count = (room ? room.items.length : 0) + STRUCTURE.length;
  let idx = findIndex.get(key);
  if (!idx || idx.count !== count) {
    idx = { count, map: new Map() };
    for (const i of itemsFor(roomType)) if (!idx.map.has(i.ref)) idx.map.set(i.ref, i);
    findIndex.set(key, idx);
  }
  return idx.map.get(ref) || null;
}

/** Every item in every room, with its room, for the catalog page. */
export function allItems() {
  const out = [];
  for (const [room, r] of Object.entries(ROOMS)) for (const i of r.items) out.push({ ...i, room, roomLabel: r.label });
  return out;
}
