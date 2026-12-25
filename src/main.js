// Horizon Drive 3D — application entry: UI wiring, router, input, HUD, online panel.
import { storage } from './core/storage.js';
import { CARS, PAINTS, FINISHES, SPOILERS, RIMS, TIRES, PASS_TIERS, MAPS, MAP_IDS, BOT_LEVELS, getBotLevel, getCar, getPaint, paintName } from './core/catalog.js';
import { WEATHERS, pickWeather } from './world/weather.js';
import { pickMapWeather, MAP_BIOME_GROUPS, routePreview } from './world/mapCatalog.js';
import { SAVANNA_CONTROL_POINTS } from './world/savannaMap.js';
import { TOKYO_CONTROL_POINTS } from './world/tokyoMap.js';
import { FOREST_CONTROL_POINTS } from './world/forestMap.js';
import { TOWN_CONTROL_POINTS } from './world/townMap.js';
import { COAST_CONTROL_POINTS } from './world/coastMap.js';
import { initRouter, navigate, parseRoute } from './core/router.js';
import { GameAudio } from './core/audio.js';
import { assets } from './world/assetLoader.js';
import { GameEngine, FINISH_CINE_SECONDS } from './game/gameEngine.js';
import { setLoading, finishLoading, hideLoading } from './ui/loading.js';
import { preloadAll } from './core/preload.js';
import { Multiplayer, normalizeCode } from './core/multiplayer.js';
import { initPanels } from './ui/panels.js';
import { createMapPicker } from './ui/mapPicker.js';
import { settings } from './core/settings.js';

const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const ui = {
  profile: { level: $('chip-level'), xpFill: $('chip-xp-fill'), xpValue: $('chip-xp-value'), credits: $('chip-credits') },
  hud: $('hud'),
  speedlines: $('fx-speedlines'),
  debug: { backend: $('dbg-backend'), profile: $('dbg-profile'), fps: $('dbg-fps'), errors: $('dbg-errors'), assets: $('dbg-assets'), audio: $('dbg-audio'), net: $('dbg-net') },
};

// Non-fatal health flags surfaced as status pills in the debug bar
let assetsOk = true;
let mpBroken = false;

const VIEW_IDS = { menu: 'view-menu', garage: 'view-garage', shop: 'view-shop', quests: 'view-quests', pass: 'view-pass', online: 'view-online' };

let engine = null;
let audio = null;
let mp = null;
let booted = false;
let currentRoute = 'menu';
let garageCarId = storage.state.selectedCar;
let passTrack = 'free';
let pendingOnlineStart = false;
let lobbyReady = false; // online lobby: this player is ready for the next race

// ---- developer mode ----
// Access code is kept here (never in the markup or on screen before unlocking).
const DEV_CODE = '7165';
const devForce = { mapId: '', weather: '', botLevel: 'medium', botOverride: false }; // next-race overrides set in the dev panel
let lastDevUpdate = 0;

/** Bot level actually used for the next race: the dev override wins when enabled. */
function effectiveBotLevel() {
  return devForce.botOverride ? devForce.botLevel : storage.state.botDifficulty;
}

// ---- online lobby: everyone readies up, then all peers start together with the 3 s countdown ----
function lobbyHostPick() {
  if (!mp || !mp.roomCode) return null;
  if (mp.isHost) return getHostPick();
  const host = mp.getPlayers().find((p) => p.host && !p.local);
  const st = host ? mp.getRemoteStates().find((r) => r.id === host.id) : null;
  return st && MAP_IDS.includes(st.mapId) && st.weather ? { mapId: st.mapId, weather: st.weather } : null;
}

function lobbySummary() {
  if (!mp || !mp.roomCode) return { total: 0, ready: 0, all: false };
  const players = mp.getPlayers();
  const remotes = new Map(mp.getRemoteStates().map((r) => [r.id, r]));
  let ready = 0;
  let joined = 0;
  for (const p of players) {
    const st = p.local ? null : remotes.get(p.id);
    const inLobby = p.local ? true : !!(st && st.lobby);
    if (!inLobby) continue;
    joined++;
    const isReady = p.local ? lobbyReady : !!st.ready;
    if (isReady) ready++;
  }
  const all = players.length > 0 && joined === players.length && ready === players.length;
  return { total: players.length, ready, all };
}

function updateLobbyUi() {
  const btn = $('btn-online-race');
  const inRoom = !!(mp && mp.roomCode);
  if (btn) {
    btn.textContent = !inRoom ? 'Start online race' : lobbyReady ? 'Not ready' : 'Ready';
    btn.classList.toggle('is-ready', lobbyReady);
  }
  if (!inRoom || activeRace) return;
  const s = lobbySummary();
  const el = $('online-status');
  if (el) {
    el.textContent = `${s.ready}/${s.total} ready${s.total > 1 ? ' — race starts with a 3-second countdown when everyone is ready' : ' — waiting for other players to join'}`;
    el.className = `online-status${s.ready > 0 ? ' ok' : ''}`;
  }
}
let activeRace = null; // { online, mapId }
let panels = null; // Shop / Quests / Account / Settings UI (src/ui/panels.js)
let raceStats = { crashes: 0, shortcuts: 0, nitro: 0 }; // per-race counters fed to the quest system
let overlayMode = null; // 'pause' | 'finish'
let bannerTimer = 0;
let lastDebugUpdate = 0;
let lastGeomUpdate = 0;
let bestTimeLabel = '--:--.-';
let minimap = null;
let tachLen = 420;
let nitroLen = 132;
let remoteDots = [];
let lastGear = '';
let lastSpeed = -1;

const keys = { forward: false, brake: false, left: false, right: false, drift: false, nitro: false };
const touch = { gas: false, brake: false, left: false, right: false, drift: false, nitro: false };

// =====================================================================
// Small helpers
// =====================================================================

function setText(el, text) {
  if (el && el.textContent !== String(text)) el.textContent = String(text);
}

function formatTime(sec) {
  if (sec == null || !isFinite(sec)) return '--:--.-';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, '0')}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

