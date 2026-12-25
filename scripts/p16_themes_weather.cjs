// Per-route visual identity + weather that changes during the race.
// 1) mapCatalog.js: ROUTE_MOODS (8 moods, one per route index inside every biome), colour helpers,
//    skyForRoute() → each route gets its own shifted sky, cloud layout and haze; buildGenerated()
//    stores mood / moodDef / skyDef / thumb (menu gradient) and a mood-based badge.
// 2) catalog.js + mapPicker.js: route cards paint the mood gradient behind the route shape.
// 3) genMap.js: builds the map with the route's own sky, fog, sun, hemi and themed terrain/road/rails.
// 4) gameEngine.js + main.js: weather rolls to a second and third weather mid-race (with a banner).
const fs = require('fs');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };
const edits = []; // {file, a, b, label} applied only after every anchor is verified
const add = (file, a, b, label, all = false) => edits.push({ file, a, b, label, all });

// ============================================================ mapCatalog.js
add('src/world/mapCatalog.js',
`export const WEATHER_LABEL = { clear: 'CLEAR', overcast: 'CLOUDY', rain: 'RAIN', fog: 'FOG', golden: 'GOLDEN', dust: 'DUST' };
`,
`export const WEATHER_LABEL = { clear: 'CLEAR', overcast: 'CLOUDY', rain: 'RAIN', fog: 'FOG', golden: 'GOLDEN', dust: 'DUST' };

// ---------------------------------------------------------------------
// Route moods — every route index (1..8) inside a biome gets its own look, so the 8 routes of a
// biome never read as the same map: different sky colours, cloud cover, haze, terrain/road tone,
// scenery density and rock count. Index 0 is the biome's authored look, untouched.
//   hue        sky hue rotation (°)        sat/lum   sky saturation / lightness multiplier
//   cloud      cloud-cover multiplier      ground    terrain & shoulder tone multiplier
//   groundHue  terrain hue rotation (°)    density / rocks   scenery / rock multipliers
// ---------------------------------------------------------------------
export const ROUTE_MOODS = [
  { name: 'classic',  label: 'CLEAR DAY',    hue: 0,   sat: 1,    lum: 1,    cloud: 1,   ground: 1,    groundHue: 0,   density: 1,    rocks: 1 },
  { name: 'dusk',     label: 'DUSK',         hue: -30, sat: 1.12, lum: 0.8,  cloud: 1.15, ground: 0.82, groundHue: -14, density: 1,    rocks: 1 },
  { name: 'dawn',     label: 'DAWN',         hue: 24,  sat: 1.08, lum: 0.9,  cloud: 0.9, ground: 0.92, groundHue: 10,  density: 0.9,  rocks: 1 },
  { name: 'storm',    label: 'STORM FRONT',  hue: -14, sat: 0.42, lum: 0.7,  cloud: 1.7, ground: 0.74, groundHue: -8,  density: 1.2,  rocks: 1.15 },
  { name: 'haze',     label: 'HEAT HAZE',    hue: 10,  sat: 0.78, lum: 1.08, cloud: 0.6, ground: 1.08, groundHue: 6,   density: 0.7,  rocks: 1.25 },
  { name: 'twilight', label: 'TWILIGHT',     hue: -52, sat: 1.18, lum: 0.62, cloud: 1.0, ground: 0.68, groundHue: -24, density: 0.95, rocks: 1 },
  { name: 'noon',     label: 'HIGH NOON',    hue: 12,  sat: 1.22, lum: 1.12, cloud: 0.8, ground: 1.1,  groundHue: 8,   density: 0.8,  rocks: 0.85 },
  { name: 'ember',    label: 'EMBER SUNSET', hue: -18, sat: 1.28, lum: 0.86, cloud: 1.25, ground: 0.88, groundHue: -18, density: 1.05, rocks: 1.05 },
];

// ---- small colour helpers (hex string '#rrggbb' or 0xRRGGBB number → '#rrggbb') ----
function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}
function rgbToHsl(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (mx === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return [h, s, l];
}
function hslToHex(h, s, l) {
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let r, g, b;
  if (s === 0) r = g = b = l;
  else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3); g = hue2rgb(p, q, h); b = hue2rgb(p, q, h - 1 / 3);
  }
  const to = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
  return '#' + to(r) + to(g) + to(b);
}
const normHex = (c) => (typeof c === 'number' ? '#' + ((c >>> 0) & 0xffffff).toString(16).padStart(6, '0') : String(c || '#808080'));
/** Rotate hue (deg) and scale saturation / lightness of a colour. Returns '#rrggbb'. */
export function shiftHex(color, hueDeg = 0, satMul = 1, lumMul = 1) {
  const hex = normHex(color);
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  return hslToHex((h + hueDeg / 360 + 1) % 1, Math.min(1, Math.max(0, s * satMul)), Math.min(1, Math.max(0, l * lumMul)));
}
/** Same shift for a 'r,g,b' tint string (cloud / haze colours). */
export function shiftRgbCsv(csv, lumMul = 1, satMul = 1) {
  const parts = String(csv || '').split(',').map((v) => Number(v.trim()));
  if (parts.length !== 3 || parts.some((v) => !Number.isFinite(v))) return csv;
  const [h, s, l] = rgbToHsl(parts[0] / 255, parts[1] / 255, parts[2] / 255);
  const hex = hslToHex(h, Math.min(1, Math.max(0, s * satMul)), Math.min(1, Math.max(0, l * lumMul)));
  const [r, g, b] = hexToRgb(hex);
  return [r, g, b].map((v) => Math.round(v * 255)).join(',');
}

const _routeSky = new Map();
/** Sky definition for a specific route (biome + route index): the biome sky re-tinted with that route's mood. */
export function skyForRoute(biomeId, i = 0) {
  const key = biomeId + ':' + (i | 0);
  if (_routeSky.has(key)) return _routeSky.get(key);
  const biome = BIOME_BY_ID[biomeId] || BIOME_BY_ID.savanna;
  const base = SKIES[biome.sky] || Object.values(SKIES)[0];
  const idx = ((i % ROUTE_MOODS.length) + ROUTE_MOODS.length) % ROUTE_MOODS.length;
  const m = ROUTE_MOODS[idx];
  const bIdx = Math.max(0, BIOMES.findIndex((b) => b.id === biome.id));
  const out = {
    ...base,
    stops: base.stops.map(([t, hex]) => [t, shiftHex(hex, m.hue, m.sat, m.lum)]),
    clouds: base.clouds ? {
      ...base.clouds,
      count: Math.max(3, Math.round(base.clouds.count * m.cloud)),
      alpha: Math.min(0.72, Math.max(0.12, base.clouds.alpha * (0.72 + 0.34 * m.cloud))),
      tint: shiftRgbCsv(base.clouds.tint, 0.9 + 0.12 * m.lum, m.sat),
      shade: shiftRgbCsv(base.clouds.shade, 0.78 + 0.2 * m.lum, m.sat),
      // different cloud layout per route (never the same cloud pattern on two routes)
      seed: ((base.clouds.seed || 101) + (bIdx + 1) * 53 + (idx + 1) * 137) % 9973,
    } : null,
    haze: base.haze ? {
      ...base.haze,
      rgb: shiftRgbCsv(base.haze.rgb, m.lum, m.sat),
      alpha: Math.min(0.72, base.haze.alpha * (0.82 + 0.24 * m.cloud)),
    } : null,
  };
  _routeSky.set(key, out);
  return out;
}
`,
  'ROUTE_MOODS + helpers');

