import * as THREE from 'three';

const LOOPS = new Set(['sea', 'wind', 'rain', 'crackle', 'gull_loop', 'dread', 'room', 'oars', 'cylinder_noise', 'pen', 'wiping', 'chalk', 'pouring', 'breathing', 'void', 'cellar']);

/** Everything on the island goes through `world`; what is left when that sinks away goes through `below`. `near` is what
 * he hears wherever he is on the stair or under it: his own feet, and the emptiness. */
export type Bus = 'world' | 'below' | 'near';

export function dbToGain(db: number): number {
  if (db <= -79) return 0;
  return Math.pow(10, db / 20);
}

export function linearToDb(lin: number): number {
  return 20 * Math.log10(Math.max(lin, 0.0001));
}

function makeDistortionCurve(drive: number): Float32Array<ArrayBuffer> {
  const n = 256;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  const k = drive * 20;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = k === 0 ? x : ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

export interface PlayingSound {
  /** Stops the sound, fading over `fadeSec` when given. */
  stop: (fadeSec?: number) => void;
  setVolumeDb: (db: number) => void;
  /** Glides to a level instead of jumping. */
  fadeTo: (db: number, seconds: number) => void;
  setPosition?: (pos: THREE.Vector3) => void;
  onEnded?: (cb: () => void) => void;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private filmLowPass: BiquadFilterNode | null = null;
  private worldGain: GainNode | null = null;
  private belowGain: GainNode | null = null;
  private nearGain: GainNode | null = null;
  private sunk = false;
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private crackleSrc: AudioBufferSourceNode | null = null;
  private activeLoops = new Set<AudioBufferSourceNode>();
  private mutedFlag = false;

  /** Muting turns the output down; the loops keep running, so unmuting brings the whole island back. */
  public get muted(): boolean {
    return this.mutedFlag;
  }

  public set muted(value: boolean) {
    this.mutedFlag = value;
    if (this.ctx && this.masterGain) {
      const g = this.masterGain.gain;
      g.cancelScheduledValues(this.ctx.currentTime);
      g.setTargetAtTime(value ? 0 : 1, this.ctx.currentTime, 0.04);
    }
  }

  /** Silences everything while the page is hidden or the phone is locked. */
  public suspend(): void {
    if (this.ctx?.state === 'running') void this.ctx.suspend();
  }

  public resume(): void {
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }

  public unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.mutedFlag ? 0 : 1;

      const shaper = this.ctx.createWaveShaper();
      shaper.curve = makeDistortionCurve(0.05);
      shaper.oversample = '2x';

      this.filmLowPass = this.ctx.createBiquadFilter();
      this.filmLowPass.type = 'lowpass';
      this.filmLowPass.frequency.value = 3800;
      this.filmLowPass.Q.value = 0.7;

      this.filmLowPass.connect(shaper);
      this.worldGain = this.ctx.createGain();
      this.worldGain.gain.value = this.sunk ? 0 : 1;
      shaper.connect(this.worldGain);
      this.worldGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.buildBelow(this.ctx, this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    void this.startCrackle();
  }

  /** Below there is no film over the sound, only the rock: what is heard is close, and a little of it comes back. */
  private buildBelow(ctx: AudioContext, out: AudioNode): void {
    this.belowGain = ctx.createGain();
    this.belowGain.gain.value = 0;
    const len = Math.floor(ctx.sampleRate * 1.5);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let low = 0;
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        low += ((Math.random() * 2 - 1) - low) * (0.32 - 0.2 * Math.min(1, t));
        d[i] = t < 0.012 ? 0 : low * Math.exp(-t / 0.33);
      }
    }
    const cave = ctx.createConvolver();
    cave.buffer = ir;
    const back = ctx.createGain();
    back.gain.value = 0.5;
    this.nearGain = ctx.createGain();
    for (const g of [this.belowGain, this.nearGain]) {
      g.connect(out);
      g.connect(cave);
    }
    cave.connect(back);
    back.connect(out);
  }

  /** Lets the whole island sink away under stone over `seconds`, the high sounds first, or gives it back. */
  public sink(down: boolean, seconds: number): void {
    this.sunk = down;
    if (!this.ctx || !this.worldGain || !this.belowGain || !this.filmLowPass) return;
    const now = this.ctx.currentTime;
    const tau = Math.max(0.008, seconds / 3);
    const w = this.worldGain.gain;
    w.cancelScheduledValues(now);
    w.setTargetAtTime(down ? 0 : 1, now, tau);
    const f = this.filmLowPass.frequency;
    f.cancelScheduledValues(now);
    f.setTargetAtTime(down ? 160 : 3800, now, down ? tau * 0.55 : tau * 0.8);
    if (!down) this.hearBelow(0, Math.min(seconds, 0.8));
  }

  /** How much of what is down there he can hear. */
  public hearBelow(level: number, seconds: number): void {
    if (!this.ctx || !this.belowGain) return;
    const g = this.belowGain.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setTargetAtTime(level, this.ctx.currentTime, Math.max(seconds, 0.01) / 3);
  }

  private bus(name: Bus): AudioNode | null {
    return name === 'below' ? this.belowGain : name === 'near' ? this.nearGain : this.filmLowPass;
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public getOutputNode(): AudioNode | null {
    return this.filmLowPass;
  }

  private async startCrackle(): Promise<void> {
    if (this.crackleSrc || !this.ctx || !this.masterGain) return;
    const buf = await this.load('crackle');
    if (!buf || !this.ctx || !this.worldGain || this.crackleSrc) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = dbToGain(-26);
    src.connect(g);
    g.connect(this.worldGain);
    src.start();
    this.crackleSrc = src;
  }

  public async load(name: string): Promise<AudioBuffer | null> {
    if (this.buffers.has(name)) return this.buffers.get(name)!;
    if (this.loading.has(name)) return this.loading.get(name)!;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return null;
    const ctx = this.ctx;
    const p = (async () => {
      try {
        const base = import.meta.env.BASE_URL.endsWith('/')
          ? import.meta.env.BASE_URL
          : `${import.meta.env.BASE_URL}/`;
        const res = await fetch(`${base}assets/audio/${name}.ogg`);
        if (!res.ok) throw new Error(`${name}: ${res.status}`);
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.buffers.set(name, decoded);
        return decoded;
      } catch {
        this.loading.delete(name); // let the next call try again
        return null;
      }
    })();
    this.loading.set(name, p);
    return p;
  }

  public warm(names: string[]): void {
    for (const n of names) {
      void this.load(n);
    }
  }

  public updateListener(pos: THREE.Vector3, forward: THREE.Vector3, up: THREE.Vector3): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x;
      l.positionY.value = pos.y;
      l.positionZ.value = pos.z;
      l.forwardX.value = forward.x;
      l.forwardY.value = forward.y;
      l.forwardZ.value = forward.z;
      l.upX.value = up.x;
      l.upY.value = up.y;
      l.upZ.value = up.z;
    } else if (l.setPosition) {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
  }

  public async play(name: string, volumeDb = 0, onEnded?: () => void, bus: Bus = 'world'): Promise<PlayingSound | null> {
    this.unlock();
    const buf = await this.load(name);
    const out = this.bus(bus);
    if (!buf || !this.ctx || !out) {
      onEnded?.();
      return null;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = LOOPS.has(name);
    const g = this.ctx.createGain();
    g.gain.value = dbToGain(volumeDb);
    src.connect(g);
    g.connect(out);
    let stopped = false;
    src.onended = () => {
      this.activeLoops.delete(src);
      if (!stopped) onEnded?.();
    };
    if (src.loop) this.activeLoops.add(src);
    src.start();
    return this.handle(src, g, () => {
      stopped = true;
      this.activeLoops.delete(src);
    });
  }

  public async playAt(
    name: string,
    pos: THREE.Vector3,
    volumeDb = 0,
    maxDist = 14.0,
    refDist = 2.5,
    bus: Bus = 'world',
  ): Promise<PlayingSound | null> {
    this.unlock();
    const buf = await this.load(name);
    const out = this.bus(bus);
    if (!buf || !this.ctx || !out) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = LOOPS.has(name);
    const g = this.ctx.createGain();
    g.gain.value = dbToGain(volumeDb);

    const panner = this.ctx.createPanner();
    // His own feet and hands need no working out of where they are, and that working out is dear on a telephone
    panner.panningModel = name.startsWith('step_') || name.startsWith('bail') ? 'equalpower' : 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDist;
    panner.maxDistance = maxDist;
    panner.rolloffFactor = 1.0;
    panner.positionX.value = pos.x;
    panner.positionY.value = pos.y;
    panner.positionZ.value = pos.z;

    src.connect(g);
    g.connect(panner);
    panner.connect(out);
    if (src.loop) {
      this.activeLoops.add(src);
      src.onended = () => this.activeLoops.delete(src);
    }
    src.start();
    return {
      ...this.handle(src, g, () => this.activeLoops.delete(src)),
      setPosition: (p: THREE.Vector3) => {
        panner.positionX.value = p.x;
        panner.positionY.value = p.y;
        panner.positionZ.value = p.z;
      },
    };
  }

  private handle(src: AudioBufferSourceNode, g: GainNode, onStop: () => void): PlayingSound {
    const ctx = this.ctx!;
    return {
      stop: (fadeSec = 0) => {
        onStop();
        try {
          if (fadeSec > 0) {
            g.gain.setTargetAtTime(0, ctx.currentTime, fadeSec / 4);
            src.stop(ctx.currentTime + fadeSec * 1.3);
          } else {
            src.stop();
          }
        } catch {
          // already stopped
        }
      },
      setVolumeDb: (db: number) => {
        g.gain.value = dbToGain(db);
      },
      fadeTo: (db: number, seconds: number) => {
        g.gain.cancelScheduledValues(ctx.currentTime);
        g.gain.setTargetAtTime(dbToGain(db), ctx.currentTime, Math.max(seconds, 0.01) / 3);
      },
    };
  }

  public stopAllLoops(): void {
    for (const src of this.activeLoops) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    this.activeLoops.clear();
  }
}

