import * as THREE from 'three';
import type { CollisionWorld } from './physics';
import { FENCE } from './fence';
import { fit, Placer, shapeOf, Strewer, stuffOf } from './fittings';
import type { WindState } from './windPhysics';

/**
 * What lies on the island: about the light the dry wall, the slabs, the boat that has not been launched; and beyond it
 * what is on Eilean Mor in truth, as visitors and the survey of its monuments describe it: Saint Flannan's chapel under
 * the station wall, the two bothies of the Clan MacPhail on ground full of puffin burrows, beds of dark gneiss with
 * white veins in them, thrift, and grass that nothing has grazed close since the sheep.
 * It is laid out in the tower's own space, like the rooms, and stands on whatever height the turf has there.
 */
const X0 = -58;
const X1 = 52;
const Z0 = -82;
const Z1 = 24;
const CELL = 0.5;
const NX = (X1 - X0) / CELL + 1;
const NZ = (Z1 - Z0) / CELL + 1;
/** The side of a square of country that is drawn or left out as one. */
const PLOT = 12;
const TRACT = 24;

/** The height of the turf round the tower, worked out once. Asking the rock for it ray by ray would take seconds. */
class Turf {
  private readonly y = new Float32Array(NX * NZ).fill(-Infinity);

  constructor(meshes: readonly THREE.Mesh[], toTower: THREE.Matrix4) {
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const m = new THREE.Matrix4();
    for (const mesh of meshes) {
      m.multiplyMatrices(toTower, mesh.matrixWorld);
      const p = mesh.geometry.getAttribute('position');
      const ix = mesh.geometry.getIndex();
      const count = ix ? ix.count : p.count;
      for (let t = 0; t < count; t += 3) {
        a.fromBufferAttribute(p, ix ? ix.getX(t) : t).applyMatrix4(m);
        b.fromBufferAttribute(p, ix ? ix.getX(t + 1) : t + 1).applyMatrix4(m);
        c.fromBufferAttribute(p, ix ? ix.getX(t + 2) : t + 2).applyMatrix4(m);
        const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
        if (Math.abs(d) < 1e-9) continue;
        const i0 = Math.max(0, Math.ceil((Math.min(a.x, b.x, c.x) - X0) / CELL));
        const i1 = Math.min(NX - 1, Math.floor((Math.max(a.x, b.x, c.x) - X0) / CELL));
        const j0 = Math.max(0, Math.ceil((Math.min(a.z, b.z, c.z) - Z0) / CELL));
        const j1 = Math.min(NZ - 1, Math.floor((Math.max(a.z, b.z, c.z) - Z0) / CELL));
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const x = i * CELL + X0;
            const z = j * CELL + Z0;
            const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d;
            const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
            if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
            const y = a.y * u + b.y * v + c.y * (1 - u - v);
            if (y > this.y[j * NX + i]) this.y[j * NX + i] = y;
          }
        }
      }
    }
  }

  /** Null where there is none, or where a building stands. */
  public at(x: number, z: number): number | null {
    const u = (x - X0) / CELL;
    const v = (z - Z0) / CELL;
    const i = Math.floor(u);
    const j = Math.floor(v);
    if (i < 0 || j < 0 || i >= NX - 1 || j >= NZ - 1) return null;
    const q = [this.y[j * NX + i], this.y[j * NX + i + 1], this.y[(j + 1) * NX + i], this.y[(j + 1) * NX + i + 1]];
    if (q.some((y) => !Number.isFinite(y))) return null;
    const fx = u - i;
    const fz = v - j;
    return (q[0] * (1 - fx) + q[1] * fx) * (1 - fz) + (q[2] * (1 - fx) + q[3] * fx) * fz;
  }

  public steep(x: number, z: number): number {
    const e = 0.5;
    const q = [this.at(x - e, z), this.at(x + e, z), this.at(x, z - e), this.at(x, z + e)];
    if (q.some((y) => y === null)) return 9;
    return Math.hypot(q[1]! - q[0]!, q[3]! - q[2]!) / (2 * e);
  }
}

