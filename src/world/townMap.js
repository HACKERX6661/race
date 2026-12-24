// Town — European Hillside Town.
// A flat cobblestone town circuit lined with pastel stucco facades, terracotta roofs,
// sidewalks, streetlamps, benches, crosswalks, cafe awnings and a central plaza with a fountain.
// Golden late-afternoon light, long building shadows and rain-slick puddles.
import * as THREE from 'three';
import { createCobbleTextures, createCurbTexture, createFacadeTexture } from './textures.js';
import { sampleCurve, seededRandom, framePoint, smoothstep } from './mapUtils.js';
import * as K from './mapKit.js';
import { makePondContains, pickRoadsidePond, carveTerrain, createPond, pondBankScatter, clampWaterGlare } from './water.js';
import { addGrassField } from './foliage.js';
import { planShortcut } from './stunts.js';

export const TOWN_CONTROL_POINTS = [
  [0, 0, -118],
  [54, 0, -112],
  [100, 0, -86],
  [126, 0, -40],
  [116, 0, 10],
  [140, 0, 54],
  [114, 0, 100],
  [66, 0, 124],
  [10, 0, 112],
  [-34, 0, 132],
  [-84, 0, 114],
  [-120, 0, 70],
  [-106, 0, 14],
  [-128, 0, -38],
  [-96, 0, -88],
  [-48, 0, -114],
];

const HALF_ROAD = 7.4;
const WALK_W = 3.3;
const PLAZA_R = 46;

const PASTEL = [
  0xf6dcb4, 0xf0c2a2, 0xf4d0a6, 0xe6bb92, 0xf3cdb6, 0xefcb86,
  0xd59c78, 0xf7e6cc, 0xdfa987, 0xeed6ab, 0xe8ac86, 0xd8ad8a,
  0xf2d7c2, 0xe4c08e,
];
const ROOF_COLS = [0xb5563a, 0xc06442, 0xa64c34, 0xcf7450, 0x9e4a36, 0xbc6040];
const AWNING_COLS = [0xb8513c, 0x3f7a6a, 0xc98a3a, 0x9a4a5a, 0x4a6a8a];

