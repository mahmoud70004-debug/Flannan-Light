import * as THREE from 'three';

const LOOPS = new Set(['sea', 'wind', 'rain', 'gull_loop', 'dread', 'room', 'oars', 'cylinder_noise', 'pen', 'wiping', 'chalk', 'pouring', 'breathing', 'void', 'cellar']);

/** Everything on the island goes through `world`; what is left when that sinks away goes through `below`. `near` is what
 * he hears wherever he is on the stair or under it: his own feet, what his hands move, and the emptiness. */
export type Bus = 'world' | 'below' | 'near';

export function dbToGain(db: number): number {
  if (db <= -79) return 0;
  return Math.pow(10, db / 20);
}

export function linearToDb(lin: number): number {
  return 20 * Math.log10(Math.max(lin, 0.0001));
}

export interface PlayingSound {
  /** Stops the sound, fading over `fadeSec` when given. */
  stop: (fadeSec?: number) => void;
  setVolumeDb: (db: number) => void;
  /** Glides to a level instead of jumping. */
  fadeTo: (db: number, seconds: number) => void;
  setPosition?: (pos: THREE.Vector3) => void;
}

/** One thing that is sounding. It outlives the speaker it sounds through: when that has to be built anew, a loop goes on. */
interface Voice {
  name: string;
  buf: AudioBuffer;
  bus: Bus;
  loop: boolean;
  db: number;
  at?: { x: number; y: number; z: number; ref: number; max: number };
  onEnded?: () => void;
  rate?: number;
  done: boolean;
  src?: AudioBufferSourceNode;
  gain?: GainNode;
  pan?: PannerNode;
}

/** Everything between the voices and the loudspeaker. Thrown away whole, and made again, if any of it stops working. */
interface Chain {
  ctx: AudioContext;
  into: Record<Bus, AudioNode>;
  film: BiquadFilterNode;
  world: GainNode;
  below: GainNode;
  room: GainNode;
  master: GainNode;
  meter: AnalyserNode;
}

const FILM_HZ = 7000;
const SUNK_HZ = 160;
/** Below this the meter reads nothing at all, not merely something quiet. */
const NOTHING = 1e-6;
const MOST_AT_ONCE = 28;

class SoundEngine {
  private chain: Chain | null = null;
  private sunk = false;
  private belowLevel = 0;
  private roomLevel = 0;
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private voices = new Set<Voice>();
  private mutedFlag = false;
  /** False while the game is paused or the page is hidden: then silence is what is wanted. */
  private wanted = true;
  private watch = 0;
  private lastTime = -1;
  private stuck = 0;
  private dumb = 0;
  private notRunning = 0;
  private broken = false;
  private builtAt = -1e9;
  private samples = new Float32Array(1024);
  /** How often the speaker has had to be built again, and why the last time. */
  public rebuilt = 0;
  public why = '';
  public peak = 0;

  constructor() {
    // A telephone lets a page sound only from inside a touch, and may take that away again at any time
    for (const e of ['pointerup', 'touchend', 'click', 'keydown'] as const) {
      globalThis.document?.addEventListener(e, () => this.touched(), { capture: true, passive: true });
    }
  }

  private get ctx(): AudioContext | null {
    return this.chain?.ctx ?? null;
  }

  /** Muting turns the output down; the loops keep running, so unmuting brings the whole island back. */
  public get muted(): boolean {
    return this.mutedFlag;
  }

  public set muted(value: boolean) {
    this.mutedFlag = value;
    if (this.chain) this.glide(this.chain.master.gain, value ? 0 : 1, 0.04);
  }

  /** Silences everything while the page is hidden or the phone is locked. */
  public suspend(): void {
    this.wanted = false;
    void this.ctx?.suspend().catch(() => undefined);
  }

  public resume(): void {
    this.wanted = true;
    this.wake();
  }

