import * as THREE from 'three';
import type { CollisionWorld } from './physics';
import { FENCE } from './fence';
import { fit, Placer, shapeOf, stuffOf } from './fittings';
import type { WindState } from './windPhysics';

/**
 * What lies about the light: the dry wall, the slabs, the boat that has not been launched, stones and grass.
 * It is laid out in the tower's own space, like the rooms, and stands on whatever height the turf has there.
 */
const HALF = 17;
const CELL = 0.5;
const N = (HALF * 2) / CELL + 1;

/** The height of the turf round the tower, worked out once. Asking the rock for it ray by ray would take seconds. */
class Turf {
  private readonly y = new Float32Array(N * N).fill(-Infinity);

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
        if (Math.abs(a.x) > HALF + 8 || Math.abs(a.z) > HALF + 8) continue;
        b.fromBufferAttribute(p, ix ? ix.getX(t + 1) : t + 1).applyMatrix4(m);
        c.fromBufferAttribute(p, ix ? ix.getX(t + 2) : t + 2).applyMatrix4(m);
        const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
        if (Math.abs(d) < 1e-9) continue;
        const i0 = Math.max(0, Math.ceil((Math.min(a.x, b.x, c.x) + HALF) / CELL));
        const i1 = Math.min(N - 1, Math.floor((Math.max(a.x, b.x, c.x) + HALF) / CELL));
        const j0 = Math.max(0, Math.ceil((Math.min(a.z, b.z, c.z) + HALF) / CELL));
        const j1 = Math.min(N - 1, Math.floor((Math.max(a.z, b.z, c.z) + HALF) / CELL));
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const x = i * CELL - HALF;
            const z = j * CELL - HALF;
            const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d;
            const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
            if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
            const y = a.y * u + b.y * v + c.y * (1 - u - v);
            if (y > this.y[j * N + i]) this.y[j * N + i] = y;
          }
        }
      }
    }
  }

  /** Null where there is none, or where a building stands. */
  public at(x: number, z: number): number | null {
    const u = (x + HALF) / CELL;
    const v = (z + HALF) / CELL;
    const i = Math.floor(u);
    const j = Math.floor(v);
    if (i < 0 || j < 0 || i >= N - 1 || j >= N - 1) return null;
    const q = [this.y[j * N + i], this.y[j * N + i + 1], this.y[(j + 1) * N + i], this.y[(j + 1) * N + i + 1]];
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
function tuft(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const tone: number[] = [];
  const blades = 9;
  for (let k = 0; k < blades; k++) {
    const a = (k / blades) * Math.PI * 2 + between(-0.3, 0.3);
    const lean = between(0.10, 0.24);
    const h = between(0.12, 0.30);
    const w = between(0.013, 0.021);
    const at = [Math.sin(a) * 0.07, Math.cos(a) * 0.07];
    const side = [Math.cos(a) * w, -Math.sin(a) * w];
    const mid = [at[0] + Math.sin(a) * lean * 0.4, h * 0.62, at[1] + Math.cos(a) * lean * 0.4];
    const tip = [at[0] + Math.sin(a) * lean, h, at[1] + Math.cos(a) * lean];
    const l = [at[0] - side[0], -0.05, at[1] - side[1]];
    const r = [at[0] + side[0], -0.05, at[1] + side[1]];
    const ml = [mid[0] - side[0] * 0.8, mid[1], mid[2] - side[1] * 0.8];
    const mr = [mid[0] + side[0] * 0.8, mid[1], mid[2] + side[1] * 0.8];
    const own = between(0.8, 1.1);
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

export class Grounds {
  public readonly group = new THREE.Group();
  /** Grass and pebbles. From the gallery, or out of a window, they are not to be seen. */
  private readonly small = new THREE.Group();
  private readonly eye = new THREE.Vector3();

  constructor(collision: CollisionWorld, tower: THREE.Matrix4, terrain: readonly THREE.Mesh[], walk: readonly THREE.Vector3[]) {
    this.group.applyMatrix4(tower);
    this.group.add(this.small);
    this.group.updateMatrixWorld(true);
    const inv = tower.clone().invert();
    const turf = new Turf(terrain, inv);
    const path = walk.map((p) => p.clone().applyMatrix4(inv));
    const block = (x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) =>
      collision.addBox(new THREE.Vector3(w, h, d), new THREE.Vector3(), this.group.matrixWorld.clone().multiply(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y + h / 2, z)), false);

    const yard = fit('yard', 1);
    for (const o of yard.children) o.castShadow = !/slate|wall/.test(o.name);
    for (let k = 0; k < 4; k++) {
      const quarter = fit(`yard${k}`, 1);
      for (const o of quarter.children) o.castShadow = true;
      this.group.add(quarter);
    }
    this.group.add(yard);
    if (yard.children.length) {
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

    // Where nothing is to grow or lie
    const near = (x: number, z: number, a: readonly number[], b: readonly number[]) => {
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / Math.max(1e-6, dx * dx + dz * dz)));
      return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
    };
    const trod = [[3.5, 6.5], [1.1, 5.6], [0.1, 4.7]];
    const round = [[-0.9, 5.3], [-3.2, 5.2], [-5, 3.4], [-5.6, 0.6], [-5.4, -2.6], [-4.6, -5.6], [-3, -8], [-1.2, -10], [-0.8, -12.4]];
    const feet = (x: number, z: number) => {
      let d = 9;
      for (const line of [trod, round]) for (let i = 0; i + 1 < line.length; i++) d = Math.min(d, near(x, z, line[i], line[i + 1]));
      return d;
    };
    const onWalk = (x: number, z: number) => {
      let d = 99;
      for (let i = 0; i + 1 < path.length; i++) d = Math.min(d, near(x, z, [path[i].x, path[i].z], [path[i + 1].x, path[i + 1].z]));
      return d;
    };
    const built = (x: number, z: number, m: number) =>
      Math.hypot(x, z) < 3.75 + m || (Math.abs(x) < 1.62 + m && z < 0 && z > -6.5 - m) || (x > 2.2 - m && x < 6.6 + m && z > -6.7 - m && z < 2.05 + m) || (x < -1.6 && x > -2.6 - m && z > -6.3 && z < -3.3) || Math.hypot((x + 8.2) / 0.8, (z + 3.6) / 2) < 1 + m * 0.5;

    // --- stones, scanned, sunk to their waists
    const stones = new Placer();
    const names = ['rock1', 'rock2', 'rock3', 'rock4', 'rock5', 'rock6', 'boulder'];
    const lay = (name: string, x: number, z: number, scale: number, sink: number, solid: boolean) => {
      const y = turf.at(x, z);
      if (y === null) return;
      const yaw = rnd() * Math.PI * 2;
      stones.put(name, x, y - sink * scale, z, { turn: new THREE.Euler(between(-0.12, 0.12), yaw, between(-0.12, 0.12), 'YXZ'), scale, tone: between(0.72, 1) });
      if (solid) block(x, y - 0.4, z, scale * 1.5, 2.2, scale * 1.5, yaw);
    };
    lay('rock5', -10.0, 10.2, 1.1, 0.24, true);
    lay('rock2', 12.9, -4.4, 1.15, 0.6, true);
    lay('rock3', 9.0, 8.7, 0.8, 0.45, true);
    lay('rock6', -6.9, -8.6, 0.72, 0.2, true);
    lay('boulder', 8.6, -9.9, 0.7, 0.3, true);
    lay('rock4', 7.8, 3.6, 0.6, 0.18, false);
    lay('rock1', -13.6, -6.2, 1.0, 0.5, true);
    lay('rock2', -13.4, 6.4, 0.95, 0.6, true);
    lay('rock6', 6.3, 9.1, 0.8, 0.22, true);
    lay('rock4', -5.9, 10.4, 0.9, 0.16, true);
    lay('rock5', 3.6, -13.8, 0.95, 0.24, true);
    lay('rock3', -8.4, -13.0, 1.0, 0.45, true);
    lay('rock1', 13.4, 5.2, 0.9, 0.5, true);
    for (let i = 0; i < 70; i++) {
      const x = between(-16, 16);
      const z = between(-16, 14);
      if (built(x, z, 0.5) || feet(x, z) < 0.9 || onWalk(x, z) < 1.8) continue;
      const s = turf.steep(x, z);
      if (s > 2.2 || (s < 0.12 && rnd() < 0.75)) continue; // they work out of the slopes first
      lay(names[Math.floor(rnd() * 6)], x, z, between(0.16, 0.46), 0.2, false);
    }
    // --- and what the keeper has left lying
    stones
      .put('cask', 6.98, -0.02, 1.35, { size: [0.72, 1.1, 0.8], yaw: 30, tone: 0.85 })
      .put('bucket', 7.0, 0, 0.55, { yaw: 60 })
      .put('ladder', 6.86, 0.03, -3.5, { turn: new THREE.Euler(0, 0, 0.02), scale: 1.05 })
      .put('wreck', -4.6, 0, -8.9, { yaw: 40 })
      .put('staves', -5.6, 0, -9.3, { yaw: 110 })
      .put('driftwood', -7.2, 0, 0.7, { yaw: 60, scale: 0.8 })
      .put('driftwood', -7.35, 0.05, 1.05, { yaw: 72, scale: 0.7 })
      .put('driftwood', -7.0, 0.16, 0.85, { yaw: 50, scale: 0.62 })
      .put('spade', -2.75, -0.12, -3.25, { turn: new THREE.Euler(Math.PI, 0.6, 0.06, 'YXZ') })
      .put('basket', -2.6, 0, -6.55, { yaw: 25, scale: 1.4 })
      .put('crate', 1.75, 0, 4.25, { yaw: -24, scale: 1 });
    if (yard.children.length) {
      block(6.98, 0, 1.35, 0.7, 1.9, 0.7);
      block(6.86, 0, -3.5, 1.0, 1.9, 0.55);
      block(-7.2, 0, 0.85, 1.4, 1.9, 1.6);
      block(-5.0, 0, -9.1, 1.6, 1.9, 1.0);
      block(1.75, 0, 4.25, 0.8, 1.9, 0.5, -0.42);
    }
    const all = stones.done(1, true);
    if (all) this.group.add(all);

    // --- pebbles, where feet and rain have opened the turf
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let k = 0; k < 3; k++) {
      const shape = shapeOf(`pebble${k}_stone`);
      if (!shape) continue;
      const at: THREE.Matrix4[] = [];
      for (let i = 0; i < 1500 && at.length < 130; i++) {
        const x = between(-14, 14);
        const z = between(-14, 11);
        const y = turf.at(x, z);
        if (y === null || built(x, z, 0.1) || onWalk(x, z) < 1.1) continue;
        const open = Math.max(Math.exp(-Math.pow((feet(x, z) - 0.55) / 0.35, 2)), Math.min(1, turf.steep(x, z)) * 0.8, 0.06);
        if (rnd() > open) continue;
        const s = between(0.35, 1.0);
        q.setFromEuler(new THREE.Euler(between(-0.3, 0.3), rnd() * 6.28, between(-0.3, 0.3)));
        at.push(m.compose(new THREE.Vector3(x, y - 0.01, z), q, new THREE.Vector3(s, s, s)).clone());
      }
      const mesh = new THREE.InstancedMesh(shape, stuffOf('stone', 1), at.length);
      at.forEach((x, i) => mesh.setMatrixAt(i, x));
      mesh.receiveShadow = true;
      this.small.add(mesh);
    }

    // --- grass: along the wall, at the foot of the buildings, and in drifts between
    const grass = blown(new THREE.MeshStandardMaterial({ color: 0x8d9497, vertexColors: true, roughness: 1, side: THREE.DoubleSide }), 'grass');
    const MAX = 2100;
    const kinds = [tuft(), tuft(), tuft()];
    for (const shape of kinds) {
      const at: THREE.Matrix4[] = [];
      for (let i = 0; i < 30000 && at.length < MAX / kinds.length; i++) {
        const x = between(-16, 16);
        const z = between(-16, 13);
        if (built(x, z, 0.03) || onWalk(x, z) < 1.0) continue;
        const y = turf.at(x, z);
        if (y === null || turf.steep(x, z) > 0.75) continue;
        const f = feet(x, z);
        if (f < 0.42) continue;
        let wall = 9;
        for (const [a, b] of FENCE) wall = Math.min(wall, Math.hypot(x - a, z - b));
        const drift = Math.sin(x * 0.9 + Math.sin(z * 0.7) * 1.6) * Math.sin(z * 0.8 + Math.sin(x * 0.5) * 1.9);
        const want = Math.max(wall < 1.1 ? 0.95 : 0, !built(x, z, 0.4) ? 0 : 0.9, THREE.MathUtils.smoothstep(drift, 0.15, 0.7) * 0.8, 0.035);
        if (rnd() > want) continue;
        const s = between(0.7, 1.35) * (wall < 0.9 ? 1.2 : 1);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
        at.push(m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s * between(0.8, 1.2), s)).clone());
      }
      const mesh = new THREE.InstancedMesh(shape, grass, at.length);
      at.forEach((x, i) => mesh.setMatrixAt(i, x));
      mesh.receiveShadow = true;
      this.small.add(mesh);
    }
  }

  /** Before anything is drawn. On the stair down to the store there is rock on every side. */
  public see(eye: THREE.Vector3, indoors: boolean): void {
    this.group.worldToLocal(this.eye.copy(eye));
    const { x, y, z } = this.eye;
    const shed = x > 2.4 && x < 6.4 && z > -6.5 && z < 1.9 && y < 2.7;
    this.group.visible = !(shed && y < 1.0);
    // A doorway of the tower looks out on the seaward side; the other rooms have a window apiece, too high to see turf from
    this.small.visible = !shed && y < 9 && Math.hypot(x, z) < 40 && !(indoors && z < -2.4);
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
