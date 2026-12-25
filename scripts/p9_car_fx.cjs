// CarVisual: bigger nitro flame cones + exhaust boost light driven by the numeric turbo boost level.
const fs = require('fs');
const p = 'src/world/carFactory.js';
let s = fs.readFileSync(p, 'utf8');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };
const rep = (a, b, label) => { must(s.includes(a), label); s = s.replace(a, b); };

rep(`      // Nitro flame cone (hidden unless boosting)
      const flameGeo = new THREE.ConeGeometry(0.062, 0.6, 10, 1, true);
      flameGeo.rotateX(Math.PI / 2);
      const flame = new THREE.Mesh(flameGeo, sharedMat('flame'));
      flame.position.set(side * 0.3, 0.3, rearZ + 0.36);
      flame.visible = false;
      this.shell.add(flame);
      this.flames.push(flame);
    }`,
`      // Nitro flame cone (hidden unless boosting): longer outer cone + a hot white-blue core
      const flameGeo = new THREE.ConeGeometry(0.095, 1.05, 12, 1, true);
      flameGeo.rotateX(Math.PI / 2);
      flameGeo.translate(0, 0, 0.5);
      const flame = new THREE.Mesh(flameGeo, sharedMat('flame'));
      flame.position.set(side * 0.3, 0.3, rearZ + 0.14);
      flame.visible = false;
      this.shell.add(flame);
      this.flames.push(flame);
    }
    // Boost glow: a cyan point light that flares behind the car while the turbo is lit
    this.boostLight = new THREE.PointLight(0x66d9ff, 0, 9, 2.0);
    this.boostLight.position.set(0, 0.45, rearZ + 1.15);
    this.shell.add(this.boostLight);`, 'flame build');

rep(`    this.flames = [];
    this.wheels = [];
    const s = this.spec;`, `    this.flames = [];
    this.boostLight = null;
    this.wheels = [];
    const s = this.spec;`, 'fallback reset');

rep(`    // Nitro flames
    const targetBoost = dyn.boosting ? 1 : 0;
    this.boostLevel += (targetBoost - this.boostLevel) * Math.min(1, dt * 10);
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.visible = this.boostLevel > 0.05;
      if (f.visible) {
        const flick = 0.85 + Math.sin(performance.now() * 0.05 + i * 2.1) * 0.18;
        f.scale.set(1, 1, Math.max(0.05, this.boostLevel * flick * 1.25));
      }
    }`,
`    // Nitro flames — driven by the numeric turbo level (spool 0..1, canisters push it past 1)
    const targetBoost = dyn.boosting ? Math.max(0.15, Math.min(1.4, dyn.boost == null ? 1 : dyn.boost)) : 0;
    this.boostLevel += (targetBoost - this.boostLevel) * Math.min(1, dt * (targetBoost > this.boostLevel ? 13 : 7));
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.visible = this.boostLevel > 0.04;
      if (f.visible) {
        const flick = 0.84 + Math.sin(performance.now() * 0.05 + i * 2.1) * 0.2;
        const wid = 0.8 + 0.3 * Math.min(1, this.boostLevel);
        f.scale.set(wid, wid, Math.max(0.05, this.boostLevel * flick * (1.0 + 0.5 * Math.min(1.2, this.boostLevel))));
      }
    }
    if (this.boostLight) this.boostLight.intensity = this.boostLevel * 30;`, 'flame update');

fs.writeFileSync(p, s);
console.log('carFactory.js patched');
