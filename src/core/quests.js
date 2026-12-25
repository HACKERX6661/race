// Daily / Weekly / Monthly quests. Each cadence has its own pool, period key, timer and claim state.
// Quests refresh automatically when their period rolls over, and progress is saved in localStorage.
import { storage } from './storage.js';

const KEY = 'horizon.quests.v2';
export const CADENCES = ['daily', 'weekly', 'monthly'];
export const CADENCE_INFO = {
  daily: { label: 'Daily', picks: 3 },
  weekly: { label: 'Weekly', picks: 3 },
  monthly: { label: 'Monthly', picks: 3 },
};

// Reward = credits. `xp` is bonus Horizon Pass XP granted on claim.
const POOLS = {
  daily: [
    { id: 'd_race', title: 'Grid Regular', metric: 'race', goal: 2, reward: 1200, xp: 60, unit: 'races' },
    { id: 'd_win', title: 'Top Step', metric: 'win', goal: 1, reward: 1800, xp: 90, unit: 'wins' },
    { id: 'd_drift', title: 'Smoke Show', metric: 'drift', goal: 3000, reward: 1000, xp: 60, unit: 'drift pts' },
    { id: 'd_nitro', title: 'Bottle Opener', metric: 'nitro', goal: 15, reward: 900, xp: 50, unit: 's of boost' },
    { id: 'd_shortcut', title: 'Insider Line', metric: 'shortcut', goal: 2, reward: 1500, xp: 80, unit: 'shortcuts' },
    { id: 'd_pickup', title: 'Can Collector', metric: 'pickup', goal: 4, reward: 1000, xp: 60, unit: 'pickups' },
    { id: 'd_dist', title: 'Daily Commute', metric: 'distance', goal: 2500, reward: 1000, xp: 60, unit: 'm driven' },
    { id: 'd_clean', title: 'Clean Sheet', metric: 'cleanRace', goal: 1, reward: 1600, xp: 80, unit: 'clean races' },
  ],
  weekly: [
    { id: 'w_race', title: 'Weekend Warrior', metric: 'race', goal: 15, reward: 6000, xp: 300, unit: 'races' },
    { id: 'w_win', title: 'Podium Streak', metric: 'win', goal: 5, reward: 9000, xp: 450, unit: 'wins' },
    { id: 'w_drift', title: 'Drift Marathon', metric: 'drift', goal: 30000, reward: 6500, xp: 350, unit: 'drift pts' },
    { id: 'w_nitro', title: 'Boost Diet', metric: 'nitro', goal: 120, reward: 5500, xp: 300, unit: 's of boost' },
    { id: 'w_shortcut', title: 'Road Less Travelled', metric: 'shortcut', goal: 12, reward: 7500, xp: 400, unit: 'shortcuts' },
    { id: 'w_pickup', title: 'Can Do Attitude', metric: 'pickup', goal: 30, reward: 6000, xp: 320, unit: 'pickups' },
  ],
  monthly: [
    { id: 'm_race', title: 'Season Regular', metric: 'race', goal: 50, reward: 22000, xp: 1000, unit: 'races' },
    { id: 'm_win', title: 'Champion Material', metric: 'win', goal: 15, reward: 32000, xp: 1500, unit: 'wins' },
    { id: 'm_drift', title: 'Tyre Slayer', metric: 'drift', goal: 120000, reward: 24000, xp: 1100, unit: 'drift pts' },
    { id: 'm_dist', title: 'Road Tripper', metric: 'distance', goal: 60000, reward: 20000, xp: 900, unit: 'm driven' },
    { id: 'm_pickup', title: 'Recycling Hero', metric: 'pickup', goal: 100, reward: 18000, xp: 900, unit: 'pickups' },
    { id: 'm_clean', title: 'Untouchable', metric: 'cleanRace', goal: 10, reward: 26000, xp: 1200, unit: 'clean races' },
  ],
};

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
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ---------- period keys + expiry ----------
function pad(n) { return String(n).padStart(2, '0'); }
export function periodKey(cadence, now = Date.now()) {
  const d = new Date(now);
  if (cadence === 'daily') return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (cadence === 'monthly') return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  // ISO week (weeks start Monday)
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (t.getDay() + 6) % 7; // Mon=0..Sun=6
  t.setDate(t.getDate() - day + 3); // Thursday of this week decides the ISO year
  const isoYear = t.getFullYear();
  const jan4 = new Date(isoYear, 0, 4);
  const jan4Day = (jan4.getDay() + 6) % 7;
  const week1Mon = new Date(isoYear, 0, 4 - jan4Day);
  const week = 1 + Math.round((t - week1Mon) / (7 * 86400000));
  return `${isoYear}-W${pad(week)}`;
}

