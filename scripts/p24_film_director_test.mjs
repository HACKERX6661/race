// Pass 24 verification: race film director (headless).
//  - replayWorthy(): which crash events deserve a slow-motion instant replay
//  - replayShotAt(): the three replay shots around the impact
//  - pose ring buffer: record → interpolate (incl. yaw wrap-around)
//  - car pose read/write round-trip (replay posing restores live state exactly)
//  - _startReplay(): window, crash partner, travel direction, trackside camera
//  - _placeLiveCam() / _placeReplayCam(): finite camera positions for every shot
// Run: node scripts/p24_film_director_test.mjs   (needs `three` installed)
import * as THREE from 'three';
import {
  RaceFilm, replayWorthy, replayShotAt, REPLAY_PRE, REPLAY_POST, REPLAY_SPEED,
  FILM_MAX_SECONDS, FILM_W, FILM_H, FILM_FPS,
} from '../src/game/raceFilm.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok  ', name); } else { fail++; console.log('  FAIL', name, extra); } };
const fin = (...v) => v.every(Number.isFinite);

// ---------- 1. pure helpers ----------
console.log('— replayWorthy —');
ok('car-to-car contact → replay', replayWorthy({ type: 'crash', cause: 'car', intensity: 0.3, other: 'Rival' })?.kind === 'car');
ok('online player contact → replay', replayWorthy({ type: 'crash', cause: 'player', intensity: 0.2 })?.kind === 'car');
ok('light wall scrape ignored', replayWorthy({ type: 'crash', cause: 'wall', intensity: 0.12 }) === null);
ok('hard wall hit → replay', replayWorthy({ type: 'crash', cause: 'wall', intensity: 0.5 })?.kind === 'wall');
ok('guardrail smash → replay', replayWorthy({ type: 'barrier', speed: 14 })?.kind === 'barrier');
ok('gentle obstacle bump ignored', replayWorthy({ type: 'obstacleHit', speed: 3 }) === null);
ok('hard obstacle hit → replay', replayWorthy({ type: 'obstacleHit', speed: 9 })?.kind === 'obstacle');
ok('unrelated events ignored', replayWorthy({ type: 'boost' }) === null && replayWorthy(null) === null);
ok('impact strength clamped to 0..1', (() => { const w = replayWorthy({ type: 'barrier', speed: 200 }); return w.impact <= 1 && w.impact >= 0; })());

console.log('— replayShotAt —');
{
  const T = 10, t1 = T + REPLAY_POST;
  ok('before impact → trackside (0)', replayShotAt(T - 1.5, T, t1) === 0 && replayShotAt(T - 0.05, T, t1) === 0);
  ok('impact → orbit (1)', replayShotAt(T, T, t1) === 1 && replayShotAt(T + 0.3, T, t1) === 1);
  ok('aftermath → low front (2)', replayShotAt(T + 0.5, T, t1) === 2 && replayShotAt(t1, T, t1) === 2);
  ok('slow-motion factor is real slow motion', REPLAY_SPEED > 0.2 && REPLAY_SPEED < 0.6);
  ok('replay window sane', REPLAY_PRE > 1 && REPLAY_POST > 0.4 && REPLAY_PRE < 3);
}

// ---------- fake objects ----------
function makeCar(x, y, z, yaw = 0) {
  const g = {
    position: { x, y, z, set(nx, ny, nz) { this.x = nx; this.y = ny; this.z = nz; } },
    rotation: { x: 0, y: yaw, z: 0, set(rx, ry, rz) { this.x = rx; this.y = ry; this.z = rz; } },
  };
  return {
    group: g, spinAngle: 0, steerAngle: 0, brakeLevel: 0, boostLevel: 0,
    shell: { rotation: { x: 0, z: 0 } },
    flames: [{ visible: false, scale: { x: 0, y: 0, z: 0, set(a, b, c) { this.x = a; this.y = b; this.z = c; } } }],
    boostLight: { intensity: 0 },
    lastDyn: null,
    setSteer(a) { this.steerAngle = a; },
    update(dt, dyn) { this.lastDyn = dyn; },
  };
}

