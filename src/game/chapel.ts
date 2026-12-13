import * as THREE from 'three';
import { MeshBuilder, basisLookingAt } from './meshBuilder';
import { Tex } from './tex';
import type { CollisionWorld, InteractableTarget } from './physics';
import { createPassiveInspectable, type PassiveInteractableHandle } from './interactables';

export class StFlannanChapel {
  public group = new THREE.Group();
  private collision: CollisionWorld;
  public inspectHandle?: PassiveInteractableHandle;
  public position: THREE.Vector3;

  constructor(collision: CollisionWorld, pos = new THREE.Vector3(22.0, 10.5, -26.0)) {
    this.collision = collision;
    this.position = pos.clone();
    this.group.position.copy(pos);
    this.buildChapel();
  }

  private buildChapel(): void {
    const stone = new MeshBuilder(false);
    const darkStone = new MeshBuilder(false);
    const turf = new MeshBuilder(false);

    // Dimensions of Teampall Bheannachadh (The 7th-Century Celtic Bothy)
    const lenX = 4.4;
    const lenZ = 3.4;
    const wallH = 2.6;
    const wallT = 0.72;

    // Outer drystone walls with natural cyclopean masonry blocks
    // North wall
    stone.box(
      new THREE.Matrix4().makeTranslation(0, wallH * 0.5, -lenZ * 0.5 + wallT * 0.5),
      new THREE.Vector3(lenX, wallH, wallT),
    );
    // South wall
    stone.box(
      new THREE.Matrix4().makeTranslation(0, wallH * 0.5, lenZ * 0.5 - wallT * 0.5),
      new THREE.Vector3(lenX, wallH, wallT),
    );
    // East wall (solid altar wall with small slit niche)
    stone.box(
      new THREE.Matrix4().makeTranslation(lenX * 0.5 - wallT * 0.5, wallH * 0.5, 0),
      new THREE.Vector3(wallT, wallH, lenZ - wallT * 2),
    );

    // West entrance wall with low lintelled doorway (Door width: 0.85m, height: 1.55m)
    const doorW = 0.85;
    const doorH = 1.55;
    const sideW = (lenZ - wallT * 2 - doorW) * 0.5;

    // Doorway side jambs
    stone.box(
      new THREE.Matrix4().makeTranslation(-lenX * 0.5 + wallT * 0.5, wallH * 0.5, -(doorW * 0.5 + sideW * 0.5)),
      new THREE.Vector3(wallT, wallH, sideW),
    );
    stone.box(
      new THREE.Matrix4().makeTranslation(-lenX * 0.5 + wallT * 0.5, wallH * 0.5, doorW * 0.5 + sideW * 0.5),
      new THREE.Vector3(wallT, wallH, sideW),
    );
    // Massive cyclopean stone lintel above doorway
    darkStone.box(
      new THREE.Matrix4().makeTranslation(-lenX * 0.5 + wallT * 0.5, doorH + 0.15, 0),
      new THREE.Vector3(wallT + 0.14, 0.3, doorW + 0.35),
    );
    // Wall above lintel
    stone.box(
      new THREE.Matrix4().makeTranslation(-lenX * 0.5 + wallT * 0.5, doorH + 0.3 + (wallH - doorH - 0.3) * 0.5, 0),
      new THREE.Vector3(wallT, wallH - doorH - 0.3, doorW),
    );

    // Corbelled drystone vaulted roof (stepped inward)
    for (let r = 0; r < 4; r++) {
      const stepY = wallH + r * 0.28;
      const inset = r * 0.32;
      const curX = lenX - inset * 2;
      const curZ = lenZ - inset * 2;
      stone.box(
        new THREE.Matrix4().makeTranslation(0, stepY + 0.14, 0),
        new THREE.Vector3(curX, 0.28, curZ),
      );
    }
    // Weathered turf and sea-moss cap on roof
    turf.box(
      new THREE.Matrix4().makeTranslation(0, wallH + 1.25, 0),
      new THREE.Vector3(lenX - 2.2, 0.18, lenZ - 1.6),
    );

    // Interior flagstone floor
    darkStone.box(
      new THREE.Matrix4().makeTranslation(0, 0.04, 0),
      new THREE.Vector3(lenX - wallT * 1.9, 0.08, lenZ - wallT * 1.9),
    );

    // Primitive early Christian stone altar table (Altóir) against the east wall
    const altarPos = new THREE.Vector3(lenX * 0.5 - wallT - 0.45, 0.42, 0);
    darkStone.box(
      new THREE.Matrix4().makeTranslation(altarPos.x, altarPos.y, altarPos.z),
      new THREE.Vector3(0.75, 0.84, 1.4),
    );
    // Top altar slab
    stone.box(
      new THREE.Matrix4().makeTranslation(altarPos.x, altarPos.y + 0.44, altarPos.z),
      new THREE.Vector3(0.85, 0.1, 1.55),
    );

    // Small wall aumbry niche in north interior wall
    darkStone.box(
      new THREE.Matrix4().makeTranslation(0.4, 1.2, -lenZ * 0.5 + wallT + 0.06),
      new THREE.Vector3(0.4, 0.4, 0.12),
    );

    // -----------------------------------------------------------------
    // ANCIENT CELTIC STANDING STONE CROSS (Outside the western entrance)
    // -----------------------------------------------------------------
    const crossPos = new THREE.Vector3(-lenX * 0.5 - 1.8, 0, 0.6);
    // Base stone socle
    stone.box(
      new THREE.Matrix4().makeTranslation(crossPos.x, 0.15, crossPos.z),
      new THREE.Vector3(0.85, 0.3, 0.85),
    );
    // Weather-carved Celtic cross shaft (1.75m tall)
    darkStone.box(
      new THREE.Matrix4().makeTranslation(crossPos.x, 0.3 + 0.85, crossPos.z),
      new THREE.Vector3(0.24, 1.7, 0.16),
    );
    // Cross arms
    darkStone.box(
      new THREE.Matrix4().makeTranslation(crossPos.x, 0.3 + 1.25, crossPos.z),
      new THREE.Vector3(0.24, 0.22, 0.95),
    );
    // Celtic halo ring around cross intersection
    const ringGeom = new THREE.TorusGeometry(0.32, 0.038, 6, 12);
    const ringMat = Tex.material(Tex.rough(), 'rough', 1.0, 0.5, 2.0);
    const ringMesh = new THREE.Mesh(ringGeom, ringMat);
    ringMesh.position.set(crossPos.x, 0.3 + 1.25, crossPos.z);
    ringMesh.rotation.y = Math.PI / 2;
    ringMesh.castShadow = true;
    this.group.add(ringMesh);

    // Stepping stones leading from the cross towards the lighthouse
    for (let s = 1; s <= 6; s++) {
      const stepX = crossPos.x + s * 1.5;
      const stepZ = crossPos.z + s * 0.6 + Math.sin(s * 1.3) * 0.4;
      stone.box(
        new THREE.Matrix4().makeTranslation(stepX, 0.03, stepZ),
        new THREE.Vector3(0.55, 0.06, 0.55),
      );
    }

    // Register physical collision boxes with world
    const worldPos = this.position;
    // North wall
    this.collision.addBox(
      new THREE.Vector3(lenX, wallH + 1.2, wallT),
      worldPos.clone().add(new THREE.Vector3(0, (wallH + 1.2) * 0.5, -lenZ * 0.5 + wallT * 0.5)),
      undefined,
      false,
    );
    // South wall
    this.collision.addBox(
      new THREE.Vector3(lenX, wallH + 1.2, wallT),
      worldPos.clone().add(new THREE.Vector3(0, (wallH + 1.2) * 0.5, lenZ * 0.5 - wallT * 0.5)),
      undefined,
      false,
    );
    // East wall
    this.collision.addBox(
      new THREE.Vector3(wallT, wallH + 1.2, lenZ),
      worldPos.clone().add(new THREE.Vector3(lenX * 0.5 - wallT * 0.5, (wallH + 1.2) * 0.5, 0)),
      undefined,
      false,
    );
    // West doorway side walls
    this.collision.addBox(
      new THREE.Vector3(wallT, wallH + 1.2, sideW),
      worldPos.clone().add(new THREE.Vector3(-lenX * 0.5 + wallT * 0.5, (wallH + 1.2) * 0.5, -(doorW * 0.5 + sideW * 0.5))),
      undefined,
      false,
    );
    this.collision.addBox(
      new THREE.Vector3(wallT, wallH + 1.2, sideW),
      worldPos.clone().add(new THREE.Vector3(-lenX * 0.5 + wallT * 0.5, (wallH + 1.2) * 0.5, doorW * 0.5 + sideW * 0.5)),
      undefined,
      false,
    );
    // Celtic cross collision
    this.collision.addBox(
      new THREE.Vector3(0.85, 2.0, 0.85),
      worldPos.clone().add(new THREE.Vector3(crossPos.x, 1.0, crossPos.z)),
      undefined,
      false,
    );

    // Apply weathered drystone materials
    const stoneMat = Tex.material(Tex.flagstone(), 'flagstone', 2.2, 0.62, 3.2);
    const darkStoneMat = Tex.material(Tex.bricks(), 'bricks', 1.8, 0.44, 3.0);
    const turfMat = Tex.material(Tex.rough(), 'rough', 1.5, 0.32, 2.4);

    this.group.add(stone.toMesh(stoneMat, true, true));
    this.group.add(darkStone.toMesh(darkStoneMat, true, true));
    this.group.add(turf.toMesh(turfMat, true, true));

    // Register inspectable interaction for the altar
    const anchor = new THREE.Object3D();
    anchor.position.copy(worldPos).add(altarPos).add(new THREE.Vector3(0, 0.5, 0));
    this.group.add(anchor);

    this.inspectHandle = createPassiveInspectable({
      id: 'st_flannan_altar',
      prompt: 'Examine 7th-century Celtic altar',
      position: worldPos.clone().add(altarPos).add(new THREE.Vector3(0, 0.5, 0)),
      boxSize: new THREE.Vector3(1.2, 1.2, 1.2),
      parent: this.group,
      collision: this.collision,
      sfx: 'page_turn',
      onInteract: () => {
        // Altar interaction handled via passive inspectable
      },
    });
  }

  public dispose(): void {
    if (this.inspectHandle) {
      this.inspectHandle.dispose();
    }
  }
}
