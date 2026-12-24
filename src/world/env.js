// PMREM environment maps generated from small procedural light scenes.
// Gives PBR clearcoat paint, glass, and wet asphalt crisp reflections without
// needing external HDR files.
import * as THREE from 'three';

function verticalGradientTexture(stops, w = 64, h = 256) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  stops.forEach(([offset, color]) => g.addColorStop(offset, color));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

function emissivePanel(scene, color, w, h, pos, rotY = 0, rotX = 0) {
  const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
  mat.color.multiplyScalar(4);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.set(rotX, rotY, 0);
  scene.add(mesh);
  return mesh;
}

function skySphere(scene, stops, radius = 40) {
  const tex = verticalGradientTexture(stops);
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 16), mat);
  scene.add(sky);
  return sky;
}

function buildSavannaEnvScene() {
  const scene = new THREE.Scene();
  skySphere(scene, [
    [0.0, '#2f7ddb'],
    [0.42, '#8fc4f2'],
    [0.55, '#f3e6c8'],
    [0.62, '#8a7a52'],
    [1.0, '#38401f'],
  ]);

  // Sun
  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(12, 10.2, 7.5) }),
  );
  sun.position.set(16, 18, -10);
  scene.add(sun);

  // Warm bounce + green ground bounce cards
  emissivePanel(scene, new THREE.Color(0.95, 0.72, 0.42), 22, 10, [-16, 3, 14], Math.PI * 0.75, 0.5);
  emissivePanel(scene, new THREE.Color(0.4, 0.5, 0.25), 26, 20, [0, -9, 0], 0, -Math.PI / 2);
  emissivePanel(scene, new THREE.Color(0.55, 0.75, 1.0), 18, 14, [14, 8, 16], -Math.PI * 0.8, 0.2);
  return scene;
}

function buildTokyoEnvScene() {
  const scene = new THREE.Scene();
  skySphere(scene, [
    [0.0, '#04070f'],
    [0.45, '#0a1326'],
    [0.55, '#16233d'],
    [0.62, '#070a12'],
    [1.0, '#030408'],
  ]);

  const C = (r, g, b) => new THREE.Color(r, g, b);
  // Rings of neon signs and window-light panels at different heights
  emissivePanel(scene, C(0.2, 0.85, 1.0), 9, 3, [-14, 7, -8], Math.PI / 2);
  emissivePanel(scene, C(1.0, 0.25, 0.55), 7, 2.2, [12, 5, -12], -Math.PI / 2);
  emissivePanel(scene, C(1.0, 0.62, 0.18), 8, 2.5, [-6, 4, 15], Math.PI);
  emissivePanel(scene, C(0.85, 0.9, 1.0), 10, 3, [15, 9, 6], -Math.PI * 0.7);
  emissivePanel(scene, C(0.35, 0.8, 1.0), 5, 8, [-15, 9, 7], Math.PI / 2);
  emissivePanel(scene, C(1.0, 0.35, 0.2), 5, 3, [7, 10, 14], Math.PI);
  // Warm window band (for glossy paint highlights)
  emissivePanel(scene, C(0.9, 0.72, 0.45), 12, 1.2, [16, 6, -4], -Math.PI / 2.2);
  emissivePanel(scene, C(0.9, 0.72, 0.45), 12, 1.2, [-16, 6, -2], Math.PI / 2.2);
  // Low road reflection (wet sheen)
  emissivePanel(scene, C(0.35, 0.5, 0.75), 30, 30, [0, -10, 0], 0, -Math.PI / 2);
  return scene;
}

function buildGarageEnvScene() {
  const scene = new THREE.Scene();
  skySphere(scene, [
    [0.0, '#1b2230'],
    [0.5, '#2a3242'],
    [0.56, '#3a4354'],
    [0.62, '#12161e'],
    [1.0, '#080a0e'],
  ]);
  const C = (v, warm = 1) => new THREE.Color(v * warm, v * (warm > 1 ? 0.93 : 1), v * (warm > 1 ? 0.82 : 1.05));
  // Overhead softboxes (long strips for crisp highlight lines on the car body)
  emissivePanel(scene, C(9, 1.05), 16, 2.2, [0, 15, -2], 0, Math.PI / 2);
  emissivePanel(scene, C(6, 1.0), 12, 3, [-15, 7, 0], Math.PI / 2);
  emissivePanel(scene, C(3.2, 0.9), 10, 5, [15, 5, 4], -Math.PI / 2);
  emissivePanel(scene, C(5, 1.0), 10, 2, [0, 6, -16], 0);
  emissivePanel(scene, C(1.4, 1.3), 14, 1.0, [0, 3, 16], Math.PI);
  emissivePanel(scene, new THREE.Color(0.16, 0.18, 0.22), 40, 40, [0, -6, 0], 0, -Math.PI / 2);
  return scene;
}

