// Generated biome map builder: turns a descriptor from mapCatalog.js into the same full map
// contract the five handcrafted maps return (curve, samples, terrainHeight, shortcuts, update…).
// Every route gets real geometry: sky/fog/sun palette, sculpted terrain, road + aprons + markings,
// guardrails or walls with a planned shortcut gap, start gantry, a biome landmark, instanced
// scenery (palms / pines / maples / cacti / towers / houses / containers), puddles and grass.
import * as THREE from 'three';
import { createAsphaltTextures, createCobbleTextures, createForestFloorTextures, createSandTextures } from './textures.js';
import { sampleCurve, seededRandom, framePoint, smoothstep } from './mapUtils.js';
import * as K from './mapKit.js';
import { createPalmTrunkGeometry, createPalmCrownGeometry } from './palms.js';
import { clampWaterGlare } from './water.js';
import { planShortcut } from './stunts.js';
import { addGrassField } from './foliage.js';
import { addChevronBoards, addRockSpires, addFlowerStrips } from './roadProps.js';
import { getMapDesc, BIOME_BY_ID, SKIES, ROUTE_MOODS, shiftHex } from './mapCatalog.js';

const ROAD_UV_V = 20;
const OCEAN_GLARE = { refl: [0.14, 0.22, 0.30], spec: [0.95, 0.95, 0.9], cacheKey: 'ocean-glare-v1' };

// Road/track splines per route: the Catmull-Rom curve and its arc-length sampled frames are pure
// data (no GPU resources), so they are computed once and cached for the session. Boot preload
// primes all 96 generated routes (primeRouteSpline), and every later map build — menu, race,
// shader warm-up — reuses the cached road instead of re-sampling the spline.
const _routeSplines = new Map();
export function primeRouteSpline(idOrDesc) {
  const desc = typeof idOrDesc === 'string' ? getMapDesc(idOrDesc) : idOrDesc;
  if (!desc || !desc.curve) return null;
  const hit = _routeSplines.get(desc.id);
  if (hit) return hit;
  const curve = new THREE.CatmullRomCurve3(desc.curve.map((p) => new THREE.Vector3(p[0], p[1], p[2])), true, 'catmullrom', 0.5);
  const approxLen = curve.getLength();
  const { samples, length } = sampleCurve(curve, Math.max(150, Math.round(approxLen / 3.4)));
  const out = { curve, samples, length };
  _routeSplines.set(desc.id, out);
  return out;
}
// Cached environment textures shared by every route that uses the same surface look
const _terrainTexCache = new Map();
function terrainTexturesFor(look) {
  const kind = look.terrain[1] === 'forest' ? 'forest' : look.terrain[1] === 'sand' ? 'sand' : 'cobble';
  const tone = kind === 'sand' ? (look.terrain[3] || 'golden') : '';
  const key = kind + ':' + tone;
  let hit = _terrainTexCache.get(key);
  if (!hit) {
    hit = kind === 'forest' ? createForestFloorTextures({ repeat: [1, 1] })
      : kind === 'sand' ? createSandTextures({ repeat: [1, 1], tone })
      : createCobbleTextures({ repeat: [1, 1] });
    // Shared between routes: map disposal must not free these textures
    for (const k of ['map', 'roughnessMap', 'bumpMap']) if (hit && hit[k]) hit[k].userData.keep = true;
    if (hit && hit.map) hit.map.userData.keep = true;
    _terrainTexCache.set(key, hit);
  }
  return hit;
}

// Per-biome look tables (terrain, road tone, walls, scenery mix, grass palette, landmark side).
const LOOK = {
  // Savanna: dry golden sand/red-earth, SPARSE flat-topped acacias + a few baobabs, thick dust.
  savanna: {
    terrain: [0xffffff, 'sand', 1.0, 'golden'], road: 0x8f8a80, shoulder: 0xcaa66a, rail: { kind: 'rail', color: 0xe9e0cc, metal: 0.3, rough: 0.45 }, wall: null,
    gantry: [0x3a2c1c, 0xffa43a, 0x3a1e00], trees: [['acacia', 0.56], ['baobab', 0.18], ['bush', 0.26]], density: 0.2, rocks: 0.3, bldg: null, grass: 'savanna',
    dustiness: 1.75, dust: [0xe8cf9c, 0xb08a56],
  },
  // Dunes: red-orange erg sand, low dunes, cacti and bone-dry scrub only — no forest trees.
  dunes: {
    terrain: [0xffffff, 'sand', 1.0, 'red'], road: 0x8b8580, shoulder: 0xd9a468, rail: { kind: 'rail', color: 0xf0e2c8, metal: 0.3, rough: 0.48 }, wall: null,
    gantry: [0x4a3520, 0xffc24a, 0x3a2400], trees: [['cactus', 0.5], ['bush', 0.34], ['acacia', 0.16]], density: 0.15, rocks: 0.28, bldg: null, grass: 'dunes',
    dustiness: 2.05, dust: [0xedc48c, 0xb56a3c],
  },
  coast: {
    terrain: [0xb1a184, 'cobble', 1.0], road: 0x9298a0, shoulder: 0xc9c2b2, rail: { kind: 'rail', color: 0xf1f1ec, metal: 0.35, rough: 0.42 }, wall: null,
    gantry: [0x1c4a72, 0x38c2e8, 0x0a2c3a], trees: [['palm', 0.7], ['bush', 0.3]], density: 0.72, rocks: 0.5, bldg: null, grass: 'dry', outerOnly: true,
  },
  canal: {
    terrain: [0x9a8f80, 'cobble', 0.95], road: 0x8a8d92, shoulder: 0xcfc4b0, rail: { kind: 'wall', color: 0xd8cdb8, metal: 0.0, rough: 0.9 },
    gantry: [0x5a3a2a, 0xe2a45a, 0x3a1e00], trees: [['cypress', 0.45], ['bush', 0.55]], density: 0.2, rocks: 0, bldg: 'town', grass: null,
  },
  alpine: {
    terrain: [0x8d96a0, 'forest', 1.0], road: 0x84888f, shoulder: 0x9a9c9a, rail: { kind: 'rail', color: 0xd8dde2, metal: 0.5, rough: 0.4 }, wall: null,
    gantry: [0x2a3440, 0x6fd0ff, 0x0a2233], trees: [['pine', 0.84], ['bush', 0.16]], density: 0.95, rocks: 0.85, bldg: null, grass: 'alpine',
  },
  forest: {
    terrain: [0x6f5a3a, 'forest', 1.0], road: 0x85888c, shoulder: 0x8f7a56, rail: { kind: 'rail', color: 0xcbb88f, metal: 0.2, rough: 0.6 }, wall: null,
    gantry: [0x3a2a1c, 0xffb347, 0x3a1e00], trees: [['pine', 0.46], ['broadleaf', 0.28], ['maple', 0.26]], density: 1.15, rocks: 0.3, bldg: null, grass: 'forest',
  },
  tokyo: {
    terrain: [0x3a3f4a, 'cobble', 0.8], road: 0x5d626c, shoulder: 0x6a6e78, rail: { kind: 'wall', color: 0x3a3f4a, metal: 0.5, rough: 0.6 }, rails: 'neon',
    gantry: [0x19e3ff & 0xffffff, 0xff2d95, 0x55103a], trees: [['bush', 1]], density: 0.05, rocks: 0, bldg: 'city', grass: null, wet: true,
  },
  town: {
    terrain: [0xa8957c, 'cobble', 0.95], road: 0x8d9096, shoulder: 0xcfc2ac, rail: { kind: 'wall', color: 0xd9c7a8, metal: 0.0, rough: 0.9 },
    gantry: [0x2f3a48, 0xe2553b, 0x3a1206], trees: [['cypress', 0.4], ['broadleaf', 0.6]], density: 0.32, rocks: 0.1, bldg: 'town', grass: 'dry',
  },
  canyon: {
    terrain: [0xb5603a, 'cobble', 1.0], road: 0x8a8782, shoulder: 0xc07a4c, rail: { kind: 'rail', color: 0xe6d8c2, metal: 0.3, rough: 0.5 }, wall: null,
    gantry: [0x4a2a1c, 0xffb04a, 0x3a1a00], trees: [['cactus', 0.62], ['bush', 0.38]], density: 0.3, rocks: 1.0, bldg: null, grass: 'dry',
  },
  tundra: {
    terrain: [0x6e7570, 'forest', 1.0], road: 0x7f848b, shoulder: 0x8b918c, rail: { kind: 'rail', color: 0xdfe6ec, metal: 0.5, rough: 0.42 }, wall: null,
    gantry: [0x2c3a46, 0x9fe6ff, 0x0c2a3a], trees: [['pine', 0.82], ['bush', 0.18]], density: 0.48, rocks: 0.7, bldg: null, grass: 'tundra',
  },
  harbor: {
    terrain: [0x7a7f86, 'cobble', 0.9], road: 0x74787f, shoulder: 0x8a8e94, rail: { kind: 'wall', color: 0x6d7278, metal: 0.35, rough: 0.7 },
    gantry: [0x2a3038, 0xffa630, 0x3a2000], trees: [['bush', 1]], density: 0.05, rocks: 0, bldg: 'docks', grass: null,
  },
  tropic: {
    terrain: [0xc9b98a, 'cobble', 1.0], road: 0x93989e, shoulder: 0xe2d2a6, rail: { kind: 'rail', color: 0xf4f0e4, metal: 0.35, rough: 0.42 }, wall: null,
    gantry: [0x1a5a6a, 0x34d6c8, 0x0a3038], trees: [['palm', 0.78], ['broadleaf', 0.22]], density: 0.95, rocks: 0.4, bldg: null, grass: 'dry', outerOnly: true,
  },
};

