// Map catalogue: the 5 handcrafted routes + 96 generated biome routes (12 biomes × 8 routes) = 101 routes.
// Pure data (no THREE / DOM) so storage, roster, shop and the Drive picker can import it anywhere.
// Every generated route has its own seeded star-shaped layout (never self-intersecting), name, weather,
// elevation profile, width, landmark, shortcut flag, sky palette and scenery biome — no two are the same.

export const HANDCRAFTED_MAP_IDS = ['savanna', 'tokyo', 'forest', 'town', 'coast'];

// ---------------------------------------------------------------------
// Sky / atmosphere presets
// ---------------------------------------------------------------------
export const SKIES = {
  savannaDay: {
    // Golden-hour savanna: deep warm blue up high melting into a dust-orange horizon band
    stops: [[0, '#2b4f8f'], [0.2, '#5b7fae'], [0.36, '#a5a189'], [0.47, '#dfbf86'], [0.53, '#f3cd8c'], [0.58, '#d9a35e'], [0.64, '#b9854a'], [1, '#7e5a30']],
    sun: { x: 0.68, y: 0.3, r: 340, core: 'rgba(255,238,196,1)', mid: 'rgba(255,186,104,0.68)' },
    clouds: { count: 18, seed: 101, yMin: 0.08, yMax: 0.32, alpha: 0.38, tint: '255,226,186', shade: '168,132,100', scale: 0.85 },
    haze: { y: 0.5, height: 0.16, rgb: '236,190,126', alpha: 0.52 },
  },
  desertDust: {
    // Red-erg dust storm: amber-grey sky, low blown sun, heavy orange haze
    stops: [[0, '#5c6076'], [0.22, '#98856f'], [0.38, '#cfa06c'], [0.47, '#e8b274'], [0.53, '#f0bc78'], [0.58, '#cf8f52'], [0.64, '#a86a3c'], [1, '#7a4c2a']],
    sun: { x: 0.58, y: 0.3, r: 320, core: 'rgba(255,232,186,1)', mid: 'rgba(255,170,92,0.62)' },
    clouds: { count: 10, seed: 211, yMin: 0.1, yMax: 0.34, alpha: 0.26, tint: '240,206,166', shade: '170,132,100', scale: 1.05 },
    haze: { y: 0.5, height: 0.18, rgb: '236,176,110', alpha: 0.58 },
  },
  coastNoon: {
    stops: [[0, '#1250b8'], [0.22, '#2a76d4'], [0.4, '#63a9e6'], [0.48, '#93c7ee'], [0.52, '#a9d4f2'], [0.56, '#1d6aa6'], [1, '#0a3f70']],
    sun: { x: 0.72, y: 0.16, r: 300, core: 'rgba(255,253,240,1)', mid: 'rgba(255,244,205,0.62)' },
    clouds: { count: 20, seed: 1207, yMin: 0.06, yMax: 0.3, alpha: 0.42, tint: '238,245,250', shade: '150,180,212', scale: 0.8 },
    haze: { y: 0.44, height: 0.1, rgb: '170,208,240', alpha: 0.38 },
  },
  canalDusk: {
    stops: [[0, '#202a5c'], [0.28, '#4a3f86'], [0.44, '#b0658c'], [0.5, '#f09a6a'], [0.54, '#f7c184'], [0.58, '#4f7f96'], [1, '#1f4a66']],
    sun: { x: 0.3, y: 0.4, r: 260, core: 'rgba(255,226,170,1)', mid: 'rgba(255,170,110,0.6)' },
    clouds: { count: 16, seed: 331, yMin: 0.06, yMax: 0.28, alpha: 0.4, tint: '255,206,170', shade: '120,96,140', scale: 0.9 },
    haze: { y: 0.46, height: 0.1, rgb: '240,176,140', alpha: 0.36 },
  },
  alpineClear: {
    stops: [[0, '#0f3d8a'], [0.26, '#2c6cc4'], [0.44, '#6aa8e0'], [0.5, '#bcdcf2'], [0.53, '#e6f1f7'], [0.57, '#8aa0b4'], [1, '#4c5d70']],
    sun: { x: 0.62, y: 0.18, r: 280, core: 'rgba(255,255,248,1)', mid: 'rgba(226,240,255,0.55)' },
    clouds: { count: 16, seed: 431, yMin: 0.08, yMax: 0.3, alpha: 0.46, tint: '244,249,255', shade: '150,176,210', scale: 0.85 },
    haze: { y: 0.45, height: 0.1, rgb: '200,224,246', alpha: 0.4 },
  },
  forestAmber: {
    stops: [[0, '#2c4c86'], [0.28, '#5c7fb4'], [0.44, '#c6b48e'], [0.5, '#f0cf98'], [0.54, '#d8b070'], [0.58, '#6b7a45'], [1, '#38482a']],
    sun: { x: 0.74, y: 0.32, r: 290, core: 'rgba(255,240,204,1)', mid: 'rgba(255,196,120,0.58)' },
    clouds: { count: 18, seed: 541, yMin: 0.06, yMax: 0.3, alpha: 0.36, tint: '250,226,196', shade: '150,140,140', scale: 0.9 },
    haze: { y: 0.45, height: 0.1, rgb: '236,206,164', alpha: 0.34 },
  },
  tokyoNight: {
    stops: [[0, '#03040c'], [0.3, '#0a1026'], [0.46, '#1a2340'], [0.5, '#3a2a52'], [0.53, '#1a1a2c'], [0.58, '#07080f'], [1, '#04050a']],
    sun: { x: 0.7, y: 0.16, r: 170, core: 'rgba(226,236,255,1)', mid: 'rgba(150,170,230,0.4)' },
    clouds: { count: 10, seed: 641, yMin: 0.06, yMax: 0.26, alpha: 0.22, tint: '40,46,70', shade: '12,14,26', scale: 1.0 },
    stars: { count: 420, seed: 77, maxY: 0.42 },
    haze: { y: 0.46, height: 0.08, rgb: '30,34,66', alpha: 0.3 },
  },
  goldenTown: {
    stops: [[0, '#2f5aa8'], [0.26, '#6a86c6'], [0.42, '#e0a878'], [0.5, '#f7cb8f'], [0.54, '#e7a366'], [0.58, '#8a6a4f'], [1, '#4f3a2c']],
    sun: { x: 0.22, y: 0.38, r: 300, core: 'rgba(255,236,196,1)', mid: 'rgba(255,178,110,0.6)' },
    clouds: { count: 20, seed: 741, yMin: 0.08, yMax: 0.32, alpha: 0.42, tint: '255,224,190', shade: '170,130,140', scale: 0.85 },
    haze: { y: 0.46, height: 0.1, rgb: '247,196,150', alpha: 0.36 },
  },
  canyonAmber: {
    stops: [[0, '#2c4a8c'], [0.28, '#6f7fb0'], [0.44, '#d9a57c'], [0.5, '#f3c08d'], [0.54, '#d18a5c'], [0.58, '#8f5638'], [1, '#5a3324']],
    sun: { x: 0.78, y: 0.3, r: 300, core: 'rgba(255,232,190,1)', mid: 'rgba(255,166,104,0.58)' },
    clouds: { count: 14, seed: 841, yMin: 0.06, yMax: 0.28, alpha: 0.32, tint: '250,214,186', shade: '160,110,110', scale: 0.95 },
    haze: { y: 0.45, height: 0.1, rgb: '236,180,136', alpha: 0.36 },
  },
  tundraGrey: {
    stops: [[0, '#4a5a72'], [0.3, '#73849a'], [0.46, '#a8b6c4'], [0.5, '#c9d3dc'], [0.54, '#9fb0bc'], [0.58, '#6f8090'], [1, '#48586a']],
    sun: { x: 0.5, y: 0.22, r: 260, core: 'rgba(240,246,255,0.95)', mid: 'rgba(200,216,236,0.45)' },
    clouds: { count: 26, seed: 941, yMin: 0.05, yMax: 0.34, alpha: 0.5, tint: '226,232,240', shade: '128,140,156', scale: 0.8 },
    haze: { y: 0.44, height: 0.12, rgb: '196,208,220', alpha: 0.46 },
  },
  harborOvercast: {
    stops: [[0, '#3d4a5c'], [0.3, '#5f6f83'], [0.46, '#8b99a9'], [0.5, '#aab6c2'], [0.54, '#7f8d9c'], [0.58, '#586674'], [1, '#3a4652']],
    sun: { x: 0.56, y: 0.2, r: 240, core: 'rgba(236,240,244,0.9)', mid: 'rgba(190,200,212,0.4)' },
    clouds: { count: 28, seed: 1041, yMin: 0.05, yMax: 0.36, alpha: 0.52, tint: '214,222,230', shade: '112,124,138', scale: 0.78 },
    haze: { y: 0.44, height: 0.12, rgb: '176,188,200', alpha: 0.5 },
  },
  tropicBlue: {
    stops: [[0, '#0d47b0'], [0.24, '#1f73d4'], [0.42, '#57a8e8'], [0.5, '#93cdf0'], [0.54, '#b9e0f4'], [0.58, '#2d8fb0'], [1, '#0d587a']],
    sun: { x: 0.66, y: 0.12, r: 300, core: 'rgba(255,255,244,1)', mid: 'rgba(255,246,214,0.6)' },
    clouds: { count: 26, seed: 1141, yMin: 0.06, yMax: 0.28, alpha: 0.44, tint: '244,250,252', shade: '150,186,212', scale: 0.8 },
    haze: { y: 0.44, height: 0.1, rgb: '170,214,240', alpha: 0.36 },
  },
};

