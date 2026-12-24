// Recessed reflective road puddles + animated ripple rings.
//
// Every puddle is a true shallow basin mesh, not a flat decal:
//   rim (wet, darkened asphalt bevel raised slightly above the road)
//     → basin lip wall (≈3.5 cm drop)
//       → water sheet sunk inside the lip
// The water is a MeshPhysicalMaterial (clearcoat, low roughness 0.04–0.12) extended in GLSL with
//   • four animated ripple trains evaluated analytically → perturbed view-space normal
//   • roughness modulated inside the 0.04–0.12 window by the ripple intensity
//   • darkened wet rim border + softened outer alpha bevel so the edge melts into the asphalt
//   • real sky / building reflections from scene.environment, with the PBR Fresnel grazing response
// The AABB/ellipse hit test (`check`) matches the water sheet so tyre spray, ripples, the wet
// chassis and splash audio only fire when a wheel is actually inside the water.
import * as THREE from 'three';
import { seededRandom } from './mapUtils.js';

function inject(src, anchor, code) {
  const i = src.indexOf(anchor);
  if (i < 0) return src;
  return src.slice(0, i + anchor.length) + '\n' + code + '\n' + src.slice(i + anchor.length);
}

const SEG = 44;
// radial rings: radius factor, height (relative to road surface), aRim (0 water, 1 lip, 2 outer bevel)
const RINGS = [
  { r: 0.32, y: 0.012, rim: 0 },
  { r: 0.58, y: 0.012, rim: 0 },
  { r: 0.78, y: 0.012, rim: 0 },
  { r: 0.86, y: 0.013, rim: 0 }, // waterline
  { r: 0.895, y: 0.05, rim: 1 }, // lip top (inner edge)
  { r: 0.97, y: 0.042, rim: 1 }, // lip crest
  { r: 1.1, y: 0.004, rim: 2 }, // outer bevel blending into the asphalt
];

