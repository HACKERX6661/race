// Road-detail kit shared by every route: apex rumble curbs, legal shortcut lanes
// (curve planning, dirt ribbons with tire ruts, chevron overlays, entry/exit gates),
// guardrail gap helpers, and physical jump ramps with boost-chevron decks.
import * as THREE from 'three';
import { buildRibbon, buildWall, smoothstep, seededRandom } from './mapUtils.js';

// ---------------------------------------------------------------------------
// Sample slicing (handles wrap-around for non-closed sub-ribbons)
// ---------------------------------------------------------------------------
export function sliceSamples(samples, start, count, length) {
  const n = samples.length;
  const out = [];
  for (let k = 0; k < count; k++) {
    const raw = start + k;
    const i = ((raw % n) + n) % n;
    const wrap = Math.floor(raw / n);
    const s = samples[i];
    out.push({ ...s, dist: s.dist + wrap * length });
  }
  return out;
}

/** Sorted, merged [from, to] index gaps (inclusive, unwrapped safe) from shortcut windows. */
export function normaliseGaps(gaps, n) {
  const list = gaps
    .map(([a, b]) => [Math.min(a, b), Math.max(a, b)])
    .filter(([a, b]) => b >= 0 && a < n)
    .sort((p, q) => p[0] - q[0]);
  const out = [];
  for (const g of list) {
    if (out.length && g[0] <= out[out.length - 1][1] + 1) out[out.length - 1][1] = Math.max(out[out.length - 1][1], g[1]);
    else out.push([g[0], g[1]]);
  }
  return out;
}

/** True when sample index i falls inside any gap. */
export function inGap(gaps, i) {
  for (const [a, b] of gaps) if (i >= a && i <= b) return true;
  return false;
}

/** Iterate the closed loop as contiguous sub-ranges with the gaps removed. */
export function rangesWithoutGaps(n, gaps) {
  const g = normaliseGaps(gaps, n);
  const out = [];
  let cur = 0;
  for (const [a, b] of g) {
    if (a > cur) out.push([cur, a - 1]);
    cur = Math.max(cur, b + 1);
  }
  if (cur <= n - 1) out.push([cur, n - 1]);
  return out;
}

/**
 * Build a guardrail / barrier along the loop but skip the sample windows used by shortcuts.
 * `makeMesh(geo)` turns a geometry into a mesh; returns the meshes added to root.
 */
export function addWallWithGaps(root, samples, material, opts, gaps, length, { makeMesh } = {}) {
  const n = samples.length;
  const ranges = rangesWithoutGaps(n, gaps);
  const meshes = [];
  for (const [a, b] of ranges) {
    if (b - a < 1) continue;
    // one extra sample at each end so the rail tucks cleanly behind the gate posts
    const count = b - a + 2; // sub-array covers a-1 .. b, closed path drawn a-1..b+1
    const sub = sliceSamples(samples, a, count + 1, length);
    const geo = buildWall(sub, { ...opts, closed: false });
    const mesh = makeMesh ? makeMesh(geo) : new THREE.Mesh(geo, material);
    if (!makeMesh) mesh.material = material;
    root.add(mesh);
    meshes.push(mesh);
  }
  return meshes;
}

// ---------------------------------------------------------------------------
// Apex rumble curbs on sharp corners
// ---------------------------------------------------------------------------
/**
 * Adds red/white painted apex curbs on the inside edge of every sharp bend.
 * `material` should be a curb material (red/white texture) owned by the map.
 */
