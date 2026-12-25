// Race film: a TV-style broadcast of the WHOLE race, cut between many camera angles, with
// slow-motion instant replays of crashes (rival contacts, guardrail smashes, hard hits).
//
// It never touches the main camera: each captured frame renders the live scene once more from
// `this.cam` into a small corner viewport of the WebGL canvas, reads those pixels back, flips them
// into a 640×360 2D canvas and feeds that canvas to MediaRecorder via captureStream(). The main
// composer pass that follows in the same frame overwrites the viewport, so the player never sees
// the film pass.
//
// Instant replays: every frame the film keeps a short ring buffer of all car poses (position, yaw,
// wheel spin, steer, brake/throttle lights, body lean — 12 floats per car). When the engine reports
// a crash, the director stops filming live for a few seconds and instead replays the last ~1.8 s
// around the impact at 0.36× speed from three angles (trackside → orbit on the impact → low front
// quarter). The cars are posed from the buffer, the frame is captured, and the live transforms are
// restored immediately so the player's own view is untouched.
import * as THREE from 'three';

export const FILM_W = 640;
export const FILM_H = 360;
export const FILM_FPS = 12;
export const FILM_MAX_SECONDS = 240; // hard cap: a stalled race can never record forever

// ---- instant replay timing (action seconds unless noted) ----
export const REPLAY_PRE = 1.75;      // shown before the impact
export const REPLAY_POST = 0.75;     // shown after the impact
export const REPLAY_SPEED = 0.36;    // slow-motion factor (film seconds per action second = 1/0.36)
const REPLAY_BUF = REPLAY_PRE + 1.0; // seconds of pose history kept
const REPLAY_COOLDOWN = 3.2;         // film seconds after an insert ends before the next may start
const POSE_STRIDE = 12;              // floats per car: x y z yaw rx rz spin steer brake boost pitch roll
const MAX_FILM_CARS = 8;             // player + up to 7 rivals / remotes

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** True when this browser can record a canvas stream (Chrome / Edge / Firefox / Safari 15+). */
export function filmSupported() {
  try {
    if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined') return false;
    if (typeof HTMLCanvasElement.prototype.captureStream !== 'function') return false;
    const c = document.createElement('canvas');
    return !!c.getContext && !!c.getContext('2d');
  } catch {
    return false;
  }
}

function pickMime() {
  const list = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4;codecs=avc1.42E01E', 'video/mp4'];
  for (const m of list) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch { /* try the next one */ }
  }
  return '';
}

/** Tiny seeded PRNG so the cut sequence is varied but deterministic per race film. */
function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (e) => { const k = clamp(e, 0, 1); return k * k * (3 - 2 * k); };
/** Shortest-path angle lerp. */
function lerpAngle(a, b, k) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

/**
 * Decide which crash events deserve a slow-motion instant replay and how strong they are.
 * Pure helper (also used by the tests): returns { kind, impact } or null.
 */
export function replayWorthy(ev) {
  if (!ev || !ev.type) return null;
  if (ev.type === 'barrier') return { kind: 'barrier', impact: clamp(0.45 + (ev.speed || 0) * 0.025, 0.45, 1) };
  if (ev.type === 'crash') {
    if (ev.cause === 'wall') return (ev.intensity || 0) >= 0.28 ? { kind: 'wall', impact: clamp(ev.intensity || 0.4, 0.3, 1) } : null;
    // car-to-car (AI rival or online racer): always worth a replay
    if (ev.cause === 'car' || ev.cause === 'player') return { kind: 'car', impact: clamp(0.4 + (ev.intensity || 0.3) * 0.6, 0.4, 1) };
    return ev.intensity >= 0.25 ? { kind: 'crash', impact: clamp(ev.intensity, 0.3, 1) } : null;
  }
  if (ev.type === 'obstacleHit') return (ev.speed || 0) >= 5.5 ? { kind: 'obstacle', impact: clamp(0.35 + ev.speed * 0.03, 0.35, 0.9) } : null;
  return null;
}

/** Which of the three replay shots is on screen at action time `rt`? 0 trackside, 1 orbit, 2 low front. */
export function replayShotAt(rt, impactT, t1) {
  if (rt < impactT - 0.03) return 0;
  if (rt < impactT + 0.42 && impactT + 0.42 < t1) return 1;
  return 2;
}