function buildForestEnvScene() {
  // Warm late-afternoon light filtered through a green/amber canopy
  const scene = new THREE.Scene();
  skySphere(scene, [
    [0.0, '#3a78c2'],
    [0.36, '#8fb7dd'],
    [0.5, '#f0dcae'],
    [0.6, '#6a6a3c'],
    [1.0, '#2a3318'],
  ]);
  const C = (r, g, b) => new THREE.Color(r, g, b);
  const sun = new THREE.Mesh(new THREE.SphereGeometry(2.4, 16, 12), new THREE.MeshBasicMaterial({ color: C(12, 9.4, 5.6) }));
  sun.position.set(14, 16, -12);
  scene.add(sun);
  // Amber maple bounce + deep green understory
  emissivePanel(scene, C(1.5, 0.72, 0.28), 18, 8, [-15, 4, 12], Math.PI * 0.75, 0.35);
  emissivePanel(scene, C(1.2, 0.45, 0.18), 14, 6, [15, 3, 10], -Math.PI * 0.7, 0.3);
  emissivePanel(scene, C(0.22, 0.3, 0.12), 30, 30, [0, -9, 0], 0, -Math.PI / 2);
  emissivePanel(scene, C(0.5, 0.72, 0.95), 16, 12, [10, 9, 16], -Math.PI * 0.8, 0.2);
  return scene;
}

function buildTownEnvScene() {
  // Crisp golden afternoon over terracotta roofs and warm plaster
  const scene = new THREE.Scene();
  skySphere(scene, [
    [0.0, '#2c6fc4'],
    [0.36, '#6fa8e0'],
    [0.5, '#f4dfb4'],
    [0.58, '#e2b077'],
    [0.66, '#8a6a4c'],
    [1.0, '#3a2f26'],
  ]);
  const C = (r, g, b) => new THREE.Color(r, g, b);
  const sun = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 12), new THREE.MeshBasicMaterial({ color: C(13, 10, 6.4) }));
  sun.position.set(17, 12, -8);
  scene.add(sun);
  // Warm terracotta facade cards + cream plaster highlights
  emissivePanel(scene, C(1.15, 0.66, 0.38), 14, 12, [-14, 5, -4], Math.PI / 2);
  emissivePanel(scene, C(1.3, 1.02, 0.72), 12, 10, [13, 5, -6], -Math.PI / 2);
  emissivePanel(scene, C(0.95, 0.52, 0.3), 15, 8, [0, 4, 14], Math.PI);
  emissivePanel(scene, C(0.55, 0.45, 0.36), 28, 28, [0, -8, 0], 0, -Math.PI / 2);
  return scene;
}

function buildCoastEnvScene() {
  // Bright Mediterranean noon: deep blue zenith, sea-blue ground bounce, hot sun
  const scene = new THREE.Scene();
  skySphere(scene, [
    [0.0, '#1a62cc'],
    [0.3, '#3f8fe6'],
    [0.46, '#9fd0f6'],
    [0.52, '#e9f5fd'],
    [0.56, '#1c6aa8'],
    [0.72, '#0f4f86'],
    [1.0, '#0a3a66'],
  ]);
  const C = (r, g, b) => new THREE.Color(r, g, b);
  // Sun kept at a moderate HDR level: glossy car paint still gets crisp highlights, but mirror-like
  // surfaces reflecting the env do not land far above 1.0 linear.
  const sun = new THREE.Mesh(new THREE.SphereGeometry(2.4, 16, 12), new THREE.MeshBasicMaterial({ color: C(8.5, 8.0, 6.8) }));
  sun.position.set(8, 20, -10);
  scene.add(sun);
  // Ocean glints (cyan strips near the horizon) + warm cliff bounce
  emissivePanel(scene, C(0.85, 1.35, 1.85), 24, 6, [0, 2, 16], Math.PI, 0.15);
  emissivePanel(scene, C(0.4, 0.9, 1.3), 18, 5, [-16, 1.5, -6], Math.PI / 2, 0.1);
  emissivePanel(scene, C(1.0, 0.9, 0.76), 14, 8, [15, 4, 4], -Math.PI / 2, 0.25);
  emissivePanel(scene, C(0.12, 0.42, 0.62), 32, 32, [0, -8, 0], 0, -Math.PI / 2);
  return scene;
}

const BUILDERS = {
  savanna: buildSavannaEnvScene,
  tokyo: buildTokyoEnvScene,
  garage: buildGarageEnvScene,
  forest: buildForestEnvScene,
  town: buildTownEnvScene,
  coast: buildCoastEnvScene,
};

/**
 * Create a PMREM environment texture for a given mood.
 * Returns { texture, dispose } — reuse for repeated builds of the same kind.
 */
export function createEnvironment(renderer, kind = 'savanna') {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = (BUILDERS[kind] || BUILDERS.savanna)();
  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();

  envScene.traverse((o) => {
    if (o.isMesh) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    }
  });

  return {
    texture: rt.texture,
    dispose: () => rt.dispose(),
  };
}
