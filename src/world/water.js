// Real 3D ponds / basins / lagoons.
//
// Each water body is a self-contained mesh set laid into the terrain:
//   • basin floor  — a bowl below the waterline (pebble/sand → deep silt vertex colours)
//   • bank collar  — slope from the waterline up to a crest, then blended into the terrain
//                    height around it (so nothing floats and nothing pokes through the water)
//   • water sheet  — MeshStandardMaterial extended through onBeforeCompile with
//                      · four analytic wave trains (animated normals, real slope vectors)
//                      · depth-based absorption (shallow clear edges → deep tinted centre)
//                      · shoreline foam band driven by depth + moving wave crests
//                      · PBR sky / building reflections from scene.environment + Fresnel
//                      · standard fog, tone mapping and colour-space output kept intact
import * as THREE from 'three';
import { seededRandom } from './mapUtils.js';

function inject(src, anchor, code) {
  const i = src.indexOf(anchor);
  if (i < 0) return src;
  return src.slice(0, i + anchor.length) + '\n' + code + '\n' + src.slice(i + anchor.length);
}

const BANK_STYLES = {
  mud: { wet: [0.13, 0.11, 0.085], low: [0.27, 0.22, 0.155], top: [0.33, 0.29, 0.19], floorShallow: [0.34, 0.3, 0.2], floorDeep: [0.045, 0.085, 0.09], stone: 0.35 },
  sand: { wet: [0.3, 0.26, 0.19], low: [0.6, 0.53, 0.39], top: [0.7, 0.62, 0.46], floorShallow: [0.62, 0.54, 0.38], floorDeep: [0.05, 0.14, 0.18], stone: 0.18 },
  stone: { wet: [0.16, 0.16, 0.16], low: [0.42, 0.41, 0.39], top: [0.56, 0.54, 0.5], floorShallow: [0.36, 0.37, 0.36], floorDeep: [0.03, 0.06, 0.08], stone: 0.72 },
};

/**
 * Pick a flat, road-free spot for a pond from candidate positions (default: loop centroid + ring).
 * Returns { x, z, clearance, relief }.
 */
export function pickPondSpot({
  samples,
  halfWidth = 8,
  rx = 12,
  rz = 9,
  terrainHeight = null,
  ring = 28,
  candidates = null,
} = {}) {
  const N = samples.length;
  let cx = 0;
  let cz = 0;
  for (const s of samples) { cx += s.pos.x; cz += s.pos.z; }
  if (N) { cx /= N; cz /= N; }
  const list = [];
  if (candidates && candidates.length) {
    for (const c of candidates) list.push([c[0], c[1]]);
  } else {
    list.push([cx, cz]);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + 0.37;
      list.push([cx + Math.cos(a) * ring, cz + Math.sin(a) * ring]);
      list.push([cx + Math.cos(a + 0.31) * ring * 0.5, cz + Math.sin(a + 0.31) * ring * 0.5]);
    }
  }
  const outerR = Math.max(rx, rz) * 1.36;
  let best = null;
  for (const [x, z] of list) {
    let roadD = Infinity;
    for (let i = 0; i < N; i++) {
      const p = samples[i].pos;
      const dx = p.x - x;
      const dz = p.z - z;
      const d = dx * dx + dz * dz;
      if (d < roadD) roadD = d;
    }
    roadD = Math.sqrt(roadD);
    const clear = roadD - outerR - halfWidth - 10;
    let relief = 0;
    if (terrainHeight) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k < 18; k++) {
        const a = (k / 18) * Math.PI * 2;
        const f = (k % 3 === 0) ? 1.0 : 0.62;
        const y = terrainHeight(x + Math.cos(a) * rx * f, z + Math.sin(a) * rz * f);
        if (Number.isFinite(y)) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
      }
      relief = Number.isFinite(lo) ? hi - lo : 0;
    }
    const score = clear >= 0 ? relief - Math.min(clear, 48) * 0.035 : 400 + (1000 - clear) + relief * 2;
    if (!best || score < best.score) best = { x, z, score, clearance: clear, relief };
  }
  return best || { x: cx, z: cz, clearance: -999, relief: 0 };
}

