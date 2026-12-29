import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { GRIP, SEAT, oarPoint } from './oars';
import { Rig } from './rig';

/** Shared base: something that stands in the scene, faces +Z, and can be shown, hidden and faced. */
export abstract class Figure {
  public readonly root = new THREE.Group();
  public readonly head = new THREE.Group();
  protected t = 0;
  protected headYaw = 0;
  protected headPitch = 0;
  private wantHeadYaw = 0;
  private wantHeadPitch = 0;
  public headSpeed = 3;

  constructor() {
    this.root.visible = false;
  }

  public get visible(): boolean {
    return this.root.visible;
  }

  public place(pos: THREE.Vector3, faceToward?: THREE.Vector3): void {
    this.root.position.copy(pos);
    if (faceToward) this.faceTo(faceToward);
    this.root.visible = true;
  }

  public hide(): void {
    this.root.visible = false;
  }

  public faceTo(p: THREE.Vector3): void {
    this.root.rotation.y = Math.atan2(p.x - this.root.position.x, p.z - this.root.position.z);
  }

  /** Eased head turn toward a world point; limited like a neck unless `free`. */
  public lookToward(p: THREE.Vector3, free = false): void {
    const eye = this.root.position.clone();
    eye.y += this.head.position.y;
    const a = Math.atan2(p.x - eye.x, p.z - eye.z) - this.root.rotation.y;
    const yaw = Math.atan2(Math.sin(a), Math.cos(a));
    const lim = free ? Math.PI : 1.15;
    this.wantHeadYaw = THREE.MathUtils.clamp(yaw, -lim, lim);
    this.wantHeadPitch = THREE.MathUtils.clamp(-Math.atan2(p.y - eye.y, Math.hypot(p.x - eye.x, p.z - eye.z)), -0.5, 0.5);
  }

  public lookAhead(): void {
    this.wantHeadYaw = 0;
    this.wantHeadPitch = 0;
  }

  public eyeWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.head.getWorldPosition(out);
  }

  public update(dt: number): void {
    if (!this.root.visible) return;
    this.t += dt;
    const k = 1 - Math.exp(-this.headSpeed * dt);
    this.headYaw += (this.wantHeadYaw - this.headYaw) * k;
    this.headPitch += (this.wantHeadPitch - this.headPitch) * k;
    this.head.rotation.set(this.headPitch, this.headYaw, 0);
    this.pose();
  }

  protected abstract pose(): void;
}

let models: { stand: THREE.Object3D; row: THREE.Object3D; other: THREE.Object3D } | null = null;

/** Fetches the sculpted figures once. Call before the first scene that shows them. */
export async function loadFigures(url: (path: string) => string): Promise<void> {
  if (models) return;
  const loader = new GLTFLoader();
  const [stand, row, other] = await Promise.all(
    ['martin_stand', 'martin_row', 'other'].map((n) => loader.loadAsync(url(`assets/models/${n}.glb`)).then((g) => g.scene)),
  );
  for (const m of [stand, row, other]) {
    m.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // posed far from where it was sculpted
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.metalness = 0;
      for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) t.anisotropy = 4;
    });
  }
  models = { stand, row, other };
}

/**
 * Martin: oilskin coat, peaked cap, grey beard, a red scarf. Sculpted in tools/figures and carved twice, standing
 * and seated at the oars, because a coat that is sat in does not hang like one that is stood in.
 */
export class MartinFigure extends Figure {
  public walking = false;
  /** Quickness of his step. */
  public pace = 1;
  private gait = 0;
  private lastT = 0;
  private seated = false;
  private stand?: THREE.Object3D;
  private bench?: THREE.Object3D;
  private standRig?: Rig;
  private rowRig?: Rig;
  private stroke = 0;
  private readonly grips = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly locks = [new THREE.Vector3(), new THREE.Vector3()];

  constructor() {
    super();
    this.head.position.y = 1.69;
    this.root.add(this.head);
    const m = models;
    if (!m) return;
    this.stand = cloneSkinned(m.stand);
    this.bench = cloneSkinned(m.row);
    this.bench.visible = false;
    this.root.add(this.stand, this.bench);
    this.standRig = new Rig(this.stand);
    this.rowRig = new Rig(this.bench);
  }

  /** Seated in the boat with an oar in each hand. */
  public get rowing(): boolean {
    return this.seated;
  }

  public set rowing(on: boolean) {
    this.seated = on;
    if (this.stand) this.stand.visible = !on;
    if (this.bench) this.bench.visible = on;
    this.head.position.set(0, on ? 1.25 : 1.69, 0.022);
  }

  /** Puts him on the thwart, square to the boat, with his hands on these oars. */
  public sitIn(boat: THREE.Object3D, stroke: number): void {
    this.root.position.copy(boat.localToWorld(SEAT.clone()));
    this.root.rotation.copy(boat.rotation);
    this.stroke = stroke;
    [1, -1].forEach((side, i) => {
      oarPoint(side, stroke, -GRIP, this.grips[i]).sub(SEAT);
      oarPoint(side, stroke, 0, this.locks[i]).sub(SEAT);
    });
  }

  protected pose(): void {
    if (this.seated) this.poseRowing();
    else this.poseStanding();
  }

