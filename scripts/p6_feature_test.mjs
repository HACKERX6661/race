// Pass 6 feature harness (jsdom + Node): route picker (Random vs manual exclusivity, route-shape
// previews), track canisters (spawn along spline, collect, effects, respawn, dispose), broadcast
// helicopter (model, fly/hide, camera director wiring) and turbo boost wiring greps.
// Run: node scripts/p6_feature_test.mjs
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

// ---------- minimal 2D canvas stub (jsdom has no canvas backend) ----------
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
  return new Proxy(target, { get(t, k) { return k in t ? t[k] : () => {}; }, set(t, k, v) { t[k] = v; return true; } });
}
function makeCanvas() {
  const c = { width: 1, height: 1, style: {} };
  c.getContext = () => fakeCtx(c);
  c.toDataURL = () => 'data:image/png;base64,';
  return c;
}

const dom = new JSDOM('<!doctype html><html><body><div id="map-select-grid"></div></body></html>', { pretendToBeVisual: true });
const realCreate = dom.window.document.createElement.bind(dom.window.document);
dom.window.document.createElement = (tag, ...rest) => (String(tag).toLowerCase() === 'canvas' ? makeCanvas() : realCreate(tag, ...rest));
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = { _s: new Map(), getItem(k) { return this._s.has(k) ? this._s.get(k) : null; }, setItem(k, v) { this._s.set(k, String(v)); }, removeItem(k) { this._s.delete(k); } };

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok  ', name); } else { fail++; console.log('  FAIL', name, extra); } };
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

// ================= 1. route picker =================
console.log('— route picker: Random vs manual exclusivity + previews —');
const { MAP_CATALOG, GENERATED_MAPS, routePreview } = await import('../src/world/mapCatalog.js');
const { SAVANNA_CONTROL_POINTS } = await import('../src/world/savannaMap.js').catch(() => ({ SAVANNA_CONTROL_POINTS: null }));
const { createMapPicker } = await import('../src/ui/mapPicker.js');
const pickerMaps = MAP_CATALOG.map((m) => ({
  id: m.id, name: m.name, badge: m.badge, visual: m.visual, desc: m.desc, tags: m.tags, tag: m.tag,
  biome: m.biome, biomeLabel: m.biomeLabel, handcrafted: !!m.handcrafted, preview: m.preview || null,
}));
// handcrafted savanna gets a preview from its real control points (as main.js does)
if (SAVANNA_CONTROL_POINTS) {
  const sm = pickerMaps.find((m) => m.id === 'savanna');
  sm.preview = routePreview(SAVANNA_CONTROL_POINTS);
}
const groups = [...new Set(pickerMaps.filter((m) => !m.handcrafted).map((m) => m.biome))].map((id) => ({ id, label: id, count: pickerMaps.filter((m) => !m.handcrafted && m.biome === id).length }));
let mode = 'random';
let picks = [];
const doc = dom.window.document;
const grid = doc.getElementById('map-select-grid');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const picker = createMapPicker({
  grid, maps: pickerMaps, groups, esc,
  getManual: () => (mode === 'random' ? null : mode),
  onSelect: (id) => { picks.push(id); mode = id === 'random' || MAP_CATALOG.some((m) => m.id === id) ? id : 'random'; picker.refresh(); },
});
picker.build();
const activeCards = () => [...doc.querySelectorAll('.map-card.active')].map((e) => e.dataset.map);
const randomCard = () => doc.getElementById('map-card-random');

