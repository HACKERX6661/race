// High-resolution procedural PBR CanvasTexture generators.
// All viewport rendering stays WebGL2; CanvasTexture is strictly for texture maps & sprite textures.
import * as THREE from 'three';

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Convert a greyscale height canvas into a tangent-space normal map CanvasTexture.
 * Returns null when pixel access is unavailable (e.g. headless stubs) so callers can fall back to bump.
 */
function heightCanvasToNormalTexture(heightCanvas, { strength = 2.0, repeat = [1, 1], anisotropy = 8 } = {}) {
  try {
    if (typeof ImageData === 'undefined') return null;
    const w = heightCanvas.width;
    const h = heightCanvas.height;
    const sctx = heightCanvas.getContext('2d');
    const src = sctx.getImageData(0, 0, w, h).data;
    const out = new ImageData(w, h);
    const dst = out.data;
    const at = (x, y) => src[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4]; // red channel = height
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // Sobel gradient (wrapping so the tile stays seamless)
        const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
        const l = at(x - 1, y), r = at(x + 1, y);
        const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
        const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
        const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
        const nx = -dx * (strength / 255) * 0.5;
        const ny = dy * (strength / 255) * 0.5; // flip Y for OpenGL-style normal maps
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const o = (y * w + x) * 4;
        dst[o] = Math.round((nx * inv * 0.5 + 0.5) * 255);
        dst[o + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        dst[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        dst[o + 3] = 255;
      }
    }
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').putImageData(out, 0, 0);
    return configureTex(new THREE.CanvasTexture(c), { srgb: false, repeat, anisotropy });
  } catch {
    return null;
  }
}

function configureTex(tex, { srgb = false, repeat = [1, 1], anisotropy = 8 } = {}) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * High-res asphalt road texture set:
 * albedo (grain, skid marks, crisp white dashed lane lines & shoulder lines),
 * roughness map (glossy tire tracks / wet streaks), and bump/normal height map.
 */
