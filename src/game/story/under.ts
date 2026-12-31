import * as THREE from 'three';
import { AudioEngine, type PlayingSound } from '../audio';
import { ColdAir } from './coldAir';
import { storeOpen } from '../storePlan';
import type { CoatAt } from '../storeRoom';
import { Below, ArchDoor } from '../tunnel';
import { FIRST_TALK, NO_MORE, PASSED_BACK, PASSED_BY } from './belowScript';
import { FLAME_DROP, StormLantern } from '../lantern';
import type { Handwork } from './handwork';
import type { Scene, SceneRunner } from './runner';
import type { TaskId } from './script';
import { Sitter } from './sitter';
import type { BelowProgress, Stage } from './stage';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const { smoothstep, lerp, clamp } = THREE.MathUtils;

/** What the director lends to what happens under the store. */
export interface Teller {
  readonly scenes: SceneRunner;
  readonly hands: Handwork;
  day(): number;
  night(): boolean;
  isOpen(t: TaskId): boolean;
  finish(t: TaskId): void;
  save(): void;
  think(text: string, seconds?: number): void;
  /** What to do next, when it is on nobody's list; an empty text clears the screen. */
  direct(text: string, at: string, lead: THREE.Vector3 | null): void;
  refresh(): void;
  station(o: { id: string; pos: THREE.Vector3; size: THREE.Vector3; prompt: () => string | null; press?: () => void }): THREE.Object3D;
  prints(path: THREE.Vector3[], stride?: number): void;
}

export const NOTHING_YET: BelowProgress = { casks: 0, found: false, met: false, said: [], sawOpen: false, seen: [] };

/** The first morning the door is found standing open. */
const FIRST_OPEN = 4;

const COAT_SAID: Record<CoatAt, string> = {
  peg: 'A coat. Only a coat.',
  vault: 'That hung behind the door.',
  gallery: 'It is wet through. It has not rained in here.',
};

/**
 * The door behind the casks and everything past it. The rules down here: nothing jumps, nothing is ever heard that
 * is not there, the camera is always his, and nothing is sudden: the sea grows as he goes down to it, and then, over
 * a few steps, it is not there any more, and something larger and emptier is.
 */
export class Under {
  public known: BelowProgress = { ...NOTHING_YET, said: [], seen: [] };
  private readonly sitter = new Sitter();
  /** His own, stood on the floor while he needs both hands. */
  private readonly stood = new StormLantern();
  private sea: PlayingSound | null = null;
  private seaAsked = false;
  private breath: PlayingSound | null = null;
  private breathing = false;
  private inside = false;
  private hollow: PlayingSound | null = null;
  private hollowAsked = false;
  private hollowDb = -60;
  private bail = 5;
  private drip = 14;
  private far = 22;
  /** 0 breathing freely, 1 not at all. */
  private held = 0;
  private wasNear = false;
  private asides = 0;
  private toldEnough = false;
  private busy = false;
  private readonly air = new ColdAir();
  /** He has shut it behind him, and means to bolt it. */
  private leaving = false;

  constructor(
    private readonly st: Stage,
    private readonly d: Teller,
  ) {
    this.below.hold(this.sitter.root);
    st.lighthouse.group.add(this.stood.group);
    st.scene.add(this.air.root);
    this.stood.group.position.set(-3.55, -2.98, -8.5);
    this.stood.group.visible = false;
    // Placed at once, though not to be seen: its grain is fixed to it while it sits where it will sit
    this.sitter.place(Below.SEAT, -Math.PI / 2);
  }

  private get below(): Below {
    return this.st.lighthouse.below;
  }

  private W(p: THREE.Vector3): THREE.Vector3 {
    return this.st.lighthouse.group.localToWorld(p.clone());
  }

  private me(): THREE.Vector3 {
    return this.st.lighthouse.group.worldToLocal(this.st.player.position.clone());
  }

  private at(p: THREE.Vector3, name: string, db: number, ref = 2.5): void {
    void AudioEngine.playAt(name, this.W(p), db, 40, ref);
  }

  public loose(): THREE.Object3D[] {
    return this.sitter.loose();
  }

