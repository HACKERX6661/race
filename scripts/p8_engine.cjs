// Wire Turbo spooling, track canisters and the broadcast helicopter into the engine.
const fs = require('fs');
const p = 'src/game/gameEngine.js';
let s = fs.readFileSync(p, 'utf8');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };
const rep = (a, b, label) => { must(s.includes(a), label); s = s.replace(a, b); };

// 1) imports
rep(`import { createDayCycle } from '../world/dayCycle.js';`,
  `import { createDayCycle } from '../world/dayCycle.js';
import { PickupField, PICKUP_KINDS } from '../world/pickups.js';
import { BroadcastHeli } from '../world/heli.js';`, 'imports');

// module-level scratch vectors for the heli director
rep(`const _tmpV2 = new THREE.Vector3();`,
  `const _tmpV2 = new THREE.Vector3();
const _hPos = new THREE.Vector3();
const _hFocus = new THREE.Vector3();
const _hCam = new THREE.Vector3();`, 'heli scratch vectors');

// 2) dispose race props with the map
rep(`  _disposeMap() {
    this._disposeStunts();
    this._disposeWeather();`,
  `  /** Remove race-only props (canisters, chopper) — called whenever the map/race is torn down. */
  _disposeRaceProps() {
    if (this.pickups) {
      try { this.pickups.dispose(); } catch { /* already gone */ }
      this.pickups = null;
    }
    if (this.heli) {
      try { this.heli.dispose(); } catch { /* already gone */ }
      this.heli = null;
    }
  }

  _disposeMap() {
    this._disposeRaceProps();
    this._disposeStunts();
    this._disposeWeather();`, 'dispose');

// 3) startRace: create pickups + heli + director state
rep(`      shortcuts: this.stunts.shortcuts,
      ramps: (map.ramps || []).concat(this.stunts.ramps),
    };`,
  `      shortcuts: this.stunts.shortcuts,
      ramps: (map.ramps || []).concat(this.stunts.ramps),
    };

    // Track canisters along the route spline + the broadcast helicopter that films the race.
    this._disposeRaceProps();
    try { this.pickups = new PickupField(this.scene, map); } catch (err) { console.warn('[pickups] init failed', err); this.pickups = null; }
    try { this.heli = new BroadcastHeli(this.scene); } catch (err) { console.warn('[heli] init failed', err); this.heli = null; }
    this.race.pickups = this.pickups;
    this.race.heli = {
      chopper: this.heli, introT: 0, finalAt: -1, reelT: 0, reelDone: false, reelAngle: null,
      mode: '', camInit: false, look: new THREE.Vector3(),
    };`, 'startRace props');

// 4) player fields
rep(`      boosting: false,
      nitro: 0.65,
      speed: 0,`,
  `      boosting: false,
      nitro: 0.65,
      spool: 0,          // turbo boost pressure 0..1 (spools while Shift is held, bleeds when released)
      boostK: 0,         // effective boost strength this frame (0 when not boosting) — drives VFX/FOV
      freeBoostT: 0,     // blue canister: free turbo seconds
      overchargeT: 0,    // purple canister: overcharged turbo seconds
      backfireT: 0,      // exhaust backfire pop window after lifting off boost
      turboWasEngaged: false,
      speed: 0,`, 'player fields');

