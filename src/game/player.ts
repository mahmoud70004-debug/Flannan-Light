import * as THREE from 'three';
import type { CollisionWorld, InteractableTarget } from './physics';

export const WALK_SPEED = 2.35;
export const EYE_HEIGHT = 1.6;
export const REACH = 2.3;
export const PITCH_LIMIT = (80 * Math.PI) / 180;

const _origin = new THREE.Vector3();
const _dir = new THREE.Vector3();

export class PlayerController {
  public position = new THREE.Vector3();
  public velocity = new THREE.Vector3();
  public yaw = 0;
  public pitch = 0;
  public roll = 0;
  public onFloor = true;
  public floorNormalY = 1;
  public physicsEnabled = true;

  public head = new THREE.Group();
  public camera: THREE.PerspectiveCamera;
  public lanternLight!: THREE.PointLight;
  private lanternGroup = new THREE.Group();
  private lanternT = 0;
  private bobT = 0;
  private bobOffset = 0;

  constructor(scene: THREE.Scene, aspect: number) {
    this.camera = new THREE.PerspectiveCamera(72, aspect, 0.18, 280);
    this.head.position.y = EYE_HEIGHT;
    this.head.add(this.camera);
    scene.add(this.head);
    this.buildLantern();
  }

  private buildLantern(): void {
    this.lanternGroup.position.set(0.34, -0.42, -0.72);
    this.lanternGroup.scale.setScalar(0.85);
    this.camera.add(this.lanternGroup);

    const iron = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.08, 0.08, 0.08), roughness: 0.9 });
    const glass = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.7, 0.36) });

    const addPart = (size: [number, number, number], pos: [number, number, number], mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
      m.position.set(pos[0], pos[1], pos[2]);
      this.lanternGroup.add(m);
    };

    addPart([0.09, 0.012, 0.09], [0, 0.075, 0], iron);
    addPart([0.1, 0.018, 0.1], [0, -0.07, 0], iron);
    addPart([0.06, 0.12, 0.06], [0, 0, 0], glass);
    addPart([0.01, 0.05, 0.01], [0, 0.105, 0], iron);
    for (const cx of [-0.034, 0.034]) {
      for (const cz of [-0.034, 0.034]) {
        addPart([0.008, 0.13, 0.008], [cx, 0, cz], iron);
      }
    }

    this.lanternLight = new THREE.PointLight(0xff9e4d, 3.4, 4.4, 1.5);
    this.lanternLight.position.set(0, 0.02, 0);
    this.lanternGroup.add(this.lanternLight);
    this.setLantern(false);
  }

  public setLantern(on: boolean): void {
    this.lanternGroup.visible = on;
    this.lanternLight.visible = on;
  }

  public lanternOn(): boolean {
    return this.lanternGroup.visible;
  }

  public setPitch(p: number): void {
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, p));
    this.syncCamera();
  }

  public lookBy(dx: number, dy: number, sensitivity: number): void {
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch - dy * sensitivity));
    this.syncCamera();
  }

  public syncCamera(): void {
    this.head.position.set(this.position.x, this.position.y + EYE_HEIGHT + this.bobOffset, this.position.z);
    this.head.rotation.order = 'YXZ';
    this.head.rotation.y = this.yaw;
    this.head.rotation.x = this.pitch;
    this.head.rotation.z = this.roll;
  }

  public update(delta: number, moveInput: THREE.Vector2, collision: CollisionWorld): void {
    if (this.lanternGroup.visible) {
      this.lanternT += delta;
      this.lanternLight.intensity =
        3.4 * (1.0 + 0.06 * Math.sin(this.lanternT * 8.0) + 0.04 * Math.sin(this.lanternT * 21.0 + 1.3));
      this.lanternGroup.position.y = -0.42 + Math.sin(this.lanternT * 2.1) * 0.006;
    }

    if (this.physicsEnabled) {
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      let wx = moveInput.x * cosY + moveInput.y * sinY;
      let wz = moveInput.x * -sinY + moveInput.y * cosY;
      const len = Math.hypot(wx, wz);
      if (len > 1.0) {
        wx /= len;
        wz /= len;
      }
      this.velocity.x = wx * WALK_SPEED;
      this.velocity.z = wz * WALK_SPEED;
      const res = collision.moveCapsule(this.position, this.velocity, delta, 0.34, 1.7, this.onFloor);
      this.onFloor = res.onFloor;
      this.floorNormalY = res.floorNormalY;

      const moving = this.onFloor && Math.hypot(this.velocity.x, this.velocity.z) > 0.25;
      if (moving) {
        this.bobT += delta * 7.2;
        const targetBob = Math.sin(this.bobT) * 0.022;
        this.bobOffset += (targetBob - this.bobOffset) * Math.min(1, delta * 12);
        this.lanternGroup.position.x = 0.34 + Math.cos(this.bobT * 0.5) * 0.012;
      } else {
        this.bobOffset *= Math.max(0, 1 - delta * 8);
      }
      this.roll *= Math.max(0, 1 - delta * 8);
    }
    this.syncCamera();
  }

  public target(collision: CollisionWorld): InteractableTarget | null {
    this.head.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);
    this.camera.getWorldPosition(_origin);
    this.camera.getWorldDirection(_dir);
    return collision.raycastInteractable(_origin, _dir, REACH);
  }
}
