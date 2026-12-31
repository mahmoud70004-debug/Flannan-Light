import * as THREE from 'three';

/**
 * Three works out every lamp in the world for every point of every surface, lit or not: a stone on the shore pays for the
 * sconces on the stair. A lamp that is out, or too far off, or turned the other way, adds nothing, and here it is
 * passed over. The picture is the same to the last bit. Called once, before any shader is made.
 */
let done = false;
export function passOverDarkLamps(): void {
  if (done) return;
  done = true;
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const direct = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const open = (s: string, call: string, also = '') => s.replace(call, `${call}\n${also}\t\tif ( directLight.visible ) {`);
  let s = open(chunk, 'getPointLightInfo( pointLight, geometryPosition, directLight );');
  s = open(s, 'getSpotLightInfo( spotLight, geometryPosition, directLight );');
  s = open(s, 'getDirectionalLightInfo( directionalLight, directLight );', '\t\tdirectLight.visible = dot( geometryNormal, directLight.direction ) > 0.0;\n');
  s = s.split(direct).join(`${direct}\n\t\t}`);
  if (s.split('if ( directLight.visible ) {').length === 4 && s.split(`${direct}\n\t\t}`).length === 4) THREE.ShaderChunk.lights_fragment_begin = s;
}

/**
 * One wide surface cut into squares, so that what lies behind the player's back is not drawn. The same triangles, the
 * same shading. `slack` is how far a shader may move them.
 */
export function quartered(mesh: THREE.Mesh, cell: number, slack = 0): THREE.Mesh[] {
  const g = mesh.geometry;
  const p = g.getAttribute('position');
  const ix = g.getIndex();
  const n = ix ? ix.count : p.count;
  const cells = new Map<string, number[]>();
  const e = mesh.matrixWorld.elements;
  const at = (i: number, k: number) => p.getX(i) * e[k] + p.getY(i) * e[4 + k] + p.getZ(i) * e[8 + k] + e[12 + k];
  for (let t = 0; t < n; t += 3) {
    const [a, b, c] = ix ? [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)] : [t, t + 1, t + 2];
    const k = `${Math.floor((at(a, 0) + at(b, 0) + at(c, 0)) / 3 / cell)},${Math.floor((at(a, 2) + at(b, 2) + at(c, 2)) / 3 / cell)}`;
    const list = cells.get(k);
    if (list) list.push(a, b, c);
    else cells.set(k, [a, b, c]);
  }
  const out: THREE.Mesh[] = [];
  for (const list of cells.values()) {
    const part = new THREE.BufferGeometry();
    for (const name of Object.keys(g.attributes)) part.setAttribute(name, g.getAttribute(name)); // shared: nothing is held twice
    part.setIndex(list);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const i of list) box.expandByPoint(v.fromBufferAttribute(p, i));
    part.boundingBox = box.expandByScalar(slack);
    part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(part, mesh.material);
    m.name = mesh.name;
    m.position.copy(mesh.position);
    m.quaternion.copy(mesh.quaternion);
    m.scale.copy(mesh.scale);
    m.castShadow = mesh.castShadow;
    m.receiveShadow = mesh.receiveShadow;
    m.renderOrder = mesh.renderOrder;
    out.push(m);
  }
  return out;
}

/**
 * Puts a set of things out of sight, or back. Their layer is changed and not `visible`, which the story uses for its own
 * ends, and the lamps among them are let be: with one lamp fewer every shader in the game would have to be made anew.
 */
export class Hidden {
  private shown = true;
  private age = 0;
  private meshes: THREE.Object3D[] = [];

  /** `within`: only what lies there, looked at anew each time, since things are carried about. */
  constructor(
    private readonly roots: () => readonly THREE.Object3D[],
    private readonly within?: (o: THREE.Mesh) => boolean,
  ) {}

  /** Whether anything changed. */
  public show(on: boolean): boolean {
    if (on === this.shown) {
      // Something put away in here may have been taken elsewhere by the story since
      if (!on && this.within && ++this.age % 20 === 0)
        this.meshes = this.meshes.filter((m) => {
          if (this.within!(m as THREE.Mesh)) return true;
          m.layers.enable(0);
          return false;
        });
      return false;
    }
    this.shown = on;
    if (on) for (const m of this.meshes) m.layers.enable(0);
    else {
      this.meshes = [];
      for (const r of this.roots())
        r.traverse((o) => {
          if (!o.layers.isEnabled(0)) return;
          if (this.within ? (o as THREE.Mesh).isMesh && this.within(o as THREE.Mesh) : (o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite) this.meshes.push(o);
        });
      for (const m of this.meshes) m.layers.disable(0);
    }
    return true;
  }
}

/**
 * The order in which solid things are drawn. What is painted and then painted over is work for nothing, and the ground
 * under a house, and the sky behind it, are the widest and the dearest of all. So his own hand first, then the houses,
 * then what stands about them, then the land, the sea, and the sky wherever nothing else has been.
 */
export const TURN = { hand: -3, about: 1, land: 3, sea: 4, sky: 5 } as const;
export function inTurn(root: THREE.Object3D, turn: number): void {
  root.traverse((x) => {
    const o = x as THREE.Mesh;
    if (o.isMesh && o.renderOrder === 0 && !([] as THREE.Material[]).concat(o.material).some((m) => m.transparent)) o.renderOrder = turn;
  });
}

/** An opening one can see out by, as a ball about it. */
export interface Opening {
  at: THREE.Vector3;
  r: number;
}

/**
 * Within four walls the island is seen by a window or a door and no other way. What does not lie behind one of them,
 * from where the eye is, is not drawn. Everything is held to be a ball, and a little larger than it is, so the fault, if
 * there is one, is to draw too much.
 */
export class Outlook {
  private readonly out: THREE.Object3D[] = [];
  private readonly to = new THREE.Vector3();
  private readonly ball = new THREE.Sphere();

  /** Puts back what the last frame left out. First thing in a frame, before anyone else decides what is to be seen. */
  public restore(): void {
    for (const o of this.out) o.layers.enable(0);
    this.out.length = 0;
  }

  public cull(eye: THREE.Vector3, openings: readonly Opening[], roots: readonly THREE.Object3D[]): void {
    const dirs = openings.map(({ at, r }) => {
      const d = at.distanceTo(eye);
      return { dir: at.clone().sub(eye).divideScalar(Math.max(d, 1e-4)), half: d <= r * 1.05 ? Math.PI : Math.asin(r / d) };
    });
    if (dirs.some((d) => d.half >= Math.PI)) return;
    for (const root of roots) {
      root.traverseVisible((x) => {
        const o = x as THREE.InstancedMesh;
        if (!(o.isMesh || (x as THREE.Points).isPoints) || !o.layers.isEnabled(0) || !o.frustumCulled) return;
        const known = o.isInstancedMesh ? o.boundingSphere : o.geometry.boundingSphere;
        if (!known) return;
        this.ball.copy(known).applyMatrix4(o.matrixWorld);
        const d = this.ball.center.distanceTo(eye);
        if (d <= this.ball.radius + 0.3) return;
        const half = Math.asin((this.ball.radius + 0.3) / d);
        this.to.copy(this.ball.center).sub(eye).divideScalar(d);
        for (const w of dirs) if (Math.acos(THREE.MathUtils.clamp(this.to.dot(w.dir), -1, 1)) < w.half + half) return;
        o.layers.disable(0);
        this.out.push(o);
      });
    }
  }
}
