import * as THREE from 'three';
import { AudioEngine } from './audio';

const WING_FLAP = 0.65;
const FLAP_SPEED = 7.0;
const CRUISE_SPEED = 4.2;
const MAX_GULLS = 3;
const MIN_GAP = 16.0;
const MAX_GAP = 36.0;
const FLIGHT_LIFE = 45.0;

class GullEntity {
  public group = new THREE.Group();
  private wingLPivot = new THREE.Group();
  private wingRPivot = new THREE.Group();
  private flap = Math.random() * Math.PI * 2;
  private path: THREE.Vector3[] = [];
  private targetIdx = 0;
  private nextCry = 4 + Math.random() * 7;
  public lifeLeft = FLIGHT_LIFE;

  constructor(bodyMat: THREE.Material, tipMat: THREE.Material) {
    // Tapered gull body + tail wedge + head
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.48), bodyMat);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.16), bodyMat);
    head.position.set(0, 0.03, 0.28);
    const beak = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.1), tipMat);
    beak.position.set(0, 0.01, 0.39);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.02, 0.22), bodyMat);
    tail.position.set(0, 0.01, -0.32);

    // Inner & swept outer wing segments pivoted cleanly at shoulders
    const innerL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.025, 0.2), bodyMat);
    innerL.position.set(-0.22, 0, 0.02);
    const outerL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.13), tipMat);
    outerL.position.set(-0.58, -0.02, -0.04);
    outerL.rotation.y = 0.22;
    this.wingLPivot.add(innerL, outerL);

    const innerR = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.025, 0.2), bodyMat);
    innerR.position.set(0.22, 0, 0.02);
    const outerR = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.13), tipMat);
    outerR.position.set(0.58, -0.02, -0.04);
    outerR.rotation.y = -0.22;
    this.wingRPivot.add(innerR, outerR);

    this.group.add(body, head, beak, tail, this.wingLPivot, this.wingRPivot);
  }

  public setPath(pts: THREE.Vector3[]): void {
    this.path = pts;
    this.targetIdx = pts.length > 1 ? 1 : 0;
  }

  public update(delta: number): void {
    this.lifeLeft -= delta;
    this.flap += delta * FLAP_SPEED;
    const f = Math.sin(this.flap) * WING_FLAP;
    this.wingLPivot.rotation.z = f;
    this.wingRPivot.rotation.z = -f;
    this.group.rotation.z = -f * 0.14;

    if (this.path.length === 0) return;
    const target = this.path[this.targetIdx];
    const dx = target.x - this.group.position.x;
    const dz = target.z - this.group.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2) {
      this.targetIdx = (this.targetIdx + 1) % this.path.length;
      return;
    }
    const nx = dx / dist;
    const nz = dz / dist;
    this.group.position.x += nx * CRUISE_SPEED * delta;
    this.group.position.z += nz * CRUISE_SPEED * delta;
    this.group.position.y += (target.y - this.group.position.y) * Math.min(1, delta * 0.8);
    this.group.lookAt(
      this.group.position.x + nx * 3,
      this.group.position.y,
      this.group.position.z + nz * 3,
    );

    this.nextCry -= delta;
    if (this.nextCry <= 0) {
      const picks = ['gull1', 'gull2', 'gull3'];
      const pick = picks[Math.floor(Math.random() * picks.length)];
      void AudioEngine.playAt(pick, this.group.position, -16, 45, 7);
      this.nextCry = 9 + Math.random() * 11;
    }
  }
}

export class GullSpawner {
  private gulls: GullEntity[] = [];
  private timer = 6;
  private center = new THREE.Vector3();
  private radius = 46;
  private parent: THREE.Object3D;
  private bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.55, 0.55, 0.56), roughness: 0.9 });
  private tipMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.16, 0.16, 0.17), roughness: 0.9 });

  constructor(parent: THREE.Object3D, center: THREE.Vector3, radius = 46) {
    this.parent = parent;
    this.center.copy(center);
    this.radius = radius;
    this.timer = 4 + Math.random() * 6;
  }

  public update(delta: number): void {
    for (let i = this.gulls.length - 1; i >= 0; i--) {
      const g = this.gulls[i];
      g.update(delta);
      if (g.lifeLeft <= 0) {
        g.group.removeFromParent();
        this.gulls.splice(i, 1);
      }
    }
    if (this.gulls.length >= MAX_GULLS) return;
    this.timer -= delta;
    if (this.timer > 0) return;
    this.timer = MIN_GAP + Math.random() * (MAX_GAP - MIN_GAP);

    const g = new GullEntity(this.bodyMat, this.tipMat);
    const angle = Math.random() * Math.PI * 2;
    const r = this.radius * (0.55 + Math.random() * 0.45);
    g.group.position.set(
      this.center.x + Math.cos(angle) * r,
      6 + Math.random() * 6,
      this.center.z + Math.sin(angle) * r,
    );
    const pts: THREE.Vector3[] = [];
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = angle + (i * Math.PI * 2) / n + (Math.random() - 0.5) * 0.8;
      const rr = this.radius * (0.45 + Math.random() * 0.6);
      pts.push(
        new THREE.Vector3(
          this.center.x + Math.cos(a) * rr,
          6 + Math.random() * 7,
          this.center.z + Math.sin(a) * rr,
        ),
      );
    }
    g.setPath(pts);
    this.parent.add(g.group);
    this.gulls.push(g);
  }

  public dispose(): void {
    for (const g of this.gulls) g.group.removeFromParent();
    this.gulls = [];
    this.bodyMat.dispose();
    this.tipMat.dispose();
  }
}
