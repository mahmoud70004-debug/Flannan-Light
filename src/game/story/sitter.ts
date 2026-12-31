import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { caveMaterial } from '../caveMaterial';
import { texHash } from '../tex';

let model: THREE.Object3D | null = null;

/** Fetches the one in the tunnel (sculpted by tools/below/sitter.py). */
export async function loadSitter(url: (path: string) => string): Promise<void> {
  if (!model) model = (await new GLTFLoader().loadAsync(url('assets/models/sitter.glb'))).scene;
}

/** Rings inside rings, seen end on: how pale the eye is at so many degrees from the middle of the pupil. */
const RINGS: Array<[number, number]> = [
  [6, 0.75],
  [17, 0.01],
  [23, 0.62],
  [29, 0.02],
  [36, 0.55],
  [41, 0.03],
  [49, 0.5],
  [53, 0.05],
  [90, 0.62],
  [180, 0.4],
];

function eyeTexture(): THREE.DataTexture {
  const w = 96;
  const h = 256;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const deg = (1 - (y + 0.5) / h) * 180;
    for (let x = 0; x < w; x++) {
      // Not one of the rings is quite round
      const a = (x / w) * Math.PI * 2;
      const d = deg + 0.7 * Math.sin(a * 3 + 1) + 0.5 * Math.sin(a * 7);
      let v = RINGS.find(([to]) => d < to)?.[1] ?? 0.5;
      if (d > 55 && texHash(Math.floor(x / 2), 5) > 0.72 && texHash(x, Math.floor(y / 3)) > 0.35) v *= 0.55; // a burst vein
      const b = Math.round(255 * v * (0.92 + 0.08 * texHash(x, y)));
      px.set([b, b, b, 255], (y * w + x) * 4);
    }
  }
  const t = new THREE.DataTexture(px, w, h);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const _eye = new THREE.Vector3();
const _to = new THREE.Vector3();
const _q = new THREE.Quaternion();
const Z = new THREE.Vector3(0, 0, 1);
const clamp = THREE.MathUtils.clamp;

/**
 * It sits in the wall of the tunnel and looks at him. That is all it does. The eyes are on him from the first
 * moment and never come off; the head follows them, slowly, a good deal further round than a neck will go; and the
 * mouth does not move, not even to speak.
 */
export class Sitter {
  public readonly root = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly balls: THREE.Mesh[] = [];
  private readonly ball: THREE.MeshStandardMaterial;
  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  /** How far it has put its head on one side. The scenes set it. */
  public tilt = 0;
  private t = 0;
  private still = 0;
  private body: THREE.Mesh | null = null;

  constructor() {
    this.root.visible = false;
    const map = eyeTexture();
    this.ball = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.32 });
    this.root.add(this.head);
    if (!model) return;
    const src = model.clone(true);
    const find = (n: string) => src.getObjectByName(n)!;
    for (const [n, tile] of [['head', 0.62], ['body', 1.1]] as const) {
      const m = find(n) as THREE.Mesh;
      m.material = caveMaterial('hide', tile);
      m.frustumCulled = false;
      if (n === 'body') this.body = m;
      (n === 'head' ? this.head : this.root).add(m);
    }
    for (const [n, r] of [['eyeL', 0.178], ['eyeR', 0.16]] as const) {
      const at = find(n).position;
      const b = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20).rotateX(Math.PI / 2), this.ball);
      b.position.copy(at);
      this.head.add(b);
      this.balls.push(b);
    }
  }

  public place(pos: THREE.Vector3, yaw: number): void {
    this.root.position.copy(pos);
    this.root.rotation.y = yaw;
    this.root.visible = true;
  }

  /** Where it speaks from, if it were speaking. */
  public faceWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.head.localToWorld(out.set(0, 0, 0.7));
  }

  /** `at`: his eyes. `lit`: how much lantern there is to look into, 0..1. */
  public update(dt: number, at: THREE.Vector3, lit: number): void {
    if (!this.root.visible) return;
    this.t += dt;
    this.root.updateWorldMatrix(true, false);
    const to = this.root.worldToLocal(_to.copy(at));
    const yaw = clamp(Math.atan2(to.x, to.z), -2.7, 2.7);
    const pitch = clamp(-Math.atan2(to.y - 0.3, Math.hypot(to.x, to.z)), -0.5, 0.6);
    // The nearer the head is to him the slower it goes, and it never hurries
    const ease = (from: number, want: number, rate: number, most: number) =>
      from + clamp((want - from) * (1 - Math.exp(-rate * dt)), -most * dt, most * dt);
    this.yaw = ease(this.yaw, yaw, 1.5, 0.95);
    this.pitch = ease(this.pitch, pitch, 1.2, 0.4);
    this.roll = ease(this.roll, this.tilt, 0.5, 0.12);
    this.head.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    // It breathes, a good deal slower than he does; and when he is close it does not
    const near = 1 - THREE.MathUtils.smoothstep(this.root.getWorldPosition(_eye).distanceTo(at), 2.6, 4.2);
    this.still += (near - this.still) * (1 - Math.exp(-0.7 * dt));
    const breath = Math.max(0, Math.sin(this.t * 0.62)) ** 1.4 * (1 - this.still);
    this.body?.scale.set(1 + 0.022 * breath, 1 + 0.012 * breath, 1 + 0.03 * breath);
    this.head.position.y = 0.022 * breath;
    this.head.updateWorldMatrix(true, false);

    const dist = this.head.getWorldPosition(_eye).distanceTo(at);
    for (const b of this.balls) {
      this.head.worldToLocal(_to.copy(at)).sub(b.position).normalize();
      // As far round in its socket as it can be got
      const off = Math.acos(clamp(_to.z, -1, 1));
      if (off > 0.72) _to.lerp(Z, 1 - 0.72 / off).normalize();
      b.quaternion.copy(_q.setFromUnitVectors(Z, _to));
    }
    // They take the light before anything else does
    this.ball.emissiveIntensity = lit * (0.05 + 0.13 * (1 - THREE.MathUtils.smoothstep(dist, 3.2, 8.5)));
  }

  public hide(): void {
    this.root.visible = false;
  }

  public loose(): THREE.Object3D[] {
    return [this.root];
  }
}