export const AudioEngine = new SoundEngine();

export class WeatherSoundController {
  public rain = 0.25;
  public underground = false;
  public indoors = false;
  /** 0 = flat calm, 1 = full gale. */
  public storm = 0.45;
  /** 1 takes the whole weather away. Silence is the loudest thing this game has. */
  public hush = 0;
  private hushNow = 0;
  private stormNow = 0.45;
  private dreadSnd: PlayingSound | null = null;
  /** 0..1, how close the low bed under everything is. */
  public dread = 0;
  private dreadNow = 0;
  public waveCrash = 0; // 0..1 synchronized to heavy cliff wave crash
  public seaProximity = 1.0; // 0.35..1.0 based on distance/height from surf
  private muffle = 0;
  private sea: PlayingSound | null = null;
  private wind: PlayingSound | null = null;
  private rainSnd: PlayingSound | null = null;
  /** Down the stair and in the store: the same sea, come through the ground. */
  public cellar = false;
  private cellarNow = 0;
  private cellarSnd: PlayingSound | null = null;
  private crashSrc: AudioBufferSourceNode | null = null;
  private crashGain: GainNode | null = null;
  private crashFilter: BiquadFilterNode | null = null;
  private disposed = false;

  public async start(): Promise<void> {
    const [sea, wind, rainSnd, dreadSnd, cellarSnd] = await Promise.all([
      AudioEngine.play('sea', -80),
      AudioEngine.play('wind', -80),
      AudioEngine.play('rain', -80),
      AudioEngine.play('dread', -80),
      AudioEngine.play('cellar', -80),
    ]);
    if (this.disposed) {
      sea?.stop();
      wind?.stop();
      rainSnd?.stop();
      dreadSnd?.stop();
      cellarSnd?.stop();
      return;
    }
    this.dreadSnd = dreadSnd;
    this.cellarSnd = cellarSnd;
    this.sea = sea;
    this.wind = wind;
    this.rainSnd = rainSnd;
    this.startCrashSynth();
  }

