import { MAP_CATALOG, HANDCRAFTED_MAPS } from '../world/mapCatalog.js';
// Central game catalog: cars, paints, finishes, spoilers, and Horizon Pass tiers.

export const CARS = [
  {
    id: 'starter',
    name: 'Starter Coupe',
    carClass: 'Street · RWD',
    price: 0,
    stats: { speed: 62, handling: 68, drift: 58, nitro: 55 },
    modelStyle: 'coupe',
    baseColor: '#1d4ed8',
    defaultSpoiler: 'ducktail',
    tagline: 'Balanced first keys. Easy to slide, eager to rev.',
  },
  {
    id: 'jdm',
    name: 'JDM Tuner',
    carClass: 'Touge · RWD',
    price: 18000,
    stats: { speed: 76, handling: 84, drift: 90, nitro: 70 },
    modelStyle: 'tuner',
    baseColor: '#e5e7eb',
    defaultSpoiler: 'gt',
    tagline: 'Lightweight turbo coupe built for tight mountain switchbacks.',
  },
  {
    id: 'muscle',
    name: 'Muscle V8',
    carClass: 'Muscle · RWD',
    price: 28000,
    stats: { speed: 88, handling: 66, drift: 94, nitro: 74 },
    modelStyle: 'muscle',
    baseColor: '#dc2626',
    defaultSpoiler: 'ducktail',
    tagline: 'Big displacement V8. Huge corner-exit smoke on demand.',
  },
  {
    id: 'rally',
    name: 'Dune Rally',
    carClass: 'Rally · AWD',
    price: 40000,
    stats: { speed: 82, handling: 88, drift: 96, nitro: 80 },
    modelStyle: 'rally',
    baseColor: '#f97316',
    defaultSpoiler: 'swan',
    tagline: 'Long-travel AWD grip with a taste for gravel and cliffs.',
  },
  {
    id: 'gt3',
    name: 'GT3 Track Car',
    carClass: 'Track · AWD',
    price: 52000,
    stats: { speed: 91, handling: 96, drift: 80, nitro: 84 },
    modelStyle: 'gt3',
    baseColor: '#16a34a',
    defaultSpoiler: 'swan',
    tagline: 'Downforce-heavy endurance weapon tuned for flat cornering.',
  },
  {
    id: 'hypercar',
    name: 'Apex Hypercar',
    carClass: 'Hyper · AWD',
    price: 95000,
    stats: { speed: 100, handling: 93, drift: 86, nitro: 100 },
    modelStyle: 'hyper',
    baseColor: '#141923',
    defaultSpoiler: 'gt',
    tagline: 'Hybrid V12 flagship. Blistering top speed and violent nitro.',
  },
];

// Paints: price 0 = owned from the start; priced paints can be bought in the garage shop
// (or unlocked as Horizon Pass rewards).
export const PAINTS = [
  { hex: '#e5e7eb', name: 'Pearl White', price: 0 },
  { hex: '#141923', name: 'Obsidian Black', price: 0 },
  { hex: '#1d4ed8', name: 'Cobalt Blue', price: 0 },
  { hex: '#0ea5e9', name: 'Sky Cyan', price: 0 },
  { hex: '#dc2626', name: 'Racing Red', price: 0 },
  { hex: '#f97316', name: 'Horizon Orange', price: 0 },
  { hex: '#facc15', name: 'Sunburst Yellow', price: 0 },
  { hex: '#16a34a', name: 'British Green', price: 0 },
  { hex: '#7c3aed', name: 'Ultra Violet', price: 0 },
  { hex: '#94a3b8', name: 'Titanium Silver', price: 0 },
  { hex: '#f472b6', name: 'Neon Pink', price: 1800 },
  { hex: '#78350f', name: 'Bronze Ember', price: 1800 },
  { hex: '#fb7185', name: 'Chrome Rose', price: 3200 },
  { hex: '#0f766e', name: 'Midnight Teal', price: 2800 },
  { hex: '#a3e635', name: 'Lime Shock', price: 2400 },
  { hex: '#ffb7c5', name: 'Sakura Pearl', price: 2600 },
  { hex: '#7fc8e8', name: 'Gulf Blue', price: 3000 },
];

export function getPaint(hex) {
  const low = String(hex || '').toLowerCase();
  return PAINTS.find((p) => p.hex.toLowerCase() === low) || null;
}

export const FINISHES = [
  { id: 'metallic', label: 'Metallic' },
  { id: 'matte', label: 'Matte' },
  { id: 'chrome', label: 'Chrome' },
  { id: 'carbon', label: 'Carbon' },
];

export const SPOILERS = [
  { id: 'ducktail', label: 'Ducktail' },
  { id: 'gt', label: 'GT Wing' },
  { id: 'swan', label: 'Swan Neck' },
];

