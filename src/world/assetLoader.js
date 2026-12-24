// Optional GLB drop-in pipeline.
// Reads ./models/manifest.json and loads any configured .glb via GLTFLoader.
// Anything missing or failing silently falls back to the procedural 3D builders.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const BASE = (import.meta.env && import.meta.env.BASE_URL) || './';

function resolveModelUrl(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  const clean = String(url).replace(/^\.?\//, '');
  return `${BASE}models/${clean}`;
}

class AssetLoader {
  constructor() {
    this.manifest = {};
    this.models = new Map(); // key -> { scene, size: Vector3, ok }
    this.loadedKeys = [];
    this.failedKeys = [];
    this.ready = false;
    this.loader = new GLTFLoader();
  }

  async init() {
    let rawManifest = {};
    try {
      const res = await fetch(`${BASE}models/manifest.json`, { cache: 'no-store' });
      if (res.ok) rawManifest = await res.json();
    } catch {
      rawManifest = {};
    }
    this.manifest = rawManifest || {};

    const jobs = [];
    for (const [key, cfg] of Object.entries(this.manifest)) {
      const url = typeof cfg === 'string' ? cfg : cfg && cfg.url;
      if (!url || typeof url !== 'string' || !url.trim()) continue;
      jobs.push(this._loadOne(key, { url: url.trim(), ...(typeof cfg === 'object' ? cfg : {}) }));
    }
    await Promise.allSettled(jobs);
    this.ready = true;
    return this;
  }

  _loadOne(key, cfg) {
    return new Promise((resolve) => {
      const url = resolveModelUrl(cfg.url);
      this.loader.load(
        url,
        (gltf) => {
          const root = gltf.scene || (gltf.scenes && gltf.scenes[0]);
          if (!root) {
            this.failedKeys.push(key);
            resolve(null);
            return;
          }
          const model = this._normalize(root, cfg);
          this.models.set(key, { scene: model, size: model.userData.size, cfg });
          this.loadedKeys.push(key);
          resolve(model);
        },
        undefined,
        () => {
          this.failedKeys.push(key);
          resolve(null);
        },
      );
    });
  }

  /** Normalize orientation, scale (to target length in meters) and ground contact. */
  _normalize(root, cfg = {}) {
    const holder = new THREE.Group();
    holder.add(root);
    root.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    // Recenter on X/Z, drop to Y=0
    root.position.x -= center.x;
    root.position.z -= center.z;
    root.position.y -= box.min.y;

    // Optional rotation fix before measuring length
    const rotY = cfg.rotY ?? 0;
    if (rotY) root.rotation.y += THREE.MathUtils.degToRad(rotY);
    if (cfg.rotX) root.rotation.x += THREE.MathUtils.degToRad(cfg.rotX);

    const targetLength = cfg.length || (size.z > size.x ? size.z : size.x) || 4.6;
    const srcLength = Math.max(size.z, size.x, 0.001);
    const scale = cfg.scale || (cfg.length ? targetLength / srcLength : 1);
    root.scale.multiplyScalar(scale);

    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (o.material && o.material.envMapIntensity != null) {
          o.material.envMapIntensity = 1.0;
        }
      }
    });

    holder.userData.size = size.clone().multiplyScalar(scale);
    holder.userData.rawRoot = root;
    holder.userData.isGLB = true;
    return holder;
  }

  /** Get a fresh clone of a loaded model, or null when unavailable. */
  get(key) {
    const entry = this.models.get(key);
    if (!entry) return null;
    const clone = entry.scene.clone(true);
    clone.traverse((o) => {
      if (o.isMesh && o.material) o.material = o.material.clone();
    });
    return clone;
  }

  has(key) {
    return this.models.has(key);
  }

  config(key) {
    const entry = this.models.get(key);
    return entry ? entry.cfg : null;
  }

  statusText() {
    const n = this.loadedKeys.length;
    if (n > 0) return `GLB ×${n} + Procedural`;
    return 'Procedural 3D';
  }
}

export const assets = new AssetLoader();
