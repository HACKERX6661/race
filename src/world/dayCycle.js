// Dynamic day / night cycle for races.
// Runs on top of the weather preset: it orbits the sun/moon, dims or warms the sky lights,
// tints fog and the environment, and lays a soft sky-colour wash over the map's own sky dome
// so dusk, night, sunrise and daylight all read clearly without touching any shader.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const DAY_SECONDS = 330; // a full 24 h day takes 5½ minutes of racing
const HOURS_PER_SEC = 24 / DAY_SECONDS;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const NIGHT_TOP = new THREE.Color(0x040a1c);
const NIGHT_LOW = new THREE.Color(0x0d1a3a);
const DUSK_TOP = new THREE.Color(0x3a2557);
const DUSK_LOW = new THREE.Color(0xff6d3a);
const DAWN_TOP = new THREE.Color(0x2d4a7a);
const DAWN_LOW = new THREE.Color(0xffb26b);
const NIGHT_FOG = new THREE.Color(0x0a1226);
const NIGHT_SUN = new THREE.Color(0x8ea7ff);
const WARM_SUN = new THREE.Color(0xff8342);
const NIGHT_HEMI = new THREE.Color(0x4c62a0);
const WARM_HEMI = new THREE.Color(0xff9a66);

/** Vertical alpha ramp: strong overhead, softer toward the horizon, faint below it. */
function makeWashTexture() {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.36, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.58, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0.42)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft-glowing orb texture for the sun / moon sprites (radial gradient on a transparent canvas).
 * The bright core covers the inner ~26% of the half-size; the rest is the atmospheric halo.
 */
