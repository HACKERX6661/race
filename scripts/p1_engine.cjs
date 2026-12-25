// Pass 1a — storage: Random/manual route mode; engine: launch grid, ghost, AI ramp, free-look.
const fs = require('fs');
const MISS = [];
function edit(file, fn) {
  let s = fs.readFileSync(file, 'utf8');
  const rep = (a, b, opt = {}) => {
    if (!s.includes(a)) { MISS.push(file + ' :: ' + JSON.stringify(a.slice(0, 90))); return; }
    s = opt.all ? s.split(a).join(b) : s.replace(a, () => b);
  };
  fn(rep);
  fs.writeFileSync(file, s);
}

edit('src/core/storage.js', (rep) => {
  rep("    map: 'savanna',\n", "    map: 'savanna', // last played map (used for menu preview + stats)\n    mapMode: 'random', // 'random' | map id — an explicit manual pick; Random is the default\n");
  rep("      if (!MAP_IDS.includes(merged.map)) merged.map = 'savanna';",
      "      if (!MAP_IDS.includes(merged.map)) merged.map = 'savanna';\n      // Manual route only applies when the player explicitly chose a map; otherwise Random stays in charge\n      merged.mapMode = merged.mapMode === 'random' || MAP_IDS.includes(merged.mapMode) ? merged.mapMode : 'random';");
  rep(`  setMap(mapId) {
    this.state.map = MAP_IDS.includes(mapId) ? mapId : 'savanna';
    this.save();
  }`,
`  setMap(mapId) {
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
  }`);
});

