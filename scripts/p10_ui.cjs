// Turbo HUD gauge, canister/boost/backfire events, audio cues.
const fs = require('fs');
const must = (cond, msg) => { if (!cond) { console.log('MISS', msg); process.exit(1); } };

// ---------------- audio.js ----------------
{
  const p = 'src/core/audio.js';
  let s = fs.readFileSync(p, 'utf8');
  const end = s.lastIndexOf('\n}');
  must(end > 0 && s.slice(end).trim() === '}', 'audio class end');
  const methods = `
  /** Turbo spool: rising wastegate whine + jet roar (fired when Shift engages the boost). */
  playBoost() {
    if (!this.unlocked || !this.ctx || !this.enabled) return;
    try {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(170, t);
      osc.frequency.exponentialRampToValueAtTime(960, t + 0.5);
      osc.frequency.exponentialRampToValueAtTime(1450, t + 1.4);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'bandpass'; lp.Q.value = 2.2;
      lp.frequency.setValueAtTime(380, t);
      lp.frequency.exponentialRampToValueAtTime(2600, t + 0.6);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime(0.12, t + 0.12);
      og.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
      osc.connect(lp); lp.connect(og); og.connect(this.master);
      osc.start(t); osc.stop(t + 1.55);

      const dur = 1.6;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.6);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 0.6;
      bp.frequency.setValueAtTime(500, t);
      bp.frequency.exponentialRampToValueAtTime(2400, t + 0.45);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.26, t + 0.1);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(bp); bp.connect(g); g.connect(this.master);
      src.start(t);
    } catch { /* ignore audio automation errors */ }
  }

  /** Exhaust backfire: sharp crack + low pop when lifting off the boost at high pressure. */
  playBackfire() {
    if (!this.unlocked || !this.ctx || !this.enabled) return;
    try {
      const t = this.ctx.currentTime;
      const dur = 0.14;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 0.8;
      bp.frequency.setValueAtTime(1500, t);
      bp.frequency.exponentialRampToValueAtTime(380, t + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.42, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(bp); bp.connect(g); g.connect(this.master);
      src.start(t);

      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.16);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.34, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(og); og.connect(this.master);
      osc.start(t); osc.stop(t + 0.2);
    } catch { /* ignore */ }
  }

  /** Canister pickup chime. kind: 'yellow' (nitro fuel) | 'blue' (free boost) | 'purple' (overcharge). */
  playPickup(kind = 'yellow') {
    if (!this.unlocked || !this.ctx || !this.enabled) return;
    try {
      const t0 = this.ctx.currentTime;
      const notes = kind === 'purple' ? [523.25, 659.25, 783.99, 1046.5]
        : kind === 'blue' ? [440, 659.25, 880]
          : [659.25, 987.77];
      const step = kind === 'purple' ? 0.065 : 0.08;
      notes.forEach((f, i) => {
        const t = t0 + i * step;
        const osc = this.ctx.createOscillator();
        osc.type = kind === 'purple' ? 'square' : 'triangle';
        osc.frequency.setValueAtTime(f, t);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(kind === 'purple' ? 0.1 : 0.16, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
        osc.connect(g); g.connect(this.master);
        osc.start(t); osc.stop(t + 0.3);
      });
    } catch { /* ignore */ }
  }
`;
  s = s.slice(0, end) + methods + s.slice(end);
  fs.writeFileSync(p, s);
  console.log('audio.js patched');
  if (!s.includes('playPickup(')) process.exit(1);
}

// ---------------- index.html ----------------
{
  const p = 'index.html';
  let s = fs.readFileSync(p, 'utf8');
  const anchor = `        <!-- Bottom-center controls hint & nitro pill -->
        <div class="hud-bottomcenter">
          <div class="hud-dark-keys">`;
  must(s.includes(anchor), 'bottomcenter anchor');
  s = s.replace(anchor, `        <!-- Bottom-center controls hint, turbo boost gauge & key hints -->
        <div class="hud-bottomcenter">
          <div id="boost-gauge" class="boost-gauge" data-state="ready" role="meter" aria-label="Turbo boost">
            <div class="boost-head">
              <span class="boost-label">TURBO <kbd>Shift</kbd></span>
              <span id="boost-state" class="boost-state">READY</span>
              <span id="boost-pct" class="boost-pct">65%</span>
            </div>
            <div class="boost-track">
              <div id="boost-fill" class="boost-fill"></div>
              <div id="boost-spool" class="boost-spool"></div>
              <div class="boost-ticks"></div>
            </div>
            <div class="boost-chips">
              <span id="boost-chip-free" class="boost-chip free">FREE BOOST</span>
              <span id="boost-chip-over" class="boost-chip over">OVERCHARGE</span>
            </div>
          </div>
          <div class="hud-dark-keys">`);
  s = s.replace('<span><kbd>Shift</kbd> Boost</span>', '<span><kbd>Shift</kbd> Turbo</span>');
  fs.writeFileSync(p, s);
  console.log('index.html patched');
}