  private startCrashSynth(): void {
    if (this.crashSrc || this.disposed) return;
    const ctx = AudioEngine.getContext();
    const out = AudioEngine.getOutputNode();
    if (!ctx || !out) return;

    // 4-second looping pink/brown surf roar noise buffer modulated dynamically on wave impacts
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.996 * b0 + white * 0.065;
      b1 = 0.96 * b1 + white * 0.14;
      b2 = 0.72 * b2 + white * 0.35;
      ch[i] = Math.max(-1, Math.min(1, (b0 * 1.15 + b1 * 0.55 + b2 * 0.25) * 0.85));
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    filter.Q.value = 0.85;

    const gain = ctx.createGain();
    gain.gain.value = 0.0;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start();

    this.crashSrc = src;
    this.crashFilter = filter;
    this.crashGain = gain;
  }

  public update(delta: number): void {
    const target = this.underground ? 0.72 : this.indoors ? 0.42 : 0;
    const step = delta * 1.5;
    if (this.muffle < target) this.muffle = Math.min(target, this.muffle + step);
    else if (this.muffle > target) this.muffle = Math.max(target, this.muffle - step);

    // Falls away fast, comes back slowly.
    const hushRate = this.hush > this.hushNow ? 2.2 : 0.35;
    this.hushNow += (this.hush - this.hushNow) * (1 - Math.exp(-hushRate * delta));
    this.stormNow += (this.storm - this.stormNow) * (1 - Math.exp(-0.4 * delta));
    this.dreadNow += (this.dread - this.dreadNow) * (1 - Math.exp(-0.7 * delta));
    this.dreadSnd?.setVolumeDb(this.dreadNow < 0.01 ? -80 : linearToDb(this.dreadNow) - 5);

    this.cellarNow += ((this.cellar ? 1 : 0) - this.cellarNow) * (1 - Math.exp(-1.6 * delta));
    this.cellarSnd?.setVolumeDb(this.cellarNow < 0.01 ? -80 : linearToDb(this.cellarNow) - 9 + this.stormNow * 3 - 9 * this.hushNow);

    const m = -18.0 * this.muffle - 46 * this.hushNow;
    const surgeBoost = this.waveCrash * 4.5 * this.seaProximity * (0.3 + this.stormNow);
    this.sea?.setVolumeDb(-13.0 + this.stormNow * 11 + m + surgeBoost);
    this.wind?.setVolumeDb(-24.0 + this.stormNow * 20 + m * 1.2);
    this.rainSnd?.setVolumeDb(linearToDb(Math.max(this.rain, 0.001)) - 4.0 + m * 1.3);

    if (!this.crashSrc) this.startCrashSynth();
    if (this.crashGain && this.crashFilter) {
      const crash = Math.pow(Math.max(0, Math.min(1, this.waveCrash)), 1.35);
      const targetDb =
        -30.0 + this.stormNow * 8 + crash * 22.0 + m * 1.15 + linearToDb(Math.max(this.seaProximity, 0.25));
      this.crashGain.gain.value = dbToGain(targetDb);
      this.crashFilter.frequency.value = 260 + crash * 1450 * (1 - this.muffle * 0.65);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.sea?.stop();
    this.wind?.stop();
    this.rainSnd?.stop();
    this.dreadSnd?.stop();
    this.dreadSnd = null;
    this.cellarSnd?.stop();
    this.cellarSnd = null;
    try {
      this.crashSrc?.stop();
    } catch {
      // ignore
    }
    this.sea = null;
    this.wind = null;
    this.rainSnd = null;
    this.crashSrc = null;
    this.crashFilter = null;
    this.crashGain = null;
  }
}
