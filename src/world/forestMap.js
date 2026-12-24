// Forest — Redwood & Autumn Pass.
// Winding two-lane mountain asphalt through dense instanced pine / maple / oak forest,
// timber-post guardrails, drifted autumn leaves, dappled afternoon sun and bend puddles.
import * as THREE from 'three';
import { createAsphaltTextures, createCurbTexture, createGuardrailTextures, createForestFloorTextures } from './textures.js';
import { sampleCurve, seededRandom, framePoint, smoothstep } from './mapUtils.js';
import * as K from './mapKit.js';
import { makePondContains, pickRoadsidePond, carveTerrain, createPond, pondBankScatter } from './water.js';
import { addGrassField, addWildflowers } from './foliage.js';
import { planShortcut } from './stunts.js';

export const FOREST_CONTROL_POINTS = [
  [214, 23, -74],
  [170, 21, -4],
  [178, 15, 74],
  [118, 10, 134],
  [40, 8, 128],
  [-22, 11, 160],
  [-96, 7, 124],
  [-134, 3, 48],
  [-92, 1, 10],
  [-48, -1, -16],
  [-12, 0, -46],
  [22, 3, -108],
  [56, 8, -168],
  [124, 13, -202],
  [192, 18, -154],
];

const HALF_ROAD = 7.6;
const ROAD_UV_V = 20;

function makeCanopyBlobs(defs) {
  const ico = new THREE.IcosahedronGeometry(1, 1);
  return K.mergeParts(defs.map(([x, y, z, sx, sy, sz]) => ({ geo: ico, pos: [x, y, z], scale: [sx, sy, sz], rot: [0, x * 0.7 + z * 0.4, 0] })));
}

