// Track canisters — Asphalt-style 3D pickups spawned along the route spline.
//   yellow : Nitro Fuel   — tops up the nitro tank (+35%)
//   blue   : Free Boost   — burns the turbo for free for a few seconds
//   purple : Overcharge   — stronger boost for longer + shockwave that slows nearby rivals
// Each canister is a real 3D object in the scene (emissive body, glowing bands, halo sprite,
// vertical beacon beam and a ground ring), bobs and spins, is collected on proximity and
// reappears after its respawn timer.
import * as THREE from 'three';

export const PICKUP_KINDS = {
  yellow: { key: 'yellow', label: 'Nitro Fuel', color: 0xffc42e, glow: 0xff9a1a, ring: 0xfff2c0, respawn: 16, effect: '+35% nitro' },
  blue: { key: 'blue', label: 'Free Boost', color: 0x38b6ff, glow: 0x147dff, ring: 0xd2f1ff, respawn: 22, effect: 'Free turbo for 6s' },
  purple: { key: 'purple', label: 'Overcharge', color: 0xb25cff, glow: 0x7a1fff, ring: 0xeed6ff, respawn: 28, effect: 'Overcharge 8s + rival shockwave' },
};

const KINDS = ['yellow', 'blue', 'purple'];

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeBeamTexture() {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 256, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 256);
  // Soften the sides so the beam reads as a light shaft, not a cylinder
  const side = ctx.createLinearGradient(0, 0, 32, 0);
  side.addColorStop(0, 'rgba(0,0,0,1)');
  side.addColorStop(0.5, 'rgba(0,0,0,0)');
  side.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = side;
  ctx.fillRect(0, 0, 32, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class PickupField {
  constructor(scene, map, opts = {}) {
    this.scene = scene;
    this.map = map;
    this.items = [];
    this.group = new THREE.Group();
    this.group.name = 'pickups';
    this.radius = opts.radius || 2.3;       // pickup radius (m) around the car centre
    this.tex = { glow: makeGlowTexture(), beam: makeBeamTexture() };
    this.shared = {};
    this.collected = 0;

    for (const k of KINDS) {
      const K = PICKUP_KINDS[k];
      this.shared[k] = {
        body: new THREE.MeshStandardMaterial({ color: K.color, emissive: K.glow, emissiveIntensity: 1.05, metalness: 0.55, roughness: 0.26, envMapIntensity: 1.3 }),
        band: new THREE.MeshBasicMaterial({ color: K.ring, toneMapped: false }),
        cap: new THREE.MeshStandardMaterial({ color: 0x1c212b, metalness: 0.92, roughness: 0.3, envMapIntensity: 1.1 }),
      };
    }

    const samples = (map && map.samples) || [];
    const n = samples.length;
    if (!n) return;
    const length = map.length || 1000;
    const half = map.halfWidth || 7.4;
    // One pickup roughly every 190 m, clamped so short tracks still get a full set of three kinds.
    const count = Math.max(7, Math.min(14, Math.round(length / 190)));
    let seed = 1337;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

    for (let i = 0; i < count; i++) {
      const frac = (i + 0.6) / count;
      const idx = Math.floor(frac * n) % n;
      const s = samples[idx];
      if (!s) continue;
      // Kind pattern: every 3rd is blue, every 5th (non-blue) purple, the rest yellow.
      const kind = i % 5 === 2 ? 'blue' : (i % 3 === 1 && i > 0 ? 'purple' : 'yellow');
      const lat = (rnd() * 2 - 1) * half * 0.46;           // across the carriageway, never in the ditch
      const x = s.pos.x + s.right.x * lat;
      const z = s.pos.z + s.right.z * lat;
      const y = s.pos.y + 1.25;
      const built = this._build(kind);
      built.root.position.set(x, y, z);
      this.group.add(built.root);
      this.items.push({ kind, x, y, z, lat, phase: rnd() * Math.PI * 2, alive: true, timer: 0, pop: 1, ...built });
    }
    scene.add(this.group);
  }

  _build(kind) {
    const K = PICKUP_KINDS[kind];
    const mat = this.shared[kind];
    const root = new THREE.Group();
    root.name = `canister-${kind}`;

    // Canister body: capsule-like barrel with dark metal end caps and two glowing rings
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.86, 16), mat.body);
    body.castShadow = false;
    root.add(body);
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.13, 16), mat.cap);
    capTop.position.y = 0.48;
    const capBot = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.13, 16), mat.cap);
    capBot.position.y = -0.48;
    root.add(capTop, capBot);
    // Little pressure valve on top so it reads as a canister, not a pill
    const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 10), mat.cap);
    valve.position.y = 0.62;
    root.add(valve);
    for (const yy of [-0.22, 0.22]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.04, 8, 22), mat.band);
      band.rotation.x = Math.PI / 2;
      band.position.y = yy;
      root.add(band);
    }

    // Halo sprite (additive) — visible glow from a distance
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.tex.glow, color: K.color, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    halo.scale.set(2.9, 2.9, 1);
    root.add(halo);

    // Vertical beacon beam so the next canister can be spotted down the road
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.62, 9, 16, 1, true),
      new THREE.MeshBasicMaterial({
        map: this.tex.beam, color: K.color, transparent: true, opacity: 0.28,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false,
      }),
    );
    beam.position.y = 4.2;
    root.add(beam);

    // Ground ring painted just above the road surface
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.78, 1.05, 26),
      new THREE.MeshBasicMaterial({ color: K.color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -1.18;
    root.add(ring);

    return { root, body, halo, beam, ring };
  }

  /**
   * Animate bobbing/spinning/respawns and test the player against live canisters.
   * @returns {Array<{kind:string,x:number,y:number,z:number}>} canisters collected this frame
   */
  update(dt, playerPos, time, onCollect) {
    const picked = [];
    const r2 = this.radius * this.radius;
    for (const it of this.items) {
      if (it.alive) {
        it.root.position.y = it.y + Math.sin(time * 2.1 + it.phase) * 0.17;
        it.body.rotation.y += dt * 1.9;
        it.halo.material.opacity = 0.62 + 0.28 * Math.sin(time * 4.2 + it.phase);
        it.ring.scale.setScalar(1 + 0.12 * Math.sin(time * 3.4 + it.phase));
        if (it.pop < 1) {
          it.pop = Math.min(1, it.pop + dt * 3.2);
          it.root.scale.setScalar(0.25 + 0.75 * it.pop);
        }
        if (playerPos) {
          const dx = playerPos.x - it.x, dz = playerPos.z - it.z;
          const dy = (playerPos.y + 0.8) - it.y;
          if (dx * dx + dz * dz < r2 && Math.abs(dy) < 2.8) {
            it.alive = false;
            it.timer = PICKUP_KINDS[it.kind].respawn;
            it.root.visible = false;
            this.collected += 1;
            const ev = { kind: it.kind, x: it.x, y: it.y, z: it.z };
            picked.push(ev);
            if (onCollect) onCollect(ev);
          }
        }
      } else {
        it.timer -= dt;
        if (it.timer <= 0) {
          it.alive = true;
          it.timer = 0;
          it.pop = 0;
          it.root.visible = true;
          it.root.scale.setScalar(0.25);
        }
      }
    }
    return picked;
  }

  /** Live canisters (for tests / debugging). */
  stats() {
    const out = { total: this.items.length, alive: 0, yellow: 0, blue: 0, purple: 0, waiting: 0 };
    for (const it of this.items) {
      if (it.alive) { out.alive++; out[it.kind]++; } else out.waiting++;
    }
    return out;
  }

  dispose() {
    if (this.group.parent) this.group.parent.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.isSprite && o.material) o.material.dispose();
    });
    for (const k of KINDS) for (const m of Object.values(this.shared[k])) m.dispose();
    if (this.tex.glow) this.tex.glow.dispose();
    if (this.tex.beam) this.tex.beam.dispose();
    this.items = [];
  }
}
