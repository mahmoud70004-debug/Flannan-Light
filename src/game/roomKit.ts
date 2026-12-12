import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { Tex } from './tex';
import type { CollisionWorld } from './physics';
import { DoorController } from './interactables';

export class RoomKit {
  public group = new THREE.Group();
  protected _stone!: THREE.MeshStandardMaterial;
  protected _wood!: THREE.MeshStandardMaterial;
  protected _darkWood!: THREE.MeshStandardMaterial;
  protected _sack!: THREE.MeshStandardMaterial;
  protected _iron!: THREE.MeshStandardMaterial;
  protected _plaster!: THREE.MeshStandardMaterial;
  protected _whitewash!: THREE.MeshStandardMaterial;
  protected _flags!: THREE.MeshStandardMaterial;

  private batches = new Map<string, { mat: THREE.Material; layer: number; geoms: THREE.BufferGeometry[] }>();
  protected collision: CollisionWorld;

  constructor(collision: CollisionWorld) {
    this.collision = collision;
    this.initMaterials();
  }

  protected initMaterials(): void {
    this._stone = Tex.material(Tex.bricks(), 'bricks', 1.0, 1.0, 2.5);
    this._wood = Tex.material(Tex.planks(), 'planks', 1.0, 1.0, 1.6);
    this._darkWood = Tex.material(Tex.planks(), 'planks', 1.0, 0.55, 1.6);
    this._sack = Tex.material(Tex.burlap(), 'burlap', 0.5, 1.0, 1.2);
    this._iron = Tex.material(Tex.rough(), 'rough', 1.0, 0.8, 1.0);
    this._plaster = Tex.material(Tex.plaster(), 'plaster', 2.0, 0.85, 0.8);
    this._whitewash = Tex.material(Tex.masonry(), 'masonry', 2.0, 1.0, 2.2);
    this._flags = Tex.material(Tex.flagstone(), 'flagstone', 2.0, 0.9, 2.5);
  }

  protected batch(geom: THREE.BufferGeometry, xform: THREE.Matrix4, mat: THREE.Material, layer = 2): void {
    const key = `${mat.uuid}:${layer}`;
    let entry = this.batches.get(key);
    if (!entry) {
      entry = { mat, layer, geoms: [] };
      this.batches.set(key, entry);
    }
    const g = geom.clone();
    g.applyMatrix4(xform);
    if (g.index) {
      const nonIndexed = g.toNonIndexed();
      g.dispose();
      entry.geoms.push(nonIndexed);
    } else {
      entry.geoms.push(g);
    }
  }

  protected batchBox(
    size: THREE.Vector3,
    pos: THREE.Vector3,
    mat: THREE.Material,
    layer = 2,
    rotMat?: THREE.Matrix4,
  ): void {
    const g = new THREE.BoxGeometry(size.x, size.y, size.z);
    const m = rotMat ? rotMat.clone() : new THREE.Matrix4();
    m.setPosition(pos);
    this.batch(g, m, mat, layer);
    g.dispose();
  }

  protected flushBatches(): void {
    for (const entry of this.batches.values()) {
      if (entry.geoms.length === 0) continue;
      const merged = BufferGeometryUtils.mergeGeometries(entry.geoms, false);
      for (const g of entry.geoms) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, entry.mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.layer = entry.layer;
      this.group.add(mesh);
    }
    this.batches.clear();
  }

  protected solid(
    size: THREE.Vector3,
    pos: THREE.Vector3,
    mat: THREE.Material,
    rotMat?: THREE.Matrix4,
    layer = 2,
  ): void {
    const m = rotMat ? rotMat.clone() : new THREE.Matrix4();
    m.setPosition(pos);
    const g = new THREE.BoxGeometry(size.x, size.y, size.z);
    this.batch(g, m, mat, layer);
    g.dispose();

    // Register collision in local space; will be transformed when Lighthouse/StoreRoom mounts
    this.group.updateMatrixWorld(true);
    const worldXf = this.group.matrixWorld.clone().multiply(m);
    this.collision.addBox(size, new THREE.Vector3(0, 0, 0), worldXf);
  }

  protected propBox(size: THREE.Vector3, pos: THREE.Vector3, mat: THREE.Material, layer = 2): void {
    this.batchBox(size, pos, mat, layer);
  }

  protected interactableBox(id: string, label: string, size: THREE.Vector3, pos: THREE.Vector3, onInteract: () => void): void {
    const anchor = new THREE.Object3D();
    anchor.position.copy(pos);
    this.group.add(anchor);
    this.collision.addInteractable({
      id,
      object3D: anchor,
      boxSize: size,
      getPrompt: () => label,
      interact: onInteract,
    });
  }

  protected makeDoor(
    id: string,
    width: number,
    height: number,
    hinge: THREE.Vector3,
    parent: THREE.Object3D = this.group,
    openAngleDeg = 100,
    parentYawRad = 0,
  ): DoorController {
    return new DoorController(
      id,
      width,
      height,
      hinge,
      parent,
      this.collision,
      this._darkWood,
      this._iron,
      openAngleDeg,
      parentYawRad,
    );
  }
}
