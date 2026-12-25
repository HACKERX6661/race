// Data-driven car roster + shop catalogue: engines, turbos, underglow colours and card packs.
// The roster is deterministic (seeded PRNG), so car ids and stats are stable between sessions.
//
// Structure (1,000+ cars):
//   • 6 original catalog cars (ids preserved) + 6 named heroes
//   • Real-world icons from rosterData.js across eras/classes (pioneers → modern hypercars)
//   • Fictional brands × model families × 7 trims, spread across six eras
// Every car carries `era`, `year`, `category`, `rarity`, `kit` (modular visual trim: stretch, width,
// height, wheel size, roof/deck proportions, livery + accent) consumed by carFactory.
import { CARS as HERO_CARS, registerCars } from './catalog.js';
import { ERAS, ERA_BY_ID, ICON_BRANDS } from './rosterData.js';

export { ERAS, ERA_BY_ID };

// ---------- deterministic PRNG / hash ----------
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
function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
const r2 = (n) => Math.round(n * 100) / 100;
const roundTo = (n, step) => Math.round(n / step) * step;

export const RARITIES = ['common', 'rare', 'epic', 'legendary'];
export const RARITY_INFO = {
  common: { label: 'Common', color: '#9ca3af', weight: 62, creditValue: 2500 },
  rare: { label: 'Rare', color: '#38bdf8', weight: 26, creditValue: 9000 },
  epic: { label: 'Epic', color: '#c084fc', weight: 9.5, creditValue: 24000 },
  legendary: { label: 'Legendary', color: '#fbbf24', weight: 2.5, creditValue: 60000 },
};

