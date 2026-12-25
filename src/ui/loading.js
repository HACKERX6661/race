// Boot loading screen controller.
// The screen itself (markup + critical CSS) is inline in index.html, so it paints on the very first
// frame — before the CSS and JS bundles have even finished downloading. This module only drives its
// milestones from boot() in main.js: setLoading(percent, label) → finishLoading() → fade out, or
// hideLoading() when the 3D engine cannot start (the renderer-error panel takes over).
const $id = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);

let done = false;
let shown = 0;
let target = 0;
let raf = 0;
let outTimer = 0;

function paint() {
  raf = 0;
  const fill = $id('boot-fill');
  const pct = $id('boot-pct');
  if (!fill || !pct) return;
  // ease toward the target so quick milestones do not snap
  shown += (target - shown) * 0.35;
  if (target - shown < 0.6) shown = target;
  fill.style.width = shown.toFixed(1) + '%';
  pct.textContent = Math.round(shown) + '%';
  if (shown < target) raf = requestAnimationFrame(paint);
}

/** Set the loading progress (0–100, never goes backwards) and the current step label. */
export function setLoading(pct, label) {
  if (done) return;
  const next = Math.max(0, Math.min(100, Number(pct) || 0));
  if (next > target) target = next;
  if (label) {
    const step = $id('boot-step');
    if (step) step.textContent = label;
  }
  const screen = $id('boot-screen');
  if (!screen) return;
  screen.classList.add('is-active');
  if (!raf) raf = requestAnimationFrame(paint);
}

/** Progress reaches 100 %, the screen fades out over the already-rendered menu and is removed. */
export function finishLoading() {
  if (done) return;
  done = true;
  target = 100;
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  const fill = $id('boot-fill');
  const pct = $id('boot-pct');
  const step = $id('boot-step');
  if (fill) fill.style.width = '100%';
  if (pct) pct.textContent = '100%';
  if (step) step.textContent = 'Ready';
  const screen = $id('boot-screen');
  document.body.classList.remove('booting');
  if (!screen) return;
  // Wait two frames (plus a beat) so the first finished menu frame is already on screen underneath
  // the fading loading screen — the reveal never flashes a half-built scene.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    outTimer = setTimeout(() => {
      screen.classList.add('is-out');
      outTimer = setTimeout(() => { if (screen.parentNode) screen.parentNode.removeChild(screen); }, 700);
    }, 140);
  }));
}

/** Hide immediately without the fade (boot failed → the error panel is shown instead). */
export function hideLoading() {
  done = true;
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  if (outTimer) { clearTimeout(outTimer); outTimer = 0; }
  const screen = $id('boot-screen');
  if (screen && screen.parentNode) screen.parentNode.removeChild(screen);
  if (typeof document !== 'undefined') document.body.classList.remove('booting');
}

/** True while the loading screen is still on page (used by tests). */
export function isLoadingVisible() {
  const screen = $id('boot-screen');
  return !!screen && !screen.classList.contains('is-out');
}