let seed = 14;
const rnd = (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const between = (a: number, b: number) => a + (b - a) * rnd();

/** A few broad blades. Anything finer would be a crawl of specks at this resolution, and not grass. */
/** A tuft, and the same with every other blade and those the broader, for where a blade is less than a point of the picture. */
function tuft(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const all = tuftOf();
  return [blades(all, 1), blades(all, 1.75)];
}

interface Blade {
  a: number;
  lean: number;
  h: number;
  w: number;
  own: number;
}

function tuftOf(): Blade[] {
  return Array.from({ length: 9 }, (_, k) => ({ a: (k / 9) * Math.PI * 2 + between(-0.3, 0.3), lean: between(0.10, 0.24), h: between(0.12, 0.30), w: between(0.013, 0.021), own: between(0.8, 1.1) }));
}

function blades(all: Blade[], broad: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const tone: number[] = [];
  for (let k = 0; k < all.length; k += broad > 1 ? 2 : 1) {
    const { a, lean, h, own } = all[k];
    const w = all[k].w * broad;
    const at = [Math.sin(a) * 0.07, Math.cos(a) * 0.07];
    const side = [Math.cos(a) * w, -Math.sin(a) * w];
    const mid = [at[0] + Math.sin(a) * lean * 0.4, h * 0.62, at[1] + Math.cos(a) * lean * 0.4];
    const tip = [at[0] + Math.sin(a) * lean, h, at[1] + Math.cos(a) * lean];
    const l = [at[0] - side[0], -0.05, at[1] - side[1]];
    const r = [at[0] + side[0], -0.05, at[1] + side[1]];
    const ml = [mid[0] - side[0] * 0.8, mid[1], mid[2] - side[1] * 0.8];
    const mr = [mid[0] + side[0] * 0.8, mid[1], mid[2] + side[1] * 0.8];
    for (const [p, t] of [[l, 0.5], [r, 0.5], [mr, 0.8], [l, 0.5], [mr, 0.8], [ml, 0.8], [ml, 0.8], [mr, 0.8], [tip, 1]] as Array<[number[], number]>) {
      pos.push(...p);
      nrm.push(Math.sin(a) * 0.3, 0.95, Math.cos(a) * 0.3); // lit as the ground it grows from is lit
      tone.push(t * own, t * own, t * own);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(tone, 3));
  return g;
}

const wind = { uGust: { value: 0 }, uTime: { value: 0 }, uAway: { value: new THREE.Vector2(1, 0) } };

function blown(m: THREE.MeshStandardMaterial, kind: 'grass' | 'cloth'): THREE.MeshStandardMaterial {
  m.customProgramCacheKey = () => `blown_${kind}`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, wind);
    if (kind === 'grass') {
      // Both sides of a blade are lit alike, or half of every tuft is black and the other half white
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
      );
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uGust;\nuniform float uTime;\nuniform vec2 uAway;')
      .replace(
        '#include <begin_vertex>',
        kind === 'grass'
          ? `#include <begin_vertex>
          vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float far = distance(root, cameraPosition);
          transformed *= 1.0 - smoothstep(11.0, 17.0, far); // it sinks into the turf before it gets too small to hold still
          float tall = max(0.0, transformed.y);
          float sway = uGust * (0.75 + 0.45 * sin(uTime * 2.1 - dot(root.xz, uAway) * 0.8) + 0.2 * sin(uTime * 5.3 + root.x * 3.0));
          vec2 push = (inverse(mat3(modelMatrix) * mat3(instanceMatrix)) * vec3(uAway.x, 0.0, uAway.y)).xz;
          transformed.xz += push * sway * tall * tall * 2.4;
          transformed.y -= sway * tall * tall * 0.5;`
          : `#include <begin_vertex>
          float drop = max(0.0, 2.05 - transformed.y);
          float run = dot(transformed.xz, vec2(0.64, 0.77));
          vec2 push = (inverse(mat3(modelMatrix)) * vec3(uAway.x, 0.0, uAway.y)).xz;
          float belly = uGust * (0.34 + 0.12 * sin(uTime * 1.7 + run * 1.3));
          float flap = uGust * 0.10 * sin(uTime * 5.2 - drop * 3.0 + run * 4.0);
          transformed.xz += push * (belly * drop * drop * 0.55 + flap * drop);
          transformed.y += belly * drop * drop * 0.16;`,
      );
  };
  return m;
}

interface Plot {
  x: number;
  z: number;
  /** Grass and pebbles: gone at a few paces. */
  small: THREE.Object3D[];
  /** The grass alone, thinner, from a few paces on. */
  thin: THREE.Object3D[];
  /** And in full. */
  full: THREE.Object3D[];
}

/** A wider square, for what is seen from farther off. */
interface Tract {
  x: number;
  z: number;
  /** Thrift, burrows. */
  low: THREE.Object3D[];
  stones: THREE.Object3D[];
}

/** A thing in two makes: every stone with its worn edges for close by, and plain ones for far off. */
interface Pair {
  near: THREE.Object3D[];
  far: THREE.Object3D[];
  close: boolean;
  spots: ReadonlyArray<readonly [number, number]>;
  from: number;
}

