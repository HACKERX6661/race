// Economy: inventory (engines, turbos, underglow, blueprints, upgrade tiers) + shop purchases +
// card pack rolls. Inventory lives in storage.state.inventory so it is saved with the profile.
import { storage } from './storage.js';
import {
  ROSTER, getRosterCar, ENGINES, ENGINE_BY_ID, TURBOS, TURBO_BY_ID, UNDERGLOW, UNDERGLOW_BY_ID,
  PACKS, PACK_BY_ID, RARITY_INFO, RARITIES, BLUEPRINTS_TO_UNLOCK, UPGRADE_PARTS, UPGRADE_TIER_MAX, upgradeCost,
} from './roster.js';

const PARTS = { engine: ENGINES, turbo: TURBOS, underglow: UNDERGLOW };
const PART_MAPS = { engine: ENGINE_BY_ID, turbo: TURBO_BY_ID, underglow: UNDERGLOW_BY_ID };
const PART_LIST_KEY = { engine: 'engines', turbo: 'turbos', underglow: 'underglow' };

function defaults() {
  return {
    engines: ['v4'],
    turbos: ['none'],
    underglow: ['none'],
    equipped: { engine: 'v4', turbo: 'none', underglow: 'none' },
    blueprints: {}, // carId -> 0..7 (reaching 8 unlocks the car)
    cards: [], // recent card pulls, newest first (max 60)
    upgrades: {}, // `${carId}:${part}` -> tier 0..5
    packsOpened: 0,
  };
}

/** Ensure storage.state.inventory exists and is valid. Returns the live inventory object. */
export function ensureInventory(store = storage) {
  const d = defaults();
  const inv = store.state.inventory && typeof store.state.inventory === 'object' ? store.state.inventory : (store.state.inventory = d);
  for (const k of ['engines', 'turbos', 'underglow']) {
    const valid = PART_LIST_KEY && PARTS[k === 'engines' ? 'engine' : k === 'turbos' ? 'turbo' : 'underglow'].map((x) => x.id);
    const arr = Array.isArray(inv[k]) ? inv[k].filter((id) => valid.includes(id)) : [];
    // 'v4' / 'none' are always owned
    inv[k] = Array.from(new Set([k === 'engines' ? 'v4' : 'none', ...arr]));
  }
  const eq = inv.equipped && typeof inv.equipped === 'object' ? inv.equipped : {};
  inv.equipped = {
    engine: inv.engines.includes(eq.engine) ? eq.engine : 'v4',
    turbo: inv.turbos.includes(eq.turbo) ? eq.turbo : 'none',
    underglow: inv.underglow.includes(eq.underglow) ? eq.underglow : 'none',
  };
  if (!inv.blueprints || typeof inv.blueprints !== 'object') inv.blueprints = {};
  for (const [id, n] of Object.entries(inv.blueprints)) {
    const v = Math.max(0, Math.min(BLUEPRINTS_TO_UNLOCK - 1, n | 0));
    if (v === 0) delete inv.blueprints[id]; else inv.blueprints[id] = v;
  }
  if (!Array.isArray(inv.cards)) inv.cards = [];
  if (!inv.upgrades || typeof inv.upgrades !== 'object') inv.upgrades = {};
  if (!Number.isFinite(inv.packsOpened)) inv.packsOpened = 0;
  return inv;
}

// =====================================================================
// Parts: engines, turbos, underglow — purchasable in the Shop only
// =====================================================================
export function ownsPart(kind, id, store = storage) {
  const inv = ensureInventory(store);
  const key = PART_LIST_KEY[kind];
  return !!key && inv[key].includes(id);
}

/** Buy a part (engine / turbo / underglow). Auto-equips on purchase. */
export function buyPart(kind, id, store = storage) {
  const def = PART_MAPS[kind] && PART_MAPS[kind][id];
  if (!def) return { ok: false, error: 'Unknown part.' };
  const inv = ensureInventory(store);
  const key = PART_LIST_KEY[kind];
  if (inv[key].includes(id)) { inv.equipped[kind] = id; store.save(); return { ok: true, owned: true, cost: 0, equipped: true }; }
  if (store.state.credits < def.price) return { ok: false, error: 'Not enough credits.' };
  store.state.credits -= def.price;
  inv[key].push(id);
  inv.equipped[kind] = id;
  store.save();
  return { ok: true, owned: true, cost: def.price, equipped: true };
}

