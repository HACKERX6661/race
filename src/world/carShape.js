// Sculpted procedural car bodies ("loft" builder).
//
// The body is no longer a side profile extruded across the width (which produced a capsule).
// Instead every car is lofted from ~55 hand-tuned cross-sections along its length:
//   nose blade → raised front fenders with a hood valley → belt line → wide rear haunches → Kamm tail,
// with real wheel-arch cut-outs in the side, a separate glass canopy lofted from the spec's cabin
// profile (windshield → roof → engine-cover glass), and a full set of separate detail parts
// (splitter, skirts, light blades, light bar, diffuser, intakes, louvres, exhausts, mirrors, wing mounts).
// Pure geometry: everything is cached per body spec key and shared between cars.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const geoCache = new Map();

// ---------- small math helpers ----------
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Monotone-ish cubic Hermite through [x, y] knots (x strictly descending or ascending). */
function makeSpline(knots) {
  const k = knots.slice().sort((a, b) => a[0] - b[0]);
  const n = k.length;
  const xs = k.map((p) => p[0]);
  const ys = k.map((p) => p[1]);
  const m = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    m[i] = i === 0 ? (ys[1] - ys[0]) / (xs[1] - xs[0])
      : i === n - 1 ? (ys[n - 1] - ys[n - 2]) / (xs[n - 1] - xs[n - 2])
        : (ys[i + 1] - ys[i - 1]) / (xs[i + 1] - xs[i - 1]);
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

// ---------- transform / merge helpers ----------
function tf(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}
function bx(w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  return tf(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
}
function cyl(rt, rb, h, seg, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, open = false) {
  return tf(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), x, y, z, rx, ry, rz);
}
function normGeo(g) {
  const out = g.index ? g.toNonIndexed() : g;
  if (g.index) g.dispose();
  if (!out.attributes.uv) {
    const n = out.attributes.position.count;
    out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  if (!out.attributes.normal) out.computeVertexNormals();
  // keep only the attributes every part shares (mergeGeometries needs identical sets)
  for (const name of Object.keys(out.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') out.deleteAttribute(name);
  }
  return out;
}
function mergeParts(list) {
  const parts = list.map(normGeo);
  if (!parts.length) return null;
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (parts.length > 1) for (const p of parts) p.dispose();
  if (!merged) return null;
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

// ---------- orientation check for closed lofts ----------
function fixOutward(geo) {
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  // The highest vertex (roof / deck centre) must point up; if it doesn't, flip every triangle.
  let topI = 0;
  for (let i = 1; i < pos.count; i++) if (pos.getY(i) > pos.getY(topI)) topI = i;
  if (nor.getY(topI) >= 0) return;
  const idx = geo.index;
  if (idx) {
    const a = idx.array;
    for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
    idx.needsUpdate = true;
  } else {
    for (const name of Object.keys(geo.attributes)) {
      const at = geo.attributes[name];
      const n = at.itemSize;
      const arr = at.array;
      for (let i = 0; i < at.count; i += 3) {
        for (let c = 0; c < n; c++) {
          const i1 = (i + 1) * n + c, i2 = (i + 2) * n + c;
          const t = arr[i1]; arr[i1] = arr[i2]; arr[i2] = t;
        }
      }
      at.needsUpdate = true;
    }
  }
  geo.computeVertexNormals();
}

/** Loft a list of closed rings (each ring = same number of [x,y,z] points) into one smooth surface. */
function loftRings(rings, { capStart = true, capEnd = true, uvV = 1 } = {}) {
  const R = rings.length, M = rings[0].length;
  const pos = [];
  const uv = [];
  for (let i = 0; i < R; i++) {
    for (let j = 0; j < M; j++) {
      const p = rings[i][j];
      pos.push(p[0], p[1], p[2]);
      uv.push(j / M, (i / Math.max(1, R - 1)) * uvV);
    }
  }
  const idx = [];
  for (let i = 0; i < R - 1; i++) {
    for (let j = 0; j < M; j++) {
      const j2 = (j + 1) % M;
      const a = i * M + j, b = i * M + j2, c = (i + 1) * M + j, d = (i + 1) * M + j2;
      idx.push(a, c, b, b, c, d);
    }
  }
  // caps (triangle fans around a centre vertex)
  const addCap = (ringIdx, flip) => {
    let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < M; j++) { const p = rings[ringIdx][j]; cx += p[0]; cy += p[1]; cz += p[2]; }
    const ci = pos.length / 3;
    pos.push(cx / M, cy / M, cz / M);
    uv.push(0.5, 0.5);
    for (let j = 0; j < M; j++) {
      const a = ringIdx * M + j, b = ringIdx * M + ((j + 1) % M);
      if (flip) idx.push(ci, a, b); else idx.push(ci, b, a);
    }
  };
  if (capStart) addCap(0, false);
  if (capEnd) addCap(R - 1, true);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

// =====================================================================================
//  Spec → proportions
// =====================================================================================

/** Upper silhouette of the spec's side profile (nose tip → … → tail top), as a lookup f → y. */
function topBaseFn(sp) {
  const body = sp.body;
  let peak = 0;
  for (let i = 1; i < body.length; i++) if (body[i][0] > body[peak][0]) peak = i;
  const upper = body.slice(peak);
  // drop a trailing rear-face-bottom point (same forward position as the rear top, lower height)
  while (upper.length > 2 && upper[upper.length - 1][0] >= upper[upper.length - 2][0] - 0.16) upper.pop();
  return makeSpline(upper.map((p) => [p[0], p[1]]));
}

/** Shared proportions for every builder. */
export function carProportions(sp) {
  const topBase = topBaseFn(sp);
  const Lf = Math.max(...sp.body.map((p) => p[0]));
  const Lr = -Math.min(...sp.body.map((p) => p[0]));
  const fAxF = sp.axleF, fAxR = sp.axleR;
  const cab = sp.cabin;
  let fCowl = -Infinity, fCabRear = Infinity;
  for (const p of cab) { if (p[0] > fCowl) fCowl = p[0]; if (p[0] < fCabRear) fCabRear = p[0]; }
  const cabinAt = (f) => {
    // cabin top line lookup (cabin is ordered front → rear)
    const pts = cab.slice().sort((a, b) => a[0] - b[0]);
    if (f <= pts[0][0]) return pts[0][1];
    if (f >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
    for (let i = 0; i < pts.length - 1; i++) {
      if (f >= pts[i][0] && f <= pts[i + 1][0]) {
        const t = (f - pts[i][0]) / Math.max(1e-4, pts[i + 1][0] - pts[i][0]);
        return lerp(pts[i][1], pts[i + 1][1], t);
      }
    }
    return pts[pts.length - 1][1];
  };
  const W2 = sp.width / 2;
  const R = sp.wheelR;
  const floorY = Math.min(...sp.body.map((p) => p[1]));
  const sillY = floorY + 0.045;
  const noseTopY = lerp(topBase(Lf), topBase(Lf - 0.3), 0.42);
  const cowlY = cabinAt(fCowl) + 0.012;
  const cabRearY = cabinAt(fCabRear);
  const beltY = cowlY + 0.02;
  const rArch = R + 0.052;
  const fenderF = Math.max(topBase(fAxF) + 0.025, 2 * R + 0.105);
  const fenderR = Math.max(topBase(fAxR) + 0.035, 2 * R + 0.105);
  const tailTop = topBase(-Lr);
  const deckY = Math.max(sp.deckY, cabRearY + 0.02);
  return { topBase, Lf, Lr, fAxF, fAxR, fCowl, fCabRear, cabinAt, W2, R, floorY, sillY, noseTopY, cowlY, cabRearY, beltY, rArch, fenderF, fenderR, tailTop, deckY, mid: (fCowl + fAxR) / 2 };
}

// =====================================================================================
//  Hull (painted body shell) — lofted cross-sections with wheel-arch cut-outs
// =====================================================================================

function buildHull(sp, style) {
  const p = carProportions(sp);
  const { W2, R, rArch, fAxF, fAxR, Lf, Lr, fCowl, fCabRear, beltY, noseTopY, cowlY, fenderF, fenderR, tailTop, deckY, sillY, cabRearY, mid, topBase } = p;

  // centre-line top (hood valley → cowl → belt under the glass → engine deck → tail)
  const topC = makeSpline([
    [Lf, noseTopY - 0.035],
    [Lf - 0.27, noseTopY + 0.07],
    [fAxF, fenderF - 0.10],
    [fCowl + 0.30, cowlY - 0.04],
    [fCowl, cowlY + 0.004],
    [fCowl - 0.45, beltY],
    [fCabRear + 0.55, Math.max(beltY + 0.012, cabRearY - 0.05)],
    [fCabRear, cabRearY + 0.02],
    [-0.84 * Lr, Math.max(deckY * 0.99, cabRearY + 0.03)],
    [-Lr + 0.12, tailTop - 0.015],
    [-Lr, tailTop - 0.08],
  ]);
  // crest line at the outer top edge (raised fenders / rear haunches)
  const crestE = makeSpline([
    [Lf, noseTopY + 0.004],
    [Lf - 0.27, noseTopY + 0.10],
    [fAxF, fenderF],
    [fCowl, cowlY + 0.062],
    [mid, beltY + 0.04],
    [fAxR, fenderR],
    [-0.88 * Lr, tailTop + 0.05],
    [-Lr + 0.1, tailTop + 0.012],
    [-Lr, tailTop - 0.022],
  ]);
  // plan-view half width at the widest point (coke-bottle waist, wide hips)
  const hwFn = makeSpline([
    [Lf, W2 * 0.56],
    [Lf - 0.32, W2 * 0.88],
    [fAxF, W2 * 1.0],
    [fCowl, W2 * 0.972],
    [mid, W2 * 0.925],
    [fAxR, W2 * 1.0],
    [-0.86 * Lr, W2 * 0.972],
    [-Lr, W2 * 0.93],
  ]);
  // top edge position as a fraction of the half width (tumblehome in plan view)
  const htFrac = makeSpline([
    [Lf, 0.72], [Lf - 0.32, 0.80], [fAxF, 0.835], [fCowl, 0.885], [mid, 0.90], [fAxR, 0.855], [-0.86 * Lr, 0.865], [-Lr, 0.875],
  ]);
  // height of the widest point (shoulder / fender bulge)
  const shFn = makeSpline([
    [Lf, noseTopY - 0.09],
    [Lf - 0.27, noseTopY + 0.03],
    [fAxF, fenderF - 0.17],
    [fCowl, cowlY - 0.15],
    [mid, beltY - 0.19],
    [fAxR, fenderR - 0.17],
    [-0.86 * Lr, tailTop - 0.16],
    [-Lr, tailTop - 0.19],
  ]);

  // station list: knots + uniform fill + wheel-arch samples (so the arch is a clean half circle)
  const knotF = [Lf, Lf - 0.32, Lf - 0.27, fAxF, fCowl + 0.3, fCowl, fCowl - 0.45, mid, fCabRear + 0.55, fAxR, fCabRear, -0.86 * Lr, -0.88 * Lr, -0.84 * Lr, -Lr + 0.12, -Lr + 0.1, -Lr];
  const fs = knotF.filter((f) => f <= Lf && f >= -Lr);
  for (let f = Lf; f >= -Lr; f -= 0.15) fs.push(f);
  for (const ax of [fAxF, fAxR]) {
    for (let k = -6; k <= 6; k++) {
      const f = ax + Math.sin((k / 6) * Math.PI / 2) * rArch;
      if (f <= Lf && f >= -Lr) fs.push(f);
    }
    for (const e of [rArch + 0.035, -(rArch + 0.035)]) { const f = ax + e; if (f <= Lf && f >= -Lr) fs.push(f); }
  }
  fs.sort((a, b) => b - a); // nose (largest forward) → tail
  const stations = [];
  for (const f of fs) {
    if (!stations.length || Math.abs(stations[stations.length - 1] - f) > 0.012) stations.push(f);
  }

  const rings = [];
  for (const f of stations) {
    let ySill = sillY;
    for (const ax of [fAxF, fAxR]) {
      const d = Math.abs(f - ax);
      if (d < rArch) {
        const ya = R + Math.sqrt(Math.max(0, rArch * rArch - d * d));
        if (ya > ySill) ySill = ya;
      }
    }
    const tc = topC(f);
    let cr = Math.max(crestE(f), tc + 0.012);
    const ht = hwFn(f) * htFrac(f);
    const hw = Math.max(hwFn(f), ht + 0.01);
    let sh = Math.min(shFn(f), cr - 0.06);
    sh = Math.max(sh, ySill + 0.085);
    if (sh > cr - 0.035) sh = cr - 0.035;
    const yBot = ySill;
    // half outline, top centre → outer edge → shoulder → sill bottom → bottom centre
    const half = [
      [0, tc],
      [ht * 0.56, tc + (cr - tc) * 0.62],
      [ht, cr],
      [ht + (hw - ht) * 0.44, cr + (sh - cr) * 0.42],
      [hw, sh],
      [hw * 0.997, ySill + (sh - ySill) * 0.44],
      [hw * 0.962, ySill + (sh - ySill) * 0.11],
      [hw * 0.87, yBot + 0.012],
      [hw * 0.50, yBot],
      [0, yBot + 0.012],
    ];
    const z = -f;
    const ring = [];
    for (let j = 0; j < half.length; j++) ring.push([half[j][0], half[j][1], z]);
    for (let j = half.length - 2; j >= 1; j--) ring.push([-half[j][0], half[j][1], z]);
    rings.push(ring);
  }
  const geo = loftRings(rings, { capStart: true, capEnd: true, uvV: 3 });
  fixOutward(geo);
  return geo;
}

// =====================================================================================
//  Glass canopy — lofted greenhouse that flows into the engine-cover glass
// =====================================================================================

function buildCanopy(sp) {
  const p = carProportions(sp);
  const { fCowl, fCabRear, cabinAt, W2, beltY, topBase } = p;
  const cabHalf = (sp.cabinWidth / 2) * 1.0;
  const nSt = 26;
  const rings = [];
  const fStart = fCowl, fEnd = fCabRear;
  for (let i = 0; i <= nSt; i++) {
    const t = i / nSt;
    const f = lerp(fStart, fEnd, t);
    const z = -f;
    // top line from the cabin profile; ends sink into the body so the glass closes cleanly
    let top = cabinAt(f);
    const endK = Math.min(1, Math.min(t, 1 - t) * 9);
    const base = Math.max(topBase(f) - 0.035, beltY - 0.02);
    top = Math.max(lerp(base + 0.004, top, endK), base + 0.004);
    // plan-view width: widest at the belt, tapering toward the ends a little
    const env = lerp(0.80, 1, Math.min(1, Math.min(t, 1 - t) * 7));
    const wBase = cabHalf * env;
    // greenhouse narrows toward the roof; the rear glass over the engine stays wider
    const roofT = clamp((top - base) / Math.max(0.12, sp.roofY - base), 0, 1.25);
    const rearK = clamp((fStart - f) / Math.max(0.5, fStart - fCabRear), 0, 1);
    const wTop = wBase * lerp(0.66, 0.84, Math.max(0, (rearK - 0.45) / 0.55)) * lerp(1, 0.9, Math.min(1, roofT));
    const crown = top + 0.011;
    const tall = Math.max(0.004, top - base);
    const half = [
      [0, crown],
      [wTop * 0.5, crown - tall * 0.012],
      [wTop * 0.9, top - tall * 0.035],
      [wTop, top - tall * 0.10],
      [lerp(wTop, wBase, 0.55), top - tall * 0.36],
      [lerp(wTop, wBase, 0.86), top - tall * 0.66],
      [wBase, base + 0.004],
      [wBase * 0.5, base],
      [0, base],
    ];
    const ring = [];
    for (let j = 0; j < half.length; j++) ring.push([half[j][0], half[j][1], z]);
    for (let j = half.length - 2; j >= 1; j--) ring.push([-half[j][0], half[j][1], z]);
    rings.push(ring);
  }
  const geo = loftRings(rings, { capStart: true, capEnd: true, uvV: 1 });
  fixOutward(geo);
  return geo;
}

// =====================================================================================
//  Detail parts
// =====================================================================================

function buildDetails(sp, style) {
  const p = carProportions(sp);
  const { W2, R, rArch, fAxF, fAxR, Lf, Lr, fCowl, fCabRear, beltY, cowlY, fenderF, fenderR, tailTop, deckY, topBase } = p;
  const P = [], C = [], T = [], U = [], H = [], B = [], M = [], W = [], I = [], G = [];
  const zNose = -Lf, zTail = Lr;
  const spF = (f) => -f; // forward → world z

  // ---------- wheel-arch liners (dark wells behind each wheel) + painted arch lips ----------
  for (const ax of [fAxF, fAxR]) {
    for (const side of [-1, 1]) {
      const zc = -ax;
      const xIn = side * (W2 - sp.wheelW * 0.5 - 0.02);
      W.push(cyl(rArch + 0.012, rArch + 0.012, sp.wheelW + 0.16, 20, xIn, R, zc, 0, 0, Math.PI / 2, true));
      // painted lip: torus arc over the arch (front → top → rear), thin tube
      const arc = Math.PI * 1.22;
      const lip = new THREE.TorusGeometry(rArch + 0.022, 0.03, 6, 18, arc);
      tf(lip, 0, 0, 0, 0, Math.PI / 2, 0);
      tf(lip, 0, 0, 0, -(arc - Math.PI) / 2, 0, 0);
      lip.translate(side * (W2 - 0.012), R, zc);
      P.push(lip);
    }
  }

  // helper: surface tables reused below
  const hwAt = (f) => {
    const W = W2;
    const k = [[Lf, 0.56], [Lf - 0.32, 0.88], [fAxF, 1.0], [fCowl, 0.972], [p.mid, 0.925], [fAxR, 1.0], [-0.86 * Lr, 0.972], [-Lr, 0.93]];
    for (let i = 0; i < k.length - 1; i++) if (f <= k[i][0] && f >= k[i + 1][0]) return lerp(k[i][1], k[i + 1][1], (f - k[i][0]) / (k[i + 1][0] - k[i][0])) * W;
    return (f > k[0][0] ? k[0][1] : k[k.length - 1][1]) * W;
  };

  // ---------- front splitter + end fences + front intake + canards ----------
  U.push(bx(sp.width * 0.95, 0.035, 0.46, 0, 0.115, zNose + 0.16));
  C.push(bx(sp.width * 0.86, 0.022, 0.24, 0, 0.095, zNose + 0.02));
  for (const side of [-1, 1]) {
    C.push(bx(0.03, 0.13, 0.42, side * sp.width * 0.468, 0.175, zNose + 0.16, 0, 0, side * 0.08));
    // dive planes on the bumper corners
    C.push(bx(0.2, 0.018, 0.15, side * (W2 * 0.86), 0.27, zNose + 0.38, 0.1, side * 0.3, side * -0.16));
    C.push(bx(0.17, 0.016, 0.13, side * (W2 * 0.88), 0.2, zNose + 0.47, 0.1, side * 0.3, side * -0.16));
  }
  // main lower intake (dark mesh) + side brake ducts
  T.push(bx(sp.width * 0.56, 0.13, 0.05, 0, noseYAt(sp, 0.22), zNose + 0.085, -0.25));
  T.push(bx(sp.width * 0.40, 0.035, 0.045, 0, noseYAt(sp, 0.33), zNose + 0.11, -0.3));
  for (const side of [-1, 1]) {
    T.push(bx(0.24, 0.085, 0.05, side * W2 * 0.66, noseYAt(sp, 0.25), zNose + 0.22, -0.2, side * -0.28));
  }

  // ---------- headlights: slim angled LED blades on the fender tops ----------
  for (const side of [-1, 1]) {
    const hl = bx(0.36, 0.036, 0.115, side * (W2 * 0.66), fenderF - 0.085, -Lf + 0.42, -0.16, side * 0.34, side * -0.12);
    H.push(hl);
    H.push(bx(0.2, 0.026, 0.07, side * (W2 * 0.72), fenderF - 0.135, -Lf + 0.33, -0.16, side * 0.42, side * -0.2));
    // dark housing under the blade
    T.push(bx(0.4, 0.02, 0.14, side * (W2 * 0.66), fenderF - 0.078, -Lf + 0.425, -0.16, side * 0.34, side * -0.12));
  }

  // ---------- hood: centre crease + vents / carbon insert ----------
  const zHood = -(fAxF + 0.28);
  const yHood = (f) => topBase(f) - 0.06;
  for (const side of [-1, 1]) {
    C.push(bx(0.2, 0.022, 0.44, side * 0.3, yHood(fAxF + 0.2) + (fenderF - 0.10 - yHood(fAxF + 0.2)) + 0.02, -(fAxF + 0.2), 0.17));
    T.push(bx(0.16, 0.02, 0.05, side * 0.3, yHood(fAxF + 0.42) + (fenderF - 0.10 - yHood(fAxF + 0.42)) + 0.03, -(fAxF + 0.42), 0.22));
  }
  P.push(finStrip(0.034, 0.02, 1.05, -(fAxF + 0.34), 0.0, (f) => hoodValleyY(p, f) + 0.012));
  void zHood;

  // ---------- side skirts, side intakes, mirrors, door handle ----------
  const skirtLen = (fAxF - fAxR) - 2 * rArch - 0.16;
  const skirtZ = -(fAxF + fAxR) / 2;
  for (const side of [-1, 1]) {
    U.push(bx(0.075, 0.075, skirtLen, side * (W2 * 0.925 - 0.03), 0.155, skirtZ));
    C.push(bx(0.05, 0.028, skirtLen * 0.92, side * (W2 * 0.935), 0.2, skirtZ));
    // big side intake scoop ahead of the rear wheel (dark mouth + carbon blade)
    const zin = -(fAxR + rArch + 0.34);
    cinPush(T, side * (W2 * 0.885), 0.52, zin, 0.22, 0.3, 0.06, side);
    C.push(tf(new THREE.BoxGeometry(0.05, 0.05, 0.5), side * (W2 * 0.895), 0.40, zin - 0.02, 0.28, side * -0.12, 0));
    C.push(tf(new THREE.BoxGeometry(0.05, 0.05, 0.3), side * (W2 * 0.90), 0.63, zin + 0.1, -0.3, side * -0.1, 0));
    // mirror: painted cap + carbon stalk + reflective face
    const mf = fCowl - 0.1;
    const mx = side * (W2 * 0.80 + 0.12), my = cowlY + 0.075;
    P.push(bx(0.17, 0.075, 0.10, mx, my, spF(mf), 0, side * -0.22, side * 0.06));
    C.push(bx(0.12, 0.02, 0.035, side * (W2 * 0.80 + 0.04), my - 0.035, spF(mf) + 0.01, 0, side * 0.2, side * -0.3));
    M.push(bx(0.13, 0.055, 0.012, mx, my, spF(mf) + 0.052, 0, side * -0.22, side * 0.06));
    // flush door handle
    T.push(bx(0.02, 0.024, 0.15, side * (hwAt(fCowl - 0.75) + 0.004), beltY - 0.12, spF(fCowl - 0.75)));
  }

  // ---------- engine cover louvres (over the rear glass) ----------
  const zL0 = -(fCabRear + 1.0);
  for (let i = 0; i < 5; i++) {
    const f = fCabRear + 0.98 - i * 0.17;
    const y = p.cabinAt(f) + 0.02;
    const w = sp.cabinWidth * (0.40 + i * 0.025);
    C.push(bx(w, 0.022, 0.085, 0, y, spF(f), -0.1));
  }
  void zL0;

  // ---------- rear: light bar, Y hooks, diffuser, fins, exhausts, plate, grille ----------
  const yBar = tailTop - 0.11;
  // full-width light bar (thin, wraps around the corners)
  B.push(bx(sp.width * 0.70, 0.05, 0.03, 0, yBar, zTail + 0.035));
  for (const side of [-1, 1]) {
    // angular hook wrapping onto the rear corner
    B.push(bx(0.035, 0.05, 0.20, side * sp.width * 0.35, yBar, zTail - 0.07, 0, side * -0.28));
    B.push(tf(new THREE.BoxGeometry(0.03, 0.028, 0.2), side * sp.width * 0.30, yBar + 0.075, zTail + 0.02, 0, 0, side * -0.5));
    B.push(tf(new THREE.BoxGeometry(0.03, 0.028, 0.12), side * sp.width * 0.26, yBar + 0.012, zTail + 0.02, 0, 0, side * 0.55));
    // dark lens housing
    T.push(bx(sp.width * 0.13, 0.13, 0.03, side * sp.width * 0.315, yBar + 0.02, zTail + 0.018));
  }
  // high-mount brake strip under the rear glass
  B.push(bx(sp.cabinWidth * 0.42, 0.02, 0.03, 0, p.cabinAt(fCabRear + 0.72) - 0.03, spF(fCabRear + 0.72)));

  // diffuser: sloped carbon floor + 5 vertical fins
  U.push(bx(sp.width * 0.78, 0.07, 0.44, 0, 0.19, zTail - 0.02, -0.16));
  C.push(bx(sp.width * 0.80, 0.02, 0.34, 0, 0.36, zTail + 0.02, -0.5));
  for (let i = -2; i <= 2; i++) {
    C.push(bx(0.026, 0.2, 0.46, i * sp.width * 0.118, 0.2, zTail + 0.03, -0.14));
  }
  // rear grille / mesh panel between the light bar and the diffuser
  T.push(bx(sp.width * 0.50, 0.2, 0.035, 0, yBar - 0.2, zTail + 0.03));
  T.push(bx(sp.width * 0.42, 0.02, 0.04, 0, yBar - 0.13, zTail + 0.045));
  T.push(bx(sp.width * 0.42, 0.02, 0.04, 0, yBar - 0.2, zTail + 0.045));
  T.push(bx(sp.width * 0.42, 0.02, 0.04, 0, yBar - 0.27, zTail + 0.045));
  // centre exhausts: twin stacked tips
  for (const yy of [yBar - 0.15, yBar - 0.235]) {
    M.push(cyl(0.052, 0.058, 0.13, 16, 0, yy, zTail + 0.055, Math.PI / 2, 0, 0, true));
    T.push(cyl(0.04, 0.04, 0.04, 14, 0, yy, zTail + 0.03, Math.PI / 2, 0, 0));
  }
  // license plate recess
  C.push(bx(0.46, 0.15, 0.022, 0, 0.50, zTail + 0.028));
  G.push(bx(0.38, 0.105, 0.02, 0, 0.50, zTail + 0.042));
  // rear badge
  M.push(bx(0.085, 0.028, 0.014, 0, yBar - 0.02, zTail + 0.045));

  // ---------- roof spine / flying buttress (painted) from roof to engine deck ----------
  {
    const z0 = spF(-sp.roofRear + 0.05); // world z where the roof ends
    const z1 = spF(fCabRear + 0.42);
    const len = z1 - z0;
    const y0 = sp.roofY - 0.035, y1 = p.cabinAt(fCabRear + 0.42) + 0.035;
    const pitch = Math.atan2(y1 - y0, len);
    P.push(bx(sp.cabinWidth * 0.20, 0.05, Math.hypot(len, y1 - y0) * 0.86, 0, (y0 + y1) / 2, (z0 + z1) / 2 - 0.05, pitch));
  }

  // ---------- style extras ----------
  if (style === 'rally' || sp.rallyLights) {
    for (let i = -1; i <= 1; i++) {
      H.push(cyl(0.075, 0.075, 0.055, 14, i * 0.22, fenderF - 0.065, -Lf + 0.62, Math.PI / 2, 0, 0));
      T.push(cyl(0.085, 0.085, 0.03, 12, i * 0.22, fenderF - 0.065, -Lf + 0.59, Math.PI / 2, 0, 0));
    }
    // roof scoop
    P.push(bx(0.34, 0.09, 0.36, 0, sp.roofY + 0.06, spF(-sp.roofFront) - 0.28, 0.06));
    T.push(bx(0.26, 0.05, 0.04, 0, sp.roofY + 0.065, spF(-sp.roofFront) - 0.46));
  }
  if (sp.roofScoop && style !== 'rally') {
    P.push(bx(0.3, 0.07, 0.3, 0, sp.roofY + 0.05, spF(-sp.roofFront) - 0.25, 0.05));
  }
  if (sp.hyperFin || style === 'hyper' || style === 'gt3') {
    // shark fin from roof to the rear wing zone
    C.push(tf(new THREE.BoxGeometry(0.03, 0.22, 0.85), 0, sp.roofY * 0.5 + deckY * 0.5 + 0.07, spF(sp.roofRear) + 0.42, 0.2, 0, 0));
  }
  if (style === 'muscle') {
    // hood power bulge + side vents behind the front wheels
    P.push(bx(0.62, 0.05, 1.0, 0, fenderF - 0.2, -fAxF - 0.05, 0.14));
    for (const side of [-1, 1]) {
      C.push(bx(0.03, 0.07, 0.26, side * (W2 * 0.99), fenderF - 0.32, -fAxF + 0.62));
      C.push(bx(0.03, 0.07, 0.26, side * (W2 * 0.99), fenderF - 0.32, -fAxF + 0.72));
    }
  }
  if (style === 'tuner') {
    // hood vent slats (three pairs of slashes)
    for (const side of [-1, 1]) for (let i = 0; i < 2; i++) {
      const f = fAxF + 0.18 + i * 0.16;
      T.push(tf(new THREE.BoxGeometry(0.26, 0.02, 0.045), side * 0.3, hoodValleyY(p, f) + (topBase(f) - hoodValleyY(p, f)) * 0.0 + (fenderF - 0.10 - hoodValleyY(p, f)) + 0.022, -f, 0.17, 0, side * 0.3));
    }
    for (const side of [-1, 1]) C.push(bx(0.035, 0.16, 0.9, side * (W2 * 0.965), 0.36, -(fAxF + fAxR) / 2, 0, side * -0.04, side * 0.04));
  }
  if (style === 'wedge') {
    // Lamborghini-style arrow wedge: a wide centre crease running down the bonnet, six sharp
    // engine-cover slats right behind the cabin and a full-width dark tail grille band.
    P.push(finStrip(0.07, 0.022, 0.95, -(fAxF + 0.22), 0.0, (f) => hoodValleyY(p, f) + 0.02));
    for (let i = 0; i < 6; i++) {
      const f = fCabRear + 0.86 - i * 0.145;
      const y = p.cabinAt(f) + 0.035;
      const w = sp.cabinWidth * (0.54 + i * 0.03);
      C.push(bx(w, 0.026, 0.07, 0, y, spF(f), -0.12));
    }
    // two dark hexagonal "nostril" scoops on the rear deck shoulders
    for (const side of [-1, 1]) {
      T.push(bx(0.2, 0.03, 0.3, side * (W2 * 0.56), deckY + 0.005, spF(Math.max(fCabRear + 0.3, -Lr + 0.55)), -0.08));
    }
  }
  if (style === 'berlinetta') {
    // Ferrari-style berlinetta: a long vented bonnet (three pairs of slashes), twin cabin-side
    // louvres behind the front wheels and a low painted tail lip instead of a big wing.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const f = fAxF - 0.2 - i * 0.16;
        T.push(bx(0.2, 0.02, 0.045, side * 0.34, fenderF - 0.074, -f, 0.16, side * -0.2, side * 0.32));
      }
      // gill slashes on the front fender behind the arch
      for (let i = 0; i < 2; i++) {
        C.push(bx(0.03, 0.11, 0.045, side * (hwAt(fAxF - rArch - 0.2 - i * 0.1) + 0.012), fenderF - 0.2, -(fAxF - rArch - 0.2 - i * 0.1), 0.18));
      }
    }
    P.push(bx(sp.width * 0.8, 0.04, 0.2, 0, tailTop + 0.02, zTail - 0.12, -0.14));
  }
  if (style === 'roadster' || sp.roadster) {
    // Open speedster: two painted seat fairings with dark roll hoops behind the headrests.
    for (const side of [-1, 1]) {
      const fx = side * sp.cabinWidth * 0.3;
      P.push(bx(0.36, 0.2, 0.95, fx, beltY + 0.11, 1.02, 0.07));
      C.push(bx(0.34, 0.022, 0.05, fx, beltY + 0.225, 1.05, 0.07));
      C.push(cyl(0.034, 0.038, 0.26, 10, fx, beltY + 0.3, 0.62, 0.06, 0, 0.1 * side));
      T.push(bx(0.3, 0.03, 0.06, fx, beltY + 0.03, 0.66, 0.06));
    }
  }
  if (sp.longFin) {
    // Le Mans long-tail: one long carbon shark fin sweeping from the roof all the way to the tail.
    const z0 = spF(sp.roofRear) + 0.5;
    const z1 = zTail - 0.22;
    const yRoof = sp.roofY - 0.02;
    const yTail = tailTop + 0.3;
    const yBase = tailTop + 0.03;
    const sh = new THREE.Shape();
    sh.moveTo(z0, sp.roofY - 0.34);
    sh.lineTo(z0, yRoof);
    sh.lineTo((z0 + z1) * 0.5, (yRoof + yTail) * 0.5 + 0.05);
    sh.lineTo(z1, yTail);
    sh.lineTo(z1, yBase);
    sh.closePath();
    const finGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.036, bevelEnabled: false, curveSegments: 1 });
    finGeo.translate(0, 0, -0.018);
    tf(finGeo, 0, 0, 0, 0, -Math.PI / 2, 0);
    C.push(finGeo);
    // twin low deck strakes flanking the fin
    for (const side of [-1, 1]) {
      C.push(bx(0.03, 0.13, (z1 - z0) * 0.62, side * 0.36, deckY + 0.045, (z0 + z1) * 0.5, Math.atan2(yRoof - yTail, z1 - z0) * 0.5));
    }
  }

  // ---------- interior shadow block under the glass ----------
  I.push(bx(sp.cabinWidth * 0.78, 0.3, Math.abs(fCowl - fCabRear) * 0.82, 0, beltY - 0.02, -(fCowl + fCabRear) / 2));

  // ---------- merge ----------
  const out = {
    paint: mergeParts(P),
    carbon: mergeParts(C),
    trim: mergeParts(T),
    under: mergeParts(U),
    head: mergeParts(H),
    brake: mergeParts(B),
    chrome: mergeParts(M),
    well: mergeParts(W),
    interior: mergeParts(I),
    plate: mergeParts(G),
  };
  return out;
}

/** Height of the hood valley (centre line) at forward position f. */
export function hoodValleyY(p, f) {
  const { fenderF, noseTopY, cowlY, fAxF, fCowl, topBase } = p;
  // matches the topC knots used for the hull, evaluated simply between nose and cowl
  if (f >= fAxF) {
    const t = clamp((f - fAxF) / Math.max(0.05, (p.Lf - 0.27) - fAxF), 0, 1);
    return lerp(fenderF - 0.10, noseTopY + 0.07, t * t * (3 - 2 * t));
  }
  const t = clamp((f - fCowl) / Math.max(0.05, fAxF - fCowl), 0, 1);
  return lerp(cowlY + 0.004, fenderF - 0.10, t * t * (3 - 2 * t));
}
function noseYAt(sp, h) {
  // height on the nose face for a given relative height above the floor
  const p = carProportions(sp);
  return p.sillY + h * 0.55;
}
function cinPush(list, x, y, z, w, h, d, side) {
  const g = new THREE.BoxGeometry(0.06, h, d);
  tf(g, x - side * 0.02, y, z, 0.25, side * -0.22, 0);
  void w;
  list.push(g);
}
/** Thin strip following the hood centre line from z0 (rear) to z1 (front). */
function finStrip(w, t, len, zMid, _unused, yAtF) {
  const bands = 8;
  const parts = [];
  const f0 = -zMid + len / 2, f1 = -zMid - len / 2;
  for (let i = 0; i < bands; i++) {
    const fa = lerp(f0, f1, i / bands), fb = lerp(f0, f1, (i + 1) / bands);
    const fm = (fa + fb) / 2;
    const ya = yAtF(fa), yb = yAtF(fb);
    const segLen = Math.hypot(fb - fa, yb - ya) + 0.01;
    const pitch = Math.atan2(yb - ya, Math.abs(fb - fa));
    const dir = fb < fa ? -1 : 1;
    parts.push(tf(new THREE.BoxGeometry(w, t, segLen), 0, (ya + yb) / 2, -(fm), dir * pitch, 0, 0));
  }
  const merged = mergeParts(parts);
  return merged;
}

// =====================================================================================
//  Public: geometry set per spec key (cached)
// =====================================================================================

export function carShapeGeos(spec, style = 'coupe') {
  const key = (spec && spec.__key) || style;
  const hit = geoCache.get(key);
  if (hit) return hit;
  const geos = {
    hull: buildHull(spec, style),
    canopy: buildCanopy(spec),
    details: buildDetails(spec, style),
    key,
  };
  geoCache.set(key, geos);
  return geos;
}

/** Number of cached geometry sets (diagnostics / tests). */
export function carShapeCacheSize() { return geoCache.size; }
