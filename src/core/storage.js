// Persistent localStorage profile: credits, Horizon Pass XP, garage, customizations, records.
import { QUESTS, CARS, PAINTS, RIMS, TIRES, XP_PER_TIER, MAX_PASS_TIERS, PASS_TIERS, MAP_IDS, BOT_LEVEL_IDS, getCar, questGoal, questReward, questDesc } from './catalog.js';

const HEX_RE = /^#[0-9a-f]{6}$/;
function cleanHex(hex) {
  const h = String(hex || '').trim().toLowerCase();
  return HEX_RE.test(h) ? h : null;
}

const STORAGE_KEY = 'horizon-drive-3d-save-v1';

function emptyBestTimes() {
  const out = {};
  for (const id of MAP_IDS) out[id] = null;
  return out;
}

function defaultState() {
  return {
    name: 'Driver',
    credits: 25000,
    passXp: 0,
    ownedCars: ['starter'],
    ownedPaints: PAINTS.slice(0, 10).map((p) => p.hex.toLowerCase()),
    ownedRims: ['stock'],
    ownedTires: ['stock'],
    seenTiers: 0,
    selectedCar: 'starter',
    customizations: {},
    claimedFree: [],
    claimedPremium: [],
    premiumUnlocked: false,
    bestTimes: emptyBestTimes(),
    totalDriftXp: 0,
    soundOn: true,
    cameraMode: 0,
    map: 'savanna', // last played map (used for menu preview + stats)
    mapMode: 'random', // 'random' | map id — an explicit manual pick; Random is the default
    botDifficulty: 'medium', // easy | medium | hard | ultra
    quests: {}, // id -> { p: progress, tier, done }
    questsClaimed: 0, // how many quest tiers have been claimed all-time
    customPaints: [], // hex colours mixed in the garage, newest first
    devMode: false, // unlocked with the developer code
  };
}

class Storage {
  constructor() {
    this.state = this._load();
    this._listeners = new Set();
    this._sanitizeQuests();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const merged = { ...defaultState(), ...parsed, bestTimes: { ...emptyBestTimes(), ...(parsed.bestTimes || {}) } };
      // Drop unknown / retired map ids saved by older builds
      if (!MAP_IDS.includes(merged.map)) merged.map = 'savanna';
      // Manual route only applies when the player explicitly chose a map; otherwise Random stays in charge
      merged.mapMode = merged.mapMode === 'random' || MAP_IDS.includes(merged.mapMode) ? merged.mapMode : 'random';
      // Older saves have no tyre list — keep the stock tyre available
      const rimIds = RIMS.map((r) => r.id);
      const tireIds = TIRES.map((t) => t.id);
      merged.ownedRims = Array.from(new Set(['stock', ...(Array.isArray(merged.ownedRims) ? merged.ownedRims : [])])).filter((id) => rimIds.includes(id));
      merged.ownedTires = Array.from(new Set(['stock', ...(Array.isArray(merged.ownedTires) ? merged.ownedTires : [])])).filter((id) => tireIds.includes(id));
      if (!BOT_LEVEL_IDS.includes(merged.botDifficulty)) merged.botDifficulty = 'medium';
      merged.customPaints = (Array.isArray(merged.customPaints) ? merged.customPaints : []).map(cleanHex).filter(Boolean).slice(0, 12);
      merged.ownedPaints = Array.from(new Set(['#1d4ed8', ...(Array.isArray(merged.ownedPaints) ? merged.ownedPaints : [])])).map((h) => String(h).toLowerCase()).filter((h) => HEX_RE.test(h));
      merged.devMode = !!merged.devMode;
      merged.questsClaimed = Math.max(0, Math.floor(Number(merged.questsClaimed) || 0));
      return merged;
    } catch {
      return defaultState();
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // private mode / storage full — game remains playable in memory
    }
    this._listeners.forEach((fn) => fn(this.state));
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _sanitizeQuests() {
    if (!this.state.quests || typeof this.state.quests !== 'object') this.state.quests = {};
    for (const q of QUESTS) {
      let st = this.state.quests[q.id];
      if (!st || typeof st !== 'object') {
        st = this.state.quests[q.id] = { p: 0, tier: 1, done: false, claimed: false };
      }
      st.tier = Math.max(1, Math.floor(Number(st.tier) || 1));
      // Old one-off quests that were already claimed roll straight into the next tier
      if (st.claimed) { st.tier += 1; st.p = 0; st.done = false; st.claimed = false; }
      const goal = questGoal(q, st.tier);
      st.p = Math.max(0, Math.min(goal, Number(st.p) || 0));
      st.done = !!st.done || st.p >= goal;
      st.claimed = false;
    }
  }