export function createAsphaltTextures({
  wet = false,
  laneCount = 5,
  repeat = [1, 20],
} = {}) {
  const w = 768;
  const h = 1536;
  const rng = seededRand(wet ? 77231 : 18391);

  const albC = document.createElement('canvas');
  albC.width = w;
  albC.height = h;
  const a = albC.getContext('2d');

  const roughC = document.createElement('canvas');
  roughC.width = w;
  roughC.height = h;
  const r = roughC.getContext('2d');

  const bumpC = document.createElement('canvas');
  bumpC.width = w;
  bumpC.height = h;
  const b = bumpC.getContext('2d');

  // ---- Base layers ----
  a.fillStyle = wet ? '#1c2230' : '#3a3b3f';
  a.fillRect(0, 0, w, h);

  // Roughness calibration: dry asphalt sits matte at ~0.82; the wet night deck is a damp ~0.54 base
  // whose polished racing lines drop to ~0.10.
  r.fillStyle = wet ? '#8a8a8a' : '#d2d2d2';
  r.fillRect(0, 0, w, h);

  b.fillStyle = '#808080';
  b.fillRect(0, 0, w, h);

  // Subtle large asphalt patches / resurfacing strips
  for (let i = 0; i < 18; i++) {
    const px = rng() * w;
    const py = rng() * h;
    const pw = 90 + rng() * 190;
    const ph = 140 + rng() * 320;
    a.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.055)';
    a.fillRect(px, py, pw, ph);

    r.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
    r.fillRect(px, py, pw, ph);
  }

  // Fine mineral aggregate grain
  for (let i = 0; i < 26000; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const g = rng();
    a.fillStyle = g > 0.5 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.11)';
    a.fillRect(x, y, 2, 2);

    const rv = g > 0.5 ? 145 : 100;
    r.fillStyle = `rgba(${rv},${rv},${rv},0.16)`;
    r.fillRect(x, y, 3, 3);

    const bv = g > 0.5 ? 160 : 96;
    b.fillStyle = `rgba(${bv},${bv},${bv},0.2)`;
    b.fillRect(x, y, 2, 2);
  }

  // Longitudinal hairline cracks & tar seams
  for (let i = 0; i < 10; i++) {
    let cx = rng() * w;
    let cy = rng() * h;
    a.strokeStyle = 'rgba(8,8,10,0.42)';
    a.lineWidth = 1.5 + rng() * 1.4;
    b.strokeStyle = 'rgba(40,40,40,0.5)';
    b.lineWidth = 2;
    a.beginPath();
    b.beginPath();
    a.moveTo(cx, cy);
    b.moveTo(cx, cy);
    for (let s = 0; s < 14; s++) {
      cx += (rng() - 0.5) * 26;
      cy += 14 + rng() * 30;
      a.lineTo(cx, cy);
      b.lineTo(cx, cy);
    }
    a.stroke();
    b.stroke();
  }

  // Width of the sandy/gravel shoulder strips painted on both texture edges
  const shoulderW = 46;

  // Weathered micro-cracks: short branching fractures radiating off the seams
  const crack = (x0, y0, len, ang, width, alpha) => {
    a.strokeStyle = `rgba(6,7,9,${alpha})`;
    a.lineWidth = width;
    b.strokeStyle = 'rgba(30,30,30,0.62)';
    b.lineWidth = width + 0.6;
    a.beginPath();
    b.beginPath();
    a.moveTo(x0, y0);
    b.moveTo(x0, y0);
    let x = x0;
    let y = y0;
    for (let s = 0; s < len; s++) {
      ang += (rng() - 0.5) * 0.9;
      x += Math.cos(ang) * (5 + rng() * 8);
      y += Math.sin(ang) * (5 + rng() * 8);
      a.lineTo(x, y);
      b.lineTo(x, y);
    }
    a.stroke();
    b.stroke();
    return { x, y };
  };
  for (let i = 0; i < 46; i++) {
    const px = shoulderW + rng() * (w - shoulderW * 2);
    const py = rng() * h;
    const ang = rng() * Math.PI * 2;
    const end = crack(px, py, 4 + Math.floor(rng() * 7), ang, 0.8 + rng() * 0.9, 0.34 + rng() * 0.26);
    if (rng() < 0.6) crack(end.x, end.y, 2 + Math.floor(rng() * 4), ang + (rng() - 0.5) * 2.2, 0.7, 0.3);
    if (rng() < 0.35) crack(px, py, 2 + Math.floor(rng() * 5), ang + (rng() > 0.5 ? 1 : -1) * (0.7 + rng() * 0.8), 0.7, 0.28);
  }

  // ---- Shoulders ----
  // Day: sandy/dusty gravel shoulders. Night: darker wet concrete strips.
  a.fillStyle = wet ? '#252c3a' : '#8e7b5e';
  a.fillRect(0, 0, shoulderW, h);
  a.fillRect(w - shoulderW, 0, shoulderW, h);
  // Rough, loose grit shoulders
  r.fillStyle = wet ? '#a4a4a4' : '#e6e6e6';
  r.fillRect(0, 0, shoulderW, h);
  r.fillRect(w - shoulderW, 0, shoulderW, h);
  // Soft dirt/gravel blend where the asphalt edge crumbles into the shoulder
  for (const side of [0, 1]) {
    const x0 = side === 0 ? -30 : w - shoulderW;
    const x1 = side === 0 ? shoulderW + 30 : w + 30;
    const g = a.createLinearGradient(x0, 0, x1, 0);
    if (side === 0) {
      g.addColorStop(0, wet ? 'rgba(37,44,58,1)' : 'rgba(142,123,94,1)');
      g.addColorStop(0.5, wet ? 'rgba(37,44,58,0.94)' : 'rgba(142,123,94,0.94)');
      g.addColorStop(1, wet ? 'rgba(37,44,58,0)' : 'rgba(142,123,94,0)');
    } else {
      g.addColorStop(0, wet ? 'rgba(37,44,58,0)' : 'rgba(142,123,94,0)');
      g.addColorStop(0.5, wet ? 'rgba(37,44,58,0.94)' : 'rgba(142,123,94,0.94)');
      g.addColorStop(1, wet ? 'rgba(37,44,58,1)' : 'rgba(142,123,94,1)');
    }
    a.fillStyle = g;
    a.fillRect(side === 0 ? 0 : w - shoulderW - 30, 0, shoulderW + 30, h);
  }

  // Shoulder gravel speckle (fine grit + pebbles that also poke out of the normal map)
  for (let i = 0; i < 5200; i++) {
    const side = rng() > 0.5 ? 0 : w - shoulderW;
    const sx = side + rng() * shoulderW;
    const sy = rng() * h;
    const big = rng() > 0.7;
    const sz = big ? 3 : 2;
    a.fillStyle = wet ? 'rgba(255,255,255,0.06)' : (rng() > 0.45 ? 'rgba(255,240,210,0.2)' : 'rgba(58,44,30,0.24)');
    a.fillRect(sx, sy, sz, sz);
    const bv = rng() > 0.5 ? 178 : 86;
    b.fillStyle = `rgba(${bv},${bv},${bv},0.42)`;
    b.fillRect(sx, sy, sz, sz);
  }

  // ---- Skid marks & tire wear tracks ----
  const laneW = (w - shoulderW * 2) / (laneCount - 1); // laneCount-1 = number of lanes across 4 lanes (5 lines)
  const numLanes = laneCount - 1;
  const lanePx = (w - shoulderW * 2) / numLanes;

  // Darker, glossier tire tracks per lane (two wheel paths per lane)
  for (let l = 0; l < numLanes; l++) {
    const laneCenter = shoulderW + (l + 0.5) * lanePx;
    for (const offset of [-lanePx * 0.21, lanePx * 0.21]) {
      const tx = laneCenter + offset;

      // Albedo wear band
      const ag = a.createLinearGradient(tx - 26, 0, tx + 26, 0);
      ag.addColorStop(0, 'rgba(0,0,0,0)');
      ag.addColorStop(0.5, wet ? 'rgba(6,8,12,0.42)' : 'rgba(16,14,13,0.28)');
      ag.addColorStop(1, 'rgba(0,0,0,0)');
      a.fillStyle = ag;
      a.fillRect(tx - 26, 0, 52, h);

      // Roughness: glossy wet track / worn polish track
      const rg = r.createLinearGradient(tx - 24, 0, tx + 24, 0);
      rg.addColorStop(0, 'rgba(40,40,40,0)');
      // Wet: polished glassy water film (~0.10). Dry: burnished but still fairly matte (~0.68).
      rg.addColorStop(0.5, wet ? 'rgba(22,22,22,0.9)' : 'rgba(172,172,172,0.7)');
      rg.addColorStop(1, 'rgba(40,40,40,0)');
      r.fillStyle = rg;
      r.fillRect(tx - 24, 0, 48, h);
    }

    // Occasional curved rubber skid marks (drift/burnout streaks)
    for (let s = 0; s < 4; s++) {
      if (rng() > 0.62) continue;
      const sx = shoulderW + rng() * (w - shoulderW * 2);
      const sy = rng() * h;
      const len = 90 + rng() * 260;
      const drift = (rng() - 0.5) * 90;
      a.strokeStyle = 'rgba(8,8,9,0.5)';
      a.lineWidth = 4 + rng() * 4;
      a.lineCap = 'round';
      a.beginPath();
      a.moveTo(sx, sy);
      a.quadraticCurveTo(sx + drift * 0.4, sy + len * 0.5, sx + drift, sy + len);
      a.stroke();

      a.strokeStyle = 'rgba(8,8,9,0.34)';
      a.lineWidth = 3 + rng() * 3;
      a.beginPath();
      a.moveTo(sx + 14, sy + 4);
      a.quadraticCurveTo(sx + 14 + drift * 0.4, sy + len * 0.5, sx + 14 + drift, sy + len);
      a.stroke();

      r.strokeStyle = 'rgba(30,30,30,0.6)';
      r.lineWidth = 7;
      r.beginPath();
      r.moveTo(sx, sy);
      r.quadraticCurveTo(sx + drift * 0.4, sy + len * 0.5, sx + drift, sy + len);
      r.stroke();
    }
  }

  // Night (wet) deck: push the whole surface darker first so markings + reflections carry the scene
  if (wet) {
    a.fillStyle = 'rgba(4,7,14,0.46)';
    a.fillRect(0, 0, w, h);
  }

  // ---- Road markings ----
  const drawLine = (x, y, lw, lh, color) => {
    a.fillStyle = color;
    a.fillRect(x, y, lw, lh);
    // Paint is slightly smoother than raw asphalt
    r.fillStyle = wet ? 'rgba(120,120,120,0.9)' : 'rgba(150,150,150,0.85)';
    r.fillRect(x, y, lw, lh);
  };

  // Crisp solid white edge / shoulder lines
  const edgeW = wet ? 14 : 12;
  drawLine(shoulderW + 8, 0, edgeW, h, wet ? '#ffffff' : '#f2f0e8');
  drawLine(w - shoulderW - 8 - edgeW, 0, edgeW, h, wet ? '#ffffff' : '#f2f0e8');

  // Lane divider lines (white dashed for inner lanes, double amber center)
  const centerLineIndex = Math.floor(laneCount / 2);
  for (let i = 1; i < laneCount - 1; i++) {
    const lx = shoulderW + i * lanePx;
    if (i === centerLineIndex) {
      // Double amber/gold center line
      drawLine(lx - 12, 0, 7, h, wet ? '#ffc633' : '#f6c344');
      drawLine(lx + 5, 0, 7, h, wet ? '#ffc633' : '#f6c344');
    } else {
      // Dashed crisp white lane dividers
      const dashH = 128;
      const gapH = 96;
      const dashW = wet ? 12 : 10;
      for (let y = -dashH; y < h; y += dashH + gapH) {
        drawLine(lx - dashW / 2, y + 22, dashW, dashH, wet ? '#ffffff' : '#f4f7fc');
      }
    }
  }

  // Night (wet) deck: red/white rumble strips along both road edges
  if (wet) {
    const rw = 16;
    const seg = 64;
    for (let y = 0; y < h; y += seg * 2) {
      for (const side of [0, 1]) {
        const x = side === 0 ? shoulderW - rw - 6 : w - shoulderW + 6;
        const first = side === 0 ? '#c9242e' : '#eef2f8';
        const second = side === 0 ? '#eef2f8' : '#c9242e';
        a.fillStyle = first;
        a.fillRect(x, y, rw, seg);
        a.fillStyle = second;
        a.fillRect(x, y + seg, rw, seg);
      }
    }
  }

  // Wet night reflective sheen patches along the road (roughness only)
  if (wet) {
    for (let i = 0; i < 42; i++) {
      const px = shoulderW + rng() * (w - shoulderW * 2);
      const py = rng() * h;
      const pw = 30 + rng() * 120;
      const ph = 80 + rng() * 260;
      const g = r.createRadialGradient(px, py, 4, px, py, Math.max(pw, ph) * 0.55);
      g.addColorStop(0, 'rgba(12,12,12,0.7)');
      g.addColorStop(1, 'rgba(60,60,60,0)');
      r.fillStyle = g;
      r.fillRect(px - pw, py - ph, pw * 2, ph * 2);
    }
  }

  const map = configureTex(new THREE.CanvasTexture(albC), { srgb: true, repeat });
  const roughnessMap = configureTex(new THREE.CanvasTexture(roughC), { srgb: false, repeat });
  const bumpMap = configureTex(new THREE.CanvasTexture(bumpC), { srgb: false, repeat });
  // Tangent-space normal map from the bump height canvas (null if pixel readback is unavailable)
  const normalMap = heightCanvasToNormalTexture(bumpC, { strength: 2.2, repeat });

  return {
    map,
    roughnessMap,
    bumpMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      bumpMap.dispose();
      if (normalMap) normalMap.dispose();
    },
  };
}

