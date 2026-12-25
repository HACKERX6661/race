// Pass 3 — wire panels (Shop / Quests / Account / Settings) into main.js + apply settings.
const fs = require('fs');
const MISS = [];
let s = fs.readFileSync('src/main.js', 'utf8');
function rep(a, b, opt = {}) {
  if (!s.includes(a)) { MISS.push(JSON.stringify(a.slice(0, 100))); return; }
  s = opt.all ? s.split(a).join(b) : s.replace(a, () => b);
}

// 1. imports
rep("import { Multiplayer, normalizeCode } from './core/multiplayer.js';",
  "import { Multiplayer, normalizeCode } from './core/multiplayer.js';\nimport { initPanels } from './ui/panels.js';\nimport { settings } from './core/settings.js';");

// 2. routes
rep("const VIEW_IDS = { menu: 'view-menu', garage: 'view-garage', pass: 'view-pass', online: 'view-online' };",
  "const VIEW_IDS = { menu: 'view-menu', garage: 'view-garage', shop: 'view-shop', quests: 'view-quests', pass: 'view-pass', online: 'view-online' };");

rep("let activeRace = null; // { online, mapId }",
  "let activeRace = null; // { online, mapId }\nlet panels = null; // Shop / Quests / Account / Settings UI (src/ui/panels.js)\nlet raceStats = { crashes: 0, shortcuts: 0, nitro: 0 }; // per-race counters fed to the quest system");

rep(`  if (nav) nav.classList.remove('hidden');

  // Leaving race mode → back to menu attract scene`,
`  if (nav) nav.classList.remove('hidden');
  if (panels) panels.onRoute(route);

  // Leaving race mode → back to menu attract scene`);

rep(`  } else if (route === 'online') {
    if (engine) engine.showMenu(menuArgs());
    const nameInput = $('online-name');`,
`  } else if (route === 'shop') {
    if (engine) engine.showMenu(menuArgs());
  } else if (route === 'quests') {
    if (engine) engine.showMenu(menuArgs());
  } else if (route === 'online') {
    if (engine) engine.showMenu(menuArgs());
    const nameInput = $('online-name');`);

// 3. race lifecycle: reset stats
rep("  activeWeather = { id: weatherId };\n  activeRace = { online, mapId, weather: weatherId, botDifficulty };",
  "  activeWeather = { id: weatherId };\n  activeRace = { online, mapId, weather: weatherId, botDifficulty };\n  raceStats = { crashes: 0, shortcuts: 0, nitro: 0 };");

// 4. event hooks
rep("  if (ev.type === 'crash') {\n    const intensity = Math.max(0.1, Math.min(1, ev.intensity || 0.3));",
  "  if (ev.type === 'crash') {\n    raceStats.crashes += 1;\n    const intensity = Math.max(0.1, Math.min(1, ev.intensity || 0.3));");
rep("  } else if (ev.type === 'shortcutFound') {\n    pushToast(",
  "  } else if (ev.type === 'shortcutFound') {\n    raceStats.shortcuts += 1;\n    pushToast(");

// 5. frame hook: accumulate boost seconds
rep("  if (hud.mode === 'race' && activeRace) {\n    updateHud(hud, 0.016);",
  "  if (hud.mode === 'race' && activeRace) {\n    if (hud.boosting) raceStats.nitro += 0.016;\n    updateHud(hud, 0.016);");

// 6. finish hook → quests
rep("  announceQuests(storage.addQuest('races', 1));\n  renderQuests();",
  "  announceQuests(storage.addQuest('races', 1));\n  renderQuests();\n  announcePanelQuests(panels ? panels.trackRace(res, raceStats) : []);");

rep("function announceQuests(list) {",
`function announcePanelQuests(list) {
  for (const q of list || []) {
    pushToast({ kind: 'credits', icon: '★', title: \`Quest complete: \${q.title}\`, text: \`Claim +\${q.reward.toLocaleString()} cr · \${q.xp || 0} XP on the Quests page.\`, ms: 4200 });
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

function announceQuests(list) {`);

// 7. boot: init panels before renderProfileStrip
rep("  bindDev();\n  renderProfileStrip();",
`  bindDev();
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
  renderProfileStrip();`);

fs.writeFileSync('src/main.js', s);
console.log('p3 misses:', MISS.length ? MISS.join('\n') : 'none');
