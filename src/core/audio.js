// Web Audio synthesized engine, tire drift/brake screech, and nitro whoosh.
// Unlocked on first user gesture (browser autoplay policy).

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineOscA = null;
    this.engineOscB = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.screechNoise = null;
    this.screechGain = null;
    this.screechFilter = null;
    this.enabled = true;
    this.unlocked = false;
    this.failed = false; // set when AudioContext creation throws (shown as a non-fatal pill)
  }

  unlock() {
    if (this.unlocked) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.unlocked = true;

      this.master = this.ctx.createGain();
      this.master.gain.value = 0.0001;
      this.master.connect(this.ctx.destination);

      // Engine: two detuned sawtooth oscillators through low-pass
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 420;
      this.engineFilter.Q.value = 1.6;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0001;
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.master);

      this.engineOscA = this.ctx.createOscillator();
      this.engineOscA.type = 'sawtooth';
      this.engineOscA.frequency.value = 55;
      this.engineOscB = this.ctx.createOscillator();
      this.engineOscB.type = 'square';
      this.engineOscB.frequency.value = 27.5;
      const bGain = this.ctx.createGain();
      bGain.gain.value = 0.45;
      this.engineOscA.connect(this.engineFilter);
      this.engineOscB.connect(bGain);
      bGain.connect(this.engineFilter);
      this.engineOscA.start();
      this.engineOscB.start();

      // Drift / brake screech: filtered noise loop
      const bufferSize = this.ctx.sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
      this.screechNoise = this.ctx.createBufferSource();
      this.screechNoise.buffer = buffer;
      this.screechNoise.loop = true;

      this.screechFilter = this.ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.value = 1400;
      this.screechFilter.Q.value = 5;

      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0.0001;
      this.screechNoise.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.master);
      this.screechNoise.start();

      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch {
      this.unlocked = false;
      this.failed = true;
    }
  }

  setEnabled(on) {
    this.enabled = on;
    try {
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(on ? 0.5 : 0.0001, this.ctx.currentTime, 0.08);
      }
    } catch { /* audio context not ready */ }
  }

  toggle() {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  update(dt, speedRatio, slipRatio, braking, boosting, running) {
    if (!this.unlocked || !this.ctx || !this.enabled) return;
    try {
      this._update(dt, speedRatio, slipRatio, braking, boosting, running);
    } catch { /* ignore audio automation errors */ }
  }

  _update(dt, speedRatio, slipRatio, braking, boosting, running) {
    const now = this.ctx.currentTime;

    // Fake gear shift RPM sweep
    const gearFloat = Math.min(5.99, speedRatio * 5.6);
    const gearFrac = gearFloat - Math.floor(gearFloat);
    const rpm = 0.25 + gearFrac * 0.75;
    const baseFreq = running ? 48 + rpm * 120 + (boosting ? 26 : 0) : 42;

    this.engineOscA.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.engineOscB.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(340 + speedRatio * 1400 + (boosting ? 600 : 0), now, 0.08);

    const vol = running ? 0.12 + speedRatio * 0.22 : 0.02;
    this.engineGain.gain.setTargetAtTime(vol, now, 0.08);

    const screech = running ? Math.min(1, slipRatio * 1.3 + (braking && speedRatio > 0.2 ? 0.22 : 0)) : 0;
    this.screechGain.gain.setTargetAtTime(screech * 0.16, now, 0.06);
    this.screechFilter.frequency.setTargetAtTime(1100 + slipRatio * 900, now, 0.08);
  }

  /**
   * Crash impact: low body thump (sine sweep) + metallic crunch (band-passed noise burst)
   * + short glass/spark rattle. Silent until audio is unlocked by a user gesture.
   */
  playCrash(intensity = 1) {
    if (!this.unlocked || !this.ctx || !this.enabled) return;
    try {
      const t = this.ctx.currentTime;
      const vol = Math.max(0.15, Math.min(1, intensity));
      const dur = 0.42;

      // Body thump
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(130, t);
      osc.frequency.exponentialRampToValueAtTime(36, t + 0.24);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime(0.55 * vol, t + 0.008);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(og);
      og.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.34);

      // Crunch noise
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, 3.2);
        d[i] = (Math.random() * 2 - 1) * env;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 0.7;
      bp.frequency.setValueAtTime(2400, t);
      bp.frequency.exponentialRampToValueAtTime(340, t + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.5 * vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.master);
      src.start(t);

      // Metal rattle: high-passed noise, slightly delayed
      const src2 = this.ctx.createBufferSource();
      src2.buffer = buf;
      src2.playbackRate.value = 1.9;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 4200;
      const g2 = this.ctx.createGain();
      g2.gain.setValueAtTime(0.0001, t + 0.02);
      g2.gain.linearRampToValueAtTime(0.16 * vol, t + 0.035);
      g2.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      src2.connect(hp);
      hp.connect(g2);
      g2.connect(this.master);
      src2.start(t + 0.02);
    } catch {
      // no-op
    }
  }

  playSplash(intensity = 1) {
    if (!this.unlocked || !this.ctx || !this.enabled) return;
    try {
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      const len = Math.floor(this.ctx.sampleRate * 0.35);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      src.buffer = buf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.22 * intensity, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start(t);
    } catch {
      // no-op
    }
  }

  /**
   * Wet splash + tyre hiss when a car slices through a puddle.
   * Band-passed noise whose centre sweeps downward (water "gush") plus a high-passed hiss layer.
   * Silently ignored until the AudioContext is unlocked by a user gesture.
   */
  playPuddleSplash(intensity = 0.7) {
    if (!this.unlocked || !this.ctx || !this.enabled) return;
    try {
      const t = this.ctx.currentTime;
      const vol = Math.max(0.05, Math.min(1, intensity));
      const dur = 0.32 + vol * 0.3;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      // Pink-ish noise: smoothed white noise brightened by a short initial attack
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = last * 0.55 + white * 0.45;
        const env = Math.min(1, i / (this.ctx.sampleRate * 0.012)) * Math.pow(1 - i / len, 1.4);
        d[i] = (white * 0.55 + last * 0.45) * env;
      }

      // Low gush: band-pass sweep 2200 Hz → 520 Hz
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 0.9;
      bp.frequency.setValueAtTime(2100, t);
      bp.frequency.exponentialRampToValueAtTime(520, t + dur);
      const gGush = this.ctx.createGain();
      gGush.gain.setValueAtTime(0.0001, t);
      gGush.gain.linearRampToValueAtTime(0.26 * vol, t + 0.025);
      gGush.gain.exponentialRampToValueAtTime(0.001, t + dur);

      // High hiss: spray mist
      const src2 = this.ctx.createBufferSource();
      src2.buffer = buf;
      src2.playbackRate.value = 1.35;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3200;
      const gHiss = this.ctx.createGain();
      gHiss.gain.setValueAtTime(0.0001, t);
      gHiss.gain.linearRampToValueAtTime(0.1 * vol, t + 0.018);
      gHiss.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.8);

      src.connect(bp);
      bp.connect(gGush);
      gGush.connect(this.master);
      src2.connect(hp);
      hp.connect(gHiss);
      gHiss.connect(this.master);
      src.start(t);
      src2.start(t);
      src.stop(t + dur + 0.02);
      src2.stop(t + dur + 0.02);
    } catch {
      // never let an audio glitch break the race
    }
  }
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

  /** Blow-off valve: short high-pressure hiss when the throttle lifts at boost. */
  playBlowoff(pressure = 0.8) {
    if (!this.unlocked || !this.ctx || !this.enabled) return;
    try {
      const t = this.ctx.currentTime;
      const k = Math.max(0.3, Math.min(1, pressure));
      const dur = 0.22 + 0.25 * k;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.Q.value = 1.1;
      bp.frequency.setValueAtTime(5200 + 1800 * k, t);
      bp.frequency.exponentialRampToValueAtTime(1800, t + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.06 + 0.2 * k, t + 0.02);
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

}