export function addApexCurbs(root, samples, {
  halfWidth,
  length = 0,
  material,
  minRadius = 44,
  pad = 3,
  width = 0.62,
  y = 0.05,
  uvV = 3.2,
} = {}) {
  const n = samples.length;
  if (n < 8 || !material) return 0;
  const heading = (s) => Math.atan2(s.tangent.x, s.tangent.z);
  const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const step = length / n;
  const sharp = new Array(n).fill(0); // -1 left side curb, +1 right side curb, 0 none
  let count = 0;
  for (let i = 0; i < n; i++) {
    const a = samples[i];
    const b = samples[(i + 2) % n];
    // signed turn over 2 sample steps (positive = turning left → inside is the left edge)
    const dYaw = wrapA(heading(b) - heading(a));
    const ds = Math.max(0.5, 2 * step);
    const radius = Math.abs(ds / (dYaw || 1e-6));
    if (radius < minRadius) sharp[i] = dYaw > 0 ? -1 : 1;
  }
  // Dilate so curbs extend a little before turn-in and after track-out
  const marks = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (!sharp[i]) continue;
    for (let k = -pad; k <= pad; k++) marks[((i + k) % n + n) % n] = sharp[i];
  }
  let i = 0;
  let guard = 0;
  while (i < n && guard++ < n + 4) {
    if (!marks[i]) { i++; continue; }
    const side = marks[i];
    // find run end; drop runs that wrap to the beginning (they are handled as one run at the end)
    let j = i;
    while (j + 1 < n && marks[j + 1] === side) j++;
    // grow by 1 sample each end for a clean taper
    const start = ((i - 1) % n + n) % n;
    const countRun = j - i + 3;
    if (j - i + 1 >= 3) {
      const sub = sliceSamples(samples, start, countRun, length);
      for (const s of sub) {
        // taper the last step back below the road edge
        s._curb = true;
      }
      const geo = buildRibbon(sub, {
        lateralMin: side * (halfWidth - 0.12),
        lateralMax: side * (halfWidth + width),
        y,
        crown: 0,
        edgeLift: 0.055,
        lateralSegs: 2,
        uvV,
        length,
        closed: false,
      });
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      mesh.name = 'apex-curb';
      root.add(mesh);
      count++;
    }
    i = j + 1;
  }
  return count;
}

// ---------------------------------------------------------------------------
// Procedural textures for shortcuts and ramps
// ---------------------------------------------------------------------------
function configure(tex, { srgb = false, repeat = [1, 1], anisotropy = 8 } = {}) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Packed dirt / gravel trail with twin tire ruts (albedo + bump). */
export function createDirtLaneTextures({ repeat = [1, 1], tint = '#8a6a45', wet = false } = {}) {
  const w = 256;
  const h = 512;
  const rng = seededRandom(wet ? 3311 : 5519);
  const albC = document.createElement('canvas');
  albC.width = w; albC.height = h;
  const a = albC.getContext('2d');
  const bumpC = document.createElement('canvas');
  bumpC.width = w; bumpC.height = h;
  const b = bumpC.getContext('2d');

  a.fillStyle = tint;
  a.fillRect(0, 0, w, h);
  b.fillStyle = '#8a8a8a';
  b.fillRect(0, 0, w, h);

  // Darker, compacted twin tire ruts (around lateral 0.3 and 0.7 of the width)
  for (const cx of [w * 0.3, w * 0.7]) {
    const g = a.createLinearGradient(cx - 34, 0, cx + 34, 0);
    g.addColorStop(0, 'rgba(30,18,8,0)');
    g.addColorStop(0.5, wet ? 'rgba(18,12,7,0.55)' : 'rgba(34,20,9,0.36)');
    g.addColorStop(1, 'rgba(30,18,8,0)');
    a.fillStyle = g;
    a.fillRect(cx - 34, 0, 68, h);
    const bg = b.createLinearGradient(cx - 30, 0, cx + 30, 0);
    bg.addColorStop(0, 'rgba(70,70,70,0)');
    bg.addColorStop(0.5, 'rgba(70,70,70,0.7)');
    bg.addColorStop(1, 'rgba(70,70,70,0)');
    b.fillStyle = bg;
    b.fillRect(cx - 30, 0, 60, h);
  }
  // Loose stones + organic blotches
  for (let i = 0; i < 2600; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const s = 1 + rng() * 2.5;
    a.fillStyle = rng() > 0.5 ? 'rgba(255,236,200,0.14)' : 'rgba(40,26,12,0.2)';
    a.fillRect(x, y, s, s);
    const bv = rng() > 0.5 ? 178 : 92;
    b.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
    b.fillRect(x, y, s, s);
  }
  for (let i = 0; i < 26; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const r = 10 + rng() * 26;
    a.fillStyle = rng() > 0.5 ? 'rgba(50,34,16,0.13)' : 'rgba(196,170,128,0.1)';
    a.beginPath();
    a.arc(x, y, r, 0, Math.PI * 2);
    a.fill();
  }
  // Long muddy streaks that run along the track (v axis)
  for (let i = 0; i < 14; i++) {
    const x = rng() * w;
    a.strokeStyle = wet ? 'rgba(16,12,8,0.2)' : 'rgba(38,24,10,0.16)';
    a.lineWidth = 1 + rng() * 3;
    a.beginPath();
    a.moveTo(x, 0);
    a.bezierCurveTo(x + (rng() - 0.5) * 18, h * 0.33, x + (rng() - 0.5) * 18, h * 0.66, x + (rng() - 0.5) * 10, h);
    a.stroke();
  }

  const map = configure(new THREE.CanvasTexture(albC), { srgb: true, repeat });
  const bumpMap = configure(new THREE.CanvasTexture(bumpC), { srgb: false, repeat });
  return { map, bumpMap, dispose: () => { map.dispose(); bumpMap.dispose(); } };
}