export const WEATHER_LABEL = { clear: 'CLEAR', overcast: 'CLOUDY', rain: 'RAIN', fog: 'FOG', golden: 'GOLDEN', dust: 'DUST' };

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

// ---------------------------------------------------------------------
// Biomes — each one drives a route builder, scenery set and atmosphere in genMap.js
// ---------------------------------------------------------------------
export const BIOMES = [
  {
    id: 'savanna', label: 'Savanna', envKind: 'savanna', envIntensity: 0.92, count: 8,
    isNight: false, weathers: ['clear', 'golden', 'dust', 'overcast'], sky: 'savannaDay',
    fog: ['#e2bd84', 140, 900], hemi: [0xffe0b0, 0x8f6236, 0.98], sun: [0xffd49a, 3.6, 58, 74, 30],
    tagline: 'Golden-hour sweepers across dry sand, flat-topped acacias and baobabs',
    tags: ['Fast', 'Rolling', 'Golden'], blurb: 'Dry golden savanna: pale sand and red earth, sparse acacias and baobabs, dust hanging in the low sun.',
    sizes: { r: [175, 235], yBase: [5, 11], yAmp: [3, 7], half: [7.4, 8.8] },
    names: ['Mara Ridge Circuit', 'Acacia Bend', 'Serengeti Sun Loop', 'Baobab Run', 'Kilima Downs', 'Umfolozi Sweep', 'Kopje Ring', 'Mala Mala Drive', 'Tsavo Horizon'],
  },
  {
    id: 'dunes', label: 'Desert Dunes', envKind: 'savanna', envIntensity: 0.95, count: 8,
    isNight: false, weathers: ['dust', 'clear', 'golden'], sky: 'desertDust',
    fog: ['#d99a5e', 120, 820], hemi: [0xffd9a8, 0x9a5c32, 0.94], sun: [0xffc888, 3.5, 62, 66, 26],
    tagline: 'Red-erg dune sea under a dust storm: long crests, cacti and dry scrub',
    tags: ['Drift', 'Dust', 'Flow'], blurb: 'Red-orange dunes with fast crests, sparse cacti and thick orange dust haze on the horizon.',
    sizes: { r: [180, 245], yBase: [6, 12], yAmp: [4, 8], half: [7.2, 8.6] },
    names: ['Empty Quarter Blast', 'Rub al Khali Ring', 'Erg Chebbi Loop', 'Dune Sea Sprint', 'Sossusvlei Curve', 'Wahiba Sands Run', 'Mojave Crest', 'Al Khali Passage', 'Lençóis Drift'],
  },
  {
    id: 'coast', label: 'Coastal Atoll', envKind: 'coast', envIntensity: 0.95, count: 8, sea: true, seaStyle: 'atoll',
    isNight: false, weathers: ['clear', 'golden', 'overcast', 'rain'], sky: 'coastNoon',
    fog: ['#9fc8e6', 230, 1250], hemi: [0xcfe8ff, 0x8a7c5e, 0.88], sun: [0xfff3dc, 3.4, 48, 92, -54],
    tagline: 'A ring highway built on an atoll around a turquoise lagoon',
    tags: ['Ocean', 'High speed', 'Bridges'], blurb: 'A coastal ring road circling a bright lagoon, with sea cliffs outside and guardrails on both sides.',
    sizes: { r: [185, 235], yBase: [10, 14], yAmp: [1.5, 3.5], half: [7.8, 9.2] },
    names: ['Amalfi Cliff Run', 'Costa Brava Loop', 'Big Sur Atoll', 'Positano Ring', 'Cap Ferrat Drive', 'Cinque Terre Sweep', 'Jardim do Mar', 'Pacific Rim Atoll', 'Côte d’Azur Ring'],
  },
  {
    id: 'canal', label: 'Canal City', envKind: 'town', envIntensity: 1.02, count: 8, sea: true, seaStyle: 'canal', flat: true,
    isNight: false, weathers: ['golden', 'fog', 'overcast', 'clear'], sky: 'canalDusk',
    fog: ['#e2a98c', 150, 780], hemi: [0xffd9b8, 0x5a4a4a, 0.82], sun: [0xffc890, 3.0, 40, 70, 52],
    tagline: 'Venice-style lagoon city: bridges, campaniles and waterfront palazzi',
    tags: ['Bridges', 'Landmarks', 'Technical'], blurb: 'A waterfront circuit weaving past pastel palazzi, arched bridges and a campanile above a still canal basin.',
    sizes: { r: [160, 200], yBase: [7, 9], yAmp: [0.8, 1.8], half: [6.8, 7.8] },
    names: ['Lagoon Canal Ring', 'Ponte Vecchio Loop', 'Rialto Causeway', 'San Marco Bridges', 'Burano Waterway', 'Gondola Quays', 'Murano Basin', 'Cannaregio Crossing', 'Dorsoduro Bend'],
  },
  {
    id: 'alpine', label: 'Alpine Pass', envKind: 'forest', envIntensity: 0.9, count: 8,
    isNight: false, weathers: ['clear', 'fog', 'overcast', 'golden'], sky: 'alpineClear',
    fog: ['#c4d9ea', 200, 1150], hemi: [0xd8e8ff, 0x6a7080, 0.86], sun: [0xfff6e2, 3.2, 56, 96, 40],
    tagline: 'High mountain switchbacks under snow-dusted peaks and pine walls',
    tags: ['Elevation', 'Technical', 'Crisp'], blurb: 'A climbing alpine loop with steep rock walls, pine forest and cold clear air.',
    sizes: { r: [165, 215], yBase: [16, 24], yAmp: [6, 11], half: [6.9, 8.0] },
    names: ['Stelvio Pass', 'Col de Turini', 'Grossglockner Ring', 'Transfăgărășan', 'Susten Ascent', 'Furka Ridge', 'Passo Giau', 'Khardung Loop', 'Oberalp Climb'],
  },
  {
    id: 'forest', label: 'Deep Forest', envKind: 'forest', envIntensity: 0.88, count: 8,
    isNight: false, weathers: ['clear', 'overcast', 'fog', 'rain', 'golden'], sky: 'forestAmber',
    fog: ['#d8c8a8', 160, 950], hemi: [0xe6ecdf, 0x4e4a2c, 0.86], sun: [0xffe6bc, 3.0, 46, 88, -50],
    tagline: 'Winding timberline tarmac through redwoods, pines and amber maples',
    tags: ['Forest', 'Sweeping', 'Cool'], blurb: 'A shaded two-lane loop threading between redwoods, pines and turning maples with damp air.',
    sizes: { r: [170, 225], yBase: [5, 10], yAmp: [3, 6], half: [7.0, 8.2] },
    names: ['Black Forest North', 'Redwood Giant Loop', 'Ardennes Traverse', 'Cascade Pines', 'Bavarian Timberline', 'Oregon Mist Ring', 'Sherwood Bend', 'Karelian Pinewood', 'Aokigahara Mist'],
  },
  {
    id: 'tokyo', label: 'Neon Metropolis', envKind: 'tokyo', envIntensity: 1.16, count: 8, flat: true, city: true,
    isNight: true, weathers: ['rain', 'clear', 'fog', 'overcast'], sky: 'tokyoNight',
    fog: ['#121a30', 130, 820], hemi: [0x3a4a7a, 0x141420, 0.75], sun: [0xaac4ff, 1.6, 48, 90, 34],
    tagline: 'Elevated night expressway between neon towers and glowing signage',
    tags: ['Night', 'Neon', 'Wet PBR'], blurb: 'A midnight city ring lined with glass towers, neon pylons and wet reflections on every bend.',
    sizes: { r: [165, 215], yBase: [8, 10], yAmp: [0.6, 1.6], half: [7.6, 8.8] },
    names: ['Shuto C1 Midnight', 'Daikoku PA Loop', 'Wangan Bay Run', 'Shibuya Underpass', 'Shinjuku Neon Ring', 'Akihabara Glow', 'Yokohama Skyway', 'Roppongi Highline', 'Ginza Night Circuit'],
  },
  {
    id: 'town', label: 'Hillside Town', envKind: 'town', envIntensity: 0.95, count: 8,
    isNight: false, weathers: ['golden', 'clear', 'overcast', 'fog'], sky: 'goldenTown',
    fog: ['#e8c49a', 160, 900], hemi: [0xffe2c2, 0x6a5444, 0.86], sun: [0xffd6a0, 3.2, 40, 76, 56],
    tagline: 'Cobbled streets between pastel facades, piazzas and terracotta roofs',
    tags: ['Cobble', 'Golden hour', 'Technical'], blurb: 'A European hillside town loop with pastel houses, café awnings, a plaza tower and warm low sun.',
    sizes: { r: [155, 195], yBase: [7, 12], yAmp: [2, 4.5], half: [6.8, 7.8] },
    names: ['Tuscany Hill Loop', 'Provence Square', 'Santorini Steps', 'Portofino Piazza', 'Cobble Court', 'Verona Old Town', 'Lisbon Alfama', 'Eze Village', 'Valldemossa Ring'],
  },
  {
    id: 'canyon', label: 'Red Canyon', envKind: 'savanna', envIntensity: 0.94, count: 8,
    isNight: false, weathers: ['golden', 'clear', 'dust'], sky: 'canyonAmber',
    fog: ['#e2b48c', 190, 1000], hemi: [0xffe0c4, 0x8a5a3c, 0.86], sun: [0xffe0b4, 3.3, 62, 84, 28],
    tagline: 'Red-rock canyon walls, monoliths and sandstone arches',
    tags: ['Canyon', 'Flowing', 'Amber'], blurb: 'A red sandstone canyon run beneath layered mesas, hoodoos and natural rock arches.',
    sizes: { r: [170, 225], yBase: [5, 10], yAmp: [4, 8], half: [7.2, 8.6] },
    names: ['Monument Valley', 'Grand Canyon Rim', 'Zion Switchbacks', 'Bryce Spire Loop', 'Moab Slickrock', 'Red River Gorge', 'Copper Canyon', 'Canyonlands Edge', 'Sedona Vortex'],
  },
  {
    id: 'tundra', label: 'Fjord Tundra', envKind: 'forest', envIntensity: 0.86, count: 8,
    isNight: false, weathers: ['fog', 'overcast', 'rain', 'clear'], sky: 'tundraGrey',
    fog: ['#b4c2d0', 140, 900], hemi: [0xd0dcea, 0x5a6674, 0.9], sun: [0xe8f0ff, 2.6, 48, 80, -46],
    tagline: 'Moody Nordic fjord road under grey skies and moss-covered lava fields',
    tags: ['Moody', 'Fjord', 'Mist'], blurb: 'A cold northern loop across mossy lava plains, dark pines and mist rolling in from the fjord.',
    sizes: { r: [175, 230], yBase: [8, 13], yAmp: [3, 6], half: [7.0, 8.2] },
    names: ['Icelandic Fjord', 'Lofoten Frost', 'Reykjanes Moss', 'Highlands Route', 'Jotunheimen Pass', 'Tromsø Coast', 'Thingvellir Rift', 'Lapland White', 'Skaftafell Run'],
  },
  {
    id: 'harbor', label: 'Industrial Harbor', envKind: 'coast', envIntensity: 0.9, count: 8, sea: true, seaStyle: 'harbor', flat: true, city: 'docks',
    isNight: false, weathers: ['overcast', 'rain', 'fog', 'golden'], sky: 'harborOvercast',
    fog: ['#aab8c4', 150, 900], hemi: [0xd2dce6, 0x5a5f66, 0.9], sun: [0xf0f4ff, 2.5, 46, 82, 44],
    tagline: 'Container terminals, gantry cranes and dockland quays around a working basin',
    tags: ['Docks', 'Cranes', 'Rain'], blurb: 'A port ring road skirting a deep-water basin with container stacks, cranes and brick warehouses.',
    sizes: { r: [160, 205], yBase: [8, 10], yAmp: [0.6, 1.5], half: [7.6, 8.8] },
    names: ['Rotterdam Docks', 'Busan Container Ring', 'Antwerp Quayside', 'Hamburg Speicherstadt', 'Osaka Bay Docks', 'Marseille Vieux Port', 'Gdańsk Shipyard', 'Singapore Keppel', 'Felixstowe Run'],
  },
  {
    id: 'tropic', label: 'Tropical Lagoon', envKind: 'coast', envIntensity: 0.96, count: 8, sea: true, seaStyle: 'atoll',
    isNight: false, weathers: ['clear', 'rain', 'golden', 'overcast'], sky: 'tropicBlue',
    fog: ['#a6d6ea', 220, 1200], hemi: [0xd6f0ff, 0x7a8a5a, 0.9], sun: [0xfff7de, 3.4, 42, 96, -40],
    tagline: 'Palm-lined island ring road above a shallow coral lagoon',
    tags: ['Palms', 'Island', 'Bright'], blurb: 'A bright tropical island circuit with white-sand shoulders, leaning palms and a shallow turquoise lagoon.',
    sizes: { r: [180, 230], yBase: [9, 13], yAmp: [1.2, 3], half: [7.8, 9.0] },
    names: ['Koh Samui Ring', 'Bora Bora Atoll', 'Phuket Palm Loop', 'Maui Hana Coast', 'Palawan Lagoon', 'Bali Uluwatu', 'Seychelles Ring', 'Fiji Coral Route', 'Maldives Reef Run'],
  },
];

