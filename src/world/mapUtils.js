// Shared spline sampling + ribbon geometry helpers used by both maps.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

/** Sample a closed curve into evenly spaced frames (position, tangent, right, distance). */
export function sampleCurve(curve, count) {
  const samples = [];
  const length = curve.getLength();
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const pos = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, UP);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    samples.push({ t, pos, tangent, right, dist: t * length, yaw: Math.atan2(tangent.x, tangent.z) });
  }
  return { samples, length };
}

/**
 * Horizontal ribbon following the spline (road surfaces, shoulders, curbs).
 * lateralMin/lateralMax are signed offsets from center along the right vector.
 */
export function buildRibbon(samples, {
  lateralMin = -8,
  lateralMax = 8,
  y = 0,
  crown = 0,
  edgeLift = 0,
  lateralSegs = 8,
  uvV = 24,
  uvUStart = 0,
  uvUEnd = 1,
  length = 0,
  closed = true,
  gap = null,
} = {}) {
  const n = samples.length;
  const cols = lateralSegs + 1;
  const rows = closed ? n + 1 : n;
  const vBase = closed ? 0 : samples[0].dist;
  const positions = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const indices = [];

  for (let i = 0; i < rows; i++) {
    const s = samples[i % n];
    let v;
    if (closed) v = (i === n ? samples[0].dist + length : s.dist) / uvV;
    else v = (s.dist - vBase) / uvV;
    for (let j = 0; j < cols; j++) {
      const f = j / lateralSegs;
      const lat = lateralMin + (lateralMax - lateralMin) * f;
      const arch = crown * (1 - Math.pow(2 * f - 1, 2));
      const lift = edgeLift * Math.pow(Math.abs(2 * f - 1), 2);
      const px = s.pos.x + s.right.x * lat;
      const pz = s.pos.z + s.right.z * lat;
      const py = s.pos.y + y + arch + lift;
      const vi = i * cols + j;
      positions[vi * 3] = px;
      positions[vi * 3 + 1] = py;
      positions[vi * 3 + 2] = pz;
      uvs[vi * 2] = uvUStart + (uvUEnd - uvUStart) * f;
      uvs[vi * 2 + 1] = v;
    }
  }

  for (let i = 0; i < rows - 1; i++) {
    if (gap && i >= gap.from && i < gap.to) continue; // open section (shortcut fork)
    for (let j = 0; j < lateralSegs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = i * cols + j + 1;
      const d = (i + 1) * cols + j + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Vertical wall ribbon following the spline (guardrails, concrete barriers, curbs walls).
 * The face is double-sided so winding is not critical.
 */
export function buildWall(samples, { lateral = 9.4, y0 = 0, y1 = 0.8, uvV = 6, length = 0, flare = 0, closed = true, gap = null } = {}) {
  const n = samples.length;
  const rows = closed ? n + 1 : n;
  const vBase = closed ? 0 : samples[0].dist;
  const positions = new Float32Array(rows * 2 * 3);
  const uvs = new Float32Array(rows * 2 * 2);
  const indices = [];

  for (let i = 0; i < rows; i++) {
    const s = samples[i % n];
    let v;
    if (closed) v = (i === n ? samples[0].dist + length : s.dist) / uvV;
    else v = (s.dist - vBase) / uvV;
    const lat = lateral + flare;
    const bx = s.pos.x + s.right.x * lat;
    const bz = s.pos.z + s.right.z * lat;
    const topX = s.pos.x + s.right.x * (lat - flare * 0.6);
    const topZ = s.pos.z + s.right.z * (lat - flare * 0.6);
    const bi = (i * 2) * 3;
    positions[bi] = bx;
    positions[bi + 1] = s.pos.y + y0;
    positions[bi + 2] = bz;
    positions[bi + 3] = topX;
    positions[bi + 4] = s.pos.y + y1;
    positions[bi + 5] = topZ;
    const ui = i * 4;
    uvs[ui] = 0;
    uvs[ui + 1] = v;
    uvs[ui + 2] = 1;
    uvs[ui + 3] = v;
  }

  for (let i = 0; i < rows - 1; i++) {
    // `gap` opens a section of the wall (used for the breakable shortcut fork)
    if (gap && i >= gap.from && i < gap.to) continue;
    const a = i * 2;
    const b = (i + 1) * 2;
    indices.push(a, a + 1, b, b, a + 1, b + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Dispose all geometries/materials/textures under an Object3D. */
export function disposeObject(root) {
  const seenGeo = new Set();
  const seenMat = new Set();
  const seenTex = new Set();
  root.traverse((o) => {
    if (o.geometry && !seenGeo.has(o.geometry)) {
      seenGeo.add(o.geometry);
      o.geometry.dispose();
    }
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (seenMat.has(m)) continue;
      seenMat.add(m);
      for (const k of ['map', 'roughnessMap', 'bumpMap', 'emissiveMap', 'normalMap', 'alphaMap']) {
        if (m[k] && !seenTex.has(m[k])) {
          seenTex.add(m[k]);
          if (m[k].userData && m[k].userData.keep) continue; // shared across maps — stays uploaded
          m[k].dispose();
        }
      }
      m.dispose();
    }
  });
}

/** Position helper: world point along a sample's frame. */
export function framePoint(sample, lateral = 0, y = 0) {
  return new THREE.Vector3(
    sample.pos.x + sample.right.x * lateral,
    sample.pos.y + y,
    sample.pos.z + sample.right.z * lateral,
  );
}