export function buildForestMap(scene) {
  const root = new THREE.Group();
  root.name = 'forest-map';
  scene.add(root);

  const curve = new THREE.CatmullRomCurve3(
    FOREST_CONTROL_POINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    true,
    'catmullrom',
    0.5,
  );
  const approxLen = curve.getLength();
  const { samples, length } = sampleCurve(curve, Math.round(approxLen / 3.2));

  // ---------- atmosphere ----------
  scene.fog = new THREE.Fog(0xd6d1b4, 70, 540);

  const skyTex = K.makeSkyTexture({
    stops: [
      [0.0, '#2a66b8'],
      [0.26, '#5c95d6'],
      [0.42, '#a9c9e2'],
      [0.5, '#ecd9ae'],
      [0.56, '#d9c58f'],
      [0.66, '#8d9a6a'],
      [1.0, '#3f4a2a'],
    ],
    sun: { x: 0.68, y: 0.3, r: 330, core: 'rgba(255,246,222,0.96)', mid: 'rgba(255,224,170,0.55)' },
    clouds: { count: 26, seed: 3107, yMin: 0.08, yMax: 0.34, alpha: 0.4, tint: '255,244,226', shade: '168,160,150', scale: 0.9 },
    haze: { y: 0.42, height: 0.18, rgb: '244,228,196', alpha: 0.55 },
  });
  const sky = K.addSky(root, skyTex);

  // ---------- lights: dappled warm afternoon ----------
  root.add(new THREE.HemisphereLight(0xd6e6ff, 0x4d5a2c, 0.78));
  const sunRig = K.addSun(root, { color: 0xffd7a0, intensity: 3.15, offset: [50, 84, -40], extent: 60, far: 300 });

  // ---------- terrain ----------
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
    return { sample: samples[best], dist: Math.sqrt(bestD) };
  };
  function rawTerrainHeight(x, z) {
    const { sample, dist } = nearest(x, z);
    const w = smoothstep(9.5, 95, dist);
    const hills =
      8.5 * Math.sin(x * 0.012 + 0.8) * Math.cos(z * 0.0105 + 0.3) +
      5.2 * Math.sin((x - z) * 0.008 + 1.7) +
      2.8 * Math.sin(x * 0.026 + z * 0.021 + 0.5);
    // Ridge rises on the outside of the loop, gentle dip on the inside
    const side = Math.sin(x * 0.006 + 1.1) * Math.cos(z * 0.007 + 0.4);
    return sample.pos.y - 0.42 + w * (5.5 + hills + side * 4.5);
  }

  // ---------- forest pond site: right alongside the road, basin carved before the terrain is built ----------
  const POND = { rx: 12.5, rz: 8.5, gap: 5.0, depth: 2.8, seed: 8121 };
  const pondSpot = pickRoadsidePond({ samples, halfWidth: HALF_ROAD, rx: POND.rx, rz: POND.rz, gap: POND.gap, side: 0 });
  const POND_LEVEL = pondSpot.roadY - 0.5;
  const terrainHeight = carveTerrain(rawTerrainHeight, { ...pondSpot, targetY: POND_LEVEL, roadGap: POND.gap });
  const inPond = makePondContains({ ...pondSpot, seed: POND.seed });

  const b = K.routeBounds(samples, 290);
  const floorTex = createForestFloorTextures({ repeat: [1, 1] });
  const terrain = K.buildTerrain({
    minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ,
    segs: 100,
    heightAt: terrainHeight,
    tex: floorTex,
    color: 0xa7b18c,
    roughness: 1.0,
    envMapIntensity: 0.25,
    bumpScale: 0.5,
    uvScale: 22,
  });
  root.add(terrain);

  // ---------- road ----------
  const asphalt = createAsphaltTextures({ wet: false, laneCount: 2, repeat: [1, 1] });
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt.map,
    roughnessMap: asphalt.roughnessMap,
    bumpMap: asphalt.bumpMap,
    bumpScale: 0.32,
    color: 0x8f8a84,
    roughness: 0.92,
    metalness: 0.06,
    envMapIntensity: 0.7,
  });
  K.addRibbon(root, samples, roadMat, { lateralMin: -HALF_ROAD, lateralMax: HALF_ROAD, y: 0.0, crown: 0.065, lateralSegs: 10, uvV: ROAD_UV_V, length });

  // White dashed centre line (two-lane mountain road)
  const dashTex = K.makeDashLineTexture({ color: '#f2f1ea', coverage: 0.5, inset: 3 });
  K.addRoadOverlay(root, samples, dashTex, { lateralMin: -0.1, lateralMax: 0.1, y: 0.085, crown: -0.065, uvV: 9, length, roughness: 0.6 });

  // Forest-floor / needle shoulders
  const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x4c4a30, roughness: 1.0, metalness: 0.0 });
  for (const side of [-1, 1]) {
    K.addRibbon(root, samples, shoulderMat, { lateralMin: side * HALF_ROAD, lateralMax: side * (HALF_ROAD + 2.6), y: -0.05, crown: 0, lateralSegs: 2, uvV: 16, length });
  }

  // Low wooden kerb-edge strips
  const curbTex = createCurbTexture({ repeat: [1, 1] });
  const curbMat = new THREE.MeshStandardMaterial({ map: curbTex.map, color: 0xc9b89a, roughness: 0.85, metalness: 0.02, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    K.addRibbon(root, samples, curbMat, { lateralMin: side * HALF_ROAD, lateralMax: side * (HALF_ROAD + 0.5), y: 0.03, crown: 0, edgeLift: 0.05, lateralSegs: 2, uvV: 4, length });
  }

  // ---------- guardrails: galvanised beam on timber posts ----------
  const railTex = createGuardrailTextures({ repeat: [1, 1] });
  const railMat = new THREE.MeshStandardMaterial({
    map: railTex.map,
    roughnessMap: railTex.roughnessMap,
    bumpMap: railTex.bumpMap,
    bumpScale: 0.08,
    roughness: 0.5,
    metalness: 0.82,
    side: THREE.DoubleSide,
    envMapIntensity: 0.95,
  });
  const postGeo = new THREE.BoxGeometry(0.18, 1, 0.18);
  postGeo.translate(0, 0.5, 0);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x5a3f28, roughness: 0.95, metalness: 0.0 });
  const postItems = [];
  // Breakable shortcut — planned before the guardrail so the beam leaves a gap at the fork
  const shortcut = planShortcut({
    id: 'forest-shortcut', samples, halfWidth: HALF_ROAD, barrierLat: HALF_ROAD + 1.00, length, terrainHeight,
    water: pondSpot ? { x: pondSpot.x, z: pondSpot.z, radius: 30 } : null,
  });
  for (const side of [-1, 1]) {
    const gap = shortcut && side === shortcut.gap.side ? shortcut.gap : null;
    K.addWall(root, samples, railMat, { lateral: side * (HALF_ROAD + 1.05), y0: 0.48, y1: 0.8, uvV: 5.5, length, flare: 0.03, castShadow: true, gap });
    for (let i = 0; i < samples.length; i += 2) {
      if (gap && i >= gap.from - 1 && i <= gap.to + 1) continue;
      const s = samples[i];
      const p = framePoint(s, side * (HALF_ROAD + 1.14), 0);
      postItems.push({ x: p.x, y: p.y - 0.05, z: p.z, ry: s.yaw, sx: 1, sy: 0.72, sz: 1 });
    }
  }
  K.addInstances(root, postGeo, postMat, postItems, { castShadow: true, name: 'forest-rail-posts' });

  // ---------- start gantry ----------
  K.addGantry(root, samples, { span: HALF_ROAD + 2.7, height: 6.4, roadHalf: HALF_ROAD, postColor: 0x3a2a1c, accentColor: 0xffb347, accentEmissive: 0x3a1e00 });

  // ---------- trees: instanced redwoods/pines, maples and oaks ----------
  const TRUNK_CLEAR = HALF_ROAD + 8.4;
  const TRUNK_CLEAR2 = TRUNK_CLEAR * TRUNK_CLEAR;
  function isClearOfRoad(x, z) {
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i].pos;
      const dx = p.x - x;
      const dz = p.z - z;
      if (dx * dx + dz * dz < TRUNK_CLEAR2) return false;
    }
    return true;
  }

  const treeRng = seededRandom(55221);
  const pines = [];
  const maples = [];
  const oaks = [];

  const PINE_COLS = [0x2f4a2c, 0x24401f, 0x365638, 0x2b4630, 0x203a1e];
  const MAPLE_COLS = [0xd9622b, 0xe08a2e, 0xb23a2a, 0xe3b23c, 0xc94f2a, 0xd9772b];
  const OAK_COLS = [0xb98a2e, 0xc9a13a, 0xa8642a, 0x9d8f3a, 0xcf8a2f];

  function place(list, x, z, h, trunkH, trunkW, colPool) {
    if (!isClearOfRoad(x, z)) return false;
    // Keep trunks out of the forest pond and off its bank collar
    if (inPond(x, z, 2.2)) return false;
    const y = terrainHeight(x, z) - 0.18;
    list.push({
      x, y, z,
      h,
      rot: treeRng() * Math.PI * 2,
      color: colPool[Math.floor(treeRng() * colPool.length)],
      trunkH,
      trunkW,
    });
    return true;
  }

  for (let i = 0; i < samples.length; i += 2) {
    const s = samples[i];
    for (const side of [-1, 1]) {
      // Row 1: close wall of trees framing the road
      if (treeRng() < 0.86) {
        const lat = side * (15.8 + treeRng() * 13);
        const x = s.pos.x + s.right.x * lat + (treeRng() - 0.5) * 3.5;
        const z = s.pos.z + s.right.z * lat + (treeRng() - 0.5) * 3.5;
        const roll = treeRng();
        if (roll < 0.46) {
          const h = 1.0 + treeRng() * 0.75;
          place(pines, x, z, h, 4.4 * h, 0.95 * h, PINE_COLS);
        } else if (roll < 0.76) {
          const h = 0.9 + treeRng() * 0.55;
          place(maples, x, z, h, 2.5 * h, 1.0 * h, MAPLE_COLS);
        } else {
          const h = 0.95 + treeRng() * 0.6;
          place(oaks, x, z, h, 2.4 * h, 1.15 * h, OAK_COLS);
        }
      }
      // Row 2: hillside forest further back
      if (treeRng() < 0.68) {
        const lat = side * (36 + treeRng() * 48);
        const x = s.pos.x + s.right.x * lat + (treeRng() - 0.5) * 10;
        const z = s.pos.z + s.right.z * lat + (treeRng() - 0.5) * 10;
        const roll = treeRng();
        if (roll < 0.58) {
          const h = 1.05 + treeRng() * 0.8;
          place(pines, x, z, h, 4.4 * h, 0.95 * h, PINE_COLS);
        } else if (roll < 0.82) {
          const h = 0.95 + treeRng() * 0.6;
          place(oaks, x, z, h, 2.4 * h, 1.15 * h, OAK_COLS);
        } else {
          const h = 0.9 + treeRng() * 0.55;
          place(maples, x, z, h, 2.5 * h, 1.0 * h, MAPLE_COLS);
        }
      }
      // Occasional redwood giant towering over the canopy
      if (i % 8 === 0 && treeRng() < 0.7) {
        const lat = side * (21 + treeRng() * 24);
        const x = s.pos.x + s.right.x * lat;
        const z = s.pos.z + s.right.z * lat;
        const h = 1.55 + treeRng() * 0.65;
        place(pines, x, z, h, 5.0 * h, 1.15 * h, [0x27432a, 0x1f3a22, 0x2e4c33]);
      }
    }
  }

  // Geometry: dark trunk (unit height, origin at base)
  const trunkGeo = new THREE.CylinderGeometry(0.13, 0.4, 1, 7);
  trunkGeo.translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3d2b1e, roughness: 0.96, metalness: 0.0 });

  // Pine canopy: four stacked cones (layered, never a flat disc)
  const cone = new THREE.ConeGeometry(1, 1, 8);
  const pineGeo = K.mergeParts([
    { geo: cone, pos: [0, 7.2, 0], scale: [2.0, 2.6, 2.0] },
    { geo: cone, pos: [0.05, 8.9, -0.05], scale: [1.58, 2.4, 1.58], rot: [0, 0.4, 0] },
    { geo: cone, pos: [-0.04, 10.6, 0.04], scale: [1.12, 2.1, 1.12], rot: [0, 0.9, 0] },
    { geo: cone, pos: [0, 12.1, 0], scale: [0.64, 1.8, 0.64], rot: [0, 0.2, 0] },
  ]);
  pineGeo.translate(0, -4.2, 0);

  // Maple: broad layered crown on a forked trunk
  const ico = new THREE.IcosahedronGeometry(1, 1);
  const mapleGeo = K.mergeParts([
    { geo: ico, pos: [0, 5.0, 0], scale: [2.25, 1.85, 2.15] },
    { geo: ico, pos: [1.55, 4.35, 0.5], scale: [1.5, 1.3, 1.45], rot: [0.3, 0.8, 0.2] },
    { geo: ico, pos: [-1.5, 4.45, -0.45], scale: [1.5, 1.25, 1.4], rot: [0.6, 2.1, 0.1] },
    { geo: ico, pos: [0.3, 5.85, -0.6], scale: [1.35, 1.15, 1.3], rot: [0.1, 1.3, 0.4] },
    { geo: ico, pos: [-0.35, 4.4, 1.45], scale: [1.35, 1.05, 1.25], rot: [0.5, 0.2, 0.5] },
    { geo: ico, pos: [0.5, 4.3, -1.4], scale: [1.2, 1.0, 1.2], rot: [0.9, 0.5, 0.3] },
  ]);

  // Oak: rounder, taller golden crown
  const oakGeo = K.mergeParts([
    { geo: ico, pos: [0, 5.3, 0], scale: [2.0, 2.1, 2.0] },
    { geo: ico, pos: [1.35, 4.7, 0.4], scale: [1.45, 1.4, 1.4], rot: [0.4, 0.3, 0.2] },
    { geo: ico, pos: [-1.35, 4.6, -0.3], scale: [1.45, 1.35, 1.4], rot: [0.2, 1.7, 0.5] },
    { geo: ico, pos: [0.1, 6.35, 0.15], scale: [1.4, 1.25, 1.35], rot: [0.7, 0.9, 0.1] },
    { geo: ico, pos: [0, 4.5, 1.35], scale: [1.3, 1.15, 1.3], rot: [0.3, 0.4, 0.8] },
  ]);

  // Single trunk InstancedMesh for every tree
  const allTrees = [...pines, ...maples, ...oaks];
  K.addInstances(
    root,
    trunkGeo,
    trunkMat,
    allTrees.map((t) => ({ x: t.x, y: t.y, z: t.z, ry: t.rot, sx: t.trunkW, sy: t.trunkH, sz: t.trunkW })),
    { castShadow: true, name: 'forest-trunks' },
  );

  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0, flatShading: true });
  const toCanopy = (list) => list.map((t) => ({ x: t.x, y: t.y + t.trunkH * 0.62, z: t.z, ry: t.rot, s: t.h, color: t.color }));
  K.addInstances(root, pineGeo, leafMat, toCanopy(pines), { castShadow: true, name: 'forest-pines' });
  K.addInstances(root, mapleGeo, leafMat, toCanopy(maples), { castShadow: true, name: 'forest-maples' });
  K.addInstances(root, oakGeo, leafMat, toCanopy(oaks), { castShadow: true, name: 'forest-oaks' });

  // ---------- fallen leaves along the shoulders ----------
  const leafRng = seededRandom(70213);
  const leafGeo = new THREE.CircleGeometry(0.26, 5);
  leafGeo.rotateX(-Math.PI / 2);
  const leafDropMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide });
  const leafCols = [0xd9622b, 0xe08a2e, 0xb23a2a, 0xe3b23c, 0xc9742a, 0xf0c04a];
  const leafItems = [];
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const n = 2 + Math.floor(leafRng() * 3);
    for (let k = 0; k < n; k++) {
      const side = leafRng() > 0.5 ? 1 : -1;
      const onShoulder = leafRng() < 0.72;
      const lat = side * (onShoulder ? HALF_ROAD + 0.9 + leafRng() * 2.1 : HALF_ROAD + 3.2 + leafRng() * 16);
      const x = s.pos.x + s.right.x * lat + (leafRng() - 0.5) * 1.8;
      const z = s.pos.z + s.right.z * lat + (leafRng() - 0.5) * 1.8;
      // Leaves drift on the water's edge but never float below it
      if (inPond(x, z, 0.2)) continue;
      const y = onShoulder ? s.pos.y - 0.02 + leafRng() * 0.02 : terrainHeight(x, z) + 0.06;
      leafItems.push({
        x, y, z,
        ry: leafRng() * Math.PI * 2,
        sx: 0.7 + leafRng() * 0.9,
        sy: 1,
        sz: 0.55 + leafRng() * 0.7,
        color: leafCols[Math.floor(leafRng() * leafCols.length)],
      });
    }
  }
  K.addInstances(root, leafGeo, leafDropMat, leafItems, { castShadow: false, receiveShadow: false, name: 'forest-leaves' });

  // ---------- damp puddles in the shadowed bends (recessed basins, rippled reflections) ----------
  const puddles = K.addPuddles(root, {
    samples,
    halfWidth: HALF_ROAD - 0.3,
    count: 18,
    seed: 7301,
    envIntensity: 1.55,
    opacity: 0.88,
    ambient: 0.7,
    sizeScale: 0.92,
    crown: 0.065,
  });

  // ---------- forest pond: roadside basin with mud-and-stone banks, depth-tinted water ----------
  const pond = createPond(root, {
    x: pondSpot.x,
    z: pondSpot.z,
    rx: POND.rx,
    rz: POND.rz,
    rot: pondSpot.rot,
    terrainHeight,
    depth: POND.depth,
    bankRise: 0.24,
    style: 'mud',
    seed: POND.seed,
    stones: 24,
    shallow: [0.2, 0.34, 0.2],
    deep: [0.018, 0.085, 0.075],
    foam: [0.64, 0.72, 0.66],
    envMapIntensity: 1.0,
    waveAmp: 0.2,
    alphaShallow: 0.62,
    name: 'forest-pond',
  });

  // ---------- lush undergrowth: instanced tufts + crossed blade cards, wildflowers, pond-bank reeds ----------
  const GRASS_PALETTE = {
    root: [0.12, 0.14, 0.04],
    mid: [0.24, 0.38, 0.09],
    tip: [0.62, 0.76, 0.24],
    tints: [[0.82, 0.95, 0.68], [1.0, 0.93, 0.62], [0.72, 0.9, 0.7], [0.98, 0.88, 0.55], [0.88, 0.86, 0.7]],
  };
  const grass = addGrassField(root, {
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    count: 9000,
    seed: 4711,
    bladeHeight: 0.92,
    roadPad: 2.4,
    lateralMax: 24,
    falloff: 1.35,
    palette: GRASS_PALETTE,
    wind: 0.95,
    sss: 0.62,
    skip: (x, z) => pond.contains(x, z, 1.4),
    name: 'forest-grass',
  });
  const pondGrass = addGrassField(root, {
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    count: 1700,
    seed: 5113,
    bladeHeight: 1.08,
    cardFrac: 0.55,
    palette: GRASS_PALETTE,
    wind: 0.9,
    sss: 0.66,
    scatter: pondBankScatter(pond, terrainHeight),
    skip: (x, z) => pond.contains(x, z, 0.4),
    name: 'forest-pond-grass',
  });
  addWildflowers(root, {
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    count: 560,
    seed: 9137,
    roadPad: 2.8,
    lateralMax: 18,
    colors: [0xffffff, 0xffe066, 0xff9f43, 0xff8fb1, 0xb48bff],
    skip: (x, z) => pond.contains(x, z, 1.2),
    name: 'forest-flowers',
  });

  // ---------- runtime ----------
  function update(time, dt, camera, playerPos) {
    if (puddles) puddles.update(dt, camera);
    pond.update(time);
    grass.update(time);
    pondGrass.update(time);
    sunRig.follow(playerPos);
    K.followSky(sky, camera);
  }

  return {
    id: 'forest',
    name: 'Redwood & Autumn Pass',
    shortName: 'FOREST',
    tag: 'REDWOOD & AUTUMN PASS · AFTERNOON',
    isNight: false,
    envKind: 'forest',
    envIntensity: 0.9,
    curve,
    length,
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    barrierLat: HALF_ROAD + 1.00, // inner face of the timber guardrail — the solid border
    wallMargin: HALF_ROAD + 0.00, // straight-car centre limit = barrierLat − CAR_HALF_W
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
      trees: allTrees.length,
      leaves: leafItems.length,
      samples: samples.length,
      puddles: puddles ? puddles.count : 0,
      grass: grass.count + pondGrass.count,
      pond: { x: +pond.x.toFixed(1), z: +pond.z.toFixed(1), waterY: +pond.waterY.toFixed(2) },
    },
  };
}
