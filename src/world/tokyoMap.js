// Tokyo Expressway — night, wet, elevated loop.
// Wet reflective PBR asphalt, concrete barriers, streetlamps with light pools,
// overhead expressway gantries, a short tunnel, and crisp window-grid skyscrapers.
import * as THREE from 'three';
import {
  createAsphaltTextures,
  createCurbTexture,
  createSkyscraperTextures,
  createBillboardTexture,
  createGlowTexture,
} from './textures.js';
import { sampleCurve, buildRibbon, buildWall, seededRandom, disposeObject } from './mapUtils.js';
import { createPuddleField } from './puddles.js';

export const TOKYO_CONTROL_POINTS = [
  [-20, 15, 30],
  [-10, 16, -70],
  [50, 17, -140],
  [140, 16, -150],
  [200, 15, -80],
  [248, 16.5, -10],
  [250, 18, 80],
  [190, 17, 140],
  [110, 15.5, 120],
  [64, 14.5, 160],
  [0, 14.5, 200],
  [-90, 15.5, 172],
  [-140, 17, 100],
  [-110, 18, 20],
  [-150, 17, -60],
  [-110, 16, -120],
  [-60, 15, -60],
];

const HALF_ROAD = 8.4;
const ROAD_UV_V = 22;

function makeNightSkyTexture() {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.0, '#02040a');
  g.addColorStop(0.34, '#060c1c');
  g.addColorStop(0.47, '#0e1a33');
  g.addColorStop(0.525, '#22304f');
  g.addColorStop(0.56, '#3b3350');
  g.addColorStop(0.6, '#10131f');
  g.addColorStop(1.0, '#04060b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Stars
  const rng = seededRandom(1337);
  for (let i = 0; i < 320; i++) {
    const x = rng() * w;
    const y = rng() * h * 0.42;
    const r = rng() * 1.2 + 0.3;
    ctx.fillStyle = `rgba(200,220,255,${0.25 + rng() * 0.6})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // City glow smears near the horizon
  for (let i = 0; i < 12; i++) {
    const x = rng() * w;
    const gr = ctx.createRadialGradient(x, h * 0.55, 4, x, h * 0.55, 130);
    const col = ['255,150,80', '120,180,255', '255,90,150', '255,210,140'][i % 4];
    gr.addColorStop(0, `rgba(${col},0.20)`);
    gr.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = gr;
    ctx.fillRect(x - 130, h * 0.42, 260, 180);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function makeCityGroundTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rng = seededRandom(2468);
  ctx.fillStyle = '#070a12';
  ctx.fillRect(0, 0, size, size);

  // City blocks
  for (let i = 0; i < 90; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 18 + rng() * 44;
    const h = 14 + rng() * 30;
    ctx.fillStyle = rng() > 0.5 ? '#0d1220' : '#0b101b';
    ctx.fillRect(x, y, w, h);
    for (let k = 0; k < 14; k++) {
      ctx.fillStyle = rng() > 0.4 ? 'rgba(255,205,130,0.55)' : 'rgba(130,200,255,0.5)';
      ctx.fillRect(x + rng() * w, y + rng() * h, 2, 2);
    }
  }
  // Street grid with amber/white lights
  ctx.strokeStyle = 'rgba(40,56,92,0.9)';
  ctx.lineWidth = 7;
  for (let i = 0; i <= 4; i++) {
    const p = (i / 4) * size;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p + 30, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p - 24);
    ctx.stroke();
  }
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,196,120,0.85)' : 'rgba(190,225,255,0.8)';
    ctx.fillRect(rng() * size, rng() * size, 2.4, 2.4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.anisotropy = 8;
  return tex;
}

function makeSignTexture(text, sub, bg = '#0c6b3a', fg = '#f4f7fb', accent = '#ffffff') {
  const w = 512;
  const h = 160;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 54px sans-serif';
  ctx.fillText(text, w / 2, h * 0.4);
  ctx.font = 'bold 26px sans-serif';
  ctx.fillStyle = accent;
  ctx.fillText(sub, w / 2, h * 0.76);
  // Up arrow
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(60, 100);
  ctx.lineTo(60, 62);
  ctx.lineTo(44, 78);
  ctx.lineTo(44, 68);
  ctx.lineTo(68, 46);
  ctx.lineTo(92, 68);
  ctx.lineTo(92, 78);
  ctx.lineTo(76, 62);
  ctx.lineTo(76, 100);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makePoolTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,226,180,0.62)');
  g.addColorStop(0.45, 'rgba(255,205,150,0.28)');
  g.addColorStop(1, 'rgba(255,190,120,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildTokyoMap(scene) {
  const root = new THREE.Group();
  root.name = 'tokyo-map';
  scene.add(root);

  const curve = new THREE.CatmullRomCurve3(
    TOKYO_CONTROL_POINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    true,
    'catmullrom',
    0.5,
  );
  const approxLen = curve.getLength();
  const sampleCount = Math.round(approxLen / 3.2);
  const { samples, length } = sampleCurve(curve, sampleCount);
  const N = samples.length;
  const rng = seededRandom(8088);

  // ---------- atmosphere ----------
  // Smooth dark-blue exponential fog: distant towers dissolve into the night sky instead of ending on a hard plane
  scene.fog = new THREE.FogExp2(0x080d1e, 0.00135);

  const skyTex = makeNightSkyTexture();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1500, 48, 24),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.renderOrder = -10;
  root.add(sky);

  // ---------- lighting ----------
  root.add(new THREE.HemisphereLight(0x3a4f7d, 0x0b0d13, 0.85));
  root.add(new THREE.AmbientLight(0x24304a, 0.55));

  const moon = new THREE.DirectionalLight(0x9fb9ff, 0.95);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.camera.near = 10;
  moon.shadow.camera.far = 260;
  moon.shadow.camera.left = -46;
  moon.shadow.camera.right = 46;
  moon.shadow.camera.top = 46;
  moon.shadow.camera.bottom = -46;
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.04;
  root.add(moon);
  root.add(moon.target);
  const MOON_OFFSET = new THREE.Vector3(42, 88, -36);

  // ---------- ground plane (city floor far below the deck) ----------
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of samples) {
    minX = Math.min(minX, s.pos.x); maxX = Math.max(maxX, s.pos.x);
    minZ = Math.min(minZ, s.pos.z); maxZ = Math.max(maxZ, s.pos.z);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;

  const groundTex = makeCityGroundTexture();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(2400, 2400),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.7, metalness: 0.15, envMapIntensity: 0.25 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(cx, 0, cz);
  root.add(ground);

  // distance from a point to the nearest road sample (XZ)
  function roadDistance(x, z) {
    let best = Infinity;
    for (let i = 0; i < N; i++) {
      const p = samples[i].pos;
      const dx = p.x - x;
      const dz = p.z - z;
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  // ---------- wet expressway deck ----------
  const asphalt = createAsphaltTextures({ wet: true, laneCount: 5, repeat: [1, 1] });
  const roadMat = new THREE.MeshPhysicalMaterial({
    map: asphalt.map,
    roughnessMap: asphalt.roughnessMap,
    bumpMap: asphalt.bumpMap,
    color: 0x9aa2b8, // darkens the deck so lane paint and lamp reflections stand out
    bumpScale: 0.22,
    roughness: 0.85,
    metalness: 0.12,
    clearcoat: 0.8,
    clearcoatRoughness: 0.08,
    envMapIntensity: 2.3,
  });
  const road = new THREE.Mesh(
    buildRibbon(samples, {
      lateralMin: -HALF_ROAD,
      lateralMax: HALF_ROAD,
      y: 0,
      crown: 0.06,
      lateralSegs: 12,
      uvV: ROAD_UV_V,
      length,
    }),
    roadMat,
  );
  road.receiveShadow = true;
  root.add(road);

  // Painted edge curbs (thin, toned down at night)
  const curbTex = createCurbTexture({ repeat: [1, 1] });
  const curbMat = new THREE.MeshStandardMaterial({ map: curbTex.map, color: 0x9ca3b5, roughness: 0.6, metalness: 0.05, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(
      buildRibbon(samples, {
        lateralMin: side * HALF_ROAD,
        lateralMax: side * (HALF_ROAD + 0.5),
        y: 0.02,
        lateralSegs: 1,
        uvV: 4.2,
        length,
      }),
      curbMat,
    );
    m.receiveShadow = true;
    root.add(m);
  }

  // Concrete barriers + deck fascia
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x8d929e, roughness: 0.82, metalness: 0.05, envMapIntensity: 0.5, side: THREE.DoubleSide });
  const concreteDark = new THREE.MeshStandardMaterial({ color: 0x565b67, roughness: 0.9, metalness: 0.05, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const barrier = new THREE.Mesh(
      buildWall(samples, { lateral: side * (HALF_ROAD + 0.35), y0: 0, y1: 1.1, uvV: 8, length, flare: 0.12 }),
      concreteMat,
    );
    barrier.receiveShadow = true;
    root.add(barrier);
    // Outer fascia beam
    const fascia = new THREE.Mesh(
      buildWall(samples, { lateral: side * (HALF_ROAD + 0.95), y0: -0.9, y1: 0.05, uvV: 8, length }),
      concreteDark,
    );
    root.add(fascia);
    // Barrier top rail (jersey barrier cap)
    const cap = new THREE.Mesh(
      buildRibbon(samples, {
        lateralMin: side * (HALF_ROAD + 0.1),
        lateralMax: side * (HALF_ROAD + 0.68),
        y: 1.1,
        crown: 0.04,
        lateralSegs: 1,
        uvV: 8,
        length,
      }),
      concreteMat,
    );
    root.add(cap);
  }

  // ---------- support piers ----------
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x4e5361, roughness: 0.9, metalness: 0.05 });
  const columnGeo = new THREE.BoxGeometry(2.6, 1, 2.0);
  const capGeo = new THREE.BoxGeometry(9.6, 0.95, 2.1);
  for (let i = 0; i < N; i += 11) {
    const s = samples[i];
    const g = new THREE.Group();
    g.position.set(s.pos.x, 0, s.pos.z);
    g.rotation.y = s.yaw;
    const deckBottom = s.pos.y - 0.9;
    const col = new THREE.Mesh(columnGeo, pierMat);
    col.scale.y = Math.max(1, deckBottom);
    col.position.y = Math.max(1, deckBottom) / 2;
    g.add(col);
    const cap = new THREE.Mesh(capGeo, pierMat);
    cap.position.y = deckBottom - 0.35;
    g.add(cap);
    root.add(g);
  }

  // ---------- tunnel section ----------
  const tunnelStart = Math.floor(N * 0.5);
  const tunnelLen = 20;
  const tunnelSet = new Set();
  for (let k = -1; k <= tunnelLen; k++) tunnelSet.add((tunnelStart + k + N) % N);
  const tunnelSlice = [];
  for (let k = 0; k <= tunnelLen; k++) tunnelSlice.push(samples[(tunnelStart + k) % N]);

  const tunnelMat = new THREE.MeshStandardMaterial({ color: 0x3c4049, roughness: 0.85, metalness: 0.08, side: THREE.DoubleSide, envMapIntensity: 0.3 });
  for (const side of [-1, 1]) {
    root.add(new THREE.Mesh(buildWall(tunnelSlice, { lateral: side * (HALF_ROAD + 0.45), y0: 1.0, y1: 5.7, uvV: 9, closed: false }), tunnelMat));
  }
  const tunnelRoof = new THREE.Mesh(
    buildRibbon(tunnelSlice, { lateralMin: -(HALF_ROAD + 1.0), lateralMax: HALF_ROAD + 1.0, y: 5.7, lateralSegs: 4, uvV: 9, closed: false }),
    tunnelMat,
  );
  root.add(tunnelRoof);

  // Tunnel portals
  for (const idx of [tunnelStart, (tunnelStart + tunnelLen) % N]) {
    const s = samples[idx];
    const portal = new THREE.Group();
    portal.position.copy(s.pos);
    portal.rotation.y = s.yaw;
    for (const lx of [-(HALF_ROAD + 1.15), HALF_ROAD + 1.15]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.3, 7.2, 1.6), tunnelMat);
      pillar.position.set(lx, 3.3, 0);
      portal.add(pillar);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry((HALF_ROAD + 1.15) * 2 + 1.3, 1.5, 1.8), tunnelMat);
    lintel.position.set(0, 7.2, 0);
    portal.add(lintel);
    // Amber warning strips on the portal face
    const stripMat = new THREE.MeshStandardMaterial({ color: 0xffb020, emissive: 0xff9a10, emissiveIntensity: 1.2, roughness: 0.4 });
    for (const lx of [-5.2, 0, 5.2]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.22, 0.1), stripMat);
      strip.position.set(lx, 6.9, 0.95);
      portal.add(strip);
    }
    root.add(portal);
  }

  const tunnelLightMat = new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffe2b8, emissiveIntensity: 1.35, roughness: 0.4 });
  const glowWarm = createGlowTexture('rgba(255,244,220,1)', 'rgba(255,215,160,0.5)', 'rgba(255,190,110,0)');
  for (let k = 1; k < tunnelLen; k += 2) {
    const s = tunnelSlice[k];
    const g = new THREE.Group();
    g.position.copy(s.pos);
    g.rotation.y = s.yaw;
    const lampBar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.09, 0.5), tunnelLightMat);
    lampBar.position.set(0, 5.62, 0);
    g.add(lampBar);
    root.add(g);
  }

  // ---------- streetlamps + fake light pools ----------
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x30343d, roughness: 0.55, metalness: 0.75 });
  const lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xfff0d4, emissive: 0xffd7a0, emissiveIntensity: 1.5, roughness: 0.4 });
  const poolTex = makePoolTexture();
  const poolMat = new THREE.MeshBasicMaterial({
    map: poolTex,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const poleGeo = new THREE.CylinderGeometry(0.075, 0.12, 7.0, 8);
  const armGeo = new THREE.CylinderGeometry(0.055, 0.065, 2.5, 6);
  armGeo.rotateZ(Math.PI / 2);
  const headGeo = new THREE.BoxGeometry(0.9, 0.11, 0.32);
  const spriteMat = new THREE.SpriteMaterial({
    map: glowWarm,
    color: 0xffd6a0,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const poolGeo = new THREE.PlaneGeometry(12, 20);
  poolGeo.rotateX(-Math.PI / 2);

  let lampCount = 0;
  for (let i = 0; i < N; i += 11) {
    if (tunnelSet.has(i)) continue;
    const s = samples[i];
    const side = (lampCount % 2 === 0) ? 1 : -1;
    lampCount++;
    const g = new THREE.Group();
    g.position.copy(s.pos);
    g.rotation.y = s.yaw;

    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(-side * (HALF_ROAD + 0.42), 4.05, 0);
    g.add(pole);
    const arm = new THREE.Mesh(armGeo, poleMat);
    arm.position.set(-side * (HALF_ROAD + 0.42) + side * 1.18, 7.45, 0);
    g.add(arm);
    const head = new THREE.Mesh(headGeo, lampHeadMat);
    head.position.set(-side * (HALF_ROAD + 0.42) + side * 2.25, 7.4, 0);
    g.add(head);

    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.set(-side * (HALF_ROAD + 0.42) + side * 2.25, 7.35, 0);
    sprite.scale.set(4.2, 4.2, 1);
    g.add(sprite);

    // Warm pool of light on the wet road (fake point light for performance)
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.position.set(side * 4.4, 0.075, 0);
    pool.renderOrder = 2;
    g.add(pool);

    root.add(g);
  }

  // ---------- overhead expressway gantries & signs ----------
  const gantryMat = new THREE.MeshStandardMaterial({ color: 0x6c727f, roughness: 0.55, metalness: 0.7 });
  const signDefs = [
    ['SHUTO EXPWY', 'INNER CIRCULAR · ROUTE C1', '#0c6b3a', '#f4f7fb', '#ffd166'],
    ['TOKYO BAY', 'ROUTE 11 · BAY SHORE', '#0c6b3a', '#f4f7fb', '#ffd166'],
    ['SHIBUYA', 'EXIT 3 · 400 m', '#0c4f8a', '#f4f7fb', '#ffe08a'],
    ['KEEP LANE', 'SPEED LIMIT 80', '#0c6b3a', '#eef3fa', '#ffffff'],
    ['GINZA', 'EXIT 5 · NEXT LEFT', '#0c4f8a', '#f4f7fb', '#ffe08a'],
    ['SHINJUKU', 'ROUTE 4 · 1.2 km', '#0c6b3a', '#f4f7fb', '#ffd166'],
  ];
  const signMats = signDefs.map(([t, s, bg, fg, ac]) => {
    const tx = makeSignTexture(t, s, bg, fg, ac);
    return new THREE.MeshStandardMaterial({ map: tx, emissiveMap: tx, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.45, metalness: 0.1, side: THREE.DoubleSide });
  });
  const postGeo = new THREE.BoxGeometry(0.42, 7.0, 0.42);
  const beamGeo = new THREE.BoxGeometry((HALF_ROAD + 1.2) * 2, 0.5, 0.5);
  const signGeo = new THREE.PlaneGeometry(6.6, 2.05);

  let gantryCount = 0;
  for (let i = 22; i < N; i += 21) {
    if (tunnelSet.has(i)) continue;
    const s = samples[i];
    const g = new THREE.Group();
    g.position.copy(s.pos);
    g.rotation.y = s.yaw;
    for (const lx of [-(HALF_ROAD + 1.2), HALF_ROAD + 1.2]) {
      const post = new THREE.Mesh(postGeo, gantryMat);
      post.position.set(lx, 3.6, 0);
      g.add(post);
    }
    const beam = new THREE.Mesh(beamGeo, gantryMat);
    beam.position.set(0, 6.95, 0);
    g.add(beam);
    // Two sign panels hanging over the lanes, facing oncoming traffic
    const mat = signMats[gantryCount % signMats.length];
    for (const lx of [-4.3, 3.6]) {
      const panel = new THREE.Mesh(signGeo, mat);
      panel.position.set(lx, 5.65, 0.3);
      panel.rotation.y = Math.PI;
      g.add(panel);
      const backing = new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.2, 0.12), gantryMat);
      backing.position.set(lx, 5.65, 0.38);
      g.add(backing);
    }
    root.add(g);
    gantryCount++;
  }

  // ---------- skyline: crisp window-grid towers ----------
  const baseSkyscraperTex = [0, 1, 2, 3].map((v) => createSkyscraperTextures(v));
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x11151f, roughness: 0.85, metalness: 0.2 });
  const faceMatCache = new Map();
  function faceMat(variant, repX, repY) {
    const key = `${variant}:${repX}:${repY}`;
    if (faceMatCache.has(key)) return faceMatCache.get(key);
    const base = baseSkyscraperTex[variant];
    const clone = (t, srgb) => {
      const c = t.clone();
      c.needsUpdate = true;
      c.wrapS = THREE.RepeatWrapping;
      c.wrapT = THREE.RepeatWrapping;
      c.repeat.set(repX, repY);
      if (srgb) c.colorSpace = THREE.SRGBColorSpace;
      return c;
    };
    const mat = new THREE.MeshStandardMaterial({
      map: clone(base.map, true),
      emissiveMap: clone(base.emissiveMap, true),
      roughnessMap: clone(base.roughnessMap, false),
      emissive: 0xffffff,
      emissiveIntensity: 1.1,
      roughness: 0.85,
      metalness: 0.45,
      envMapIntensity: 0.5,
    });
    faceMatCache.set(key, mat);
    return mat;
  }

  const boxUnit = new THREE.BoxGeometry(1, 1, 1);
  const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.32, 0.28) });
  const beaconGeo = new THREE.SphereGeometry(0.9, 8, 6);
  const redGlowTex = createGlowTexture('rgba(255,120,100,1)', 'rgba(255,50,40,0.5)', 'rgba(255,0,0,0)');
  const redSpriteMat = new THREE.SpriteMaterial({ map: redGlowTex, color: 0xff3b30, transparent: true, opacity: 0.52, blending: THREE.AdditiveBlending, depthWrite: false });

  function addTower(x, z, w, d, h, yaw, opts = {}) {
    const world = new THREE.Group();
    world.position.set(x, 0, z);
    world.rotation.y = yaw;
    const v = opts.variant ?? Math.floor(rng() * 4);
    const repXW = Math.max(1, Math.round(w / 17));
    const repY = Math.max(1, Math.round(h / 86));
    const repXD = Math.max(1, Math.round(d / 17));
    const sideW = faceMat(v % 4, repXW, repY);
    const sideD = faceMat((v + 1) % 4, repXD, repY);
    const mats = [sideD, sideD, roofMat, roofMat, sideW, sideW];
    const mesh = new THREE.Mesh(boxUnit, mats);
    mesh.scale.set(w, h, d);
    mesh.position.y = h / 2;
    world.add(mesh);

    // Setback crown on tall towers
    if (h > 85) {
      const cw = w * 0.58;
      const cd = d * 0.58;
      const ch = h * 0.14;
      const crown = new THREE.Mesh(boxUnit, [sideD, sideD, roofMat, roofMat, sideW, sideW]);
      crown.scale.set(cw, ch, cd);
      crown.position.y = h + ch / 2;
      world.add(crown);
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.scale.setScalar(1.1);
      beacon.position.y = h + ch + 1.2;
      world.add(beacon);
      const sp = new THREE.Sprite(redSpriteMat);
      sp.position.y = h + ch + 1.4;
      sp.scale.set(6, 6, 1);
      world.add(sp);
    } else if (h > 45 && rng() > 0.5) {
      // Rooftop neon strip
      const neonCols = [0x22d3ee, 0xff3b6b, 0xffb020, 0x9d6bff];
      const col = neonCols[Math.floor(rng() * neonCols.length)];
      const neonMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.5) });
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.55, 0.4), neonMat);
      strip.position.set(0, h - 1.2, d / 2 + 0.15);
      world.add(strip);
      const strip2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.55, 0.4), neonMat);
      strip2.position.set(0, h - 1.2, -(d / 2 + 0.15));
      world.add(strip2);
    }
    root.add(world);
    return world;
  }

  let towerCount = 0;
  let signsPlaced = 0;
  const neonSignTexts = [
    ['東京', 'TOKYO NIGHTS', '#1a0620', '#ff4fa3'],
    ['ドリフト', 'DRIFT CLUB', '#051826', '#39d5ff'],
    ['スピード', 'SPEED · 24H', '#1f1002', '#ffb020'],
    ['ネオン', 'NEON DISTRICT', '#0b0620', '#b48bff'],
  ];
  const signBoxGeo = new THREE.PlaneGeometry(4.6, 9.2);

  for (let i = 0; i < N; i += 5) {
    const s = samples[i];
    for (const side of [-1, 1]) {
      if (rng() < 0.18) continue;
      const w = 15 + rng() * 15;
      const d = 15 + rng() * 15;
      const h = 32 + Math.pow(rng(), 1.6) * 130;
      let placed = false;
      for (let attempt = 0; attempt < 3 && !placed; attempt++) {
        const lateral = (28 + rng() * 80) + attempt * 22;
        const x = s.pos.x + s.right.x * side * lateral + s.tangent.x * (rng() - 0.5) * 14;
        const z = s.pos.z + s.right.z * side * lateral + s.tangent.z * (rng() - 0.5) * 14;
        const clearance = Math.max(w, d) * 0.72 + 19;
        if (roadDistance(x, z) < clearance) continue;
        const yaw = s.yaw + (rng() - 0.5) * 0.24;
        const world = addTower(x, z, w, d, h, yaw);
        towerCount++;
        placed = true;

        // Vertical neon billboard on the road-facing corner
        if (rng() < 0.42 && side < 0 && signsPlaced < 14 && h > 40) {
          const def = neonSignTexts[signsPlaced % neonSignTexts.length];
          const tex = createBillboardTexture(def[0], def[1], def[2], def[3]);
          const mat = new THREE.MeshStandardMaterial({
            map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1.0,
            roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide,
          });
          const sign = new THREE.Mesh(signBoxGeo, mat);
          sign.position.set(w / 2 + 1.2, Math.min(h * 0.55, 34), d * 0.22);
          sign.rotation.y = -0.3;
          world.add(sign);
          signsPlaced++;
        }
      }
    }
  }

  // ---------- distant skyline ring (instanced, silhouette + window glow) ----------
  const ringCount = 64;
  const ringVariants = [0, 1, 2].map((v) => {
    const base = baseSkyscraperTex[v];
    const clone = (t, srgb) => {
      const c = t.clone();
      c.needsUpdate = true;
      c.repeat.set(2, 2);
      if (srgb) c.colorSpace = THREE.SRGBColorSpace;
      return c;
    };
    return new THREE.MeshStandardMaterial({
      map: clone(base.map, true),
      emissiveMap: clone(base.emissiveMap, true),
      emissive: 0xffffff,
      emissiveIntensity: 0.8,
      roughness: 0.9,
      metalness: 0.3,
    });
  });
  const perVariant = Math.ceil(ringCount / 3);
  for (let v = 0; v < 3; v++) {
    const inst = new THREE.InstancedMesh(boxUnit, ringVariants[v], perVariant);
    const mat4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    for (let k = 0; k < perVariant; k++) {
      const idx = v * perVariant + k;
      if (idx >= ringCount) {
        mat4.makeScale(0, 0, 0);
        inst.setMatrixAt(k, mat4);
        continue;
      }
      const ang = (idx / ringCount) * Math.PI * 2 + rng() * 0.06;
      const rad = 430 + rng() * 280;
      const h = 70 + rng() * 190;
      const w = 26 + rng() * 26;
      pos.set(cx + Math.cos(ang) * rad, h / 2, cz + Math.sin(ang) * rad);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI);
      scl.set(w, h, w * (0.7 + rng() * 0.6));
      mat4.compose(pos, q, scl);
      inst.setMatrixAt(k, mat4);
    }
    inst.instanceMatrix.needsUpdate = true;
    root.add(inst);
  }

  // ---------- Tokyo Tower-style landmark ----------
  const towerG = new THREE.Group();
  towerG.position.set(cx + 128, 0, cz + 258);
  const towerOrange = new THREE.MeshStandardMaterial({ color: 0xff5a1c, emissive: 0xff4a12, emissiveIntensity: 0.95, roughness: 0.5, metalness: 0.2 });
  const towerWhite = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, emissive: 0xfff1dd, emissiveIntensity: 0.35, roughness: 0.55 });
  const tiers = [
    [11, 22, 46, towerOrange],
    [9, 11, 34, towerWhite],
    [6.4, 9, 30, towerOrange],
    [4.2, 6.4, 26, towerWhite],
    [2.6, 4.2, 24, towerOrange],
    [0.9, 2.6, 26, towerWhite],
  ];
  let ty = 0;
  for (const [rt, rb, th, mat] of tiers) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, th, 4, 1), mat);
    seg.rotation.y = Math.PI / 4;
    seg.position.y = ty + th / 2;
    towerG.add(seg);
    ty += th;
  }
  const deckObs = new THREE.Mesh(new THREE.CylinderGeometry(12.5, 12.5, 7, 8), towerOrange);
  deckObs.position.y = 52;
  towerG.add(deckObs);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.5, 26, 6), towerWhite);
  antenna.position.y = ty + 13;
  towerG.add(antenna);
  const towerGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: redGlowTex, color: 0xff5a1c, transparent: true, opacity: 0.48, blending: THREE.AdditiveBlending, depthWrite: false }));
  towerGlow.position.y = ty + 10;
  towerGlow.scale.set(34, 34, 1);
  towerG.add(towerGlow);
  root.add(towerG);

  // ---------- rain: thin vertical streaks (line segments so drops read as falling rain, not dots) ----------
  const rainCount = 1500;
  const rainPos = new Float32Array(rainCount * 6); // two vertices per drop
  const rainLen = new Float32Array(rainCount);
  for (let i = 0; i < rainCount; i++) {
    const x = (rng() - 0.5) * 70;
    const y = rng() * 40;
    const z = (rng() - 0.5) * 70;
    const len = 0.9 + rng() * 1.3;
    rainLen[i] = len;
    const o = i * 6;
    rainPos[o] = x; rainPos[o + 1] = y; rainPos[o + 2] = z;
    rainPos[o + 3] = x + 0.06; rainPos[o + 4] = y - len; rainPos[o + 5] = z;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xb4d0ff,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  root.add(rain);

  // ---------- reflective rain puddles (environment-mapped mirrors + ripples) ----------
  let puddles = null;
  try {
    puddles = createPuddleField(root, {
      samples,
      halfWidth: HALF_ROAD,
      count: 34,
      seed: 8088,
      envIntensity: 2.4,
      opacity: 0.9,
      ambient: 0.16,
      sizeScale: 1.08,
      crown: 0.06,
    });
  } catch (err) {
    console.warn('[tokyo] puddles unavailable', err);
    puddles = null;
  }

  // ---------- runtime ----------
  const tmpV = new THREE.Vector3();
  function update(time, dt, camera, playerPos) {
    if (puddles) puddles.update(dt, camera);
    if (playerPos) {
      tmpV.copy(playerPos);
      tmpV.y = 0;
      moon.target.position.copy(tmpV);
      moon.position.copy(tmpV).add(MOON_OFFSET);
      moon.target.updateMatrixWorld();
    }
    if (camera) {
      sky.position.set(camera.position.x, 0, camera.position.z);
      rain.position.copy(camera.position);
    }
    const arr = rainGeo.attributes.position.array;
    const step = dt * 46;
    for (let i = 0; i < rainCount; i++) {
      const o = i * 6;
      let y = arr[o + 1] - step;
      let x = arr[o] - dt * 6;
      if (y < -6) {
        // Recycle the drop at the top with a fresh column + depth so streaks never form a pattern
        y += 40;
        x = (Math.random() - 0.5) * 70;
        const z = (Math.random() - 0.5) * 70;
        arr[o + 2] = z;
        arr[o + 5] = z;
      }
      if (x < -35) x += 70;
      arr[o] = x;
      arr[o + 1] = y;
      arr[o + 3] = x + 0.06;
      arr[o + 4] = y - rainLen[i];
    }
    rainGeo.attributes.position.needsUpdate = true;
  }

  function dispose() {
    if (puddles) {
      try { puddles.dispose(); } catch { /* already gone */ }
      puddles = null;
    }
    scene.remove(root);
    disposeObject(root);
    baseSkyscraperTex.forEach((set) => {
      set.map.dispose();
      set.emissiveMap.dispose();
      set.roughnessMap.dispose();
    });
    if (scene.fog) scene.fog = null;
  }

  function startPose(t = 0.006) {
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    return { pos: p, yaw: Math.atan2(tan.x, tan.z) };
  }

  return {
    id: 'tokyo',
    name: 'Tokyo Expressway',
    shortName: 'TOKYO',
    tag: 'TOKYO EXPRESSWAY · NIGHT · WET',
    isNight: true,
    curve,
    length,
    samples,
    halfWidth: HALF_ROAD,
    barrierLat: HALF_ROAD + 0.30, // inner face of the concrete jersey barrier — the solid border
    wallMargin: HALF_ROAD - 0.70, // straight-car centre limit = barrierLat − CAR_HALF_W
    startPose,
    update,
    dispose,
    puddles,
    stats: { towers: towerCount, signs: signsPlaced, lamps: lampCount, gantries: gantryCount, samples: N, puddles: puddles ? puddles.count : 0 },
  };
}