// ---------------- style.css ----------------
{
  const p = 'src/style.css';
  let s = fs.readFileSync(p, 'utf8');
  s += `
/* ================= Turbo boost gauge (bottom-centre HUD) ================= */
.boost-gauge {
  width: min(272px, 64vw);
  padding: 7px 10px 5px;
  border-radius: 12px;
  background: rgba(8, 12, 20, 0.74);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.35);
  transition: box-shadow 0.15s ease, border-color 0.15s ease;
}

.boost-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 5px;
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #cfe6ff;
}

.boost-head kbd {
  font-size: 8.5px;
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.14);
  letter-spacing: 0.02em;
}

.boost-state {
  flex: 1;
  text-align: center;
  color: var(--amber-soft, #ffcf7a);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.boost-pct {
  color: #fff;
  font-variant-numeric: tabular-nums;
}

.boost-track {
  position: relative;
  height: 12px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.1);
  overflow: hidden;
}

.boost-fill {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 65%;
  background: linear-gradient(90deg, #1e9bff, #22d3ee 55%, #a5f3fc);
  transition: width 0.08s linear;
}

.boost-spool {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 0;
  opacity: 0;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0), rgba(255, 236, 170, 0.95) 40%, #ff8a1e);
}

.boost-ticks {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: repeating-linear-gradient(90deg, transparent 0 9.2%, rgba(0, 0, 0, 0.35) 9.2% 10%);
}

.boost-gauge.boosting .boost-fill {
  background: linear-gradient(90deg, #ff8a1e, #ffd166 50%, #fff3c4);
}

.boost-gauge[data-state="over"] .boost-fill {
  background: linear-gradient(90deg, #7a1fff, #b25cff 50%, #eed6ff);
}

.boost-gauge[data-state="over"] .boost-spool {
  background: linear-gradient(90deg, transparent, rgba(240, 214, 255, 0.95) 40%, #e07bff);
}

.boost-gauge[data-state="empty"] .boost-fill {
  background: linear-gradient(90deg, #5b6474, #8892a3);
}

.boost-gauge.boosting {
  border-color: rgba(255, 170, 60, 0.7);
  box-shadow: 0 0 0 1px rgba(255, 170, 60, 0.55), 0 0 24px rgba(255, 140, 30, 0.38);
}

.boost-gauge[data-state="over"] {
  border-color: rgba(190, 120, 255, 0.8);
  box-shadow: 0 0 0 1px rgba(190, 120, 255, 0.65), 0 0 26px rgba(160, 80, 255, 0.48);
}

.boost-chips {
  display: flex;
  gap: 6px;
  margin-top: 5px;
  min-height: 14px;
}

.boost-chip {
  font-size: 8.5px;
  font-weight: 800;
  letter-spacing: 0.1em;
  padding: 1px 6px;
  border-radius: 4px;
  opacity: 0.22;
}

.boost-chip.free { background: rgba(56, 182, 255, 0.22); color: #9bdcff; }
.boost-chip.over { background: rgba(178, 92, 255, 0.25); color: #e3c4ff; }
.boost-chip.on { opacity: 1; box-shadow: 0 0 10px currentColor; }
`;
  fs.writeFileSync(p, s);
  console.log('style.css patched');
}

