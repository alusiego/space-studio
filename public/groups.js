// Sorts catalog items into plain-English groups for the "Add" steps: 1. what kind of thing, 2. which one.
// Every item lands in exactly one group. Groups keep a fixed order so the menu always reads the same way.

export const GROUP_ORDER = [
  'Your catalog', 'My Next Space catalog',
  'Base cabinets', 'Wall cabinets & shelves', 'Tall cabinets', 'Sinks', 'Appliances', 'Extractor hoods', 'Island & seating',
  'Bath, shower & toilet', 'Vanities & mirrors',
  'Cribs & changing', 'Desks & chairs',
  'Storage', 'Comfort & decor', 'Aquariums', 'Heating', 'Doors & windows', 'Other',
];

/** The group one item belongs to. source: 'company' | 'platform' | undefined (built-in). */
export function groupOf(item, source, room) {
  if (source === 'company') return 'Your catalog';
  if (source === 'platform') return 'My Next Space catalog';
  const s = item || {};
  const shape = typeof s.shape === 'string' ? s.shape : '';
  if (s.structure) return 'Doors & windows';
  if (s.role === 'aquarium' || shape.startsWith('aquarium')) return 'Aquariums';
  if (s.role === 'heater' || shape === 'heater' || shape === 'rail') return 'Heating';
  if (s.role === 'hood' || shape.startsWith('hood')) return 'Extractor hoods';
  if (s.role === 'sink' || shape === 'sink') return 'Sinks';
  if (['appliance', 'range', 'oven', 'microwave', 'wine'].includes(shape)) return 'Appliances';
  if (shape === 'island' || shape === 'stool') return 'Island & seating';
  if (['bathtub', 'shower', 'toilet'].includes(shape)) return 'Bath, shower & toilet';
  if (shape === 'vanity' || shape === 'mirror') return 'Vanities & mirrors';
  if (shape === 'crib' || s.ref === 'changing') return 'Cribs & changing';
  if (shape === 'desk' || shape === 'chair') return 'Desks & chairs';
  if (['armchair', 'rug', 'sofa', 'plant', 'lamp'].includes(shape)) return 'Comfort & decor';
  const kitchenish = s.wall && ['cabinet', 'drawers', 'glass-cabinet', 'shelf'].includes(shape);
  if (kitchenish && (s.lift || 0) >= 100) return room === 'kitchen' || shape !== 'shelf' ? 'Wall cabinets & shelves' : 'Storage';
  if (kitchenish && room === 'kitchen') return (s.h || 0) >= 180 ? 'Tall cabinets' : 'Base cabinets';
  if (['cabinet', 'drawers', 'shelf', 'bookcase'].includes(shape)) return 'Storage';
  return 'Other';
}

/** [[group, items[]], ...] in the fixed order, empty groups left out. entries: [{ item, source }] */
export function grouped(entries, room) {
  const by = new Map();
  for (const { item, source } of entries) {
    const g = groupOf(item, source, room);
    if (!by.has(g)) by.set(g, []);
    by.get(g).push(item);
  }
  return GROUP_ORDER.filter(g => by.has(g)).map(g => [g, by.get(g)]);
}
