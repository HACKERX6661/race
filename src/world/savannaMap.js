// Savanna Mountain Highway — sunlit daytime Forza-Horizon-style loop.
// Wide curved asphalt with PBR lane markings, rolling hills, layered trees, cloud sky.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assets } from './assetLoader.js';
import {
  createAsphaltTextures,
  createCurbTexture,
  createGuardrailTextures,
  createTerrainTextures,
  createSandTextures,
  createBillboardTexture,
} from './textures.js';
import { sampleCurve, buildRibbon, buildWall, smoothstep, seededRandom, disposeObject, framePoint } from './mapUtils.js';
import { createPuddleField } from './puddles.js';
import { makePondContains, pickRoadsidePond, carveTerrain, createPond, pondBankScatter } from './water.js';
import { addGrassField, addWildflowers } from './foliage.js';
import { planShortcut } from './stunts.js';

export const SAVANNA_CONTROL_POINTS = [
  [0, 0, 0],
  [4, 1.6, -92],
  [66, 5.5, -172],
  [168, 10, -196],
  [256, 8.5, -138],
  [282, 4, -38],
  [240, 2.5, 58],
  [160, 5, 112],
  [78, 8, 92],
  [36, 5.5, 136],
  [-38, 2, 176],
  [-134, 0, 146],
  [-186, -2, 54],
  [-146, 0, -38],
  [-74, 1, -62],
  [-44, -1, -22],
];

const HALF_ROAD = 8.25;
const ROAD_UV_V = 24;

function makeSkyTexture() {
  const w = 2048;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, 0, h);
  // Golden-hour savanna: deep warm blue up high melting into a dust-orange horizon band
  g.addColorStop(0.0, '#2b4f8f');
  g.addColorStop(0.26, '#5b7fae');
  g.addColorStop(0.42, '#a5a189');
  g.addColorStop(0.52, '#dfbf86');
  g.addColorStop(0.58, '#f3cd8c');
  g.addColorStop(0.64, '#d9a35e');
  g.addColorStop(0.72, '#b9854a');
  g.addColorStop(1.0, '#7e5a30');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Sun glow
  const sx = w * 0.72;
  const sy = h * 0.3;
  const sg = ctx.createRadialGradient(sx, sy, 10, sx, sy, 300);
  sg.addColorStop(0, 'rgba(255,246,220,0.95)');
  sg.addColorStop(0.12, 'rgba(255,236,195,0.55)');
  sg.addColorStop(0.5, 'rgba(255,226,180,0.16)');
  sg.addColorStop(1, 'rgba(255,226,180,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(sx - 300, sy - 300, 600, 600);

  // Soft cumulus clouds made of overlapping radial puffs
  const rng = seededRandom(55123);
  const puff = (x, y, r, alpha, tint) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1.9, 0.72);
    const pg = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    pg.addColorStop(0, `rgba(${tint},${alpha})`);
    pg.addColorStop(0.55, `rgba(${tint},${alpha * 0.55})`);
    pg.addColorStop(1, `rgba(${tint},0)`);
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  for (let i = 0; i < 46; i++) {
    const cx = rng() * w;
    const cy = h * (0.14 + rng() * 0.33);
    const scale = 0.55 + rng() * 0.9;
    const puffs = 5 + Math.floor(rng() * 5);
    for (let k = 0; k < puffs; k++) {
      const px = cx + (rng() - 0.5) * 220 * scale;
      const py = cy + (rng() - 0.5) * 44 * scale;
      // Shaded underside
      puff(px, py + 14 * scale, 62 * scale, 0.22, '150,170,196');
      // Bright top
      puff(px, py, 58 * scale, 0.6, '255,255,255');
    }
  }
  // Horizon haze band
  const hz = ctx.createLinearGradient(0, h * 0.48, 0, h * 0.64);
  hz.addColorStop(0, 'rgba(255,248,235,0)');
  hz.addColorStop(0.5, 'rgba(255,248,235,0.55)');
  hz.addColorStop(1, 'rgba(255,248,235,0)');
  ctx.fillStyle = hz;
  ctx.fillRect(0, h * 0.48, w, h * 0.16);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeCheckerTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const ctx = c.getContext('2d');
  const cell = 16;
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 16; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#f5f5f5' : '#111214';
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCanopyGeometry(scale = 1) {
  const blobs = [];
  const defs = [
    [0, 0, 0, 2.0, 1.35, 1.8],
    [1.35, -0.25, 0.5, 1.45, 1.05, 1.4],
    [-1.3, -0.2, -0.45, 1.5, 1.0, 1.35],
    [0.2, 0.55, -0.7, 1.25, 0.95, 1.2],
    [-0.4, -0.1, 1.25, 1.3, 0.95, 1.2],
  ];
  for (const [x, y, z, sx, sy, sz] of defs) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(sx * scale, sy * scale, sz * scale);
    g.translate(x * scale, y * scale, z * scale);
    blobs.push(g);
  }
  return mergeGeometries(blobs, false);
}

