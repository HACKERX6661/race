// Software preview renderer for the procedural cars (no WebGL needed).
// Builds real CarVisual instances, projects their triangles with a tiny z-sorted flat shader and
// writes PNGs to scripts/out/ so the shape can be eyeballed. Run: node scripts/dbg_carrender.mjs [style ...]
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';

// --- minimal DOM canvas stub (textures are CanvasTexture backed) ---
const stubCanvas = () => {
  const c = createCanvas(64, 64);
  return c;
};
globalThis.document = {
  createElement: (tag) => {
    if (tag === 'canvas') return stubCanvas();
    return { style: {}, appendChild() {}, addEventListener() {} };
  },
  body: { appendChild() {} },
};
globalThis.window = globalThis;
globalThis.self = globalThis;
if (!globalThis.URL.createObjectURL) globalThis.URL.createObjectURL = () => 'blob:x';

const THREE = await import('three');
const cf = await import('../src/world/carFactory.js');
const roster = await import('../src/core/roster.js');

const styles = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const want = styles.length ? styles : ['hyper', 'coupe', 'tuner', 'muscle', 'rally', 'gt3'];
const kitFor = roster.kitForId || (() => ({ stretch: 1, widen: 1, height: 1, wheel: 1, roof: 1, deck: 1, rake: 0, livery: 'none' }));

const W = 760, H = 440;

function renderCar(car, views) {
  car.group.updateWorldMatrix(true, true);
  // collect triangles in car-local world space
  const tris = [];
  car.group.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.material || o.visible === false) return;
    if (o.isContactShadow) return;
    const g = o.geometry;
    const pos = g.attributes.position;
    const idx = g.index ? g.index.array : null;
    const mat = o.material;
    let base = mat.color ? [mat.color.r, mat.color.g, mat.color.b] : [0.7, 0.7, 0.7];
    const emis = mat.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b) > 0.05 && (mat.emissiveIntensity || 0) > 0.5;
    if (o === car._contact) return;
    const alpha = mat.transparent ? Math.min(0.72, mat.opacity == null ? 1 : mat.opacity) : 1;
    if (alpha < 0.25) return;
    const v = new THREE.Vector3();
    const P = [];
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); P.push(v.clone()); }
    const n = idx ? idx.length : pos.count;
    for (let i = 0; i < n; i += 3) {
      const a = P[idx ? idx[i] : i], b = P[idx ? idx[i + 1] : i + 1], c = P[idx ? idx[i + 2] : i + 2];
      tris.push({ a, b, c, base, emis, alpha });
    }
  });
  const out = [];
  for (const view of views) {
    const cam = new THREE.PerspectiveCamera(view.fov || 32, W / H, 0.1, 100);
    cam.position.set(...view.eye);
    cam.lookAt(new THREE.Vector3(...view.at));
    cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const light = new THREE.Vector3(0.45, 0.8, 0.5).normalize();
    if (view.light) light.set(...view.light).normalize();
    const proj = tris.map((t) => {
      const pa = t.a.clone().project(cam), pb = t.b.clone().project(cam), pc = t.c.clone().project(cam);
      if (pa.z > 1 || pb.z > 1 || pc.z > 1) return null;
      // backface cull in screen space
      const area = (pb.x - pa.x) * (pc.y - pa.y) - (pc.x - pa.x) * (pb.y - pa.y);
      const nrm = new THREE.Vector3().subVectors(t.b, t.a).cross(new THREE.Vector3().subVectors(t.c, t.a));
      const areaWorld = nrm.length(); if (areaWorld < 1e-9) return null;
      nrm.multiplyScalar(1 / areaWorld);
      // facing: normal toward camera?
      const toCam = new THREE.Vector3().subVectors(cam.position, t.a);
      const facing = nrm.dot(toCam);
      if (facing < 0) return null;
      const depth = (t.a.distanceTo(cam.position) + t.b.distanceTo(cam.position) + t.c.distanceTo(cam.position)) / 3;
      const diff = Math.max(0, nrm.dot(light));
      const col = t.emis ? t.base.map((c) => Math.min(1, c * 1.6 + 0.35)) : t.base.map((c) => c * (0.34 + 0.72 * diff));
      return { pa, pb, pc, depth, col, alpha: t.alpha, facing };
    }).filter(Boolean);
    proj.sort((x, y) => y.depth - x.depth);
    const cv = createCanvas(W, H);
    const ctx = cv.getContext('2d');
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, view.bg0 || '#7fb2e6'); sky.addColorStop(0.55, view.bg1 || '#cfe3f5'); sky.addColorStop(0.56, view.bg2 || '#8e9aa3'); sky.addColorStop(1, view.bg3 || '#6b747c');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    const toPx = (p) => [(p.x * 0.5 + 0.5) * W, (1 - (p.y * 0.5 + 0.5)) * H];
    for (const t of proj) {
      const A = toPx(t.pa), B = toPx(t.pb), C = toPx(t.pc);
      ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.lineTo(C[0], C[1]); ctx.closePath();
      ctx.fillStyle = `rgba(${Math.round(t.col[0] * 255)},${Math.round(t.col[1] * 255)},${Math.round(t.col[2] * 255)},${t.alpha})`;
      ctx.fill();
    }
    out.push(cv);
  }
  return out;
}