/** Milliseconds until the current period ends (local time). */
export function timeLeftMs(cadence, now = Date.now()) {
  const d = new Date(now);
  let end;
  if (cadence === 'daily') end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  else if (cadence === 'weekly') {
    const day = (d.getDay() + 6) % 7; // Mon=0
    end = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day + 7);
  } else end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return Math.max(0, end.getTime() - now);
}

/** "2d 4h" / "5h 12m" / "12m 08s" */
export function formatTimeLeft(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${pad(m)}m`;
  return `${m}m ${pad(sec)}s`;
}

function pickQuests(cadence, key) {
  const pool = POOLS[cadence].slice();
  const rng = mulberry32(hashStr(`${cadence}:${key}`));
  const picked = [];
  const want = Math.min(CADENCE_INFO[cadence].picks, pool.length);
  while (picked.length < want) picked.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return picked.map((q) => ({ ...q, cadence, key, progress: 0, claimed: false }));
}

function freshPeriod(cadence, key) {
  return { key, quests: pickQuests(cadence, key) };
}

function readAll() {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}
function writeAll(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* ignore */ }
}

let cache = null;

/** Load quests and roll any expired period over to a fresh set. */
export function ensureQuests(now = Date.now(), force = false) {
  if (cache && !force) {
    let stale = false;
    for (const c of CADENCES) if (!cache[c] || cache[c].key !== periodKey(c, now)) { stale = true; break; }
    if (!stale) return cache;
  }
  const saved = readAll();
  const next = {};
  for (const c of CADENCES) {
    const key = periodKey(c, now);
    const cur = saved[c];
    if (cur && cur.key === key && Array.isArray(cur.quests) && cur.quests.length) {
      next[c] = { key, quests: cur.quests.map((q) => ({ ...q, progress: Math.max(0, Math.min(q.goal, Number(q.progress) || 0)), claimed: !!q.claimed })) };
    } else {
      next[c] = freshPeriod(c, key);
    }
  }
  cache = next;
  writeAll(next);
  return cache;
}

/**
 * Record progress for a gameplay metric (race, win, drift, nitro, shortcut, pickup, distance, cleanRace).
 * Returns quests that just became complete (for a toast).
 */
export function recordQuest(metric, amount = 1, now = Date.now()) {
  const data = ensureQuests(now);
  const done = [];
  let changed = false;
  for (const c of CADENCES) {
    for (const q of data[c].quests) {
      if (q.metric !== metric || q.claimed || q.progress >= q.goal) continue;
      q.progress = Math.min(q.goal, q.progress + Math.max(0, Number(amount) || 0));
      changed = true;
      if (q.progress >= q.goal) done.push({ ...q });
    }
  }
  if (changed) writeAll(data);
  return done;
}

/** Claim a completed quest's reward. */
export function claimQuest(cadence, questId, now = Date.now(), store = storage) {
  if (!CADENCES.includes(cadence)) return { ok: false, error: 'Unknown quest type.' };
  const data = ensureQuests(now);
  const q = data[cadence].quests.find((x) => x.id === questId);
  if (!q) return { ok: false, error: 'Quest not found.' };
  if (q.claimed) return { ok: false, error: 'Already claimed.' };
  if (q.progress < q.goal) return { ok: false, error: 'Quest not complete yet.' };
  q.claimed = true;
  writeAll(data);
  store.addCredits(q.reward);
  const xp = store.addPassXp(q.xp || 0);
  return { ok: true, reward: q.reward, xp: q.xp || 0, tiersGained: xp.tiersGained || 0, component: this };
}

/** Board data for the quest UI: each cadence with its live time-left and quest list. */
export function questBoard(now = Date.now()) {
  const data = ensureQuests(now);
  return CADENCES.map((c) => ({
    cadence: c,
    label: CADENCE_INFO[c].label,
    key: data[c].key,
    timeLeftMs: timeLeftMs(c, now),
    timeLeft: formatTimeLeft(timeLeftMs(c, now)),
    quests: data[c].quests.map((q) => ({ ...q })),
    claimable: data[c].quests.filter((q) => !q.claimed && q.progress >= q.goal).length,
  }));
}

export function claimableCount(now = Date.now()) {
  return questBoard(now).reduce((n, b) => n + b.claimable, 0);
}

/** Debug / test helper only — not wired to any UI. */
export function _resetQuests() { cache = null; try { localStorage.removeItem(KEY); } catch { /* ignore */ } }
export { KEY as QUESTS_KEY };