  /** He is past the last arch, or on the stair to it: no marks on the screen, no list. */
  public get away(): boolean {
    return Below.contains(this.me());
  }

  // ------------------------------------------------------------------- the day

  /** Puts the store as he will find it, and everything in it that can be touched. */
  public setUp(done: ReadonlySet<TaskId>): void {
    const day = this.d.day();
    const k = this.known;
    // Whatever day he starts on, the days before it have happened
    if (day > 3) {
      k.casks = 3;
      k.found = true;
      k.met = true;
    } else if (day < 3) this.known = { ...NOTHING_YET, said: [], seen: k.seen.filter((s) => s.startsWith('coat')) };
    else if (done.has('store')) k.casks = 3;
    if (day === 3) {
      k.met = done.has('below');
      if (k.met) {
        k.casks = 3;
        k.found = true;
      }
    }

    this.surface(true);
    this.stood.group.visible = false;
    this.busy = false;
    this.leaving = false;
    this.toldEnough = false;
    this.wasNear = false;
    this.asides = 0;
    const b = this.below;
    b.setCleared(this.known.found);
    if (!this.known.found) for (let i = 0; i < 3; i++) b.setCask(i, this.caskMoved(i) ? 1 : 0);
    if (this.known.found) {
      if (day === 3) {
        b.door.set(done.has('below') ? 'bolted' : 'shut');
      } else b.door.set('open');
    }
    b.oneMore(day > 3);
    this.st.lighthouse.store.hangCoat(this.coat());
    b.setWet(day === 3 && !done.has('below'));
    // On the night they met it is where it was; after that there is only the place
    if (day <= 3) this.sitter.place(Below.SEAT, -Math.PI / 2);
    else this.sitter.hide();
    if (day >= FIRST_OPEN && !this.d.night()) this.leavePrints(day);
    this.stations();
  }

  private coat(): CoatAt {
    const day = this.d.day();
    return day <= 3 ? 'peg' : day <= 5 ? 'vault' : 'gallery';
  }

  /** An oilskin on a peg behind the door. He sees it when he turns to go. It is not always on the peg. */
  private seeTheCoat(p: THREE.Vector3): void {
    if (p.y > -2.6 || this.busy || !this.st.player.lanternOn() || this.d.scenes.isRunning('coat')) return;
    const where = this.coat();
    if (this.known.seen.includes(`coat_${where}`)) return;
    const at = this.st.lighthouse.store.coatAt();
    const eye = this.st.lighthouse.group.worldToLocal(this.st.player.head.position.clone());
    if (eye.distanceTo(at) > 4.6 || !storeOpen(eye, at)) return;
    const to = this.W(at).sub(this.st.player.head.position).normalize();
    if (to.dot(this.st.player.camera.getWorldDirection(V(0, 0, 0))) < 0.88) return;
    this.note(`coat_${where}`);
    this.d.scenes.run(this.later(1.1, () => this.d.think(COAT_SAID[where], 3.4)), 'coat');
  }

  /** The top one is lifted down first, then the two that stand on the floor. */
  private readonly order = [2, 0, 1];

  private caskMoved(i: number): boolean {
    return this.order.indexOf(i) < this.known.casks;
  }

  /** Bare feet, wet, coming out of the door. Each morning they have come a little further. */
  private leavePrints(day: number): void {
    const y = -3.4;
    const path = [V(-4.3, y, -7.85), V(-2.7, y, -8.5), V(-1.9, y, -9.6), V(0.4, y, -9.78), V(3.1, y, -9.75), V(3.42, y, -8.9), V(3.7, y, -7.6), V(4.3, y, -6.4), V(4.3, y, -4.9)];
    this.d.prints(path, 0.72);
    if (day > FIRST_OPEN) this.d.prints([V(3.9, 0, 0.1), V(2.3, 0, 0), V(0.4, 0, -0.5), V(0.1, 0, -2.35)], 0.72);
  }

