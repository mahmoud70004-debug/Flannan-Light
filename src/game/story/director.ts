import * as THREE from 'three';
import { AudioEngine, type PlayingSound } from '../audio';
import { FLAME_DROP } from '../lantern';
import { Lighthouse } from '../lighthouse';
import { MeshBuilder } from '../meshBuilder';
import type { HoldStep, InteractableTarget } from '../physics';
import { strokeAt } from './oars';
import { MartinFigure, PresenceFigure, type Figure } from './figures';
import { buildBoat, hangLamp, rowOars, StoryProps } from './props';
import { SceneRunner, type Scene } from './runner';
import { DAYS, DOCS, LAST_DAY, TASK_TITLES, THOUGHTS, voiceLine, type DayScript, type TaskId, type VoiceId } from './script';
import type { SavedProgress, Stage } from './stage';

const TOP = Lighthouse.TOP_Y;
const FLOOR = Lighthouse.FLOOR_Y;
const CELLAR = Lighthouse.STORE_FLOOR_Y;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Store room space to tower space. */
const S = (x: number, y: number, z: number) => V(2.7 + x, CELLAR + y, -8 + z);
const polar = (a: number, r: number, y: number) => MeshBuilder.polar(a, r, y);

const NIGHTS = new Set([6, 10]);

/**
 * Runs the fourteen days. Routine first; every wrong thing is hung on a piece of work
 * or on where the player is looking, never on a random timer.
 */
export class Director {
  public readonly props = new StoryProps();
  private readonly martin = new MartinFigure();
  private readonly other = new PresenceFigure();
  private readonly boat = buildBoat();
  private readonly scenes = new SceneRunner();

  public day = 1;
  private done = new Set<TaskId>();
  private diary: number[] = [];
  private papers: string[] = [];
  private night = false;
  private finished = false;

  private anchors: string[] = [];
  private voices: Array<{ snd: PlayingSound; at: () => THREE.Vector3 | null }> = [];
  private loops = new Map<string, PlayingSound | null>();
  private carrying: 'crate' | 'oil' | null = null;
  private echoSteps = false;
  private boatRowing = false;
  private boatSwell = 0;
  private skipOpening = false;

  constructor(private readonly st: Stage) {
    st.lighthouse.group.add(this.props.root);
    st.scene.add(this.martin.root, this.other.root, this.boat);
    this.boat.visible = false;
  }

  // ------------------------------------------------------------------ helpers

  private get script(): DayScript {
    return DAYS[this.day] ?? DAYS[LAST_DAY];
  }

  private W(local: THREE.Vector3): THREE.Vector3 {
    return this.st.lighthouse.group.localToWorld(local.clone());
  }

  private local(): THREE.Vector3 {
    return this.st.lighthouse.group.worldToLocal(this.st.player.position.clone());
  }

  private eye(): THREE.Vector3 {
    return this.st.player.head.position;
  }

  private distTo(world: THREE.Vector3): number {
    return this.st.player.position.distanceTo(world);
  }

  /** Is this point in front of his eyes, within `deg`, with nothing solid between? */
  private sees(p: THREE.Vector3, deg = 34, maxDist = 60): boolean {
    const eye = this.eye();
    const d = p.clone().sub(eye);
    const len = d.length();
    if (len > maxDist) return false;
    d.divideScalar(Math.max(len, 1e-5));
    const fwd = this.st.player.camera.getWorldDirection(new THREE.Vector3());
    if (fwd.dot(d) < Math.cos((deg * Math.PI) / 180)) return false;
    const hit = this.st.collision.raycastSolid(eye, d, len);
    return hit === null || hit > len - 0.35;
  }

  private seesFigure(f: Figure, deg = 34, maxDist = 40): boolean {
    return f.visible && this.sees(f.eyeWorld(), deg, maxDist);
  }

  private near(world: THREE.Vector3, r: number): () => boolean {
    return () => this.distTo(world) < r;
  }

  private sfx(name: string, world: THREE.Vector3, db = 0, far = 22, ref = 2.5): void {
    void AudioEngine.playAt(name, world, db, far, ref);
  }

  private async loopAt(key: string, name: string, world: THREE.Vector3, db: number, ref = 2.5): Promise<void> {
    if (this.loops.has(key)) return;
    this.loops.set(key, null);
    const s = await AudioEngine.playAt(name, world, db, 40, ref);
    if (!this.loops.has(key)) s?.stop();
    else this.loops.set(key, s);
  }

  private endLoop(key: string, fade = 0.3): void {
    this.loops.get(key)?.stop(fade);
    this.loops.delete(key);
  }

  private think(text: string, seconds = 3.2): void {
    this.st.subtitle({ text, kind: 'thought' }, seconds);
  }

  private hear(text: string, seconds = 2.6): void {
    this.st.subtitle({ text, kind: 'sound' }, seconds);
  }

  private *say(id: VoiceId, speaker: string, at: () => THREE.Vector3 | null, db = 3, ref = 3.2): Scene {
    const l = voiceLine(id);
    void AudioEngine.playAt(`vo_${id}`, at() ?? this.eye(), db, 60, ref).then((snd) => {
      if (snd) this.voices.push({ snd, at });
    });
    this.st.subtitle({ speaker, text: l.text, kind: 'voice' }, l.dur + Math.min(0.5, l.gap));
    yield l.dur + l.gap;
  }

  private warmVoices(prefix: string): void {
    const ids: string[] = [];
    for (let i = 1; i <= 10; i++) {
      try {
        if (voiceLine(`${prefix}_${i}` as VoiceId)) ids.push(`vo_${prefix}_${i}`);
      } catch {
        break;
      }
    }
    AudioEngine.warm(ids);
  }

  /** Puts something usable in the tower. `pos` is in the tower's own space unless world is set. */
  private station(o: {
    id: string;
    pos: THREE.Vector3;
    size: THREE.Vector3;
    prompt: () => string | null;
    press?: () => void;
    hold?: () => HoldStep | null;
    world?: boolean;
  }): void {
    const anchor = new THREE.Object3D();
    anchor.position.copy(o.pos);
    (o.world ? this.st.scene : this.st.lighthouse.group).add(anchor);
    const target: InteractableTarget = {
      id: o.id,
      object3D: anchor,
      boxSize: o.size,
      enabled: () => this.st.controls === 'free' && o.prompt() !== null,
      getPrompt: () => o.prompt() ?? '',
      interact: () => o.press?.(),
      hold: o.hold,
    };
    this.st.collision.addInteractable(target);
    this.anchors.push(o.id);
  }

  private clearStations(): void {
    for (const id of this.anchors) this.st.collision.removeInteractable(id);
    this.anchors = [];
  }

  // -------------------------------------------------------------------- tasks

  private has(t: TaskId): boolean {
    return this.script.tasks.includes(t);
  }

  /** On today's list, not done, and everything it waits for is done. */
  public open(t: TaskId): boolean {
    if (this.night || !this.has(t) || this.done.has(t)) return false;
    const list = this.script.tasks;
    const first = list[0];
    const gated = first === 'cylinder' || first === 'martin';
    if (gated && t !== first && !this.done.has(first)) return false;
    const ok = (x: TaskId) => !list.includes(x) || this.done.has(x);
    if (t === 'light') return list.every((x) => ['light', 'log', 'sleep'].includes(x) || this.done.has(x));
    if (t === 'log') return ok('light');
    if (t === 'sleep') return ok('log');
    if (this.day === 9 && t === 'signal') return ok('store');
    if (this.day === 5 && t === 'oil') return ok('store');
    return true;
  }

  public remaining(): string[] {
    if (this.night) return [this.st.objective];
    return this.script.tasks.filter((t) => !this.done.has(t)).map((t) => this.titleOf(t));
  }

  private titleOf(t: TaskId): string {
    return this.script.titles?.[t] ?? TASK_TITLES[t];
  }

  private refreshObjective(): void {
    if (this.night) return;
    const next = this.script.tasks.find((t) => this.open(t));
    if (next === 'oil' && this.poured) this.st.objective = 'Trim the wick';
    else if (next === 'lens' && this.lensDone.includes(true)) this.st.objective = 'Clean the other side of the lens';
    else this.st.objective = next ? this.titleOf(next) : '';
  }

  private finish(t: TaskId): void {
    if (this.done.has(t)) return;
    this.done.add(t);
    this.refreshObjective();
    this.save();
    this.afterTask(t);
  }

  private save(): void {
    this.st.save(this.progress());
  }

  public progress(): SavedProgress {
    return {
      day: this.day,
      done: [...this.done],
      night: this.night,
      diary: [...this.diary],
      papers: [...this.papers],
      finished: this.finished,
    };
  }

  // --------------------------------------------------------------- beginnings

  public begin(p: SavedProgress, opening: boolean): void {
    this.diary = [...p.diary];
    this.papers = [...p.papers];
    this.finished = p.finished;
    this.day = Math.min(Math.max(1, p.day), LAST_DAY);
    if (opening) {
      this.scenes.run(this.opening(), 'main');
      return;
    }
    if (p.night && NIGHTS.has(this.day)) {
      this.scenes.run(this.nightOf(this.day), 'main');
      return;
    }
    this.scenes.run(this.startDay(this.day, p.done), 'main');
  }

  public skip(): void {
    this.skipOpening = true;
  }

