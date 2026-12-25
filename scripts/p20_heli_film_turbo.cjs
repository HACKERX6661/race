// p20: (1) heli is a pure companion that flies beside the car for the whole race — no camera
// takeovers (the countdown aerial that parked the chopper right in front of the lens is gone);
// (2) race film wired: one continuous heli-cam shot from grid to finish, clip handed to main.js;
// (3) realistic turbo: spool depends on exhaust flow (speed), torque tapers near the limiter,
// blow-off valve on lift, gauge pressure in bar; (4) race shader warm-up for the boot preload.
const fs = require('fs');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };
let s = fs.readFileSync('src/game/gameEngine.js', 'utf8');
function rep(a, b, label) {
  const n = s.split(a).length - 1;
  must(n === 1, label + ' found ' + n + 'x');
  s = s.replace(a, b);
}
function block(startMark, endMark, next, label) {
  const a = s.indexOf(startMark);
  must(a >= 0 && s.indexOf(startMark, a + 1) < 0, label + ' start');
  const b = s.indexOf(endMark, a + startMark.length);
  must(b > a, label + ' end');
  s = s.slice(0, a) + next + s.slice(b);
}

// 1) import
rep(`import { BroadcastHeli } from '../world/heli.js';`, `import { BroadcastHeli } from '../world/heli.js';\nimport { RaceFilm } from './raceFilm.js';`, 'heli import');

// 2) player turbo state
rep(`      spool: 0,          // turbo boost pressure 0..1 (spools while Shift is held, bleeds when released)`,
  `      spool: 0,          // turbo boost pressure 0..1 (spools with exhaust flow, blows off on lift)\n      boostBar: 0,       // turbo gauge pressure in bar (0 when off) — realistic spool readout`, 'player fields');

// 3) heli + film at race start
rep(`    this.race.heli = {
      chopper: this.heli, introT: 0, finalAt: -1, reelT: 0, reelDone: false, reelAngle: null,
      mode: '', camInit: false, look: new THREE.Vector3(),
    };`,
  `    // Broadcast chopper: a pure companion that flies beside the player's car for the whole race
    // (visual only — it never takes over the camera and never cuts away).
    this.race.heli = {
      chopper: this.heli, flyInit: false, flyPos: new THREE.Vector3(), flyFocus: new THREE.Vector3(),
    };
    // Race film: the chopper camera records the whole race (grid → finish line) in one shot and
    // hands a video clip to main.js at the end. Never fatal for the race: a failure just means no film.
    try {
      this.raceFilm = new RaceFilm(this, { onDone: (info) => { if (this.onEvent) this.onEvent({ type: 'film', ...info }); } });
      if (!this.raceFilm.begin(this.map, this.race)) { this.raceFilm.dispose(); this.raceFilm = null; }
    } catch (err) {
      console.warn('[film] unavailable', err);
      this.raceFilm = null;
    }`, 'heli init');

// 4) no final-lap camera cut any more
rep(`        race.eventsFired.half = true;
        if (race.heli) race.heli.finalAt = race.time;
        if (race.laps > 1 && this.onEvent) this.onEvent({ type: 'finalLap' });`,
  `        race.eventsFired.half = true;
        if (race.laps > 1 && this.onEvent) this.onEvent({ type: 'finalLap' });`, 'finalAt line');

// 5) finish line = end of the film
rep(`        online: this.onlineMode,
      });
    }
  }`,
  `        online: this.onlineMode,
      });
    }
    // End of the race = end of the film: stop recording now, the clip arrives via onEvent('film')
    if (this.raceFilm) {
      try { this.raceFilm.finish(); } catch (err) { console.warn('[film] finish failed', err); }
    }
  }`, 'finish player');

// 6) no heli camera takeover
rep(`    // Broadcast helicopter (intro aerial, final-lap cut, post-finish highlight reel) takes over first
    if (this._heliShot(dt)) return;
`, '', 'heliShot call');