edit('src/game/gameEngine.js', (rep) => {
  rep("const OFF_TRACK_LIMIT = 3.0;       // barrier-breach grace: seconds off-road before the car is put back on the road",
`const OFF_TRACK_LIMIT = 3.0;       // barrier-breach grace: seconds off-road before the car is put back on the road
// ---- Start grid / launch anti-pileup ----
const LAUNCH_GHOST = 1.6;          // seconds after GO where car-to-car contact is disabled
const AI_LAUNCH_RAMP = 2.2;        // seconds for a bot to ramp from 0 to race pace after its launch delay
const GRID_GAP_M = 7.5;            // metres between the two grid rows
const GRID_LANE = 1.6;             // metres either side of the centreline for grid slots
// ---- Free-look camera (right mouse button) ----
const FREELOOK_YAW_LIMIT = Math.PI * 0.98;
const FREELOOK_PITCH_MIN = -0.22;
const FREELOOK_PITCH_MAX = 0.95;`);

  rep("    this.dayCycle = null; // sun/moon orbit + sky wash layered on top of the weather",
      "    this.dayCycle = null; // sun/moon orbit + sky wash layered on top of the weather\n    this.freeLook = { active: false, yaw: 0, pitch: 0.14 }; // right-mouse orbit camera in a race");

  rep("    car.group.position.set(startPos.x, startPos.y + 0.03, startPos.z);\n    car.group.rotation.y = yaw0;\n    player.lastRoad = { x: startPos.x, z: startPos.z, heading: yaw0, idx: player.sampleIdx };",
`    // Start grid: two columns × two rows. The player lines up rear-left; the bots fill the other slots
    // so nobody overlaps at lights-out (see the rival grid slots below).
    const gridRightX = startTan.z;
    const gridRightZ = -startTan.x;
    const pStartX = startPos.x + gridRightX * -GRID_LANE;
    const pStartZ = startPos.z + gridRightZ * -GRID_LANE;
    car.group.position.set(pStartX, startPos.y + 0.03, pStartZ);
    car.group.rotation.y = yaw0;
    player.lastRoad = { x: pStartX, z: pStartZ, heading: yaw0, idx: player.sampleIdx };`);

  rep(`      const r = {
        car: rv,
        name: AI_NAMES[idx],
        style,
        paint,
        t: startT - 0.006 * (i + 1),
        speed: 0,
        baseSpeed: player.maxSpeed * (botLevel.speed + i * botLevel.spread + Math.random() * 0.025),
        bot: botLevel, // difficulty profile used by _updateRivals
        lane: [-3.2, 3.0, -0.4][i % 3],
        phase: Math.random() * Math.PI * 2,
        lap: -1,
        raceDist: -0.006 * (i + 1) * map.length,
        finished: false,
        finishTime: null,
        steer: 0,
        smokeTimer: 0,
      };
      // normalize negative t into [0,1) with lap -1
      if (r.t < 0) { r.t += 1; }
      rivals.push(r);`,
`      // Staggered grid slots (fraction of a lap ahead/behind the start line, lateral lane):
      // bots 0 & 1 share the front row; bot 2 sits beside the player on the rear row.
      const gridSlots = [
        { dt: gapT, lane: GRID_LANE },
        { dt: gapT, lane: -GRID_LANE },
        { dt: 0, lane: GRID_LANE },
      ];
      const slot = gridSlots[i % gridSlots.length];
      const r = {
        car: rv,
        name: AI_NAMES[idx],
        style,
        paint,
        t: startT + slot.dt,
        speed: 0,
        baseSpeed: player.maxSpeed * (botLevel.speed + i * botLevel.spread + Math.random() * 0.025),
        bot: botLevel, // difficulty profile used by _updateRivals
        lane: slot.lane,
        gridLane: slot.lane,
        phase: Math.random() * Math.PI * 2,
        lap: 0,
        raceDist: (startT + slot.dt) * map.length,
        launchDelay: 0.08 + i * 0.16, // staggered bot launch — no frame-1 pile-up
        finished: false,
        finishTime: null,
        steer: 0,
        smokeTimer: 0,
      };
      rivals.push(r);`);

  rep("    // Rivals\n    const isOnline = !!online;\n    const rivalCount = isOnline ? 2 : 3;",
      "    // Rivals\n    const isOnline = !!online;\n    const gapT = Math.min(0.02, GRID_GAP_M / Math.max(1, map.length));\n    const rivalCount = isOnline ? 2 : 3;");

  rep("      wrongWay: '', // 'wrong' | 'off' | '' — shown as a HUD warning",
      "      wrongWay: '', // 'wrong' | 'off' | '' — shown as a HUD warning\n      ghostT: LAUNCH_GHOST, // launch ghosting: no car-to-car contact for the first moments after GO\n      launchT: 0, // seconds since GO (drives the bot launch ramp)");

  rep("  _resolveCarContacts(dt, p, race) {\n    if (p.crashCool > 0) p.crashCool = Math.max(0, p.crashCool - dt);",
      "  _resolveCarContacts(dt, p, race) {\n    if (p.crashCool > 0) p.crashCool = Math.max(0, p.crashCool - dt);\n    // Launch ghosting: cars pass through each other while leaving the grid\n    if (race.ghostT > 0) return;");

  rep("      if (r.finished) target *= 0.55;\n\n      r.speed = damp(r.speed, target, 0.8, dt);",
      "      if (r.finished) target *= 0.55;\n      // Bot launch: staggered delay + smooth throttle ramp from standstill, so nobody rockets into\n      // the player on frame 1\n      const lt = (race.launchT || 0) - (r.launchDelay || 0);\n      if (lt < AI_LAUNCH_RAMP) {\n        const k = clamp(lt / AI_LAUNCH_RAMP, 0, 1);\n        target *= k * k * (3 - 2 * k);\n      }\n\n      r.speed = damp(r.speed, target, 0.8, dt);");

  rep("          race.time += dt;\n          const input = this._readInput();",
      "          race.time += dt;\n          race.launchT = (race.launchT || 0) + dt;\n          if (race.ghostT > 0) race.ghostT = Math.max(0, race.ghostT - dt);\n          const input = this._readInput();");

  rep("  _updateRaceCamera(dt) {\n    const race = this.race;",
`  // ---------- free-look camera (right mouse button) ----------

  /** Feed pointer deltas while the right mouse button is held (Pointer Lock movementX/Y). */
  addFreeLook(dx, dy) {
    if (!this.freeLook) this.freeLook = { active: false, yaw: 0, pitch: 0.14 };
    const fl = this.freeLook;
    fl.yaw = clamp(fl.yaw - dx * 0.0028, -FREELOOK_YAW_LIMIT, FREELOOK_YAW_LIMIT);
    fl.pitch = clamp(fl.pitch + dy * 0.0022, FREELOOK_PITCH_MIN, FREELOOK_PITCH_MAX);
  }

  /** Enable/disable free-look; releasing the button eases the camera back behind the car. */
  setFreeLook(active) {
    if (!this.freeLook) this.freeLook = { active: false, yaw: 0, pitch: 0.14 };
    this.freeLook.active = !!active;
    if (!active) { this.freeLook.yaw = 0; this.freeLook.pitch = 0.14; }
  }

  isFreeLooking() {
    return !!(this.freeLook && this.freeLook.active);
  }

  _updateRaceCamera(dt) {
    const race = this.race;`);

  rep("    if (!race.camInit) {\n      race.camPos.copy(desired);\n      race.camLook.copy(lookTarget);\n      race.camInit = true;\n    } else {\n      const posLambda = mode === 1 ? 30 : 7.5;",
`    // Right-mouse free look: orbit the car with pointer deltas. While the button is held the camera
    // is fully free; when released the orbit yaw/pitch reset so the chase camera blends straight back.
    const fl = this.freeLook;
    const free = !!(fl && (fl.active || Math.abs(fl.yaw) > 0.002 || Math.abs(fl.pitch - 0.14) > 0.002));
    if (free) {
      if (!fl.active) {
        fl.yaw = damp(fl.yaw, 0, 9, dt);
        fl.pitch = damp(fl.pitch, 0.14, 9, dt);
      }
      const yaw = p.heading + fl.yaw;
      const odist = 6.4 + speedRatio * 1.6;
      const radius = odist * Math.cos(fl.pitch);
      const hgt = 2.0 + Math.sin(fl.pitch) * odist + 0.35 * Math.cos(fl.pitch);
      desired.set(
        car.position.x + Math.sin(yaw) * radius,
        car.position.y + Math.max(0.55, hgt),
        car.position.z + Math.cos(yaw) * radius,
      );
      lookTarget.set(car.position.x, car.position.y + 1.0, car.position.z);
    }

    if (!race.camInit) {
      race.camPos.copy(desired);
      race.camLook.copy(lookTarget);
      race.camInit = true;
    } else {
      const posLambda = free ? 22 : mode === 1 ? 30 : 7.5;`);
});

console.log('p1_engine misses:', MISS.length ? MISS.join('\n') : 'none');
