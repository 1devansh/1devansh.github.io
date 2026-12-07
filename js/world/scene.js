// Graybox of "Desk at 2am". Layout, sizes and palette come from
// .design/world-bible.md. 1 unit = 1 cm, desk top surface at y = 0.
// Canvas textures come from textures.js; hotspot behaviour lives in inspect.js.
import * as THREE from '/lib/three.bundle.min.js';
import { createDeskTextures, tileLayout, LEGEND_GRID } from './textures.js';

export const PALETTE = {
  roomDark: '#0b0e13',
  wallMid: '#161b24',
  walnut: '#5b3a22',
  lampWarm: '#ffb35c',
  screenCool: '#9fd3ff',
  moonBlue: '#4a6a9a',
  stickyYellow: '#ffe066',
  stickyPink: '#ff8fb1',
  cardWhite: '#f2f0ea',
  plastic: '#1c1f26',
  metal: '#8a8f98'
};

// Base emissive intensities; chapter channels multiply these.
const SCREEN_EMISSIVE = 1.0;
const PHONE_EMISSIVE = 0.9;
export const LAMP_INTENSITY = 6000;
const MONITOR_LIGHT = 300;
const FILL_LIGHT = 900;
const HEMI = 0.75;
// Sticky note colours in note order: 3 on the bezel, then 2 on the desk.
const NOTE_COLORS = ['#ffe066', '#ff8fb1', '#ffe066', '#ff8fb1', '#ffe066'];

const PROXY_LAYER = 1;

function std(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0, ...extra });
}

function mesh(geometry, material, { cast = true, receive = true, name } = {}) {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = cast;
  m.receiveShadow = receive;
  if (name) m.name = name;
  return m;
}

// Cylinder running from point a to point b.
function rod(a, b, radius, material) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, 16);
  const m = mesh(geo, material);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}

// Square sticky-note plane with one curled corner (+x, -y corner in local space).
function stickyGeometry(size = 7.6) {
  const geo = new THREE.PlaneGeometry(size, size, 10, 10);
  const pos = geo.attributes.position;
  const h = size / 2;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // distance into the corner region along the diagonal
    const d = ((x + h) + (h - y)) / size - 1.35; // > 0 near the (+h, -h) corner
    if (d > 0) pos.setZ(i, d * d * 4);
  }
  geo.computeVertexNormals();
  return geo;
}

// Invisible raycast proxy on layer 1. `info` describes the visible object the
// hotspot moves when inspected: visual (Object3D), face ('y' = local +y is
// the readable face with local -z as its top, 'z' = local +z with +y up),
// size [w, h] in cm when facing the camera, depth (cm, optional, used to keep
// the lifted object clear of the card), lift (hover rise in cm).
function proxy(name, geometry, registry, chapter, info = {}) {
  const material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const m = new THREE.Mesh(geometry, material);
  m.name = name;
  m.layers.set(PROXY_LAYER);
  m.userData.chapter = chapter;
  Object.assign(m.userData, info);
  registry.set(name, m);
  return m;
}

// Thin textured plane laid on top of a flat object (readable face up,
// texture top toward local -z).
function labelPlane(w, h, map, y) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({
      map, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2
    })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  m.receiveShadow = true;
  return m;
}