/** By its layer, so that the shadows, which are the same either way, are not made again for it. */
const drawn = (o: THREE.Object3D, on: boolean) => {
  o.layers.mask = on ? 1 : 0;
};

type Line = ReadonlyArray<readonly [number, number]>;
const lineTo = (x: number, z: number, line: Line): number => {
  let d = 999;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i];
    const dx = line[i + 1][0] - ax;
    const dz = line[i + 1][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / Math.max(1e-6, dx * dx + dz * dz)));
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return d;
};

const TROD: Line = [[3.5, 6.5], [1.1, 5.6], [0.1, 4.7]];
const ROUND: Line = [[-0.9, 5.3], [-3.2, 5.2], [-5, 3.4], [-5.6, 0.6], [-5.4, -2.6], [-4.6, -5.6], [-3, -8], [-1.2, -10], [-0.8, -12.4]];
/** Out by the gap in the wall, past the chapel to its door, and on to the bothies. */
const OUT: Line = [[-0.8, -12.4], [-3.4, -18], [-4.6, -25], [-3.4, -31], [-13, -37], [-24, -42.5], [-27.6, -42]];
const BOTHY_A = { x: -30, z: -45, yaw: 40 };
const BOTHY_B = { x: -21.6, z: -49, yaw: 25 };
const CAIRN = { x: -39, z: -56 };

export class Grounds {
  public readonly group = new THREE.Group();
  private readonly plots = new Map<string, Plot>();
  private readonly tracts = new Map<string, Tract>();
  private readonly pairs: Pair[] = [];
  private readonly eye = new THREE.Vector3();

  constructor(collision: CollisionWorld, tower: THREE.Matrix4, terrain: readonly THREE.Mesh[], walk: readonly THREE.Vector3[], chapelAt: THREE.Vector3) {
    this.group.applyMatrix4(tower);
    this.group.updateMatrixWorld(true);
    const inv = tower.clone().invert();
    const turf = new Turf(terrain, inv);
    const path: Line = walk.map((p) => p.clone().applyMatrix4(inv)).map((p) => [p.x, p.z] as const);
    const chapel = chapelAt.clone().applyMatrix4(inv);
    const block = (x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) =>
      collision.addBox(new THREE.Vector3(w, h, d), new THREE.Vector3(), this.group.matrixWorld.clone().multiply(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y + h / 2, z)), false);

    const yard = fit('yard', 1);
    const here = yard.children.length > 0;
    for (const o of yard.children) o.castShadow = !/slate|wall/.test(o.name);
    this.group.add(yard);
    for (let k = 0; k < 8; k++) {
      const part = (x: number, z: number) => Number(x > 0) + 2 * Number(z > -1) + 4 * Number(Math.abs(x) > Math.abs(z + 1));
      const spots = FENCE.filter(([x, z]) => part(x, z) === k).map(([x, z]) => [x, z] as const);
      // The slabs on the way round the tower are of these parts too
      this.pair(`yard${k}`, new THREE.Matrix4(), spots.concat([...TROD, ...ROUND].filter(([x, z]) => part(x, z) === k)), 7);
    }
    if (here) {
      // Knee high where it has fallen, and even there it is not to be climbed: a man alone does not risk an ankle
      for (const [x, z, yaw] of FENCE) block(x, -0.6, z, 0.5, 2.2, 1.12, (yaw * Math.PI) / 180);
      block(-8.2, 0, -3.6, 1.7, 1.9, 4.2, (14 * Math.PI) / 180);
      block(-2.1, 0, -4.85, 0.62, 1.9, 2.7);
      block(-3.9, 0, 7.6, 1.6, 1.9, 0.8);
      block(-3.6, 0, 3.7, 1.0, 1.9, 1.0);
      block(-6.2, 0, 7.0, 0.25, 2.2, 0.25);
      block(-9.4, 0, 3.2, 0.25, 2.2, 0.25);
      block(7.6, 0, 6.3, 0.25, 3, 0.25);
    }

    const wash = fit('wash', 1, { linen: blown((stuffOf('linen', 1) as THREE.MeshStandardMaterial).clone(), 'cloth') });
    for (const o of wash.children) {
      o.castShadow = true;
      o.frustumCulled = false;
    }
    this.group.add(wash);