ok('picker renders Random card + all 101 routes', !!randomCard() && doc.querySelectorAll('.map-route-card').length === MAP_CATALOG.length && MAP_CATALOG.length === 101, 'cards=' + doc.querySelectorAll('.map-route-card').length);
ok('default state: Random active, no route active', randomCard().classList.contains('active') && activeCards().length === 1 && activeCards()[0] === 'random' && grid.dataset.selection === 'random');
ok('default state: Random aria-pressed=true, routes false', randomCard().getAttribute('aria-pressed') === 'true' && [...doc.querySelectorAll('.map-route-card')].every((e) => e.getAttribute('aria-pressed') === 'false'));
// click a manual route
doc.getElementById('map-card-town').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('clicking a route selects that route', picks[picks.length - 1] === 'town' && mode === 'town');
ok('manual state: only the chosen route is active (Random is NOT active)', activeCards().length === 1 && activeCards()[0] === 'town' && !randomCard().classList.contains('active'), JSON.stringify(activeCards()));
ok('manual state: selection flag = manual, aria states exclusive', grid.dataset.selection === 'manual' && randomCard().getAttribute('aria-pressed') === 'false' && doc.getElementById('map-card-town').getAttribute('aria-pressed') === 'true');
ok('manual state: header shows the locked route', doc.getElementById('map-picker-current').textContent === MAP_CATALOG.find((m) => m.id === 'town').name);
// pick another route behind a biome filter, then check exclusivity again
picker.setFilter('town');
doc.getElementById('map-card-town').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('re-picking within a filter keeps exactly one active card', activeCards().length === 1 && activeCards()[0] === 'town' && grid.dataset.selection === 'manual');
// back to Random
picker.setFilter('all');
randomCard().dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
ok('clicking Random clears the manual route (exactly one active card)', activeCards().length === 1 && activeCards()[0] === 'random' && grid.dataset.selection === 'random' && [...doc.querySelectorAll('.map-route-card')].every((e) => !e.classList.contains('active')));
ok('header returns to "Random route"', doc.getElementById('map-picker-current').textContent === 'Random route');
ok('filter chips never mark a route as selected (active class is filter-only)', (() => { picker.setFilter('dunes'); const chips = [...doc.querySelectorAll('.map-chip.active')].map((c) => c.dataset.mapFilter); const routes = activeCards(); picker.setFilter('all'); return chips.length === 1 && chips[0] === 'dunes' && routes.length === 1 && routes[0] === 'random'; })());

const svgs = [...doc.querySelectorAll('.map-route-card .map-route-svg')];
// 12 generated routes always carry a preview; handcrafted cards draw one when they have points (savanna here)
ok('every generated route card draws a real route-shape preview SVG', svgs.length === GENERATED_MAPS.length + (SAVANNA_CONTROL_POINTS ? 1 : 0), 'svgs=' + svgs.length);
ok('preview polylines carry the actual loop points', svgs.every((svg) => { const pl = svg.querySelector('.route-line'); return pl && pl.getAttribute('points').split(' ').length >= 13; }));
ok('handcrafted savanna preview uses its real control points', !SAVANNA_CONTROL_POINTS || (() => { const s = doc.querySelector('#map-card-savanna .map-route-svg'); return !!s && s.querySelector('.route-line').getAttribute('points').split(' ').length === SAVANNA_CONTROL_POINTS.length; })());
ok('handcrafted cards carry a HANDCRAFTED ribbon', doc.querySelectorAll('.map-ribbon').length === 5);
ok('picker copy no longer claims "Nine seeded routes"', !/Nine seeded/.test(grid.textContent) && doc.getElementById('map-picker-count').textContent === `${MAP_CATALOG.length} of ${MAP_CATALOG.length} routes`, doc.getElementById('map-picker-count').textContent);
const chipTxt = (f) => doc.querySelector(`[data-map-filter="${f}"]`).textContent.replace(/\s+/g, '');
ok('biome chips count 101 total, 5 handcrafted, 8 per biome', chipTxt('all') === 'Allroutes101' && chipTxt('handcrafted') === 'Handcrafted5' && chipTxt('savanna') === 'savanna8' && chipTxt('tokyo') === 'tokyo8', [chipTxt('all'), chipTxt('handcrafted'), chipTxt('savanna')].join('|'));