/** Equip an owned part. */
export function equipPart(kind, id, store = storage) {
  const inv = ensureInventory(store);
  const key = PART_LIST_KEY[kind];
  if (!key || !inv[key].includes(id)) return { ok: false, error: 'You do not own that part yet — buy it in the Shop.' };
  inv.equipped[kind] = id;
  store.save();
  return { ok: true };
}

/** Performance multipliers from the currently equipped engine + turbo (1.0 = stock). */
export function performanceFromParts(store = storage) {
  const inv = ensureInventory(store);
  const eng = ENGINE_BY_ID[inv.equipped.engine] || ENGINES[0];
  const turb = TURBO_BY_ID[inv.equipped.turbo] || TURBOS[0];
  const power = 1 + eng.power + turb.boost;
  return { power, cylinders: eng.cylinders, engineTone: eng.tone, turboBoost: turb.boost, turboSpool: turb.spool, whoosh: turb.whoosh, engineId: eng.id, turboId: turb.id };
}

// =====================================================================
// Performance upgrade tiers (per car, per part)
// =====================================================================
export function getUpgradeTier(carId, part, store = storage) {
  const inv = ensureInventory(store);
  return Math.max(0, Math.min(UPGRADE_TIER_MAX, inv.upgrades[`${carId}:${part}`] | 0));
}

export function buyUpgradeTier(carId, part, store = storage) {
  if (!UPGRADE_PARTS.some((p) => p.id === part)) return { ok: false, error: 'Unknown upgrade part.' };
  if (!store.ownsCar(carId)) return { ok: false, error: 'You need to own this car first.' };
  const inv = ensureInventory(store);
  const key = `${carId}:${part}`;
  const tier = inv.upgrades[key] | 0;
  if (tier >= UPGRADE_TIER_MAX) return { ok: false, error: 'Already at max tier.' };
  const cost = upgradeCost(tier);
  if (store.state.credits < cost) return { ok: false, error: 'Not enough credits.' };
  store.state.credits -= cost;
  inv.upgrades[key] = tier + 1;
  store.save();
  return { ok: true, tier: tier + 1, cost };
}

/** Per-stat bonus (in stat points) from upgrade tiers for a car. 1 tier = +1.5 stat points. */
export function upgradeBonus(carId, store = storage) {
  const out = { speed: 0, handling: 0, drift: 0, nitro: 0 };
  for (const p of UPGRADE_PARTS) out[p.stat] += getUpgradeTier(carId, p.id, store) * 1.5;
  return out;
}

/** Effective stats of a car including performance upgrade tiers (clamped 0..100). */
export function effectiveStats(carId, store = storage) {
  const c = getRosterCar(carId);
  const b = upgradeBonus(carId, store);
  const out = {};
  for (const k of ['speed', 'handling', 'drift', 'nitro']) out[k] = Math.max(0, Math.min(100, Math.round(c.stats[k] + b[k])));
  return out;
}

// =====================================================================
// Cars
// =====================================================================
export function buyCar(carId, store = storage) {
  const car = getRosterCar(carId);
  if (!car || car.id !== carId) return { ok: false, error: 'Unknown car.' };
  if (store.ownsCar(carId)) { store.selectCar(carId); return { ok: true, owned: true, cost: 0 }; }
  if (store.state.credits < car.price) return { ok: false, error: 'Not enough credits.' };
  store.state.credits -= car.price;
  store.state.ownedCars.push(carId);
  store.selectCar(carId);
  store.save();
  return { ok: true, owned: true, cost: car.price };
}

export function blueprintCount(carId, store = storage) {
  return ensureInventory(store).blueprints[carId] | 0;
}

// =====================================================================
// Card packs
// =====================================================================
function pickWeighted(odds, rng) {
  const entries = RARITIES.map((r) => [r, Math.max(0, Number(odds[r]) || 0)]);
  const total = entries.reduce((s, [, w]) => s + w, 0) || 1;
  let roll = rng() * total;
  for (const [r, w] of entries) {
    roll -= w;
    if (roll <= 0) return r;
  }
  return 'common';
}

/**
 * Roll one card of a given rarity. Pure apart from the provided rng.
 * Type mix: 55% car blueprint / car unlock, 25% part, 20% credits.
 */
