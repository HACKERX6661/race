// Boot preload. Runs while the loading screen is up (see boot() in main.js) so that by the time the
// menu appears, everything the game can load up front is already in memory:
//   • every route of the catalog (all 101 descriptors) and, for the 96 generated routes, the full
//     road/track spline (Catmull-Rom curve + arc-length sampled frames) — cached for the session,
//     so a map build never re-samples a road (see primeRouteSpline in genMap.js)
//   • every car body style used by the roster — one full CarVisual per style, built once and thrown
//     away again, which fills the shared geometry / material / paint / rim / tyre caches used by
//     the garage, the shop previews and the race cars
//   • the shop: the shop tabs are rendered once into their (hidden) panel so every card, price,
//     filter and pack is already built before the shop is opened the first time
//   • the web fonts (so labels never swap or reflow after the reveal)
// What cannot be held in memory is the 3D scenery of all 101 routes at once (≈ 35 MB of GPU
// textures per route → ≈ 3.5 GB): the scenery of the chosen route is built on demand, with its
// road data, textures and GPU programs already warm; the route shaders are compiled at boot by
// engine.warmupRouteShaders (see main.js).
import * as THREE from 'three';
import { BODY_STYLES } from './roster.js';
import { MAP_CATALOG, isGeneratedMap } from '../world/mapCatalog.js';
import { primeRouteSpline } from '../world/genMap.js';
import { CarVisual } from '../world/carFactory.js';

const nextFrame = () => new Promise((resolve) => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
  else setTimeout(resolve, 0);
});

/**
 * Preload the static part of the game. `onStep(fraction 0..1, label)` drives the loading bar.
 * Never throws for a single failed piece — those are reported through `onWarn` and simply stay lazy.
 */
export async function preloadAll({ onStep = () => {}, onWarn = () => {}, onWarmShop = null } = {}) {
  const report = { routes: 0, roads: 0, styles: 0, shop: false, fonts: false };
  const total = MAP_CATALOG.length;

  // 1) Routes: walk the whole catalog and precompute every generated road spline (the 5 handcrafted
  //    maps build their own layouts inside their builders). Chunked so the loading bar can paint.
  for (let i = 0; i < total; i++) {
    const m = MAP_CATALOG[i];
    if (!m || !m.id) { onWarn('route #' + i); continue; }
    report.routes++;
    if (isGeneratedMap(m.id)) {
      try { if (primeRouteSpline(m.id)) report.roads++; } catch (err) { onWarn('road ' + m.id, err); }
    }
    if (i % 8 === 0) {
      onStep((i / Math.max(1, total)) * 0.05, `Preloading roads & tracks ${i + 1}/${total}…`);
      await nextFrame();
    }
  }

  // 2) Car models: build every body style once (with default paint, kit, rims and tyres) so the
  //    shared caches hold all geometries, materials and textures. The temp scene is never rendered.
  const styles = BODY_STYLES.slice();
  const warm = new THREE.Scene();
  for (let i = 0; i < styles.length; i++) {
    const style = styles[i];
    onStep(0.06 + (i / styles.length) * 0.66, `Preloading car models ${i + 1}/${styles.length}…`);
    await nextFrame();
    let car = null;
    try {
      car = new CarVisual(style, {});
      car.group.visible = false;
      warm.add(car.group);
      // one update tick builds the wheel / rim / tyre meshes (they are created lazily)
      car.update(0.016, { speed: 0, braking: false, boosting: false, roll: 0, pitch: 0 });
      report.styles++;
    } catch (err) { onWarn('car style ' + style, err); }
    try { if (car) { warm.remove(car.group); car.dispose(); } } catch (err) { onWarn('car dispose', err); }
  }

  // 3) Shop: render every shop tab once into the (still hidden) panel so the cards, prices and
  //    filters exist before the first click on Shop (the DOM work happens behind the loading screen).
  onStep(0.74, 'Preloading shop…');
  await nextFrame();
  try {
    if (typeof onWarmShop === 'function') { onWarmShop(); report.shop = true; }
  } catch (err) { onWarn('shop', err); }

  // 4) Fonts: wait for every declared face so text never reflows after the reveal
  onStep(0.88, 'Preloading fonts…');
  try {
    if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]);
      report.fonts = true;
    }
  } catch (err) { onWarn('fonts', err); }

  onStep(1, `Preloaded ${report.routes} routes · ${report.roads} roads · ${styles.length} car models`);
  await nextFrame();
  return report;
}