  private stations(): void {
    const d = this.d;
    const b = this.below;
    for (let i = 0; i < 3; i++) {
      const p = Below.CASK_FROM[i];
      d.station({
        id: `cask_${i}`,
        pos: V(2.7 + p.x, -3.4 + p.y, -8 + p.z),
        size: V(0.75, 0.95, 0.75),
        prompt: () => {
          if (!d.isOpen('store') || this.d.day() !== 3 || this.busy || this.order[this.known.casks] !== i) return null;
          return i === 2 ? 'Lift the cask down' : 'Roll the cask away';
        },
        press: () => d.scenes.run(this.moveCask(i), 'main'),
      });
    }
    d.station({
      id: 'dry_wall',
      pos: Below.DOOR_AT.clone().add(V(0.15, 0, 0)),
      size: V(0.5, 2.2, 1.5),
      prompt: () => (d.isOpen('below') && !this.known.found && !this.busy ? 'Pull at the stones' : null),
      press: () => d.scenes.run(this.takeDownWall(), 'main'),
    });
    const leaf = d.station({
      id: 'arch',
      pos: V(0, 0, 0),
      size: V(0.4, 2.2, ArchDoor.WIDTH),
      prompt: () => {
        if (!this.known.found || this.busy || this.me().x < Below.DOOR_AT.x + 0.15) return null;
        if (b.door.state === 'bolted') return this.d.day() === 3 && !d.isOpen('below') ? null : 'Draw the bolts';
        if (b.door.state === 'shut') return this.leaving ? 'Bolt the door' : 'Open the door';
        return 'Shut the door';
      },
      press: () => d.scenes.run(this.useDoor(), 'arch'),
    });
    leaf.position.set(0, 1.1, ArchDoor.WIDTH / 2);
    b.door.hinge.add(leaf);

    if (!this.sitter.root.visible) return;
    d.station({
      id: 'sitter',
      pos: Below.SEAT.clone().add(V(-0.75, -0.15, 0)),
      size: V(1.1, 2.3, 2.3),
      prompt: () => (this.st.player.lanternOn() && !this.busy && !this.st.talk ? 'Speak' : null),
      press: () => d.scenes.run(this.known.met && this.known.said.length > 0 ? this.saidAlready() : this.firstTalk(), 'main'),
    });
  }

  // ------------------------------------------------------- the casks and the wall

  private *moveCask(i: number): Scene {
    this.busy = true;
    const b = this.below;
    const from = Below.CASK_FROM[i];
    const seconds = i === 2 ? 1.9 : 1.7;
    this.at(V(2.7 + from.x + 0.5, -3, -8 + from.z), i === 2 ? 'set_down' : 'cask', -2);
    if (i === 2) this.d.scenes.run(this.later(0.5, () => this.at(V(-3.6, -3, -7.9), 'cask', -2)), 'rumble');
    const t0 = this.st.elapsed;
    for (;;) {
      const k = Math.min(1, (this.st.elapsed - t0) / seconds);
      b.setCask(i, k);
      if (k >= 1) break;
      yield 0;
    }
    this.known.casks += 1;
    this.busy = false;
    this.d.save();
    if (this.known.casks === 1) this.d.think('The floor is wet here. It is dry everywhere else.', 3.6);
    if (this.known.casks === 2) this.d.think('Salt. That is not rain, that is the sea.', 3.6);
    if (this.known.casks < 3) return;
    this.d.finish('store');
    yield 1.2;
    this.d.think('It comes in under this wall. And this wall faces inland.', 4.4);
  }

  private *later(s: number, f: () => void): Scene {
    yield s;
    f();
  }

