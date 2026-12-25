// Car realism pass:
//  - extrudeProfile(): weld + smooth-shade the extruded body/canopy and sculpt the cross-section
//    (tumblehome: sides lean in toward the shoulder; plan-view taper: nose and tail pinch in)
//  - glass canopy tapers toward the roof; A-pillars follow the taper so they hug the glass
//  - tail-light cluster tucked in to match the narrower tail
const fs = require('fs');
const p = 'src/world/carFactory.js';
let s = fs.readFileSync(p, 'utf8');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };
const rep = (a, b, label) => { must(s.includes(a), label); s = s.replace(a, b); };

rep(`import * as THREE from 'three';
import { assets } from './assetLoader.js';`,
`import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { assets } from './assetLoader.js';`, 'import');

rep(`/** Extrude a side profile (f = forward, y = up) across the car width. Front ends at -Z. */
function extrudeProfile(points, totalWidth, bevelThickness, bevelSize) {
  const shape = smoothClosedPath(points);
  const depth = Math.max(0.02, totalWidth - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 4,
    curveSegments: 10,
    steps: 1,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}`,
`/**
 * Extrude a side profile (f = forward, y = up) across the car width. Front ends at -Z.
 * The raw extrusion is welded and smooth-shaded, then optionally sculpted by \`sculpt(x, y, z, halfLen)\`
 * (tumblehome, plan-view taper, …) so the body reads as a curved press panel instead of a faceted slab.
 */
function extrudeProfile(points, totalWidth, bevelThickness, bevelSize, sculpt = null) {
  const shape = smoothClosedPath(points);
  const depth = Math.max(0.02, totalWidth - bevelThickness * 2);
  const raw = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 5,
    curveSegments: 14,
    steps: 1,
  });
  raw.translate(0, 0, -depth / 2);
  raw.rotateY(Math.PI / 2);
  // Smooth shading: drop per-face normals/UVs, weld coincident vertices by position, then sculpt.
  raw.deleteAttribute('normal');
  raw.deleteAttribute('uv');
  const geo = mergeVertices(raw, 0.0006);
  raw.dispose();
  const pos = geo.attributes.position;
  if (sculpt) {
    let halfLen = 0;
    for (let i = 0; i < pos.count; i++) halfLen = Math.max(halfLen, Math.abs(pos.getZ(i)));
    for (let i = 0; i < pos.count; i++) pos.setX(i, sculpt(pos.getX(i), pos.getY(i), pos.getZ(i), halfLen));
    pos.needsUpdate = true;
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** How strongly the glass canopy tapers inward from the belt line to the roof. */
const CABIN_TAPER = 0.24;

/** Painted body sculpt: tumblehome toward the shoulder line + nose/tail pinch over the last third. */
function bodySculpt(sp) {
  const ySill = 0.3;
  const yBelt = Math.max(0.64, (sp.deckY || 0.9) - 0.02);
  return (x, y, z, halfLen) => {
    const ty = clamp01((y - ySill) / Math.max(0.2, yBelt - ySill));
    const fy = 1 - 0.078 * ty * ty;
    const tz = clamp01((Math.abs(z) - 0.62 * halfLen) / Math.max(0.01, 0.38 * halfLen));
    const fz = 1 - 0.09 * tz * tz * (3 - 2 * tz);
    return x * fy * fz;
  };
}

/** Glass canopy sculpt: narrower at the roof than at the belt, like a real greenhouse. */
function cabinSculpt(sp) {
  const y0 = Math.min(...sp.cabin.map((pt) => pt[1]));
  const y1 = sp.roofY;
  return (x, y) => {
    const t = clamp01((y - y0) / Math.max(0.2, y1 - y0));
    return x * (1 - CABIN_TAPER * Math.pow(t, 1.2));
  };
}`, 'extrudeProfile');

rep(`  const geos = {
    body: extrudeProfile(sp.body, sp.width, sp.bevelT, sp.bevelS),
    cabin: extrudeProfile(sp.cabin, sp.cabinWidth, sp.cabinBevelT, sp.cabinBevelS),
  };
  geoCache.set(key, geos);
  return geos;`,
`  const geos = {
    body: extrudeProfile(sp.body, sp.width, sp.bevelT, sp.bevelS, bodySculpt(sp)),
    cabin: extrudeProfile(sp.cabin, sp.cabinWidth, sp.cabinBevelT, sp.cabinBevelS, cabinSculpt(sp)),
  };
  geos.cabinTaper = { y0: Math.min(...sp.cabin.map((pt) => pt[1])), y1: sp.roofY, k: CABIN_TAPER };
  geoCache.set(key, geos);
  return geos;`, 'styleGeos');

rep(`    for (const side of [-1, 1]) {
      const pillar = box(0.062, 0.04, pLen, this.paintMat, side * (s.cabinWidth * 0.425), (py0 + py1) / 2, (pz0 + pz1) / 2);
      pillar.rotation.x = pPitch;
      this.shell.add(pillar);
    }`,
`    // The canopy tapers inward toward the roof (tumblehome), so the A-pillars hug that taper
    const cT = geos.cabinTaper || { y0: 0.8, y1: s.roofY, k: 0 };
    const halfCabAt = (yy) => 0.5 * s.cabinWidth * (1 - cT.k * Math.pow(clamp01((yy - cT.y0) / Math.max(0.2, cT.y1 - cT.y0)), 1.2));
    const pw0 = halfCabAt(py0) + 0.008, pw1 = halfCabAt(py1) + 0.008;
    const lean = Math.atan2(pw0 - pw1, Math.max(0.05, py1 - py0));
    for (const side of [-1, 1]) {
      const pillar = box(0.062, 0.04, pLen, this.paintMat, side * (pw0 + pw1) * 0.5, (py0 + py1) / 2, (pz0 + pz1) / 2);
      pillar.rotation.x = pPitch;
      pillar.rotation.z = side * lean;
      this.shell.add(pillar);
    }`, 'pillars');

rep(`      const hx = side * s.width * 0.315;
      this.shell.add(box(s.width * 0.27, 0.11, 0.035, carbon, hx, s.tailY, rearZ + 0.012, false));`,
`      const hx = side * s.width * 0.295;
      this.shell.add(box(s.width * 0.25, 0.11, 0.035, carbon, hx, s.tailY, rearZ + 0.012, false));`, 'tail housing');
rep(`      this.shell.add(box(0.035, 0.1, 0.09, this.brakeMat, side * s.width * 0.44, s.tailY + 0.015, rearZ - 0.035, false));`,
`      this.shell.add(box(0.035, 0.1, 0.09, this.brakeMat, side * s.width * 0.425, s.tailY + 0.015, rearZ - 0.035, false));`, 'tail hook');

fs.writeFileSync(p, s);
console.log('carFactory.js patched');