/** Red/white racing curb texture + bump */
export function createCurbTexture({ repeat = [1, 40] } = {}) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const seg = 32;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#e5e7eb' : '#dc2626';
    ctx.fillRect(0, i * seg, 128, seg);
  }
  // Grime & wear
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.08)';
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 3, 3);
  }
  // Edge shading
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, 0, 6, 128);
  ctx.fillRect(122, 0, 6, 128);

  const map = configureTex(new THREE.CanvasTexture(c), { srgb: true, repeat, anisotropy: 4 });
  return { map, dispose: () => map.dispose() };
}

/** Galvanized corrugated guardrail PBR set */
export function createGuardrailTextures({ repeat = [1, 30] } = {}) {
  const w = 256;
  const h = 128;
  const alb = document.createElement('canvas');
  alb.width = w;
  alb.height = h;
  const a = alb.getContext('2d');

  const rough = document.createElement('canvas');
  rough.width = w;
  rough.height = h;
  const r = rough.getContext('2d');

  const bump = document.createElement('canvas');
  bump.width = w;
  bump.height = h;
  const b = bump.getContext('2d');

  // Vertical gradient gives the classic W-beam corrugated highlight/shadow
  const ag = a.createLinearGradient(0, 0, 0, h);
  ag.addColorStop(0.0, '#6c7480');
  ag.addColorStop(0.2, '#d7dde6');
  ag.addColorStop(0.42, '#8a93a1');
  ag.addColorStop(0.6, '#e2e7ef');
  ag.addColorStop(0.8, '#737c88');
  ag.addColorStop(1.0, '#505862');
  a.fillStyle = ag;
  a.fillRect(0, 0, w, h);

  const rg = r.createLinearGradient(0, 0, 0, h);
  rg.addColorStop(0.0, '#666');
  rg.addColorStop(0.2, '#3c3c3c');
  rg.addColorStop(0.42, '#6e6e6e');
  rg.addColorStop(0.6, '#383838');
  rg.addColorStop(1.0, '#747474');
  r.fillStyle = rg;
  r.fillRect(0, 0, w, h);

  const bg = b.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, '#303030');
  bg.addColorStop(0.2, '#f0f0f0');
  bg.addColorStop(0.42, '#5a5a5a');
  bg.addColorStop(0.6, '#f0f0f0');
  bg.addColorStop(1.0, '#282828');
  b.fillStyle = bg;
  b.fillRect(0, 0, w, h);

  // Bolts & grime
  for (let i = 0; i < 120; i++) {
    a.fillStyle = 'rgba(40,30,20,0.12)';
    a.fillRect(Math.random() * w, Math.random() * h, 4, 2);
  }
  for (let x = 32; x < w; x += 64) {
    a.fillStyle = 'rgba(30,34,40,0.55)';
    a.beginPath();
    a.arc(x, h * 0.5, 4, 0, Math.PI * 2);
    a.fill();
  }

  const map = configureTex(new THREE.CanvasTexture(alb), { srgb: true, repeat });
  const roughnessMap = configureTex(new THREE.CanvasTexture(rough), { srgb: false, repeat });
  const bumpMap = configureTex(new THREE.CanvasTexture(bump), { srgb: false, repeat });
  return {
    map,
    roughnessMap,
    bumpMap,
    dispose: () => { map.dispose(); roughnessMap.dispose(); bumpMap.dispose(); },
  };
}

