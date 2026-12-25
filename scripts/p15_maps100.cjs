// 100-route catalogue: every biome now ships 8 individually seeded, individually named routes
// (12 biomes × 8 = 96 generated + 5 handcrafted = 101 distinct routes).
// Also refreshes the picker copy and the p4 / p6 expectations.
const fs = require('fs');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };
function patch(file, pairs) {
  let s = fs.readFileSync(file, 'utf8');
  for (const [a, b, label] of pairs) {
    must(s.includes(a), `${file}: ${label}`);
    s = s.split(a).join(b);
  }
  fs.writeFileSync(file, s);
  console.log('patched', file);
}

// ---- mapCatalog.js ----
let mc = fs.readFileSync('src/world/mapCatalog.js', 'utf8');
const biomeStart = mc.indexOf('export const BIOMES = [');
const biomeEnd = mc.indexOf('export const BIOME_BY_ID');
must(biomeStart > 0 && biomeEnd > biomeStart, 'BIOMES anchors');
const biomeBlock = mc.slice(biomeStart, biomeEnd);
const countMatches = biomeBlock.match(/count: 1,/g) || [];
must(countMatches.length === 12, 'expected 12 "count: 1," in BIOMES, got ' + countMatches.length);
mc = mc.slice(0, biomeStart) + biomeBlock.replace(/count: 1,/g, 'count: 8,') + mc.slice(biomeEnd);
const oldHead = mc.slice(0, mc.indexOf('export const HANDCRAFTED_MAP_IDS'));
mc = mc.replace(oldHead, `// Map catalogue: the 5 handcrafted routes + 96 generated biome routes (12 biomes × 8 routes) = 101 routes.
// Pure data (no THREE / DOM) so storage, roster, shop and the Drive picker can import it anywhere.
// Every generated route has its own seeded star-shaped layout (never self-intersecting), name, weather,
// elevation profile, width, landmark, shortcut flag, sky palette and scenery biome — no two are the same.

`);
fs.writeFileSync('src/world/mapCatalog.js', mc);
console.log('mapCatalog.js: 12 biomes set to count 8');

// ---- mapPicker.js copy ----
patch('src/ui/mapPicker.js', [
  [
    "`${handcraftedCount} handcrafted routes + ${maps.length - handcraftedCount} dedicated biome routes (one per biome). Pick one to lock it in, or leave Random.`",
    "`${handcraftedCount} handcrafted routes + ${maps.length - handcraftedCount} generated biome routes (${Math.max(1, Math.round((maps.length - handcraftedCount) / Math.max(1, groups.length)))} per biome, every one its own loop). Pick one to lock it in, or leave Random.`",
    'all note',
  ],
  [
    "`One dedicated ${list[0] ? list[0].biomeLabel : ''} route — its own loop shape (shown above), landmark, terrain and weather pool.`",
    "`${list.length} ${list[0] ? list[0].biomeLabel : ''} routes — each with its own loop shape (shown above), name, landmark, scenery layout and weather pool.`",
    'biome note',
  ],
]);

