import * as THREE from 'three';
import { MeshBuilder, basisLookingAt } from './meshBuilder';
import { Tex } from './tex';
import type { CollisionWorld } from './physics';
import { computeTramwayLayout } from './walkwayClearance';

export class InclineTramway {
  public group = new THREE.Group();
  private collision: CollisionWorld;

  constructor(collision: CollisionWorld, walkPts: THREE.Vector3[]) {
    this.collision = collision;
    this.buildTramway(walkPts);
  }

  private buildTramway(walkPts: THREE.Vector3[]): void {
    if (walkPts.length < 3) return;

    const darkWood = new MeshBuilder(false);
    const steel = new MeshBuilder(false);
    const rustIron = new MeshBuilder(false);
    const burlap = new MeshBuilder(false);

    const gauge = 0.68;
    const railThick = 0.042;
    const railHeight = 0.075;
    const sleeperSpacing = 0.78;

    const layout = computeTramwayLayout(walkPts);

    // 1. Horizontal dockside siding spur + straight cable-hauled cliff incline along southern flank
    const spurStart = layout.railStart.clone().add(new THREE.Vector3(1.4, 0, 0));
    const segments: Array<[THREE.Vector3, THREE.Vector3]> = [
      [spurStart, layout.railStart],
      [layout.railStart, layout.railEnd],
    ];

    for (const [a, b] of segments) {
      const d = new THREE.Vector3().subVectors(b, a);
      const segLen = d.length();
      if (segLen < 0.1) continue;

      const fwd = d.clone().normalize();
      const flatFwd = new THREE.Vector3(d.x, 0, d.z).normalize();
      const side = new THREE.Vector3(-flatFwd.z, 0, flatFwd.x);
      const slopeBasis = basisLookingAt(fwd, new THREE.Vector3(0, 1, 0));

      // Creosoted timber sleepers & cable guide rollers
      const numSleepers = Math.max(1, Math.floor(segLen / sleeperSpacing));
      for (let k = 0; k < numSleepers; k++) {
        const s = (k + 0.5) / numSleepers;
        const spPos = new THREE.Vector3().lerpVectors(a, b, s);
        darkWood.box(
          slopeBasis.clone().setPosition(spPos.x, spPos.y - 0.045, spPos.z),
          new THREE.Vector3(gauge + 0.34, 0.09, 0.16),
        );

        // Timber trestle bents supporting elevated incline spans
        if (k % 3 === 1) {
          const legH = Math.max(0.8, spPos.y + 0.5);
          for (const sx of [-gauge * 0.48, gauge * 0.48]) {
            const lp = spPos.clone().addScaledVector(side, sx);
            darkWood.box(
              new THREE.Matrix4().makeTranslation(lp.x, spPos.y - legH * 0.5 - 0.05, lp.z),
              new THREE.Vector3(0.14, legH, 0.14),
            );
          }
        }

        if (k % 3 === 0) {
          rustIron.box(
            slopeBasis.clone().setPosition(spPos.x, spPos.y + 0.035, spPos.z),
            new THREE.Vector3(0.14, 0.06, 0.12),
          );
        }
      }

      // Twin steel rails
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      for (const s of [-gauge * 0.5, gauge * 0.5]) {
        const rPos = mid.clone().addScaledVector(side, s).add(new THREE.Vector3(0, 0.04, 0));
        steel.box(
          slopeBasis.clone().setPosition(rPos),
          new THREE.Vector3(railThick, railHeight, segLen + 0.04),
        );
      }

      // Central steel wire haulage cable
      const cablePos = mid.clone().add(new THREE.Vector3(0, 0.035, 0));
      steel.box(
        slopeBasis.clone().setPosition(cablePos),
        new THREE.Vector3(0.024, 0.024, segLen + 0.02),
      );
    }

    // 2. Summit Winding Gear (at top plateau terminal platform)
    const topPos = layout.winchPos;
    rustIron.box(
      new THREE.Matrix4().makeTranslation(topPos.x, topPos.y + 0.1, topPos.z),
      new THREE.Vector3(1.1, 0.18, 1.1),
    );
    rustIron.box(
      new THREE.Matrix4().makeTranslation(topPos.x - 0.28, topPos.y + 0.55, topPos.z),
      new THREE.Vector3(0.12, 0.85, 0.65),
    );
    rustIron.box(
      new THREE.Matrix4().makeTranslation(topPos.x + 0.28, topPos.y + 0.55, topPos.z),
      new THREE.Vector3(0.12, 0.85, 0.65),
    );
    rustIron.box(
      new THREE.Matrix4().makeTranslation(topPos.x, topPos.y + 0.55, topPos.z),
      new THREE.Vector3(0.46, 0.44, 0.44),
    );
    rustIron.box(
      new THREE.Matrix4().makeTranslation(topPos.x - 0.42, topPos.y + 0.55, topPos.z),
      new THREE.Vector3(0.06, 0.58, 0.06),
    );
    this.collision.addBox(new THREE.Vector3(1.2, 1.2, 1.2), topPos.clone().add(new THREE.Vector3(0, 0.6, 0)), undefined, false);

    // 3. Historical Quarry / Cargo Bogie Tramcar (Parked on dockside siding spur, clear of all stairs)
    const bogieFwd = layout.bogieForward.clone().normalize();
    const bogieSide = new THREE.Vector3(-bogieFwd.z, 0, bogieFwd.x);
    const bogiePos = layout.bogiePos.clone();
    const bogieBasis = basisLookingAt(bogieFwd, new THREE.Vector3(0, 1, 0));

    // Bogie steel chassis
    rustIron.box(
      bogieBasis.clone().setPosition(bogiePos.x, bogiePos.y + 0.04, bogiePos.z),
      new THREE.Vector3(gauge + 0.2, 0.09, 1.45),
    );
    // 4 flanged iron wheels
    for (const wx of [-gauge * 0.5, gauge * 0.5]) {
      for (const wz of [-0.48, 0.48]) {
        const whPos = bogiePos.clone().addScaledVector(bogieSide, wx).addScaledVector(bogieFwd, wz);
        rustIron.box(
          bogieBasis.clone().setPosition(whPos.x, whPos.y - 0.06, whPos.z),
          new THREE.Vector3(0.08, 0.26, 0.26),
        );
      }
    }
    // Timber hopper box
    darkWood.box(
      bogieBasis.clone().setPosition(bogiePos.x, bogiePos.y + 0.38, bogiePos.z),
      new THREE.Vector3(gauge + 0.16, 0.55, 1.4),
    );
    // Corner reinforcement iron brackets
    for (const bx of [-gauge * 0.5 - 0.06, gauge * 0.5 + 0.06]) {
      for (const bz of [-0.68, 0.68]) {
        const brPos = bogiePos.clone().addScaledVector(bogieSide, bx).addScaledVector(bogieFwd, bz);
        rustIron.box(
          bogieBasis.clone().setPosition(brPos.x, brPos.y + 0.38, brPos.z),
          new THREE.Vector3(0.04, 0.56, 0.04),
        );
      }
    }
    // Cargo inside bogie: paraffin drums + coal sack
    rustIron.box(
      bogieBasis.clone().setPosition(bogiePos.x - 0.14, bogiePos.y + 0.52, bogiePos.z - 0.24),
      new THREE.Vector3(0.36, 0.52, 0.36),
    );
    rustIron.box(
      bogieBasis.clone().setPosition(bogiePos.x + 0.14, bogiePos.y + 0.52, bogiePos.z + 0.18),
      new THREE.Vector3(0.36, 0.52, 0.36),
    );
    burlap.box(
      bogieBasis.clone().setPosition(bogiePos.x, bogiePos.y + 0.44, bogiePos.z + 0.42),
      new THREE.Vector3(0.45, 0.28, 0.38),
    );

    this.collision.addBox(new THREE.Vector3(1.5, 0.9, gauge + 0.3), bogiePos.clone().add(new THREE.Vector3(0, 0.35, 0)), undefined, false);

    // Apply materials
    const darkWoodMat = Tex.material(Tex.planks(), 'planks', 1.2, 0.45, 2.2);
    const steelMat = Tex.material(Tex.rough(), 'rough', 1.4, 0.82, 1.8);
    const rustMat = Tex.material(Tex.rough(), 'rough', 1.1, 0.58, 1.6);
    const sackMat = Tex.material(Tex.burlap(), 'burlap', 0.5, 0.85, 1.5);

    this.group.add(darkWood.toMesh(darkWoodMat, true, true));
    this.group.add(steel.toMesh(steelMat, true, true));
    this.group.add(rustIron.toMesh(rustMat, true, true));
    this.group.add(burlap.toMesh(sackMat, true, true));
  }
}