  private *takeDownWall(): Scene {
    const b = this.below;
    const hands = this.d.hands;
    this.busy = true;
    this.d.scenes.run(this.later(0.35, () => this.standLantern(true)), 'stood');
    yield* hands.go({ eye: V(-2.95, -1.86, -7.75), look: V(-4.7, -2.42, -7.83), fov: 66 }, 0.7);
    yield* hands.tap('Tap to pull the stones away', V(-4.55, -2.5, -7.7), 'stones2', (n) => {
      if (n === 1) {
        this.at(Below.DOOR_AT, 'stones1', 0);
      } else this.at(Below.DOOR_AT, n % 2 ? 'stones2' : 'stones3', -1);
      if (n === 1) this.d.think('Laid dry. Nobody meant this to be a wall for long.', 3.4);
      return b.pullStones(n);
    });
    this.known.found = true;
    b.door.set('bolted');
    this.d.save();
    yield 1.5;
    this.d.think('A door.', 2.4);
    yield 3.2;
    this.d.think('It is much older than the tower. It is on none of the plans.', 4);
    yield 4.6;
    this.standLantern(false);
    yield* hands.done();
    this.busy = false;
    yield 1.6;
    if (b.door.state === 'bolted') this.d.think('The bolts are on this side.', 3.8);
  }

  private standLantern(on: boolean): void {
    this.stood.group.visible = on;
    this.stood.burn(1, 0, -0.5, 0.12);
    this.st.player.lendLight(on ? this.stood.group : null, 0.02 - FLAME_DROP, 5.2);
  }

  private *useDoor(): Scene {
    const b = this.below;
    this.busy = true;
    const at = Below.DOOR_AT;
    if (b.door.state === 'open') {
      b.door.swing(false, 2.3);
      this.at(at, 'archdoor', -7);
      yield 2.05;
      this.at(at, 'archshut', 0);
      yield 0.3;
      b.door.state = 'shut';
      this.leaving = this.known.met;
    } else if (b.door.state === 'shut' && !this.leaving) {
      b.door.state = 'open';
      b.door.swing(true, 3.5);
      this.at(at, 'archdoor', 1);
      yield 3.6;
      if (this.d.day() === 3) this.d.direct('', '', null);
    } else {
      const back = b.door.state === 'bolted';
      b.door.drawBolts(back);
      this.at(at, back ? 'bolt1' : 'bolt2', -2);
      yield 0.95;
      this.at(at, back ? 'bolt2' : 'bolt1', -2);
      yield 1.1;
      b.door.state = back ? 'shut' : 'bolted';
      this.leaving = false;
      if (!back && this.d.isOpen('below') && this.known.met) {
        yield 0.6;
        this.d.think('Both bolts. I felt them go home.', 3.4);
        this.d.finish('below');
      } else if (!back && this.d.isOpen('below')) this.d.refresh();
    }
    this.busy = false;
  }

  // ------------------------------------------------------------------ the line

  /** Called every frame, whatever else is going on. */
  public update(dt: number): void {
    const st = this.st;
    const p = this.me();
    this.below.show(Below.contains(p));
    const inside = Below.beyond(p, this.inside ? -0.35 : 0.05);
    if (inside !== this.inside) {
      this.inside = inside;
      if (inside) this.d.scenes.run(this.goUnder(), 'line');
      else {
        this.d.scenes.stop('line');
        this.surface(false);
      }
    }
    this.hearTheSea(p, dt);
    this.hearTheHollow(p, dt);
    this.drawAir(p);
    const cold = st.player.lanternShown() && p.y < -1.2 && (Below.contains(p) || st.lighthouse.isUnderground(st.player.position));
    this.air.update(dt, cold, st.player.camera, st.player.lanternLight, st.player.flame, this.held, st.player.draught);
    const eye = st.player.head.position;
    const lit = st.player.lanternOn() ? st.player.flame : 0;
    if (this.inside) this.sitter.update(dt, eye, lit);
    if (!this.inside) {
      this.seeTheCoat(p);
      this.whenHeComesDown(p);
      return;
    }
    this.lookAbout(p);
    this.passing(p, dt);
    this.smallSounds(dt);
  }

  /** The sea goes from him in three or four steps, the top of it first. What stays is the emptiness, and himself. */
  private *goUnder(): Scene {
    const st = this.st;
    AudioEngine.sink(true, 6.5);
    AudioEngine.hearBelow(1, 2.5);
    st.depths = 1;
    st.subtitle(null);
    this.held = 0;
    this.d.direct('', '', null);
    yield 1.6;
    if (!this.breathing) {
      this.breathing = true;
      void AudioEngine.play('breathing', -7, undefined, 'below').then((s) => {
        if (!this.breathing) s?.stop();
        else this.breath = s;
      });
    }
  }