// 7) realistic turbo
block(`    // ---------- Turbo / Nitro (Shift) ----------
`, `    // Brakes / reverse
`, `    // ---------- Turbo (Shift) ----------
    // Real turbo behaviour: exhaust gas drives the turbine, so boost pressure builds with exhaust
    // flow — slowly from low speed, quickly once the car is rolling — holds while Shift is down and
    // dumps through the blow-off valve the moment you lift. Boost is torque, not a magic top speed:
    // it pulls hardest out of corners and tapers off near the limiter, so flames, FOV kick and the
    // gauge pressure all follow the real spool.
    if (p.freeBoostT > 0) p.freeBoostT = Math.max(0, p.freeBoostT - dt);
    if (p.overchargeT > 0) p.overchargeT = Math.max(0, p.overchargeT - dt);
    if (p.backfireT > 0) p.backfireT = Math.max(0, p.backfireT - dt);
    const freeBoost = p.freeBoostT > 0;      // blue canister: burns without draining the tank
    const overcharged = p.overchargeT > 0;   // purple canister: harder pressure, free burn
    const boostHeld = !!(input.nitro && !p.finished && throttleIn > 0.1 && vF > 2);
    const canBoost = overcharged || freeBoost || p.nitro > 0.04;
    const spoolBefore = p.spool || 0;
    // Spool time 0→full pressure: ~1.05 s from a standstill, ~0.45 s at speed (more exhaust flow).
    // A stronger nitrous stat (bigger turbo) spools faster; overcharge spools fastest.
    const flow = clamp(speedRatio, 0, 1);
    const spoolTime = (overcharged ? 0.32 : freeBoost ? 0.55 : 1.05 - 0.6 * flow) * (1 - 0.0025 * p.nitroStat);
    const spoolRate = 1 / Math.max(0.2, spoolTime);
    // Blow-off: pressure dumps quickly at high boost, slower when only lightly spooled
    const bleedRate = spoolBefore > 0.45 ? 5.2 : 3.0;
    p.spool = clamp(spoolBefore + dt * (boostHeld && canBoost ? spoolRate : -bleedRate), 0, 1);
    const engaged = boostHeld && canBoost && p.spool > 0.05;
    if (engaged && !freeBoost && !overcharged) {
      // burns the tank faster the harder the turbo is working
      p.nitro = Math.max(0, p.nitro - dt * (0.15 + 0.2 * p.spool));
    } else {
      p.nitro = Math.min(1, p.nitro + dt * (0.055 + (p.drifting ? 0.1 : 0)));
    }
    p.boosting = engaged;
    // Gauge pressure in bar: creeps up with the turbine and peaks at the turbo/canister limit
    const maxBar = (overcharged ? 2.0 : freeBoost ? 1.6 : 1.3) * (0.8 + p.nitroStat / 300);
    const barTarget = engaged ? maxBar * (0.3 + 0.7 * p.spool) : 0;
    p.boostBar = damp(p.boostBar || 0, barTarget, engaged ? 7 : 9, dt);
    // Effective boost 0..~1.3 (0 when off): pressure × canister grade
    const spoolK = engaged ? (0.3 + 0.7 * p.spool) * (overcharged ? 1.3 : freeBoost ? 1.12 : 1) : 0;
    p.boostK = spoolK;
    // Events: boost ignition, blow-off hiss + backfire crack when lifting off at pressure
    if (engaged && !p.turboWasEngaged && this.onEvent) this.onEvent({ type: 'boost', over: overcharged, free: freeBoost });
    if (!engaged && p.turboWasEngaged && spoolBefore > 0.3 && this.onEvent) this.onEvent({ type: 'blowoff', pressure: spoolBefore });
    if (!engaged && p.turboWasEngaged && spoolBefore > 0.5) {
      p.backfireT = 0.3;
      if (this.onEvent) this.onEvent({ type: 'backfire' });
    }
    p.turboWasEngaged = engaged;

    const devMul = this.devSpeedMul > 0 ? this.devSpeedMul : 1;
    // Turbo adds torque, not top speed: just a small lift of the limiter, the real gain is acceleration
    const boostMul = 1.0 + 0.045 * (0.6 + p.nitroStat / 250) * spoolK;
    const topSpeed = p.maxSpeed * boostMul * devMul * (drunk ? 0.965 : 1.0);

    // Engine
    if (throttleIn > 0.01) {
      const accelCurve = Math.pow(clamp(1 - vF / topSpeed, 0, 1), 0.55);
      // Boost torque tapers with road speed: strongest on corner exit, mild near the limiter
      const torqueK = spoolK * (1 - 0.45 * clamp(vF / p.maxSpeed, 0, 1));
      const accel = p.accel * (1 + 1.25 * torqueK) * throttleIn * accelCurve;
      vF += accel * dt;
    }
`, 'turbo block');

// 8) HUD pressure
rep(`      hud.spool = p.spool || 0;`, `      hud.spool = p.spool || 0;\n      hud.boostBar = p.boostBar || 0;`, 'hud spool');

// 9) film capture right before the main render
rep(`    this._renderMain();
    this._emitFrame(dt);
  }

  _renderMain() {`,
  `    // Race film: record one more heli-cam frame before the main view is drawn (never breaks the race)
    if (this.raceFilm && this.mode === 'race') {
      try { this.raceFilm.update(dt, this); } catch (err) {
        console.warn('[film] stopped', err);
        try { this.raceFilm.dispose(); } catch { /* already gone */ }
        this.raceFilm = null;
      }
    }
    this._renderMain();
    this._emitFrame(dt);
  }

  _renderMain() {`, 'tick film');