function showBanner(text, ms = 2200) {
  const el = $('banner-toast');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

// ---------------------------------------------------------------------
// Non-blocking toast stack (top-right): Pass XP, credits, tiers, purchases.
// Never steals focus or pauses gameplay; at most 4 stacked, auto-dismiss.
// ---------------------------------------------------------------------
const TOAST_ICONS = { credits: 'CR', xp: 'XP', tier: 'TIER', warn: '!' };
let toastSeq = 0;

function pushToast({ kind = 'xp', icon, title = '', text = '', ms = 3600 } = {}) {
  const stack = $('toast-stack');
  if (!stack || !title) return;
  // Collapse burst duplicates of the same kind+title into one refreshed toast
  const existing = Array.from(stack.children).find((c) => c.dataset.key === `${kind}:${title}` && !c.classList.contains('leaving'));
  if (existing) {
    const t = existing.querySelector('.toast-text');
    if (t && text) t.textContent = text;
    clearTimeout(existing._toastTimer);
    existing._toastTimer = setTimeout(() => dismissToast(existing), ms);
    return;
  }
  while (stack.children.length >= 4) dismissToast(stack.children[0], true);
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.dataset.key = `${kind}:${title}`;
  el.dataset.id = String(++toastSeq);
  el.innerHTML = `<span class="toast-icon">${escapeHtml(icon || TOAST_ICONS[kind] || 'XP')}</span><div class="toast-body"><div class="toast-title"></div><div class="toast-text"></div></div>`;
  el.querySelector('.toast-title').textContent = title;
  el.querySelector('.toast-text').textContent = text;
  stack.appendChild(el);
  el._toastTimer = setTimeout(() => dismissToast(el), ms);
}

function dismissToast(el, instant = false) {
  if (!el || !el.parentNode) return;
  clearTimeout(el._toastTimer);
  if (instant) { el.remove(); return; }
  el.classList.add('leaving');
  setTimeout(() => el.remove(), 340);
}

function showError(message) {
  const overlay = $('error-overlay');
  const isWebgl = /webgl/i.test(message || '');
  const title = overlay.querySelector('.panel-title');
  if (title) title.textContent = isWebgl ? 'WebGL2 required' : 'Couldn\u2019t start the game';
  setText($('error-message'), message);
  overlay.classList.remove('hidden');
  setText(ui.debug.errors, 'shaderErrors: --');
  ui.debug.backend.textContent = 'WebGL2 unavailable';
  ui.debug.backend.className = 'dbg-err';
}

function currentCarSpec() {
  return getCar(storage.state.selectedCar);
}

function lookForCar(carId) {
  // getCustomization already resolves saved rims + tyres against the owned lists.
  // The car's modular kit (proportions + livery) rides along so every roster car looks distinct.
  const look = storage.getCustomization(carId);
  const car = getCar(carId);
  return { ...look, kit: car && car.kit ? car.kit : null };
}

function isTouchDevice() {
  return (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
}

// =====================================================================
// Profile strip / menu / views
// =====================================================================

function renderProfileStrip() {
  const s = storage.state;
  setText(ui.profile.level, storage.passLevel());
  const prog = storage.passTierProgress();
  setText(ui.profile.xpValue, prog.current);
  if (ui.profile.xpFill) ui.profile.xpFill.style.width = `${prog.pct}%`;
  setText(ui.profile.credits, s.credits.toLocaleString());
  const gc = $('garage-credits');
  if (gc) setText(gc, s.credits.toLocaleString());
}

// ---- Drive route library: 5 handcrafted routes + 12 dedicated biome routes (one per biome) ----
// The picker (src/ui/mapPicker.js) owns the Random card, the biome filter chips and the compact
// scrollable grid; the header label always shows the active selection, even behind another filter.
// Route-shape previews: every route card draws its real loop. Generated routes carry normalised
// points in the catalog; the five handcrafted routes use their actual control-point lists.
const HANDCRAFT_POINTS = {
  savanna: SAVANNA_CONTROL_POINTS, tokyo: TOKYO_CONTROL_POINTS, forest: FOREST_CONTROL_POINTS,
  town: TOWN_CONTROL_POINTS, coast: COAST_CONTROL_POINTS,
};
const PICKER_MAPS = MAPS.map((m) => (m.preview || !HANDCRAFT_POINTS[m.id]
  ? m
  : { ...m, preview: routePreview(HANDCRAFT_POINTS[m.id]) }));

const mapPicker = createMapPicker({
  grid: $('map-select-grid'),
  maps: PICKER_MAPS,
  groups: MAP_BIOME_GROUPS,
  esc: escapeHtml,
  getManual: () => storage.manualMap(),
  onSelect: (id) => selectMap(id),
});

function renderMapCards() {
  mapPicker.build();
}

function selectMap(mapId) {
  // 'random' is a first-class route mode; an unknown value falls back to Random (never a stale map)
  const mode = mapId === 'random' || MAP_IDS.includes(mapId) ? mapId : 'random';
  storage.setMapMode(mode);
  renderMenuView();
  if (engine && engine.mode !== 'race') {
    try {
      engine.loadMap(storage.manualMap() || (MAP_IDS.includes(storage.state.map) ? storage.state.map : 'savanna'));
      engine.showMenu(menuArgs());
    } catch (err) {
      console.warn('[map] switch failed', err);
    }
  }
}

function renderMenuView() {
  const car = currentCarSpec();
  renderMapCards();
  const active = mapPicker.refresh();
  setText($('hero-map-tag'), active ? active.tag : 'RANDOM ROUTE · MAP + WEATHER ROLLED EVERY RACE');
  setText($('menu-active-car'), car.name);
  const grid = $('menu-car-stats');
  const stats = [
    ['Speed', car.stats.speed],
    ['Handling', car.stats.handling],
    ['Drift', car.stats.drift],
    ['Nitro', car.stats.nitro],
  ];
  if (grid.children.length !== 4) {
    grid.innerHTML = stats.map(([label]) => `<div class="mini-stat"><span class="mini-stat-label">${label}</span><span class="mini-stat-value">--</span></div>`).join('');
  }
  Array.from(grid.children).forEach((cell, i) => {
    const v = cell.querySelector('.mini-stat-value');
    if (v) setText(v, stats[i][1]);
  });
  renderBotLevel();
}

function renderBotLevel() {
  const lv = getBotLevel(storage.state.botDifficulty);
  $$('#bot-level-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.bot === lv.id));
  const desc = $('bot-level-desc');
  if (desc) desc.textContent = lv.tag + ' — ' + lv.desc;
}

function applyCarLookLive(carId) {
  const spec = getCar(carId);
  const look = lookForCar(carId);
  if (carId === storage.state.selectedCar) {
    renderMenuView();
    if (engine && (engine.mode === 'menu' || engine.mode === 'garage')) {
      engine.menuCarSpec = spec;
      engine.menuLook = look;
      if (engine.mode === 'menu') engine._ensureAttractCar(true);
    }
  }
}

// =====================================================================
// Garage
// =====================================================================

/**
 * Cars shown in the garage "Collection" list: the six catalogue hero cars, followed by every
 * other car the player owns — whether bought in the Car Shop or unlocked from card packs.
 * (The shop sells the full roster, so the list has to come from ownedCars, not just CARS.)
 */
function garageListCars() {
  const out = CARS.slice();
  const seen = new Set(out.map((c) => c.id));
  // Newest purchase first for the roster cars
  for (let i = storage.state.ownedCars.length - 1; i >= 0; i--) {
    const id = storage.state.ownedCars[i];
    if (seen.has(id)) continue;
    const c = getCar(id);
    if (c && c.id === id) { seen.add(id); out.push(c); }
  }
  return out;
}

function renderGarage() {
  const list = $('garage-car-list');
  list.innerHTML = '';
  const garaged = garageListCars();
  for (const car of garaged) {
    const owned = storage.ownsCar(car.id);
    const isActive = storage.state.selectedCar === car.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `car-row${garageCarId === car.id ? ' selected' : ''}${isActive ? ' active-car' : ''}`;
    btn.innerHTML = `
      <div class="car-row-top">
        <span class="car-row-name">${car.name}</span>
        <span class="car-row-price${owned ? ' owned' : ''}">${owned ? (isActive ? 'Equipped' : 'Owned') : `${car.price.toLocaleString()} cr`}</span>
      </div>
      <span class="car-row-class">${car.carClass}${isActive ? ' · Active' : ''}</span>`;
    btn.addEventListener('click', () => {
      if (garageCarId === car.id) return;
      garageCarId = car.id;
      renderGarage();
      previewGarageCar();
    });
    list.appendChild(btn);
  }
  renderGarageDetail();
  renderProfileStrip();
}

function previewGarageCar() {
  const spec = getCar(garageCarId);
  if (engine) engine.updateGarageLook(spec, lookForCar(garageCarId));
}

/** Fit a paint (any valid hex, shop or custom) to the car being previewed in the garage. */
function applyPaint(hex) {
  storage.setCustomization(garageCarId, { paint: String(hex).toLowerCase() });
  renderGarageDetail();
  previewGarageCar();
  applyCarLookLive(garageCarId);
}

function normalizeHexInput(raw) {
  let h = String(raw || '').trim().toLowerCase();
  if (h && !h.startsWith('#')) h = '#' + h;
  return /^#[0-9a-f]{6}$/.test(h) ? h : null;
}

/** Save a free custom mixed colour to the garage palette and fit it. */
function applyCustomPaint(raw) {
  const hex = normalizeHexInput(raw);
  if (!hex) {
    showBanner('Custom paint needs a hex colour like #ff6a00', 1800);
    return;
  }
  storage.saveCustomPaint(hex);
  applyPaint(hex);
  showBanner('Custom paint ' + hex.toUpperCase() + ' fitted', 1500);
}

// Quick-swap garage camera angles (01 3/4 Front · 02 Rear Wing · 03 Hood · 04 Carbon Detail)
function syncGarageCamTabs() {
  const active = engine ? engine.garageShot : 0;
  $$('#garage-cam-tabs button').forEach((b) => b.classList.toggle('active', Number(b.dataset.shot) === active));
}

function selectGarageShot(index) {
  if (!engine) return;
  engine.setGarageAngle(index);
  syncGarageCamTabs();
}

function renderGarageDetail() {
  const car = getCar(garageCarId);
  const owned = storage.ownsCar(car.id);
  const isActive = storage.state.selectedCar === car.id;
  const look = lookForCar(car.id);

  setText($('garage-detail-name'), car.name);
  setText($('garage-detail-class'), `${car.carClass} — ${car.tagline}`);
  const price = $('garage-detail-price');
  price.textContent = owned ? (isActive ? 'Equipped' : 'Owned') : `${car.price.toLocaleString()} cr`;
  price.classList.toggle('owned', owned);

  // Stat rows
  const statsEl = $('garage-detail-stats');
  const rows = [
    ['Speed', car.stats.speed],
    ['Handling', car.stats.handling],
    ['Drift', car.stats.drift],
    ['Nitro', car.stats.nitro],
  ];
  statsEl.innerHTML = rows
    .map(([label, val]) => `<div class="stat-row"><span class="stat-row-label">${label}</span><div class="stat-track"><div class="stat-fill" style="width:${val}%"></div></div><span class="stat-val">${val}</span></div>`)
    .join('');

  // Paint shop: owned colours fit instantly, the rest are bought with credits
  const sw = $('paint-swatches');
  sw.innerHTML = '';
  for (const p of PAINTS) {
    const has = storage.ownsPaint(p.hex);
    const selected = look.paint.toLowerCase() === p.hex.toLowerCase();
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch swatch-shop' + (selected ? ' selected' : '') + (has ? '' : ' locked');
    b.dataset.paint = p.hex.toLowerCase();
    b.title = has ? p.name : p.name + ' — buy for ' + p.price.toLocaleString() + ' cr';
    const priceTxt = has ? (selected ? 'Fitted' : 'Owned') : p.price.toLocaleString() + ' cr';
    b.innerHTML = '<span class="swatch-chip" style="background:' + p.hex + '"></span><span class="swatch-meta"><span class="swatch-name">' + escapeHtml(p.name) + '</span><span class="swatch-price">' + priceTxt + '</span></span>';
    b.addEventListener('click', () => {
      if (!storage.ownsPaint(p.hex)) {
        const res = storage.buyPaint(p.hex, p.price);
        if (!res.ok) {
          showBanner('Not enough credits — ' + p.name + ' costs ' + p.price.toLocaleString() + ' cr', 2200);
          pushToast({ kind: 'warn', title: 'Not enough credits', text: p.name + ' costs ' + p.price.toLocaleString() + ' cr — win races to earn more.' });
          return;
        }
        showBanner(p.name + ' bought and fitted', 1900);
        pushToast({ kind: 'credits', title: p.name + ' purchased', text: '−' + p.price.toLocaleString() + ' cr · ' + storage.state.credits.toLocaleString() + ' cr remaining' });
        renderProfileStrip();
      }
      applyPaint(p.hex);
    });
    sw.appendChild(b);
  }

  // Saved custom paints (mixed by the player, free, shared across cars)
  const customWrap = $('custom-paint-swatches');
  if (customWrap) {
    customWrap.innerHTML = '';
    const customs = storage.state.customPaints || [];
    if (!customs.length) {
      customWrap.innerHTML = '<span class="section-hint">Mix a colour above and hit Apply — it is saved here for every car.</span>';
    } else {
      for (const hex of customs) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'swatch swatch-mini' + (look.paint.toLowerCase() === hex ? ' selected' : '');
        b.style.background = hex;
        b.dataset.customPaint = hex;
        b.title = 'Custom ' + hex.toUpperCase();
        b.addEventListener('click', () => applyPaint(hex));
        customWrap.appendChild(b);
      }
    }
  }
  const pickerEl = $('paint-custom-input');
  const hexEl = $('paint-hex-input');
  const curHex = look.paint.toLowerCase();
  if (pickerEl && /^#[0-9a-f]{6}$/.test(curHex)) pickerEl.value = curHex;
  if (hexEl && document.activeElement !== hexEl && /^#[0-9a-f]{6}$/.test(curHex)) hexEl.value = curHex;

  // Finish + spoiler tabs
  $$('#finish-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.finish === look.finish));
  $$('#spoiler-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.spoiler === look.spoiler));

  // Rim styles + tyre compounds (owned ones equip on click, locked ones show their price)
  const rimWrap = $('rim-tabs');
  rimWrap.innerHTML = '';
  for (const r of RIMS) {
    const ownedR = storage.ownsRim(r.id);
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.rim = r.id;
    b.className = `upgrade-tile${look.rims === r.id ? ' active' : ''}${ownedR ? '' : ' locked'}`;
    b.title = ownedR ? r.name : `${r.name} — ${r.price.toLocaleString()} cr`;
    b.innerHTML = `<span class="upgrade-swatch" style="background:#${(r.color >>> 0).toString(16).padStart(6, '0')}"></span><span class="upgrade-name">${r.name}</span><span class="upgrade-price">${ownedR ? (look.rims === r.id ? 'Equipped' : 'Owned') : `${r.price.toLocaleString()} cr`}</span>`;
    rimWrap.appendChild(b);
  }
  const tireWrap = $('tire-tabs');
  tireWrap.innerHTML = '';
  for (const t of TIRES) {
    const ownedT = storage.ownsTire(t.id);
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.tire = t.id;
    b.className = `upgrade-tile${look.tires === t.id ? ' active' : ''}${ownedT ? '' : ' locked'}`;
    b.title = ownedT ? `${t.name} — ${t.desc}` : `${t.name} — ${t.price.toLocaleString()} cr`;
    b.innerHTML = `<span class="upgrade-name">${t.name}</span><span class="upgrade-price">${ownedT ? (look.tires === t.id ? 'Equipped' : 'Owned') : `${t.price.toLocaleString()} cr`}</span>`;
    tireWrap.appendChild(b);
  }
  const td = $('tire-desc');
  if (td) {
    const curT = TIRES.find((t) => t.id === look.tires) || TIRES[0];
    const gripPct = Math.round((curT.grip - 1) * 100);
    td.textContent = `${curT.desc} Width ×${curT.width.toFixed(2)}, sidewall ×${curT.radius.toFixed(2)}${gripPct ? `, grip ${gripPct > 0 ? '+' : ''}${gripPct}%` : ''}.`;
  }

  // Action button
  const action = $('btn-garage-action');
  action.classList.remove('btn-ghost');
  action.classList.add('btn-primary');
  if (!owned) {
    action.textContent = `Buy — ${car.price.toLocaleString()} cr`;
    action.disabled = storage.state.credits < car.price;
  } else if (!isActive) {
    action.textContent = 'Equip car';
    action.disabled = false;
  } else {
    action.textContent = 'Equipped ✓';
    action.disabled = true;
  }
}

function handleGarageAction() {
  const car = getCar(garageCarId);
  if (!storage.ownsCar(car.id)) {
    const res = storage.buyCar(car.id);
    if (!res.ok) {
      showBanner('Not enough credits — win races to earn more', 2200);
      pushToast({ kind: 'warn', title: 'Not enough credits', text: `${car.name} costs ${car.price.toLocaleString()} cr — win races to earn more.` });
      return;
    }
    showBanner(`${car.name} purchased!`, 2000);
    pushToast({ kind: 'credits', title: `${car.name} purchased`, text: `−${car.price.toLocaleString()} cr · ${storage.state.credits.toLocaleString()} cr remaining` });
    renderGarage();
    renderProfileStrip();
  }
  if (storage.selectCar(car.id)) {
    showBanner(`${car.name} equipped`, 1800);
  }
  renderGarage();
  renderMenuView();
  previewGarageCar();
  renderOnlinePlayers(mp ? mp.getPlayers() : []);
}

// =====================================================================
// Horizon Pass
// =====================================================================

function announcePanelQuests(list) {
  for (const q of list || []) {
    pushToast({ kind: 'credits', icon: '★', title: `Quest complete: ${q.title}`, text: `Claim +${q.reward.toLocaleString()} cr · ${q.xp || 0} XP on the Quests page.`, ms: 4200 });
  }
}

// =====================================================================
// Settings → runtime effects (accessibility class, audio gains, engine sensitivity)
// =====================================================================
function applySettings(s) {
  if (!s) return;
  document.body.classList.toggle('epilepsy-safe', !!s.epilepsy);
  try {
    if (audio && typeof audio.setVolumes === 'function') {
      audio.setVolumes({ master: s.volumes.master, music: s.volumes.music, engine: s.volumes.engine, sfx: s.volumes.sfx, weather: s.volumes.weather });
    }
  } catch (err) { console.warn('[settings] audio apply failed', err); }
  if (engine) {
    engine.steerSensitivity = s.steerSens;
    engine.camSensitivity = s.camSens;
    try { if (typeof engine.applyQuality === 'function') engine.applyQuality(s.quality, s.qualityPreset); } catch (err) { console.warn('[settings] quality apply failed', err); }
  }
}

function announceQuests(list) {
  for (const q of list || []) {
    pushToast({ kind: 'credits', icon: '★', title: `Quest complete: ${q.name} (T${q.tier || 1})`, text: `${q.desc} — claim ${q.reward} cr on the Horizon Pass page, then the next tier begins.`, ms: 4200 });
  }
  if (list && list.length) renderQuests();
}

function renderQuests() {
  const wrap = $('quest-list');
  if (!wrap) return;
  const list = storage.questList();
  let ready = 0;
  let maxTier = 1;
  let parts = '';
  for (const q of list) {
    const p = Math.min(q.goal, q.p || 0);
    const pct = Math.round((p / q.goal) * 100);
    if (q.done) ready++;
    maxTier = Math.max(maxTier, q.tier);
    const action = q.done
      ? '<button type="button" class="quest-claim" data-quest="' + q.id + '">Claim ' + q.reward.toLocaleString() + ' cr → Tier ' + (q.tier + 1) + '</button>'
      : '<span class="quest-reward">Tier ' + q.tier + ' · ' + q.reward.toLocaleString() + ' cr</span>';
    parts += '<div class="quest-card' + (q.done ? ' done' : '') + '">' +
      '<div class="quest-info"><strong>' + escapeHtml(q.name) + ' <em class="quest-tier">Tier ' + q.tier + '</em></strong><span>' + escapeHtml(q.desc) + '</span></div>' +
      '<div class="quest-progress"><div class="quest-bar"><div class="quest-fill" style="width:' + pct + '%"></div></div><span class="quest-count">' + p + '/' + q.goal + '</span></div>' +
      action +
    '</div>';
  }
  wrap.innerHTML = parts;
  const sum = $('quest-summary');
  if (sum) sum.textContent = 'Highest tier ' + maxTier + ' · ' + ready + ' ready to claim · ' + (storage.state.questsClaimed || 0).toLocaleString() + ' claimed all-time · quests never end';
}

function renderPass() {
  renderQuests();
  const s = storage.state;
  const prog = storage.passTierProgress();
  const reached = storage.passTierReached();
  setText($('pass-level'), storage.passLevel());
  setText($('pass-xp-text'), `${prog.current} / ${prog.needed} XP`);
  $('pass-xp-fill').style.width = `${prog.pct}%`;

  const premStatus = $('pass-premium-status');
  const premBtn = $('btn-pass-premium');
  if (s.premiumUnlocked) {
    premStatus.textContent = 'Premium unlocked';
    premStatus.classList.add('unlocked');
    premBtn.textContent = 'Premium active';
    premBtn.disabled = true;
  } else {
    premStatus.textContent = `Premium locked · Tier ${reached}/${PASS_TIERS.length} reached`;
    premStatus.classList.remove('unlocked');
    premBtn.textContent = 'Unlock Premium Pass';
    premBtn.disabled = false;
  }

  $$('#pass-track-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.track === passTrack));

  const wrap = $('pass-tiers');
  wrap.innerHTML = '';
  for (const tier of PASS_TIERS) {
    const reward = passTrack === 'premium' ? tier.premiumReward : tier.freeReward;
    const claimed = storage.isTierClaimed(passTrack, tier.tier);
    const canClaim = storage.canClaimTier(passTrack, tier.tier);
    const unlockedByTier = reached >= tier.tier;
    const blockPremium = passTrack === 'premium' && !s.premiumUnlocked;

    const card = document.createElement('div');
    card.className = `tier-card${passTrack === 'premium' ? ' premium-tier' : ''}${claimed ? ' claimed' : ''}${canClaim ? ' claimable' : ''}`;
    card.dataset.tier = tier.tier;

    const swatch = reward.type === 'paint'
      ? `<div class="tier-reward-swatch" style="background:${reward.paint}"></div>`
      : reward.type === 'car'
        ? `<div class="tier-reward-swatch" style="background:linear-gradient(90deg,#ff9f1c,#22d3ee)"></div>`
        : reward.type === 'rims'
          ? `<div class="tier-reward-swatch" style="background:linear-gradient(90deg,#d9a441,#94a3b8)"></div>`
          : `<div class="tier-reward-swatch" style="background:linear-gradient(90deg,#facc15,#16a34a)"></div>`;

    const typeLabel = { credits: 'Credits', paint: 'Paint', car: 'Vehicle unlock', rims: 'Rim style' }[reward.type] || 'Reward';
    let btnLabel = 'Locked';
    let btnDisabled = true;
    let btnReady = false;
    if (claimed) btnLabel = 'Claimed ✓';
    else if (blockPremium) btnLabel = 'Premium locked';
    else if (canClaim) { btnLabel = 'Claim reward'; btnDisabled = false; btnReady = true; }
    else btnLabel = unlockedByTier ? 'Claim' : `Reach tier ${tier.tier}`;

    card.innerHTML = `
      <div class="tier-head"><span class="tier-num">TIER ${tier.tier}</span><span>${tier.xpRequired.toLocaleString()} XP</span></div>
      ${swatch}
      <div class="tier-reward-name">${reward.name}</div>
      <div class="tier-reward-type">${typeLabel}</div>
      <button type="button" class="tier-btn${btnReady ? ' ready' : ''}" ${btnDisabled ? 'disabled' : ''}>${btnLabel}</button>`;

    const btn = card.querySelector('.tier-btn');
    btn.addEventListener('click', () => {
      const res = storage.claimTier(passTrack, tier.tier);
      if (res.ok) {
        showBanner(`Tier ${tier.tier}: ${res.message}`, 2400);
        pushToast({
          kind: 'tier',
          icon: `T${tier.tier}`,
          title: `Horizon Pass tier ${tier.tier} claimed`,
          text: `${passTrack === 'premium' ? 'Premium' : 'Free'} track · ${res.message}`,
        });
        renderPass();
        renderProfileStrip();
        renderGarage();
      } else {
        showBanner(res.message, 2000);
      }
    });
    wrap.appendChild(card);
  }
}

// =====================================================================
// Online panel
// =====================================================================

function onlineProfile() {
  const car = currentCarSpec();
  const look = lookForCar(car.id);
  return { style: car.modelStyle, paint: look.paint, mapId: storage.manualMap() || (MAP_IDS.includes(storage.state.map) ? storage.state.map : 'savanna') };
}

function setOnlineStatus(text, kind = '') {
  const el = $('online-status');
  if (!el) return;
  el.textContent = text;
  el.className = `online-status${kind === 'ok' ? ' ok' : kind === 'err' || kind === 'warn' ? ' err' : ''}`;
}

function renderOnlinePlayers(players) {
  const wrap = $('online-players');
  if (!wrap) return;
  wrap.innerHTML = '';
  for (const p of players) {
    const pill = document.createElement('div');
    pill.className = 'online-player-pill';
    pill.innerHTML = `<span class="pill-dot" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${p.paint || '#22d3ee'}"></span><span>${escapeHtml(p.name)}${p.local ? ' (you)' : ''}${p.host ? ' · host' : ''}</span>`;
    wrap.appendChild(pill);
  }
  const badge = $('hud-session-badge');
  if (badge && engine && engine.mode === 'race') {
    const online = !!(mp && mp.roomCode);
    badge.textContent = online ? `ONLINE · ${mp.roomCode}` : 'SOLO';
    badge.classList.toggle('online', online);
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function resetOnlineBox() {
  $('room-code-box').classList.add('hidden');
  setText($('room-code-value'), '----');
}

// =====================================================================
// HUD (minimap, tachometer, telemetry)
// =====================================================================

function buildMinimap() {
  if (!engine || !engine.map) return;
  const map = engine.map;
  const samples = map.samples;
  const N = samples.length;
  // Secret shortcuts stay hidden on the minimap until the driver actually enters one
  const raceScs = engine.race && engine.race.shortcuts ? engine.race.shortcuts : [];
  const scs = raceScs.filter((sc) => sc && sc.revealed && sc.samples && sc.samples.length > 1);
  // Bounds cover the main road AND every shortcut branch, so neither can be clipped by the circle
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const grow = (x, z) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };
  for (const s of samples) grow(s.pos.x, s.pos.z);
  for (const sc of scs) for (const s of sc.samples) grow(s.pos.x, s.pos.z);
  const pad = 24;
  const size = 220 - pad * 2;
  const span = Math.max(maxX - minX, maxZ - minZ) || 1;
  const scale = size / span;
  const offX = (220 - (maxX - minX) * scale) / 2;
  const offZ = (220 - (maxZ - minZ) * scale) / 2;
  // One shared world → SVG projection for the track, branches and every car dot
  const project = (x, z) => ({
    x: (x - minX) * scale + offX,
    y: (z - minZ) * scale + offZ,
  });
  const toPath = (list, close) => {
    let d = '';
    for (let i = 0; i < list.length; i++) {
      const q = project(list[i].pos.x, list[i].pos.z);
      d += `${i === 0 ? 'M' : ' L'} ${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
    }
    return close ? `${d} Z` : d;
  };
  // Main loop (closed) + each shortcut branch (open fork → rejoin polyline) in the same path data
  let d = toPath(samples, true);
  for (const sc of scs) d += ` ${toPath(sc.samples, false)}`;
  $('mm-track-base').setAttribute('d', d);
  $('mm-gps-line').setAttribute('d', d);
  setText($('minimap-label'), engine.map.shortName);
  minimap = { project, N, shortcuts: scs.length };
}

function buildTachTicks() {
  const g = $('tach-ticks');
  if (!g) return;
  g.innerHTML = '';
  const ns = 'http://www.w3.org/2000/svg';
  for (let i = 0; i <= 10; i++) {
    const frac = i / 10;
    const rot = (-120 + 240 * frac) * (Math.PI / 180);
    const angle = -Math.PI / 2 + rot;
    const major = i % 2 === 0;
    const r0 = major ? 76 : 81;
    const r1 = 90;
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', (110 + Math.cos(angle) * r0).toFixed(1));
    line.setAttribute('y1', (110 + Math.sin(angle) * r0).toFixed(1));
    line.setAttribute('x2', (110 + Math.cos(angle) * r1).toFixed(1));
    line.setAttribute('y2', (110 + Math.sin(angle) * r1).toFixed(1));
    line.setAttribute('stroke-width', major ? '2.6' : '1.4');
    if (frac > 0.84) line.setAttribute('stroke', 'rgba(255,90,70,0.9)');
    g.appendChild(line);
  }
  const tachArc = $('tach-arc');
  const nitroArc = $('nitro-arc');
  try {
    if (tachArc && tachArc.getTotalLength) {
      const l = tachArc.getTotalLength();
      if (l > 10) tachLen = l;
    }
    if (nitroArc && nitroArc.getTotalLength) {
      const l = nitroArc.getTotalLength();
      if (l > 10) nitroLen = l;
    }
  } catch { /* keep fallbacks */ }
}

const boostUi = { state: '', pct: '', chipFree: null, chipOver: null, boosting: null };

/** Bottom-centre turbo gauge: nitro tank fill + boost pressure (spool) overlay + state label. */
function updateBoostGauge(hud) {
  const gauge = $('boost-gauge');
  if (!gauge) return;
  const nitro = Math.max(0, Math.min(1, hud.nitro || 0));
  const spool = Math.max(0, Math.min(1, hud.spool || 0));
  const bar = Math.max(0, hud.boostBar || 0); // real gauge pressure from the turbo model
  const overT = hud.overcharge || 0;
  const freeT = hud.freeBoost || 0;
  const fill = $('boost-fill');
  if (fill) fill.style.width = `${(nitro * 100).toFixed(1)}%`;
  const spoolEl = $('boost-spool');
  if (spoolEl) {
    spoolEl.style.width = `${(spool * 100).toFixed(1)}%`;
    spoolEl.style.opacity = spool > 0.01 ? '1' : '0';
  }
  let state = 'READY', cls = 'ready';
  if (overT > 0) { state = `OVERCHARGE ${overT.toFixed(1)}s`; cls = 'over'; }
  else if (hud.boosting) { state = `${spool > 0.92 ? 'BOOST' : 'SPOOL'} ${bar.toFixed(1)} bar`; cls = 'active'; }
  else if (bar > 0.12) { state = `BLOW-OFF ${bar.toFixed(1)} bar`; cls = 'active'; }
  else if (freeT > 0) { state = `FREE BOOST ${freeT.toFixed(1)}s`; cls = 'free'; }
  else if (nitro < 0.05) { state = 'EMPTY'; cls = 'empty'; }
  if (gauge.dataset.state !== cls) gauge.dataset.state = cls;
  const stateEl = $('boost-state');
  if (stateEl && boostUi.state !== state) { boostUi.state = state; stateEl.textContent = state; }
  const pct = `${Math.round(nitro * 100)}%`;
  const pctEl = $('boost-pct');
  if (pctEl && boostUi.pct !== pct) { boostUi.pct = pct; pctEl.textContent = pct; }
  const boosting = !!hud.boosting;
  if (boostUi.boosting !== boosting) { boostUi.boosting = boosting; gauge.classList.toggle('boosting', boosting); }
  const chipFree = $('boost-chip-free'), chipOver = $('boost-chip-over');
  if (chipFree) chipFree.classList.toggle('on', freeT > 0 && overT <= 0);
  if (chipOver) chipOver.classList.toggle('on', overT > 0);
}

function updateTach(hud) {
  const rpm = Math.max(0, Math.min(1, hud.rpm));
  const needle = $('tach-needle');
  if (needle) needle.setAttribute('transform', `rotate(${(-120 + 240 * rpm).toFixed(1)} 110 110)`);
  const arc = $('tach-arc');
  if (arc) arc.setAttribute('stroke-dasharray', `${(tachLen * rpm).toFixed(1)} 999`);
  const nArc = $('nitro-arc');
  if (nArc) nArc.setAttribute('stroke-dasharray', `${(nitroLen * Math.max(0, Math.min(1, hud.nitro))).toFixed(1)} 999`);
  const spd = Math.round(hud.speedKmh);
  if (spd !== lastSpeed) {
    lastSpeed = spd;
    setText($('hud-speed'), spd);
  }
  if (hud.gear !== lastGear) {
    lastGear = hud.gear;
    setText($('hud-gear'), hud.gear);
  }
}

function updateMinimapDots(hud) {
  if (!minimap || !engine || !engine.race) return;
  const { project, N } = minimap;
  const race = engine.race;
  const p = race.player;
  const samples = engine.map.samples;
  // Player dot: the car's actual world position (main road or shortcut lane), projected with the
  // same transform as the track — not a rounded sample index.
  const gp = p.car.group.position;
  let me = project(gp.x, gp.z);
  if (!Number.isFinite(me.x) || !Number.isFinite(me.y)) {
    const si = samples[((p.sampleIdx % N) + N) % N];
    me = project(si.pos.x, si.pos.z);
  }
  $('mm-player').setAttribute('transform', `translate(${(me.x - 110).toFixed(1)} ${(me.y - 110).toFixed(1)})`);
  // Rival dots: the actual positions of every AI car and remote peer currently rendered on this route
  const g = $('mm-rivals');
  const entries = [];
  for (const r of race.rivals) {
    const q = r.car && r.car.group ? r.car.group.position : null;
    if (q && Number.isFinite(q.x) && Number.isFinite(q.z)) entries.push(project(q.x, q.z));
  }
  for (const [, r] of engine.remotePlayers) {
    if (!r.target || !r.visual || r.visual.group.visible === false) continue;
    const q = r.visual.group.position;
    if (Number.isFinite(q.x) && Number.isFinite(q.z)) entries.push(project(q.x, q.z));
  }
  while (g.children.length < entries.length) {
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('r', '4');
    c.setAttribute('fill', '#ff5d5d');
    c.setAttribute('stroke', '#1a0505');
    c.setAttribute('stroke-width', '1.5');
    g.appendChild(c);
  }
  for (let i = 0; i < g.children.length; i++) {
    const el = g.children[i];
    if (i < entries.length) {
      const pt = entries[i];
      el.setAttribute('cx', pt.x.toFixed(1));
      el.setAttribute('cy', pt.y.toFixed(1));
      el.style.display = '';
    } else {
      el.style.display = 'none';
    }
  }
}

// Route warning banner (WRONG WAY / OFF TRACK + breach countdown). The HUD DOM is only touched
// when the state or the countdown text actually changes, so this stays cheap every frame.
let routeWarnKey = '';
let routeWarnSub = '';
function updateRouteWarning(state, offLeft = 0, missedLeft = 0) {
  const el = $('hud-warning');
  if (!el) return;
  const key = state || '';
  if (!key) {
    if (routeWarnKey !== '' || routeWarnSub !== '') {
      routeWarnKey = '';
      routeWarnSub = '';
      el.classList.add('hidden');
    }
    return;
  }
  if (key !== routeWarnKey) {
    routeWarnKey = key;
    routeWarnSub = '';
    const off = key === 'off';
    setText($('hud-warning-title'), off ? 'OFF TRACK' : key === 'gate' ? 'MISSED CHECKPOINT' : 'WRONG WAY');
    el.classList.toggle('hud-warning-off', off);
    el.classList.remove('hidden');
  }
  // Off-track: live countdown of the barrier-breach grace (3.0 s → 0.0 s); a missed checkpoint has
  // its own, longer countdown (going back through the gate resets it — reversing pauses it)
  const sub = key === 'off'
    ? (offLeft > 0 ? `Off the road — back in ${offLeft.toFixed(1)}s` : 'Return to the road')
    : key === 'gate'
      ? `Go back through the checkpoint — ${Math.max(0, missedLeft).toFixed(1)}s`
      : 'Turn around and follow the road';
  if (sub !== routeWarnSub) {
    routeWarnSub = sub;
    setText($('hud-warning-sub'), sub);
  }
}

function updateHud(hud, dt) {
  const pct = Math.max(0, Math.min(100, hud.progressPct));
  setText($('hud-progress-pct'), `${Math.floor(pct)}%`);
  $('hud-progress-bar').style.width = `${pct}%`;
  $('hud-progress-rival').style.left = `${Math.max(0, Math.min(100, hud.leaderPct))}%`;
  setText($('hud-time'), formatTime(hud.time));
  setText($('hud-pos'), `${hud.position}/${hud.total}`);
  setText($('hud-lap'), `Lap ${hud.lap}/${hud.laps}`);

  // Weather + live time of day (the day/night cycle keeps running during the race)
  const wChip = $('hud-weather-chip');
  if (wChip && hud.weatherShort) {
    const txt = `${hud.dark ? '☾' : '☀'} ${hud.tod ? `${hud.tod} ${hud.todLabel} · ` : ''}${hud.weatherShort}`;
    if (wChip.textContent !== txt) wChip.textContent = txt;
  }

  updateTach(hud);
  updateBoostGauge(hud);

  const chip = $('hud-drift-chip');
  chip.classList.toggle('active', !!hud.drifting);
  setText($('hud-drift-angle'), `${Math.round(hud.driftAngle)}°`);
  setText($('hud-drift-score'), `+${hud.driftXp} XP`);
  const wetChip = $('hud-wet-chip');
  if (wetChip) wetChip.classList.toggle('hidden', (hud.wet || 0) < 0.25);
  updateRouteWarning(hud.wrongWay, hud.offRoadLeft, hud.missedLeft || 0);

  // Damage bar (0 = wrecked, 100 = pristine)
  const maxHp = hud.maxHealth || 100;
  const hp = Math.max(0, Math.min(maxHp, hud.health == null ? maxHp : hud.health));
  const hpPct = (hp / maxHp) * 100;
  const fill = $('hud-damage-fill');
  if (fill) {
    fill.style.width = `${hpPct}%`;
    fill.className = `hud-damage-fill${hpPct <= 25 ? ' danger' : hpPct <= 55 ? ' warn' : ''}`;
  }
  const dmg = $('hud-damage');
  if (dmg) dmg.classList.toggle('danger', hpPct <= 25);
  if (!hud.counting && !hud.wrecked) hideCountdown();

  // Speedlines overlay while boosting / at very high speed
  const fx = ui.speedlines;
  const active = hud.boosting || hud.speedRatio > 0.86;
  fx.classList.toggle('active', active);
  fx.style.opacity = active ? String(Math.min(1, 0.35 + Math.max(0, hud.speedRatio - 0.7) * 1.6 + (hud.boosting ? 0.3 : 0))) : '0';

  // Minimap dots at ~20 Hz
  const now = performance.now();
  if (now - lastGeomUpdate > 45) {
    lastGeomUpdate = now;
    updateMinimapDots(hud);
  }
}

// =====================================================================
// Race lifecycle
// =====================================================================

let wreckTimer = 0;
let goTimer = 0;
let lastRaceMap = null;
let activeWeather = null; // { id } — weather of the current race (kept for wreck restarts)
let hostPick = null; // online host's chosen map + weather, shared in the lobby
let onlineStartOpts = null; // map/weather broadcast by the host when the lobby goes racing

function getHostPick() {
  if (!hostPick || !MAP_IDS.includes(hostPick.mapId)) {
    hostPick = { mapId: MAP_IDS[Math.floor(Math.random() * MAP_IDS.length)], weather: pickWeather() };
  }
  return hostPick;
}

function hideCountdown() {
  const el = $('hud-countdown');
  if (el) el.classList.add('hidden');
}

function launchRace(opts = {}) {
  if (!engine) return;
  const carSpec = currentCarSpec();
  const look = lookForCar(carSpec.id);
  const online = pendingOnlineStart && mp && mp.roomCode;
  pendingOnlineStart = false;
  const o = { ...(online && onlineStartOpts ? onlineStartOpts : {}), ...opts };
  onlineStartOpts = null;
  clearTimeout(wreckTimer);
  wreckTimer = 0;
  clearTimeout(goTimer);
  goTimer = 0;
  hideCountdown();

  // Route: online start opts / dev override first, then an explicit manual pick, else Random.
  // A stale manual selection can never override Random because mapMode is the single source of truth.
  let mapId = o.mapId || devForce.mapId;
  if (!MAP_IDS.includes(mapId)) {
    const manual = storage.manualMap();
    if (manual) mapId = manual;
    else {
      const pool = MAP_IDS.filter((m) => m !== lastRaceMap);
      mapId = pool[Math.floor(Math.random() * pool.length)] || MAP_IDS[0];
    }
  }
  lastRaceMap = mapId;
  try { storage.state.map = mapId; } catch { /* storage protects itself */ }
  // Generated routes carry a per-biome weather pool (rain in the neon city, dust in the dunes,
  // fog on alpine passes…); handcrafted maps keep the global weather pick.
  const weatherId = o.weather || devForce.weather || pickMapWeather(mapId, activeWeather ? activeWeather.id : null) || pickWeather(activeWeather ? activeWeather.id : null);
  const botDifficulty = effectiveBotLevel();
  const botLevel = getBotLevel(botDifficulty);
  activeWeather = { id: weatherId };
  activeRace = { online, mapId, weather: weatherId, botDifficulty };
  raceStats = { crashes: 0, shortcuts: 0, nitro: 0 };
  if (mp && mp.isHost) hostPick = { mapId, weather: weatherId };

  hideOverlay();
  engine.startRace({
    mapId,
    carSpec,
    look,
    name: storage.state.name,
    online,
    laps: 2,
    weather: weatherId,
    botDifficulty,
    countdown: 3, // car showcase orbit, then 3-2-1-GO
  });
  engine.setInputState(keys, touch);
  engine.setCameraMode(storage.state.cameraMode || 0);

  // HUD setup
  ui.hud.classList.remove('hidden');
  $('touch-controls').classList.toggle('hidden', !isTouchDevice());
  setText($('hud-map-name'), engine.map.name);
  setText($('hud-map-chip'), engine.map.shortName);
  const w = engine.race.weather || { name: 'Clear', short: 'Clear' };
  const wChip = $('hud-weather-chip');
  if (wChip) {
    wChip.textContent = `${w.short} · ${w.name}`;
    wChip.classList.remove('hidden');
  }
  const dmg = $('hud-damage');
  if (dmg) dmg.classList.remove('hidden');
  const badge = $('hud-session-badge');
  badge.textContent = online ? `ONLINE · ${mp.roomCode}` : 'SOLO';
  badge.classList.toggle('online', !!online);
  bestTimeLabel = formatTime(storage.state.bestTimes[mapId]);
  setText($('hud-best'), bestTimeLabel);
  lastGear = '';
  lastSpeed = -1;
  buildMinimap();
  resetInputState();

  // Session start feedback
  showBanner(`${online ? `Online race · room ${mp.roomCode} · ` : ''}${engine.map.name} · ${w.name} · ${botLevel.name} bots`, 2600);
  if (audio) {
    try {
      audio.unlock();
      audio.setEnabled(storage.state.soundOn);
    } catch { /* silent race if audio is blocked */ }
  }
}

function leaveRace() {
  endFreeLook();
  ui.hud.classList.add('hidden');
  $('touch-controls').classList.add('hidden');
  ui.speedlines.classList.remove('active');
  ui.speedlines.style.opacity = '0';
  hideOverlay();
  clearTimeout(wreckTimer);
  wreckTimer = 0;
  clearTimeout(goTimer);
  goTimer = 0;
  hideCountdown();
  activeRace = null;
  lobbyReady = false;
  engine.paused = false;
  resetInputState();
}

function resetInputState() {
  for (const k of Object.keys(keys)) keys[k] = false;
  for (const k of Object.keys(touch)) touch[k] = false;
  if (engine) engine.setInputState(keys, touch);
}

function togglePause(force) {
  if (!engine || engine.mode !== 'race' || !engine.race) return;
  const finished = engine.race.player.finished;
  if (finished) {
    // During the finish cinematic the pause button / Esc skips straight to the results
    if (overlayMode === 'cine') skipFinishCine();
    return;
  }
  const next = typeof force === 'boolean' ? force : !engine.paused;
  if (next) endFreeLook();
  engine.paused = next;
  if (next) {
    overlayMode = 'pause';
    hideFilmBox(); // the pause panel is not the results panel
    $('pause-overlay').classList.remove('hidden');
    $('pause-overlay').querySelector('.tiny-label').textContent = 'Session paused';
    $('pause-overlay').querySelector('.panel-title').textContent = 'Paused';
    $('btn-resume').classList.remove('hidden');
    $('btn-resume').textContent = 'Resume race';
    $('btn-restart').textContent = 'Restart session';
    const p = engine.race.player;
    const pct = Math.max(0, Math.min(100, (p.raceDist / engine.race.totalDist) * 100));
    $('pause-summary').innerHTML = `Route: <strong>${engine.map.name}</strong><br/>Progress: <strong>${Math.floor(pct)}%</strong> · Lap <strong>${Math.min(engine.race.laps, p.lap + 1)}/${engine.race.laps}</strong><br/>Drift XP this race: <strong>+${Math.round(p.driftXp)} XP</strong><br/>Nitro: <strong>${Math.round(p.nitro * 100)}%</strong>`;
  } else {
    hideOverlay();
  }
}

// ---------- race film (the heli-cam clip that is shown when a race ends) ----------
let filmPending = null; // clip that finished recording before the results panel was ready

/** Clear the film from the results panel (stops playback, drops the source, hides the box). */
function hideFilmBox() {
  filmPending = null;
  const box = $('film-box');
  const vid = $('results-film');
  if (vid) {
    try { vid.pause(); } catch { /* ignore */ }
    vid.removeAttribute('src');
    try { vid.load(); } catch { /* ignore */ }
  }
  const dl = $('btn-film-download');
  if (dl) dl.setAttribute('href', '#');
  if (box) box.classList.add('hidden');
}

/** Put a finished race clip on the results panel: player + download link. */
function showFilm(info) {
  const box = $('film-box');
  const vid = $('results-film');
  if (!box || !vid || !info || !info.url) return;
  filmPending = null;
  vid.src = info.url;
  try { vid.load(); } catch { /* ignore */ }
  const dl = $('btn-film-download');
  if (dl) {
    dl.href = info.url;
    dl.setAttribute('download', info.filename || 'horizon-race-film.webm');
  }
  const meta = $('film-info');
  if (meta) {
    const secs = info.seconds ? `${Number(info.seconds).toFixed(1)} s` : '';
    const size = info.sizeMB ? `${info.sizeMB} MB` : '';
    meta.textContent = [secs, size, info.ext ? String(info.ext).toUpperCase() : ''].filter(Boolean).join(' · ');
  }
  box.classList.remove('hidden');
}

// ---------- finish presentation: cinematic banner, then the podium on the results panel ----------
let finishCineTimer = 0;
let finishCineRes = null;   // result waiting for the cinematic to play out
let finishCineRace = null;  // engine.race the cinematic belongs to (guards against restarts)

function hidePodium() {
  const pod = $('finish-podium');
  if (pod) { pod.classList.add('hidden'); pod.innerHTML = ''; }
}

/** Stop the finish cinematic (timer + banner) without touching the results panel. */
function cancelFinishCine() {
  if (finishCineTimer) { clearTimeout(finishCineTimer); finishCineTimer = 0; }
  finishCineRes = null;
  finishCineRace = null;
  const el = $('finish-cine');
  if (el) { el.classList.add('hidden'); el.innerHTML = ''; }
}

/** Big result banner shown over the multi-angle finish camera cut. */
function showFinishCineBanner(res) {
  const el = $('finish-cine');
  if (!el) return;
  const cls = res.pos <= 3 ? `pos-${res.pos}` : 'pos-out';
  const medal = res.pos === 1 ? '🏆' : res.pos === 2 ? '🥈' : res.pos === 3 ? '🥉' : '🏁';
  const label = res.pos === 1 ? 'Victory' : res.pos <= 3 ? 'Podium finish' : 'Race finish';
  let carName = '';
  try { carName = getCar(storage.state.selectedCar).name; } catch { /* catalogue fallback */ }
  el.className = `finish-cine ${cls}`;
  el.innerHTML =
    `<div class="fc-pos">P${res.pos}<small>/ ${res.total}</small></div>` +
    `<div class="fc-label">${medal} ${label}</div>` +
    `<div class="fc-sub">${carName ? `<b>${escapeHtml(carName)}</b><span class="fc-sep"></span>` : ''}<span class="fc-time">${formatTime(res.time)}</span></div>` +
    `<div class="fc-skip">Esc / Pause · skip to results</div>`;
}

/**
 * Race finished → start the engine's multi-angle finish camera and show the result banner.
 * When the cut sequence is over (or skipped) the results panel opens via handleFinish.
 */
function startFinishCine(res) {
  endFreeLook();
  resetInputState();
  overlayMode = 'cine';
  cancelFinishCine();
  hidePodium();
  finishCineRes = res;
  finishCineRace = engine ? engine.race : null;
  if (engine && engine.startFinishCine) engine.startFinishCine();
  showFinishCineBanner(res);
  finishCineTimer = setTimeout(() => {
    finishCineTimer = 0;
    if (overlayMode !== 'cine' || finishCineRes !== res) return;
    if (engine && engine.race !== finishCineRace) { cancelFinishCine(); return; }
    handleFinish(res);
  }, Math.round(FINISH_CINE_SECONDS * 1000));
}

/** Skip the rest of the finish cinematic and open the results panel right away. */
function skipFinishCine() {
  if (overlayMode !== 'cine' || !finishCineRes) return;
  const res = finishCineRes;
  cancelFinishCine();
  handleFinish(res);
}

/** Three-step podium on the results panel; the player's step is highlighted. */
function renderPodium(res) {
  const pod = $('finish-podium');
  if (!pod) return;
  const steps = [
    { rank: 1, cls: 'p1', medal: '🥇' },
    { rank: 2, cls: 'p2', medal: '🥈' },
    { rank: 3, cls: 'p3', medal: '🥉' },
  ];
  const onPodium = res.pos >= 1 && res.pos <= 3;
  let html = '';
  for (const s of steps) {
    const isYou = onPodium && res.pos === s.rank;
    html += `<div class="fp-step ${s.cls}${isYou ? ' you' : ''}">` +
      `<span class="fp-who">${isYou ? 'You' : 'Rival'}</span>` +
      `<div class="fp-block"><span class="fp-medal">${s.medal}</span><span class="fp-rank">P${s.rank}</span>` +
      `<span class="fp-time">${isYou ? formatTime(res.time) : '—'}</span></div></div>`;
  }
  if (!onPodium) html += `<div class="fp-note">You finished P${res.pos} — just off the podium.</div>`;
  pod.innerHTML = html;
  pod.classList.remove('hidden');
}

function hideOverlay() {
  $('pause-overlay').classList.add('hidden');
  hideFilmBox();
  hidePodium();
  cancelFinishCine();
  overlayMode = null;
}

function handleFinish(res) {
  endFreeLook();
  cancelFinishCine();
  hidePodium();
  overlayMode = 'finish';
  engine.paused = true;
  resetInputState();

  hideFilmBox(); // stale clip from the previous race; the new film arrives via the 'film' event
  const prevBest = storage.state.bestTimes[res.mapId];
  const newBest = storage.setBestTime(res.mapId, res.time);
  announceQuests(storage.addQuest('races', 1));
  renderQuests();
  announcePanelQuests(panels ? panels.trackRace(res, raceStats) : []);
  const xpGain = res.xp;
  const creditGain = res.credits;
  storage.addCredits(creditGain);
  const passRes = storage.addPassXp(xpGain);
  renderProfileStrip();
  renderPass();
  renderGarage();

  const overlay = $('pause-overlay');
  overlay.classList.remove('hidden');
  overlay.querySelector('.tiny-label').textContent = res.online ? 'Online race complete' : 'Race complete';
  overlay.querySelector('.panel-title').textContent = res.pos === 1 ? 'P1 — Victory!' : res.pos <= 3 ? `P${res.pos} — Podium!` : `Finished P${res.pos}`;
  renderPodium(res);
  $('btn-resume').classList.add('hidden');
  $('btn-restart').textContent = 'Race again';
  const tierMsg = passRes.tiersGained > 0 ? `<br/>Horizon Pass: <strong>+${passRes.tiersGained} tier${passRes.tiersGained > 1 ? 's' : ''}</strong> reached — claim rewards!` : '';
  // Non-blocking toasts (do not cover the results overlay; they stack top-right and auto-dismiss)
  pushToast({ kind: 'credits', title: `+${creditGain.toLocaleString()} credits`, text: `P${res.pos} finish on ${engine.map ? engine.map.name : res.mapId}${res.driftXp ? ` · drift bonus +${Math.round(res.driftXp)} XP` : ''}` });
  pushToast({ kind: 'xp', title: `+${xpGain.toLocaleString()} Horizon Pass XP`, text: `Pass level ${storage.passLevel()} · ${storage.passTierProgress().current} / ${storage.passTierProgress().needed} XP`, ms: 4200 });
  if (passRes.tiersGained > 0) {
    pushToast({ kind: 'tier', title: `Tier ${passRes.tierReached} reached`, text: `${passRes.tiersGained > 1 ? `${passRes.tiersGained} new tiers` : 'A new reward'} ready to claim in Horizon Pass.`, ms: 4800 });
  }
  if (newBest) {
    pushToast({ kind: 'xp', icon: 'PB', title: 'New personal best', text: formatTime(res.time), ms: 4200 });
  }
  $('pause-summary').innerHTML =
    `Position: <strong>P${res.pos} / ${res.total}</strong> · Time: <strong>${formatTime(res.time)}</strong>${newBest ? ' · <strong>New best!</strong>' : ` (best ${formatTime(prevBest)})`}<br/>` +
    `Drift XP: <strong>+${res.driftXp} XP</strong><br/>` +
    `Horizon Pass: <strong>+${xpGain.toLocaleString()} XP</strong><br/>` +
    `Credits: <strong>+${creditGain.toLocaleString()}</strong>${tierMsg}`;
  if (filmPending) showFilm(filmPending); // clip already finalised before the panel opened
  if (audio) audio.playSplash(0.6);
}

let lastCrashToastAt = 0;
let crashFlashTimer = 0;
function flashCrash(intensity) {
  const el = $('crash-flash');
  if (!el) return;
  el.style.opacity = String(Math.min(0.85, 0.25 + intensity * 0.6));
  el.classList.add('active');
  clearTimeout(crashFlashTimer);
  crashFlashTimer = setTimeout(() => {
    el.classList.remove('active');
    el.style.opacity = '0';
  }, 140 + intensity * 180);
}

const PICKUP_UI = {
  yellow: { icon: '⚡', banner: 'NITRO FUEL' },
  blue: { icon: '🔵', banner: 'FREE BOOST' },
  purple: { icon: '🟣', banner: 'OVERCHARGE' },
};

function handleEvent(ev) {
  if (!ev) return;
  if (ev.type === 'crash') {
    raceStats.crashes += 1;
    const intensity = Math.max(0.1, Math.min(1, ev.intensity || 0.3));
    if (audio) audio.playCrash(intensity);
    flashCrash(intensity);
    if (navigator.vibrate) { try { navigator.vibrate(Math.round(30 + intensity * 70)); } catch { /* unsupported */ } }
    const now = performance.now();
    if (now - lastCrashToastAt > 1400 && intensity > 0.22) {
      lastCrashToastAt = now;
      const who = ev.cause === 'wall' ? 'Guardrail hit!' : ev.other ? `Collision with ${ev.other}!` : 'Car contact!';
      const tail = intensity > 0.65 ? 'Heavy damage — ease off the throttle.' : 'Watch your line.';
      pushToast({ kind: 'warn', icon: '💥', title: who, text: tail, ms: 1800 });
    }
  } else if (ev.type === 'wall') {
    if (audio) audio.playSplash(Math.min(1, 0.35 + ev.intensity));
  } else if (ev.type === 'terrainHit') {
    // Solid hillside: a short scrape, no crash, no damage
    if (audio) audio.playSplash(Math.min(0.8, 0.2 + ev.speed * 0.012));
    if (navigator.vibrate) { try { navigator.vibrate(25); } catch { /* unsupported */ } }
  } else if (ev.type === 'obstacleHit') {
    // Solid off-road scenery (tree, boulder, building): thud, brief shake — never damage
    if (audio) audio.playSplash(Math.min(0.85, 0.25 + ev.speed * 0.014));
    if (navigator.vibrate) { try { navigator.vibrate(18); } catch { /* unsupported */ } }
  } else if (ev.type === 'finishCine') {
    // Engine started the finish camera cut — the banner is already up (startFinishCine)
  } else if (ev.type === 'barrier') {
    // Guardrail torn open: metal crunch, a toast, and freedom to drive off through the gap
    if (audio) audio.playCrash(Math.min(0.75, 0.3 + ev.speed * 0.02));
    pushToast({ kind: 'warn', icon: '🚧', title: 'Guardrail smashed!', text: 'The barrier is torn open — the gap stays for this race.', ms: 1900 });
  } else if (ev.type === 'puddle') {
    // Wet gush + tyre hiss (silent until the first user gesture unlocks audio)
    if (audio) audio.playPuddleSplash(ev.intensity);
  } else if (ev.type === 'respawn') {
    // Auto-respawn: 'off' = put back where the car left the road, 'wrong' = wrong-way reset,
    // 'gate' / 'reset' / 'dev' = back to the last valid checkpoint, facing forward.
    const why = ev.reason === 'off'
      ? 'Put back where you left the road.'
      : ev.reason === 'wrong'
        ? 'Wrong way — back on the road.'
        : 'Respawned at the last checkpoint you passed.';
    pushToast({ kind: 'warn', icon: '↺', title: 'Back on track', text: why, ms: 2400 });
  } else if (ev.type === 'air') {
    // Air time from a ramp or crest: clean landings bank bonus XP for the finish payout
    const gain = Math.round(ev.xp || 0);
    if (ev.clean) announceQuests(storage.addQuest('cleanAir', 1));
    if (gain > 0) {
      pushToast({
        kind: 'xp',
        icon: '🪂',
        title: `Air time +${gain} XP`,
        text: ev.clean ? `Clean landing · ${(ev.time || 0).toFixed(1)} s hang time` : `${(ev.time || 0).toFixed(1)} s hang time · keep it level to land clean`,
        ms: 2000,
      });
    }
  } else if (ev.type === 'countdown') {
    const el = $('hud-countdown');
    const n = ev.n | 0;
    if (el) {
      el.classList.remove('hidden', 'go');
      el.textContent = n > 0 ? String(n) : 'GO!';
      el.classList.toggle('go', n <= 0);
      // restart the pop animation
      el.style.animation = 'none';
      void el.offsetWidth;
      el.style.animation = '';
    }
    if (n > 0 && audio) { try { audio.playUiTick ? audio.playUiTick() : audio.playSplash(0.25); } catch { /* silent */ } }
    if (n === 0) {
      clearTimeout(goTimer);
      goTimer = setTimeout(() => hideCountdown(), 900);
    }
  } else if (ev.type === 'go') {
    // handled by the countdown event with n = 0
  } else if (ev.type === 'smash') {
    const label = ev.label || ev.kind || 'Obstacle';
    const done = [];
    if (ev.credits > 0) {
      storage.addCredits(ev.credits);
      renderProfileStrip();
      pushToast({ kind: 'credits', icon: '🏮', title: `Lantern smashed · +${ev.credits} cr`, text: 'Lantern money is already in your wallet.', ms: 1900 });
      done.push(...storage.addQuest('lanterns', 1));
    }
    done.push(...storage.addQuest('smash', 1));
    if (ev.shortcut) {
      pushToast({ kind: 'xp', icon: '🚧', title: `${label} smashed!`, text: 'The secret track behind the fence is open — drive straight through the gap.', ms: 3200 });
      showBanner('SECRET PASSAGE OPEN — find the gap!', 2200);
    } else if (!(ev.credits > 0)) {
      pushToast({ kind: 'warn', icon: '💥', title: `${label} smashed`, text: ev.xp ? `+${ev.xp} XP · barely any damage` : 'Barely any damage — keep going.', ms: 1700 });
    }
    announceQuests(done);
  } else if (ev.type === 'shortcutFound') {
    raceStats.shortcuts += 1;
    pushToast({ kind: 'credits', icon: '🗺', title: 'Secret shortcut found!', text: 'It is now drawn on your minimap for the rest of this race.', ms: 3400 });
    showBanner('SECRET SHORTCUT FOUND', 2000);
    announceQuests(storage.addQuest('shortcuts', 1));
  } else if (ev.type === 'wreck') {
    // Car health hit zero: wrecked. Restart the same level + weather after a short beat.
    if (engine && engine.race) engine.paused = true;
    overlayMode = 'wreck';
    const overlay = $('pause-overlay');
    overlay.classList.remove('hidden');
    overlay.querySelector('.tiny-label').textContent = 'Car wrecked';
    overlay.querySelector('.panel-title').textContent = 'WRECKED';
    $('btn-resume').classList.add('hidden');
    $('btn-restart').textContent = 'Restart now';
    $('pause-summary').innerHTML = `The car took too much damage and is out of the race.<br/>Restarting <strong>${engine.map ? engine.map.name : 'the level'}</strong> from the grid…`;
    resetInputState();
    const replay = { mapId: activeRace ? activeRace.mapId : undefined, weather: activeRace ? activeRace.weather : undefined };
    clearTimeout(wreckTimer);
    wreckTimer = setTimeout(() => {
      wreckTimer = 0;
      pendingOnlineStart = !!(activeRace && activeRace.online);
      launchRace(replay);
    }, 2600);
  } else if (ev.type === 'boost') {
    if (audio) audio.playBoost();
    if (navigator.vibrate) { try { navigator.vibrate(14); } catch { /* unsupported */ } }
  } else if (ev.type === 'blowoff') {
    if (audio && audio.playBlowoff) audio.playBlowoff(ev.pressure || 0.7);
  } else if (ev.type === 'film') {
    // The heli-cam clip of the race is ready: show it on the results panel (or keep it until the
    // panel opens — the clip can finalise a moment before or after the finish screen appears).
    if (overlayMode === 'finish') showFilm(ev);
    else filmPending = ev;
  } else if (ev.type === 'backfire') {
    if (audio) audio.playBackfire();
  } else if (ev.type === 'pickup') {
    if (audio) audio.playPickup(ev.kind);
    const K = PICKUP_UI[ev.kind] || PICKUP_UI.yellow;
    const extra = ev.kind === 'purple'
      ? ` — slowed ${ev.rivals || 0} rival${ev.rivals === 1 ? '' : 's'}`
      : '';
    pushToast({ kind: 'xp', icon: K.icon, title: `${ev.label} canister!`, text: `${ev.effect}${extra}`, ms: 2000 });
    if (navigator.vibrate) { try { navigator.vibrate(ev.kind === 'purple' ? [20, 30, 40] : 24); } catch { /* unsupported */ } }
    if (ev.kind !== 'yellow') showBanner(`${K.banner} — ${ev.effect.toUpperCase()}`, 1500);
  } else if (ev.type === 'weather') {
    showBanner(`WEATHER CHANGE — ${String(ev.name || '').toUpperCase()}`, 2200);
  } else if (ev.type === 'finalLap') {
    showBanner('FINAL LAP — leave nothing on the table', 2200);
  }
}

// =====================================================================
// Frame loop from engine
// =====================================================================

function setPill(el, text, cls) {
  if (!el) return;
  setText(el, text);
  if (el.className !== cls) el.className = cls;
}

/** Status pills for assets / audio / network: always visible, never throw, warn instead of dying. */
function updateStatusPills() {
  // Assets (GLB drop-ins fall back to procedural)
  const failed = assets.failedKeys ? assets.failedKeys.length : 0;
  const assetsWarn = !assetsOk || failed > 0;
  setPill(
    ui.debug.assets,
    assetsWarn ? `${assetsOk ? assets.statusText() : 'Procedural 3D'} · fallback` : assets.statusText(),
    assetsWarn ? 'dbg-warn' : 'dbg-ok',
  );
  if (ui.debug.assets) ui.debug.assets.title = failed > 0 ? `GLB fallback for: ${assets.failedKeys.join(', ')}` : 'Car & tree assets';

  // Audio
  if (!audio) {
    setPill(ui.debug.audio, 'audio: off', 'dbg-warn');
  } else if (audio.failed) {
    setPill(ui.debug.audio, 'audio: warn', 'dbg-warn');
  } else if (!audio.ctx) {
    setPill(ui.debug.audio, 'audio: idle', '');
  } else if (!audio.enabled) {
    setPill(ui.debug.audio, 'audio: muted', 'dbg-ok');
  } else {
    setPill(ui.debug.audio, 'audio: on', 'dbg-ok');
  }
  if (ui.debug.audio) ui.debug.audio.title = audio && audio.failed ? 'AudioContext could not start — game continues silently' : 'Web Audio status';

  // Multiplayer
  if (mpBroken || !mp) {
    setPill(ui.debug.net, mpBroken ? 'net: err' : 'net: idle', mpBroken ? 'dbg-warn' : '');
  } else if (mp.roomCode) {
    const tr = mp.transport || 'offline';
    setPill(ui.debug.net, `net: ${tr} ${mp.roomCode}`, tr === 'offline' ? 'dbg-warn' : 'dbg-ok');
  } else {
    setPill(ui.debug.net, 'net: idle', 'dbg-ok');
  }
  if (ui.debug.net) ui.debug.net.title = mpBroken ? 'PeerJS unavailable — offline play still works' : 'PeerJS multiplayer status';
}

function handleFrame(hud) {
  if (!booted) return;
  const now = performance.now();

  // Debug pill (2 Hz)
  if (now - lastDebugUpdate > 500) {
    lastDebugUpdate = now;
    if (engine) {
      setText(ui.debug.fps, `${Math.round(engine.fps)} FPS`);
      const rt = engine.runtimeErrors || 0;
      setText(ui.debug.errors, rt > 0 ? `shaderErrors: ${engine.shaderErrors} · err: ${rt}` : `shaderErrors: ${engine.shaderErrors}`);
      ui.debug.errors.className = engine.shaderErrors > 0 ? 'dbg-err' : rt > 0 ? 'dbg-warn' : 'dbg-ok';
      updateStatusPills();
      const profileName = hud.mode === 'garage'
        ? 'Garage Studio (ACES)'
        : hud.mode === 'race'
          ? `${engine.map ? engine.map.shortName : ''} ${engine.map && engine.map.isNight ? 'Night' : 'Day'} (ACES)`
          : `${engine.map ? engine.map.shortName : 'Savanna'} ${engine.map && engine.map.isNight ? 'Night' : 'Day'} (ACES)`;
      setText(ui.debug.profile, profileName);
    }
  }

  // Dev panel: live telemetry while it is open (4 Hz)
  const devPanel = $('dev-panel');
  if (devPanel && !devPanel.classList.contains('hidden') && now - lastDevUpdate > 250) {
    lastDevUpdate = now;
    syncDevControls();
  }

  if (hud.mode === 'race' && activeRace) {
    if (hud.boosting) raceStats.nitro += 0.016;
    updateHud(hud, 0.016);
    // A newly discovered shortcut is drawn on the minimap from the moment the car enters it
    if (engine && engine.race && engine.race.shortcuts && minimap) {
      const shown = engine.race.shortcuts.filter((sc) => sc && sc.revealed).length;
      if (shown !== minimap.shortcuts) buildMinimap();
    }
    if (mp && mp.roomCode) {
      const st = engine.getPlayerState();
      if (st) mp.sendState(st);
    }
  } else if (mp && mp.roomCode && !activeRace && engine.mode !== 'race' && parseRoute() !== 'garage') {
    // Lobby presence: share ready state (host also shares the next route + weather)
    try {
      const pick = lobbyHostPick() || (mp.isHost ? getHostPick() : null);
      mp.sendState({
        lobby: true,
        ready: lobbyReady,
        name: storage.state.name,
        mapId: pick ? pick.mapId : undefined,
        weather: pick ? pick.weather : undefined,
      });
      updateLobbyUi();
      const s = lobbySummary();
      if (s.all) {
        const chosen = lobbyHostPick() || getHostPick();
        lobbyReady = false;
        pendingOnlineStart = true;
        onlineStartOpts = { mapId: chosen.mapId, weather: chosen.weather };
        if (parseRoute() === 'race') launchRace();
        else navigate('race');
      }
    } catch (err) {
      console.warn('[online] lobby tick failed', err);
    }
  }
}

// =====================================================================
// Router
// =====================================================================

function handleRoute(route) {
  currentRoute = route;
  $$('.nav-tab').forEach((t) => t.classList.toggle('active', t.dataset.route === route));
  for (const [name, id] of Object.entries(VIEW_IDS)) {
    const el = $(id);
    if (el) el.classList.toggle('hidden', name !== route);
  }
  const nav = $('top-nav');
  if (route === 'race') {
    if (nav) nav.classList.add('hidden');
    if (engine && engine.mode !== 'race') launchRace();
    return;
  }
  if (nav) nav.classList.remove('hidden');
  if (panels) panels.onRoute(route);

  // Leaving race mode → back to menu attract scene
  if (engine && engine.mode === 'race') {
    leaveRace();
    engine.showMenu(menuArgs());
  }

  if (route === 'menu') {
    if (engine) engine.showMenu(menuArgs());
    renderMenuView();
  } else if (route === 'garage') {
    garageCarId = storage.state.selectedCar;
    if (engine) engine.showGarage(getCar(garageCarId), lookForCar(garageCarId));
    renderGarage();
    syncGarageCamTabs();
  } else if (route === 'pass') {
    if (engine) engine.showMenu(menuArgs());
    renderPass();
  } else if (route === 'shop') {
    if (engine) engine.showMenu(menuArgs());
  } else if (route === 'quests') {
    if (engine) engine.showMenu(menuArgs());
  } else if (route === 'online') {
    if (engine) engine.showMenu(menuArgs());
    const nameInput = $('online-name');
    if (nameInput && document.activeElement !== nameInput) nameInput.value = storage.state.name;
    renderOnlinePlayers(mp ? mp.getPlayers() : []);
  }
  resetInputState();
}

function menuArgs() {
  const car = currentCarSpec();
  return { mapId: storage.manualMap() || (MAP_IDS.includes(storage.state.map) ? storage.state.map : 'savanna'), carSpec: car, look: lookForCar(car.id) };
}

// =====================================================================
// Event bindings
// =====================================================================

function bindNav() {
  $('brand-home').addEventListener('click', () => navigate('menu'));
  $$('.nav-tab').forEach((tab) => tab.addEventListener('click', () => navigate(tab.dataset.route)));
}

function bindMenu() {
  $('btn-quick-race').addEventListener('click', () => {
    if (audio) audio.unlock();
    pendingOnlineStart = false;
    if (parseRoute() === 'race') launchRace();
    else navigate('race');
  });
  $('btn-open-garage').addEventListener('click', () => navigate('garage'));
  $('btn-menu-garage').addEventListener('click', () => navigate('garage'));
  $('btn-open-online').addEventListener('click', () => navigate('online'));

  // Bot difficulty selector (Easy / Medium / Hard / Ultra Hard)
  const botTabs = $('bot-level-tabs');
  if (botTabs) {
    botTabs.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button[data-bot]') : null;
      if (!btn) return;
      if (storage.setBotDifficulty(btn.dataset.bot)) {
        renderBotLevel();
        const lv = getBotLevel(btn.dataset.bot);
        showBanner('Bots set to ' + lv.name, 1400);
      }
    });
  }

  // Route cards / biome chips: one delegated listener lives inside the picker module.
}

function bindGarage() {
  $$('#finish-tabs button').forEach((b) => {
    b.addEventListener('click', () => {
      storage.setCustomization(garageCarId, { finish: b.dataset.finish });
      renderGarageDetail();
      previewGarageCar();
      applyCarLookLive(garageCarId);
    });
  });
  $$('#spoiler-tabs button').forEach((b) => {
    b.addEventListener('click', () => {
      storage.setCustomization(garageCarId, { spoiler: b.dataset.spoiler });
      renderGarageDetail();
      previewGarageCar();
      applyCarLookLive(garageCarId);
    });
  });
  // Custom paint mixer: colour picker, hex box and Apply button
  const picker = $('paint-custom-input');
  const hexIn = $('paint-hex-input');
  if (picker) {
    picker.addEventListener('input', () => { if (hexIn) hexIn.value = picker.value; });
    picker.addEventListener('change', () => applyCustomPaint(picker.value));
  }
  if (hexIn) {
    hexIn.addEventListener('input', () => {
      const hex = normalizeHexInput(hexIn.value);
      if (hex && picker) picker.value = hex;
    });
    hexIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyCustomPaint(hexIn.value); } });
    hexIn.addEventListener('blur', () => { if (/^[0-9a-fA-F]{6}$/.test(hexIn.value.trim())) applyCustomPaint(hexIn.value); });
  }
  const applyBtn = $('btn-paint-apply');
  if (applyBtn) applyBtn.addEventListener('click', () => applyCustomPaint(picker ? picker.value : (hexIn ? hexIn.value : '')));

  const pickUpgrade = (kind) => (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const id = kind === 'rim' ? btn.dataset.rim : btn.dataset.tire;
    const def = (kind === 'rim' ? RIMS : TIRES).find((x) => x.id === id);
    if (!def) return;
    const owned = kind === 'rim' ? storage.ownsRim(id) : storage.ownsTire(id);
    if (!owned) {
      const res = storage.buyUpgrade(kind, id, def.price);
      if (!res.ok) {
        showBanner(`Not enough credits — ${def.name} costs ${def.price.toLocaleString()} cr`, 2200);
        pushToast({ kind: 'warn', title: 'Not enough credits', text: `${def.name} costs ${def.price.toLocaleString()} cr — win races to earn more.` });
        return;
      }
      showBanner(`${def.name} bought and fitted`, 1900);
      pushToast({ kind: 'credits', title: `${def.name} purchased`, text: `−${def.price.toLocaleString()} cr · ${storage.state.credits.toLocaleString()} cr remaining` });
    }
    storage.setCustomization(garageCarId, kind === 'rim' ? { rims: id } : { tires: id });
    renderGarageDetail();
    renderProfileStrip();
    previewGarageCar();
    applyCarLookLive(garageCarId);
  };
  const rimTabs = $('rim-tabs');
  if (rimTabs) rimTabs.addEventListener('click', pickUpgrade('rim'));
  const tireTabs = $('tire-tabs');
  if (tireTabs) tireTabs.addEventListener('click', pickUpgrade('tire'));

  $$('#garage-cam-tabs button').forEach((b) => {
    b.addEventListener('click', () => selectGarageShot(Number(b.dataset.shot)));
  });

  // Section jump nav for the long customizer (Paint → Finish → Spoiler → Rims → Tyres)
  const secNav = $('garage-section-nav');
  const customizerCard = secNav ? secNav.closest('.customizer-card') : null;
  if (secNav && customizerCard) {
    const navBtns = $$('button[data-sec]', secNav);
    const setNav = (id) => navBtns.forEach((b) => b.classList.toggle('active', b.dataset.sec === id));
    secNav.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button[data-sec]') : null;
      if (!btn) return;
      const target = $(btn.dataset.sec);
      if (!target) return;
      const top = target.getBoundingClientRect().top - customizerCard.getBoundingClientRect().top + customizerCard.scrollTop - 46;
      customizerCard.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      setNav(btn.dataset.sec);
    });
    let navRaf = 0;
    customizerCard.addEventListener('scroll', () => {
      if (navRaf) return;
      navRaf = requestAnimationFrame(() => {
        navRaf = 0;
        if (!navBtns.length) return;
        const cardBox = customizerCard.getBoundingClientRect();
        let cur = navBtns[0].dataset.sec;
        for (const b of navBtns) {
          const t = $(b.dataset.sec);
          if (t && t.getBoundingClientRect().top - cardBox.top <= 64) cur = b.dataset.sec;
        }
        if (customizerCard.scrollTop > 4 && customizerCard.scrollTop + customizerCard.clientHeight >= customizerCard.scrollHeight - 6) {
          cur = navBtns[navBtns.length - 1].dataset.sec;
        }
        setNav(cur);
      });
    }, { passive: true });
  }
  $('btn-garage-action').addEventListener('click', handleGarageAction);
  $('btn-garage-back').addEventListener('click', () => navigate('menu'));

  // Turntable drag + keyboard arrows on the canvas
  const mount = $('webgl-mount');
  let dragging = false;
  let lastX = 0;
  mount.addEventListener('pointerdown', (e) => {
    if (engine && engine.mode === 'garage') {
      dragging = true;
      lastX = e.clientX;
      engine.setGarageDrag(true);
      if (mount.setPointerCapture) {
        try { mount.setPointerCapture(e.pointerId); } catch { /* */ }
      }
    }
  });
  mount.addEventListener('pointermove', (e) => {
    if (dragging && engine && engine.mode === 'garage') {
      engine.rotateGarage(e.clientX - lastX);
      lastX = e.clientX;
    }
  });
  const endDrag = () => {
    if (dragging) {
      dragging = false;
      if (engine) engine.setGarageDrag(false);
    }
  };
  mount.addEventListener('pointerup', endDrag);
  mount.addEventListener('pointercancel', endDrag);
  mount.addEventListener('pointerleave', endDrag);
}

function bindPass() {
  $$('#pass-track-tabs button').forEach((b) => {
    b.addEventListener('click', () => {
      passTrack = b.dataset.track === 'premium' ? 'premium' : 'free';
      renderPass();
    });
  });
  const ql = $('quest-list');
  if (ql) {
    ql.addEventListener('click', (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-quest]') : null;
      if (!btn) return;
      const paid = storage.claimQuest(btn.dataset.quest);
      if (paid > 0) {
        pushToast({ kind: 'credits', icon: '★', title: `Quest reward · +${paid} cr`, text: 'Credits added to your wallet.', ms: 2200 });
        renderProfileStrip();
        renderQuests();
      }
    });
  }
  $('btn-pass-premium').addEventListener('click', () => {
    if (storage.unlockPremiumPass()) {
      showBanner('Premium track unlocked — claim your rewards! (demo unlock, no payment)', 2800);
      pushToast({ kind: 'tier', icon: 'PRO', title: 'Premium Pass unlocked', text: 'Demo unlock (no payment) · claim premium rewards for every tier you have reached.' });
      renderPass();
      renderProfileStrip();
    }
  });
}

function bindOnline() {
  const nameInput = $('online-name');
  const codeInput = $('online-code-input');

  const applyName = () => {
    const clean = storage.setName(nameInput.value);
    nameInput.value = clean;
    if (mp) {
      try { mp.setProfile(onlineProfile(), clean); } catch { /* keep local name */ }
    }
    renderProfileStrip();
    renderOnlinePlayers(mp ? mp.getPlayers() : []);
  };
  nameInput.addEventListener('change', applyName);
  nameInput.addEventListener('blur', applyName);
  codeInput.addEventListener('input', () => {
    codeInput.value = normalizeCode(codeInput.value);
  });

  $('btn-create-room').addEventListener('click', async () => {
    applyName();
    if (!mp) return;
    const btn = $('btn-create-room');
    btn.disabled = true;
    setOnlineStatus('Creating room…', '');
    try {
      const res = await mp.createRoom(onlineProfile(), storage.state.name);
      $('room-code-box').classList.remove('hidden');
      setText($('room-code-value'), res.code);
      $('room-code-box').dataset.code = res.code;
      showBanner(`Room created: ${res.code}`, 2400);
    } catch (err) {
      setOnlineStatus(`Could not create room: ${err.message || err}`, 'err');
    }
    btn.disabled = false;
  });

  $('btn-join-room').addEventListener('click', async () => {
    applyName();
    if (!mp) return;
    const code = normalizeCode(codeInput.value);
    if (code.length !== 4) {
      setOnlineStatus('Enter a 4-letter room code first.', 'err');
      return;
    }
    const btn = $('btn-join-room');
    btn.disabled = true;
    setOnlineStatus(`Joining ${code}…`, '');
    try {
      const res = await mp.joinRoom(code, onlineProfile(), storage.state.name);
      if (res.ok) setOnlineStatus(res.message, 'ok');
      else setOnlineStatus(res.message, 'err');
    } catch (err) {
      setOnlineStatus(`Join failed: ${err.message || err}`, 'err');
    }
    btn.disabled = false;
  });

  $('btn-copy-room').addEventListener('click', async () => {
    const code = $('room-code-box').dataset.code || '';
    if (!code) return;
    const btn = $('btn-copy-room');
    try {
      await navigator.clipboard.writeText(code);
      btn.textContent = 'Copied!';
    } catch {
      btn.textContent = code;
    }
    setTimeout(() => { btn.textContent = 'Copy code'; }, 1600);
  });

  $('btn-leave-room').addEventListener('click', () => {
    if (mp) {
      try { mp.leaveRoom(); } catch { /* already offline */ }
    }
    resetOnlineBox();
    setOnlineStatus('Not connected', '');
    renderOnlinePlayers(mp ? mp.getPlayers() : []);
  });

  $('btn-online-race').addEventListener('click', () => {
    if (!mp || !mp.roomCode) {
      setOnlineStatus('Create or join a room first.', 'err');
      return;
    }
    if (audio) audio.unlock();
    // Ready toggle — the race only begins once every player in the room is ready
    lobbyReady = !lobbyReady;
    mp.sendState({ lobby: true, ready: lobbyReady, name: storage.state.name, mapId: getHostPick().mapId, weather: getHostPick().weather });
    updateLobbyUi();
  });

  $('btn-online-back').addEventListener('click', () => navigate('menu'));
}

function bindHudButtons() {
  $('btn-pause').addEventListener('click', () => togglePause(true));
  $('btn-hud-online').addEventListener('click', () => {
    if (engine && engine.mode === 'race' && !engine.race?.player?.finished) {
      engine.paused = true;
    }
    navigate('online');
  });
  $('btn-mute').addEventListener('click', () => toggleSound());

  $('btn-resume').addEventListener('click', () => togglePause(false));
  $('btn-restart').addEventListener('click', () => {
    const wasOnline = overlayMode === 'finish' ? !!(mp && mp.roomCode && engine.race) : false;
    hideOverlay();
    engine.paused = false;
    if (overlayMode === 'finish' || engine.race?.player?.finished) {
      pendingOnlineStart = wasOnline;
    }
    if (parseRoute() === 'race') launchRace();
    else navigate('race');
  });
  $('btn-pause-garage').addEventListener('click', () => {
    hideOverlay();
    engine.paused = false;
    navigate('garage');
  });
  $('btn-menu').addEventListener('click', () => {
    hideOverlay();
    engine.paused = false;
    navigate('menu');
  });
}

function toggleSound() {
  if (!audio) return;
  try {
    audio.unlock();
    const on = audio.toggle();
    storage.setSound(on);
    setText($('btn-mute'), on ? 'Sound On' : 'Muted');
  } catch {
    // Audio failures must never block input or pause controls
  }
  updateStatusPills();
}

function bindKeyboard() {
  const keyMap = {
    KeyW: 'forward', ArrowUp: 'forward',
    KeyS: 'brake', ArrowDown: 'brake',
    KeyA: 'left', ArrowLeft: 'left',
    KeyD: 'right', ArrowRight: 'right',
    Space: 'drift', // Space = drift / handbrake
    ShiftLeft: 'nitro', ShiftRight: 'nitro', // Shift = boost / nitro
  };
  const inRace = () => engine && engine.mode === 'race' && activeRace;
  const typing = (e) => {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  };

  window.addEventListener('keydown', (e) => {
    if (typing(e)) return;
    if (inRace()) {
      if (keyMap[e.code]) {
        if (!keys[keyMap[e.code]]) {
          keys[keyMap[e.code]] = true;
          engine.setInputState(keys, touch);
          if (audio) audio.unlock();
        }
        if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
        return;
      }
      if (e.code === 'KeyC' && !e.repeat) {
        const mode = engine.cycleCamera();
        storage.cycleCamera();
        engine.setCameraMode(storage.state.cameraMode ?? mode);
        showBanner(['Chase camera', 'Hood camera', 'Far chase camera'][engine.race ? engine.race.camMode : mode], 1200);
        return;
      }
      if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) {
        togglePause();
        return;
      }
      if (e.code === 'KeyM' && !e.repeat) {
        toggleSound();
        return;
      }
      if (e.code === 'KeyO' && !e.repeat) {
        $('btn-hud-online').click();
        return;
      }
      if (e.code === 'KeyG' && !e.repeat && engine.paused) {
        navigate('garage');
        return;
      }
    } else if (e.code === 'Escape' && overlayMode) {
      togglePause(false);
    } else if (e.code === 'KeyC' && !e.repeat && engine && engine.mode === 'garage') {
      // In the garage, C cycles the four quick-swap camera angles (in a race it cycles chases)
      engine.cycleGarageAngle();
      syncGarageCamTabs();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (keyMap[e.code]) {
      keys[keyMap[e.code]] = false;
      if (engine) engine.setInputState(keys, touch);
    }
  });
  window.addEventListener('blur', () => resetInputState());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && engine && engine.mode === 'race' && !engine.paused) togglePause(true);
  });
}

// =====================================================================
// Right-mouse free-look camera (Pointer Lock) + no browser context menu in a race
// =====================================================================
const freeLook = { on: false, locked: false };
let freeLookCursor = null;

function ensureFreeLookUi() {
  if (freeLookCursor) return freeLookCursor;
  const el = document.createElement('div');
  el.id = 'fx-freelook';
  el.className = 'fx-freelook hidden';
  el.innerHTML = '<span class="fl-cursor" aria-hidden="true"></span><span class="fl-reticle" aria-hidden="true"></span><span class="fl-hint">FREE LOOK · release right mouse to return</span>';
  $('app-shell').appendChild(el);
  freeLookCursor = el;
  return el;
}

function startFreeLook() {
  if (!engine || !(engine.mode === 'race' && activeRace) || engine.paused) return;
  const mount = $('webgl-mount');
  freeLook.on = true;
  ensureFreeLookUi().classList.remove('hidden');
  engine.setFreeLook(true);
  try {
    const p = mount.requestPointerLock ? mount.requestPointerLock() : null;
    if (p && typeof p.catch === 'function') p.catch(() => { freeLook.locked = false; });
  } catch { freeLook.locked = false; }
}

function endFreeLook() {
  if (!freeLook.on && !freeLook.locked) return;
  freeLook.on = false;
  freeLook.locked = false;
  if (freeLookCursor) freeLookCursor.classList.add('hidden');
  if (engine) engine.setFreeLook(false);
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch { /* already unlocked */ }
}

function bindFreeLook() {
  const mount = $('webgl-mount');
  // Never show the browser context menu on the game canvas (or anywhere during a live race)
  mount.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => {
    if ((engine && engine.mode === 'race') || e.target === mount) e.preventDefault();
  });
  mount.addEventListener('pointerdown', (e) => {
    if (e.button !== 2) return;
    e.preventDefault();
    startFreeLook();
  });
  window.addEventListener('pointerup', (e) => {
    if (e.button === 2) endFreeLook();
  });
  window.addEventListener('mousemove', (e) => {
    if (!freeLook.on || !engine) return;
    if (document.pointerLockElement === mount || freeLookCursor) {
      // Keep a custom on-screen cursor in sync (fallback when Pointer Lock is unavailable)
      if (freeLookCursor && document.pointerLockElement !== mount) {
        freeLookCursor.style.setProperty('--fx', e.clientX + 'px');
        freeLookCursor.style.setProperty('--fy', e.clientY + 'px');
      }
      engine.addFreeLook(e.movementX || 0, e.movementY || 0);
    }
  });
  document.addEventListener('pointerlockchange', () => {
    freeLook.locked = document.pointerLockElement === mount;
    if (!freeLook.locked && document.pointerLockElement === null) {
      // Lock was released (Esc / tab switch) — drop back to the chase camera
      freeLook.on = false;
      if (freeLookCursor) freeLookCursor.classList.add('hidden');
      if (engine) engine.setFreeLook(false);
    }
  });
  window.addEventListener('blur', () => endFreeLook());
}

function bindTouch() {
  const bind = (id, key) => {
    const el = $(id);
    if (!el) return;
    const down = (e) => {
      e.preventDefault();
      touch[key] = true;
      if (engine) engine.setInputState(keys, touch);
      if (audio) audio.unlock();
    };
    const up = (e) => {
      e.preventDefault();
      touch[key] = false;
      if (engine) engine.setInputState(keys, touch);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  };
  bind('touch-left', 'left');
  bind('touch-right', 'right');
  bind('touch-gas', 'gas');
  bind('touch-brake', 'brake');
  bind('touch-drift', 'drift');
  bind('touch-nitro', 'nitro');
}

// =====================================================================
// Developer mode
// =====================================================================

function openDevGate() {
  const gate = $('dev-gate');
  if (!gate) return;
  gate.classList.remove('hidden');
  const msg = $('dev-gate-msg');
  if (msg) { msg.textContent = ''; msg.className = 'dev-gate-msg'; }
  const input = $('dev-code-input');
  if (input) {
    input.value = '';
    setTimeout(() => { try { input.focus(); } catch { /* */ } }, 30);
  }
}

function closeDevGate() {
  const gate = $('dev-gate');
  if (gate) gate.classList.add('hidden');
  const input = $('dev-code-input');
  if (input) input.value = '';
}

function openDevPanel() {
  if (!storage.state.devMode) return;
  const panel = $('dev-panel');
  if (!panel) return;
  syncDevControls();
  panel.classList.remove('hidden');
  lastDevUpdate = performance.now();
}

function closeDevPanel() {
  const panel = $('dev-panel');
  if (panel) panel.classList.add('hidden');
}

/** Show / hide the floating dev button and mark the nav entry once unlocked. */
function applyDevVisibility() {
  const on = !!storage.state.devMode;
  const fab = $('dev-fab');
  if (fab) fab.classList.toggle('hidden', !on);
  const entry = $('btn-dev-entry');
  if (entry) {
    entry.classList.toggle('unlocked', on);
    entry.title = on ? 'Dev panel' : 'Developer access';
  }
}

function syncDevControls() {
  const race = engine && engine.race ? engine.race : null;
  const p = race ? race.player : null;
  const dc = engine ? engine.dayCycle : null;
  const hourEl = $('dev-hour');
  if (hourEl && dc && document.activeElement !== hourEl) hourEl.value = String(Math.min(23.9, dc.hour).toFixed(1));
  const hl = $('dev-hour-label');
  if (hl) hl.textContent = dc ? dc.clock + ' ' + dc.label : 'no race';
  const inv = $('dev-invincible');
  if (inv) inv.checked = !!(engine && engine.devInvincible);
  const fb = $('dev-freeze-bots');
  if (fb) fb.checked = !!(engine && engine.devFreezeBots);
  const sp = $('dev-speed');
  const mul = engine ? engine.devSpeedMul : 1;
  if (sp && document.activeElement !== sp) sp.value = String(mul);
  const spl = $('dev-speed-label');
  if (spl) spl.textContent = '×' + Number(mul).toFixed(2);
  const ft = $('dev-freeze-time');
  if (ft) ft.checked = !!(dc && dc.speed === 0);
  const mapSel = $('dev-map');
  if (mapSel) mapSel.value = devForce.mapId;
  const wSel = $('dev-weather');
  if (wSel) wSel.value = devForce.weather;
  const bl = $('dev-bot-level');
  if (bl) bl.value = devForce.botLevel;
  const bo = $('dev-bot-override');
  if (bo) bo.checked = devForce.botOverride;
  // Live telemetry line
  let status = engine ? Math.round(engine.fps) + ' FPS · ' + engine.mode : 'engine offline';
  if (p) {
    status += ' · ' + Math.round(Math.abs(p.speed) * 3.6) + ' km/h · HP ' + Math.round(p.health) + ' · nitro ' + Math.round(p.nitro * 100) + '% · gate ' + p.cpIndex + '/' + (race.gateM || '?');
    if (race.botLevel) status += ' · bots ' + race.botLevel.name;
  }
  if (dc) status += ' · ' + dc.clock + ' ' + dc.label;
  const st = $('dev-status');
  if (st) setText(st, status);
}

function refreshAfterDevChange() {
  renderProfileStrip();
  renderMenuView();
  if (currentRoute === 'garage') renderGarageDetail();
  if (currentRoute === 'pass') renderPass();
  renderQuests();
  renderOnlinePlayers(mp ? mp.getPlayers() : []);
}

function devToast(text, kind = 'xp', title = 'Dev mode') {
  pushToast({ kind, icon: '⚙', title, text, ms: 2200 });
}

function handleDevAction(kind, arg) {
  if (!storage.state.devMode) return;
  const inRace = !!(engine && engine.mode === 'race' && engine.race && engine.race.player);
  switch (kind) {
    case 'credits': {
      const amt = Number(arg) || 0;
      storage.addCredits(amt);
      refreshAfterDevChange();
      devToast('+' + amt.toLocaleString() + ' credits');
      break;
    }
    case 'xp': {
      const res = storage.addPassXp(Number(arg) || 0);
      refreshAfterDevChange();
      devToast('+' + res.gain.toLocaleString() + ' XP' + (res.tiersGained ? ' · +' + res.tiersGained + ' tiers' : ''));
      break;
    }
    case 'premium':
      storage.unlockPremiumPass();
      refreshAfterDevChange();
      devToast('Premium pass unlocked');
      break;
    case 'unlock-all':
      storage.unlockEverything();
      refreshAfterDevChange();
      if (currentRoute === 'garage') renderGarage();
      devToast('Every car, paint, rim and tyre unlocked');
      break;
    case 'jump':
      devToast(inRace && engine.devJump() ? 'Jump!' : 'Start a race first');
      break;
    case 'teleport':
      devToast(inRace && engine.devTeleportNextGate() ? 'Teleported to the next gate' : 'Start a race first');
      break;
    case 'nitro':
      devToast(inRace && engine.devRefillNitro() ? 'Nitro refilled' : 'Start a race first');
      break;
    case 'race':
      closeDevPanel();
      if (engine && engine.mode === 'race') launchRace();
      else navigate('race');
      break;
    case 'quests-done':
      storage.completeAllQuests();
      refreshAfterDevChange();
      devToast('All quests marked complete — claim them on Horizon Pass');
      break;
    case 'quests-claim': {
      let total = 0;
      let n = 0;
      for (let guard = 0; guard < 50; guard++) {
        const ready = storage.questList().filter((q) => q.done);
        if (!ready.length) break;
        for (const q of ready) {
          const paid = storage.claimQuest(q.id);
          if (paid > 0) { total += paid; n++; }
        }
      }
      refreshAfterDevChange();
      devToast(n ? 'Claimed ' + n + ' quests · +' + total.toLocaleString() + ' cr' : 'No quests are ready to claim');
      break;
    }
    case 'lock':
      storage.setDevMode(false);
      closeDevPanel();
      applyDevVisibility();
      devToast('Dev mode locked');
      break;
    case 'wipe':
      closeDevPanel();
      storage.resetAll(true);
      garageCarId = storage.state.selectedCar;
      if (engine && engine.mode === 'race') navigate('menu');
      refreshAfterDevChange();
      if (engine && engine.mode === 'garage') engine.showGarage(getCar(garageCarId), lookForCar(garageCarId));
      if (currentRoute === 'garage') renderGarage();
      devToast('Save wiped — dev mode kept');
      break;
    default:
      break;
  }
  syncDevControls();
}

function bindDev() {
  // Fill the map / weather pickers from the real catalog
  const mapSel = $('dev-map');
  if (mapSel) {
    mapSel.innerHTML = '<option value="">Auto (random)</option>' + MAPS.map((m) => '<option value="' + m.id + '">' + escapeHtml(m.name) + '</option>').join('');
  }
  const wSel = $('dev-weather');
  if (wSel) {
    wSel.innerHTML = '<option value="">Auto (random)</option>' + WEATHERS.map((w) => '<option value="' + w.id + '">' + escapeHtml(w.name) + '</option>').join('');
  }

  const entry = $('btn-dev-entry');
  if (entry) {
    entry.addEventListener('click', () => {
      if (storage.state.devMode) openDevPanel();
      else openDevGate();
    });
  }
  const fab = $('dev-fab');
  if (fab) fab.addEventListener('click', openDevPanel);

  const form = $('dev-gate-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('dev-code-input');
      const msg = $('dev-gate-msg');
      const value = input ? input.value.trim() : '';
      if (value === DEV_CODE) {
        storage.setDevMode(true);
        closeDevGate();
        applyDevVisibility();
        openDevPanel();
        showBanner('Dev mode unlocked', 1800);
      } else {
        if (msg) { msg.textContent = 'Wrong code. Try again.'; msg.className = 'dev-gate-msg err'; }
        const card = form.closest('.dev-gate-card');
        if (card) {
          card.classList.remove('shake');
          void card.offsetWidth;
          card.classList.add('shake');
        }
        if (input) { input.value = ''; input.focus(); }
      }
    });
  }
  const cancel = $('btn-dev-cancel');
  if (cancel) cancel.addEventListener('click', closeDevGate);
  const close = $('btn-dev-close');
  if (close) close.addEventListener('click', closeDevPanel);

  const panel = $('dev-panel');
  if (panel) {
    panel.addEventListener('click', (e) => {
      if (e.target === panel) { closeDevPanel(); return; }
      const btn = e.target && e.target.closest ? e.target.closest('button[data-dev]') : null;
      if (!btn) return;
      handleDevAction(btn.dataset.dev, btn.dataset.arg);
    });
  }

  // World controls
  const hourEl = $('dev-hour');
  if (hourEl) {
    hourEl.addEventListener('input', () => {
      const h = Number(hourEl.value) || 0;
      const hl = $('dev-hour-label');
      if (engine && engine.dayCycle) engine.dayCycle.setHour(h);
      if (hl) {
        const hh = String(Math.floor(h) % 24).padStart(2, '0');
        const mm = String(Math.floor((h % 1) * 60)).padStart(2, '0');
        hl.textContent = engine && engine.dayCycle ? engine.dayCycle.clock + ' ' + engine.dayCycle.label : hh + ':' + mm;
      }
    });
  }
  const freeze = $('dev-freeze-time');
  if (freeze) {
    freeze.addEventListener('change', () => {
      if (engine && engine.dayCycle) engine.dayCycle.setSpeed(freeze.checked ? 0 : 1);
      devToast(freeze.checked ? 'Clock frozen' : 'Clock running');
    });
  }
  if (mapSel) {
    mapSel.addEventListener('change', () => {
      devForce.mapId = mapSel.value;
      const m = MAPS.find((x) => x.id === mapSel.value);
      devToast(m ? 'Next race: ' + m.name : 'Next race map: random');
    });
  }
  if (wSel) {
    wSel.addEventListener('change', () => {
      devForce.weather = wSel.value;
      const w = WEATHERS.find((x) => x.id === wSel.value);
      devToast(w ? 'Next race weather: ' + w.name : 'Next race weather: random');
    });
  }
  const bl = $('dev-bot-level');
  if (bl) {
    bl.addEventListener('change', () => {
      devForce.botLevel = bl.value;
      if (!devForce.botOverride) devToast('Tick "Force this bot level" to use it in races');
    });
  }
  const bo = $('dev-bot-override');
  if (bo) {
    bo.addEventListener('change', () => {
      devForce.botOverride = bo.checked;
      devToast(bo.checked ? 'Bots forced to ' + getBotLevel(devForce.botLevel).name : 'Bots back to menu difficulty (' + getBotLevel(storage.state.botDifficulty).name + ')');
      renderMenuView();
    });
  }

  // Cheat toggles
  const inv = $('dev-invincible');
  if (inv) inv.addEventListener('change', () => { if (engine) engine.devInvincible = inv.checked; devToast(inv.checked ? 'Invincible on' : 'Invincible off'); });
  const fb = $('dev-freeze-bots');
  if (fb) fb.addEventListener('change', () => { if (engine) engine.devFreezeBots = fb.checked; devToast(fb.checked ? 'Bots frozen' : 'Bots racing again'); });
  const sp = $('dev-speed');
  if (sp) {
    sp.addEventListener('input', () => {
      const mul = Number(sp.value) || 1;
      if (engine) engine.devSpeedMul = mul;
      const spl = $('dev-speed-label');
      if (spl) spl.textContent = '×' + mul.toFixed(2);
    });
  }

  applyDevVisibility();
}

// =====================================================================
// Boot
// =====================================================================

// 2D interface bootstrap: top nav, menus, garage panels, shop, quests, account, settings, input
// bindings and the router. Needs no WebGL, so it also runs when the 3D engine fails to start.
function initUi() {
  // UI bootstrap
  buildTachTicks();
  bindNav();
  bindMenu();
  bindGarage();
  bindPass();
  bindOnline();
  bindHudButtons();
  bindKeyboard();
  bindFreeLook();
  bindTouch();
  bindDev();
  panels = initPanels({
    toast: (o) => pushToast(o),
    banner: (t, ms) => showBanner(t, ms),
    sfx: (i, card) => {
      try {
        if (!audio) return;
        audio.unlock?.();
        if (card.rarity === 'legendary') audio.playSplash?.(0.9);
        else if (card.rarity === 'epic') audio.playSplash?.(0.65);
        else audio.playUiTick?.();
      } catch { /* silent */ }
    },
    onSettingsChange: applySettings,
    onAccountChange: () => {
      try { if (mp) mp.setProfile(onlineProfile(), storage.state.name); } catch { /* offline */ }
      renderProfileStrip();
      const nameInput = $('online-name');
      if (nameInput) nameInput.value = storage.state.name;
    },
    onGarageChange: () => {
      try {
        renderMenuView();
        if (currentRoute === 'garage' && engine) { garageCarId = storage.state.selectedCar; engine.showGarage(getCar(garageCarId), lookForCar(garageCarId)); renderGarage(); }
      } catch (err) { console.warn('[shop] garage refresh failed', err); }
    },
    onPartsChange: () => {
      try { if (engine && engine.mode === 'garage') engine.showGarage(getCar(garageCarId), lookForCar(garageCarId)); } catch { /* ignore */ }
    },
    onBalanceChange: () => { renderProfileStrip(); renderPass(); },
  });
  applySettings(settings.all);
  renderProfileStrip();
  renderMenuView();
  renderGarage();
  renderPass();
  syncGarageCamTabs();
  if (mpBroken) setOnlineStatus('Multiplayer is unavailable in this browser — solo play still works.', 'warn');
  else setOnlineStatus('Not connected', '');

  storage.subscribe(() => {
    renderProfileStrip();
  });

  // Renderer-error panel can be dismissed to reach the 2D pages (Shop, Quests, Account, Settings)
  const errDismiss = $('error-dismiss');
  if (errDismiss) errDismiss.addEventListener('click', () => {
    const ov = $('error-overlay');
    if (ov) ov.classList.add('hidden');
    if (parseRoute() !== 'shop') navigate('shop');
  });

  booted = true;
  initRouter(handleRoute);

  // If the user opened the page directly on #/race, start the race
  if (engine && parseRoute() === 'race' && engine.mode !== 'race') launchRace();

  const h = $('online-name');
  if (h) h.value = storage.state.name;

  // First user gesture unlocks audio
  const unlock = () => {
    if (audio) {
      try { audio.unlock(); } catch { /* silent */ }
    }
    updateStatusPills();
  };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
}

// Routes built once behind the loading screen to compile their shaders (the 5 handcrafted maps +
// 3 generated routes covering the land / sea / city material sets). Their compiled GPU programs
// stay cached for the whole session.
const ROUTE_WARMUP_IDS = ['savanna', 'tokyo', 'forest', 'town', 'coast', 'savanna-1', 'tropic-2', 'canal-1'];

/** Build every shop tab once (hidden panel) so the first click on Shop has nothing left to create. */
function warmShop() {
  const tabs = Array.prototype.slice.call(document.querySelectorAll('#shop-tabs .shop-tab'));
  if (!tabs.length) return;
  for (const b of tabs) { try { b.click(); } catch { /* ignore */ } }
  const first = tabs.find((b) => b.dataset.shopTab === 'cars') || tabs[0];
  try { first.click(); } catch { /* ignore */ }
}

/** Surface an uncaught error / crash on the error overlay so it is never a silent freeze. */
function showCrash(title, message) {
  try {
    const overlay = $('error-overlay');
    if (!overlay) return;
    const t = overlay.querySelector('.panel-title');
    if (t) t.textContent = title;
    setText($('error-message'), message);
    overlay.classList.remove('hidden');
  } catch { /* overlay is best-effort */ }
}

window.addEventListener('error', (e) => {
  const msg = e && e.message ? String(e.message) : '';
  if (!msg || /Script error/i.test(msg)) return;
  const where = e && e.filename ? ` (${String(e.filename).split('/').pop()}:${e.lineno})` : '';
  showCrash('Game error — please report this text', msg + where);
});
window.addEventListener('unhandledrejection', (e) => {
  const r = e && e.reason;
  const msg = r && r.message ? String(r.message) : String(r);
  showCrash('Game error — please report this text', msg);
});

async function boot() {
  // The loading screen is already on screen (static markup in index.html); drive its steps here.
  setLoading(8, 'Checking 3D models…');
  // Optional GLB models (never fatal: a bad/missing model just falls back to procedural cars/trees)
  try {
    await assets.init();
    assetsOk = true;
  } catch (err) {
    assetsOk = false;
    console.warn('[assets] GLB manifest/loader failed — using procedural models', err);
  }
  setLoading(32, assetsOk ? '3D models ready' : 'Using built-in 3D models');
  updateStatusPills();

  setLoading(38, 'Preparing audio…');

  try {
    audio = new GameAudio();
    audio.setEnabled(storage.state.soundOn);
  } catch (err) {
    console.warn('[audio] Web Audio unavailable — continuing silently', err);
    audio = null;
  }
  setText($('btn-mute'), storage.state.soundOn ? 'Sound On' : 'Muted');

  // Strict WebGL2 engine boot
  setLoading(44, 'Starting WebGL2 renderer…');
  try {
    engine = new GameEngine($('webgl-mount'));
  } catch (err) {
    hideLoading(); // the renderer-error panel takes over from the loading screen
    showError(err && err.message ? err.message : String(err));
    renderProfileStrip();
    // Shop, Quests, Account and Settings are pure 2D — keep them usable even without the 3D engine
    try { initUi(); } catch (e2) { console.error('[ui] init failed', e2); }
    return;
  }
  // A lost WebGL context (driver reset, GPU out of memory) must never look like a silent freeze:
  // stop the film, tell the player, and let the browser try to restore the context.
  try {
    const cv = engine.renderer && engine.renderer.domElement;
    if (cv) {
      cv.addEventListener('webglcontextlost', (e) => {
        try { e.preventDefault(); } catch { /* ignore */ }
        if (engine.raceFilm) { try { engine.raceFilm.dispose(); } catch { /* ignore */ } engine.raceFilm = null; }
        showCrash('Graphics context lost', 'The GPU reset the WebGL2 context (driver reset, GPU memory or a browser tab limit). The game tries to restore it — if the picture stays black, press Ctrl+F5 or reload the page.');
      });
      cv.addEventListener('webglcontextrestored', () => {
        pushToast({ kind: 'xp', icon: '⚙', title: 'Graphics restored', text: 'The WebGL2 context is back.', ms: 3200 });
      });
    }
  } catch { /* diagnostics only */ }
  engine.audio = audio;
  engine.onFrame = handleFrame;
  engine.onFinish = startFinishCine; // cinematic cut + banner, then handleFinish opens the results panel
  engine.onEvent = handleEvent;
  engine.start();
  setLoading(58, 'Renderer ready');

  // Multiplayer — PeerJS is optional: if it fails to initialise, the game stays fully playable offline
  try {
    mp = new Multiplayer();
    mp.setProfile(onlineProfile(), storage.state.name);
    mp.onStatus = (text, kind) => {
      setOnlineStatus(text, kind === 'off' ? '' : kind);
    };
    mp.onPlayers = (players) => {
      renderOnlinePlayers(players);
      // Non-hosts follow the host's route choice so everyone races on the same map
      try {
        if (mp && !mp.isHost && mp.roomCode && !pendingOnlineStart) {
          const host = (players || []).find((pl) => pl.host && !pl.local);
          const hostMap = host && host.mapId;
          if (hostMap && MAP_IDS.includes(hostMap) && hostMap !== storage.state.map) {
            selectMap(hostMap);
            pushToast({ kind: 'xp', icon: '🗺', title: 'Route synced with host', text: `Everyone is racing ${MAPS.find((m) => m.id === hostMap).name}`, ms: 3200 });
          }
        }
      } catch (err) {
        console.warn('[online] route sync failed', err);
      }
    };
    mp.onStates = (states) => {
      if (engine && engine.mode === 'race') engine.updateRemoteStates(states);
    };
  } catch (err) {
    console.warn('[multiplayer] PeerJS unavailable — offline play still works', err);
    mp = null;
    mpBroken = true;
  }
  updateStatusPills();
  setLoading(66, 'Building menus…');

  initUi();
  setLoading(74, 'Preloading routes, cars & textures…');

  // Full preload: while the loading screen is still up, everything the game can load up front is
  // prepared — every route of the catalog, every car body style (fills the shared geometry /
  // material / texture caches used by garage, shop and race) and the fonts. Nothing here is fatal:
  // a failed piece simply stays lazy and loads the first time it is needed.
  try {
    await preloadAll({
      onStep: (f, label) => setLoading(74 + f * 10, label),
      onWarn: (msg, err) => console.warn('[preload] ' + msg, err || ''),
      onWarmShop: warmShop,
    });
  } catch (err) {
    console.warn('[preload] skipped', err);
  }

  // Route shader preload: build the 5 handcrafted maps and 3 representative generated routes once
  // and compile every material for day AND night. The compiled GPU programs stay cached for the
  // session (their materials are kept alive), so choosing any route later needs no shader compile.
  try {
    if (engine) {
      setLoading(84, 'Compiling route shaders…');
      try {
        if (typeof engine.warmupRouteShaders === 'function') {
          engine.warmupRouteShaders(ROUTE_WARMUP_IDS, (f, label) => setLoading(84 + f * 4, label));
        }
      } catch (err) { console.warn('[boot] route shader warmup skipped', err); }
    }
  } catch (err) {
    console.warn('[boot] route preload skipped', err);
  }

  // Shader warm-up: compile the race-only shaders (all weathers, day/night overlay, gates, canisters,
  // chopper, stunts), then the visible menu scene, and render real menu frames while the loading
  // screen is still up — so the reveal lands on the finished menu and the first race does not hitch.
  try {
    if (engine) {
      setLoading(88, 'Compiling race shaders…');
      try { if (typeof engine.warmupRaceShaders === 'function') engine.warmupRaceShaders(); } catch (err) { console.warn('[boot] race shader warmup skipped', err); }
      setLoading(92, 'Compiling menu shaders…');
      engine.warmup(3);
    }
    setLoading(97, 'Almost there…');
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  } catch (err) {
    console.warn('[boot] warmup skipped', err);
  }
  finishLoading();
}

boot().catch((err) => {
  console.error(err);
  hideLoading();
  showError(err && err.message ? err.message : String(err));
});

// Expose a tiny debug handle for the console (read-only usage)
window.__horizon = {
  get engine() { return engine; },
  get mp() { return mp; },
  get storage() { return storage; },
};