// ================= 2. track canisters =================
console.log('— track canisters (yellow / blue / purple) —');
const THREE = await import('three');
const { PickupField, PICKUP_KINDS } = await import('../src/world/pickups.js');
const scene = new THREE.Scene();
const samples = [];
for (let i = 0; i < 240; i++) samples.push({ pos: new THREE.Vector3(Math.sin(i * 0.05) * 60, 0, -i * 6), right: new THREE.Vector3(1, 0, 0) });
const fakeMap = { samples, length: 240 * 6, halfWidth: 7.5 };
const field = new PickupField(scene, fakeMap);
const st0 = field.stats();
ok('canisters are added to the scene as real 3D groups', scene.children.includes(field.group) && field.group.children.length === st0.total && st0.total >= 7, 'total=' + st0.total);
ok('all three kinds spawn (yellow, blue, purple)', st0.yellow > 0 && st0.blue > 0 && st0.purple > 0, JSON.stringify(st0));
ok('each canister has body + halo + beam + ground ring meshes', field.items.every((it) => it.body.isMesh && it.halo.isSprite && it.beam.isMesh && it.ring.isMesh));
ok('canisters sit ON the road corridor (lateral within 46% of halfWidth, 1.25 m above the surface)', field.items.every((it) => Math.abs(it.lat) <= 7.5 * 0.46 + 0.01 && Math.abs(it.y - 1.25) < 0.01 && Math.abs(it.root.position.x - it.x) < 0.01 && Math.abs(it.root.position.z - it.z) < 0.01), 'maxLat=' + Math.max(...field.items.map((it) => Math.abs(it.lat))).toFixed(2));
ok('canisters are spaced along the track', new Set(field.items.map((it) => Math.round(it.z))).size === field.items.length);
// animate
field.update(1 / 60, new THREE.Vector3(999, 0, 999), 1.0, () => {});
// collect the first canister
const first = field.items[0];
const got = [];
const near = new THREE.Vector3(first.x, first.y - 0.8, first.z);
field.update(1 / 60, near, 1.1, (ev) => got.push(ev));
ok('driving through a canister collects it once with its kind', got.length === 1 && got[0].kind === first.kind && field.collected === 1);
ok('collected canister is hidden and waiting to respawn', first.alive === false && first.root.visible === false && first.timer === PICKUP_KINDS[first.kind].respawn);
field.update(1 / 60, near, 1.2, (ev) => got.push(ev));
ok('same canister cannot be collected twice while waiting', got.length === 1);
// respawn: tick past its timer with the player far away
for (let t = 0; t < PICKUP_KINDS[first.kind].respawn + 1; t += 0.5) field.update(0.5, new THREE.Vector3(999, 0, 999), 2 + t, () => {});
ok('canister respawns after its timer and becomes collectable again', first.alive === true && first.root.visible === true && first.timer === 0);
const got2 = [];
field.update(1 / 60, near, 99, (ev) => got2.push(ev));
ok('respawned canister can be collected again', got2.length === 1 && got2[0].kind === first.kind);
// distance check: far away collects nothing
const far = field.stats().alive;
const got3 = [];
field.update(1 / 60, new THREE.Vector3(999, 0, 999), 100, (ev) => got3.push(ev));
ok('player far from canisters collects nothing', got3.length === 0 && field.stats().alive === far);
// destroy
field.dispose();
ok('PickupField.dispose() removes the group from the scene', !scene.children.includes(field.group) && field.items.length === 0);

// ================= 3. broadcast helicopter =================
console.log('— broadcast helicopter —');
const { BroadcastHeli } = await import('../src/world/heli.js');
const hScene = new THREE.Scene();
const heli = new BroadcastHeli(hScene);
ok('helicopter model is built into the scene (fuselage, rotors, skids, lights)', hScene.children.includes(heli.group) && heli.group.children.length >= 12 && heli.rotor && heli.tailRotor, 'parts=' + heli.group.children.length);
ok('helicopter is hidden until the director calls it', heli.group.visible === false);
const focus = new THREE.Vector3(0, 0, 0);
heli.fly(1 / 60, 1.0, new THREE.Vector3(10, 6, 10), focus);
const rot0 = heli.rotor.rotation.y;
heli.fly(1 / 60, 1.03, new THREE.Vector3(10.2, 6, 10.2), focus);
ok('fly() shows the chopper, aims it at the focus and spins the rotors', heli.group.visible === true && heli.rotor.rotation.y > rot0 && Math.abs(heli.group.position.x - 10.2) < 1e-6);
heli.hide();
ok('hide() takes the chopper off camera', heli.group.visible === false);
heli.dispose();
ok('BroadcastHeli.dispose() removes it from the scene', !hScene.children.includes(heli.group));