  private *opening(): Scene {
    const st = this.st;
    this.resetProps();
    this.warmVoices('boat');
    AudioEngine.warm(['oars']);
    st.controls = 'look';
    st.letterbox = true;
    st.objective = '';
    st.lantern = 'off';
    st.fogScale = 2.6;
    st.setMood('dusk', 0); // before sunrise, and no light burning ahead
    st.setWeather(1, 0.12, 0.34);
    st.fade(1, 0);
    st.player.sway = 1;
    st.player.fov = 62;
    st.skippable = () => this.skip();

    const sea = st.island.seaward();
    const dock = st.island.walkPoints()[0].clone().setY(0).addScaledVector(sea, 2.6);
    const lines: VoiceId[] = ['boat_1', 'boat_2', 'boat_3', 'boat_4', 'boat_5', 'boat_6', 'boat_7', 'boat_8', 'boat_9'];
    const total = lines.reduce((s, id) => s + voiceLine(id).dur + voiceLine(id).gap, 0) + 9;
    const from = dock.clone().addScaledVector(sea, 52);
    this.boat.visible = true;
    this.boatRowing = true;
    this.boatSwell = 1;
    this.martin.rowing = true;
    this.martin.root.visible = true;
    this.martin.headSpeed = 2;
    st.player.lendLight(this.boat.getObjectByName('lamp') ?? null, -FLAME_DROP, 2.3);
    let t = 0;
    let last = st.elapsed;
    const place = () => {
      const now = st.elapsed;
      t += now - last;
      last = now;
      const k = Math.min(1, t / total);
      const eased = k * (1.12 - 0.12 * k);
      const pos = from.clone().lerp(dock, Math.min(1, eased));
      this.setBoat(pos, st.island.spawnYaw());
      const e = V(0.05, 1.14, 1.5);
      st.player.eye = this.boat.localToWorld(e);
      this.martin.sitIn(this.boat, strokeAt(st.elapsed));
      if (st.elapsed % 9 < 5.5) this.martin.lookToward(st.player.eye);
      else this.martin.lookAhead();
    };
    place();
    st.player.yaw = st.island.spawnYaw() - 0.06;
    st.player.setPitch(-0.03);
    this.scenes.run(this.keepDoing(place), 'boat');
    void this.loopAt('oars', 'oars', this.boat.position, -9, 4);
    yield 1.4;
    st.fade(0, 3.5);
    yield 3.4;
    const mouth = () => this.martin.eyeWorld();
    for (const id of lines) {
      if (this.skipOpening) break;
      if (id === 'boat_7') this.scenes.run(this.fogTo(0.72, 7), 'fog');
      const l = voiceLine(id);
      this.scenes.run(this.say(id, 'Martin', mouth), 'line');
      let waited = 0;
      const start = st.elapsed;
      yield () => {
        waited = st.elapsed - start;
        return this.skipOpening || waited >= l.dur + l.gap;
      };
    }
    this.hushVoices();
    st.subtitle(null);
    st.fade(1, this.skipOpening ? 0.5 : 1.6);
    yield this.skipOpening ? 0.6 : 1.9;
    this.scenes.stop('boat');
    this.scenes.stop('line');
    this.endLoop('oars', 0.6);
    st.skippable = null;
    st.player.eye = null;
    st.player.lendLight(null);
    st.player.sway = 0;
    st.player.fov = st.player.baseFov;
    st.letterbox = false;
    yield* this.startDay(1, [], true);
  }

  private *keepDoing(fn: () => void): Scene {
    for (;;) {
      fn();
      yield 0;
    }
  }

  private *fogTo(v: number, seconds: number): Scene {
    const from = this.st.fogScale;
    const t0 = this.st.elapsed;
    for (;;) {
      const k = Math.min(1, (this.st.elapsed - t0) / seconds);
      this.st.fogScale = from + (v - from) * k * k * (3 - 2 * k);
      if (k >= 1) return;
      yield 0;
    }
  }

  private setBoat(pos: THREE.Vector3, yaw: number): void {
    const t = this.st.elapsed;
    const s = this.boatSwell;
    this.boat.position.set(pos.x, 0.12 + s * (Math.sin(t * 1.15) * 0.16 + Math.sin(t * 2.08) * 0.05), pos.z);
    this.boat.rotation.set(s * Math.sin(t * 1.02 + 0.6) * 0.045, yaw, s * Math.sin(t * 0.83) * 0.06, 'YXZ');
    this.boat.updateMatrixWorld(true);
  }

  /** The boat at the landing, seen from the cliff. */
  private mooredBoat(on: boolean): void {
    this.boat.visible = on;
    this.boatRowing = false;
    this.boatSwell = 0.7;
    if (!on) {
      this.scenes.stop('boat');
      return;
    }
    const isl = this.st.island;
    const side = V(-isl.seaward().z, 0, isl.seaward().x);
    const pos = isl.walkPoints()[0].clone().addScaledVector(isl.seaward(), -1.6).addScaledVector(side, 1.95);
    this.scenes.run(this.keepDoing(() => this.setBoat(pos, isl.spawnYaw())), 'boat');
  }

  private resetProps(): void {
    const p = this.props;
    const st = this.st;
    this.clearStations();
    this.martin.hide();
    this.martin.rowing = false;
    this.martin.walking = false;
    this.martin.headSpeed = 3;
    this.other.hide();
    this.other.mat.emissiveIntensity = 0;
    this.other.mat.color.setHex(0xffffff);
    this.mooredBoat(false);
    this.carrying = null;
    st.setCarried(null);
    this.echoSteps = false;
    p.crate.visible = false;
    p.oilCan.visible = false;
    p.handprint.visible = false;
    p.cups.visible = false;
    p.setFrost(0);
    p.setGrime(0, 0);
    p.setGrime(1, 0);
    p.setPhonograph('bedroom');
    p.phonographTurning = false;
    p.clearPrints();
    p.wallWriting.visible = this.day >= 8;
    (p.farLight.material as THREE.SpriteMaterial).opacity = 0;
    (p.ship.material as THREE.MeshBasicMaterial).opacity = 0;
    for (const k of [...this.loops.keys()]) this.endLoop(k, 0.2);
    const lh = st.lighthouse;
    lh.setChair('home');
    lh.setSconces(1);
    lh.setLamp(false);
    lh.setClockworkSpinning(false);
    lh.toggleTableLantern(false);
    for (const d of [lh.entranceDoor, lh.stairDoor, lh.bedroomDoor, lh.store.door]) {
      d.locked = false;
      d.onUsed = undefined;
      d.setOpen(false, false);
    }
    st.capture = null;
    st.page = null;
    st.signal = null;
    st.scope = false;
    st.eyelids = 0;
    st.dread = 0;
    st.fogScale = 1;
    st.lantern = 'free';
    st.putLanternAway();
    st.weather.hush = 0;
    st.player.flame = 1;
    st.player.eye = null;
    st.player.fov = st.player.baseFov;
  }

  private *startDay(n: number, done: TaskId[] = [], ashore = false): Scene {
    const st = this.st;
    this.day = n;
    this.night = false;
    this.done = new Set(done);
    const d = this.script;
    st.controls = 'none';
    st.fade(1, 0);
    st.objective = '';
    this.resetProps();
    this.save();
    if (n === 4 || n === 7 || n === 9 || n === 12) this.warmVoices(`d${n}`);
    if (n === 1 || n === 11) this.warmVoices('cyl');

    const lit = this.done.has('light');
    st.setMood(lit ? 'dusk' : 'day', 0);
    st.setWeather(d.fog, d.rain, d.storm);
    st.lighthouse.setBarometerPressure(d.glass * 33.864);
    if (lit) {
      st.lighthouse.setLamp(true);
      st.lighthouse.setClockworkSpinning(true);
    }
    if (this.has('lens') && !this.done.has('lens')) {
      this.props.setGrime(0, 0.95);
      this.props.setGrime(1, 0.95);
    }
    this.buildStations();
    this.stageDay(done);
    this.refreshObjective();

    if (ashore) {
      st.teleport(st.island.spawnPoint(), st.island.spawnYaw());
    } else {
      st.teleport(this.W(V(0.25, 0.1, -3.45)), st.island.towerYaw() + (n === 11 ? 0 : 0.0), 0);
    }
    st.card = { over: n === LAST_DAY ? 'The fourteenth day' : `Day ${n}`, title: d.card };
    yield n === 1 && !ashore ? 1.6 : 3.1;
    st.card = null;
    yield 0.9;
    if (!ashore && done.length === 0) st.eyelids = 1;
    st.fade(0, ashore ? 2.4 : 0.4);
    st.controls = 'free';
    if (ashore) this.scenes.run(this.boatLeaves(), 'leaving');
    else if (st.eyelids > 0) this.scenes.run(this.wake(), 'wake');
  }

  private *wake(): Scene {
    const t0 = this.st.elapsed;
    for (;;) {
      const t = this.st.elapsed - t0;
      const blink = t > 1.3 && t < 1.75 ? 0.75 * Math.sin(((t - 1.3) / 0.45) * Math.PI) : 0;
      this.st.eyelids = Math.max(0, Math.max(1 - t / 1.15, blink));
      if (t > 1.8) break;
      yield 0;
    }
    this.st.eyelids = 0;
  }

  /** Martin rows away facing the island, so he watches you until the fog has him. */
  private *boatLeaves(): Scene {
    const st = this.st;
    const sea = st.island.seaward();
    const start = st.island.walkPoints()[0].clone().setY(0).addScaledVector(sea, 4.2);
    this.boat.visible = true;
    this.boatRowing = true;
    this.boatSwell = 1;
    this.martin.rowing = true;
    this.martin.root.visible = true;
    void this.loopAt('oars', 'oars', this.boat.position, -8, 5);
    const t0 = st.elapsed;
    for (;;) {
      const t = st.elapsed - t0;
      const pos = start.clone().addScaledVector(sea, t * 0.95);
      this.setBoat(pos, st.island.spawnYaw() + Math.PI);
      this.martin.sitIn(this.boat, strokeAt(st.elapsed));
      this.martin.lookToward(this.eye());
      const snd = this.loops.get('oars');
      snd?.setPosition?.(this.boat.position);
      if (t > 46) break;
      yield 0;
    }
    this.endLoop('oars', 2);
    this.martin.hide();
    this.martin.rowing = false;
    this.boat.visible = false;
  }

  // ----------------------------------------------------------------- stations