// straight road along +x (samples every 10 m), 40 samples ↔ 400 m loop
const NS = 40, SPACING = 10;
const samples = [];
for (let i = 0; i < NS; i++) {
  samples.push({
    pos: { x: i * SPACING, y: 0, z: 0 }, right: { x: 0, y: 0, z: 1 }, tangent: { x: 1, y: 0, z: 0 }, dist: i * SPACING,
  });
}
const map = { id: 'test-loop', samples, length: NS * SPACING, halfWidth: 8 };
const c0 = makeCar(120, 0.4, 0, Math.PI / 2), c1 = makeCar(123, 0.4, 0.6, Math.PI / 2), c2 = makeCar(60, 0.4, -2, Math.PI / 2);
const player = { car: c0, sample: samples[12], sampleIdx: 12, heading: -Math.PI / 2, speed: 32 };
const race = { player, rivals: [{ car: c1 }, { car: c2 }], time: 30 };
const engine = { onlineMode: false, paused: false, fps: 60, renderer: null, scene: new THREE.Scene() };
const film = new RaceFilm(engine);
film.map = map;
film.race = race;
film.cars = [c0, c1, c2];
film.active = true;

// ---------- 2. pose ring buffer ----------
console.log('— pose ring buffer —');
{
  // hero drives +x at 20 m/s, rival 1 alongside 2.5 m behind (first half), rival 2 far away
  for (let i = 0; i <= 50; i++) {
    const t = i * 0.05; // 50 Hz for 2.5 s
    film.t = t;
    const hx = 100 + 20 * t;
    c0.group.position.set(hx, 0.4, 0);
    c0.group.rotation.set(0, i < 30 ? Math.PI * 0.9 : -Math.PI * 0.9 + 0.1, 0); // yaw wraps across ±π
    c0.spinAngle = -hx; c0.brakeLevel = i > 35 ? 1 : 0; c0.boostLevel = i < 10 ? 1 : 0;
    c1.group.position.set(hx - 2.5, 0.4, 0.7);
    c1.group.rotation.set(0, i < 30 ? Math.PI * 0.9 : -Math.PI * 0.9 + 0.1, 0);
    c2.group.position.set(hx + 40, 0.4, -3);
    film._recordPose();
  }
  ok('ring buffer bounded to the replay window', film.hist.length > 20 && film.hist.length <= Math.ceil((REPLAY_PRE + 1.0) / 0.05) + 1, `n=${film.hist.length}`);
  ok('old poses dropped', film.hist[0].t >= film.t - (REPLAY_PRE + 1.0) - 0.051);
  const out = new Float32Array(3 * 12);
  film._samplePose(1.525, out);
  ok('interpolates hero position', Math.abs(out[0] - (100 + 20 * 1.525)) < 0.12, `x=${out[0]}`);
  ok('interpolates rival position', Math.abs(out[12] - (100 + 20 * 1.525 - 2.5)) < 0.12);
  // yaw at t=1.525: index 30 is t=1.5 (yaw just switched to -0.9π+0.1), index 31 also — continuous value
  ok('yaw interpolation stays continuous across the ±π seam', Math.abs(Math.abs(out[3]) - Math.PI) < 0.5 && fin(out[3]), `yaw=${out[3]}`);
  // sample between two entries across the seam: craft two entries manually
  const a = film.hist[0].k.slice(), b = film.hist[1].k.slice();
  a[3] = Math.PI - 0.1; b[3] = -Math.PI + 0.1; // +0.2 rad of rotation across the seam
  film.hist[0].k = a; film.hist[1].k = b;
  film._samplePose((film.hist[0].t + film.hist[1].t) / 2, out);
  ok('shortest-path yaw lerp across ±π', Math.abs(Math.abs(out[3]) - Math.PI) < 0.02, `yaw=${out[3]}`);
  ok('sample before history clamps to first entry', film._samplePose(-5, out) === true && fin(out[0], out[12], out[24]));
  ok('sample after history clamps to last entry', film._samplePose(999, out) === true && fin(out[0]));
}