export const BODY_STYLES = ['coupe', 'tuner', 'muscle', 'rally', 'gt3', 'hyper', 'wedge', 'berlinetta', 'roadster', 'longtail'];
export const CATEGORIES = ['Street', 'Touge', 'Muscle', 'Rally', 'Track', 'Hyper', 'Supercar', 'SUV', 'Classic'];
// The four Italian-inspired families: wedge = Lamborghini-style arrow, berlinetta = Ferrari-style
// long-hood GT, roadster = open speedster, longtail = Le Mans long-tail hypercar.
const STYLE_CATEGORY = {
  coupe: 'Street', tuner: 'Touge', muscle: 'Muscle', rally: 'Rally', gt3: 'Track', hyper: 'Hyper',
  wedge: 'Supercar', berlinetta: 'Supercar', roadster: 'Supercar', longtail: 'Hyper',
};
const STYLE_BASE_PRICE = {
  coupe: 9000, tuner: 16000, muscle: 22000, rally: 34000, gt3: 48000, hyper: 88000,
  wedge: 96000, berlinetta: 104000, roadster: 112000, longtail: 148000,
};
const STYLE_BASE_STATS = {
  coupe: { speed: 62, handling: 68, drift: 58, nitro: 55 },
  tuner: { speed: 76, handling: 84, drift: 90, nitro: 70 },
  muscle: { speed: 86, handling: 64, drift: 92, nitro: 74 },
  rally: { speed: 80, handling: 86, drift: 94, nitro: 78 },
  gt3: { speed: 90, handling: 95, drift: 80, nitro: 84 },
  hyper: { speed: 98, handling: 90, drift: 84, nitro: 97 },
  wedge: { speed: 97, handling: 92, drift: 85, nitro: 95 },
  berlinetta: { speed: 95, handling: 91, drift: 88, nitro: 90 },
  roadster: { speed: 95, handling: 89, drift: 91, nitro: 92 },
  longtail: { speed: 99, handling: 95, drift: 84, nitro: 97 },
};
// How strongly a price bracket lifts each stat (premium cars are faster, grippier, boost harder).
const STAT_LIFT = { speed: 0.2, handling: 0.13, drift: 0.09, nitro: 0.18 };
const ERA_STAT = { pioneer: 0.7, classic: 0.83, eighties: 0.92, nineties: 0.96, tuners: 1.01, modern: 1.05 };
const ERA_PRICE = { pioneer: 0.6, classic: 0.76, eighties: 0.86, nineties: 0.93, tuners: 1.0, modern: 1.08 };
const DEFAULT_SPOILER = {
  coupe: 'ducktail', tuner: 'gt', muscle: 'ducktail', rally: 'swan', gt3: 'swan', hyper: 'gt',
  wedge: 'ducktail', berlinetta: 'ducktail', roadster: 'ducktail', longtail: 'swan',
};
const STYLE_PAINTS = {
  wedge: ['#facc15', '#16a34a', '#f97316', '#111827', '#e5e7eb', '#0ea5e9', '#7c3aed', '#dc2626'],
  berlinetta: ['#dc2626', '#eab308', '#111827', '#e5e7eb', '#1d4ed8', '#b91c1c', '#0f766e', '#f97316'],
  roadster: ['#dc2626', '#0ea5e9', '#f8fafc', '#111827', '#facc15', '#16a34a', '#f97316', '#a855f7'],
  longtail: ['#0ea5e9', '#f97316', '#111827', '#e5e7eb', '#dc2626', '#16a34a', '#eab308', '#1d4ed8'],
  coupe: ['#1d4ed8', '#0f766e', '#b91c1c', '#e5e7eb', '#334155', '#ca8a04', '#0ea5e9', '#111827'],
  tuner: ['#e5e7eb', '#f43f5e', '#22d3ee', '#facc15', '#111827', '#8b5cf6', '#14b8a6', '#f97316'],
  muscle: ['#dc2626', '#f97316', '#111827', '#facc15', '#1d4ed8', '#15803d', '#e5e7eb', '#7f1d1d'],
  rally: ['#f97316', '#dc2626', '#f8fafc', '#16a34a', '#2563eb', '#facc15', '#0ea5e9', '#e11d48'],
  gt3: ['#16a34a', '#dc2626', '#1d4ed8', '#f8fafc', '#111827', '#f59e0b', '#0ea5e9', '#ec4899'],
  hyper: ['#141923', '#7f1d1d', '#0e7490', '#eab308', '#e5e7eb', '#4c1d95', '#f97316', '#065f46'],
};
const ACCENTS = ['#f8fafc', '#111827', '#facc15', '#dc2626', '#0ea5e9', '#16a34a', '#f97316', '#a855f7', '#e5e7eb'];
// Marque paint preferences for real icons (first colour is the signature launch colour).
const BRAND_PAINTS = {
  Ferrari: ['#dc2626', '#facc15', '#111827', '#e5e7eb'],
  BMW: ['#1d4ed8', '#e5e7eb', '#111827', '#0ea5e9', '#16a34a'],
  Porsche: ['#e5e7eb', '#facc15', '#dc2626', '#111827', '#0ea5e9', '#16a34a'],
  Lamborghini: ['#facc15', '#16a34a', '#f97316', '#111827', '#e5e7eb', '#0ea5e9'],
  McLaren: ['#f97316', '#0ea5e9', '#111827', '#e5e7eb', '#16a34a'],
  'Mercedes-Benz': ['#c0c4cc', '#111827', '#15803d', '#e5e7eb'],
  Audi: ['#94a3b8', '#111827', '#dc2626', '#e5e7eb'],
  Nissan: ['#e5e7eb', '#1d4ed8', '#b91c1c', '#111827', '#0ea5e9'],
  Toyota: ['#e5e7eb', '#dc2626', '#111827', '#f97316'],
  Honda: ['#e5e7eb', '#dc2626', '#facc15', '#111827'],
  Mazda: ['#dc2626', '#e5e7eb', '#111827', '#0ea5e9'],
  Mitsubishi: ['#dc2626', '#e5e7eb', '#111827'],
  Subaru: ['#1d4ed8', '#0ea5e9', '#e5e7eb'],
  Ford: ['#1d4ed8', '#0ea5e9', '#f97316', '#111827', '#e5e7eb'],
  Chevrolet: ['#facc15', '#dc2626', '#0ea5e9', '#111827'],
  Dodge: ['#dc2626', '#111827', '#f97316', '#16a34a'],
  Jeep: ['#15803d', '#111827', '#dc2626', '#e5e7eb'],
  Cadillac: ['#111827', '#e5e7eb', '#7f1d1d'],
  'Aston Martin': ['#15803d', '#94a3b8', '#111827'],
  Bentley: ['#065f46', '#111827', '#0f766e'],
  'Rolls-Royce': ['#e5e7eb', '#111827', '#1d4ed8'],
  Bugatti: ['#1d4ed8', '#111827', '#7f1d1d', '#0ea5e9'],
  Koenigsegg: ['#e5e7eb', '#111827', '#0ea5e9'],
  Pagani: ['#94a3b8', '#7f1d1d', '#111827'],
  Lotus: ['#16a34a', '#facc15', '#e5e7eb'],
  Jaguar: ['#15803d', '#065f46', '#111827'],
  'Alfa Romeo': ['#dc2626', '#e5e7eb', '#111827'],
  Maserati: ['#1d4ed8', '#111827', '#e5e7eb'],
  Volkswagen: ['#e5e7eb', '#dc2626', '#111827', '#0ea5e9'],
  'Land Rover': ['#15803d', '#111827', '#e5e7eb'],
  Lexus: ['#e5e7eb', '#111827', '#0ea5e9'],
  Acura: ['#e5e7eb', '#dc2626', '#111827'],
  Datsun: ['#dc2626', '#e5e7eb', '#111827'],
  Maybach: ['#111827', '#e5e7eb'],
  Alpine: ['#1d4ed8', '#e5e7eb', '#111827'],
  Renault: ['#facc15', '#111827', '#e5e7eb'],
  Peugeot: ['#111827', '#e5e7eb', '#dc2626'],
  'Citroën': ['#e5e7eb', '#111827', '#0ea5e9'],
  Lancia: ['#e5e7eb', '#7f1d1d', '#111827'],
  Fiat: ['#e5e7eb', '#dc2626', '#0ea5e9'],
  Abarth: ['#dc2626', '#facc15', '#111827'],
  Mini: ['#dc2626', '#16a34a', '#e5e7eb', '#111827'],
  TVR: ['#7f1d1d', '#f97316', '#111827'],
  Morgan: ['#065f46', '#e5e7eb', '#111827'],
  Caterham: ['#16a34a', '#facc15', '#111827'],
  Hyundai: ['#0ea5e9', '#e5e7eb', '#dc2626'],
  Kia: ['#94a3b8', '#dc2626', '#111827'],
  Shelby: ['#1d4ed8', '#e5e7eb', '#dc2626', '#111827'],
  Hennessey: ['#111827', '#0ea5e9', '#e5e7eb'],
  Ram: ['#111827', '#dc2626', '#e5e7eb'],
};

