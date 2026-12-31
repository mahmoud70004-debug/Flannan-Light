import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AudioEngine } from './audio';
import { caveLight, caveMaterial, loadGrain } from './caveMaterial';
import { CELLAR_ANNEX_BOUNDS, HIDDEN_DOOR } from './lighthouseLayout';
import type { CollisionWorld } from './physics';
import { RoomKit } from './roomKit';
import { Tex, texHash } from './tex';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The annex's west wall, in the tower's own space, and the middle of the door in it. */
const WALL_X = 2.7 + CELLAR_ANNEX_BOUNDS.annexCenterX - CELLAR_ANNEX_BOUNDS.annexW / 2;
const Z0 = -8 + HIDDEN_DOOR.z;
const TOP_Y = -3.4;
const STEPS = 38;
const RISE = 0.18;
const RUN = 0.29;
const HEAD_X = WALL_X - 0.65; // the first step down
const FOOT_X = HEAD_X - STEPS * RUN;
const FOOT_Y = TOP_Y - STEPS * RISE;
/** Where the masons stopped. Everything changes on this line. */
const LINE_X = FOOT_X - 0.75;

/** A pointed arch: half its width, the height the curve starts from, and the radius it is struck with. */
function archPath(half: number, spring: number, r: number, seg = 7): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const apex = Math.acos((r - half) / r);
  for (let i = 0; i <= seg; i++) {
    const a = (apex * i) / seg;
    pts.push(new THREE.Vector2(half - r + r * Math.cos(a), spring + r * Math.sin(a)));
  }
  const right = [new THREE.Vector2(half, 0), ...pts];
  return [...right, ...right.slice(0, -1).reverse().map((p) => new THREE.Vector2(-p.x, p.y))];
}

/** The stone round an opening. Both outlines run from the foot on the right, over the top, to the foot on the left. */
function portal(outer: THREE.Vector2[], inner: THREE.Vector2[]): THREE.Shape {
  return new THREE.Shape([...outer, ...[...inner].reverse()]);
}

/** A slab standing across the way (its faces look along x), z running with the outline's own x. */
function slab(shape: THREE.Shape, thick: number): THREE.BufferGeometry {
  let pts = shape.getPoints();
  if (pts[0].distanceTo(pts[pts.length - 1]) < 1e-6) pts = pts.slice(0, -1);
  if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
  const h = thick / 2;
  const pos: number[] = [];
  const put = (p: THREE.Vector2, x: number) => pos.push(x, p.y, p.x);
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(pts, [])) {
    for (const v of [i, k, j]) put(pts[v], h);
    for (const v of [i, j, k]) put(pts[v], -h);
  }
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    put(p, h), put(q, h), put(q, -h);
    put(p, h), put(q, -h), put(p, -h);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

export type DoorState = 'walled' | 'bolted' | 'shut' | 'open';

/** The door in the store wall. It is older than the tower, and it bolts on the keeper's side. */
export class ArchDoor {
  public readonly hinge = new THREE.Group();
  private readonly bolts: THREE.Mesh[] = [];
  private angle = 0;
  private from = 0;
  private to = 0;
  private t = 1;
  private seconds = 1;
  private drawn = 0;
  private drawTo = 0;
  public state: DoorState = 'walled';
  public static readonly WIDTH = 1.0;
  public static readonly OPEN = (96 * Math.PI) / 180;

