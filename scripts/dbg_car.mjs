// Diagnostic: build CarVisual bodies headlessly and report geometry health.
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
  return new Proxy(target, { get(t, k) { if (k in t) return t[k]; return () => {}; }, set(t, k, v) { t[k] = v; return true; } });
}
globalThis.document = { createElement(tag) { const c = { width: 1, height: 1, style: {} }; c.getContext = () => fakeCtx(c); c.toDataURL = () => 'data:image/png;base64,'; return c; } };
globalThis.window = globalThis;
const THREE = await import('three');
const cf = await import('../src/world/carFactory.js');
const { ROSTER, kitForId, BODY_STYLES } = await import('../src/core/roster.js');
for (const style of BODY_STYLES) {
  const car = ROSTER.find((c) => c.modelStyle === style);
  const k = kitForId(car.id, car.modelStyle, car.era);
  const sp = cf.deriveCarSpec(style, k);
  const look = { paint: '#e11d48', finish: 'gloss', spoiler: 'none', rims: 'sport', tires: 'stock', underglow: 'none', kit: k };
  const v = new cf.CarVisual(style, look, { headlightsOn: false });
  let bad = 0, verts = 0, tris = 0, bodyV = 0, bodyTri = 0, bodyX0 = 0, bodyX1 = 0, bodyLen = 0;
  let bodyMesh = null;
  v.group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    const pos = g.attributes.position;
    verts += pos.count;
    tris += g.index ? g.index.count / 3 : pos.count / 3;
    let nb = 0;
    for (let i = 0; i < pos.count * 3; i++) if (!Number.isFinite(pos.array[i])) nb++;
    bad += nb;
    if (o.material === v.paintMat && (!bodyMesh || pos.count > bodyMesh.geometry.attributes.position.count)) bodyMesh = o;
  });
  if (bodyMesh) {
    const pos = bodyMesh.geometry.attributes.position;
    bodyV = pos.count; bodyTri = bodyMesh.geometry.index ? bodyMesh.geometry.index.count / 3 : pos.count / 3;
    let sil = 0, belt = 0, zmin = 1e9, zmax = -1e9;
    for (let i = 0; i < pos.count; i++) {
      const x = Math.abs(pos.getX(i)), y = pos.getY(i), z = pos.getZ(i);
      zmin = Math.min(zmin, z); zmax = Math.max(zmax, z);
    }
    bodyLen = zmax - zmin;
    for (let i = 0; i < pos.count; i++) {
      const x = Math.abs(pos.getX(i)), y = pos.getY(i), z = pos.getZ(i);
      if (Math.abs(z) < 0.25 * bodyLen * 0.5) { if (y < 0.45) sil = Math.max(sil, x); if (y > 0.7 && y < 0.95) belt = Math.max(belt, x); }
    }
    bodyX0 = sil * 2; bodyX1 = belt * 2;
  }
  console.log(`${style.padEnd(9)} meshes=${String(tris | 0).padStart(5)}t body=${String(bodyTri | 0).padStart(4)}t/${String(bodyV).padStart(4)}v NaN=${bad} width sill=${bodyX0.toFixed(2)} belt=${bodyX1.toFixed(2)} specW=${sp.width.toFixed(2)} bodyLen=${bodyLen.toFixed(2)}`);
  v.dispose();
}