// Fictional manufacturers for the generated roster.
export const BRANDS = [
  'Kaido', 'Solace', 'Vantor', 'Mistral', 'Okami', 'Corsa', 'Halcyon', 'Drayton',
  'Nakamura', 'Verdant', 'Aurelia', 'Kestrel', 'Brume', 'Tessera', 'Ryuko', 'Aster',
];
const MODEL_WORDS = {
  coupe: ['Run', 'Zephyr', 'Vega', 'Mira', 'Lumen', 'Tide', 'Cove', 'Wren', 'Halo', 'Sable', 'Rune', 'Pico', 'Dune', 'Solis', 'Aero', 'Nova', 'Echo', 'Fable'],
  tuner: ['Sora', 'Kitsune', 'Drift', 'Tsuki', 'Hana', 'Riku', 'Kaze', 'Yume', 'Kumo', 'Hoshi', 'Ren', 'Aoi', 'Raiden', 'Momo', 'Suzu', 'Tora', 'Nami', 'Kiri'],
  muscle: ['Brawler', 'Comet', 'Marauder', 'Thunder', 'Bandit', 'Raider', 'Nomad', 'Howler', 'Vandal', 'Ranger', 'Stallion', 'Rebel', 'Warlock', 'Outlaw', 'Maverick', 'Cobra', 'Havoc', 'Chief'],
  rally: ['Summit', 'Ridge', 'Trail', 'Baja', 'Tundra', 'Canyon', 'Dust', 'Gravel', 'Kestrel', 'Falcon', 'Viking', 'Husky', 'Grizzly', 'Alpen', 'Dakar', 'Crest', 'Spire', 'Blizzard'],
  gt3: ['Endurance', 'Apex', 'Velocity', 'Circuit', 'Aero', 'Titan', 'Vortex', 'Strata', 'Zentra', 'Podium', 'Torque', 'Slipstream', 'Chrono', 'Vertex', 'Ascend', 'Meridian', 'Fury', 'Solstice'],
  hyper: ['Fury', 'Specter', 'Wraith', 'Nemesis', 'Inferno', 'Quantum', 'Valkyrie', 'Onyx', 'Zenith', 'Riptide', 'Singularity', 'Vanta', 'Pulsar', 'Hyperion', 'Eclipse', 'Stratos', 'Eon', 'Aether'],
  wedge: ['Freccia', 'Lama', 'Saetta', 'Artiglio', 'Fulmine', 'Vortice', 'Scaglia', 'Rondine', 'Meteora', 'Stile', 'Veleno', 'Tuono', 'Dardo', 'Falce', 'Spada', 'Vampa', 'Zenit', 'Corsale'],
  berlinetta: ['Monza', 'Modena', 'Marano', 'Strada', 'Belvedere', 'Sereno', 'Veloce', 'Notte', 'Aurora', 'Riviera', 'Tosca', 'Portivo', 'Solare', 'Brezza', 'Fuoco', 'Maggiore', 'Collina', 'Signora'],
  roadster: ['Aria', 'Sole', 'Onda', 'Riva', 'Lido', 'Alba', 'Tramonto', 'Zefiro', 'Spuma', 'Sabbia', 'Corallo', 'Rugiada', 'Luce', 'Faro', 'Vela', 'Duna', 'Sospiro', 'Bacio'],
  longtail: ['Sagitta', 'Cometa', 'Sfida', 'Apogeo', 'Arco', 'Orizzonte', 'Linea', 'Vettore', 'Fulcro', 'Slancio', 'Scia', 'Cuspide', 'Traccia', 'Asse', 'Prora', 'Crinale', 'Astro', 'Vertice'],
};
const TRIMS = [
  { suffix: 'S', mult: 0.86 },
  { suffix: 'SE', mult: 0.95 },
  { suffix: 'GT', mult: 1.04 },
  { suffix: 'RS', mult: 1.13 },
  { suffix: 'Turbo', mult: 1.22 },
  { suffix: 'R', mult: 1.34 },
  { suffix: 'Competition', mult: 1.48 },
];
const HERO_EXTRA = [
  { id: 'savanna-sultan', name: 'Savanna Sultan', brand: 'Drayton', carClass: 'Rally · AWD', price: 46500, stats: { speed: 84, handling: 90, drift: 97, nitro: 82 }, modelStyle: 'rally', baseColor: '#facc15', defaultSpoiler: 'swan', rarity: 'epic', tagline: 'Desert-raised AWD icon with a rear bias that loves a slide.', hero: true },
  { id: 'tokyo-midnight', name: 'Midnight Express', brand: 'Okami', carClass: 'Touge · RWD', price: 36000, stats: { speed: 82, handling: 89, drift: 93, nitro: 78 }, modelStyle: 'tuner', baseColor: '#8b5cf6', defaultSpoiler: 'gt', rarity: 'epic', tagline: 'Wangan-built straight-six coupe tuned for neon nights.', hero: true },
  { id: 'force-cobra', name: 'Cobra Thunderrun', brand: 'Vantor', carClass: 'Muscle · RWD', price: 34000, stats: { speed: 92, handling: 63, drift: 96, nitro: 80 }, modelStyle: 'muscle', baseColor: '#f97316', defaultSpoiler: 'ducktail', rarity: 'rare', tagline: 'Blower whine, tyre smoke, and no apologies.', hero: true },
  { id: 'apex-track', name: 'Apex Circuit R', brand: 'Solace', carClass: 'Track · AWD', price: 67500, stats: { speed: 95, handling: 99, drift: 82, nitro: 88 }, modelStyle: 'gt3', baseColor: '#dc2626', defaultSpoiler: 'swan', rarity: 'legendary', tagline: 'Homologation special with active aero and race slicks.', hero: true },
  { id: 'eclipse-x', name: 'Eclipse X1', brand: 'Kestrel', carClass: 'Hyper · AWD', price: 132000, stats: { speed: 100, handling: 96, drift: 88, nitro: 100 }, modelStyle: 'hyper', baseColor: '#eab308', defaultSpoiler: 'gt', rarity: 'legendary', tagline: 'Quad-turbo flagship built to break speed traps.', hero: true },
  { id: 'halcyon-duo', name: 'Halcyon Duo', brand: 'Halcyon', carClass: 'Street · FWD', price: 12500, stats: { speed: 64, handling: 74, drift: 60, nitro: 58 }, modelStyle: 'coupe', baseColor: '#0f766e', defaultSpoiler: 'ducktail', rarity: 'common', tagline: 'Featherweight hatch that punches far above its price.', hero: false },
];

