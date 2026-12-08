// Glove Band sound engine: every sound is synthesized with Web Audio, so there are
// no audio files to load and every hit plays instantly.

class Synth {
  constructor(context) {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = context || new AC({ latencyHint: 'interactive' });
    const ctx = this.ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    // Simple reverb send
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.4, 2.8);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.28;
    this.reverbSend.connect(this.reverb).connect(this.master);

    // Separate buses so the backing band sits under the players
    this.playerBus = this._bus(1.0);
    this.backingBus = this._bus(0.55);

    this.noise = this._noiseBuffer(1.5);
    this.dist = this._distCurve(28);

    // Your own audio file plays here (no reverb on it)
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.9;
    this.musicBus.connect(this.master);
  }

  _distCurve(k) {
    const n = 2048, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }

  _bus(level) {
    const g = this.ctx.createGain();
    g.gain.value = level;
    g.connect(this.master);
    g.connect(this.reverbSend);
    return g;
  }

  _impulse(seconds, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  _noiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  get now() { return this.ctx.currentTime; }
  get outputLatency() { return this.ctx.outputLatency || this.ctx.baseLatency || 0; }
  resume() {
    if (this.ctx.state === 'running' || this.ctx.state === 'closed') return Promise.resolve();
    // Safari: playing a silent buffer inside the click/keypress unlocks output
    try {
      const b = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start(0);
    } catch (e) { /* ignore */ }
    return this.ctx.resume().catch(() => {});
  }

  /** Decode an audio file; works with both the promise and the older callback form (Safari). */
  decode(arrayBuffer) {
    return new Promise((resolve, reject) => {
      const p = this.ctx.decodeAudioData(arrayBuffer, resolve, reject);
      if (p && p.then) p.then(resolve, reject);
    });
  }
  setVolume(v) { this.master.gain.setTargetAtTime(v, this.now, 0.02); }

  static freq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  _env(gainNode, t, peak, attack, decay, sustain = 0.0001, release = 0) {
    const g = gainNode.gain;
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.exponentialRampToValueAtTime(Math.max(0.0001, sustain), t + attack + decay);
    if (release) g.exponentialRampToValueAtTime(0.0001, t + attack + decay + release);
  }

  _osc(type, freq, t, stop, dest, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.detune.setValueAtTime(detune, t);
    o.connect(dest);
    o.start(t);
    o.stop(stop);
    return o;
  }

  // ---- Player instruments -------------------------------------------------
  /** Bright bell-piano for the melody glove. */
  melody(midi, t, vel = 0.8, bus = this.playerBus) {
    const ctx = this.ctx;
    const f = Synth.freq(midi);
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800 + 4000 * vel, t);
    lp.frequency.exponentialRampToValueAtTime(900, t + 1.2);
    g.connect(lp).connect(bus);
    this._env(g, t, 0.32 * vel, 0.005, 1.4);
    this._osc('triangle', f, t, t + 1.6, g);
    this._osc('sine', f * 2, t, t + 1.0, g, 3);
    const g2 = ctx.createGain();
    g2.connect(bus);
    this._env(g2, t, 0.08 * vel, 0.002, 0.25);
    this._osc('square', f * 4, t, t + 0.3, g2);
  }

  /** Strummed synth-guitar chord for the chord glove. */
  chord(voicing, t, vel = 0.8, bus = this.playerBus, dur = 1.6) {
    const ctx = this.ctx;
    voicing.forEach((midi, i) => {
      const st = t + i * 0.012; // tiny strum
      const g = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 2;
      lp.frequency.setValueAtTime(800 + 3500 * vel, st);
      lp.frequency.exponentialRampToValueAtTime(600, st + dur);
      g.connect(lp).connect(bus);
      this._env(g, st, 0.12 * vel, 0.006, dur, 0.0001);
      this._osc('sawtooth', Synth.freq(midi), st, st + dur + 0.1, g, -6);
      this._osc('sawtooth', Synth.freq(midi), st, st + dur + 0.1, g, 7);
    });
  }

  /** Drum kit for the rhythm glove: 0 kick, 1 snare, 2 hat, 3 tom, 4 crash. */
  drum(lane, t, vel = 0.8, bus = this.playerBus) {
    const ctx = this.ctx;
    if (lane === 0 || lane === 3) {
      const g = ctx.createGain();
      g.connect(bus);
      const start = lane === 0 ? 150 : 220;
      const end = lane === 0 ? 42 : 95;
      const len = lane === 0 ? 0.45 : 0.4;
      this._env(g, t, (lane === 0 ? 1.0 : 0.6) * vel, 0.002, len);
      const o = this._osc('sine', start, t, t + len + 0.05, g);
      o.frequency.exponentialRampToValueAtTime(end, t + len * 0.6);
      if (lane === 0) { // click and sub boom on the kick
        const c = ctx.createGain(); c.connect(bus);
        this._env(c, t, 0.25 * vel, 0.001, 0.02);
        this._osc('square', 1200, t, t + 0.03, c);
        const sub = ctx.createGain(); sub.connect(bus);
        this._env(sub, t, 0.5 * vel, 0.004, 0.6);
        const so = this._osc('sine', 62, t, t + 0.7, sub);
        so.frequency.exponentialRampToValueAtTime(38, t + 0.5);
      }
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.connect(f).connect(g).connect(bus);
    if (lane === 1) {
      f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.8;
      this._env(g, t, 0.55 * vel, 0.002, 0.2);
      const body = ctx.createGain(); body.connect(bus);
      this._env(body, t, 0.3 * vel, 0.002, 0.12);
      this._osc('triangle', 190, t, t + 0.15, body);
      src.start(t); src.stop(t + 0.3);
      const tail = ctx.createBufferSource(); tail.buffer = this.noise;
      const tf = ctx.createBiquadFilter(); tf.type = 'lowpass'; tf.frequency.value = 5000;
      const tg = ctx.createGain();
      tail.connect(tf).connect(tg).connect(bus);
      this._env(tg, t, 0.18 * vel, 0.003, 0.35);
      tail.start(t, 0.4); tail.stop(t + 0.45);
    } else if (lane === 2) {
      f.type = 'highpass'; f.frequency.value = 7000;
      this._env(g, t, 0.3 * vel, 0.001, 0.06);
      src.start(t); src.stop(t + 0.1);
    } else {
      f.type = 'highpass'; f.frequency.value = 4500;
      this._env(g, t, 0.45 * vel, 0.002, 1.6);
      src.start(t, Math.random() * 0.3); src.stop(t + 1.8);
    }
  }

  /** Distorted power chord (root, fifth, octave) for arena-rock songs. */
  guitar(rootMidi, t, vel = 0.8, bus = this.playerBus, dur = 1.5) {
    const ctx = this.ctx;
    const pre = ctx.createGain();
    pre.gain.value = 2.2;
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.dist;
    shaper.oversample = '2x';
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2600 + 1400 * vel, t);
    lp.frequency.exponentialRampToValueAtTime(1400, t + dur);
    const body = ctx.createBiquadFilter();
    body.type = 'peaking'; body.frequency.value = 180; body.gain.value = 5;
    const env = ctx.createGain();
    pre.connect(shaper).connect(lp).connect(body).connect(env).connect(bus);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.2 * vel, t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.09 * vel, t + 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const iv of [0, 7, 12]) {
      this._osc('sawtooth', Synth.freq(rootMidi + iv), t, t + dur + 0.05, pre, -9);
      this._osc('sawtooth', Synth.freq(rootMidi + iv), t, t + dur + 0.05, pre, 9);
    }
  }

  /** Singing synth lead for arena-rock songs. */
  lead(midi, t, vel = 0.8, bus = this.playerBus) {
    const ctx = this.ctx;
    const f = Synth.freq(midi);
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(5000 * vel + 1200, t);
    lp.frequency.exponentialRampToValueAtTime(1500, t + 0.9);
    g.connect(lp).connect(bus);
    this._env(g, t, 0.16 * vel, 0.01, 1.1, 0.0001);
    const vib = ctx.createOscillator();
    const vibAmt = ctx.createGain();
    vib.frequency.value = 5.5;
    vibAmt.gain.setValueAtTime(0, t);
    vibAmt.gain.linearRampToValueAtTime(14, t + 0.4);
    vib.connect(vibAmt);
    const a = this._osc('sawtooth', f, t, t + 1.2, g, -5);
    const b = this._osc('square', f / 2, t, t + 1.2, g, 4);
    vibAmt.connect(a.detune); vibAmt.connect(b.detune);
    vib.start(t); vib.stop(t + 1.2);
  }

  /** Big "aah" choir pad. */
  choir(voicing, t, dur) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 720; f1.Q.value = 5;
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1180; f2.Q.value = 6;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    const src = ctx.createGain();
    src.connect(f1).connect(out); src.connect(f2).connect(out); src.connect(lp).connect(out);
    out.connect(this.backingBus);
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(0.09, t + 0.35);
    out.gain.setValueAtTime(0.09, t + dur - 0.2);
    out.gain.linearRampToValueAtTime(0.0001, t + dur + 0.15);
    const lfo = ctx.createOscillator(); const lfoAmt = ctx.createGain();
    lfo.frequency.value = 5; lfoAmt.gain.value = 7;
    lfo.connect(lfoAmt); lfo.start(t); lfo.stop(t + dur + 0.2);
    for (const midi of voicing) {
      for (const det of [-11, 0, 12]) {
        const o = this._osc('sawtooth', Synth.freq(midi), t, t + dur + 0.2, src, det);
        lfoAmt.connect(o.detune);
      }
    }
  }

  /** Low boom that marks the start of a chorus. */
  impact(t) {
    const ctx = this.ctx;
    const g = ctx.createGain(); g.connect(this.backingBus);
    this._env(g, t, 0.9, 0.005, 1.8);
    const o = this._osc('sine', 75, t, t + 2, g);
    o.frequency.exponentialRampToValueAtTime(30, t + 1.4);
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const ng = ctx.createGain();
    n.connect(lp).connect(ng).connect(this.backingBus);
    this._env(ng, t, 0.5, 0.003, 1.0);
    n.start(t); n.stop(t + 1.2);
    this.drum(4, t, 0.8, this.backingBus);
  }

  /** Rising noise sweep into a chorus. */
  riser(t, dur) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noise; n.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3;
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(7000, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + dur);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.05);
    n.connect(bp).connect(g).connect(this.backingBus);
    n.start(t); n.stop(t + dur + 0.1);
  }

  /** Play a decoded audio file (your own song) starting at time t. */
  music(buffer, t) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.musicBus);
    src.start(t);
    return src;
  }

  // ---- Backing band ---------------------------------------------------------
  pad(voicing, t, dur) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    g.connect(lp).connect(this.backingBus);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.25);
    g.gain.setValueAtTime(0.05, t + dur - 0.15);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.1);
    for (const midi of voicing) {
      this._osc('sawtooth', Synth.freq(midi - 12), t, t + dur + 0.15, g, -8);
      this._osc('sawtooth', Synth.freq(midi), t, t + dur + 0.15, g, 9);
    }
  }

  bass(midi, t, dur) {
    const g = this.ctx.createGain();
    g.connect(this.backingBus);
    this._env(g, t, 0.35, 0.01, dur * 0.8, 0.08, 0.1);
    this._osc('triangle', Synth.freq(midi), t, t + dur + 0.2, g);
    this._osc('sine', Synth.freq(midi - 12), t, t + dur + 0.2, g);
  }

  hat(t, vel) { this.drum(2, t, vel * 0.7, this.backingBus); }

  click(t, accent) {
    const g = this.ctx.createGain();
    g.connect(this.master);
    this._env(g, t, accent ? 0.35 : 0.2, 0.001, 0.05);
    this._osc('square', accent ? 1760 : 1320, t, t + 0.07, g);
  }

  /** Play one glove sound for a part and lane. */
  play(song, part, lane, t, vel, bus) {
    const arena = song.style === 'arena';
    if (part === 'melody') (arena ? this.lead(song.melody.midi[lane], t, vel, bus) : this.melody(song.melody.midi[lane], t, vel, bus));
    else if (part === 'chord') (arena ? this.guitar(song.chord.roots[lane] + 12, t, vel, bus) : this.chord(song.chord.voicings[lane], t, vel, bus));
    else this.drum(lane, t, vel, bus);
  }
}