export const BIOME_BY_ID = Object.fromEntries(BIOMES.map((b) => [b.id, b]));

// The five handcrafted routes (always first, ids/names unchanged).
export const HANDCRAFTED_MAPS = [
  {
    id: 'savanna', name: 'Savanna Mountain Highway', badge: 'DAY · HILLS', visual: 'visual-savanna',
    desc: 'Sunlit curves, layered trees, rolling elevation and fast S-bends.', tags: ['Lush', 'Fast', 'Drift-friendly'],
    tag: 'SAVANNA MOUNTAIN HIGHWAY · DAYLIGHT', biome: 'savanna', biomeLabel: 'Savanna', handcrafted: true, isNight: false,
  },
  {
    id: 'tokyo', name: 'Tokyo Expressway', badge: 'NIGHT · WET', visual: 'visual-tokyo',
    desc: 'Wet dark asphalt, elevated expressway, neon signs and crisp skyline.', tags: ['Neon', 'Wet PBR', 'Technical'],
    tag: 'TOKYO EXPRESSWAY · NIGHT · WET', biome: 'tokyo', biomeLabel: 'Neon Metropolis', handcrafted: true, isNight: true,
  },
  {
    id: 'forest', name: 'Redwood & Autumn Pass', badge: 'DAY · AUTUMN', visual: 'visual-forest',
    desc: 'Two-lane mountain tarmac under giant pines and amber maples.', tags: ['Forest', 'Sweeping', 'Elevation'],
    tag: 'REDWOOD & AUTUMN PASS · AFTERNOON', biome: 'forest', biomeLabel: 'Deep Forest', handcrafted: true, isNight: false,
  },
  {
    id: 'town', name: 'European Hillside Town', badge: 'GOLDEN HOUR', visual: 'visual-town',
    desc: 'Cobblestone circuit between pastel facades, plaza fountain and cafe awnings.', tags: ['Cobble', 'Technical', 'Plaza'],
    tag: 'EUROPEAN HILLSIDE TOWN · GOLDEN HOUR', biome: 'town', biomeLabel: 'Hillside Town', handcrafted: true, isNight: false,
  },
  {
    id: 'coast', name: 'Mediterranean Cliffs', badge: 'DAY · OCEAN', visual: 'visual-coast',
    desc: 'Fast cliffside highway beside sparkling ocean, palms and tunnel arches.', tags: ['High speed', 'Ocean', 'Tunnels'],
    tag: 'MEDITERRANEAN CLIFFS · BLUE SKY HIGHWAY', biome: 'coast', biomeLabel: 'Coastal Atoll', handcrafted: true, isNight: false,
  },
];