// ---------- helpers ----------
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const clampStat = (n) => Math.max(20, Math.min(100, Math.round(n)));

export function eraForYear(year) {
  for (const e of ERAS) if (year >= e.from && year <= e.to) return e;
  return ERAS[ERAS.length - 1];
}
/** Rarity tier from showroom price. */
export function rarityForPrice(price) {
  if (price >= 450000) return 'legendary';
  if (price >= 140000) return 'epic';
  if (price >= 40000) return 'rare';
  return 'common';
}

/** Modular visual kit: deterministic per car id so a car always looks the same. */
export function kitForId(id, style, eraId) {
  const rng = mulberry32(hashStr(`kit:${id}`));
  const liveries = ['none', 'stripes', 'pinstripe', 'split', 'none'];
  // Era flavour nudges proportions: pioneers are tall & narrow, hypercars low & wide.
  const eraLean = { pioneer: 0.1, classic: 0.05, eighties: 0, nineties: -0.02, tuners: -0.04, modern: -0.06 }[eraId] ?? 0;
  const styleLean = { coupe: 0.02, tuner: -0.03, muscle: 0.03, rally: 0.09, gt3: -0.07, hyper: -0.09, wedge: -0.10, berlinetta: -0.05, roadster: -0.11, longtail: -0.10 }[style] ?? 0;
  return {
    stretch: r2(0.95 + rng() * 0.12),
    widen: r2(0.965 + rng() * 0.085),
    height: r2(Math.max(0.84, Math.min(1.16, 0.98 + rng() * 0.1 + eraLean + styleLean))),
    wheel: r2(0.92 + rng() * 0.17),
    roof: r2(0.92 + rng() * 0.16),
    deck: r2(0.94 + rng() * 0.12),
    rake: r2(-0.012 + rng() * 0.024),
    livery: liveries[Math.floor(rng() * liveries.length)],
    accent: ACCENTS[Math.floor(rng() * ACCENTS.length)],
  };
}