  constructor(parent: THREE.Object3D, wood: THREE.Material, iron: THREE.Material, collision: CollisionWorld) {
    const half = ArchDoor.WIDTH / 2;
    this.hinge.position.set(WALL_X - 0.04, TOP_Y + 0.015, Z0 - half);
    parent.add(this.hinge);
    const leaf = new THREE.Mesh(slab(new THREE.Shape(archPath(half - 0.012, 1.43, 0.9)), 0.09), wood);
    leaf.position.set(-0.045, 0, half);
    this.hinge.add(leaf);
    const add = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(d, h, w), iron);
      m.position.set(x, y, z);
      this.hinge.add(m);
      return m;
    };
    // Long strap hinges, ending in a split curl, and studs in rows
    for (const y of [0.42, 1.38]) {
      add(0.82, 0.075, 0.03, 0.012, y, 0.42);
      add(0.03, 0.2, 0.03, 0.012, y, 0.8);
      for (let i = 0; i < 4; i++) add(0.035, 0.035, 0.05, 0.02, y, 0.12 + i * 0.19);
    }
    for (const y of [0.9, 1.75]) for (let i = 0; i < 4; i++) add(0.028, 0.028, 0.03, 0.006, y, 0.2 + i * 0.2);
    // The bolts run into the stone on the side away from the hinge
    for (const y of [0.68, 1.62]) {
      for (const z of [0.58, 0.84]) add(0.05, 0.11, 0.075, 0.03, y, z);
      const rod = add(0.56, 0.045, 0.045, 0.045, y, 0.86);
      const knob = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.035, 0.035), iron);
      knob.position.set(0.045, 0, -0.16);
      rod.add(knob);
      this.bolts.push(rod);
    }
    const he = V(0.06, 1.1, half - 0.02);
    const mid = new THREE.Object3D();
    mid.position.set(-0.045, 1.1, half);
    this.hinge.add(mid);
    collision.addDynamicBox({
      id: 'arch_leaf',
      halfExtents: he,
      enabled: () => this.state !== 'open' || this.t < 1,
      getMatrixWorld: () => {
        mid.updateWorldMatrix(true, false);
        return mid.matrixWorld;
      },
    });
  }

  public centre(): THREE.Vector3 {
    return this.hinge.parent!.localToWorld(V(WALL_X, TOP_Y + 1.1, Z0));
  }

  /** Puts it as it is to be found, without a sound. */
  public set(state: DoorState): void {
    this.state = state;
    this.t = 1;
    this.angle = this.to = state === 'open' ? ArchDoor.OPEN : 0;
    this.drawn = this.drawTo = state === 'open' || state === 'shut' ? 1 : 0;
    this.pose();
  }

  public drawBolts(back: boolean): void {
    this.drawTo = back ? 1 : 0;
  }

  public swing(open: boolean, seconds: number): void {
    this.from = this.angle;
    this.to = open ? ArchDoor.OPEN : 0;
    this.seconds = seconds;
    this.t = 0;
  }

  public get openness(): number {
    return this.angle / ArchDoor.OPEN;
  }

  public update(dt: number): void {
    if (this.t >= 1 && this.drawn === this.drawTo) return;
    this.t = Math.min(1, this.t + dt / this.seconds);
    const k = this.t * this.t * (3 - 2 * this.t);
    this.angle = this.from + (this.to - this.from) * k;
    const d = dt / 1.9;
    this.drawn = this.drawTo > this.drawn ? Math.min(this.drawTo, this.drawn + d) : Math.max(this.drawTo, this.drawn - d);
    if (this.t >= 1) this.from = this.angle;
    this.pose();
  }

  private pose(): void {
    this.hinge.rotation.y = this.angle;
    // The lower one first, then the upper
    this.bolts.forEach((b, i) => {
      const k = THREE.MathUtils.clamp(this.drawn * 2 - i, 0, 1);
      b.position.z = 0.86 - 0.24 * k;
    });
  }
}

interface Stone {
  home: THREE.Matrix4;
  rest: THREE.Matrix4;
  /** Which pull brings it away. */
  turn: number;
  t: number;
}

/** What was kept from the keepers: the wall somebody put up, the door behind it, the old stair, and the rock below. */
export class Below extends RoomKit {
  public static readonly PULLS = 5;
  public readonly door: ArchDoor;
  public readonly casks: THREE.Group[] = [];
  /** Where it sits: the middle of its head, and which way its body faces. */
  public static readonly SEAT = V(-32.0, -8.86, -20.6);
  public static readonly WATER_Y = -11.72;
  private readonly rough: THREE.InstancedMesh;
  private readonly stones: Stone[] = [];
  private readonly wet: THREE.Mesh;
  private readonly cave = new THREE.Group();
  private pulled = 0;
  private late: THREE.Mesh | null = null;
  private readonly rolling = [false, false, false];

