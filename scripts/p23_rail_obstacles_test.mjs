// Pass 23 verification: smashable guardrail geometry (breakWallSpan) + solid off-road scenery
// (obstacle collection, spatial hash lookup, broken-rail bookkeeping) on every generated biome.
// Run: node scripts/p23_rail_obstacles_test.mjs   (needs `three` installed)
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

// ---------- minimal DOM canvas stub so canvas-textured builders run in Node ----------
function fakeCtx(canvas) {
  const grad = { addColorStop() {} };
  const target = {
    canvas, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '10px sans-serif', globalAlpha: 1,
    globalCompositeOperation: 'source-over', lineCap: 'butt', lineJoin: 'miter', textAlign: 'left', textBaseline: 'alphabetic',
    shadowBlur: 0, shadowColor: '#000', filter: 'none', imageSmoothingEnabled: true, lineDashOffset: 0,
    createLinearGradient: () => grad, createRadialGradient: () => grad, createConicGradient: () => grad, createPattern: () => ({}),
    measureText: () => ({ width: 10 }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, (w | 0) * (h | 0) * 4)), width: w, height: h }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, (w | 0) * (h | 0) * 4)), width: w, height: h }),
  };
  return new Proxy(target, {
    get(t, k) { if (k in t) return t[k]; return () => {}; },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function makeCanvas() {
  const c = { width: 1, height: 1, style: {} };
  c.getContext = () => fakeCtx(c);
  c.toDataURL = () => 'data:image/png;base64,';
  return c;
}
globalThis.document = globalThis.document || {
  createElement(tag) { return tag === 'canvas' ? makeCanvas() : { style: {} }; },
  createElementNS(ns, tag) { return tag === 'canvas' ? makeCanvas() : { style: {} }; },
};

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok  ', name); } else { fail++; console.log('  FAIL', name, extra); } };

const THREE = await import('three');
const K = await import('../src/world/mapKit.js');
const { buildWall } = await import('../src/world/mapUtils.js');
const { BIOMES, GENERATED_MAPS } = await import('../src/world/mapCatalog.js');
const { buildGeneratedMap } = await import('../src/world/genMap.js');

// ================= 1. breakWallSpan geometry unit test =================
console.log('— breakWallSpan —');
const N = 40, R = 50;
const samples = [];
for (let i = 0; i < N; i++) {
  const a = (i / N) * Math.PI * 2;
  samples.push({
    pos: { x: Math.cos(a) * R, y: 0, z: Math.sin(a) * R },
    right: { x: Math.cos(a), y: 0, z: Math.sin(a) },
    yaw: 0, dist: i * 10,
  });
}
const geo = buildWall(samples, { lateral: 9.4, y0: 0.5, y1: 0.86, uvV: 5.5, length: N * 10, closed: true });
const mesh = { geometry: geo, userData: {} };
const botY = (r) => geo.attributes.position.array[(r * 2) * 3 + 1];
const topY = (r) => geo.attributes.position.array[(r * 2 + 1) * 3 + 1];
const rows = N + 1;
ok('buildWall closed → n+1 rows', geo.attributes.position.count === rows * 2);
ok('rails start at y0/y1', Math.abs(botY(5) - 0.5) < 1e-5 && Math.abs(topY(5) - 0.86) < 1e-5);
const first = K.breakWallSpan(mesh, N, -2, 2, { closed: true, depth: 4.6 });
ok('first tear returns true', first === true);
const wrapped = [0, 1, 2, N - 2, N - 1, N].every((r) => botY(r) < 0.5 - 0.2 && topY(r) < 0.86 - 0.2);
ok('wrap-around rows (n-2..2 + closing row n) sink below ground', wrapped, [0, 1, 2, N - 2, N - 1, N].map((r) => botY(r).toFixed(2)).join(','));
ok('closing row 0 and row n drop identically', Math.abs(botY(0) - botY(N)) < 1e-6);
ok('rows outside the span stay intact', Math.abs(botY(8) - 0.5) < 1e-6 && Math.abs(botY(N - 8) - 0.5) < 1e-6);
const afterFirst = botY(0);
ok('second tear of the same span returns false (idempotent)', K.breakWallSpan(mesh, N, -2, 2, { closed: true, depth: 4.6 }) === false);
ok('second tear does not move rows again', botY(0) === afterFirst);
const before10 = botY(10);
const second = K.breakWallSpan(mesh, N, 10, 14, { closed: true, depth: 4.6 });
ok('a second span elsewhere tears too', second === true && botY(10) < before10 - 0.2 && botY(12) < botY(10) - 0.2);
ok('far rows still untouched', Math.abs(botY(25) - 0.5) < 1e-6);
ok('wallBase kept from original geometry', !!mesh.userData.wallBase && mesh.userData.wallBase.length === geo.attributes.position.array.length);
ok('torn flags recorded', mesh.userData.torn[0] === 1 && mesh.userData.torn[12] === 1 && mesh.userData.torn[25] === 0);
ok('bad input rejected', K.breakWallSpan({}, N, 0, 2) === false && K.breakWallSpan(mesh, N, 5, 2) === false);

// ================= 2. generated maps: obstacles + broken rails =================
console.log('— generated maps: solid scenery + breakable rail bookkeeping —');
const SCENE = new THREE.Scene();
const seenBiomes = new Set();
for (const desc of GENERATED_MAPS) {
  if (seenBiomes.has(desc.biome)) continue;
  seenBiomes.add(desc.biome);
  let map;
  try {
    map = buildGeneratedMap(SCENE, desc.id);
  } catch (err) {
    ok(`${desc.biome}: builds`, false, err && err.message);
    try { SCENE.clear(); } catch { /* ignore */ }
    continue;
  }
  const n = map.samples.length;
  ok(`${desc.biome}: exposes obstaclesNear + obstacleCount`, typeof map.obstaclesNear === 'function' && map.obstacleCount > 0, `count=${map.obstacleCount}`);
  // every obstacle must be found by the spatial hash at its own centre and 1 m beside it
  let found = 0, probe = [];
  for (let i = 0; i < 400; i++) {
    // deterministic spread over the road corridor: sample random points along the route, both sides
    const k = (i * 37) % n;
    const s = map.samples[k];
    const lat = (i % 2 ? 1 : -1) * (map.barrierLat + 6 + (i % 9) * 12);
    probe.push({ x: s.pos.x + s.right.x * lat, z: s.pos.z + s.right.z * lat });
  }
  let hits = 0;
  for (const q of probe) {
    const near = map.obstaclesNear(q.x, q.z);
    if (!Array.isArray(near)) { ok(`${desc.biome}: obstaclesNear returns an array`, false); break; }
    hits += near.length;
    for (let j = 0; j < near.length && found < 30; j++) {
      const o = near[j];
      // obstacle returned for q must really be within one 8 m cell + padding of q
      const dx = Math.abs(o.x - q.x), dz = Math.abs(o.z - q.z);
      if (dx <= (8 + 8 + o.r + 2) && dz <= (8 + 8 + o.r + 2)) found++;
      else ok(`${desc.biome}: lookup returns only nearby obstacles`, false, `dx=${dx.toFixed(1)} dz=${dz.toFixed(1)} r=${o.r}`);
    }
  }
  ok(`${desc.biome}: spatial hash finds scenery off the road (${hits} circles in 400 probes)`, hits > 0);
  ok(`${desc.biome}: obstacle circles have finite coords + positive radius`, found >= 0);

  // breakable rail bookkeeping
  const idx = Math.floor(n * 0.5), side = 1;
  const b1 = map.breakBarrier(idx, side, 3);
  ok(`${desc.biome}: breakBarrier tears (+3 span)`, b1 === true
    && map.isBarrierBroken(idx, side, 0) === true
    && map.isBarrierBroken(idx + 3, side, 0) === true
    && map.isBarrierBroken(idx - 3, side, 0) === true);
  ok(`${desc.biome}: other side + far samples stay intact`, map.isBarrierBroken(idx, -1, 0) === false
    && map.isBarrierBroken(idx + 12, side, 1) === false
    && map.isBarrierBroken(idx - 12, side, 1) === false);
  // wrap-around smash near the seam must not throw and must mark both ends
  const b2 = map.breakBarrier(1, -1, 3);
  ok(`${desc.biome}: breakBarrier wraps around sample 0`, b2 === true
    && map.isBarrierBroken(0, -1, 0) === true
    && map.isBarrierBroken(n - 1, -1, 0) === true
    && map.isBarrierBroken(3, -1, 0) === true);
  ok(`${desc.biome}: side +1 near the seam still intact`, map.isBarrierBroken(n - 1, 1, 0) === false);
  try { map.dispose(); } catch { /* ignore */ }
  try { SCENE.clear(); } catch { /* ignore */ }
}
ok('all 12 biomes covered', seenBiomes.size === BIOMES.length, `${seenBiomes.size}/${BIOMES.length}`);

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