// ---------------------------------------------------------------------
// Seeded layout generator — star-shaped radial loops (r(θ) > 0 ⇒ never self-intersecting)
// ---------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const round1 = (n) => Math.round(n * 10) / 10;
const LAYOUT_SHAPES = [
  'A flowing outer loop with one long back straight',
  'A technical ring of tight linked bends',
  'A wide sweep circuit with two fast direction changes',
  'A compact rhythm loop of short chicanes',
  'An irregular ring with a climbing outer arc',
];

/** Build the point list + shaping info for one generated route. Pure & deterministic. */
export function makeLayout(biome, i, seed) {
  const rng = mulberry32(seed);
  const s = biome.sizes;
  const N = 13 + Math.floor(rng() * 4);              // 13–16 control points
  const R = s.r[0] + rng() * (s.r[1] - s.r[0]);
  const k1 = 2 + (i % 2);                            // 2 or 3 main lobes
  const k2 = 4 + (i % 3);                            // 4–6
  const k3 = 7 + ((i * 2) % 3);                      // 7–9
  const ph1 = rng() * Math.PI * 2, ph2 = rng() * Math.PI * 2, ph3 = rng() * Math.PI * 2;
  const a1 = 0.13 + rng() * 0.15, a2 = 0.05 + rng() * 0.08, a3 = 0.025 + rng() * 0.04;
  const ex = 0.82 + rng() * 0.4, ez = 0.82 + rng() * 0.4, rot = rng() * Math.PI;
  const yBase = s.yBase[0] + rng() * (s.yBase[1] - s.yBase[0]);
  const yAmp = biome.flat ? 0 : s.yAmp[0] + rng() * (s.yAmp[1] - s.yAmp[0]);
  const phY = rng() * Math.PI * 2, phY2 = rng() * Math.PI * 2;
  const ky = 1 + (i % 3);
  const halfWidth = s.half[0] + rng() * (s.half[1] - s.half[0]);
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const points = [];
  for (let k = 0; k < N; k++) {
    const th = (k / N) * Math.PI * 2;
    const r = R * (1 + a1 * Math.sin(k1 * th + ph1) + a2 * Math.sin(k2 * th + ph2) + a3 * Math.sin(k3 * th + ph3));
    const x0 = Math.cos(th) * r * ex;
    const z0 = Math.sin(th) * r * ez;
    const x = x0 * cr - z0 * sr;
    const z = x0 * sr + z0 * cr;
    const y = yBase + yAmp * (0.62 * Math.sin(ky * th + phY) + 0.38 * Math.sin((ky + 2) * th + phY2));
    points.push([round1(x), round1(y), round1(z)]);
  }
  return {
    points, N, R: Math.round(R), halfWidth: Math.round(halfWidth * 10) / 10, seed,
    shape: LAYOUT_SHAPES[i % LAYOUT_SHAPES.length],
    rot: +rot.toFixed(3), yBase: +yBase.toFixed(1), yAmp: +yAmp.toFixed(1),
  };
}