  /** Before the casks are moved, and after. They stand clear of the dry wall, which leans out a little. */
  public static readonly CASK_FROM = [V(-6.72, 0.453, -0.2), V(-6.72, 0.453, 0.5), V(-6.71, 1.36, 0.16)];
  public static readonly CASK_TO = [V(-3.72, 0.453, -1.86), V(-3.7, 0.453, -1.18), V(-3.74, 0.453, 1.28)];

  constructor(collision: CollisionWorld, parent: THREE.Object3D) {
    super(collision);
    parent.add(this.group);
    parent.updateMatrixWorld(true);
    this.buildFrame();
    this.buildStair();
    this.flushBatches();
    this.door = new ArchDoor(this.group, this._darkWoodIn, this._ironIn, collision);
    this.rough = this.buildPatch();
    this.buildCasks();
    this.wet = this.buildWet();
    this.group.add(this.cave);
    this.setCleared(false);
  }

  // ------------------------------------------------------------------- places

  /** Down past the door: anywhere on the stair or in the rock. `p` is in the tower's own space. */
  public static contains(p: THREE.Vector3): boolean {
    if (p.x > WALL_X - 0.1) return false;
    if (p.x > LINE_X) return Math.abs(p.z - Z0) < 1.2 && p.y < TOP_Y + 0.4 && p.y > FOOT_Y - 1;
    return p.y < -7.4 && p.y > -16 && p.x > -41 && p.z > -40 && p.z < 1.5;
  }

  /** On the far side of the line where the masonry stops. */
  public static beyond(p: THREE.Vector3, give = 0): boolean {
    return p.x < LINE_X - give && Below.contains(p);
  }

  /** 0 at the door, 1 at the foot of the stair. */
  public static depth(p: THREE.Vector3): number {
    return THREE.MathUtils.clamp((WALL_X - p.x) / (WALL_X - LINE_X), 0, 1);
  }

  public static readonly DOOR_AT = V(WALL_X, TOP_Y + 1.1, Z0);
  public static readonly FOOT_AT = V(LINE_X, FOOT_Y + 1.2, Z0);
  public static readonly BED_AT = V(-26.9, -9.6, -2.3);
  public static readonly BOOTS_AT = V(-28.7, -10.5, -30.0);
  public static readonly WATER_AT = V(-36.9, -11.6, -32.2);

  // As tools/below/carve.py prints them
  public static readonly SLEEPER_AT = V(-24.6, -9.0, -7.64);
  public static readonly WORM_AT = V(-27.6, -9.8, -9.46);
  public static readonly POST_AT = V(-27.93, -8.82, -9.82);
  public static readonly LATE_AT = V(-26.3, -9.0, -11.5);

  // ------------------------------------------------------------------ masonry

  private raw(g: THREE.BufferGeometry, mat: THREE.Material, solid = false): THREE.Mesh {
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    this.group.add(m);
    if (solid) {
      m.updateWorldMatrix(true, false);
      this.collision.addMeshTriangles(m, m.matrixWorld);
    }
    return m;
  }

  private buildFrame(): void {
    const plate = [new THREE.Vector2(0.73, 0), new THREE.Vector2(0.73, 2.51), new THREE.Vector2(-0.73, 2.51), new THREE.Vector2(-0.73, 0)];
    // Flush with the wall: the same stone laid out in the same world, so the joint does not show
    const g = slab(portal(plate, archPath(ArchDoor.WIDTH / 2, 1.45, 0.9)), 0.3);
    g.translate(WALL_X - 0.15, TOP_Y, Z0);
    this.raw(g, this._stoneIn, true);
  }