export class RaceFilm {
  /**
   * @param {object} engine  GameEngine (renderer, scene, race, onlineMode)
   * @param {{ onDone?: (info: object) => void }} hooks  onDone fires once the clip is finalised:
   *        { url, blob, mime, ext, filename, seconds, sizeMB }
   */
  constructor(engine, { onDone = null } = {}) {
    this.engine = engine;
    this.onDone = onDone;
    // Online races are not filmed (remote cars are not on this machine's timeline)
    this.supported = filmSupported() && !engine.onlineMode;
    this.active = false;
    this.done = false;
    this.cancelled = false;
    this.t = 0;      // film clock (real seconds while recording)
    this.acc = 0;
    this.frame = 0;
    this.cam = new THREE.PerspectiveCamera(52, FILM_W / FILM_H, 0.2, 3200);
    this.cam.name = 'race-film-cam';
    this.cam.position.set(0, 12, 20);
    this.look = new THREE.Vector3();
    this.camInit = false;
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
    this._buf = null;
    this._img = null;
    this._size = { x: 0, y: 0 };
    this.chunks = [];
    this.url = null;
    this.recorder = null;
    this.stream = null;
    this._watchdog = 0;
    this.errors = 0;
    // director + replay state
    this.hist = [];                 // pose ring buffer [{ t, k: Float32Array }]
    this.cars = [];                 // CarVisuals currently filmed ([player, ...rivals])
    this._pose = new Float32Array(MAX_FILM_CARS * POSE_STRIDE);
    this._live = new Float32Array(MAX_FILM_CARS * POSE_STRIDE);
    this.shot = null;               // current live shot
    this.prevKind = '';
    this.replay = null;             // active instant replay insert
    this.pendingReplay = null;      // request waiting for the next update
    this.nextReplayAt = 0;          // film time when the next insert may start
    this.replaysDone = 0;
    this.rng = makeRng(0x51f15e);
    this._wasPaused = false;
  }