  private buildStations(): void {
    const lh = this.st.lighthouse;

    // The cylinder
    this.station({
      id: 'cylinder',
      pos: this.props.phonograph.position.clone().add(V(0, 0.28, 0)),
      size: V(0.75, 0.85, 0.75),
      prompt: () => {
        if (this.scenes.isRunning('cylinder') || this.day >= 11) return null;
        if (this.open('cylinder')) return 'Play the cylinder';
        return this.done.has('light') || this.day > 1 ? 'Play the cylinder again' : null;
      },
      press: () => this.scenes.run(this.playCylinder(), 'cylinder'),
    });

    // The glass
    this.station({
      id: 'baro',
      pos: Lighthouse.BAROMETER_POS,
      size: V(0.7, 0.8, 0.7),
      prompt: () => 'Read the glass',
      press: () => this.scenes.run(this.readGlass(), 'main'),
    });

    // The lens, the wick and the match all happen at the same place
    const lensA = this.lensStep(0);
    const lensB = this.lensStep(1);
    const wick: HoldStep = {
      seconds: 2.4,
      onStart: () => this.sfx('wind_clack', this.W(V(0, TOP + 1.5, -0.6)), -12),
      onTick: (p) => {
        if (p > 0.5 && !wickSnip) {
          wickSnip = true;
          this.sfx('ratchet', this.W(V(0, TOP + 1.5, -0.6)), -10);
        }
      },
      onDone: () => this.finish('oil'),
    };
    let wickSnip = false;
    const match: HoldStep = {
      seconds: 1.15,
      onStart: () => this.sfx('rag', this.W(V(0, TOP + 1.5, -0.6)), -14),
      onDone: () => this.scenes.run(this.lightLamp(), 'light'),
    };
    const relight: HoldStep = { seconds: 2.0, onDone: () => this.scenes.run(this.relit(), 'light') };
    const optic = polar(160, 0.62, TOP + 1.55);
    this.station({
      id: 'optic',
      pos: optic,
      size: V(1.0, 1.9, 1.0),
      prompt: () => {
        if (this.scenes.isRunning('light')) return null;
        if (this.night) return this.relighting ? 'Relight the lamp' : null;
        if (this.open('lens') && !this.lensDone[0]) return 'Clean the lens';
        if (this.open('oil') && this.poured) return 'Trim the wick';
        if (this.open('light')) return 'Strike a match';
        return null;
      },
      hold: () => {
        if (this.night) return relight;
        if (this.open('lens') && !this.lensDone[0]) return lensA;
        if (this.open('oil') && this.poured) return wick;
        return match;
      },
    });
    this.lensDone = [false, false];
    this.poured = false;
    this.station({
      id: 'optic_far',
      pos: polar(-95, 0.62, TOP + 1.55),
      size: V(1.0, 1.9, 1.0),
      prompt: () => (this.open('lens') && !this.lensDone[1] ? 'Clean the seaward glass' : null),
      hold: () => lensB,
    });

    // Oil
    const pour: HoldStep = {
      seconds: 3.6,
      onStart: () => void this.loopOnce('oil', this.W(V(1.13, TOP + 1, 0.65)), -7),
      onDone: () => {
        this.poured = true;
        if (this.carrying === 'oil') {
          this.st.setCarried(null);
          this.carrying = null;
          this.st.lighthouse.group.add(this.props.oilCan);
          this.props.oilCan.position.set(1.28, TOP + 0.88, 0.6);
          this.props.oilCan.rotation.set(0, 0.4, 0);
          this.props.oilCan.visible = true;
        }
        this.refreshObjective();
      },
    };
    this.station({
      id: 'oil',
      pos: V(1.13, TOP + 1.0, 0.65),
      size: V(0.85, 1.7, 0.85),
      prompt: () => (this.open('oil') && !this.poured ? 'Fill the reservoir' : null),
      hold: () => pour,
    });

    // The clockwork
    const works = this.W(V(-1.13, TOP + 0.8, 0.9));
    let tick = 0;
    const thaw: HoldStep = {
      seconds: 3.4,
      onTick: (p, dt) => {
        tick += dt;
        if (tick > 0.42) {
          tick = 0;
          this.sfx('wind_clack', works, -8);
        }
        this.props.setFrost(0.95 * (1 - p));
      },
      onDone: () => {
        this.frosted = false;
        this.props.setFrost(0);
        this.sfx('creak1', works, -4);
      },
    };
    const wind: HoldStep = {
      seconds: 1.5,
      cycles: 3,
      releasePrompt: 'Let it catch',
      onTick: (_p, dt) => {
        tick += dt;
        const w = lh.clockwork;
        if (w) w.rotation.z -= dt * 4.2;
        if (tick > 0.19) {
          tick = 0;
          this.sfx('ratchet', works, -7);
        }
      },
      onCycle: () => this.sfx('wind_clack', works, -3),
      onDone: () => this.finish('clock'),
    };
    this.frosted = (this.day === 4 || this.day === 10) && !this.done.has('clock');
    if (this.frosted) this.props.setFrost(0.95);
    this.station({
      id: 'clock',
      pos: V(-1.13, TOP + 1.0, 0.65),
      size: V(0.9, 1.9, 0.9),
      prompt: () => (this.open('clock') ? (this.frosted ? 'Knock the frost off' : 'Wind the clockwork') : null),
      hold: () => (this.frosted ? thaw : wind),
    });

    // On the gallery
    const rail = (a: number) => polar(a, Lighthouse.RAIL_R - 0.1, TOP + 1.3);
    this.station({
      id: 'telescope',
      pos: rail(StoryProps.TELESCOPE_ANGLE),
      size: V(0.7, 0.8, 0.7),
      prompt: () => 'Look through the telescope',
      press: () => this.scenes.run(this.telescope(), 'main'),
    });
    this.station({
      id: 'signal',
      pos: rail(StoryProps.SIGNAL_ANGLE),
      size: V(0.7, 0.8, 0.7),
      prompt: () => (this.open('signal') ? 'Work the signal lamp' : null),
      press: () => this.scenes.run(this.signal(), 'main'),
    });
    const blow: HoldStep = { seconds: 1.4, onDone: () => this.scenes.run(this.soundHorn(), 'horn') };
    this.station({
      id: 'horn',
      pos: rail(StoryProps.HORN_ANGLE),
      size: V(0.7, 0.8, 0.7),
      prompt: () => (this.open('horn') && !this.scenes.isRunning('horn') ? 'Sound the foghorn' : null),
      hold: () => blow,
    });

    // The log, the bed
    this.station({
      id: 'log',
      pos: V(Lighthouse.LOG_DESK_POS.x, 1.0, Lighthouse.LOG_DESK_POS.z),
      size: V(0.95, 1.1, 0.95),
      prompt: () => (this.open('log') ? (this.script.logPrewritten ? 'Open the log' : 'Write the log') : null),
      press: () => this.scenes.run(this.writeLog(), 'main'),
    });
    const lie: HoldStep = {
      seconds: 1.1,
      onStart: () => this.sfx('bed', this.W(V(-0.83, 0.6, -5)), -8),
      onDone: () => this.scenes.run(this.night ? this.backToSleep() : this.endDay(), 'main'),
    };
    this.station({
      id: 'bed',
      pos: V(-0.83, 0.7, -4.95),
      size: V(1.0, 1.3, 2.0),
      prompt: () => (this.open('sleep') || (this.night && this.mayReturnToBed) ? 'Lie down' : null),
      hold: () => lie,
    });

    this.buildPapers();
    this.buildStoreWork();
  }

  private lensDone: [boolean, boolean] = [false, false];
  private poured = false;
  private frosted = false;
  private relighting = false;
  private mayReturnToBed = false;

  private async loopOnce(name: string, at: THREE.Vector3, db: number): Promise<void> {
    await AudioEngine.playAt(name, at, db, 14);
  }

  private lensStep(side: 0 | 1): HoldStep {
    let t = 0;
    let n = 0;
    const at = this.W(polar(side ? -95 : 160, 0.85, TOP + 1.6));
    return {
      seconds: 4.4,
      onStart: () => {
        t = 0.6;
      },
      onTick: (p, dt) => {
        t += dt;
        if (t > 0.68) {
          t = 0;
          this.sfx(n++ % 3 === 2 ? `glass${1 + (n % 2)}` : 'rag', at, -9);
        }
        this.props.setGrime(side, 0.95 * (1 - p));
        this.st.player.roll = Math.sin(this.st.elapsed * 4.6) * 0.012;
        if (this.day === 6 && side === 1 && p > 0.45 && !this.props.handprint.visible) {
          this.props.handprint.visible = true;
          this.st.dread = 0.3;
        }
      },
      onDone: () => {
        this.lensDone[side] = true;
        this.props.setGrime(side, 0);
        if (this.day === 6 && side === 1) {
          this.scenes.run(this.handOnTheGlass(), 'hand');
          return;
        }
        if (this.lensDone[0] && this.lensDone[1]) this.finish('lens');
        else this.refreshObjective();
      },
    };
  }

  private *handOnTheGlass(): Scene {
    yield 0.9;
    this.think(THOUGHTS.handprint, 2.6);
    yield 4.2;
    this.think(THOUGHTS.handInside, 3.4);
    this.st.weather.hush = 0.8;
    yield 4;
    this.st.weather.hush = 0;
    this.st.dread = 0;
    if (this.lensDone[0]) this.finish('lens');
    else this.refreshObjective();
  }

  private buildPapers(): void {
    const spots: Record<string, { pos: THREE.Vector3; size: THREE.Vector3; world?: boolean }> = {
      orders: {
        pos: V(-0.14, 0.85, 0.02).applyAxisAngle(V(0, 1, 0), Lighthouse.ORDERS_DESK_YAW).add(Lighthouse.ORDERS_DESK_POS),
        size: V(0.55, 0.5, 0.55),
      },
      rennie_1: { pos: V(-0.8, 0.45, -3.62), size: V(0.7, 0.5, 0.5) },
      rennie_2: { pos: S(-4.8, 0.85, 1.6), size: V(0.95, 0.7, 0.75) },
      rennie_3: { pos: polar(136, Lighthouse.R_IN - 0.55, 1.35), size: V(0.7, 0.8, 0.5) },
      cistern: { pos: S(-6.45, 0.65, -1.25), size: V(1.5, 1.3, 1.5) },
      rennie_4: { pos: this.st.chapel.altar, size: V(1.2, 1.2, 1.4), world: true },
      own_hand: { pos: V(-0.66, 0.78, -5.6), size: V(0.5, 0.4, 0.5) },
    };
    for (const doc of DOCS) {
      const s = spots[doc.id];
      if (!s) continue;
      const on = this.day >= doc.from;
      this.props.showPaper(doc.id, on);
      if (!on) continue;
      this.station({
        id: `paper_${doc.id}`,
        ...s,
        prompt: () => (doc.id === 'own_hand' && this.open('sleep') ? null : doc.prompt),
        press: () => {
          if (!this.papers.includes(doc.id)) {
            this.papers.push(doc.id);
            this.save();
          }
          this.scenes.run(this.readPaper(doc.title, doc.body), 'main');
        },
      });
    }
  }