/** Painted chevron strip: transparent canvas with forward-pointing arrows. */
export function createChevronTexture({ colorA = '#ffd21e', colorB = '#ffffff', glow = 0, repeat = [1, 1], base = null } = {}) {
  const w = 128;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (base) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
  }
  // Three chevrons per tile. Texture v runs toward the ramp base / lane start, so arrows
  // drawn apex-down point in the direction of travel.
  const drawChevron = (cy, col, lw) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(w * 0.16, cy - 34);
    ctx.lineTo(w * 0.5, cy + 26);
    ctx.lineTo(w * 0.84, cy - 34);
    ctx.stroke();
    // small inner echo line
    ctx.lineWidth = Math.max(2, lw * 0.3);
    ctx.beginPath();
    ctx.moveTo(w * 0.3, cy - 44);
    ctx.lineTo(w * 0.5, cy - 8);
    ctx.lineTo(w * 0.7, cy - 44);
    ctx.stroke();
  };
  const slots = [64, 235, 405];
  for (let i = 0; i < slots.length; i++) {
    ctx.shadowColor = glow > 0 ? colorA : 'transparent';
    ctx.shadowBlur = glow;
    drawChevron(slots[i], i % 2 === 0 ? colorA : colorB, 26);
  }
  const tex = configure(new THREE.CanvasTexture(c), { srgb: true, repeat, anisotropy: 4 });
  return tex;
}

/** Ramps' top-deck albedo: dark deck with bold yellow/cyan boost chevrons + side hazard stripes. */
export function createRampDeckTexture({ colorA = '#ffd21e', colorB = '#22e0ff', dark = '#14171f' } = {}) {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, dark);
  g.addColorStop(1, '#262b36');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // hazard edge stripes
  for (const x0 of [0, w - 26]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, 26, h);
    ctx.clip();
    for (let y = -40; y < h + 40; y += 44) {
      ctx.fillStyle = colorA;
      ctx.save();
      ctx.translate(x0 + 13, y);
      ctx.rotate(-0.6);
      ctx.fillRect(-40, -11, 80, 22);
      ctx.restore();
    }
    ctx.restore();
  }
  // Three bold chevrons pointing toward the ramp lip (canvas bottom = travel direction)
  const chev = (cy, col) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = 26;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(w * 0.24, cy - 30);
    ctx.lineTo(w * 0.5, cy + 26);
    ctx.lineTo(w * 0.76, cy - 30);
    ctx.stroke();
  };
  chev(96, colorA);
  chev(252, colorB);
  chev(408, colorA);
  // Tire scuffs
  const rng = seededRandom(6611);
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.05)';
    ctx.fillRect(rng() * w, rng() * h, 2 + rng() * 6, 2 + rng() * 14);
  }
  const tex = configure(new THREE.CanvasTexture(c), { srgb: true, repeat: [1, 1], anisotropy: 8 });
  return tex;
}

