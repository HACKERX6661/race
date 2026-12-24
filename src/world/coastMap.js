// Coastal Highway — Mediterranean Cliffs.
// A fast cliffside loop: sparkling animated ocean on the right-hand (seaward) side,
// rocky cliffs rising inland, palms, white guardrails and two short tunnel barrels.
import * as THREE from 'three';
import { createAsphaltTextures, createCobbleTextures } from './textures.js';
import { sampleCurve, seededRandom, framePoint, smoothstep } from './mapUtils.js';
import * as K from './mapKit.js';
import { makePondContains, pickRoadsidePond, carveTerrain, createPond, pondBankScatter, clampWaterGlare } from './water.js';
import { addGrassField } from './foliage.js';
import { createPalmTrunkGeometry, createPalmCrownGeometry } from './palms.js';
import { planShortcut } from './stunts.js';

export const COAST_CONTROL_POINTS = [
  [10, 18, -250],
  [6, 16, -185],
  [-6, 12, -115],
  [10, 10, -45],
  [14, 11, 25],
  [2, 13, 95],
  [-8, 16, 165],
  [4, 20, 232],
  [48, 24, 275],
  [130, 27, 290],
  [205, 25, 255],
  [232, 20, 185],
  [205, 14, 110],
  [228, 12, 35],
  [236, 14, -45],
  [208, 18, -120],
  [225, 22, -190],
  [170, 24, -255],
  [95, 22, -282],
];

const HALF_ROAD = 8.4;
const ROAD_UV_V = 24;
const SEA_Y = -13;

function makeOceanTexture() {
  const s = 512;
  const rng = seededRandom(60211);
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, s, s);
  g.addColorStop(0, '#083e6c');
  g.addColorStop(0.35, '#0e5a8e');
  g.addColorStop(0.7, '#0a4572');
  g.addColorStop(1, '#06325c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);

  // Soft swell bands
  for (let i = 0; i < 70; i++) {
    const y = rng() * s;
    const amp = 4 + rng() * 9;
    const len = 60 + rng() * 200;
    const x = rng() * s;
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(86,160,206,0.16)' : 'rgba(4,34,66,0.28)';
    ctx.lineWidth = 1.5 + rng() * 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + len * 0.33, y - amp, x + len * 0.66, y + amp, x + len, y);
    ctx.stroke();
  }

  // Foam crests: soft blue-white streaks that read as breaking wave tops, never pure white
  for (let i = 0; i < 900; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const w = 4 + rng() * 16;
    const a = 0.05 + rng() * 0.22;
    ctx.fillStyle = rng() > 0.35 ? `rgba(104,178,222,${a.toFixed(3)})` : `rgba(156,204,226,${a.toFixed(3)})`;
    ctx.fillRect(x, y, w, 2 + rng() * 2.2);
  }
  // Deep troughs between crests for wave contrast
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = `rgba(2,24,54,${(0.18 + rng() * 0.28).toFixed(3)})`;
    ctx.fillRect(rng() * s, rng() * s, 14 + rng() * 48, 4 + rng() * 5);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  tex.anisotropy = 8;
  return tex;
}

/**
 * Wave-height (bump) map for the ocean: layered swell ridges with darker troughs between them.
 * Used as a bumpMap so the sun glints and sky reflection break up along wave lines instead of
 * painting the whole sea as one flat bright sheet.
 */
