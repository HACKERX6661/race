// Road surface pass for generated routes:
//  - darker, more contrasty asphalt (the old colour read as flat light grey in daylight)
//  - painted kerbs along both edges (checkered, biome-tinted)
//  - darker tyre-wear tracks in the driving lanes
//  - stronger bump on the asphalt grain
const fs = require('fs');
const p = 'src/world/genMap.js';
let s = fs.readFileSync(p, 'utf8');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };
const rep = (a, b, label) => { must(s.includes(a), label); s = s.replace(a, b); };

// kerb texture helper (inserted just before buildGeneratedMap)
rep(`export function buildGeneratedMap(scene, descOrId) {`,
`/** Two-tone kerb strip texture (one block per half tile) with a little grime so it is not flat vector art. */
function makeKerbTexture(colA, colB) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = colA; ctx.fillRect(0, 0, 32, 64);
  ctx.fillStyle = colB; ctx.fillRect(32, 0, 32, 64);
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.30)'); g.addColorStop(0.32, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.36)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(0, 0, 2, 64); ctx.fillRect(32, 0, 2, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export function buildGeneratedMap(scene, descOrId) {`, 'kerb helper');

rep(`  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt.map, roughnessMap: asphalt.roughnessMap, bumpMap: asphalt.bumpMap, bumpScale: 0.3,
    color: look.road, roughness: wet ? 0.5 : 0.88, metalness: 0.06, envMapIntensity: 0.75,
  });`,
`  // Darker, more contrasty asphalt: the authored tones were too pale in direct daylight and the road
  // read as a flat grey ribbon. Wet/night maps get an even deeper, glossier deck.
  const roadColor = new THREE.Color(look.road).multiplyScalar(wet ? 0.66 : 0.72);
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphalt.map, roughnessMap: asphalt.roughnessMap, bumpMap: asphalt.bumpMap, bumpScale: 0.55,
    color: roadColor, roughness: wet ? 0.46 : 0.84, metalness: 0.06, envMapIntensity: wet ? 1.0 : 0.85,
  });`, 'roadMat');

rep(`  const dashTex = K.makeDashLineTexture({ color: '#f2f2ea' });`,
`  // Tyre-wear tracks: two soft dark bands per driving lane where rubber has polished the surface
  const wearTex = K.makeSoftStripTexture({ rgb: '10,11,14', alpha: 0.5, sparkle: 0 });
  if (wearTex) {
    for (const laneC of [-HALF * 0.5, HALF * 0.5]) {
      for (const off of [-0.72, 0.72]) {
        const c0 = laneC + off;
        K.addRoadOverlay(root, samples, wearTex, {
          lateralMin: c0 - 0.34, lateralMax: c0 + 0.34, y: 0.092, crown: 0.07, uvV: Math.max(3, Math.round(length / 26)), closed: true,
          opacity: 0.5, roughness: 0.55, renderOrder: 1,
        });
      }
    }
  }
  // Painted kerbs on both edges: red/white on open roads, stone on town/canal streets, dark on Tokyo
  const kerbCols = biome.id === 'tokyo' ? ['#2a2f3c', '#3b4254']
    : (biome.id === 'canal' || biome.id === 'town') ? ['#c8503a', '#e9e4d8']
      : (biome.id === 'harbor' || biome.id === 'savanna' || biome.id === 'dunes') ? ['#4a4d55', '#d9d2c2']
        : ['#c43a2c', '#f2efe6'];
  const kerbTex = makeKerbTexture(kerbCols[0], kerbCols[1]);
  if (kerbTex) {
    const kerbRep = Math.max(8, Math.round(length / 3.4));
    for (const side of [-1, 1]) {
      K.addRoadOverlay(root, samples, kerbTex, {
        lateralMin: side * (HALF - 0.42), lateralMax: side * (HALF - 0.04), y: 0.1, crown: 0.07, uvV: kerbRep, closed: true,
        opacity: 0.96, roughness: 0.62, renderOrder: 2,
      });
    }
  }
  const dashTex = K.makeDashLineTexture({ color: '#f2f2ea' });`, 'overlays');

fs.writeFileSync(p, s);
console.log('genMap.js road patched');