/** Gate sign board: chevron arrow + label on a dark board. */
export function createShortcutSignTexture({ label = 'SHORTCUT', sub = '', bg = '#1c130b', fg = '#ffd21e', accent = '#ff8a2a', neon = false } = {}) {
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = neon ? accent : fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  // chevron block on the left
  ctx.fillStyle = fg;
  for (let k = 0; k < 2; k++) {
    const x = 34 + k * 40;
    ctx.beginPath();
    ctx.moveTo(x, 26);
    ctx.lineTo(x + 26, 64);
    ctx.lineTo(x, 102);
    ctx.lineTo(x + 20, 102);
    ctx.lineTo(x + 46, 64);
    ctx.lineTo(x + 20, 26);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 52px system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
  ctx.fillText(label, 320, sub ? 50 : 64);
  if (sub) {
    ctx.fillStyle = accent;
    ctx.font = '700 24px system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
    ctx.fillText(sub, 320, 96);
  }
  const tex = configure(new THREE.CanvasTexture(c), { srgb: true, repeat: [1, 1], anisotropy: 4 });
  return tex;
}

// ---------------------------------------------------------------------------
// Shortcut planning
// ---------------------------------------------------------------------------
/**
 * Plan a shortcut that forks off the main road at sample idx0 and rejoins at idx1 (unwrapped).
 * The lane bows sideways from the straight chord between the forks, then drapes onto the terrain
 * (`yAt`) away from the fork points so it reads as a graded dirt trail carved through the scenery.
 */
export function planShortcut(samples, length, spec, { yAt = null } = {}) {
  const N = samples.length;
  const i0 = ((Math.round(spec.u0 * N) % N) + N) % N;
  let i1u = Math.round((spec.u1 ?? (spec.u0 + 0.06)) * N);
  if (i1u <= i0) i1u += N;
  if (i1u - i0 < 8) i1u = i0 + 8;
  const A = samples[i0].pos;
  const B = samples[i1u % N].pos;
  const dx = B.x - A.x;
  const dz = B.z - A.z;
  const chord = Math.max(1, Math.hypot(dx, dz));
  const ux = dx / chord;
  const uz = dz / chord;
  // unit normal to the chord (consistent orientation)
  const nx = uz;
  const nz = -ux;
  const side = spec.side ?? 1;
  const bulge = spec.bulge ?? 9;
  const lift = spec.lift ?? 0;
  const nCtrl = spec.controls ?? 7;
  const ctrl = [];
  for (let k = 0; k <= nCtrl; k++) {
    const t = k / nCtrl;
    const prof = Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.72);
    const off = side * bulge * prof;
    const x = A.x + dx * t + nx * off;
    const z = A.z + dz * t + nz * off;
    const yChord = A.y + (B.y - A.y) * t;
    let y = yChord + lift * Math.sin(Math.PI * t);
    if (yAt) {
      const blend = smoothstep(0, 0.24, t) * smoothstep(1, 0.76, t);
      const ty = yAt(x, z);
      if (Number.isFinite(ty)) y = yChord * (1 - blend) + (ty + 0.08) * blend;
    }
    ctrl.push(new THREE.Vector3(x, y, z));
  }
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'catmullrom', 0.5);
  const scLen = curve.getLength();
  const count = Math.max(14, Math.round(scLen / 2.4));
  const scSamples = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const pos = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0));
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    scSamples.push({ t, pos, tangent, right, dist: t * scLen, yaw: Math.atan2(tangent.x, tangent.z) });
  }
  const halfWidth = spec.halfWidth ?? 4.6;
  // Alternate checkpoint gates along the lane
  const gCount = Math.max(1, Math.min(3, Math.round(scLen / 30)));
  const gates = [];
  for (let k = 1; k <= gCount; k++) {
    const f = k / (gCount + 1);
    const t = 0.16 + 0.68 * f;
    const pos = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    gates.push({
      x: pos.x, z: pos.z, y: pos.y, tx: tan.x, tz: tan.z,
      s: t * scLen, radius: halfWidth + 3.6,
      sampleIdx: Math.round(t * (count - 1)),
    });
  }
  return {
    id: spec.id,
    name: spec.name || spec.id,
    shortLabel: spec.label || spec.name || 'SHORTCUT',
    kind: spec.kind || 'dirt',
    gateStyle: spec.gateStyle || (spec.kind === 'alley' ? 'neon' : 'wood'),
    accent: spec.accent || (spec.kind === 'alley' ? '#22d3ee' : '#ffd21e'),
    accent2: spec.accent2 || '#ff8a2a',
    laneTint: spec.laneTint || (spec.kind === 'alley' ? '#3a3f4a' : '#8a6a45'),
    wetLane: !!spec.wetLane,
    idx0: i0,
    idx1: i1u,
    u0: i0,
    u1: i1u,
    length: scLen,
    halfWidth,
    side,
    center: curve.getPointAt(0.5),
    curve,
    samples: scSamples,
    gates,
    ramps: spec.ramps || [],
    bonus: spec.bonus ?? 60,
  };
}

