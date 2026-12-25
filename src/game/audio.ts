type Snd = 'shot' | 'shotgun' | 'rocket' | 'boom' | 'clang' | 'click' | 'pickup' | 'arc' | 'whoosh' | 'crash' | 'splash' | 'beep' | 'go' | 'thud' | 'shield' | 'empty';

/** Everything is synthesised, no audio files. */
export class Sound {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private bufs = new Map<Snd, AudioBuffer>();
  private eng!: { o: OscillatorNode[]; f: BiquadFilterNode; g: GainNode };
  private riv!: { o: OscillatorNode[]; g: GainNode; p: StereoPannerNode; f: BiquadFilterNode };
  private wind!: { g: GainNode; f: BiquadFilterNode };
  private skid!: GainNode;
  private rain!: GainNode;
  volume = 0.7;

  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(comp).connect(c.destination);
    this.render();

    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) curve[i] = Math.tanh((i / 128 - 1) * 2.6);
    const voice = (types: [OscillatorType, number][], dest: AudioNode) => {
      const sh = c.createWaveShaper();
      sh.curve = curve;
      const o = types.map(([t, g]) => {
        const os = c.createOscillator();
        os.type = t;
        const gn = c.createGain();
        gn.gain.value = g;
        os.connect(gn).connect(sh);
        os.start();
        return os;
      });
      sh.connect(dest);
      return o;
    };
    const ef = c.createBiquadFilter();
    ef.type = 'lowpass';
    ef.Q.value = 1.4;
    const eg = c.createGain();
    eg.gain.value = 0;
    ef.connect(eg).connect(this.master);
    this.eng = { o: voice([['sawtooth', 0.5], ['square', 0.3], ['sawtooth', 0.26], ['triangle', 0.5]], ef), f: ef, g: eg };
    const rf = c.createBiquadFilter();
    rf.type = 'lowpass';
    rf.frequency.value = 900;
    const rg = c.createGain();
    rg.gain.value = 0;
    const rp = c.createStereoPanner();
    rf.connect(rg).connect(rp).connect(this.master);
    this.riv = { o: voice([['sawtooth', 0.6], ['square', 0.4]], rf), g: rg, p: rp, f: rf };

    const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, f: number, q: number) => {
      const s = c.createBufferSource();
      s.buffer = noise;
      s.loop = true;
      const fl = c.createBiquadFilter();
      fl.type = type;
      fl.frequency.value = f;
      fl.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      s.connect(fl).connect(g).connect(this.master);
      s.start();
      return { g, f: fl };
    };
    this.wind = loop('bandpass', 500, 0.5);
    this.skid = loop('bandpass', 1500, 2.2).g;
    this.rain = loop('highpass', 2600, 0.3).g;
  }

  private render() {
    const c = this.ctx!, sr = c.sampleRate;
    const mk = (n: Snd, len: number, fn: (t: number, i: number) => number) => {
      const b = c.createBuffer(1, Math.floor(len * sr), sr);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.max(-1, Math.min(1, fn(i / sr, i)));
      this.bufs.set(n, b);
    };
    let lp = 0;
    const N = (k: number) => (lp += (Math.random() * 2 - 1 - lp) * k);
    const R = () => Math.random() * 2 - 1;
    const S = (f: number, t: number) => Math.sin(6.283 * f * t);
    mk('shot', 0.2, (t) => R() * Math.exp(-t * 60) * 0.8 + S(190 * Math.exp(-t * 26), t) * Math.exp(-t * 28) * 0.7 + N(0.12) * Math.exp(-t * 18));
    mk('shotgun', 0.55, (t) => R() * Math.exp(-t * 26) * 0.9 + S(110 * Math.exp(-t * 9), t) * Math.exp(-t * 10) + N(0.05) * 3 * Math.exp(-t * 7));
    mk('rocket', 0.9, (t) => N(0.22) * 1.7 * Math.min(1, t * 30) * Math.exp(-t * 3.4) + R() * 0.25 * Math.exp(-t * 6));
    mk('boom', 1.9, (t) => N(0.035) * 7 * Math.exp(-t * 2.7) + R() * Math.exp(-t * 22) + S(58 * Math.exp(-t * 2.2), t) * Math.exp(-t * 3.2) * 0.9);
    mk('clang', 0.4, (t) => (S(1830, t) + S(2710, t) * 0.7 + S(4130, t) * 0.4) * 0.28 * Math.exp(-t * 16) + R() * 0.5 * Math.exp(-t * 70));
    mk('click', 0.06, (t) => S(1250, t) * Math.exp(-t * 85) * 0.5);
    mk('pickup', 0.38, (t) => (S(t < 0.1 ? 660 : 990, t) * 0.36 + S(t < 0.1 ? 1320 : 1980, t) * 0.12) * Math.exp(-Math.max(0, t - 0.1) * 10));
    mk('arc', 0.5, (t) => R() * (Math.random() < 0.35 ? 1 : 0.08) * Math.exp(-t * 7) + Math.sign(S(92, t)) * 0.3 * Math.exp(-t * 8));
    mk('whoosh', 0.3, (t) => N(0.28) * 1.9 * Math.sin((t / 0.3) * Math.PI) ** 2);
    mk('crash', 1.1, (t) => (R() * Math.exp(-t * 9) + N(0.09) * 3 * Math.exp(-t * 5)) * 0.8 + (t % 0.17 < 0.02 ? R() * Math.exp(-t * 3) : 0) + S(740, t) * 0.2 * Math.exp(-t * 9));
    mk('splash', 1.2, (t) => N(0.32) * 1.7 * Math.min(1, t * 14) * Math.exp(-t * 3.6));
    mk('beep', 0.18, (t) => S(620, t) * 0.5 * Math.exp(-Math.max(0, t - 0.11) * 60));
    mk('go', 0.5, (t) => S(1040, t) * 0.5 * Math.exp(-Math.max(0, t - 0.25) * 14));
    mk('thud', 0.3, (t) => S(82 * Math.exp(-t * 6), t) * Math.exp(-t * 14) + N(0.08) * 1.5 * Math.exp(-t * 16));
    mk('shield', 0.7, (t) => (S(300 + t * 420, t) * 0.3 + S(604 + t * 830, t) * 0.18) * Math.exp(-t * 4.5));
    mk('empty', 0.08, (t) => R() * 0.35 * Math.exp(-t * 90));
  }

  play(n: Snd, vol = 1, rate = 1, pan = 0) {
    const c = this.ctx;
    if (!c || c.state !== 'running' || vol < 0.01) return;
    const s = c.createBufferSource();
    s.buffer = this.bufs.get(n)!;
    s.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
    const g = c.createGain();
    g.gain.value = vol;
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    s.connect(g).connect(p).connect(this.master);
    s.start();
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  /** Continuous voices, called every frame. deep = big twin, high = screaming four. */
  drive(on: boolean, rpm: number, throttle: number, speed: number, skid: number, pitch: number, rainOn: boolean, rival: { rpm: number; dist: number; pan: number } | null, nitro: boolean) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime, k = 0.04;
    const f = (24 + rpm * 118) * pitch;
    const [a, b, h, l] = this.eng.o;
    a.frequency.setTargetAtTime(f, t, k);
    b.frequency.setTargetAtTime(f * 0.5, t, k);
    h.frequency.setTargetAtTime(f * 2.01, t, k);
    l.frequency.setTargetAtTime(f * 0.25 + 9, t, k);
    this.eng.f.frequency.setTargetAtTime(260 + rpm * 1700 + throttle * 1300 + (nitro ? 1500 : 0), t, k);
    this.eng.g.gain.setTargetAtTime(on ? 0.075 + throttle * 0.075 + rpm * 0.045 : 0, t, 0.06);
    this.wind.g.gain.setTargetAtTime(on ? Math.min(0.3, (speed / 75) ** 2 * 0.34) : 0, t, 0.1);
    this.wind.f.frequency.setTargetAtTime(350 + speed * 14, t, 0.1);
    this.skid.gain.setTargetAtTime(on ? Math.min(0.26, skid) : 0, t, 0.05);
    this.rain.gain.setTargetAtTime(rainOn && on ? 0.05 : 0, t, 0.3);
    const rf = rival ? (26 + rival.rpm * 125) * 1.12 : 60;
    this.riv.o[0].frequency.setTargetAtTime(rf, t, k);
    this.riv.o[1].frequency.setTargetAtTime(rf * 0.5, t, k);
    this.riv.p.pan.setTargetAtTime(rival ? rival.pan : 0, t, 0.06);
    this.riv.g.gain.setTargetAtTime(on && rival ? 0.12 / (1 + (rival.dist / 9) ** 1.6) : 0, t, 0.08);
  }
}
