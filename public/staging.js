// Staging: the finishing touches a photographer would add before a shoot (plants, books, towels, a fruit bowl,
// curtains, a monitor on the desk). They make a room look lived-in instead of computer-made.
// Decor is only drawn: it never goes into the design, the checks, the price or the electrics.
// Safety: nothing soft is ever put inside a crib (safe-sleep guidance: a bare crib with a fitted sheet only).

const rng = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

/**
 * Build the decor for a design. h = helpers from the 3D view: { THREE, box, cyl, mat, finishMat }.
 * spec/footprint come from design.js. Returns a THREE.Group (centred like the room: x=0,z=0 is the middle).
 */
export function buildDecor(d, h, spec, footprint) {
  const { THREE, box, cyl, mat } = h;
  const root = new THREE.Group();
  if (!d || !Array.isArray(d.items) || !d.room) return root;
  const { w: W, d: D, h: H } = d.room;
  const rand = rng(d.items.length * 7919 + Math.round(W) * 31 + Math.round(D));
  const at = (it, s, y = 0) => {
    const g = new THREE.Group();
    g.position.set(it.x - W / 2, (s.lift || 0) + y, it.y - D / 2);
    g.rotation.y = it.rot * Math.PI / 180;
    root.add(g);
    return g;
  };
  const items = d.items.map(it => ({ it, s: spec(d, it) })).filter(p => p.s);
  const kind = shape => items.filter(p => p.s.shape === shape);
  const leaf = mat('#4f7a45', { roughness: .8 }), leaf2 = mat('#6b9a58', { roughness: .8 });
  const terracotta = mat('#b5653f', { roughness: .85 }), whiteCeramic = mat('#f4f2ee', { roughness: .35 });
  const paper = ['#c9b79c', '#8a9aa8', '#b45f4d', '#e8e2d6', '#55606b', '#d9a441', '#6d7f5f'];

  // --- small reusable things ---
  const plant = (g, x, y, z, size = 1) => {
    cyl(g, 6 * size, 4.8 * size, 11 * size, x, y, z, terracotta);
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2, r = 3 * size;
      const m = new THREE.Mesh(new THREE.SphereGeometry(5.5 * size, 10, 8), i % 2 ? leaf : leaf2);
      m.scale.set(1, 1.5, .55); m.position.set(x + Math.cos(a) * r, y + 15 * size + (i % 3) * 3 * size, z + Math.sin(a) * r);
      m.rotation.set(rand() * .6, a, rand() * .6); m.castShadow = true; g.add(m);
    }
  };
  const books = (g, x0, y, z, len, depth = 18) => {
    let x = x0;
    while (x < x0 + len - 3) {
      const w = 2.2 + rand() * 2.2, hgt = 18 + rand() * 8;
      if (x + w > x0 + len) break;
      box(g, w, hgt, depth, x + w / 2, y, z, mat(paper[Math.floor(rand() * paper.length)], { roughness: .8 }));
      x += w + .25;
      if (rand() < .12) x += 6; // a little gap, like a real shelf
    }
  };
  const bowl = (g, x, y, z) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(12, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), whiteCeramic);
    b.scale.set(1, .5, 1); b.position.set(x, y + 6, z); b.castShadow = true; g.add(b);
    const fruit = ['#e0a526', '#c0392b', '#e67e22', '#9bbf3b'];
    for (let i = 0; i < 6; i++) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(3.6, 14, 10), mat(fruit[i % 4], { roughness: .45 }));
      f.position.set(x + Math.cos(i) * 4.5, y + 6 + (i > 3 ? 4 : 1.5), z + Math.sin(i) * 4.5); f.castShadow = true; g.add(f);
    }
  };
  const vase = (g, x, y, z) => {
    const v = cyl(g, 4.5, 3.5, 24, x, y, z, mat('#e9e4da', { roughness: .3 }), 20);
    for (let i = 0; i < 5; i++) { const st = cyl(g, .3, .3, 22, x + (i - 2) * 1.2, y + 20, z, leaf2, 6); st.rotation.z = (i - 2) * .12; }
    return v;
  };
  const towel = (g, w, x, y, z, color) => { box(g, w, 6, 22, x, y, z, mat(color, { roughness: .95 })); box(g, w - 2, 5, 20, x, y + 6, z, mat(color, { roughness: .95 })); };
  const frame = (g, w, hgt, x, y, z, art) => {
    box(g, w, hgt, 2.5, x, y, z, mat('#2b2722', { roughness: .5 }));
    box(g, w - 6, hgt - 6, .6, x, y + 3, z + 1.4, mat('#f6f3ec', { roughness: .9 }));
    box(g, w - 14, hgt - 14, .6, x, y + 7, z + 1.8, mat(art, { roughness: .85 }));
  };

  // --- kitchen: counters and island ---
  const counters = items.filter(p => p.s.wall && !p.s.lift && p.s.h >= 85 && p.s.h <= 92 && ['cabinet', 'drawers'].includes(p.s.shape) && p.s.w >= 45 && !p.s.blind);
  if (d.roomType === 'kitchen') {
    const picks = counters.slice().sort((a, b) => b.s.w - a.s.w);
    if (picks[0]) bowl(at(picks[0].it, picks[0].s), 0, picks[0].s.h, 4);
    if (picks[1]) { const g = at(picks[1].it, picks[1].s); plant(g, -picks[1].s.w / 4, picks[1].s.h, -12, .8); box(g, 30, 1.8, 22, picks[1].s.w / 6, picks[1].s.h, -16, mat('#a7774b', { roughness: .7 })); }
    if (picks[2]) { const g = at(picks[2].it, picks[2].s); for (let i = 0; i < 3; i++) cyl(g, 4.5, 4.5, 12 + i * 4, -10 + i * 10, picks[2].s.h, -20, whiteCeramic, 20); }
    for (const p of kind('island')) { const g = at(p.it, p.s); vase(g, -p.s.w / 5, p.s.h, 0); bowl(g, p.s.w / 6, p.s.h, 6); }
  }
  // --- bathroom ---
  if (d.roomType === 'bathroom') {
    for (const p of kind('vanity')) { const g = at(p.it, p.s); towel(g, 24, p.s.w / 2 - 16, p.s.h, -12, '#e9e4da'); plant(g, -p.s.w / 2 + 10, p.s.h, -15, .6); cyl(g, 2.5, 2.5, 14, -p.s.w / 2 + 24, p.s.h, -18, mat('#3b3f42', { roughness: .3 }), 14); }
    for (const p of kind('rail')) { const g = at(p.it, p.s); box(g, Math.min(50, p.s.w - 6), 45, 3, 0, 5, 4, mat('#cfd8d4', { roughness: .95 })); }
    for (const p of [...kind('shower'), ...kind('bathtub')]) { const g = at(p.it, p.s, 0); box(g, 55, .8, 35, 0, 0, p.s.d / 2 + 24, mat('#dcd6cb', { roughness: 1 })); }
  }
  // --- nursery (never inside the crib) ---
  if (d.roomType === 'nursery') {
    for (const p of kind('drawers')) {
      const g = at(p.it, p.s);
      if (p.it.ref === 'changing') { box(g, p.s.w - 16, 8, p.s.d - 14, 0, p.s.h, 0, mat('#f1ece4', { roughness: .95 })); continue; }
      cyl(g, 7, 9, 2, -p.s.w / 3, p.s.h, -8, mat('#d9cbb5')); cyl(g, 1, 1, 24, -p.s.w / 3, p.s.h + 2, -8, mat('#c9b28e'), 8);
      cyl(g, 9, 12, 16, -p.s.w / 3, p.s.h + 24, -8, mat('#fbf4e6', { emissive: new THREE.Color('#ffe2b0'), emissiveIntensity: .25 }), 24);
      books(g, p.s.w / 8, p.s.h, -10, p.s.w / 3);
    }
    for (const p of kind('armchair')) { const g = at(p.it, p.s); box(g, 26, 22, 12, 12, 40, -p.s.d / 2 + 20, mat('#f3d9d9', { roughness: 1 })); }
    for (const p of items.filter(q => q.s.role === 'wall-shelf' || (q.s.shape === 'shelf' && q.s.lift))) { const g = at(p.it, p.s); books(g, -p.s.w / 2 + 4, p.s.h, 0, p.s.w * .55, 14); }
  }
  // --- office ---
  if (d.roomType === 'office') {
    for (const p of kind('desk')) {
      const g = at(p.it, p.s), y = p.s.h;
      box(g, 54, 32, 2.5, 0, y + 12, -p.s.d / 2 + 18, mat('#16181a', { roughness: .4 }));
      box(g, 50, 28, .4, 0, y + 14, -p.s.d / 2 + 19.5, mat('#22324a', { roughness: .2, emissive: new THREE.Color('#1c2d44'), emissiveIntensity: .4 }));
      box(g, 6, 12, 6, 0, y, -p.s.d / 2 + 16, mat('#2b2e31'));
      box(g, 40, 1.5, 13, -4, y, 2, mat('#2b2e31', { roughness: .6 }));
      cyl(g, 4, 4, 10, p.s.w / 2 - 18, y, 8, whiteCeramic, 18);
      plant(g, -p.s.w / 2 + 12, y, -p.s.d / 2 + 12, .6);
    }
    for (const p of kind('bookcase')) {
      const g = at(p.it, p.s);
      for (let k = 1; k <= 4; k++) books(g, -p.s.w / 2 + 3, p.s.h * (k - .9) / 4.6 + 2, 0, p.s.w - 6 - (k % 2) * 18, p.s.d - 8);
    }
    for (const p of kind('sofa')) { const g = at(p.it, p.s); for (const x of [-p.s.w / 3, p.s.w / 3]) { const c = box(g, 40, 38, 14, x, 40, -p.s.d / 2 + 22, mat(x < 0 ? '#c9a66b' : '#8ea0a8', { roughness: 1 })); c.rotation.x = -.18; } }
  }
  // --- every room: curtains at the windows, and a picture on the biggest empty wall ---
  for (const p of items.filter(q => q.it.ref === 'window' || q.s.shape === 'window')) {
    const g = at(p.it, p.s, -(p.s.lift || 0));
    const top = Math.min(H - 6, (p.s.lift || 90) + p.s.h + 14), drop = Math.max(60, top - 2);
    box(g, p.s.w + 50, 2, 2, 0, top, 9, mat('#2b2722', { roughness: .4 }));
    const fabric = mat(d.roomType === 'nursery' ? '#f6e9e6' : '#efe9df', { roughness: 1, side: THREE.DoubleSide });
    for (const side of [-1, 1]) {
      const geo = new THREE.CylinderGeometry(1, 1, drop, 24, 1, true, 0, Math.PI);
      const curtain = new THREE.Group();
      for (let k = 0; k < 5; k++) { const fold = new THREE.Mesh(geo, fabric); fold.scale.set(4, 1, 3); fold.position.set(k * 7 - 14, top - drop / 2, 12); fold.castShadow = true; curtain.add(fold); }
      curtain.position.x = side * (p.s.w / 2 + 12);
      g.add(curtain);
    }
  }
  const art = ['#b9a07e', '#7f8f84', '#c98f7a', '#9fb1c4'];
  const wallsUsed = new Set(items.filter(q => q.s.wall && q.s.h > 150).map(q => q.it.rot));
  // Never hang anything above or beside a crib (it could fall in): skip any wall a crib stands against.
  for (const q of items.filter(q => q.s.role === 'crib' || q.s.shape === 'crib')) {
    const f = footprint(d, q.it);
    if (f.y1 < 25) wallsUsed.add(0); if (D - f.y2 < 25) wallsUsed.add(180); if (f.x1 < 25) wallsUsed.add(90); if (W - f.x2 < 25) wallsUsed.add(270);
  }
  const freeWall = [180, 90, 270, 0].find(r => !wallsUsed.has(r) && !items.some(q => q.s.structure && q.it.rot === r && q.it.ref === 'window'));
  if (freeWall !== undefined && d.roomType !== 'kitchen') {
    const g = new THREE.Group(); root.add(g);
    const pos = { 0: [0, -D / 2 + 1.5, 0], 180: [0, D / 2 - 1.5, Math.PI], 90: [-W / 2 + 1.5, 0, Math.PI / 2], 270: [W / 2 - 1.5, 0, -Math.PI / 2] }[freeWall];
    g.position.set(pos[0], 0, pos[1]); g.rotation.y = pos[2];
    frame(g, 60, 80, -40, 130, 0, art[0]); frame(g, 45, 60, 25, 140, 0, art[1]);
  }
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.userData.decor = true; } });
  return root;
}