function makeOrbTexture(kind) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const r = size / 2;
  const g = ctx.createRadialGradient(r, r, 0, r, r, r);
  if (kind === 'sun') {
    g.addColorStop(0, 'rgba(255,255,246,1)');
    g.addColorStop(0.2, 'rgba(255,246,214,1)');
    g.addColorStop(0.27, 'rgba(255,226,150,0.96)');
    g.addColorStop(0.34, 'rgba(255,190,96,0.5)');
    g.addColorStop(0.56, 'rgba(255,150,60,0.16)');
    g.addColorStop(1, 'rgba(255,120,40,0)');
  } else {
    g.addColorStop(0, 'rgba(250,252,255,1)');
    g.addColorStop(0.24, 'rgba(232,238,255,1)');
    g.addColorStop(0.3, 'rgba(196,210,244,0.92)');
    g.addColorStop(0.36, 'rgba(150,175,235,0.34)');
    g.addColorStop(0.62, 'rgba(110,140,220,0.12)');
    g.addColorStop(1, 'rgba(90,120,210,0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  if (kind === 'moon') {
    // A few soft maria so the moon reads as a body, not a flat white dot
    ctx.globalCompositeOperation = 'source-atop';
    for (const [mx, my, mr, a] of [[0.44, 0.42, 0.075, 0.22], [0.58, 0.55, 0.055, 0.18], [0.5, 0.62, 0.04, 0.16], [0.38, 0.56, 0.035, 0.14]]) {
      ctx.fillStyle = `rgba(120,136,176,${a})`;
      ctx.beginPath();
      ctx.arc(mx * size, my * size, mr * size, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function pickStartHour(weather, nightMap) {
  if (weather === 'golden') return 17.2 + Math.random() * 0.7;
  const r = Math.random();
  if (nightMap) {
    // Tokyo: start in the dead of night or just before dawn, so the race runs into sunrise
    return r < 0.55 ? 21.2 + Math.random() * 2.2 : 3.6 + Math.random() * 1.8;
  }
  // Day maps: start in the afternoon, so every race passes through sunset, night and sunrise
  return 15.4 + r * 2.6;
}

function labelFor(hour, el, d, rising) {
  if (d >= 0.72) return 'Daylight';
  if (d <= 0.12) return 'Night';
  if (rising) return 'Sunrise';
  return el > 0.05 ? 'Golden hour' : 'Sunset';
}

/**
 * @param {THREE.Scene} scene
 * @param {object} map   map descriptor (isNight, ...)
 * @param {{ weather?: string, startHour?: number, speed?: number }} opts
 */
export function createDayCycle(scene, map, { weather = 'clear', startHour = null, speed = 1 } = {}) {
  const nightMap = !!(map && map.isNight);
  let timeScale = speed; // 0 freezes the clock, 1 is the normal pace (~5½ min per day)
  let hour = startHour != null ? ((startHour % 24) + 24) % 24 : pickStartHour(weather, nightMap);

  // ---------- capture the authored (weather-adjusted) light rig ----------
  const rigs = [];
  scene.traverse((o) => {
    if (!o.isLight) return;
    const wb = o.userData.weatherBase;
    const isSky = o.isHemisphereLight || o.isAmbientLight;
    const isSun = o.isDirectionalLight && typeof wb === 'number' && wb >= 1.5;
    if (!isSky && !isSun) return;
    const rig = {
      light: o,
      kind: isSky ? 'sky' : 'sun',
      base: o.intensity,
      color: o.color.clone(),
    };
    if (isSun) {
      const tp = o.target ? o.target.position : new THREE.Vector3();
      rig.target = tp.clone();
      rig.pos0 = o.position.clone();
      rig.radius = Math.max(40, Math.hypot(o.position.x - tp.x, o.position.z - tp.z));
      rig.az0 = Math.atan2(o.position.z - tp.z, o.position.x - tp.x) - ((hour - 12) / 24) * TAU;
    }
    rigs.push(rig);
  });

  // ---------- fog / environment baselines ----------
  const fog = scene.fog || (map && map.fog) || null;
  const fogBase = fog && fog.color ? fog.color.clone() : null;
  const envBase = typeof scene.environmentIntensity === 'number' ? scene.environmentIntensity : 1;

  // ---------- sky wash dome (basic material — no custom shader to go wrong) ----------
  const washTex = makeWashTexture();
  const overlay = new THREE.Mesh(
    new THREE.SphereGeometry(1150, 32, 18),
    new THREE.MeshBasicMaterial({
      map: washTex,
      color: 0x0a1430,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
      toneMapped: true,
    }),
  );
  overlay.name = 'daycycle-sky-wash';
  overlay.renderOrder = -9;
  overlay.frustumCulled = false;
  overlay.visible = false;
  scene.add(overlay);

  // ---------- visible sun & moon discs ----------
  // Sprites parked far behind the scenery in the direction of the sun rig, so they sit on the sky
  // dome (the wash sphere is drawn first, sprites render over it) while terrain, buildings and
  // trees still occlude them. They follow the active camera horizontally to behave like a skybox.
  const ORB_DIST = 1650; // inside camera.far (3200), outside the wash sphere (1150)
  const sunRig = rigs.find((r) => r.kind === 'sun') || null;
  const makeOrb = (kind, blending, renderOrder) => {
    const tex = makeOrbTexture(kind);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      blending,
    });
    const sp = new THREE.Sprite(mat);
    sp.name = `daycycle-${kind}`;
    sp.renderOrder = renderOrder;
    sp.visible = false;
    sp.frustumCulled = false;
    scene.add(sp);
    return sp;
  };
  const sunOrb = makeOrb('sun', THREE.AdditiveBlending, -8);
  const moonOrb = makeOrb('moon', THREE.NormalBlending, -8);
  const SUN_HOT = new THREE.Color(0xfff6dc);
  const SUN_LOW = new THREE.Color(0xff8a3c);
  const MOON_COOL = new THREE.Color(0xedf5ff);
  const MOON_WARM = new THREE.Color(0xffe6c7);
  const orbTint = new THREE.Color();

  let exposureMul = 1;
  let dark = nightMap;
  let label = '';
  const tmpColor = new THREE.Color();

  function apply(camera) {
    const ang = ((hour - 6) / 24) * TAU;
    const el = Math.sin(ang); // sun elevation: +1 noon, 0 at 06:00/18:00, -1 midnight
    const rising = Math.cos(ang) > 0;
    const d = smoothstep(-0.1, 0.3, el); // 0 night → 1 full day
    const lift = nightMap ? 0.34 : 1; // night maps never blow out into flat noon
    const dd = d * lift;
    const warm = clamp(1 - Math.abs(el) / 0.34, 0, 1); // sunrise / sunset glow
    const warmCol = rising ? DAWN_LOW : DUSK_LOW;
    const cool = 1 - dd;

    // Lights
    for (const rig of rigs) {
      const l = rig.light;
      if (rig.kind === 'sky') {
        l.intensity = rig.base * lerp(0.32, 1, dd);
        l.color.copy(rig.color).lerp(NIGHT_HEMI, cool * 0.5).lerp(WARM_HEMI, warm * dd * 0.32);
      } else {
        l.intensity = rig.base * lerp(0.02, 1, dd);
        l.color.copy(rig.color).lerp(NIGHT_SUN, cool * 0.7).lerp(WARM_SUN, warm * dd * 0.78);
        // Orbit the sun (and the moon at night) along an east → west arc
        const e = clamp(0.14 + Math.max(el, -0.15) * 1.02, 0.1, 1.25);
        const az = rig.az0 + ((hour - 12) / 24) * TAU;
        const ch = Math.cos(e);
        l.position.set(
          rig.target.x + Math.cos(az) * ch * rig.radius,
          rig.target.y + Math.sin(e) * rig.radius,
          rig.target.z + Math.sin(az) * ch * rig.radius,
        );
      }
    }

    // Fog colour: deep blue-black at night, warm haze at the horizon hours
    if (fog && fogBase) {
      fog.color.copy(fogBase).lerp(NIGHT_FOG, cool * 0.7);
      if (warm > 0.02) fog.color.lerp(warmCol, warm * 0.3 * dd);
    }

    // Environment reflections and exposure follow the light level
    scene.environmentIntensity = envBase * lerp(0.42, 1, dd);
    exposureMul = lerp(0.86, 1, dd);
    dark = dd < 0.42;
    label = labelFor(hour, el, d, rising);

    // Sky wash
    const mat = overlay.material;
    if (!nightMap) {
      tmpColor.copy(NIGHT_TOP).lerp(rising ? DAWN_TOP : DUSK_TOP, warm * 0.85);
      mat.color.copy(NIGHT_LOW).lerp(tmpColor, 0.6);
      mat.color.lerp(warmCol, warm * 0.35);
      let op = lerp(0, 0.74, cool);
      op = lerp(op, 0.3, warm * 0.82);
      mat.opacity = op;
    } else {
      // Night maps: keep the dark identity, wash soft blue/peach light across the sky at dawn & dusk
      const dayLift = d * 0.55;
      mat.color.copy(NIGHT_TOP).lerp(rising ? DAWN_TOP : DUSK_TOP, dayLift * 0.9).lerp(warmCol, dayLift * warm * 0.4);
      mat.opacity = 0.18 + 0.3 * dayLift * (0.4 + 0.6 * warm);
    }
    overlay.visible = mat.opacity > 0.01;
    if (overlay.visible && camera) overlay.position.set(camera.position.x, 0, camera.position.z);

    // Sun and moon discs (el is the true sun elevation: +1 at noon, 0 at 06:00/18:00, -1 at midnight)
    if (sunRig) {
      const az = sunRig.az0 + ((hour - 12) / 24) * TAU;
      const ch = Math.sqrt(Math.max(0, 1 - el * el));
      const cx = camera ? camera.position.x : 0;
      const cy = camera ? camera.position.y : 0;
      const cz = camera ? camera.position.z : 0;

      // Sun: rises in the east (az), sets in the west; warm, larger and dimmer at the horizon
      const sunOp = smoothstep(-0.075, 0.035, el);
      sunOrb.visible = sunOp > 0.01;
      if (sunOrb.visible) {
        sunOrb.position.set(cx + Math.cos(az) * ch * ORB_DIST, cy + el * ORB_DIST, cz + Math.sin(az) * ch * ORB_DIST);
        const s = 170 + warm * 85;
        sunOrb.scale.set(s, s, 1);
        orbTint.copy(SUN_HOT).lerp(SUN_LOW, warm);
        sunOrb.material.color.copy(orbTint);
        sunOrb.material.opacity = sunOp * lerp(0.82, 1, smoothstep(0, 0.22, el));
      }

      // Moon: opposite the sun, so it is up all night and sets as the sun rises
      const mEl = -el;
      const mOp = smoothstep(-0.06, 0.07, mEl);
      moonOrb.visible = mOp > 0.01;
      if (moonOrb.visible) {
        const mAz = az + Math.PI;
        moonOrb.position.set(cx + Math.cos(mAz) * ch * ORB_DIST, cy + mEl * ORB_DIST, cz + Math.sin(mAz) * ch * ORB_DIST);
        const s = 118 + (1 - smoothstep(0, 0.3, mEl)) * 22;
        moonOrb.scale.set(s, s, 1);
        orbTint.copy(MOON_COOL).lerp(MOON_WARM, warm * 0.5);
        moonOrb.material.color.copy(orbTint);
        moonOrb.material.opacity = mOp * lerp(0.86, 1, smoothstep(0.05, 0.3, mEl));
      }
    }
  }

  // First frame must already be correct (before hour0 is used to derive az0 the rigs stay at authored azimuth)
  apply(null);

  return {
    get hour() { return hour; },
    get clock() {
      const hh = Math.floor(hour) % 24;
      const mm = Math.floor((hour % 1) * 60);
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    },
    get label() { return label; },
    get dark() { return dark; },
    get exposureMul() { return exposureMul; },
    get isNightMap() { return nightMap; },
    setHour(h) { hour = ((h % 24) + 24) % 24; apply(null); },
    setSpeed(s) { timeScale = Math.max(0, Number(s) || 0); },
    get speed() { return timeScale; },
    update(dt, camera) {
      hour = (hour + dt * HOURS_PER_SEC * timeScale) % 24;
      apply(camera);
    },
    dispose() {
      scene.remove(overlay);
      overlay.geometry.dispose();
      if (overlay.material.map) overlay.material.map.dispose();
      overlay.material.dispose();
      for (const orb of [sunOrb, moonOrb]) {
        scene.remove(orb);
        if (orb.material.map) orb.material.map.dispose();
        orb.material.dispose();
      }
      for (const rig of rigs) {
        rig.light.intensity = rig.base;
        rig.light.color.copy(rig.color);
        if (rig.pos0) rig.light.position.copy(rig.pos0);
      }
      if (fog && fogBase) fog.color.copy(fogBase);
      scene.environmentIntensity = envBase;
    },
  };
}

export { DAY_SECONDS, HOURS_PER_SEC };