// 5) turbo physics
rep(`    // Nitro
    const wantBoost = input.nitro && !p.finished && p.nitro > 0.04 && throttleIn > 0.1 && vF > 2;
    if (wantBoost) {
      p.nitro = Math.max(0, p.nitro - dt * 0.27);
    } else {
      p.nitro = Math.min(1, p.nitro + dt * (0.055 + (p.drifting ? 0.1 : 0)));
    }
    p.boosting = wantBoost;

    const boostMul = wantBoost ? 1.0 + 0.16 * (0.6 + p.nitroStat / 250) : 1.0;
    const devMul = this.devSpeedMul > 0 ? this.devSpeedMul : 1;
    const topSpeed = p.maxSpeed * boostMul * devMul * (drunk ? 0.965 : 1.0);

    // Engine
    if (throttleIn > 0.01) {
      const accelCurve = Math.pow(clamp(1 - vF / topSpeed, 0, 1), 0.55);
      const accel = p.accel * (wantBoost ? 1.9 : 1.0) * throttleIn * accelCurve;
      vF += accel * dt;
    }`,
  `    // ---------- Turbo / Nitro (Shift) ----------
    // The turbo has to SPOOL: boost pressure builds while Shift is held (about half a second to full
    // pressure) and bleeds off when released. Thrust, top speed, flames and the FOV kick all follow
    // the spool, so the push ramps in and the backfire pops when you lift off at high pressure.
    if (p.freeBoostT > 0) p.freeBoostT = Math.max(0, p.freeBoostT - dt);
    if (p.overchargeT > 0) p.overchargeT = Math.max(0, p.overchargeT - dt);
    if (p.backfireT > 0) p.backfireT = Math.max(0, p.backfireT - dt);
    const freeBoost = p.freeBoostT > 0;      // blue canister: burns without draining the tank
    const overcharged = p.overchargeT > 0;   // purple canister: harder pressure, free burn
    const boostHeld = !!(input.nitro && !p.finished && throttleIn > 0.1 && vF > 2);
    const canBoost = overcharged || freeBoost || p.nitro > 0.04;
    const spoolBefore = p.spool || 0;
    const spoolRate = overcharged ? 3.2 : freeBoost ? 2.4 : 2.0;
    p.spool = clamp(spoolBefore + dt * (boostHeld && canBoost ? spoolRate : -2.6), 0, 1);
    const engaged = boostHeld && canBoost && p.spool > 0.06;
    if (engaged && !freeBoost && !overcharged) {
      p.nitro = Math.max(0, p.nitro - dt * (0.2 + 0.12 * p.spool));
    } else {
      p.nitro = Math.min(1, p.nitro + dt * (0.055 + (p.drifting ? 0.1 : 0)));
    }
    p.boosting = engaged;
    // Effective boost 0..~1.3 (0 when off): pressure × canister grade
    const spoolK = engaged ? (0.45 + 0.55 * p.spool) * (overcharged ? 1.3 : freeBoost ? 1.12 : 1) : 0;
    p.boostK = spoolK;
    // Events: boost ignition, and the backfire crack when lifting off at high pressure
    if (engaged && !p.turboWasEngaged && this.onEvent) this.onEvent({ type: 'boost', over: overcharged, free: freeBoost });
    if (!engaged && p.turboWasEngaged && spoolBefore > 0.5) {
      p.backfireT = 0.3;
      if (this.onEvent) this.onEvent({ type: 'backfire' });
    }
    p.turboWasEngaged = engaged;

    const boostMul = 1.0 + 0.16 * (0.6 + p.nitroStat / 250) * spoolK;
    const devMul = this.devSpeedMul > 0 ? this.devSpeedMul : 1;
    const topSpeed = p.maxSpeed * boostMul * devMul * (drunk ? 0.965 : 1.0);

    // Engine
    if (throttleIn > 0.01) {
      const accelCurve = Math.pow(clamp(1 - vF / topSpeed, 0, 1), 0.55);
      const accel = p.accel * (1 + 0.95 * spoolK) * throttleIn * accelCurve;
      vF += accel * dt;
    }`, 'turbo physics');

// 6) car.update gets the numeric boost level
rep(`      boosting: wantBoost,
      roll,
      pitch,
    });`,
  `      boosting: wantBoost,
      boost: clamp(spoolK, 0, 1.4),
      roll,
      pitch,
    });`, 'car update boost');

// 7) FOV kick follows the spool (stronger while boosting, with overcharge pushing further)
rep(`    let fovTarget = 60 + 10.5 * Math.pow(sr, 0.85) + (p.boosting ? 2.5 : 0);
    let ahead = 7;`,
  `    const boostFov = p.boosting ? 1.8 + 4.2 * clamp(p.boostK || 0, 0, 1.3) : 0;
    let fovTarget = 60 + 10.5 * Math.pow(sr, 0.85) + boostFov;
    let ahead = 7;`, 'chase fov');
rep(`      fovTarget = 68 + 8 * sr + (p.boosting ? 3 : 0);`, `      fovTarget = 68 + 8 * sr + boostFov * 1.1;`, 'hood fov');
rep(`      fovTarget = 54 + 7 * sr + (p.boosting ? 1.5 : 0);`, `      fovTarget = 54 + 7 * sr + boostFov * 0.6;`, 'far fov');

// 8) rival shockwave slow
rep(`      if (r.finished) target *= 0.55;`,
  `      if (r.finished) target *= 0.55;
      // Purple canister shockwave: rivals caught in the blast are slowed for a couple of seconds
      if (r.slowT > 0) { r.slowT = Math.max(0, r.slowT - dt); target *= 0.6; }`, 'rival slow');