  /** Current tier's goal, payout and progress for one quest. */
  questInfo(id) {
    const q = QUESTS.find((x) => x.id === id);
    if (!q) return null;
    this._sanitizeQuests();
    const st = this.state.quests[id];
    const goal = questGoal(q, st.tier);
    return {
      ...q,
      tier: st.tier,
      p: st.p,
      goal,
      reward: questReward(q, st.tier),
      done: st.done,
      claimed: false,
      desc: questDesc(q, goal),
    };
  }

  /** All quests at their current tier, in board order. */
  questList() {
    return QUESTS.map((q) => this.questInfo(q.id));
  }

  /** Advance every quest that tracks `metric`. Returns quests that just completed. */
  addQuest(metric, n = 1) {
    this._sanitizeQuests();
    const done = [];
    for (const q of QUESTS) {
      if (q.metric !== metric) continue;
      const st = this.state.quests[q.id];
      const goal = questGoal(q, st.tier);
      if (st.done) continue;
      st.p = Math.min(goal, (st.p || 0) + n);
      if (st.p >= goal) { st.done = true; done.push(this.questInfo(q.id)); }
    }
    this.save();
    return done;
  }

  questState(id) {
    return this.questInfo(id) || { p: 0, done: false, claimed: false };
  }

  /** Claim a completed quest: pay its reward and start the next (harder, richer) tier. Returns credits paid, or 0. */
  claimQuest(id) {
    const info = this.questInfo(id);
    if (!info || !info.done) return 0;
    const st = this.state.quests[id];
    st.tier += 1;
    st.p = 0;
    st.done = false;
    st.claimed = false;
    this.state.questsClaimed = (this.state.questsClaimed || 0) + 1;
    this.state.credits = Math.max(0, Math.round(this.state.credits + info.reward));
    this.save();
    return info.reward;
  }

  /** [dev] Mark every quest as complete at its current tier. */
  completeAllQuests() {
    this._sanitizeQuests();
    for (const q of QUESTS) {
      const st = this.state.quests[q.id];
      st.p = questGoal(q, st.tier);
      st.done = true;
    }
    this.save();
  }

  // ===== Profile & economy =====
  addCredits(amount) {
    this.state.credits = Math.max(0, Math.round(this.state.credits + amount));
    this.save();
  }

  addPassXp(amount) {
    const gain = Math.max(0, Math.round(amount));
    if (!gain) return { gain: 0, tiersGained: 0 };
    const before = this.passTierReached();
    this.state.passXp += gain;
    const after = this.passTierReached();
    this.save();
    return { gain, tiersGained: Math.max(0, after - before), tierReached: after };
  }

  passTierReached() {
    const reached = Math.floor(this.state.passXp / XP_PER_TIER);
    return Math.max(0, Math.min(MAX_PASS_TIERS, reached));
  }

  passLevel() {
    return 1 + Math.floor(this.state.passXp / XP_PER_TIER);
  }

  passTierProgress() {
    const within = this.state.passXp % XP_PER_TIER;
    return {
      current: within,
      needed: XP_PER_TIER,
      pct: (within / XP_PER_TIER) * 100,
    };
  }

  // ===== Garage =====
  ownsCar(carId) {
    return this.state.ownedCars.includes(carId);
  }

  ownsPaint(hex) {
    if (!hex) return true;
    return this.state.ownedPaints.includes(hex.toLowerCase());
  }

  unlockPaint(hex) {
    const low = cleanHex(hex);
    if (!low) return false;
    if (!this.state.ownedPaints.includes(low)) {
      this.state.ownedPaints.push(low);
      this.save();
      return true;
    }
    return false;
  }

