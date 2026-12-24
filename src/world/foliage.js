// Dense roadside foliage: instanced curved grass blades with GLSL wind sway,
// golden-green roots → sunlit tips, backlight translucency; wildflowers, reeds, shrubs and hedges.
import * as THREE from 'three';
import { seededRandom } from './mapUtils.js';
import { distToShortcut } from './roadDetail.js';

// ---------------------------------------------------------------------------
// Grass
// ---------------------------------------------------------------------------
function buildTuftGeometry({ blades = 3, segs = 3, height = 1.0, width = 0.085 } = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const rng = seededRandom(4811);
  for (let b = 0; b < blades; b++) {
    const base = positions.length / 3;
    const rot = (b / blades) * Math.PI + (rng() - 0.5) * 0.7;
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const ox = (rng() - 0.5) * 0.16 * (blades > 1 ? 1 : 0);
    const oz = (rng() - 0.5) * 0.16 * (blades > 1 ? 1 : 0);
    const hScale = height * (0.78 + rng() * 0.42);
    const lean = 0.22 + rng() * 0.3; // how far the tip arcs over in local +z
    const wScale = width * (0.8 + rng() * 0.4);
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      // arc: rise then droop forward
      const y = hScale * (t - 0.16 * t * t * t * 2.0);
      const z = hScale * lean * t * t;
      const w = wScale * (1 - Math.pow(t, 1.5)) * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.6 + 0.18)));
      const half = w * 0.5;
      // blade lies in its own plane: across = local x rotated by rot, arc forward = local z rotated by rot
      for (const sideX of [-1, 1]) {
        const lx = sideX * half;
        positions.push(ox + lx * cr + z * sr, y, oz - lx * sr + z * cr);
        uvs.push(sideX < 0 ? 0 : 1, t);
      }
    }
    for (let s = 0; s < segs; s++) {
      const a = base + s * 2;
      const c = a + 2;
      indices.push(a, a + 1, c, c, a + 1, c + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  // aCard = 0 → solid geometry blades; silhouette shaping in the shader is skipped.
  geo.setAttribute('aCard', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3), 1));
  geo.setIndex(indices);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, height * 0.5, 0), height * 1.2 + 0.4);
  return geo;
}

// Crossed blade cards: three pairs of intersecting quads (six tall blades arranged in a star).
// The fragment shader carves each quad into a tapered, slightly notched blade silhouette, so a
// single card adds dense tall foliage volume above the low geometry tufts.
function buildCardGeometry({ pairs = 3, height = 1.0, width = 0.3, segs = 3 } = {}) {
  const positions = [];
  const uvs = [];
  const cards = [];
  const indices = [];
  const rng = seededRandom(9137);
  for (let p = 0; p < pairs; p++) {
    const rot = (p / pairs) * Math.PI + (rng() - 0.5) * 0.35;
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const ox = (rng() - 0.5) * 0.24;
    const oz = (rng() - 0.5) * 0.24;
    const h = height * (0.82 + rng() * 0.34);
    const w = width * (0.8 + rng() * 0.45);
    const lean = 0.1 + rng() * 0.16;
    const base = positions.length / 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const y = h * t;
      const bulge = lean * h * t * t; // gentle forward sway baked into the card
      const half = w * 0.5;
      for (const sx of [-1, 1]) {
        const lx = sx * half;
        positions.push(ox + lx * cr + bulge * sr, y, oz - lx * sr + bulge * cr);
        uvs.push(sx < 0 ? 0 : 1, t);
        cards.push(1);
      }
    }
    for (let s = 0; s < segs; s++) {
      const a = base + s * 2;
      const c = a + 2;
      indices.push(a, a + 1, c, c, a + 1, c + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aCard', new THREE.Float32BufferAttribute(cards, 1));
  geo.setIndex(indices);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, height * 0.5, 0), height * 1.2 + 0.4);
  return geo;
}

