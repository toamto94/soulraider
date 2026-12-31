import { noise } from './render/noise';

/** All sound is made on the fly, so there is nothing to download. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private reverb!: ConvolverNode;
  private hiss!: AudioBuffer;
  private drum!: GainNode;
  private nextNote = 0;
  private beat = 0;
  private tension = 0;
  private fire!: GainNode;
  muted = false;

  /** Browsers only allow sound after a click or key press. */
  start() {
    if (this.ctx) return void this.ctx.resume();
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const c = this.ctx;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.connect(c.destination);
    this.master = this.gain(this.muted ? 0 : 1.5, limiter);
    this.sfx = this.gain(1.9, this.master);
    this.music = this.gain(0.5, this.master);

    this.hiss = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const h = this.hiss.getChannelData(0);
    for (let i = 0; i < h.length; i++) h[i] = Math.random() * 2 - 1;

    // A long, dark echo, as if between cliffs.
    const tail = c.createBuffer(2, c.sampleRate * 3.2, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = tail.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        low += (Math.random() * 2 - 1 - low) * (0.55 - t * 0.45);
        d[i] = low * Math.pow(1 - t, 2.6);
      }
    }
    this.reverb = c.createConvolver();
    this.reverb.buffer = tail;
    this.reverb.connect(this.gain(0.55, this.master));
    this.music.connect(this.gain(0.5, this.reverb));
    this.sfx.connect(this.gain(0.16, this.reverb));

    this.wind();
    this.drone();
    this.drum = this.gain(0, this.music);
    // Crackling fire, turned up near a brazier.
    this.fire = this.gain(0, this.sfx);
    this.noiseLoop(520, 0.7, 'bandpass').connect(this.fire);
    this.nextNote = c.currentTime + 1;
  }

  toggle() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 1.5, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  pause(on: boolean) {
    if (on) void this.ctx?.suspend();
    else void this.ctx?.resume();
  }

  /** Called every frame: music and ambience follow what happens. */
  update(dt: number, combat: boolean, fireDistance: number) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    this.tension += ((combat ? 1 : 0) - this.tension) * (1 - Math.exp(-dt * (combat ? 1.6 : 0.35)));
    this.drum.gain.setTargetAtTime(this.tension * 0.9, c.currentTime, 0.1);
    this.fire.gain.setTargetAtTime(Math.max(0, 1 - fireDistance / 9) * 0.22, c.currentTime, 0.1);
    if (fireDistance < 7 && Math.random() < dt * 9 * (1 - fireDistance / 7)) this.burst({ freq: 1800 + Math.random() * 3000, q: 3, time: 0.02, vol: 0.05 + Math.random() * 0.09 });
    while (this.nextNote < c.currentTime + 0.25) this.score(this.nextNote);
  }

  // --- Music ---------------------------------------------------------------------

  /** A slow minor theme that never repeats quite the same way. */
  private score(at: number) {
    const step = 0.36 - this.tension * 0.09;
    const bar = Math.floor(this.beat / 16);
    const i = this.beat % 16;
    // D minor, B flat, G minor, A: roots in semitones above D.
    const chords = [[0, 3, 7], [-4, 0, 3], [-7, -4, 0], [-5, -1, 2]];
    const chord = chords[Math.floor(bar / 2) % 4];
    const hz = (semi: number) => 146.83 * Math.pow(2, semi / 12);
    if (i === 0 && bar % 2 === 0) {
      for (const [k, n] of chord.entries()) this.pad(hz(n - (k === 0 ? 12 : 0)), at, step * 34, 0.05);
      this.pad(hz(chord[0] - 24), at, step * 34, 0.09);
    }
    // A lonely bell melody that comes and goes.
    const scale = [0, 2, 3, 5, 7, 8, 10, 12, 14, 15];
    const busy = noise(bar * 0.37, 3.3, 1) > 0.42;
    const pick = noise(this.beat * 0.61, bar * 0.13, 7);
    if (busy && (i % 4 === 0 || (i % 2 === 0 && pick > 0.62))) {
      const tone = i % 8 === 0 ? chord[Math.floor(pick * 3)] + 12 : scale[Math.floor(pick * scale.length)] + 12;
      this.bell(hz(tone), at + Math.random() * 0.012, 0.05 + pick * 0.05);
    }
    if (this.tension > 0.05) {
      if (i % 8 === 0 || i % 8 === 3 || i === 14) this.thump(at, i % 8 === 0 ? 1 : 0.6);
      if (i % 2 === 0) this.pluck(hz(chord[0] - 12 + (i % 4 === 2 ? 1 : 0)), at, 0.16);
    }
    this.nextNote += step;
    this.beat++;
  }

  private pad(freq: number, at: number, len: number, vol: number) {
    const c = this.ctx!;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(260, at);
    f.frequency.linearRampToValueAtTime(820, at + len * 0.5);
    f.frequency.linearRampToValueAtTime(240, at + len);
    const g = this.gain(0, this.music);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + len * 0.35);
    g.gain.linearRampToValueAtTime(0, at + len);
    f.connect(g);
    for (const d of [-6, 5]) this.osc('sawtooth', freq, at, len, f, d);
    this.osc('sine', freq, at, len, f, 0);
  }
  private bell(freq: number, at: number, vol: number) {
    for (const [k, v, t] of [[1, 1, 2.6], [2.76, 0.32, 1.1], [5.4, 0.12, 0.5]]) {
      const g = this.gain(0, this.music);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vol * v, at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + t);
      this.osc('sine', freq * k, at, t, g);
    }
  }
  private pluck(freq: number, at: number, vol: number) {
    const f = this.ctx!.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1300, at);
    f.frequency.exponentialRampToValueAtTime(130, at + 0.22);
    const g = this.gain(vol, this.drum);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.26);
    f.connect(g);
    this.osc('sawtooth', freq, at, 0.28, f);
  }
  private thump(at: number, vol: number) {
    const g = this.gain(0, this.drum);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.42);
    const o = this.osc('sine', 98, at, 0.45, g);
    o.frequency.exponentialRampToValueAtTime(38, at + 0.2);
  }

  private wind() {
    const c = this.ctx!;
    for (const [freq, q, vol, rate] of [[340, 1.1, 0.075, 0.07], [900, 3.5, 0.02, 0.11]]) {
      const g = this.gain(vol, this.master);
      const f = this.noiseLoop(freq, q, 'bandpass');
      f.connect(g);
      const lfo = c.createOscillator();
      lfo.frequency.value = rate;
      lfo.connect(this.gain(freq * 0.4, f.frequency));
      lfo.start();
      const swell = c.createOscillator();
      swell.frequency.value = rate * 0.63;
      swell.connect(this.gain(vol * 0.55, g.gain));
      swell.start();
    }
  }
  private drone() {
    const g = this.gain(0.05, this.music);
    for (const [f, d] of [[36.7, 0], [73.4, 4], [110, -5]]) {
      const o = this.ctx!.createOscillator();
      o.frequency.value = f;
      o.detune.value = d;
      o.connect(g);
      o.start();
    }
  }

  // --- Effects ---------------------------------------------------------------------

  play(name: Effect, near = 1) {
    const c = this.ctx;
    if (!c || c.state !== 'running' || near <= 0.02) return;
    const v = near;
    const r = () => 0.88 + Math.random() * 0.24;
    switch (name) {
      case 'step':
        this.burst({ freq: 210 * r(), q: 0.8, time: 0.075, vol: 0.4 * v });
        this.burst({ freq: 2100 * r(), q: 0.9, time: 0.045, vol: 0.075 * v });
        return this.burst({ freq: 3300 * r(), q: 2, time: 0.05, vol: 0.02 * v, delay: 0.03 });
      case 'jump':
        this.burst({ freq: 700 * r(), q: 0.7, time: 0.16, vol: 0.14 * v, to: 1500 });
        return this.burst({ freq: 170, q: 0.8, time: 0.08, vol: 0.32 * v });
      case 'land':
        this.burst({ freq: 130 * r(), q: 0.8, time: 0.15, vol: 0.8 * v });
        return this.burst({ freq: 1500 * r(), q: 0.7, time: 0.09, vol: 0.13 * v });
      case 'hardLand':
        this.play('land', v);
        this.tone(90, 45, 0.22, 0.6 * v, 'sine');
        return this.burst({ freq: 420, q: 1, time: 0.24, vol: 0.4 * v });
      case 'grab':
        this.burst({ freq: 1100 * r(), q: 1.4, time: 0.06, vol: 0.26 * v });
        return this.burst({ freq: 260, q: 1, time: 0.09, vol: 0.32 * v });
      case 'throw':
        return this.burst({ freq: 1500 * r(), q: 2.4, time: 0.15, vol: 0.34 * v, to: 4300 });
      case 'daggerWall':
        for (const f of [2650, 4180, 6300]) this.tone(f * r(), f * 0.99, 0.13, 0.06 * v, 'triangle');
        return this.burst({ freq: 3200, q: 1.2, time: 0.04, vol: 0.2 * v });
      case 'daggerFlesh':
        this.burst({ freq: 380 * r(), q: 1, time: 0.09, vol: 0.6 * v });
        return this.burst({ freq: 1900 * r(), q: 1.6, time: 0.05, vol: 0.2 * v });
      case 'huskNotice': return this.voice(92 * r(), 0.95, 0.24 * v, 1.35);
      case 'huskHurt': return this.voice(138 * r(), 0.3, 0.2 * v, 0.8);
      case 'huskDie':
        this.voice(118 * r(), 1.25, 0.28 * v, 0.45);
        return this.burst({ freq: 500, q: 0.6, time: 0.7, vol: 0.16 * v, delay: 0.5, to: 180 });
      case 'huskSwing': return this.burst({ freq: 420 * r(), q: 1.6, time: 0.3, vol: 0.45 * v, to: 1100 });
      case 'hurt':
        this.burst({ freq: 240, q: 1, time: 0.16, vol: 0.8 * v });
        return this.tone(190, 85, 0.2, 0.28 * v, 'sawtooth', 700);
      case 'death':
        this.tone(147, 73, 2.6, 0.3, 'sawtooth', 420);
        this.tone(110, 55, 3, 0.4, 'sine');
        return this.tone(174, 87, 2.4, 0.18, 'sawtooth', 360);
      case 'blade': return this.burst({ freq: 260, q: 1.3, time: 0.55, vol: 0.4 * v, to: 720 });
      case 'lever':
        this.burst({ freq: 900, q: 5, time: 0.07, vol: 0.55 });
        this.tone(220, 150, 0.12, 0.3, 'square', 900);
        return this.burst({ freq: 420, q: 3, time: 0.13, vol: 0.6, delay: 0.16 });
      case 'gate':
        for (let i = 0; i < 17; i++) this.burst({ freq: 480 + (i % 3) * 130, q: 6, time: 0.06, vol: 0.38 * v, delay: i * 0.145 });
        this.burst({ freq: 130, q: 0.8, time: 2.5, vol: 0.5 * v });
        return this.burst({ freq: 95, q: 0.8, time: 0.4, vol: 1.1 * v, delay: 2.5 });
      case 'key': return [0, 7, 12].forEach((n, i) => this.chime(587 * Math.pow(2, n / 12), i * 0.09, 0.16));
      case 'relic': return [0, 3, 7, 10, 14, 19].forEach((n, i) => this.chime(293.7 * Math.pow(2, n / 12), i * 0.13, 0.17));
      case 'beacon':
        this.burst({ freq: 300, q: 0.6, time: 0.9, vol: 0.6, to: 1500 });
        return [0, 7, 12, 16].forEach((n, i) => this.chime(146.8 * Math.pow(2, n / 12), 0.15 + i * 0.05, 0.2));
      case 'rest': return this.burst({ freq: 400, q: 0.6, time: 0.6, vol: 0.35, to: 1200 });
      case 'crumble':
        for (let i = 0; i < 7; i++) this.burst({ freq: 260 + Math.random() * 500, q: 2, time: 0.09, vol: 0.4, delay: i * 0.1 * r() });
        return;
      case 'block': return this.burst({ freq: 150, q: 1.4, time: 1.45, vol: 0.85 });
      case 'locked':
        this.burst({ freq: 1200, q: 7, time: 0.05, vol: 0.4 });
        return this.burst({ freq: 900, q: 7, time: 0.05, vol: 0.4, delay: 0.1 });
      case 'complete': return [0, 7, 12, 15, 19, 24].forEach((n, i) => this.chime(146.8 * Math.pow(2, n / 12), i * 0.22, 0.24));
    }
  }

  private chime(freq: number, delay: number, vol: number) {
    const at = this.ctx!.currentTime + delay;
    for (const [k, v, t] of [[1, 1, 1.9], [2, 0.3, 1.1], [3.01, 0.14, 0.6]]) {
      const g = this.gain(0, this.sfx);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vol * v, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, at + t);
      this.osc('sine', freq * k, at, t, g);
    }
  }
  private tone(from: number, to: number, time: number, vol: number, type: OscillatorType, cut = 0) {
    const at = this.ctx!.currentTime;
    const g = this.gain(vol, this.sfx);
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0005, at + time);
    let out: AudioNode = g;
    if (cut) {
      const f = this.ctx!.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cut;
      f.connect(g);
      out = f;
    }
    this.osc(type, from, at, time, out).frequency.exponentialRampToValueAtTime(to, at + time);
  }
  /** A throat: buzz through two moving vowels, with breath on top. */
  private voice(freq: number, time: number, vol: number, bend: number) {
    const c = this.ctx!, at = c.currentTime;
    const g = this.gain(0, this.sfx);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol * 2.2, at + time * 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, at + time);
    for (const [f0, f1] of [[430, 300], [950, 720]]) {
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 5;
      f.frequency.setValueAtTime(f0, at);
      f.frequency.linearRampToValueAtTime(f1, at + time);
      f.connect(g);
      for (const d of [0, 32]) {
        const o = this.osc('sawtooth', freq, at, time, f, d);
        o.frequency.linearRampToValueAtTime(freq * bend, at + time);
        const shake = c.createOscillator();
        shake.frequency.value = 23 + d * 0.2;
        shake.connect(this.gain(freq * 0.12, o.frequency));
        shake.start(at);
        shake.stop(at + time);
      }
    }
    this.burst({ freq: 700, q: 0.8, time, vol: vol * 0.35 });
  }
  private burst(o: { freq: number; q: number; time: number; vol: number; delay?: number; to?: number }) {
    const c = this.ctx!, at = c.currentTime + (o.delay ?? 0);
    const s = c.createBufferSource();
    s.buffer = this.hiss;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = o.q;
    f.frequency.setValueAtTime(o.freq, at);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, at + o.time);
    const g = this.gain(0, this.sfx);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.vol * 1.6), at + Math.min(0.012, o.time * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0002, at + o.time);
    s.connect(f).connect(g);
    s.start(at, Math.random());
    s.stop(at + o.time + 0.02);
  }

  private noiseLoop(freq: number, q: number, type: BiquadFilterType) {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.hiss;
    s.loop = true;
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    s.connect(f);
    s.start();
    return f;
  }
  private osc(type: OscillatorType, freq: number, at: number, time: number, to: AudioNode, detune = 0) {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    o.detune.value = detune;
    o.connect(to);
    o.start(at);
    o.stop(at + time + 0.02);
    return o;
  }
  private gain(value: number, to: AudioNode | AudioParam) {
    const g = this.ctx!.createGain();
    g.gain.value = value;
    g.connect(to as AudioNode);
    return g;
  }
}

export type Effect =
  | 'step' | 'jump' | 'land' | 'hardLand' | 'grab' | 'throw' | 'daggerWall' | 'daggerFlesh' | 'huskNotice' | 'huskHurt'
  | 'huskDie' | 'huskSwing' | 'hurt' | 'death' | 'blade' | 'lever' | 'gate' | 'key' | 'relic' | 'beacon' | 'rest' | 'crumble'
  | 'block' | 'locked' | 'complete';
