import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AudioEngine } from './audio';
import { RoomKit } from './roomKit';
import { texHash } from './tex';
import type { CollisionWorld } from './physics';
import type { DoorController } from './interactables';
import { CELLAR_ANNEX_BOUNDS, HIDDEN_DOOR } from './lighthouseLayout';

/** A full sack lying on its side: slumped flat underneath, sewn shut at the ends, with two ears to lift it by. */
function sackGeometry(seed: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 14, 12);
  g.rotateX(Math.PI / 2); // poles at the sewn ends
  const p = g.attributes.position;
  const soft = (v: number, k: number) => Math.sign(v) * Math.abs(v) ** k;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const end = Math.max(0, (Math.abs(z) - 0.72) / 0.28);
    const r = Math.hypot(p.getX(i), p.getY(i)) || 1;
    const full = Math.sqrt(1 - Math.min(1, Math.abs(z)) ** 5);
    const cx = p.getX(i) / r;
    const cy = p.getY(i) / r;
    const lump = 1 + 0.045 * Math.sin(cx * 5 + z * 7 + seed * 1.9) + 0.035 * Math.sin(cy * 6 - z * 9 + seed * 2.7);
    // toward the seam it loses its height but keeps its width
    const x = soft(cx, 0.8) * 0.245 * Math.max(full, end * 0.72) * lump;
    let y = soft(cy, 0.85) * 0.2 * Math.max(full * (1 - end * 0.85), 0.02) * lump;
    y = Math.max(y, -0.185) - end * 0.05;
    p.setXYZ(i, x, y, soft(z, 1.05) * 0.36 + end * Math.abs(cx) ** 6 * 0.03 * Math.sign(z));
  }
  g.computeVertexNormals();
  return g;
}

export class StoreRoom extends RoomKit {
  public static readonly W = 6.0;
  public static readonly D = 5.0;
  public static readonly H = 2.8;
  public static readonly DOOR_X = 1.6;
  public static readonly DOOR_W = 1.1;
  public static readonly DOOR_H = 2.1;
  public static readonly WALL_T = 0.3;

  public door!: DoorController;
  public underground = false;

  constructor(collision: CollisionWorld, position: THREE.Vector3, parent: THREE.Object3D, underground = true) {
    super(collision);
    this.underground = underground;
    this.group.position.copy(position);
    parent.add(this.group);
    parent.updateMatrixWorld(true);
    this.group.updateMatrixWorld(true);
    this.buildShell();
    this.buildProps();
    this.buildVaultAnnex();
    this.flushBatches();
  }

  public applyShadows(_level: number): void {
    // Underground store relies solely on the keeper's handheld lantern and dim cellar sconce
  }

