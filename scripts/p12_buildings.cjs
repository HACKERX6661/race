// Replace the flat "box + pyramid" building generator with assembled buildings:
//   houses : wall + overhanging tiled roof + eaves beam + chimneys + framed windows + front door
//   towers : glazed shaft + lit floor bands + setback crown + rooftop mast
//   docks  : warehouses with gable roof, high glazing strip and a sliding door facing the road
// All parts are instanced (a few draw calls per map).
const fs = require('fs');
const p = 'src/world/genMap.js';
let s = fs.readFileSync(p, 'utf8');
const a = s.indexOf('  // ---- buildings ----');
const b = s.indexOf('  // ---- landmark ----');
if (a < 0 || b < 0 || b <= a) { console.log('MISS building block anchors', a, b); process.exit(1); }

const block = `  // ---- buildings ----
  // Buildings are assembled from parts instead of being a single box:
  //   town / canal houses : wall + overhanging tiled roof + eaves beam + chimneys + framed windows + front door
  //   city towers          : glazed shaft + lit floor bands + setback crown + rooftop mast
  //   docks warehouses     : wall + gable roof + high glazing strip + sliding door facing the road
  // Every part is instanced (a handful of draw calls for a whole town).
  if (look.bldg) {
    const kind = look.bldg;
    const wallGeo = new THREE.BoxGeometry(1, 1, 1);
    wallGeo.translate(0, 0.5, 0);
    const roofGeo = new THREE.ConeGeometry(0.8, 0.5, 4);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.translate(0, 0.25, 0);
    const partGeo = new THREE.BoxGeometry(1, 1, 1);
    const isTown = kind === 'town';
    const wallItems = [], roofItems = [], glassItems = [], trimItems = [], doorItems = [];
    const TOWN_GLASS = [0x1d2a38, 0x243545, 0x2c3f52, 0x1a2531, 0x33485c, 0x2a3a4a];
    const LIT_GLASS = [0xffd58a, 0xffc56e, 0xffe3a8];
    const CITY_GLASS = [0x22364f, 0x2c4a68, 0x1c2c42, 0x3b6a8f];
    const CITY_LIT = [0xffd58a, 0x9adcff, 0xffb347, 0xffe3a8];
    const TRIM_COLS = [0x3d2c20, 0x4a3526, 0x57402e];
    const DOOR_COLS = [0x3d2a1c, 0x2f4a3a, 0x2b3a52, 0x5a3520, 0x402a1e, 0x2a2622];
    const CHIMNEY_COLS = [0x8a5a44, 0x9a6a50, 0x6e4a3a, 0xa87560];
    // local (across-road, along-road) offset → world offset for a building rotated by ry
    const loc = (ry, lx, lz) => {
      const c = Math.cos(ry), sn = Math.sin(ry);
      return [c * lx + sn * lz, -sn * lx + c * lz];
    };
    const pick = (arr) => arr[Math.floor(rng() * arr.length)];
    // Which local face of a box (half extents hw, hd) points at the road (unit vector tx,tz)?
    const roadFace = (ry, hw, hd, tx, tz) => {
      const c = Math.cos(ry), sn = Math.sin(ry);
      const lx = tx * c - tz * sn;
      const lz = tx * sn + tz * c;
      if (Math.abs(lx) >= Math.abs(lz)) return { axis: 'x', sign: lx >= 0 ? 1 : -1, off: hw + 0.045, other: hd };
      return { axis: 'z', sign: lz >= 0 ? 1 : -1, off: hd + 0.045, other: hw };
    };
    const step = isTown ? 2 : 3;
    for (let i = 0; i < nS; i += step) {
      const s = samples[i];
      for (const side of [-1, 1]) {
        const roll = rng();
        if (roll > (isTown ? 0.78 : 0.7)) continue;
        if (kind === 'city' && i % 6 !== 0) continue;
        // City towers and town houses sit behind the barrier; canal palazzi face the water on the inside
        const lat = side * (HALF + (isTown ? 5.5 : 7) + rng() * (isTown ? 12 : 22));
        const x = s.pos.x + s.right.x * lat + (rng() - 0.5) * 3;
        const z = s.pos.z + s.right.z * lat + (rng() - 0.5) * 3;
        if (!clearOfLandmark(x, z)) continue;
        const y = placedOk(x, z);
        if (y === null) continue;
        const base = y - 0.4;
        const toRoadX = -side * s.right.x, toRoadZ = -side * s.right.z;

        if (kind === 'city') {
          // --- glazed office tower: shaft, lit storey bands, setback crown, rooftop mast
          const bw = 9 + rng() * 7, bd = 9 + rng() * 7, bh = 26 + rng() * rng() * 78;
          const ry = s.yaw + (rng() - 0.5) * 0.2;
          const wallCol = pick(CELL_COLORS.city);
          wallItems.push({ x, y: base, z, ry, sx: bw, sy: bh, sz: bd, color: wallCol });
          for (let yy = 4.2; yy < bh - 2.4; yy += 3.6) {
            const lit = rng() < 0.32;
            glassItems.push({ x, y: base + yy, z, ry, sx: bw + 0.12, sy: 1.6, sz: bd + 0.12, color: lit ? pick(CITY_LIT) : pick(CITY_GLASS) });
          }
          glassItems.push({ x, y: base + bh - 0.3, z, ry, sx: bw + 0.16, sy: 0.34, sz: bd + 0.16, color: pick([0x9adcff, 0xffd58a, 0xff8a4c]) });
          const cw = bw * (0.5 + rng() * 0.18), cd = bd * (0.5 + rng() * 0.18), ch = 4 + rng() * 7;
          wallItems.push({ x, y: base + bh, z, ry, sx: cw, sy: ch, sz: cd, color: wallCol });
          trimItems.push({ x, y: base + bh + ch, z, ry, sx: 0.3, sy: 5 + rng() * 9, sz: 0.3, color: 0x9aa3ad });
        } else if (kind === 'docks') {
          // --- harbour warehouse: painted wall, gable roof, high glazing strip, big sliding door
          const bw = 5 + rng() * 5, bd = 8 + rng() * 8, bh = rng() > 0.45 ? 3.6 + rng() * 1.6 : 6.2 + rng() * 4;
          const ry = s.yaw + (rng() > 0.5 ? 0 : Math.PI / 2);
          const wallCol = pick(CELL_COLORS.dock);
          wallItems.push({ x, y: y - 0.2, z, ry, sx: bw, sy: bh, sz: bd, color: wallCol });
          roofItems.push({ x, y: y - 0.2 + bh, z, ry, sx: bw * 1.12, sy: bw * 0.36, sz: bd * 1.06, color: pick([0x3a4a5a, 0x4a5560, 0x5a4034, 0x6e3a2c]) });
          trimItems.push({ x, y: y - 0.2 + bh - 0.08, z, ry, sx: bw + 0.3, sy: 0.18, sz: bd + 0.3, color: 0x2f3a44 });
          const face = roadFace(ry, bw / 2, bd / 2, toRoadX, toRoadZ);
          // sliding door (road-facing) + high glazing strip on the same wall
          const doorW = Math.min(3.6, face.other * 1.1), doorH = Math.min(3.3, bh - 0.7);
          const pDoor = face.axis === 'x' ? loc(ry, face.sign * face.off, 0) : loc(ry, 0, face.sign * face.off);
          if (face.axis === 'x') {
            doorItems.push({ x: x + pDoor[0], y: y - 0.2 + doorH / 2, z: z + pDoor[1], ry, sx: 0.12, sy: doorH, sz: doorW, color: pick([0x2b3540, 0x3a4650, 0x5a2e22]) });
            glassItems.push({ x: x + pDoor[0], y: y - 0.2 + bh - 1.15, z: z + pDoor[1], ry, sx: 0.1, sy: 0.8, sz: Math.min(face.other * 1.5, bw * 0.8), color: 0x9adcff });
          } else {
            doorItems.push({ x: x + pDoor[0], y: y - 0.2 + doorH / 2, z: z + pDoor[1], ry, sx: doorW, sy: doorH, sz: 0.12, color: pick([0x2b3540, 0x3a4650, 0x5a2e22]) });
            glassItems.push({ x: x + pDoor[0], y: y - 0.2 + bh - 1.15, z: z + pDoor[1], ry, sx: Math.min(face.other * 1.5, bw * 0.8), sy: 0.8, sz: 0.1, color: 0x9adcff });
          }
        } else {
          // --- town / canal house ---
          const bw = 5.6 + rng() * 2.6, bd = 6.6 + rng() * 4.2, bh = 4.9 + rng() * 5.0 + (biome.id === 'canal' ? 2.5 : 0);
          const ry = s.yaw + (rng() - 0.5) * 0.16;
          const hw = bw / 2, hd = bd / 2;
          const wallCol = pick(CELL_COLORS.tower);
          const roofCol = pick(CELL_COLORS.roof);
          wallItems.push({ x, y: base, z, ry, sx: bw, sy: bh, sz: bd, color: wallCol });
          // eaves beam (dark timber) that overhangs the walls, then the tiled roof
          trimItems.push({ x, y: base + bh - 0.12, z, ry, sx: bw + 0.55, sy: 0.22, sz: bd + 0.55, color: pick(TRIM_COLS) });
          const roofSx = bw * 1.16, roofSz = bd * 1.1, roofH = bw * 0.46;
          roofItems.push({ x, y: base + bh + 0.08, z, ry, sx: roofSx, sy: roofH, sz: roofSz, color: roofCol });
          // chimneys standing on the roof slope
          const nCh = rng() > 0.35 ? 2 : 1;
          for (let ci = 0; ci < nCh; ci++) {
            const dxl = (rng() - 0.5) * 0.62 * bw, dzl = (rng() - 0.5) * 0.62 * bd;
            const fr = Math.max(Math.abs(dxl) / (0.566 * roofSx), Math.abs(dzl) / (0.566 * roofSz));
            const surf = base + bh + 0.08 + roofH * Math.max(0.1, 1 - fr) * 0.94;
            const chH = 1.1 + rng() * 0.5;
            const [cx2, cz2] = loc(ry, dxl, dzl);
            trimItems.push({ x: x + cx2, y: surf + chH / 2 - 0.55, z: z + cz2, ry, sx: 0.4, sy: chH + 0.5, sz: 0.4, color: pick(CHIMNEY_COLS) });
            trimItems.push({ x: x + cx2, y: surf + chH / 2 + 0.02, z: z + cz2, ry, sx: 0.56, sy: 0.14, sz: 0.56, color: 0x3a2a20 });
          }
          // Windows: rows per storey on the road-facing facade and both gable ends, with sills + lintels
          const face = roadFace(ry, hw, hd, toRoadX, toRoadZ);
          const floors = Math.max(1, Math.min(4, Math.floor((bh - 0.9) / 2.5)));
          const cols = Math.max(1, Math.min(5, Math.floor((2 * face.other - 0.7) / 1.55)));
          const doorCol = pick(DOOR_COLS);
          const doorSlot = Math.floor(rng() * cols);
          const eaveY = base + bh - 0.3;
          const addWin = (list, lx, lz, wy, w, h, col) => {
            const [wx, wz] = loc(ry, lx, lz);
            const along = face.axis === 'x';
            list.push({ x: x + wx, y: wy, z: z + wz, ry, sx: along ? 0.1 : w, sy: h, sz: along ? w : 0.1, color: col });
          };
          const addTrim = (lx, lz, wy, w, col) => {
            const [wx, wz] = loc(ry, lx, lz);
            const along = face.axis === 'x';
            trimItems.push({ x: x + wx, y: wy, z: z + wz, ry, sx: along ? 0.3 : w + 0.22, sy: 0.11, sz: along ? w + 0.22 : 0.3, color: col });
          };
          const trimCol = pick([0xe9e1d2, 0xd9cfbe, 0x6b5846, 0xf2ece0]);
          for (let f = 0; f < floors; f++) {
            const wy = base + (f === 0 ? 1.85 : 2.5 * f + 1.8);
            const h = f === 0 ? 1.35 : 1.15;
            if (wy + h / 2 > eaveY) break;
            // road-facing facade
            for (let ci = 0; ci < cols; ci++) {
              const t = (ci - (cols - 1) / 2) * 1.55;
              const lx = face.axis === 'x' ? face.sign * face.off : t;
              const lz = face.axis === 'x' ? t : face.sign * face.off;
              if (f === 0 && ci === doorSlot) {
                // front door: dark panel, stone surround and a small step
                addWin(doorItems, lx, lz, base + 1.05, 1.0, 2.1, doorCol);
                addTrim(face.axis === 'x' ? face.sign * (face.off + 0.02) : t, face.axis === 'x' ? t : face.sign * (face.off + 0.02), base + 2.17, 1.24, trimCol);
                continue;
              }
              const col = rng() < 0.14 ? pick(LIT_GLASS) : pick(TOWN_GLASS);
              addWin(glassItems, lx, lz, wy, 0.86, h, col);
              addTrim(face.axis === 'x' ? face.sign * (face.off + 0.01) : t, face.axis === 'x' ? t : face.sign * (face.off + 0.01), wy - h / 2 - 0.06, 0.96, trimCol);
            }
            // gable-end windows (both ends, skipped on the ground floor)
            if (f > 0 || floors === 1) {
              const gCols = Math.max(1, Math.min(3, Math.floor((bw - 1.2) / 1.7)));
              for (const zs of [-1, 1]) {
                for (let ci = 0; ci < gCols; ci++) {
                  const t = (ci - (gCols - 1) / 2) * 1.7;
                  const col = rng() < 0.14 ? pick(LIT_GLASS) : pick(TOWN_GLASS);
                  // gable face is local ±z: width runs along local x
                  const [wx, wz] = loc(ry, t, zs * (hd + 0.045));
                  glassItems.push({ x: x + wx, y: wy, z: z + wz, ry, sx: 0.8, sy: h, sz: 0.1, color: col });
                }
              }
            }
          }
        }
        sc.buildings++;
      }
    }
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: kind === 'city' ? 0.32 : 0.82, metalness: kind === 'city' ? 0.55 : 0.04,
      emissive: kind === 'city' ? new THREE.Color(0x1b2440) : new THREE.Color(0x000000), emissiveIntensity: kind === 'city' ? 0.85 : 0, envMapIntensity: kind === 'city' ? 1.2 : 0.5,
    });
    K.addInstances(root, wallGeo, wallMat, wallItems, { castShadow: true, name: \`\${desc.id}-buildings\` });
    if (roofItems.length) {
      const roofMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.02 });
      K.addInstances(root, roofGeo, roofMat, roofItems, { castShadow: true, name: \`\${desc.id}-roofs\` });
    }
    if (glassItems.length) {
      // Glazing: cool reflective glass by day, with a few warm lit panes; banded windows on towers
      const glassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.18, metalness: 0.55, emissive: 0x141c2c, emissiveIntensity: 0.9, envMapIntensity: 1.5 });
      K.addInstances(root, partGeo, glassMat, glassItems, { castShadow: false, name: \`\${desc.id}-windows\` });
    }
    if (trimItems.length) {
      const trimMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.08, envMapIntensity: 0.6 });
      K.addInstances(root, partGeo, trimMat, trimItems, { castShadow: false, name: \`\${desc.id}-trim\` });
    }
    if (doorItems.length) {
      const doorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.15, envMapIntensity: 0.7 });
      K.addInstances(root, partGeo, doorMat, doorItems, { castShadow: false, name: \`\${desc.id}-doors\` });
    }
  }

`;
s = s.slice(0, a) + block + s.slice(b);
fs.writeFileSync(p, s);
console.log('buildings block replaced, chars:', block.length);
