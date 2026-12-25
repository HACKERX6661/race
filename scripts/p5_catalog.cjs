// Patch catalog.js: MAPS / MAP_IDS come from the generated map catalogue (5 handcrafted + 108 biome routes).
const fs = require('fs');
const p = 'src/core/catalog.js';
let s = fs.readFileSync(p, 'utf8');
if (!s.includes("from '../world/mapCatalog.js'")) {
  s = "import { MAP_CATALOG, HANDCRAFTED_MAPS } from '../world/mapCatalog.js';\n" + s;
}
const a = s.indexOf('export const MAPS = [');
const bMark = 'export const MAP_IDS = MAPS.map((m) => m.id);';
const b = s.indexOf(bMark);
if (a < 0 || b < 0) { console.log('MISS anchors', a, b); process.exit(1); }
const replacement = `// 5 handcrafted routes + 108 generated biome routes (see src/world/mapCatalog.js + genMap.js).
// MAPS keeps the compact picker fields (id, name, badge, visual, desc, tags, tag) and adds
// biome / biomeLabel / isNight / handcrafted so the Drive picker can group and filter them.
export const MAPS = MAP_CATALOG.map((m) => ({
  id: m.id,
  name: m.name,
  badge: m.badge,
  visual: m.visual,
  desc: m.desc,
  tags: m.tags,
  tag: m.tag,
  biome: m.biome,
  biomeLabel: m.biomeLabel,
  isNight: !!m.isNight,
  handcrafted: !!m.handcrafted,
}));
export const HANDCRAFTED_MAP_COUNT = HANDCRAFTED_MAPS.length;

${bMark}`;
s = s.slice(0, a) + replacement + s.slice(b + bMark.length);
fs.writeFileSync(p, s);
console.log('catalog patched; MAPS block chars', replacement.length);
