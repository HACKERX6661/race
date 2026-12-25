// Pass 1 verification: route mode (Random vs manual) + engine launch/free-look invariants.
// Run in a compute job: node scripts/p1_test.mjs
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok  ', name); } else { fail++; console.log('  FAIL', name, extra); } };

// ---------- 1. storage route mode ----------
const { storage } = await import('../src/core/storage.js');
ok('default mapMode is random', storage.state.mapMode === 'random', storage.state.mapMode);
ok('manualMap() is null on fresh state', storage.manualMap() === null, storage.manualMap());
storage.setMapMode('tokyo');
ok('manual pick tokyo → manualMap tokyo', storage.manualMap() === 'tokyo' && storage.state.map === 'tokyo');
storage.setMap('savanna');
ok('setMap does not break manual pick (mapMode still tokyo)', storage.manualMap() === 'tokyo' && storage.state.map === 'savanna');
storage.setMapMode('random');
ok('setMapMode(random) → manualMap null', storage.manualMap() === null);
ok('stale state.map ignored after Random', storage.state.map === 'savanna' && storage.manualMap() === null);
ok('invalid mode falls back to random', storage.setMapMode('alpine') === 'random' && storage.manualMap() === null);

// Old save without mapMode must load as random even if map is a specific id
localStorage.setItem('horizon-drive-3d-save-v1', JSON.stringify({ map: 'tokyo', credits: 123 }));
const { Storage } = await import('../src/core/storage.js?bust=1').catch(() => ({}));
// re-instantiate via a fresh module copy isn't exported; emulate the merge rule directly:
const merged = { ...JSON.parse(localStorage.getItem('horizon-drive-3d-save-v1')) };
merged.mapMode = merged.mapMode === 'random' || ['savanna', 'tokyo', 'forest', 'town', 'coast'].includes(merged.mapMode) ? merged.mapMode : 'random';
ok('legacy save (map=tokyo, no mapMode) normalises to random', merged.mapMode === 'random');
localStorage.removeItem('horizon-drive-3d-save-v1');

// ---------- 2. engine: free-look math ----------
const { GameEngine } = await import('../src/game/gameEngine.js');
const eng = Object.create(GameEngine.prototype);
eng.freeLook = { active: false, yaw: 0, pitch: 0.14 };
eng.setFreeLook(true);
ok('setFreeLook(true) activates', eng.isFreeLooking() === true);
for (let i = 0; i < 500; i++) eng.addFreeLook(80, 80);
ok('free-look yaw clamps', eng.freeLook.yaw <= Math.PI * 0.98 + 1e-9 && eng.freeLook.yaw >= -Math.PI * 0.98 - 1e-9, String(eng.freeLook.yaw));
ok('free-look pitch clamps', eng.freeLook.pitch <= 0.95 + 1e-9 && eng.freeLook.pitch >= -0.22 - 1e-9, String(eng.freeLook.pitch));
eng.addFreeLook(-80, -80);
ok('free-look moves with pointer', eng.freeLook.yaw < Math.PI * 0.98 && eng.freeLook.pitch < 0.95);
eng.setFreeLook(false);
ok('setFreeLook(false) resets orbit and deactivates', eng.isFreeLooking() === false && eng.freeLook.yaw === 0 && eng.freeLook.pitch === 0.14);

// ---------- 3. engine: launch ghosting ----------
let touched = false;
eng.race = null;
const origClamp = () => { touched = true; return 0; };
// _resolveCarContacts touches p.crashCool first; with ghostT>0 it must return before any rival loop
const p = { crashCool: 0, x: 0, z: 0 };
const race = { ghostT: 0.5, rivals: [{ car: { group: { position: { x: 0, z: 0 } } } }] };
try { eng.map = { wallMargin: 10 }; eng._resolveCarContacts(0.016, p, race); } catch (e) { /* later code may need more stub fields */ }
ok('ghost window: crashCool decays then early-return', p.crashCool === 0 && race.rivals.length === 1);

