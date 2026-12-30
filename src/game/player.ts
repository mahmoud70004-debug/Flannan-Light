import * as THREE from 'three';
import type { CollisionWorld, InteractableTarget } from './physics';
import { StormLantern } from './lantern';
import { HangingPendulum, type WindState } from './windPhysics';

export const WALK_SPEED = 2.55;
/** What a straight walk opens up into after a moment, so that no stretch of ground outstays its welcome. */
export const STRIDE_SPEED = 3.55;
export const EYE_HEIGHT = 1.6;
export const REACH = 2.3;
export const PITCH_LIMIT = (80 * Math.PI) / 180;

/** Where the fist is when the lantern is up, in front of the eye. */
const HELD = new THREE.Vector3(0.32, -0.115, -0.7);

const LIGHT_FROM_FIST = new THREE.Vector3(-0.09, -0.07, 0.17);

const _origin = new THREE.Vector3();
const _dir = new THREE.Vector3();

/**
 * Draws everything under `root` in a thin slice at the front of the depth buffer: solid to itself, but nothing in
 * the world can cut into it. His hands and what they hold never sink into a wall or a door.
 */
export function drawInFront(root: THREE.Object3D, on = true): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (!on) {
      m.onBeforeRender = m.onAfterRender = () => {};
      return;
    }
    m.frustumCulled = false;
    m.onBeforeRender = (r) => r.getContext().depthRange(0, 0.06);
    m.onAfterRender = (r) => r.getContext().depthRange(0, 1);
  });
}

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
  /** Hand and lantern together; the lantern swings inside it. */
  private lanternGroup = new THREE.Group();
  private lantern = new StormLantern();
  private lanternLightAnchor = new THREE.Group();
  private lanternActive = false;
  private lent = 0;
  /** 0 hanging at his side, 1 held up. */
  private raise = 0;
  private lanternT = 0;
  private bobT = 0;
  private bobOffset = 0;
  private lanternPendulum = new HangingPendulum(0.55, 3.8, 0.08);
  private prevYaw = 0;
  /** 1 = burning clear, 0 = out. Scenes guttering the flame drive this. */
  public flame = 1;
  /** Air drawn past him where there is no wind: which way, and how strongly. */
  public readonly draught = new THREE.Vector3();
  /** When set, the camera leaves the body: the boat, the telescope, the last shots. */
  public eye: THREE.Vector3 | null = null;
  public baseFov = 72;
  public fov = 72;
  /** Slow handheld sway, for scenes where he sits or stands still. */
  public sway = 0;
  private swayT = 0;
  private stepPhase = 0;
  /** 0 walking, 1 striding out. */
  private stride = 0;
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
    this.lanternGroup.position.copy(HELD);
    this.camera.add(this.lanternGroup);
    this.camera.add(this.lanternLightAnchor);
    this.lantern.group.scale.setScalar(0.92);
    this.lanternGroup.add(this.lantern.group);
    // The sun would draw a lantern going about by itself
    this.lantern.group.traverse((o) => (o.castShadow = false));

    // Keep PointLight permanently visible and toggle intensity only to prevent GLSL shader recompiles
    this.lanternLight = new THREE.PointLight(0xffa448, 0, 8.5, 1.35);
    this.lanternLight.visible = true;
    this.lanternLightAnchor.add(this.lanternLight);
    this.lanternGroup.visible = false;
  }

  /** His own hand, closed on the bail. */
  public giveHand(hand: THREE.Object3D): void {
    hand.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.metalness = 0;
      // The flame burns a hand's breadth away: at full strength it would bleach the glove white
      mat.color.setScalar(0.27);
      m.frustumCulled = false;
    });
    this.lanternGroup.add(hand);
    drawInFront(this.lanternGroup);
  }

  public setLantern(on: boolean): void {
    this.lanternActive = on;
  }

  /**
   * Hangs the lantern's light on something else, such as the lamp in a boat, while the lantern itself is put away.
   * One light more in the scene would cost every surface on the island.
   */
  public lendLight(to: THREE.Object3D | null, y = 0, strength = 0): void {
    (to ?? this.lanternLightAnchor).add(this.lanternLight);
    this.lanternLight.position.set(0, y, 0);
    this.lent = to ? strength : 0;
  }

  public lanternOn(): boolean {
    return this.lanternActive;
  }

  /** True while there is any light to place, on the way up and on the way down. */
  public lanternShown(): boolean {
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
    this.raise = THREE.MathUtils.damp(this.raise, this.lanternActive ? 1 : 0, this.lanternActive ? 7 : 11, delta);
    const shown = this.raise > 0.02;
    this.lanternGroup.visible = shown;
    if (!shown) this.lanternLight.intensity = this.lent * (1 + 0.06 * Math.sin(this.swayT * 11) + 0.05 * Math.sin(this.swayT * 17.3));
    else {
      this.lanternT += delta;
      this.lanternLight.intensity =
        5.8 * this.flame * this.raise * this.raise * (1.0 + 0.06 * Math.sin(this.lanternT * 8.0) + 0.04 * Math.sin(this.lanternT * 21.0 + 1.3));
      this.lanternGroup.position.y = HELD.y - (1 - this.raise) * 0.6 + Math.sin(this.lanternT * 2.1) * 0.006;
      this.lanternLight.position.set(0, 0, 0);
      // A little nearer the eye than the flame, or it would only ever light the far side of the hand
      this.lanternLightAnchor.position.copy(this.lanternGroup.position).add(LIGHT_FROM_FIST);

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

      const dx = this.draught.x * Math.cos(this.yaw) - this.draught.z * Math.sin(this.yaw);
      const dz = this.draught.x * Math.sin(this.yaw) + this.draught.z * Math.cos(this.yaw);
      const gust = 1 + 0.35 * Math.sin(this.lanternT * 1.7) + 0.2 * Math.sin(this.lanternT * 4.1);
      windForceX -= dz * gust * 34;
      windForceZ += dx * gust * 34;

      this.lanternPendulum.update(delta, windForceX, windForceZ, impulseX, impulseZ);
      this.lantern.group.quaternion.copy(this.lanternPendulum.getQuat());
      this.lantern.burn(this.flame, this.lanternT, dx * gust * 0.95, dz * gust * 0.95);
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
      const ahead = moveInput.y < -0.8;
      this.stride = THREE.MathUtils.clamp(this.stride + delta * (ahead ? 0.9 : -3), 0, 1);
      const speed = WALK_SPEED + (STRIDE_SPEED - WALK_SPEED) * this.stride * this.stride;
      this.velocity.x = wx * speed;
      this.velocity.z = wz * speed;
      const res = collision.moveCapsule(this.position, this.velocity, delta, 0.34, 1.7, this.onFloor);
      this.onFloor = res.onFloor;
      this.floorNormalY = res.floorNormalY;

      const moving = this.onFloor && Math.hypot(this.velocity.x, this.velocity.z) > 0.25;
      if (moving) {
        this.bobT += delta * (12.2 + 2.6 * this.stride);
        const targetBob = Math.sin(this.bobT) * 0.022;
        const phase = Math.floor((this.bobT + Math.PI / 2) / (Math.PI * 2));
        if (phase !== this.stepPhase) {
          this.stepPhase = phase;
          this.onStep?.();
        }
        this.bobOffset += (targetBob - this.bobOffset) * Math.min(1, delta * 12);
        this.lanternGroup.position.x = HELD.x + Math.cos(this.bobT * 0.5) * 0.009;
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