  /** Anything but running (a call, another program, a lost loudspeaker) is asked to run again. */
  private wake(): void {
    if (this.ctx && this.wanted && this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
  }

  private touched(): void {
    if (!this.chain || !this.wanted) return;
    if (this.notRunning > 3 || this.ctx?.state === 'closed') this.rebuild('would not run');
    this.wake();
  }

  public unlock(): void {
    if (!this.chain) {
      this.chain = this.build();
      if (!this.chain) return;
      if (!this.watch) this.watch = window.setInterval(() => this.look(), 500);
      if (new URLSearchParams(window.location.search).get('snd') === '1') this.showReport();
    }
    this.wake();
  }

  private build(): Chain | null {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    // A longer breath on a telephone, so that a frame that comes late does not tear the sound
    const phone = window.matchMedia?.('(pointer: coarse)').matches;
    const ctx = new AC({ latencyHint: phone ? 0.09 : 'interactive' });
    ctx.addEventListener('error', () => {
      if (this.ctx === ctx) this.broken = true;
    });
    const gain = (v: number): GainNode => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    const master = gain(this.mutedFlag ? 0 : 1);
    master.connect(ctx.destination);
    // Nothing is ever allowed to strike the end of the scale: that is what buzzes in a small loudspeaker
    const hold = ctx.createDynamicsCompressor();
    hold.threshold.value = -12;
    hold.knee.value = 10;
    hold.ratio.value = 8;
    hold.attack.value = 0.004;
    hold.release.value = 0.22;
    const trim = gain(0.8); // the compressor makes up for what it takes, and a little over
    const top = ctx.createWaveShaper();
    const curve = new Float32Array(new ArrayBuffer(2049 * 4));
    for (let i = 0; i < 2049; i++) {
      const x = i / 1024 - 1;
      const a = Math.abs(x);
      curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25));
    }
    top.curve = curve;
    hold.connect(trim);
    trim.connect(top);
    top.connect(master);
    const meter = ctx.createAnalyser();
    meter.fftSize = 1024;
    top.connect(meter);
    const deep = ctx.createBiquadFilter();
    deep.type = 'highpass';
    deep.frequency.value = 42;
    deep.Q.value = 0.5;
    deep.connect(hold);

    const film = ctx.createBiquadFilter();
    film.type = 'lowpass';
    film.frequency.value = this.sunk ? SUNK_HZ : FILM_HZ;
    film.Q.value = 0.5;
    const world = gain(this.sunk ? 0 : 1);
    const open = gain(1.5);
    open.connect(film);
    film.connect(world);
    world.connect(deep);

