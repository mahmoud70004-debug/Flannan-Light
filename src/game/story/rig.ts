import * as THREE from 'three';

const ONE = new THREE.Quaternion();

/**
 * Poses a skinned model in plain terms. Every turn is given in the model's own space (Y up, +Z ahead) as a change
 * from the way it was sculpted, so nothing here depends on how the bones happen to be oriented in the file.
 */
export class Rig {
  private readonly bones = new Map<string, THREE.Object3D>();
  private readonly parentOf = new Map<string, string | null>();
  private readonly rest = new Map<string, THREE.Quaternion>();
  private readonly at = new Map<string, THREE.Vector3>();
  private readonly turn = new Map<string, THREE.Quaternion>();
  private readonly above = new Map<string, THREE.Quaternion>();

  constructor(model: THREE.Object3D) {
    model.updateMatrixWorld(true);
    const inv = model.matrixWorld.clone().invert();
    const m = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    model.traverse((o) => {
      if (!(o as THREE.Bone).isBone) return;
      const q = new THREE.Quaternion();
      const p = new THREE.Vector3();
      m.multiplyMatrices(inv, o.matrixWorld).decompose(p, q, scale);
      this.bones.set(o.name, o);
      this.rest.set(o.name, q);
      this.at.set(o.name, p);
      const up = o.parent as THREE.Object3D;
      this.parentOf.set(o.name, (up as THREE.Bone).isBone ? up.name : null);
      const uq = new THREE.Quaternion();
      m.multiplyMatrices(inv, up.matrixWorld).decompose(new THREE.Vector3(), uq, scale);
      this.above.set(o.name, uq);
      this.turn.set(o.name, new THREE.Quaternion());
    });
  }

  public has(name: string): boolean {
    return this.bones.has(name);
  }

  public restAt(name: string): THREE.Vector3 {
    return this.at.get(name)!;
  }

  public turnOf(name: string | null): THREE.Quaternion {
    return (name && this.turn.get(name)) || ONE;
  }

  /** Turns a bone, in model space. Set parents before their children. */
  public set(name: string, q: THREE.Quaternion): void {
    const bone = this.bones.get(name);
    if (!bone) return;
    this.turn.get(name)!.copy(q);
    const up = this.parentOf.get(name) ?? null;
    bone.quaternion.copy(this.turnOf(up)).multiply(this.above.get(name)!).invert().multiply(q).multiply(this.rest.get(name)!);
  }

  /** Turns a bone relative to its parent; leave out the turn to have it simply follow. */
  public bend(name: string, x = 0, y = 0, z = 0): void {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
    this.set(name, q.premultiply(this.turnOf(this.parentOf.get(name) ?? null)));
  }

  /** Where a joint is now, in model space. */
  public pos(name: string): THREE.Vector3 {
    const up = this.parentOf.get(name) ?? null;
    if (!up) return this.at.get(name)!.clone();
    return this.at.get(name)!.clone().sub(this.at.get(up)!).applyQuaternion(this.turnOf(up)).add(this.pos(up));
  }

  /** Bends a two-bone arm so that its wrist lands on `to`, elbow toward `pole`. */
  public reach(upper: string, fore: string, hand: string, to: THREE.Vector3, pole: THREE.Vector3): void {
    const S = this.pos(upper);
    const s0 = this.at.get(upper)!;
    const e0 = this.at.get(fore)!;
    const w0 = this.at.get(hand)!;
    const elbow = elbowFor(S, to, e0.distanceTo(s0), w0.distanceTo(e0), pole);
    this.swing(upper, e0.clone().sub(s0), elbow.clone().sub(S), this.turnOf(this.parentOf.get(upper) ?? null));
    this.swing(fore, w0.clone().sub(e0), to.clone().sub(elbow), this.turnOf(upper));
  }

  private swing(name: string, rest: THREE.Vector3, want: THREE.Vector3, base: THREE.Quaternion): void {
    const from = rest.normalize().applyQuaternion(base);
    this.set(name, new THREE.Quaternion().setFromUnitVectors(from, want.normalize()).multiply(base));
  }
}

/** The elbow of an arm from `s` to `w` with bones of length a and b. */
export function elbowFor(s: THREE.Vector3, w: THREE.Vector3, a: number, b: number, pole: THREE.Vector3): THREE.Vector3 {
  const d = w.clone().sub(s);
  const len = Math.min(d.length(), (a + b) * 0.999);
  d.normalize();
  const along = (a * a - b * b + len * len) / (2 * len);
  const out = Math.sqrt(Math.max(0, a * a - along * along));
  const side = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return s.clone().addScaledVector(d, along).addScaledVector(side, out);
}