  /** Buy a shop paint with credits. Returns { ok, owned, cost } or { ok: false, reason }. */
  buyPaint(hex, price = 0) {
    const low = cleanHex(hex);
    if (!low) return { ok: false, reason: 'invalid' };
    if (this.state.ownedPaints.includes(low)) return { ok: true, owned: true };
    const cost = Math.max(0, Math.round(price || 0));
    if (this.state.credits < cost) return { ok: false, reason: 'credits' };
    this.state.credits -= cost;
    this.state.ownedPaints.push(low);
    this.save();
    return { ok: true, owned: false, cost };
  }

  /** Save a custom mixed colour to the garage palette (free, capped at 12) and make sure it is owned. */
  saveCustomPaint(hex) {
    const low = cleanHex(hex);
    if (!low) return null;
    const list = Array.isArray(this.state.customPaints) ? this.state.customPaints.filter((h) => h !== low) : [];
    list.unshift(low);
    this.state.customPaints = list.slice(0, 12);
    if (!this.state.ownedPaints.includes(low)) this.state.ownedPaints.push(low);
    this.save();
    return low;
  }

  ownsRim(id) {
    return this.state.ownedRims.includes(id);
  }

  ownsTire(id) {
    return this.state.ownedTires.includes(id);
  }

  /** Buy a rim or tyre with credits (idempotent if already owned). */
  buyUpgrade(kind, id, price = 0) {
    const key = kind === 'tire' ? 'ownedTires' : 'ownedRims';
    const list = this.state[key];
    if (list.includes(id)) return { ok: true, owned: true };
    const cost = Math.max(0, Math.round(price || 0));
    if (this.state.credits < cost) return { ok: false, reason: 'credits' };
    this.state.credits -= cost;
    list.push(id);
    this.save();
    return { ok: true, owned: false, cost };
  }

  getCustomization(carId) {
    const car = getCar(carId);
    const basePaint = (car.baseColor || '#1d4ed8').toLowerCase();
    const ownedDefault = this.ownsPaint(basePaint) ? basePaint : '#1d4ed8';
    const saved = this.state.customizations[carId] || {};
    return {
      paint: saved.paint && this.ownsPaint(saved.paint) ? saved.paint : ownedDefault,
      finish: saved.finish || 'metallic',
      spoiler: saved.spoiler || car.defaultSpoiler || 'gt',
      rims: saved.rims && this.ownsRim(saved.rims) ? saved.rims : 'stock',
      tires: saved.tires && this.ownsTire(saved.tires) ? saved.tires : 'stock',
    };
  }

  setCustomization(carId, patch) {
    const cur = this.getCustomization(carId);
    this.state.customizations[carId] = { ...cur, ...patch };
    this.save();
  }

  buyCar(carId) {
    const car = getCar(carId);
    if (this.ownsCar(carId)) return { ok: true, owned: true };
    if (this.state.credits < car.price) {
      return { ok: false, reason: 'Not enough credits' };
    }
    this.state.credits -= car.price;
    this.state.ownedCars.push(carId);
    this.save();
    return { ok: true, owned: true };
  }

  selectCar(carId) {
    if (!this.ownsCar(carId)) return false;
    this.state.selectedCar = carId;
    this.save();
    return true;
  }

  setMap(mapId) {
    this.state.map = MAP_IDS.includes(mapId) ? mapId : 'savanna';
    this.save();
  }

  /** Route mode: 'random' (a fresh map every race) or an explicit map id. Never stale: Random wins. */
  setMapMode(mode) {
    if (mode === 'random') this.state.mapMode = 'random';
    else if (MAP_IDS.includes(mode)) { this.state.mapMode = mode; this.state.map = mode; }
    else this.state.mapMode = 'random';
    this.save();
    return this.state.mapMode;
  }

  /** The manually chosen map id, or null when Random is selected. */
  manualMap() {
    return this.state.mapMode !== 'random' && MAP_IDS.includes(this.state.mapMode) ? this.state.mapMode : null;
  }

  setBotDifficulty(id) {
    if (!BOT_LEVEL_IDS.includes(id)) return false;
    this.state.botDifficulty = id;
    this.save();
    return true;
  }

  // ===== Developer mode =====
  setDevMode(on) {
    this.state.devMode = !!on;
    this.save();
  }