  /** Back among sounds. At once, when the day is being set up. */
  private surface(cut: boolean): void {
    const st = this.st;
    AudioEngine.sink(false, cut ? 0.05 : 2.2);
    st.depths = 0;
    this.breathing = false;
    this.breath?.stop(0.2);
    this.breath = null;
    if (cut) {
      this.hollow?.stop();
      this.hollow = null;
      this.hollowDb = -60;
      this.inside = false;
      st.talk = null;
      st.player.draught.set(0, 0, 0);
      return;
    }
    if (!this.d.isOpen('below')) return;
    if (!this.known.met) {
      this.d.direct('See how far it goes', 'Down the old stair', null);
      return;
    }
    this.d.direct('Shut the door, and bolt it', 'At the head of the old stair', this.W(Below.DOOR_AT));
    this.d.scenes.run(this.count(), 'count');
  }

  /** Thirty-eight down. He counts them going up. */
  private *count(): Scene {
    yield () => this.me().x > Below.DOOR_AT.x - 0.8;
    if (this.known.seen.includes('count')) return;
    this.note('count');
    this.d.think('Thirty-nine. I counted thirty-eight going down.', 3.8);
  }

  /** It begins at the door, no louder than a shell held to the ear, and there is more of it the deeper he goes. */
  private hearTheHollow(p: THREE.Vector3, dt: number): void {
    const past = Below.contains(p);
    const open = this.known.found ? this.below.door.openness : 0;
    const by = p.y < -2.2 ? 1 - smoothstep(p.distanceTo(Below.DOOR_AT), 0.6, 3.2) : 0;
    if (!past && open * by < 0.02) {
      if (this.hollow) {
        this.hollow.stop(1.6);
        this.hollow = null;
        this.hollowDb = -60;
      }
      return;
    }
    if (!this.hollow) {
      if (this.hollowAsked) return;
      this.hollowAsked = true;
      void AudioEngine.play('void', -60, undefined, 'near').then((s) => {
        this.hollow = s;
        this.hollowAsked = false;
      });
      return;
    }
    // Close to the one that sits there even this draws back
    const db = this.inside ? -4 - 6 * this.held : past ? lerp(-13, -6, Below.depth(p)) : -30 + 13 * open * by;
    this.hollowDb += (db - this.hollowDb) * (1 - Math.exp(-(past ? 1.5 : 3) * dt));
    this.hollow.setVolumeDb(this.hollowDb);
  }

  private hearTheSea(p: THREE.Vector3, dt: number): void {
    const door = this.below.door;
    const day = this.d.day();
    const close = p.y < -2.2 && p.x < 6 && p.z < -5.2 && p.x > -20;
    if (!close || this.inside) {
      if (this.sea && !this.inside) {
        this.sea.stop(1.2);
        this.sea = null;
      }
      return;
    }
    if (!this.seaAsked) {
      this.seaAsked = true;
      void AudioEngine.playAt('sea', this.W(Below.DOOR_AT), -60, 200, 3).then((s) => {
        this.sea = s;
        this.seaAsked = false;
      });
    }
    if (!this.sea) return;
    const past = Below.contains(p);
    const depth = Below.depth(p);
    const near = 1 - clamp((p.x - Below.DOOR_AT.x) / 7.5, 0, 1);
    let db: number;
    if (past) db = lerp(-2, 3, depth);
    else if (this.known.found) db = lerp(-13, -3, door.openness) + 3 * near;
    else db = (day >= 3 ? -13 : day === 2 ? -18 : -26) + 9 * near * near + (this.known.casks === 3 ? 4 : 0);
    db += 2.6 * Math.sin(this.st.elapsed * 0.82) * (0.4 + 0.6 * depth);
    this.seaDb += (db - this.seaDb) * (1 - Math.exp(-3 * dt));
    this.sea.setVolumeDb(this.seaDb);
    this.sea.setPosition?.(this.W(past ? V(p.x - 2.2, p.y - 0.6, p.z) : Below.DOOR_AT));
  }

  private seaDb = -40;

