import * as THREE from 'three';
import { AudioEngine, type PlayingSound } from '../audio';
import { FLAME_DROP } from '../lantern';
import { Lighthouse } from '../lighthouse';
import { MeshBuilder } from '../meshBuilder';
import { Below } from '../tunnel';
import type { InteractableTarget } from '../physics';
import { strokeAt } from './oars';
import { MartinFigure, PresenceFigure, type Figure } from './figures';
import { Handwork } from './handwork';
import { buildBoat, HAND_U, HAND_V, hangLamp, rowOars, StoryProps } from './props';
import { SaltPane, type Stroke } from './slate';
import { SceneRunner, type Scene } from './runner';
import {
  DAYS,
  diaryText,
  DOCS,
  LAST_DAY,
  logText,
  TASK_PLACES,
  TASK_TITLES,
  MURMURS,
  THOUGHTS,
  voiceLine,
  type DayScript,
  type Zone,
  type TaskId,
  type VoiceId,
} from './script';
import type { SavedProgress, Stage } from './stage';
import { NOTHING_YET, Under } from './under';

/** Seconds from the lighting of the lamp to full night. */
const NIGHTFALL = 120;
const TOP = Lighthouse.TOP_Y;
const FLOOR = Lighthouse.FLOOR_Y;
const CELLAR = Lighthouse.STORE_FLOOR_Y;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Store room space to tower space. */
const S = (x: number, y: number, z: number) => V(2.7 + x, CELLAR + y, -8 + z);
const polar = (a: number, r: number, y: number) => MeshBuilder.polar(a, r, y);

const NIGHTS = new Set([6, 10]);

/** The landing at the head of the spiral, and the spot at the clockwork, as angles about the tower. */
const STAIR_END = 1130;

