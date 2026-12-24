// Dynamic weather: clear, overcast, heavy rain, thick fog, golden hour, sandstorm.
// Applied on top of whatever sky / fog / sun a map already built, so every map keeps its own
// identity while the mood changes. Purely runtime — nothing is added to the map geometry.
import * as THREE from 'three';

export const WEATHERS = [
  { id: 'clear', name: 'Clear Skies', short: 'CLEAR', fog: 1.0, sun: 1.0, env: 1.0, exposure: 1.0, rain: 0, fogTint: null, lightTint: null },
  { id: 'overcast', name: 'Overcast', short: 'CLOUDY', fog: 0.82, sun: 0.62, env: 0.82, exposure: 0.95, rain: 0, fogTint: [0.56, 0.61, 0.68, 0.38], lightTint: [0xc8d2de, 0.35] },
  { id: 'rain', name: 'Heavy Rain', short: 'RAIN', fog: 0.58, sun: 0.4, env: 0.66, exposure: 0.9, rain: 1, fogTint: [0.4, 0.47, 0.56, 0.55], lightTint: [0xaebfd4, 0.5] },
  { id: 'fog', name: 'Thick Fog', short: 'FOG', fog: 0.38, sun: 0.7, env: 0.78, exposure: 0.96, rain: 0, fogTint: [0.7, 0.74, 0.78, 0.6], lightTint: [0xd8dee6, 0.4] },
  { id: 'golden', name: 'Golden Hour', short: 'GOLDEN', fog: 0.88, sun: 1.04, env: 0.94, exposure: 1.02, rain: 0, fogTint: [0.96, 0.62, 0.36, 0.42], lightTint: [0xffb070, 0.55] },
  { id: 'dust', name: 'Sandstorm', short: 'DUST', fog: 0.46, sun: 0.88, env: 0.82, exposure: 0.97, rain: 0, fogTint: [0.78, 0.62, 0.42, 0.62], lightTint: [0xe0b98a, 0.5] },
];

export const WEATHER_IDS = WEATHERS.map((w) => w.id);

export function getWeather(id) {
  return WEATHERS.find((w) => w.id === id) || WEATHERS[0];
}

/** Pick a random weather id different from `avoid` when possible. */
export function pickWeather(avoid = null) {
  const pool = WEATHERS.filter((w) => w.id !== avoid);
  return pool[Math.floor(Math.random() * pool.length)].id;
}

function createRain(root, count = 1300) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 6);
  const meta = new Float32Array(count * 3); // speed, x, z
  const R = 24;
  const H = 24;
  for (let i = 0; i < count; i++) {
    const x = (Math.random() * 2 - 1) * R;
    const y = Math.random() * H;
    const z = (Math.random() * 2 - 1) * R;
    const sp = 24 + Math.random() * 14;
    meta[i * 3] = sp;
    meta[i * 3 + 1] = x;
    meta[i * 3 + 2] = z;
    const k = i * 6;
    pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
    pos[k + 3] = x + 0.28; pos[k + 4] = y - 1.25; pos[k + 5] = z + 0.14;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.LineBasicMaterial({ color: 0xc4d6ea, transparent: true, opacity: 0.4, depthWrite: false, fog: false });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.renderOrder = 5;
  root.add(lines);
  return {
    mesh: lines,
    update(dt, cam) {
      const arr = pos;
      for (let i = 0; i < count; i++) {
        const sp = meta[i * 3];
        const k = i * 6;
        let y = arr[k + 1] - sp * dt;
        if (y < 0) y += H;
        const yy = y;
        arr[k + 1] = yy;
        arr[k + 4] = yy - 1.25;
      }
      geo.attributes.position.needsUpdate = true;
      lines.position.set(cam.position.x, cam.position.y - 9, cam.position.z);
    },
    dispose() {
      root.remove(lines);
      geo.dispose();
      mat.dispose();
    },
  };
}