const VIEWS = [
  { name: 'rear34', eye: [-2.6, 1.55, 5.0], at: [0, 0.55, 0.1], fov: 30 },       // like the reference: rear 3/4 from the left?
  { name: 'rear34r', eye: [3.0, 1.5, 4.6], at: [0, 0.55, 0.1], fov: 30 },
  { name: 'side', eye: [6.5, 1.0, 0.0], at: [0, 0.55, 0.0], fov: 28 },
  { name: 'front34', eye: [-2.8, 1.25, -4.8], at: [0, 0.55, 0.0], fov: 30 },
];

fs.mkdirSync(new URL('./out/', import.meta.url), { recursive: true });
for (const style of want) {
  const car = roster.ROSTER.find((c) => c.modelStyle === style && roster.kitForId(c.id, c.modelStyle, c.era).livery === 'stripes') || roster.ROSTER.find((c) => c.modelStyle === style);
  const kit = kitFor(car.id, car.modelStyle, car.era);
  let v;
  try {
    v = new cf.CarVisual(style, { paint: style === 'hyper' ? '#c9d2dc' : ['#e11d48', '#2563eb', '#f59e0b'][style.length % 3], finish: 'metallic', spoiler: style === 'rally' ? 'ducktail' : 'swan', rims: 'split', tires: 'stock', kit }, { headlightsOn: false });
  } catch (err) {
    console.log('BUILD FAIL', style, err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err);
    continue;
  }
  let meshes = 0, tris = 0, bad = 0;
  v.group.traverse((o) => {
    if (!o.isMesh) return; meshes++;
    const pos = o.geometry.attributes.position; tris += (o.geometry.index ? o.geometry.index.count : pos.count) / 3;
    for (let i = 0; i < pos.count; i++) if (!Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))) { bad++; break; }
  });
  const imgs = renderCar(v, VIEWS);
  const sheet = createCanvas(W * 2, H * 2);
  const sctx = sheet.getContext('2d');
  imgs.forEach((im, i) => sctx.drawImage(im, (i % 2) * W, Math.floor(i / 2) * H));
  fs.writeFileSync(new URL(`./out/car_${style}.png`, import.meta.url), sheet.toBuffer('image/png'));
  console.log(`${style.padEnd(6)} meshes=${meshes} tris=${Math.round(tris)} badGeos=${bad} fallback=${v.fallback} kit=${JSON.stringify(kit)}`);
  v.dispose();
}
console.log('carshape cache size', cf.CAR_STYLES.length);
