import * as THREE from 'three';
import { Tex } from '../tex';

/** A limb: a tapered rod from a to b. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, mat: THREE.Material, seg = 7): THREE.Mesh {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), seg, 1);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  m.castShadow = true;
  return m;
}

function blob(r: number, sx: number, sy: number, sz: number, mat: THREE.Material, seg = 10): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2)), mat);
  m.scale.set(sx, sy, sz);
  m.castShadow = true;
  return m;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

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

/** Martin: heavy oilskin coat, peaked cap pulled low, grey beard. His eyes never quite show. */
export class MartinFigure extends Figure {
  public rowing = false;
  public walking = false;
  private torso = new THREE.Group();
  private arms: THREE.Group[] = [];
  private legs: THREE.Group[] = [];

  constructor() {
    super();
    // Oilskin: near black, with a wet edge to it
    const coat = new THREE.MeshStandardMaterial({ color: 0x24282c, roughness: 0.42, metalness: 0.05 });
    const glove = new THREE.MeshStandardMaterial({ color: 0x16181a, roughness: 0.8 });
    const dark = Tex.material(Tex.rough(), 'rough', 1.1, 0.28, 1.0);
    const skin = new THREE.MeshStandardMaterial({ color: 0x74787b, roughness: 0.9 });
    const beard = Tex.material(Tex.burlap(), 'burlap', 0.16, 0.85, 1.6);
    const shade = new THREE.MeshBasicMaterial({ color: 0x050607 });
    const buttons = new THREE.MeshStandardMaterial({ color: 0x5b6166, roughness: 0.5 });

    this.root.add(this.torso);
    // Coat: skirt, chest, shoulders, turned-up collar
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.31, 0.72, 10), coat);
    skirt.position.y = 0.68;
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.215, 0.5, 10), coat);
    chest.position.y = 1.24;
    chest.scale.z = 0.78;
    skirt.scale.z = 0.85;
    const shoulders = blob(0.25, 1.05, 0.42, 0.74, coat);
    shoulders.position.y = 1.47;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.14, 10, 1, true), coat);
    (collar.material as THREE.Material).side = THREE.DoubleSide;
    collar.position.y = 1.56;
    this.torso.add(skirt, chest, shoulders, collar);
    for (let i = 0; i < 4; i++) {
      const b = blob(0.014, 1, 1, 0.5, buttons, 6);
      b.position.set(0.05, 0.85 + i * 0.17, 0.19 + (i < 1 ? 0.03 : 0));
      this.torso.add(b);
    }

    // Head
    this.head.position.y = 1.68;
    const skull = blob(0.112, 0.9, 1.16, 1.0, skin, 12);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.021, 0.062, 5), skin);
    nose.position.set(0, -0.004, 0.116);
    nose.rotation.x = 0.28;
    const b1 = blob(0.09, 0.98, 1.0, 0.72, beard, 9);
    b1.position.set(0, -0.092, 0.052);
    const tache = blob(0.045, 1.35, 0.42, 0.6, beard, 8);
    tache.position.set(0, -0.042, 0.108);
    this.head.add(skull, nose, b1, tache);
    for (const s of [-1, 1]) {
      const socket = blob(0.026, 1.15, 0.8, 0.5, shade, 7);
      socket.position.set(s * 0.039, 0.024, 0.092);
      const ear = blob(0.026, 0.5, 1.1, 0.8, skin, 6);
      ear.position.set(s * 0.101, 0.0, 0.0);
      this.head.add(socket, ear);
    }
    const capBand = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.112, 0.055, 12), dark);
    capBand.position.y = 0.082;
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.146, 0.118, 0.05, 12), dark);
    capTop.position.set(0, 0.128, -0.006);
    const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.012, 12, 1, false, -Math.PI / 2, Math.PI), dark);
    peak.position.set(0, 0.058, 0.07);
    peak.rotation.x = 0.3;
    this.head.add(capBand, capTop, peak);
    this.torso.add(this.head);

    for (const s of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(s * 0.245, 1.46, 0);
      const elbow = V(s * 0.05, -0.3, 0.03);
      const wrist = V(s * 0.02, -0.56, 0.13);
      arm.add(limb(V(0, 0, 0), elbow, 0.075, 0.062, coat), limb(elbow, wrist, 0.062, 0.055, coat));
      const hand = blob(0.047, 0.8, 1.15, 0.7, glove, 7);
      hand.position.copy(wrist).add(V(0, -0.045, 0.02));
      arm.add(hand);
      this.torso.add(arm);
      this.arms.push(arm);

      const leg = new THREE.Group();
      leg.position.set(s * 0.1, 0.62, 0);
      leg.add(limb(V(0, 0, 0), V(0, -0.5, 0), 0.085, 0.07, dark));
      const boot = blob(0.09, 0.75, 0.62, 1.5, dark, 8);
      boot.position.set(0, -0.56, 0.045);
      leg.add(boot);
      this.root.add(leg);
      this.legs.push(leg);
    }
  }

  protected pose(): void {
    const t = this.t;
    if (this.rowing) {
      // Sat on the thwart, pulling: lean back on the stroke, reach on the return.
      const s = Math.sin((t / 2.35) * Math.PI * 2);
      this.torso.position.y = -0.62;
      this.torso.rotation.x = 0.14 - s * 0.24;
      for (const a of this.arms) a.rotation.x = -1.05 + s * 0.34;
      for (const l of this.legs) {
        l.position.y = 0.05;
        l.rotation.x = -1.25;
      }
      return;
    }
    this.torso.position.y = 0;
    const br = Math.sin(t * 1.35);
    if (this.walking) {
      const w = Math.sin(t * 5.2);
      this.legs[0].rotation.x = w * 0.45;
      this.legs[1].rotation.x = -w * 0.45;
      this.arms[0].rotation.x = -w * 0.3;
      this.arms[1].rotation.x = w * 0.3;
      this.torso.position.y = Math.abs(Math.cos(t * 5.2)) * 0.025;
      this.torso.rotation.set(0.05, 0, w * 0.02);
    } else {
      for (const l of this.legs) l.rotation.x = 0;
      this.arms[0].rotation.x = br * 0.015;
      this.arms[1].rotation.x = -br * 0.012;
      this.torso.rotation.set(0.02 + br * 0.006, 0, Math.sin(t * 0.43) * 0.012);
    }
    for (const l of this.legs) l.position.y = 0.62;
  }
}

