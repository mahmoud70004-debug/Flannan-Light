import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { AudioEngine } from './audio';
import type { CollisionWorld } from './physics';

export interface SubtitleCue {
  speaker?: string;
  text: string;
  /** voice = someone speaks; thought = Christopher; sound = a caption for a noise. */
  kind: 'voice' | 'thought' | 'sound';
}

export class DoorController {
  public group: THREE.Group;
  public isOpen = false;
  public openAngleDeg = 100;
  public openTime = 0.85;
  public closeTime = 0.7;
  private currentDeg = 0;
  private startDeg = 0;
  private targetDeg = 0;
  private animT = 1;
  private animDur = 0.85;
  private leafMeshGroup: THREE.Group;
  private onToggleCaption?: (open: boolean) => void;
  private closeSoundPending = false;
  /** Set while a scene needs this door left alone. */
  public locked = false;
  public onUsed?: (open: boolean) => void;
  /** An open leaf that the wind gives a push, now and then. 1 is just pushed. */
  private pushed = 0;
  private cachedColliderMatrix = new THREE.Matrix4();
  private colliderMatrixDirty = true;
  private doorWidth = 1;
  /** The pin sits on the face the door opens toward, as a real hinge does, so the leaf swings clear of its frame. */
  private leafZ = 0;

  /** 0 shut, 1 wide open. */
  public get openness(): number {
    return Math.min(1, Math.abs(this.currentDeg / this.openAngleDeg));
  }

  constructor(
    id: string,
    width: number,
    height: number,
    hingePos: THREE.Vector3,
    parent: THREE.Object3D,
    collision: CollisionWorld,
    darkWoodMat: THREE.Material,
    ironMat: THREE.Material,
    openAngleDeg = 100,
    parentYawRad = 0,
    onToggleCaption?: (open: boolean) => void,
  ) {
    this.openAngleDeg = openAngleDeg;
    this.onToggleCaption = onToggleCaption;
    this.doorWidth = width;
    this.group = new THREE.Group();
    this.group.position.copy(hingePos);
    this.group.rotation.y = parentYawRad;
    parent.add(this.group);

    this.leafMeshGroup = new THREE.Group();
    this.leafZ = Math.sign(openAngleDeg) * 0.08;
    this.leafMeshGroup.position.set(0, height * 0.5, -this.leafZ);
    this.group.add(this.leafMeshGroup);

    const woodGeoms: THREE.BufferGeometry[] = [];
    const ironGeoms: THREE.BufferGeometry[] = [];
    const pushPart = (size: THREE.Vector3, pos: THREE.Vector3, target: THREE.BufferGeometry[]) => {
      const g = new THREE.BoxGeometry(size.x, size.y, size.z);
      g.translate(pos.x, pos.y, pos.z + this.leafZ);
      target.push(g);
    };

    pushPart(new THREE.Vector3(width - 0.04, height - 0.04, 0.12), new THREE.Vector3(width * 0.5, 0, 0), woodGeoms);
    pushPart(new THREE.Vector3(0.09, height - 0.06, 0.145), new THREE.Vector3(0.06, 0, 0), woodGeoms);
    pushPart(new THREE.Vector3(0.09, height - 0.06, 0.145), new THREE.Vector3(width - 0.06, 0, 0), woodGeoms);
    for (const y of [-0.3 * height, 0.3 * height]) {
      pushPart(new THREE.Vector3(width - 0.08, 0.11, 0.155), new THREE.Vector3(width * 0.5, y, 0), ironGeoms);
      for (const sx of [0.14, width * 0.5, width - 0.18]) {
        pushPart(new THREE.Vector3(0.035, 0.035, 0.175), new THREE.Vector3(sx, y, 0), ironGeoms);
      }
    }
    pushPart(new THREE.Vector3(0.055, 0.2, 0.21), new THREE.Vector3(width - 0.15, 0, 0), ironGeoms);
    pushPart(new THREE.Vector3(0.045, 0.045, 0.25), new THREE.Vector3(width - 0.15, -0.04, 0), ironGeoms);

    const addMerged = (geoms: THREE.BufferGeometry[], mat: THREE.Material) => {
      const merged = BufferGeometryUtils.mergeGeometries(geoms, false);
      for (const g of geoms) g.dispose();
      if (!merged) return;
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = true;
      m.userData.leaf = true; // it cannot stand in its own light (see lightWalls.ts)
      m.receiveShadow = true;
      this.leafMeshGroup.add(m);
    };
    addMerged(woodGeoms, darkWoodMat);
    addMerged(ironGeoms, ironMat);

    const leafOffsetMat = new THREE.Matrix4().makeTranslation(width * 0.5, 0, this.leafZ);
    collision.addDynamicBox({
      id: `${id}_leaf`,
      halfExtents: new THREE.Vector3((width - 0.04) * 0.5, (height - 0.04) * 0.5, 0.06),
      enabled: () => !this.isOpen && this.animT >= 1,
      getMatrixWorld: () => {
        if (this.colliderMatrixDirty) {
          this.leafMeshGroup.updateMatrixWorld(true);
          this.cachedColliderMatrix.copy(this.leafMeshGroup.matrixWorld).multiply(leafOffsetMat);
          this.colliderMatrixDirty = false;
        }
        return this.cachedColliderMatrix;
      },
    });

    const leafAnchor = new THREE.Object3D();
    leafAnchor.position.set(width * 0.5, 0, this.leafZ);
    this.leafMeshGroup.add(leafAnchor);

    collision.addInteractable({
      id: `${id}_catch`,
      object3D: leafAnchor,
      boxSize: new THREE.Vector3(width, height, 0.42),
      getPrompt: () => (this.isOpen ? 'Close door' : 'Open door'),
      interact: () => {
        if (this.locked) {
          void AudioEngine.playAt('door_close', this.worldCentre(), -12, 12);
          return;
        }
        this.toggle();
        this.onUsed?.(this.isOpen);
      },
    });
  }

