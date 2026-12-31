// The 3D view. Units are centimetres. Room centre is at x=0, z=0; y is up.
// An item at rot 0 faces +z (into the room), matching the plan's +y.
import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { spec, footprint, place } from './design.js';
import { FLOORS } from './catalog.js';

const mats = new Map();
function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: .72, metalness: 0, ...opts }));
  return mats.get(key);
}
const shade = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();

function box(g, w, h, d, x, y, z, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m); return m;
}
function cyl(g, rTop, rBot, h, x, y, z, material, seg = 24) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), material);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m); return m;
}

/** Build a simple, readable model for each kind of item. Footprint is centred; front faces +z. */
function build(s, color) {
  const g = new THREE.Group();
  const { w, d, h } = s;
  const body = mat(color), dark = mat(shade(color, .78)), metal = mat('#9aa1a8', { metalness: .6, roughness: .35 });
  const counter = mat('#e9e4dc', { roughness: .45 });
  const handle = (x, y) => box(g, Math.min(14, w * .3), 1.5, 2, x, y, d / 2 + 1, metal);
  switch (s.shape) {
    case 'cabinet': {
      box(g, w, h, d - 2, 0, 0, -1, body);
      const doors = w > 70 ? 2 : 1;
      for (let i = 0; i < doors; i++) {
        const dw = w / doors - 1, x = -w / 2 + (i + .5) * (w / doors);
        box(g, dw, h - 2, 2, x, 1, d / 2 - 1, body);
        box(g, 1.2, Math.min(14, h * .3), 2, x + (doors === 2 ? (i ? -dw / 2 + 4 : dw / 2 - 4) : dw / 2 - 4), h * .5, d / 2 + .8, metal);
      }
      break;
    }
    case 'drawers': {
      box(g, w, h, d - 2, 0, 0, -1, body);
      const n = h > 85 ? 3 : 2;
      for (let i = 0; i < n; i++) { const dh = (h - 2) / n; box(g, w - 1, dh - 1, 2, 0, 1 + i * dh, d / 2 - 1, body); handle(0, 1 + i * dh + dh * .6); }
      if (s.ref === 'changing') { box(g, w - 6, 8, d - 6, 0, h, 0, mat('#ffffff')); }
      break;
    }
    case 'sink': {
      box(g, w, h - 4, d - 2, 0, 0, -1, body);
      box(g, w, 4, d, 0, h - 4, 0, counter);
      box(g, w * .55, 1, d * .55, 0, h, -2, mat('#bfc6cc', { metalness: .5, roughness: .3 }));
      cyl(g, 1.2, 1.2, 20, 0, h, -d / 2 + 6, metal, 12);
      box(g, w - 1, h - 6, 2, 0, 1, d / 2 - 1, body);
      break;
    }
    case 'appliance': {
      box(g, w, h, d, 0, 0, 0, body);
      box(g, 2, Math.min(60, h * .4), 3, w / 2 - 6, h * .45, d / 2 + 1.5, metal);
      if (h > 150) box(g, w - 2, .6, 1, 0, h * .62, d / 2 + .3, dark);
      break;
    }
    case 'range': {
      box(g, w, h - 2, d, 0, 0, 0, body);
      box(g, w, 2, d, 0, h - 2, 0, mat('#1a1c1f'));
      for (const [bx, bz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) cyl(g, 7, 7, 1, bx * w * .22, h, bz * d * .2, mat('#444a52'), 20);
      box(g, w * .8, h * .45, 1, 0, h * .2, d / 2 + .5, mat('#202326'));
      break;
    }
    case 'oven': {
      box(g, w, h - 4, d - 2, 0, 0, -1, mat('#ffffff'));
      box(g, w, 4, d, 0, h - 4, 0, counter);
      box(g, w - 4, 58, 2, 0, 18, d / 2 - 1, body);
      box(g, w - 14, 34, 1, 0, 26, d / 2 + .2, mat('#0c0d0f', { roughness: .15, metalness: .3 }));
      box(g, w - 12, 1.6, 3, 0, 72, d / 2 + 1.5, metal);
      break;
    }
    case 'microwave': {
      box(g, w, h, d, 0, 0, 0, body);
      box(g, w * .66, h - 6, 1, -w * .14, 3, d / 2 + .4, mat('#0c0d0f', { roughness: .15 }));
      box(g, w * .22, h - 8, 1, w * .36, 4, d / 2 + .4, mat('#3b3f44'));
      break;
    }
    case 'island': {
      box(g, w - 20, h - 4, d - 10, 0, 0, -5, body);
      box(g, w, 4, d, 0, h - 4, 0, counter);
      break;
    }
    case 'stool': {
      cyl(g, w / 2, w / 2, 5, 0, h - 5, 0, body);
      for (const a of [0, 1, 2, 3]) { const x = Math.cos(a * Math.PI / 2 + .78) * w * .32, z = Math.sin(a * Math.PI / 2 + .78) * w * .32; cyl(g, 1.3, 1.3, h - 5, x, 0, z, metal, 8); }
      break;
    }
    case 'bathtub': {
      box(g, w, h, d, 0, 0, 0, body);
      box(g, w - 14, 2, d - 14, 0, h - 1.5, 0, mat('#dbe8ef', { roughness: .2 }));
      cyl(g, 1.5, 1.5, 14, -w / 2 + 12, h, -d / 2 + 6, metal, 10);
      break;
    }
    case 'shower': {
      box(g, w, 6, d, 0, 0, 0, mat('#ffffff'));
      const glass = mat('#cfe3ea', { transparent: true, opacity: .28, roughness: .05 });
      box(g, w, h - 6, 1, 0, 6, d / 2 - .5, glass);
      box(g, 1, h - 6, d, w / 2 - .5, 6, 0, glass);
      cyl(g, 9, 9, 1, 0, h - 20, -d / 2 + 14, metal, 20);
      break;
    }
    case 'toilet': {
      box(g, w, 38, 18, 0, 40, -d / 2 + 9, body);
      cyl(g, w * .46, w * .36, 40, 0, 0, d * .12, body, 28);
      box(g, w * .9, 3, d * .62, 0, 40, d * .1, body);
      break;
    }
    case 'vanity': {
      box(g, w, h - 4, d - 2, 0, 0, -1, body);
      box(g, w, 4, d, 0, h - 4, 0, mat('#f4f1ec', { roughness: .3 }));
      const basins = w >= 110 ? [-w / 4, w / 4] : [0];
      for (const x of basins) { cyl(g, 17, 14, 1, x, h, 0, mat('#dbe8ef', { roughness: .2 }), 28); cyl(g, 1.1, 1.1, 16, x, h, -d / 2 + 5, metal, 10); }
      box(g, w - 2, h - 8, 2, 0, 2, d / 2 - 1, dark);
      break;
    }
    case 'mirror': {
      box(g, w, h, d - 2, 0, 0, -1, mat('#d9d4cc'));
      box(g, w - 4, h - 4, 1, 0, 2, d / 2 - 1, mat('#cfe0ea', { metalness: .9, roughness: .05 }));
      break;
    }
    case 'rail': {
      for (const x of [-w / 2 + 2, w / 2 - 2]) cyl(g, 1.5, 1.5, h, x, 0, 0, metal, 10);
      for (let y = 6; y < h; y += 10) { const bar = box(g, w, 2, 2, 0, y, 0, metal); bar.castShadow = false; }
      break;
    }
    case 'crib': {
      const post = mat('#ffffff');
      for (const x of [-w / 2 + 2.5, w / 2 - 2.5]) for (const z of [-d / 2 + 2.5, d / 2 - 2.5]) box(g, 5, h, 5, x, 0, z, post);
      box(g, w - 4, 12, d - 4, 0, 28, 0, mat('#ffffff'));
      box(g, w - 8, 10, d - 8, 0, 34, 0, mat(color === '#f2f2f2' ? '#e8f0f6' : shade(color, 1.05)));
      for (const z of [-d / 2 + 2, d / 2 - 2]) { box(g, w - 5, 4, 3, 0, h - 4, z, post); for (let x = -w / 2 + 9; x < w / 2 - 6; x += 9) box(g, 2.2, h - 30, 2.2, x, 26, z, post); }
      for (const x of [-w / 2 + 2, w / 2 - 2]) { box(g, 3, 4, d - 5, x, h - 4, 0, post); for (let z = -d / 2 + 9; z < d / 2 - 6; z += 9) box(g, 2.2, h - 30, 2.2, x, 26, z, post); }
      break;
    }
    case 'armchair': {
      box(g, w - 16, 18, d - 10, 0, 22, 5, body);
      box(g, w - 16, h - 22, 14, 0, 22, -d / 2 + 7, body);
      for (const x of [-w / 2 + 8, w / 2 - 8]) box(g, 14, 42, d, x, 18, 0, dark);
      box(g, w, 18, d, 0, 0, 0, mat('#c7b9a5'));
      break;
    }
    case 'shelf': {
      box(g, w, h, d, 0, 0, 0, body);
      for (const x of [-w / 3, w / 3]) box(g, 2, 10, d * .8, x, -10, -d * .1, metal);
      break;
    }
    case 'rug': {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, 1, 48), body);
      m.position.y = .5; m.receiveShadow = true; g.add(m);
      break;
    }
    case 'desk': {
      box(g, w, 4, d, 0, h - 4, 0, body);
      const leg = s.ref === 'desk-l' ? mat('#2b2f33') : dark;
      for (const x of [-w / 2 + 4, w / 2 - 4]) { box(g, 5, h - 4, d - 10, x, 0, 0, leg); }
      box(g, 50, 30, 2, 0, h, -d / 2 + 12, mat('#1d2125'));
      box(g, 8, 8, 8, 0, h, -d / 2 + 12, mat('#1d2125'));
      break;
    }
    case 'chair': {
      // Seat faces the back wall by default, so a chair in front of a desk faces the desk.
      cyl(g, w * .42, w * .42, 3, 0, 0, 0, mat('#2b2f33'), 5);
      cyl(g, 2.5, 2.5, 40, 0, 3, 0, metal, 10);
      box(g, w * .8, 9, d * .75, 0, 43, -3, body);
      box(g, w * .74, h - 55, 7, 0, 55, d / 2 - 10, body);
      break;
    }
    case 'bookcase': {
      const frame = body;
      box(g, w, h, 2, 0, 0, -d / 2 + 1, dark);
      for (const x of [-w / 2 + 1.5, w / 2 - 1.5]) box(g, 3, h, d, x, 0, 0, frame);
      for (let y = 0; y <= h - 2; y += (h - 2) / 5) box(g, w - 3, 2, d - 1, 0, y, .5, frame);
      const bookColors = ['#7a3e2f', '#2f4d6b', '#c9a86a', '#556b4e', '#8f8f8f'];
      for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) { const bw = 5 + (i % 3) * 2; box(g, bw, 22 + (i % 2) * 5, d - 10, -w / 2 + 8 + i * 11, 2 + r * (h - 2) / 5, 0, mat(bookColors[(i + r) % 5])); }
      break;
    }
    case 'sofa': {
      box(g, w, 20, d, 0, 8, 0, body);
      box(g, w, h - 28, 18, 0, 28, -d / 2 + 9, body);
      for (const x of [-w / 2 + 8, w / 2 - 8]) box(g, 16, 30, d, x, 8, 0, dark);
      for (const x of [-w / 4 + 4, w / 4 - 4]) box(g, w / 2 - 22, 12, d - 24, x, 28, 6, mat(shade(color, 1.08)));
      break;
    }
    case 'plant': {
      cyl(g, w * .32, w * .25, 36, 0, 0, 0, mat('#c86e48'));
      const leaf = mat(color);
      for (const [x, y, z, r] of [[0, 75, 0, w * .38], [-8, 100, 4, w * .3], [7, 112, -5, w * .26], [4, 62, 8, w * .28]]) {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), leaf);
        m.position.set(x, y, z); m.castShadow = true; g.add(m);
      }
      break;
    }
    case 'lamp': {
      cyl(g, w * .35, w * .35, 3, 0, 0, 0, mat('#2b2f33'));
      cyl(g, 1.2, 1.2, h - 30, 0, 3, 0, mat('#2b2f33'), 8);
      cyl(g, w * .28, w / 2, 28, 0, h - 28, 0, mat(color, { emissive: new THREE.Color('#ffd9a0'), emissiveIntensity: .35, side: THREE.DoubleSide }));
      break;
    }
    case 'door': {
      box(g, w, h, 4, 0, 0, 2, mat(color));
      box(g, 2, 2, 6, w / 2 - 8, h * .48, 4, metal);
      break;
    }
    case 'window': {
      box(g, w, h, 3, 0, 0, 3, mat('#f2f2f2'));
      box(g, w - 8, h - 8, 1, 0, 4, 5, mat('#bcd7ea', { emissive: new THREE.Color('#bcd7ea'), emissiveIntensity: .35, roughness: .1 }));
      box(g, 2, h - 8, 2, 0, 4, 5.5, mat('#f2f2f2'));
      box(g, w + 6, 3, 12, 0, -3, 6, mat('#f2f2f2'));
      break;
    }
    default:
      box(g, w, h, d, 0, 0, 0, body);
  }
  return g;
}