  private buildShell(): void {
    const W = StoreRoom.W;
    const D = StoreRoom.D;
    const H = StoreRoom.H;
    const t = StoreRoom.WALL_T;

    // Floor & ceiling sit cleanly outside wall inner span without Z-fighting wall ends
    this.solid(new THREE.Vector3(W + 2 * t, t, D + 2 * t), new THREE.Vector3(0, -t / 2 - 0.002, 0), this._woodIn);
    this.solid(new THREE.Vector3(W + 2 * t, t, D + 2 * t), new THREE.Vector3(0, H + t / 2 + 0.002, 0), this._darkWoodIn);

    // Back wall & east wall span cleanly
    this.solid(new THREE.Vector3(W - 0.008, H, t), new THREE.Vector3(0, H / 2, -D / 2 - t / 2), this._stoneIn);
    this.solid(new THREE.Vector3(t, H, D + 2 * t), new THREE.Vector3(W / 2 + t / 2, H / 2, 0), this._stoneIn);

    // West wall split cleanly around open stone archway leading to Cistern & Provision Annex
    const archHalf = CELLAR_ANNEX_BOUNDS.doorwayZHalf;
    const archH = CELLAR_ANNEX_BOUNDS.doorwayHeight;
    const wx = -W / 2 - t / 2;
    const northSeg = D / 2 + t - archHalf;
    const southSeg = D / 2 + t - archHalf;
    this.solid(
      new THREE.Vector3(t, H, northSeg),
      new THREE.Vector3(wx, H / 2, -archHalf - northSeg / 2),
      this._stoneIn,
    );
    this.solid(
      new THREE.Vector3(t, H, southSeg),
      new THREE.Vector3(wx, H / 2, archHalf + southSeg / 2),
      this._stoneIn,
    );
    this.solid(
      new THREE.Vector3(t, H - archH, archHalf * 2 + 0.02),
      new THREE.Vector3(wx, archH + (H - archH) / 2, 0),
      this._stoneIn,
    );
    // Dressed stone archway jambs & lintel
    this.propBox(new THREE.Vector3(t + 0.08, archH, 0.14), new THREE.Vector3(wx, archH / 2, -archHalf - 0.06), this._stoneIn);
    this.propBox(new THREE.Vector3(t + 0.08, archH, 0.14), new THREE.Vector3(wx, archH / 2, archHalf + 0.06), this._stoneIn);
    this.propBox(new THREE.Vector3(t + 0.1, 0.18, archHalf * 2 + 0.28), new THREE.Vector3(wx, archH + 0.09, 0), this._stoneIn);

    const fz = D / 2 + t / 2;
    const x0 = StoreRoom.DOOR_X - StoreRoom.DOOR_W / 2;
    const x1 = StoreRoom.DOOR_X + StoreRoom.DOOR_W / 2;
    const leftW = x0 - -W / 2 - 0.004;
    const rightW = W / 2 - x1 - 0.004;
    this.solid(new THREE.Vector3(leftW, H, t), new THREE.Vector3(-W / 2 + leftW / 2 + 0.002, H / 2, fz), this._stoneIn);
    this.solid(new THREE.Vector3(rightW, H, t), new THREE.Vector3(x1 + rightW / 2 + 0.002, H / 2, fz), this._stoneIn);
    this.solid(
      new THREE.Vector3(StoreRoom.DOOR_W, H - StoreRoom.DOOR_H - 0.004, t),
      new THREE.Vector3(StoreRoom.DOOR_X, StoreRoom.DOOR_H + (H - StoreRoom.DOOR_H) / 2, fz),
      this._stoneIn,
    );

    for (const z of [-1.8, -0.2, 1.4]) {
      this.propBox(new THREE.Vector3(W - 0.02, 0.24, 0.24), new THREE.Vector3(0, H - 0.12, z), this._darkWoodIn);
      // Wall corbels & knee braces supporting every heavy cellar beam
      this.propBox(new THREE.Vector3(0.28, 0.36, 0.18), new THREE.Vector3(W / 2 - 0.14, H - 0.38, z), this._darkWoodIn);
      this.propBox(new THREE.Vector3(0.18, 0.14, 0.28), new THREE.Vector3(W / 2 - 0.09, H - 0.19, z), this._stoneIn);
      if (Math.abs(z) > 0.85) {
        this.propBox(new THREE.Vector3(0.28, 0.36, 0.18), new THREE.Vector3(-W / 2 + 0.14, H - 0.38, z), this._darkWoodIn);
        this.propBox(new THREE.Vector3(0.18, 0.14, 0.28), new THREE.Vector3(-W / 2 + 0.09, H - 0.19, z), this._stoneIn);
      }
    }

    // Dressed stone wall pilasters along cellar bays + stone floor skirting
    for (const z of [-1.8, 1.4]) {
      for (const sx of [-1, 1]) {
        this.propBox(new THREE.Vector3(0.16, H - 0.24, 0.26), new THREE.Vector3(sx * (W / 2 - 0.06), H / 2 - 0.1, z), this._stoneIn);
      }
    }
    this.propBox(new THREE.Vector3(W, 0.16, 0.12), new THREE.Vector3(0, 0.08, -D / 2 + 0.05), this._stoneIn);
    this.propBox(new THREE.Vector3(0.12, 0.16, D), new THREE.Vector3(W / 2 - 0.05, 0.08, 0), this._stoneIn);

    // Stone doorway surround around cellar door (rests flush on y = 0 floor)
    this.propBox(new THREE.Vector3(0.14, StoreRoom.DOOR_H, 0.34), new THREE.Vector3(x0 - 0.07, StoreRoom.DOOR_H / 2, fz), this._stoneIn);
    this.propBox(new THREE.Vector3(0.14, StoreRoom.DOOR_H, 0.34), new THREE.Vector3(x1 + 0.07, StoreRoom.DOOR_H / 2, fz), this._stoneIn);
    this.propBox(new THREE.Vector3(StoreRoom.DOOR_W + 0.28, 0.18, 0.36), new THREE.Vector3(StoreRoom.DOOR_X, StoreRoom.DOOR_H + 0.09, fz), this._stoneIn);

    this.door = this.makeDoor(
      'store_door',
      StoreRoom.DOOR_W,
      StoreRoom.DOOR_H - 0.06,
      new THREE.Vector3(x0, 0.022, fz - 0.11),
      this.group,
      100,
      0,
    );
  }

