import * as THREE from 'three';
import { AudioEngine, type PlayingSound } from '../audio';
import { Lighthouse } from '../lighthouse';
import { MeshBuilder } from '../meshBuilder';
import { drawInFront, EYE_HEIGHT } from '../player';
import type { StoryProps } from './props';
import type { Scene } from './runner';
import { PLAIN_STROKE, SaltPane, type Stroke } from './slate';
import type { Stage, WorkGesture } from './stage';

const TOP = Lighthouse.TOP_Y;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const polar = (a: number, r: number, y: number) => MeshBuilder.polar(a, r, y);

/** Camera placements for each job, in the tower's own space. */
const VIEW = {
  pane: { eye: polar(SaltPane.ANGLE, 1.72, TOP + 1.56), look: polar(SaltPane.ANGLE, 2.85, TOP + 1.47), fov: 66 },
  paneOutside: { eye: polar(SaltPane.ANGLE, 3.72, TOP + 1.58), look: polar(SaltPane.ANGLE, 2.85, TOP + 1.47), fov: 70 },
  crank: { eye: V(-1.02, TOP + 1.4, 1.86), look: V(-1.06, TOP + 0.93, 0.9), fov: 52 },
  /** At the same crank, with his eyes on the sea. */
  lookout: { eye: V(-1.02, TOP + 1.46, 2.0), look: V(-1.06, TOP + 1.12, 0.9), fov: 66 },
  slate: { eye: V(-1.13, TOP + 1.66, 1.12), look: V(-1.13, TOP + 1.14, 0.68), fov: 44 },
  lamp: { eye: polar(-14, 1.78, TOP + 1.66), look: V(0, TOP + 1.72, 0), fov: 62 },
  tank: { eye: V(1.3, TOP + 1.56, -0.42), look: V(1.08, TOP + 1.12, 0.62), fov: 56 },
  horn: { eye: polar(-120, 3.2, TOP + 1.62), look: polar(-127, 4.15, TOP + 1.32), fov: 62 },
} as const;

/**
 * Work done by hand. The camera steps up to the job, the finger is the hand, and the thing itself answers:
 * salt comes off where the rag has been, the weight climbs as the crank goes round. Nothing here is a timer.
 */
export class Handwork {
  private readonly ray = new THREE.Raycaster();
  /** His glove, loose in the world while he works. */
  private readonly hand = new THREE.Group();
  private readonly rag: THREE.Mesh;
  private readonly chalk: THREE.Mesh;
  private readonly match = new THREE.Group();
  private readonly matchFlame: THREE.Mesh;
  private readonly matchTip = new THREE.Object3D();
  private readonly stream: THREE.Mesh;
  private readonly pullChain = new THREE.Group();
  private readonly shards: THREE.Mesh[] = [];
  private loop: PlayingSound | null = null;
  private loopName = '';

