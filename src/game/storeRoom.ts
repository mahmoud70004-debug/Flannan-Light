import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AudioEngine } from './audio';
import { RoomKit } from './roomKit';
import type { CollisionWorld } from './physics';
import type { DoorController } from './interactables';
import { STORE } from './storePlan';
import { loadStoreGrain, storeLight, storeMaterial, type StoreStuff } from './storeMaterial';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Where the oilskin has been found hanging. Nobody has ever been seen to move it. */
export type CoatAt = 'peg' | 'vault' | 'gallery';

const COAT: Record<CoatAt, { at: THREE.Vector3; yaw: number }> = {
  peg: { at: V(STORE.peg[0], STORE.peg[1], STORE.peg[2]), yaw: Math.PI },
  // Off the rail for the hooks, with its face to the old door
  vault: { at: V(-3.0, -1.43, -8.32), yaw: -Math.PI / 2 },
  // Over the place where the sixth tank stood
  gallery: { at: V(3.42, -1.36, -10.62), yaw: 0 },
};

/** The oil store. The shape of it is made by tools/store/build.py; what moves in it, and what it is lit by, is here. */
export class StoreRoom extends RoomKit {
  public door!: DoorController;
  private readonly parts = new Map<string, THREE.BufferGeometry>();
  private readonly hooks: THREE.Object3D[] = [];
  private readonly coat = new THREE.Group();
  private t = 0;
  private drip = 4;
  /** Air drawn through the store toward its west wall, 0..1. The hooks lean that way before anybody knows why. */
  public pull = 0;

  constructor(collision: CollisionWorld, parent: THREE.Object3D) {
    super(collision);
    parent.add(this.group);
    parent.updateMatrixWorld(true);
    // What shows of the wall from the stair is laid like the stair
    const side = (x0: number, x1: number, y0: number, y1: number) =>
      this.propBox(V(x1 - x0, y1 - y0, 0.13), V((x0 + x1) / 2, (y0 + y1) / 2, -5.268), this._stoneIn);
    side(3.4, 3.742, -3.45, -1.29);
    side(4.858, 5.2, -3.45, -1.29);
    side(3.4, 5.2, -1.29, -0.28);
    this.flushBatches();
    this.door = this.makeDoor('store_door', 1.1, 2.04, V(3.75, STORE.floor + 0.022, -5.46), this.group, 100, 0);
  }

  /** The carved part of it. */
  public async load(url: (path: string) => string): Promise<void> {
    const [{ scene }] = await Promise.all([new GLTFLoader().loadAsync(url('assets/models/store.glb')), loadStoreGrain(url)]);
    scene.updateMatrixWorld(true);
    storeLight.uTower.value.copy(this.group.matrixWorld).invert();
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const m of meshes) {
      const [room, stuff] = m.name.split('_') as [string, StoreStuff];
      if (room === 'walk' || room === 'block') {
        this.collision.addMeshTriangles(m, this.group.matrixWorld, room === 'walk');
        m.geometry.dispose();
      } else if (['rock', 'cask', 'hook', 'coat', 'leaf', 'bolt'].includes(room)) this.parts.set(m.name, m.geometry);
      else {
        m.removeFromParent();
        m.material = storeMaterial(stuff);
        m.matrixAutoUpdate = false;
        this.group.add(m);
      }
    }
    for (const z of [-9.75, -9.2, -8.62]) {
      const h = this.piece('hook');
      h.position.set(-3.0, STORE.floor + 2.41, z);
      this.group.add(h);
      this.hooks.push(h);
    }
    this.coat.add(this.piece('coat'));
    this.group.add(this.coat);
    this.hangCoat('peg');
    const water = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.5).rotateX(-Math.PI / 2), storeMaterial('water'));
    water.position.set(0.68, STORE.water, -7.18);
    this.group.add(water);
  }

  public shape(name: string): THREE.BufferGeometry | undefined {
    return this.parts.get(name);
  }

  /** One of the things that move by themselves, about its own middle. */
  public piece(name: string): THREE.Group {
    const g = new THREE.Group();
    for (const [key, geometry] of this.parts) {
      const [what, stuff] = key.split('_') as [string, StoreStuff];
      if (what === name) g.add(new THREE.Mesh(geometry, storeMaterial(stuff, name === 'coat' && stuff === 'cloth')));
    }
    return g;
  }

  public hangCoat(where: CoatAt): void {
    this.coat.position.copy(COAT[where].at);
    this.coat.rotation.y = COAT[where].yaw;
    this.coat.updateMatrixWorld(true);
  }

  /** The middle of it, in the tower's own space. */
  public coatAt(): THREE.Vector3 {
    return this.coat.position.clone().add(V(0, -0.4, 0));
  }

  /** `near`: he is in the store, or on the stair to it. */
  public update(delta: number, near = true): boolean {
    const moved = this.door.update(delta);
    storeLight.uDoor.value = this.door.openness;
    if (!near) return moved;
    this.t += delta;
    storeLight.uPull.value += (this.pull - storeLight.uPull.value) * (1 - Math.exp(-0.8 * delta));
    const pull = storeLight.uPull.value;
    this.hooks.forEach((h, i) => {
      const own = this.t * (1.9 - i * 0.13) + i * 2.1;
      const gust = 0.7 + 0.3 * Math.sin(this.t * 0.7 + i);
      h.rotation.z = -pull * 0.3 * gust + (0.012 + 0.035 * pull) * Math.sin(own);
      h.rotation.x = 0.014 * Math.sin(own * 0.83 + 1);
    });
    // Something falls into the cistern now and then, and the rings go out from it
    storeLight.uDrop.value.z += delta;
    this.drip -= delta;
    if (this.drip <= 0) {
      this.drip = 6 + Math.random() * 11;
      storeLight.uDrop.value.set(-0.1 + Math.random() * 1.9, -8.2 + Math.random() * 2, 0);
      const at = this.group.localToWorld(V(storeLight.uDrop.value.x, STORE.water, storeLight.uDrop.value.y));
      void AudioEngine.playAt(`drip${1 + Math.floor(Math.random() * 4)}`, at, 3, 20, 2.2, 'near');
    }
    return moved;
  }
}
