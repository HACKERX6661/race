// Horizon Drive 3D — core engine.
// Strict WebGL2 renderer (ACES Filmic, PCFSoft shadows, subtle UnrealBloom),
// spline-based arcade driving physics, AI rivals, drift smoke, garage turntable.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { assets } from '../world/assetLoader.js';
import { createEnvironment } from '../world/env.js';
import { CarVisual, CAR_STYLES } from '../world/carFactory.js';
import { createSmokeTexture } from '../world/textures.js';
import { buildSavannaMap } from '../world/savannaMap.js';
import { buildTokyoMap } from '../world/tokyoMap.js';
import { buildForestMap } from '../world/forestMap.js';
import { buildTownMap } from '../world/townMap.js';
import { buildCoastMap } from '../world/coastMap.js';
import { buildStunts } from '../world/stunts.js';
import { applyWeather, pickWeather } from '../world/weather.js';
import { createDayCycle } from '../world/dayCycle.js';
import { TIRES, getBotLevel } from '../core/catalog.js';

const MAP_BUILDERS = {
  savanna: buildSavannaMap,
  tokyo: buildTokyoMap,
  forest: buildForestMap,
  town: buildTownMap,
  coast: buildCoastMap,
};
const TOTAL_LAPS = 2;
const AI_NAMES = ['K. Aoi', 'M. Vega', 'R. Sato', 'T. Brooks', 'L. Park', 'D. Rossi'];
const AI_PAINTS = ['#f97316', '#22d3ee', '#e5e7eb', '#dc2626', '#a3e635', '#7c3aed'];
const AI_STYLES = ['tuner', 'muscle', 'gt3', 'rally', 'hyper', 'coupe'];

// Garage camera shots. yaw = turntable angle that presents the requested side to the camera
// (null = keep the turntable free-spinning).
const GARAGE_SHOTS = [
  { id: 'front', label: '3/4 Front', pos: [4.7, 2.0, -5.2], look: [0, 0.72, 0], fov: 36, yaw: null, auto: true },
  { id: 'rear', label: 'Rear Wing', pos: [-3.7, 2.2, 5.3], look: [0, 0.96, 0.55], fov: 35, yaw: -0.61, auto: false },
  { id: 'hood', label: 'Hood / Cabin', pos: [1.3, 1.5, -3.55], look: [0, 0.98, -0.3], fov: 38, yaw: -0.34, auto: false },
  { id: 'carbon', label: 'Carbon Detail', pos: [-2.35, 1.22, 2.8], look: [0, 0.88, 0.72], fov: 30, yaw: -0.71, auto: false },
];

const _tmpV1 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();

// ---- Vertical safety & air physics (hard limits shared by player, AI and remote cars) ----
const GRAVITY = 23.5;              // m/s² downward while airborne
const MAX_RISE_VY = 12;            // absolute cap on upward vertical speed for any car
const MAX_AIR_RISE = 6.5;          // car.y may never be above groundY + this (outside an active ramp)
const MAX_CAR_RISE = 12;           // beyond groundY + this a car is snapped back to its waypoint immediately
const MAX_TILT = 1.1;              // |pitch| or |roll| above this (rad) → car is reset / respawned
const RIDE_H = 0.03;               // wheel contact height above the road surface
const OFF_TRACK_LIMIT = 3.0;       // barrier-breach grace: seconds off-road before the car is put back on the road
const MAX_HEALTH = 100;            // car damage points — reaching 0 wrecks the car and restarts the level
const COUNTDOWN_SECONDS = 3;       // pre-race countdown (car showcase orbit, inputs locked)
const SC_TUBE_PAD = 1.6;           // forgiveness around a shortcut lane before it counts as off-track
// ---- Solid track borders: the car's bounding box can never leave the corridor ----
const CAR_HALF_W = 1.0;            // car bounding box half-width (m)
const CAR_HALF_L = 2.15;           // car bounding box half-length (m)
const BORDER_SUBSTEP = 0.6;        // max metres advanced per border sub-step on the main road
const BORDER_MAX_SUBSTEPS = 16;    // cap on sub-steps per physics frame

function nearestAngle(current, target) {
  const twoPi = Math.PI * 2;
  return target + Math.round((current - target) / twoPi) * twoPi;
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function damp(current, target, lambda, dt) { return lerp(current, target, 1 - Math.exp(-lambda * dt)); }
function headingFromTangent(tan) { return Math.atan2(-tan.x, -tan.z); }
function formatTime(sec) {
  if (sec == null || !isFinite(sec)) return '--:--.-';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, '0')}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

export class GameEngine {
  constructor(mountEl) {
    this.mount = mountEl;
    this.mode = 'boot'; // 'menu' | 'garage' | 'race'
    this.paused = false;
    this.shaderErrors = 0;
    this.fps = 60;
    this.onFrame = null;
    this.onFinish = null;
    this.onEvent = null;
    this.clock = new THREE.Clock();
    this.time = 0;
    this.rafId = 0;

    // active world
    this.mapId = 'savanna';
    this.map = null;
    this.stunts = null; // ramps + breakables + shortcut runtime for the current race
    this.weatherFx = null; // active weather handle (fog/lights/rain)
    this.dayCycle = null; // sun/moon orbit + sky wash layered on top of the weather
    // Developer-mode cheats (all off by default; toggled from the dev panel in main.js)
    this.devInvincible = false; // ignore all damage
    this.devSpeedMul = 1; // player top-speed multiplier
    this.devFreezeBots = false; // rivals hold still
    this.envMaps = {};
    this.audio = null; // set by main

    // menu attract state
    this.attractT = 0.02;
    this.attractCar = null;
    this.attractLookKey = '';
    this.menuCarSpec = null;
    this.menuLook = { paint: '#1d4ed8', finish: 'metallic', spoiler: 'gt', rims: 'stock' };

    // race state
    this.race = null;
    this.remotePlayers = new Map(); // id -> { visual, nameTag, target, lastUpdate }
    this.onlineMode = false;
    this.fireworks = [];

    // garage state
    this.garageScene = null;
    this.garageCam = null;
    this.garageCar = null;
    this.garageTurn = 0;
    this.garageTargetTurn = 0;
    this.garageDragging = false;
    this.garageAuto = true;
    this.garageShot = 0;
    this.garageCamLook = new THREE.Vector3(0, 0.74, 0);
    this.runtimeErrors = 0;
    this._lastRuntimeErrorAt = 0;

    this._initRenderer();
    this._initScenes();
    this._initGarageScene();
    this._initSmokePool();
    this._bindResize();
  }

  // =====================================================================
  // INIT
  // =====================================================================

  _initRenderer() {
    const canvas = document.createElement('canvas');
    canvas.id = 'webgl-canvas';
    canvas.style.cssText = 'display:block;width:100%;height:100%;outline:none;';
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    if (!gl) {
      throw new Error('WebGL2 is required and not available in this browser context. Enable hardware acceleration or use a WebGL2-capable browser.');
    }
    this.canvas = canvas;
    this.mount.appendChild(canvas);

    const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(this.mount.clientWidth || window.innerWidth, this.mount.clientHeight || window.innerHeight, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.debug.checkShaderErrors = true;
    renderer.debug.onShaderError = (glCtx, program, vs, fs) => {
      this.shaderErrors++;
      const info = glCtx.getProgramInfoLog(program);
      console.warn('[shader error]', info, glCtx.getShaderInfoLog(vs), glCtx.getShaderInfoLog(fs));
    };
    this.renderer = renderer;

    // Post-processing: subtle bloom so emissive lights glow without blowing out
    this.composer = new EffectComposer(renderer);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.15, // strength — kept low so emissive signs/lamps glow without blowing out
      0.2,  // radius
      1.8,  // threshold — far above the sky / ocean / sunlit-ground range, so the sky, water and
            // horizon never bloom; only genuine HDR light sources (lamps, emissive signs) do
    );
    this.composer.addPass(this.bloomPass);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
    this.activeRenderPass = null;
  }

  _ensureComposerSize() {
    const w = this.mount.clientWidth || window.innerWidth;
    const h = this.mount.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
  }

  _initScenes() {
    const w = this.mount.clientWidth || window.innerWidth;
    const h = this.mount.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.15, 3200);
    this.camera.position.set(0, 4, 10);