export function buildTownMap(scene) {
  const root = new THREE.Group();
  root.name = 'town-map';
  scene.add(root);

  const curve = new THREE.CatmullRomCurve3(
    TOWN_CONTROL_POINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    true,
    'catmullrom',
    0.5,
  );
  const approxLen = curve.getLength();
  const { samples, length } = sampleCurve(curve, Math.round(approxLen / 3.2));

  // ---------- atmosphere: golden afternoon ----------
  scene.fog = new THREE.Fog(0xf0d9b8, 110, 700);

  const skyTex = K.makeSkyTexture({
    stops: [
      [0.0, '#2c6cc0'],
      [0.24, '#5895d8'],
      [0.4, '#9cc2e6'],
      [0.48, '#f5e2bb'],
      [0.54, '#f1c58c'],
      [0.62, '#c9976b'],
      [1.0, '#7a6048'],
    ],
    sun: { x: 0.3, y: 0.36, r: 380, core: 'rgba(255,248,224,0.98)', mid: 'rgba(255,216,150,0.6)' },
    clouds: { count: 30, seed: 8821, yMin: 0.08, yMax: 0.36, alpha: 0.46, tint: '255,240,218', shade: '196,164,150', scale: 1.0 },
    haze: { y: 0.4, height: 0.18, rgb: '255,224,178', alpha: 0.6 },
  });
  const sky = K.addSky(root, skyTex);

  root.add(new THREE.HemisphereLight(0xdbe8ff, 0x8a6a4c, 0.72));
  const sunRig = K.addSun(root, { color: 0xffcb8a, intensity: 3.35, offset: [-62, 58, -34], extent: 62, far: 320 });

  // ---------- terrain: flat town floor, hillside backdrop ----------
  function rawTerrainHeight(x, z) {
    const r = Math.hypot(x, z);
    const w = smoothstep(190, 360, r);
    if (w <= 0) return -0.26;
    const ang = Math.atan2(z, x);
    const ridge = 30 + 16 * Math.sin(ang * 3 + 0.7) + 9 * Math.sin(ang * 7 + 1.9) + 6 * Math.sin(x * 0.02 + z * 0.017);
    return -0.26 + w * ridge;
  }

  // ---------- park basin site: a gap in the inner building rows right alongside the road ----------
  // The inner rows are cleared over the pond footprint and the floor is scooped into a basin whose
  // water sits ~0.6 m below the street, so the pond is seen from the car as you pass the park.
  const POND = { rx: 12, rz: 8.2, gap: 4.8, depth: 1.9, seed: 5507 };
  const pondSpot = pickRoadsidePond({ samples, halfWidth: HALF_ROAD, rx: POND.rx, rz: POND.rz, gap: POND.gap, side: 1 });
  const POND_LEVEL = pondSpot.roadY - 0.62;
  const terrainHeight = carveTerrain(rawTerrainHeight, { ...pondSpot, targetY: POND_LEVEL, roadGap: POND.gap });
  const inPond = makePondContains({ ...pondSpot, seed: POND.seed });

  const terrTex = createCobbleTextures({ repeat: [1, 1] });
  // Reuse the cobble albedo as a rough warm paving base for the outskirts; tinted olive/tan.
  const terrain = K.buildTerrain({
    minX: -560, maxX: 560, minZ: -560, maxZ: 560,
    segs: 96,
    heightAt: terrainHeight,
    tex: terrTex,
    color: 0x9aa478,
    roughness: 1.0,
    envMapIntensity: 0.2,
    bumpScale: 0.3,
    uvScale: 30,
  });
  root.add(terrain);

  // ---------- road: cobblestone setts ----------
  const cobble = createCobbleTextures({ repeat: [4, 1] });
  const roadMat = new THREE.MeshStandardMaterial({
    map: cobble.map,
    roughnessMap: cobble.roughnessMap,
    bumpMap: cobble.bumpMap,
    bumpScale: 0.55,
    color: 0xd8d2c8,
    roughness: 0.86,
    metalness: 0.04,
    envMapIntensity: 0.85,
  });
  K.addRibbon(root, samples, roadMat, { lateralMin: -HALF_ROAD, lateralMax: HALF_ROAD, y: 0.0, crown: 0.06, lateralSegs: 10, uvV: 4.6, length });

  // ---------- sidewalks + curbs ----------
  const walk = createCobbleTextures({ repeat: [1, 1] });
  const walkMat = new THREE.MeshStandardMaterial({
    map: walk.map,
    roughnessMap: walk.roughnessMap,
    bumpMap: walk.bumpMap,
    bumpScale: 0.4,
    color: 0xe4dccb,
    roughness: 0.9,
    metalness: 0.03,
    envMapIntensity: 0.55,
  });
  const curbTex = createCurbTexture({ repeat: [1, 1] });
  const curbMat = new THREE.MeshStandardMaterial({ map: curbTex.map, color: 0xc9c2b4, roughness: 0.8, metalness: 0.03, side: THREE.DoubleSide });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x8a8175, roughness: 0.95, side: THREE.DoubleSide });
  // Breakable shortcut — planned before the kerbs so the pavement leaves a gap at the fork
  const shortcut = planShortcut({
    id: 'town-shortcut', samples, halfWidth: HALF_ROAD, barrierLat: HALF_ROAD + 0.42, length, terrainHeight,
    water: pondSpot ? { x: pondSpot.x, z: pondSpot.z, radius: 30 } : null,
  });
  for (const side of [-1, 1]) {
    const gap = shortcut && side === shortcut.gap.side ? shortcut.gap : null;
    // Curb stone
    K.addRibbon(root, samples, curbMat, { lateralMin: side * HALF_ROAD, lateralMax: side * (HALF_ROAD + 0.42), y: 0.02, crown: 0, edgeLift: 0.17, lateralSegs: 2, uvV: 3, length, gap });
    // Sidewalk slab (slightly raised, slopes back to street level)
    K.addRibbon(root, samples, walkMat, { lateralMin: side * (HALF_ROAD + 0.42), lateralMax: side * (HALF_ROAD + 0.42 + WALK_W), y: 0.19, crown: 0, edgeLift: -0.03, lateralSegs: 3, uvV: 3.2, length, gap });
    // Outer skirt down to the ground
    K.addWall(root, samples, skirtMat, { lateral: side * (HALF_ROAD + 0.42 + WALK_W), y0: -0.4, y1: 0.16, uvV: 4, length, flare: 0, castShadow: false, gap });
  }

  // ---------- crosswalks ----------
  const crossTex = K.makeCrosswalkTexture({ bars: 10 });
  for (const t of [0.07, 0.25, 0.43, 0.6, 0.78, 0.92]) {
    const i0 = Math.round(t * samples.length) % samples.length;
    const seg = [samples[i0], samples[(i0 + 1) % samples.length]];
    K.addRoadOverlay(root, seg, crossTex, { lateralMin: -HALF_ROAD + 1.1, lateralMax: HALF_ROAD - 1.1, y: 0.09, crown: -0.06, closed: false, opacity: 0.9, roughness: 0.75 });
  }

  // ---------- start gantry ----------
  K.addGantry(root, samples, { span: HALF_ROAD + 2.5, height: 6.6, roadHalf: HALF_ROAD, postColor: 0x2f3a48, accentColor: 0xe2553b, accentEmissive: 0x3a1206 });

  // ---------- plaza + fountain ----------
  const plazaMat = new THREE.MeshStandardMaterial({
    map: createCobbleTextures({ repeat: [14, 14] }).map,
    color: 0xe9dcc6,
    roughness: 0.88,
    metalness: 0.03,
    envMapIntensity: 0.6,
  });
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(PLAZA_R, 56), plazaMat);
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.0;
  plaza.receiveShadow = true;
  root.add(plaza);
  const plazaRing = new THREE.Mesh(
    new THREE.RingGeometry(PLAZA_R - 1.6, PLAZA_R, 56),
    new THREE.MeshStandardMaterial({ color: 0xc9b593, roughness: 0.8 }),
  );
  plazaRing.rotation.x = -Math.PI / 2;
  plazaRing.position.y = 0.03;
  plazaRing.receiveShadow = true;
  root.add(plazaRing);

  const fountain = new THREE.Group();
  fountain.position.set(0, 0, 0);
  root.add(fountain);
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcfc4ae, roughness: 0.82, metalness: 0.02, envMapIntensity: 0.5 });
  const stoneDark = new THREE.MeshStandardMaterial({ color: 0xb0a48e, roughness: 0.88 });
  const waterMat = new THREE.MeshPhysicalMaterial({ color: 0x2f7f9e, roughness: 0.12, metalness: 0.05, clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.0 });
  clampWaterGlare(waterMat, { cacheKey: 'town-basin-glare-v1' });
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(5.4, 5.7, 1.05, 28), stoneMat);
  basin.position.y = 0.52;
  basin.castShadow = true;
  basin.receiveShadow = true;
  fountain.add(basin);
  const basinLip = new THREE.Mesh(new THREE.TorusGeometry(5.42, 0.22, 8, 28), stoneMat);
  basinLip.rotation.x = Math.PI / 2;
  basinLip.position.y = 1.05;
  basinLip.castShadow = true;
  fountain.add(basinLip);
  const water = new THREE.Mesh(new THREE.CircleGeometry(5.15, 28), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.92;
  fountain.add(water);
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.15, 2.5, 12), stoneDark);
  pedestal.position.y = 2.1;
  pedestal.castShadow = true;
  fountain.add(pedestal);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 0.7, 0.5, 20), stoneMat);
  bowl.position.y = 3.4;
  bowl.castShadow = true;
  fountain.add(bowl);
  const upperWater = new THREE.Mesh(new THREE.CircleGeometry(2.2, 20), waterMat);
  upperWater.rotation.x = -Math.PI / 2;
  upperWater.position.y = 3.67;
  fountain.add(upperWater);
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.5, 10), stoneDark);
  finial.position.y = 4.4;
  finial.castShadow = true;
  fountain.add(finial);

  // ---------- buildings ----------
  const bRng = seededRandom(90210);
  const variants = [createFacadeTexture(0), createFacadeTexture(1), createFacadeTexture(2), createFacadeTexture(3)];
  const buildingLists = variants.map(() => []);
  const roofItems = [];
  const awningItems = [];

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  boxGeo.translate(0, 0.5, 0);
  const roofGeo = new THREE.ConeGeometry(0.72, 1, 4, 1);
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.translate(0, 0.5, 0);

  const addBuilding = (x, z, ry, w, h, d, faceLat) => {
    const vi = Math.floor(bRng() * variants.length);
    const col = PASTEL[Math.floor(bRng() * PASTEL.length)];
    buildingLists[vi].push({ x, y: -0.3, z, ry, sx: w, sy: h + 0.3, sz: d, color: col });
    roofItems.push({
      x, y: h - 0.02, z, ry,
      sx: w + 0.9, sy: 1.9 + bRng() * 2.2, sz: d + 0.9,
      color: ROOF_COLS[Math.floor(bRng() * ROOF_COLS.length)],
    });
    // Cafe awning over the shop front on the road-facing side
    if (bRng() < 0.62 && faceLat !== null) {
      // local +Z after rotation ry maps to world (sin ry, 0, cos ry)
      const sign = faceLat >= 0 ? 1 : -1;
      const off = d / 2 + 0.85;
      const ax = x + Math.sin(ry) * off * sign;
      const az = z + Math.cos(ry) * off * sign;
      awningItems.push({
        x: ax, y: 3.55, z: az, ry,
        sx: Math.max(3.2, w - 2.4), sy: 0.2, sz: 1.75,
        color: AWNING_COLS[Math.floor(bRng() * AWNING_COLS.length)],
      });
    }
  };

  // Rows of buildings on both sides of the loop. Positive lateral = towards the plaza.
  const SAMPLE_STEP = 6; // every 6th sample (~19 m of arc); samples are ~3.2 m apart
  const rows = [
    { lat: 10.6, jitter: 1.2, outer: false, wMin: 10.5, wMax: 14.5, hMin: 9.5, hMax: 16.5, chance: 0.94 },
    { lat: 25.5, jitter: 2.2, outer: false, wMin: 12, wMax: 17, hMin: 10.5, hMax: 18, chance: 0.9 },
    { lat: 41.5, jitter: 2.6, outer: false, wMin: 12, wMax: 17, hMin: 9, hMax: 15.5, chance: 0.82 },
    { lat: -10.6, jitter: 1.2, outer: true, wMin: 10.5, wMax: 15, hMin: 9.5, hMax: 16, chance: 0.94 },
    { lat: -26, jitter: 2.4, outer: true, wMin: 12, wMax: 17, hMin: 10, hMax: 17.5, chance: 0.88 },
    { lat: -42.5, jitter: 3.0, outer: true, wMin: 12, wMax: 18, hMin: 9, hMax: 15, chance: 0.78 },
  ];

  for (const row of rows) {
    for (let i = 0; i < samples.length; i += 2) {
      // Stagger rows so their gaps do not line up
      if ((i + Math.round(row.lat * 0.7) + 600) % SAMPLE_STEP !== 0) continue;
      const s = samples[i];
      if (bRng() > row.chance) continue;
      const lat = row.lat + (bRng() - 0.5) * 2 * row.jitter;
      const p = framePoint(s, lat, 0);
      // Leave a park opening along the road for the basin (footprint + wide margin for house depth)
      if (inPond(p.x, p.z, 12)) continue;
      const r = Math.hypot(p.x, p.z);
      if (!row.outer) {
        // Keep the plaza open and buildings inside the loop
        const minR = PLAZA_R + 9 + (Math.abs(row.lat) > 15 ? 3 : 0);
        if (r < minR) continue;
      }
      const w = row.wMin + bRng() * (row.wMax - row.wMin);
      const d = 10 + bRng() * 4.5;
      const h = row.hMin + bRng() * (row.hMax - row.hMin) * (r < 75 ? 0.8 : 1);
      // Slight yaw variation, mostly aligned with the street
      const ry = s.yaw + (bRng() - 0.5) * 0.12;
      addBuilding(p.x, p.z, ry, w, h, d, row.lat);
    }
  }

  const facadeMatCache = variants.map((tex) => new THREE.MeshStandardMaterial({
    map: tex,
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0.35,
  }));
  for (let v = 0; v < variants.length; v++) {
    K.addInstances(root, boxGeo, facadeMatCache[v], buildingLists[v], { castShadow: true, receiveShadow: true, name: `town-buildings-${v}` });
  }
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.0, flatShading: true, envMapIntensity: 0.3 });
  K.addInstances(root, roofGeo, roofMat, roofItems, { castShadow: true, receiveShadow: false, name: 'town-roofs' });
  const awningMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.0 });
  K.addInstances(root, boxGeo, awningMat, awningItems, { castShadow: false, name: 'town-awnings' });

  // ---------- streetlamps ----------
  const lampRng = seededRandom(3344);
  const poleParts = K.mergeParts([
    { geo: new THREE.CylinderGeometry(0.09, 0.14, 5.4, 8), pos: [0, 2.7, 0] },
    { geo: new THREE.CylinderGeometry(0.3, 0.36, 0.5, 8), pos: [0, 0.25, 0] },
    { geo: new THREE.BoxGeometry(0.08, 0.08, 1.25), pos: [0, 5.3, 0.55] },
  ]);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x26302c, roughness: 0.55, metalness: 0.7 });
  const lanternGeo = new THREE.SphereGeometry(0.3, 10, 8);
  lanternGeo.scale(1, 1.25, 1);
  lanternGeo.translate(0, 5.05, 1.1);
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0xfff0cf, emissive: 0xffc46b, emissiveIntensity: 0.75, roughness: 0.4 });
  const poleItems = [];
  const lanternItems = [];
  for (let i = 0; i < samples.length; i += 3) {
    const s = samples[i];
    for (const side of [-1, 1]) {
      if (lampRng() < 0.45) continue;
      const lat = side * (HALF_ROAD + 0.9);
      const p = framePoint(s, lat, 0);
      // Lamp arm should lean over the road: rotate by yaw + PI when on the right side
      const ry = side > 0 ? s.yaw + Math.PI : s.yaw;
      poleItems.push({ x: p.x, y: 0.16, z: p.z, ry });
      lanternItems.push({ x: p.x, y: 0.16, z: p.z, ry });
    }
  }
  K.addInstances(root, poleParts, poleMat, poleItems, { castShadow: true, name: 'town-lamp-poles' });
  K.addInstances(root, lanternGeo, lanternMat, lanternItems, { castShadow: false, name: 'town-lamp-lanterns' });

  // ---------- benches on the sidewalks ----------
  const benchGeo = K.mergeParts([
    { geo: new THREE.BoxGeometry(1.9, 0.1, 0.52), pos: [0, 0.5, 0] },
    { geo: new THREE.BoxGeometry(1.9, 0.5, 0.09), pos: [0, 0.82, -0.24] },
    { geo: new THREE.BoxGeometry(0.12, 0.5, 0.46), pos: [-0.8, 0.25, 0] },
    { geo: new THREE.BoxGeometry(0.12, 0.5, 0.46), pos: [0.8, 0.25, 0] },
  ]);
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.85 });
  const benchItems = [];
  for (let i = 2; i < samples.length; i += 5) {
    const s = samples[i];
    const side = (i / 5) % 2 === 0 ? 1 : -1;
    const p = framePoint(s, side * (HALF_ROAD + 2.5), 0);
    benchItems.push({ x: p.x, y: 0.18, z: p.z, ry: side > 0 ? s.yaw + Math.PI : s.yaw });
  }
  K.addInstances(root, benchGeo, benchMat, benchItems, { castShadow: true, name: 'town-benches' });

  // ---------- plaza trees ----------
  const treeRng = seededRandom(7771);
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 3.2, 7);
  trunkGeo.translate(0, 1.6, 0);
  const crownGeo = new THREE.IcosahedronGeometry(2.1, 1);
  crownGeo.scale(1, 1.05, 1);
  crownGeo.translate(0, 4.6, 0);
  const pTrunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.95 });
  const pCrownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, flatShading: true });
  const pTrunks = [];
  const pCrowns = [];
  const crownCols = [0x5d7a3a, 0x6f8a3c, 0x4f6e34, 0x7d8f3e];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + 0.2;
    const rad = 30 + (k % 2) * 5;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    const sc = 0.85 + treeRng() * 0.3;
    pTrunks.push({ x, y: 0.0, z, ry: treeRng() * 6.28, s: sc });
    pCrowns.push({ x, y: 0.0, z, ry: treeRng() * 6.28, s: sc, color: crownCols[k % crownCols.length] });
  }
  K.addInstances(root, trunkGeo, pTrunkMat, pTrunks, { castShadow: true, name: 'town-plaza-trunks' });
  K.addInstances(root, crownGeo, pCrownMat, pCrowns, { castShadow: true, name: 'town-plaza-crowns' });

  // ---------- rain-slick puddles reflecting the warm sky (recessed basins, rippled water) ----------
  const puddles = K.addPuddles(root, {
    samples,
    halfWidth: HALF_ROAD - 0.4,
    count: 24,
    seed: 5109,
    envIntensity: 1.8,
    opacity: 0.86,
    ambient: 0,
    sizeScale: 1.0,
    crown: 0.06,
  });

  // ---------- roadside park basin: stone-rimmed reflecting pool beside the street (recessed, foam + reflections) ----------
  const pond = createPond(root, {
    x: pondSpot.x,
    z: pondSpot.z,
    rx: POND.rx,
    rz: POND.rz,
    rot: pondSpot.rot,
    terrainHeight,
    depth: POND.depth,
    bankRise: 0.22,
    style: 'stone',
    seed: POND.seed,
    stones: 30,
    shallow: [0.2, 0.42, 0.44],
    deep: [0.02, 0.12, 0.2],
    foam: [0.68, 0.76, 0.78],
    envMapIntensity: 1.0,
    waveAmp: 0.16,
    waveScale: 0.55,
    alphaShallow: 0.55,
    alphaDeep: 0.93,
    roughness: 0.05,
    name: 'town-basin',
  });

  // ---------- park grass: tufts + crossed blade cards on the basin banks and around the plaza rim ----------
  const GRASS_PALETTE = {
    root: [0.14, 0.16, 0.05],
    mid: [0.28, 0.42, 0.1],
    tip: [0.66, 0.78, 0.28],
    tints: [[0.86, 0.98, 0.7], [1.0, 0.95, 0.68], [0.78, 0.94, 0.76], [1.02, 0.98, 0.62]],
  };
  const bankScatter = pondBankScatter(pond, terrainHeight, { from: 1.07, to: 1.95, power: 1.2 });
  const rimScatter = (emit, rng, count) => {
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = PLAZA_R + 0.25 + Math.pow(rng(), 1.6) * 1.9;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      emit(x, terrainHeight(x, z), z, 0.7 + rng() * 0.55);
    }
  };
  const grass = addGrassField(root, {
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight: () => 0,
    count: 2600,
    seed: 4783,
    bladeHeight: 0.72,
    cardFrac: 0.44,
    palette: GRASS_PALETTE,
    wind: 0.8,
    sss: 0.6,
    scatter: (emit, rng, count) => {
      bankScatter(emit, rng, Math.floor(count * 0.62));
      rimScatter(emit, rng, count - Math.floor(count * 0.62));
    },
    skip: (x, z) => pond.contains(x, z, 0.25),
    name: 'town-grass',
  });

  // ---------- runtime ----------
  function update(time, dt, camera, playerPos) {
    if (puddles) puddles.update(dt, camera);
    pond.update(time);
    grass.update(time);
    sunRig.follow(playerPos);
    K.followSky(sky, camera);
  }

  return {
    id: 'town',
    name: 'European Hillside Town',
    shortName: 'TOWN',
    tag: 'EUROPEAN HILLSIDE TOWN · GOLDEN HOUR',
    isNight: false,
    envKind: 'town',
    envIntensity: 0.95,
    curve,
    length,
    samples,
    halfWidth: HALF_ROAD,
    terrainHeight,
    barrierLat: HALF_ROAD + 0.42, // outer lip of the stone curb / edge of the raised sidewalk
    wallMargin: HALF_ROAD - 0.58, // straight-car centre limit = barrierLat − CAR_HALF_W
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
      K.teardown(scene, root, puddles);
    },
    puddles,
    water: pond,
    stats: {
      buildings: roofItems.length,
      lamps: poleItems.length,
      samples: samples.length,
      puddles: puddles ? puddles.count : 0,
      grass: grass.count,
      pond: { x: pond.x, z: pond.z, waterY: +pond.waterY.toFixed(2) },
    },
  };
}