// ---------- 3. car pose round trip ----------
console.log('— pose read/write round trip —');
{
  const v = makeCar(5, 1, -3, 0.7);
  v.group.rotation.set(0.1, 0.7, -0.05);
  v.spinAngle = -12.5; v.steerAngle = 0.31; v.brakeLevel = 0.8; v.boostLevel = 1.2;
  v.shell.rotation.x = 0.04; v.shell.rotation.z = -0.06;
  const buf = new Float32Array(12);
  film._readCar(v, buf, 0);
  const live = buf.slice();
  // pose it to something else (replay), then restore and compare
  const other = [99, 9, -9, 1.2, 0, 0, -40, -0.2, 0.1, 0.5, 0, 0];
  film._writeCar(v, other, 0);
  ok('replay pose applied to the car', v.group.position.x === 99 && v.group.rotation.y === 1.2 && v.spinAngle === -40 && v.steerAngle === -0.2 && v.brakeLevel === 0.1 && v.boostLevel === 0.5);
  ok('flames + light follow the replay boost level', v.flames[0].visible === true && v.boostLight.intensity === 15);
  film._writeCar(v, live, 0);
  const back = new Float32Array(12);
  film._readCar(v, back, 0);
  ok('live state restored bit-exact', back.every((n, i) => n === live[i]), `${Array.from(back)} vs ${Array.from(live)}`);
  ok('hooks (pos/rot set, setSteer, update(0)) called', v.group.position.x === 5 && Math.abs(v.group.rotation.x - 0.1) < 1e-6 && Math.abs(v.steerAngle - 0.31) < 1e-6 && v.lastDyn && v.lastDyn.speed === 0,
    JSON.stringify({ x: v.group.position.x, rx: v.group.rotation.x, ry: v.group.rotation.y, steer: v.steerAngle, dyn: v.lastDyn }));
  ok('brake light threshold passed to update(0)', v.lastDyn.braking === true);
}

// ---------- 4. instant replay start ----------
console.log('— instant replay start —');
{
  // rebuild a clean history: hero + rival 1 collide at t = 2.0, hero was moving +x at 20 m/s
  film.hist = [];
  film.rng = () => 0.25; // deterministic side pick
  for (let i = 0; i <= 50; i++) {
    const t = i * 0.05;
    film.t = t;
    const hx = 100 + 20 * t;
    const k = new Float32Array(3 * 12);
    k[0] = hx; k[1] = 0.4; k[2] = 0.2; k[3] = Math.PI / 2;
    // rival 1 approaches from the left and touches at t = 2.0, then drifts apart
    const gap = t < 2.0 ? 3.2 - 3.2 * (t / 2.0) : 1.2 * (t - 2.0);
    k[12] = hx - gap; k[13] = 0.4; k[14] = -0.4 + 0.6 * Math.min(1, Math.max(0, (t - 2.0) * 2)); k[15] = Math.PI / 2;
    k[24] = hx + 60; k[25] = 0.4; k[26] = 3; k[27] = Math.PI / 2;
    film.hist.push({ t, k });
  }
  film.t = 2.05;
  film.pendingReplay = { kind: 'car', impact: 0.8, at: 2.05, x: 140, z: 0.2 };
  film.nextReplayAt = 0;
  const started = film._startReplay(film.pendingReplay);
  const r = film.replay;
  ok('replay starts', started === true && !!r);
  ok('window = REPLAY_PRE before / REPLAY_POST after the impact', Math.abs(r.T - 2.05) < 1e-6 && Math.abs(r.t0 - (2.05 - REPLAY_PRE)) < 0.08 && Math.abs(r.t1 - (2.05 + REPLAY_POST)) < 1e-6, JSON.stringify({ t0: r.t0, T: r.T, t1: r.t1 }));
  ok('crash partner = nearest car (rival 1)', r.other === 1);
  ok('travel direction follows the hero motion (+x)', Math.abs(r.dx - 1) < 0.05 && Math.abs(r.dz) < 0.05, `${r.dx},${r.dz}`);
  ok('crash point near the event position', Math.abs(r.cx - 140) < 2 && Math.abs(r.cz) < 2, `${r.cx},${r.cz}`);
  ok('trackside camera sits ahead of the crash, to the side, above it', r.cam0.x > r.cx + 8 && Math.abs(r.cam0.z - r.cz) > 5 && r.cam0.y > r.cy + 1.2 && fin(r.cam0.x, r.cam0.y, r.cam0.z));
  ok('cooldown set from the insert length', film.nextReplayAt > film.t + (r.t1 - r.t0) / REPLAY_SPEED + 2.9);
  ok('replay counted', film.replaysDone === 1);
  // camera director through all three shots
  const cams = [];
  for (const rt of [r.t0, (r.t0 + r.T) / 2, r.T - 0.1, r.T, r.T + 0.2, r.T + 0.6, r.t1 - 0.01]) {
    film._samplePose(rt, film._pose);
    film._placeReplayCam(r, rt);
    cams.push(film.cam.position.clone());
  }
  ok('replay cameras finite for every shot', cams.every((p) => fin(p.x, p.y, p.z)));
  ok('trackside push-in drifts slightly', Math.hypot(cams[1].x - cams[0].x, cams[1].z - cams[0].z) > 0.05);
  ok('orbit shot moves around the crash point', Math.hypot(cams[4].x - cams[3].x, cams[4].z - cams[3].z) > 0.3);
  ok('camera never sits inside the crash point', cams.every((p) => Math.hypot(p.x - r.cx, p.z - r.cz) > 2.5));
  ok('shot index tracked', r.shot === 2);
  // too little history → no replay
  film.hist = film.hist.slice(0, 2); film.replay = null;
  ok('no replay with (almost) empty history', film._startReplay({ kind: 'car', impact: 0.5, at: 2.05, x: null, z: null }) === false);
}

