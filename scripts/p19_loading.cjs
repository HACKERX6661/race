// Boot loading screen: inline markup + critical CSS in index.html (paints before any bundle), driven
// by src/ui/loading.js from boot() in main.js, plus GameEngine.warmup() (shader pre-compile + real
// menu frames rendered while the screen is still up, so the reveal lands on the finished menu).
const fs = require('fs');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };
function patch(file, pairs) {
  let s = fs.readFileSync(file, 'utf8');
  for (const [a, b, label] of pairs) {
    const n = s.split(a).length - 1;
    must(n === 1, `${file}: anchor [${label}] found ${n}x`);
    s = s.split(a).join(b);
  }
  fs.writeFileSync(file, s);
  console.log('patched', file);
}

// ============================================================ index.html
const BOOT_CSS = `    <!-- Boot loading screen (inline critical CSS: paints before the stylesheet/bundle arrive) -->
    <style>
      html, body { margin: 0; background: #05080f; }
      body.booting { overflow: hidden; }
      #boot-screen {
        position: fixed; inset: 0; z-index: 9999; display: flex; align-items: center; justify-content: center;
        background: radial-gradient(1100px 680px at 50% 36%, #17253f 0%, #0a1222 46%, #05080f 100%);
        color: #f4f7fb; padding: 24px;
        font-family: "Barlow Condensed", "Arial Narrow", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
        transition: opacity .6s ease, visibility .6s ease;
      }
      #boot-screen.is-out { opacity: 0; visibility: hidden; pointer-events: none; }
      .boot-card { width: min(540px, 88vw); display: flex; flex-direction: column; gap: 14px; }
      .boot-sub { font-size: 12px; letter-spacing: .26em; text-transform: uppercase; color: #93a3bd; }
      .boot-mark { font-size: clamp(38px, 8vw, 64px); font-weight: 800; letter-spacing: .035em; line-height: .92; text-transform: uppercase; }
      .boot-mark span { color: #ff8a1f; }
      .boot-track { height: 8px; border-radius: 99px; background: rgba(255, 255, 255, .09); overflow: hidden; margin-top: 6px; }
      #boot-fill { height: 100%; width: 5%; border-radius: 99px; background: linear-gradient(90deg, #ff6a00, #ffb347); box-shadow: 0 0 18px rgba(255, 138, 31, .55); transition: width .45s cubic-bezier(.2, .7, .2, 1); }
      .boot-row { display: flex; justify-content: space-between; align-items: center; gap: 14px; font-size: 13px; letter-spacing: .1em; text-transform: uppercase; color: #c9d3e4; }
      .boot-row .boot-state { display: inline-flex; align-items: center; gap: 9px; min-width: 0; }
      #boot-step { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #boot-pct { font-variant-numeric: tabular-nums; font-weight: 800; color: #ffb347; }
      .boot-spin { flex: none; width: 13px; height: 13px; border-radius: 50%; border: 2px solid rgba(255, 255, 255, .16); border-top-color: #ff8a1f; animation: bootspin .8s linear infinite; }
      .boot-tip { font-size: 12px; line-height: 1.5; letter-spacing: .03em; color: #74829b; }
      @keyframes bootspin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { .boot-spin { animation: none; } #boot-fill { transition: none; } #boot-screen { transition: none; } }
    </style>
`;
const BOOT_HTML = `    <!-- Boot loading screen: visible from the very first paint; removed by src/ui/loading.js once boot() finishes -->
    <div id="boot-screen" class="is-active" role="status" aria-live="polite" aria-label="Loading Horizon Drive 3D">
      <div class="boot-card">
        <div class="boot-sub">Horizon Drive 3D</div>
        <div class="boot-mark">HORIZON<span>DRIVE</span></div>
        <div class="boot-track" aria-hidden="true"><div id="boot-fill"></div></div>
        <div class="boot-row">
          <span class="boot-state"><i class="boot-spin" aria-hidden="true"></i><span id="boot-step">Loading engine…</span></span>
          <span id="boot-pct">0%</span>
        </div>
        <div class="boot-tip">Preloading routes, cars, renderer and shaders — the game opens as soon as everything is ready.</div>
      </div>
    </div>
`;
patch('index.html', [
  [
    `    <link rel="stylesheet" href="./src/style.css" />\n  </head>\n  <body>\n    <div id="app-shell">`,
    `${BOOT_CSS}    <link rel="stylesheet" href="./src/style.css" />\n  </head>\n  <body class="booting">\n${BOOT_HTML}    <div id="app-shell">`,
    'boot screen head/body',
  ],
]);