    this.renderPass = new RenderPass(this.scene, this.camera);
    // RenderPass must run first: [RenderPass, UnrealBloomPass, OutputPass]
    this.composer.passes.unshift(this.renderPass);
    this.activeRenderPass = this.renderPass;
  }

  _initGarageScene() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x06090f);
    scene.fog = new THREE.Fog(0x06090f, 16, 44);
    const cam = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
    cam.position.set(GARAGE_SHOTS[0].pos[0], GARAGE_SHOTS[0].pos[1], GARAGE_SHOTS[0].pos[2]);
    cam.lookAt(0, 0.72, 0);

    // Studio floor
    const floorTex = this._makeGarageFloorTexture();
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(26, 48),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.42, metalness: 0.55, envMapIntensity: 0.85 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Backdrop ring (soft gradient wall)
    const wallTex = this._makeGarageWallTexture();
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(24, 24, 22, 48, 1, true),
      new THREE.MeshBasicMaterial({ map: wallTex, side: THREE.BackSide, fog: true }),
    );
    wall.position.y = 7;
    scene.add(wall);

    // Turntable
    const ttMat = new THREE.MeshStandardMaterial({ color: 0x151b26, roughness: 0.3, metalness: 0.8, envMapIntensity: 0.9 });
    const tt = new THREE.Mesh(new THREE.CylinderGeometry(3.35, 3.5, 0.14, 64), ttMat);
    tt.position.y = 0.07;
    tt.receiveShadow = true;
    scene.add(tt);
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x33200a, emissive: 0xff9f1c, emissiveIntensity: 2.2, roughness: 0.4 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.38, 0.035, 10, 96), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.15;
    scene.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(4.0, 0.014, 8, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 0.75, 0.9) }));
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = 0.035;
    scene.add(ring2);

    // Lights
    const key = new THREE.SpotLight(0xfff3e2, 420, 40, 0.62, 0.55, 1.4);
    key.position.set(5.5, 8.5, 5.5);
    key.target.position.set(0, 0.4, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    scene.add(key, key.target);

    const rim = new THREE.SpotLight(0x59d8ff, 320, 40, 0.7, 0.6, 1.4);
    rim.position.set(-6, 5.2, -6.5);
    rim.target.position.set(0, 0.8, 0);
    scene.add(rim, rim.target);

    const warm = new THREE.PointLight(0xff9f1c, 60, 22, 1.8);
    warm.position.set(-5, 2.6, 5.5);
    scene.add(warm);

    scene.add(new THREE.HemisphereLight(0x9fb6d8, 0x1a1f2b, 0.55));

    this.garageScene = scene;
    this.garageCam = cam;
    this.garageCarHolder = new THREE.Group(); // turntable yaw
    scene.add(this.garageCarHolder);
  }

  _makeGarageFloorTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(256, 256, 20, 256, 256, 256);
    g.addColorStop(0, '#2a3242');
    g.addColorStop(0.4, '#141a25');
    g.addColorStop(1, '#070a10');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 2;
    for (let r = 40; r < 250; r += 34) {
      ctx.beginPath();
      ctx.arc(256, 256, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let a = 0; a < 12; a++) {
      ctx.beginPath();
      ctx.moveTo(256, 256);
      ctx.lineTo(256 + Math.cos((a / 12) * Math.PI * 2) * 256, 256 + Math.sin((a / 12) * Math.PI * 2) * 256);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _makeGarageWallTexture() {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#0d1422');
    g.addColorStop(0.55, '#141c2c');
    g.addColorStop(0.72, '#1b2333');
    g.addColorStop(1, '#06090f');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 256);
    // Soft vertical light pillars
    for (let i = 0; i < 6; i++) {
      const x = 60 + i * 180;
      const pg = ctx.createLinearGradient(x - 30, 0, x + 30, 0);
      pg.addColorStop(0, 'rgba(255,170,80,0)');
      pg.addColorStop(0.5, `rgba(255,170,80,${i % 2 === 0 ? 0.16 : 0.07})`);
      pg.addColorStop(1, 'rgba(255,170,80,0)');
      ctx.fillStyle = pg;
      ctx.fillRect(x - 32, 40, 64, 180);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _initSmokePool() {
    this.smokeTex = createSmokeTexture();
    this.smokePool = [];
    this.smokeRoot = new THREE.Group();
    this.smokeRoot.name = 'smoke';
    this.scene.add(this.smokeRoot);
    for (let i = 0; i < 150; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        rotation: 0,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      sp.frustumCulled = false;
      sp.renderOrder = 5;
      this.smokeRoot.add(sp);
      this.smokePool.push({
        sprite: sp, life: 0, maxLife: 1, vel: new THREE.Vector3(), grow: 1,
        startOpacity: 0.5, startSize: 0.7, gravity: -0.9, drag: 1.6,
        rot: 0, rotVel: 0, windX: 0, windZ: 0, swirl: 0, swirlPh: 0, fadePow: 1.4, buoy: 0,
      });
    }
    this.smokeIdx = 0;
    // Shared gentle breeze direction for dust drift (world XZ unit vector)
    this.windAng = 0.62;
    this.windX = Math.cos(this.windAng);
    this.windZ = Math.sin(this.windAng);
  }

  /**
   * Spawn a pooled sprite particle.
   * Drift smoke / dust rises (gravity negative = buoyant, the default); puddle spray passes a
   * positive gravity so droplets arc back down to the road.
   * Extra fields: rot/rotVel (billowing rotation), wind (m/s of ambient drift along the breeze),
   * swirl (cross-wind curl amplitude), fadePow (opacity falloff shape).
   */
  _spawnSmoke(pos, vel, {
    color = 0xe9e2d2, size = 0.9, grow = 2.6, life = 1.0, opacity = 0.5, gravity = -0.9, drag = 1.6,
    rot = null, rotVel = null, wind = 0, swirl = 0, fadePow = 1.4, windSide = 0,
  } = {}) {
    const p = this.smokePool[this.smokeIdx];
    this.smokeIdx = (this.smokeIdx + 1) % this.smokePool.length;
    p.life = life;
    p.maxLife = life;
    p.vel.copy(vel);
    p.grow = grow;
    p.startOpacity = opacity;
    p.startSize = size;
    p.gravity = gravity;
    p.drag = drag;
    p.rot = rot == null ? Math.random() * Math.PI * 2 : rot;
    p.rotVel = rotVel == null ? (Math.random() - 0.5) * 1.4 : rotVel;
    p.windX = (this.windX || 1) * wind + -(this.windZ || 0) * windSide;
    p.windZ = (this.windZ || 0) * wind + (this.windX || 1) * windSide;
    p.swirl = swirl;
    p.swirlPh = Math.random() * Math.PI * 2;
    p.fadePow = fadePow;
    p.sprite.position.copy(pos);
    p.sprite.material.color.set(color);
    p.sprite.material.opacity = opacity;
    p.sprite.material.rotation = p.rot;
    p.sprite.scale.set(size, size, 1);
    p.sprite.visible = true;
  }

  _updateSmoke(dt) {
    for (const p of this.smokePool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        continue;
      }
      const f = 1 - p.life / p.maxLife;
      // Velocity + ambient wind drift (eases in so fresh dust leaves the tyre first, then billows)
      p.sprite.position.x += (p.vel.x + p.windX * f) * dt;
      p.sprite.position.y += p.vel.y * dt;
      p.sprite.position.z += (p.vel.z + p.windZ * f) * dt;
      if (p.swirl > 0) {
        const a = p.swirlPh + f * 4.2;
        p.sprite.position.x += Math.cos(a) * p.swirl * dt;
        p.sprite.position.z += Math.sin(a * 0.9) * p.swirl * dt;
      }
      p.vel.multiplyScalar(1 - Math.min(0.9, dt * p.drag));
      p.vel.y -= dt * p.gravity;
      p.rot += p.rotVel * dt;
      p.sprite.material.rotation = p.rot;
      const s = lerp(p.startSize, p.grow, Math.pow(f, 0.62));
      p.sprite.scale.set(s, s, 1);
      p.sprite.material.opacity = p.startOpacity * Math.pow(1 - f, p.fadePow) * Math.min(1, f * 7 + 0.3);
    }
  }

  _bindResize() {
    this._onResize = () => {
      const w = this.mount.clientWidth || window.innerWidth;
      const h = this.mount.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.garageCam.aspect = w / h;
      this.garageCam.updateProjectionMatrix();
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      this.renderer.setSize(w, h, false);
      this.composer.setSize(w, h);
    };
    window.addEventListener('resize', this._onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._onResize());
      this._ro.observe(this.mount);
    }
  }

  // =====================================================================
  // ENVIRONMENT / MAP MANAGEMENT
  // =====================================================================

  _getEnv(kind) {
    if (!(kind in this.envMaps)) {
      try {
        this.envMaps[kind] = createEnvironment(this.renderer, kind);
      } catch (err) {
        console.warn(`[env] ${kind} environment unavailable, continuing without reflections`, err);
        this.envMaps[kind] = null;
      }
    }
    return this.envMaps[kind] ? this.envMaps[kind].texture : null;
  }

  _disposeStunts() {
    if (this.stunts) {
      try { this.stunts.dispose(); } catch { /* already gone */ }
      this.stunts = null;
    }
  }

  _disposeDayCycle() {
    if (this.dayCycle) {
      try { this.dayCycle.dispose(); } catch { /* already gone */ }
      this.dayCycle = null;
    }
  }

  _disposeWeather() {
    this._disposeDayCycle(); // the day cycle sits on top of the weather, so it has to come off first
    if (this.weatherFx) {
      try { this.weatherFx.dispose(); } catch { /* already gone */ }
      this.weatherFx = null;
    }
  }

  _disposeMap() {
    this._disposeStunts();
    this._disposeWeather();
    if (this.map) {
      this.map.dispose();
      this.map = null;
    }
    if (this.attractCar) {
      this.scene.remove(this.attractCar.group);
      this.attractCar.dispose();
      this.attractCar = null;
      this.attractLookKey = '';
    }
    this._removeRemoteVisuals();
    this._clearSmoke();
  }

  _clearSmoke() {
    for (const p of this.smokePool) {
      p.life = 0;
      p.sprite.visible = false;
    }
  }

  _removeRemoteVisuals() {
    for (const [, r] of this.remotePlayers) {
      this.scene.remove(r.visual.group);
      if (r.nameTag) this.scene.remove(r.nameTag);
      r.visual.dispose();
    }
    this.remotePlayers.clear();
  }

  /** Ensure the active driving/menu scene hosts the requested map. */
  loadMap(mapId) {
    const id = MAP_BUILDERS[mapId] ? mapId : 'savanna';
    if (this.map && this.mapId === id) return;
    this._disposeMap();
    this.mapId = id;
    try {
      this.map = MAP_BUILDERS[id](this.scene);
    } catch (err) {
      console.error('[map] build failed', err);
      this.map = null;
      // Last-resort fallback: try the other map once, then surface a non-fatal error
      if (id !== 'savanna') {
        try {
          this.mapId = 'savanna';
          this.map = MAP_BUILDERS.savanna(this.scene);
        } catch (err2) {
          this.map = null;
        }
      }
      if (!this.map) {
        this._noteRuntimeError(err);
        return;
      }
    }
    this.scene.environment = this._getEnv(this.map.envKind || this.mapId);
    this.scene.environmentIntensity = this.map.envIntensity ?? (this.mapId === 'tokyo' ? 1.15 : 0.9);
    this.scene.background = null;
    this.attractT = 0.02;
  }

  /** Record a non-fatal runtime problem (throttled log, visible in the debug pill). */
  _noteRuntimeError(err) {
    this.runtimeErrors++;
    const now = performance.now();
    if (now - this._lastRuntimeErrorAt > 1000) {
      this._lastRuntimeErrorAt = now;
      console.warn('[runtime] non-fatal error', err);
    }
  }

  // =====================================================================
  // MENU ATTRACT MODE
  // =====================================================================

  showMenu({ mapId, carSpec, look }) {
    this.mode = 'menu';
    this.paused = false;
    this.race = null;
    this.onlineMode = false;
    this.menuCarSpec = carSpec;
    this.menuLook = { ...look };
    // Race-only layers (weather particles, stunts) never leak into the menu
    this._disposeStunts();
    this._disposeWeather();
    this.renderer.toneMappingExposure = 1.0;
    this.loadMap(mapId);
    this._ensureAttractCar();
    this._removeRemoteVisuals();
    this.activeRenderPass.camera = this.camera;
    if (this.audio) this.audio.update(0, 0, 0, false, false, false);
  }

  _attractKey(carSpec, look) {
    return `${carSpec.id}|${carSpec.modelStyle}|${look.paint}|${look.finish}|${look.spoiler}|${look.rims}|${look.tires || 'stock'}`;
  }

  _ensureAttractCar(force = false) {
    const spec = this.menuCarSpec;
    if (!spec) return;
    const key = this._attractKey(spec, this.menuLook);
    if (this.attractCar && key === this.attractLookKey && !force) return;
    if (this.attractCar) {
      this.scene.remove(this.attractCar.group);
      this.attractCar.dispose();
    }
    this.attractLookKey = key;
    this.attractCar = new CarVisual(spec.modelStyle, this.menuLook, { headlightsOn: true });
    this.scene.add(this.attractCar.group);
  }

  _updateMenu(dt, time) {
    const map = this.map;
    if (!map || !this.attractCar) return;
    const speed = 21;
    this.attractT = (this.attractT + (speed * dt) / map.length) % 1;
    const t = this.attractT;
    const tan = map.curve.getTangentAt(t).normalize();
    const pos = map.curve.getPointAt(t);
    const yaw = headingFromTangent(tan);
    const car = this.attractCar;
    car.group.position.set(pos.x, pos.y + 0.02, pos.z);
    car.group.rotation.y = yaw;

    // Gentle cornering animation
    const ahead = map.curve.getTangentAt((t + 0.012) % 1).normalize();
    const yawAhead = headingFromTangent(ahead);
    let dy = yawAhead - yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    car.setSteer(clamp(dy * 9, -0.5, 0.5));
    car.update(dt, { speed, roll: clamp(dy * -1.6, -0.06, 0.06), pitch: 0 });

    // Cinematic low tracking camera
    const ang = time * 0.17 + 0.6;
    const radius = 8.4 + Math.sin(time * 0.11) * 1.2;
    const height = 2.0 + Math.sin(time * 0.19) * 0.5;
    const cx = pos.x + Math.cos(ang) * radius + tan.x * 1.8;
    const cz = pos.z + Math.sin(ang) * radius + tan.z * 1.8;
    const camPos = new THREE.Vector3(cx, pos.y + height, cz);
    this.camera.position.lerp(camPos, 1 - Math.exp(-dt * 3.2));
    const look = new THREE.Vector3(pos.x + tan.x * 0.8, pos.y + 0.85, pos.z + tan.z * 0.8);
    this.camera.lookAt(look);
    this.camera.fov = damp(this.camera.fov, 46, 3, dt);
    this.camera.updateProjectionMatrix();
  }

  // =====================================================================
  // GARAGE
  // =====================================================================

  showGarage(carSpec, look) {
    this.mode = 'garage';
    this.paused = false;
    this.race = null;
    this._setGarageCar(carSpec, look);
    if (!this.garageScene.environment) {
      this.garageScene.environment = this._getEnv('garage');
      this.garageScene.environmentIntensity = 0.95;
    }
    // Snap the camera to the active shot so reopening the garage never swoops in from a stale spot
    const shot = GARAGE_SHOTS[this.garageShot] || GARAGE_SHOTS[0];
    this.garageCam.position.set(shot.pos[0], shot.pos[1], shot.pos[2]);
    this.garageCamLook.set(shot.look[0], shot.look[1], shot.look[2]);
    this.garageCam.fov = shot.fov;
    this.garageCam.lookAt(this.garageCamLook);
    this._onResize();
    if (this.audio) this.audio.update(0, 0, 0, false, false, false);
  }

  _setGarageCar(carSpec, look) {
    const key = this._attractKey(carSpec, look);
    if (this.garageCar && this.garageKey === key) return;
    if (this.garageCar) {
      this.garageCarHolder.remove(this.garageCar.group);
      this.garageCar.dispose();
    }
    this.garageKey = key;
    this.garageCar = new CarVisual(carSpec.modelStyle, look, { headlightsOn: true });
    this.garageCarHolder.add(this.garageCar.group);
    this.garageCar.group.position.y = 0.14;
  }

  updateGarageLook(carSpec, look) {
    if (carSpec) {
      this._setGarageCar(carSpec, look);
    }
    if (this.garageCar && look) {
      this.garageCar.setLook(look);
    }
    // keep menu car look fresh as well
    this.menuLook = { ...look };
    if (carSpec) this.menuCarSpec = carSpec;
    if (this.mode === 'menu') this._ensureAttractCar(true);
  }

  setGarageDrag(active) {
    this.garageDragging = active;
  }

  rotateGarage(deltaX) {
    this.garageTargetTurn += deltaX * 0.012;
  }

  /** Quick-swap garage camera angle: 0 = 3/4 Front, 1 = Rear Wing, 2 = Hood/Cabin, 3 = Carbon Detail. */
  setGarageAngle(index) {
    const i = ((Math.round(index) % GARAGE_SHOTS.length) + GARAGE_SHOTS.length) % GARAGE_SHOTS.length;
    this.garageShot = i;
    const shot = GARAGE_SHOTS[i];
    if (shot.yaw !== null) {
      this.garageTargetTurn = nearestAngle(this.garageTargetTurn, shot.yaw);
    }
    return i;
  }

  cycleGarageAngle() {
    return this.setGarageAngle(this.garageShot + 1);
  }

  _updateGarage(dt, time) {
    const shot = GARAGE_SHOTS[this.garageShot] || GARAGE_SHOTS[0];
    if (this.garageCar) {
      if (!this.garageDragging && shot.auto) {
        this.garageTargetTurn += dt * 0.42;
      }
      this.garageTurn = damp(this.garageTurn, this.garageTargetTurn, 6, dt);
      this.garageCarHolder.rotation.y = this.garageTurn;
      this.garageCar.update(dt, { speed: 0, braking: false, boosting: false });
    }
    // Camera glides between quick-swap shots with a subtle breathing drift
    const cam = this.garageCam;
    const k = 1 - Math.exp(-dt * 4.2);
    const breath = Math.sin(time * 0.35) * 0.05;
    cam.position.x += (shot.pos[0] - cam.position.x) * k;
    cam.position.y += (shot.pos[1] + breath - cam.position.y) * k;
    cam.position.z += (shot.pos[2] - cam.position.z) * k;
    this.garageCamLook.x += (shot.look[0] - this.garageCamLook.x) * k;
    this.garageCamLook.y += (shot.look[1] - this.garageCamLook.y) * k;
    this.garageCamLook.z += (shot.look[2] - this.garageCamLook.z) * k;
    cam.lookAt(this.garageCamLook);
    const fov = cam.fov + (shot.fov - cam.fov) * k;
    if (Math.abs(fov - cam.fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  // =====================================================================
  // RACE
  // =====================================================================

  startRace({ mapId, carSpec, look, name = 'Driver', online = false, laps = TOTAL_LAPS, weather = null, countdown = COUNTDOWN_SECONDS, botDifficulty = 'medium' }) {
    this.mode = 'race';
    this.paused = false;
    this.onlineMode = !!online;
    // Weather must be torn down before the map reloads so the authored fog/lights come back clean
    this._disposeWeather();
    this.loadMap(mapId);
    this._disposeStunts();
    this._clearSmoke();
    this.weatherFx = applyWeather(this.scene, this.map, weather || pickWeather());
    // Day/night cycle layered on top of the weather: every race rolls through sunset → night → sunrise
    this.dayCycle = createDayCycle(this.scene, this.map, { weather: this.weatherFx.id });

    // Remove menu car
    if (this.attractCar) {
      this.scene.remove(this.attractCar.group);
      this.attractCar.dispose();
      this.attractCar = null;
      this.attractLookKey = '';
    }

    const map = this.map;
    // Stunts: ramp launches, smashable fences/crates/barricades and the breakable shortcut fork
    this.stunts = buildStunts(this.scene, map, { seed: 1 + Math.floor(Math.random() * 99991) });
    const tireDef = TIRES.find((t) => t.id === (look && look.tires)) || TIRES[0];
    const gripMul = 1 + (tireDef.grip - 1) * 0.9;
    const topMul = tireDef.radius > 1 ? 1.012 : tireDef.radius < 1 ? 1.006 : 1;
    const startT = 0.004;
    const startPos = map.curve.getPointAt(startT);
    const startTan = map.curve.getTangentAt(startT).normalize();
    const yaw0 = headingFromTangent(startTan);

    const car = new CarVisual(carSpec.modelStyle, look, { headlightsOn: true });

    // Player headlights + tail glow: always built, switched on by the day/night cycle once it gets dark
    const nightLights = [];
    for (const side of [-1, 1]) {
      const spot = new THREE.SpotLight(0xdbe8ff, 260, 85, 0.46, 0.6, 1.25);
      spot.position.set(side * 0.62, 0.68, -1.9);
      spot.target.position.set(side * 0.9, -0.4, -30);
      spot.visible = false;
      car.group.add(spot, spot.target);
      nightLights.push(spot);
    }
    // Soft red pool behind the car (kept low so it never paints a blown-out streak on the wet road)
    const tailGlow = new THREE.PointLight(0xff2828, 3.2, 6.5, 2.0);
    tailGlow.position.set(0, 0.85, 2.9);
    tailGlow.visible = false;
    car.group.add(tailGlow);

    this.scene.add(car.group);

    const stats = carSpec.stats;
    const player = {
      car,
      visual: car,
      name,
      style: carSpec.modelStyle,
      look: { ...look },
      heading: yaw0,
      vx: 0,
      vz: 0,
      steer: 0,
      steerInput: 0,
      throttle: 0,
      brake: 0,
      handbrake: false,
      boosting: false,
      nitro: 0.65,
      speed: 0,
      vForward: 0,
      vLateral: 0,
      slip: 0,
      driftAngle: 0,
      drifting: false,
      driftCombo: 0,
      driftScore: 0,
      driftXp: 0,
      lap: 0, // completed laps — only incremented by passing every gate in order, then the line
      sampleIdx: 0,
      prevSampleIdx: 0,
      sampleUnwrapped: startT * map.samples.length, // along-track coordinate in samples (never wraps)
      cpIndex: 0, // gates passed so far in the current lap (0 .. gateCount-1)
      lapBase: 0, // unwrapped coordinate where the current lap started
      missedGate: false,
      wrongWayT: 0,
      offTrackT: 0,
      breachLeft: 0, // seconds left in the barrier-breach grace while off-road
      lastRoad: null, // { x, z, heading, idx } — last on-road pose (return point when the grace runs out)
      health: MAX_HEALTH, // damage points — crashes, scrapes and smashed obstacles eat into this
      maxHealth: MAX_HEALTH,
      wrecked: false, // true once health hits 0 (level restarts from main.js)
      wreckT: 0,
      breakCool: 0, // small cooldown so one impact smashes one object, not a whole stack in a single frame
      prevT: startT,
      raceDist: 0,
      sample: map.samples[Math.round(startT * map.samples.length) % map.samples.length],
      finished: false,
      finishTime: null,
      maxSpeed: (42 + stats.speed * 0.42) * topMul,
      accel: 9.5 + stats.speed * 0.095,
      handling: stats.handling * gripMul,
      driftStat: stats.drift,
      nitroStat: stats.nitro,
      smokeTimer: 0,
      wet: 0,
      crashT: 0, // >0 while recovering from a heavy impact (car spins / steering is wrenched)
      crashSpin: 0,
      crashCool: 0, // cooldown between crash events
      wallCool: 0,
      scrapeT: 0, // rate limit for guardrail scrape sparks
      rippleTimer: 0,
      sprayTimer: 0,
      splashTimer: 0,
      // ---- ramps / air / shortcuts ----
      air: false,
      vy: 0,
      airT: 0,
      airPitch: 0,
      airRoll: 0,
      airXp: 0,
      airBest: 0,
      ramp: null, // { r, s } while riding up a launch ramp
      rampCool: 0,
      susp: 0, // landing suspension compression (decays like a damped spring)
      suspVel: 0,
      onSc: null, // id of the shortcut lane currently under the car
      scIdx: 0, // nearest sample index on the active shortcut lane
      alt: null, // { sc, count, frac, n, a, b } while a shortcut's alternate checkpoint branch is active
      shortcutXp: 0,
      // ---- ordered gate graph state ----
      nextGates: [], // ids of gates that may legitimately be passed next (strict forward only)
      lastGateId: null, // last gate passed → respawn point (main or branch gate)
      lastGateU: 0, // unwrapped main-road coordinate of that gate
      gateLapDone: false, // set for one step when the finish line has just been passed
      laneHold: 0, // corridor hysteresis right after respawning onto a branch gate
      scSPrev: 0, // arc progress on the shortcut lane one step ago
      latMain: 0,
      corridorExcess: -1,
    };
    car.group.position.set(startPos.x, startPos.y + 0.03, startPos.z);
    car.group.rotation.y = yaw0;
    player.lastRoad = { x: startPos.x, z: startPos.z, heading: yaw0, idx: player.sampleIdx };

    // Rivals
    const isOnline = !!online;
    const rivalCount = isOnline ? 2 : 3;
    const botLevel = getBotLevel(botDifficulty);
    const rivals = [];
    const usedNames = new Set([name]);
    for (let i = 0; i < rivalCount; i++) {
      const idx = (i + Math.floor(Math.random() * 3)) % AI_NAMES.length;
      const style = AI_STYLES[(i + 1) % AI_STYLES.length];
      const paint = AI_PAINTS[(i + 2) % AI_PAINTS.length];
      const rv = new CarVisual(style, { paint, finish: 'metallic', spoiler: style === 'rally' || style === 'gt3' ? 'swan' : 'gt', rims: 'stock' }, { headlightsOn: true, noGLB: true });
      this.scene.add(rv.group);
      const r = {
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
      rivals.push(r);
    }

    // Closed ordered gate graph (main gates + one branch per legal shortcut)
    const gateSet = this._buildGates(map);
    this.race = {
      mapId: map.id,
      botLevel,
      laps,
      totalDist: map.length * laps,
      time: 0,
      player,
      rivals,
      nightLights,
      tailGlow,
      _dark: null,
      finishOrder: [],
      finalPos: 1,
      countdown: Math.max(0, countdown | 0),
      counting: countdown > 0,
      countdownT: Math.max(0, countdown),
      countdownShown: -1,
      flexAngle: 0,
      weather: { id: this.weatherFx.id, name: this.weatherFx.name, short: this.weatherFx.short },
      weatherExposure: this.weatherFx.exposure,
      tod: this.dayCycle ? { hour: this.dayCycle.hour, clock: this.dayCycle.clock, label: this.dayCycle.label, dark: this.dayCycle.dark } : null,
      breakables: this.stunts.breakables,
      eventsFired: { half: false, finalLap: false },
      camPos: new THREE.Vector3(),
      camLook: new THREE.Vector3(),
      camMode: this._camMode ?? 0,
      camInit: false,
      shake: 0, // camera shake energy from crashes / hard impacts
      sessionXp: 0,
      sessionCredits: 0,
      gates: gateSet.list,
      gateById: gateSet.byId,
      gateM: gateSet.M,
      gateN: gateSet.N,
      gateCount: gateSet.M, // number of main-road gates (kept for HUD/compat)
      gateBranches: gateSet.branches,
      wrongWay: '', // 'wrong' | 'off' | '' — shown as the HUD route warning
      shortcuts: this.stunts.shortcuts,
      ramps: (map.ramps || []).concat(this.stunts.ramps),
    };
    // Ordered gate state at the start line: next allowed gates are those after MM (M1, plus the
    // first branch gate if a shortcut fork sits right after the line — normally just ['M1']).
    const lineId = `M${gateSet.M}`;
    player.nextGates = gateSet.byId[lineId].nextAllowedGates.slice();
    player.lastGateId = lineId;
    player.lastGateU = 0;
    this._removeRemoteVisuals();
    this.activeRenderPass.camera = this.camera;
  }

  setCameraMode(mode) {
    if (this.race) {
      this.race.camMode = mode % 3;
      this.race.camInit = false;
    }
    this._camMode = mode % 3;
  }

  cycleCamera() {
    this._camMode = ((this._camMode ?? 0) + 1) % 3;
    if (this.race) {
      this.race.camMode = this._camMode;
      this.race.camInit = false;
    }
    return this._camMode;
  }

  // ---------- physics ----------

  _nearestSampleIndex(pos, hint = 0, windowSize = 16) {
    const S = this.map.samples;
    const N = S.length;
    let best = hint;
    let bestD = Infinity;
    if (windowSize >= N) {
      for (let i = 0; i < N; i++) {
        const dx = S[i].pos.x - pos.x;
        const dz = S[i].pos.z - pos.z;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    }
    for (let k = -windowSize; k <= windowSize; k++) {
      const i = ((hint + k) % N + N) % N;
      const dx = S[i].pos.x - pos.x;
      const dz = S[i].pos.z - pos.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    if (bestD > 900) return this._nearestSampleIndex(pos, hint, N);
    return best;
  }

  // ---------- ground sampling (single source of truth for car heights) ----------

  /** Road surface height under (x,z): nearest spline sample, refined along the tangent. */
  _mainSurfaceY(x, z, hint = 0, windowSize = 16) {
    const S = this.map.samples;
    const N = S.length;
    const i = this._nearestSampleIndex({ x, z }, hint, windowSize);
    const a = S[i];
    const along = (x - a.pos.x) * a.tangent.x + (z - a.pos.z) * a.tangent.z;
    let y = a.pos.y;
    if (along > 0) {
      const b = S[(i + 1) % N];
      const seg = (b.pos.x - a.pos.x) * a.tangent.x + (b.pos.z - a.pos.z) * a.tangent.z;
      if (seg > 0.01) y = lerp(a.pos.y, b.pos.y, clamp(along / seg, 0, 1));
    } else if (along < 0) {
      const c = S[(i - 1 + N) % N];
      const seg = (a.pos.x - c.pos.x) * a.tangent.x + (a.pos.z - c.pos.z) * a.tangent.z;
      if (seg > 0.01) y = lerp(a.pos.y, c.pos.y, clamp(-along / seg, 0, 1));
    }
    return { idx: i, y };
  }

  /** Ground height on a shortcut lane (draped on the terrain by planShortcut). */
  _shortcutSurfaceY(sc, x, z, hint = 0) {
    const S = sc.samples;
    const L = S.length;
    let si = clamp(hint | 0, 0, L - 1);
    let bestD = Infinity;
    for (let k = 0; k < L; k++) {
      const q = S[k].pos;
      const ddx = x - q.x;
      const ddz = z - q.z;
      const d = ddx * ddx + ddz * ddz;
      if (d < bestD) { bestD = d; si = k; }
    }
    const a = S[si];
    const along = (x - a.pos.x) * a.tangent.x + (z - a.pos.z) * a.tangent.z;
    let y = a.pos.y;
    if (along > 0 && si < L - 1) {
      const b = S[si + 1];
      const seg = (b.pos.x - a.pos.x) * a.tangent.x + (b.pos.z - a.pos.z) * a.tangent.z;
      if (seg > 0.01) y = lerp(a.pos.y, b.pos.y, clamp(along / seg, 0, 1));
    } else if (along < 0 && si > 0) {
      const c = S[si - 1];
      const seg = (a.pos.x - c.pos.x) * a.tangent.x + (a.pos.z - c.pos.z) * a.tangent.z;
      if (seg > 0.01) y = lerp(a.pos.y, c.pos.y, clamp(-along / seg, 0, 1));
    }
    return y;
  }

  _shortcutById(id) {
    if (!id || !this.race || !this.race.shortcuts) return null;
    for (const sc of this.race.shortcuts) if (sc && sc.id === id) return sc;
    return null;
  }

  /**
   * Exact ground Y for any non-player car (AI rival or remote peer): the road spline directly under
   * (x,z), or the shortcut lane if the car is inside that lane's tube. `rec` caches hint indices.
   */
  _groundForCar(rec, x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
    const cor = this._corridorAt(rec, x, z);
    rec.sampleIdx = cor.mi;
    if (cor.onSc) {
      rec.onSc = cor.onSc.id;
      rec.scIdx = cor.scIdx;
      return this._shortcutSurfaceY(cor.onSc, x, z, cor.scIdx);
    }
    rec.onSc = null;
    return this._mainSurfaceY(x, z, cor.mi, 6).y;
  }

  /** Ground Y a player car should rest on: the shortcut lane when on one, else the road. */
  _playerGroundY(p) {
    const pos = p.car.group.position;
    if (p.onSc) {
      const sc = this._shortcutById(p.onSc);
      if (sc && sc.samples && sc.samples.length > 1) return this._shortcutSurfaceY(sc, pos.x, pos.z, p.scIdx);
    }
    return this._mainSurfaceY(pos.x, pos.z, p.sampleIdx, 14).y;
  }

  /**
   * Which legal corridor is (x,z) in: the main carriageway (barrier to barrier) or one of the
   * shortcut lanes (a tube along the lane centreline, slightly wider than the lane).
   * `excess` = how far outside that corridor the point is (negative = inside). The shortcut can only
   * take over once the car is beyond the main road's barrier line, so hugging the road edge near a
   * fork never counts as being on the shortcut; once on the lane it stays active until the car
   * merges back well inside the road at the exit.
   */
  _corridorAt(p, x, z, prevIdx = null) {
    const map = this.map;
    const S = map.samples;
    const shortcuts = (this.race && this.race.shortcuts) || [];
    const mi = this._nearestSampleIndex({ x, z }, prevIdx == null ? p.sampleIdx : prevIdx, 14);
    const ms = S[mi];
    const latM = (x - ms.pos.x) * ms.right.x + (z - ms.pos.z) * ms.right.z;
    const mainExcess = Math.abs(latM) - map.wallMargin;
    let out = { onSc: null, sc: null, scIdx: 0, scS: 0, scLat: 0, excess: mainExcess, mainExcess, mi, ms, latM };
    const cur = p.onSc;
    for (const sc of shortcuts) {
      if (!sc || !sc.samples || sc.samples.length < 3) continue;
      if (sc.locked) continue; // blocked by its breakable barricade until the player smashes it
      const LS = sc.samples.length;
      const active = cur === sc.id;
      let si = 0;
      let bestD = Infinity;
      const scan = (lo, hi) => {
        for (let k = lo; k <= hi; k++) {
          const q = sc.samples[k].pos;
          const ddx = x - q.x;
          const ddz = z - q.z;
          const d = ddx * ddx + ddz * ddz;
          if (d < bestD) { bestD = d; si = k; }
        }
      };
      if (active) {
        const hint = clamp(p.scIdx | 0, 0, LS - 1);
        scan(Math.max(0, hint - 12), Math.min(LS - 1, hint + 12));
        if (bestD > 900) { bestD = Infinity; scan(0, LS - 1); }
      } else {
        scan(0, LS - 1);
      }
      const ss = sc.samples[si];
      const along = (x - ss.pos.x) * ss.tangent.x + (z - ss.pos.z) * ss.tangent.z;
      const latSc = (x - ss.pos.x) * ss.right.x + (z - ss.pos.z) * ss.right.z;
      const ds = (sc.length || 1) / (LS - 1);
      const scS = clamp(si * ds + along, 0, sc.length || ds * (LS - 1));
      const inSpan = (si > 0 || along >= -1.0) && (si < LS - 1 || along <= 1.0);
      const scExcess = inSpan ? Math.abs(latSc) - (sc.halfWidth + SC_TUBE_PAD) : 1e6;
      // A shortcut is only ever entered from beyond the main barrier line (mainExcess > 0). Once on
      // the lane it stays active while the car is inside the tube and deeper in it than the main
      // corridor (or while `laneHold` is set, right after a respawn onto a branch gate).
      const hold = (p.laneHold || 0) > 0 && active && scExcess < 0;
      // Fork mouth: right at the lane's first few samples the car may peel off the road into the
      // lane through the rail gap while still inside the main carriageway.
      const mouth = si <= 3 && scS <= 12 && mainExcess > -3.4 && Math.abs(latSc) < sc.halfWidth + 0.2;
      const eligible = inSpan && scExcess < 0 && (mainExcess > 0 || hold || mouth || (active && scExcess < out.excess - 0.25));
      if (eligible && (scExcess < out.excess || hold)) {
        out = { onSc: sc, sc, scIdx: si, scS, scLat: latSc, excess: scExcess, mainExcess, mi, ms, latM };
      }
    }
    return out;
  }

  /** Recompute and store the player's active corridor at its current position. */
  _updateCorridor(p) {
    const g = p.car.group.position;
    const sameLane = !!p.onSc;
    const prevS = p.scS || 0;
    const cor = this._corridorAt(p, g.x, g.z);
    // Secret shortcuts stay off the minimap until the car actually drives onto one
    if (cor.onSc && cor.onSc.locked === false && !cor.onSc.revealed) {
      cor.onSc.revealed = true;
      if (this.race && this.race.shortcuts) for (const rsc of this.race.shortcuts) if (rsc && rsc.id === cor.onSc.id) rsc.revealed = true;
      if (this.onEvent) this.onEvent({ type: 'shortcutFound', id: cor.onSc.id, length: cor.onSc.length || 0, saving: cor.onSc.saving || 0 });
    }
    // Arc progress on the lane before this step (used to require gates be crossed from behind)
    p.scSPrev = (cor.onSc && sameLane && cor.onSc.id === p.onSc) ? prevS : (cor.onSc ? cor.scS : 0);
    p.onSc = cor.onSc ? cor.onSc.id : null;
    p.scIdx = cor.onSc ? cor.scIdx : 0;
    p.scS = cor.onSc ? cor.scS : 0;
    p.scLat = cor.onSc ? cor.scLat : 0;
    p.latMain = cor.latM;
    p.corridorExcess = cor.excess;
    // Remember the last legal on-road pose: when a barrier breach runs out its grace window the
    // car is put back exactly here (where it left the road), not at its last checkpoint.
    if (this.race && !p.finished && cor.excess <= 0 && !cor.onSc) {
      p.lastRoad = { x: g.x, z: g.z, heading: p.heading, idx: cor.mi };
    }
    return cor;
  }

  /**
   * Player vertical motion. Ground contact is authoritative: outside an active ramp the car sits on
   * the exact surface under it (road spline or shortcut lane). The only way off the ground is a
   * launch ramp, and every vertical quantity is clamped so nothing can throw the car.
   */
  _updatePlayerVertical(p, race, dt) {
    const g = p.car.group;
    const pos = g.position;
    const groundY = this._playerGroundY(p) + RIDE_H;
    if (p.rampCool > 0) p.rampCool = Math.max(0, p.rampCool - dt);
    if (p.laneHold > 0) p.laneHold = Math.max(0, p.laneHold - dt);
    // Landing suspension: damped spring on the body shell only (never moves the car itself)
    p.suspVel += (-140 * p.susp - 16 * p.suspVel) * dt;
    p.susp = clamp(p.susp + p.suspVel * dt, -0.32, 0.26);

    // ---- Ramp: ride up the deck, launch from the lip with a clamped impulse ----
    if (!p.air && !p.ramp && p.rampCool <= 0 && p.speed > 3) {
      for (const r of race.ramps) {
        if (!r || !(r.slope > 0.02) || !(r.length > 0.5)) continue;
        const dx = pos.x - r.x;
        const dz = pos.z - r.z;
        const s = dx * r.tx + dz * r.tz;
        if (s < -0.4 || s > r.length + 0.4) continue;
        const lat = dx * r.rx + dz * r.rz;
        if (Math.abs(lat) > r.halfWidth + 0.1) continue;
        const vAlong = p.vx * r.tx + p.vz * r.tz;
        if (vAlong < 2.5) continue;
        // Into the deck: follow the ramp axis from its entry point
        p.ramp = { r, s: clamp(s, 0, r.length), lat: clamp(lat, -r.halfWidth + 0.25, r.halfWidth - 0.25) };
        break;
      }
    }
    if (p.ramp && !p.air) {
      const r = p.ramp.r;
      p.ramp.s += (p.vx * r.tx + p.vz * r.tz) * dt;
      // Clamp the car onto the ramp deck while its wheels are on it
      const cx = r.x + r.tx * clamp(p.ramp.s, 0, r.length) + r.rx * p.ramp.lat;
      const cz = r.z + r.tz * clamp(p.ramp.s, 0, r.length) + r.rz * p.ramp.lat;
      const ex = cx - pos.x;
      const ez = cz - pos.z;
      pos.x += ex;
      pos.z += ez;
      pos.y = r.y + clamp(p.ramp.s, 0, r.length) * r.slope + RIDE_H;
      // Steer the nose along the ramp so the launch is straight
      p.heading = Math.atan2(-r.tx, -r.tz);
      if (p.ramp.s >= r.length) {
        // Launch: upward speed comes from the ramp pitch, capped hard at MAX_RISE_VY
        const vAlong = Math.max(0, p.vx * r.tx + p.vz * r.tz);
        const impulse = vAlong * Math.tan(r.slope) * 1.05 + (r.booster ? 1.8 : 0.9);
        p.vy = clamp(impulse, 2.2, MAX_RISE_VY);
        p.air = true;
        p.airT = 0;
        p.airPitch = clamp(r.slope * 0.9, 0, 0.45);
        p.airRoll = 0;
        p.airFromRamp = true;
        p.ramp = null;
        p.rampCool = 0.6;
        if (this.onEvent) this.onEvent({ type: 'ramp', booster: !!r.booster });
      }
    }

    if (p.air) {
      // ---- Airborne: gravity arc, hard-clamped ----
      p.vy = clamp(p.vy - GRAVITY * dt, -24, MAX_RISE_VY);
      pos.y += p.vy * dt;
      p.airT += dt;
      const ceiling = groundY + MAX_AIR_RISE;
      if (pos.y > ceiling) { pos.y = ceiling; if (p.vy > 0) p.vy = 0; }
      const landingY = groundY;
      if (pos.y <= landingY && p.vy <= 0) {
        // ---- Landing ----
        const impact = clamp(-p.vy / 14, 0, 1.3);
        const airT = p.airT;
        pos.y = landingY;
        p.vy = 0;
        p.air = false;
        p.airT = 0;
        p.rampCool = Math.max(p.rampCool, 0.25);
        p.suspVel -= (1.6 + 3.4 * impact);
        if (impact > 0.12) {
          race.shake = Math.max(race.shake, 0.1 + 0.45 * impact);
          this._spawnLandingBurst(pos.x, pos.y, pos.z, impact, p);
        }
        // Clean landing (wheels under the car, not a tail-first slam) → Horizon Pass XP
        const pitchOk = Math.abs(p.airPitch) < 0.42 && Math.abs(p.airRoll) < 0.55;
        if (airT > 0.3 && impact > 0.05 && pitchOk) {
          const xp = Math.round(clamp(10 + airT * 26 + impact * 8, 8, 80));
          p.airXp += xp;
          p.airBest = Math.max(p.airBest, airT);
          if (this.onEvent) this.onEvent({ type: 'air', xp, time: +airT.toFixed(2), clean: true });
        }
        p.airPitch = 0;
        p.airRoll = 0;
      }
    } else if (!p.ramp) {
      // ---- On the ground: exact surface under the car ----
      p.vy = 0;
      const k = 1 - Math.exp(-26 * dt);
      pos.y = pos.y + (groundY - pos.y) * k;
      // Final say: never above the surface by more than a few centimetres while grounded
      if (pos.y > groundY + 0.08) pos.y = groundY + 0.08;
    }

    // ---- Hard safety net: absurd height or tip-over → back onto the last valid gate ----
    const groundNow = this._playerGroundY(p) + RIDE_H;
    const shell = p.car.shell;
    const tilt = shell ? Math.max(Math.abs(shell.rotation.x), Math.abs(shell.rotation.z)) : 0;
    if (pos.y > groundNow + MAX_CAR_RISE || tilt > MAX_TILT || !Number.isFinite(pos.y) || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) {
      this._respawnPlayer(p, race, 'reset');
      return;
    }
    if (!p.air && pos.y > groundNow + MAX_AIR_RISE) pos.y = groundNow + MAX_AIR_RISE;
    return groundNow;
  }

  /** Dust + gravel kick-up where a jump lands (cosmetic only). */
  _spawnLandingBurst(x, y, z, impact, p) {
    try {
      const n = 4 + Math.round(impact * 7);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
        const out = 1.4 + Math.random() * 2.6 * (0.5 + impact);
        _tmpV1.set(x + Math.cos(a) * 0.7, y + 0.15, z + Math.sin(a) * 0.7);
        _tmpV2.set(
          (p ? p.vx * 0.25 : 0) + Math.cos(a) * out,
          0.5 + Math.random() * 1.3 * (0.4 + impact),
          (p ? p.vz * 0.25 : 0) + Math.sin(a) * out,
        );
        this._spawnSmoke(_tmpV1, _tmpV2, {
          color: 0xcbb994, size: 0.5 + Math.random() * 0.4 + impact * 0.3, grow: 2.2 + impact,
          life: 0.45 + Math.random() * 0.3, opacity: 0.42 + 0.2 * impact, gravity: -0.6, drag: 2.4,
        });
      }
    } catch { /* cosmetic only */ }
  }

  /**
   * Lateral half-extent of the car's bounding box along a road sample's right axis for the
   * current heading: a car angled across the road needs more room than one pointing straight.
   */
  _carLateralExtent(p, s) {
    const fx = -Math.sin(p.heading);
    const fz = -Math.cos(p.heading);
    const fr = Math.abs(fx * s.right.x + fz * s.right.z);
    const rr = Math.abs(fz * s.right.x - fx * s.right.z);
    return rr * CAR_HALF_W + fr * CAR_HALF_L;
  }

  /**
   * Solid border resolution at (x, z). Clamps the car's bounding box inside the main corridor
   * (up to three projection passes, so corner wedges are resolved too), reflects the outward
   * velocity (horizontal bounce), applies speed loss, and fires crash / scrape events + sparks.
   * Shortcut lanes are open on both sides and never collide. Writes into `out = {x,z,hit,cor}`.
   */
  _resolveBorderContact(p, race, dtStep, x, z, out) {
    const map = this.map;
    const barrierLat = Number.isFinite(map.barrierLat) ? map.barrierLat : map.wallMargin + CAR_HALF_W;
    const speedBefore = Math.hypot(p.vx, p.vz);
    let cx = x;
    let cz = z;
    let hit = false;
    let firstCor = null;
    let fx = 0;
    let fz = 0;
    let fSign = 0;
    let fVOut = 0;
    let fPen = 0;
    for (let pass = 0; pass < 3; pass++) {
      const cor = this._corridorAt(p, cx, cz);
      if (!firstCor) firstCor = cor;
      if (cor.onSc) break;
      const ext = this._carLateralExtent(p, cor.ms);
      const lim = Math.max(0.35, barrierLat - ext);
      const aLat = Math.abs(cor.latM);
      if (aLat <= lim + 1e-5) break;
      const smp = cor.ms;
      const sign = cor.latM >= 0 ? 1 : -1;
      const pen = aLat - lim;
      cx -= smp.right.x * sign * pen;
      cz -= smp.right.z * sign * pen;
      hit = true;
      firstCor = cor;
      // Outward velocity = how hard the car is driving into the border
      const vOut = p.vx * smp.right.x * sign + p.vz * smp.right.z * sign;
      if (pass === 0) {
        // The first contact defines the impact normal, depth and outward speed
        fx = smp.right.x; fz = smp.right.z; fSign = sign; fVOut = vOut; fPen = pen;
      } else {
        fPen = Math.max(fPen, pen);
      }
      if (vOut > 0) {
        // Restitution: a glancing scrape slides along, a direct hit bounces back off the rail
        const bounce = 1.05 + Math.min(0.4, vOut * 0.03);
        p.vx -= smp.right.x * sign * vOut * bounce;
        p.vz -= smp.right.z * sign * vOut * bounce;
      }
    }
    out.x = cx;
    out.z = cz;
    out.hit = hit;
    out.cor = firstCor;
    if (!hit) return out;

    const hardHit = fVOut > 5.2 && p.wallCool <= 0 && !p.finished;
    const cy = p.car.group.position.y;
    if (hardHit) {
      // ---- CRASH: heavy border impact ----
      const impact = clamp((fVOut - 4) / 13, 0.12, 1);
      // Damage scales with how hard the rail was hit: ~10 for a light knock, ~36 for a square top-speed hit
      this._damagePlayer(p, race, 7 + 29 * impact, 'wall');
      const k = 1 - 0.34 * impact;
      p.vx *= k;
      p.vz *= k;
      // The nose is deflected towards the middle of the road (heading + = left, so hitting the
      // right-hand border kicks the car left and vice versa)
      const vFwd = p.vx * (-Math.sin(p.heading)) + p.vz * (-Math.cos(p.heading));
      p.crashSpin = fSign * (1.2 + 2.9 * impact) * (vFwd >= 0 ? 1 : -1);
      p.crashT = 0.26 + 0.42 * impact;
      p.wallCool = 0.55;
      p.wet = 0;
      race.shake = Math.max(race.shake, 0.35 + 0.85 * impact);
      this._spawnCrashDebris(cx, cy, cz, impact, fx * fSign, fz * fSign);
      if (this.onEvent) this.onEvent({ type: 'crash', cause: 'wall', intensity: impact, side: fSign, x: cx, z: cz });
    } else {
      // Light scrape along the border: scrub speed in proportion to the penetration and throw
      // sparks along the contact line (rate-limited by p.scrapeT so sub-steps never double up).
      const k = 1 - Math.min(0.5, fPen * 0.28 + 0.012 * Math.min(2, dtStep / 0.016));
      p.vx *= k;
      p.vz *= k;
      if (fVOut > 0.6 && speedBefore > 4) {
        p.scrapeT -= dtStep;
        if (p.scrapeT <= 0) {
          p.scrapeT = 0.03;
          this._spawnScrapeSparks(cx, cy, cz, fx * fSign, fz * fSign, fVOut > 2.5, p.vx, p.vz);
        }
      }
      if (p.wallCool <= 0 && speedBefore > 6 && fVOut > 1.4) {
        p.wallCool = 0.28; // rate-limit the scrape sound (and the chip damage below)
        this._damagePlayer(p, race, 2 + 3 * fPen + 0.35 * fVOut, 'scrape');
        if (this.onEvent) this.onEvent({ type: 'wall', intensity: Math.min(1, fPen + fVOut * 0.08) });
      }
    }
    return out;
  }

  /**
   * Integrate the player's horizontal motion for `dt`. Track barriers are breachable for
   * OFF_TRACK_LIMIT seconds (see _updateCheckpoints): hit one and the car simply drives through
   * it, with the on-screen countdown showing how long it has before it is put back on the road.
   */
  _moveWithBorder(p, race, dt) {
    // Barriers are breachable: during the off-road grace window (OFF_TRACK_LIMIT) the car keeps
    // driving wherever it points — across the rail, onto grass, plazas or sand. The track corridor
    // is only used to measure how far outside the road the car is (see _updateCheckpoints).
    const g = p.car.group.position;
    g.x += p.vx * dt;
    g.z += p.vz * dt;
    if (p.wallCool > 0) p.wallCool = Math.max(0, p.wallCool - dt);
  }

  /** Re-clamp the car's bounding box after car-to-car contacts have shoved it sideways. */
  _enforceBorder(p, race, dt) {
    const g = p.car.group.position;
    const res = { x: 0, z: 0, hit: false, cor: null };
    this._resolveBorderContact(p, race, dt, g.x, g.z, res);
    if (res.hit) {
      g.x = res.x;
      g.z = res.z;
    }
  }

  _updatePlayerPhysics(dt, input) {
    const race = this.race;
    const map = this.map;
    const p = race.player;
    const S = map.samples;
    const N = S.length;

    const fwd = new THREE.Vector3(-Math.sin(p.heading), 0, -Math.cos(p.heading));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);

    // Wheels off the ground (airborne or riding a ramp): no drive / brake forces, only momentum
    const noTraction = p.air || !!p.ramp;
    const throttleIn = (p.finished || noTraction) ? 0 : clamp(input.throttle, 0, 1);
    const brakeIn = p.finished ? (noTraction ? 0 : 1) : (noTraction ? 0 : clamp(input.brake, 0, 1));
    const steerIn = p.finished ? 0 : clamp(input.steer, -1, 1);
    const drunk = input.drift && !p.finished;

    p.throttle = throttleIn;
    p.brake = brakeIn;
    p.handbrake = drunk;
    p.steerInput = steerIn;
    p.steer = damp(p.steer, steerIn, 9, dt);

    // Forward / lateral decomposition
    let vF = p.vx * fwd.x + p.vz * fwd.z;
    let vL = p.vx * right.x + p.vz * right.z;

    const speedAbs = Math.hypot(p.vx, p.vz);
    const speedRatio = clamp(Math.abs(vF) / p.maxSpeed, 0, 1.25);

    // Nitro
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
    }
    // Brakes / reverse
    if (brakeIn > 0.01) {
      if (vF > 0.6) {
        vF -= (26 + p.handling * 0.08) * brakeIn * dt;
        if (vF < 0) vF = 0;
      } else if (throttleIn < 0.05) {
        vF -= p.accel * 0.55 * brakeIn * dt;
        vF = Math.max(vF, -13);
      }
    }
    // Rolling drag + engine braking
    const drag = 0.22 + (wantBoost ? 0 : 0.12) + (throttleIn < 0.05 ? 0.38 : 0);
    vF -= vF * drag * dt * (0.35 + speedRatio);
    if (Math.abs(vF) < 0.12 && throttleIn < 0.05 && brakeIn < 0.05) vF *= 0.6;

    // Steering (less lock at high speed)
    const steerLock = lerp(1.0, 0.3, Math.pow(clamp(speedAbs / p.maxSpeed, 0, 1), 0.75));
    const turnRate = (1.45 + p.handling * 0.0115) * steerLock;
    const dirSign = vF >= -0.4 ? 1 : -1;
    const speedTurnFactor = clamp(speedAbs / 4.5, 0, 1);
    let yawDelta = -steerIn * turnRate * speedTurnFactor * dirSign * dt;

    // Drift: looser lateral grip + extra rotation while sliding
    const driftWilling = p.driftStat / 100;
    const gripNormal = 5.4 + p.handling * 0.055;
    const gripDrift = 1.15 + (1 - driftWilling) * 0.55 + 0.25;
    let grip = gripNormal;
    if (drunk && speedAbs > 9) {
      grip = gripDrift;
      yawDelta *= 1.42 + driftWilling * 0.35;
      // kick lateral velocity toward the outside so the tail steps out
      vL -= steerIn * 3.6 * dt * (0.6 + driftWilling);
    }
    // Sliding naturally at high cornering loads
    p.heading += yawDelta;
    // Crash recovery: a heavy hit wrenches the nose around and decays over a few tenths of a second
    if (p.crashT > 0) {
      p.crashT = Math.max(0, p.crashT - dt);
      p.heading += p.crashSpin * dt;
      p.crashSpin *= Math.exp(-3.6 * dt);
      yawDelta *= 0.45;
    }

    // Airborne: yaw authority is tiny, lateral grip disappears; pitch/roll are player-controlled
    if (p.air) {
      yawDelta *= 0.2;
      p.heading += yawDelta;
      vL *= Math.exp(-0.25 * dt);
      const pitchIn = clamp(input.brake - input.throttle, -1, 1);
      p.airPitch = damp(p.airPitch, clamp(pitchIn * 0.42, -0.42, 0.42), 2.4, dt);
      p.airRoll = damp(p.airRoll, clamp(steerIn * 0.5, -0.5, 0.5), 3.2, dt);
    } else {
      // Lateral friction
      vL *= Math.exp(-grip * dt);
    }
    // Power-oversteer assist when flooring a high-drift car mid-corner
    if (throttleIn > 0.8 && speedRatio > 0.35 && Math.abs(steerIn) > 0.45 && !drunk && p.driftStat > 82) {
      vL -= steerIn * 1.3 * dt;
    }

    // Rebuild world velocity from the *new* heading for a nimble arcade feel
    const fwd2 = new THREE.Vector3(-Math.sin(p.heading), 0, -Math.cos(p.heading));
    const right2 = new THREE.Vector3(-fwd2.z, 0, fwd2.x);
    p.vx = fwd2.x * vF + right2.x * vL;
    p.vz = fwd2.z * vF + right2.z * vL;

    // Horizontal move. Barriers are breachable for up to OFF_TRACK_LIMIT seconds: crossing one
    // starts the off-road countdown, and the car is returned to where it left the road if the
    // countdown runs out (see _updateCheckpoints / _returnToRoad).
    this._moveWithBorder(p, race, dt);

    // Car-to-car contact with AI rivals and online racers (horizontal impulse only, never vertical)
    this._resolveCarContacts(dt, p, race);
    // Re-evaluate the corridor at the post-contact position, then integrate vertical motion.
    // (_updatePlayerVertical sets the exact ground height, the ramp arc or the clamped air arc,
    //  and respawns the car if it ever ends up absurdly high or tipped over.)
    p.sampleIdx = this._nearestSampleIndex(p.car.group.position, p.sampleIdx, 6);
    p.sample = S[p.sampleIdx];
    this._updateCorridor(p);
    this._updatePlayerVertical(p, race, dt);
    p.car.group.rotation.y = p.heading;

    // Slip & drift detection
    const vFnow = p.vx * fwd2.x + p.vz * fwd2.z;
    const vLnow = p.vx * right2.x + p.vz * right2.z;
    p.vForward = vFnow;
    p.vLateral = vLnow;
    p.speed = Math.hypot(p.vx, p.vz);
    p.slip = Math.atan2(vLnow, Math.abs(vFnow) + 0.6);
    const absSlip = Math.abs(p.slip);
    p.driftAngle = absSlip * 57.2958;
    const isDrifting = absSlip > 0.16 && p.speed > 9;
    if (isDrifting) {
      p.driftCombo += dt * (0.6 + absSlip * 2.0) * (p.speed / p.maxSpeed + 0.35);
      const pts = absSlip * p.speed * dt * 11;
      p.driftScore += pts;
      p.driftXp += pts;
    } else if (p.driftCombo > 0) {
      // bank the combo
      p.driftCombo = Math.max(0, p.driftCombo - dt * 2.4);
      if (p.driftCombo < 0.02) p.driftScore = 0;
    }
    p.drifting = isDrifting;

    // ---------- puddles: tyre contact test → spray, ripples, splash sound, wet chassis ----------
    p.wet = Math.max(0, (p.wet || 0) - dt * 0.4);
    const puddles = map.puddles;
    if (puddles && puddles.count && p.speed > 1.2) {
      const cs = p.car.spec || {};
      const halfTrack = (cs.width || 1.9) / 2 - 0.08;
      const zF = -(cs.axleF ?? 1.4);
      const zR = -(cs.axleR ?? -1.4);
      p.car.group.updateWorldMatrix(true, false);
      const mw = p.car.group.matrixWorld;
      let inPuddle = false;
      let anyTyre = false;
      p._puddleTyreHits = p._puddleTyreHits || [false, false, false, false];
      for (let wi = 0; wi < 4; wi++) {
        const wx = wi % 2 === 0 ? -halfTrack : halfTrack;
        const wz = wi < 2 ? zF : zR;
        _tmpV1.set(wx, 0, wz).applyMatrix4(mw);
        const hit = puddles.check(_tmpV1.x, _tmpV1.z) >= 0;
        p._puddleTyreHits[wi] = hit;
        if (hit) { inPuddle = true; anyTyre = true; }
      }
      if (inPuddle) {
        p.wet = 1;
        // Expanding ripple rings where the tyres cut the water
        p.rippleTimer -= dt;
        if (p.rippleTimer <= 0) {
          p.rippleTimer = 0.085;
          const ripScale = clamp(0.45 + p.speed * 0.03, 0.45, 1.7);
          for (let wi = 0; wi < 4; wi++) {
            if (!p._puddleTyreHits[wi]) continue;
            const wx = wi % 2 === 0 ? -halfTrack : halfTrack;
            const wz = wi < 2 ? zF : zR;
            _tmpV1.set(wx, 0.02, wz).applyMatrix4(mw);
            puddles.spawnRipple(_tmpV1.x, _tmpV1.y, _tmpV1.z, ripScale, 0.75, 0.5 + Math.min(0.3, p.speed * 0.006));
          }
        }
        // 3D spray / mist shooting outward + backward from the tyres, scaled by speed
        p.sprayTimer -= dt;
        if (p.speed > 3.5 && p.sprayTimer <= 0) {
          const ratio = clamp(p.speed / p.maxSpeed, 0, 1);
          p.sprayTimer = 0.05 - ratio * 0.026; // 0.05 s at low speed → ~0.024 s flat out
          const drops = 1 + Math.round(ratio * 2.4);
          for (let d = 0; d < drops; d++) {
            const wi = Math.floor(Math.random() * 4);
            const wx = wi % 2 === 0 ? -halfTrack : halfTrack;
            const wz = wi < 2 ? zF : zR;
            const sideSign = wi % 2 === 0 ? -1 : 1;
            _tmpV1.set(wx, 0.07, wz).applyMatrix4(mw);
            // Backward (against travel) + outward from the wheel + a little forward spin-up mist
            const back = 0.26 + Math.random() * 0.24;
            const out = sideSign * (1.0 + Math.random() * 2.2 + ratio * 2.6);
            const fwdJit = (Math.random() - 0.5) * 2.2;
            _tmpV2.set(
              -p.vx * back + right2.x * out + fwd2.x * fwdJit,
              1.2 + Math.random() * 2.2 + ratio * 3.6,
              -p.vz * back + right2.z * out + fwd2.z * fwdJit,
            );
            this._spawnSmoke(_tmpV1, _tmpV2, {
              color: map.isNight ? 0xb9dcff : 0xeaf4ff,
              size: 0.3 + Math.random() * 0.26 + ratio * 0.32,
              grow: 1.35 + ratio * 1.8,
              life: 0.4 + Math.random() * 0.28,
              opacity: 0.5 + ratio * 0.2,
              gravity: 6.8,
              drag: 1.1,
            });
          }
        }
        // Wet splash / hiss (rate-limited so a long puddle is one continuous "whoosh", not a machine gun)
        p.splashTimer -= dt;
        if (p.speed > 4 && p.splashTimer <= 0) {
          p.splashTimer = 0.3;
          if (this.onEvent) this.onEvent({ type: 'puddle', intensity: clamp(0.3 + p.speed / p.maxSpeed, 0.3, 1) });
        }
      }
      // Reveal the wet sheen immediately when driving into water (otherwise it eases in via car.update)
      if (anyTyre) p.wet = 1;
    }

    // Wheel visuals + body lean
    p.car.setSteer(p.steer * 0.52);
    p.car.setWetness(clamp(p.wet, 0, 1));
    let roll = clamp(-steerIn * speedRatio * 0.075 + clamp(vLnow * 0.012, -0.06, 0.06), -0.1, 0.1);
    let pitch = clamp((brakeIn * 0.035 - throttleIn * 0.018 * (1 - speedRatio * 0.6)), -0.035, 0.045) + clamp(p.susp * 0.24, -0.06, 0.05);
    if (p.air) {
      // In the air the body follows the player's pitch/roll input (capped well below the tip-over limit)
      roll = clamp(p.airRoll, -0.5, 0.5);
      pitch = clamp(p.airPitch, -0.45, 0.45);
    } else if (p.ramp) {
      roll = 0;
      pitch = clamp(p.ramp.r.slope * 0.6, 0, 0.42);
    }
    roll = clamp(roll, -0.55, 0.55);
    pitch = clamp(pitch, -0.5, 0.5);
    p.car.update(dt, {
      speed: vFnow,
      braking: brakeIn > 0.1 || drunk,
      handbrake: drunk,
      boosting: wantBoost,
      roll,
      pitch,
    });

    // Drift smoke / wet spray — layered, rotated, wind-drifted puffs behind the rear tyres
    if ((isDrifting || (drunk && p.speed > 8)) && p.car.group.position.y !== undefined) {
      p.smokeTimer -= dt;
      if (p.smokeTimer <= 0) {
        p.smokeTimer = 0.034;
        const wpos = [new THREE.Vector3(), new THREE.Vector3()];
        p.car.getWheelWorldPositions(wpos[0], wpos[1]);
        const slipK = clamp(absSlip / 0.55, 0, 1.4);
        const wetK = p.wet > 0.5 ? 1 : 0;
        for (const wp of wpos) {
          // Core plume (dense, stays low then lifts)
          _tmpV2.set(-p.vx * 0.17 + (Math.random() - 0.5) * 1.5, 0.7 + Math.random() * 0.9, -p.vz * 0.17 + (Math.random() - 0.5) * 1.5);
          this._spawnSmoke(wp, _tmpV2, map.isNight
            ? { color: 0xaebdd4, size: 0.62, grow: 2.3 + slipK * 0.5, life: 0.72 + Math.random() * 0.2, opacity: 0.32, wind: 1.1, swirl: 0.8 }
            : { color: wetK ? 0xdfe6ea : 0xe6dcc6, size: 0.8 + Math.random() * 0.25, grow: 3.0 + slipK * 0.7, life: 1.0 + Math.random() * 0.3, opacity: 0.42, wind: 1.3, swirl: 1.0 });
          // Top billow layer (larger, fainter, drifts further downwind)
          if (Math.random() < 0.55) {
            _tmpV2.set(-p.vx * 0.09 + (Math.random() - 0.5) * 2.2, 1.2 + Math.random() * 1.1, -p.vz * 0.09 + (Math.random() - 0.5) * 2.2);
            this._spawnSmoke(wp, _tmpV2, map.isNight
              ? { color: 0x93a3bd, size: 0.9, grow: 3.2, life: 1.15, opacity: 0.2, gravity: -0.5, drag: 1.2, wind: 2.1, swirl: 1.5, fadePow: 1.8 }
              : { color: wetK ? 0xeef3f5 : 0xf1e7d2, size: 1.0 + Math.random() * 0.35, grow: 4.0, life: 1.45, opacity: 0.24, gravity: -0.55, drag: 1.15, wind: 2.0, swirl: 1.6, fadePow: 1.9 });
          }
        }
      }
    }

    // ---------- off-road / shortcut dust kick-up + exhaust haze ----------
    // Dustiness per surface: dirt, gravel, sand and dry shoulders throw dust; wet city asphalt barely.
    try {
      const DUST = {
        savanna: [0xe8d4a8, 0xb89766, 1.0],
        forest: [0xcbb999, 0x8a775c, 0.85],
        town: [0xd8ccb6, 0xa2957f, 0.5],
        coast: [0xe6d7b6, 0xbfa983, 0.85],
        tokyo: [0x9aa3b6, 0x5f6778, 0.14],
      };
      const dset = DUST[map.id] || DUST.savanna;
      const dustK = (map.dustiness ?? dset[2]) * (map.isNight && map.id === 'tokyo' ? 0.5 : 1);
      const offCarriage = p.corridorExcess > 0.03 || !!p.onSc || (p.onSc === null && !!p.alt);
      const airC = p.air || p.ramp;
      if (!airC && p.speed > 5.5 && dustK > 0.05) {
        p.dustTimer = (p.dustTimer ?? 0) - dt;
        if (p.dustTimer <= 0) {
          const speedK = clamp((p.speed - 5.5) / 26, 0, 1.3);
          const slipBoost = 1 + clamp(absSlip * 2.2, 0, 1.8);
          // Off-road: continuous rooster tails that grow with speed and slide. On tarmac: only when sliding hard.
          const emit = (offCarriage ? 1 : 0) * speedK * slipBoost + (absSlip > 0.24 && p.speed > 11 ? (absSlip - 0.24) * 2.4 : 0);
          if (emit > 0.08) {
            p.dustTimer = clamp(0.075 / (0.45 + emit), 0.022, 0.085);
            const darkness = offCarriage ? clamp(0.35 + speedK * 0.5 + absSlip * 0.5, 0, 1) : 0.15;
            const col = new THREE.Color(dset[0]).lerp(new THREE.Color(dset[1]), darkness).getHex();
            const wpos = [new THREE.Vector3(), new THREE.Vector3()];
            p.car.getWheelWorldPositions(wpos[0], wpos[1]);
            // Rear tyres (the front pair only dusts during heavy slides on loose ground)
            for (let wi = 0; wi < 2; wi++) {
              const wp = wpos[wi];
              const sideSign = wi === 0 ? -1 : 1;
              // Layer 1: dense dark kick-up hugging the ground right behind the tyre
              _tmpV1.set(wp.x + right2.x * sideSign * -0.1 + (Math.random() - 0.5) * 0.25, wp.y + 0.12 + Math.random() * 0.15, wp.z + right2.z * sideSign * -0.1 + (Math.random() - 0.5) * 0.25);
              _tmpV2.set(
                -p.vx * (0.12 + Math.random() * 0.12) + right2.x * sideSign * (0.5 + Math.random() * 1.2) + (Math.random() - 0.5) * 1.2,
                0.7 + Math.random() * 1.1 + speedK * 0.8,
                -p.vz * (0.12 + Math.random() * 0.12) + right2.z * sideSign * (0.5 + Math.random() * 1.2) + (Math.random() - 0.5) * 1.2,
              );
              this._spawnSmoke(_tmpV1, _tmpV2, {
                color: col,
                size: (0.34 + Math.random() * 0.22) * (0.8 + speedK * 0.6),
                grow: 1.5 + speedK * 1.5 + absSlip * 0.8,
                life: 0.55 + Math.random() * 0.35,
                opacity: clamp(0.26 + 0.3 * emit, 0.2, 0.62) * (0.65 + dustK * 0.35),
                gravity: -0.22,
                drag: 2.1,
                wind: 1.1 + speedK * 0.6,
                swirl: 1.1,
                fadePow: 1.5,
              });
              // Layer 2: tall translucent billow that hangs, spreads and drifts with the breeze
              if (Math.random() < clamp(0.35 + emit * 0.55, 0, 0.95)) {
                _tmpV1.set(wp.x - p.vx * 0.05, wp.y + 0.45 + Math.random() * 0.35, wp.z - p.vz * 0.05);
                _tmpV2.set(
                  -p.vx * 0.06 + (Math.random() - 0.5) * 1.8,
                  1.0 + Math.random() * 1.4 + speedK * 0.9,
                  -p.vz * 0.06 + (Math.random() - 0.5) * 1.8,
                );
                this._spawnSmoke(_tmpV1, _tmpV2, {
                  color: new THREE.Color(col).lerp(new THREE.Color(0xf4ecdc), 0.35).getHex(),
                  size: (0.62 + Math.random() * 0.4) * (0.8 + speedK * 0.65),
                  grow: 2.9 + speedK * 1.8 + absSlip * 1.2,
                  life: 1.15 + Math.random() * 0.55,
                  opacity: clamp(0.17 + 0.16 * emit, 0.1, 0.34) * (0.6 + dustK * 0.4),
                  gravity: -0.42,
                  drag: 1.3,
                  wind: 1.9 + speedK * 0.9,
                  swirl: 1.7,
                  fadePow: 1.9,
                });
              }
            }
          } else {
            p.dustTimer = 0.06;
          }
        }
      }
      // Subtle exhaust / heat haze: tiny warm wisps rising from the tailpipes while driving
      p.exhaustTimer = (p.exhaustTimer ?? 0) - dt;
      if (!airC && p.speed > 3 && p.exhaustTimer <= 0) {
        p.exhaustTimer = p.boosting ? 0.045 : 0.085;
        const fwdX = -Math.sin(p.heading);
        const fwdZ = -Math.cos(p.heading);
        const bx = p.car.group.position.x - fwdX * 2.05;
        const bz = p.car.group.position.z - fwdZ * 2.05;
        const by = p.car.group.position.y + 0.34;
        _tmpV1.set(bx + right2.x * (Math.random() - 0.5) * 0.7, by, bz + right2.z * (Math.random() - 0.5) * 0.7);
        _tmpV2.set(
          -p.vx * 0.1 + right2.x * (Math.random() - 0.5) * 0.5,
          0.35 + Math.random() * 0.45 + (p.boosting ? 0.4 : 0),
          -p.vz * 0.1 + right2.z * (Math.random() - 0.5) * 0.5,
        );
        this._spawnSmoke(_tmpV1, _tmpV2, {
          color: map.isNight ? 0x8b96ad : 0xd9d4cb,
          size: 0.16 + Math.random() * 0.08,
          grow: 0.62 + (p.boosting ? 0.4 : 0),
          life: 0.45 + Math.random() * 0.25,
          opacity: p.boosting ? 0.2 : 0.11,
          gravity: -0.55,
          drag: 2.4,
          wind: 0.8,
          swirl: 0.35,
          fadePow: 2.0,
        });
      }
    } catch { /* dust is cosmetic only — never break physics for it */ }

    // Progress / laps — strictly checkpoint-gated (no shortcuts, no raw-distance progress)
    this._updateCheckpoints(p, race, dt);
  }

  /**
   * Closed, ordered gate graph for a race. Every gate carries an explicit `branchId` and
   * `nextAllowedGates` list; the union of all gates is the closed set of checkpoints for a lap.
   *
   * - Main-road gates  M1..MM  (branchId 'main'), u = k*N/M in samples; MM is the start/finish line.
   *   Main chain: M1 → M2 → … → MM → M1.
   * - Each legal shortcut adds its own branch (branchId = shortcut id): alt gates A1..Aq along the
   *   lane, chained A1 → A2 → … → Aq → Mb, where Mb is the first main gate after the lane rejoins.
   *   The main gate just before the fork, M(a-1), gets the branch entry appended: [Ma, A1].
   *   a = first main gate after the lane's fork, b = first main gate after it rejoins; a branch is
   *   only installed when it bypasses at least one main gate (b > a) and its lane does not wrap
   *   around the start line (idx1 < N).
   * A player may only ever pass a gate that is in `nextAllowedGates` of the last gate passed, so the
   * main gates bypassed by a shortcut can never be collected out of order, and a shortcut can never
   * be entered halfway. Shortcut windows are kept disjoint so only one branch is ever open at a time.
   *
   * @returns {{ list: object[], byId: object, M: number, N: number, branches: object[] }}
   */
  _buildGates(map) {
    const N = map.samples.length;
    const M = clamp(Math.round(map.length / 20), 8, 80);
    const radius = map.halfWidth + 5.5; // full road width plus a little shoulder tolerance
    const list = [];
    const byId = {};
    for (let k = 1; k <= M; k++) {
      const u = (k * N) / M;
      const idx = ((Math.round(u) % N) + N) % N;
      const s = map.samples[idx];
      const g = {
        id: `M${k}`, num: k, kind: 'main', branchId: 'main',
        u, idx, uEq: u, x: s.pos.x, z: s.pos.z, tx: s.tangent.x, tz: s.tangent.z, radius,
        nextAllowedGates: [],
      };
      list.push(g);
      byId[g.id] = g;
    }
    for (let i = 0; i < M; i++) list[i].nextAllowedGates.push(list[(i + 1) % M].id);

    const branches = [];
    const usedWindows = [];
    for (const sc of (map.shortcuts || [])) {
      if (!sc || !sc.id || !sc.gates || !sc.gates.length || !sc.samples || sc.samples.length < 3) continue;
      if (byId[sc.id] || String(sc.id).startsWith('M')) continue; // ids must not collide with main gates
      const idx0 = sc.idx0 | 0;
      const idx1 = sc.idx1 | 0;
      if (!(idx1 > idx0) || idx1 >= N || idx1 - idx0 < 2) continue; // non-wrapping window only
      if (usedWindows.some(([w0, w1]) => idx0 < w1 && w0 < idx1)) continue; // keep branch windows disjoint
      // First main gate strictly beyond a sample coordinate (gate planes at u = k*N/M)
      const firstGateAfter = (coord) => clamp(Math.floor((coord * M) / N + 1e-9) + 1, 1, M);
      const a = firstGateAfter(idx0);
      const b = firstGateAfter(idx1);
      if (!(b > a)) continue; // must bypass at least one main gate to be a real branch
      const scLen = sc.length || sc.samples[sc.samples.length - 1].dist || 1;
      const altGates = [];
      sc.gates.forEach((gg, j) => {
        const frac = clamp(gg.s / scLen, 0, 1);
        const ag = {
          id: `${sc.id}:A${j + 1}`, kind: 'alt', branchId: sc.id, sc,
          index: j, s: gg.s, frac,
          uEq: idx0 + frac * (idx1 - idx0), // equivalent main-road sample coordinate (progress only)
          x: gg.x, z: gg.z, tx: gg.tx, tz: gg.tz, radius: gg.radius,
          sampleIdx: gg.sampleIdx, nextAllowedGates: [],
        };
        altGates.push(ag);
        byId[ag.id] = ag;
        list.push(ag);
      });
      for (let j = 0; j < altGates.length; j++) {
        altGates[j].nextAllowedGates.push(j + 1 < altGates.length ? altGates[j + 1].id : `M${b}`);
      }
      const pre = list[(a - 2 + M) % M]; // M(a-1); gate MM when the fork is right after the start line
      if (!pre.nextAllowedGates.includes(altGates[0].id)) pre.nextAllowedGates.push(altGates[0].id);
      usedWindows.push([idx0, idx1]);
      branches.push({ id: sc.id, a, b, preId: pre.id, altIds: altGates.map((g) => g.id), altGates, mainBypass: b - a });
    }
    return { list, byId, M, N, branches };
  }

  /** Record a legitimately passed gate and move the player to the gate's allowed successors. */
  _passGate(p, race, gate) {
    const byId = race.gateById;
    const prevId = p.lastGateId;
    p.lastGateId = gate.id;
    p.nextGates = gate.nextAllowedGates.slice();
    if (gate.kind === 'alt') {
      // Branch progress: fraction of the shortcut's arc collected inside its window
      const sc = gate.sc;
      const nAlt = sc.gates.length;
      const prevAltCount = (p.alt && p.alt.sc === gate.branchId) ? p.alt.count : 0;
      p.alt = { sc: gate.branchId, count: Math.max(prevAltCount, gate.index + 1), frac: gate.frac, n: nAlt, a: null, b: null };
      const br = (race.gateBranches || []).find((x) => x.id === gate.branchId);
      if (br) { p.alt.a = br.a; p.alt.b = br.b; }
      p.cpIndex = clamp(p.cpIndex + 1, 0, race.gateM);
      p.missedGate = false;
      // Carry the last-gate respawn point with the car on the lane
      p.lastGateU = p.lapBase + gate.uEq;
      return;
    }
    // Main gate
    const isLine = gate.num === race.gateM;
    if (isLine) {
      // Every gate collected and the line crossed → this lap finally counts
      p.cpIndex = 0;
      p.alt = null;
      p.lap += 1;
      p.lapBase += race.gateN;
      p.lastGateU = p.lapBase; // the line just crossed = coordinate 0 of the new lap
      p.gateLapDone = true;
      return;
    }
    p.alt = null;
    p.lastGateU = p.lapBase + gate.u;
    p.cpIndex = clamp(p.cpIndex + 1, 0, race.gateM);
    p.missedGate = false;
  }

  /**
   * Strict ordered checkpoint enforcement across the closed gate graph.
   * - Forward progress + raceDist advance ONLY by passing an allowed next gate (alt gates only while
   *   inside that shortcut's lane, main gates only by crossing their plane inside the gate radius).
   * - A gate whose plane is crossed outside its radius is "missed": no skipping ahead, strong drag,
   *   and after OFF_TRACK_LIMIT seconds outside the road + shortcut corridor → respawn at the last
   *   valid gate facing forward.
   */
  _updateCheckpoints(p, race, dt) {
    const map = this.map;
    const S = map.samples;
    const N = S.length;
    const M = race.gateM;
    const byId = race.gateById;
    const px = p.car.group.position.x;
    const pz = p.car.group.position.z;
    const smp = p.sample;

    // Unwrapped along-track coordinate: accumulate the (wrap-corrected) sample step
    let dIdx = p.sampleIdx - p.prevSampleIdx;
    if (dIdx > N / 2) dIdx -= N;
    else if (dIdx < -N / 2) dIdx += N;
    p.sampleUnwrapped += dIdx;
    p.prevSampleIdx = p.sampleIdx;
    p.progressT = (((p.sampleUnwrapped / N) % 1) + 1) % 1;

    // Keep the unwrapped coordinate inside a sane window around the current lap
    const lapEnd = p.lapBase + N;
    if (p.sampleUnwrapped < p.lapBase - N * 0.5) p.lapBase -= N;
    else if (p.sampleUnwrapped > lapEnd + N * 0.12) p.sampleUnwrapped = lapEnd - 0.5;

    // ---- 0. Corridor check: on the road, or inside a legal shortcut lane, or off-track ----
    // (p.onSc / p.corridorExcess were refreshed from the post-contact position this step)
    const excess = p.corridorExcess ?? -1;
    const offCorridor = !p.finished && excess > 0;

    // ---- 1. Shortcut branch gates: collect in order, only while actually inside the lane ----
    let missed = false;
    let lapDone = false;
    let guard = 0;
    if (!p.finished) {
      while (guard++ < 6) {
        const ids = p.nextGates;
        let altGate = null;
        for (const id of ids) { const g = byId[id]; if (g && g.kind === 'alt') { altGate = g; break; } }
        if (!altGate) break;
        if (p.onSc === altGate.branchId) {
          // Inside the lane: pass once the car's arc progress crosses the gate position, as long as
          // it was just behind it on the previous step (entering the lane near the exit never counts)
          if (p.scS >= altGate.s - 0.05 && p.scSPrev <= altGate.s + 1.5) {
            this._passGate(p, race, altGate);
            continue;
          }
          if (p.scS > altGate.s + 2.5) { missed = true; } // skipped while inside the lane (should not happen)
          break;
        }
        // Not in the lane: the branch can still be taken only before the fork is passed on the main road
        // (handled below when the main gate is next). If the branch is the ONLY option (already
        // committed to the lane) and the car has moved past the gate's equivalent coordinate, it's a cut.
        const hasMain = ids.some((id) => { const g = byId[id]; return g && g.kind === 'main'; });
        if (!hasMain) {
          const uEq = p.lapBase + altGate.uEq;
          if (p.sampleUnwrapped > uEq + 2.0 && p.sampleUnwrapped < uEq + N * 0.45) missed = true;
        }
        break;
      }
    }

    // ---- 2. Main-road gates: only the immediate next allowed main gate, strict plane + radius ----
    guard = 0;
    while (!p.finished && !missed && guard++ < 4) {
      const ids = p.nextGates;
      let mainGate = null;
      for (const id of ids) { const g = byId[id]; if (g && g.kind === 'main') { mainGate = g; break; } }
      if (!mainGate) break;
      const gu = p.lapBase + mainGate.u;
      if (p.sampleUnwrapped < gu) break; // the gate plane is still ahead
      if (p.onSc) {
        // Inside a shortcut lane: the fork gate (while its branch is still an option) and every main
        // gate the branch bypasses (between its fork and rejoin) are neither passable nor "missed" —
        // the branch gates take over until the rejoin gate Mb.
        const altOpen = ids.some((id) => { const g = byId[id]; return g && g.kind === 'alt' && g.branchId === p.onSc; });
        const sc = this._shortcutById(p.onSc);
        const uRel = mainGate.u;
        if (altOpen || (sc && uRel > sc.idx0 + 0.5 && uRel < sc.idx1 - 0.5)) break;
      }
      const d = Math.hypot(px - mainGate.x, pz - mainGate.z);
      if (d <= mainGate.radius) {
        this._passGate(p, race, mainGate);
        if (p.gateLapDone) {
          p.gateLapDone = false;
          lapDone = true;
          if (p.lap >= race.laps) break;
        }
        continue;
      }
      // Crossed the gate plane outside its radius (cut across grass / plaza / sidewalk): missed.
      // The gate stays next — it can never be skipped or collected from the wrong side.
      missed = true;
    }
    p.missedGate = missed && !p.finished;

    // ---- 3. Progress = whole laps + gates collected on the active path (never raw distance) ----
    if (p.finished) {
      p.raceDist = race.totalDist;
    } else {
      let inLap = p.cpIndex;
      if (p.alt && p.alt.a != null && p.alt.n > 0) {
        // While on a shortcut branch, count the gate as passed fractionally between its two main
        // gates so race positions move smoothly instead of jumping a whole gate at the lane's end.
        // Fork gate M(a-1) is passed, Mb is still ahead: count runs (a-1) → (b-1) across the branch.
        const gCount = clamp(p.alt.count, 0, p.alt.n);
        inLap = (p.alt.a - 1) + ((p.alt.b - p.alt.a) * gCount) / p.alt.n;
      }
      p.raceDist = (p.lap + clamp(inLap, 0, M) / M) * map.length;
    }

    if (lapDone) {
      if (p.lap >= race.laps) {
        if (!p.finished) {
          p.finished = true;
          p.finishTime = race.time;
          race.wrongWay = '';
          this._finishPlayer();
        }
      } else if (p.lap >= 1 && !race.eventsFired.half) {
        race.eventsFired.half = true;
        if (race.laps > 1 && this.onEvent) this.onEvent({ type: 'finalLap' });
      }
    }

    // ---- 4. Wrong-way / barrier-breach grace / off-track detection ----
    const along = smp ? p.vx * smp.tangent.x + p.vz * smp.tangent.z : 0;
    const goingWrong = !p.finished && along < -2.5;
    p.wrongWayT = goingWrong ? p.wrongWayT + dt : Math.max(0, p.wrongWayT - dt * 2.5);
    // Off-road = beyond the barrier line (or off a shortcut lane). The barrier is breachable for
    // OFF_TRACK_LIMIT seconds: steer back onto the road and the countdown resets to zero at once;
    // still off-road when it runs out → the car is put back where it last was on the road.
    const offRoad = offCorridor && !p.finished;
    const offNow = offRoad || p.missedGate; // cutting past a required gate is handled separately
    p.offTrackT = offNow ? p.offTrackT + dt : 0;
    p.breachLeft = offRoad ? Math.max(0, OFF_TRACK_LIMIT - p.offTrackT) : 0;

    let warn = '';
    if (!p.finished) {
      if (offNow) warn = 'off';
      else if (p.wrongWayT > 0.6) warn = 'wrong';
    }
    race.wrongWay = warn;
    race.offRoadLeft = p.breachLeft;

    if (!p.finished) {
      // Light drag on grass, plazas and pavements during the grace window: clearly slower than the
      // road, yet gentle enough that you can always steer back before the countdown runs out.
      if (offRoad) {
        const k = Math.exp(-0.85 * dt);
        p.vx *= k;
        p.vz *= k;
      }
      if (p.offTrackT > OFF_TRACK_LIMIT) {
        // Grace over: back where the car left the road — or back to the last gate if one was cut
        if (p.missedGate) this._respawnPlayer(p, race, 'gate');
        else this._returnToRoad(p, race);
      } else if (p.wrongWayT > 1.5) {
        // Wrong way: slow down, and if the driver keeps going backwards, put them back on track
        const k = Math.exp(-1.2 * dt);
        p.vx *= k;
        p.vz *= k;
        if (p.wrongWayT > 4.5) this._respawnPlayer(p, race, 'wrong');
      }
    }
  }

  /**
   * Barrier-breach grace ran out while the car is still off the road: put it back exactly where it
   * last was on the road (where it crossed the barrier), facing the way it was facing, with all
   * motion cleared. Pulled slightly inside the carriageway so it never lands on the rail itself.
   */
  _returnToRoad(p, race) {
    const map = this.map;
    const S = map.samples;
    const N = S.length;
    const lr = p.lastRoad;
    if (!lr || !Number.isFinite(lr.x) || !Number.isFinite(lr.z)) {
      this._respawnPlayer(p, race, 'off');
      return;
    }
    const idx = clamp(lr.idx | 0, 0, N - 1);
    const ms = S[idx];
    let lat = (lr.x - ms.pos.x) * ms.right.x + (lr.z - ms.pos.z) * ms.right.z;
    const lim = Math.max(0.35, map.wallMargin - 2.6);
    lat = clamp(lat, -lim, lim);
    const x = ms.pos.x + ms.right.x * lat;
    const z = ms.pos.z + ms.right.z * lat;
    this._respawnPlayer(p, race, 'off', { x, z, heading: lr.heading, idx });
  }

  /**
   * Auto-respawn: back onto the last gate that was legitimately passed (main-road or shortcut branch
   * gate), or the start/finish line, facing forward along the road/lane. Every other state
   * (velocity, air, ramp, tilt, corridor, tilt counters) is reset so nothing carries over.
   */
  _respawnPlayer(p, race, reason = 'off', pose = null) {
    const map = this.map;
    const S = map.samples;
    const N = S.length;
    const byId = race.gateById || {};
    const g = pose ? null : (byId[p.lastGateId] || null);
    // For a branch gate, lastGateU is lapBase + gate.uEq (the gate's parallel point on the main road)
    const uR = pose
      ? (Number.isFinite(p.sampleUnwrapped) ? p.sampleUnwrapped : 0)
      : (Number.isFinite(p.lastGateU) ? p.lastGateU : 0);
    const idx = pose ? clamp(pose.idx | 0, 0, N - 1) : ((Math.round(uR) % N) + N) % N;
    const s = S[idx];
    let x = pose ? pose.x : s.pos.x;
    let z = pose ? pose.z : s.pos.z;
    let tx = g ? g.tx : s.tangent.x;
    let tz = g ? g.tz : s.tangent.z;
    if (pose) {
      // Back to where the car last was on the road (barrier-breach grace expired)
      p.car.group.position.set(x, this._mainSurfaceY(x, z, idx, 3).y + RIDE_H, z);
      p.heading = pose.heading;
      p.car.group.rotation.y = p.heading;
      p.onSc = null;
      p.scIdx = 0;
      p.scS = 0;
      p.scSPrev = 0;
      p.scLat = 0;
    } else if (g && g.kind === 'alt') {
      // Respawn on the shortcut lane at the branch gate that was passed last
      x = g.x;
      z = g.z;
      const sc = g.sc;
      const sY = sc ? this._shortcutSurfaceY(sc, x, z, g.sampleIdx || 0) : s.pos.y;
      p.car.group.position.set(x, sY + RIDE_H, z);
      p.heading = Math.atan2(-tx, -tz);
      p.car.group.rotation.y = p.heading;
      p.onSc = g.branchId;
      p.scIdx = g.sampleIdx || 0;
      p.scS = g.s;
      p.scSPrev = g.s;
      p.scLat = 0;
    } else {
      // Main gate (or the line): gate position is the on-road centre point
      p.car.group.position.set(x, this._mainSurfaceY(x, z, idx, 3).y + RIDE_H, z);
      p.heading = Math.atan2(-tx, -tz);
      p.car.group.rotation.y = p.heading;
      p.onSc = null;
      p.scIdx = 0;
      p.scS = 0;
      p.scSPrev = 0;
      p.scLat = 0;
    }
    p.car.group.rotation.x = 0;
    p.car.group.rotation.z = 0;
    if (p.car.shell) { p.car.shell.rotation.x = 0; p.car.shell.rotation.z = 0; }
    p.vx = 0;
    p.vz = 0;
    p.vy = 0;
    p.vForward = 0;
    p.vLateral = 0;
    p.speed = 0;
    p.slip = 0;
    p.steer = 0;
    p.steerInput = 0;
    p.throttle = 0;
    p.brake = 0;
    p.drifting = false;
    p.driftAngle = 0;
    p.nitro = Math.max(p.nitro, 0.35);
    p.crashT = 0;
    p.crashSpin = 0;
    p.crashCool = 0.4;
    p.wallCool = 0.4;
    p.wet = 0;
    p.air = false;
    p.airT = 0;
    p.airPitch = 0;
    p.airRoll = 0;
    p.ramp = null;
    p.rampCool = 0.4;
    p.susp = 0;
    p.suspVel = 0;
    // Align the main-road tracking coordinates with where the car now physically is: the nearest
    // main-road sample to the respawn point, unwrapped to the same lap as the gate passed (uR).
    // (A branch gate sits on the lane, so its nearest main-road sample is the lane's parallel point.)
    const near = this._nearestSampleIndex({ x, z }, idx, 20);
    let nearU = p.lapBase + near;
    if (nearU < uR - N / 2) nearU += N;
    else if (nearU > uR + N / 2) nearU -= N;
    p.sampleIdx = near;
    p.prevSampleIdx = near;
    p.sample = S[near];
    p.sampleUnwrapped = nearU + 0.02;
    // Re-derive the corridor from the actual respawn position (lane centre for branch gates)
    if (g && g.kind === 'alt') p.laneHold = 0.6;
    this._updateCorridor(p);
    p.scSPrev = p.scS;      // no arc progress is carried across a respawn
    p.corridorExcess = -1;  // grace: the respawn itself never counts as off-track
    p.progressT = (((p.sampleUnwrapped / N) % 1) + 1) % 1;
    p.missedGate = false;
    p.wrongWayT = 0;
    p.offTrackT = 0;
    p.breachLeft = 0;
    race.wrongWay = '';
    race.offRoadLeft = 0;
    race.shake = 0;
    race.camInit = false; // camera follows the car to the respawn point
    if (this.onEvent) this.onEvent({ type: 'respawn', reason });
  }

  _finishPlayer() {
    const race = this.race;
    if (!race) return;
    const p = race.player;
    // Position = 1 + rivals that are ahead (finished earlier, or still have more distance covered)
    let pos = 1;
    for (const r of race.rivals) {
      if (r.finished ? r.finishTime <= p.finishTime : r.raceDist > p.raceDist) pos++;
    }
    race.finalPos = clamp(pos, 1, race.rivals.length + 1);
    const xp = Math.round(600 + Math.max(0, 1000 - race.time * 2.2) + p.driftXp * 0.6 + (p.airXp || 0));
    const placeBonus = [1800, 1200, 800, 500, 350][race.finalPos - 1] ?? 300;
    const credits = Math.round(1000 + placeBonus + Math.max(0, p.driftXp * 0.25));
    race.sessionXp = Math.max(0, xp);
    race.sessionCredits = Math.max(500, credits);
    if (this.onFinish) {
      this.onFinish({
        mapId: race.mapId,
        time: race.time,
        best: p.finishTime,
        pos: race.finalPos,
        total: race.rivals.length + 1,
        xp: race.sessionXp,
        credits: race.sessionCredits,
        driftXp: Math.round(p.driftXp),
        online: this.onlineMode,
      });
    }
  }

  /** Red-hot sparks thrown off while scraping the guardrail. Purely cosmetic; never throws. */
  _spawnScrapeSparks(x, y, z, dirX, dirZ, hot, pvx = 0, pvz = 0) {
    try {
      const n = hot ? 3 : 2;
      for (let i = 0; i < n; i++) {
        _tmpV1.set(
          x - dirX * 0.2 + (Math.random() - 0.5) * 0.35,
          y + 0.3 + Math.random() * 0.35,
          z - dirZ * 0.2 + (Math.random() - 0.5) * 0.35,
        );
        _tmpV2.set(
          pvx * (0.18 + Math.random() * 0.22) - dirX * (0.8 + Math.random() * 2.0) + (Math.random() - 0.5) * 1.6,
          0.7 + Math.random() * 2.0,
          pvz * (0.18 + Math.random() * 0.22) - dirZ * (0.8 + Math.random() * 2.0) + (Math.random() - 0.5) * 1.6,
        );
        this._spawnSmoke(_tmpV1, _tmpV2, {
          color: i === 0 ? 0xff4a1e : 0xff8a3c,
          size: 0.14 + Math.random() * 0.12,
          grow: 0.5,
          life: 0.16 + Math.random() * 0.16,
          opacity: 0.95,
          gravity: -7.5,
          drag: 0.9,
        });
      }
    } catch { /* cosmetic only */ }
  }

  /** Sparks + dust kicked up at an impact point. Purely cosmetic; never throws. */
  _spawnCrashDebris(x, y, z, impact, dirX = 0, dirZ = 0) {
    try {
      const n = 5 + Math.round(impact * 7);
      for (let i = 0; i < n; i++) {
        const spark = i % 2 === 0;
        _tmpV1.set(x + (Math.random() - 0.5) * 0.6, y + 0.45 + Math.random() * 0.4, z + (Math.random() - 0.5) * 0.6);
        _tmpV2.set(
          dirX * (1.5 + Math.random() * 4) + (Math.random() - 0.5) * 5,
          1.2 + Math.random() * 3.2,
          dirZ * (1.5 + Math.random() * 4) + (Math.random() - 0.5) * 5,
        );
        this._spawnSmoke(_tmpV1, _tmpV2, spark
          ? { color: 0xffc15a, size: 0.28 + Math.random() * 0.22, grow: 1.4, life: 0.28 + Math.random() * 0.2, opacity: 0.95, gravity: -7, drag: 1.2 }
          : { color: 0xb9b2a6, size: 0.6 + Math.random() * 0.4, grow: 3.2, life: 0.6 + Math.random() * 0.35, opacity: 0.4, gravity: -0.4, drag: 2.2 });
      }
    } catch { /* cosmetic only */ }
  }

  /** Shared crash bookkeeping: impact spin, camera shake and the crash event for audio/HUD. */
  _crashEvent(p, race, cause, closing, otherName, nx, nz) {
    if (p.crashCool > 0) return;
    if (closing < 1.6 || p.finished) return;
    const impact = clamp((closing - 1.0) / 13, 0.08, 1);
    p.crashCool = 0.5;
    p.crashT = Math.max(p.crashT || 0, 0.2 + 0.32 * impact);
    // Which side did the other car hit? (n points from the other car to the player)
    const rx = Math.cos(p.heading);
    const rz = -Math.sin(p.heading);
    const side = nx * rx + nz * rz; // >0: other car is on the player's right → nose kicks left (heading +)
    const sgn = side >= 0 ? 1 : -1;
    p.crashSpin += sgn * (0.9 + 2.1 * impact);
    const k = 1 - 0.2 * impact;
    p.vx *= k;
    p.vz *= k;
    race.shake = Math.max(race.shake, 0.28 + 0.8 * impact);
    this._spawnCrashDebris(p.car.group.position.x - nx * 1.1, p.car.group.position.y, p.car.group.position.z - nz * 1.1, impact, nx, nz);
    if (this.onEvent) this.onEvent({ type: 'crash', cause, intensity: impact, other: otherName || '', x: p.car.group.position.x, z: p.car.group.position.z });
  }

  /**
   * Car-to-car contact. AI rivals and online racers are solid: driving into them shunts both cars,
   * scrubs speed and can spin you out if you hit them hard at an angle.
   */
  _resolveCarContacts(dt, p, race) {
    if (p.crashCool > 0) p.crashCool = Math.max(0, p.crashCool - dt);
    const MIN_D = 2.85;
    const MIN_D2 = MIN_D * MIN_D;
    const g = p.car.group;

    // ---------- AI rivals ----------
    for (const r of race.rivals) {
      const rg = r.car.group;
      // Contact is strictly horizontal: cars that are vertically separated (one is on a ramp/airborne)
      // cannot hit each other, and impacts only ever exchange XZ impulse — there is no Y bounce at all.
      if (Math.abs(g.position.y - rg.position.y) > 2.2) continue;
      const dx = g.position.x - rg.position.x;
      const dz = g.position.z - rg.position.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > MIN_D2) continue;
      let d = Math.sqrt(d2);
      let nx = dx;
      let nz = dz;
      if (d < 0.001) { nx = 1; nz = 0; d = 1; } else { nx /= d; nz /= d; }
      // Rival velocity from its heading (forward = -sin, -cos) and speed
      const ryaw = rg.rotation.y;
      const rvx = -Math.sin(ryaw) * r.speed;
      const rvz = -Math.cos(ryaw) * r.speed;
      const rel = (p.vx - rvx) * nx + (p.vz - rvz) * nz; // <0 means closing
      const closing = Math.max(0, -rel);
      // Separate the cars
      const overlap = MIN_D - d;
      g.position.x += nx * overlap * 0.7;
      g.position.z += nz * overlap * 0.7;
      if (rel < 0) {
        p.vx += nx * -rel * 0.85;
        p.vz += nz * -rel * 0.85;
      }
      // The rival gets shunted too: loses speed, wobbles and drifts off its lane
      if (closing > 0.6) {
        r.speed *= Math.max(0.5, 1 - closing * 0.04 * (r.bot ? r.bot.aggro : 1));
        r.t = (r.t - 0.0035 * Math.min(1, closing / 9) + 1) % 1;
        const rrx = Math.cos(ryaw);
        const rrz = -Math.sin(ryaw);
        const sidePush = -(nx * rrx + nz * rrz);
        r.lane = clamp(r.lane + sidePush * 1.1 * Math.min(1, closing * 0.14) * (r.bot ? 0.6 + 0.4 * r.bot.aggro : 1), -this.map.wallMargin + 1.2, this.map.wallMargin - 1.2);
        r.hitT = 0.6;
      }
      this._crashEvent(p, race, 'car', closing, r.name, nx, nz);
    }

    // ---------- online racers ----------
    for (const [, rem] of this.remotePlayers) {
      const vg = rem.visual && rem.visual.group;
      if (!vg || vg.visible === false) continue;
      const rx0 = rem.prevX ?? vg.position.x;
      const rz0 = rem.prevZ ?? vg.position.z;
      const rvx = clamp((vg.position.x - rx0) / Math.max(dt, 0.001), -70, 70);
      const rvz = clamp((vg.position.z - rz0) / Math.max(dt, 0.001), -70, 70);
      rem.prevX = vg.position.x;
      rem.prevZ = vg.position.z;
      if (Math.abs(g.position.y - vg.position.y) > 2.2) continue;
      const dx = g.position.x - vg.position.x;
      const dz = g.position.z - vg.position.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > MIN_D2) continue;
      let d = Math.sqrt(d2);
      let nx = dx;
      let nz = dz;
      if (d < 0.001) { nx = 1; nz = 0; d = 1; } else { nx /= d; nz /= d; }
      const rel = (p.vx - rvx) * nx + (p.vz - rvz) * nz;
      const overlap = MIN_D - d;
      g.position.x += nx * overlap;
      g.position.z += nz * overlap;
      if (rel < 0) {
        p.vx += nx * -rel * 0.9;
        p.vz += nz * -rel * 0.9;
      }
      this._crashEvent(p, race, 'player', Math.max(0, -rel), rem.target && rem.target.name, nx, nz);
    }
  }

  _updateRivals(dt) {
    const race = this.race;
    const map = this.map;
    const S = map.samples;
    const N = S.length;
    const p = race.player;
    const playerDist = p.raceDist;
    const total = race.totalDist;
    const puddles = map.puddles;

    for (const r of race.rivals) {
      // Target speed from the bot's difficulty profile, with rubber-banding so races stay close
      const lv = r.bot || { speed: 0.82, jitter: 0.03, rubberUp: 0.13, rubberDown: 0.1, corner: 1, aggro: 1, wobble: 1.3 };
      let target = this.devFreezeBots ? 0 : r.baseSpeed;
      const gap = playerDist - r.raceDist;
      if (gap > 60) target *= 1 + Math.min(0.13 + 0.05 * (lv.rubberUp - 0.13) / 0.05, (gap - 60) * 0.0005 * (lv.rubberUp / 0.13));
      else if (gap < -110) target *= 1 - Math.min(0.16, (-gap - 110) * 0.0004 * (lv.rubberDown / 0.1));
      // Corner slowdown based on curvature ahead (confident bots lift less, but everyone slows a bit)
      const tAhead = (r.t + 0.012) % 1;
      const tanA = map.curve.getTangentAt(tAhead).normalize();
      const tanHere = map.curve.getTangentAt((r.t + 1) % 1).normalize();
      const bend = 1 - clamp(tanA.x * tanHere.x + tanA.z * tanHere.z, -1, 1);
      target *= 1 - clamp(bend * 0.42 * lv.corner, 0, 0.3);
      target *= 1 - lv.jitter + Math.sin(this.time * (0.6 + lv.jitter * 9) + r.phase) * lv.jitter * 1.6;
      if (r.finished) target *= 0.55;

      r.speed = damp(r.speed, target, 0.8, dt);
      r.t += (r.speed * dt) / map.length;
      if (r.t >= 1) {
        r.t -= 1;
        r.lap += 1;
      }
      r.raceDist = r.lap * map.length + r.t * map.length;

      if (!r.finished && r.raceDist >= total) {
        r.finished = true;
        // Approximate finish time
        r.finishTime = race.time;
      }

      // Place on spline
      const idxF = r.t * N;
      const i0 = Math.floor(idxF) % N;
      const i1 = (i0 + 1) % N;
      const frac = idxF - Math.floor(idxF);
      const a = S[i0];
      const b = S[i1];
      const px = lerp(a.pos.x, b.pos.x, frac);
      const py = lerp(a.pos.y, b.pos.y, frac);
      const pz = lerp(a.pos.z, b.pos.z, frac);
      const rx = lerp(a.right.x, b.right.x, frac);
      const rz = lerp(a.right.z, b.right.z, frac);
      const tx = lerp(a.tangent.x, b.tangent.x, frac);
      const tz = lerp(a.tangent.z, b.tangent.z, frac);

      const laneWobble = Math.sin(r.t * map.length * 0.018 + r.phase) * (r.bot ? r.bot.wobble : 1.3);
      const lat = clamp(r.lane + laneWobble, -map.wallMargin + 1.1, map.wallMargin - 1.1);
      const ax2 = px + rx * lat;
      const az2 = pz + rz * lat;
      // Exact road surface under the rival (refined between samples) — rivals are always grounded.
      // They have no air state at all: no vertical velocity, no bounce, no tilt beyond body lean.
      r.sampleIdx = i0;
      const gy = this._groundForCar(r, ax2, az2) + RIDE_H;
      // Safety net: if a rival was ever left absurdly high or tipped over (external script, tab
      // glitch, hacked state), snap it straight back onto its spline waypoint facing forward.
      const rgNow = r.car.group;
      const tiltNow = Math.max(Math.abs(rgNow.rotation.x), Math.abs(rgNow.rotation.z));
      if (!Number.isFinite(rgNow.position.y) || rgNow.position.y > gy + MAX_CAR_RISE || tiltNow > MAX_TILT) {
        r.lane = clamp(r.lane, -map.wallMargin + 2.2, map.wallMargin - 2.2);
        r.hitT = 0;
        if (r.car.shell) { r.car.shell.rotation.x = 0; r.car.shell.rotation.z = 0; }
      }
      r.car.group.position.set(ax2, gy, az2);
      r.car.group.rotation.x = 0;
      r.car.group.rotation.z = 0;
      r.vy = 0;
      const yaw = headingFromTangent({ x: tx, z: tz });
      const prevYaw = r.car.group.rotation.y;
      let dYaw = yaw - prevYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      r.car.group.rotation.y = yaw + clamp(dYaw * 0.1, -0.2, 0.2);
      // Wobble after being shunted by the player
      if (r.hitT > 0) {
        r.hitT = Math.max(0, r.hitT - dt);
        r.car.group.rotation.y += Math.sin(this.time * 24 + r.phase) * 0.24 * r.hitT;
      }
      r.car.setSteer(clamp(dYaw * 2.2, -0.4, 0.4));
      r.car.setWetness(puddles && puddles.count && puddles.check(px + rx * lat, pz + rz * lat) >= 0 ? 1 : 0);
      r.car.update(dt, {
        speed: r.speed,
        braking: bend > 0.12,
        boosting: !r.finished && r.speed > r.baseSpeed * 0.98,
        roll: clamp(dYaw * 2.5, -0.07, 0.07),
        pitch: 0,
      });
    }
  }

  _updateRaceCamera(dt) {
    const race = this.race;
    const p = race.player;
    const car = p.car.group;
    const cam = this.camera;
    const fwd = new THREE.Vector3(-Math.sin(p.heading), 0, -Math.cos(p.heading));
    const speedRatio = clamp(p.speed / p.maxSpeed, 0, 1.2);
    const mode = race.camMode;
    // Countdown showcase orbit + wreck orbit take over the camera completely
    if (race.counting || p.wrecked) {
      this._updateFlexCamera(dt, !!p.wrecked);
      return;
    }

    let dist = 6.6 + speedRatio * 2.3;
    let height = 2.15 + speedRatio * 0.55;
    let side = 0;
    // Dynamic FOV: 60° at rest → ~72° at top speed / nitro (eased with the damp below)
    const sr = clamp(speedRatio, 0, 1);
    let fovTarget = 60 + 10.5 * Math.pow(sr, 0.85) + (p.boosting ? 2.5 : 0);
    let ahead = 7;

    if (mode === 1) {
      dist = -0.35;
      height = 1.06;
      ahead = 24;
      fovTarget = 68 + 8 * sr + (p.boosting ? 3 : 0);
    } else if (mode === 2) {
      dist = 11.5 + speedRatio * 1.5;
      height = 4.3;
      ahead = 5;
      fovTarget = 54 + 7 * sr + (p.boosting ? 1.5 : 0);
    }

    // Pull camera slightly away from walls
    const smp = p.sample;
    const latCam = (car.position.x + fwd.x * -dist - smp.pos.x) * smp.right.x + (car.position.z + fwd.z * -dist - smp.pos.z) * smp.right.z;
    if (Math.abs(latCam) > this.map.halfWidth - 1.0) {
      side = -(Math.sign(latCam) * (Math.abs(latCam) - (this.map.halfWidth - 1.0)));
    }

    const desired = new THREE.Vector3(
      car.position.x - fwd.x * dist + smp.right.x * side,
      car.position.y + height,
      car.position.z - fwd.z * dist + smp.right.z * side,
    );
    const lookTarget = new THREE.Vector3(
      car.position.x + fwd.x * ahead,
      car.position.y + (mode === 1 ? 0.95 : 1.05),
      car.position.z + fwd.z * ahead,
    );

    if (!race.camInit) {
      race.camPos.copy(desired);
      race.camLook.copy(lookTarget);
      race.camInit = true;
    } else {
      const posLambda = mode === 1 ? 30 : 7.5;
      race.camPos.lerp(desired, 1 - Math.exp(-posLambda * dt));
      race.camLook.lerp(lookTarget, 1 - Math.exp(-12 * dt));
    }
    cam.position.copy(race.camPos);
    cam.lookAt(race.camLook);
    cam.fov = damp(cam.fov, fovTarget, 5, dt);
    // Crash shake: brief positional jolt + tiny FOV kick that settles quickly
    if (race.shake > 0) {
      race.shake = Math.max(0, race.shake - dt * 2.4);
      const s = race.shake * race.shake * 0.6;
      const tt = this.time * 47;
      cam.position.x += Math.sin(tt * 1.31) * s;
      cam.position.y += Math.sin(tt * 1.73 + 1.1) * s * 0.85;
      cam.position.z += Math.cos(tt * 1.17 + 0.4) * s;
      cam.fov += Math.min(3.5, race.shake * 3.4);
    }
    cam.updateProjectionMatrix();
  }

  // ---------- input bridge ----------

  // ---------- countdown / wreck showcase camera ----------

  _updateFlexCamera(dt, wrecked = false) {
    const race = this.race;
    const p = race.player;
    const car = p.car.group;
    const cam = this.camera;
    // Slow sweeping arc around the car: starts at a front three-quarter view, drifts to the rear wing
    const swing = Math.sin(race.flexAngle * 0.82 + 0.4);
    const angle = p.heading + (wrecked ? 2.2 : 2.35) + swing * 0.95;
    const radius = wrecked ? 9.2 : 7.0 + 0.5 * Math.cos(race.flexAngle * 0.6);
    const height = (wrecked ? 3.4 : 1.85) + 0.35 * Math.sin(race.flexAngle * 0.7);
    const desired = _tmpV1.set(
      car.position.x + Math.sin(angle) * radius,
      car.position.y + height,
      car.position.z + Math.cos(angle) * radius,
    );
    const look = _tmpV2.set(car.position.x, car.position.y + 0.85, car.position.z);
    if (!race.camInit) {
      race.camPos.copy(desired);
      race.camLook.copy(look);
      race.camInit = true;
    } else {
      race.camPos.lerp(desired, 1 - Math.exp(-6.5 * dt));
      race.camLook.lerp(look, 1 - Math.exp(-10 * dt));
    }
    cam.position.copy(race.camPos);
    cam.lookAt(race.camLook);
    cam.fov = damp(cam.fov, wrecked ? 46 : 50, 4, dt);
    if (race.shake > 0) {
      race.shake = Math.max(0, race.shake - dt * 2.0);
      const s = race.shake * race.shake * 0.6;
      const tt = this.time * 47;
      cam.position.x += Math.sin(tt * 1.31) * s;
      cam.position.y += Math.sin(tt * 1.73 + 1.1) * s * 0.85;
      cam.position.z += Math.cos(tt * 1.17 + 0.4) * s;
    }
    cam.updateProjectionMatrix();
  }

  // ---------- countdown ----------

  _tickCountdown(dt) {
    const race = this.race;
    const p = race.player;
    race.countdownT = Math.max(0, race.countdownT - dt);
    race.flexAngle += dt;
    // Hold the car perfectly still at the line (revving is visual only)
    p.throttle = 0;
    p.brake = 0;
    p.boosting = false;
    p.speed = 0;
    p.vForward = 0;
    p.vx = 0;
    p.vz = 0;
    p.car.update(dt, { speed: 0, braking: true, boosting: false, roll: 0, pitch: 0 });
    const n = race.countdownT > 0 ? Math.ceil(race.countdownT) : 0;
    if (n !== race.countdownShown) {
      race.countdownShown = n;
      if (this.onEvent) this.onEvent({ type: 'countdown', n });
    }
    if (race.countdownT <= 0) {
      race.counting = false;
      race.countdownShown = -1;
      race.camInit = false;
      if (this.onEvent) this.onEvent({ type: 'go' });
    }
  }

  // ---------- damage / wreck ----------

  _damagePlayer(p, race, amount, cause = 'hit') {
    if (!p || p.wrecked || p.finished || !(amount > 0)) return;
    if (this.devInvincible) return; // dev cheat: no damage, no wrecks
    p.health = Math.max(0, p.health - amount);
    if (p.health <= 0) this._wreckPlayer(p, race, cause);
  }

  /** Switch headlights, tail glows and car lamp emissives on/off as the cycle crosses dusk / dawn. */
  _applyNightLook(dark) {
    const race = this.race;
    if (!race || race._dark === dark) return;
    race._dark = dark;
    for (const l of race.nightLights || []) l.visible = dark;
    if (race.tailGlow) race.tailGlow.visible = dark;
    const cars = [race.player && race.player.car, ...(race.rivals || []).map((r) => r && r.car)];
    for (const c of cars) {
      if (c && typeof c.setHeadlights === 'function') c.setHeadlights(dark);
    }
  }

  // ---------- developer-mode helpers (called from the dev panel in main.js) ----------

  /** Launch the player's car straight up for a clean jump. */
  devJump(power = 1) {
    const p = this.race && this.race.player;
    if (!p || p.finished || p.wrecked) return false;
    p.ramp = null;
    p.vy = Math.min(MAX_RISE_VY, 10.5 * clamp(power, 0.4, 1.4));
    p.air = true;
    p.airT = 0;
    p.airPitch = 0;
    if (this.onEvent) this.onEvent({ type: 'devCheat', label: 'Jump' });
    return true;
  }

  /** Teleport to the next legal gate on the route (follows shortcuts if the player is in one). */
  devTeleportNextGate() {
    const race = this.race;
    const p = race && race.player;
    if (!p || p.finished || p.wrecked) return false;
    const byId = race.gateById || {};
    const nextId = (p.nextGates || []).find((id) => byId[id] && byId[id].kind !== 'pre') || (p.nextGates || [])[0];
    const gate = byId[nextId];
    if (!gate) return false;
    p.lastGateId = gate.id;
    p.lastGateU = (p.lapBase || 0) + gate.uEq;
    this._respawnPlayer(p, race, 'dev');
    if (this.onEvent) this.onEvent({ type: 'devCheat', label: 'Teleport' });
    return true;
  }

  /** Refill nitro (and repair the car if invincible is on). */
  devRefillNitro() {
    const p = this.race && this.race.player;
    if (!p) return false;
    p.nitro = 1;
    if (this.devInvincible) p.health = MAX_HEALTH;
    return true;
  }

  _wreckPlayer(p, race, cause = 'hit') {
    if (p.wrecked) return;
    p.wrecked = true;
    p.health = 0;
    p.wreckT = 0;
    p.throttle = 0;
    p.brake = 0;
    p.boosting = false;
    p.drifting = false;
    const g = p.car.group.position;
    this._spawnCrashDebris(g.x, g.y + 0.4, g.z, 1, 0, 0);
    race.shake = Math.max(race.shake, 1.1);
    p.vx *= 0.12;
    p.vz *= 0.12;
    if (this.audio) this.audio.playCrash(1);
    if (this.onEvent) this.onEvent({ type: 'wreck', cause, x: g.x, z: g.z });
  }

  _updateWrecked(dt) {
    const p = this.race.player;
    const g = p.car.group.position;
    const k = Math.exp(-5 * dt);
    p.vx *= k;
    p.vz *= k;
    g.x += p.vx * dt;
    g.z += p.vz * dt;
    p.speed = 0;
    p.vForward = 0;
    p.vLateral = 0;
    p.boosting = false;
    if (p.car.shell) {
      p.car.shell.rotation.z = damp(p.car.shell.rotation.z || 0, 0.07, 4, dt);
      p.car.shell.rotation.x = damp(p.car.shell.rotation.x || 0, -0.03, 4, dt);
    }
    p.smokeTimer -= dt;
    if (p.smokeTimer <= 0) {
      p.smokeTimer = 0.045;
      const ox = (Math.random() - 0.5) * 1.2;
      const oz = (Math.random() - 0.5) * 1.2;
      _tmpV1.set(g.x + ox, g.y + 0.55, g.z + oz);
      _tmpV2.set(ox * 0.6, 2.4 + Math.random() * 1.8, oz * 0.6);
      this._spawnSmoke(_tmpV1, _tmpV2, { color: 0x2b2b30, size: 0.85, grow: 2.8, life: 1.05, opacity: 0.55, gravity: 0.5, drag: 1.2 });
    }
    p.car.update(dt, { speed: 0, braking: true, boosting: false, roll: 0, pitch: 0 });
  }

  // ---------- breakables (fences, crates, barricades, shortcut blockers) ----------

  _checkBreakables(p, race, dt) {
    const list = race.breakables;
    if (!list || !list.length) return;
    if (p.breakCool > 0) p.breakCool = Math.max(0, p.breakCool - dt);
    const g = p.car.group.position;
    const speed = Math.hypot(p.vx, p.vz);
    if (speed < 2.2) return; // crawling alongside an obstacle never smashes it
    for (const b of list) {
      if (!b.alive) continue;
      const dx = g.x - b.x;
      const dz = g.z - b.z;
      const rr = b.r + 1.15;
      if (dx * dx + dz * dz > rr * rr) continue;
      if (Math.abs((g.y - RIDE_H) - b.y) > 2.6) continue; // jumping clean over it
      if (p.breakCool > 0) break;
      p.breakCool = 0.16;
      const res = this.stunts ? this.stunts.smash(b) : null;
      p.vx *= b.slow;
      p.vz *= b.slow;
      race.shake = Math.max(race.shake, 0.32);
      const sp = Math.hypot(p.vx, p.vz) || 1;
      this._spawnCrashDebris(b.x, b.y + 0.6, b.z, 0.32 + Math.min(0.4, speed * 0.012), p.vx / sp, p.vz / sp);
      if (this.onEvent) {
        this.onEvent({
          type: 'smash', kind: b.kind, label: b.label,
          shortcut: !!(res && res.unlocked), shortcutId: b.shortcutId || null,
          xp: b.xp || 0,
          credits: (res && res.credits) || 0,
          barrier: !!b.barrier,
        });
      }
      this._damagePlayer(p, race, b.damage || 3, 'smash');
      if (p.wrecked) break;
    }
  }

  _readInput() {
    const k = this.keys || {};
    const touch = this.touch || {};
    let throttle = 0;
    let brake = 0;
    let steer = 0;
    if (k.forward) throttle = 1;
    if (k.brake) brake = 1;
    if (k.left) steer -= 1;
    if (k.right) steer += 1;
    if (touch.gas) throttle = 1;
    if (touch.brake) brake = 1;
    if (touch.left) steer -= 1;
    if (touch.right) steer += 1;
    return {
      throttle,
      brake,
      steer: clamp(steer, -1, 1),
      drift: !!(k.drift || touch.drift),
      nitro: !!(k.nitro || touch.nitro),
    };
  }

  setInputState(keys, touch) {
    this.keys = keys;
    this.touch = touch;
  }

  // ---------- remote players (online) ----------

  getPlayerState() {
    if (this.mode !== 'race' || !this.race) return null;
    const p = this.race.player;
    return {
      x: +p.car.group.position.x.toFixed(2),
      y: +p.car.group.position.y.toFixed(2),
      z: +p.car.group.position.z.toFixed(2),
      yaw: +p.heading.toFixed(3),
      speed: +p.speed.toFixed(1),
      steer: +p.steer.toFixed(2),
      drift: p.drifting,
      t: +p.progressT.toFixed(4),
      lap: p.lap,
      dist: Math.round(p.raceDist),
      finished: p.finished,
      time: p.finished ? +raceTimeFixed(p.finishTime) : null,
      style: p.style,
      look: p.look,
      name: p.name,
      mapId: this.mapId,
    };
  }

  /** fed by multiplayer manager with an array of remote states */
  updateRemoteStates(list) {
    if (this.mode !== 'race') return;
    const seen = new Set();
    for (const st of list) {
      // Reject corrupted packets outright: without a finite horizontal position there is nothing to show
      if (!st || !Number.isFinite(st.x) || !Number.isFinite(st.z)) continue;
      // Racers on a different map are hidden (and not solid) until they are on the same route
      if (st.mapId && st.mapId !== this.mapId) {
        const other = this.remotePlayers.get(st.id);
        if (other) {
          other.target = null;
          if (other.visual) other.visual.group.visible = false;
          if (other.nameTag) other.nameTag.visible = false;
        }
        continue;
      }
      seen.add(st.id);
      let r = this.remotePlayers.get(st.id);
      if (!r) {
        const style = CAR_STYLES.includes(st.style) ? st.style : 'coupe';
        const visual = new CarVisual(style, { paint: st.look?.paint || '#e5e7eb', finish: st.look?.finish || 'metallic', spoiler: st.look?.spoiler || 'gt' }, { noGLB: true, headlightsOn: true });
        this.scene.add(visual.group);
        const nameTag = this._makeNameTag(st.name || 'Racer');
        this.scene.add(nameTag);
        r = { visual, nameTag, target: null, last: 0, sampleIdx: 0, onSc: null, scIdx: 0, yInit: false };
        visual.group.position.set(st.x, 0, st.z);
        visual.group.position.y = this._groundForCar(r, st.x, st.z) + RIDE_H;
        r.yInit = true;
        this.remotePlayers.set(st.id, r);
      }
      // Sanitised copy of the state: finite yaw/steer/speed only, and y is never trusted beyond a
      // sane band around the actual ground under the reported position (max +6.5 m, min −0.5 m).
      const gy = this._groundForCar(r, st.x, st.z) + RIDE_H;
      const rawY = Number.isFinite(st.y) ? st.y : gy;
      r.target = {
        ...st,
        yaw: Number.isFinite(st.yaw) ? st.yaw : 0,
        steer: Number.isFinite(st.steer) ? clamp(st.steer, -1, 1) : 0,
        speed: Number.isFinite(st.speed) ? clamp(st.speed, -30, 90) : 0,
        t: Number.isFinite(st.t) ? st.t : 0,
        y: clamp(rawY, gy - 0.5, gy + MAX_AIR_RISE),
      };
      r.last = performance.now();
      if (r.visual) r.visual.group.visible = true;
      if (r.nameTag) r.nameTag.visible = true;
    }
    for (const [id, r] of this.remotePlayers) {
      if (!seen.has(id)) {
        this.scene.remove(r.visual.group);
        this.scene.remove(r.nameTag);
        r.visual.dispose();
        this.remotePlayers.delete(id);
      }
    }
  }

  _makeNameTag(name) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d');
    const draw = () => {
      ctx.clearRect(0, 0, 512, 128);
      ctx.fillStyle = 'rgba(8,13,22,0.78)';
      const w = Math.min(480, 60 + ctx.measureText(name).width);
      ctx.beginPath();
      const x = (512 - w) / 2;
      const r = 26;
      ctx.roundRect ? ctx.roundRect(x, 24, w, 68, r) : ctx.rect(x, 24, w, 68);
      ctx.fill();
      ctx.strokeStyle = 'rgba(34,211,238,0.8)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.font = 'bold 40px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#eaf6ff';
      ctx.fillText(name, 256, 59);
    };
    ctx.font = 'bold 40px sans-serif';
    draw();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(3.4, 0.85, 1);
    sp.renderOrder = 10;
    return sp;
  }

  _updateRemotes(dt) {
    const now = performance.now();
    for (const [, r] of this.remotePlayers) {
      if (!r.target) continue;
      const t = r.target;
      const g = r.visual.group;
      const k = 1 - Math.exp(-dt * 9);
      const tx = Number.isFinite(t.x) ? t.x : g.position.x;
      const tz = Number.isFinite(t.z) ? t.z : g.position.z;
      g.position.x = lerp(g.position.x, tx, k);
      g.position.z = lerp(g.position.z, tz, k);
      // Remote cars are grounded on the exact road surface (or shortcut lane) under their position.
      // The network y is only a clamped offset so a jump arc still reads smoothly; it can never lift
      // a peer car away from the road, and roll/pitch never come from the network at all.
      const gy = this._groundForCar(r, g.position.x, g.position.z) + RIDE_H;
      const wantY = clamp(Number.isFinite(t.y) ? t.y : gy, gy - 0.5, gy + MAX_AIR_RISE);
      const curY = Number.isFinite(g.position.y) ? g.position.y : gy;
      g.position.y = r.yInit ? lerp(curY, wantY, Math.min(1, dt * 14)) : gy;
      r.yInit = true;
      if (!Number.isFinite(g.position.y) || g.position.y > gy + MAX_AIR_RISE) g.position.y = gy;
      else if (g.position.y < gy - 0.6) g.position.y = gy;
      g.rotation.x = 0;
      g.rotation.z = 0;
      // Safety net: if the visual is ever absurdly high or tipped over, snap it back to its road waypoint
      if (g.position.y > gy + MAX_CAR_RISE || Math.abs(g.rotation.x) > MAX_TILT || Math.abs(g.rotation.z) > MAX_TILT) {
        g.position.y = gy;
        if (r.visual.shell) { r.visual.shell.rotation.x = 0; r.visual.shell.rotation.z = 0; }
      }
      let dy = (Number.isFinite(t.yaw) ? t.yaw : g.rotation.y) - g.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      g.rotation.y += dy * (1 - Math.exp(-dt * 10));
      r.visual.setSteer(t.steer || 0);
      const pud = this.map && this.map.puddles;
      r.visual.setWetness(pud && pud.count && pud.check(g.position.x, g.position.z) >= 0 ? 1 : 0);
      r.visual.update(dt, { speed: t.speed || 0, braking: false, boosting: false, roll: clamp(-(t.steer || 0) * 0.04, -0.05, 0.05), pitch: 0 });
      r.nameTag.position.set(g.position.x, g.position.y + 2.05, g.position.z);
      // Hide nametag if stale for 6s
      r.nameTag.visible = now - r.last < 6000;
    }
  }

  // ---------- frame ----------

  start() {
    if (this.rafId) return;
    this.clock.start();
    const loop = () => {
      this.rafId = requestAnimationFrame(loop);
      const rawDt = this.clock.getDelta();
      // Clamp delta time (tab switches / long frames can never explode the physics)
      const dt = Number.isFinite(rawDt) ? Math.max(0.0005, Math.min(0.05, rawDt)) : 0.016;
      this.time += dt;
      const fpsInstant = rawDt > 0 ? 1 / rawDt : 60;
      this.fps = this.fps * 0.92 + Math.min(fpsInstant, 240) * 0.08;
      try {
        this._tick(dt);
      } catch (err) {
        // Never let a single bad frame kill the render loop: log once per second and keep going
        this._noteRuntimeError(err);
      }
    };
    loop();
  }

  _tick(dt) {
    if (this.mode === 'garage') {
      this._updateGarage(dt, this.time);
      this.renderer.toneMappingExposure = 1.0;
      this._renderGarage();
      this._emitFrame(dt);
      return;
    }

    if (!this.map) {
      this._emitFrame(dt);
      return;
    }

    if (this.mode === 'menu') {
      if (!this.paused) this._updateMenu(dt, this.time);
      this.renderer.toneMappingExposure = 1.0;
      this.camera.fov = damp(this.camera.fov, 46, 4, dt);
      this.camera.updateProjectionMatrix();
      this.map.update(this.time, dt, this.camera, this.attractCar ? this.attractCar.group.position : null);
      this._updateSmoke(dt);
    } else if (this.mode === 'race' && this.race) {
      const race = this.race;
      const p = race.player;
      this.renderer.toneMappingExposure = race.weatherExposure ?? 1.0;
      if (!this.paused) {
        if (race.counting) {
          // Pre-race countdown: inputs locked, rivals held, camera orbits the car (the "flex")
          this._tickCountdown(dt);
        } else if (p.wrecked) {
          race.wreckT = (race.wreckT || 0) + dt;
          this._updateWrecked(dt);
        } else {
          race.time += dt;
          const input = this._readInput();
          this._updatePlayerPhysics(dt, input);
          if (!p.wrecked) this._checkBreakables(p, race, dt);
          this._updateRivals(dt);
        }
        this._updateRaceCamera(dt);
        this._updateRemotes(dt);
        this._updateSmoke(dt);
        if (this.weatherFx) this.weatherFx.update(dt, this.camera);
        if (this.dayCycle) {
          this.dayCycle.update(dt, this.camera);
          race.weatherExposure = (this.weatherFx ? this.weatherFx.exposure : 1) * this.dayCycle.exposureMul;
          race.tod = { hour: this.dayCycle.hour, clock: this.dayCycle.clock, label: this.dayCycle.label, dark: this.dayCycle.dark };
          this._applyNightLook(this.dayCycle.dark);
        }
        this.map.update(this.time, dt, this.camera, p.car.group.position);
        if (this.audio) {
          this.audio.update(dt, p.wrecked || race.counting ? 0 : clamp(p.speed / p.maxSpeed, 0, 1.2), p.wrecked || race.counting ? 0 : Math.min(1, Math.abs(p.slip) * 1.5), p.wrecked ? false : p.brake > 0.1, p.boosting && !p.wrecked, !p.finished && !p.wrecked && !race.counting);
        }
      }
    }

    this._renderMain();
    this._emitFrame(dt);
  }

  _renderMain() {
    this.composer.render();
  }

  _renderGarage() {
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.garageScene, this.garageCam);
  }

  _emitFrame(dt) {
    if (!this.onFrame) return;
    const hud = { mode: this.mode, fps: this.fps, shaderErrors: this.shaderErrors, runtimeErrors: this.runtimeErrors, mapId: this.mapId, paused: this.paused };
    if (this.mode === 'race' && this.race) {
      const race = this.race;
      const p = race.player;
      const speedKmh = Math.abs(p.vForward) * 3.6;
      const ratio = clamp(Math.abs(p.vForward) / p.maxSpeed, 0, 1.05);
      // Fake 6-speed gearbox: RPM climbs within each gear
      const gearFloat = Math.min(5.999, ratio * 5.6);
      const gear = Math.min(6, Math.floor(gearFloat) + 1);
      const rpm = ratio < 0.02 && p.throttle < 0.05 ? 0.12 : 0.22 + (gearFloat - Math.floor(gearFloat)) * 0.78;
      const totalDist = race.totalDist;
      const progress = clamp(p.raceDist / totalDist, 0, 1);
      let leaderDist = p.raceDist;
      for (const r of race.rivals) if (r.raceDist > leaderDist) leaderDist = r.raceDist;
      let pos = 1;
      for (const r of race.rivals) if (r.raceDist > p.raceDist) pos++;

      hud.speedKmh = speedKmh;
      hud.speedRatio = ratio;
      hud.rpm = clamp(rpm, 0, 1);
      hud.gear = p.vForward < -0.5 ? 'R' : gear;
      hud.nitro = p.nitro;
      hud.boosting = p.boosting;
      hud.progressPct = progress * 100;
      hud.leaderPct = clamp(leaderDist / totalDist, 0, 1) * 100;
      hud.lap = clamp(p.lap + 1, 1, race.laps);
      hud.laps = race.laps;
      hud.time = race.time;
      hud.position = pos;
      hud.total = race.rivals.length + 1;
      hud.driftAngle = p.driftAngle;
      hud.driftScore = p.driftScore;
      hud.driftXp = Math.round(p.driftXp);
      hud.drifting = p.drifting;
      hud.steer = p.steer;
      hud.finished = p.finished;
      hud.online = this.onlineMode;
      hud.remotes = this.remotePlayers.size;
      hud.wet = p.wet; // 0..1 soaked state while crossing puddles
      hud.crash = p.crashT > 0 ? p.crashT : 0;
      hud.wrongWay = race.wrongWay; // 'wrong' | 'off' | '' — shown as a HUD warning
      hud.offRoadLeft = race.offRoadLeft || 0; // seconds left in the barrier-breach grace
      hud.health = p.health;
      hud.maxHealth = p.maxHealth;
      hud.wrecked = p.wrecked;
      hud.counting = race.counting;
      hud.countdown = race.counting ? Math.max(0, Math.ceil(race.countdownT)) : 0;
      hud.weather = race.weather ? race.weather.name : '';
      hud.weatherShort = race.weather ? race.weather.short : '';
      hud.tod = race.tod ? race.tod.clock : '';
      hud.todLabel = race.tod ? race.tod.label : '';
      hud.dark = !!(this.dayCycle && this.dayCycle.dark);
    }
    this.onFrame(hud);
  }

  /** Called by main once per second-ish to update the best-time HUD readout. */
  getBestLabel(seconds) {
    return formatTime(seconds);
  }

  dispose() {
    cancelAnimationFrame(this.rafId);
    this._disposeMap();
    window.removeEventListener('resize', this._onResize);
    if (this._ro) this._ro.disconnect();
    this.renderer.dispose();
  }
}

function raceTimeFixed(t) {
  return Math.round((t || 0) * 10) / 10;
}
