// Pass 1b — main.js: Random route, key remap (Shift boost / Space drift), free-look + context menu.
const fs = require('fs');
const MISS = [];
let s = fs.readFileSync('src/main.js', 'utf8');
function rep(a, b, opt = {}) {
  if (!s.includes(a)) { MISS.push(JSON.stringify(a.slice(0, 90))); return; }
  s = opt.all ? s.split(a).join(b) : s.replace(a, () => b);
}

// ---- map cards with Random ----
rep("    grid.innerHTML = MAPS.map((m) => `",
`    const randomCard = \`
      <button id="map-card-random" class="map-card map-card-random" type="button" data-map="random">
        <div class="map-card-visual visual-random">
          <div class="map-badge">RANDOM · EVERY RACE</div>
        </div>
        <div class="map-card-body">
          <div class="map-card-title">Random route</div>
          <p>A different map and weather every race. Pick a specific route only when you want it locked in.</p>
          <div class="map-tags"><span>Fresh each race</span><span>All biomes</span><span>Default</span></div>
        </div>
      </button>\`;
    grid.innerHTML = randomCard + MAPS.map((m) => \``);

rep(`function selectMap(mapId) {
  if (!MAP_IDS.includes(mapId)) return;
  storage.setMap(mapId);
  renderMenuView();
  if (engine && engine.mode !== 'race') {
    try {
      engine.loadMap(mapId);
      engine.showMenu(menuArgs());
    } catch (err) {
      console.warn('[map] switch failed', err);
    }
  }
}`,
`function selectMap(mapId) {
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
}`);

rep(`  const current = MAP_IDS.includes(storage.state.map) ? storage.state.map : 'savanna';
  const active = MAPS.find((m) => m.id === current) || MAPS[0];
  setText($('hero-map-tag'), active.tag);
  for (const m of MAPS) {
    const el = $(\`map-card-\${m.id}\`);
    if (el) el.classList.toggle('active', m.id === current);
  }`,
`  const manual = storage.manualMap();
  const current = manual || 'random';
  const active = manual ? (MAPS.find((m) => m.id === manual) || MAPS[0]) : null;
  setText($('hero-map-tag'), active ? active.tag : 'RANDOM ROUTE · MAP + WEATHER ROLLED EVERY RACE');
  const rndEl = $('map-card-random');
  if (rndEl) rndEl.classList.toggle('active', current === 'random');
  for (const m of MAPS) {
    const el = $(\`map-card-\${m.id}\`);
    if (el) el.classList.toggle('active', m.id === current);
  }`);

rep(`  // Random map + random weather for every new race; a wreck restart replays the same level and weather
  let mapId = o.mapId || devForce.mapId;
  if (!MAP_IDS.includes(mapId)) {
    const pool = MAP_IDS.filter((m) => m !== lastRaceMap);
    mapId = pool[Math.floor(Math.random() * pool.length)] || MAP_IDS[0];
  }
  lastRaceMap = mapId;`,
`  // Route: online start opts / dev override first, then an explicit manual pick, else Random.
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
  lastRaceMap = mapId;`);

rep("  return { style: car.modelStyle, paint: look.paint, mapId: storage.state.map };",
    "  return { style: car.modelStyle, paint: look.paint, mapId: storage.manualMap() || (MAP_IDS.includes(storage.state.map) ? storage.state.map : 'savanna') };");
rep("  return { mapId: storage.state.map, carSpec: car, look: lookForCar(car.id) };",
    "  return { mapId: storage.manualMap() || (MAP_IDS.includes(storage.state.map) ? storage.state.map : 'savanna'), carSpec: car, look: lookForCar(car.id) };");

// ---- key remap: Shift = boost, Space = drift ----
rep(`    Space: 'nitro',
    ShiftLeft: 'drift', ShiftRight: 'drift',`,
`    Space: 'drift', // Space = drift / handbrake
    ShiftLeft: 'nitro', ShiftRight: 'nitro', // Shift = boost / nitro`);

// ---- free look + context menu ----
rep("function bindTouch() {",
`// =====================================================================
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

function bindTouch() {`);

rep("function leaveRace() {\n  ui.hud.classList.add('hidden');",
    "function leaveRace() {\n  endFreeLook();\n  ui.hud.classList.add('hidden');");
rep("  const next = typeof force === 'boolean' ? force : !engine.paused;\n  engine.paused = next;\n  if (next) {",
    "  const next = typeof force === 'boolean' ? force : !engine.paused;\n  if (next) endFreeLook();\n  engine.paused = next;\n  if (next) {");
rep("function handleFinish(res) {", "function handleFinish(res) {\n  endFreeLook();");
rep("  bindKeyboard();", "  bindKeyboard();\n  bindFreeLook();");

fs.writeFileSync('src/main.js', s);
console.log('p1_ui misses:', MISS.length ? MISS.join('\n') : 'none');