// ---------- 5. live director: every shot kind places a sane camera ----------
console.log('— live director —');
{
  engine.paused = false;
  film.shot = null; film.prevKind = '';
  film.rng = (() => { let i = 0; const seq = [0.02, 0.3, 0.42, 0.56, 0.64, 0.86, 0.2, 0.5, 0.7, 0.95]; return () => seq[i++ % seq.length]; })();
  const kinds = new Set();
  let bad = 0;
  for (let i = 0; i < 22; i++) {
    film.t = 10 + i * 4;
    c0.group.position.set(120 + (i % 5) * 9, 0.4, 0.3);
    player.sampleIdx = 12 + (i % 5);
    player.sample = samples[player.sampleIdx];
    player.speed = 25 + i;
    film.shot = { ...(film.shot || {}), t: 99, dur: 3 }; // force a cut
    film._startShot();
    const sh = film.shot;
    kinds.add(sh.kind);
    for (let f = 0; f < 4; f++) {
      film._placeLiveCam(sh, 0.05);
      const p = film.cam.position;
      if (!fin(p.x, p.y, p.z, film.cam.fov)) bad++;
    }
  }
  ok('director uses at least 6 different angles', kinds.size >= 6, [...kinds].join(','));
  ok('every live camera position finite (22 shots × 4 frames)', bad === 0, `bad=${bad}`);
  // consecutive shots never repeat the same angle (constant RNG picks the same bag slot every time)
  {
    film.rng = () => 0.5; film.prevKind = ''; film.shot = null; film.t = 12;
    let repeats = 0, prev = '';
    for (let i = 0; i < 12; i++) {
      film._startShot();
      if (film.shot.kind === prev) repeats++;
      prev = film.shot.kind;
    }
    ok('no shot kind twice in a row (12 cuts, fixed RNG)', repeats === 0, `repeats=${repeats}`);
  }
  // step the RNG until the director picks a trackside camera, then check its placement
  {
    let k = 0, sh = null;
    film.prevKind = ''; film.t = 20;
    for (let i = 0; i < 60 && !sh; i++) {
      const val = (k++ % 50) / 50 + 0.005;
      film.rng = () => val;
      film._startShot();
      if (film.shot.kind === 'trackside') sh = film.shot;
    }
    const c = c0.group.position;
    ok('director eventually picks a trackside camera', !!sh);
    ok('trackside camera sits on the road ahead of the car, looking back at it', !!sh && sh.x > c.x + 15 && Math.abs(sh.z) <= 8 && sh.y > 1 && fin(sh.lx, sh.ly, sh.lz), sh ? JSON.stringify({ x: sh.x, z: sh.z, y: sh.y }) : '');
    if (sh) {
      film._placeLiveCam(sh, 0.1);
      ok('trackside camera stays static while tracking the car', film.cam.position.x === sh.x && film.cam.position.z === sh.z);
      // once the car has passed the camera (+6 m) the shot ends and the next cut starts next frame
      c0.group.position.set(sh.x + 7, 0.4, 0);
      film._placeLiveCam(sh, 0.5);
      ok('trackside shot ends after the car swept past', film.shot.t >= film.shot.dur);
    }
  }
  ok('film module constants', FILM_W === 640 && FILM_H === 360 && FILM_FPS === 12 && FILM_MAX_SECONDS === 240);
}

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