/** Crisp high-res skyscraper window grid set (albedo + emissive + roughness) */
export function createSkyscraperTextures(variant = 0) {
  const w = 512;
  const h = 1024;
  const colC = document.createElement('canvas');
  colC.width = w;
  colC.height = h;
  const c = colC.getContext('2d');

  const emC = document.createElement('canvas');
  emC.width = w;
  emC.height = h;
  const e = emC.getContext('2d');

  const roughC = document.createElement('canvas');
  roughC.width = w;
  roughC.height = h;
  const r = roughC.getContext('2d');

  // Dark charcoal / navy facade base — towers read as night silhouettes, not bright grids
  const facades = ['#0a0e17', '#0c1220', '#0b0f1a', '#080b13'];
  c.fillStyle = facades[variant % facades.length];
  c.fillRect(0, 0, w, h);

  // Architectural spandrels & vertical piers (largely unlit)
  c.fillStyle = 'rgba(120,145,190,0.05)';
  for (let y = 0; y < h; y += 16) c.fillRect(0, y, w, 2);
  c.fillStyle = 'rgba(0,0,0,0.55)';
  const cols = variant % 2 === 0 ? 20 : 26;
  const rows = 52;
  const cellW = w / cols;
  const cellH = h / rows;
  for (let i = 0; i <= cols; i += 5) {
    c.fillRect(i * cellW - 1.5, 0, 3, h);
  }

  // Emissive base black
  e.fillStyle = '#000';
  e.fillRect(0, 0, w, h);

  // Roughness: glass is smooth (dark), concrete is rough (light)
  r.fillStyle = '#d0d0d0';
  r.fillRect(0, 0, w, h);

  // Muted palettes: warm amber offices + a minority of cool cyan/blue accents
  const amberPal = ['#f3b866', '#e9a654', '#ffd08a', '#d9943f'];
  const coolPal = ['#63b7e6', '#8fd3f4', '#4f9fd6', '#a9dcf5'];
  const padX = 2.5;
  const padY = 2.5;

  for (let row = 1; row < rows - 1; row++) {
    if (row % 13 === 0) continue; // dark mechanical floor
    // Whole floors are sometimes dark, sometimes a busy "office block" → realistic clustering
    const floorSeed = Math.abs(Math.sin(row * 12.9898 + variant * 78.233) * 43758.5453) % 1;
    const blockLit = floorSeed > 0.74;
    const floorDark = floorSeed < 0.2;
    const baseProb = 0.1 + (((row * 17 + variant * 41) % 19) / 100);
    for (let col = 0; col < cols; col++) {
      const hash = Math.abs(Math.sin(row * 91.7 + col * 37.3 + variant * 19.1) * 43758.5453) % 1;
      const wx = col * cellW + padX;
      const wy = row * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      // Unlit glass pane (very dark navy-reflective)
      c.fillStyle = variant % 2 === 0 ? '#0d1522' : '#0b121d';
      c.fillRect(wx, wy, ww, wh);

      // Smooth glass roughness
      r.fillStyle = '#2e2e2e';
      r.fillRect(wx, wy, ww, wh);

      if (floorDark) continue;
      const litProb = blockLit ? 0.72 : baseProb;
      if (hash > litProb) continue;
      // About 1 in 4 lit windows is a cool cyan/blue accent; the rest are warm amber
      const isCool = (hash * 7.13 + row * 0.37 + variant * 0.61) % 1 < 0.26;
      const pal = isCool ? coolPal : amberPal;
      const colHex = pal[Math.floor(hash * 97 * pal.length) % pal.length];
      // Dimmer albedo + partial-alpha emissive so windows glow softly instead of reading as white tiles
      c.fillStyle = colHex;
      c.globalAlpha = 0.55;
      c.fillRect(wx, wy, ww, wh);
      c.globalAlpha = 1;
      e.fillStyle = colHex;
      e.globalAlpha = 0.62 + hash * 0.3;
      e.fillRect(wx, wy, ww, wh);
      e.globalAlpha = 1;
    }
  }

  const map = configureTex(new THREE.CanvasTexture(colC), { srgb: true, repeat: [1, 1], anisotropy: 4 });
  const emissiveMap = configureTex(new THREE.CanvasTexture(emC), { srgb: true, repeat: [1, 1], anisotropy: 4 });
  const roughnessMap = configureTex(new THREE.CanvasTexture(roughC), { srgb: false, repeat: [1, 1], anisotropy: 4 });

  return {
    map,
    emissiveMap,
    roughnessMap,
    dispose: () => { map.dispose(); emissiveMap.dispose(); roughnessMap.dispose(); },
  };
}

/** Rolling mountain / savanna high-res PBR terrain texture set */
export function createTerrainTextures({ repeat = [18, 18] } = {}) {
  const size = 512;
  const rng = seededRand(99231);

  const albC = document.createElement('canvas');
  albC.width = size;
  albC.height = size;
  const a = albC.getContext('2d');

  const roughC = document.createElement('canvas');
  roughC.width = size;
  roughC.height = size;
  const r = roughC.getContext('2d');

  const bumpC = document.createElement('canvas');
  bumpC.width = size;
  bumpC.height = size;
  const b = bumpC.getContext('2d');

  // Base savanna grass
  a.fillStyle = '#5f752e';
  a.fillRect(0, 0, size, size);
  r.fillStyle = '#ececec';
  r.fillRect(0, 0, size, size);
  b.fillStyle = '#7a7a7a';
  b.fillRect(0, 0, size, size);

  // Large organic grass / dry earth patches
  for (let i = 0; i < 140; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 18 + rng() * 60;
    const palette = ['#7c8f3a', '#97a044', '#b19646', '#8c6d3d', '#4f682a', '#c2a552'];
    const col = palette[Math.floor(rng() * palette.length)];
    const g = a.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, col + 'cc');
    g.addColorStop(1, col + '00');
    a.fillStyle = g;
    a.beginPath();
    a.arc(x, y, rad, 0, Math.PI * 2);
    a.fill();

    const rb = rng() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.12)';
    r.fillStyle = rb;
    r.beginPath();
    r.arc(x, y, rad * 0.8, 0, Math.PI * 2);
    r.fill();

    b.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.12)';
    b.beginPath();
    b.arc(x, y, rad * 0.7, 0, Math.PI * 2);
    b.fill();
  }

  // Fine grass blade & pebble speckle
  for (let i = 0; i < 16000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const bright = rng() > 0.48;
    a.fillStyle = bright ? 'rgba(225,214,140,0.16)' : 'rgba(28,38,16,0.18)';
    a.fillRect(x, y, 2, 4);
    b.fillStyle = bright ? 'rgba(190,190,190,0.26)' : 'rgba(70,70,70,0.26)';
    b.fillRect(x, y, 2, 3);
  }

  const map = configureTex(new THREE.CanvasTexture(albC), { srgb: true, repeat, anisotropy: 8 });
  const roughnessMap = configureTex(new THREE.CanvasTexture(roughC), { srgb: false, repeat, anisotropy: 8 });
  const bumpMap = configureTex(new THREE.CanvasTexture(bumpC), { srgb: false, repeat, anisotropy: 8 });
  return {
    map,
    roughnessMap,
    bumpMap,
    dispose: () => { map.dispose(); roughnessMap.dispose(); bumpMap.dispose(); },
  };
}