/**
 * Pure footprint test for a pond (same organic outline as createPond, driven by the same seed).
 * Usable before the pond mesh exists, e.g. to keep trees, rocks or buildings out of the water.
 */
export function makePondContains({ x, z, rx, rz, rot, seed = 9001 } = {}) {
  const rand = seededRandom(seed);
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const p4 = rand() * Math.PI * 2;
  const cosR2 = Math.cos(-rot);
  const sinR2 = Math.sin(-rot);
  const invRx = 1 / rx;
  const invRz = 1 / rz;
  return (wx, wz, margin = 0) => {
    const dx = wx - x;
    const dz = wz - z;
    const lx = dx * cosR2 + dz * sinR2;
    const lz = -dx * sinR2 + dz * cosR2;
    const a = Math.atan2(lz * rz, lx * rx);
    const o = 1 + 0.075 * Math.sin(a * 2 + p1) + 0.05 * Math.sin(a * 3 + p2) + 0.03 * Math.sin(a * 5 + p3) + 0.018 * Math.sin(a * 8 + p4);
    const grow = (Math.max(rx, rz) + margin) / Math.max(rx, rz);
    const ux = (lx * invRx) / (o * grow);
    const uz = (lz * invRz) / (o * grow);
    return ux * ux + uz * uz <= 1;
  };
}

/** Outer bank collar + skirt radius, as a multiple of rx/rz. */
export const POND_OUTER = 1.42;

/**
 * Pick a spot RIGHT ALONGSIDE the road for a pond. The long axis (rx) follows the road tangent and
 * the short axis (rz) reaches sideways, so the outer bank collar ends `gap` metres beyond the road
 * edge (halfWidth) and the waterline sits ~gap + 0.5·rz beyond the tarmac — close enough to be the
 * hero of the view from the driving camera. Every other part of the loop must stay clear of the
 * padded pond footprint, and straight, flat-elevation stretches are preferred.
 * Returns { x, z, rot, rx, rz, side, idx, roadY, gap, clearance }.
 */
export function pickRoadsidePond({
  samples,
  halfWidth = 8,
  rx = 12,
  rz = 8.5,
  side = 0,
  gap = 5,
  from = 0.04,
  to = 0.96,
  avoid = null,
} = {}) {
  const N = samples.length;
  if (!N) return { x: 0, z: 0, rot: 0, rx, rz, side: 1, idx: 0, roadY: 0, gap, clearance: -999 };
  const ds = Math.max(0.5, N > 1 ? Math.abs((samples[1].dist ?? 3) - (samples[0].dist ?? 0)) || 3 : 3);
  const j = Math.max(1, Math.round(rx / ds));
  const sideList = side ? [side] : [-1, 1];
  let best = null;
  for (let i = 0; i < N; i++) {
    // scan only the requested arc window (samples cover the whole loop, index order = along track)
    const t01 = i / N;
    if (t01 < from || t01 > to) continue;
    const s = samples[i];
    if (avoid && avoid(s.pos.x, s.pos.z, s)) continue;
    const tx = s.tangent.x;
    const tz = s.tangent.z;
    // local +X = road tangent, local +Z = road right
    const rot = Math.atan2(-tz, tx);
    const cxr = Math.cos(rot);
    const sxr = Math.sin(rot);
    // how much the road bends across the pond's length (0 = straight)
    const sa = samples[(i + j) % N];
    const sb = samples[(i - j + N) % N];
    const curl = 1 - Math.max(-1, Math.min(1, sa.tangent.x * sb.tangent.x + sa.tangent.z * sb.tangent.z));
    let dy = 0;
    for (let k = -j; k <= j; k += j) dy = Math.max(dy, Math.abs(samples[(i + k + N) % N].pos.y - s.pos.y));
    for (const sd of sideList) {
      const lat = halfWidth + gap + rz * POND_OUTER;
      const x = s.pos.x + s.right.x * sd * lat;
      const z = s.pos.z + s.right.z * sd * lat;
      // Clearance of the whole loop from the pond's padded footprint box (pond-local space)
      let clearance = Infinity;
      const padX = rx * POND_OUTER + halfWidth + gap + 1.5;
      const padZ = rz * POND_OUTER + halfWidth + gap + 1.5;
      for (let k = 0; k < N; k++) {
        const q = samples[k].pos;
        const dx = q.x - x;
        const dz = q.z - z;
        const lx = Math.abs(dx * cxr - dz * sxr);
        const lz = Math.abs(dx * sxr + dz * cxr);
        const c = Math.max(lx - padX, lz - padZ);
        if (c < clearance) clearance = c;
      }
      if (clearance < 0) continue;
      const score = -Math.min(clearance, 24) * 0.35 + curl * 55 + dy * 1.4;
      if (!best || score < best.score) {
        best = { x, z, rot, rx, rz, side: sd, idx: i, roadY: s.pos.y, gap, clearance, score };
      }
    }
  }
  if (!best) {
    // fallback: the first sample, pond pushed out generously
    const s = samples[0];
    const sd = side || 1;
    const lat = halfWidth + gap + rz * POND_OUTER;
    return { x: s.pos.x + s.right.x * sd * lat, z: s.pos.z + s.right.z * sd * lat, rot: Math.atan2(-s.tangent.z, s.tangent.x), rx, rz, side: sd, idx: 0, roadY: s.pos.y, gap, clearance: 0 };
  }
  return best;
}