  private buildStoreWork(): void {
    const todo = this.open('store') || (this.has('store') && !this.done.has('store'));
    if (!todo) return;
    const task = (id: string, pos: THREE.Vector3, size: THREE.Vector3, prompt: string, seconds: number, sound: string, then: () => void) => {
      let fin = false;
      let t = 9;
      const step: HoldStep = {
        seconds,
        onStart: () => {
          t = 9;
        },
        onTick: (_p, dt) => {
          t += dt;
          if (t > 0.8) {
            t = 0;
            this.sfx(sound, this.W(pos), -8);
          }
        },
        onDone: () => {
          fin = true;
          then();
        },
      };
      this.station({ id, pos, size, prompt: () => (!fin && this.open('store') ? prompt : null), hold: () => step });
    };

    if (this.day === 2) {
      let left = 3;
      const one = () => {
        left -= 1;
        if (left === 0) this.finish('store');
      };
      task('sacks', S(1.95, 0.6, 0.35), V(1.5, 1.4, 1.9), 'Stack the sacks', 2.2, 'bed', one);
      task('casks', S(-2.15, 0.6, 1.5), V(1.3, 1.3, 1.5), 'Right the casks', 2.2, 'wind_clack', one);
      task('shelf', S(0, 1.1, -2.1), V(1.8, 1.8, 0.7), 'Straighten the shelf', 2.0, 'ratchet', one);
    } else if (this.day === 4) {
      const crate = this.props.crate;
      const place = this.st.lighthouse.group.worldToLocal(this.martinSpot().clone().add(this.crateOffset()));
      crate.position.copy(place);
      crate.rotation.set(0, 0.5, 0);
      crate.visible = true;
      task('crate', place.clone().add(V(0, 0.25, 0)), V(0.8, 0.9, 0.8), 'Pick up the crate', 0.7, 'wind_clack', () => {
        this.carrying = 'crate';
        this.st.setCarried(crate);
        this.st.objective = 'Carry the crate down to the store';
      });
      this.station({
        id: 'crate_down',
        pos: S(-0.9, 0.5, -1.2),
        size: V(1.9, 1.6, 1.4),
        prompt: () => (this.carrying === 'crate' ? 'Set it down' : null),
        press: () => {
          this.st.setCarried(null);
          this.carrying = null;
          this.st.lighthouse.group.add(crate);
          crate.position.copy(S(-0.75, 0.01, -1.35));
          crate.rotation.set(0, 0.15, 0);
          this.sfx('door_close', this.W(crate.position), -8);
          this.finish('store');
        },
      });
    } else if (this.day === 5) {
      const can = this.props.oilCan;
      can.position.copy(S(-5.25, 0.002, -0.95));
      can.rotation.set(0, 0.6, 0);
      can.visible = true;
      task('can', S(-5.25, 0.25, -0.95), V(0.7, 0.8, 0.7), 'Take the oil', 0.8, 'wind_clack', () => {
        this.carrying = 'oil';
        this.st.setCarried(can);
        this.finish('store');
        this.scenes.run(this.faceInTheStore(), 'other');
      });
    }
  }

  // --------------------------------------------------------------- work scenes

  private *readPaper(heading: string, body: string): Scene {
    const st = this.st;
    st.controls = 'none';
    void AudioEngine.play('log', -9);
    st.page = { kind: 'paper', heading, body, tail: '', shown: body.length, tailShown: 0, hint: 'Put it back' };
    let closed = false;
    st.capture = { press: () => (closed = true) };
    yield () => closed;
    st.capture = null;
    st.page = null;
    st.controls = 'free';
  }

  private *playCylinder(): Scene {
    const horn = () => this.props.hornMouth();
    const first = this.open('cylinder');
    this.props.phonographTurning = true;
    this.sfx('ratchet', horn(), -6);
    yield 0.6;
    void this.loopAt('cyl', 'cylinder_noise', horn(), -14);
    yield 1.5;
    const ids: VoiceId[] = ['cyl_1', 'cyl_2', 'cyl_3', 'cyl_4', 'cyl_5', 'cyl_6', 'cyl_7'];
    for (const id of ids) yield* this.say(id, 'The cylinder', horn, 2);
    this.endLoop('cyl', 0.8);
    this.props.phonographTurning = false;
    this.sfx('wind_clack', horn(), -12);
    if (first) this.finish('cylinder');
  }

  private *readGlass(): Scene {
    const st = this.st;
    const p = this.W(Lighthouse.BAROMETER_POS);
    st.controls = 'none';
    st.player.fov = 30;
    this.sfx('wind_clack', p, -14);
    const t0 = st.elapsed;
    while (st.elapsed - t0 < 1.1) {
      st.player.turnToward(p, 0.12);
      yield 0;
    }
    const d = this.script;
    this.think(`${d.glass.toFixed(1)} inches. ${d.glassNote}`, 2.6);
    yield 2.3;
    st.player.fov = st.player.baseFov;
    st.controls = 'free';
    if (this.open('baro')) this.finish('baro');
  }

  private *lightLamp(): Scene {
    const st = this.st;
    const at = this.W(V(0, TOP + 1.6, 0));
    this.sfx('lamp_light', at, 0);
    yield 0.95;
    st.lighthouse.setLamp(true);
    st.lighthouse.setClockworkSpinning(true);
    if (this.day !== LAST_DAY) st.setMood('dusk', 34);
    yield 1.2;
    this.sfx('wind_clack', at, -8);
    this.finish('light');
  }

  private *soundHorn(): Scene {
    const st = this.st;
    const at = this.W(polar(StoryProps.HORN_ANGLE, 4.6, TOP + 1.4));
    this.sfx('foghorn', at, 5, 60, 6);
    yield 7;
    if (this.day === 13) {
      st.weather.hush = 1;
      yield 3.2;
      this.sfx('foghorn_far', this.W(V(0, 6, 0)), 9, 60, 9);
      st.dread = 0.6;
      this.hear('[The horn is answered]', 3);
      yield 7;
      this.think(THOUGHTS.hornAnswer, 3.4);
      yield 3;
      st.weather.hush = 0.4;
      st.dread = 0.25;
    } else {
      st.weather.hush = 0.8;
      yield 3.5;
      this.think('Nothing answers.', 2.8);
      st.weather.hush = 0;
    }
    this.finish('horn');
  }

  private *telescope(): Scene {
    const st = this.st;
    const pl = st.player;
    const a = StoryProps.TELESCOPE_ANGLE;
    const eyeAt = this.W(polar(a, Lighthouse.RAIL_R + 0.35, TOP + 1.5));
    const home = { yaw: pl.yaw, pitch: pl.pitch };
    const wanted = this.open('telescope');
    const ship = this.props.ship;
    const shipMat = ship.material as THREE.MeshBasicMaterial;
    st.controls = 'look';
    void AudioEngine.play('telescope', -8);
    yield 0.35;
    pl.eye = eyeAt;
    pl.fov = 12;
    pl.sway = 0.35;
    st.scope = true;
    const fog = st.fogScale;
    const thin = this.day === 8 ? 0.13 : 0.3;
    st.fogScale = fog * thin;

    let out = false;
    st.capture = { press: () => (out = true) };
    let subject: THREE.Vector3 | null = null;
    const figure = wanted && this.day === 8;
    if (wanted && this.day === 3) {
      const p = polar(a + 17, 108, 0);
      ship.position.copy(p);
      ship.position.y = -10.5 + 2.6;
      ship.rotation.y = (a * Math.PI) / 180 + Math.PI;
      shipMat.opacity = 0.62;
      subject = this.W(ship.position);
      this.think('Somewhere out there.', 2.6);
    } else if (figure) {
      const spot = this.rockSpot();
      this.other.place(spot, spot.clone().sub(eyeAt).add(spot)); // his back to the light
      this.other.root.scale.setScalar(1.5);
      this.other.mat.color.setHex(0x0b0d0f); // only a shape against the white
      this.other.headSpeed = 0.7;
      this.other.lookAhead();
      subject = spot.clone().add(V(0, 2.4, 0));
      this.think('Fog. No sail.', 2.6);
    }
    const start = this.W(polar(a, 60, TOP - 12));
    if (figure && subject) {
      // Begin a little to one side, so he is found and not shown.
      const d = subject.clone().sub(eyeAt).applyAxisAngle(V(0, 1, 0), 0.2);
      pl.turnToward(eyeAt.clone().add(d), 1);
    } else pl.turnToward(start, 1);

    let held = 0;
    let found = false;
    const t0 = st.elapsed;
    let last = st.elapsed;
    const centred = () => {
      if (!subject) return false;
      const d = subject.clone().sub(eyeAt).normalize();
      return pl.camera.getWorldDirection(new THREE.Vector3()).dot(d) > Math.cos((3.4 * Math.PI) / 180);
    };
    while (!found) {
      const dt = st.elapsed - last;
      last = st.elapsed;
      if (subject) {
        held = centred() ? held + dt : Math.max(0, held - dt);
        if (held > 1.3) found = true;
        // After a while his own hand steadies toward it.
        if (st.elapsed - t0 > 11) pl.turnToward(subject, Math.min(1, dt * 0.55));
      }
      if (out && (!wanted || st.elapsed - t0 > 1)) break;
      yield 0;
    }
    if (found && figure) {
      st.capture = { press: () => undefined };
      st.weather.hush = 1;
      yield 1.5;
      this.other.lookToward(eyeAt, true);
      st.dread = 0.7;
      yield 2.6;
      yield* this.fogTo(fog * 2.4, 1.6);
      this.other.hide();
      yield 0.9;
      yield* this.fogTo(fog * thin, 2.2);
      yield 0.7;
      this.think(THOUGHTS.rock, 3);
      yield 2.4;
      st.weather.hush = 0;
      st.dread = 0.15;
    } else if (found) {
      this.think('A steamer. Bound north.', 3);
      void AudioEngine.play('horn', -22);
      yield 3.4;
    }
    st.capture = null;
    st.scope = false;
    this.other.hide();
    this.other.root.scale.setScalar(1);
    this.other.mat.color.setHex(0xffffff);
    shipMat.opacity = 0;
    pl.eye = null;
    pl.sway = 0;
    pl.fov = pl.baseFov;
    pl.camera.fov = pl.baseFov * 0.7;
    pl.yaw = home.yaw;
    pl.setPitch(home.pitch);
    st.fogScale = fog;
    st.controls = 'free';
    if (found) this.finish('telescope');
  }