function statsFor(style, price, eraId, trimMult = 1, jitter = null) {
  const base = STYLE_BASE_STATS[style];
  const lift = Math.max(-0.55, Math.min(1.0, Math.log10(Math.max(1500, price) / STYLE_BASE_PRICE[style])));
  const trimLift = 1 + (trimMult - 1) * 0.55;
  const out = {};
  for (const k of ['speed', 'handling', 'drift', 'nitro']) {
    const j = jitter ? jitter(k) : 0;
    out[k] = clampStat(base[k] * trimLift * (1 + lift * STAT_LIFT[k]) * ERA_STAT[eraId] + j);
  }
  return out;
}

function engineFor(style, year) {
  if (style === 'hyper' || style === 'wedge' || style === 'longtail' || style === 'berlinetta' || style === 'roadster') return 'v12';
  if (style === 'gt3' || style === 'muscle') return 'v8';
  if (style === 'rally') return year >= 1980 ? 'v6' : 'v4';
  if (style === 'tuner') return year >= 1990 ? 'v6' : 'v4';
  return year >= 2000 ? 'v6' : 'v4';
}

function driveFor(style, rng) {
  if (style === 'rally' || style === 'gt3' || style === 'hyper' || style === 'longtail') return 'AWD';
  if (style === 'coupe') return rng() > 0.55 ? 'FWD' : 'RWD';
  return 'RWD';
}

function makeCar(fields) {
  const era = eraForYear(fields.year);
  return {
    ...fields,
    era: era.id,
    eraLabel: era.label,
    kit: fields.kit || kitForId(fields.id, fields.modelStyle, era.id),
  };
}

/** Generate up to three generation years (first / mid / last) for a production span. */
function genYears(y0, y1) {
  if (!y1 || y1 <= y0) return [y0];
  const mid = Math.round((y0 + y1) / 2);
  return Array.from(new Set([y0, mid, y1])).sort((a, b) => a - b);
}

