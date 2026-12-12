import * as THREE from 'three';
import { RoomKit } from './roomKit';
import { texHash } from './tex';
import type { CollisionWorld } from './physics';
import type { DoorController } from './interactables';

export class StoreRoom extends RoomKit {
  public static readonly W = 6.0;
  public static readonly D = 5.0;
  public static readonly H = 2.8;
  public static readonly DOOR_X = 1.6;
  public static readonly DOOR_W = 1.1;
  public static readonly DOOR_H = 2.1;
  public static readonly WALL_T = 0.3;

  public lanternLight!: THREE.PointLight;
  public windowLight: THREE.SpotLight | null = null;
  public door!: DoorController;
  public underground = false;

  private lanternMat!: THREE.MeshStandardMaterial;
  private lanternOn = true;
  private flickerT = 0;

  constructor(collision: CollisionWorld, position: THREE.Vector3, parentMatrix: THREE.Matrix4, underground = true) {
    super(collision);
    this.underground = underground;
    this.group.position.copy(position);
    this.group.matrixWorld.copy(parentMatrix).multiply(new THREE.Matrix4().makeTranslation(position.x, position.y, position.z));
    this.buildShell();
    this.buildProps();
    this.buildLights();
    this.flushBatches();
  }

  public applyShadows(level: number): void {
    if (this.windowLight) this.windowLight.castShadow = level >= 1;
    if (this.lanternLight) this.lanternLight.castShadow = level >= 2;
  }

  private buildShell(): void {
    const W = StoreRoom.W;
    const D = StoreRoom.D;
    const H = StoreRoom.H;
    const t = StoreRoom.WALL_T;

    // Floor & ceiling sit cleanly outside wall inner span without Z-fighting wall ends
    this.solid(new THREE.Vector3(W + 2 * t, t, D + 2 * t), new THREE.Vector3(0, -t / 2 - 0.002, 0), this._wood);
    this.solid(new THREE.Vector3(W + 2 * t, t, D + 2 * t), new THREE.Vector3(0, H + t / 2 + 0.002, 0), this._darkWood);

    // Back wall spans inner width; side walls span full depth including corners
    this.solid(new THREE.Vector3(W - 0.008, H, t), new THREE.Vector3(0, H / 2, -D / 2 - t / 2), this._stone);
    this.solid(new THREE.Vector3(t, H, D + 2 * t), new THREE.Vector3(-W / 2 - t / 2, H / 2, 0), this._stone);
    this.solid(new THREE.Vector3(t, H, D + 2 * t), new THREE.Vector3(W / 2 + t / 2, H / 2, 0), this._stone);

    const fz = D / 2 + t / 2;
    const x0 = StoreRoom.DOOR_X - StoreRoom.DOOR_W / 2;
    const x1 = StoreRoom.DOOR_X + StoreRoom.DOOR_W / 2;
    const leftW = x0 - -W / 2 - 0.004;
    const rightW = W / 2 - x1 - 0.004;
    this.solid(new THREE.Vector3(leftW, H, t), new THREE.Vector3(-W / 2 + leftW / 2 + 0.002, H / 2, fz), this._stone);
    this.solid(new THREE.Vector3(rightW, H, t), new THREE.Vector3(x1 + rightW / 2 + 0.002, H / 2, fz), this._stone);
    this.solid(
      new THREE.Vector3(StoreRoom.DOOR_W, H - StoreRoom.DOOR_H - 0.004, t),
      new THREE.Vector3(StoreRoom.DOOR_X, StoreRoom.DOOR_H + (H - StoreRoom.DOOR_H) / 2, fz),
      this._stone,
    );

    for (const z of [-1.8, -0.2, 1.4]) {
      this.propBox(new THREE.Vector3(W - 0.02, 0.22, 0.22), new THREE.Vector3(0, H - 0.115, z), this._darkWood);
    }

    this.door = this.makeDoor('store_door', StoreRoom.DOOR_W, StoreRoom.DOOR_H, new THREE.Vector3(x0, 0, fz), this.group, 100, 0);
  }