  private buildProps(): void {
    const D = StoreRoom.D;
    for (const x of [-2.2, 0.0, 2.2]) {
      this.solid(new THREE.Vector3(0.1, 2.2, 0.5), new THREE.Vector3(x - 0.9, 1.102, -D / 2 + 0.31), this._darkWoodIn);
      this.solid(new THREE.Vector3(0.1, 2.2, 0.5), new THREE.Vector3(x + 0.9, 1.102, -D / 2 + 0.31), this._darkWoodIn);
      this.propBox(new THREE.Vector3(1.9, 0.1, 0.52), new THREE.Vector3(x, 2.22, -D / 2 + 0.31), this._darkWoodIn);
      for (let i = 0; i < 3; i++) {
        const y = 0.45 + i * 0.7;
        this.solid(new THREE.Vector3(1.78, 0.06, 0.48), new THREE.Vector3(x, y, -D / 2 + 0.31), this._woodIn);
        for (let j = 0; j < 4; j++) {
          const h = 0.16 + texHash(i * 7 + j, Math.round(x * 10)) * 0.22;
          const cx = x - 0.65 + j * 0.4;
          const cy = y + 0.032 + h / 2;
          const cz = -D / 2 + 0.31;
          this.propBox(new THREE.Vector3(0.16, h, 0.16), new THREE.Vector3(cx, cy, cz), this._ironIn);
          this.propBox(new THREE.Vector3(0.05, 0.04, 0.05), new THREE.Vector3(cx, cy + h / 2 + 0.02, cz), this._ironIn);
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
      const cap = sackGeometry(i);
      const yaw = ((texHash(i, 3) - 0.5) * 16.0 * Math.PI) / 180;
      const m = new THREE.Matrix4()
        .makeTranslation(pos.x, pos.y, pos.z)
        .multiply(new THREE.Matrix4().makeRotationY(yaw));
      this.batch(cap, m, this._sackIn, 2);
      cap.dispose();
      const rotY = new THREE.Matrix4().makeRotationY(yaw);
      const worldXf = this.group.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(pos.x, pos.y, pos.z)).multiply(rotY);
      this.collision.addBox(new THREE.Vector3(0.4, 0.4, 0.78), new THREE.Vector3(0, 0, 0), worldXf);
    });

    this.propBox(new THREE.Vector3(1.3, 0.04, 1.9), new THREE.Vector3(1.98, 0.02, 0.35), this._darkWoodIn);

    for (const p of [
      new THREE.Vector3(-2.4, 0.453, 1.5),
      new THREE.Vector3(-1.7, 0.453, 1.9),
      new THREE.Vector3(-2.4, 0.453, 0.95),
    ]) {
      const cyl = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12);
      this.batch(cyl, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), this._woodIn, 2);
      cyl.dispose();
      const hoop = new THREE.CylinderGeometry(0.315, 0.315, 0.06, 12);
      for (const y of [-0.3, -0.05, 0.3]) {
        this.batch(hoop, new THREE.Matrix4().makeTranslation(p.x, p.y + y, p.z), this._ironIn, 2);
      }
      hoop.dispose();
      this.propBox(new THREE.Vector3(0.05, 0.05, 0.12), new THREE.Vector3(p.x, p.y - 0.18, p.z + 0.32), this._ironIn);
      this.propBox(new THREE.Vector3(0.64, 0.05, 0.12), new THREE.Vector3(p.x, 0.025, p.z), this._darkWoodIn);
      const worldXf = this.group.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
      this.collision.addBox(new THREE.Vector3(0.6, 0.9, 0.6), new THREE.Vector3(0, 0, 0), worldXf);
    }

    // Iron-strapped shipping crates (shifted cleanly out of the west archway approach z in [-0.72, 0.72])
    this.solid(new THREE.Vector3(0.9, 0.7, 0.9), new THREE.Vector3(-2.3, 0.352, -1.35), this._darkWoodIn);
    this.propBox(new THREE.Vector3(0.93, 0.06, 0.93), new THREE.Vector3(-2.3, 0.64, -1.35), this._ironIn);
    this.propBox(new THREE.Vector3(0.93, 0.06, 0.93), new THREE.Vector3(-2.3, 0.09, -1.35), this._ironIn);
    this.solid(new THREE.Vector3(0.7, 0.5, 0.7), new THREE.Vector3(-2.3, 0.955, -1.35), this._woodIn);
    this.propBox(new THREE.Vector3(0.73, 0.05, 0.73), new THREE.Vector3(-2.3, 1.16, -1.35), this._ironIn);
    this.solid(new THREE.Vector3(0.8, 0.6, 0.8), new THREE.Vector3(0.3, 0.302, -1.3), this._woodIn);
    this.propBox(new THREE.Vector3(0.83, 0.05, 0.83), new THREE.Vector3(0.3, 0.55, -1.3), this._ironIn);

    // Workbench with iron brackets, tin cup, folded sack & ledger tools
    this.solid(new THREE.Vector3(1.2, 0.07, 0.7), new THREE.Vector3(-0.3, 0.85, 0.4), this._woodIn);
    for (const [cx, cz] of [
      [-0.5, -0.28],
      [0.5, -0.28],
      [-0.5, 0.28],
      [0.5, 0.28],
    ]) {
      this.propBox(new THREE.Vector3(0.07, 0.81, 0.07), new THREE.Vector3(-0.3 + cx, 0.408, 0.4 + cz), this._darkWoodIn);
    }
    this.propBox(new THREE.Vector3(1.04, 0.04, 0.04), new THREE.Vector3(-0.3, 0.22, 0.14), this._darkWoodIn);
    this.propBox(new THREE.Vector3(1.04, 0.04, 0.04), new THREE.Vector3(-0.3, 0.22, 0.66), this._darkWoodIn);
    const cup = new THREE.CylinderGeometry(0.05, 0.04, 0.1, 8);
    this.batch(cup, new THREE.Matrix4().makeTranslation(-0.1, 0.938, 0.4), this._ironIn, 2);
    cup.dispose();
    this.propBox(new THREE.Vector3(0.26, 0.03, 0.2), new THREE.Vector3(-0.55, 0.902, 0.45), this._sackIn);

    // Wall iron hooks by entrance
    const fz = D / 2 + StoreRoom.WALL_T / 2;
    for (const hx of [0.65, 0.92]) {
      this.propBox(new THREE.Vector3(0.04, 0.14, 0.08), new THREE.Vector3(hx, 1.55, fz - StoreRoom.WALL_T / 2 - 0.04), this._ironIn);
    }
  }

  private buildVaultAnnex(): void {
    const H = StoreRoom.H;
    const t = StoreRoom.WALL_T;
    const { annexW, annexD, annexCenterX, annexCenterZ } = CELLAR_ANNEX_BOUNDS;
    const xL = annexCenterX - annexW / 2;
    const zN = annexCenterZ - annexD / 2;
    const zS = annexCenterZ + annexD / 2;

    // Continuous thick stone flagstone floor & vaulted ceiling overlapping archway threshold cleanly
    this.solid(new THREE.Vector3(annexW + t * 2.2, t, annexD + t * 2), new THREE.Vector3(annexCenterX + 0.15, -t / 2 - 0.002, annexCenterZ), this._flagsIn);
    this.solid(new THREE.Vector3(annexW + t * 2, t, annexD + t * 2), new THREE.Vector3(annexCenterX, H + t / 2 + 0.002, annexCenterZ), this._stoneIn);

    // Three enclosing stone walls (west, north, south); east wall is shared StoreRoom west wall with archway
    // The west one has a hole in it that is on no plan (see tunnel.ts)
    const west = (z0: number, z1: number, y0: number, y1: number) =>
      this.solid(new THREE.Vector3(t, y1 - y0, z1 - z0), new THREE.Vector3(xL - t / 2, (y0 + y1) / 2, (z0 + z1) / 2), this._stoneIn);
    west(zN - t, HIDDEN_DOOR.z - HIDDEN_DOOR.half, 0, H);
    west(HIDDEN_DOOR.z + HIDDEN_DOOR.half, zS + t, 0, H);
    west(HIDDEN_DOOR.z - HIDDEN_DOOR.half, HIDDEN_DOOR.z + HIDDEN_DOOR.half, HIDDEN_DOOR.height, H);
    this.solid(new THREE.Vector3(annexW + t * 2, H, t), new THREE.Vector3(annexCenterX, H / 2, zN - t / 2), this._stoneIn);
    this.solid(new THREE.Vector3(annexW + t * 2, H, t), new THREE.Vector3(annexCenterX, H / 2, zS + t / 2), this._stoneIn);

    // Heavy stone ceiling ribs & oak cross-beams
    for (const rx of [annexCenterX - 1.15, annexCenterX + 0.65]) {
      this.propBox(new THREE.Vector3(0.24, 0.24, annexD), new THREE.Vector3(rx, H - 0.12, annexCenterZ), this._darkWoodIn);
      for (const sz of [zN + 0.14, zS - 0.14]) {
        this.propBox(new THREE.Vector3(0.26, 0.42, 0.2), new THREE.Vector3(rx, H - 0.34, sz), this._stoneIn);
      }
    }

    // 1. Sunken Rainwater Cistern Well & Cast-Iron Hand Pump (northwest bay)
    const cx = xL + 0.95;
    const cz = zN + 0.95;
    const cw = 1.45;
    const cd = 1.35;
    const ch = 0.68;
    // Four parapet stone walls around cistern pool
    this.solid(new THREE.Vector3(cw, ch, 0.18), new THREE.Vector3(cx, ch / 2, cz + cd / 2 - 0.09), this._stoneIn);
    this.solid(new THREE.Vector3(cw, ch, 0.18), new THREE.Vector3(cx, ch / 2, cz - cd / 2 + 0.09), this._stoneIn);
    this.solid(new THREE.Vector3(0.18, ch, cd), new THREE.Vector3(cx - cw / 2 + 0.09, ch / 2, cz), this._stoneIn);
    this.solid(new THREE.Vector3(0.18, ch, cd), new THREE.Vector3(cx + cw / 2 - 0.09, ch / 2, cz), this._stoneIn);
    const waterMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x091116),
      roughness: 0.08,
      metalness: 0.32,
    });
    const waterPool = new THREE.Mesh(new THREE.BoxGeometry(cw - 0.34, 0.08, cd - 0.34), waterMat);
    waterPool.position.set(cx, ch - 0.24, cz);
    this.group.add(waterPool);
    // Cast-iron hand pump beside cistern
    this.solid(new THREE.Vector3(0.18, 1.15, 0.18), new THREE.Vector3(cx + cw / 2 + 0.22, 0.575, cz), this._ironIn);
    this.propBox(new THREE.Vector3(0.06, 0.06, 0.32), new THREE.Vector3(cx + cw / 2 + 0.08, 0.95, cz), this._ironIn);
    this.propBox(new THREE.Vector3(0.04, 0.56, 0.04), new THREE.Vector3(cx + cw / 2 + 0.36, 1.05, cz), this._ironIn);
    // 2. Anthracite Coal Bunker & Shovel (southwest bay)
    const bx = xL + 0.85;
    const bz = zS - 0.72;
    this.solid(new THREE.Vector3(1.3, 0.72, 1.15), new THREE.Vector3(bx, 0.36, bz), this._darkWoodIn);
    this.propBox(new THREE.Vector3(1.16, 0.35, 1.0), new THREE.Vector3(bx, 0.58, bz), this._ironIn);
    // The shovel stands in the coal, where nobody has to step round it
    this.propBox(new THREE.Vector3(0.04, 1.0, 0.04), new THREE.Vector3(bx - 0.3, 1.24, bz + 0.2), this._woodIn);
    this.propBox(new THREE.Vector3(0.24, 0.2, 0.03), new THREE.Vector3(bx - 0.3, 0.8, bz + 0.2), this._ironIn);
    this.hangHooks(annexCenterX + 0.65, H - 0.24, [-0.95, -0.55, 0.62]);
    this.buildRings(waterPool.position, Math.min(cw, cd) - 0.36, 0.041);

    // 3. Spare Foghorn & Fresnel Prism Storage Chest (north bay)
    const fx = annexCenterX + 0.45;
    const fz = zN + 0.55;
    this.solid(new THREE.Vector3(1.25, 0.62, 0.68), new THREE.Vector3(fx, 0.312, fz), this._woodIn);
    this.propBox(new THREE.Vector3(1.28, 0.05, 0.7), new THREE.Vector3(fx, 0.58, fz), this._ironIn);
    const hornTube = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.48, 10), this._ironIn);
    hornTube.rotation.z = Math.PI / 2;
    hornTube.position.set(fx, 0.72, fz);
    this.group.add(hornTube);

    // 4. Vault Lantern Wall Sconce & Examination Table (southeast vault wall)
    const tx = annexCenterX + 0.62;
    const tz = zS - 0.58;
    this.solid(new THREE.Vector3(0.95, 0.76, 0.62), new THREE.Vector3(tx, 0.382, tz), this._darkWoodIn);
    this.propBox(new THREE.Vector3(0.38, 0.02, 0.32), new THREE.Vector3(tx - 0.12, 0.78, tz), this._plasterIn);
    // No lamp down here. Whatever is lit in the store, the keeper carried in.
  }

  // ------------------------------------------------------------------ what stirs down here

  private readonly hooks: THREE.Group[] = [];
  private readonly rings: Array<{ mesh: THREE.Mesh; t: number }> = [];
  private ringMost = 0.5;
  private t = 0;
  private drip = 4;
  /** Air drawn along the room toward its west wall, 0..1. The hooks lean that way before anybody knows why. */
  public pull = 0;
  private pullNow = 0;

  /** Chains for sides of mutton, with nothing on them. */
  private hangHooks(x: number, y: number, zs: number[]): void {
    zs.forEach((z, i) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      const parts: THREE.BufferGeometry[] = [];
      const links = 5 + (i % 2);
      for (let k = 0; k < links; k++) {
        const l = new THREE.TorusGeometry(0.022, 0.0065, 5, 8);
        l.scale(0.75, 1.35, 1);
        if (k % 2) l.rotateY(Math.PI / 2);
        l.translate(0, -0.02 - k * 0.046, 0);
        parts.push(l);
      }
      const hook = new THREE.TorusGeometry(0.042, 0.009, 6, 12, Math.PI * 1.35);
      hook.rotateZ(-Math.PI * 1.02);
      hook.translate(0, -0.02 - links * 0.046 - 0.085, 0);
      const shank = new THREE.CylinderGeometry(0.009, 0.009, 0.075, 6);
      shank.translate(0.04, -0.02 - links * 0.046 - 0.04, 0);
      parts.push(hook, shank);
      const merged = mergeGeometries(parts, false)!;
      for (const p of parts) p.dispose();
      const m = new THREE.Mesh(merged, this._ironIn);
      m.receiveShadow = true;
      g.add(m);
      this.group.add(g);
      this.hooks.push(g);
    });
  }

  /** Something drops into the cistern now and then, and the rings go out from it. */
  private buildRings(at: THREE.Vector3, most: number, up: number): void {
    this.ringMost = most / 2;
    for (let i = 0; i < 3; i++) {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.93, 1, 28).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0x9fb4c2, roughness: 0.25, transparent: true, opacity: 0, depthWrite: false }),
      );
      mesh.position.copy(at).y += up + i * 0.0006;
      mesh.scale.setScalar(0.01);
      this.group.add(mesh);
      this.rings.push({ mesh, t: 9 });
    }
  }

  /** Whatever swings, whose grain has to be fixed to it. */
  public loose(): THREE.Object3D[] {
    return this.hooks;
  }

  /** `near`: he is in the store, or on the stair to it. */
  public update(delta: number, near = true): boolean {
    const moved = this.door.update(delta);
    if (!near) return moved;
    this.t += delta;
    this.pullNow += (this.pull - this.pullNow) * (1 - Math.exp(-0.8 * delta));
    this.hooks.forEach((h, i) => {
      const own = this.t * (1.9 - i * 0.13) + i * 2.1;
      const gust = 0.7 + 0.3 * Math.sin(this.t * 0.7 + i);
      h.rotation.z = -this.pullNow * 0.3 * gust + (0.012 + 0.035 * this.pullNow) * Math.sin(own);
      h.rotation.x = 0.014 * Math.sin(own * 0.83 + 1);
    });
    this.drip -= delta;
    if (this.drip <= 0) {
      this.drip = 6 + Math.random() * 11;
      this.rings.forEach((r, i) => (r.t = -i * 0.28));
      const at = this.group.localToWorld(this.rings[0].mesh.position.clone());
      void AudioEngine.playAt(`drip${1 + Math.floor(Math.random() * 2)}`, at, -3, 20, 2.2);
    }
    for (const r of this.rings) {
      if (r.t > 2.4) continue;
      r.t += delta;
      const k = Math.max(0, Math.min(1, r.t / 2.4));
      r.mesh.scale.setScalar(0.02 + k * this.ringMost);
      (r.mesh.material as THREE.MeshStandardMaterial).opacity = r.t > 0 ? 0.55 * (1 - k) ** 1.6 : 0;
    }
    return moved;
  }
}