  /** Start filming a race. Returns false when recording is not possible here. */
  begin(map, race) {
    if (!this.supported || this.active || !map || !race) return false;
    this.map = map;
    this.race = race;
    try {
      this._startRecorder();
    } catch (err) {
      console.warn('[film] recorder unavailable', err);
      this.supported = false;
      this._teardownRecorder();
      return false;
    }
    this.active = true;
    this.done = false;
    this.cancelled = false;
    this.t = 0;
    this.acc = 0;
    this.frame = 0;
    this.camInit = false;
    this.errors = 0;
    this.hist = [];
    this.cars = [];
    this.shot = null;
    this.prevKind = '';
    this.replay = null;
    this.pendingReplay = null;
    this.nextReplayAt = 5.0; // first instant replay at the earliest 5 s into the film
    this.replaysDone = 0;
    this.rng = makeRng((map.id || 'race').split('').reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) || 1);
    this._wasPaused = false;
    try { this._syncCars(); } catch { /* filled in again on the first update */ }
    return true;
  }

  /** Engine hook: report a race event. Crash-like events queue a slow-motion instant replay. */
  noteEvent(ev) {
    if (!this.active || this.done || this.replay) return;
    const worth = replayWorthy(ev);
    if (!worth) return;
    // Keep the strongest pending request until the cooldown allows it
    if (this.pendingReplay && this.pendingReplay.impact >= worth.impact) return;
    this.pendingReplay = { ...worth, at: this.t, x: Number.isFinite(ev.x) ? ev.x : null, z: Number.isFinite(ev.z) ? ev.z : null };
  }

  _startRecorder() {
    const canvas = document.createElement('canvas');
    canvas.width = FILM_W;
    canvas.height = FILM_H;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D canvas unavailable');
    this.canvas = canvas;
    this.ctx = ctx;
    this._img = ctx.createImageData(FILM_W, FILM_H);
    this._buf = new Uint8Array(FILM_W * FILM_H * 4);
    this.mime = pickMime();
    const opts = { videoBitsPerSecond: 2400000 };
    if (this.mime) opts.mimeType = this.mime;
    this.stream = canvas.captureStream(FILM_FPS);
    this.recorder = new MediaRecorder(this.stream, opts);
    this.chunks = [];
    this.recorder.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.recorder.onerror = (e) => {
      console.warn('[film] recorder error', e && e.error);
      this._finalize(false);
    };
    this.recorder.onstop = () => this._finalize(true);
    // Paint one dark frame so the stream starts with a valid picture before the first capture
    ctx.fillStyle = '#05070c';
    ctx.fillRect(0, 0, FILM_W, FILM_H);
    this.recorder.start(1000);
  }

  // ================================================================== car pose recording
  /** Keep the filmed car list in sync with the race (player first, then rivals). */
  _syncCars() {
    const race = this.race;
    const list = [];
    const pc = race.player && race.player.car;
    if (!pc) return;
    list.push(pc);
    const rs = race.rivals || [];
    for (let i = 0; i < rs.length && list.length < MAX_FILM_CARS; i++) {
      if (rs[i] && rs[i].car) list.push(rs[i].car);
    }
    if (list.length !== this.cars.length || list.some((c, i) => c !== this.cars[i])) {
      this.cars = list;
      this.hist.length = 0; // different cast → old poses do not match any more
    }
  }

  /** Read the visual state of one car into `out` at offset `off` (12 floats). */
  _readCar(v, out, off) {
    const g = v.group;
    out[off] = g.position.x;
    out[off + 1] = g.position.y;
    out[off + 2] = g.position.z;
    out[off + 3] = g.rotation.y;
    out[off + 4] = g.rotation.x;
    out[off + 5] = g.rotation.z;
    out[off + 6] = v.spinAngle || 0;
    out[off + 7] = v.steerAngle || 0;
    out[off + 8] = v.brakeLevel || 0;
    out[off + 9] = v.boostLevel || 0;
    out[off + 10] = v.shell ? v.shell.rotation.x : 0;
    out[off + 11] = v.shell ? v.shell.rotation.z : 0;
  }

  /**
   * Pose one car from `src` at offset `off` and push the derived visuals (wheel spin, steering,
   * brake light, nitro flames, body lean) via update(0, …) — no timer advances, so a live car can
   * be posed and restored without any side effect.
   */
  _writeCar(v, src, off) {
    const g = v.group;
    g.position.set(src[off], src[off + 1], src[off + 2]);
    g.rotation.set(src[off + 4], src[off + 3], src[off + 5]);
    v.spinAngle = src[off + 6];
    if (typeof v.setSteer === 'function') v.setSteer(src[off + 7]); else v.steerAngle = src[off + 7];
    v.brakeLevel = src[off + 8];
    v.boostLevel = src[off + 9];
    if (v.shell) { v.shell.rotation.x = src[off + 10]; v.shell.rotation.z = src[off + 11]; }
    const brake = v.brakeLevel;
    const boost = v.boostLevel;
    v.update(0, { speed: 0, braking: brake > 0.5, handbrake: false, boosting: false, boost: 0, roll: src[off + 11], pitch: src[off + 10] });
    // update(0) leaves the boost level untouched; make sure the flame scale + light match it
    try {
      for (let i = 0; i < v.flames.length; i++) {
        const f = v.flames[i];
        const on = boost > 0.04;
        f.visible = on;
        if (on) {
          const wid = 0.8 + 0.3 * Math.min(1, boost);
          f.scale.set(wid, wid, Math.max(0.05, boost * (1.0 + 0.5 * Math.min(1.2, boost))));
        }
      }
      if (v.boostLight) v.boostLight.intensity = boost * 30;
    } catch { /* cosmetic */ }
  }

  /** Append the current pose of every filmed car to the ring buffer. */
  _recordPose() {
    const n = this.cars.length;
    if (!n) return;
    const k = new Float32Array(n * POSE_STRIDE);
    for (let i = 0; i < n; i++) {
      try { this._readCar(this.cars[i], k, i * POSE_STRIDE); } catch { /* skip */ }
    }
    const now = this.t;
    // Skip duplicates (paused frames etc.)
    const last = this.hist[this.hist.length - 1];
    if (last && now - last.t < 0.0005) return;
    this.hist.push({ t: now, k });
    const cut = now - REPLAY_BUF;
    while (this.hist.length > 2 && this.hist[1].t < cut) this.hist.shift();
  }

  /** Interpolated pose of all cars at film time `t` → written into `out`. */
  _samplePose(t, out) {
    const h = this.hist;
    const n = h.length;
    if (!n) return false;
    const stride = this.cars.length * POSE_STRIDE;
    out.fill(0, 0, stride);
    if (t <= h[0].t) { out.set(h[0].k.subarray(0, stride)); return true; }
    if (t >= h[n - 1].t) { out.set(h[n - 1].k.subarray(0, stride)); return true; }
    // binary search for the pair around t
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (h[mid].t <= t) lo = mid; else hi = mid;
    }
    const a = h[lo], b = h[hi];
    const span = b.t - a.t;
    const e = span > 1e-6 ? clamp((t - a.t) / span, 0, 1) : 0;
    const ka = a.k, kb = b.k;
    for (let i = 0; i < this.cars.length; i++) {
      const o = i * POSE_STRIDE;
      out[o] = lerp(ka[o], kb[o], e);
      out[o + 1] = lerp(ka[o + 1], kb[o + 1], e);
      out[o + 2] = lerp(ka[o + 2], kb[o + 2], e);
      out[o + 3] = lerpAngle(ka[o + 3], kb[o + 3], e);
      out[o + 4] = lerp(ka[o + 4], kb[o + 4], e);
      out[o + 5] = lerp(ka[o + 5], kb[o + 5], e);
      out[o + 6] = lerp(ka[o + 6], kb[o + 6], e);
      out[o + 7] = lerp(ka[o + 7], kb[o + 7], e);
      out[o + 8] = lerp(ka[o + 8], kb[o + 8], e);
      out[o + 9] = lerp(ka[o + 9], kb[o + 9], e);
      out[o + 10] = lerp(ka[o + 10], kb[o + 10], e);
      out[o + 11] = lerp(ka[o + 11], kb[o + 11], e);
    }
    return true;
  }

  // ================================================================== instant replay insert
  /** Begin a slow-motion replay of the last REPLAY_PRE seconds up to the impact. */
  _startReplay(req) {
    const h = this.hist;
    if (h.length < 6) return false;
    const T = Math.min(req.at, h[h.length - 1].t);
    const t0 = Math.max(h[0].t + 0.02, T - REPLAY_PRE);
    const t1 = T + REPLAY_POST;
    if (T - t0 < 0.5) return false;
    // Hero + nearest other car at the impact → crash point, travel direction, camera side
    this._samplePose(T, this._pose);
    const P = this._pose;
    const hx = P[0], hy = P[1], hz = P[2], hyaw = P[3];
    let ox = hx, oz = hz, other = -1, best = 1e9;
    for (let i = 1; i < this.cars.length; i++) {
      const o = i * POSE_STRIDE;
      const d2 = (P[o] - hx) ** 2 + (P[o + 2] - hz) ** 2;
      if (d2 < best) { best = d2; other = i; ox = P[o]; oz = P[o + 2]; }
    }
    if (best > 14 * 14) { other = -1; ox = hx; oz = hz; } // nobody close: the impact is with the scenery
    // Travel direction of the hero just before the impact
    this._samplePose(Math.max(t0, T - 0.3), this._live);
    const L = this._live;
    let dx = hx - L[0], dz = hz - L[2];
    let dl = Math.hypot(dx, dz);
    if (dl < 0.4) { dx = -Math.sin(hyaw); dz = -Math.cos(hyaw); dl = 1; }
    dx /= dl; dz /= dl;
    const rx = -dz, rz = dx;
    const side = this.rng() < 0.5 ? 1 : -1;
    const cx = req.x != null && Math.hypot(req.x - hx, req.z - hz) < 6 ? req.x : (hx + ox) / 2;
    const cz = req.z != null && Math.hypot(req.x - hx, req.z - hz) < 6 ? req.z : (hz + oz) / 2;
    const cy = hy - 0.35;
    // Static trackside camera for shot 0: ahead of the impact, to the side, looking at the crash point
    const camAhead = 10.5, camSide = side * 7.4;
    this.replay = {
      kind: req.kind, impact: req.impact, other, side,
      T, t0, t1, rt: t0, speed: REPLAY_SPEED,
      dx, dz, rx, rz,
      cx, cy, cz,
      cam0: { x: cx + dx * camAhead + rx * camSide, y: cy + 1.85, z: cz + dz * camAhead + rz * camSide },
      spawned: false, shot: -1,
      // restart the live director with a wide chase shot right after the insert
      seedA: this.rng() * 6.28,
    };
    this.shot = null;
    this.prevKind = 'chase';
    // next insert only after this one has played out (+ cooldown)
    const filmLen = (t1 - t0) / REPLAY_SPEED;
    this.nextReplayAt = this.t + filmLen + REPLAY_COOLDOWN;
    this.replaysDone++;
    return true;
  }

  /** Camera director for the replay insert at action time `rt` (pose in `this._pose`). */
  _placeReplayCam(r, rt) {
    const P = this._pose;
    const shot = replayShotAt(rt, r.T, r.t1);
    const hx = P[0], hy = P[1], hz = P[2];
    const o = r.other > 0 ? r.other * POSE_STRIDE : -1;
    // Where to look: between the two cars while they are tangled, then on the hero
    let tx = hx, ty = hy + 0.65, tz = hz;
    if (o >= 0 && shot < 2) {
      const ox = P[o], oz = P[o + 2];
      if (Math.hypot(ox - hx, oz - hz) < 16) { tx = (hx + ox) / 2; ty = (hy + P[o + 1]) / 2 + 0.6; tz = (hz + oz) / 2; }
    }
    let px, py, pz, fov = 46;
    if (shot === 0) {
      // Trackside: static low camera, the pack sweeps into frame and hits
      px = r.cam0.x; py = r.cam0.y; pz = r.cam0.z;
      const e = smooth((rt - r.t0) / Math.max(0.2, r.T - 0.03 - r.t0));
      px += r.dx * 1.6 * e; pz += r.dz * 1.6 * e; // tiny push-in so it is not completely frozen
      fov = 40;
    } else if (shot === 1) {
      // Impact orbit: low and close, sweeping around the contact point
      const e = clamp((rt - (r.T - 0.03)) / 0.45, 0, 1);
      const a = r.seedA + r.side * (0.35 + 1.0 * e);
      const rad = 6.4 - 0.9 * e;
      px = r.cx + r.rx * Math.sin(a) * rad - r.dx * Math.cos(a) * rad;
      pz = r.cz + r.rz * Math.sin(a) * rad - r.dz * Math.cos(a) * rad;
      py = r.cy + 1.25 + 0.35 * e;
      fov = 48;
    } else {
      // Low front quarter: the hero (and the rival if close) slide / spin past the lens
      const e = clamp((rt - (r.T + 0.42)) / Math.max(0.1, r.t1 - r.T - 0.42), 0, 1);
      const ahead = 6.8 - 1.6 * e, lat = r.side * (3.0 - 0.5 * e);
      px = r.cx + r.dx * ahead + r.rx * lat;
      pz = r.cz + r.dz * ahead + r.rz * lat;
      py = r.cy + 0.78 + 0.3 * e;
      fov = 44;
    }
    if (this.replay.shot !== shot) {
      this.replay.shot = shot;
      this.cam.fov = fov;
      this.cam.updateProjectionMatrix();
    }
    this.cam.position.set(px, py, pz);
    this.look.set(tx, ty, tz);
    this.cam.lookAt(this.look);
    this.cam.updateMatrixWorld();
  }

  /** Capture one slow-motion replay frame: pose cars from history, render, read back, restore. */
  _captureReplay() {
    const r = this.replay;
    const eng = this.engine;
    const rt = r.rt;
    if (!this._samplePose(rt, this._pose)) return;
    // Live poses are saved so the player's own view is exactly as the engine left it
    for (let i = 0; i < this.cars.length; i++) {
      try { this._readCar(this.cars[i], this._live, i * POSE_STRIDE); } catch { /* skip */ }
    }
    try {
      // Spark / dust burst at the moment of impact (only once per replay)
      if (!r.spawned && rt >= r.T - 0.02) {
        r.spawned = true;
        try {
          const P = this._pose;
          const ix = r.other > 0 ? (P[0] + P[r.other * POSE_STRIDE]) / 2 : P[0];
          const iy = r.other > 0 ? (P[1] + P[r.other * POSE_STRIDE + 1]) / 2 : P[1];
          const iz = r.other > 0 ? (P[2] + P[r.other * POSE_STRIDE + 2]) / 2 : P[2];
          if (typeof eng._spawnCrashDebris === 'function') eng._spawnCrashDebris(ix, iy, iz, r.impact, r.dx, r.dz);
        } catch { /* cosmetic */ }
      }
      this._applyPoseFrom(this._pose);
      try { this._placeReplayCam(r, rt); } catch { /* keeps previous camera */ }
      this._captureFrame();
      // Slow-motion particles: let the smoke / sparks evolve at the slow-motion rate
      try { if (typeof eng._updateSmoke === 'function') eng._updateSmoke((1 / FILM_FPS) * r.speed); } catch { /* cosmetic */ }
    } finally {
      // Restore the live race state for the player's view this frame
      this._applyPoseFrom(this._live);
    }
  }

  _applyPoseFrom(src) {
    for (let i = 0; i < this.cars.length; i++) {
      try { this._writeCar(this.cars[i], src, i * POSE_STRIDE); } catch { /* skip */ }
    }
  }

  // ================================================================== live director (multi-angle cut)
  /** Road frame at the player's car: unit tangent (or heading) + right vector. */
  _roadFrame(p) {
    const smp = p.sample;
    let fx, fz;
    if (smp && smp.tangent) { fx = smp.tangent.x; fz = smp.tangent.z; }
    else { const h = p.heading || 0; fx = -Math.sin(h); fz = -Math.cos(h); }
    const len = Math.hypot(fx, fz) || 1;
    fx /= len; fz /= len;
    return { fx, fz, rx: -fz, rz: fx };
  }

  /** A point on the road `ahead` metres in front of the player's sample, offset `lat` sideways. */
  _roadPointAhead(p, ahead, lat, hOff = 1.5) {
    const S = this.map && this.map.samples;
    const N = S ? S.length : 0;
    if (N < 8) {
      const c = p.car.group.position;
      const f = this._roadFrame(p);
      return { x: c.x + f.fx * ahead + f.rx * lat, y: c.y + hOff, z: c.z + f.fz * ahead + f.rz * lat, fx: f.fx, fz: f.fz };
    }
    const spacing = Math.max(1, (this.map.length || (N * 4)) / N);
    const k = Math.max(1, Math.round(ahead / spacing));
    const s = S[(((p.sampleIdx || 0) + k) % N + N) % N];
    return { x: s.pos.x + s.right.x * lat, y: s.pos.y + hOff, z: s.pos.z + s.right.z * lat, fx: s.tangent.x, fz: s.tangent.z };
  }

  /** Pick the next live shot (never the same kind twice in a row; trackside cams show up now and then). */
  _startShot() {
    const p = this.race && this.race.player;
    if (!p || !p.car) return;
    const c = p.car.group.position;
    const f = this._roadFrame(p);
    const rng = this.rng;
    // Weighted bag of shot kinds
    const bag = ['chase', 'side', 'front', 'drone', 'heli', 'wheel', 'side', 'front', 'trackside', 'chase', 'drone'];
    let kind = bag[Math.floor(rng() * bag.length)];
    if (kind === this.prevKind) kind = bag[(bag.indexOf(kind) + 3) % bag.length];
    if (this.t < 4 && kind === 'trackside') kind = 'chase';
    if (this.t > FILM_MAX_SECONDS - 6) kind = 'chase';
    const sh = { kind, t: 0, side: rng() < 0.5 ? 1 : -1, dur: 3.4, fov: 52 };
    if (kind === 'chase') sh.dur = 3.6 + rng() * 0.9;
    else if (kind === 'side') { sh.dur = 2.8 + rng() * 0.8; sh.fov = 42; }
    else if (kind === 'front') { sh.dur = 2.4 + rng() * 0.6; sh.fov = 40; }
    else if (kind === 'drone') { sh.dur = 3.0 + rng() * 0.8; sh.fov = 44; }
    else if (kind === 'heli') { sh.dur = 3.8 + rng() * 1.0; sh.fov = 48; }
    else if (kind === 'wheel') { sh.dur = 2.0 + rng() * 0.6; sh.fov = 38; }
    else if (kind === 'trackside') {
      sh.dur = 3.0; sh.fov = 36;
      const ahead = 34 + clamp(Math.abs(p.speed || 0), 0, 85) * 1.0;
      const lat = sh.side * Math.max(2.6, (this.map && this.map.halfWidth ? this.map.halfWidth : 8) - 1.5);
      const q = this._roadPointAhead(p, ahead, lat, 1.55);
      sh.x = q.x; sh.y = q.y; sh.z = q.z; sh.fx = q.fx; sh.fz = q.fz;
      sh.lx = c.x; sh.ly = c.y + 0.75; sh.lz = c.z;
    }
    this.prevKind = kind;
    this.shot = sh;
  }

  /** Place the film camera for the current live shot (shot-local clock advances here). */
  _placeLiveCam(sh, dt) {
    const p = this.race.player;
    const c = p.car.group.position;
    const { fx, fz, rx, rz } = this._roadFrame(p);
    sh.t += dt;
    const e = clamp(sh.t / Math.max(0.001, sh.dur), 0, 1);
    const es = smooth(e);
    const t = sh.t + sh.side * 1.7;
    let px, py, pz, lx, ly, lz;
    switch (sh.kind) {
      case 'chase': {
        const back = 8.4 + 1.4 * es;
        const side = sh.side * (2.2 + Math.sin(t * 0.33) * 0.9);
        px = c.x - fx * back + rx * side; py = c.y + 1.75 + 0.3 * es; pz = c.z - fz * back + rz * side;
        lx = c.x + fx * 4.6; ly = c.y + 0.95; lz = c.z + fz * 4.6;
        break;
      }
      case 'side': {
        const d = 7.6 - 0.9 * es;
        const along = 1.8 - 3.6 * es;
        px = c.x + rx * sh.side * d + fx * along; py = c.y + 1.3 + 0.12 * Math.sin(t * 0.8); pz = c.z + rz * sh.side * d + fz * along;
        lx = c.x + fx * 0.4; ly = c.y + 0.7; lz = c.z + fz * 0.4;
        break;
      }
      case 'front': {
        // On the road ahead of the car, looking back at it (kept on the road through bends)
        const q = this._roadPointAhead(p, 10.5 - 2.2 * es, sh.side * 1.9, 0.95 + 0.1 * Math.sin(t * 1.1));
        px = q.x; py = q.y; pz = q.z;
        lx = c.x; ly = c.y + 0.62; lz = c.z;
        break;
      }
      case 'drone': {
        const ang = sh.side * (2.35 - 1.2 * es);
        const rad = 11.5 - 2.4 * es;
        px = c.x + fx * Math.cos(ang) * rad + rx * Math.sin(ang) * rad;
        py = c.y + 6.2 - 2.6 * es;
        pz = c.z + fz * Math.cos(ang) * rad + rz * Math.sin(ang) * rad;
        lx = c.x; ly = c.y + 0.6; lz = c.z;
        break;
      }
      case 'heli': {
        const a = sh.side * (0.5 + 0.4 * es);
        const back = 11 + 3.5 * es;
        px = c.x - fx * Math.cos(a) * back + rx * Math.sin(a) * back;
        py = c.y + 14.5 - 2.5 * es;
        pz = c.z - fz * Math.cos(a) * back + rz * Math.sin(a) * back;
        lx = c.x + fx * 3.5; ly = c.y + 0.4; lz = c.z + fz * 3.5;
        break;
      }
      case 'wheel': {
        px = c.x + rx * sh.side * (2.75 + 0.2 * es) + fx * 0.5;
        py = c.y + 0.52;
        pz = c.z + rz * sh.side * (2.75 + 0.2 * es) + fz * 0.5;
        lx = c.x - fx * 0.7; ly = c.y + 0.5; lz = c.z - fz * 0.7;
        break;
      }
      case 'trackside':
      default: {
        // Static shoulder camera: the car (and the pack around it) sweeps past
        const passed = (c.x - sh.x) * sh.fx + (c.z - sh.z) * sh.fz;
        if (sh.t > 0.3 && passed > 6) sh.t = sh.dur; // shot ends → cut on the next frame
        px = sh.x; py = sh.y; pz = sh.z;
        sh.lx += (c.x - sh.lx) * Math.min(1, dt * 7);
        sh.ly += (c.y + 0.75 - sh.ly) * Math.min(1, dt * 7);
        sh.lz += (c.z - sh.lz) * Math.min(1, dt * 7);
        lx = sh.lx; ly = sh.ly; lz = sh.lz;
        break;
      }
    }
    this.camInit = true;
    this.cam.position.set(px, py, pz);
    this.look.set(lx, ly, lz);
    this.cam.lookAt(this.look);
    this.cam.updateMatrixWorld();
  }

  // ================================================================== frame capture
  _captureFrame() {
    const r = this.engine.renderer;
    const gl = r.getContext();
    const pr = r.getPixelRatio();
    r.getDrawingBufferSize(this._size);
    const bufW = this._size.x, bufH = this._size.y;
    const cw = bufW / pr, chh = bufH / pr;
    let vw = Math.min(FILM_W, cw);
    let vh = vw * (FILM_H / FILM_W);
    if (vh > chh) { vh = chh; vw = vh * (FILM_W / FILM_H); }
    const rw = Math.max(8, Math.min(bufW, Math.floor(vw * pr)));
    const rh = Math.max(8, Math.min(bufH, Math.floor(vh * pr)));
    const prevAuto = r.shadowMap.autoUpdate;
    const prevScissorTest = r.getScissorTest ? r.getScissorTest() : false;

    r.setRenderTarget(null);
    r.shadowMap.autoUpdate = false;
    r.setScissorTest(true);
    r.setViewport(0, 0, vw, vh);
    r.setScissor(0, 0, vw, vh);
    r.render(this.engine.scene, this.cam);
    gl.readPixels(0, 0, rw, rh, gl.RGBA, gl.UNSIGNED_BYTE, this._buf);

    // Restore the main pass state immediately (the composer renders the real view right after)
    r.shadowMap.autoUpdate = prevAuto;
    r.setScissorTest(prevScissorTest);
    r.setViewport(0, 0, cw, chh);
    r.setScissor(0, 0, cw, chh);

    // Flip vertically (GL origin is bottom-left) into the 640×360 capture canvas
    const dst = this._img.data;
    const src = this._buf;
    const row = FILM_W * 4;
    if (rw === FILM_W && rh === FILM_H) {
      for (let y = 0; y < FILM_H; y++) {
        const s0 = (FILM_H - 1 - y) * row;
        dst.set(src.subarray(s0, s0 + row), y * row);
      }
    } else {
      // Smaller window: nearest-neighbour scale the read-back region up to the film frame
      for (let y = 0; y < FILM_H; y++) {
        const sy = Math.min(rh - 1, Math.floor(((FILM_H - 1 - y) * rh) / FILM_H));
        const dRow = y * row;
        const sRow = sy * rw * 4;
        for (let x = 0; x < FILM_W; x++) {
          const sx = Math.min(rw - 1, Math.floor((x * rw) / FILM_W));
          const si = sRow + sx * 4, di = dRow + x * 4;
          dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2]; dst[di + 3] = 255;
        }
      }
    }
    const ctx = this.ctx;
    ctx.putImageData(this._img, 0, 0);
    this._drawBug(ctx);
  }

  /** Broadcast watermark + slow-motion replay badge. */
  _drawBug(ctx) {
    try {
      ctx.font = '700 13px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.textBaseline = 'middle';
      const rep = this.replay;
      const label = rep ? 'INSTANT REPLAY' : 'HORIZON TV';
      const extra = rep ? `  ·  SLOW MOTION ${Math.round(100 / rep.speed)}%` : '';
      const lw = ctx.measureText(label).width + 36;
      const ew = ctx.measureText(extra).width;
      ctx.fillStyle = 'rgba(6, 9, 16, 0.62)';
      const totalW = lw + ew + 8;
      if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(12, 12, totalW, 24, 6); ctx.fill(); } else ctx.fillRect(12, 12, totalW, 24);
      ctx.fillStyle = rep ? '#ffb020' : ((this.frame % 12) < 8 ? '#ff3b30' : '#7a1a14');
      ctx.beginPath(); ctx.arc(25, 24, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.fillText(label, 35, 25);
      if (extra) {
        ctx.fillStyle = rep && this.replay.kind === 'car' ? '#7fe3ff' : '#ffcf73';
        ctx.fillText(extra, 35 + ctx.measureText(label).width, 25);
      }
      if (rep) {
        // Letterbox bars for the replay look
        ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
        ctx.fillRect(0, 0, FILM_W, 9);
        ctx.fillRect(0, FILM_H - 9, FILM_W, 9);
      }
    } catch { /* watermark is cosmetic */ }
  }

  // ================================================================== per-frame driver
  /**
   * Call once per tick while the race runs (before the main render). Returns true while recording.
   */
  update(dt, engine) {
    if (!this.active || this.done) return false;
    const race = this.race;
    if (!race || !race.player || !race.player.car) return true;
    const eng = engine || this.engine;
    if (eng.paused) { this._wasPaused = true; return true; } // pause menu / results screen: hold everything
    if (this._wasPaused) {
      // Resumed from a pause: the history has a gap → start the replay buffer fresh
      this._wasPaused = false;
      this.hist.length = 0;
      this.shot = null;
    }

    this.t += dt;
    try { this._syncCars(); this._recordPose(); } catch (err) { if (this.errors < 3) console.warn('[film] pose record failed', err); }

    // ---- instant replay insert ----
    if (!this.replay && this.pendingReplay && this.t >= this.nextReplayAt && race.time > 2.5) {
      let ok = false;
      try { ok = this._startReplay(this.pendingReplay); } catch (err) { console.warn('[film] replay start failed', err); }
      if (ok) this.pendingReplay = null;
    }
    this.pendingReplay = null; // requests that could not start right now are dropped (cooldown / no history)

    if (this.replay) {
      const r = this.replay;
      r.rt += dt * r.speed;
      if (r.rt >= r.t1) { this.replay = null; this.shot = null; this.prevKind = 'chase'; }
    } else {
      // ---- live director: cut between angles ----
      if (!this.shot || this.shot.t >= this.shot.dur) {
        try { this._startShot(); } catch { /* keep the previous shot */ }
      }
      if (this.shot) {
        try { this._placeLiveCam(this.shot, dt); } catch (err) { if (this.errors < 2) console.warn('[film] camera failed', err); }
      }
    }

    this.acc += dt;
    // Keep the film from starving a struggling GPU: when the frame rate is low (or the tab is in the
    // background) capture at half rate — the clip stays continuous, just a little less smooth.
    const slow = (typeof document !== 'undefined' && document.hidden === true) || (eng.fps || 60) < 24;
    const step = slow ? 2 / FILM_FPS : 1 / FILM_FPS;
    if (this.acc >= step - 0.002) {
      this.acc = Math.min(this.acc - step, step * 2);
      if (this.acc < 0) this.acc = 0;
      try {
        if (this.replay) this._captureReplay(); else this._captureFrame();
        this.frame++;
        this.errors = 0;
      } catch (err) {
        this.errors++;
        if (this.errors <= 2) console.warn('[film] capture failed', err);
        if (this.errors >= 4) { this.abort(); return false; }
      }
    }
    if (this.t >= FILM_MAX_SECONDS) this.finish();
    return this.active;
  }

  /** Stop recording and finalise the clip (called at the finish line, quit or restart). */
  finish() {
    if (!this.active || this.done) return;
    if (!this.recorder || this.recorder.state === 'inactive') { this._finalize(false); return; }
    // Recorders occasionally never fire onstop (tab in the background) — finalise from the chunks we have
    if (!this._watchdog) this._watchdog = setTimeout(() => { if (!this.done) this._finalize(true); }, 3000);
    try { this.recorder.requestData && this.recorder.requestData(); } catch { /* ignore */ }
    try {
      this.recorder.stop(); // onstop -> _finalize(true)
    } catch {
      this._finalize(true);
    }
  }

  _finalize(ok) {
    if (this.done) return;
    this.done = true;
    this.active = false;
    if (this._watchdog) { clearTimeout(this._watchdog); this._watchdog = 0; }
    if (this.cancelled || !ok) { this._teardownRecorder(); return; }
    const mime = (this.recorder && this.recorder.mimeType) || this.mime || 'video/webm';
    const ext = /mp4/i.test(mime) ? 'mp4' : 'webm';
    const blob = new Blob(this.chunks, { type: mime.split(';')[0] || 'video/webm' });
    this._teardownRecorder();
    if (!blob.size) return;
    try { if (this.url) URL.revokeObjectURL(this.url); } catch { /* ignore */ }
    this.url = URL.createObjectURL(blob);
    const mapId = (this.map && this.map.id) || 'race';
    const info = {
      url: this.url, blob, mime, ext,
      filename: `horizon-race-film-${mapId}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${ext}`,
      seconds: Math.round(this.t * 10) / 10,
      sizeMB: Math.round((blob.size / 1048576) * 10) / 10,
      replays: this.replaysDone,
    };
    if (this.onDone) {
      try { this.onDone(info); } catch (err) { console.warn('[film] onDone failed', err); }
    }
  }

  _teardownRecorder() {
    try { if (this.stream) this.stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    try { if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop(); } catch { /* ignore */ }
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
  }

  /** Stop without producing a clip (restart / quit / teardown). */
  abort() {
    this.cancelled = true;
    this.active = false;
    this.done = true;
    if (this._watchdog) { clearTimeout(this._watchdog); this._watchdog = 0; }
    this._teardownRecorder();
  }

  /** Full teardown: abort the recording and release the object URL. */
  dispose() {
    this.abort();
    try { if (this.url) URL.revokeObjectURL(this.url); } catch { /* ignore */ }
    this.url = null;
    this.canvas = null;
    this.ctx = null;
    this._img = null;
    this._buf = null;
    this.hist = [];
    this.cars = [];
    this.replay = null;
    this.shot = null;
    this.race = null;
    this.map = null;
  }
}