/** Neon billboard texture for Tokyo skyline */
export function createBillboardTexture(text, sub, bg, fg) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 512);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, 232, 488);

  // Horizontal scanline texture
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let y = 20; y < 500; y += 6) ctx.fillRect(12, y, 232, 2);

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 104px sans-serif';
  ctx.fillText(text, 128, 220);
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(sub, 128, 410);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Soft radial glow sprite texture (streetlamps / taillight halos / particles) */
export function createGlowTexture(inner = 'rgba(255,240,205,1)', mid = 'rgba(255,205,130,0.5)', outer = 'rgba(255,180,80,0)') {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, inner);
  g.addColorStop(0.4, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft billowy dust / smoke puff sprite: radial falloff warped by 4-octave value noise so every
 * particle has an irregular cloud edge and never reads as a square or a hard disc.
 * White RGB + noise alpha (particles tint it per material colour).
 */
export function createSmokeTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx && typeof ctx.createImageData === 'function' ? ctx.createImageData(size, size) : null;
  if (img && img.data) {
    const data = img.data;
    const hash = (x, y, s) => {
      let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      h ^= h >>> 16;
      return ((h >>> 0) % 100000) / 100000;
    };
    const vnoise = (x, y, s) => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const xf = x - xi;
      const yf = y - yi;
      const u = xf * xf * (3 - 2 * xf);
      const v = yf * yf * (3 - 2 * yf);
      const a = hash(xi, yi, s);
      const b = hash(xi + 1, yi, s);
      const c2 = hash(xi, yi + 1, s);
      const d = hash(xi + 1, yi + 1, s);
      return a + (b - a) * u + (c2 - a) * v + (a - b - c2 + d) * u * v;
    };
    const fbm = (x, y, s) => {
      let amp = 0.5;
      let f = 1;
      let sum = 0;
      let norm = 0;
      for (let o = 0; o < 4; o++) {
        sum += amp * vnoise(x * f, y * f, s + o * 17);
        norm += amp;
        amp *= 0.5;
        f *= 2.03;
      }
      return sum / norm;
    };
    const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
    const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = ((x + 0.5) / size) * 2 - 1;
        const ny = ((y + 0.5) / size) * 2 - 1;
        const r = Math.hypot(nx, ny);
        // Wobble the radial distance with low-frequency noise → billowy silhouette
        const warp = (fbm(nx * 1.6 + 3.1, ny * 1.6 + 7.7, 3) - 0.5) * 0.46;
        const rr = clamp01((r + warp) / 0.94);
        const body = Math.pow(1 - rr, 1.55);
        // Internal density variation (two octave sets) so the puff has soft lumps
        const lumps = fbm(nx * 2.7 + 11.3, ny * 2.7 + 5.9, 9);
        const fine = fbm(nx * 5.5 + 1.7, ny * 5.5 + 2.3, 23);
        let a = body * (0.42 + 0.62 * lumps) * (0.82 + 0.3 * fine);
        // Guarantee fully transparent borders
        a *= smooth(0.0, 0.14, 1 - r);
        a = clamp01(a * 1.35);
        const idx = (y * size + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  } else {
    // Very old canvas without ImageData: plain soft radial gradient (still border-free)
    const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2 - 2);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.3)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural 2x2 twill carbon fiber weave.
 * Returns albedo (`map`), tangent-space `normalMap` and `roughnessMap` CanvasTextures.
 * Safe: any canvas failure returns null and the material falls back to a dark metallic paint.
 */
export function createCarbonTextures({ size = 512, tows = 24, repeat = [8, 8] } = {}) {
  try {
    const rng = seededRand(4242);
    const cs = size / tows;

    const albC = document.createElement('canvas');
    const nrmC = document.createElement('canvas');
    const rghC = document.createElement('canvas');
    const hgtC = document.createElement('canvas');
    for (const c of [albC, nrmC, rghC, hgtC]) { c.width = size; c.height = size; }
    const a = albC.getContext('2d');
    const n = nrmC.getContext('2d');
    const r = rghC.getContext('2d');
    const h = hgtC.getContext('2d');
    if (!a || !n || !r || !h) return null;

    r.fillStyle = 'rgb(58,58,58)';
    r.fillRect(0, 0, size, size);
    h.fillStyle = 'rgb(60,60,60)';
    h.fillRect(0, 0, size, size);

    // Each tow is a rounded bundle: bright resin-rich crown in the middle, dark valleys at the edges.
    const drawTow = (ctx, x, y, w, hh, vertical, lo, hi) => {
      const g = vertical ? ctx.createLinearGradient(x, 0, x + w, 0) : ctx.createLinearGradient(0, y, 0, y + hh);
      const [r0, g0, b0] = lo;
      const [r1, g1, b1] = hi;
      g.addColorStop(0, `rgb(${r0},${g0},${b0})`);
      g.addColorStop(0.22, `rgb(${r1},${g1},${b1})`);
      g.addColorStop(0.5, `rgb(${(r1 + 6) | 0},${(g1 + 6) | 0},${(b1 + 8) | 0})`);
      g.addColorStop(0.78, `rgb(${r1},${g1},${b1})`);
      g.addColorStop(1, `rgb(${r0},${g0},${b0})`);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w + 0.6, hh + 0.6);
    };

    for (let cy = 0; cy < tows; cy++) {
      for (let cx = 0; cx < tows; cx++) {
        const warpOver = ((cx + cy) % 4) < 2;
        const x = cx * cs;
        const y = cy * cs;
        if (warpOver) {
          drawTow(a, x, y, cs, cs, true, [8, 9, 12], [60, 64, 74]);
          drawTow(h, x, y, cs, cs, true, [104, 104, 104], [228, 228, 228]);
          drawTow(r, x, y, cs, cs, true, [84, 84, 84], [98, 98, 98]);
        } else {
          // Weft passing under the warp tows: visibly darker and slightly rougher
          drawTow(a, x, y, cs, cs, false, [4, 5, 7], [28, 31, 38]);
          drawTow(h, x, y, cs, cs, false, [72, 72, 72], [166, 166, 166]);
          drawTow(r, x, y, cs, cs, false, [104, 104, 104], [122, 122, 122]);
        }
        // Fine fiber striations along the tow direction
        a.globalAlpha = 0.09;
        for (let k = 1; k < 5; k++) {
          a.fillStyle = rng() > 0.5 ? '#000' : '#fff';
          if (warpOver) a.fillRect(x + (cs * k) / 5, y, 1, cs);
          else a.fillRect(x, y + (cs * k) / 5, cs, 1);
        }
        a.globalAlpha = 1;
      }
    }

    // Subtle resin micro-variation
    for (let i = 0; i < 40; i++) {
      a.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.014)' : 'rgba(0,0,0,0.03)';
      const px = rng() * size, py = rng() * size;
      a.fillRect(px, py, 20 + rng() * 70, 6 + rng() * 22);
    }

    // Build the tangent-space normal map from the height canvas (central differences).
    const hd = h.getImageData(0, 0, size, size).data;
    const nd = n.createImageData(size, size);
    const strength = 2.6;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const xl = (x - 1 + size) % size;
        const xr = (x + 1) % size;
        const yu = (y - 1 + size) % size;
        const yd = (y + 1) % size;
        const hL = hd[(y * size + xl) * 4] / 255;
        const hR = hd[(y * size + xr) * 4] / 255;
        const hU = hd[(yu * size + x) * 4] / 255;
        const hD = hd[(yd * size + x) * 4] / 255;
        let nx = (hL - hR) * strength;
        let ny = (hU - hD) * strength;
        const nz = 1;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len; ny /= len;
        const o = (y * size + x) * 4;
        nd.data[o] = (nx * 0.5 + 0.5) * 255;
        nd.data[o + 1] = (ny * 0.5 + 0.5) * 255;
        nd.data[o + 2] = (nz / len * 0.5 + 0.5) * 255;
        nd.data[o + 3] = 255;
      }
    }
    n.putImageData(nd, 0, 0);

    const map = configureTex(new THREE.CanvasTexture(albC), { srgb: true, repeat, anisotropy: 8 });
    const normalMap = configureTex(new THREE.CanvasTexture(nrmC), { srgb: false, repeat, anisotropy: 8 });
    const roughnessMap = configureTex(new THREE.CanvasTexture(rghC), { srgb: false, repeat, anisotropy: 4 });
    return { map, normalMap, roughnessMap };
  } catch (err) {
    console.warn('[textures] carbon weave unavailable, using fallback finish', err);
    return null;
  }
}