  private rockCache: THREE.Vector3 | null = null;

  /** The sea stack that can be seen from the telescope. */
  private rockSpot(): THREE.Vector3 {
    if (this.rockCache) return this.rockCache;
    const [x, , z] = this.st.island.meta.stacks[2];
    let best = V(x, this.st.island.surfaceY(x, z) ?? 6, z);
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        const y = this.st.island.surfaceY(x + dx * 0.5, z + dz * 0.5);
        if (y !== null && y > best.y) best = V(x + dx * 0.5, y, z + dz * 0.5);
      }
    }
    best.y -= 0.12;
    this.rockCache = best;
    return best;
  }

  private *signal(): Scene {
    const st = this.st;
    const sig = this.script.signal;
    if (!sig) return;
    const far = this.W(this.props.farLight.position);
    const mat = this.props.farLight.material as THREE.SpriteMaterial;
    const lampAt = this.W(this.props.signalLamp.position);
    st.controls = 'none';
    st.player.fov = 44;
    st.player.sway = 0.7;
    st.lantern = 'off';
    // A squall goes over: dark enough for a lamp to be read by.
    const day = !this.done.has('light');
    if (day) st.setMood('dusk', 2.6);
    st.signal = { incoming: '', outgoing: '', outgoingFull: '', answer: '', sending: false };
    const t0 = st.elapsed;
    while (st.elapsed - t0 < 1.4) {
      st.player.turnToward(far, 0.1);
      yield 0;
    }
    const receive = function* (this: Director, text: string, key: 'incoming' | 'answer'): Scene {
      for (const ch of text) {
        if (ch !== ' ') {
          mat.opacity = 1;
          this.sfx('shutter', lampAt, -26);
        }
        st.signal = { ...st.signal!, [key]: st.signal![key] + ch };
        yield 0.1;
        mat.opacity = 0.05;
        yield ch === ' ' ? 0.24 : 0.075;
      }
    }.bind(this);

    yield 1.5;
    yield* receive(sig.incoming, 'incoming');
    if (sig.incoming.includes('SEVENTH')) {
      st.weather.hush = 1;
      st.dread = 0.55;
      yield 2.4;
    }
    yield 0.7;
    let down = false;
    st.signal = { ...st.signal!, outgoingFull: sig.reply, sending: true };
    st.capture = { press: () => (down = true), release: () => (down = false) };
    let i = 0;
    while (i < sig.reply.length) {
      yield () => down;
      const ch = sig.reply[i++];
      st.signal = { ...st.signal!, outgoing: sig.reply.slice(0, i) };
      if (ch !== ' ') this.sfx('shutter', lampAt, -6);
      yield 0.11;
    }
    st.capture = { press: () => undefined };
    st.signal = { ...st.signal!, sending: false };
    yield 1.9;
    if (sig.answer) {
      yield* receive(sig.answer, 'answer');
      if (this.day === 13) {
        st.weather.hush = 1;
        st.dread = 0.85;
        yield 2.2;
        const back = st.player.camera.getWorldDirection(new THREE.Vector3()).negate().setY(0).normalize();
        this.sfx('breath', this.eye().clone().addScaledVector(back, 0.7), 4, 10, 1.2);
        yield 1.6;
      } else yield 2;
    } else {
      // Day nine. Nobody is going to answer that.
      yield 3.4;
    }
    if (day) st.setMood('day', 9);
    mat.opacity = 0;
    st.signal = null;
    st.capture = null;
    st.lantern = 'free';
    st.player.fov = st.player.baseFov;
    st.player.sway = 0;
    st.controls = 'free';
    this.finish('signal');
    yield 5;
    st.weather.hush = 0;
    st.dread = this.day >= 13 ? 0.35 : 0.1;
  }

  private *writeLog(): Scene {
    const st = this.st;
    const d = this.script;
    const body = d.log;
    st.controls = 'none';
    void AudioEngine.play('log', -8);
    st.page = {
      kind: 'log',
      heading: `Eilean Mòr Light. Day ${this.day}.`,
      body,
      tail: d.logTail ?? '',
      shown: d.logPrewritten ? body.length : 0,
      tailShown: 0,
      hint: d.logPrewritten ? '' : 'Hold to write',
    };
    let down = false;
    let pressed = false;
    st.capture = {
      press: () => {
        down = true;
        pressed = true;
      },
      release: () => (down = false),
    };
    if (d.logPrewritten) {
      st.weather.hush = 1;
      st.dread = 0.6;
      yield 4.5;
      st.page = { ...st.page, hint: 'Close the book' };
    } else {
      let shown = 0;
      let last = st.elapsed;
      let scratching = false;
      while (shown < body.length) {
        const dt = st.elapsed - last;
        last = st.elapsed;
        if (down) shown = Math.min(body.length, shown + dt * 30);
        if (down !== scratching) {
          scratching = down;
          if (down) void this.loopUi('pen', -9);
          else this.endLoop('pen', 0.08);
        }
        if (Math.floor(shown) !== st.page!.shown) st.page = { ...st.page!, shown: Math.floor(shown) };
        yield 0;
      }
      this.endLoop('pen', 0.1);
      st.page = { ...st.page!, shown: body.length, hint: '' };
      if (d.logTail) {
        // The pen is lying on the desk.
        st.weather.hush = 1;
        yield 2.4;
        st.dread = 0.7;
        void this.loopUi('pen', -12);
        for (let i = 1; i <= d.logTail.length; i++) {
          st.page = { ...st.page!, tailShown: i };
          yield 0.085;
        }
        this.endLoop('pen', 0.1);
        yield 1.8;
      } else yield 0.5;
      st.page = { ...st.page!, hint: 'Close the book' };
    }
    pressed = false;
    yield () => pressed;
    void AudioEngine.play('log', -10);
    st.capture = null;
    st.page = null;
    st.weather.hush = 0;
    st.dread = Math.min(st.dread, 0.25);
    st.controls = 'free';
    this.finish('log');
  }

  private async loopUi(key: string, db: number): Promise<void> {
    if (this.loops.has(key)) return;
    this.loops.set(key, null);
    const s = await AudioEngine.play(key, db);
    if (!this.loops.has(key)) s?.stop();
    else this.loops.set(key, s);
  }

  // ----------------------------------------------------------------- the nights

  private *closeEyes(): Scene {
    const st = this.st;
    const t0 = st.elapsed;
    st.controls = 'none';
    while (st.elapsed - t0 < 1.7) {
      st.eyelids = Math.min(1, (st.elapsed - t0) / 1.6);
      yield 0;
    }
    st.fade(1, 0);
    st.eyelids = 0;
  }

  private *endDay(): Scene {
    const st = this.st;
    this.done.add('sleep');
    this.echoSteps = false;
    yield* this.closeEyes();
    st.objective = '';
    st.weather.hush = 0.85;
    yield 0.7;
    if (!this.diary.includes(this.day)) this.diary.push(this.day);
    const d = this.script;
    st.page = { kind: 'diary', heading: `Day ${this.day}`, body: d.diary, tail: '', shown: 0, tailShown: 0, hint: '' };
    let pressed = false;
    st.capture = { press: () => (pressed = true) };
    void this.loopUi('pen', -20);
    let shown = 0;
    let last = st.elapsed;
    while (shown < d.diary.length && !pressed) {
      shown += (st.elapsed - last) * 52;
      last = st.elapsed;
      st.page = { ...st.page!, shown: Math.min(d.diary.length, Math.floor(shown)) };
      yield 0;
    }
    this.endLoop('pen', 0.1);
    st.page = { ...st.page!, shown: d.diary.length, hint: 'Sleep' };
    pressed = false;
    yield () => pressed;
    st.capture = null;
    st.page = null;
    yield 0.6;
    if (NIGHTS.has(this.day)) {
      yield* this.nightOf(this.day);
      return;
    }
    yield* this.startDay(this.day + 1);
  }

  private *nightOf(n: number): Scene {
    const st = this.st;
    this.day = n;
    this.night = true;
    this.relighting = false;
    this.mayReturnToBed = false;
    st.controls = 'none';
    st.fade(1, 0);
    this.resetProps();
    this.save();
    this.buildStations();
    st.setMood('night', 0);
    st.setWeather(0.8, 0.3, n === 6 ? 0.5 : 0.8);
    st.lighthouse.setLamp(true);
    st.lighthouse.setClockworkSpinning(true);
    st.lantern = 'off';
    st.objective = '';
    AudioEngine.warm(['knock', 'lamp_out', 'step_bare1', 'step_bare2', 'step_bare3', 'creak1', 'creak2', 'breath']);
    st.teleport(this.W(V(0.1, 0.1, -4.9)), st.island.towerYaw() + Math.PI, 0.1);
    st.player.eye = this.W(V(-0.72, 0.98, -5.45));
    st.player.yaw = st.island.towerYaw() + Math.PI - 0.75;
    yield 2.2;
    st.eyelids = 1;
    st.fade(0, 0.3);
    this.scenes.run(this.wake(), 'wake');
    st.controls = 'look';
    yield* n === 6 ? this.knocking() : this.running();
  }

  /** Sits up and stands beside the bed. */
  private *getUp(): Scene {
    const st = this.st;
    const from = st.player.eye!.clone();
    const to = this.W(V(0.1, 1.7, -4.9));
    const t0 = st.elapsed;
    this.sfx('bed', from, -8);
    while (st.elapsed - t0 < 1.5) {
      const k = Math.min(1, (st.elapsed - t0) / 1.4);
      st.player.eye = from.clone().lerp(to, k * k * (3 - 2 * k));
      yield 0;
    }
    st.player.eye = null;
    st.controls = 'free';
  }

  private *knocking(): Scene {
    const st = this.st;
    const lh = st.lighthouse;
    const door = this.W(V(0, 1.3, Lighthouse.R_IN + 0.3));
    // The beam goes round. Then it does not.
    yield 6.5;
    this.sfx('lamp_out', this.W(V(0, 5, 0)), 2, 40, 6);
    lh.setLamp(false);
    lh.setClockworkSpinning(false);
    st.weather.hush = 0.7;
    yield 3.4;
    this.sfx('knock', door, 5, 40, 4);
    this.hear('[Knocking]', 2.6);
    st.dread = 0.45;
    yield 4.4;
    yield* this.getUp();
    st.lantern = 'free'; // it hangs by the bed; lighting it is up to him
    this.relighting = true;
    st.objective = TASK_TITLES.relight;
    this.scenes.run(this.circling(), 'circling');

    // Halfway up, the front door opens on its own.
    yield () => this.local().y > 6.2;
    this.scenes.stop('circling');
    lh.entranceDoor.setOpen(true, true);
    this.sfx('creak1', door, 4, 60, 6);
    st.dread = 0.75;
    st.weather.hush = 1;
    this.props.addPrints([V(0, FLOOR, 2.9), V(0.05, FLOOR, 1.2), V(0.02, FLOOR, -0.9), V(0, FLOOR, -2.6), V(-0.1, FLOOR, -3.4), V(-0.22, FLOOR, -4.7)]);
    lh.bedroomDoor.setOpen(true, false);
    yield 2.4;
    for (let i = 0; i < 7; i++) {
      const t = 20 + i * 24;
      this.sfx(`step_bare${1 + (i % 3)}`, this.W(polar(Lighthouse.stairAngle(t), 2.2, Lighthouse.stairY(t))), 3, 50, 5);
      yield 0.85 - i * 0.02;
    }
    // It stops where it is.
    yield () => this.mayReturnToBed;
  }

  /** After the match: the light comes back and with it the weather. */
  private *relit(): Scene {
    const st = this.st;
    this.relighting = false;
    this.scenes.stop('main');
    this.sfx('lamp_light', this.W(V(0, TOP + 1.6, 0)), 0);
    yield 0.95;
    st.lighthouse.setLamp(true);
    st.lighthouse.setClockworkSpinning(true);
    st.weather.hush = 0;
    st.dread = 0.12;
    this.mayReturnToBed = true;
    st.objective = 'Go back to bed';
  }

  private *flameTo(v: number, seconds: number): Scene {
    const from = this.st.player.flame;
    const t0 = this.st.elapsed;
    for (;;) {
      const k = Math.min(1, (this.st.elapsed - t0) / seconds);
      this.st.player.flame = from + (v - from) * k;
      if (k >= 1) return;
      yield 0;
    }
  }

  /** Boots on gravel going round the tower, always on the far side of the wall from him. */
  private *circling(): Scene {
    yield 3;
    let a = 40;
    for (let i = 0; i < 60; i++) {
      if (this.st.lighthouse.entranceDoor.isOpen) return;
      a += 9.5;
      this.sfx(`step_gravel${1 + (i % 3)}`, this.W(polar(a, 5.1, 0.1)), 1, 30, 4);
      yield 0.62;
    }
  }

  private *running(): Scene {
    const st = this.st;
    const lh = st.lighthouse;
    const step = (t: number, i: number, db: number) =>
      this.sfx(`step_bare${1 + (i % 3)}`, this.W(polar(Lighthouse.stairAngle(t), 2.2, Lighthouse.stairY(t) + 0.1)), db, 60, 5);
    yield 5;
    st.weather.hush = 0.85;
    this.sfx('creak1', this.W(V(1, 4, 1)), 2, 40, 5);
    yield 2.2;
    for (let i = 0; i < 26; i++) {
      step(300 + i * 27, i, 5);
      if (i === 4) this.hear('[Bare feet, running on the stair]', 3);
      yield 0.2;
    }
    st.dread = 0.5;
    yield 1.6;
    yield* this.getUp();
    st.lantern = 'free';
    st.objective = TASK_TITLES.investigate;

    yield () => this.local().y > 5.6;
    lh.setSconces(0);
    this.sfx('creak2', this.W(V(0, TOP - 1, 0)), 3, 40, 6);
    st.weather.hush = 1;
    st.dread = 0.8;
    yield 1.6;
    // Down the stair, past him, and gone. He never sees it.
    let t = Math.min(1070, (this.local().y / Lighthouse.PITCH) * 360 + 520);
    let i = 0;
    let passed = false;
    while (t > 25) {
      step(t, i++, 8);
      const mine = (this.local().y / Lighthouse.PITCH) * 360;
      if (!passed && t < mine + 70) {
        passed = true;
        st.player.flame = 0.02;
        this.sfx('breath', this.eye().clone().add(V(0.3, 0, 0.2)), 3, 10, 1.2);
        st.dread = 1;
      }
      t -= 33;
      yield 0.15;
    }
    lh.bedroomDoor.setOpen(true, false);
    lh.bedroomDoor.setOpen(false, true);
    this.sfx('door_close', lh.bedroomDoor.worldCentre(), 8, 60, 6);
    yield 0.9;
    yield* this.flameTo(1, 2.6);
    st.dread = 0.4;
    this.props.addPrints([V(1.9, FLOOR, 0.9), V(1.2, FLOOR, 0.2), V(0.5, FLOOR, -1.2), V(0.1, FLOOR, -2.4)]);
    yield () => this.local().y > TOP - 0.4;
    yield 1.1;
    this.think(THOUGHTS.steps, 3.2);
    st.weather.hush = 0.2;
    this.mayReturnToBed = true;
    yield 3.4;
    st.objective = 'Go back to bed';
    // The bedroom door is ajar again by the time he is down.
    yield () => this.local().y < 3.2;
    if (!lh.bedroomDoor.isOpen) lh.bedroomDoor.setOpen(true, true);
    st.dread = 0.55;
  }

  private *backToSleep(): Scene {
    this.scenes.stop('circling');
    this.done.add('sleep');
    yield* this.closeEyes();
    this.st.weather.hush = 0.8;
    yield 1.4;
    yield* this.startDay(this.day + 1);
  }

  // ------------------------------------------------------------- day by day

  private martinSpot(): THREE.Vector3 {
    const w = this.st.island.walkPoints();
    const gate = w[w.length - 1];
    const door = this.W(V(0, 0, Lighthouse.R_BASE));
    const p = gate.clone().lerp(door, 0.3);
    p.y = this.st.island.surfaceY(p.x, p.z) ?? this.st.island.topHeight();
    return p;
  }

  private crateOffset(): THREE.Vector3 {
    return V(-0.35, 0.02, 0.95);
  }

  /** What is already wrong, or already waiting, when he opens his eyes. */
  private stageDay(done: TaskId[]): void {
    const st = this.st;
    const lh = st.lighthouse;
    const p = this.props;
    const d = this.day;
    const lit = done.includes('light');

    if (d === 2 && !done.includes('store')) {
      lh.stairDoor.setOpen(true, false);
      lh.store.door.setOpen(true, false);
      p.addPrints([V(0, FLOOR, 2.6), V(0.3, FLOOR, 1.0), V(1.4, FLOOR, 0.15), V(2.6, FLOOR, 0), V(4.1, FLOOR, -0.1)]);
      this.scenes.run(this.openStore(), 'beat');
    }
    if (d === 3 && !lit) this.scenes.run(this.chairTurns(), 'beat');
    if ((d === 4 || d === 7) && !done.includes('martin')) this.realVisit(d);
    if (d === 9 && !done.includes('martin')) this.scenes.run(this.falseVisitNine(), 'beat');
    if (d === 9 && done.includes('martin') && !done.includes('store')) this.scenes.run(this.nothingWasBrought(), 'beat');
    if (d === 10) lh.setChair('middle');
    if (d === 11) {
      p.setPhonograph('tower');
      if (!done.includes('cylinder')) this.scenes.run(this.cylinderAlone(), 'beat');
    }
    if (d === 12) {
      p.cups.visible = true;
      lh.setChair('facing_bedroom');
      if (!done.includes('martin')) this.scenes.run(this.falseVisitTwelve(), 'beat');
    }
    if (d === 13) {
      lh.setChair('facing_bedroom');
      st.dread = 0.2;
      if (lit) this.scenes.run(this.followedDown(), 'beat');
    }
    if (d === LAST_DAY) {
      p.cups.visible = true;
      lh.setChair('middle');
    }
  }

  private afterTask(t: TaskId): void {
    const st = this.st;
    if (this.day === 9 && t === 'martin') this.scenes.run(this.nothingWasBrought(), 'beat');
    if (this.day === 13 && t === 'light') this.scenes.run(this.followedDown(), 'beat');
    if (this.day === LAST_DAY && t === 'log') this.scenes.run(this.relief(), 'main');
    if (this.day === 1 && t === 'light') {
      this.scenes.run(this.firstLight(), 'beat');
    }
    if (this.day === 5 && t === 'store') st.objective = 'Carry the oil up to the lamp';
  }

  private *firstLight(): Scene {
    yield 3.5;
    this.think('Twenty miles.', 3);
  }

  private *openStore(): Scene {
    const door = this.st.lighthouse.store.door;
    yield () => this.sees(door.worldCentre(), 30, 7);
    yield 0.5;
    this.think(THOUGHTS.storeAjar, 3);
  }

  private *chairTurns(): Scene {
    const lh = this.st.lighthouse;
    // Only while he is at the top of the tower, and never in his sight.
    yield () => this.done.has('light') && this.local().y > 9;
    lh.setChair('facing_bedroom');
    yield () => this.local().y < 2.2 && this.sees(lh.chair.getWorldPosition(V(0, 0, 0)).add(V(0, 0.6, 0)), 26, 5);
    yield 0.8;
    this.think(THOUGHTS.chair, 3.2);
  }

  /** Days four and seven: a man of flesh, with a boat, wet boots and somewhere else to be. */
  private realVisit(d: 4 | 7): void {
    const st = this.st;
    const spot = this.martinSpot();
    this.mooredBoat(true);
    this.martin.place(spot, this.W(V(0, 0, Lighthouse.R_BASE)));
    void AudioEngine.play('horn', -16);
    let talking = false;
    this.station({
      id: 'martin',
      pos: spot.clone().add(V(0, 1.15, 0)),
      size: V(0.95, 1.9, 0.95),
      world: true,
      prompt: () => (!talking && this.martin.visible ? 'Speak with Martin' : null),
      press: () => {
        talking = true;
        this.scenes.run(this.martinTalks(d), 'martin');
      },
    });
    this.scenes.run(
      this.keepDoing(() => {
        if (this.martin.walking) return;
        if (this.distTo(this.martin.root.position) < 9) this.martin.lookToward(this.eye());
        else this.martin.lookAhead();
      }),
      'martinHead',
    );
    if (d === 4) st.objective = this.titleOf('martin');
  }

  private *martinTalks(d: 4 | 7): Scene {
    const st = this.st;
    const m = this.martin;
    const mouth = () => m.eyeWorld();
    m.faceTo(st.player.position);
    for (let i = 1; i <= 5; i++) yield* this.say(`d${d}_${i}` as VoiceId, 'Martin', mouth);
    this.finish('martin');
    // Down the stair he came by.
    const w = st.island.walkPoints();
    const path = [m.root.position.clone(), ...w.slice().reverse()];
    m.walking = true;
    this.scenes.stop('martinHead');
    m.lookAhead();
    let i = 0;
    let stepT = 0;
    let last = st.elapsed;
    const speed = d === 4 ? 1.55 : 1.15;
    while (i < path.length - 1) {
      const dt = st.elapsed - last;
      last = st.elapsed;
      const to = path[i + 1];
      const dir = to.clone().sub(m.root.position);
      const len = dir.length();
      const go = speed * dt;
      if (len <= go + 0.02) {
        m.root.position.copy(to);
        i += 1;
      } else m.root.position.addScaledVector(dir, go / len);
      const yaw = Math.atan2(dir.x, dir.z);
      const dy = Math.atan2(Math.sin(yaw - m.root.rotation.y), Math.cos(yaw - m.root.rotation.y));
      m.root.rotation.y += dy * Math.min(1, dt * 5);
      stepT += dt;
      if (stepT > 0.56) {
        stepT = 0;
        this.sfx(i === 0 ? 'step_gravel2' : `step_wood${1 + (i % 2)}`, m.root.position, -8, 26);
      }
      const far = this.distTo(m.root.position) > 24 || this.st.lighthouse.isIndoors(st.player.position);
      if (far && i > 1 && !this.seesFigure(m, 50, 30)) break;
      yield 0;
    }
    m.walking = false;
    m.hide();
    yield 5;
    yield () => this.distTo(this.boat.position) > 22;
    this.mooredBoat(false);
  }

  /** He goes when nobody is looking, or, if he is stared at, in the length of a blink. */
  private *vanish(patience: number): Scene {
    const st = this.st;
    const t0 = st.elapsed;
    let away = 0;
    let last = st.elapsed;
    for (;;) {
      const dt = st.elapsed - last;
      last = st.elapsed;
      away = this.seesFigure(this.martin, 52, 40) ? 0 : away + dt;
      if (away > 0.35) break;
      if (st.elapsed - t0 > patience) {
        const b0 = st.elapsed;
        while (st.elapsed - b0 < 0.3) {
          st.eyelids = Math.sin(((st.elapsed - b0) / 0.3) * Math.PI);
          if (st.elapsed - b0 > 0.13) this.martin.hide();
          yield 0;
        }
        st.eyelids = 0;
        break;
      }
      yield 0;
    }
    this.martin.hide();
  }

  /** Day nine. The gale stops when the bedroom door opens. His coat is dry. */
  private *falseVisitNine(): Scene {
    const st = this.st;
    const m = this.martin;
    const spot = this.W(V(0.05, FLOOR, 0.35));
    m.place(spot, this.W(V(0, FLOOR, -4)));
    m.headSpeed = 1.1;
    this.props.cups.visible = true;
    yield () => this.seesFigure(m, 40, 8) || this.distTo(spot) < 1.7;
    st.weather.hush = 1;
    yield 1.6;
    m.lookToward(this.eye());
    const mouth = () => m.eyeWorld();
    this.scenes.run(this.keepDoing(() => m.lookToward(this.eye())), 'martinHead');
    for (let i = 1; i <= 5; i++) yield* this.say(`d9_${i}` as VoiceId, 'Martin', mouth);
    this.finish('martin');
    // finish() has queued the store beat; this part goes on by itself
  }

  private *nothingWasBrought(): Scene {
    const st = this.st;
    if (this.martin.visible) {
      yield* this.vanish(16);
      this.scenes.stop('martinHead');
      this.sfx('door_close', st.lighthouse.entranceDoor.worldCentre(), -30);
      st.weather.hush = 0;
      this.props.cups.visible = true;
    }
    const place = this.W(S(-0.75, 0.3, -1.35));
    yield () => this.distTo(place) < 3.4 && this.sees(place.clone().add(V(0, 0.5, 0)), 34, 5);
    yield 1.4;
    this.think(THOUGHTS.noStores, 3.6);
    st.dread = 0.4;
    st.weather.hush = 0.6;
    yield 2.4;
    this.sfx('creak2', this.W(V(0, 1.5, 0)), 4, 30, 5);
    this.finish('store');
    yield 6;
    st.weather.hush = 0;
    st.dread = 0.15;
  }

  /** Day eleven. It is playing at the top of the tower and nobody wound it. */
  private *cylinderAlone(): Scene {
    const st = this.st;
    const horn = () => this.props.hornMouth();
    this.props.phonographTurning = true;
    st.weather.hush = 0.45;
    void this.loopAt('cyl', 'cylinder_noise', horn(), -8, 6);
    const pre: VoiceId[] = ['cyl_2', 'cyl_4', 'cyl_5', 'cyl_6'];
    let k = 0;
    yield 1.5;
    while (this.local().y < TOP - 1.2) {
      yield* this.sayFar(pre[k++ % pre.length], horn);
      yield 1.2;
    }
    st.weather.hush = 1;
    st.dread = 0.5;
    yield () => this.distTo(this.W(this.props.phonograph.position)) < 3.4;
    for (const id of ['cyl_8', 'cyl_9', 'cyl_10'] as VoiceId[]) yield* this.say(id, 'The cylinder', horn, 3);
    this.endLoop('cyl', 0.05);
    this.props.phonographTurning = false;
    yield 2.2;
    this.sfx('creak1', this.W(polar(Lighthouse.stairAngle(980), 2.2, TOP - 1.6)), 4, 30, 4);
    st.dread = 0.8;
    yield 3.4;
    this.finish('cylinder');
    st.weather.hush = 0;
    st.dread = 0.2;
  }

  /** Heard up the stairwell; only captioned once he is close enough to make it out. */
  private *sayFar(id: VoiceId, at: () => THREE.Vector3): Scene {
    const l = voiceLine(id);
    void AudioEngine.playAt(`vo_${id}`, at(), 6, 80, 6);
    if (this.local().y > 3 || this.day !== 11) this.st.subtitle({ speaker: 'The cylinder', text: l.text, kind: 'voice' }, l.dur);
    else this.hear('[A voice, somewhere above]', l.dur);
    yield l.dur;
  }

  /** Day twelve. He stands at the glass with his back turned, and only his head comes round. */
  private *falseVisitTwelve(): Scene {
    const st = this.st;
    const m = this.martin;
    const spot = this.W(polar(-150, 2.25, TOP));
    m.place(spot, this.W(polar(-150, 9, TOP)));
    m.headSpeed = 0.55;
    yield () => this.local().y > TOP - 0.6 && (this.seesFigure(m, 38, 6) || this.distTo(spot) < 1.7);
    st.weather.hush = 1;
    st.dread = 0.35;
    yield 1.4;
    const mouth = () => m.eyeWorld();
    yield* this.say('d12_1', 'Martin', mouth);
    this.scenes.run(this.keepDoing(() => m.lookToward(this.eye(), true)), 'martinHead');
    st.dread = 0.75;
    yield* this.say('d12_2', 'Martin', mouth);
    yield* this.say('d12_3', 'Martin', mouth);
    yield* this.say('d12_4', 'Martin', mouth);
    yield* this.say('d12_5', 'Martin', mouth);
    yield* this.vanish(9);
    this.scenes.stop('martinHead');
    st.weather.hush = 0;
    st.dread = 0.2;
    this.finish('martin');
  }

  /** Day five. The first time it is seen: a breath of light, a face, and then only the feet. */
  private *faceInTheStore(): Scene {
    const st = this.st;
    const lh = st.lighthouse;
    const spot = this.W(S(-1.9, 0.0, 0.05));
    yield 0.9;
    st.weather.hush = 1;
    st.dread = 0.45;
    yield* this.flameTo(0.16, 1.2);
    lh.setSconces(0);
    this.other.place(spot, this.eye());
    this.other.mat.color.setHex(0xffffff);
    this.other.headSpeed = 30;
    // It waits in the archway, on the only way out, until he turns round with a light in his hand.
    yield () => {
      this.other.faceTo(this.eye());
      this.other.lookToward(this.eye());
      return st.player.lanternOn() && this.seesFigure(this.other, 24, 9);
    };
    yield 0.35;
    const t0 = st.elapsed;
    // The flame gutters, and there may be something there. It flares once, and there is. Then it goes out.
    while (st.elapsed - t0 < 1.25) {
      const t = st.elapsed - t0;
      const flare = THREE.MathUtils.smoothstep(t, 0.72, 0.82) * (1 - THREE.MathUtils.smoothstep(t, 1.1, 1.25));
      const f = 0.1 + 0.24 * Math.abs(Math.sin(st.elapsed * 23)) + 1.1 * flare;
      st.player.flame = f;
      this.other.mat.emissiveIntensity = 0.08 + 0.4 * f;
      this.other.lookToward(this.eye());
      yield 0;
    }
    st.player.flame = 0;
    this.other.hide();
    this.other.mat.emissiveIntensity = 0;
    st.dread = 1;
    // Away through the store, up the stone stair, across the floor above.
    const path = [S(-1.2, 0, 0.6), S(0.6, 0, 1.6), S(1.6, 0, 2.6), V(4.3, CELLAR, -4.4), V(4.3, FLOOR, -0.6), V(2.6, FLOOR, 0), V(0.2, FLOOR, 0.3), V(0, FLOOR, 2.6)];
    lh.store.door.setOpen(true, true);
    let n = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const len = path[i].distanceTo(path[i + 1]);
      for (let s = 0; s < len; s += 0.95) {
        this.sfx(`step_bare${1 + (n++ % 3)}`, this.W(path[i].clone().lerp(path[i + 1], s / len)), 7, 50, 4);
        yield 0.17;
      }
    }
    this.sfx('door_close', lh.entranceDoor.worldCentre(), 6, 60, 6);
    this.props.addPrints([V(4.3, FLOOR, -0.3), V(2.6, FLOOR, 0), V(0.4, FLOOR, 0.3), V(0, FLOOR, 2.7)], 0.95);
    lh.stairDoor.setOpen(true, false);
    yield 0.9;
    yield* this.flameTo(1, 2.4);
    lh.setSconces(1);
    st.dread = 0.35;
    yield 4;
    st.weather.hush = 0;
    yield 20;
    st.dread = 0.05;
  }

  /** Day thirteen. Every step he takes down is taken again, a moment later, behind him. */
  private *followedDown(): Scene {
    const st = this.st;
    yield () => this.local().y < TOP - 1.6;
    st.weather.hush = 1;
    st.dread = 0.5;
    this.echoSteps = true;
    yield () => this.local().y < 12.6;
    this.other.mat.color.setHex(0x7c858a); // grey against the wall, no more than a shape
    let shown = false;
    while (this.local().y > 2.4) {
      const l = this.local();
      const mine = (l.y / Lighthouse.PITCH) * 360;
      if (!shown && l.y < 11.5) {
        // Behind him, up the curve of the stair, as far as the curve lets him see.
        const t = Math.min(1060, mine + 62);
        const p = this.W(polar(Lighthouse.stairAngle(t), 2.2, Lighthouse.stairY(t) - 0.05));
        if (!this.other.visible) {
          if (!this.sees(p.clone().add(V(0, 1.6, 0)), 60, 12)) this.other.place(p, st.player.position);
        } else if (this.seesFigure(this.other, 32, 10)) {
          shown = true;
          this.echoSteps = false;
          this.other.lookToward(this.eye());
          st.dread = 1;
          yield 0.75;
          st.player.flame = 0.02;
          this.other.hide();
          this.other.mat.emissiveIntensity = 0;
          yield 1.3;
          yield* this.flameTo(1, 1.8);
          st.dread = 0.6;
        } else if (this.other.root.position.distanceTo(p) > 0.9) {
          this.other.place(p, st.player.position); // it moves only while he is not looking
        }
      }
      yield 0;
    }
    this.other.hide();
    this.echoSteps = false;
    yield 1.2;
    if (!shown) {
      const back = st.player.camera.getWorldDirection(V(0, 0, 0)).negate().setY(0).normalize();
      this.sfx('breath', this.eye().clone().addScaledVector(back, 0.6), 4, 10, 1.2);
    }
    yield 2;
    st.weather.hush = 0.4;
    st.dread = 0.35;
  }

  // ----------------------------------------------------------------- the end

  /** The fourteenth. Someone else's eyes, a tidy house, a burning lamp. */
  private *relief(): Scene {
    const st = this.st;
    const lh = st.lighthouse;
    const pl = st.player;
    st.controls = 'none';
    yield 1.6;
    this.sfx('knock', this.W(V(0, 1.3, Lighthouse.R_IN + 0.3)), 3, 40, 4);
    yield 3.2;
    this.think('Coming.', 2.4);
    yield 2.2;
    st.fade(1, 2.6);
    yield 3.4;
    this.finished = true;
    this.save();
    st.objective = '';
    st.letterbox = true;
    st.lantern = 'off';
    st.weather.hush = 0.55;
    st.dread = 0;
    st.setMood('day', 0);
    st.setWeather(0.7, 0, 0.1);
    pl.sway = 1.3;
    pl.fov = 56;
    pl.camera.fov = 56;
    lh.setChair('fallen');
    this.props.phonographTurning = true;
    this.props.clearPrints();
    this.props.addPrints([V(-0.25, FLOOR, -3.6), V(0, FLOOR, -1.2), V(0.1, FLOOR, 1.2), V(0, FLOOR, 3.2)]);
    this.props.addPrints([V(0.25, FLOOR, -3.4), V(0.45, FLOOR, -1.1), V(0.5, FLOOR, 1.2), V(0.35, FLOOR, 3.2)]);
    lh.entranceDoor.setOpen(true, false);
    lh.bedroomDoor.setOpen(true, false);
    this.mooredBoat(true);

    const w = st.island.walkPoints();
    const gate = w[w.length - 1];
    const up = (p: THREE.Vector3, h: number) => p.clone().add(V(0, h, 0));
    const shots: Array<{ a: THREE.Vector3; b: THREE.Vector3; la: THREE.Vector3; lb: THREE.Vector3; s: number }> = [
      { a: up(w[4], 1.6), b: up(w[5], 1.6), la: this.W(V(0, 15, 0)), lb: this.W(V(0, 17, 0)), s: 7 },
      { a: up(gate, 1.6), b: this.W(V(0.1, 1.62, 4.7)), la: this.W(V(0, 2.2, 0)), lb: this.W(V(0, 1.2, -1)), s: 7 },
      { a: this.W(V(0.1, 1.6, 2.3)), b: this.W(V(-0.05, 1.5, 0.9)), la: this.W(V(-0.4, 0.5, -0.6)), lb: this.W(V(-1.1, 0.75, -2.2)), s: 8 },
      { a: this.W(V(0.35, 1.6, -0.6)), b: this.W(V(1.0, 1.35, 0.5)), la: this.W(V(1.35, 0.8, 1.7)), lb: this.W(V(1.38, 0.82, 1.72)), s: 6.5 },
      { a: this.W(V(0.05, 1.6, -2.4)), b: this.W(V(0.25, 1.5, -3.5)), la: this.W(V(-0.8, 0.6, -5.2)), lb: this.W(V(-0.7, 0.7, -5.4)), s: 6.5 },
      { a: this.W(polar(-150, 2.4, TOP + 1.5)), b: this.W(polar(-185, 2.2, TOP + 1.6)), la: this.W(V(0, TOP + 1.7, 0)), lb: this.W(V(0, TOP + 1.8, 0)), s: 8 },
      { a: this.W(polar(-60, 3.4, TOP + 1.6)), b: this.W(polar(-25, 3.5, TOP + 1.7)), la: up(w[1], 0), lb: up(w[0], 0), s: 9 },
    ];
    for (const sh of shots) {
      const t0 = st.elapsed;
      pl.eye = sh.a.clone();
      pl.turnToward(sh.la, 1);
      st.fade(0, 1.3);
      let fading = false;
      while (st.elapsed - t0 < sh.s) {
        const k = (st.elapsed - t0) / sh.s;
        pl.eye = sh.a.clone().lerp(sh.b, k);
        pl.turnToward(sh.la.clone().lerp(sh.lb, k), 1);
        if (!fading && st.elapsed - t0 > sh.s - 1.1) {
          fading = true;
          st.fade(1, 1.0);
        }
        yield 0;
      }
      yield 0.25;
    }
    st.weather.hush = 1;
    yield 1.4;
    st.card = { over: 'Eilean Mòr, December 1900', title: 'The lamp was burning. The log was complete to the last line. There was nobody on the island.' };
    yield 8.5;
    st.card = null;
    yield 1.6;
    // One more look at the page. The hand is not the keeper's.
    const log = 'We went down to meet them. They walked straight past us.';
    st.page = { kind: 'log', heading: 'Eilean Mòr Light. Day 15.', body: '', tail: log, shown: 0, tailShown: 0, hint: '' };
    yield 1.6;
    void this.loopUi('pen', -11);
    for (let i = 1; i <= log.length; i++) {
      st.page = { ...st.page!, tailShown: i };
      yield 0.075;
    }
    this.endLoop('pen', 0.1);
    yield 5;
    st.page = null;
    yield 1.2;
    st.card = {
      over: 'Flannan Light',
      title: 'After the vanishing of the keepers at Eilean Mòr, in the Flannan Isles. They were never found.',
    };
    yield 3;
    let leave = false;
    st.capture = { press: () => (leave = true) };
    const t1 = st.elapsed;
    yield () => leave || st.elapsed - t1 > 25;
    st.capture = null;
    st.exitToTitle();
  }

  // ------------------------------------------------------------------- frame

  /** Called by the engine on every footfall. */
  public footfall(): void {
    if (!this.echoSteps) return;
    const l = this.local();
    const t = (l.y / Lighthouse.PITCH) * 360 + 62;
    this.scenes.run(
      function* (this: Director): Scene {
        yield 0.3;
        this.sfx(
          `step_bare${1 + Math.floor(Math.random() * 3)}`,
          this.W(polar(Lighthouse.stairAngle(t), 2.2, Lighthouse.stairY(t))),
          4,
          30,
          3,
        );
      }.call(this),
    );
  }

  private hushVoices(): void {
    for (const v of this.voices) v.snd.stop(0.4);
    this.voices = [];
  }

  public update(dt: number): void {
    this.scenes.update(dt);
    this.martin.update(dt);
    this.other.update(dt);
    this.props.update(dt, this.st.elapsed);
    if (this.boat.visible) {
      rowOars(this.boat, this.st.elapsed, this.boatRowing);
      hangLamp(this.boat, this.st.elapsed, this.boatRowing);
    }
    for (const v of this.voices) {
      const p = v.at();
      if (p) v.snd.setPosition?.(p);
    }
    if (this.voices.length > 6) this.voices.splice(0, this.voices.length - 6);
  }

  public dispose(): void {
    this.scenes.clear();
    this.hushVoices();
    this.clearStations();
  }
}