// Rim styles. `style` selects the spoke/dish geometry in carFactory, the colours drive the metal.
export const RIMS = [
  { id: 'stock', name: 'Stock Alloy', price: 0, color: 0xd4d8de, metalness: 0.92, roughness: 0.24, style: 'spoke' },
  { id: 'forged-cyan', name: 'Forged Cyan', price: 2500, color: 0x25c9e6, metalness: 0.95, roughness: 0.2, style: 'mesh' },
  { id: 'gold-mesh', name: 'Gold Mesh', price: 4200, color: 0xd9a441, metalness: 0.95, roughness: 0.22, style: 'mesh' },
  { id: 'carbon-aero', name: 'Carbon Aero', price: 5200, color: 0x2b3038, metalness: 0.6, roughness: 0.4, style: 'turbine' },
  { id: 'deep-dish', name: 'Deep Dish', price: 3600, color: 0xc9ccd2, metalness: 0.94, roughness: 0.2, style: 'dish' },
  { id: 'aero-disc', name: 'Aero Disc', price: 4800, color: 0xe9eaec, metalness: 0.85, roughness: 0.28, style: 'disc' },
  { id: 'rally-white', name: 'Rally White', price: 3000, color: 0xf2f2ee, metalness: 0.55, roughness: 0.34, style: 'rally' },
  { id: 'bronze-split', name: 'Bronze Split', price: 4400, color: 0xb07a3c, metalness: 0.95, roughness: 0.24, style: 'split' },
  { id: 'midnight-mesh', name: 'Midnight Mesh', price: 3800, color: 0x1f2937, metalness: 0.9, roughness: 0.26, style: 'mesh' },
  { id: 'rose-gold-dish', name: 'Rose Gold Dish', price: 5400, color: 0xe8a598, metalness: 0.96, roughness: 0.2, style: 'dish' },
  { id: 'acid-split', name: 'Acid Lime Split', price: 4600, color: 0x9bd13a, metalness: 0.9, roughness: 0.24, style: 'split' },
  { id: 'gunmetal-turbine', name: 'Gunmetal Turbine', price: 5000, color: 0x4b5563, metalness: 0.92, roughness: 0.22, style: 'turbine' },
];

// Tyre compounds: `width` / `radius` scale the wheel geometry, `grip` nudges cornering grip.
export const TIRES = [
  { id: 'stock', name: 'Touring', price: 0, width: 1.0, radius: 1.0, tread: 'street', grip: 1.0, desc: 'Quiet all-round road tyre.' },
  { id: 'sport', name: 'Sport', price: 1800, width: 1.1, radius: 1.0, tread: 'groove', grip: 1.04, desc: 'Wider footprint, sharper turn-in.' },
  { id: 'semi-slick', name: 'Semi-Slick', price: 3400, width: 1.2, radius: 0.98, tread: 'slick', grip: 1.09, desc: 'Shallow tread, most dry grip.' },
  { id: 'offroad', name: 'All-Terrain', price: 2600, width: 1.12, radius: 1.07, tread: 'knobby', grip: 0.99, desc: 'Tall knobby sidewall for rough ground.' },
  { id: 'drift', name: 'Drift Spec', price: 3200, width: 1.08, radius: 0.97, tread: 'slick', grip: 1.02, desc: 'Stiff short sidewall, easy slides.' },
  { id: 'rain', name: 'Rain Master', price: 2800, width: 1.06, radius: 1.0, tread: 'vgroove', grip: 1.05, desc: 'Deep V-grooves for wet roads.' },
  { id: 'track-slick', name: 'Track Slick', price: 5200, width: 1.26, radius: 0.97, tread: 'slick', grip: 1.13, desc: 'Full slick, maximum dry grip, needs a clean line.' },
  { id: 'gravel-pro', name: 'Gravel Pro', price: 4000, width: 1.16, radius: 1.1, tread: 'knobby', grip: 1.02, desc: 'Tall reinforced knobby for shortcuts and rough ground.' },
];

