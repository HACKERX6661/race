// Roadside set-dressing shared by generated and handcrafted maps:
//   addChevronBoards  – bright teal/green arrow sign boards along the outside of every bend
//   addRockSpires     – tall weathered rock pillars on the far hillsides (landmark silhouettes)
//   addFlowerStrips   – small wildflower beds hugging the shoulders (delegates to foliage.js)
import * as THREE from 'three';
import { mergeParts, addInstances } from './mapKit.js';
import { seededRandom } from './mapUtils.js';
import { addWildflowers } from './foliage.js';

let _boardGeo = null;
let _postGeo = null;
let _spireGeo = null;

/** Backing panel of an arrow board (dark, slightly rounded corners not needed at speed). */
function buildBoardGeo() {
  if (_boardGeo) return _boardGeo;
  _boardGeo = new THREE.BoxGeometry(1.34, 1.02, 0.09);
  return _boardGeo;
}

function buildPostGeo() {
  if (_postGeo) return _postGeo;
  const g = new THREE.BoxGeometry(0.15, 1.62, 0.15);
  g.translate(0, 0.81, 0);
  _postGeo = g;
  return g;
}

/** Craggy pillar geometry (unit height, base radius 1), reused for every spire via instancing. */
function buildSpireGeo() {
  if (_spireGeo) return _spireGeo;
  const g = new THREE.CylinderGeometry(0.42, 1.0, 1, 7, 6, false);
  g.translate(0, 0.5, 0);
  const pos = g.attributes.position;
  // Horizontal strata ledges + irregular outline, identical around the seam column (j = 0 / 7)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const knot = Math.sin(a * 3 + y * 9.0) * 0.12 + Math.sin(a * 5 - y * 17.0) * 0.07;
    const ledge = 1 + 0.16 * Math.sin(y * 21.0 + a * 0.5);
    const r = Math.hypot(x, z);
    if (r > 1e-4) {
      const k = (r + knot * 0.35) * ledge / r;
      pos.setX(i, x * k);
      pos.setZ(i, z * k);
    }
    // subtle lean / twist of the stacks
    pos.setX(i, pos.getX(i) + Math.sin(y * 3.1) * 0.07);
    pos.setZ(i, pos.getZ(i) + Math.cos(y * 2.3) * 0.05);
  }
  g.computeVertexNormals();
  _spireGeo = g;
  return g;
}

/**
 * Chevron arrow boards on the outside of bends.
 * `samples` need pos / tangent / right / yaw (the standard route sample layout from mapUtils).
 * Returns the number of boards placed (0 when no bend is sharp enough).
 */
export function addChevronBoards(root, {
  samples,
  barrierLat = 9.0,
  terrainHeight = null,
  colors = [0x14e0c8, 0x52e36a, 0x18c9e6],
  spacing = 5,
  minTurn = 0.085,
  lateral = 2.05,
  scale = 1,
  isNight = false,
  gapSide = 0,
  gap = null,
  name = 'chevron-boards',
} = {}) {
  const N = samples ? samples.length : 0;
  if (N < 24) return 0;
  const look = 7;
  const boards = [];
  const posts = [];
  let nextI = 0;
  let ci = 0;
  for (let i = 4; i < N - 4; i += 2) {
    if (i < nextI) continue;
    const a = samples[i];
    const b = samples[(i + look) % N];
    // + = the road bends toward its right vector → the outside of the bend is the left side
    const cross = a.tangent.x * b.tangent.z - a.tangent.z * b.tangent.x;
    if (Math.abs(cross) < minTurn) continue;
    const side = cross > 0 ? -1 : 1;
    nextI = i + spacing;
    if (gap && side === gapSide && i >= gap.from - 1 && i <= gap.to + 1) continue;
    const lat = side * (barrierLat + lateral);
    const x = a.pos.x + a.right.x * lat;
    const z = a.pos.z + a.right.z * lat;
    let baseY = a.pos.y - 0.45;
    if (terrainHeight) {
      try {
        const ty = terrainHeight(x, z);
        if (Number.isFinite(ty)) baseY = Math.min(ty, a.pos.y + 0.25);
      } catch (err) { /* keep road-relative height */ }
    }
    const ry = a.yaw;
    const y = baseY + 1.36 * scale;
    boards.push({ x, y, z, ry, s: scale, color: colors[ci % colors.length] });
    for (const px of [-0.44, 0.44]) {
      const wx = x + Math.cos(ry) * px * scale;
      const wz = z - Math.sin(ry) * px * scale;
      posts.push({ x: wx, y: baseY - 0.25, z: wz, ry, sx: scale, sy: scale * 1.1, sz: scale });
    }
    ci++;
  }
  if (!boards.length) return 0;
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x0d1f22, roughness: 0.55, metalness: 0.35, envMapIntensity: 0.5,
  });
  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.32, metalness: 0.08,
    emissive: isNight ? 0x0c4f48 : 0x06231f, emissiveIntensity: isNight ? 1.3 : 0.7, envMapIntensity: 0.6,
  });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x59636b, roughness: 0.5, metalness: 0.6 });
  addInstances(root, buildBoardGeo(), panelMat, boards, { castShadow: true, name: `${name}-panels` });
  // Coloured chevrons sit a few centimetres proud of the dark panel (own instance colour each)
  addInstances(root, buildArrowGeo(), arrowMat, boards, { castShadow: false, name: `${name}-arrows` });
  addInstances(root, buildPostGeo(), postMat, posts, { castShadow: false, name: `${name}-posts` });
  return boards.length;
}