/** Soft radial ring used for puddle ripples and wet splash sprites. */
export function createRippleTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(64, 64, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 64, 30, 0, Math.PI * 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/**
 * European town cobblestone setts: warm grey granite blocks with mortar joints,
 * worn wheel tracks (glossier), plus roughness + bump maps.
 */
export function createCobbleTextures({ repeat = [1, 1] } = {}) {
  const size = 512;
  const rng = seededRand(44107);
  const albC = document.createElement('canvas');
  albC.width = size; albC.height = size;
  const a = albC.getContext('2d');
  const roughC = document.createElement('canvas');
  roughC.width = size; roughC.height = size;
  const r = roughC.getContext('2d');
  const bumpC = document.createElement('canvas');
  bumpC.width = size; bumpC.height = size;
  const b = bumpC.getContext('2d');

  // Mortar / sand joints
  a.fillStyle = '#3f3a35';
  a.fillRect(0, 0, size, size);
  r.fillStyle = '#e9e9e9';
  r.fillRect(0, 0, size, size);
  b.fillStyle = '#383838';
  b.fillRect(0, 0, size, size);

  const palette = ['#8f8a82', '#7e7972', '#9a9389', '#86807a', '#716c68', '#a39a8c', '#8a8072', '#948b78', '#7b7468'];
  const rowH = 40;
  const stoneW = 58;
  let row = 0;
  for (let y0 = 0; y0 < size; y0 += rowH, row++) {
    const offset = row % 2 === 0 ? 0 : stoneW * 0.5;
    for (let x0 = -stoneW; x0 < size + stoneW; x0 += stoneW) {
      const sx = x0 + offset + 2;
      const sy = y0 + 2;
      const sw = stoneW - 4;
      const sh = rowH - 4;
      const col = palette[Math.floor(rng() * palette.length)];
      a.fillStyle = col;
      a.fillRect(sx, sy, sw, sh);
      // Bevel highlights / shadows
      a.fillStyle = 'rgba(255,255,255,0.13)';
      a.fillRect(sx, sy, sw, 3);
      a.fillStyle = 'rgba(0,0,0,0.22)';
      a.fillRect(sx, sy + sh - 4, sw, 4);
      a.fillRect(sx + sw - 3, sy, 3, sh);
      // Rounded pillow bump
      const bg = b.createRadialGradient(sx + sw / 2, sy + sh / 2, 2, sx + sw / 2, sy + sh / 2, sw * 0.62);
      bg.addColorStop(0, '#d2d2d2');
      bg.addColorStop(0.7, '#a2a2a2');
      bg.addColorStop(1, '#5c5c5c');
      b.fillStyle = bg;
      b.fillRect(sx, sy, sw, sh);
      // Roughness per stone (some polished by traffic)
      const rv = 130 + Math.floor(rng() * 55);
      r.fillStyle = `rgb(${rv},${rv},${rv})`;
      r.fillRect(sx, sy, sw, sh);
    }
  }

  // Fine grain speckle
  for (let i = 0; i < 5200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    a.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.12)';
    a.fillRect(x, y, 2, 2);
    b.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)';
    b.fillRect(x, y, 2, 2);
  }

  // Worn tire tracks (darker, smoother) at the wheel paths
  for (const u of [0.27, 0.73]) {
    const cx = u * size;
    const g = a.createLinearGradient(cx - 40, 0, cx + 40, 0);
    g.addColorStop(0, 'rgba(20,16,12,0)');
    g.addColorStop(0.5, 'rgba(20,16,12,0.2)');
    g.addColorStop(1, 'rgba(20,16,12,0)');
    a.fillStyle = g;
    a.fillRect(cx - 40, 0, 80, size);
    const rg = r.createLinearGradient(cx - 40, 0, cx + 40, 0);
    rg.addColorStop(0, 'rgba(40,40,40,0)');
    rg.addColorStop(0.5, 'rgba(40,40,40,0.55)');
    rg.addColorStop(1, 'rgba(40,40,40,0)');
    r.fillStyle = rg;
    r.fillRect(cx - 40, 0, 80, size);
  }

  const map = configureTex(new THREE.CanvasTexture(albC), { srgb: true, repeat, anisotropy: 8 });
  const roughnessMap = configureTex(new THREE.CanvasTexture(roughC), { srgb: false, repeat, anisotropy: 8 });
  const bumpMap = configureTex(new THREE.CanvasTexture(bumpC), { srgb: false, repeat, anisotropy: 8 });
  return { map, roughnessMap, bumpMap, dispose: () => { map.dispose(); roughnessMap.dispose(); bumpMap.dispose(); } };
}