export function createGrassMaterial({
  rootColor = [0.2, 0.2, 0.055],
  midColor = [0.32, 0.44, 0.1],
  tipColor = [0.72, 0.8, 0.28],
  wind = 1.0,
  bladeHeight = 1.0,
  sss = 0.6,
  sunDir = [0.45, 0.72, 0.4],
  sunColor = [1.0, 0.86, 0.52],
  timeUniform = { value: 0 },
} = {}) {
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uRoot: { value: new THREE.Color().fromArray(rootColor) },
      uMid: { value: new THREE.Color().fromArray(midColor) },
      uTip: { value: new THREE.Color().fromArray(tipColor) },
      uWind: { value: wind },
      uBladeH: { value: bladeHeight },
      uSSS: { value: sss },
      uSunDir: { value: new THREE.Vector3().fromArray(sunDir).normalize() },
      uSunCol: { value: new THREE.Color().fromArray(sunColor) },
    },
  ]);
  uniforms.uTime = timeUniform; // share the clock object across grass materials

  const vertexShader = /* glsl */`
    #include <common>
    #include <fog_pars_vertex>
    uniform float uTime;
    uniform float uWind;
    uniform float uBladeH;
    attribute float aCard;
    varying float vH;
    varying float vEdge;
    varying float vCard;
    varying vec3 vViewDir;
    varying vec3 vTint;
    void main() {
      vH = clamp(position.y / (uBladeH * mix(1.0, 1.55, aCard)), 0.0, 1.0);
      vEdge = uv.x;
      vCard = aCard;
      #ifdef USE_INSTANCING
        vec3 iPos = instanceMatrix[3].xyz;
      #else
        vec3 iPos = vec3(0.0);
      #endif
      #ifdef USE_INSTANCING_COLOR
        vTint = instanceColor;
      #else
        vTint = vec3(1.0);
      #endif
      vec3 p = position;
      // Travelling gust field: broad slow swell + faster flutter, phase varies per tuft
      float ph = iPos.x * 0.21 + iPos.z * 0.17;
      float gust = sin(uTime * 1.35 + ph) * 0.55
                 + sin(uTime * 2.9 + ph * 1.9 + position.x * 2.0) * 0.28
                 + sin(uTime * 0.55 + ph * 0.3) * 0.4;
      float amp = uWind * (0.55 + 0.45 * sin(ph * 3.1 + 1.3)) * mix(1.0, 1.3, aCard);
      float bend = (gust * 0.62 + 0.5) * amp;
      float h2 = vH * vH;
      // Wind direction is a steady diagonal so the whole field leans the same way
      p.x += bend * h2 * 0.52;
      p.z += bend * h2 * 0.34;
      p.y -= bend * bend * h2 * 0.16;
      vec4 mvPosition = vec4(p, 1.0);
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      vec4 worldPos = modelMatrix * mvPosition;
      vViewDir = normalize(cameraPosition - worldPos.xyz);
      mvPosition = viewMatrix * worldPos;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }
  `;

  const fragmentShader = /* glsl */`
    #include <common>
    #include <fog_pars_fragment>
    uniform vec3 uRoot;
    uniform vec3 uMid;
    uniform vec3 uTip;
    uniform vec3 uSunDir;
    uniform vec3 uSunCol;
    uniform float uSSS;
    varying float vH;
    varying float vEdge;
    varying float vCard;
    varying vec3 vViewDir;
    varying vec3 vTint;
    void main() {
      // Grounding AO: dense, dark root zone fading into the lit canopy (nothing floats)
      float ao = mix(0.42, 1.0, smoothstep(0.0, 0.34, vH));
      // Golden-green root → green mid → sunlit tip
      vec3 col = mix(uRoot, uMid, smoothstep(0.06, 0.46, vH));
      col = mix(col, uTip, smoothstep(0.4, 1.0, vH));
      // Per-tuft tint variation + slight darkening towards the blade rim
      col *= vTint;
      col *= 0.84 + 0.16 * vH;
      col *= 1.0 - 0.1 * abs(vEdge * 2.0 - 1.0);
      col *= ao;
      // Crossed blade cards: carve each quad into a tapered blade (alpha-to-coverage style discard)
      float alpha = 1.0;
      if (vCard > 0.5) {
        float bx = abs(vEdge - 0.5) * 2.0;
        float taper = 1.0 - pow(vH, 1.35) * 0.9;
        float notch = 0.9 + 0.1 * sin(vH * 13.0 + vEdge * 5.0);
        float edge = 0.9 * taper * notch;
        float tipFade = 1.0 - smoothstep(0.9, 1.0, vH);
        alpha = (1.0 - smoothstep(edge - 0.16, edge, bx)) * tipFade;
        if (alpha < 0.32) discard;
        // Brighten the outer blade edges a touch so cards read as individual leaves
        col *= 0.86 + 0.2 * bx;
      }
      // Backlight translucency (SSS): tips light up when looking toward the sun
      float back = clamp(dot(-vViewDir, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
      float sss = pow(back, 2.6) * smoothstep(0.22, 1.0, vH) * uSSS;
      col += uSunCol * sss * 0.85;
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }
  `;

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
    fog: true,
    lights: false,
    transparent: false,
    depthWrite: true,
    name: 'grass-wind',
  });
}