add('src/world/mapCatalog.js',
`      const landmark = landmarks[(i + Math.floor(rng() * landmarks.length)) % landmarks.length];
`,
`      const landmark = landmarks[(i + Math.floor(rng() * landmarks.length)) % landmarks.length];
      // Per-route visual identity: its own mood (sky, cloud cover, haze, ground tone, scenery density)
      const mood = ROUTE_MOODS[i % ROUTE_MOODS.length];
      const skyDef = skyForRoute(biome.id, i);
      const s0 = skyDef.stops[0] ? skyDef.stops[0][1] : '#5b7fae';
      const sH = skyDef.stops[4] ? skyDef.stops[4][1] : (skyDef.stops[skyDef.stops.length - 1] || [0, '#c9b88a'])[1];
      const thumb = {
        top: s0,
        horizon: sH,
        ground: shiftHex(biome.fog[0], mood.groundHue, mood.sat * 0.9, Math.min(1.12, mood.ground * 0.62)),
      };
`,
  'buildGenerated mood');

add('src/world/mapCatalog.js',
`        preview: routePreview(layout.points), closed: true,
`,
`        preview: routePreview(layout.points), closed: true,
        mood: mood.name, moodLabel: mood.label, moodDef: mood, skyDef, thumb,
`,
  'buildGenerated descriptor fields');