    const below = gain(this.belowLevel);
    const near = gain(1);
    const room = gain(this.roomLevel);
    const walls = ctx.createConvolver();
    walls.buffer = this.stone(ctx);
    below.connect(deep);
    near.connect(deep);
    below.connect(room);
    near.connect(room);
    room.connect(walls);
    walls.connect(deep);
    this.builtAt = performance.now();
    this.lastTime = -1;
    this.stuck = this.dumb = this.notRunning = 0;
    this.broken = false;
    return { ctx, into: { world: open, below, near }, film, world, below, room, master, meter };
  }

  /** What stone gives back of a sound made between it. */
  private stone(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 1.1);
    const ir = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = ir.getChannelData(0);
    let low = 0;
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate;
      low += (Math.random() * 2 - 1 - low) * (0.42 - 0.3 * Math.min(1, t * 1.3));
      d[i] = t < 0.009 ? 0 : low * Math.exp(-t / 0.27) * Math.min(1, (1.1 - t) * 8);
    }
    return ir;
  }

  /** Twice a second: is anything coming out that ought to? The state alone does not tell. */
  private look(): void {
    const c = this.chain;
    if (!c || !this.wanted || document.hidden) {
      this.lastTime = -1;
      return;
    }
    if (c.ctx.state !== 'running') {
      this.notRunning += 1;
      this.lastTime = -1;
      this.wake();
      return;
    }
    this.notRunning = 0;
    const t = c.ctx.currentTime;
    this.stuck = t === this.lastTime ? this.stuck + 1 : 0;
    this.lastTime = t;
    c.meter.getFloatTimeDomainData(this.samples);
    let peak = 0;
    let sick = false;
    for (const v of this.samples) {
      if (!Number.isFinite(v)) sick = true;
      else peak = Math.max(peak, Math.abs(v));
    }
    this.peak = peak;
    this.dumb = peak < NOTHING && this.shouldBeHeard() ? this.dumb + 1 : 0;
    const why = this.broken ? 'lost' : sick ? 'not a number' : this.stuck >= 3 ? 'clock stopped' : this.dumb >= 4 ? 'dumb' : '';
    if (why && performance.now() - this.builtAt > 4000) this.rebuild(why);
  }

  private shouldBeHeard(): boolean {
    for (const v of this.voices) {
      if (!v.loop || v.at || v.db < -45) continue;
      if (v.bus === 'near' || (v.bus === 'world' && !this.sunk) || (v.bus === 'below' && this.belowLevel > 0.1)) return true;
    }
    return false;
  }

  private rebuild(why: string): void {
    const old = this.chain;
    this.rebuilt += 1;
    this.why = why;
    this.chain = this.build();
    void old?.ctx.close().catch(() => undefined);
    for (const v of [...this.voices]) {
      if (v.src) v.src.onended = null;
      if (v.loop) this.sound(v);
      else this.finish(v);
    }
    this.wake();
  }

  private glide(p: AudioParam, to: number, tau: number): void {
    if (!this.ctx) return;
    p.cancelScheduledValues(this.ctx.currentTime);
    p.setTargetAtTime(to, this.ctx.currentTime, tau);
  }

  /** Lets the whole island sink away under stone over `seconds`, the high sounds first, or gives it back. */
  public sink(down: boolean, seconds: number): void {
    this.sunk = down;
    const tau = Math.max(0.008, seconds / 3);
    if (this.chain) {
      this.glide(this.chain.world.gain, down ? 0 : 1, tau);
      this.glide(this.chain.film.frequency, down ? SUNK_HZ : FILM_HZ, down ? tau * 0.55 : tau * 0.8);
    }
    if (!down) this.hearBelow(0, Math.min(seconds, 0.8));
  }

  /** How much of what is down there he can hear. */
  public hearBelow(level: number, seconds: number): void {
    this.belowLevel = level;
    if (this.chain) this.glide(this.chain.below.gain, level, Math.max(seconds, 0.01) / 3);
  }

  /** How much the walls about him give back: 0 under the sky. */
  public walls(level: number): void {
    if (Math.abs(level - this.roomLevel) < 0.02) return;
    this.roomLevel = level;
    if (this.chain) this.glide(this.chain.room.gain, level, 0.25);
  }

  public async load(name: string): Promise<AudioBuffer | null> {
    if (this.buffers.has(name)) return this.buffers.get(name)!;
    if (this.loading.has(name)) return this.loading.get(name)!;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return null;
    const p = (async () => {
      try {
        const base = import.meta.env.BASE_URL.endsWith('/')
          ? import.meta.env.BASE_URL
          : `${import.meta.env.BASE_URL}/`;
        const res = await fetch(`${base}assets/audio/${name}.ogg`);
        if (!res.ok) throw new Error(`${name}: ${res.status}`);
        const arr = await res.arrayBuffer();
        const decoded = await this.ctx!.decodeAudioData(arr);
        this.buffers.set(name, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.loading.delete(name); // after a failure the next call tries again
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
    if (!Number.isFinite(pos.x + pos.y + pos.z + forward.x + forward.y + forward.z + up.x + up.y + up.z)) return;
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
    if (!buf || !this.chain) {
      onEnded?.();
      return null;
    }
    return this.begin({ name, buf, bus, loop: LOOPS.has(name), db: volumeDb, onEnded, done: false });
  }

  public async playAt(
    name: string,
    pos: THREE.Vector3,
    volumeDb = 0,
    maxDist = 14.0,
    refDist = 2.5,
    bus: Bus = 'world',
    rate = 1,
  ): Promise<PlayingSound | null> {
    const at = { x: pos.x, y: pos.y, z: pos.z, ref: refDist, max: maxDist };
    this.unlock();
    const buf = await this.load(name);
    if (!buf || !this.chain) return null;
    return this.begin({ name, buf, bus, loop: LOOPS.has(name), db: volumeDb, at, rate, done: false });
  }

  /** How many of each are sounding now. */
  public sounding(): Record<string, number> {
    const n: Record<string, number> = {};
    for (const v of this.voices) n[v.name] = (n[v.name] ?? 0) + 1;
    return n;
  }

  private begin(v: Voice): PlayingSound | null {
    if (!v.loop && this.voices.size >= MOST_AT_ONCE) {
      const oldest = [...this.voices].find((o) => !o.loop && !o.onEnded);
      if (oldest) this.finish(oldest);
    }
    this.voices.add(v);
    this.sound(v);
    return {
      stop: (fadeSec = 0) => {
        if (v.done) return;
        v.onEnded = undefined;
        if (fadeSec <= 0 || !this.ctx || !v.gain || !v.src) return this.finish(v);
        v.loop = false; // on its way out, and not to be brought back
        this.glide(v.gain.gain, 0, fadeSec / 4);
        try {
          v.src.stop(this.ctx.currentTime + fadeSec * 1.3);
        } catch {
          this.finish(v);
        }
      },
      setVolumeDb: (db: number) => this.level(v, db, 0.06),
      fadeTo: (db: number, seconds: number) => this.level(v, db, Math.max(seconds, 0.01) / 3),
      setPosition: (p: THREE.Vector3) => {
        if (!v.at || !Number.isFinite(p.x + p.y + p.z)) return;
        v.at.x = p.x;
        v.at.y = p.y;
        v.at.z = p.z;
        if (v.pan) this.place(v.pan, v.at);
      },
    };
  }

  private level(v: Voice, db: number, tau: number): void {
    if (v.done || !Number.isFinite(db) || Math.abs(db - v.db) < 0.1) return;
    v.db = db;
    if (v.gain) this.glide(v.gain.gain, dbToGain(db), tau); // a level that jumps once a frame is itself a buzz
  }

  private place(pan: PannerNode, at: { x: number; y: number; z: number }): void {
    pan.positionX.value = at.x;
    pan.positionY.value = at.y;
    pan.positionZ.value = at.z;
  }

  private sound(v: Voice): void {
    const c = this.chain;
    if (!c) return;
    const src = c.ctx.createBufferSource();
    src.buffer = v.buf;
    src.loop = v.loop;
    if (v.rate) src.playbackRate.value = v.rate;
    const g = c.ctx.createGain();
    g.gain.value = dbToGain(v.db);
    src.connect(g);
    v.src = src;
    v.gain = g;
    v.pan = undefined;
    if (v.at) {
      const pan = c.ctx.createPanner();
      pan.panningModel = 'equalpower'; // the other kind costs a telephone more than all the rest together
      pan.distanceModel = 'inverse';
      pan.refDistance = v.at.ref;
      pan.maxDistance = v.at.max;
      pan.rolloffFactor = 1;
      this.place(pan, v.at);
      g.connect(pan);
      pan.connect(c.into[v.bus]);
      v.pan = pan;
    } else g.connect(c.into[v.bus]);
    src.onended = () => this.finish(v);
    src.start();
  }

  /** Takes it out of the works altogether: what has been heard must not go on being worked out. */
  private finish(v: Voice): void {
    if (v.done) return;
    v.done = true;
    this.voices.delete(v);
    if (v.src) {
      v.src.onended = null;
      try {
        v.src.stop();
      } catch {
        // not begun, or over
      }
      v.src.disconnect();
    }
    v.gain?.disconnect();
    v.pan?.disconnect();
    v.onEnded?.();
  }

  public stopAllLoops(): void {
    for (const v of [...this.voices]) if (v.loop) this.finish(v);
  }

  private showReport(): void {
    const line = document.createElement('div');
    line.style.cssText = 'position:fixed;left:8px;top:4px;z-index:9999;font:12px monospace;color:#9fc4ff;pointer-events:none';
    document.body.appendChild(line);
    window.setInterval(() => (line.textContent = this.report()), 500);
  }

  /** One line for whoever is looking for a fault on a telephone (?snd=1). */
  public report(): string {
    const c = this.ctx;
    return `${c?.state ?? 'none'} ${c?.currentTime.toFixed(0) ?? 0}s peak ${linearToDb(this.peak).toFixed(0)} voices ${this.voices.size} sunk ${this.sunk ? 1 : 0} rebuilt ${this.rebuilt} ${this.why}`;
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
  private surge = 0;
  /** The weather is let in over the first few seconds; it does not start with a blow. */
  private risen = 0;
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
    this.cellarSnd?.setVolumeDb(this.cellarNow < 0.01 ? -80 : linearToDb(this.cellarNow) - 11 + this.stormNow * 3 - 9 * this.hushNow);

    const m = -18.0 * this.muffle - 46 * this.hushNow;
    this.surge += (this.waveCrash - this.surge) * (1 - Math.exp(-1.6 * delta));
    const surgeBoost = this.surge * 3 * this.seaProximity;
    this.risen = Math.min(1, this.risen + delta / 5);
    const rise = 24 * (1 - this.risen) ** 2;
    this.sea?.setVolumeDb(-9.0 + this.stormNow * 11 + m + surgeBoost - rise);
    this.wind?.setVolumeDb(-24.0 + this.stormNow * 20 + m * 1.2 - rise);
    this.rainSnd?.setVolumeDb(linearToDb(Math.max(this.rain, 0.001)) - 1.0 + m * 1.3 - rise);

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
    this.sea = null;
    this.wind = null;
    this.rainSnd = null;
  }
}