/**
 * Scatter dense instanced grass tufts along shoulders, hillsides and shortcut edges.
 * `terrainHeight(x,z)` supplies ground elevation; points outside the terrain or too close to the
 * carriageway / shortcut lanes are skipped. Returns an update/dispose handle.
 */
export function addGrassField(root, {
  samples,
  halfWidth,
  terrainHeight,
  shortcuts = [],
  count = 7000,
  seed = 4711,
  bladeHeight = 1.0,
  palette = {},
  wind = 1.0,
  sss = 0.6,
  sunDir,
  sunColor,
  roadPad = 1.6,
  lateralMinExtra = 0.2,
  lateralMax = 22,
  falloff = 1.5,
  tuftScale = [0.65, 1.35],
  cardFrac = 0.42,
  sides = [1, -1],
  shortcutEdgeFrac = 0.2,
  skip = null,
  scatter = null,
  castShadow = false,
  name = 'grass-field',
} = {}) {
  const rng = seededRandom(seed);
  const N = samples.length;
  const items = [];
  const tmpColor = new THREE.Color();
  const tints = palette.tints || [
    [0.86, 1.0, 0.72],
    [1.0, 0.96, 0.7],
    [0.78, 0.95, 0.8],
    [1.06, 1.0, 0.66],
    [0.9, 0.9, 0.86],
  ];
  const push = (x, z, y, s, card = rng() < cardFrac) => {
    if (!Number.isFinite(y)) return;
    if (skip && skip(x, z, y)) return;
    for (const sc of shortcuts) {
      if (distToShortcut(sc, x, z) < sc.halfWidth + 1.5) return;
    }
    const t = tints[Math.floor(rng() * tints.length)];
    items.push({ x, y, z, s, ry: rng() * Math.PI * 2, tint: t, card });
  };

  if (scatter) {
    // Custom scatter: callback emits world-space tuft positions itself
    scatter((x, y, z, s = 1) => {
      if (!Number.isFinite(y)) return;
      if (skip && skip(x, z, y)) return;
      const t = tints[Math.floor(rng() * tints.length)];
      items.push({ x, y, z, s, ry: rng() * Math.PI * 2, tint: t, card: rng() < cardFrac });
    }, rng, count);
  } else if (N > 0 && terrainHeight) {
    const scCount = Math.floor(count * shortcutEdgeFrac);
    const mainCount = count - scCount;
    for (let i = 0; i < mainCount; i++) {
      const s = samples[Math.floor(rng() * N)];
      const side = sides[Math.floor(rng() * sides.length)];
      const lat = side * (halfWidth + roadPad + lateralMinExtra + Math.pow(rng(), falloff) * lateralMax);
      const along = (rng() - 0.5) * 3.0;
      const x = s.pos.x + s.right.x * lat + s.tangent.x * along;
      const z = s.pos.z + s.right.z * lat + s.tangent.z * along;
      const y = terrainHeight(x, z);
      const sc = tuftScale[0] + Math.pow(rng(), 1.4) * (tuftScale[1] - tuftScale[0]);
      push(x, z, y, sc);
    }
    if (scCount > 0 && shortcuts.length) {
      for (let i = 0; i < scCount; i++) {
        const sc0 = shortcuts[Math.floor(rng() * shortcuts.length)];
        const S = sc0.samples;
        const s = S[Math.floor(rng() * S.length)];
        const side = rng() > 0.5 ? 1 : -1;
        const lat = side * (sc0.halfWidth + 0.35 + Math.pow(rng(), 1.3) * 7.5);
        const x = s.pos.x + s.right.x * lat;
        const z = s.pos.z + s.right.z * lat;
        const y = terrainHeight(x, z);
        const scale = tuftScale[0] + Math.pow(rng(), 1.4) * (tuftScale[1] - tuftScale[0]);
        push(x, z, y, scale, rng() < cardFrac * 0.5);
      }
    }
  }

  if (!items.length) return { mesh: null, meshes: [], count: 0, update: () => {}, dispose: () => {} };

  // Layer 1: solid-arc geometry tufts (low, dense carpet).  Layer 2: crossed blade cards (tall foliage).
  const tuftGeo = buildTuftGeometry({ blades: 4, segs: 3, height: bladeHeight, width: 0.085 * bladeHeight });
  const cardGeo = buildCardGeometry({ pairs: 3, height: bladeHeight * 1.55, width: 0.3 * bladeHeight, segs: 3 });
  const timeUniform = { value: 0 };
  const mat = createGrassMaterial({
    rootColor: palette.root || [0.17, 0.18, 0.05],
    midColor: palette.mid || [0.3, 0.42, 0.1],
    tipColor: palette.tip || [0.72, 0.8, 0.28],
    wind,
    bladeHeight,
    sss,
    sunDir: sunDir || [0.45, 0.72, 0.4],
    sunColor: sunColor || [1.0, 0.86, 0.52],
    timeUniform,
  });
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const buildLayer = (list, geo, layerName, tall) => {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.name = layerName;
    list.forEach((it, i) => {
      q.setFromAxisAngle(up, it.ry);
      // Sink the base a few centimetres into the ground so slopes never show a gap under a tuft
      pos.set(it.x, it.y - 0.04 - (tall ? 0.02 : 0), it.z);
      const sy = tall ? it.s : it.s * (0.85 + (i % 7) * 0.045);
      scl.set(it.s, sy, it.s);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
      tmpColor.setRGB(it.tint[0], it.tint[1], it.tint[2]);
      mesh.setColorAt(i, tmpColor);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = castShadow && tall;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false; // instances span the whole route
    root.add(mesh);
    return mesh;
  };
  const tuftItems = items.filter((it) => !it.card);
  const cardItems = items.filter((it) => it.card);
  const meshes = [];
  const tuftMesh = tuftItems.length ? buildLayer(tuftItems, tuftGeo, name, false) : null;
  const cardMesh = cardItems.length ? buildLayer(cardItems, cardGeo, `${name}-cards`, true) : null;
  if (tuftMesh) meshes.push(tuftMesh);
  if (cardMesh) meshes.push(cardMesh);
  if (!tuftItems.length) tuftGeo.dispose();
  if (!cardItems.length) cardGeo.dispose();

  return {
    mesh: tuftMesh || cardMesh,
    meshes,
    count: items.length,
    tufts: tuftItems.length,
    cards: cardItems.length,
    timeUniform,
    update(time) { timeUniform.value = time; },
    dispose() {
      for (const mm of meshes) root.remove(mm);
      tuftGeo.dispose();
      cardGeo.dispose();
      mat.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Wildflowers / tall reeds (instanced, cheap: 2 crossed quads + stem)
// ---------------------------------------------------------------------------
export function addWildflowers(root, {
  samples,
  halfWidth,
  terrainHeight,
  shortcuts = [],
  count = 420,
  seed = 9137,
  colors = [0xffffff, 0xffe066, 0xff8fb1, 0xb48bff, 0xff9f43],
  height = [0.55, 1.15],
  roadPad = 1.8,
  lateralMax = 16,
  skip = null,
  name = 'wildflowers',
} = {}) {
  const rng = seededRandom(seed);
  const N = samples.length;
  if (!N || !terrainHeight) return { count: 0, update: () => {}, dispose: () => {} };
  const blade = buildTuftGeometry({ blades: 2, segs: 2, height: 1.0, width: 0.09 });
  // Flower head: small octahedron perched on top of the stems
  const headGeo = new THREE.OctahedronGeometry(0.11, 0);
  headGeo.scale(1.2, 0.7, 1.2);
  const headPos = headGeo.attributes.position;
  for (let i = 0; i < headPos.count; i++) headPos.setY(i, headPos.getY(i) + 1.0);
  // merge manually (both non-indexed / small): use a single instanced pair sharing the same matrix
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.0, side: THREE.DoubleSide });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x4a6b28, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide });

  const items = [];
  let guard = 0;
  while (items.length < count && guard++ < count * 4) {
    const s = N ? samples[Math.floor(rng() * N)] : null;
    if (!s) break;
    const side = rng() > 0.5 ? 1 : -1;
    const lat = side * (halfWidth + roadPad + Math.pow(rng(), 1.6) * lateralMax);
    const x = s.pos.x + s.right.x * lat + (rng() - 0.5) * 2.2;
    const z = s.pos.z + s.right.z * lat + (rng() - 0.5) * 2.2;
    const y = terrainHeight(x, z);
    if (!Number.isFinite(y)) continue;
    if (skip && skip(x, z, y)) continue;
    let blocked = false;
    for (const sc of shortcuts) if (distToShortcut(sc, x, z) < sc.halfWidth + 1.2) { blocked = true; break; }
    if (blocked) continue;
    items.push({ x, y, z, s: height[0] + rng() * (height[1] - height[0]), ry: rng() * Math.PI * 2, c: colors[Math.floor(rng() * colors.length)] });
  }
  if (!items.length) { blade.dispose(); headGeo.dispose(); flowerMat.dispose(); stemMat.dispose(); return { count: 0, update: () => {}, dispose: () => {} }; }
  const stems = new THREE.InstancedMesh(blade, stemMat, items.length);
  const heads = new THREE.InstancedMesh(headGeo, flowerMat, items.length);
  stems.name = `${name}-stems`;
  heads.name = `${name}-heads`;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  items.forEach((it, i) => {
    q.setFromAxisAngle(up, it.ry);
    m.compose(new THREE.Vector3(it.x, it.y - 0.02, it.z), q, new THREE.Vector3(it.s, it.s, it.s));
    stems.setMatrixAt(i, m);
    heads.setMatrixAt(i, m);
    col.setHex(it.c);
    heads.setColorAt(i, col);
  });
  stems.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;
  if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
  heads.castShadow = false;
  root.add(stems, heads);
  return {
    count: items.length,
    update: () => {},
    dispose() {
      root.remove(stems, heads);
      blade.dispose();
      headGeo.dispose();
      flowerMat.dispose();
      stemMat.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Shrubs (rounded low bushes framing the road edge)
// ---------------------------------------------------------------------------
export function addShrubs(root, {
  samples,
  halfWidth,
  terrainHeight,
  shortcuts = [],
  count = 160,
  seed = 2291,
  colors = [0x3f6b2a, 0x4f7a30, 0x355c26, 0x6b7f34, 0x56762f],
  roadPad = 2.6,
  lateralMax = 14,
  size = [0.7, 1.7],
  skip = null,
  name = 'shrubs',
} = {}) {
  const rng = seededRandom(seed);
  const N = samples.length;
  if (!N || !terrainHeight) return { count: 0, update: () => {}, dispose: () => {} };
  const geo = new THREE.IcosahedronGeometry(1, 1);
  // Squash the bottom half so bushes sit like domes on the ground
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setY(i, y < 0 ? y * 0.25 : y * 0.82);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.0, flatShading: true });
  const items = [];
  let guard = 0;
  while (items.length < count && guard++ < count * 5) {
    const s = samples[Math.floor(rng() * N)];
    const side = rng() > 0.5 ? 1 : -1;
    const lat = side * (halfWidth + roadPad + Math.pow(rng(), 1.32) * lateralMax);
    const x = s.pos.x + s.right.x * lat + (rng() - 0.5) * 3.4;
    const z = s.pos.z + s.right.z * lat + (rng() - 0.5) * 3.4;
    const y = terrainHeight(x, z);
    if (!Number.isFinite(y)) continue;
    if (skip && skip(x, z, y)) continue;
    let blocked = false;
    for (const sc of shortcuts) if (distToShortcut(sc, x, z) < sc.halfWidth + 2.4) { blocked = true; break; }
    if (blocked) continue;
    const s0 = size[0] + rng() * (size[1] - size[0]);
    items.push({ x, y: y + s0 * 0.35, z, ry: rng() * Math.PI * 2, sx: s0 * (0.9 + rng() * 0.5), sy: s0 * (0.8 + rng() * 0.35), sz: s0 * (0.9 + rng() * 0.5), c: colors[Math.floor(rng() * colors.length)] });
  }
  if (!items.length) { geo.dispose(); mat.dispose(); return { count: 0, update: () => {}, dispose: () => {} }; }
  const inst = new THREE.InstancedMesh(geo, mat, items.length);
  inst.name = name;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  items.forEach((it, i) => {
    q.setFromAxisAngle(up, it.ry);
    m.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.sx, it.sy, it.sz));
    inst.setMatrixAt(i, m);
    col.setHex(it.c);
    inst.setColorAt(i, col);
  });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.castShadow = true;
  inst.receiveShadow = false;
  inst.frustumCulled = false;
  root.add(inst);
  return { count: items.length, update: () => {}, dispose() { root.remove(inst); geo.dispose(); mat.dispose(); } };
}