function makeOceanBumpTexture() {
  const s = 512;
  const rng = seededRandom(60377);
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, s, s);
  // Broad swell ridges (soft light bands) running across the texture
  for (let i = 0; i < 46; i++) {
    const y0 = (i / 46) * s + (rng() - 0.5) * 8;
    const amp = 6 + rng() * 12;
    const k = 1 + Math.floor(rng() * 2);
    ctx.lineWidth = 9 + rng() * 13;
    ctx.strokeStyle = `rgba(255,255,255,${(0.07 + rng() * 0.08).toFixed(3)})`;
    ctx.beginPath();
    for (let x = 0; x <= s; x += 16) {
      const y = y0 + Math.sin((x / s) * Math.PI * 2 * k + rng() * 0.3) * amp;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // Trough just below each crest
    ctx.lineWidth = 6 + rng() * 8;
    ctx.strokeStyle = `rgba(0,0,0,${(0.08 + rng() * 0.08).toFixed(3)})`;
    ctx.beginPath();
    for (let x = 0; x <= s; x += 16) {
      const y = y0 + 15 + Math.sin((x / s) * Math.PI * 2 * k + 1.3) * amp * 0.8;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Fine chop: short random wavelets that scatter the highlights
  for (let i = 0; i < 1500; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const len = 8 + rng() * 26;
    const light = rng() > 0.5;
    ctx.fillStyle = light ? `rgba(255,255,255,${(0.05 + rng() * 0.08).toFixed(3)})` : `rgba(0,0,0,${(0.05 + rng() * 0.08).toFixed(3)})`;
    ctx.fillRect(x, y, len, 2 + rng() * 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.anisotropy = 8;
  return tex;
}

export function buildCoastMap(scene) {
  const root = new THREE.Group();
  root.name = 'coast-map';
  scene.add(root);

  const curve = new THREE.CatmullRomCurve3(
    COAST_CONTROL_POINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    true,
    'catmullrom',
    0.5,
  );
  const approxLen = curve.getLength();
  const { samples, length } = sampleCurve(curve, Math.round(approxLen / 3.2));

  // ---------- atmosphere: brilliant Mediterranean noon ----------
  // Mid-blue fog: distant sea fades into blue haze, never into a white band on the horizon
  scene.fog = new THREE.Fog(0x8fc4ea, 230, 1300);

  const skyTex = K.makeSkyTexture({
    stops: [
      [0.0, '#1250b8'],
      [0.22, '#2a76d4'],
      [0.4, '#63a9e6'],
      [0.48, '#93c7ee'],
      [0.52, '#a9d4f2'],
      [0.56, '#1d6aa6'],
      [1.0, '#0a3f70'],
    ],
    sun: { x: 0.72, y: 0.16, r: 300, core: 'rgba(255,253,240,1)', mid: 'rgba(255,244,205,0.62)' },
    clouds: { count: 20, seed: 1207, yMin: 0.06, yMax: 0.3, alpha: 0.42, tint: '238,245,250', shade: '150,180,212', scale: 0.8 },
    haze: { y: 0.44, height: 0.1, rgb: '170,208,240', alpha: 0.38 },
  });
  const sky = K.addSky(root, skyTex);

  root.add(new THREE.HemisphereLight(0xcfe8ff, 0x8a7c5e, 0.86));
  const sunRig = K.addSun(root, { color: 0xfff3dc, intensity: 3.4, offset: [44, 92, -58], extent: 64, far: 340 });

  // ---------- terrain: cliff drop to the sea on the right, hills inland (left) ----------
  const nearest = (x, z) => {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i].pos;
      const dx = p.x - x;
      const dz = p.z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    return { s: samples[best], dist: Math.sqrt(bestD) };
  };
  function rawTerrainHeight(x, z) {
    const { s } = nearest(x, z);
    const lat = (x - s.pos.x) * s.right.x + (z - s.pos.z) * s.right.z;
    if (lat >= 0) {
      // Seaward: shoulder shelf then a steep rocky drop under the waterline
      const drop = smoothstep(8.5, 36, lat);
      return s.pos.y - 0.55 - drop * (s.pos.y - SEA_Y + 16);
    }
    // Inland: cliffs and scrubby hills climbing away from the road
    const k = -lat;
    const rise = smoothstep(9, 62, k);
    const hills =
      7.5 * Math.sin(x * 0.013 + 1.1) +
      6.5 * Math.cos(z * 0.011 + 0.4) +
      3.2 * Math.sin((x + z) * 0.021 + 0.6);
    return s.pos.y - 0.55 + rise * (17 + hills) + smoothstep(70, 200, k) * 10;
  }

  // Tunnel portals sit on the road; keep the lagoon clear of them
  const tunnelCenters = [
    { x: 2, z: -150, span: 7 },
    { x: 8, z: 62, span: 7 },
  ];

  // ---------- coastal lagoon site: inland side, right alongside the road ----------
  // The rising hillside is carved into a level shelf so the water sheet sits ~0.6 m below road
  // level — the lagoon is the hero of the inland view instead of a far-off hillside.
  const POND = { rx: 13.5, rz: 8.5, gap: 5.0, depth: 3.2, seed: 8641 };
  const pondSpot = pickRoadsidePond({
    samples, halfWidth: HALF_ROAD, rx: POND.rx, rz: POND.rz, gap: POND.gap, side: -1,
    avoid: (x, z) => tunnelCenters.some((t) => (x - t.x) ** 2 + (z - t.z) ** 2 < 58 * 58),
  });
  const POND_LEVEL = pondSpot.roadY - 0.6;
  const terrainHeight = carveTerrain(rawTerrainHeight, { ...pondSpot, targetY: POND_LEVEL, roadGap: POND.gap });
  const inPond = makePondContains({ ...pondSpot, seed: POND.seed });

  const b = K.routeBounds(samples, 330);
  const rockTex = createCobbleTextures({ repeat: [1, 1] });
  const terrain = K.buildTerrain({
    minX: Math.min(b.minX, -420), maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ,
    segs: 132,
    heightAt: terrainHeight,
    tex: rockTex,
    color: 0xb1a184,
    roughness: 0.98,
    envMapIntensity: 0.3,
    bumpScale: 0.9,
    uvScale: 26,
  });
  root.add(terrain);

  // ---------- animated ocean ----------
  const OCEAN_W = 1700;
  const OCEAN_D = 1900;
  const oceanGeo = new THREE.PlaneGeometry(OCEAN_W, OCEAN_D, 80, 80);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanTex = makeOceanTexture();
  const oceanBump = makeOceanBumpTexture();
  const oceanMat = new THREE.MeshStandardMaterial({
    map: oceanTex,
    bumpMap: oceanBump,
    bumpScale: 1.6,
    color: 0x9cc0d8,
    // Mostly dielectric, rough, low env: deep-blue water body with broken wave highlights instead
    // of a mirror of the HDR sky (which clipped to white and blew out the bloom pass).
    roughness: 0.36,
    metalness: 0.04,
    envMapIntensity: 0.55,
  });
  clampWaterGlare(oceanMat, { refl: [0.14, 0.22, 0.30], spec: [0.95, 0.95, 0.9], cacheKey: 'ocean-glare-v1' });
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.set(10 - OCEAN_W / 2 + 60, SEA_Y, 0);
  root.add(ocean);
  // Remember base Y so the swell can be recomputed cheaply each frame.
  const oceanPos = oceanGeo.attributes.position;
  const oceanBaseY = new Float32Array(oceanPos.count);
  for (let i = 0; i < oceanPos.count; i++) oceanBaseY[i] = oceanPos.getY(i);

  // ---------- road ----------
  const asphalt = createAsphaltTextures({ wet: false, laneCount: 3, repeat: [1, 1] });
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt.map,
    roughnessMap: asphalt.roughnessMap,
    bumpMap: asphalt.bumpMap,
    bumpScale: 0.3,
    color: 0x9298a0,
    roughness: 0.9,
    metalness: 0.06,
    envMapIntensity: 0.75,
  });
  K.addRibbon(root, samples, roadMat, { lateralMin: -HALF_ROAD, lateralMax: HALF_ROAD, y: 0.0, crown: 0.07, lateralSegs: 10, uvV: ROAD_UV_V, length });

  // Concrete edge aprons
  const apronMat = new THREE.MeshStandardMaterial({ color: 0xc9c2b2, roughness: 0.92, metalness: 0.0 });
  for (const side of [-1, 1]) {
    K.addRibbon(root, samples, apronMat, { lateralMin: side * HALF_ROAD, lateralMax: side * (HALF_ROAD + 2.2), y: -0.02, crown: 0, edgeLift: 0.0, lateralSegs: 1, uvV: 16, length });
  }

  // ---------- guardrails: white steel on both sides ----------
  const railMat = new THREE.MeshStandardMaterial({ color: 0xf1f1ec, roughness: 0.42, metalness: 0.35, side: THREE.DoubleSide, envMapIntensity: 1.0 });
  const postGeo = new THREE.BoxGeometry(0.16, 1, 0.16);
  postGeo.translate(0, 0.5, 0);
  const postMat = new THREE.MeshStandardMaterial({ color: 0xdcdcd4, roughness: 0.5, metalness: 0.4 });
  const postItems = [];
  // Breakable shortcut — planned before the guardrail so the beam leaves a gap at the fork.
  // The lane is kept on the inland side so it never crosses the beach or the ocean.
  const shortcut = planShortcut({
    id: 'coast-shortcut', samples, halfWidth: HALF_ROAD, barrierLat: HALF_ROAD + 0.90, length, terrainHeight,
    water: pondSpot ? { x: pondSpot.x, z: pondSpot.z, radius: 30 } : null,
  });
  for (const side of [-1, 1]) {
    const gap = shortcut && side === shortcut.gap.side ? shortcut.gap : null;
    K.addWall(root, samples, railMat, { lateral: side * (HALF_ROAD + 0.95), y0: 0.5, y1: 0.86, uvV: 5.5, length, flare: 0.035, castShadow: true, gap });
    for (let i = 0; i < samples.length; i += 2) {
      if (gap && i >= gap.from - 1 && i <= gap.to + 1) continue;
      const s = samples[i];
      const p = framePoint(s, side * (HALF_ROAD + 1.04), 0);
      postItems.push({ x: p.x, y: p.y - 0.1, z: p.z, ry: s.yaw, sy: 0.76, sx: 1, sz: 1 });
    }
  }
  K.addInstances(root, postGeo, postMat, postItems, { castShadow: false, name: 'coast-rail-posts' });

  // ---------- start gantry ----------
  K.addGantry(root, samples, { span: HALF_ROAD + 2.6, height: 6.8, roadHalf: HALF_ROAD, postColor: 0x1c4a72, accentColor: 0x38c2e8, accentEmissive: 0x0a2c3a });

  // ---------- tunnels ----------
  const tunnelMatOuter = new THREE.MeshStandardMaterial({ color: 0xcfc4ad, roughness: 0.92, metalness: 0.0, side: THREE.FrontSide });
  const tunnelMatInner = new THREE.MeshStandardMaterial({ color: 0x3a3630, roughness: 0.95, metalness: 0.0, side: THREE.BackSide });
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xbfb49c, roughness: 0.85, metalness: 0.02 });
  function buildTunnel(center) {
    let mid = 0;
    let bestD = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i].pos;
      const d = (p.x - center.x) ** 2 + (p.z - center.z) ** 2;
      if (d < bestD) { bestD = d; mid = i; }
    }
    const half = Math.floor(center.span / 2);
    const a = samples[(mid - half + samples.length) % samples.length];
    const c = samples[(mid + half) % samples.length];
    const m = samples[mid];
    const len = a.dist < c.dist ? c.dist - a.dist + 3.5 : c.dist + length - a.dist + 3.5;
    const R = HALF_ROAD + 1.7;
    const g = new THREE.Group();
    g.position.copy(m.pos);
    g.rotation.y = m.yaw;
    root.add(g);

    const shell = new THREE.CylinderGeometry(R + 0.9, R + 0.9, len, 22, 1, true, Math.PI / 2, Math.PI);
    shell.rotateX(Math.PI / 2);
    const shellMesh = new THREE.Mesh(shell, tunnelMatOuter);
    shellMesh.castShadow = true;
    g.add(shellMesh);

    const inner = new THREE.CylinderGeometry(R, R, len, 22, 1, true, Math.PI / 2, Math.PI);
    inner.rotateX(Math.PI / 2);
    g.add(new THREE.Mesh(inner, tunnelMatInner));

    // Portal rings at both mouths
    const ringGeo = new THREE.TorusGeometry(R + 0.45, 0.85, 8, 22, Math.PI);
    for (const zz of [-len / 2 + 0.3, len / 2 - 0.3]) {
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(0, 0, zz);
      ring.castShadow = true;
      g.add(ring);
    }
    // Stone buttresses flanking each mouth
    for (const zz of [-len / 2 + 1.2, len / 2 - 1.2]) {
      for (const xx of [-(R + 1.9), R + 1.9]) {
        const butt = new THREE.Mesh(new THREE.BoxGeometry(2.2, 5.2, 2.6), ringMat);
        butt.position.set(xx, 2.6, zz);
        butt.castShadow = true;
        g.add(butt);
      }
    }
    // Warm lamps in the tunnel crown
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff1cf, emissive: 0xffc36a, emissiveIntensity: 1.6, roughness: 0.4 });
    const lamps = Math.max(3, Math.round(len / 7));
    for (let k = 1; k < lamps; k++) {
      const zz = -len / 2 + (len * k) / lamps;
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.16, 0.5), lampMat);
      lamp.position.set(0, R - 1.1, zz);
      g.add(lamp);
    }
    return g;
  }
  for (const tc of tunnelCenters) buildTunnel(tc);

  // ---------- palms ----------
  const palmRng = seededRandom(48311);
  const P_CLEAR = HALF_ROAD + 3.2;
  function nearTunnel(x, z) {
    for (const t of tunnelCenters) {
      if ((x - t.x) ** 2 + (z - t.z) ** 2 < 46 * 46) return true;
    }
    return false;
  }
  // Trunk: leaning, ringed tube with a flared root boss and green crownshaft (vertex-coloured)
  const trunkGeo = createPalmTrunkGeometry();
  // Crown: 13 arching pinnate fronds, each a curved rib with ~40 tapering leaflets (real geometry,
  // no cone/triangle fronds). Vertex colours carry the green root→tip gradient and rib tones.
  const crownGeo = createPalmCrownGeometry();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.35 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.78, metalness: 0.0, side: THREE.DoubleSide, envMapIntensity: 0.3 });
  // Per-palm tint (near-neutral: it modulates the green vertex colours, giving natural variety)
  const FROND_COLS = [0xffffff, 0xf3f6e4, 0xe6efd9, 0xf6f2dc, 0xe9f0df, 0xdde8d0];
  const palmTrunks = [];
  const palmCrowns = [];
  const addPalm = (x, z, scale) => {
    if (inPond(x, z, 2.6)) return; // palms frame the lagoon, never stand in it
    const y = terrainHeight(x, z);
    const ry = palmRng() * Math.PI * 2;
    palmTrunks.push({ x, y: y - 0.25, z, ry, s: scale });
    palmCrowns.push({ x, y: y - 0.25, z, ry, s: scale, color: FROND_COLS[Math.floor(palmRng() * FROND_COLS.length)] });
  };
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    // Seaward row: just behind the white guardrail on the shoulder shelf
    if (i % 2 === 0 && palmRng() < 0.62) {
      const lat = HALF_ROAD + 2.6 + palmRng() * 2.6;
      const x = s.pos.x + s.right.x * lat + (palmRng() - 0.5) * 2.4;
      const z = s.pos.z + s.right.z * lat + (palmRng() - 0.5) * 2.4;
      if (!nearTunnel(x, z)) addPalm(x, z, 0.85 + palmRng() * 0.45);
    }
    // Inland row: sparse palms and shrubs on the cliff side
    if (i % 3 === 1 && palmRng() < 0.4) {
      const lat = -(HALF_ROAD + 4.2 + palmRng() * 6.5);
      const x = s.pos.x + s.right.x * lat + (palmRng() - 0.5) * 3;
      const z = s.pos.z + s.right.z * lat + (palmRng() - 0.5) * 3;
      if (!nearTunnel(x, z)) addPalm(x, z, 0.75 + palmRng() * 0.4);
    }
  }
  K.addInstances(root, trunkGeo, trunkMat, palmTrunks, { castShadow: true, name: 'coast-palm-trunks' });
  K.addInstances(root, crownGeo, crownMat, palmCrowns, { castShadow: true, name: 'coast-palm-crowns' });

  // ---------- rocks + maquis scrub on the cliff side ----------
  const rockRng = seededRandom(9182);
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
  const ROCK_COLS = [0xb9ae98, 0xa89d88, 0xc4b8a0, 0x9a917e, 0xb0a48c];
  const rockItems = [];
  const bushGeo = new THREE.IcosahedronGeometry(1, 1);
  const bushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
  const BUSH_COLS = [0x6b7a45, 0x7d8850, 0x5a6a3c, 0x86854c];
  const bushItems = [];
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    // Boulders at the foot of the cliff on the inland side
    if (rockRng() < 0.8) {
      const lat = -(HALF_ROAD + 3.0 + rockRng() * 9);
      const x = s.pos.x + s.right.x * lat + (rockRng() - 0.5) * 2.5;
      const z = s.pos.z + s.right.z * lat + (rockRng() - 0.5) * 2.5;
      if (inPond(x, z, 1.0)) continue;
      const sc = 0.8 + rockRng() * 2.3;
      rockItems.push({
        x, y: terrainHeight(x, z) + sc * 0.25, z,
        ry: rockRng() * 6.28, sx: sc * (0.8 + rockRng() * 0.5), sy: sc * (0.6 + rockRng() * 0.5), sz: sc * (0.8 + rockRng() * 0.5),
        color: ROCK_COLS[Math.floor(rockRng() * ROCK_COLS.length)],
      });
    }
    // Seaward rocks peeking out below the road edge (visible from the cliff-side bends)
    if (i % 2 === 0 && rockRng() < 0.7) {
      const lat = HALF_ROAD + 7 + rockRng() * 16;
      const x = s.pos.x + s.right.x * lat + (rockRng() - 0.5) * 4;
      const z = s.pos.z + s.right.z * lat + (rockRng() - 0.5) * 4;
      const sc = 1.2 + rockRng() * 3.2;
      rockItems.push({
        x, y: terrainHeight(x, z) + sc * 0.2, z,
        ry: rockRng() * 6.28, sx: sc * (0.8 + rockRng() * 0.6), sy: sc * (0.6 + rockRng() * 0.6), sz: sc * (0.8 + rockRng() * 0.6),
        color: ROCK_COLS[Math.floor(rockRng() * ROCK_COLS.length)],
      });
    }
    // Scrub bushes above the rocks
    if (rockRng() < 0.72) {
      const lat = -(HALF_ROAD + 6 + rockRng() * 30);
      const x = s.pos.x + s.right.x * lat + (rockRng() - 0.5) * 5;
      const z = s.pos.z + s.right.z * lat + (rockRng() - 0.5) * 5;
      if (inPond(x, z, 1.6)) continue;
      const sc = 0.8 + rockRng() * 1.3;
      bushItems.push({
        x, y: terrainHeight(x, z) + sc * 0.45, z,
        ry: rockRng() * 6.28, sx: sc * 1.25, sy: sc * 0.8, sz: sc * 1.25,
        color: BUSH_COLS[Math.floor(rockRng() * BUSH_COLS.length)],
      });
    }
  }
  K.addInstances(root, rockGeo, rockMat, rockItems, { castShadow: true, name: 'coast-rocks' });
  K.addInstances(root, bushGeo, bushMat, bushItems, { castShadow: false, name: 'coast-scrub' });

  // ---------- sea-spray puddles from waves breaking over the road (recessed basins) ----------
  const puddles = K.addPuddles(root, {
    samples,
    halfWidth: HALF_ROAD - 0.3,
    count: 18,
    seed: 8603,
    envIntensity: 1.25,
    opacity: 0.86,
    ambient: 0.5,
    sizeScale: 0.95,
    crown: 0.07,
  });

  // ---------- coastal lagoon: roadside freshwater pool with sandy banks, stones, foam and reflections ----------
  const pond = createPond(root, {
    x: pondSpot.x,
    z: pondSpot.z,
    rx: POND.rx,
    rz: POND.rz,
    rot: pondSpot.rot,
    terrainHeight,
    depth: POND.depth,
    bankRise: 0.24,
    style: 'sand',
    seed: POND.seed,
    stones: 28,
    shallow: [0.14, 0.42, 0.42],
    deep: [0.015, 0.15, 0.25],
    foam: [0.66, 0.76, 0.8],
    envMapIntensity: 1.0,
    waveAmp: 0.27,
    waveScale: 0.32,
    alphaShallow: 0.58,
    alphaDeep: 0.95,
    name: 'coast-lagoon',
  });

  // ---------- dry Mediterranean grass: tufts + crossed blade cards on the inland hillsides and lagoon banks ----------
  const GRASS_PALETTE = {
    root: [0.2, 0.18, 0.06],
    mid: [0.38, 0.4, 0.12],
    tip: [0.78, 0.74, 0.32],
    tints: [[1.0, 0.95, 0.68], [1.06, 1.0, 0.66], [0.86, 0.98, 0.72], [1.04, 0.92, 0.62]],
  };
  const grass = addGrassField(root, {
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    count: 7800,
    seed: 4733,
    bladeHeight: 0.86,
    roadPad: 2.2,
    lateralMax: 24,
    falloff: 1.35,
    sides: [-1],
    palette: GRASS_PALETTE,
    wind: 1.1,
    sss: 0.62,
    sunDir: [0.42, 0.78, -0.46],
    sunColor: [1.0, 0.9, 0.62],
    skip: (x, z) => pond.contains(x, z, 1.4),
    name: 'coast-grass',
  });
  const pondGrass = addGrassField(root, {
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    count: 1700,
    seed: 5231,
    bladeHeight: 1.0,
    cardFrac: 0.5,
    palette: GRASS_PALETTE,
    wind: 1.05,
    sss: 0.62,
    sunDir: [0.42, 0.78, -0.46],
    sunColor: [1.0, 0.9, 0.62],
    scatter: pondBankScatter(pond, terrainHeight, { from: 0.99, to: 1.46 }),
    skip: (x, z) => pond.contains(x, z, 0.4),
    name: 'coast-lagoon-grass',
  });

  // ---------- runtime ----------
  let oceanFrame = 0;
  function update(time, dt, camera, playerPos) {
    if (puddles) puddles.update(dt, camera);
    pond.update(time);
    grass.update(time);
    pondGrass.update(time);
    sunRig.follow(playerPos);
    K.followSky(sky, camera);

    // Ocean: gentle vertex swell + drifting glitter texture
    oceanTex.offset.x = (time * 0.012) % 1;
    oceanTex.offset.y = (time * 0.008) % 1;
    oceanFrame++;
    if (oceanFrame % 2 === 0) {
      const ox = ocean.position.x;
      const oz = ocean.position.z;
      for (let i = 0; i < oceanPos.count; i++) {
        const idx = i * 3;
        const x = oceanPos.array[idx] + ox;
        const z = oceanPos.array[idx + 2] + oz;
        const y =
          Math.sin(x * 0.021 + time * 1.05) * 0.55 +
          Math.sin(z * 0.027 + time * 0.82) * 0.42 +
          Math.sin((x + z) * 0.049 + time * 1.7) * 0.26 +
          Math.sin((x - z * 0.6) * 0.083 - time * 2.1) * 0.14;
        oceanPos.array[idx + 1] = oceanBaseY[i] + y;
      }
      oceanPos.needsUpdate = true;
      oceanGeo.computeVertexNormals();
    }
  }

  return {
    id: 'coast',
    name: 'Mediterranean Cliffs',
    shortName: 'COASTAL',
    tag: 'MEDITERRANEAN CLIFFS · BLUE SKY HIGHWAY',
    isNight: false,
    envKind: 'coast',
    envIntensity: 0.95,
    curve,
    length,
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    barrierLat: HALF_ROAD + 0.90, // inner face of the white steel guardrail — the solid border
    wallMargin: HALF_ROAD - 0.10, // straight-car centre limit = barrierLat − CAR_HALF_W
    shortcuts: shortcut ? [shortcut] : [],
    startPose: () => {
      const p = curve.getPointAt(0.004);
      const tan = curve.getTangentAt(0.004).normalize();
      return { pos: p, yaw: Math.atan2(tan.x, tan.z) };
    },
    update,
    dispose: () => {
      pond.dispose();
      grass.dispose();
      pondGrass.dispose();
      K.teardown(scene, root, puddles);
    },
    puddles,
    water: pond,
    stats: {
      palms: palmTrunks.length,
      rocks: rockItems.length + bushItems.length,
      tunnels: tunnelCenters.length,
      samples: samples.length,
      puddles: puddles ? puddles.count : 0,
      grass: grass.count + pondGrass.count,
      pond: { x: +pond.x.toFixed(1), z: +pond.z.toFixed(1), waterY: +pond.waterY.toFixed(2) },
    },
  };
}