// 9) backfire pop puffs right after the standard exhaust wisp
rep(`          drag: 2.4,
          wind: 0.8,
          swirl: 0.35,
          fadePow: 2.0,
        });
      }
    } catch { /* dust is cosmetic only — never break physics for it */ }`,
  `          drag: 2.4,
          wind: 0.8,
          swirl: 0.35,
          fadePow: 2.0,
        });
        // Turbo backfire: fat coloured pops from the tailpipes while boosting hard, and a
        // crackling afterburn burst when Shift is released at high boost pressure.
        if (p.backfireT > 0 || (p.boosting && (p.spool || 0) > 0.55)) {
          const pops = p.backfireT > 0 ? 2 : 1;
          for (let k = 0; k < pops; k++) {
            const sideK = k === 0 ? -1 : 1;
            _tmpV1.set(bx + right2.x * sideK * 0.34, by + 0.02, bz + right2.z * sideK * 0.34);
            _tmpV2.set(-p.vx * 0.05 + right2.x * sideK * 0.5, 0.5 + Math.random() * 0.5, -p.vz * 0.05 + right2.z * sideK * 0.5);
            this._spawnSmoke(_tmpV1, _tmpV2, {
              color: p.overchargeT > 0 ? 0xc07bff : (p.freeBoostT > 0 ? 0x5cc8ff : 0xff9a3c),
              size: 0.24 + Math.random() * 0.12,
              grow: 2.0,
              life: 0.2 + Math.random() * 0.1,
              opacity: 0.78,
              gravity: -0.15,
              drag: 1.0,
              wind: 0.3,
              swirl: 0.6,
              fadePow: 1.2,
            });
          }
        }
      }
    } catch { /* dust is cosmetic only — never break physics for it */ }`, 'backfire puffs');

// 10) final lap cut trigger
rep(`        race.eventsFired.half = true;
        if (race.laps > 1 && this.onEvent) this.onEvent({ type: 'finalLap' });`,
  `        race.eventsFired.half = true;
        if (race.heli) race.heli.finalAt = race.time;
        if (race.laps > 1 && this.onEvent) this.onEvent({ type: 'finalLap' });`, 'final lap heli cut');

// 11) heli director hook at the top of the race camera
rep(`    const mode = race.camMode;
    // Countdown showcase orbit + wreck orbit take over the camera completely
    if (race.counting || p.wrecked) {`,
  `    const mode = race.camMode;
    // Broadcast helicopter (intro aerial, final-lap cut, post-finish highlight reel) takes over first
    if (this._heliShot(dt)) return;
    // Countdown showcase orbit + wreck orbit take over the camera completely
    if (race.counting || p.wrecked) {`, 'heli hook');