let _arrowGeo = null;
/** Just the two stacked chevrons (no panel), merged into one geometry. */
function buildArrowGeo() {
  if (_arrowGeo) return _arrowGeo;
  const arm = new THREE.BoxGeometry(0.19, 0.62, 0.07);
  const parts = [];
  for (const cy of [0.23, -0.125]) {
    for (const side of [-1, 1]) {
      parts.push({ geo: arm, pos: [side * 0.235, cy - 0.1, 0.075], rot: [0, 0, side * -0.72] });
    }
  }
  const merged = mergeParts(parts);
  arm.dispose();
  _arrowGeo = merged;
  return _arrowGeo;
}

/**
 * Tall rock spires / hoodoos on the hillsides away from the road. Picked from the terrain height
 * field so they always stand on solid ground; skipped on flat or flooded spots.
 */
export function addRockSpires(root, {
  samples,
  terrainHeight,
  halfWidth = 8,
  barrierLat = 9,
  count = 18,
  seed = 7331,
  colors = [0xc2ab8c, 0xa8947b, 0xd0b794, 0x978777],
  minRise = 2.2,
  accept = null,
  onItem = null,
  name = 'rock-spires',
} = {}) {
  const N = samples ? samples.length : 0;
  if (N < 8 || !terrainHeight) return 0;
  const rng = seededRandom(seed);
  const items = [];
  let guard = 0;
  while (items.length < count && guard++ < count * 14) {
    const s = samples[Math.floor(rng() * N)];
    const side = rng() < 0.5 ? -1 : 1;
    const lat = side * (barrierLat + 20 + rng() * 105);
    const x = s.pos.x + s.right.x * lat + (rng() - 0.5) * 14;
    const z = s.pos.z + s.right.z * lat + (rng() - 0.5) * 14;
    let ty;
    try { ty = terrainHeight(x, z); } catch (err) { break; }
    if (!Number.isFinite(ty) || ty - s.pos.y < minRise) continue;
    if (accept && !accept(x, z)) continue;
    // Keep clusters apart so the skyline reads as distinct pillars
    let clash = false;
    for (const it of items) {
      const dx = it.x - x, dz = it.z - z;
      if (dx * dx + dz * dz < 15 * 15) { clash = true; break; }
    }
    if (clash) continue;
    const h = 9 + rng() * 17;
    const w = 2.6 + rng() * 2.6 + h * 0.08;
    const col = colors[Math.floor(rng() * colors.length)];
    items.push({ x, y: ty - 1.2, z, ry: rng() * 6.28, sx: w, sy: h + 1.2, sz: w * (0.82 + rng() * 0.3), color: col });
    // A shorter companion needle beside some of the big ones
    if (rng() < 0.55) {
      const a = rng() * 6.28;
      const off = w * (1.5 + rng() * 0.9);
      const x2 = x + Math.cos(a) * off;
      const z2 = z + Math.sin(a) * off;
      let ty2 = null;
      try { ty2 = terrainHeight(x2, z2); } catch (err) { ty2 = null; }
      if (Number.isFinite(ty2)) {
        const h2 = h * (0.45 + rng() * 0.3);
        const w2 = w * (0.5 + rng() * 0.25);
        items.push({ x: x2, y: ty2 - 0.8, z: z2, ry: rng() * 6.28, sx: w2, sy: h2 + 0.8, sz: w2, color: col });
      }
    }
  }
  if (!items.length) return 0;
  if (onItem) { for (const it of items) { try { onItem(it); } catch { /* caller bookkeeping only */ } } }
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0.02, envMapIntensity: 0.35, flatShading: true });
  addInstances(root, buildSpireGeo(), mat, items, { castShadow: true, name });
  return items.length;
}

/** Wildflower beds along the shoulders (skipped silently when the field builder is unavailable). */
export function addFlowerStrips(root, opts = {}) {
  try {
    return addWildflowers(root, opts);
  } catch (err) {
    console.warn('[roadProps] flowers skipped', err);
    return { count: 0, update: () => {}, dispose: () => {} };
  }
}
