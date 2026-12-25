// One-off patch: trim generated routes to ONE distinctive route per biome (12 + 5 handcrafted = 17),
// golden-hour savanna/dunes weather, and real route-shape preview points on every generated route.
const fs = require('fs');
const read = (p) => fs.readFileSync(p, 'utf8');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };

// ---------------- mapCatalog.js ----------------
let s = read('src/world/mapCatalog.js');

// 1) one route per biome
const beforeCount = (s.match(/envIntensity: [0-9.]+, count: 9/g) || []).length;
must(beforeCount === 12, '12 biome counts, got ' + beforeCount);
s = s.replace(/(envIntensity: [0-9.]+, )count: 9/g, '$1count: 1');

// 2) golden-hour dusty skies for savanna + desert
const oldSav = `  savannaDay: {
    stops: [[0, '#1d4fb8'], [0.24, '#3c7fd8'], [0.42, '#77b2e8'], [0.5, '#a7d2f0'], [0.54, '#d9e9f2'], [0.57, '#8ba36a'], [1, '#4f6339']],
    sun: { x: 0.68, y: 0.2, r: 320, core: 'rgba(255,252,236,1)', mid: 'rgba(255,238,190,0.6)' },
    clouds: { count: 22, seed: 101, yMin: 0.06, yMax: 0.3, alpha: 0.42, tint: '246,248,250', shade: '156,178,200', scale: 0.8 },
    haze: { y: 0.44, height: 0.1, rgb: '186,214,238', alpha: 0.34 },
  },`;
const newSav = `  savannaDay: {
    // Golden-hour savanna: deep warm blue up high melting into a dust-orange horizon band
    stops: [[0, '#2b4f8f'], [0.2, '#5b7fae'], [0.36, '#a5a189'], [0.47, '#dfbf86'], [0.53, '#f3cd8c'], [0.58, '#d9a35e'], [0.64, '#b9854a'], [1, '#7e5a30']],
    sun: { x: 0.68, y: 0.3, r: 340, core: 'rgba(255,238,196,1)', mid: 'rgba(255,186,104,0.68)' },
    clouds: { count: 18, seed: 101, yMin: 0.08, yMax: 0.32, alpha: 0.38, tint: '255,226,186', shade: '168,132,100', scale: 0.85 },
    haze: { y: 0.5, height: 0.16, rgb: '236,190,126', alpha: 0.52 },
  },`;
must(s.includes(oldSav), 'savanna sky');
s = s.replace(oldSav, newSav);

const oldDun = `  desertDust: {
    stops: [[0, '#6d7f9c'], [0.25, '#9aa7b6'], [0.42, '#c9b48f'], [0.5, '#e2c79a'], [0.54, '#d6b482'], [0.58, '#b98f5e'], [1, '#8a6338']],
    sun: { x: 0.6, y: 0.24, r: 300, core: 'rgba(255,244,214,1)', mid: 'rgba(255,214,150,0.55)' },
    clouds: { count: 12, seed: 211, yMin: 0.08, yMax: 0.32, alpha: 0.24, tint: '236,214,180', shade: '176,150,120', scale: 1.0 },
    haze: { y: 0.44, height: 0.12, rgb: '226,198,160', alpha: 0.5 },
  },`;
const newDun = `  desertDust: {
    // Red-erg dust storm: amber-grey sky, low blown sun, heavy orange haze
    stops: [[0, '#5c6076'], [0.22, '#98856f'], [0.38, '#cfa06c'], [0.47, '#e8b274'], [0.53, '#f0bc78'], [0.58, '#cf8f52'], [0.64, '#a86a3c'], [1, '#7a4c2a']],
    sun: { x: 0.58, y: 0.3, r: 320, core: 'rgba(255,232,186,1)', mid: 'rgba(255,170,92,0.62)' },
    clouds: { count: 10, seed: 211, yMin: 0.1, yMax: 0.34, alpha: 0.26, tint: '240,206,166', shade: '170,132,100', scale: 1.05 },
    haze: { y: 0.5, height: 0.18, rgb: '236,176,110', alpha: 0.58 },
  },`;
must(s.includes(oldDun), 'dunes sky');
s = s.replace(oldDun, newDun);

// 3) biome fog/hemi/sun tuning
const oldSavB = `fog: ['#b9cfe0', 240, 1250], hemi: [0xd6e6ff, 0x7a6a44, 0.9], sun: [0xfff0d0, 3.3, 52, 92, 44],`;
const newSavB = `fog: ['#e2bd84', 140, 900], hemi: [0xffe0b0, 0x8f6236, 0.98], sun: [0xffd49a, 3.6, 58, 74, 30],`;
must(s.includes(oldSavB), 'savanna biome light');
s = s.replace(oldSavB, newSavB);
const oldDunB = `fog: ['#dcc296', 190, 1050], hemi: [0xf2e4cc, 0x9a7a52, 0.86], sun: [0xffe8c0, 3.2, 60, 86, 30],`;
const newDunB = `fog: ['#d99a5e', 120, 820], hemi: [0xffd9a8, 0x9a5c32, 0.94], sun: [0xffc888, 3.5, 62, 66, 26],`;
must(s.includes(oldDunB), 'dunes biome light');
s = s.replace(oldDunB, newDunB);