  /** Air goes in at that wall. There is no wind in the store, and the flame leans. */
  private drawAir(p: THREE.Vector3): void {
    const a = this.st.player.draught;
    this.st.lighthouse.store.pull = this.d.day() < 2 ? 0 : this.known.found ? 0.15 + 0.85 * this.below.door.openness : 0.55;
    if (this.inside || p.y > -2.2 || p.z > -5.2 || p.x > 1 || this.d.day() < 2) {
      a.set(0, 0, 0);
      return;
    }
    const past = Below.contains(p);
    const to = past ? V(-1, 0, 0) : Below.DOOR_AT.clone().sub(p).setY(0);
    const dist = to.length();
    const open = this.below.door.openness;
    const k = past ? 0.75 : (1 - smoothstep(dist, 1.2, 4.6)) * (this.known.found ? 0.25 + 0.55 * open : 0.5);
    to.normalize().transformDirection(this.st.lighthouse.group.matrixWorld);
    a.copy(to).multiplyScalar(k);
  }

  // ------------------------------------------------------------------ up above

  private note(id: string): void {
    if (this.known.seen.includes(id)) return;
    this.known.seen.push(id);
    this.d.save();
  }

  private once(id: string, when: boolean, text: string, seconds = 3.6): void {
    if (!when || this.known.seen.includes(id) || this.st.controls !== 'free' || this.d.scenes.isRunning('main')) return;
    this.note(id);
    this.d.think(text, seconds);
  }

  private sees(p: THREE.Vector3, deg: number): boolean {
    const d = this.W(p).sub(this.st.player.head.position).normalize();
    return this.st.player.camera.getWorldDirection(V(0, 0, 0)).dot(d) > Math.cos((deg * Math.PI) / 180);
  }

  /** Turned that way, wherever his eyes are: a doorway standing black is seen from the corner of them. */
  private faces(p: THREE.Vector3, deg: number): boolean {
    const d = this.W(p).sub(this.st.player.position);
    const yaw = this.st.player.yaw;
    const along = -Math.sin(yaw) * d.x - Math.cos(yaw) * d.z;
    return along > Math.hypot(d.x, d.z) * Math.cos((deg * Math.PI) / 180);
  }

  private whenHeComesDown(p: THREE.Vector3): void {
    if (this.d.night() || p.y > -2.4 || p.z > -5) return;
    const day = this.d.day();
    const toDoor = p.distanceTo(Below.DOOR_AT);
    const lit = this.st.player.lanternOn();
    if (day === 2) {
      this.once('lean', lit && toDoor < 4.2 && this.faces(Below.DOOR_AT, 60), 'There is no wind down here. The flame leans all the same.', 4);
      this.once('behind', this.known.seen.includes('lean') && toDoor < 3.8 && this.quiet(), 'I can hear the sea through that wall.', 3.6);
    }
    if (day >= FIRST_OPEN && !this.known.sawOpen && lit && toDoor < 5.8 && this.faces(Below.DOOR_AT, 46) && this.st.controls === 'free') {
      this.known.sawOpen = true;
      this.d.save();
      this.d.scenes.run(this.foundOpen(), 'open');
    }
    this.once('stair', Below.depth(p) > 0.45 && Below.contains(p), 'There is no end to these.', 2.8);
  }

  private quiet(): boolean {
    return this.st.elapsed - this.lastSaid > 6;
  }

  private lastSaid = -99;
  /** The director says so whenever a thought goes up. */
  public said(): void {
    this.lastSaid = this.st.elapsed;
  }

  /**
   * He has set the superintendent's crate down in the dark, two steps from the door. He takes up the lantern, and it
   * is for him to look round. If he does not, the leaf stirs in the draught; after that he is let go.
   */
  public *crateDown(): Scene {
    this.d.direct('', '', null);
    yield 0.5;
    this.st.takeLantern();
    yield this.within(5, () => this.known.sawOpen);
    if (!this.known.sawOpen) {
      this.at(Below.DOOR_AT, 'archdoor', -15);
      yield this.within(7, () => this.known.sawOpen);
    }
    yield 0.2;
    yield () => !this.d.scenes.isRunning('open');
    this.d.finish('store');
  }