add('src/world/mapCatalog.js',
`        badge: \`\${biome.isNight ? 'NIGHT' : (w === 'golden' ? 'GOLDEN HOUR' : w === 'rain' ? 'WET' : w === 'fog' ? 'MIST' : w === 'dust' ? 'DUST' : w === 'overcast' ? 'OVERCAST' : 'DAY')} · \${biome.label.toUpperCase()}\`,`,
`        badge: \`\${mood.label} · \${biome.label.toUpperCase()}\`,`,
  'buildGenerated badge');

// ============================================================ catalog.js
add('src/core/catalog.js',
`  preview: m.preview || null,
  estLen: m.estLen || null,
  landmark: m.landmark || null,
}));`,
`  preview: m.preview || null,
  thumb: m.thumb || null,
  moodLabel: m.moodLabel || null,
  estLen: m.estLen || null,
  landmark: m.landmark || null,
}));`,
  'MAPS thumb');

// ============================================================ mapPicker.js
add('src/ui/mapPicker.js',
`      <div class="map-card-visual \${m.visual}">`,
`      <div class="map-card-visual \${m.visual}"\${m.thumb ? \` style="background: linear-gradient(180deg, \${esc(m.thumb.top)} 0%, \${esc(m.thumb.horizon)} 56%, \${esc(m.thumb.ground)} 100%)"\` : ''}>`,
  'routeCard thumb gradient');

// ============================================================ genMap.js
add('src/world/genMap.js',
`import { getMapDesc, BIOME_BY_ID, SKIES } from './mapCatalog.js';`,
`import { getMapDesc, BIOME_BY_ID, SKIES, ROUTE_MOODS, shiftHex } from './mapCatalog.js';`,
  'genMap import');

add('src/world/genMap.js',
`const TREE_COLORS = {`,
`// Theme a biome look table with a route mood: terrain / road / shoulder / rails / gantry get a hue and
// lightness shift, scenery density and rock count scale up or down. Returns a new look object.
function themeLook(base, mood) {
  if (!mood) return base;
  const gh = mood.groundHue || 0;
  const g = mood.ground ?? 1;
  const out = { ...base };
  const t0 = base.terrain[0] === 0xffffff ? 0xf2efe6 : base.terrain[0];
  out.terrain = [shiftHex(t0, gh, mood.sat, Math.min(1.25, 0.82 + g * 0.2)), ...base.terrain.slice(1)];
  out.road = shiftHex(base.road, gh * 0.4, mood.sat, Math.min(1.05, 0.86 + g * 0.14));
  out.shoulder = shiftHex(base.shoulder, gh, mood.sat, g);
  if (base.rail) out.rail = { ...base.rail, color: shiftHex(base.rail.color, gh * 0.6, mood.sat, Math.min(1.1, 0.88 + g * 0.12)) };
  if (base.gantry) out.gantry = base.gantry.map((c, i) => shiftHex(c, gh * 0.5, mood.sat, i === 1 ? 1 : Math.min(1.15, 0.85 + g * 0.15)));
  if (base.dust) out.dust = base.dust.map((c) => shiftHex(c, gh * 0.7, mood.sat, Math.min(1.1, 0.8 + g * 0.25)));
  out.density = base.density * mood.density;
  out.rocks = base.rocks * mood.rocks;
  return out;
}

const TREE_COLORS = {`,
  'genMap themeLook');