/**
 * Runs the fourteen days. Three rules hold everywhere:
 * a day has one thing at its heart and no chore is there to fill time; whatever goes wrong goes wrong with
 * something the player has done with his own hands; and nothing wrong is so small that it has to be pointed out.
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
  private readonly hands: Handwork;
  private readonly under: Under;
  private choices: Record<number, 0 | 1> = {};
  private stroke: Stroke | null = null;
  /** Something to walk toward that is not a task, or null to go by the open task. */
  private lead: THREE.Vector3 | (() => THREE.Vector3) | null = null;
  /** The lead is something to look at from the gallery, not to walk to. */
  private sight = false;
  private tickRate = 1;
  /** The room about the lamp, warmed by it. Borrows the hand lantern's light while that is put away. */
  private readonly glow = new THREE.Object3D();
  private glowing = false;

  constructor(private readonly st: Stage) {
    st.lighthouse.group.add(this.props.root);
    st.scene.add(this.martin.root, this.other.root, this.boat);
    this.boat.visible = false;
    st.scene.add(this.props.stray.group);
    this.glow.position.set(0, TOP + 1.95, 0);
    st.lighthouse.group.add(this.glow);
    this.hands = new Handwork(st, this.props);
    this.under = new Under(st, {
      scenes: this.scenes,
      hands: this.hands,
      day: () => this.day,
      night: () => this.night,
      isOpen: (t) => this.open(t),
      finish: (t) => this.finish(t),
      save: () => this.save(),
      think: (text, s) => this.think(text, s),
      direct: (text, at, lead) => this.direct(text, at, lead),
      refresh: () => this.refreshObjective(),
      station: (o) => {
        this.station(o);
        return this.spots.get(o.id)!;
      },
      prints: (path, stride) => this.props.addPrints(path, stride),
    });
  }

  public giveHand(glove: THREE.Object3D): void {
    this.hands.giveHand(glove);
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
    this.under.said();
    this.lastWord = this.st.elapsed;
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
    // Lines have been cut here and there, so the numbers have gaps
    for (let i = 1; i <= 13; i++) {
      try {
        if (voiceLine(`${prefix}_${i}` as VoiceId)) ids.push(`vo_${prefix}_${i}`);
      } catch {
        // no such line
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
    world?: boolean;
  }): void {
    const anchor = new THREE.Object3D();
    anchor.position.copy(o.pos);
    (o.world ? this.st.scene : this.st.lighthouse.group).add(anchor);
    this.spots.set(o.id, anchor);
    const target: InteractableTarget = {
      id: o.id,
      object3D: anchor,
      boxSize: o.size,
      enabled: () => this.st.controls === 'free' && o.prompt() !== null,
      getPrompt: () => o.prompt() ?? '',
      interact: () => o.press?.(),
    };
    this.st.collision.addInteractable(target);
    this.anchors.push(o.id);
  }

  private clearStations(): void {
    for (const id of this.anchors) this.st.collision.removeInteractable(id);
    for (const a of this.spots.values()) a.removeFromParent();
    this.spots.clear();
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
    // On the first day Martin gives him one thing at a time
    if (this.day === 1 && !list.slice(0, list.indexOf(t)).every((x) => this.done.has(x))) return false;
    if (t === 'light') return list.every((x) => ['light', 'watch', 'log', 'sleep'].includes(x) || this.done.has(x));
    if (t === 'watch') return ok('light') && (this.day !== 5 || this.stalled);
    if (t === 'log') return ok('light') && ok('watch');
    if (t === 'sleep') return ok('log');
    if (this.day === 9 && t === 'signal') return ok('store');
    if (t === 'oil') return ok('store');
    if (this.day === 2 && t === 'store') return ok('baro');
    if (t === 'below') return ok('store');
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
    this.lead = null;
    this.sight = false;
    const next = this.script.tasks.find((t) => this.open(t));
    this.st.objective = next ? this.titleOf(next) : '';
    this.st.objectiveAt = next ? this.script.places?.[next] ?? TASK_PLACES[next] : '';
  }

  /** Something to do that is on nobody's list. */
  private direct(text: string, at: string, lead: THREE.Vector3 | (() => THREE.Vector3) | null, sight = false): void {
    this.sight = sight;
    this.st.objective = text;
    this.st.objectiveAt = at;
    this.lead = lead;
  }

  // -------------------------------------------------------------- the way there

  /** Where the open task is, in the world. */
  private goal(): THREE.Vector3 | null {
    if (this.lead) return typeof this.lead === 'function' ? this.lead() : this.lead;
    if (this.night) return null;
    const next = this.script.tasks.find((t) => this.open(t));
    if (!next) return null;
    const id = ({ lens: 'pane', light: 'optic', watch: null, sleep: 'bed', cylinder: this.day >= 11 ? null : 'cylinder' } as Record<string, string | null>)[next];
    if (id === null) {
      if (next === 'cylinder') return this.W(V(0, TOP + 1.2, 0));
      return this.day === 5 ? this.spots.get('clock')?.getWorldPosition(V(0, 0, 0)) ?? null : this.W(polar(-8, 3.5, TOP + 1.2));
    }
    const key = id ?? next;
    if (key === 'store') return this.day === 3 ? this.W(V(-4.3, -2.6, -7.83)) : this.storeSpot;
    if (key === 'below') return this.W(Below.DOOR_AT.clone().add(V(0.2, 0.2, 0)));
    if (key === 'martin') return this.martin.visible && this.day !== 12 ? this.martin.eyeWorld().add(V(0, 0.42, 0)) : this.day === 12 ? this.W(V(0, TOP + 1.2, 0)) : null;
    const a = this.spots.get(key);
    return a ? a.getWorldPosition(V(0, 0, 0)) : null;
  }

  private storeSpot: THREE.Vector3 | null = null;
  private readonly spots = new Map<string, THREE.Object3D>();

  /** Nothing is written over what he is looking at while it stands there. */
  private unguided = false;

  private zoneOf(l: THREE.Vector3): Zone {
    const lh = this.st.lighthouse;
    const rad = Math.hypot(l.x, l.z);
    if (l.y > TOP - 0.12 && rad < Lighthouse.RAIL_R + 0.6) return rad < Lighthouse.LANTERN_R + 0.02 ? 'top' : 'gallery';
    if (l.y < -0.6 && l.z < 1 && l.x < 8 && lh.isUnderground(lh.group.localToWorld(l.clone()))) return 'cellar';
    if (rad < Lighthouse.R_IN + 0.1 && l.y > 0.12) return 'spiral';
    if (l.x > 3.3 && l.z < 1.3 && l.y < 3 && l.x < 7) return 'shed';
    if (lh.isIndoors(lh.group.localToWorld(l.clone()))) return 'ground';
    return 'out';
  }

  private lastWord = -99;
  private murmured = new Set<number>();

  /**
   * What goes through his head while he works. A line belongs to a place and to a stretch of the day's work, and
   * waits until nothing else is being said.
   */
  private murmur(): void {
    const st = this.st;
    const lines = MURMURS[this.day];
    if (!lines || this.night || st.controls !== 'free' || st.page || st.card || st.talk || this.martin.visible || this.under.away) return;
    if (st.elapsed - this.lastWord < 15 || st.dread > 0.3 || this.scenes.isRunning('main') || this.scenes.isRunning('light')) return;
    const zone = this.zoneOf(this.local());
    const i = lines.findIndex(
      (m, k) => !this.murmured.has(k) && m.at === zone && (!m.after || this.done.has(m.after)) && (!m.before || !this.done.has(m.before)),
    );
    if (i < 0) return;
    this.murmured.add(i);
    this.think(lines[i].text, 2.2 + lines[i].text.length * 0.042);
  }

  /** The next thing to walk toward: the goal itself, or the door or the turn of the stair that leads to it. */
  public waypoint(): THREE.Vector3 | null {
    const goal = this.goal();
    if (!goal || this.unguided || this.under.away) return null;
    // Above it, so as not to cover what he is meant to see
    if (this.sight && this.onGallery()) return goal.add(V(0, 1 + 0.1 * goal.distanceTo(this.st.player.position), 0));
    const lh = this.st.lighthouse;
    const zone = (l: THREE.Vector3) => this.zoneOf(l);
    const me = this.local();
    const here = zone(me);
    const target = lh.group.worldToLocal(goal.clone());
    // Things are as high as a hand; the floor they stand over is what matters
    const there = zone(target.y > -0.2 && target.y < 2.4 ? target.clone().setY(0.05) : target);
    // The foot of the stair stands between him and the back of the room
    if (here === 'ground' && there === 'ground' && me.z > 1.35 && me.x < 0.1 && target.z < 1) return this.W(V(0.3, 1.4, 0.8));
    // In at the store door and round the end of the wall, to whatever is in the back room
    if (here === 'cellar' && there === 'cellar' && target.x < -0.4 && me.x > -0.35) {
      return this.W(me.x > 1.9 && me.z > -6.9 ? V(3.7, CELLAR + 1.4, -7.6) : V(-0.9, CELLAR + 1.4, -8));
    }
    if (here === there) return here === 'out' ? this.alongTheWalk(goal) : here === 'top' || here === 'gallery' ? this.roundTheLens(target) : goal;
    const go = (p: THREE.Vector3) => this.W(p);
    const up = there === 'top' || there === 'gallery' || there === 'spiral';
    const foot = polar(Lighthouse.stairAngle(34), 2.2, 1.7);
    const front = V(0, 1.4, 4.4);
    const shedDoor = V(2.1, 1.3, 0);
    switch (here) {
      case 'gallery':
        return this.roundTheLens(polar(-90, 2.2, TOP + 1.3));
      case 'top':
      {
        if (there === 'gallery') return this.roundTheLens(polar(-90, 3.6, TOP + 1.3));
        const a = (Math.atan2(me.x, me.z) * 180) / Math.PI;
        const near = a > -72 && a < 60;
        if (near && Math.hypot(me.x, me.z) > 1.75) return go(polar(Lighthouse.stairAngle(1030), 2.2, Lighthouse.stairY(1030) + 1.35));
        return near ? go(polar(-22, 2.25, TOP + 0.9)) : this.roundTheLens(polar(-50, 2.2, TOP + 0.9));
      }
      case 'spiral': {
        if (!up && me.y < 0.75) return go(V(0.3, 1.3, 1.9));
        const t = THREE.MathUtils.clamp((me.y / Lighthouse.PITCH) * 360 + (up ? 42 : -42), 0, 1120);
        return go(polar(Lighthouse.stairAngle(t), 2.2, Lighthouse.stairY(t) + 1.35));
      }
      case 'ground':
        // Round to the front of the first step before he climbs it
        if (up) return go(me.z > 1.8 && Math.abs(me.x) < 0.9 ? foot : V(0.25, 1.4, 2.25));
        if (there === 'out') return go(front);
        return go(me.x > 1.6 && Math.abs(me.z) < 0.6 ? V(4.1, 1.3, 0) : shedDoor);
      case 'shed':
        if (there !== 'cellar') return go(me.z < -0.5 ? V(4.4, 1.3, 0) : shedDoor);
        return go(me.x < 3.95 ? V(4.45, 1.3, 0) : V(4.3, -1.4, -3.4));
      case 'cellar':
        if (me.x < 0.2) return go(V(0.9, CELLAR + 1.4, -8));
        if (me.x < 2 && me.z < -5.2) return go(V(3.4, CELLAR + 1.4, -7.7));
        return go(me.z < -5.2 ? V(4.3, CELLAR + 1.4, -4.5) : V(4.3, 1.2, 0));
      default:
        return me.z > 0 && me.y > -0.5 && Math.hypot(me.x, me.z - 3.8) < 2.4 ? go(V(0, 1.4, 2.2)) : this.alongTheWalk(go(V(0, 1.4, 3.8)));
    }
  }

  /** Up at the lamp everything stands about the lens, and the stairwell takes a third of the floor. */
  private roundTheLens(target: THREE.Vector3): THREE.Vector3 {
    const me = this.local();
    const r = Math.hypot(me.x, me.z);
    const inside = r < Lighthouse.LANTERN_R + 0.02;
    const deg = (v: THREE.Vector3) => (Math.atan2(v.x, v.z) * 180) / Math.PI;
    if (Math.hypot(target.x, target.z) < 0.6) return this.W(target);
    let a = deg(me);
    let b = deg(target);
    if (inside) {
      // The well lies between -15 and 135: the floor runs the other way about
      if (a > 30) a -= 360;
      if (b > 30) b -= 360;
    } else b = a + ((((b - a) % 360) + 540) % 360) - 180;
    if (Math.abs(b - a) < 48) return this.W(target);
    const next = a + Math.sign(b - a) * 42;
    return this.W(polar(next, inside ? (next < -205 ? 1.45 : 1.9) : 3.42, TOP + 1.2));
  }

  /** Out of doors the way is the boarded walk: the next bend of it, unless the goal comes first. */
  private alongTheWalk(goal: THREE.Vector3): THREE.Vector3 {
    const pts = this.st.island.walkPoints();
    const place = (p: THREE.Vector3): { s: number; d: number } => {
      let best = { s: 0, d: Infinity };
      for (let i = 0; i < pts.length - 1; i++) {
        const ab = pts[i + 1].clone().sub(pts[i]);
        const k = THREE.MathUtils.clamp(p.clone().sub(pts[i]).dot(ab) / ab.lengthSq(), 0, 1);
        const d = p.distanceTo(pts[i].clone().addScaledVector(ab, k));
        if (d < best.d) best = { s: i + k, d };
      }
      return best;
    };
    const me = place(this.st.player.position);
    const to = place(goal);
    if (me.d > 5) return goal;
    // Off the boards, the way back onto them is at the upper end of the flight, where they meet the ground
    if (me.d > 0.95 && me.s < pts.length - 1.02) return pts[Math.min(pts.length - 1, Math.floor(me.s) + 1)].clone().add(V(0, 1.3, 0));
    const up = to.s > me.s;
    let i = up ? Math.floor(me.s) + 1 : Math.ceil(me.s) - 1;
    // Round the bend before he stands on it, or he would be sent back to touch it
    if (pts[i] && this.distTo(pts[i]) < 0.6) i += up ? 1 : -1;
    if (up ? i >= to.s : i <= to.s) return goal;
    return pts[i] ? pts[i].clone().add(V(0, 1.3, 0)) : goal;
  }

  /** Everything of his that is ever carried or moved. */
  public loose(): THREE.Object3D[] {
    return [this.props.root, this.boat, this.martin.root, ...this.under.loose()];
  }

  private finish(t: TaskId): void {
    if (this.done.has(t)) return;
    this.done.add(t);
    this.wane(40);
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
      choices: { ...this.choices },
      stroke: this.stroke,
      below: { ...this.under.known, said: [...this.under.known.said], seen: [...this.under.known.seen] },
    };
  }

  // --------------------------------------------------------------- beginnings

  public begin(p: SavedProgress, opening: boolean): void {
    this.diary = [...p.diary];
    this.papers = [...p.papers];
    this.finished = p.finished;
    this.choices = { ...p.choices };
    this.stroke = p.stroke;
    this.under.known = { ...NOTHING_YET, ...p.below, said: [...(p.below?.said ?? [])], seen: [...(p.below?.seen ?? [])] };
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
    const lines: VoiceId[] = ['boat_1', 'boat_3', 'boat_6', 'boat_7', 'boat_10'];
    const total = lines.reduce((s, id) => s + voiceLine(id).dur + voiceLine(id).gap, 0) + 9;
    const from = dock.clone().addScaledVector(sea, 34);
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
    yield* this.startDay(1);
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
    // It rides the same sea that is drawn: over the length of the hull, so that it does not follow every ripple
    const isl = this.st.island;
    const fx = Math.sin(yaw) * 1.3;
    const fz = Math.cos(yaw) * 1.3;
    const aft = isl.seaHeight(pos.x + fx, pos.z + fz, t);
    const fore = isl.seaHeight(pos.x - fx, pos.z - fz, t);
    this.boat.position.set(pos.x, 0.12 + s * (aft + fore) * 0.5, pos.z);
    this.boat.rotation.set(s * THREE.MathUtils.clamp((fore - aft) / 2.6, -0.09, 0.09), yaw, s * Math.sin(t * 0.83) * 0.06, 'YXZ');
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
    this.other.root.scale.setScalar(1);
    this.other.mat.emissiveIntensity = 0;
    this.other.mat.color.setHex(0xffffff);
    this.mooredBoat(false);
    this.hands.drop();
    this.lead = null;
    this.storeSpot = null;
    this.tickRate = 1;
    this.carrying = null;
    st.setCarried(null);
    this.echoSteps = false;
    p.crate.visible = false;
    p.oilCan.visible = false;
    p.handprint.visible = false;
    p.cups.visible = false;
    p.setFrost(0);
    p.pane.film = 0;
    p.setStray(null);
    p.shipLamps.visible = false;
    p.setTally(this.stroke, this.tally());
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
    lh.setWound(this.day === 1 && !this.done.has('clock') ? 0 : 0.96);
    lh.setOil(this.open('oil') ? 0.05 : 1);
    lh.toggleTableLantern(false);
    for (const d of [lh.entranceDoor, lh.stairDoor, lh.bedroomDoor, lh.store.door]) {
      d.locked = false;
      d.onUsed = undefined;
      d.setOpen(false, false);
    }
    st.capture = null;
    st.page = null;
    st.signal = null;
    st.choice = null;
    st.talk = null;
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

  private *startDay(n: number, done: TaskId[] = []): Scene {
    const st = this.st;
    this.day = n;
    this.night = false;
    this.done = new Set(done);
    const d = this.script;
    st.controls = 'none';
    st.fade(1, 0);
    st.objective = '';
    this.unguided = false;
    this.murmured.clear();
    this.lastWord = st.elapsed;
    this.resetProps();
    this.save();
    const ashore = n === 1 && !this.done.has('martin');
    if (n === 1 || n === 4 || n === 7 || n === 9 || n === 12) this.warmVoices(`d${n}`);
    if (n <= 3 || n === 11) this.warmVoices('cyl');
    AudioEngine.warm(['tick', 'wiping', 'chalk', 'match', 'match_dud', 'burner', 'pouring', 'tap_glass', 'ice', 'set_down']);

    const lit = this.done.has('light');
    this.evening = lit;
    this.waned = false;
    st.skySpeed = 1;
    st.setMood(lit ? 'dusk' : 'day', 0);
    if (lit) {
      st.lighthouse.toggleTableLantern(true);
      if (n > 1 && n < LAST_DAY) st.setMood('night', NIGHTFALL);
    } else this.wane(0);
    st.setWeather(d.fog, d.rain, d.storm);
    // Until he raps on it the needle hangs where it hung last night
    const stale = this.open('baro') ? (n === 2 ? 29.8 : d.glass + 0.45) : d.glass;
    st.lighthouse.setBarometerPressure(stale * 33.864);
    if (lit) {
      st.lighthouse.setLamp(true);
      st.lighthouse.setClockworkSpinning(true);
    }
    if (this.has('lens') && !this.done.has('lens')) this.props.pane.salt();
    this.buildStations();
    this.stageDay(done);
    this.refreshObjective();

    if (ashore) {
      st.teleport(st.island.spawnPoint(), st.island.spawnYaw());
    } else if (n === 1 && !this.done.has('watch')) {
      st.teleport(this.W(polar(-40, 1.9, TOP + 0.02)), st.island.towerYaw() + Math.PI, 0);
    } else {
      st.teleport(this.W(V(0.25, 0.1, -3.45)), st.island.towerYaw(), 0);
    }
    st.card = { over: n === LAST_DAY ? 'The fourteenth day' : `Day ${n}`, title: d.card };
    yield 2.7;
    st.card = null;
    yield 0.9;
    if (!ashore && done.length === 0) st.eyelids = 1;
    st.fade(0, ashore ? 2.4 : 0.4);
    st.controls = 'free';
    if (st.eyelids > 0) this.scenes.run(this.wake(), 'wake');
    const first = d.waking;
    if (first && !ashore && done.length === 0) {
      yield 2.4;
      this.think(first, 2.4 + first.length * 0.042);
    }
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
    const start = st.island.walkPoints()[0].clone().setY(0).addScaledVector(sea, 5);
    const glow = this.boat.getObjectByName('glow');
    if (glow) glow.visible = true;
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
    if (glow) glow.visible = false;
    this.martin.hide();
    this.martin.rowing = false;
    this.boat.visible = false;
  }

  // ----------------------------------------------------------------- stations

  /** How many strokes stand on the slate when he next sees it. His own is only ever the first. */
  private tally(): number {
    const d = this.day;
    if (d <= 1) return this.done.has('clock') ? 1 : 0;
    if (d === 2) return this.done.has('watch') ? 3 : 2;
    return Math.min(26, 3 + (d - 3) * 2);
  }

  private buildStations(): void {
    this.cylinderHeard = false;
    this.station({
      id: 'cylinder',
      pos: this.props.phonograph.position.clone().add(V(0, 0.28, 0)),
      size: V(0.75, 0.85, 0.75),
      prompt: () => (this.scenes.isRunning('cylinder') || this.day >= 11 || this.cylinderHeard ? null : 'Play the cylinder'),
      press: () => this.scenes.run(this.playCylinder(), 'cylinder'),
    });

    this.station({
      id: 'baro',
      pos: Lighthouse.BAROMETER_POS,
      size: V(0.7, 0.8, 0.7),
      prompt: () => (this.open('baro') ? 'Tap the barometer' : null),
      press: () => this.scenes.run(this.readGlass(), 'main'),
    });

    this.station({
      id: 'pane',
      pos: polar(SaltPane.ANGLE, 2.75, TOP + 1.45),
      size: V(1.2, 1.4, 1.2),
      prompt: () => (this.open('lens') && !this.scenes.isRunning('main') ? 'Wipe the window' : null),
      press: () => this.scenes.run(this.day === 6 ? this.handOnTheGlass() : this.wipeWindow(), 'main'),
    });

    this.station({
      id: 'optic',
      pos: V(0, TOP + 1.55, 0),
      size: V(1.6, 1.9, 1.6),
      prompt: () => {
        if (this.scenes.isRunning('light')) return null;
        if (this.relighting) return 'Light the lamp';
        return !this.night && this.open('light') ? 'Light the lamp' : null;
      },
      press: () => this.scenes.run(this.relighting ? this.relight() : this.lightLamp(), 'light'),
    });

    this.poured = this.done.has('oil');
    this.station({
      id: 'oil',
      pos: V(1.13, TOP + 1.05, 0.65),
      size: V(0.85, 1.7, 0.85),
      prompt: () => (this.open('oil') && !this.poured && !this.unread ? 'Pour the oil' : null),
      press: () => this.scenes.run(this.pourOil(), 'main'),
    });

    this.frosted = this.day === 4 && !this.done.has('clock');
    if (this.frosted) this.props.setFrost(0.95);
    this.station({
      id: 'clock',
      pos: V(-1.13, TOP + 1.0, 0.65),
      size: V(0.9, 1.9, 0.9),
      prompt: () => {
        if (this.unread) return 'Look at the slate';
        if (this.stalled) return 'Turn the lens by hand';
        return this.open('clock') ? (this.frosted ? 'Knock the ice off' : 'Wind the clockwork') : null;
      },
      press: () =>
        this.scenes.run(this.unread ? this.readSlate() : this.stalled ? this.steamerNight() : this.windClock(), 'main'),
    });

    // On the gallery
    const rail = (a: number) => polar(a, Lighthouse.RAIL_R - 0.1, TOP + 1.3);
    this.station({
      id: 'telescope',
      pos: rail(StoryProps.TELESCOPE_ANGLE),
      size: V(0.7, 0.8, 0.7),
      prompt: () => (this.open('telescope') ? 'Look through the telescope' : null),
      press: () => this.scenes.run(this.telescope(), 'main'),
    });
    this.station({
      id: 'signal',
      pos: rail(StoryProps.SIGNAL_ANGLE),
      size: V(0.7, 0.8, 0.7),
      prompt: () => (this.open('signal') ? 'Work the signal lamp' : null),
      press: () => this.scenes.run(this.signal(), 'main'),
    });
    this.station({
      id: 'horn',
      pos: rail(StoryProps.HORN_ANGLE),
      size: V(0.7, 0.8, 0.7),
      prompt: () => (this.open('horn') && !this.scenes.isRunning('horn') ? 'Sound the foghorn' : null),
      press: () => this.scenes.run(this.soundHorn(), 'horn'),
    });

    // The log, the bed
    this.station({
      id: 'log',
      pos: V(Lighthouse.LOG_DESK_POS.x, 1.0, Lighthouse.LOG_DESK_POS.z),
      size: V(0.95, 1.1, 0.95),
      prompt: () => (this.open('log') ? (this.script.logPrewritten ? 'Open the log' : 'Write the log') : null),
      press: () => this.scenes.run(this.writeLog(), 'main'),
    });
    this.station({
      id: 'bed',
      pos: V(-0.83, 0.7, -4.95),
      size: V(1.0, 1.3, 2.0),
      prompt: () => (this.open('sleep') || (this.night && this.mayReturnToBed) ? 'Lie down' : null),
      press: () => {
        this.sfx('bed', this.W(V(-0.83, 0.6, -5)), -8);
        this.scenes.run(this.night ? this.backToSleep() : this.endDay(), 'main');
      },
    });

    this.buildPapers();
    this.buildStoreWork();
    this.under.setUp(this.done);
  }

  private poured = false;
  private frosted = false;
  private relighting = false;
  private mayReturnToBed = false;
  private cylinderHeard = false;
  /** Day two: the slate has something to say before any work is done up there. */
  private unread = false;
  /** Day three: the works have stopped with a ship coming. */
  private stalled = false;

  // ---------------------------------------------------------------- hands-on work

  private *wipeWindow(): Scene {
    yield* this.hands.go('pane');
    yield* this.hands.wipe('Wipe the salt away');
    this.finish('lens');
    yield 0.5;
    yield* this.hands.done();
  }

  private *windClock(): Scene {
    const lh = this.st.lighthouse;
    yield* this.hands.go('crank');
    if (this.frosted) {
      yield* this.hands.tap('Tap to knock the ice off', V(-1.13, TOP + 0.8, 0.94), 'ice', (n) => {
        this.props.setFrost(0.95 * (1 - n / 6));
        this.hands.chip(V(-1.13, TOP + 0.8, 0.98));
        return n >= 6;
      });
      this.frosted = false;
      this.sfx('creak1', this.W(V(-1.13, TOP + 0.8, 0.9)), -4);
    }
    yield* this.hands.crank('Circle with your finger to wind');
    lh.setClockworkSpinning(true);
    if (this.day === 1) {
      yield 1.2;
      const mouth = () => this.martin.eyeWorld();
      yield* this.say('d1_8', 'Martin', mouth);
      this.scenes.run(this.say('d1_9', 'Martin', mouth), 'line');
      yield* this.hands.go('slate', 0.9);
      yield* this.hands.mark('Draw one stroke', (s) => (this.stroke = s));
      this.props.setTally(this.stroke, 1);
      this.finish('clock');
      yield () => !this.scenes.isRunning('line');
    } else this.finish('clock');
    yield* this.hands.done();
  }

  private *pourOil(): Scene {
    this.st.setCarried(null);
    this.carrying = null;
    yield* this.hands.go('tank');
    yield* this.hands.pour('Drag down to tilt the can');
    this.poured = true;
    this.finish('oil');
    yield 0.3;
    yield* this.hands.done();
  }

  /** The evening has come on this day. */
  private evening = false;
  private waned = false;

  /** With half the day's work done the best of the light has gone too. */
  private wane(seconds: number): void {
    if (this.waned || this.evening || this.done.has('light')) return;
    const before = this.script.tasks.slice(0, this.script.tasks.indexOf('light'));
    if (before.length === 0 || before.filter((t) => this.done.has(t)).length < Math.ceil(before.length / 2)) return;
    this.waned = true;
    this.st.setMood('afternoon', seconds);
  }

  /** He stands and watches the day go. The hours between the last of the work and the lamp are passed here, and seen to pass. */
  private *waitForEvening(stand = true): Scene {
    const st = this.st;
    if (this.evening || this.day === LAST_DAY) return;
    this.evening = true;
    if (stand) yield* this.hands.go({ eye: polar(-48, 2.0, TOP + 1.62), look: polar(-58, 60, TOP + 6), fov: 68 }, 1.1);
    st.skySpeed = 55;
    st.setMood('dusk', 6);
    yield 5.2;
    st.skySpeed = 1;
    yield 1.4;
    st.lighthouse.toggleTableLantern(true);
  }

  private *lightLamp(): Scene {
    const st = this.st;
    yield* this.waitForEvening();
    yield* this.hands.go('lamp');
    yield* this.hands.lightLamp('Swipe to strike a match');
    st.lighthouse.setClockworkSpinning(true);
    yield 1.6;
    if (this.day > 1 && this.day < LAST_DAY) st.setMood('night', NIGHTFALL);
    this.finish('light');
    yield* this.hands.done();
  }

  /** The lamp has gone out in the dark, and the matches are damp. */
  private *relight(): Scene {
    yield* this.hands.go('lamp', 0.45);
    if (this.behindHim) this.scenes.run(this.behindHim(), 'behind');
    yield* this.hands.lightLamp('Swipe to strike a match', this.day === 2 ? 1 : 2);
    // Whoever is behind him finishes before he turns round
    yield () => !this.scenes.isRunning('behind');
    this.behindHim = null;
    this.relighting = false;
    this.st.lighthouse.setClockworkSpinning(true);
    yield 0.8;
    if (this.night) this.relit();
    yield* this.hands.done();
  }

  /** Runs while his back is turned and both hands are busy. */
  private behindHim: (() => Scene) | null = null;

  /**
   * Day six. There is a hand on the window. It does not come off from within; so he goes round to wipe it from
   * without, and what he clears the glass off is looking back at him from where he stood.
   */
  private *handOnTheGlass(): Scene {
    const st = this.st;
    const pane = this.props.pane;
    const outside = Math.hypot(this.local().x, this.local().z) > Lighthouse.LANTERN_R;
    if (!this.printFound) {
      if (outside) return;
      this.props.handprint.visible = true;
      yield* this.hands.go('pane');
      yield* this.hands.wipe('Wipe the salt away');
      st.dread = 0.25;
      yield 0.4;
      yield* this.hands.go({ eye: polar(SaltPane.ANGLE, 2.05, TOP + 1.58), look: SaltPane.at(HAND_U, HAND_V), fov: 44 }, 1.1);
      this.think(THOUGHTS.handprint, 2.4);
      yield 2.8;
      this.think(THOUGHTS.handOut, 2.8);
      this.printFound = true;
      this.direct('Go round and wipe the hand off from outside', 'On the gallery', this.W(polar(SaltPane.ANGLE, 3.3, TOP + 1.4)));
      yield* this.hands.done();
      return;
    }
    if (!outside) return;
    // Clear a minute ago from within, and white with salt from without
    pane.salt();
    pane.lit = 0.22;
    st.weather.hush = 0.75;
    yield* this.hands.go('paneOutside');
    this.think(THOUGHTS.again, 2.6);
    const face = { u: 0.33, v: 0.6 };
    const at = SaltPane.at(face.u, face.v, 2.5);
    this.other.place(this.W(V(at.x, TOP - 0.31, at.z)), this.W(polar(SaltPane.ANGLE, 6, TOP)));
    this.other.mat.emissiveIntensity = 0.1;
    this.other.headSpeed = 30;
    this.other.lookToward(this.eye());
    let seen = false;
    yield* this.hands.wipe('Wipe the salt away', (p) => (seen = p.cleanAround(0.41, 0.63, 0.15) > 0.72));
    if (!seen) yield 0.1;
    // He has cleared the glass off its face himself
    this.hands.drop();
    st.weather.hush = 1;
    st.dread = 0.7;
    this.other.mat.emissiveIntensity = 1.5;
    this.sfx('breath', this.eye(), 3, 10, 1.2);
    // What is left on the glass before it is wiped off from within
    for (let i = 0; i < 12; i++) {
      const v = 0.86 - i * 0.045;
      pane.wipe(i % 2 ? 0.26 : 0.56, v, i % 2 ? 0.56 : 0.26, v - 0.045);
      yield 0.03;
    }
    const head = this.other.head.getWorldPosition(V(0, 0, 0));
    const near = st.lighthouse.group.worldToLocal(head.clone()).add(V(0, 0.1, 0));
    yield* this.hands.go({ eye: polar(SaltPane.ANGLE + 3, 3.62, TOP + 1.6), look: near, fov: 34 }, 0.9);
    yield 0.8;
    const t0 = st.elapsed;
    while (st.elapsed - t0 < 0.42) {
      const k = (st.elapsed - t0) / 0.42;
      st.eyelids = Math.sin(k * Math.PI);
      if (k > 0.45) {
        this.other.hide();
        this.props.handprint.visible = false;
        pane.film = 0;
      }
      yield 0;
    }
    st.eyelids = 0;
    this.other.mat.emissiveIntensity = 0;
    yield 1.4;
    this.finish('lens');
    yield* this.hands.done();
    st.dread = 0.35;
    yield 6;
    st.weather.hush = 0;
    st.dread = 0.1;
  }

  private printFound = false;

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
    if (this.day === 3) {
      this.props.oilCan.position.set(1.52, TOP + 0.004, 0.36);
      this.props.oilCan.rotation.set(0, 0.5, 0);
      this.props.oilCan.visible = true;
      return; // what there is to do in the store on this day is in under.ts
    }
    if (!this.has('store') || this.done.has('store')) {
      // He has it in his hand, or it is standing by the tank
      if (this.has('store') && this.has('oil') && !this.done.has('oil')) {
        this.carrying = 'oil';
        this.st.setCarried(this.props.oilCan);
        this.props.oilCan.visible = true;
      } else if (this.has('oil') || this.day > 2) {
        this.props.oilCan.position.set(1.52, TOP + 0.004, 0.36);
        this.props.oilCan.rotation.set(0, 0.5, 0);
        this.props.oilCan.visible = true;
      }
      return;
    }
    const pick = (id: string, pos: THREE.Vector3, size: THREE.Vector3, prompt: string, then: () => void) => {
      let taken = false;
      this.storeSpot = this.W(pos);
      this.station({
        id,
        pos,
        size,
        prompt: () => (!taken && this.open('store') ? prompt : null),
        press: () => {
          taken = true;
          this.sfx('wind_clack', this.W(pos), -10);
          then();
        },
      });
    };

    if (this.day === 4) {
      const crate = this.props.crate;
      const place = this.st.lighthouse.group.worldToLocal(this.martinSpot().clone().add(this.crateOffset()));
      crate.position.copy(place);
      crate.rotation.set(0, 0.5, 0);
      crate.visible = true;
      const down = S(-5.0, 0.01, -0.86);
      pick('crate', place.clone().add(V(0, 0.25, 0)), V(0.8, 0.9, 0.8), 'Pick up the crate', () => {
        this.carrying = 'crate';
        this.st.setCarried(crate);
        this.storeSpot = this.W(down.clone().add(V(0, 0.6, 0)));
        this.st.objectiveAt = 'Down the stone stair';
      });
      this.station({
        id: 'crate_down',
        pos: S(-5.0, 0.5, -0.86),
        size: V(1.3, 1.6, 1.2),
        prompt: () => (this.carrying === 'crate' ? 'Set it down' : null),
        press: () => {
          this.st.setCarried(null);
          this.carrying = null;
          this.st.lighthouse.group.add(crate);
          crate.position.copy(down);
          crate.rotation.set(0, 0.15, 0);
          this.sfx('set_down', this.W(crate.position), -4);
          if (this.day === 4) this.scenes.run(this.under.crateDown(), 'crate');
          else this.finish('store');
        },
      });
    } else if (this.day === 2 || this.day === 5) {
      const can = this.props.oilCan;
      can.position.copy(S(-5.25, 0.002, -0.95));
      can.rotation.set(0, 0.6, 0);
      can.visible = true;
      pick('can', S(-5.25, 0.25, -0.95), V(0.8, 0.9, 0.8), 'Take the oil can', () => {
        this.carrying = 'oil';
        this.st.setCarried(can);
        this.finish('store');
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
    this.cylinderHeard = true;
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
    const d = this.script;
    const from = d.glass + (this.day === 2 ? 1.1 : 0.45);
    let shown = from;
    let want = from;
    const needle = function* (this: Director): Scene {
      let last = st.elapsed;
      for (;;) {
        const dt = st.elapsed - last;
        last = st.elapsed;
        shown += (want - shown) * Math.min(1, dt * 3.2);
        // It shivers as it falls
        st.lighthouse.setBarometerPressure((shown + Math.sin(st.elapsed * 31) * 0.02 * Math.min(1, Math.abs(want - shown) * 8)) * 33.864);
        yield 0;
      }
    }.bind(this);
    const face = Lighthouse.BAROMETER_POS;
    const inward = face.clone().setY(0).normalize().negate();
    yield* this.hands.go({ eye: face.clone().addScaledVector(inward, 0.62).add(V(0, 0.05, 0)), look: face, fov: 40 }, 0.6);
    this.scenes.run(needle(), 'needle');
    yield* this.hands.tap('Tap the glass', face.clone().addScaledVector(inward, 0.07).add(V(0, -0.02, 0)), 'tap_glass', (n) => {
      want = from + (d.glass - from) * Math.min(1, n / 3);
      return n >= 3;
    });
    yield 1.1;
    this.think(d.glassNote, 2.8);
    yield 1.7;
    this.scenes.stop('needle');
    st.lighthouse.setBarometerPressure(d.glass * 33.864);
    this.finish('baro');
    yield* this.hands.done();
  }

  private *soundHorn(): Scene {
    const st = this.st;
    const at = this.W(polar(StoryProps.HORN_ANGLE, 4.6, TOP + 1.4));
    yield* this.hands.go('horn');
    this.scenes.run(this.whenPulled(() => this.sfx('foghorn', at, 5, 60, 6)), 'pulled');
    yield* this.hands.pull('Drag down to pull the chain');
    yield* this.hands.done();
    yield 2;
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

  /** The chain is right down the moment the hint goes away. */
  private *whenPulled(then: () => void): Scene {
    yield () => this.st.work !== null;
    yield () => this.st.work === null;
    then();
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
    if (wanted && this.day === 5) {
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
    let t0 = st.elapsed;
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
      if (out && !subject) break;
      if (out) {
        // He would leave it, but his eye has caught on something
        out = false;
        t0 = Math.min(t0, st.elapsed - 11);
      }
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
    // Nobody signals by daylight
    yield* this.waitForEvening(false);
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
    let reply = sig.reply;
    let answer = sig.answer;
    if (sig.replies) {
      yield* this.choose(sig.replies[0].reply, sig.replies[1].reply);
      ({ reply, answer } = sig.replies[this.picked]);
      yield 0.3;
    }
    let down = false;
    st.signal = { ...st.signal!, outgoingFull: reply, sending: true };
    st.capture = { press: () => (down = true), release: () => (down = false) };
    let i = 0;
    while (i < reply.length) {
      yield () => down;
      const ch = reply[i++];
      st.signal = { ...st.signal!, outgoing: reply.slice(0, i) };
      if (ch !== ' ') this.sfx('shutter', lampAt, -6);
      yield 0.11;
    }
    st.capture = { press: () => undefined };
    st.signal = { ...st.signal!, sending: false };
    yield 1.9;
    if (answer) {
      yield* receive(answer, 'answer');
      if (this.day === 13) {
        st.weather.hush = 1;
        st.dread = 0.85;
        yield 2.2;
        const back = st.player.camera.getWorldDirection(new THREE.Vector3()).negate().setY(0).normalize();
        this.sfx('breath', this.eye().clone().addScaledVector(back, 0.7), 4, 10, 1.2);
        yield 1.6;
      } else yield 2.4;
      if (sig.then) {
        st.signal = { incoming: '', outgoing: '', outgoingFull: '', answer: '', sending: false };
        yield 0.6;
        yield* receive(sig.then, 'incoming');
        yield 2.4;
      }
    } else {
      // Day nine. Nobody is going to answer that.
      yield 3.4;
    }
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

  private picked: 0 | 1 = 0;

  /** Puts two lines before him and waits. The answer is left in `picked`. */
  private *choose(a: string, b: string): Scene {
    let made = false;
    this.st.choice = {
      options: [a, b],
      pick: (i) => {
        this.picked = i;
        made = true;
      },
    };
    yield () => made;
    this.st.choice = null;
  }

  private *writeLog(): Scene {
    const st = this.st;
    const d = this.script;
    const pre = Boolean(d.logPrewritten);
    let body = logText(this.day, pre ? this.choices : {});
    st.controls = 'none';
    void AudioEngine.play('log', -8);
    st.page = {
      kind: 'log',
      heading: `Eilean Mòr Light. Day ${this.day}.`,
      body,
      tail: d.logTail ?? '',
      shown: pre ? body.length : 0,
      tailShown: 0,
      hint: '',
    };
    let pressed = false;
    st.capture = { press: () => (pressed = true) };
    const write = function* (this: Director, from: number): Scene {
      let shown = from;
      let last = st.elapsed;
      pressed = false;
      void this.loopUi('pen', -9);
      while (shown < body.length) {
        shown = pressed ? body.length : Math.min(body.length, shown + (st.elapsed - last) * 38);
        last = st.elapsed;
        st.page = { ...st.page!, body, shown: Math.floor(shown) };
        yield 0;
      }
      this.endLoop('pen', 0.1);
    }.bind(this);
    if (d.logPrewritten) {
      st.weather.hush = 1;
      st.dread = 0.6;
      yield 4.5;
      st.page = { ...st.page, hint: 'Close the book' };
    } else {
      yield 0.3;
      yield* write(0);
      if (d.choice) {
        yield 0.3;
        const n = body.length;
        st.capture = null;
        yield* this.choose(...d.choice.options);
        this.choices[this.day] = this.picked;
        st.capture = { press: () => (pressed = true) };
        body = logText(this.day, this.choices);
        yield* write(n);
      }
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
    const diary = diaryText(this.day, this.choices);
    st.page = { kind: 'diary', heading: `Day ${this.day}`, body: diary, tail: '', shown: 0, tailShown: 0, hint: '' };
    let pressed = false;
    st.capture = { press: () => (pressed = true) };
    void this.loopUi('pen', -20);
    let shown = 0;
    let last = st.elapsed;
    while (shown < diary.length && !pressed) {
      shown += (st.elapsed - last) * 52;
      last = st.elapsed;
      st.page = { ...st.page!, shown: Math.min(diary.length, Math.floor(shown)) };
      yield 0;
    }
    this.endLoop('pen', 0.1);
    st.page = { ...st.page!, shown: diary.length, hint: 'Sleep' };
    pressed = false;
    yield () => pressed;
    st.capture = null;
    st.page = null;
    yield 0.6;
    if (NIGHTS.has(this.day)) {
      yield* this.nightOf(this.day);
      return;
    }
    if (this.day === 1) yield* this.windingInTheNight();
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
    st.objectiveAt = '';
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
    this.direct(TASK_TITLES.relight, TASK_PLACES.relight, this.W(V(0, TOP + 1.5, 0)));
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

  /** The light comes back and with it the weather. */
  private relit(): void {
    const st = this.st;
    this.scenes.stop('main');
    st.weather.hush = 0;
    st.dread = 0.12;
    this.mayReturnToBed = true;
    this.direct('Go back to bed', '', this.W(V(-0.83, 0.8, -4.95)));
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
    this.direct(TASK_TITLES.investigate, '', this.W(V(0, TOP + 1.2, 0)));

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
    this.direct('Go back to bed', '', this.W(V(-0.83, 0.8, -4.95)));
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

    this.unread = false;
    this.stalled = false;
    this.printFound = false;
    this.behindHim = null;
    if (d > 1 && d !== 4) lh.setClockworkSpinning(true);
    if (d === 1) this.scenes.run(this.dayOne(), 'beat');
    if (d === 2 && !done.includes('oil')) this.scenes.run(this.twoStrokes(), 'beat');
    if (d === 2 && lit && !done.includes('watch')) this.scenes.run(this.lightOnTheLanding(), 'beat');
    if (d === 5 && lit && !done.includes('watch')) this.scenes.run(this.worksStop(), 'beat');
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
    if (this.day === 2 && t === 'light') this.scenes.run(this.lightOnTheLanding(), 'beat');
    if (this.day === 5 && t === 'light') this.scenes.run(this.worksStop(), 'beat');
  }

  /** In the middle of his view, whatever may stand between: for things too large or too far to be hidden by a rail. */
  private faces(p: THREE.Vector3, deg: number): boolean {
    const d = p.clone().sub(this.eye()).normalize();
    return this.st.player.camera.getWorldDirection(V(0, 0, 0)).dot(d) > Math.cos((deg * Math.PI) / 180);
  }

  private onGallery(): boolean {
    const l = this.local();
    return l.y > TOP - 0.6 && Math.hypot(l.x, l.z) > Lighthouse.LANTERN_R + 0.1;
  }

  private spiral(from: number, to: number): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    const s = to > from ? 15 : -15;
    for (let t = from; s > 0 ? t < to : t > to; t += s) out.push(this.W(polar(Lighthouse.stairAngle(t), 2.24, Math.min(TOP, Lighthouse.stairY(t)))));
    out.push(this.W(polar(Lighthouse.stairAngle(to), 2.24, Math.min(TOP, Lighthouse.stairY(to)))));
    return out;
  }

  private speaking = false;

  /** Says a line as soon as the last one is out of his mouth. */
  private *sayNext(id: VoiceId): Scene {
    yield () => !this.speaking;
    this.speaking = true;
    yield* this.say(id, 'Martin', () => this.martin.eyeWorld());
    this.speaking = false;
  }

  /**
   * Martin walks a path. With `waits` he goes at the player's pace and stops for him; without, he simply goes.
   * `at` runs as he sets off from a point of the path.
   */
  private *walkMartin(path: THREE.Vector3[], waits: boolean, at: Record<number, () => void> = {}, until?: () => boolean): Scene {
    const st = this.st;
    const m = this.martin;
    let v = 0;
    let stepT = 0;
    let last = st.elapsed;
    let i = 0;
    at[0]?.();
    while (i < path.length - 1) {
      const dt = st.elapsed - last;
      last = st.elapsed;
      const d = this.distTo(m.root.position);
      const want = !waits ? 1.75 : d < 2.4 ? 3.5 : d < 4.2 ? 2.7 : d < 6.5 ? 1.7 : 0;
      v += (want - v) * Math.min(1, dt * 3.5);
      m.walking = v > 0.25;
      m.pace = 0.6 + v * 0.3;
      const to = path[i + 1];
      const dir = to.clone().sub(m.root.position);
      const len = dir.length();
      const go = v * dt;
      if (len <= go + 0.02) {
        m.root.position.copy(to);
        i += 1;
        at[i]?.();
      } else m.root.position.addScaledVector(dir, go / len);
      const yaw = Math.atan2(dir.x, dir.z);
      const dy = Math.atan2(Math.sin(yaw - m.root.rotation.y), Math.cos(yaw - m.root.rotation.y));
      m.root.rotation.y += dy * Math.min(1, dt * 6);
      if (this.speaking || !m.walking) m.lookToward(this.eye());
      else m.lookAhead();
      stepT += dt * (0.4 + v * 0.38);
      if (stepT > 0.62 && m.walking) {
        stepT = 0;
        const l = st.lighthouse.group.worldToLocal(m.root.position.clone());
        const inside = Math.hypot(l.x, l.z) < Lighthouse.R_IN + 0.2;
        this.sfx(inside ? `step_stone${1 + (i % 3)}` : `step_wood${1 + (i % 2)}`, m.root.position, -9, 24);
      }
      if (until?.()) break;
      yield 0;
    }
    m.walking = false;
  }

  /**
   * The first day. Martin walks him up and shows him the work: he wipes, winds, chalks and lights with his own
   * hands, once, with somebody beside him. Everything that goes wrong afterwards goes wrong with one of these.
   */
  private *dayOne(): Scene {
    const st = this.st;
    const lh = st.lighthouse;
    const m = this.martin;
    const post = this.W(polar(-80, 2.16, TOP + 0.004));
    const attend = () => {
      if (m.walking) return;
      const p = this.eye();
      const a = Math.atan2(p.x - m.root.position.x, p.z - m.root.position.z) - m.root.rotation.y;
      const dy = Math.atan2(Math.sin(a), Math.cos(a));
      m.root.rotation.y += dy * 0.035;
      m.lookToward(p);
    };
    if (!this.done.has('martin')) {
      const w = st.island.walkPoints();
      const start = w[0].clone().lerp(w[1], 0.45);
      this.mooredBoat(true);
      m.place(start, st.player.position);
      this.lead = () => m.eyeWorld().add(V(0, 0.42, 0));
      yield () => st.controls === 'free';
      yield 0.9;
      const door = this.W(V(0, FLOOR, 5.0));
      const path = [start, ...w.slice(1), door, this.W(V(0, FLOOR, 3.6)), this.W(V(-0.1, FLOOR, 2.6)), ...this.spiral(2, STAIR_END), post];
      const n = w.length; // index of `door` in the path
      const say = (id: VoiceId) => () => this.scenes.run(this.sayNext(id));
      yield* this.walkMartin(path, true, {
        0: say('d1_1'),
        2: say('d1_2'),
        [n - 1]: say('d1_3'),
        [n]: () => lh.entranceDoor.setOpen(true, true),
        [n + 5]: say('d1_4'),
      });
      this.scenes.run(this.keepDoing(attend), 'martinHead');
      yield () => this.local().y > TOP - 0.5;
      this.finish('martin');
      yield () => !this.speaking;
    } else if (!this.done.has('light')) {
      m.place(post, this.W(V(0, TOP, 0)));
      this.scenes.run(this.keepDoing(attend), 'martinHead');
    }

    if (!this.done.has('lens')) {
      this.scenes.run(this.sayNext('d1_5'));
      yield () => this.done.has('lens');
      yield 0.3;
      yield* this.sayNext('d1_6');
    }
    if (!this.done.has('clock')) {
      if (!this.scenes.isRunning('main')) this.scenes.run(this.sayNext('d1_7'));
      yield () => this.done.has('clock');
    }
    if (!this.done.has('light')) {
      yield () => st.controls === 'free';
      this.scenes.run(this.sayNext('d1_10'));
      yield () => this.done.has('light');
      this.direct('', '', null);
      yield 1.2;
      yield* this.sayNext('d1_11');
      yield* this.sayNext('d1_12');
      this.scenes.run(this.sayNext('d1_13'));
      yield 2.2;
      this.refreshObjective();
      this.scenes.stop('martinHead');
      m.lookAhead();
      yield* this.walkMartin([m.root.position.clone(), ...this.spiral(STAIR_END, 300)], false, {}, () => {
        const y = lh.group.worldToLocal(m.root.position.clone()).y;
        return (y < TOP - 2.4 && !this.seesFigure(m, 60, 12)) || this.onGallery();
      });
      m.hide();
    }
    if (!this.done.has('watch')) {
      m.hide();
      this.scenes.stop('boat');
      st.setMood('night', 70);
      const t0 = st.elapsed;
      yield () => this.onGallery() || st.elapsed - t0 > 40;
      this.scenes.run(this.boatLeaves(), 'leaving');
      this.sight = true;
      this.lead = () => this.boat.position.clone();
      const t1 = st.elapsed;
      let held = 0;
      let last = st.elapsed;
      yield () => {
        const dt = st.elapsed - last;
        last = st.elapsed;
        if (this.onGallery() && this.faces(this.boat.position, 24)) held += dt;
        return held > 3 || st.elapsed - t1 > 34;
      };
      if (held > 3) this.think('He is still looking back.', 3);
      yield 4;
      this.finish('watch');
    }
  }

  /**
   * The first night. He lies and listens to the clock he wound. It runs down and stops, and the light stops with it,
   * laid across his wall; and then somebody winds it, exactly as he did.
   */
  private *windingInTheNight(): Scene {
    const st = this.st;
    const lh = st.lighthouse;
    st.controls = 'none';
    st.fade(1, 0);
    st.setMood('night', 0);
    st.setWeather(0.7, 0.05, 0.12);
    lh.setLamp(true);
    lh.setClockworkSpinning(true);
    lh.bedroomDoor.setOpen(true, false);
    lh.setSconces(0.35);
    st.lantern = 'off';
    st.objective = '';
    st.objectiveAt = '';
    st.weather.hush = 0.55;
    this.tickLoud = 0.6;
    st.teleport(this.W(V(0.1, 0.1, -4.9)), st.island.towerYaw() + Math.PI, 0.1);
    st.player.eye = this.W(V(-0.72, 0.98, -5.45));
    st.player.yaw = st.island.towerYaw() + Math.PI - 0.75;
    st.player.setPitch(0.08);
    yield 1.4;
    st.eyelids = 1;
    st.fade(0, 0.3);
    this.scenes.run(this.wake(), 'wake');
    st.controls = 'look';
    yield 6.5;
    const t0 = st.elapsed;
    yield () => lh.sweepLevel() > 0.75 || st.elapsed - t0 > 9;
    // It drags, and stops
    this.tickLoud = 1;
    for (const r of [0.72, 0.5, 0.34]) {
      this.tickRate = r;
      yield 0.9 / r;
    }
    lh.setClockworkSpinning(false);
    st.weather.hush = 1;
    yield 4.6;
    st.dread = 0.35;
    yield* this.windingAbove(4);
    lh.setClockworkSpinning(true);
    this.tickRate = 1;
    yield 4.4;
    yield* this.closeEyes();
    this.tickLoud = 0;
    st.dread = 0;
    yield 1.5;
  }

  /** Somebody at the crank, a floor or a tower away. */
  private *windingAbove(turns: number, db = 5): Scene {
    const at = this.W(V(-1.13, TOP + 0.8, 0.9));
    for (let t = 0; t < turns; t++) {
      for (let i = 0; i < 8; i++) {
        this.sfx('ratchet', at, db, 80, 11);
        this.st.lighthouse.turnLens(0.02);
        yield 0.115 + 0.03 * Math.sin((i / 8) * Math.PI);
      }
      yield 0.34;
    }
    this.sfx('wind_clack', at, db + 3, 80, 11);
    yield 0.5;
  }

  /** Day two. One stroke for every winding; he wound it once. */
  private *twoStrokes(): Scene {
    this.unread = true;
    const slate = this.W(V(-1.13, TOP + 1.16, 0.65));
    yield () => this.local().y > TOP - 0.7;
    this.st.weather.hush = 0.35;
    this.direct('Look at the slate', 'On top of the clockwork', slate);
  }

  private *readSlate(): Scene {
    const st = this.st;
    yield* this.hands.go('slate', 0.9);
    st.weather.hush = 0.8;
    yield 1.5;
    this.think('Two.', 2);
    yield 2.4;
    st.dread = 0.35;
    this.think('I made one.', 2.6);
    yield 2.9;
    this.unread = false;
    this.refreshObjective();
    yield* this.hands.done();
    st.weather.hush = 0;
    st.dread = 0.05;
  }

  /**
   * Day two, the gale. A lantern is burning on the landing. He may go down to it, and then he has left the lamp;
   * or he may stay, and then it comes up to him.
   */
  private *lightOnTheLanding(): Scene {
    const st = this.st;
    const lh = st.lighthouse;
    const w = st.island.walkPoints();
    const spot = w[0].clone().lerp(w[1], 0.1);
    const lamp = this.W(V(0, TOP + 1.5, 0));
    st.setMood('night', 45);
    st.setWeather(0.55, 0.6, 0.85);
    yield () => st.controls === 'free';
    this.props.setStray(spot, 3.8);
    this.sight = true;
    this.lead = () => (this.onGallery() ? spot.clone().add(V(0, 0.4, 0)) : this.W(polar(-8, 3.5, TOP + 1.2)));
    const shine = V(0, 0, 0);
    const t0 = st.elapsed;
    yield () => (this.onGallery() && this.faces(this.props.stray.group.getWorldPosition(shine), 22)) || st.elapsed - t0 > 60;
    yield 1.6;
    this.think('There is a light on the landing.', 3);
    yield 3.6;
    this.think('No boat could land in this.', 3);
    yield 2.2;
    this.direct('Go down to the light on the landing, or stay by the lamp', 'Your choice', spot.clone().add(V(0, 0.4, 0)));

    let taken = false;
    this.station({
      id: 'stray',
      pos: spot.clone().add(V(0, 0.2, 0)),
      size: V(0.9, 0.9, 0.9),
      world: true,
      prompt: () => (!taken && this.props.stray.group.visible ? 'Pick up the lantern' : null),
      press: () => (taken = true),
    });
    let aloft = 0;
    let last = st.elapsed;
    yield () => {
      const dt = st.elapsed - last;
      last = st.elapsed;
      const h = this.local().y;
      aloft = h > TOP - 1 ? aloft + dt : h < 2 ? 0 : aloft;
      this.props.setStray(spot, THREE.MathUtils.clamp((this.distTo(spot) - 3) * 0.11, 0, 3.8));
      return taken || aloft > 16;
    };

    if (taken) {
      this.props.setStray(null);
      void AudioEngine.play('rag', -6);
      this.think('It is one of ours.', 2.8);
      yield 2.6;
      st.weather.hush = 0.75;
      yield 1.1;
      this.sfx('lamp_out', this.W(V(0, TOP, 0)), 9, 120, 24);
      lh.setLamp(false, 0.5);
      lh.setClockworkSpinning(false);
      st.dread = 0.5;
      this.relighting = true;
      this.direct(TASK_TITLES.relight, TASK_PLACES.relight, lamp);
      lh.setSconces(0);
      yield 2;
      st.weather.hush = 0.15;
      // Half way up the stair he can hear that there is no need to hurry
      yield () => lh.isIndoors(st.player.position) && this.local().y > 5;
      st.weather.hush = 1;
      st.dread = 0.7;
      yield* this.windingAbove(4, 6);
      this.props.setTally(this.stroke, 3);
      lh.setClockworkSpinning(true);
      yield () => !this.relighting;
    } else {
      // It has got tired of waiting. From the rail he can see the whole walk, if he leans out over it.
      this.props.setStray(null);
      yield 1.4;
      this.think('It has gone from the landing.', 2.6);
      yield 1.2;
      let leaning = false;
      const rail = polar(-8, 3.75, TOP + 1.1);
      this.station({
        id: 'rail',
        pos: rail,
        size: V(1.1, 1.2, 1.1),
        prompt: () => (leaning ? null : 'Lean over the rail'),
        press: () => (leaning = true),
      });
      this.direct('Look over the rail', 'Outside the lamp room', this.W(rail));
      const waiting = st.elapsed;
      yield () => leaning || st.elapsed - waiting > 25;
      if (leaning) yield* this.lampOnTheStair(w);
      leaning = true;
      this.props.setStray(null);
      this.direct('', '', null);
      yield 1.6;
      st.weather.hush = 0.85;
      this.sfx('door_close', lh.entranceDoor.worldCentre(), 6, 60, 10);
      st.dread = 0.55;
      yield 4;
      this.sfx('lamp_out', lamp, 2, 40, 6);
      lh.setLamp(false, 0.5);
      lh.setClockworkSpinning(false);
      st.weather.hush = 1;
      this.relighting = true;
      this.direct(TASK_TITLES.relight, TASK_PLACES.relight, lamp);
      this.behindHim = () => this.visitor();
      yield () => !this.relighting;
    }
    this.finish('watch');
    st.weather.hush = 0.3;
    st.dread = 0.25;
    lh.setSconces(1);
    yield 12;
    st.weather.hush = 0;
    st.dread = 0.05;
  }

  /** He hangs out over the rail, and it comes up toward him from bend to bend. */
  private *lampOnTheStair(w: THREE.Vector3[]): Scene {
    const st = this.st;
    const over = { eye: polar(-6, 4.42, TOP + 1.5), look: V(0.6, -3, 11.5), fov: 46 };
    yield* this.hands.go(over, 1.5);
    st.player.sway = 1;
    st.weather.hush = 0.5;
    st.dread = 0.3;
    const stops = [w[1], w[1].clone().lerp(w[2], 0.75), w[3], w[4], w[4].clone().lerp(w[5], 0.6), w[5].clone().lerp(w[6], 0.5), w[6], w[7], this.W(V(0.1, FLOOR, 5.4))];
    const feet = new THREE.Object3D();
    st.scene.add(feet);
    for (const [i, p] of stops.entries()) {
      // Seen only when it stands still
      this.props.setStray(p, 2.6 - i * 0.12);
      feet.position.copy(p).add(V(0, 0.5, 0));
      st.player.lendLight(feet, 0, 9);
      yield i === stops.length - 1 ? 1.9 : 1.15;
      this.props.setStray(null);
      st.player.lendLight(null);
      yield 0.5;
    }
    feet.removeFromParent();
    yield 0.5;
    this.think('It is at the door.', 2.6);
    yield* this.hands.done();
  }

  /** While he is busy with the match: the clock is wound, a stroke is chalked and a lantern set down. */
  private *visitor(): Scene {
    yield 0.7;
    yield* this.windingAbove(3, -4);
    this.props.setTally(this.stroke, 3);
    this.st.lighthouse.setClockworkSpinning(true);
    this.props.setStray(this.W(polar(-52, 2.1, TOP + 0.004)));
    this.sfx('set_down', this.W(polar(-52, 2.1, TOP)), -10);
  }

  /** Day three. A ship is coming, and the clock runs down. */
  private *worksStop(): Scene {
    const st = this.st;
    const lh = st.lighthouse;
    st.setMood('night', 45);
    st.setWeather(0.8, 0, 0.12);
    yield () => st.controls === 'free';
    yield 4;
    for (const r of [0.75, 0.5, 0.33]) {
      this.tickRate = r;
      yield 0.9 / r;
    }
    lh.setClockworkSpinning(false);
    lh.setWound(0);
    this.tickRate = 1;
    st.weather.hush = 0.5;
    this.props.shipLamps.visible = true;
    this.placeShip(0);
    yield 1.4;
    void AudioEngine.play('horn', -15);
    this.hear("[A steamer's horn]", 2.6);
    this.stalled = true;
    this.refreshObjective();
  }

  /** The steamer, on her way across the window in front of the clockwork. */
  private placeShip(k: number): void {
    const a = ((-44 + 50 * k) * Math.PI) / 180;
    const s = this.props.shipLamps;
    s.position.set(-1.05 + Math.sin(a) * 88, TOP - 4 + Math.sin(this.st.elapsed * 0.7) * 0.25, 1.98 - Math.cos(a) * 88);
    s.lookAt(this.eye());
  }

  /**
   * He turns the lens by hand until she is past. He cannot stop, and he cannot look round; and somebody comes up
   * the stair, and sits down.
   */
  private *steamerNight(): Scene {
    const st = this.st;
    const lh = st.lighthouse;
    this.stalled = false;
    this.direct('', '', null);
    st.player.position.copy(this.W(polar(-30, 2.08, TOP + 0.02)));
    yield* this.hands.go('lookout');
    let k = 0;
    let idle = 0;
    let warned = 0;
    let stair = 0;
    let next = 0;
    let stage = 0;
    const SECONDS = 27;
    const behind = this.W(polar(4, 1.7, TOP + 0.3));
    yield* this.hands.crank('Keep turning. Do not stop until she is past', (step, _total, dt) => {
      const speed = step / dt;
      lh.turnLens(step * 0.17);
      idle = speed > 0.9 ? 0 : idle + dt;
      if (idle < 0.7) k += dt / SECONDS;
      else if (idle > 1.6 && st.elapsed > warned) {
        warned = st.elapsed + 4.5;
        void AudioEngine.play('horn', -9);
        this.think('Keep her turning.', 2.4);
      }
      this.placeShip(k);
      // Every step of it, from the bottom
      if (k > 0.2 && stage === 0) {
        stage = 1;
        st.weather.hush = 0.8;
        this.hear('[Steps, on the stair below]', 3);
      }
      if (stage === 1) {
        next -= dt;
        if (next <= 0) {
          next = 0.52;
          stair += 74;
          this.sfx(`step_stone${1 + (Math.round(stair) % 3)}`, this.W(polar(Lighthouse.stairAngle(stair), 2.2, Lighthouse.stairY(stair))), 5 + stair / 180, 60, 6);
        }
        st.dread = Math.min(0.45, 0.1 + stair / 2600);
        if (stair >= 1080) {
          stage = 2;
          next = 1.1;
        }
      } else if (stage === 2) {
        next -= dt;
        if (next <= 0) {
          stage = 3;
          next = 1.8;
          this.sfx('set_down', behind, 4, 16, 2);
          lh.setChair('lamp_room');
          st.dread = 0.6;
          st.weather.hush = 1;
        }
      } else if (stage === 3) {
        next -= dt;
        if (next <= 0) {
          stage = 4;
          next = 2.6;
          this.sfx('creak2', behind, 0, 16, 2);
          this.hear('[A chair, taking a weight]', 3);
        }
      } else if (stage === 4) {
        next -= dt;
        if (next <= 0) {
          stage = 5;
          this.sfx('breath', behind.clone().add(V(0, 0.9, 0)), 2, 12, 1.4);
        }
      }
      return k >= 1 && stage >= 5;
    });
    void AudioEngine.play('horn', -17);
    this.think('She is past.', 2.8);
    lh.setClockworkSpinning(true);
    lh.setWound(0.96);
    yield 2.2;
    this.props.shipLamps.visible = false;
    this.finish('watch');
    yield* this.hands.done();
    st.dread = 0.4;
    st.weather.hush = 0.6;
    yield 9;
    st.weather.hush = 0;
    st.dread = 0.05;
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
  }

  private *martinTalks(d: 4 | 7): Scene {
    const st = this.st;
    const m = this.martin;
    const mouth = () => m.eyeWorld();
    m.faceTo(st.player.position);
    const lines: VoiceId[] = d === 7 ? ['d7_1', 'd7_2', 'd7_3', 'd7_4', 'd7_5'] : ['d4_1', 'd4_2', 'd4_3', 'd4_4', 'd4_5'];
    for (const id of lines) {
      yield* this.say(id, 'Martin', mouth);
      // The lamp was out for half an hour on the second night, and a light that goes out is seen from every ship
      if (id !== 'd4_3') continue;
      yield* this.say('d4_6', 'Martin', mouth);
      yield* this.choose('The wind took it.', 'There was a lantern on the landing.');
      yield 0.6;
      yield* this.say(this.picked ? 'd4_8' : 'd4_7', 'Martin', mouth);
    }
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
    this.storeSpot = place;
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

  private warmRoom(): void {
    const pl = this.st.player;
    const level = this.st.lighthouse.lampLevel;
    const up = level > 0.01 && !pl.eye && this.st.controls === 'free' && this.local().y > TOP - 0.6;
    // Kept through his work at the clock and the slate; a match in his hand takes it over
    const keep = this.glowing && level > 0.01 && this.st.work?.gesture !== 'swipe' && this.local().y > TOP - 0.6;
    if ((up || keep) && !pl.lanternOn()) {
      pl.lendLight(this.glow, 0, 7 * level);
      this.glowing = true;
    } else if (this.glowing) {
      pl.lendLight(null);
      this.glowing = false;
    }
  }

  private tickT = 0;
  /** 0 as heard about the tower; 1 as heard by a man lying awake. */
  private tickLoud = 0;

  /** The clock can be heard as long as it runs. That is how he will know when it does not. */
  private tickTock(dt: number): void {
    if (!this.st.lighthouse.clockRunning) {
      this.tickT = 0.3;
      return;
    }
    this.tickT -= dt * this.tickRate;
    if (this.tickT > 0) return;
    this.tickT += 0.9;
    const at = this.W(V(-1.13, TOP + 0.8, 0.8));
    if (this.tickLoud) this.sfx('tick', at, 4 * this.tickLoud, 80, 11);
    else this.sfx('tick', at, -7, 15, 2.2);
  }

  private hushVoices(): void {
    for (const v of this.voices) v.snd.stop(0.4);
    this.voices = [];
  }

  private inTheDark = 0;

  /** Down in the store there is nothing to see by, and he says so. */
  private feelForTheLantern(dt: number): void {
    const l = this.local();
    const blind = this.st.controls === 'free' && l.y < -2.4 && l.z < -4.6 && !this.st.player.lanternOn();
    this.inTheDark = blind ? this.inTheDark + dt : Math.min(this.inTheDark, 0);
    if (this.inTheDark < 0.8) return;
    this.inTheDark = -14;
    this.think(THOUGHTS.dark, 2.8);
  }

  public update(dt: number): void {
    this.scenes.update(dt);
    this.martin.update(dt);
    this.other.update(dt);
    this.props.update(dt, this.st.elapsed);
    this.hands.update(dt);
    this.under.update(dt);
    this.murmur();
    this.tickTock(dt);
    this.feelForTheLantern(dt);
    this.warmRoom();
    this.st.island.setBoat(this.boat.visible ? this.boat.matrixWorld : null);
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
    this.under.dispose();
    this.scenes.clear();
    this.hushVoices();
    this.clearStations();
  }
}
