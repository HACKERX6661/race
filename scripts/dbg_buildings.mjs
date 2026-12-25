// Diagnostic: build the urban generated maps headlessly and report the instanced building parts.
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
const THREE = await import('three');
const { buildGeneratedMap } = await import('../src/world/genMap.js');
for (const id of ['canal-1', 'town-1', 'tokyo-1', 'harbor-1']) {
  const scene = new THREE.Scene();
  const t = Date.now();
  const map = buildGeneratedMap(scene, id);
  const parts = [];
  let nan = 0;
  scene.traverse((o) => {
    if (o.isInstancedMesh && /(buildings|roofs|windows|trim|doors)$/.test(o.name)) {
      const m = new THREE.Matrix4();
      let bad = 0, ymin = Infinity, ymax = -Infinity;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        const e = m.elements;
        if (e.some((v) => !Number.isFinite(v))) bad++;
        ymin = Math.min(ymin, e[13]); ymax = Math.max(ymax, e[13]);
      }
      nan += bad;
      parts.push(`${o.name.replace(id + '-', '')}=${o.count}${bad ? ' BAD=' + bad : ''} y[${ymin.toFixed(1)}..${ymax.toFixed(1)}]`);
    }
  });
  console.log(`${id}: ${Date.now() - t}ms buildings=${map.stats.buildings} | ${parts.join(' | ')} | NaN=${nan}`);
  map.dispose();
}
