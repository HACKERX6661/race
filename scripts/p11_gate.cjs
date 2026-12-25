// Update the Pass 4 harness for the 17-route library (5 handcrafted + 12 biome routes) and add
// checks for real route previews + savanna/dunes dust contract.
const fs = require('fs');
const p = 'scripts/p4_maps_test.mjs';
let s = fs.readFileSync(p, 'utf8');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };
const rep = (a, b, label) => { must(s.includes(a), label); s = s.replace(a, b); };

rep(`ok('100+ maps in catalogue', MAP_CATALOG.length >= 100, 'total=' + MAP_CATALOG.length);`,
  `ok('17 routes in catalogue: 5 handcrafted + 12 biome routes', MAP_CATALOG.length === 17 && HANDCRAFTED_MAPS.length === 5 && GENERATED_MAPS.length === 12, 'total=' + MAP_CATALOG.length);`, 'catalog count');
rep(`ok('generated routes >= 100', GENERATED_MAPS.length >= 100, 'generated=' + GENERATED_MAPS.length);`,
  `ok('one dedicated generated route per biome (no 9x duplicate spam)', GENERATED_MAPS.length === 12 && BIOMES.every((b) => GENERATED_MAPS.filter((m) => m.biome === b.id).length === 1), 'generated=' + GENERATED_MAPS.length);`, 'generated count');
rep(`ok('12 biomes, each with 9 routes', BIOMES.length === 12 && MAP_BIOME_GROUPS.length === 12 && MAP_BIOME_GROUPS.every((g) => g.count === 9));`,
  `ok('12 biomes, each with exactly 1 route', BIOMES.length === 12 && MAP_BIOME_GROUPS.length === 12 && MAP_BIOME_GROUPS.every((g) => g.count === 1));`, 'biome counts');
rep(`ok('every picker card has the fields the UI needs', catalog.MAPS.every((m) => m.id && m.name && m.badge && m.visual && m.desc && m.tag && Array.isArray(m.tags) && m.tags.length && m.biome && m.biomeLabel));`,
  `ok('every picker card has the fields the UI needs', catalog.MAPS.every((m) => m.id && m.name && m.badge && m.visual && m.desc && m.tag && Array.isArray(m.tags) && m.tags.length && m.biome && m.biomeLabel));
ok('every generated route carries a real normalised route-shape preview', GENERATED_MAPS.every((m) => Array.isArray(m.preview) && m.preview.length === m.curve.length && m.preview.every(([x, y]) => x >= -0.01 && x <= 100.01 && y >= -0.01 && y <= 100.01)));
ok('previews differ per biome (no two identical route thumbnails)', new Set(GENERATED_MAPS.map((m) => JSON.stringify(m.preview))).size === GENERATED_MAPS.length);
ok('catalog.MAPS exposes preview for every generated route', catalog.MAPS.filter((m) => !m.handcrafted).every((m) => Array.isArray(m.preview) && m.preview.length >= 13));
ok('savanna + dunes catalog entries declare dry-savanna copy (sand/acacia/baobab, no forest)', (() => {
  const sv = getMapDesc('savanna-1'), du = getMapDesc('dunes-1');
  return /acacia/i.test(sv.desc) && /baobab/i.test(sv.desc) && /dune/i.test(du.desc);
})());`, 'preview checks');
rep(`ok('every biome builds all 9 routes with scenery and exactly one landmark', BIOMES.every((b) => biomeStats[b.id] && biomeStats[b.id].n === 9 && biomeStats[b.id].lm === 9 && biomeStats[b.id].trees > 60`,
  `ok('every biome builds its route with scenery and exactly one landmark', BIOMES.every((b) => biomeStats[b.id] && biomeStats[b.id].n === 1 && biomeStats[b.id].lm === 1 && biomeStats[b.id].trees > 20`, 'biome build');
rep(`ok('sea biomes each build a water basin', seaCount === 4 * 9, 'sea maps=' + seaCount);`,
  `ok('sea biomes each build a water basin', seaCount === 4, 'sea maps=' + seaCount);`, 'sea count');

// contract checks collected during the build loop
rep(`  if (map.shortcuts.length) shortcutCount++;`,
  `  if (map.shortcuts.length) shortcutCount++;
  if (desc.biome === 'savanna' || desc.biome === 'dunes') {
    dry.push({ id: desc.id, dustiness: map.dustiness, dust: map.dust, trees: map.stats.trees, rocks: map.stats.rocks });
  }`, 'collect dry');
rep(`let sceneLeaks = 0;`, `let sceneLeaks = 0;
const dry = [];`, 'dry array');
rep(`ok('dispose() leaves no scene objects behind', sceneLeaks === 0, 'leaks=' + sceneLeaks);`,
  `ok('savanna + dunes maps declare strong dust plumes and a sand dust palette', dry.length === 2 && dry.every((d) => d.dustiness >= 1.7 && Array.isArray(d.dust) && d.dust.length === 2), JSON.stringify(dry));
ok('savanna + dunes are sparse (no dense forest cover)', dry.every((d) => d.trees > 0 && d.trees < 900), dry.map((d) => d.id + ':' + d.trees + 'trees').join(' '));
ok('dispose() leaves no scene objects behind', sceneLeaks === 0, 'leaks=' + sceneLeaks);`, 'dry checks');

fs.writeFileSync(p, s);
console.log('p4 test updated');