// ================= 4. wiring checks (source) =================
console.log('— wiring: engine / HUD / audio —');
const eng = read('src/game/gameEngine.js');
const mainJs = read('src/main.js');
const html = read('index.html');
const css = read('src/style.css');
const carF = read('src/world/carFactory.js');
const audioJs = read('src/core/audio.js');
ok('engine creates canisters + chopper on race start and disposes them', /this\.pickups = new PickupField\(this\.scene, map\)/.test(eng) && /this\.heli = new BroadcastHeli\(this\.scene\)/.test(eng) && /_disposeRaceProps\(\)/.test(eng) && /this\.pickups\.update\(dt, p\.finished \? null : p\.car\.group\.position, this\.time, \(ev\) => this\._collectPickup\(ev\)\)/.test(eng));
ok('canister effects: yellow nitro, blue free boost, purple overcharge + rival shockwave', /ev\.kind === 'yellow'[\s\S]{0,120}p\.nitro = Math\.min\(1, p\.nitro \+ 0\.35\)/.test(eng) && /ev\.kind === 'blue'[\s\S]{0,120}p\.freeBoostT = Math\.max\(p\.freeBoostT \|\| 0, 6\)/.test(eng) && /ev\.kind === 'purple'[\s\S]{0,160}p\.overchargeT = Math\.max\(p\.overchargeT \|\| 0, 8\)/.test(eng) && /r\.slowT = Math\.max\(r\.slowT \|\| 0, 2\.6\)/.test(eng));
ok('rival slowdown from shockwave is applied in the AI update', /if \(r\.slowT > 0\) \{ r\.slowT = Math\.max\(0, r\.slowT - dt\); target \*= 0\.6; \}/.test(eng));
ok('turbo spools with exhaust flow (speed) while Shift is held and blows off when released', /const spoolTime = \(overcharged \? 0\.32 : freeBoost \? 0\.55 : 1\.05 - 0\.6 \* flow\)/.test(eng) && /p\.spool = clamp\(spoolBefore \+ dt \* \(boostHeld && canBoost \? spoolRate : -bleedRate\), 0, 1\)/.test(eng) && /const engaged = boostHeld && canBoost && p\.spool > 0\.05/.test(eng));
ok('turbo is realistic torque: tapers near the limiter and only nudges top speed', /const boostMul = 1\.0 \+ 0\.045 \* \(0\.6 \+ p\.nitroStat \/ 250\) \* spoolK/.test(eng) && /const torqueK = spoolK \* \(1 - 0\.45 \* clamp\(vF \/ p\.maxSpeed, 0, 1\)\)/.test(eng) && /p\.accel \* \(1 \+ 1\.25 \* torqueK\)/.test(eng));
ok('blow-off valve: pressure dumps on lift and fires the blowoff event + gauge pressure in bar', /const bleedRate = spoolBefore > 0\.45 \? 5\.2 : 3\.0/.test(eng) && /type: 'blowoff', pressure: spoolBefore/.test(eng) && /p\.boostBar = damp\(p\.boostBar \|\| 0, barTarget, engaged \? 7 : 9, dt\)/.test(eng) && /hud\.boostBar = p\.boostBar \|\| 0/.test(eng));
ok('audio: blow-off hiss synth exists and is triggered by the blowoff event', /playBlowoff\(pressure = 0\.8\)/.test(audioJs) && /ev\.type === 'blowoff'[\s\S]{0,80}audio\.playBlowoff\(/.test(mainJs));
ok('turbo FOV kick follows the boost level', /const boostFov = p\.boosting \? 1\.8 \+ 4\.2 \* clamp\(p\.boostK \|\| 0, 0, 1\.3\) : 0/.test(eng) && /fovTarget = 60 \+ 10\.5 \* Math\.pow\(sr, 0\.85\) \+ boostFov/.test(eng));
ok('backfire pops: trigger on release + coloured exhaust puffs', /if \(!engaged && p\.turboWasEngaged && spoolBefore > 0\.5\) \{[\s\S]{0,120}p\.backfireT = 0\.3/.test(eng) && /p\.backfireT > 0 \|\| \(p\.boosting && \(p\.spool \|\| 0\) > 0\.55\)/.test(eng));
ok('CarVisual flames + boost light are driven by the numeric boost level', /const targetBoost = dyn\.boosting \? Math\.max\(0\.15, Math\.min\(1\.4, dyn\.boost == null \? 1 : dyn\.boost\)\) : 0/.test(carF) && /this\.boostLight = new THREE\.PointLight/.test(carF) && /this\.boostLight\.intensity = this\.boostLevel \* 30/.test(carF) && /boost: clamp\(spoolK, 0, 1\.4\)/.test(eng));
ok('HUD exposes spool / boost / canister timers', /hud\.spool = p\.spool \|\| 0/.test(eng) && /hud\.freeBoost = p\.freeBoostT \|\| 0/.test(eng) && /hud\.overcharge = p\.overchargeT \|\| 0/.test(eng));
ok('HUD markup has the boost gauge (tank fill + spool overlay + state + chips)', ['boost-gauge', 'boost-fill', 'boost-spool', 'boost-state', 'boost-pct', 'boost-chip-free', 'boost-chip-over'].every((id) => html.includes(`id="${id}"`)));
ok('HUD gauge is styled and updated every frame', /\.boost-gauge\b/.test(css) && /\.boost-spool\b/.test(css) && /updateBoostGauge\(hud\);/.test(mainJs) && /function updateBoostGauge\(hud\)/.test(mainJs));
ok('audio: boost, backfire and pickup synthesizers exist and are triggered by events', ['playBoost()', 'playBackfire()', 'playPickup(kind = \'yellow\')'].every((sig) => audioJs.includes(sig)) && /ev\.type === 'boost'[\s\S]{0,80}audio\.playBoost\(\)/.test(mainJs) && /ev\.type === 'backfire'[\s\S]{0,80}audio\.playBackfire\(\)/.test(mainJs) && /ev\.type === 'pickup'[\s\S]{0,80}audio\.playPickup\(ev\.kind\)/.test(mainJs));
ok('helicopter model stays hidden for the whole race (it is the film camera, never a prop in view)', /_tickHeli\(dt\) \{[\s\S]{0,600}if \(chopper\) chopper\.hide\(\);/.test(eng) && /this\._tickHeli\(dt\);/.test(eng) && !/_heliShot/.test(eng) && !/finalAt/.test(eng) && !/mode = 'reel'/.test(eng));
ok('no companion flight is started during a race (no fly() outside the shader warm-up)', (eng.match(/\.fly\(/g) || []).length === 1 && /warmupRaceShaders\(\) \{[\s\S]{0,1400}\.fly\(/.test(eng) && !/flyPos|flyFocus/.test(eng));
ok('race film is wired: starts with the race, one heli shot, updates before the main render, finishes at the finish line', /import \{ RaceFilm \} from '\.\/raceFilm\.js'/.test(eng) && /this\.raceFilm = new RaceFilm\(this, \{ onDone: \(info\) => \{ if \(this\.onEvent\) this\.onEvent\(\{ type: 'film', \.\.\.info \}\); \} \}\)/.test(eng) && /this\.raceFilm\.begin\(this\.map, this\.race\)/.test(eng) && /this\.raceFilm\.update\(dt, this\)/.test(eng) && /if \(this\.raceFilm\) \{\s*try \{ this\.raceFilm\.finish\(\); \} catch/.test(eng) && /this\.raceFilm\.dispose\(\)/.test(eng));
const film = read('src/game/raceFilm.js');
ok('race film = ONE continuous heli shot (no cut list, no trackside/reel shots)', /_placeHeliCam\(dt\)/.test(film) && /captureStream\(FILM_FPS\)/.test(film) && /gl\.readPixels/.test(film) && !/RACE_SHOTS|_nextShot|reel-close|trackside/.test(film));
ok('film camera is framed on the road tangent and placed directly every frame (no lag, stays over the tarmac)', /smp\.tangent\.x/.test(film) && /const side = 4\.2 \+ Math\.sin\(t \* 0\.21\) \* 1\.5/.test(film) && /this\.cam\.position\.copy\(tx\)/.test(film) && !/cam\.position\.lerp/.test(film));
ok('results panel has the film player + download link, main.js shows the clip when it arrives', ['id="film-box"', 'id="results-film"', 'id="btn-film-download"', 'id="film-info"'].every((s) => html.includes(s)) && /ev\.type === 'film'[\s\S]{0,400}showFilm\(ev\)/.test(mainJs) && /function showFilm\(info\)/.test(mainJs) && /function hideFilmBox\(\)/.test(mainJs) && /hideFilmBox\(\); \/\/ stale clip/.test(mainJs));
ok('rivals pass the player on the side instead of driving into the car', /const PASS_GAP = 3\.05;/.test(eng) && /r\.lat = r\.lat == null \? baseLat : damp\(r\.lat, wantLat/.test(eng) && /wantLat = pLat >= 0 \? -latLimit : latLimit;/.test(eng) && /if \(!p\.wrecked && pl && aheadP > -10 && aheadP < 28\) \{/.test(eng));
ok('menu camera no longer orbits at 8.4 m into the scenery (corridor-clamped showcase)', !/const radius = 8\.4 \+ Math\.sin/.test(eng) && /const latMax = Math\.max\(1\.8, Math\.min\(4\.0, half - 2\.6\)\)/.test(eng) && /Showcase orbit: ellipse around the car, elongated along the road, clamped inside the corridor/.test(eng));

// ---------- p21b: off-track grace vs missed checkpoint, safe tick, atomic weather, crash overlay ----------
ok('off-track grace only counts being off the road (a missed gate no longer feeds the 3 s timer, never respawns from it)', /const offRoad = offCorridor && !p\.finished;/.test(eng) && /p\.offTrackT = offRoad \? p\.offTrackT \+ dt : 0;/.test(eng) && !/\boffNow\b/.test(eng) && /if \(p\.offTrackT > OFF_TRACK_LIMIT\) \{\s*\/\/ Grace over: back exactly where the car left the road\s*this\._returnToRoad\(p, race\);/.test(eng));
ok('missed checkpoint has its own 6 s forward countdown; reversing resets it and only driving on past the gate respawns at it', /const MISSED_GATE_LIMIT = 6\.0;/.test(eng) && /if \(p\.missedGate && !p\.finished\) \{\s*if \(along < -0\.5\) p\.missedT = 0;\s*else p\.missedT = \(p\.missedT \|\| 0\) \+ dt;/.test(eng) && /const missedOut = !p\.finished && p\.missedGate && \(p\.missedT \|\| 0\) > MISSED_GATE_LIMIT;/.test(eng) && /else if \(missedOut\) \{[\s\S]{0,160}this\._respawnPlayer\(p, race, 'gate'\);/.test(eng));
ok('missed-gate countdown is exposed to the HUD and reset on gate pass / respawn', /hud\.missedLeft = race\.missedLeft \|\| 0;/.test(eng) && (eng.match(/p\.missedT = 0;/g) || []).length >= 4 && /race\.missedLeft = 0;/.test(eng) && /race\.missedLeft = \(!p\.finished && p\.missedGate\) \?/.test(eng));
ok('HUD warning shows a MISSED CHECKPOINT state with its own countdown', /function updateRouteWarning\(state, offLeft = 0, missedLeft = 0\)/.test(mainJs) && /'MISSED CHECKPOINT'/.test(mainJs) && /Go back through the checkpoint — \$\{Math\.max\(0, missedLeft\)\.toFixed\(1\)\}s/.test(mainJs) && /updateRouteWarning\(hud\.wrongWay, hud\.offRoadLeft, hud\.missedLeft \|\| 0\)/.test(mainJs));
ok('weather change is atomic: failed switch rolls back to the previous weather and retries later', /const build = \(wid\) => \{/.test(eng) && /build\(id\);[\s\S]{0,500}build\(prev\);/.test(eng) && /race\.weatherNext = 12 \+ Math\.random\(\) \* 8;/.test(eng));
ok('race tick isolates weather FX, day cycle and map update in try/catch so one failing layer cannot freeze the race', /try \{ this\.weatherFx\.update\(dt, this\.camera\); \} catch \(err\) \{[\s\S]{0,200}this\.weatherFx = null;/.test(eng) && /catch \(err\) \{\s*this\._noteRuntimeError\(err\);\s*this\._disposeDayCycle\(\);/.test(eng) && /try \{ this\.map\.update\(this\.time, dt, this\.camera, p\.car\.group\.position\); \} catch \(err\) \{ this\._noteRuntimeError\(err\); \}/.test(eng));
ok('film capture drops to half rate on low fps or hidden tab', /const slow = \(typeof document !== 'undefined' && document\.hidden === true\) \|\| \(eng\.fps \|\| 60\) < 24;/.test(film) && /const step = slow \? 2 \/ FILM_FPS : 1 \/ FILM_FPS;/.test(film));
ok('uncaught errors and a lost WebGL context are shown on the error overlay instead of a silent freeze', /function showCrash\(title, message\)/.test(mainJs) && /window\.addEventListener\('error', \(e\) => \{/.test(mainJs) && /window\.addEventListener\('unhandledrejection', \(e\) => \{/.test(mainJs) && /addEventListener\('webglcontextlost', \(e\) => \{[\s\S]{0,400}showCrash\('Graphics context lost'/.test(mainJs) && /addEventListener\('webglcontextrestored'/.test(mainJs));

console.log(`\nPass 6 feature harness: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