/**
 * Carve a level shelf into a terrain function so a pond sits in a real basin beside the road.
 * Inside the outer bank (e ≤ inner) the ground is flat at `targetY`; away from the road the shelf
 * blends smoothly back to the natural hillside (to `outer`), while toward the road (the pond's
 * `side` tells where the tarmac is) it blends back over a much shorter distance so the natural
 * verge is restored before the shoulder starts.
 */
export function carveTerrain(baseHeight, {
  x, z, rot, rx, rz, targetY, side = 1, inner = POND_OUTER, outer = 2.08, roadGap = 5,
} = {}) {
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const invRx = 1 / rx;
  const invRz = 1 / rz;
  // local +Z = road right when rot = atan2(-tz, tx); a pond on the `side` sits toward that side,
  // so the road is in local -side·z direction from the pond centre.
  const roadOuter = inner + Math.max(0.06, roadGap / rz);
  return (wx, wz) => {
    const base = baseHeight(wx, wz);
    if (!Number.isFinite(base)) return base;
    const dx = wx - x;
    const dz = wz - z;
    const lx = dx * cosR - dz * sinR;
    const lz = dx * sinR + dz * cosR;
    const e = Math.hypot(lx * invRx, lz * invRz);
    const towardRoad = (side > 0 ? -lz : lz) > 0;
    const o = towardRoad ? roadOuter : outer;
    if (e >= o) return base;
    const t = Math.max(0, Math.min(1, (e - inner) / Math.max(1e-4, o - inner)));
    const s = t * t * (3 - 2 * t);
    return targetY + (base - targetY) * s;
  };
}

/**
 * Scatter callback for addGrassField: emits tuft positions on and just behind a pond's bank collar
 * (between the wet waterline and the surrounding ground), so pond banks grow real 3D grass.
 */
export function pondBankScatter(pond, terrainHeight, { from = 1.0, to = 1.5, power = 1.25 } = {}) {
  const c = Math.cos(pond.rot);
  const s = Math.sin(pond.rot);
  return (emit, rng, count) => {
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const f = from + Math.pow(rng(), power) * (to - from);
      const lx = Math.cos(a) * pond.rx * f;
      const lz = Math.sin(a) * pond.rz * f;
      const x = pond.x + lx * c + lz * s;
      const z = pond.z - lx * s + lz * c;
      if (pond.contains(x, z, 0.3)) continue;
      const ty = terrainHeight ? terrainHeight(x, z) : pond.waterY;
      const base = Number.isFinite(ty) ? ty : pond.waterY;
      // On the collar itself (waterline → crest at ~1.065 → outer ring at ~1.19) the blades ride
      // the bank profile; beyond the outer ring they grow from the carved shelf / natural ground.
      let y = base;
      if (f < 1.19) {
        const crestY = pond.bankTop + 0.02;
        const shelfY = Math.max(base, pond.waterY - 0.02);
        const t = Math.max(0, Math.min(1, (f - 1.065) / (1.19 - 1.065)));
        y = f <= 1.065 ? crestY : crestY + (shelfY - crestY) * t;
      }
      emit(x, y, z, 0.72 + rng() * 0.62);
    }
  };
}

