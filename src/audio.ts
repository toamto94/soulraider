export type Channel = 'music' | 'effects';
/** Volumes run from 0 to 100; at this one everything sounds as it was mixed. */
export const NORMAL_VOLUME = 70;
const loudness = (volume: number) => (volume / NORMAL_VOLUME) ** 2;

/** All sound is made on the fly, so there is nothing to download. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private reverb!: ConvolverNode;
  /** The player's own volumes: everything passes through these, echo included. */
  private musicLevel!: GainNode;
  private effectsLevel!: GainNode;
  private effectsEcho!: GainNode;
  readonly volume: Record<Channel, number> = { music: NORMAL_VOLUME, effects: NORMAL_VOLUME };
  private hiss!: AudioBuffer;
  /** Low unrest that only swells while something hunts the player. */
  private dread!: GainNode;
  /** Where effects go; scares and far-off sounds use a place of their own. */
  private out!: AudioNode;
  private nextNote = 0;
  private beat = 0;
  private nextOmen = 14;
  private nextHeart = 0;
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
    // Rounds off what still gets through, so that shocks never crackle.
    const soft = c.createWaveShaper();
    soft.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh(((i / 1024) - 1) * 1.5) * 0.8);
    soft.oversample = '2x';
    limiter.connect(this.gain(0.67, soft));
    soft.connect(c.destination);
    this.master = this.gain(this.muted ? 0 : 1.5, limiter);
    this.musicLevel = this.gain(loudness(this.volume.music), this.master);
    this.effectsLevel = this.gain(loudness(this.volume.effects), this.master);
    this.sfx = this.gain(1.9, this.effectsLevel);
    this.music = this.gain(0.62, this.musicLevel);

    this.hiss = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const h = this.hiss.getChannelData(0);
    for (let i = 0; i < h.length; i++) h[i] = Math.random() * 2 - 1;

    // A long, dark echo, as if between cliffs.
    const tail = c.createBuffer(2, c.sampleRate * 5, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = tail.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        low += (Math.random() * 2 - 1 - low) * (0.42 - t * 0.38);
        d[i] = low * Math.pow(1 - t, 2.6);
      }
    }
    this.reverb = c.createConvolver();
    this.reverb.buffer = tail;
    this.reverb.connect(this.gain(0.55, this.master));
    this.effectsEcho = this.gain(loudness(this.volume.effects), this.reverb);
    this.musicLevel.connect(this.gain(1.1, this.reverb));
    this.sfx.connect(this.gain(0.2, this.effectsEcho));
    this.out = this.sfx;

    this.wind();
    this.drone();
    // Crackling fire, turned up near a brazier.
    this.fire = this.gain(0, this.sfx);
    this.noiseLoop(520, 0.7, 'bandpass').connect(this.fire);
    this.nextNote = c.currentTime + 1;
  }

  setVolume(channel: Channel, volume: number) {
    this.volume[channel] = Math.max(0, Math.min(100, Math.round(volume)));
    if (!this.ctx) return;
    const levels = channel === 'music' ? [this.musicLevel] : [this.effectsLevel, this.effectsEcho];
    for (const l of levels) l.gain.setTargetAtTime(loudness(this.volume[channel]), this.ctx.currentTime, 0.03);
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
  update(dt: number, combat: boolean, fireDistance: number, health: number) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    this.tension += ((combat ? 1 : 0) - this.tension) * (1 - Math.exp(-dt * (combat ? 1.4 : 0.25)));
    this.dread.gain.setTargetAtTime(this.tension * 0.2, c.currentTime, 0.2);
    this.fire.gain.setTargetAtTime(Math.max(0, 1 - fireDistance / 9) * 0.16, c.currentTime, 0.1);
    if (fireDistance < 7 && Math.random() < dt * 9 * (1 - fireDistance / 7)) this.burst({ freq: 1800 + Math.random() * 3000, q: 3, time: 0.02, vol: 0.04 + Math.random() * 0.07 });
    while (this.nextNote < c.currentTime + 0.25) this.score(this.nextNote);
    if (!combat && (this.nextOmen -= dt) < 0) {
      this.nextOmen = 16 + Math.random() * 26;
      const far: Effect[] = ['groan', 'drip', 'pebbles', 'chains', 'whisper'];
      this.play(far[Math.floor(Math.random() * far.length)], 0.35 + Math.random() * 0.3);
    }
    // Badly hurt: the own heart gets loud.
    if (health > 0 && health < 0.35 && (this.nextHeart -= dt) < 0) {
      this.nextHeart = 0.62 + health * 0.9;
      this.tone(62, 40, 0.16, 0.55, 'sine');
      setTimeout(() => this.ctx?.state === 'running' && this.tone(54, 36, 0.18, 0.4, 'sine'), 190);
    }
  }

  // --- Music ---------------------------------------------------------------------

  /**
   * One pulse and four notes, over and over. Only the colour of the notes
   * drifts, and now and then one of them is missing or bends out of tune.
   */
  private score(at: number) {
    const step = 1.35 - this.tension * 0.35;
    const i = this.beat % 8;
    const round = Math.floor(this.beat / 8);
    if (i % 2 === 0) this.pulse(at, i === 0 ? 0.2 : 0.11);
    // D, E flat, D, A flat: it never settles.
    const line: Record<number, number> = { 0: 0, 3: 1, 4: 0, 6: -6 };
    const note = line[i];
    if (note !== undefined && !(round % 4 === 3 && i > 3)) {
      const bend = round % 3 === 2 && i === 6 ? -45 : 0;
      this.glass(146.83 * Math.pow(2, note / 12), at + 0.02, 0.075, bend);
    }
    // Every so often a far, high tone, more felt than heard.
    if (i === 0 && round % 3 === 1) this.glass(1174.7 * Math.pow(2, (round % 2 ? 1 : 6) / 12), at + step * 2, 0.008, 20, 7);
    this.nextNote += step;
    this.beat++;
  }

  /** A soft, deep beat, like something breathing under the stone. */
  private pulse(at: number, vol: number) {
    const g = this.gain(0, this.music);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0005, at + 1.1);
    this.osc('sine', 73.4, at, 1.15, g).frequency.exponentialRampToValueAtTime(48, at + 0.5);
  }
  /** A bowed glass: slow to speak, long to fade, never quite steady. */
  private glass(freq: number, at: number, vol: number, bend = 0, len = 4.2) {
    const c = this.ctx!;
    for (const [k, v] of [[1, 1], [2.003, 0.22], [3.01, 0.06]]) {
      const g = this.gain(0, this.music);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vol * v, at + 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, at + len / Math.sqrt(k));
      const o = this.osc('sine', freq * k, at, len, g);
      o.detune.linearRampToValueAtTime(bend, at + len);
      const sway = c.createOscillator();
      sway.frequency.value = 4.1 + Math.random() * 0.6;
      sway.connect(this.gain(5, o.detune));
      sway.start(at);
      sway.stop(at + len);
    }
  }

  private wind() {
    const c = this.ctx!;
    for (const [freq, q, vol, rate] of [[340, 1.1, 0.075, 0.07], [900, 3.5, 0.02, 0.11]]) {
      const g = this.gain(vol, this.effectsLevel);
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
    const c = this.ctx!;
    const hum = (freq: number, type: OscillatorType, cut: number, to: AudioNode, vol: number, detune: number[]) => {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cut;
      f.connect(this.gain(vol, to));
      const breath = c.createOscillator();
      breath.frequency.value = 0.045;
      breath.connect(this.gain(cut * 0.4, f.frequency));
      breath.start();
      for (const d of detune) {
        const o = c.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        o.detune.value = d;
        o.connect(f);
        o.start();
      }
    };
    // Two strings a hair apart beat slowly against each other.
    hum(36.7, 'sawtooth', 150, this.music, 0.11, [-5, 4]);
    hum(73.4, 'sine', 400, this.music, 0.05, [0, 9]);
    this.dread = this.gain(0, this.music);
    hum(51.9, 'sawtooth', 240, this.dread, 0.8, [-14, 11]);
    hum(38.9, 'sawtooth', 200, this.dread, 0.8, [0, 17]);
  }

  // --- Effects ---------------------------------------------------------------------

  play(name: Effect, near = 1) {
    const c = this.ctx;
    if (!c || c.state !== 'running' || near <= 0.02) return;
    const v = near;
    const r = () => 0.88 + Math.random() * 0.24;
    switch (name) {
      case 'step':
        // Soft leather on stone: a dull tap and a little grit.
        this.burst({ freq: 170 * r(), q: 0.7, time: 0.06, vol: 0.075 * v * r() });
        return this.burst({ freq: 1500 * r(), q: 0.6, time: 0.05, vol: 0.013 * v * r(), delay: 0.012 });
      case 'jump':
        this.burst({ freq: 700 * r(), q: 0.7, time: 0.16, vol: 0.14 * v, to: 1500 });
        return this.burst({ freq: 170, q: 0.8, time: 0.08, vol: 0.32 * v });
      case 'land':
        this.burst({ freq: 130 * r(), q: 0.8, time: 0.15, vol: 0.36 * v });
        return this.burst({ freq: 1500 * r(), q: 0.7, time: 0.09, vol: 0.06 * v });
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
      case 'huskNotice':
        this.strings([220, 233.1], 1.6, 0.05 * v, 0.7);
        return this.voice(78 * r(), 1.3, 0.24 * v, 1.25);
      case 'ambush':
        // The scare: everything at once, then the growl on its own.
        this.strings([415.3, 440, 466.2, 622.3, 659.3], 1.9, 0.07, 0.02);
        this.tone(95, 27, 1.7, 0.6, 'sine');
        this.burst({ freq: 190, q: 0.6, time: 0.9, vol: 0.6 });
        this.burst({ freq: 1300, q: 0.5, time: 0.35, vol: 0.4, to: 300 });
        for (let i = 0; i < 9; i++) this.burst({ freq: 400 + Math.random() * 900, q: 2, time: 0.07, vol: 0.25, delay: 0.1 + i * 0.09 * r() });
        return this.voice(66, 1.7, 0.5, 1.5);
      case 'trapCrack':
        for (const d of [0, 0.07, 0.21, 0.3, 0.46]) this.burst({ freq: 1500 * r(), q: 1.2, time: 0.05, vol: 0.55, delay: d });
        return this.burst({ freq: 210, q: 1, time: 0.6, vol: 0.5 });
      case 'trapFall':
        this.strings([311.1, 329.6, 349.2], 1.3, 0.055, 0.03, 0.5);
        this.tone(130, 24, 1.5, 0.5, 'sine');
        this.burst({ freq: 900, q: 0.5, time: 0.7, vol: 0.35, to: 140 });
        for (let i = 0; i < 12; i++) this.burst({ freq: 220 + Math.random() * 600, q: 1.6, time: 0.12, vol: 0.4 * (1 - i / 14), delay: 0.25 + i * 0.09 * r() });
        return;
      case 'groan': return this.afar(() => this.voice(58 * r(), 2.6, 0.3 * v, 0.7));
      case 'scream': return this.afar(() => { this.strings([587.3, 622.3], 2.2, 0.03 * v, 0.5, 0.6); this.voice(310, 1.7, 0.32 * v, 0.55); });
      case 'breath': return this.afar(() => { for (const d of [0, 1.3, 2.7]) { this.burst({ freq: 620, q: 1.1, time: 0.7, vol: 0.2 * v, delay: d, to: 1150 }); this.burst({ freq: 900, q: 1.1, time: 0.6, vol: 0.14 * v, delay: d + 0.62, to: 380 }); } });
      case 'whisper': return this.afar(() => { for (let i = 0; i < 11; i++) this.burst({ freq: 1700 + Math.random() * 2600, q: 3.5, time: 0.08 + Math.random() * 0.16, vol: 0.12 * v, delay: i * 0.15 * r(), to: 1400 + Math.random() * 2500 }); });
      case 'drip': return this.afar(() => { this.tone(1300, 720, 0.09, 0.16 * v, 'sine'); });
      case 'pebbles': return this.afar(() => { let d = 0; for (let i = 0; i < 9; i++) this.burst({ freq: 900 + Math.random() * 1400, q: 4, time: 0.035, vol: 0.24 * v * (1 - i / 11), delay: (d += 0.05 + Math.random() * 0.17) }); });
      case 'chains': return this.afar(() => { for (let i = 0; i < 10; i++) for (const f of [1700, 2900]) this.burst({ freq: f * r(), q: 14, time: 0.12, vol: 0.4 * v, delay: i * 0.13 + Math.random() * 0.07 }); });
      case 'horn':
        this.strings([55, 58.3, 82.4], 4.5, 0.16 * v, 1.2);
        return this.tone(41, 36, 4.2, 0.5 * v, 'sine');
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
      case 'relic': return [0, 1, 7, 13].forEach((n, i) => this.chime(293.7 * Math.pow(2, n / 12), i * 0.24, 0.12));
      case 'beacon':
        this.burst({ freq: 300, q: 0.6, time: 0.9, vol: 0.6, to: 1500 });
        return [0, 7, 12].forEach((n, i) => this.chime(146.8 * Math.pow(2, n / 12), 0.15 + i * 0.05, 0.13));
      case 'rest': return this.burst({ freq: 400, q: 0.6, time: 0.6, vol: 0.35, to: 1200 });
      case 'crumble':
        for (let i = 0; i < 7; i++) this.burst({ freq: 260 + Math.random() * 500, q: 2, time: 0.09, vol: 0.4, delay: i * 0.1 * r() });
        return;
      case 'block': return this.burst({ freq: 150, q: 1.4, time: 1.45, vol: 0.85 });
      case 'locked':
        this.burst({ freq: 1200, q: 7, time: 0.05, vol: 0.4 });
        return this.burst({ freq: 900, q: 7, time: 0.05, vol: 0.4, delay: 0.1 });
      case 'complete': return [0, 1, 7, 13].forEach((n, i) => this.chime(146.8 * Math.pow(2, n / 12), i * 0.6, 0.2));
    }
  }

  /** Play something as if far away in the dark, off to one side. */
  private afar(make: () => void) {
    const c = this.ctx!;
    const pan = c.createStereoPanner();
    pan.pan.value = (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.5);
    const dull = c.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 1900;
    dull.connect(pan);
    pan.connect(this.gain(0.35, this.effectsLevel));
    pan.connect(this.gain(1.9, this.effectsEcho));
    this.out = dull;
    make();
    this.out = this.sfx;
  }
  /** Strings that lean on each other; a short attack makes them a shock. */
  private strings(freqs: number[], time: number, vol: number, attack: number, slide = 1.03) {
    const c = this.ctx!, at = c.currentTime;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(3800, at);
    f.frequency.exponentialRampToValueAtTime(500, at + time);
    const g = this.gain(0, this.out);
    f.connect(g);
    g.connect(this.gain(0.6, this.effectsEcho));
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0004, at + time);
    for (const n of freqs) for (const d of [-13, 9]) this.osc('sawtooth', n, at, time, f, d).frequency.linearRampToValueAtTime(n * slide, at + time);
  }

  private chime(freq: number, delay: number, vol: number) {
    const at = this.ctx!.currentTime + delay;
    for (const [k, v, t] of [[1, 1, 1.9], [2, 0.3, 1.1], [3.01, 0.14, 0.6]]) {
      const g = this.gain(0, this.out);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vol * v, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, at + t);
      this.osc('sine', freq * k, at, t, g);
    }
  }
  private tone(from: number, to: number, time: number, vol: number, type: OscillatorType, cut = 0) {
    const at = this.ctx!.currentTime;
    const g = this.gain(vol, this.out);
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
    const g = this.gain(0, this.out);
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
    const g = this.gain(0, this.out);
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
  | 'block' | 'locked' | 'complete' | 'ambush' | 'trapCrack' | 'trapFall'
  | 'groan' | 'scream' | 'breath' | 'whisper' | 'drip' | 'pebbles' | 'chains' | 'horn';