// blurbs / feature copy for the dry savanna + dunes
must(s.includes("tagline: 'Sun-baked highland sweepers through acacia grass and termite mounds'"), 'savanna tagline');
s = s.replace("tagline: 'Sun-baked highland sweepers through acacia grass and termite mounds'", "tagline: 'Golden-hour sweepers across dry sand, flat-topped acacias and baobabs'");
must(s.includes("blurb: 'Open savanna grassland with wide sweeping bends, scattered acacias and warm light.'"), 'savanna blurb');
s = s.replace("blurb: 'Open savanna grassland with wide sweeping bends, scattered acacias and warm light.'", "blurb: 'Dry golden savanna: pale sand and red earth, sparse acacias and baobabs, dust hanging in the low sun.'");
must(s.includes("tagline: 'Sand-blown dune sea with long crests, cacti and drifting dust'"), 'dunes tagline');
s = s.replace("tagline: 'Sand-blown dune sea with long crests, cacti and drifting dust'", "tagline: 'Red-erg dune sea under a dust storm: long crests, cacti and dry scrub'");
must(s.includes("blurb: 'Rolling erg dunes with fast crests, sparse cacti and hot haze on the horizon.'"), 'dunes blurb');
s = s.replace("blurb: 'Rolling erg dunes with fast crests, sparse cacti and hot haze on the horizon.'", "blurb: 'Red-orange dunes with fast crests, sparse cacti and thick orange dust haze on the horizon.'");
must(s.includes("savanna: 'Acacia trees and tall grass line the run-offs'"), 'savanna feature');
s = s.replace("savanna: 'Acacia trees and tall grass line the run-offs'", "savanna: 'Sparse acacias and baobabs dot dry golden sand beyond the shoulders'");
must(s.includes("dunes: 'Sand drifts across the shoulders between tall cacti'"), 'dunes feature');
s = s.replace("dunes: 'Sand drifts across the shoulders between tall cacti'", "dunes: 'Red dune crests roll past cacti and wind-bent scrub'");

// 4) layout variety uses the biome's position in the list (so the single route per biome isn't always lobe pattern 0)
must(s.includes('const layout = makeLayout(biome, i, seed);'), 'makeLayout call');
s = s.replace('const layout = makeLayout(biome, i, seed);', 'const bi = BIOMES.indexOf(biome);\n      const layout = makeLayout(biome, bi, seed);');

// 5) normalized route-shape preview + carry it on the descriptor
const anchor = 'function buildGenerated() {';
must(s.includes(anchor), 'buildGenerated anchor');
s = s.replace(anchor, `/** Normalise a closed route polyline into a 0..100 box (SVG viewBox) for picker previews. */
export function routePreview(points) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, , z] of points) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const span = Math.max(maxX - minX, maxZ - minZ) || 1;
  const ox = (100 - (maxX - minX) / span * 100) / 2;
  const oz = (100 - (maxZ - minZ) / span * 100) / 2;
  return points.map(([x, , z]) => [
    Math.round((ox + (x - minX) / span * 100) * 10) / 10,
    Math.round((oz + (z - minZ) / span * 100) * 10) / 10,
  ]);
}

${anchor}`);
must(s.includes('        landmark, shortcut,\n'), 'descriptor anchor');
s = s.replace('        landmark, shortcut,\n', '        landmark, shortcut,\n        preview: routePreview(layout.points), closed: true,\n');

fs.writeFileSync('src/world/mapCatalog.js', s);
console.log('mapCatalog.js patched');

// ---------------- catalog.js ----------------
let c = read('src/core/catalog.js');
must(c.includes("  handcrafted: !!m.handcrafted,\n}));"), 'catalog MAPS block');
c = c.replace("  handcrafted: !!m.handcrafted,\n}));", "  handcrafted: !!m.handcrafted,\n  preview: m.preview || null,\n  estLen: m.estLen || null,\n  landmark: m.landmark || null,\n}));");
c = c.replace('// 5 handcrafted routes + 108 generated biome routes (see src/world/mapCatalog.js + genMap.js).', '// 5 handcrafted routes + 12 generated biome routes, one per biome (see src/world/mapCatalog.js + genMap.js).');
fs.writeFileSync('src/core/catalog.js', c);
console.log('catalog.js patched');