  private within(seconds: number, f: () => boolean): () => boolean {
    const t0 = this.st.elapsed;
    return () => f() || this.st.elapsed - t0 > seconds;
  }

  private *foundOpen(): Scene {
    const st = this.st;
    st.weather.hush = 0.7;
    yield 1.3;
    this.d.think('I bolted that door.', 3.4);
    yield 5.4;
    this.d.think('Top and bottom. From this side.', 3.6);
    yield 6;
    st.weather.hush = 0;
  }

  // ---------------------------------------------------------------- down below

  private lookAbout(p: THREE.Vector3): void {
    const lit = this.st.player.lanternOn();
    if (!lit || !this.quiet()) return;
    const by = (at: THREE.Vector3, r: number, deg: number) => p.distanceTo(at) < r && this.sees(at, deg);
    this.once('cords', p.x < -19.4 && p.x > -22.5, 'Roots, all along the walls. They go the way I am going.', 4);
    this.once('sleeper', by(Below.SLEEPER_AT, 2.7, 34), 'That is a face. It is as long as I am, and its eyes are shut.', 4.4);
    this.once('worm', by(Below.WORM_AT, 2.4, 30), 'A root. It has rings on it like a worm, but it is a root.', 4);
    this.once('posts', by(Below.POST_AT, 2.6, 26), 'A post with a knob on the end of it. About as high as a man.', 4);
    if (this.d.day() > 3) this.once('late', p.distanceTo(Below.LATE_AT) < 2.8 && this.sees(Below.LATE_AT, 34), 'There was one post by this mouth. Now there are two.', 4.6);
    this.once('throat', p.z < -14.3 && p.z > -16.6 && p.x < -32, 'They have all got their eyes shut. All of them.', 4.2);
    this.once('bed', by(Below.BED_AT, 2.9, 32), 'Somebody lay here until the stone took the shape of him.', 4.4);
    this.once('boots', by(Below.BOOTS_AT, 3, 34), 'Sea boots. Eleven pairs, and every pair the same as mine.', 4.6);
    this.once('water', by(Below.WATER_AT, 3.6, 40), 'The tide is in. The way goes on underneath.', 4);
    if (this.d.day() > 3) this.once('gone', p.distanceTo(Below.SEAT) < 4 && this.sees(Below.SEAT, 30), 'There is nobody sitting here. The stone is still warm.', 4.6);
  }

  /** What he does with his breath near it, and what it says if he walks by. */
  private passing(p: THREE.Vector3, dt: number): void {
    const dist = p.distanceTo(V(Below.SEAT.x, p.y, Below.SEAT.z));
    const there = this.sitter.root.visible;
    const near = there && dist < 7 && p.z < -13.6;
    const want = near ? 1 - smoothstep(dist, 3.6, 7) : 0;
    this.held += (want - this.held) * (1 - Math.exp(-(want > this.held ? 1.4 : 0.35) * dt));
    this.breath?.setVolumeDb(-7 - 42 * this.held);
    if (!there || this.busy || this.st.talk) return;
    if (dist < 3.6) this.wasNear = true;
    if (this.wasNear && dist > 4.6) {
      this.wasNear = false;
      if (this.known.said.length > 0 || this.asides >= 2) return;
      this.asides += 1;
      this.d.scenes.run(this.aside(this.asides === 1 ? PASSED_BY : PASSED_BACK), 'aside');
    }
  }