const LANDMARK_BY_BIOME = {
  savanna: ['pagoda', 'arch', 'tower', 'gate'],
  dunes: ['arch', 'obelisk', 'gate'],
  coast: ['lighthouse', 'arch', 'tower'],
  canal: ['campanile', 'bridge', 'arch'],
  alpine: ['pagoda', 'gate', 'tower', 'obelisk'],
  forest: ['pagoda', 'gate', 'tower', 'arch'],
  tokyo: ['pagoda', 'tower', 'gate', 'arch'],
  town: ['campanile', 'arch', 'gate'],
  canyon: ['pagoda', 'arch', 'obelisk', 'gate'],
  tundra: ['obelisk', 'lighthouse', 'gate'],
  harbor: ['crane', 'tower', 'gate'],
  tropic: ['tiki', 'lighthouse', 'arch'],
};
const LANDMARK_NAME = {
  arch: 'a landmark rock arch spanning the start straight',
  tower: 'a broadcast tower above the back section',
  gate: 'a ceremonial gate over the finish straight',
  lighthouse: 'a striped lighthouse on the outer headland',
  campanile: 'a brick campanile rising over the quayside',
  bridge: 'a stone arch bridge crossing the inner basin',
  obelisk: 'a carved stone obelisk at the halfway crest',
  crane: 'a row of glowing dock cranes beside the container yard',
  tiki: 'a carved island totem overlooking the lagoon',
  pagoda: 'a six-tier pagoda with teal roofs rising on the ridge above the back section',
};
const FEATURE_BY_BIOME = {
  savanna: 'Sparse acacias and baobabs dot dry golden sand beyond the shoulders',
  dunes: 'Red dune crests roll past cacti and wind-bent scrub',
  coast: 'A turquoise lagoon fills the ring, ringed by white guardrails',
  canal: 'Palazzi stand in rows beyond the quay wall, gondolas moored below',
  alpine: 'Pines cling to the rock walls and snowy peaks close in behind them',
  forest: 'Redwoods, oaks and amber maples crowd both sides of the tarmac',
  tokyo: 'Neon pylons, glass towers and billboards bathe the wet road in colour',
  town: 'Pastel houses, awnings and terracotta roofs frame every corner',
  canyon: 'Layered red mesas and hoodoos tower over the road',
  tundra: 'Dark pines and moss-covered lava fields stretch to the grey horizon',
  harbor: 'Container stacks, cranes and brick warehouses surround the basin',
  tropic: 'Leaning palms and white sand separate the road from the shallow reef',
};