// 10) dispose the film with the other race props
rep(`  _disposeRaceProps() {
    if (this.pickups) {`,
  `  _disposeRaceProps() {
    if (this.raceFilm) {
      try { this.raceFilm.dispose(); } catch { /* already gone */ }
      this.raceFilm = null;
    }
    if (this.pickups) {`, 'dispose film');

// 11) menu / garage are not filmed and show no race props
rep(`    // Race-only layers (weather particles, stunts) never leak into the menu
    this._disposeStunts();
    this._disposeWeather();`,
  `    // Race-only layers (weather particles, stunts, canisters, chopper, film) never leak into the menu
    this._disposeRaceProps();
    this._disposeStunts();
    this._disposeWeather();`, 'showMenu dispose');
rep(`  showGarage(carSpec, look) {
    this.mode = 'garage';
    this.paused = false;
    this.race = null;`,
  `  showGarage(carSpec, look) {
    this.mode = 'garage';
    this.paused = false;
    this.race = null;
    this._disposeRaceProps(); // the chopper and canisters belong to the race, not the garage`, 'showGarage dispose');

// 12) heli: simple companion flight, no shot director
block(`  /** Advance heli timers (intro clock, finish reel). Called every race tick before the camera update. */
`, `  /** Canister collected: apply the colour's effect, burst VFX and notify the HUD/audio layer. */
`, `  /**
   * Broadcast helicopter: it simply flies along with the player's car for the whole race, hanging
   * beside and above it (visual companion + the camera that records the race film). It never takes
   * over the player's camera and never cuts away — nothing else.
   */
  _tickHeli(dt) {
    const race = this.race;
    const h = race && race.heli;
    const chopper = this.heli;
    if (!h || !chopper || !race.player || !race.player.car) return;
    const p = race.player;
    const pos = p.car.group.position;
    const fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
    const rx = Math.cos(p.heading), rz = -Math.sin(p.heading);
    // Hangs ~8.4 m to the right, slightly ahead and ~8 m up — in view at the edge of the chase cam
    const sway = Math.sin(this.time * 0.35) * 0.7;
    _hPos.set(pos.x + fx * 3.5 + rx * (8.4 + sway), pos.y + 7.9 + Math.sin(this.time * 0.5) * 0.3, pos.z + fz * 3.5 + rz * (8.4 + sway));
    _hFocus.set(pos.x + fx * 1.5, pos.y + 0.9, pos.z + fz * 1.5);
    if (!h.flyInit) {
      h.flyInit = true;
      h.flyPos.copy(_hPos);
      h.flyFocus.copy(_hFocus);
    } else {
      h.flyPos.lerp(_hPos, 1 - Math.exp(-3 * dt));
      h.flyFocus.lerp(_hFocus, 1 - Math.exp(-4 * dt));
    }
    chopper.fly(dt, this.time, h.flyPos, h.flyFocus);
  }

`, 'heli methods');

// 13) race shader warm-up for the boot preload
rep(`  start() {
    if (this.rafId) return;`,
  `  /**
   * Boot preload: compile the race-only shaders once (rain particles, day/night overlay, gates and
   * canisters) on the current scene, then tear the props down again. Runs synchronously between
   * frames while the loading screen is up, so the first race does not hitch on shader compilation.
   * Never throws.
   */
  warmupRaceShaders() {
    const r = this.renderer;
    if (!r || !this.scene || !this.camera || !this.map) return 0;
    this._disposeRaceProps();
    this._disposeWeather();
    let compiled = 0;
    try {
      this.weatherFx = applyWeather(this.scene, this.map, 'rain');
      this.dayCycle = createDayCycle(this.scene, this.map, { weather: 'rain', startHour: 21.5 });
      this.pickups = new PickupField(this.scene, this.map);
      this.heli = new BroadcastHeli(this.scene);
      _hPos.set(this.camera.position.x + 9, this.camera.position.y + 8, this.camera.position.z - 9);
      _hFocus.set(this.camera.position.x, this.camera.position.y - 1, this.camera.position.z - 8);
      this.heli.fly(0, 0, _hPos, _hFocus);
      r.compile(this.scene, this.camera);
      compiled = 1;
    } catch (err) {
      console.warn('[warmup] race shaders skipped', err);
    } finally {
      this._disposeRaceProps();
      this._disposeWeather();
      try { r.getContext().finish(); } catch { /* not fatal */ }
    }
    return compiled;
  }

  start() {
    if (this.rafId) return;`, 'warmup race shaders');

fs.writeFileSync('src/game/gameEngine.js', s);
console.log('p20 patched gameEngine.js');
