// My Next Space Studio catalog: room types and the items people can place in them.
// Sizes are in centimetres: w = width (left-right), d = depth (front-back), h = height.
// lift = height above the floor (for wall-mounted things like wall cabinets or mirrors).
// wall = true means the item snaps flat against the nearest wall.
// price = rough guide price in USD, used for the estimate list.

export const STRUCTURE = [
  { ref: 'door', name: 'Door', w: 90, d: 10, h: 210, price: 0, color: '#b9935a', shape: 'door', wall: true, structure: true },
  { ref: 'window', name: 'Window', w: 120, d: 10, h: 120, lift: 90, price: 0, color: '#bcd7ea', shape: 'window', wall: true, structure: true },
];

export const ROOMS = {
  kitchen: {
    label: 'Kitchen',
    blurb: 'Cabinets, appliances, an island and a work triangle check.',
    room: { w: 420, d: 360, h: 260 },
    wallColor: '#f3efe7',
    floor: 'oak',
    items: [
      { ref: 'base-60', name: 'Base cabinet 60', w: 60, d: 60, h: 90, price: 320, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'base-90', name: 'Base cabinet 90', w: 90, d: 60, h: 90, price: 420, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'drawers-60', name: 'Drawer unit 60', w: 60, d: 60, h: 90, price: 460, color: '#ffffff', shape: 'drawers', wall: true },
      { ref: 'sink-90', name: 'Sink unit 90', w: 90, d: 60, h: 90, price: 610, color: '#ffffff', shape: 'sink', wall: true, role: 'sink' },
      { ref: 'wall-60', name: 'Wall cabinet 60', w: 60, d: 35, h: 72, lift: 145, price: 220, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'tall-60', name: 'Tall pantry 60', w: 60, d: 60, h: 220, price: 780, color: '#ffffff', shape: 'cabinet', wall: true },
      { ref: 'fridge', name: 'Fridge freezer', w: 70, d: 68, h: 190, price: 1100, color: '#d9dde2', shape: 'appliance', wall: true, role: 'fridge' },
      { ref: 'range', name: 'Range cooker 60', w: 60, d: 62, h: 91, price: 900, color: '#2c3035', shape: 'range', wall: true, role: 'stove' },
      { ref: 'dishwasher', name: 'Dishwasher 60', w: 60, d: 58, h: 85, price: 550, color: '#d9dde2', shape: 'appliance', wall: true },
      { ref: 'island', name: 'Kitchen island', w: 180, d: 90, h: 92, price: 1800, color: '#3f5a73', shape: 'island' },
      { ref: 'stool', name: 'Bar stool', w: 40, d: 40, h: 75, price: 120, color: '#8a6a4a', shape: 'stool' },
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
      { ref: 'rug', name: 'Round rug', w: 140, d: 140, h: 1, price: 90, color: '#d9c7e8', shape: 'rug' },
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
      { ref: 'lamp', name: 'Floor lamp', w: 35, d: 35, h: 165, price: 95, color: '#c9a86a', shape: 'lamp' },
    ],
  },
};

export const FLOORS = {
  oak: { label: 'Light oak', color: '#d8b98c' },
  walnut: { label: 'Walnut', color: '#8a6446' },
  tile: { label: 'Grey tile', color: '#c9cdd1' },
  carpet: { label: 'Soft carpet', color: '#e4d9cc' },
  concrete: { label: 'Concrete', color: '#a9a9a6' },
};

export function itemsFor(roomType) {
  const room = ROOMS[roomType];
  return room ? [...room.items, ...STRUCTURE] : [...STRUCTURE];
}

export function findItem(roomType, ref) {
  return itemsFor(roomType).find(i => i.ref === ref) || null;
}
