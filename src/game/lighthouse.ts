import * as THREE from 'three';
import { RoomKit } from './roomKit';
import { MeshBuilder, basisLookingAt, degToRad, wrapDeg } from './meshBuilder';
import type { CollisionWorld } from './physics';
import type { DoorController } from './interactables';
import { StoreRoom } from './storeRoom';
import { Tex } from './tex';

export class Lighthouse extends RoomKit {
  public static readonly R_IN = 2.75;
  public static readonly R_BASE = 3.75;
  public static readonly R_TOP = 3.05;
  public static readonly TOP_Y = 17.4;
  public static readonly FOOT_Y = -1.5;
  public static readonly FLOOR_Y = 0.03;
  public static readonly DOOR_H = 2.1;
  public static readonly STAIR_R = 1.75;
  public static readonly PITCH = 5.8;
  public static readonly TURNS = 3.0;
  public static readonly STAIR_START = -15.0;
  public static readonly STEPS_PER_TURN = 24;
  public static readonly HOLE: [number, number] = [-15.0, 135.0];
  public static readonly OPENINGS: Array<[number, number]> = [
    [0.0, 1.1],
    [90.0, 1.0],
    [180.0, 1.0],
  ];
  public static readonly GALLERY_DOOR = -90.0;
  public static readonly LANTERN_R = 2.85;
  public static readonly RAIL_R = 3.95;
  public static readonly GALLERY_R = 4.1;
  public static readonly LANTERN_Y = 19.15;
  public static readonly STORE_FLOOR_Y = -3.4;
  public static readonly SHED_STAIR_X = 4.3;
  public static readonly SHED_STAIR_W = 1.1;
  public static readonly SHED_STAIR_TOP_Z = -0.6;
  public static readonly SHED_STAIR_BOTTOM_Z = -4.4;
  public static readonly STORE_FRONT_Z = -5.2;
  public static readonly TERRAIN_HOLE = { x: 3.75, z: -4.4, w: 1.1, d: 3.8 };

  // Clear of entrance (0 deg), shed door (90 deg), and bedroom door (180 deg) swing arcs
  public static readonly PHONOGRAPH_POS = new THREE.Vector3(1.42, 0, 1.47);
  public static readonly PHONOGRAPH_YAW = degToRad(44);
  public static readonly LOG_DESK_POS = new THREE.Vector3(-1.12, 0, -2.18);
  public static readonly LOG_DESK_YAW = degToRad(-24);

  public entranceDoor!: DoorController;
  public stairDoor!: DoorController;
  public bedroomDoor!: DoorController;
  public store!: StoreRoom;

  private glassMat!: THREE.MeshStandardMaterial;
  private glazingMat!: THREE.MeshStandardMaterial;
  private brassMat!: THREE.MeshStandardMaterial;
  private beamGroup!: THREE.Group;
  private spotLight!: THREE.SpotLight;
  private gateLight!: THREE.PointLight;
  private gateMesh!: THREE.Mesh;
  private haloMesh!: THREE.Mesh;
  private glowBelowMesh!: THREE.Mesh;
  private windowOutMat!: THREE.MeshStandardMaterial;
  private windowInMat!: THREE.MeshBasicMaterial;
  private interiorLights: THREE.PointLight[] = [];

  private phonographMandrel?: THREE.Object3D;
  private phonographPlaying = false;
  private clockworkWheel?: THREE.Object3D;
  private clockworkSpinning = false;
  private wetPrintsGroup = new THREE.Group();

