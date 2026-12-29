import * as THREE from 'three';
import { swell } from './meshBuilder';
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

  // Interior material variants: 13% indirect skylight so unlit rooms remain genuinely dark while exterior stays bright
  protected _stoneIn!: THREE.MeshStandardMaterial;
  protected _woodIn!: THREE.MeshStandardMaterial;
  protected _darkWoodIn!: THREE.MeshStandardMaterial;
  protected _sackIn!: THREE.MeshStandardMaterial;
  protected _ironIn!: THREE.MeshStandardMaterial;
  protected _plasterIn!: THREE.MeshStandardMaterial;
  protected _whitewashIn!: THREE.MeshStandardMaterial;
  protected _flagsIn!: THREE.MeshStandardMaterial;

  private batches = new Map<string, { mat: THREE.Material; layer: number; geoms: THREE.BufferGeometry[] }>();
  protected collision: CollisionWorld;

  constructor(collision: CollisionWorld) {
    this.collision = collision;
    this.initMaterials();
  }

  protected initMaterials(): void {
    this._stone = Tex.material(Tex.bricks(), 'bricks', 1.25, 1.0, 2.8);
    this._wood = Tex.material(Tex.planks(), 'planks', 1.2, 1.0, 2.1);
    this._darkWood = Tex.material(Tex.planks(), 'planks', 1.2, 0.54, 2.1);
    this._sack = Tex.material(Tex.burlap(), 'burlap', 0.45, 1.0, 1.6);
    this._iron = Tex.material(Tex.rough(), 'rough', 1.1, 0.78, 1.35);
    this._plaster = Tex.material(Tex.plaster(), 'plaster', 2.2, 0.85, 1.25);
    this._whitewash = Tex.material(Tex.masonry(), 'masonry', 2.4, 1.0, 2.7);
    this._flags = Tex.material(Tex.flagstone(), 'flagstone', 2.2, 0.9, 2.9);

    const ind = 0.38;
    this._stoneIn = Tex.material(Tex.bricks(), 'bricks', 1.25, 0.95, 2.8, false, ind);
    this._woodIn = Tex.material(Tex.planks(), 'planks', 1.2, 0.95, 2.1, false, ind);
    this._darkWoodIn = Tex.material(Tex.planks(), 'planks', 1.2, 0.5, 2.1, false, ind);
    this._sackIn = Tex.material(Tex.burlap(), 'burlap', 0.45, 0.95, 1.6, false, ind);
    this._ironIn = Tex.material(Tex.rough(), 'rough', 1.1, 0.76, 1.35, false, ind);
    this._plasterIn = Tex.material(Tex.plaster(), 'plaster', 2.2, 0.82, 1.25, false, ind);
    this._whitewashIn = Tex.material(Tex.masonry(), 'masonry', 2.4, 0.95, 2.7, false, ind);
    this._flagsIn = Tex.material(Tex.flagstone(), 'flagstone', 2.2, 0.88, 2.9, false, ind);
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
    const s = swell();
    const g = new THREE.BoxGeometry(size.x + s, size.y + s, size.z + s);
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
    const s = swell();
    const g = new THREE.BoxGeometry(size.x + s, size.y + s, size.z + s);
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
