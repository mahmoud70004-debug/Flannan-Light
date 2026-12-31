import * as THREE from 'three';
import { MeshBuilder, basisLookingAt } from './meshBuilder';
import { Tex } from './tex';
import type { CollisionWorld } from './physics';
import { HangingPendulum, type WindState } from './windPhysics';
import { ensureClearOfWalkway } from './walkwayClearance';

/** Turned on the lathe about its own y: rings of [radius, height], closed at both ends. */
function round(b: MeshBuilder, at: THREE.Matrix4, rings: number[][], seg = 14): void {
  const P = (r: number, y: number, i: number) => new THREE.Vector3(Math.sin((i / seg) * Math.PI * 2) * r, y, Math.cos((i / seg) * Math.PI * 2) * r).applyMatrix4(at);
  const N = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).transformDirection(at);
  const out = (i: number) => N(Math.sin((i / seg) * Math.PI * 2), 0, Math.cos((i / seg) * Math.PI * 2));
  for (let i = 0; i < seg; i++) {
    for (let k = 0; k + 1 < rings.length; k++) {
      const [r0, y0] = rings[k];
      const [r1, y1] = rings[k + 1];
      b.quadN(P(r0, y0, i), P(r0, y0, i + 1), P(r1, y1, i + 1), P(r1, y1, i), out(i), out(i + 1), out(i + 1), out(i));
    }
    for (const [ring, up] of [[rings[0], -1], [rings[rings.length - 1], 1]] as const) {
      const n = N(0, up, 0);
      b.tri(P(0, ring[1], 0), P(ring[0], ring[1], i), P(ring[0], ring[1], i + 1), n, n, n);
    }
  }
}

export class StormDebris {
  public group = new THREE.Group();
  private collision: CollisionWorld;
  public readonly craneHookGroup = new THREE.Group();
  private cranePendulum = new HangingPendulum(2.4, 1.4, 0.12);
  private chainLinks: THREE.Mesh[] = [];

  constructor(collision: CollisionWorld, walkPts: THREE.Vector3[]) {
    this.collision = collision;
    this.buildDebrisAndCrane(walkPts);
  }