  private buildStair(): void {
    // Older work than the tower's, and never whitewashed
    const old = Tex.material(Tex.bricks(), 'bricks', 0.95, 0.5, 2.8, false, 0.25);
    const half = 0.66;
    const prof = archPath(half, 1.35, 1.0);
    const at: Array<[number, number]> = [
      [WALL_X - 0.3, TOP_Y],
      [HEAD_X, TOP_Y],
      [FOOT_X, FOOT_Y],
      [LINE_X - 0.05, FOOT_Y],
    ];
    const pos: number[] = [];
    for (let s = 0; s < at.length - 1; s++) {
      const n = Math.max(1, Math.round((at[s][0] - at[s + 1][0]) / 0.9));
      for (let k = 0; k < n; k++) {
        const p = (u: number) => [at[s][0] + (at[s + 1][0] - at[s][0]) * u, at[s][1] + (at[s + 1][1] - at[s][1]) * u];
        const [xa, ya] = p(k / n);
        const [xb, yb] = p((k + 1) / n);
        for (let i = 0; i < prof.length - 1; i++) {
          const a = prof[i];
          const b = prof[i + 1];
          pos.push(xa, ya + a.y, Z0 + a.x, xb, yb + a.y, Z0 + a.x, xb, yb + b.y, Z0 + b.x);
          pos.push(xa, ya + a.y, Z0 + a.x, xb, yb + b.y, Z0 + b.x, xa, ya + b.y, Z0 + b.x);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    g.computeVertexNormals();
    this.raw(g, old, true);

    // Treads, worn; and under them one smooth slope for the feet
    this.batchBox(V(0.64, 0.2, 1.4), V(WALL_X - 0.33, TOP_Y - 0.1, Z0), this._flagsIn);
    for (let i = 0; i < STEPS; i++) {
      this.batchBox(V(RUN + 0.05, 0.3, 1.36), V(HEAD_X - (i + 0.5) * RUN, TOP_Y - (i + 1) * RISE - 0.15, Z0), this._flagsIn);
    }
    this.batchBox(V(1.0, 0.2, 1.4), V(LINE_X + 0.42, FOOT_Y - 0.1, Z0), this._flagsIn);
    const floor = (x0: number, y0: number, x1: number, y1: number) => {
      const f = new THREE.BufferGeometry();
      const a = [x0, y0, Z0 - 0.8];
      const b = [x0, y0, Z0 + 0.8];
      const c = [x1, y1, Z0 + 0.8];
      const d = [x1, y1, Z0 - 0.8];
      f.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...d, ...c, ...a, ...c, ...b], 3));
      const m = new THREE.Mesh(f);
      this.group.add(m);
      m.updateWorldMatrix(true, false);
      this.collision.addMeshTriangles(m, m.matrixWorld);
      m.removeFromParent();
      f.dispose();
    };
    floor(WALL_X + 0.1, TOP_Y, HEAD_X + 0.1, TOP_Y);
    floor(HEAD_X + 0.1, TOP_Y, FOOT_X, FOOT_Y);
    floor(FOOT_X, FOOT_Y, LINE_X - 1.1, FOOT_Y);

    // Ribs, such as nobody builds under a lighthouse
    const rib = portal(archPath(half + 0.04, 1.35, 1.05), archPath(half - 0.09, 1.33, 0.93));
    for (let i = 3; i < STEPS; i += 9) {
      const r = slab(rib, 0.2);
      r.translate(HEAD_X - i * RUN, TOP_Y - (i + 0.5) * RISE - 0.05, Z0);
      this.raw(r, old);
    }
    // and the last arch, which looks out into nothing they made
    const wide = [new THREE.Vector2(1.9, 0), new THREE.Vector2(1.9, 3.4), new THREE.Vector2(-1.9, 3.4), new THREE.Vector2(-1.9, 0)];
    const e = slab(portal(wide, archPath(half - 0.06, 1.34, 0.96)), 0.42);
    e.translate(LINE_X + 0.2, FOOT_Y, Z0);
    this.raw(e, old, true);
  }

