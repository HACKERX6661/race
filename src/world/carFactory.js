// High-detail procedural supercar builder with optional GLB override.
// Convention: front of the car faces -Z, ground contact at Y = 0, width along X.
import * as THREE from 'three';
import { assets } from './assetLoader.js';
import { createCarbonTextures } from './textures.js';
import { RIMS, TIRES } from '../core/catalog.js';

const geoCache = new Map();
const matCache = new Map();

// ---------- carbon fiber finish ----------
let carbonTexCache = null;
let carbonTexTried = false;
function getCarbonTex() {
  if (!carbonTexTried) {
    carbonTexTried = true;
    carbonTexCache = createCarbonTextures({ repeat: [10, 10] });
  }
  return carbonTexCache;
}
const CARBON_BASE = new THREE.Color(0xc8ced8);

// ---------- shared helpers ----------

function smoothClosedPath(points) {
  const shape = new THREE.Shape();
  const n = points.length;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const m0 = mid(points[n - 1], points[0]);
  shape.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const m = mid(p, points[(i + 1) % n]);
    shape.quadraticCurveTo(p[0], p[1], m[0], m[1]);
  }
  return shape;
}

/** Extrude a side profile (f = forward, y = up) across the car width. Front ends at -Z. */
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
}

function box(w, h, d, mat, x = 0, y = 0, z = 0, cast = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  return m;
}

function cachedMat(key, make) {
  if (!matCache.has(key)) matCache.set(key, make());
  return matCache.get(key);
}

function sharedMat(name) {
  return cachedMat(name, () => {
    switch (name) {
      case 'glass':
        return new THREE.MeshPhysicalMaterial({
          color: 0x0a1220,
          metalness: 0.2,
          roughness: 0.06,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.7,
          transparent: true,
          opacity: 0.9,
        });
      case 'carbon':
        return new THREE.MeshStandardMaterial({ color: 0x111418, metalness: 0.55, roughness: 0.42, envMapIntensity: 0.9 });
      case 'blackTrim':
        return new THREE.MeshStandardMaterial({ color: 0x0b0d11, metalness: 0.35, roughness: 0.55, envMapIntensity: 0.6 });
      case 'tire':
        return Object.assign(new THREE.MeshStandardMaterial({ color: 0x0c0d10, metalness: 0.0, roughness: 0.94, envMapIntensity: 0.35 }), { userData: { tire: true } });
      case 'tireSlick':
        return Object.assign(new THREE.MeshStandardMaterial({ color: 0x101114, metalness: 0.0, roughness: 0.72, envMapIntensity: 0.5 }), { userData: { tire: true } });
      case 'tireKnobby':
        return Object.assign(new THREE.MeshStandardMaterial({ color: 0x14120f, metalness: 0.0, roughness: 0.98, envMapIntensity: 0.25 }), { userData: { tire: true } });
      case 'disc':
        return new THREE.MeshStandardMaterial({ color: 0xa7adb6, metalness: 0.95, roughness: 0.32, envMapIntensity: 1.0 });
      case 'caliper':
        return new THREE.MeshStandardMaterial({ color: 0xff9f1c, metalness: 0.6, roughness: 0.35, envMapIntensity: 0.9 });
      case 'exhaust':
        return new THREE.MeshStandardMaterial({ color: 0x6f757e, metalness: 1.0, roughness: 0.22, envMapIntensity: 1.2 });
      case 'plate':
        return new THREE.MeshStandardMaterial({ color: 0xd6dbe3, metalness: 0.15, roughness: 0.45, envMapIntensity: 0.8 });
      case 'chromeTrim':
        return new THREE.MeshStandardMaterial({ color: 0xd7dce3, metalness: 1.0, roughness: 0.12, envMapIntensity: 1.3 });
      case 'flame':
        return new THREE.MeshBasicMaterial({
          color: 0x66d9ff,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
      default:
        return new THREE.MeshStandardMaterial({ color: 0x888888 });
    }
  });
}

function getRimDef(id) {
  return RIMS.find((r) => r.id === id) || RIMS[0];
}

function getTireDef(id) {
  return TIRES.find((t) => t.id === id) || TIRES[0];
}

function getRimMat(rims = 'stock') {
  const def = getRimDef(rims);
  return cachedMat(`rim:${def.id}`, () =>
    new THREE.MeshStandardMaterial({
      color: def.color,
      metalness: def.metalness,
      roughness: def.roughness,
      envMapIntensity: 1.25,
      side: THREE.DoubleSide,
    }),
  );
}

function getRimDarkMat(rims = 'stock') {
  const def = getRimDef(rims);
  return cachedMat(`rimdark:${def.id}`, () =>
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(def.color).multiplyScalar(0.38),
      metalness: def.metalness * 0.8,
      roughness: Math.min(0.7, def.roughness + 0.25),
      envMapIntensity: 0.8,
      side: THREE.DoubleSide,
    }),
  );
}

function getTireMatDef(tire = 'stock') {
  const def = getTireDef(tire);
  if (def.tread === 'slick') return sharedMat('tireSlick');
  if (def.tread === 'knobby') return sharedMat('tireKnobby');
  return sharedMat('tire');
}

function wheelGeo(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}
/**
 * Build one complete wheel: tyre carcass + tread pattern + styled rim + brake disc/caliper.
 * `side` is -1 for left wheels, +1 for right wheels (the rim face points to `side * X`).
 */
