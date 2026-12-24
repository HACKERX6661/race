// Realistic coconut/royal palm: a leaning, ringed trunk (vertex-coloured leaf scars, flared base,
// smooth green crownshaft) and a crown of arching pinnate fronds. Every frond is real geometry:
// a curved rib (rachis) with 40+ individual tapering leaflets swept forward and drooping under
// gravity, instead of flat triangle cones. Both geometries carry vertex colours so a single
// instanced material renders the whole palm grove.
import * as THREE from 'three';
import { seededRandom } from './mapUtils.js';

const TRUNK_H = 8.6;

/** Trunk centreline: gentle S-less lean away from vertical. Returns [x, z] at t (0 base → 1 top). */
function trunkOffset(t) {
  return [0.12 * t + 1.05 * t * t, 0.05 * t + 0.30 * t * t];
}

/** World position of the trunk top in trunk-local space (the crown is built around this point). */
export const PALM_TOP = (() => {
  const [x, z] = trunkOffset(1);
  return new THREE.Vector3(x, TRUNK_H, z);
})();

/**
 * Trunk mesh: tapered tube following the lean, with a flared root boss, raised leaf-scar rings
 * and a smooth green-brown crownshaft just below the crown.
 */
export function createPalmTrunkGeometry() {
  const RAD = 10;
  const SEG = 30;
  const positions = [];
  const colors = [];
  const uvs = [];
  const indices = [];
  const col = new THREE.Color();
  const cBase = new THREE.Color(0x8b7860);
  const cBand = new THREE.Color(0x5d4f3e);
  const cTop = new THREE.Color(0x5f7044); // crownshaft
  const cScar = new THREE.Color(0x46392c);
  const RING_HZ = 24; // leaf-scar rings over the whole height (~1 every 36 cm)

  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    const y = t * TRUNK_H;
    const [cx, cz] = trunkOffset(t);
    // Radius: base flare + steady taper, plus raised ring scars and a slightly swollen crownshaft
    let r = 0.30 * (1 - 0.42 * t) + 0.15 * Math.exp(-t * 16);
    const shaft = Math.max(0, (t - 0.86) / 0.14);
    r += 0.035 * shaft * shaft;
    const ringPhase = y * (RING_HZ / TRUNK_H) * Math.PI * 2;
    const ring = Math.sin(ringPhase);
    r *= 1 + 0.045 * Math.max(0, ring);
    // Colour: crownshaft green-brown on top, alternating pale/dark leaf-scar bands lower down
    const bandT = 0.5 + 0.5 * Math.sin(ringPhase + 0.6);
    col.copy(cBase).lerp(cBand, bandT * 0.85);
    if (ring < -0.45) col.lerp(cScar, 0.55); // shadowed groove between scars
    if (shaft > 0) col.lerp(cTop, Math.min(1, shaft * 1.25));
    // Subtle vertical streaking so the trunk is not a flat colour
    for (let j = 0; j <= RAD; j++) {
      const a = (j / RAD) * Math.PI * 2;
      const rr = r * (1 + 0.025 * Math.sin(a * 3 + t * 9));
      positions.push(cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr);
      colors.push(col.r, col.g, col.b);
      uvs.push(j / RAD, t * 8);
    }
  }
  const stride = RAD + 1;
  for (let i = 0; i < SEG; i++) {
    for (let j = 0; j < RAD; j++) {
      const a = i * stride + j;
      const b = a + stride;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  // Top cap: small dome closing the trunk under the crown
  const topIdx = positions.length / 3;
  const [tx, tz] = trunkOffset(1);
  positions.push(tx, TRUNK_H + 0.16, tz);
  colors.push(cTop.r * 0.85, cTop.g * 0.85, cTop.b * 0.85);
  uvs.push(0.5, 0.5);
  for (let j = 0; j < RAD; j++) {
    const a = SEG * stride + j;
    indices.push(a, topIdx, a + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Crown mesh: 11–13 arching pinnate fronds radiating from the trunk top (origin of this geometry).
 * Each frond: curved rib + paired leaflets with a length profile (short at the base, longest at
 * mid-frond, tapering to the tip), forward sweep and gravity droop. Vertex colours run from deep
 * green at the leaflet base to sunlit yellow-green at the tips.
 */
export function createPalmCrownGeometry() {
  const rng = seededRandom(90211);
  const positions = [];
  const colors = [];
  const uvs = [];
  const indices = [];
  const cRoot = new THREE.Color(0x2c5323);
  const cMid = new THREE.Color(0x4f8a35);
  const cTip = new THREE.Color(0x8ea94a);
  const cRib = new THREE.Color(0xa9b061);
  const cRibDark = new THREE.Color(0x6c7a3c);
  const col = new THREE.Color();

  const pushVert = (x, y, z, c, u, v) => {
    positions.push(x, y, z);
    colors.push(c.r, c.g, c.b);
    uvs.push(u, v);
    return positions.length / 3 - 1;
  };

  // Frond plan: [count, elevation°, length L, droop, leaflet max, leaflet pairs]
  const groups = [
    { count: 5, el: 74, L: 2.8, droop: 0.40, leaf: 0.46, pairs: 14, shade: 0.22 },  // young, upright, lighter
    { count: 7, el: 49, L: 3.5, droop: 0.78, leaf: 0.72, pairs: 20, shade: 0.0 },   // mature, arching high
    { count: 3, el: 12, L: 3.0, droop: 0.72, leaf: 0.6, pairs: 16, shade: -0.14 },  // old, drooping, darker
  ];
  let frondIdx = 0;
  const totalFronds = groups.reduce((n, g) => n + g.count, 0);
  for (const g of groups) {
    for (let k = 0; k < g.count; k++) {
      const az = ((frondIdx + k * 0.37 + (rng() - 0.5) * 0.28) / totalFronds) * Math.PI * 2 * 1.0 + frondIdx * 0.6;
      frondIdx++;
      const el = ((g.el + (rng() - 0.5) * 14) * Math.PI) / 180;
      const L = g.L * (0.88 + rng() * 0.26);
      const droop = g.droop * (0.88 + rng() * 0.26);
      const cosE = Math.cos(el);
      const sinE = Math.sin(el);
      // Radial basis: u = outward horizontal, s = sideways (lateral)
      const ux = Math.cos(az);
      const uz = Math.sin(az);
      const sx = -uz;
      const sz = ux;
      // Frond centreline: radial distance rho(t), height y(t). Rises with elevation, then the outer
      // half bends over and the tip hangs below the crown.
      const P = (t) => {
        const rho = L * cosE * t * (1 - 0.10 * t);
        const y = L * (sinE * t * (1 - 0.24 * t) - droop * Math.pow(t, 3.4)) + 0.05;
        return [ux * rho, y, uz * rho];
      };
      const T = (t) => {
        const e = 0.01;
        const a = P(Math.max(0, t - e));
        const b = P(Math.min(1, t + e));
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const dz = b[2] - a[2];
        const inv = 1 / (Math.hypot(dx, dy, dz) || 1);
        return [dx * inv, dy * inv, dz * inv];
      };

      // ----- Rib (rachis): a tent-shaped strip along the centreline, thicker at the base -----
      const RIB_SEGS = 12;
      let prevTop = -1, prevL = -1, prevR = -1;
      for (let s = 0; s <= RIB_SEGS; s++) {
        const t = s / RIB_SEGS;
        const p = P(t);
        const w = 0.052 * (1 - 0.72 * t) + 0.01;
        col.copy(cRib).lerp(cRibDark, 0.35 + 0.4 * t).multiplyScalar(1 + g.shade);
        const top = pushVert(p[0], p[1] + 0.032, p[2], col, 0.5, t);
        const l = pushVert(p[0] - sx * w, p[1] - 0.006, p[2] - sz * w, col, 0, t);
        const r = pushVert(p[0] + sx * w, p[1] - 0.006, p[2] + sz * w, col, 1, t);
        if (s > 0) {
          indices.push(prevTop, prevL, l, prevTop, l, top);
          indices.push(prevTop, r, prevR, prevTop, top, r);
        }
        prevTop = top; prevL = l; prevR = r;
      }

      // ----- Leaflets: paired tapering blades down both sides of the rib -----
      const pairs = g.pairs;
      for (let j = 0; j < pairs; j++) {
        const f = (j + 0.5) / pairs;
        const t = 0.08 + f * 0.9;
        const p = P(t);
        const tan = T(t);
        // Horizontal forward direction (leaflets sweep towards the frond tip in plan view)
        let fx = tan[0];
        let fz = tan[2];
        const fh = Math.hypot(fx, fz) || 1;
        fx /= fh;
        fz /= fh;
        // Leaflet length profile: short near the rib base, longest around 60% out, tapering to tip
        const shape = 0.34 + 0.66 * Math.pow(Math.sin(Math.PI * Math.pow(f, 0.62)), 0.85);
        for (const side of [-1, 1]) {
          const ll = g.leaf * shape * (0.82 + rng() * 0.3);
          // Direction: sideways, swept forward and tilted down; older fronds hang more steeply
          const sweep = 0.52 - 0.22 * f + (rng() - 0.5) * 0.16;
          const tilt = 0.16 + 0.5 * Math.pow(f, 1.4) + (rng() - 0.5) * 0.14 + g.droop * 0.22;
          let dx = sx * side + fx * sweep;
          let dy = -tilt;
          let dz = sz * side + fz * sweep;
          const dinv = 1 / (Math.hypot(dx, dy, dz) || 1);
          dx *= dinv; dy *= dinv; dz *= dinv;
          // Width axis: perpendicular to the leaflet in its own plane (roughly horizontal)
          let wx = -dz, wz = dx; // cross(d, up)
          const winv = 1 / (Math.hypot(wx, 0, wz) || 1);
          wx *= winv; wz *= winv;
          const w0 = 0.058 * (0.55 + 0.45 * shape);
          const wm = 0.046 * (0.55 + 0.45 * shape);
          const wt = 0.012;
          // Gravity droop of the blade along its length
          const dr1 = -0.10 * ll;
          const dr2 = -0.34 * ll;
          const rx0 = p[0] + 0.012 * sx * side, ry0 = p[1], rz0 = p[2] + 0.012 * sz * side;
          const mx = rx0 + dx * ll * 0.56 + wx * 0, my = ry0 + dy * ll * 0.56 + dr1, mz = rz0 + dz * ll * 0.56;
          const tx = rx0 + dx * ll, ty = ry0 + dy * ll + dr2, tz = rz0 + dz * ll;
          const k = 1 + g.shade;
          col.copy(cRoot).multiplyScalar(k);
          const i0 = pushVert(rx0 - wx * w0, ry0, rz0 - wz * w0, col, 0, 0);
          const i1 = pushVert(rx0 + wx * w0, ry0, rz0 + wz * w0, col, 1, 0);
          col.copy(cMid).multiplyScalar(k);
          const i2 = pushVert(mx - wx * wm, my, mz - wz * wm, col, 0, 0.56);
          const i3 = pushVert(mx + wx * wm, my, mz + wz * wm, col, 1, 0.56);
          col.copy(cTip).multiplyScalar(k);
          const i4 = pushVert(tx - wx * wt, ty, tz - wz * wt, col, 0, 1);
          const i5 = pushVert(tx + wx * wt, ty, tz + wz * wt, col, 1, 1);
          indices.push(i0, i1, i3, i0, i3, i2, i2, i3, i5, i2, i5, i4);
        }
      }
    }
  }

  // Shift the whole crown onto the trunk top
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] += PALM_TOP.x;
    positions[i + 1] += PALM_TOP.y - 0.06;
    positions[i + 2] += PALM_TOP.z;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}