    // --- chapel, bothies, cairn
    const stand = (x: number, z: number, yaw: number, sink = 0) => new THREE.Matrix4().makeRotationY((yaw * Math.PI) / 180).setPosition(x, (turf.at(x, z) ?? 0) - sink, z);
    if (here) {
      this.pair('chapel', inv.clone().multiply(new THREE.Matrix4().setPosition(chapelAt)), [[chapel.x, chapel.z]], 9.5);
      for (const [name, b, r] of [['bothya', BOTHY_A, 2.0], ['bothyb', BOTHY_B, 1.75]] as const) {
        const m = stand(b.x, b.z, b.yaw, 0.05);
        this.pair(name, m, [[b.x, b.z]], 9);
        for (const o of fit(name, 1).children) if (o.name.endsWith('_dark')) {
          o.applyMatrix4(m);
          this.group.add(o);
        }
        const y = turf.at(b.x, b.z) ?? 0;
        for (const t of [0, 45]) block(b.x, y - 0.4, b.z, r * 1.75, 3.2, r * 1.75, ((b.yaw + t) * Math.PI) / 180);
        const a = (b.yaw * Math.PI) / 180;
        block(b.x + Math.sin(a) * (r + 0.4), y - 0.4, b.z + Math.cos(a) * (r + 0.4), 1.45, 2.6, 1.3, a);
      }
      this.pair('cairn', stand(CAIRN.x, CAIRN.z, 20), [[CAIRN.x, CAIRN.z]], 7.5);
      block(CAIRN.x, (turf.at(CAIRN.x, CAIRN.z) ?? 0) - 0.4, CAIRN.z, 1.5, 2.6, 1.5);
    }

    // --- where nothing is to grow or lie
    const feet = (x: number, z: number) => Math.min(lineTo(x, z, TROD), lineTo(x, z, ROUND), lineTo(x, z, OUT));
    const onWalk = (x: number, z: number) => (z < 0 ? 99 : lineTo(x, z, path));
    const built = (x: number, z: number, m: number) =>
      Math.hypot(x, z) < 3.75 + m ||
      (Math.abs(x) < 1.62 + m && z < 0 && z > -6.5 - m) ||
      (x > 2.2 - m && x < 6.6 + m && z > -6.7 - m && z < 2.05 + m) ||
      (x < -1.6 && x > -2.6 - m && z > -6.3 && z < -3.3) ||
      Math.hypot((x + 8.2) / 0.8, (z + 3.6) / 2) < 1 + m * 0.5 ||
      (Math.abs(x - chapel.x) < 1.85 + m && Math.abs(z - chapel.z) < 2.3 + m) ||
      Math.hypot(x - chapel.x + 0.6, z - chapel.z + 4) < 0.6 + m ||
      Math.hypot(x - BOTHY_A.x, z - BOTHY_A.z) < 2.15 + m ||
      Math.hypot(x - BOTHY_B.x, z - BOTHY_B.z) < 1.8 + m ||
      Math.hypot(x - CAIRN.x, z - CAIRN.z) < 0.9 + m;
    const inYard = (x: number, z: number) => x > -11 && x < 10.4 && z > -11.3 && z < 9;