add('src/world/genMap.js',
`  const skyDef = SKIES[biome.sky];
  const look = LOOK[biome.id] || LOOK.savanna;
`,
`  // Route identity: each route carries its own mood + pre-tinted sky; fall back to the biome's authored look
  const mood = desc.moodDef || ROUTE_MOODS.find((m) => m.name === desc.mood) || null;
  const skyDef = desc.skyDef || SKIES[biome.sky];
  const look = themeLook(LOOK[biome.id] || LOOK.savanna, mood);
`,
  'genMap skyDef + look');

add('src/world/genMap.js',
`  scene.fog = new THREE.Fog(biome.fog[0], biome.fog[1], biome.fog[2]);
  const skyTex = K.makeSkyTexture(skyDef);
  const sky = K.addSky(root, skyTex);
  root.add(new THREE.HemisphereLight(biome.hemi[0], biome.hemi[1], biome.hemi[2]));
  const sunRig = K.addSun(root, { color: biome.sun[0], intensity: biome.sun[1], offset: [biome.sun[2], biome.sun[3], biome.sun[4]], extent: 64, far: 340 });`,
`  const fogCol = mood ? shiftHex(biome.fog[0], mood.hue * 0.8, mood.sat, mood.lum) : biome.fog[0];
  const fogNear = mood ? biome.fog[1] * (0.9 + 0.2 * mood.cloud / 1.5) : biome.fog[1];
  const fogFar = mood ? biome.fog[2] * (0.9 + 0.15 * mood.cloud / 1.5) : biome.fog[2];
  scene.fog = new THREE.Fog(fogCol, fogNear, fogFar);
  const skyTex = K.makeSkyTexture(skyDef);
  const sky = K.addSky(root, skyTex);
  const hemiSky = mood ? shiftHex(biome.hemi[0], mood.hue * 0.5, mood.sat, Math.min(1.1, mood.lum + 0.08)) : biome.hemi[0];
  const hemiGround = mood ? shiftHex(biome.hemi[1], mood.groundHue, mood.sat, mood.ground) : biome.hemi[1];
  root.add(new THREE.HemisphereLight(hemiSky, hemiGround, biome.hemi[2]));
  const sunCol = mood ? shiftHex(biome.sun[0], mood.hue * 0.6, mood.sat, Math.min(1.1, mood.lum + 0.15)) : biome.sun[0];
  const sunRig = K.addSun(root, { color: sunCol, intensity: biome.sun[1], offset: [biome.sun[2], biome.sun[3], biome.sun[4]], extent: 64, far: 340 });`,
  'genMap atmosphere');

add('src/world/genMap.js',
`    weatherPreset: desc.weatherPreset,`,
`    weatherPreset: desc.weatherPreset,
    mood: desc.mood || null,
    skyDef: desc.skyDef || null,`,
  'genMap return mood');

// ============================================================ gameEngine.js
add('src/game/gameEngine.js',
`import { isGeneratedMap } from '../world/mapCatalog.js';`,
`import { isGeneratedMap, getMapDesc } from '../world/mapCatalog.js';`,
  'engine import');

add('src/game/gameEngine.js',
`    // Day/night cycle layered on top of the weather: every race rolls through sunset → night → sunrise
    this.dayCycle = createDayCycle(this.scene, this.map, { weather: this.weatherFx.id });
`,
`    // Day/night cycle layered on top of the weather: every race rolls through sunset → night → sunrise
    this.dayCycle = createDayCycle(this.scene, this.map, { weather: this.weatherFx.id });
    // Weather sequence for this race: the rolled weather first, then two other weathers from the
    // route's pool in random order — the weather changes while driving (see _cycleWeather).
    this._weatherSeq = (() => {
      const base = this.weatherFx.id;
      const d = getMapDesc(mapId) || null;
      let pool = d && Array.isArray(d.weathers) && d.weathers.length ? d.weathers.slice() : ['clear', 'golden', 'overcast', 'fog', 'rain'];
      pool = pool.filter((w) => w !== base);
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
      }
      return [base, ...pool.slice(0, Math.min(2, pool.length))];
    })();
`,
  'engine weather seq');

