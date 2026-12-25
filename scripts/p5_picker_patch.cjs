// Patch main.js: use the DOM-only route picker module (src/ui/mapPicker.js) for the 113-route library.
const fs = require('fs');
const p = 'src/main.js';
let s = fs.readFileSync(p, 'utf8');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };

// 1) import
if (!s.includes("from './ui/mapPicker.js'")) {
  const anchor = "import { initPanels } from './ui/panels.js';";
  must(s.includes(anchor), 'panels import');
  s = s.replace(anchor, anchor + "\nimport { createMapPicker } from './ui/mapPicker.js';");
}

// 2) replace the inline picker block with the module wiring
const a = s.indexOf('// ---- Drive route library: 5 handcrafted routes');
const b = s.indexOf('function selectMap(mapId) {');
must(a > 0 && b > a, 'picker block anchors ' + a + ' ' + b);
const block = `// ---- Drive route library: 5 handcrafted routes + 108 generated routes across 12 biomes ----
// The picker (src/ui/mapPicker.js) owns the Random card, the biome filter chips and the compact
// scrollable grid; the header label always shows the active selection, even behind another filter.
const mapPicker = createMapPicker({
  grid: $('map-select-grid'),
  maps: MAPS,
  groups: MAP_BIOME_GROUPS,
  esc: escapeHtml,
  getManual: () => storage.manualMap(),
  onSelect: (id) => selectMap(id),
});

function renderMapCards() {
  mapPicker.build();
}

`;
s = s.slice(0, a) + block + s.slice(b);

// 3) renderMenuView: highlight + label now come from the picker
const old1 = `  const manual = storage.manualMap();
  const current = manual || 'random';
  const active = manual ? (MAPS.find((m) => m.id === manual) || MAPS[0]) : null;
  setText($('hero-map-tag'), active ? active.tag : 'RANDOM ROUTE · MAP + WEATHER ROLLED EVERY RACE');
  const rndEl = $('map-card-random');
  if (rndEl) rndEl.classList.toggle('active', current === 'random');
  // Header label always reflects the selection; rendered route cards are just re-highlighted
  // (no re-render, so the grid keeps its scroll position and the active route can sit behind any filter).
  setText($('map-picker-current'), active ? active.name : 'Random route');
  const routeGrid = $('map-route-grid');
  if (routeGrid) {
    for (const el of routeGrid.querySelectorAll('.map-route-card')) {
      el.classList.toggle('active', el.dataset.map === current);
    }
  }
`;
must(s.includes(old1), 'renderMenuView highlight block');
s = s.replace(old1, `  const active = mapPicker.refresh();
  setText($('hero-map-tag'), active ? active.tag : 'RANDOM ROUTE · MAP + WEATHER ROLLED EVERY RACE');
`);

// 4) drop the old delegated click handler in bindMenu (the picker module handles chips + cards)
const c = s.indexOf('  // Route cards (rendered from MAPS): one delegated listener on the grid');
const d = s.indexOf('function bindGarage() {');
must(c > 0 && d > c, 'bindMenu handler anchors ' + c + ' ' + d);
const between = s.slice(c, d);
must(between.includes("mapGrid.addEventListener('click'"), 'old handler text');
must(between.trim().endsWith('}'), 'bindMenu closing brace check: ' + JSON.stringify(between.slice(-40)));
// keep the closing brace of bindMenu (everything from the last "}\n" before bindGarage)
const lastBrace = between.lastIndexOf('}');
s = s.slice(0, c) + '  // Route cards / biome chips: one delegated listener lives inside the picker module.\n' + between.slice(lastBrace) + s.slice(d);

fs.writeFileSync(p, s);
console.log('main.js patched');