function rollCard(rarity, inv, store, rng) {
  const info = RARITY_INFO[rarity];
  const pool = ROSTER.filter((c) => c.rarity === rarity);
  const t = rng();
  const duplicateCredits = (mult = 1) => Math.round(info.creditValue * mult / 50) * 50;

  if (t < 0.55 && pool.length) {
    const car = pool[Math.floor(rng() * pool.length)];
    // Already owned → duplicate, converted to credits
    if (store.ownsCar(car.id)) {
      return { kind: 'credits', id: 'dup', name: `${car.name} (duplicate)`, rarity, duplicate: true, credits: duplicateCredits(1.2), desc: 'Duplicate car converted to credits.' };
    }
    const have = (inv.blueprints[car.id] | 0) + 1;
    if (have >= BLUEPRINTS_TO_UNLOCK) {
      // 8 blueprints → unlock the car
      delete inv.blueprints[car.id];
      store.state.ownedCars.push(car.id);
      return { kind: 'car', id: car.id, name: car.name, rarity, duplicate: false, unlocked: true, desc: `8 / ${BLUEPRINTS_TO_UNLOCK} blueprints — car unlocked!` };
    }
    inv.blueprints[car.id] = have;
    return { kind: 'blueprint', id: car.id, name: car.name, rarity, duplicate: false, count: have, need: BLUEPRINTS_TO_UNLOCK, desc: `Blueprint ${have} / ${BLUEPRINTS_TO_UNLOCK}` };
  }

  if (t < 0.80) {
    // Part card: weighted towards tier matching the rarity
    const kindRoll = rng();
    let kind, list, map;
    if (kindRoll < 0.34) { kind = 'engine'; list = ENGINES.slice(1); map = ENGINE_BY_ID; }
    else if (kindRoll < 0.67) { kind = 'turbo'; list = TURBOS.slice(1); map = TURBO_BY_ID; }
    else { kind = 'underglow'; list = UNDERGLOW.slice(1); map = UNDERGLOW_BY_ID; }
    const lo = rarity === 'common' ? 0 : rarity === 'rare' ? Math.min(1, list.length - 1) : rarity === 'epic' ? Math.min(2, list.length - 1) : list.length - 1;
    const def = list[Math.min(list.length - 1, lo + Math.floor(rng() * Math.max(1, Math.min(2, list.length - lo))))];
    const key = PART_LIST_KEY[kind];
    if (!def || inv[key].includes(def.id)) {
      return { kind: 'credits', id: 'dup', name: `${def ? def.name : 'Part'} (duplicate)`, rarity, duplicate: true, credits: duplicateCredits(0.8), desc: 'Duplicate part converted to credits.' };
    }
    inv[key].push(def.id);
    return { kind, id: def.id, name: def.name, rarity, duplicate: false, desc: `New ${kind === 'engine' ? 'engine' : kind === 'turbo' ? 'turbo' : 'underglow'} unlocked!` };
  }

  const credits = duplicateCredits(rarity === 'common' ? 0.5 : rarity === 'rare' ? 0.8 : rarity === 'epic' ? 1.3 : 2.2);
  return { kind: 'credits', id: 'credits', name: `${credits.toLocaleString()} credits`, rarity, duplicate: false, credits, desc: 'Bonus credits.' };
}

/**
 * Buy + open a pack. Returns { ok, cards?, error? }. Credits are deducted before rolling.
 * `rng` is injectable for deterministic tests.
 */
export function openPack(packId, store = storage, rng = Math.random) {
  const pack = PACK_BY_ID[packId];
  if (!pack) return { ok: false, error: 'Unknown pack.' };
  if (store.state.credits < pack.price) return { ok: false, error: 'Not enough credits.' };
  const inv = ensureInventory(store);
  store.state.credits -= pack.price;
  const cards = [];
  for (let i = 0; i < pack.cards; i++) {
    const rarity = pickWeighted(pack.odds, rng);
    const card = rollCard(rarity, inv, store, rng);
    card.at = Date.now() + i;
    cards.push(card);
    if (card.kind === 'credits' && card.credits > 0) {
      store.state.credits += card.credits;
    }
  }
  inv.packsOpened += 1;
  inv.cards = cards.concat(inv.cards).slice(0, 60);
  store.save();
  return { ok: true, pack, cards };
}
