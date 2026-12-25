// Stunt & destructible layer: launch ramps, smashable fences/crates/barricades and a breakable
// shortcut on every map. Everything here is procedural runtime geometry added on top of the map;
// physics descriptors are consumed by gameEngine (race.ramps, race.shortcuts, race.breakables).
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < String(str || '').length; i++) {
    h ^= String(str).charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function nearWater(water, x, z, pad = 16) {
  if (!water || !Number.isFinite(water.x) || !Number.isFinite(water.z)) return false;
  const r = Number.isFinite(water.radius) ? water.radius : 30;
  return Math.hypot(x - water.x, z - water.z) < r + pad;
}

/** Nearest index on the main road to (x,z) — coarse scan (used only for placement checks). */
function distToSamples(samples, x, z, stride = 4) {
  let best = Infinity;
  for (let i = 0; i < samples.length; i += stride) {
    const q = samples[i].pos;
    const d = (x - q.x) * (x - q.x) + (z - q.z) * (z - q.z);
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/**
 * Plan the legal shortcut for a map (pure data, no scene objects).
 * Called by the map builder BEFORE guardrails so the rail can leave a gap at the fork.
 * Returns null when no suitable bend exists.
 */
export function planShortcut(ctx) {
  const { samples, halfWidth, barrierLat, length, terrainHeight, water, id = 'sc', avoidSide = 0 } = ctx;
  const N = samples.length;
  if (!N || N < 60) return null;
  const ds = length / N;
  const span = Math.max(12, Math.min(Math.round(72 / ds), Math.round(N * 0.1)));
  const laneHalf = 5.0;
  // A secret shortcut is a short, tight detour behind the guardrail: try a few compact spans
  const spans = [0.055, 0.075, 0.095].map((f) => Math.max(10, Math.round(N * f)));
  let best = null;
  for (const span of spans) {
    for (let i0 = Math.round(N * 0.09); i0 + span < Math.round(N * 0.87); i0 += 2) {
      const i1 = i0 + span;
      const a = samples[i0];
      const b = samples[i1];
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const chord = Math.hypot(dx, dz);
      if (chord < 20) continue;
      let arc = 0;
      for (let j = i0; j < i1; j++) arc += Math.hypot(samples[j + 1].pos.x - samples[j].pos.x, samples[j + 1].pos.z - samples[j].pos.z);
      const saving = arc - chord;
      if (saving < 6.5) continue;
      const dot = a.tangent.x * b.tangent.x + a.tangent.z * b.tangent.z;
      const turn = Math.acos(Math.max(-1, Math.min(1, dot)));
      if (turn < 0.3 || turn > 1.45) continue;
      const midX = (a.pos.x + b.pos.x) / 2;
      const midZ = (a.pos.z + b.pos.z) / 2;
      const latMid = (midX - a.pos.x) * a.right.x + (midZ - a.pos.z) * a.right.z;
      const side = latMid >= 0 ? 1 : -1;
      // sea routes pass avoidSide = 1 (the lagoon side) so detours only open on the outer shoulder
      if (avoidSide && side === avoidSide) continue;
      if (nearWater(water, midX, midZ, 9)) continue;
      const off = barrierLat + 2.2;
      // Favour compact lanes: lots of time saved through a tight bend, small footprint
      const score = saving * (0.7 + 0.5 * Math.sin(Math.min(turn, 1.2) * 1.5)) - span * 0.08;
      if (!best || score > best.score) best = { score, i0, i1, side, a, b, chord, saving, off, latMid };
    }
  }
  if (!best) return null;

  const { i0, i1, side, a, b, chord, off, saving } = best;
  // Cubic bezier lane: leaves just outside the barrier at i0, bows toward the inside, rejoins at i1
  const P0 = { x: a.pos.x + a.right.x * side * off, z: a.pos.z + a.right.z * side * off };
  const P3 = { x: b.pos.x + b.right.x * side * off, z: b.pos.z + b.right.z * side * off };
  const extra = 1.6;
  const C0 = { x: P0.x + a.tangent.x * chord * 0.33 + a.right.x * side * extra, z: P0.z + a.tangent.z * chord * 0.33 + a.right.z * side * extra };
  const C1 = { x: P3.x - b.tangent.x * chord * 0.33 + b.right.x * side * extra, z: P3.z - b.tangent.z * chord * 0.33 + b.right.z * side * extra };
  const K = 20;
  const bez = (t) => {
    const u = 1 - t;
    const w0 = u * u * u;
    const w1 = 3 * u * u * t;
    const w2 = 3 * u * t * t;
    const w3 = t * t * t;
    return { x: w0 * P0.x + w1 * C0.x + w2 * C1.x + w3 * P3.x, z: w0 * P0.z + w1 * C0.z + w2 * C1.z + w3 * P3.z };
  };
  const pts = [];
  for (let k = 0; k <= K; k++) {
    const t = k / K;
    const p = bez(t);
    const yLerp = a.pos.y + (b.pos.y - a.pos.y) * t;
    let y = yLerp;
    if (terrainHeight) {
      const ty = terrainHeight(p.x, p.z);
      if (Number.isFinite(ty)) y = Math.max(yLerp, Math.min(ty + 0.12, yLerp + 2.4));
    }
    pts.push({ x: p.x, y, z: p.z });
  }
  const lane = [];
  let dist = 0;
  for (let k = 0; k <= K; k++) {
    const p = pts[k];
    const prev = pts[Math.max(0, k - 1)];
    const next = pts[Math.min(K, k + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    if (k > 0) dist += Math.hypot(p.x - pts[k - 1].x, p.z - pts[k - 1].z);
    lane.push({
      pos: { x: p.x, y: p.y, z: p.z },
      tangent: { x: tx, y: 0, z: tz },
      right: { x: tz, y: 0, z: -tx },
      dist,
    });
  }
  const laneLen = dist;
  const gateAt = (k) => {
    const s = lane[k];
    return { s: s.dist, x: s.pos.x, z: s.pos.z, tx: s.tangent.x, tz: s.tangent.z, radius: laneHalf + 4.2, sampleIdx: k };
  };
  const gates = [gateAt(Math.round(K * 0.4)), gateAt(Math.round(K * 0.78))];

  // Fork mouth: blocker barricade row just outside the rail gap (the car smashes it to get through)
  const bIdx = 2;
  const bs = lane[bIdx];
  const bk = Math.max(1, Math.min(K - 1, bIdx + 1));
  const bt = lane[bk];
  const panels = [];
  const PN = 6;
  for (let k = 0; k < PN; k++) {
    const lat = (k - (PN - 1) / 2) * 2.32;
    panels.push({
      x: bs.pos.x + bs.right.x * lat + bs.tangent.x * 1.2,
      y: bs.pos.y,
      z: bs.pos.z + bs.right.z * lat + bs.tangent.z * 1.2,
      yaw: Math.atan2(bt.tangent.x, bt.tangent.z),
      r: 1.5,
    });
  }

  return {
    id,
    idx0: i0,
    idx1: i1,
    samples: lane,
    length: laneLen,
    halfWidth: laneHalf,
    gates,
    gap: { from: Math.max(0, i0 - 3), to: Math.min(N - 1, i0 + 4), side },
    blockers: panels,
    entry: {
      x: bs.pos.x + bs.tangent.x * 1.2,
      y: bs.pos.y,
      z: bs.pos.z + bs.tangent.z * 1.2,
      tx: bt.tangent.x,
      tz: bt.tangent.z,
      rx: -bt.tangent.z,
      rz: bt.tangent.x,
      halfWidth: (PN * 2.32) / 2,
    },
    saving,
    arrowIdx: [Math.round(K * 0.3), Math.round(K * 0.62)],
  };
}

// =====================================================================
// Runtime builders
// =====================================================================

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.08, ...opts });
}

function addBox(group, geo, material, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

/** Small roadside paper lantern on a timber post (smash it for a few credits). */
function buildLantern(mats) {
  const g = new THREE.Group();
  addBox(g, new THREE.BoxGeometry(0.09, 1.45, 0.09), mats.lanternPost, 0, 0.72, 0);
  addBox(g, new THREE.BoxGeometry(0.16, 0.07, 0.16), mats.lanternPost, 0, 0.04, 0);
  addBox(g, new THREE.BoxGeometry(0.5, 0.045, 0.5), mats.lanternPost, 0, 1.47, 0);
  addBox(g, new THREE.BoxGeometry(0.34, 0.42, 0.34), mats.lanternGlow, 0, 1.7, 0);
  // dark ribs across the paper so it reads as a real chochin lantern, not a glowing cube
  for (const ry of [1.56, 1.7, 1.84]) addBox(g, new THREE.BoxGeometry(0.37, 0.02, 0.37), mats.lanternPost, 0, ry, 0);
  addBox(g, new THREE.BoxGeometry(0.44, 0.05, 0.44), mats.lanternPost, 0, 1.94, 0);
  addBox(g, new THREE.BoxGeometry(0.05, 0.09, 0.05), mats.lanternPost, 0, 2.01, 0);
  return g;
}

/** Build a hazard-striped breakable barricade panel group (local: width X, height Y, thickness Z). */
function buildBarricadePanel(width, height, mats, variant = 0) {
  const g = new THREE.Group();
  const boardH = height * 0.62;
  // Two striped boards stacked, plus two legs
  const boardGeo = new THREE.BoxGeometry(width, boardH * 0.5, 0.09);
  for (let i = 0; i < 2; i++) addBox(g, boardGeo, i % 2 === 0 ? mats.stripeA : mats.stripeB, 0, height * 0.62 + i * (boardH * 0.55) - boardH * 0.28, 0);
  // Fat orange/white vertical hazard tiles across the boards
  const tileW = width / 5;
  const tileGeo = new THREE.BoxGeometry(tileW * 0.92, boardH, 0.11);
  for (let i = 0; i < 5; i++) {
    addBox(g, tileGeo, (i + variant) % 2 === 0 ? mats.stripeB : mats.stripeA, -width / 2 + tileW * (i + 0.5), height * 0.62, 0);
  }
  // Posts
  const legGeo = new THREE.BoxGeometry(0.12, height * 0.95, 0.12);
  addBox(g, legGeo, mats.wood, -width * 0.4, height * 0.47, 0.02);
  addBox(g, legGeo, mats.wood, width * 0.4, height * 0.47, 0.02);
  // Feet
  const footGeo = new THREE.BoxGeometry(0.16, 0.08, 0.62);
  addBox(g, footGeo, mats.wood, -width * 0.4, 0.04, 0);
  addBox(g, footGeo, mats.wood, width * 0.4, 0.04, 0);
  return g;
}

/** Wooden picket / rail fence panel (local: length X, height Y). */
function buildFencePanel(length, height, mats) {
  const g = new THREE.Group();
  const postGeo = new THREE.BoxGeometry(0.14, height + 0.15, 0.14);
  addBox(g, postGeo, mats.wood, -length / 2 + 0.08, (height + 0.15) / 2, 0);
  addBox(g, postGeo, mats.wood, length / 2 - 0.08, (height + 0.15) / 2, 0);
  const railGeo = new THREE.BoxGeometry(length, 0.13, 0.07);
  addBox(g, railGeo, mats.wood, 0, height * 0.78, 0.02);
  addBox(g, railGeo, mats.wood, 0, height * 0.42, 0.02);
  const picketGeo = new THREE.BoxGeometry(0.12, height * 0.86, 0.05);
  const n = Math.max(4, Math.round(length / 0.36));
  for (let i = 0; i < n; i++) {
    const x = -length / 2 + 0.24 + ((length - 0.48) * i) / (n - 1);
    addBox(g, picketGeo, mats.wood, x, height * 0.5, -0.03);
  }
  return g;
}

/** Wooden crate (local: centred at 0 with base at y = 0). */
function buildCrate(size, mats) {
  const g = new THREE.Group();
  addBox(g, new THREE.BoxGeometry(size, size, size), mats.crate, 0, size / 2, 0);
  const slatGeo = new THREE.BoxGeometry(size * 1.02, size * 0.12, size * 1.02);
  addBox(g, slatGeo, mats.wood, 0, size * 0.08, 0);
  addBox(g, slatGeo, mats.wood, 0, size * 0.92, 0);
  const edgeGeo = new THREE.BoxGeometry(size * 0.12, size * 1.02, size * 1.02);
  addBox(g, edgeGeo, mats.wood, -size * 0.44, size / 2, 0);
  addBox(g, edgeGeo, mats.wood, size * 0.44, size / 2, 0);
  return g;
}

/** Launch ramp mesh (local +Z = travel direction, base at origin). */
function buildRampMesh(dims, mats) {
  const { length, halfWidth, slope } = dims;
  const g = new THREE.Group();
  const tilt = -Math.atan(slope);
  const deckLen = Math.hypot(length, length * slope);
  const lipY = length * slope;

  // Deck slab
  const deck = addBox(g, new THREE.BoxGeometry(halfWidth * 2, 0.22, deckLen), mats.deck, 0, lipY / 2 + 0.06, length / 2, tilt);
  deck.castShadow = true;
  // Grip strips + glowing chevrons on the deck
  const stripGeo = new THREE.BoxGeometry(halfWidth * 1.86, 0.04, deckLen * 0.07);
  for (let i = 0; i < 6; i++) {
    const f = 0.12 + i * 0.15;
    const z = length * f;
    const y = z * slope + 0.2;
    addBox(g, stripGeo, i % 2 === 0 ? mats.chevron : mats.deckLight, 0, y, z, tilt).castShadow = false;
  }
  // Side rails
  const railGeo = new THREE.BoxGeometry(0.2, 0.42, deckLen);
  for (const s of [-1, 1]) {
    addBox(g, railGeo, mats.rail, s * (halfWidth - 0.1), lipY / 2 + 0.36, length / 2, tilt);
  }
  // Support frame under the deck
  const legGeo = new THREE.BoxGeometry(0.22, 1, 0.22);
  for (let i = 1; i <= 3; i++) {
    const z = (length * i) / 3.4;
    const h = Math.max(0.3, z * slope - 0.06);
    for (const s of [-1, 1]) {
      addBox(g, legGeo, mats.frame, s * (halfWidth - 0.45), h / 2, z).scale.y = h;
    }
    addBox(g, new THREE.BoxGeometry(halfWidth * 2 - 0.7, 0.16, 0.16), mats.frame, 0, h * 0.55, z);
  }
  // Rear kicker wall
  addBox(g, new THREE.BoxGeometry(halfWidth * 2, lipY + 0.1, 0.26), mats.frame, 0, (lipY + 0.1) / 2, length - 0.1);
  // Bolted base plate
  addBox(g, new THREE.BoxGeometry(halfWidth * 2 + 0.4, 0.08, 0.5), mats.frame, 0, 0.03, 0.05);
  return g;
}

function disposeTree(root) {
  root.traverse((o) => {
    if (o.isMesh) {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose?.();
    }
  });
}

/**
 * Build all stunts for a race: shortcut lane visuals + fork blockers, ramps, roadside destructibles.
 * @returns {{root: THREE.Group, ramps: object[], shortcuts: object[], breakables: object[], stats: object, dispose: Function}}
 */
export function buildStunts(scene, map, opts = {}) {
  const rand = mulberry32((opts.seed ?? 1337) ^ hashStr(map.id));
  const root = new THREE.Group();
  root.name = 'stunts';
  scene.add(root);

  const mats = {
    deck: mat(0x2f3640, { roughness: 0.62, metalness: 0.35 }),
    deckLight: mat(0xf2f4f7, { roughness: 0.5, metalness: 0.2 }),
    chevron: mat(0xffc21a, { roughness: 0.45, metalness: 0.2, emissive: 0xff9a00, emissiveIntensity: 0.55 }),
    rail: mat(0xff8c1a, { roughness: 0.5, metalness: 0.3 }),
    frame: mat(0x1e242c, { roughness: 0.7, metalness: 0.45 }),
    wood: mat(0x8a5a2b, { roughness: 0.92 }),
    crate: mat(0xb07a3c, { roughness: 0.9 }),
    stripeA: mat(0xf4f4f0, { roughness: 0.7 }),
    stripeB: mat(0xff7a1a, { roughness: 0.6, emissive: 0x7a2c00, emissiveIntensity: 0.3 }),
    lane: mat(0x33373d, { roughness: 0.96, metalness: 0.02 }),
    laneEdge: mat(0xffc21a, { roughness: 0.6, emissive: 0xff9a00, emissiveIntensity: 0.35 }),
    sign: mat(0x11161f, { roughness: 0.6, metalness: 0.4, emissive: 0x0a2b3a, emissiveIntensity: 0.6 }),
  };
  // shared geometry flag so disposeTree keeps the cached BoxGeometries alive
  const S = map.samples;
  const N = S.length;
  const half = map.halfWidth;
  const breakables = [];
  const ramps = [];
  const shortcuts = [];
  const usedIdx = []; // sample index windows already occupied (shortcut, ramps, clusters)
  const blocked = (idx, pad) => usedIdx.some(([a, b]) => idx >= a - pad && idx <= b + pad);

  // ---------- 1. Shortcut lanes + fork blockers ----------
  let breakSeq = 0;
  for (const sc of map.shortcuts || []) {
    const runtime = { ...sc, locked: true };
    shortcuts.push(runtime);
    usedIdx.push([sc.idx0 - 6, sc.idx1 + 8]);

    // Lane ribbon draped on the bezier samples
    const L = sc.samples.length;
    const pos = new Float32Array(L * 2 * 3);
    const uvs = new Float32Array(L * 2 * 2);
    const idx = [];
    for (let i = 0; i < L; i++) {
      const s = sc.samples[i];
      const hw = sc.halfWidth + 0.35;
      const lx = s.pos.x - s.right.x * hw;
      const lz = s.pos.z - s.right.z * hw;
      const rx = s.pos.x + s.right.x * hw;
      const rz = s.pos.z + s.right.z * hw;
      pos[i * 6] = lx; pos[i * 6 + 1] = s.pos.y + 0.05; pos[i * 6 + 2] = lz;
      pos[i * 6 + 3] = rx; pos[i * 6 + 4] = s.pos.y + 0.05; pos[i * 6 + 5] = rz;
      uvs[i * 4] = 0; uvs[i * 4 + 1] = s.dist / 6;
      uvs[i * 4 + 2] = 1; uvs[i * 4 + 3] = s.dist / 6;
      if (i < L - 1) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    }
    const laneGeo = new THREE.BufferGeometry();
    laneGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    laneGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    laneGeo.setIndex(idx);
    laneGeo.computeVertexNormals();
    const laneMesh = new THREE.Mesh(laneGeo, mats.lane);
    laneMesh.receiveShadow = true;
    root.add(laneMesh);

    // Yellow edge strips + arrow boards along the lane
    for (const sIdx of sc.arrowIdx || []) {
      const s = sc.samples[sIdx];
      const ag = new THREE.Group();
      ag.position.set(s.pos.x, s.pos.y + 0.08, s.pos.z);
      ag.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
      // Chevron: two angled bars forming an arrow pointing along +Z
      const barGeo = new THREE.BoxGeometry(sc.halfWidth * 1.25, 0.05, 0.55);
      addBox(ag, barGeo, mats.laneEdge, -sc.halfWidth * 0.42, 0.43, -0.42, -0.5, -0.62, 0).castShadow = false;
      addBox(ag, barGeo, mats.laneEdge, sc.halfWidth * 0.42, 0.43, -0.42, -0.5, 0.62, 0).castShadow = false;
      addBox(ag, barGeo, mats.laneEdge, -sc.halfWidth * 0.42, 0.43, 0.42, 0.5, 0.62, 0).castShadow = false;
      addBox(ag, barGeo, mats.laneEdge, sc.halfWidth * 0.42, 0.43, 0.42, 0.5, -0.62, 0).castShadow = false;
      root.add(ag);
    }
    // Entry sign posts either side of the gap
    const e0 = sc.samples[0];
    for (const sgn of [-1, 1]) {
      const pg = new THREE.Group();
      pg.position.set(e0.pos.x + e0.right.x * sgn * (sc.halfWidth + 0.5), e0.pos.y, e0.pos.z + e0.right.z * sgn * (sc.halfWidth + 0.5));
      pg.rotation.y = Math.atan2(e0.tangent.x, e0.tangent.z);
      addBox(pg, new THREE.BoxGeometry(0.16, 2.6, 0.16), mats.frame, 0, 1.3, 0);
      addBox(pg, new THREE.BoxGeometry(0.75, 0.75, 0.1), mats.chevron, 0, 2.75, 0, 0, Math.PI / 4, 0);
      root.add(pg);
    }

    // Fork blocker barricades: break ANY of them to open the shortcut for the rest of the race.
    const groupId = `${sc.id}:block`;
    for (const b of sc.blockers || []) {
      const mesh = buildBarricadePanel(2.28, 1.35, mats, breakSeq++);
      mesh.position.set(b.x, b.y, b.z);
      mesh.rotation.y = b.yaw;
      root.add(mesh);
      breakables.push({
        id: `b${breakables.length}`, kind: 'barricade', label: 'Absperrung fence',
        x: b.x, y: b.y, z: b.z, r: b.r, mesh, alive: true,
        shortcutId: sc.id, shortcutGroup: groupId,
        damage: 2.2, slow: 0.9, xp: 10, barrier: true,
      });
    }
  }

  // ---------- 2. Launch ramps on the straightest stretches ----------
  const dsM = map.length / N;
  const rampSpan = Math.max(4, Math.round(16 / dsM));
  const rampSpecs = [];
  for (let i = Math.round(N * 0.1); i + rampSpan < Math.round(N * 0.86); i += 3) {
    if (blocked(i, 12)) continue;
    const a = S[i];
    const m = S[i + Math.round(rampSpan / 2)];
    const b = S[i + rampSpan];
    const straight = Math.min(
      a.tangent.x * m.tangent.x + a.tangent.z * m.tangent.z,
      m.tangent.x * b.tangent.x + m.tangent.z * b.tangent.z,
    );
    if (straight < 0.995) continue;
    if (nearWater(map.water, a.pos.x, a.pos.z, 26) || nearWater(map.water, b.pos.x, b.pos.z, 26)) continue;
    // keep clear of puddles
    if (map.puddles && map.puddles.count) {
      let wet = false;
      for (let j = i; j <= i + rampSpan; j += 2) {
        if (map.puddles.check(S[j].pos.x, S[j].pos.z) >= 0) { wet = true; break; }
      }
      if (wet) continue;
    }
    rampSpecs.push({ i, straight });
  }
  // Pick up to 2 well-separated spots (greedy by spacing)
  const chosenRamps = [];
  const wantRamps = Math.min(2, rampSpecs.length);
  let guard = 0;
  while (chosenRamps.length < wantRamps && guard++ < 200) {
    let pick = null;
    for (const c of rampSpecs) {
      if (chosenRamps.some((r) => Math.abs(r.i - c.i) < Math.round(N * 0.2))) continue;
      if (!pick || c.straight > pick.straight + 0.0005) pick = c;
    }
    if (!pick) break;
    chosenRamps.push(pick);
  }
  chosenRamps.forEach((c, ri) => {
    const i = c.i;
    const s = S[i];
    const side = ri % 2 === 0 ? -1 : 1;
    const lat = side * half * 0.4;
    const len = Math.min(11, 6 + dsM * 2.2);
    const ramp = {
      x: s.pos.x + s.right.x * lat,
      z: s.pos.z + s.right.z * lat,
      y: s.pos.y + 0.02,
      tx: s.tangent.x,
      tz: s.tangent.z,
      rx: s.right.x,
      rz: s.right.z,
      length: len,
      halfWidth: 3.1,
      slope: 0.235,
      booster: true,
      index: i,
    };
    ramps.push(ramp);
    usedIdx.push([i - 4, i + rampSpan + 4]);
    const mesh = buildRampMesh(ramp, mats);
    mesh.position.set(ramp.x, ramp.y, ramp.z);
    mesh.rotation.y = Math.atan2(ramp.tx, ramp.tz);
    mesh.name = `ramp-${ri}`;
    root.add(mesh);
  });

  // ---------- 3. Roadside destructibles: fences, crates, barricades ----------
  const fractionSpots = [0.15, 0.27, 0.39, 0.5, 0.61, 0.72, 0.83];
  const pickSpot = (minGap) => {
    const start = Math.round(Math.min(...fractionSpots) * N);
    for (let attempt = 0; attempt < 30; attempt++) {
      const f = fractionSpots[Math.floor(rand() * fractionSpots.length)] + (rand() - 0.5) * 0.05;
      const i = Math.round(Math.max(0.08, Math.min(0.9, f)) * N) % N;
      if (i < start * 0.6) continue;
      if (blocked(i, minGap)) continue;
      const s = S[i];
      if (nearWater(map.water, s.pos.x, s.pos.z, 14)) continue;
      usedIdx.push([i - 6, i + 6]);
      return i;
    }
    return -1;
  };

  const placePanel = (i, lat, kind) => {
    const s = S[i];
    const x = s.pos.x + s.right.x * lat;
    const z = s.pos.z + s.right.z * lat;
    const y = s.pos.y;
    let mesh;
    let len;
    let h;
    if (kind === 'fence') {
      len = 2.7; h = 1.1;
      mesh = buildFencePanel(len, h, mats);
      mesh.position.set(x, y, z);
      mesh.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    } else {
      len = 2.45; h = 1.35;
      mesh = buildBarricadePanel(len, h, mats, breakSeq++);
      mesh.position.set(x, y, z);
      mesh.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + (kind === 'roadwork' ? 0.35 : 0);
    }
    root.add(mesh);
    breakables.push({
      id: `b${breakables.length}`,
      kind,
      label: kind === 'fence' ? 'Fence' : kind === 'crate' ? 'Crate' : 'Barricade',
      x, y, z, r: kind === 'fence' ? 1.45 : 1.3, mesh, alive: true,
      damage: kind === 'fence' ? 2.2 : 3.6,
      slow: kind === 'fence' ? 0.92 : 0.88,
      xp: kind === 'fence' ? 3 : 5,
    });
  };

  // Fence runs along the shoulder on a few straights
  for (let c = 0; c < 3; c++) {
    const i0 = pickSpot(9);
    if (i0 < 0) continue;
    const side = rand() < 0.5 ? -1 : 1;
    const lat = side * (Math.min(map.barrierLat || half + 1.0, half + 0.7) - 0.55);
    for (let k = 0; k < 4; k++) {
      const i = (i0 + Math.round(k * 1.4 / dsM * 2)) % N; // ~2.8 m spacing
      placePanel(i, lat, 'fence');
    }
  }
  // Crate stacks on the road edge
  for (let c = 0; c < 3; c++) {
    const i0 = pickSpot(9);
    if (i0 < 0) continue;
    const side = rand() < 0.5 ? -1 : 1;
    const lat = side * (half - 2.0);
    const s = S[i0];
    const cx = s.pos.x + s.right.x * lat;
    const cz = s.pos.z + s.right.z * lat;
    const n = 1 + Math.floor(rand() * 2);
    const basePos = [];
    for (let k = 0; k < n; k++) {
      basePos.push({ ox: (k - (n - 1) / 2) * 1.18 + (rand() - 0.5) * 0.14, oz: (rand() - 0.5) * 0.5 });
    }
    for (let k = 0; k < 2 * n; k++) {
      const size = 1.0 + rand() * 0.24;
      const base = k < n ? basePos[k] : basePos[k - n];
      const top = k >= n;
      const ox = base.ox + (top ? (rand() - 0.5) * 0.16 : 0);
      const oz = base.oz + (top ? (rand() - 0.5) * 0.16 : 0);
      const lifted = top ? 1.06 : 0;
      const x = cx + s.tangent.x * oz + s.right.x * ox;
      const z = cz + s.tangent.z * oz + s.right.z * ox;
      const mesh = buildCrate(size, mats);
      mesh.position.set(x, s.pos.y + lifted, z);
      mesh.rotation.y = rand() * Math.PI;
      root.add(mesh);
      breakables.push({
        id: `b${breakables.length}`, kind: 'crate', label: 'Crate',
        x, y: s.pos.y + lifted, z, r: 0.95, mesh, alive: true,
        damage: 4.2, slow: 0.82, xp: 6,
      });
    }
  }
  // Roadwork barricades across the road edge
  for (let c = 0; c < 2; c++) {
    const i0 = pickSpot(9);
    if (i0 < 0) continue;
    const side = rand() < 0.5 ? -1 : 1;
    const lat = side * (half - 2.4);
    placePanel(i0, lat, 'roadwork');
    placePanel((i0 + Math.max(1, Math.round(2.6 / dsM))) % N, lat + side * 0.3, 'roadwork');
  }

  // Smashable roadside lanterns — each drops a handful of credits
  mats.lanternPost = mat(0x241d19, { roughness: 0.92 });
  mats.lanternGlow = new THREE.MeshStandardMaterial({ color: 0xffe6bd, emissive: 0xffab3d, emissiveIntensity: 2.4, roughness: 0.42, metalness: 0.0 });
  // Fixed fractions of the lap so every map gets the same handful of lanterns, nudged clear of other props
  let lanternCount = 0;
  for (const frac of [0.15, 0.33, 0.51, 0.7]) {
    let i0 = Math.round(N * frac);
    for (let tries = 0; tries < 6 && blocked(i0, 7); tries++) i0 = (i0 + Math.max(2, Math.round(5 / (map.length / N)))) % N;
    if (i0 >= Math.round(N * 0.86) - 4) continue;
    const s = S[i0];
    const side = lanternCount % 2 === 0 ? -1 : 1;
    const lat = side * (half - 0.95);
    const x = s.pos.x + s.right.x * lat;
    const z = s.pos.z + s.right.z * lat;
    const mesh = buildLantern(mats);
    mesh.position.set(x, s.pos.y, z);
    mesh.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    root.add(mesh);
    breakables.push({
      id: 'b' + breakables.length, kind: 'lantern', label: 'Lantern',
      x, y: s.pos.y, z, r: 0.62, mesh, alive: true,
      damage: 1.0, slow: 0.97, xp: 2, credits: 6 + Math.floor(rand() * 9),
    });
    lanternCount++;
  }

  const stats = { ramps: ramps.length, shortcuts: shortcuts.length, breakables: breakables.length };

  return {
    root,
    ramps,
    shortcuts,
    breakables,
    stats,
    /** Smash a breakable: hide its mesh and report what happened. */
    smash(b) {
      if (!b || !b.alive) return null;
      b.alive = false;
      if (b.mesh) b.mesh.visible = false;
      let unlocked = null;
      if (b.shortcutId) {
        const sc = shortcuts.find((s) => s.id === b.shortcutId);
        if (sc && sc.locked) {
          sc.locked = false;
          unlocked = sc;
        }
      }
      return { unlocked, credits: b.credits || 0 };
    },
    dispose() {
      disposeTree(root);
      for (const m of Object.values(mats)) m.dispose?.();
      scene.remove(root);
    },
  };
}
