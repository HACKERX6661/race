// Shared scenery toolkit for the procedural route builders (Forest, Town, Coast).
// Every helper is defensive: nothing here throws for ordinary art choices, and all GPU
// resources live under the map root so `disposeObject(root)` frees them on a map switch.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seededRandom, disposeObject, buildRibbon, buildWall } from './mapUtils.js';
import { createPuddleField } from './puddles.js';

const _up = new THREE.Vector3(0, 1, 0);

// =====================================================================
// Sky
// =====================================================================

/**
 * Paint an equirectangular sky canvas from a compact description.
 * @param {object} o
 * @param {Array<[number,string]>} o.stops vertical gradient stops (0 top → 1 bottom)
 * @param {object} [o.sun] { x, y, r, core, mid } in 0..1 canvas coords + rgb strings
 * @param {object} [o.clouds] { count, seed, yMin, yMax, alpha, scale, tint, shade }
 * @param {object} [o.stars] { count, seed, maxY }
 * @param {object} [o.haze] { y, height, rgb, alpha }
 * @param {number} [o.w] @param {number} [o.h]
 */
export function makeSkyTexture({
  stops = [],
  sun = null,
  clouds = null,
  stars = null,
  haze = null,
  w = 2048,
  h = 1024,
} = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, 0, h);
  for (const [off, col] of stops) g.addColorStop(off, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  if (stars) {
    const rng = seededRandom(stars.seed || 7);
    for (let i = 0; i < (stars.count || 200); i++) {
      const x = rng() * w;
      const y = rng() * h * (stars.maxY || 0.4);
      const a = 0.25 + rng() * 0.6;
      ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
      const s = rng() > 0.85 ? 2 : 1.3;
      ctx.fillRect(x, y, s, s);
    }
  }

  if (sun) {
    const sx = w * sun.x;
    const sy = h * sun.y;
    const r = sun.r || 300;
    const sg = ctx.createRadialGradient(sx, sy, 8, sx, sy, r);
    sg.addColorStop(0, sun.core || 'rgba(255,250,235,0.98)');
    sg.addColorStop(0.12, sun.mid || 'rgba(255,236,195,0.55)');
    sg.addColorStop(0.5, 'rgba(255,226,180,0.14)');
    sg.addColorStop(1, 'rgba(255,226,180,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
  }

  if (clouds) {
    const rng = seededRandom(clouds.seed || 55123);
    const tint = clouds.tint || '255,255,255';
    const shade = clouds.shade || '150,170,196';
    const puff = (x, y, r, alpha, rgb) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1.9, 0.72);
      const pg = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
      pg.addColorStop(0, `rgba(${rgb},${alpha})`);
      pg.addColorStop(0.55, `rgba(${rgb},${alpha * 0.55})`);
      pg.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    const count = clouds.count || 36;
    const yMin = clouds.yMin ?? 0.12;
    const yMax = clouds.yMax ?? 0.42;
    const scale = clouds.scale || 1;
    const alpha = clouds.alpha ?? 0.55;
    for (let i = 0; i < count; i++) {
      const cx = rng() * w;
      const cy = h * (yMin + rng() * (yMax - yMin));
      const sc = (0.55 + rng() * 0.9) * scale;
      const puffs = 5 + Math.floor(rng() * 5);
      for (let k = 0; k < puffs; k++) {
        const px = cx + (rng() - 0.5) * 220 * sc;
        const py = cy + (rng() - 0.5) * 44 * sc;
        puff(px, py + 14 * sc, 62 * sc, alpha * 0.38, shade);
        puff(px, py, 58 * sc, alpha, tint);
      }
    }
  }

  if (haze) {
    const hy = h * haze.y;
    const hh = h * (haze.height || 0.16);
    const hz = ctx.createLinearGradient(0, hy, 0, hy + hh);
    hz.addColorStop(0, `rgba(${haze.rgb},0)`);
    hz.addColorStop(0.5, `rgba(${haze.rgb},${haze.alpha ?? 0.5})`);
    hz.addColorStop(1, `rgba(${haze.rgb},0)`);
    ctx.fillStyle = hz;
    ctx.fillRect(0, hy, w, hh);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Sky dome that follows the camera in XZ (so it never clips the far plane). */
export function addSky(root, tex, radius = 1500) {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 40, 20),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: true }),
  );
  sky.renderOrder = -10;
  root.add(sky);
  return sky;
}

export function followSky(sky, camera) {
  if (sky && camera) sky.position.set(camera.position.x, 0, camera.position.z);
}

// =====================================================================
// Lights
// =====================================================================

/**
 * Shadow-casting sun + the offset used to keep its shadow frustum centred on the player.
 * Returns { sun, offset, follow(playerPos) }.
 */