function buildWheel(pivot, spin, side, z, s, mats) {
  const { tireDef, rimDef, tireMat, discMat, calMat, rimMat, rimDark } = mats;
  const R = s.wheelR * tireDef.radius;
  const W = s.wheelW * tireDef.width;
  const style = rimDef.style;
  const tread = tireDef.tread;
  const out = side;
  const rimMeshes = [];

  const add = (parent, geo, mat, x = 0, y = 0, zz = 0, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, zz);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    if (mat === rimMat) rimMeshes.push(m);
    return m;
  };

  // ---- Tyre carcass ----
  const segs = tread === 'knobby' ? 22 : 28;
  const tireGeo = wheelGeo(`tire:${R.toFixed(4)}:${W.toFixed(4)}:${segs}`, () => {
    const g = new THREE.CylinderGeometry(R, R, W, segs, 1);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  add(spin, tireGeo, tireMat).castShadow = true;

  // Rounded shoulder rings so the tyre reads as rubber, not a flat disc
  const shoulderGeo = wheelGeo(`shoulder:${R.toFixed(4)}:${W.toFixed(4)}`, () => {
    const g = new THREE.TorusGeometry(R * 0.9, Math.min(W * 0.16, R * 0.09), 5, 26);
    g.rotateY(Math.PI / 2);
    return g;
  });
  add(spin, shoulderGeo, tireMat, W * 0.4, 0, 0);
  add(spin, shoulderGeo, tireMat, -W * 0.4, 0, 0);

  // ---- Tread pattern (spins with the wheel) ----
  if (tread === 'groove' || tread === 'street') {
    // Circumferential grooves: thin inset rings around the crown
    const rings = tread === 'street' ? 2 : 3;
    const ringGeo = wheelGeo(`ring:${(R * 1.004).toFixed(4)}:0.028`, () => {
      const g = new THREE.CylinderGeometry(R * 1.004, R * 1.004, 0.028, 26, 1, true);
      g.rotateZ(Math.PI / 2);
      return g;
    });
    for (let i = 0; i < rings; i++) {
      const x = -W * 0.34 + (W * 0.68 * i) / (rings - 1);
      add(spin, ringGeo, rimDark, x);
    }
  } else if (tread === 'vgroove') {
    // Angled chevron blocks across the crown
    const n = 20;
    const bl = (W * 0.86) / 2;
    const blockGeo = wheelGeo(`vblock:${R.toFixed(4)}:${bl.toFixed(4)}`, () => new THREE.BoxGeometry(bl, 0.05, R * 0.12));
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2;
      for (let sgn = -1; sgn <= 1; sgn += 2) {
        const m = add(spin, blockGeo, tireMat, sgn * W * 0.22, Math.cos(ang) * R, Math.sin(ang) * R, ang, sgn * 0.42, 0);
        m.rotation.order = 'XYZ';
      }
    }
  } else if (tread === 'knobby') {
    // Chunky off-road lugs standing proud of the carcass, alternating shoulder lugs
    const n = 16;
    const lugGeo = wheelGeo(`lug:${R.toFixed(4)}:${W.toFixed(4)}`, () => new THREE.BoxGeometry(W * 0.3, 0.085, R * 0.24));
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2;
      const rr = R + 0.032;
      add(spin, lugGeo, tireMat, -W * 0.28, Math.cos(ang) * rr, Math.sin(ang) * rr, ang);
      add(spin, lugGeo, tireMat, W * 0.28, Math.cos(ang + Math.PI / n) * rr, Math.sin(ang + Math.PI / n) * rr, ang + Math.PI / n);
      add(spin, lugGeo, tireMat, 0, Math.cos(ang + Math.PI / (n * 2)) * rr, Math.sin(ang + Math.PI / (n * 2)) * rr, ang + Math.PI / (n * 2));
    }
  }
  // 'slick' → no tread, smooth rubber

  // ---- Rim ----
  const rimScale = style === 'deep-dish' ? 0.7 : style === 'aero-disc' ? 0.75 : style === 'rally' ? 0.66 : 0.68;
  const rimR = R * rimScale;
  const faceX = out * (W * 0.5);

  // Barrel (open-ended cylinder, visible from both sides) + outer lip ring
  const barrelGeo = wheelGeo(`barrel:${rimR.toFixed(4)}:${W.toFixed(4)}`, () => {
    const g = new THREE.CylinderGeometry(rimR, rimR * 0.95, W * 0.92, 24, 1, true);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const barrel = add(spin, barrelGeo, rimDark, -out * W * 0.02);
  barrel.material.side = THREE.DoubleSide;

  const lipT = style === 'deep-dish' ? R * 0.085 : R * 0.035;
  const lipGeo = wheelGeo(`lip:${rimR.toFixed(4)}:${lipT.toFixed(4)}`, () => {
    const g = new THREE.TorusGeometry(rimR, lipT, 7, 26);
    g.rotateY(Math.PI / 2);
    return g;
  });
  add(spin, lipGeo, rimMat, faceX - out * 0.006);

  const spokeDepth = Math.min(0.06, W * 0.22);
  const spokeX = out * (W * 0.5 - spokeDepth * 0.55);
  let nozzleRot = 0;

  const addSpokeSet = (count, halfWidth, pairing, len, baseTilt = 0) => {
    const g = wheelGeo(`spoke:${len.toFixed(4)}:${spokeDepth.toFixed(4)}:${halfWidth.toFixed(4)}`, () => new THREE.BoxGeometry(spokeDepth, len, halfWidth));
    for (let k = 0; k < count; k++) {
      const base = (k / count) * Math.PI + baseTilt;
      for (const sg of pairing) {
        // Only the inboard pair sits slightly lower so twin spokes read as a split 'Y'
        const m = add(spin, g, rimMat, spokeX - (sg !== 0 && pairing.length > 1 ? out * 0.012 * Math.sign(sg) : 0), 0, 0, base + sg * 0.115, 0, 0);
        m.castShadow = false;
      }
    }
  };

  if (style === 'spoke') {
    addSpokeSet(5, rimR * 0.15, [0], rimR * 1.86);
  } else if (style === 'mesh') {
    addSpokeSet(7, rimR * 0.095, [0], rimR * 1.88);
  } else if (style === 'split') {
    addSpokeSet(5, rimR * 0.08, [-1, 1], rimR * 1.86);
  } else if (style === 'rally') {
    addSpokeSet(6, rimR * 0.2, [0], rimR * 1.82);
  } else if (style === 'turbine') {
    const bladeGeo = wheelGeo(`blade:${rimR.toFixed(4)}:${spokeDepth.toFixed(4)}`, () => new THREE.BoxGeometry(spokeDepth, rimR * 1.84, rimR * 0.2));
    for (let k = 0; k < 9; k++) {
      const ang = (k / 9) * Math.PI * 2;
      // pitch around Y first, then spin around X → turbine blades
      add(spin, bladeGeo, rimMat, spokeX - out * 0.006, 0, 0, ang, out * 0.55, 0);
    }
  } else if (style === 'deep-dish') {
    const dishGeo = wheelGeo(`dish:${rimR.toFixed(4)}:${W.toFixed(4)}`, () => {
      const g = new THREE.CylinderGeometry(rimR * 0.985, rimR * 0.6, W * 0.36, 24, 1, true);
      g.rotateZ(Math.PI / 2);
      return g;
    });
    const dish = add(spin, dishGeo, rimMat, faceX - out * W * 0.18);
    dish.material.side = THREE.DoubleSide;
    const starLen = rimR * 1.22;
    const starGeo = wheelGeo(`star:${starLen.toFixed(4)}:${spokeDepth.toFixed(4)}:${(rimR * 0.2).toFixed(4)}`, () => new THREE.BoxGeometry(spokeDepth, starLen, rimR * 0.2));
    const starX = out * (W * 0.5 - W * 0.33 - spokeDepth * 0.5);
    for (let k = 0; k < 5; k++) add(spin, starGeo, rimMat, starX, 0, 0, (k / 5) * Math.PI, 0, 0);
  } else if (style === 'aero-disc') {
    const coverGeo = wheelGeo(`cover:${rimR.toFixed(4)}:${W.toFixed(4)}`, () => {
      const g = new THREE.CylinderGeometry(rimR * 0.97, rimR * 0.99, 0.035, 28);
      g.rotateZ(Math.PI / 2);
      return g;
    });
    add(spin, coverGeo, rimMat, faceX - out * 0.045);
    const slotGeo = wheelGeo(`slot:${rimR.toFixed(4)}`, () => new THREE.BoxGeometry(0.032, rimR * 0.4, rimR * 0.12));
    for (let k = 0; k < 3; k++) add(spin, slotGeo, rimDark, faceX - out * 0.022, 0, 0, (k / 3) * Math.PI * 2 + 0.4, 0, 0);
  }
  nozzleRot = 0;
  void nozzleRot;

  // Centre cap
  const hubGeo = wheelGeo(`hub:${rimR.toFixed(4)}:${W.toFixed(4)}`, () => {
    const g = new THREE.CylinderGeometry(rimR * 0.26, rimR * 0.3, 0.055, 16);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  add(spin, hubGeo, style === 'aero-disc' ? rimDark : rimDark, faceX - out * 0.018);

  // Brake disc (spins) + caliper (static on the upright)
  const discGeo = wheelGeo(`brakedisc:${R.toFixed(4)}`, () => {
    const g = new THREE.CylinderGeometry(R * 0.52, R * 0.52, 0.035, 20);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  add(pivot, discGeo, discMat, -out * W * 0.16, 0, 0);
  const calGeo = wheelGeo(`caliper:${R.toFixed(4)}`, () => new THREE.BoxGeometry(0.07, R * 0.42, R * 0.25));
  add(pivot, calGeo, calMat, -out * W * 0.16, R * 0.12, R * 0.36);

  return { R, W, trackX: s.width / 2 - W / 2 + 0.045, rimMeshes };
}

let blobTex = null;
function getBlobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

// ---------- style specifications ----------
// Profiles are [forward, height] points, smoothed into closed loops.
// forward > 0 points toward the nose (-Z in world after extrusion).

const STYLE_SPECS = {
  coupe: {
    glbKeys: ['supercar', 'coupe'],
    body: [
      [-2.06, 0.25], [-1.0, 0.2], [0.8, 0.2], [1.94, 0.23], [2.2, 0.4], [2.12, 0.62],
      [1.78, 0.74], [0.98, 0.84], [-0.08, 0.92], [-1.02, 0.95], [-1.84, 0.9], [-2.12, 0.72], [-2.1, 0.44],
    ],
    cabin: [[0.96, 0.8], [0.5, 1.05], [-0.1, 1.25], [-0.8, 1.26], [-1.3, 1.15], [-1.74, 0.87], [-0.9, 0.8]],
    width: 1.9, cabinWidth: 1.46, wheelR: 0.345, wheelW: 0.26, axleF: 1.38, axleR: -1.36,
    roofFront: -0.16, roofRear: -0.74, roofY: 1.26, deckY: 0.9, deckZ: 2.0, tailY: 0.74,
    wingSpan: 1.5, bevelT: 0.17, bevelS: 0.09, cabinBevelT: 0.2, cabinBevelS: 0.13,
    headlightY: 0.62, headlightZ: -2.2, intakeY: 0.34, intakeZ: -2.19,
  },
  tuner: {
    glbKeys: ['supercar', 'tuner'],
    body: [
      [-2.04, 0.26], [-1.0, 0.2], [0.85, 0.2], [1.94, 0.24], [2.18, 0.42], [2.1, 0.64],
      [1.76, 0.78], [1.0, 0.88], [0.0, 0.94], [-1.0, 0.96], [-1.86, 0.9], [-2.1, 0.72], [-2.08, 0.44],
    ],
    cabin: [[1.0, 0.84], [0.56, 1.08], [0.02, 1.27], [-0.72, 1.28], [-1.2, 1.2], [-1.82, 0.9], [-0.9, 0.84]],
    width: 1.86, cabinWidth: 1.44, wheelR: 0.35, wheelW: 0.27, axleF: 1.36, axleR: -1.34,
    roofFront: -0.08, roofRear: -0.66, roofY: 1.28, deckY: 0.92, deckZ: 2.0, tailY: 0.76,
    wingSpan: 1.62, bevelT: 0.16, bevelS: 0.085, cabinBevelT: 0.19, cabinBevelS: 0.12,
    headlightY: 0.64, headlightZ: -2.19, intakeY: 0.36, intakeZ: -2.18,
  },
  muscle: {
    glbKeys: ['muscle', 'supercar'],
    body: [
      [-2.4, 0.27], [-1.2, 0.21], [1.0, 0.21], [2.26, 0.25], [2.52, 0.44], [2.46, 0.68],
      [2.1, 0.82], [1.15, 0.9], [0.35, 0.94], [-0.7, 0.97], [-1.6, 0.98], [-2.3, 0.94], [-2.46, 0.76], [-2.42, 0.46],
    ],
    cabin: [[0.62, 0.9], [0.16, 1.12], [-0.34, 1.27], [-0.98, 1.28], [-1.36, 1.18], [-1.78, 0.92], [-0.9, 0.88]],
    width: 2.0, cabinWidth: 1.54, wheelR: 0.38, wheelW: 0.3, axleF: 1.52, axleR: -1.52,
    roofFront: -0.42, roofRear: -0.9, roofY: 1.28, deckY: 0.95, deckZ: 2.18, tailY: 0.78,
    wingSpan: 1.52, bevelT: 0.16, bevelS: 0.08, cabinBevelT: 0.2, cabinBevelS: 0.12,
    headlightY: 0.66, headlightZ: -2.48, intakeY: 0.38, intakeZ: -2.5,
  },
  rally: {
    glbKeys: ['rally', 'suv'],
    body: [
      [-2.02, 0.34], [-1.0, 0.28], [0.9, 0.28], [1.92, 0.3], [2.16, 0.48], [2.1, 0.72],
      [1.78, 0.86], [1.04, 0.95], [0.2, 1.0], [-0.9, 1.02], [-1.86, 0.98], [-2.08, 0.82], [-2.06, 0.5],
    ],
    cabin: [[1.02, 0.92], [0.6, 1.16], [0.14, 1.36], [-0.82, 1.38], [-1.52, 1.32], [-1.95, 0.94], [-0.9, 0.9]],
    width: 1.92, cabinWidth: 1.56, wheelR: 0.39, wheelW: 0.3, axleF: 1.36, axleR: -1.34,
    roofFront: 0.02, roofRear: -0.72, roofY: 1.38, deckY: 0.98, deckZ: 2.0, tailY: 0.84,
    wingSpan: 1.7, bevelT: 0.16, bevelS: 0.085, cabinBevelT: 0.2, cabinBevelS: 0.12,
    headlightY: 0.72, headlightZ: -2.15, intakeY: 0.42, intakeZ: -2.16, roofScoop: true, rallyLights: true,
  },
  gt3: {
    glbKeys: ['gt3', 'racetrack'],
    body: [
      [-2.32, 0.2], [-1.0, 0.16], [0.9, 0.15], [2.14, 0.18], [2.42, 0.32], [2.38, 0.52],
      [2.02, 0.66], [1.02, 0.8], [-0.05, 0.9], [-1.1, 0.96], [-2.05, 0.9], [-2.38, 0.68], [-2.32, 0.4],
    ],
    cabin: [[1.05, 0.76], [0.5, 1.02], [-0.12, 1.18], [-0.82, 1.2], [-1.4, 1.1], [-2.02, 0.84], [-1.0, 0.76]],
    width: 2.08, cabinWidth: 1.5, wheelR: 0.37, wheelW: 0.31, axleF: 1.42, axleR: -1.42,
    roofFront: -0.2, roofRear: -0.78, roofY: 1.2, deckY: 0.92, deckZ: 2.14, tailY: 0.76,
    wingSpan: 1.92, bevelT: 0.17, bevelS: 0.09, cabinBevelT: 0.22, cabinBevelS: 0.13,
    headlightY: 0.56, headlightZ: -2.35, intakeY: 0.3, intakeZ: -2.38, raceLivery: true,
  },
  hyper: {
    glbKeys: ['hypercar', 'supercar'],
    body: [
      [-2.34, 0.2], [-1.0, 0.15], [0.95, 0.14], [2.14, 0.17], [2.4, 0.3], [2.36, 0.5],
      [2.04, 0.64], [1.02, 0.78], [-0.05, 0.88], [-1.15, 0.93], [-2.08, 0.88], [-2.4, 0.66], [-2.36, 0.4],
    ],
    cabin: [[1.06, 0.74], [0.46, 1.0], [-0.14, 1.15], [-0.86, 1.17], [-1.46, 1.07], [-2.06, 0.82], [-1.0, 0.74]],
    width: 2.1, cabinWidth: 1.54, wheelR: 0.37, wheelW: 0.32, axleF: 1.42, axleR: -1.4,
    roofFront: -0.2, roofRear: -0.82, roofY: 1.17, deckY: 0.9, deckZ: 2.14, tailY: 0.74,
    wingSpan: 1.86, bevelT: 0.18, bevelS: 0.095, cabinBevelT: 0.23, cabinBevelS: 0.135,
    headlightY: 0.54, headlightZ: -2.33, intakeY: 0.28, intakeZ: -2.36, hyperFin: true,
  },
};

function styleGeos(style) {
  if (geoCache.has(style)) return geoCache.get(style);
  const spec = STYLE_SPECS[style] || STYLE_SPECS.coupe;
  const geos = {
    body: extrudeProfile(spec.body, spec.width, spec.bevelT, spec.bevelS),
    cabin: extrudeProfile(spec.cabin, spec.cabinWidth, spec.cabinBevelT, spec.cabinBevelS),
  };
  geoCache.set(style, geos);
  return geos;
}

export function makePaintMaterial(paint = '#1d4ed8', finish = 'metallic') {
  const base = new THREE.Color(paint);
  const mat = new THREE.MeshPhysicalMaterial({
    color: base.clone(),
    metalness: 0.8,
    roughness: 0.3,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.15,
  });
  mat.userData.paintColor = base;
  try {
    applyFinish(mat, finish);
  } catch (err) {
    console.warn('[car] finish failed, using metallic fallback', err);
    applyFinish(mat, 'metallic');
  }
  return mat;
}

function applyFinish(mat, finish) {
  const paint = mat.userData.paintColor || mat.color.clone();
  const carbon = finish === 'carbon' ? getCarbonTex() : null;
  if (finish === 'carbon' && carbon) {
    // Woven carbon body: tinted graphite weave under a thick clearcoat
    mat.map = carbon.map;
    mat.normalMap = carbon.normalMap;
    mat.roughnessMap = carbon.roughnessMap;
    if (mat.normalScale) mat.normalScale.set(0.45, 0.45);
    mat.color.copy(paint).lerp(CARBON_BASE, 0.42);
    mat.metalness = 0.26; // carbon weave is dielectric fibre under a clearcoat, not chrome
    mat.roughness = 0.52; // modulated by the weave roughness map (resin crowns are glossy)
    mat.clearcoat = 1.0;
    mat.clearcoatRoughness = 0.028;
    mat.envMapIntensity = 1.35;
    mat.userData.finish = 'carbon';
  } else {
    if (mat.map || mat.normalMap || mat.roughnessMap) {
      mat.map = null;
      mat.normalMap = null;
      mat.roughnessMap = null;
    }
    mat.color.copy(paint);
    if (finish === 'matte') {
      mat.metalness = 0.35;
      mat.roughness = 0.72;
      mat.clearcoat = 0.12;
      mat.clearcoatRoughness = 0.5;
      mat.envMapIntensity = 0.9;
    } else if (finish === 'chrome') {
      mat.metalness = 1.0;
      mat.roughness = 0.045;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.03;
      mat.envMapIntensity = 1.75;
    } else {
      mat.metalness = 0.82;
      mat.roughness = 0.27;
      mat.clearcoat = 1.0;
      mat.clearcoatRoughness = 0.05;
      mat.envMapIntensity = 1.2;
    }
    mat.userData.finish = finish === 'matte' || finish === 'chrome' ? finish : 'metallic';
  }
  // Remember dry-state values so the wet-look pass can restore them after driving through puddles
  mat.userData.baseRough = mat.roughness;
  mat.userData.baseCCR = mat.clearcoatRoughness;
  mat.userData.baseEnv = mat.envMapIntensity;
  mat.needsUpdate = true;
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }

// ---------- CarVisual ----------

export class CarVisual {
  constructor(style = 'coupe', look = {}, opts = {}) {
    this.style = STYLE_SPECS[style] ? style : 'coupe';
    this.spec = STYLE_SPECS[this.style];
    this.opts = opts;
    this.group = new THREE.Group();
    this.group.name = 'car';
    this.shell = new THREE.Group(); // body shell (rolls / pitches)
    this.group.add(this.shell);

    this.wheels = [];
    this.rimMeshes = [];
    this.spinAngle = 0;
    this.steerAngle = 0;
    this.brakeLevel = 0;
    this.boostLevel = 0;
    this.flames = [];
    this.usingGLB = false;
    this.wetness = 0;      // current wet-look blend (0..1)
    this.wetTarget = 0;
    this.fallback = false;
    this.paintMat = makePaintMaterial(look.paint || '#1d4ed8', look.finish || 'metallic');
    // Per-car lower-chassis trim (splitter / skirts / diffuser) so puddle wetness can gloss it
    this.underMat = new THREE.MeshStandardMaterial({
      color: 0x0d1015,
      metalness: 0.5,
      roughness: 0.52,
      envMapIntensity: 0.8,
    });
    this.brakeMat = new THREE.MeshStandardMaterial({
      color: 0x310508,
      emissive: new THREE.Color(0xff1616),
      emissiveIntensity: 1.2,
      roughness: 0.35,
      metalness: 0.1,
    });
    this.headMat = new THREE.MeshStandardMaterial({
      color: 0xdfe9ff,
      emissive: new THREE.Color(0xd9e8ff),
      emissiveIntensity: opts.headlightsOn === false ? 0.2 : 2.4,
      roughness: 0.2,
      metalness: 0.2,
    });
    this.spoilerGroup = new THREE.Group();
    this.shell.add(this.spoilerGroup);
    this._contact = null;
    this._glbRoot = null;

    // Safe build: any failure inside the detailed builder falls back to a simple, always-visible car
    try {
      this._build(look);
    } catch (err) {
      console.warn('[car] detailed build failed, using fallback mesh', err);
      this._buildFallback();
    }
    if (!this._built) this._buildFallback();
    try {
      this.setSpoiler(look.spoiler || 'gt');
    } catch (err) {
      console.warn('[car] spoiler build skipped', err);
    }
  }

  /** Ultra-safe fallback car: a few boxes + cylinders, guaranteed visible with the paint material. */
  _buildFallback() {
    this.fallback = true;
    for (const c of [...this.shell.children]) {
      if (c !== this.spoilerGroup) this.shell.remove(c);
    }
    this.flames = [];
    this.wheels = [];
    const s = this.spec;
    const paint = this.paintMat;
    const trim = sharedMat('blackTrim');
    const L = 4.3;
    const W = s.width || 1.9;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, 0.62, L), paint);
    body.position.set(0, 0.52, 0);
    body.castShadow = true;
    this.shell.add(body);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(W * 0.8, 0.46, L * 0.44), sharedMat('glass'));
    cabin.position.set(0, 1.02, 0.1);
    cabin.castShadow = true;
    this.shell.add(cabin);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(W * 0.92, 0.3, 0.5), this.underMat);
    nose.position.set(0, 0.28, -L / 2 - 0.1);
    this.shell.add(nose);
    // Wheels
    try {
      this.wheels = [];
      const wheelR = s.wheelR || 0.36;
      const wheelW = s.wheelW || 0.28;
      const geo = new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 16);
      geo.rotateZ(Math.PI / 2);
      for (const front of [true, false]) {
        for (const side of [-1, 1]) {
          const pivot = new THREE.Group();
          pivot.position.set(side * (W / 2 - 0.04), wheelR, front ? -1.38 : 1.38);
          const spin = new THREE.Mesh(geo, sharedMat('tire'));
          spin.castShadow = true;
          pivot.add(spin);
          this.group.add(pivot);
          this.wheels.push({ pivot, spin, front, side });
        }
      }
    } catch { /* wheels optional */ }
    this._built = true;
  }

  _build(look) {
    const spec = this.spec;

    // Contact shadow blob (grounding)
    const shadowMat = new THREE.MeshBasicMaterial({
      map: getBlobTexture(),
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    // Tight, dark contact shadow directly under the tyres so the car sits firmly on the road
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(spec.width + 0.85, 5.7), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    shadow.renderOrder = 1;
    this.group.add(shadow);
    this._contact = shadow;

    // Subtle cool sky rim light that travels with the car (keeps the silhouette crisp, especially at night)
    const rimLight = new THREE.PointLight(0x9cc6ff, 3.2, 6.5, 2.0);
    rimLight.position.set(0, 2.5, 0.4);
    this.group.add(rimLight);
    this._rimLight = rimLight;

    // Try a GLB override first when allowed (never in low-detail multi-car modes unless configured)
    let glb = null;
    if (!this.opts.noGLB) {
      try {
        for (const key of spec.glbKeys) {
          if (assets.has(key)) {
            glb = assets.get(key);
            if (glb) break;
          }
        }
      } catch (err) {
        console.warn('[car] GLB lookup failed, using procedural model', err);
        glb = null;
      }
    }

    let usingGlb = false;
    if (glb) {
      try {
        this.usingGLB = true;
        this._glbRoot = glb;
        // Fit GLB to our car length footprint
        const len = Math.abs(spec.axleF - spec.axleR) + spec.wheelR * 2 + 0.5;
        const size = glb.userData.size || new THREE.Vector3(len, 1.2, len);
        const s = len / Math.max(0.001, size.z || size.x || len);
        glb.scale.multiplyScalar(s);
        glb.position.y = 0;
        this.shell.add(glb);
        // Re-tint paint-ish meshes when possible
        const paintMeshes = [];
        glb.traverse((o) => {
          if (o.isMesh && o.material) {
            const n = `${o.name} ${o.material.name || ''}`.toLowerCase();
            if (/(paint|body|shell|car_body)/.test(n)) paintMeshes.push(o);
          }
        });
        this.paintMeshes = paintMeshes;
        paintMeshes.forEach((m) => { m.material = this.paintMat; });
        usingGlb = true;
      } catch (err) {
        // Broken GLB: drop it and build the procedural car instead (never leave the player invisible)
        console.warn('[car] GLB setup failed, falling back to procedural model', err);
        if (glb && glb.parent === this.shell) this.shell.remove(glb);
        this.usingGLB = false;
        this._glbRoot = null;
        this.paintMeshes = [];
      }
    }
    if (!usingGlb) {
      this._buildProcedural(look);
    }

    this._buildWheels(look);

    // Generic soft name tag anchor (used by multiplayer / rivals)
    this.anchorY = 1.75;
    this._built = true;
  }

  _buildProcedural() {
    const s = this.spec;
    const geos = styleGeos(this.style);
    const carbon = sharedMat('carbon');
    const trim = sharedMat('blackTrim');
    const glass = sharedMat('glass');

    // Main painted body
    const body = new THREE.Mesh(geos.body, this.paintMat);
    body.castShadow = true;
    body.receiveShadow = true;
    this.shell.add(body);

    // Glass canopy / greenhouse
    const cabin = new THREE.Mesh(geos.cabin, glass);
    cabin.castShadow = true;
    this.shell.add(cabin);

    // Painted roof panel over the glass canopy
    const roofLen = Math.abs(s.roofRear - s.roofFront) + 0.12;
    const roofZ = -(s.roofFront + s.roofRear) / 2;
    const roof = box(s.cabinWidth * 0.74, 0.05, roofLen, this.paintMat, 0, s.roofY + 0.005, roofZ);
    roof.castShadow = true;
    this.shell.add(roof);

    // A-pillars (painted) hugging the real glass leading edge — no more bars poking through the hood
    const cabF = s.cabin[0];
    const roofF = s.cabin[2];
    const pz0 = -cabF[0] - 0.02, py0 = cabF[1] + 0.03;
    const pz1 = -roofF[0] + 0.02, py1 = roofF[1] - 0.035;
    const pLen = Math.hypot(pz1 - pz0, py1 - py0) + 0.02;
    const pPitch = -Math.atan2(py1 - py0, pz1 - pz0);
    for (const side of [-1, 1]) {
      const pillar = box(0.062, 0.04, pLen, this.paintMat, side * (s.cabinWidth * 0.425), (py0 + py1) / 2, (pz0 + pz1) / 2);
      pillar.rotation.x = pPitch;
      this.shell.add(pillar);
    }

    // Front splitter
    const frontZ = -Math.max(...s.body.map((p) => p[0]));
    const rearZ = -Math.min(...s.body.map((p) => p[0]));
    const splitter = box(s.width * 0.94, 0.045, 0.42, this.underMat, 0, 0.135, frontZ + 0.1);
    this.shell.add(splitter);
    // Splitter end fences
    for (const side of [-1, 1]) {
      this.shell.add(box(0.035, 0.1, 0.4, carbon, side * s.width * 0.46, 0.185, frontZ + 0.12));
    }

    // Front grille / lower intake
    this.shell.add(box(s.width * 0.52, 0.15, 0.07, trim, 0, s.intakeY, s.intakeZ, false));
    // Side brake ducts
    for (const side of [-1, 1]) {
      this.shell.add(box(0.3, 0.12, 0.06, trim, side * s.width * 0.3, s.intakeY + 0.03, s.intakeZ + 0.02, false));
    }

    // Headlights: slim angled LED blades
    for (const side of [-1, 1]) {
      const hl = box(0.42, 0.065, 0.09, this.headMat, side * (s.width / 2 - 0.38), s.headlightY, s.headlightZ, false);
      hl.rotation.z = side * -0.16;
      hl.rotation.y = side * -0.22;
      this.shell.add(hl);
      // DRL accent strip
      const drl = box(0.26, 0.022, 0.05, this.headMat, side * (s.width / 2 - 0.4), s.headlightY - 0.075, s.headlightZ - 0.01, false);
      drl.rotation.z = side * -0.16;
      this.shell.add(drl);
    }

    // Sloped hood vents
    const hoodY = s.body[7][1] + 0.015;
    for (const side of [-1, 1]) {
      const vent = box(0.22, 0.025, 0.5, trim, side * 0.36, hoodY + 0.02, -(s.body[7][0] + 0.42), false);
      vent.rotation.x = 0.12;
      this.shell.add(vent);
    }

    // Side skirts
    const skirtLen = s.axleF - s.axleR - s.wheelR * 2 - 0.12;
    for (const side of [-1, 1]) {
      this.shell.add(box(0.09, 0.1, skirtLen, this.underMat, side * (s.width / 2 - 0.01), 0.2, -(s.axleF + s.axleR) / 2));
    }

    // Door mirrors: short stalk, sculpted housing and a real glass face on the rear
    const beltY = cabF[1] + 0.1;
    const mz = -0.58;
    for (const side of [-1, 1]) {
      const mx = side * (s.width / 2 - 0.13);
      this.shell.add(box(0.13, 0.024, 0.05, trim, mx + side * 0.045, beltY + 0.005, mz, false));
      const cap = box(0.165, 0.085, 0.105, this.paintMat, mx + side * 0.1, beltY + 0.04, mz - 0.012);
      cap.rotation.y = side * -0.16;
      this.shell.add(cap);
      this.shell.add(box(0.125, 0.06, 0.012, sharedMat('chromeTrim'), mx + side * 0.1, beltY + 0.04, mz + 0.044, false));
    }

    // Rear diffuser: dark tunnel + carbon fins that stand proud of the bumper
    this.shell.add(box(s.width * 0.76, 0.11, 0.3, this.underMat, 0, 0.235, rearZ - 0.02));
    this.shell.add(box(s.width * 0.8, 0.19, 0.06, carbon, 0, 0.31, rearZ + 0.015));
    for (let i = -2; i <= 2; i++) {
      const fin = box(0.028, 0.2, 0.4, carbon, i * s.width * 0.125, 0.205, rearZ + 0.06);
      fin.rotation.x = -0.12;
      this.shell.add(fin);
    }

    // Quad chrome exhaust tips (two per side) with dark inner bores
    const tipGeo = new THREE.CylinderGeometry(0.048, 0.052, 0.2, 16, 1, true);
    tipGeo.rotateX(Math.PI / 2);
    const boreGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.05, 14, 1, true);
    boreGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      for (const off of [-0.072, 0.072]) {
        const ex = new THREE.Mesh(tipGeo, sharedMat('chromeTrim'));
        ex.position.set(side * 0.3 + off, 0.3, rearZ + 0.07);
        this.shell.add(ex);
        const bore = new THREE.Mesh(boreGeo, sharedMat('blackTrim'));
        bore.position.set(side * 0.3 + off, 0.3, rearZ + 0.02);
        this.shell.add(bore);
      }
      // Nitro flame cone (hidden unless boosting)
      const flameGeo = new THREE.ConeGeometry(0.062, 0.6, 10, 1, true);
      flameGeo.rotateX(Math.PI / 2);
      const flame = new THREE.Mesh(flameGeo, sharedMat('flame'));
      flame.position.set(side * 0.3, 0.3, rearZ + 0.36);
      flame.visible = false;
      this.shell.add(flame);
      this.flames.push(flame);
    }

    // ---- micro details: the small last-stitch touches ----
    // Shark-fin antenna on the rear of the roof
    const fin = box(0.032, 0.07, 0.2, trim, 0, s.roofY + 0.058, roofZ - roofLen * 0.3);
    fin.rotation.x = -0.38;
    this.shell.add(fin);
    // Flush chrome door handles on both flanks
    for (const side of [-1, 1]) this.shell.add(box(0.026, 0.026, 0.16, sharedMat('chromeTrim'), side * (s.width / 2 + 0.004), s.deckY - 0.07, 0.26, false));
    // Resting wipers tucked at the base of the windshield
    for (const side of [-1, 1]) {
      const w = box(0.44, 0.016, 0.026, trim, side * 0.24, cabF[1] + 0.05, -cabF[0] + 0.085, false);
      w.rotation.z = side * 0.1;
      w.rotation.x = 0.24;
      this.shell.add(w);
    }
    // Rear badge, amber side repeaters and a red front tow strap
    this.shell.add(box(0.1, 0.034, 0.012, sharedMat('chromeTrim'), 0, s.tailY - 0.12, rearZ + 0.042, false));
    for (const side of [-1, 1]) this.shell.add(box(0.012, 0.03, 0.1, sharedMat('caliper'), side * (s.width / 2 + 0.006), cabF[1] - 0.2, -s.axleF + 0.72, false));

    // Small recessed license plate: dark frame + pale plate
    this.shell.add(box(0.52, 0.2, 0.035, carbon, 0, 0.47, rearZ + 0.035));
    this.shell.add(box(0.42, 0.125, 0.02, sharedMat('plate'), 0, 0.47, rearZ + 0.06, false));

    // Split LED taillights: dark lens housing with a sculpted outer blade + inner slash per side
    for (const side of [-1, 1]) {
      const hx = side * s.width * 0.315;
      this.shell.add(box(s.width * 0.27, 0.11, 0.035, carbon, hx, s.tailY, rearZ + 0.012, false));
      const outer = box(s.width * 0.2, 0.034, 0.04, this.brakeMat, hx + side * s.width * 0.02, s.tailY + 0.012, rearZ + 0.04, false);
      outer.rotation.z = side * -0.07;
      this.shell.add(outer);
      const inner = box(s.width * 0.085, 0.03, 0.04, this.brakeMat, hx - side * s.width * 0.095, s.tailY - 0.03, rearZ + 0.04, false);
      inner.rotation.z = side * -0.2;
      this.shell.add(inner);
      // Outer corner hook wrapping onto the quarter panel
      this.shell.add(box(0.035, 0.1, 0.09, this.brakeMat, side * s.width * 0.44, s.tailY + 0.015, rearZ - 0.035, false));
    }
    // High-mount brake strip on rear glass edge
    this.shell.add(box(s.cabinWidth * 0.42, 0.022, 0.035, this.brakeMat, 0, s.roofY - 0.12, rearZ - 1.02, false));

    // Rear deck grille / engine cover slats
    const deckZ = -s.deckZ + 0.55;
    for (let i = 0; i < 4; i++) {
      const slat = box(s.cabinWidth * 0.6, 0.02, 0.08, trim, 0, s.deckY + 0.02 - i * 0.008, deckZ + 0.28 - i * 0.14, false);
      slat.rotation.x = -0.06;
      this.shell.add(slat);
    }

    // Style-specific extras
    if (s.roofScoop) {
      const scoop = box(0.36, 0.09, 0.42, this.paintMat, 0, s.roofY + 0.06, roofZ - 0.12);
      this.shell.add(scoop);
      this.shell.add(box(0.28, 0.04, 0.06, trim, 0, s.roofY + 0.07, roofZ - 0.34, false));
    }
    if (s.rallyLights) {
      // Light pod on the hood edge
      for (let i = -1; i <= 1; i++) {
        const lampGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.06, 16);
        lampGeo.rotateX(Math.PI / 2);
        const lamp = new THREE.Mesh(lampGeo, this.headMat);
        lamp.position.set(i * 0.24, 0.88, -2.1);
        this.shell.add(lamp);
      }
    }
    if (s.raceLivery) {
      // Contrasting racing stripe on hood/roof + big side intake
      const stripeMat = sharedMat('blackTrim');
      const stripe = box(0.3, 0.03, 1.5, stripeMat, 0, 0.815, -0.7, false);
      stripe.rotation.x = 0.14;
      this.shell.add(stripe);
      for (const side of [-1, 1]) {
        this.shell.add(box(0.05, 0.26, 0.62, stripeMat, side * (s.width / 2 - 0.005), 0.62, 0.55, false));
        this.shell.add(box(0.05, 0.24, 0.5, stripeMat, side * (s.width / 2 - 0.005), 0.6, -0.62, false));
      }
    }
    if (s.hyperFin) {
      // Shark fin connecting roof to rear deck
      const fin = box(0.035, 0.2, 0.9, this.paintMat, 0, s.deckY + 0.14, -1.55);
      fin.rotation.x = 0.16;
      this.shell.add(fin);
    }
  }

  _buildWheels(look) {
    const s = this.spec;
    const rimId = look.rims || 'stock';
    const tireId = look.tires || 'stock';
    const mats = {
      tireDef: getTireDef(tireId),
      rimDef: getRimDef(rimId),
      tireMat: getTireMatDef(tireId),
      rimMat: getRimMat(rimId),
      rimDark: getRimDarkMat(rimId),
      discMat: sharedMat('disc'),
      calMat: sharedMat('caliper'),
    };

    const positions = [
      { x: -1, z: -s.axleF, front: true },
      { x: 1, z: -s.axleF, front: true },
      { x: -1, z: -s.axleR, front: false },
      { x: 1, z: -s.axleR, front: false },
    ];
    for (const p of positions) {
      const pivot = new THREE.Group();
      const spin = new THREE.Group();
      const dims = buildWheel(pivot, spin, p.x, p.z, s, mats);
      pivot.position.set(p.x * dims.trackX, dims.R, p.z);
      pivot.add(spin);
      this.group.add(pivot);
      for (const m of dims.rimMeshes) this.rimMeshes.push(m);
      this.wheels.push({ pivot, spin, front: p.front, side: p.x, radius: dims.R });
    }
  }

  // ---------- customization ----------

  setLook({ paint, finish, spoiler, rims, tires } = {}) {
    if (paint) {
      this.paintMat.userData.paintColor = new THREE.Color(paint);
      this.paintMat.color.set(paint);
    }
    const nextFinish = finish || this.paintMat.userData.finish || 'metallic';
    if (paint || finish) {
      try {
        applyFinish(this.paintMat, nextFinish);
      } catch (err) {
        console.warn('[car] finish switch failed, keeping current finish', err);
      }
      this._applyWetness(true);
    }
    if (spoiler) this.setSpoiler(spoiler);
    if (rims) {
      const mat = getRimMat(rims);
      this.rimMeshes.forEach((m) => { m.material = mat; });
    }
    if (tires) {
      const tm = getTireMatDef(tires);
      this.group.traverse((o) => {
        if (o.isMesh && o.material && o.material.userData && o.material.userData.tire) o.material = tm;
      });
    }
  }

  setSpoiler(type = 'gt') {
    const s = this.spec;
    const g = this.spoilerGroup;
    while (g.children.length) {
      const c = g.children.pop();
      if (c.geometry) c.geometry.dispose();
    }
    g.position.set(0, 0, 0);
    g.rotation.set(0, 0, 0);

    const carbon = sharedMat('carbon');
    const deckY = s.deckY;
    const baseZ = s.deckZ - 0.42;

    if (type === 'ducktail') {
      const lip = box(s.width * 0.84, 0.055, 0.26, this.paintMat, 0, deckY + 0.06, baseZ - 0.06);
      lip.rotation.x = 0.3;
      g.add(lip);
      const under = box(s.width * 0.84, 0.03, 0.1, carbon, 0, deckY + 0.01, baseZ - 0.16);
      under.rotation.x = 0.3;
      g.add(under);
      return;
    }

    const isSwan = type === 'swan';
    const wingY = deckY + (isSwan ? 0.42 : 0.3);
    const wingZ = baseZ - (isSwan ? 0.16 : 0.08);
    const span = s.wingSpan * (isSwan ? 1.08 : 1);
    const chord = isSwan ? 0.4 : 0.34;

    // Uprights
    for (const side of [-1, 1]) {
      const ux = side * s.width * (isSwan ? 0.24 : 0.28);
      if (isSwan) {
        // Swan-neck: sweeps up and over the wing
        const stalk = box(0.045, wingY - deckY + 0.12, 0.11, carbon, ux, deckY + (wingY - deckY) / 2 + 0.03, wingZ + 0.1);
        stalk.rotation.x = -0.34;
        g.add(stalk);
        const hook = box(0.045, 0.07, 0.32, carbon, ux, wingY + 0.075, wingZ);
        hook.rotation.x = 0.08;
        g.add(hook);
      } else {
        g.add(box(0.05, wingY - deckY + 0.04, 0.13, carbon, ux, deckY + (wingY - deckY) / 2, wingZ));
      }
    }

    // Main wing plane + gurney flap
    const plane = box(span, 0.045, chord, carbon, 0, wingY + 0.03, wingZ);
    plane.rotation.x = isSwan ? 0.16 : 0.14;
    g.add(plane);
    const flap = box(span * 0.98, 0.055, 0.03, carbon, 0, wingY + 0.075, wingZ - chord / 2 + 0.02);
    flap.rotation.x = 0.5;
    g.add(flap);

    // Endplates: thinner, sharper and slightly longer in chord
    for (const side of [-1, 1]) {
      const ep = box(0.022, isSwan ? 0.2 : 0.155, chord + 0.22, carbon, side * span * 0.5, wingY + 0.02, wingZ);
      g.add(ep);
    }
  }

  // ---------- wet-look (puddle driving) ----------

  /** 0 = dry, 1 = soaked. Fades automatically; call every physics tick. */
  setWetness(v) {
    this.wetTarget = clamp01(v);
  }

  /** Blend wetness and gloss/darken the painted body + lower chassis trim. */
  _applyWetness(force = false) {
    const w = this.wetness;
    const mat = this.paintMat;
    const u = mat.userData;
    if (!force && !this._wetApplied && w < 0.002) return;
    this._wetApplied = w > 0.002;
    const baseRough = u.baseRough ?? 0.27;
    const baseCCR = u.baseCCR ?? 0.05;
    const baseEnv = u.baseEnv ?? 1.2;
    mat.roughness = baseRough * (1 - 0.45 * w);
    mat.clearcoatRoughness = baseCCR * (1 - 0.6 * w);
    mat.envMapIntensity = baseEnv * (1 + 0.4 * w);
    const paint = u.paintColor;
    if (paint) {
      const finish = u.finish || 'metallic';
      if (finish === 'carbon' && mat.map) {
        // keep the carbon tint, just bead up the clearcoat
        mat.color.copy(paint).lerp(CARBON_BASE, 0.55).multiplyScalar(1 - 0.12 * w);
      } else {
        mat.color.copy(paint).multiplyScalar(1 - 0.24 * w);
      }
    }
    if (this.underMat) {
      this.underMat.roughness = 0.52 - 0.42 * w;
      this.underMat.envMapIntensity = 0.8 + 1.1 * w;
      this.underMat.color.setHex(0x0d1015).multiplyScalar(1 - 0.35 * w);
    }
  }

  // ---------- runtime animation ----------

  setSteer(angle) {
    this.steerAngle = angle;
    for (const w of this.wheels) {
      if (w.front) w.pivot.rotation.y = -angle;
    }
  }

  /**
   * @param {number} dt seconds
   * @param {object} dyn { speed m/s, braking bool, boosting bool, roll, pitch, slip }
   */
  /** Day/night cycle hook: LED headlight blades glow bright at dusk/night and stay dim by day. */
  setHeadlights(on) {
    this._headlightsOn = !!on;
    this.headMat.emissiveIntensity = on ? 2.4 : 0.2;
  }

  update(dt, dyn = {}) {
    const speed = dyn.speed || 0;
    const s = this.spec;

    // Wet look fades in/out smoothly (soaked tyres after a puddle, dries in a few seconds)
    const dWet = this.wetTarget - this.wetness;
    if (Math.abs(dWet) > 0.0005) {
      this.wetness += dWet * Math.min(1, dt * (this.wetTarget > this.wetness ? 9 : 2.2));
      this._applyWetness();
    }
    // Wheel spin (forward = toward -Z → wheels turn around X)
    this.spinAngle -= (speed / s.wheelR) * dt;
    const steerSpin = this.steerAngle * 0.0;
    for (const w of this.wheels) {
      w.spin.rotation.x = this.spinAngle + steerSpin;
    }

    // Brake lights (smooth)
    const targetBrake = dyn.braking || dyn.handbrake ? 1 : 0;
    this.brakeLevel += (targetBrake - this.brakeLevel) * Math.min(1, dt * 14);
    this.brakeMat.emissiveIntensity = 1.0 + this.brakeLevel * 5.5;

    // Nitro flames
    const targetBoost = dyn.boosting ? 1 : 0;
    this.boostLevel += (targetBoost - this.boostLevel) * Math.min(1, dt * 10);
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.visible = this.boostLevel > 0.05;
      if (f.visible) {
        const flick = 0.85 + Math.sin(performance.now() * 0.05 + i * 2.1) * 0.18;
        f.scale.set(1, 1, Math.max(0.05, this.boostLevel * flick * 1.25));
      }
    }

    // Body roll & pitch
    if (this.shell) {
      const roll = dyn.roll || 0;
      const pitch = dyn.pitch || 0;
      this.shell.rotation.z += (roll - this.shell.rotation.z) * Math.min(1, dt * 8);
      this.shell.rotation.x += (pitch - this.shell.rotation.x) * Math.min(1, dt * 8);
    }
  }

  /** Rear wheel world position for smoke/drift particles. */
  getWheelWorldPositions(vecA, vecB) {
    const s = this.spec;
    const trackX = s.width / 2 - s.wheelW / 2;
    this.group.updateWorldMatrix(true, false);
    vecA.set(-trackX, 0.08, -s.axleR).applyMatrix4(this.group.matrixWorld);
    vecB.set(trackX, 0.08, -s.axleR).applyMatrix4(this.group.matrixWorld);
    return [vecA, vecB];
  }

  dispose() {
    // Geometry cache and shared materials stay for reuse across cars.
    this.paintMat.dispose();
    this.brakeMat.dispose();
    this.headMat.dispose();
    if (this.underMat) this.underMat.dispose();
    if (this._contact && this._contact.material) this._contact.material.dispose();
  }
}

/** Factory helper (kept for readability at call sites). */
export function createCarVisual(style, look, opts) {
  return new CarVisual(style, look, opts);
}

export const CAR_STYLES = Object.keys(STYLE_SPECS);