  private buildProps(): void {
    const D = StoreRoom.D;
    for (const x of [-2.2, 0.0, 2.2]) {
      this.solid(new THREE.Vector3(0.1, 2.2, 0.5), new THREE.Vector3(x - 0.9, 1.102, -D / 2 + 0.31), this._darkWood);
      this.solid(new THREE.Vector3(0.1, 2.2, 0.5), new THREE.Vector3(x + 0.9, 1.102, -D / 2 + 0.31), this._darkWood);
      for (let i = 0; i < 3; i++) {
        const y = 0.45 + i * 0.7;
        this.solid(new THREE.Vector3(1.78, 0.06, 0.48), new THREE.Vector3(x, y, -D / 2 + 0.31), this._wood);
        for (let j = 0; j < 4; j++) {
          const h = 0.16 + texHash(i * 7 + j, Math.round(x * 10)) * 0.22;
          this.propBox(
            new THREE.Vector3(0.16, h, 0.16),
            new THREE.Vector3(x - 0.65 + j * 0.4, y + 0.032 + h / 2, -D / 2 + 0.31),
            this._iron,
          );
        }
      }
    }

    const sacks = [
      new THREE.Vector3(2.3, 0.205, -0.4),
      new THREE.Vector3(2.3, 0.205, 0.3),
      new THREE.Vector3(2.3, 0.205, 1.0),
      new THREE.Vector3(1.6, 0.205, 0.0),
      new THREE.Vector3(1.6, 0.205, 0.7),
      new THREE.Vector3(2.3, 0.59, -0.05),
      new THREE.Vector3(2.3, 0.59, 0.65),
      new THREE.Vector3(1.6, 0.59, 0.35),
      new THREE.Vector3(2.3, 0.97, 0.3),
    ];
    sacks.forEach((pos, i) => {
      const cap = new THREE.CapsuleGeometry(0.2, 0.38, 4, 8);
      const yaw = ((texHash(i, 3) - 0.5) * 16.0 * Math.PI) / 180;
      const m = new THREE.Matrix4()
        .makeTranslation(pos.x, pos.y, pos.z)
        .multiply(new THREE.Matrix4().makeRotationY(yaw))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      this.batch(cap, m, this._sack, 2);
      cap.dispose();
      const rotY = new THREE.Matrix4().makeRotationY(yaw);
      const worldXf = this.group.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(pos.x, pos.y, pos.z)).multiply(rotY);
      this.collision.addBox(new THREE.Vector3(0.4, 0.4, 0.78), new THREE.Vector3(0, 0, 0), worldXf);
      this.interactableBox(`sack_${i}`, 'Inspect supply sack', new THREE.Vector3(0.42, 0.42, 0.8), pos, () => {});
    });

    for (const p of [
      new THREE.Vector3(-2.4, 0.453, 1.5),
      new THREE.Vector3(-1.7, 0.453, 1.9),
      new THREE.Vector3(-2.4, 0.453, 0.6),
    ]) {
      const cyl = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 10);
      this.batch(cyl, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), this._wood, 2);
      cyl.dispose();
      const hoop = new THREE.CylinderGeometry(0.315, 0.315, 0.06, 10);
      for (const y of [-0.28, 0.28]) {
        this.batch(hoop, new THREE.Matrix4().makeTranslation(p.x, p.y + y, p.z), this._iron, 2);
      }
      hoop.dispose();
      // Brass spigot detail on front of barrel
      this.propBox(new THREE.Vector3(0.05, 0.05, 0.12), new THREE.Vector3(p.x, p.y - 0.18, p.z + 0.32), this._iron);
      const worldXf = this.group.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
      this.collision.addBox(new THREE.Vector3(0.6, 0.9, 0.6), new THREE.Vector3(0, 0, 0), worldXf);
    }

    this.solid(new THREE.Vector3(0.9, 0.7, 0.9), new THREE.Vector3(-2.3, 0.352, -1.0), this._darkWood);
    this.solid(new THREE.Vector3(0.7, 0.5, 0.7), new THREE.Vector3(-2.3, 0.955, -1.0), this._wood);
    this.solid(new THREE.Vector3(0.8, 0.6, 0.8), new THREE.Vector3(0.3, 0.302, -1.3), this._wood);

    // Table + tin cup + folded ledger
    this.solid(new THREE.Vector3(1.2, 0.07, 0.7), new THREE.Vector3(-0.3, 0.85, 0.4), this._wood);
    for (const [cx, cz] of [
      [-0.5, -0.28],
      [0.5, -0.28],
      [-0.5, 0.28],
      [0.5, 0.28],
    ]) {
      this.propBox(new THREE.Vector3(0.07, 0.81, 0.07), new THREE.Vector3(-0.3 + cx, 0.408, 0.4 + cz), this._darkWood);
    }
    const cup = new THREE.CylinderGeometry(0.05, 0.04, 0.1, 8);
    this.batch(cup, new THREE.Matrix4().makeTranslation(-0.1, 0.938, 0.4), this._iron, 2);
    cup.dispose();
    this.propBox(new THREE.Vector3(0.26, 0.03, 0.2), new THREE.Vector3(-0.55, 0.902, 0.45), this._sack);
  }

  private buildLights(): void {
    this.propBox(new THREE.Vector3(0.02, 0.5, 0.02), new THREE.Vector3(0.0, StoreRoom.H - 0.25, -0.3), this._iron);
    this.lanternMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 3.0,
    });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.2, 8), this.lanternMat);
    lamp.position.set(0.0, 2.1, -0.3);
    this.group.add(lamp);

    this.lanternLight = new THREE.PointLight(0xffffff, 4.5, 7.5, 1.3);
    this.lanternLight.position.set(0.0, 2.05, -0.3);
    this.group.add(this.lanternLight);

    if (this.underground) {
      // Underground store lamp is dry; only the keeper's hand lantern illuminates it
      this.toggleLantern();
    }
  }

  public toggleLantern(): void {
    this.lanternOn = !this.lanternOn;
    this.lanternLight.visible = this.lanternOn;
    this.lanternMat.emissiveIntensity = this.lanternOn ? 3.0 : 0.0;
    this.lanternMat.color.setHex(this.lanternOn ? 0xffffff : 0x262626);
  }

  public update(delta: number): void {
    this.door.update(delta);
    if (!this.lanternOn) return;
    this.flickerT += delta;
    const f = 1.0 + 0.05 * Math.sin(this.flickerT * 9.0) + 0.04 * Math.sin(this.flickerT * 23.0 + 1.0);
    this.lanternLight.intensity = 4.5 * f;
  }
}