export function buildSavannaMap(scene) {
  const root = new THREE.Group();
  root.name = 'savanna-map';
  scene.add(root);

  const curve = new THREE.CatmullRomCurve3(
    SAVANNA_CONTROL_POINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    true,
    'catmullrom',
    0.5,
  );
  const approxLen = curve.getLength();
  const sampleCount = Math.round(approxLen / 3.2);
  const { samples, length } = sampleCurve(curve, sampleCount);

  // ---------- scene atmosphere ----------
  scene.fog = new THREE.Fog(0xe2bd84, 150, 950);

  const skyTex = makeSkyTexture();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1500, 48, 24),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: true }),
  );
  sky.renderOrder = -10;
  root.add(sky);

  // ---------- lights ----------
  const hemi = new THREE.HemisphereLight(0xffe0b0, 0x8f6236, 1.0);
  root.add(hemi);

  const sun = new THREE.DirectionalLight(0xffd49a, 3.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 300;
  sun.shadow.camera.left = -62;
  sun.shadow.camera.right = 62;
  sun.shadow.camera.top = 62;
  sun.shadow.camera.bottom = -62;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  root.add(sun);
  root.add(sun.target);
  const SUN_OFFSET = new THREE.Vector3(62, 64, 38); // low golden-hour sun for long shadows

  // ---------- terrain helpers ----------
  const tmpV = new THREE.Vector3();
  function nearestSample(x, z) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i].pos;
      const dx = p.x - x;
      const dz = p.z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return { sample: samples[best], dist: Math.sqrt(bestD) };
  }
  function rawTerrainHeight(x, z) {
    const { sample, dist } = nearestSample(x, z);
    const w = smoothstep(11, 105, dist);
    const hills =
      9 * Math.sin(x * 0.011 + 1.3) * Math.cos(z * 0.013) +
      6.5 * Math.sin((x + z) * 0.0072 + 2.1) +
      3.5 * Math.sin(x * 0.023 - z * 0.019 + 0.6);
    return sample.pos.y - 0.4 + w * (7.5 + hills);
  }

  // ---------- oasis pond site: right alongside the road, long axis following the tarmac ----------
  // Picked before the terrain is built so the hillside is carved into a real basin whose water
  // sheet sits half a metre below road level — always in view over the low guardrail.
  const POND = { rx: 14, rz: 9, gap: 5.5, depth: 3.0, seed: 6127 };
  const pondSpot = pickRoadsidePond({ samples, halfWidth: HALF_ROAD, rx: POND.rx, rz: POND.rz, gap: POND.gap, side: 0 });
  const POND_LEVEL = pondSpot.roadY - 0.5;
  const terrainHeight = carveTerrain(rawTerrainHeight, { ...pondSpot, targetY: POND_LEVEL, roadGap: POND.gap });
  const inPond = makePondContains({ ...pondSpot, seed: POND.seed });

  // ---------- terrain mesh ----------
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of samples) {
    minX = Math.min(minX, s.pos.x);
    maxX = Math.max(maxX, s.pos.x);
    minZ = Math.min(minZ, s.pos.z);
    maxZ = Math.max(maxZ, s.pos.z);
  }
  const pad = 300;
  minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
  const segs = 104;
  const terrainTex = createSandTextures({ repeat: [1, 1], tone: 'golden' });
  const terrainGeo = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position;
  const tUv = terrainGeo.attributes.uv;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i) + cx;
    const z = tPos.getZ(i) + cz;
    tPos.setX(i, x);
    tPos.setZ(i, z);
    tPos.setY(i, terrainHeight(x, z));
    tUv.setXY(i, (x - minX) / 26, (z - minZ) / 26);
  }
  terrainGeo.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainTex.map,
    roughnessMap: terrainTex.roughnessMap,
    bumpMap: terrainTex.bumpMap,
    bumpScale: 0.9,
    color: 0xf2dcb4,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.35,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  root.add(terrain);

  // ---------- road surface ----------
  const asphalt = createAsphaltTextures({ wet: false, laneCount: 5, repeat: [1, 1] });
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt.map,
    roughnessMap: asphalt.roughnessMap,
    bumpMap: asphalt.bumpMap,
    bumpScale: 0.3,
    roughness: 0.95,
    metalness: 0.05,
    envMapIntensity: 0.65,
  });
  const roadGeo = buildRibbon(samples, {
    lateralMin: -HALF_ROAD,
    lateralMax: HALF_ROAD,
    y: 0.0,
    crown: 0.07,
    lateralSegs: 12,
    uvV: ROAD_UV_V,
    length,
  });
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.receiveShadow = true;
  root.add(road);

  // Gravel shoulders
  const shoulderMat = new THREE.MeshStandardMaterial({ color: 0xa48d68, roughness: 1.0, metalness: 0.0 });
  for (const side of [-1, 1]) {
    const g = buildRibbon(samples, {
      lateralMin: side * HALF_ROAD,
      lateralMax: side * (HALF_ROAD + 3.4),
      y: -0.06,
      crown: 0,
      lateralSegs: 2,
      uvV: 20,
      length,
    });
    const m = new THREE.Mesh(g, shoulderMat);
    m.receiveShadow = true;
    root.add(m);
  }

  // Curbs on both edges (slightly raised outer lip)
  const curbTex = createCurbTexture({ repeat: [1, 1] });
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex.map,
    roughness: 0.75,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  for (const side of [-1, 1]) {
    const g = buildRibbon(samples, {
      lateralMin: side * HALF_ROAD,
      lateralMax: side * (HALF_ROAD + 0.85),
      y: 0.035,
      crown: 0,
      edgeLift: 0.07,
      lateralSegs: 2,
      uvV: 4.8,
      length,
    });
    const m = new THREE.Mesh(g, curbMat);
    m.receiveShadow = true;
    root.add(m);
  }

  // Breakable shortcut — planned before the guardrail so the beam leaves a gap at the fork
  const shortcut = planShortcut({
    id: 'savanna-shortcut', samples, halfWidth: HALF_ROAD, barrierLat: HALF_ROAD + 1.10, length, terrainHeight,
    water: pondSpot ? { x: pondSpot.x, z: pondSpot.z, radius: 30 } : null,
  });

  // Guardrails + instanced posts
  const railTex = createGuardrailTextures({ repeat: [1, 1] });
  const railMat = new THREE.MeshStandardMaterial({
    map: railTex.map,
    roughnessMap: railTex.roughnessMap,
    bumpMap: railTex.bumpMap,
    bumpScale: 0.08,
    roughness: 0.55,
    metalness: 0.85,
    side: THREE.DoubleSide,
    envMapIntensity: 1.0,
  });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x8b929c, roughness: 0.6, metalness: 0.7 });
  const postGeo = new THREE.BoxGeometry(0.13, 0.9, 0.13);
  const postPositions = [];
  for (const side of [-1, 1]) {
    const gap = shortcut && side === shortcut.gap.side ? shortcut.gap : null;
    const rail = new THREE.Mesh(
      buildWall(samples, { lateral: side * (HALF_ROAD + 1.15), y0: 0.46, y1: 0.8, uvV: 5.5, length, flare: 0.03, gap }),
      railMat,
    );
    rail.castShadow = true;
    root.add(rail);
    for (let i = 1; i < samples.length; i += 2) {
      if (gap && i >= gap.from - 1 && i <= gap.to + 1) continue;
      const p = framePoint(samples[i], side * (HALF_ROAD + 1.22), 0.42);
      postPositions.push(p);
    }
  }
  const posts = new THREE.InstancedMesh(postGeo, postMat, postPositions.length);
  const m4 = new THREE.Matrix4();
  postPositions.forEach((p, i) => {
    m4.makeTranslation(p.x, p.y, p.z);
    posts.setMatrixAt(i, m4);
  });
  posts.castShadow = true;
  posts.instanceMatrix.needsUpdate = true;
  root.add(posts);

  // ---------- start line + gantry ----------
  const s0 = samples[0];
  const gantry = new THREE.Group();
  gantry.position.copy(s0.pos);
  gantry.rotation.y = s0.yaw;
  root.add(gantry);
  const gantryMat = new THREE.MeshStandardMaterial({ color: 0x1f2733, roughness: 0.5, metalness: 0.6 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xff9f1c, roughness: 0.45, metalness: 0.3, emissive: 0x3a1e00, emissiveIntensity: 0.6 });
  for (const lx of [-10.4, 10.4]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.55, 6.8, 0.55), gantryMat);
    post.position.set(lx, 3.3, 0);
    post.castShadow = true;
    gantry.add(post);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(22, 0.6, 0.7), gantryMat);
  beam.position.set(0, 6.55, 0);
  beam.castShadow = true;
  gantry.add(beam);
  const accent = new THREE.Mesh(new THREE.BoxGeometry(22.2, 0.16, 0.76), accentMat);
  accent.position.set(0, 6.2, 0);
  gantry.add(accent);
  const checker = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF_ROAD * 2, 1.5),
    new THREE.MeshStandardMaterial({ map: makeCheckerTexture(), roughness: 0.8 }),
  );
  checker.rotation.x = -Math.PI / 2;
  checker.position.y = 0.09;
  checker.receiveShadow = true;
  gantry.add(checker);

  // ---------- billboards along the route ----------
  const billboardDefs = [
    { idx: Math.floor(samples.length * 0.12), side: 1, text: 'HZN', sub: 'HORIZON FEST', bg: '#0d1b2e', fg: '#ff9f1c' },
    { idx: Math.floor(samples.length * 0.36), side: -1, text: '27', sub: 'MOUNTAIN ROUTE', bg: '#132a1d', fg: '#e8f6c8' },
    { idx: Math.floor(samples.length * 0.58), side: 1, text: 'TURBO', sub: 'OPEN ROAD', bg: '#2a0f1e', fg: '#ffd166' },
    { idx: Math.floor(samples.length * 0.82), side: -1, text: 'DRIVE', sub: 'CHASE THE SUN', bg: '#0f1c33', fg: '#7ee8fa' },
  ];
  const postMatBill = new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.7, metalness: 0.5 });
  for (const b of billboardDefs) {
    const s = samples[b.idx % samples.length];
    const grp = new THREE.Group();
    grp.position.copy(s.pos);
    grp.rotation.y = s.yaw;
    const lateral = b.side * 25;
    const wx = s.pos.x + s.right.x * lateral;
    const wz = s.pos.z + s.right.z * lateral;
    if (inPond(wx, wz, 9)) continue; // keep the billboard posts out of the oasis
    const gy = terrainHeight(wx, wz);
    grp.position.set(wx, gy, wz);
    const bbTex = createBillboardTexture(b.text, b.sub, b.bg, b.fg);
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(7.4, 14.8),
      new THREE.MeshStandardMaterial({
        map: bbTex,
        emissiveMap: bbTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.55,
        roughness: 0.6,
        metalness: 0.1,
        side: THREE.DoubleSide,
      }),
    );
    // Face the road center: billboard on the right side faces local -X, left faces local +X
    board.rotation.y = b.side > 0 ? -Math.PI / 2 : Math.PI / 2;
    board.position.y = 10.5;
    board.castShadow = true;
    grp.add(board);
    for (const off of [-2.2, 2.2]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 11, 0.28), postMatBill);
      leg.position.set(0, 5.5, off);
      leg.castShadow = true;
      grp.add(leg);
    }
    root.add(grp);
  }

  // ---------- distant mountain peaks ----------
  const peakMat = new THREE.MeshStandardMaterial({ color: 0x7f97ab, roughness: 1.0, metalness: 0.0, flatShading: true });
  const rng = seededRandom(4471);
  const peakGeo = new THREE.ConeGeometry(1, 1, 7);
  for (let i = 0; i < 26; i++) {
    const ang = (i / 26) * Math.PI * 2 + rng() * 0.15;
    const rad = 720 + rng() * 260;
    const peak = new THREE.Mesh(peakGeo, peakMat);
    const h = 150 + rng() * 230;
    peak.scale.set(220 + rng() * 160, h, 220 + rng() * 160);
    peak.position.set(cx + Math.cos(ang) * rad, 50 + h * 0.5 - 30, cz + Math.sin(ang) * rad);
    peak.rotation.y = rng() * Math.PI;
    root.add(peak);
  }

  // ---------- reflective puddles (recessed basins with rippled reflections + wet rims) ----------
  let puddles = null;
  try {
    puddles = createPuddleField(root, {
      samples,
      halfWidth: HALF_ROAD,
      count: 26,
      seed: 1301,
      envIntensity: 1.75,
      opacity: 0.86,
      ambient: 1.1,
      sizeScale: 0.95,
      crown: 0.07,
    });
  } catch (err) {
    console.warn('[savanna] puddles unavailable', err);
    puddles = null;
  }

  // ---------- oasis pond: roadside water hole with sand banks, stones and depth-tinted water ----------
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
    stones: 26,
    shallow: [0.16, 0.42, 0.4],
    deep: [0.015, 0.13, 0.2],
    foam: [0.68, 0.76, 0.78],
    envMapIntensity: 1.0,
    waveAmp: 0.22,
    alphaShallow: 0.58,
    alphaDeep: 0.95,
    name: 'savanna-oasis',
  });

  // ---------- layered golden grass: instanced tufts + tall crossed blade cards on shoulders and the oasis banks ----------
  const GRASS_PALETTE = {
    root: [0.3, 0.23, 0.09],
    mid: [0.56, 0.46, 0.18],
    tip: [0.93, 0.8, 0.42],
    tints: [[1.0, 0.95, 0.66], [1.08, 1.0, 0.64], [0.88, 1.0, 0.72], [1.04, 0.9, 0.6], [0.94, 0.94, 0.8]],
  };
  const grass = addGrassField(root, {
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    count: 3800,
    seed: 4721,
    bladeHeight: 0.95,
    roadPad: 2.0,
    lateralMax: 26,
    falloff: 1.4,
    palette: GRASS_PALETTE,
    wind: 1.05,
    sss: 0.6,
    sunDir: [0.5, 0.74, 0.42],
    sunColor: [1.0, 0.88, 0.56],
    skip: (x, z) => pond.contains(x, z, 1.5),
    name: 'savanna-grass',
  });
  const pondGrass = addGrassField(root, {
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    count: 900,
    seed: 5219,
    bladeHeight: 1.15,
    cardFrac: 0.52,
    palette: GRASS_PALETTE,
    wind: 1.0,
    sss: 0.62,
    sunDir: [0.5, 0.74, 0.42],
    sunColor: [1.0, 0.88, 0.56],
    scatter: pondBankScatter(pond, terrainHeight, { from: 0.99, to: 1.5 }),
    skip: (x, z) => pond.contains(x, z, 0.4),
    name: 'savanna-oasis-grass',
  });
  addWildflowers(root, {
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    count: 160,
    seed: 9143,
    roadPad: 2.6,
    lateralMax: 20,
    colors: [0xffe066, 0xffffff, 0xff9f43, 0xf7d05a],
    skip: (x, z) => pond.contains(x, z, 1.2),
    name: 'savanna-flowers',
  });

  // ---------- trees (instanced, layered) ----------
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.95, metalness: 0.0 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, flatShading: true });
  const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, flatShading: true });

  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.36, 1, 7);
  trunkGeo.translate(0, 0.5, 0);
  const bushCanopyGeo = makeCanopyGeometry(1.0);
  const acaciaCanopyGeo = makeCanopyGeometry(1.25);
  acaciaCanopyGeo.scale(1.15, 0.62, 1.15);
  const pineConeA = new THREE.ConeGeometry(1, 1, 7);
  const pineConeB = new THREE.ConeGeometry(1, 1, 7);
  const pineGeo = mergeGeometries([
    pineConeA.clone().scale(2.1, 4.4, 2.1).translate(0, 4.1, 0),
    pineConeB.clone().scale(1.5, 3.6, 1.5).translate(0, 6.6, 0),
  ], false);

  const acaciaList = [];
  const bushList = [];
  const pineList = [];
  const treeRng = seededRandom(99173);

  // Dry-season foliage: pale gold canopy, dusty olive scrub, brown-grey deadwood
  const GOLD = new THREE.Color(0xd8b65c);
  const OLIVE = new THREE.Color(0xa8923f);
  const DEEP = new THREE.Color(0x8a7434);
  const DARK = new THREE.Color(0x6b5a2e);

  // Hard clearance from the road centreline: asphalt + gravel shoulder + guardrail + canopy footprint.
  const TREE_ROAD_CLEAR = HALF_ROAD + 9.4;
  const TREE_ROAD_CLEAR2 = TREE_ROAD_CLEAR * TREE_ROAD_CLEAR;
  function isClearOfRoad(x, z) {
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i].pos;
      const dx = p.x - x;
      const dz = p.z - z;
      if (dx * dx + dz * dz < TREE_ROAD_CLEAR2) return false;
    }
    return true;
  }

  function pushTree(list, x, z, h, c1, c2) {
    // Never place a tree on (or overhanging) the carriageway, whatever the curve geometry says.
    if (!isClearOfRoad(x, z)) return false;
    // ...and never in the oasis pond or on its bank collar (palms/grass ring the water instead)
    if (inPond(x, z, 2.2)) return false;
    const y = terrainHeight(x, z) - 0.15;
    list.push({ x, y, z, h, rot: treeRng() * Math.PI * 2, c1, c2 });
    return true;
  }

  for (let i = 0; i < samples.length; i += 2) {
    const s = samples[i];
    for (const side of [-1, 1]) {
      // Row 1: sparse — dry savanna, only a few flat-topped acacias / scrub near the road
      if (treeRng() < 0.3) {
        const lat = side * (16.5 + treeRng() * 16);
        const x = s.pos.x + s.right.x * lat + (treeRng() - 0.5) * 4;
        const z = s.pos.z + s.right.z * lat + (treeRng() - 0.5) * 4;
        const roll = treeRng();
        if (roll < 0.6) pushTree(acaciaList, x, z, 0.85 + treeRng() * 0.5, OLIVE, GOLD);
        else if (roll < 0.9) pushTree(bushList, x, z, 0.7 + treeRng() * 0.5, DEEP, OLIVE);
        else pushTree(pineList, x, z, 0.7 + treeRng() * 0.45, DARK, DEEP);
      }
      // Row 2: further back on the hillsides — still sparse, so sand stays visible between trees
      if (treeRng() < 0.26) {
        const lat = side * (36 + treeRng() * 42);
        const x = s.pos.x + s.right.x * lat + (treeRng() - 0.5) * 10;
        const z = s.pos.z + s.right.z * lat + (treeRng() - 0.5) * 10;
        const roll = treeRng();
        if (roll < 0.45) pushTree(bushList, x, z, 0.95 + treeRng() * 0.7, DARK, DEEP);
        else if (roll < 0.8) pushTree(pineList, x, z, 1.0 + treeRng() * 0.7, DARK, DEEP);
        else pushTree(acaciaList, x, z, 0.9 + treeRng() * 0.6, OLIVE, GOLD);
      }
    }
  }

  function buildTreeInstances(list, canopyGeo, canopyY, canopyScale, isPine = false) {
    if (!list.length) return;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
    const canopies = new THREE.InstancedMesh(canopyGeo, isPine ? pineMat : leafMat, list.length);
    const mat = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const col = new THREE.Color();
    list.forEach((t, i) => {
      const trunkH = (isPine ? 2.2 : 3.4) * t.h;
      const trunkW = 1.5 * t.h;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot);
      pos.set(t.x, t.y, t.z);
      scl.set(trunkW, trunkH, trunkW);
      mat.compose(pos, q, scl);
      trunks.setMatrixAt(i, mat);

      const cs = canopyScale * t.h;
      pos.set(t.x, t.y + canopyY * t.h, t.z);
      scl.set(cs, cs, cs);
      mat.compose(pos, q, scl);
      canopies.setMatrixAt(i, mat);
      col.copy(t.c1).lerp(t.c2, (i * 0.37) % 1);
      canopies.setColorAt(i, col);
    });
    trunks.castShadow = true;
    canopies.castShadow = true;
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    root.add(trunks, canopies);
  }

  // Optional GLB tree drop-in: replace up to 36 close trees with the loaded model.
  let glbTaken = 0;
  const glbTree = assets.get('tree');
  const glbAcacia = assets.get('tree_acacia');
  const replaceWithGLB = (list, model, limit) => {
    if (!model) return;
    let taken = 0;
    for (let i = list.length - 1; i >= 0 && taken < limit; i--) {
      const t = list[i];
      const g = model.clone(true);
      const s = (0.55 + (t.h - 0.8) * 0.7) * 1.35;
      g.scale.multiplyScalar(s);
      g.position.set(t.x, t.y, t.z);
      g.rotation.y = t.rot;
      root.add(g);
      list.splice(i, 1);
      taken++;
      glbTaken++;
    }
  };
  replaceWithGLB(bushList, glbTree, 30);
  replaceWithGLB(acaciaList, glbAcacia, 18);

  buildTreeInstances(acaciaList, acaciaCanopyGeo, 4.35, 1.0);
  buildTreeInstances(bushList, bushCanopyGeo, 3.75, 1.05);
  buildTreeInstances(pineList, pineGeo, 0, 1.0, true);

  // ---------- runtime ----------
  let timeAcc = 0;
  function update(time, dt, camera, playerPos) {
    timeAcc = time;
    if (puddles) puddles.update(dt, camera);
    pond.update(time);
    grass.update(time);
    pondGrass.update(time);
    if (playerPos) {
      tmpV.copy(playerPos);
      tmpV.y = 0;
      sun.target.position.copy(tmpV);
      sun.position.copy(tmpV).add(SUN_OFFSET);
      sun.target.updateMatrixWorld();
    }
    if (camera) sky.position.set(camera.position.x, 0, camera.position.z);
  }

  function dispose() {
    if (puddles) {
      try { puddles.dispose(); } catch { /* already gone */ }
      puddles = null;
    }
    try { pond.dispose(); } catch { /* already gone */ }
    try { grass.dispose(); } catch { /* already gone */ }
    try { pondGrass.dispose(); } catch { /* already gone */ }
    scene.remove(root);
    disposeObject(root);
    if (scene.fog) scene.fog = null;
  }

  function startPose(t = 0.004) {
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    return { pos: p, yaw: Math.atan2(tan.x, tan.z) };
  }

  return {
    id: 'savanna',
    name: 'Savanna Mountain Highway',
    shortName: 'SAVANNA',
    tag: 'SAVANNA MOUNTAIN HIGHWAY · DAYLIGHT',
    isNight: false,
    dustiness: 1.8,
    dust: [0xe8cf9c, 0xb08a56],
    curve,
    length,
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    barrierLat: HALF_ROAD + 1.10, // inner face of the guardrail beam — the solid border
    wallMargin: HALF_ROAD + 0.10, // straight-car centre limit = barrierLat − CAR_HALF_W
    shortcuts: shortcut ? [shortcut] : [],
    startPose,
    update,
    dispose,
    puddles,
    water: pond,
    stats: {
      trees: acaciaList.length + bushList.length + pineList.length + glbTaken,
      glbTrees: glbTaken,
      samples: samples.length,
      puddles: puddles ? puddles.count : 0,
      grass: grass.count + pondGrass.count,
      pond: { x: +pond.x.toFixed(1), z: +pond.z.toFixed(1), waterY: +pond.waterY.toFixed(2) },
    },
  };
}