// 12) heli director methods, inserted before the race camera section
rep(`  _updateRaceCamera(dt) {`,
  `  // ---------- broadcast helicopter director ----------

  /** Advance heli timers (intro clock, finish reel). Called every race tick before the camera update. */
  _tickHeli(dt) {
    const race = this.race;
    const h = race && race.heli;
    if (!h) return;
    if (race.counting) h.introT = Math.max(0, COUNTDOWN_SECONDS - Math.max(0, race.countdownT));
    const p = race.player;
    if (p.finished && !h.reelDone) {
      h.reelT += dt;
      if (h.reelT > 8.5) h.reelDone = true;
    }
  }

  /**
   * Fly the chopper and let it shoot the race. Returns true when the helicopter camera owns the
   * view this frame: the opening aerial of the countdown, a 2.2 s aerial cut when the final lap
   * starts, and an 8.5 s highlight orbit after the player crosses the finish line.
   */
  _heliShot(dt) {
    const race = this.race;
    const h = race && race.heli;
    const chopper = this.heli;
    if (!h || !chopper) return false;
    const p = race.player;
    const car = p.car.group.position;
    const cam = this.camera;
    let a = 0, R = 11, H = 6, back = 6.8, drop = 2.4, fovT = 58, lookY = 0.9;
    let mode = '';
    if (race.counting && h.introT < 1.45) {
      // Opening aerial: the chopper sweeps in over the grid while the countdown ticks down
      mode = 'intro';
      a = 0.5 + h.introT * 0.85;
      R = 10.5; H = 6.4; back = 6.6; drop = 2.6; fovT = 58;
    } else if (h.finalAt >= 0) {
      const ft = race.time - h.finalAt;
      if (ft < 2.2) {
        mode = 'final';
        a = p.heading + 0.9 + ft * 0.5;
        R = 13; H = 7.6; back = 6.2; drop = 2.0; fovT = 60;
      } else {
        h.finalAt = -1;
      }
    } else if (p.finished && !h.reelDone) {
      // Highlight reel: slow descending orbit that closes in on the car
      mode = 'reel';
      const k = clamp(h.reelT / 8.5, 0, 1);
      if (h.reelAngle === null) h.reelAngle = p.heading + 0.6;
      h.reelAngle += dt * (0.62 - k * 0.22);
      a = h.reelAngle;
      R = 12.5 - k * 4.5; H = 6.6 - k * 3.4; back = 6.2 - k * 2.0; drop = 2.0; fovT = 56 - k * 6;
    }
    if (!mode) {
      if (h.mode) { chopper.hide(); h.mode = ''; h.camInit = false; }
      return false;
    }
    const sa = Math.sin(a), ca = Math.cos(a);
    _hFocus.set(car.x, car.y + lookY, car.z);
    _hPos.set(car.x + sa * R, car.y + H, car.z + ca * R);
    chopper.fly(dt, this.time, _hPos, _hFocus);
    _hCam.set(car.x + sa * (R + back), car.y + Math.max(1.7, H - drop), car.z + ca * (R + back));
    if (h.mode !== mode || !h.camInit) {
      h.camInit = true;
      cam.position.copy(_hCam);
      h.look.copy(_hFocus);
    } else {
      cam.position.lerp(_hCam, 1 - Math.exp(-dt * 4.5));
      h.look.lerp(_hFocus, 1 - Math.exp(-dt * 8));
    }
    h.mode = mode;
    cam.lookAt(h.look);
    cam.fov = damp(cam.fov, fovT, 4, dt);
    cam.updateProjectionMatrix();
    return true;
  }

  /** Canister collected: apply the colour's effect, burst VFX and notify the HUD/audio layer. */
  _collectPickup(ev) {
    const race = this.race;
    if (!race) return;
    const p = race.player;
    const K = PICKUP_KINDS[ev.kind] || PICKUP_KINDS.yellow;
    let rivalsHit = 0;
    if (ev.kind === 'yellow') {
      p.nitro = Math.min(1, p.nitro + 0.35);
    } else if (ev.kind === 'blue') {
      p.freeBoostT = Math.max(p.freeBoostT || 0, 6);
      p.nitro = Math.min(1, p.nitro + 0.08);
    } else if (ev.kind === 'purple') {
      p.overchargeT = Math.max(p.overchargeT || 0, 8);
      p.nitro = Math.min(1, p.nitro + 0.12);
      // Shockwave: rivals within 80 m are slowed for a couple of seconds
      for (const r of race.rivals) {
        const dx = r.x - ev.x, dz = r.z - ev.z;
        if (dx * dx + dz * dz < 80 * 80) { r.slowT = Math.max(r.slowT || 0, 2.6); rivalsHit++; }
      }
    }
    // Coloured pickup burst around the canister
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2;
      _tmpV1.set(ev.x + Math.cos(ang) * 0.3, ev.y - 0.3 + Math.random() * 0.6, ev.z + Math.sin(ang) * 0.3);
      _tmpV2.set(Math.cos(ang) * 3.2, 1.2 + Math.random() * 1.8, Math.sin(ang) * 3.2);
      this._spawnSmoke(_tmpV1, _tmpV2, {
        color: K.color, size: 0.3 + Math.random() * 0.15, grow: 2.2, life: 0.45 + Math.random() * 0.2,
        opacity: 0.85, gravity: -0.3, drag: 1.6, wind: 0.2, swirl: 1.2, fadePow: 1.4,
      });
    }
    if (this.onEvent) this.onEvent({ type: 'pickup', kind: ev.kind, label: K.label, effect: K.effect, rivals: rivalsHit });
  }

  _updateRaceCamera(dt) {`, 'heli methods');

// 13) race tick: tick heli + update pickups
rep(`          if (!p.wrecked) this._checkBreakables(p, race, dt);
          this._updateRivals(dt);
        }
        this._updateRaceCamera(dt);`,
  `          if (!p.wrecked) this._checkBreakables(p, race, dt);
          this._updateRivals(dt);
          // Track canisters: proximity pickup, burst VFX + event (yellow / blue / purple effects)
          if (this.pickups) this.pickups.update(dt, p.finished ? null : p.car.group.position, this.time, (ev) => this._collectPickup(ev));
        }
        this._tickHeli(dt);
        this._updateRaceCamera(dt);`, 'tick hook');

// 14) HUD fields
rep(`      hud.nitro = p.nitro;
      hud.boosting = p.boosting;`,
  `      hud.nitro = p.nitro;
      hud.boosting = p.boosting;
      hud.spool = p.spool || 0;
      hud.boostK = p.boostK || 0;
      hud.freeBoost = p.freeBoostT || 0;
      hud.overcharge = p.overchargeT || 0;`, 'hud fields');

fs.writeFileSync(p, s);
console.log('gameEngine.js patched');