  /** The dry wall in front of the door. Whoever laid it was in a hurry, and it stands a hand proud of the rest. */
  private buildPatch(): THREE.InstancedMesh {
    const rows = 9;
    const boxes: Array<{ p: THREE.Vector3; s: THREE.Vector3; r: number }> = [];
    let y = 0;
    for (let r = 0; r < rows; r++) {
      const h = 0.23 + texHash(r, 5) * 0.09;
      const n = 3 + (r % 2);
      // The ends are ragged, and shallower, so that there is no black edge down the side of it
      const last = 0.78 + texHash(r, 31) * 0.1;
      let z = -0.78 - texHash(r, 30) * 0.1;
      for (let i = 0; i < n; i++) {
        const w = (1.6 / n) * (0.86 + texHash(r, i) * 0.28);
        const deep = i === 0 || i === n - 1 ? 0.09 + texHash(r, i + 9) * 0.06 : 0.2 + texHash(r, i + 9) * 0.04;
        const zz = Math.min(last, i < n - 1 ? z + w : last);
        boxes.push({ p: V(0.01 + deep / 2 + texHash(i, r) * 0.03, y + h / 2, (z + zz) / 2), s: V(deep, h - 0.012, zz - z - 0.012), r: (texHash(i + 3, r) - 0.5) * 0.05 });
        z = zz;
      }
      y += h;
    }
    const uv = new THREE.BoxGeometry(1, 1, 1);
    const at = uv.attributes.uv;
    for (let i = 0; i < at.count; i++) at.setXY(i, at.getX(i) * 0.3 + 0.13 * Math.floor(i / 4), at.getY(i) * 0.24 + 0.31 * Math.floor(i / 4));
    const mat = new THREE.MeshStandardMaterial({ map: Tex.dabs().texture, color: 0xc4c4c4, roughness: 0.95 });
    const mesh = new THREE.InstancedMesh(uv, mat, boxes.length);
    mesh.frustumCulled = false;
    const order = [...boxes.keys()].sort((a, b) => {
      // The middle goes first, low down where the water has been at it; the sides and the top hold out
      const w = (i: number) => Math.abs(boxes[i].p.z) * 1.1 + Math.abs(boxes[i].p.y - 0.75) * 0.8 + texHash(i, 2) * 0.25;
      return w(a) - w(b);
    });
    order.forEach((i, k) => {
      const b = boxes[i];
      const home = new THREE.Matrix4().compose(
        V(WALL_X, TOP_Y, Z0).add(b.p),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(b.r, 0, b.r)),
        b.s,
      );
      const j = k % 24;
      const layer = Math.floor(k / 12);
      const spin = new THREE.Quaternion().setFromEuler(new THREE.Euler(texHash(k, 1) * 0.7, texHash(k, 4) * 6, texHash(k, 6) * 0.7));
      const rest = new THREE.Matrix4().compose(
        V(-2.84 + (texHash(k, 8) - 0.5) * 0.2, TOP_Y + 0.1 + layer * 0.17, -7.02 + ((j % 6) / 5) * 1.0 + (texHash(k, 3) - 0.5) * 0.12),
        spin,
        b.s,
      );
      this.stones[i] = { home, rest, turn: Math.min(Below.PULLS - 1, Math.floor((k / boxes.length) * Below.PULLS)), t: 0 };
      mesh.setColorAt(i, new THREE.Color().setScalar(0.66 + texHash(i, 12) * 0.42));
    });
    this.group.add(mesh);
    const wall = new THREE.Object3D();
    wall.position.set(WALL_X + 0.1, TOP_Y + 1.25, Z0);
    const heap = new THREE.Object3D();
    heap.position.set(-2.84, TOP_Y + 0.3, -6.5);
    this.group.add(wall, heap);
    const box = (id: string, o: THREE.Object3D, h: THREE.Vector3, on: () => boolean) =>
      this.collision.addDynamicBox({
        id,
        halfExtents: h,
        enabled: on,
        getMatrixWorld: () => {
          o.updateWorldMatrix(true, false);
          return o.matrixWorld;
        },
      });
    box('dry_wall', wall, V(0.12, 1.25, 0.8), () => this.pulled < Below.PULLS);
    box('dry_heap', heap, V(0.34, 0.35, 0.62), () => this.pulled >= Below.PULLS);
    return mesh;
  }

  private buildCasks(): void {
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const staves = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12), this._woodIn);
      g.add(staves);
      for (const y of [-0.3, -0.05, 0.3]) {
        const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.315, 0.315, 0.06, 12), this._ironIn);
        hoop.position.y = y;
        g.add(hoop);
      }
      g.traverse((o) => {
        o.castShadow = true;
        o.receiveShadow = true;
      });
      this.group.add(g);
      this.casks.push(g);
      const still = new THREE.Matrix4();
      this.collision.addDynamicBox({
        id: `cask_${i}`,
        halfExtents: V(0.3, 0.45, 0.3),
        enabled: () => !this.rolling[i],
        getMatrixWorld: () => {
          // Upright whatever it is doing, or a rolling cask would throw him across the room
          g.parent!.updateWorldMatrix(true, false);
          return still.copy(g.parent!.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(g.position.x, g.position.y, g.position.z));
        },
      });
    }
  }

  /** Salt water, come in under the wall. */
  private buildWet(): THREE.Mesh {
    const size = 128;
    const px = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const edge = 0.5 + 0.17 * Math.sin(v * 9 + 1) + 0.08 * Math.sin(v * 23) + 0.05 * Math.sin(u * 31 + v * 17);
        const side = Math.min(1, Math.min(v, 1 - v) * 7);
        const a = THREE.MathUtils.smoothstep(edge * (0.55 + 0.45 * side) - u, 0, 0.07) * side;
        px.set([255, 255, 255, Math.round(a * 235)], (y * size + x) * 4);
      }
    }
    const map = new THREE.DataTexture(px, size, size);
    map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 1.7).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map, color: 0x0a1015, roughness: 0.12, metalness: 0.4, transparent: true, depthWrite: false }),
    );
    m.position.set(WALL_X + 1.18, TOP_Y + 0.012, Z0);
    this.group.add(m);
    return m;
  }

  // ------------------------------------------------------------------ the rock

  /** The carved part, made by tools/below/carve.py, and its grain, drawn by tools/below/grain.py. */
  public async load(url: (path: string) => string): Promise<void> {
    const [{ scene }] = await Promise.all([new GLTFLoader().loadAsync(url('assets/models/below.glb')), loadGrain(url)]);
    const wall = caveMaterial('wall');
    const pale = caveMaterial('hide', 0.85);
    const small = caveMaterial('hide', 0.4);
    const weed = caveMaterial('weed');
    const made: Record<string, THREE.Material> = { rock: wall, weed, roots: small, faces: caveMaterial('hide', 0.4, 1, 'BREATHES'), hands: small, posts: small, late: small, worm: caveMaterial('hide', 0.4, 1, 'CRAWLS'), boots: small };
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const m of meshes) {
      this.cave.add(m);
      m.updateWorldMatrix(true, false);
      if (m.name === 'walk') {
        // For feet and shoulders only
        this.collision.addMeshTriangles(m, m.matrixWorld);
        m.removeFromParent();
        m.geometry.dispose();
        continue;
      }
      m.material = made[m.name.replace(/_\d$/, '')] ?? pale;
      m.matrixAutoUpdate = false;
      if (m.name === 'late') this.late = m;
    }
    // The bed and the row of boots are too fine to be walked against piece by piece
    const block = (at: THREE.Vector3, size: THREE.Vector3, sees = false) => {
      this.cave.updateWorldMatrix(true, false);
      this.collision.addBox(size, at, this.cave.matrixWorld, sees);
    };
    block(V(-26.95, -9.95, -2.3), V(1.24, 1.0, 2.36));
    block(V(-28.7, -10.6, -30.05), V(2.9, 0.5, 0.5));
    block(V(-37.2, -10.6, -33.0), V(5, 4, 1.4));
    block(Below.SEAT.clone().add(V(0.35, -0.9, 0)), V(2.1, 2.2, 2.0));
    const water = new THREE.Mesh(new THREE.PlaneGeometry(6, 8).rotateX(-Math.PI / 2), caveMaterial('water'));
    water.position.set(-37.4, Below.WATER_Y, -34.2);
    this.cave.add(water);
  }

  /** From the fourth day there is one post more by the mouth than there was. */
  public oneMore(on: boolean): void {
    if (this.late) this.late.visible = on;
  }

  /** The only light there is: where the flame is, and how it burns. */
  public light(flame: THREE.PointLight): void {
    flame.getWorldPosition(caveLight.uLamp.value);
    caveLight.uFlame.value = flame.intensity / 5.8;
  }

  // --------------------------------------------------------------- what is done

  /** Drops the stones of one pull; returns true when the wall is down. */
  public pullStones(n: number): boolean {
    this.pulled = Math.max(this.pulled, n);
    return this.pulled >= Below.PULLS;
  }

  /** The wall as it was found, or as he has left it. */
  public setCleared(on: boolean): void {
    this.pulled = on ? Below.PULLS : 0;
    for (const s of this.stones) s.t = on ? 1 : 0;
    this.poseStones();
    this.door.set(on ? 'open' : 'walled');
    this.wet.visible = false;
    this.casks.forEach((_, i) => this.setCask(i, on ? 1 : 0));
  }

  public setWet(on: boolean): void {
    this.wet.visible = on;
  }

  /** k: 0 where the last man left it, 1 where Christopher puts it. */
  public setCask(i: number, k: number): void {
    const g = this.casks[i];
    const a = Below.CASK_FROM[i];
    const b = Below.CASK_TO[i];
    const e = k * k * (3 - 2 * k);
    // Down first if it stands on another, then along the middle of the room
    const drop = i === 2 ? Math.min(1, e / 0.3) : 1;
    const go = i === 2 ? Math.max(0, (e - 0.3) / 0.7) : e;
    // Along the walls, not through the man who is moving it
    const mid = V(-5.5, 0.453, i === 2 ? 1.45 : -1.35);
    this.rolling[i] = k > 0 && k < 1;
    const p = a.clone().lerp(mid, go).lerp(mid.clone().lerp(b, go), go);
    if (i === 2) {
      p.x += 0.75 * drop * (1 - go);
      p.y = THREE.MathUtils.lerp(a.y, b.y, drop * drop);
    }
    p.y += 0.035 * Math.sin(Math.min(1, go * 1.02) * Math.PI);
    g.position.set(2.7 + p.x, TOP_Y + p.y, -8 + p.z);
    const lean = 0.2 * Math.sin(go * Math.PI);
    const roll = go * 13 * (i === 1 ? -1 : 1);
    g.rotation.set(lean * Math.cos(roll), roll, lean * Math.sin(roll), 'XZY');
  }

  private readonly q0 = new THREE.Quaternion();
  private readonly q1 = new THREE.Quaternion();
  private readonly p0 = new THREE.Vector3();
  private readonly p1 = new THREE.Vector3();
  private readonly s0 = new THREE.Vector3();

  private poseStones(): void {
    const m = new THREE.Matrix4();
    this.stones.forEach((s, i) => {
      s.home.decompose(this.p0, this.q0, this.s0);
      s.rest.decompose(this.p1, this.q1, this.s0);
      const k = s.t;
      const along = k * k * (3 - 2 * k);
      this.p0.lerp(this.p1, along);
      this.p0.y = THREE.MathUtils.lerp(s.home.elements[13], s.rest.elements[13], k * k) + 0.12 * Math.sin(k * Math.PI);
      this.rough.setMatrixAt(i, m.compose(this.p0, this.q0.slerp(this.q1, along), this.s0));
    });
    this.rough.instanceMatrix.needsUpdate = true;
  }

  public update(dt: number): boolean {
    this.door.update(dt);
    caveLight.uTime.value += dt;
    let moved = false;
    this.stones.forEach((s, i) => {
      if (s.turn >= this.pulled || s.t >= 1) return;
      s.t = Math.min(1, s.t + dt / (0.55 + texHash(i, 21) * 0.5));
      moved = true;
    });
    if (moved) this.poseStones();
    return moved;
  }

  /** Whatever moves, whose grain has to be fixed to it. */
  public loose(): THREE.Object3D[] {
    return [this.door.hinge, ...this.casks];
  }

  /** Nothing in the rock is drawn unless he is on the stair to it. */
  public show(on: boolean): void {
    this.cave.visible = on;
  }

  /** Puts something down there with the rest. */
  public hold(o: THREE.Object3D): void {
    this.cave.add(o);
  }
}

export function warmBelow(): void {
  AudioEngine.warm([
    ...['stones1', 'stones2', 'stones3', 'cask', 'bolt1', 'bolt2', 'archdoor', 'archshut', 'bail1', 'bail2', 'bail3', 'breathing', 'drip1', 'drip2'],
    ...['void', 'step_weed1', 'step_weed2', 'step_weed3', 'step_weed4', 'step_weed5', 'settle1', 'settle2', 'drag1', 'drag2', 'moan1', 'moan2', 'cellar'],
  ]);
}