/** Damp forest floor: moss, pine needles and scattered autumn leaf litter. */
export function createForestFloorTextures({ repeat = [1, 1] } = {}) {
  const size = 512;
  const rng = seededRand(80917);
  const albC = document.createElement('canvas');
  albC.width = size; albC.height = size;
  const a = albC.getContext('2d');
  const roughC = document.createElement('canvas');
  roughC.width = size; roughC.height = size;
  const r = roughC.getContext('2d');
  const bumpC = document.createElement('canvas');
  bumpC.width = size; bumpC.height = size;
  const b = bumpC.getContext('2d');

  a.fillStyle = '#414d28';
  a.fillRect(0, 0, size, size);
  r.fillStyle = '#ededed';
  r.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);

  const blotches = ['#55602f', '#4b5a2a', '#6b5a30', '#7c5a2c', '#33401f', '#5e6a33', '#6f5226', '#2c381b'];
  for (let i = 0; i < 170; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 12 + rng() * 54;
    const col = blotches[Math.floor(rng() * blotches.length)];
    const g = a.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, col + 'd9');
    g.addColorStop(1, col + '00');
    a.fillStyle = g;
    a.beginPath();
    a.arc(x, y, rad, 0, Math.PI * 2);
    a.fill();
    b.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.1)';
    b.beginPath();
    b.arc(x, y, rad * 0.7, 0, Math.PI * 2);
    b.fill();
  }

  // Fallen leaves: short angled strokes in autumn colours
  const leafCols = ['#d9622b', '#e08a2e', '#b23a2a', '#e3b23c', '#c9742a', '#a3542a', '#f0c04a'];
  for (let i = 0; i < 1500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const ang = rng() * Math.PI;
    const len = 4 + rng() * 6;
    a.strokeStyle = leafCols[Math.floor(rng() * leafCols.length)];
    a.globalAlpha = 0.5 + rng() * 0.4;
    a.lineWidth = 1.6 + rng() * 1.8;
    a.beginPath();
    a.moveTo(x, y);
    a.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    a.stroke();
    b.strokeStyle = 'rgba(255,255,255,0.25)';
    b.lineWidth = 2;
    b.beginPath();
    b.moveTo(x, y);
    b.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    b.stroke();
  }
  a.globalAlpha = 1;

  // Twigs & grass flecks
  for (let i = 0; i < 520; i++) {
    const x = rng() * size;
    const y = rng() * size;
    a.fillStyle = rng() > 0.45 ? 'rgba(190,180,110,0.22)' : 'rgba(20,26,10,0.3)';
    a.fillRect(x, y, 2, 3 + rng() * 4);
    b.fillStyle = rng() > 0.5 ? 'rgba(200,200,200,0.3)' : 'rgba(60,60,60,0.3)';
    b.fillRect(x, y, 2, 3);
  }

  // Damp patches (glossier)
  for (let i = 0; i < 26; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 18 + rng() * 40;
    const g = r.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, 'rgba(70,70,70,0.6)');
    g.addColorStop(1, 'rgba(70,70,70,0)');
    r.fillStyle = g;
    r.beginPath();
    r.arc(x, y, rad, 0, Math.PI * 2);
    r.fill();
  }

  const map = configureTex(new THREE.CanvasTexture(albC), { srgb: true, repeat, anisotropy: 8 });
  const roughnessMap = configureTex(new THREE.CanvasTexture(roughC), { srgb: false, repeat, anisotropy: 8 });
  const bumpMap = configureTex(new THREE.CanvasTexture(bumpC), { srgb: false, repeat, anisotropy: 8 });
  return { map, roughnessMap, bumpMap, dispose: () => { map.dispose(); roughnessMap.dispose(); bumpMap.dispose(); } };
}

export function createFacadeTexture(variant = 0) {
  const w = 256;
  const h = 512;
  const rng = seededRand(6100 + variant * 977);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Stucco base (tinted per building by instance colour)
  ctx.fillStyle = '#f1e8da';
  ctx.fillRect(0, 0, w, h);

  // Plaster mottling
  for (let i = 0; i < 90; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const rad = 10 + rng() * 40;
    const g = ctx.createRadialGradient(x, y, 1, x, y, rad);
    const light = rng() > 0.5;
    g.addColorStop(0, light ? 'rgba(255,255,255,0.16)' : 'rgba(110,90,70,0.10)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stone base course
  ctx.fillStyle = '#b7ad9c';
  ctx.fillRect(0, h - 46, w, 46);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let x = 0; x < w; x += 32) ctx.fillRect(x, h - 46, 2, 46);
  ctx.fillRect(0, h - 46, w, 3);

  // Cornice
  ctx.fillStyle = '#d9cdb8';
  ctx.fillRect(0, 0, w, 14);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 14, w, 4);

  const shutterCols = ['#5f7259', '#7a5a4a', '#4f6a7a', '#7d6b4f'];
  const shutter = shutterCols[variant % shutterCols.length];
  const cols = 3;
  const rows = 3;
  const topY = 38;
  const rowH = 138;
  const colW = w / cols;

  const drawWindow = (cx, cy, ww, wh, withShutters) => {
    // Recess shadow
    ctx.fillStyle = 'rgba(40,30,20,0.28)';
    ctx.fillRect(cx - ww / 2 - 4, cy - wh / 2 - 4, ww + 8, wh + 8);
    // Frame
    ctx.fillStyle = '#f7f0e3';
    ctx.fillRect(cx - ww / 2 - 2, cy - wh / 2 - 2, ww + 4, wh + 4);
    // Glass
    const gg = ctx.createLinearGradient(0, cy - wh / 2, 0, cy + wh / 2);
    gg.addColorStop(0, '#43536b');
    gg.addColorStop(0.45, '#26303f');
    gg.addColorStop(1, '#171c25');
    ctx.fillStyle = gg;
    ctx.fillRect(cx - ww / 2, cy - wh / 2, ww, wh);
    // Mullions
    ctx.fillStyle = '#f1e9db';
    ctx.fillRect(cx - 1.5, cy - wh / 2, 3, wh);
    ctx.fillRect(cx - ww / 2, cy - 1.5, ww, 3);
    // Sky reflection wedge
    ctx.fillStyle = 'rgba(190,215,240,0.22)';
    ctx.beginPath();
    ctx.moveTo(cx - ww / 2, cy - wh / 2);
    ctx.lineTo(cx - ww / 2 + ww * 0.45, cy - wh / 2);
    ctx.lineTo(cx - ww / 2, cy - wh / 2 + wh * 0.45);
    ctx.closePath();
    ctx.fill();
    if (withShutters) {
      ctx.fillStyle = shutter;
      ctx.fillRect(cx - ww / 2 - 16, cy - wh / 2 - 2, 14, wh + 4);
      ctx.fillRect(cx + ww / 2 + 2, cy - wh / 2 - 2, 14, wh + 4);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let y = cy - wh / 2 + 4; y < cy + wh / 2; y += 8) {
        ctx.fillRect(cx - ww / 2 - 15, y, 12, 2);
        ctx.fillRect(cx + ww / 2 + 3, y, 12, 2);
      }
    }
    // Sill
    ctx.fillStyle = '#e4d8c3';
    ctx.fillRect(cx - ww / 2 - 8, cy + wh / 2 + 2, ww + 16, 5);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(cx - ww / 2 - 8, cy + wh / 2 + 7, ww + 16, 3);
  };

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cx = colW * (col + 0.5);
      const cy = topY + row * rowH + rowH * 0.42;
      const ww = row === 2 ? 30 : 34;
      const wh = row === 2 ? 56 : 70;
      drawWindow(cx, cy, ww, wh, row < 2);
    }
  }

  // Ground floor: door + shop front
  ctx.fillStyle = '#4a3a2c';
  ctx.fillRect(14, h - 150, 56, 106);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fillRect(18, h - 146, 48, 44);
  ctx.fillStyle = '#d8c9ae';
  ctx.fillRect(8, h - 158, 68, 10);
  // Shop window
  ctx.fillStyle = '#f2eadc';
  ctx.fillRect(96, h - 156, 146, 112);
  const sg = ctx.createLinearGradient(0, h - 148, 0, h - 52);
  sg.addColorStop(0, '#33455c');
  sg.addColorStop(1, '#161d29');
  ctx.fillStyle = sg;
  ctx.fillRect(102, h - 150, 134, 100);
  ctx.fillStyle = 'rgba(255,205,130,0.34)';
  ctx.fillRect(108, h - 138, 52, 34);
  ctx.fillRect(170, h - 138, 52, 34);
  ctx.fillStyle = '#f1e9db';
  ctx.fillRect(166, h - 150, 4, 100);
  // Awning stripes above the shop
  const awA = variant % 2 === 0 ? '#c2553f' : '#3f7a6a';
  const awB = '#f3ead8';
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i % 2 === 0 ? awA : awB;
    ctx.fillRect(90 + i * 15.8, h - 184, 16, 24);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(90, h - 161, 158, 4);

  const tex = configureTex(new THREE.CanvasTexture(c), { srgb: true, repeat: [1, 1], anisotropy: 4 });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Wind-rippled sand (savanna / desert): warm albedo, ripple crests in the bump map, grain speckle. */