export function createView(host, { onSelect, onMove, onMoveEnd }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  host.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', '3D view. Drag to look around, scroll to zoom, drag an item to move it.');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#efebe3');
  const camera = new THREE.PerspectiveCamera(45, 1, 5, 6000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * .49;
  controls.minDistance = 120; controls.maxDistance = 2200;

  const sky = new THREE.HemisphereLight('#fffaf0', '#b9ad9c', 1.1);
  scene.add(sky);
  const sun = new THREE.DirectionalLight('#fff3e0', 1.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);

  // Ceiling lights, used in the evening and at night.
  const lamps = new THREE.Group();
  scene.add(lamps);
  let lighting = 'day', quality = 'high';
  const LIGHTING = {
    day: { bg: '#efebe3', sky: ['#fffaf0', '#b9ad9c', 1.1], sun: ['#fff3e0', 1.6], sunAt: [-.4, 2.4, .9], lamps: 0, exposure: 1.05 },
    golden: { bg: '#f1e2cf', sky: ['#ffe2bf', '#8f7a66', .75], sun: ['#ffb46b', 2.2], sunAt: [-1.4, .9, .6], lamps: 0, exposure: 1.08 },
    evening: { bg: '#2c3038', sky: ['#9fb0c8', '#3b3530', .35], sun: ['#ffd7a8', .25], sunAt: [-.6, 2, .6], lamps: 1.1, exposure: 1.1 },
    night: { bg: '#15181d', sky: ['#5d6b85', '#1d1b19', .12], sun: ['#9fb3d9', .08], sunAt: [.5, 2, -.4], lamps: 1.7, exposure: 1.15 },
  };
  function applyLighting() {
    const L = LIGHTING[lighting] || LIGHTING.day;
    scene.background = new THREE.Color(L.bg);
    sky.color.set(L.sky[0]); sky.groundColor.set(L.sky[1]); sky.intensity = L.sky[2];
    sun.color.set(L.sun[0]); sun.intensity = L.sun[1];
    renderer.toneMappingExposure = L.exposure;
    renderer.shadowMap.enabled = quality !== 'low';
    if (design) {
      const { w: W, d: D, h: H } = design.room;
      sun.position.set(W * L.sunAt[0], H * L.sunAt[1], D * L.sunAt[2]);
      lamps.clear();
      if (L.lamps) {
        const nx = Math.max(1, Math.round(W / 220)), nz = Math.max(1, Math.round(D / 220));
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          const x = -W / 2 + (i + .5) * W / nx, z = -D / 2 + (j + .5) * D / nz;
          const bulb = new THREE.PointLight('#ffd9a8', L.lamps * 9000, Math.max(W, D) * 1.6, 2);
          bulb.position.set(x, H - 25, z);
          const shade = new THREE.Mesh(new THREE.CylinderGeometry(14, 18, 8, 24), new THREE.MeshStandardMaterial({ color: '#fff3dc', emissive: '#ffd9a8', emissiveIntensity: 1.2 }));
          shade.position.set(x, H - 6, z);
          lamps.add(bulb, shade);
        }
      }
    }
    renderer.setPixelRatio(quality === 'low' ? 1 : Math.min(2, window.devicePixelRatio || 1));
  }

  const roomGroup = new THREE.Group(), itemsGroup = new THREE.Group();
  scene.add(roomGroup, itemsGroup);
  const outline = new THREE.BoxHelper(undefined, '#b8923a');
  outline.visible = false; scene.add(outline);

  let design = null, selected = null, roomKey = '', framed = false;
  const byUid = new Map();

  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(host);

  function buildRoom(d) {
    roomGroup.clear();
    const { w: W, d: D, h: H } = d.room;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat(FLOORS[d.floor]?.color || '#d8b98c', { roughness: .85 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; roomGroup.add(floor);
    const wallMat = mat(d.wallColor || '#f3efe7', { roughness: .95 });
    const t = 12;
    const back = box(roomGroup, W + t * 2, H, t, 0, 0, -D / 2 - t / 2, wallMat);
    const left = box(roomGroup, t, H, D, -W / 2 - t / 2, 0, 0, wallMat);
    const right = box(roomGroup, t, H, D, W / 2 + t / 2, 0, 0, wallMat);
    const front = box(roomGroup, W + t * 2, H, t, 0, 0, D / 2 + t / 2, wallMat);
    for (const m of [back, left, right, front]) m.castShadow = false;
    roomGroup.userData.walls = { back, left, right, front };
    const skirt = mat('#ffffff');
    box(roomGroup, W, 8, 1.5, 0, 0, -D / 2 + .75, skirt);
    box(roomGroup, 1.5, 8, D, -W / 2 + .75, 0, 0, skirt);
    box(roomGroup, 1.5, 8, D, W / 2 - .75, 0, 0, skirt);
    const big = Math.max(W, D);
    sun.position.set(-W * .4, H * 2.4, D * .9);
    sun.target.position.set(0, 0, 0);
    Object.assign(sun.shadow.camera, { left: -big, right: big, top: big, bottom: -big, near: 10, far: big * 6 });
    sun.shadow.camera.updateProjectionMatrix();
  }

  /** Hide the walls between the camera and the room so you can always see in. */
  function cutaway() {
    const w = roomGroup.userData.walls;
    if (!w || !design) return;
    const p = camera.position;
    const { w: W, d: D } = design.room;
    w.front.visible = p.z < D / 2;
    w.back.visible = p.z > -D / 2;
    w.left.visible = p.x > -W / 2;
    w.right.visible = p.x < W / 2;
  }

  function frame() {
    const { w: W, d: D, h: H } = design.room;
    const big = Math.max(W, D);
    camera.position.set(W * .55, H + big * .85, D * 1.35 + big * .2);
    controls.target.set(0, H * .25, 0);
    controls.update();
  }

  function render(d, sel) {
    design = d; selected = sel;
    const key = JSON.stringify([d.room, d.wallColor, d.floor]);
    if (key !== roomKey) { buildRoom(d); roomKey = key; applyLighting(); if (!framed) { frame(); framed = true; } }
    itemsGroup.clear(); byUid.clear();
    for (const it of d.items) {
      const s = spec(d, it);
      if (!s) continue;
      const g = build(s, it.color || s.color);
      g.position.set(it.x - d.room.w / 2, s.lift || 0, it.y - d.room.d / 2);
      g.rotation.y = it.rot * Math.PI / 180;
      g.userData.uid = it.uid;
      g.traverse(o => { o.userData.uid = it.uid; });
      itemsGroup.add(g); byUid.set(it.uid, g);
    }
    const g = sel && byUid.get(sel);
    outline.visible = !!g;
    if (g) outline.setFromObject(g);
  }

  // Picking and dragging items on the floor.
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let drag = null;
  function pointer(e) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  function floorPoint() {
    const p = new THREE.Vector3();
    return ray.ray.intersectPlane(floorPlane, p) ? { x: p.x + design.room.w / 2, y: p.z + design.room.d / 2 } : null;
  }
  renderer.domElement.addEventListener('pointerdown', e => {
    if (!design) return;
    pointer(e);
    const hit = ray.intersectObjects(itemsGroup.children, true)[0];
    if (!hit) { drag = { none: true, x: e.clientX, y: e.clientY }; return; }
    const uid = hit.object.userData.uid;
    onSelect(uid);
    const it = design.items.find(i => i.uid === uid), p = floorPoint();
    if (it && p) {
      drag = { uid, dx: p.x - it.x, dy: p.y - it.y, moved: false };
      controls.enabled = false;
      renderer.domElement.setPointerCapture(e.pointerId);
    }
  });
  renderer.domElement.addEventListener('pointermove', e => {
    if (!drag || drag.none) return;
    pointer(e);
    const p = floorPoint(), it = design.items.find(i => i.uid === drag.uid);
    if (!p || !it) return;
    place(design, it, p.x - drag.dx, p.y - drag.dy);
    drag.moved = true;
    onMove(it);
  });
  const end = e => {
    if (drag?.none && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) onSelect(null);
    if (drag?.moved) onMoveEnd();
    drag = null; controls.enabled = true;
  };
  renderer.domElement.addEventListener('pointerup', end);
  renderer.domElement.addEventListener('pointercancel', end);

  let running = true;
  (function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    controls.update();
    cutaway();
    renderer.render(scene, camera);
  })();

  return {
    render,
    resize,
    resetCamera: frame,
    setLighting(mode) { lighting = LIGHTING[mode] ? mode : 'day'; applyLighting(); },
    setQuality(q) { quality = q === 'low' ? 'low' : 'high'; applyLighting(); resize(); },
    snapshot() { renderer.render(scene, camera); return renderer.domElement.toDataURL('image/png'); },
    stop() { running = false; },
  };
}