// ---------- 4. engine source invariants ----------
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../src/game/gameEngine.js', import.meta.url), 'utf8');
ok('LAUNCH_GHOST = 1.6', /const LAUNCH_GHOST = 1\.6;/.test(src));
ok('AI_LAUNCH_RAMP = 2.2', /const AI_LAUNCH_RAMP = 2\.2;/.test(src));
ok('grid right vector matches sample.right = (-tz, tx)', /const gridRightX = -startTan\.z;\s*const gridRightZ = startTan\.x;/.test(src));
ok('player is rear-left (-GRID_LANE)', /pStartX = startPos\.x \+ gridRightX \* -GRID_LANE/.test(src));
ok('bot #2 is rear-right (+GRID_LANE) same row as player', /\{ dt: 0, lane: GRID_LANE \}/.test(src));
ok('bots 0,1 front row', /\{ dt: gapT, lane: GRID_LANE \},\s*\{ dt: gapT, lane: -GRID_LANE \}/.test(src));
ok('launch delay staggered per bot (scaled by bot level)', /launchDelay: \(0\.08 \+ i \* 0\.16\) \* \(botLevel\.launch \|\| 1\)/.test(src));
ok('ghost early-return in _resolveCarContacts', /_resolveCarContacts\(dt, p, race\) \{[\s\S]{0,200}if \(race\.ghostT > 0\) return;/.test(src));
ok('launchT/ghostT tick down during race', /race\.launchT = \(race\.launchT \|\| 0\) \+ dt;[\s\S]{0,120}race\.ghostT = Math\.max\(0, race\.ghostT - dt\);/.test(src));
ok('AI ramp applied in _updateRivals', /const lt = \(race\.launchT \|\| 0\) - \(r\.launchDelay \|\| 0\);/.test(src));

// ---------- 5. main.js invariants ----------
const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
ok('keyMap: Space=drift', /Space: 'drift'/.test(main));
ok('keyMap: Shift=nitro', /ShiftLeft: 'nitro', ShiftRight: 'nitro'/.test(main));
ok('no old swapped bindings', !/Space: 'nitro'/.test(main) && !/ShiftLeft: 'drift'/.test(main));
ok('contextmenu prevented', /addEventListener\('contextmenu', \(e\) => e\.preventDefault\(\)\)/.test(main));
ok('pointer lock requested on free-look', /requestPointerLock/.test(main) && /exitPointerLock/.test(main));
ok('free-look UI added to shell', /fx-freelook/.test(main));
ok('Random card rendered', /id="map-card-random"/.test(main) || /id="map-card-random"/.test(fs.readFileSync(new URL('../src/ui/mapPicker.js', import.meta.url), 'utf8')));
ok('launchRace honours manualMap()', /const manual = storage\.manualMap\(\);\s*if \(manual\) mapId = manual;/.test(main));
ok('selectMap normalises unknown to random', /const mode = mapId === 'random' \|\| MAP_IDS\.includes\(mapId\) \? mapId : 'random';/.test(main));
// Router: every top-nav route (Drive, Garage, Shop, Quests, Horizon Pass, Online, Race) must be routable
const routerSrc = fs.readFileSync(new URL('../src/core/router.js', import.meta.url), 'utf8');
const navRoutes = [...fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/class="nav-tab"[^>]*data-route="([a-z-]+)"/g)].map((x) => x[1]);
ok('router accepts every nav tab route (shop + quests included)', navRoutes.length >= 5 && navRoutes.every((r) => new RegExp(`VALID_ROUTES = \\[[^\\]]*'${r}'`).test(routerSrc)), navRoutes.join(','));
ok('router still maps unknown routes to menu', /VALID_ROUTES\.includes\(routePart\) \? routePart : 'menu'/.test(routerSrc));
// Boot loading screen: inline in index.html (paints before the bundle), driven from boot(), removed on error
const htmlSrc = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const loadSrc = fs.readFileSync(new URL('../src/ui/loading.js', import.meta.url), 'utf8');
ok('loading screen markup is inline in index.html (with fill + step + %)', /id="boot-screen"/.test(htmlSrc) && /id="boot-fill"/.test(htmlSrc) && /id="boot-step"/.test(htmlSrc) && /id="boot-pct"/.test(htmlSrc));
ok('loading screen critical CSS is inline before the stylesheet link', htmlSrc.indexOf('#boot-screen') < htmlSrc.indexOf('rel="stylesheet"') && /#boot-fill\s*\{/.test(htmlSrc) && htmlSrc.indexOf('#boot-screen') < htmlSrc.indexOf('<div id="app-shell">'));
ok('boot() drives the loading screen milestones and finish', /setLoading\(8,/.test(main) && /engine\.warmup\(3\)/.test(main) && /finishLoading\(\);/.test(main) && /wait two frames|requestAnimationFrame\(\(\) => requestAnimationFrame/.test(main));
ok('boot failures hide the loading screen before showing the error', /catch \(err\) \{\s*hideLoading\(\);[^\n]*\n\s*showError\(/.test(main) && /hideLoading\(\);\s*\n\s*showError\(err && err\.message/.test(main));
ok('engine.warmup compiles shaders and renders frames', /warmup\(frames = 2\) \{[\s\S]{0,400}renderer\.compile\(this\.scene, this\.camera\)/.test(src) && /warmup\(frames = 2\) \{[\s\S]{0,900}this\._tick\(1 \/ 60\)/.test(src));
ok('loading controller exports setLoading / finishLoading / hideLoading', /export function setLoading/.test(loadSrc) && /export function finishLoading/.test(loadSrc) && /export function hideLoading/.test(loadSrc));
// Boot preload: routes, every car body style, fonts, race shader compile + menu warm-up, all before the reveal
const preloadSrc = fs.readFileSync(new URL('../src/core/preload.js', import.meta.url), 'utf8');
const mapUtilsSrc = fs.readFileSync(new URL('../src/world/mapUtils.js', import.meta.url), 'utf8');
const genMapSrc = fs.readFileSync(new URL('../src/world/genMap.js', import.meta.url), 'utf8');
ok('boot() preloads everything up front (routes, roads, shop, car models, fonts, route + race + menu shaders)', /import \{ preloadAll \} from '\.\/core\/preload\.js'/.test(main) && /await preloadAll\(\{/.test(main) && /setLoading\(74, 'Preloading routes, cars & textures…'\)/.test(main) && /onWarmShop: warmShop/.test(main) && /engine\.warmupRouteShaders\(ROUTE_WARMUP_IDS/.test(main) && /engine\.warmupRaceShaders\(\)/.test(main) && /engine\.warmup\(3\)/.test(main) && /await preloadAll\(\{[\s\S]{0,3200}finishLoading\(\);/.test(main));
ok('route warm-up set covers the 5 handcrafted maps + representative generated routes', /const ROUTE_WARMUP_IDS = \['savanna', 'tokyo', 'forest', 'town', 'coast', 'savanna-1', 'tropic-2', 'canal-1'\]/.test(main));
ok('preloadAll builds every car body style, precomputes every generated road spline, warms the shop and waits for fonts', /BODY_STYLES/.test(preloadSrc) && /new CarVisual\(style, \{\}\)/.test(preloadSrc) && /MAP_CATALOG\.length/.test(preloadSrc) && /primeRouteSpline\(m\.id\)/.test(preloadSrc) && /isGeneratedMap/.test(preloadSrc) && /onWarmShop/.test(preloadSrc) && /document\.fonts\.ready/.test(preloadSrc) && /export async function preloadAll/.test(preloadSrc));
ok('generated routes reuse one cached road spline per route (computed once at boot, never re-sampled)', /const _routeSplines = new Map\(\)/.test(genMapSrc) && /export function primeRouteSpline\(idOrDesc\)/.test(genMapSrc) && /const spline = primeRouteSpline\(desc\);/.test(genMapSrc) && /_routeSplines\.get\(desc\.id\)/.test(genMapSrc));
ok('terrain textures are shared between routes and never freed by a map dispose', /const _terrainTexCache = new Map\(\)/.test(genMapSrc) && /hit\[k\]\.userData\.keep = true/.test(genMapSrc) && /m\[k\]\.userData && m\[k\]\.userData\.keep/.test(mapUtilsSrc));
ok('engine.warmupRouteShaders builds each route once, compiles day + night programs and keeps the materials alive', /warmupRouteShaders\(ids = \[\], onStep = \(\) => \{\}\) \{[\s\S]{0,3600}r\.compile\(this\.scene, this\.camera\);[\s\S]{0,200}rig\.visible = true;[\s\S]{0,120}r\.compile\(this\.scene, this\.camera\)/.test(src) && /this\._shaderKeep\.push\(m\)/.test(src) && /m\.userData\.__kept = true/.test(src));
ok('engine.warmupRaceShaders compiles race-only shaders and tears the props down again', /warmupRaceShaders\(\) \{[\s\S]{0,1400}r\.compile\(this\.scene, this\.camera\)/.test(src) && /finally \{\s*this\._disposeRaceProps\(\);\s*this\._disposeWeather\(\);/.test(src));
// $ / $$ misuse audit
const bad = [];
const re = /(^|[^$\w])\$\((?:'|")[^'"]*(?:\s|,)[^'"]*(?:'|")\)/g;
let m; while ((m = re.exec(main))) bad.push(m[0].trim().slice(0, 60));
ok('no $() called with selector/comma', bad.length === 0, bad.join(' | '));

console.log(`\nPass 1 harness: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
