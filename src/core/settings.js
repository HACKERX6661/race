// Player settings: accessibility (epilepsy/strobe), steering + camera sensitivity, graphics
// quality presets, audio sliders, keybinds and display nickname. Stored in localStorage.

const KEY = 'horizon.settings.v2';

export const QUALITY_PRESETS = {
  low: { label: 'Low', dpr: 0.75, shadows: false, post: false, particles: 0.45, bloom: false, msaa: 0 },
  medium: { label: 'Medium', dpr: 1.0, shadows: true, post: true, particles: 0.75, bloom: false, msaa: 0 },
  high: { label: 'High', dpr: 1.35, shadows: true, post: true, particles: 1.0, bloom: true, msaa: 2 },
  ultra: { label: 'Ultra', dpr: 1.75, shadows: true, post: true, particles: 1.5, bloom: true, msaa: 4 },
};

export const DEFAULT_KEYBINDS = {
  gas: 'KeyW',
  brake: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  drift: 'Space',
  nitro: 'ShiftLeft',
  camera: 'KeyC',
  reset: 'KeyR',
};

export const KEYBIND_LABELS = {
  gas: 'Accelerate',
  brake: 'Brake / Reverse',
  left: 'Steer left',
  right: 'Steer right',
  drift: 'Drift (handbrake)',
  nitro: 'Boost (nitro)',
  camera: 'Change camera',
  reset: 'Reset car',
};

function defaults() {
  return {
    epilepsy: false, // when ON: no full-screen flashes, strobe flashes, speed-line pulses or bloom flashes
    steerSens: 1.0, // 0.4 .. 2.0 — steering input sensitivity
    camSens: 1.0, // 0.3 .. 2.5 — free-look / camera sensitivity
    quality: 'high', // low | medium | high | ultra
    volumes: { master: 0.85, music: 0.65, engine: 0.85, sfx: 0.85, weather: 0.7 }, // 0..1
    keybinds: { ...DEFAULT_KEYBINDS },
    nickname: '',
  };
}

const clamp = (n, lo, hi, fb) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fb;
};

function normalize(raw) {
  const d = defaults();
  const s = raw && typeof raw === 'object' ? raw : {};
  const out = defaults();
  out.epilepsy = !!s.epilepsy;
  out.steerSens = clamp(s.steerSens, 0.4, 2.0, d.steerSens);
  out.camSens = clamp(s.camSens, 0.3, 2.5, d.camSens);
  out.quality = QUALITY_PRESETS[s.quality] ? s.quality : d.quality;
  const v = s.volumes && typeof s.volumes === 'object' ? s.volumes : {};
  for (const k of Object.keys(d.volumes)) out.volumes[k] = clamp(v[k], 0, 1, d.volumes[k]);
  const kb = s.keybinds && typeof s.keybinds === 'object' ? s.keybinds : {};
  for (const k of Object.keys(d.keybinds)) {
    const code = typeof kb[k] === 'string' && kb[k].length <= 24 ? kb[k] : d.keybinds[k];
    out.keybinds[k] = code;
  }
  out.nickname = typeof s.nickname === 'string' ? s.nickname.trim().slice(0, 16) : '';
  return out;
}

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    return normalize(raw ? JSON.parse(raw) : null);
  } catch {
    return defaults();
  }
}

let state = read();
const listeners = new Set();

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full / private mode */ }
}

function emit(key) {
  for (const fn of listeners) { try { fn(state, key); } catch { /* listener errors must not break settings */ } }
}

export const settings = {
  get all() { return state; },
  get qualityPreset() { return QUALITY_PRESETS[state.quality] || QUALITY_PRESETS.high; },

  /** Subscribe to changes. Returns an unsubscribe function. */
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  /** Merge a partial patch (validated). */
  update(patch) {
    const next = normalize({ ...state, ...patch, volumes: { ...state.volumes, ...(patch.volumes || {}) }, keybinds: { ...state.keybinds, ...(patch.keybinds || {}) } });
    state = next;
    persist();
    emit('*');
    return state;
  },

  set(key, value) { return this.update({ [key]: value }); },
  setVolume(channel, value) { return this.update({ volumes: { [channel]: value } }); },
  setVolumeAll(value) {
    const v = clamp(value, 0, 1, 0.8);
    return this.update({ volumes: { master: v, music: v, engine: v, sfx: v, weather: v } });
  },

  /** Bind a key to an action. If another action already uses that key it is swapped to keep bindings unique. */
  setKeybind(action, code) {
    if (!(action in DEFAULT_KEYBINDS) || !code) return state;
    const kb = { ...state.keybinds };
    const prev = kb[action];
    for (const k of Object.keys(kb)) {
      if (k !== action && kb[k] === code) kb[k] = prev;
    }
    kb[action] = code;
    return this.update({ keybinds: kb });
  },

  resetKeybinds() { return this.update({ keybinds: { ...DEFAULT_KEYBINDS } }); },

  /** Effective multiplier for engine audio (master × engine). */
  get engineGain() { return state.volumes.master * state.volumes.engine; },
  get musicGain() { return state.volumes.master * state.volumes.music; },
  get sfxGain() { return state.volumes.master * state.volumes.sfx; },
  get weatherGain() { return state.volumes.master * state.volumes.weather; },

  /** Reload from storage (used by tests / reset). */
  reload() { state = read(); emit('*'); return state; },
};

export { normalize as normalizeSettings, defaults as defaultSettings, KEY as SETTINGS_KEY };
