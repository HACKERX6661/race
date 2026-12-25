// Diagnostic: what does one generated route allocate? (textures by size, geometry bytes, instances)
import { createCanvas } from '@napi-rs/canvas';
const realCreate = (w = 300, h = 150) => { const c = createCanvas(w, h); c.style = {}; c.addEventListener = () => {}; c.removeEventListener = () => {}; return c; };
globalThis.document = { createElement(tag) { return String(tag).toLowerCase() === 'canvas' ? realCreate() : { style: {}, addEventListener() {}, removeEventListener() {}, appendChild() {}, setAttribute() {} }; } };
globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
globalThis.self = globalThis;
const THREE = await import('three');
const { buildGeneratedMap } = await import('../src/world/genMap.js');
const { MAP_CATALOG, isGeneratedMap } = await import('../src/world/mapCatalog.js');
const gen = MAP_CATALOG.filter((m) => isGeneratedMap(m.id));
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 3000);
const zero = new THREE.Vector3();
for (const id of ['savanna-1', 'tropic-2', 'coast-5']) {
  const t0 = performance.now();
  const map = buildGeneratedMap(scene, id);
  const ms = performance.now() - t0;
  const tex = new Map();
  let geoBytes = 0, instBytes = 0, meshes = 0, insts = 0, sharedGeo = 0;
  const seenG = new Set();
  scene.traverse((o) => {
    if (!o.isMesh && !o.isPoints && !o.isLine) return;
    meshes++;
    const g = o.geometry;
    if (g && !seenG.has(g)) {
      seenG.add(g);
      let b = 0;
      for (const k in g.attributes) b += g.attributes[k].array.byteLength;
      if (g.index) b += g.index.array.byteLength;
      geoBytes += b;
    }
    if (o.isInstancedMesh) {
      insts += o.count;
      let b = 0;
      for (const k in g.attributes) { const at = g.attributes[k]; if (at.isInstancedBufferAttribute) b += at.array.byteLength; }
      instBytes += b;
    }
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) for (const k of ['map', 'roughnessMap', 'bumpMap', 'emissiveMap', 'normalMap', 'alphaMap']) {
      const t = m[k];
      if (t && t.image && t.image.width) tex.set(t.uuid, `${t.image.width}x${t.image.height} ${k}`);
    }
  });
  const list = [...tex.values()];
  console.log(`${id}: ${ms.toFixed(0)}ms | geo ${(geoBytes / 1048576).toFixed(1)}MB + instAttr ${(instBytes / 1048576).toFixed(1)}MB | meshes ${meshes} insts ${insts} | textures ${list.length}: ${list.sort().join(', ')} | fog=${!!scene.fog}`);
  map.dispose();
}