  constructor(
    private readonly st: Stage,
    private readonly props: StoryProps,
  ) {
    const cloth = new THREE.MeshStandardMaterial({ color: 0x8f979c, roughness: 1 });
    const rag = new THREE.SphereGeometry(0.075, 10, 7);
    const p = rag.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 1 + 0.24 * Math.sin(p.getX(i) * 71 + p.getY(i) * 53) * Math.cos(p.getZ(i) * 64);
      p.setXYZ(i, p.getX(i) * k * 1.25, p.getY(i) * k * 0.95, p.getZ(i) * k * 0.42);
    }
    rag.computeVertexNormals();
    this.rag = new THREE.Mesh(rag, cloth);
    this.chalk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.0045, 0.055, 8),
      new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 1 }),
    );
    const stick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0028, 0.0028, 0.085, 5).translate(0, 0.045, 0),
      new THREE.MeshStandardMaterial({ color: 0x9d8a68, roughness: 1 }),
    );
    const headOf = new THREE.Mesh(new THREE.SphereGeometry(0.0052, 6, 5).translate(0, 0.088, 0), new THREE.MeshStandardMaterial({ color: 0x31211d }));
    this.matchFlame = new THREE.Mesh(
      new THREE.SphereGeometry(0.0105, 8, 8).scale(1, 2.5, 1).translate(0, 0.024, 0),
      new THREE.MeshBasicMaterial({ color: 0xffd08a, fog: false }),
    );
    this.matchFlame.position.y = 0.088;
    this.matchTip.position.y = 0.13;
    this.match.add(stick, headOf, this.matchFlame, this.matchTip);

    this.stream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0045, 0.006, 1, 6).translate(0, -0.5, 0),
      new THREE.MeshBasicMaterial({ color: 0xc58a3c }),
    );
    this.stream.visible = false;

    const iron = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.6, metalness: 0.3 });
    const link = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.24, 5).translate(0, -0.12, 0), iron);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.007, 6, 14).translate(0, -0.27, 0), iron);
    this.pullChain.add(link, ring);
    this.pullChain.position.copy(polar(-127, 3.93, TOP + 1.5));
    props.root.add(this.pullChain, this.stream);

    const ice = new THREE.MeshBasicMaterial({ color: 0xdfe9ee, transparent: true, opacity: 0.8 });
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(new THREE.TetrahedronGeometry(0.012 + (i % 4) * 0.006), ice);
      m.visible = false;
      m.userData.v = V(0, 0, 0);
      props.root.add(m);
      this.shards.push(m);
    }
    this.hand.visible = false;
    st.scene.add(this.hand);
  }

  /** Given once, when the sculpted glove has loaded. */
  public giveHand(glove: THREE.Object3D): void {
    glove.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      // Enough to be read by when there is no light in the room but the sky's
      m?.emissive?.setHex(0x1b2126);
    });
    // His sleeve goes on past the edge of the screen, however far he reaches
    const wool = new THREE.MeshStandardMaterial({ color: 0x39434b, roughness: 1, emissive: 0x0d1114 });
    const elbow = V(0.088, -0.141, 0.44);
    const along = V(0.27, -0.33, 1).normalize();
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.071, 0.9, 12, 1, true), wool);
    sleeve.position.copy(elbow).addScaledVector(along, 0.45);
    sleeve.quaternion.setFromUnitVectors(V(0, 1, 0), along);
    this.hand.add(sleeve);
    this.rag.position.set(-0.01, 0.0, -0.04);
    this.chalk.position.set(-0.022, 0.034, -0.03);
    this.chalk.rotation.set(-0.35, 0, 0.62);
    this.hand.add(glove, this.rag, this.chalk, this.match);
    drawInFront(this.hand);
    this.hold(null);
  }

  private hold(what: 'rag' | 'chalk' | 'match' | 'bare' | null): void {
    this.hand.visible = what !== null;
    this.rag.visible = what === 'rag';
    this.chalk.visible = what === 'chalk';
    this.match.visible = what === 'match';
  }

  private W(p: THREE.Vector3): THREE.Vector3 {
    return this.st.lighthouse.group.localToWorld(p.clone());
  }

  private sfx(name: string, at: THREE.Vector3, db: number): void {
    void AudioEngine.playAt(name, at, db, 16, 1.6, 'near');
  }

  private setLoop(name: string, db = -12): void {
    if (name === this.loopName) return;
    this.loop?.stop(0.12);
    this.loop = null;
    this.loopName = name;
    if (!name) return;
    void AudioEngine.play(name, db).then((s) => {
      if (this.loopName === name) this.loop = s;
      else s?.stop(0.05);
    });
  }

  // ------------------------------------------------------------- stepping up

  /** Walks the eye to a job. */
  public *go(view: keyof typeof VIEW | { eye: THREE.Vector3; look: THREE.Vector3; fov: number; world?: boolean }, seconds = 0.6): Scene {
    const st = this.st;
    const v = typeof view === 'string' ? VIEW[view] : view;
    const world = typeof view !== 'string' && view.world;
    const to = world ? v.eye.clone() : this.W(v.eye);
    const look = world ? v.look.clone() : this.W(v.look);
    const pl = st.player;
    st.controls = 'none';
    const from = pl.head.position.clone();
    const q0 = pl.yaw;
    const p0 = pl.pitch;
    pl.eye = to.clone();
    pl.turnToward(look, 1);
    const q1 = q0 + Math.atan2(Math.sin(pl.yaw - q0), Math.cos(pl.yaw - q0));
    const p1 = pl.pitch;
    pl.fov = v.fov;
    pl.sway = 0.35;
    const t0 = st.elapsed;
    for (;;) {
      const k = Math.min(1, (st.elapsed - t0) / Math.max(seconds, 0.01));
      const e = k * k * (3 - 2 * k);
      pl.eye = from.clone().lerp(to, e);
      pl.yaw = q0 + (q1 - q0) * e;
      pl.setPitch(p0 + (p1 - p0) * e);
      if (k >= 1) break;
      yield 0;
    }
  }

  private begin(gesture: WorkGesture, text: string): void {
    const st = this.st;
    st.cursor.x = 0;
    st.cursor.y = 0;
    st.cursor.taps = 0;
    st.work = { gesture, text, going: false };
  }

  private end(): void {
    this.st.work = null;
    this.setLoop('');
    this.hold(null);
  }

  /** Back on his own feet. */
  public *done(): Scene {
    const st = this.st;
    const pl = st.player;
    this.end();
    pl.fov = pl.baseFov;
    pl.sway = 0;
    const from = pl.eye?.clone() ?? pl.head.position.clone();
    const t0 = st.elapsed;
    for (;;) {
      const k = Math.min(1, (st.elapsed - t0) / 0.45);
      const e = k * k * (3 - 2 * k);
      pl.eye = from.clone().lerp(pl.position.clone().add(V(0, EYE_HEIGHT, 0)), e);
      if (k >= 1) break;
      yield 0;
    }
    pl.eye = null;
    st.controls = 'free';
  }

  /** Cuts any job short, for a scene that has something worse in mind. */
  public drop(): void {
    this.end();
    this.stream.visible = false;
    this.st.player.lendLight(null);
  }

  private aim(): THREE.Raycaster {
    const { x, y } = this.st.cursor;
    this.st.player.head.updateMatrixWorld(true);
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.st.player.camera);
    return this.ray;
  }

  /**
   * The glove over a world point, as his own hand would cover it: an arm's length from the eye whatever the
   * distance, and coming in from the lower right so that the arm never hides the work.
   */
  private putHand(at: THREE.Vector3, roll = 0, pitch = 0, reach = 0.62, dx = 0, dy = 0): void {
    const cam = this.st.player.camera;
    this.st.player.head.updateMatrixWorld(true);
    const p = cam.worldToLocal(at.clone());
    if (p.z < -0.01) p.multiplyScalar(reach / Math.max(p.length(), 0.01));
    p.x += dx;
    p.y += dy;
    this.hand.position.copy(cam.localToWorld(p));
    cam.getWorldQuaternion(this.hand.quaternion);
    this.hand.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, 0.62, roll + 0.16)));
  }

  /** The hand at a place in front of the eye, for things he carries rather than touches. */
  private carryHand(x: number, y: number, z: number, roll = 0): void {
    const cam = this.st.player.camera;
    this.st.player.head.updateMatrixWorld(true);
    this.hand.position.copy(cam.localToWorld(V(x, y, z)));
    cam.getWorldQuaternion(this.hand.quaternion);
    this.hand.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, roll)));
  }

  // --------------------------------------------------------------- the jobs

  /** Salt off the seaward pane. `watch` sees every frame and may end the job by returning true. */
  public *wipe(text: string, watch?: (pane: SaltPane) => boolean): Scene {
    const st = this.st;
    const pane = this.props.pane;
    const c = st.cursor;
    this.begin('wipe', text);
    this.hold('rag');
    let last: THREE.Vector2 | null = null;
    let auto = 0;
    let quiet = 0;
    let t = st.elapsed;
    const rest = this.W(SaltPane.at(0.5, 0.35));
    this.putHand(rest);
    while (pane.progress < 0.84) {
      const dt = st.elapsed - t;
      t = st.elapsed;
      if (c.assist) {
        // Back and forth, a row at a time
        auto += dt * 0.95;
        const row = Math.floor(auto) % 6;
        const k = auto % 1;
        const u = 0.06 + 0.88 * (row % 2 ? 1 - k : k);
        const uv = new THREE.Vector2(u, 0.93 - row * 0.172);
        if (last) pane.wipe(last.x, last.y, uv.x, uv.y);
        last = uv;
        this.putHand(this.W(SaltPane.at(uv.x, uv.y, 2.8)), Math.sin(auto * 6) * 0.1);
        quiet = 0;
      } else if (c.down) {
        const hit = this.aim().intersectObject(pane.mesh, false)[0];
        if (hit?.uv) {
          const uv = hit.uv.clone();
          const moved = last ? last.distanceTo(uv) : 0;
          if (last && moved > 0.002) pane.wipe(last.x, last.y, uv.x, uv.y);
          quiet = moved > 0.004 ? 0 : quiet + dt;
          last = uv;
          this.putHand(hit.point, (uv.x - 0.5) * -0.5);
        } else last = null;
      } else {
        last = null;
        quiet = 1;
      }
      this.setLoop(quiet < 0.12 ? 'wiping' : '', -13);
      if (st.work) st.work.going = pane.progress > 0.16;
      if (watch?.(pane)) {
        this.setLoop('');
        return;
      }
      yield 0;
    }
    this.end();
    const t0 = st.elapsed;
    while (st.elapsed - t0 < 0.7) {
      pane.film = 1 - (st.elapsed - t0) / 0.7;
      if (watch?.(pane)) return;
      yield 0;
    }
    pane.film = 0;
  }

  /**
   * The crank. It goes one way only, a click at every tooth. `each` is told how far it has gone this frame, in
   * radians, and ends the job by returning true; without it four turns wind the works.
   */
  public *crank(text: string, each?: (turned: number, total: number, dt: number) => boolean): Scene {
    const st = this.st;
    const lh = st.lighthouse;
    const wheel = lh.clockwork;
    if (!wheel) return;
    const c = st.cursor;
    const works = wheel.getWorldPosition(V(0, 0, 0));
    this.begin('circle', text);
    this.hold('bare');
    let total = 0;
    let click = 0;
    let lastA: number | null = null;
    let t = st.elapsed;
    let speed = 0;
    const need = Math.PI * 2 * 4;
    const w0 = 0.02;
    const grip = V(0, 0, 0);
    for (;;) {
      const dt = Math.max(0.0001, st.elapsed - t);
      t = st.elapsed;
      let turn = 0;
      if (c.assist) turn = dt * 5.2;
      else if (c.down) {
        // Wherever on the screen the finger circles, the hand goes round with it
        const n = works.clone().project(st.player.camera);
        const asp = st.player.camera.aspect;
        const dx = (c.x - n.x) * asp;
        const dy = c.y - n.y;
        if (Math.hypot(dx, dy) > 0.07) {
          const a = Math.atan2(dy, dx);
          if (lastA !== null) {
            const d = Math.atan2(Math.sin(a - lastA), Math.cos(a - lastA));
            turn = Math.abs(d); // either way round will do; the pawl is not particular
          }
          lastA = a;
        }
      } else lastA = null;
      turn = Math.min(turn, dt * 11);
      speed += (turn / dt - speed) * Math.min(1, dt * 14);
      const step = speed * dt;
      if (step > 0.0005) {
        total += step;
        click += step;
        wheel.rotation.z -= step;
        if (click > 0.42) {
          click -= 0.42;
          this.sfx('ratchet', works, -10 + Math.min(4, speed * 0.4));
        }
      }
      wheel.localToWorld(grip.set(Lighthouse.CRANK_R, 0, 0.12));
      this.putHand(grip, Math.sin(wheel.rotation.z) * 0.18, -0.25);
      st.player.roll = Math.sin(wheel.rotation.z) * 0.006 * Math.min(1, speed / 4);
      if (st.work) st.work.going = total > 2.6;
      if (each) {
        if (each(step, total, dt)) break;
      } else {
        lh.setWound(w0 + (1 - w0) * (total / need));
        lh.turnLens(step * 0.05);
        if (total >= need) break;
      }
      yield 0;
    }
    if (!each) {
      this.sfx('wind_clack', works, -2);
      yield 0.25;
    }
    st.player.roll = 0;
    this.end();
  }

  /** One stroke on the slate, exactly as he draws it. */
  public *mark(text: string, out: (s: Stroke) => void): Scene {
    const st = this.st;
    const slate = this.props.slate;
    const c = st.cursor;
    this.begin('stroke', text);
    this.hold('chalk');
    let s: Stroke = [];
    let len = 0;
    let auto = 0;
    let t = st.elapsed;
    const others = this.props.strokes;
    const toWorld = (u: number, v: number) => slate.face.localToWorld(V((u - 0.5) * 0.39, (0.5 - v) * 0.3, 0.012));
    // Held by its end, so that the stroke is seen as it is made
    const write = (u: number, v: number) => this.putHand(toWorld(u, v), -0.1, 0.1, 0.55, 0.036, -0.052);
    write(0.3, 0.75);
    for (;;) {
      const dt = st.elapsed - t;
      t = st.elapsed;
      let at: [number, number] | null = null;
      if (c.assist) {
        auto = Math.min(1, auto + dt * 1.7);
        const f = auto * (PLAIN_STROKE.length / 2 - 1);
        const i = Math.min(Math.floor(f), PLAIN_STROKE.length / 2 - 2);
        const k = f - i;
        at = [0, 1].map((o) => PLAIN_STROKE[i * 2 + o] + (PLAIN_STROKE[i * 2 + 2 + o] - PLAIN_STROKE[i * 2 + o]) * k) as [number, number];
      } else if (c.down) {
        const hit = this.aim().intersectObject(slate.face, false)[0];
        if (hit?.uv) at = [THREE.MathUtils.clamp(hit.uv.x, 0.03, 0.97), THREE.MathUtils.clamp(1 - hit.uv.y, 0.04, 0.96)];
      }
      if (at) {
        const n = s.length;
        const d = n ? Math.hypot(at[0] - s[n - 2], (at[1] - s[n - 1]) * 0.75) : 1;
        if (d > 0.012 && len < 1.1) {
          if (n) len += d;
          s.push(+at[0].toFixed(3), +at[1].toFixed(3));
          slate.set(others, s);
          this.setLoop('chalk', -10);
        } else if (d < 0.004) this.setLoop('');
        write(at[0], at[1]);
        if (c.assist && auto >= 1) break;
      } else {
        this.setLoop('');
        if (len > 0.14) break;
        if (s.length) {
          s = []; // a dot is not a stroke
          len = 0;
          slate.set(others);
        }
      }
      if (st.work) st.work.going = len > 0.1;
      yield 0;
    }
    this.end();
    out(s);
    yield 0.35;
  }

  /** A match: strike it, carry it to the wick, and mind it does not burn down first. `duds` break before one takes. */
  public *lightLamp(text: string, duds = 0): Scene {
    const st = this.st;
    const c = st.cursor;
    const cam = st.player.camera;
    const wick = this.W(V(0, TOP + 1.92, 0));
    const put = (x: number, y: number, z: number, roll = 0) => this.carryHand(x, y, z, roll);
    const flame = (v: number) => {
      this.matchFlame.visible = v > 0.02;
      this.matchFlame.scale.setScalar(Math.max(0.05, v * (1 + 0.12 * Math.sin(st.elapsed * 23))));
      st.player.lendLight(v > 0.02 ? this.matchTip : null, 0, 1.9 * v);
    };
    this.match.position.set(-0.006, 0.012, -0.03);
    this.match.rotation.set(-0.5, 0, 0.35);
    let auto = 0;
    let broken = 0;
    let caught = false;
    while (!caught) {
      // --- the strike
      this.begin('swipe', text);
      this.hold('match');
      flame(0);
      let lx = c.x;
      let run = 0;
      let t = st.elapsed;
      let fresh = 0;
      for (;;) {
        const dt = Math.max(0.0001, st.elapsed - t);
        t = st.elapsed;
        fresh += dt;
        let v = 0;
        if (c.assist) {
          auto += dt;
          if (auto > 0.5) run = 1;
        } else {
          v = ((c.x - lx) * cam.aspect) / dt;
          run = c.down && Math.abs(v) > 0.9 ? run + Math.abs(v) * dt : 0;
        }
        lx = c.x;
        put(0.1 + THREE.MathUtils.clamp(c.down ? c.x * 0.22 : 0, -0.2, 0.2), -0.1, -0.52, 0.1);
        if (run > 0.3 && fresh > 0.25) break;
        yield 0;
      }
      auto = 0;
      if (broken < duds) {
        broken += 1;
        this.sfx('match_dud', cam.getWorldPosition(V(0, 0, 0)), -4);
        this.match.visible = false;
        yield 0.75;
        continue;
      }
      this.sfx('match', cam.getWorldPosition(V(0, 0, 0)), -2);
      // --- to the wick
      this.begin('reach', 'Bring it to the wick');
      let burn = 0;
      let near = 0;
      let held = 0;
      let x = 0.1;
      let y = -0.1;
      t = st.elapsed;
      for (;;) {
        const dt = st.elapsed - t;
        t = st.elapsed;
        burn += dt;
        flame(Math.min(1, burn * 5) * (burn > 7.5 ? Math.max(0, 1 - (burn - 7.5) / 1.5) : 1));
        const n = wick.clone().project(cam);
        let tx = 0.1;
        let ty = -0.1;
        if (c.assist) {
          held += dt;
          const k = Math.min(1, held / 0.9);
          tx = 0.1 * (1 - k) + n.x * 0.35 * k;
          ty = -0.1 * (1 - k);
        } else if (c.down) {
          tx = c.x * 0.34 * cam.aspect * 0.62;
          ty = c.y * 0.34 - 0.06;
        }
        x += (tx - x) * Math.min(1, dt * 12);
        y += (ty - y) * Math.min(1, dt * 12);
        const reach = c.down || c.assist ? 1 : 0;
        put(x, y, -0.52 - 0.22 * reach, 0.1);
        const tip = this.matchTip.getWorldPosition(V(0, 0, 0)).project(cam);
        const d = Math.hypot((tip.x - n.x) * cam.aspect, tip.y - n.y);
        near = d < 0.34 && burn > 0.35 ? near + dt : 0;
        if (near > 0.32) {
          caught = true;
          break;
        }
        if (burn > 9) break;
        yield 0;
      }
      if (!caught) {
        flame(0);
        this.match.visible = false;
        yield 0.5;
      }
    }
    this.st.work = null;
    this.sfx('burner', wick, 2);
    st.lighthouse.setLamp(true, 2.6);
    const t0 = st.elapsed;
    while (st.elapsed - t0 < 0.9) {
      const k = (st.elapsed - t0) / 0.9;
      flame(1 - k);
      put(0.1 + k * 0.25, -0.1 - k * 0.4, -0.6, 0.1);
      yield 0;
    }
    flame(0);
    this.end();
  }

  /** Oil into the tank: tilt the can, watch the glass. */
  public *pour(text: string): Scene {
    const st = this.st;
    const lh = st.lighthouse;
    const can = this.props.oilCan;
    const c = st.cursor;
    this.begin('tilt', text);
    this.hold('bare');
    lh.group.add(can);
    can.visible = true;
    can.rotation.order = 'YXZ';
    const mouth = V(1.13, TOP + 1.275, 0.69);
    let tilt = 0;
    let level = 0.05;
    let y0: number | null = null;
    let t = st.elapsed;
    lh.setOil(level);
    const q = new THREE.Quaternion();
    while (level < 1) {
      const dt = st.elapsed - t;
      t = st.elapsed;
      let want = 0;
      if (c.assist) want = 0.75;
      else if (c.down) {
        if (y0 === null) y0 = c.y;
        want = THREE.MathUtils.clamp((y0 - c.y) * 1.35, 0, 1);
      } else y0 = null;
      tilt += (want - tilt) * Math.min(1, dt * 7);
      // Turned about its spout, so the oil always falls into the funnel
      const a = tilt * 1.35;
      q.setFromAxisAngle(V(0, 0, 1), -a);
      const spout = V(0.13, 0.385, 0).applyQuaternion(q);
      can.quaternion.copy(q);
      can.position.set(mouth.x - spout.x, mouth.y + 0.06 + (1 - tilt) * 0.03 - spout.y, mouth.z);
      const flow = Math.max(0, tilt - 0.32) / 0.68;
      level += flow * dt * 0.42;
      lh.setOil(level);
      this.stream.visible = flow > 0.02;
      if (this.stream.visible) {
        this.stream.position.set(mouth.x, mouth.y + 0.06, mouth.z);
        this.stream.scale.set(0.6 + flow, 0.1, 0.6 + flow);
      }
      this.setLoop(flow > 0.02 ? 'pouring' : '', -10);
      can.updateMatrixWorld(true);
      this.putHand(can.localToWorld(V(0, 0.365, 0)), a * 0.7);
      if (st.work) st.work.going = level > 0.25;
      yield 0;
    }
    this.stream.visible = false;
    this.end();
    this.sfx('wind_clack', this.W(mouth), -10);
    can.position.set(1.52, TOP + 0.004, 0.36);
    can.rotation.set(0, 0.5, 0);
  }

  /** Raps on something. `each` is told the count and ends it by returning true. */
  public *tap(text: string, at: THREE.Vector3, sound: string, each: (n: number) => boolean): Scene {
    const st = this.st;
    const c = st.cursor;
    this.begin('tap', text);
    this.hold('bare');
    const world = this.W(at);
    let n = 0;
    let hit = 1;
    let seen = 0;
    let t = st.elapsed;
    const back = st.player.camera.getWorldPosition(V(0, 0, 0)).sub(world).normalize();
    for (;;) {
      const dt = st.elapsed - t;
      t = st.elapsed;
      if (c.taps > seen && hit > 0.5) {
        seen = c.taps;
        hit = 0;
        n += 1;
        if (sound) this.sfx(sound, world, -3);
        if (each(n)) break;
        if (st.work) st.work.going = n > 0;
      }
      hit = Math.min(1, hit + dt * 4.5);
      const off = 0.02 + 0.13 * (1 - Math.pow(1 - hit, 2)) * (hit > 0.5 ? 1 - (hit - 0.5) * 0.35 : 1);
      this.putHand(world.clone().addScaledVector(back, off).add(V(0, -0.05, 0)), 0, -0.2);
      yield 0;
    }
    yield 0.25;
    this.end();
  }

  /** Bits of ice off the works. */
  public chip(at: THREE.Vector3): void {
    let n = 0;
    for (const s of this.shards) {
      if (s.visible || n >= 5) continue;
      n += 1;
      s.visible = true;
      s.position.copy(at).add(V((n - 3) * 0.05, (n % 3) * 0.05, 0.02));
      (s.userData.v as THREE.Vector3).set((n - 3) * 0.35, 0.5 + (n % 2) * 0.5, 0.5 + (n % 3) * 0.25);
    }
  }

  /** The horn's chain: draw it down and it sounds. */
  public *pull(text: string): Scene {
    const st = this.st;
    const c = st.cursor;
    this.begin('pull', text);
    this.hold('bare');
    const y = this.pullChain.position.y;
    let k = 0;
    let y0: number | null = null;
    let t = st.elapsed;
    while (k < 0.93) {
      const dt = st.elapsed - t;
      t = st.elapsed;
      let want = 0;
      if (c.assist) want = 1;
      else if (c.down) {
        if (y0 === null) y0 = c.y;
        want = THREE.MathUtils.clamp((y0 - c.y) * 1.5, 0, 1);
      } else y0 = null;
      k += (want - k) * Math.min(1, dt * 6);
      this.pullChain.position.y = y - k * 0.16;
      this.putHand(this.W(this.pullChain.position.clone().add(V(0, -0.27, 0))));
      if (st.work) st.work.going = k > 0.2;
      yield 0;
    }
    this.st.work = null;
    const t0 = st.elapsed;
    this.sfx('wind_clack', this.W(this.pullChain.position), -8);
    // He holds it down while it sounds
    while (st.elapsed - t0 < 4.2) {
      this.putHand(this.W(this.pullChain.position.clone().add(V(0, -0.27, 0))));
      st.player.roll = Math.sin(st.elapsed * 60) * 0.0016;
      yield 0;
    }
    st.player.roll = 0;
    this.pullChain.position.y = y;
    this.end();
  }

  public update(dt: number): void {
    for (const s of this.shards) {
      if (!s.visible) continue;
      const v = s.userData.v as THREE.Vector3;
      v.y -= 9 * dt;
      s.position.addScaledVector(v, dt);
      s.rotation.x += dt * 9;
      if (s.position.y < TOP) s.visible = false;
    }
  }
}