// Theme a biome look table with a route mood: terrain / road / shoulder / rails / gantry get a hue and
// lightness shift, scenery density and rock count scale up or down. Returns a new look object.
function themeLook(base, mood) {
  if (!mood) return base;
  const gh = mood.groundHue || 0;
  const g = mood.ground ?? 1;
  const out = { ...base };
  const t0 = base.terrain[0] === 0xffffff ? 0xf2efe6 : base.terrain[0];
  out.terrain = [shiftHex(t0, gh, mood.sat, Math.min(1.25, 0.82 + g * 0.2)), ...base.terrain.slice(1)];
  out.road = shiftHex(base.road, gh * 0.4, mood.sat, Math.min(1.05, 0.86 + g * 0.14));
  out.shoulder = shiftHex(base.shoulder, gh, mood.sat, g);
  if (base.rail) out.rail = { ...base.rail, color: shiftHex(base.rail.color, gh * 0.6, mood.sat, Math.min(1.1, 0.88 + g * 0.12)) };
  if (base.gantry) out.gantry = base.gantry.map((c, i) => shiftHex(c, gh * 0.5, mood.sat, i === 1 ? 1 : Math.min(1.15, 0.85 + g * 0.15)));
  if (base.dust) out.dust = base.dust.map((c) => shiftHex(c, gh * 0.7, mood.sat, Math.min(1.1, 0.8 + g * 0.25)));
  // Scenery may thin out for dry/hazy moods, but never below the biome's minimum (sparse biomes like
  // dunes would otherwise fall under the "map needs scenery" contract) — moods only add or trim ~10 %.
  out.density = base.density * Math.max(0.9, mood.density);
  out.rocks = base.rocks * Math.max(0.92, mood.rocks);
  return out;
}

const TREE_COLORS = {
  pine: [0x2f5a3a, 0x3a6b45, 0x274c33, 0x447a4e],
  broadleaf: [0x4d7a3a, 0x5b8a42, 0x3f6a34, 0x6b8f3a],
  maple: [0xd9772b, 0xc9532a, 0xe6a23a, 0xb8452a],
  acacia: [0x9c8a45, 0xa8924a, 0x8a7a3c, 0xb09a52],
  baobab: [0x8f8a4a, 0x9c9652, 0x7f7a40, 0xa39a55],
  cactus: [0x4f7f4a, 0x5c8f55, 0x44703f, 0x67995a],
  bush: [0x6b7c3f, 0x7a8a48, 0x55683a, 0x8a8f52],
  cypress: [0x274a30, 0x2f5a3a, 0x224228],
  palm: [0xffffff, 0xf3f6e4, 0xe6efd9, 0xf6f2dc, 0xe9f0df, 0xdde8d0],
};
const ROCK_COLS = [0x8a8175, 0x77706a, 0x9a8d7c, 0x6f6a66];
const GRASS_PALETTES = {
  savanna: { root: [0.24, 0.2, 0.07], mid: [0.46, 0.42, 0.14], tip: [0.86, 0.76, 0.36], tints: [[1.0, 0.95, 0.7], [1.06, 1.0, 0.66], [0.88, 0.98, 0.74], [1.04, 0.92, 0.62]] },
  dunes: { root: [0.3, 0.24, 0.12], mid: [0.5, 0.42, 0.22], tip: [0.88, 0.78, 0.5], tints: [[1.0, 0.94, 0.78], [1.05, 0.98, 0.8], [0.92, 0.9, 0.76], [1.02, 0.9, 0.7]] },
  dry: { root: [0.2, 0.18, 0.06], mid: [0.38, 0.4, 0.12], tip: [0.78, 0.74, 0.32], tints: [[1.0, 0.95, 0.68], [1.06, 1.0, 0.66], [0.86, 0.98, 0.72], [1.04, 0.92, 0.62]] },
  alpine: { root: [0.14, 0.18, 0.1], mid: [0.28, 0.38, 0.2], tip: [0.56, 0.68, 0.38], tints: [[0.96, 1.0, 0.86], [0.9, 0.98, 0.9], [1.02, 1.0, 0.84], [0.88, 0.96, 0.86]] },
  forest: { root: [0.12, 0.14, 0.06], mid: [0.3, 0.36, 0.14], tip: [0.62, 0.62, 0.3], tints: [[1.0, 0.94, 0.72], [1.02, 1.0, 0.72], [0.92, 0.9, 0.66], [1.05, 0.86, 0.6]] },
  tundra: { root: [0.16, 0.18, 0.12], mid: [0.3, 0.34, 0.2], tip: [0.54, 0.58, 0.4], tints: [[0.94, 0.98, 0.9], [0.88, 0.94, 0.9], [1.0, 1.0, 0.88], [0.9, 0.96, 0.84]] },
};

const CELL_COLORS = {
  city: [0x2a3550, 0x22304a, 0x3a2a5a, 0x1c2a40, 0x2f4258, 0x4a2a4a],
  tower: [0xb5532f, 0xe2c48a, 0xd98a6a, 0xf0d9b0, 0xc98f7a, 0xd9b48a, 0xb98070, 0xe6c17a],
  roof: [0xb5532f, 0xa8482a, 0xc2643a, 0x8f3f28],
  dock: [0xb5532f, 0x2f6fb5, 0xd98a2b, 0x2f8a5a, 0x8a3a3a, 0x9aa3ad, 0x3a6a8a],
  neon: [0xff2d95, 0x22d3ee, 0xffd23f, 0x8b5cf6, 0x34d399, 0xff6b3d],
};

function octa(rng) {
  return rng() + rng() - 1; // triangular-ish noise in [-1, 1]
}