/** Build the full roster: originals + heroes + real-world icons + fictional brands × models × trims. */
function buildRoster() {
  const out = [];
  const seen = new Set();
  const push = (c) => {
    let id = c.id;
    let n = 2;
    while (seen.has(id)) id = `${c.id}-${n++}`;
    seen.add(id);
    out.push(id === c.id ? c : { ...c, id });
  };

  // 1. Original six (ids preserved so existing saves, AI and garage customisations keep working)
  for (const c of HERO_CARS) {
    push(makeCar({
      ...c,
      brand: c.brand || (c.id === 'starter' ? 'Halcyon' : c.id === 'jdm' ? 'Okami' : c.id === 'muscle' ? 'Vantor' : c.id === 'rally' ? 'Drayton' : c.id === 'gt3' ? 'Solace' : 'Kestrel'),
      rarity: c.id === 'starter' ? 'common' : c.id === 'hypercar' ? 'legendary' : c.id === 'gt3' ? 'epic' : 'rare',
      hero: true,
      engine: c.id === 'hypercar' ? 'v12' : c.id === 'gt3' ? 'v8' : c.id === 'muscle' ? 'v8' : c.id === 'rally' ? 'v6' : c.id === 'jdm' ? 'v6' : 'v4',
      year: 2024,
      category: STYLE_CATEGORY[c.modelStyle] || 'Street',
    }));
  }
  // 2. Named heroes
  for (const h of HERO_EXTRA) {
    push(makeCar({
      ...h,
      rarity: h.rarity || 'rare',
      engine: h.modelStyle === 'hyper' ? 'v12' : h.modelStyle === 'gt3' || h.modelStyle === 'muscle' ? 'v8' : 'v6',
      year: 2024,
      category: STYLE_CATEGORY[h.modelStyle] || 'Street',
    }));
  }

  // 3. Real-world icons (rosterData.js): brand → [model, style, firstYear, lastYear, price, category?, drivetrain?]
  for (const [brand, models] of ICON_BRANDS) {
    const paints = BRAND_PAINTS[brand] || STYLE_PAINTS.coupe;
    for (const row of models) {
      const [model, style, y0, y1, price, cat, drive] = row;
      const years = genYears(y0, y1);
      years.forEach((year, gi) => {
        const id = slug(`${brand} ${model} ${year}`);
        const rng = mulberry32(hashStr(`icon:${id}`));
        const era = eraForYear(year);
        const jitter = () => (rng() - 0.5) * 5;
        const stats = statsFor(style, price, era.id, 1, jitter);
        // Generation progression: later years of the same nameplate get a small power bump.
        const bump = gi * 1.5;
        for (const k of ['speed', 'nitro']) stats[k] = clampStat(stats[k] + bump);
        const paint = paints[(hashStr(id) + gi) % paints.length];
        push(makeCar({
          id,
          name: `${brand} ${model}${years.length > 1 ? ` ${year}` : ''}`,
          brand,
          model,
          carClass: `${cat || STYLE_CATEGORY[style]} · ${drive || (style === 'rally' || style === 'gt3' || style === 'hyper' ? 'AWD' : 'RWD')}`,
          price: roundTo(price, 500),
          stats,
          modelStyle: style,
          baseColor: paint,
          defaultSpoiler: DEFAULT_SPOILER[style],
          tagline: `${year} ${brand} ${model} — ${era.label} · ${(cat || STYLE_CATEGORY[style])} class.`,
          rarity: rarityForPrice(price),
          hero: false,
          real: true,
          engine: engineFor(style, year),
          year,
          category: cat || STYLE_CATEGORY[style],
          generation: gi + 1,
        }));
      });
    }
  }

  // 4. Fictional brands: 6 styles × 18 model words × 7 trims, spread across the six eras.
  const rng = mulberry32(0x48443333); // "HD33"
  for (const style of BODY_STYLES) {
    const words = MODEL_WORDS[style];
    const paints = STYLE_PAINTS[style];
    for (let i = 0; i < 18; i++) {
      const word = words[i];
      for (let ti = 0; ti < TRIMS.length; ti++) {
        const trim = TRIMS[ti];
        const brand = BRANDS[(i * 3 + ti * 5 + style.length) % BRANDS.length];
        const era = ERAS[(i + ti * 2 + style.length) % ERAS.length];
        const span = Math.min(12, era.to - era.from + 1);
        const year = Math.min(era.to, era.from + Math.floor(rng() * span));
        const id = slug(`${brand} ${word} ${trim.suffix}`);
        const price = Math.max(1500, roundTo(
          STYLE_BASE_PRICE[style] * Math.pow(trim.mult, 1.5) * ERA_PRICE[era.id] * (0.9 + rng() * 0.22),
          250,
        ));
        const stats = statsFor(style, price, era.id, trim.mult, () => (rng() - 0.5) * 7);
        push(makeCar({
          id,
          name: `${brand} ${word} ${trim.suffix}`,
          brand,
          model: `${word} ${trim.suffix}`,
          trim: trim.suffix,
          carClass: `${STYLE_CATEGORY[style]} · ${driveFor(style, rng)}`,
          price,
          stats,
          modelStyle: style,
          baseColor: paints[Math.floor(rng() * paints.length)],
          defaultSpoiler: DEFAULT_SPOILER[style],
          tagline: `${year} ${brand} ${word} ${trim.suffix} — ${era.label} · ${STYLE_CATEGORY[style]}.`,
          rarity: rarityForPrice(price),
          hero: false,
          engine: engineFor(style, year),
          year,
          category: STYLE_CATEGORY[style],
        }));
      }
    }
  }
  return out;
}