/** Build one closed basin mesh: centre disc + water rings + raised wet lip + outer bevel. */
function makeBasinGeometry(seed) {
  const rng = seededRandom(seed);
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;
  const outline = (a) => 0.88 + 0.085 * Math.sin(a * 3 + p1) + 0.05 * Math.sin(a * 5 + p2) + 0.028 * Math.sin(a * 7 + p3) + 0.02 * Math.sin(a * 2 + p1 * 1.7);

  const positions = [0, 0.012, 0];
  const rimA = [0];
  const radA = [0];
  const indices = [];

  // centre fan → first ring
  let ringStart = 1;
  for (let k = 0; k < SEG; k++) {
    const a = (k / SEG) * Math.PI * 2;
    const o = outline(a);
    const pos = positions.length / 3;
    positions.push(Math.cos(a) * o * RINGS[0].r, RINGS[0].y, Math.sin(a) * o * RINGS[0].r);
    rimA.push(RINGS[0].rim);
    radA.push(RINGS[0].r / RINGS[3].r);
    indices.push(0, ringStart + ((k + 1) % SEG), pos);
  }

  let prevStart = ringStart;
  for (let r = 1; r < RINGS.length; r++) {
    const R = RINGS[r];
    const start = positions.length / 3;
    for (let k = 0; k < SEG; k++) {
      const a = (k / SEG) * Math.PI * 2;
      const o = outline(a);
      positions.push(Math.cos(a) * o * R.r, R.y, Math.sin(a) * o * R.r);
      rimA.push(R.rim);
      radA.push(Math.min(1, R.r / RINGS[3].r));
    }
    for (let k = 0; k < SEG; k++) {
      const k2 = (k + 1) % SEG;
      const a0 = prevStart + k;
      const a1 = prevStart + k2;
      const b0 = start + k;
      const b1 = start + k2;
      indices.push(a0, a1, b0, b0, a1, b1);
    }
    prevStart = start;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aRim', new THREE.Float32BufferAttribute(rimA, 1));
  geo.setAttribute('aRad', new THREE.Float32BufferAttribute(radA, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.02, 0), 1.3);
  return geo;
}

/**
 * @param {THREE.Object3D} parent scene root to attach to
 * @param {object} opts
 * @param {Array} opts.samples road centre samples ({pos, right, tangent})
 * @param {number} opts.halfWidth road half width
 * @param {number} opts.count number of puddles
 * @param {number} opts.seed deterministic placement
 * @param {number} opts.envIntensity reflection strength
 * @param {number} opts.opacity max water opacity
 * @param {number} opts.ambient mean seconds between ambient ripples (0 = off)
 * @param {number} opts.sizeScale multiplies puddle size
 * @param {number} opts.crown road crown height at the centre line (so the basin sits on the road)
 * @param {number} opts.roadLift height of the road surface above samples[i].pos.y at the centre line
 */
export function createPuddleField(parent, {
  samples,
  halfWidth = 8.2,
  count = 24,
  seed = 1301,
  envIntensity = 1.8,
  opacity = 0.86,
  ambient = 0.8,
  sizeScale = 1,
  crown = 0.065,
  roadLift = 0.012,
} = {}) {
  const root = new THREE.Group();
  root.name = 'puddles';
  const rng = seededRandom(seed);
  const N = samples.length;
  const puddles = [];

  const geos = [makeBasinGeometry(seed + 11), makeBasinGeometry(seed + 29), makeBasinGeometry(seed + 47)];
  const timeUniform = { value: 0 };
  const uniforms = {
    uTime: timeUniform,
    uRough: { value: 0.05 },
    uWaterCol: { value: new THREE.Color(0x0a1622) },
    uRimCol: { value: new THREE.Color(0x070a10) },
    uWaterAlpha: { value: Math.min(0.95, Math.max(0.55, opacity)) },
    uRippleScale: { value: 1.0 },
    uRippleAmp: { value: 0.36 },
    // Reflection / glint caps in linear HDR: a mirror puddle at a grazing angle must not clip to
    // white and feed the bloom pass.
    uReflCap: { value: new THREE.Vector3(0.18, 0.25, 0.31) },
    uSpecCap: { value: new THREE.Vector3(0.95, 0.95, 0.9) },
  };

  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0.0,
    roughness: 0.05,
    clearcoat: 0.85,
    clearcoatRoughness: 0.03,
    envMapIntensity: envIntensity,
    specularIntensity: 1.0,
    transparent: true,
    opacity: 1,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  waterMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = inject(shader.vertexShader, '#include <common>', /* glsl */`
      attribute float aRim;
      attribute float aRad;
      varying float vRim;
      varying float vRad;
      varying vec3 vPWorld;
    `);
    shader.vertexShader = inject(shader.vertexShader, '#include <begin_vertex>', /* glsl */`
      {
        vec4 pw = modelMatrix * vec4( transformed, 1.0 );
        vPWorld = pw.xyz;
        vRim = aRim;
        vRad = aRad;
      }
    `);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <common>', /* glsl */`
      uniform float uTime;
      uniform float uRough;
      uniform vec3 uWaterCol;
      uniform vec3 uRimCol;
      uniform float uWaterAlpha;
      uniform float uRippleScale;
      uniform float uRippleAmp;
      uniform vec3 uReflCap;
      uniform vec3 uSpecCap;
      varying float vRim;
      varying float vRad;
      varying vec3 vPWorld;
      vec2 puddleSlope(vec2 p, float t) {
        vec2 sl = vec2(0.0);
        sl += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 3.1 + t * 2.3) * 0.5;
        sl += vec2(-0.55, 0.83) * cos(dot(p, vec2(-0.55, 0.83)) * 5.3 - t * 3.1) * 0.34;
        sl += vec2(0.95, -0.3) * cos(dot(p, vec2(0.95, -0.3)) * 9.7 + t * 4.2) * 0.22;
        sl += vec2(-0.25, -0.97) * cos(dot(p, vec2(-0.25, -0.97)) * 15.1 - t * 5.6) * 0.14;
        sl -= vec2(0.4, 0.92) * sin(dot(p, vec2(0.4, 0.92)) * 1.7 + t * 1.1) * 0.42;
        return sl;
      }
    `);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <color_fragment>', /* glsl */`
      float rimMix = smoothstep(0.25, 0.75, vRim);
      float edgeFade = 1.0 - smoothstep(1.5, 2.0, vRim);
      vec2 pSlope = puddleSlope(vPWorld.xz * uRippleScale, uTime);
      float pRip = clamp(length(pSlope) * 1.25, 0.0, 1.0);
      float centerness = 1.0 - smoothstep(0.0, 1.0, vRad);
      // Water: dark deep centre with ripple-modulated sheen. Rim: darkened wet asphalt bevel.
      diffuseColor.rgb = mix( uWaterCol * (0.78 + 0.4 * pRip), uRimCol * (0.8 + 0.25 * pRip), rimMix );
      diffuseColor.a = mix( uWaterAlpha * mix(0.56, 1.0, centerness), 0.94 * edgeFade, rimMix );
    `);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <roughnessmap_fragment>', /* glsl */`
      roughnessFactor = mix( clamp(uRough + pRip * 0.055, 0.04, 0.12), 0.24, rimMix );
    `);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <normal_fragment_maps>', /* glsl */`
      {
        vec2 psl = pSlope * uRippleAmp * (1.0 - rimMix);
        vec3 wn = normalize(vec3(-psl.x, 1.0, -psl.y));
        normal = normalize( ( viewMatrix * vec4( wn, 0.0 ) ).xyz );
      }
    `);
    shader.fragmentShader = inject(shader.fragmentShader, '#include <lights_fragment_end>', /* glsl */`
      reflectedLight.indirectSpecular = min( reflectedLight.indirectSpecular, uReflCap );
      reflectedLight.directSpecular = min( reflectedLight.directSpecular, uSpecCap );
    `);
  };
  waterMat.customProgramCacheKey = () => 'puddle-basin-v2';

  // Spread puddles along the whole lap with jitter so they never clump on one corner.
  const step = N / Math.max(1, count);
  const start = Math.floor(rng() * N);
  for (let k = 0; k < count; k++) {
    const idx = ((Math.floor(start + k * step + (rng() - 0.5) * step * 0.4) % N) + N) % N;
    const s = samples[idx];
    if (!s) continue;
    const rxMax = Math.min(halfWidth * 0.52, 4.4 * sizeScale);
    const rx = Math.min(rxMax, (1.55 + rng() * 1.9) * sizeScale);
    const rz = (1.0 + rng() * 0.95) * sizeScale;
    const latRange = Math.max(0.5, halfWidth - 1.2 - rx);
    const lat = (rng() * 2 - 1) * latRange * 0.82;
    const x = s.pos.x + s.right.x * lat;
    const z = s.pos.z + s.right.z * lat;
    // Follow the road crown at this lateral offset so the basin sits on the asphalt surface.
    const cf = halfWidth > 0 ? lat / halfWidth : 0;
    const yRoad = s.pos.y + roadLift + crown * (1 - cf * cf);
    // One rotation drives both the mesh and the tyre hit test, so the water sheet and the
    // spray/ripple trigger ellipse always line up exactly.
    const yaw = Math.atan2(-s.right.z, s.right.x) + (rng() - 0.5) * 0.5;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);

    const mesh = new THREE.Mesh(geos[k % geos.length], waterMat);
    mesh.position.set(x, yRoad, z);
    mesh.rotation.y = yaw;
    mesh.scale.set(rx, 1, rz);
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    root.add(mesh);

    // Water sheet half extents (the waterline sits at ring 0.86, outline mean 0.88 → ~0.76 of rx)
    const wrx = rx * 0.8;
    const wrz = rz * 0.8;
    puddles.push({
      x, y: yRoad + 0.014, z, rx: wrx, rz: wrz, cos, sin,
      bound: Math.max(wrx, wrz) + 0.3,
      mesh,
    });
  }

  // ---------- ripple ring pool (tyre impacts + ambient drops) ----------
  const RIPPLE_COUNT = 20;
  const rippleGeo = new THREE.RingGeometry(0.82, 1.0, 26);
  rippleGeo.rotateX(-Math.PI / 2);
  const ripples = [];
  for (let i = 0; i < RIPPLE_COUNT; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xd6ecff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(rippleGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 4;
    root.add(mesh);
    ripples.push({ mesh, life: 0, maxLife: 1, scale: 1, peak: 0.6 });
  }
  let rippleIdx = 0;

  function spawnRipple(x, y, z, scale = 1, life = 0.9, peak = 0.6) {
    const r = ripples[rippleIdx];
    rippleIdx = (rippleIdx + 1) % RIPPLE_COUNT;
    r.life = life;
    r.maxLife = life;
    r.scale = scale;
    r.peak = peak;
    r.mesh.position.set(x, y + 0.006, z);
    r.mesh.scale.set(scale * 0.3, 1, scale * 0.3);
    r.mesh.material.opacity = 0.0001;
    r.mesh.visible = true;
  }

  /**
   * Ellipse hit test in each puddle's local frame (matches the water sheet, not the rim).
   * @returns {number} puddle index or -1
   */
  function check(x, z) {
    for (let i = 0; i < puddles.length; i++) {
      const p = puddles[i];
      const dx = x - p.x;
      const dz = z - p.z;
      if (dx > p.bound || dx < -p.bound || dz > p.bound || dz < -p.bound) continue;
      const lx = dx * p.cos - dz * p.sin;
      const lz = dx * p.sin + dz * p.cos;
      if ((lx * lx) / (p.rx * p.rx) + (lz * lz) / (p.rz * p.rz) <= 1) return i;
    }
    return -1;
  }

  /** World point inside puddle `i` (random offset), used for splashes / ambient ripples. */
  function pointInPuddle(i, out) {
    const p = puddles[i % puddles.length];
    if (!p) return null;
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 0.72;
    const lx = Math.cos(a) * r * p.rx;
    const lz = Math.sin(a) * r * p.rz;
    out.x = p.x + lx * p.cos + lz * p.sin;
    out.z = p.z - lx * p.sin + lz * p.cos;
    out.y = p.y + 0.004;
    return out;
  }

  // ---------- ambient ripples / driver impacts ----------
  let ambientTimer = 0.6 + rng() * 0.8;
  const tmp = new THREE.Vector3();

  function update(dt, camera) {
    timeUniform.value += dt;

    // Ripple rings: expand + fade
    for (const r of ripples) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.visible = false;
        continue;
      }
      const f = 1 - r.life / r.maxLife;
      const s = r.scale * (0.3 + f * 1.5);
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.opacity = r.peak * Math.pow(1 - f, 1.6) * Math.min(1, f * 10);
    }

    if (ambient > 0 && puddles.length) {
      ambientTimer -= dt;
      if (ambientTimer <= 0) {
        ambientTimer = ambient * (0.55 + rng() * 0.9);
        // Prefer puddles near the camera so ripples are actually visible
        let pick = -1;
        for (let tries = 0; tries < 4; tries++) {
          const i = Math.floor(rng() * puddles.length);
          if (!camera) { pick = i; break; }
          const p = puddles[i];
          const dx = p.x - camera.position.x;
          const dz = p.z - camera.position.z;
          if (dx * dx + dz * dz < 60 * 60) { pick = i; break; }
        }
        if (pick >= 0 && pointInPuddle(pick, tmp)) {
          spawnRipple(tmp.x, tmp.y, tmp.z, 0.7 + rng() * 1.3, 0.85 + rng() * 0.5, 0.5);
        }
      }
    }
  }

  parent.add(root);

  function dispose() {
    if (root.parent) root.parent.remove(root);
    geos.forEach((g) => g.dispose());
    rippleGeo.dispose();
    waterMat.dispose();
    for (const r of ripples) r.mesh.material.dispose();
  }

  return {
    root,
    puddles,
    count: puddles.length,
    check,
    spawnRipple,
    pointInPuddle,
    update,
    dispose,
  };
}