/** Two-tone kerb strip texture (one block per half tile) with a little grime so it is not flat vector art. */
function makeKerbTexture(colA, colB) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = colA; ctx.fillRect(0, 0, 32, 64);
  ctx.fillStyle = colB; ctx.fillRect(32, 0, 32, 64);
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.30)'); g.addColorStop(0.32, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.36)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(0, 0, 2, 64); ctx.fillRect(32, 0, 2, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export function buildGeneratedMap(scene, descOrId) {
  const desc = typeof descOrId === 'string' ? getMapDesc(descOrId) : descOrId;
  if (!desc || !desc.layout) throw new Error(`buildGeneratedMap: unknown route ${descOrId}`);
  const biome = BIOME_BY_ID[desc.biome];
  // Route identity: each route carries its own mood + pre-tinted sky; fall back to the biome's authored look
  const mood = desc.moodDef || ROUTE_MOODS.find((m) => m.name === desc.mood) || null;
  const skyDef = desc.skyDef || SKIES[biome.sky];
  const look = themeLook(LOOK[biome.id] || LOOK.savanna, mood);
  const rng = seededRandom(desc.seed ^ 0x51ed270b);
  const root = new THREE.Group();
  root.name = `map-${desc.id}`;
  scene.add(root);

  // ---------- spline + frames (cached per route — primed at boot) ----------
  const spline = primeRouteSpline(desc);
  const curve = spline.curve;
  const samples = spline.samples;
  const length = spline.length;
  const HALF = desc.halfWidth;
  const BARRIER = HALF + 0.95;
  const nS = samples.length;

  // ---------- atmosphere ----------
  const fogCol = mood ? shiftHex(biome.fog[0], mood.hue * 0.8, mood.sat, mood.lum) : biome.fog[0];
  const fogNear = mood ? biome.fog[1] * (0.9 + 0.2 * mood.cloud / 1.5) : biome.fog[1];
  const fogFar = mood ? biome.fog[2] * (0.9 + 0.15 * mood.cloud / 1.5) : biome.fog[2];
  scene.fog = new THREE.Fog(fogCol, fogNear, fogFar);
  const skyTex = K.makeSkyTexture(skyDef);
  const sky = K.addSky(root, skyTex);
  const hemiSky = mood ? shiftHex(biome.hemi[0], mood.hue * 0.5, mood.sat, Math.min(1.1, mood.lum + 0.08)) : biome.hemi[0];
  const hemiGround = mood ? shiftHex(biome.hemi[1], mood.groundHue, mood.sat, mood.ground) : biome.hemi[1];
  root.add(new THREE.HemisphereLight(hemiSky, hemiGround, biome.hemi[2]));
  const sunCol = mood ? shiftHex(biome.sun[0], mood.hue * 0.6, mood.sat, Math.min(1.1, mood.lum + 0.15)) : biome.sun[0];
  const sunRig = K.addSun(root, { color: sunCol, intensity: biome.sun[1], offset: [biome.sun[2], biome.sun[3], biome.sun[4]], extent: 64, far: 340 });

  // ---------- terrain profile ----------
  const sea = !!biome.sea;
  const seaStyle = biome.seaStyle || 'atoll';
  let minRoadY = Infinity;
  for (const s of samples) minRoadY = Math.min(minRoadY, s.pos.y);
  const SEA_Y = sea ? minRoadY - (seaStyle === 'atoll' ? 5.2 : 2.3) : -999;
  const profile = sea ? seaStyle : biome.flat ? 'flat' : biome.id === 'alpine' || biome.id === 'tundra' ? 'ridge' : biome.id === 'canyon' ? 'canyon' : biome.id === 'dunes' ? 'dunes' : 'hills';
  const hillAmp = { ridge: 15, canyon: 10, dunes: 4.5, flat: 0.4, hills: 6, atoll: 7, canal: 0.3, harbor: 0.25 }[profile] ?? 5;
  const p1 = rng() * 6.28, p2 = rng() * 6.28, p3 = rng() * 6.28;
  const hillNoise = (x, z) => hillAmp * (0.55 * Math.sin(x * 0.013 + p1) + 0.45 * Math.cos(z * 0.011 + p2) + 0.3 * Math.sin((x + z) * 0.021 + p3));
  const innerDropStart = seaStyle === 'canal' ? 4.2 : 14;
  const innerDropEnd = seaStyle === 'canal' ? 10 : seaStyle === 'harbor' ? 20 : 26;

  function nearest(x, z) {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < nS; i++) {
      const p = samples[i].pos;
      const dx = p.x - x, dz = p.z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    return { s: samples[best], dist: Math.sqrt(bestD) };
  }

  function terrainHeight(x, z) {
    const { s } = nearest(x, z);
    const lat = (x - s.pos.x) * s.right.x + (z - s.pos.z) * s.right.z; // + = inside the loop
    const roadY = s.pos.y;
    if (sea) {
      if (lat > 0) {
        // Inside the ring: shelf next to the road, then a drop under the waterline
        const drop = smoothstep(HALF + innerDropStart, HALF + innerDropEnd, lat);
        return roadY - 0.55 - drop * (roadY - 0.55 - (SEA_Y - 5));
      }
      const k = -lat;
      if (seaStyle === 'canal' || seaStyle === 'harbor') {
        return roadY - 0.3 + smoothstep(HALF + 2, HALF + 14, k) * 0.35 + smoothstep(60, 200, k) * 0.8;
      }
      const rise = smoothstep(HALF + 3.5, HALF + 46, k);
      const hills = Math.max(0, hillNoise(x, z));
      return roadY - 0.5 + smoothstep(HALF + 2, HALF + 13, k) * 1.5 + rise * (hillAmp * 0.7 + hills) + smoothstep(60, 170, k) * hillAmp * 0.5;
    }
    const k = Math.abs(lat);
    const start = profile === 'ridge' ? HALF + 3.5 : profile === 'canyon' ? HALF + 3 : profile === 'flat' ? HALF + 2 : HALF + 3;
    const end = profile === 'ridge' ? HALF + 36 : profile === 'canyon' ? HALF + 28 : profile === 'flat' ? HALF + 30 : HALF + 58;
    const rise = smoothstep(start, end, k);
    const hills = hillNoise(x, z);
    const far = smoothstep(70, 200, k);
    if (profile === 'flat') return roadY - 0.35 + rise * (0.35 + hills * 0.3) + far * 1.2;
    if (profile === 'ridge') return roadY - 0.55 + rise * (13 + Math.abs(hills) * 1.45) + rise * Math.max(0, hills) * 0.7 + far * 18;
    if (profile === 'canyon') return roadY - 0.55 + rise * (8 + Math.abs(hills) * 1.5) + far * 12 + smoothstep(HALF + 3, HALF + 9, k) * (1 - smoothstep(HALF + 9, HALF + 26, k)) * 4;
    if (profile === 'dunes') return roadY - 0.5 + rise * (1.6 + Math.abs(hills) * 1.7 + 1.1 * Math.sin(x * 0.045 + p1) * Math.cos(z * 0.05 + p2)) + far * 3;
    return roadY - 0.55 + rise * (5.5 + hills) + far * 9;
  }

  // ---------- ground + sea ----------
  const b = K.routeBounds(samples, 260);
  const tex = terrainTexturesFor(look);
  const terrain = K.buildTerrain({
    minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, segs: 128,
    heightAt: terrainHeight, tex, color: look.terrain[0], roughness: 0.97, envMapIntensity: 0.3, bumpScale: 0.8 * look.terrain[2], uvScale: 28,
  });
  terrain.name = `${desc.id}-terrain`;
  root.add(terrain);

  if (sea) {
    const oceanGeo = new THREE.PlaneGeometry(3200, 3200, 1, 1);
    oceanGeo.rotateX(-Math.PI / 2);
    const seaCol = seaStyle === 'canal' ? 0x3f7f86 : seaStyle === 'harbor' ? 0x2c4a5e : 0x1d6a94;
    const oceanMat = new THREE.MeshStandardMaterial({ color: seaCol, roughness: 0.3, metalness: 0.05, envMapIntensity: 0.55 });
    clampWaterGlare(oceanMat, OCEAN_GLARE);
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.position.set(b.cx, SEA_Y, b.cz);
    ocean.name = `${desc.id}-sea`;
    root.add(ocean);
  }

  // ---------- road, shoulders, markings ----------
  const wet = !!look.wet || desc.currentWeather === 'rain';
  const asphalt = createAsphaltTextures({ wet, laneCount: 3, repeat: [1, 1] });
  // Darker, more contrasty asphalt: the authored tones were too pale in direct daylight and the road
  // read as a flat grey ribbon. Wet/night maps get an even deeper, glossier deck.
  const roadColor = new THREE.Color(look.road).multiplyScalar(wet ? 0.66 : 0.72);
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt.map, roughnessMap: asphalt.roughnessMap, bumpMap: asphalt.bumpMap, bumpScale: 0.55,
    color: roadColor, roughness: wet ? 0.46 : 0.84, metalness: 0.06, envMapIntensity: wet ? 1.0 : 0.85,
  });
  K.addRibbon(root, samples, roadMat, { lateralMin: -HALF, lateralMax: HALF, y: 0.0, crown: 0.07, lateralSegs: 10, uvV: ROAD_UV_V, length });

  const apronMat = new THREE.MeshStandardMaterial({ color: look.shoulder, roughness: 0.93, metalness: 0.0 });
  for (const side of [-1, 1]) {
    K.addRibbon(root, samples, apronMat, { lateralMin: side * HALF, lateralMax: side * (HALF + 2.2), y: -0.02, crown: 0, edgeLift: 0.0, lateralSegs: 1, uvV: 16, length });
  }
  // Tyre-wear tracks: two soft dark bands per driving lane where rubber has polished the surface
  const wearTex = K.makeSoftStripTexture({ rgb: '10,11,14', alpha: 0.5, sparkle: 0 });
  if (wearTex) {
    for (const laneC of [-HALF * 0.5, HALF * 0.5]) {
      for (const off of [-0.72, 0.72]) {
        const c0 = laneC + off;
        K.addRoadOverlay(root, samples, wearTex, {
          lateralMin: c0 - 0.34, lateralMax: c0 + 0.34, y: 0.092, crown: 0.07, uvV: Math.max(3, Math.round(length / 26)), closed: true,
          opacity: 0.5, roughness: 0.55, renderOrder: 1,
        });
      }
    }
  }
  // Painted kerbs on both edges: red/white on open roads, stone on town/canal streets, dark on Tokyo
  const kerbCols = biome.id === 'tokyo' ? ['#2a2f3c', '#3b4254']
    : (biome.id === 'canal' || biome.id === 'town') ? ['#c8503a', '#e9e4d8']
      : (biome.id === 'harbor' || biome.id === 'savanna' || biome.id === 'dunes') ? ['#4a4d55', '#d9d2c2']
        : ['#c43a2c', '#f2efe6'];
  const kerbTex = makeKerbTexture(kerbCols[0], kerbCols[1]);
  if (kerbTex) {
    const kerbRep = Math.max(8, Math.round(length / 3.4));
    for (const side of [-1, 1]) {
      K.addRoadOverlay(root, samples, kerbTex, {
        lateralMin: side * (HALF - 0.42), lateralMax: side * (HALF - 0.04), y: 0.1, crown: 0.07, uvV: kerbRep, closed: true,
        opacity: 0.96, roughness: 0.62, renderOrder: 2,
      });
    }
  }
  const dashTex = K.makeDashLineTexture({ color: '#f2f2ea' });
  K.addRoadOverlay(root, samples, dashTex, { lateralMin: -0.17, lateralMax: 0.17, y: 0.096, crown: 0, uvV: 6, closed: true, opacity: 0.88, roughness: 0.7 });
  if (!biome.flat) {
    // Solid edge lines on open-road biomes
    const edgeTex = K.makeSoftStripTexture({ rgb: '240,240,232', alpha: 0.72, sparkle: 0 });
    for (const side of [-1, 1]) {
      K.addRoadOverlay(root, samples, edgeTex, { lateralMin: side * (HALF - 0.5), lateralMax: side * (HALF - 0.22), y: 0.095, crown: 0, uvV: 8, closed: true, opacity: 0.8, roughness: 0.75 });
    }
  }

  // ---------- shortcut + barriers ----------
  // Sea routes: the inside of the ring is the lagoon, so tell the planner that basin is water —
  // shortcuts then only open on the outer (landward) shoulder instead of floating over the sea.
  let scWater = null;
  if (sea) {
    let minR = Infinity;
    for (const s of samples) minR = Math.min(minR, Math.hypot(s.pos.x - b.cx, s.pos.z - b.cz));
    scWater = { x: b.cx, z: b.cz, radius: Math.max(10, minR - HALF - 6) };
  }
  const shortcut = desc.shortcut ? planShortcut({
    id: `${desc.id}-shortcut`, samples, halfWidth: HALF, barrierLat: BARRIER, length, terrainHeight, water: scWater,
    avoidSide: sea ? 1 : 0,
  }) : null;

  const railDef = look.rail;
  const barrierMat = new THREE.MeshStandardMaterial({
    color: railDef.color, roughness: railDef.rough, metalness: railDef.metal, side: THREE.DoubleSide,
    emissive: look.rails === 'neon' ? new THREE.Color(0x1a2440) : new THREE.Color(0x000000), emissiveIntensity: look.rails === 'neon' ? 0.9 : 0,
    envMapIntensity: railDef.metal > 0.2 ? 0.9 : 0.4,
  });
  const isRail = railDef.kind === 'rail';
  let postCount = 0;
  // Guardrail ribbons per side (kept so a hard hit can tear a section out — see breakBarrier below)
  const walls = { [-1]: null, [1]: null };
  const brokenRails = new Set(); // "side|sampleIndex" keys of rail sections that were smashed away
  if (!look.rails) {
    if (isRail) {
      const postGeo = new THREE.BoxGeometry(0.16, 1, 0.16);
      postGeo.translate(0, 0.5, 0);
      const postMat = new THREE.MeshStandardMaterial({ color: railDef.color, roughness: 0.5, metalness: Math.min(0.6, railDef.metal + 0.1) });
      const postItems = [];
      for (const side of [-1, 1]) {
        const gap = shortcut && side === shortcut.gap.side ? shortcut.gap : null;
        walls[side] = K.addWall(root, samples, barrierMat, { lateral: side * BARRIER, y0: 0.5, y1: 0.86, uvV: 5.5, length, flare: 0.035, castShadow: true, gap });
        for (let i = 0; i < nS; i += 2) {
          if (gap && i >= gap.from - 1 && i <= gap.to + 1) continue;
          const s = samples[i];
          const p = framePoint(s, side * (BARRIER + 0.09), 0);
          postItems.push({ x: p.x, y: p.y - 0.1, z: p.z, ry: s.yaw, sy: 0.76, sx: 1, sz: 1 });
        }
      }
      postCount = postItems.length;
      K.addInstances(root, postGeo, postMat, postItems, { castShadow: false, name: `${desc.id}-rail-posts` });
    } else {
      for (const side of [-1, 1]) {
        const gap = shortcut && side === shortcut.gap.side ? shortcut.gap : null;
        walls[side] = K.addWall(root, samples, barrierMat, { lateral: side * BARRIER, y0: -0.2, y1: 0.95, uvV: 4.5, length, flare: 0.02, castShadow: true, gap });
      }
    }
  } else {
    // Neon pylon corridor (night city routes): glowing pillars instead of guardrails
    const pylonGeo = new THREE.BoxGeometry(0.34, 6.4, 0.34);
    pylonGeo.translate(0, 3.2, 0);
    const capGeo = new THREE.BoxGeometry(0.5, 0.4, 0.5);
    capGeo.translate(0, 6.6, 0);
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0x1c2230, roughness: 0.5, metalness: 0.6 });
    const capMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const pylons = [], caps = [];
    for (const side of [-1, 1]) {
      const gap = shortcut && side === shortcut.gap.side ? shortcut.gap : null;
      walls[side] = K.addWall(root, samples, barrierMat, { lateral: side * BARRIER, y0: 0.0, y1: 0.7, uvV: 5, length, gap });
      for (let i = 0; i < nS; i += 3) {
        if (gap && i >= gap.from - 1 && i <= gap.to + 1) continue;
        const s = samples[i];
        const p = framePoint(s, side * (BARRIER + 0.55), 0);
        pylons.push({ x: p.x, y: p.y - 0.1, z: p.z, ry: s.yaw });
        caps.push({ x: p.x, y: p.y - 0.1, z: p.z, ry: s.yaw, color: CELL_COLORS.neon[(i / 3 + (side > 0 ? 1 : 0)) % CELL_COLORS.neon.length] });
      }
    }
    K.addInstances(root, pylonGeo, pylonMat, pylons, { castShadow: false, name: `${desc.id}-pylons` });
    K.addInstances(root, capGeo, capMat, caps, { castShadow: false, name: `${desc.id}-neon-caps` });
    postCount = pylons.length;
  }

  // ---------- bend markers: bright teal/green chevron arrow boards on the outside of every corner ----------
  let chevronCount = 0;
  try {
    chevronCount = addChevronBoards(root, {
      samples, barrierLat: BARRIER + 0.25, terrainHeight, isNight: !!biome.isNight, scale: 1.08,
      gapSide: shortcut && shortcut.gap ? shortcut.gap.side : 0,
      gap: shortcut && shortcut.gap ? shortcut.gap : null,
      name: `${desc.id}-chevrons`,
    });
  } catch (err) { console.warn('[genMap] chevrons skipped', err); chevronCount = 0; }

  // ---------- start gantry ----------
  K.addGantry(root, samples, { span: HALF + 2.6, height: 6.8, roadHalf: HALF, postColor: look.gantry[0], accentColor: look.gantry[1], accentEmissive: look.gantry[2] });

  // ---------- puddles (wet routes) ----------
  let puddles = null;
  if (wet) {
    puddles = K.addPuddles(root, {
      samples, halfWidth: HALF - 0.3, count: 14, seed: (desc.seed & 0xffff) + 17,
      envIntensity: biome.isNight ? 1.2 : 1.55, opacity: 0.86, ambient: 0.7, sizeScale: 0.9,
    });
  }

  // ---------- scenery placement (shared by every biome) ----------
  const sc = { trees: 0, rocks: 0, buildings: 0, landmarks: 0 };
  const placedOk = (x, z) => {
    const y = terrainHeight(x, z);
    if (sea && y < SEA_Y + 0.7) return null;
    return y;
  };
  // Solid scenery: trunk / boulder / wall footprints the car cannot drive through once it is off
  // the road. The engine pushes the car out of these circles and bleeds off the speed into them
  // (see obstaclesNear at the bottom of this builder) — no more ghosting through trees and rocks.
  const obstacles = [];
  const addObstacle = (x, z, r) => { if (Number.isFinite(r) && r > 0.25) obstacles.push({ x, z, r }); };
  const TRUNK_R = { baobab: 1.5, palm: 0.4, cypress: 0.7, cactus: 0.42, acacia: 0.4, pine: 0.36, broadleaf: 0.36, maple: 0.36 };
  // Keep a clear zone around the landmark so nothing grows through it
  const lmIdx = Math.round(nS * (0.16 + rng() * 0.58));
  const lmSample = samples[lmIdx];
  const lmSide = sea ? -1 : (rng() > 0.5 ? 1 : -1);
  const lmPos = framePoint(lmSample, lmSide * (HALF + 12), 0);
  const clearOfLandmark = (x, z) => (x - lmPos.x) ** 2 + (z - lmPos.z) ** 2 > 19 * 19;

  // ---- trees / shrubs / cacti ----
  const treeKinds = look.trees;
  const treeProto = {};
  const trunkItems = {}, crownItems = {};
  for (const [kind] of treeKinds) { trunkItems[kind] = []; crownItems[kind] = []; }
  const pickTreeKind = () => {
    let r = rng();
    for (const [kind, w] of treeKinds) { if (r < w) return kind; r -= w; }
    return treeKinds[treeKinds.length - 1][0];
  };
  const densities = { acacia: 1, baobab: 1.12, pine: 1, broadleaf: 1, maple: 1, cactus: 0.8, bush: 1.15, cypress: 0.9, palm: 0.95 };
  for (let i = 0; i < nS; i += 2) {
    const s = samples[i];
    for (const side of [-1, 1]) {
      // Sea routes: the inner side is water, so only the outer shoulder is wooded
      if (sea && look.outerOnly && side === 1) continue;
      if (rng() > look.density) continue;
      const count = 1 + (rng() > 0.55 ? 1 : 0);
      for (let c = 0; c < count; c++) {
        const kind = pickTreeKind();
        const lat = side * (HALF + 4.2 + rng() * rng() * 34);
        const x = s.pos.x + s.right.x * lat + (rng() - 0.5) * 5;
        const z = s.pos.z + s.right.z * lat + (rng() - 0.5) * 5;
        if (!clearOfLandmark(x, z)) continue;
        const y = placedOk(x, z);
        if (y === null) continue;
        const sc0 = (0.8 + rng() * 0.55) * (densities[kind] || 1);
        const ry = rng() * Math.PI * 2;
        const cols = TREE_COLORS[kind] || TREE_COLORS.bush;
        const item = { x, y: y - 0.15, z, ry, s: sc0, color: cols[Math.floor(rng() * cols.length)] };
        crownItems[kind].push(item);
        if (kind !== 'bush') {
          trunkItems[kind].push({ x, y: y - 0.15, z, ry, s: sc0, color: 0xffffff });
          addObstacle(x, z, (TRUNK_R[kind] || 0.36) * sc0);
        }
        sc.trees++;
      }
    }
  }
  {
    const leafMat = (rough = 0.88) => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: rough, metalness: 0.0, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.92, metalness: 0.0 });
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.6, 6);
    trunkGeo.translate(0, 1.3, 0);
    // Conifer: three stacked cones
    const pineGeo = K.mergeParts([
      { geo: new THREE.ConeGeometry(1.65, 3.0, 7), pos: [0, 3.0, 0] },
      { geo: new THREE.ConeGeometry(1.25, 2.6, 7), pos: [0, 4.9, 0] },
      { geo: new THREE.ConeGeometry(0.82, 2.0, 7), pos: [0, 6.5, 0] },
    ]);
    const ballGeo = K.mergeParts([
      { geo: new THREE.IcosahedronGeometry(1.9, 1), pos: [0, 4.0, 0], scale: [1.15, 1.0, 1.15] },
      { geo: new THREE.IcosahedronGeometry(1.25, 0), pos: [1.0, 5.2, 0.4] },
      { geo: new THREE.IcosahedronGeometry(1.1, 0), pos: [-0.9, 4.8, -0.6] },
    ]);
    const acaciaGeo = K.mergeParts([
      { geo: new THREE.IcosahedronGeometry(2.6, 1), pos: [0, 5.6, 0], scale: [1.25, 0.5, 1.25] },
      { geo: new THREE.IcosahedronGeometry(1.7, 1), pos: [1.9, 5.1, 0.6], scale: [1.1, 0.55, 1.1] },
      { geo: new THREE.IcosahedronGeometry(1.6, 1), pos: [-1.8, 5.0, -0.5], scale: [1.1, 0.55, 1.1] },
    ]);
    // Baobab: fat bottle trunk, stubby forked branches and a thin dry crown
    const baobabTrunkGeo = K.mergeParts([
      { geo: new THREE.CylinderGeometry(1.15, 1.75, 4.4, 10), pos: [0, 2.2, 0] },
      { geo: new THREE.CylinderGeometry(0.38, 0.62, 2.2, 7), pos: [0.95, 5.1, 0.2], rot: [0, 0, -0.62] },
      { geo: new THREE.CylinderGeometry(0.38, 0.62, 2.2, 7), pos: [-0.95, 5.1, -0.2], rot: [0, 0, 0.62] },
      { geo: new THREE.CylinderGeometry(0.32, 0.5, 2.0, 7), pos: [0.2, 5.2, -0.9], rot: [0.6, 0, 0] },
    ]);
    const baobabGeo = K.mergeParts([
      { geo: new THREE.IcosahedronGeometry(1.5, 1), pos: [1.65, 6.3, 0.35], scale: [1.25, 0.55, 1.25] },
      { geo: new THREE.IcosahedronGeometry(1.4, 1), pos: [-1.6, 6.3, -0.35], scale: [1.25, 0.55, 1.25] },
      { geo: new THREE.IcosahedronGeometry(1.2, 1), pos: [0.3, 6.7, -1.5], scale: [1.2, 0.5, 1.2] },
      { geo: new THREE.IcosahedronGeometry(0.95, 0), pos: [0, 7.2, 0], scale: [1.2, 0.55, 1.2] },
    ]);
    const baobabTrunkMat = new THREE.MeshStandardMaterial({ color: 0x8f7f66, roughness: 0.95, metalness: 0.0, flatShading: true });
    const cactusGeo = K.mergeParts([
      { geo: new THREE.CylinderGeometry(0.42, 0.46, 4.4, 8), pos: [0, 2.2, 0] },
      { geo: new THREE.CylinderGeometry(0.26, 0.28, 1.7, 7), pos: [0.82, 2.5, 0] },
      { geo: new THREE.CylinderGeometry(0.26, 0.28, 1.5, 7), pos: [-0.8, 2.9, 0] },
      { geo: new THREE.SphereGeometry(0.42, 8, 6), pos: [0, 4.4, 0], scale: [1, 0.6, 1] },
    ]);
    const bushGeo = K.mergeParts([
      { geo: new THREE.IcosahedronGeometry(1.0, 1), pos: [0, 0.55, 0], scale: [1.3, 0.78, 1.3] },
      { geo: new THREE.IcosahedronGeometry(0.7, 0), pos: [0.8, 0.42, 0.3] },
    ]);
    const cypressGeo = K.mergeParts([
      { geo: new THREE.ConeGeometry(0.85, 5.4, 7), pos: [0, 5.2, 0] },
      { geo: new THREE.ConeGeometry(0.62, 3.2, 7), pos: [0, 7.6, 0] },
    ]);
    const place = (kind, geo, mat, items, opts) => { if (items.length) K.addInstances(root, geo, mat, items, { castShadow: true, name: `${desc.id}-${kind}`, ...opts }); };
    const leaf = leafMat(0.88);
    for (const [kind] of treeKinds) {
      const crowns = crownItems[kind];
      const trunks = trunkItems[kind];
      if (kind === 'pine') {
        place('pine-trunks', trunkGeo, trunkMat, trunks);
        place('pines', pineGeo, leaf, crowns);
      } else if (kind === 'broadleaf') {
        place('broadleaf-trunks', trunkGeo, trunkMat, trunks);
        place('broadleaf', ballGeo, leaf, crowns);
      } else if (kind === 'maple') {
        place('maple-trunks', trunkGeo, trunkMat, trunks);
        place('maples', ballGeo, leaf, crowns);
      } else if (kind === 'acacia') {
        const tallTrunk = new THREE.CylinderGeometry(0.24, 0.4, 5.0, 6);
        tallTrunk.translate(0, 2.5, 0);
        place('acacia-trunks', tallTrunk, trunkMat, trunks);
        place('acacias', acaciaGeo, leaf, crowns);
      } else if (kind === 'baobab') {
        place('baobab-trunks', baobabTrunkGeo, baobabTrunkMat, trunks);
        place('baobabs', baobabGeo, leaf, crowns);
      } else if (kind === 'cactus') {
        place('cacti', cactusGeo, leaf, crowns);
      } else if (kind === 'bush') {
        place('bushes', bushGeo, leaf, crowns);
      } else if (kind === 'cypress') {
        place('cypress-trunks', trunkGeo, trunkMat, trunks);
        place('cypress', cypressGeo, leaf, crowns);
      } else if (kind === 'palm') {
        const pTrunk = createPalmTrunkGeometry();
        const pCrown = createPalmCrownGeometry();
        const pTrunkMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.35 });
        const pCrownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.78, metalness: 0.0, side: THREE.DoubleSide, envMapIntensity: 0.3 });
        place('palm-trunks', pTrunk, pTrunkMat, trunks);
        place('palm-crowns', pCrown, pCrownMat, crowns);
      }
    }
  }

  // ---- rocks ----
  if (look.rocks > 0) {
    const rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0.02, flatShading: true });
    const rockItems = [];
    for (let i = 0; i < nS; i += 2) {
      if (rng() > look.rocks * 0.8) continue;
      const side = rng() > 0.5 ? 1 : -1;
      if (sea && look.outerOnly && side === 1) continue;
      const lat = side * (HALF + 3.4 + rng() * 40);
      const s = samples[i];
      const x = s.pos.x + s.right.x * lat + (rng() - 0.5) * 6;
      const z = s.pos.z + s.right.z * lat + (rng() - 0.5) * 6;
      if (!clearOfLandmark(x, z)) continue;
      const y = placedOk(x, z);
      if (y === null) continue;
      const sz = 0.6 + rng() * rng() * 3.0;
      const rk = { x, y: y + sz * 0.2, z, ry: rng() * 6.28, sx: sz * (0.8 + rng() * 0.6), sy: sz * (0.55 + rng() * 0.5), sz: sz * (0.8 + rng() * 0.6), color: ROCK_COLS[Math.floor(rng() * ROCK_COLS.length)] };
      rockItems.push(rk);
      addObstacle(x, z, Math.max(0.5, Math.min(rk.sx, rk.sz) * 0.78));
    }
    K.addInstances(root, rockGeo, rockMat, rockItems, { castShadow: true, name: `${desc.id}-rocks` });
    sc.rocks = rockItems.length;
  }

  // ---- tall rock spires / hoodoos on the hillsides (skyline silhouettes far above the road) ----
  if (look.rocks >= 0.3 && !biome.flat) {
    try {
      sc.spires = addRockSpires(root, {
        samples, terrainHeight, halfWidth: HALF, barrierLat: BARRIER,
        count: Math.round(14 + Math.min(10, look.rocks * 8)),
        seed: (desc.seed & 0xffff) + 313, accept: (x, z) => clearOfLandmark(x, z),
        onItem: (it) => addObstacle(it.x, it.z, Math.min(it.sx, it.sz) * 0.42),
        colors: ROCK_COLS, name: `${desc.id}-spires`,
      });
    } catch (err) { console.warn('[genMap] spires skipped', err); sc.spires = 0; }
  }

  // ---- buildings ----
  // Buildings are assembled from parts instead of being a single box:
  //   town / canal houses : wall + overhanging tiled roof + eaves beam + chimneys + framed windows + front door
  //   city towers          : glazed shaft + lit floor bands + setback crown + rooftop mast
  //   docks warehouses     : wall + gable roof + high glazing strip + sliding door facing the road
  // Every part is instanced (a handful of draw calls for a whole town).
  if (look.bldg) {
    const kind = look.bldg;
    const wallGeo = new THREE.BoxGeometry(1, 1, 1);
    wallGeo.translate(0, 0.5, 0);
    const roofGeo = new THREE.ConeGeometry(0.8, 0.5, 4);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.translate(0, 0.25, 0);
    const partGeo = new THREE.BoxGeometry(1, 1, 1);
    const isTown = kind === 'town';
    const wallItems = [], roofItems = [], glassItems = [], trimItems = [], doorItems = [];
    const TOWN_GLASS = [0x1d2a38, 0x243545, 0x2c3f52, 0x1a2531, 0x33485c, 0x2a3a4a];
    const LIT_GLASS = [0xffd58a, 0xffc56e, 0xffe3a8];
    const CITY_GLASS = [0x22364f, 0x2c4a68, 0x1c2c42, 0x3b6a8f];
    const CITY_LIT = [0xffd58a, 0x9adcff, 0xffb347, 0xffe3a8];
    const TRIM_COLS = [0x3d2c20, 0x4a3526, 0x57402e];
    const DOOR_COLS = [0x3d2a1c, 0x2f4a3a, 0x2b3a52, 0x5a3520, 0x402a1e, 0x2a2622];
    const CHIMNEY_COLS = [0x8a5a44, 0x9a6a50, 0x6e4a3a, 0xa87560];
    // local (across-road, along-road) offset → world offset for a building rotated by ry
    const loc = (ry, lx, lz) => {
      const c = Math.cos(ry), sn = Math.sin(ry);
      return [c * lx + sn * lz, -sn * lx + c * lz];
    };
    const pick = (arr) => arr[Math.floor(rng() * arr.length)];
    // Which local face of a box (half extents hw, hd) points at the road (unit vector tx,tz)?
    const roadFace = (ry, hw, hd, tx, tz) => {
      const c = Math.cos(ry), sn = Math.sin(ry);
      const lx = tx * c - tz * sn;
      const lz = tx * sn + tz * c;
      if (Math.abs(lx) >= Math.abs(lz)) return { axis: 'x', sign: lx >= 0 ? 1 : -1, off: hw + 0.045, other: hd };
      return { axis: 'z', sign: lz >= 0 ? 1 : -1, off: hd + 0.045, other: hw };
    };
    const step = isTown ? 2 : 3;
    for (let i = 0; i < nS; i += step) {
      const s = samples[i];
      for (const side of [-1, 1]) {
        const roll = rng();
        if (roll > (isTown ? 0.78 : 0.7)) continue;
        if (kind === 'city' && i % 6 !== 0) continue;
        // City towers and town houses sit behind the barrier; canal palazzi face the water on the inside
        const lat = side * (HALF + (isTown ? 5.5 : 7) + rng() * (isTown ? 12 : 22));
        const x = s.pos.x + s.right.x * lat + (rng() - 0.5) * 3;
        const z = s.pos.z + s.right.z * lat + (rng() - 0.5) * 3;
        if (!clearOfLandmark(x, z)) continue;
        const y = placedOk(x, z);
        if (y === null) continue;
        const base = y - 0.4;
        const toRoadX = -side * s.right.x, toRoadZ = -side * s.right.z;

        if (kind === 'city') {
          // --- glazed office tower: shaft, lit storey bands, setback crown, rooftop mast
          const bw = 9 + rng() * 7, bd = 9 + rng() * 7, bh = 26 + rng() * rng() * 78;
          const ry = s.yaw + (rng() - 0.5) * 0.2;
          const wallCol = pick(CELL_COLORS.city);
          wallItems.push({ x, y: base, z, ry, sx: bw, sy: bh, sz: bd, color: wallCol });
          addObstacle(x, z, Math.min(bw, bd) * 0.52);
          for (let yy = 4.2; yy < bh - 2.4; yy += 3.6) {
            const lit = rng() < 0.32;
            glassItems.push({ x, y: base + yy, z, ry, sx: bw + 0.12, sy: 1.6, sz: bd + 0.12, color: lit ? pick(CITY_LIT) : pick(CITY_GLASS) });
          }
          glassItems.push({ x, y: base + bh - 0.3, z, ry, sx: bw + 0.16, sy: 0.34, sz: bd + 0.16, color: pick([0x9adcff, 0xffd58a, 0xff8a4c]) });
          const cw = bw * (0.5 + rng() * 0.18), cd = bd * (0.5 + rng() * 0.18), ch = 4 + rng() * 7;
          wallItems.push({ x, y: base + bh, z, ry, sx: cw, sy: ch, sz: cd, color: wallCol });
          trimItems.push({ x, y: base + bh + ch, z, ry, sx: 0.3, sy: 5 + rng() * 9, sz: 0.3, color: 0x9aa3ad });
        } else if (kind === 'docks') {
          // --- harbour warehouse: painted wall, gable roof, high glazing strip, big sliding door
          const bw = 5 + rng() * 5, bd = 8 + rng() * 8, bh = rng() > 0.45 ? 3.6 + rng() * 1.6 : 6.2 + rng() * 4;
          const ry = s.yaw + (rng() > 0.5 ? 0 : Math.PI / 2);
          const wallCol = pick(CELL_COLORS.dock);
          wallItems.push({ x, y: y - 0.2, z, ry, sx: bw, sy: bh, sz: bd, color: wallCol });
          addObstacle(x, z, Math.min(bw, bd) * 0.52);
          roofItems.push({ x, y: y - 0.2 + bh, z, ry, sx: bw * 1.12, sy: bw * 0.36, sz: bd * 1.06, color: pick([0x3a4a5a, 0x4a5560, 0x5a4034, 0x6e3a2c]) });
          trimItems.push({ x, y: y - 0.2 + bh - 0.08, z, ry, sx: bw + 0.3, sy: 0.18, sz: bd + 0.3, color: 0x2f3a44 });
          const face = roadFace(ry, bw / 2, bd / 2, toRoadX, toRoadZ);
          // sliding door (road-facing) + high glazing strip on the same wall
          const doorW = Math.min(3.6, face.other * 1.1), doorH = Math.min(3.3, bh - 0.7);
          const pDoor = face.axis === 'x' ? loc(ry, face.sign * face.off, 0) : loc(ry, 0, face.sign * face.off);
          if (face.axis === 'x') {
            doorItems.push({ x: x + pDoor[0], y: y - 0.2 + doorH / 2, z: z + pDoor[1], ry, sx: 0.12, sy: doorH, sz: doorW, color: pick([0x2b3540, 0x3a4650, 0x5a2e22]) });
            glassItems.push({ x: x + pDoor[0], y: y - 0.2 + bh - 1.15, z: z + pDoor[1], ry, sx: 0.1, sy: 0.8, sz: Math.min(face.other * 1.5, bw * 0.8), color: 0x9adcff });
          } else {
            doorItems.push({ x: x + pDoor[0], y: y - 0.2 + doorH / 2, z: z + pDoor[1], ry, sx: doorW, sy: doorH, sz: 0.12, color: pick([0x2b3540, 0x3a4650, 0x5a2e22]) });
            glassItems.push({ x: x + pDoor[0], y: y - 0.2 + bh - 1.15, z: z + pDoor[1], ry, sx: Math.min(face.other * 1.5, bw * 0.8), sy: 0.8, sz: 0.1, color: 0x9adcff });
          }
        } else {
          // --- town / canal house ---
          const bw = 5.6 + rng() * 2.6, bd = 6.6 + rng() * 4.2, bh = 4.9 + rng() * 5.0 + (biome.id === 'canal' ? 2.5 : 0);
          const ry = s.yaw + (rng() - 0.5) * 0.16;
          const hw = bw / 2, hd = bd / 2;
          const wallCol = pick(CELL_COLORS.tower);
          const roofCol = pick(CELL_COLORS.roof);
          wallItems.push({ x, y: base, z, ry, sx: bw, sy: bh, sz: bd, color: wallCol });
          addObstacle(x, z, Math.min(bw, bd) * 0.52);
          // eaves beam (dark timber) that overhangs the walls, then the tiled roof
          trimItems.push({ x, y: base + bh - 0.12, z, ry, sx: bw + 0.55, sy: 0.22, sz: bd + 0.55, color: pick(TRIM_COLS) });
          const roofSx = bw * 1.16, roofSz = bd * 1.1, roofH = bw * 0.46;
          roofItems.push({ x, y: base + bh + 0.08, z, ry, sx: roofSx, sy: roofH, sz: roofSz, color: roofCol });
          // chimneys standing on the roof slope
          const nCh = rng() > 0.35 ? 2 : 1;
          for (let ci = 0; ci < nCh; ci++) {
            const dxl = (rng() - 0.5) * 0.62 * bw, dzl = (rng() - 0.5) * 0.62 * bd;
            const fr = Math.max(Math.abs(dxl) / (0.566 * roofSx), Math.abs(dzl) / (0.566 * roofSz));
            const surf = base + bh + 0.08 + roofH * Math.max(0.1, 1 - fr) * 0.94;
            const chH = 1.1 + rng() * 0.5;
            const [cx2, cz2] = loc(ry, dxl, dzl);
            trimItems.push({ x: x + cx2, y: surf + chH / 2 - 0.55, z: z + cz2, ry, sx: 0.4, sy: chH + 0.5, sz: 0.4, color: pick(CHIMNEY_COLS) });
            trimItems.push({ x: x + cx2, y: surf + chH / 2 + 0.02, z: z + cz2, ry, sx: 0.56, sy: 0.14, sz: 0.56, color: 0x3a2a20 });
          }
          // Windows: rows per storey on the road-facing facade and both gable ends, with sills + lintels
          const face = roadFace(ry, hw, hd, toRoadX, toRoadZ);
          const floors = Math.max(1, Math.min(4, Math.floor((bh - 0.9) / 2.5)));
          const cols = Math.max(1, Math.min(5, Math.floor((2 * face.other - 0.7) / 1.55)));
          const doorCol = pick(DOOR_COLS);
          const doorSlot = Math.floor(rng() * cols);
          const eaveY = base + bh - 0.3;
          const addWin = (list, lx, lz, wy, w, h, col) => {
            const [wx, wz] = loc(ry, lx, lz);
            const along = face.axis === 'x';
            list.push({ x: x + wx, y: wy, z: z + wz, ry, sx: along ? 0.1 : w, sy: h, sz: along ? w : 0.1, color: col });
          };
          const addTrim = (lx, lz, wy, w, col) => {
            const [wx, wz] = loc(ry, lx, lz);
            const along = face.axis === 'x';
            trimItems.push({ x: x + wx, y: wy, z: z + wz, ry, sx: along ? 0.3 : w + 0.22, sy: 0.11, sz: along ? w + 0.22 : 0.3, color: col });
          };
          const trimCol = pick([0xe9e1d2, 0xd9cfbe, 0x6b5846, 0xf2ece0]);
          for (let f = 0; f < floors; f++) {
            const wy = base + (f === 0 ? 1.85 : 2.5 * f + 1.8);
            const h = f === 0 ? 1.35 : 1.15;
            if (wy + h / 2 > eaveY) break;
            // road-facing facade
            for (let ci = 0; ci < cols; ci++) {
              const t = (ci - (cols - 1) / 2) * 1.55;
              const lx = face.axis === 'x' ? face.sign * face.off : t;
              const lz = face.axis === 'x' ? t : face.sign * face.off;
              if (f === 0 && ci === doorSlot) {
                // front door: dark panel, stone surround and a small step
                addWin(doorItems, lx, lz, base + 1.05, 1.0, 2.1, doorCol);
                addTrim(face.axis === 'x' ? face.sign * (face.off + 0.02) : t, face.axis === 'x' ? t : face.sign * (face.off + 0.02), base + 2.17, 1.24, trimCol);
                continue;
              }
              const col = rng() < 0.14 ? pick(LIT_GLASS) : pick(TOWN_GLASS);
              addWin(glassItems, lx, lz, wy, 0.86, h, col);
              addTrim(face.axis === 'x' ? face.sign * (face.off + 0.01) : t, face.axis === 'x' ? t : face.sign * (face.off + 0.01), wy - h / 2 - 0.06, 0.96, trimCol);
            }
            // gable-end windows (both ends, skipped on the ground floor)
            if (f > 0 || floors === 1) {
              const gCols = Math.max(1, Math.min(3, Math.floor((bw - 1.2) / 1.7)));
              for (const zs of [-1, 1]) {
                for (let ci = 0; ci < gCols; ci++) {
                  const t = (ci - (gCols - 1) / 2) * 1.7;
                  const col = rng() < 0.14 ? pick(LIT_GLASS) : pick(TOWN_GLASS);
                  // gable face is local ±z: width runs along local x
                  const [wx, wz] = loc(ry, t, zs * (hd + 0.045));
                  glassItems.push({ x: x + wx, y: wy, z: z + wz, ry, sx: 0.8, sy: h, sz: 0.1, color: col });
                }
              }
            }
          }
        }
        sc.buildings++;
      }
    }
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: kind === 'city' ? 0.32 : 0.82, metalness: kind === 'city' ? 0.55 : 0.04,
      emissive: kind === 'city' ? new THREE.Color(0x1b2440) : new THREE.Color(0x000000), emissiveIntensity: kind === 'city' ? 0.85 : 0, envMapIntensity: kind === 'city' ? 1.2 : 0.5,
    });
    K.addInstances(root, wallGeo, wallMat, wallItems, { castShadow: true, name: `${desc.id}-buildings` });
    if (roofItems.length) {
      const roofMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.02 });
      K.addInstances(root, roofGeo, roofMat, roofItems, { castShadow: true, name: `${desc.id}-roofs` });
    }
    if (glassItems.length) {
      // Glazing: cool reflective glass by day, with a few warm lit panes; banded windows on towers
      const glassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.18, metalness: 0.55, emissive: 0x141c2c, emissiveIntensity: 0.9, envMapIntensity: 1.5 });
      K.addInstances(root, partGeo, glassMat, glassItems, { castShadow: false, name: `${desc.id}-windows` });
    }
    if (trimItems.length) {
      const trimMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.08, envMapIntensity: 0.6 });
      K.addInstances(root, partGeo, trimMat, trimItems, { castShadow: false, name: `${desc.id}-trim` });
    }
    if (doorItems.length) {
      const doorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.15, envMapIntensity: 0.7 });
      K.addInstances(root, partGeo, doorMat, doorItems, { castShadow: false, name: `${desc.id}-doors` });
    }
  }

  // ---- landmark ----
  const landmark = buildLandmark(desc.landmark, look, rng);
  if (landmark) {
    landmark.group.position.set(lmPos.x, terrainHeight(lmPos.x, lmPos.z) - 0.25, lmPos.z);
    landmark.group.rotation.y = lmSample.yaw + (rng() - 0.5) * 0.5;
    landmark.group.name = `${desc.id}-landmark-${desc.landmark}`;
    root.add(landmark.group);
    sc.landmarks = 1;
  }

  // ---- grass ----
  let grass = null;
  if (look.grass && GRASS_PALETTES[look.grass]) {
    try {
      grass = addGrassField(root, {
        samples, halfWidth: HALF, terrainHeight, count: biome.flat ? 2600 : 5200, seed: (desc.seed & 0xffff) + 91,
        bladeHeight: look.grass === 'forest' || look.grass === 'alpine' ? 0.9 : 0.8, roadPad: 2.3, lateralMax: sea ? 12 : 22, falloff: 1.35,
        sides: sea ? [-1] : [-1, 1], palette: GRASS_PALETTES[look.grass], wind: 1.0, sss: 0.6, sunDir: [0.42, 0.78, -0.46], sunColor: [1.0, 0.9, 0.62],
        skip: (x, z) => (sea && terrainHeight(x, z) < SEA_Y + 0.8),
        name: `${desc.id}-grass`,
      });
    } catch (err) { console.warn('[genMap] grass skipped', err); grass = null; }
  }

  // ---- wildflower beds on the shoulders (bright dots in the grass, like the arcade originals) ----
  let flowers = null;
  if (look.grass && GRASS_PALETTES[look.grass] && !biome.isNight) {
    try {
      flowers = addFlowerStrips(root, {
        samples, halfWidth: HALF, terrainHeight, count: biome.flat ? 240 : 520, seed: (desc.seed & 0xffff) + 1471,
        roadPad: 2.7, lateralMax: sea ? 11 : 19,
        colors: [0xffffff, 0xffe066, 0xff8fb1, 0xff9f43, 0xb48bff, 0x7fd4ff],
        skip: (x, z, y) => (sea && y < SEA_Y + 0.8) || !clearOfLandmark(x, z),
        name: `${desc.id}-flowers`,
      });
    } catch (err) { console.warn('[genMap] flowers skipped', err); flowers = null; }
  }

  // ---------- solid scenery grid ----------
  // Spatial hash (8 m cells) of every trunk / boulder / spire / building footprint. Obstacles are
  // filed into each cell their padded circle touches, so a 3×3 cell lookup around the car always
  // finds everything it could hit this frame. The engine reads it through map.obstaclesNear(x, z).
  const OB_CELL = 8;
  const obGrid = new Map();
  for (const o of obstacles) {
    const r = o.r + 1.15; // pad by the car's collision radius
    const x0 = Math.floor((o.x - r) / OB_CELL), x1 = Math.floor((o.x + r) / OB_CELL);
    const z0 = Math.floor((o.z - r) / OB_CELL), z1 = Math.floor((o.z + r) / OB_CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = cx * 100003 + cz;
        let cell = obGrid.get(key);
        if (!cell) { cell = []; obGrid.set(key, cell); }
        cell.push(o);
      }
    }
  }
  const obNear = [];
  const obstaclesNear = (x, z) => {
    obNear.length = 0;
    const cx = Math.floor(x / OB_CELL), cz = Math.floor(z / OB_CELL);
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const cell = obGrid.get(ix * 100003 + iz);
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) if (obNear.indexOf(cell[i]) === -1) obNear.push(cell[i]);
      }
    }
    return obNear;
  };

  // ---------- runtime ----------
  function update(time, dt, camera, playerPos) {
    if (puddles) puddles.update(dt, camera);
    if (grass) grass.update(time);
    sunRig.follow(playerPos);
    K.followSky(sky, camera);
  }

  return {
    id: desc.id,
    name: desc.name,
    shortName: biome.label.toUpperCase(),
    tag: desc.tag,
    isNight: !!biome.isNight,
    envKind: biome.envKind,
    envIntensity: biome.envIntensity,
    biome: biome.id,
    dustiness: look.dustiness ?? 0.7,
    dust: look.dust || null,
    weatherPreset: desc.weatherPreset,
    mood: desc.mood || null,
    skyDef: desc.skyDef || null,
    curve,
    length,
    samples,
    halfWidth: HALF,
    terrainHeight,
    barrierLat: BARRIER,
    wallMargin: HALF - 0.1,
    shortcuts: shortcut ? [shortcut] : [],
    startPose: () => {
      const p = curve.getPointAt(0.004);
      const tan = curve.getTangentAt(0.004).normalize();
      return { pos: p, yaw: Math.atan2(tan.x, tan.z) };
    },
    barrierColor: railDef.color,
    obstacleCount: obstacles.length,
    /** Circles ({x, z, r}) of solid off-road scenery near a point (trees, rocks, spires, buildings). */
    obstaclesNear,
    /**
     * Smash a gap into the guardrail around `sampleIdx` on `side` (±1). The rail ribbon is torn
     * out (rows sink below ground with a jagged edge) and remembered, so the gap stays open for
     * the rest of the race and the car can drive through it without bouncing.
     */
    breakBarrier: (sampleIdx, side, span = 2) => {
      const sgn = side > 0 ? 1 : -1;
      const mesh = walls[sgn];
      let any = false;
      if (mesh) {
        any = K.breakWallSpan(mesh, samples.length, sampleIdx - span, sampleIdx + span, { closed: true, depth: 4.6 });
      }
      for (let k = -span; k <= span; k++) brokenRails.add(`${sgn}|${((sampleIdx + k) % samples.length + samples.length) % samples.length}`);
      return any || true;
    },
    /** True when the guardrail on that side is already smashed open at (or right next to) the sample. */
    isBarrierBroken: (sampleIdx, side, pad = 1) => {
      const sgn = side > 0 ? 1 : -1;
      const N = samples.length;
      for (let k = -pad; k <= pad; k++) {
        if (brokenRails.has(`${sgn}|${((sampleIdx + k) % N + N) % N}`)) return true;
      }
      return false;
    },
    update,
    dispose: () => {
      if (grass) grass.dispose();
      if (flowers) flowers.dispose();
      K.teardown(scene, root, puddles);
    },
    puddles,
    water: null,
    stats: {
      biome: biome.id, samples: nS, trees: sc.trees, rocks: sc.rocks, buildings: sc.buildings,
      landmarks: sc.landmarks, posts: postCount, puddles: puddles ? puddles.count : 0,
      grass: grass ? grass.count : 0, shortcuts: shortcut ? 1 : 0, sea: sea ? +SEA_Y.toFixed(2) : null,
      chevrons: chevronCount, spires: sc.spires || 0, flowers: flowers ? flowers.count : 0,
    },
  };
}

