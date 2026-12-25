// Recolor the handcrafted Savanna Mountain Highway to a dry golden-hour savanna:
// warm dust sky, sand terrain texture, sparse dry trees, thin dry grass, heavier dust.
const fs = require('fs');
const p = 'src/world/savannaMap.js';
let s = fs.readFileSync(p, 'utf8');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };
const rep = (a, b, label) => { must(s.includes(a), label); s = s.replace(a, b); };

rep(`  createTerrainTextures,
  createBillboardTexture,`, `  createTerrainTextures,
  createSandTextures,
  createBillboardTexture,`, 'imports');

rep(`  g.addColorStop(0.0, '#1c5fc4');
  g.addColorStop(0.28, '#3f8be0');
  g.addColorStop(0.44, '#86bdec');
  g.addColorStop(0.53, '#d4e8f4');
  g.addColorStop(0.58, '#f6eedb');
  g.addColorStop(0.66, '#cfdcb8');
  g.addColorStop(1.0, '#8fa574');`, `  // Golden-hour savanna: deep warm blue up high melting into a dust-orange horizon band
  g.addColorStop(0.0, '#2b4f8f');
  g.addColorStop(0.26, '#5b7fae');
  g.addColorStop(0.42, '#a5a189');
  g.addColorStop(0.52, '#dfbf86');
  g.addColorStop(0.58, '#f3cd8c');
  g.addColorStop(0.64, '#d9a35e');
  g.addColorStop(0.72, '#b9854a');
  g.addColorStop(1.0, '#7e5a30');`, 'sky stops');

rep('scene.fog = new THREE.Fog(0xcfe3f1, 240, 1250);', 'scene.fog = new THREE.Fog(0xe2bd84, 150, 950);', 'fog');
rep('const hemi = new THREE.HemisphereLight(0xbfe2ff, 0x76824a, 0.95);', 'const hemi = new THREE.HemisphereLight(0xffe0b0, 0x8f6236, 1.0);', 'hemi');
rep('const sun = new THREE.DirectionalLight(0xfff0d2, 3.3);', 'const sun = new THREE.DirectionalLight(0xffd49a, 3.6);', 'sun');
rep('const terrainTex = createTerrainTextures({ repeat: [1, 1] });', 'const terrainTex = createSandTextures({ repeat: [1, 1], tone: \'golden\' });', 'terrain tex');
rep(`  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainTex.map,
    roughnessMap: terrainTex.roughnessMap,
    bumpMap: terrainTex.bumpMap,
    bumpScale: 0.55,
    roughness: 1.0,`, `  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainTex.map,
    roughnessMap: terrainTex.roughnessMap,
    bumpMap: terrainTex.bumpMap,
    bumpScale: 0.9,
    color: 0xf2dcb4,
    roughness: 1.0,`, 'terrain mat');

rep(`    root: [0.2, 0.17, 0.05],
    mid: [0.42, 0.42, 0.1],
    tip: [0.84, 0.78, 0.3],`, `    root: [0.3, 0.23, 0.09],
    mid: [0.56, 0.46, 0.18],
    tip: [0.93, 0.8, 0.42],`, 'grass palette');
rep(`    count: 8200,
    seed: 4721,
    bladeHeight: 1.05,`, `    count: 3800,
    seed: 4721,
    bladeHeight: 0.95,`, 'grass count');
rep(`    count: 1900,
    seed: 5219,
    bladeHeight: 1.25,`, `    count: 900,
    seed: 5219,
    bladeHeight: 1.15,`, 'pond grass count');
rep('    count: 380,\n    seed: 9143,', '    count: 160,\n    seed: 9143,', 'wildflowers');

rep(`  const GOLD = new THREE.Color(0xc9b458);
  const OLIVE = new THREE.Color(0x8fa03c);
  const DEEP = new THREE.Color(0x55702c);
  const DARK = new THREE.Color(0x3c5a2a);`, `  // Dry-season foliage: pale gold canopy, dusty olive scrub, brown-grey deadwood
  const GOLD = new THREE.Color(0xd8b65c);
  const OLIVE = new THREE.Color(0xa8923f);
  const DEEP = new THREE.Color(0x8a7434);
  const DARK = new THREE.Color(0x6b5a2e);`, 'tree colors');

rep(`      // Row 1: set back from the guardrail so canopies frame the road instead of blocking it
      if (treeRng() < 0.8) {`, `      // Row 1: sparse — dry savanna, only a few flat-topped acacias / scrub near the road
      if (treeRng() < 0.3) {`, 'row1 density');
rep(`        if (roll < 0.38) pushTree(acaciaList, x, z, 0.85 + treeRng() * 0.5, OLIVE, GOLD);
        else if (roll < 0.8) pushTree(bushList, x, z, 0.8 + treeRng() * 0.6, DEEP, OLIVE);
        else pushTree(pineList, x, z, 0.8 + treeRng() * 0.5, DARK, DEEP);`, `        if (roll < 0.6) pushTree(acaciaList, x, z, 0.85 + treeRng() * 0.5, OLIVE, GOLD);
        else if (roll < 0.9) pushTree(bushList, x, z, 0.7 + treeRng() * 0.5, DEEP, OLIVE);
        else pushTree(pineList, x, z, 0.7 + treeRng() * 0.45, DARK, DEEP);`, 'row1 mix');
rep(`      // Row 2: further back on the hillsides
      if (treeRng() < 0.55) {`, `      // Row 2: further back on the hillsides — still sparse, so sand stays visible between trees
      if (treeRng() < 0.26) {`, 'row2 density');

// contract: strong dust plumes + dust palette
rep(`    isNight: false,
    curve,
    length,
    samples,
    halfWidth: HALF_ROAD,`, `    isNight: false,
    dustiness: 1.8,
    dust: [0xe8cf9c, 0xb08a56],
    curve,
    length,
    samples,
    halfWidth: HALF_ROAD,`, 'contract');

fs.writeFileSync(p, s);
console.log('savannaMap.js recolored');