// ============================================================ main.js
patch('src/main.js', [
  [
    `import { GameEngine } from './game/gameEngine.js';`,
    `import { GameEngine } from './game/gameEngine.js';\nimport { setLoading, finishLoading, hideLoading } from './ui/loading.js';`,
    'import loading',
  ],
  [
    `async function boot() {
  // Optional GLB models (never fatal: a bad/missing model just falls back to procedural cars/trees)
  try {
    await assets.init();
    assetsOk = true;
  } catch (err) {
    assetsOk = false;
    console.warn('[assets] GLB manifest/loader failed — using procedural models', err);
  }
  updateStatusPills();
`,
    `async function boot() {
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
`,
    'boot start',
  ],
  [
    `  setText($('btn-mute'), storage.state.soundOn ? 'Sound On' : 'Muted');

  // Strict WebGL2 engine boot
  try {
    engine = new GameEngine($('webgl-mount'));
  } catch (err) {
    showError(err && err.message ? err.message : String(err));`,
    `  setText($('btn-mute'), storage.state.soundOn ? 'Sound On' : 'Muted');

  // Strict WebGL2 engine boot
  setLoading(44, 'Starting WebGL2 renderer…');
  try {
    engine = new GameEngine($('webgl-mount'));
  } catch (err) {
    hideLoading(); // the renderer-error panel takes over from the loading screen
    showError(err && err.message ? err.message : String(err));`,
    'boot engine catch',
  ],
  [
    `  engine.onEvent = handleEvent;
  engine.start();
`,
    `  engine.onEvent = handleEvent;
  engine.start();
  setLoading(58, 'Renderer ready');
`,
    'after engine.start',
  ],
  [
    `  updateStatusPills();

  initUi();
}
`,
    `  updateStatusPills();
  setLoading(66, 'Building menus…');

  initUi();
  setLoading(82, 'Building showcase route…');

  // Preload / warm-up: compile shaders and render real menu frames while the loading screen is still
  // up, so the reveal lands on the finished menu — no first-frame stutter, no pop-in.
  try {
    if (engine) {
      setLoading(90, 'Compiling shaders…');
      engine.warmup(3);
    }
    setLoading(97, 'Almost there…');
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  } catch (err) {
    console.warn('[boot] warmup skipped', err);
  }
  finishLoading();
}
`,
    'boot end + warmup',
  ],
  [
    `boot().catch((err) => {
  console.error(err);
  showError(err && err.message ? err.message : String(err));
});`,
    `boot().catch((err) => {
  console.error(err);
  hideLoading();
  showError(err && err.message ? err.message : String(err));
});`,
    'boot catch',
  ],
]);

// ============================================================ gameEngine.js
patch('src/game/gameEngine.js', [
  [
    `  start() {
    if (this.rafId) return;`,
    `  /**
   * Preload / warm-up for the boot loading screen: pre-compile the visible scene's shaders and render
   * a few real frames so the very first frame the player sees is the finished menu, with no
   * shader-compile hitch. Safe to call at any time; never throws.
   */
  warmup(frames = 2) {
    try {
      if (this.renderer && this.scene && this.camera) this.renderer.compile(this.scene, this.camera);
    } catch (err) { console.warn('[warmup] compile failed', err); }
    const n = Math.max(1, Math.min(6, frames | 0));
    for (let i = 0; i < n; i++) {
      try { this._tick(1 / 60); } catch (err) { this._noteRuntimeError(err); }
    }
    try { this.renderer.getContext().finish(); } catch { /* not fatal */ }
    return true;
  }

  start() {
    if (this.rafId) return;`,
    'engine warmup',
  ],
]);
console.log('p19 done');