    // --- stones, scanned, sunk to their waists; and beds of the rock itself
    const heaps = new Map<Tract, { placer: Placer; strewn: Strewer; low: Strewer }>();
    const heap = (x: number, z: number) => {
      const p = this.tract(x, z);
      let h = heaps.get(p);
      if (!h) heaps.set(p, (h = { placer: new Placer(), strewn: new Strewer(), low: new Strewer() }));
      return h;
    };
    const names = ['1', '2', '3', '4', '5', '6'];
    const lay = (name: string, x: number, z: number, scale: number, sink: number, solid: boolean) => {
      const y = turf.at(x, z);
      if (y === null) return;
      const yaw = rnd() * Math.PI * 2;
      heap(x, z).placer.put(name, x, y - sink * scale, z, { turn: new THREE.Euler(between(-0.12, 0.12), yaw, between(-0.12, 0.12), 'YXZ'), scale, tone: between(0.72, 1) });
      if (solid) block(x, y - 0.4, z, scale * 1.5, 2.2, scale * 1.5, yaw);
    };
    for (const [name, x, z, scale, sink, solid] of [
      ['rock5', -10.0, 10.2, 1.1, 0.24, true], ['rock2', 12.9, -4.4, 1.15, 0.6, true], ['rock3', 9.0, 8.7, 0.8, 0.45, true], ['rock6', -6.9, -8.6, 0.72, 0.2, true],
      ['boulder', 8.6, -9.9, 0.7, 0.3, true], ['rock4', 7.8, 3.6, 0.6, 0.18, false], ['rock1', -13.6, -6.2, 1.0, 0.5, true], ['rock2', -13.4, 6.4, 0.95, 0.6, true],
      ['rock6', 6.3, 9.1, 0.8, 0.22, true], ['rock4', -5.9, 10.4, 0.9, 0.16, true], ['rock5', 3.6, -13.8, 0.95, 0.24, true], ['rock3', -8.4, -13.0, 1.0, 0.45, true],
      ['rock1', 13.4, 5.2, 0.9, 0.5, true],
    ] as Array<[string, number, number, number, number, boolean]>) lay(name, x, z, scale, sink, solid);
    for (let i = 0; i < 70; i++) {
      const x = between(-16, 16);
      const z = between(-16, 14);
      if (built(x, z, 0.5) || feet(x, z) < 0.9 || onWalk(x, z) < 1.8) continue;
      const s = turf.steep(x, z);
      if (s > 2.2 || (s < 0.12 && rnd() < 0.75)) continue; // they work out of the slopes first
      lay(`pock${names[Math.floor(rnd() * 6)]}`, x, z, between(0.16, 0.46), 0.2, false);
    }
    /** Somewhere on the island outside the wall, or null. `edge`: how near the brink, 0 the middle .. 1. */
    const wild = (gap: number): { x: number; z: number; y: number; steep: number } | null => {
      const x = between(X0 + 2, X1 - 2);
      const z = between(Z0 + 2, Z1 - 2);
      if (inYard(x, z)) return null;
      const y = turf.at(x, z);
      if (y === null || y < -7.6 || built(x, z, gap) || feet(x, z) < gap + 0.5 || onWalk(x, z) < gap + 1.4) return null;
      return { x, z, y, steep: turf.steep(x, z) };
    };
    const rim = (x: number, z: number) => {
      let n = 0;
      for (let a = 0; a < 6; a++) {
        const y = turf.at(x + Math.sin(a * 1.047) * 5, z + Math.cos(a * 1.047) * 5);
        if (y === null || y < -8) n += 1;
      }
      return n / 6;
    };
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const set = (x: number, y: number, z: number, rx: number, ry: number, rz: number, s: number) =>
      m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));

    if (here) {
      // The beds all dip one way, for they are one rock: long low ribs of it, coming up through the turf in lines
      const strike = 0.5;
      for (let i = 0, n = 0; i < 900 && n < 17; i++) {
        const w = wild(3.2);
        if (!w || w.steep > 0.6) continue;
        n += 1;
        const run = 1 + Math.floor(rnd() * 3);
        for (let k = 0; k < run; k++) {
          const x = w.x + Math.cos(strike) * k * 2.3 + between(-0.3, 0.3);
          const z = w.z - Math.sin(strike) * k * 2.3 + between(-0.3, 0.3);
          const y = turf.at(x, z);
          if (y === null || y < -7.6 || built(x, z, 1.6) || feet(x, z) < 1.8 || inYard(x, z) || onWalk(x, z) < 3) continue;
          const s = between(0.75, 1.35);
          const yaw = strike + between(-0.14, 0.14);
          heap(x, z).strewn.put(`crag${Math.floor(rnd() * 4)}`, set(x, y - 0.12 * s, z, 0, yaw, 0, s), between(0.8, 1.05));
          block(x, y - 0.6, z, 2.7 * s, 2.5, 1.7 * s, yaw);
          for (let j = 0; j < 5; j++) lay(`pock${names[Math.floor(rnd() * 6)]}`, x + between(-2.4, 2.4), z + between(-2.4, 2.4), between(0.12, 0.36), 0.2, false);
        }
      }
      for (let i = 0, n = 0; i < 2600 && n < 420; i++) {
        const w = wild(0.5);
        if (!w || w.steep > 2.4) continue;
        const brink = rim(w.x, w.z);
        if (rnd() > 0.12 + brink * 1.5 + Math.min(0.6, w.steep)) continue;
        n += 1;
        const big = brink > 0.1 && rnd() < 0.13;
        if (big) lay(`rock${names[Math.floor(rnd() * 6)]}`, w.x, w.z, between(0.7, 1.25), 0.4, true);
        else lay(`pock${names[Math.floor(rnd() * 6)]}`, w.x, w.z, between(0.16, 0.55), 0.2, false);
      }
      // Burrows: under the bothies the ground is rotten with them, and along the slopes toward the sea
      for (let i = 0, n = 0; i < 5000 && n < 170; i++) {
        const near = i % 3 !== 0;
        const a = rnd() * 6.283;
        const d = 3 + 11 * Math.sqrt(rnd());
        const at = near ? { x: BOTHY_A.x + 3 + Math.sin(a) * d, z: BOTHY_A.z - 1 + Math.cos(a) * d } : wild(0.7);
        if (!at) continue;
        const { x, z } = at;
        const y = turf.at(x, z);
        if (y === null || y < -7.6 || built(x, z, 0.7) || feet(x, z) < 0.8) continue;
        const s = turf.steep(x, z);
        if (s > 0.9 || (!near && s < 0.14 && rim(x, z) < 0.15)) continue;
        n += 1;
        const gx = (turf.at(x + 0.5, z) ?? y) - (turf.at(x - 0.5, z) ?? y);
        const gz = (turf.at(x, z + 0.5) ?? y) - (turf.at(x, z - 0.5) ?? y);
        const yaw = s > 0.06 ? Math.atan2(-gx, -gz) : rnd() * 6.283; // they open downhill
        heap(x, z).low.put('burrow', set(x, y + 0.01, z, Math.atan(s), yaw, 0, between(0.75, 1.15)), between(0.75, 1));
      }
      for (let i = 0, n = 0; i < 9000 && n < 560; i++) {
        const w = wild(0.25);
        if (!w || w.steep > 1.4) continue;
        const brink = rim(w.x, w.z);
        const drift = Math.sin(w.x * 0.45 + Math.sin(w.z * 0.31) * 2) * Math.sin(w.z * 0.38 + Math.sin(w.x * 0.27) * 1.7);
        if (rnd() > (brink > 0.1 ? 0.9 : 0.1) * THREE.MathUtils.smoothstep(drift, -0.1, 0.45)) continue;
        n += 1;
        heap(w.x, w.z).low.put(`thrift${n % 2}`, set(w.x, w.y, w.z, between(-0.1, 0.1), rnd() * 6.283, between(-0.1, 0.1), between(0.6, 1.4)), between(0.75, 1.05));
      }
      for (const [x, z, yaw] of [[14.5, -21, 60], [-17.5, -33, 200], [23, -47, 10]]) {
        const y = turf.at(x, z);
        if (y !== null) heap(x, z).low.put('bones', set(x, y, z, 0, (yaw * Math.PI) / 180, 0, 1));
      }
      // Slabs still show, here and there, on the way to the chapel
      let run = 0;
      for (let i = 0; i + 1 < 4; i++) {
        const [ax, az] = OUT[i];
        const [bx, bz] = OUT[i + 1];
        const l = Math.hypot(bx - ax, bz - az);
        for (let t = 0; t < l; t += 0.72) {
          run += 1;
          if (run % 9 > 5 || rnd() < 0.2) continue;
          const x = ax + ((bx - ax) * t) / l + between(-0.14, 0.14);
          const z = az + ((bz - az) * t) / l + between(-0.14, 0.14);
          const y = turf.at(x, z);
          if (y === null) continue;
          const g = [(turf.at(x, z + 0.4) ?? y) - (turf.at(x, z - 0.4) ?? y), (turf.at(x + 0.4, z) ?? y) - (turf.at(x - 0.4, z) ?? y)];
          heap(x, z).strewn.put(`pebble${run % 3}`, m.compose(new THREE.Vector3(x, y - 0.03, z), q.setFromEuler(e.set(-Math.atan(g[0] / 0.8), between(-0.4, 0.4), Math.atan(g[1] / 0.8), 'XZY')), new THREE.Vector3(2.4, 0.75, 2.9)), 0.95);
        }
      }
    }
    // --- and what the keeper has left lying
    heap(6.98, 1.35).placer
      .put('cask', 6.98, -0.02, 1.35, { size: [0.72, 1.1, 0.72], yaw: 30, tone: 0.85 })
      .put('bucket', 7.0, 0, 0.55, { yaw: 60 })
      .put('crate', 1.75, 0, 4.25, { yaw: -24, scale: 1 });
    heap(6.86, -3.5).placer.put('ladder', 6.86, 0.03, -3.5, { turn: new THREE.Euler(0, 0, 0.02), scale: 1.05 });
    heap(-4.6, -8.9).placer
      .put('wreck', -4.6, 0, -8.9, { yaw: 40 })
      .put('staves', -5.6, 0, -9.3, { yaw: 110 })
      .put('spade', -2.75, -0.12, -3.25, { turn: new THREE.Euler(Math.PI, 0.6, 0.06, 'YXZ') })
      .put('basket', -2.6, 0, -6.55, { yaw: 25, scale: 1.4 });
    heap(-7.2, 0.7).placer
      .put('driftwood', -7.2, 0, 0.7, { yaw: 60, scale: 0.8 })
      .put('driftwood', -7.35, 0.05, 1.05, { yaw: 72, scale: 0.7 })
      .put('driftwood', -7.0, 0.16, 0.85, { yaw: 50, scale: 0.62 });
    if (here) {
      block(6.98, 0, 1.35, 0.7, 1.9, 0.7);
      block(6.86, 0, -3.5, 1.0, 1.9, 0.55);
      block(-7.2, 0, 0.85, 1.4, 1.9, 1.6);
      block(-5.0, 0, -9.1, 1.6, 1.9, 1.0);
      block(1.75, 0, 4.25, 0.8, 1.9, 0.5, -0.42);
    }
    for (const [p, h] of heaps) {
      const stones = h.placer.done(1, true);
      if (stones) p.stones.push(stones);
      p.stones.push(...h.strewn.done(true));
      p.low.push(...h.low.done(false));
    }

    // --- pebbles, where feet and rain have opened the turf
    const small = new Map<Plot, THREE.Matrix4[][]>();
    const drop = (x: number, z: number, kind: number) => {
      const p = this.plot(x, z);
      let lists = small.get(p);
      if (!lists) small.set(p, (lists = [[], []]));
      lists[kind].push(m.clone());
    };
    for (let i = 0; i < 14000; i++) {
      const [x, z] = i < 5000 ? [between(-14, 14), between(-14, 11)] : [between(-30, 8), between(-46, -11)];
      const f = feet(x, z);
      if (f > 1.6 && rnd() < 0.7) continue;
      const y = turf.at(x, z);
      if (y === null || built(x, z, 0.1) || onWalk(x, z) < 1.1) continue;
      const open = Math.max(Math.exp(-Math.pow((f - (i < 5000 ? 0.55 : 0.2)) / 0.35, 2)), Math.min(1, turf.steep(x, z)) * 0.8, 0.03) * 0.34;
      if (rnd() > open) continue;
      set(x, y - 0.01, z, between(-0.3, 0.3), rnd() * 6.28, between(-0.3, 0.3), between(0.35, 1.0));
      drop(x, z, 1);
    }

    // --- grass: along the wall, at the foot of the buildings, and in drifts between
    const grass = blown(new THREE.MeshStandardMaterial({ color: 0x8d9497, vertexColors: true, roughness: 1, side: THREE.DoubleSide }), 'grass');
    const kinds = [tuft(), tuft(), tuft()];
    for (let pz = Z0; pz < Z1; pz += PLOT) {
      for (let px = X0; px < X1; px += PLOT) {
        for (let i = 0; i < 1050; i++) {
          const x = px + rnd() * PLOT;
          const z = pz + rnd() * PLOT;
          const drift = Math.sin(x * 0.9 + Math.sin(z * 0.7) * 1.6) * Math.sin(z * 0.8 + Math.sin(x * 0.5) * 1.9);
          const y = turf.at(x, z);
          if (y === null || y < -7.4) continue;
          if (built(x, z, 0.03)) continue;
          let wall = 9;
          if (x > -13 && x < 12.5 && z > -13.5 && z < 11) for (const [a, b] of FENCE) wall = Math.min(wall, Math.hypot(x - a, z - b));
          const want = Math.max(wall < 1.1 ? 0.95 : 0, built(x, z, 0.4) ? 0.9 : 0, THREE.MathUtils.smoothstep(drift, 0.15, 0.7) * 0.8, inYard(x, z) ? 0.045 : 0.1);
          if (rnd() > want) continue;
          if (feet(x, z) < 0.42 || onWalk(x, z) < 1.0 || turf.steep(x, z) > 0.75) continue;
          const s = between(0.7, 1.35) * (wall < 0.9 ? 1.2 : 1);
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
          m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s * between(0.8, 1.2), s));
          drop(x, z, 0);
        }
      }
    }
    let k = 0;
    for (const [p, lists] of small) {
      lists.forEach((at, kind) => {
        if (!at.length) return;
        const lay = (shape: THREE.BufferGeometry, list: THREE.Object3D[]) => {
          const mesh = new THREE.InstancedMesh(shape, kind ? stuffOf('stone', 1) : grass, at.length);
          at.forEach((x, i) => mesh.setMatrixAt(i, x));
          mesh.receiveShadow = true;
          mesh.computeBoundingSphere();
          list.push(mesh);
        };
        if (!kind) {
          lay(kinds[k % 3][0], p.full);
          lay(kinds[k % 3][1], p.thin);
        } else {
          const shape = shapeOf(`pebble${k % 3}_stone`);
          if (shape) lay(shape, p.small);
        }
      });
      k += 1;
    }
    for (const p of this.plots.values()) this.group.add(...p.small, ...p.full, ...p.thin);
    for (const p of this.tracts.values()) this.group.add(...p.stones, ...p.low);
    this.group.traverse((o) => {
      o.updateMatrix();
      if (o !== this.group) o.matrixAutoUpdate = false; // none of it goes anywhere
    });
  }

  private plot(x: number, z: number): Plot {
    const i = Math.floor(x / PLOT);
    const j = Math.floor(z / PLOT);
    const key = `${i},${j}`;
    let p = this.plots.get(key);
    if (!p) this.plots.set(key, (p = { x: (i + 0.5) * PLOT, z: (j + 0.5) * PLOT, small: [], thin: [], full: [] }));
    return p;
  }

  private tract(x: number, z: number): Tract {
    const i = Math.floor((x + 6) / TRACT);
    const j = Math.floor((z + 6) / TRACT);
    const key = `${i},${j}`;
    let p = this.tracts.get(key);
    if (!p) this.tracts.set(key, (p = { x: (i + 0.5) * TRACT - 6, z: (j + 0.5) * TRACT - 6, low: [], stones: [] }));
    return p;
  }

  private pair(name: string, at: THREE.Matrix4, spots: Pair['spots'], from: number): void {
    const near = new THREE.Group();
    const far = new THREE.Group();
    near.add(...fit(name, 1).children.filter((o) => o.name.endsWith('_stone')));
    far.add(...fit(`${name}far`, 1).children);
    for (const g of [near, far]) {
      g.applyMatrix4(at);
      for (const o of g.children) o.castShadow = true;
      this.group.add(g);
    }
    this.pairs.push({ near: near.children, far: far.children, close: true, spots, from });
  }

  /** Before anything is drawn. On the stair down to the store there is rock on every side. */
  public see(eye: THREE.Vector3, indoors: boolean, fog: number, zoom: number): void {
    this.group.worldToLocal(this.eye.copy(eye));
    const { x, y, z } = this.eye;
    const shed = x > 2.4 && x < 6.4 && z > -6.5 && z < 1.9 && y < 2.7;
    this.group.visible = !(shed && y < 1.0);
    if (!this.group.visible) return;
    // The other rooms have a window apiece, too high to see turf from
    const turf = !shed && y < (indoors ? 5 : 9) && !(indoors && z < -2.4);
    // Through a small window, across a room, a blade of grass or the edge of a stone is nothing
    const within = indoors && z < 1.3;
    const lost = 2.7 / Math.max(fog, 0.01);
    for (const p of this.plots.values()) {
      const d = Math.hypot(Math.max(0, Math.abs(p.x - x) - PLOT / 2), Math.max(0, Math.abs(p.z - z) - PLOT / 2), Math.max(0, y - 2));
      const by = turf && d < 17;
      for (const o of p.small) drawn(o, by);
      for (const o of p.full) drawn(o, by && !within && d < 4);
      for (const o of p.thin) drawn(o, by && (within || d >= 4));
    }
    for (const p of this.tracts.values()) {
      const d = Math.hypot(Math.max(0, Math.abs(p.x - x) - TRACT / 2), Math.max(0, Math.abs(p.z - z) - TRACT / 2));
      const low = turf && d < 20;
      const stones = d < lost;
      for (const o of p.low) drawn(o, low);
      for (const o of p.stones) drawn(o, stones);
    }
    for (const p of this.pairs) {
      let d = 999;
      for (const [a, b] of p.spots) d = Math.min(d, Math.hypot(a - x, b - z));
      d = Math.hypot(d, Math.max(0, y - 2)) * zoom; // through the glass everything is nearer
      p.close = !within && d < p.from + (p.close ? 0.6 : 0);
      for (const o of p.near) drawn(o, p.close);
      for (const o of p.far) drawn(o, !p.close);
    }
  }

  public update(delta: number, w: WindState): void {
    wind.uTime.value += delta;
    const to = Math.min(1, 0.22 + w.speed * 0.028 * w.gustFactor);
    wind.uGust.value += (to - wind.uGust.value) * (1 - Math.exp(-1.6 * delta));
    wind.uAway.value.set(w.direction.x, w.direction.z);
    if (wind.uAway.value.lengthSq() < 1e-4) wind.uAway.value.set(1, 0);
    wind.uAway.value.normalize();
  }
}