// ---- p4_maps_test.mjs ----
patch('scripts/p4_maps_test.mjs', [
  [
    "ok('17 routes in catalogue: 5 handcrafted + 12 biome routes', MAP_CATALOG.length === 17 && HANDCRAFTED_MAPS.length === 5 && GENERATED_MAPS.length === 12, 'total=' + MAP_CATALOG.length);",
    "ok('101 routes in catalogue: 5 handcrafted + 96 generated biome routes', MAP_CATALOG.length === 101 && HANDCRAFTED_MAPS.length === 5 && GENERATED_MAPS.length === 96, 'total=' + MAP_CATALOG.length);",
    'p4 count',
  ],
  [
    "ok('one dedicated generated route per biome (no 9x duplicate spam)', GENERATED_MAPS.length === 12 && BIOMES.every((b) => GENERATED_MAPS.filter((m) => m.biome === b.id).length === 1), 'generated=' + GENERATED_MAPS.length);",
    "ok('8 generated routes per biome, each with its own name and seed', GENERATED_MAPS.length === 96 && BIOMES.every((b) => GENERATED_MAPS.filter((m) => m.biome === b.id).length === 8), 'generated=' + GENERATED_MAPS.length);",
    'p4 per-biome',
  ],
  [
    "ok('12 biomes, each with exactly 1 route', BIOMES.length === 12 && MAP_BIOME_GROUPS.length === 12 && MAP_BIOME_GROUPS.every((g) => g.count === 1));",
    "ok('12 biomes, each with exactly 8 routes', BIOMES.length === 12 && MAP_BIOME_GROUPS.length === 12 && MAP_BIOME_GROUPS.every((g) => g.count === 8));",
    'p4 groups',
  ],
  [
    "ok('sea biomes each build a water basin', seaCount === 4, 'sea maps=' + seaCount);",
    "ok('sea biomes each build a water basin', seaCount === 32, 'sea maps=' + seaCount);",
    'p4 sea',
  ],
  [
    "BIOMES.every((b) => biomeStats[b.id] && biomeStats[b.id].n === 1 && biomeStats[b.id].lm === 1 &&",
    "BIOMES.every((b) => biomeStats[b.id] && biomeStats[b.id].n === 8 && biomeStats[b.id].lm === 8 &&",
    'p4 biomeStats',
  ],
  [
    "ok('savanna + dunes maps declare strong dust plumes and a sand dust palette', dry.length === 2 &&",
    "ok('savanna + dunes maps declare strong dust plumes and a sand dust palette', dry.length === 16 &&",
    'p4 dry',
  ],
  ["shortcuts ${s.shortcuts}/9 lengths", "shortcuts ${s.shortcuts}/8 lengths", 'p4 log'],
]);

// ---- p6_feature_test.mjs ----
patch('scripts/p6_feature_test.mjs', [
  [
    "const { MAP_CATALOG, routePreview } = await import('../src/world/mapCatalog.js');",
    "const { MAP_CATALOG, GENERATED_MAPS, routePreview } = await import('../src/world/mapCatalog.js');",
    'p6 import',
  ],
  [
    "const groups = [...new Set(pickerMaps.filter((m) => !m.handcrafted).map((m) => m.biome))].map((id) => ({ id, label: id, count: 1 }));",
    "const groups = [...new Set(pickerMaps.filter((m) => !m.handcrafted).map((m) => m.biome))].map((id) => ({ id, label: id, count: pickerMaps.filter((m) => !m.handcrafted && m.biome === id).length }));",
    'p6 groups',
  ],
  [
    "ok('picker renders Random card + all 17 routes', !!randomCard() && doc.querySelectorAll('.map-route-card').length === 17, 'cards=' + doc.querySelectorAll('.map-route-card').length);",
    "ok('picker renders Random card + all 101 routes', !!randomCard() && doc.querySelectorAll('.map-route-card').length === MAP_CATALOG.length && MAP_CATALOG.length === 101, 'cards=' + doc.querySelectorAll('.map-route-card').length);",
    'p6 cards',
  ],
  [
    "ok('every generated route card draws a real route-shape preview SVG', svgs.length === 12 + (SAVANNA_CONTROL_POINTS ? 1 : 0), 'svgs=' + svgs.length);",
    "ok('every generated route card draws a real route-shape preview SVG', svgs.length === GENERATED_MAPS.length + (SAVANNA_CONTROL_POINTS ? 1 : 0), 'svgs=' + svgs.length);",
    'p6 svgs',
  ],
  [
    "!/Nine seeded/.test(grid.textContent) && /17 of 17 routes/.test(doc.getElementById('map-picker-count').textContent)",
    "!/Nine seeded/.test(grid.textContent) && doc.getElementById('map-picker-count').textContent === `${MAP_CATALOG.length} of ${MAP_CATALOG.length} routes`",
    'p6 count copy',
  ],
  [
    "ok('biome chips count 17 total, 5 handcrafted, 1 per biome', chipTxt('all') === 'Allroutes17' && chipTxt('handcrafted') === 'Handcrafted5' && chipTxt('savanna') === 'savanna1' && chipTxt('tokyo') === 'tokyo1',",
    "ok('biome chips count 101 total, 5 handcrafted, 8 per biome', chipTxt('all') === 'Allroutes101' && chipTxt('handcrafted') === 'Handcrafted5' && chipTxt('savanna') === 'savanna8' && chipTxt('tokyo') === 'tokyo8',",
    'p6 chips',
  ],
]);