  public toggle(): void {
    this.setOpen(!this.isOpen, true);
  }

  public setOpen(value: boolean, animate = true): void {
    this.isOpen = value;
    this.colliderMatrixDirty = true;
    this.pushed = 0;
    if (animate) {
      this.onToggleCaption?.(value);
      this.closeSoundPending = !value;
      this.startDeg = this.currentDeg;
      this.targetDeg = value ? this.openAngleDeg : 0;
      this.animDur = value ? this.openTime : this.closeTime;
      this.animT = 0;
    } else {
      this.currentDeg = value ? this.openAngleDeg : 0;
      this.targetDeg = this.currentDeg;
      this.animT = 1;
      this.leafMeshGroup.rotation.y = (this.currentDeg * Math.PI) / 180;
    }
  }

  /** The wind has hold of it. Only a door that stands open stirs. */
  public push(): boolean {
    if (!this.isOpen || this.animT < 1 || this.pushed > 0 || this.locked) return false;
    this.pushed = 1;
    void AudioEngine.playAt(`creak${1 + Math.floor(Math.random() * 2)}`, this.worldCentre(), -9, 14);
    return true;
  }

  public worldCentre(): THREE.Vector3 {
    this.leafMeshGroup.updateWorldMatrix(true, false);
    return new THREE.Vector3(this.doorWidth * 0.5, 0, this.leafZ).applyMatrix4(this.leafMeshGroup.matrixWorld);
  }

  public update(delta: number): boolean {
    if (this.animT >= 1) {
      if (this.pushed <= 0) return false;
      this.pushed = Math.max(0, this.pushed - delta / 3.4);
      const u = 1 - this.pushed;
      this.leafMeshGroup.rotation.y = ((this.currentDeg - Math.sign(this.openAngleDeg) * 9 * Math.sin(u * Math.PI * 2.5) * (1 - u) ** 1.5) * Math.PI) / 180;
      return true;
    }
    this.animT = Math.min(1, this.animT + delta / Math.max(this.animDur, 0.01));
    if (this.closeSoundPending && this.animT > 0.82) {
      this.closeSoundPending = false; // the latch lands with the leaf, not with the hand
      void AudioEngine.playAt('door_close', this.worldCentre(), -15, 12);
    }
    let k: number;
    if (this.isOpen) {
      const inv = 1 - this.animT;
      k = 1 - inv * inv * inv;
    } else {
      k =
        this.animT < 0.5
          ? 8 * this.animT * this.animT * this.animT * this.animT
          : 1 - Math.pow(-2 * this.animT + 2, 4) / 2;
    }
    this.currentDeg = this.startDeg + (this.targetDeg - this.startDeg) * k;
    this.leafMeshGroup.rotation.y = (this.currentDeg * Math.PI) / 180;
    this.colliderMatrixDirty = true;
    return true;
  }
}