/** Normalise a closed route polyline into a 0..100 box (SVG viewBox) for picker previews. */
export function routePreview(points) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, , z] of points) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const span = Math.max(maxX - minX, maxZ - minZ) || 1;
  const ox = (100 - (maxX - minX) / span * 100) / 2;
  const oz = (100 - (maxZ - minZ) / span * 100) / 2;
  return points.map(([x, , z]) => [
    Math.round((ox + (x - minX) / span * 100) * 10) / 10,
    Math.round((oz + (z - minZ) / span * 100) * 10) / 10,
  ]);
}

function buildGenerated() {
  const out = [];
  for (const biome of BIOMES) {
    for (let i = 0; i < biome.count; i++) {
      const seed = hash(`horizon:${biome.id}:${i}:v1`);
      const bi = BIOMES.indexOf(biome);
      const layout = makeLayout(biome, bi, seed);
      const rng = mulberry32(seed ^ 0x9e3779b9);
      const name = biome.names[i % biome.names.length];
      const id = `${biome.id}-${i + 1}`;
      const w = biome.weathers[i % biome.weathers.length];
      const landmarks = LANDMARK_BY_BIOME[biome.id];
      const landmark = landmarks[(i + Math.floor(rng() * landmarks.length)) % landmarks.length];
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
      // Approximate length for menus (closed radial loop ≈ 2π·R·mean radius factor).
      const estLen = Math.round((2 * Math.PI * layout.R * 0.93) / 10) * 10;
      // The first two routes of each biome are hand-tuned standouts and always roll a shortcut.
      const shortcut = i < 2 || rng() > 0.22;
      const desc = `${biome.blurb} ${FEATURE_BY_BIOME[biome.id]}; ${LANDMARK_NAME[landmark]}.`;
      out.push({
        id, name, biome: biome.id, biomeLabel: biome.label,
        index: i + 1, seed, layout,
        curve: layout.points, halfWidth: layout.halfWidth,
        landmark, shortcut,
        preview: routePreview(layout.points), closed: true,
        mood: mood.name, moodLabel: mood.label, moodDef: mood, skyDef, thumb,
        weatherPreset: biome.weathers[0], weathers: biome.weathers, currentWeather: w,
        envKind: biome.envKind, envIntensity: biome.envIntensity, isNight: !!biome.isNight,
        estLen,
        badge: `${mood.label} · ${biome.label.toUpperCase()}`,
        visual: `visual-${biome.id}`,
        desc,
        tags: biome.tags.slice(0, 1).concat([layout.shape.split(' ')[1] ? layout.shape.replace(/^A |^An /, '').split(' ').slice(0, 2).join(' ') : biome.label, w[0].toUpperCase() + w.slice(1)]),
        tag: `${name.toUpperCase()} · ${biome.label.toUpperCase()} · ${WEATHER_LABEL[w] || w.toUpperCase()}`,
        handcrafted: false, featured: i < 2,
      });
    }
  }
  return out;
}

export const GENERATED_MAPS = buildGenerated();
export const MAP_CATALOG = [...HANDCRAFTED_MAPS, ...GENERATED_MAPS];
export const MAP_CATALOG_IDS = MAP_CATALOG.map((m) => m.id);
const BY_ID = Object.fromEntries(MAP_CATALOG.map((m) => [m.id, m]));

export function getMapDesc(id) {
  return BY_ID[id] || null;
}
export function isGeneratedMap(id) {
  const d = BY_ID[id];
  return !!d && !d.handcrafted;
}
/** Biomes present in the catalog with their route counts (for the Drive filter chips). */
export const MAP_BIOME_GROUPS = BIOMES.map((b) => ({
  id: b.id, label: b.label, count: GENERATED_MAPS.filter((m) => m.biome === b.id).length,
}));
/** Pick a weather for a generated map from its biome pool (avoids repeating the last weather). */
export function pickMapWeather(id, avoid = null, rnd = Math.random) {
  const d = BY_ID[id];
  if (!d || !d.weathers || !d.weathers.length) return null;
  const pool = d.weathers.filter((w) => w !== avoid);
  const list = pool.length ? pool : d.weathers;
  return list[Math.floor(rnd() * list.length) % list.length];
}