// Bot difficulty. Every level is a full profile, so the four settings drive clearly differently:
//   speed (+ i·spread per bot, + up to 2.5 % roll)  base pace as a fraction of the player's top speed
//   corner    cornering confidence — bots lift by  curvature · 0.42 · corner  (° of bend ahead)
//   jitter    throttle wobble (speed noise),  wobble  lateral lane sway,  aggro  contact/lane push-back
//   launch    start-reaction multiplier (bigger = slower off the line)
//   easeStart / easeMax / easeRate    bot AHEAD of the player by easeStart metres → sheds up to easeMax
//                                     of its speed, growing by easeRate per extra metre
//   chaseStart / chaseMax / chaseRate player AHEAD by chaseStart metres → bot adds up to chaseMax
// Easy therefore backs right off when it leads and barely chases; Ultra barely backs off at all.
export const BOT_LEVELS = [
  { id: 'easy', name: 'Easy', tag: 'Cruise', speed: 0.58, spread: 0.025, jitter: 0.05, corner: 0.55, aggro: 0.5, wobble: 1.9, launch: 1.7,
    easeStart: 20, easeMax: 0.42, easeRate: 0.0016, chaseStart: 80, chaseMax: 0.02, chaseRate: 0.0002,
    desc: 'Slow, wobbly rivals that lift in every bend, react late at the start and ease right off once they lead — made for learning the routes.' },
  { id: 'medium', name: 'Medium', tag: 'Rival', speed: 0.8, spread: 0.03, jitter: 0.03, corner: 1, aggro: 1, wobble: 1.3, launch: 1,
    easeStart: 65, easeMax: 0.2, easeRate: 0.0007, chaseStart: 55, chaseMax: 0.13, chaseRate: 0.0005,
    desc: 'The classic grid — a real fight, but they still back off when they pull away.' },
  { id: 'hard', name: 'Hard', tag: 'Pro', speed: 0.9, spread: 0.028, jitter: 0.018, corner: 1.15, aggro: 1.35, wobble: 0.95, launch: 0.8,
    easeStart: 110, easeMax: 0.09, easeRate: 0.00035, chaseStart: 50, chaseMax: 0.15, chaseRate: 0.0006,
    desc: 'Fast, consistent bots that rarely lift and hunt you down when you lead.' },
  { id: 'ultra', name: 'Ultra Hard', tag: 'Insane', speed: 0.98, spread: 0.02, jitter: 0.008, corner: 1.28, aggro: 1.7, wobble: 0.6, launch: 0.6,
    easeStart: 180, easeMax: 0.03, easeRate: 0.00015, chaseStart: 45, chaseMax: 0.12, chaseRate: 0.0006,
    desc: 'Near your top speed, almost no wobble and no mercy when you are ahead. Use nitro, shortcuts and jumps.' },
];
export const BOT_LEVEL_IDS = BOT_LEVELS.map((b) => b.id);
export function getBotLevel(id) {
  return BOT_LEVELS.find((b) => b.id === id) || BOT_LEVELS[1];
}

export const XP_PER_TIER = 1000;
export const MAX_PASS_TIERS = 15;

// Horizon Pass Season 1 — 15 tiers, Free + Premium tracks.
export const PASS_TIERS = Array.from({ length: MAX_PASS_TIERS }, (_, i) => {
  const tier = i + 1;
  const freeRewards = [
    { type: 'credits', name: '1,500 Credits', amount: 1500 },
    { type: 'paint', name: 'Sunburst Yellow', paint: '#facc15' },
    { type: 'credits', name: '2,500 Credits', amount: 2500 },
    { type: 'credits', name: '3,000 Credits', amount: 3000 },
    { type: 'credits', name: '4,000 Credits', amount: 4000 },
    { type: 'paint', name: 'Bronze Ember', paint: '#78350f' },
    { type: 'credits', name: '5,000 Credits', amount: 5000 },
    { type: 'credits', name: '6,000 Credits', amount: 6000 },
    { type: 'paint', name: 'Titanium Silver', paint: '#94a3b8' },
    { type: 'credits', name: '7,500 Credits', amount: 7500 },
    { type: 'credits', name: '8,500 Credits', amount: 8500 },
    { type: 'paint', name: 'Ultra Violet', paint: '#7c3aed' },
    { type: 'credits', name: '10,000 Credits', amount: 10000 },
    { type: 'credits', name: '12,000 Credits', amount: 12000 },
    { type: 'credits', name: '15,000 Credits', amount: 15000 },
  ];
  const premiumRewards = [
    { type: 'paint', name: 'Neon Pink Paint', paint: '#f472b6' },
    { type: 'credits', name: '6,000 Credits', amount: 6000 },
    { type: 'rims', name: 'Forged Cyan Rims', rims: 'forged-cyan' },
    { type: 'credits', name: '9,000 Credits', amount: 9000 },
    { type: 'car', name: 'Dune Rally (Car Unlock)', carId: 'rally' },
    { type: 'credits', name: '12,000 Credits', amount: 12000 },
    { type: 'paint', name: 'Chrome Rose Paint', paint: '#fb7185' },
    { type: 'rims', name: 'Gold Mesh Rims', rims: 'gold-mesh' },
    { type: 'credits', name: '16,000 Credits', amount: 16000 },
    { type: 'paint', name: 'Midnight Teal Paint', paint: '#0f766e' },
    { type: 'car', name: 'GT3 Track Car (Car Unlock)', carId: 'gt3' },
    { type: 'credits', name: '22,000 Credits', amount: 22000 },
    { type: 'rims', name: 'Carbon Aero Rims', rims: 'carbon-aero' },
    { type: 'credits', name: '30,000 Credits', amount: 30000 },
    { type: 'car', name: 'Apex Hypercar (Car Unlock)', carId: 'hypercar' },
  ];

  return {
    tier,
    xpRequired: tier * XP_PER_TIER,
    freeReward: freeRewards[i],
    premiumReward: premiumRewards[i],
  };
});