  private smallSounds(dt: number): void {
    const st = this.st;
    const moving = Math.hypot(st.player.velocity.x, st.player.velocity.z) > 0.6;
    const hand = st.player.camera.localToWorld(V(0.3, -0.2, -0.6));
    if (moving && st.player.lanternOn()) this.bail -= dt;
    if (this.bail <= 0) {
      this.bail = 3.2 + Math.random() * 5;
      void AudioEngine.playAt(`bail${1 + Math.floor(Math.random() * 3)}`, hand, -9, 6, 1.5, 'below');
    }
    if (this.held > 0.2) return;
    this.far -= dt;
    if (this.far <= 0) {
      this.far = 13 + Math.random() * 18;
      const n = 1 + Math.floor(Math.random() * 2);
      const b = Math.random() * Math.PI * 2;
      const from = st.player.position.clone().add(V(Math.sin(b) * 7, 0.6, Math.cos(b) * 7));
      const what = Math.random();
      if (what < 0.26) void AudioEngine.playAt(`moan${n}`, from, -3, 40, 5, 'below');
      else if (what < 0.7) void AudioEngine.playAt(`settle${n}`, from, 0, 30, 5, 'below');
      else void AudioEngine.playAt(`drag${n}`, from, -5, 30, 4, 'below');
    }
    this.drip -= dt;
    if (this.drip > 0) return;
    this.drip = 5 + Math.random() * 9;
    const a = Math.random() * Math.PI * 2;
    void AudioEngine.playAt(`drip${1 + Math.floor(Math.random() * 2)}`, st.player.position.clone().add(V(Math.sin(a) * 9, 1, Math.cos(a) * 9)), 0, 30, 4, 'below');
  }

  // ---------------------------------------------------------------- the talking

  /** One thing said, letter by letter; ends when he has read it. */
  private *line(text: string): Scene {
    const st = this.st;
    let pressed = false;
    st.capture = { press: () => (pressed = true) };
    st.talk = { text, shown: 0, replies: null };
    let shown = 0;
    let last = st.elapsed;
    while (shown < text.length) {
      shown = pressed ? text.length : shown + (st.elapsed - last) * 30;
      last = st.elapsed;
      st.talk = { text, shown: Math.min(text.length, Math.floor(shown)), replies: null };
      yield 0;
    }
    pressed = false;
    st.capture = { press: () => (pressed = true) };
    yield () => pressed;
    st.capture = null;
  }

  private *answer(text: string, replies: [string, string]): Scene {
    const st = this.st;
    let made = -1;
    st.talk = { text, shown: text.length, replies };
    st.choice = { options: replies, pick: (i) => (made = i) };
    yield () => made >= 0;
    st.choice = null;
    this.known.said.push(made as 0 | 1);
  }

  private *firstTalk(): Scene {
    const st = this.st;
    this.busy = true;
    this.d.scenes.stop('aside');
    st.controls = 'look';
    st.player.velocity.set(0, 0, 0);
    st.subtitle(null);
    this.known.said = [];
    for (let i = 0; i < FIRST_TALK.length; i++) {
      const t = FIRST_TALK[i];
      // It puts its head on one side when it comes to the matter of meat
      this.sitter.tilt = i === 2 ? 0.34 : i > 2 ? 0.12 : 0;
      for (const s of t.says) yield* this.line(s);
      if (!t.replies || !t.back) continue;
      yield* this.answer(t.says[t.says.length - 1], t.replies);
      for (const s of t.back[this.known.said[this.known.said.length - 1]]) yield* this.line(s);
    }
    st.talk = null;
    this.known.met = true;
    this.d.save();
    st.controls = 'free';
    this.busy = false;
  }

  private *saidAlready(): Scene {
    const st = this.st;
    this.busy = true;
    st.controls = 'look';
    for (const s of this.toldEnough ? NO_MORE.slice(1) : NO_MORE) yield* this.line(s);
    this.toldEnough = true;
    st.talk = null;
    st.controls = 'free';
    this.busy = false;
  }

  /** Said to his back, or to the side of his face. It does not stop him. */
  private *aside(text: string): Scene {
    const st = this.st;
    let shown = 0;
    let last = st.elapsed;
    while (shown < text.length) {
      shown += (st.elapsed - last) * 26;
      last = st.elapsed;
      st.talk = { text, shown: Math.min(text.length, Math.floor(shown)), replies: null, aside: true };
      yield 0;
    }
    yield 3.2;
    st.talk = null;
    this.known.met = true;
    this.d.save();
  }

  public dispose(): void {
    this.breathing = false;
    this.sea?.stop();
    this.breath?.stop();
    AudioEngine.sink(false, 0.05);
  }
}