/** How far a shortcut lane's tube extends from its centreline (for prop / foliage exclusion). */
export function distToShortcut(sc, x, z) {
  let best = Infinity;
  const S = sc.samples;
  for (let i = 0; i < S.length; i += 1) {
    const p = S[i].pos;
    const dx = p.x - x;
    const dz = p.z - z;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/** Sample indices of the main road where the shortcut crosses the barrier line (for wall gaps). */
export function shortcutGap(sc, mainSamples, mainHalf) {
  const N = mainSamples.length;
  const s0 = mainSamples[sc.idx0];
  const s1 = mainSamples[sc.idx1 % N];
  // The gap spans from the fork point to where the lane has come back across the barrier line near the exit.
  const gapHalf = sc.gapHalf ?? 4;
  return [
    [sc.idx0 - gapHalf, sc.idx0 + gapHalf],
    [sc.idx1 - gapHalf, sc.idx1 + gapHalf],
  ];
}

// ---------------------------------------------------------------------------
// Shortcut visuals: lane ribbon, tire ruts, painted chevrons, gate posts + sign
// ---------------------------------------------------------------------------
export function buildShortcutVisuals(root, sc, { mainSamples, mainHalfWidth = 8, rampDeckTex, isNight = false } = {}) {
  const group = new THREE.Group();
  group.name = `shortcut-${sc.id}`;
  root.add(group);
  const S = sc.samples;
  const hw = sc.halfWidth;

  // --- lane surface ---
  const dirt = createDirtLaneTextures({ repeat: [1, 1], tint: sc.laneTint, wet: sc.wetLane || isNight });
  const laneMat = new THREE.MeshStandardMaterial({
    map: dirt.map,
    bumpMap: dirt.bumpMap,
    normalMap: dirt.normalMap || null,
    bumpScale: 0.35,
    roughness: isNight ? 0.55 : 0.94,
    metalness: 0.02,
    envMapIntensity: isNight ? 1.1 : 0.35,
    color: isNight ? 0xc9d2e6 : 0xffffff,
  });
  const laneGeo = buildRibbon(S, {
    lateralMin: -hw, lateralMax: hw, y: 0.035, crown: 0.05, lateralSegs: 6, uvV: 9, length: sc.length, closed: false,
  });
  const lane = new THREE.Mesh(laneGeo, laneMat);
  lane.receiveShadow = true;
  group.add(lane);

  // --- feathered dirt skirts so the lane does not look pasted on the terrain ---
  const skirtTex = createDirtLaneTextures({ repeat: [1, 1], tint: sc.laneTint, wet: sc.wetLane || isNight });
  const skirtMat = new THREE.MeshStandardMaterial({
    map: skirtTex.map, roughness: 1.0, metalness: 0.0, transparent: true, opacity: 0.92, color: 0xffffff, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  for (const side of [-1, 1]) {
    const sg = buildRibbon(S, {
      lateralMin: side * (hw - 0.2), lateralMax: side * (hw + 1.6), y: 0.012, crown: 0, edgeLift: -0.03,
      lateralSegs: 2, uvV: 9, length: sc.length, closed: false,
    });
    // Fade the outer edge via vertex alpha
    const pos = sg.attributes.position;
    const cols = new Float32Array(pos.count * 4);
    const colsPerRow = 3;
    for (let i = 0; i < pos.count; i++) {
      const j = i % colsPerRow;
      cols[i * 4] = 1; cols[i * 4 + 1] = 1; cols[i * 4 + 2] = 1;
      cols[i * 4 + 3] = j === 1 || j === 2 ? 0.0 : 0.85;
    }
    sg.setAttribute('color', new THREE.BufferAttribute(cols, 4));
    skirtMat.vertexColors = true;
    const m = new THREE.Mesh(sg, skirtMat);
    m.renderOrder = 1;
    group.add(m);
  }

  // --- painted chevrons down the lane (arrow markers pointing along travel) ---
  const chevTex = createChevronTexture({
    colorA: sc.accent, colorB: isNight ? '#ffffff' : '#fff7e0', glow: isNight ? 10 : 0, repeat: [1, 1],
  });
  const chevMat = new THREE.MeshBasicMaterial({
    map: chevTex, transparent: true, opacity: isNight ? 0.95 : 0.9, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: true,
    fog: true,
  });
  const chevGeo = buildRibbon(S, {
    lateralMin: -hw * 0.36, lateralMax: hw * 0.36, y: 0.085, crown: 0.02, lateralSegs: 1, uvV: 7.5, length: sc.length, closed: false,
  });
  const chevrons = new THREE.Mesh(chevGeo, chevMat);
  chevrons.renderOrder = 2;
  group.add(chevrons);

  // --- entry + exit gates ---
  const gateMatCache = new Map();
  const mat = (key, make) => {
    if (!gateMatCache.has(key)) gateMatCache.set(key, make());
    return gateMatCache.get(key);
  };
  const woodMat = mat('wood', () => new THREE.MeshStandardMaterial({ color: 0x6b4527, roughness: 0.92, metalness: 0.0 }));
  const woodDark = mat('woodDark', () => new THREE.MeshStandardMaterial({ color: 0x3c2716, roughness: 0.95, metalness: 0.0 }));
  const steelMat = mat('steel', () => new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.45, metalness: 0.8, envMapIntensity: 1.2 }));
  const accentColor = new THREE.Color(sc.accent);
  const glowMat = mat('glow', () => new THREE.MeshStandardMaterial({
    color: accentColor, emissive: accentColor, emissiveIntensity: isNight ? 1.6 : 0.45, roughness: 0.4, metalness: 0.1,
  }));
  const lampMat = mat('lamp', () => new THREE.MeshStandardMaterial({
    color: sc.accent2, emissive: new THREE.Color(sc.accent2), emissiveIntensity: isNight ? 1.2 : 0.25, roughness: 0.5,
  }));

  const placeGate = (smp, label, sub, flip) => {
    const g = new THREE.Group();
    g.position.copy(smp.pos);
    g.rotation.y = smp.yaw;
    const span = hw + 1.25;
    const postH = smp === S[0] || label === 'SPLIT' ? 5.2 : 4.6;
    if (sc.gateStyle === 'neon') {
      for (const lx of [-span, span]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, postH, 0.34), steelMat);
        post.position.set(lx, postH / 2, 0);
        post.castShadow = true;
        g.add(post);
        const tube = new THREE.Mesh(new THREE.BoxGeometry(0.1, postH * 0.8, 0.1), glowMat);
        tube.position.set(lx * 0.985, postH * 0.5, 0.22);
        g.add(tube);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.34, 0.3, 0.4), steelMat);
      beam.position.set(0, postH, 0);
      g.add(beam);
      const neonBar = new THREE.Mesh(new THREE.BoxGeometry(span * 2 - 0.2, 0.1, 0.1), glowMat);
      neonBar.position.set(0, postH - 0.24, 0.24);
      g.add(neonBar);
      const topArc = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.5, 0.16, 0.5), glowMat);
      topArc.position.set(0, postH + 0.2, 0);
      g.add(topArc);
    } else {
      for (const lx of [-span, span]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, postH, 8), woodMat);
        post.position.set(lx, postH / 2, 0);
        post.castShadow = true;
        g.add(post);
        // diagonal brace
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.9, 0.14), woodDark);
        brace.position.set(lx - Math.sign(lx) * 0.62, postH - 0.85, 0);
        brace.rotation.z = Math.sign(lx) * 0.72;
        g.add(brace);
        // hanging lantern
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.44, 0.34), lampMat);
        lamp.position.set(lx, 2.5, 0.0);
        g.add(lamp);
      }
      // rustic sign beam + small roof
      const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.7, 0.34, 0.34), woodMat);
      beam.position.set(0, postH, 0);
      beam.castShadow = true;
      g.add(beam);
      const beam2 = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.3, 0.2, 0.24), woodDark);
      beam2.position.set(0, postH - 0.62, 0);
      g.add(beam2);
      const roofL = new THREE.Mesh(new THREE.BoxGeometry(span * 0.95 + 0.6, 0.12, 0.9), woodDark);
      roofL.position.set(-span * 0.5, postH + 0.56, 0);
      roofL.rotation.z = 0.38;
      g.add(roofL);
      const roofR = new THREE.Mesh(new THREE.BoxGeometry(span * 0.95 + 0.6, 0.12, 0.9), woodDark);
      roofR.position.set(span * 0.5, postH + 0.56, 0);
      roofR.rotation.z = -0.38;
      g.add(roofR);
    }
    // sign board facing approaching traffic
    const signTex = createShortcutSignTexture({
      label, sub, bg: sc.gateStyle === 'neon' ? '#07101c' : '#241608',
      fg: sc.accent, accent: sc.accent2, neon: sc.gateStyle === 'neon',
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: isNight ? 0.85 : 0.28,
      roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide,
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(span * 1.35, 9.4), Math.min(span * 1.35, 9.4) / 4), signMat);
    sign.position.set(0, postH - 0.62 - 0.5, -0.23);
    sign.rotation.y = Math.PI;
    g.add(sign);
    if (flip) g.scale.x = -1;
    group.add(g);
    return g;
  };
  placeGate(S[1], sc.shortLabel, 'ALTERNATE ROUTE', false);
  placeGate(S[S.length - 3], 'REJOIN', 'MAIN ROAD', false);

  // --- marker posts with chevron flags along the lane edges (keep you on the trail at night) ---
  const postGeo = new THREE.CylinderGeometry(0.06, 0.08, 1.25, 6);
  postGeo.translate(0, 0.62, 0);
  const flagGeo = new THREE.BoxGeometry(0.06, 0.3, 0.5);
  const markerItems = [];
  const flagItems = [];
  for (let i = 3; i < S.length - 3; i += 4) {
    const s = S[i];
    for (const side of [-1, 1]) {
      const lat = side * (hw + 0.45);
      const p = s.pos.clone().addScaledVector(s.right, lat);
      markerItems.push({ x: p.x, y: p.y - 0.05, z: p.z, ry: s.yaw, s: 1 });
      const fp = s.pos.clone().addScaledVector(s.right, lat - side * 0.28);
      flagItems.push({ x: fp.x, y: fp.y + 1.08, z: fp.z, ry: s.yaw, s: 1 });
    }
  }
  if (markerItems.length) {
    const addInst = (geo, material, items, name) => {
      const inst = new THREE.InstancedMesh(geo, material, items.length);
      inst.name = name;
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      items.forEach((it, i) => {
        q.setFromAxisAngle(up, it.ry || 0);
        m.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.s || 1, it.s || 1, it.s || 1));
        inst.setMatrixAt(i, m);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = false;
      inst.frustumCulled = false;
      group.add(inst);
      return inst;
    };
    addInst(postGeo, woodDark, markerItems, `sc-${sc.id}-posts`);
    addInst(flagGeo, glowMat, flagItems, `sc-${sc.id}-flags`);
  }

  return group;
}

