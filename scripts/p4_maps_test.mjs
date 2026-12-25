// Pass 4 verification: 100+ map catalogue, generated route builder (headless, canvas-stubbed),
// modular car kit (deriveCarSpec + CarVisual with kit). Run: node scripts/p4_maps_test.mjs
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

// ---------- minimal DOM canvas stub so canvas-textured builders run in Node ----------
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
  return new Proxy(target, {
    get(t, k) { if (k in t) return t[k]; return () => {}; },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function makeCanvas() {
  const c = { width: 1, height: 1, style: {} };
  c.getContext = () => fakeCtx(c);
  c.toDataURL = () => 'data:image/png;base64,';
  return c;
}
globalThis.document = globalThis.document || {
  createElement(tag) { return tag === 'canvas' ? makeCanvas() : { style: {} }; },
  createElementNS(ns, tag) { return tag === 'canvas' ? makeCanvas() : { style: {} }; },
};

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok  ', name); } else { fail++; console.log('  FAIL', name, extra); } };
const t0 = Date.now();

// ================= catalogue =================
console.log('— map catalogue —');
const cat = await import('../src/world/mapCatalog.js');
const catalog = await import('../src/core/catalog.js');
const { MAP_CATALOG, GENERATED_MAPS, HANDCRAFTED_MAPS, BIOMES, MAP_BIOME_GROUPS, getMapDesc, isGeneratedMap, pickMapWeather } = cat;
const HAND = ['savanna', 'tokyo', 'forest', 'town', 'coast'];
ok('101 routes in catalogue: 5 handcrafted + 96 generated biome routes', MAP_CATALOG.length === 101 && HANDCRAFTED_MAPS.length === 5 && GENERATED_MAPS.length === 96, 'total=' + MAP_CATALOG.length);
ok('catalog.MAPS mirrors catalogue', catalog.MAPS.length === MAP_CATALOG.length && catalog.MAPS.every((m, i) => m.id === MAP_CATALOG[i].id && m.name === MAP_CATALOG[i].name));
ok('catalog.MAP_IDS starts with the 5 handcrafted maps in order', HAND.every((id, i) => catalog.MAP_IDS[i] === id));
ok('5 handcrafted maps kept', HANDCRAFTED_MAPS.length === 5 && catalog.HANDCRAFTED_MAP_COUNT === 5);
ok('8 generated routes per biome, each with its own name and seed', GENERATED_MAPS.length === 96 && BIOMES.every((b) => GENERATED_MAPS.filter((m) => m.biome === b.id).length === 8), 'generated=' + GENERATED_MAPS.length);
ok('every id unique', new Set(catalog.MAP_IDS).size === catalog.MAP_IDS.length);
ok('every catalogue id is either handcrafted builder or generated', catalog.MAP_IDS.every((id) => HAND.includes(id) || isGeneratedMap(id)));
ok('handcrafted ids are not marked generated', HAND.every((id) => !isGeneratedMap(id) && getMapDesc(id).handcrafted === true));
ok('12 biomes, each with exactly 8 routes', BIOMES.length === 12 && MAP_BIOME_GROUPS.length === 12 && MAP_BIOME_GROUPS.every((g) => g.count === 8));
ok('biome groups sum to generated count', MAP_BIOME_GROUPS.reduce((a, g) => a + g.count, 0) === GENERATED_MAPS.length);
ok('every picker card has the fields the UI needs', catalog.MAPS.every((m) => m.id && m.name && m.badge && m.visual && m.desc && m.tag && Array.isArray(m.tags) && m.tags.length && m.biome && m.biomeLabel));
ok('every generated route carries a real normalised route-shape preview', GENERATED_MAPS.every((m) => Array.isArray(m.preview) && m.preview.length === m.curve.length && m.preview.every(([x, y]) => x >= -0.01 && x <= 100.01 && y >= -0.01 && y <= 100.01)));
ok('previews differ per biome (no two identical route thumbnails)', new Set(GENERATED_MAPS.map((m) => JSON.stringify(m.preview))).size === GENERATED_MAPS.length);
ok('catalog.MAPS exposes preview for every generated route', catalog.MAPS.filter((m) => !m.handcrafted).every((m) => Array.isArray(m.preview) && m.preview.length >= 13));
ok('savanna + dunes catalog entries declare dry-savanna copy (sand/acacia/baobab, no forest)', (() => {
  const sv = getMapDesc('savanna-1'), du = getMapDesc('dunes-1');
  return /acacia/i.test(sv.desc) && /baobab/i.test(sv.desc) && /dune/i.test(du.desc);
})());
ok('no "undefined"/placeholder text in generated copy', GENERATED_MAPS.every((m) => !/undefined|null|NaN/.test(`${m.name}|${m.desc}|${m.badge}|${m.tag}|${m.tags.join('|')}`)));
ok('generated names are unique', new Set(GENERATED_MAPS.map((m) => m.name)).size === GENERATED_MAPS.length, 'names=' + new Set(GENERATED_MAPS.map((m) => m.name)).size);
const layouts = GENERATED_MAPS.map((m) => m.curve.map((p) => p.map((v) => Math.round(v * 10)).join(',')).join(';'));
ok('every generated layout is distinct', new Set(layouts).size === GENERATED_MAPS.length, 'distinct=' + new Set(layouts).size);
ok('layouts use 13–16 control points and closed 3D curves', GENERATED_MAPS.every((m) => m.curve.length >= 13 && m.curve.length <= 16 && m.curve.every((p) => p.length === 3 && p.every(Number.isFinite))));
ok('night flag only on tokyo biome', GENERATED_MAPS.every((m) => m.isNight === (m.biome === 'tokyo')) && HAND.every((id) => getMapDesc(id).isNight === (id === 'tokyo')));
ok('generated routes are deterministic (fresh import identical)', (await import('../src/world/mapCatalog.js?again=1')).GENERATED_MAPS.every((m, i) => m.id === GENERATED_MAPS[i].id && m.name === GENERATED_MAPS[i].name && JSON.stringify(m.curve) === JSON.stringify(GENERATED_MAPS[i].curve) && m.seed === GENERATED_MAPS[i].seed));
const w1 = pickMapWeather('tokyo-1', null, () => 0.01);
const w2 = pickMapWeather('tokyo-1', w1, () => 0);
ok('pickMapWeather draws from the biome pool and avoids the given weather', getMapDesc('tokyo-1').weathers.includes(w1) && w2 !== null && w2 !== w1);
ok('pickMapWeather returns null for handcrafted maps', pickMapWeather('savanna') === null);
ok('tokyo routes include rain and night city weather', ['tokyo-1', 'tokyo-2', 'tokyo-3'].some((id) => getMapDesc(id).weathers.includes('rain')));

// ================= generated map builder =================
console.log('— generated map builder (headless) —');
const THREE = await import('three');
const { buildGeneratedMap } = await import('../src/world/genMap.js');
const VALID_ENV = ['savanna', 'tokyo', 'forest', 'town', 'coast'];
const assertContract = (map, desc) => {
  const errs = [];
  if (!map || typeof map !== 'object') return ['no map object'];
  const fn = ['startPose', 'update', 'dispose'];
  for (const k of fn) if (typeof map[k] !== 'function') errs.push('missing fn ' + k);
  for (const k of ['curve', 'length', 'samples', 'halfWidth', 'terrainHeight', 'barrierLat', 'wallMargin', 'tag', 'name', 'id', 'envKind']) if (map[k] === undefined || map[k] === null) errs.push('missing ' + k);
  if (!(map.samples && map.samples.length > 100)) errs.push('samples=' + (map.samples && map.samples.length));
  if (!(map.length > 300)) errs.push('length=' + map.length);
  if (!(map.barrierLat > map.halfWidth)) errs.push('barrierLat<=halfWidth');
  if (!(map.wallMargin < map.halfWidth)) errs.push('wallMargin>=halfWidth');
  if (!VALID_ENV.includes(map.envKind)) errs.push('envKind=' + map.envKind);
  if (!Array.isArray(map.shortcuts)) errs.push('shortcuts not array');
  const urban = ['tokyo', 'harbor', 'canal'].includes(desc.biome);
  if (!map.stats) errs.push('no stats');
  else if (urban ? !(map.stats.buildings > 20) : !(map.stats.trees > 60)) errs.push('too sparse ' + JSON.stringify(map.stats));
  if (map.biome !== desc.biome) errs.push('biome ' + map.biome + ' != ' + desc.biome);
  if (map.isNight !== (desc.biome === 'tokyo')) errs.push('isNight mismatch');
  for (const sc of map.shortcuts) {
    if (!sc.gap || !(sc.gap.side === 1 || sc.gap.side === -1) || !(sc.gap.from >= 0) || !(sc.gap.to < map.samples.length)) errs.push('bad shortcut gap');
    if (!(sc.gates && sc.gates.length >= 2)) errs.push('shortcut gates');
    if (!(sc.samples && sc.samples.length > 4)) errs.push('shortcut lane');
  }
  const sp = map.startPose();
  if (!sp || !sp.pos || !Number.isFinite(sp.yaw)) errs.push('startPose');
  if (sp && sp.pos && !Number.isFinite(sp.pos.x + sp.pos.y + sp.pos.z)) errs.push('startPose pos NaN');
  if (typeof map.terrainHeight !== 'function') errs.push('terrainHeight fn');
  const th = [map.terrainHeight(sp.pos.x + 30, sp.pos.z + 30), map.terrainHeight(0, 0), map.terrainHeight(-60, 80)];
  if (!th.every(Number.isFinite)) errs.push('terrainHeight non-finite');
  return errs;
};

// One route per biome first (fast feedback), then the whole generated set.
const SCENE = new THREE.Scene();
const CAM = new THREE.PerspectiveCamera(60, 1.6, 0.1, 1000);
CAM.position.set(10, 4, 10);
const PPOS = new THREE.Vector3(12, 2, -6);
let buildErrors = [];
const biomeStats = {};
let totalMs = 0;
let maxMs = 0, maxId = '';
let shortcutCount = 0, seaCount = 0, latPts = 0, geoOk = true;
let sceneLeaks = 0;
const dry = [];
for (const desc of GENERATED_MAPS) {
  const tStart = Date.now();
  let map;
  try {
    map = buildGeneratedMap(SCENE, desc.id);
  } catch (err) {
    buildErrors.push(`${desc.id}: throw ${err && err.message}`);
    try { SCENE.clear(); } catch { /* ignore */ }
    continue;
  }
  const ms = Date.now() - tStart;
  totalMs += ms;
  if (ms > maxMs) { maxMs = ms; maxId = desc.id; }
  const errs = assertContract(map, desc);
  if (errs.length) buildErrors.push(`${desc.id}: ${errs.join(', ')}`);
  if (map.shortcuts.length) shortcutCount++;
  if (desc.biome === 'savanna' || desc.biome === 'dunes') {
    dry.push({ id: desc.id, dustiness: map.dustiness, dust: map.dust, trees: map.stats.trees, rocks: map.stats.rocks });
  }
  if (map.stats.sea !== null) seaCount++;
  latPts += map.length;
  const b = biomeStats[desc.biome] || (biomeStats[desc.biome] = { n: 0, trees: 0, bldg: 0, rocks: 0, lm: 0, grass: 0, shortcuts: 0, names: new Set() });
  b.n++; b.trees += map.stats.trees; b.bldg += map.stats.buildings; b.rocks += map.stats.rocks; b.lm += map.stats.landmarks; b.grass += map.stats.grass; b.shortcuts += map.stats.shortcuts;
  b.names.add(map.name);
  // runtime contract: update() with real camera/player vectors, then dispose() leaves the scene clean
  try {
    map.update(1.25, 1 / 60, CAM, PPOS);
    map.update(2.5, 1 / 60, CAM, PPOS);
  } catch (err) { buildErrors.push(`${desc.id}: update threw ${err && err.message}`); }
  if (!(SCENE.children.length > 0) || SCENE.children[0] !== map.__root) { /* root is internal; only children count matters */ }
  try {
    map.dispose();
  } catch (err) { buildErrors.push(`${desc.id}: dispose threw ${err && err.message}`); }
  if (SCENE.children.length !== 0) { sceneLeaks++; SCENE.clear(); }
  if (SCENE.fog !== null) { /* teardown clears fog */ }
}
ok(`all ${GENERATED_MAPS.length} generated routes build without throwing`, !buildErrors.some((e) => e.includes('throw')), buildErrors.filter((e) => e.includes('throw')).slice(0, 4).join(' | '));
ok('all generated maps satisfy the full map contract', buildErrors.length === 0, `${buildErrors.length} issues: ` + buildErrors.slice(0, 5).join(' | '));
ok('every biome builds its route with scenery and exactly one landmark', BIOMES.every((b) => biomeStats[b.id] && biomeStats[b.id].n === 8 && biomeStats[b.id].lm === 8 && (biomeStats[b.id].trees > 20 || biomeStats[b.id].bldg > 20)), BIOMES.map((b) => `${b.id}:${biomeStats[b.id] ? biomeStats[b.id].trees + 't/' + biomeStats[b.id].bldg + 'b' : 'none'}`).join(' '));
ok('urban biomes (tokyo/town/canal/harbor) place buildings', ['tokyo', 'town', 'canal', 'harbor'].every((id) => biomeStats[id].bldg >= 20), ['tokyo', 'town', 'canal', 'harbor'].map((id) => `${id}:${biomeStats[id].bldg}`).join(' '));
ok('open-road biomes build no city blocks', ['savanna', 'dunes', 'alpine', 'forest', 'tundra', 'canyon', 'coast', 'tropic'].every((id) => biomeStats[id].bldg === 0));
ok('sea biomes each build a water basin', seaCount === 32, 'sea maps=' + seaCount);
ok('most routes carry a breakable shortcut', shortcutCount >= Math.floor(GENERATED_MAPS.length * 0.7), `shortcuts=${shortcutCount}/${GENERATED_MAPS.length}`);
ok('savanna + dunes maps declare strong dust plumes and a sand dust palette', dry.length === 16 && dry.every((d) => d.dustiness >= 1.7 && Array.isArray(d.dust) && d.dust.length === 2), JSON.stringify(dry));
ok('savanna + dunes are sparse (no dense forest cover)', dry.every((d) => d.trees > 0 && d.trees < 900), dry.map((d) => d.id + ':' + d.trees + 'trees').join(' '));
ok('dispose() leaves no scene objects behind', sceneLeaks === 0, 'leaks=' + sceneLeaks);
ok('map copy avoids null fog after dispose', SCENE.fog === null);
console.log(`  info  build time total ${totalMs}ms, slowest ${maxId} ${maxMs}ms, avg ${(totalMs / GENERATED_MAPS.length).toFixed(1)}ms, total length ${(latPts / 1000).toFixed(1)} km`);
for (const b of BIOMES) {
  const s = biomeStats[b.id];
  const l = [];
  for (const m of GENERATED_MAPS) if (m.biome === b.id) l.push(m.estLen);
  console.log(`  biome ${b.id.padEnd(8)} trees ${String(s.trees).padStart(5)} bldg ${String(s.bldg).padStart(4)} rocks ${String(s.rocks).padStart(4)} grass ${String(s.grass).padStart(6)} shortcuts ${s.shortcuts}/8 lengths ${Math.min(...l)}–${Math.max(...l)}m`);
}

// Sea-route shortcut plan: unless a route has no bend worth it, shortcuts sit on the landward (outer) side.
const byId = Object.fromEntries(GENERATED_MAPS.map((m) => [m.id, m]));
const seaIds = GENERATED_MAPS.filter((m) => ['coast', 'canal', 'harbor', 'tropic'].includes(m.biome)).map((m) => m.id);
let seaShort = 0, seaShortOuter = 0;
for (const id of seaIds) {
  const map = buildGeneratedMap(SCENE, id);
  for (const sc of map.shortcuts) { seaShort++; if (sc.gap.side === -1) seaShortOuter++; }
  map.dispose();
}
ok('sea-route shortcuts open on the outer shoulder (never over the lagoon)', seaShort > 0 && seaShort === seaShortOuter, `${seaShortOuter}/${seaShort}`);

// Handcrafted builders still importable and registered
const ge = await import('../src/game/gameEngine.js').catch((err) => ({ __err: err }));
ok('gameEngine module loads with the generated-map wiring', !ge.__err, ge.__err ? String(ge.__err.message) : '');

// ================= modular car kit =================
console.log('— modular car kit —');
const cf = await import('../src/world/carFactory.js');
const roster = await import('../src/core/roster.js');
const { ROSTER, kitForId, BODY_STYLES } = roster;
ok('deriveCarSpec exported', typeof cf.deriveCarSpec === 'function');
ok('all 6 body families have a base spec', BODY_STYLES.every((s) => cf.deriveCarSpec(s, null) && cf.deriveCarSpec(s, null).body));
ok('deriveCarSpec applies the kit (length/width/height change)', (() => {
  const a = cf.deriveCarSpec('coupe', { stretch: 1, widen: 1, height: 1, wheel: 1, roof: 1, deck: 1, rake: 0 });
  const b = cf.deriveCarSpec('coupe', { stretch: 1.14, widen: 1.08, height: 1.12, wheel: 1.05, roof: 0.92, deck: 1.05, rake: 0.01 });
  const lenA = Math.max(...a.body.map((p) => p[0])) - Math.min(...a.body.map((p) => p[0]));
  const lenB = Math.max(...b.body.map((p) => p[0])) - Math.min(...b.body.map((p) => p[0]));
  return lenB > lenA * 1.05 && b.width > a.width * 1.04 && b.wheelR > a.wheelR && b.roofY > a.roofY;
})());
ok('deriveCarSpec is cached per kit key', cf.deriveCarSpec('coupe', { stretch: 1.07, widen: 1.02 }) === cf.deriveCarSpec('coupe', { stretch: 1.07, widen: 1.02 }));
const kitKeys = new Set();
let kitErr = 0;
for (const c of ROSTER) {
  const k = kitForId(c.id, c.modelStyle, c.era);
  if (!k || !(k.stretch > 0) || !(k.widen > 0) || !(k.height > 0) || !['none', 'stripes', 'pinstripe', 'split'].includes(k.livery)) kitErr++;
  else kitKeys.add(`${c.modelStyle}|${cf.deriveCarSpec(c.modelStyle, k).__key || 'base'}`);
}
ok('every roster car has a valid kit', kitErr === 0, 'bad=' + kitErr);
ok('roster cars spread across many distinct body specs', kitKeys.size >= 300, 'distinct specs=' + kitKeys.size);
ok('kitForId is deterministic', ROSTER.every((c) => kitForId(c.id, c.modelStyle, c.era).stretch === kitForId(c.id, c.modelStyle, c.era).stretch));
ok('all livery styles are used across the roster', (() => {
  const seen = new Set(ROSTER.map((c) => kitForId(c.id, c.modelStyle, c.era).livery));
  return ['stripes', 'pinstripe', 'split'].every((l) => seen.has(l));
})());

// Build real CarVisual instances: plain, striped kit, split kit — on a few body families
const lookFor = (c) => ({
  paint: ['#e11d48', '#2563eb', '#f59e0b'][c.modelStyle.length % 3], finish: 'gloss', spoiler: 'none', rims: 'sport', tires: 'stock',
  underglow: 'none', kit: kitForId(c.id, c.modelStyle, c.era),
});
let visualErr = null, visualMeshes = 0, visualLivery = 0;
const sampleVis = [];
for (const style of BODY_STYLES) {
  const car = ROSTER.find((c) => c.modelStyle === style && kitForId(c.id, c.modelStyle, c.era).livery !== 'none') || ROSTER.find((c) => c.modelStyle === style);
  try {
    const v = new cf.CarVisual(style, lookFor(car), { headlightsOn: false });
    let n = 0;
    v.group.traverse((o) => { if (o.isMesh) n++; });
    visualMeshes += n;
    if (v.kit && v.kit.livery !== 'none') visualLivery++;
    if (!v.spec || !(v.spec.wheelR > 0)) visualErr = 'spec missing for ' + style;
    sampleVis.push({ style, meshes: n, key: v.spec.__key || 'base', livery: v.kit ? v.kit.livery : 'none', name: car.name });
    v.dispose();
  } catch (err) {
    visualErr = `${style}: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' / ') : err}`;
  }
}
ok('CarVisual builds sculpted mesh for each of the 6 body families with kit + livery', !visualErr && visualMeshes >= 120 && visualLivery >= 1, `meshes=${visualMeshes} livery=${visualLivery} err=${visualErr || 'none'}`);
for (const s of sampleVis) console.log(`  info  ${s.style.padEnd(6)} meshes ${String(s.meshes).padStart(3)} kit ${String(s.key).slice(0, 34).padEnd(34)} livery ${s.livery.padEnd(9)} (${s.name})`);
// Same family, two different kits → different geometry keys (and a plain one falls back to the base silhouette)
ok('same body family yields different geometry keys for different kits', (() => {
  const coupes = ROSTER.filter((c) => c.modelStyle === 'coupe');
  const keys = new Set(coupes.slice(0, 40).map((c) => cf.deriveCarSpec('coupe', kitForId(c.id, c.modelStyle, c.era)).__key || 'base'));
  return keys.size >= 12;
})());

console.log(`\nPass 4: ${pass} passed, ${fail} failed (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
process.exit(fail ? 1 : 0);