  private buildDebrisAndCrane(walkPts: THREE.Vector3[]): void {
    if (walkPts.length < 3) return;

    const dockA = walkPts[0];
    const dockB = walkPts[1];
    const dd = new THREE.Vector3().subVectors(dockB, dockA);
    const dlen = Math.hypot(dd.x, dd.z);
    const dfwd = new THREE.Vector3(dd.x, 0, dd.z).normalize();
    const dside = new THREE.Vector3(-dfwd.z, 0, dfwd.x);

    const wood = new MeshBuilder(false);
    const darkWood = new MeshBuilder(false);
    const iron = new MeshBuilder(false);
    const burlap = new MeshBuilder(false);

    // -------------------------------------------------------------
    // 1. HISTORIC DOCK CARGO CRANE / DERRICK (Eilean Mòr West Landing)
    // -------------------------------------------------------------
    const craneBase = dockA.clone().addScaledVector(dside, 1.75).addScaledVector(dfwd, 0.9);
    const craneYaw = Math.atan2(-dside.x, -dside.z) + 0.35;
    const craneRot = new THREE.Matrix4().makeRotationY(craneYaw);

    // Cast-iron stepped foundation plate
    iron.box(
      new THREE.Matrix4().makeTranslation(craneBase.x, craneBase.y + 0.08, craneBase.z),
      new THREE.Vector3(1.1, 0.16, 1.1),
    );
    iron.box(
      new THREE.Matrix4().makeTranslation(craneBase.x, craneBase.y + 0.2, craneBase.z),
      new THREE.Vector3(0.75, 0.12, 0.75),
    );

    // Mast timber: 3.8m tall square baulk timber
    const mastH = 3.8;
    const mastPos = craneBase.clone().add(new THREE.Vector3(0, 0.24 + mastH * 0.5, 0));
    darkWood.box(
      craneRot.clone().setPosition(mastPos),
      new THREE.Vector3(0.3, mastH, 0.3),
    );

    // Iron reinforcement collar straps & diagonal guy rods
    for (const h of [0.6, 1.6, 2.6, 3.7]) {
      iron.box(
        craneRot.clone().setPosition(craneBase.x, craneBase.y + h, craneBase.z),
        new THREE.Vector3(0.36, 0.1, 0.36),
      );
    }
    // Diagonal stiffener strut to rock
    const strutEnd = craneBase.clone().addScaledVector(dside, 1.3).addScaledVector(dfwd, -0.6);
    this.rod(darkWood, craneBase.clone().add(new THREE.Vector3(0, 2.4, 0)), strutEnd, 0.14);

    // Hand winch: iron gear drum, side cheek plates, crank handle
    const winchY = craneBase.y + 1.15;
    const winchPos = craneBase.clone().add(new THREE.Vector3(0, 1.15, 0)).addScaledVector(dfwd, 0.28);
    iron.box(craneRot.clone().setPosition(winchPos), new THREE.Vector3(0.48, 0.65, 0.38));
    iron.box(craneRot.clone().setPosition(winchPos.clone().add(new THREE.Vector3(0, 0.12, 0))), new THREE.Vector3(0.68, 0.08, 0.08));

    // Angled boom / jib: extending 3.2m out toward the water
    const boomOrigin = craneBase.clone().add(new THREE.Vector3(0, 1.25, 0));
    const boomTip = craneBase.clone().addScaledVector(dside, -2.6).addScaledVector(dfwd, -0.8).add(new THREE.Vector3(0, 3.4, 0));
    this.rod(darkWood, boomOrigin, boomTip, 0.22);

    // Tie-rod from mast head to boom tip
    const mastHead = craneBase.clone().add(new THREE.Vector3(0, mastH + 0.2, 0));
    this.rod(iron, mastHead, boomTip, 0.04);

    // Top sheave pulley at boom tip
    iron.box(new THREE.Matrix4().makeTranslation(boomTip.x, boomTip.y + 0.12, boomTip.z), new THREE.Vector3(0.24, 0.24, 0.12));

    // Register crane mast collision
    this.collision.addBox(new THREE.Vector3(0.7, mastH + 0.4, 0.7), mastPos, undefined, false);

    // Dynamic hanging chain & cargo hook at boom tip
    this.craneHookGroup.position.copy(boomTip);
    const linkGeom = new THREE.TorusGeometry(0.045, 0.015, 6, 10);
    const ironMat = Tex.material(Tex.rough(), 'rough', 1.0, 0.65, 1.3);

    const numLinks = 16;
    const chainLen = 1.9;
    const linkDist = chainLen / numLinks;
    for (let i = 0; i < numLinks; i++) {
      const link = new THREE.Mesh(linkGeom, ironMat);
      link.position.y = -i * linkDist;
      link.rotation.y = (i % 2 === 0 ? 0 : Math.PI / 2);
      link.castShadow = true;
      this.chainLinks.push(link);
      this.craneHookGroup.add(link);
    }
    // Heavy wrought-iron salvage hook at bottom of chain
    const hookBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.15, 8),
      ironMat,
    );
    hookBase.position.y = -chainLen - 0.07;
    hookBase.castShadow = true;
    this.craneHookGroup.add(hookBase);

    const hookCurv = new THREE.Mesh(
      new THREE.TorusGeometry(0.12, 0.038, 8, 12, Math.PI * 1.35),
      ironMat,
    );
    hookCurv.position.set(0, -chainLen - 0.22, 0);
    hookCurv.rotation.z = Math.PI * 0.85;
    hookCurv.castShadow = true;
    this.craneHookGroup.add(hookCurv);

    this.group.add(this.craneHookGroup);

    // -------------------------------------------------------------
    // 2. SMASHED SUPPLY CRATES & BURLAP SACKS (NLB Wreckage)
    // -------------------------------------------------------------
    // Stack of weathered crates near seaward dock flank (cleared outside walkway)
    const crateStackPos = ensureClearOfWalkway(
      dockA.clone().addScaledVector(dside, -1.85).addScaledVector(dfwd, 1.1),
      dside.clone().negate(),
      0.55,
      walkPts,
    );
    this.buildCrate(wood, iron, crateStackPos, 0.85, 0.75, 0.95, 0.15);
    this.collision.addBox(new THREE.Vector3(0.9, 0.8, 1.0), crateStackPos.clone().add(new THREE.Vector3(0, 0.4, 0)), undefined, false);

    const crate2Pos = crateStackPos.clone().addScaledVector(dfwd, 0.7).add(new THREE.Vector3(0, 0.75, 0));
    this.buildCrate(wood, iron, crate2Pos, 0.72, 0.65, 0.72, -0.32);

    // One smashed crate on lower rock verge with broken planks & burlap sacks (well off stair path)
    const smashPos = ensureClearOfWalkway(
      dockA.clone().addScaledVector(dside, 2.05).addScaledVector(dfwd, 2.2),
      dside,
      0.75,
      walkPts,
    );
    this.buildCrate(wood, iron, smashPos, 0.8, 0.5, 0.7, 0.55);
    for (let k = 0; k < 5; k++) {
      const pPos = smashPos.clone().addScaledVector(dside, 0.5 + k * 0.22).add(new THREE.Vector3(0, 0.04 * k, (k % 2 === 0 ? 0.3 : -0.3)));
      const pYaw = new THREE.Matrix4().makeRotationY(0.4 + k * 0.6).multiply(new THREE.Matrix4().makeRotationZ(0.08));
      wood.box(pYaw.clone().setPosition(pPos), new THREE.Vector3(0.18, 0.04, 0.95));
    }
    const sackPos = ensureClearOfWalkway(
      new THREE.Vector3(smashPos.x + 0.6, smashPos.y + 0.12, smashPos.z - 0.45),
      dside,
      0.35,
      walkPts,
    );
    burlap.box(new THREE.Matrix4().makeTranslation(sackPos.x, sackPos.y, sackPos.z), new THREE.Vector3(0.48, 0.22, 0.38));

    // Extra supply crate anchored on flat lower dock flank (guaranteed clear of stairs and solidly grounded)
    const midCratePos = ensureClearOfWalkway(
      dockB.clone().addScaledVector(dside, -1.75).addScaledVector(dfwd, -1.1),
      dside.clone().negate(),
      0.55,
      walkPts,
    );
    this.buildCrate(darkWood, iron, midCratePos, 0.78, 0.68, 0.78, 0.2);
    this.collision.addBox(new THREE.Vector3(0.85, 0.75, 0.85), midCratePos.clone().add(new THREE.Vector3(0, 0.35, 0)), undefined, false);

    // -------------------------------------------------------------
    // 3. WEATHERED BARRELS (Paraffin & Tallow)
    // -------------------------------------------------------------
    const barrelPos1 = ensureClearOfWalkway(
      dockA.clone().addScaledVector(dside, -1.95).addScaledVector(dfwd, 2.8),
      dside.clone().negate(),
      0.45,
      walkPts,
    );
    this.buildBarrel(darkWood, iron, barrelPos1, false);
    this.collision.addBox(new THREE.Vector3(0.65, 0.9, 0.65), barrelPos1.clone().add(new THREE.Vector3(0, 0.45, 0)), undefined, false);

    // Partially toppled barrel wedged against the outer rocks
    const barrelPos2 = ensureClearOfWalkway(
      dockA.clone().addScaledVector(dside, 2.45).addScaledVector(dfwd, 3.8),
      dside,
      0.55,
      walkPts,
    );
    this.buildBarrel(darkWood, iron, barrelPos2, true);

    // -------------------------------------------------------------
    // 4. TANGLED HEAVY ANCHOR CHAINS & MOORING HAWSERS
    // -------------------------------------------------------------
    const chainOrigin = dockA.clone().addScaledVector(dside, -0.9).addScaledVector(dfwd, 0.4);
    for (let c = 0; c < 14; c++) {
      const angle = c * 0.48;
      const rad = 0.45 + (c % 3) * 0.08;
      const cx = chainOrigin.x + Math.sin(angle) * rad;
      const cz = chainOrigin.z + Math.cos(angle) * rad;
      const cy = chainOrigin.y + 0.05 + Math.floor(c / 5) * 0.07;
      const rot = new THREE.Matrix4().makeRotationY(angle + Math.PI / 2);
      iron.box(rot.setPosition(cx, cy, cz), new THREE.Vector3(0.12, 0.06, 0.18));
    }

    for (let c = 0; c < 10; c++) {
      const frac = c / 9;
      const cx = chainOrigin.x + (dockA.x - dside.x * 1.8 - chainOrigin.x) * frac;
      const cz = chainOrigin.z + (dockA.z - dside.z * 1.8 - chainOrigin.z) * frac;
      const cy = chainOrigin.y + 0.08 - frac * 0.85;
      iron.box(new THREE.Matrix4().makeTranslation(cx, cy, cz), new THREE.Vector3(0.1, 0.06, 0.16));
    }

    // Coiled heavy hemp hawser rope clear outside dock railing curb
    const hawserPos = ensureClearOfWalkway(
      dockA.clone().addScaledVector(dside, 1.45).addScaledVector(dfwd, 0.7),
      dside,
      0.45,
      walkPts,
    );
    for (let r = 0; r < 3; r++) {
      const rad = 0.32 + r * 0.09;
      for (let a = 0; a < 8; a++) {
        const theta = (a / 8) * Math.PI * 2;
        const hx = hawserPos.x + Math.sin(theta) * rad;
        const hz = hawserPos.z + Math.cos(theta) * rad;
        burlap.box(new THREE.Matrix4().makeTranslation(hx, hawserPos.y + 0.05 + r * 0.02, hz), new THREE.Vector3(0.08, 0.06, 0.08));
      }
    }

    // -------------------------------------------------------------
    // 5. DRIFTWOOD LOGS & BROKEN ASH OAR
    // -------------------------------------------------------------
    const logPos = ensureClearOfWalkway(
      dockA.clone().addScaledVector(dside, -2.5).addScaledVector(dfwd, 3.6),
      dside.clone().negate(),
      0.6,
      walkPts,
    );
    const logRot = new THREE.Matrix4().makeRotationY(0.72).multiply(new THREE.Matrix4().makeRotationZ(0.18));
    darkWood.box(logRot.clone().setPosition(logPos), new THREE.Vector3(0.26, 0.24, 2.4));

    const oarPos = ensureClearOfWalkway(
      dockA.clone().addScaledVector(dside, 1.65).addScaledVector(dfwd, 4.8),
      dside,
      0.45,
      walkPts,
    );
    const oarRot = new THREE.Matrix4().makeRotationY(-0.65).multiply(new THREE.Matrix4().makeRotationX(0.22));
    wood.box(oarRot.clone().setPosition(oarPos), new THREE.Vector3(0.06, 0.06, 1.8));
    wood.box(oarRot.clone().setPosition(oarPos.clone().addScaledVector(dfwd, 0.8)), new THREE.Vector3(0.18, 0.025, 0.65));

    // -------------------------------------------------------------
    // 6. HISTORIC STORM-BENT RAILING POST (anchored into dock pier flank)
    // -------------------------------------------------------------
    const bentPostPos = ensureClearOfWalkway(
      dockB.clone().addScaledVector(dside, -1.25).addScaledVector(dfwd, -0.5),
      dside.clone().negate(),
      0.25,
      walkPts,
    );
    const bentRot = new THREE.Matrix4().makeRotationY(craneYaw).multiply(new THREE.Matrix4().makeRotationZ(0.42));
    // Deep stanchion socket embedded into stone pier so it is solidly anchored
    iron.box(new THREE.Matrix4().makeTranslation(bentPostPos.x, bentPostPos.y - 0.15, bentPostPos.z), new THREE.Vector3(0.24, 0.45, 0.24));
    iron.box(bentRot.clone().setPosition(bentPostPos.x, bentPostPos.y + 0.42, bentPostPos.z), new THREE.Vector3(0.1, 1.15, 0.1));
    this.rod(burlap, bentPostPos.clone().add(new THREE.Vector3(0, 0.88, 0)), bentPostPos.clone().add(new THREE.Vector3(0.32, 0.12, 0.18)), 0.04);

    // Add generated meshes to group
    const woodMat = Tex.material(Tex.planks(), 'planks', 1.2, 0.85, 2.0);
    const darkWoodMat = Tex.material(Tex.planks(), 'planks', 1.2, 0.52, 2.0);
    const ironMeshMat = Tex.material(Tex.rough(), 'rough', 1.0, 0.72, 1.4);
    const sackMat = Tex.material(Tex.burlap(), 'burlap', 0.5, 0.9, 1.5);

    this.group.add(wood.toMesh(woodMat, true, true));
    this.group.add(darkWood.toMesh(darkWoodMat, true, true));
    this.group.add(iron.toMesh(ironMeshMat, true, true));
    this.group.add(burlap.toMesh(sackMat, true, true));
  }

  private rod(b: MeshBuilder, a: THREE.Vector3, c: THREE.Vector3, thick: number): void {
    const d = new THREE.Vector3().subVectors(c, a);
    const len = d.length();
    if (len < 0.01) return;
    const dir = d.clone().divideScalar(len);
    const up = Math.abs(dir.y) < 0.95 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const xf = basisLookingAt(dir, up).setPosition(a.x + d.x * 0.5, a.y + d.y * 0.5, a.z + d.z * 0.5);
    b.box(xf, new THREE.Vector3(thick, thick, len));
  }

  private buildCrate(
    wood: MeshBuilder,
    iron: MeshBuilder,
    pos: THREE.Vector3,
    sx: number,
    sy: number,
    sz: number,
    yaw: number,
  ): void {
    const rot = new THREE.Matrix4().makeRotationY(yaw);
    const center = pos.clone().add(new THREE.Vector3(0, sy * 0.5, 0));
    wood.box(rot.clone().setPosition(center), new THREE.Vector3(sx, sy, sz));

    // Corner iron bracket straps
    const strapThick = 0.035;
    const bandH = 0.08;
    for (const h of [center.y - sy * 0.42, center.y + sy * 0.42]) {
      iron.box(rot.clone().setPosition(center.x, h, center.z), new THREE.Vector3(sx + strapThick, bandH, sz + strapThick));
    }
  }

  private buildBarrel(wood: MeshBuilder, iron: MeshBuilder, pos: THREE.Vector3, toppled: boolean): void {
    const rot = toppled
      ? new THREE.Matrix4().makeRotationZ(Math.PI * 0.46).multiply(new THREE.Matrix4().makeRotationY(0.7))
      : new THREE.Matrix4().makeRotationY(0.3);
    const center = toppled ? pos.clone().add(new THREE.Vector3(0, 0.35, 0)) : pos.clone().add(new THREE.Vector3(0, 0.45, 0));

    round(wood, rot.clone().setPosition(center), [[0.25, -0.44], [0.29, -0.2], [0.3, 0], [0.29, 0.2], [0.25, 0.44]]);
    // Barrel iron hoops
    for (const [dy, r] of [[-0.36, 0.275], [-0.15, 0.305], [0.15, 0.305], [0.36, 0.275]]) {
      const hoopPos = center.clone().add(new THREE.Vector3(0, dy, 0).applyMatrix4(rot));
      round(iron, rot.clone().setPosition(hoopPos), [[r, -0.022], [r, 0.022]]);
    }
  }

  public update(delta: number, wind: WindState): void {
    // Dynamic crane hook swing driven by Atlantic wind
    const forceX = wind.direction.x * (wind.speed * 0.08);
    const forceZ = wind.direction.z * (wind.speed * 0.08);
    this.cranePendulum.update(delta, forceX, forceZ);

    this.craneHookGroup.quaternion.copy(this.cranePendulum.getQuat());
  }

  public dispose(): void {
    // Cleanup if needed
  }
}