// ---------------- main.js ----------------
{
  const p = 'src/main.js';
  let s = fs.readFileSync(p, 'utf8');

  // events
  const evAnchor = `  } else if (ev.type === 'finalLap') {
    showBanner('FINAL LAP — leave nothing on the table', 2200);
  }
}`;
  must(s.includes(evAnchor), 'finalLap anchor');
  s = s.replace(evAnchor, `  } else if (ev.type === 'boost') {
    if (audio) audio.playBoost();
    if (navigator.vibrate) { try { navigator.vibrate(14); } catch { /* unsupported */ } }
  } else if (ev.type === 'backfire') {
    if (audio) audio.playBackfire();
  } else if (ev.type === 'pickup') {
    if (audio) audio.playPickup(ev.kind);
    const K = PICKUP_UI[ev.kind] || PICKUP_UI.yellow;
    const extra = ev.kind === 'purple'
      ? \` — slowed \${ev.rivals || 0} rival\${ev.rivals === 1 ? '' : 's'}\`
      : '';
    pushToast({ kind: 'xp', icon: K.icon, title: \`\${ev.label} canister!\`, text: \`\${ev.effect}\${extra}\`, ms: 2000 });
    if (navigator.vibrate) { try { navigator.vibrate(ev.kind === 'purple' ? [20, 30, 40] : 24); } catch { /* unsupported */ } }
    if (ev.kind !== 'yellow') showBanner(\`\${K.banner} — \${ev.effect.toUpperCase()}\`, 1500);
  } else if (ev.type === 'finalLap') {
    showBanner('FINAL LAP — leave nothing on the table', 2200);
  }
}`);
  must(s.includes('function handleEvent(ev) {'), 'handleEvent anchor');
  s = s.replace('function handleEvent(ev) {', `const PICKUP_UI = {
  yellow: { icon: '⚡', banner: 'NITRO FUEL' },
  blue: { icon: '🔵', banner: 'FREE BOOST' },
  purple: { icon: '🟣', banner: 'OVERCHARGE' },
};

function handleEvent(ev) {`);

  // gauge updater, placed before updateTach
  must(s.includes('function updateTach(hud) {'), 'updateTach anchor');
  s = s.replace('function updateTach(hud) {', `const boostUi = { state: '', pct: '', chipFree: null, chipOver: null, boosting: null };

/** Bottom-centre turbo gauge: nitro tank fill + boost pressure (spool) overlay + state label. */
function updateBoostGauge(hud) {
  const gauge = $('boost-gauge');
  if (!gauge) return;
  const nitro = Math.max(0, Math.min(1, hud.nitro || 0));
  const spool = Math.max(0, Math.min(1, hud.spool || 0));
  const overT = hud.overcharge || 0;
  const freeT = hud.freeBoost || 0;
  const fill = $('boost-fill');
  if (fill) fill.style.width = \`\${(nitro * 100).toFixed(1)}%\`;
  const spoolEl = $('boost-spool');
  if (spoolEl) {
    spoolEl.style.width = \`\${(spool * 100).toFixed(1)}%\`;
    spoolEl.style.opacity = spool > 0.01 ? '1' : '0';
  }
  let state = 'READY', cls = 'ready';
  if (overT > 0) { state = \`OVERCHARGE \${overT.toFixed(1)}s\`; cls = 'over'; }
  else if (hud.boosting) { state = spool > 0.92 ? 'FULL BOOST' : 'SPOOLING…'; cls = 'active'; }
  else if (freeT > 0) { state = \`FREE BOOST \${freeT.toFixed(1)}s\`; cls = 'free'; }
  else if (nitro < 0.05) { state = 'EMPTY'; cls = 'empty'; }
  if (gauge.dataset.state !== cls) gauge.dataset.state = cls;
  const stateEl = $('boost-state');
  if (stateEl && boostUi.state !== state) { boostUi.state = state; stateEl.textContent = state; }
  const pct = \`\${Math.round(nitro * 100)}%\`;
  const pctEl = $('boost-pct');
  if (pctEl && boostUi.pct !== pct) { boostUi.pct = pct; pctEl.textContent = pct; }
  const boosting = !!hud.boosting;
  if (boostUi.boosting !== boosting) { boostUi.boosting = boosting; gauge.classList.toggle('boosting', boosting); }
  const chipFree = $('boost-chip-free'), chipOver = $('boost-chip-over');
  if (chipFree) chipFree.classList.toggle('on', freeT > 0 && overT <= 0);
  if (chipOver) chipOver.classList.toggle('on', overT > 0);
}

function updateTach(hud) {`);

  // call it in the HUD update
  const callAnchor = `  updateTach(hud);

  const chip = $('hud-drift-chip');`;
  must(s.includes(callAnchor), 'hud call anchor');
  s = s.replace(callAnchor, `  updateTach(hud);
  updateBoostGauge(hud);

  const chip = $('hud-drift-chip');`);

  fs.writeFileSync(p, s);
  console.log('main.js patched');
}