// ---------------------------------------------------------------------------
// Tokyo: clipped hedge planters along the barrier caps
// ---------------------------------------------------------------------------
export function addHedgeRow(root, samples, {
  halfWidth,
  y = 1.12,
  gaps = [],
  colors = [0x274a33, 0x2f5a3b, 0x21402c, 0x356446],
  seed = 6161,
} = {}) {
  const rng = seededRandom(seed);
  const N = samples.length;
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, flatShading: true });
  const items = [];
  const gapSet = new Set();
  for (const [a, b] of gaps) for (let i = a - 1; i <= b + 1; i++) gapSet.add(((i % N) + N) % N);
  for (let i = 0; i < N; i += 1) {
    if (gapSet.has(i)) continue;
    const s = samples[i];
    for (const side of [-1, 1]) {
      const lat = side * (halfWidth + 0.42);
      const count = 2;
      for (let k = 0; k < count; k++) {
        const along = (k - 0.5) * 1.4 + (rng() - 0.5) * 0.4;
        const x = s.pos.x + s.right.x * lat + s.tangent.x * along + (rng() - 0.5) * 0.14;
        const z = s.pos.z + s.right.z * lat + s.tangent.z * along + (rng() - 0.5) * 0.14;
        const sc = 0.42 + rng() * 0.14;
        items.push({ x, y: s.pos.y + y + sc * 0.32, z, ry: s.yaw + rng(), sx: sc * 0.85, sy: sc * 0.72, sz: sc * 0.85, c: colors[Math.floor(rng() * colors.length)] });
      }
    }
  }
  if (!items.length) { geo.dispose(); mat.dispose(); return { count: 0, update: () => {}, dispose: () => {} }; }
  const inst = new THREE.InstancedMesh(geo, mat, items.length);
  inst.name = 'tokyo-hedge-planters';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  items.forEach((it, i) => {
    q.setFromAxisAngle(up, it.ry);
    m.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.sx, it.sy, it.sz));
    inst.setMatrixAt(i, m);
    col.setHex(it.c);
    inst.setColorAt(i, col);
  });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.castShadow = false;
  inst.receiveShadow = false;
  inst.frustumCulled = false;
  root.add(inst);
  return { count: items.length, update: () => {}, dispose() { root.remove(inst); geo.dispose(); mat.dispose(); } };
}