/**
 * The other one. Man-shaped and wrong: too long in the arm and neck, wet and pale,
 * a face with everything slightly too far apart. It is only ever seen for a breath.
 */
export class PresenceFigure extends Figure {
  public readonly mat: THREE.MeshStandardMaterial;
  private arms: THREE.Group[] = [];
  private body = new THREE.Group();

  constructor() {
    super();
    this.mat = new THREE.MeshStandardMaterial({
      color: 0xb4babd,
      roughness: 0.38,
      metalness: 0.05,
      emissive: 0x9fb0ba,
      emissiveIntensity: 0.0,
    });
    const hole = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const glint = new THREE.MeshBasicMaterial({ color: 0xe8f2f7 });
    const m = this.mat;
    this.root.add(this.body);

    // Legs, pelvis, a ribcage that shows, sloping shoulders
    for (const s of [-1, 1]) {
      this.body.add(limb(V(s * 0.075, 0.0, 0), V(s * 0.1, 0.52, 0.035), 0.033, 0.045, m));
      this.body.add(limb(V(s * 0.1, 0.52, 0.035), V(s * 0.085, 1.0, -0.01), 0.043, 0.066, m));
      const foot = blob(0.05, 0.8, 0.5, 2.1, m, 7);
      foot.position.set(s * 0.075, 0.025, 0.06);
      this.body.add(foot);
    }
    const pelvis = blob(0.13, 1.0, 0.75, 0.62, m);
    pelvis.position.y = 1.02;
    const waist = limb(V(0, 1.0, 0), V(0, 1.24, 0.0), 0.085, 0.085, m, 8);
    const ribs = blob(0.165, 0.95, 1.35, 0.68, m, 12);
    ribs.position.set(0, 1.4, 0.0);
    this.body.add(pelvis, waist, ribs);
    for (let i = 0; i < 5; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.135 - Math.abs(i - 2) * 0.012, 0.0085, 4, 14, Math.PI), m);
      rib.position.set(0, 1.29 + i * 0.055, 0.005);
      rib.rotation.x = Math.PI / 2 + 0.22;
      rib.scale.set(1.12, 0.86, 1);
      this.body.add(rib);
    }
    for (const s of [-1, 1]) {
      this.body.add(limb(V(0, 1.6, -0.01), V(s * 0.2, 1.545, 0), 0.04, 0.035, m));
      const arm = new THREE.Group();
      arm.position.set(s * 0.2, 1.54, 0);
      const elbow = V(s * 0.055, -0.43, -0.03);
      const wrist = V(s * 0.03, -0.86, 0.09);
      arm.add(limb(V(0, 0, 0), elbow, 0.036, 0.028, m), limb(elbow, wrist, 0.029, 0.021, m));
      for (let f = -1; f <= 2; f++) {
        arm.add(limb(wrist, wrist.clone().add(V(s * 0.012 * f, -0.2 + Math.abs(f) * 0.02, 0.016 * f)), 0.011, 0.006, m, 5));
      }
      this.body.add(arm);
      this.arms.push(arm);
    }
    this.body.add(limb(V(0, 1.57, 0), V(0, 1.84, 0.035), 0.05, 0.04, m));

    // The face. Long, smooth, no brow, eyes too wide, mouth hanging open much too low.
    this.head.position.set(0, 1.9, 0.045);
    const skull = blob(0.112, 0.84, 1.42, 1.0, m, 16);
    this.head.add(skull);
    for (const s of [-1, 1]) {
      const eye = blob(0.029, 0.95, 1.25, 0.55, hole, 10);
      eye.position.set(s * 0.047, 0.026, 0.09);
      eye.rotation.z = s * -0.12;
      const g = blob(0.0058, 1, 1, 1, glint, 6);
      g.position.set(s * 0.043, 0.03, 0.108);
      this.head.add(eye, g);
    }
    const mouth = blob(0.03, 0.85, 1.75, 0.5, hole, 10);
    mouth.position.set(0.003, -0.082, 0.083);
    this.head.add(mouth);
    // Wet hair, plastered
    const hair = new THREE.MeshStandardMaterial({ color: 0x0b0d0f, roughness: 0.3 });
    for (let i = 0; i < 11; i++) {
      const a = -1.9 + (i / 10) * 3.8 + Math.PI;
      const top = V(Math.sin(a) * 0.05, 0.145, Math.cos(a) * 0.05);
      const bot = V(Math.sin(a) * 0.115, -0.1 - (i % 3) * 0.05, Math.cos(a) * 0.115);
      this.head.add(limb(top, bot, 0.02, 0.006, hair, 4));
    }
    const cap = blob(0.104, 0.86, 0.75, 1.0, hair, 10);
    cap.position.set(0, 0.095, -0.012);
    this.head.add(cap);
    this.body.add(this.head);
  }

  protected pose(): void {
    // Almost still. The stillness is the point; only the head leans, slowly.
    this.body.rotation.z = Math.sin(this.t * 0.5) * 0.012;
    this.head.rotation.z = 0.2 + Math.sin(this.t * 0.31) * 0.04;
    this.arms[0].rotation.x = 0.05;
    this.arms[1].rotation.x = -0.03;
  }
}