// ---------------------------------------------------------------------
// Landmarks — one hero prop per route, built from simple primitives
// ---------------------------------------------------------------------
function buildLandmark(kind, look, rng) {
  const g = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ color: 0x9a8b78, roughness: 0.9, metalness: 0.02 });
  const darkStone = new THREE.MeshStandardMaterial({ color: 0x6d6157, roughness: 0.92, metalness: 0.02 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x8b95a3, roughness: 0.45, metalness: 0.65 });
  const accent = new THREE.MeshStandardMaterial({ color: look.gantry[1], roughness: 0.5, metalness: 0.3 });
  const warm = new THREE.MeshBasicMaterial({ color: 0xfff0c0 });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (rt, rb, h, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg);

  if (kind === 'arch') {
    for (const sx of [-1, 1]) add(box(2.4, 13, 2.4), stone, sx * 8.2, 6.5, 0);
    add(new THREE.TorusGeometry(8.2, 1.5, 8, 22, Math.PI), darkStone, 0, 12.6, 0);
    add(box(5, 1.2, 3.2), darkStone, 0, 12.6, 0);
  } else if (kind === 'tower') {
    add(box(5.6, 22, 5.6), metal, 0, 11, 0);
    add(box(3.8, 14, 3.8), metal, 0, 29, 0);
    add(cyl(0.18, 0.6, 13, 8), metal, 0, 42.5, 0);
    add(box(4.2, 1.2, 4.2), accent, 0, 22.6, 0);
    add(box(3.0, 1.0, 3.0), accent, 0, 36.4, 0);
    add(new THREE.SphereGeometry(0.5, 10, 8), warm, 0, 49, 0);
  } else if (kind === 'gate') {
    for (const sx of [-1, 1]) add(cyl(0.75, 0.95, 10, 12), accent, sx * 5.8, 5, 0);
    add(box(15.5, 0.9, 1.4), darkStone, 0, 10.6, 0);
    add(box(16.4, 0.5, 1.7), accent, 0, 11.4, 0);
    add(box(13, 0.65, 1.0), accent, 0, 8.2, 0);
    add(box(1.2, 1.6, 1.2), darkStone, 0, 9.4, 0);
  } else if (kind === 'lighthouse') {
    const white = new THREE.MeshStandardMaterial({ color: 0xf1ede2, roughness: 0.8 });
    const red = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.75 });
    add(cyl(2.5, 3.6, 20, 16), white, 0, 10, 0);
    add(cyl(2.95, 3.15, 4.2, 16), red, 0, 7.5, 0);
    add(cyl(2.15, 2.35, 4.0, 16), red, 0, 15, 0);
    add(cyl(3.2, 3.2, 0.6, 16), darkStone, 0, 20.3, 0);
    add(cyl(1.9, 1.9, 2.6, 12), warm, 0, 21.9, 0);
    add(new THREE.ConeGeometry(2.7, 2.4, 14), red, 0, 24.4, 0);
  } else if (kind === 'campanile') {
    const brick = new THREE.MeshStandardMaterial({ color: 0xb06a4a, roughness: 0.9 });
    add(box(5.4, 28, 5.4), brick, 0, 14, 0);
    add(box(6.4, 1.0, 6.4), stone, 0, 28.4, 0);
    add(box(5.8, 4.6, 5.8), stone, 0, 31.2, 0);
    for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      add(box(dx ? 0.4 : 2.4, 3.2, dz ? 0.4 : 2.4), darkStone, dx * 2.9, 31.2, dz * 2.9);
    }
    const spire = new THREE.ConeGeometry(4.6, 6.2, 4);
    add(spire, brick, 0, 36.6, 0, 0, Math.PI / 4, 0);
  } else if (kind === 'bridge') {
    add(box(22, 1.2, 7.5), stone, 0, 7.2, 0);
    add(new THREE.TorusGeometry(6.2, 1.4, 8, 20, Math.PI), darkStone, 0, 0.2, 0);
    for (const sx of [-1, 1]) add(box(3.2, 7.2, 8.4), darkStone, sx * 9.4, 3.6, 0);
    for (const sz of [-1, 1]) add(box(22, 1.0, 0.5), stone, 0, 8.3, sz * 3.5);
  } else if (kind === 'obelisk') {
    add(box(6.2, 1.6, 6.2), darkStone, 0, 0.8, 0);
    add(box(4.6, 2.2, 4.6), stone, 0, 2.7, 0);
    const shaft = new THREE.CylinderGeometry(0.5, 2.1, 24, 4);
    add(shaft, stone, 0, 15.8, 0, 0, Math.PI / 4, 0);
    add(new THREE.ConeGeometry(0.5, 2.2, 4), accent, 0, 28.9, 0, 0, Math.PI / 4, 0);
  } else if (kind === 'crane') {
    for (const sx of [-1, 1]) add(box(1.4, 18, 1.4), accent, sx * 6, 9, 0);
    add(box(30, 1.6, 1.8), metal, 0, 18.6, 0);
    add(box(15, 1.2, 1.6), metal, -7.5, 19.9, 0, 0, 0, 0.16);
    add(box(4.2, 3.6, 4.4), accent, -3.4, 16.4, 0);
    add(box(1.4, 12, 1.4), metal, 9.5, 12.4, 0);
    add(new THREE.SphereGeometry(0.55, 10, 8), warm, 9.5, 18.6, 0);
  } else if (kind === 'pagoda') {
    // Six-tier pagoda: stone podium, cream storeys framed in red timber, wide teal/green upturned
    // roofs and a gold finial — the silhouette landmark sitting on the ridge above the road.
    const red = new THREE.MeshStandardMaterial({ color: 0x9e2f2a, roughness: 0.72, metalness: 0.05 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xe9dcc2, roughness: 0.85, metalness: 0.02 });
    const roofTeal = new THREE.MeshStandardMaterial({ color: 0x1d7f78, roughness: 0.58, metalness: 0.14, envMapIntensity: 0.5 });
    const roofGreen = new THREE.MeshStandardMaterial({ color: 0x2c8f5a, roughness: 0.58, metalness: 0.14, envMapIntensity: 0.5 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xd9a83a, roughness: 0.3, metalness: 0.85, envMapIntensity: 1.1 });
    add(box(15.5, 1.2, 15.5), stone, 0, 0.6, 0);
    add(box(12.5, 1.0, 12.5), darkStone, 0, 1.7, 0);
    add(box(5.2, 0.9, 2.2), stone, 0, 0.45, 8.2);
    add(box(4.4, 0.7, 1.6), stone, 0, 1.0, 7.6);
    let py = 2.2;
    const tiers = 6;
    for (let t = 0; t < tiers; t++) {
      const w = 10.6 - t * 1.32;
      const h = 3.5 - t * 0.22;
      const roofMat = t % 2 === 0 ? roofTeal : roofGreen;
      add(box(w - 0.5, h, w - 0.5), cream, 0, py + h / 2, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        add(box(0.42, h, 0.42), red, sx * (w / 2 - 0.25), py + h / 2, sz * (w / 2 - 0.25));
      }
      for (const ax of [0, 1]) {
        for (const s of [-1, 1]) {
          const dx = ax ? 0 : s * (w / 2 - 0.2);
          const dz = ax ? s * (w / 2 - 0.2) : 0;
          add(box(ax ? w : 0.3, 0.32, ax ? 0.3 : w), red, dx, py + 0.16, dz);
          add(box(ax ? w : 0.3, 0.3, ax ? 0.3 : w), red, dx, py + h - 0.15, dz);
          // dark window / door opening in the middle of every facade
          add(box(ax ? w * 0.34 : 0.16, h * 0.5, ax ? 0.16 : w * 0.34), darkStone, dx + (ax ? 0 : s * 0.08), py + h * 0.52, dz + (ax ? s * 0.08 : 0));
        }
      }
      py += h;
      const rw = w + 3.4;
      const rh = 1.75;
      add(box(rw - 0.7, 0.26, rw - 0.7), red, 0, py + 0.13, 0);
      add(new THREE.ConeGeometry(rw * 0.72, rh, 4, 1), roofMat, 0, py + 0.26 + rh / 2, 0, 0, Math.PI / 4, 0);
      // upturned eave tips at the four corners
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        add(box(0.95, 0.22, 0.5), roofMat, sx * (rw * 0.5 - 0.15), py + 0.44, sz * (rw * 0.5 - 0.15), 0, Math.atan2(sx, sz), sx * 0.42);
      }
      py += rh * 0.8;
    }
    add(cyl(0.55, 0.78, 0.7, 10), gold, 0, py + 0.3, 0);
    add(cyl(0.22, 0.34, 2.2, 8), gold, 0, py + 1.7, 0);
    add(new THREE.SphereGeometry(0.42, 10, 8), gold, 0, py + 2.95, 0);
    add(new THREE.ConeGeometry(0.2, 2.0, 8), gold, 0, py + 4.1, 0);
  } else if (kind === 'tiki') {
    const wood = new THREE.MeshStandardMaterial({ color: 0x6e4a2c, roughness: 0.9 });
    add(box(3.6, 5.2, 3.2), wood, 0, 2.6, 0);
    add(box(3.0, 3.4, 2.8), wood, 0, 6.9, 0);
    for (const sx of [-0.75, 0.75]) add(box(0.55, 0.45, 0.3), warm, sx, 7.4, 1.42);
    add(box(1.5, 0.5, 0.3), darkStone, 0, 6.1, 1.42);
    add(new THREE.ConeGeometry(2.6, 2.4, 6), accent, 0, 9.8, 0);
    for (const sx of [-2.2, 2.2]) add(box(0.7, 4.2, 0.7), wood, sx, 2.1, 0);
  } else {
    // generic 'gate'-less fallback: stone cairn
    add(cyl(2.0, 3.0, 4, 10), stone, 0, 2, 0);
    add(cyl(1.2, 1.8, 3.4, 10), darkStone, 0, 5.6, 0);
    add(box(1.2, 2.6, 1.2), accent, 0, 8.6, 0);
  }
  void rng;
  return { group: g, kind };
}
