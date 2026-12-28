import * as THREE from 'three';
import type { CollisionWorld, InteractableTarget } from './physics';
import { HangingPendulum, type WindState } from './windPhysics';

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
  private flameMat!: THREE.MeshBasicMaterial;
  private lanternGroup = new THREE.Group();
  private lanternLightAnchor = new THREE.Group();
  private lanternActive = false;
  private lanternT = 0;
  private bobT = 0;
  private bobOffset = 0;
  private lanternPendulum = new HangingPendulum(0.55, 3.8, 0.08);
  private prevYaw = 0;
  /** 1 = burning clear, 0 = out. Scenes guttering the flame drive this. */
  public flame = 1;
  /** When set, the camera leaves the body: the boat, the telescope, the last shots. */
  public eye: THREE.Vector3 | null = null;
  public baseFov = 72;
  public fov = 72;
  /** Slow handheld sway, for scenes where he sits or stands still. */
  public sway = 0;
  private swayT = 0;
  private stepPhase = 0;
  /** Fires on every footfall, in time with the head. */
  public onStep?: () => void;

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

    this.lanternLightAnchor.position.set(0.34, -0.40, -0.72);
    this.camera.add(this.lanternLightAnchor);

    const iron = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.08, 0.08, 0.08), roughness: 0.9 });
    const glass = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.72, 0.36) });

    this.flameMat = glass;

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

    // Keep PointLight permanently visible and toggle intensity only to prevent GLSL shader recompiles
    this.lanternLight = new THREE.PointLight(0xffa448, 0, 8.5, 1.35);
    this.lanternLight.visible = true;
    this.lanternLightAnchor.add(this.lanternLight);
    this.setLantern(false);
  }

  public setLantern(on: boolean): void {
    this.lanternActive = on;
    this.lanternGroup.visible = on;
    this.lanternLight.intensity = on ? 5.8 : 0;
  }

  public lanternOn(): boolean {
    return this.lanternActive;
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
    if (this.eye) this.head.position.copy(this.eye);
    else this.head.position.set(this.position.x, this.position.y + EYE_HEIGHT + this.bobOffset, this.position.z);
    this.head.rotation.order = 'YXZ';
    this.head.rotation.y = this.yaw;
    const s = this.sway;
    this.head.rotation.x = this.pitch + s * 0.006 * Math.sin(this.swayT * 0.83);
    this.head.rotation.y += s * 0.007 * Math.sin(this.swayT * 0.61 + 1.3);
    this.head.rotation.z = this.roll + s * 0.004 * Math.sin(this.swayT * 0.47);
  }

  public update(
    delta: number,
    moveInput: THREE.Vector2,
    collision: CollisionWorld,
    wind?: WindState,
    indoors = false,
  ): void {
    this.swayT += delta;
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.fov, 4.5, delta);
      this.camera.updateProjectionMatrix();
    }
    if (this.lanternActive) {
      this.lanternT += delta;
      this.lanternLight.intensity =
        5.8 * this.flame * (1.0 + 0.06 * Math.sin(this.lanternT * 8.0) + 0.04 * Math.sin(this.lanternT * 21.0 + 1.3));
      this.lanternGroup.position.y = -0.42 + Math.sin(this.lanternT * 2.1) * 0.006;
      this.lanternLightAnchor.position.set(this.lanternGroup.position.x, this.lanternGroup.position.y + 0.02, -0.72);

      const yawRate = (this.yaw - this.prevYaw) / Math.max(delta, 0.001);
      const impulseX = -moveInput.x * 2.4 + yawRate * 0.12;
      const impulseZ = -moveInput.y * 3.2;

      let windForceX = 0;
      let windForceZ = 0;
      if (wind && !indoors) {
        const cosY = Math.cos(this.yaw);
        const sinY = Math.sin(this.yaw);
        windForceX = (wind.direction.x * cosY - wind.direction.z * sinY) * wind.speed * 0.05;
        windForceZ = (wind.direction.x * sinY + wind.direction.z * cosY) * wind.speed * 0.05;
      }

      this.lanternPendulum.update(delta, windForceX, windForceZ, impulseX, impulseZ);
      this.lanternGroup.quaternion.copy(this.lanternPendulum.getQuat());
      this.flameMat.color.setRGB(1.0, 0.72, 0.36).multiplyScalar(0.1 + 0.9 * this.flame);
    }
    this.prevYaw = this.yaw;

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
        this.bobT += delta * 12.2;
        const targetBob = Math.sin(this.bobT) * 0.022;
        const phase = Math.floor((this.bobT + Math.PI / 2) / (Math.PI * 2));
        if (phase !== this.stepPhase) {
          this.stepPhase = phase;
          this.onStep?.();
        }
        this.bobOffset += (targetBob - this.bobOffset) * Math.min(1, delta * 12);
        this.lanternGroup.position.x = 0.34 + Math.cos(this.bobT * 0.5) * 0.009;
      } else {
        this.bobOffset *= Math.max(0, 1 - delta * 8);
      }
      this.roll *= Math.max(0, 1 - delta * 8);
    }
    this.syncCamera();
  }

  /** Turns the view toward a point; k is how much of the way to go this frame. */
  public turnToward(p: THREE.Vector3, k: number): void {
    const from = this.eye ?? this.head.position;
    const dx = p.x - from.x;
    const dz = p.z - from.z;
    const wantYaw = Math.atan2(-dx, -dz);
    const wantPitch = Math.atan2(p.y - from.y, Math.hypot(dx, dz));
    const dy = Math.atan2(Math.sin(wantYaw - this.yaw), Math.cos(wantYaw - this.yaw));
    this.yaw += dy * k;
    this.pitch += (THREE.MathUtils.clamp(wantPitch, -PITCH_LIMIT, PITCH_LIMIT) - this.pitch) * k;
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