  private turnHead(rig: Rig): void {
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(this.headPitch, this.headYaw, 0, 'YXZ'),
    );
    rig.set('head', q);
    this.head.position.copy(rig.pos('head')).add(new THREE.Vector3(0, 0.085, 0.022).applyQuaternion(q));
  }

  private poseRowing(): void {
    const rig = this.rowRig;
    if (!rig) return;
    // He falls back on to the stroke and comes forward to the next. The legs hardly move; the back does it all.
    const lean = 0.10 + 0.30 * Math.cos(this.stroke - 0.18);
    rig.bend('hips');
    rig.bend('spine', lean * 0.55);
    rig.bend('chest', lean * 0.45 + 0.03, this.headYaw * 0.1);
    this.turnHead(rig);
    (['L', 'R'] as const).forEach((s, i) => {
      const side = s === 'L' ? 1 : -1;
      const grip = this.grips[i];
      const shoulder = rig.pos(`upperArm${s}`);
      const oar = this.locks[i].clone().sub(grip).normalize();
      const along = grip.clone().sub(shoulder).add(new THREE.Vector3(0, 0.16, 0));
      const hand = frame(along, oar).multiply(frame(REST_ALONG(side), new THREE.Vector3(side, 0, 0)).invert());
      const wrist = rig.restAt(`hand${s}`).clone().sub(REST_GRIP(side)).applyQuaternion(hand).add(grip);
      rig.reach(`upperArm${s}`, `foreArm${s}`, `hand${s}`, wrist, new THREE.Vector3(side * 0.75, -1, -0.35));
      rig.set(`hand${s}`, hand);
    });
  }

  private poseStanding(): void {
    const rig = this.standRig;
    if (!rig) return;
    const t = this.t;
    const breath = Math.sin(t * 1.35);
    this.gait += (t - this.lastT) * 5.2 * this.pace;
    this.lastT = t;
    const w = this.gait;
    const step = this.walking ? 1 : 0;
    rig.bend('hips', 0, step * Math.sin(w) * 0.05, 0);
    rig.bend('spine', 0.03 + step * 0.05 + breath * 0.006, step * -Math.sin(w) * 0.04, Math.sin(t * 0.43) * 0.012);
    rig.bend('chest', 0.05 + breath * 0.008, step * -Math.sin(w) * 0.05 + this.headYaw * 0.12, 0);
    this.turnHead(rig);
    for (const [s, k] of [['L', 1], ['R', -1]] as const) {
      const swing = Math.sin(w) * k;
      rig.bend(`thigh${s}`, step * -swing * 0.42, 0, 0);
      rig.bend(`shin${s}`, step * Math.max(0, Math.cos(w) * k) * 0.75, 0, 0);
      rig.bend(`upperArm${s}`, step * swing * 0.34 + breath * 0.012 * k, 0, breath * 0.008 * k);
      rig.bend(`foreArm${s}`, step * (-0.18 - Math.max(0, -swing) * 0.3), 0, 0);
      rig.bend(`hand${s}`);
    }
    if (this.stand) this.stand.position.y = step * (Math.abs(Math.cos(w)) - 1) * 0.022;
  }
}

/** Orientation whose first axis is `outward` and whose second lies as near `along` as it can. */
function frame(along: THREE.Vector3, outward: THREE.Vector3): THREE.Quaternion {
  const x = outward.clone().normalize();
  const y = along.clone().addScaledVector(x, -along.dot(x)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
}

// How the seated hands were sculpted (tools/figures/sculpt.py, joints('row'))
const REST_ALONG = (side: number) => new THREE.Vector3(-side * 0.1, -0.12, 1).normalize();
const REST_GRIP = (side: number) => new THREE.Vector3(side * 0.235, 0.775, 0.44);

/**
 * The other one. Man-shaped and wrong: too long in the arm and neck, wet and pale, in what the sea has left of a
 * keeper's coat, with a jaw that has come down much too low. It is only ever seen for a breath.
 */
export class PresenceFigure extends Figure {
  /** The scenes give it the faint light it is seen by. */
  public readonly mat: THREE.MeshStandardMaterial;
  private rig?: Rig;
  private lean = 0;

  constructor() {
    super();
    this.mat = new THREE.MeshStandardMaterial();
    this.root.add(this.head);
    this.head.position.set(0, 1.9, 0.045);
    if (!models) return;
    const body = cloneSkinned(models.other);
    this.root.add(body);
    body.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isMesh) this.mat.copy(mesh.material as THREE.MeshStandardMaterial);
    });
    this.mat.emissive.set(0x9fb0ba);
    this.mat.emissiveMap = this.mat.map; // so that it glows as itself, not as a cut-out
    this.mat.emissiveIntensity = 0;
    body.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isMesh) mesh.material = this.mat;
    });
    this.rig = new Rig(body);
    const glint = new THREE.MeshBasicMaterial({ color: 0xdcebf2 });
    for (const s of [-1, 1]) {
      const g = new THREE.Mesh(new THREE.SphereGeometry(0.0052, 6, 5), glint);
      g.position.set(s * 0.043, 0.032, 0.078);
      this.head.add(g);
    }
  }

  protected pose(): void {
    const rig = this.rig;
    if (!rig) return;
    // Almost still. The stillness is the point; only the head leans, slowly.
    rig.bend('hips', 0, 0, Math.sin(this.t * 0.5) * 0.012);
    this.lean = 0.2 + Math.sin(this.t * 0.31) * 0.05;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.headPitch, this.headYaw, this.lean, 'YXZ'));
    rig.set('head', q);
    this.head.quaternion.copy(q);
    this.head.position.copy(rig.pos('head')).add(new THREE.Vector3(0, 0.085, 0.022).applyQuaternion(q));
    rig.bend('upperArmL', 0.04 + Math.sin(this.t * 0.4) * 0.008);
    rig.bend('upperArmR', -0.03, 0, Math.sin(this.t * 0.37 + 1) * 0.008);
  }
}