export function buildWorld({ isMobile, data, onTexture = () => {} }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.roomDark);
  scene.fog = new THREE.FogExp2(PALETTE.roomDark, 0.004);

  const groups = {};
  for (const name of ['environment', 'landmarks', 'chapterSets', 'interactives', 'atmosphere']) {
    const g = new THREE.Group();
    g.name = name;
    groups[name] = g;
    scene.add(g);
  }
  const interactives = new Map();
  const refs = {};

  data.notes.forEach((n, i) => { n.color = NOTE_COLORS[i % NOTE_COLORS.length]; });
  const tex = createDeskTextures(data, { onChange: onTexture });
  refs.textures = tex;

  const mat = {
    walnut: std('#ffffff', { map: tex.desk.map, roughnessMap: tex.desk.roughness, roughness: 1 }),
    wall: std(PALETTE.wallMid, { roughness: 0.95 }),
    floor: std('#0f1218', { roughness: 0.95 }),
    plastic: std(PALETTE.plastic, { roughness: 0.55 }),
    keycap: std('#2a2e37', { roughness: 0.6 }),
    metal: std(PALETTE.metal, { roughness: 0.38, metalness: 0.85 }),
    card: std(PALETTE.cardWhite, { roughness: 0.5 }),
    ceramic: std('#d9d4c8', { roughness: 0.35 }),
    coffee: std('#24160c', { roughness: 0.2 }),
    lanyardA: std('#2b303b', { roughness: 0.85 }),
    lanyardB: std('#3b3429', { roughness: 0.85 }),
    trayBase: std('#3a3f48', { roughness: 0.6 }),
    penA: std('#1f3550', { roughness: 0.4 }),
    penB: std('#c9c3b6', { roughness: 0.4 }),
    handle: std('#7a2f24', { roughness: 0.5 }),
    usb: std('#3a3f48', { roughness: 0.45, metalness: 0.4 }),
    cable: std('#121418', { roughness: 0.7 }),
    blinds: std('#c8c4ba', { roughness: 0.8 })
  };

  /* ---------------- environment: desk, floor, wall, window ---------------- */
  const env = groups.environment;

  const desk = mesh(new THREE.RoundedBoxGeometry(160, 3, 80, 4, 1.2), mat.walnut, { name: 'desk' });
  desk.position.set(0, -1.5, 0);
  env.add(desk);
  refs.desk = desk;

  const legGeo = new THREE.BoxGeometry(4, 71, 4);
  for (const [x, z] of [[-74, -34], [74, -34], [-74, 34], [74, 34]]) {
    const leg = mesh(legGeo, mat.plastic, { cast: false });
    leg.position.set(x, -3 - 35.5, z);
    env.add(leg);
  }

  const floor = mesh(new THREE.PlaneGeometry(600, 400), mat.floor, { cast: false });
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -74, 0);
  env.add(floor);

  // Back wall at z = -60 with a window opening at x = 40..100, y = 12..72.
  const wallZ = -60;
  const wx0 = 40, wx1 = 100, wy0 = 12, wy1 = 72;
  const wallL = -220, wallR = 220, wallB = -74, wallT = 180;
  const wallPieces = [
    [wallL, wx0, wallB, wallT],
    [wx1, wallR, wallB, wallT],
    [wx0, wx1, wallB, wy0],
    [wx0, wx1, wy1, wallT]
  ];
  for (const [x0, x1, y0, y1] of wallPieces) {
    const p = mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), mat.wall, { cast: false });
    p.position.set((x0 + x1) / 2, (y0 + y1) / 2, wallZ);
    env.add(p);
  }
  // window frame
  const frameMat = std('#1d222b', { roughness: 0.8 });
  const frameDepth = 4;
  for (const [w, h, x, y] of [
    [wx1 - wx0 + 3, 1.5, (wx0 + wx1) / 2, wy0],
    [wx1 - wx0 + 3, 1.5, (wx0 + wx1) / 2, wy1],
    [1.5, wy1 - wy0, wx0, (wy0 + wy1) / 2],
    [1.5, wy1 - wy0, wx1, (wy0 + wy1) / 2]
  ]) {
    const f = mesh(new THREE.BoxGeometry(w, h, frameDepth), frameMat, { cast: false });
    f.position.set(x, y, wallZ - frameDepth / 2 + 0.5);
    env.add(f);
  }
  // night sky / city glow seen through the window
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 100),
    new THREE.MeshBasicMaterial({ color: '#1a2740', fog: false })
  );
  sky.name = 'sky';
  sky.position.set((wx0 + wx1) / 2, (wy0 + wy1) / 2, wallZ - 30);
  env.add(sky);
  const city = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 22),
    new THREE.MeshBasicMaterial({ color: '#2b3550', fog: false })
  );
  city.name = 'city-glow';
  city.position.set((wx0 + wx1) / 2, wy0 + 6, wallZ - 29);
  env.add(city);

  // blinds: thin tilted slats across the opening
  const slatCount = 20;
  const slatGeo = new THREE.BoxGeometry(wx1 - wx0 - 1.5, 0.25, 2.4);
  const slats = new THREE.InstancedMesh(slatGeo, mat.blinds, slatCount);
  slats.name = 'blinds';
  slats.castShadow = false;
  slats.receiveShadow = false;
  const tmp = new THREE.Object3D();
  for (let i = 0; i < slatCount; i += 1) {
    tmp.position.set((wx0 + wx1) / 2, wy0 + 2 + i * ((wy1 - wy0 - 4) / (slatCount - 1)), wallZ - 1.5);
    tmp.rotation.set(-0.55, 0, 0);
    tmp.updateMatrix();
    slats.setMatrixAt(i, tmp.matrix);
  }
  env.add(slats);

  /* ---------------- landmarks ---------------- */
  const lm = groups.landmarks;

  // Monitor: screen 60 x 34, centre (0, 30, -28), bezel 1.2.
  const monitor = new THREE.Group();
  monitor.name = 'monitor';
  const housing = mesh(new THREE.RoundedBoxGeometry(62.4, 36.4, 2, 3, 0.6), mat.plastic, { name: 'monitor-housing' });
  housing.position.set(0, 30, -28);
  monitor.add(housing);
  const back = mesh(new THREE.RoundedBoxGeometry(36, 20, 3, 3, 1.2), mat.plastic);
  back.position.set(0, 28, -30.2);
  monitor.add(back);
  const neck = mesh(new THREE.RoundedBoxGeometry(5, 24, 2.4, 2, 0.6), mat.plastic);
  neck.position.set(0, 12.5, -32.5);
  monitor.add(neck);
  const base = mesh(new THREE.RoundedBoxGeometry(22, 1.2, 15, 3, 0.5), mat.plastic);
  base.position.set(0, 0.6, -31);
  monitor.add(base);
  const screenMat = new THREE.MeshStandardMaterial({
    color: '#16181c', roughness: 0.85, map: tex.monitor,
    emissive: '#ffffff', emissiveMap: tex.monitor, emissiveIntensity: SCREEN_EMISSIVE
  });
  const screen = mesh(new THREE.PlaneGeometry(60, 34), screenMat, { cast: false, receive: false, name: 'monitor-screen' });
  screen.position.set(0, 30, -26.98);
  monitor.add(screen);
  lm.add(monitor);
  refs.monitor = monitor;
  refs.screen = screen;

  // Keyboard: case 44 x 14, total height 2.5, keycaps instanced.
  const keyboard = new THREE.Group();
  keyboard.name = 'keyboard';
  keyboard.position.set(0, 0, 12);
  const kbCase = mesh(new THREE.RoundedBoxGeometry(44, 1.6, 14, 3, 0.6), mat.plastic, { name: 'keyboard-case' });
  kbCase.position.y = 0.8;
  keyboard.add(kbCase);
  const pitch = 2.0;
  const rows = [
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2],
    [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5],
    [1.75, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.25],
    [2.25, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.75],
    [1.25, 1.25, 1.25, 6.25, 1.25, 1.25, 1.25, 1.25]
  ];
  const keys = [];
  const mainW = 15 * pitch;
  const padW = 4 * pitch;
  const gap = 0.6 * pitch;
  const totalW = mainW + gap + padW;
  const x0 = -totalW / 2;
  const z0 = -2 * pitch;
  rows.forEach((row, r) => {
    let x = x0;
    for (const w of row) {
      keys.push({ x: x + (w * pitch) / 2, z: z0 + r * pitch, w: w * pitch - 0.2 });
      x += w * pitch;
    }
  });
  for (let r = 0; r < 5; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      keys.push({ x: x0 + mainW + gap + (c + 0.5) * pitch, z: z0 + r * pitch, w: pitch - 0.2 });
    }
  }
  const capGeo = new THREE.RoundedBoxGeometry(1.8, 0.9, 1.8, 2, 0.25);
  // Legends: each instance reads its own cell of the legend atlas. The cell
  // UV comes from the cap's object-space x/z, top face only.
  const legendRect = new Float32Array(keys.length * 4);
  const { cols: lc, rows: lr } = LEGEND_GRID;
  keys.forEach((k, i) => {
    legendRect.set([(i % lc) / lc, 1 - (Math.floor(i / lc) + 1) / lr, 1 / lc, 1 / lr], i * 4);
  });
  capGeo.setAttribute('legendRect', new THREE.InstancedBufferAttribute(legendRect, 4));
  tex.setLegendWidths(keys.map((k) => k.w / 1.8));
  mat.keycap.onBeforeCompile = (shader) => {
    shader.uniforms.legendMap = { value: tex.legends };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 legendRect;\nvarying vec2 vLegendUv;\nvarying float vLegendTop;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvLegendUv = legendRect.xy + clamp(vec2(position.x / 1.8 + 0.5, 0.5 - position.z / 1.8), 0.0, 1.0) * legendRect.zw;\nvLegendTop = step(0.7, normal.y);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D legendMap;\nvarying vec2 vLegendUv;\nvarying float vLegendTop;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat legend = texture2D(legendMap, vLegendUv).a * vLegendTop;\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.55), legend * 0.9);');
  };
  mat.keycap.customProgramCacheKey = () => 'keycap-legends';
  const caps = new THREE.InstancedMesh(capGeo, mat.keycap, keys.length);
  caps.name = 'keycaps';
  caps.castShadow = true;
  caps.receiveShadow = true;
  keys.forEach((k, i) => {
    tmp.position.set(k.x, 1.6 + 0.45, k.z);
    tmp.rotation.set(0, 0, 0);
    tmp.scale.set(k.w / 1.8, 1, 1);
    tmp.updateMatrix();
    caps.setMatrixAt(i, tmp.matrix);
  });
  keyboard.add(caps);
  lm.add(keyboard);
  refs.keyboard = keyboard;
  refs.keycaps = caps;
  tmp.scale.set(1, 1, 1);

  // Mouse: 6 x 11, a half ellipsoid sitting on the desk.
  const mouse = mesh(new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), mat.plastic, { name: 'mouse' });
  mouse.scale.set(3, 3.2, 5.5);
  mouse.position.set(32, 0, 14);
  lm.add(mouse);

  // Desk lamp: base (-66, 0, -26), two arm segments, head near (-36, 46, -8).
  const lamp = new THREE.Group();
  lamp.name = 'lamp';
  const lampBase = mesh(new THREE.CylinderGeometry(7, 7.5, 2, 32), mat.metal);
  lampBase.position.set(-66, 1, -26);
  lamp.add(lampBase);
  const pivot = new THREE.Vector3(-66, 2.5, -26);
  const elbow = new THREE.Vector3(-62, 40, -24);
  const headPos = new THREE.Vector3(-36, 46, -8);
  const lampAim = new THREE.Vector3(-29, 6, -9);
  lamp.add(rod(pivot, elbow, 0.7, mat.metal));
  lamp.add(rod(elbow, headPos, 0.7, mat.metal));
  const joint = mesh(new THREE.SphereGeometry(1.3, 16, 12), mat.metal);
  joint.position.copy(elbow);
  lamp.add(joint);
  const head = new THREE.Group();
  head.name = 'lamp-head';
  head.position.copy(headPos);
  // shade: open cone, opening points along local -y, then aimed at lampAim
  const shadeProfile = [
    new THREE.Vector2(1.6, 4.5), new THREE.Vector2(2.4, 3.6), new THREE.Vector2(4.2, 1.2),
    new THREE.Vector2(6.0, -1.8), new THREE.Vector2(6.2, -2.2)
  ];
  const shade = mesh(new THREE.LatheGeometry(shadeProfile, 40), std(PALETTE.metal, {
    roughness: 0.4, metalness: 0.8, side: THREE.DoubleSide
  }), { name: 'lamp-shade', cast: false });
  head.add(shade);
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(1.7, 20, 14),
    new THREE.MeshStandardMaterial({ color: '#fff3e0', emissive: PALETTE.lampWarm, emissiveIntensity: 3 })
  );
  bulb.name = 'lamp-bulb';
  bulb.position.y = 0.2;
  head.add(bulb);
  const aimDir = new THREE.Vector3().subVectors(lampAim, headPos).normalize();
  head.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), aimDir);
  lamp.add(head);
  lm.add(lamp);
  refs.lamp = lamp;
  // Pull cord: a beaded chain from inside the shade with a paper tag on the
  // end, so the lamp visibly asks to be switched. inspect.js swings it.
  const cord = new THREE.Group();
  cord.name = 'lamp-cord';
  const cordAnchor = new THREE.Vector3(headPos.x + (isMobile ? 1 : 3), headPos.y - 2, headPos.z + 5);
  const cordScale = isMobile ? 1.35 : 1; // readable and tappable on a phone
  cord.position.copy(cordAnchor);
  cord.scale.setScalar(cordScale);
  const CORD_LEN = 12.5;
  const beadCount = Math.round(CORD_LEN / 0.42);
  const beads = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.17, 8, 6), std('#8a6230', { roughness: 0.4, metalness: 0.35 }), beadCount
  );
  const beadM = new THREE.Matrix4();
  for (let i = 0; i < beadCount; i += 1) beads.setMatrixAt(i, beadM.makeTranslation(0, -i * 0.42, 0));
  cord.add(beads);
  const knob = mesh(new THREE.SphereGeometry(0.5, 16, 12), std('#8a6230', { roughness: 0.4, metalness: 0.35 }), { cast: false, receive: false, name: 'cord-knob' });
  knob.position.y = -CORD_LEN;
  cord.add(knob);
  // unlit, so the words stay readable right under the bulb and with it off
  const cordTag = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 3),
    new THREE.MeshBasicMaterial({ map: tex.tag, transparent: true, side: THREE.DoubleSide })
  );
  cordTag.name = 'cord-tag';
  cordTag.position.set(0, -CORD_LEN - 1.5, 0.3);
  cordTag.rotation.z = -0.06;
  cord.add(cordTag);
  lm.add(cord);
  refs.cord = { group: cord, tag: cordTag, baseY: cordAnchor.y };
  refs.bulb = bulb;

  // Sticky notes: 3 on the monitor's left bezel, 2 on the desk.
  const notes = new THREE.Group();
  notes.name = 'sticky-notes';
  const noteGeo = stickyGeometry(7.6);
  const bezelNotes = [
    { pos: [-27.2, 36.4, -26.6], rot: 0.06 },
    { pos: [-26.4, 28.2, -26.5], rot: -0.05 },
    { pos: [-27.6, 20.0, -26.4], rot: 0.04 }
  ];
  const deskNotes = [
    { pos: [-30, 0.06, -10], rot: 0.18 },
    { pos: [-27.2, 0.12, -7.4], rot: -0.12 }
  ];
  const noteMat = (i) => std('#ffffff', { map: tex.notes[i], roughness: 0.8, side: THREE.DoubleSide });
  bezelNotes.forEach((n, i) => {
    const note = mesh(noteGeo, noteMat(i), { name: `sticky-bezel-${i}`, cast: false });
    note.position.set(...n.pos);
    note.rotation.z = n.rot;
    notes.add(note);
  });
  deskNotes.forEach((n, i) => {
    const note = mesh(noteGeo, noteMat(bezelNotes.length + i), { name: `sticky-desk-${i}`, cast: false });
    note.position.set(...n.pos);
    note.rotation.set(-Math.PI / 2, 0, n.rot);
    notes.add(note);
  });
  lm.add(notes);
  refs.notes = notes;

  // ID badges with lanyards trailing toward the back.
  const badges = new THREE.Group();
  badges.name = 'badges';
  const cardGeo = new THREE.RoundedBoxGeometry(5.4, 0.1, 8.6, 2, 0.04);
  const badgeDefs = [
    { id: 'payments', pos: [44, 0.05, 20], rot: 0.22, lanyard: mat.lanyardA },
    { id: 'merchants', pos: [52, 0.05, 26], rot: -0.16, lanyard: mat.lanyardB },
    { id: 'trading', pos: [61, 0.05, 27], rot: 0.14, lanyard: mat.lanyardA,
      // loops round the front: the notepad lies right behind this one
      path: [[0, -5], [-0.6, -7], [2.2, -8.2], [6.5, -6.2], [9, -1], [7.6, 5]] }
  ];
  refs.badges = {};
  for (const b of badgeDefs) {
    const g = new THREE.Group();
    g.name = `badge-${b.id}`;
    g.position.set(...b.pos);
    g.rotation.y = b.rot;
    // card, clip and print move together when inspected; the lanyard stays
    const cardGroup = new THREE.Group();
    cardGroup.name = `badge-card-group-${b.id}`;
    const card = mesh(cardGeo, mat.card, { name: `badge-card-${b.id}` });
    cardGroup.add(card);
    if (tex.badges[b.id]) cardGroup.add(labelPlane(5.3, 8.5, tex.badges[b.id], 0.052));
    const clip = mesh(new THREE.BoxGeometry(1.4, 0.3, 1.2), mat.metal);
    clip.position.set(0, 0.15, -4.6);
    cardGroup.add(clip);
    g.add(cardGroup);
    // lanyard lies on the desk, trailing back (local -z) with a loose curve
    const pts = b.path ? b.path.map(([x, z]) => new THREE.Vector3(x, 0.2, z)) : [
      new THREE.Vector3(0, 0.2, -5.0),
      new THREE.Vector3(-1.5, 0.2, -10),
      new THREE.Vector3(1.5, 0.2, -16),
      new THREE.Vector3(-1.0, 0.2, -22),
      new THREE.Vector3(2.5, 0.2, -27)
    ];
    const lanyard = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.2, 6), b.lanyard, { name: `lanyard-${b.id}` });
    g.add(lanyard);
    badges.add(g);
    refs.badges[b.id] = cardGroup;
  }
  lm.add(badges);

  // Client notepad.
  const notepad = new THREE.Group();
  notepad.name = 'notepad';
  const pad = mesh(new THREE.RoundedBoxGeometry(10, 0.4, 14, 2, 0.12), mat.card, { name: 'notepad-pad' });
  notepad.add(pad);
  notepad.add(labelPlane(9.8, 13.8, tex.notepad, 0.202));
  notepad.position.set(64, 0.2, 10);
  notepad.rotation.y = 0.08;
  lm.add(notepad);
  refs.notepad = notepad;

  // Tool tray: 26 x 12 x 2.5 open box with items.
  const tray = new THREE.Group();
  tray.name = 'tool-tray';
  tray.position.set(-50, 0, 24);
  tray.rotation.y = -0.06;
  const trayFloor = mesh(new THREE.RoundedBoxGeometry(26, 0.5, 12, 2, 0.2), mat.trayBase);
  trayFloor.position.y = 0.25;
  tray.add(trayFloor);
  const wall = 0.5;
  for (const [w, d, x, z] of [
    [26, wall, 0, -6 + wall / 2], [26, wall, 0, 6 - wall / 2],
    [wall, 12, -13 + wall / 2, 0], [wall, 12, 13 - wall / 2, 0]
  ]) {
    const side = mesh(new THREE.RoundedBoxGeometry(w, 2.5, d, 2, 0.2), mat.trayBase);
    side.position.set(x, 1.25, z);
    tray.add(side);
  }
  const trayTop = 0.5;
  const pen = (m, z, len) => {
    const g = new THREE.Group();
    const body = mesh(new THREE.CylinderGeometry(0.5, 0.5, len, 16), m);
    body.rotation.z = Math.PI / 2;
    g.add(body);
    const tip = mesh(new THREE.ConeGeometry(0.5, 1.4, 16), mat.metal);
    tip.rotation.z = Math.PI / 2;
    tip.position.x = len / 2 + 0.7;
    g.add(tip);
    g.position.set(-3.5, trayTop + 0.5, z);
    return g;
  };
  const penA = pen(mat.penA, -3.6, 13);
  penA.name = 'tray-pen-a';
  const penB = pen(mat.penB, -1.8, 12);
  penB.name = 'tray-pen-b';
  // both pens move as one hotspot; the group pivots on their middle
  const pens = new THREE.Group();
  pens.name = 'tray-pens';
  pens.position.set(-3.5, trayTop + 0.5, -2.7);
  penA.position.sub(pens.position);
  penB.position.sub(pens.position);
  pens.add(penA, penB);
  tray.add(pens);
  const usb = mesh(new THREE.RoundedBoxGeometry(5, 0.8, 1.8, 2, 0.2), mat.usb, { name: 'tray-usb' });
  usb.position.set(7.5, trayTop + 0.4, -3);
  usb.rotation.y = 0.2;
  tray.add(usb);
  const screwdriver = new THREE.Group();
  screwdriver.name = 'tray-screwdriver';
  const sdHandle = mesh(new THREE.CylinderGeometry(0.9, 0.9, 5, 16), mat.handle);
  sdHandle.rotation.z = Math.PI / 2;
  sdHandle.position.x = -3;
  const sdShaft = mesh(new THREE.CylinderGeometry(0.22, 0.22, 6, 10), mat.metal);
  sdShaft.rotation.z = Math.PI / 2;
  sdShaft.position.set(2.5, -0.68, 0);
  screwdriver.add(sdHandle, sdShaft);
  screwdriver.position.set(-4, trayTop + 0.9, 2.2);
  screwdriver.rotation.y = -0.1;
  tray.add(screwdriver);
  // coiled cable: flat spiral resting on the tray floor
  const coilPts = [];
  for (let i = 0; i <= 120; i += 1) {
    const a = (i / 120) * Math.PI * 2 * 3;
    const r = 2.2 + 0.32 * (a / (Math.PI * 2));
    coilPts.push(new THREE.Vector3(Math.cos(a) * r, 0.3 + i * 0.004, Math.sin(a) * r));
  }
  const coil = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 240, 0.28, 6), mat.cable, { name: 'tray-cable' });
  coil.position.set(8, trayTop, 2);
  tray.add(coil);
  lm.add(tray);
  refs.tray = tray;

  // Robot figurine (the AI group's twin), about 7 cm tall, standing on the
  // desk just behind the tray. Pivot at its feet; local +z is its face.
  const robot = new THREE.Group();
  robot.name = 'tray-robot';
  const robotBody = std('#1c1f26', { roughness: 0.6 });
  const robotTrim = std('#2b303a', { roughness: 0.55 });
  const robotFace = std('#454c59', { roughness: 0.45 });
  const robotEye = new THREE.MeshStandardMaterial({
    color: '#3a2610', roughness: 0.3, emissive: PALETTE.lampWarm, emissiveIntensity: 0.4
  });
  for (const sx of [-1, 1]) {
    const foot = mesh(new THREE.RoundedBoxGeometry(1.25, 0.5, 1.7, 2, 0.18), robotTrim);
    foot.position.set(sx * 0.78, 0.25, 0.1);
    const leg = mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.7, 14), robotBody);
    leg.position.set(sx * 0.78, 0.85, 0);
    robot.add(foot, leg);
  }
  const torso = mesh(new THREE.RoundedBoxGeometry(3.2, 2.4, 2.2, 3, 0.5), robotBody, { name: 'robot-torso' });
  torso.position.y = 2.3;
  const chest = mesh(new THREE.RoundedBoxGeometry(1.7, 1.0, 0.2, 2, 0.08), robotFace);
  chest.position.set(0, 2.4, 1.08);
  const chestDot = new THREE.Mesh(new THREE.CircleGeometry(0.16, 16), robotEye);
  chestDot.position.set(0.45, 2.45, 1.19);
  robot.add(torso, chest, chestDot);
  for (const sx of [-1, 1]) {
    const shoulder = mesh(new THREE.SphereGeometry(0.44, 16, 12), robotTrim);
    shoulder.position.set(sx * 1.78, 3.1, 0);
    const arm = mesh(new THREE.CapsuleGeometry(0.34, 1.2, 4, 12), robotBody);
    arm.position.set(sx * 1.98, 2.25, 0.12);
    arm.rotation.set(-0.12, 0, sx * 0.16);
    const hand = mesh(new THREE.SphereGeometry(0.4, 14, 10), robotTrim);
    hand.position.set(sx * 2.12, 1.4, 0.24);
    robot.add(shoulder, arm, hand);
  }
  const robotNeck = mesh(new THREE.CylinderGeometry(0.5, 0.6, 0.4, 16), robotTrim);
  robotNeck.position.y = 3.7;
  robot.add(robotNeck);
  // head pivots on the neck so it can turn toward the camera on hover
  const robotHead = new THREE.Group();
  robotHead.name = 'robot-head';
  robotHead.position.y = 3.85;
  const skull = mesh(new THREE.RoundedBoxGeometry(3.4, 2.2, 2.6, 3, 0.6), robotBody, { name: 'robot-skull' });
  skull.position.y = 1.1;
  const robotFacePlate = mesh(new THREE.RoundedBoxGeometry(2.7, 1.5, 0.2, 2, 0.1), robotFace);
  robotFacePlate.position.set(0, 1.1, 1.26);
  robotHead.add(skull, robotFacePlate);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 18), robotEye);
    eye.rotation.x = Math.PI / 2;
    eye.position.set(sx * 0.6, 1.18, 1.38);
    const ear = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 16), robotTrim);
    ear.rotation.z = Math.PI / 2;
    ear.position.set(sx * 1.78, 1.1, 0);
    robotHead.add(eye, ear);
  }
  const antenna = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.7, 8), mat.metal);
  antenna.position.y = 2.5;
  const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), robotEye);
  antennaTip.position.y = 2.95;
  robotHead.add(antenna, antennaTip);
  robot.add(robotHead);
  robot.position.set(-55, 0, 14.4);
  robot.rotation.y = 0.12;
  lm.add(robot);
  refs.robot = robot;

  // Coffee mug: r 4.2, h 9, lathe with wall thickness, handle, coffee surface.
  const mug = new THREE.Group();
  mug.name = 'mug';
  mug.position.set(54, 0, -16);
  const mugProfile = [
    new THREE.Vector2(0.01, 0), new THREE.Vector2(3.9, 0), new THREE.Vector2(4.15, 0.25),
    new THREE.Vector2(4.2, 8.8), new THREE.Vector2(4.05, 9.0), new THREE.Vector2(3.75, 8.8),
    new THREE.Vector2(3.7, 0.8), new THREE.Vector2(0.01, 0.8)
  ];
  const mugBody = mesh(new THREE.LatheGeometry(mugProfile, 48), mat.ceramic, { name: 'mug-body' });
  mug.add(mugBody);
  const coffee = mesh(new THREE.CircleGeometry(3.7, 40), mat.coffee, { cast: false, name: 'mug-coffee' });
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.y = 7.4;
  mug.add(coffee);
  const handle = mesh(new THREE.TorusGeometry(2.4, 0.55, 12, 32, Math.PI), mat.ceramic, { name: 'mug-handle' });
  handle.rotation.z = -Math.PI / 2;
  handle.position.set(4.1, 4.6, 0);
  mug.add(handle);
  mug.rotation.y = -0.6;
  lm.add(mug);
  refs.mug = mug;

  // Phone: 7.2 x 15 x 0.8, screen up.
  const phone = new THREE.Group();
  phone.name = 'phone';
  phone.position.set(70, 0.4, -4);
  phone.rotation.y = -0.18;
  const phoneBody = mesh(new THREE.RoundedBoxGeometry(7.2, 0.8, 15, 3, 0.35), mat.plastic, { name: 'phone-body' });
  phone.add(phoneBody);
  const phoneScreenMat = new THREE.MeshStandardMaterial({
    color: '#16181c', roughness: 0.3, map: tex.phone,
    emissive: '#ffffff', emissiveMap: tex.phone, emissiveIntensity: PHONE_EMISSIVE * 0.3
  });
  const phoneScreen = mesh(new THREE.PlaneGeometry(6.6, 14.2), phoneScreenMat, { cast: false, receive: false, name: 'phone-screen' });
  phoneScreen.rotation.x = -Math.PI / 2;
  phoneScreen.position.y = 0.41;
  phone.add(phoneScreen);
  lm.add(phone);
  refs.phone = phone;
  refs.phoneScreen = phoneScreen;

  /* ---------------- interactives: named proxies on layer 1 ---------------- */
  // Behaviour lives in inspect.js; userData says which visible object moves.
  const ia = groups.interactives;
  // project tiles on the monitor (3 + 2 grid inside the screen, same layout
  // as the monitor texture)
  const tileIds = ['telegraphese', 'last-brand-standing', 'start-search-fix', 'chrome-profile-router', 'tab-sweep'];
  tileLayout(tileIds.map((id) => `tile:${id}`)).forEach((t) => {
    const p = proxy(t.id, new THREE.PlaneGeometry(t.w, t.h), interactives, 'now', { kind: 'tile' });
    p.position.set(t.x, t.y, -26.9);
    ia.add(p);
  });
  // the whole screen, behind the tiles: a click opens screen mode (screen.js)
  {
    const p = proxy('screen', new THREE.PlaneGeometry(60, 34), interactives, 'now', { kind: 'screen' });
    p.position.set(0, 30, -26.95);
    ia.add(p);
  }
  // badges
  for (const b of badgeDefs) {
    const p = proxy(`badge:${b.id}`, new THREE.BoxGeometry(6, 1.2, 9.4), interactives, 'work', {
      kind: 'badge', visual: refs.badges[b.id], face: 'y', size: [5.4, 8.6], lift: 0.6, tilt: 0.2
    });
    p.position.set(...b.pos);
    p.rotation.y = b.rot;
    ia.add(p);
  }
  // client notepad
  {
    const p = proxy('notepad', new THREE.BoxGeometry(10.6, 1.2, 14.6), interactives, 'work', {
      kind: 'notepad', visual: notepad, face: 'y', size: [10, 14], lift: 0.5, tilt: 0.12
    });
    p.position.copy(notepad.position);
    p.rotation.y = notepad.rotation.y;
    ia.add(p);
  }
  // sticky notes (one per writing piece)
  const noteSlugs = ['virtual-threads-pinning', 'ai-makes-it-harder-to-learn', 'jooq-over-hibernate', 'gc-pause-debugging', 'record-classes-dtos'];
  const noteObjects = notes.children.slice();
  noteSlugs.forEach((slug, i) => {
    const src = noteObjects[i];
    const p = proxy(`note:${slug}`, new THREE.BoxGeometry(7.8, 7.8, 1), interactives, 'writing', {
      kind: 'note', visual: src, face: 'z', size: [7.6, 7.6], lift: 0.9, tilt: 0.14
    });
    p.position.copy(src.position);
    p.rotation.copy(src.rotation);
    ia.add(p);
  });
  // tool tray items -> toolbox groups
  for (const [name, src, size, view] of [
    ['tray:pens', pens, [15, 2, 4.2], [15, 4]],
    ['tray:usb', usb, [5.4, 1.4, 2.4], [5.4, 2]],
    ['tray:screwdriver', screwdriver, [12, 2.2, 2.4], [12, 2.4]],
    ['tray:cable', coil, [7, 1.6, 7], [7, 7]]
  ]) {
    const p = proxy(name, new THREE.BoxGeometry(...size), interactives, 'toolbox', {
      kind: 'tray', visual: src, face: 'y', size: view, lift: 0.5, roll: 0.16
    });
    src.updateWorldMatrix(true, false);
    src.getWorldPosition(p.position);
    p.rotation.y = tray.rotation.y;
    ia.add(p);
  }
  // robot -> AI group. Hover turns its head toward the camera and lifts the
  // eye glow; inspect.js calls hover(h, o) with the hover and open amounts.
  {
    const p = proxy('tray:ai', new THREE.BoxGeometry(4.8, 7.2, 3.4), interactives, 'toolbox', {
      kind: 'tray', visual: robot, face: 'z', size: [4.8, 7.1], depth: 3, center: [0, 3.55, 0], lift: 0, glow: 0.35,
      hover(h, o) {
        const e = h * h * (3 - 2 * h);
        robotHead.rotation.set(-0.14 * e, 0.55 * e, 0);
        robotEye.emissiveIntensity = 0.4 + 1.8 * Math.max(e, o);
      }
    });
    p.position.set(robot.position.x, 3.6, robot.position.z);
    p.rotation.y = robot.rotation.y;
    ia.add(p);
  }
  // mug
  {
    const p = proxy('mug', new THREE.CylinderGeometry(5, 5, 10, 16), interactives, 'contact', {
      kind: 'mug', visual: mug, face: 'z', size: [12, 9.4], depth: 8.4, center: [0, 4.5, 0], lift: 0, glow: 0
    });
    p.position.set(54, 5, -16);
    ia.add(p);
  }
  // phone (one hotspot; the screen texture keeps its row layout)
  {
    const p = proxy('phone', new THREE.BoxGeometry(7.8, 1.4, 15.6), interactives, 'contact', {
      kind: 'phone', visual: phone, face: 'y', size: [7.2, 15], lift: 0.5, tilt: 0.14
    });
    p.position.copy(phone.position);
    p.rotation.y = phone.rotation.y;
    ia.add(p);
  }
  // lamp: pulling the cord (or clicking the head or upper arm) toggles it
  {
    const p = proxy('lamp', new THREE.BoxGeometry(7.5 * cordScale, 17 * cordScale, 4), interactives, 'top', { kind: 'lamp', visual: head, glowWith: [cord] });
    p.position.set(cordAnchor.x, cordAnchor.y - 8 * cordScale, cordAnchor.z);
    const headOffset = new THREE.Vector3().subVectors(headPos, p.position);
    const headHit = new THREE.Mesh(new THREE.SphereGeometry(7, 16, 12), p.material);
    headHit.layers.set(PROXY_LAYER);
    headHit.position.copy(headOffset);
    p.add(headHit);
    // The head sits just above the frame at every chapter endpoint, so the
    // hotspot also covers the upper arm next to it (the rest stays a blocker).
    const armEnd = new THREE.Vector3().lerpVectors(headPos, elbow, 1.0);
    const armDir = new THREE.Vector3().subVectors(armEnd, headPos);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, armDir.length(), 10), p.material);
    arm.layers.set(PROXY_LAYER);
    arm.position.copy(armDir).multiplyScalar(0.5).add(headOffset);
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), armDir.normalize());
    p.add(arm);
    ia.add(p);
  }
  // Solid things you cannot click through.
  const blockers = [desk, monitor, keyboard, lamp];

  /* ---------------- lights ---------------- */
  const lampLight = new THREE.SpotLight(PALETTE.lampWarm, LAMP_INTENSITY, 0, 1.05, 0.3, 2);
  lampLight.name = 'lamp-light';
  lampLight.position.copy(headPos).addScaledVector(aimDir, 1.5);
  lampLight.target.position.copy(lampAim);
  lampLight.castShadow = true;
  const shadowSize = isMobile ? 1024 : 2048;
  lampLight.shadow.mapSize.set(shadowSize, shadowSize);
  lampLight.shadow.camera.near = 4;
  lampLight.shadow.camera.far = 220;
  lampLight.shadow.bias = -0.0004;
  lampLight.shadow.normalBias = 0.04;
  scene.add(lampLight, lampLight.target);
  refs.lampLight = lampLight;

  // Low warm fill (lamp bounce) so the mug, phone, badges and notepad read
  // warm in `work` and `contact`. No shadows: the lamp stays the only caster.
  const fill = new THREE.PointLight(PALETTE.lampWarm, FILL_LIGHT, 0, 2);
  fill.name = 'warm-fill';
  fill.position.set(40, 30, 10);
  fill.castShadow = false;
  scene.add(fill);
  refs.fill = fill;

  // Light for an object lifted toward the camera (inspect.js positions it).
  // Always present at intensity 0 so toggling it never recompiles shaders.
  const held = new THREE.PointLight('#ffe9cf', 0, 0, 2);
  held.name = 'held-light';
  scene.add(held);
  refs.heldLight = held;

  const monitorLight = new THREE.PointLight(PALETTE.screenCool, MONITOR_LIGHT, 90, 2);
  monitorLight.name = 'monitor-light';
  monitorLight.position.set(0, 26, -16);
  scene.add(monitorLight);
  refs.monitorLight = monitorLight;

  const moon = new THREE.DirectionalLight(PALETTE.moonBlue, 1.8);
  moon.name = 'moon';
  moon.position.set(110, 90, -120);
  moon.target.position.set(30, 0, 10);
  scene.add(moon, moon.target);
  refs.moon = moon;

  const hemi = new THREE.HemisphereLight('#3a4a66', PALETTE.roomDark, HEMI);
  hemi.name = 'hemi';
  scene.add(hemi);
  refs.hemi = hemi;

  // Chapter channels (chapters.js channelsAt) times interaction modifiers:
  // mods.dim scales lamp + hemi while a card is open, mods.lamp is the lamp
  // switch (0 = off). Screen mode (screen.js): mods.room dims lamp, fill and
  // hemi around the monitor, mods.screenOff (0..1) takes the screen texture
  // to near black under the HTML overlay.
  let channels = { lamp: 1, screen: 1, phone: 0.3, steam: 0 };
  // mods.fill lifts the warm fill and the ambient floor (mobile only, where
  // the scene reads too dark on a small screen).
  const mods = { dim: 1, lamp: 1, room: 1, screenOff: 0, fill: 1 };
  const screenColor = screenMat.color.clone();
  function apply() {
    const ch = channels;
    const dim = mods.dim * mods.room;
    lampLight.intensity = LAMP_INTENSITY * ch.lamp * mods.lamp * dim;
    fill.intensity = FILL_LIGHT * mods.fill * mods.lamp * dim;
    hemi.intensity = HEMI * mods.fill * dim;
    bulb.material.emissiveIntensity = 3 * ch.lamp * mods.lamp;
    const off = 1 - mods.screenOff;
    screenMat.emissiveIntensity = SCREEN_EMISSIVE * ch.screen * off;
    screenMat.color.copy(screenColor).multiplyScalar(off);
    monitorLight.intensity = MONITOR_LIGHT * ch.screen;
    phoneScreenMat.emissiveIntensity = PHONE_EMISSIVE * ch.phone;
    refs.steam = ch.steam; // read by atmosphere.js (mug steam)
    refs.lampLevel = ch.lamp * mods.lamp * mods.dim; // dust brightness
  }
  function setChannels(ch) {
    channels = ch;
    apply();
  }
  function setMods(next) {
    Object.assign(mods, next);
    apply();
  }

  return { scene, groups, interactives, blockers, refs, setChannels, setMods, PROXY_LAYER };
}

export function disposeScene(scene) {
  scene.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    const m = obj.material;
    if (Array.isArray(m)) m.forEach((x) => x.dispose());
    else if (m) m.dispose();
  });
}
