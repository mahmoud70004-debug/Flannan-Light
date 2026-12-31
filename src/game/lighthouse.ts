import * as THREE from 'three';
import { RoomKit } from './roomKit';
import { MeshBuilder, basisLookingAt, degToRad, wrapDeg } from './meshBuilder';
import type { CollisionWorld } from './physics';
import type { DoorController } from './interactables';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { AudioEngine } from './audio';
import { buildSpiralRailSegments, isPointInUndergroundVault } from './lighthouseLayout';
import { Below } from './tunnel';
import { drawBack, installLightWalls, placeLightWalls, setDoorsOpen } from './lightWalls';
import type { Footprint } from './terrainCut';
import { StoreRoom } from './storeRoom';
import { Tex } from './tex';
import { HangingPendulum, type WindState } from './windPhysics';

const LIT_GLASS = new THREE.Color(0x8d979e);
const FLAME_GLASS = new THREE.Color(0xffd08a);

interface TowerWindowSpec {
  a: number;
  halfDeg: number;
  y0: number;
  y1: number;
  midY: number;
  withLight: boolean;
}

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

  /** Ground the building stands on, in local [x, z]. Every edge runs under a wall, never outside one. */
  public static footprints(): Footprint[] {
    const tower: Footprint = [];
    for (let k = 0; k < 24; k++) {
      const p = MeshBuilder.polar(k * 15, 3.62, 0);
      tower.push([p.x, p.z]);
    }
    const rect = (x0: number, x1: number, z0: number, z1: number): Footprint => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    return [tower, rect(-1.5, 1.5, -6.3, -2.4), rect(2.45, 6.35, -6.45, 1.8)];
  }

  public static readonly ORDERS_DESK_POS = new THREE.Vector3(1.42, 0, 1.47);
  public static readonly ORDERS_DESK_YAW = degToRad(44);
  public static readonly LOG_DESK_POS = new THREE.Vector3(-1.12, 0, -2.18);
  public static readonly LOG_DESK_YAW = degToRad(-24);
  public static readonly BAROMETER_POS = MeshBuilder.polar(66, 2.71, 1.52);

  public entranceDoor!: DoorController;
  public stairDoor!: DoorController;
  public bedroomDoor!: DoorController;
  public store!: StoreRoom;
  public below!: Below;

  public tableLanternLit = false;
  private tableLanternLight!: THREE.PointLight;
  private tableLanternGlassMat!: THREE.MeshStandardMaterial;
  private tableLanternFlickerT = 0;

  private barometerNeedle?: THREE.Object3D;
  private glassMat!: THREE.MeshStandardMaterial;
  private glazingMat!: THREE.MeshStandardMaterial;
  private windowPaneMat!: THREE.ShaderMaterial;
  private brassMat!: THREE.MeshStandardMaterial;
  private beamGroup!: THREE.Group;
  private beamVisuals = new THREE.Group();
  private spotLight!: THREE.SpotLight;
  private gateLight!: THREE.PointLight;
  private gateMesh!: THREE.Mesh;
  private gateCapMesh!: THREE.Mesh;
  private gateLanternGroup = new THREE.Group();
  private gatePendulum = new HangingPendulum(0.85, 2.0, 0.09);
  private yawRad = 0;
  private haloMesh!: THREE.Mesh;
  private glowBelowMesh!: THREE.Mesh;
  private windowSpotLights: Array<{ light: THREE.SpotLight; baseIntensity: number }> = [];
  private windowShadowDirtyFrames = 3;

  private clockworkWheel?: THREE.Object3D;
  private clockworkSpinning = false;
  private optic?: THREE.Group;
  /** The driving weight on its cable: down when the works have run out, up when they are wound. */
  private weight = new THREE.Group();
  private wound = 0;
  private oilColumn?: THREE.Mesh;
  /** 0 dark, 1 burning clear. Follows lampLit at whatever pace the scene asks for. */
  public lampLevel = 0;
  private lampRate = 0;
  /** The keeper's chair. It is a real object because it does not always stay where he leaves it. */
  public readonly chair = new THREE.Group();
  private sconceLights: THREE.PointLight[] = [];
  private sconceGlass!: THREE.MeshBasicMaterial;
  private sconceLevel = 1;
  private readonly sconceHalos: THREE.Sprite[] = [];
  private readonly sconceSpots: THREE.Vector3[] = [];
  private opticLight!: THREE.PointLight;
  private flameCore!: THREE.Mesh;
  private viewerInLanternRoom = false;
  private readonly viewerScratch = new THREE.Vector3();
  public lampLit = false;
  private beamStrength = 1;
  private beamMat!: THREE.ShaderMaterial;
  /** How far the beam reaches through the windows, 0 by day and 1 in full night. */
  private sweepStrength = 0;

  constructor(collision: CollisionWorld, pos: THREE.Vector3, yawRad: number) {
    super(collision);
    this.yawRad = yawRad;
    this.group.position.copy(pos);
    this.group.rotation.y = yawRad;
    this.group.updateMatrixWorld(true);
    installLightWalls();
    placeLightWalls(pos, yawRad);

    // Custom matte-rim architectural glass: completely free of PointLight/SpotLight circular specular hotspots
    this.windowPaneMat = new THREE.ShaderMaterial({
      uniforms: {
        uSkyTint: { value: new THREE.Color(0.56, 0.57, 0.59) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uSkyTint;
        varying vec2 vUv;
        void main() {
          vec2 edge = min(vUv, 1.0 - vUv);
          float border = 1.0 - smoothstep(0.02, 0.16, min(edge.x, edge.y));
          float streak = smoothstep(0.65, 0.98, sin(vUv.x * 38.0 + vUv.y * 6.0) * 0.5 + 0.5) * 0.035;
          float alpha = 0.045 + border * 0.13 + streak;
          gl_FragColor = vec4(uSkyTint * 0.9, alpha);
        }
      `,
    });
    this.brassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.6, 0.595, 0.58),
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
    this.buildBarometer();
    this.buildChair();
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

    // Collect real cutout tower windows (ground west ocean window + 5 spiral stair windows)
    const winSpecs: TowerWindowSpec[] = [
      { a: -95, halfDeg: 5.8, y0: 1.0, y1: 1.92, midY: 1.46, withLight: true },
    ];
    for (const t of [150, 330, 510, 690, 870]) {
      let a = Lighthouse.stairAngle(t);
      if (Lighthouse.inCut(a, cuts)) a -= 25;
      const y = Lighthouse.stairY(t) + 1.5;
      winSpecs.push({
        a,
        halfDeg: 5.2,
        y0: y - 0.5,
        y1: y + 0.5,
        midY: y,
        withLight: t === 150,
      });
    }

    for (const w of winSpecs) {
      angles.push(wrapDeg(w.a - w.halfDeg));
      angles.push(wrapDeg(w.a + w.halfDeg));
    }

    angles.sort((a, b) => a - b);
    const deduped: number[] = [];
    for (const a of angles) {
      if (deduped.length === 0 || a - deduped[deduped.length - 1] > 0.05) {
        deduped.push(a);
      }
    }
    deduped.push(deduped[0] + 360);

    const slope = (Lighthouse.R_BASE - Lighthouse.R_TOP) / Lighthouse.TOP_Y;
    const on = (a: number) => MeshBuilder.radial(a).add(new THREE.Vector3(0, slope, 0)).normalize();
    const bands: Array<[number, number]> = [
      [Lighthouse.FOOT_Y, 0.0],
      [0.0, Lighthouse.DOOR_H],
      [Lighthouse.DOOR_H, Lighthouse.TOP_Y - 0.006],
    ];

    const emitOuterBand = (a0: number, a1: number, ya: number, yb: number) => {
      if (yb - ya < 0.01) return;
      outer.quadN(
        Lighthouse.p(a0, Lighthouse.rOut(ya), ya),
        Lighthouse.p(a1, Lighthouse.rOut(ya), ya),
        Lighthouse.p(a1, Lighthouse.rOut(yb), yb),
        Lighthouse.p(a0, Lighthouse.rOut(yb), yb),
        on(a0),
        on(a1),
        on(a1),
        on(a0),
      );
    };
    const emitInnerBand = (a0: number, a1: number, ya: number, yb: number) => {
      if (yb - ya < 0.01) return;
      inner.quadN(
        Lighthouse.p(a0, Lighthouse.R_IN, ya),
        Lighthouse.p(a1, Lighthouse.R_IN, ya),
        Lighthouse.p(a1, Lighthouse.R_IN, yb),
        Lighthouse.p(a0, Lighthouse.R_IN, yb),
        MeshBuilder.radial(a0).negate(),
        MeshBuilder.radial(a1).negate(),
        MeshBuilder.radial(a1).negate(),
        MeshBuilder.radial(a0).negate(),
      );
    };

    for (let bi = 0; bi < bands.length; bi++) {
      const [y0, y1] = bands[bi];
      const innerY1 = bi === 2 ? Lighthouse.TOP_Y - 0.354 : y1;
      for (let i = 0; i < deduped.length - 1; i++) {
        const a0 = deduped[i];
        const a1 = deduped[i + 1];
        if (a1 - a0 < 0.05) continue;
        const mid = (a0 + a1) * 0.5;
        if (bi === 1 && Lighthouse.inCut(mid, cuts)) {
          jamb.quad(
            Lighthouse.p(a0, Lighthouse.R_IN, y1),
            Lighthouse.p(a1, Lighthouse.R_IN, y1),
            Lighthouse.p(a1, Lighthouse.rOut(y1), y1),
            Lighthouse.p(a0, Lighthouse.rOut(y1), y1),
            new THREE.Vector3(0, -1, 0),
          );
          jamb.quad(
            Lighthouse.p(a0, Lighthouse.R_IN + 0.02, Lighthouse.FLOOR_Y - 0.002),
            Lighthouse.p(a1, Lighthouse.R_IN + 0.02, Lighthouse.FLOOR_Y - 0.002),
            Lighthouse.p(a1, Lighthouse.rOut(0) + 0.02, Lighthouse.FLOOR_Y - 0.002),
            Lighthouse.p(a0, Lighthouse.rOut(0) + 0.02, Lighthouse.FLOOR_Y - 0.002),
            new THREE.Vector3(0, 1, 0),
          );
          continue;
        }

        const sliceWins =
          bi === 0
            ? []
            : winSpecs
                .filter((w) => Math.abs(wrapDeg(mid - w.a)) < w.halfDeg - 0.02 && w.y1 > y0 + 0.01 && w.y0 < y1 - 0.01)
                .sort((p, q) => p.y0 - q.y0);

        let curOut = y0;
        for (const w of sliceWins) {
          const wy0 = Math.max(y0, w.y0);
          const wy1 = Math.min(y1, w.y1);
          emitOuterBand(a0, a1, curOut, wy0);
          curOut = Math.max(curOut, wy1);
        }
        emitOuterBand(a0, a1, curOut, y1);

        if (bi > 0) {
          let curIn = y0;
          for (const w of sliceWins) {
            const wy0 = Math.max(y0, w.y0);
            const wy1 = Math.min(innerY1, w.y1);
            emitInnerBand(a0, a1, curIn, wy0);
            curIn = Math.max(curIn, wy1);
          }
          emitInnerBand(a0, a1, curIn, innerY1);
        }
      }
    }

    // Door jamb sides
    for (const c of cuts) {
      for (const [ang, dir] of [
        [c[0], 1.0],
        [c[1], -1.0],
      ] as const) {
        const t = MeshBuilder.radial(ang + 90).multiplyScalar(dir);
        jamb.quad(
          Lighthouse.p(ang, Lighthouse.R_IN + 0.016, 0),
          Lighthouse.p(ang, Lighthouse.rOut(0), 0),
          Lighthouse.p(ang, Lighthouse.rOut(Lighthouse.DOOR_H), Lighthouse.DOOR_H),
          Lighthouse.p(ang, Lighthouse.R_IN + 0.016, Lighthouse.DOOR_H),
          t,
        );
      }
    }

    // Real 3D deep stone reveals for every tower window cutout
    for (const w of winSpecs) {
      const aL = w.a - w.halfDeg;
      const aR = w.a + w.halfDeg;
      const tL = MeshBuilder.radial(aL + 90);
      const tR = MeshBuilder.radial(aR + 90).negate();
      jamb.quad(
        Lighthouse.p(aL, Lighthouse.R_IN, w.y0),
        Lighthouse.p(aL, Lighthouse.rOut(w.y0), w.y0),
        Lighthouse.p(aL, Lighthouse.rOut(w.y1), w.y1),
        Lighthouse.p(aL, Lighthouse.R_IN, w.y1),
        tL,
      );
      jamb.quad(
        Lighthouse.p(aR, Lighthouse.R_IN, w.y0),
        Lighthouse.p(aR, Lighthouse.rOut(w.y0), w.y0),
        Lighthouse.p(aR, Lighthouse.rOut(w.y1), w.y1),
        Lighthouse.p(aR, Lighthouse.R_IN, w.y1),
        tR,
      );
      jamb.quad(
        Lighthouse.p(aL, Lighthouse.R_IN, w.y0),
        Lighthouse.p(aR, Lighthouse.R_IN, w.y0),
        Lighthouse.p(aR, Lighthouse.rOut(w.y0), w.y0),
        Lighthouse.p(aL, Lighthouse.rOut(w.y0), w.y0),
        new THREE.Vector3(0, 1, 0),
      );
      jamb.quad(
        Lighthouse.p(aL, Lighthouse.R_IN, w.y1),
        Lighthouse.p(aR, Lighthouse.R_IN, w.y1),
        Lighthouse.p(aR, Lighthouse.rOut(w.y1), w.y1),
        Lighthouse.p(aL, Lighthouse.rOut(w.y1), w.y1),
        new THREE.Vector3(0, -1, 0),
      );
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

    // Monumental granite base plinth skirt on exposed exterior tower arcs + 3 carved stone string-course belts above roofs
    const trimOut = new MeshBuilder(false);
    for (const [a0, a1] of [
      [-156, -13],
      [13, 52],
    ] as const) {
      trimOut.ringSector(Lighthouse.R_BASE - 0.02, Lighthouse.R_BASE + 0.16, a0, a1, Lighthouse.FOOT_Y, 0.85, 10);
      trimOut.ringSector(Lighthouse.rOut(0.85) - 0.02, Lighthouse.rOut(0.85) + 0.09, a0, a1, 0.85, 1.06, 10);
    }
    for (const beltY of [4.55, 9.75, 14.75]) {
      const rB = Lighthouse.rOut(beltY);
      trimOut.ringSector(rB - 0.03, rB + 0.11, -180, 180, beltY, beltY + 0.22, 10);
    }
    this.addBuilder(trimOut, this._stone, 1);

    // 16 carved stone corbel brackets supporting the upper gallery deck
    for (let k = 0; k < 16; k++) {
      const a = -180 + k * 22.5;
      const nR = MeshBuilder.radial(a);
      const basis = basisLookingAt(nR.clone().negate());
      const rMid = (Lighthouse.rOut(Lighthouse.TOP_Y - 1.2) + Lighthouse.GALLERY_R) * 0.5 - 0.04;
      this.batchBox(
        new THREE.Vector3(0.24, 0.72, 0.42),
        Lighthouse.p(a, rMid, Lighthouse.TOP_Y - 0.82),
        this._stone,
        1,
        basis.clone().multiply(new THREE.Matrix4().makeRotationX(-0.42)),
      );
    }

    // Ground floor interior stone skirting plinth & oak dado rail (skipping doorway cuts, stair base & ground window)
    const trimSkipCuts: Array<[number, number]> = [
      ...cuts.map(([a, b]) => [a - 3.5, b + 3.5] as [number, number]),
      [-101.2, -88.8],
    ];
    const skirtIn = new MeshBuilder(false);
    for (let k = 0; k < 48; k++) {
      const a0 = -180 + k * 7.5;
      const a1 = a0 + 7.5;
      const mid = (a0 + a1) * 0.5;
      if (Lighthouse.inCut(mid, trimSkipCuts) || (mid >= -74 && mid <= -12)) continue;
      skirtIn.ringSector(Lighthouse.R_IN - 0.045, Lighthouse.R_IN + 0.01, a0, a1, Lighthouse.FLOOR_Y, 0.42, 7.5);
    }
    this.addBuilder(skirtIn, this._stoneIn, 2);

    const dadoIn = new MeshBuilder(false);
    for (let k = 0; k < 48; k++) {
      const a0 = -180 + k * 7.5;
      const a1 = a0 + 7.5;
      const mid = (a0 + a1) * 0.5;
      if (Lighthouse.inCut(mid, trimSkipCuts) || (mid >= -86 && mid <= -10)) continue;
      dadoIn.ringSector(Lighthouse.R_IN - 0.04, Lighthouse.R_IN + 0.005, a0, a1, 0.96, 1.03, 7.5);
    }
    this.addBuilder(dadoIn, this._darkWoodIn, 2);

    // Inner oak door architrave frames for entrance, stair, and bedroom openings (rest flush on FLOOR_Y)
    const archPostH = Lighthouse.DOOR_H - Lighthouse.FLOOR_Y;
    for (const [ang, w] of Lighthouse.OPENINGS) {
      const dir = MeshBuilder.radial(ang);
      const basis = basisLookingAt(dir.clone().negate());
      const side = new THREE.Vector3(-dir.z, 0, dir.x);
      const pMid = Lighthouse.p(ang, Lighthouse.R_IN - 0.015, 0);
      for (const s of [-1, 1]) {
        const postPos = pMid.clone().addScaledVector(side, s * (w * 0.5 + 0.045));
        postPos.y = Lighthouse.FLOOR_Y + archPostH * 0.5;
        this.batchBox(new THREE.Vector3(0.1, archPostH, 0.12), postPos, this._darkWoodIn, 2, basis);
      }
      const headPos = pMid.clone();
      headPos.y = Lighthouse.DOOR_H + 0.05;
      this.batchBox(new THREE.Vector3(w + 0.22, 0.12, 0.14), headPos, this._darkWoodIn, 2, basis);
    }

    this.addBuilder(outer, this._whitewash, 1);
    this.addBuilder(inner, this._whitewashIn, 2);
    this.addBuilder(jamb, this._stoneIn, 3);

    // Monumental granite entrance portal: stepped threshold (below FLOOR_Y so entrance door clears), pilasters & keystone
    const zFace = Math.sqrt(Lighthouse.R_BASE * Lighthouse.R_BASE - 0.9 * 0.9);
    this.batchBox(new THREE.Vector3(1.88, 0.08, 0.62), new THREE.Vector3(0, -0.015, zFace + 0.22), this._stone, 1);
    for (const sx of [-0.86, 0.86]) {
      this.batchBox(new THREE.Vector3(0.28, Lighthouse.DOOR_H + 0.34, 0.22), new THREE.Vector3(sx, (Lighthouse.DOOR_H + 0.34) / 2, zFace), this._stone, 1);
      this.batchBox(new THREE.Vector3(0.36, 0.14, 0.28), new THREE.Vector3(sx, Lighthouse.DOOR_H + 0.12, zFace + 0.01), this._stone, 1);
    }
    this.batchBox(new THREE.Vector3(2.14, 0.36, 0.24), new THREE.Vector3(0, Lighthouse.DOOR_H + 0.32, zFace + 0.02), this._stone, 1);
    this.batchBox(new THREE.Vector3(0.42, 0.44, 0.3), new THREE.Vector3(0, Lighthouse.DOOR_H + 0.35, zFace + 0.05), this._stone, 1);

    for (const w of winSpecs) {
      this.addWindowFrameAndGlass(w);
    }
  }

  private addWindowFrameAndGlass(w: TowerWindowSpec): void {
    const r = Lighthouse.rOut(w.midY);
    const rMid = (Lighthouse.R_IN + r) * 0.5;
    const winW = 2 * Lighthouse.R_IN * Math.sin(degToRad(w.halfDeg));
    const winH = w.y1 - w.y0;
    const n = MeshBuilder.radial(w.a);
    const basis = basisLookingAt(n.clone().negate());

    // Exterior dressed stone surround: lintel with central keystone, corbelled sill & side quoins
    this.batchBox(new THREE.Vector3(winW + 0.24, 0.13, 0.15), Lighthouse.p(w.a, r + 0.035, w.y1 + 0.045), this._stone, 1, basis);
    this.batchBox(new THREE.Vector3(0.18, 0.18, 0.18), Lighthouse.p(w.a, r + 0.05, w.y1 + 0.06), this._stone, 1, basis);
    this.batchBox(new THREE.Vector3(winW + 0.22, 0.1, 0.17), Lighthouse.p(w.a, r + 0.04, w.y0 - 0.04), this._stone, 1, basis);
    const sideTangent = new THREE.Vector3(-n.z, 0, n.x);
    for (const s of [-1, 1]) {
      const qPos = Lighthouse.p(w.a, r + 0.025, w.midY).addScaledVector(sideTangent, s * (winW * 0.5 + 0.09));
      this.batchBox(new THREE.Vector3(0.12, winH + 0.04, 0.13), qPos, this._stone, 1, basis);
    }

    // Timber cross-mullions inside window frame (physical light & shadow bars)
    this.batchBox(new THREE.Vector3(0.045, winH - 0.02, 0.06), Lighthouse.p(w.a, rMid, w.midY), this._darkWoodIn, 2, basis);
    this.batchBox(new THREE.Vector3(winW - 0.02, 0.045, 0.06), Lighthouse.p(w.a, rMid, w.midY), this._darkWoodIn, 2, basis);

    // Thin matte-sheen architectural glass pane (zero point-light disc reflections)
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(winW - 0.02, winH - 0.02), this.windowPaneMat);
    pane.position.copy(Lighthouse.p(w.a, rMid, w.midY));
    pane.quaternion.setFromRotationMatrix(basis);
    pane.castShadow = false;
    pane.receiveShadow = false;
    this.group.add(pane);

    // Window safety collider (non-occluding)
    const xf = this.group.matrixWorld.clone().multiply(basis.clone().setPosition(Lighthouse.p(w.a, rMid, w.midY)));
    this.collision.addBox(new THREE.Vector3(winW, winH, 0.18), new THREE.Vector3(0, 0, 0), xf, false);

    if (w.withLight) {
      const spot = new THREE.SpotLight(0xd5dee8, 8.5, 9.8, 0.95, 0.65, 1.15);
      spot.position.copy(Lighthouse.p(w.a, r + 0.45, w.midY + 0.18));
      const target = new THREE.Object3D();
      target.position.copy(Lighthouse.p(w.a, 0.25, Math.max(0.25, w.midY - 1.25)));
      this.group.add(target);
      spot.target = target;
      spot.castShadow = true;
      spot.shadow.mapSize.set(512, 512);
      spot.shadow.camera.near = 0.25;
      spot.shadow.camera.far = 9.2;
      spot.shadow.bias = -0.0006;
      spot.shadow.normalBias = 0.012;
      spot.shadow.autoUpdate = false;
      spot.shadow.needsUpdate = true;
      this.group.add(spot);
      this.windowSpotLights.push({ light: spot, baseIntensity: 8.5 });
    }
  }

  private buildFloors(): void {
    const ground = new MeshBuilder();
    ground.ringSector(0, Lighthouse.R_IN + 0.015, -180, 180, Lighthouse.FLOOR_Y - 0.3, Lighthouse.FLOOR_Y);
    this.addBuilder(ground, this._flagsIn, 2);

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
    this.batchBox(new THREE.Vector3(thick, thick, len), new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), mat ?? this._ironIn, layer, basis);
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
        Lighthouse.R_IN - 0.002,
        Lighthouse.stairAngle(t1),
        Lighthouse.stairAngle(t0),
        top - 0.34,
        top,
        dt,
      );
    }
    this.addBuilder(steps, this._flagsIn, 2);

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

    // Full 3-turn spiral wrought-iron balustrade (inner safety rails + outer oak wall rail)
    // Collision rail ribbon remains at STAIR_R - 0.04 so walking clearance >= 0.85m is completely unobstructed
    const railSegs = buildSpiralRailSegments(
      Lighthouse.STAIR_R,
      Lighthouse.R_IN,
      Lighthouse.PITCH,
      Lighthouse.TURNS,
      Lighthouse.STAIR_START,
      Lighthouse.STEPS_PER_TURN,
    );
    for (let i = 0; i < railSegs.length; i++) {
      const seg = railSegs[i];
      const a = seg.angleDeg;
      const y = seg.y;
      // Vertical wrought-iron baluster post + decorative collar flange
      this.batchBox(new THREE.Vector3(0.036, 0.96, 0.036), Lighthouse.p(a, seg.innerPostRadius, y + 0.48), this._ironIn, 2);
      this.batchBox(new THREE.Vector3(0.064, 0.045, 0.064), Lighthouse.p(a, seg.innerPostRadius, y + 0.46), this._ironIn, 2);
      if (i < railSegs.length - 1) {
        const next = railSegs[i + 1];
        // Top forged handrail + middle safety bar along inner stair lip
        this.rod(
          Lighthouse.p(a, seg.innerPostRadius, y + 0.96),
          Lighthouse.p(next.angleDeg, next.innerPostRadius, next.y + 0.96),
          0.048,
          2,
          this._ironIn,
        );
        this.rod(
          Lighthouse.p(a, seg.innerPostRadius, y + 0.46),
          Lighthouse.p(next.angleDeg, next.innerPostRadius, next.y + 0.46),
          0.026,
          2,
          this._ironIn,
        );
        // Outer masonry wall handrail + iron wall brackets
        const w0 = Lighthouse.p(a, seg.outerRailRadius, y + 0.95);
        const w1 = Lighthouse.p(next.angleDeg, next.outerRailRadius, next.y + 0.95);
        this.rod(w0, w1, 0.042, 2, this._darkWoodIn);
        if (i % 2 === 0 && y > 0.4) {
          this.rod(w0, Lighthouse.p(a, Lighthouse.R_IN, y + 0.95), 0.032, 2, this._ironIn);
        }
      }
    }

    // Oil lamps up the stair. He lights them when the day goes, and they are out while there is daylight to climb by.
    this.sconceGlass = new THREE.MeshBasicMaterial({ color: 0x2a2c2e });
    const sconceGlassMat = this.sconceGlass;
    const sconceGlow = new THREE.SpriteMaterial({ map: this.makeRadialGlowTexture(0.7), color: 0xff9c45, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    for (const st of [150, 510, 870]) {
      const sa = wrapDeg(Lighthouse.stairAngle(st) - 24);
      const sy = Lighthouse.stairY(st) + 1.85;
      const inward = MeshBuilder.radial(sa).negate();
      const sPos = Lighthouse.p(sa, Lighthouse.R_IN - 0.16, sy);
      this.rod(Lighthouse.p(sa, Lighthouse.R_IN - 0.01, sy - 0.14), sPos, 0.03, 2, this._ironIn);
      this.batchBox(new THREE.Vector3(0.11, 0.03, 0.11), sPos.clone().add(new THREE.Vector3(0, 0.12, 0)), this._ironIn, 2);
      const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.032, 0.14, 8), sconceGlassMat);
      bulb.position.copy(sPos).add(new THREE.Vector3(0, 0.04, 0));
      this.group.add(bulb);
      const glow = new THREE.Sprite(sconceGlow);
      glow.scale.set(0.55, 0.55, 1);
      glow.position.copy(bulb.position);
      this.sconceHalos.push(glow);
      this.sconceSpots.push(sPos.clone().addScaledVector(inward, 0.18));
      this.group.add(glow);
      if (st === 150 || st === 510) {
        const sLight = new THREE.PointLight(0xffb066, 0, 10.5, 1.2);
        this.sconceLights.push(sLight);
        sLight.position.copy(sPos).addScaledVector(inward, 0.18);
        this.group.add(sLight);
      }
    }

    // Central stairwell supply hoist beam, pulley wheel, haulage line & suspended wicker basket (overhead y >= 11m)
    this.batchBox(new THREE.Vector3(0.18, 0.22, 3.2), new THREE.Vector3(0, Lighthouse.TOP_Y - 0.55, 0), this._darkWoodIn, 2);
    const hoistWheel = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 6, 14), this._ironIn);
    hoistWheel.position.set(0, Lighthouse.TOP_Y - 0.78, 0);
    this.group.add(hoistWheel);
    this.batchBox(new THREE.Vector3(0.025, 6.1, 0.025), new THREE.Vector3(0, Lighthouse.TOP_Y - 3.85, 0), this._sackIn, 2);
    this.batchBox(new THREE.Vector3(0.48, 0.42, 0.48), new THREE.Vector3(0, Lighthouse.TOP_Y - 6.95, 0), this._sackIn, 2);
    this.batchBox(new THREE.Vector3(0.52, 0.05, 0.52), new THREE.Vector3(0, Lighthouse.TOP_Y - 6.76, 0), this._darkWoodIn, 2);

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
        this.rod(guard[i - 1].clone().add(new THREE.Vector3(0, 1, 0)), guard[i].clone().add(new THREE.Vector3(0, 1, 0)), 0.05, 3, this._iron);
      }
    }
    this.rod(radialGuard[0].clone().add(new THREE.Vector3(0, 1, 0)), radialGuard[1].clone().add(new THREE.Vector3(0, 1, 0)), 0.05, 3, this._iron);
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
      color: new THREE.Color(0.03, 0.03, 0.033),
      transparent: true,
      opacity: 0.32,
      roughness: 1,
      metalness: 0,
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
        new THREE.Vector3(0.075, glassTop - baseTop, 0.075),
        Lighthouse.p(b, Lighthouse.LANTERN_R + 0.06, (baseTop + glassTop) * 0.5),
        this._iron,
        3,
      );
      // Diagonal iron astragal lattice bars across upper glazing bay for authentic maritime silhouette
      if (k % 2 === 0) {
        const bNext = b + 22.5;
        if (Math.abs(wrapDeg(bNext - Lighthouse.GALLERY_DOOR)) >= half + 1.0) {
          this.rod(
            Lighthouse.p(b, Lighthouse.LANTERN_R + 0.06, baseTop + 0.06),
            Lighthouse.p(bNext, Lighthouse.LANTERN_R + 0.06, glassTop - 0.06),
            0.034,
            3,
            this._iron,
          );
        }
      }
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
        this.rod(Lighthouse.p(b, Lighthouse.LANTERN_R + 0.07, y), Lighthouse.p(b + 15, Lighthouse.LANTERN_R + 0.07, y), 0.07, 3, this._iron);
      }
    }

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

    const cupolaNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.32, 12), this._iron);
    cupolaNeck.position.copy(apex).add(new THREE.Vector3(0, 0.02, 0));
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), this._iron);
    ball.position.copy(apex).add(new THREE.Vector3(0, 0.32, 0));
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.045, 0.95, 8), this.brassMat);
    spire.position.copy(apex).add(new THREE.Vector3(0, 0.92, 0));
    this.group.add(cupolaNeck, ball, spire);

    const ped = new MeshBuilder(true);
    ped.ringSector(0, 0.52, -180, 180, Lighthouse.TOP_Y + 0.002, Lighthouse.TOP_Y + 0.98, 24);
    this.addBuilder(ped, this._iron, 3);

    const opticGroup = new THREE.Group();
    opticGroup.position.set(0, Lighthouse.TOP_Y + 0.98, 0);
    const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.72, 0.14, 24), this.brassMat);
    baseRing.position.y = 0.07;
    opticGroup.add(baseRing);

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
    this.flameCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.12, 0.34, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }),
    );
    this.flameCore.position.y = 0.94;
    this.flameCore.visible = false;
    opticGroup.add(this.flameCore);
    const topHood = new THREE.Mesh(new THREE.ConeGeometry(0.56, 0.45, 16), this._iron);
    topHood.position.y = 1.78;
    opticGroup.add(topHood);
    this.group.add(opticGroup);
    this.optic = opticGroup;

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
    // The lamp's own tank: a funnel on top, and a sight glass toward whoever is pouring
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.3, 18), this.brassMat);
    tank.position.set(0, 1.03, 0.04);
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.018, 0.09, 14, 1, true), this.brassMat);
    funnel.position.set(0, 1.225, 0.04);
    const gauge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017, 0.017, 0.25, 10),
      new THREE.MeshBasicMaterial({ color: 0x0c1013 }),
    );
    gauge.position.set(0, 1.03, -0.083);
    this.oilColumn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0125, 0.0125, 0.2, 10).translate(0, 0.1, 0),
      new THREE.MeshBasicMaterial({ color: 0xe0a24a }),
    );
    this.oilColumn.position.set(0, 0.925, -0.0915);
    oilStand.add(tank, funnel, gauge, this.oilColumn);
    for (const y of [0.9, 1.125, 1.16]) {
      const ring = new THREE.Mesh(new THREE.BoxGeometry(y === 1.125 ? 0.07 : 0.05, 0.007, 0.02), y === 1.125 ? this._iron : this.brassMat);
      ring.position.set(0, y, -0.104);
      oilStand.add(ring);
    }
    const rag = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.16), this._sack);
    rag.position.set(-0.15, 0.895, -0.1);
    rag.rotation.y = 0.3;
    oilStand.add(rag);
    this.setOil(1);
    this.group.add(oilStand);
    this.group.updateMatrixWorld(true);
    this.collision.addBox(new THREE.Vector3(0.48, 0.9, 0.38), new THREE.Vector3(0, 0.45, 0), oilStand.matrixWorld);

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
    const crank = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.028, 0.016), this._iron);
    crank.position.set(0.09, 0, 0.035);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.06, 10).rotateX(Math.PI / 2), this._iron);
    hub.position.z = 0.02;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.02, 0.11, 10).rotateX(Math.PI / 2), this._darkWood);
    grip.position.set(Lighthouse.CRANK_R, 0, 0.09);
    this.clockworkWheel.add(rim, spoke1, spoke2, crank, hub, grip);
    clockGroup.add(this.clockworkWheel);
    // The weight that drives it, climbing its cable as he winds
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.02, 6), this._iron);
    cable.position.set(0.31, 0.55, 0.12);
    const pulley = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.011, 6, 12), this.brassMat);
    pulley.position.set(0.31, 1.06, 0.12);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.03), this._iron);
    bracket.position.set(0.275, 1.06, 0.12);
    const iron = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.2, 14), this.brassMat);
    this.weight.add(iron);
    this.weight.position.set(0.31, 0.12, 0.12);
    clockGroup.add(cable, pulley, bracket, this.weight);
    this.group.add(clockGroup);
    this.group.updateMatrixWorld(true);
    this.collision.addBox(new THREE.Vector3(0.52, 1.1, 0.44), new THREE.Vector3(0, 0.55, 0), clockGroup.matrixWorld);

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
        this.rod(Lighthouse.p(c, Lighthouse.RAIL_R, Lighthouse.TOP_Y + y), Lighthouse.p(c + 15, Lighthouse.RAIL_R, Lighthouse.TOP_Y + y), 0.05, 1, this._iron);
      }
    }
  }

  private buildDoors(): void {
    const dh = Lighthouse.DOOR_H - 0.085;
    const hingeY = Lighthouse.FLOOR_Y + 0.022;
    const zf = Math.sqrt(Lighthouse.R_IN * Lighthouse.R_IN - 0.55 * 0.55) + 0.06;
    this.entranceDoor = this.makeDoor(
      'entrance_door',
      1.1,
      dh,
      new THREE.Vector3(0.55, hingeY, zf),
      this.group,
      -100,
      Math.PI,
    );

    const xs = Math.sqrt(Lighthouse.R_IN * Lighthouse.R_IN - 0.5 * 0.5) + 0.06;
    this.stairDoor = this.makeDoor(
      'stair_door',
      1.0,
      dh,
      new THREE.Vector3(xs, hingeY, 0.5),
      this.group,
      100,
      Math.PI / 2,
    );

    this.bedroomDoor = this.makeDoor(
      'bedroom_door',
      1.0,
      dh,
      new THREE.Vector3(0.5, hingeY, -xs),
      this.group,
      100,
      Math.PI,
    );
  }

  private skinWall(size: THREE.Vector3, pos: THREE.Vector3, inside: THREE.Material, outside: THREE.Material, out: THREE.Vector3): void {
    this.solid(size, pos, inside, undefined, 2);
    const skinSize = new THREE.Vector3(
      Math.max(0.04, size.x - (1 - Math.abs(out.x)) * 0.02),
      Math.max(0.04, size.y - 0.015),
      Math.max(0.04, size.z - (1 - Math.abs(out.z)) * 0.02),
    );
    this.batchBox(skinSize, pos.clone().addScaledVector(out, 0.045), outside, 1);
  }

  /** Dressed corner stones, long and short in turn, over the seam where two outer walls meet. */
  private quoins(x: number, z: number, sx: number, sz: number, y1: number): void {
    const h = 0.34;
    for (let y = -0.4, k = 0; y < y1 - 0.02; y += h, k++) {
      const hh = Math.min(h, y1 - y);
      const [a, b] = k % 2 ? [0.46, 0.27] : [0.27, 0.46];
      this.batchBox(
        new THREE.Vector3(a, hh, b),
        new THREE.Vector3(x - sx * (a / 2 - 0.018), y + hh / 2, z - sz * (b / 2 - 0.018)),
        this._stone,
        1,
      );
    }
  }

  private buildBedroom(): void {
    const zBack = -6.35;
    const wh = 3.2;
    const wy = 2.6 - wh / 2;
    this.skinWall(new THREE.Vector3(0.3, wh, 3.3), new THREE.Vector3(-1.45, wy, -4.45), this._plasterIn, this._whitewash, new THREE.Vector3(-1, 0, 0));
    this.skinWall(new THREE.Vector3(0.3, wh, 3.3), new THREE.Vector3(1.45, wy, -4.45), this._plasterIn, this._whitewash, new THREE.Vector3(1, 0, 0));

    // Back wall split cleanly around real cutout window opening: x in [0.13, 0.77], y in [1.30, 1.90]
    this.skinWall(new THREE.Vector3(1.73, wh, 0.3), new THREE.Vector3(-0.735, wy, zBack + 0.1), this._plasterIn, this._whitewash, new THREE.Vector3(0, 0, -1));
    this.skinWall(new THREE.Vector3(0.83, wh, 0.3), new THREE.Vector3(1.185, wy, zBack + 0.1), this._plasterIn, this._whitewash, new THREE.Vector3(0, 0, -1));
    this.skinWall(new THREE.Vector3(0.64, 1.9, 0.3), new THREE.Vector3(0.45, 0.35, zBack + 0.1), this._plasterIn, this._whitewash, new THREE.Vector3(0, 0, -1));
    this.skinWall(new THREE.Vector3(0.64, 0.7, 0.3), new THREE.Vector3(0.45, 2.25, zBack + 0.1), this._plasterIn, this._whitewash, new THREE.Vector3(0, 0, -1));

    // Bedroom real cutout window frame, sill, mullions & transparent pane
    this.batchBox(new THREE.Vector3(0.74, 0.06, 0.38), new THREE.Vector3(0.45, 1.28, zBack + 0.09), this._stoneIn, 2);
    this.batchBox(new THREE.Vector3(0.74, 0.06, 0.38), new THREE.Vector3(0.45, 1.92, zBack + 0.09), this._stone, 1);
    this.batchBox(new THREE.Vector3(0.035, 0.6, 0.05), new THREE.Vector3(0.45, 1.6, zBack + 0.08), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(0.62, 0.035, 0.05), new THREE.Vector3(0.45, 1.6, zBack + 0.08), this._darkWoodIn, 2);
    const bedPane = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.58), this.windowPaneMat);
    bedPane.position.set(0.45, 1.6, zBack + 0.08);
    bedPane.castShadow = false;
    this.group.add(bedPane);
    const bedWinXf = this.group.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0.45, 1.6, zBack + 0.08));
    this.collision.addBox(new THREE.Vector3(0.66, 0.62, 0.25), new THREE.Vector3(0, 0, 0), bedWinXf, false);

    this.solid(new THREE.Vector3(2.6, 0.3, 3.4), new THREE.Vector3(0, Lighthouse.FLOOR_Y - 0.156, -4.48), this._woodIn);
    this.batchBox(new THREE.Vector3(2.58, 0.1, 3.36), new THREE.Vector3(0, 2.46, -4.55), this._darkWoodIn, 2);
    const tilt = -Math.atan(0.5 / 3.6);
    this.batchBox(new THREE.Vector3(3.5, 0.16, 3.75), new THREE.Vector3(0, 2.9, -4.75), this._darkWood, 1, new THREE.Matrix4().makeRotationX(tilt));
    for (const z of [-3.6, -4.6, -5.6]) {
      this.batchBox(new THREE.Vector3(2.56, 0.14, 0.14), new THREE.Vector3(0, 2.34, z), this._darkWoodIn, 2);
    }

    // Bedroom oak wainscoting paneling, dado rails & corner timber posts
    for (const sx of [-1.27, 1.27]) {
      this.batchBox(new THREE.Vector3(0.05, 0.88, 3.22), new THREE.Vector3(sx, 0.47, -4.45), this._darkWoodIn, 2);
      this.batchBox(new THREE.Vector3(0.08, 0.06, 3.24), new THREE.Vector3(sx, 0.93, -4.45), this._darkWoodIn, 2);
    }
    this.batchBox(new THREE.Vector3(1.42, 0.88, 0.05), new THREE.Vector3(-0.58, 0.47, zBack + 0.27), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(1.42, 0.06, 0.08), new THREE.Vector3(-0.58, 0.93, zBack + 0.27), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(0.55, 0.88, 0.05), new THREE.Vector3(1.04, 0.47, zBack + 0.27), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(0.55, 0.06, 0.08), new THREE.Vector3(1.04, 0.93, zBack + 0.27), this._darkWoodIn, 2);
    for (const cx of [-1.24, 1.24]) {
      for (const cz of [-2.88, -6.02]) {
        this.batchBox(new THREE.Vector3(0.11, 2.45, 0.11), new THREE.Vector3(cx, 1.25, cz), this._darkWoodIn, 2);
      }
    }

    // Bedstead frame, four corner bedposts, mattress & blanket
    this.solid(new THREE.Vector3(0.9, 0.42, 1.95), new THREE.Vector3(-0.83, 0.242, -5.0), this._darkWoodIn);
    this.keepOff(-0.83, -5.0, 0.9, 1.95);
    for (const [bx, bz] of [[-1.25, -4.05], [-0.41, -4.05], [-1.25, -5.97], [-0.41, -5.97]]) {
      this.batchBox(new THREE.Vector3(0.075, 0.72, 0.075), new THREE.Vector3(bx, 0.39, bz), this._darkWoodIn, 2);
    }
    this.batchBox(new THREE.Vector3(0.82, 0.14, 1.85), new THREE.Vector3(-0.83, 0.525, -5.0), this._sackIn, 2);
    this.batchBox(new THREE.Vector3(0.84, 0.06, 1.1), new THREE.Vector3(-0.83, 0.62, -4.6), this._plasterIn, 2);
    this.batchBox(new THREE.Vector3(0.6, 0.12, 0.35), new THREE.Vector3(-0.83, 0.66, -5.75), this._plasterIn, 2);
    this.batchBox(new THREE.Vector3(0.95, 0.8, 0.08), new THREE.Vector3(-0.83, 0.62, -5.99), this._darkWoodIn, 2);

    // Framed maritime sketch on left plaster wall above the bunk
    this.batchBox(new THREE.Vector3(0.04, 0.46, 0.62), new THREE.Vector3(-1.28, 1.56, -4.85), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(0.046, 0.38, 0.54), new THREE.Vector3(-1.275, 1.56, -4.85), this._plasterIn, 2);

    // Cast-iron stove with slate hearth slab, firebox latch & flue collar
    this.batchBox(new THREE.Vector3(0.84, 0.04, 0.82), new THREE.Vector3(0.88, Lighthouse.FLOOR_Y + 0.02, -5.68), this._flagsIn, 2);
    this.solid(new THREE.Vector3(0.6, 0.7, 0.55), new THREE.Vector3(0.9, 0.382, -5.75), this._ironIn);
    this.batchBox(new THREE.Vector3(0.32, 0.28, 0.04), new THREE.Vector3(0.9, 0.45, -5.46), this._ironIn, 2);
    this.batchBox(new THREE.Vector3(0.14, 1.8, 0.14), new THREE.Vector3(0.9, 1.62, -5.9), this._ironIn, 2);
    this.batchBox(new THREE.Vector3(0.24, 0.06, 0.24), new THREE.Vector3(0.9, 2.38, -5.9), this._ironIn, 2);

    // Coal scuttle & iron poker beside cast-iron stove
    this.batchBox(new THREE.Vector3(0.24, 0.28, 0.24), new THREE.Vector3(0.46, Lighthouse.FLOOR_Y + 0.14, -5.78), this._ironIn, 2);
    this.batchBox(new THREE.Vector3(0.03, 0.54, 0.03), new THREE.Vector3(0.58, Lighthouse.FLOOR_Y + 0.28, -5.92), this._ironIn, 2);

    // Braided wool rug & brass-strapped sea chest at foot of bunk
    this.batchBox(new THREE.Vector3(0.95, 0.014, 1.45), new THREE.Vector3(0.08, Lighthouse.FLOOR_Y + 0.008, -4.65), this._sackIn, 2);
    this.solid(new THREE.Vector3(0.76, 0.36, 0.42), new THREE.Vector3(-0.83, Lighthouse.FLOOR_Y + 0.182, -3.68), this._darkWoodIn);
    this.keepOff(-0.83, -3.68, 0.76, 0.42);
    this.batchBox(new THREE.Vector3(0.78, 0.04, 0.44), new THREE.Vector3(-0.83, Lighthouse.FLOOR_Y + 0.35, -3.68), this._ironIn, 2);

    // Oak bedside washstand with ceramic bowl, water pitcher & candlestick
    this.solid(new THREE.Vector3(0.42, 0.68, 0.42), new THREE.Vector3(-0.18, Lighthouse.FLOOR_Y + 0.34, -5.85), this._darkWoodIn);
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.09, 0.08, 12), this._plasterIn);
    basin.position.set(-0.22, Lighthouse.FLOOR_Y + 0.72, -5.84);
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.025, 0.11, 8), this.brassMat);
    candle.position.set(-0.04, Lighthouse.FLOOR_Y + 0.735, -5.88);
    this.group.add(basin, candle);

    this.solid(new THREE.Vector3(0.75, 0.05, 0.6), new THREE.Vector3(0.85, 0.75, -4.2), this._woodIn);
    for (const dx of [-0.32, 0.32]) {
      for (const dz of [-0.25, 0.25]) {
        this.batchBox(new THREE.Vector3(0.05, 0.71, 0.05), new THREE.Vector3(0.85 + dx, 0.385, -4.2 + dz), this._darkWoodIn, 2);
      }
    }
    this.solid(new THREE.Vector3(0.4, 0.05, 0.4), new THREE.Vector3(0.6, 0.46, -4.75), this._darkWoodIn);
    this.keepOff(0.6, -4.75, 0.4, 0.4);
    for (const dx of [-0.16, 0.16]) {
      for (const dz of [-0.16, 0.16]) {
        this.batchBox(new THREE.Vector3(0.045, 0.41, 0.045), new THREE.Vector3(0.6 + dx, 0.235, -4.75 + dz), this._darkWoodIn, 2);
      }
    }
    this.batchBox(new THREE.Vector3(0.32, 0.035, 0.035), new THREE.Vector3(0.6, 0.16, -4.91), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(0.035, 0.035, 0.32), new THREE.Vector3(0.44, 0.16, -4.75), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(0.035, 0.035, 0.32), new THREE.Vector3(0.76, 0.16, -4.75), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(0.4, 0.5, 0.05), new THREE.Vector3(0.6, 0.73, -4.95), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(0.25, 0.05, 1.2), new THREE.Vector3(1.17, 1.55, -4.4), this._woodIn, 2);
    this.batchBox(new THREE.Vector3(0.05, 0.14, 0.05), new THREE.Vector3(1.19, 1.46, -3.95), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(0.05, 0.14, 0.05), new THREE.Vector3(1.19, 1.46, -4.85), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(0.12, 0.2, 0.12), new THREE.Vector3(1.17, 1.68, -4.0), this._ironIn, 2);
    this.batchBox(new THREE.Vector3(0.1, 0.26, 0.18), new THREE.Vector3(1.17, 1.71, -4.5), this._sackIn, 2);

    // Real exterior overcast sky SpotLight shining through the cutout bedroom window
    this.quoins(-1.645, -6.445, -1, -1, 2.5);
    this.quoins(1.645, -6.445, 1, -1, 2.5);
    const winSpot = new THREE.SpotLight(0xd5dee8, 9.8, 9.2, 0.92, 0.6, 1.15);
    winSpot.position.set(0.45, 1.72, zBack - 0.35);
    const winTarget = new THREE.Object3D();
    winTarget.position.set(-0.25, 0.28, -4.45);
    this.group.add(winTarget);
    winSpot.target = winTarget;
    winSpot.castShadow = true;
    winSpot.shadow.mapSize.set(512, 512);
    winSpot.shadow.camera.near = 0.25;
    winSpot.shadow.camera.far = 8.5;
    winSpot.shadow.bias = -0.0006;
    winSpot.shadow.normalBias = 0.01;
    winSpot.shadow.autoUpdate = false;
    winSpot.shadow.needsUpdate = true;
    this.group.add(winSpot);
    this.windowSpotLights.push({ light: winSpot, baseIntensity: 9.8 });
  }

  /** Furniture is walked round. Nothing is drawn for this, and nothing is hidden by it. */
  private keepOff(x: number, z: number, w: number, d: number): void {
    this.collision.addBox(new THREE.Vector3(w, 1.9, d), new THREE.Vector3(x, Lighthouse.FLOOR_Y + 0.95, z), this.group.matrixWorld, false);
  }

  private buildShed(): void {
    const wh = 3.8;
    const wy = 2.8 - wh / 2;
    this.skinWall(new THREE.Vector3(2.85, wh, 0.4), new THREE.Vector3(4.675, wy, 1.75), this._stoneIn, this._whitewash, new THREE.Vector3(0, 0, 1));
    this.skinWall(new THREE.Vector3(3.4, wh, 0.4), new THREE.Vector3(4.4, wy, -6.4), this._stoneIn, this._whitewash, new THREE.Vector3(0, 0, -1));
    this.skinWall(new THREE.Vector3(0.4, wh, 3.55), new THREE.Vector3(2.5, wy, -4.425), this._stoneIn, this._whitewash, new THREE.Vector3(-1, 0, 0));

    // East shed wall split cleanly around real cutout window: z in [-1.58, -0.82], y in [1.56, 2.12]
    this.skinWall(new THREE.Vector3(0.4, wh, 2.77), new THREE.Vector3(6.3, wy, 0.565), this._stoneIn, this._whitewash, new THREE.Vector3(1, 0, 0));
    this.skinWall(new THREE.Vector3(0.4, wh, 5.02), new THREE.Vector3(6.3, wy, -4.09), this._stoneIn, this._whitewash, new THREE.Vector3(1, 0, 0));
    this.skinWall(new THREE.Vector3(0.4, 2.56, 0.76), new THREE.Vector3(6.3, 0.28, -1.2), this._stoneIn, this._whitewash, new THREE.Vector3(1, 0, 0));
    this.skinWall(new THREE.Vector3(0.4, 0.68, 0.76), new THREE.Vector3(6.3, 2.46, -1.2), this._stoneIn, this._whitewash, new THREE.Vector3(1, 0, 0));

    // Shed real cutout window sill, mullions & transparent pane
    this.batchBox(new THREE.Vector3(0.48, 0.06, 0.84), new THREE.Vector3(6.31, 1.54, -1.2), this._stoneIn, 2);
    this.batchBox(new THREE.Vector3(0.48, 0.06, 0.84), new THREE.Vector3(6.31, 2.14, -1.2), this._stone, 1);
    this.batchBox(new THREE.Vector3(0.05, 0.56, 0.035), new THREE.Vector3(6.31, 1.84, -1.2), this._darkWoodIn, 2);
    this.batchBox(new THREE.Vector3(0.05, 0.035, 0.74), new THREE.Vector3(6.31, 1.84, -1.2), this._darkWoodIn, 2);
    const shedPane = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.54), this.windowPaneMat);
    shedPane.position.set(6.31, 1.84, -1.2);
    shedPane.rotation.y = Math.PI / 2;
    shedPane.castShadow = false;
    this.group.add(shedPane);
    const shedWinXf = this.group.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(6.31, 1.84, -1.2));
    this.collision.addBox(new THREE.Vector3(0.25, 0.58, 0.78), new THREE.Vector3(0, 0, 0), shedWinXf, false);

    this.quoins(6.545, 1.995, 1, 1, 2.75);
    this.quoins(6.545, -6.645, 1, -1, 2.75);
    this.quoins(2.255, -6.645, -1, -1, 2.75);

    // Real sky light entering through shed window
    const shedSpot = new THREE.SpotLight(0xd5dee8, 8.8, 8.6, 0.92, 0.6, 1.15);
    shedSpot.position.set(6.85, 2.02, -1.2);
    const shedTarget = new THREE.Object3D();
    shedTarget.position.set(4.35, 0.25, -1.35);
    this.group.add(shedTarget);
    shedSpot.target = shedTarget;
    shedSpot.castShadow = true;
    shedSpot.shadow.mapSize.set(512, 512);
    shedSpot.shadow.camera.near = 0.25;
    shedSpot.shadow.camera.far = 8.2;
    shedSpot.shadow.bias = -0.0006;
    shedSpot.shadow.normalBias = 0.01;
    shedSpot.shadow.autoUpdate = false;
    shedSpot.shadow.needsUpdate = true;
    this.group.add(shedSpot);
    this.windowSpotLights.push({ light: shedSpot, baseIntensity: 8.8 });

    const tilt = -Math.atan(0.45 / 3.9);
    this.batchBox(new THREE.Vector3(4.1, 0.16, 9.0), new THREE.Vector3(4.75, 3.22, -2.33), this._darkWood, 1, new THREE.Matrix4().makeRotationZ(-tilt));
    this.batchBox(new THREE.Vector3(3.36, 0.1, 7.72), new THREE.Vector3(4.42, 2.82, -2.33), this._darkWoodIn, 2);
    // Shed exposed roof rafters & wall knee braces
    for (const rz of [0.8, -0.8, -2.4, -4.0, -5.5]) {
      this.batchBox(new THREE.Vector3(3.34, 0.16, 0.14), new THREE.Vector3(4.42, 2.7, rz), this._darkWoodIn, 2);
      this.batchBox(new THREE.Vector3(0.14, 0.26, 0.14), new THREE.Vector3(6.0, 2.52, rz), this._darkWoodIn, 2);
    }

    const fy = Lighthouse.FLOOR_Y - 0.156;
    this.solid(new THREE.Vector3(3.34, 0.3, 2.15), new THREE.Vector3(4.43, fy, 0.475), this._flagsIn);
    this.solid(new THREE.Vector3(3.34, 0.3, 1.8), new THREE.Vector3(4.43, fy, -5.3), this._flagsIn);
    this.solid(new THREE.Vector3(0.99, 0.3, 3.8), new THREE.Vector3(3.255, fy, -2.5), this._flagsIn);
    this.solid(new THREE.Vector3(1.24, 0.3, 3.8), new THREE.Vector3(5.48, fy, -2.5), this._flagsIn);

    this.solid(new THREE.Vector3(1.22, 0.896, 7.7), new THREE.Vector3(5.475, Lighthouse.FLOOR_Y + 0.452, -2.325), this._stoneIn);
    this.solid(new THREE.Vector3(1.08, 0.896, 0.93), new THREE.Vector3(4.3, Lighthouse.FLOOR_Y + 0.452, 1.075), this._stoneIn);
    this.solid(new THREE.Vector3(1.02, 0.896, 3.16), new THREE.Vector3(3.23, Lighthouse.FLOOR_Y + 0.452, -4.58), this._stoneIn);
    this.solid(new THREE.Vector3(1.08, 0.896, 1.76), new THREE.Vector3(4.3, Lighthouse.FLOOR_Y + 0.452, -5.3), this._stoneIn);

    const canGeom = new THREE.CylinderGeometry(0.17, 0.17, 0.5, 12);
    const canCapGeom = new THREE.CylinderGeometry(0.04, 0.04, 0.06, 8);
    for (let i = 0; i < 9; i++) {
      const z = 1.0 - i * 0.85;
      const cx = 5.35 + (i % 2) * 0.35;
      this.batch(canGeom, new THREE.Matrix4().makeTranslation(cx, Lighthouse.FLOOR_Y + 1.155, z), this._ironIn, 2);
      this.batch(canCapGeom, new THREE.Matrix4().makeTranslation(cx, Lighthouse.FLOOR_Y + 1.43, z), this.brassMat, 2);
      this.batchBox(new THREE.Vector3(0.38, 0.04, 0.1), new THREE.Vector3(cx, Lighthouse.FLOOR_Y + 0.91, z), this._darkWoodIn, 2);
    }
    canGeom.dispose();
    canCapGeom.dispose();

    const top = new THREE.Vector3(Lighthouse.SHED_STAIR_X, Lighthouse.FLOOR_Y, Lighthouse.SHED_STAIR_TOP_Z);
    const bot = new THREE.Vector3(Lighthouse.SHED_STAIR_X, Lighthouse.STORE_FLOOR_Y, Lighthouse.SHED_STAIR_BOTTOM_Z);
    const n = 18;
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) / n;
      const y = top.y + (bot.y - top.y) * ((k + 1) / n) + ((top.y - bot.y) / n) * 0.75;
      const z = top.z + (bot.z - top.z) * s;
      this.batchBox(new THREE.Vector3(Lighthouse.SHED_STAIR_W - 0.01, 0.12, (top.z - bot.z) / n + 0.04), new THREE.Vector3(Lighthouse.SHED_STAIR_X, y - 0.06, z), this._woodIn, 2);
    }
    // Sloped oak handrail descending along the cellar stone stairwell
    this.rod(
      top.clone().add(new THREE.Vector3(-0.48, 0.92, 0.0)),
      bot.clone().add(new THREE.Vector3(-0.48, 0.92, 0.0)),
      0.045,
      2,
      this._darkWoodIn,
    );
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
      this._stoneIn,
    );
    this.solid(
      new THREE.Vector3(0.3, wallH, wz1 - wz0),
      new THREE.Vector3(Lighthouse.SHED_STAIR_X + Lighthouse.SHED_STAIR_W / 2 + 0.15, wallY, (wz0 + wz1) / 2),
      this._stoneIn,
    );
    this.solid(new THREE.Vector3(Lighthouse.SHED_STAIR_W + 0.6, wallH, 0.3), new THREE.Vector3(Lighthouse.SHED_STAIR_X, wallY, wz1 + 0.15), this._stoneIn);
    this.solid(
      new THREE.Vector3(Lighthouse.SHED_STAIR_W + 0.6, 0.3, wz1 - wz0 - 0.02),
      new THREE.Vector3(Lighthouse.SHED_STAIR_X, Lighthouse.STORE_FLOOR_Y - 0.152, (wz0 + wz1) / 2),
      this._flagsIn,
    );
  }

  private buildGroundFloorProps(): void {
    // Under the stair, out of the way of every door
    const bp = Lighthouse.p(-118, 2.36, 0);
    const barrel = new THREE.CylinderGeometry(0.3, 0.3, 0.85, 12);
    this.batch(barrel, new THREE.Matrix4().makeTranslation(bp.x, bp.y + 0.455, bp.z), this._darkWoodIn, 2);
    barrel.dispose();
    const hoop = new THREE.CylinderGeometry(0.312, 0.312, 0.045, 12);
    for (const hy of [0.16, 0.45, 0.74]) {
      this.batch(hoop, new THREE.Matrix4().makeTranslation(bp.x, bp.y + hy, bp.z), this._ironIn, 2);
    }
    hoop.dispose();
    const bXf = this.group.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(bp.x, bp.y + 0.455, bp.z));
    this.collision.addBox(new THREE.Vector3(0.6, 0.9, 0.6), new THREE.Vector3(0, 0, 0), bXf);

    const cp = Lighthouse.p(112, 2.15, 0);
    this.solid(new THREE.Vector3(0.6, 0.5, 0.5), cp.clone().add(new THREE.Vector3(0, 0.282, 0)), this._woodIn, new THREE.Matrix4().makeRotationY(degToRad(112)));
    this.solid(new THREE.Vector3(0.45, 0.4, 0.4), cp.clone().add(new THREE.Vector3(0, 0.735, 0)), this._darkWoodIn, new THREE.Matrix4().makeRotationY(degToRad(122)));

    const rp = Lighthouse.p(138, 1.52, 0);
    const torus = new THREE.TorusGeometry(0.28, 0.1, 6, 12);
    const rx = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    this.batch(torus, new THREE.Matrix4().makeTranslation(rp.x, rp.y + 0.13, rp.z).multiply(rx), this._sackIn, 2);
    this.batch(torus, new THREE.Matrix4().makeTranslation(rp.x, rp.y + 0.29, rp.z).multiply(rx), this._sackIn, 2);
    torus.dispose();

    // Wall coat rack & peg rail with hanging oilskin greatcoat & sou'wester hat (+28 deg, clear of the front door's swing)
    const pegIn = MeshBuilder.radial(28).negate();
    const pegBasis = basisLookingAt(pegIn);
    this.batchBox(new THREE.Vector3(0.62, 0.08, 0.04), Lighthouse.p(28, Lighthouse.R_IN - 0.025, 1.58), this._darkWoodIn, 2, pegBasis);
    for (const angOff of [-4, 0, 4]) {
      this.batchBox(new THREE.Vector3(0.03, 0.05, 0.08), Lighthouse.p(28 + angOff, Lighthouse.R_IN - 0.06, 1.58), this._ironIn, 2, pegBasis);
    }
    this.batchBox(new THREE.Vector3(0.32, 0.76, 0.1), Lighthouse.p(25, Lighthouse.R_IN - 0.09, 1.15), this._sackIn, 2, pegBasis);
    this.batchBox(new THREE.Vector3(0.24, 0.09, 0.24), Lighthouse.p(32, Lighthouse.R_IN - 0.11, 1.65), this._darkWoodIn, 2, pegBasis);

    // Framed harbour chart on east lobby wall (+47 deg) & brass speaking tube beside stair door (+74 deg)
    const chartIn = MeshBuilder.radial(47).negate();
    const chartBasis = basisLookingAt(chartIn);
    this.batchBox(new THREE.Vector3(0.58, 0.44, 0.04), Lighthouse.p(47, Lighthouse.R_IN - 0.025, 1.56), this._darkWoodIn, 2, chartBasis);
    this.batchBox(new THREE.Vector3(0.5, 0.36, 0.046), Lighthouse.p(47, Lighthouse.R_IN - 0.028, 1.56), this._plasterIn, 2, chartBasis);
    const tubePos = Lighthouse.p(74, Lighthouse.R_IN - 0.06, 1.48);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.2, 8), this.brassMat);
    tube.position.set(tubePos.x, 1.25, tubePos.z);
    const tubeHorn = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.12, 10), this.brassMat);
    tubeHorn.position.set(tubePos.x, 1.85, tubePos.z);
    this.group.add(tube, tubeHorn);

    // Woven hearth rug in central flagstones (keeps center walkways clean and warm)
    this.batchBox(new THREE.Vector3(1.55, 0.012, 2.05), new THREE.Vector3(0.05, Lighthouse.FLOOR_Y + 0.008, -0.25), this._sackIn, 2);

    // Tall oak logbook & Admiralty archive bookcase along southeast wall (+136 deg, clear of spiral stair sweep & doorways)
    const bookAng = 136;
    const bookIn = MeshBuilder.radial(bookAng).negate();
    const bookBasis = basisLookingAt(bookIn);
    const bookPos = Lighthouse.p(bookAng, Lighthouse.R_IN - 0.32, Lighthouse.FLOOR_Y);
    this.solid(new THREE.Vector3(0.88, 1.78, 0.34), bookPos.clone().add(new THREE.Vector3(0, 0.892, 0)), this._darkWoodIn, bookBasis);
    for (const sy of [0.35, 0.78, 1.22, 1.62]) {
      const shelfPos = Lighthouse.p(bookAng, Lighthouse.R_IN - 0.35, Lighthouse.FLOOR_Y + sy);
      this.batchBox(new THREE.Vector3(0.8, 0.04, 0.3), shelfPos, this._woodIn, 2, bookBasis);
      for (let bi = -3; bi <= 3; bi++) {
        const bPos = shelfPos.clone().add(new THREE.Vector3(0, 0.11, 0)).addScaledVector(
          new THREE.Vector3(-bookIn.z, 0, bookIn.x),
          bi * 0.095,
        );
        const bH = 0.17 + ((Math.abs(bi) * 3 + Math.round(sy * 10)) % 3) * 0.03;
        this.batchBox(new THREE.Vector3(0.065, bH, 0.18), bPos, bi % 2 === 0 ? this._sackIn : this._ironIn, 2, bookBasis);
      }
    }
  }

  private buildGroundRoutineProps(): void {
    // 1. Entrance Oak Table: Standing Orders Broadsheet + Manual Unlit Warm Oil Lantern
    const ordersGroup = new THREE.Group();
    ordersGroup.position.set(Lighthouse.ORDERS_DESK_POS.x, Lighthouse.FLOOR_Y, Lighthouse.ORDERS_DESK_POS.z);
    ordersGroup.rotation.y = Lighthouse.ORDERS_DESK_YAW;

    const addOrdersBox = (
      size: [number, number, number],
      pos: [number, number, number],
      mat: THREE.Material,
      rotY = 0,
      rotX = 0,
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
      m.position.set(pos[0], pos[1], pos[2]);
      m.rotation.set(rotX, rotY, 0);
      m.castShadow = true;
      m.receiveShadow = true;
      ordersGroup.add(m);
    };
    addOrdersBox([0.92, 0.06, 0.64], [0, 0.75, 0], this._woodIn);
    for (const [lx, lz] of [[-0.39, -0.25], [0.39, -0.25], [-0.39, 0.25], [0.39, 0.25]]) {
      addOrdersBox([0.055, 0.72, 0.055], [lx, 0.362, lz], this._darkWoodIn);
    }

    // Large official broadsheet work document on the left/center side of the entrance table
    const sheetMat = new THREE.MeshStandardMaterial({
      map: this.makeOrdersSheetTexture(),
      roughness: 0.9,
      metalness: 0.0,
    });
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.012, 0.42), sheetMat);
    sheet.position.set(-0.14, 0.788, 0.02);
    sheet.rotation.y = 0.06;
    sheet.castShadow = true;
    sheet.receiveShadow = true;
    ordersGroup.add(sheet);

    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.53, 10), this._plasterIn);
    roll.rotation.z = Math.PI / 2;
    roll.rotation.y = 0.06;
    roll.position.set(-0.15, 0.798, -0.185);
    ordersGroup.add(roll);

    const weight = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.032, 12), this.brassMat);
    weight.position.set(0.08, 0.806, -0.12);
    weight.castShadow = true;
    ordersGroup.add(weight);

    // Antique Oil Lantern on the right edge of the entrance table (starts OFF; player lights it manually!)
    const lanternMount = new THREE.Group();
    lanternMount.position.set(0.3, 0.782, 0.08);
    ordersGroup.add(lanternMount);

    const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 0.05, 12), this.brassMat);
    lBase.position.y = 0.025;
    lBase.castShadow = true;
    this.tableLanternGlassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x28241e),
      emissive: new THREE.Color(0xff9b3d),
      emissiveIntensity: 0,
      roughness: 0.18,
      metalness: 0.1,
    });
    const lGlobe = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.14, 12), this.tableLanternGlassMat);
    lGlobe.position.y = 0.12;
    const lCap = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.078, 0.05, 12), this.brassMat);
    lCap.position.y = 0.215;
    const lRing = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 6, 12), this.brassMat);
    lRing.position.y = 0.255;
    lanternMount.add(lBase, lGlobe, lCap, lRing);

    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.16, 0.01), this._ironIn);
      strut.position.set(Math.cos(a) * 0.068, 0.12, Math.sin(a) * 0.068);
      lanternMount.add(strut);
    }

    // Keep PointLight permanently visible and toggle intensity only to prevent GLSL shader recompiles
    this.tableLanternLight = new THREE.PointLight(0xffa952, 0, 11.5, 1.25);
    this.tableLanternLight.position.set(0, 0.22, 0);
    this.tableLanternLight.visible = true;
    lanternMount.add(this.tableLanternLight);

    const lanternAnchor = new THREE.Object3D();
    lanternAnchor.position.set(0, 0.16, 0);
    lanternMount.add(lanternAnchor);

    this.group.add(ordersGroup);
    this.group.updateMatrixWorld(true);
    this.collision.addBox(new THREE.Vector3(0.92, 0.8, 0.64), new THREE.Vector3(0, 0.4, 0), ordersGroup.matrixWorld);

    this.collision.addInteractable({
      id: 'table_lantern',
      object3D: lanternAnchor,
      boxSize: new THREE.Vector3(0.42, 0.56, 0.42),
      getPrompt: () => (this.tableLanternLit ? 'Extinguish table lantern' : 'Light table lantern'),
      interact: () => this.toggleTableLantern(),
    });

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
    addDeskBox([0.82, 0.06, 0.5], [0, 0.75, 0], this._woodIn);
    for (const [lx, lz] of [[-0.34, -0.19], [0.34, -0.19], [-0.34, 0.19], [0.34, 0.19]]) {
      addDeskBox([0.055, 0.72, 0.055], [lx, 0.362, lz], this._darkWoodIn);
    }
    addDeskBox([0.36, 0.025, 0.25], [-0.12, 0.793, 0.02], this._darkWoodIn, 0.08);
    addDeskBox([0.16, 0.015, 0.22], [-0.21, 0.812, 0.02], this._plasterIn, 0.08);
    addDeskBox([0.16, 0.015, 0.22], [-0.03, 0.812, 0.02], this._plasterIn, 0.08);
    const inkwell = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 0.045, 10), this.brassMat);
    inkwell.position.set(0.18, 0.805, -0.1);
    deskGroup.add(inkwell);
    addDeskBox([0.2, 0.04, 0.15], [0.22, 0.8, 0.1], this._sackIn, -0.15);

    this.group.add(deskGroup);
    this.group.updateMatrixWorld(true);
    this.collision.addBox(new THREE.Vector3(0.82, 0.8, 0.5), new THREE.Vector3(0, 0.4, 0), deskGroup.matrixWorld);
  }

  private buildBarometer(): void {
    const pos = Lighthouse.BAROMETER_POS;
    const inward = MeshBuilder.radial(66).negate();
    const basis = basisLookingAt(inward);

    const baroGroup = new THREE.Group();
    baroGroup.position.copy(pos);
    baroGroup.quaternion.setFromRotationMatrix(basis);

    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.18, 0.03, 18), this._darkWoodIn);
    mount.rotation.x = Math.PI / 2;
    mount.position.z = -0.015;
    baroGroup.add(mount);

    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.145, 0.045, 18), this.brassMat);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.z = -0.045;
    baroGroup.add(bezel);

    const dial = new THREE.Mesh(
      new THREE.CircleGeometry(0.122, 20),
      new THREE.MeshStandardMaterial({ map: this.makeBarometerDialTexture(), roughness: 0.75 }),
    );
    dial.rotation.y = Math.PI;
    dial.position.z = -0.069;
    baroGroup.add(dial);

    this.barometerNeedle = new THREE.Group();
    this.barometerNeedle.position.z = -0.072;
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.112, 0.006), this._iron);
    hand.position.y = 0.036;
    this.barometerNeedle.add(hand);
    baroGroup.add(this.barometerNeedle);

    this.group.add(baroGroup);
  }

  public setBarometerPressure(mb: number): void {
    if (!this.barometerNeedle) return;
    // Map 960..1030 mb to -125..+125 deg on the dial
    const norm = Math.max(0, Math.min(1, (mb - 960) / 70));
    this.barometerNeedle.rotation.z = degToRad((norm - 0.5) * 240);
  }

  public toggleTableLantern(forceState?: boolean): void {
    this.tableLanternLit = forceState !== undefined ? forceState : !this.tableLanternLit;
    if (this.tableLanternLight) {
      this.tableLanternLight.intensity = this.tableLanternLit ? 7.8 : 0;
    }
    if (this.tableLanternGlassMat) {
      this.tableLanternGlassMat.emissiveIntensity = this.tableLanternLit ? 2.1 : 0.0;
      this.tableLanternGlassMat.color.setHex(this.tableLanternLit ? 0xffe4b8 : 0x28241e);
    }
    if (forceState === undefined) {
      void AudioEngine.play('rag', -10);
    }
  }

  /** Radius of the crank's grip about the middle of the clockwork's wheel. */
  public static readonly CRANK_R = 0.175;

  /** How far the works are wound, 0..1. */
  public setWound(k: number): void {
    this.wound = Math.max(0, Math.min(1, k));
    this.weight.position.y = 0.12 + 0.82 * this.wound;
  }

  /** How full the lamp's tank is; 1 is up to the mark. */
  public setOil(k: number): void {
    if (this.oilColumn) this.oilColumn.scale.y = Math.max(0.04, Math.min(1.1, k));
  }

  /** The great light, turned by hand. */
  /** Everything here that swings, turns or is dragged about. */
  public loose(): THREE.Object3D[] {
    const doors: Array<THREE.Object3D | undefined> = [this.entranceDoor, this.stairDoor, this.bedroomDoor, this.store.door].map((d) => d.group);
    return [...doors, ...this.below.loose(), this.chair, this.optic, this.clockworkWheel, this.gateLanternGroup, this.barometerNeedle].filter((o): o is THREE.Object3D => !!o);
  }

  public turnLens(rad: number): void {
    this.beamGroup.rotation.y -= rad;
    if (this.optic) this.optic.rotation.y -= rad;
  }

  /** Where the beam points, as an angle in the tower's own space; it shines both ways. */
  public beamAngle(): number {
    return this.beamGroup.rotation.y + Math.PI;
  }

  /** 0..1, how much of the beam is lying across a bedroom window just now. */
  public sweepLevel(): number {
    let k = 0;
    for (const w of this.windowSpotLights) {
      if (w.light.position.z > -3 || w.light.position.y > 4) continue;
      const az = Math.atan2(w.light.position.x, w.light.position.z);
      k = Math.max(k, Math.pow(Math.abs(Math.cos(this.beamGroup.rotation.y - az)), 26));
    }
    return k;
  }

  private buildChair(): void {
    const add = (size: [number, number, number], pos: [number, number, number]) => {
      const g = new THREE.BoxGeometry(...size);
      g.translate(...pos);
      return g;
    };
    const parts = [
      add([0.42, 0.05, 0.42], [0, 0.46, 0]),
      add([0.045, 0.46, 0.045], [-0.16, 0.23, -0.16]),
      add([0.045, 0.46, 0.045], [0.16, 0.23, -0.16]),
      add([0.045, 0.46, 0.045], [-0.16, 0.23, 0.16]),
      add([0.045, 0.46, 0.045], [0.16, 0.23, 0.16]),
      add([0.05, 0.5, 0.045], [-0.18, 0.72, -0.18]),
      add([0.05, 0.5, 0.045], [0.18, 0.72, -0.18]),
      add([0.36, 0.09, 0.035], [0, 0.9, -0.18]),
      add([0.36, 0.06, 0.03], [0, 0.72, -0.18]),
    ];
    const merged = BufferGeometryUtils.mergeGeometries(parts, false);
    for (const g of parts) g.dispose();
    const mesh = new THREE.Mesh(merged!, this._darkWoodIn);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.chair.add(mesh);
    this.group.add(this.chair);
    this.setChair('home');
    const offset = new THREE.Matrix4().makeTranslation(0, 0.3, 0);
    const xf = new THREE.Matrix4();
    this.collision.addDynamicBox({
      id: 'keeper_chair',
      halfExtents: new THREE.Vector3(0.21, 0.3, 0.21),
      enabled: () => this.chair.visible && Math.abs(this.chair.rotation.z) < 0.1,
      getMatrixWorld: () => {
        this.chair.updateWorldMatrix(true, false);
        return xf.multiplyMatrices(this.chair.matrixWorld, offset);
      },
    });
  }

  public setChair(where: 'home' | 'facing_bedroom' | 'middle' | 'fallen' | 'lamp_room'): void {
    const y = Lighthouse.FLOOR_Y;
    const c = this.chair;
    c.rotation.set(0, 0, 0);
    if (where === 'home') {
      c.position.set(-1.62, y, -1.62);
      c.rotation.y = degToRad(138); // tucked under the log desk
    } else if (where === 'facing_bedroom') {
      c.position.set(0.05, y, -0.75);
      c.rotation.y = Math.PI;
    } else if (where === 'middle') {
      c.position.set(0.1, y, 0.35);
      c.rotation.y = 0;
    } else if (where === 'lamp_room') {
      // At the elbow of whoever stands at the clockwork, turned to watch him work
      c.position.set(-0.24, Lighthouse.TOP_Y + 0.004, 1.36);
      c.rotation.y = degToRad(-65);
    } else {
      c.position.set(-0.35, y + 0.2, -0.55);
      c.rotation.set(0, degToRad(35), Math.PI / 2);
    }
  }

  private makeOrdersSheetTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ddd6c7';
      ctx.fillRect(0, 0, 256, 192);
      ctx.strokeStyle = '#3b3730';
      ctx.lineWidth = 3;
      ctx.strokeRect(8, 8, 240, 176);
      ctx.lineWidth = 1;
      ctx.strokeRect(13, 13, 230, 166);
      ctx.fillStyle = '#1b1916';
      ctx.fillRect(48, 24, 160, 8);
      ctx.fillStyle = '#4a453d';
      ctx.fillRect(74, 38, 108, 4);
      ctx.fillStyle = '#2d2a24';
      for (let y = 54; y < 164; y += 11) {
        const w = y % 33 === 0 ? 140 : 196;
        ctx.fillRect(26, y, w, 3);
      }
      ctx.beginPath();
      ctx.arc(212, 148, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#4a231c';
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private makeBarometerDialTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#e5ded0';
      ctx.beginPath();
      ctx.arc(128, 128, 124, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#25211b';
      ctx.fillStyle = '#25211b';
      const at = (deg: number) => ((deg - 90) * Math.PI) / 180;
      for (let i = 0; i <= 24; i++) {
        const a = at(-120 + i * 10);
        const r0 = i % 6 === 0 ? 96 : 104;
        ctx.lineWidth = i % 6 === 0 ? 5 : 2.5;
        ctx.beginPath();
        ctx.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
        ctx.lineTo(128 + Math.cos(a) * 116, 128 + Math.sin(a) * 116);
        ctx.stroke();
      }
      ctx.font = 'bold 20px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Set letter by letter round the dial, as engraved
      for (const [word, deg] of [['STORM', -97], ['RAIN', -47], ['CHANGE', 9], ['FAIR', 65], ['DRY', 107]] as const) {
        const widths = [...word].map((c) => ctx.measureText(c).width + 1.5);
        let x = -widths.reduce((n, w) => n + w, 0) / 2;
        [...word].forEach((c, i) => {
          const at = x + widths[i] / 2;
          x += widths[i];
          ctx.save();
          ctx.translate(128, 128);
          ctx.rotate((deg * Math.PI) / 180 + at / 84);
          ctx.fillText(c, 0, -84);
          ctx.restore();
        });
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  public get clockwork(): THREE.Object3D | undefined {
    return this.clockworkWheel;
  }

  public get clockRunning(): boolean {
    return this.clockworkSpinning;
  }

  public setClockworkSpinning(spinning: boolean): void {
    this.clockworkSpinning = spinning;
  }

  private makeRadialGlowTexture(alpha0: number, falloff = 2.4): THREE.DataTexture {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x / (size - 1) - 0.5) * 2;
        const dy = (y / (size - 1) - 0.5) * 2;
        const d = Math.min(1, Math.hypot(dx, dy));
        const a = Math.pow(1 - d, falloff) * alpha0;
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

    // What spills under the shaft and goes over the turf and the rocks once in a turn
    this.spotLight = new THREE.SpotLight(0xe6eff8, 6.0, 130.0, degToRad(24), 1.0, 0.35);
    this.spotLight.position.set(0, 0, 0);
    const target = new THREE.Object3D();
    target.position.set(0, -20, -50);
    this.beamGroup.add(target);
    this.spotLight.target = target;
    this.beamGroup.add(this.spotLight);

    this.opticLight = new THREE.PointLight(0xdfe8ee, 0, 11, 1.4);
    this.opticLight.position.set(0, Lighthouse.TOP_Y + 2.75, 0);
    this.group.add(this.opticLight);

    // Two shafts, one from each face of the lens. Bright where the eye looks along a thickness of lit mist, nothing at the rim.
    this.beamMat = new THREE.ShaderMaterial({
      uniforms: { uK: { value: 0 }, uTime: { value: 0 }, uFrom: { value: 3.1 } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying float vAlong;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vW;
        void main() {
          vAlong = -position.z;
          vN = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vV = -mv.xyz;
          vW = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uK;
        uniform float uTime;
        uniform float uFrom;
        varying float vAlong;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vW;
        float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float n3(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y),
            f.z);
        }
        void main() {
          float rim = abs(dot(normalize(vN), normalize(vV)));
          float body = pow(rim, 2.6);
          float along = smoothstep(uFrom, uFrom + 1.2, vAlong) * exp(-vAlong * 0.0125) * (1.0 - smoothstep(130.0, 178.0, vAlong));
          float mist = 0.72 + 0.5 * n3(vW * 0.16 + vec3(uTime * 0.35, 0.0, uTime * 0.2));
          float near = 0.35 * smoothstep(0.6, 5.0, length(vV)) + 0.65 * smoothstep(5.0, 40.0, length(vV));
          float v = body * along * mist * near * uK;
          gl_FragColor = vec4(vec3(0.86, 0.94, 1.0) * v, 1.0);
        }
      `,
    });
    this.beamGroup.add(this.beamVisuals);
    for (const back of [0, Math.PI]) {
      const cone = new THREE.CylinderGeometry(0.62, 7.4, 180, 28, 24, true);
      cone.rotateX(Math.PI / 2).translate(0, 0, -90);
      const shaft = new THREE.Mesh(cone, this.beamMat);
      shaft.rotation.y = back;
      shaft.frustumCulled = false;
      shaft.renderOrder = 8;
      this.beamVisuals.add(shaft);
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
    this.batchBox(new THREE.Vector3(0.05, 0.05, 0.3), gPos.clone().add(new THREE.Vector3(0, 0.15, -0.12)), this._iron, 1);

    this.gateLanternGroup.position.copy(gPos).add(new THREE.Vector3(0, 0.12, 0.04));

    this.gateMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.07, 0.2, 8),
      new THREE.MeshBasicMaterial({ color: 0xd9e2e8 }),
    );
    this.gateMesh.position.set(0, -0.12, 0);
    this.gateLanternGroup.add(this.gateMesh);

    this.gateCapMesh = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.08, 8), this._iron);
    this.gateCapMesh.position.set(0, -0.01, 0);
    this.gateLanternGroup.add(this.gateCapMesh);

    this.gateLight = new THREE.PointLight(0xffb066, 5.2, 12.5, 1.15);
    this.gateLight.position.set(0, -0.12, 0);
    this.gateLanternGroup.add(this.gateLight);

    this.group.add(this.gateLanternGroup);
  }

  private buildStore(): void {
    this.group.updateMatrixWorld(true);
    this.store = new StoreRoom(this.collision, this.group);
    this.below = new Below(this.collision, this.group);
  }

  /** Keeps a carried light on the same side of the walls as the eye that carries it. */
  public keepLightInside(eyeWorld: THREE.Vector3, light: THREE.PointLight): void {
    const at = this.group.worldToLocal(light.getWorldPosition(new THREE.Vector3()));
    drawBack(this.group.worldToLocal(eyeWorld.clone()), at);
    light.parent!.worldToLocal(this.group.localToWorld(at));
    light.position.copy(at);
    light.updateMatrixWorld(true);
  }

  public isUnderground(worldPos: THREE.Vector3): boolean {
    const p = this.group.worldToLocal(worldPos.clone());
    return isPointInUndergroundVault(p.x, p.y, p.z, Lighthouse.STORE_FLOOR_Y) || Below.contains(p);
  }

  public isIndoors(worldPos: THREE.Vector3): boolean {
    if (this.isUnderground(worldPos)) return true;
    const p = this.group.worldToLocal(worldPos.clone());
    if (p.y > Lighthouse.TOP_Y - 0.5) return p.y < Lighthouse.TOP_Y + 3 && Math.hypot(p.x, p.z) < Lighthouse.LANTERN_R;
    if (p.y < -0.5) return false;
    if (Math.hypot(p.x, p.z) < Lighthouse.R_IN + 0.5) return true;
    return (
      (Math.abs(p.x) < 1.45 && p.z < -2.6 && p.z > -6.2) ||
      (p.x > 2.55 && p.x < 6.25 && p.z < 1.65 && p.z > -6.3)
    );
  }

  public lanternWorld(): THREE.Vector3 {
    // The tower itself never moves, and its children are seen to when it is drawn
    this.group.updateWorldMatrix(true, false);
    return new THREE.Vector3(0, Lighthouse.LANTERN_Y, 0).applyMatrix4(this.group.matrixWorld);
  }

  /** Lights or kills the great lamp. The clockwork is wound separately; an unwound beam stands still. */
  public setLamp(on: boolean, seconds = 0): void {
    this.lampLit = on;
    this.lampRate = seconds > 0 ? 1 / seconds : 0;
    if (!this.lampRate) this.lampLevel = on ? 1 : 0;
    else if (on) this.lampLevel = Math.max(this.lampLevel, 0.04);
    this.refreshLamp();
  }

  /** `strength` is how much dark there is for the beam to cut: 0 at noon, 1 at midnight. */
  public setDarkness(strength: number): void {
    this.beamStrength = strength;
    this.sweepStrength = strength;
    this.refreshLamp();
    this.refreshSconces();
  }

  private buried = false;
  /** The beam's light casts no shadow, so while he is under the ground it has to be told not to reach him. */
  public setBuried(on: boolean): void {
    if (on === this.buried) return;
    this.buried = on;
    this.refreshLamp();
  }

  // Lights stay visible and only change intensity, so shaders never recompile mid-game.
  private refreshLamp(): void {
    const v = this.lampLevel;
    const on = v > 0;
    const k = (0.25 + 0.75 * this.beamStrength) * v * v;
    this.beamVisuals.visible = on;
    this.beamMat.uniforms.uK.value = 0.95 * k;
    this.spotLight.intensity = this.buried ? 0 : 6.5 * k;
    this.opticLight.intensity = 2.3 * v;
    this.flameCore.visible = on;
    this.flameCore.scale.set(0.35 + 0.65 * v, 0.2 + 0.8 * v, 0.35 + 0.65 * v);
    (this.haloMesh.material as THREE.SpriteMaterial).opacity = k;
    this.refreshHalo();
    this.glassMat.color.setHex(0x45454a).lerp(LIT_GLASS, v);
    this.glassMat.emissive.setHex(0xe9f1f6).multiplyScalar(v);
    this.glassMat.emissiveIntensity = 0.3;
    this.glassMat.opacity = 0.72 - 0.26 * v;
    this.glazingMat.emissive.setHex(0x9aa3ab).multiplyScalar(v);
    this.glazingMat.emissiveIntensity = 0.06;
    this.glazingMat.opacity = 0.3 + 0.04 * v;
  }

  /** The glare belongs to whoever is outside looking up; from inside the room it would only be white. */
  private refreshHalo(): void {
    const show = this.lampLevel > 0 && !this.viewerInLanternRoom;
    this.haloMesh.visible = show;
    this.glowBelowMesh.visible = show;
  }

  /** Points `dir` along the beam and says how strongly it lies on the sea. */
  public beamOnTheWater(dir: THREE.Vector2): number {
    const a = this.beamGroup.rotation.y + this.yawRad;
    dir.set(-Math.sin(a), -Math.cos(a));
    return this.lampLevel * this.lampLevel * this.beamStrength;
  }

  public setViewer(eye: THREE.Vector3): void {
    const l = this.group.worldToLocal(this.viewerScratch.copy(eye));
    // Looked at from outside, the lamp flares as the beam comes round to the one who is looking
    const turn = Math.atan2(-l.x, -l.z) - this.beamGroup.rotation.y;
    const flash = Math.pow(Math.abs(Math.cos(turn)), 60);
    const wide = 9 + 30 * flash * this.beamStrength;
    this.haloMesh.scale.set(wide, wide, 1);
    const inside = l.y > Lighthouse.TOP_Y - 1.2 && Math.hypot(l.x, l.z) < Lighthouse.RAIL_R + 0.8;
    if (this.sconceSpots.length === 3 && this.sconceLights.length === 2) {
      // Which of the outer two is lit changes only while he stands between them, where a turn of stone hides both
      if (l.y > 7.2) this.sconceLights[0].position.copy(this.sconceSpots[2]);
      else if (l.y < 6.2) this.sconceLights[0].position.copy(this.sconceSpots[0]);
    }
    if (inside === this.viewerInLanternRoom) return;
    this.viewerInLanternRoom = inside;
    this.refreshHalo();
  }

  /** 1 as they should be; less when something is wrong with them. Whether they burn at all is a matter of the hour. */
  public setSconces(level: number): void {
    this.sconceLevel = level;
    this.refreshSconces();
  }

  private refreshSconces(): void {
    const v = this.sconceLevel * THREE.MathUtils.smoothstep(this.beamStrength, 0.4, 0.75);
    // Two lights for three lamps: the upper one serves whichever lamp is nearer to him
    for (const l of this.sconceLights) l.intensity = 3.4 * v;
    this.sconceGlass.color.setHex(0x2a2c2e).lerp(FLAME_GLASS, v);
    for (const h of this.sconceHalos) h.visible = v > 0.02;
    if (this.sconceHalos[0]) this.sconceHalos[0].material.opacity = 0.5 * v;
  }

  public setPorch(on: boolean): void {
    // Keep PointLight visible=true and modulate intensity so GLSL programs never recompile
    this.gateMesh.visible = on;
    if (this.gateCapMesh) this.gateCapMesh.visible = on;
    this.gateLight.intensity = on ? 5.2 : 0;
  }

  private windowScale = 1;

  public setWindowAtmosphere(scale: number, horizonColor: THREE.Color): void {
    this.windowScale = scale;
    for (const w of this.windowSpotLights) {
      w.light.color.copy(horizonColor).lerp(new THREE.Color(0xffffff), 0.35);
      w.light.intensity = w.baseIntensity * scale;
    }
    (this.windowPaneMat.uniforms.uSkyTint.value as THREE.Color).copy(horizonColor);
  }

  public markWindowShadowsDirty(frames = 2): void {
    this.windowShadowDirtyFrames = Math.max(this.windowShadowDirtyFrames, frames);
  }

  public applyShadows(level: number): void {
    for (const w of this.windowSpotLights) {
      w.light.castShadow = level >= 1;
      w.light.shadow.autoUpdate = false;
      w.light.shadow.needsUpdate = true;
    }
    this.markWindowShadowsDirty(2);
  }

  private gustWait = 12;
  private swinging = false;
  private frame = 0;

  /** While a leaf swings, only the window nearest to it is drawn again, every other frame; the rest when it is still. */
  private shadowOf(door: DoorController): void {
    if (this.frame % 2) return;
    const at = door.group.position;
    let near: THREE.SpotLight | null = null;
    for (const { light } of this.windowSpotLights) if (!near || light.position.distanceTo(at) < near.position.distanceTo(at)) near = light;
    if (near?.castShadow) near.shadow.needsUpdate = true;
  }


  public update(delta: number, wind?: WindState): void {
    // Update every door before asking whether one moved: `||` would freeze all but the first.
    let swings = false;
    for (const door of [this.entranceDoor, this.stairDoor, this.bedroomDoor]) {
      if (!door.update(delta)) continue;
      swings = true;
      this.shadowOf(door);
    }
    // What moves under the ground is in nobody's daylight
    this.store.update(delta, this.buried);
    this.below.update(delta);
    if (this.swinging && !swings) this.markWindowShadowsDirty(1);
    this.swinging = swings;
    this.frame += 1;
    setDoorsOpen(
      this.entranceDoor.openness,
      this.bedroomDoor.openness,
      this.stairDoor.openness,
      this.store.door.openness,
    );
    this.gustWait -= delta;
    if (wind && this.gustWait <= 0 && wind.gustFactor > 1.75) this.gustWait = this.entranceDoor.push() ? 24 + Math.random() * 40 : 4;
    if (this.windowShadowDirtyFrames > 0) {
      this.windowShadowDirtyFrames -= 1;
      for (const w of this.windowSpotLights) {
        if (w.light.castShadow) {
          w.light.shadow.needsUpdate = true;
        }
      }
    }

    if (wind && this.gateMesh.visible) {
      const localWindX = wind.direction.x * Math.cos(-this.yawRad) - wind.direction.z * Math.sin(-this.yawRad);
      const localWindZ = wind.direction.x * Math.sin(-this.yawRad) + wind.direction.z * Math.cos(-this.yawRad);
      this.gatePendulum.update(delta, localWindX * (wind.speed * 0.08), localWindZ * (wind.speed * 0.08));
      this.gateLanternGroup.quaternion.copy(this.gatePendulum.getQuat());
    }

    if (this.tableLanternLit && this.tableLanternLight) {
      this.tableLanternFlickerT += delta;
      const f =
        1.0 +
        0.055 * Math.sin(this.tableLanternFlickerT * 8.5) +
        0.035 * Math.sin(this.tableLanternFlickerT * 21.0 + 1.2);
      this.tableLanternLight.intensity = 7.8 * f;
    }
    if (this.lampRate > 0) {
      this.lampLevel = Math.max(0, Math.min(1, this.lampLevel + (this.lampLit ? 1 : -1) * this.lampRate * delta));
      if (this.lampLevel === (this.lampLit ? 1 : 0)) this.lampRate = 0;
      this.refreshLamp();
    }
    this.beamMat.uniforms.uTime.value = (this.beamMat.uniforms.uTime.value as number) + delta;
    if (this.clockworkSpinning) this.turnLens(0.45 * delta);
    // At night the beam comes round past each window and throws the mullions across the room.
    for (const w of this.windowSpotLights) {
      let sweep = 0;
      if (this.lampLevel > 0.5 && this.sweepStrength > 0.05) {
        const az = Math.atan2(w.light.position.x, w.light.position.z);
        const c = Math.abs(Math.cos(this.beamGroup.rotation.y - az));
        sweep = Math.pow(c, 26) * 1.35 * this.sweepStrength;
      }
      w.light.intensity = w.baseIntensity * (this.windowScale + sweep);
    }
    if (this.clockworkWheel && this.clockworkSpinning) {
      this.clockworkWheel.rotation.z += 0.5 * delta; // paying out what he wound in
      if (this.wound > 0.3) this.setWound(this.wound - 0.0012 * delta);
    }
  }
}