add('src/game/gameEngine.js',
`  _disposeWeather() {
    this._disposeDayCycle(); // the day cycle sits on top of the weather, so it has to come off first
    if (this.weatherFx) {
      try { this.weatherFx.dispose(); } catch { /* already gone */ }
      this.weatherFx = null;
    }
  }
`,
`  _disposeWeather() {
    this._disposeDayCycle(); // the day cycle sits on top of the weather, so it has to come off first
    if (this.weatherFx) {
      try { this.weatherFx.dispose(); } catch { /* already gone */ }
      this.weatherFx = null;
    }
  }

  /** Mid-race weather change: swap the weather effect for the next one in the race's sequence and
   *  rebuild the day/night cycle on top of it at the same time of day (so the clock never jumps). */
  _cycleWeather() {
    const race = this.race;
    if (!race || !race.weatherSeq || race.weatherSeq.length < 2 || !this.map) return;
    const hour = this.dayCycle ? this.dayCycle.hour : null;
    const idx = ((race.weatherIdx || 0) + 1) % race.weatherSeq.length;
    const id = race.weatherSeq[idx];
    try {
      this._disposeWeather();
      this.weatherFx = applyWeather(this.scene, this.map, id);
      this.dayCycle = createDayCycle(this.scene, this.map, { weather: id, startHour: hour });
    } catch (err) {
      console.warn('[weather] change failed', err);
      return;
    }
    race.weatherIdx = idx;
    race.weather = { id, name: this.weatherFx.name, short: this.weatherFx.short };
    race.weatherExposure = this.weatherFx.exposure;
    race.weatherT = 0;
    race.weatherNext = 32 + Math.random() * 18;
    if (this.onEvent) this.onEvent({ type: 'weather', id, name: this.weatherFx.name, short: this.weatherFx.short });
  }
`,
  'engine _cycleWeather');

add('src/game/gameEngine.js',
`      weather: { id: this.weatherFx.id, name: this.weatherFx.name, short: this.weatherFx.short },
      weatherExposure: this.weatherFx.exposure,
`,
`      weather: { id: this.weatherFx.id, name: this.weatherFx.name, short: this.weatherFx.short },
      weatherExposure: this.weatherFx.exposure,
      weatherSeq: this._weatherSeq || [this.weatherFx.id],
      weatherIdx: 0,
      weatherT: 0,
      weatherNext: 30 + Math.random() * 16,
`,
  'engine race literal weather fields');

add('src/game/gameEngine.js',
`          race.time += dt;
          race.launchT = (race.launchT || 0) + dt;
`,
`          race.time += dt;
          race.launchT = (race.launchT || 0) + dt;
          // Weather changes during the round: every 30–48 s of driving the next weather rolls in
          race.weatherT = (race.weatherT || 0) + dt;
          if (race.weatherT >= (race.weatherNext || 40)) this._cycleWeather();
`,
  'engine weather timer');

// ============================================================ main.js
add('src/main.js',
`  } else if (ev.type === 'finalLap') {`,
`  } else if (ev.type === 'weather') {
    showBanner(\`WEATHER CHANGE — \${String(ev.name || '').toUpperCase()}\`, 2200);
  } else if (ev.type === 'finalLap') {`,
  'main weather banner');

// ============================================================ apply (verify everything first)
const byFile = new Map();
for (const e of edits) {
  must(fs.existsSync(e.file), 'missing file ' + e.file);
  if (!byFile.has(e.file)) byFile.set(e.file, fs.readFileSync(e.file, 'utf8'));
  const s = byFile.get(e.file);
  const n = s.split(e.a).length - 1;
  must(n >= 1, `${e.file}: anchor not found [${e.label}]`);
  if (!e.all) must(n === 1, `${e.file}: anchor not unique (${n}) [${e.label}]`);
  byFile.set(e.file, s.split(e.a).join(e.b));
  console.log('ok anchor', e.file, e.label);
}
for (const [file, s] of byFile) { fs.writeFileSync(file, s); console.log('patched', file); }
console.log('p16 done');