/**
 * Cap mirror-bright environment reflections and sun glints on a water material so grazing-angle
 * reflections of the HDR sky/sun can never clip to pure white (which bloom would then smear into a
 * full-screen flashbang). Works standalone and on materials that already have an onBeforeCompile.
 * @param {THREE.Material} mat
 * @param {object} [opts]
 * @param {number[]} [opts.refl] max linear RGB of the reflected sky/environment
 * @param {number[]} [opts.spec] max linear RGB of the direct sun glint
 */
export function clampWaterGlare(mat, {
  refl = [0.18, 0.25, 0.31],
  spec = [0.95, 0.95, 0.9],
  cacheKey = 'water-glare-v1',
} = {}) {
  const uReflCap = { value: new THREE.Vector3().fromArray(refl) };
  const uSpecCap = { value: new THREE.Vector3().fromArray(spec) };
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prev && prev !== noopCompile) prev(shader, renderer);
    shader.uniforms.uReflCap = uReflCap;
    shader.uniforms.uSpecCap = uSpecCap;
    shader.fragmentShader = inject(shader.fragmentShader, '#include <common>', /* glsl */`
      uniform vec3 uReflCap;
      uniform vec3 uSpecCap;
    `);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <lights_fragment_end>', /* glsl */`
      // Mirror reflections of the bright sky/sun and specular glints are capped in linear HDR so
      // the water keeps its blue-green body colour instead of clipping to white.
      reflectedLight.indirectSpecular = min( reflectedLight.indirectSpecular, uReflCap );
      reflectedLight.directSpecular = min( reflectedLight.directSpecular, uSpecCap );
    `);
  };
  mat.customProgramCacheKey = () => cacheKey;
  return mat;
}
const noopCompile = function () {};

/** Shared PBR water material with analytic wave normals, depth absorption and shoreline foam. */
export function createWaterMaterial({
  shallow = [0.16, 0.36, 0.36],
  deep = [0.02, 0.1, 0.16],
  foam = [0.82, 0.88, 0.9],
  roughness = 0.12,
  envMapIntensity = 1.0,
  reflCap = [0.18, 0.25, 0.31],
  specCap = [0.95, 0.95, 0.9],
  alphaShallow = 0.62,
  alphaDeep = 0.95,
  waveScale = 0.34,
  waveAmp = 0.24,
  foamWidth = 0.2,
  foamStrength = 1.0,
  timeUniform = { value: 0 },
} = {}) {
  const uniforms = {
    uTime: timeUniform,
    uShallow: { value: new THREE.Color().fromArray(shallow) },
    uDeep: { value: new THREE.Color().fromArray(deep) },
    uFoamCol: { value: new THREE.Color().fromArray(foam) },
    uAlphaShallow: { value: alphaShallow },
    uAlphaDeep: { value: alphaDeep },
    uWaveScale: { value: waveScale },
    uWaveAmp: { value: waveAmp },
    uFoamWidth: { value: foamWidth },
    uFoamStrength: { value: foamStrength },
    uReflCap: { value: new THREE.Vector3().fromArray(reflCap) },
    uSpecCap: { value: new THREE.Vector3().fromArray(specCap) },
  };

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness,
    metalness: 0.0,
    envMapIntensity,
    transparent: true,
    opacity: alphaDeep,
    depthWrite: false,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = inject(shader.vertexShader, '#include <common>', /* glsl */`
      attribute float aDepth;
      varying float vDepthW;
      varying vec3 vWPos;
    `);
    shader.vertexShader = inject(shader.vertexShader, '#include <begin_vertex>', /* glsl */`
      {
        vec4 wPos4 = modelMatrix * vec4( transformed, 1.0 );
        vWPos = wPos4.xyz;
        vDepthW = aDepth;
      }
    `);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <common>', /* glsl */`
      uniform float uTime;
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      uniform vec3 uFoamCol;
      uniform float uAlphaShallow;
      uniform float uAlphaDeep;
      uniform float uWaveScale;
      uniform float uWaveAmp;
      uniform float uFoamWidth;
      uniform float uFoamStrength;
      uniform vec3 uReflCap;
      uniform vec3 uSpecCap;
      varying float vDepthW;
      varying vec3 vWPos;
      vec2 pondSlope(vec2 p, float t) {
        vec2 sl = vec2(0.0);
        sl += vec2(0.82, 0.57) * cos(dot(p, vec2(0.82, 0.57)) * 2.3 + t * 1.25) * 0.55;
        sl += vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 3.7 + t * 1.7) * 0.36;
        sl += vec2(0.96, -0.28) * cos(dot(p, vec2(0.96, -0.28)) * 6.1 - t * 2.2) * 0.24;
        sl += vec2(-0.2, -0.98) * cos(dot(p, vec2(-0.2, -0.98)) * 9.3 + t * 2.8) * 0.15;
        sl -= vec2(0.35, 0.94) * sin(dot(p, vec2(0.35, 0.94)) * 1.1 + t * 0.7) * 0.35;
        return sl;
      }
    `);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <color_fragment>', /* glsl */`
      float wDeep = smoothstep(0.03, 0.72, vDepthW);
      float wShore = 1.0 - smoothstep(0.0, uFoamWidth, vDepthW);
      float wCrest = 0.5 + 0.5 * sin(vWPos.x * 1.9 + vWPos.z * 1.4 + uTime * 2.0) * sin(vWPos.z * 2.3 - uTime * 1.4 + vWPos.x * 0.4);
      float wFoam = clamp((wShore * (0.55 + 0.7 * wCrest) + wShore * wShore * 0.35) * uFoamStrength, 0.0, 1.0);
      wFoam = smoothstep(0.42, 0.92, wFoam);
      diffuseColor.rgb = mix( mix(uShallow, uDeep, wDeep), uFoamCol, wFoam );
      diffuseColor.a = mix( uAlphaShallow, uAlphaDeep, max(wDeep, wFoam) );
    `);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <roughnessmap_fragment>', /* glsl */`
      roughnessFactor = mix( roughnessFactor, 0.62, wFoam );
    `);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <normal_fragment_maps>', /* glsl */`
      {
        vec2 wp = vWPos.xz * uWaveScale;
        vec2 sl = pondSlope(wp, uTime) * uWaveAmp * (1.0 - 0.65 * wFoam);
        vec3 wn = normalize(vec3(-sl.x, 1.0, -sl.y));
        normal = normalize( ( viewMatrix * vec4( wn, 0.0 ) ).xyz );
      }
    `);
    // Grazing-angle sky reflections are the brightest thing in a sunlit scene; cap them (and the
    // sun glints) in linear HDR so the pond stays teal/blue water and never clips to white.
    shader.fragmentShader = inject(shader.fragmentShader, '#include <lights_fragment_end>', /* glsl */`
      reflectedLight.indirectSpecular = min( reflectedLight.indirectSpecular, uReflCap );
      reflectedLight.directSpecular = min( reflectedLight.directSpecular, uSpecCap );
    `);
  };
  mat.customProgramCacheKey = () => 'pond-water-v2';
  return { mat, uniforms };
}

function setColors(geo, colors) {
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
}

function mix3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Build a recessed pond with banks, basin floor, stones and animated PBR water.
 * @param {THREE.Object3D} parent
 * @param {object} opts
 * @param {number} opts.x world centre x
 * @param {number} opts.z world centre z
 * @param {number} opts.rx half-width along local x (before rotation)
 * @param {number} opts.rz half-depth along local z
 * @param {number} [opts.rot] rotation around Y (radians)
 * @param {(x:number,z:number)=>number} [opts.terrainHeight] terrain sampler (outer bank follows it)
 * @param {number} [opts.flatBaseY] when set, the surrounding ground is a flat slab at this height
 * @param {number} [opts.depth=2.6] basin depth below the waterline
 * @param {number} [opts.bankRise=0.22] bank crest height above the waterline
 * @param {string} [opts.style='mud'] 'mud' | 'sand' | 'stone'
 */
export function createPond(parent, {
  x = 0,
  z = 0,
  rx = 12,
  rz = 9,
  rot = 0,
  terrainHeight = null,
  flatBaseY = null,
  depth = 2.6,
  bankRise = 0.22,
  style = 'mud',
  seed = 9001,
  stones = 18,
  shallow = [0.16, 0.36, 0.36],
  deep = [0.02, 0.1, 0.16],
  foam = [0.9, 0.95, 0.96],
  roughness = 0.06,
  envMapIntensity = 1.6,
  alphaShallow = 0.6,
  alphaDeep = 0.95,
  waveScale = 0.34,
  waveAmp = 0.24,
  name = 'pond',
} = {}) {
  const rand = seededRandom(seed);
  const pal = BANK_STYLES[style] || BANK_STYLES.mud;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  // local (lx, lz) → world
  const toWorld = (lx, lz) => ({ x: x + lx * cosR + lz * sinR, z: z - lx * sinR + lz * cosR });
  const groundAt = (wx, wz) => {
    if (flatBaseY != null) return flatBaseY;
    if (terrainHeight) {
      const y = terrainHeight(wx, wz);
      if (Number.isFinite(y)) return y;
    }
    return 0;
  };

  // Organic outline (same radius factor for water edge and bank rings so they line up exactly)
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const p4 = rand() * Math.PI * 2;
  const outline = (a) => 1 + 0.075 * Math.sin(a * 2 + p1) + 0.05 * Math.sin(a * 3 + p2) + 0.03 * Math.sin(a * 5 + p3) + 0.018 * Math.sin(a * 8 + p4);
  const SEG = 72;
  const WATER_F = 0.9;
  const px = (rFrac, a) => Math.cos(a) * outline(a) * rx * rFrac;
  const pz = (rFrac, a) => Math.sin(a) * outline(a) * rz * rFrac;

  // ---- water level: above every terrain sample inside the water so terrain can never poke through ----
  let maxInner = -Infinity;
  let minInner = Infinity;
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2;
    for (const f of [0, 0.45, 0.8]) {
      const q = toWorld(px(WATER_F * f, a), pz(WATER_F * f, a));
      const y = groundAt(q.x, q.z);
      if (y > maxInner) maxInner = y;
      if (y < minInner) minInner = y;
    }
  }
  const waterY = (Number.isFinite(maxInner) ? maxInner : 0) + 0.03;

  const root = new THREE.Group();
  root.name = name;
  root.position.set(x, 0, z);
  root.rotation.y = rot;

  // =====================================================================
  // Water sheet
  // =====================================================================
  const wRadii = [0.22, 0.48, 0.7, 0.86, 1.0];
  const wPos = [0, waterY, 0];
  const wDepthA = [1];
  const wIdx = [];
  for (let r = 0; r < wRadii.length; r++) {
    const f = wRadii[r] * WATER_F;
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      wPos.push(px(f, a), waterY, pz(f, a));
      wDepthA.push(1 - wRadii[r]);
    }
  }
  for (let i = 0; i < SEG; i++) {
    wIdx.push(0, 1 + ((i + 1) % SEG), 1 + i);
  }
  for (let r = 0; r < wRadii.length - 1; r++) {
    const a0 = 1 + r * SEG;
    const b0 = 1 + (r + 1) * SEG;
    for (let i = 0; i < SEG; i++) {
      const j = (i + 1) % SEG;
      wIdx.push(a0 + i, a0 + j, b0 + i, a0 + j, b0 + j, b0 + i);
    }
  }
  const waterGeo = new THREE.BufferGeometry();
  waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
  waterGeo.setAttribute('aDepth', new THREE.Float32BufferAttribute(wDepthA, 1));
  waterGeo.setIndex(wIdx);
  waterGeo.computeVertexNormals();
  const timeUniform = { value: 0 };
  const waterBuilt = createWaterMaterial({
    shallow, deep, foam, roughness, envMapIntensity, alphaShallow, alphaDeep, waveScale, waveAmp, timeUniform,
  });
  const waterMat = waterBuilt.mat;
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.name = `${name}-water`;
  water.renderOrder = 2;
  water.frustumCulled = false;
  root.add(water);

  // =====================================================================
  // Basin floor (visible through the clear shallow rim)
  // =====================================================================
  const fRadii = [0.24, 0.52, 0.78, 1.0];
  const fPos = [0, waterY - depth, 0];
  const fCol = [...pal.floorDeep];
  const fIdx = [];
  for (let r = 0; r < fRadii.length; r++) {
    const rr = fRadii[r];
    const f = rr * WATER_F;
    const drop = depth * (1 - Math.pow(rr, 2.3));
    const c = mix3(pal.floorShallow, pal.floorDeep, Math.pow(rr, 0.7));
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      fPos.push(px(f, a), waterY - drop, pz(f, a));
      fCol.push(c[0], c[1], c[2]);
    }
  }
  for (let i = 0; i < SEG; i++) fIdx.push(0, 1 + ((i + 1) % SEG), 1 + i);
  for (let r = 0; r < fRadii.length - 1; r++) {
    const a0 = 1 + r * SEG;
    const b0 = 1 + (r + 1) * SEG;
    for (let i = 0; i < SEG; i++) {
      const j = (i + 1) % SEG;
      fIdx.push(a0 + i, a0 + j, b0 + i, a0 + j, b0 + j, b0 + i);
    }
  }
  const floorGeo = new THREE.BufferGeometry();
  floorGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
  setColors(floorGeo, fCol);
  floorGeo.setIndex(fIdx);
  floorGeo.computeVertexNormals();
  const floorMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.25, side: THREE.FrontSide,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.name = `${name}-floor`;
  floor.receiveShadow = true;
  floor.frustumCulled = false;
  root.add(floor);

  // =====================================================================
  // Bank collar: under the waterline → waterline → crest → terrain blend → buried skirt
  // =====================================================================
  const bankRings = [
    { f: 0.892 * WATER_F + 0.0, kind: 'tuck' },
    { f: 1.0 * WATER_F, kind: 'waterline' },
    { f: 0.965, kind: 'low' },
    { f: 1.065, kind: 'crest' },
    { f: 1.19, kind: 'outer' },
    { f: 1.38, kind: 'skirt' },
  ];
  const bPos = [];
  const bCol = [];
  const bIdx = [];
  for (let r = 0; r < bankRings.length; r++) {
    const ring = bankRings[r];
    for (let i = 0; i <= SEG; i++) {
      const a = ((i % SEG) / SEG) * Math.PI * 2;
      const lx = px(ring.f, a);
      const lz = pz(ring.f, a);
      const q = toWorld(lx, lz);
      const outerY = groundAt(toWorld(px(1.19, a), pz(1.19, a)).x, toWorld(px(1.19, a), pz(1.19, a)).z) + 0.025;
      const crestY = Math.max(waterY + bankRise, outerY + 0.035);
      let y;
      let c;
      switch (ring.kind) {
        case 'tuck': y = waterY - 0.08; c = pal.wet; break;
        case 'waterline': y = waterY - 0.025; c = pal.wet; break;
        case 'low': y = waterY + (crestY - waterY) * 0.62; c = mix3(pal.wet, pal.low, 0.8); break;
        case 'crest': y = crestY + 0.01; c = pal.low; break;
        case 'outer': y = outerY; c = mix3(pal.low, pal.top, 0.55); break;
        default: y = groundAt(q.x, q.z) - 0.55; c = mix3(pal.top, [0.12, 0.12, 0.1], 0.55); break;
      }
      // subtle organic tone variation along the bank
      const jitter = 0.92 + 0.16 * (0.5 + 0.5 * Math.sin(a * 7 + r * 1.7 + p1));
      bPos.push(lx, y, lz);
      bCol.push(c[0] * jitter, c[1] * jitter, c[2] * jitter);
    }
  }
  const cols = SEG + 1;
  for (let r = 0; r < bankRings.length - 1; r++) {
    for (let i = 0; i < SEG; i++) {
      const a = r * cols + i;
      const b = (r + 1) * cols + i;
      const c = r * cols + i + 1;
      const d = (r + 1) * cols + i + 1;
      // ring radii increase outward → normal must point up: (a, c, b)
      bIdx.push(a, c, b, b, c, d);
    }
  }
  const bankGeo = new THREE.BufferGeometry();
  bankGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
  setColors(bankGeo, bCol);
  bankGeo.setIndex(bIdx);
  bankGeo.computeVertexNormals();
  const bankMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.3, side: THREE.DoubleSide,
  });
  const bank = new THREE.Mesh(bankGeo, bankMat);
  bank.name = `${name}-bank`;
  bank.receiveShadow = true;
  bank.frustumCulled = false;
  root.add(bank);

  // =====================================================================
  // Shore stones (instanced, flat-shaded) resting on the bank collar
  // =====================================================================
  let stonesMesh = null;
  let stoneGeo = null;
  let stoneMat = null;
  if (stones > 0) {
    stoneGeo = new THREE.IcosahedronGeometry(1, 0);
    stoneMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.02, flatShading: true, envMapIntensity: 0.4 });
    stonesMesh = new THREE.InstancedMesh(stoneGeo, stoneMat, stones);
    stonesMesh.name = `${name}-stones`;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const col = new THREE.Color();
    const warm = style === 'sand' ? [0.62, 0.56, 0.44] : [0.5, 0.49, 0.46];
    for (let k = 0; k < stones; k++) {
      const a = (k / stones) * Math.PI * 2 + (rand() - 0.5) * 0.5;
      const f = 0.99 + rand() * 0.13;
      const lx = px(f, a);
      const lz = pz(f, a);
      const sc = (0.22 + rand() * 0.5) * (0.8 + Math.min(rx, rz) * 0.03);
      const y = waterY + bankRise * (0.35 + rand() * 0.45) + sc * 0.18;
      e.set(rand() * 0.6, rand() * Math.PI * 2, rand() * 0.6);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(lx, y, lz), q, new THREE.Vector3(sc * (0.9 + rand() * 0.5), sc * (0.5 + rand() * 0.3), sc * (0.9 + rand() * 0.5)));
      stonesMesh.setMatrixAt(k, m);
      const v = 0.75 + rand() * 0.4;
      col.setRGB(warm[0] * v, warm[1] * v, warm[2] * v);
      stonesMesh.setColorAt(k, col);
    }
    stonesMesh.instanceMatrix.needsUpdate = true;
    if (stonesMesh.instanceColor) stonesMesh.instanceColor.needsUpdate = true;
    stonesMesh.castShadow = true;
    stonesMesh.receiveShadow = true;
    stonesMesh.frustumCulled = false;
    root.add(stonesMesh);
  }

  parent.add(root);

  // Same outline + phase as `outline(a)` above (both start from seededRandom(seed))
  const contains = makePondContains({ x, z, rx, rz, rot, seed });

  return {
    root,
    x,
    z,
    rx,
    rz,
    rot,
    waterY,
    bankTop: waterY + bankRise,
    water,
    contains,
    update(time) { timeUniform.value = time; },
    dispose() {
      if (root.parent) root.parent.remove(root);
      waterGeo.dispose();
      floorGeo.dispose();
      bankGeo.dispose();
      waterMat.dispose();
      floorMat.dispose();
      bankMat.dispose();
      if (stoneGeo) stoneGeo.dispose();
      if (stoneMat) stoneMat.dispose();
    },
  };
}