  constructor(collision: CollisionWorld, pos: THREE.Vector3, yawRad: number) {
    super(collision);
    this.group.position.copy(pos);
    this.group.rotation.y = yawRad;
    this.group.updateMatrixWorld(true);

    this.windowOutMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.05, 0.05, 0.055),
      roughness: 0.15,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.windowInMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.75, 0.75, 0.75),
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.brassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.68, 0.64, 0.56),
      roughness: 0.35,
      metalness: 0.75,
    });

    this.buildShell();
    this.buildFloors();
    this.buildSpiral();
    this.buildLanternRoom();
    this.buildDoors();
    this.buildBedroom();
    this.buildShed();
    this.buildGroundFloorProps();
    this.buildGroundRoutineProps();
    this.buildWetFootprints();
    this.buildInteriorLights();
    this.buildBeamAndLamps();
    this.flushBatches();
    this.buildStore();
  }

  public static rOut(y: number): number {
    const t = Math.max(0, Math.min(1, y / Lighthouse.TOP_Y));
    return Lighthouse.R_BASE + (Lighthouse.R_TOP - Lighthouse.R_BASE) * t;
  }

  public static stairY(t: number): number {
    return (Lighthouse.PITCH * t) / 360.0;
  }

  public static stairAngle(t: number): number {
    return Lighthouse.STAIR_START - t;
  }

  private static p(a: number, r: number, y: number): THREE.Vector3 {
    return MeshBuilder.polar(a, r, y);
  }

  private static inCut(a: number, cuts: Array<[number, number]>): boolean {
    for (const c of cuts) {
      const mid = (c[0] + c[1]) * 0.5;
      const half = (c[1] - c[0]) * 0.5;
      if (Math.abs(wrapDeg(a - mid)) < half) return true;
    }
    return false;
  }

  private addBuilder(b: MeshBuilder, mat: THREE.Material, layer: number, castShadow = true, occludes = true): void {
    if (b.isEmpty()) return;
    const m = b.toMesh(mat, castShadow, true);
    m.userData.layer = layer;
    this.group.add(m);
    if (b.collide) {
      this.group.updateMatrixWorld(true);
      this.collision.addTriangles(b.faces, this.group.matrixWorld, occludes);
    }
  }

  private buildShell(): void {
    const outer = new MeshBuilder();
    const inner = new MeshBuilder();
    const jamb = new MeshBuilder();
    const cuts: Array<[number, number]> = [];
    const angles: number[] = [];
    const segs = 48;
    for (let k = 0; k < segs; k++) angles.push(-180 + (360 * k) / segs);

    for (const op of Lighthouse.OPENINGS) {
      const half = (Math.asin(op[1] / 2 / Lighthouse.R_IN) * 180) / Math.PI;
      cuts.push([op[0] - half, op[0] + half]);
      angles.push(wrapDeg(op[0] - half));
      angles.push(wrapDeg(op[0] + half));
    }
    angles.sort((a, b) => a - b);
    angles.push(angles[0] + 360);

    const slope = (Lighthouse.R_BASE - Lighthouse.R_TOP) / Lighthouse.TOP_Y;
    const on = (a: number) => MeshBuilder.radial(a).add(new THREE.Vector3(0, slope, 0)).normalize();
    // End outer shell 6mm below TOP_Y and inner shell below top slab to eliminate rim Z-fighting
    const bands: Array<[number, number]> = [
      [Lighthouse.FOOT_Y, 0.0],
      [0.0, Lighthouse.DOOR_H],
      [Lighthouse.DOOR_H, Lighthouse.TOP_Y - 0.006],
    ];

    for (let bi = 0; bi < bands.length; bi++) {
      const [y0, y1] = bands[bi];
      const innerY1 = bi === 2 ? Lighthouse.TOP_Y - 0.354 : y1;
      for (let i = 0; i < angles.length - 1; i++) {
        const a0 = angles[i];
        const a1 = angles[i + 1];
        if (a1 - a0 < 0.01) continue;
        const mid = (a0 + a1) * 0.5;
        if (bi === 1 && Lighthouse.inCut(mid, cuts)) {
          jamb.quad(
            Lighthouse.p(a0, Lighthouse.R_IN, y1),
            Lighthouse.p(a1, Lighthouse.R_IN, y1),
            Lighthouse.p(a1, Lighthouse.rOut(y1), y1),
            Lighthouse.p(a0, Lighthouse.rOut(y1), y1),
            new THREE.Vector3(0, -1, 0),
          );
          // Threshold sits 4mm below ground FLOOR_Y so no coplanar floor overlap occurs
          jamb.quad(
            Lighthouse.p(a0, Lighthouse.R_IN + 0.01, Lighthouse.FLOOR_Y - 0.004),
            Lighthouse.p(a1, Lighthouse.R_IN + 0.01, Lighthouse.FLOOR_Y - 0.004),
            Lighthouse.p(a1, Lighthouse.rOut(0) + 0.04, Lighthouse.FLOOR_Y - 0.004),
            Lighthouse.p(a0, Lighthouse.rOut(0) + 0.04, Lighthouse.FLOOR_Y - 0.004),
            new THREE.Vector3(0, 1, 0),
          );
          continue;
        }
        outer.quadN(
          Lighthouse.p(a0, Lighthouse.rOut(y0), y0),
          Lighthouse.p(a1, Lighthouse.rOut(y0), y0),
          Lighthouse.p(a1, Lighthouse.rOut(y1), y1),
          Lighthouse.p(a0, Lighthouse.rOut(y1), y1),
          on(a0),
          on(a1),
          on(a1),
          on(a0),
        );
        if (bi > 0) {
          inner.quadN(
            Lighthouse.p(a0, Lighthouse.R_IN, y0),
            Lighthouse.p(a1, Lighthouse.R_IN, y0),
            Lighthouse.p(a1, Lighthouse.R_IN, innerY1),
            Lighthouse.p(a0, Lighthouse.R_IN, innerY1),
            MeshBuilder.radial(a0).negate(),
            MeshBuilder.radial(a1).negate(),
            MeshBuilder.radial(a1).negate(),
            MeshBuilder.radial(a0).negate(),
          );
        }
      }
    }

    for (const c of cuts) {
      for (const [ang, dir] of [
        [c[0], 1.0],
        [c[1], -1.0],
      ] as const) {
        const t = MeshBuilder.radial(ang + 90).multiplyScalar(dir);
        jamb.quad(
          Lighthouse.p(ang, Lighthouse.R_IN + 0.002, 0),
          Lighthouse.p(ang, Lighthouse.rOut(0), 0),
          Lighthouse.p(ang, Lighthouse.rOut(Lighthouse.DOOR_H), Lighthouse.DOOR_H),
          Lighthouse.p(ang, Lighthouse.R_IN + 0.002, Lighthouse.DOOR_H),
          t,
        );
      }
    }

    // Corbel under gallery
    const cy0 = Lighthouse.TOP_Y - 1.1;
    const cy1 = Lighthouse.TOP_Y - 0.354;
    for (let k = 0; k < segs; k++) {
      const a0 = -180 + (360 * k) / segs;
      const a1 = a0 + 360 / segs;
      const n0 = MeshBuilder.radial(a0).multiplyScalar(0.6).add(new THREE.Vector3(0, -1, 0)).normalize();
      const n1 = MeshBuilder.radial(a1).multiplyScalar(0.6).add(new THREE.Vector3(0, -1, 0)).normalize();
      outer.quadN(
        Lighthouse.p(a0, Lighthouse.rOut(cy0) - 0.02, cy0),
        Lighthouse.p(a1, Lighthouse.rOut(cy0) - 0.02, cy0),
        Lighthouse.p(a1, Lighthouse.GALLERY_R - 0.004, cy1),
        Lighthouse.p(a0, Lighthouse.GALLERY_R - 0.004, cy1),
        n0,
        n1,
        n1,
        n0,
      );
    }

    this.addBuilder(outer, this._whitewash, 1);
    this.addBuilder(inner, this._whitewash, 2);
    this.addBuilder(jamb, this._stone, 3);

    const zFace = Math.sqrt(Lighthouse.R_BASE * Lighthouse.R_BASE - 0.9 * 0.9);
    for (const sx of [-0.86, 0.86]) {
      this.batchBox(new THREE.Vector3(0.26, Lighthouse.DOOR_H + 0.3, 0.2), new THREE.Vector3(sx, (Lighthouse.DOOR_H + 0.3) / 2, zFace), this._stone, 1);
    }
    this.batchBox(new THREE.Vector3(2.0, 0.34, 0.22), new THREE.Vector3(0, Lighthouse.DOOR_H + 0.32, zFace + 0.02), this._stone, 1);

    for (const t of [150, 330, 510, 690, 870]) {
      let a = Lighthouse.stairAngle(t);
      if (Lighthouse.inCut(a, cuts)) a -= 25;
      const y = Lighthouse.stairY(t) + 1.5;
      this.addWindow(a, y);
    }
  }

  private addWindow(a: number, y: number): void {
    const r = Lighthouse.rOut(y);
    const n = MeshBuilder.radial(a);
    const basis = basisLookingAt(n.clone().negate());
    this.batchBox(new THREE.Vector3(0.42, 1.0, 0.06), Lighthouse.p(a, r + 0.025, y), this.windowOutMat, 1, basis);
    this.batchBox(new THREE.Vector3(0.6, 0.16, 0.12), Lighthouse.p(a, r + 0.035, y + 0.58), this._stone, 1, basis);
    this.batchBox(new THREE.Vector3(0.56, 0.1, 0.12), Lighthouse.p(a, r + 0.035, y - 0.55), this._stone, 1, basis);
    this.batchBox(new THREE.Vector3(0.32, 0.9, 0.04), Lighthouse.p(a, Lighthouse.R_IN - 0.025, y), this.windowInMat, 2, basis);
  }

  private buildFloors(): void {
    const ground = new MeshBuilder();
    ground.ringSector(0, Lighthouse.R_IN + 0.02, -180, 180, Lighthouse.FLOOR_Y - 0.3, Lighthouse.FLOOR_Y);
    this.addBuilder(ground, this._flags, 2);

    // Top deck split into clean non-overlapping radial zones
    const top = new MeshBuilder();
    const y0 = Lighthouse.TOP_Y - 0.35;
    top.ringSector(0, Lighthouse.STAIR_R - 0.002, -180, 180, y0, Lighthouse.TOP_Y);
    top.ringSector(Lighthouse.STAIR_R + 0.002, Lighthouse.R_IN - 0.002, Lighthouse.HOLE[1], Lighthouse.HOLE[0] + 360, y0, Lighthouse.TOP_Y);
    top.ringSector(Lighthouse.R_IN + 0.002, Lighthouse.GALLERY_R, -180, 180, y0, Lighthouse.TOP_Y - 0.004, 7.5, false);
    this.addBuilder(top, this._flags, 3);
  }

  private rod(a: THREE.Vector3, b: THREE.Vector3, thick: number, layer: number, mat?: THREE.Material): void {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    if (len < 0.001) return;
    const dir = d.clone().divideScalar(len);
    const up = Math.abs(dir.y) < 0.95 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const basis = basisLookingAt(dir, up);
    this.batchBox(new THREE.Vector3(thick, thick, len), new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), mat ?? this._iron, layer, basis);
  }

  private buildSpiral(): void {
    const steps = new MeshBuilder(false);
    const n = Math.floor(Lighthouse.STEPS_PER_TURN * Lighthouse.TURNS);
    const dt = 360 / Lighthouse.STEPS_PER_TURN;
    for (let k = 0; k < n; k++) {
      const t0 = k * dt;
      const t1 = (k + 1) * dt;
      const top = Lighthouse.stairY((t0 + t1) * 0.5);
      steps.ringSector(
        Lighthouse.STAIR_R,
        Lighthouse.R_IN + 0.08,
        Lighthouse.stairAngle(t1),
        Lighthouse.stairAngle(t0),
        top - 0.34,
        top,
        dt,
      );
    }
    this.addBuilder(steps, this._flags, 2);

    // Smooth helical collision ramp (non-occluding for interactable raycasts)
    const total = 360 * Lighthouse.TURNS;
    let t = 0;
    const ramp = new MeshBuilder(true);
    const railPts: THREE.Vector3[] = [];
    while (t < total - 0.01) {
      const t2 = Math.min(t + 5, total);
      const a0 = Lighthouse.stairAngle(t);
      const a1 = Lighthouse.stairAngle(t2);
      const i0 = Lighthouse.p(a0, Lighthouse.STAIR_R - 0.03, Lighthouse.stairY(t));
      const o0 = Lighthouse.p(a0, Lighthouse.R_IN + 0.05, Lighthouse.stairY(t));
      const i1 = Lighthouse.p(a1, Lighthouse.STAIR_R - 0.03, Lighthouse.stairY(t2));
      const o1 = Lighthouse.p(a1, Lighthouse.R_IN + 0.05, Lighthouse.stairY(t2));
      ramp.quad(i0, o0, o1, i1, new THREE.Vector3(0, 1, 0));
      railPts.push(Lighthouse.p(a0, Lighthouse.STAIR_R - 0.04, Lighthouse.stairY(t) - 0.3));
      t = t2;
    }
    railPts.push(Lighthouse.p(Lighthouse.stairAngle(total), Lighthouse.STAIR_R - 0.04, Lighthouse.stairY(total) - 0.3));

    const rail = new MeshBuilder(true);
    rail.ribbon(railPts, 1.45);
    this.group.updateMatrixWorld(true);
    this.collision.addTriangles(ramp.faces, this.group.matrixWorld, false);
    this.collision.addTriangles(rail.faces, this.group.matrixWorld, false);

    t = 0;
    while (t <= total + 0.01) {
      const a = Lighthouse.stairAngle(t);
      const y = Lighthouse.stairY(t);
      this.batchBox(new THREE.Vector3(0.035, 0.95, 0.035), Lighthouse.p(a, Lighthouse.STAIR_R + 0.05, y + 0.475), this._iron, 2);
      if (t < total) {
        const p0 = Lighthouse.p(a, Lighthouse.STAIR_R + 0.05, y + 0.97);
        const p1 = Lighthouse.p(Lighthouse.stairAngle(t + dt), Lighthouse.STAIR_R + 0.05, Lighthouse.stairY(t + dt) + 0.97);
        this.rod(p0, p1, 0.05, 2);
      }
      t += dt;
    }

    const guard: THREE.Vector3[] = [];
    for (let ag = Lighthouse.HOLE[0] + 68; ag <= Lighthouse.HOLE[1] + 0.01; ag += 7.5) {
      guard.push(Lighthouse.p(ag, Lighthouse.STAIR_R - 0.04, Lighthouse.TOP_Y));
    }
    const radialGuard = [
      Lighthouse.p(Lighthouse.HOLE[1], Lighthouse.STAIR_R - 0.04, Lighthouse.TOP_Y),
      Lighthouse.p(Lighthouse.HOLE[1], Lighthouse.R_IN + 0.05, Lighthouse.TOP_Y),
    ];
    const g = new MeshBuilder(true);
    g.ribbon(guard, 1.15);
    g.ribbon(radialGuard, 1.15);
    this.collision.addTriangles(g.faces, this.group.matrixWorld, false);
    for (let i = 0; i < guard.length; i++) {
      this.batchBox(new THREE.Vector3(0.035, 1.0, 0.035), guard[i].clone().add(new THREE.Vector3(0, 0.5, 0)), this._iron, 3);
      if (i > 0) {
        this.rod(guard[i - 1].clone().add(new THREE.Vector3(0, 1, 0)), guard[i].clone().add(new THREE.Vector3(0, 1, 0)), 0.05, 3);
      }
    }
    this.rod(radialGuard[0].clone().add(new THREE.Vector3(0, 1, 0)), radialGuard[1].clone().add(new THREE.Vector3(0, 1, 0)), 0.05, 3);
  }

  private buildLanternRoom(): void {
    this.glassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.28, 0.28, 0.3),
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
      roughness: 0.12,
      metalness: 0.25,
      transparent: true,
      opacity: 0.72,
    });
    this.glazingMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.12, 0.12, 0.13),
      transparent: true,
      opacity: 0.35,
      roughness: 0.05,
      metalness: 0.4,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const half = (Math.asin(0.42 / Lighthouse.LANTERN_R) * 180) / Math.PI;
    const d0 = Lighthouse.GALLERY_DOOR - half;
    const d1 = Lighthouse.GALLERY_DOOR + half;
    const baseTop = Lighthouse.TOP_Y + 0.9;
    const glassTop = Lighthouse.TOP_Y + 3.2;
    const doorTop = Lighthouse.TOP_Y + 2.05;

    const low = new MeshBuilder(true);
    low.ringSector(Lighthouse.LANTERN_R, Lighthouse.LANTERN_R + 0.1, d1, d0 + 360, Lighthouse.TOP_Y + 0.002, baseTop, 7.5);
    this.addBuilder(low, this._iron, 3);

    const glass = new MeshBuilder(false);
    glass.ringSector(Lighthouse.LANTERN_R + 0.03, Lighthouse.LANTERN_R + 0.05, d1, d0 + 360, baseTop + 0.002, glassTop, 7.5);
    glass.ringSector(Lighthouse.LANTERN_R + 0.03, Lighthouse.LANTERN_R + 0.05, d0, d1, doorTop, glassTop, 7.5);
    this.addBuilder(glass, this.glazingMat, 3, false);

    const wall = new MeshBuilder(true);
    const ring: THREE.Vector3[] = [];
    for (let a = d1; a <= d0 + 360 + 0.01; a += 7.5) {
      ring.push(Lighthouse.p(a, Lighthouse.LANTERN_R + 0.04, Lighthouse.TOP_Y));
    }
    ring.push(Lighthouse.p(d0 + 360, Lighthouse.LANTERN_R + 0.04, Lighthouse.TOP_Y));
    wall.ribbon(ring, 3.2);
    this.group.updateMatrixWorld(true);
    this.collision.addTriangles(wall.faces, this.group.matrixWorld, false);

    for (let k = 0; k < 16; k++) {
      const b = -180 + k * 22.5;
      if (Math.abs(wrapDeg(b - Lighthouse.GALLERY_DOOR)) < half + 1.0) continue;
      this.batchBox(
        new THREE.Vector3(0.07, glassTop - baseTop, 0.07),
        Lighthouse.p(b, Lighthouse.LANTERN_R + 0.06, (baseTop + glassTop) * 0.5),
        this._iron,
        3,
      );
    }
    for (const e of [d0, d1]) {
      this.batchBox(
        new THREE.Vector3(0.09, doorTop - Lighthouse.TOP_Y, 0.09),
        Lighthouse.p(e, Lighthouse.LANTERN_R + 0.06, (Lighthouse.TOP_Y + doorTop) * 0.5),
        this._iron,
        3,
      );
    }
    for (const y of [baseTop, (baseTop + glassTop) * 0.5, glassTop]) {
      for (let b = -180; b < 180; b += 15) {
        this.rod(Lighthouse.p(b, Lighthouse.LANTERN_R + 0.07, y), Lighthouse.p(b + 15, Lighthouse.LANTERN_R + 0.07, y), 0.07, 3);
      }
    }

    // Conical roof + vent ball
    const roof = new MeshBuilder(false);
    const apex = new THREE.Vector3(0, glassTop + 1.35, 0);
    for (let b2 = -180; b2 < 180; b2 += 15) {
      const p0 = Lighthouse.p(b2, Lighthouse.LANTERN_R + 0.35, glassTop);
      const p1 = Lighthouse.p(b2 + 15, Lighthouse.LANTERN_R + 0.35, glassTop);
      const nrm = new THREE.Vector3()
        .addVectors(p0, p1)
        .multiplyScalar(0.5)
        .sub(new THREE.Vector3(0, glassTop, 0))
        .normalize()
        .multiplyScalar(0.45)
        .add(new THREE.Vector3(0, 1, 0))
        .normalize();
      roof.tri(p0, p1, apex, nrm, nrm, new THREE.Vector3(0, 1, 0));
      roof.tri(p0, p1, new THREE.Vector3(0, glassTop, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, -1, 0));
    }
    this.addBuilder(roof, this._iron, 1);

    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), this._iron);
    ball.position.copy(apex).add(new THREE.Vector3(0, 0.3, 0));
    this.group.add(ball);

    // Central cast-iron pedestal (starts 2mm above floor)
    const ped = new MeshBuilder(true);
    ped.ringSector(0, 0.52, -180, 180, Lighthouse.TOP_Y + 0.002, Lighthouse.TOP_Y + 0.98, 24);
    this.addBuilder(ped, this._iron, 3);

    // Hero Prop 1: Composite Fresnel Brass & Glass Optic Assembly
    const opticGroup = new THREE.Group();
    opticGroup.position.set(0, Lighthouse.TOP_Y + 0.98, 0);
    const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.72, 0.14, 24), this.brassMat);
    baseRing.position.y = 0.07;
    opticGroup.add(baseRing);

    // Stepped concentric Fresnel glass rings via LatheGeometry
    const fresnelPts: THREE.Vector2[] = [
      new THREE.Vector2(0.56, 0.14),
      new THREE.Vector2(0.68, 0.2),
      new THREE.Vector2(0.74, 0.35),
      new THREE.Vector2(0.68, 0.42),
      new THREE.Vector2(0.76, 0.58),
      new THREE.Vector2(0.72, 0.78),
      new THREE.Vector2(0.78, 0.98),
      new THREE.Vector2(0.72, 1.18),
      new THREE.Vector2(0.68, 1.36),
      new THREE.Vector2(0.56, 1.52),
      new THREE.Vector2(0.4, 1.58),
    ];
    const fresnelGeom = new THREE.LatheGeometry(fresnelPts, 20);
    const fresnelMesh = new THREE.Mesh(fresnelGeom, this.glassMat);
    opticGroup.add(fresnelMesh);

    // Brass vertical frame ribs & top ventilator hood
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI * 2) / 6;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.46, 0.05), this.brassMat);
      rib.position.set(Math.sin(a) * 0.75, 0.86, Math.cos(a) * 0.75);
      rib.rotation.y = a;
      opticGroup.add(rib);
    }
    const burner = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.55, 12), this.brassMat);
    burner.position.y = 0.48;
    opticGroup.add(burner);
    const topHood = new THREE.Mesh(new THREE.ConeGeometry(0.56, 0.45, 16), this._iron);
    topHood.position.y = 1.78;
    opticGroup.add(topHood);
    this.group.add(opticGroup);

    // Hero Prop 2: Cleaning shelf, Brass Oil Can & Folded Rag (for task_oil & task_lens)
    const oilStand = new THREE.Group();
    oilStand.position.set(1.13, Lighthouse.TOP_Y + 0.002, 0.65);
    const standTop = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.05, 0.38), this._darkWood);
    standTop.position.y = 0.85;
    oilStand.add(standTop);
    for (const [lx, lz] of [[-0.2, -0.15], [0.2, -0.15], [-0.2, 0.15], [0.2, 0.15]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.85, 0.04), this._iron);
      leg.position.set(lx, 0.425, lz);
      oilStand.add(leg);
    }
    // Long-spout brass oil can
    const canBody = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.16, 12), this.brassMat);
    canBody.position.set(-0.08, 0.955, 0);
    const canCone = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.09, 12), this.brassMat);
    canCone.position.set(-0.08, 1.08, 0);
    const canSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.016, 0.22, 8), this.brassMat);
    canSpout.position.set(-0.18, 1.06, 0.04);
    canSpout.rotation.z = 0.85;
    // Folded cleaning rag
    const rag = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.16), this._sack);
    rag.position.set(0.12, 0.895, 0.02);
    rag.rotation.y = 0.3;
    oilStand.add(canBody, canCone, canSpout, rag);
    this.group.add(oilStand);
    this.group.updateMatrixWorld(true);
    this.collision.addBox(new THREE.Vector3(0.48, 0.9, 0.38), new THREE.Vector3(0, 0.45, 0), oilStand.matrixWorld);

    // Hero Prop 3: Cast-iron Clockwork Escapement Cabinet & Flywheel (task_clock)
    const clockGroup = new THREE.Group();
    clockGroup.position.set(-1.13, Lighthouse.TOP_Y + 0.002, 0.65);
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.05, 0.42), this._iron);
    cabinet.position.y = 0.525;
    clockGroup.add(cabinet);
    const brassPlate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.04), this.brassMat);
    brassPlate.position.set(0, 0.78, 0.22);
    clockGroup.add(brassPlate);
    this.clockworkWheel = new THREE.Group();
    this.clockworkWheel.position.set(0, 0.78, 0.26);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.02, 6, 16), this.brassMat);
    const spoke1 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.025, 0.02), this.brassMat);
    const spoke2 = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.3, 0.02), this.brassMat);
    const crank = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.09), this.brassMat);
    crank.position.set(0.08, 0, 0.05);
    this.clockworkWheel.add(rim, spoke1, spoke2, crank);
    clockGroup.add(this.clockworkWheel);
    const weightCable = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.1, 6), this._iron);
    weightCable.position.set(-0.18, 0.55, 0.24);
    clockGroup.add(weightCable);
    this.group.add(clockGroup);
    this.group.updateMatrixWorld(true);
    this.collision.addBox(new THREE.Vector3(0.52, 1.1, 0.44), new THREE.Vector3(0, 0.55, 0), clockGroup.matrixWorld);

    // Gallery railing
    const railRing: THREE.Vector3[] = [];
    for (let b3 = -180; b3 <= 180.01; b3 += 7.5) {
      railRing.push(Lighthouse.p(b3, Lighthouse.RAIL_R, Lighthouse.TOP_Y));
    }
    const rw = new MeshBuilder(true);
    rw.ribbon(railRing, 1.25);
    this.collision.addTriangles(rw.faces, this.group.matrixWorld, false);
    for (let k = 0; k < 24; k++) {
      const c = -180 + k * 15;
      this.batchBox(new THREE.Vector3(0.06, 1.1, 0.06), Lighthouse.p(c, Lighthouse.RAIL_R, Lighthouse.TOP_Y + 0.55), this._iron, 1);
      for (const y of [0.5, 1.08]) {
        this.rod(Lighthouse.p(c, Lighthouse.RAIL_R, Lighthouse.TOP_Y + y), Lighthouse.p(c + 15, Lighthouse.RAIL_R, Lighthouse.TOP_Y + y), 0.05, 1);
      }
    }
  }

  private buildDoors(): void {
    const dh = Lighthouse.DOOR_H - 0.06;
    const zf = Math.sqrt(Lighthouse.R_IN * Lighthouse.R_IN - 0.55 * 0.55);
    this.entranceDoor = this.makeDoor(
      'entrance_door',
      1.1,
      dh,
      new THREE.Vector3(0.55, Lighthouse.FLOOR_Y, zf),
      this.group,
      -100,
      Math.PI,
    );

    const xs = Math.sqrt(Lighthouse.R_IN * Lighthouse.R_IN - 0.5 * 0.5);
    this.stairDoor = this.makeDoor(
      'stair_door',
      1.0,
      dh,
      new THREE.Vector3(xs, Lighthouse.FLOOR_Y, 0.5),
      this.group,
      100,
      Math.PI / 2,
    );

    this.bedroomDoor = this.makeDoor(
      'bedroom_door',
      1.0,
      dh,
      new THREE.Vector3(0.5, Lighthouse.FLOOR_Y, -xs),
      this.group,
      100,
      Math.PI,
    );
  }

  private skinWall(size: THREE.Vector3, pos: THREE.Vector3, inside: THREE.Material, outside: THREE.Material, out: THREE.Vector3): void {
    this.solid(size, pos, inside, undefined, 2);
    // Trim outer skin by 1cm vertically & along face edges so top/bottom/end caps never Z-fight inner masonry
    const skinSize = new THREE.Vector3(
      Math.max(0.04, size.x - (1 - Math.abs(out.x)) * 0.02),
      Math.max(0.04, size.y - 0.015),
      Math.max(0.04, size.z - (1 - Math.abs(out.z)) * 0.02),
    );
    this.batchBox(skinSize, pos.clone().addScaledVector(out, 0.045), outside, 1);
  }

  private buildBedroom(): void {
    const zBack = -6.35;
    const wh = 3.2;
    const wy = 2.6 - wh / 2;
    // Non-overlapping corner bounds for side & back walls
    this.skinWall(new THREE.Vector3(0.3, wh, 3.3), new THREE.Vector3(-1.45, wy, -4.45), this._plaster, this._whitewash, new THREE.Vector3(-1, 0, 0));
    this.skinWall(new THREE.Vector3(0.3, wh, 3.3), new THREE.Vector3(1.45, wy, -4.45), this._plaster, this._whitewash, new THREE.Vector3(1, 0, 0));
    this.skinWall(new THREE.Vector3(3.2, wh, 0.3), new THREE.Vector3(0, wy, zBack + 0.15), this._plaster, this._whitewash, new THREE.Vector3(0, 0, -1));

    // Floor sits 4mm below tower ground FLOOR_Y and starts cleanly at z = -2.76
    this.solid(new THREE.Vector3(2.6, 0.3, 3.4), new THREE.Vector3(0, Lighthouse.FLOOR_Y - 0.154, -4.48), this._wood);
    this.batchBox(new THREE.Vector3(2.58, 0.1, 3.36), new THREE.Vector3(0, 2.46, -4.55), this._darkWood, 2);
    const tilt = -Math.atan(0.5 / 3.6);
    this.batchBox(new THREE.Vector3(3.5, 0.16, 3.75), new THREE.Vector3(0, 2.9, -4.75), this._darkWood, 1, new THREE.Matrix4().makeRotationX(tilt));
    for (const z of [-3.6, -4.6, -5.6]) {
      this.batchBox(new THREE.Vector3(2.56, 0.14, 0.14), new THREE.Vector3(0, 2.34, z), this._darkWood, 2);
    }

    // Bed, stove, table, chair, shelf, window (raised 3mm above floor)
    this.solid(new THREE.Vector3(0.9, 0.42, 1.95), new THREE.Vector3(-0.83, 0.242, -5.0), this._darkWood);
    this.batchBox(new THREE.Vector3(0.82, 0.14, 1.85), new THREE.Vector3(-0.83, 0.525, -5.0), this._sack, 2);
    this.batchBox(new THREE.Vector3(0.84, 0.06, 1.1), new THREE.Vector3(-0.83, 0.62, -4.6), this._plaster, 2);
    this.batchBox(new THREE.Vector3(0.6, 0.12, 0.35), new THREE.Vector3(-0.83, 0.66, -5.75), this._plaster, 2);
    this.batchBox(new THREE.Vector3(0.95, 0.8, 0.08), new THREE.Vector3(-0.83, 0.62, -5.99), this._darkWood, 2);

    this.solid(new THREE.Vector3(0.6, 0.7, 0.55), new THREE.Vector3(0.9, 0.382, -5.75), this._iron);
    this.batchBox(new THREE.Vector3(0.14, 1.8, 0.14), new THREE.Vector3(0.9, 1.62, -5.9), this._iron, 2);

    this.solid(new THREE.Vector3(0.75, 0.05, 0.6), new THREE.Vector3(0.85, 0.75, -4.2), this._wood);
    for (const dx of [-0.32, 0.32]) {
      for (const dz of [-0.25, 0.25]) {
        this.batchBox(new THREE.Vector3(0.05, 0.71, 0.05), new THREE.Vector3(0.85 + dx, 0.385, -4.2 + dz), this._darkWood, 2);
      }
    }
    this.solid(new THREE.Vector3(0.4, 0.05, 0.4), new THREE.Vector3(0.6, 0.46, -4.75), this._darkWood);
    this.batchBox(new THREE.Vector3(0.4, 0.5, 0.05), new THREE.Vector3(0.6, 0.73, -4.95), this._darkWood, 2);
    this.batchBox(new THREE.Vector3(0.25, 0.05, 1.2), new THREE.Vector3(1.17, 1.55, -4.4), this._wood, 2);
    this.batchBox(new THREE.Vector3(0.12, 0.2, 0.12), new THREE.Vector3(1.17, 1.68, -4.0), this._iron, 2);
    this.batchBox(new THREE.Vector3(0.1, 0.26, 0.18), new THREE.Vector3(1.17, 1.71, -4.5), this._sack, 2);
    this.batchBox(new THREE.Vector3(0.5, 0.45, 0.04), new THREE.Vector3(0.45, 1.6, zBack + 0.33), this.windowInMat, 2);
    this.batchBox(new THREE.Vector3(0.5, 0.45, 0.04), new THREE.Vector3(0.45, 1.6, zBack - 0.05), this.windowOutMat, 1);

    const lamp = this.makeLampMesh(new THREE.Vector3(0.75, 0.88, -4.1));
    this.group.add(lamp);
    const l = new THREE.PointLight(0xffdca8, 1.6, 5.2, 1.4);
    l.position.set(0.6, 1.5, -4.4);
    this.group.add(l);
    this.interiorLights.push(l);
  }

  private buildShed(): void {
    const wh = 3.8;
    const wy = 2.8 - wh / 2;
    // Non-overlapping corner walls around shed perimeter
    this.skinWall(new THREE.Vector3(3.34, wh, 0.4), new THREE.Vector3(4.43, wy, 1.75), this._stone, this._whitewash, new THREE.Vector3(0, 0, 1));
    this.skinWall(new THREE.Vector3(0.4, wh, 8.55), new THREE.Vector3(6.3, wy, -2.325), this._stone, this._whitewash, new THREE.Vector3(1, 0, 0));
    this.skinWall(new THREE.Vector3(3.4, wh, 0.4), new THREE.Vector3(4.4, wy, -6.4), this._stone, this._whitewash, new THREE.Vector3(0, 0, -1));
    this.skinWall(new THREE.Vector3(0.4, wh, 3.65), new THREE.Vector3(2.5, wy, -4.375), this._stone, this._whitewash, new THREE.Vector3(-1, 0, 0));

    const tilt = -Math.atan(0.45 / 3.9);
    // Raise sloped roof 6cm above flat ceiling so they never intersect
    this.batchBox(new THREE.Vector3(4.1, 0.16, 9.0), new THREE.Vector3(4.75, 3.22, -2.33), this._darkWood, 1, new THREE.Matrix4().makeRotationZ(-tilt));
    this.batchBox(new THREE.Vector3(3.36, 0.1, 7.72), new THREE.Vector3(4.42, 2.82, -2.33), this._darkWood, 2);

    // Non-overlapping shed floor slabs sitting 4mm below tower FLOOR_Y
    const fy = Lighthouse.FLOOR_Y - 0.154;
    this.solid(new THREE.Vector3(3.34, 0.3, 2.15), new THREE.Vector3(4.43, fy, 0.475), this._flags);
    this.solid(new THREE.Vector3(3.34, 0.3, 1.8), new THREE.Vector3(4.43, fy, -5.3), this._flags);
    this.solid(new THREE.Vector3(0.99, 0.3, 3.8), new THREE.Vector3(3.255, fy, -2.5), this._flags);
    this.solid(new THREE.Vector3(1.24, 0.3, 3.8), new THREE.Vector3(5.48, fy, -2.5), this._flags);

    // Stone benches inset 5mm from walls & floor to stop Z-fighting
    this.solid(new THREE.Vector3(1.22, 0.896, 7.7), new THREE.Vector3(5.475, Lighthouse.FLOOR_Y + 0.452, -2.325), this._stone);
    this.solid(new THREE.Vector3(1.08, 0.896, 0.93), new THREE.Vector3(4.3, Lighthouse.FLOOR_Y + 0.452, 1.075), this._stone);
    this.solid(new THREE.Vector3(1.02, 0.896, 5.56), new THREE.Vector3(3.225, Lighthouse.FLOOR_Y + 0.452, -3.4), this._stone);
    this.solid(new THREE.Vector3(1.08, 0.896, 1.76), new THREE.Vector3(4.3, Lighthouse.FLOOR_Y + 0.452, -5.3), this._stone);

    const canGeom = new THREE.CylinderGeometry(0.17, 0.17, 0.5, 10);
    for (let i = 0; i < 9; i++) {
      const z = 1.0 - i * 0.85;
      this.batch(canGeom, new THREE.Matrix4().makeTranslation(5.35 + (i % 2) * 0.35, Lighthouse.FLOOR_Y + 1.155, z), this._iron, 2);
    }
    canGeom.dispose();

    // Stairs down to underground store
    const top = new THREE.Vector3(Lighthouse.SHED_STAIR_X, Lighthouse.FLOOR_Y, Lighthouse.SHED_STAIR_TOP_Z);
    const bot = new THREE.Vector3(Lighthouse.SHED_STAIR_X, Lighthouse.STORE_FLOOR_Y, Lighthouse.SHED_STAIR_BOTTOM_Z);
    const n = 18;
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) / n;
      const y = top.y + (bot.y - top.y) * ((k + 1) / n) + ((top.y - bot.y) / n) * 0.75;
      const z = top.z + (bot.z - top.z) * s;
      this.batchBox(new THREE.Vector3(Lighthouse.SHED_STAIR_W, 0.12, (top.z - bot.z) / n + 0.04), new THREE.Vector3(Lighthouse.SHED_STAIR_X, y - 0.06, z), this._wood, 2);
    }
    // Walkable ramp collider (non-occluding)
    const d = new THREE.Vector3().subVectors(bot, top);
    const dir = d.clone().normalize();
    const rampBasis = basisLookingAt(dir, new THREE.Vector3(0, 1, 0));
    const upAxis = new THREE.Vector3(0, 1, 0).applyMatrix4(rampBasis);
    const rampPos = new THREE.Vector3().addVectors(top, bot).multiplyScalar(0.5).addScaledVector(upAxis, -0.1);
    const rampXf = this.group.matrixWorld.clone().multiply(rampBasis.clone().setPosition(rampPos));
    this.collision.addBox(new THREE.Vector3(Lighthouse.SHED_STAIR_W, 0.2, d.length()), new THREE.Vector3(0, 0, 0), rampXf, false);

    const wallH = 3.43;
    const wallY = -0.27 - wallH / 2;
    const wz0 = Lighthouse.STORE_FRONT_Z;
    const wz1 = Lighthouse.SHED_STAIR_TOP_Z;
    this.solid(
      new THREE.Vector3(0.3, wallH, wz1 - wz0),
      new THREE.Vector3(Lighthouse.SHED_STAIR_X - Lighthouse.SHED_STAIR_W / 2 - 0.15, wallY, (wz0 + wz1) / 2),
      this._stone,
    );
    this.solid(
      new THREE.Vector3(0.3, wallH, wz1 - wz0),
      new THREE.Vector3(Lighthouse.SHED_STAIR_X + Lighthouse.SHED_STAIR_W / 2 + 0.15, wallY, (wz0 + wz1) / 2),
      this._stone,
    );
    this.solid(new THREE.Vector3(Lighthouse.SHED_STAIR_W + 0.6, wallH, 0.3), new THREE.Vector3(Lighthouse.SHED_STAIR_X, wallY, wz1 + 0.15), this._stone);
    this.solid(
      new THREE.Vector3(Lighthouse.SHED_STAIR_W + 0.6, 0.3, wz1 - wz0 + 0.2),
      new THREE.Vector3(Lighthouse.SHED_STAIR_X, Lighthouse.STORE_FLOOR_Y - 0.152, (wz0 + wz1) / 2),
      this._flags,
    );

    const winRot = new THREE.Matrix4().makeRotationY(Math.PI / 2);
    this.batchBox(new THREE.Vector3(0.5, 0.35, 0.04), new THREE.Vector3(6.07, 2.1, -1.2), this.windowInMat, 2, winRot);
    this.batchBox(new THREE.Vector3(0.5, 0.35, 0.04), new THREE.Vector3(6.55, 2.1, -1.2), this.windowOutMat, 1, winRot);

    const l = new THREE.PointLight(0xffffff, 1.1, 4.5, 1.3);
    l.position.set(4.3, 2.3, 0.2);
    this.group.add(l);
    this.interiorLights.push(l);
  }

  private buildGroundFloorProps(): void {
    const bp = Lighthouse.p(130, 2.2, 0);
    const barrel = new THREE.CylinderGeometry(0.3, 0.3, 0.85, 12);
    this.batch(barrel, new THREE.Matrix4().makeTranslation(bp.x, bp.y + 0.455, bp.z), this._darkWood, 2);
    barrel.dispose();
    const bXf = this.group.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(bp.x, bp.y + 0.455, bp.z));
    this.collision.addBox(new THREE.Vector3(0.6, 0.9, 0.6), new THREE.Vector3(0, 0, 0), bXf);

    const cp = Lighthouse.p(150, 2.15, 0);
    this.solid(new THREE.Vector3(0.6, 0.5, 0.5), cp.clone().add(new THREE.Vector3(0, 0.282, 0)), this._wood, new THREE.Matrix4().makeRotationY(degToRad(150)));
    this.solid(new THREE.Vector3(0.45, 0.4, 0.4), cp.clone().add(new THREE.Vector3(0, 0.735, 0)), this._darkWood, new THREE.Matrix4().makeRotationY(degToRad(160)));

    // Move rope coils next to barrel at 112 deg so the path to the oil-store door (90 deg) is wide open
    const rp = Lighthouse.p(112, 2.15, 0);
    const torus = new THREE.TorusGeometry(0.28, 0.1, 6, 12);
    const rx = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    this.batch(torus, new THREE.Matrix4().makeTranslation(rp.x, rp.y + 0.13, rp.z).multiply(rx), this._sack, 2);
    this.batch(torus, new THREE.Matrix4().makeTranslation(rp.x, rp.y + 0.29, rp.z).multiply(rx), this._sack, 2);
    torus.dispose();
  }

  private buildGroundRoutineProps(): void {
    const wood = Tex.material(Tex.planks(), 'planks', 1.0, 0.75, 1.6);
    const dark = Tex.material(Tex.planks(), 'planks', 1.0, 0.45, 1.6);

    // 1. Phonograph Table & Edison Wax Cylinder Phonograph (placed cleanly at 44 deg, clear of shed & entrance doors)
    const phonoGroup = new THREE.Group();
    phonoGroup.position.set(Lighthouse.PHONOGRAPH_POS.x, Lighthouse.FLOOR_Y, Lighthouse.PHONOGRAPH_POS.z);
    phonoGroup.rotation.y = Lighthouse.PHONOGRAPH_YAW;

    const addPhonoBox = (size: [number, number, number], pos: [number, number, number], mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
      m.position.set(pos[0], pos[1], pos[2]);
      m.castShadow = true;
      m.receiveShadow = true;
      phonoGroup.add(m);
    };
    addPhonoBox([0.84, 0.06, 0.56], [0, 0.75, 0], wood);
    for (const [lx, lz] of [[-0.35, -0.21], [0.35, -0.21], [-0.35, 0.21], [0.35, 0.21]]) {
      addPhonoBox([0.055, 0.72, 0.055], [lx, 0.362, lz], dark);
    }
    // Mahogany phonograph chassis
    addPhonoBox([0.42, 0.15, 0.28], [0, 0.855, 0], dark);
    addPhonoBox([0.36, 0.02, 0.22], [0, 0.94, 0], this._iron);
    // Spinning brass mandrel & dark wax cylinder
    const mandrel = new THREE.Group();
    mandrel.position.set(-0.04, 1.02, 0);
    const cylMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 16), this._iron);
    cylMesh.rotation.z = Math.PI / 2;
    const brassEnd = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 12), this.brassMat);
    brassEnd.rotation.z = Math.PI / 2;
    brassEnd.position.x = -0.1;
    mandrel.add(cylMesh, brassEnd);
    this.phonographMandrel = mandrel;
    phonoGroup.add(mandrel);

    // Flared Phonograph Horn (LatheGeometry pointing toward center of tower)
    const hornPts = [
      new THREE.Vector2(0.018, 0.0),
      new THREE.Vector2(0.03, 0.14),
      new THREE.Vector2(0.06, 0.28),
      new THREE.Vector2(0.14, 0.42),
      new THREE.Vector2(0.2, 0.48),
    ];
    const hornGeom = new THREE.LatheGeometry(hornPts, 16);
    const horn = new THREE.Mesh(hornGeom, this.brassMat);
    horn.position.set(0.06, 1.11, -0.02);
    horn.rotation.x = -Math.PI / 2.35;
    horn.rotation.z = -0.22;
    phonoGroup.add(horn);

    this.group.add(phonoGroup);
    this.group.updateMatrixWorld(true);
    this.collision.addBox(new THREE.Vector3(0.84, 0.8, 0.56), new THREE.Vector3(0, 0.4, 0), phonoGroup.matrixWorld);

    // 2. Keeper's Log Desk (tucked cleanly to the left of bedroom door)
    const deskGroup = new THREE.Group();
    deskGroup.position.set(Lighthouse.LOG_DESK_POS.x, Lighthouse.FLOOR_Y, Lighthouse.LOG_DESK_POS.z);
    deskGroup.rotation.y = Lighthouse.LOG_DESK_YAW;
    const addDeskBox = (size: [number, number, number], pos: [number, number, number], mat: THREE.Material, rotY = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
      m.position.set(pos[0], pos[1], pos[2]);
      m.rotation.y = rotY;
      m.castShadow = true;
      m.receiveShadow = true;
      deskGroup.add(m);
    };
    addDeskBox([0.82, 0.06, 0.5], [0, 0.75, 0], wood);
    for (const [lx, lz] of [[-0.34, -0.19], [0.34, -0.19], [-0.34, 0.19], [0.34, 0.19]]) {
      addDeskBox([0.055, 0.72, 0.055], [lx, 0.362, lz], dark);
    }
    // Open leather-bound Logbook + cream pages + brass inkwell + Code Book
    addDeskBox([0.36, 0.025, 0.25], [-0.12, 0.793, 0.02], dark, 0.08);
    addDeskBox([0.16, 0.015, 0.22], [-0.21, 0.812, 0.02], this._plaster, 0.08);
    addDeskBox([0.16, 0.015, 0.22], [-0.03, 0.812, 0.02], this._plaster, 0.08);
    const inkwell = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 0.045, 10), this.brassMat);
    inkwell.position.set(0.18, 0.805, -0.1);
    deskGroup.add(inkwell);
    addDeskBox([0.2, 0.04, 0.15], [0.22, 0.8, 0.1], this._sack, -0.15);
    // Oil lamp on log desk
    const deskLamp = this.makeLampMesh(new THREE.Vector3(0.28, 0.9, -0.12));
    deskGroup.add(deskLamp);

    this.group.add(deskGroup);
    this.group.updateMatrixWorld(true);
    this.collision.addBox(new THREE.Vector3(0.82, 0.8, 0.5), new THREE.Vector3(0, 0.4, 0), deskGroup.matrixWorld);
  }

  private buildWetFootprints(): void {
    const printMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.06, 0.06, 0.07),
      roughness: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const spots: Array<[number, number, number, number]> = [
      [2.1, Lighthouse.FLOOR_Y + 0.004, 0.12, -1.4],
      [1.55, Lighthouse.FLOOR_Y + 0.004, -0.12, -1.5],
      [0.85, Lighthouse.FLOOR_Y + 0.004, 0.08, -1.7],
      [0.2, Lighthouse.FLOOR_Y + 0.004, 0.45, -2.0],
      [-0.45, Lighthouse.FLOOR_Y + 0.004, 1.35, -2.5],
    ];
    for (const [x, y, z, ry] of spots) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.004, 0.26), printMat);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      this.wetPrintsGroup.add(m);
    }
    this.wetPrintsGroup.visible = false;
    this.group.add(this.wetPrintsGroup);
  }

  public setAnomalyDay(day: number): void {
    this.wetPrintsGroup.visible = day >= 2;
  }

  public setPhonographPlaying(playing: boolean): void {
    this.phonographPlaying = playing;
  }

  public setClockworkSpinning(spinning: boolean): void {
    this.clockworkSpinning = spinning;
  }

  private buildInteriorLights(): void {
    for (const p of [new THREE.Vector3(0, 2.8, 0.3), new THREE.Vector3(0, 8.5, 0), new THREE.Vector3(0, 14.0, 0)]) {
      const l = new THREE.PointLight(0xffffff, 4.6, 11.0, 1.0);
      l.position.copy(p);
      this.group.add(l);
      this.interiorLights.push(l);
    }
    const lamp = this.makeLampMesh(new THREE.Vector3(0, 2.95, 0.3));
    this.group.add(lamp);
    this.batchBox(new THREE.Vector3(0.02, 0.5, 0.02), new THREE.Vector3(0, 3.3, 0.3), this._iron, 2);
  }

  private makeLampMesh(pos: THREE.Vector3): THREE.Mesh {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.07, 0.2, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    m.position.copy(pos);
    return m;
  }

  private makeBeamTexture(): THREE.DataTexture {
    const w = 16;
    const h = 64;
    const data = new Uint8Array(w * h * 4);
    const smoothstep = (e0: number, e1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const along = 1.0 - y / (h - 1);
        const across = Math.abs(x / (w - 1) - 0.5) * 2.0;
        const a = (1.0 - smoothstep(0, 1, along)) * (1.0 - smoothstep(0.15, 1, across)) * 0.6;
        const i = (y * w + x) * 4;
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        data[i + 3] = Math.round(a * 255);
      }
    }
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  private makeRadialGlowTexture(alpha0: number): THREE.DataTexture {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x / (size - 1) - 0.5) * 2;
        const dy = (y / (size - 1) - 0.5) * 2;
        const d = Math.min(1, Math.hypot(dx, dy));
        const a = (1 - d) * alpha0;
        const i = (y * size + x) * 4;
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        data[i + 3] = Math.round(a * 255);
      }
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  private buildBeamAndLamps(): void {
    this.beamGroup = new THREE.Group();
    this.beamGroup.position.set(0, Lighthouse.LANTERN_Y, 0);

    this.spotLight = new THREE.SpotLight(0xffffff, 18.0, 120.0, degToRad(12), 0.3, 1.0);
    this.spotLight.position.set(0, 0, 0);
    const target = new THREE.Object3D();
    target.position.set(0, -3, -50);
    this.beamGroup.add(target);
    this.spotLight.target = target;
    this.beamGroup.add(this.spotLight);

    const beamMat = new THREE.MeshBasicMaterial({
      map: this.makeBeamTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    });
    for (const back of [0, Math.PI]) {
      for (const roll of [0, Math.PI / 2]) {
        const q = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 70.0), beamMat);
        const m = new THREE.Matrix4()
          .makeRotationY(back)
          .multiply(new THREE.Matrix4().makeRotationZ(roll))
          .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
        q.quaternion.setFromRotationMatrix(m);
        const offset = new THREE.Vector3(0, 0, -36.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), back);
        q.position.copy(offset);
        this.beamGroup.add(q);
      }
    }
    this.group.add(this.beamGroup);

    const haloMat = new THREE.SpriteMaterial({
      map: this.makeRadialGlowTexture(0.75),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const haloSprite = new THREE.Sprite(haloMat);
    haloSprite.scale.set(8, 8, 1);
    haloSprite.position.set(0, Lighthouse.LANTERN_Y, 0);
    this.haloMesh = haloSprite as unknown as THREE.Mesh;
    this.group.add(haloSprite);

    const glowMat = new THREE.MeshBasicMaterial({
      map: this.makeRadialGlowTexture(0.8),
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    });
    this.glowBelowMesh = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), glowMat);
    this.glowBelowMesh.position.set(0, Lighthouse.LANTERN_Y - 0.6, 0);
    this.glowBelowMesh.rotation.x = -Math.PI / 2;
    this.glowBelowMesh.visible = false;
    this.group.add(this.glowBelowMesh);

    const gPos = new THREE.Vector3(0, Lighthouse.DOOR_H + 0.62, Lighthouse.R_BASE + 0.22);
    this.gateMesh = this.makeLampMesh(gPos);
    this.group.add(this.gateMesh);
    this.batchBox(new THREE.Vector3(0.05, 0.05, 0.3), gPos.clone().add(new THREE.Vector3(0, 0.15, -0.12)), this._iron, 1);
    this.gateLight = new THREE.PointLight(0xffffff, 5.5, 10.0, 1.1);
    this.gateLight.position.copy(gPos).add(new THREE.Vector3(0, 0, 0.2));
    this.group.add(this.gateLight);
  }

  private buildStore(): void {
    const pos = new THREE.Vector3(
      Lighthouse.SHED_STAIR_X - StoreRoom.DOOR_X,
      Lighthouse.STORE_FLOOR_Y,
      Lighthouse.STORE_FRONT_Z - StoreRoom.D / 2 - StoreRoom.WALL_T,
    );
    this.group.updateMatrixWorld(true);
    this.store = new StoreRoom(this.collision, pos, this.group.matrixWorld, true);
    this.group.add(this.store.group);
  }

  public isIndoors(worldPos: THREE.Vector3): boolean {
    const p = this.group.worldToLocal(worldPos.clone());
    if (p.y < -1.0 && Math.hypot(p.x, p.z) < 16.0) return true;
    if (p.y > Lighthouse.TOP_Y - 0.5 || p.y < -1.0) return false;
    if (Math.hypot(p.x, p.z) < Lighthouse.R_IN + 0.5) return true;
    return (
      (Math.abs(p.x) < 1.4 && p.z < -2.6 && p.z > -6.2) ||
      (p.x > 2.6 && p.x < 6.2 && p.z < 1.6 && p.z > -6.3)
    );
  }

  public lanternWorld(): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return new THREE.Vector3(0, Lighthouse.LANTERN_Y, 0).applyMatrix4(this.group.matrixWorld);
  }

  public setBeam(on: boolean): void {
    this.beamGroup.visible = on;
    this.spotLight.visible = on;
    this.haloMesh.visible = on;
    this.glowBelowMesh.visible = on;
    this.clockworkSpinning = on;
    this.glassMat.color.setHex(on ? 0xffffff : 0x45454a);
    this.glassMat.emissive.setHex(on ? 0xffe4b8 : 0x000000);
    this.glassMat.emissiveIntensity = on ? 1.15 : 0.0;
    this.glazingMat.emissive.setHex(on ? 0xd9d9d9 : 0x000000);
    this.glazingMat.emissiveIntensity = on ? 0.85 : 0.0;
    this.glazingMat.opacity = on ? 0.7 : 0.35;
  }

  public setPorch(on: boolean): void {
    this.gateLight.visible = on;
    this.gateMesh.visible = on;
  }

  public applyShadows(level: number): void {
    this.store?.applyShadows(level);
  }

  public update(delta: number): void {
    this.entranceDoor.update(delta);
    this.stairDoor.update(delta);
    this.bedroomDoor.update(delta);
    this.store.update(delta);
    if (this.beamGroup.visible) {
      this.beamGroup.rotation.y -= 0.45 * delta;
    }
    if (this.phonographMandrel && this.phonographPlaying) {
      this.phonographMandrel.rotation.x += 2.6 * delta;
    }
    if (this.clockworkWheel && this.clockworkSpinning) {
      this.clockworkWheel.rotation.z -= 1.4 * delta;
    }
  }
}