function createDust(root, count = 420) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const R = 34;
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() * 2 - 1) * R;
    pos[i * 3 + 1] = Math.random() * 9 - 1;
    pos[i * 3 + 2] = (Math.random() * 2 - 1) * R;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0xd8b98a, size: 0.5, transparent: true, opacity: 0.34, depthWrite: false, sizeAttenuation: true, fog: false });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  root.add(pts);
  return {
    mesh: pts,
    update(dt, cam) {
      pts.position.set(cam.position.x, cam.position.y - 4, cam.position.z);
      pts.rotation.y += dt * 0.25;
    },
    dispose() {
      root.remove(pts);
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * Apply a weather preset to the scene and return a runtime handle.
 * @param {THREE.Scene} scene
 * @param {object} map   map descriptor (isNight, envIntensity, ...)
 * @param {string} id    weather id
 */
export function applyWeather(scene, map, id) {
  const def = getWeather(id);
  const root = new THREE.Group();
  root.name = 'weather-fx';
  scene.add(root);

  // Collect the map's lights once and remember their authored intensities
  const lights = [];
  scene.traverse((o) => {
    if (!o.isLight) return;
    if (o.userData.weatherBase == null) o.userData.weatherBase = o.intensity;
    o.userData.weatherColor = o.userData.weatherColor || o.color.clone();
    lights.push(o);
  });

  const night = !!(map && map.isNight);
  const lightTint = def.lightTint ? new THREE.Color(def.lightTint[0]) : null;
  const lightTintK = def.lightTint ? def.lightTint[1] : 0;

  for (const l of lights) {
    // Sun / sky / ambient lights follow the weather; lamps and headlights stay as authored
    const isGlobal = l.isHemisphereLight || l.isAmbientLight || (l.isDirectionalLight && l.castShadow !== false && l.userData && l.userData.isSun !== false);
    const baseI = l.userData.weatherBase;
    const isSun = l.isDirectionalLight;
    if (l.isHemisphereLight || l.isAmbientLight) {
      l.intensity = baseI * def.sun * (night ? 1.0 : 1.0);
    } else if (isSun && l.parent && l.parent !== root) {
      // Only scale the map's main sun rigs (very bright directional lights), not garage/headlight spots
      if (baseI >= 1.5) {
        l.intensity = baseI * def.sun;
        if (lightTint && !night) l.color.copy(l.userData.weatherColor).lerp(lightTint, lightTintK);
        else l.color.copy(l.userData.weatherColor);
      }
    }
    void isGlobal;
  }

  // Fog
  let fog = scene.fog || (map && map.fog) || null;
  if (fog && !scene.fog) scene.fog = fog;
  let fogBase = null;
  if (fog) {
    if (!fog.userData) fog.userData = {};
    if (!fog.userData.weatherBase && fog.color) {
      fog.userData.weatherBase = { near: fog.near, far: fog.far, color: fog.color.clone() };
    }
    fogBase = fog.userData.weatherBase;
    fog.near = Math.max(4, fogBase.near * def.fog);
    fog.far = Math.max(fog.near + 60, fogBase.far * def.fog);
    if (def.fogTint) {
      const [r, g, b, k] = def.fogTint;
      const tint = new THREE.Color(r, g, b);
      if (night) {
        // Keep night fog dark: tint toward a dim blue-grey instead of a bright daytime tint
        const lum = fogBase.color.r * 0.299 + fogBase.color.g * 0.587 + fogBase.color.b * 0.114;
        tint.setRGB(0.32 * lum, 0.37 * lum, 0.46 * lum);
      }
      fog.color.copy(fogBase.color).lerp(tint, k);
    } else {
      fog.color.copy(fogBase.color);
    }
  }

  // Environment intensity
  const baseEnv = map ? (map.envIntensity ?? (night ? 1.15 : 0.9)) : 0.9;
  scene.environmentIntensity = baseEnv * def.env;

  // Particles
  let fx = null;
  if (def.rain > 0) fx = createRain(root);
  else if (def.id === 'dust') fx = createDust(root);

  return {
    id: def.id,
    name: def.name,
    short: def.short,
    exposure: def.exposure,
    fog: def.fog,
    update(dt, camera) {
      if (fx) fx.update(dt, camera);
    },
    dispose() {
      if (fx) fx.dispose();
      scene.remove(root);
      // Restore the authored look so the next race / menu starts clean
      for (const l of lights) {
        if (l.userData.weatherBase != null) l.intensity = l.userData.weatherBase;
        if (l.userData.weatherColor) l.color.copy(l.userData.weatherColor);
      }
      if (fog && fogBase) {
        fog.near = fogBase.near;
        fog.far = fogBase.far;
        fog.color.copy(fogBase.color);
      }
      scene.environmentIntensity = baseEnv;
    },
  };
}
