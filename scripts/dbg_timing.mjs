// Diagnostic: time the generated-map build with a REAL 2D canvas (@napi-rs/canvas, Skia — same engine
// Chrome uses) so sky/terrain/road texture painting is measured for real. Geometry + CPU only; GPU
// upload and shader compilation are not included.
import { createCanvas } from '@napi-rs/canvas';
const realCreate = (w = 300, h = 150) => {
  const c = createCanvas(w, h);
  c.style = {};
  c.addEventListener = () => {};
  c.removeEventListener = () => {};
  return c;
};
globalThis.document = {
  createElement(tag) {
    const tagL = String(tag).toLowerCase();
    if (tagL === 'canvas') return realCreate();
    return { style: {}, addEventListener() {}, removeEventListener() {}, appendChild() {}, setAttribute() {} };
  },
};
globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
globalThis.self = globalThis;
const THREE = await import('three');
const { buildGeneratedMap } = await import('../src/world/genMap.js');
const { MAP_CATALOG, isGeneratedMap } = await import('../src/world/mapCatalog.js');
const gen = MAP_CATALOG.filter((m) => isGeneratedMap(m.id));
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 3000);
cam.position.set(0, 10, 20);
const zero = new THREE.Vector3();

// Time the sky texture generator alone for a few routes
const K = await import('../src/world/mapKit.js');
{
  const d = gen[0];
  const t0 = performance.now();
  for (let i = 0; i < 5; i++) { const tx = K.makeSkyTexture(d.skyDef); tx.dispose(); }
  console.log('makeSkyTexture:', ((performance.now() - t0) / 5).toFixed(1), 'ms each (2048x1024)', d.id);
}

let built = 0, fails = 0, total = 0, max = 0, maxId = '', texBytes = 0;
const rows = [];
for (const d of gen) {
  const t0 = performance.now();
  let map = null;
  try {
    map = buildGeneratedMap(scene, d.id);
    for (let i = 0; i < 3; i++) map.update(i * 0.016, 0.016, cam, zero);
    built++;
  } catch (err) {
    fails++;
    console.log('FAIL', d.id, String((err && err.stack) || err).split('\n').slice(0, 4).join(' | '));
  }
  const ms = performance.now() - t0;
  let tb = 0, tex = 0;
  scene.traverse((o) => {
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) for (const k of ['map', 'roughnessMap', 'bumpMap', 'emissiveMap', 'normalMap', 'alphaMap']) {
      const t = m[k];
      if (t && t.image && t.image.width && !t.__c) { t.__c = 1; tex++; tb += t.image.width * t.image.height * 4; }
    }
  });
  if (map) { try { map.dispose(); } catch (err) { console.log('DISPOSE FAIL', d.id, String(err).slice(0, 160)); fails++; } }
  total += ms; if (ms > max) { max = ms; maxId = d.id; }
  texBytes += tb;
  rows.push([d.id, ms, tex, Math.round(tb / 1048576)]);
}
rows.sort((a, b) => b[1] - a[1]);
console.log('top10 slowest:', rows.slice(0, 10).map((r) => `${r[0]} ${r[1].toFixed(0)}ms tex=${r[2]} ${r[3]}MB`).join(' | '));
const avg = (i) => Math.round(rows.reduce((s, r) => s + r[i], 0) / rows.length);
console.log('DONE built', built, 'fails', fails, 'avgMs', (total / Math.max(1, built)).toFixed(0), 'maxMs', max.toFixed(0), maxId, 'avgTex', avg(2), 'avgTexMB', avg(3));