export function createSandTextures({ repeat = [1, 1], tone = 'golden' } = {}) {
  const size = 512;
  const rng = seededRand(tone === 'red' ? 60321 : 51207);
  const albC = document.createElement('canvas');
  albC.width = size; albC.height = size;
  const a = albC.getContext('2d');
  const roughC = document.createElement('canvas');
  roughC.width = size; roughC.height = size;
  const r = roughC.getContext('2d');
  const bumpC = document.createElement('canvas');
  bumpC.width = size; bumpC.height = size;
  const b = bumpC.getContext('2d');

  const T = tone === 'red'
    ? { base: '#b9713f', light: '#d38c54', dark: '#9a582f', crestDark: 'rgba(112,56,24,0.42)', crestLight: 'rgba(244,190,132,0.40)' }
    : { base: '#d2ab6c', light: '#e6c68d', dark: '#b88c53', crestDark: 'rgba(122,88,44,0.42)', crestLight: 'rgba(252,230,182,0.42)' };

  a.fillStyle = T.base; a.fillRect(0, 0, size, size);
  r.fillStyle = '#f2f2f2'; r.fillRect(0, 0, size, size); // dry sand is fully rough
  b.fillStyle = '#808080'; b.fillRect(0, 0, size, size);

  // Broad soft patches (lighter crests / darker troughs)
  for (let i = 0; i < 24; i++) {
    const x = rng() * size, y = rng() * size, rad = 48 + rng() * 96;
    const g = a.createRadialGradient(x, y, 4, x, y, rad);
    g.addColorStop(0, rng() > 0.5 ? T.light : T.dark);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    a.globalAlpha = 0.3;
    a.fillStyle = g;
    a.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    a.globalAlpha = 1;
  }

  // Wind ripples: wavy horizontal crest lines (integer wave counts keep the tile seamless in X)
  const rows = 30;
  const rowH = size / rows;
  for (let ri = 0; ri < rows; ri++) {
    const y0 = (ri + 0.5) * rowH;
    const amp = 4 + rng() * 6;
    const k = 2 + Math.floor(rng() * 3);
    const ph = rng() * Math.PI * 2;
    const wave = (x) => y0 + Math.sin((x / size) * Math.PI * 2 * k + ph) * amp;
    for (const [col, lw, dy] of [[T.crestDark, 2.8, 0], [T.crestLight, 2.0, -3.2]]) {
      a.strokeStyle = col; a.lineWidth = lw; a.lineCap = 'round';
      a.beginPath();
      for (let x = -4; x <= size + 4; x += 8) { const y = wave(x) + dy; if (x === -4) a.moveTo(x, y); else a.lineTo(x, y); }
      a.stroke();
      // bump: crests bright, troughs dark
      b.strokeStyle = dy === 0 ? '#3c3c3c' : '#c4c4c4';
      b.lineWidth = lw + 1.2;
      b.beginPath();
      for (let x = -4; x <= size + 4; x += 8) { const y = wave(x) + dy * 0.7; if (x === -4) b.moveTo(x, y); else b.lineTo(x, y); }
      b.stroke();
    }
  }

  // Fine grain speckle (quartz glints in the albedo, micro-relief in the bump)
  for (let i = 0; i < 6000; i++) {
    const x = rng() * size, y = rng() * size, s = rng() > 0.86 ? 2 : 1;
    a.fillStyle = rng() > 0.5 ? 'rgba(255,244,214,0.10)' : 'rgba(70,44,18,0.12)';
    a.fillRect(x, y, s, s);
    b.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)';
    b.fillRect(x, y, s, s);
  }
  // A few scattered pebbles with cast shadows
  for (let i = 0; i < 46; i++) {
    const x = rng() * size, y = rng() * size, rad = 1.5 + rng() * 3;
    a.fillStyle = 'rgba(60,42,26,0.35)';
    a.beginPath(); a.arc(x + 1, y + 1.4, rad, 0, Math.PI * 2); a.fill();
    a.fillStyle = tone === 'red' ? '#8a5a3a' : '#9c8870';
    a.beginPath(); a.arc(x, y, rad, 0, Math.PI * 2); a.fill();
  }

  const map = configureTex(new THREE.CanvasTexture(albC), { srgb: true, repeat, anisotropy: 8 });
  const roughnessMap = configureTex(new THREE.CanvasTexture(roughC), { srgb: false, repeat, anisotropy: 8 });
  const bumpMap = configureTex(new THREE.CanvasTexture(bumpC), { srgb: false, repeat, anisotropy: 8 });
  return { map, roughnessMap, bumpMap, dispose: () => { map.dispose(); roughnessMap.dispose(); bumpMap.dispose(); } };
}