  /** [dev] Unlock every car, paint, rim and tyre. */
  unlockEverything() {
    for (const c of CARS) if (!this.state.ownedCars.includes(c.id)) this.state.ownedCars.push(c.id);
    for (const p of PAINTS) if (!this.state.ownedPaints.includes(p.hex.toLowerCase())) this.state.ownedPaints.push(p.hex.toLowerCase());
    for (const r of RIMS) if (!this.state.ownedRims.includes(r.id)) this.state.ownedRims.push(r.id);
    for (const t of TIRES) if (!this.state.ownedTires.includes(t.id)) this.state.ownedTires.push(t.id);
    this.state.premiumUnlocked = true;
    this.save();
  }

  setBestTime(mapId, seconds) {
    const prev = this.state.bestTimes[mapId];
    if (prev == null || seconds < prev) {
      this.state.bestTimes[mapId] = Number(seconds.toFixed(2));
      this.save();
      return true;
    }
    return false;
  }

  setName(name) {
    const clean = String(name || 'Driver').trim().slice(0, 16) || 'Driver';
    this.state.name = clean;
    this.save();
    return clean;
  }

  setSound(on) {
    this.state.soundOn = !!on;
    this.save();
  }

  cycleCamera() {
    this.state.cameraMode = (this.state.cameraMode + 1) % 3;
    this.save();
    return this.state.cameraMode;
  }

  // ===== Horizon Pass rewards =====
  grantsReward(reward) {
    if (!reward) return 'No reward';
    if (reward.type === 'credits') {
      this.state.credits += reward.amount;
      return `+${reward.amount.toLocaleString()} Credits`;
    }
    if (reward.type === 'paint') {
      this.unlockPaint(reward.paint);
      return `Paint unlocked: ${reward.name}`;
    }
    if (reward.type === 'car') {
      if (!this.state.ownedCars.includes(reward.carId)) {
        this.state.ownedCars.push(reward.carId);
      }
      return `Car unlocked: ${getCar(reward.carId).name}`;
    }
    if (reward.type === 'rims') {
      if (!this.state.ownedRims.includes(reward.rims)) {
        this.state.ownedRims.push(reward.rims);
      }
      return `Rims unlocked: ${reward.name}`;
    }
    return reward.name;
  }

  isTierClaimed(track, tier) {
    const arr = track === 'premium' ? this.state.claimedPremium : this.state.claimedFree;
    return arr.includes(tier);
  }

  canClaimTier(track, tier) {
    if (this.isTierClaimed(track, tier)) return false;
    if (track === 'premium' && !this.state.premiumUnlocked) return false;
    return this.passTierReached() >= tier;
  }

  claimTier(track, tier) {
    const tierDef = PASS_TIERS[tier - 1];
    if (!tierDef) return { ok: false, message: 'Unknown tier' };
    if (track === 'premium' && !this.state.premiumUnlocked) {
      return { ok: false, message: 'Premium Pass is locked' };
    }
    if (this.isTierClaimed(track, tier)) return { ok: false, message: 'Already claimed' };
    if (this.passTierReached() < tier) return { ok: false, message: 'Tier XP not reached yet' };

    const reward = track === 'premium' ? tierDef.premiumReward : tierDef.freeReward;
    const msg = this.grantsReward(reward);
    const arr = track === 'premium' ? this.state.claimedPremium : this.state.claimedFree;
    arr.push(tier);
    this.save();
    return { ok: true, message: msg, reward };
  }

  unlockPremiumPass() {
    if (this.state.premiumUnlocked) return false;
    this.state.premiumUnlocked = true;
    this.save();
    return true;
  }

  claimAllAvailable(track) {
    const messages = [];
    for (let t = 1; t <= this.passTierReached(); t++) {
      if (this.canClaimTier(track, t)) {
        const res = this.claimTier(track, t);
        if (res.ok) messages.push(`Tier ${t}: ${res.message}`);
      }
    }
    return messages;
  }

  resetAll(keepDev = false) {
    const dev = keepDev && this.state && this.state.devMode;
    this.state = defaultState();
    this.state.devMode = !!dev;
    this.save();
  }
}

export const storage = new Storage();
export { CARS };