// ---------------------------------------------------------------------------
// Jump ramps
// ---------------------------------------------------------------------------
const _up = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();

/**
 * Build an angled launch ramp mesh at a position along `samples` (fraction `t`) and return the
 * physics descriptor the engine uses: entry point (x,y,z), unit tangent/right, length, width, height.
 */
export function buildRamp(root, samples, {
  id, t = 0.5, lateral = 0, width = 4.6, length = 6.4, height = 1.55,
  colorA = '#ffd21e', colorB = '#22e0ff', wet = false, booster = true,
} = {}) {
  const n = samples.length;
  const fi = Math.max(0, Math.min(n - 1.001, t * (n - 1)));
  const i = Math.floor(fi);
  const f = fi - i;
  const a = samples[i];
  const b = samples[Math.min(n - 1, i + 1)];
  const px = a.pos.x + (b.pos.x - a.pos.x) * f;
  const py = a.pos.y + (b.pos.y - a.pos.y) * f;
  const pz = a.pos.z + (b.pos.z - a.pos.z) * f;
  const tx0 = a.tangent.x + (b.tangent.x - a.tangent.x) * f;
  const tz0 = a.tangent.z + (b.tangent.z - a.tangent.z) * f;
  const tl = Math.hypot(tx0, tz0) || 1;
  const tx = tx0 / tl;
  const tz = tz0 / tl;
  // right = tangent × up
  const rx = -tz;
  const rz = tx;
  const ex = px + rx * lateral;
  const ez = pz + rz * lateral;
  const ey = py;
  const yaw = Math.atan2(tx, tz);

  const group = new THREE.Group();
  group.name = `ramp-${id}`;
  group.position.set(ex, ey, ez);
  group.rotation.y = yaw; // local +z = travel, local +x = -right
  root.add(group);

  const slope = Math.atan2(height, length);
  const deckLen = Math.hypot(length, height);

  const steel = new THREE.MeshStandardMaterial({ color: 0x30343f, roughness: 0.55, metalness: 0.65, envMapIntensity: 0.8 });
  const steelDark = new THREE.MeshStandardMaterial({ color: 0x121419, roughness: 0.7, metalness: 0.5 });
  const deckTex = createRampDeckTexture({ colorA, colorB, dark: wet ? '#0d1018' : '#161a22' });
  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTex, emissiveMap: deckTex, emissive: 0xffffff, emissiveIntensity: wet ? 0.42 : 0.2,
    roughness: wet ? 0.42 : 0.72, metalness: 0.25, envMapIntensity: wet ? 1.3 : 0.6,
  });

  // Sloped deck slab
  const slab = new THREE.Mesh(new THREE.BoxGeometry(width, 0.14, deckLen), steelDark);
  slab.position.set(0, height / 2 - 0.05, length / 2);
  slab.rotation.x = -slope;
  slab.castShadow = true;
  slab.receiveShadow = true;
  group.add(slab);

  // Chevron top surface (face up, arrows toward the lip)
  const top = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.98, deckLen * 0.98), deckMat);
  top.position.set(0, height / 2 + 0.035, length / 2);
  top.rotation.x = -Math.PI / 2 - slope;
  top.receiveShadow = true;
  group.add(top);

  // Side rails in hazard yellow
  const railMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(colorA), roughness: 0.5, metalness: 0.3, emissive: new THREE.Color(colorA), emissiveIntensity: wet ? 0.5 : 0.12 });
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, deckLen), railMat);
    rail.position.set(sx * (width / 2 - 0.02), height / 2 + 0.07, length / 2);
    rail.rotation.x = -slope;
    group.add(rail);
  }

  // Solid side wedges so the ramp reads as a physical wedge from the side
  const wedgeGeo = new THREE.BufferGeometry();
  const wv = [];
  const hw = width / 2;
  // left side (x = -hw)
  wv.push(-hw, 0, 0, -hw, 0, length, -hw, height, length);
  // right side (x = +hw) reversed winding
  wv.push(hw, 0, 0, hw, height, length, hw, 0, length);
  // back wall
  wv.push(-hw, 0, length, hw, 0, length, -hw, height, length);
  wv.push(hw, 0, length, hw, height, length, -hw, height, length);
  wedgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(wv, 3));
  wedgeGeo.computeVertexNormals();
  const wedge = new THREE.Mesh(wedgeGeo, new THREE.MeshStandardMaterial({ color: 0x232731, roughness: 0.7, metalness: 0.45, side: THREE.DoubleSide }));
  wedge.castShadow = true;
  group.add(wedge);

  // Entry lip plate + back support buttress
  const lip = new THREE.Mesh(new THREE.BoxGeometry(width + 0.3, 0.06, 0.5), steel);
  lip.position.set(0, 0.03, 0.12);
  group.add(lip);
  const back = new THREE.Mesh(new THREE.BoxGeometry(width * 0.86, height * 0.72, 0.3), steel);
  back.position.set(0, height * 0.36, length - 0.32);
  back.castShadow = true;
  group.add(back);

  // Two small glow beacons at the lip corners
  const beaconMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(colorB), emissive: new THREE.Color(colorB), emissiveIntensity: wet ? 1.6 : 0.7, roughness: 0.4 });
  for (const sx of [-1, 1]) {
    const bc = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 0.3), beaconMat);
    bc.position.set(sx * (hw - 0.05), height + 0.12, length - 0.1);
    group.add(bc);
  }

  return {
    id,
    booster,
    // physics frame (world space, entry at road surface)
    x: ex, y: ey, z: ez,
    tx, tz, rx, rz,
    length, width, height, halfWidth: hw, slope,
    // geometry centre for effects
    midX: ex + tx * (length * 0.5),
    midZ: ez + tz * (length * 0.5),
    group,
  };
}

/**
 * Helper: create an instanced marker set for linear items (used for posts, flags).
 * Kept local to roadDetail so maps don't need to re-implement matrices.
 */
export function addMarkerInstances(root, geo, material, items, name, { castShadow = false } = {}) {
  const inst = new THREE.InstancedMesh(geo, material, items.length);
  inst.name = name;
  const m = new THREE.Matrix4();
  const scl = new THREE.Vector3();
  items.forEach((it, i) => {
    _q.setFromAxisAngle(_up, it.ry || 0);
    const s = it.s ?? 1;
    scl.set(it.sx ?? s, it.sy ?? s, it.sz ?? s);
    m.compose(new THREE.Vector3(it.x, it.y, it.z), _q, scl);
    inst.setMatrixAt(i, m);
  });
  inst.instanceMatrix.needsUpdate = true;
  inst.castShadow = castShadow;
  root.add(inst);
  return inst;
}