export const ROSTER = buildRoster();
export const ROSTER_BY_ID = Object.fromEntries(ROSTER.map((c) => [c.id, c]));
export const ROSTER_BRANDS = Array.from(new Set(ROSTER.map((c) => c.brand))).sort((a, b) => a.localeCompare(b));
// Make every roster car resolvable through catalog.getCar(id) for the garage, engine and saves.
registerCars(ROSTER);

export function getRosterCar(id) {
  return ROSTER_BY_ID[id] || ROSTER_BY_ID.starter || ROSTER[0];
}
export function rosterHas(id) {
  return !!ROSTER_BY_ID[id];
}

/** Filter + sort + paginate the roster for the shop grid. Pure. */
export function queryRoster({ q = '', category = 'all', rarity = 'all', era = 'all', brand = 'all', sort = 'price-asc', page = 1, pageSize = 12 } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  let list = ROSTER.filter((c) => {
    if (category !== 'all' && c.category !== category) return false;
    if (rarity !== 'all' && c.rarity !== rarity) return false;
    if (era !== 'all' && c.era !== era) return false;
    if (brand !== 'all' && c.brand !== brand) return false;
    if (needle) {
      const hay = `${c.name} ${c.brand} ${c.model || ''} ${c.carClass} ${c.category} ${c.rarity} ${c.year} ${c.eraLabel || ''}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
  const byPrice = (a, b) => a.price - b.price;
  const score = (c) => c.stats.speed + c.stats.handling + c.stats.drift + c.stats.nitro;
  const sorters = {
    'price-asc': byPrice,
    'price-desc': (a, b) => b.price - a.price,
    'name-asc': (a, b) => a.name.localeCompare(b.name),
    'speed-desc': (a, b) => b.stats.speed - a.stats.speed || byPrice(a, b),
    'power-desc': (a, b) => score(b) - score(a),
    'rarity-desc': (a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity) || byPrice(a, b),
    'year-desc': (a, b) => (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name),
    'year-asc': (a, b) => (a.year || 0) - (b.year || 0) || a.name.localeCompare(b.name),
  };
  list = list.slice().sort(sorters[sort] || byPrice);
  const total = list.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const p = Math.max(1, Math.min(pages, page | 0));
  return { total, pages, page: p, items: list.slice((p - 1) * pageSize, p * pageSize) };
}

// =====================================================================
// Engines (Shop only — cannot be bought in the garage)
// =====================================================================
export const ENGINES = [
  { id: 'v4', name: 'V4 Eco Rev', cylinders: 4, price: 0, tone: 0.9, power: 0.0, desc: 'Stock 4-cylinder. Light and rev-happy.' },
  { id: 'v6', name: 'V6 Sprint', cylinders: 6, price: 6500, tone: 1.0, power: 0.05, desc: 'Smooth 6-cylinder with a stronger top end.' },
  { id: 'v8', name: 'V8 Thunder', cylinders: 8, price: 14000, tone: 1.12, power: 0.1, desc: 'Deep burble, big torque out of corners.' },
  { id: 'v10', name: 'V10 Screamer', cylinders: 10, price: 26000, tone: 1.24, power: 0.15, desc: 'High-revving exotic wail.' },
  { id: 'v12', name: 'V12 Sovereign', cylinders: 12, price: 42000, tone: 1.36, power: 0.2, desc: 'Flagship twelve-cylinder symphony.' },
];
export const ENGINE_BY_ID = Object.fromEntries(ENGINES.map((e) => [e.id, e]));

// =====================================================================
// Turbos (Shop only)
// =====================================================================
export const TURBOS = [
  { id: 'none', name: 'No Turbo', price: 0, boost: 0.0, spool: 0, whoosh: 0, desc: 'Naturally aspirated.' },
  { id: 't25', name: 'T25 Street', price: 7500, boost: 0.08, spool: 0.22, whoosh: 0.5, desc: 'Quick spool for twisty roads.' },
  { id: 't35', name: 'T35 Sport', price: 15500, boost: 0.14, spool: 0.32, whoosh: 0.72, desc: 'Strong mid-range pull.' },
  { id: 'twin', name: 'Twin Turbo', price: 29000, boost: 0.2, spool: 0.26, whoosh: 0.86, desc: 'Two small turbos — near-instant response.' },
  { id: 'quad', name: 'Quad Turbo', price: 54000, boost: 0.28, spool: 0.36, whoosh: 1.0, desc: 'Maximum boost, maximum drama.' },
];
export const TURBO_BY_ID = Object.fromEntries(TURBOS.map((t) => [t.id, t]));

// =====================================================================
// Underglow colours (Rainbow is premium)
// =====================================================================
export const UNDERGLOW = [
  { id: 'none', name: 'No glow', color: '#000000', price: 0, desc: 'Clean and stock.' },
  { id: 'white', name: 'Ice White', color: '#f8fafc', price: 1200, desc: 'Crisp white under-light.' },
  { id: 'amber', name: 'Amber', color: '#f59e0b', price: 1400, desc: 'Warm street glow.' },
  { id: 'red', name: 'Crimson', color: '#ef4444', price: 1600, desc: 'Aggressive red glow.' },
  { id: 'lime', name: 'Acid Lime', color: '#84cc16', price: 1600, desc: 'Loud and proud.' },
  { id: 'cyan', name: 'Cyan', color: '#22d3ee', price: 1900, desc: 'Cool tuner classic.' },
  { id: 'violet', name: 'Violet', color: '#a855f7', price: 2200, desc: 'Deep purple haze.' },
  { id: 'pink', name: 'Hot Pink', color: '#ec4899', price: 2400, desc: 'Show-car special.' },
  { id: 'rainbow', name: 'Rainbow RGB', color: 'rainbow', price: 6800, premium: true, desc: 'Cycles through the full spectrum while you drive.' },
];
export const UNDERGLOW_BY_ID = Object.fromEntries(UNDERGLOW.map((u) => [u.id, u]));

// =====================================================================
// Card packs: each pack rolls 3 cards. Rarity odds in percent.
// =====================================================================
export const PACKS = [
  {
    id: 'street', name: 'Street Pack', price: 3500, cards: 3, color: '#38bdf8',
    odds: { common: 70, rare: 24, epic: 5.5, legendary: 0.5 },
    desc: 'Three cards. Best value for building blueprints.',
  },
  {
    id: 'turbo', name: 'Turbo Pack', price: 8500, cards: 3, color: '#c084fc',
    odds: { common: 42, rare: 40, epic: 15, legendary: 3 },
    desc: 'Better odds of Epic and Legendary pulls.',
  },
  {
    id: 'apex', name: 'Apex Pack', price: 19000, cards: 3, color: '#fbbf24',
    odds: { common: 10, rare: 42, epic: 36, legendary: 12 },
    desc: 'Top-tier odds — the fastest route to Legendary cars.',
  },
];
export const PACK_BY_ID = Object.fromEntries(PACKS.map((p) => [p.id, p]));

// =====================================================================
// Blueprint rule + part upgrade tiers
// =====================================================================
export const BLUEPRINTS_TO_UNLOCK = 8;

export const UPGRADE_PARTS = [
  { id: 'engine', name: 'Engine Internals', desc: 'Stronger internals — more top speed.', stat: 'speed' },
  { id: 'turbo', name: 'Boost Kit', desc: 'Boost pressure and spool — harder nitro.', stat: 'nitro' },
  { id: 'tires', name: 'Grip Tyres', desc: 'Slick compound — sharper cornering.', stat: 'handling' },
  { id: 'chassis', name: 'Drift Chassis', desc: 'Seam-welded frame — easier slides.', stat: 'drift' },
];
export const UPGRADE_TIER_MAX = 5;
/** Cost in credits to go from tier `level` to `level + 1`. */
export function upgradeCost(level) {
  return 2500 + level * 3000;
}