export function addSun(root, {
  color = 0xfff0d2,
  intensity = 3.2,
  offset = [58, 96, 46],
  mapSize = 2048,
  extent = 62,
  near = 10,
  far = 320,
  bias = -0.0004,
  normalBias = 0.035,
} = {}) {
  const sun = new THREE.DirectionalLight(color, intensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(mapSize, mapSize);
  const cam = sun.shadow.camera;
  cam.near = near;
  cam.far = far;
  cam.left = -extent;
  cam.right = extent;
  cam.top = extent;
  cam.bottom = -extent;
  sun.shadow.bias = bias;
  sun.shadow.normalBias = normalBias;
  root.add(sun);
  root.add(sun.target);
  const off = new THREE.Vector3(offset[0], offset[1], offset[2]);
  const tmp = new THREE.Vector3();
  return {
    sun,
    offset: off,
    follow(playerPos) {
      if (!playerPos) return;
      tmp.set(playerPos.x, 0, playerPos.z);
      sun.target.position.copy(tmp);
      sun.position.copy(tmp).add(off);
      sun.target.updateMatrixWorld();
    },
  };
}

// =====================================================================
// Terrain
// =====================================================================

/**
 * Displaced ground plane. `heightAt(x, z)` decides the elevation; the mesh is built with
 * world-space XZ so neighbouring helpers can reuse the same function for prop placement.
 */
export function buildTerrain({
  minX,
  maxX,
  minZ,
  maxZ,
  segs = 96,
  heightAt,
  tex = null,
  color = 0xffffff,
  roughness = 0.96,
  metalness = 0.0,
  envMapIntensity = 0.3,
  bumpScale = 0.5,
  uvScale = 26,
}) {
  const geo = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx;
    const z = pos.getZ(i) + cz;
    pos.setX(i, x);
    pos.setZ(i, z);
    pos.setY(i, heightAt(x, z));
    uv.setXY(i, (x - minX) / uvScale, (z - minZ) / uvScale);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color,
    map: tex && tex.map ? tex.map : null,
    roughnessMap: tex && tex.roughnessMap ? tex.roughnessMap : null,
    bumpMap: tex && tex.bumpMap ? tex.bumpMap : null,
    bumpScale,
    roughness,
    metalness,
    envMapIntensity,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** Bounding box of the route samples with padding. */
export function routeBounds(samples, pad = 280) {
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
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
}

/** Nearest route sample to a world XZ point (brute force, build-time only). */
export function nearestSample(samples, x, z) {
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
  return { sample: samples[best], dist: Math.sqrt(bestD), index: best };
}

// =====================================================================
// Ribbons (roads, shoulders, sidewalks, curbs, barriers)
// =====================================================================

/** Add a spline-following ribbon mesh to `root` and return it. */
export function addRibbon(root, samples, material, opts = {}) {
  const geoOpts = { ...opts };
  delete geoOpts.castShadow;
  delete geoOpts.receiveShadow;
  const mesh = new THREE.Mesh(buildRibbonSafe(samples, geoOpts), material);
  mesh.receiveShadow = opts.receiveShadow !== false;
  mesh.castShadow = !!opts.castShadow;
  root.add(mesh);
  return mesh;
}

/** Add a vertical spline-following wall (guardrail, barrier, quay wall). */
export function addWall(root, samples, material, opts = {}) {
  const geoOpts = { ...opts };
  delete geoOpts.castShadow;
  delete geoOpts.receiveShadow;
  const mesh = new THREE.Mesh(buildWallSafe(samples, geoOpts), material);
  mesh.receiveShadow = opts.receiveShadow !== false;
  mesh.castShadow = !!opts.castShadow;
  root.add(mesh);
  return mesh;
}

function buildRibbonSafe(samples, opts) {
  try {
    return buildRibbon(samples, opts);
  } catch (err) {
    console.warn('[mapKit] ribbon failed, using flat fallback', err);
    return new THREE.BufferGeometry();
  }
}
function buildWallSafe(samples, opts) {
  try {
    return buildWall(samples, opts);
  } catch (err) {
    console.warn('[mapKit] wall failed, using flat fallback', err);
    return new THREE.BufferGeometry();
  }
}

/**
 * Tear a section out of a guardrail mesh built by addWall (see buildWall in mapUtils.js).
 * Every wall row is two vertices (bottom, top) in one position buffer; the rows for the samples
 * `fromSample..toSample` (inclusive, wrapping around the closed loop) are sunk below the ground
 * with a jagged, V-shaped profile so the gap reads as ripped metal. The original heights are kept
 * in mesh.userData.wallBase and the torn rows in mesh.userData.torn, so calling this again is
 * safe and a row never comes back up. Returns true when at least one new row was torn.
 */
export function breakWallSpan(mesh, n, fromSample, toSample, { closed = true, depth = 4.6 } = {}) {
  const geo = mesh && mesh.geometry;
  const pos = geo && geo.attributes && geo.attributes.position;
  if (!pos || !pos.array || !n || toSample < fromSample) return false;
  const rows = closed ? n + 1 : n;
  const ud = mesh.userData || (mesh.userData = {});
  if (!ud.wallBase || ud.wallBase.length !== pos.array.length) {
    ud.wallBase = Float32Array.from(pos.array);
    ud.torn = new Float32Array(n);
    ud.wallDirty = true;
  }
  const base = ud.wallBase;
  const torn = ud.torn;
  const arr = pos.array;
  const span = Math.max(1, toSample - fromSample);
  let any = false;
  for (let i = fromSample; i <= toSample; i++) {
    const k = ((i % n) + n) % n;
    if (k >= rows) continue;
    if (torn[k] >= 0.999) continue;
    const t = Math.min(0.96, Math.max(0.04, (i - fromSample) / span));
    // Jagged tear: deepest in the middle, shallow at the two ends, a little random raggedness
    const drop = depth * (0.28 + 0.72 * Math.sin(Math.PI * t)) * (0.86 + 0.28 * (((k * 2654435761) >>> 0) / 4294967296));
    torn[k] = 1;
    any = true;
    const rowList = closed && k === 0 ? [0, n] : [k];
    for (const r of rowList) {
      if (r >= rows) continue;
      const bi = (r * 2) * 3;
      arr[bi + 1] = base[bi + 1] - drop;          // bottom edge dives under the terrain
      arr[bi + 4] = base[bi + 4] - drop * 1.08;   // top edge follows, slightly further → flat folded-over scrap
    }
  }
  if (any) {
    pos.needsUpdate = true;
    if (typeof geo.computeBoundingSphere === 'function') geo.computeBoundingSphere();
    ud.wallDirty = true;
  }
  return any;
}

// =====================================================================
// Instancing
// =====================================================================

/**
 * One draw call for many copies of a geometry.
 * items: [{ x, y, z, ry?, sx?, sy?, sz?, color? }]
 */
export function addInstances(root, geo, mat, items, { castShadow = true, receiveShadow = false, name = '' } = {}) {
  if (!items || !items.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  if (name) mesh.name = name;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  let anyColor = false;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    q.setFromAxisAngle(_up, it.ry || 0);
    pos.set(it.x, it.y, it.z);
    const s = it.s ?? 1;
    scl.set(it.sx ?? s, it.sy ?? s, it.sz ?? s);
    m4.compose(pos, q, scl);
    mesh.setMatrixAt(i, m4);
    if (it.color !== undefined && it.color !== null) {
      anyColor = true;
      col.set(it.color);
      mesh.setColorAt(i, col);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (anyColor && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  if (mesh.computeBoundingSphere) {
    try { mesh.computeBoundingSphere(); } catch { /* older three */ }
  }
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  root.add(mesh);
  return mesh;
}

/** Merge scaled/translated copies of geometry primitives (for layered tree canopies). */
export function mergeParts(parts) {
  // parts: [{ geo, pos: [x,y,z], rot?: [x,y,z], scale?: [sx,sy,sz] }]
  let out = null;
  const list = [];
  for (const p of parts) {
    const g = p.geo.clone();
    if (p.scale) g.scale(p.scale[0], p.scale[1], p.scale[2]);
    if (p.rot) {
      g.rotateX(p.rot[0] || 0);
      g.rotateY(p.rot[1] || 0);
      g.rotateZ(p.rot[2] || 0);
    }
    if (p.pos) g.translate(p.pos[0], p.pos[1], p.pos[2]);
    list.push(g);
  }
  if (!list.length) return null;
  let merged = list[0];
  if (list.length > 1) {
    merged = mergeGeometriesSafe(list);
  }
  out = merged;
  return out;
}

function mergeGeometriesSafe(list) {
  try {
    const m = mergeGeometries(list, false);
    if (m) return m;
  } catch (err) {
    console.warn('[mapKit] merge failed, using first part only', err);
  }
  return list[0];
}

// =====================================================================
// Puddles
// =====================================================================

/** Try to build the reflective puddle field; a failure leaves the map fully playable. */
export function addPuddles(root, opts) {
  try {
    return createPuddleField(root, opts);
  } catch (err) {
    console.warn('[mapKit] puddles unavailable', err);
    return null;
  }
}

// =====================================================================
// Start line + gantry
// =====================================================================

export function makeCheckerTexture() {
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

/**
 * Start/finish gantry placed on samples[0], aligned with the road.
 * `span` = half distance between the posts, `roadHalf` = half width of the checker strip.
 */
export function addGantry(root, samples, {
  span = 10.2,
  height = 6.6,
  roadHalf = 7.6,
  postColor = 0x1f2733,
  accentColor = 0xff9f1c,
  accentEmissive = 0x3a1e00,
} = {}) {
  const s0 = samples[0];
  const gantry = new THREE.Group();
  gantry.position.copy(s0.pos);
  gantry.rotation.y = s0.yaw;
  root.add(gantry);

  const gantryMat = new THREE.MeshStandardMaterial({ color: postColor, roughness: 0.55, metalness: 0.5 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.45, metalness: 0.25, emissive: accentEmissive, emissiveIntensity: 0.6 });
  for (const lx of [-span, span]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, height, 0.5), gantryMat);
    post.position.set(lx, height / 2 - 0.05, 0);
    post.castShadow = true;
    gantry.add(post);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 1.2, 0.58, 0.68), gantryMat);
  beam.position.set(0, height - 0.25, 0);
  beam.castShadow = true;
  gantry.add(beam);
  const accent = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 1.4, 0.15, 0.74), accentMat);
  accent.position.set(0, height - 0.6, 0);
  gantry.add(accent);
  const checker = new THREE.Mesh(
    new THREE.PlaneGeometry(roadHalf * 2, 1.5),
    new THREE.MeshStandardMaterial({ map: makeCheckerTexture(), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  );
  checker.rotation.x = -Math.PI / 2;
  checker.position.y = 0.085;
  checker.receiveShadow = true;
  gantry.add(checker);
  return gantry;
}

// =====================================================================
// Teardown
// =====================================================================

/** Dispose puddles, remove the root from the scene and free all GPU resources under it. */
export function teardown(scene, root, puddles) {
  if (puddles) {
    try { puddles.dispose(); } catch { /* already gone */ }
  }
  scene.remove(root);
  try { disposeObject(root); } catch (err) { console.warn('[mapKit] dispose issue', err); }
  if (scene.fog) scene.fog = null;
  if (scene.environmentIntensity !== undefined) scene.environmentIntensity = 1;
}

// =====================================================================
// Road overlays (dashed lines, crosswalks, tyre tracks)
// =====================================================================

/** Repeating dashed-line texture: one dash per tile, `coverage` of the height painted. */
export function makeDashLineTexture({ color = '#f4f5f2', w = 32, h = 256, coverage = 0.52, inset = 4 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const dashH = Math.round(h * coverage);
  ctx.fillStyle = color;
  ctx.fillRect(inset, 0, w - inset * 2, dashH);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Zebra crossing overlay: bars repeat across the road width (U), full length along V. */
export function makeCrosswalkTexture({ bars = 9, color = '#f1efe6', w = 512, h = 128 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const step = w / bars;
  ctx.fillStyle = color;
  for (let i = 0; i < bars; i++) {
    ctx.fillRect(i * step + step * 0.2, 0, step * 0.6, h);
  }
  // Scuff the paint so it doesn't look freshly printed
  const rng = seededRandom(9191);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 140; i++) {
    ctx.fillStyle = `rgba(0,0,0,${(0.15 + rng() * 0.3).toFixed(2)})`;
    ctx.fillRect(rng() * w, rng() * h, 3 + rng() * 10, 2 + rng() * 5);
  }
  ctx.globalCompositeOperation = 'source-over';
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Soft-edged strip: opaque-ish tint in the middle, feathered to transparent at U edges. */
export function makeSoftStripTexture({ rgb = '18,20,26', alpha = 0.85, sparkle = 0, w = 128, h = 512 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, `rgba(${rgb},0)`);
  g.addColorStop(0.22, `rgba(${rgb},${alpha})`);
  g.addColorStop(0.78, `rgba(${rgb},${alpha})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  if (sparkle > 0) {
    const rng = seededRandom(4477);
    for (let i = 0; i < 260; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const edge = 1 - Math.abs(x / w - 0.5) * 2;
      ctx.fillStyle = `rgba(235,240,250,${(rng() * sparkle * edge).toFixed(3)})`;
      ctx.fillRect(x, y, 2 + rng() * 5, 2 + rng() * 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Lay a thin transparent overlay ribbon (dash line, crosswalk, tyre track) on the road. */
export function addRoadOverlay(root, samples, tex, { lateralMin, lateralMax, y = 0.085, crown = 0, uvV = 4, uvUStart = 0, uvUEnd = 1, length = 0, closed = true, opacity = 1, color = 0xffffff, roughness = 0.7, renderOrder = 1, blending = THREE.NormalBlending, depthWrite = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    color,
    transparent: true,
    opacity,
    roughness,
    metalness: 0.0,
    depthWrite,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    blending,
  });
  const geo = buildRibbonSafe(samples, { lateralMin, lateralMax, y, crown, lateralSegs: 2, uvV, uvUStart, uvUEnd, closed, length });
  const out = new THREE.Mesh(geo, mat);
  out.renderOrder = renderOrder;
  out.receiveShadow = false;
  root.add(out);
  return out;
}