// Full roster registry — roster.js registers its generated cars here so every existing
// getCar(id) lookup (garage, engine, AI, save migration) can resolve roster cars too.
const EXTRA_CARS = [];
const EXTRA_BY_ID = {};
export function registerCars(list) {
  if (!Array.isArray(list)) return;
  for (const c of list) {
    if (!c || !c.id || EXTRA_BY_ID[c.id]) continue;
    EXTRA_BY_ID[c.id] = c;
    EXTRA_CARS.push(c);
  }
}
export function allCars() {
  return CARS.concat(EXTRA_CARS.filter((c) => !CARS.some((k) => k.id === c.id)));
}

export function getCar(id) {
  return CARS.find((c) => c.id === id) || EXTRA_BY_ID[id] || CARS[0];
}
export function hasCar(id) {
  return CARS.some((c) => c.id === id) || !!EXTRA_BY_ID[id];
}

export function getPaintHex(nameOrHex, fallback = '#1d4ed8') {
  if (!nameOrHex) return fallback;
  if (nameOrHex.startsWith('#')) return nameOrHex;
  const p = PAINTS.find((x) => x.name === nameOrHex);
  return p ? p.hex : fallback;
}

export function paintName(hex) {
  const p = PAINTS.find((x) => x.hex.toLowerCase() === hex.toLowerCase());
  return p ? p.name : hex;
}

// =====================================================================
// Routes (map selector cards on the Drive menu)
// =====================================================================
// 5 handcrafted routes + 12 generated biome routes, one per biome (see src/world/mapCatalog.js + genMap.js).
// MAPS keeps the compact picker fields (id, name, badge, visual, desc, tags, tag) and adds
// biome / biomeLabel / isNight / handcrafted so the Drive picker can group and filter them.
export const MAPS = MAP_CATALOG.map((m) => ({
  id: m.id,
  name: m.name,
  badge: m.badge,
  visual: m.visual,
  desc: m.desc,
  tags: m.tags,
  tag: m.tag,
  biome: m.biome,
  biomeLabel: m.biomeLabel,
  isNight: !!m.isNight,
  handcrafted: !!m.handcrafted,
  preview: m.preview || null,
  thumb: m.thumb || null,
  moodLabel: m.moodLabel || null,
  estLen: m.estLen || null,
  landmark: m.landmark || null,
}));
export const HANDCRAFTED_MAP_COUNT = HANDCRAFTED_MAPS.length;

export const MAP_IDS = MAPS.map((m) => m.id);

// ---------- Quests: repeatable, infinitely scaling challenges that pay out credits ----------
// Every quest starts at tier 1. Claiming a finished quest pays its reward and immediately starts
// the next tier: the goal grows by `addGoal` and the payout by `stepReward` each time.
export const QUESTS = [
  { id: 'lantern-run', name: 'Lantern Run', desc: 'Smash {goal} roadside lanterns', metric: 'lanterns', goal: 6, addGoal: 3, reward: 120, stepReward: 0.45 },
  { id: 'fence-buster', name: 'Fence Buster', desc: 'Smash {goal} fences, crates or barricades', metric: 'smash', goal: 14, addGoal: 6, reward: 150, stepReward: 0.4 },
  { id: 'shortcut-hunter', name: 'Secret Passage', desc: 'Find {goal} hidden shortcut behind an Absperrung fence', metric: 'shortcuts', goal: 1, addGoal: 1, reward: 250, stepReward: 0.5 },
  { id: 'send-it', name: 'Send It', desc: 'Land {goal} clean ramp jumps', metric: 'cleanAir', goal: 3, addGoal: 2, reward: 140, stepReward: 0.4 },
  { id: 'finisher', name: 'Finisher', desc: 'Finish {goal} races', metric: 'races', goal: 3, addGoal: 1, reward: 200, stepReward: 0.4 },
];

export function questGoal(q, tier = 1) {
  return Math.max(1, Math.round(q.goal + (q.addGoal || 0) * Math.max(0, (tier | 0) - 1)));
}
export function questReward(q, tier = 1) {
  const raw = q.reward * (1 + (q.stepReward ?? 0.4) * Math.max(0, (tier | 0) - 1));
  return Math.max(10, Math.round(raw / 10) * 10);
}
export function questDesc(q, goal) {
  return String(q.desc).replace('{goal}', goal);
}
